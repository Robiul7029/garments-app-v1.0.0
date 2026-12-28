import React from 'react';
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

const mocks = vi.hoisted(() => ({
  getData: vi.fn(() => []),
  addEntry: vi.fn(),
  updateEntry: vi.fn(),
  deleteEntry: vi.fn(),
}));

vi.mock('../../context/DataContext', () => ({
  useData: () => ({
    getData: mocks.getData,
    addEntry: mocks.addEntry,
    updateEntry: mocks.updateEntry,
    deleteEntry: mocks.deleteEntry,
  }),
}));

vi.mock('../../context/RoleContext', () => ({
  useRole: () => ({ isAdmin: true }),
}));

vi.mock('../../context/ErpDataContext', () => ({
  useErpData: () => ({ rows: () => [], save: vi.fn(), remove: vi.fn() }),
}));
vi.mock('../../context/PermissionContext', () => ({
  usePermissions: () => ({ can: () => true }),
}));
vi.mock('../../context/AuthContext', () => ({
  useAuth: () => ({ user: null }),
}));

import DataModule from '../DataModule';

const FINISHING_CATEGORY = { key: 'finishing', label: 'Finishing Department', icon: '🧷' };
const QUALITY_CHECK_ITEM = { key: 'quality-check', label: 'Quality Check', icon: '🔎' };

describe('Finishing Department → Quality Check', () => {
  it('renders without the duplicate heading block and keeps only the actions and the list', () => {
    const html = renderToStaticMarkup(
      <DataModule category={FINISHING_CATEGORY} item={QUALITY_CHECK_ITEM} parentItem={null} />,
    );
    // The marked heading block (breadcrumb + duplicate <h2>) is gone.
    expect(html).not.toContain('Finishing Department');
    expect(html).not.toContain('<h2');
    // The working actions stay.
    expect(html).toContain('+ Add Entry');
    expect(html).toContain('Download Report');
    // The old generic entry form is gone until the dialog opens.
    expect(html).not.toContain('entry-form');
    expect(html).not.toContain('Select Process');
  });

  it('hosts the Quality Control QC Product Check form as the entry dialog', () => {
    const source = readFileSync(new URL('../DataModule.jsx', import.meta.url), 'utf8');
    // The quality-check route is its own branch, ahead of the generic table fallback.
    expect(source).toMatch(/item\.key === 'quality-check'\) return <FinishingQualityCheck item=\{item\} \/>/);
    // The form is the SAME HourlyTimesheet dialog Quality Control opens.
    expect(source).toMatch(/<HourlyTimesheet\s+hostedAsDialog/);
    // It reads and writes the shared `quality-control` rows.
    expect(source).toMatch(/getData\(QC_COLLECTION\)/);
    expect(source).toMatch(/deleteEntry\(QC_COLLECTION, row\.id\)/);
  });
});
