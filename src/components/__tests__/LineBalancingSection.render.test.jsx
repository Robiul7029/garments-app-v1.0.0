import React from 'react';
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import LineBalancingSection from '../LineBalancingSection';

/**
 * The Smart Line Balancing & Target Generator.
 *
 * It sits under the Capacity panel and answers the planning question the panel
 * does not: how the work divides across the operators. The maths here is the same
 * formula the panel uses, so the figures below are pinned against the same worked
 * example (25 operators, 8 hours, 70% efficiency) — if the two ever disagree, one
 * of these tests fails.
 */
const SHEET = [
  { operation: 'Collar Attach', machine: 'Overlock', smv: 1.2, section: 'Front' },
  { operation: 'Sleeve Join', machine: 'Overlock', smv: 1.5, section: 'Sleeve' },
  { operation: 'Side Seam', machine: 'Flatlock', smv: 2.1, section: 'Body' },
  { operation: 'Hemming', machine: 'Flatlock', smv: 1.7, section: 'Bottom' },
];

const render = (props) => renderToStaticMarkup(<LineBalancingSection {...props} />);

describe('the line balancing section', () => {
  it('shows the planning inputs with English labels and the requested shift defaults', () => {
    const html = render({ totalSMV: 6.5, operationsList: SHEET });
    expect(html).toContain('Total SMV (min)');
    expect(html).toContain('Total Manpower');
    expect(html).toContain('Working Hours');
    expect(html).toContain('Target Efficiency %');
    expect(html).toContain('value="10"');
    expect(html).toContain('value="100"');
    expect(html).not.toMatch(/[\u0980-\u09FF]/);
  });

  it('acts on the total SMV of the sheet it was given', () => {
    const html = render({ totalSMV: 6.5, operationsList: SHEET });
    expect(html).toContain('Total SMV 6.5');
    expect(html).toContain('4 operations');
  });

  it('derives daily and hourly targets from manpower, hours and efficiency', () => {
    // 25 × 8 × 60 × 70% = 8400 available minutes; ÷ 6.5 = 1292/day.
    const html = render({
      totalSMV: 6.5,
      operationsList: SHEET,
      defaults: { manpower: 25, workingHours: 8, efficiency: 70 },
    });
    expect(html).toContain('1,292');
    expect(html).toContain('161');
    expect(html).toContain('8,400');
  });

  it('reports the operator load as total SMV over manpower', () => {
    const html = render({
      totalSMV: 6.5,
      operationsList: SHEET,
      defaults: { manpower: 25, workingHours: 8, efficiency: 70 },
    });
    expect(html).toContain('Standard work per operator');
    expect(html).toContain('0.26'); // 6.5 ÷ 25
  });

  it('names the manpower in the English planning note', () => {
    const html = render({
      totalSMV: 6.5,
      operationsList: SHEET,
      defaults: { manpower: 25, workingHours: 8, efficiency: 70 },
    });
    expect(html).toContain('Planning note');
    expect(html).toContain('With 25 operators on the line');
  });

  it('states the missing-SMV case in English instead of alerting', () => {
    const html = render({ totalSMV: 0, operationsList: [] });
    expect(html).toContain('Select or upload a process sheet to load its total SMV.');
    expect(html).toContain('No SMV yet');
    expect(html).not.toContain('Production &amp; Target Summary');
  });

  it('shows the target summary automatically without a calculate button', () => {
    const html = render({ totalSMV: 6.5, operationsList: SHEET });
    expect(html).toContain('Production &amp; Target Summary');
    expect(html).not.toContain('Calculate Target &amp; Layout Plan');
  });

  it('falls back to the factory defaults when hours or efficiency are blank', () => {
    // A blank box should not silently plan a zero-piece day.
    const html = render({
      totalSMV: 6.5,
      operationsList: SHEET,
      defaults: { manpower: 25, workingHours: '', efficiency: '' },
    });
    // Blank shift fields fall back to 10 hours and 100% efficiency.
    expect(html).toContain('2,307');
    expect(html).toContain('230');
  });

  it('shows hourly, daily and monthly targets, total SMV and manpower together', () => {
    const html = render({
      totalSMV: 6.5,
      operationsList: SHEET,
      defaults: { manpower: 25, workingHours: 8, efficiency: 70 },
      workingDays: 26,
    });
    expect(html).toContain('Hourly Target');
    expect(html).toContain('Daily Target');
    expect(html).toContain('Monthly Target');
    // 1,292 pcs/day × 26 working days.
    expect(html).toContain('33,592');
    expect(html).toContain('Total SMV:');
    expect(html).toContain('Manpower:');
  });

  it('offers Print Summary and Export PDF beside the figures', () => {
    const html = render({ totalSMV: 6.5, operationsList: SHEET });
    expect(html).toContain('Print Summary');
    expect(html).toContain('Export PDF');
    expect(html).not.toMatch(/[\u0980-\u09FF]/);
  });

  it('offers Save only when the page allows writing', () => {
    const viewer = render({ totalSMV: 6.5, operationsList: SHEET });
    expect(viewer).not.toContain('Save Line Balancing');
    const editor = render({ totalSMV: 6.5, operationsList: SHEET, canSave: true, onSave: () => {} });
    expect(editor).toContain('Save Line Balancing');
  });

  it('lists the operation breakdown the printed sheet reproduces', () => {
    const html = render({ totalSMV: 6.5, operationsList: SHEET });
    expect(html).toContain('Operation Breakdown (4)');
    expect(html).toContain('Collar Attach');
    expect(html).toContain('Overlock');
  });

  // ---- Order / Style search ----

  it('offers a Style No search in English', () => {
    const html = render({ totalSMV: 6.5, operationsList: SHEET });
    expect(html).toContain('Search by Style No...');
    expect(html).toContain('aria-label="Search line balancing by Style No"');
    expect(html).toContain('Search');
    // The search is a form, so Enter submits it.
    expect(html).toContain('role="search"');
    expect(html).not.toMatch(/[\u0980-\u09FF]/);
  });

  it('names the active style in the section header', () => {
    const html = render({ totalSMV: 6.5, operationsList: SHEET, activeStyle: 'STY-1001' });
    expect(html).toContain('STY-1001 · Total SMV 6.5');
  });

  // ---- Dual save: status and redundant clicks ----

  it('offers the individual save with an explicit "not saved yet" status', () => {
    const html = render({ totalSMV: 6.5, operationsList: SHEET, canSave: true, onSave: () => { } });
    expect(html).toContain('Save Line Balancing');
    expect(html).toContain('Not saved yet');
    expect(html).toContain('lb-save-status');
  });

  it('shows a saved status, locks the inputs and offers Edit instead of Save', () => {
    const html = render({
      totalSMV: 6.5,
      operationsList: SHEET,
      canSave: true,
      onSave: () => { },
      savedAt: '2026-11-01T10:30:00.000Z',
      savedPlan: { totalSmv: 6.5, manpower: 10, workingHours: 10, efficiency: 100, operationCount: 4 },
    });
    expect(html).toContain('is-saved');
    expect(html).toContain('listed under Uploaded Sheets');
    expect(html).toContain('✔ Saved');
    // A clean save must not read as a warning.
    expect(html).not.toContain('edited since');
    // A saved plan is LOCKED: every planning box is disabled and the Save button is
    // replaced by Edit, so a stray keystroke cannot change what was written.
    expect(html).toContain('lb-inputs-locked');
    expect(html).toContain('Saved plan — the figures are locked. Select Edit to change them.');
    expect(html).toContain('✏️ Edit');
    expect(html).not.toContain('💾 Save Line Balancing');
  });

  it('reports unsaved changes and keeps the plan locked until Edit is pressed', () => {
    // The same completed save, for a plan whose manpower no longer matches what was
    // written: the amber state replaces the green one. The fields stay locked — the
    // figures are only editable after Edit — so the button is still Edit, not Save.
    const html = render({
      totalSMV: 6.5,
      operationsList: SHEET,
      canSave: true,
      onSave: () => { },
      defaults: { manpower: 30, workingHours: 10, efficiency: 100 },
      savedAt: '2026-11-01T10:30:00.000Z',
      savedPlan: { totalSmv: 6.5, manpower: 25, workingHours: 10, efficiency: 100, operationCount: 4 },
    });
    expect(html).toContain('is-dirty');
    expect(html).toContain('Unsaved changes');
    expect(html).not.toContain('✔ Saved');
    expect(html).toContain('lb-inputs-locked');
    expect(html).toContain('✏️ Edit');
  });

  it('keeps the inputs editable and Save live before anything has been saved', () => {
    const html = render({ totalSMV: 6.5, operationsList: SHEET, canSave: true, onSave: () => { } });
    expect(html).not.toContain('lb-inputs-locked');
    expect(html).toContain('💾 Save Line Balancing');
    expect(html).not.toContain('✏️ Edit');
  });

  it('holds both save buttons down while the master save is running', () => {
    const html = render({
      totalSMV: 6.5,
      operationsList: SHEET,
      canSave: true,
      onSave: () => { },
      masterSaving: true,
    });
    expect(html).toContain('Saving…');
    expect(html).toContain('Saving to the database');
    expect(html).toMatch(/disabled[^>]*>Saving/);
  });
});
