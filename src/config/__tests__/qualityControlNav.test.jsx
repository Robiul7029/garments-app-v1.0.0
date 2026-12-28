import React from 'react';
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { menu, navigableTargets, childTargetsOf, modulePath } from '../menuConfig';
import Sidebar from '../../components/Sidebar';
import { AuthContext } from '../../context/AuthContext';

const qualityCategory = () => menu.find((category) => category.key === 'quality-control');

function renderDrawer(path = '/quality-control/qc-check') {
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={[path]}>
      <AuthContext.Provider value={{ user: { id: 'qa', role: 'admin' }, authReady: true }}>
        <Sidebar defaultOpen />
      </AuthContext.Provider>
    </MemoryRouter>,
  );
}

describe('Quality Control sidebar navigation', () => {
  it('exposes one direct menu item and keeps both unified routes available', () => {
    const visibleItems = qualityCategory().items.filter((item) => !item.sidebarHidden);
    const paths = navigableTargets().map((target) => target.path);
    expect(visibleItems).toHaveLength(1);
    expect(visibleItems[0]).toMatchObject({ key: 'qc-check', label: 'QC Check' });
    expect(modulePath('quality-control', 'qc-check')).toBe('/quality-control/qc-check');
    expect(paths).toContain('/quality-control/qc-check');
    expect(paths).toContain('/quality-control/defect-tracking');
    expect(childTargetsOf('quality-control', 'qc-check')).toEqual([]);
  });

  it('renders Quality Control as a direct active link without a submenu', () => {
    const html = renderDrawer('/quality-control/defect-tracking');
    const drawer = html.slice(html.indexOf('<aside'), html.indexOf('</aside>'));
    expect(html).toContain('Quality Control');
    expect(html).toContain('aria-current="page"');
    expect(drawer).not.toContain('sidebar-subitems');
    expect(drawer).not.toContain('Defect Tracking');
  });
});
