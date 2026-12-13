import { useState, useEffect, useCallback, useRef } from 'react'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import * as XLSX from 'xlsx'
import AppLayout from '../components/AppLayout'

// ── Helpers ────────────────────────────────────────────────────────────────

function today() { return new Date().toISOString().slice(0, 10) }
function localToday() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`
}

function WorkerSelector({ workers, selectedIds, onChange }) {
  const [open, setOpen] = useState(false)
  const allSelected = selectedIds === null

  function toggleAll() {
    onChange(allSelected ? new Set() : null)
  }
  function toggle(id) {
    const base = selectedIds ?? new Set(workers.map(w => w.id))
    const next = new Set(base)
    if (next.has(id)) next.delete(id); else next.add(id)
    onChange(next.size === workers.length ? null : next)
  }

  const selectedCount = allSelected ? workers.length : (selectedIds?.size ?? 0)
  const label = allSelected ? 'כל העובדים' : selectedCount === 0 ? 'אף עובד' : `${selectedCount} נבחרו`

  return (
    <div className="relative">
      <button onClick={() => setOpen(o => !o)}
        className="flex items-center gap-1.5 text-xs bg-gray-700 hover:bg-gray-600 text-gray-300 px-3 py-1.5 rounded-lg transition-colors">
        <span>{label}</span>
        <svg className={`w-3 h-3 transition-transform ${open ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
        </svg>
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
          <div className="absolute top-full mt-1 bg-gray-800 border border-gray-600 rounded-xl shadow-2xl z-20 min-w-[180px] py-1 left-0">
            <label className="flex items-center gap-2 px-3 py-2 hover:bg-gray-700 cursor-pointer">
              <input type="checkbox" checked={allSelected} onChange={toggleAll} className="accent-blue-500" />
              <span className="text-sm text-white font-medium">כל העובדים</span>
            </label>
            <div className="border-t border-gray-700 my-1" />
            {workers.map(w => {
              const checked = allSelected || (selectedIds?.has(w.id) ?? false)
              return (
                <label key={w.id} className="flex items-center gap-2 px-3 py-2 hover:bg-gray-700 cursor-pointer">
                  <input type="checkbox" checked={checked} onChange={() => toggle(w.id)} className="accent-blue-500" />
                  <span className="text-sm text-gray-300">{w.firstname} {w.name}</span>
                </label>
              )
            })}
          </div>
        </>
      )}
    </div>
  )
}

function WeekChart({ data }) {
  const max = Math.max(...data.map(d => d.hours), 1)
  const dayNames = ['א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ש']
  return (
    <div>
      <div className="flex items-end gap-2 h-32">
        {data.map(d => {
          const heightPct = max > 0 ? (d.hours / max) * 100 : 0
          const dayLabel = dayNames[new Date(d.date).getDay()]
          return (
            <div key={d.date} className="flex-1 flex flex-col items-center gap-1">
              <span className="text-xs text-gray-500 font-mono">{d.hours > 0 ? `${d.hours}h` : ''}</span>
              <div className="w-full flex items-end" style={{ height: '80px' }}>
                <div
                  className={`w-full rounded-t-lg transition-all ${d.hours > 0 ? 'bg-green-500' : 'bg-gray-700'}`}
                  style={{ height: `${Math.max(heightPct, d.hours > 0 ? 8 : 4)}%` }}
                />
              </div>
              <span className="text-xs text-gray-500">{dayLabel}</span>
            </div>
          )
        })}
      </div>
    </div>
  )
}

function firstOfMonth(y, m) { return `${y}-${String(m).padStart(2, '0')}-01` }
function lastOfMonth(y, m) {
  return new Date(y, m, 0).toISOString().slice(0, 10)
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
  if (row.check_in && !row.check_out) return 'MISSING CHECK-OUT'
  if (!row.check_in && row.check_out) return 'MISSING CHECK-IN'
  if (row.check_in && row.check_out) {
    const h = (new Date(row.check_out) - new Date(row.check_in)) / 3600000
    if (h > 13) return 'OVERTIME'
  }
  return 'OK'
}

// ── Small components ───────────────────────────────────────────────────────

function ZoneBadge({ status }) {
  if (!status) return <span className="text-gray-600 text-xs">—</span>
  const ok = status === 'IN ZONE'
  return (
    <span className={`text-xs font-medium px-2 py-0.5 rounded-full ${ok ? 'bg-green-900/40 text-green-400' : 'bg-red-900/40 text-red-400'}`}>
      {status}
    </span>
  )
}
function AnomalyBadge({ anomaly }) {
  if (anomaly === 'OK') return <span className="text-green-400 text-xs font-medium">OK</span>
  return <span className="text-red-400 text-xs font-medium">{anomaly}</span>
}
function Spinner() {
  return <div className="w-5 h-5 border-2 border-blue-500 border-t-transparent rounded-full animate-spin mx-auto" />
}
function Modal({ title, onClose, children, wide }) {
  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <div className={`bg-gray-800 rounded-2xl border border-gray-700 shadow-2xl w-full ${wide ? 'max-w-2xl' : 'max-w-md'}`}>
        <div className="flex items-center justify-between p-5 border-b border-gray-700">
          <h3 className="font-semibold text-white">{title}</h3>
          <button onClick={onClose} className="text-gray-500 hover:text-white">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  )
}

// ── DASHBOARD TAB ─────────────────────────────────────────────────────────

function DashboardTab({ workers, projects }) {
  const { profile } = useAuth()
  const [activeSessions,    setActiveSessions]    = useState([])
  const [monthStats,        setMonthStats]        = useState(null)
  const [recentActivity,    setRecentActivity]    = useState([])
  const [rawWeekRows,       setRawWeekRows]       = useState([])
  const [weekData,          setWeekData]          = useState([])
  const [selectedWorkerIds, setSelectedWorkerIds] = useState(null) // null = tous
  const [now, setNow] = useState(Date.now())

  const load = useCallback(async () => {
    const todayStr  = today()
    const curDate   = new Date()
    const monthStart = firstOfMonth(curDate.getFullYear(), curDate.getMonth() + 1)
    const last7 = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(); d.setDate(d.getDate() - (6 - i))
      return d.toISOString().slice(0, 10)
    })
    const workerIds = workers.map(w => w.id)

    const [{ data: active }, { data: monthRows }, { data: recent }, { data: weekRows }] = await Promise.all([
      supabase.from('timesheets')
        .select('id, worker_id, project_id, check_in, location_status_in')
        .is('check_out', null).not('check_in', 'is', null).eq('date', todayStr),
      supabase.from('timesheets')
        .select('id, worker_id, check_in, check_out')
        .gte('date', monthStart).lte('date', todayStr),
      supabase.from('timesheets')
        .select('id, worker_id, project_id, check_in, check_out, date, location_status_in')
        .not('check_out', 'is', null)
        .order('check_out', { ascending: false }).limit(8),
      workerIds.length > 0
        ? supabase.from('timesheets')
            .select('worker_id, date, check_in, check_out')
            .in('worker_id', workerIds)
            .gte('date', last7[0]).lte('date', last7[6])
            .not('check_out', 'is', null)
        : Promise.resolve({ data: [] })
    ])

    setRawWeekRows(weekRows || [])

    setActiveSessions(active || [])
    setRecentActivity(recent || [])

    let totalMs = 0, anomalies = 0
    const hoursPerWorker = {}
    ;(monthRows || []).forEach(t => {
      if (t.check_in && t.check_out) {
        const ms = new Date(t.check_out) - new Date(t.check_in)
        totalMs += ms
        hoursPerWorker[t.worker_id] = (hoursPerWorker[t.worker_id] || 0) + ms
        if (ms / 3600000 > 13) anomalies++
      } else if (t.check_in && !t.check_out) {
        anomalies++
      }
    })
    const topWorkerId  = Object.entries(hoursPerWorker).sort((a, b) => b[1] - a[1])[0]?.[0]
    const topWorker    = workers.find(w => w.id === topWorkerId)

    setMonthStats({
      totalHours:   Math.round(totalMs / 3600000),
      sessions:     (monthRows || []).length,
      anomalies,
      topWorker:    topWorker ? `${topWorker.firstname} ${topWorker.name}` : '—'
    })
  }, [workers])

  useEffect(() => { load() }, [load])

  useEffect(() => {
    const last7 = Array.from({ length: 7 }, (_, i) => {
      const d = new Date(); d.setDate(d.getDate() - (6 - i))
      return d.toISOString().slice(0, 10)
    })
    const filtered = selectedWorkerIds
      ? rawWeekRows.filter(r => selectedWorkerIds.has(r.worker_id))
      : rawWeekRows
    const hoursByDate = {}
    last7.forEach(d => { hoursByDate[d] = 0 })
    filtered.forEach(t => {
      if (t.check_in && t.check_out) {
        hoursByDate[t.date] = (hoursByDate[t.date] || 0) + (new Date(t.check_out) - new Date(t.check_in)) / 3600000
      }
    })
    setWeekData(
      last7
        .map(date => ({ date, hours: Math.round((hoursByDate[date] || 0) * 10) / 10 }))
        .sort((a, b) => new Date(a.date).getDay() - new Date(b.date).getDay())
    )
  }, [rawWeekRows, selectedWorkerIds])

  useEffect(() => {
    const ch = supabase.channel('dashboard-rt')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'timesheets' }, load)
      .subscribe()
    const iv = setInterval(() => setNow(Date.now()), 1000)
    return () => { supabase.removeChannel(ch); clearInterval(iv) }
  }, [load])

  const curDate   = new Date()
  const monthLabel = curDate.toLocaleString('he-IL', { month: 'long', year: 'numeric' })

  return (
    <div className="space-y-6">
      <div>
        <p className="text-lg font-semibold text-orange-400">שלום {profile?.firstname}</p>
        <h2 className="text-xl font-bold text-white">לוח בקרה</h2>
        <p className="text-sm text-gray-500 mt-0.5">{monthLabel}</p>
      </div>

      {/* Stat cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-gray-800 rounded-2xl p-5 border border-gray-700">
          <p className="text-xs font-medium text-gray-500 uppercase tracking-wide">עובדים</p>
          <p className="text-3xl font-bold text-blue-400 mt-1">{workers.length}</p>
        </div>
        <div className="bg-gray-800 rounded-2xl p-5 border border-gray-700">
          <p className="text-xs font-medium text-gray-500 uppercase tracking-wide">פעילים כעת</p>
          <div className="flex items-end gap-2 mt-1">
            <p className="text-3xl font-bold text-green-400">{activeSessions.length}</p>
            {activeSessions.length > 0 && (
              <span className="w-2 h-2 bg-green-400 rounded-full animate-pulse mb-2" />
            )}
          </div>
        </div>
        <div className="bg-gray-800 rounded-2xl p-5 border border-gray-700">
          <p className="text-xs font-medium text-gray-500 uppercase tracking-wide">פרויקטים</p>
          <p className="text-3xl font-bold text-blue-400 mt-1">{projects.length}</p>
        </div>
        <div className="bg-gray-800 rounded-2xl p-5 border border-gray-700">
          <p className="text-xs font-medium text-gray-500 uppercase tracking-wide">שעות החודש</p>
          <p className="text-3xl font-bold text-purple-400 mt-1">{monthStats?.totalHours ?? '—'}<span className="text-lg">h</span></p>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Active workers right now */}
        <div className="bg-gray-800 rounded-2xl border border-gray-700 overflow-hidden">
          <div className="px-5 py-4 border-b border-gray-700 flex items-center justify-between">
            <h3 className="font-semibold text-white text-sm">עובדים באתר</h3>
            <span className="text-xs text-gray-500">{activeSessions.length} / {workers.length}</span>
          </div>
          <div className="divide-y divide-gray-700">
            {workers.length === 0 ? (
              <p className="px-5 py-6 text-sm text-gray-600 text-center">אין עובדים בצוות</p>
            ) : workers.map(w => {
              const sess = activeSessions.filter(s => s.worker_id === w.id)
              const isActive = sess.length > 0
              return (
                <div key={w.id} className={`px-5 py-3 flex items-center justify-between ${!isActive ? 'opacity-40' : ''}`}>
                  <div className="flex items-center gap-3">
                    <span className={`w-2 h-2 rounded-full shrink-0 ${isActive ? 'bg-green-400 animate-pulse' : 'bg-gray-600'}`} />
                    <p className="text-sm font-medium text-white">{w.firstname} {w.name}</p>
                  </div>
                  {isActive ? (
                    <div className="text-right">
                      {sess.map(s => {
                        const proj = projects.find(p => p.id === s.project_id)
                        return (
                          <div key={s.id}>
                            <p className="text-xs text-gray-400">{proj?.name || '—'}</p>
                            <p className="text-xs font-mono text-blue-400">{formatElapsed(now - new Date(s.check_in).getTime())}</p>
                          </div>
                        )
                      })}
                    </div>
                  ) : (
                    <span className="text-xs text-gray-600">מחוץ לאתר</span>
                  )}
                </div>
              )
            })}
          </div>
        </div>

        {/* Month summary */}
        <div className="bg-gray-800 rounded-2xl border border-gray-700 overflow-hidden">
          <div className="px-5 py-4 border-b border-gray-700">
            <h3 className="font-semibold text-white text-sm">סיכום חודשי</h3>
          </div>
          <div className="p-5 space-y-4">
            <div className="flex items-center justify-between py-2 border-b border-gray-700">
              <span className="text-sm text-gray-400">סה״כ כניסות</span>
              <span className="font-semibold text-white">{monthStats?.sessions ?? '—'}</span>
            </div>
            <div className="flex items-center justify-between py-2 border-b border-gray-700">
              <span className="text-sm text-gray-400">סה״כ שעות עבודה</span>
              <span className="font-semibold text-blue-400">{monthStats?.totalHours ?? '—'}h</span>
            </div>
            <div className="flex items-center justify-between py-2 border-b border-gray-700">
              <span className="text-sm text-gray-400">חריגות</span>
              <span className={`font-semibold ${(monthStats?.anomalies || 0) > 0 ? 'text-red-400' : 'text-green-400'}`}>
                {monthStats?.anomalies ?? '—'}
              </span>
            </div>
            <div className="flex items-center justify-between py-2 border-b border-gray-700">
              <span className="text-sm text-gray-400">עובד פעיל ביותר</span>
              <span className="font-semibold text-white text-sm">{monthStats?.topWorker ?? '—'}</span>
            </div>
            <div className="flex items-center justify-between py-2">
              <span className="text-sm text-gray-400">פרויקטים פעילים</span>
              <span className="font-semibold text-white">{projects.length}</span>
            </div>
          </div>
        </div>
      </div>

      {rawWeekRows.length >= 0 && (
        <div className="bg-gray-800 border border-gray-700 rounded-2xl p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-sm font-semibold text-gray-400 uppercase tracking-wide">שעות עבודה — 7 ימים אחרונים</h3>
            <WorkerSelector workers={workers} selectedIds={selectedWorkerIds} onChange={setSelectedWorkerIds} />
          </div>
          <WeekChart data={weekData} />
        </div>
      )}

      {/* פעילות אחרונה */}
      <div className="bg-gray-800 rounded-2xl border border-gray-700 overflow-hidden">
        <div className="px-5 py-4 border-b border-gray-700">
          <h3 className="font-semibold text-white text-sm">פעילות אחרונה</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-max">
            <thead>
              <tr className="border-b border-gray-700">
                {['עובד','תאריך','פרויקט','כניסה','יציאה','משך','מיקום'].map(h => (
                  <th key={h} className="text-left text-xs font-medium text-gray-500 uppercase tracking-wide px-5 py-3">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-700">
              {recentActivity.length === 0 ? (
                <tr><td colSpan={7} className="px-5 py-8 text-center text-gray-600 text-sm">אין פעילויות שהושלמו עדיין</td></tr>
              ) : recentActivity.map(row => {
                const worker  = workers.find(w => w.id === row.worker_id)
                const project = projects.find(p => p.id === row.project_id)
                const dur     = getDuration(row.check_in, row.check_out)
                return (
                  <tr key={row.id} className="hover:bg-gray-750">
                    <td className="px-5 py-3 text-sm font-medium text-white whitespace-nowrap">
                      {worker ? `${worker.firstname} ${worker.name}` : '—'}
                    </td>
                    <td className="px-5 py-3 text-sm text-gray-400 whitespace-nowrap">{formatDate(row.date)}</td>
                    <td className="px-5 py-3 text-sm text-gray-300 whitespace-nowrap">{project?.name || '—'}</td>
                    <td className="px-5 py-3 text-sm text-gray-400">{formatTime(row.check_in)}</td>
                    <td className="px-5 py-3 text-sm text-gray-400">{formatTime(row.check_out)}</td>
                    <td className="px-5 py-3 font-mono text-sm text-blue-400">{dur ? formatElapsed(dur) : '—'}</td>
                    <td className="px-5 py-3"><ZoneBadge status={row.location_status_in} /></td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

// ── LIVE TAB ───────────────────────────────────────────────────────────────

function LiveTab({ workers, projects }) {
  const [sessions, setSessions] = useState([])
  const [now, setNow] = useState(Date.now())

  const fetchSessions = useCallback(async () => {
    const { data } = await supabase
      .from('timesheets')
      .select('id, worker_id, project_id, check_in, location_status_in')
      .is('check_out', null)
      .not('check_in', 'is', null)
      .eq('date', today())
    setSessions(data || [])
  }, [])

  useEffect(() => { fetchSessions() }, [fetchSessions])

  useEffect(() => {
    const ch = supabase.channel('sup-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'timesheets' }, fetchSessions)
      .subscribe()
    return () => supabase.removeChannel(ch)
  }, [fetchSessions])

  useEffect(() => {
    const iv = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(iv)
  }, [])

  const rows = workers.map(w => {
    const active = sessions.filter(s => s.worker_id === w.id)
    return { worker: w, sessions: active }
  })

  const activeCount = workers.filter(w => sessions.some(s => s.worker_id === w.id)).length

  return (
    <div>
      <div className="flex items-center gap-4 mb-6">
        <div>
          <h2 className="text-xl font-bold text-white">מצב בזמן אמת</h2>
          <p className="text-sm text-gray-500 mt-0.5">
            <span className="text-green-400 font-medium">{activeCount}</span> מתוך {workers.length} עובדים פעילים כעת
          </p>
        </div>
        <span className="flex items-center gap-1.5 text-xs text-green-400 bg-green-900/20 border border-green-900 px-3 py-1 rounded-full ml-auto">
          <span className="w-1.5 h-1.5 bg-green-400 rounded-full animate-pulse" />
          בזמן אמת
        </span>
      </div>

      {workers.length === 0 ? (
        <div className="bg-gray-800 rounded-2xl p-12 text-center border border-gray-700 text-gray-500">
          אין עובדים בצוות עדיין. עבור ללשונית הצוות להוספה.
        </div>
      ) : (
        <div className="bg-gray-800 rounded-2xl border border-gray-700 overflow-hidden">
          <div className="overflow-x-auto">
          <table className="w-full min-w-max">
            <thead>
              <tr className="border-b border-gray-700">
                <th className="text-left text-xs font-medium text-gray-500 uppercase tracking-wide px-5 py-3">עובד</th>
                <th className="text-left text-xs font-medium text-gray-500 uppercase tracking-wide px-5 py-3">סטטוס</th>
                <th className="text-left text-xs font-medium text-gray-500 uppercase tracking-wide px-5 py-3">פרויקט</th>
                <th className="text-left text-xs font-medium text-gray-500 uppercase tracking-wide px-5 py-3">מאז</th>
                <th className="text-left text-xs font-medium text-gray-500 uppercase tracking-wide px-5 py-3">משך</th>
                <th className="text-left text-xs font-medium text-gray-500 uppercase tracking-wide px-5 py-3">מיקום</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-700">
              {rows.map(({ worker, sessions: ws }) => {
                if (ws.length === 0) {
                  return (
                    <tr key={worker.id} className="opacity-50">
                      <td className="px-5 py-3 font-medium text-white">{worker.firstname} {worker.name}</td>
                      <td className="px-5 py-3">
                        <span className="text-xs text-gray-500 bg-gray-700 px-2 py-0.5 rounded-full">לא נכנס</span>
                      </td>
                      <td className="px-5 py-3 text-gray-600">—</td>
                      <td className="px-5 py-3 text-gray-600">—</td>
                      <td className="px-5 py-3 text-gray-600">—</td>
                      <td className="px-5 py-3 text-gray-600">—</td>
                    </tr>
                  )
                }
                return ws.map((sess, idx) => {
                  const proj = projects.find(p => p.id === sess.project_id)
                  const elapsed = now - new Date(sess.check_in).getTime()
                  return (
                    <tr key={sess.id} className="hover:bg-gray-750">
                      <td className="px-5 py-3 font-medium text-white">
                        {idx === 0 ? `${worker.firstname} ${worker.name}` : ''}
                      </td>
                      <td className="px-5 py-3">
                        <span className="flex items-center gap-1.5 text-xs font-medium text-green-400">
                          <span className="w-1.5 h-1.5 bg-green-400 rounded-full animate-pulse" />
                          בעבודה
                        </span>
                      </td>
                      <td className="px-5 py-3 text-sm text-gray-300">{proj?.name || '—'}</td>
                      <td className="px-5 py-3 text-sm text-gray-400">{formatTime(sess.check_in)}</td>
                      <td className="px-5 py-3 font-mono text-sm text-blue-400">{formatElapsed(elapsed)}</td>
                      <td className="px-5 py-3"><ZoneBadge status={sess.location_status_in} /></td>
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

// ── EDIT TIMESHEET MODAL ───────────────────────────────────────────────────

function toTimeLocal(ts) {
  if (!ts) return ''
  const d = new Date(ts)
  return `${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`
}

function DatePicker({ value, onChange }) {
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
  const dayHeaders = ['א','ב','ג','ד','ה','ו','ש']
  function getDateStr(d) { return `${year}-${String(month+1).padStart(2,'0')}-${String(d).padStart(2,'0')}` }
  const monthLabel = new Date(year, month).toLocaleString('he-IL', { month: 'long', year: 'numeric' })
  function displayValue() {
    if (!value) return 'בחר תאריך'
    const [y, m, d] = value.split('-')
    return `${d}/${m}/${y}`
  }
  return (
    <div className="relative">
      <button type="button" onClick={() => setOpen(o => !o)}
        className="w-full flex items-center justify-between bg-gray-900 border border-gray-600 rounded-xl px-3 py-2.5 text-sm text-white hover:border-blue-500 transition-colors focus:outline-none">
        <span>{displayValue()}</span>
        <svg className="w-4 h-4 text-gray-500 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
        </svg>
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute top-full mt-1 bg-gray-800 border border-gray-600 rounded-2xl shadow-2xl z-50 p-3 w-64">
            <div className="flex items-center justify-between mb-2">
              <button type="button" onClick={() => setViewDate(new Date(year, month-1, 1))} className="text-gray-400 hover:text-white p-1.5 rounded-lg hover:bg-gray-700 transition-colors">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" /></svg>
              </button>
              <span className="text-sm font-semibold text-white">{monthLabel}</span>
              <button type="button" onClick={() => setViewDate(new Date(year, month+1, 1))} className="text-gray-400 hover:text-white p-1.5 rounded-lg hover:bg-gray-700 transition-colors">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" /></svg>
              </button>
            </div>
            <div className="grid grid-cols-7 gap-0.5 mb-1">
              {dayHeaders.map(d => <div key={d} className="text-center text-xs font-medium text-gray-500 py-1">{d}</div>)}
            </div>
            <div className="grid grid-cols-7 gap-0.5">
              {cells.map((day, i) => {
                if (!day) return <div key={i} className="h-8" />
                const dateStr = getDateStr(day)
                const isSelected = dateStr === value
                const isToday = dateStr === todayStr
                return (
                  <button key={i} type="button" onClick={() => { onChange(dateStr); setOpen(false) }}
                    className={`h-8 w-full rounded-lg text-xs font-medium transition-colors ${
                      isSelected ? 'bg-orange-500 text-white' :
                      isToday ? 'bg-orange-900/40 text-orange-300 hover:bg-orange-900/60' :
                      'text-gray-300 hover:bg-gray-700'
                    }`}
                  >{day}</button>
                )
              })}
            </div>
          </div>
        </>
      )}
    </div>
  )
}

function EditTimesheetModal({ row, workerName, onSave, onClose }) {
  const [date,    setDate]    = useState(row.date)
  const [timeIn,  setTimeIn]  = useState(toTimeLocal(row.check_in))
  const [timeOut, setTimeOut] = useState(toTimeLocal(row.check_out))
  const [saving,  setSaving]  = useState(false)
  const [error,   setError]   = useState('')

  async function handleSave() {
    if (!date || !timeIn) { setError('יש למלא תאריך ושעת כניסה'); return }
    setSaving(true)
    setError('')
    const updates = {
      date,
      check_in:  new Date(`${date}T${timeIn}`).toISOString(),
      check_out: timeOut ? new Date(`${date}T${timeOut}`).toISOString() : null,
    }
    const { error: e } = await supabase.from('timesheets').update(updates).eq('id', row.id)
    if (e) { setError(e.message); setSaving(false) }
    else onSave()
  }

  return (
    <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <div className="bg-gray-800 rounded-2xl border border-gray-700 w-full max-w-sm shadow-2xl p-6">
        <div className="flex items-center justify-between mb-5">
          <div>
            <h3 className="font-bold text-white">תיקון נוכחות</h3>
            <p className="text-xs text-gray-500 mt-0.5">{workerName}</p>
          </div>
          <button onClick={onClose} className="text-gray-500 hover:text-white transition-colors">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
        <div className="space-y-4">
          <div>
            <label className="block text-xs text-gray-400 mb-1.5">תאריך</label>
            <DatePicker value={date} onChange={setDate} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-gray-400 mb-1.5">שעת כניסה</label>
              <input type="time" value={timeIn} onChange={e => setTimeIn(e.target.value)}
                className="w-full bg-gray-900 border border-gray-600 rounded-xl px-3 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500" />
            </div>
            <div>
              <label className="block text-xs text-gray-400 mb-1.5">שעת יציאה</label>
              <input type="time" value={timeOut} onChange={e => setTimeOut(e.target.value)}
                className="w-full bg-gray-900 border border-gray-600 rounded-xl px-3 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500" />
              <p className="text-xs text-gray-600 mt-1">ריק = עדיין באתר</p>
            </div>
          </div>
        </div>
        {error && (
          <div className="mt-4 bg-red-900/30 border border-red-700 rounded-xl px-3 py-2 text-red-400 text-xs">{error}</div>
        )}
        <div className="flex gap-3 mt-5">
          <button onClick={onClose} disabled={saving}
            className="flex-1 bg-gray-700 hover:bg-gray-600 disabled:opacity-50 text-white font-medium py-2.5 rounded-xl text-sm transition-colors">
            ביטול
          </button>
          <button onClick={handleSave} disabled={saving}
            className="flex-1 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white font-semibold py-2.5 rounded-xl text-sm transition-colors flex items-center justify-center">
            {saving ? <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" /> : 'שמור'}
          </button>
        </div>
      </div>
    </div>
  )
}

function AddTimesheetModal({ workers, projects, onSave, onClose, defaultDate }) {
  const [workerId,  setWorkerId]  = useState(workers[0]?.id || '')
  const [projectId, setProjectId] = useState(projects[0]?.id || '')
  const [date,      setDate]      = useState(defaultDate || localToday())
  const [timeIn,    setTimeIn]    = useState('08:00')
  const [timeOut,   setTimeOut]   = useState('')
  const [saving,    setSaving]    = useState(false)
  const [error,     setError]     = useState('')

  async function handleSave() {
    if (!workerId || !projectId || !date || !timeIn) {
      setError('יש למלא עובד, פרויקט, תאריך ושעת כניסה')
      return
    }
    setSaving(true)
    setError('')
    const entry = {
      worker_id:           workerId,
      project_id:          projectId,
      date,
      check_in:            new Date(`${date}T${timeIn}`).toISOString(),
      check_out:           timeOut ? new Date(`${date}T${timeOut}`).toISOString() : null,
      location_status_in:  'MANUAL',
      location_status_out: timeOut ? 'MANUAL' : null,
    }
    const { error: e } = await supabase.from('timesheets').insert(entry)
    if (e) { setError(e.message); setSaving(false) }
    else onSave()
  }

  return (
    <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <div className="bg-gray-800 rounded-2xl border border-gray-700 w-full max-w-sm shadow-2xl p-6">
        <div className="flex items-center justify-between mb-5">
          <div>
            <h3 className="font-bold text-white">הוספת נוכחות ידנית</h3>
            <p className="text-xs text-gray-500 mt-0.5">הוסף רשומה עבור יום שנשכח</p>
          </div>
          <button onClick={onClose} className="text-gray-500 hover:text-white transition-colors">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
        <div className="space-y-3">
          <div>
            <label className="block text-xs text-gray-400 mb-1.5">עובד</label>
            <select value={workerId} onChange={e => setWorkerId(e.target.value)}
              className="w-full bg-gray-900 border border-gray-600 rounded-xl px-3 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500">
              {workers.map(w => <option key={w.id} value={w.id}>{w.firstname} {w.name}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs text-gray-400 mb-1.5">פרויקט</label>
            <select value={projectId} onChange={e => setProjectId(e.target.value)}
              className="w-full bg-gray-900 border border-gray-600 rounded-xl px-3 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500">
              {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs text-gray-400 mb-1.5">תאריך</label>
            <DatePicker value={date} onChange={setDate} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-gray-400 mb-1.5">שעת כניסה</label>
              <input type="time" value={timeIn} onChange={e => setTimeIn(e.target.value)}
                className="w-full bg-gray-900 border border-gray-600 rounded-xl px-3 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500" />
            </div>
            <div>
              <label className="block text-xs text-gray-400 mb-1.5">שעת יציאה</label>
              <input type="time" value={timeOut} onChange={e => setTimeOut(e.target.value)}
                className="w-full bg-gray-900 border border-gray-600 rounded-xl px-3 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500" />
            </div>
          </div>
        </div>
        {error && (
          <div className="mt-3 bg-red-900/30 border border-red-700 rounded-xl px-3 py-2 text-red-400 text-xs">{error}</div>
        )}
        <div className="flex gap-3 mt-5">
          <button onClick={onClose} disabled={saving}
            className="flex-1 bg-gray-700 hover:bg-gray-600 disabled:opacity-50 text-white font-medium py-2.5 rounded-xl text-sm transition-colors">
            ביטול
          </button>
          <button onClick={handleSave} disabled={saving}
            className="flex-1 bg-orange-500 hover:bg-orange-600 disabled:opacity-50 text-white font-semibold py-2.5 rounded-xl text-sm transition-colors flex items-center justify-center">
            {saving ? <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" /> : 'הוסף'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ── MONTH CALENDAR ─────────────────────────────────────────────────────────

function MonthCalendar({ rows, workers, onEdit, onAdd }) {
  const [calDate, setCalDate] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1) })
  const year = calDate.getFullYear()
  const month = calDate.getMonth()
  const byDate = {}
  rows.forEach(r => { if (!byDate[r.date]) byDate[r.date] = []; byDate[r.date].push(r) })
  const firstDay = new Date(year, month, 1).getDay()
  const daysInMonth = new Date(year, month + 1, 0).getDate()
  const dayHeaders = ['א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ש']
  const cells = []
  for (let i = 0; i < firstDay; i++) cells.push(null)
  for (let d = 1; d <= daysInMonth; d++) cells.push(d)
  while (cells.length % 7 !== 0) cells.push(null)
  const todayStr = localToday()
  function getDateStr(d) { return `${year}-${String(month+1).padStart(2,'0')}-${String(d).padStart(2,'0')}` }
  const monthLabel = new Date(year, month).toLocaleString('he-IL', { month: 'long', year: 'numeric' })
  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <button onClick={() => setCalDate(new Date(year, month-1, 1))} className="text-gray-400 hover:text-white p-1.5 rounded-lg hover:bg-gray-700 transition-colors">
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" /></svg>
        </button>
        <span className="text-sm font-semibold text-white">{monthLabel}</span>
        <button onClick={() => setCalDate(new Date(year, month+1, 1))} className="text-gray-400 hover:text-white p-1.5 rounded-lg hover:bg-gray-700 transition-colors">
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" /></svg>
        </button>
      </div>
      <div className="grid grid-cols-7 gap-0.5 mb-1">
        {dayHeaders.map(d => <div key={d} className="text-center text-xs font-medium text-gray-500 py-1">{d}</div>)}
      </div>
      <div className="grid grid-cols-7 gap-0.5">
        {cells.map((day, i) => {
          if (!day) return <div key={i} className="h-16" />
          const dateStr = getDateStr(day)
          const dayRows = byDate[dateStr] || []
          const isToday = dateStr === todayStr
          return (
            <div key={i} onClick={() => onAdd(dateStr)}
              className={`h-16 rounded-lg p-1 border cursor-pointer transition-colors hover:border-orange-500/50 ${
                isToday ? 'border-orange-500/40 bg-orange-900/10' : dayRows.length > 0 ? 'border-gray-600 bg-gray-900' : 'border-gray-700 bg-gray-900 hover:bg-gray-800'
              }`}
            >
              <div className={`text-xs mb-0.5 w-5 h-5 flex items-center justify-center rounded-full ${isToday ? 'bg-orange-500 text-white font-bold' : 'text-gray-400'}`}>{day}</div>
              <div className="space-y-0.5 overflow-hidden">
                {dayRows.slice(0, 2).map(r => {
                  const w = workers.find(w => w.id === r.worker_id)
                  return (
                    <div key={r.id} onClick={e => { e.stopPropagation(); onEdit(r) }}
                      className="text-xs bg-orange-900/40 text-orange-300 rounded px-1 truncate hover:bg-orange-800/60 leading-tight py-0.5 transition-colors"
                    >{w ? w.firstname : '—'}</div>
                  )
                })}
                {dayRows.length > 2 && <div className="text-xs text-gray-600 leading-tight">+{dayRows.length - 2}</div>}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ── TIMESHEETS TAB ─────────────────────────────────────────────────────────

function TimesheetsTab({ workers, projects }) {
  const now = new Date()
  const [filters, setFilters] = useState({
    from: firstOfMonth(now.getFullYear(), now.getMonth() + 1),
    to: localToday(),
    workerId: '',
    projectId: ''
  })
  const [rows,      setRows]      = useState([])
  const [loading,   setLoading]   = useState(false)
  const [editRow,   setEditRow]   = useState(null)
  const [showAdd,   setShowAdd]   = useState(false)
  const [addDate,   setAddDate]   = useState(null)
  const [viewMode,  setViewMode]  = useState('table')

  function setF(k) { return v => setFilters(f => ({ ...f, [k]: v })) }

  const fetchTimesheets = useCallback(async () => {
    setLoading(true)
    let q = supabase
      .from('timesheets')
      .select('*')
      .gte('date', filters.from)
      .lte('date', filters.to)
      .order('date', { ascending: false })
      .order('check_in', { ascending: false })
    if (filters.workerId)  q = q.eq('worker_id',  filters.workerId)
    if (filters.projectId) q = q.eq('project_id', filters.projectId)
    const { data } = await q
    setRows(data || [])
    setLoading(false)
  }, [filters])

  useEffect(() => { fetchTimesheets() }, [fetchTimesheets])

  async function handleDelete(id) {
    if (!confirm('למחוק רשומה זו? לא ניתן לבטל פעולה זו.')) return
    await supabase.from('timesheets').delete().eq('id', id)
    fetchTimesheets()
  }

  function openAddForDate(dateStr) {
    setAddDate(dateStr)
    setShowAdd(true)
  }

  return (
    <div>
      {editRow && (
        <EditTimesheetModal
          row={editRow}
          workerName={(() => { const w = workers.find(w => w.id === editRow.worker_id); return w ? `${w.firstname} ${w.name}` : '—' })()}
          onSave={() => { setEditRow(null); fetchTimesheets() }}
          onClose={() => setEditRow(null)}
        />
      )}
      {showAdd && (
        <AddTimesheetModal
          workers={workers} projects={projects}
          defaultDate={addDate}
          onSave={() => { setShowAdd(false); setAddDate(null); fetchTimesheets() }}
          onClose={() => { setShowAdd(false); setAddDate(null) }}
        />
      )}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-xl font-bold text-white">נוכחות</h2>
          <p className="text-sm text-gray-500 mt-0.5">עיין וסנן את כל רשומות הנוכחות</p>
        </div>
        <div className="flex items-center gap-2">
          <div className="flex bg-gray-800 border border-gray-700 rounded-xl p-0.5">
            <button onClick={() => setViewMode('table')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${viewMode === 'table' ? 'bg-gray-700 text-white' : 'text-gray-500 hover:text-gray-300'}`}>
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 10h18M3 6h18M3 14h18M3 18h18" /></svg>
            </button>
            <button onClick={() => setViewMode('calendar')}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors ${viewMode === 'calendar' ? 'bg-gray-700 text-white' : 'text-gray-500 hover:text-gray-300'}`}>
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" /></svg>
            </button>
          </div>
          <button onClick={() => { setAddDate(null); setShowAdd(true) }}
            className="flex items-center gap-2 bg-orange-500 hover:bg-orange-600 text-white font-semibold px-4 py-2 rounded-xl text-sm transition-colors">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
            </svg>
            הוסף יום
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-gray-800 rounded-2xl border border-gray-700 p-4 mb-5 flex flex-wrap gap-3 items-end">
        <div>
          <label className="block text-xs text-gray-500 mb-1">מ</label>
          <input type="date" value={filters.from} onChange={e => setF('from')(e.target.value)}
            className="bg-gray-900 border border-gray-600 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500" />
        </div>
        <div>
          <label className="block text-xs text-gray-500 mb-1">עד</label>
          <input type="date" value={filters.to} onChange={e => setF('to')(e.target.value)}
            className="bg-gray-900 border border-gray-600 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500" />
        </div>
        <div>
          <label className="block text-xs text-gray-500 mb-1">עובד</label>
          <select value={filters.workerId} onChange={e => setF('workerId')(e.target.value)}
            className="bg-gray-900 border border-gray-600 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500">
            <option value="">כל העובדים</option>
            {workers.map(w => <option key={w.id} value={w.id}>{w.firstname} {w.name}</option>)}
          </select>
        </div>
        <div>
          <label className="block text-xs text-gray-500 mb-1">פרויקט</label>
          <select value={filters.projectId} onChange={e => setF('projectId')(e.target.value)}
            className="bg-gray-900 border border-gray-600 rounded-xl px-3 py-2 text-sm text-white focus:outline-none focus:border-blue-500">
            <option value="">כל הפרויקטים</option>
            {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
        <div className="ml-auto text-xs text-gray-500 self-end pb-2">
          {rows.length} רשומ{rows.length !== 1 ? 'ות' : 'ה'}
        </div>
      </div>

      {/* Content */}
      {loading ? <div className="py-12"><Spinner /></div> : viewMode === 'calendar' ? (
        <div className="bg-gray-800 rounded-2xl border border-gray-700 p-4">
          <MonthCalendar
            rows={rows}
            workers={workers}
            onEdit={row => setEditRow(row)}
            onAdd={dateStr => openAddForDate(dateStr)}
          />
        </div>
      ) : (
        <div className="bg-gray-800 rounded-2xl border border-gray-700 overflow-hidden overflow-x-auto">
          <table className="w-full min-w-max">
            <thead>
              <tr className="border-b border-gray-700">
                {['עובד','תאריך','פרויקט','כניסה','יציאה','משך','מיקום','חריגה',''].map(h => (
                  <th key={h} className="text-left text-xs font-medium text-gray-500 uppercase tracking-wide px-4 py-3">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-700">
              {rows.length === 0 ? (
                <tr><td colSpan={9} className="px-4 py-10 text-center text-gray-600">לא נמצאו רשומות</td></tr>
              ) : rows.map(row => {
                const worker  = workers.find(w => w.id === row.worker_id)
                const project = projects.find(p => p.id === row.project_id)
                const dur     = getDuration(row.check_in, row.check_out)
                const anomaly = getAnomaly(row)
                return (
                  <tr key={row.id} className="hover:bg-gray-750">
                    <td className="px-4 py-3 text-sm font-medium text-white whitespace-nowrap">
                      {worker ? `${worker.firstname} ${worker.name}` : '—'}
                    </td>
                    <td className="px-4 py-3 text-sm text-gray-400 whitespace-nowrap">{formatDate(row.date)}</td>
                    <td className="px-4 py-3 text-sm text-gray-300 whitespace-nowrap">{project?.name || '—'}</td>
                    <td className="px-4 py-3 text-sm text-gray-400">{formatTime(row.check_in)}</td>
                    <td className="px-4 py-3 text-sm text-gray-400">{formatTime(row.check_out)}</td>
                    <td className="px-4 py-3 font-mono text-sm text-blue-400">{dur ? formatElapsed(dur) : '—'}</td>
                    <td className="px-4 py-3"><ZoneBadge status={row.location_status_in} /></td>
                    <td className="px-4 py-3"><AnomalyBadge anomaly={anomaly} /></td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1">
                        <button onClick={() => setEditRow(row)} className="text-gray-600 hover:text-blue-400 transition-colors p-0.5" title="תקן רשומה">
                          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                          </svg>
                        </button>
                        <button onClick={() => handleDelete(row.id)} className="text-gray-600 hover:text-red-400 transition-colors p-0.5" title="מחק רשומה">
                          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                          </svg>
                        </button>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

// ── TEAM TAB ───────────────────────────────────────────────────────────────

function TeamTab({ workers, projects, onRefresh, supervisorId }) {
  const [showAddWorker, setShowAddWorker]     = useState(false)
  const [showProjects,  setShowProjects]      = useState(null) // worker obj
  const [unassigned,    setUnassigned]        = useState([])
  const [workerProjects, setWorkerProjects]   = useState({}) // workerId → [projectId]
  const [assigning,     setAssigning]         = useState(null)
  const [removing,      setRemoving]          = useState(null)
  const [search,        setSearch]            = useState('')
  const [projectSearch, setProjectSearch]     = useState('')
  const [pendingProjects, setPendingProjects] = useState(null) // local selection in modal
  const [saving,        setSaving]            = useState(false)
  const [saveSuccess,   setSaveSuccess]       = useState(false)
  const [assignError,   setAssignError]       = useState('')

  const fetchUnassigned = useCallback(async () => {
    // Get all workers already in this supervisor's team
    const { data: linked } = await supabase
      .from('worker_supervisors')
      .select('worker_id')
      .eq('supervisor_id', supervisorId)
    const linkedIds = (linked || []).map(r => r.worker_id)

    const query = supabase
      .from('users')
      .select('id, firstname, name, email')
      .eq('role', 'worker')
    const { data } = linkedIds.length > 0
      ? await query.not('id', 'in', `(${linkedIds.join(',')})`)
      : await query
    setUnassigned(data || [])
  }, [supervisorId])

  const fetchWorkerProjects = useCallback(async () => {
    if (workers.length === 0) return
    const { data } = await supabase
      .from('worker_projects')
      .select('worker_id, project_id')
      .in('worker_id', workers.map(w => w.id))
    const map = {}
    workers.forEach(w => { map[w.id] = [] })
    data?.forEach(row => { map[row.worker_id]?.push(row.project_id) })
    setWorkerProjects(map)
  }, [workers])

  useEffect(() => { fetchUnassigned() }, [fetchUnassigned])
  useEffect(() => { fetchWorkerProjects() }, [fetchWorkerProjects])

  async function addWorker(worker) {
    setAssigning(worker.id)
    const { error } = await supabase
      .from('worker_supervisors')
      .insert({ worker_id: worker.id, supervisor_id: supervisorId })
    if (error) {
      alert(`שגיאה בהוספת עובד: ${error.message}`)
    } else {
      await Promise.all([onRefresh(), fetchUnassigned()])
    }
    setAssigning(null)
  }

  async function removeWorker(worker) {
    if (!confirm(`להסיר את ${worker.firstname} ${worker.name} מהצוות?`)) return
    setRemoving(worker.id)
    const { error } = await supabase
      .from('worker_supervisors')
      .delete()
      .eq('worker_id', worker.id)
      .eq('supervisor_id', supervisorId)
    if (error) {
      alert(`שגיאה בהסרת עובד: ${error.message}`)
    } else {
      await Promise.all([onRefresh(), fetchUnassigned()])
    }
    setRemoving(null)
  }

  function openProjectsModal(worker) {
    setPendingProjects(new Set(workerProjects[worker.id] || []))
    setSaveSuccess(false)
    setAssignError('')
    setProjectSearch('')
    setShowProjects(worker)
  }

  function closeProjectsModal() {
    setShowProjects(null)
    setPendingProjects(null)
    setSaveSuccess(false)
    setAssignError('')
    setProjectSearch('')
  }

  function togglePending(projectId) {
    setPendingProjects(prev => {
      const next = new Set(prev)
      if (next.has(projectId)) next.delete(projectId)
      else next.add(projectId)
      return next
    })
  }

  async function saveProjectAssignments() {
    if (!showProjects || !pendingProjects) return
    setSaving(true)
    setAssignError('')
    const original = new Set(workerProjects[showProjects.id] || [])
    const toAdd    = [...pendingProjects].filter(id => !original.has(id))
    const toRemove = [...original].filter(id => !pendingProjects.has(id))

    // Check for active sessions on projects being removed
    if (toRemove.length > 0) {
      const { data: activeSessions } = await supabase
        .from('timesheets')
        .select('project_id')
        .eq('worker_id', showProjects.id)
        .in('project_id', toRemove)
        .not('check_in', 'is', null)
        .is('check_out', null)

      if (activeSessions && activeSessions.length > 0) {
        const blockedId = activeSessions[0].project_id
        const blockedProject = projects.find(p => p.id === blockedId)
        setAssignError(
          `${showProjects.firstname} ${showProjects.name} כרגע עובד על הפרויקט "${blockedProject?.name || blockedId}". לא ניתן להסיר פרויקט פעיל.`
        )
        setSaving(false)
        return
      }
    }

    for (const projectId of toRemove) {
      const { error } = await supabase.from('worker_projects')
        .delete()
        .eq('worker_id', showProjects.id)
        .eq('project_id', projectId)
      if (error) { setAssignError(`שגיאה בהסרת פרויקט: ${error.message}`); setSaving(false); return }
    }
    for (const projectId of toAdd) {
      const { error } = await supabase.from('worker_projects')
        .insert({ worker_id: showProjects.id, project_id: projectId })
      if (error) { setAssignError(`שגיאה בהוספת פרויקט: ${error.message}`); setSaving(false); return }
    }

    await fetchWorkerProjects()
    setSaving(false)
    setSaveSuccess(true)
    setTimeout(() => { closeProjectsModal() }, 1200)
  }

  const filteredUnassigned = unassigned.filter(w =>
    `${w.firstname} ${w.name} ${w.email}`.toLowerCase().includes(search.toLowerCase())
  )

  return (
    <div>
      <div className="flex items-center justify-between mb-6">
        <div>
          <h2 className="text-xl font-bold text-white">הצוות שלי</h2>
          <p className="text-sm text-gray-500 mt-0.5">{workers.length} עובד{workers.length !== 1 ? 'ים' : ''}</p>
        </div>
        <button
          onClick={() => { setShowAddWorker(true); fetchUnassigned() }}
          className="flex items-center gap-2 bg-blue-500 hover:bg-blue-600 text-white font-semibold px-4 py-2.5 rounded-xl transition-colors text-sm"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
          </svg>
          הוסף עובד
        </button>
      </div>

      {workers.length === 0 ? (
        <div className="bg-gray-800 rounded-2xl p-12 text-center border border-gray-700 text-gray-500">
          אין עובדים עדיין. לחץ על "הוסף עובד" להוספה לצוות.
        </div>
      ) : (
        <div className="space-y-2">
          {workers.map(worker => {
            const assigned = (workerProjects[worker.id] || [])
              .map(pid => projects.find(p => p.id === pid))
              .filter(Boolean)
            return (
              <div key={worker.id} className="bg-gray-800 rounded-2xl border border-gray-700 px-4 py-3">
                <div className="flex items-start justify-between gap-3 mb-2">
                  <div className="min-w-0">
                    <p className="font-medium text-white">{worker.firstname} {worker.name}</p>
                    <p className="text-xs text-gray-500 truncate">{worker.email}</p>
                  </div>
                  <button
                    onClick={() => removeWorker(worker)}
                    disabled={removing === worker.id}
                    className="shrink-0 text-gray-600 hover:text-red-400 disabled:opacity-40 transition-colors"
                    title="הסר מהצוות"
                  >
                    <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                        d="M13 7a4 4 0 11-8 0 4 4 0 018 0zM9 14a6 6 0 00-6 6v1h12v-1a6 6 0 00-6-6zM21 12h-6" />
                    </svg>
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {assigned.length === 0 ? (
                    <span className="text-xs text-gray-600">אין פרויקטים</span>
                  ) : assigned.map(p => (
                    <span key={p.id} className="bg-gray-700 text-gray-300 text-xs px-2.5 py-1 rounded-lg font-mono">
                      {p.code}
                    </span>
                  ))}
                  <button
                    onClick={() => openProjectsModal(worker)}
                    className="text-xs text-blue-400 hover:text-blue-300 border border-blue-900 hover:border-blue-700 px-2.5 py-1 rounded-lg transition-colors"
                  >
                    נהל
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {/* Add worker modal */}
      {showAddWorker && (
        <Modal title="הוסף עובד לצוות" onClose={() => { setShowAddWorker(false); setSearch('') }}>
          <div className="relative mb-4">
            <svg className="w-4 h-4 text-gray-500 absolute left-3 top-1/2 -translate-y-1/2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0" />
            </svg>
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="חפש לפי שם או אימייל…"
              className="w-full bg-gray-900 border border-gray-600 rounded-xl pl-9 pr-4 py-2.5 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-blue-500"
            />
          </div>
          <div className="space-y-2 max-h-72 overflow-y-auto">
            {filteredUnassigned.length === 0 ? (
              <p className="text-center text-gray-500 text-sm py-6">
                {search ? 'לא נמצאו תוצאות' : 'אין עובדים זמינים להוספה'}
              </p>
            ) : filteredUnassigned.map(worker => (
              <div key={worker.id} className="flex items-center justify-between bg-gray-900 rounded-xl px-4 py-3">
                <div>
                  <p className="text-sm font-medium text-white">{worker.firstname} {worker.name}</p>
                  <p className="text-xs text-gray-500">{worker.email}</p>
                </div>
                <button
                  onClick={() => addWorker(worker)}
                  disabled={assigning === worker.id}
                  className="text-xs bg-blue-500 hover:bg-blue-600 disabled:opacity-50 text-white font-medium px-3 py-1.5 rounded-lg transition-colors"
                >
                  {assigning === worker.id ? '…' : 'הוסף'}
                </button>
              </div>
            ))}
          </div>
        </Modal>
      )}

      {/* Project assignment modal */}
      {showProjects && pendingProjects && (
        <Modal title={`פרויקטים — ${showProjects.firstname} ${showProjects.name}`} onClose={closeProjectsModal} wide>
          <div className="relative mb-3">
            <svg className="w-4 h-4 text-gray-500 absolute left-3 top-1/2 -translate-y-1/2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0" />
            </svg>
            <input
              value={projectSearch}
              onChange={e => setProjectSearch(e.target.value)}
              placeholder="חפש פרויקט לפי שם…"
              className="w-full bg-gray-900 border border-gray-600 rounded-xl pl-9 pr-4 py-2.5 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-blue-500"
            />
          </div>
          <div className="space-y-1.5 max-h-64 overflow-y-auto mb-4">
            {(() => {
              const filtered = projects.filter(p =>
                `${p.name} ${p.code}`.toLowerCase().includes(projectSearch.toLowerCase())
              )
              if (filtered.length === 0) return (
                <p className="text-center text-gray-500 text-sm py-6">
                  {projectSearch ? 'לא נמצאו פרויקטים' : 'אין פרויקטים זמינים'}
                </p>
              )
              return filtered.map(proj => {
                const isSelected = pendingProjects.has(proj.id)
                return (
                  <button
                    key={proj.id}
                    onClick={() => togglePending(proj.id)}
                    className={`w-full flex items-center gap-3 p-3 rounded-xl border transition-colors text-right ${
                      isSelected
                        ? 'border-blue-700 bg-blue-900/20'
                        : 'border-gray-700 bg-gray-900 hover:border-gray-600'
                    }`}
                  >
                    <div className={`w-4 h-4 rounded flex items-center justify-center shrink-0 ${isSelected ? 'bg-blue-500' : 'bg-gray-700'}`}>
                      {isSelected && (
                        <svg className="w-2.5 h-2.5 text-white" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" />
                        </svg>
                      )}
                    </div>
                    <div className="text-left">
                      <p className="text-sm font-medium text-white">{proj.name}</p>
                      <p className="text-xs text-gray-500 font-mono">{proj.code}</p>
                    </div>
                  </button>
                )
              })
            })()}
          </div>

          {assignError && (
            <div className="flex items-start gap-2 mb-3 p-3 bg-red-900/20 border border-red-700 rounded-xl text-red-400 text-sm">
              <svg className="w-4 h-4 shrink-0 mt-0.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z" />
              </svg>
              {assignError}
            </div>
          )}
          {saveSuccess ? (
            <div className="flex items-center justify-center gap-2 py-2 text-green-400 font-medium text-sm">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
              </svg>
              הפרויקטים עודכנו בהצלחה
            </div>
          ) : (
            <div className="flex gap-3 pt-1 border-t border-gray-700">
              <button
                onClick={saveProjectAssignments}
                disabled={saving}
                className="flex-1 bg-blue-500 hover:bg-blue-600 disabled:opacity-50 text-white font-semibold py-2.5 rounded-xl transition-colors text-sm"
              >
                {saving ? '…' : 'אשר'}
              </button>
              <button
                onClick={closeProjectsModal}
                disabled={saving}
                className="flex-1 bg-gray-700 hover:bg-gray-600 disabled:opacity-50 text-white font-semibold py-2.5 rounded-xl transition-colors text-sm"
              >
                בטל
              </button>
            </div>
          )}
        </Modal>
      )}
    </div>
  )
}

// ── PROJECTS TAB ───────────────────────────────────────────────────────────

function ProjectsTab({ projects, onRefresh }) {
  const { profile } = useAuth()
  const [form, setForm] = useState({ name: '', code: '' })
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [deleting, setDeleting] = useState(null)

  async function handleCreate(e) {
    e.preventDefault()
    setError('')
    setSubmitting(true)
    try {
      const { error: dbErr } = await supabase.from('projects').insert({
        name: form.name.trim(),
        code: form.code.trim().toUpperCase(),
        created_by: profile.id
      })
      if (dbErr) throw dbErr
      setForm({ name: '', code: '' })
      onRefresh()
    } catch (err) {
      setError(err.message)
    } finally {
      setSubmitting(false)
    }
  }

  async function handleDelete(proj) {
    if (!confirm(`למחוק את הפרויקט "${proj.name}"? לא ניתן לבטל פעולה זו.`)) return
    setDeleting(proj.id)
    const { error: dbErr } = await supabase.from('projects').delete().eq('id', proj.id)
    if (dbErr) alert(dbErr.message)
    else onRefresh()
    setDeleting(null)
  }

  return (
    <div>
      <div className="mb-6">
        <h2 className="text-xl font-bold text-white">פרויקטים</h2>
        <p className="text-sm text-gray-500 mt-0.5">צור ונהל פרויקטי עבודה</p>
      </div>

      <div className="bg-gray-800 rounded-2xl border border-gray-700 p-5 mb-6">
        <h3 className="font-medium text-white mb-4">פרויקט חדש</h3>
        <form onSubmit={handleCreate} className="flex flex-col sm:flex-row gap-3 sm:items-end">
          <div className="flex-1">
            <label className="block text-sm font-medium text-gray-400 mb-1">שם הפרויקט</label>
            <input
              required
              value={form.name}
              onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
              placeholder="בניין א — עבודות יסוד"
              className="w-full bg-gray-900 border border-gray-600 rounded-xl px-4 py-2.5 text-white placeholder-gray-600 focus:outline-none focus:border-blue-500 transition-colors text-sm"
            />
          </div>
          <div className="sm:w-36">
            <label className="block text-sm font-medium text-gray-400 mb-1">קוד</label>
            <input
              required
              value={form.code}
              onChange={e => setForm(f => ({ ...f, code: e.target.value }))}
              placeholder="PROJ-001"
              className="w-full bg-gray-900 border border-gray-600 rounded-xl px-4 py-2.5 text-white placeholder-gray-600 focus:outline-none focus:border-blue-500 transition-colors text-sm"
            />
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="bg-blue-500 hover:bg-blue-600 disabled:opacity-50 text-white font-semibold px-5 py-2.5 rounded-xl transition-colors text-sm whitespace-nowrap"
          >
            {submitting ? 'מוסיף…' : 'הוסף פרויקט'}
          </button>
        </form>
        {error && <p className="text-red-400 text-sm mt-3">{error}</p>}
      </div>

      {projects.length === 0 ? (
        <div className="bg-gray-800 rounded-2xl p-12 text-center border border-gray-700">
          <p className="text-gray-500">אין פרויקטים עדיין.</p>
        </div>
      ) : (
        <div className="bg-gray-800 rounded-2xl border border-gray-700 overflow-hidden overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b border-gray-700">
                <th className="text-left text-xs font-medium text-gray-500 uppercase tracking-wide px-5 py-3">פרויקט</th>
                <th className="text-left text-xs font-medium text-gray-500 uppercase tracking-wide px-5 py-3">קוד</th>
                <th className="px-5 py-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-700">
              {projects.map(proj => (
                <tr key={proj.id}>
                  <td className="px-5 py-4 font-medium text-white">{proj.name}</td>
                  <td className="px-5 py-4">
                    <span className="font-mono text-xs bg-gray-700 text-gray-300 px-2.5 py-1 rounded-lg">{proj.code}</span>
                  </td>
                  <td className="px-5 py-4 text-right">
                    <button
                      onClick={() => handleDelete(proj)}
                      disabled={deleting === proj.id}
                      className="text-gray-600 hover:text-red-400 disabled:opacity-40 transition-colors"
                      title="מחק פרויקט"
                    >
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                          d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                      </svg>
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

// ── EXPORT TAB ─────────────────────────────────────────────────────────────

function ExportTab({ workers, projects }) {
  const now = new Date()
  const [month, setMonth] = useState(now.getMonth() + 1)
  const [year,  setYear]  = useState(now.getFullYear())
  const [exporting, setExporting] = useState(false)

  const months = [
    'ינואר','פברואר','מרץ','אפריל','מאי','יוני',
    'יולי','אוגוסט','ספטמבר','אוקטובר','נובמבר','דצמבר'
  ]

  async function handleExport() {
    setExporting(true)
    try {
      const { data: rows } = await supabase
        .from('timesheets')
        .select('*')
        .gte('date', firstOfMonth(year, month))
        .lte('date', lastOfMonth(year, month))
        .order('date', { ascending: true })
        .order('check_in', { ascending: true })

      const sheetData = (rows || []).map(row => {
        const worker  = workers.find(w => w.id === row.worker_id)
        const project = projects.find(p => p.id === row.project_id)
        return {
          'Last Name':      worker?.name      || '',
          'First Name':     worker?.firstname || '',
          'Date':           row.date,
          'Check-in Time':  formatTime(row.check_in),
          'Check-out Time': formatTime(row.check_out),
          'Project Name':   project?.name || '',
          'Location':       row.location_status_in || '',
          'Anomaly':        getAnomaly(row)
        }
      })

      const ws = XLSX.utils.json_to_sheet(sheetData)
      const wb = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(wb, ws, 'Timesheets')
      XLSX.writeFile(wb, `ELTA Projects Tracker_${year}_${String(month).padStart(2, '0')}.xlsx`)
    } finally {
      setExporting(false)
    }
  }

  return (
    <div>
      <div className="mb-6">
        <h2 className="text-xl font-bold text-white">ייצוא</h2>
        <p className="text-sm text-gray-500 mt-0.5">הורד דוח Excel חודשי לצוות שלך</p>
      </div>
      <div className="bg-gray-800 rounded-2xl border border-gray-700 p-6 max-w-sm">
        <div className="space-y-4 mb-6">
          <div>
            <label className="block text-xs text-gray-500 mb-1">חודש</label>
            <select value={month} onChange={e => setMonth(Number(e.target.value))}
              className="w-full bg-gray-900 border border-gray-600 rounded-xl px-3 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500">
              {months.map((m, i) => <option key={i} value={i + 1}>{m}</option>)}
            </select>
          </div>
          <div>
            <label className="block text-xs text-gray-500 mb-1">שנה</label>
            <select value={year} onChange={e => setYear(Number(e.target.value))}
              className="w-full bg-gray-900 border border-gray-600 rounded-xl px-3 py-2.5 text-sm text-white focus:outline-none focus:border-blue-500">
              {[2024, 2025, 2026, 2027].map(y => <option key={y} value={y}>{y}</option>)}
            </select>
          </div>
        </div>
        <button
          onClick={handleExport}
          disabled={exporting}
          className="w-full flex items-center justify-center gap-2 bg-blue-500 hover:bg-blue-600 disabled:opacity-50 text-white font-semibold py-3 rounded-xl transition-colors"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
          </svg>
          {exporting ? 'מייצר…' : `הורד ${months[month - 1]} ${year}`}
        </button>
        <p className="text-xs text-gray-600 mt-3 text-center">
          כולל: שם, תאריך, כניסה/יציאה, פרויקט, מיקום, חריגות
        </p>
      </div>
    </div>
  )
}

// ── MAIN ───────────────────────────────────────────────────────────────────

const TABS = [
  { id: 'dashboard',   label: 'לוח בקרה',   icon: 'M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6' },
  { id: 'live',        label: 'חי',          icon: 'M15 12a3 3 0 11-6 0 3 3 0 016 0z M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z' },
  { id: 'timesheets',  label: 'נוכחות',      icon: 'M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2' },
  { id: 'team',        label: 'צוות',        icon: 'M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z' },
  { id: 'projects',    label: 'פרויקטים',    icon: 'M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4' },
  { id: 'export',      label: 'ייצוא',       icon: 'M12 10v6m0 0l-3-3m3 3l3-3m2 8H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z' },
]

export default function SupervisorPage() {
  const { profile } = useAuth()
  const [tab,      setTab]      = useState('dashboard')
  const [workers,  setWorkers]  = useState([])
  const [projects, setProjects] = useState([])

  const fetchWorkers = useCallback(async () => {
    const { data } = await supabase
      .from('worker_supervisors')
      .select('worker:users!worker_id(id, firstname, name, email)')
      .eq('supervisor_id', profile.id)
    const sorted = (data || [])
      .map(r => r.worker)
      .filter(Boolean)
      .sort((a, b) => a.name.localeCompare(b.name))
    setWorkers(sorted)
  }, [profile.id])

  const fetchProjects = useCallback(async () => {
    const { data } = await supabase
      .from('projects')
      .select('id, name, code')
      .order('name')
    setProjects(data || [])
  }, [])

  useEffect(() => {
    fetchWorkers()
    fetchProjects()
  }, [fetchWorkers, fetchProjects])

  return (
    <AppLayout role="supervisor" tabs={TABS} activeTab={tab} onTabChange={setTab}>

      {tab === 'dashboard'  && <DashboardTab  workers={workers} projects={projects} />}
      {tab === 'live'       && <LiveTab       workers={workers} projects={projects} />}
      {tab === 'timesheets' && <TimesheetsTab workers={workers} projects={projects} />}
      {tab === 'team'       && <TeamTab       workers={workers} projects={projects} onRefresh={fetchWorkers} supervisorId={profile.id} />}
      {tab === 'projects'   && <ProjectsTab   projects={projects} onRefresh={fetchProjects} />}
      {tab === 'export'     && <ExportTab     workers={workers} projects={projects} />}
    </AppLayout>
  )
}
