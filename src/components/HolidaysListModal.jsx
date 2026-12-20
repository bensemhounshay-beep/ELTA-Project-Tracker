import { useState, useEffect } from 'react'
import { useLanguage } from '../context/LanguageContext'
import { fetchHolidayRows } from '../lib/holidays'

// Read-only holidays list — visible to every role. Only admins can add/edit
// (see AdminPage's Holidays tab); this just surfaces what's already confirmed.
const C = {
  bg:          'oklch(0.99 0.002 240)',
  surface:     'oklch(0.96 0.006 240)',
  border:      'oklch(0.88 0.015 240)',
  textPrimary: 'oklch(0.22 0.07 255)',
  textMuted:   'oklch(0.45 0.05 250)',
  textDim:     'oklch(0.62 0.03 245)',
}

export default function HolidaysListModal({ onClose }) {
  const { t, dir, lang } = useLanguage()
  const [year, setYear] = useState(new Date().getFullYear())
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const locale = { he: 'he-IL', en: 'en-US', ru: 'ru-RU' }[lang] || 'en-US'

  useEffect(() => {
    setLoading(true)
    fetchHolidayRows(year).then(r => { setRows(r); setLoading(false) })
  }, [year])

  const years = []
  const ny = new Date().getFullYear()
  for (let y = ny - 1; y <= ny + 2; y++) years.push(y)

  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', backdropFilter: 'blur(5px)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 50, padding: 16 }}>
      <div dir={dir} style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 18, width: '100%', maxWidth: 420, maxHeight: '80vh', display: 'flex', flexDirection: 'column', boxShadow: '0 16px 48px rgba(0,0,0,0.18), 0 2px 8px rgba(0,0,0,0.08)', animation: 'stModalIn 0.25s cubic-bezier(0.22,1,0.36,1) both' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 20px', borderBottom: `1px solid ${C.border}`, flexShrink: 0 }}>
          <p style={{ fontSize: 15, fontWeight: 700, color: C.textPrimary }}>{t('holidays.title')}</p>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.textDim, display: 'flex', padding: 4 }}
            onMouseEnter={e => e.currentTarget.style.color = C.textPrimary}
            onMouseLeave={e => e.currentTarget.style.color = C.textDim}>
            <svg width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"><path d="M6 18L18 6M6 6l12 12" /></svg>
          </button>
        </div>
        <div style={{ padding: '12px 20px', borderBottom: `1px solid ${C.border}`, flexShrink: 0 }}>
          <select value={year} onChange={e => setYear(Number(e.target.value))} style={{ padding: '6px 10px', borderRadius: 7, border: `1px solid ${C.border}`, background: C.bg, color: C.textPrimary, fontFamily: 'inherit', fontSize: 13, outline: 'none' }}>
            {years.map(y => <option key={y} value={y}>{y}</option>)}
          </select>
        </div>
        <div style={{ overflowY: 'auto', flex: 1, padding: '8px 0' }}>
          {loading ? (
            <p style={{ padding: '24px 20px', textAlign: 'center', color: C.textDim, fontSize: 13 }}>…</p>
          ) : rows.length === 0 ? (
            <p style={{ padding: '24px 20px', textAlign: 'center', color: C.textDim, fontSize: 13 }}>{t('holidays.noHolidays')}</p>
          ) : (
            rows.map(h => (
              <div key={h.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '9px 20px' }}>
                <span style={{ fontSize: 13.5, color: C.textPrimary, fontWeight: 500 }}>{h.label}</span>
                <span style={{ fontSize: 12.5, color: C.textMuted, fontFamily: 'ui-monospace, monospace' }}>
                  {new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short' }).format(new Date(h.date + 'T00:00'))}
                </span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  )
}
