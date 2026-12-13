// Advance payments: the customer pays now and collects eggs later.
// Cash counts in the month it was paid. Each collection is a sales row with
// payment_status 'prepaid', so stock drops on collection without counting the
// money a second time.

const eggsOf = r => (r?.crates || 0) * 30 + (r?.pieces || 0)

export const advanceEggs = advance => eggsOf(advance)

// Eggs collected so far, optionally only up to the end of a given month
export function collectedEggs(advance, upToMonth) {
  return (advance.advance_pickups || [])
    .filter(p => p.sales && (!upToMonth || p.sales.month_year <= upToMonth))
    .reduce((s, p) => s + eggsOf(p.sales), 0)
}

export const remainingEggs = (advance, upToMonth) =>
  Math.max(0, advanceEggs(advance) - collectedEggs(advance, upToMonth))

// Eggs still in stock at the end of a month that customers have already paid for
export function reservedEggs(advances, monthYear) {
  return (advances || [])
    .filter(a => a.month_year <= monthYear)
    .reduce((s, a) => s + remainingEggs(a, monthYear), 0)
}

// supabase-advance-payments.sql hasn't been run yet. Treated as "no advances"
// so every other figure keeps working.
const isMissingTable = error => error?.code === 'PGRST205' || error?.code === '42P01'

export async function fetchAdvances(supabase) {
  const { data, error } = await supabase.from('advance_payments')
    .select('*, advance_pickups(id, sales(id, date, month_year, crates, pieces))')
    .order('date', { ascending: false })
  if (isMissingTable(error)) return { advances: [], ready: false }
  if (error) throw error
  return { advances: data || [], ready: true }
}

export async function fetchAdvanceCash(supabase, monthYear) {
  const { data, error } = await supabase.from('advance_payments').select('amount').eq('month_year', monthYear)
  if (isMissingTable(error)) return []
  if (error) throw error
  return data || []
}
