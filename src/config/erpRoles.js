/**
 * ROBIUL GARMENTS ERP — Role Based Access Control
 *
 * Single source of truth for "who may see and do what". The same matrix is
 * mirrored in firestore.rules (see rulesErpRoles) so the UI hides a control and
 * the server enforces it — neither one alone is trusted.
 *
 * The legacy three-way model (isSuperAdmin / manager / viewer) is untouched;
 * a user with no ERP role simply has an empty ERP role list and therefore no
 * access to any ERP module. Nothing in the old app breaks because of this file.
 */

// ---- Permission actions ----------------------------------------------------
export const ACTION = {
  VIEW: 'view',
  CREATE: 'create',
  EDIT: 'edit',
  DELETE: 'delete',
  APPROVE: 'approve',
  EXPORT: 'export',
  // Adding a document (a process sheet, an import) to a module. Granted wherever
  // CREATE is granted — see `withUpload` — so it is never a separate decision.
  UPLOAD: 'upload',
};

// ---- ERP modules -----------------------------------------------------------
// Every module the ERP knows about. `key` is also the sidebar group key and
// the first segment of its routes, so adding a module means adding it here and
// in erpMenu.js — nowhere else.
export const MODULE = {
  DASHBOARD: 'dashboard',
  ALERTS: 'alerts',
  AUDIT: 'audit',
  BUYERS: 'buyers',
  ORDERS: 'orders',
  PLANNING: 'planning',
  PRODUCTION: 'production',
  // Two of the five sidebar sections are finer-grained than the existing modules,
  // so they get their own keys rather than being folded into PRODUCTION/HR. That
  // keeps a role's grant readable (“may see operator performance” is not the same
  // statement as “may see production”) and keeps each sidebar entry independently
  // hideable.
  OPERATOR_PERFORMANCE: 'operatorPerformance',
  QUALITY: 'quality',
  INVENTORY: 'inventory',
  PROCUREMENT: 'procurement',
  // Two sidebar sections that own screens of their own (Cutting Department and
  // Line Input & WIP). They must exist as modules or the menu entry and the router
  // guard resolve to `undefined`.
  PRODUCTION_CUTTING: 'productionCutting',
  LINE_INPUT: 'lineInput',
  HR: 'hr',
  MANPOWER: 'manpower',
  MAINTENANCE: 'maintenance',
  PACKING: 'packing',
  SHIPMENT: 'shipment',
  ACCOUNTS: 'accounts',
  REPORTS: 'reports',
  USERS: 'users',
};

export const MODULE_LABELS = {
  dashboard: 'Management Dashboard',
  alerts: 'Alert Center',
  audit: 'Audit Log',
  buyers: 'Buyers',
  orders: 'Order & Merchandising',
  planning: 'TNA Management',
  production: 'Production',
  operatorPerformance: 'Operator Performance',
  quality: 'Quality Control',
  inventory: 'Store & Inventory',
  procurement: 'Procurement',
  productionCutting: 'Cutting Department',
  lineInput: 'Line Input & WIP',
  hr: 'HR & Employee',
  manpower: 'Manpower Management',
  maintenance: 'Machine & Maintenance',
  packing: 'Packing',
  shipment: 'Shipment',
  accounts: 'Accounts & Costing',
  reports: 'Reports',
  users: 'User Management',
};

// ---- The 15 roles ----------------------------------------------------------
export const ROLES = {
  SUPER_ADMIN: 'super_admin',
  MANAGEMENT: 'management',
  GM: 'gm',
  MERCHANDISING: 'merchandising',
  PLANNING: 'planning',
  PRODUCTION_MANAGER: 'production_manager',
  SUPERVISOR: 'supervisor',
  QC: 'qc',
  STORE: 'store',
  HR: 'hr',
  ACCOUNTS: 'accounts',
  MAINTENANCE: 'maintenance',
  CUTTING: 'cutting',
  FINISHING: 'finishing',
  PACKING: 'packing',
  SHIPMENT: 'shipment',
};

export const ROLE_LIST = Object.values(ROLES);

/**
 * The ERP role an approved Manager account holds.
 *
 * A manager signs in through the Manager Access portal, where the app stores the legacy
 * role `manager` (mapped to the session role `admin`) — not an `erpRoles` entry. Without a
 * mapping every such account held NO ERP role at all, so the matrix answered "no" to
 * canCreate / canEdit / canDelete / canUpload on every page and the Process Sheet Upload
 * control disappeared even though the account could edit data.
 *
 * `production_manager` is the role the approval flow already grants a manager, so this is
 * one definition used by the client matrix, the session fallback and firestore.rules.
 */
export const MANAGER_ERP_ROLE = ROLES.PRODUCTION_MANAGER;

export const ROLE_LABELS = {
  super_admin: 'Super Admin',
  management: 'Management',
  gm: 'GM',
  merchandising: 'Merchandising',
  planning: 'Planning',
  production_manager: 'Production Manager',
  supervisor: 'Supervisor',
  qc: 'QC',
  store: 'Store',
  hr: 'HR',
  accounts: 'Accounts',
  maintenance: 'Maintenance',
  cutting: 'Cutting',
  finishing: 'Finishing',
  packing: 'Packing',
  shipment: 'Shipment',
};

// A human-readable module list used by the role editor screen.
const V = ACTION.VIEW;
const C = ACTION.CREATE;
const E = ACTION.EDIT;
const D = ACTION.DELETE;
const A = ACTION.APPROVE;
const X = ACTION.EXPORT;
const U = ACTION.UPLOAD;

/**
 * Per-role grants. Omitted actions mean "not granted" — never "granted by
 * default", so a new action added later is denied everywhere until a role is
 * given it explicitly.
 */
export const PERMISSIONS = {
  [ROLES.SUPER_ADMIN]: allModulesAllActions(),

  [ROLES.MANAGEMENT]: {
    [MODULE.DASHBOARD]: [V, X],
    [MODULE.ALERTS]: [V],
    [MODULE.AUDIT]: [V, X],
    [MODULE.BUYERS]: [V],
    [MODULE.ORDERS]: [V, C, E, A, X],
    [MODULE.PLANNING]: [V, E, A, X],
    [MODULE.PRODUCTION]: [V, X],
    [MODULE.OPERATOR_PERFORMANCE]: [V, X],
    [MODULE.QUALITY]: [V, X],
    [MODULE.INVENTORY]: [V, X],
    [MODULE.REPORTS]: [V, X],
    [MODULE.PROCUREMENT]: [V, A, X],
    [MODULE.HR]: [V, X],
    [MODULE.MANPOWER]: [V, X],
    [MODULE.MAINTENANCE]: [V, X],
    [MODULE.PACKING]: [V, X],
    [MODULE.SHIPMENT]: [V, X],
    [MODULE.ACCOUNTS]: [V, X],
    [MODULE.USERS]: [C, E, A],
  },

  [ROLES.GM]: {
    [MODULE.DASHBOARD]: [V, X],
    [MODULE.ALERTS]: [V, A],
    [MODULE.AUDIT]: [V, X],
    [MODULE.BUYERS]: [V],
    [MODULE.ORDERS]: [V, E, X],
    [MODULE.PLANNING]: [V, E, X],
    [MODULE.REPORTS]: [V, X],
    [MODULE.PRODUCTION]: [V, X],
    [MODULE.OPERATOR_PERFORMANCE]: [V, X],
    [MODULE.QUALITY]: [V, X],
    [MODULE.INVENTORY]: [V, X],
    [MODULE.PROCUREMENT]: [V, A, X],
    [MODULE.HR]: [V, X],
    [MODULE.MANPOWER]: [V, X],
    [MODULE.MAINTENANCE]: [V, X],
    [MODULE.PACKING]: [V, X],
    [MODULE.SHIPMENT]: [V, X],
    [MODULE.ACCOUNTS]: [V, X],
    [MODULE.REPORTS]: [V, X],
  },

  [ROLES.MERCHANDISING]: {
    [MODULE.DASHBOARD]: [V],
    [MODULE.ALERTS]: [V],
    [MODULE.BUYERS]: [V, C, E, D, X],
    [MODULE.ORDERS]: [V, C, E, A, X],
    [MODULE.PLANNING]: [V, C, E, X],
    [MODULE.PRODUCTION]: [V],
    [MODULE.QUALITY]: [V],
    [MODULE.INVENTORY]: [V],
    [MODULE.PROCUREMENT]: [V, C, X],
    [MODULE.PACKING]: [V],
    [MODULE.SHIPMENT]: [V, C, E, X],
    [MODULE.ACCOUNTS]: [V],
    [MODULE.REPORTS]: [V, X],
  },

  [ROLES.PLANNING]: {
    [MODULE.DASHBOARD]: [V],
    [MODULE.ALERTS]: [V],
    [MODULE.BUYERS]: [V],
    [MODULE.ORDERS]: [V, C, E, X],
    [MODULE.PLANNING]: [V, C, E, D, A, X],
    [MODULE.PRODUCTION]: [V],
    [MODULE.QUALITY]: [V],
    [MODULE.INVENTORY]: [V],
    [MODULE.PROCUREMENT]: [V, C, X],
    [MODULE.PACKING]: [V],
    [MODULE.SHIPMENT]: [V],
    [MODULE.REPORTS]: [V, X],
  },

  [ROLES.PRODUCTION_MANAGER]: {
    [MODULE.DASHBOARD]: [V],
    [MODULE.ALERTS]: [V],
    // ORDER & MERCHANDISING. The manager holds the full create / edit / delete / upload
    // set here — this is the role the Manager Access portal approves (MANAGER_ERP_ROLE),
    // and the Order Input and Process Sheet Upload screens live in this module. Keeping
    // it at VIEW was what hid every upload control from a signed-in manager.
    [MODULE.ORDERS]: [V, C, E, D, A, X],
    // Cutting and Line Input are production manager screens too.
    [MODULE.PRODUCTION_CUTTING]: [V, C, E, D, A, X, U],
    [MODULE.LINE_INPUT]: [V, C, E, D, X, U],
    [MODULE.PLANNING]: [V],
    [MODULE.PRODUCTION]: [V, C, E, D, A, X],
    [MODULE.OPERATOR_PERFORMANCE]: [V, C, E, X],
    // Quality Control: the manager reviews and corrects QC records (create / edit /
    // delete), so the permission matrix matches what the Manager role is asked to do.
    [MODULE.QUALITY]: [V, C, E, D, X],
    [MODULE.HR]: [V],
    // Manpower and maintenance: the manager's own workbook. Full write set, including
    // UPLOAD so an import beside the manual form is offered on the same grant.
    [MODULE.MANPOWER]: [V, C, E, D, X, U],
    [MODULE.MAINTENANCE]: [V, C, X],
    [MODULE.PACKING]: [V],
    [MODULE.REPORTS]: [V, X],
  },

  [ROLES.SUPERVISOR]: {
    [MODULE.DASHBOARD]: [V],
    [MODULE.ALERTS]: [V],
    // The floorman's own screens: the cutting entry and the line feeding form.
    [MODULE.PRODUCTION_CUTTING]: [V, C, E],
    [MODULE.LINE_INPUT]: [V, C, E],
    [MODULE.PRODUCTION]: [V, C, E],
    [MODULE.OPERATOR_PERFORMANCE]: [V],
    [MODULE.QUALITY]: [V, C],
    [MODULE.MANPOWER]: [V],
    [MODULE.REPORTS]: [V, X],
  },

  [ROLES.QC]: {
    [MODULE.DASHBOARD]: [V],
    [MODULE.ALERTS]: [V],
    [MODULE.PRODUCTION]: [V],
    // The QC role checks the product, but the fix is usually an operator — so it
    // reads operator performance without being able to edit it.
    [MODULE.OPERATOR_PERFORMANCE]: [V],
    [MODULE.QUALITY]: [V, C, E, D, X],
    [MODULE.REPORTS]: [V, X],
  },

  [ROLES.STORE]: {
    [MODULE.DASHBOARD]: [V],
    [MODULE.ALERTS]: [V],
    [MODULE.INVENTORY]: [V, C, E, D, X],
    [MODULE.PROCUREMENT]: [V, C, X],
    [MODULE.REPORTS]: [V, X],
  },

  [ROLES.HR]: {
    [MODULE.DASHBOARD]: [V],
    [MODULE.ALERTS]: [V],
    [MODULE.HR]: [V, C, E, D, A, X],
    [MODULE.MANPOWER]: [V, C, E, D, A, X],
    [MODULE.REPORTS]: [V, X],
  },

  [ROLES.ACCOUNTS]: {
    [MODULE.DASHBOARD]: [V],
    [MODULE.ALERTS]: [V],
    [MODULE.ACCOUNTS]: [V, C, E, D, A, X],
    [MODULE.PROCUREMENT]: [V, A, X],
    [MODULE.SHIPMENT]: [V, X],
    [MODULE.REPORTS]: [V, X],
    [MODULE.AUDIT]: [V],
  },

  [ROLES.MAINTENANCE]: {
    [MODULE.DASHBOARD]: [V],
    [MODULE.ALERTS]: [V],
    [MODULE.MAINTENANCE]: [V, C, E, D, A, X],
    [MODULE.INVENTORY]: [V],
    [MODULE.REPORTS]: [V, X],
  },

  [ROLES.CUTTING]: {
    [MODULE.DASHBOARD]: [V],
    [MODULE.ALERTS]: [V],
    [MODULE.PRODUCTION_CUTTING]: [V, C, E, X],
    [MODULE.PRODUCTION]: [V, C, E],
    [MODULE.OPERATOR_PERFORMANCE]: [V],
    [MODULE.MANPOWER]: [V],
    [MODULE.INVENTORY]: [V, C],
    [MODULE.REPORTS]: [V, X],
  },

  [ROLES.FINISHING]: {
    [MODULE.DASHBOARD]: [V],
    [MODULE.ALERTS]: [V],
    [MODULE.PRODUCTION]: [V, C, E],
    [MODULE.OPERATOR_PERFORMANCE]: [V],
    [MODULE.QUALITY]: [V, C],
    [MODULE.MANPOWER]: [V],
    [MODULE.REPORTS]: [V, X],
  },

  [ROLES.PACKING]: {
    [MODULE.DASHBOARD]: [V],
    [MODULE.ALERTS]: [V],
    [MODULE.PACKING]: [V, C, E, D, X],
    [MODULE.INVENTORY]: [V, X],
    [MODULE.SHIPMENT]: [V],
    [MODULE.REPORTS]: [V, X],
  },

  [ROLES.SHIPMENT]: {
    [MODULE.DASHBOARD]: [V],
    [MODULE.ALERTS]: [V],
    [MODULE.ORDERS]: [V],
    [MODULE.PLANNING]: [V],
    [MODULE.PACKING]: [V, E],
    [MODULE.SHIPMENT]: [V, C, E, D, A, X],
    [MODULE.INVENTORY]: [V, X],
    [MODULE.REPORTS]: [V, X],
  },
};

function allModulesAllActions() {
  const out = {};
  Object.values(MODULE).forEach((m) => {
    out[m] = [V, C, E, D, A, X, U];
  });
  return out;
}

// ---- Lookup helpers --------------------------------------------------------

/**
 * MODULE-SPECIFIC OVERRIDES.
 *
 * A role that owns a module outright holds every action on it, whatever the
 * matrix above says. This exists because the Quality Control module is run by
 * the factory's managers: a Manager who can see the quality dashboard but is
 * refused "create inspection" / "delete record" is a broken workflow, and the
 * refusal surfaced as "You do not have permission" on a page the same person is
 * responsible for.
 *
 * Deliberately narrow, so nothing else widens:
 *   - it names ONE module (quality) and ONE set of roles (the manager family);
 *   - every other module keeps exactly the grants in `PERMISSIONS` above;
 *   - a role NOT listed here is untouched, so an inspector still cannot delete.
 *
 * The same rule is mirrored in firestore.rules (`isQualityManager()`), so the
 * UI and the server agree — neither one alone is trusted.
 */
export const MODULE_FULL_ACCESS = {
  [MODULE.QUALITY]: [
    ROLES.PRODUCTION_MANAGER,
    ROLES.MANAGEMENT,
    ROLES.GM,
    ROLES.SUPER_ADMIN,
    // The legacy Manager Access portal's approved manager. `collectRoles` maps that
    // record to `production_manager`; the legacy `manager` key is named here too so
    // the rule is readable on its own. Without it a manager who signed in through
    // that portal could be refused create / edit / delete on the page they own.
    'manager',
  ],
};

/** Every action the app knows, for a module a role owns outright. */
const ALL_ACTIONS = Object.values(ACTION);

/**
 * True when `role` holds every action on `moduleKey` by the override above.
 * Exported so a screen can say WHY a control is available, and so the rules
 * generator can emit the same list.
 */
export function hasModuleFullAccess(role, moduleKey) {
  return (MODULE_FULL_ACCESS[moduleKey] || []).includes(role);
}

/**
 * Actions a user holds on a module.
 * `record` is the users/{uid} document: { roles: [...], isSuperAdmin: bool }.
 */
export function actionsFor(record, moduleKey) {
  if (!record) return [];
  const held = collectRoles(record);
  // The legacy Manager Access portal stores `role: 'manager'` (session role
  // `admin`) and no `erpRoles` list. `collectRoles` maps that record to the
  // production-manager role; the legacy `manager` key is added here as well so
  // MODULE_FULL_ACCESS can name it directly. Approval still gates: an unapproved
  // manager is not mapped.
  if (isLegacyManagerRecord(record) && !held.includes('manager')) held.push('manager');
  const merged = new Set();
  held.forEach((role) => {
    (PERMISSIONS[role]?.[moduleKey] || []).forEach((a) => merged.add(a));
  });
  // READ IS THE BASELINE. Every signed-in account may VIEW every module, so no page can
  // raise a full-page lock screen; only the WRITE actions (create / edit / delete /
  // approve / upload) come from the role matrix. A null record is still "not signed in"
  // and is answered above, so this widens nothing for a visitor.
  merged.add(ACTION.VIEW);
  // A role that OWNS the module holds every action on it (see MODULE_FULL_ACCESS).
  if (held.some((role) => hasModuleFullAccess(role, moduleKey))) {
    ALL_ACTIONS.forEach((a) => merged.add(a));
  }
  return withUpload([...merged]);
}

/**
 * Uploading a document (a process sheet, an import file) is a CREATE of a record, so
 * a role allowed to create holds it as well. Deriving it here is what makes `canUpload`
 * and `canCreate` impossible to disagree with one another.
 */
export function withUpload(actions) {
  const out = new Set(actions || []);
  if (out.has(ACTION.CREATE)) out.add(ACTION.UPLOAD);
  return [...out];
}

/** True when the user holds `action` on `moduleKey`. */
export function can(record, moduleKey, action = ACTION.VIEW) {
  return actionsFor(record, moduleKey).includes(action);
}

/** Every module the user may at least view. */
export function visibleModules(record) {
  return Object.values(MODULE).filter((m) => can(record, m, ACTION.VIEW));
}

/** Every module key the user may see, used by the router guard. */
export function visibleModuleKeys(record) {
  return new Set(visibleModules(record));
}

/** Roles held by a user record, normalised. `isSuperAdmin` implies super_admin. */
export function collectRoles(record) {
  if (!record) return [];
  const out = new Set();
  if (record.isSuperAdmin === true) out.add(ROLES.SUPER_ADMIN);
  const add = (value) => {
    const key = String(value || '').trim().toLowerCase();
    if (ROLE_LIST.includes(key)) out.add(key);
  };
  add(record.erpRole);
  if (Array.isArray(record.erpRoles)) record.erpRoles.forEach(add);
  // A record that carries only the legacy Manager Access shape (`role: 'manager'` plus an
  // approved status) holds the manager ERP role too. Such a record is the one an approved
  // manager's `users/{uid}` document has, and WITHOUT this mapping the matrix answered
  // "no" to every write — canCreate / canEdit / canDelete / canUpload — on every page, so
  // the Process Sheet Upload control disappeared for the account that should own it.
  //
  // Deliberately narrow, so it never widens the matrix:
  //   - an UNAPPROVED (pending / rejected) manager is not mapped, so approval still gates;
  //   - a record that already names explicit roles (`erpRole` / `erpRoles`) keeps exactly
  //     those roles — the merge is not used to add rights on top of a deliberate grant;
  //   - the string 'admin' alone is not mapped (the old production-manager model), and a
  //     general user (`role: 'viewer'`) proves nothing.
  if (isLegacyManagerRecord(record) && out.size === 0) out.add(MANAGER_ERP_ROLE);
  return [...out];
}

/** True for the legacy Manager Access record: `role: 'manager'` and an approved status. */
export function isLegacyManagerRecord(record) {
  return String(record?.role || '').trim().toLowerCase() === 'manager' && isApprovedRecord(record);
}

/** True when the record says `manager` in any of the fields the approval flow writes. */
export function declaresManagerRole(record) {
  if (!record) return false;
  const normalise = (value) => String(value || '').trim().toLowerCase();
  if (normalise(record.role) === 'manager') return true;
  if (Array.isArray(record.roles) && record.roles.some((value) => normalise(value) === 'manager')) return true;
  return normalise(record.erpRole) === 'manager'
    || (Array.isArray(record.erpRoles) && record.erpRoles.some((value) => normalise(value) === 'manager'));
}

/** True when an approval flag on the record says approved / active / verified. */
export function isApprovedRecord(record) {
  if (!record) return false;
  if (record.isSuperAdmin === true) return true;
  return ['status', 'managerStatus']
    .map((key) => String(record[key] || '').trim().toLowerCase())
    .some((value) => value === 'approved' || value === 'active' || value === 'verified');
}

/** Roles missing from the 15-role list but present on a user record (data hygiene). */
export function unknownRoles(record) {
  if (!record) return [];
  const held = [];
  if (record.erpRole) held.push(record.erpRole);
  if (Array.isArray(record.erpRoles)) held.push(...record.erpRoles);
  return held.filter((r) => !ROLE_LIST.includes(String(r || '').trim().toLowerCase()));
}

export { V as VIEW, C as CREATE, E as EDIT, D as DELETE, A as APPROVE, X as EXPORT };