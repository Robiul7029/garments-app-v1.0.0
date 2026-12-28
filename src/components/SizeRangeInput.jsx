import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { doc, onSnapshot, runTransaction, serverTimestamp } from 'firebase/firestore';
import { SIZE_PRESETS, joinValues, splitValues } from '../config/orderWorkflow';
import { useAuth } from '../context/AuthContext';
import { db } from '../firebase';
import MultiSelectDropdown from './MultiSelectDropdown';

const SIZE_OPTIONS_REF = doc(db, 'appData', 'system', 'config', 'size-options');

function cleanSizeOptions(values, fallback) {
  const source = Array.isArray(values) ? values : fallback;
  const seen = new Set();
  return source.reduce((sizes, item) => {
    const size = String(item || '').trim().replace(/\s+/g, ' ');
    const key = size.toLowerCase();
    if (size && !seen.has(key)) {
      seen.add(key);
      sizes.push(size);
    }
    return sizes;
  }, []);
}

/**
 * The size-range picker for an order — a dropdown of size checkboxes.
 *
 * Two problems with the plain text box this replaces:
 *   1. A range is routinely 8–10 sizes, and a narrow input truncated it,
 *      so a supervisor could not see — or check — what they had entered.
 *   2. Typing ten sizes by hand invites a missing or duplicated one, which then
 *      shows up as a production variance nobody can explain.
 *
 * So every standard size is offered as a CHECKBOX in a filterable dropdown, the
 * first two chosen sizes show as removable tags in the closed box, and a counter
 * badge beside the field shows exactly how many are selected. A size the ladder
 * does not list (a 7XL, or a numeric waist size) is still accepted through the
 *   dropdown's "Other size…" row, so the control never blocks a real order.
 *
 * A full range is 8–10 sizes, so the box shows at most TWO tags and collapses
 * the rest into a "+N more" badge. That is what keeps a ten-size order on one
 * line — the box is a fixed height and never expands to break the form.
 *
 * The VALUE reported is the stored comma-separated size string, so the
 * saved record and every existing reader are unchanged.
 */
export default function SizeRangeInput({
  value = '',
  onChange,
  id,
  ariaLabel = 'Size range for this order',
  disabled = false,
  options = SIZE_PRESETS,
  // Two tags, then a "+N more" badge. See the note above on why this is fixed.
  maxVisibleTags = 2,
}) {
  const { user } = useAuth() || {};
  const [savedOptions, setSavedOptions] = useState(() => cleanSizeOptions(options, SIZE_PRESETS));
  const [optionsError, setOptionsError] = useState('');
  const [pendingDelete, setPendingDelete] = useState('');
  const userId = user?.id || user?.uid || '';

  useEffect(() => {
    if (!userId) {
      setSavedOptions(cleanSizeOptions(options, SIZE_PRESETS));
      return undefined;
    }

    return onSnapshot(SIZE_OPTIONS_REF, (snapshot) => {
      const saved = snapshot.exists() ? snapshot.data()?.value : undefined;
      setSavedOptions(cleanSizeOptions(saved, options));
      setOptionsError('');
    }, (error) => {
      console.error('[Sizes] Failed to load saved size options', error);
      setOptionsError('Could not load saved size options. Some options may be missing.');
    });
  }, [options, userId]);

  const persistOptionChange = useCallback(async (action, rawSize) => {
    const size = String(rawSize || '').trim().replace(/\s+/g, ' ');
    if (!userId || !size) {
      if (!userId) setOptionsError('Sign in to save changes to the size list.');
      return;
    }

    try {
      await runTransaction(db, async (transaction) => {
        const snapshot = await transaction.get(SIZE_OPTIONS_REF);
        const saved = snapshot.exists() ? snapshot.data()?.value : undefined;
        const current = cleanSizeOptions(saved, options);
        const key = size.toLowerCase();
        const next = action === 'add'
          ? (current.some((item) => item.toLowerCase() === key) ? current : [...current, size])
          : current.filter((item) => item.toLowerCase() !== key);
        if (next.length !== current.length || next.some((item, index) => item !== current[index])) {
          transaction.set(SIZE_OPTIONS_REF, { value: next, updatedAt: serverTimestamp() });
        }
      });
      setOptionsError('');
    } catch (error) {
      console.error(`[Sizes] Failed to ${action} "${size}"`, error);
      setOptionsError('Could not save the size list. Please try again.');
    }
  }, [options, userId]);

  const addOption = useCallback(
    (size) => persistOptionChange('add', size),
    [persistOptionChange],
  );

  const deleteOption = useCallback((size) => {
    persistOptionChange('delete', size);
    onChange(joinValues(splitValues(value)
      .filter((selected) => selected.toLowerCase() !== String(size).toLowerCase())
    ));
  }, [onChange, persistOptionChange, value]);

  return (
    <>
      <MultiSelectDropdown
        id={id}
        value={value}
        onChange={onChange}
        options={savedOptions}
        onAddOption={addOption}
        onDeleteOption={setPendingDelete}
        optionError={optionsError}
        placeholder="Select sizes…"
        searchPlaceholder="Search sizes…"
        addLabel="Other size…"
        ariaLabel={ariaLabel}
        disabled={disabled}
        maxVisibleTags={maxVisibleTags}
        className="sz-wrap"
        optionTone="msd-tone-size"
        // Clicking the chips or the "+N more" badge opens the full size list — a ten-size
        // order is reviewed and edited in one place, not through a two-chip box.
        modalMode
        modalTitle="Size Range"
      />
      {pendingDelete && createPortal(
        <div
          className="mv-modal-backdrop size-delete-confirm-backdrop"
          role="presentation"
          onClick={() => setPendingDelete('')}
        >
          <div
            className="modal-card"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="size-delete-confirm-title"
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id="size-delete-confirm-title">Delete size?</h2>
            <p className="confirm-modal-text">Delete size {pendingDelete}?</p>
            <div className="modal-actions">
              <button type="button" className="btn btn-outline" onClick={() => setPendingDelete('')}>No</button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  const size = pendingDelete;
                  setPendingDelete('');
                  deleteOption(size);
                }}
              >
                Yes
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
