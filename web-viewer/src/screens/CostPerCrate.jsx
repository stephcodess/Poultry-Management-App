import React, { useEffect, useMemo, useState } from 'react'
import { supabase } from '../supabaseClient'
import { useMonth } from '../utils/MonthContext'
import { formatCurrency, formatMonthYear } from '../utils/format'
import { buildCostSheet } from '../utils/costing'
import s from './CostPerCrate.module.css'

const GROUPS = ['Feed', 'Medicine & vaccines', 'Other costs']
const crates = n => (Math.round(n * 10) / 10).toLocaleString('en-NG')

export default function CostPerCrate() {
  const { monthYear } = useMonth()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [flockIds, setFlockIds] = useState(null)
  const [includeShared, setIncludeShared] = useState(true)

  useEffect(() => {
    let cancelled = false
    setData(null); setError('')
    const q = table => supabase.from(table).select('*').eq('month_year', monthYear)
    Promise.all([
      supabase.from('flocks').select('id, name, is_active').order('name'),
      q('production'), q('sales'), q('expenses'), q('health_records'), q('feed_log'),
      supabase.from('app_settings').select('value').eq('key', 'feed_bag_kg').maybeSingle(),
    ]).then(([fk, prod, sales, exp, health, feed, bag]) => {
      if (cancelled) return
      const failed = [fk, prod, sales, exp].find(r => r.error)
      if (failed) { setError(failed.error.message); return }
      const producing = new Set((prod.data || []).map(p => p.flock_id))
      const flocks = (fk.data || []).filter(f => f.is_active !== 0 || producing.has(f.id))
      setData({
        flocks,
        production: prod.data || [], sales: sales.data || [], expenses: exp.data || [],
        healthRecords: health.data || [], feedLog: feed.data || [],
        bagKg: Number(bag.data?.value) || 25,
      })
      setFlockIds(ids => ids ?? flocks.filter(f => producing.has(f.id)).map(f => f.id))
    }).catch(e => { if (!cancelled) setError(e.message || 'Could not load the figures.') })
    return () => { cancelled = true }
  }, [monthYear])

  const sheet = useMemo(() => (data && flockIds ? buildCostSheet({ ...data, flockIds, includeShared }) : null), [data, flockIds, includeShared])

  function toggle(id) {
    setFlockIds(ids => ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id])
  }

  const groupName = data && flockIds
    ? (flockIds.length === 0 ? 'No flock selected'
      : flockIds.length === data.flocks.length ? 'All flocks'
      : data.flocks.filter(f => flockIds.includes(f.id)).map(f => f.name).join(' & '))
    : ''

  return (
    <div className={s.page}>
      <div className={s.toolbar}>
        <div className={s.flockPicker}>
          <span className={s.pickerLabel}>Flocks</span>
          {data?.flocks.map(f => (
            <label key={f.id} className={`${s.chip} ${flockIds?.includes(f.id) ? s.chipOn : ''}`}>
              <input type="checkbox" checked={!!flockIds?.includes(f.id)} onChange={() => toggle(f.id)} />
              {f.name}
            </label>
          ))}
        </div>
        <label className={s.sharedToggle}>
          <input type="checkbox" checked={includeShared} onChange={e => setIncludeShared(e.target.checked)} />
          Include shared costs
        </label>
        <button type="button" className={s.printBtn} onClick={() => window.print()}>Print</button>
      </div>

      {error && <div className={s.error}>{error}</div>}
      {!data && !error && <div className={s.muted}>Loading…</div>}

      {sheet && (
        <div className={s.sheet}>
          <h2 className={s.heading}>{groupName}</h2>
          <div className={s.subheading}>Cost per crate · {formatMonthYear(monthYear)}</div>

          {sheet.lines.length === 0 ? (
            <div className={s.muted}>No costs recorded for these flocks this month.</div>
          ) : (
            <table className={s.items}>
              <tbody>
                {GROUPS.map(g => {
                  const rows = sheet.lines.filter(l => l.group === g)
                  if (!rows.length) return null
                  return (
                    <React.Fragment key={g}>
                      <tr className={s.groupRow}><td colSpan={2}>{g}</td></tr>
                      {rows.map((l, i) => (
                        <tr key={g + i}>
                          <td>
                            {l.label}
                            {l.shared && <span className={s.tag}>shared {Math.round(sheet.share * 100)}% of {formatCurrency(l.fullAmount)}</span>}
                            {l.flock && data.flocks.length > 1 && flockIds.length > 1 && <span className={s.tagFlock}>{l.flock}</span>}
                          </td>
                          <td className={s.num}>{formatCurrency(Math.round(l.amount))}</td>
                        </tr>
                      ))}
                    </React.Fragment>
                  )
                })}
                <tr className={s.totalRow}>
                  <td>Total</td>
                  <td className={s.num}>{formatCurrency(Math.round(sheet.totalCost))}</td>
                </tr>
              </tbody>
            </table>
          )}

          <div className={s.calc}>
            <CalcLine
              left={<>{formatCurrency(Math.round(sheet.totalCost))} ÷ {crates(sheet.cratesProduced)} crates produced</>}
              right={formatCurrency(sheet.costPerCrate)} label="Cost per crate" />
            <CalcLine
              left={<>{formatCurrency(sheet.avgPrice)} average selling price − {formatCurrency(sheet.costPerCrate)}</>}
              right={signed(sheet.profitPerCrate)} label={sheet.profitPerCrate < 0 ? 'Loss per crate' : 'Profit per crate'}
              tone={sheet.profitPerCrate < 0 ? 'bad' : 'good'} />
            <CalcLine
              left={<>{signed(sheet.profitPerCrate)} × {crates(sheet.cratesProduced)} crates</>}
              right={signed(sheet.profit)} label={sheet.profit < 0 ? 'Loss for the month' : 'Profit for the month'}
              tone={sheet.profit < 0 ? 'bad' : 'good'} big />
          </div>

          <ul className={s.notes}>
            <li>Crates produced come from Production; the average selling price is from {crates(sheet.cratesSold)} crates these flocks sold this month ({formatCurrency(Math.round(sheet.soldValue))}).</li>
            <li>Feed: {sheet.feedFromLog ? 'bags used from the Feed Log, at the price per bag entered.' : 'Feed expenses (no Feed Log entries with a price this month).'}</li>
            <li>Medicine &amp; vaccines: {sheet.medicineFromRecords ? 'the cost of what was used, from Health Records.' : 'Medication expenses (no Health Records with a cost this month).'}</li>
            {!sheet.everyFlockSelected && includeShared && (
              <li>Shared costs (expenses not charged to a flock) are split by eggs produced: these flocks laid {Math.round(sheet.share * 100)}% of this month’s eggs.</li>
            )}
          </ul>
        </div>
      )}
    </div>
  )
}

function signed(n) {
  return n < 0 ? '−' + formatCurrency(-n) : formatCurrency(n)
}

function CalcLine({ left, right, label, tone, big }) {
  return (
    <div className={`${s.calcLine} ${big ? s.calcBig : ''}`}>
      <div className={s.calcLabel}>{label}</div>
      <div className={s.calcExpr}>{left} = <strong className={tone === 'bad' ? s.bad : tone === 'good' ? s.good : ''}>{right}</strong></div>
    </div>
  )
}
