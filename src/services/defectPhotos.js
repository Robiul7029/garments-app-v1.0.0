import { getDownloadURL, ref, uploadBytes } from 'firebase/storage';
import { storage } from '../firebase';

/**
 * DEFECT PHOTO UPLOADS — Firebase Storage.
 *
 * Both inspection forms (Daily Production → QC Product Check, and the Quality
 * Control inspection dialog) attach proof images to a check. Those images used to
 * be read as data URLs and written INSIDE the Firestore document, which bloated
 * every record, hit the 1 MB document limit on a single photo, and made the list
 * queries carry megabytes of base64 they never display.
 *
 * A photo is now:
 *
 *   1. read and DOWNSCALED on the client (max 1280 px on the long edge, JPEG 0.82),
 *      so a phone photo of 4 MB uploads as well under a few hundred KB;
 *   2. uploaded to Storage under `defect-photos/{folder}/{stamp}-{name}`;
 *   3. recorded in the check as `{ name, path, url, w, h }` — the download URL plus
 *      the Storage path, so the image can be shown and its object deleted later.
 *
 * A failure at any step resolves `{ ok: false, error }` rather than throwing: an
 * inspection must still be saveable when one photo cannot be uploaded.
 */

/** The largest edge an uploaded photo keeps. Enough detail for a defect, not a wall. */
const MAX_EDGE = 1280;

/** JPEG quality: visually indistinguishable at this size, a fraction of the bytes. */
const JPEG_QUALITY = 0.82;

/** The Storage folder each form uploads under. */
export const PHOTO_FOLDERS = {
  qc: 'defect-photos/qc-product-check',
  inspection: 'defect-photos/inspection',
};

/** A filesystem-safe name for the Storage object. */
function safeName(name) {
  return String(name || 'photo')
    .replace(/\.[^.]+$/, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .slice(0, 40) || 'photo';
}

/** The unique object name: the moment, a random tail, then the readable name. */
function objectName(file) {
  const stamp = Date.now();
  const random = Math.random().toString(36).slice(2, 8);
  return `${stamp}-${random}-${safeName(file.name)}.jpg`;
}

/**
 * Reads a file and returns a downscaled JPEG blob plus its pixel size.
 *
 * Resolves `{ blob, width, height, preview }`: `blob` is what is uploaded, and
 * `preview` is a data URL of the SAME resized image, used for the on-page
 * thumbnail — so the form never needs a second read after the upload finishes.
 *
 * A file the browser cannot decode (a corrupt image) rejects, and the caller
 * reports it as a per-file error rather than failing the whole batch.
 */
export function compressImage(file, { maxEdge = MAX_EDGE, quality = JPEG_QUALITY } = {}) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      const width = image.naturalWidth || image.width;
      const height = image.naturalHeight || image.height;
      if (!width || !height) {
        reject(new Error('The image could not be read.'));
        return;
      }
      // Only shrink: a small image is uploaded at its own size rather than upscaled.
      const scale = Math.min(1, maxEdge / Math.max(width, height));
      const targetW = Math.max(1, Math.round(width * scale));
      const targetH = Math.max(1, Math.round(height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('This browser cannot resize images.'));
        return;
      }
      // A white backing, so a transparent PNG does not turn black in a JPEG.
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, targetW, targetH);
      ctx.drawImage(image, 0, 0, targetW, targetH);
      canvas.toBlob((blob) => {
        if (!blob) {
          reject(new Error('The image could not be prepared for upload.'));
          return;
        }
        resolve({
          blob,
          width: targetW,
          height: targetH,
          preview: canvas.toDataURL('image/jpeg', quality),
        });
      }, 'image/jpeg', quality);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('The image could not be opened. Please choose a different file.'));
    };
    image.src = url;
  });
}

/**
 * Uploads one photo and resolves the record entry for it.
 *
 * @param {File} file
 * @param {object} options
 * @param {string} options.folder      which form's folder (see `PHOTO_FOLDERS`)
 * @param {string} [options.reference] the check/order this photo belongs to, so a
 *                                     record can be traced back from Storage
 * @param {(percent:number)=>void} [options.onProgress]
 * @returns {Promise<{ok:true, photo:object}|{ok:false, error:string}>}
 */
export async function uploadDefectPhoto(file, { folder = PHOTO_FOLDERS.inspection, reference = '', onProgress } = {}) {
  if (!file) return { ok: false, error: 'No image was selected.' };
  if (!String(file.type || '').startsWith('image/')) {
    return { ok: false, error: `${file.name} is not an image file.` };
  }
  try {
    onProgress?.(10);
    const compressed = await compressImage(file);
    const path = `${folder}/${objectName(file)}`;
    const objectRef = ref(storage, path);
    // The record's own identity rides in the object's metadata, so a Storage file
    // can be traced to the check that produced it without a database lookup.
    const metadata = {
      contentType: 'image/jpeg',
      cacheControl: 'public,max-age=31536000',
      customMetadata: {
        originalName: String(file.name || ''),
        reference: String(reference || '').slice(0, 200),
      },
    };
    onProgress?.(35);
    await uploadBytes(objectRef, compressed.blob, metadata);
    onProgress?.(80);
    const url = await getDownloadURL(objectRef);
    onProgress?.(100);
    return {
      ok: true,
      photo: {
        name: String(file.name || 'photo'),
        path,
        url,
        width: compressed.width,
        height: compressed.height,
        // A small version of the uploaded image, for the thumbnail in the form and
        // in the detail drawer — never the full-size file again.
        preview: compressed.preview,
        uploaded_at: new Date().toISOString(),
      },
    };
  } catch (error) {
    const code = String(error?.code || '');
    const message = code === 'storage/unauthorized'
      ? 'You do not have permission to upload photos. Ask an administrator.'
      : code === 'storage/canceled'
        ? 'The upload was cancelled.'
        : code === 'storage/retry-limit-exceeded'
          ? 'The upload timed out. Please check the connection and try again.'
          : (error?.message || 'The photo could not be uploaded.');
    return { ok: false, error: `${file.name}: ${message}` };
  }
}

/**
 * Uploads several photos in order, reporting each one's progress.
 *
 * `onItem(file, state)` is called as `{ status: 'uploading'|'done'|'error',
 * percent, photo, error }`, so the form can render one row per file while the
 * batch runs. The returned `photos` holds the successes; `errors` the failures.
 */
export async function uploadDefectPhotos(files, options = {}) {
  const list = [...(files || [])];
  const photos = [];
  const errors = [];
  for (let index = 0; index < list.length; index += 1) {
    const file = list[index];
    options.onItem?.(file, index, { status: 'uploading', percent: 0 });
    // eslint-disable-next-line no-await-in-loop
    const result = await uploadDefectPhoto(file, {
      ...options,
      onProgress: (percent) => options.onItem?.(file, index, { status: 'uploading', percent }),
    });
    if (result.ok) {
      photos.push(result.photo);
      options.onItem?.(file, index, { status: 'done', percent: 100, photo: result.photo });
    } else {
      errors.push(result.error);
      options.onItem?.(file, index, { status: 'error', percent: 0, error: result.error });
    }
  }
  return { photos, errors };
}

/**
 * The URL to SHOW for a stored photo entry.
 *
 * Handles all three shapes a check can carry: the Storage entry written now
 * (`url`, with `preview` for a thumbnail), a legacy data URL (`data`), and a
 * bare URL string. Returns '' when there is nothing to show.
 */
export function photoSrc(photo) {
  if (!photo) return '';
  if (typeof photo === 'string') return photo;
  return photo.preview || photo.url || photo.data || '';
}

/** The full-size URL of a stored photo entry, or '' — the drawer links to this. */
export function photoFullSrc(photo) {
  if (!photo) return '';
  if (typeof photo === 'string') return photo;
  return photo.url || photo.data || '';
}

/**
 * Whether a photo still needs uploading.
 *
 * A picked file is held as `{ file, ... }` until its upload finishes; once it has
 * a `url` it is a stored entry. On inspection edit, the previously saved photos
 * open already stored, so they are never re-uploaded.
 */
export function isPendingPhoto(photo) {
  return Boolean(photo && photo.file);
}

/**
 * Confirms that Firebase Storage is configured without issuing a throwaway
 * cross-origin upload. Real uploads go through the Firebase SDK and report any
 * permission, network, or bucket error through `uploadDefectPhoto`.
 */
export async function checkPhotoStorage() {
  if (!storage?.app?.options?.storageBucket) {
    return { ok: false, reason: 'Photo storage is not configured. The inspection can still be saved without a photo.' };
  }
  return { ok: true };
}
