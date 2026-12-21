// A livestock sale is an other_income row plus a 'Sale' flock_movements row.
// The movement's notes carry a tag naming the income row, so either side can
// find the other (other_income has no flock column to link them).

export const LIVESTOCK_SALE = 'Livestock Sale'

const TAG = /\s*\[income:(\d+)\]/

export const incomeTag = incomeId => `[income:${incomeId}]`

export function linkedIncomeId(notes) {
  const m = TAG.exec(notes || '')
  return m ? Number(m[1]) : null
}

export const stripIncomeTag = notes => (notes || '').replace(TAG, '').trim()

// Notes for a sale movement: the income description, then the tag
export const saleMovementNotes = (description, incomeId) =>
  `${description || 'Livestock sale'} ${incomeTag(incomeId)}`

// Birds still in each flock: initial count less every movement out
export function liveBirdsByFlock(flocks, movements) {
  const removed = {}
  for (const m of movements || []) removed[m.flock_id] = (removed[m.flock_id] || 0) + (m.count || 0)
  return Object.fromEntries((flocks || []).map(f => [f.id, Math.max(0, (f.initial_bird_count || 0) - (removed[f.id] || 0))]))
}

// Live tables have no DEFAULT on flock_movements.id, so supply one
export const newMovementId = () => Date.now()
