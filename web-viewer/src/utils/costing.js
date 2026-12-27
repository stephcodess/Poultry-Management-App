// Cost per crate for a group of flocks in one month, worked out like the
// farm notebook: total cost ÷ crates produced = cost per crate, then
// average selling price − cost per crate = profit per crate.
// The average selling price is for every egg sold on the farm that month,
// as in the notebook (e.g. November: ₦396,700 ÷ 86 crates = ₦4,613).
//
// A saved cost list (manualLines) replaces the costs below when the farm
// wants only the items it lists to count, as in the notebook.
//
// Only what was USED counts. Anything bought but not used stays in the
// store and is not part of the month's cost, so purchases are never read
// straight from Expenses:
//  - Feed: bags used, from the Feed Log, at the price per bag entered.
//  - Medicine and vaccines: the share of stock used, from Health Records.
//  - Staff and running costs (cleaning, septic tank, transport…): expenses
//    charged to the chosen flocks. Feed and Medication expenses are
//    purchases into the store, so they are skipped; untagged expenses are
//    general spending and are skipped too.
//  - Feed or medicine used by "all flocks" (no flock on the record) is split
//    between flocks by their share of the eggs produced that month.
// Staff costs are expenses in a staff category (Salary, IOU, Bonus…), linked
// to a staff member, or whose description names someone on the staff list
// (matched on the first four letters, so "Rohemat" still counts as Roheemat).

const EGGS = r => (Number(r.crates) || 0) * 30 + (Number(r.pieces) || 0)
const FEED = 'Feed'
const MEDICINE = ['Medication', 'Veterinary']
const STAFF_CATEGORIES = ['Salary', 'Salaries', 'IOU', 'Bonus', 'Labour', 'Wages']

export const DEFAULT_STAFF_NAMES = ['Roheemat', 'Mummy Mary']

export function parseStaffNames(value) {
  if (value == null || value === '') return DEFAULT_STAFF_NAMES
  return String(value).split(',').map(s => s.trim()).filter(Boolean)
}

// Which staff member an expense is for, or null if it isn't staff pay
function staffFor(e, staffNames, staffById) {
  if (e.staff_name) return e.staff_name
  const desc = String(e.description || '').toLowerCase()
  const words = desc.split(/[^a-z']+/).filter(Boolean)
  for (const name of staffNames) {
    const first = name.toLowerCase().split(/\s+/)[0]
    const stem = first.slice(0, Math.min(4, first.length))
    if (stem && words.some(w => w.startsWith(stem))) return name
  }
  if (e.staff_id && staffById[e.staff_id]) return staffById[e.staff_id]
  if (STAFF_CATEGORIES.includes(e.category)) return e.description || e.category
  return null
}

export function buildCostSheet({ flockIds, flocks, production, sales, expenses, healthRecords, feedLog, bagKg = 25, staffNames = DEFAULT_STAFF_NAMES, users = [], manualLines = null }) {
  const staffById = Object.fromEntries(users.map(u => [u.id, u.name]))
  const selected = new Set(flockIds.map(Number))
  const nameOf = id => flocks.find(f => f.id === id)?.name || 'Unknown flock'

  // Share of the month's eggs that came from the selected flocks
  const eggsByFlock = {}
  for (const p of production) eggsByFlock[p.flock_id] = (eggsByFlock[p.flock_id] || 0) + EGGS(p)
  const allEggs = Object.values(eggsByFlock).reduce((a, b) => a + b, 0)
  const ourEggs = [...selected].reduce((a, id) => a + (eggsByFlock[id] || 0), 0)
  const share = allEggs > 0 ? ourEggs / allEggs : 0
  const everyFlockSelected = flocks.length > 0 && flocks.every(f => selected.has(f.id))

  const lines = []
  // amount: full cost; flockId null means shared
  function add(group, label, amount, flockId, date) {
    if (!amount) return
    if (flockId != null && !selected.has(Number(flockId))) return
    const isShared = flockId == null
    const portion = isShared && !everyFlockSelected ? share : 1
    lines.push({
      group, label, date,
      fullAmount: amount,
      amount: amount * portion,
      shared: isShared && !everyFlockSelected,
      flock: flockId != null ? nameOf(Number(flockId)) : null,
    })
  }

  if (manualLines) {
    for (const m of manualLines) {
      const amount = Number(m.amount) || 0
      if (amount) lines.push({ group: m.group || 'Other costs', label: m.label || '', fullAmount: amount, amount, shared: false, flock: null })
    }
  }

  const feedUsed = manualLines ? [] : feedLog.filter(f => Number(f.quantity_kg) > 0)
  const medicineUses = manualLines ? [] : healthRecords.filter(h => Number(h.cost) > 0)
  // Feed entries saved without a price can't be costed; the page warns about them
  const unpricedFeed = feedUsed.filter(f => !(Number(f.cost_per_kg) > 0) && (f.flock_id == null || selected.has(Number(f.flock_id))))

  {
    for (const f of feedUsed.filter(f => Number(f.cost_per_kg) > 0)) {
      const bags = Number(f.quantity_kg) / bagKg
      const perBag = Number(f.cost_per_kg) * bagKg
      add('Feed', `${round1(bags)} bags of ${f.feed_type || 'feed'} @ ${naira(perBag)}`, Number(f.quantity_kg) * Number(f.cost_per_kg), f.flock_id, f.date)
    }
  }
  {
    for (const h of medicineUses) add('Medicine & vaccines', h.name || h.record_type, Number(h.cost), h.flock_id, h.date)
  }
  let untaggedSpend = 0
  for (const e of manualLines ? [] : expenses) {
    // Feed and medicine purchases go into the store; they count when used
    if (e.category === FEED || MEDICINE.includes(e.category)) continue
    if (e.flock_id == null) { untaggedSpend += Number(e.amount) || 0; continue }
    const staff = staffFor(e, staffNames, staffById)
    if (staff) {
      const desc = e.description && e.description.toLowerCase() !== staff.toLowerCase() ? ` (${e.description})` : ''
      add('Staff', staff + desc, Number(e.amount), e.flock_id, e.date)
      continue
    }
    add('Other costs', e.description || e.category, Number(e.amount), e.flock_id, e.date)
  }

  const totalCost = lines.reduce((a, l) => a + l.amount, 0)
  const cratesProduced = ourEggs / 30

  // Average selling price of every egg sold on the farm this month
  let soldEggs = 0, soldValue = 0
  for (const s of sales) {
    const eggs = EGGS(s)
    soldEggs += eggs
    soldValue += eggs / 30 * (Number(s.price_per_crate) || 0)
  }
  const cratesSold = soldEggs / 30
  // Rounded to whole naira, as in the notebook, so the steps shown add up
  const avgPrice = cratesSold > 0 ? Math.round(soldValue / cratesSold) : 0
  const costPerCrate = cratesProduced > 0 ? Math.round(totalCost / cratesProduced) : 0
  const profitPerCrate = avgPrice - costPerCrate

  return {
    lines, totalCost, cratesProduced, cratesSold, soldValue, avgPrice,
    costPerCrate, profitPerCrate, profit: Math.round(profitPerCrate * cratesProduced),
    share, everyFlockSelected, manual: !!manualLines, unpricedFeed: unpricedFeed.length, untaggedSpend,
    feedRecords: feedUsed.length, medicineRecords: medicineUses.length,
  }
}

const round1 = n => Math.round(n * 10) / 10
const naira = n => '₦' + Math.round(n).toLocaleString('en-NG')
