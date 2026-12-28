import { describe, it, expect } from 'vitest';
import {
  defectRate, dhu, firstPassYield, normaliseInspection, summariseInspections,
  filterInspections, dailyQualityTrend, lineComparison, defectPareto,
  inspectionPerformance, inspectorPerformance, aqlPlan, aqlCodeLetter, evaluateAql,
  ruleCriticalDefects, ruleDefectRateAboveLimit, ruleLineDeclining, ruleReworkOverdue,
  ruleFinalInspectionFailed, ruleRepeatedDefects, evaluateQualityAlerts,
  reworkFigures, summariseRework, nextReworkId, resolveDatePreset, validateInspectionForm,
  buildInspectionRecord, inspectionStatus, qualityAccess, buildReport, defectCode,
  inspectionCollectionOf,
  qualityHasFullAccess, orderChoices, qcStaffChoices, employeeIdForInspector,
  joinOperations, asOperationList, operationsForOrder, operationsOfSheet,
} from '../qualityEngine';

/**
 * The Quality Management arithmetic.
 *
 * These pin the definitions the whole module is built on: the three metrics,
 * the AQL plan, the alert rules, the rework figures and the report builders.
 * The screens only render what this module returns, so if these are right the
 * dashboard, the table, the charts and the exports agree by construction.
 */

const inline = (over = {}) => ({
  id: 'i1', date: '2026-11-01', line: 'Line-03', buyer: 'H&M', style: 'STY-1', poNo: 'PO-1',
  operation: 'Side Seam', inspector: 'Rina', checkedQty: 200, defectQty: 20, reworkQty: 5,
  rejectQty: 2, passedQty: 180, created_at: '2026-11-01T09:00:00Z',
  defects: [{ name: 'Open Seam', qty: 12, severity: 'Critical' }, { name: 'Skip Stitch', qty: 8, severity: 'Major' }],
  inspectionType: 'inline', ...over,
});

describe('the three quality metrics are separate', () => {
  it('counts defective PIECES for the defect rate', () => {
    expect(defectRate(20, 200)).toBe(10);
  });

  it('counts defect OCCURRENCES for DHU — a piece may carry several', () => {
    // 30 occurrences over 200 pieces: a different figure from the defect rate.
    expect(dhu(30, 200)).toBe(15);
    const r = normaliseInspection(inline());
    expect(r.defective).toBe(20);
    expect(r.defectOccurrences).toBe(20);
  });

  it('computes First Pass Yield from the first-time passes', () => {
    expect(firstPassYield(180, 200)).toBe(90);
  });

  it('is zero-safe everywhere', () => {
    expect(defectRate(5, 0)).toBe(0);
    expect(dhu(5, 0)).toBe(0);
    expect(firstPassYield(5, 0)).toBe(0);
  });
});

describe('normalising an inspection row', () => {
  it('reads the module shape', () => {
    const r = normaliseInspection(inline());
    expect(r).toMatchObject({
      type: 'inline', date: '2026-11-01', line: 'Line-03', buyer: 'H&M', po: 'PO-1',
      checked: 200, defective: 20, rework: 5, rejected: 2, passed: 180,
      criticalDefects: 12,
    });

    describe('inspection delete source', () => {
      it('uses the original collection for legacy rows and the type collection otherwise', () => {
        expect(inspectionCollectionOf({ type: 'inline', sourceCollection: 'quality-control' })).toBe('quality-control');
        expect(inspectionCollectionOf({ type: 'inline' })).toBe('inlineQc');
        expect(inspectionCollectionOf({ type: 'endline' })).toBe('endLineQc');
      });
    });
  });

  it('reads the legacy shape (checked / defect_qty / defect_type)', () => {
    const r = normaliseInspection({ date: '2026-10-12', line: 'Line-03', checked: 200, defect_qty: 20, defect_type: 'Skip Stitch' });
    expect(r.checked).toBe(200);
    expect(r.defective).toBe(20);
    expect(defectPareto([r])[0]).toMatchObject({ name: 'Skip Stitch', qty: 20 });
  });

  it('summarises a set with all the KPI figures', () => {
    const s = summariseInspections([inline(), inline({ id: 'i2', checkedQty: 100, defectQty: 0, passedQty: 100, defects: [] })]);
    expect(s.checked).toBe(300);
    expect(s.defective).toBe(20);
    expect(s.defectRate).toBe(6.7);
    expect(s.fpy).toBe(93.3);
    expect(s.entries).toBe(2);
  });
});

describe('filters', () => {
  const rows = [
    inline(),
    inline({ id: 'i2', date: '2026-11-02', line: 'Line-04', buyer: 'Zara', poNo: 'PO-2' }),
  ];

  it('filters by date range and attribute', () => {
    expect(filterInspections(rows, { from: '2026-11-02' })).toHaveLength(1);
    expect(filterInspections(rows, { buyer: 'zara' })).toHaveLength(1);
    expect(filterInspections(rows, { line: 'Line-03' })).toHaveLength(1);
  });

  it('supports a global search', () => {
    expect(filterInspections(rows, { search: 'po-2' })).toHaveLength(1);
  });

  it('filters Order Number and PO Number independently', () => {
    const row = {
      ...inline(),
      orderNo: 'ORD-1',
      poNo: 'PO-1',
      poQty: 5000,
    };
    expect(filterInspections([row], { po: 'ORD-1' })).toHaveLength(1);
    expect(filterInspections([row], { po: 'PO-1' })).toHaveLength(1);
    expect(filterInspections([row], { po: '5000' })).toHaveLength(0);
  });

  it('ignores empty filters', () => {
    expect(filterInspections(rows, {})).toHaveLength(2);
  });
});

describe('the analytics', () => {
  it('builds a daily trend in date order', () => {
    const trend = dailyQualityTrend([inline({ date: '2026-11-02' }), inline()]);
    expect(trend.map((t) => t.date)).toEqual(['2026-11-01', '2026-11-02']);
    expect(trend[0].defectRate).toBe(10);
  });

  it('ranks lines by First Pass Yield and names the best', () => {
    const lines = lineComparison([
      inline({ line: 'Line-01', checkedQty: 100, passedQty: 70, defectQty: 30 }),
      inline({ line: 'Line-02', checkedQty: 100, passedQty: 98, defectQty: 2 }),
    ]);
    expect(lines[0].line).toBe('Line-02');
    expect(lines[1].fpy).toBe(70);
  });

  it('ranks the defect Pareto with shares and a cumulative share', () => {
    const pareto = defectPareto([inline(), inline({ id: 'i2' })]);
    expect(pareto.map((p) => p.name)).toEqual(['Open Seam', 'Skip Stitch']);
    expect(pareto[0].qty).toBe(24);
    expect(pareto[0].share).toBe(60);
    expect(pareto[1].cumulative).toBe(100);
  });

  it('reports each inspection point, even with no rows', () => {
    const perf = inspectionPerformance([inline()]);
    expect(perf).toHaveLength(3);
    expect(perf.find((p) => p.key === 'inline').checked).toBe(200);
    expect(perf.find((p) => p.key === 'final').checked).toBe(0);
  });

  it('ranks the inspectors', () => {
    const perf = inspectorPerformance([inline(), inline({ inspector: 'Karim', checkedQty: 100, passedQty: 100, defectQty: 0 })]);
    expect(perf[0].inspector).toBe('Karim');
  });
});

describe('the AQL inspection plan', () => {
  it('resolves the code letter and sample size', () => {
    // 501-1200 pieces at general level II is code letter J -> 80 samples.
    expect(aqlCodeLetter(1200, 'II')).toBe('J');
    expect(aqlCodeLetter(1200, 'III')).toBe('K');
    const plan = aqlPlan({ lotQty: 1200, aql: '2.5', level: 'II' });
    expect(plan).toMatchObject({ codeLetter: 'J', sampleSize: 80, accept: 7, reject: 8, valid: true });
  });

  it('caps the sample at the lot quantity', () => {
    // A lot of 2 is code letter A (sample 2); a lot of 1 is below every band, so
    // the plan resolves with no sample rather than inventing one.
    expect(aqlPlan({ lotQty: 2, aql: '2.5' }).sampleSize).toBe(2);
    expect(aqlPlan({ lotQty: 1, aql: '2.5' })).toMatchObject({ codeLetter: '', valid: false });
  });

  it('judges a lot against the acceptance number', () => {
    const plan = aqlPlan({ lotQty: 1200, aql: '2.5' });
    expect(evaluateAql({ plan, major: 3, minor: 2 }).result).toBe('Passed');
    expect(evaluateAql({ plan, major: 9, minor: 2 }).result).toBe('Failed');
  });

  it('fails the lot on any critical defect', () => {
    const plan = aqlPlan({ lotQty: 1200, aql: '4.0' });
    expect(evaluateAql({ plan, critical: 1 }).result).toBe('Failed');
  });
});

describe('the smart alert rules', () => {
  it('raises a critical-defect alert', () => {
    expect(ruleCriticalDefects([normaliseInspection(inline())])).toHaveLength(1);
  });

  it('raises a defect-rate alert per line-day', () => {
    const alerts = ruleDefectRateAboveLimit([normaliseInspection(inline())]);
    expect(alerts).toHaveLength(1);
    expect(alerts[0].message).toContain('20 defective');
  });

  it('flags a declining line only with enough evidence', () => {
    expect(ruleLineDeclining([normaliseInspection(inline({ checkedQty: 10, passedQty: 5 }))])).toHaveLength(0);
    expect(ruleLineDeclining([normaliseInspection(inline({ checkedQty: 100, passedQty: 60 }))])).toHaveLength(1);
  });

  it('flags a rework job open too long', () => {
    const job = { id: 'r1', rework_id: 'RW-1', status: 'In Progress', assigned_date: '2026-10-25', rework_qty: 40 };
    expect(ruleReworkOverdue([job], undefined, '2026-11-01')).toHaveLength(1);
    expect(ruleReworkOverdue([{ ...job, status: 'Completed' }], undefined, '2026-11-01')).toHaveLength(0);
  });

  it('flags a failed final inspection', () => {
    const row = normaliseInspection({ inspectionType: 'final', result: 'Failed', checkedQty: 125, defectQty: 12, poNo: 'PO-1' }, 'final');
    expect(ruleFinalInspectionFailed([row])).toHaveLength(1);
  });

  it('flags a defect repeated at the same operation', () => {
    const rows = [inline(), inline({ id: 'x' }), inline({ id: 'y' })].map((r) => normaliseInspection(r));
    expect(ruleRepeatedDefects(rows)).toHaveLength(2);
  });

  it('runs every rule and sorts critical first', () => {
    const alerts = evaluateQualityAlerts({ rows: [normaliseInspection(inline())], today: '2026-11-01' });
    expect(alerts.length).toBeGreaterThan(0);
    expect(alerts[0].severity).toBe('critical');
  });
});

describe('rework figures', () => {
  it('derives pending and progress', () => {
    const f = reworkFigures({ rework_qty: 40, reinspected_qty: 30, passed_qty: 25 });
    expect(f).toMatchObject({ qty: 40, inspected: 30, passed: 25, failed: 5, pending: 10, progress: 75 });
  });

  it('summarises the open jobs', () => {
    const s = summariseRework([
      { rework_qty: 10, reinspected_qty: 10, passed_qty: 10, status: 'Completed' },
      { rework_qty: 20, reinspected_qty: 0, passed_qty: 0, status: 'Pending' },
    ]);
    expect(s).toMatchObject({ qty: 30, inspected: 10, passed: 10, pending: 20, open: 1 });
  });

  it('issues a readable rework id', () => {
    expect(nextReworkId([{ rework_id: 'RW-20261101-01' }], '2026-11-01')).toBe('RW-20261101-02');
    expect(nextReworkId([], '2026-11-01')).toBe('RW-20261101-01');
  });
});

describe('date presets', () => {
  it('resolves today and the rolling windows', () => {
    expect(resolveDatePreset('today', '2026-11-04')).toEqual({ from: '2026-11-04', to: '2026-11-04' });
    expect(resolveDatePreset('7d', '2026-11-04')).toEqual({ from: '2026-10-29', to: '2026-11-04' });
    expect(resolveDatePreset('month', '2026-11-04')).toEqual({ from: '2026-11-01', to: '2026-11-04' });
  });
});

describe('form validation and record building', () => {
  it('rejects an inline check with no checked quantity', () => {
    const { valid, errors } = validateInspectionForm('inline', {
      date: '2026-11-04', line: 'L1', inspector: 'Rina', poNo: 'PO-1', orderNo: 'ORD-1',
    });
    expect(valid).toBe(false);
    expect(errors.checkedQty).toBeTruthy();
  });

  it('rejects a check that names no order', () => {
    const { valid, errors } = validateInspectionForm('inline', {
      date: '2026-11-04', line: 'L1', inspector: 'Rina', checkedQty: 100,
    });
    expect(valid).toBe(false);
    expect(errors.orderNo).toBeTruthy();
  });

  it('requires the line when the order names one', () => {
    const { valid, errors } = validateInspectionForm('inline', {
      date: '2026-11-04', orderNo: 'ORD-1', inspector: 'Rina', checkedQty: 100, orderHasLine: true,
    });
    expect(valid).toBe(false);
    expect(errors.line).toBe('Production line is required.');
  });

  it('saves without a line when the order names none', () => {
    // An order that carries no line must still be inspectable — demanding one
    // blocked the save on a field the user had no correct value for.
    const { valid, errors } = validateInspectionForm('inline', {
      date: '2026-11-04', orderNo: 'ORD-1', inspector: 'Rina', checkedQty: 100, orderHasLine: false,
    });
    expect(errors.line).toBeUndefined();
    expect(valid).toBe(true);
  });

  it('builds an inline record with both metrics', () => {
    const rec = buildInspectionRecord('inline', inline());
    expect(rec).toMatchObject({ checkedQty: 200, defectQty: 20, defectOccurrences: 20, defectRate: 10, dhu: 10 });
  });

  // ---- REWORK PCS ----
  // The brief's auto-calculation: a reworked piece is not a complete piece, so the
  // OK figure is Total Checked - (Alter + Defect / Reject + Rework).
  it('subtracts Rework Pcs from OK Pcs, per colour and for the whole check', () => {
    const rec = buildInspectionRecord('inline', {
      date: '2026-11-04', orderNo: 'ORD-1', inspector: 'Rina',
      colors: ['Navy'],
      colorQty: { Navy: { checked: 500, alter: 20, defect: 10, rework: 5 } },
    });
    // 500 - (20 + 10 + 5) = 465 OK.
    expect(rec.colorQty[0]).toMatchObject({ name: 'Navy', checked: 500, alter: 20, defect: 10, rework: 5, ok_pcs: 465 });
    expect(rec).toMatchObject({ checkedQty: 500, alterQty: 20, reworkQty: 5, okQty: 465, passedQty: 465 });
  });

  it('takes Rework Pcs off the OK figure when the boxes are typed without colours', () => {
    const rec = buildInspectionRecord('inline', {
      date: '2026-11-04', orderNo: 'ORD-1', inspector: 'Rina',
      checkedQty: 300, alterQty: 25, defectQty: 15, reworkQty: 10,
    });
    // OK Pcs = 300 - (15 + 10) - 25 alter = 250, never negative. `defectQty` keeps the
    // long-standing "defect + alter" shape every existing reader expects.
    expect(rec).toMatchObject({
      checkedQty: 300, alterQty: 25, defectQty: 15, reworkQty: 10, okQty: 250, passedQty: 250,
    });
  }); 

  it('rejects a check whose alter, rework and reject exceed the pieces checked', () => {
    const { valid, errors } = validateInspectionForm('inline', {
      date: '2026-11-04', orderNo: 'ORD-1', line: 'Line-01', inspector: 'Rina', orderHasLine: true,
      checkedQty: 100, alterQty: 60, reworkQty: 50,
    });
    expect(valid).toBe(false);
    expect(errors.reworkQty).toMatch(/cannot exceed/i);
  });

  it('keeps order number, PO number, and PO quantity separate', () => {
    const rec = buildInspectionRecord('inline', {
      date: '2026-11-04', orderNo: 'ORD-1', poNo: '', poQty: 5000,
      modelNo: 'MODEL-1', modelName: 'Classic Pants', workType: 'Pants / Straight-leg trousers',
      checkedQty: 100,
    });
    expect(rec).toMatchObject({
      orderNo: 'ORD-1',
      poNo: '',
      poQty: 5000,
      modelNo: 'MODEL-1',
      modelName: 'Classic Pants',
      workType: 'Pants / Straight-leg trousers',
    });
  });

  it('builds a final record that is judged by the AQL plan', () => {
    const rec = buildInspectionRecord('final', {
      date: '2026-11-04', poNo: 'PO-1', inspector: 'Rina', orderQty: 1200, aql: '2.5',
      inspectionQty: 80, criticalDefects: 0, majorDefects: 4, minorDefects: 3,
    });
    expect(rec).toMatchObject({ sampleSize: 80, acceptNumber: 7, rejectNumber: 8, result: 'Passed' });
  });

  it('labels the status of a row', () => {
    expect(inspectionStatus(normaliseInspection(inline({ reworkQty: 0 }))).label).toBe('Passed');
    expect(inspectionStatus(normaliseInspection(inline())).label).toBe('Rework');
    expect(inspectionStatus({ result: 'Failed' }).label).toBe('Failed');
  });
});

describe('access and reports', () => {
  it('maps an ERP role onto a quality role with its capabilities', () => {
    const access = qualityAccess({
      roles: ['qc'], isSuperAdmin: false, can: (m, a) => a === 'view' || a === 'create' || a === 'export',
    });
    expect(access.role).toBe('qc_inspector');
    expect(access.canCreate).toBe(true);
    expect(access.canReview).toBe(false);
  });

  it('gives the administrator every capability', () => {
    const access = qualityAccess({ roles: [], isSuperAdmin: true, can: () => true });
    expect(access.role).toBe('administrator');
    expect(access.canConfigure).toBe(true);
  });

  it('builds a defect-analysis report from rows', () => {
    const report = buildReport('defect', { rows: [inline()] });
    expect(report.group.rows[0].name).toBe('Open Seam');
    expect(report.summary.checked).toBe(200);
  });

  it('codes a defect from its category prefix', () => {
    expect(defectCode('ST', 'Open Seam')).toBe('ST-OS');
  });
});
describe('the Manager override on the Quality module', () => {
  it('gives a production manager every action on Quality', () => {
    const access = qualityAccess({ roles: ['production_manager'], can: () => false });
    expect(access.role).toBe('qc_manager');
    expect(access.fullAccess).toBe(true);
    expect(access).toMatchObject({
      canCreate: true, canEdit: true, canDelete: true, canExport: true,
      canReview: true, canApprove: true, canConfigure: true,
    });
  });

  it('treats the legacy approved-manager role the same way', () => {
    const access = qualityAccess({ roles: ['manager'], can: () => false });
    expect(access.role).toBe('qc_manager');
    expect(access.canDelete).toBe(true);
  });

  it('does NOT widen an inspector', () => {
    const access = qualityAccess({ roles: ['qc'], can: (m, a) => a === 'create' });
    expect(access.role).toBe('qc_inspector');
    expect(access.fullAccess).toBe(false);
    expect(access.canCreate).toBe(true);
    expect(access.canDelete).toBe(false);
    expect(access.canConfigure).toBe(false);
  });

  it('names the roles that hold full access', () => {
    expect(qualityHasFullAccess('qc_manager')).toBe(true);
    expect(qualityHasFullAccess('production_manager')).toBe(true);
    expect(qualityHasFullAccess('factory_manager')).toBe(true);
    expect(qualityHasFullAccess('administrator')).toBe(true);
    expect(qualityHasFullAccess('qc_inspector')).toBe(false);
    expect(qualityHasFullAccess('qc_supervisor')).toBe(false);
  });
});
describe('the order master and QC staff the form auto-fills from', () => {
  const masters = {
    buyers: [{ id: 'b1', name: 'H&M' }],
    orders: [{ id: 'o1', orderNo: 'ORD-1', buyerId: 'b1', style: 'STY-1', line: 'Line-03', department: 'Sewing' }],
    purchaseOrders: [{ id: 'p1', poNo: 'PO-105', orderId: 'o1', buyerId: 'b1', totalQty: 5000 }],
    processSheets: [{
      style: 'STY-1',
      order_no: 'PO-105',
      uploadedAt: '2026-10-01',
      operations: [{ operation: 'Side Seam' }, { operation: 'Collar Attach' }, { operation: 'Side Seam' }],
    }],
  };

  it('offers every order with the values the form fills in', () => {
    // The PO is the order the QC works against; the legacy order row is offered
    // alongside it, so the PO is found by its own number rather than by position.
    const choice = orderChoices(masters).find((c) => c.orderNo === 'ORD-1');
    expect(choice).toMatchObject({
      orderId: 'o1', orderNo: 'ORD-1', buyer: 'H&M', style: 'STY-1', poNo: 'PO-105',
      line: 'Line-03', department: 'Sewing', orderQty: 5000,
    });
    expect(choice.value).not.toBe('ORD-1');
    expect(choice.operations).toEqual(['Side Seam', 'Collar Attach']);
  });

  it('uses unique style options and disambiguates a repeated Style No by Order No', () => {
    const choices = orderChoices({
      orders: [
        { id: 'one', order_no: 'ORD-1', style: 'STY-SAME' },
        { id: 'two', order_no: 'ORD-2', style: 'STY-SAME' },
      ],
    });
    expect(choices.map(({ value, label }) => ({ value, label }))).toEqual([
      { value: 'order:one:STY-SAME', label: 'STY-SAME — ORD-1' },
      { value: 'order:two:STY-SAME', label: 'STY-SAME — ORD-2' },
    ]);
  });

  it('offers a legacy order row that has no PO behind it', () => {
    const choices = orderChoices({ orders: [{ order_no: 'ORD-9', buyer: 'Zara', style: 'STY-9' }] });
    expect(choices[0]).toMatchObject({ orderNo: 'ORD-9', buyer: 'Zara', style: 'STY-9' });
    expect(choices[0].value).not.toBe('ORD-9');
    expect(choices[0].poNo).toBe('');
  });

  it('passes PO number, PO quantity, and order description fields through separately', () => {
    const [choice] = orderChoices({
      orders: [{
        order_no: 'ORD-10', po_no: 'PO-10', qty: 4500, model_no: 'MODEL-10',
        model_name: 'Classic Pants', work_type: 'Pants / Straight-leg trousers',
        product_type: 'Pants',
      }],
    });
    expect(choice).toMatchObject({
      orderNo: 'ORD-10',
      poNo: 'PO-10',
      orderQty: 4500,
      modelNo: 'MODEL-10',
      modelName: 'Classic Pants',
      workType: 'Pants / Straight-leg trousers',
      productType: 'Pants',
    });
  });

  it('lists only active QC-designated staff, with their Employee ID', () => {
    const staff = qcStaffChoices([
      { name: 'Rina', employeeId: 'EMP-004', designation: 'QC Inspector', status: 'active' },
      { name: 'Karim', employeeId: 'EMP-005', designation: 'Operator', status: 'active' },
      { name: 'Nasrin', employeeId: 'EMP-006', designation: 'QC', status: 'inactive' },
      { name: 'Salma', employeeId: 'EMP-007', designation: 'Quality Controller', status: 'active' },
    ]);
    expect(staff.map((s) => s.value)).toEqual(['Rina', 'Salma']);
    expect(staff[0].employeeId).toBe('EMP-004');
  });

  it('accepts the QC designations Manpower Management writes, and nothing else', () => {
    const staff = qcStaffChoices([
      { name: 'A', employeeId: 'EMP-001', designation: 'QC' },
      { name: 'B', employeeId: 'EMP-002', designation: 'QC Inspector' },
      { name: 'C', employeeId: 'EMP-003', designation: 'Sr. QC' },
      { name: 'D', employeeId: 'EMP-004', designation: 'Quality Inspector' },
      { name: 'E', employeeId: 'EMP-005', designation: 'Incharge' },
      { name: 'F', employeeId: 'EMP-006', designation: 'Supervisor' },
      { name: 'G', employeeId: 'EMP-007', designation: 'Operator' },
      // A legacy bare name carries no designation, so it is not offered.
      'H',
    ]);
    expect(staff.map((s) => s.value)).toEqual(['A', 'B', 'C', 'D']);
  });

  it('resolves the Employee ID behind a chosen inspector', () => {
    const staff = qcStaffChoices([{ name: 'Rina', employeeId: 'EMP-004', designation: 'QC', status: 'active' }]);
    expect(employeeIdForInspector(staff, 'rina')).toBe('EMP-004');
    expect(employeeIdForInspector(staff, 'Nobody')).toBe('');
  });

  it('stores several operations as one string and reads them back as a list', () => {
    expect(joinOperations(['Side Seam', 'Collar Attach'])).toBe('Side Seam, Collar Attach');
    expect(asOperationList([], 'Side Seam, Collar Attach')).toEqual(['Side Seam', 'Collar Attach']);
    expect(asOperationList(['Side Seam', 'side seam'])).toEqual(['Side Seam']);
  });

  it('writes the operations onto the inline record', () => {
    const rec = buildInspectionRecord('inline', {
      date: '2026-11-04', line: 'Line-03', inspector: 'Rina', poNo: 'PO-105',
      checkedQty: 100, defectQty: 5, operations: ['Side Seam', 'Collar Attach'],
    });
    expect(rec.operation).toBe('Side Seam, Collar Attach');
    expect(rec.operations).toEqual(['Side Seam', 'Collar Attach']);
  });

  it('keeps the Order No and the inspector Employee ID on the record', () => {
    const rec = buildInspectionRecord('inline', {
      date: '2026-11-04', orderNo: 'ORD-2026-001', poNo: 'ORD-2026-001', line: 'Line-03',
      inspector: 'Rina', operatorId: 'EMP-004', checkedQty: 100,
    });
    expect(rec.orderNo).toBe('ORD-2026-001');
    expect(rec.poNo).toBe('ORD-2026-001');
    expect(rec.operatorId).toBe('EMP-004');
  });

  it('loads the Operation Name list from the order\u2019s own process sheet', () => {
    const sheets = [{
      style: 'STY-1', order_no: 'ORD-1', uploadedAt: '2026-10-01',
      operations: [{ operation: 'Side Seam' }, { operation: 'Collar Attach' }, { operation: 'Side Seam' }],
    }];
    expect(operationsForOrder(sheets, { style: 'STY-1', orderNo: 'ORD-1' }))
      .toEqual(['Side Seam', 'Collar Attach']);
    expect(operationsForOrder(sheets, { style: 'STY-1', orderNo: 'ORD-2' })).toEqual([]);
    expect(operationsOfSheet({ operations: ['Hem', { name: 'Cuff' }] })).toEqual(['Hem', 'Cuff']);
  });
});
describe('the order book the Order Input screen actually writes', () => {
  // `order-model` rows carry `order_no`, `qty`, `color`, `size_range` — the
  // spellings the Order Input form saves. The resolver must read them, because
  // reading only the ERP's `orders` table left the dropdown empty.
  const orderModel = [
    { id: 1, order_no: 'ORD-2026-001', buyer: 'H&M', style: 'STY-1001', qty: 5000, color: 'Navy', size_range: 'S-XXL', floor: 'Floor-2' },
    { id: 2, order_no: 'ORD-2026-002', buyer: 'Zara', style: 'STY-1002', qty: 1500 },
  ];
  const sheets = [{
    id: 10, style: 'STY-1001', order_no: 'ORD-2026-001', uploadedAt: '2026-10-05',
    operations: [{ operation: 'Collar Attach', smv: 1.2 }, { operation: 'Side Seam', smv: 2.1 }],
  }];

  it('lists every order number from the order book', () => {
    const choices = orderChoices({ orders: orderModel, processSheets: sheets });
    expect(choices.map((c) => c.orderNo)).toEqual(['ORD-2026-001', 'ORD-2026-002']);
    expect(choices.map((c) => c.value)).toEqual(['order:1:STY-1001', 'order:2:STY-1002']);
  });

  it('carries the buyer, style, quantity, colour and size range of the order', () => {
    const choice = orderChoices({ orders: orderModel, processSheets: sheets })
      .find((c) => c.orderNo === 'ORD-2026-001');
    expect(choice).toMatchObject({
      buyer: 'H&M', style: 'STY-1001', poNo: '',
      orderQty: 5000, color: 'Navy', sizeRange: 'S-XXL', line: 'Floor-2',
    });
  });

  it('prefers the order\u2019s own line over its floor', () => {
    const choice = orderChoices({
      orders: [{ order_no: 'ORD-7', buyer: 'H&M', style: 'STY-7', floor: 'Floor-2', line_no: 'Line-05' }],
    })[0];
    expect(choice.line).toBe('Line-05');
  });

  it('attaches the operations from the style\u2019s process sheet', () => {
    const choice = orderChoices({ orders: orderModel, processSheets: sheets })
      .find((c) => c.orderNo === 'ORD-2026-001');
    expect(choice.operations).toEqual(['Collar Attach', 'Side Seam']);
  });

  it('leaves an order with no sheet with no operations rather than guessing', () => {
    const choice = orderChoices({ orders: orderModel, processSheets: sheets })
      .find((c) => c.orderNo === 'ORD-2026-002');
    expect(choice.operations).toEqual([]);
  });
});
