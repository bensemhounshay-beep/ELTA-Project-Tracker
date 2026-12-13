import { useState } from 'react'
import { useLanguage } from '../context/LanguageContext'

const C = {
  surface: 'oklch(0.99 0.002 240)',
  border: 'oklch(0.91 0.008 240)',
  textPrimary: 'oklch(0.2 0.03 250)',
  textMuted: 'oklch(0.5 0.02 250)',
  textDim: 'oklch(0.65 0.015 240)',
  accent: 'oklch(0.45 0.18 250)',
  accentBg: 'oklch(0.96 0.015 240)',
  accentBorder: 'oklch(0.80 0.06 240)',
  surfaceHov: 'oklch(0.95 0.008 240)',
  bg: 'oklch(0.97 0.004 240)',
}

function localToday() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`
}

const inputStyle = {
  padding: '9px 12px', color: C.textPrimary, fontSize: 14,
  fontFamily: 'inherit', width: '100%', boxSizing: 'border-box',
  border: `1px solid ${C.border}`, borderRadius: 8, background: C.bg, outline: 'none',
}

export default function DatePicker({ value, onChange }) {
  const { t, lang, dir } = useLanguage()
  const [open, setOpen] = useState(false)
  const [viewDate, setViewDate] = useState(() => {
    if (value) { const d = new Date(value + 'T00:00'); return new Date(d.getFullYear(), d.getMonth(), 1) }
    return new Date(new Date().getFullYear(), new Date().getMonth(), 1)
  })
  const year = viewDate.getFullYear()
  const month = viewDate.getMonth()
  const firstDay = new Date(year, month, 1).getDay()
  const daysInMonth = new Date(year, month + 1, 0).getDate()
  const cells = []
  for (let i = 0; i < firstDay; i++) cells.push(null)
  for (let d = 1; d <= daysInMonth; d++) cells.push(d)
  while (cells.length % 7 !== 0) cells.push(null)
  const todayStr = localToday()
  const dayHeaders = t('cal.days')
  function getDateStr(d) { return `${year}-${String(month+1).padStart(2,'0')}-${String(d).padStart(2,'0')}` }
  const monthLabel = new Date(year, month).toLocaleString(
    lang === 'he' ? 'he-IL' : lang === 'ru' ? 'ru-RU' : 'en-GB',
    { month: 'long', year: 'numeric' }
  )
  function displayValue() {
    if (!value) return t('cal.selectDate')
    const [y, m, d] = value.split('-')
    return `${d}/${m}/${y}`
  }

  return (
    <div style={{ position: 'relative' }}>
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        style={{ ...inputStyle, display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer', width: 'auto', minWidth: 130 }}
      >
        <span style={{ color: value ? C.textPrimary : C.textDim }}>{displayValue()}</span>
        <svg width="15" height="15" fill="none" stroke={C.textDim} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24" style={{ marginInlineStart: 8, flexShrink: 0 }}>
          <path d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
        </svg>
      </button>
      {open && (
        <>
          <div style={{ position: 'fixed', inset: 0, zIndex: 40 }} onClick={() => setOpen(false)} />
          <div style={{
            position: 'absolute', top: 'calc(100% + 4px)', insetInlineStart: 0,
            background: C.surface, border: `1px solid ${C.border}`,
            borderRadius: 10, boxShadow: '0 12px 40px rgba(0,0,0,0.15)',
            zIndex: 50, padding: 12, width: 256,
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
              <button type="button" onClick={() => setViewDate(new Date(year, month-1, 1))}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.textMuted, padding: 4, display: 'flex' }}
                onMouseEnter={e => e.currentTarget.style.color = C.textPrimary}
                onMouseLeave={e => e.currentTarget.style.color = C.textMuted}>
                <svg width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24" style={{ transform: dir === 'rtl' ? 'scaleX(-1)' : 'none' }}><path d="M15 19l-7-7 7-7" /></svg>
              </button>
              <span style={{ fontSize: 13, fontWeight: 600, color: C.textPrimary }}>{monthLabel}</span>
              <button type="button" onClick={() => setViewDate(new Date(year, month+1, 1))}
                style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.textMuted, padding: 4, display: 'flex' }}
                onMouseEnter={e => e.currentTarget.style.color = C.textPrimary}
                onMouseLeave={e => e.currentTarget.style.color = C.textMuted}>
                <svg width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24" style={{ transform: dir === 'rtl' ? 'scaleX(-1)' : 'none' }}><path d="M9 5l7 7-7 7" /></svg>
              </button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 2, marginBottom: 4 }}>
              {dayHeaders.map((d, i) => (
                <div key={i} style={{ textAlign: 'center', fontSize: 11, color: C.textDim, padding: '2px 0' }}>{d}</div>
              ))}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 2 }}>
              {cells.map((day, i) => {
                if (!day) return <div key={i} style={{ height: 30 }} />
                const dateStr = getDateStr(day)
                const isSelected = dateStr === value
                const isToday = dateStr === todayStr
                return (
                  <button
                    key={i} type="button"
                    onClick={() => { onChange(dateStr); setOpen(false) }}
                    style={{
                      height: 30, width: '100%', borderRadius: 6,
                      fontSize: 12, fontWeight: isSelected || isToday ? 600 : 400,
                      fontFamily: 'inherit', cursor: 'pointer',
                      border: isToday && !isSelected ? `1px solid ${C.accentBorder}` : 'none',
                      background: isSelected ? C.accent : isToday ? C.accentBg : 'none',
                      color: isSelected ? 'oklch(0.98 0.005 240)' : isToday ? C.accent : C.textMuted,
                      transition: 'background 0.1s',
                    }}
                    onMouseEnter={e => { if (!isSelected) e.currentTarget.style.background = C.surfaceHov }}
                    onMouseLeave={e => { if (!isSelected) e.currentTarget.style.background = isToday ? C.accentBg : 'none' }}
                  >
                    {day}
                  </button>
                )
              })}
            </div>
          </div>
        </>
      )}
    </div>
  )
}
