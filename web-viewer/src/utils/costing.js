// Cost per crate for a group of flocks in one month, worked out like the
// farm notebook: total cost ÷ crates produced = cost per crate, then
// average selling price − cost per crate = profit per crate.
//
// Where each cost comes from:
//  - Feed: Feed Log entries with a price (bags used × price per bag). If the
//    month has none, Feed expenses are used instead.
//  - Medicine and vaccines: health records with a cost (the share of stock
//    used). If the month has none, Medication expenses are used instead.
//  - Everything else: expenses. An expense charged to a flock counts in
//    full for that flock; a shared expense (no flock) is split between flocks
//    by their share of the eggs produced that month.

const EGGS = r => (Number(r.crates) || 0) * 30 + (Number(r.pieces) || 0)
const FEED = 'Feed'
const MEDICINE = ['Medication', 'Veterinary']

export function buildCostSheet({ flockIds, flocks, production, sales, expenses, healthRecords, feedLog, bagKg = 25, includeShared = true }) {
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
    if (isShared && !includeShared) return
    const portion = isShared && !everyFlockSelected ? share : 1
    lines.push({
      group, label, date,
      fullAmount: amount,
      amount: amount * portion,
      shared: isShared && !everyFlockSelected,
      flock: flockId != null ? nameOf(Number(flockId)) : null,
    })
  }

  const pricedFeed = feedLog.filter(f => Number(f.cost_per_kg) > 0 && Number(f.quantity_kg) > 0)
  const feedFromLog = pricedFeed.length > 0
  const medicineUses = healthRecords.filter(h => Number(h.cost) > 0)
  const medicineFromRecords = medicineUses.length > 0

  if (feedFromLog) {
    for (const f of pricedFeed) {
      const bags = Number(f.quantity_kg) / bagKg
      const perBag = Number(f.cost_per_kg) * bagKg
      add('Feed', `${round1(bags)} bags of ${f.feed_type || 'feed'} @ ${naira(perBag)}`, Number(f.quantity_kg) * Number(f.cost_per_kg), f.flock_id, f.date)
    }
  }
  if (medicineFromRecords) {
    for (const h of medicineUses) add('Medicine & vaccines', h.name || h.record_type, Number(h.cost), h.flock_id, h.date)
  }
  for (const e of expenses) {
    const isFeed = e.category === FEED
    const isMedicine = MEDICINE.includes(e.category)
    if (isFeed && feedFromLog) continue
    if (isMedicine && medicineFromRecords) continue
    const group = isFeed ? 'Feed' : isMedicine ? 'Medicine & vaccines' : 'Other costs'
    add(group, e.description || e.category, Number(e.amount), e.flock_id ?? null, e.date)
  }

  const totalCost = lines.reduce((a, l) => a + l.amount, 0)
  const cratesProduced = ourEggs / 30

  // Average selling price of eggs sold from the selected flocks
  let soldEggs = 0, soldValue = 0
  for (const s of sales) {
    if (!selected.has(Number(s.flock_id))) continue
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
    share, everyFlockSelected, feedFromLog, medicineFromRecords,
  }
}

const round1 = n => Math.round(n * 10) / 10
const naira = n => '₦' + Math.round(n).toLocaleString('en-NG')
