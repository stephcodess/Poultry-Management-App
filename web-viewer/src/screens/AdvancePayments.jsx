import React, { useState } from 'react'
import { supabase } from '../supabaseClient'
import { formatDate, formatCurrency, formatEggs, toMonthYear, PAYMENT_METHODS } from '../utils/format'
import { advanceEggs, collectedEggs, remainingEggs } from '../utils/advances'
import Modal from '../components/common/Modal'
import Button from '../components/common/Button'
import FormField from '../components/common/FormField'
import styles from './Sales.module.css'
import dayjs from 'dayjs'

const inputStyle = {
  width: '100%', boxSizing: 'border-box',
  border: '1.5px solid var(--color-border)', borderRadius: 'var(--radius-sm)',
  padding: '10px 12px', fontSize: 15, outline: 'none',
  fontFamily: 'var(--font)', background: 'var(--color-surface)', color: 'var(--color-text)',
}
const today = () => dayjs().format('YYYY-MM-DD')
const toEggs = form => (Number(form.crates) || 0) * 30 + (Number(form.pieces) || 0)

export default function AdvancePayments({ advances, ready, prices, flocks, customers, canWrite, onChanged }) {
  const [form, setForm] = useState(null)        // add / edit a payment
  const [pickup, setPickup] = useState(null)    // record a collection
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState(null)

  if (!ready) return (
    <div className={styles.empty}>
      Advance payments need a one-time database setup. Run <strong>supabase-advance-payments.sql</strong> in the Supabase SQL Editor, then reload this page.
    </div>
  )

  const waiting = advances.filter(a => remainingEggs(a) > 0)
  const collected = advances.filter(a => remainingEggs(a) === 0)
  const waitingEggs = waiting.reduce((s, a) => s + remainingEggs(a), 0)
  const names = [...new Set([...customers.map(c => c.name), ...advances.map(a => a.customer_name)])]

  const set = (setter, key) => e => { const { value } = e.target; setter(f => ({ ...f, [key]: value })) }

  function openAdd() {
    const p = prices[0]
    setError(null)
    setForm({ date: today(), customer_name: '', phone: '', egg_size: p?.size || '', price_per_crate: String(p?.price_per_crate ?? ''), crates: '', pieces: '', payment_method: 'Cash', notes: '' })
  }

  function openEdit(a) {
    setError(null)
    setForm({ advance: a, date: a.date, customer_name: a.customer_name, phone: a.phone || '', egg_size: a.egg_size, price_per_crate: String(a.price_per_crate), crates: String(a.crates), pieces: String(a.pieces), payment_method: a.payment_method, notes: a.notes || '' })
  }

  function openPickup(a) {
    const left = remainingEggs(a)
    setError(null)
    setPickup({ advance: a, date: today(), flock_id: String(flocks[0]?.id || ''), crates: String(Math.floor(left / 30)), pieces: String(left % 30) })
  }

  async function run(action) {
    setSaving(true)
    setError(null)
    try {
      await action()
      setForm(null)
      setPickup(null)
      await onChanged()
    } catch (err) {
      setError(err.message || String(err))
    } finally {
      setSaving(false)
    }
  }

  function savePayment(e) {
    e.preventDefault()
    run(async () => {
      const eggs = toEggs(form)
      const price = Number(form.price_per_crate) || 0
      if (!form.date) throw new Error('Enter the payment date.')
      if (!form.customer_name.trim()) throw new Error('Enter the customer’s name.')
      if (!Number.isInteger(eggs) || eggs <= 0) throw new Error('Enter how many eggs were paid for, in whole crates and pieces.')
      if (price <= 0) throw new Error('Enter the price per crate.')
      const old = form.advance
      if (old) {
        const pickups = (old.advance_pickups || []).filter(p => p.sales)
        const taken = collectedEggs(old)
        if (eggs < taken) throw new Error(`${formatEggs(taken)} already collected, so the quantity can’t be less than that.`)
        if (taken > 0 && (price !== old.price_per_crate || form.egg_size !== old.egg_size)) {
          throw new Error('Egg size and price can’t change after eggs have been collected.')
        }
        if (pickups.some(p => p.sales.date < form.date)) throw new Error('The payment date can’t be after a collection.')
      }
      const now = new Date().toISOString()
      const row = {
        date: form.date, month_year: toMonthYear(form.date),
        customer_name: form.customer_name.trim(), phone: form.phone.trim() || null,
        egg_size: form.egg_size, price_per_crate: price,
        crates: Math.floor(eggs / 30), pieces: eggs % 30,
        amount: Math.round((eggs / 30) * price * 100) / 100,
        payment_method: form.payment_method, notes: form.notes.trim() || null,
        updated_at: now,
      }
      const { error: err } = old
        ? await supabase.from('advance_payments').update(row).eq('id', old.id)
        : await supabase.from('advance_payments').insert({ ...row, created_at: now })
      if (err) throw err
    })
  }

  function savePickup(e) {
    e.preventDefault()
    run(async () => {
      const eggs = toEggs(pickup)
      if (!pickup.date) throw new Error('Enter the collection date.')
      if (!Number.isInteger(eggs) || eggs <= 0) throw new Error('Enter how many eggs were collected, in whole crates and pieces.')
      if (pickup.date < pickup.advance.date) throw new Error('The collection date can’t be before the payment date.')

      // Check the latest balance in case someone else just recorded a collection
      const { data: advance, error: readErr } = await supabase.from('advance_payments')
        .select('*, advance_pickups(id, sales(id, date, month_year, crates, pieces))').eq('id', pickup.advance.id).single()
      if (readErr) throw readErr
      const left = remainingEggs(advance)
      if (eggs > left) throw new Error(`Only ${formatEggs(left)} left to collect.`)

      const saleId = Date.now()
      const { error: saleErr } = await supabase.from('sales').insert({
        id: saleId, date: pickup.date, month_year: toMonthYear(pickup.date),
        egg_size: advance.egg_size, price_per_crate: advance.price_per_crate,
        flock_id: pickup.flock_id ? Number(pickup.flock_id) : null,
        crates: Math.floor(eggs / 30), pieces: eggs % 30,
        payment_status: 'prepaid', buyer_name: advance.customer_name,
      })
      if (saleErr) throw saleErr
      const { error: linkErr } = await supabase.from('advance_pickups')
        .insert({ advance_id: advance.id, sale_id: saleId, created_at: new Date().toISOString() })
      if (linkErr) {
        // Don't leave stock deducted without reducing what the customer is owed
        const { error: undoErr } = await supabase.from('sales').delete().eq('id', saleId)
        if (undoErr) throw new Error('The collection was only partly saved. Delete the new Prepaid sale in Sales Records, then try again.')
        throw linkErr
      }
    })
  }

  async function deletePayment(a) {
    if (!confirm(`Delete ${a.customer_name}'s advance payment of ${formatCurrency(a.amount)}?`)) return
    const { error: err } = await supabase.from('advance_payments').delete().eq('id', a.id)
    if (err) { alert('Failed to delete: ' + err.message); return }
    onChanged()
  }

  const card = a => {
    const left = remainingEggs(a)
    const taken = collectedEggs(a)
    const pickups = (a.advance_pickups || []).filter(p => p.sales).sort((x, y) => (x.sales.date < y.sales.date ? -1 : 1))
    return (
      <div key={a.id} className={styles.saleCard}>
        <div className={styles.saleCardTop}>
          <div className={styles.saleCardLeft}>
            <span className={styles.locationText}>{a.customer_name}</span>
            <span className={styles.sizeBadge}>{a.egg_size}</span>
            <span className={styles.saleDate}>Paid {formatDate(a.date)}</span>
            <span className={styles.payMethodBadge}>{a.payment_method}</span>
          </div>
          <div className={styles.saleCardRight}>
            <span className={styles.revenueCell}>{formatCurrency(a.amount)}</span>
            {canWrite && (
              <div className={styles.actionBtns}>
                {left > 0 && <Button size="sm" onClick={() => openPickup(a)}>Collect eggs</Button>}
                <Button size="sm" variant="secondary" onClick={() => openEdit(a)}>Edit</Button>
                {taken === 0 && <Button size="sm" variant="danger" onClick={() => deletePayment(a)}>Del</Button>}
              </div>
            )}
          </div>
        </div>
        <div className={styles.saleCardDetails}>
          Paid for {formatEggs(advanceEggs(a))} at {formatCurrency(a.price_per_crate)}/crate
          {a.phone && <> · {a.phone}</>}{a.notes && <> · {a.notes}</>}
        </div>
        <div className={styles.saleCardDetails}>
          {left > 0
            ? <strong style={{ color: '#b45309' }}>{formatEggs(left)} left to collect</strong>
            : <strong style={{ color: '#16a34a' }}>All collected</strong>}
          {pickups.map(p => <span key={p.id}> · {formatEggs(p.sales.crates * 30 + p.sales.pieces)} collected {formatDate(p.sales.date)}</span>)}
        </div>
      </div>
    )
  }

  const errorBox = error && <div style={{ background: '#fee2e2', color: '#b91c1c', borderRadius: 'var(--radius-sm)', padding: '10px 12px', fontSize: 14 }}>{error}</div>
  const formAmount = form ? (toEggs(form) / 30) * (Number(form.price_per_crate) || 0) : 0
  const sizeOptions = form ? [...new Set([...prices.map(p => p.size), form.egg_size].filter(Boolean))] : []

  return (
    <>
      <div className={styles.toolbar}>
        {canWrite && <Button onClick={openAdd}>+ Add Advance Payment</Button>}
        <span className={styles.recordCount}>
          {waiting.length > 0 ? `${waiting.length} waiting · ${formatEggs(waitingEggs)} to be collected` : 'Nothing waiting to be collected'}
        </span>
      </div>

      <div className={styles.tableWrapper}>
        {advances.length === 0 && <div className={styles.empty}>No advance payments yet. Add one when a customer pays before collecting their eggs.</div>}
        {waiting.map(card)}
        {collected.length > 0 && <div className={styles.recordCount} style={{ marginTop: 12 }}>Fully collected</div>}
        {collected.map(card)}
      </div>

      {form && (
        <Modal title={form.advance ? 'Edit Advance Payment' : 'Add Advance Payment'} onClose={() => !saving && setForm(null)}
          footer={<>
            <Button variant="secondary" onClick={() => setForm(null)} disabled={saving}>Cancel</Button>
            <Button onClick={savePayment} disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button>
          </>}
        >
          <form onSubmit={savePayment} className={styles.form}>
            <div className={styles.formGrid}>
              <FormField label="Customer Name">
                <input style={inputStyle} list="advance-customers" autoFocus value={form.customer_name} onChange={set(setForm, 'customer_name')} />
                <datalist id="advance-customers">{names.map(n => <option key={n} value={n} />)}</datalist>
              </FormField>
              <FormField label="Phone (optional)">
                <input style={inputStyle} type="tel" value={form.phone} onChange={set(setForm, 'phone')} />
              </FormField>
              <FormField label="Date Paid">
                <input style={inputStyle} type="date" value={form.date} onChange={set(setForm, 'date')} />
              </FormField>
              <FormField label="Payment Method">
                <select style={inputStyle} value={form.payment_method} onChange={set(setForm, 'payment_method')}>
                  {PAYMENT_METHODS.map(m => <option key={m} value={m}>{m}</option>)}
                </select>
              </FormField>
              <FormField label="Egg Size">
                <select style={inputStyle} value={form.egg_size} onChange={e => {
                  const egg_size = e.target.value
                  const price = prices.find(p => p.size === egg_size)?.price_per_crate
                  setForm(f => ({ ...f, egg_size, price_per_crate: price != null ? String(price) : f.price_per_crate }))
                }}>
                  {sizeOptions.map(s => <option key={s} value={s}>{s}</option>)}
                </select>
              </FormField>
              <FormField label="Price per Crate (₦)">
                <input style={inputStyle} type="number" min="0" step="0.01" value={form.price_per_crate} onChange={set(setForm, 'price_per_crate')} />
              </FormField>
              <FormField label="Crates Paid For">
                <input style={inputStyle} type="number" min="0" step="1" value={form.crates} onChange={set(setForm, 'crates')} />
              </FormField>
              <FormField label="Pieces (loose)">
                <input style={inputStyle} type="number" min="0" step="1" value={form.pieces} onChange={set(setForm, 'pieces')} />
              </FormField>
            </div>
            <FormField label="Notes (optional)">
              <input style={inputStyle} value={form.notes} onChange={set(setForm, 'notes')} />
            </FormField>
            <div className={styles.preview}>
              Amount paid: <strong>{formatCurrency(formAmount)}</strong>
              <div style={{ fontSize: 13, marginTop: 4 }}>Counts as cash received on the date paid. Stock goes down when the eggs are collected.</div>
            </div>
            {errorBox}
          </form>
        </Modal>
      )}

      {pickup && (
        <Modal title="Collect Eggs" maxWidth={460} onClose={() => !saving && setPickup(null)}
          footer={<>
            <Button variant="secondary" onClick={() => setPickup(null)} disabled={saving}>Cancel</Button>
            <Button onClick={savePickup} disabled={saving}>{saving ? 'Saving…' : 'Record Collection'}</Button>
          </>}
        >
          <form onSubmit={savePickup} className={styles.form}>
            <div className={styles.preview}>
              <strong>{pickup.advance.customer_name}</strong> · {pickup.advance.egg_size} eggs
              <div style={{ fontSize: 13, marginTop: 4 }}>{formatEggs(remainingEggs(pickup.advance))} left to collect. Already paid, so no money is due.</div>
            </div>
            <div className={styles.formGrid}>
              <FormField label="Date Collected">
                <input style={inputStyle} type="date" min={pickup.advance.date} value={pickup.date} onChange={set(setPickup, 'date')} />
              </FormField>
              <FormField label="Flock">
                <select style={inputStyle} value={pickup.flock_id} onChange={set(setPickup, 'flock_id')}>
                  <option value="">— Select flock —</option>
                  {flocks.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
                </select>
              </FormField>
              <FormField label="Crates">
                <input style={inputStyle} type="number" min="0" step="1" value={pickup.crates} onChange={set(setPickup, 'crates')} />
              </FormField>
              <FormField label="Pieces (loose)">
                <input style={inputStyle} type="number" min="0" step="1" value={pickup.pieces} onChange={set(setPickup, 'pieces')} />
              </FormField>
            </div>
            {errorBox}
          </form>
        </Modal>
      )}
    </>
  )
}
