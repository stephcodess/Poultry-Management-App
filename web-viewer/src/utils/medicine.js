// Medicine and vaccine stock: a purchase is bought once, then used up in
// health records that each take a percentage of it.

export const MEDICINE_UNITS = ['bottle', 'sachet', 'pack', 'vial', 'dose', 'ml', 'g', 'tablet', 'litre', 'kg']

const round2 = n => Math.round(n * 100) / 100

// Percentage of each purchase already used, from health records with a purchase_id
export function percentUsedByPurchase(usages, exceptRecordId = null) {
  const used = {}
  for (const u of usages || []) {
    if (!u.purchase_id || u.id === exceptRecordId) continue
    used[u.purchase_id] = (used[u.purchase_id] || 0) + Number(u.percent_used || 0)
  }
  return used
}

export const percentLeft = (purchase, used) => Math.max(0, round2(100 - (used[purchase.id] || 0)))

export const quantityForPercent = (purchase, pct) => round2(Number(purchase.quantity || 0) * Number(pct || 0) / 100)
export const percentForQuantity = (purchase, qty) =>
  Number(purchase.quantity) > 0 ? round2(Number(qty || 0) / Number(purchase.quantity) * 100) : 0
export const costForPercent = (purchase, pct) => Math.round(Number(purchase.amount || 0) * Number(pct || 0) / 100)

export const unitPrice = purchase =>
  Number(purchase.quantity) > 0 ? Number(purchase.amount || 0) / Number(purchase.quantity) : 0

export function plural(unit, qty) {
  if (!unit) return ''
  if (Number(qty) === 1 || ['ml', 'g', 'kg'].includes(unit)) return unit
  return unit.endsWith('s') ? unit : unit + 's'
}

export const describeQuantity = (qty, unit) => `${round2(Number(qty || 0))} ${plural(unit, qty)}`
