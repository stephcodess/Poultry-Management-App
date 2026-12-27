import React from 'react'
import dayjs from 'dayjs'
import { formatCurrency } from '../utils/format'
import s from './IncomeExpenditure.module.css'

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
