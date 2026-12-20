import { useState, useEffect, useCallback } from 'react'
import { useAuth } from '../context/AuthContext'
import { useLanguage } from '../context/LanguageContext'
import { supabase } from '../lib/supabase'
import ExcelJS from 'exceljs'
import AppLayout from '../components/AppLayout'
import { useIsMobile } from '../lib/hooks'
import { fetchConfirmedHolidays, fetchWorkerExceptions, effectiveHolidaysForWorker, countWorkingDays, workingDaysKey, monthlyTargetKey, HOURS_PER_WORKDAY } from '../lib/holidays'
import { renderTeamKpiChartPNG } from '../lib/kpiChart'
import DatePicker from '../components/DatePicker'
import { DualLineChart, SegmentedToggle } from '../components/TargetChart'
import HolidaysListModal from '../components/HolidaysListModal'

// ── Helpers ──────────────────────────────────────────────────────────────────

function today() { return new Date().toISOString().slice(0, 10) }
function localToday() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`
}
function addDays(dateStr, n) {
  const d = new Date(dateStr + 'T00:00')
  d.setDate(d.getDate() + n)
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`
}
function firstOfMonth(y, m) { return `${y}-${String(m).padStart(2, '0')}-01` }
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
  return `${String(h).padStart(2, '0')}h${String(m).padStart(2, '0')}`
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
function toTimeLocal(ts) {
  if (!ts) return ''
  const d = new Date(ts)
  return `${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`
}
function toDateLocal(ts) {
  if (!ts) return ''
  const d = new Date(ts)
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`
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
  danger:      'oklch(0.50 0.20 15)',
  dangerHov:   'oklch(0.44 0.22 15)',
}

// Shared style helpers
const inputStyle = {
  background: C.bg, border: `1px solid ${C.border}`, borderRadius: 7,
  padding: '9px 12px', color: C.textPrimary, fontSize: 14,
  fontFamily: 'inherit', width: '100%', boxSizing: 'border-box',
}
const labelStyle = { fontSize: 12, fontWeight: 500, color: C.textMuted, display: 'block', marginBottom: 5 }
const sectionTitle = { fontSize: 11, fontWeight: 600, color: C.textDim, textTransform: 'uppercase', letterSpacing: '0.07em' }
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

function SecondaryBtn({ onClick, disabled, children, style: extra }) {
  const [hov, setHov] = useState(false)
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      onMouseEnter={() => setHov(true)}
      onMouseLeave={() => setHov(false)}
      style={{
        background: hov && !disabled ? C.surfaceHov : C.surface,
        color: C.textMuted, border: `1px solid ${C.border}`, borderRadius: 7,
        padding: '9px 16px', fontSize: 13, fontWeight: 500, fontFamily: 'inherit',
        cursor: disabled ? 'not-allowed' : 'pointer', opacity: disabled ? 0.6 : 1,
        transition: 'background 0.15s', whiteSpace: 'nowrap', ...extra,
      }}
    >
      {children}
    </button>
  )
}

function Modal({ title, subtitle, onClose, children, wide }) {
  return (
    <div style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.72)',
      backdropFilter: 'blur(4px)', display: 'flex',
      alignItems: 'center', justifyContent: 'center', zIndex: 50, padding: 16,
    }}>
      <div style={{
        background: C.surface, border: `1px solid ${C.border}`,
        borderRadius: 14, width: '100%', maxWidth: wide ? 640 : 420,
        maxHeight: '90vh', display: 'flex', flexDirection: 'column',
        boxShadow: '0 24px 64px rgba(0,0,0,0.5)',
      }}>
        <div style={{
          display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between',
          padding: '18px 20px', borderBottom: `1px solid ${C.border}`, flexShrink: 0,
        }}>
          <div>
            <p style={{ fontSize: 15, fontWeight: 700, color: C.textPrimary }}>{title}</p>
            {subtitle && <p style={{ fontSize: 12, color: C.textMuted, marginTop: 2 }}>{subtitle}</p>}
          </div>
          <button
            onClick={onClose}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.textDim, padding: 2, marginTop: 2 }}
            onMouseEnter={e => e.currentTarget.style.color = C.textPrimary}
            onMouseLeave={e => e.currentTarget.style.color = C.textDim}
          >
            <svg width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
              <path d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
        <div style={{ padding: '18px 20px', overflowY: 'auto', flex: 1 }}>
          {children}
        </div>
      </div>
    </div>
  )
}

// ── Worker Selector dropdown ──────────────────────────────────────────────────

function WorkerSelector({ workers, selectedIds, onChange }) {
  const [open, setOpen] = useState(false)
  const { t } = useLanguage()
  const allSelected = selectedIds === null

  function toggleAll() { onChange(allSelected ? new Set() : null) }
  function toggle(id) {
    const base = selectedIds ?? new Set(workers.map(w => w.id))
    const next = new Set(base)
    if (next.has(id)) next.delete(id); else next.add(id)
    onChange(next.size === workers.length ? null : next)
  }

  const selectedCount = allSelected ? workers.length : (selectedIds?.size ?? 0)
  const label = allSelected ? t('workerSel.all') : selectedCount === 0 ? t('workerSel.none') : t('workerSel.selected').replace('{n}', selectedCount)

  return (
    <div style={{ position: 'relative' }}>
      <button
        onClick={() => setOpen(o => !o)}
        style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          width: 120,
          background: C.surface, border: `1px solid ${C.border}`,
          borderRadius: 7, padding: '6px 10px', cursor: 'pointer',
          fontSize: 12, color: C.textMuted, fontFamily: 'inherit',
        }}
      >
        {label}
        <svg width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"
          style={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s' }}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
        </svg>
      </button>
      {open && (
        <>
          <div style={{ position: 'fixed', inset: 0, zIndex: 10 }} onClick={() => setOpen(false)} />
          <div style={{
            position: 'absolute', top: 'calc(100% + 4px)', right: 0,
            background: C.surface, border: `1px solid ${C.border}`,
            borderRadius: 10, boxShadow: '0 8px 32px rgba(0,0,0,0.4)',
            zIndex: 20, minWidth: 180, padding: '4px 0',
          }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', cursor: 'pointer' }}>
              <input type="checkbox" checked={allSelected} onChange={toggleAll} style={{ accentColor: C.accent }} />
              <span style={{ fontSize: 13, color: C.textPrimary, fontWeight: 500 }}>{t('workerSel.all')}</span>
            </label>
            <div style={{ borderTop: `1px solid ${C.border}`, margin: '2px 0' }} />
            {workers.map(w => {
              const checked = allSelected || (selectedIds?.has(w.id) ?? false)
              return (
                <label key={w.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '7px 12px', cursor: 'pointer' }}>
                  <input type="checkbox" checked={checked} onChange={() => toggle(w.id)} style={{ accentColor: C.accent }} />
                  <span style={{ fontSize: 13, color: C.textMuted }}>{w.firstname} {w.name}</span>
                </label>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}

// ── Week Chart ────────────────────────────────────────────────────────────────

function WeekChart({ data }) {
  const { t } = useLanguage()
  const max = Math.max(...data.map(d => d.hours), 1)
  const dayNames = t('cal.days')
  return (
    <div style={{ display: 'flex', alignItems: 'flex-end', gap: 6, height: 120 }}>
      {data.map(d => {
        const heightPct = max > 0 ? (d.hours / max) * 100 : 0
        const dayLabel = dayNames[new Date(d.date).getDay()]
        return (
          <div key={d.date} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
            <span style={{ fontSize: 11, color: C.textDim, fontFamily: 'ui-monospace, monospace' }}>
              {d.hours > 0 ? `${d.hours}h` : ''}
            </span>
            <div style={{ width: '100%', display: 'flex', alignItems: 'flex-end', height: 72 }}>
              <div style={{
                width: '100%', borderRadius: '4px 4px 0 0',
                background: d.hours > 0 ? C.accent : C.border,
                height: `${Math.max(heightPct, d.hours > 0 ? 8 : 4)}%`,
                transition: 'height 0.3s ease',
              }} />
            </div>
            <span style={{ fontSize: 11, color: C.textDim }}>{dayLabel}</span>
          </div>
        )
      })}
    </div>
  )
}

// ── Timesheet Modals ──────────────────────────────────────────────────────────

function EditTimesheetModal({ row, workerName, projects, onSave, onClose }) {
  const { t } = useLanguage()
  const [date,      setDate]      = useState(row.date)
  const [projectId, setProjectId] = useState(row.project_id || '')
  const [codeId,    setCodeId]    = useState(row.project_code_id || '')
  const [timeIn,    setTimeIn]    = useState(toTimeLocal(row.check_in))
  const [timeOut,   setTimeOut]   = useState(toTimeLocal(row.check_out))
  const [nextDay,   setNextDay]   = useState(row.check_out ? toDateLocal(row.check_out) !== row.date : false)
  const [saving,    setSaving]    = useState(false)
  const [error,     setError]     = useState('')

  const selectedProject = projects.find(p => p.id === projectId)
  const codes = selectedProject?.project_codes || []

  useEffect(() => { if (projectId !== row.project_id) setCodeId('') }, [projectId])

  async function handleSave() {
    if (!date || !timeIn || !projectId) { setError(t('addTs.errorPartial')); return }
    setSaving(true); setError('')
    const outDate = nextDay ? addDays(date, 1) : date
    const updates = {
      date,
      project_id: projectId,
      project_code_id: codeId || null,
      check_in:  new Date(`${date}T${timeIn}`).toISOString(),
      check_out: timeOut ? new Date(`${outDate}T${timeOut}`).toISOString() : null,
      is_anomaly: false,
    }
    const { error: e } = await supabase.from('timesheets').update(updates).eq('id', row.id)
    if (e) { setError(e.message); setSaving(false) }
    else onSave()
  }

  return (
    <Modal title={t('editTs.title')} subtitle={workerName} onClose={onClose}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div>
          <label style={labelStyle}>{t('addTs.project')}</label>
          <select value={projectId} onChange={e => setProjectId(e.target.value)} style={inputStyle}>
            {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
        {codes.length > 0 && (
          <div>
            <label style={labelStyle}>{t('projTab.activityCode')}</label>
            <select value={codeId} onChange={e => setCodeId(e.target.value)} style={inputStyle}>
              <option value="">—</option>
              {codes.map(c => <option key={c.id} value={c.id}>{c.code}{c.label ? ` — ${c.label}` : ''}</option>)}
            </select>
          </div>
        )}
        <div>
          <label style={labelStyle}>{t('addTs.date')}</label>
          <DatePicker value={date} onChange={setDate} />
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <div>
            <label style={labelStyle}>{t('addTs.checkin')}</label>
            <input type="time" value={timeIn} onChange={e => setTimeIn(e.target.value)} style={inputStyle} />
          </div>
          <div>
            <label style={labelStyle}>{t('addTs.checkout')}</label>
            <input type="time" value={timeOut} onChange={e => setTimeOut(e.target.value)} style={inputStyle} />
            <p style={{ fontSize: 11, color: C.textDim, marginTop: 4 }}>{t('addTs.emptyCheckout')}</p>
          </div>
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12.5, color: timeOut ? C.textMuted : C.textDim, cursor: timeOut ? 'pointer' : 'default', opacity: timeOut ? 1 : 0.5 }}>
          <input type="checkbox" checked={nextDay} disabled={!timeOut} onChange={e => setNextDay(e.target.checked)} style={{ margin: 0 }} />
          {t('addTs.nextDayCheckout')}
        </label>
        {error && (
          <div style={{ background: C.redBg, border: `1px solid ${C.redBorder}`, borderRadius: 7, padding: '8px 12px', color: C.redText, fontSize: 13 }}>{error}</div>
        )}
        <div style={{ display: 'flex', gap: 10, marginTop: 4 }}>
          <SecondaryBtn onClick={onClose} disabled={saving} style={{ flex: 1 }}>{t('common.cancel')}</SecondaryBtn>
          <PrimaryBtn onClick={handleSave} loading={saving} style={{ flex: 1 }}>{t('editTs.save')}</PrimaryBtn>
        </div>
      </div>
    </Modal>
  )
}

function AddTimesheetModal({ workers, projects, workerProjectIds, onSave, onClose, defaultDate }) {
  const { t } = useLanguage()
  const [workerId,  setWorkerId]  = useState(workers[0]?.id || '')
  const [projectId, setProjectId] = useState('')
  const [codeId,    setCodeId]    = useState('')
  const [date,      setDate]      = useState(defaultDate || today())
  const [timeIn,    setTimeIn]    = useState('08:00')
  const [timeOut,   setTimeOut]   = useState('')
  const [nextDay,   setNextDay]   = useState(false)
  const [saving,    setSaving]    = useState(false)
  const [error,     setError]     = useState('')

  const workerProjects = projects.filter(p => workerProjectIds[workerId]?.has(p.id))
  const selectedProject = workerProjects.find(p => p.id === projectId)
  const codes = selectedProject?.project_codes || []

  useEffect(() => { setProjectId(workerProjects[0]?.id || ''); setCodeId('') }, [workerId])
  useEffect(() => { setCodeId('') }, [projectId])

  async function handleSave() {
    if (!workerId || !projectId || !date || !timeIn) { setError(t('addTs.errorFull')); return }
    setSaving(true); setError('')
    const outDate = nextDay ? addDays(date, 1) : date
    const entry = {
      worker_id: workerId, project_id: projectId, date,
      project_code_id: codeId || null,
      check_in:  new Date(`${date}T${timeIn}`).toISOString(),
      check_out: timeOut ? new Date(`${outDate}T${timeOut}`).toISOString() : null,
      location_status_in:  'MANUAL',
      location_status_out: timeOut ? 'MANUAL' : null,
    }
    const { error: e } = await supabase.from('timesheets').insert(entry)
    if (e) { setError(e.message); setSaving(false) }
    else onSave()
  }

  return (
    <Modal title={t('addTs.title')} subtitle={t('addTs.subtitle')} onClose={onClose}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div>
          <label style={labelStyle}>{t('addTs.worker')}</label>
          <select value={workerId} onChange={e => setWorkerId(e.target.value)} style={inputStyle}>
            {workers.map(w => <option key={w.id} value={w.id}>{w.firstname} {w.name}</option>)}
          </select>
        </div>
        <div>
          <label style={labelStyle}>{t('addTs.project')}</label>
          {workerProjects.length === 0 ? (
            <p style={{ fontSize: 12, color: C.textDim, marginTop: 4 }}>{t('addTs.noWorkerProjects')}</p>
          ) : (
            <select value={projectId} onChange={e => setProjectId(e.target.value)} style={inputStyle}>
              {workerProjects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          )}
        </div>
        {codes.length > 0 && (
          <div>
            <label style={labelStyle}>{t('projTab.activityCode')}</label>
            <select value={codeId} onChange={e => setCodeId(e.target.value)} style={inputStyle}>
              <option value="">—</option>
              {codes.map(c => <option key={c.id} value={c.id}>{c.code}{c.label ? ` — ${c.label}` : ''}</option>)}
            </select>
          </div>
        )}
        <div>
          <label style={labelStyle}>{t('addTs.date')}</label>
          <DatePicker value={date} onChange={setDate} />
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <div>
            <label style={labelStyle}>{t('addTs.checkin')}</label>
            <input type="time" value={timeIn} onChange={e => setTimeIn(e.target.value)} style={inputStyle} />
          </div>
          <div>
            <label style={labelStyle}>{t('addTs.checkout')}</label>
            <input type="time" value={timeOut} onChange={e => setTimeOut(e.target.value)} style={inputStyle} />
            <p style={{ fontSize: 11, color: C.textDim, marginTop: 4 }}>{t('addTs.emptyCheckout')}</p>
          </div>
        </div>
        <label style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12.5, color: timeOut ? C.textMuted : C.textDim, cursor: timeOut ? 'pointer' : 'default', opacity: timeOut ? 1 : 0.5 }}>
          <input type="checkbox" checked={nextDay} disabled={!timeOut} onChange={e => setNextDay(e.target.checked)} style={{ margin: 0 }} />
          {t('addTs.nextDayCheckout')}
        </label>
        {error && (
          <div style={{ background: C.redBg, border: `1px solid ${C.redBorder}`, borderRadius: 7, padding: '8px 12px', color: C.redText, fontSize: 13 }}>{error}</div>
        )}
        <div style={{ display: 'flex', gap: 10, marginTop: 4 }}>
          <SecondaryBtn onClick={onClose} disabled={saving} style={{ flex: 1 }}>{t('common.cancel')}</SecondaryBtn>
          <PrimaryBtn onClick={handleSave} loading={saving} disabled={workerProjects.length === 0} style={{ flex: 1 }}>{t('addTs.add')}</PrimaryBtn>
        </div>
      </div>
    </Modal>
  )
}

// ── Month Calendar ────────────────────────────────────────────────────────────

function MonthCalendar({ rows, workers, projects, onEdit, onAdd }) {
  const { t, lang, dir } = useLanguage()
  const [calDate, setCalDate] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1) })
  const [selectedDate, setSelectedDate] = useState(null)
  const year = calDate.getFullYear()
  const month = calDate.getMonth()
  const byDate = {}
  rows.forEach(r => { if (!byDate[r.date]) byDate[r.date] = []; byDate[r.date].push(r) })
  const firstDay = new Date(year, month, 1).getDay()
  const daysInMonth = new Date(year, month + 1, 0).getDate()
  const dayHeaders = t('cal.days')
  const cells = []
  for (let i = 0; i < firstDay; i++) cells.push(null)
  for (let d = 1; d <= daysInMonth; d++) cells.push(d)
  while (cells.length % 7 !== 0) cells.push(null)
  const todayStr = localToday()
  function getDateStr(d) { return `${year}-${String(month+1).padStart(2,'0')}-${String(d).padStart(2,'0')}` }
  const monthLabel = new Date(year, month).toLocaleString(lang === 'he' ? 'he-IL' : lang === 'ru' ? 'ru-RU' : 'en-GB', { month: 'long', year: 'numeric' })

  const selectedRows = selectedDate ? (byDate[selectedDate] || []) : []
  const selectedLabel = selectedDate
    ? new Date(selectedDate + 'T12:00:00').toLocaleDateString(lang === 'he' ? 'he-IL' : lang === 'ru' ? 'ru-RU' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long' })
    : ''

  return (
    <div>
      {/* Nav */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
        <button onClick={() => { setCalDate(new Date(year, month-1, 1)); setSelectedDate(null) }}
          style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.textMuted, padding: 6, display: 'flex' }}
          onMouseEnter={e => e.currentTarget.style.color = C.textPrimary}
          onMouseLeave={e => e.currentTarget.style.color = C.textMuted}>
          <svg width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24" style={{ transform: dir === 'rtl' ? 'scaleX(-1)' : 'none' }}><path d="M15 19l-7-7 7-7" /></svg>
        </button>
        <span style={{ fontSize: 14, fontWeight: 600, color: C.textPrimary }}>{monthLabel}</span>
        <button onClick={() => { setCalDate(new Date(year, month+1, 1)); setSelectedDate(null) }}
          style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.textMuted, padding: 6, display: 'flex' }}
          onMouseEnter={e => e.currentTarget.style.color = C.textPrimary}
          onMouseLeave={e => e.currentTarget.style.color = C.textMuted}>
          <svg width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24" style={{ transform: dir === 'rtl' ? 'scaleX(-1)' : 'none' }}><path d="M9 5l7 7-7 7" /></svg>
        </button>
      </div>
      {/* Day headers */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 3, marginBottom: 3 }}>
        {dayHeaders.map(d => (
          <div key={d} style={{ textAlign: 'center', fontSize: 11, color: C.textDim, padding: '4px 0' }}>{d}</div>
        ))}
      </div>
      {/* Days */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 3 }}>
        {cells.map((day, i) => {
          if (!day) return <div key={i} style={{ height: 64 }} />
          const dateStr = getDateStr(day)
          const dayRows = byDate[dateStr] || []
          const isToday = dateStr === todayStr
          const isSelected = dateStr === selectedDate
          return (
            <div
              key={i}
              onClick={() => setSelectedDate(isSelected ? null : dateStr)}
              style={{
                height: 64, borderRadius: 7, padding: 5, cursor: 'pointer',
                border: `1px solid ${isSelected ? C.accent : isToday ? C.accentBorder : C.border}`,
                background: isSelected ? C.accentBg : isToday ? 'oklch(0.97 0.01 240)' : dayRows.length > 0 ? C.surface : C.bg,
                transition: 'border-color 0.15s, background 0.15s',
                boxShadow: isSelected ? `0 0 0 2px ${C.accentBorder}` : 'none',
              }}
              onMouseEnter={e => { e.currentTarget.style.borderColor = C.accent }}
              onMouseLeave={e => { e.currentTarget.style.borderColor = isSelected ? C.accent : isToday ? C.accentBorder : C.border }}
            >
              <div style={{
                fontSize: 11, marginBottom: 3, width: 20, height: 20, display: 'flex', alignItems: 'center', justifyContent: 'center',
                borderRadius: '50%', background: isToday ? C.accent : 'none',
                color: isToday ? 'oklch(0.98 0.005 240)' : C.textMuted, fontWeight: isToday ? 700 : 400,
              }}>{day}</div>
              <div style={{ overflow: 'hidden' }}>
                {dayRows.slice(0, 2).map(r => {
                  const w = workers.find(w => w.id === r.worker_id)
                  return (
                    <div key={r.id} style={{
                      fontSize: 10, padding: '1px 4px', borderRadius: 3, marginBottom: 1,
                      background: C.accentBg, color: C.accent, overflow: 'hidden',
                      textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                    }}>
                      {w ? w.firstname : '—'}
                    </div>
                  )
                })}
                {dayRows.length > 2 && <div style={{ fontSize: 10, color: C.textDim }}>+{dayRows.length - 2}</div>}
              </div>
            </div>
          )
        })}
      </div>

      {/* Day detail panel */}
      {selectedDate && (
        <div style={{ marginTop: 16, border: `1px solid ${C.border}`, borderRadius: 10, overflow: 'hidden' }}>
          {/* Header */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 16px', background: C.accentBg, borderBottom: `1px solid ${C.border}` }}>
            <div>
              <p style={{ fontSize: 14, fontWeight: 700, color: C.textPrimary }}>{selectedLabel}</p>
              <p style={{ fontSize: 12, color: C.textDim, marginTop: 2 }}>{selectedRows.length} {selectedRows.length === 1 ? 'entry' : 'entries'}</p>
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                onClick={() => onAdd(selectedDate)}
                style={{ fontSize: 12, padding: '5px 12px', borderRadius: 6, border: `1px solid ${C.accent}`, background: C.accent, color: '#fff', cursor: 'pointer', fontFamily: 'inherit', fontWeight: 600 }}
              >+ Add</button>
              <button
                onClick={() => setSelectedDate(null)}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.textDim, display: 'flex', padding: 4 }}
                onMouseEnter={e => e.currentTarget.style.color = C.textPrimary}
                onMouseLeave={e => e.currentTarget.style.color = C.textDim}
              >
                <svg width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"><path d="M6 18L18 6M6 6l12 12" /></svg>
              </button>
            </div>
          </div>
          {selectedRows.length === 0 ? (
            <p style={{ padding: '24px 16px', textAlign: 'center', color: C.textDim, fontSize: 14 }}>No entries for this day</p>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }} dir={dir}>
                <thead>
                  <tr style={{ background: C.bg }}>
                    {[t('table.worker'), t('table.project'), t('table.checkin'), t('table.checkout'), t('table.duration')].map(h => (
                      <th key={h} style={thStyle}>{h}</th>
                    ))}
                    <th style={thStyle} />
                  </tr>
                </thead>
                <tbody>
                  {selectedRows.map(r => {
                    const w = workers.find(w => w.id === r.worker_id)
                    const proj = projects?.find(p => p.id === r.project_id)
                    const durMs = r.check_in && r.check_out ? new Date(r.check_out) - new Date(r.check_in) : null
                    const dur = durMs != null ? `${Math.floor(durMs/3600000)}h${String(Math.floor((durMs%3600000)/60000)).padStart(2,'0')}` : '—'
                    return (
                      <tr key={r.id} style={{ borderTop: `1px solid ${C.border}` }}>
                        <td style={{ ...tdStyle, fontWeight: 600 }}>{w ? `${w.firstname} ${w.name}` : '—'}</td>
                        <td style={tdStyle}>{proj?.name || '—'}</td>
                        <td style={{ ...tdStyle, fontFamily: 'ui-monospace, monospace', color: C.textMuted }}>{formatTime(r.check_in)}</td>
                        <td style={{ ...tdStyle, fontFamily: 'ui-monospace, monospace', color: C.textMuted }}>{r.check_out ? formatTime(r.check_out) : <span style={{ color: C.greenText, fontWeight: 600 }}>Active</span>}</td>
                        <td style={{ ...tdStyle, fontFamily: 'ui-monospace, monospace', color: C.accent }}>{dur}</td>
                        <td style={{ ...tdStyle }}>
                          <button onClick={() => onEdit(r)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.textDim, display: 'flex', padding: 2 }}
                            onMouseEnter={e => e.currentTarget.style.color = C.accent}
                            onMouseLeave={e => e.currentTarget.style.color = C.textDim}>
                            <svg width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"><path d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" /></svg>
                          </button>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  )
}

// ── WORKER DETAIL MODAL ──────────────────────────────────────────────────────

function WorkerDetailModal({ worker, onClose, todayArrivals, monthlySheets, holidays, exceptionDates, onExceptionsChanged, kpiYear, kpiMonth, projects, now }) {
  const { t, dir, lang } = useLanguage()
  const [viewMode, setViewMode] = useState('month')
  const [yearSheets, setYearSheets] = useState(null)
  const [loadingYear, setLoadingYear] = useState(false)
  const locale = { he: 'he-IL', en: 'en-US', ru: 'ru-RU' }[lang] || 'en-US'
  const effHolidays = effectiveHolidaysForWorker(holidays, exceptionDates)

  // Exception days (worker authorized to work through a holiday) — full rows
  // with a note, fetched separately from the parent's lightweight date Set.
  const [exceptions, setExceptions] = useState([])
  const [newExDate, setNewExDate] = useState(localToday())
  const [newExNote, setNewExNote] = useState('')
  const [savingEx, setSavingEx] = useState(false)

  const loadExceptions = useCallback(() => {
    supabase.from('worker_holiday_exceptions')
      .select('id,date,note')
      .eq('worker_id', worker.id)
      .gte('date', `${kpiYear}-01-01`)
      .lte('date', `${kpiYear}-12-31`)
      .order('date', { ascending: true })
      .then(({ data }) => setExceptions(data || []))
  }, [worker.id, kpiYear])

  useEffect(() => { loadExceptions() }, [loadExceptions])

  async function handleAddException() {
    if (!newExDate) return
    setSavingEx(true)
    await supabase.from('worker_holiday_exceptions').upsert(
      { worker_id: worker.id, date: newExDate, note: newExNote.trim() || null },
      { onConflict: 'worker_id,date' }
    )
    setNewExNote('')
    setSavingEx(false)
    loadExceptions()
    onExceptionsChanged?.()
  }

  async function handleRemoveException(id) {
    await supabase.from('worker_holiday_exceptions').delete().eq('id', id)
    loadExceptions()
    onExceptionsChanged?.()
  }

  useEffect(() => {
    if (viewMode !== 'year' || yearSheets != null) return
    let cancelled = false
    setLoadingYear(true)
    supabase.from('timesheets')
      .select('date,check_in,check_out')
      .eq('worker_id', worker.id)
      .gte('date', `${kpiYear}-01-01`)
      .lte('date', `${kpiYear}-12-31`)
      .not('check_in', 'is', null)
      .not('check_out', 'is', null)
      .then(({ data }) => {
        if (cancelled) return
        setYearSheets(data || [])
        setLoadingYear(false)
      })
    return () => { cancelled = true }
  }, [viewMode, worker.id, kpiYear, yearSheets])

  const workerSessions = todayArrivals.filter(s => s.worker_id === worker.id)
  let totalMs = 0
  workerSessions.forEach(s => {
    const out = s.check_out ? new Date(s.check_out).getTime() : now
    totalMs += out - new Date(s.check_in).getTime()
  })

  // Monthly (daily granularity) series — axis label is a short date, tooltip/table get the full date
  const daysInMonth = new Date(kpiYear, kpiMonth + 1, 0).getDate()
  const actualByDay = {}
  monthlySheets.forEach(s => {
    if (s.worker_id !== worker.id || !s.check_out) return
    const hours = (new Date(s.check_out).getTime() - new Date(s.check_in).getTime()) / 3600000
    if (hours > 12) return
    const day = s.date ? parseInt(s.date.slice(8, 10), 10) : new Date(s.check_in).getDate()
    actualByDay[day] = (actualByDay[day] || 0) + hours
  })
  const monthlySeries = []
  for (let d = 1; d <= daysInMonth; d++) {
    const dow = new Date(kpiYear, kpiMonth, d).getDay()
    const dateStr = `${kpiYear}-${String(kpiMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    const isWorkingDay = dow < 5 && !effHolidays.has(dateStr)
    const dateObj = new Date(kpiYear, kpiMonth, d)
    monthlySeries.push({
      label: `${d}/${kpiMonth + 1}`,
      fullLabel: new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long' }).format(dateObj),
      target: isWorkingDay ? HOURS_PER_WORKDAY : 0,
      actual: actualByDay[d] || 0,
    })
  }

  // Yearly (monthly granularity) series
  let yearlySeries = []
  if (yearSheets) {
    const actualByMonth = {}
    yearSheets.forEach(s => {
      if (!s.check_out) return
      const hours = (new Date(s.check_out).getTime() - new Date(s.check_in).getTime()) / 3600000
      if (hours > 12) return
      const m = s.date ? parseInt(s.date.slice(5, 7), 10) - 1 : new Date(s.check_in).getMonth()
      actualByMonth[m] = (actualByMonth[m] || 0) + hours
    })
    for (let m = 0; m < 12; m++) {
      const workDays = countWorkingDays(kpiYear, m, null, effHolidays)
      const dateObj = new Date(kpiYear, m, 1)
      yearlySeries.push({
        label: new Intl.DateTimeFormat(locale, { month: 'short' }).format(dateObj),
        fullLabel: new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(dateObj),
        target: workDays * HOURS_PER_WORKDAY,
        actual: actualByMonth[m] || 0,
      })
    }
  }

  const series = viewMode === 'year' ? yearlySeries : monthlySeries
  const unitLabel = viewMode === 'year' ? t('chart.perMonth') : t('chart.perDay')

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', backdropFilter: 'blur(5px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 50, padding: 16 }}>
      <div dir={dir} style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 18, width: '100%', maxWidth: 660, maxHeight: '87vh', display: 'flex', flexDirection: 'column', boxShadow: '0 16px 48px rgba(0,0,0,0.18), 0 2px 8px rgba(0,0,0,0.08)', animation: 'stModalIn 0.25s cubic-bezier(0.22,1,0.36,1) both' }}>
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '18px 22px', borderBottom: `1px solid ${C.border}`, flexShrink: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <div style={{ width: 38, height: 38, borderRadius: '50%', background: C.accentBg, border: `1px solid ${C.accentBorder}`, display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <span style={{ fontSize: 14, fontWeight: 700, color: C.accent }}>{(worker.firstname?.[0] || '') + (worker.name?.[0] || '')}</span>
            </div>
            <div>
              <p style={{ fontSize: 16, fontWeight: 700, color: C.textPrimary, letterSpacing: '-0.01em' }}>{worker.firstname} {worker.name}</p>
              <p style={{ fontSize: 12, color: C.textDim, marginTop: 1 }}>{t('dash.workerDetail')}</p>
            </div>
          </div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.textDim, display: 'flex', padding: 6, borderRadius: 8, transition: 'background 0.15s, color 0.15s' }}
            onMouseEnter={e => { e.currentTarget.style.color = C.textPrimary; e.currentTarget.style.background = C.bg }}
            onMouseLeave={e => { e.currentTarget.style.color = C.textDim; e.currentTarget.style.background = 'transparent' }}>
            <svg width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"><path d="M6 18L18 6M6 6l12 12" /></svg>
          </button>
        </div>
        {/* Target vs actual chart */}
        <div style={{ padding: '16px 22px', borderBottom: `1px solid ${C.border}`, flexShrink: 0 }}>
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 12 }}>
            <SegmentedToggle
              value={viewMode}
              onChange={setViewMode}
              options={[{ value: 'month', label: t('chart.monthly') }, { value: 'year', label: t('chart.yearly') }]}
            />
          </div>
          {viewMode === 'year' && loadingYear ? (
            <p style={{ padding: '24px 0', textAlign: 'center', color: C.textDim, fontSize: 13 }}>{t('chart.loading')}</p>
          ) : (
            <DualLineChart series={series} unitLabel={unitLabel} viewKey={viewMode} />
          )}
        </div>
        {/* Holiday work exceptions — this worker is authorized to work through a given holiday */}
        <div style={{ padding: '14px 22px', borderBottom: `1px solid ${C.border}`, flexShrink: 0 }}>
          <p style={{ fontSize: 12.5, fontWeight: 600, color: C.textPrimary, marginBottom: 2 }}>{t('exceptions.title')}</p>
          <p style={{ fontSize: 11, color: C.textDim, marginBottom: 10, lineHeight: 1.4 }}>{t('exceptions.hint')}</p>

          {exceptions.length > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 10 }}>
              {exceptions.map(ex => (
                <div key={ex.id} style={{ display: 'flex', alignItems: 'center', gap: 8, background: C.bg, border: `1px solid ${C.border}`, borderRadius: 8, padding: '6px 10px' }}>
                  <span style={{ fontSize: 12, fontFamily: 'ui-monospace, monospace', color: C.textPrimary, fontWeight: 600 }}>
                    {new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(ex.date + 'T00:00'))}
                  </span>
                  {ex.note && <span style={{ fontSize: 12, color: C.textMuted, flex: 1 }}>{ex.note}</span>}
                  <button onClick={() => handleRemoveException(ex.id)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.textDim, display: 'flex', padding: 2, marginInlineStart: 'auto' }}
                    onMouseEnter={e => e.currentTarget.style.color = C.danger}
                    onMouseLeave={e => e.currentTarget.style.color = C.textDim}>
                    <svg width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"><path d="M6 18L18 6M6 6l12 12" /></svg>
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <p style={{ fontSize: 12, color: C.textDim, marginBottom: 10 }}>{t('exceptions.empty')}</p>
          )}

          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <div style={{ width: 150 }}>
              <DatePicker value={newExDate} onChange={setNewExDate} />
            </div>
            <input
              value={newExNote}
              onChange={e => setNewExNote(e.target.value)}
              placeholder={t('exceptions.notePlaceholder')}
              style={{ flex: 1, minWidth: 120, padding: '8px 10px', borderRadius: 7, border: `1px solid ${C.border}`, background: C.bg, color: C.textPrimary, fontFamily: 'inherit', fontSize: 13, outline: 'none' }}
            />
            <button
              onClick={handleAddException}
              disabled={savingEx}
              style={{ background: C.accent, color: '#fff', border: 'none', borderRadius: 7, padding: '8px 16px', fontSize: 13, fontWeight: 600, cursor: savingEx ? 'default' : 'pointer', opacity: savingEx ? 0.6 : 1, fontFamily: 'inherit' }}
            >{t('common.add')}</button>
          </div>
        </div>
        {/* Sessions table */}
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
                        {isOngoing ? <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}><span style={{ width: 6, height: 6, borderRadius: '50%', background: C.greenDot, animation: 'pulse 1.5s infinite' }} />{t('dash.ongoing')}</span> : formatTime(s.check_out)}
                      </td>
                      <td style={{ ...tdStyle, borderTop: `1px solid ${C.border}`, fontFamily: 'ui-monospace, monospace', color: C.accent }}>{formatElapsed(durMs)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </div>
        {/* Total */}
        {workerSessions.length > 0 && (
          <div style={{ borderTop: `1px solid ${C.border}`, padding: '12px 20px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexShrink: 0 }}>
            <span style={{ fontSize: 13, fontWeight: 600, color: C.textMuted }}>{t('dash.totalTime')}</span>
            <span style={{ fontFamily: 'ui-monospace, monospace', fontSize: 15, fontWeight: 700, color: C.accent }}>{formatElapsed(totalMs)}</span>
          </div>
        )}
      </div>
    </div>
  )
}

// ── TEAM CHART MODAL ─────────────────────────────────────────────────────────

function TeamChartModal({ onClose, viewMode, onViewModeChange, series, unitLabel, loadingYear }) {
  const { t, dir } = useLanguage()
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', backdropFilter: 'blur(5px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 50, padding: 16 }}>
      <div dir={dir} style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 18, width: '100%', maxWidth: 660, display: 'flex', flexDirection: 'column', boxShadow: '0 16px 48px rgba(0,0,0,0.18), 0 2px 8px rgba(0,0,0,0.08)', animation: 'stModalIn 0.25s cubic-bezier(0.22,1,0.36,1) both' }}>
        {/* Header */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '18px 22px', borderBottom: `1px solid ${C.border}`, flexShrink: 0 }}>
          <p style={{ fontSize: 16, fontWeight: 700, color: C.textPrimary, letterSpacing: '-0.01em' }}>{t('kpi.teamPresence')}</p>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.textDim, display: 'flex', padding: 6, borderRadius: 8, transition: 'background 0.15s, color 0.15s' }}
            onMouseEnter={e => { e.currentTarget.style.color = C.textPrimary; e.currentTarget.style.background = C.bg }}
            onMouseLeave={e => { e.currentTarget.style.color = C.textDim; e.currentTarget.style.background = 'transparent' }}>
            <svg width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"><path d="M6 18L18 6M6 6l12 12" /></svg>
          </button>
        </div>
        {/* Target vs actual chart */}
        <div style={{ padding: '16px 22px' }}>
          <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 12 }}>
            <SegmentedToggle
              value={viewMode}
              onChange={onViewModeChange}
              options={[{ value: 'month', label: t('chart.monthly') }, { value: 'year', label: t('chart.yearly') }]}
            />
          </div>
          {viewMode === 'year' && loadingYear ? (
            <p style={{ padding: '24px 0', textAlign: 'center', color: C.textDim, fontSize: 13 }}>{t('chart.loading')}</p>
          ) : (
            <DualLineChart series={series} unitLabel={unitLabel} viewKey={viewMode} />
          )}
        </div>
      </div>
    </div>
  )
}

// ── DASHBOARD TAB ─────────────────────────────────────────────────────────────

function DashboardTab({ workers, projects }) {
  const { t, dir, lang } = useLanguage()
  const isMobile = useIsMobile()
  const [activeSessions,   setActiveSessions]   = useState([])
  const [todayArrivals,    setTodayArrivals]     = useState([])
  const [monthlySheets,    setMonthlySheets]     = useState([])
  const [now,              setNow]               = useState(Date.now())
  const [selectedWorker,   setSelectedWorker]    = useState(null)
  const [holidays, setHolidays] = useState(new Set())
  const [teamViewMode, setTeamViewMode] = useState('month')
  const [teamYearSheets, setTeamYearSheets] = useState(null)
  const [loadingTeamYear, setLoadingTeamYear] = useState(false)
  const [showTeamChart, setShowTeamChart] = useState(false)
  const [showHolidays, setShowHolidays] = useState(false)
  const nowForInit = new Date()
  const [monthlyTargetOverride, setMonthlyTargetOverride] = useState(() => {
    const v = localStorage.getItem(monthlyTargetKey(nowForInit.getFullYear(), nowForInit.getMonth()))
    return v ? parseFloat(v) : null
  })
  const [targetInput, setTargetInput] = useState(() => {
    const v = localStorage.getItem(monthlyTargetKey(nowForInit.getFullYear(), nowForInit.getMonth()))
    return v || ''
  })
  const [workingDaysOverride, setWorkingDaysOverride] = useState(() => {
    const v = localStorage.getItem(workingDaysKey(nowForInit.getFullYear(), nowForInit.getMonth()))
    return v ? parseInt(v, 10) : null
  })
  const [workingDaysInput, setWorkingDaysInput] = useState(() => {
    const v = localStorage.getItem(workingDaysKey(nowForInit.getFullYear(), nowForInit.getMonth()))
    return v || ''
  })

  const load = useCallback(async () => {
    const todayStr = today()
    const nowDate  = new Date()
    const monthStart = `${nowDate.getFullYear()}-${String(nowDate.getMonth() + 1).padStart(2, '0')}-01`
    const [{ data: active }, { data: arrivals }, { data: monthly }] = await Promise.all([
      supabase.from('timesheets').select('id,worker_id,project_id,check_in,location_status_in,project_codes(code),project_phases(name)').is('check_out', null).not('check_in', 'is', null).eq('date', todayStr),
      supabase.from('timesheets').select('id,worker_id,project_id,check_in,check_out,location_status_in,project_codes(code)').eq('date', todayStr).not('check_in', 'is', null).order('check_in', { ascending: true }),
      supabase.from('timesheets').select('worker_id,date,check_in,check_out').gte('date', monthStart).not('check_in', 'is', null).not('check_out', 'is', null),
    ])
    setActiveSessions(active || [])
    setTodayArrivals(arrivals || [])
    setMonthlySheets(monthly || [])
  }, [])

  useEffect(() => { load() }, [load])

  useEffect(() => {
    const ch = supabase.channel('dashboard-rt').on('postgres_changes', { event: '*', schema: 'public', table: 'timesheets' }, load).subscribe()
    const iv = setInterval(() => setNow(Date.now()), 1000)
    return () => { supabase.removeChannel(ch); clearInterval(iv) }
  }, [load])

  useEffect(() => {
    fetchConfirmedHolidays(new Date().getFullYear()).then(setHolidays)
  }, [])

  const teamWorkerIds = workers.map(w => w.id).join(',')
  const [workerExceptions, setWorkerExceptions] = useState({})
  const reloadWorkerExceptions = useCallback(() => {
    if (workers.length === 0) { setWorkerExceptions({}); return }
    fetchWorkerExceptions(workers.map(w => w.id), new Date().getFullYear()).then(setWorkerExceptions)
  }, [teamWorkerIds])
  useEffect(() => { reloadWorkerExceptions() }, [reloadWorkerExceptions])
  useEffect(() => {
    if (teamViewMode !== 'year' || teamYearSheets != null || workers.length === 0) return
    let cancelled = false
    setLoadingTeamYear(true)
    const year = new Date().getFullYear()
    supabase.from('timesheets')
      .select('worker_id,date,check_in,check_out')
      .in('worker_id', workers.map(w => w.id))
      .gte('date', `${year}-01-01`)
      .lte('date', `${year}-12-31`)
      .not('check_in', 'is', null)
      .not('check_out', 'is', null)
      .then(({ data }) => {
        if (cancelled) return
        setTeamYearSheets(data || [])
        setLoadingTeamYear(false)
      })
    return () => { cancelled = true }
  }, [teamViewMode, teamWorkerIds, teamYearSheets])

  // Deduplicate arrivals: keep earliest check_in per worker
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
  const expectedHoursNow   = totalWorkingDays > 0 ? (elapsedWorkingDays / totalWorkingDays) * monthlyTarget : 0
  const workerActualHours = {}
  monthlySheets.forEach(s => {
    if (!s.check_out) return
    const hours = (new Date(s.check_out).getTime() - new Date(s.check_in).getTime()) / 3600000
    if (hours > 12) return // skip anomalous sessions (forgotten clock-out, etc.)
    workerActualHours[s.worker_id] = (workerActualHours[s.worker_id] || 0) + hours
  })
  const totalActual = Object.values(workerActualHours).reduce((a, b) => a + b, 0)
  // Per-worker target: a manual override (team-wide) always wins; otherwise each
  // worker's own target excludes holidays they're personally excepted from.
  function workerMonthlyTarget(workerId) {
    if (monthlyTargetOverride != null || workingDaysOverride != null) return monthlyTarget
    const effHolidays = effectiveHolidaysForWorker(holidays, workerExceptions[workerId])
    return countWorkingDays(kpiYear, kpiMonth, null, effHolidays) * HOURS_PER_WORKDAY
  }
  const teamRate    = workers.length > 0 && monthlyTarget > 0
    ? Math.round(totalActual / (workers.length * monthlyTarget) * 100)
    : 0
  const expectedRate = totalWorkingDays > 0
    ? Math.round(elapsedWorkingDays / totalWorkingDays * 100)
    : 0

  // Team-wide יעד vs ביצוע series (same shape as the per-worker chart, aggregated over the whole team)
  const locale = { he: 'he-IL', en: 'en-US', ru: 'ru-RU' }[lang] || 'en-US'
  const teamSize = workers.length
  const daysInMonthTeam = new Date(kpiYear, kpiMonth + 1, 0).getDate()
  const teamActualByDay = {}
  monthlySheets.forEach(s => {
    if (!s.check_out) return
    const hours = (new Date(s.check_out).getTime() - new Date(s.check_in).getTime()) / 3600000
    if (hours > 12) return
    const day = s.date ? parseInt(s.date.slice(8, 10), 10) : new Date(s.check_in).getDate()
    teamActualByDay[day] = (teamActualByDay[day] || 0) + hours
  })
  const teamMonthlySeries = []
  for (let d = 1; d <= daysInMonthTeam; d++) {
    const dow = new Date(kpiYear, kpiMonth, d).getDay()
    const dateStr = `${kpiYear}-${String(kpiMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    const isWorkingDay = dow < 5 && !holidays.has(dateStr)
    const dateObj = new Date(kpiYear, kpiMonth, d)
    teamMonthlySeries.push({
      label: `${d}/${kpiMonth + 1}`,
      fullLabel: new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long' }).format(dateObj),
      target: isWorkingDay ? teamSize * HOURS_PER_WORKDAY : 0,
      actual: teamActualByDay[d] || 0,
    })
  }
  let teamYearlySeries = []
  if (teamYearSheets) {
    const teamActualByMonth = {}
    teamYearSheets.forEach(s => {
      if (!s.check_out) return
      const hours = (new Date(s.check_out).getTime() - new Date(s.check_in).getTime()) / 3600000
      if (hours > 12) return
      const m = s.date ? parseInt(s.date.slice(5, 7), 10) - 1 : new Date(s.check_in).getMonth()
      teamActualByMonth[m] = (teamActualByMonth[m] || 0) + hours
    })
    for (let m = 0; m < 12; m++) {
      const workDays = countWorkingDays(kpiYear, m, null, holidays)
      const dateObj = new Date(kpiYear, m, 1)
      teamYearlySeries.push({
        label: new Intl.DateTimeFormat(locale, { month: 'short' }).format(dateObj),
        fullLabel: new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(dateObj),
        target: teamSize * workDays * HOURS_PER_WORKDAY,
        actual: teamActualByMonth[m] || 0,
      })
    }
  }
  const teamSeries = teamViewMode === 'year' ? teamYearlySeries : teamMonthlySeries
  const teamUnitLabel = teamViewMode === 'year' ? t('chart.perMonth') : t('chart.perDay')

  return (
    <>
    {selectedWorker && (
      <WorkerDetailModal
        worker={selectedWorker}
        onClose={() => setSelectedWorker(null)}
        todayArrivals={todayArrivals}
        monthlySheets={monthlySheets}
        holidays={holidays}
        exceptionDates={workerExceptions[selectedWorker.id] || new Set()}
        onExceptionsChanged={reloadWorkerExceptions}
        kpiYear={kpiYear}
        kpiMonth={kpiMonth}
        projects={projects}
        now={now}
      />
    )}
    {showTeamChart && (
      <TeamChartModal
        onClose={() => setShowTeamChart(false)}
        viewMode={teamViewMode}
        onViewModeChange={setTeamViewMode}
        series={teamSeries}
        unitLabel={teamUnitLabel}
        loadingYear={loadingTeamYear}
      />
    )}
    {showHolidays && <HolidaysListModal onClose={() => setShowHolidays(false)} />}
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14, ...(isMobile ? {} : { height: 'calc(100vh - 188px)', minHeight: 360 }) }}>

      {/* Header compact */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexShrink: 0, gap: 10, flexWrap: 'wrap' }}>
        <h2 style={{ fontSize: 18, fontWeight: 700, color: C.textPrimary }}>{t('sup.tab.dashboard')}</h2>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            onClick={() => setShowHolidays(true)}
            style={{ display: 'flex', alignItems: 'center', gap: 6, background: 'none', border: `1px solid ${C.border}`, color: C.textMuted, borderRadius: 20, padding: '5px 12px', fontSize: 13, fontWeight: 500, cursor: 'pointer', fontFamily: 'inherit', transition: 'border-color 0.15s, color 0.15s' }}
            onMouseEnter={e => { e.currentTarget.style.borderColor = C.accentBorder; e.currentTarget.style.color = C.accent }}
            onMouseLeave={e => { e.currentTarget.style.borderColor = C.border; e.currentTarget.style.color = C.textMuted }}
          >
            <svg width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"><path d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" /></svg>
            {t('holidays.title')}
          </button>
          <div style={{
            display: 'flex', alignItems: 'center', gap: 6,
            background: C.greenBg, border: `1px solid ${C.greenBorder}`,
            borderRadius: 20, padding: '5px 12px',
          }}>
            <span style={{ width: 7, height: 7, borderRadius: '50%', background: C.greenDot, animation: activeSessions.length > 0 ? 'pulse 1.5s infinite' : 'none' }} />
            <span style={{ fontSize: 13, fontWeight: 600, color: C.greenText }}>
              {activeSessions.length} {t('dash.activeNow')}
            </span>
          </div>
        </div>
      </div>

      {/* Presence KPI card */}
      <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 10, padding: '12px 16px', display: 'flex', alignItems: 'center', gap: 20, flexShrink: 0, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flex: 1, minWidth: 220, flexWrap: 'wrap', rowGap: 8 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <p style={{ fontSize: 13, fontWeight: 600, color: C.textPrimary, marginBottom: 2 }}>{t('kpi.teamPresence')}</p>
              <button
                onClick={() => setShowTeamChart(true)}
                style={{
                  display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontFamily: 'inherit',
                  background: C.accentBg, border: `1px solid ${C.accentBorder}`, color: C.accent,
                  borderRadius: 999, padding: '7px 13px', minHeight: 36, fontSize: 12.5, fontWeight: 600,
                  marginBottom: 2, transition: 'background 0.15s',
                }}
                onMouseEnter={e => { e.currentTarget.style.background = C.accentBorder }}
                onMouseLeave={e => { e.currentTarget.style.background = C.accentBg }}
              >
                <svg width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"><path d="M3 3v18h18M7 14l4-4 3 3 5-6" /></svg>
                {t('chart.viewChart')}
              </button>
            </div>
            <p style={{ fontSize: 14, fontWeight: 500, color: C.textMuted }}>{elapsedWorkingDays}/{totalWorkingDays} {t('kpi.workingDays')}</p>
          </div>
          <div style={{ flex: 1, height: 8, background: C.border, borderRadius: 999, position: 'relative', minWidth: 80 }}>
            {/* Actual progress */}
            <div style={{ position: 'absolute', inset: '0 auto 0 0', width: `${Math.min(teamRate, 100)}%`, background: teamRate >= expectedRate ? C.greenDot : teamRate >= expectedRate * 0.8 ? 'oklch(0.72 0.18 55)' : 'oklch(0.58 0.22 25)', borderRadius: 999, transition: 'width 0.4s' }} />
            {/* Expected marker */}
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
              type="text"
              inputMode="decimal"
              placeholder={Number.isInteger(autoMonthlyTarget) ? String(autoMonthlyTarget) : autoMonthlyTarget.toFixed(1)}
              value={targetInput}
              onChange={e => setTargetInput(sanitizeDecimalInput(e.target.value))}
              onBlur={() => {
                const val = parseFloat(targetInput)
                if (!isNaN(val) && val > 0) {
                  setMonthlyTargetOverride(val)
                  localStorage.setItem(monthlyTargetKey(kpiYear, kpiMonth), String(val))
                } else {
                  setMonthlyTargetOverride(null)
                  setTargetInput('')
                  localStorage.removeItem(monthlyTargetKey(kpiYear, kpiMonth))
                }
              }}
              style={{ width: 64, padding: '5px 8px', borderRadius: 6, border: `1px solid ${monthlyTargetOverride != null ? C.accent : C.border}`, background: C.bg, color: C.textPrimary, fontFamily: 'inherit', fontSize: 13, outline: 'none' }}
            />
            {monthlyTargetOverride != null && (
              <button
                onClick={() => {
                  setMonthlyTargetOverride(null)
                  setTargetInput('')
                  localStorage.removeItem(monthlyTargetKey(kpiYear, kpiMonth))
                }}
                title="Reset to auto"
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.textDim, fontSize: 16, lineHeight: 1, padding: 2 }}
              >×</button>
            )}
            {monthlyTargetOverride == null && (
              <span style={{ fontSize: 11, color: C.textDim, whiteSpace: 'nowrap' }}>auto</span>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <label style={{ fontSize: 12, color: C.textMuted, fontWeight: 500, whiteSpace: 'nowrap' }}>{t('kpi.workingDaysTarget')}</label>
            <input
              type="number"
              min="1"
              placeholder={String(autoTotalWorkingDays)}
              value={workingDaysInput}
              onChange={e => setWorkingDaysInput(e.target.value)}
              onBlur={() => {
                const val = parseInt(workingDaysInput, 10)
                if (!isNaN(val) && val > 0) {
                  setWorkingDaysOverride(val)
                  localStorage.setItem(workingDaysKey(kpiYear, kpiMonth), String(val))
                } else {
                  setWorkingDaysOverride(null)
                  setWorkingDaysInput('')
                  localStorage.removeItem(workingDaysKey(kpiYear, kpiMonth))
                }
              }}
              style={{ width: 64, padding: '5px 8px', borderRadius: 6, border: `1px solid ${workingDaysOverride != null ? C.accent : C.border}`, background: C.bg, color: C.textPrimary, fontFamily: 'inherit', fontSize: 13, outline: 'none' }}
            />
            {workingDaysOverride != null && (
              <button
                onClick={() => {
                  setWorkingDaysOverride(null)
                  setWorkingDaysInput('')
                  localStorage.removeItem(workingDaysKey(kpiYear, kpiMonth))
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
              const currentSess = sess[0]
              const proj = currentSess ? projects.find(p => p.id === currentSess.project_id) : null
              return (
                <div key={w.id} style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                  padding: '10px 16px', borderTop: `1px solid ${C.border}`,
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <span style={{ width: 8, height: 8, borderRadius: '50%', flexShrink: 0, background: isActive ? C.greenDot : 'oklch(0.58 0.22 25)', animation: isActive ? 'pulse 1.5s infinite' : 'none' }} />
                    <button onClick={() => setSelectedWorker(w)} style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', fontFamily: 'inherit', textAlign: 'right' }}>
                      <p style={{ fontSize: 14, fontWeight: 500, color: C.accent, textDecoration: 'underline', textDecorationColor: 'oklch(0.75 0.08 250)' }}>{w.firstname} {w.name}</p>
                    </button>
                    {(() => {
                      const wTarget = workerMonthlyTarget(w.id)
                      const wRate = wTarget > 0 ? Math.round((workerActualHours[w.id] || 0) / wTarget * 100) : null
                      if (wRate === null) return null
                      const color = wRate >= 80 ? C.greenText : wRate >= 50 ? 'oklch(0.55 0.18 55)' : 'oklch(0.46 0.2 25)'
                      const bg    = wRate >= 80 ? C.greenBg  : wRate >= 50 ? 'oklch(0.96 0.04 55)'  : 'oklch(0.96 0.04 25)'
                      return <span style={{ fontSize: 12, fontWeight: 700, fontFamily: 'ui-monospace, monospace', color, background: bg, borderRadius: 999, padding: '2px 8px' }}>{wRate}%</span>
                    })()}
                    <button
                      onClick={() => setSelectedWorker(w)}
                      title={t('chart.viewChart')}
                      style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', width: 32, height: 32, flexShrink: 0, background: C.accentBg, border: `1px solid ${C.accentBorder}`, color: C.accent, borderRadius: 8, cursor: 'pointer', transition: 'background 0.15s' }}
                      onMouseEnter={e => { e.currentTarget.style.background = C.accentBorder }}
                      onMouseLeave={e => { e.currentTarget.style.background = C.accentBg }}
                    >
                      <svg width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"><path d="M3 3v18h18M7 14l4-4 3 3 5-6" /></svg>
                    </button>
                  </div>
                  {isActive ? (
                    <div style={{ textAlign: 'left' }}>
                      {proj && (
                        <p style={{ fontSize: 12, fontWeight: 500, color: C.textMuted, display: 'flex', alignItems: 'center', gap: 5, justifyContent: 'flex-end' }}>
                          {currentSess?.project_codes?.code && (
                            <span style={{ fontSize: 10, fontFamily: 'ui-monospace, monospace', fontWeight: 700, color: C.accent, background: C.bg, border: `1px solid ${C.border}`, padding: '1px 5px', borderRadius: 20 }}>
                              {currentSess.project_codes.code}
                            </span>
                          )}
                          {proj.name}
                          {currentSess?.project_phases?.name && (
                            <span style={{ fontSize: 11, color: 'oklch(0.38 0.14 280)', background: 'oklch(0.94 0.03 280)', border: '1px solid oklch(0.82 0.08 280)', padding: '1px 6px', borderRadius: 20 }}>
                              {currentSess.project_phases.name}
                            </span>
                          )}
                        </p>
                      )}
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
                  <tr>
                    <td colSpan={2} style={{ ...tdStyle, textAlign: 'center', color: C.textDim, padding: '32px 14px' }}>
                      {t('dash.noTodayArrivals')}
                    </td>
                  </tr>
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
    const ch = supabase.channel('sup-live').on('postgres_changes', { event: '*', schema: 'public', table: 'timesheets' }, fetchSessions).subscribe()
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
        <span style={{
          display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 500,
          color: C.greenText, background: C.greenBg, border: `1px solid ${C.greenBorder}`,
          padding: '5px 12px', borderRadius: 20,
        }}>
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

// ── TIMESHEETS TAB ────────────────────────────────────────────────────────────

function TimesheetsTab({ workers, projects, workerProjectIds }) {
  const { t } = useLanguage()
  const nowD = new Date()
  const [filters, setFilters] = useState({ from: firstOfMonth(nowD.getFullYear(), nowD.getMonth() + 1), to: localToday(), workerId: '', projectId: '' })
  const [rows,     setRows]     = useState([])
  const [loading,  setLoading]  = useState(false)
  const [editRow,  setEditRow]  = useState(null)
  const [showAdd,  setShowAdd]  = useState(false)
  const [addDate,  setAddDate]  = useState(null)
  const [viewMode, setViewMode] = useState('table')

  function setF(k) { return v => setFilters(f => ({ ...f, [k]: v })) }

  const fetchTimesheets = useCallback(async () => {
    setLoading(true)
    let q = supabase.from('timesheets').select('*, project_phases(name)').gte('date', filters.from).lte('date', filters.to).order('date', { ascending: false }).order('check_in', { ascending: false })
    if (filters.workerId)  q = q.eq('worker_id',  filters.workerId)
    if (filters.projectId) q = q.eq('project_id', filters.projectId)
    const { data } = await q
    setRows(data || []); setLoading(false)
  }, [filters])

  useEffect(() => { fetchTimesheets() }, [fetchTimesheets])

  async function handleDelete(id) {
    if (!confirm(t('ts.deleteConfirm'))) return
    await supabase.from('timesheets').delete().eq('id', id)
    fetchTimesheets()
  }

  const iconBtnStyle = { background: 'none', border: 'none', cursor: 'pointer', color: C.textDim, padding: 3, display: 'flex' }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {editRow && (
        <EditTimesheetModal
          row={editRow}
          workerName={(() => { const w = workers.find(w => w.id === editRow.worker_id); return w ? `${w.firstname} ${w.name}` : '—' })()}
          projects={projects.filter(p => workerProjectIds[editRow.worker_id]?.has(p.id) || p.id === editRow.project_id)}
          onSave={() => { setEditRow(null); fetchTimesheets() }}
          onClose={() => setEditRow(null)}
        />
      )}
      {showAdd && (
        <AddTimesheetModal
          workers={workers} projects={projects} workerProjectIds={workerProjectIds} defaultDate={addDate}
          onSave={() => { setShowAdd(false); setAddDate(null); fetchTimesheets() }}
          onClose={() => { setShowAdd(false); setAddDate(null) }}
        />
      )}

      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
        <div>
          <h2 style={{ fontSize: 20, fontWeight: 700, color: C.textPrimary }}>{t('ts.title')}</h2>
          <p style={{ fontSize: 13, color: C.textDim, marginTop: 2 }}>{t('ts.subtitle')}</p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          {/* View toggle */}
          <div style={{ display: 'flex', background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: 3, gap: 2 }}>
            {[
              { mode: 'table', icon: 'M3 10h18M3 6h18M3 14h18M3 18h18' },
              { mode: 'calendar', icon: 'M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z' },
            ].map(({ mode, icon }) => (
              <button key={mode} onClick={() => setViewMode(mode)}
                style={{
                  padding: '6px 8px', borderRadius: 6, border: 'none', cursor: 'pointer',
                  background: viewMode === mode ? C.accentBg : 'none',
                  color: viewMode === mode ? C.accent : C.textDim,
                  display: 'flex', alignItems: 'center', transition: 'background 0.15s',
                }}>
                <svg width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"><path d={icon} /></svg>
              </button>
            ))}
          </div>
          <PrimaryBtn onClick={() => { setAddDate(null); setShowAdd(true) }}>
            <svg width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"><path d="M12 4v16m8-8H4" /></svg>
            {t('ts.addDay')}
          </PrimaryBtn>
        </div>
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
        <span style={{ fontSize: 12, color: C.textDim, alignSelf: 'flex-end', paddingBottom: 2 }}>
          {t('ts.records').replace('{n}', rows.length)}
        </span>
        {(() => {
          const totalMs = rows.reduce((acc, row) => {
            if (row.is_anomaly) return acc
            const dur = getDuration(row.check_in, row.check_out)
            return dur ? acc + dur : acc
          }, 0)
          if (totalMs === 0) return null
          return (
            <span style={{ fontSize: 13, fontWeight: 700, color: C.accent, alignSelf: 'flex-end', marginLeft: 'auto', paddingBottom: 2, display: 'flex', alignItems: 'baseline', gap: 6 }}>
              {t('ts.totalHours')}
              <span style={{ fontSize: 18, fontFamily: 'ui-monospace, monospace' }}>{formatElapsed(totalMs)}</span>
            </span>
          )
        })()}
      </div>

      {/* Content */}
      {loading ? (
        <div style={{ padding: '48px 0' }}><Spinner /></div>
      ) : viewMode === 'calendar' ? (
        <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 10, padding: '16px 18px' }}>
          <MonthCalendar rows={rows} workers={workers} projects={projects} onEdit={row => setEditRow(row)} onAdd={dateStr => { setAddDate(dateStr); setShowAdd(true) }} />
        </div>
      ) : (
        <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 10, overflow: 'hidden' }}>
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 700 }}>
              <thead>
                <tr>
                  {[t('table.worker'),t('table.date'),t('table.project'),t('table.phase'),t('table.checkin'),t('table.checkout'),t('table.duration'),t('table.location'),t('table.anomaly'),''].map(h => (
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
                      <td style={{ ...tdStyle, borderTop: `1px solid ${C.border}` }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                          <button onClick={() => setEditRow(row)} title={t('ts.correctRecord')} style={iconBtnStyle}
                            onMouseEnter={e => e.currentTarget.style.color = C.accent}
                            onMouseLeave={e => e.currentTarget.style.color = C.textDim}>
                            <svg width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"><path d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" /></svg>
                          </button>
                          <button onClick={() => handleDelete(row.id)} title={t('ts.deleteRecord')} style={iconBtnStyle}
                            onMouseEnter={e => e.currentTarget.style.color = C.redText}
                            onMouseLeave={e => e.currentTarget.style.color = C.textDim}>
                            <svg width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"><path d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg>
                          </button>
                        </div>
                      </td>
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

// ── TEAM TAB ──────────────────────────────────────────────────────────────────

function TeamTab({ workers, projects, onRefresh, supervisorId }) {
  const { t } = useLanguage()
  const [showAddWorker,        setShowAddWorker]        = useState(false)
  const [showProjects,         setShowProjects]         = useState(null)
  const [unassigned,           setUnassigned]           = useState([])
  const [workerProjects,       setWorkerProjects]       = useState({})
  const [allProjectCodes,      setAllProjectCodes]      = useState({})
  const [workerCodeAssignments,setWorkerCodeAssignments]= useState({})
  const [assigning,            setAssigning]            = useState(null)
  const [removing,             setRemoving]             = useState(null)
  const [search,               setSearch]               = useState('')
  const [projectSearch,        setProjectSearch]        = useState('')
  const [pendingProjects,      setPendingProjects]      = useState(null)
  const [pendingCodes,         setPendingCodes]         = useState({})
  const [saving,               setSaving]               = useState(false)
  const [saveSuccess,          setSaveSuccess]          = useState(false)
  const [assignError,          setAssignError]          = useState('')

  const fetchUnassigned = useCallback(async () => {
    const { data: linked } = await supabase.from('worker_supervisors').select('worker_id').eq('supervisor_id', supervisorId)
    const linkedIds = (linked || []).map(r => r.worker_id)
    const query = supabase.from('users').select('id,firstname,name,email,username').eq('role', 'worker')
    const { data } = linkedIds.length > 0 ? await query.not('id', 'in', `(${linkedIds.join(',')})`) : await query
    setUnassigned(data || [])
  }, [supervisorId])

  const fetchWorkerProjects = useCallback(async () => {
    if (workers.length === 0) return
    const { data } = await supabase.from('worker_projects').select('worker_id,project_id').in('worker_id', workers.map(w => w.id))
    const map = {}
    workers.forEach(w => { map[w.id] = [] })
    data?.forEach(row => { map[row.worker_id]?.push(row.project_id) })
    setWorkerProjects(map)
  }, [workers])

  const fetchAllProjectCodes = useCallback(async () => {
    const { data } = await supabase.from('project_codes').select('id, project_id, code, label').order('created_at', { ascending: true })
    const map = {}
    ;(data || []).forEach(c => {
      if (!map[c.project_id]) map[c.project_id] = []
      map[c.project_id].push(c)
    })
    setAllProjectCodes(map)
  }, [])

  const fetchWorkerCodeAssignments = useCallback(async () => {
    if (workers.length === 0) return
    const { data } = await supabase.from('worker_project_codes').select('worker_id, project_code_id').in('worker_id', workers.map(w => w.id))
    const map = {}
    ;(data || []).forEach(r => {
      if (!map[r.worker_id]) map[r.worker_id] = []
      map[r.worker_id].push(r.project_code_id)
    })
    setWorkerCodeAssignments(map)
  }, [workers])

  useEffect(() => { fetchUnassigned() }, [fetchUnassigned])
  useEffect(() => { fetchWorkerProjects(); fetchWorkerCodeAssignments() }, [fetchWorkerProjects, fetchWorkerCodeAssignments])
  useEffect(() => { fetchAllProjectCodes() }, [fetchAllProjectCodes])

  async function addWorker(worker) {
    setAssigning(worker.id)
    const { error } = await supabase.from('worker_supervisors').upsert(
      { worker_id: worker.id, supervisor_id: supervisorId },
      { onConflict: 'worker_id,supervisor_id', ignoreDuplicates: true }
    )
    if (error) alert(error.message)
    else await Promise.all([onRefresh(), fetchUnassigned()])
    setAssigning(null)
  }

  async function removeWorker(worker) {
    if (!confirm(t('team.removeConfirm').replace('{name}', `${worker.firstname} ${worker.name}`))) return
    setRemoving(worker.id)
    const { error } = await supabase.from('worker_supervisors').delete().eq('worker_id', worker.id).eq('supervisor_id', supervisorId)
    if (error) alert(error.message)
    else await Promise.all([onRefresh(), fetchUnassigned()])
    setRemoving(null)
  }

  async function openProjectsModal(worker) {
    const existingProjectIds = new Set(workerProjects[worker.id] || [])
    setPendingProjects(existingProjectIds)
    setPendingCodes({})
    setSaveSuccess(false); setAssignError(''); setProjectSearch('')
    setShowProjects(worker)

    const [{ data: codesData }, { data: workerCodesData }] = await Promise.all([
      supabase.from('project_codes').select('id, project_id, code, label').order('created_at', { ascending: true }),
      supabase.from('worker_project_codes').select('project_code_id').eq('worker_id', worker.id),
    ])

    const freshProjectCodes = {}
    ;(codesData || []).forEach(c => {
      if (!freshProjectCodes[c.project_id]) freshProjectCodes[c.project_id] = []
      freshProjectCodes[c.project_id].push(c)
    })
    setAllProjectCodes(freshProjectCodes)

    const existingCodeIds = (workerCodesData || []).map(r => r.project_code_id)

    const codesMap = {}
    existingProjectIds.forEach(pid => {
      const projCodes = freshProjectCodes[pid] || []
      const assigned = projCodes.filter(pc => existingCodeIds.includes(pc.id)).map(pc => pc.id)
      codesMap[pid] = new Set(assigned.length > 0 || projCodes.length === 0 ? assigned : projCodes.map(pc => pc.id))
    })
    setPendingCodes(codesMap)
  }

  function closeProjectsModal() {
    setShowProjects(null); setPendingProjects(null); setPendingCodes({})
    setSaveSuccess(false); setAssignError(''); setProjectSearch('')
  }

  function togglePending(pid) {
    setPendingProjects(prev => {
      const n = new Set(prev)
      if (n.has(pid)) {
        n.delete(pid)
        setPendingCodes(pc => { const nc = { ...pc }; delete nc[pid]; return nc })
      } else {
        n.add(pid)
        const projCodes = allProjectCodes[pid] || []
        setPendingCodes(pc => ({ ...pc, [pid]: new Set(projCodes.map(c => c.id)) }))
      }
      return n
    })
  }

  function toggleCode(pid, codeId) {
    setPendingCodes(prev => {
      const codes = new Set(prev[pid] || [])
      codes.has(codeId) ? codes.delete(codeId) : codes.add(codeId)
      return { ...prev, [pid]: codes }
    })
  }

  async function saveProjectAssignments() {
    if (!showProjects || !pendingProjects) return
    setSaving(true); setAssignError('')

    try {
      // ── Fetch everything fresh from DB — never trust stale React state ──
      const [{ data: freshCodesData }, { data: currentWpData }, { data: currentWpcData }] = await Promise.all([
        supabase.from('project_codes').select('id, project_id'),
        supabase.from('worker_projects').select('project_id').eq('worker_id', showProjects.id),
        supabase.from('worker_project_codes').select('project_code_id').eq('worker_id', showProjects.id),
      ])

      // Build fresh project→codes map
      const freshProjCodes = {}
      ;(freshCodesData || []).forEach(c => {
        if (!freshProjCodes[c.project_id]) freshProjCodes[c.project_id] = []
        freshProjCodes[c.project_id].push(c.id)
      })

      const original        = new Set((currentWpData || []).map(r => r.project_id))
      const existingCodeIds = (currentWpcData || []).map(r => r.project_code_id)
      const toAdd           = [...pendingProjects].filter(id => !original.has(id))
      const toRemove        = [...original].filter(id => !pendingProjects.has(id))

      // Validate: selected projects with codes must have ≥1 code chosen
      for (const pid of pendingProjects) {
        const codes = freshProjCodes[pid] || []
        if (codes.length > 0) {
          const sel = pendingCodes[pid]
          if (!sel || sel.size === 0) {
            const proj = projects.find(p => p.id === pid)
            setAssignError(t('proj.errorMinCode').replace('{name}', proj?.name || pid))
            setSaving(false); return
          }
        }
      }

      // Block removal if worker has an active session on that project
      if (toRemove.length > 0) {
        const { data: active } = await supabase.from('timesheets').select('project_id')
          .eq('worker_id', showProjects.id).in('project_id', toRemove)
          .not('check_in', 'is', null).is('check_out', null)
        if (active?.length > 0) {
          const blocked = projects.find(p => p.id === active[0].project_id)
          setAssignError(t('proj.errorActiveSession').replace('{worker}', `${showProjects.firstname} ${showProjects.name}`).replace('{project}', blocked?.name || ''))
          setSaving(false); return
        }
      }

      // Remove projects (and their codes)
      for (const pid of toRemove) {
        const { error } = await supabase.from('worker_projects').delete().eq('worker_id', showProjects.id).eq('project_id', pid)
        if (error) throw new Error(error.message)
        const codeIds = freshProjCodes[pid] || []
        if (codeIds.length > 0) {
          await supabase.from('worker_project_codes').delete()
            .eq('worker_id', showProjects.id).in('project_code_id', codeIds)
        }
      }

      // Add new projects
      for (const pid of toAdd) {
        const { error } = await supabase.from('worker_projects').insert({ worker_id: showProjects.id, project_id: pid })
        if (error) throw new Error(error.message)
      }

      // Sync codes for all selected projects
      for (const pid of pendingProjects) {
        const allCodes = freshProjCodes[pid] || []
        if (allCodes.length === 0) continue
        const selectedIds     = [...(pendingCodes[pid] || [])]
        const existingForProj = allCodes.filter(id => existingCodeIds.includes(id))
        const codesToAdd      = selectedIds.filter(id => !existingForProj.includes(id))
        const codesToRemove   = existingForProj.filter(id => !selectedIds.includes(id))
        for (const cid of codesToRemove) {
          await supabase.from('worker_project_codes').delete()
            .eq('worker_id', showProjects.id).eq('project_code_id', cid)
        }
        for (const cid of codesToAdd) {
          const { error } = await supabase.from('worker_project_codes').insert({
            worker_id: showProjects.id, project_code_id: cid, assigned_by: supervisorId,
          })
          if (error) throw new Error(error.message)
        }
      }

      await Promise.all([fetchWorkerProjects(), fetchWorkerCodeAssignments()])
      setSaving(false); setSaveSuccess(true)
      setTimeout(() => closeProjectsModal(), 1200)
    } catch (err) {
      setAssignError(err.message)
      setSaving(false)
    }
  }

  const filteredUnassigned = unassigned.filter(w => `${w.firstname} ${w.name} ${w.username || w.email}`.toLowerCase().includes(search.toLowerCase()))

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between' }}>
        <div>
          <h2 style={{ fontSize: 20, fontWeight: 700, color: C.textPrimary }}>{t('team.title')}</h2>
          <p style={{ fontSize: 13, color: C.textDim, marginTop: 2 }}>{workers.length}</p>
        </div>
        <PrimaryBtn onClick={() => { setShowAddWorker(true); fetchUnassigned() }}>
          <svg width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"><path d="M12 4v16m8-8H4" /></svg>
          {t('team.addWorker')}
        </PrimaryBtn>
      </div>

      {workers.length === 0 ? (
        <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 10, padding: '48px 20px', textAlign: 'center', color: C.textDim }}>
          {t('team.noWorkers')}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {workers.map(worker => {
            const assigned   = (workerProjects[worker.id] || []).map(pid => projects.find(p => p.id === pid)).filter(Boolean)
            const workerCodes = workerCodeAssignments[worker.id] || []
            return (
              <div key={worker.id} style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 10, padding: '12px 16px' }}>
                <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, marginBottom: 8 }}>
                  <div style={{ minWidth: 0 }}>
                    <p style={{ fontSize: 14, fontWeight: 500, color: C.textPrimary }}>{worker.firstname} {worker.name}</p>
                    <p style={{ fontSize: 12, color: C.textDim, marginTop: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{worker.username || worker.email}</p>
                  </div>
                  <button onClick={() => removeWorker(worker)} disabled={removing === worker.id} title={t('team.removeConfirm').replace('{name}', '')}
                    style={{ background: 'none', border: 'none', cursor: removing === worker.id ? 'not-allowed' : 'pointer', color: C.textDim, opacity: removing === worker.id ? 0.4 : 1, flexShrink: 0, display: 'flex' }}
                    onMouseEnter={e => { if (removing !== worker.id) e.currentTarget.style.color = C.redText }}
                    onMouseLeave={e => e.currentTarget.style.color = C.textDim}>
                    <svg width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
                      <path d="M13 7a4 4 0 11-8 0 4 4 0 018 0zM9 14a6 6 0 00-6 6v1h12v-1a6 6 0 00-6-6zM21 12h-6" />
                    </svg>
                  </button>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
                  {assigned.length === 0 ? (
                    <span style={{ fontSize: 12, color: C.textDim }}>{t('team.noProjects')}</span>
                  ) : assigned.map(p => {
                    const assignedCodeCount = (allProjectCodes[p.id] || []).filter(pc => workerCodes.includes(pc.id)).length
                    const totalCodeCount    = (allProjectCodes[p.id] || []).length
                    return (
                      <span key={p.id} style={{
                        background: C.bg, border: `1px solid ${C.border}`,
                        color: C.textMuted, fontSize: 11, padding: '3px 8px',
                        borderRadius: 5, fontFamily: 'ui-monospace, monospace',
                      }}>
                        {p.name}
                        {totalCodeCount > 0 && (
                          <span style={{ marginRight: 5, color: assignedCodeCount > 0 ? C.accent : C.textDim }}>
                            ({assignedCodeCount}/{totalCodeCount})
                          </span>
                        )}
                      </span>
                    )
                  })}
                  <button onClick={() => openProjectsModal(worker)}
                    style={{ fontSize: 12, color: C.accent, background: C.accentBg, border: `1px solid ${C.accentBorder}`, borderRadius: 6, padding: '3px 10px', cursor: 'pointer', fontFamily: 'inherit' }}>
                    {t('team.manage')}
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Add worker modal */}
      {showAddWorker && (
        <Modal title={t('team.addWorker')} onClose={() => { setShowAddWorker(false); setSearch('') }}>
          <div style={{ position: 'relative', marginBottom: 12 }}>
            <svg width="14" height="14" fill="none" stroke={C.textDim} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"
              style={{ position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)' }}>
              <path d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0" />
            </svg>
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder={t('team.search')} style={{ ...inputStyle, paddingRight: 36 }} />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 280, overflowY: 'auto' }}>
            {filteredUnassigned.length === 0 ? (
              <p style={{ textAlign: 'center', color: C.textDim, fontSize: 14, padding: '24px 0' }}>
                {search ? t('common.noResults') : t('team.noAvailable')}
              </p>
            ) : filteredUnassigned.map(worker => (
              <div key={worker.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: C.bg, border: `1px solid ${C.border}`, borderRadius: 8, padding: '10px 14px' }}>
                <div>
                  <p style={{ fontSize: 14, fontWeight: 500, color: C.textPrimary }}>{worker.firstname} {worker.name}</p>
                  <p style={{ fontSize: 12, color: C.textDim }}>{worker.username || worker.email}</p>
                </div>
                <PrimaryBtn onClick={() => addWorker(worker)} loading={assigning === worker.id} style={{ padding: '6px 12px', fontSize: 12 }}>{t('common.add')}</PrimaryBtn>
              </div>
            ))}
          </div>
        </Modal>
      )}

      {/* Project + codes assignment modal */}
      {showProjects && pendingProjects && (
        <Modal title={t('proj.assignTitle').replace('{name}', `${showProjects.firstname} ${showProjects.name}`)} onClose={closeProjectsModal} wide>
          <p style={{ fontSize: 12, color: C.textDim, marginBottom: 12 }}>
            {t('proj.assignSubtitle')}
          </p>
          <div style={{ position: 'relative', marginBottom: 10 }}>
            <svg width="14" height="14" fill="none" stroke={C.textDim} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"
              style={{ position: 'absolute', right: 12, top: '50%', transform: 'translateY(-50%)' }}>
              <path d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0" />
            </svg>
            <input value={projectSearch} onChange={e => setProjectSearch(e.target.value)} placeholder={t('proj.search')} style={{ ...inputStyle, paddingRight: 36 }} />
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 320, overflowY: 'auto', marginBottom: 14 }}>
            {(() => {
              const filtered = projects.filter(p => p.name.toLowerCase().includes(projectSearch.toLowerCase()))
              if (filtered.length === 0) return <p style={{ textAlign: 'center', color: C.textDim, fontSize: 14, padding: '24px 0' }}>{projectSearch ? t('proj.noProjects') : t('proj.noAvailable')}</p>
              return filtered.map(proj => {
                const isSelected  = pendingProjects.has(proj.id)
                const projCodes   = allProjectCodes[proj.id] || []
                const selectedCodes = pendingCodes[proj.id] || new Set()
                return (
                  <div key={proj.id}>
                    {/* Project row */}
                    <button onClick={() => togglePending(proj.id)}
                      style={{
                        display: 'flex', alignItems: 'center', gap: 10, padding: '10px 12px',
                        width: '100%', borderRadius: isSelected && projCodes.length > 0 ? '8px 8px 0 0' : 8,
                        cursor: 'pointer', textAlign: 'right', fontFamily: 'inherit',
                        background: isSelected ? C.accentBg : C.bg,
                        border: `1px solid ${isSelected ? C.accentBorder : C.border}`,
                        transition: 'background 0.15s, border-color 0.15s',
                      }}>
                      <div style={{
                        width: 16, height: 16, borderRadius: 4, flexShrink: 0,
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        background: isSelected ? C.accent : C.surface,
                        border: `1px solid ${isSelected ? C.accent : C.border}`,
                      }}>
                        {isSelected && <svg width="10" height="10" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"><path d="M5 13l4 4L19 7" /></svg>}
                      </div>
                      <div style={{ flex: 1 }}>
                        <p style={{ fontSize: 14, fontWeight: 500, color: C.textPrimary }}>{proj.name}</p>
                      </div>
                      <div style={{ display: 'flex', gap: 6 }}>
                        {projCodes.length > 0 && (
                          <span style={{ fontSize: 11, color: isSelected ? C.accent : C.textDim }}>
                            {isSelected ? t('proj.codes').replace('{n}', `${selectedCodes.size}/${projCodes.length}`) : t('proj.codes').replace('{n}', projCodes.length)}
                          </span>
                        )}
                      </div>
                    </button>

                    {/* Codes sub-list */}
                    {isSelected && projCodes.length > 0 && (
                      <div style={{
                        borderRadius: '0 0 8px 8px', overflow: 'hidden',
                        border: `1px solid ${C.accentBorder}`, borderTop: 'none',
                        background: 'oklch(0.96 0.005 240)',
                      }}>
                        {projCodes.map((pc, idx) => {
                          const isCodeSelected = selectedCodes.has(pc.id)
                          return (
                            <button key={pc.id} onClick={() => toggleCode(proj.id, pc.id)}
                              style={{
                                display: 'flex', alignItems: 'center', gap: 10,
                                padding: '8px 12px 8px 16px', width: '100%',
                                cursor: 'pointer', textAlign: 'right', fontFamily: 'inherit',
                                background: isCodeSelected ? 'oklch(0.93 0.01 240)' : 'transparent',
                                border: 'none', borderTop: idx > 0 ? `1px solid ${C.border}` : 'none',
                                transition: 'background 0.1s',
                              }}>
                              <div style={{
                                width: 14, height: 14, borderRadius: '50%', flexShrink: 0,
                                display: 'flex', alignItems: 'center', justifyContent: 'center',
                                background: isCodeSelected ? C.accent : 'transparent',
                                border: `2px solid ${isCodeSelected ? C.accent : C.border}`,
                              }}>
                                {isCodeSelected && <div style={{ width: 5, height: 5, borderRadius: '50%', background: 'white' }} />}
                              </div>
                              <span style={{ fontFamily: 'ui-monospace, monospace', fontSize: 12, fontWeight: 600, color: isCodeSelected ? C.accent : C.textMuted }}>{pc.code}</span>
                              {pc.label && <span style={{ fontSize: 12, color: C.textDim }}>{pc.label}</span>}
                            </button>
                          )
                        })}
                      </div>
                    )}
                  </div>
                )
              })
            })()}
          </div>
          {assignError && (
            <div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, marginBottom: 12, padding: '10px 12px', background: C.redBg, border: `1px solid ${C.redBorder}`, borderRadius: 8, color: C.redText, fontSize: 13 }}>
              <svg width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24" style={{ flexShrink: 0, marginTop: 1 }}><path d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" /></svg>
              {assignError}
            </div>
          )}
          {saveSuccess ? (
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6, padding: '8px 0', color: C.greenText, fontSize: 14, fontWeight: 500 }}>
              <svg width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"><path d="M5 13l4 4L19 7" /></svg>
              {t('proj.updated')}
            </div>
          ) : (
            <div style={{ display: 'flex', gap: 10, paddingTop: 12, borderTop: `1px solid ${C.border}` }}>
              <SecondaryBtn onClick={closeProjectsModal} disabled={saving} style={{ flex: 1 }}>{t('common.cancel')}</SecondaryBtn>
              <PrimaryBtn onClick={saveProjectAssignments} loading={saving} style={{ flex: 1 }}>{t('common.confirm')}</PrimaryBtn>
            </div>
          )}
        </Modal>
      )}
    </div>
  )
}

// ── PROJECTS TAB ──────────────────────────────────────────────────────────────

function ProjectsTab({ projects, onRefresh }) {
  const { profile } = useAuth()
  const { t } = useLanguage()
  const [form, setForm]               = useState({ name: '' })
  const [stationCodes, setStationCodes] = useState([{ code: '', label: '' }])
  const [submitting, setSubmitting]   = useState(false)
  const [error, setError]             = useState('')
  const [deleting, setDeleting]       = useState(null)
  const [confirmDelete, setConfirmDelete] = useState(null) // proj object to confirm
  const [projectCodes, setProjectCodes] = useState({})
  const [expandedProject, setExpandedProject] = useState(null)
  const [codeForm, setCodeForm]       = useState({ code: '', label: '' })
  const [submittingCode, setSubmittingCode] = useState(false)
  const [codeError, setCodeError]     = useState('')

  const fetchProjectData = useCallback(async () => {
    const ids = projects.map(p => p.id)
    if (!ids.length) return
    const { data: codesData } = await supabase
      .from('project_codes')
      .select('id, project_id, code, label')
      .in('project_id', ids)
      .order('created_at', { ascending: true })
    const codesMap = {}
    ;(codesData || []).forEach(c => {
      if (!codesMap[c.project_id]) codesMap[c.project_id] = []
      codesMap[c.project_id].push(c)
    })
    setProjectCodes(codesMap)
  }, [projects])

  useEffect(() => { fetchProjectData() }, [fetchProjectData])

  async function handleCreate(e) {
    e.preventDefault(); setError(''); setSubmitting(true)
    if (!form.name.trim()) {
      setError(t('projTab.nameRequired'))
      setSubmitting(false); return
    }
    const validCodes = stationCodes.filter(c => c.code.trim())
    try {
      const { data: proj, error: dbErr } = await supabase.from('projects').insert({
        name: form.name.trim(),
        created_by: profile.id,
      }).select('id').single()
      if (dbErr) throw dbErr
      // Insert station codes if any were filled in
      for (const sc of validCodes) {
        const { error: cErr } = await supabase.from('project_codes').insert({
          project_id: proj.id,
          code: sc.code.trim().toUpperCase(),
          label: sc.label.trim() || null,
          created_by: profile.id,
        })
        if (cErr) throw cErr
      }
      setForm({ name: '' })
      setStationCodes([{ code: '', label: '' }])
      onRefresh()
    } catch (err) { setError(err.message) }
    finally { setSubmitting(false) }
  }

  async function handleDelete(proj) {
    setConfirmDelete(proj)
  }

  async function confirmDeleteProject() {
    const proj = confirmDelete
    setConfirmDelete(null)
    setDeleting(proj.id)
    const { error: dbErr } = await supabase.from('projects').delete().eq('id', proj.id)
    if (dbErr) alert(dbErr.message)
    else onRefresh()
    setDeleting(null)
  }

  async function handleAddCode(projectId) {
    setCodeError('')
    if (!codeForm.code.trim()) return
    setSubmittingCode(true)
    try {
      const { error: dbErr } = await supabase.from('project_codes').insert({
        project_id: projectId,
        code: codeForm.code.trim().toUpperCase(),
        label: codeForm.label.trim() || null,
        created_by: profile.id,
      })
      if (dbErr) throw dbErr
      setCodeForm({ code: '', label: '' })
      await fetchProjectData()
    } catch (err) { setCodeError(err.message) }
    finally { setSubmittingCode(false) }
  }

  async function handleDeleteCode(codeId) {
    const { error: dbErr } = await supabase.from('project_codes').delete().eq('id', codeId)
    if (dbErr) alert(dbErr.message)
    else await fetchProjectData()
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      <div>
        <h2 style={{ fontSize: 20, fontWeight: 700, color: C.textPrimary }}>{t('sup.tab.projects')}</h2>
        <p style={{ fontSize: 13, color: C.textDim, marginTop: 2 }}>{t('projTab.subtitle')}</p>
      </div>

      {/* New project form */}
      <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 10, padding: '18px 20px' }}>
        <p style={{ fontSize: 14, fontWeight: 600, color: C.textPrimary, marginBottom: 14 }}>{t('projTab.new')}</p>
        <form onSubmit={handleCreate}>
          {/* Project name */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 16 }}>
            <div style={{ flex: 1, minWidth: 180 }}>
              <label style={labelStyle}>{t('projTab.name')} <span style={{ color: C.redText }}>*</span></label>
              <input value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))} placeholder={t('projTab.name')} style={inputStyle} />
            </div>
          </div>

          {/* Station codes — at least 1 required */}
          <div style={{ marginBottom: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
              <label style={{ ...labelStyle, marginBottom: 0 }}>
                {t('projTab.stations')}
              </label>
              <button type="button"
                onClick={() => setStationCodes(s => [...s, { code: '', label: '' }])}
                style={{ fontSize: 12, color: C.accent, background: 'none', border: 'none', cursor: 'pointer', fontFamily: 'inherit', padding: '2px 4px' }}>
                {t('projTab.addStation')}
              </button>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {stationCodes.map((sc, i) => (
                <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <input
                    value={sc.code}
                    onChange={e => setStationCodes(s => s.map((x, j) => j === i ? { ...x, code: e.target.value } : x))}
                    placeholder={t('projTab.codeExample')}
                    style={{ ...inputStyle, width: 130, flexShrink: 0 }}
                  />
                  <input
                    value={sc.label}
                    onChange={e => setStationCodes(s => s.map((x, j) => j === i ? { ...x, label: e.target.value } : x))}
                    placeholder={t('projTab.descOptional')}
                    style={{ ...inputStyle, flex: 1 }}
                  />
                  {stationCodes.length > 1 && (
                    <button type="button"
                      onClick={() => setStationCodes(s => s.filter((_, j) => j !== i))}
                      style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.textDim, padding: 4, flexShrink: 0, display: 'flex' }}
                      onMouseEnter={e => e.currentTarget.style.color = C.redText}
                      onMouseLeave={e => e.currentTarget.style.color = C.textDim}>
                      <svg width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"><path d="M6 18L18 6M6 6l12 12" /></svg>
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          <PrimaryBtn loading={submitting}>
            {submitting ? null : t('projTab.addProject')}
          </PrimaryBtn>
        </form>
        {error && <p style={{ color: C.redText, fontSize: 13, marginTop: 10 }}>{error}</p>}
      </div>

      {/* Projects list */}
      {projects.length === 0 ? (
        <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 10, padding: '48px 20px', textAlign: 'center', color: C.textDim }}>
          {t('projTab.noProjects')}
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {projects.map(proj => {
            const codes = projectCodes[proj.id] || []
            const isExpanded = expandedProject === proj.id
            return (
              <div key={proj.id} style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 10, overflow: 'hidden' }}>
                {/* Project header row */}
                <div style={{ display: 'flex', alignItems: 'center', padding: '12px 16px', gap: 12 }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ fontSize: 14, fontWeight: 500, color: C.textPrimary }}>{proj.name}</span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                    <button
                      onClick={() => {
                        if (isExpanded) { setExpandedProject(null) }
                        else { setExpandedProject(proj.id); setCodeForm({ code: '', label: '' }); setCodeError('') }
                      }}
                      style={{
                        display: 'flex', alignItems: 'center', gap: 5, fontSize: 12, fontWeight: 500,
                        background: isExpanded ? C.accentBg : 'none',
                        border: `1px solid ${isExpanded ? C.accentBorder : C.border}`,
                        color: isExpanded ? C.accent : C.textMuted,
                        borderRadius: 6, padding: '4px 10px', cursor: 'pointer', fontFamily: 'inherit',
                        transition: 'background 0.15s, border-color 0.15s, color 0.15s',
                      }}
                    >
                      <svg width="12" height="12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
                        <path d="M7 7h10M7 12h10M7 17h6" />
                      </svg>
                      {t('proj.codes').replace('{n}', codes.length)}
                    </button>
                    <button
                      onClick={() => handleDelete(proj)} disabled={deleting === proj.id}
                      title={t('common.delete')}
                      style={{
                        background: 'none', border: 'none', padding: 4, display: 'flex',
                        cursor: deleting === proj.id ? 'not-allowed' : 'pointer',
                        color: C.textDim, opacity: deleting === proj.id ? 0.4 : 1,
                      }}
                      onMouseEnter={e => { if (deleting !== proj.id) e.currentTarget.style.color = C.redText }}
                      onMouseLeave={e => e.currentTarget.style.color = C.textDim}
                    >
                      <svg width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
                        <path d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                      </svg>
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div style={{ borderTop: `1px solid ${C.border}`, padding: '14px 16px', background: C.bg }}>
                    {codes.length === 0 ? (
                      <p style={{ fontSize: 12, color: C.textDim, marginBottom: 14 }}>{t('projTab.noCodes')}</p>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 5, marginBottom: 14 }}>
                        {codes.map(pc => (
                          <div key={pc.id} style={{
                            display: 'flex', alignItems: 'center', gap: 10,
                            padding: '8px 12px', borderRadius: 7,
                            background: C.surface, border: `1px solid ${C.border}`,
                          }}>
                            <span style={{
                              fontFamily: 'ui-monospace, monospace', fontSize: 12,
                              color: C.accent, fontWeight: 600,
                            }}>{pc.code}</span>
                            {pc.label && (
                              <span style={{ fontSize: 12, color: C.textMuted }}>{pc.label}</span>
                            )}
                            <button
                              onClick={() => handleDeleteCode(pc.id)}
                              style={{
                                marginRight: 'auto', background: 'none', border: 'none',
                                cursor: 'pointer', color: C.textDim, display: 'flex', padding: 2,
                              }}
                              onMouseEnter={e => e.currentTarget.style.color = C.redText}
                              onMouseLeave={e => e.currentTarget.style.color = C.textDim}
                            >
                              <svg width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
                                <path d="M6 18L18 6M6 6l12 12" />
                              </svg>
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                    <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' }}>
                      <div>
                        <label style={{ ...labelStyle, fontSize: 11 }}>{t('projTab.activityCode')}</label>
                        <input
                          value={codeForm.code}
                          onChange={e => setCodeForm(f => ({ ...f, code: e.target.value }))}
                          placeholder="ACT-01"
                          style={{ ...inputStyle, width: 110, fontSize: 13, padding: '7px 10px' }}
                        />
                      </div>
                      <div style={{ flex: 1, minWidth: 140 }}>
                        <label style={{ ...labelStyle, fontSize: 11 }}>{t('projTab.descOptional')}</label>
                        <input
                          value={codeForm.label}
                          onChange={e => setCodeForm(f => ({ ...f, label: e.target.value }))}
                          placeholder={t('projTab.descOptional')}
                          style={{ ...inputStyle, fontSize: 13, padding: '7px 10px' }}
                        />
                      </div>
                      <PrimaryBtn
                        onClick={() => handleAddCode(proj.id)}
                        loading={submittingCode}
                        disabled={!codeForm.code.trim()}
                        style={{ padding: '8px 14px', fontSize: 13, alignSelf: 'flex-end' }}
                      >
                        {submittingCode ? null : t('projTab.addCode')}
                      </PrimaryBtn>
                    </div>
                    {codeError && <p style={{ color: C.redText, fontSize: 12, marginTop: 8 }}>{codeError}</p>}
                  </div>
                )}

              </div>
            )
          })}
        </div>
      )}

      {/* Confirm delete modal */}
      {confirmDelete && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 999, padding: 20 }}>
          <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 12, padding: 28, maxWidth: 380, width: '100%' }}>
            <p style={{ fontSize: 16, fontWeight: 600, color: C.textPrimary, marginBottom: 10 }}>{t('projTab.deleteConfirm').replace('{name}', confirmDelete.name)}</p>
            <p style={{ fontSize: 13, color: C.textMuted, marginBottom: 20 }}>{t('common.cannotUndo')}</p>
            <div style={{ display: 'flex', gap: 10, justifyContent: 'flex-end' }}>
              <button onClick={() => setConfirmDelete(null)} style={{ padding: '8px 18px', borderRadius: 7, border: `1px solid ${C.border}`, background: 'none', color: C.textPrimary, cursor: 'pointer', fontSize: 14, fontFamily: 'inherit' }}>{t('common.cancel')}</button>
              <button onClick={confirmDeleteProject} style={{ padding: '8px 18px', borderRadius: 7, border: 'none', background: C.danger, color: '#fff', cursor: 'pointer', fontSize: 14, fontFamily: 'inherit', fontWeight: 600 }}>{t('common.delete')}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// ── EXPORT TAB ────────────────────────────────────────────────────────────────

function ExportTab({ workers, projects }) {
  const { t } = useLanguage()
  const nowD = new Date()
  const [mode, setMode]               = useState('monthly') // 'monthly' | 'annual'
  const [month, setMonth]             = useState(nowD.getMonth() + 1)
  const [year, setYear]               = useState(nowD.getFullYear())
  const [exporting, setExporting]     = useState(false)
  const [expectedHours, setExpectedHours] = useState('')
  const [holidays, setHolidays]       = useState(new Set())
  const months = t('export.months')
  const years = []
  for (let y = 2024; y <= nowD.getFullYear() + 1; y++) years.push(y)

  useEffect(() => { fetchConfirmedHolidays(year).then(setHolidays) }, [year])

  // Default "expected hours" to the same calc as the Dashboard's Team Presence KPI:
  // working days in the period × 8.5h/day (respecting any manual overrides the
  // supervisor saved there), so the export matches what's shown on screen.
  useEffect(() => {
    function monthTargetHours(y, month0) {
      const wdOverride = localStorage.getItem(workingDaysKey(y, month0))
      const workingDays = wdOverride != null ? parseInt(wdOverride, 10) : countWorkingDays(y, month0, null, holidays)
      const targetOverride = localStorage.getItem(monthlyTargetKey(y, month0))
      return targetOverride != null ? parseFloat(targetOverride) : workingDays * HOURS_PER_WORKDAY
    }
    let total = 0
    if (mode === 'monthly') {
      total = monthTargetHours(year, month - 1)
    } else {
      for (let m0 = 0; m0 < 12; m0++) total += monthTargetHours(year, m0)
    }
    setExpectedHours(total > 0 ? String(Math.round(total * 10) / 10) : '')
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
      'Anomaly':        getAnomaly(row),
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
        [t('table.worker')]:        d.name,
        [t('export.kpiActual')]:    d.actual,
        [t('export.kpiExpected')]:  kpi.expH,
        [t('export.kpiPct')]:       `${d.pct}%`,
        '':   '',
        ' ':  '',
        '  ': '',
      }
      // Team summary in first data row, 3 cols to the right
      if (idx === 0) {
        row['Team Presence %'] = `${kpi.teamPct}%`
        row['Team Actual (h)'] = Math.round(kpi.totalActual * 100) / 100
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
      let rows, mainSheetName, fileName, sheetRows

      if (mode === 'monthly') {
        const { data } = await supabase.from('timesheets')
          .select('*, project_codes(code, label), project_phases(name)')
          .gte('date', firstOfMonth(year, month))
          .lte('date', lastOfMonth(year, month))
          .order('date', { ascending: true }).order('check_in', { ascending: true })
        rows = data
        mainSheetName = months[month - 1]
        fileName = `ELTA Projects Tracker_${year}_${String(month).padStart(2, '0')}.xlsx`
        sheetRows = (rows || []).map(buildRow)
      } else {
        const { data } = await supabase.from('timesheets')
          .select('*, project_codes(code, label), project_phases(name)')
          .gte('date', `${year}-01-01`)
          .lte('date', `${year}-12-31`)
          .order('date', { ascending: true }).order('check_in', { ascending: true })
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

        <PrimaryBtn onClick={handleExport} loading={exporting} style={{ width: '100%', marginTop: 4 }}>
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

// ── MAIN ──────────────────────────────────────────────────────────────────────

export default function SupervisorPage() {
  const { profile } = useAuth()
  const { t, dir } = useLanguage()

  const TABS = [
    { id: 'dashboard',  label: t('sup.tab.dashboard'), icon: 'M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6' },
    { id: 'timesheets', label: t('sup.tab.timesheets'), icon: 'M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2' },
    { id: 'team',       label: t('sup.tab.team'),       icon: 'M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z' },
    { id: 'projects',   label: t('sup.tab.projects'),   icon: 'M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4' },
    { id: 'export',     label: t('sup.tab.export'),     icon: 'M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z' },
  ]
  const [tab,      setTab]      = useState('dashboard')
  const [workers,  setWorkers]  = useState([])
  const [projects, setProjects] = useState([])
  const [workerProjectIds, setWorkerProjectIds] = useState({})

  const fetchWorkers = useCallback(async () => {
    const { data } = await supabase.from('worker_supervisors').select('worker:users!worker_id(id,firstname,name,email,username,role)').eq('supervisor_id', profile.id)
    const sorted = (data || []).map(r => r.worker).filter(w => w && w.role === 'worker').sort((a, b) => a.name.localeCompare(b.name))
    setWorkers(sorted)
  }, [profile.id])

  const fetchProjects = useCallback(async () => {
    const { data } = await supabase.from('projects').select('id,name,project_codes(id,code,label)').order('name')
    setProjects(data || [])
  }, [])

  const fetchWorkerProjectIds = useCallback(async () => {
    const { data } = await supabase.from('worker_projects').select('worker_id,project_id')
    const map = {}
    ;(data || []).forEach(r => {
      if (!map[r.worker_id]) map[r.worker_id] = new Set()
      map[r.worker_id].add(r.project_id)
    })
    setWorkerProjectIds(map)
  }, [])

  useEffect(() => { fetchWorkers(); fetchProjects(); fetchWorkerProjectIds() }, [fetchWorkers, fetchProjects, fetchWorkerProjectIds])

  return (
    <AppLayout role="supervisor" tabs={TABS} activeTab={tab} onTabChange={setTab}>
      {tab === 'dashboard'  && <DashboardTab  workers={workers} projects={projects} />}
      {tab === 'timesheets' && <TimesheetsTab workers={workers} projects={projects} workerProjectIds={workerProjectIds} />}
      {tab === 'team'       && <TeamTab       workers={workers} projects={projects} onRefresh={fetchWorkers} supervisorId={profile.id} />}
      {tab === 'projects'   && <ProjectsTab   projects={projects} onRefresh={fetchProjects} />}
      {tab === 'export'     && <ExportTab     workers={workers} projects={projects} />}
    </AppLayout>
  )
}
