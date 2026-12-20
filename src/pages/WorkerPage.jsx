import { useState, useEffect, useRef, useCallback } from 'react'
import { useAuth } from '../context/AuthContext'
import { useLanguage } from '../context/LanguageContext'
import { supabase } from '../lib/supabase'
import { checkGeofence } from '../lib/geofence'
import LanguageSelector from '../components/LanguageSelector'
import { DualLineChart, SegmentedToggle } from '../components/TargetChart'
import HolidaysListModal from '../components/HolidaysListModal'
import { fetchConfirmedHolidays, fetchWorkerExceptions, effectiveHolidaysForWorker, countWorkingDays, HOURS_PER_WORKDAY } from '../lib/holidays'

// ── Helpers ─────────────────────────────────────────────────────────────────

function formatElapsed(ms) {
  const s = Math.floor(ms / 1000)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
}

function formatDuration(checkIn, checkOut) {
  if (!checkIn || !checkOut) return '—'
  return formatElapsed(new Date(checkOut) - new Date(checkIn))
}

function formatTime(ts) {
  if (!ts) return '—'
  return new Date(ts).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
}

function today() {
  return new Date().toISOString().slice(0, 10)
}

// ── Design tokens ────────────────────────────────────────────────────────────

const C = {
  bg:          'oklch(0.99 0.002 240)',
  surface:     'oklch(0.96 0.006 240)',
  border:      'oklch(0.88 0.015 240)',

  accent:      'oklch(0.32 0.12 250)',
  accentHover: 'oklch(0.26 0.11 250)',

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
  redDot:      'oklch(0.52 0.22 15)',

  orangeBg:    'oklch(0.96 0.03 55)',
  orangeBorder:'oklch(0.78 0.14 55)',
  orangeText:  'oklch(0.38 0.16 55)',
  orangeDot:   'oklch(0.52 0.18 55)',

  danger:      'oklch(0.50 0.20 15)',
  dangerHover: 'oklch(0.44 0.22 15)',
}

const ANOMALY_THRESHOLD_MS = 13 * 3600 * 1000
function isAnomalous(session) {
  if (!session?.check_in) return false
  return Date.now() - new Date(session.check_in).getTime() > ANOMALY_THRESHOLD_MS
}


// ── Toast ────────────────────────────────────────────────────────────────────

function Toast({ message, type, onDone }) {
  useEffect(() => {
    const t = setTimeout(onDone, 4000)
    return () => clearTimeout(t)
  }, [onDone])

  const bg = type === 'success' ? C.greenBg : C.redBg
  const border = type === 'success' ? C.greenBorder : C.redBorder
  const color = type === 'success' ? C.greenText : C.redText

  return (
    <div style={{
      position: 'fixed', bottom: 32, left: '50%', transform: 'translateX(-50%)',
      zIndex: 50, display: 'flex', alignItems: 'center', gap: 10,
      padding: '10px 18px', borderRadius: 10,
      background: bg, border: `1px solid ${border}`,
      color, fontSize: 14, fontWeight: 600,
      whiteSpace: 'nowrap', boxShadow: '0 8px 32px rgba(0,0,0,0.4)',
    }}>
      {type === 'success'
        ? <svg width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"><path d="M5 13l4 4L19 7" /></svg>
        : <svg width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"><path d="M6 18L18 6M6 6l12 12" /></svg>
      }
      {message}
    </div>
  )
}

// ── Confirm Clock-Out ────────────────────────────────────────────────────────

function ConfirmClockOut({ project, anomaly, onConfirm, onCancel }) {
  const { t, dir } = useLanguage()
  const [confirmHover, setConfirmHover] = useState(false)
  const [cancelHover, setCancelHover] = useState(false)
  return (
    <div style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.72)',
      backdropFilter: 'blur(4px)', display: 'flex',
      alignItems: 'flex-end', justifyContent: 'center', zIndex: 50, padding: 16,
    }}>
      <div dir={dir} style={{
        background: C.surface, border: `1px solid ${anomaly ? C.orangeBorder : C.border}`,
        borderRadius: 14, width: '100%', maxWidth: 400,
        padding: 24, marginBottom: 8,
      }}>
        <div style={{ fontSize: 17, fontWeight: 700, color: anomaly ? C.orangeText : C.textPrimary, marginBottom: 6 }}>
          {anomaly ? t('confirm.closeAnomaly') : t('confirm.exitTitle')}
        </div>
        <p style={{ fontSize: 14, color: C.textMuted, marginBottom: anomaly ? 12 : 24, lineHeight: 1.5 }}>
          {t('confirm.exitFrom')}{' '}
          <span style={{ color: C.textPrimary, fontWeight: 600 }}>{project.name}</span>?
        </p>
        {anomaly && (
          <div style={{
            background: C.orangeBg, border: `1px solid ${C.orangeBorder}`,
            borderRadius: 8, padding: '10px 12px', marginBottom: 20,
            fontSize: 13, color: C.orangeText, lineHeight: 1.6,
          }}>
            {t('confirm.anomalyWarning')}
          </div>
        )}
        <div style={{ display: 'flex', gap: 10 }}>
          <button
            onClick={onCancel}
            onMouseEnter={() => setCancelHover(true)}
            onMouseLeave={() => setCancelHover(false)}
            style={{
              flex: 1, padding: '11px 14px', borderRadius: 8, border: `1px solid ${C.border}`,
              background: cancelHover ? 'oklch(0.91 0.01 240)' : C.surface,
              color: C.textMuted, fontSize: 14, fontWeight: 600,
              cursor: 'pointer', fontFamily: 'inherit', transition: 'background 0.15s',
            }}
          >
            {t('confirm.cancel')}
          </button>
          <button
            onClick={onConfirm}
            onMouseEnter={() => setConfirmHover(true)}
            onMouseLeave={() => setConfirmHover(false)}
            style={{
              flex: 1, padding: '11px 14px', borderRadius: 8, border: 'none',
              background: confirmHover ? C.dangerHover : C.danger,
              color: 'oklch(0.97 0.01 15)', fontSize: 14, fontWeight: 600,
              cursor: 'pointer', fontFamily: 'inherit', transition: 'background 0.15s',
            }}
          >
            {t('confirm.exit')}
          </button>
        </div>
      </div>
    </div>
  )
}

// ── Code Picker ──────────────────────────────────────────────────────────────

function CodePickerModal({ project, onConfirm, onCancel }) {
  const { t, dir } = useLanguage()
  const [selected, setSelected] = useState(null)
  const [confirmHover, setConfirmHover] = useState(false)
  const [cancelHover, setCancelHover] = useState(false)

  return (
    <div style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.72)',
      backdropFilter: 'blur(4px)', display: 'flex',
      alignItems: 'flex-end', justifyContent: 'center', zIndex: 50, padding: 16,
    }}>
      <div dir={dir} style={{
        background: C.surface, border: `1px solid ${C.border}`,
        borderRadius: 14, width: '100%', maxWidth: 400,
        padding: 24, marginBottom: 8,
      }}>
        <div style={{ fontSize: 17, fontWeight: 700, color: C.textPrimary, marginBottom: 4 }}>
          {t('picker.title')}
        </div>
        <p style={{ fontSize: 14, color: C.textMuted, marginBottom: 16, lineHeight: 1.5 }}>
          {t('picker.project')} <span style={{ color: C.textPrimary, fontWeight: 600 }}>{project.name}</span>
        </p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 20 }}>
          {project.project_codes.map(pc => (
            <button
              key={pc.id}
              onClick={() => setSelected(pc)}
              style={{
                display: 'flex', alignItems: 'center', gap: 12,
                padding: '12px 14px', borderRadius: 8, textAlign: 'right',
                border: `1px solid ${selected?.id === pc.id ? C.accent : C.border}`,
                background: selected?.id === pc.id ? 'oklch(0.92 0.04 250)' : C.bg,
                cursor: 'pointer', fontFamily: 'inherit',
                transition: 'border-color 0.15s, background 0.15s',
              }}
            >
              <div style={{
                width: 18, height: 18, borderRadius: '50%', flexShrink: 0,
                border: `2px solid ${selected?.id === pc.id ? C.accent : C.border}`,
                background: selected?.id === pc.id ? C.accent : 'transparent',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}>
                {selected?.id === pc.id && (
                  <div style={{ width: 7, height: 7, borderRadius: '50%', background: 'white' }} />
                )}
              </div>
              <div>
                <p style={{
                  fontSize: 14, fontWeight: 600, color: C.textPrimary,
                  fontFamily: 'ui-monospace, SFMono-Regular, monospace',
                }}>{pc.code}</p>
                {pc.label && (
                  <p style={{ fontSize: 12, color: C.textMuted, marginTop: 2 }}>{pc.label}</p>
                )}
              </div>
            </button>
          ))}
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <button
            onClick={onCancel}
            onMouseEnter={() => setCancelHover(true)}
            onMouseLeave={() => setCancelHover(false)}
            style={{
              flex: 1, padding: '11px 14px', borderRadius: 8, border: `1px solid ${C.border}`,
              background: cancelHover ? 'oklch(0.91 0.01 240)' : C.surface,
              color: C.textMuted, fontSize: 14, fontWeight: 600,
              cursor: 'pointer', fontFamily: 'inherit', transition: 'background 0.15s',
            }}
          >{t('picker.cancel')}</button>
          <button
            onClick={() => selected && onConfirm(selected)}
            disabled={!selected}
            onMouseEnter={() => setConfirmHover(true)}
            onMouseLeave={() => setConfirmHover(false)}
            style={{
              flex: 1, padding: '11px 14px', borderRadius: 8, border: 'none',
              background: !selected ? 'oklch(0.78 0.06 250)' : confirmHover ? C.accentHover : C.accent,
              color: 'oklch(0.98 0.005 240)', fontSize: 14, fontWeight: 600,
              cursor: !selected ? 'not-allowed' : 'pointer',
              opacity: !selected ? 0.6 : 1,
              fontFamily: 'inherit', transition: 'background 0.15s',
            }}
          >{t('picker.confirm')}</button>
        </div>
      </div>
    </div>
  )
}


// ── GPS Badge (header pill) ──────────────────────────────────────────────────

function GPSBadge({ gps }) {
  const { t } = useLanguage()
  if (gps.status === 'loading') return (
    <span style={{
      display: 'flex', alignItems: 'center', gap: 6,
      fontSize: 12, fontWeight: 500, color: C.textMuted,
      background: C.surface, border: `1px solid ${C.border}`,
      padding: '4px 10px', borderRadius: 20,
    }}>
      <span style={{ width: 7, height: 7, borderRadius: '50%', background: C.textDim, animation: 'pulse 1.5s infinite' }} />
      {t('gps.locating')}
    </span>
  )
  if (gps.status === 'error') return (
    <span style={{
      display: 'flex', alignItems: 'center', gap: 6,
      fontSize: 12, fontWeight: 500, color: C.redText,
      background: C.redBg, border: `1px solid ${C.redBorder}`,
      padding: '4px 10px', borderRadius: 20,
    }}>
      <span style={{ width: 7, height: 7, borderRadius: '50%', background: C.redDot }} />
      {t('gps.unavailable')}
    </span>
  )
  const inZone = gps.zone === 'IN ZONE'
  return (
    <span style={{
      display: 'flex', alignItems: 'center', gap: 6,
      fontSize: 12, fontWeight: 500,
      color: inZone ? C.greenText : C.redText,
      background: inZone ? C.greenBg : C.redBg,
      border: `1px solid ${inZone ? C.greenBorder : C.redBorder}`,
      padding: '4px 10px', borderRadius: 20,
    }}>
      <span style={{ width: 7, height: 7, borderRadius: '50%', background: inZone ? C.greenDot : C.redDot }} />
      {gps.zone}
    </span>
  )
}

// ── GPS Banner (content area) ────────────────────────────────────────────────

function GPSBanner({ gps }) {
  const { t } = useLanguage()
  const baseStyle = {
    borderRadius: 10, padding: '12px 16px',
    display: 'flex', alignItems: 'center', gap: 12,
  }

  if (gps.status === 'loading') return (
    <div style={{ ...baseStyle, background: C.surface, border: `1px solid ${C.border}` }}>
      <span style={{ width: 10, height: 10, borderRadius: '50%', background: C.textDim, flexShrink: 0 }} />
      <div>
        <p style={{ fontSize: 11, color: C.textDim, fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.06em' }}>{t('gps.location')}</p>
        <p style={{ fontSize: 14, color: C.textPrimary, fontWeight: 600, marginTop: 2 }}>{t('gps.locating')}</p>
      </div>
    </div>
  )

  if (gps.status === 'error') return (
    <div style={{ ...baseStyle, background: C.redBg, border: `1px solid ${C.redBorder}` }}>
      <span style={{ width: 10, height: 10, borderRadius: '50%', background: C.redDot, flexShrink: 0 }} />
      <div>
        <p style={{ fontSize: 11, color: C.redText, fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.06em' }}>{t('gps.location')}</p>
        <p style={{ fontSize: 14, color: C.textPrimary, fontWeight: 600, marginTop: 2 }}>{t('gps.unavailableMsg')}</p>
      </div>
    </div>
  )

  const inZone = gps.zone === 'IN ZONE'
  return (
    <div style={{ ...baseStyle, background: inZone ? C.greenBg : C.redBg, border: `1px solid ${inZone ? C.greenBorder : C.redBorder}` }}>
      <span style={{ width: 10, height: 10, borderRadius: '50%', background: inZone ? C.greenDot : C.redDot, flexShrink: 0 }} />
      <div style={{ flex: 1 }}>
        <p style={{ fontSize: 11, color: inZone ? C.greenText : C.redText, fontWeight: 500, textTransform: 'uppercase', letterSpacing: '0.06em' }}>{t('gps.location')}</p>
        <p style={{ fontSize: 14, color: C.textPrimary, fontWeight: 600, marginTop: 2 }}>{inZone ? t('gps.inZone') : t('gps.outZone')}</p>
      </div>
      {!inZone && (
        <span style={{ fontSize: 12, color: C.redText, fontWeight: 500 }}>{t('gps.cannotCheckin')}</span>
      )}
    </div>
  )
}

// ── Project Card ─────────────────────────────────────────────────────────────

function ProjectCard({ project, session, now, onClockIn, onRequestCodeSwitch, processing }) {
  const availableCodes = project.project_codes || []
  const { t } = useLanguage()
  const isProcessing = processing.has(project.id)
  const [inHover, setInHover] = useState(false)
  const anomaly = session ? isAnomalous(session) : false

  const cardBg     = session ? (anomaly ? 'oklch(0.96 0.03 55)' : 'oklch(0.94 0.04 155)') : C.surface
  const cardBorder = session ? (anomaly ? C.orangeBorder : C.greenBorder) : C.border

  return (
    <div style={{
      borderRadius: 10,
      padding: 16,
      background: cardBg,
      border: `1px solid ${cardBorder}`,
      transition: 'border-color 0.2s, background 0.2s',
    }}>
      {/* Card header */}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 12 }}>
        <div>
          <p style={{ fontSize: 15, fontWeight: 600, color: C.textPrimary }}>{project.name}</p>
        </div>
        {session && (
          <span style={{
            display: 'flex', alignItems: 'center', gap: 5,
            fontSize: 11, fontWeight: 600,
            color: anomaly ? C.orangeText : C.greenText,
            background: anomaly ? C.orangeBg : C.greenBg,
            border: `1px solid ${anomaly ? C.orangeBorder : C.greenBorder}`,
            padding: '3px 9px', borderRadius: 20,
          }}>
            <span style={{ width: 6, height: 6, borderRadius: '50%', background: anomaly ? C.orangeDot : C.greenDot }} />
            {anomaly ? t('card.anomaly') : t('card.active')}
          </span>
        )}
      </div>

      {session ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {/* Timer */}
          <div style={{
            background: C.bg, borderRadius: 8, padding: '10px 14px', textAlign: 'center',
          }}>
            <p style={{ fontSize: 11, color: anomaly ? C.orangeText : C.textDim, marginBottom: 4 }}>
              {anomaly ? t('card.anomalyWarning') : t('card.elapsed')}
            </p>
            <p style={{
              fontFamily: 'ui-monospace, SFMono-Regular, monospace',
              fontSize: 26, fontWeight: 700,
              color: anomaly ? C.orangeText : C.textPrimary,
              letterSpacing: '0.05em',
            }}>
              {formatElapsed(now - new Date(session.check_in).getTime())}
            </p>
            <p style={{ fontSize: 11, color: C.textDim, marginTop: 4 }}>
              {session.date && session.date !== new Date().toISOString().slice(0, 10)
                ? <span style={{ color: C.orangeText, fontWeight: 600 }}>{t('card.openFrom')}{session.date} · </span>
                : null}
              {t('card.since')} {formatTime(session.check_in)}
              {session.location_status_in && (
                <span style={{ marginRight: 8, color: session.location_status_in === 'IN ZONE' ? C.greenText : C.redText }}>
                  · {session.location_status_in === 'IN ZONE' ? t('zone.inZone') : session.location_status_in === 'MANUAL' ? t('zone.manual') : t('zone.outOfZone')}
                </span>
              )}
            </p>
            {availableCodes.length > 1 && (
              <div style={{ marginTop: 6, display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: 5 }}>
                {availableCodes.map(pc => {
                  const isCurrent = pc.id === session.project_code_id
                  return (
                    <button
                      key={pc.id}
                      onClick={() => !isCurrent && onRequestCodeSwitch(session, project, pc)}
                      style={{
                        fontFamily: 'ui-monospace, monospace',
                        fontSize: 11, fontWeight: isCurrent ? 700 : 400,
                        color: isCurrent ? C.accent : C.textMuted,
                        background: isCurrent ? 'oklch(0.94 0.02 250)' : 'transparent',
                        border: `1px solid ${isCurrent ? 'oklch(0.78 0.08 250)' : C.border}`,
                        padding: '2px 8px', borderRadius: 20,
                        cursor: isCurrent ? 'default' : 'pointer',
                        transition: 'background 0.15s, border-color 0.15s, color 0.15s',
                      }}
                    >
                      {pc.code}
                    </button>
                  )
                })}
              </div>
            )}
            {availableCodes.length === 1 && session.project_codes?.code && (
              <div style={{ marginTop: 6, display: 'flex', justifyContent: 'center' }}>
                <span style={{ fontFamily: 'ui-monospace, monospace', fontSize: 11, color: C.accent, background: 'oklch(0.94 0.02 250)', border: '1px solid oklch(0.78 0.08 250)', padding: '2px 8px', borderRadius: 20 }}>
                  {session.project_codes.code}
                </span>
              </div>
            )}
          </div>
        </div>
      ) : (
        <button
          onClick={() => onClockIn(project)}
          disabled={isProcessing}
          onMouseEnter={() => setInHover(true)}
          onMouseLeave={() => setInHover(false)}
          style={{
            width: '100%', padding: '11px 14px', borderRadius: 8, border: 'none',
            background: inHover && !isProcessing ? C.accentHover : C.accent,
            color: 'oklch(0.98 0.005 240)', fontSize: 14, fontWeight: 600,
            cursor: isProcessing ? 'not-allowed' : 'pointer',
            opacity: isProcessing ? 0.6 : 1,
            fontFamily: 'inherit', transition: 'background 0.15s, opacity 0.15s',
          }}
        >
          {isProcessing ? t('card.connecting') : t('card.checkin')}
        </button>
      )}
    </div>
  )
}

// ── Switch Code Modal ────────────────────────────────────────────────────────

function SwitchCodeModal({ currentCode, newCode, onConfirm, onCancel }) {
  const { t, dir } = useLanguage()
  const [confirmHover, setConfirmHover] = useState(false)
  const [cancelHover,  setCancelHover]  = useState(false)

  return (
    <div style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)',
      backdropFilter: 'blur(4px)', display: 'flex',
      alignItems: 'flex-end', justifyContent: 'center', zIndex: 50, padding: 16,
    }}>
      <div dir={dir} style={{
        background: C.surface, border: `1px solid ${C.border}`,
        borderRadius: 14, width: '100%', maxWidth: 400,
        padding: 24, marginBottom: 8,
        boxShadow: '0 8px 32px rgba(0,0,0,0.12)',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
          <div style={{
            width: 36, height: 36, borderRadius: 10, flexShrink: 0,
            background: 'oklch(0.94 0.02 250)', border: '1px solid oklch(0.78 0.08 250)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>
            <svg width="16" height="16" fill="none" stroke={C.accent} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
              <path d="M7 7h10M7 12h10M7 17h6" />
            </svg>
          </div>
          <p style={{ fontSize: 16, fontWeight: 700, color: C.textPrimary }}>{t('switch.code.title')}</p>
        </div>

        <div style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 10, padding: '12px 14px', marginBottom: 20 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div style={{ flex: 1 }}>
              <p style={{ fontSize: 10, fontWeight: 600, color: C.textDim, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 2 }}>
                {t('switch.code.current')}
              </p>
              <p style={{ fontFamily: 'ui-monospace, monospace', fontSize: 13, fontWeight: 700, color: C.textMuted }}>{currentCode || '—'}</p>
            </div>
            <svg width="16" height="16" fill="none" stroke={C.accent} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"
              style={{ transform: dir === 'rtl' ? 'scaleX(-1)' : 'none', flexShrink: 0 }}>
              <path d="M5 12h14m-7-7l7 7-7 7" />
            </svg>
            <div style={{ flex: 1, textAlign: 'left' }}>
              <p style={{ fontSize: 10, color: C.textDim, marginBottom: 2 }}>&nbsp;</p>
              <p style={{ fontFamily: 'ui-monospace, monospace', fontSize: 13, fontWeight: 700, color: C.accent }}>{newCode}</p>
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 10 }}>
          <button onClick={onCancel} onMouseEnter={() => setCancelHover(true)} onMouseLeave={() => setCancelHover(false)}
            style={{
              flex: 1, padding: '11px 14px', borderRadius: 8,
              border: `1px solid ${C.border}`,
              background: cancelHover ? 'oklch(0.91 0.01 240)' : C.surface,
              color: C.textMuted, fontSize: 14, fontWeight: 600,
              cursor: 'pointer', fontFamily: 'inherit', transition: 'background 0.15s',
            }}>{t('switch.cancel')}</button>
          <button onClick={onConfirm} onMouseEnter={() => setConfirmHover(true)} onMouseLeave={() => setConfirmHover(false)}
            style={{
              flex: 1, padding: '11px 14px', borderRadius: 8, border: 'none',
              background: confirmHover ? C.accentHover : C.accent,
              color: 'white', fontSize: 14, fontWeight: 600,
              cursor: 'pointer', fontFamily: 'inherit', transition: 'background 0.15s',
            }}>{t('switch.code.confirm')}</button>
        </div>
      </div>
    </div>
  )
}

// ── Switch Project Confirm ───────────────────────────────────────────────────

function SwitchProjectModal({ currentProjectName, newProjectName, onConfirm, onCancel }) {
  const { t, dir } = useLanguage()
  const [confirmHover, setConfirmHover] = useState(false)
  const [cancelHover,  setCancelHover]  = useState(false)

  return (
    <div style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)',
      backdropFilter: 'blur(4px)', display: 'flex',
      alignItems: 'flex-end', justifyContent: 'center', zIndex: 50, padding: 16,
    }}>
      <div dir={dir} style={{
        background: C.surface, border: `1px solid ${C.border}`,
        borderRadius: 14, width: '100%', maxWidth: 400,
        padding: 24, marginBottom: 8,
        boxShadow: '0 8px 32px rgba(0,0,0,0.12)',
      }}>
        {/* Icon + title */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 8 }}>
          <div style={{
            width: 36, height: 36, borderRadius: 10, flexShrink: 0,
            background: C.orangeBg, border: `1px solid ${C.orangeBorder}`,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>
            <svg width="17" height="17" fill="none" stroke={C.orangeText} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
              <path d="M8 7h12m0 0l-4-4m4 4l-4 4M4 17h12m0 0l-4-4m4 4l-4 4" />
            </svg>
          </div>
          <p style={{ fontSize: 16, fontWeight: 700, color: C.textPrimary }}>{t('switch.title')}</p>
        </div>

        {/* From → To */}
        <div style={{
          background: C.bg, border: `1px solid ${C.border}`,
          borderRadius: 10, padding: '12px 14px', marginBottom: 16,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div style={{ flex: 1 }}>
              <p style={{ fontSize: 10, fontWeight: 600, color: C.textDim, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 2 }}>
                {t('card.active')}
              </p>
              <p style={{ fontSize: 13, fontWeight: 600, color: C.textMuted }}>{currentProjectName}</p>
            </div>
            <svg width="16" height="16" fill="none" stroke={C.orangeText} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"
              style={{ transform: dir === 'rtl' ? 'scaleX(-1)' : 'none', flexShrink: 0 }}>
              <path d="M5 12h14m-7-7l7 7-7 7" />
            </svg>
            <div style={{ flex: 1, textAlign: 'left' }}>
              <p style={{ fontSize: 10, fontWeight: 600, color: C.textDim, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 2 }}>
                {t('picker.project').replace(':', '')}
              </p>
              <p style={{ fontSize: 13, fontWeight: 700, color: C.textPrimary }}>{newProjectName}</p>
            </div>
          </div>
        </div>

        <p style={{ fontSize: 13, color: C.textMuted, marginBottom: 20, lineHeight: 1.5 }}>
          {t('switch.message').replace('{new}', newProjectName)}
        </p>

        <div style={{ display: 'flex', gap: 10 }}>
          <button
            onClick={onCancel}
            onMouseEnter={() => setCancelHover(true)}
            onMouseLeave={() => setCancelHover(false)}
            style={{
              flex: 1, padding: '11px 14px', borderRadius: 8,
              border: `1px solid ${C.border}`,
              background: cancelHover ? 'oklch(0.91 0.01 240)' : C.surface,
              color: C.textMuted, fontSize: 14, fontWeight: 600,
              cursor: 'pointer', fontFamily: 'inherit', transition: 'background 0.15s',
            }}
          >{t('switch.cancel')}</button>
          <button
            onClick={onConfirm}
            onMouseEnter={() => setConfirmHover(true)}
            onMouseLeave={() => setConfirmHover(false)}
            style={{
              flex: 1, padding: '11px 14px', borderRadius: 8, border: 'none',
              background: confirmHover ? C.accentHover : C.accent,
              color: 'white', fontSize: 14, fontWeight: 600,
              cursor: 'pointer', fontFamily: 'inherit', transition: 'background 0.15s',
            }}
          >{t('switch.confirm')}</button>
        </div>
      </div>
    </div>
  )
}

// ── My target vs actual chart modal ─────────────────────────────────────────

function MyChartModal({ workerId, onClose }) {
  const { t, dir, lang } = useLanguage()
  const [viewMode, setViewMode] = useState('month')
  const [holidays, setHolidays] = useState(new Set())
  const [monthSheets, setMonthSheets] = useState(null)
  const [yearSheets, setYearSheets] = useState(null)
  const [loadingYear, setLoadingYear] = useState(false)

  const nowD = new Date()
  const kpiYear = nowD.getFullYear()
  const kpiMonth = nowD.getMonth()
  const locale = { he: 'he-IL', en: 'en-US', ru: 'ru-RU' }[lang] || 'en-US'

  useEffect(() => {
    Promise.all([fetchConfirmedHolidays(kpiYear), fetchWorkerExceptions([workerId], kpiYear)])
      .then(([h, exceptions]) => setHolidays(effectiveHolidaysForWorker(h, exceptions[workerId])))
  }, [kpiYear, workerId])

  useEffect(() => {
    const monthStart = `${kpiYear}-${String(kpiMonth + 1).padStart(2, '0')}-01`
    supabase.from('timesheets')
      .select('date,check_in,check_out')
      .eq('worker_id', workerId)
      .gte('date', monthStart)
      .not('check_in', 'is', null)
      .not('check_out', 'is', null)
      .then(({ data }) => setMonthSheets(data || []))
  }, [workerId, kpiYear, kpiMonth])

  useEffect(() => {
    if (viewMode !== 'year' || yearSheets != null) return
    let cancelled = false
    setLoadingYear(true)
    supabase.from('timesheets')
      .select('date,check_in,check_out')
      .eq('worker_id', workerId)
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
  }, [viewMode, workerId, kpiYear, yearSheets])

  const daysInMonth = new Date(kpiYear, kpiMonth + 1, 0).getDate()
  const actualByDay = {}
  ;(monthSheets || []).forEach(s => {
    if (!s.check_out) return
    const hours = (new Date(s.check_out).getTime() - new Date(s.check_in).getTime()) / 3600000
    if (hours > 12) return
    const day = s.date ? parseInt(s.date.slice(8, 10), 10) : new Date(s.check_in).getDate()
    actualByDay[day] = (actualByDay[day] || 0) + hours
  })
  const monthlySeries = []
  for (let d = 1; d <= daysInMonth; d++) {
    const dow = new Date(kpiYear, kpiMonth, d).getDay()
    const dateStr = `${kpiYear}-${String(kpiMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
    const isWorkingDay = dow < 5 && !holidays.has(dateStr)
    const dateObj = new Date(kpiYear, kpiMonth, d)
    monthlySeries.push({
      label: `${d}/${kpiMonth + 1}`,
      fullLabel: new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long' }).format(dateObj),
      target: isWorkingDay ? HOURS_PER_WORKDAY : 0,
      actual: actualByDay[d] || 0,
    })
  }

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
      const workDays = countWorkingDays(kpiYear, m, null, holidays)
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
      <div dir={dir} style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 18, width: '100%', maxWidth: 640, maxHeight: '87vh', overflowY: 'auto', display: 'flex', flexDirection: 'column', boxShadow: '0 16px 48px rgba(0,0,0,0.18), 0 2px 8px rgba(0,0,0,0.08)', animation: 'stModalIn 0.25s cubic-bezier(0.22,1,0.36,1) both' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '18px 22px', borderBottom: `1px solid ${C.border}`, flexShrink: 0 }}>
          <p style={{ fontSize: 16, fontWeight: 700, color: C.textPrimary, letterSpacing: '-0.01em' }}>{t('chart.title')}</p>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.textDim, display: 'flex', padding: 6, borderRadius: 8, transition: 'background 0.15s, color 0.15s' }}
            onMouseEnter={e => { e.currentTarget.style.color = C.textPrimary; e.currentTarget.style.background = C.bg }}
            onMouseLeave={e => { e.currentTarget.style.color = C.textDim; e.currentTarget.style.background = 'transparent' }}>
            <svg width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"><path d="M6 18L18 6M6 6l12 12" /></svg>
          </button>
        </div>
        <div style={{ padding: '16px 22px' }}>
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
      </div>
    </div>
  )
}

// ── Main Page ────────────────────────────────────────────────────────────────

export default function WorkerPage() {
  const { profile, logout } = useAuth()
  const { t, dir, lang } = useLanguage()
  const [projects, setProjects]           = useState([])
  const [activeSessions, setActiveSessions] = useState([])
  const [completedToday, setCompletedToday] = useState([])
  const [gps, setGps]                     = useState({ status: 'loading', lat: null, lng: null, zone: null })
  const [processing, setProcessing]       = useState(new Set())
  const [now, setNow]                     = useState(Date.now())
  const [error, setError]                 = useState('')
  const [toast, setToast]                 = useState(null)
  const [confirmData, setConfirmData]     = useState(null)
  const [codePickerProject, setCodePickerProject] = useState(null)
  const [switchData, setSwitchData] = useState(null)
  const [codeSwitchData, setCodeSwitchData] = useState(null) // { session, project, newCode }
  const [showChart, setShowChart] = useState(false)
  const [showHolidays, setShowHolidays] = useState(false)
  const watchId = useRef(null)

  useEffect(() => { window.scrollTo(0, 0) }, [])

  useEffect(() => {
    const iv = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(iv)
  }, [])

  const fetchProjects = useCallback(async () => {
    const { data: wpData } = await supabase
      .from('worker_projects')
      .select('project_id, projects(id, name)')
      .eq('worker_id', profile.id)
    if (!wpData?.length) { setProjects([]); return }

    const { data: wcData } = await supabase
      .from('worker_project_codes')
      .select('project_codes(id, code, label, project_id)')
      .eq('worker_id', profile.id)

    const codesByProject = {}
    const allCodeIds = []
    wcData?.forEach(row => {
      const pc = row.project_codes
      if (!pc) return
      if (!codesByProject[pc.project_id]) codesByProject[pc.project_id] = []
      codesByProject[pc.project_id].push({ id: pc.id, code: pc.code, label: pc.label })
      allCodeIds.push(pc.id)
    })

    setProjects(wpData.map(r => ({
      ...r.projects,
      project_codes: codesByProject[r.project_id] || []
    })))
  }, [profile.id])

  const fetchTimesheets = useCallback(async () => {
    const [{ data: activeData }, { data: completedData }] = await Promise.all([
      supabase.from('timesheets')
        .select('*, project_codes(code, label)')
        .eq('worker_id', profile.id)
        .not('check_in', 'is', null)
        .is('check_out', null),
      supabase.from('timesheets')
        .select('*, project_codes(code, label)')
        .eq('worker_id', profile.id)
        .eq('date', today())
        .not('check_out', 'is', null)
        .order('check_in', { ascending: true }),
    ])

    setActiveSessions(activeData || [])
    setCompletedToday(completedData || [])
  }, [profile.id])

  useEffect(() => {
    fetchProjects()
    fetchTimesheets()
  }, [fetchProjects, fetchTimesheets])

  useEffect(() => {
    const channel = supabase
      .channel('worker-timesheets')
      .on('postgres_changes', {
        event: '*', schema: 'public', table: 'timesheets',
        filter: `worker_id=eq.${profile.id}`
      }, () => fetchTimesheets())
      .subscribe()
    return () => supabase.removeChannel(channel)
  }, [profile.id, fetchTimesheets])

  useEffect(() => {
    if (!navigator.geolocation) {
      setGps({ status: 'error', lat: null, lng: null, zone: null })
      return
    }
    watchId.current = navigator.geolocation.watchPosition(
      pos => {
        const lat = pos.coords.latitude
        const lng = pos.coords.longitude
        setGps({ status: 'ok', lat, lng, zone: checkGeofence(lat, lng) })
      },
      () => setGps({ status: 'error', lat: null, lng: null, zone: null }),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 5000 }
    )
    return () => navigator.geolocation.clearWatch(watchId.current)
  }, [])

  function addProcessing(id) { setProcessing(prev => new Set([...prev, id])) }
  function removeProcessing(id) { setProcessing(prev => { const s = new Set(prev); s.delete(id); return s }) }

  async function getGpsNow() {
    return new Promise((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(
        pos => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
        reject,
        { enableHighAccuracy: true, timeout: 8000 }
      )
    })
  }

  function handleClockInRequest(project) {
    if (project.project_codes && project.project_codes.length > 0) {
      setCodePickerProject(project)
    } else {
      handleClockIn(project, null, null)
    }
  }

  async function handleClockIn(project, projectCode, phase) {
    setError('')
    if (activeSessions.length > 0) {
      const stuckSession = activeSessions[0]
      const stuckDate = stuckSession.date
      const isOldSession = stuckDate && stuckDate !== today()
      if (isOldSession) {
        setError({ key: 'error.openSession', date: stuckDate })
        return
      }
      if (stuckSession.project_id === project.id) {
        setError('error.alreadyIn')
        return
      }
      // Projet différent → demander confirmation de switch
      setSwitchData({ session: stuckSession, project, projectCode, phase })
      return
    }
    addProcessing(project.id)
    try {
      let lat, lng, zone
      try {
        const pos = await getGpsNow()
        lat = pos.lat; lng = pos.lng
        zone = checkGeofence(lat, lng)
      } catch {
        removeProcessing(project.id)
        setError('error.noGps')
        return
      }
      if (zone === 'OUT OF ZONE') {
        removeProcessing(project.id)
        setError('error.outOfZone')
        return
      }
      const { error: dbErr } = await supabase.from('timesheets').insert({
        worker_id: profile.id, project_id: project.id,
        project_code_id: projectCode?.id ?? null,
        phase_id: phase?.id ?? null,
        check_in: new Date().toISOString(),
        latitude_in: lat, longitude_in: lng,
        location_status_in: zone, date: today()
      })
      if (dbErr) throw dbErr
      await fetchTimesheets()
      const codeStr = projectCode ? ` · ${projectCode.code}` : ''
      const phaseStr = phase ? ` · ${phase.name}` : ''
      setToast({ message: t('toast.checkin').replace('{project}', project.name).replace('{code}', codeStr + phaseStr), type: 'success' })
    } catch (err) {
      setError(err.message || t('error.checkinFailed'))
    } finally {
      removeProcessing(project.id)
    }
  }

  async function handleCodeSwitchConfirm() {
    const { session, project, newCode } = codeSwitchData
    setCodeSwitchData(null)
    setError('')
    addProcessing(project.id)
    try {
      const pos = await getGpsNow()
      const { lat, lng } = pos
      const zone = checkGeofence(lat, lng)
      if (zone === 'OUT OF ZONE') {
        setError('error.outOfZone')
        removeProcessing(project.id)
        return
      }
      const ts = new Date().toISOString()
      const { error: outErr } = await supabase.from('timesheets').update({
        check_out: ts,
        latitude_out: lat, longitude_out: lng,
        location_status_out: zone, is_anomaly: false,
      }).eq('id', session.id)
      if (outErr) throw outErr
      const { error: inErr } = await supabase.from('timesheets').insert({
        worker_id: profile.id,
        project_id: session.project_id,
        project_code_id: newCode.id,
        phase_id: null,
        check_in: ts,
        latitude_in: lat, longitude_in: lng,
        location_status_in: zone, date: today()
      })
      if (inErr) throw inErr
      await fetchTimesheets()
      setToast({ message: t('toast.codeSwitch').replace('{code}', newCode.code), type: 'success' })
    } catch (err) {
      setError(err.message || t('error.checkinFailed'))
    } finally {
      removeProcessing(project.id)
    }
  }

  async function handleSwitchConfirm() {
    const { session, project, projectCode, phase } = switchData
    setSwitchData(null)
    setError('')
    addProcessing(project.id)
    try {
      let lat, lng, zone
      try {
        const pos = await getGpsNow()
        lat = pos.lat; lng = pos.lng
        zone = checkGeofence(lat, lng)
      } catch {
        setError('error.noGps')
        removeProcessing(project.id)
        return
      }
      if (zone === 'OUT OF ZONE') {
        setError('error.outOfZone')
        removeProcessing(project.id)
        return
      }
      const ts = new Date().toISOString()
      const { error: outErr } = await supabase.from('timesheets').update({
        check_out: ts,
        latitude_out: lat, longitude_out: lng,
        location_status_out: zone, is_anomaly: false,
      }).eq('id', session.id)
      if (outErr) throw outErr
      const { error: inErr } = await supabase.from('timesheets').insert({
        worker_id: profile.id, project_id: project.id,
        project_code_id: projectCode?.id ?? null,
        phase_id: phase?.id ?? null,
        check_in: ts,
        latitude_in: lat, longitude_in: lng,
        location_status_in: zone, date: today()
      })
      if (inErr) throw inErr
      await fetchTimesheets()
      const codeStr = projectCode ? ` · ${projectCode.code}` : ''
      const phaseStr = phase ? ` · ${phase.name}` : ''
      setToast({ message: t('toast.switched').replace('{project}', project.name + codeStr + phaseStr), type: 'success' })
    } catch (err) {
      setError(err.message || t('error.checkinFailed'))
    } finally {
      removeProcessing(project.id)
    }
  }

  function handleRequestClockOut(session, project) {
    setConfirmData({ session, project, anomaly: isAnomalous(session) })
  }

  async function handleClockOut(session, project) {
    setConfirmData(null)
    setError('')
    addProcessing(project.id)
    const anomaly = isAnomalous(session)
    try {
      let lat, lng, zone
      try {
        const pos = await getGpsNow()
        lat = pos.lat; lng = pos.lng
        zone = checkGeofence(lat, lng)
      } catch {
        if (anomaly) {
          lat = null; lng = null; zone = 'MANUAL'
        } else {
          removeProcessing(project.id)
          setError('error.noGps')
          return
        }
      }
      // Anomalous sessions can be closed from anywhere
      if (!anomaly && zone === 'OUT OF ZONE') {
        removeProcessing(project.id)
        setError('error.outOfZone')
        return
      }
      if (anomaly) zone = 'MANUAL'
      const { error: dbErr } = await supabase
        .from('timesheets')
        .update({
          check_out: new Date().toISOString(),
          latitude_out: lat, longitude_out: lng,
          location_status_out: zone,
          is_anomaly: anomaly,
        })
        .eq('id', session.id)
      if (dbErr) throw dbErr
      await fetchTimesheets()
      setToast({
        message: anomaly
          ? t('toast.anomalyClosed').replace('{project}', project.name)
          : t('toast.checkout').replace('{project}', project.name),
        type: anomaly ? 'error' : 'success',
      })
    } catch (err) {
      setError(err.message || t('error.checkoutFailed'))
    } finally {
      removeProcessing(project.id)
    }
  }

  const totalHoursToday = completedToday.reduce((acc, entry) => {
    if (entry.check_in && entry.check_out) return acc + (new Date(entry.check_out) - new Date(entry.check_in))
    return acc
  }, 0)

  const dateLocale = lang === 'he' ? 'he-IL' : lang === 'ru' ? 'ru-RU' : 'en-GB'
  const dateStr = new Date().toLocaleDateString(dateLocale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })

  return (
    <div dir={dir} style={{ minHeight: '100svh', background: C.bg, fontFamily: "'Heebo', sans-serif", color: C.textPrimary }}>

      {toast && <Toast message={toast.message} type={toast.type} onDone={() => setToast(null)} />}

      {confirmData && (
        <ConfirmClockOut
          project={confirmData.project}
          anomaly={confirmData.anomaly}
          onConfirm={() => handleClockOut(confirmData.session, confirmData.project)}
          onCancel={() => setConfirmData(null)}
        />
      )}

      {codeSwitchData && (
        <SwitchCodeModal
          currentCode={codeSwitchData.session.project_codes?.code || null}
          newCode={codeSwitchData.newCode.code}
          onConfirm={handleCodeSwitchConfirm}
          onCancel={() => setCodeSwitchData(null)}
        />
      )}

      {switchData && (
        <SwitchProjectModal
          currentProjectName={projects.find(p => p.id === switchData.session.project_id)?.name || '—'}
          newProjectName={switchData.project.name}
          onConfirm={handleSwitchConfirm}
          onCancel={() => setSwitchData(null)}
        />
      )}

      {codePickerProject && (
        <CodePickerModal
          project={codePickerProject}
          onConfirm={(code) => {
            setCodePickerProject(null)
            handleClockIn(codePickerProject, code, null)
          }}
          onCancel={() => setCodePickerProject(null)}
        />
      )}

      {showChart && (
        <MyChartModal workerId={profile.id} onClose={() => setShowChart(false)} />
      )}

      {showHolidays && <HolidaysListModal onClose={() => setShowHolidays(false)} />}

      {/* ── Header ── */}
      <div style={{
        position: 'sticky', top: 0, zIndex: 10,
        background: C.bg, borderBottom: `1px solid ${C.border}`,
        padding: '0 16px',
      }}>
        <div style={{
          maxWidth: 640, margin: '0 auto',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          height: 52,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <img src="/logo.jfif" alt="ELTA" style={{ width: 30, height: 30, borderRadius: 7, objectFit: 'cover' }} />
            <span style={{
              fontFamily: "'Barlow Condensed', sans-serif",
              fontSize: 16, fontWeight: 700, color: C.textPrimary,
              display: 'none',
            }} className="sm-show">
              ELTA Projects Tracker
            </span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
            <GPSBadge gps={gps} />
            <LanguageSelector />
            <button
              onClick={logout}
              title={t('layout.logout')}
              style={{
                background: 'none', border: 'none', cursor: 'pointer',
                color: C.textDim, padding: 4, display: 'flex', alignItems: 'center',
              }}
              onMouseEnter={e => e.currentTarget.style.color = C.textPrimary}
              onMouseLeave={e => e.currentTarget.style.color = C.textDim}
            >
              <svg width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
                <path d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
              </svg>
            </button>
          </div>
        </div>
      </div>

      {/* ── Content ── */}
      <div style={{ maxWidth: 640, margin: '0 auto', padding: '20px 16px 48px' }}>

        {/* Greeting */}
        <div style={{ marginBottom: 20, display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
          <div>
            <p style={{ fontSize: 13, color: C.textDim }}>{dateStr}</p>
            <h1 style={{ fontSize: 22, fontWeight: 700, color: C.textPrimary, marginTop: 2 }}>
              {t('worker.greeting')} {profile?.firstname}
            </h1>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              onClick={() => setShowHolidays(true)}
              style={{
                display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontFamily: 'inherit',
                background: 'none', border: `1px solid ${C.border}`, color: C.textMuted,
                borderRadius: 999, padding: '7px 13px', minHeight: 36, fontSize: 12.5, fontWeight: 600,
                transition: 'border-color 0.15s, color 0.15s',
              }}
            >
              <svg width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"><path d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" /></svg>
              {t('holidays.title')}
            </button>
            <button
              onClick={() => setShowChart(true)}
              style={{
                display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', fontFamily: 'inherit',
                background: 'oklch(0.93 0.04 250)', border: '1px solid oklch(0.78 0.10 250)', color: C.accent,
                borderRadius: 999, padding: '7px 13px', minHeight: 36, fontSize: 12.5, fontWeight: 600,
                transition: 'background 0.15s',
              }}
            >
              <svg width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"><path d="M3 3v18h18M7 14l4-4 3 3 5-6" /></svg>
              {t('chart.viewPresenceChart')}
            </button>
          </div>
        </div>

        {/* GPS Banner */}
        <div style={{ marginBottom: 20 }}>
          <GPSBanner gps={gps} />
        </div>

        {/* Error banner */}
        {error && (
          <div style={{
            display: 'flex', alignItems: 'flex-start', gap: 10,
            background: C.redBg, border: `1px solid ${C.redBorder}`,
            borderRadius: 10, padding: '12px 14px', marginBottom: 20,
          }}>
            <svg width="16" height="16" fill="none" stroke={C.redText} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24" style={{ flexShrink: 0, marginTop: 1 }}>
              <path d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
            <p style={{ flex: 1, fontSize: 13.5, color: C.redText, lineHeight: 1.5 }}>
              {typeof error === 'object'
                ? t(error.key).replace('{date}', error.date)
                : (t(error) !== error ? t(error) : error)}
            </p>
            <button onClick={() => setError('')} style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.redText, padding: 0, display: 'flex' }}>
              <svg width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
                <path d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        )}

        {/* Projects */}
        <div style={{ marginBottom: 28 }}>
          <p style={{ fontSize: 11, fontWeight: 600, color: C.textDim, textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 10 }}>
            {t('worker.myProjects')}
          </p>
          {projects.length === 0 ? (
            <div style={{
              background: C.surface, border: `1px solid ${C.border}`,
              borderRadius: 10, padding: '24px 16px',
              textAlign: 'center', fontSize: 14, color: C.textDim,
            }}>
              {t('worker.noProjects')}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {projects.map(project => {
                const session = activeSessions.find(s => s.project_id === project.id) || null
                return (
                  <ProjectCard
                    key={project.id}
                    project={project}
                    session={session}
                    now={now}
                    onClockIn={handleClockInRequest}
                    onRequestCodeSwitch={(sess, proj, pc) => setCodeSwitchData({ session: sess, project: proj, newCode: pc })}
                    processing={processing}
                  />
                )
              })}
            </div>
          )}
        </div>

        {activeSessions.length > 0 && (() => {
          const activeSession = activeSessions[0]
          const activeProject = projects.find(p => p.id === activeSession.project_id)
          const anomaly = isAnomalous(activeSession)
          const isProcessing = processing.has(activeSession.project_id)
          return (
            <button
              onClick={() => handleRequestClockOut(activeSession, activeProject)}
              disabled={isProcessing}
              style={{
                width: '100%', padding: '13px 14px', borderRadius: 8, border: 'none',
                background: C.danger, color: 'oklch(0.97 0.01 15)', fontSize: 15, fontWeight: 700,
                cursor: isProcessing ? 'not-allowed' : 'pointer',
                opacity: isProcessing ? 0.6 : 1,
                fontFamily: 'inherit', marginBottom: 28,
              }}
            >
              {isProcessing ? t('card.closing') : (anomaly ? t('card.closeAnomaly') : t('worker.clockOutBtn'))}
            </button>
          )
        })()}

        {/* Today's summary */}
        <div>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
            <p style={{ fontSize: 11, fontWeight: 600, color: C.textDim, textTransform: 'uppercase', letterSpacing: '0.07em' }}>
              {t('worker.todaySummary')}
            </p>
            {totalHoursToday > 0 && (
              <span style={{ fontSize: 12, color: C.accent, fontWeight: 600 }}>
                {t('worker.total')} {formatElapsed(totalHoursToday)}
              </span>
            )}
          </div>

          {completedToday.length === 0 ? (
            <div style={{
              background: C.surface, border: `1px solid ${C.border}`,
              borderRadius: 10, padding: '24px 16px',
              textAlign: 'center', fontSize: 14, color: C.textDim,
            }}>
              {t('worker.noActivities')}
            </div>
          ) : (
            <div style={{
              background: C.surface, border: `1px solid ${C.border}`,
              borderRadius: 10, overflow: 'hidden',
            }}>
              {completedToday.map((entry, i) => {
                const proj = projects.find(p => p.id === entry.project_id)
                return (
                  <div key={entry.id} style={{
                    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                    padding: '11px 14px',
                    borderTop: i > 0 ? `1px solid ${C.border}` : 'none',
                  }}>
                    <div>
                      <p style={{ fontSize: 14, fontWeight: 500, color: C.textPrimary }}>
                        {proj?.name || t('worker.unknownProject')}
                      </p>
                      {entry.project_codes?.code && (
                        <p style={{
                          fontSize: 11, color: C.accent, marginTop: 1,
                          fontFamily: 'ui-monospace, SFMono-Regular, monospace', fontWeight: 600,
                        }}>
                          {entry.project_codes.code}{entry.project_codes.label ? ` · ${entry.project_codes.label}` : ''}
                        </p>
                      )}
                      {entry.project_phases?.name && (
                        <span style={{ display: 'inline-block', marginTop: 2, fontSize: 11, color: 'oklch(0.28 0.14 280)', background: 'oklch(0.94 0.03 280)', border: '1px solid oklch(0.78 0.12 280)', padding: '1px 6px', borderRadius: 20 }}>
                          {entry.project_phases.name}
                        </span>
                      )}
                      <p style={{ fontSize: 12, color: C.textDim, marginTop: 2 }}>
                        {formatTime(entry.check_in)} ← {formatTime(entry.check_out)}
                      </p>
                    </div>
                    <div style={{ textAlign: 'left' }}>
                      <p style={{
                        fontFamily: 'ui-monospace, SFMono-Regular, monospace',
                        fontSize: 13, color: C.accent, fontWeight: 600,
                      }}>
                        {formatDuration(entry.check_in, entry.check_out)}
                      </p>
                      <p style={{ fontSize: 11, color: entry.location_status_in === 'IN ZONE' ? C.greenText : C.redText, marginTop: 2 }}>
                        {entry.location_status_in === 'IN ZONE' ? t('zone.inZone') : entry.location_status_in === 'MANUAL' ? t('zone.manual') : t('zone.outOfZone')}
                      </p>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>

      <style>{`
        @media (min-width: 640px) { .sm-show { display: block !important; } }
        @keyframes pulse { 0%,100%{opacity:1} 50%{opacity:0.4} }
      `}</style>
    </div>
  )
}
