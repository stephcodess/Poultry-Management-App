import React, { useEffect, useState, useCallback } from 'react'
import { supabase } from '../supabaseClient'
import { useMonth } from '../utils/MonthContext'
import { useAuth } from '../utils/AuthContext'
import { formatDate, formatCurrency, toMonthYear } from '../utils/format'
import Modal from '../components/common/Modal'
import Button from '../components/common/Button'
import FormField from '../components/common/FormField'
import styles from './HealthRecords.module.css'
import dayjs from 'dayjs'
import {
  MEDICINE_UNITS, percentUsedByPurchase, percentLeft, quantityForPercent, percentForQuantity,
  costForPercent, unitPrice, describeQuantity,
} from '../utils/medicine'

const RECORD_TYPES = ['Vaccination', 'Medication', 'Deworming', 'Vitamin Supplement', 'Vet Visit', 'Other']

const EMPTY_FORM = {
  date: dayjs().format('YYYY-MM-DD'),
  flock_id: '',
  record_type: 'Vaccination',
  name: '',
  dosage: '',
  administered_by: '',
  cost: '',
  next_due_date: '',
  notes: '',
  purchase_id: '',
  percent_used: '',
}

const EMPTY_PURCHASE = {
  date: dayjs().format('YYYY-MM-DD'),
  name: '',
  record_type: 'Vaccination',
  quantity: '',
  unit: 'bottle',
  amount: '',
  supplier: '',
  notes: '',
  payment_method: 'Cash',
  add_expense: true,
}

function Input({ type = 'text', value, onChange, ...props }) {
  return (
    <input type={type} value={value} onChange={onChange} {...props}
      style={{ width: '100%', boxSizing: 'border-box', border: '1.5px solid var(--color-border)', borderRadius: 'var(--radius-sm)', padding: '10px 12px', fontSize: 15, outline: 'none', fontFamily: 'var(--font)', background: 'var(--color-surface)', color: 'var(--color-text)', ...props.style }} />
  )
}

function Sel({ value, onChange, children, ...props }) {
  return (
    <select value={value} onChange={onChange} {...props}
      style={{ width: '100%', boxSizing: 'border-box', border: '1.5px solid var(--color-border)', borderRadius: 'var(--radius-sm)', padding: '10px 12px', fontSize: 15, outline: 'none', fontFamily: 'var(--font)', background: 'var(--color-surface)', color: 'var(--color-text)', cursor: 'pointer', ...props.style }}
    >{children}</select>
  )
}

function daysUntil(dateStr) {
  const diff = dayjs(dateStr).diff(dayjs().startOf('day'), 'day')
  if (diff === 0) return 'Today'
  if (diff === 1) return 'Tomorrow'
  if (diff < 0) return `${Math.abs(diff)}d overdue`
  return `In ${diff} days`
}

function urgencyColor(dateStr) {
  const diff = dayjs(dateStr).diff(dayjs().startOf('day'), 'day')
  if (diff <= 3) return '#dc2626'
  if (diff <= 7) return '#d97706'
  return '#16a34a'
}

export default function HealthRecords() {
  const { monthYear } = useMonth()
  const { can } = useAuth()

  const [records, setRecords] = useState([])
  const [upcoming, setUpcoming] = useState([])
  const [flocks, setFlocks] = useState([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)

  const [showModal, setShowModal] = useState(false)
  const [editRecord, setEditRecord] = useState(null)
  const [form, setForm] = useState(EMPTY_FORM)

  const [purchases, setPurchases] = useState([])
  const [usages, setUsages] = useState([])
  const [stockReady, setStockReady] = useState(true)
  const [showPurchase, setShowPurchase] = useState(false)
  const [editPurchase, setEditPurchase] = useState(null)
  const [pform, setPform] = useState(EMPTY_PURCHASE)

  const [filterFlock, setFilterFlock] = useState('')
  const [filterType, setFilterType] = useState('')
  const [filterDateFrom, setFilterDateFrom] = useState('')
  const [filterDateTo, setFilterDateTo] = useState('')

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const today = dayjs().format('YYYY-MM-DD')
      const in30 = dayjs().add(30, 'day').format('YYYY-MM-DD')
      const [recRes, upRes, fkRes, purRes, useRes] = await Promise.all([
        supabase.from('health_records').select('*, flocks(name, color)').eq('month_year', monthYear).order('date', { ascending: false }),
        supabase.from('health_records').select('*, flocks(name, color)').gte('next_due_date', today).lte('next_due_date', in30).order('next_due_date'),
        supabase.from('flocks').select('*').neq('is_active', 0).order('name'),
        supabase.from('medicine_purchases').select('*').order('date', { ascending: false }),
        supabase.from('health_records').select('id, purchase_id, percent_used').not('purchase_id', 'is', null),
      ])
      // Both fail until supabase-flock-costing.sql has been run
      setStockReady(!purRes.error && !useRes.error)
      setPurchases(purRes.data || [])
      setUsages(useRes.data || [])
      setRecords(recRes.data || [])
      setUpcoming(upRes.data || [])
      setFlocks(fkRes.data || [])
    } finally { setLoading(false) }
  }, [monthYear])

  useEffect(() => { load() }, [load])

  const totalCost = records.reduce((s, r) => s + (r.cost || 0), 0)

  const hasFilters = filterFlock || filterType || filterDateFrom || filterDateTo
  const filtered = records.filter(r => {
    if (filterFlock && String(r.flock_id) !== filterFlock) return false
    if (filterType && r.record_type !== filterType) return false
    if (filterDateFrom && r.date < filterDateFrom) return false
    if (filterDateTo && r.date > filterDateTo) return false
    return true
  })

  function openAdd() {
    setEditRecord(null)
    setForm({ ...EMPTY_FORM, date: dayjs().format('YYYY-MM-DD'), flock_id: flocks[0]?.id || '' })
    setShowModal(true)
  }

  function openEdit(row) {
    setEditRecord(row)
    setForm({
      date: row.date, flock_id: row.flock_id, record_type: row.record_type,
      name: row.name || '', dosage: row.dosage || '', administered_by: row.administered_by || '',
      cost: row.cost != null ? String(row.cost) : '', next_due_date: row.next_due_date || '',
      notes: row.notes || '',
      purchase_id: row.purchase_id ? String(row.purchase_id) : '',
      percent_used: row.percent_used != null ? String(row.percent_used) : '',
    })
    setShowModal(true)
  }

  // ── Stock helpers ──────────────────────────────────────────
  const usedAll = percentUsedByPurchase(usages)
  const usedExcludingThis = percentUsedByPurchase(usages, editRecord?.id)
  const selectedPurchase = purchases.find(p => String(p.id) === String(form.purchase_id)) || null
  const availablePct = selectedPurchase ? percentLeft(selectedPurchase, usedExcludingThis) : 0
  const stockToShow = purchases.filter(p => percentLeft(p, usedAll) > 0 || p.month_year === monthYear)

  function pickPurchase(id) {
    const p = purchases.find(x => String(x.id) === String(id))
    setForm(f => ({
      ...f,
      purchase_id: id,
      name: p ? p.name : f.name,
      record_type: p ? p.record_type : f.record_type,
      percent_used: p ? f.percent_used : '',
      cost: p && f.percent_used ? String(costForPercent(p, f.percent_used)) : (p ? '' : f.cost),
    }))
  }

  function setPercent(pct) {
    setForm(f => ({ ...f, percent_used: pct, cost: selectedPurchase && pct !== '' ? String(costForPercent(selectedPurchase, pct)) : f.cost }))
  }

  function setQuantityUsed(qty) {
    if (!selectedPurchase) return
    setPercent(qty === '' ? '' : String(percentForQuantity(selectedPurchase, qty)))
  }

  // ── Purchases ──────────────────────────────────────────────
  function openAddPurchase() {
    setEditPurchase(null)
    setPform({ ...EMPTY_PURCHASE, date: dayjs().format('YYYY-MM-DD') })
    setShowPurchase(true)
  }

  function openEditPurchase(p) {
    setEditPurchase(p)
    setPform({
      date: p.date, name: p.name, record_type: p.record_type, quantity: String(p.quantity ?? ''),
      unit: p.unit || 'bottle', amount: String(p.amount ?? ''), supplier: p.supplier || '',
      notes: p.notes || '', payment_method: 'Cash', add_expense: false,
    })
    setShowPurchase(true)
  }

  async function handleSavePurchase(e) {
    e?.preventDefault()
    if (!pform.name.trim()) { alert('Enter the name of the medicine or vaccine.'); return }
    if (!(Number(pform.quantity) > 0)) { alert('Enter the quantity bought.'); return }
    if (!(Number(pform.amount) >= 0) || pform.amount === '') { alert('Enter the amount spent.'); return }
    setSaving(true)
    try {
      const qty = Number(pform.quantity), amount = Number(pform.amount)
      const data = {
        date: pform.date, month_year: toMonthYear(pform.date), name: pform.name.trim(),
        record_type: pform.record_type, quantity: qty, unit: pform.unit, amount,
        supplier: pform.supplier || null, notes: pform.notes || null,
      }
      const expenseText = `${describeQuantity(qty, pform.unit)} ${data.name}`
      if (editPurchase) {
        const { error } = await supabase.from('medicine_purchases').update(data).eq('id', editPurchase.id)
        if (error) { alert('Failed to save: ' + error.message); return }
        if (editPurchase.expense_id) {
          const { error: expErr } = await supabase.from('expenses')
            .update({ date: data.date, month_year: data.month_year, amount, description: expenseText })
            .eq('id', editPurchase.expense_id)
          if (expErr) alert('The purchase was saved, but its expense could not be updated: ' + expErr.message)
        }
      } else {
        let expenseId = null
        if (pform.add_expense) {
          const { data: exp, error: expErr } = await supabase.from('expenses').insert({
            date: data.date, month_year: data.month_year, category: 'Medication',
            description: expenseText, payment_method: pform.payment_method, amount,
          }).select('id').single()
          if (expErr) { alert('Failed to save the expense: ' + expErr.message); return }
          expenseId = exp.id
        }
        const { error } = await supabase.from('medicine_purchases').insert({ id: Date.now(), ...data, expense_id: expenseId })
        if (error) {
          if (expenseId) await supabase.from('expenses').delete().eq('id', expenseId)
          alert('Failed to save: ' + error.message)
          return
        }
      }
      setShowPurchase(false)
      load()
    } finally { setSaving(false) }
  }

  async function handleDeletePurchase(p) {
    const uses = usages.filter(u => u.purchase_id === p.id).length
    const msg = [`Delete the purchase of ${describeQuantity(p.quantity, p.unit)} ${p.name}?`]
    if (p.expense_id) msg.push(`Its expense of ${formatCurrency(p.amount)} will be deleted too.`)
    if (uses) msg.push(`${uses} health record${uses > 1 ? 's' : ''} used it; they keep their cost.`)
    if (!confirm(msg.join('\n\n'))) return
    const { error } = await supabase.from('medicine_purchases').delete().eq('id', p.id)
    if (error) { alert('Failed to delete: ' + error.message); return }
    if (p.expense_id) await supabase.from('expenses').delete().eq('id', p.expense_id)
    load()
  }

  async function handleSubmit(e) {
    e.preventDefault()
    setSaving(true)
    try {
      const data = {
        date: form.date, month_year: toMonthYear(form.date),
        flock_id: form.flock_id ? Number(form.flock_id) : null,
        record_type: form.record_type, name: form.name || null,
        dosage: form.dosage || null, administered_by: form.administered_by || null,
        cost: form.cost ? Number(form.cost) : 0,
        next_due_date: form.next_due_date || null, notes: form.notes || null,
      }
      if (selectedPurchase) {
        const pct = Number(form.percent_used)
        if (!(pct > 0)) { alert('Enter how much of the stock was used.'); return }
        if (pct > availablePct + 0.001) { alert(`Only ${availablePct}% of this stock is left.`); return }
        data.purchase_id = selectedPurchase.id
        data.percent_used = pct
        data.cost = costForPercent(selectedPurchase, pct)
        if (!data.name) data.name = selectedPurchase.name
      } else if (editRecord?.purchase_id) {
        data.purchase_id = null
        data.percent_used = null
      }
      // Live table has no DEFAULT on id, so supply one
      const { error } = editRecord
        ? await supabase.from('health_records').update(data).eq('id', editRecord.id)
        : await supabase.from('health_records').insert({ id: Date.now(), ...data })
      if (error) { alert('Failed to save: ' + error.message); return }
      setShowModal(false)
      load()
    } finally { setSaving(false) }
  }

  async function handleDelete(id) {
    if (!confirm('Delete this health record?')) return
    await supabase.from('health_records').delete().eq('id', id)
    load()
  }

  if (loading) return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 10, padding: '60px 24px', color: 'var(--color-text-secondary)', fontSize: 14 }}>
      <div style={{ width: 20, height: 20, border: '2px solid #e5e7eb', borderTopColor: '#2563eb', borderRadius: '50%', animation: 'spin 0.7s linear infinite' }} />
      <span>Loading health records…</span>
    </div>
  )

  return (
    <div className={styles.page}>
      {/* Upcoming due dates */}
      {upcoming.length > 0 && (
        <div className={styles.upcomingSection}>
          <div className={styles.upcomingTitle}>⏰ Upcoming Due Dates ({upcoming.length})</div>
          {upcoming.map(r => {
            const color = urgencyColor(r.next_due_date)
            const fk = r.flocks
            return (
              <div key={r.id} className={styles.upcomingItem} style={{ borderLeftColor: color }}>
                <div className={styles.upcomingLeft}>
                  <div style={{ fontWeight: 600, fontSize: 14 }}>{r.name || r.record_type}</div>
                  <div style={{ fontSize: 12, color: '#64748b' }}>{fk?.name || 'All Flocks'} · {r.record_type}</div>
                </div>
                <div className={styles.upcomingDue} style={{ color }}>{daysUntil(r.next_due_date)}</div>
              </div>
            )
          })}
        </div>
      )}

      {/* Medicine & vaccine stock */}
      <div className={styles.stockSection}>
        <div className={styles.stockHead}>
          <div>
            <div className={styles.stockTitle}>💊 Medicine &amp; Vaccine Stock</div>
            <div className={styles.stockSub}>What was bought, how much has been used and what is left</div>
          </div>
          {can('write') && stockReady && <Button size="sm" onClick={openAddPurchase}>+ Record Purchase</Button>}
        </div>
        {!stockReady ? (
          <div className={styles.warnBox}>
            Stock tracking needs a one-time database update. Run <strong>supabase-flock-costing.sql</strong> in the Supabase SQL editor, then reload this page.
          </div>
        ) : stockToShow.length === 0 ? (
          <div className={styles.stockSub}>No medicine or vaccine in stock. Use “Record Purchase” when you buy some.</div>
        ) : (
          <div className={styles.stockTableWrap}>
            <table className={styles.stockTable}>
              <thead>
                <tr>
                  <th>Item</th><th>Bought</th><th className={styles.num}>Quantity</th><th className={styles.num}>Amount</th>
                  <th>Used</th><th className={styles.num}>Left</th><th className={styles.num}>Value left</th>{can('write') && <th />}
                </tr>
              </thead>
              <tbody>
                {stockToShow.map(p => {
                  const left = percentLeft(p, usedAll)
                  return (
                    <tr key={p.id}>
                      <td><strong>{p.name}</strong><div className={styles.stockSub}>{p.record_type}{p.supplier ? ` · ${p.supplier}` : ''}</div></td>
                      <td>{formatDate(p.date)}</td>
                      <td className={styles.num}>{describeQuantity(p.quantity, p.unit)}<div className={styles.stockSub}>{formatCurrency(unitPrice(p))} each</div></td>
                      <td className={styles.num}>{formatCurrency(p.amount)}</td>
                      <td>
                        <div className={styles.usedBar}><div className={styles.usedFill} style={{ width: `${100 - left}%` }} /></div>
                        <div className={styles.stockSub}>{Math.round((100 - left) * 100) / 100}% used</div>
                      </td>
                      <td className={styles.num}>{describeQuantity(quantityForPercent(p, left), p.unit)}<div className={styles.stockSub}>{left}%</div></td>
                      <td className={styles.num}>{formatCurrency(costForPercent(p, left))}</td>
                      {can('write') && (
                        <td className={styles.num}>
                          <div style={{ display: 'flex', gap: 6, justifyContent: 'flex-end' }}>
                            <Button size="sm" variant="secondary" onClick={() => openEditPurchase(p)}>Edit</Button>
                            <Button size="sm" variant="danger" onClick={() => handleDeletePurchase(p)}>Del</Button>
                          </div>
                        </td>
                      )}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Stats */}
      <div className={styles.statsRow}>
        <div className={styles.statCard}>
          <div className={styles.statLabel}>Total Health Cost</div>
          <div className={styles.statValue} style={{ color: '#dc2626' }}>{formatCurrency(totalCost)}</div>
          <div className={styles.statSub}>{records.length} records this month</div>
        </div>
        {RECORD_TYPES.map(type => {
          const count = records.filter(r => r.record_type === type).length
          if (count === 0) return null
          return (
            <div key={type} className={styles.statCard}>
              <div className={styles.statLabel}>{type}</div>
              <div className={styles.statValue}>{count}</div>
              <div className={styles.statSub}>records</div>
            </div>
          )
        })}
      </div>

      {/* Toolbar + Filters */}
      <div className={styles.toolbar}>
        {can('write') && <Button onClick={openAdd}>+ Add Health Record</Button>}
        {hasFilters && <button className={styles.clearBtn} onClick={() => { setFilterFlock(''); setFilterType(''); setFilterDateFrom(''); setFilterDateTo('') }}>✕ Clear Filters</button>}
      </div>

      <div className={styles.filterBar}>
        <div className={styles.filterGroup}>
          <label className={styles.filterLabel}>Flock</label>
          <select className={styles.filterInput} value={filterFlock} onChange={e => setFilterFlock(e.target.value)}>
            <option value="">All Flocks</option>
            {flocks.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
        </div>
        <div className={styles.filterGroup}>
          <label className={styles.filterLabel}>Type</label>
          <select className={styles.filterInput} value={filterType} onChange={e => setFilterType(e.target.value)}>
            <option value="">All Types</option>
            {RECORD_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
          </select>
        </div>
        <div className={styles.filterGroup}>
          <label className={styles.filterLabel}>From</label>
          <input type="date" className={styles.filterInput} value={filterDateFrom} onChange={e => setFilterDateFrom(e.target.value)} />
        </div>
        <div className={styles.filterGroup}>
          <label className={styles.filterLabel}>To</label>
          <input type="date" className={styles.filterInput} value={filterDateTo} onChange={e => setFilterDateTo(e.target.value)} />
        </div>
      </div>

      {/* Records */}
      <div className={styles.tableWrapper}>
        {filtered.length === 0
          ? <div className={styles.empty}>{hasFilters ? 'No records match the filters.' : 'No health records for this month.'}</div>
          : filtered.map(row => {
            const fk = row.flocks
            const color = row.next_due_date ? urgencyColor(row.next_due_date) : null
            return (
              <div key={row.id} className={styles.recordCard}>
                <div className={styles.recordCardTop}>
                  <div className={styles.recordCardLeft}>
                    <span className={styles.typeBadge}>{row.record_type}</span>
                    <span style={{ fontSize: 13, color: 'var(--color-text-secondary)' }}>{formatDate(row.date)}</span>
                    {fk && <span className={styles.flockBadge} style={{ borderColor: fk.color || '#e2e8f0', color: fk.color || '#475569', background: (fk.color || '#475569') + '18' }}>{fk.name}</span>}
                  </div>
                  <div className={styles.recordCardRight}>
                    {row.cost != null && <span className={styles.costCell}>{formatCurrency(row.cost)}</span>}
                    {row.next_due_date && <span style={{ fontSize: 12, fontWeight: 600, color }}>{daysUntil(row.next_due_date)}</span>}
                    {can('write') && (
                      <div style={{ display: 'flex', gap: 6 }}>
                        <Button size="sm" variant="secondary" onClick={() => openEdit(row)}>Edit</Button>
                        <Button size="sm" variant="danger" onClick={() => handleDelete(row.id)}>Del</Button>
                      </div>
                    )}
                  </div>
                </div>
                <div className={styles.recordDetails}>
                  {row.name && <strong>{row.name}</strong>}
                  {row.dosage && <> · {row.dosage}</>}
                  {row.administered_by && <> · by {row.administered_by}</>}
                  {row.purchase_id && (() => {
                    const p = purchases.find(x => x.id === row.purchase_id)
                    return p ? <> · used {describeQuantity(quantityForPercent(p, row.percent_used), p.unit)} ({Number(row.percent_used)}% of {describeQuantity(p.quantity, p.unit)} bought {formatDate(p.date)})</> : <> · {Number(row.percent_used)}% of stock</>
                  })()}
                  {row.next_due_date && <> · Next: {formatDate(row.next_due_date)}</>}
                </div>
                {row.notes && <div style={{ fontSize: 12, color: 'var(--color-text-secondary)' }}>{row.notes}</div>}
              </div>
            )
          })
        }
      </div>

      {/* Modal */}
      {showModal && (
        <Modal title={editRecord ? 'Edit Health Record' : 'Add Health Record'} onClose={() => setShowModal(false)}
          footer={<><Button variant="secondary" onClick={() => setShowModal(false)}>Cancel</Button><Button onClick={handleSubmit} disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button></>}
        >
          <form onSubmit={handleSubmit} className={styles.form}>
            <div className={styles.formGrid}>
              <FormField label="Date">
                <Input type="date" value={form.date} onChange={e => setForm(f => ({ ...f, date: e.target.value }))} required />
              </FormField>
              <FormField label="Flock">
                <Sel value={form.flock_id} onChange={e => setForm(f => ({ ...f, flock_id: e.target.value }))}>
                  <option value="">All Flocks</option>
                  {flocks.map(fk => <option key={fk.id} value={fk.id}>{fk.name}</option>)}
                </Sel>
              </FormField>
              <FormField label="Record Type">
                <Sel value={form.record_type} onChange={e => setForm(f => ({ ...f, record_type: e.target.value }))}>
                  {RECORD_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
                </Sel>
              </FormField>
              {stockReady && (
                <FormField label="Take from stock" hint="Pick a purchase to work out the cost from what was used">
                  <Sel value={form.purchase_id} onChange={e => pickPurchase(e.target.value)}>
                    <option value="">Not from stock</option>
                    {purchases.filter(p => percentLeft(p, usedExcludingThis) > 0 || String(p.id) === String(form.purchase_id)).map(p => (
                      <option key={p.id} value={String(p.id)}>
                        {p.name} · bought {formatDate(p.date)} · {percentLeft(p, usedExcludingThis)}% left
                      </option>
                    ))}
                  </Sel>
                </FormField>
              )}
              {selectedPurchase && (
                <>
                  <FormField label={`Quantity used (${selectedPurchase.unit}s)`}>
                    <Input type="number" min="0" step="any"
                      value={form.percent_used === '' ? '' : String(quantityForPercent(selectedPurchase, form.percent_used))}
                      onChange={e => setQuantityUsed(e.target.value)} placeholder={`of ${selectedPurchase.quantity}`} />
                  </FormField>
                  <FormField label="Percentage of purchase used (%)" hint={`${availablePct}% left`}>
                    <Input type="number" min="0" max={availablePct} step="any" value={form.percent_used} onChange={e => setPercent(e.target.value)} placeholder="e.g. 25" />
                  </FormField>
                </>
              )}
              <FormField label="Product / Name">
                <Input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} placeholder="e.g. Newcastle vaccine" />
              </FormField>
              <FormField label="Dosage">
                <Input value={form.dosage} onChange={e => setForm(f => ({ ...f, dosage: e.target.value }))} placeholder="e.g. 2ml per bird" />
              </FormField>
              <FormField label="Administered By">
                <Input value={form.administered_by} onChange={e => setForm(f => ({ ...f, administered_by: e.target.value }))} placeholder="Vet or staff name" />
              </FormField>
              <FormField label="Cost (₦)" hint={selectedPurchase ? 'Worked out from the percentage used' : undefined}>
                <Input type="number" min="0" step="0.01" value={form.cost} readOnly={!!selectedPurchase}
                  onChange={e => setForm(f => ({ ...f, cost: e.target.value }))} placeholder="0"
                  style={selectedPurchase ? { background: '#f5f3ff' } : undefined} />
              </FormField>
              <FormField label="Next Due Date">
                <Input type="date" value={form.next_due_date} onChange={e => setForm(f => ({ ...f, next_due_date: e.target.value }))} />
              </FormField>
            </div>
            {selectedPurchase && form.percent_used !== '' && (
              <div className={styles.calcBox}>
                {form.percent_used}% of {describeQuantity(selectedPurchase.quantity, selectedPurchase.unit)} = {describeQuantity(quantityForPercent(selectedPurchase, form.percent_used), selectedPurchase.unit)} used
                {' · '}{form.percent_used}% × {formatCurrency(selectedPurchase.amount)} = <strong>{formatCurrency(costForPercent(selectedPurchase, form.percent_used))}</strong>
              </div>
            )}
            <FormField label="Notes">
              <Input value={form.notes} onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} placeholder="Optional notes" />
            </FormField>
          </form>
        </Modal>
      )}

      {/* Purchase modal */}
      {showPurchase && (
        <Modal title={editPurchase ? 'Edit Purchase' : 'Record Medicine / Vaccine Purchase'} onClose={() => setShowPurchase(false)}
          footer={<><Button variant="secondary" onClick={() => setShowPurchase(false)}>Cancel</Button><Button onClick={handleSavePurchase} disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button></>}
        >
          <form onSubmit={handleSavePurchase} className={styles.form}>
            <div className={styles.formGrid}>
              <FormField label="Date bought">
                <Input type="date" value={pform.date} onChange={e => setPform(f => ({ ...f, date: e.target.value }))} required />
              </FormField>
              <FormField label="Type">
                <Sel value={pform.record_type} onChange={e => setPform(f => ({ ...f, record_type: e.target.value }))}>
                  {RECORD_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
                </Sel>
              </FormField>
              <FormField label="Medicine / vaccine name">
                <Input value={pform.name} onChange={e => setPform(f => ({ ...f, name: e.target.value }))} placeholder="e.g. Lasota" required />
              </FormField>
              <FormField label="Supplier">
                <Input value={pform.supplier} onChange={e => setPform(f => ({ ...f, supplier: e.target.value }))} placeholder="Optional" />
              </FormField>
              <FormField label="Quantity bought">
                <Input type="number" min="0" step="any" value={pform.quantity} onChange={e => setPform(f => ({ ...f, quantity: e.target.value }))} placeholder="e.g. 4" required />
              </FormField>
              <FormField label="Unit">
                <Sel value={pform.unit} onChange={e => setPform(f => ({ ...f, unit: e.target.value }))}>
                  {MEDICINE_UNITS.map(u => <option key={u} value={u}>{u}</option>)}
                </Sel>
              </FormField>
              <FormField label="Amount spent (₦)">
                <Input type="number" min="0" step="0.01" value={pform.amount} onChange={e => setPform(f => ({ ...f, amount: e.target.value }))} placeholder="e.g. 10000" required />
              </FormField>
              {!editPurchase && pform.add_expense && (
                <FormField label="Payment method">
                  <Sel value={pform.payment_method} onChange={e => setPform(f => ({ ...f, payment_method: e.target.value }))}>
                    {['Cash', 'Transfer', 'POS', 'Cheque'].map(m => <option key={m} value={m}>{m}</option>)}
                  </Sel>
                </FormField>
              )}
            </div>
            {Number(pform.quantity) > 0 && pform.amount !== '' && (
              <div className={styles.calcBox}>
                {formatCurrency(Number(pform.amount))} ÷ {describeQuantity(pform.quantity, pform.unit)} = <strong>{formatCurrency(Number(pform.amount) / Number(pform.quantity))}</strong> per {pform.unit}
              </div>
            )}
            {!editPurchase && (
              <label className={styles.checkRow}>
                <input type="checkbox" checked={pform.add_expense} onChange={e => setPform(f => ({ ...f, add_expense: e.target.checked }))} />
                Also record this in Expenses (Medication). Untick if the expense is already recorded.
              </label>
            )}
            {editPurchase?.expense_id && <div className={styles.stockSub}>Its expense in Expenses will be updated to match.</div>}
            <FormField label="Notes">
              <Input value={pform.notes} onChange={e => setPform(f => ({ ...f, notes: e.target.value }))} placeholder="Optional notes" />
            </FormField>
          </form>
        </Modal>
      )}
    </div>
  )
}
