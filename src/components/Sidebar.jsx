import React, { useEffect, useRef, useState } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { menu, payrollConfig, salaryConfig, modulePath, childTargetsOf } from '../config/menuConfig';
import ErpNavGroup from './erp/ErpNavGroup';
import { useAuth } from '../context/AuthContext';
import { useAdminAccess } from '../context/AdminAccessContext';
import { onPageTitle, titleForPath } from '../utils/pageTitle';

// The ☰ button opens a DROPDOWN MENU anchored directly under itself — not a drawer
// stretched down the full height of the page. Inside it every department is listed;
// tapping one expands its own sub-items and collapses any other department that was
// open (classic accordion — only one open at a time). Tapping a sub-item navigates
// there and closes the menu, so the page shows full-screen.
//
// The menu closes on: a second click on the button, any click outside it, Escape,
// and a successful navigation. While it is open the button's three lines morph into
// a close (X) — see the `.dots-btn` rules in index.css, and `aria-expanded` below so
// a screen reader announces the same state.
//
// The standard navigation is always rendered. An elevated (admin) account
// additionally gets the Admin tools — Employee Management and User Approvals —
// appended below it. The admin panels keep their own dedicated /admin/* routes,
// so they never replace the Home/ERP Dashboard or the standard menu.

export default function Sidebar({ defaultOpen = false }) {
  const navigate = useNavigate();
  const location = useLocation();
  const cuttingManagementPath = location.pathname === '/cutting/cutting-plan'
    || location.pathname.startsWith('/cutting/cutting-plan/');

  // `defaultOpen` renders the drawer already expanded. The app never passes it —
  // the ☰ button owns the state — but it lets a test (or a deep link) start from
  // the open drawer rather than having to synthesise a click.
  const [panelOpen, setPanelOpen] = useState(defaultOpen);
  // The button and the panel, so a click anywhere else can close the menu.
  const menuRef = useRef(null);
  const toggleRef = useRef(null);
  const [openCat, setOpenCat] = useState(() => (cuttingManagementPath ? 'cutting' : null));
  // Which nested parent is expanded, keyed by `category/parent`. Kept separate
  // from `openCat` so expanding a sub-group does not collapse the department
  // that contains it. Any category may nest; this is not specific to one.
  const [openSub, setOpenSub] = useState(() => (cuttingManagementPath ? 'cutting/cutting-plan' : null));
  const { authReady } = useAuth() || {};
  // The admin branch of the drawer is chosen by the Firestore record, not by the session
  // role. A manager's session role is also 'admin' (it is what grants them data entry on
  // every operational page), so reading `isAdmin` here would replace the whole production
  // menu with the two admin links for every manager — leaving them with no way to reach
  // Attendance, Sewing, Salary or anything else they are entitled to.
  const { elevated } = useAdminAccess();
  const showAdminTools = Boolean(elevated);
  // The drawer is only allowed to open once the role and the menu config are both
  // settled. Clicking before that would either render the wrong branch (general menu for
  // an admin) or navigate with a half-built path, and the user would have to refresh to
  // get the buttons working. The ☰ button is disabled rather than hidden so its place in
  // the layout never shifts.
  const ready = Boolean(authReady);

  // A role change (an approval that lands while the tab is open) swaps the whole branch
  // below, so any half-open drawer from the previous role is closed and the accordion
  // state is dropped. Without this the panel kept the old role's open category and its
  // stale click targets.
  useEffect(() => {
    if (!ready) {
      setPanelOpen(false);
      setOpenCat(null);
    }
  }, [ready, showAdminTools]);

  // Keep the Cutting Management submenu visible on its parent and child routes,
  // including when the drawer is opened after a deep link or browser navigation.
  useEffect(() => {
    if (location.pathname.startsWith('/cutting/')) {
      setOpenCat('cutting');
      setOpenSub(cuttingManagementPath ? 'cutting/cutting-plan' : null);
    }
  }, [location.pathname, cuttingManagementPath]);

  /**
   * Close the dropdown when the user clicks OUTSIDE it.
   *
   * The listener is on `mousedown`, so it fires before a click on the page behind can
   * be swallowed, and it deliberately ignores presses inside the panel AND on the
   * toggle button — otherwise the outside-close would fire on the same press that
   * opens the menu and it would never stay open.
   */
  useEffect(() => {
    if (!panelOpen) return undefined;
    function onDown(e) {
      if (menuRef.current?.contains(e.target)) return;
      if (toggleRef.current?.contains(e.target)) return;
      setPanelOpen(false);
    }
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [panelOpen]);

  /**
   * Where the dropdown starts, in viewport pixels: the BOTTOM of the navigation bar
   * (`.sidebar-bar`) — i.e. the line right below the header, where the Dashboard
   * entry begins.
   *
   * Measured from the DOM rather than hard-coded: the header's height changes with
   * the safe-area inset and the notification banner, and a fixed offset would drift
   * once it did — which is how the menu ended up overlaying the brand area.
   */
  const [menuTop, setMenuTop] = useState(null);
  useEffect(() => {
    if (!panelOpen) return undefined;
    function place() {
      const bar = toggleRef.current?.closest('.sidebar-bar');
      if (!bar) return;
      const rect = bar.getBoundingClientRect();
      // `position: fixed` is measured against the viewport, so the page's scroll
      // offset has to be added back in when the bar is not pinned at the top.
      setMenuTop(Math.round(rect.bottom + 6));
    }
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [panelOpen]);

  /** Escape closes the menu and returns focus to the button that opened it. */
  useEffect(() => {
    if (!panelOpen) return undefined;
    function onKey(e) {
      if (e.key !== 'Escape') return;
      setPanelOpen(false);
      toggleRef.current?.focus?.();
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [panelOpen]);

  // The config is the single source of truth; if it ever fails to load, the drawer shows
  // the Dashboard and Salary links only instead of throwing on `menu.map`.
  const categories = Array.isArray(menu) ? menu : [];

  // A category whose ONLY visible entry opens the unified page for the whole category
  // (Attendance) is a DIRECT LINK, not a group. Attendance used to be an accordion whose
  // single child was a second "Daily Attendance" button — one click to open the group,
  // another to reach the page. The page itself carries the tabs now
  // (pages/AttendanceTabs.jsx), so the drawer shows ONE button that goes straight there and
  // never renders a sub-menu list.
  const singleLink = (cat) => {
    if (!cat?.key || !Array.isArray(cat.items)) return null;
    const visible = cat.items.filter((item) => item?.key && !item.sidebarHidden);
    if (visible.length !== 1) return null;
    return visible[0];
  };

  // The name of the page you are on, shown INLINE beside the ☰ button. Derived from the route
  // (utils/pageTitle.js), so it is right on the first paint of every page and changes on every
  // navigation; a page may override it with `usePageTitle`.
  const [overrideTitle, setOverrideTitle] = useState(null);
  useEffect(() => onPageTitle((next) => setOverrideTitle(next || null)), []);
  useEffect(() => { setOverrideTitle(null); }, [location.pathname]);
  const pageTitle = overrideTitle || titleForPath(location.pathname, categories, singleLink);

  /**
   * THIS BAR'S HEIGHT, published as `--app-menu-bar-height`.
   *
   * The bar is pinned to the very top of the viewport (the brand header above it
   * scrolls away), so a page's own sticky bar has to start exactly where this one
   * ends. The height is not a constant — the safe-area inset and the page title's
   * font size change it — so it is measured and written to the document root, and
   * the page bars read it (see `.qm-sticky-head` in styles/quality.css). A resize
   * or a title change re-measures it.
   */
  useEffect(() => {
    const bar = document.querySelector('.sidebar-bar');
    if (!bar) return undefined;
    function measure() {
      const barHeight = Math.round(bar.getBoundingClientRect().height || 0);
      if (barHeight > 0) {
        document.documentElement.style.setProperty('--app-menu-bar-height', `${barHeight}px`);
      }
    }
    measure();
    window.addEventListener('resize', measure);
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    observer?.observe(bar);
    return () => {
      window.removeEventListener('resize', measure);
      observer?.disconnect();
    };
  }, []);

  function go(path) {
    // Never navigate to a half-built path: an undefined or `/`-only target would resolve
    // to the Dashboard and look like the click silently did nothing.
    const target = typeof path === 'string' && path.startsWith('/') && path.length > 1 ? path : '/';
    navigate(target);
    setPanelOpen(false);
    setOpenCat(null);
  }

  return (
    <>
      <div className="sidebar-bar">
        <div className="sidebar-menu-anchor">
        <button
          ref={toggleRef}
          className={`dots-btn${panelOpen ? ' dots-btn-open' : ''}`}
          type="button"
          disabled={!ready}
          aria-busy={!ready}
          aria-haspopup="menu"
          aria-expanded={panelOpen}
          aria-controls="app-menu-panel"
          aria-label={panelOpen ? 'Close menu' : 'Open menu'}
          title={panelOpen ? 'Close menu' : 'Menu'}
          onClick={() => setPanelOpen((open) => !open)}
        >
          {/* Three lines that fold into an X. Drawn as spans rather than a glyph so the
              change animates; the label on the button is what a screen reader reads. */}
          <span className="dots-bars" aria-hidden="true">
            <span />
            <span />
            <span />
          </span>
        </button>

        {/* The menu itself, inside the anchor so it opens directly under the button.
            It is a dropdown — no full-screen dimming backdrop: an outside press is
            caught by the document listener above, which also covers the page behind. */}
        {panelOpen && (
          <aside
            id="app-menu-panel"
            ref={menuRef}
            className="drawer-panel menu-dropdown"
            role="menu"
            aria-label="Main navigation"
            style={menuTop === null ? undefined : { top: `${menuTop}px`, maxHeight: `calc(100vh - ${menuTop + 16}px)` }}
          >
            <button className="sidebar-home drawer-dashboard" onClick={() => go('/')}>🏠 Dashboard</button>

            {/* A category with no items is skipped rather than rendered as a group
                whose expand click would open an empty list. The path is built only
                from keys that are known to exist, so a click can never navigate to
                `/undefined/undefined` and land back on the Dashboard. */}
                {categories.filter((cat) => Array.isArray(cat?.items) && cat.items.length > 0 && cat.key).map((cat) => {
              // A category that is only a wrapper around ONE item renders as a single
              // direct link instead of a group — no accordion, no sub-menu list.
              //
              // ATTENDANCE is exactly that: one visible item, "Daily Attendance", whose
              // page is the unified tabbed screen. Drawn as a group it produced a
              // collapsible "Attendance ▸" that opened to reveal "Daily Attendance"
              // underneath — a second click to reach the same page. Order Management, TNA,
              // Reports and Audit Log are the same shape; collapsing them removes the
              // duplicate and the pointless expansion click.
              //
              // The test is on the VISIBLE ITEM COUNT, not on the category key, so this
              // generalises: a genuine group (Sewing, Cutting, …) still has several items
              // and keeps its accordion.
              const single = singleLink(cat);
              if (single) {
                const path = modulePath(cat.key, single.key);
                // The whole category reads as active on its own page, and — for
                // Attendance — on every legacy sub-path too (`/attendance/late`, …), which
                // is the same screen behind a different tab.
                const active = location.pathname === path
                  || location.pathname.startsWith(`/${cat.key}/`)
                  || location.pathname === `/${cat.key}`;
                return (
                  <div key={cat.key} className="sidebar-group">
                    <button
                      className={'sidebar-cat sidebar-cat-link' + (active ? ' active' : '')}
                      style={{ borderLeft: `3px solid ${cat.accent || '#334155'}` }}
                      aria-current={active ? 'page' : undefined}
                      onClick={() => go(path)}
                    >
                      <span>{cat.icon} {cat.label}</span>
                    </button>
                  </div>
                );
              }

              return (
              <div key={cat.key} className="sidebar-group">
                <button
                  className="sidebar-cat"
                  style={{ borderLeft: `3px solid ${cat.accent || '#334155'}` }}
                  onClick={() => setOpenCat(openCat === cat.key ? null : cat.key)}
                  aria-expanded={openCat === cat.key}
                >
                  <span>{cat.icon} {cat.label}</span>
                  <span className="chev">{openCat === cat.key ? '▾' : '▸'}</span>
                </button>
                {openCat === cat.key && (
                  <div className="sidebar-items">
                    {cat.items.filter((item) => item?.key && !item.sidebarHidden).map((item) => {
                      // The path comes from the same helper App.jsx builds its routes with,
                      // so a drawer entry can never point at a URL the router does not have.
                      const path = modulePath(cat.key, item.key);
                      // Child targets come from the same helper App.jsx builds its
                      // nested routes from, so a nested button can never point at a
                      // URL the router does not have.
                      const children = childTargetsOf(cat.key, item.key)
                        .filter((child) => !child.item?.sidebarHidden && !child.sidebarHidden);
                      const subKey = `${cat.key}/${item.key}`;
                      const subOpen = openSub === subKey;

                      // A parent with no visible children is a direct page link. Hidden
                      // route aliases may still exist for bookmarks, but they must not
                      // create a vertical submenu in the drawer.
                      if (children.length === 0) {
                        const active = location.pathname === path
                          || location.pathname.startsWith(`${path}/`);
                        return (
                          <button
                            key={item.key}
                            className={'sidebar-item' + (active ? ' active' : '')}
                            style={active ? { color: cat.accent, background: `${cat.accent}1a` } : undefined}
                            onClick={() => go(path)}
                          >
                            {item.icon} {item.label}
                          </button>
                        );
                      }

                      // A parent with genuinely visible children behaves as a disclosure.
                      if (children.length > 0) {
                        // The department reads as active when the visitor is on the
                        // parent OR on any of its children, so the trail is visible.
                        const parentActive = location.pathname === path
                          || children.some((c) => location.pathname === c.path);
                        return (
                          <div key={item.key} className="sidebar-nest">
                            <button
                              className={'sidebar-item sidebar-item-parent' + (parentActive ? ' active' : '')}
                              style={parentActive ? { color: cat.accent, background: `${cat.accent}1a` } : undefined}
                              aria-expanded={subOpen}
                              onClick={() => setOpenSub(subOpen ? null : subKey)}
                            >
                              <span>{item.icon} {item.label}</span>
                              <span className="chev">{subOpen ? '▾' : '▸'}</span>
                            </button>
                            {subOpen && (
                              <div className="sidebar-subitems">
                                {children.map((child) => {
                                  const childActive = location.pathname === child.path;
                                  return (
                                    <button
                                      key={child.item.key}
                                      className={'sidebar-item sidebar-subitem' + (childActive ? ' active' : '')}
                                      style={childActive ? { color: cat.accent, background: `${cat.accent}1a` } : undefined}
                                      onClick={() => go(child.path)}
                                    >
                                      {child.item.icon} {child.item.label}
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      }

                      const active = location.pathname === path;
                      return (
                        <button
                          key={item.key}
                          className={'sidebar-item' + (active ? ' active' : '')}
                          style={active ? { color: cat.accent, background: `${cat.accent}1a` } : undefined}
                          onClick={() => go(path)}
                        >
                          {item.icon} {item.label}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
              );
                })}

            {/* The old "ERP" group has been removed from the drawer:
                every screen it listed already had a main-level entry above, so it
                was a second door to the same rooms. The one exception — Audit
                Log — is now the last item of the main menu (see menuConfig.js).
                The ERP routes themselves are untouched, so /erp/* links and
                bookmarks still resolve. */}

            {/* Salary is a collapsible parent: the Payroll Worksheet lives under it. */}
            <div className="sidebar-group">
              <button
                className="sidebar-cat sidebar-cat-link"
                onClick={() => setOpenCat(openCat === 'salary' ? null : 'salary')}
                aria-expanded={openCat === 'salary'}
              >
                <span>{salaryConfig.icon} {salaryConfig.label}</span>
                <span className="chev">{openCat === 'salary' ? '▾' : '▸'}</span>
              </button>
              {openCat === 'salary' && (
                <div className="sidebar-items">
                  <button
                    className={'sidebar-item' + (location.pathname === '/salary' ? ' active' : '')}
                    onClick={() => go('/salary')}
                  >
                    {salaryConfig.icon} Salary Register
                  </button>
                  <button
                    className={'sidebar-item' + (location.pathname === '/payroll' ? ' active' : '')}
                    onClick={() => go('/payroll')}
                  >
                    {payrollConfig.icon} {payrollConfig.label}
                  </button>
                </div>
              )}
            </div>

            {/* The Admin tools are appended AFTER the standard navigation, and only for an
                elevated account. They point at their own dedicated `/admin/*` routes, so
                opening the base URL or any production page never lands on them. */}
            {showAdminTools && (
              <div className="sidebar-group">
                <div className="sidebar-cat" style={{ borderLeft: '3px solid #60a5fa' }}>
                  <span>🔐 Admin</span>
                </div>
                <div className="sidebar-items">
                  <button
                    className={'sidebar-item' + (location.pathname.startsWith('/admin/workers') || location.pathname === '/employee-management' ? ' active' : '')}
                    style={location.pathname.startsWith('/admin/workers') || location.pathname === '/employee-management' ? { color: '#60a5fa', background: '#60a5fa1a' } : undefined}
                    onClick={() => go('/admin/workers')}
                  >
                    👥 Employee Management
                  </button>
                  <button
                    className={'sidebar-item' + (location.pathname === '/admin/approvals' ? ' active' : '')}
                    style={location.pathname === '/admin/approvals' ? { color: '#60a5fa', background: '#60a5fa1a' } : undefined}
                    onClick={() => go('/admin/approvals')}
                  >
                    🛡️ User Approvals
                  </button>
                </div>
              </div>
            )}
          </aside>
        )}
        </div>

        {/* The current page's name, immediately beside the menu toggle — the title sits on the
            navigation bar itself, not floating in the middle of the header. */}
        {pageTitle && (
          <h1 className="sidebar-page-title" title={pageTitle}>{pageTitle}</h1>
        )}
      </div>
    </>
  );
}
