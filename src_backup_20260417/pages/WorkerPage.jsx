import { useState, useEffect, useRef, useCallback } from 'react'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import { checkGeofence } from '../lib/geofence'

// ── Helpers ────────────────────────────────────────────────────────────────

function formatElapsed(ms) {
  const s = Math.floor(ms / 1000)
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = s % 60
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
}

function formatDuration(checkIn, checkOut) {
  if (!checkIn || !checkOut) return '—'
  const ms = new Date(checkOut) - new Date(checkIn)
  return formatElapsed(ms)
}

function formatTime(ts) {
  if (!ts) return '—'
  return new Date(ts).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
}

function today() {
  return new Date().toISOString().slice(0, 10)
}

// ── Toast ──────────────────────────────────────────────────────────────────

function Toast({ message, type = 'success', onDone }) {
  useEffect(() => {
    const t = setTimeout(onDone, 3000)
    return () => clearTimeout(t)
  }, [onDone])
  return (
    <div className={`fixed bottom-8 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2.5 px-5 py-3 rounded-2xl shadow-2xl text-sm font-semibold transition-all ${
      type === 'success' ? 'bg-green-600 text-white' : 'bg-red-600 text-white'
    }`}>
      {type === 'success'
        ? <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={3} d="M5 13l4 4L19 7" /></svg>
        : <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" /></svg>
      }
      {message}
    </div>
  )
}

// ── Confirm Modal ──────────────────────────────────────────────────────────

function ConfirmClockOut({ project, onConfirm, onCancel }) {
  return (
    <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-end justify-center z-50 p-4">
      <div className="bg-gray-800 rounded-2xl border border-gray-700 w-full max-w-sm shadow-2xl p-6 mb-2">
        <h3 className="font-bold text-white text-lg mb-1">אישור יציאה</h3>
        <p className="text-gray-400 text-sm mb-6">
          לרשום יציאה מהפרויקט <span className="text-white font-semibold">{project.name}</span>?
        </p>
        <div className="flex gap-3">
          <button onClick={onCancel} className="flex-1 bg-gray-700 hover:bg-gray-600 text-white font-medium py-3 rounded-xl transition-colors">
            ביטול
          </button>
          <button onClick={onConfirm} className="flex-1 bg-red-600 hover:bg-red-700 text-white font-semibold py-3 rounded-xl transition-colors">
            יציאה
          </button>
        </div>
      </div>
    </div>
  )
}

// ── GPS Badge (header, compact) ────────────────────────────────────────────

function GPSBadge({ gps }) {
  if (gps.status === 'loading') {
    return (
      <span className="flex items-center gap-1.5 text-xs font-medium text-gray-400 bg-gray-800 px-3 py-1.5 rounded-full">
        <span className="w-2 h-2 bg-gray-500 rounded-full animate-pulse" />
        מאתר מיקום…
      </span>
    )
  }
  if (gps.status === 'error') {
    return (
      <span className="flex items-center gap-1.5 text-xs font-medium text-red-400 bg-red-900/30 px-3 py-1.5 rounded-full">
        <span className="w-2 h-2 bg-red-500 rounded-full" />
        GPS לא זמין
      </span>
    )
  }
  const inZone = gps.zone === 'IN ZONE'
  return (
    <span className={`flex items-center gap-1.5 text-xs font-medium px-3 py-1.5 rounded-full ${
      inZone ? 'text-green-400 bg-green-900/30' : 'text-red-400 bg-red-900/30'
    }`}>
      <span className={`w-2 h-2 rounded-full ${inZone ? 'bg-green-500' : 'bg-red-500 animate-pulse'}`} />
      {gps.zone}
    </span>
  )
}

// ── GPS Banner (content area, large) ──────────────────────────────────────

function GPSBanner({ gps }) {
  if (gps.status === 'loading') {
    return (
      <div className="bg-gray-800 border border-gray-700 rounded-2xl px-4 py-4 flex items-center gap-3">
        <span className="w-3 h-3 bg-gray-500 rounded-full animate-pulse shrink-0" />
        <div>
          <p className="text-xs text-gray-500 font-medium uppercase tracking-wide">מיקום GPS</p>
          <p className="text-white font-semibold text-sm mt-0.5">מאתר מיקום…</p>
        </div>
      </div>
    )
  }
  if (gps.status === 'error') {
    return (
      <div className="bg-red-900/20 border border-red-800 rounded-2xl px-4 py-4 flex items-center gap-3">
        <span className="w-3 h-3 bg-red-500 rounded-full shrink-0" />
        <div>
          <p className="text-xs text-red-400 font-medium uppercase tracking-wide">מיקום GPS</p>
          <p className="text-white font-semibold text-sm mt-0.5">GPS לא זמין — אנא הפעל שירותי מיקום</p>
        </div>
      </div>
    )
  }
  const inZone = gps.zone === 'IN ZONE'
  return (
    <div className={`rounded-2xl px-4 py-4 flex items-center gap-3 border ${
      inZone ? 'bg-green-900/20 border-green-800' : 'bg-red-900/20 border-red-800'
    }`}>
      <span className={`w-3 h-3 rounded-full shrink-0 ${inZone ? 'bg-green-500' : 'bg-red-500 animate-pulse'}`} />
      <div>
        <p className={`text-xs font-medium uppercase tracking-wide ${inZone ? 'text-green-400' : 'text-red-400'}`}>מיקום GPS</p>
        <p className="text-white font-bold text-base mt-0.5">{inZone ? 'באזור העבודה' : 'מחוץ לאזור העבודה'}</p>
      </div>
      {!inZone && (
        <span className="ml-auto text-xs text-red-400 font-medium">לא ניתן לבצע צ׳ק-אין</span>
      )}
    </div>
  )
}

// ── Project Card ───────────────────────────────────────────────────────────

function ProjectCard({ project, session, now, onClockIn, onRequestClockOut, processing }) {
  const isProcessing = processing.has(project.id)

  return (
    <div className={`rounded-2xl p-4 border transition-all ${
      session
        ? 'bg-gray-800 border-green-600 shadow-lg shadow-green-900/30 ring-1 ring-green-600/40'
        : 'bg-gray-800 border-gray-700'
    }`}>
      <div className="flex items-start justify-between mb-3">
        <div>
          <p className="font-semibold text-white">{project.name}</p>
          <p className="text-xs text-gray-500 mt-0.5">#{project.code}</p>
        </div>
        {session && (
          <span className="flex items-center gap-1 text-xs font-medium text-green-400 bg-green-900/30 px-2 py-1 rounded-full">
            <span className="w-1.5 h-1.5 bg-green-400 rounded-full animate-pulse" />
            פעיל
          </span>
        )}
      </div>

      {session ? (
        <div className="space-y-3">
          <div className="bg-gray-900 rounded-xl p-3 text-center">
            <p className="text-xs text-gray-500 mb-1">זמן שחלף</p>
            <p className="text-2xl font-mono font-bold text-white tracking-wider">
              {formatElapsed(now - new Date(session.check_in).getTime())}
            </p>
            <p className="text-xs text-gray-500 mt-1">
              מאז {formatTime(session.check_in)}
              {session.location_status_in && (
                <span className={`ml-2 ${session.location_status_in === 'IN ZONE' ? 'text-green-500' : 'text-red-500'}`}>
                  · {session.location_status_in}
                </span>
              )}
            </p>
          </div>
          <button
            onClick={() => onRequestClockOut(session, project)}
            disabled={isProcessing}
            className="w-full bg-red-600 hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold rounded-xl py-3 transition-colors"
          >
            {isProcessing ? 'מתנתק…' : 'יציאה'}
          </button>
        </div>
      ) : (
        <button
          onClick={() => onClockIn(project)}
          disabled={isProcessing}
          className="w-full bg-blue-500 hover:bg-blue-600 disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold rounded-xl py-3 transition-colors"
        >
          {isProcessing ? 'מתחבר…' : 'כניסה'}
        </button>
      )}
    </div>
  )
}

// ── Main Page ──────────────────────────────────────────────────────────────

export default function WorkerPage() {
  const { profile, logout } = useAuth()
  const [projects, setProjects] = useState([])
  const [activeSessions, setActiveSessions] = useState([])
  const [completedToday, setCompletedToday] = useState([])
  const [gps, setGps] = useState({ status: 'loading', lat: null, lng: null, zone: null })
  const [processing, setProcessing] = useState(new Set())
  const [now, setNow] = useState(Date.now())
  const [error, setError] = useState('')
  const [toast, setToast] = useState(null)
  const [confirmData, setConfirmData] = useState(null)
  const watchId = useRef(null)

  useEffect(() => { window.scrollTo(0, 0) }, [])

  // Tick every second for elapsed timers
  useEffect(() => {
    const iv = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(iv)
  }, [])

  // Fetch assigned projects
  const fetchProjects = useCallback(async () => {
    const { data } = await supabase
      .from('worker_projects')
      .select('project_id, projects(id, name, code)')
      .eq('worker_id', profile.id)
    if (data) setProjects(data.map(row => row.projects))
  }, [profile.id])

  // Fetch today's timesheets
  const fetchTimesheets = useCallback(async () => {
    const { data } = await supabase
      .from('timesheets')
      .select('*')
      .eq('worker_id', profile.id)
      .eq('date', today())
      .order('check_in', { ascending: true })

    if (data) {
      setActiveSessions(data.filter(t => t.check_in && !t.check_out))
      setCompletedToday(data.filter(t => t.check_in && t.check_out))
    }
  }, [profile.id])

  useEffect(() => {
    fetchProjects()
    fetchTimesheets()
  }, [fetchProjects, fetchTimesheets])

  // Realtime subscription for timesheets
  useEffect(() => {
    const channel = supabase
      .channel('worker-timesheets')
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'timesheets',
        filter: `worker_id=eq.${profile.id}`
      }, () => fetchTimesheets())
      .subscribe()
    return () => supabase.removeChannel(channel)
  }, [profile.id, fetchTimesheets])

  // GPS watch
  useEffect(() => {
    if (!navigator.geolocation) {
      setGps({ status: 'error', lat: null, lng: null, zone: null })
      return
    }
    watchId.current = navigator.geolocation.watchPosition(
      pos => {
        const lat = pos.coords.latitude
        const lng = pos.coords.longitude
        const zone = checkGeofence(lat, lng)
        setGps({ status: 'ok', lat, lng, zone })
      },
      () => setGps({ status: 'error', lat: null, lng: null, zone: null }),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 5000 }
    )
    return () => navigator.geolocation.clearWatch(watchId.current)
  }, [])

  function addProcessing(id) {
    setProcessing(prev => new Set([...prev, id]))
  }
  function removeProcessing(id) {
    setProcessing(prev => { const s = new Set(prev); s.delete(id); return s })
  }

  async function getGpsNow() {
    return new Promise((resolve, reject) => {
      navigator.geolocation.getCurrentPosition(
        pos => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
        reject,
        { enableHighAccuracy: true, timeout: 8000 }
      )
    })
  }

  async function handleClockIn(project) {
    setError('')
    if (activeSessions.length > 0) {
      const activeProject = activeSessions[0]
      setError(`כבר מחובר לפרויקט אחר. יש לצאת תחילה לפני כניסה לפרויקט חדש.`)
      return
    }
    addProcessing(project.id)
    try {
      let lat, lng, zone
      try {
        const pos = await getGpsNow()
        lat = pos.lat
        lng = pos.lng
        zone = checkGeofence(lat, lng)
      } catch {
        removeProcessing(project.id)
        setError('לא ניתן לקבל מיקום GPS. אנא הפעל שירותי מיקום.')
        return
      }

      if (zone === 'OUT OF ZONE') {
        removeProcessing(project.id)
        setError('אינך באזור העבודה המורשה')
        return
      }

      const { error: dbErr } = await supabase.from('timesheets').insert({
        worker_id: profile.id,
        project_id: project.id,
        check_in: new Date().toISOString(),
        latitude_in: lat,
        longitude_in: lng,
        location_status_in: zone,
        date: today()
      })

      if (dbErr) throw dbErr
      await fetchTimesheets()
      setToast({ message: `כניסה נרשמה — ${project.name}`, type: 'success' })
    } catch (err) {
      setError(err.message || 'הכניסה נכשלה')
    } finally {
      removeProcessing(project.id)
    }
  }

  function handleRequestClockOut(session, project) {
    setConfirmData({ session, project })
  }

  async function handleClockOut(session, project) {
    setConfirmData(null)
    setError('')
    addProcessing(project.id)
    try {
      let lat, lng, zone
      try {
        const pos = await getGpsNow()
        lat = pos.lat
        lng = pos.lng
        zone = checkGeofence(lat, lng)
      } catch {
        removeProcessing(project.id)
        setError('לא ניתן לקבל מיקום GPS. אנא הפעל שירותי מיקום.')
        return
      }

      if (zone === 'OUT OF ZONE') {
        removeProcessing(project.id)
        setError('אינך באזור העבודה המורשה')
        return
      }

      const { error: dbErr } = await supabase
        .from('timesheets')
        .update({
          check_out: new Date().toISOString(),
          latitude_out: lat,
          longitude_out: lng,
          location_status_out: zone
        })
        .eq('id', session.id)

      if (dbErr) throw dbErr
      await fetchTimesheets()
      setToast({ message: `יציאה נרשמה — ${project.name}`, type: 'success' })
    } catch (err) {
      setError(err.message || 'היציאה נכשלה')
    } finally {
      removeProcessing(project.id)
    }
  }

  const totalHoursToday = completedToday.reduce((acc, t) => {
    if (t.check_in && t.check_out) {
      return acc + (new Date(t.check_out) - new Date(t.check_in))
    }
    return acc
  }, 0)

  const dateStr = new Date().toLocaleDateString('he-IL', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
  })

  return (
    <div className="min-h-screen bg-gray-900 text-white pb-8">
      {/* Toast */}
      {toast && <Toast message={toast.message} type={toast.type} onDone={() => setToast(null)} />}

      {/* Confirm modal */}
      {confirmData && (
        <ConfirmClockOut
          project={confirmData.project}
          onConfirm={() => handleClockOut(confirmData.session, confirmData.project)}
          onCancel={() => setConfirmData(null)}
        />
      )}

      {/* Header */}
      <div className="bg-gray-900 border-b border-gray-800 px-4 py-3 sticky top-0 z-10">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <img src="/logo.jfif" alt="ELTA" className="w-8 h-8 rounded-lg object-cover shrink-0" />
            <span className="font-bold text-sm hidden sm:block">ELTA Projects Tracker</span>
          </div>
          <div className="flex items-center gap-3">
            <GPSBadge gps={gps} />
            <button onClick={logout} className="text-gray-500 hover:text-white transition-colors">
              <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                  d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1" />
              </svg>
            </button>
          </div>
        </div>
      </div>

      <div className="px-4 pt-5 space-y-6">
        {/* Worker info */}
        <div>
          <p className="text-gray-400 text-sm">{dateStr}</p>
          <h1 className="text-2xl font-bold mt-0.5">
            שלום {profile?.firstname}
          </h1>
        </div>

        {/* GPS Banner — prominent */}
        <GPSBanner gps={gps} />

        {/* Error banner */}
        {error && (
          <div className="bg-red-900/40 border border-red-700 rounded-2xl px-4 py-3 flex items-start gap-3">
            <svg className="w-5 h-5 text-red-400 mt-0.5 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z" />
            </svg>
            <div className="flex-1">
              <p className="text-red-300 text-sm">{error}</p>
            </div>
            <button onClick={() => setError('')} className="text-red-500 hover:text-red-300">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        )}

        {/* Active sessions summary */}
        {activeSessions.length > 0 && (
          <div className="bg-green-900/20 border border-green-800 rounded-2xl p-4">
            <p className="text-xs font-medium text-green-400 uppercase tracking-wide mb-1">
              בעבודה כעת
            </p>
            <p className="text-sm text-green-300">
              {activeSessions.length} פעילות{activeSessions.length > 1 ? ' פעילות' : ''}
            </p>
          </div>
        )}

        {/* Projects */}
        <div>
          <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">
            הפרויקטים שלי
          </h2>
          {projects.length === 0 ? (
            <div className="bg-gray-800 rounded-2xl p-6 text-center text-gray-500 text-sm">
              אין פרויקטים שהוקצו עדיין
            </div>
          ) : (
            <div className="space-y-3">
              {projects.map(project => {
                const session = activeSessions.find(s => s.project_id === project.id) || null
                return (
                  <ProjectCard
                    key={project.id}
                    project={project}
                    session={session}
                    now={now}
                    onClockIn={handleClockIn}
                    onRequestClockOut={handleRequestClockOut}
                    processing={processing}
                  />
                )
              })}
            </div>
          )}
        </div>

        {/* Today's summary */}
        <div>
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-xs font-semibold text-gray-500 uppercase tracking-wide">
              סיכום היום
            </h2>
            {totalHoursToday > 0 && (
              <span className="text-xs text-blue-400 font-medium">
                סה״כ: {formatElapsed(totalHoursToday)}
              </span>
            )}
          </div>

          {completedToday.length === 0 ? (
            <div className="bg-gray-800 rounded-2xl p-6 text-center text-gray-500 text-sm">
              אין פעילויות שהושלמו היום
            </div>
          ) : (
            <div className="bg-gray-800 rounded-2xl divide-y divide-gray-700 overflow-hidden">
              {completedToday.map(t => {
                const proj = projects.find(p => p.id === t.project_id)
                return (
                  <div key={t.id} className="px-4 py-3 flex items-center justify-between">
                    <div>
                      <p className="text-sm font-medium text-white">
                        {proj?.name || 'פרויקט לא ידוע'}
                      </p>
                      <p className="text-xs text-gray-500 mt-0.5">
                        {formatTime(t.check_in)} → {formatTime(t.check_out)}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-sm font-mono text-blue-400">
                        {formatDuration(t.check_in, t.check_out)}
                      </p>
                      <p className={`text-xs mt-0.5 ${t.location_status_in === 'IN ZONE' ? 'text-green-500' : 'text-red-500'}`}>
                        {t.location_status_in}
                      </p>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
