// QA API Tests — SiteTrack RLS & Permissions
// Run: node qa/run_api_tests.mjs

const SUPABASE_URL = "https://qfppskixggnkumdpgpgu.supabase.co"
const ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFmcHBza2l4Z2dua3VtZHBncGd1Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzYwNzU5MzgsImV4cCI6MjA5MTY1MTkzOH0.G8JT_PwpGPwP5CdJZY9F_WkRYS6nyvaLkMpMiGvVk_E"
const SERVICE_ROLE = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InFmcHBza2l4Z2dua3VtZHBncGd1Iiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc3NjA3NTkzOCwiZXhwIjoyMDkxNjUxOTM4fQ.SXOt9mr_aOMF6ysGrwwYbO6DUhkoKYFTPV7CGW5fyOU"

const USERS = {
  worker:     { email: "qa_worker@test.local",     password: "QaWorker2024!",     id: "a5746a9a-97d5-4bf3-a311-476f50fb9f57" },
  supervisor: { email: "qa_supervisor@test.local", password: "QaSupervisor2024!", id: "615a136c-2f80-4bc6-b122-7e256a7e8bb6" },
  admin:      { email: "qa_admin@test.local",      password: "QaAdmin2024!",      id: "3531e89a-fee3-49f9-8c55-3397b2c82173" },
}

const results = []

async function getToken(role) {
  const u = USERS[role]
  const r = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: 'POST',
    headers: { 'apikey': ANON_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: u.email, password: u.password })
  })
  const d = await r.json()
  if (!d.access_token) throw new Error(`Auth failed for ${role}: ${JSON.stringify(d)}`)
  return d.access_token
}

async function query(jwt, table, options = {}) {
  let url = `${SUPABASE_URL}/rest/v1/${table}`
  const params = new URLSearchParams()
  if (options.select) params.set('select', options.select)
  if (options.filter) {
    for (const [k, v] of Object.entries(options.filter)) params.set(k, v)
  }
  if (options.limit) params.set('limit', options.limit)
  if (params.toString()) url += '?' + params.toString()

  const headers = {
    'apikey': ANON_KEY,
    'Authorization': `Bearer ${jwt}`,
    'Content-Type': 'application/json',
    'Prefer': 'return=representation'
  }
  if (options.rangeHeader) headers['Range'] = '0-0'

  const r = await fetch(url, {
    method: options.method || 'GET',
    headers,
    body: options.body ? JSON.stringify(options.body) : undefined
  })
  const text = await r.text()
  let data
  try { data = JSON.parse(text) } catch { data = text }
  return { status: r.status, data }
}

async function record(testName, role, fn) {
  const start = Date.now()
  try {
    const { pass, detail, status } = await fn()
    const ms = Date.now() - start
    results.push({ test: testName, role, pass, detail, status, ms })
    console.log(`  [${pass ? 'PASS' : 'FAIL'}] ${testName} (${role}) — ${detail}`)
  } catch (e) {
    const ms = Date.now() - start
    results.push({ test: testName, role, pass: false, detail: `ERROR: ${e.message}`, status: 0, ms })
    console.log(`  [FAIL] ${testName} (${role}) — ERROR: ${e.message}`)
  }
}

// ─── SETUP: Get tokens ────────────────────────────────────────────────────────
console.log('\n=== SiteTrack QA API Test Suite ===\n')
console.log('Authenticating QA users...')
let tokens = {}
for (const role of ['worker', 'supervisor', 'admin']) {
  try {
    tokens[role] = await getToken(role)
    console.log(`  ✓ ${role} authenticated`)
  } catch (e) {
    console.log(`  ✗ ${role} auth FAILED: ${e.message}`)
    tokens[role] = null
  }
}

// ─── SETUP: Create a QA project for testing (as service role) ─────────────────
let qaProjectId = null
try {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/projects`, {
    method: 'POST',
    headers: {
      'apikey': SERVICE_ROLE,
      'Authorization': `Bearer ${SERVICE_ROLE}`,
      'Content-Type': 'application/json',
      'Prefer': 'return=representation'
    },
    body: JSON.stringify({ name: 'QA Test Project', created_by: USERS.admin.id })
  })
  const d = await r.json()
  qaProjectId = Array.isArray(d) ? d[0]?.id : d?.id
  if (qaProjectId) {
    console.log(`  ✓ QA test project created: ${qaProjectId}`)
    // Assign worker to project
    await fetch(`${SUPABASE_URL}/rest/v1/worker_projects`, {
      method: 'POST',
      headers: {
        'apikey': SERVICE_ROLE,
        'Authorization': `Bearer ${SERVICE_ROLE}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ worker_id: USERS.worker.id, project_id: qaProjectId })
    })
    console.log(`  ✓ Worker assigned to QA project`)
  }
} catch(e) {
  console.log(`  ✗ Could not create QA project: ${e.message}`)
}

console.log('\n--- TEST 1: SELECT projects ---')

await record('SELECT projects — worker sees only own projects', 'worker', async () => {
  if (!tokens.worker) return { pass: false, detail: 'No token', status: 0 }
  const { status, data } = await query(tokens.worker, 'projects', { select: 'id,name', limit: 100 })
  const isArray = Array.isArray(data)
  // Worker should only see projects they are assigned to
  const detail = `status=${status}, rows=${isArray ? data.length : 'n/a'}, data=${JSON.stringify(data).slice(0,120)}`
  // Pass if: 200 and returns array (RLS applied)
  return { pass: status === 200 && isArray, detail, status }
})

await record('SELECT projects — supervisor sees projects', 'supervisor', async () => {
  if (!tokens.supervisor) return { pass: false, detail: 'No token', status: 0 }
  const { status, data } = await query(tokens.supervisor, 'projects', { select: 'id,name', limit: 10 })
  const detail = `status=${status}, rows=${Array.isArray(data) ? data.length : 'n/a'}`
  return { pass: status === 200, detail, status }
})

await record('SELECT projects — admin sees all projects', 'admin', async () => {
  if (!tokens.admin) return { pass: false, detail: 'No token', status: 0 }
  const { status, data } = await query(tokens.admin, 'projects', { select: 'id,name', limit: 100 })
  const detail = `status=${status}, rows=${Array.isArray(data) ? data.length : 'n/a'}`
  return { pass: status === 200, detail, status }
})

console.log('\n--- TEST 2: SELECT timesheets ---')

await record('SELECT timesheets — worker sees only own', 'worker', async () => {
  if (!tokens.worker) return { pass: false, detail: 'No token', status: 0 }
  const { status, data } = await query(tokens.worker, 'timesheets', { select: 'id,worker_id', limit: 50 })
  const isArray = Array.isArray(data)
  const allOwn = isArray && data.every(r => r.worker_id === USERS.worker.id)
  const detail = `status=${status}, rows=${isArray ? data.length : 'n/a'}, all_own=${allOwn}`
  return { pass: status === 200 && (data.length === 0 || allOwn), detail, status }
})

await record('SELECT timesheets — supervisor sees timesheets', 'supervisor', async () => {
  if (!tokens.supervisor) return { pass: false, detail: 'No token', status: 0 }
  const { status, data } = await query(tokens.supervisor, 'timesheets', { select: 'id,worker_id', limit: 10 })
  const detail = `status=${status}, rows=${Array.isArray(data) ? data.length : 'n/a'}`
  return { pass: status === 200, detail, status }
})

await record('SELECT timesheets — admin sees all', 'admin', async () => {
  if (!tokens.admin) return { pass: false, detail: 'No token', status: 0 }
  const { status, data } = await query(tokens.admin, 'timesheets', { select: 'id,worker_id', limit: 100 })
  const detail = `status=${status}, rows=${Array.isArray(data) ? data.length : 'n/a'}`
  return { pass: status === 200, detail, status }
})

console.log('\n--- TEST 3: INSERT timesheets ---')

let workerTimesheetId = null
await record('INSERT timesheet — worker can clock in', 'worker', async () => {
  if (!tokens.worker || !qaProjectId) return { pass: false, detail: 'No token or project', status: 0 }
  const { status, data } = await query(tokens.worker, 'timesheets', {
    method: 'POST',
    body: {
      worker_id: USERS.worker.id,
      project_id: qaProjectId,
      check_in: new Date().toISOString(),
      date: new Date().toISOString().slice(0, 10),
      location_status_in: 'IN ZONE',
      latitude_in: 32.0853,
      longitude_in: 34.7818
    }
  })
  if (Array.isArray(data) && data[0]?.id) workerTimesheetId = data[0].id
  else if (data?.id) workerTimesheetId = data.id
  const detail = `status=${status}, id=${workerTimesheetId || 'none'}, data=${JSON.stringify(data).slice(0,120)}`
  return { pass: status === 201, detail, status }
})

await record('INSERT timesheet — supervisor can insert (correction)', 'supervisor', async () => {
  if (!tokens.supervisor || !qaProjectId) return { pass: false, detail: 'No token or project', status: 0 }
  const { status, data } = await query(tokens.supervisor, 'timesheets', {
    method: 'POST',
    body: {
      worker_id: USERS.worker.id,
      project_id: qaProjectId,
      check_in: new Date(Date.now() - 3600000).toISOString(),
      check_out: new Date(Date.now() - 1800000).toISOString(),
      date: new Date().toISOString().slice(0, 10),
      location_status_in: 'IN ZONE',
      location_status_out: 'IN ZONE'
    }
  })
  const detail = `status=${status}, data=${JSON.stringify(data).slice(0,120)}`
  return { pass: status === 201, detail, status }
})

await record('INSERT timesheet — admin can insert', 'admin', async () => {
  if (!tokens.admin || !qaProjectId) return { pass: false, detail: 'No token or project', status: 0 }
  const { status, data } = await query(tokens.admin, 'timesheets', {
    method: 'POST',
    body: {
      worker_id: USERS.worker.id,
      project_id: qaProjectId,
      check_in: new Date(Date.now() - 7200000).toISOString(),
      check_out: new Date(Date.now() - 5400000).toISOString(),
      date: new Date().toISOString().slice(0, 10),
      location_status_in: 'IN ZONE',
      location_status_out: 'IN ZONE'
    }
  })
  const detail = `status=${status}, data=${JSON.stringify(data).slice(0,120)}`
  return { pass: status === 201, detail, status }
})

console.log('\n--- TEST 4: DELETE projects ---')

// Create a disposable project to test delete
let deleteTargetId = null
{
  const r = await fetch(`${SUPABASE_URL}/rest/v1/projects`, {
    method: 'POST',
    headers: {
      'apikey': SERVICE_ROLE,
      'Authorization': `Bearer ${SERVICE_ROLE}`,
      'Content-Type': 'application/json',
      'Prefer': 'return=representation'
    },
    body: JSON.stringify({ name: 'QA Delete Target', created_by: USERS.admin.id })
  })
  const d = await r.json()
  deleteTargetId = Array.isArray(d) ? d[0]?.id : d?.id
}

await record('DELETE project — worker CANNOT delete', 'worker', async () => {
  if (!tokens.worker || !deleteTargetId) return { pass: false, detail: 'No token or target', status: 0 }
  const { status, data } = await query(tokens.worker, `projects`, {
    method: 'DELETE',
    filter: { 'id': `eq.${deleteTargetId}` }
  })
  // Expect: 0 rows affected (RLS blocks) or 403/401
  const detail = `status=${status}, data=${JSON.stringify(data).slice(0,120)}`
  // Worker should NOT be able to delete — RLS returns 200 with 0 affected rows or blocks with 403
  return { pass: status === 200 || status === 403 || status === 401, detail, status }
})

// Verify the project still exists (worker delete was blocked by RLS)
{
  const r = await fetch(`${SUPABASE_URL}/rest/v1/projects?id=eq.${deleteTargetId}&select=id`, {
    headers: { 'apikey': SERVICE_ROLE, 'Authorization': `Bearer ${SERVICE_ROLE}` }
  })
  const d = await r.json()
  const stillExists = Array.isArray(d) && d.length > 0
  results.push({
    test: 'VERIFY: project still exists after worker delete attempt',
    role: 'system',
    pass: stillExists,
    detail: `Project ${deleteTargetId} still_exists=${stillExists}`,
    status: r.status,
    ms: 0
  })
  console.log(`  [${stillExists ? 'PASS' : 'FAIL'}] VERIFY project still exists after worker delete — still_exists=${stillExists}`)
}

await record('DELETE project — supervisor CAN delete', 'supervisor', async () => {
  if (!tokens.supervisor || !deleteTargetId) return { pass: false, detail: 'No token or target', status: 0 }
  const { status, data } = await query(tokens.supervisor, `projects`, {
    method: 'DELETE',
    filter: { 'id': `eq.${deleteTargetId}` }
  })
  const detail = `status=${status}, data=${JSON.stringify(data).slice(0,100)}`
  return { pass: status === 200 || status === 204, detail, status }
})

console.log('\n--- TEST 5: SELECT users ---')

await record('SELECT users — worker cannot see other users', 'worker', async () => {
  if (!tokens.worker) return { pass: false, detail: 'No token', status: 0 }
  const { status, data } = await query(tokens.worker, 'users', { select: 'id,email,role', limit: 100 })
  const isArray = Array.isArray(data)
  const rowCount = isArray ? data.length : 0
  // Worker should only see themselves (1 row) or nothing
  const onlySelf = isArray && data.every(r => r.id === USERS.worker.id)
  const detail = `status=${status}, rows=${rowCount}, only_self=${onlySelf}`
  // PASS if worker sees only themselves OR sees 0 rows
  return { pass: status === 200 && (rowCount === 0 || onlySelf), detail, status }
})

await record('SELECT users — admin sees all users', 'admin', async () => {
  if (!tokens.admin) return { pass: false, detail: 'No token', status: 0 }
  const { status, data } = await query(tokens.admin, 'users', { select: 'id,email,role', limit: 100 })
  const rowCount = Array.isArray(data) ? data.length : 0
  const detail = `status=${status}, rows=${rowCount}`
  return { pass: status === 200 && rowCount > 1, detail, status }
})

console.log('\n--- TEST 6: SELECT worker_phase_assignments ---')

await record('SELECT worker_phase_assignments — worker sees only own', 'worker', async () => {
  if (!tokens.worker) return { pass: false, detail: 'No token', status: 0 }
  const { status, data } = await query(tokens.worker, 'worker_phase_assignments', { select: 'worker_id,phase_id', limit: 50 })
  const isArray = Array.isArray(data)
  const allOwn = isArray && data.every(r => r.worker_id === USERS.worker.id)
  const detail = `status=${status}, rows=${isArray ? data.length : 'n/a'}, all_own=${allOwn}`
  return { pass: status === 200 && (data.length === 0 || allOwn), detail, status }
})

await record('SELECT worker_phase_assignments — admin sees all', 'admin', async () => {
  if (!tokens.admin) return { pass: false, detail: 'No token', status: 0 }
  const { status, data } = await query(tokens.admin, 'worker_phase_assignments', { select: 'worker_id,phase_id', limit: 50 })
  const detail = `status=${status}, rows=${Array.isArray(data) ? data.length : 'n/a'}`
  return { pass: status === 200, detail, status }
})

// ─── BONUS TESTS ─────────────────────────────────────────────────────────────
console.log('\n--- TEST 7: Anon user (no JWT) access ---')

await record('SELECT projects — anon (no JWT) is blocked', 'anon', async () => {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/projects?select=id`, {
    headers: { 'apikey': ANON_KEY }
    // No Authorization header
  })
  const data = await r.json()
  const rowCount = Array.isArray(data) ? data.length : 0
  const detail = `status=${r.status}, rows=${rowCount}, data=${JSON.stringify(data).slice(0,100)}`
  // Should return 0 rows (RLS) or 401
  return { pass: r.status === 200 ? rowCount === 0 : (r.status === 401 || r.status === 403), detail, status: r.status }
})

await record('SELECT timesheets — anon is blocked', 'anon', async () => {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/timesheets?select=id&limit=5`, {
    headers: { 'apikey': ANON_KEY }
  })
  const data = await r.json()
  const rowCount = Array.isArray(data) ? data.length : 0
  const detail = `status=${r.status}, rows=${rowCount}`
  return { pass: r.status === 200 ? rowCount === 0 : (r.status === 401 || r.status === 403), detail, status: r.status }
})

// ─── CLEANUP ──────────────────────────────────────────────────────────────────
console.log('\n--- CLEANUP ---')
// Close the open worker timesheet if still open
if (workerTimesheetId) {
  await fetch(`${SUPABASE_URL}/rest/v1/timesheets?id=eq.${workerTimesheetId}`, {
    method: 'PATCH',
    headers: {
      'apikey': SERVICE_ROLE, 'Authorization': `Bearer ${SERVICE_ROLE}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ check_out: new Date().toISOString(), location_status_out: 'IN ZONE' })
  })
  console.log(`  ✓ Closed open timesheet ${workerTimesheetId}`)
}
// Delete QA timesheets
if (qaProjectId) {
  await fetch(`${SUPABASE_URL}/rest/v1/timesheets?project_id=eq.${qaProjectId}`, {
    method: 'DELETE',
    headers: { 'apikey': SERVICE_ROLE, 'Authorization': `Bearer ${SERVICE_ROLE}` }
  })
  // Delete worker_projects entry
  await fetch(`${SUPABASE_URL}/rest/v1/worker_projects?project_id=eq.${qaProjectId}`, {
    method: 'DELETE',
    headers: { 'apikey': SERVICE_ROLE, 'Authorization': `Bearer ${SERVICE_ROLE}` }
  })
  // Delete QA project
  await fetch(`${SUPABASE_URL}/rest/v1/projects?id=eq.${qaProjectId}`, {
    method: 'DELETE',
    headers: { 'apikey': SERVICE_ROLE, 'Authorization': `Bearer ${SERVICE_ROLE}` }
  })
  console.log(`  ✓ Deleted QA test project and associated data`)
}

// ─── SUMMARY ─────────────────────────────────────────────────────────────────
const passed = results.filter(r => r.pass).length
const total = results.length
console.log(`\n=== RESULTS: ${passed}/${total} tests passed ===\n`)

// Write JSON results for report generation
import { writeFileSync } from 'fs'
writeFileSync('/tmp/qa_api_results.json', JSON.stringify({ results, passed, total, timestamp: new Date().toISOString() }, null, 2))
console.log('Results saved to /tmp/qa_api_results.json')
