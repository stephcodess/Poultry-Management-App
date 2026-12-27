import React, { useEffect, useState } from 'react'
import dayjs from 'dayjs'
import { useMonth } from '../utils/MonthContext'
import { IncomeExpenditureView } from './IncomeExpenditureView'

const FIRST_YEAR = 2024

export default function IncomeExpenditure() {
  const { monthYear } = useMonth()
  const [year, setYear] = useState(() => Number((monthYear || dayjs().format('YYYY-MM')).slice(0, 4)))
  const [months, setMonths] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    setMonths(null); setError('')
    window.api.reports.incomeExpenditure(year)
      .then(rows => {
        if (cancelled) return
        const totals = {}
        rows.forEach(r => { totals[r.month_year] = { income: r.income || 0, expenses: r.expenses || 0 } })
        setMonths(totals)
      })
      .catch(e => { if (!cancelled) setError(e.message || 'Could not load the figures.') })
    return () => { cancelled = true }
  }, [year])

  const thisYear = dayjs().year()
  const years = []
  for (let y = thisYear; y >= FIRST_YEAR; y--) years.push(y)
  if (!years.includes(year)) years.push(year)

  return <IncomeExpenditureView year={year} years={years} onYear={setYear} months={months} error={error} />
}
