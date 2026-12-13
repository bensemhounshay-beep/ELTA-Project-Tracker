import { useState, useEffect } from 'react'
import { useAuth } from '../context/AuthContext'

export default function AppLayout({ role, tabs, activeTab, onTabChange, children }) {
  const { profile, logout } = useAuth()

  useEffect(() => { window.scrollTo(0, 0) }, [activeTab])
  const roleLabel = role === 'admin' ? 'מנהל' : 'מנהל'
  const initials = `${profile?.firstname?.[0] || ''}${profile?.name?.[0] || ''}`

  return (
    <div className="min-h-screen bg-gray-900 flex flex-col">

      {/* ── Top header (always visible) ── */}
      <header className="bg-gray-800 border-b border-gray-700 px-4 py-3 flex items-center justify-between sticky top-0 z-20 w-full">
        <div className="flex items-center gap-2.5 min-w-0">
          <img src="/logo.jfif" alt="ELTA" className="w-8 h-8 rounded-lg object-cover shrink-0" />
          <div className="min-w-0">
            <span className="font-bold text-white text-sm">ELTA Projects Tracker</span>
            <span className="text-blue-400 text-xs ml-2">{roleLabel}</span>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-sm text-gray-400 hidden sm:block truncate max-w-[160px]">
            {profile?.firstname} {profile?.name}
          </span>
          <button onClick={logout}
            className="flex items-center gap-1.5 text-gray-400 hover:text-white text-xs border border-gray-700 hover:border-gray-500 rounded-lg px-2.5 py-1.5 transition-colors">
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
            </svg>
            <span className="hidden sm:inline">יציאה</span>
          </button>
        </div>
      </header>

      {/* ── Horizontal tab bar ── */}
      <div className="bg-gray-800 border-b border-gray-700 w-full overflow-x-auto">
        <div className="flex min-w-max">
          {tabs.map(t => (
            <button key={t.id} onClick={() => onTabChange(t.id)}
              className={`flex items-center gap-2 px-4 py-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
                activeTab === t.id
                  ? 'border-blue-500 text-blue-400'
                  : 'border-transparent text-gray-400 hover:text-white hover:border-gray-600'
              }`}>
              <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={t.icon} />
              </svg>
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* ── Page content ── */}
      <main className="flex-1 w-full overflow-x-hidden">
        <div className="p-4 md:p-6 lg:p-8 max-w-7xl mx-auto w-full">
          {children}
        </div>
      </main>
    </div>
  )
}
