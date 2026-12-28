/* Global page title / header registration.
 *
 * The application header is rendered once by the shell, OUTSIDE the routed view, so a page
 * cannot pass it a prop. Instead the active route's name is announced on `window`
 * (`app:page-title`) and the header listens for it.
 *
 * The name is derived from the ROUTE, not from each screen calling a hook on mount:
 *   - it is right on the first paint (no frame showing the previous page's name);
 *   - it is right for every one of the ~90 menu routes without touching a single page;
 *   - a screen that wants a different wording can override it with `usePageTitle`.
 */
const PAGE_TITLE_EVENT = 'app:page-title';

export function announcePageTitle(title) {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(PAGE_TITLE_EVENT, { detail: title || '' }));
}

export function onPageTitle(handler) {
  if (typeof window === 'undefined') return () => {};
  const listener = (event) => handler(typeof event.detail === 'string' ? event.detail : '');
  window.addEventListener(PAGE_TITLE_EVENT, listener);
  return () => window.removeEventListener(PAGE_TITLE_EVENT, listener);
}

/** Route paths that are not menu entries but still deserve a readable name. */
const EXTRA_TITLES = {
  '/': 'Dashboard',
  '/login': 'Sign In',
  '/signup': 'Create Account',
  '/salary': 'Salary Register',
  '/payroll': 'Payroll Worksheet',
  '/attendance': 'Smart Attendance',
  '/attendance-sheet': 'Smart Attendance',
  '/attendance/export': 'Monthly Attendance Export',
  '/settings': 'Settings',
  '/privacy': 'Settings',
  '/settings/security': 'Security Settings',
  '/history': 'History',
};

/**
 * The title for a pathname.
 *
 * Longest match wins, so `/attendance/attendance-leave` resolves to Leave and never to the
 * plain `/attendance` section name. The menu is the source of truth: a category with a
 * single visible entry is titled by that entry (an exact key match wins first), because the
 * sidebar shows it as one direct link.
 */
export function titleForPath(pathname, menu, categoryHasSingleItem) {
  const path = String(pathname || '/');
  if (EXTRA_TITLES[path]) return EXTRA_TITLES[path];

  // Route entries, deepest path first.
  const targets = [];
  (Array.isArray(menu) ? menu : []).forEach((cat) => {
    if (!cat?.key || !Array.isArray(cat.items)) return;
    cat.items.forEach((item) => {
      if (!item?.key) return;
      targets.push({ path: `/${cat.key}/${item.key}`, label: item.label, item, cat });
      (Array.isArray(item.children) ? item.children : []).forEach((child) => {
        if (child?.key) targets.push({ path: `/${cat.key}/${item.key}/${child.key}`, label: child.label, item: child, cat });
      });
    });
    // The section itself (`/attendance`) is titled by its one visible entry.
    if (typeof categoryHasSingleItem === 'function') {
      const single = categoryHasSingleItem(cat);
      if (single) targets.push({ path: `/${cat.key}`, label: single.label, item: single, cat });
    }
  });

  const hit = targets
    .filter((t) => path === t.path || path.startsWith(`${t.path}/`))
    .sort((a, b) => b.path.length - a.path.length)[0];

  if (hit) {
    // A single-item category names the SCREEN, not the section: the drawer already shows the
    // section name, and the header should say what page you are on.
    if (categoryHasSingleItem && categoryHasSingleItem(hit.cat)) return hit.label;
    return hit.label || hit.cat.label;
  }

  // `/attendance/<tab>` style paths: fall back to the section title.
  const section = (Array.isArray(menu) ? menu : []).find((cat) => cat?.key && path.startsWith(`/${cat.key}`));
  return section ? section.label : '';
}
