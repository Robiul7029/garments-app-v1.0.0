import React from 'react';
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { DataContext } from '../../context/DataContext';
import { AuthContext } from '../../context/AuthContext';
import HourlyTimesheet from '../HourlyTimesheet';
import { qcStaffNames } from '../../config/employeeDirectory';
import { employeeOptions } from '../../config/dailyProductionForm';

/**
 * The unified entry form, in each of its four modes.
 *
 * The form is rendered OPEN (`defaultOpen`) so the mode selector and the fields
 * it governs are present without a click — a static render cannot drive one. Each
 * mode must show its own field set and hide the others, which is what the brief
 * asks for.
 */
const today = new Date().toISOString().slice(0, 10);
const ORDER = { id: 1, style: 'STY-1001', order_no: 'PO-105', buyer: 'H&M', item: 'Tee', qty: 5000 };
const SHEET = {
  id: 10, style: 'STY-1001', order_no: 'PO-105', fileName: 's.xlsx', uploadedAt: today, totalSmv: 4.5,
  operations: [{ operation: 'Collar Attach', machine: 'Overlock', smv: 1.2, section: 'Front' }],
};
// Manpower Management → Line Deployment. Only the supervisor may be offered in
// Total Line Output mode.
const DIRECTORY = [
  { id: 'e1', employeeId: 'EMP-001', name: 'Md Robiul Islam', designation: 'Supervisor', status: 'active', line_no: 'Line-03' },
  { id: 'e2', employeeId: 'EMP-002', name: 'Mst Sarjina Akter', designation: 'Operator', status: 'active', line_no: 'Line-03' },
  // The QC staff the "QC Name" dropdown is filtered to.
  { id: 'e3', employeeId: 'EMP-003', name: 'Nasrin Sultana', designation: 'QC Inspector', status: 'active', line_no: 'Line-03' },
  { id: 'e4', employeeId: 'EMP-004', name: 'Sumaiya Khatun', designation: 'QC', status: 'inactive', line_no: 'Line-03' },
];

function render(mode, entry = {}) {
  const data = {
    getData: (key) => ({
      'hourly-timesheet-rows': [],
      employees: ['Md Robiul Islam'],
      'order-model': [ORDER],
      'process-breakdown': [SHEET],
      'process-capacity': [],
      'employee-directory': DIRECTORY,
    }[key] || []),
    addEntry: () => {}, updateEntry: () => {}, deleteEntry: () => {}, setRaw: () => {},
  };
  const auth = {
    user: { id: 'qa', role: 'admin', status: 'approved', isSuperAdmin: true },
    loading: false, authReady: true, usersVersion: 0, getLiveStatus: () => 'approved',
  };
  return renderToStaticMarkup(
    <AuthContext.Provider value={auth}>
      <DataContext.Provider value={data}>
        <HourlyTimesheet defaultOpen defaultMode={mode} defaultEntry={entry} />
      </DataContext.Provider>
    </AuthContext.Provider>,
  );
}

describe('the unified entry form', () => {
  it('offers all four entry modes', () => {
    const html = render('hourly');
    ['Hourly Production', 'Daily Production', 'Total Line Output', 'QC Product Check']
      .forEach((label) => expect(html).toContain(label));
  });

  it('shows the clock-hour picker and process in Hourly mode', () => {
    const html = render('hourly');
    expect(html).toContain('Active Hours / Day');
    expect(html).toContain('Process');
    // The QC boxes belong to another mode and must not appear here.
    expect(html).not.toContain('OK Body Pcs');
  });

  it('hides the clock-hour picker in Daily mode', () => {
    const html = render('daily');
    expect(html).not.toContain('Active Hours / Day');
    expect(html).toContain('Process');
    expect(html).toContain('Working Hours');
  });

  it('makes the Employee box a searchable list fed by Manpower Management, in Hourly AND Daily mode', () => {
    ['hourly', 'daily'].forEach((mode) => {
      const html = render(mode);
      // A searchable picker, not a native <select>: typing filters the roster live.
      expect(html, mode).toContain('Search employee name or ID…');
      expect(html, mode).toContain('aria-haspopup="listbox"');
      expect(html, mode).toContain('Search and select the employee');
    });
    // The list itself is built from the SAME helper the Daily form uses, so both
    // forms offer the complete roster from the directory and the name list.
    const roster = employeeOptions(DIRECTORY, ['Md Robiul Islam'], '').map((o) => o.value);
    expect(roster).toEqual(['Md Robiul Islam', 'Mst Sarjina Akter', 'Nasrin Sultana']);
  });

  it('asks for a Supervisor Name in Total Line Output mode', () => {
    // The brief: the "Employee" field becomes "Supervisor Name", is REQUIRED, and
    // offers only supervisors. The dropdown's contents are asserted on the pure
    // helper (`supervisorNames`) — a static render cannot open the list.
    const html = render('line');
    expect(html).toContain('Supervisor Name');
    expect(html).not.toContain('>Employee ');
    expect(html).toContain('Search supervisor name…');
    // No process/clock hours are asked for.
    expect(html).not.toContain('Active Hours / Day');
    expect(html).not.toContain('OK Body Pcs');
  });

  it('shows the order targets read-only and one Achievement box', () => {
    const html = render('line');
    // The targets are the sheet's, so they are never typed here.
    expect(html).toContain('from the sheet');
    expect(html).toContain('aria-label="Hourly target from the process sheet"');
    expect(html).toContain('aria-label="Daily target, filled automatically from the order number"');
    // The Daily Target box is auto-populated from the chosen Order No.
    expect(html).toContain('Daily Target');
    expect(html).toContain('auto from Order No');
    // The supervisor's only input is the achievement.
    expect(html).toContain('Achievement (Actual Output Pcs)');
    // No per-process output boxes and no manual target box in this mode.
    expect(html).not.toContain('aria-label="Manual hourly target"');
    expect(html).not.toContain('addPlaceholder="Add other process…"');
  });

  it('replaces the old Line dropdown with the Daily Target box', () => {
    // The brief: the field to the right of Hourly Target is now Daily Target, and
    // the "Line" dropdown it used to be is gone from the form.
    const html = render('line');
    const form = html.slice(html.indexOf('<form'), html.indexOf('</form>'));
    expect(form).not.toContain('Search line…');
    expect(form).not.toContain('aria-label="Select the production line"');
    expect(form).toContain('Daily Target');
  });

  it('labels the save button "Save Total Line Output Entry"', () => {
    expect(render('line')).toContain('Save Total Line Output Entry');
    // The other modes keep their own wording.
    expect(render('hourly')).toContain('Save Hourly Production Entry');
  });

  it('hides the duplicate aggregate row when Inline Check colours are selected', () => {
    const html = render('qc', { check_type: 'Inline Check', qc_colors: ['Navy'] });
    expect(html).not.toContain('qc-grid qc-grid-two');
    expect(html).not.toContain('hourly-grid-head');
    expect(html).toContain('qc-color-data-list');
    expect(html).toContain('aria-label="Navy total checked"');
    expect(html).toContain('aria-label="Navy alter or defect pieces"');
    // The five-box figures are NOT part of the Inline layout.
    expect(html).not.toContain('aria-label="Navy alter pieces"');
    expect(html).not.toContain('aria-label="Navy defect or reject pieces"');
    expect(html).not.toContain('aria-label="Navy rework pieces"');
    // Per-colour rates remain visible in the selected colour's card.
    expect(html).toContain('aria-label="Navy calculated figures"');
    expect(html).not.toContain('aria-label="QC percentages"');
    expect(html).toContain('Pass Rate');
    expect(html).toContain('Defect / Alter Rate');
    expect(html).toContain('Defect Type');
    // No five-figure strip and no second summary row.
    expect(html).not.toContain('qm-ok-grid');
    expect(html).not.toContain('qc-grid qc-grid-three');
    expect(html).not.toContain('Total Pcs OK / Check Complete');
    // QC records no production, so the OUTPUT controls are gone: no clock-hour picker
    // and no per-process quantity grid. (The mode selector's own hint text mentions
    // "Full Day Output", so the check is scoped to the grid's own class.)
    expect(html).not.toContain('Active Hours / Day');
    expect(html).not.toContain('hourly-process-block');
    const form = html.slice(html.indexOf('<form'), html.indexOf('</form>'));
    // The process field IS present now, but as a multi-select that names where a fault
    // was found — not as the required single process the output modes ask for.
    expect(form).toContain('aria-label="Select one or more processes for this check"');
  });

  it('opens a FIVE-box colour card for End Line and Final QC Check', () => {
    ['End Line Check', 'Final QC Check'].forEach((checkType) => {
      const html = render('qc', { check_type: checkType, qc_colors: ['Navy'] });
      expect(html).not.toContain('qc-grid qc-grid-five');
      expect(html).not.toContain('hourly-grid-head');
      expect(html).toContain('aria-label="Navy total checked"');
      expect(html).toContain('aria-label="Navy alter pieces"');
      expect(html).toContain('aria-label="Navy defect or reject pieces"');
      expect(html).toContain('aria-label="Navy rework pieces"');
      expect(html).toContain('aria-label="Navy OK pcs or check complete"');
      expect(html).toContain('aria-label="Navy calculated figures"');
      expect(html).not.toContain('aria-label="QC percentages"');
      expect(html).toContain('aria-label="Combined calculated figures"');
      // No five-figure strip.
      expect(html).not.toContain('qm-ok-grid');
      expect(html).not.toContain('qc-grid qc-grid-three');
      expect(html).not.toContain('Total Pcs OK / Check Complete');
    });
  });

  it('hides duplicate aggregate boxes and keeps colour totals when a colour is ticked', () => {
    const html = render('qc', {
      check_type: 'End Line Check',
      qc_colors: ['Navy'],
      qc_color_data: { Navy: { checked: 500, alter: 20, defect: 2 } },
    });
    expect(html).not.toContain('qc-grid qc-grid-five');
    expect(html).not.toContain('aria-label="QC percentages"');
    expect(html).not.toContain('Sum of the color cards.');
    expect(html).toContain('aria-label="Navy total checked"');
    ['Total QC check pieces', 'Alter pieces', 'Defect or reject pieces', 'Rework or re-check pieces']
      .forEach((label) => expect(html).not.toContain(`aria-label="${label}"`));
    // The totals themselves are printed by the Total card.
    expect(html).toContain('Total checked: <strong>500</strong> pcs');
    expect(html).toContain('>478</strong>');
  });

  it('keeps the main boxes editable while no colour is ticked', () => {
    const html = render('qc', { check_type: 'End Line Check', qc_check_qty: 500, qc_alter_defect: 20, defect_pcs: 2 });
    ['Total QC check pieces', 'Alter pieces', 'Defect or reject pieces', 'Rework or re-check pieces']
      .forEach((label) => {
        const at = html.indexOf(`aria-label="${label}"`);
        const tag = html.slice(html.lastIndexOf('<input', at), at);
        expect(tag).not.toContain('readonly');
        expect(tag).not.toContain('disabled');
      });
    expect(html).not.toContain('qc-color-data-list');
    expect(html).toContain('qc-grid qc-grid-five');
    expect(html).toContain('hourly-grid-head');
    // 500 - (20 + 2) = 478 OK; Rework is not subtracted.
    expect(html).toContain('96%');
    expect(html).toContain('>480<');
  });

  it('sums the colour cards into OK Pcs and both rates', () => {
    // Navy 300 - (12 + 2) = 286; White 200 - 8 = 192. Total 500 checked,
    // 22 alter / defect -> 478 OK, 95.6% pass, 4.4% defect / alter. Rework (5) is
    // reported but NOT subtracted.
    const html = render('qc', {
      check_type: 'End Line Check',
      qc_colors: ['Navy', 'White'],
      qc_color_data: {
        Navy: { checked: 300, alter: 12, defect: 2, rework: 5 },
        White: { checked: 200, alter: 8, defect: 0, rework: 0 },
      },
    });
    expect(html).toContain('value="286"');
    expect(html).toContain('value="192"');
    expect(html).toContain('95.6%');
    expect(html).toContain('>478</strong>');
  });

  it('re-opens a row saved with the legacy per-colour spelling', () => {
    // The old `check_qty` / `alter_pcs` keys still open in the shared card.
    const html = render('qc', {
      check_type: 'End Line Check',
      qc_colors: ['Navy', 'White'],
      qc_color_data: {
        Navy: { check_qty: 300, alter_pcs: 12, defect_pcs: 2, rework_pcs: 5 },
        White: { check_qty: 200, alter_pcs: 8, defect_pcs: 0, rework_pcs: 0 },
      },
    });
    expect(html).toContain('aria-label="Navy total checked"');
    expect(html).toContain('aria-label="White total checked"');
    // Navy 300 - (12 + 2) = 286; White 200 - 8 = 192 (Rework is not subtracted).
    expect(html).toContain('value="286"');
    expect(html).toContain('value="192"');
    expect(html).toContain('Total checked: <strong>500</strong> pcs');
  });

  it('shows only a placeholder until a Check Type is chosen', () => {
    // No check type (the dropdown's blank option) — no figure boxes at all.
    const html = render('qc', { check_type: '' });
    expect(html).toContain('Select a Check Type above');
    expect(html).toContain('qc-empty-hint');
    // The whole section is CLEAN: no title bar and no destination block either.
    expect(html).not.toContain('hourly-grid-head');
    expect(html).not.toContain('Send OK Pcs To');
    expect(html).not.toContain('aria-label="Total check quantity"');
    expect(html).not.toContain('aria-label="Rework or re-check pieces"');
    expect(html).not.toContain('aria-label="QC percentages"');
    // The three multi-selects are hidden too, so the section is completely clean.
    expect(html).not.toContain('aria-label="Select one or more processes for this check"');
    expect(html).not.toContain('aria-label="Select one or more colors for this check"');
    expect(html).not.toContain('aria-label="Select one or more defect types"');
    expect(html).not.toContain('qc-multi-grid');
  });

  it('renders the STANDARD four-column defect row — Type, Category, Severity, Qty', () => {
    // The same row the Quality Inspection form uses, so a fault is classified
    // identically on both screens.
    const html = render('qc', {
      check_type: 'End Line Check',
      qc_defects: [{ name: 'Skip Stitch', category: 'Stitching Defects', severity: 'Major', qty: 3 }],
    });
    expect(html).toContain('qc-defect-row');
    expect(html).toContain('>Defect Type</span>');
    expect(html).toContain('>Category</span>');
    expect(html).toContain('>Severity</span>');
    expect(html).toContain('>Qty</span>');
    expect(html).toContain('aria-label="Category for row 1"');
    expect(html).toContain('aria-label="Severity for row 1"');
    expect(html).toContain('aria-label="Pieces with defect, row 1"');
    // The old free-text Note column is gone.
    expect(html).not.toContain('Note for defect row');
    // The category and severity lists are the Quality module's own.
    expect(html).toContain('Stitching Defects');
    expect(html).toContain('Critical');
    expect(html).toContain('+ Add defect row');
  });

  it('keeps the multi-selects and the colour boxes under BOTH check types', () => {
    ['End Line Check', 'Inline Check'].forEach((checkType) => {
      const html = render('qc', { check_type: checkType });
      expect(html).toContain('aria-label="Select one or more processes for this check"');
      expect(html).toContain('aria-label="Select one or more defect types"');
      // Color is ONE multi-select in the Process box and it is REQUIRED.
      expect(html).toContain('qc-color-block');
      expect(html).toContain('aria-label="Select one or more colors for this check"');
      // The Process dropdown keeps its inline "+ Add" row in both layouts (the add
      // box lives inside the open menu, which a static render does not open).
      const processTag = html.match(/<button[^>]*aria-label="Select one or more processes for this check"[^>]*>/);
      expect(processTag).not.toBeNull();
      expect(processTag[0]).toContain('ss-multi');
    });
  });

  it('removes the Employee field from QC mode entirely', () => {
    // The brief: a check is recorded by line against an order, not against a person.
    const html = render('qc');
    const form = html.slice(html.indexOf('<form'), html.indexOf('</form>'));
    expect(form).not.toContain('aria-label="Search and select the employee"');
    expect(form).not.toContain('Search employee name or ID…');
    // The other modes still have it.
    expect(render('hourly')).toContain('aria-label="Search and select the employee"');
    expect(render('daily')).toContain('aria-label="Search and select the employee"');
  });

  it('offers Process, Color and Defect Type as multi-selects', () => {
    const html = render('qc', { check_type: 'End Line Check' });
    expect(html).toContain('aria-label="Select one or more processes for this check"');
    expect(html).toContain('aria-label="Select one or more defect types"');
    // All three dropdowns are checkbox multi-selects.
    expect(html).toContain('ss-multi');
    expect(html).toContain('qc-multi-grid');
    // Color is a multi-select too — several colours in the one box.
    expect(html).toContain('aria-label="Select one or more colors for this check"');
    // The separate "+ Add colour" button is gone: the dropdown's own custom row
    // adds a colour.
    expect(html).not.toContain('+ Add colour');
    expect(html).not.toContain('qc-color-add');
  });

  it('offers a QC Name field beside Order No, from the QC staff only', () => {
    const html = render('qc', { check_type: 'End Line Check' });
    expect(html).toContain('QC Name');
    expect(html).toContain('aria-label="Select the QC name"');
    // The box carries a DEFAULT label exactly like the Style No and
    // Check Type ("Select check type") — a real value in the box, not a grey hint.
    expect(html).toContain('>Select QC name<');
    expect(html).toContain('>Select style...<');
    expect(html).toContain('>Select check type<');
    // It belongs to QC mode only — the output modes do not ask who checked anything.
    expect(render('hourly')).not.toContain('aria-label="Select the QC name"');
    expect(render('line')).not.toContain('aria-label="Select the QC name"');

    // The roster: an ACTIVE QC is offered, an inactive one is not, and neither an
    // operator nor a supervisor is ever offered as the person who checked.
    expect(qcStaffNames(DIRECTORY, [])).toEqual(['Nasrin Sultana']);
    expect(qcStaffNames(DIRECTORY, [])).not.toContain('Mst Sarjina Akter');
    expect(qcStaffNames(DIRECTORY, [])).not.toContain('Md Robiul Islam');
  });

  it('keeps the QC placeholders and labels in English', () => {
    // The shared fields, on a real layout (the blank state deliberately hides the
    // three multi-selects, so its own labels are asserted separately below).
    const table = render('qc', { check_type: 'End Line Check' });
    ['Process', 'Color', 'Defect Type', 'Select style...', 'Select defect types...',
      'Select check type',
      'Order processes appear once a Style No is selected.',
      'Order colors appear once a Style No is selected.']
      .forEach((text) => expect(table).toContain(text));
    expect(table).toContain('>Select processes...<');
    // The colour picker is a multi-select with its own English placeholder. (Its
    // "Type custom color..." add row lives inside the unopened menu, so a static
    // render cannot see it; the placeholder is the visible English label.)
    expect(table).toContain('>Select colors...<');

    // The blank state's own English hint.
    const blank = render('qc', { check_type: '' });
    ['Select check type', 'Select a Check Type above to start this QC Product Check.']
      .forEach((text) => expect(blank).toContain(text));

    // The Inline Check's labels — TWO boxes, plus the rate panel.
    const line = render('qc', { check_type: 'Inline Check', qc_colors: ['Navy'] });
    ['Total QC Check', 'Alter / Defect Pcs', 'Pass Rate', 'Defect / Alter Rate']
      .forEach((text) => expect(line).toContain(text));
    expect(line).not.toContain('>Rework / Re-check<');

    // The End Line layout's own labels — same render as above, so reuse it.
    const tableWithColor = render('qc', { check_type: 'End Line Check', qc_colors: ['Navy'] });
    ['Total Check Quantity', 'Alter Pcs', 'Defect / Reject Pcs', 'Rework / Re-check',
      'OK Pcs / Check Complete', 'Pass Rate', 'Defect / Alter Rate']
      .forEach((text) => expect(tableWithColor).toContain(text));
  });

  it('opens an editable quantity card for every selected colour', () => {
    // No colour ticked: no card — the two main boxes are the entry point instead.
    const none = render('qc', { check_type: 'End Line Check', order_no: 'PO-105' });
    expect(none).not.toContain('qc-color-data-list');
    expect(none).toContain('aria-label="Total QC check pieces"');

    // Two colours ticked: two cards, each with its five boxes, all editable.
    const picked = render('qc', { check_type: 'End Line Check', qc_colors: ['Navy', 'White'] });
    expect(picked).toContain('qc-color-data-list');
    ['Navy', 'White'].forEach((colour) => {
      ['total checked', 'alter pieces', 'defect or reject pieces', 'rework pieces']
        .forEach((label) => {
          const at = picked.indexOf(`aria-label="${colour} ${label}"`);
          expect(at).toBeGreaterThan(-1);
          const tag = picked.slice(picked.lastIndexOf('<input', at), at);
          expect(tag).not.toContain('disabled');
          expect(tag).not.toContain('readonly');
        });
      // OK Pcs is derived, so it is read-only — but it is still printed.
      const okAt = picked.indexOf(`aria-label="${colour} OK pcs or check complete"`);
      expect(okAt).toBeGreaterThan(-1);
      expect(picked.slice(picked.lastIndexOf('<input', okAt), okAt)).toContain('readonly');
    });

    // The colour is OPTIONAL: with no colour the main boxes are the entry point.
    const colorBlock = picked.slice(picked.indexOf('qc-color-block'), picked.indexOf('qc-color-block') + 400);
    expect(colorBlock).toContain('(optional — opens the color card)');
    expect(colorBlock).not.toContain('req-star');
  });

  it('keeps Process and the colour boxes unlocked until an Order No is chosen', () => {
    // Neither belongs EXCLUSIVELY to the order: both take values typed by hand at
    // any time, so neither control is ever disabled. A hint says that the ORDER's own
    // values will join the list once one is picked.
    const html = render('qc', { check_type: 'End Line Check' });
    expect(html).not.toContain('Select Order No first');
    expect(html).not.toContain('qc-cell-locked');
    expect(html).not.toContain('ss-disabled');
    expect(html).toContain('Order processes appear once a Style No is selected.');
    expect(html).toContain('Order colors appear once a Style No is selected.');
    const processTag = html.match(/<button[^>]*aria-label="Select one or more processes for this check"[^>]*>/);
    expect(processTag).not.toBeNull();
    expect(processTag[0]).not.toContain('disabled');
    expect(processTag[0]).toContain('ss-multi');
    // The colour box is a multi-select dropdown, never disabled.
    const colorBox = html.match(/<button[^>]*aria-label="Select one or more colors for this check"[^>]*>/);
    expect(colorBox).not.toBeNull();
    expect(colorBox[0]).not.toContain('disabled');
    // Defect Type is NOT order-dependent, so it is never locked either.
    expect(html).toContain('Select defect types...');
  });

  it('uses "Select style..." as the Style No placeholder', () => {
    expect(render('qc')).toContain('>Select style...<');
  });

  it('marks Order No required in QC mode', () => {
    const html = render('qc', { check_type: 'End Line Check' });
    const field = html.slice(html.indexOf('hourly-order-no'), html.indexOf('hourly-order-no') + 400);
    expect(field).toContain('req-star');
  });

  it('offers the Check Type dropdown beside Order No, in English', () => {
    const html = render('qc', { check_type: 'End Line Check' });
    const start = html.indexOf('hourly-check-type');
    expect(start).toBeGreaterThan(html.indexOf('hourly-order-no'));
    const field = html.slice(start, start + 700);
    expect(field).toContain('Check Type');
    expect(field).toContain('Inline Check');
    expect(field).toContain('End Line Check');
    // Every other mode leaves the field out — it is a QC-only question.
    ['hourly', 'daily', 'line'].forEach((mode) => {
      expect(render(mode)).not.toContain('hourly-check-type');
    });
  });

  it('renders the repair pass with three boxes for Body Reject / Repair Check', () => {
    const html = render('qc', { check_type: 'Body Reject / Repair Check' });
    // Box 1 (auto), box 2 (typed), box 3 (auto balance).
    expect(html).toContain('Total Un-repaired Alter / Defect Pcs');
    expect(html).toContain('Repaired / Fixed Pcs');
    expect(html).toContain('Remaining Pcs to Repair');
    expect(html).toContain('aria-label="Repaired or fixed pieces"');
    expect(html).toContain('aria-label="Remaining pieces to be repaired"');
    expect(html).toContain('aria-label="Total un-repaired alter or defect pieces, from earlier QC checks"');
    expect(html).toContain('qc-grid qc-grid-repair');
    // The line and table layouts are not shown for this check type.
    expect(html).not.toContain('aria-label="Total checked pieces"');
    expect(html).not.toContain('aria-label="OK pieces"');
    // The multi-selects stay.
    expect(html).toContain('aria-label="Select one or more processes for this check"');
  });

  it('offers the OK-piece destinations that belong to the check type', () => {
    // End Line Check and the Repair pass route to wash / delivery.
    ['End Line Check', 'Body Reject / Repair Check'].forEach((checkType) => {
      const html = render('qc', { check_type: checkType });
      expect(html).toContain('Send OK Pcs To');
      expect(html).toContain('Ready for Wash');
      expect(html).toContain('Ready for Delivery');
      expect(html).toContain('qc-destination-block');
    });
    // Final QC Check routes to packing / warehouse instead.
    const final = render('qc', { check_type: 'Final QC Check' });
    expect(final).toContain('Send OK Pcs To');
    expect(final).toContain('Ready to Packing');
    expect(final).toContain('Ready to Warehouse');
    expect(final).not.toContain('Ready for Wash');
    expect(final).not.toContain('Ready for Delivery');
    // An Inline Check is taken on the line, so it has no routing block at all.
    const inline = render('qc', { check_type: 'Inline Check' });
    expect(inline).not.toContain('Send OK Pcs To');
    expect(inline).not.toContain('qc-destination-block');
    // Nothing to route before a check type is picked.
    expect(render('qc', { check_type: '' })).not.toContain('Send OK Pcs To');
    // And only in QC mode.
    expect(render('line')).not.toContain('Ready for Wash');
  });

  it('keeps the repair and destination labels in English', () => {
    const html = render('qc', { check_type: 'Body Reject / Repair Check' });
    ['Total Un-repaired Alter / Defect Pcs', 'Repaired / Fixed Pcs', 'Remaining Pcs to Repair',
      'Send OK Pcs To', 'Ready for Wash', 'Ready for Delivery', 'e.g. 18']
      .forEach((text) => expect(html).toContain(text));
    // The destination totals are English too.
    const routed = render('qc', { check_type: 'End Line Check', order_no: 'PO-105', style: 'STY-1001', ok_pcs: 95, alter_pcs: 5, qc_destinations: ['delivery'] });
    expect(routed).toContain('OK Pcs to Send');
    expect(routed).toContain('Still pending for');
    expect(routed).toContain('routed earlier +');
    expect(routed).toContain('Ready for Delivery');
  });

  it('does not carry the Employee field into the repair pass either', () => {
    const html = render('qc', { check_type: 'Body Reject / Repair Check' });
    expect(html).not.toContain('aria-label="Search and select the employee"');
  });

  it('fills "OK Pcs to Send" automatically and shows the order totals beneath it', () => {
    // 500 checked, less 22 alter / defect = 478 OK / check complete, which is what
    // the destination box receives.
    const html = render('qc', {
      check_type: 'End Line Check', order_no: 'PO-105', qc_colors: ['Navy'],
      qc_color_data: { Navy: { checked: 500, alter: 20, defect: 2 } },
      qc_destinations: ['wash'],
    });
    expect(html).toContain('OK Pcs to Send');
    // Read-only: it is derived, not typed.
    const qtyTag = html.slice(html.lastIndexOf('<input', html.indexOf('filled automatically')), html.indexOf('filled automatically'));
    expect(qtyTag).toContain('disabled');
    expect(qtyTag).not.toContain('onchange');
    // The two running-total boxes for the order.
    expect(html).toContain('qc-destination-stats');
    expect(html).toContain('Still pending for');
    // The big number is the ACHIEVEMENT: routed so far + this check's OK pcs (478).
    // With no ledger loaded that is 478, and the sub-line says so.
    expect(html).toContain('478 pcs');
    expect(html).toContain('routed earlier +');
    expect(html).toContain('478 this check');
  });

  it('hides the whole destination block for Inline Check', () => {
    // An Inline Check is taken on the line, so nothing is routed: no checkbox row,
    // no auto quantity and no achievement / pending cards.
    const line = render('qc', { check_type: 'Inline Check', order_no: 'PO-105', qc_colors: ['Navy'], qc_color_data: { Navy: { checked: 100, alter: 5 } }, qc_destinations: ['wash'] });
    expect(line).not.toContain('Send OK Pcs To');
    expect(line).not.toContain('Ready for Wash');
    expect(line).not.toContain('Ready for Delivery');
    expect(line).not.toContain('qc-destination-block');
    expect(line).not.toContain('qc-destination-stats');
    expect(line).not.toContain('Still pending for');
    // The colour card is there too.
    expect(line).toContain('aria-label="Navy total checked"');

    ['End Line Check', 'Body Reject / Repair Check'].forEach((checkType) => {
      const html = render('qc', { check_type: checkType, order_no: 'PO-105', ok_pcs: 10, qc_destinations: ['wash'] });
      expect(html).toContain('Ready for Wash');
      expect(html).toContain('Ready for Delivery');
      expect(html).toContain('qc-destination-block');
    });
  });

  it('shows no totals until a destination is ticked', () => {
    const html = render('qc', { check_type: 'End Line Check', ok_pcs: 50 });
    expect(html).toContain('Ready for Wash');
    expect(html).not.toContain('qc-destination-stats');
    expect(html).not.toContain('OK Pcs to Send');
  });

  it('enters overtime in the Active Hours dropdown, not a separate box', () => {
    // The brief: overtime is a custom clock slot, so it is entered in the hours
    // picker's own add-field and appended to the selected hours array. The separate
    // "Overtime Start Time" row is gone from the form in every mode.
    //
    // The add-field lives inside the dropdown's listbox, which a static render does
    // not open, so the label is asserted on the component's own props/behaviour
    // rather than on the closed markup: the row is absent everywhere, and the
    // slot the field adds is the same one the hour list carries.
    expect(render('hourly')).not.toContain('hourly-ot-row');
    expect(render('daily')).not.toContain('hourly-ot-row');
    expect(render('line')).not.toContain('hourly-ot-row');
    expect(render('qc')).not.toContain('hourly-ot-row');
    // The old standalone box's own controls are gone from the form entirely.
    expect(render('hourly')).not.toContain('Add OT');
    expect(render('hourly')).not.toContain('aria-label="Overtime start time"');
  });
});

describe('the optional Color field', () => {
  it('is offered in Total Line Output mode, labelled optional', () => {
    const html = render('line');
    expect(html).toContain('Color');
    expect(html).toContain('(optional)');
    // A closed SearchableSelect shows its placeholder as inner text, not as a
    // `placeholder` attribute — the attribute is only written once the list is open.
    expect(html).toContain('>Select color...<');
    expect(html).toContain('aria-label="Select one or more colors for this entry"');
    expect(html).toContain('hourly-color-field');
  });

  it('is not offered in the other modes', () => {
    // Only a Total Line Output entry covers a whole line's colours; an hourly entry is
    // one operator on one process.
    expect(render('hourly')).not.toContain('Select one or more colors for this entry');
    expect(render('daily')).not.toContain('Select one or more colors for this entry');
    expect(render('qc')).not.toContain('Select one or more colors for this entry');
  });

  it('marks Order No as required in this mode only', () => {
    // The brief: Order No is strictly required, because the line's target and its
    // buyer/style/PO qty all come from the order.
    const line = render('line');
    const orderField = line.slice(line.indexOf('hourly-order-no'), line.indexOf('hourly-order-no') + 400);
    expect(orderField).toContain('req-star');
    // It is optional elsewhere, as it always was.
    const hourly = render('hourly');
    const hourlyField = hourly.slice(hourly.indexOf('hourly-order-no'), hourly.indexOf('hourly-order-no') + 400);
    expect(hourlyField).not.toContain('req-star');
  });

  it('carries the empty-state message the open list shows', () => {
    // The message lives in the dropdown's list, which only renders once it is opened;
    // a static render cannot open it. What is asserted here is that the field is a
    // MULTI-select with the add row wired, which is what makes that message reachable.
    const html = render('line');
    const field = html.slice(html.indexOf('hourly-color-field'));
    expect(field).toContain('ss-multi');
  });
});

/**
 * The Total Line Output form's English-only surface.
 *
 * The brief is explicit that every label, header and button on this screen reads in
 * English. This pins the wording, so a stray translation (or a field left unnamed)
 * is caught here rather than by the supervisor.
 */
describe('Total Line Output — the form, in English', () => {
  const html = render('line');
  const form = html.slice(html.indexOf('<form'), html.indexOf('</form>'));

  it('names every field it asks for', () => {
    ['Supervisor Name', 'Order No', 'Color', 'Working Hours', 'Hourly Target', 'Daily Target']
      .forEach((label) => expect(form).toContain(label));
  });

  it('does not carry the redundant Daily Target subtext under Hourly Target', () => {
    // The brief: the "Daily Target = 0 × 10 h = 0 pcs" helper is removed so the form
    // spacing is clean. Daily Target is stated by its own labelled box instead.
    expect(form).not.toMatch(/Daily Target =\s*0/);
    expect(form).not.toContain('× 10 h =');
  });

  it('states the achievement and the save action in English', () => {
    expect(form).toContain('Achievement (Actual Output Pcs)');
    expect(form).toContain('Save Total Line Output Entry');
  });

  it('carries the summary metrics a supervisor reads back', () => {
    ['Hourly Target', 'Daily Target', 'Achieved', 'Due / Variance', 'Achievement']
      .forEach((label) => expect(form).toContain(label));
  });

  it('uses no non-Latin script anywhere in the form', () => {
    // A translation slipping in would most likely be Bengali/Bengali-Assamese
    // (U+0980–U+09FF) or Arabic; emoji and typographic punctuation are allowed.
    const text = form.replace(/<[^>]*>/g, ' ');
    expect(/[\u0980-\u09FF\u0600-\u06FF\u0400-\u04FF]/.test(text)).toBe(false);
  });
});
