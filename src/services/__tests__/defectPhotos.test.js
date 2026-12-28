import { describe, it, expect, vi } from 'vitest';
import {
  photoSrc, photoFullSrc, isPendingPhoto, PHOTO_FOLDERS, checkPhotoStorage,
} from '../defectPhotos';

/**
 * Defect photo uploads.
 *
 * The upload itself needs a browser and a Firebase project, so it is exercised in
 * the app. What is tested here is the SHAPE the forms and the detail drawer rely
 * on: a photo entry is a Storage download URL with a small preview, and every
 * older shape (a bare URL, a data URL) still resolves to something displayable.
 */
describe('the defect photo helpers', () => {
  it('shows the small preview when there is one, and the download URL otherwise', () => {
    const stored = {
      name: 'seam.jpg',
      path: 'defect-photos/inspection/1-abc-seam.jpg',
      url: 'https://firebasestorage.googleapis.com/v0/b/x/o/seam.jpg?alt=media',
      preview: 'data:image/jpeg;base64,AAAA',
    };
    expect(photoSrc(stored)).toBe(stored.preview);
    expect(photoSrc({ url: stored.url })).toBe(stored.url);
    // A legacy entry, written before Storage, still displays.
    expect(photoSrc({ data: 'data:image/png;base64,BBBB' })).toBe('data:image/png;base64,BBBB');
    expect(photoSrc('https://example.com/a.jpg')).toBe('https://example.com/a.jpg');
    expect(photoSrc(null)).toBe('');
  });

  it('links to the full-size upload, never the thumbnail', () => {
    const stored = { url: 'https://example.com/full.jpg', preview: 'data:image/jpeg;base64,AA' };
    expect(photoFullSrc(stored)).toBe('https://example.com/full.jpg');
    expect(photoFullSrc({ data: 'data:image/png;base64,BB' })).toBe('data:image/png;base64,BB');
    expect(photoFullSrc(undefined)).toBe('');
  });

  it('treats only a picked File as pending', () => {
    expect(isPendingPhoto({ file: new Blob() })).toBe(true);
    expect(isPendingPhoto({ url: 'https://example.com/a.jpg' })).toBe(false);
    expect(isPendingPhoto(null)).toBe(false);
  });

  it('files each form\'s uploads under its own folder', () => {
    // A record traced from Storage alone still says which form produced it.
    expect(PHOTO_FOLDERS.qc).toMatch(/^defect-photos\//);
    expect(PHOTO_FOLDERS.inspection).toMatch(/^defect-photos\//);
    expect(PHOTO_FOLDERS.qc).not.toBe(PHOTO_FOLDERS.inspection);
  });

  it('does not send a raw cross-origin PUT while checking Storage configuration', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    try {
      await expect(checkPhotoStorage()).resolves.toEqual({ ok: true });
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      fetchSpy.mockRestore();
    }
  });
});
