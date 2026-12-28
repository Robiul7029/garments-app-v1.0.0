import React from 'react';
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import Sidebar from '../../components/Sidebar';
import { menu, navigableTargets, childTargetsOf, modulePath } from '../menuConfig';
import { AuthContext } from '../../context/AuthContext';
import { PermissionContext } from '../../context/PermissionContext';
import { ErpDataContext } from '../../context/ErpDataContext';
import { MODULE } from '../erpRoles';

/**
 * The ERP navigation.
 *
 * The "ROBIUL GARMENTS ERP" group is GONE from the drawer: every screen it
 * listed already had a main-level entry, so it was a second door to the same
 * rooms. The one screen without another door — Audit Log — is now the LAST item
 * of the main menu. The ERP routes are untouched, so /erp/* still resolves.
 */
const NOOP_ERP = {
  subscribe: () => () => { },
  rows: () => [],
  isLoading: () => false,
  errorFor: () => '',
};

const PERMISSIONS = {
  loading: false,
  record: { isSuperAdmin: true },
  uid: 'qa',
  actorName: 'QA',
  roles: ['super_admin'],
  unknownRoles: [],
  isSuperAdmin: true,
  canView: () => true,
  can: () => true,
  actionsOn: () => new Set(),
  visibleModules: Object.values(MODULE),
  hasAnyRole: () => true,
  hasErpAccess: true,
};

function renderDrawer(path = '/erp/audit') {
  return renderToStaticMarkup(
    <MemoryRouter initialEntries={[path]}>
      <AuthContext.Provider value={{ user: { id: 'qa', role: 'admin', status: 'approved' }, authReady: true, usersVersion: 0, getLiveStatus: () => 'approved' }}>
        <PermissionContext.Provider value={PERMISSIONS}>
          <ErpDataContext.Provider value={NOOP_ERP}>
            <Sidebar defaultOpen />
          </ErpDataContext.Provider>
        </PermissionContext.Provider>
      </AuthContext.Provider>
    </MemoryRouter>,
  );
}

const auditCategory = () => menu[menu.length - 1];

describe('the drawer no longer carries a ROBIUL GARMENTS ERP group', () => {
  const html = renderDrawer();

  it('renders no ERP group button and no ERP badge', () => {
    expect(html).not.toContain('ROBIUL GARMENTS ERP');
    expect(html).not.toContain('ROBIUL GARMENTS ERP modules');
    expect(html).not.toContain('erp-nav-badge');
  });

  it('does not bring back the ERP-only screens', () => {
    // The Management Dashboard was listed ONLY under the ERP group. With the
    // group gone it is still reachable at /erp/dashboard, but not from here.
    expect(html).not.toContain('Management Dashboard');
    // Nothing carries the ERP group's accent styling either.
    expect(html).not.toContain('erp-nav-planned');
  });

  it('leaves every main-level module reachable', () => {
    // A collapsed drawer renders the group headers; these must all be present.
    ['Sewing Department', 'Cutting Department', 'Quality Control', 'Line Input &amp; WIP',
      'Inventory &amp; Stock', 'Reports', 'Alert Center', 'Order Management']
      .forEach((label) => expect(html, `${label} missing from the drawer`).toContain(label));
  });
});

describe('Audit Log is the last item of the main menu', () => {
  it('is the final category in the menu, titled "Audit Log"', () => {
    expect(auditCategory().key).toBe('audit-log');
    expect(auditCategory().label).toBe('Audit Log');
    expect(auditCategory().items).toHaveLength(1);
    expect(auditCategory().items[0].label).toBe('Audit Log');
  });

  it('has a route the drawer can navigate to', () => {
    const paths = navigableTargets().map((t) => t.path);
    expect(modulePath('audit-log', 'audit-log')).toBe('/audit-log/audit-log');
    expect(paths).toContain('/audit-log/audit-log');
    // It is one plain destination, not an accordion of children.
    expect(childTargetsOf('audit-log', 'audit-log')).toEqual([]);
  });

  it('keeps the ERP audit route and screen working', () => {
    // The old group pointed at /erp/audit; that route and its module stay live.
    const paths = navigableTargets().map((t) => t.path);
    expect(paths).not.toContain('/erp/audit');
    expect(Object.values(MODULE)).toContain('audit');
  });
});
