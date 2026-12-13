import { useState, useEffect } from 'react'
import { useAuth } from '../context/AuthContext'
import { useLanguage } from '../context/LanguageContext'
import { useIsMobile } from '../lib/hooks'
import LanguageSelector from './LanguageSelector'

const C = {
  bg:          'oklch(0.99 0.002 240)',
  surface:     'oklch(0.96 0.006 240)',
  border:      'oklch(0.88 0.015 240)',
  accent:      'oklch(0.32 0.12 250)',
  textPrimary: 'oklch(0.22 0.07 255)',
  textMuted:   'oklch(0.45 0.05 250)',
  textDim:     'oklch(0.62 0.03 245)',
}

function TabBtn({ tab, active, onClick }) {
  const [hov, setHov] = useState(false)
  return (
    <button
      onClick={onClick}
      onMouseEnter={() => setHov(true)}
      onMouseLeave={() => setHov(false)}
      style={{
        display: 'flex', alignItems: 'center', gap: 7,
        padding: '0 16px', height: 44,
        fontSize: 13, fontWeight: active ? 600 : 500,
        fontFamily: 'inherit', background: 'none', cursor: 'pointer', whiteSpace: 'nowrap',
        color: active ? C.accent : hov ? C.textPrimary : C.textMuted,
        borderBottom: `2px solid ${active ? C.accent : 'transparent'}`,
        borderTop: 'none', borderLeft: 'none', borderRight: 'none',
        transition: 'color 0.15s',
      }}
    >
      <svg width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
        <path d={tab.icon} />
      </svg>
      {tab.label}
    </button>
  )
}

export default function AppLayout({ role, tabs, activeTab, onTabChange, children }) {
  const { profile, logout } = useAuth()
  const { t, dir } = useLanguage()
  const isMobile = useIsMobile()
  useEffect(() => { window.scrollTo(0, 0) }, [activeTab])

  return (
    <div dir={dir} style={{
      minHeight: '100svh', background: C.bg,
      display: 'flex', flexDirection: 'column',
      fontFamily: "'Heebo', sans-serif", color: C.textPrimary,
    }}>

      {/* Header */}
      <header style={{
        background: C.surface, borderBottom: `1px solid ${C.border}`,
        padding: `0 ${isMobile ? 12 : 20}px`,
        display: 'flex', alignItems: 'center',
        justifyContent: 'space-between', position: 'sticky', top: 0, zIndex: 20,
        height: isMobile ? 48 : 52, flexShrink: 0,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <img src="/logo.jfif" alt="ELTA" style={{ width: 28, height: 28, borderRadius: 7, objectFit: 'cover' }} />
          {!isMobile && (
            <span style={{ fontFamily: "'Barlow Condensed', sans-serif", fontSize: 16, fontWeight: 700, color: C.textPrimary }}>
              ELTA Projects Tracker
            </span>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: isMobile ? 8 : 12 }}>
          <LanguageSelector />
          {!isMobile && (
            <span style={{ fontSize: 13, color: C.textMuted }}>
              {profile?.firstname} {profile?.name}
            </span>
          )}
          <button
            onClick={logout}
            title={t('layout.logout')}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.textDim, display: 'flex', alignItems: 'center', padding: 4 }}
            onMouseEnter={e => e.currentTarget.style.color = C.textPrimary}
            onMouseLeave={e => e.currentTarget.style.color = C.textDim}
          >
            <svg width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
              <path d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
            </svg>
          </button>
        </div>
      </header>

      {/* Tab bar — desktop top */}
      {!isMobile && (
        <div style={{ background: C.surface, borderBottom: `1px solid ${C.border}`, overflowX: 'auto', flexShrink: 0 }}>
          <div style={{ display: 'flex', minWidth: 'max-content' }}>
            {tabs.map(tab => (
              <TabBtn key={tab.id} tab={tab} active={activeTab === tab.id} onClick={() => onTabChange(tab.id)} />
            ))}
          </div>
        </div>
      )}

      {/* Content */}
      <main style={{ flex: 1, overflowX: 'hidden' }}>
        <div style={{
          padding: isMobile ? '16px 12px 84px' : '28px 20px 64px',
          maxWidth: isMobile ? '100%' : 1280,
          margin: '0 auto',
        }}>
          {children}
        </div>
      </main>

      {/* Bottom nav — mobile */}
      {isMobile && (
        <nav style={{
          position: 'fixed', bottom: 0, left: 0, right: 0, zIndex: 30,
          background: C.surface, borderTop: `1px solid ${C.border}`,
          display: 'flex',
          paddingBottom: 'env(safe-area-inset-bottom)',
        }}>
          {tabs.map(tab => {
            const active = activeTab === tab.id
            return (
              <button
                key={tab.id}
                onClick={() => onTabChange(tab.id)}
                style={{
                  flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
                  gap: 3, background: 'none', border: 'none', cursor: 'pointer', padding: '8px 2px 10px',
                  color: active ? C.accent : C.textDim,
                  fontFamily: 'inherit', minWidth: 0,
                }}
              >
                <svg width="21" height="21" fill="none" stroke="currentColor" strokeWidth={active ? 2.2 : 1.8} strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
                  <path d={tab.icon} />
                </svg>
                <span style={{ fontSize: 10, fontWeight: active ? 600 : 400, lineHeight: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '100%', paddingInline: 2 }}>
                  {tab.label}
                </span>
              </button>
            )
          })}
        </nav>
      )}

      <style>{`
        input:focus, select:focus { border-color: oklch(0.32 0.12 250) !important; outline: none !important; }
        .tr-hover:hover td { background: oklch(0.93 0.008 240); }
        @keyframes pulse { 0%,100%{opacity:1} 50%{opacity:0.4} }
        @keyframes spin { to { transform: rotate(360deg); } }
        ::-webkit-scrollbar { width: 6px; height: 6px; }
        ::-webkit-scrollbar-track { background: transparent; }
        ::-webkit-scrollbar-thumb { background: oklch(0.80 0.04 240); border-radius: 3px; }
      `}</style>
    </div>
  )
}
