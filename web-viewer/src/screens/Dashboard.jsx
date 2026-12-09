import React, { useEffect, useState, useCallback } from 'react'
import {
  AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer, BarChart, Bar, PieChart, Pie, Cell, Legend,
} from 'recharts'
import { supabase } from '../supabaseClient'
import { useMonth } from '../utils/MonthContext'
import { formatCurrency, formatEggs, formatMonthYear } from '../utils/format'
import dayjs from 'dayjs'
import Modal from '../components/common/Modal'
import Button from '../components/common/Button'
import styles from './Dashboard.module.css'

const PIE_COLORS = ['#2563eb', '#16a34a', '#f59e0b', '#6366f1']

const sumEggs = rows => (rows || []).reduce((s, r) => s + (r.crates || 0) * 30 + (r.pieces || 0), 0)

// Replace a month's opening stock with a single carried-forward row
async function writeOpeningStock(monthYear, eggs) {
  const crates = Math.floor(eggs / 30)
  const pieces = eggs % 30
  const { error: delErr } = await supabase.from('opening_stock').delete().eq('month_year', monthYear)
  if (delErr) throw delErr
  const { data, error } = await supabase.from('opening_stock')
    // Live table has no DEFAULT on id, so supply one
    .insert({ id: Date.now(), month_year: monthYear, flock_id: null, crates, pieces })
    .select('id, crates, pieces')
  if (error) throw error
  return data || []
}

function KpiCard({ label, value, sub, color = '#2563eb', icon, action }) {
  return (
    <div className={styles.kpiCard}>
      <div className={styles.kpiTop}>
        <span className={styles.kpiIcon} style={{ background: color + '18', color }}>{icon}</span>
        {action}
      </div>
      <div className={styles.kpiValue}>{value}</div>
      <div className={styles.kpiLabel}>{label}</div>
      {sub && <div className={styles.kpiSub}>{sub}</div>}
    </div>
  )
}

function CustomTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null
  return (
    <div className={styles.tooltip}>
      <p className={styles.tooltipLabel}>Day {label}</p>
      {payload.map(p => (
        <p key={p.name} style={{ color: p.color }}>{p.name}: <strong>{p.value}</strong> eggs</p>
      ))}
    </div>
  )
}

function FinanceTooltip({ active, payload, label }) {
  if (!active || !payload?.length) return null
  return (
    <div className={styles.tooltip}>
      <p className={styles.tooltipLabel}>Day {label}</p>
      {payload.map(p => (
        <p key={p.name} style={{ color: p.color }}>{p.name}: <strong>{formatCurrency(p.value)}</strong></p>
      ))}
    </div>
  )
}

export default function Dashboard() {
  const { monthYear } = useMonth()
  const [loading, setLoading] = useState(true)
  const [data, setData] = useState(null)
  const [editingBalance, setEditingBalance] = useState(false)
  const [balanceInput, setBalanceInput] = useState('')
  const [refreshingStock, setRefreshingStock] = useState(false)
  const [stockPreview, setStockPreview] = useState(null)
  const [savingStock, setSavingStock] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setEditingBalance(false)
    const prevMonth = dayjs(monthYear + '-01').subtract(1, 'month').format('YYYY-MM')

    const [prod, sal, exp, fl, mov, cs, dp, domRes, otherRes, balRes, openStockRes,
           prevProd, prevSal, prevDom, prevExpRes, prevBalRes, prevDpRes, prevCsRes, prevOpenStockRes] = await Promise.all([
      supabase.from('production').select('date, crates, pieces, flock_id, daily_yield_pct').eq('month_year', monthYear),
      supabase.from('sales').select('payment_status, crates, pieces, price_per_crate').eq('month_year', monthYear),
      supabase.from('expenses').select('amount, category').eq('month_year', monthYear),
      supabase.from('flocks').select('*').neq('is_active', 0),
      supabase.from('flock_movements').select('flock_id, count'),
      supabase.from('credit_sales').select('amount_owed, amount_paid').eq('month_year', monthYear),
      supabase.from('debt_payments').select('amount').eq('month_year', monthYear),
      supabase.from('domestic_usage').select('crates, pieces').eq('month_year', monthYear),
      supabase.from('other_income').select('amount').eq('month_year', monthYear),
      supabase.from('monthly_balance').select('id, opening_balance').eq('month_year', monthYear).maybeSingle(),
      supabase.from('opening_stock').select('id, crates, pieces').eq('month_year', monthYear),
      // prev month for auto-seeding
      supabase.from('production').select('crates, pieces').eq('month_year', prevMonth),
      supabase.from('sales').select('payment_status, crates, pieces, price_per_crate').eq('month_year', prevMonth),
      supabase.from('domestic_usage').select('crates, pieces').eq('month_year', prevMonth),
      supabase.from('expenses').select('amount').eq('month_year', prevMonth),
      supabase.from('monthly_balance').select('opening_balance').eq('month_year', prevMonth).maybeSingle(),
      supabase.from('debt_payments').select('amount').eq('month_year', prevMonth),
      supabase.from('credit_sales').select('amount_paid').eq('month_year', prevMonth),
      supabase.from('opening_stock').select('crates, pieces').eq('month_year', prevMonth),
    ])
    const allCsRes = await supabase.from('credit_sales').select('amount_owed, amount_paid').neq('status', 'paid')

    // ── Auto-seed opening balance if missing for this month ──
    let balRecord = balRes.data
    if (!balRecord && prevBalRes.data != null) {
      const prevCashSales = (prevSal.data || [])
        .filter(r => !r.payment_status || r.payment_status === 'cash')
        .reduce((s, r) => s + ((r.crates || 0) + (r.pieces || 0) / 30) * (r.price_per_crate || 0), 0)
      const prevDeposits   = (prevCsRes.data  || []).reduce((s, r) => s + (r.amount_paid || 0), 0)
      const prevRepayments = (prevDpRes.data  || []).reduce((s, r) => s + (r.amount || 0), 0)
      const prevTotalExp   = (prevExpRes.data || []).reduce((s, r) => s + (r.amount || 0), 0)
      const derived = (prevBalRes.data.opening_balance || 0) + prevCashSales + prevDeposits + prevRepayments - prevTotalExp
      const newId = Date.now()
      await supabase.from('monthly_balance').upsert(
        { id: newId, month_year: monthYear, opening_balance: derived, notes: `Auto-derived from ${prevMonth}` },
        { onConflict: 'month_year' }
      )
      balRecord = { id: newId, opening_balance: derived }
    }

    // ── Auto-seed opening stock if missing for this month ──
    let openStockRows = openStockRes.data || []
    if (openStockRows.length === 0 && (prevProd.data || []).length > 0) {
      const closingEggs = sumEggs(prevOpenStockRes.data) + sumEggs(prevProd.data) - sumEggs(prevSal.data) - sumEggs(prevDom.data)
      if (closingEggs > 0) {
        try {
          openStockRows = await writeOpeningStock(monthYear, closingEggs)
        } catch (err) {
          console.error('Auto-seed opening stock failed:', err)
          // Still show the derived value even if saving failed
          openStockRows = [{ id: null, crates: Math.floor(closingEggs / 30), pieces: closingEggs % 30 }]
        }
      }
    }

    const openingEggs = openStockRows.reduce((s, r) => s + (r.crates || 0) * 30 + (r.pieces || 0), 0)

    setData({
      production: prod.data || [],
      sales: sal.data || [],
      expenses: exp.data || [],
      flocks: fl.data || [],
      movements: mov.data || [],
      creditSales: cs.data || [],
      debtPayments: dp.data || [],
      domesticUsage: domRes.data || [],
      otherIncome: otherRes.data || [],
      openingBalance: balRecord?.opening_balance || 0,
      openingBalanceId: balRecord?.id ?? null,
      openingEggs,
      allOutstandingCs: allCsRes.data || [],
    })
    setLoading(false)
  }, [monthYear])

  useEffect(() => { load() }, [load])

  async function handleSaveBalance() {
    const val = parseFloat(balanceInput) || 0
    const row = { id: openingBalanceId ?? Date.now(), month_year: monthYear, opening_balance: val }
    await supabase.from('monthly_balance').upsert(row, { onConflict: 'month_year' })
    setEditingBalance(false)
    load()
  }

  async function handleRefreshOpeningStock() {
    setRefreshingStock(true)
    try {
      const prevMonth = dayjs(monthYear + '-01').subtract(1, 'month').format('YYYY-MM')
      const [pOpen, pProd, pSal, pDom] = await Promise.all([
        supabase.from('opening_stock').select('crates, pieces').eq('month_year', prevMonth),
        supabase.from('production').select('crates, pieces').eq('month_year', prevMonth),
        supabase.from('sales').select('crates, pieces').eq('month_year', prevMonth),
        supabase.from('domestic_usage').select('crates, pieces').eq('month_year', prevMonth),
      ])
      const firstErr = [pOpen, pProd, pSal, pDom].find(r => r.error)?.error
      if (firstErr) throw firstErr
      setStockPreview({
        prevMonth,
        opening: sumEggs(pOpen.data),
        produced: sumEggs(pProd.data),
        sold: sumEggs(pSal.data),
        domestic: sumEggs(pDom.data),
        eggs: Math.max(0, sumEggs(pOpen.data) + sumEggs(pProd.data) - sumEggs(pSal.data) - sumEggs(pDom.data)),
        error: null,
      })
    } catch (err) {
      setStockPreview({ error: 'Could not calculate opening stock: ' + (err.message || err) })
    } finally {
      setRefreshingStock(false)
    }
  }

  async function handleConfirmOpeningStock() {
    setSavingStock(true)
    try {
      await writeOpeningStock(monthYear, stockPreview.eggs)
      setStockPreview(null)
      await load()
    } catch (err) {
      setStockPreview(p => ({ ...p, error: 'Could not save opening stock: ' + (err.message || err) }))
    } finally {
      setSavingStock(false)
    }
  }

  const closeStockPreview = () => { if (!savingStock) setStockPreview(null) }

  if (loading || !data) return (
    <div className={styles.loadingWrap}>
      <div className={styles.spinner} />
      <span>Loading dashboard…</span>
    </div>
  )

  const { production, sales, expenses, flocks, movements, creditSales, debtPayments, domesticUsage, otherIncome, openingBalance, openingBalanceId, openingEggs, allOutstandingCs } = data

  // --- Egg math ---
  const totalProduced = production.reduce((s, r) => s + (r.crates || 0) * 30 + (r.pieces || 0), 0)
  const totalStock = openingEggs + totalProduced
  const domEggs = domesticUsage.reduce((s, r) => s + ((r.crates || 0) * 30 + (r.pieces || 0)), 0)
  const salesEggs = sales.reduce((s, r) => s + ((r.crates || 0) * 30 + (r.pieces || 0)), 0)
  const totalOutflow = salesEggs + domEggs
  const closingEggs = Math.max(0, totalStock - totalOutflow)

  // --- Revenue math ---
  const cashSalesRev = sales.filter(r => !r.payment_status || r.payment_status === 'cash')
    .reduce((s, r) => s + ((r.crates || 0) + (r.pieces || 0) / 30) * (r.price_per_crate || 0), 0)
  const creditDeposits = creditSales.reduce((s, r) => s + (r.amount_paid || 0), 0)
  const debtRepayments = debtPayments.reduce((s, r) => s + (r.amount || 0), 0)
  const creditRev = creditSales.reduce((s, r) => s + (r.amount_owed || 0), 0)
  const otherIncomeTotal = otherIncome.reduce((s, r) => s + (r.amount || 0), 0)
  const grossRevenue = cashSalesRev + creditRev + otherIncomeTotal
  const cashReceived = cashSalesRev + creditDeposits + debtRepayments + otherIncomeTotal
  const totalExpenses = expenses.reduce((s, r) => s + (r.amount || 0), 0)
  const totalCashIn = openingBalance + cashReceived
  const closingBalance = totalCashIn - totalExpenses
  const netProfit = cashReceived - totalExpenses
  const profitMargin = cashReceived > 0 ? Math.round((netProfit / cashReceived) * 100) : 0
  const stockUsedPct = totalStock > 0 ? Math.round((totalOutflow / totalStock) * 100) : 0
  const outstanding = allOutstandingCs.reduce((s, r) => s + Math.max(0, (r.amount_owed || 0) - (r.amount_paid || 0)), 0)

  // avg crate price
  const salesWithPrice = sales.filter(r => r.price_per_crate > 0)
  const avgCratePrice = salesWithPrice.length > 0
    ? salesWithPrice.reduce((s, r) => s + r.price_per_crate, 0) / salesWithPrice.length
    : 0

  // --- Chart data ---
  const dailyMap = {}
  production.forEach(r => {
    const day = r.date.slice(8)
    if (!dailyMap[day]) dailyMap[day] = { date: day, Total: 0, 'Flock 1': 0, 'Flock 2': 0 }
    dailyMap[day].Total += (r.crates || 0) * 30 + (r.pieces || 0)
    const idx = flocks.findIndex(f => f.id === r.flock_id)
    if (idx === 0) dailyMap[day]['Flock 1'] += (r.crates || 0) * 30 + (r.pieces || 0)
    if (idx === 1) dailyMap[day]['Flock 2'] += (r.crates || 0) * 30 + (r.pieces || 0)
  })
  const chartData = Object.values(dailyMap).sort((a, b) => a.date > b.date ? 1 : -1)
  const flock1Name = flocks[0]?.name || 'Flock 1'
  const flock2Name = flocks[1]?.name || 'Flock 2'

  const profitData = chartData.map(d => ({
    date: d.date,
    Revenue: chartData.length > 0 ? Math.round(grossRevenue / chartData.length) : 0,
    Expenses: chartData.length > 0 ? Math.round(totalExpenses / chartData.length) : 0,
  }))

  const pieData = [
    { name: 'Eggs Sold', value: salesEggs },
    { name: 'Closing Stock', value: closingEggs },
    { name: 'Opening Stock', value: openingEggs },
  ].filter(d => d.value > 0)

  function getLiveBirds(flockId, initialBirds) {
    return Math.max(0, (initialBirds || 0) - movements.filter(m => m.flock_id === flockId).reduce((s, m) => s + (m.count || 0), 0))
  }

  return (
    <div className={styles.page}>

      {/* Hero Banner */}
      <div className={styles.hero}>
        <div className={styles.heroLeft}>
          <div className={styles.heroTitle}>
            <span className={styles.heroIcon}>🐔</span>
            Eldesign Poultry Farm
          </div>
          <div className={styles.heroMonth}>{formatMonthYear(monthYear)} — Monthly Report</div>
          <div className={styles.heroPills}>
            <span className={styles.pill} style={{ background: '#dbeafe', color: '#1d4ed8' }}>
              {formatEggs(totalProduced)} produced
            </span>
            <span className={styles.pill} style={{ background: '#dcfce7', color: '#15803d' }}>
              {formatCurrency(cashReceived)} cash received
            </span>
            <span className={styles.pill} style={{ background: closingBalance >= 0 ? '#dcfce7' : '#fee2e2', color: closingBalance >= 0 ? '#15803d' : '#dc2626' }}>
              {formatCurrency(closingBalance)} closing balance
            </span>
          </div>
        </div>
        <div className={styles.heroRight}>
          <div className={styles.heroStat}>
            <span className={styles.heroStatValue}>{profitMargin}%</span>
            <span className={styles.heroStatLabel}>Profit Margin</span>
          </div>
          <div className={styles.heroStatDivider} />
          <div className={styles.heroStat}>
            <span className={styles.heroStatValue}>{stockUsedPct}%</span>
            <span className={styles.heroStatLabel}>Stock Utilised</span>
          </div>
          {outstanding > 0 && (
            <>
              <div className={styles.heroStatDivider} />
              <div className={styles.heroStat}>
                <span className={styles.heroStatValue} style={{ fontSize: 18 }}>{formatCurrency(outstanding)}</span>
                <span className={styles.heroStatLabel}>Outstanding</span>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Flock Age Strip */}
      {flocks.some(f => f.date_acquired) && (
        <div className={styles.flockAgeStrip}>
          {flocks.filter(f => f.date_acquired).map(f => {
            const live = getLiveBirds(f.id, f.initial_bird_count)
            const ageWeeks = f.age_weeks_at_acquisition != null
              ? f.age_weeks_at_acquisition + Math.floor(dayjs().diff(dayjs(f.date_acquired), 'day') / 7)
              : dayjs().diff(dayjs(f.date_acquired), 'week')
            return (
              <div key={f.id} className={styles.flockAgeChip}>
                <span className={styles.flockAgeDot} style={{ background: f.color || '#2563eb' }} />
                <span className={styles.flockAgeName}>{f.name}</span>
                <span className={styles.flockAgeValue}>{ageWeeks} wks · {live.toLocaleString()} birds</span>
              </div>
            )
          })}
        </div>
      )}

      {/* KPI Row 1 — Eggs */}
      <div className={styles.sectionLabel}>Egg Inventory</div>
      <div className={styles.kpiGrid}>
        <KpiCard label="Opening Stock" value={formatEggs(openingEggs)} sub="Carried forward" color="#6366f1" icon="📦"
          action={
            <button
              type="button"
              className={`${styles.kpiAction} ${refreshingStock ? styles.kpiActionSpin : ''}`}
              onClick={handleRefreshOpeningStock}
              disabled={refreshingStock}
              title="Recalculate from last month's closing stock"
              aria-label="Refresh opening stock"
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 12a9 9 0 1 1-2.64-6.36" />
                <polyline points="21 3 21 9 15 9" />
              </svg>
            </button>
          }
        />
        <KpiCard label="Monthly Production" value={formatEggs(totalProduced)} sub="This month" color="#2563eb" icon="🥚" />
        <KpiCard label="Total Outflow" value={formatEggs(totalOutflow)} sub="Sold + domestic" color="#f59e0b" icon="📤" />
        <KpiCard label="Closing Stock" value={formatEggs(closingEggs)} sub="End of month" color="#16a34a" icon="✅" />
      </div>

      {/* KPI Row 2 — Finance */}
      <div className={styles.sectionLabel}>Financial Performance</div>
      <div className={styles.kpiGrid}>
        <KpiCard
          label="Cash Received"
          value={formatCurrency(cashReceived)}
          sub={grossRevenue !== cashReceived ? `${formatCurrency(grossRevenue - cashReceived)} uncollected` : 'All sales collected'}
          color="#16a34a" icon="💰"
        />
        <KpiCard label="Total Expenses" value={formatCurrency(totalExpenses)} sub="Operating costs" color="#dc2626" icon="💸" />
        <KpiCard
          label="Net Profit"
          value={formatCurrency(netProfit)}
          sub={`${profitMargin}% margin`}
          color={netProfit >= 0 ? '#16a34a' : '#dc2626'} icon="📊"
        />
        <KpiCard label="Avg Crate Price" value={avgCratePrice > 0 ? formatCurrency(avgCratePrice) : '—'} sub="Across all sizes" color="#6366f1" icon="🏷" />
      </div>

      {/* Charts */}
      <div className={styles.chartsGrid}>

        {/* Daily Production */}
        <div className={styles.chartCard}>
          <div className={styles.chartHeader}>
            <div>
              <div className={styles.chartTitle}>Daily Production</div>
              <div className={styles.chartSub}>Eggs per day by flock</div>
            </div>
            <div className={styles.chartLegend}>
              <span><span className={styles.dot} style={{ background: '#2563eb' }} />{flock1Name}</span>
              {flocks[1] && <span><span className={styles.dot} style={{ background: '#16a34a' }} />{flock2Name}</span>}
            </div>
          </div>
          {chartData.length > 0 ? (
            <ResponsiveContainer width="100%" height={220}>
              <AreaChart data={chartData} margin={{ top: 10, right: 10, left: -10, bottom: 0 }}>
                <defs>
                  <linearGradient id="f1Grad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#2563eb" stopOpacity={0.15} />
                    <stop offset="95%" stopColor="#2563eb" stopOpacity={0} />
                  </linearGradient>
                  <linearGradient id="f2Grad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="5%" stopColor="#16a34a" stopOpacity={0.15} />
                    <stop offset="95%" stopColor="#16a34a" stopOpacity={0} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" vertical={false} />
                <XAxis dataKey="date" tick={{ fontSize: 10, fill: '#9ca3af' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 10, fill: '#9ca3af' }} axisLine={false} tickLine={false} />
                <Tooltip content={<CustomTooltip />} />
                <Area type="monotone" dataKey="Flock 1" name={flock1Name} stroke="#2563eb" strokeWidth={2} fill="url(#f1Grad)" dot={false} />
                {flocks[1] && <Area type="monotone" dataKey="Flock 2" name={flock2Name} stroke="#16a34a" strokeWidth={2} fill="url(#f2Grad)" dot={false} />}
              </AreaChart>
            </ResponsiveContainer>
          ) : (
            <div className={styles.chartEmpty}>No production data this month</div>
          )}
        </div>

        {/* Revenue vs Expenses */}
        <div className={styles.chartCard}>
          <div className={styles.chartHeader}>
            <div>
              <div className={styles.chartTitle}>Revenue vs Expenses</div>
              <div className={styles.chartSub}>Daily average projection</div>
            </div>
            <div className={styles.chartLegend}>
              <span><span className={styles.dot} style={{ background: '#16a34a' }} />Revenue</span>
              <span><span className={styles.dot} style={{ background: '#dc2626' }} />Expenses</span>
            </div>
          </div>
          {profitData.length > 0 ? (
            <ResponsiveContainer width="100%" height={220}>
              <BarChart data={profitData} margin={{ top: 10, right: 10, left: -10, bottom: 0 }} barGap={2}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" vertical={false} />
                <XAxis dataKey="date" tick={{ fontSize: 10, fill: '#9ca3af' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 10, fill: '#9ca3af' }} axisLine={false} tickLine={false} />
                <Tooltip content={<FinanceTooltip />} />
                <Bar dataKey="Revenue" fill="#16a34a" radius={[3, 3, 0, 0]} maxBarSize={12} />
                <Bar dataKey="Expenses" fill="#dc2626" radius={[3, 3, 0, 0]} maxBarSize={12} />
              </BarChart>
            </ResponsiveContainer>
          ) : (
            <div className={styles.chartEmpty}>No financial data this month</div>
          )}
        </div>

        {/* Egg Distribution Pie */}
        <div className={styles.chartCard}>
          <div className={styles.chartHeader}>
            <div>
              <div className={styles.chartTitle}>Egg Distribution</div>
              <div className={styles.chartSub}>Stock allocation this month</div>
            </div>
          </div>
          {pieData.length > 0 ? (
            <ResponsiveContainer width="100%" height={220}>
              <PieChart>
                <Pie data={pieData} cx="50%" cy="45%" innerRadius={55} outerRadius={85} paddingAngle={3} dataKey="value">
                  {pieData.map((_, i) => <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} stroke="none" />)}
                </Pie>
                <Tooltip formatter={v => [`${v} eggs`, '']} contentStyle={{ fontSize: 12, borderRadius: 8 }} />
                <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 11, paddingTop: 8 }} />
              </PieChart>
            </ResponsiveContainer>
          ) : (
            <div className={styles.chartEmpty}>No egg data this month</div>
          )}
        </div>

        {/* Financial Summary */}
        <div className={`${styles.chartCard} ${styles.summaryCard}`}>
          <div className={styles.chartTitle}>Financial Summary</div>
          <div className={styles.summaryList}>
            <div className={styles.summaryRow}>
              <span className={styles.summaryLabel}>Opening Balance</span>
              {editingBalance ? (
                <span style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                  <input
                    type="number"
                    value={balanceInput}
                    onChange={e => setBalanceInput(e.target.value)}
                    style={{ width: 110, fontSize: 13, padding: '2px 6px', border: '1px solid #d1d5db', borderRadius: 6, fontFamily: 'var(--font)' }}
                    autoFocus
                    onKeyDown={e => { if (e.key === 'Enter') handleSaveBalance(); if (e.key === 'Escape') setEditingBalance(false) }}
                  />
                  <button onClick={handleSaveBalance} style={{ fontSize: 12, padding: '2px 8px', background: '#2563eb', color: '#fff', border: 'none', borderRadius: 5, cursor: 'pointer', fontFamily: 'var(--font)' }}>✓</button>
                  <button onClick={() => setEditingBalance(false)} style={{ fontSize: 12, padding: '2px 6px', background: '#f3f4f6', border: 'none', borderRadius: 5, cursor: 'pointer', fontFamily: 'var(--font)' }}>✕</button>
                </span>
              ) : (
                <span
                  className={styles.summaryValue}
                  style={{ cursor: 'pointer', borderBottom: '1px dashed #d1d5db' }}
                  title="Click to edit opening balance"
                  onClick={() => { setBalanceInput(openingBalance); setEditingBalance(true) }}
                >
                  {formatCurrency(openingBalance)} ✎
                </span>
              )}
            </div>
            <div className={styles.summaryRow}>
              <span className={styles.summaryLabel}>+ Cash Received</span>
              <span className={styles.summaryValue} style={{ color: '#16a34a' }}>{formatCurrency(cashReceived)}</span>
            </div>
            {grossRevenue !== cashReceived && (
              <div className={styles.summaryRow} style={{ opacity: 0.6, fontSize: 13 }}>
                <span className={styles.summaryLabel}>Gross Revenue: {formatCurrency(grossRevenue)}</span>
                <span className={styles.summaryValue} style={{ color: '#d97706' }}>{formatCurrency(grossRevenue - cashReceived)} uncollected</span>
              </div>
            )}
            <div className={styles.summaryDivider} />
            <div className={styles.summaryRow}>
              <span className={styles.summaryLabel}>Total Cash In</span>
              <span className={styles.summaryValue}>{formatCurrency(totalCashIn)}</span>
            </div>
            <div className={styles.summaryRow}>
              <span className={styles.summaryLabel}>− Operating Expenses</span>
              <span className={styles.summaryValue} style={{ color: '#dc2626' }}>{formatCurrency(totalExpenses)}</span>
            </div>
            <div className={styles.summaryDivider} />
            <div className={`${styles.summaryRow} ${styles.summaryTotal}`}>
              <span>Closing Balance</span>
              <span style={{ color: closingBalance >= 0 ? '#16a34a' : '#dc2626' }}>{formatCurrency(closingBalance)}</span>
            </div>
          </div>

          <div className={styles.progressSection}>
            <div className={styles.progressLabel}>
              <span>Stock Utilised</span><span>{stockUsedPct}%</span>
            </div>
            <div className={styles.progressTrack}>
              <div className={styles.progressFill} style={{ width: `${Math.min(stockUsedPct, 100)}%`, background: '#2563eb' }} />
            </div>
            <div className={styles.progressLabel} style={{ marginTop: 10 }}>
              <span>Profit Margin</span>
              <span style={{ color: profitMargin >= 0 ? '#16a34a' : '#dc2626' }}>{profitMargin}%</span>
            </div>
            <div className={styles.progressTrack}>
              <div className={styles.progressFill} style={{ width: `${Math.min(Math.abs(profitMargin), 100)}%`, background: profitMargin >= 0 ? '#16a34a' : '#dc2626' }} />
            </div>
          </div>
        </div>

      </div>

      {stockPreview && (
        <Modal
          title="Refresh Opening Stock"
          onClose={closeStockPreview}
          maxWidth={440}
          footer={
            <>
              <Button variant="secondary" onClick={closeStockPreview} disabled={savingStock}>Cancel</Button>
              {stockPreview.eggs != null && (
                <Button onClick={handleConfirmOpeningStock} disabled={savingStock}>
                  {savingStock ? 'Saving…' : 'Update Opening Stock'}
                </Button>
              )}
            </>
          }
        >
          {stockPreview.eggs != null && (
            <div className={styles.stockModal}>
              <p className={styles.stockModalIntro}>
                Carry forward <strong>{formatMonthYear(stockPreview.prevMonth)}</strong>'s closing stock into <strong>{formatMonthYear(monthYear)}</strong>.
              </p>
              <div className={styles.stockBreakdown}>
                <div><span>Opening stock</span><span>{formatEggs(stockPreview.opening)}</span></div>
                <div><span>+ Produced</span><span>{formatEggs(stockPreview.produced)}</span></div>
                <div><span>− Sold</span><span>{formatEggs(stockPreview.sold)}</span></div>
                <div><span>− Domestic use</span><span>{formatEggs(stockPreview.domestic)}</span></div>
              </div>
              <div className={styles.stockCompare}>
                <div className={styles.stockCompareItem}>
                  <span className={styles.stockCompareLabel}>Current</span>
                  <span className={styles.stockCompareValue}>{formatEggs(openingEggs)}</span>
                </div>
                <span className={styles.stockCompareArrow}>→</span>
                <div className={`${styles.stockCompareItem} ${styles.stockCompareNew}`}>
                  <span className={styles.stockCompareLabel}>New</span>
                  <span className={styles.stockCompareValue}>{formatEggs(stockPreview.eggs)}</span>
                </div>
              </div>
              <p className={styles.stockModalNote}>This replaces the current opening stock for {formatMonthYear(monthYear)}.</p>
            </div>
          )}
          {stockPreview.error && <div className={styles.stockModalError}>{stockPreview.error}</div>}
        </Modal>
      )}
    </div>
  )
}
