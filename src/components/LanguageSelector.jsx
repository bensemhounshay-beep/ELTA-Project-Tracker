import { useState, useRef, useEffect } from 'react'
import { useLanguage } from '../context/LanguageContext'

const LANGS = [
  { code: 'he', label: 'עברית',  short: 'עב' },
  { code: 'en', label: 'English', short: 'EN' },
  { code: 'ru', label: 'Русский', short: 'RU' },
]

const C = {
  surface:     'oklch(0.99 0.002 240)',
  surfaceHov:  'oklch(0.93 0.008 240)',
  border:      'oklch(0.88 0.015 240)',
  accent:      'oklch(0.32 0.12 250)',
  accentBg:    'oklch(0.93 0.04 250)',
  textPrimary: 'oklch(0.22 0.07 255)',
  textMuted:   'oklch(0.45 0.05 250)',
  textDim:     'oklch(0.62 0.03 245)',
}

export default function LanguageSelector() {
  const { lang, changeLanguage } = useLanguage()
  const [open, setOpen] = useState(false)
  const ref = useRef(null)

  useEffect(() => {
    function handle(e) {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false)
    }
    document.addEventListener('mousedown', handle)
    return () => document.removeEventListener('mousedown', handle)
  }, [])

  const current = LANGS.find(l => l.code === lang) || LANGS[0]

  return (
    <div ref={ref} style={{ position: 'relative' }}>
      <button
        onClick={() => setOpen(o => !o)}
        style={{
          display: 'flex', alignItems: 'center', gap: 5,
          background: open ? C.accentBg : 'transparent',
          border: `1px solid ${open ? C.accent : C.border}`,
          borderRadius: 7, padding: '4px 9px',
          cursor: 'pointer', fontFamily: 'inherit',
          transition: 'all 0.15s',
        }}
        onMouseEnter={e => { if (!open) e.currentTarget.style.borderColor = C.accent }}
        onMouseLeave={e => { if (!open) e.currentTarget.style.borderColor = C.border }}
      >
        {/* Globe icon */}
        <svg width="13" height="13" fill="none" stroke={open ? C.accent : C.textMuted}
          strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"
          style={{ flexShrink: 0, transition: 'stroke 0.15s' }}>
          <circle cx="12" cy="12" r="10" />
          <path d="M2 12h20M12 2a15.3 15.3 0 010 20M12 2a15.3 15.3 0 000 20" />
        </svg>
        <span style={{
          fontSize: 11, fontWeight: 600, letterSpacing: '0.03em',
          color: open ? C.accent : C.textMuted,
          transition: 'color 0.15s', lineHeight: 1,
        }}>
          {current.label}
        </span>
        {/* Chevron */}
        <svg width="10" height="10" fill="none" stroke={open ? C.accent : C.textDim}
          strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"
          style={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s, stroke 0.15s', flexShrink: 0 }}>
          <path d="M19 9l-7 7-7-7" />
        </svg>
      </button>

      {open && (
        <div style={{
          position: 'absolute', top: 'calc(100% + 6px)', right: 0,
          background: C.surface, border: `1px solid ${C.border}`,
          borderRadius: 10, boxShadow: '0 4px 16px rgba(0,0,0,0.10)',
          zIndex: 100, minWidth: 130, overflow: 'hidden',
          animation: 'fadeInDown 0.12s ease',
        }}>
          {LANGS.map(l => {
            const active = l.code === lang
            return (
              <button
                key={l.code}
                onClick={() => { changeLanguage(l.code); setOpen(false) }}
                style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'space-between',
                  width: '100%', padding: '9px 13px',
                  background: active ? C.accentBg : 'transparent',
                  border: 'none', cursor: 'pointer', fontFamily: 'inherit',
                  transition: 'background 0.1s',
                }}
                onMouseEnter={e => { if (!active) e.currentTarget.style.background = C.surfaceHov }}
                onMouseLeave={e => { if (!active) e.currentTarget.style.background = 'transparent' }}
              >
                <span style={{
                  fontSize: 13, fontWeight: active ? 600 : 400,
                  color: active ? C.accent : C.textMuted,
                }}>
                  {l.label}
                </span>
                {active && (
                  <span style={{
                    width: 6, height: 6, borderRadius: '50%',
                    background: C.accent, flexShrink: 0,
                  }} />
                )}
              </button>
            )
          })}
        </div>
      )}

      <style>{`
        @keyframes fadeInDown {
          from { opacity: 0; transform: translateY(-4px); }
          to   { opacity: 1; transform: translateY(0); }
        }
      `}</style>
    </div>
  )
}
