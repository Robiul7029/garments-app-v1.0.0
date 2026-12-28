import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  SHIFTS, DEPARTMENTS,
  aqlPlan, AQL_LEVELS, INSPECTION_LEVELS, evaluateAql, defectRate, dhu, firstPassYield,
  validateInspectionForm, buildInspectionRecord, todayKey,
  orderChoices, qcStaffChoices, employeeIdForInspector, asOperationList,
  operationsForOrder, colorsForOrder, inspectionColorFigures,
} from '../../config/qualityEngine';
import {
  Field, TextInput, NumberInput, TextArea, NativeSelect, SearchSelect,
  Modal, Notice, Rate, goodLowTone, goodHighTone,
} from './QualityPrimitives';
import {
  QC_CHECK_TYPES,
  blankDefectRow,
  defectRowsOf,
  cleanDefectRows,
} from '../../config/hourlyEntryMode';
// The SHARED pieces: one colour card, one defect row, one OK strip — drawn and
// calculated identically on the QC Product Check form.
import { ColourCard, ColourTotalsCard, OkPcsStrip, DefectList } from './SharedQcPieces';
import {
  PHOTO_FOLDERS,
  uploadDefectPhoto,
  photoSrc,
  photoFullSrc,
  checkPhotoStorage,
} from '../../services/defectPhotos';

/**
 * ART BUTIQUE GARMENTS ERP — the three inspection forms.
 *
 * One component, three layouts, because the workflow is the same (pick the
 * order → count pieces → tag defects → save) and the differences are the
 * figures each inspection point records. Keeping them in one file means the
 * auto-fill, the validation, the draft and the read-out are written once.
 *
 * WHAT AUTO-FILLS (the brief's "retrieve production information, no duplicate
 * data entry"): choosing a PO fills the buyer, style and order quantity from
 * the shared order master; choosing the AQL level computes the sample size and
 * the acceptance / rejection numbers; every quantity box is recalculated live
 * into the three metrics.
 */

const DRAFT_KEY = 'qm-form-draft';

/**
 * The pass rate of one row of figures: (Checked − Defect) / Checked.
 *
 * ONE definition, used by every colour's badge and by the combined badge, so the
 * two can never be worked out two different ways. Zero-safe: nothing checked
 * reads 0, never NaN, and a defect count larger than the check reads 0 rather
 * than a negative rate. Rounded to one decimal, like the rest of the module.
 */
export function passRateFor(row = {}) {
  const checked = Math.max(0, Number(row?.checked) || 0);
  const defect = Math.max(0, Number(row?.defect) || 0);
  if (checked <= 0) return 0;
  return Math.round((Math.max(0, checked - defect) / checked) * 1000) / 10;
}

/**
 * A small read-only pass-rate badge that closes one colour column.
 *
 * It is a label, not an input: the rate is calculated, never typed. Muted while
 * the colour carries no checked figure, so a 0% that merely means "nothing
 * entered yet" is not mistaken for a measured zero.
 */
// eslint-disable-next-line no-unused-vars -- kept as the module's documented badge API
function PassRateBadge({ rate = 0, label = 'Pass rate', tone = '' }) {
  const idle = rate === 0 && tone !== 'total';
  return (
    <div
      className={`qm-pass-badge${tone ? ` qm-pass-badge-${tone}` : ''}${idle ? ' qm-pass-badge-idle' : ''}`}
      aria-label={`${label}: ${rate}%`}
    >
      <span>Pass Rate</span>
      <strong>{rate}%</strong>
    </div>
  );
}

/** Reads a saved draft for one inspection type (best-effort; never throws). */
export function readDraft(type) {
  try {
    const raw = window.localStorage.getItem(`${DRAFT_KEY}-${type}`);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

/** Saves a draft. Storage may be unavailable (private mode) — that is not an error. */
export function saveDraft(type, values) {
  try {
    const cleaned = { ...values };
    // Photos are large data URLs; a draft keeps the choice, not the pixels.
    cleaned.photos = [];
    window.localStorage.setItem(`${DRAFT_KEY}-${type}`, JSON.stringify(cleaned));
    return true;
  } catch {
    return false;
  }
}

export function clearDraft(type) {
  try {
    window.localStorage.removeItem(`${DRAFT_KEY}-${type}`);
  } catch {
    // Nothing to do — a draft is a convenience, not a record.
  }
}

/**
 * The orders a form can pick from, resolved from the shared masters.
 *
 * Delegates to `orderChoices` in config/qualityEngine, which is the one place
 * the order book, the legacy order master and the process sheets are folded into
 * a single list — so the dropdown, the auto-fill and the unit tests all read the
 * same mapping.
 */
export function orderOptionsFrom(masters = {}) {
  return orderChoices(masters);
}

/**
 * The empty-state message for a dropdown that has nothing to offer.
 *
 * "No match" is what a search box says when a filter excludes everything; it is
 * the wrong message for a list that is empty because the source module has no
 * records yet. The two are told apart here so the user is told what to DO.
 */
export function emptyListHint(kind, { loading = false } = {}) {
  if (loading) return 'Loading…';
  if (kind === 'orders') return 'No orders found. Add an order in Order Management → Order Input first.';
  if (kind === 'inspectors') return 'No QC staff found. Set a designation containing “QC” in Manpower Management → Line Deployment.';
  if (kind === 'operations') return 'No process sheet for this style. Upload one in Order Management → Process Sheet Upload.';
  return 'Nothing to select yet.';
}

/**
 * The operations the Operation Name field offers for the order being inspected.
 *
 * The list is the process sheet the Process Sheet Upload screen saved for that
 * style / order — nothing else. Operations already on the record are kept in the
 * list so an edit never silently drops one, and an operation already in use on
 * another check is offered as a fallback only when the order has no sheet at all
 * (a factory that has not uploaded one yet must still be able to record a check).
 *
 * @param {object} masters  { processSheets, operations }
 * @param {object} values   the form's current values ({ orderNo, style, operations })
 * @param {Array}  orders   the resolved order choices (see `orderOptionsFrom`)
 */
export function operationOptionsFor(masters = {}, values = {}, orders = []) {
  const order = orders.find((o) => (
    (values.orderId && String(o.orderId || '') === String(values.orderId))
    || (!values.orderId
      && String(o.orderNo || '') === String(values.orderNo || '')
      && (!values.style || String(o.style || '') === String(values.style)))
  ));
  const fromOrder = Array.isArray(order?.operations) && order.operations.length > 0
    ? order.operations
    : operationsForOrder(masters.processSheets || [], {
      style: order?.style || values.style,
      orderNo: order?.orderNo || values.orderNo,
    });
  const chosen = Array.isArray(values.operations) ? values.operations : [];
  const inUse = fromOrder.length === 0 ? distinctOf(masters.operations, '') : [];
  const seen = new Set();
  const out = [];
  [...fromOrder, ...chosen, ...inUse].forEach((name) => {
    const clean = String(name || '').trim();
    if (!clean || seen.has(clean.toLowerCase())) return;
    seen.add(clean.toLowerCase());
    out.push({
      value: clean,
      label: clean,
      hint: fromOrder.some((n) => String(n).toLowerCase() === clean.toLowerCase()) ? 'On this order' : '',
    });
  });
  return out;
}

/** Bind the selected order's metadata without requiring visible duplicate fields. */
export function applyOrderSelection(values = {}, order = null, { isEndLine = false, processSheets = [] } = {}) {
  if (!order) {
    return {
      ...values,
      orderId: '',
      order_id: '',
      orderNo: '',
      styleNo: '',
      buyer: '',
      style: '',
      poNo: '',
      poQty: '',
      modelNo: '',
      modelName: '',
      workType: '',
      productType: '',
      line: '',
      department: 'Sewing',
      operations: [],
      operation: '',
    };
  }

  const pickedPo = order.poNumbers?.length === 1 ? order.poNumbers[0] : order.poNo || '';
  const pickedOrderNo = order.orderNo || order.value || '';
  const poNo = pickedPo && (pickedPo !== pickedOrderNo || order.poNoExplicit) ? pickedPo : '';
  const sheetOperations = Array.isArray(order.operations) && order.operations.length > 0
    ? order.operations
    : operationsForOrder(processSheets, { style: order.style, orderNo: order.orderNo });
  const operations = isEndLine ? sheetOperations : [];
  return {
    ...values,
    orderId: order.orderId || '',
    order_id: order.orderId || '',
    orderNo: pickedOrderNo,
    buyer: order.buyer || '',
    style: order.style || '',
    styleNo: order.style || '',
    poNo,
    poQty: order.orderQty > 0 ? order.orderQty : '',
    modelNo: order.modelNo || '',
    modelName: order.modelName || '',
    workType: order.workType || '',
    productType: order.productType || '',
    line: order.line || '',
    department: order.department || 'Sewing',
    operations,
    operation: operations.join(', '),
  };
}

/**
 * The inline end-line inspection form (Inline + End-Line).
 *
 * `type` is 'inline' or 'endline'. The defect rows (type/category/severity/qty)
 * are what make DHU different from the defect rate: one garment can carry
 * several defects, and the form lets the QC record each one.
 */
export function InlineInspectionForm({
  open, type = 'inline', editing, masters = {}, defectLibrary = [], onClose, onSave, canSave = true,
  onTypeChange,
}) {
  // ---- ONE FORM, TWO INSPECTION POINTS ----
  // Inline and End-Line are two rows of two different tables, so `type` stays the
  // record's type. The form is switched live from its own headline, which is how
  // an entry is moved from one to the other — `editing.type` is the type the row
  // was loaded as, so switching back before saving still updates the original row.
  const [entryType, setEntryType] = useState(type);
  useEffect(() => { setEntryType(type); }, [type]);
  const isEndLine = entryType === 'endline';
  const switchType = (next) => {
    if (!next || next === entryType) return;
    setEntryType(next);
    onTypeChange?.(next);
  };
  const blank = useMemo(() => ({
    date: todayKey(),
    shift: 'Day',
    orderNo: '',
    buyer: '',
    style: '',
    poNo: '',
    poQty: '',
    modelNo: '',
    modelName: '',
    workType: '',
    productType: '',
    line: '',
    department: 'Sewing',
    operation: '',
    operations: [],
    // The colours of the selected order that this check covers. Each chosen
    // colour carries its own checked / defect quantity (see `colorQty`).
    colors: [],
    colorQty: {},
    operatorId: '',
    inspector: '',
    checkedQty: '',
    defectQty: '',
    alterQty: '',
    reworkQty: '',
    rejectQty: '',
    passedQty: '',
    totalOutput: '',
    // WHICH INSPECTION POINT this check is: the same three options the Daily
    // Production QC form offers, so one check type names the same thing on both
    // screens. It follows the form's own Inline / End-Line switch by default.
    checkType: '',
    defects: [],
    photos: [],
    remarks: '',
    status: 'Pending',
  }), []);

  const [values, setValues] = useState(blank);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const [draftNotice, setDraftNotice] = useState('');
  const [photoError, setPhotoError] = useState('');
  // The upload queue: one row per picked file while it is compressed and sent, so a
  // slow connection shows exactly which image is in flight.
  const [uploads, setUploads] = useState([]);
  const [uploading, setUploading] = useState(false);
  // Whether this browser can put a file in Firebase Storage at all. Without the
  // Storage CORS rule for this origin the SDK retries the upload for minutes and
  // nothing ever appears; a HEAD of the bucket answers in a moment, so the form can
  // say so instead. `null` = not checked yet.
  const [storageReady, setStorageReady] = useState(null);
  const [operationPickerOpen, setOperationPickerOpen] = useState(false);
  const fileRef = useRef(null);
  // The closed picker box sits in one cell of the form's grid, so its own width
  // IS the room a colour chip has. It reports that width and shows a third chip
  // only when a third one actually fits.
  const colorTrackRef = useRef(0);
  const measureColorControl = (node) => {
    if (node) colorTrackRef.current = node.getBoundingClientRect().width;
  };

  /**
   * Whether Firebase Storage is configured, asked once when the dialog opens.
   * The actual upload uses the Firebase SDK and reports request failures on the form.
   */
  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;
    checkPhotoStorage().then((result) => {
      if (!cancelled) setStorageReady(result);
    });
    return () => { cancelled = true; };
  }, [open]);

  const orderOptions = useMemo(() => orderOptionsFrom(masters), [masters]);
  // The QC staff come from Manpower Management's directory, filtered to the QC
  // designation, and each carries the Employee ID the Operator / Inspector ID
  // field is filled from.
  const qcStaff = useMemo(() => qcStaffChoices(masters.employees || []), [masters.employees]);

  // Opening the dialog loads the row being edited, or the saved draft, or a
  // blank form — in that order. A draft is never loaded over an edit.
  useEffect(() => {
    if (!open) return;
    if (editing) {
      // A stored row keeps its operations as one comma-separated string; the form
      // edits them as a list, so the string is split back into chips on open.
      setValues({
        ...blank,
        ...editing,
        operations: asOperationList(editing.operations, editing.operation),
        // The defect log, the proof photos and the remarks re-open with the row.
        defects: defectRowsOf(editing),
        photos: Array.isArray(editing.photos) ? editing.photos : [],
        remarks: editing.remarks ?? editing.comments ?? '',
        checkType: editing.checkType || editing.check_type || '',
      });
      setDraftNotice('');
    } else {
      const draft = readDraft(entryType);
      setValues(draft
        ? {
          ...blank,
          ...draft,
          colors: Array.isArray(draft.colors) ? draft.colors : [],
          colorQty: draft.colorQty && typeof draft.colorQty === 'object' ? draft.colorQty : {},
          defects: Array.isArray(draft.defects) ? draft.defects : [],
          // The three figures the OK calculation needs are always strings, so a
          // restored draft cannot put `undefined` into a number box.
          alterQty: draft.alterQty ?? '',
          reworkQty: draft.reworkQty ?? '',
        }
        : blank);
      setDraftNotice(draft ? 'A saved draft was restored.' : '');
    }
    setErrors({});
  }, [open, editing, type, blank]);

  const checked = Number(values.checkedQty) || 0;
  const defective = Number(values.defectQty) || 0;
  const occurrences = (values.defects || []).reduce((sum, d) => sum + (Number(d.qty) || 0), 0);
  const passed = isEndLine
    ? Number(values.passedQty) || 0
    : Math.max(0, checked - defective);

  // ---- COLOR-WISE QUANTITIES ARE THE INPUT ----
  // With at least one colour chosen, every quantity is entered on that colour's
  // row, and the main boxes above become read-only copies of the sums. With no
  // colour chosen the main boxes stay the ordinary, editable entry point.
  const colorQtyRows = Array.isArray(values.colors) ? values.colors : [];
  const hasColorRows = colorQtyRows.length > 0;
  // A figure only counts once the QC has actually put something in a colour row.
  // Until then the boxes stay editable, so selecting the colours does not wipe
  // a quantity that was already typed the standard way.
  const colorFigures = useMemo(() => inspectionColorFigures(values), [values]);
  const colorQtyActive = hasColorRows
    && (colorFigures.checked > 0 || colorFigures.defect > 0 || colorFigures.passed > 0);

  const live = {
    checked,
    defective,
    occurrences,
    defectRate: defectRate(defective, checked),
    dhu: dhu(occurrences, checked),
    fpy: isEndLine ? firstPassYield(passed, checked) : firstPassYield(passed, checked),
  };

  function set(patch) {
    setValues((prev) => {
      let next = { ...prev, ...patch };
      // ---- ORDER NO. AUTO-FILL ----
      // Choosing an order fills its explicit PO, PO Qty, model details, buyer,
      // style, production line, department and process-sheet operations. Missing
      // values stay blank rather than being guessed from a different field.
      if (patch.orderId !== undefined || patch.orderNo !== undefined) {
        const order = patch.orderId !== undefined
          ? orderOptions.find((o) => o.value === patch.orderId)
          : orderOptions.find((o) => (
            o.orderNo === patch.orderNo
            && (!next.style || o.style === next.style)
          ));
        next = applyOrderSelection(next, order || null, {
          isEndLine,
          processSheets: masters.processSheets || [],
        });
        if (!order && patch.orderNo) next.orderNo = patch.orderNo;
        if (!order && patch.orderId) next.orderId = patch.orderId;
        if (!order && patch.styleNo) {
          next.style = patch.styleNo;
          next.styleNo = patch.styleNo;
        }
        // A different order means different colours: the selection and its
        // quantities are cleared rather than left over from the previous order.
        next.colors = [];
        next.colorQty = {};
      }
      if (patch.colors !== undefined) {
        // Deselecting a colour drops its row and its quantities with it.
        const kept = {};
        (patch.colors || []).forEach((name) => {
          if (next.colorQty?.[name] !== undefined) kept[name] = next.colorQty[name];
        });
        next.colorQty = kept;
        // ---- A JUST-DESELECTED COLOUR KEEPS ITS FIGURES ----
        // The main boxes mirror the colour rows (below). If the colours left behind
        // hold no figure — because the one colour carrying them was just removed —
        // mirroring would overwrite the boxes with 0 and the entered values would
        // look like they vanished. Only a form with NO colour at all hands the boxes
        // back empty; otherwise they keep what they held.
        if ((patch.colors || []).length > 0) {
          const keptTotals = inspectionColorFigures(next);
          if (keptTotals.checked <= 0 && keptTotals.defect <= 0 && keptTotals.passed <= 0) {
            return next;
          }
        }
      }
      if (patch.colorQty !== undefined) {
        const merged = { ...(next.colorQty || {}) };
        Object.keys(patch.colorQty).forEach((name) => {
          merged[name] = { ...(merged[name] || {}), ...(patch.colorQty[name] || {}) };
        });
        next.colorQty = merged;
      }
      // ---- COLOR ROWS -> MAIN QUANTITY BOXES ----
      // The main boxes mirror the colour rows. They are written here as well as
      // derived for display, because the record builder and the draft read the
      // stored values, not the rendered ones.
      const colorTouched = patch.colors !== undefined || patch.colorQty !== undefined;
      if (colorTouched) {
        const totals = inspectionColorFigures(next);
        const usingColors = Array.isArray(next.colors) && next.colors.length > 0
          && (totals.checked > 0 || totals.defect > 0 || totals.passed > 0);
        if (usingColors) {
          next.checkedQty = String(totals.checked);
          if (isEndLine) {
            next.passedQty = String(totals.passed);
          } else {
            next.defectQty = String(totals.defect);
          }
        } else if ((next.colors || []).length === 0) {
          // Every colour was removed — hand the boxes back, empty and editable.
          next.checkedQty = '';
          if (isEndLine) next.passedQty = '';
          else next.defectQty = '';
          // The colour-wise Alter / Rework / Reject are removed with the colours, so
          // the boxes cannot keep a figure that no longer has a card behind it.
          next.alterQty = '';
          next.reworkQty = '';
          next.rejectQty = '';
        }
      }
      // ---- QC INSPECTOR -> EMPLOYEE ID ----
      // Picking a QC from the roster writes their Employee ID into the Operator /
      // Inspector ID box, so the record is traceable to a person, not a name.
      if (patch.inspector !== undefined) {
        const employeeId = employeeIdForInspector(qcStaff, patch.inspector);
        if (employeeId) next.operatorId = employeeId;
      }
      // The multi-select is the source of truth for the operations; the stored
      // single string is kept in step so every existing reader still finds it.
      if (patch.operations !== undefined) {
        next.operation = (patch.operations || []).join(', ');
      }
      if (patch.defects !== undefined) {
        const total = patch.defects.reduce((sum, d) => sum + (Number(d.qty) || 0), 0);
        // The defect log only ever RAISES the typed Defect Qty, and it is skipped
        // while the colour rows own that box — otherwise adding a defect row would
        // overwrite the colour-wise total the QC is reading.
        const colorOwnsBox = Array.isArray(next.colors) && next.colors.length > 0
          && inspectionColorFigures(next).defect > 0;
        if (!isEndLine && !colorOwnsBox) {
          next.defectQty = total > (Number(next.defectQty) || 0) ? String(total) : next.defectQty;
        }
      }
      return next;
    });
    setErrors((prev) => {
      if (!errors[Object.keys(patch)[0]]) return prev;
      const next = { ...prev };
      Object.keys(patch).forEach((key) => delete next[key]);
      return next;
    });
  }

  function addDefectRow() {
    set({ defects: [...(values.defects || []), { ...blankDefectRow(), category: 'Stitching Defects', severity: 'Major', code: '' }] });
  }

  function updateDefectRow(index, patch) {
    const rows = [...(values.defects || [])];
    rows[index] = { ...rows[index], ...patch };
    if (patch.name) {
      const library = defectLibrary.find((d) => d.name === patch.name);
      if (library) {
        rows[index].category = library.category;
        rows[index].severity = library.severity;
        rows[index].code = library.code || '';
      }
    }
    set({ defects: rows });
  }

  function removeDefectRow(index) {
    set({ defects: (values.defects || []).filter((_, i) => i !== index) });
  }

  /**
   * Attaches inspection proof images — uploaded to Firebase Storage.
   *
   * Each file is downscaled on the client, uploaded, and recorded with the
   * download URL it comes back with. Nothing base64 is written into the Firestore
   * record, so the inspection document stays small whatever the photo's size.
   *
   * One row per file shows its progress; a failure is reported against THAT file
   * and the remaining uploads continue, so one bad image never loses the batch.
   */
  async function onPhotoPicked(event) {
    const files = [...(event.target.files || [])].slice(0, 3);
    // Let the same file be picked again after a removal.
    event.target.value = '';
    setPhotoError('');
    if (!files.length) return;
    setUploading(true);
    setUploads(files.map((file) => ({ name: file.name, status: 'uploading', percent: 0 })));
    try {
      for (let index = 0; index < files.length; index += 1) {
        const file = files[index];
        const result = await uploadDefectPhoto(file, {
          folder: PHOTO_FOLDERS.inspection,
          reference: [values.orderNo, values.date].filter(Boolean).join(' | '),
          onProgress: (percent) => setUploads((prev) => prev.map((row, i) => (
            i === index ? { ...row, percent } : row
          ))),
        });
        setUploads((prev) => prev.map((row, i) => (i === index
          ? { ...row, status: result.ok ? 'done' : 'error', percent: result.ok ? 100 : row.percent, error: result.error || '' }
          : row)));
        if (result.ok) {
          setValues((prev) => ({ ...prev, photos: [...(prev.photos || []), result.photo] }));
        } else {
          setPhotoError(result.error);
        }
      }
    } finally {
      setUploading(false);
    }
  }

  function submit() {
    // The line is only demanded when the selected order names one. An order with
    // no line is saved without it rather than blocking on a field the user has no
    // correct value for.
    const { valid, errors: nextErrors } = validateInspectionForm(isEndLine ? 'endline' : 'inline', {
      ...values,
      orderHasLine: Boolean(String(selectedOrder?.line || '').trim()),
    });
    if (!valid) {
      setErrors(nextErrors);
      return;
    }
    setBusy(true);
    try {
      const record = buildInspectionRecord(isEndLine ? 'endline' : 'inline', {
        ...values,
        // The defect log is stored cleaned: blank rows dropped, quantities numeric.
        defects: cleanDefectRows(values.defects),
        // The check type travels with the record, so the Quality Control screen and
        // the Daily Production QC form name the same inspection point.
        checkType: values.checkType || (isEndLine ? 'End Line Check' : 'Inline Check'),
      });
      // The switched type travels with the record, so the page writes the row to
      // the table that matches what the QC chose, not the one it was opened as.
      if (entryType !== type) record.formType = entryType;
      onSave?.(record);
      clearDraft(entryType);
    } finally {
      setBusy(false);
    }
  }

  function saveDraftNow() {
    const ok = saveDraft(entryType, values);
    setDraftNotice(ok ? 'Draft saved on this device.' : 'This browser will not store a draft (private mode).');
  }

  // The header is the plain module name — no "New" prefix — and no subtitle, so
  // the dialog opens straight onto the fields. The type switch sits in the
  // headline itself: one form, and the heading is what tells the two apart.
  // The inspector list is the QC roster; a name already on the record (an older
  // check, or a QC who has since left) is kept so an edit never blanks it.
  const inspectorOptions = useMemo(() => {
    const list = qcStaff.map((s) => ({ value: s.value, label: s.label, hint: s.hint }));
    if (values.inspector && !list.some((o) => o.value === values.inspector)) {
      list.unshift({ value: values.inspector, label: values.inspector, hint: 'On this record' });
    }
    return list;
  }, [qcStaff, values.inspector]);
  const lineOptions = distinctOf(masters.lines, values.line);
  // The operations offered are the selected order's own process sheet (see
  // `operationOptionsFor`), so the dropdown lists exactly what was uploaded for
  // this style / order.
  const operationOptions = useMemo(
    () => operationOptionsFor(masters, values, orderOptions),
    [masters, values, orderOptions],
  );
  // The order the form is bound to — the source of the read-only summary strip.
  const selectedOrder = useMemo(
    () => orderOptions.find((o) => (
      (values.orderId && String(o.orderId || '') === String(values.orderId))
      || (!values.orderId
        && o.orderNo === values.orderNo
        && (!values.style || o.style === values.style))
    )) || null,
    [orderOptions, values.orderId, values.orderNo, values.style],
  );
  // The colours the selected order carries; the picker offers exactly these.
  const orderColors = useMemo(
    () => (selectedOrder ? colorsForOrder(masters, selectedOrder) : []),
    [masters, selectedOrder],
  );
  // One input box per chosen colour, plus the running total across all of them.
  const colorRows = Array.isArray(values.colors) ? values.colors : [];
  const colorTotals = colorRows.reduce((acc, name) => {
    const row = values.colorQty?.[name] || {};
    return {
      checked: acc.checked + (Number(row.checked) || 0),
      alter: acc.alter + (Number(row.alter) || 0),
      defect: acc.defect + (Number(row.defect) || 0),
      rework: acc.rework + (Number(row.rework) || 0),
    };
  }, { checked: 0, alter: 0, defect: 0, rework: 0 });
  // The figures the MAIN boxes display: the colour sums once the colour cards hold
  // a figure, otherwise what was typed straight into the boxes. Derived, never
  // written back into state, so typing in one place cannot blank another.
  const colorDriven = colorQtyActive;
  const shownChecked = colorDriven ? colorTotals.checked : checked;
  const shownAlter = colorDriven ? colorTotals.alter : (Number(values.alterQty) || 0);
  const shownDefect = colorDriven ? colorTotals.defect : defective;
  const shownRework = colorDriven ? colorTotals.rework : (Number(values.reworkQty) || 0);

  return (
    <Modal
      open={open}
      wide
      title={(
        <span className="qm-form-type-switch">
          {[['inline', 'Quality Inspection'], ['endline', 'End-Line Quality Inspection']].map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`qm-form-type-btn${entryType === key ? ' qm-form-type-active' : ''}`}
              aria-pressed={entryType === key}
              onClick={() => switchType(key)}
            >
              {label}
            </button>
          ))}
        </span>
      )}
      subtitle="One form for both inspection points — switch the inspection in the title."
      onClose={onClose}
      closeOnEscape={!operationPickerOpen}
      footer={(
        <>
          <button type="button" className="qm-btn qm-btn-ghost" onClick={saveDraftNow}>💾 Save draft</button>
          <button type="button" className="qm-btn qm-btn-outline" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="button" className="qm-btn qm-btn-primary" onClick={submit} disabled={busy || uploading || !canSave}>
            {busy ? 'Saving…' : uploading ? 'Uploading photos…' : 'Save'}
          </button>
        </>
      )}
    >
      <div className={isEndLine ? 'qm-inspection-form' : 'qm-inspection-form qm-inline-inspection-form'}>
      {draftNotice && <Notice kind="info" onDismiss={() => setDraftNotice('')}>{draftNotice}</Notice>}
      {!canSave && <Notice kind="error">Your role can read this module but not record an inspection.</Notice>}

      <section className="qm-form-section">
        <h4 className="qm-form-section-title"><span>1</span> Inspection details</h4>
        <div className="qm-form-grid">
          <Field label="Inspection Date" required error={errors.date}>
            <TextInput
              type="date"
              className="qm-input qm-date-input"
              value={values.date}
              error={errors.date}
              onChange={(e) => set({ date: e.target.value })}
            />
          </Field>
          <Field label="Shift">
            <NativeSelect value={values.shift} options={SHIFTS} onChange={(e) => set({ shift: e.target.value })} />
          </Field>
          {/*
            * CHECK TYPE — the same three options the Daily Production QC form
            * offers, so one inspection point is named the same way on both screens.
            * It opens on the point the form was switched to, and changing it moves
            * the form to that point's layout.
            */}
          <Field label="Check Type" required>
            <NativeSelect
              value={values.checkType || (isEndLine ? 'End Line Check' : 'Inline Check')}
              options={QC_CHECK_TYPES.map((t) => ({ value: t.value, label: t.label }))}
              onChange={(e) => {
                const next = e.target.value;
                set({ checkType: next });
                if (next === 'End Line Check' && !isEndLine) switchType('endline');
                if (next === 'Inline Check' && isEndLine) switchType('inline');
              }}
            />
          </Field>
          <Field
            label="Style No"
            required
            error={errors.orderNo}
            hint={isEndLine ? 'Order details fill in automatically from the selected order.' : ''}
          >
            <SearchSelect
              value={selectedOrder?.value || ''}
              options={orderOptions}
              onChange={(v) => set({ orderId: v })}
              placeholder="Select style..."
              emptyMessage={emptyListHint('orders')}
              allowAdd={isEndLine}
              addLabel="Use Style No"
            />
          </Field>
          {/*
            * INLINE QC — ONE ORDER DROPDOWN, NOTHING ELSE TO TYPE.
            *
            * The buyer, style, PO number, PO quantity, model number, model name,
            * work type and product category are all read-only copies of the order
            * master. Showing them as boxes made the form look like it wanted them
            * typed again, so they are hidden here and bound under the hood by
            * `applyOrderSelection` — the record still stores every one of them.
            * The End-Line form keeps them visible (it is the shipment-facing check).
            */}
          {isEndLine && (
            <>
          <Field label="PO Number" hint="A separate purchase order reference. It is not the PO quantity.">
            <TextInput value={values.poNo} onChange={(e) => set({ poNo: e.target.value })} placeholder="Enter PO Number" />
          </Field>
          <Field label="Buyer" hint="From the order.">
            <SearchSelect value={values.buyer} options={distinctOf(masters.buyers, values.buyer)} onChange={(v) => set({ buyer: v })} allowAdd addLabel="Add buyer" />
          </Field>
          <Field label="Style Number" hint="From the order.">
            <SearchSelect value={values.style} options={distinctOf(masters.styles, values.style)} onChange={(v) => set({ style: v })} allowAdd addLabel="Add style" />
          </Field>
          <Field label="PO Qty (pcs)" hint="Quantity from the selected order.">
            <NumberInput value={values.poQty} readOnly placeholder="Filled from the order" />
          </Field>
          <Field label="Model Number" hint="From the selected order.">
            <TextInput value={values.modelNo} readOnly placeholder="Not provided" />
          </Field>
          <Field label="Model Name" hint="From the selected order.">
            <TextInput value={values.modelName} readOnly placeholder="Not provided" />
          </Field>
          <Field label="Work Type / Product Description" hint="From the selected order.">
            <TextInput value={values.workType} readOnly placeholder="Not provided" />
          </Field>
          <Field label="Pants Type / Product Category" hint="From the selected order.">
            <TextInput value={values.productType} readOnly placeholder="Not provided" />
          </Field>
            </>
          )}
          {!isEndLine && <OrderSummaryStrip order={selectedOrder} />}
          <Field
            label="Production Line"
            required={Boolean(String(selectedOrder?.line || '').trim())}
            error={errors.line}
            hint={isEndLine ? 'From the order — change it if the check is on another line.' : ''}
          >
            <SearchSelect value={values.line} options={lineOptions} onChange={(v) => set({ line: v })} allowAdd addLabel="Add line" />
          </Field>
          <Field label="QC Inspector" required error={errors.inspector} hint={isEndLine ? 'QC-designated staff from Manpower Management — the Employee ID fills in.' : ''}>
            <SearchSelect
              value={values.inspector}
              options={inspectorOptions}
              onChange={(v) => set({ inspector: v })}
              placeholder="Select QC Inspector"
              emptyMessage={emptyListHint('inspectors')}
              allowAdd
              addLabel="Add inspector"
            />
          </Field>
          {isEndLine && (
            <Field label="Operator / Inspector ID" hint="Filled from the selected QC Inspector.">
              <TextInput value={values.operatorId} onChange={(e) => set({ operatorId: e.target.value })} placeholder="e.g. EMP-004" />
            </Field>
          )}
          {!isEndLine && (
            <Field label="Process Name" span={2}>
              <OperationMultiSelect
                value={values.operations || []}
                options={operationOptions}
                onChange={(v) => set({ operations: v })}
                placeholder="Select Process Name"
                emptyMessage={emptyListHint('operations')}
                onDialogOpenChange={setOperationPickerOpen}
              />
            </Field>
          )}
        </div>
      </section>

      <section className="qm-form-section">
        <h4 className="qm-form-section-title"><span>2</span> Quantities</h4>
        {/*
          * COLOUR SITS HERE, DIRECTLY ABOVE THE QUANTITIES IT DRIVES.
          *
          * Picking the colours in Inspection Details put the control far from the
          * figures it decides (which boxes are editable, how many colour columns
          * appear below). It now heads this section, like the Daily Production
          * view, and each chosen colour becomes its own column block underneath.
          * Labels stay English like the rest of the form.
          */}
        <div className="qm-qty-color-field">
          <Field
            label="Color"
            hint={!selectedOrder
              ? 'Select an Order Number first.'
              : (orderColors.length ? '' : 'This order names no colour. Add one below.')}
          >
            <ColorMultiSelect
              value={colorRows}
              options={orderColors}
              disabled={!selectedOrder}
              label=""
              emptyMessage={selectedOrder ? 'No colours on this order — type to add one.' : 'Select an Order Number first.'}
              onChange={(v) => set({ colors: v })}
              onQtyBoxWidth={() => colorTrackRef.current || 0}
              onControlNode={measureColorControl}
            />
          </Field>
        </div>
        {/*
          * THE QUANTITY BOXES SIT ON ONE ROW.
          *
          * The form's grid is two columns wide, so four boxes wrapped into two
          * rows of two. The boxes are one set of figures read together and are
          * short, so they get a row of their own whose column count follows how
          * many boxes the type actually shows (four inline, five end-line).
          */}
        <div className="qm-form-grid qm-qty-grid">
          {isEndLine && (
            <Field label="Total Output (pcs)" hint="What the line handed over.">
              <NumberInput value={values.totalOutput} onChange={(e) => set({ totalOutput: e.target.value })} />
            </Field>
          )}
          {/*
            * THE QUANTITY FIELDS — one name per figure, and the name says which
            * figure it is. "Checked Qty" is what the QC counted, "Defect Qty" is the
            * pieces carrying a defect, "Rework Qty" / "Reject Qty" are the pieces
            * sent back or refused. The stored keys are unchanged (`checkedQty`,
            * `defectQty`, `reworkQty`, `rejectQty`, `passedQty`, `totalOutput`).
            */}
          <Field
            label="Checked Qty (pcs)"
            required
            error={errors.checkedQty}
            hint={colorQtyActive
              ? 'Sum of the colour columns below.'
              : (isEndLine ? 'Pieces the QC actually inspected.' : '')}
          >
            <NumberInput
              value={values.checkedQty}
              error={errors.checkedQty}
              readOnly={colorQtyActive}
              onChange={(e) => set({ checkedQty: e.target.value })}
            />
          </Field>
          {isEndLine ? (
            <Field
              label="Passed Qty (pcs)"
              required
              error={errors.passedQty}
              hint={colorQtyActive ? '' : 'Pieces that passed the check.'}
            >
              <NumberInput
                value={values.passedQty}
                error={errors.passedQty}
                readOnly={colorQtyActive}
                onChange={(e) => set({ passedQty: e.target.value })}
              />
            </Field>
          ) : null}
          {!isEndLine && (
            <Field
              label="Defect Qty (pcs)"
              error={errors.defectQty}
              hint=""
            >
              <NumberInput
                value={values.defectQty}
                error={errors.defectQty}
                readOnly={colorQtyActive}
                onChange={(e) => set({ defectQty: e.target.value })}
              />
            </Field>
          )}
          <Field label="Alter Qty (pcs)" error={errors.alterQty}>
            <NumberInput value={values.alterQty} onChange={(e) => set({ alterQty: e.target.value })} />
          </Field>
          <Field
            label="Rework Pcs"
            error={errors.reworkQty}
            hint="Pieces sent back for rework — taken off OK Pcs."
          >
            <NumberInput value={values.reworkQty} onChange={(e) => set({ reworkQty: e.target.value })} />
          </Field>
          <Field label="Reject Qty (pcs)">
            <NumberInput value={values.rejectQty} onChange={(e) => set({ rejectQty: e.target.value })} />
          </Field>
        </div>

        {/*
          * COLOR-WISE QUANTITIES.
          *
          * One row per selected colour, in the order the colours were chosen.
          * These rows are the input whenever colours are selected: the boxes
          * above are their sums and are read-only, so the same pieces cannot be
          * counted twice. With no colour selected this block is not rendered and
          * the boxes above stay the ordinary editable entry.
          */}
        {hasColorRows && (
          <div className="qm-color-columns">
            <div className="qm-color-columns-head">
              <span>Color-wise quantities</span>
              <span>Enter each color separately — the totals above add them up.</span>
            </div>
            {/*
              * ONE BLOCK PER COLOUR, IN VERTICAL COLUMNS — the Daily Production
              * layout. Each colour is a bordered block carrying its own stack of
              * figure fields, so blocks sit side by side as columns on a wide
              * dialog and wrap to a grid on a narrow one. The last block is the
              * read-only sum, never an input.
              */}
            {/*
              * THE SAME HORIZONTAL CARD AS THE DAILY PRODUCTION QC FORM.
              *
              * Each colour is one full-width card: its typed figures on one row
              * (Total Checked / Check Quantity, Alter Pcs, Defect / Reject Pcs,
              * Rework Pcs), then the calculated OK Pcs / Check Complete with the
              * three calculated metrics BESIDE it on the same row. The two forms
              * therefore read identically, and a figure is typed once.
              */}
            <div className="qc-color-data-list" role="group" aria-label="Color-wise quantities">
              {colorQtyRows.map((name) => (
                <ColourCard
                  key={`cq-${name}`}
                  colour={name}
                  row={values.colorQty?.[name] || {}}
                  totalLabel="Total Checked"
                  reworkLabel="Rework Pcs"
                  onChange={(field, value) => set({ colorQty: { [name]: { [field]: value } } })}
                />
              ))}
              <ColourTotalsCard totals={colorTotals} totalLabel="Total Checked" reworkLabel="Rework Pcs" />
            </div>
            {!colorQtyActive && (
              <p className="qm-hint">
                Enter the figures for each colour. The boxes above then become read-only totals.
              </p>
            )}
          </div>
        )}

        {/*
          * OK PCS / CHECK COMPLETE — the brief's auto-calculation, stated once:
          *
          *   OK Pcs = Total Checked - (Alter Pcs + Defect / Reject Pcs + Rework Pcs)
          *
          * Read-only and recomputed on every keystroke, from the colour cards once
          * they hold figures, otherwise from the boxes above.
          */}
        <OkPcsStrip
          totals={{ checked: shownChecked, alter: shownAlter, defect: shownDefect, rework: shownRework }}
          totalLabel="Total Checked"
          reworkLabel="Rework Pcs"
          fromColours={colorDriven}
        />

        <div className="qm-live-readout">
          <div><span>Inspected</span><strong>{live.checked.toLocaleString()}</strong></div>
          <div><span>Defective</span><strong>{live.defective.toLocaleString()}</strong></div>
          <div><span>Defect Occurrences</span><strong>{live.occurrences.toLocaleString()}</strong></div>
          <div><span>Defect Rate</span><Rate value={live.defectRate} tone={goodLowTone(live.defectRate)} /></div>
          <div><span>DHU</span><strong>{live.dhu}</strong></div>
          <div><span>First Pass Yield</span><Rate value={live.fpy} tone={goodHighTone(live.fpy)} /></div>
        </div>
        {isEndLine && (
          <p className="qm-hint">
            Defect Rate counts defective pieces; DHU counts every defect occurrence — one garment can carry several defects.
          </p>
        )}
      </section>

      {/*
        * DEFECTS FOUND, PROOF PHOTOS AND COMMENTS — on BOTH inspection points.
        *
        * The defect rows are the detailed log behind the counts (one row per fault,
        * with its own quantity), the photos are the inspection proof, and the
        * remarks are the supervisor's notes. All three are optional.
        */}
      <section className="qm-form-section">
        <h4 className="qm-form-section-title"><span>3</span> Defects found</h4>
          {/* THE SHARED ROW: Defect Type / Category / Severity / Qty — the same
              four columns and the same controls the QC Product Check form uses. */}
          <DefectList
            rows={values.defects || []}
            defectTypes={defectLibrary.map((d) => d.name).filter(Boolean)}
            onChange={(index, patch) => {
              if (patch.__remove) removeDefectRow(index);
              else updateDefectRow(index, patch);
            }}
            onAdd={addDefectRow}
            emptyText="No defect rows yet."
          />

          <div className="qm-photo-block">
            <div className="qm-photo-head">
              <span className="qm-label">Defect Photo</span>
              <span className="qm-hint">Up to 3 images · resized automatically</span>
            </div>
            <button
              type="button"
              className="qm-btn qm-btn-outline qm-btn-sm"
              onClick={() => fileRef.current?.click()}
              disabled={uploading || storageReady?.ok === false}
            >
              {uploading ? '⏳ Uploading…' : '📷 Attach photo'}
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              multiple
              hidden
              disabled={uploading || storageReady?.ok === false}
              onChange={onPhotoPicked}
              aria-label="Attach defect photos"
            />
            {storageReady?.ok === false && !photoError && (
              <p className="qm-hint" role="status">📷 {storageReady.reason}</p>
            )}
            {uploading && (
              <ul className="qm-photo-upload-list" aria-label="Photo upload progress" aria-live="polite">
                {uploads.map((row) => (
                  <li key={`up-${row.name}`} className={`qm-photo-upload qm-photo-upload-${row.status}`}>
                    <span className="qm-photo-upload-name" title={row.name}>{row.name}</span>
                    <span className="qm-photo-upload-bar" aria-hidden="true">
                      <span style={{ width: `${Math.max(4, row.percent)}%` }} />
                    </span>
                    <span className="qm-photo-upload-pct">
                      {row.status === 'error' ? 'Failed' : row.status === 'done' ? 'Done' : `${row.percent}%`}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {photoError && <p className="qm-field-error" role="alert">{photoError}</p>}
            {(values.photos || []).length > 0 && (
              <div className="qm-photo-strip">
                {(values.photos || []).map((photo, index) => (
                  <div className="qm-photo" key={`${photo.path || photo.name}-${index}`}>
                    <a href={photoFullSrc(photo) || undefined} target="_blank" rel="noreferrer" title={photo.name}>
                      <img src={photoSrc(photo)} alt={photo.name} />
                    </a>
                    <button
                      type="button"
                      className="qm-photo-remove"
                      onClick={() => set({ photos: (values.photos || []).filter((_, i) => i !== index) })}
                      aria-label={`Remove ${photo.name}`}
                    >×</button>
                  </div>
                ))}
              </div>
            )}
          </div>
      </section>

      <section className="qm-form-section">
        <h4 className="qm-form-section-title"><span>4</span> Comments / Remarks</h4>
        <Field label="Comments / Remarks">
          <TextArea value={values.remarks} onChange={(e) => set({ remarks: e.target.value })} placeholder="Anything the next shift or the supervisor should know…" />
        </Field>
      </section>
      </div>
    </Modal>
  );
}

/**
 * The read-only order facts, shown as one quiet line under the Order Number.
 *
 * The Inline QC form no longer asks for the buyer, style, PO, PO quantity, model
 * number, model name, work type or product category — they are bound from the
 * selected order and saved with the record. Only buyer, style and PO are shown,
 * because only those three are read at a glance; nothing else is displayed and
 * no box is drawn around them.
 */
export function OrderSummaryStrip({ order }) {
  if (!order) return null;
  // Only the three values the QC reads at a glance. Showing all eight order
  // facts made the strip read as a second, read-only form.
  const facts = [
    ['Buyer', order.buyer],
    ['Style', order.style],
    ['Qty', order.orderQty > 0 ? Number(order.orderQty).toLocaleString() : ''],
  ].filter(([, value]) => String(value || '').trim());
  if (facts.length === 0) {
    return null;
  }
  return (
    <div className="qm-order-strip" aria-label="Buyer, style and PO of the selected order">
      <span className="qm-order-strip-tag">Order</span>
      {facts.map(([label, value]) => (
        <span className="qm-order-strip-fact" key={label}>
          <span className="qm-order-strip-label">{label}</span>
          <strong>{value}</strong>
        </span>
      ))}
    </div>
  );
}

/**
 * The colour picker of the inspection form.
 *
 * A COMPACT multi-select, not a list of chips under the box:
 *
 *   - the closed box shows the chosen colours as chips INSIDE it — two, or
 *     three when the field is wide — and the rest collapse into a "+N more"
 *     badge, so the box stays one line high however many colours are picked;
 *   - clicking the "+N more" badge (not the box) opens a small dialog listing
 *     every chosen colour, so a long selection can be reviewed without
 *     re-opening the picker;
 *   - clicking the box opens the checkbox list of the SELECTED ORDER's colours,
 *     with a search field and an Add row for a colour the order does not name;
 *   - the form turns every chosen colour into its own quantity box and sums
 *     them at the bottom.
 *
 * Selections are applied on every tick (not behind an Apply button): the caller
 * opens and closes an input box per colour, and a dialog would hide that
 * feedback.
 */
export function ColorMultiSelect({
  value = [],
  options = [],
  onChange,
  placeholder = 'Select colour(s)',
  emptyMessage = 'No colours available.',
  disabled = false,
  // Shown above the box, like every other field of the form.
  label = 'Color',
  hint = '',
  // The form sizes its quantity boxes per colour; the picker asks to be told
  // that box's width so it can decide whether two or three chips fit.
  onQtyBoxWidth,
  // Hands the closed box's DOM node back to the caller, which measures it — the
  // width of that box is the room a colour chip has in this form.
  onControlNode,
}) {
  const selected = Array.isArray(value) ? value : (value ? [String(value)] : []);
  const [open, setOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [query, setQuery] = useState('');
  const wrapRef = useRef(null);
  const controlRef = useRef(null);
  // Keep the caller's measurement in step with the node it is measuring.
  useEffect(() => {
    onControlNode?.(controlRef.current);
  }, [onControlNode]);
  const moreRef = useRef(null);

  // TWO OR THREE CHIPS, decided by the room the box actually has. The form sizes
  // its colour boxes in a grid whose width changes with the dialog, so a fixed
  // count would leave a wide box with an empty tail or crowd a narrow one.
  const [chipCap, setChipCap] = useState(2);
  useEffect(() => {
    const measure = () => {
      const boxWidth = onQtyBoxWidth?.();
      const width = Number(boxWidth) || controlRef.current?.clientWidth || 0;
      if (width > 0) setChipCap(width >= 340 ? 3 : 2);
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [onQtyBoxWidth, selected.length]);

  useEffect(() => {
    if (!open) return undefined;
    const onDoc = (event) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target)) {
        setOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  const needle = query.trim().toLowerCase();
  const seen = new Set();
  const rows = [...options, ...selected]
    .map((option) => String(typeof option === 'string' ? option : option?.value || '').trim())
    .filter((name) => {
      const key = name.toLowerCase();
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .filter((name) => name.toLowerCase().includes(needle));

  const canAdd = Boolean(needle) && ![...options, ...selected]
    .some((option) => String(typeof option === 'string' ? option : option?.value || '').trim().toLowerCase() === needle);

  const visibleTags = selected.slice(0, chipCap);
  const hiddenCount = Math.max(0, selected.length - visibleTags.length);

  function toggle(name) {
    const exists = selected.some((item) => item.toLowerCase() === name.toLowerCase());
    onChange?.(exists ? selected.filter((item) => item.toLowerCase() !== name.toLowerCase()) : [...selected, name]);
  }

  function addTyped() {
    const clean = query.trim();
    if (!clean || !canAdd) return;
    onChange?.([...selected, clean]);
    setQuery('');
  }

  return (
    <div className={`qm-color-picker${disabled ? ' qm-disabled' : ''}`} ref={wrapRef}>
      {label && <span className="qm-label">{label}</span>}
      <div className="qm-color-control-row">
        <button
          type="button"
          ref={controlRef}
          className={`qm-input qm-color-control${open ? ' qm-color-control-open' : ''}`}
          disabled={disabled}
          onClick={() => { setOpen((o) => !o); setQuery(''); }}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-label="Colours this check covers"
        >
          <span className="qm-color-control-values">
            {selected.length === 0 && (
              <span className="qm-color-placeholder">
                {disabled ? 'Select an Order Number first' : placeholder}
              </span>
            )}
            {visibleTags.map((name) => (
              <span className="qm-color-tag" key={`tag-${name}`}>
                <span className="qm-color-tag-label">{name}</span>
                <span
                  className="qm-color-tag-x"
                  role="button"
                  tabIndex={-1}
                  aria-label={`Remove ${name}`}
                  onClick={(event) => {
                    event.stopPropagation();
                    onChange?.(selected.filter((item) => item !== name));
                  }}
                >×</span>
              </span>
            ))}
            {hiddenCount > 0 && (
              <span
                className="qm-color-more"
                ref={moreRef}
                role="button"
                tabIndex={0}
                title={`Show all ${selected.length} selected colours`}
                onClick={(event) => {
                  // The badge opens the LIST, not the picker: the picker is
                  // already one click away on the box itself.
                  event.stopPropagation();
                  setOpen(false);
                  setMoreOpen(true);
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    event.stopPropagation();
                    setMoreOpen(true);
                  }
                }}
              >+{hiddenCount} more</span>
            )}
          </span>
          <span className="qm-color-caret" aria-hidden="true">▾</span>
        </button>
      </div>
      {hint && <span className="qm-hint">{hint}</span>}

      {open && (
        <div className="qm-color-menu">
          <TextInput
            value={query}
            autoFocus
            placeholder="Search colours…"
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') { event.preventDefault(); addTyped(); }
              if (event.key === 'Escape') { setOpen(false); setQuery(''); }
            }}
          />
          <div className="qm-color-options" role="listbox" aria-multiselectable="true">
            {rows.length === 0 && !canAdd && <p className="qm-select-empty">{emptyMessage}</p>}
            {rows.map((name) => {
              const isOn = selected.some((item) => item.toLowerCase() === name.toLowerCase());
              return (
                <label className="qm-operation-option" key={`color-opt-${name}`}>
                  <input type="checkbox" checked={isOn} onChange={() => toggle(name)} />
                  <span>{name}</span>
                </label>
              );
            })}
          </div>
          {/* The Add row: a colour the order does not carry is typed here and
              added, so an incomplete order master never blocks a real check. */}
          <div className="qm-color-add">
            <input
              className="qm-input"
              value={query}
              placeholder="Add a colour…"
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter') { event.preventDefault(); addTyped(); }
              }}
              aria-label="Add a colour"
            />
            <button type="button" className="qm-btn qm-btn-outline qm-btn-sm" onClick={addTyped} disabled={!canAdd}>
              Add
            </button>
          </div>
          <div className="qm-operation-picker-bar">
            <span className="qm-hint">{selected.length} selected</span>
            {selected.length > 0 && (
              <button type="button" className="qm-operation-more" onClick={() => onChange?.([])}>Clear all</button>
            )}
            <button type="button" className="qm-operation-more" onClick={() => { setOpen(false); setQuery(''); }}>Done</button>
          </div>
        </div>
      )}

      {moreOpen && (
        <Modal
          open
          title="Selected colours"
          subtitle={`${selected.length} colour${selected.length === 1 ? '' : 's'} — every one gets its own quantity box.`}
          onClose={() => setMoreOpen(false)}
          footer={(
            <button type="button" className="qm-btn qm-btn-primary" onClick={() => setMoreOpen(false)}>Done</button>
          )}
        >
          <div className="qm-color-chip-list">
            {selected.map((name) => (
              <span className="qm-color-tag" key={`more-${name}`}>
                <span className="qm-color-tag-label">{name}</span>
                <span
                  className="qm-color-tag-x"
                  role="button"
                  tabIndex={-1}
                  aria-label={`Remove ${name}`}
                  onClick={() => onChange?.(selected.filter((item) => item !== name))}
                >×</span>
              </span>
            ))}
          </div>
        </Modal>
      )}
    </div>
  );
}


/** A checkbox-based operation picker with a compact, editable selection summary. */
export function OperationMultiSelect({
  value = [],
  options = [],
  onChange,
  placeholder = 'Select Operation Name',
  emptyMessage = 'No operations are available.',
  onDialogOpenChange,
}) {
  const selected = Array.isArray(value) ? value : (value ? [String(value)] : []);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState([]);
  const [query, setQuery] = useState('');
  const [customOperation, setCustomOperation] = useState('');
  const [expanded, setExpanded] = useState(false);

  const optionRows = useMemo(() => {
    const seen = new Set();
    return [...options, ...selected.map((item) => ({ value: item, label: item, hint: 'Selected' }))]
      .map((option) => (typeof option === 'string' ? { value: option, label: option } : option))
      .filter((option) => {
        const key = String(option?.value || '').trim().toLowerCase();
        if (!key || seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .filter((option) => String(option.label || option.value).toLowerCase().includes(query.trim().toLowerCase()));
  }, [options, selected, query]);

  function showPicker() {
    setDraft(selected);
    setQuery('');
    setCustomOperation('');
    setOpen(true);
    onDialogOpenChange?.(true);
  }

  function hidePicker() {
    setOpen(false);
    onDialogOpenChange?.(false);
  }

  function toggleOperation(name) {
    const key = String(name).toLowerCase();
    setDraft((current) => current.some((item) => item.toLowerCase() === key)
      ? current.filter((item) => item.toLowerCase() !== key)
      : [...current, name]);
  }

  function addCustomOperation() {
    const clean = customOperation.trim();
    if (!clean || draft.some((item) => item.toLowerCase() === clean.toLowerCase())) return;
    setDraft((current) => [...current, clean]);
    setCustomOperation('');
  }

  // The chips live INSIDE the box — the same shape as the Colour field. Two or
  // three fit; the rest collapse into a "+N more" badge, and that badge opens the
  // list of the operations actually chosen instead of pushing the box open.
  const visibleSelected = selected.slice(0, 3);
  const remaining = Math.max(0, selected.length - visibleSelected.length);

  return (
    <div className="qm-operation-picker">
      <div className="qm-color-control-row">
        <button
          type="button"
          className="qm-input qm-color-control"
          onClick={showPicker}
          aria-haspopup="dialog"
          aria-label="Operations this check covers"
        >
          <span className="qm-color-control-values">
            {selected.length === 0 && <span className="qm-color-placeholder">{placeholder}</span>}
            {visibleSelected.map((name) => (
              <span className="qm-color-tag" key={name}>
                <span className="qm-color-tag-label">{name}</span>
                <span
                  className="qm-color-tag-x"
                  role="button"
                  tabIndex={-1}
                  aria-label={`Remove ${name}`}
                  onClick={(event) => {
                    // Removing a chip must not also reopen the picker.
                    event.stopPropagation();
                    onChange?.(selected.filter((item) => item !== name));
                  }}
                >×</span>
              </span>
            ))}
            {remaining > 0 && (
              <span
                className="qm-color-more"
                role="button"
                tabIndex={0}
                title={`Show all ${selected.length} selected operations`}
                onClick={(event) => { event.stopPropagation(); setExpanded(true); }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    event.stopPropagation();
                    setExpanded(true);
                  }
                }}
              >+{remaining} more</span>
            )}
          </span>
          <span className="qm-color-caret" aria-hidden="true">▾</span>
        </button>
      </div>
      {selected.length > 0 && (
        <div className="qm-operation-selection" aria-label="Selected operations">
          <button type="button" className="qm-operation-more" onClick={showPicker}>Modify</button>
        </div>
      )}
      {expanded && (
        <Modal
          open
          title="Selected operations"
          subtitle={`${selected.length} operation${selected.length === 1 ? '' : 's'} on this check.`}
          onClose={() => setExpanded(false)}
          footer={<button type="button" className="qm-btn qm-btn-primary" onClick={() => setExpanded(false)}>Done</button>}
        >
          <div className="qm-color-chip-list">
            {selected.map((name) => (
              <span className="qm-color-tag" key={`op-more-${name}`}>
                <span className="qm-color-tag-label">{name}</span>
                <span
                  className="qm-color-tag-x"
                  role="button"
                  tabIndex={-1}
                  aria-label={`Remove ${name}`}
                  onClick={() => onChange?.(selected.filter((item) => item !== name))}
                >×</span>
              </span>
            ))}
          </div>
        </Modal>
      )}
      <Modal
        open={open}
        title="Select Operations"
        subtitle="Choose one or more operations for this inspection."
        onClose={hidePicker}
        footer={(
          <>
            <button type="button" className="qm-btn qm-btn-outline" onClick={hidePicker}>Cancel</button>
            <button type="button" className="qm-btn qm-btn-primary" onClick={() => { onChange?.(draft); hidePicker(); }}>
              {draft.length > 0 ? `Apply ${draft.length} operation${draft.length === 1 ? '' : 's'}` : 'OK'}
            </button>
          </>
        )}
      >
        <Field label="Search Operations">
          <TextInput value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search operations" />
        </Field>
        <div className="qm-operation-picker-bar">
          <span className="qm-hint">{draft.length} selected</span>
          {draft.length > 0 && (
            <button type="button" className="qm-operation-more" onClick={() => setDraft([])}>Clear all</button>
          )}
        </div>
        <div className="qm-operation-options" role="group" aria-label="Available operations">
          {optionRows.length === 0 ? (
            <p className="qm-select-empty">{emptyMessage}</p>
          ) : optionRows.map((option) => {
            const checked = draft.some((item) => item.toLowerCase() === String(option.value).toLowerCase());
            return (
              <label className="qm-operation-option" key={option.value}>
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggleOperation(String(option.value))}
                />
                <span>{option.label || option.value}</span>
                {option.hint && <span className="qm-select-hint">{option.hint}</span>}
              </label>
            );
          })}
        </div>
        <div className="qm-operation-add">
          <TextInput
            value={customOperation}
            onChange={(event) => setCustomOperation(event.target.value)}
            placeholder="Add a custom operation"
            onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); addCustomOperation(); } }}
          />
          <button type="button" className="qm-btn qm-btn-outline" onClick={addCustomOperation} disabled={!customOperation.trim()}>
            Add Operation
          </button>
        </div>
      </Modal>
    </div>
  );
}

/** Distinct options from a list, keeping whatever is already selected. */
function distinctOf(values = [], current = '') {
  const set = new Set((Array.isArray(values) ? values : []).filter(Boolean));
  if (current) set.add(current);
  return [...set].sort((a, b) => a.localeCompare(b));
}

/**
 * THE FINAL (AQL) INSPECTION FORM.
 *
 * The AQL plan is computed live from the PO quantity and the AQL level, and
 * the result is judged against it: any critical defect fails, otherwise the
 * defect count is compared with the rejection number. The figures are shown
 * BEFORE saving, so the inspector knows the verdict while counting.
 */
export function FinalInspectionForm({ open, editing, masters = {}, settings = {}, onClose, onSave, canSave = true }) {
  // `orderNo` is the order the lot belongs to; `poNo` is the PO printed on it.
  // Both are stored (see `buildInspectionRecord`), so the form keeps both.
  const blank = useMemo(() => ({
    date: todayKey(),
    orderNo: '',
    buyer: '',
    poNo: '',
    poQty: '',
    modelNo: '',
    modelName: '',
    workType: '',
    productType: '',
    style: '',
    color: '',
    size: '',
    orderQty: '',
    inspectionQty: '',
    aql: settings.defaultAql || '2.5',
    inspectionLevel: settings.defaultInspectionLevel || 'II',
    criticalDefects: 0,
    majorDefects: 0,
    minorDefects: 0,
    inspector: '',
    operatorId: '',
    remarks: '',
    status: 'Pending',
  }), [settings.defaultAql, settings.defaultInspectionLevel]);

  const [values, setValues] = useState(blank);
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const orderOptions = useMemo(() => orderOptionsFrom(masters), [masters]);
  // The QC staff come from Manpower Management's directory, filtered to the QC
  // designation, and each carries the Employee ID the Operator / Inspector ID
  // field is filled from.
  const qcStaff = useMemo(() => qcStaffChoices(masters.employees || []), [masters.employees]);
  // The inspector list is the QC roster; a name already on the record (an older
  // check, or a QC who has since left) is kept so an edit never blanks it.
  const inspectorOptions = useMemo(() => {
    const list = qcStaff.map((s) => ({ value: s.value, label: s.label, hint: s.hint }));
    if (values.inspector && !list.some((o) => o.value === values.inspector)) {
      list.unshift({ value: values.inspector, label: values.inspector, hint: 'On this record' });
    }
    return list;
  }, [qcStaff, values.inspector]);

  useEffect(() => {
    if (!open) return;
    if (editing) setValues({ ...blank, ...editing });
    else {
      const draft = readDraft('final');
      setValues(draft ? { ...blank, ...draft } : blank);
    }
    setErrors({});
  }, [open, editing, blank]);

  const plan = useMemo(
    () => aqlPlan({ lotQty: values.orderQty, aql: values.aql, level: values.inspectionLevel }),
    [values.orderQty, values.aql, values.inspectionLevel],
  );
  const judge = useMemo(
    () => evaluateAql({
      plan,
      critical: values.criticalDefects,
      major: values.majorDefects,
      minor: values.minorDefects,
    }),
    [plan, values.criticalDefects, values.majorDefects, values.minorDefects],
  );
  const selectedOrder = useMemo(
    () => orderOptions.find((option) => (
      (values.orderId && String(option.orderId || '') === String(values.orderId))
      || (!values.orderId
        && option.orderNo === values.orderNo
        && (!values.style || option.style === values.style))
    )) || null,
    [orderOptions, values.orderId, values.orderNo, values.style],
  );

  function set(patch) {
    setValues((prev) => {
      const next = { ...prev, ...patch };
      // Selecting the order fills its explicit PO number and separate quantity.
      // Typing a PO number never overwrites the order number or quantity.
      const pickedOrder = patch.orderId !== undefined
        ? orderOptions.find((o) => o.value === patch.orderId)
        : patch.orderNo !== undefined
          ? orderOptions.find((o) => o.orderNo === patch.orderNo
            && (!next.style || o.style === next.style))
        : null;
      if (pickedOrder) {
        const pickedPo = pickedOrder.poNumbers?.length === 1 ? pickedOrder.poNumbers[0] : pickedOrder.poNo || '';
        next.orderId = pickedOrder.orderId || '';
        next.order_id = pickedOrder.orderId || '';
        next.orderNo = pickedOrder.orderNo || pickedOrder.value || '';
        next.style = pickedOrder.style || next.style;
        next.styleNo = pickedOrder.style || next.style;
        next.poNo = pickedPo && (pickedPo !== next.orderNo || pickedOrder.poNoExplicit) ? pickedPo : '';
        next.buyer = pickedOrder.buyer || next.buyer;
        next.color = pickedOrder.color || next.color;
        next.size = pickedOrder.sizeRange || next.size;
        next.poQty = pickedOrder.orderQty > 0 ? pickedOrder.orderQty : '';
        next.orderQty = pickedOrder.orderQty > 0 ? pickedOrder.orderQty : '';
        next.modelNo = pickedOrder.modelNo || '';
        next.modelName = pickedOrder.modelName || '';
        next.workType = pickedOrder.workType || '';
        next.productType = pickedOrder.productType || '';
      } else if ((patch.orderId !== undefined && !patch.orderId)
        || (patch.orderNo !== undefined && !patch.orderNo)) {
        next.orderId = '';
        next.order_id = '';
        next.orderNo = '';
        next.style = '';
        next.styleNo = '';
        next.poNo = '';
        next.poQty = '';
        next.orderQty = '';
        next.modelNo = '';
        next.modelName = '';
        next.workType = '';
        next.productType = '';
        next.color = '';
        next.size = '';
      }
      // ---- QC INSPECTOR -> EMPLOYEE ID ----
      // The same rule the inline form keeps: picking a QC from the roster writes
      // their Employee ID into the Operator / Inspector ID box.
      if (patch.inspector !== undefined) {
        const employeeId = employeeIdForInspector(qcStaff, patch.inspector);
        if (employeeId) next.operatorId = employeeId;
      }
      // Changing the AQL plan with an empty inspection quantity fills in the
      // sample size the standard requires, so the inspector is never guessing.
      if ((patch.aql !== undefined || patch.inspectionLevel !== undefined || patch.orderQty !== undefined)
        && !next.inspectionQty) {
        const nextPlan = aqlPlan({ lotQty: next.orderQty, aql: next.aql, level: next.inspectionLevel });
        if (nextPlan.sampleSize > 0) next.inspectionQty = nextPlan.sampleSize;
      }
      return next;
    });
    setErrors({});
  }

  function submit() {
    const { valid, errors: nextErrors } = validateInspectionForm('final', values);
    if (!valid) {
      setErrors(nextErrors);
      return;
    }
    setBusy(true);
    try {
      onSave?.(buildInspectionRecord('final', values));
      clearDraft('final');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      wide
      title={`${editing ? 'Edit' : 'New'} Final Quality Inspection`}
      subtitle="AQL sampling plan — the result is judged against the acceptance number as you type."
      onClose={onClose}
      footer={(
        <>
          <button type="button" className="qm-btn qm-btn-outline" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="button" className="qm-btn qm-btn-primary" onClick={submit} disabled={busy || !canSave}>
            {busy ? 'Saving…' : editing ? 'Save changes' : 'Save final inspection'}
          </button>
        </>
      )}
    >
      {!canSave && <Notice kind="error">Your role can read this module but not record an inspection.</Notice>}

      <section className="qm-form-section">
        <h4 className="qm-form-section-title"><span>1</span> Lot</h4>
        <div className="qm-form-grid">
          <Field label="Inspection Date" required error={errors.date}>
            <TextInput type="date" value={values.date} onChange={(e) => set({ date: e.target.value })} />
          </Field>
          {/*
            * The final inspection records the Order Number and PO Number
            * separately. Selecting an order fills only its explicitly stored PO,
            * quantity, and product details; typing a PO never changes the order.
            */}
          <Field label="Style No" error={errors.orderNo} hint="Select a style — Buyer, Order No, PO and PO Qty fill in.">
            <SearchSelect
              value={selectedOrder?.value || ''}
              options={orderOptions}
              onChange={(v) => set({ orderId: v })}
              placeholder="Select style..."
              emptyMessage={emptyListHint('orders')}
              allowAdd
              addLabel="Use Style No"
            />
          </Field>
          <Field label="PO Number" hint="A separate purchase order reference. It is not the PO quantity.">
            <TextInput value={values.poNo} onChange={(e) => set({ poNo: e.target.value })} placeholder="Enter PO Number" />
          </Field>
          <Field label="Buyer" hint="From the order.">
            <SearchSelect value={values.buyer} options={distinctOf(masters.buyers, values.buyer)} onChange={(v) => set({ buyer: v })} allowAdd addLabel="Add buyer" />
          </Field>
          <Field label="Style Number" hint="From the order.">
            <SearchSelect value={values.style} options={distinctOf(masters.styles, values.style)} onChange={(v) => set({ style: v })} allowAdd addLabel="Add style" />
          </Field>
          <Field label="Color" hint="From the order — change it for a colour-wise lot.">
            <TextInput value={values.color} onChange={(e) => set({ color: e.target.value })} placeholder="e.g. Navy" />
          </Field>
          <Field label="Size" hint="From the order — change it for a size-wise lot.">
            <TextInput value={values.size} onChange={(e) => set({ size: e.target.value })} placeholder="e.g. M / L" />
          </Field>
          <Field label="PO Qty (pcs)" required error={errors.orderQty} hint="From the order — the lot size the AQL plan is resolved from.">
            <NumberInput value={values.orderQty} error={errors.orderQty} onChange={(e) => set({ orderQty: e.target.value, poQty: e.target.value })} />
          </Field>
          <Field label="Model Number" hint="From the selected order.">
            <TextInput value={values.modelNo} readOnly placeholder="Not provided" />
          </Field>
          <Field label="Model Name" hint="From the selected order.">
            <TextInput value={values.modelName} readOnly placeholder="Not provided" />
          </Field>
          <Field label="Work Type / Product Description" hint="From the selected order.">
            <TextInput value={values.workType} readOnly placeholder="Not provided" />
          </Field>
          <Field label="Pants Type / Product Category" hint="From the selected order.">
            <TextInput value={values.productType} readOnly placeholder="Not provided" />
          </Field>
          <Field label="QC Inspector" required error={errors.inspector} hint="QC-designated staff from Manpower Management — the Employee ID fills in.">
            <SearchSelect
              value={values.inspector}
              options={inspectorOptions}
              onChange={(v) => set({ inspector: v })}
              placeholder="Select QC Inspector"
              emptyMessage={emptyListHint('inspectors')}
              allowAdd
              addLabel="Add inspector"
            />
          </Field>
          <Field label="Operator / Inspector ID" hint="Filled from the selected QC Inspector.">
            <TextInput value={values.operatorId} onChange={(e) => set({ operatorId: e.target.value })} placeholder="e.g. EMP-004" />
          </Field>
        </div>
      </section>

      <section className="qm-form-section">
        <h4 className="qm-form-section-title"><span>2</span> AQL inspection plan</h4>
        <div className="qm-form-grid">
          <Field label="AQL Level">
            <NativeSelect value={values.aql} options={AQL_LEVELS} onChange={(e) => set({ aql: e.target.value })} />
          </Field>
          <Field label="Inspection Level">
            <NativeSelect
              value={values.inspectionLevel}
              options={INSPECTION_LEVELS.map((l) => ({ value: l.key, label: l.label }))}
              onChange={(e) => set({ inspectionLevel: e.target.value })}
            />
          </Field>
          <Field label="Sample Size (pcs, calculated)" hint={plan.valid ? `Code letter ${plan.codeLetter}` : 'Enter the Order Qty to resolve the plan.'}>
            <NumberInput value={values.inspectionQty} error={errors.inspectionQty} onChange={(e) => set({ inspectionQty: e.target.value })} />
          </Field>
        </div>
        <div className="qm-aql-strip">
          <div><span>Sample Size</span><strong>{plan.sampleSize || '—'}</strong></div>
          <div><span>Acceptance No.</span><strong>{plan.valid ? plan.accept : '—'}</strong></div>
          <div><span>Rejection No.</span><strong>{plan.valid ? plan.reject : '—'}</strong></div>
          <div className={`qm-aql-verdict qm-tone-${judge.passed ? 'good' : 'danger'}`}>
            <span>Current verdict</span>
            <strong>{judge.result}</strong>
          </div>
        </div>
        <p className="qm-hint">{judge.reason}</p>
      </section>

      <section className="qm-form-section">
        <h4 className="qm-form-section-title"><span>3</span> Defects found</h4>
        <div className="qm-form-grid">
          <Field label="Critical Defects (pcs)" hint="Any critical defect fails the lot.">
            <NumberInput value={values.criticalDefects} onChange={(e) => set({ criticalDefects: e.target.value })} />
          </Field>
          <Field label="Major Defects (pcs)" error={errors.majorDefects}>
            <NumberInput value={values.majorDefects} error={errors.majorDefects} onChange={(e) => set({ majorDefects: e.target.value })} />
          </Field>
          <Field label="Minor Defects (pcs)">
            <NumberInput value={values.minorDefects} onChange={(e) => set({ minorDefects: e.target.value })} />
          </Field>
        </div>
        <Field label="Comments">
          <TextArea value={values.remarks} onChange={(e) => set({ remarks: e.target.value })} placeholder="Observations, photos referenced, corrective actions agreed…" />
        </Field>
      </section>
    </Modal>
  );
}
