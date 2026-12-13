import { useState, useEffect, useCallback } from 'react'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import AppLayout from '../components/AppLayout'
import * as XLSX from 'xlsx'

// ── Helpers ────────────────────────────────────────────────────────────────

function formatDate(ts) {
  if (!ts) return '—'
  return new Date(ts).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
}

// ── Stat Card ──────────────────────────────────────────────────────────────

function StatCard({ label, value, color = 'blue' }) {
  const colors = {
    blue: 'text-blue-400',
    green: 'text-green-400',
    purple: 'text-purple-400'
  }
  return (
    <div className="bg-gray-800 rounded-2xl p-5 border border-gray-700">
      <p className="text-xs font-medium text-gray-500 uppercase tracking-wide">{label}</p>
      <p className={`text-3xl font-bold mt-1 ${colors[color]}`}>{value ?? '—'}</p>
    </div>
  )
}

// ── Modal ──────────────────────────────────────────────────────────────────

function Modal({ title, onClose, children }) {
  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <div className="bg-gray-800 rounded-2xl border border-gray-700 w-full max-w-md shadow-2xl">
        <div className="flex items-center justify-between p-6 border-b border-gray-700">
          <h3 className="font-semibold text-white text-lg">{title}</h3>
          <button onClick={onClose} className="text-gray-500 hover:text-white transition-colors">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
        <div className="p-6">{children}</div>
      </div>
    </div>
  )
}

// ── Input ──────────────────────────────────────────────────────────────────

function Input({ label, ...props }) {
  return (
    <div>
      <label className="block text-sm font-medium text-gray-400 mb-1">{label}</label>
      <input
        {...props}
        className="w-full bg-gray-900 border border-gray-600 rounded-xl px-4 py-2.5 text-white placeholder-gray-600 focus:outline-none focus:border-blue-500 transition-colors text-sm"
      />
    </div>
  )
}

// ── Supervisors Tab ────────────────────────────────────────────────────────

function RoleBadge({ role }) {
  if (role === 'supervisor') {
    return (
      <span className="bg-blue-900/40 text-blue-400 text-xs font-medium px-2.5 py-1 rounded-full">
        מנהל
      </span>
    )
  }
  return (
    <span className="bg-gray-700 text-gray-400 text-xs font-medium px-2.5 py-1 rounded-full">
      עובד
    </span>
  )
}

function DeleteUserModal({ user, onConfirm, onCancel, deleting, error }) {
  return (
    <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center z-50 p-4">
      <div className="bg-gray-800 rounded-2xl border border-red-900 w-full max-w-sm shadow-2xl p-6">
        <div className="flex items-center gap-3 mb-4">
          <div className="w-10 h-10 bg-red-900/40 rounded-xl flex items-center justify-center shrink-0">
            <svg className="w-5 h-5 text-red-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
            </svg>
          </div>
          <div>
            <h3 className="font-bold text-white">מחיקת משתמש</h3>
            <p className="text-xs text-red-400">פעולה בלתי הפיכה</p>
          </div>
        </div>
        <p className="text-gray-300 text-sm mb-1">
          למחוק את <span className="text-white font-semibold">{user.firstname} {user.name}</span>?
        </p>
        <p className="text-gray-500 text-xs mb-4">{user.email}</p>
        {error && (
          <div className="bg-red-900/30 border border-red-700 rounded-xl px-3 py-2 text-red-400 text-xs mb-4">
            {error}
          </div>
        )}
        <div className="flex gap-3">
          <button onClick={onCancel} disabled={deleting} className="flex-1 bg-gray-700 hover:bg-gray-600 disabled:opacity-50 text-white font-medium py-3 rounded-xl transition-colors">
            ביטול
          </button>
          <button onClick={onConfirm} disabled={deleting} className="flex-1 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white font-semibold py-3 rounded-xl transition-colors flex items-center justify-center gap-2">
            {deleting
              ? <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
              : 'מחק'}
          </button>
        </div>
      </div>
    </div>
  )
}

function SupervisorsTab() {
  const [users, setUsers] = useState([])
  const [workerCounts, setWorkerCounts] = useState({}) // supervisorId → count
  const [loading, setLoading] = useState(true)
  const [updating, setUpdating] = useState(null)
  const [search, setSearch] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(null)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState('')

  const fetchUsers = useCallback(async () => {
    const [{ data: usersData }, { data: wsData }] = await Promise.all([
      supabase
        .from('users')
        .select('id, email, name, firstname, role, created_at')
        .neq('role', 'admin')
        .order('role', { ascending: true })
        .order('name', { ascending: true }),
      supabase.from('worker_supervisors').select('supervisor_id'),
    ])
    setUsers(usersData || [])
    const counts = {}
    ;(wsData || []).forEach(r => {
      counts[r.supervisor_id] = (counts[r.supervisor_id] || 0) + 1
    })
    setWorkerCounts(counts)
    setLoading(false)
  }, [])

  useEffect(() => { fetchUsers() }, [fetchUsers])

  async function promote(user) {
    setUpdating(user.id)
    await supabase
      .from('users')
      .update({ role: 'supervisor' })
      .eq('id', user.id)
    await fetchUsers()
    setUpdating(null)
  }

  async function demote(user) {
    const workerCount = workerCounts[user.id] || 0
    if (workerCount > 0) {
      if (!confirm(`${user.firstname} ${user.name} מנהל ${workerCount} עובד/ים. הורדה בדרגה תסיר את השיוך שלהם. להמשיך?`)) return
    }
    setUpdating(user.id)
    await Promise.all([
      supabase.from('users').update({ role: 'worker' }).eq('id', user.id),
      supabase.from('worker_supervisors').delete().eq('supervisor_id', user.id),
    ])
    await fetchUsers()
    setUpdating(null)
  }

  async function handleDelete() {
    if (!confirmDelete) return
    setDeleting(true)
    setDeleteError('')
    try {
      const { data, error: fnError } = await supabase.functions.invoke('delete-user', {
        body: { userId: confirmDelete.id },
      })
      if (fnError) {
        let message = fnError.message
        try { const b = await fnError.context?.json?.(); if (b?.error) message = b.error } catch {}
        throw new Error(message)
      }
      if (data?.error) throw new Error(data.error)
      setConfirmDelete(null)
      await fetchUsers()
    } catch (err) {
      setDeleteError(err.message || 'שגיאה במחיקה')
    } finally {
      setDeleting(false)
    }
  }

  const filtered = users.filter(u =>
    `${u.firstname} ${u.name} ${u.email}`.toLowerCase().includes(search.toLowerCase())
  )
  const supervisors = filtered.filter(u => u.role === 'supervisor')
  const workers = filtered.filter(u => u.role === 'worker')

  return (
    <div>
      {confirmDelete && (
        <DeleteUserModal
          user={confirmDelete}
          onConfirm={handleDelete}
          onCancel={() => { setConfirmDelete(null); setDeleteError('') }}
          deleting={deleting}
          error={deleteError}
        />
      )}

      <div className="flex flex-col sm:flex-row sm:items-center gap-4 mb-6">
        <div className="flex-1">
          <h2 className="text-xl font-bold text-white">ניהול משתמשים</h2>
          <p className="text-sm text-gray-500 mt-0.5">ניהול תפקידים ומחיקת חשבונות</p>
        </div>
        <div className="relative">
          <svg className="w-4 h-4 text-gray-500 absolute left-3 top-1/2 -translate-y-1/2" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0" />
          </svg>
          <input
            value={search}
            onChange={e => setSearch(e.target.value)}
            placeholder="חפש לפי שם או אימייל…"
            className="bg-gray-800 border border-gray-700 rounded-xl pl-9 pr-4 py-2 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-blue-500 w-full sm:w-64"
          />
        </div>
      </div>

      {deleteError && (
        <div className="bg-red-900/30 border border-red-700 rounded-xl px-4 py-3 text-red-400 text-sm mb-4">
          {deleteError}
        </div>
      )}

      {loading ? (
        <div className="flex justify-center py-12">
          <div className="w-6 h-6 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
        </div>
      ) : (
        <div className="space-y-6">
          {/* Supervisors section */}
          <div>
            <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">
              מנהלים ({supervisors.length})
            </h3>
            {supervisors.length === 0 ? (
              <div className="bg-gray-800 rounded-2xl p-6 text-center border border-gray-700 text-gray-500 text-sm">
                אין מנהלים עדיין — קדם עובד למטה
              </div>
            ) : (
              <div className="space-y-2">
                {supervisors.map(sup => {
                  const count = workerCounts[sup.id] || 0
                  return (
                    <div key={sup.id} className="bg-gray-800 rounded-2xl border border-gray-700 px-4 py-3 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-medium text-white truncate">{sup.firstname} {sup.name}</p>
                        <p className="text-xs text-gray-500 truncate">{sup.email}</p>
                        <span className="inline-block mt-1 bg-blue-900/40 text-blue-400 text-xs font-medium px-2 py-0.5 rounded-full">
                          {count} עובד{count !== 1 ? 'ים' : ''}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          onClick={() => demote(sup)}
                          disabled={updating === sup.id}
                          className="text-xs text-gray-500 hover:text-red-400 disabled:opacity-40 border border-gray-700 hover:border-red-800 px-3 py-1.5 rounded-lg transition-colors whitespace-nowrap"
                        >
                          {updating === sup.id ? '…' : 'הסר תפקיד מנהל'}
                        </button>
                        <button
                          onClick={() => setConfirmDelete(sup)}
                          className="text-gray-600 hover:text-red-400 transition-colors p-1.5"
                          title="מחק משתמש"
                        >
                          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                          </svg>
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          {/* Workers section */}
          <div>
            <h3 className="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-3">
              חשבונות נוספים ({workers.length})
            </h3>
            {workers.length === 0 ? (
              <div className="bg-gray-800 rounded-2xl p-6 text-center border border-gray-700 text-gray-500 text-sm">
                לא נמצאו חשבונות נוספים
              </div>
            ) : (
              <div className="space-y-2">
                {workers.map(user => (
                  <div key={user.id} className="bg-gray-800 rounded-2xl border border-gray-700 px-4 py-3 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-medium text-white truncate">
                        {user.firstname || user.name ? `${user.firstname} ${user.name}`.trim() : '—'}
                      </p>
                      <p className="text-xs text-gray-500 truncate">{user.email}</p>
                      <span className="inline-block mt-1"><RoleBadge role={user.role} /></span>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        onClick={() => promote(user)}
                        disabled={updating === user.id}
                        className="text-xs text-blue-400 hover:text-blue-300 disabled:opacity-40 border border-blue-900 hover:border-blue-700 px-3 py-1.5 rounded-lg transition-colors whitespace-nowrap"
                      >
                        {updating === user.id ? '…' : 'הפוך למנהל'}
                      </button>
                      <button
                        onClick={() => setConfirmDelete(user)}
                        className="text-gray-600 hover:text-red-400 transition-colors p-1.5"
                        title="מחק משתמש"
                      >
                        <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                        </svg>
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

// ── Projects Tab ───────────────────────────────────────────────────────────

function ProjectsTab() {
  const { profile } = useAuth()
  const [projects, setProjects] = useState([])
  const [loading, setLoading] = useState(true)
  const [form, setForm] = useState({ name: '', code: '' })
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [deleting, setDeleting] = useState(null)

  const fetchProjects = useCallback(async () => {
    const { data } = await supabase
      .from('projects')
      .select('id, name, code, created_at, created_by, users(firstname, name)')
      .order('created_at', { ascending: false })
    setProjects(data || [])
    setLoading(false)
  }, [])

  useEffect(() => { fetchProjects() }, [fetchProjects])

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
      await fetchProjects()
    } catch (err) {
      setError(err.message)
    } finally {
      setSubmitting(false)
    }
  }

  async function handleDelete(project) {
    if (!confirm(`למחוק את הפרויקט "${project.name}"? לא ניתן לבטל פעולה זו.`)) return
    setDeleting(project.id)
    const { error: dbErr } = await supabase.from('projects').delete().eq('id', project.id)
    if (dbErr) alert(dbErr.message)
    else await fetchProjects()
    setDeleting(null)
  }

  return (
    <div>
      <div className="mb-6">
        <h2 className="text-xl font-bold text-white">פרויקטים</h2>
        <p className="text-sm text-gray-500 mt-0.5">צור ונהל פרויקטי עבודה</p>
      </div>

      {/* Create form */}
      <div className="bg-gray-800 rounded-2xl border border-gray-700 p-5 mb-6">
        <h3 className="font-medium text-white mb-4">פרויקט חדש</h3>
        <form onSubmit={handleCreate} className="flex flex-col sm:flex-row gap-3 sm:items-end">
          <div className="flex-1">
            <Input
              label="שם הפרויקט"
              required
              value={form.name}
              onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
              placeholder="בניין א — עבודות יסוד"
            />
          </div>
          <div className="sm:w-36">
            <Input
              label="קוד"
              required
              value={form.code}
              onChange={e => setForm(f => ({ ...f, code: e.target.value }))}
              placeholder="PROJ-001"
            />
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="w-full sm:w-auto bg-blue-500 hover:bg-blue-600 disabled:opacity-50 text-white font-semibold px-5 py-2.5 rounded-xl transition-colors text-sm whitespace-nowrap"
          >
            {submitting ? 'מוסיף…' : 'הוסף פרויקט'}
          </button>
        </form>
        {error && (
          <p className="text-red-400 text-sm mt-3">{error}</p>
        )}
      </div>

      {/* Projects list */}
      {loading ? (
        <div className="flex justify-center py-12">
          <div className="w-6 h-6 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
        </div>
      ) : projects.length === 0 ? (
        <div className="bg-gray-800 rounded-2xl p-12 text-center border border-gray-700">
          <p className="text-gray-500">אין פרויקטים עדיין.</p>
        </div>
      ) : (
        <div className="space-y-2">
          {projects.map(proj => (
            <div key={proj.id} className="bg-gray-800 rounded-2xl border border-gray-700 px-4 py-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="font-medium text-white truncate">{proj.name}</p>
                <div className="flex items-center gap-2 mt-1 flex-wrap">
                  <span className="font-mono text-xs bg-gray-700 text-gray-300 px-2 py-0.5 rounded-lg">{proj.code}</span>
                  <span className="text-xs text-gray-500">{proj.users ? `${proj.users.firstname} ${proj.users.name}` : 'מנהל'}</span>
                  <span className="text-xs text-gray-600">{formatDate(proj.created_at)}</span>
                </div>
              </div>
              <button
                onClick={() => handleDelete(proj)}
                disabled={deleting === proj.id}
                className="shrink-0 text-gray-600 hover:text-red-400 disabled:opacity-40 transition-colors"
                title="מחק פרויקט"
              >
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}
                    d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                </svg>
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ── Week Chart ─────────────────────────────────────────────────────────────

function WeekChart({ data }) {
  const max = Math.max(...data.map(d => d.hours), 1)
  const days = ['א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ש']
  return (
    <div>
      <div className="flex items-end gap-2 h-32">
        {data.map((d, i) => {
          const heightPct = max > 0 ? (d.hours / max) * 100 : 0
          const date = new Date(d.date)
          const dayLabel = days[date.getDay()]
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

// ── Overview Tab ───────────────────────────────────────────────────────────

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
          <div className="absolute top-full mt-1 bg-gray-800 border border-gray-600 rounded-xl shadow-2xl z-20 min-w-[180px] max-h-64 overflow-y-auto py-1 left-0">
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

function OverviewTab() {
  const { profile } = useAuth()
  const [stats,             setStats]             = useState({})
  const [rawWeekRows,       setRawWeekRows]       = useState([])
  const [weekData,          setWeekData]          = useState([])
  const [allWorkers,        setAllWorkers]        = useState([])
  const [selectedWorkerIds, setSelectedWorkerIds] = useState(null)
  const [loading,           setLoading]           = useState(true)
  const [exporting,         setExporting]         = useState(false)

  useEffect(() => {
    async function load() {
      const today = new Date().toISOString().slice(0, 10)
      const last7 = Array.from({ length: 7 }, (_, i) => {
        const d = new Date(); d.setDate(d.getDate() - (6 - i))
        return d.toISOString().slice(0, 10)
      })

      const [
        { count: supervisors }, { count: workersCount }, { count: projects }, { count: active },
        { data: timesheets }, { data: workers }
      ] = await Promise.all([
        supabase.from('users').select('*', { count: 'exact', head: true }).eq('role', 'supervisor'),
        supabase.from('users').select('*', { count: 'exact', head: true }).eq('role', 'worker'),
        supabase.from('projects').select('*', { count: 'exact', head: true }),
        supabase.from('timesheets').select('*', { count: 'exact', head: true }).eq('date', today).is('check_out', null).not('check_in', 'is', null),
        supabase.from('timesheets').select('worker_id, date, check_in, check_out').gte('date', last7[0]).lte('date', last7[6]).not('check_out', 'is', null),
        supabase.from('users').select('id, firstname, name').eq('role', 'worker').order('name')
      ])

      setStats({ supervisors, workers: workersCount, projects, active })
      setRawWeekRows(timesheets || [])
      setAllWorkers(workers || [])
      setLoading(false)
    }
    load()
  }, [])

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
      if (t.check_in && t.check_out)
        hoursByDate[t.date] = (hoursByDate[t.date] || 0) + (new Date(t.check_out) - new Date(t.check_in)) / 3600000
    })
    setWeekData(
      last7
        .map(date => ({ date, hours: Math.round((hoursByDate[date] || 0) * 10) / 10 }))
        .sort((a, b) => new Date(a.date).getDay() - new Date(b.date).getDay())
    )
  }, [rawWeekRows, selectedWorkerIds])

  async function handleExport() {
    setExporting(true)
    try {
      const [{ data: timesheets }, { data: users }, { data: projects }] = await Promise.all([
        supabase.from('timesheets').select('*').order('date', { ascending: false }),
        supabase.from('users').select('id, name, firstname, email, role'),
        supabase.from('projects').select('id, name, code')
      ])

      const rows = (timesheets || []).map(t => {
        const worker = (users || []).find(u => u.id === t.worker_id)
        const project = (projects || []).find(p => p.id === t.project_id)
        const duration = t.check_in && t.check_out
          ? ((new Date(t.check_out) - new Date(t.check_in)) / 3600000).toFixed(2)
          : ''
        return {
          'Date': t.date,
          'First Name': worker?.firstname || '',
          'Last Name': worker?.name || '',
          'Email': worker?.email || '',
          'Project': project?.name || '',
          'Code': project?.code || '',
          'Check-in': t.check_in ? new Date(t.check_in).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '',
          'Check-out': t.check_out ? new Date(t.check_out).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '',
          'Hours': duration,
          'Location': t.location_status_in || ''
        }
      })

      const ws = XLSX.utils.json_to_sheet(rows)
      const wb = XLSX.utils.book_new()
      XLSX.utils.book_append_sheet(wb, ws, 'All Timesheets')
      XLSX.writeFile(wb, `ELTA_Export_${new Date().toISOString().slice(0, 10)}.xlsx`)
    } finally {
      setExporting(false)
    }
  }

  if (loading) return (
    <div className="flex justify-center py-12">
      <div className="w-6 h-6 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
    </div>
  )

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-lg font-semibold text-orange-400">שלום {profile?.firstname}</p>
          <h2 className="text-xl font-bold text-white">סקירה כללית</h2>
          <p className="text-sm text-gray-500 mt-0.5">סיכום פלטפורמה</p>
        </div>
        <button
          onClick={handleExport}
          disabled={exporting}
          className="flex items-center gap-2 bg-blue-500 hover:bg-blue-600 disabled:opacity-50 text-white font-semibold px-4 py-2.5 rounded-xl transition-colors text-sm"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
          </svg>
          {exporting ? 'מייצא…' : 'ייצוא Excel'}
        </button>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="מנהלים" value={stats.supervisors} color="blue" />
        <StatCard label="עובדים" value={stats.workers} color="purple" />
        <StatCard label="פרויקטים" value={stats.projects} color="blue" />
        <StatCard label="פעילים כעת" value={stats.active} color="green" />
      </div>

      <div className="bg-gray-800 border border-gray-700 rounded-2xl p-5">
        <div className="flex items-center justify-between mb-4">
          <h3 className="text-sm font-semibold text-gray-400 uppercase tracking-wide">שעות עבודה — 7 ימים אחרונים</h3>
          <WorkerSelector workers={allWorkers} selectedIds={selectedWorkerIds} onChange={setSelectedWorkerIds} />
        </div>
        <WeekChart data={weekData} />
      </div>
    </div>
  )
}

// ── TIMESHEETS TAB (admin) ─────────────────────────────────────────────────

function localToday() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`
}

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

function AdminTimesheetsTab() {
  const now = new Date()
  const [filters, setFilters] = useState({
    from: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`,
    to:   localToday(),
    workerId: '', projectId: ''
  })
  const [rows,      setRows]      = useState([])
  const [workers,   setWorkers]   = useState([])
  const [projects,  setProjects]  = useState([])
  const [loading,   setLoading]   = useState(false)
  const [editRow,   setEditRow]   = useState(null)
  const [showAdd,   setShowAdd]   = useState(false)
  const [addDate,   setAddDate]   = useState(null)
  const [viewMode,  setViewMode]  = useState('table')

  useEffect(() => {
    supabase.from('users').select('id,firstname,name').neq('role','admin').order('name')
      .then(({ data }) => setWorkers(data || []))
    supabase.from('projects').select('id,name').order('name')
      .then(({ data }) => setProjects(data || []))
  }, [])

  const fetchTimesheets = useCallback(async () => {
    setLoading(true)
    let q = supabase.from('timesheets').select('*')
      .gte('date', filters.from).lte('date', filters.to)
      .order('date', { ascending: false }).order('check_in', { ascending: false })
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

  function setF(k) { return v => setFilters(f => ({ ...f, [k]: v })) }

  function formatDate(d) {
    if (!d) return '—'
    return new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
  }
  function formatTime(ts) {
    if (!ts) return '—'
    return new Date(ts).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
  }
  function getDuration(ci, co) {
    if (!ci || !co) return null
    return new Date(co) - new Date(ci)
  }
  function formatElapsed(ms) {
    if (!ms || ms < 0) return '—'
    const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000)
    return `${h}:${String(m).padStart(2, '0')}`
  }
  function getAnomaly(row) {
    if (!row.check_in) return 'MISSING CHECK-IN'
    if (!row.check_out) return 'MISSING CHECK-OUT'
    if ((new Date(row.check_out) - new Date(row.check_in)) / 3600000 > 13) return 'OVERTIME'
    return null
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
          <p className="text-sm text-gray-500 mt-0.5">צפה ותקן רשומות נוכחות</p>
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
        <div className="ml-auto text-xs text-gray-500 self-end pb-2">{rows.length} רשומות</div>
      </div>
      {loading ? (
        <div className="flex justify-center py-12"><div className="w-6 h-6 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" /></div>
      ) : viewMode === 'calendar' ? (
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
                {['עובד','תאריך','פרויקט','כניסה','יציאה','משך','חריגה',''].map(h => (
                  <th key={h} className="text-left text-xs font-medium text-gray-500 uppercase tracking-wide px-4 py-3">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-700">
              {rows.length === 0 ? (
                <tr><td colSpan={8} className="px-4 py-10 text-center text-gray-600">לא נמצאו רשומות</td></tr>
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
                    <td className="px-4 py-3">
                      {anomaly && (
                        <span className="text-xs font-medium px-2 py-0.5 rounded-full bg-red-900/40 text-red-400">{anomaly}</span>
                      )}
                    </td>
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

// ── Main ───────────────────────────────────────────────────────────────────

const TABS = [
  { id: 'overview',    label: 'סקירה',      icon: 'M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6' },
  { id: 'supervisors', label: 'מנהלים',     icon: 'M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z' },
  { id: 'timesheets',  label: 'נוכחות',     icon: 'M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4' },
  { id: 'projects',    label: 'פרויקטים',   icon: 'M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4' }
]

export default function AdminPage() {
  const [tab, setTab] = useState('overview')

  return (
    <AppLayout role="admin" tabs={TABS} activeTab={tab} onTabChange={setTab}>
      {tab === 'overview'    && <OverviewTab />}
      {tab === 'supervisors' && <SupervisorsTab />}
      {tab === 'timesheets'  && <AdminTimesheetsTab />}
      {tab === 'projects'    && <ProjectsTab />}
    </AppLayout>
  )
}
