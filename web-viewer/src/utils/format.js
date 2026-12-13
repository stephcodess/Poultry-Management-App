import dayjs from 'dayjs'

export function formatCurrency(amount) {
  if (amount == null || isNaN(amount)) return '₦0'
  return '₦' + Number(amount).toLocaleString('en-NG', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  })
}

export function formatEggs(totalPieces) {
  const crates = Math.floor(totalPieces / 30)
  const pieces = totalPieces % 30
  if (crates === 0) return `${pieces} pcs`
  if (pieces === 0) return `${crates} crates`
  return `${crates} crates, ${pieces} pcs`
}

// Fractional crate counts (e.g. monthly averages, pricing maths), max 1 decimal
export function formatCrates(crates) {
  return Number((crates || 0).toFixed(1)).toLocaleString()
}

export function formatDate(dateStr) {
  if (!dateStr) return '—'
  // Handle ISO timestamps: take date part only
  const d = dayjs(String(dateStr).slice(0, 10))
  return d.isValid() ? d.format('DD MMM YYYY') : '—'
}

export function formatMonthYear(monthYear) {
  return dayjs(monthYear + '-01').format('MMMM YYYY')
}

export function currentMonthYear() {
  return dayjs().format('YYYY-MM')
}

export function toMonthYear(dateStr) {
  if (!dateStr) return dayjs().format('YYYY-MM')
  return dayjs(String(dateStr).slice(0, 10)).format('YYYY-MM')
}

export const LAYER_LABELS = {
  L1: 'Old Layers (L1)',
  L2: 'New Layers (L2)',
}

export const EGG_SIZES = ['Small', 'Medium', 'Big', 'Others']
export const PAYMENT_METHODS = ['Cash', 'Transfer', 'POS', 'Cheque']

export const STAFF_EXPENSE_CATEGORIES = ['Salary', 'IOU', 'Bonus']

export const EXPENSE_CATEGORIES = [
  'Feed', 'Medication', 'Labour', 'Utilities',
  'Equipment', 'Transport', 'Maintenance', 'Miscellaneous',
  ...STAFF_EXPENSE_CATEGORIES,
]

export const OTHER_INCOME_CATEGORIES = [
  'Loan Received', 'Director Loan', 'Livestock Sale', 'Asset Sale',
  'Capital Injection', 'Grant / Subsidy', 'Refund', 'Other',
]

export const HEALTH_TYPES = ['Vaccination', 'Medication', 'Deworming', 'Vitamin', 'Vet Visit', 'Other']

export const MORTALITY_REASONS = [
  'Disease', 'Injury', 'Heat Stress', 'Unknown',
  'Sale', 'Domestic', 'Gift', 'Cull', 'Transfer', 'Other',
]

export const REASON_ICONS = {
  Disease: '🦠', Injury: '🩹', 'Heat Stress': '🌡', Unknown: '❓',
  Sale: '💰', Domestic: '🍗', Gift: '🎁', Cull: '✂', Transfer: '🔄', Other: '📝',
}
