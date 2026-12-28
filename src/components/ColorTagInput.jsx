import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { doc, onSnapshot, runTransaction, serverTimestamp } from 'firebase/firestore';
import { COLOR_SUGGESTIONS, joinValues, splitValues } from '../config/orderWorkflow';
import { useAuth } from '../context/AuthContext';
import { db } from '../firebase';
import MultiSelectDropdown from './MultiSelectDropdown';

const COLOR_OPTIONS_REF = doc(db, 'appData', 'system', 'config', 'color-options');

function cleanColorOptions(values, fallback) {
  const source = Array.isArray(values) ? values : fallback;
  const seen = new Set();
  return source.reduce((colors, item) => {
    const color = String(item || '').trim().replace(/\s+/g, ' ');
    const key = color.toLowerCase();
    if (color && !seen.has(key)) {
      seen.add(key);
      colors.push(color);
    }
    return colors;
  }, []);
}

/**
 * The Colour field for an order — a searchable checkbox dropdown.
 *
 * An order routinely carries several colours (01, 16, 33…). This control
 * offers each known colour as a CHECKBOX in a filterable dropdown, shows the
 * first two chosen colours as removable tags in the closed box, and carries a
 * small counter badge beside the field so the exact number selected is always
 * visible.
 *
 * The box shows at most TWO tags: past that the remainder collapse into a
 * "+N more" badge, so a ten-colour order occupies the same single line as a
 * one-colour order. It sits beside the Size Range field in one grid row, and a
 * box that grew with the selection would push that row out of alignment.
 *
 * A colour the list does not carry is still accepted: type it in the dropdown's
 * "Add" row (or the search box, then Enter) and it becomes a chip. The control
 * therefore never blocks a real order, however unusual its colourway.
 *
 * The VALUE it reports is always the stored string form ("01, 16"), so the
 * caller saves a plain CSV string and every existing reader of `row.color`
 * keeps working unchanged.
 */
export default function ColorTagInput({
  value = '',
  onChange,
  placeholder = 'Select colours…',
  id,
  ariaLabel = 'Colours on this order',
  suggestions = COLOR_SUGGESTIONS,
  disabled = false,
  // Two tags, then a "+N more" badge. See the note above on why this is fixed.
  maxVisibleTags = 2,
}) {
  const { user } = useAuth() || {};
  const [savedSuggestions, setSavedSuggestions] = useState(() => cleanColorOptions(suggestions, COLOR_SUGGESTIONS));
  const [optionsError, setOptionsError] = useState('');
  const [pendingDelete, setPendingDelete] = useState('');
  const userId = user?.id || user?.uid || '';

  useEffect(() => {
    if (!userId) {
      setSavedSuggestions(cleanColorOptions(suggestions, COLOR_SUGGESTIONS));
      return undefined;
    }

    return onSnapshot(COLOR_OPTIONS_REF, (snapshot) => {
      const saved = snapshot.exists() ? snapshot.data()?.value : undefined;
      setSavedSuggestions(cleanColorOptions(saved, suggestions));
      setOptionsError('');
    }, (error) => {
      console.error('[Colours] Failed to load saved colour options', error);
      setOptionsError('Could not load saved colour options. Some options may be missing.');
    });
  }, [suggestions, userId]);

  const persistOptionChange = useCallback(async (action, rawColor) => {
    const color = String(rawColor || '').trim().replace(/\s+/g, ' ');
    if (!userId || !color) {
      if (!userId) setOptionsError('Sign in to save changes to the colour list.');
      return;
    }

    try {
      await runTransaction(db, async (transaction) => {
        const snapshot = await transaction.get(COLOR_OPTIONS_REF);
        const saved = snapshot.exists() ? snapshot.data()?.value : undefined;
        const current = cleanColorOptions(saved, suggestions);
        const key = color.toLowerCase();
        const next = action === 'add'
          ? (current.some((item) => item.toLowerCase() === key) ? current : [...current, color])
          : current.filter((item) => item.toLowerCase() !== key);
        if (next.length !== current.length || next.some((item, index) => item !== current[index])) {
          transaction.set(COLOR_OPTIONS_REF, { value: next, updatedAt: serverTimestamp() });
        }
      });
      setOptionsError('');
    } catch (error) {
      console.error(`[Colours] Failed to ${action} "${color}"`, error);
      setOptionsError('Could not save the colour list. Please try again.');
    }
  }, [suggestions, userId]);

  const addOption = useCallback(
    (color) => persistOptionChange('add', color),
    [persistOptionChange],
  );

  const deleteOption = useCallback((color) => {
    persistOptionChange('delete', color);
    onChange(joinValues(splitValues(value).filter(
      (selected) => selected.toLowerCase() !== String(color).toLowerCase(),
    )));
  }, [onChange, persistOptionChange, value]);

  return (
    <>
      <MultiSelectDropdown
        id={id}
        value={value}
        onChange={onChange}
        options={savedSuggestions}
        onAddOption={addOption}
        onDeleteOption={setPendingDelete}
        optionError={optionsError}
        placeholder={placeholder}
        searchPlaceholder="Search colours…"
        addLabel="Add a colour…"
        ariaLabel={ariaLabel}
        disabled={disabled}
        maxVisibleTags={maxVisibleTags}
        className="ct-wrap"
        optionTone="msd-tone-color"
        // The box stays two chips tall, and clicking it opens the full colour list to view
        // and edit — the same gesture as the Order List's compact cell.
        modalMode
        modalTitle="Colours"
      />
      {pendingDelete && createPortal(
        <div
          className="mv-modal-backdrop colour-delete-confirm-backdrop"
          role="presentation"
          onClick={() => setPendingDelete('')}
        >
          <div
            className="modal-card"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="colour-delete-confirm-title"
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id="colour-delete-confirm-title">Delete colour?</h2>
            <p className="confirm-modal-text">Do you want to delete colour {pendingDelete}?</p>
            <div className="modal-actions">
              <button type="button" className="btn btn-outline" onClick={() => setPendingDelete('')}>No</button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  const color = pendingDelete;
                  setPendingDelete('');
                  deleteOption(color);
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
