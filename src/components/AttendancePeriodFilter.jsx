import React, { useEffect, useMemo, useRef, useState } from 'react';

/**
 * Floating Month / Date filter box.
 *
 * Rendered inside a view, so it inherits that view's visibility: when the parent view or
 * accordion section is hidden the filter disappears with it. It never holds its own open /
 * closed state, which is what keeps that guarantee true.
 *
 * - `month` (default the running month) drives the whole grid.
 * - `date` is optional. Picking a single day narrows every grid/list to that date and pulls
 *   the month along with it; clearing it goes back to the full month. Previous and future
 *   months are selected through the native month input, so no grid can be left in an
 *   impossible state.
 */
const workerDepartment = (worker) => String(worker?.department ?? worker?.dept ?? worker?.section ?? '').trim();

// Every department a worker belongs to: the optional `departmentList` (all departments the
// worker's attendance records carry, e.g. Sewing + Finishing) plus the primary department.
const workerDepartments = (worker) => {
  const list = Array.isArray(worker?.departmentList) ? worker.departmentList.filter(Boolean) : [];
  const primary = workerDepartment(worker);
  if (primary && !list.includes(primary)) list.push(primary);
  return list;
};

/** "EMP-002 — Md M U Sumon (Cutting)" — the worker label the dropdown shows. */
export function workerSuggestionLabel(worker) {
  if (!worker) return '';
  const id = worker.employeeId || worker.workerId || worker.id || '';
  const name = worker.name || worker.fullName || 'Unnamed worker';
  const dept = workerDepartment(worker);
  return `${id || '-'} — ${name}${dept ? ` (${dept})` : ''}`;
}

export function matchingAttendanceWorkers(workers = [], query = '') {
  const term = String(query || '').trim().toLowerCase();
  if (!term) return [];
  return (Array.isArray(workers) ? workers : []).filter((worker) => (
    String(worker?.workerId ?? '').toLowerCase().includes(term)
    || String(worker?.id ?? '').toLowerCase().includes(term)
    || String(worker?.employeeId ?? '').toLowerCase().includes(term)
    || workerDepartments(worker).some((dept) => dept.toLowerCase().includes(term))
    || String(worker?.name || worker?.fullName || '').toLowerCase().includes(term)
  ));
}

/**
 * The department list the Search Worker dropdown offers first: the departments of the
 * roster that contain the typed text (partial, case-insensitive). Derived from the workers
 * themselves so only real departments are listed.
 */
export function matchingAttendanceDepartments(workers = [], query = '') {
  const term = String(query || '').trim().toLowerCase();
  const seen = new Set();
  const names = [];
  (Array.isArray(workers) ? workers : []).forEach((worker) => {
    workerDepartments(worker).forEach((name) => {
      const key = name.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      names.push(name);
    });
  });
  return names
    .filter((name) => !term || name.toLowerCase().includes(term))
    .sort((a, b) => a.localeCompare(b));
}

export default function AttendancePeriodFilter({
  month,
  onMonthChange,
  date,
  onDateChange,
  search,
  onSearchChange,
  workers = [],
  onWorkerSelect,
  onDepartmentSelect,
  searchPlaceholder = 'Name, ID or Department',
  align = 'right',
  label = 'Filter',
}) {
  // `searchFocused` opens the dropdown on focus; `suppressed` closes it on Escape or on a
  // click outside (a document mousedown listener), and it re-opens only when the user types
  // or focuses the input again.
  const [searchFocused, setSearchFocused] = useState(false);
  const [suppressed, setSuppressed] = useState(false);
  const [activeSuggestion, setActiveSuggestion] = useState(0);
  const searchWrapRef = useRef(null);
  useEffect(() => {
    if (!searchFocused) return undefined;
    const onDocPointerDown = (event) => {
      if (searchWrapRef.current && !searchWrapRef.current.contains(event.target)) {
        setSearchFocused(false);
        setSuppressed(true);
      }
    };
    document.addEventListener('mousedown', onDocPointerDown);
    return () => document.removeEventListener('mousedown', onDocPointerDown);
  }, [searchFocused]);
  const query = String(search || '').trim();
  const departmentMatches = useMemo(
    () => matchingAttendanceDepartments(workers, query),
    [workers, query],
  );
  const workerMatches = useMemo(
    () => matchingAttendanceWorkers(workers, query),
    [workers, query],
  );
  // ONE flat keyboard list: departments first (tagged "Dept: …"), then the workers.
  const options = useMemo(
    () => [
      ...departmentMatches.map((name) => ({ type: 'dept', value: name })),
      ...workerMatches.map((worker) => ({ type: 'worker', value: worker })),
    ],
    [departmentMatches, workerMatches],
  );
  const safeActive = activeSuggestion < options.length ? activeSuggestion : 0;
  const showSuggestions = Boolean(
    onSearchChange && Array.isArray(workers) && workers.length && searchFocused && !suppressed && query && options.length,
  );

  function closeSuggestions() {
    setSearchFocused(false);
    setSuppressed(true);
  }

  function chooseWorker(worker) {
    if (onWorkerSelect) onWorkerSelect(worker);
    else onSearchChange?.(String(worker.workerId ?? worker.employeeId ?? worker.name ?? ''));
    closeSuggestions();
  }

  function chooseDepartment(department) {
    if (onDepartmentSelect) onDepartmentSelect(department);
    else onSearchChange?.(department);
    closeSuggestions();
  }

  function chooseOption(option) {
    if (!option) return;
    if (option.type === 'dept') chooseDepartment(option.value);
    else chooseWorker(option.value);
  }

  return (
    <div className={`att-period-filter att-period-filter-${align}`} role="group" aria-label={`${label} — month, date and worker search`}>
      <label className="form-field">
        <span>🗓️ Month</span>
        <input
          type="month"
          value={month || ''}
          onChange={(event) => onMonthChange?.(event.target.value)}
          aria-label="Select month"
        />
      </label>

      <label className="form-field">
        <span>📅 Single Day</span>
        <input
          type="date"
          value={date || ''}
          max={month ? `${month}-31` : undefined}
          onChange={(event) => onDateChange?.(event.target.value)}
          aria-label="Select a single date"
        />
      </label>

      {onSearchChange && (
        <div className="form-field att-search-field att-worker-search" ref={searchWrapRef}>
          <label htmlFor="attendance-worker-search">🔎 Search Worker</label>
          <input
            id="attendance-worker-search"
            type="search"
            value={search || ''}
            placeholder={searchPlaceholder}
            onChange={(event) => {
              onSearchChange(event.target.value);
              setSearchFocused(true);
              setSuppressed(false);
              setActiveSuggestion(0);
            }}
            onFocus={() => { setSearchFocused(true); setSuppressed(false); }}
            // Clicking the input again after Escape / an outside click re-opens the list even
            // though the input still has focus (so onFocus does not fire again).
            onClick={() => { setSearchFocused(true); setSuppressed(false); }}
            onBlur={() => setSearchFocused(false)}
            onKeyDown={(event) => {
              // Escape always closes the list (and must not let the native search-input
              // clear wipe the typed filter when the list is already closed).
              if (event.key === 'Escape') {
                event.preventDefault();
                closeSuggestions();
                return;
              }
              if (!showSuggestions) return;
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                setActiveSuggestion((index) => Math.min(index + 1, options.length - 1));
              } else if (event.key === 'ArrowUp') {
                event.preventDefault();
                setActiveSuggestion((index) => Math.max(index - 1, 0));
              } else if (event.key === 'Enter') {
                event.preventDefault();
                chooseOption(options[safeActive]);
              }
            }}
            role="combobox"
            aria-autocomplete="list"
            aria-expanded={showSuggestions}
            aria-controls="attendance-worker-suggestions"
            aria-activedescendant={showSuggestions ? `attendance-worker-suggestion-${safeActive}` : undefined}
            aria-label="Search worker by name, ID or department"
          />
          {showSuggestions && (
            <ul id="attendance-worker-suggestions" className="att-worker-suggestions" role="listbox">
              {departmentMatches.length > 0 && (
                <li className="att-worker-suggestion-group" role="presentation">Departments</li>
              )}
              {departmentMatches.map((department, index) => (
                <li key={`dept-${department}`}>
                  <button
                    id={`attendance-worker-suggestion-${index}`}
                    type="button"
                    role="option"
                    aria-selected={index === safeActive}
                    className={`att-worker-suggestion-dept ${index === safeActive ? 'active' : ''}`}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => chooseDepartment(department)}
                  >
                    <span>Dept:</span>
                    <strong>{department}</strong>
                  </button>
                </li>
              ))}
              {workerMatches.length > 0 && (
                <li className="att-worker-suggestion-group" role="presentation">Workers</li>
              )}
              {workerMatches.map((worker, workerIndex) => {
                const index = departmentMatches.length + workerIndex;
                return (
                  <li key={worker.id || worker.workerId || worker.employeeId || worker.name}>
                    <button
                      id={`attendance-worker-suggestion-${index}`}
                      type="button"
                      role="option"
                      aria-selected={index === safeActive}
                      className={index === safeActive ? 'active' : ''}
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => chooseWorker(worker)}
                    >
                      <span>{worker.employeeId || worker.workerId || worker.id || '-'}</span>
                      <strong>{worker.name || worker.fullName || 'Unnamed worker'}{workerDepartment(worker) ? ` (${workerDepartment(worker)})` : ''}</strong>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}