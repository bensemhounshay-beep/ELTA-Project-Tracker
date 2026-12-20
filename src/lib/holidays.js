// Holidays used to count working days / the יעד target.
//
// Source of truth is the admin-managed `public.holidays` table (see
// add_holidays_feature.sql) — nothing is auto-applied anymore. The Hebcal API
// is only used client-side as a *suggestion* list in the admin Holidays tab;
// an admin must explicitly add/confirm a date before it affects any calculation.
import { supabase } from './supabase'

// ── Confirmed holidays (the only thing calculations use) ────────────────────

// Full rows (id + label), for the admin Holidays management screen.
export async function fetchHolidayRows(year) {
  const { data } = await supabase
    .from('holidays')
    .select('id,date,label')
    .gte('date', `${year}-01-01`)
    .lte('date', `${year}-12-31`)
    .order('date', { ascending: true })
  return data || []
}

export async function fetchConfirmedHolidays(year) {
  const { data } = await supabase
    .from('holidays')
    .select('date,label')
    .gte('date', `${year}-01-01`)
    .lte('date', `${year}-12-31`)
  const set = new Set((data || []).map(h => h.date))
  set.labels = Object.fromEntries((data || []).map(h => [h.date, h.label]))
  return set
}

// ── Hebcal suggestions (admin Holidays tab only — never used for calculations) ──

const HEBCAL_CACHE_PREFIX = 'il_holidays_suggest_'

function hebcalUrl(year) {
  return `https://www.hebcal.com/hebcal?v=1&cfg=json&maj=on&min=off&mod=on&nx=off&year=${year}&month=x&ss=off&mf=off&c=off&il=1&M=on&s=off`
}

export async function fetchHebcalSuggestions(year) {
  const key = HEBCAL_CACHE_PREFIX + year
  const cached = sessionStorage.getItem(key)
  if (cached) {
    try { return JSON.parse(cached) } catch { /* fallthrough */ }
  }
  try {
    const res = await fetch(hebcalUrl(year))
    const data = await res.json()
    const items = (data.items || [])
      .filter(item => item.category === 'holiday' && item.yomtov)
      .map(item => ({ date: item.date.substring(0, 10), label: item.title }))
    sessionStorage.setItem(key, JSON.stringify(items))
    return items
  } catch {
    return []
  }
}

// ── Per-worker exceptions (a worker expected to work through a holiday) ─────

export async function fetchWorkerExceptions(workerIds, year) {
  const map = {}
  if (!workerIds || workerIds.length === 0) return map
  const { data } = await supabase
    .from('worker_holiday_exceptions')
    .select('worker_id,date,note')
    .in('worker_id', workerIds)
    .gte('date', `${year}-01-01`)
    .lte('date', `${year}-12-31`)
  ;(data || []).forEach(row => {
    if (!map[row.worker_id]) map[row.worker_id] = new Set()
    map[row.worker_id].add(row.date)
  })
  return map
}

// Holidays, minus the dates a specific worker is excepted from (i.e. still
// expected to work) — use this instead of the raw `holidays` set whenever a
// calculation is scoped to one worker.
export function effectiveHolidaysForWorker(holidays, workerExceptionDates) {
  if (!workerExceptionDates || workerExceptionDates.size === 0) return holidays
  const set = new Set([...holidays].filter(d => !workerExceptionDates.has(d)))
  return set
}

export function countWorkingDays(year, month, upToDay, holidays = new Set()) {
  const daysInMonth = new Date(year, month + 1, 0).getDate()
  const limit = upToDay != null ? Math.min(upToDay, daysInMonth) : daysInMonth
  let count = 0
  for (let d = 1; d <= limit; d++) {
    const dow = new Date(year, month, d).getDay()
    if (dow >= 5) continue // Fri=5, Sat=6 → weekend in Israel
    const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    if (!holidays.has(dateStr)) count++
  }
  return count
}

// localStorage key for manual working-days override per month
export function workingDaysKey(year, month) {
  return `kpi_working_days_${year}_${month}`
}

// localStorage key for manual monthly-hours-target override per month
export function monthlyTargetKey(year, month) {
  return `kpi_monthly_target_${year}_${month}`
}

// Standard work hours per working day (used to auto-compute the monthly hours target)
export const HOURS_PER_WORKDAY = 8.5
