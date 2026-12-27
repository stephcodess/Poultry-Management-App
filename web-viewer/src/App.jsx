import React from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import { AuthProvider, useAuth } from './utils/AuthContext'
import { MonthProvider } from './utils/MonthContext'
import AppShell from './components/layout/AppShell'
import LoginScreen from './screens/LoginScreen'
import Dashboard from './screens/Dashboard'
import Production from './screens/Production'
import Sales from './screens/Sales'
import FeedLog from './screens/FeedLog'
import HealthRecords from './screens/HealthRecords'
import Mortality from './screens/Mortality'
import Expenses from './screens/Expenses'
import Debtors from './screens/Debtors'
import Reports from './screens/Reports'
import IncomeExpenditure from './screens/IncomeExpenditure'
import CostPerCrate from './screens/CostPerCrate'
import Settings from './screens/Settings'
import Staff from './screens/Staff'
import styles from './App.module.css'
import bgVideo from './assets/149275-795936702_medium.mp4'
import chickenLogo from './assets/chicken-logo.jpg'

function AppContent() {
  const { session } = useAuth()

  if (session === undefined) {
    return (
      <div className={styles.loadingScreen}>
        <video src={bgVideo} className={styles.loadingVideoBg} autoPlay loop muted playsInline />
        <div className={styles.loadingOverlay}>
          <img src={chickenLogo} alt="Eldesign Poultry" className={styles.loadingLogo} />
          <div className={styles.loadingName}>Eldesign Poultry</div>
        </div>
      </div>
    )
  }

  if (!session) return <LoginScreen />

  return (
    <MonthProvider>
      <AppShell>
        <Routes>
          <Route path="/" element={<Navigate to="/dashboard" replace />} />
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/production" element={<Production />} />
          <Route path="/sales" element={<Sales />} />
          <Route path="/feed" element={<FeedLog />} />
          <Route path="/health" element={<HealthRecords />} />
          <Route path="/mortality" element={<Mortality />} />
          <Route path="/expenses" element={<Expenses />} />
          <Route path="/debtors" element={<Debtors />} />
          <Route path="/reports" element={<Reports />} />
          <Route path="/income-expenditure" element={<IncomeExpenditure />} />
          <Route path="/cost-per-crate" element={<CostPerCrate />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/staff" element={<Staff />} />
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </Routes>
      </AppShell>
    </MonthProvider>
  )
}

export default function App() {
  return <AuthProvider><AppContent /></AuthProvider>
}
