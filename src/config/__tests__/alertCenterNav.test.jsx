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
 * Alert Center in the MAIN sidebar (menuConfig.js).
 *
 * It used to be reachable only from the "ROBIUL GARMENTS ERP" group. The main
 * menu now owns the entry — directly below Reports — and opens the same alert
 * screen, so the ERP group no longer repeats it.
 */
const alertsCategory = () => menu.find((c) => c.key === 'alerts');
const alertsItem = () => alertsCategory().items[0];

describe('Alert Center in the main sidebar menu', () => {
  it('sits at the top level, directly below Reports', () => {
    const keys = menu.map((c) => c.key);
    const at = keys.indexOf('alerts');
    expect(at).toBeGreaterThan(-1);
    expect(keys[at - 1]).toBe('reports');
  });

  it('is a single item with a clean English label', () => {
    expect(alertsCategory().label).toBe('Alert Center');
    expect(alertsCategory().items).toHaveLength(1);
    expect(alertsItem().label).toBe('Alert Center');
    expect(alertsItem().variant).toBe('alert-center');
  });

  it('has a route the drawer can navigate to', () => {
    const paths = navigableTargets().map((t) => t.path);
    expect(paths).toContain('/alerts/alert-center');
  });

  it('renders in the drawer', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/alerts/alert-center']}>
        <AuthContext.Provider value={{ user: { id: 'qa', role: 'admin' }, authReady: true }}>
          <Sidebar defaultOpen />
        </AuthContext.Provider>
      </MemoryRouter>,
    );
    expect(html).toContain('Alert Center');
  });

  it('is not repeated under the ROBIUL GARMENTS ERP group', () => {
    const erpAlerts = LIVE_ERP_MODULES.find((m) => m.key === MODULE.ALERTS);
    expect(erpAlerts.hideInSidebar).toBe(true);
  });
});
