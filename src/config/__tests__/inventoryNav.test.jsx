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
 * Inventory & Stock in the MAIN sidebar (menuConfig.js).
 *
 * It used to be reachable only from the "ROBIUL GARMENTS ERP" group. The main
 * menu now owns the entry — directly below Line Input & WIP — and opens the same
 * inventory screen, so the ERP group no longer repeats it.
 */
const inventoryCategory = () => menu.find((c) => c.key === 'inventory');
const inventoryItem = () => inventoryCategory().items[0];

describe('Inventory & Stock in the main sidebar menu', () => {
  it('sits at the top level, directly below Line Input & WIP', () => {
    const keys = menu.map((c) => c.key);
    const at = keys.indexOf('inventory');
    expect(at).toBeGreaterThan(-1);
    expect(keys[at - 1]).toBe('line-input');
  });

  it('is a single item with a clean English label', () => {
    expect(inventoryCategory().label).toBe('Inventory & Stock');
    expect(inventoryCategory().items).toHaveLength(1);
    expect(inventoryItem().label).toBe('Inventory & Stock');
    expect(inventoryItem().variant).toBe('inventory-stock');
  });

  it('has a route the drawer can navigate to', () => {
    const paths = navigableTargets().map((t) => t.path);
    expect(paths).toContain('/inventory/inventory-stock');
  });

  it('renders in the drawer', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter initialEntries={['/inventory/inventory-stock']}>
        <AuthContext.Provider value={{ user: { id: 'qa', role: 'admin' }, authReady: true }}>
          <Sidebar defaultOpen />
        </AuthContext.Provider>
      </MemoryRouter>,
    );
    expect(html).toContain('Inventory &amp; Stock');
  });

  it('is not repeated under the ROBIUL GARMENTS ERP group', () => {
    const erpInventory = LIVE_ERP_MODULES.find((m) => m.key === MODULE.INVENTORY);
    expect(erpInventory.hideInSidebar).toBe(true);
  });
});
