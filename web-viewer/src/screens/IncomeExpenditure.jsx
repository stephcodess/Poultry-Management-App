import React, { useEffect, useState } from 'react'
import dayjs from 'dayjs'
import { supabase } from '../supabaseClient'
import { useMonth } from '../utils/MonthContext'
import { formatCurrency } from '../utils/format'
import s from './IncomeExpenditure.module.css'

const FIRST_YEAR = 2024
const PAGE = 1000

// Supabase returns at most 1000 rows a request, so read the year in pages.
async function fetchYear(table, columns, year) {
  const rows = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase.from(table).select(columns)
      .gte('month_year', `${year}-01`).lte('month_year', `${year}-12`)
      .order('id').range(from, from + PAGE - 1)
    if (error) throw error
    rows.push(...data)
    if (data.length < PAGE) return rows
  }
}

const saleValue = r => ((r.crates || 0) + (r.pieces || 0) / 30) * (r.price_per_crate || 0)

export default function IncomeExpenditure() {
  const { monthYear } = useMonth()
  const [year, setYear] = useState(() => Number((monthYear || dayjs().format('YYYY-MM')).slice(0, 4)))
  const [months, setMonths] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    setMonths(null); setError('')
    Promise.all([
      fetchYear('sales', 'id, month_year, crates, pieces, price_per_crate, payment_status', year),
      fetchYear('credit_sales', 'id, month_year, amount_owed', year),
      fetchYear('expenses', 'id, month_year, amount', year),
    ]).then(([sales, credit, expenses]) => {
      if (cancelled) return
      const totals = {}
      const add = (m, key, v) => {
        totals[m] = totals[m] || { income: 0, expenses: 0 }
        totals[m][key] += v || 0
      }
      // credit sales are counted from credit_sales, as on the Dashboard
      sales.filter(r => r.payment_status !== 'credit').forEach(r => add(r.month_year, 'income', saleValue(r)))
      credit.forEach(r => add(r.month_year, 'income', r.amount_owed))
      expenses.forEach(r => add(r.month_year, 'expenses', r.amount))
      setMonths(totals)
    }).catch(e => { if (!cancelled) setError(e.message || 'Could not load the figures.') })
    return () => { cancelled = true }
  }, [year])

  const thisYear = dayjs().year()
  const years = []
  for (let y = thisYear; y >= FIRST_YEAR; y--) years.push(y)
  if (!years.includes(year)) years.push(year)

  return <IncomeExpenditureView year={year} years={years} onYear={setYear} months={months} error={error} />
}

export function IncomeExpenditureView({ year, years, onYear, months, error }) {
  const lastMonth = year === dayjs().year() ? dayjs().month() : 11
  const rows = []
  for (let i = 0; i <= lastMonth; i++) {
    const key = `${year}-${String(i + 1).padStart(2, '0')}`
    const t = months?.[key]
    rows.push({ key, name: dayjs(key + '-01').format('MMMM'), t })
  }
  const total = rows.reduce((a, r) => ({
    income: a.income + (r.t?.income || 0),
    expenses: a.expenses + (r.t?.expenses || 0),
  }), { income: 0, expenses: 0 })

  const money = v => formatCurrency(Math.round(v))
  const diff = v => {
    const n = Math.round(v)
    return <span className={n < 0 ? s.negative : s.positive}>{n < 0 ? '−' + money(-n) : money(n)}</span>
  }

  return (
    <div className={s.page}>
      <div className={s.toolbar}>
        <label htmlFor="ie-year">Year</label>
        <select id="ie-year" value={year} onChange={e => onYear(Number(e.target.value))}>
          {years.map(y => <option key={y} value={y}>{y}</option>)}
        </select>
        <button type="button" className={s.printBtn} onClick={() => window.print()}>Print</button>
      </div>

      {error && <div className={s.error}>{error}</div>}

      <div className={s.sheet}>
        <h2 className={s.heading}>Layers Income and Expenditure Account for Year {year}</h2>
        <table className={s.table}>
          <thead>
            <tr>
              <th>Month</th>
              <th className={s.num}>Income</th>
              <th className={s.num}>Expenses</th>
              <th className={s.num}>Difference</th>
            </tr>
          </thead>
          <tbody>
            {!months && !error && (
              <tr><td colSpan={4} className={s.empty}>Loading…</td></tr>
            )}
            {months && rows.map(r => (
              <tr key={r.key}>
                <td className={s.month}>{r.name}</td>
                {r.t ? (
                  <>
                    <td className={s.num}>{money(r.t.income)}</td>
                    <td className={s.num}>{money(r.t.expenses)}</td>
                    <td className={s.num}>{diff(r.t.income - r.t.expenses)}</td>
                  </>
                ) : (
                  <td colSpan={3} className={`${s.num} ${s.empty}`}>No records</td>
                )}
              </tr>
            ))}
            {months && (
              <tr className={s.total}>
                <td>TOTAL</td>
                <td className={s.num}>{money(total.income)}</td>
                <td className={s.num}>{money(total.expenses)}</td>
                <td className={s.num}>{diff(total.income - total.expenses)}</td>
              </tr>
            )}
          </tbody>
        </table>
        <p className={s.note}>
          Income is the value of eggs sold in the month (cash, credit and advance collections).
          Expenses are all expenses recorded for the month. Other income such as M.D funds and bird sales is not included.
        </p>
      </div>
    </div>
  )
}
