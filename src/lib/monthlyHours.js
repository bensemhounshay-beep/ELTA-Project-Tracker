// Data behind the monthly presence chart (supervisor + worker screens):
// hours worked per month, against the monthly target set by the supervisor.
import { supabase } from './supabase'
import { countWorkingDays, monthlyTargetKey, workingDaysKey, HOURS_PER_WORKDAY } from './holidays'

// Same rule as the dashboard KPI: longer sessions are forgotten clock-outs.
const MAX_SESSION_HOURS = 12
const PAGE = 1000

// All closed sessions of a year. Paged, because Supabase returns at most 1000
// rows per request and a whole team easily exceeds that over a year.
export async function fetchYearSheets(workerIds, year) {
  const all = []
  if (workerIds.length === 0) return all
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabase.from('timesheets')
      .select('id,worker_id,date,check_in,check_out')
      .in('worker_id', workerIds)
      .gte('date', `${year}-01-01`)
      .lte('date', `${year}-12-31`)
      .not('check_in', 'is', null)
      .not('check_out', 'is', null)
      .order('id', { ascending: true })
      .range(from, from + PAGE - 1)
    if (error) throw error
    all.push(...data)
    if (data.length < PAGE) return all
  }
}

// ── Monthly targets ─────────────────────────────────────────────────────────
// Shape: { [month0]: { target_hours, working_days } } — null means "automatic".

function toMap(rows) {
  const map = {}
  ;(rows || []).forEach(r => {
    map[r.month - 1] = {
      target_hours: r.target_hours != null ? Number(r.target_hours) : null,
      working_days: r.working_days,
    }
  })
  return map
}

function mirrorLocally(key, value) {
  if (value == null) localStorage.removeItem(key)
  else localStorage.setItem(key, String(value))
}

function readLocal(year, m) {
  const target = parseFloat(localStorage.getItem(monthlyTargetKey(year, m)))
  const days = parseInt(localStorage.getItem(workingDaysKey(year, m)), 10)
  return { target_hours: target > 0 ? target : null, working_days: days > 0 ? days : null }
}

// The supervisor's own targets. The database wins; a target that so far only
// exists in this browser is uploaded once. localStorage stays as a mirror
// because the Excel export reads it.
export async function fetchSupervisorTargets(supervisorId, year) {
  const { data, error } = await supabase.from('monthly_targets')
    .select('month,target_hours,working_days')
    .eq('supervisor_id', supervisorId).eq('year', year)
  const map = error ? {} : toMap(data)
  for (let m = 0; m < 12; m++) {
    if (map[m]) {
      mirrorLocally(monthlyTargetKey(year, m), map[m].target_hours)
      mirrorLocally(workingDaysKey(year, m), map[m].working_days)
      continue
    }
    const local = readLocal(year, m)
    if (local.target_hours == null && local.working_days == null) continue
    map[m] = local
    if (!error) await saveSupervisorTarget(supervisorId, year, m, local)
  }
  return map
}

export async function saveSupervisorTarget(supervisorId, year, month0, { target_hours, working_days }) {
  mirrorLocally(monthlyTargetKey(year, month0), target_hours)
  mirrorLocally(workingDaysKey(year, month0), working_days)
  const { error } = await supabase.from('monthly_targets').upsert({
    supervisor_id: supervisorId, year, month: month0 + 1,
    target_hours, working_days, updated_at: new Date().toISOString(),
  }, { onConflict: 'supervisor_id,year,month' })
  return !error
}

// Targets that apply to a worker. With several supervisors, the most recently
// updated target of each month is used.
export async function fetchWorkerTargets(workerId, year) {
  const { data: links } = await supabase.from('worker_supervisors')
    .select('supervisor_id').eq('worker_id', workerId)
  const ids = (links || []).map(l => l.supervisor_id)
  if (ids.length === 0) return {}
  const { data } = await supabase.from('monthly_targets')
    .select('month,target_hours,working_days')
    .in('supervisor_id', ids).eq('year', year)
    .order('updated_at', { ascending: true })
  return toMap(data)
}

export function targetForMonth(targets, year, m, holidays) {
  const own = targets[m]
  if (own?.target_hours != null) return own.target_hours
  return (own?.working_days ?? countWorkingDays(year, m, null, holidays)) * HOURS_PER_WORKDAY
}

// ── Chart points ────────────────────────────────────────────────────────────
// One point per month, from the first month with hours up to the current one.
// `people` > 1 turns the totals into an average per worker (team chart).
export function buildMonthlyPoints({ sheets, targets, holidays, year, currentMonth, people = 1 }) {
  const hours = {}
  sheets.forEach(s => {
    if (!s.check_out) return
    const h = (new Date(s.check_out) - new Date(s.check_in)) / 3600000
    if (h <= 0 || h > MAX_SESSION_HOURS) return
    const m = parseInt(s.date.slice(5, 7), 10) - 1
    hours[m] = (hours[m] || 0) + h
  })
  const used = Object.keys(hours).map(Number)
  if (used.length === 0 || people < 1) return []
  const points = []
  for (let m = Math.min(...used); m <= currentMonth; m++) {
    points.push({
      month: m,
      year,
      hours: (hours[m] || 0) / people,
      target: targetForMonth(targets, year, m, holidays),
      inProgress: m === currentMonth,
    })
  }
  return points
}
