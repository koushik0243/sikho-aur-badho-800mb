// The amount under each "Orders by status" tile (super admin and store owner Orders pages).
// The Total tile counts every order, but its amount is what was actually paid — adding up
// canceled and failed orders would overstate it — so it says "paid".

/**
 * @param {string} key the tile ('total', 'success', 'pending', …)
 * @param {object} summary the status summary from order/status-summary ({ total, success, … })
 * @param {(amount: number) => string} fmtAmount formats rupees
 * @returns {string}
 */
export function tileHint(key, summary, fmtAmount) {
  if (key === 'total') return `${fmtAmount(summary?.success?.amount ?? 0)} paid`;
  return fmtAmount(summary?.[key]?.amount ?? 0);
}
