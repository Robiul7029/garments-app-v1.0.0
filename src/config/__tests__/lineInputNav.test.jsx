import React from 'react';
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { menu, navigableTargets } from '../menuConfig';
import Sidebar from '../../components/Sidebar';
import { AuthContext } from '../../context/AuthContext';
import { LIVE_ERP_MODULES } from '../erpMenu';
import { MODULE } from '../erpRoles';

/**
 * Line Input & WIP in the MAIN sidebar (menuConfig.js).
 *
 * It used to be reachable only from the "ROBIUL GARMENTS ERP" group. The main
 * menu now owns the entry — directly below Leave — and opens the same tabbed
 * screen, so the ERP group no longer repeats it.
 */
const lineInputCategory = () => menu.find((c) => c.key === 'line-input');
const lineInputItem = () => lineInputCategory().items[0];

function renderDrawer() {
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={['/line-input/line-input-wip']}>
      <AuthContext.Provider value={{ user: { id: 'qa', role: 'admin' }, authReady: true }}>
        <Sidebar defaultOpen />
      </AuthContext.Provider>
    </MemoryRouter>,
  );
}

describe('Line Input & WIP in the main sidebar menu', () => {
  it('sits at the top level, directly below Leave', () => {
    const keys = menu.map((c) => c.key);
    const at = keys.indexOf('line-input');
    expect(at).toBeGreaterThan(-1);
    expect(keys[at - 1]).toBe('leave');
  });

  it('is a single item with a clean English label', () => {
    expect(lineInputCategory().label).toBe('Line Input & WIP');
    expect(lineInputCategory().items).toHaveLength(1);
    expect(lineInputItem().label).toBe('Line Input & WIP');
    expect(lineInputItem().variant).toBe('line-input-wip-tabs');
  });

  it('has a route the drawer can navigate to', () => {
    const paths = navigableTargets().map((t) => t.path);
    expect(paths).toContain('/line-input/line-input-wip');
  });

  it('renders in the drawer', () => {
    const html = renderDrawer();
    expect(html).toContain('Line Input &amp; WIP');
  });

  it('is not repeated under the ROBIUL GARMENTS ERP group', () => {
    const erpOperator = LIVE_ERP_MODULES.find((m) => m.key === MODULE.LINE_INPUT);
    expect(erpOperator.hideInSidebar).toBe(true);
  });
});
