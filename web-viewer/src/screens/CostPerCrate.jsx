import React, { useEffect, useMemo, useState } from 'react'
import { supabase } from '../supabaseClient'
import { useMonth } from '../utils/MonthContext'
import { formatCurrency, formatMonthYear } from '../utils/format'
import { buildCostSheet, parseStaffNames } from '../utils/costing'
import s from './CostPerCrate.module.css'

const GROUPS = ['Feed', 'Medicine & vaccines', 'Staff', 'Other costs']
const crates = n => (Math.round(n * 10) / 10).toLocaleString('en-NG')

export default function CostPerCrate() {
  const { monthYear } = useMonth()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [flockIds, setFlockIds] = useState(null)
  const [staffText, setStaffText] = useState('')
  const [staffSaved, setStaffSaved] = useState('')
  const [savedList, setSavedList] = useState(null)   // the farm's own cost list for this month + flocks
  const [useRecorded, setUseRecorded] = useState(false)
  const [draft, setDraft] = useState(null)           // list being edited
  const [savingList, setSavingList] = useState(false)

  useEffect(() => {
    let cancelled = false
    setData(null); setError('')
    const q = table => supabase.from(table).select('*').eq('month_year', monthYear)
    Promise.all([
      supabase.from('flocks').select('id, name, is_active').order('name'),
      q('production'), q('sales'), q('expenses'), q('health_records'), q('feed_log'),
      supabase.from('app_settings').select('value').eq('key', 'feed_bag_kg').maybeSingle(),
      supabase.from('app_settings').select('value').eq('key', 'staff_names').maybeSingle(),
      supabase.from('users').select('id, name'),
    ]).then(([fk, prod, sales, exp, health, feed, bag, staff, users]) => {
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
        users: users.data || [],
      })
      const names = parseStaffNames(staff.data?.value).join(', ')
      setStaffText(names); setStaffSaved(names)
      setFlockIds(ids => ids ?? flocks.filter(f => producing.has(f.id)).map(f => f.id))
    }).catch(e => { if (!cancelled) setError(e.message || 'Could not load the figures.') })
    return () => { cancelled = true }
  }, [monthYear])

  // The cost list is saved per month and per set of flocks
  const listKey = flockIds ? `cost_sheet:${monthYear}:${[...flockIds].sort((a, b) => a - b).join(',')}` : null
  useEffect(() => {
    if (!listKey) return
    let cancelled = false
    setSavedList(null); setDraft(null); setUseRecorded(false)
    supabase.from('app_settings').select('value').eq('key', listKey).maybeSingle().then(({ data: row }) => {
      if (cancelled || !row?.value) return
      try { setSavedList(JSON.parse(row.value)) } catch { /* ignore a damaged list */ }
    })
    return () => { cancelled = true }
  }, [listKey])

  const staffNames = useMemo(() => parseStaffNames(staffSaved), [staffSaved])
  const manualLines = draft || (savedList && !useRecorded ? savedList : null)
  const sheet = useMemo(() => (data && flockIds ? buildCostSheet({ ...data, flockIds, staffNames, manualLines }) : null), [data, flockIds, staffNames, manualLines])
  const recordedSheet = useMemo(() => (data && flockIds ? buildCostSheet({ ...data, flockIds, staffNames }) : null), [data, flockIds, staffNames])

  function startList() {
    if (savedList) { setDraft(savedList.map(l => ({ ...l }))); return }
    const fromRecords = (recordedSheet?.lines || []).map(l => ({ group: l.group, label: l.label, amount: Math.round(l.amount) }))
    setDraft(fromRecords.length ? fromRecords : [{ group: 'Feed', label: '', amount: '' }])
  }
  const editRow = (i, field, value) => setDraft(d => d.map((row, j) => j === i ? { ...row, [field]: value } : row))

  async function saveList() {
    const items = draft.filter(l => String(l.label).trim() || Number(l.amount))
      .map(l => ({ group: l.group, label: String(l.label).trim(), amount: Number(l.amount) || 0 }))
    setSavingList(true)
    const { error } = await supabase.from('app_settings').upsert({ key: listKey, value: JSON.stringify(items) }, { onConflict: 'key' })
    setSavingList(false)
    if (error) { alert('Could not save the cost list: ' + error.message); return }
    setSavedList(items); setDraft(null); setUseRecorded(false)
  }

  async function deleteList() {
    if (!confirm('Delete this cost list? The page will go back to using recorded expenses.')) return
    const { error } = await supabase.from('app_settings').delete().eq('key', listKey)
    if (error) { alert('Could not delete the cost list: ' + error.message); return }
    setSavedList(null); setDraft(null)
  }

  async function saveStaffNames() {
    const value = parseStaffNames(staffText).join(', ')
    const { error } = await supabase.from('app_settings').upsert({ key: 'staff_names', value }, { onConflict: 'key' })
    if (error) { alert('Could not save the staff list: ' + error.message); return }
    setStaffText(value); setStaffSaved(value)
  }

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
        <button type="button" className={s.printBtn} onClick={() => window.print()}>Print</button>
      </div>
      <div className={s.staffRow}>
        <label htmlFor="staff-names" className={s.pickerLabel}>Staff</label>
        <input id="staff-names" className={s.staffInput} value={staffText} onChange={e => setStaffText(e.target.value)}
          placeholder="Roheemat, Mummy Mary" onKeyDown={e => e.key === 'Enter' && saveStaffNames()} />
        {staffText !== staffSaved && <button type="button" className={s.printBtn} style={{ marginLeft: 0 }} onClick={saveStaffNames}>Save</button>}
        <span className={s.hint}>Names separated by commas. Expenses that mention them count as staff costs.</span>
      </div>

      {error && <div className={s.error}>{error}</div>}
      {!data && !error && <div className={s.muted}>Loading…</div>}

      {sheet && (
        <div className={s.sheet}>
          <h2 className={s.heading}>{groupName}</h2>
          <div className={s.subheading}>Cost per crate · {formatMonthYear(monthYear)}</div>

          <div className={s.columns}>
          <div className={s.costCol}>
          <div className={s.sourceBar}>
            {draft ? (
              <>
                <span className={s.hint}>Editing the cost list for {groupName}, {formatMonthYear(monthYear)}</span>
                <button type="button" className={s.smallBtn} onClick={() => setDraft(null)}>Cancel</button>
                <button type="button" className={`${s.smallBtn} ${s.primaryBtn}`} onClick={saveList} disabled={savingList}>{savingList ? 'Saving…' : 'Save list'}</button>
              </>
            ) : savedList ? (
              <>
                <span className={s.hint}>Costs:</span>
                <button type="button" className={`${s.smallBtn} ${!useRecorded ? s.smallOn : ''}`} onClick={() => setUseRecorded(false)}>Our cost list</button>
                <button type="button" className={`${s.smallBtn} ${useRecorded ? s.smallOn : ''}`} onClick={() => setUseRecorded(true)}>All recorded expenses</button>
                <button type="button" className={s.smallBtn} onClick={startList}>Edit list</button>
                <button type="button" className={s.smallBtn} onClick={deleteList}>Delete list</button>
              </>
            ) : (
              <>
                <span className={s.hint}>Costs come from recorded expenses.</span>
                <button type="button" className={s.smallBtn} onClick={startList}>Make our own cost list</button>
              </>
            )}
          </div>

          {draft && (
            <table className={s.editTable}>
              <tbody>
                {draft.map((row, i) => (
                  <tr key={i}>
                    <td>
                      <select value={row.group} onChange={e => editRow(i, 'group', e.target.value)}>
                        {GROUPS.map(g => <option key={g} value={g}>{g}</option>)}
                      </select>
                    </td>
                    <td><input value={row.label} onChange={e => editRow(i, 'label', e.target.value)} placeholder="e.g. 6 bags of feed @ 14,400" /></td>
                    <td><input type="number" min="0" step="any" value={row.amount} onChange={e => editRow(i, 'amount', e.target.value)} placeholder="₦" /></td>
                    <td><button type="button" className={s.smallBtn} onClick={() => setDraft(d => d.filter((_, j) => j !== i))} aria-label="Remove item">✕</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {draft && (
            <button type="button" className={s.smallBtn} style={{ marginBottom: 12 }}
              onClick={() => setDraft(d => [...d, { group: d[d.length - 1]?.group || 'Other costs', label: '', amount: '' }])}>+ Add item</button>
          )}

          {sheet.lines.length === 0 ? (
            <div className={s.muted}>
              No usage recorded for these flocks this month. Record feed given in the Feed Log (with the price per bag),
              medicine used in Health Records, and charge staff and running costs to the flock in Expenses,
              or use “Make our own cost list”.
            </div>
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

          </div>
          <div className={s.calcCol}>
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
            <li>Crates produced come from Production. The average selling price is for all eggs sold on the farm this month: {formatCurrency(Math.round(sheet.soldValue))} ÷ {crates(sheet.cratesSold)} crates.</li>
            {sheet.manual && <li>Costs are the farm's own list for these flocks and this month; recorded expenses are not used.</li>}
            {!sheet.manual && <>
              <li>Only what was used counts; anything bought but not used stays in the store. Feed and medicine purchases in Expenses are not counted directly.</li>
              <li>Feed: {sheet.feedRecords} Feed Log entr{sheet.feedRecords === 1 ? 'y' : 'ies'} (bags given × price per bag). Medicine &amp; vaccines: {sheet.medicineRecords} Health Record{sheet.medicineRecords === 1 ? '' : 's'} with a cost (share of stock used).</li>
              <li>Staff and running costs: expenses charged to these flocks in Expenses.{sheet.untaggedSpend > 0 && <> {formatCurrency(Math.round(sheet.untaggedSpend))} of other spending this month isn't charged to any flock, so it is not counted.</>}</li>
              {!sheet.everyFlockSelected && (
                <li>Feed or medicine recorded for all flocks is split by eggs produced: these flocks laid {Math.round(sheet.share * 100)}% of this month’s eggs.</li>
              )}
              {sheet.unpricedFeed > 0 && (
                <li className={s.warn}>{sheet.unpricedFeed} Feed Log entr{sheet.unpricedFeed === 1 ? 'y has' : 'ies have'} no price per bag, so {sheet.unpricedFeed === 1 ? 'it is' : 'they are'} not counted. Add the price in the Feed Log.</li>
              )}
            </>}
          </ul>
          </div>
          </div>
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
