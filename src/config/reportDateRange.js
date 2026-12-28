/**
 * Filters report rows by an inclusive ISO date range.
 * Rows without a date are excluded only when a boundary is selected.
 */
export function filterRowsByDateRange(rows = [], { from = '', to = '', field = 'date' } = {}) {
  if (from && to && from > to) return [];
  return (Array.isArray(rows) ? rows : []).filter((row) => {
    const date = String(row?.[field] || '').slice(0, 10);
    if (!date) return !from && !to;
    return (!from || date >= from) && (!to || date <= to);
  });
}
