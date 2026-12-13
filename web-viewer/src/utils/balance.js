import { fetchAdvanceCash } from './advances'

const sumBy = (rows, field) => (rows || []).reduce((s, r) => s + (r[field] || 0), 0)

// Use when selecting credit_sales for calcCashReceived
export const CREDIT_CASH_COLUMNS = 'amount_paid, debt_payments(amount)'

// credit_sales.amount_paid is a running total that also includes every
// debt_payments row, so only the remainder is an up-front deposit. Payments
// themselves are counted in the month they were made.
function upfrontDeposit(sale) {
  return Math.max(0, (sale.amount_paid || 0) - sumBy(sale.debt_payments, 'amount'))
}

// Money actually received in a month: cash sales, credit deposits, debt
// repayments, advance payments and other income (loans, asset sales, etc.).
// 'prepaid' sales are collections of eggs already paid for through advances.
export function calcCashReceived({ sales, creditSales, debtPayments, otherIncome, advances }) {
  const cashSales = (sales || [])
    .filter(r => !r.payment_status || r.payment_status === 'cash')
    .reduce((s, r) => s + ((r.crates || 0) + (r.pieces || 0) / 30) * (r.price_per_crate || 0), 0)
  const deposits = (creditSales || []).reduce((s, r) => s + upfrontDeposit(r), 0)
  return cashSales + deposits + sumBy(debtPayments, 'amount') + sumBy(otherIncome, 'amount') + sumBy(advances, 'amount')
}

const AUTO_NOTE = 'Auto-derived from'
export const isAutoBalance = row => (row?.notes || '').startsWith(AUTO_NOTE)

function previousMonth(monthYear) {
  const [y, m] = monthYear.split('-').map(Number)
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`
}

function unwrap({ data, error }) {
  if (error) throw error
  return data
}

async function getMonthNet(supabase, monthYear) {
  const rows = (table, columns) => supabase.from(table).select(columns).eq('month_year', monthYear).then(unwrap)
  const [sales, creditSales, debtPayments, otherIncome, expenses, advances] = await Promise.all([
    rows('sales', 'payment_status, crates, pieces, price_per_crate'),
    rows('credit_sales', CREDIT_CASH_COLUMNS),
    rows('debt_payments', 'amount'),
    rows('other_income', 'amount'),
    rows('expenses', 'amount'),
    fetchAdvanceCash(supabase, monthYear),
  ])
  return calcCashReceived({ sales, creditSales, debtPayments, otherIncome, advances }) - sumBy(expenses, 'amount')
}

// Opening balance row for a month. Balances that were entered by hand or taken
// from a record are returned untouched. A missing or auto-derived balance is
// recalculated from the previous month's closing, so late edits carry forward.
// Returns null when there is no earlier balance to work from; throws if any
// figure fails to load, so a wrong balance is never saved.
export async function resolveOpeningBalance(supabase, monthYear) {
  const row = unwrap(await supabase.from('monthly_balance')
    .select('id, month_year, opening_balance, notes').eq('month_year', monthYear).maybeSingle())
  if (row && !isAutoBalance(row)) return row

  const prevMonth = previousMonth(monthYear)
  const prevRow = unwrap(await supabase.from('monthly_balance')
    .select('id, notes').eq('month_year', prevMonth).maybeSingle())
  if (!prevRow) return row

  const [prevOpening, prevNet] = await Promise.all([
    resolveOpeningBalance(supabase, prevMonth),
    getMonthNet(supabase, prevMonth),
  ])
  const derived = Math.round((prevOpening.opening_balance + prevNet) * 100) / 100

  if (!row) {
    const created = { id: Date.now(), month_year: monthYear, opening_balance: derived, notes: `${AUTO_NOTE} ${prevMonth}` }
    unwrap(await supabase.from('monthly_balance').upsert(created, { onConflict: 'month_year', ignoreDuplicates: true }))
    return created
  }
  if (Math.abs(derived - row.opening_balance) >= 0.01) {
    // Re-check the note so a balance typed in meanwhile is never overwritten
    unwrap(await supabase.from('monthly_balance').update({ opening_balance: derived })
      .eq('id', row.id).like('notes', `${AUTO_NOTE}%`))
  }
  return { ...row, opening_balance: derived }
}
