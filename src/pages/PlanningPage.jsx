import { useState, useEffect, useCallback } from 'react'
import { fetchConfirmedHolidays, countWorkingDays, HOURS_PER_WORKDAY } from '../lib/holidays'

// Planning's own overrides, per month. Separate from the supervisor's keys,
// which are uploaded to monthly_targets when a supervisor uses the same browser.
const planTargetKey      = (year, month0) => `plan_monthly_target_${year}_${month0}`
const planWorkingDaysKey = (year, month0) => `plan_working_days_${year}_${month0}`

// Hours expected in a month: manual override, else working days × 8.5h.
function monthTargetHours(year, month0, holidays) {
  const target = parseFloat(localStorage.getItem(planTargetKey(year, month0)))
  if (target > 0) return target
  const days = parseInt(localStorage.getItem(planWorkingDaysKey(year, month0)), 10)
  return (days > 0 ? days : countWorkingDays(year, month0, null, holidays)) * HOURS_PER_WORKDAY
}
import { useAuth } from '../context/AuthContext'
import { useLanguage } from '../context/LanguageContext'
import { supabase } from '../lib/supabase'
import AppLayout from '../components/AppLayout'
import { useIsMobile } from '../lib/hooks'
import DatePicker from '../components/DatePicker'
import ExcelJS from 'exceljs'
import { renderTeamKpiChartPNG } from '../lib/kpiChart'

// ── Helpers ───────────────────────────────────────────────────────────────────

function today() { return new Date().toISOString().slice(0, 10) }
function localToday() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`
}
function firstOfMonth(y, m) { return `${y}-${String(m).padStart(2,'0')}-01` }
function lastOfMonth(y, m) { return new Date(y, m, 0).toISOString().slice(0, 10) }
// `type="number"` renders with a locale decimal separator (comma on a French/Hebrew
// OS) and there's no way to force it to "." — so decimal fields use type="text"
// with this sanitizer instead: strips everything but digits/dot and always
// normalizes a typed "," to ".".
function sanitizeDecimalInput(raw) {
  let v = raw.replace(/,/g, '.').replace(/[^0-9.]/g, '')
  const dot = v.indexOf('.')
  if (dot !== -1) v = v.slice(0, dot + 1) + v.slice(dot + 1).replace(/\./g, '')
  return v
}
function formatTime(ts) {
  if (!ts) return '—'
  return new Date(ts).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
}
function formatDate(d) {
  if (!d) return '—'
  return new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
}
function formatElapsed(ms) {
  if (!ms || ms < 0) return '—'
  const s = Math.floor(ms / 1000)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  return `${String(h).padStart(2,'0')}h${String(m).padStart(2,'0')}`
}
function getDuration(checkIn, checkOut) {
  if (!checkIn || !checkOut) return null
  return new Date(checkOut) - new Date(checkIn)
}
function getAnomaly(row) {
  if (row.is_anomaly) return 'ANOMALY'
  if (row.check_in && !row.check_out) return 'MISSING CHECK-OUT'
  if (!row.check_in && row.check_out) return 'MISSING CHECK-IN'
  if (row.check_in && row.check_out) {
    const h = (new Date(row.check_out) - new Date(row.check_in)) / 3600000
    if (h > 13) return 'OVERTIME'
  }
  return 'OK'
}
// ── Design tokens ─────────────────────────────────────────────────────────────

const C = {
  bg:          'oklch(0.99 0.002 240)',
  surface:     'oklch(0.96 0.006 240)',
  surfaceHov:  'oklch(0.93 0.008 240)',
  border:      'oklch(0.88 0.015 240)',
  accent:      'oklch(0.32 0.12 250)',
  accentHov:   'oklch(0.26 0.11 250)',
  accentBg:    'oklch(0.93 0.04 250)',
  accentBorder:'oklch(0.78 0.10 250)',
  textPrimary: 'oklch(0.22 0.07 255)',
  textMuted:   'oklch(0.45 0.05 250)',
  textDim:     'oklch(0.62 0.03 245)',
  greenBg:     'oklch(0.95 0.03 155)',
  greenBorder: 'oklch(0.78 0.10 155)',
  greenText:   'oklch(0.32 0.14 155)',
  greenDot:    'oklch(0.48 0.18 155)',
  redBg:       'oklch(0.96 0.02 15)',
  redBorder:   'oklch(0.78 0.12 15)',
  redText:     'oklch(0.38 0.18 15)',
}

const inputStyle = {
  background: C.bg, border: `1px solid ${C.border}`, borderRadius: 7,
  padding: '9px 12px', color: C.textPrimary, fontSize: 14,
  fontFamily: 'inherit', width: '100%', boxSizing: 'border-box',
}
const labelStyle = { fontSize: 12, fontWeight: 500, color: C.textMuted, display: 'block', marginBottom: 5 }
const thStyle = { fontSize: 11, fontWeight: 600, color: C.textDim, textTransform: 'uppercase', letterSpacing: '0.06em', padding: '10px 14px', textAlign: 'start', fontFamily: 'inherit' }
const tdStyle = { padding: '11px 14px', fontSize: 14, color: C.textPrimary, textAlign: 'start' }

// ── Small shared components ───────────────────────────────────────────────────

function Spinner() {
  return (
    <div style={{
      width: 18, height: 18, border: `2px solid ${C.border}`,
      borderTopColor: C.accent, borderRadius: '50%',
      animation: 'spin 0.7s linear infinite', margin: '0 auto',
    }} />
  )
}

function ZoneBadge({ status }) {
  const { t } = useLanguage()
  if (!status) return <span style={{ color: C.textDim, fontSize: 12 }}>—</span>
  const ok = status === 'IN ZONE'
  const manual = status === 'MANUAL'
  const label = ok ? t('zone.inZone') : manual ? t('zone.manual') : t('zone.outOfZone')
  return (
    <span style={{
      fontSize: 11, fontWeight: 500, padding: '3px 8px', borderRadius: 20,
      background: ok ? C.greenBg : manual ? C.accentBg : C.redBg,
      border: `1px solid ${ok ? C.greenBorder : manual ? C.accentBorder : C.redBorder}`,
      color: ok ? C.greenText : manual ? C.accent : C.redText,
    }}>
      {label}
    </span>
  )
}

function AnomalyBadge({ anomaly }) {
  const { t } = useLanguage()
  if (anomaly === 'OK') return <span style={{ color: C.greenText, fontSize: 12, fontWeight: 500 }}>{t('anomaly.ok')}</span>
  if (anomaly === 'ANOMALY') return (
    <span style={{
      fontSize: 11, fontWeight: 700, color: 'oklch(0.75 0.16 55)',
      background: 'oklch(0.20 0.05 55)', border: '1px solid oklch(0.38 0.12 55)',
      padding: '2px 8px', borderRadius: 20,
    }}>{t('anomaly.anomaly')}</span>
  )
  if (anomaly === 'MISSING CHECK-OUT') return <span style={{ color: C.redText, fontSize: 12, fontWeight: 500 }}>{t('anomaly.missingOut')}</span>
  if (anomaly === 'MISSING CHECK-IN') return <span style={{ color: C.redText, fontSize: 12, fontWeight: 500 }}>{t('anomaly.missingIn')}</span>
  if (anomaly === 'OVERTIME') return <span style={{ color: 'oklch(0.75 0.16 55)', fontSize: 12, fontWeight: 500 }}>{t('anomaly.overtime')}</span>
  return <span style={{ color: C.redText, fontSize: 12, fontWeight: 500 }}>{anomaly}</span>
}

// ── DASHBOARD TAB ─────────────────────────────────────────────────────────────

function DashboardTab({ workers, projects }) {
  const { t, dir } = useLanguage()
  const isMobile = useIsMobile()
  const [activeSessions,   setActiveSessions]   = useState([])
  const [todayArrivals,    setTodayArrivals]     = useState([])
  const [monthlySheets,    setMonthlySheets]     = useState([])
  const [now,              setNow]               = useState(Date.now())
  const [selectedWorker,   setSelectedWorker]    = useState(null)
  const nowForInit = new Date()
  // null = automatic (working days × 8.5h)
  const [monthlyTargetOverride, setMonthlyTargetOverride] = useState(() => {
    const v = parseFloat(localStorage.getItem(planTargetKey(nowForInit.getFullYear(), nowForInit.getMonth())))
    return v > 0 ? v : null
  })
  const [targetInput, setTargetInput] = useState(() => monthlyTargetOverride != null ? String(monthlyTargetOverride) : '')
  const [holidays, setHolidays] = useState(new Set())
  const [workingDaysOverride, setWorkingDaysOverride] = useState(() => {
    const v = localStorage.getItem(planWorkingDaysKey(nowForInit.getFullYear(), nowForInit.getMonth()))
    return v ? parseInt(v, 10) : null
  })
  const [workingDaysInput, setWorkingDaysInput] = useState(() => {
    const v = localStorage.getItem(planWorkingDaysKey(nowForInit.getFullYear(), nowForInit.getMonth()))
    return v || ''
  })

  const load = useCallback(async () => {
    const todayStr = today()
    const nowDate  = new Date()
    const monthStart = `${nowDate.getFullYear()}-${String(nowDate.getMonth() + 1).padStart(2,'0')}-01`
    const [{ data: active }, { data: arrivals }, { data: monthly }] = await Promise.all([
      supabase.from('timesheets').select('id,worker_id,project_id,check_in,location_status_in').is('check_out', null).not('check_in', 'is', null).eq('date', todayStr),
      supabase.from('timesheets').select('id,worker_id,project_id,check_in,check_out,location_status_in,project_codes(code)').eq('date', todayStr).not('check_in', 'is', null).order('check_in', { ascending: true }),
      supabase.from('timesheets').select('worker_id,check_in,check_out').gte('date', monthStart).not('check_in', 'is', null).not('check_out', 'is', null),
    ])
    setActiveSessions(active || [])
    setTodayArrivals(arrivals || [])
    setMonthlySheets(monthly || [])
  }, [])

  useEffect(() => { load() }, [load])
  useEffect(() => {
    const ch = supabase.channel('plan-dashboard-rt').on('postgres_changes', { event: '*', schema: 'public', table: 'timesheets' }, load).subscribe()
    const iv = setInterval(() => setNow(Date.now()), 1000)
    return () => { supabase.removeChannel(ch); clearInterval(iv) }
  }, [load])
  useEffect(() => {
    fetchConfirmedHolidays(new Date().getFullYear()).then(setHolidays)
  }, [])

  // Deduplicate arrivals
  const seen = {}
  todayArrivals.forEach(row => {
    if (!seen[row.worker_id] || row.check_in < seen[row.worker_id].check_in) seen[row.worker_id] = row
  })
  const uniqueArrivals = Object.values(seen).sort((a, b) => a.check_in < b.check_in ? -1 : 1)

  // Presence KPI
  const nowDate = new Date(now)
  const kpiYear  = nowDate.getFullYear()
  const kpiMonth = nowDate.getMonth()
  const kpiDay   = nowDate.getDate()
  const autoTotalWorkingDays   = countWorkingDays(kpiYear, kpiMonth, null, holidays)
  const autoElapsedWorkingDays = countWorkingDays(kpiYear, kpiMonth, kpiDay, holidays)
  const totalWorkingDays   = workingDaysOverride ?? autoTotalWorkingDays
  const elapsedWorkingDays = workingDaysOverride != null
    ? Math.min(autoElapsedWorkingDays, workingDaysOverride)
    : autoElapsedWorkingDays
  const autoMonthlyTarget = totalWorkingDays * HOURS_PER_WORKDAY
  const monthlyTarget     = monthlyTargetOverride ?? autoMonthlyTarget
  function saveTarget(val) {
    setMonthlyTargetOverride(val)
    setTargetInput(val != null ? String(val) : '')
    if (val != null) localStorage.setItem(planTargetKey(kpiYear, kpiMonth), String(val))
    else localStorage.removeItem(planTargetKey(kpiYear, kpiMonth))
  }
  const workerActualHours = {}
  monthlySheets.forEach(s => {
    if (!s.check_out) return
    const hours = (new Date(s.check_out).getTime() - new Date(s.check_in).getTime()) / 3600000
    if (hours > 12) return
    workerActualHours[s.worker_id] = (workerActualHours[s.worker_id] || 0) + hours
  })
  const totalActual = Object.values(workerActualHours).reduce((a, b) => a + b, 0)
  const teamRate = workers.length > 0 && monthlyTarget > 0
    ? Math.round(totalActual / (workers.length * monthlyTarget) * 100)
    : 0
  const expectedRate = totalWorkingDays > 0
    ? Math.round(elapsedWorkingDays / totalWorkingDays * 100)
    : 0

  // Worker detail modal
  const WorkerDetailModal = selectedWorker ? (() => {
    const workerSessions = todayArrivals.filter(s => s.worker_id === selectedWorker.id)
    let totalMs = 0
    workerSessions.forEach(s => {
      const out = s.check_out ? new Date(s.check_out).getTime() : now
      totalMs += out - new Date(s.check_in).getTime()
    })
    return (
      <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(4px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 50, padding: 16 }}>
        <div dir={dir} style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 14, width: '100%', maxWidth: 520, maxHeight: '80vh', display: 'flex', flexDirection: 'column', boxShadow: '0 8px 32px rgba(0,0,0,0.12)' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 20px', borderBottom: `1px solid ${C.border}`, flexShrink: 0 }}>
            <div>
              <p style={{ fontSize: 16, fontWeight: 700, color: C.textPrimary }}>{selectedWorker.firstname} {selectedWorker.name}</p>
              <p style={{ fontSize: 12, color: C.textDim, marginTop: 2 }}>{t('dash.workerDetail')}</p>
            </div>
            <button onClick={() => setSelectedWorker(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.textDim, display: 'flex', padding: 4 }}
              onMouseEnter={e => e.currentTarget.style.color = C.textPrimary}
              onMouseLeave={e => e.currentTarget.style.color = C.textDim}>
              <svg width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"><path d="M6 18L18 6M6 6l12 12" /></svg>
            </button>
          </div>
          <div style={{ overflowY: 'auto', flex: 1 }}>
            {workerSessions.length === 0 ? (
              <p style={{ padding: '32px 20px', textAlign: 'center', color: C.textDim, fontSize: 14 }}>{t('dash.noTodayArrivals')}</p>
            ) : (
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead style={{ position: 'sticky', top: 0, background: C.surface, zIndex: 1 }}>
                  <tr>
                    {[t('table.project'), t('projTab.activityCode'), t('table.checkin'), t('table.checkout'), t('table.duration')].map(h => (
                      <th key={h} style={thStyle}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {workerSessions.map(s => {
                    const proj = projects.find(p => p.id === s.project_id)
                    const isOngoing = !s.check_out
                    const durMs = (isOngoing ? now : new Date(s.check_out).getTime()) - new Date(s.check_in).getTime()
                    return (
                      <tr key={s.id}>
                        <td style={{ ...tdStyle, borderTop: `1px solid ${C.border}`, fontWeight: 500 }}>{proj?.name || '—'}</td>
                        <td style={{ ...tdStyle, borderTop: `1px solid ${C.border}`, fontFamily: 'ui-monospace, monospace', fontSize: 12, color: C.accent }}>{s.project_codes?.code || '—'}</td>
                        <td style={{ ...tdStyle, borderTop: `1px solid ${C.border}`, fontFamily: 'ui-monospace, monospace', color: C.textMuted }}>{formatTime(s.check_in)}</td>
                        <td style={{ ...tdStyle, borderTop: `1px solid ${C.border}`, fontFamily: 'ui-monospace, monospace', color: isOngoing ? C.greenText : C.textMuted }}>
                          {isOngoing
                            ? <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}><span style={{ width: 6, height: 6, borderRadius: '50%', background: C.greenDot, animation: 'pulse 1.5s infinite' }} />{t('dash.ongoing')}</span>
                            : formatTime(s.check_out)}
                        </td>
                        <td style={{ ...tdStyle, borderTop: `1px solid ${C.border}`, fontFamily: 'ui-monospace, monospace', color: C.accent }}>{formatElapsed(durMs)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            )}
          </div>
          {workerSessions.length > 0 && (
            <div style={{ borderTop: `1px solid ${C.border}`, padding: '12px 20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexShrink: 0 }}>
              <span style={{ fontSize: 13, fontWeight: 600, color: C.textMuted }}>{t('dash.totalTime')}</span>
              <span style={{ fontFamily: 'ui-monospace, monospace', fontSize: 15, fontWeight: 700, color: C.accent }}>{formatElapsed(totalMs)}</span>
            </div>
          )}
        </div>
      </div>
    )
  })() : null

  return (
    <>
      {WorkerDetailModal}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14, ...(isMobile ? {} : { height: 'calc(100vh - 188px)', minHeight: 360 }) }}>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexShrink: 0 }}>
          <h2 style={{ fontSize: 18, fontWeight: 700, color: C.textPrimary }}>{t('sup.tab.dashboard')}</h2>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, background: C.greenBg, border: `1px solid ${C.greenBorder}`, borderRadius: 20, padding: '5px 12px' }}>
            <span style={{ width: 7, height: 7, borderRadius: '50%', background: C.greenDot, animation: activeSessions.length > 0 ? 'pulse 1.5s infinite' : 'none' }} />
            <span style={{ fontSize: 13, fontWeight: 600, color: C.greenText }}>
              {activeSessions.length} {t('dash.activeNow')}
            </span>
          </div>
        </div>

        {/* Presence KPI */}
        <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 10, padding: '12px 16px', display: 'flex', alignItems: 'center', gap: 20, flexShrink: 0, flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flex: 1, minWidth: 220 }}>
            <div>
              <p style={{ fontSize: 13, fontWeight: 600, color: C.textPrimary, marginBottom: 2 }}>{t('kpi.teamPresence')}</p>
              <p style={{ fontSize: 11, color: C.textDim }}>{elapsedWorkingDays}/{totalWorkingDays} {t('kpi.workingDays')}</p>
            </div>
            <div style={{ flex: 1, height: 8, background: C.border, borderRadius: 999, position: 'relative', minWidth: 80 }}>
              <div style={{ position: 'absolute', inset: '0 auto 0 0', width: `${Math.min(teamRate, 100)}%`, background: teamRate >= expectedRate ? C.greenDot : teamRate >= expectedRate * 0.8 ? 'oklch(0.72 0.18 55)' : 'oklch(0.58 0.22 25)', borderRadius: 999, transition: 'width 0.4s' }} />
              {expectedRate > 0 && expectedRate < 100 && (
                <div style={{ position: 'absolute', top: -4, bottom: -4, left: `${expectedRate}%`, width: 3, background: 'oklch(0.35 0.08 240)', borderRadius: 999, transform: 'translateX(-50%)' }} />
              )}
            </div>
            <div style={{ textAlign: 'end', minWidth: 70 }}>
              <span style={{ fontFamily: 'ui-monospace, monospace', fontSize: 17, fontWeight: 700, color: teamRate >= expectedRate ? C.greenText : teamRate >= expectedRate * 0.8 ? 'oklch(0.55 0.18 55)' : 'oklch(0.46 0.2 25)' }}>{teamRate}%</span>
              <p style={{ fontSize: 13, fontWeight: 600, color: C.textMuted, marginTop: 2 }}>{t('kpi.expected')} {expectedRate}%</p>
            </div>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexShrink: 0, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <label style={{ fontSize: 12, color: C.textMuted, fontWeight: 500, whiteSpace: 'nowrap' }}>{t('kpi.monthlyTarget')}</label>
              <input
                type="number" min="1" max="744" step="0.5"
                placeholder={String(autoMonthlyTarget)}
                value={targetInput}
                onChange={e => setTargetInput(e.target.value)}
                onBlur={() => {
                  const val = parseFloat(targetInput)
                  saveTarget(val > 0 && val <= 744 ? val : null)
                }}
                style={{ width: 72, padding: '5px 8px', borderRadius: 6, border: `1px solid ${monthlyTargetOverride != null ? C.accent : C.border}`, background: C.bg, color: C.textPrimary, fontFamily: 'inherit', fontSize: 13, outline: 'none' }}
              />
              {monthlyTargetOverride != null ? (
                <button
                  onClick={() => saveTarget(null)}
                  title="Reset to auto"
                  style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.textDim, fontSize: 16, lineHeight: 1, padding: 2 }}
                >×</button>
              ) : (
                <span style={{ fontSize: 11, color: C.textDim, whiteSpace: 'nowrap' }}>auto</span>
              )}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <label style={{ fontSize: 12, color: C.textMuted, fontWeight: 500, whiteSpace: 'nowrap' }}>{t('kpi.workingDaysTarget')}</label>
              <input
                type="number" min="1"
                placeholder={String(autoTotalWorkingDays)}
                value={workingDaysInput}
                onChange={e => setWorkingDaysInput(e.target.value)}
                onBlur={() => {
                  const val = parseInt(workingDaysInput, 10)
                  if (!isNaN(val) && val > 0) {
                    setWorkingDaysOverride(val)
                    localStorage.setItem(planWorkingDaysKey(kpiYear, kpiMonth), String(val))
                  } else {
                    setWorkingDaysOverride(null)
                    setWorkingDaysInput('')
                    localStorage.removeItem(planWorkingDaysKey(kpiYear, kpiMonth))
                  }
                }}
                style={{ width: 64, padding: '5px 8px', borderRadius: 6, border: `1px solid ${workingDaysOverride != null ? C.accent : C.border}`, background: C.bg, color: C.textPrimary, fontFamily: 'inherit', fontSize: 13, outline: 'none' }}
              />
              {workingDaysOverride != null && (
                <button
                  onClick={() => {
                    setWorkingDaysOverride(null)
                    setWorkingDaysInput('')
                    localStorage.removeItem(planWorkingDaysKey(kpiYear, kpiMonth))
                  }}
                  title="Reset to auto"
                  style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.textDim, fontSize: 16, lineHeight: 1, padding: 2 }}
                >×</button>
              )}
              {workingDaysOverride == null && (
                <span style={{ fontSize: 11, color: C.textDim, whiteSpace: 'nowrap' }}>auto</span>
              )}
            </div>
          </div>
        </div>

        {/* Two panels */}
        <div style={{ display: 'grid', gridTemplateColumns: isMobile ? '1fr' : '1fr 1fr', gap: 16, ...(isMobile ? {} : { flex: 1, minHeight: 0 }) }}>

          {/* Workers on site */}
          <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 10, display: 'flex', flexDirection: 'column', overflow: 'hidden', ...(isMobile ? { maxHeight: 340 } : {}) }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '13px 16px', borderBottom: `1px solid ${C.border}`, flexShrink: 0 }}>
              <p style={{ fontSize: 13, fontWeight: 600, color: C.textPrimary }}>{t('dash.workersOnSite')}</p>
              <span style={{ fontSize: 12, color: C.textDim }}>{activeSessions.length} / {workers.length}</span>
            </div>
            <div style={{ overflowY: 'auto', flex: 1 }}>
              {workers.length === 0 ? (
                <p style={{ padding: '24px 16px', fontSize: 14, color: C.textDim, textAlign: 'center' }}>{t('dash.noWorkers')}</p>
              ) : workers.map(w => {
                const sess = activeSessions.filter(s => s.worker_id === w.id)
                const isActive = sess.length > 0
                const firstArrival = todayArrivals.find(s => s.worker_id === w.id)
                const currentSess = sess[0]
                const proj = currentSess ? projects.find(p => p.id === currentSess.project_id) : null
                return (
                  <div key={w.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 16px', borderTop: `1px solid ${C.border}` }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                      <span style={{ width: 8, height: 8, borderRadius: '50%', flexShrink: 0, background: isActive ? C.greenDot : 'oklch(0.58 0.22 25)', animation: isActive ? 'pulse 1.5s infinite' : 'none' }} />
                      <button onClick={() => setSelectedWorker(w)} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontFamily: 'inherit', textAlign: 'right' }}>
                        <p style={{ fontSize: 14, fontWeight: 500, color: C.accent, textDecoration: 'underline', textDecorationColor: 'oklch(0.75 0.08 250)' }}>{w.firstname} {w.name}</p>
                      </button>
                      {(() => {
                        const wRate = monthlyTarget > 0 ? Math.round((workerActualHours[w.id] || 0) / monthlyTarget * 100) : null
                        if (wRate === null) return null
                        const color = wRate >= 80 ? C.greenText : wRate >= 50 ? 'oklch(0.55 0.18 55)' : 'oklch(0.46 0.2 25)'
                        const bg    = wRate >= 80 ? C.greenBg  : wRate >= 50 ? 'oklch(0.96 0.04 55)'  : 'oklch(0.96 0.04 25)'
                        return <span style={{ fontSize: 12, fontWeight: 700, fontFamily: 'ui-monospace, monospace', color, background: bg, borderRadius: 999, padding: '2px 8px' }}>{wRate}%</span>
                      })()}
                    </div>
                    {isActive ? (
                      <div style={{ textAlign: 'left' }}>
                        {proj && <p style={{ fontSize: 12, fontWeight: 500, color: C.textMuted }}>{proj.name}</p>}
                        <p style={{ fontSize: 11, color: C.textDim, marginTop: 1 }}>
                          {t('dash.firstEntry')} {formatTime(firstArrival?.check_in)}
                          <span style={{ marginRight: 4, color: C.accent, fontFamily: 'ui-monospace, monospace' }}>
                            {' '}({formatElapsed(now - new Date(firstArrival?.check_in || Date.now()).getTime())})
                          </span>
                        </p>
                      </div>
                    ) : (
                      <span style={{ fontSize: 12, color: C.textDim }}>{t('dash.offSite')}</span>
                    )}
                  </div>
                )
              })}
            </div>
          </div>

          {/* Today's arrivals */}
          <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 10, display: 'flex', flexDirection: 'column', overflow: 'hidden', ...(isMobile ? { maxHeight: 300 } : {}) }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '13px 16px', borderBottom: `1px solid ${C.border}`, flexShrink: 0 }}>
              <p style={{ fontSize: 13, fontWeight: 600, color: C.textPrimary }}>{t('dash.todayArrivals')}</p>
              <span style={{ fontSize: 12, color: C.textDim }}>
                {uniqueArrivals.length > 0 ? t('dash.arrivals.count').replace('{n}', uniqueArrivals.length) : '—'}
              </span>
            </div>
            <div style={{ overflowY: 'auto', flex: 1 }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead style={{ position: 'sticky', top: 0, background: C.surface, zIndex: 1 }}>
                  <tr>
                    {[t('table.worker'), t('table.checkin')].map(h => (
                      <th key={h} style={thStyle}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {uniqueArrivals.length === 0 ? (
                    <tr><td colSpan={2} style={{ ...tdStyle, textAlign: 'center', color: C.textDim, padding: '32px 14px' }}>{t('dash.noTodayArrivals')}</td></tr>
                  ) : uniqueArrivals.map(row => {
                    const worker = workers.find(w => w.id === row.worker_id)
                    return (
                      <tr key={row.worker_id} className="tr-hover">
                        <td style={{ ...tdStyle, fontWeight: 500, borderTop: `1px solid ${C.border}` }}>
                          <button onClick={() => worker && setSelectedWorker(worker)} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontFamily: 'inherit', fontSize: 'inherit', fontWeight: 500, color: C.accent, textDecoration: 'underline', textDecorationColor: 'oklch(0.75 0.08 250)' }}>
                            {worker ? `${worker.firstname} ${worker.name}` : '—'}
                          </button>
                        </td>
                        <td style={{ ...tdStyle, color: C.textMuted, fontFamily: 'ui-monospace, monospace', borderTop: `1px solid ${C.border}` }}>
                          {formatTime(row.check_in)}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>

        </div>
      </div>
    </>
  )
}

// ── LIVE TAB ──────────────────────────────────────────────────────────────────

function LiveTab({ workers, projects }) {
  const { t } = useLanguage()
  const [sessions, setSessions] = useState([])
  const [now, setNow] = useState(Date.now())

  const fetchSessions = useCallback(async () => {
    const { data } = await supabase.from('timesheets').select('id,worker_id,project_id,check_in,location_status_in,project_phases(name)').is('check_out', null).not('check_in', 'is', null).eq('date', today())
    setSessions(data || [])
  }, [])

  useEffect(() => { fetchSessions() }, [fetchSessions])
  useEffect(() => {
    const ch = supabase.channel('plan-live').on('postgres_changes', { event: '*', schema: 'public', table: 'timesheets' }, fetchSessions).subscribe()
    return () => supabase.removeChannel(ch)
  }, [fetchSessions])
  useEffect(() => {
    const iv = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(iv)
  }, [])

  const rows = workers.map(w => ({ worker: w, sessions: sessions.filter(s => s.worker_id === w.id) }))
  const activeCount = workers.filter(w => sessions.some(s => s.worker_id === w.id)).length

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between' }}>
        <div>
          <h2 style={{ fontSize: 20, fontWeight: 700, color: C.textPrimary }}>{t('live.title')}</h2>
          <p style={{ fontSize: 13, color: C.textDim, marginTop: 2 }}>
            <span style={{ color: C.greenText, fontWeight: 600 }}>{activeCount}</span>{' '}{t('live.activeOf').replace('{n}', workers.length)}
          </p>
        </div>
        <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 500, color: C.greenText, background: C.greenBg, border: `1px solid ${C.greenBorder}`, padding: '5px 12px', borderRadius: 20 }}>
          <span style={{ width: 6, height: 6, borderRadius: '50%', background: C.greenDot, animation: 'pulse 1.5s infinite' }} />
          {t('live.badge')}
        </span>
      </div>

      {workers.length === 0 ? (
        <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 10, padding: '48px 20px', textAlign: 'center', color: C.textDim }}>
          {t('live.noWorkers')}
        </div>
      ) : (
        <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 10, overflow: 'hidden' }}>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 560 }}>
              <thead>
                <tr>
                  {[t('table.worker'), t('live.status'), t('table.project'), t('live.since'), t('table.duration'), t('table.location')].map(h => (
                    <th key={h} style={thStyle}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map(({ worker, sessions: ws }) => {
                  if (ws.length === 0) return (
                    <tr key={worker.id} className="tr-hover" style={{ opacity: 0.45 }}>
                      <td style={{ ...tdStyle, fontWeight: 500, borderTop: `1px solid ${C.border}` }}>{worker.firstname} {worker.name}</td>
                      <td style={{ ...tdStyle, borderTop: `1px solid ${C.border}` }}>
                        <span style={{ fontSize: 11, color: C.textDim, background: C.bg, border: `1px solid ${C.border}`, padding: '3px 8px', borderRadius: 20 }}>{t('live.notIn')}</span>
                      </td>
                      {['—','—','—','—'].map((v, i) => <td key={i} style={{ ...tdStyle, color: C.textDim, borderTop: `1px solid ${C.border}` }}>{v}</td>)}
                    </tr>
                  )
                  return ws.map((sess, idx) => {
                    const proj = projects.find(p => p.id === sess.project_id)
                    const elapsed = now - new Date(sess.check_in).getTime()
                    return (
                      <tr key={sess.id} className="tr-hover">
                        <td style={{ ...tdStyle, fontWeight: 500, borderTop: `1px solid ${C.border}` }}>{idx === 0 ? `${worker.firstname} ${worker.name}` : ''}</td>
                        <td style={{ ...tdStyle, borderTop: `1px solid ${C.border}` }}>
                          <span style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 12, fontWeight: 500, color: C.greenText }}>
                            <span style={{ width: 6, height: 6, borderRadius: '50%', background: C.greenDot, animation: 'pulse 1.5s infinite' }} />
                            {t('live.working')}
                          </span>
                        </td>
                        <td style={{ ...tdStyle, color: C.textMuted, borderTop: `1px solid ${C.border}` }}>
                          <div>{proj?.name || '—'}</div>
                          {sess.project_phases?.name && (
                            <span style={{ fontSize: 11, color: 'oklch(0.38 0.14 280)', background: 'oklch(0.94 0.03 280)', border: '1px solid oklch(0.82 0.08 280)', padding: '1px 6px', borderRadius: 20 }}>
                              {sess.project_phases.name}
                            </span>
                          )}
                        </td>
                        <td style={{ ...tdStyle, color: C.textMuted, borderTop: `1px solid ${C.border}` }}>{formatTime(sess.check_in)}</td>
                        <td style={{ ...tdStyle, fontFamily: 'ui-monospace, monospace', color: C.accent, borderTop: `1px solid ${C.border}` }}>{formatElapsed(elapsed)}</td>
                        <td style={{ ...tdStyle, borderTop: `1px solid ${C.border}` }}><ZoneBadge status={sess.location_status_in} /></td>
                      </tr>
                    )
                  })
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}

// ── TIMESHEETS TAB (read-only) ────────────────────────────────────────────────

function TimesheetsTab({ workers, projects }) {
  const { t } = useLanguage()
  const nowD = new Date()
  const [filters, setFilters] = useState({ from: firstOfMonth(nowD.getFullYear(), nowD.getMonth() + 1), to: localToday(), workerId: '', projectId: '' })
  const [rows,    setRows]    = useState([])
  const [loading, setLoading] = useState(false)

  function setF(k) { return v => setFilters(f => ({ ...f, [k]: v })) }

  const fetchTimesheets = useCallback(async () => {
    setLoading(true)
    let q = supabase.from('timesheets').select('*, project_phases(name)').gte('date', filters.from).lte('date', filters.to).order('date', { ascending: false }).order('check_in', { ascending: false })
    if (filters.workerId)  q = q.eq('worker_id',  filters.workerId)
    if (filters.projectId) q = q.eq('project_id', filters.projectId)
    const { data } = await q
    setRows(data || [])
    setLoading(false)
  }, [filters])

  useEffect(() => { fetchTimesheets() }, [fetchTimesheets])

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div>
        <h2 style={{ fontSize: 20, fontWeight: 700, color: C.textPrimary }}>{t('ts.title')}</h2>
        <p style={{ fontSize: 13, color: C.textDim, marginTop: 2 }}>{t('ts.subtitle')}</p>
      </div>

      {/* Filters */}
      <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 10, padding: '14px 16px', display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-end' }}>
        {[
          { label: t('ts.from'), el: <DatePicker value={filters.from} onChange={setF('from')} /> },
          { label: t('ts.to'),   el: <DatePicker value={filters.to}   onChange={setF('to')}   /> },
          { label: t('addTs.worker'), el: (
            <select value={filters.workerId} onChange={e => setF('workerId')(e.target.value)} style={{ ...inputStyle, width: 'auto' }}>
              <option value="">{t('ts.allWorkers')}</option>
              {workers.map(w => <option key={w.id} value={w.id}>{w.firstname} {w.name}</option>)}
            </select>
          )},
          { label: t('addTs.project'), el: (
            <select value={filters.projectId} onChange={e => setF('projectId')(e.target.value)} style={{ ...inputStyle, width: 'auto' }}>
              <option value="">{t('ts.allProjects')}</option>
              {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          )},
        ].map(({ label, el }) => (
          <div key={label}>
            <label style={{ ...labelStyle, marginBottom: 4 }}>{label}</label>
            {el}
          </div>
        ))}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginLeft: 'auto', alignSelf: 'flex-end' }}>
          <span style={{ fontSize: 12, color: C.textDim }}>{t('ts.records').replace('{n}', rows.length)}</span>
          {(() => {
            const totalMs = rows.reduce((acc, row) => {
              if (row.is_anomaly) return acc
              const dur = getDuration(row.check_in, row.check_out)
              return dur ? acc + dur : acc
            }, 0)
            if (totalMs === 0) return null
            return <span style={{ fontSize: 18, fontWeight: 700, fontFamily: 'ui-monospace, monospace', color: C.accent }}>Σ {formatElapsed(totalMs)}</span>
          })()}
        </div>
      </div>

      {/* Table */}
      {loading ? (
        <div style={{ padding: '48px 0' }}><Spinner /></div>
      ) : (
        <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 10, overflow: 'hidden' }}>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 700 }}>
              <thead>
                <tr>
                  {[t('table.worker'),t('table.date'),t('table.project'),t('table.phase'),t('table.checkin'),t('table.checkout'),t('table.duration'),t('table.location'),t('table.anomaly')].map(h => (
                    <th key={h} style={thStyle}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <tr><td colSpan={9} style={{ ...tdStyle, textAlign: 'center', color: C.textDim, padding: '40px 14px' }}>{t('ts.noRecords')}</td></tr>
                ) : rows.map(row => {
                  const worker  = workers.find(w => w.id === row.worker_id)
                  const project = projects.find(p => p.id === row.project_id)
                  const dur     = row.is_anomaly ? null : getDuration(row.check_in, row.check_out)
                  const anomaly = getAnomaly(row)
                  return (
                    <tr key={row.id} className="tr-hover" style={row.is_anomaly ? { opacity: 0.75 } : {}}>
                      <td style={{ ...tdStyle, fontWeight: 500, whiteSpace: 'nowrap', borderTop: `1px solid ${C.border}` }}>{worker ? `${worker.firstname} ${worker.name}` : '—'}</td>
                      <td style={{ ...tdStyle, color: C.textMuted, whiteSpace: 'nowrap', borderTop: `1px solid ${C.border}` }}>{formatDate(row.date)}</td>
                      <td style={{ ...tdStyle, color: C.textMuted, whiteSpace: 'nowrap', borderTop: `1px solid ${C.border}` }}>{project?.name || '—'}</td>
                      <td style={{ ...tdStyle, borderTop: `1px solid ${C.border}` }}>
                        {row.project_phases?.name
                          ? <span style={{ fontSize: 12, color: 'oklch(0.38 0.14 280)', background: 'oklch(0.94 0.03 280)', border: '1px solid oklch(0.82 0.08 280)', padding: '2px 8px', borderRadius: 20, whiteSpace: 'nowrap' }}>{row.project_phases.name}</span>
                          : <span style={{ color: C.textDim }}>—</span>}
                      </td>
                      <td style={{ ...tdStyle, color: C.textMuted, borderTop: `1px solid ${C.border}` }}>{formatTime(row.check_in)}</td>
                      <td style={{ ...tdStyle, color: C.textMuted, borderTop: `1px solid ${C.border}` }}>{formatTime(row.check_out)}</td>
                      <td style={{ ...tdStyle, fontFamily: 'ui-monospace, monospace', color: C.accent, borderTop: `1px solid ${C.border}` }}>{dur ? formatElapsed(dur) : '—'}</td>
                      <td style={{ ...tdStyle, borderTop: `1px solid ${C.border}` }}><ZoneBadge status={row.location_status_in} /></td>
                      <td style={{ ...tdStyle, borderTop: `1px solid ${C.border}` }}><AnomalyBadge anomaly={anomaly} /></td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  )
}

// ── EXPORT TAB ────────────────────────────────────────────────────────────────

function PrimaryBtn({ onClick, disabled, loading, children, style: extra }) {
  const [hov, setHov] = useState(false)
  return (
    <button
      onClick={onClick}
      disabled={disabled || loading}
      onMouseEnter={() => setHov(true)}
      onMouseLeave={() => setHov(false)}
      style={{
        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
        background: hov && !disabled && !loading ? C.accentHov : C.accent,
        color: 'oklch(0.98 0.005 240)', border: 'none', borderRadius: 7,
        padding: '9px 16px', fontSize: 13, fontWeight: 600, fontFamily: 'inherit',
        cursor: disabled || loading ? 'not-allowed' : 'pointer',
        opacity: disabled || loading ? 0.65 : 1,
        transition: 'background 0.15s', whiteSpace: 'nowrap', ...extra,
      }}
    >
      {loading ? <Spinner /> : children}
    </button>
  )
}

function ExportTab({ workers, projects }) {
  const { t } = useLanguage()
  const nowD = new Date()
  const [mode, setMode]               = useState('monthly')
  const [month, setMonth]             = useState(nowD.getMonth() + 1)
  const [year, setYear]               = useState(nowD.getFullYear())
  const [exporting, setExporting]     = useState(false)
  const [expectedHours, setExpectedHours] = useState('')
  const [holidays, setHolidays]       = useState(new Set())
  const months = t('export.months')
  const years = []
  for (let y = 2024; y <= nowD.getFullYear() + 1; y++) years.push(y)

  const workerIds = workers.map(w => w.id)

  useEffect(() => { fetchConfirmedHolidays(year).then(setHolidays) }, [year])

  // Same default as the dashboard: working days in the period × 8.5h.
  useEffect(() => {
    let total = 0
    if (mode === 'monthly') total = monthTargetHours(year, month - 1, holidays)
    else for (let m0 = 0; m0 < 12; m0++) total += monthTargetHours(year, m0, holidays)
    setExpectedHours(String(Math.round(total * 10) / 10))
  }, [mode, month, year, holidays])

  function buildRow(row) {
    const worker  = workers.find(w => w.id === row.worker_id)
    const project = projects.find(p => p.id === row.project_id)
    const dur = row.is_anomaly ? null : getDuration(row.check_in, row.check_out)
    return {
      'Last Name':      worker?.name || '',
      'First Name':     worker?.firstname || '',
      'Date':           row.date,
      'Check-in Time':  formatTime(row.check_in),
      'Check-out Time': formatTime(row.check_out),
      'Duration':       dur ? formatElapsed(dur) : '',
      'Project Name':   project?.name || '',
      'Step':           row.project_codes?.code || '',
      'Location':       row.location_status_in || '',
      'שגוי':           getAnomaly(row) === 'ANOMALY' ? 'שגוי' : getAnomaly(row),
    }
  }

  function computeKpiData(rows) {
    const expH = parseFloat(expectedHours)
    const workerHoursMap = {}
    ;(rows || []).forEach(row => {
      if (!row.check_out || row.is_anomaly) return
      const hours = (new Date(row.check_out).getTime() - new Date(row.check_in).getTime()) / 3600000
      if (hours > 12) return
      workerHoursMap[row.worker_id] = (workerHoursMap[row.worker_id] || 0) + hours
    })
    const totalActual  = Object.values(workerHoursMap).reduce((a, b) => a + b, 0)
    const teamExpected = workers.length * expH
    const teamPct      = teamExpected > 0 ? Math.round(totalActual / teamExpected * 100) : 0
    const perWorker = workers.map(w => {
      const actual = Math.round((workerHoursMap[w.id] || 0) * 100) / 100
      const pct    = expH > 0 ? Math.round(actual / expH * 100) : 0
      return { name: `${w.firstname} ${w.name}`, actual, pct }
    })
    return { expH, perWorker, totalActual, teamExpected, teamPct }
  }

  function buildKpiSheetRows(kpi) {
    return kpi.perWorker.map((d, idx) => {
      const row = {
        [t('table.worker')]:       d.name,
        [t('export.kpiActual')]:   d.actual,
        [t('export.kpiExpected')]: kpi.expH,
        [t('export.kpiPct')]:      `${d.pct}%`,
        '': '', ' ': '', '  ': '',
      }
      if (idx === 0) {
        row['Team Presence %']   = `${kpi.teamPct}%`
        row['Team Actual (h)']   = Math.round(kpi.totalActual * 100) / 100
        row['Team Expected (h)'] = kpi.teamExpected
      }
      return row
    })
  }

  function columnsFromRows(rows) {
    const keys = []
    const seen = new Set()
    rows.forEach(r => Object.keys(r).forEach(k => { if (!seen.has(k)) { seen.add(k); keys.push(k) } }))
    return keys.map(k => ({ header: k, key: k, width: 16 }))
  }

  async function handleExport() {
    setExporting(true)
    const expH = parseFloat(expectedHours)
    const withKpi = !isNaN(expH) && expH > 0
    try {
      const wb = new ExcelJS.Workbook()
      const baseQuery = (from, to) =>
        supabase.from('timesheets')
          .select('*, project_codes(code, label), project_phases(name)')
          .gte('date', from).lte('date', to)
          .in('worker_id', workerIds)
          .order('date', { ascending: true }).order('check_in', { ascending: true })

      let rows, mainSheetName, fileName, sheetRows
      if (mode === 'monthly') {
        const { data } = await baseQuery(firstOfMonth(year, month), lastOfMonth(year, month))
        rows = data
        mainSheetName = months[month - 1]
        fileName = `ELTA Projects Tracker_${year}_${String(month).padStart(2, '0')}.xlsx`
        sheetRows = (rows || []).map(buildRow)
      } else {
        const { data } = await baseQuery(`${year}-01-01`, `${year}-12-31`)
        rows = data
        mainSheetName = String(year)
        fileName = `ELTA Projects Tracker_${year}.xlsx`
        sheetRows = (rows || []).map(row => {
          const m = new Date(row.date).getMonth()
          return { 'Month': months[m], ...buildRow(row) }
        })
      }

      const ws = wb.addWorksheet(mainSheetName)
      if (sheetRows.length > 0) {
        ws.columns = columnsFromRows(sheetRows)
        ws.addRows(sheetRows)
      }

      if (withKpi) {
        const kpi = computeKpiData(rows)
        const kpiRows = buildKpiSheetRows(kpi)
        const wsKpi = wb.addWorksheet(t('export.kpiSheet'))
        if (kpiRows.length > 0) {
          wsKpi.columns = columnsFromRows(kpiRows)
          wsKpi.addRows(kpiRows)
        }
        const { dataUrl, width, height } = renderTeamKpiChartPNG(kpi.perWorker, kpi.expH)
        const imageId = wb.addImage({ base64: dataUrl, extension: 'png' })
        wsKpi.addImage(imageId, { tl: { col: 0, row: kpiRows.length + 3 }, ext: { width, height } })
      }

      const buf = await wb.xlsx.writeBuffer()
      const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url; a.download = fileName
      document.body.appendChild(a); a.click(); document.body.removeChild(a)
      URL.revokeObjectURL(url)
    } finally { setExporting(false) }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div>
        <h2 style={{ fontSize: 20, fontWeight: 700, color: C.textPrimary }}>{t('export.title')}</h2>
        <p style={{ fontSize: 13, color: C.textDim, marginTop: 2 }}>{t('export.subtitle')}</p>
      </div>
      <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 10, padding: '20px', maxWidth: 360, display: 'flex', flexDirection: 'column', gap: 14 }}>
        {/* Mode toggle */}
        <div style={{ display: 'flex', background: C.bg, borderRadius: 8, border: `1px solid ${C.border}`, padding: 3, gap: 3 }}>
          {['monthly', 'annual'].map(m => (
            <button key={m} onClick={() => setMode(m)} style={{
              flex: 1, padding: '7px 0', borderRadius: 6, border: 'none', cursor: 'pointer',
              fontFamily: 'inherit', fontSize: 13, fontWeight: 600, transition: 'all 0.15s',
              background: mode === m ? C.accent : 'transparent',
              color: mode === m ? 'oklch(0.98 0.005 240)' : C.textMuted,
            }}>
              {m === 'monthly' ? t('export.modeMonthly') : t('export.modeAnnual')}
            </button>
          ))}
        </div>
        {mode === 'monthly' && (
          <div>
            <label style={labelStyle}>{t('export.month')}</label>
            <select value={month} onChange={e => setMonth(Number(e.target.value))} style={inputStyle}>
              {months.map((m, i) => <option key={i} value={i + 1}>{m}</option>)}
            </select>
          </div>
        )}
        <div>
          <label style={labelStyle}>{t('export.year')}</label>
          <select value={year} onChange={e => setYear(Number(e.target.value))} style={inputStyle}>
            {years.map(y => <option key={y} value={y}>{y}</option>)}
          </select>
        </div>
        {/* KPI optional field */}
        <div style={{ borderTop: `1px solid ${C.border}`, paddingTop: 14 }}>
          <label style={labelStyle}>{t('export.expectedHours')}</label>
          <input
            type="text"
            inputMode="decimal"
            value={expectedHours}
            onChange={e => setExpectedHours(sanitizeDecimalInput(e.target.value))}
            placeholder="ex: 180"
            style={{ ...inputStyle, marginTop: 6 }}
          />
          <p style={{ fontSize: 11, color: C.textDim, marginTop: 5 }}>{t('export.expectedHoursHint')}</p>
        </div>
        <PrimaryBtn onClick={handleExport} loading={exporting} disabled={workerIds.length === 0} style={{ width: '100%', marginTop: 4 }}>
          {!exporting && (
            <>
              <svg width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"><path d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>
              {mode === 'monthly'
                ? t('export.download').replace('{month}', months[month - 1]).replace('{year}', year)
                : t('export.downloadYear').replace('{year}', year)}
            </>
          )}
        </PrimaryBtn>
        <p style={{ fontSize: 12, color: C.textDim, textAlign: 'center' }}>{t('export.includes')}</p>
      </div>
    </div>
  )
}

// ── MAIN PAGE ─────────────────────────────────────────────────────────────────

export default function PlanningPage() {
  const { profile } = useAuth()
  const { t } = useLanguage()

  const TABS = [
    { id: 'dashboard',  label: t('sup.tab.dashboard'),  icon: 'M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6' },
    { id: 'timesheets', label: t('sup.tab.timesheets'), icon: 'M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2' },
    { id: 'live',       label: t('live.title'),         icon: 'M5.636 18.364a9 9 0 010-12.728m12.728 0a9 9 0 010 12.728M9 10a3 3 0 106 0 3 3 0 00-6 0' },
    { id: 'export',     label: t('sup.tab.export'),     icon: 'M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z' },
  ]

  const [tab,      setTab]      = useState('dashboard')
  const [workers,  setWorkers]  = useState([])
  const [projects, setProjects] = useState([])

  const fetchWorkers = useCallback(async () => {
    // Get all supervisor IDs this planning user is linked to
    const { data: links } = await supabase.from('worker_supervisors').select('supervisor_id').eq('worker_id', profile.id)
    const supIds = (links || []).map(l => l.supervisor_id)
    if (supIds.length === 0) { setWorkers([]); return }
    // Get all workers for those supervisors (deduplicated, workers only)
    const { data } = await supabase.from('worker_supervisors')
      .select('worker:users!worker_id(id,firstname,name,email,username,role)')
      .in('supervisor_id', supIds)
    const workerMap = {}
    ;(data || []).forEach(r => { if (r.worker && r.worker.role === 'worker') workerMap[r.worker.id] = r.worker })
    setWorkers(Object.values(workerMap).sort((a, b) => a.name.localeCompare(b.name)))
  }, [profile.id])

  const fetchProjects = useCallback(async () => {
    const { data } = await supabase.from('projects').select('id,name').order('name')
    setProjects(data || [])
  }, [])

  useEffect(() => { fetchWorkers(); fetchProjects() }, [fetchWorkers, fetchProjects])

  return (
    <AppLayout role="planning" tabs={TABS} activeTab={tab} onTabChange={setTab}>
      {tab === 'dashboard'  && <DashboardTab  workers={workers} projects={projects} />}
      {tab === 'timesheets' && <TimesheetsTab workers={workers} projects={projects} />}
      {tab === 'live'       && <LiveTab       workers={workers} projects={projects} />}
      {tab === 'export'     && <ExportTab     workers={workers} projects={projects} />}
    </AppLayout>
  )
}
