const { net } = require('electron')

const TABLES = [
  { name: 'users',            conflictKey: 'id',                 exclude: ['invite_token', 'invite_expires_at'] },
  { name: 'flocks',           conflictKey: 'id',                 exclude: [] },
  { name: 'flock_movements',  conflictKey: 'id',                 exclude: [] },
  { name: 'production',       conflictKey: 'id',                 exclude: ['total_eggs', 'daily_yield_pct'] },
  { name: 'credit_customers', conflictKey: 'id',                 exclude: [] },
  { name: 'credit_sales',     conflictKey: 'id',                 exclude: ['amount_owed'] },
  { name: 'sales',            conflictKey: 'id',                 exclude: ['total_revenue', 'credit_customer_id', 'credit_sale_id'] },
  { name: 'advance_payments', conflictKey: 'id',                 exclude: [] },
  { name: 'advance_pickups',  conflictKey: 'id',                 exclude: [] },
  { name: 'domestic_usage',   conflictKey: 'id',                 exclude: [] },
  { name: 'expenses',         conflictKey: 'id',                 exclude: [] },
  { name: 'feed_log',         conflictKey: 'id',                 exclude: ['total_cost'] },
  { name: 'health_records',   conflictKey: 'id',                 exclude: [] },
  { name: 'monthly_balance',  conflictKey: 'month_year',         exclude: [] },
  { name: 'opening_stock',    conflictKey: 'month_year,flock_id', exclude: [] },
  { name: 'egg_prices',       conflictKey: 'id',                 exclude: [] },
  { name: 'settings',         conflictKey: 'key',                exclude: [], remoteTable: 'app_settings' },
  { name: 'debt_payments',    conflictKey: 'id',                 exclude: [] },
  { name: 'water_log',        conflictKey: 'id',                 exclude: [] },
  { name: 'other_income',     conflictKey: 'id',                 exclude: [] },
]

const EXCLUDE_MAP      = Object.fromEntries(TABLES.map(t => [t.name, t.exclude]))
const CONFLICT_MAP     = Object.fromEntries(TABLES.map(t => [t.name, t.conflictKey]))
const REMOTE_TABLE_MAP = Object.fromEntries(TABLES.map(t => [t.name, t.remoteTable || t.name]))

// Settings that must stay on this computer: API keys and passwords are never
// sent to Supabase, where anyone with the public anon key could read them.
const isSecretSetting = key => /(_key|_secret|password|token)$/i.test(String(key || ''))
const isSecretRow = (tableName, row) => tableName === 'settings' && isSecretSetting(row?.key)
const withoutSecrets = (tableName, rows) => tableName === 'settings' ? rows.filter(r => !isSecretSetting(r.key)) : rows

function isOnline() {
  return net.isOnline()
}

function stripColumns(rows, exclude) {
  if (!exclude.length) return rows
  return rows.map(row => {
    const clean = { ...row }
    exclude.forEach(col => delete clean[col])
    return clean
  })
}

function makeHeaders(supabaseKey) {
  return {
    apikey: supabaseKey,
    Authorization: `Bearer ${supabaseKey}`,
    'Content-Type': 'application/json',
    Prefer: 'resolution=merge-duplicates',
  }
}

async function upsertChunk(url, remoteTable, conflictKey, chunk, headers) {
  const res = await fetch(`${url}/rest/v1/${remoteTable}?on_conflict=${conflictKey}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(chunk),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => res.statusText)
    throw new Error(`HTTP ${res.status}: ${text}`)
  }
}

async function deleteRemote(url, remoteTable, conflictKey, payload, headers) {
  const keys = conflictKey.split(',')
  const filters = keys.map(k => `${k}=eq.${payload[k]}`).join('&')
  const res = await fetch(`${url}/rest/v1/${remoteTable}?${filters}`, {
    method: 'DELETE',
    headers,
  })
  if (!res.ok) {
    const text = await res.text().catch(() => res.statusText)
    throw new Error(`HTTP ${res.status}: ${text}`)
  }
}

// ─── PULL: Supabase → SQLite (Supabase wins on conflict) ─────────────────────
// This is the "source of truth" direction. Called on startup and periodically.

async function pullFromSupabase(db, supabaseUrl, supabaseKey) {
  const headers = makeHeaders(supabaseKey)
  const counts = {}
  const failedTables = []

  for (const { name, conflictKey, exclude, remoteTable } of TABLES) {
    const target = remoteTable || name
    try {
      const res = await fetch(`${supabaseUrl}/rest/v1/${target}?select=*`, { headers })
      if (!res.ok) {
        const text = await res.text().catch(() => res.statusText)
        throw new Error(`HTTP ${res.status}: ${text}`)
      }
      const rawRows = await res.json()
      if (!Array.isArray(rawRows) || rawRows.length === 0) { counts[name] = 0; continue }
      const rows = withoutSecrets(name, stripColumns(rawRows, exclude))
      if (rows.length === 0) { counts[name] = 0; continue }

      const cols = Object.keys(rows[0])
      const placeholders = cols.map(() => '?').join(', ')
      const conflictCols = conflictKey.split(',')
      const updateSet = cols
        .filter(c => !conflictCols.includes(c))
        .map(c => `${c} = excluded.${c}`)
        .join(', ')

      const stmt = updateSet.length
        ? db.prepare(`INSERT INTO ${name} (${cols.join(', ')}) VALUES (${placeholders})
            ON CONFLICT(${conflictKey}) DO UPDATE SET ${updateSet}`)
        : db.prepare(`INSERT OR IGNORE INTO ${name} (${cols.join(', ')}) VALUES (${placeholders})`)

      const insertMany = db.transaction(rowList => {
        for (const row of rowList) stmt.run(...cols.map(c => row[c] ?? null))
      })
      insertMany(rows)
      counts[name] = rows.length
    } catch (err) {
      console.error(`[pullFromSupabase] Failed table "${name}":`, err.message)
      failedTables.push(`${name} (${err.message})`)
    }
  }

  if (failedTables.length > 0) {
    return { success: false, error: `Pull failed:\n${failedTables.join('\n')}`, counts }
  }
  return { success: true, counts, syncedAt: new Date().toISOString() }
}

// ─── PUSH: SQLite → Supabase (full snapshot, used for manual sync) ────────────

async function pushToSupabase(db, supabaseUrl, supabaseKey) {
  const headers = makeHeaders(supabaseKey)
  const counts = {}
  const failedTables = []

  for (const { name, conflictKey, exclude, remoteTable } of TABLES) {
    const target = remoteTable || name
    try {
      const rows = db.prepare(`SELECT * FROM ${name}`).all()
      const cleaned = withoutSecrets(name, stripColumns(rows, exclude))
      for (let i = 0; i < cleaned.length; i += 500) {
        await upsertChunk(supabaseUrl, target, conflictKey, cleaned.slice(i, i + 500), headers)
      }
      counts[name] = cleaned.length
    } catch (err) {
      console.error(`[pushToSupabase] Failed table "${name}":`, err.message)
      failedTables.push(`${name} (${err.message})`)
    }
  }

  if (failedTables.length > 0) {
    return { success: false, error: `Push failed:\n${failedTables.join('\n')}`, failedTables }
  }
  return { success: true, counts, syncedAt: new Date().toISOString() }
}

// ─── SINGLE-RECORD WRITE: push immediately if online, queue if offline ────────

async function pushRecord(db, supabaseUrl, supabaseKey, tableName, operation, payload) {
  const conflictKey = CONFLICT_MAP[tableName] || 'id'
  const remoteTable = REMOTE_TABLE_MAP[tableName] || tableName
  const exclude     = EXCLUDE_MAP[tableName] || []
  const cleaned     = stripColumns([payload], exclude)[0]
  if (isSecretRow(tableName, cleaned)) return { queued: false, skipped: true }

  // Queue immediately if offline — no wasted round-trip
  if (!isOnline() || !supabaseUrl || !supabaseKey) {
    db.prepare(`
      INSERT INTO offline_queue (table_name, remote_table, operation, conflict_key, payload)
      VALUES (?, ?, ?, ?, ?)
    `).run(tableName, remoteTable, operation, conflictKey, JSON.stringify(cleaned))
    return { queued: true }
  }

  try {
    const headers = makeHeaders(supabaseKey)
    if (operation === 'delete') {
      await deleteRemote(supabaseUrl, remoteTable, conflictKey, cleaned, headers)
    } else {
      await upsertChunk(supabaseUrl, remoteTable, conflictKey, [cleaned], headers)
    }
    return { queued: false }
  } catch (err) {
    console.warn(`[pushRecord] Queuing ${operation} on ${tableName}:`, err.message)
    db.prepare(`
      INSERT INTO offline_queue (table_name, remote_table, operation, conflict_key, payload)
      VALUES (?, ?, ?, ?, ?)
    `).run(tableName, remoteTable, operation, conflictKey, JSON.stringify(cleaned))
    return { queued: true }
  }
}

// ─── FLUSH: replay queued offline writes in order ────────────────────────────

async function flushOfflineQueue(db, supabaseUrl, supabaseKey) {
  const queue = db.prepare('SELECT * FROM offline_queue ORDER BY id ASC').all()
  if (queue.length === 0) return { flushed: 0, remaining: 0 }

  const headers = makeHeaders(supabaseKey)
  let flushed = 0

  for (const item of queue) {
    try {
      const payload = JSON.parse(item.payload)
      if (item.remote_table === 'app_settings' && isSecretSetting(payload?.key)) {
        db.prepare('DELETE FROM offline_queue WHERE id = ?').run(item.id)
        continue
      }
      if (item.operation === 'delete') {
        await deleteRemote(supabaseUrl, item.remote_table, item.conflict_key, payload, headers)
      } else {
        await upsertChunk(supabaseUrl, item.remote_table, item.conflict_key, [payload], headers)
      }
      db.prepare('DELETE FROM offline_queue WHERE id = ?').run(item.id)
      flushed++
    } catch (err) {
      console.warn(`[flushOfflineQueue] Still failing item ${item.id}:`, err.message)
      break
    }
  }

  const remaining = db.prepare('SELECT COUNT(*) as c FROM offline_queue').get().c
  return { flushed, remaining }
}

// ─── AUTH HELPERS ─────────────────────────────────────────────────────────────

async function fetchUserFromSupabase(supabaseUrl, supabaseKey, email) {
  const headers = makeHeaders(supabaseKey)
  const res = await fetch(
    `${supabaseUrl}/rest/v1/users?email=eq.${encodeURIComponent(email)}&select=*&limit=1`,
    { headers }
  )
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const rows = await res.json()
  return rows[0] || null
}

module.exports = { pullFromSupabase, pushToSupabase, pushRecord, flushOfflineQueue, fetchUserFromSupabase, isOnline }
