import { useState, useEffect, useCallback } from 'react'
import { useAuth } from '../context/AuthContext'
import { useLanguage } from '../context/LanguageContext'
import { supabase } from '../lib/supabase'
import AppLayout from '../components/AppLayout'
import { fetchHolidayRows, fetchHebcalSuggestions } from '../lib/holidays'
import * as XLSX from 'xlsx'

// ── Design tokens ───────────────────────────────────────────────────────────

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
  errorBg:     'oklch(0.96 0.02 15)',
  errorBorder: 'oklch(0.78 0.12 15)',
  errorText:   'oklch(0.38 0.18 15)',
  green:       'oklch(0.32 0.17 155)',
  greenBg:     'oklch(0.95 0.03 155)',
  greenBorder: 'oklch(0.78 0.10 155)',
}

const inputStyle = {
  width: '100%', boxSizing: 'border-box',
  background: 'oklch(0.97 0.005 240)',
  border: `1px solid ${C.border}`,
  borderRadius: 7, padding: '9px 12px',
  color: C.textPrimary, fontSize: 13,
  fontFamily: 'inherit', outline: 'none',
}
const labelStyle = {
  fontSize: 12, fontWeight: 500, color: C.textMuted,
  display: 'block', marginBottom: 5,
}
const thStyle = {
  textAlign: 'right', fontSize: 11, fontWeight: 600,
  color: C.textDim, textTransform: 'uppercase',
  letterSpacing: '0.06em', padding: '10px 14px',
  borderBottom: `1px solid ${C.border}`, whiteSpace: 'nowrap',
}
const tdStyle = {
  padding: '11px 14px', fontSize: 13, color: C.textMuted,
  borderBottom: `1px solid ${C.border}`, whiteSpace: 'nowrap',
}

// ── Helpers ─────────────────────────────────────────────────────────────────

function localToday() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`
}
function formatDate(ts) {
  if (!ts) return '—'
  return new Date(ts).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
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
function addDays(dateStr, n) {
  const d = new Date(dateStr + 'T00:00')
  d.setDate(d.getDate() + n)
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`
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
  if (row.is_anomaly) return 'ANOMALY'
  if (!row.check_in) return 'MISSING CHECK-IN'
  if (!row.check_out) return 'MISSING CHECK-OUT'
  if ((new Date(row.check_out) - new Date(row.check_in)) / 3600000 > 13) return 'OVERTIME'
  return null
}

// ── Shared UI components ────────────────────────────────────────────────────

function Spinner() {
  return (
    <div style={{ display: 'flex', justifyContent: 'center', padding: '48px 0' }}>
      <div style={{
        width: 22, height: 22, borderRadius: '50%',
        border: `2px solid ${C.accent}`, borderTopColor: 'transparent',
        animation: 'spin 0.7s linear infinite',
      }} />
    </div>
  )
}

function PrimaryBtn({ onClick, disabled, children, style }) {
  const [hov, setHov] = useState(false)
  return (
    <button
      onClick={onClick} disabled={disabled}
      onMouseEnter={() => setHov(true)} onMouseLeave={() => setHov(false)}
      style={{
        background: hov && !disabled ? C.accentHov : C.accent,
        color: 'oklch(0.98 0.005 240)', border: 'none', borderRadius: 7,
        padding: '9px 16px', fontSize: 13, fontWeight: 600,
        fontFamily: 'inherit', cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.55 : 1, transition: 'background 0.15s, opacity 0.15s',
        display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap',
        ...style,
      }}
    >{children}</button>
  )
}

function SecondaryBtn({ onClick, disabled, children, style }) {
  const [hov, setHov] = useState(false)
  return (
    <button
      onClick={onClick} disabled={disabled}
      onMouseEnter={() => setHov(true)} onMouseLeave={() => setHov(false)}
      style={{
        background: hov && !disabled ? C.surfaceHov : C.surface,
        color: C.textMuted, border: `1px solid ${C.border}`, borderRadius: 7,
        padding: '9px 16px', fontSize: 13, fontWeight: 500,
        fontFamily: 'inherit', cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.55 : 1, transition: 'background 0.15s, opacity 0.15s',
        display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap',
        ...style,
      }}
    >{children}</button>
  )
}

function DangerBtn({ onClick, disabled, children, style }) {
  const [hov, setHov] = useState(false)
  return (
    <button
      onClick={onClick} disabled={disabled}
      onMouseEnter={() => setHov(true)} onMouseLeave={() => setHov(false)}
      style={{
        background: hov && !disabled ? 'oklch(0.44 0.15 15)' : 'oklch(0.38 0.13 15)',
        color: 'oklch(0.98 0.005 240)', border: 'none', borderRadius: 7,
        padding: '9px 16px', fontSize: 13, fontWeight: 600,
        fontFamily: 'inherit', cursor: disabled ? 'not-allowed' : 'pointer',
        opacity: disabled ? 0.55 : 1, transition: 'background 0.15s, opacity 0.15s',
        display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap',
        ...style,
      }}
    >{children}</button>
  )
}

function Modal({ title, onClose, children }) {
  return (
    <div style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.65)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      zIndex: 50, padding: 16,
    }}>
      <div style={{
        background: C.surface, border: `1px solid ${C.border}`,
        borderRadius: 14, width: '100%', maxWidth: 420,
        boxShadow: '0 24px 64px rgba(0,0,0,0.6)',
      }}>
        <div style={{
          display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          padding: '18px 20px', borderBottom: `1px solid ${C.border}`,
        }}>
          <span style={{ fontSize: 15, fontWeight: 600, color: C.textPrimary }}>{title}</span>
          <button onClick={onClose} style={{
            background: 'none', border: 'none', cursor: 'pointer',
            color: C.textDim, padding: 4, display: 'flex',
          }}
            onMouseEnter={e => e.currentTarget.style.color = C.textPrimary}
            onMouseLeave={e => e.currentTarget.style.color = C.textDim}
          >
            <svg width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>
        </div>
        <div style={{ padding: '20px' }}>{children}</div>
      </div>
    </div>
  )
}

// ── Stat Card ───────────────────────────────────────────────────────────────

function StatCard({ label, value, green }) {
  return (
    <div style={{
      background: green ? C.greenBg : C.surface,
      border: `1px solid ${green ? C.greenBorder : C.border}`,
      borderRadius: 12, padding: '16px 20px',
    }}>
      <div style={{ fontSize: 11, fontWeight: 600, color: C.textDim, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 6 }}>{label}</div>
      <div style={{ fontSize: 30, fontWeight: 700, color: green ? C.green : C.accent }}>{value ?? '—'}</div>
    </div>
  )
}

// ── Role Badge ──────────────────────────────────────────────────────────────

function RoleBadge({ role }) {
  const { t } = useLanguage()
  const isSup = role === 'supervisor'
  return (
    <span style={{
      background: isSup ? 'oklch(0.93 0.03 250)' : C.surface,
      color: isSup ? C.accent : C.textDim,
      border: `1px solid ${isSup ? 'oklch(0.78 0.06 250)' : C.border}`,
      fontSize: 11, fontWeight: 600, padding: '2px 9px', borderRadius: 20,
    }}>{isSup ? t('role.supervisor') : t('role.worker')}</span>
  )
}

// ── Delete User Modal ───────────────────────────────────────────────────────

function DeleteUserModal({ user, onConfirm, onCancel, deleting, error }) {
  const { t } = useLanguage()
  return (
    <div style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      zIndex: 50, padding: 16,
    }}>
      <div style={{
        background: C.surface, border: `1px solid ${C.errorBorder}`,
        borderRadius: 14, width: '100%', maxWidth: 360,
        boxShadow: '0 24px 64px rgba(0,0,0,0.6)', padding: 24,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
          <div style={{
            width: 40, height: 40, borderRadius: 10, flexShrink: 0,
            background: C.errorBg, border: `1px solid ${C.errorBorder}`,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}>
            <svg width="18" height="18" fill="none" stroke={C.errorText} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
              <path d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
            </svg>
          </div>
          <div>
            <div style={{ fontSize: 14, fontWeight: 700, color: C.textPrimary }}>{t('deleteUser.title')}</div>
            <div style={{ fontSize: 12, color: C.errorText, marginTop: 2 }}>{t('deleteUser.irreversible')}</div>
          </div>
        </div>
        <p style={{ fontSize: 13, color: C.textMuted, marginBottom: 4 }}>
          {t('deleteUser.confirm').replace('{firstname}', user.firstname).replace('{name}', user.name)}
        </p>
        <p style={{ fontSize: 12, color: C.textDim, marginBottom: 16 }}>{user.username || user.email}</p>
        {error && (
          <div style={{
            background: C.errorBg, border: `1px solid ${C.errorBorder}`,
            borderRadius: 7, padding: '9px 12px', color: C.errorText,
            fontSize: 12, marginBottom: 16,
          }}>{error}</div>
        )}
        <div style={{ display: 'flex', gap: 10 }}>
          <SecondaryBtn onClick={onCancel} disabled={deleting} style={{ flex: 1, justifyContent: 'center' }}>{t('deleteUser.cancel')}</SecondaryBtn>
          <DangerBtn onClick={onConfirm} disabled={deleting} style={{ flex: 1, justifyContent: 'center' }}>
            {deleting
              ? <span style={{ width: 14, height: 14, borderRadius: '50%', border: '2px solid #fff', borderTopColor: 'transparent', animation: 'spin 0.7s linear infinite', display: 'inline-block' }} />
              : t('deleteUser.delete')}
          </DangerBtn>
        </div>
      </div>
    </div>
  )
}

// ── Supervisors Tab ─────────────────────────────────────────────────────────

function SupervisorsTab() {
  const { t } = useLanguage()
  const [users, setUsers] = useState([])
  const [workerCounts, setWorkerCounts] = useState({})
  const [loading, setLoading] = useState(true)
  const [updating, setUpdating] = useState(null)
  const [search, setSearch] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(null)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState('')
  const [planningModal, setPlanningModal] = useState(null) // user to promote to planning
  const [planningSelSups, setPlanningSelSups] = useState(new Set()) // selected supervisor IDs
  const [planningError, setPlanningError] = useState('')
  const [addSupModal, setAddSupModal] = useState(null) // planning user to add a supervisor to
  const [addSupId, setAddSupId] = useState('')
  const [addSupError, setAddSupError] = useState('')
  const [planningLinks, setPlanningLinks] = useState({}) // planningUserId → [supervisorId, ...]

  const fetchUsers = useCallback(async () => {
    const [{ data: usersData }, { data: wsData }] = await Promise.all([
      supabase.from('users').select('id, email, username, name, firstname, role, created_at')
        .neq('role', 'admin').order('role', { ascending: true }).order('name', { ascending: true }),
      supabase.from('worker_supervisors').select('worker_id, supervisor_id'),
    ])
    const usersList = usersData || []
    setUsers(usersList)
    const planningIds = new Set(usersList.filter(u => u.role === 'planning').map(u => u.id))
    const counts = {}
    const links = {}
    ;(wsData || []).forEach(r => {
      if (planningIds.has(r.worker_id)) {
        if (!links[r.worker_id]) links[r.worker_id] = []
        links[r.worker_id].push(r.supervisor_id)
      } else {
        counts[r.supervisor_id] = (counts[r.supervisor_id] || 0) + 1
      }
    })
    setWorkerCounts(counts)
    setPlanningLinks(links)
    setLoading(false)
  }, [])

  useEffect(() => { fetchUsers() }, [fetchUsers])

  async function promote(user) {
    setUpdating(user.id)
    await supabase.from('users').update({ role: 'supervisor' }).eq('id', user.id)
    await fetchUsers()
    setUpdating(null)
  }

  async function demote(user) {
    const workerCount = workerCounts[user.id] || 0
    if (workerCount > 0) {
      if (!confirm(t('users.demoteConfirm').replace('{name}', `${user.firstname} ${user.name}`).replace('{n}', workerCount))) return
    }
    setUpdating(user.id)
    await Promise.all([
      supabase.from('users').update({ role: 'worker' }).eq('id', user.id),
      supabase.from('worker_supervisors').delete().eq('supervisor_id', user.id),
    ])
    await fetchUsers()
    setUpdating(null)
  }

  async function assignPlanning(user, selectedSupIds) {
    if (selectedSupIds.size === 0) return
    setPlanningError('')
    setUpdating(user.id)
    const { error: roleErr } = await supabase.from('users').update({ role: 'planning' }).eq('id', user.id)
    if (roleErr) { setPlanningError(roleErr.message); setUpdating(null); return }
    // Remove any existing worker_supervisors links (worker was previously linked to a supervisor as a worker)
    await supabase.from('worker_supervisors').delete().eq('worker_id', user.id)
    const { error: linkErr } = await supabase.from('worker_supervisors').insert(
      [...selectedSupIds].map(sid => ({ worker_id: user.id, supervisor_id: sid }))
    )
    if (linkErr) { setPlanningError(linkErr.message); setUpdating(null); return }
    await fetchUsers()
    setUpdating(null)
    setPlanningModal(null)
    setPlanningSelSups(new Set())
  }

  async function removePlanning(user) {
    setUpdating(user.id)
    await Promise.all([
      supabase.from('users').update({ role: 'worker' }).eq('id', user.id),
      supabase.from('worker_supervisors').delete().eq('worker_id', user.id),
    ])
    await fetchUsers()
    setUpdating(null)
  }

  async function addPlanningLink(planningUser, supervisorId) {
    setAddSupError('')
    setUpdating(planningUser.id)
    const { error } = await supabase.from('worker_supervisors').upsert(
      { worker_id: planningUser.id, supervisor_id: supervisorId },
      { onConflict: 'worker_id,supervisor_id', ignoreDuplicates: true }
    )
    if (error) { setAddSupError(error.message); setUpdating(null); return }
    await fetchUsers()
    setUpdating(null)
    setAddSupModal(null)
    setAddSupId('')
  }

  async function removePlanningLink(planningUser, supervisorId) {
    setUpdating(planningUser.id)
    await supabase.from('worker_supervisors').delete().eq('worker_id', planningUser.id).eq('supervisor_id', supervisorId)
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
      setDeleteError(err.message || t('common.error'))
    } finally {
      setDeleting(false)
    }
  }

  const filtered = users.filter(u =>
    `${u.firstname} ${u.name} ${u.username || u.email}`.toLowerCase().includes(search.toLowerCase())
  )
  const supervisors = filtered.filter(u => u.role === 'supervisor')
  const planningUsers = filtered.filter(u => u.role === 'planning')
  const workers = filtered.filter(u => u.role === 'worker')
  const allSupervisors = users.filter(u => u.role === 'supervisor')

  const card = {
    background: C.surface, border: `1px solid ${C.border}`,
    borderRadius: 10, padding: '12px 16px',
    display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12,
  }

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

      {/* Planning assign modal — multi-supervisor select */}
      {planningModal && (
        <Modal title={t('users.makePlanning')} onClose={() => { setPlanningModal(null); setPlanningSelSups(new Set()); setPlanningError('') }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <p style={{ fontSize: 13, color: C.textMuted }}>{planningModal.firstname} {planningModal.name}</p>
            <div>
              <label style={labelStyle}>{t('users.selectSupervisor')}</label>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 4 }}>
                {allSupervisors.map(s => (
                  <label key={s.id} style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13, color: C.textMuted }}>
                    <input
                      type="checkbox"
                      checked={planningSelSups.has(s.id)}
                      onChange={() => {
                        const next = new Set(planningSelSups)
                        if (next.has(s.id)) next.delete(s.id); else next.add(s.id)
                        setPlanningSelSups(next)
                      }}
                      style={{ accentColor: C.accent }}
                    />
                    {s.firstname} {s.name}
                  </label>
                ))}
              </div>
            </div>
            {planningError && <p style={{ fontSize: 12, color: C.errorText, background: C.errorBg, border: `1px solid ${C.errorBorder}`, borderRadius: 6, padding: '6px 10px' }}>{planningError}</p>}
            <div style={{ display: 'flex', gap: 10, marginTop: 4 }}>
              <SecondaryBtn onClick={() => { setPlanningModal(null); setPlanningSelSups(new Set()); setPlanningError('') }} style={{ flex: 1, justifyContent: 'center' }}>{t('common.cancel')}</SecondaryBtn>
              <PrimaryBtn
                onClick={() => assignPlanning(planningModal, planningSelSups)}
                disabled={planningSelSups.size === 0 || updating === planningModal.id}
                style={{ flex: 1, justifyContent: 'center' }}
              >{updating === planningModal.id ? '…' : t('users.makePlanning')}</PrimaryBtn>
            </div>
          </div>
        </Modal>
      )}

      {/* Add supervisor to planning user */}
      {addSupModal && (
        <Modal title={t('users.selectSupervisor')} onClose={() => { setAddSupModal(null); setAddSupId(''); setAddSupError('') }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <p style={{ fontSize: 13, color: C.textMuted }}>{addSupModal.firstname} {addSupModal.name}</p>
            <div>
              <label style={labelStyle}>{t('users.selectSupervisor')}</label>
              <select value={addSupId} onChange={e => setAddSupId(e.target.value)} style={{ ...inputStyle }}>
                <option value="">—</option>
                {allSupervisors
                  .filter(s => !(planningLinks[addSupModal.id] || []).includes(s.id))
                  .map(s => <option key={s.id} value={s.id}>{s.firstname} {s.name}</option>)
                }
              </select>
            </div>
            {addSupError && <p style={{ fontSize: 12, color: C.errorText, background: C.errorBg, border: `1px solid ${C.errorBorder}`, borderRadius: 6, padding: '6px 10px' }}>{addSupError}</p>}
            <div style={{ display: 'flex', gap: 10, marginTop: 4 }}>
              <SecondaryBtn onClick={() => { setAddSupModal(null); setAddSupId(''); setAddSupError('') }} style={{ flex: 1, justifyContent: 'center' }}>{t('common.cancel')}</SecondaryBtn>
              <PrimaryBtn
                onClick={() => addSupId && addPlanningLink(addSupModal, addSupId)}
                disabled={!addSupId || updating === addSupModal.id}
                style={{ flex: 1, justifyContent: 'center' }}
              >{updating === addSupModal.id ? '…' : t('common.save')}</PrimaryBtn>
            </div>
          </div>
        </Modal>
      )}

      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16, marginBottom: 24, flexWrap: 'wrap' }}>
        <div>
          <div style={{ fontSize: 18, fontWeight: 700, color: C.textPrimary }}>{t('users.title')}</div>
          <div style={{ fontSize: 13, color: C.textDim, marginTop: 3 }}>{t('users.subtitle')}</div>
        </div>
        <div style={{ position: 'relative' }}>
          <svg width="14" height="14" fill="none" stroke={C.textDim} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"
            style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none' }}>
            <path d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0" />
          </svg>
          <input
            value={search} onChange={e => setSearch(e.target.value)}
            placeholder={t('users.search')}
            style={{ ...inputStyle, width: 220, paddingRight: 32 }}
          />
        </div>
      </div>

      {loading ? <Spinner /> : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>

          {/* Supervisors section */}
          <div>
            <div style={{ fontSize: 11, fontWeight: 600, color: C.textDim, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 10 }}>
              {`${t('users.supervisors')} (${supervisors.length})`}
            </div>
            {supervisors.length === 0 ? (
              <div style={{ ...card, justifyContent: 'center', padding: '24px 16px' }}>
                <span style={{ fontSize: 13, color: C.textDim }}>{t('users.noSupervisors')}</span>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {supervisors.map(sup => {
                  const count = workerCounts[sup.id] || 0
                  return (
                    <div key={sup.id} style={card}>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 14, fontWeight: 600, color: C.textPrimary, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {sup.firstname} {sup.name}
                        </div>
                        <div style={{ fontSize: 12, color: C.textDim, marginTop: 2 }}>{sup.username || sup.email}</div>
                        <span style={{
                          display: 'inline-block', marginTop: 5,
                          background: 'oklch(0.93 0.03 250)', color: C.accent,
                          border: `1px solid oklch(0.78 0.06 250)`,
                          fontSize: 11, fontWeight: 600, padding: '1px 8px', borderRadius: 20,
                        }}>
                          {t('users.workerCount').replace('{n}', count)}
                        </span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                        <DemoteBtn sup={sup} updating={updating} onDemote={() => demote(sup)} />
                        <button
                          onClick={() => setConfirmDelete(sup)}
                          title={t('users.deleteUser')}
                          style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.textDim, padding: 6, display: 'flex' }}
                          onMouseEnter={e => e.currentTarget.style.color = C.errorText}
                          onMouseLeave={e => e.currentTarget.style.color = C.textDim}
                        >
                          <svg width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
                            <path d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                          </svg>
                        </button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </div>

          {/* Planning & Control section */}
          <div>
            <div style={{ fontSize: 11, fontWeight: 600, color: C.textDim, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 10 }}>
              {`${t('users.planningSection')} (${planningUsers.length})`}
            </div>
            {planningUsers.length === 0 ? (
              <div style={{ ...card, justifyContent: 'center', padding: '24px 16px' }}>
                <span style={{ fontSize: 13, color: C.textDim }}>{t('users.noPlanning')}</span>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {planningUsers.map(u => {
                  const linkedSupIds = planningLinks[u.id] || []
                  const linkedSups = linkedSupIds.map(sid => allSupervisors.find(s => s.id === sid)).filter(Boolean)
                  const canAddMore = allSupervisors.length > linkedSupIds.length
                  return (
                    <div key={u.id} style={{ ...card, alignItems: 'flex-start' }}>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontSize: 14, fontWeight: 600, color: C.textPrimary }}>{u.firstname} {u.name}</div>
                        <div style={{ fontSize: 12, color: C.textDim, marginTop: 2 }}>{u.username || u.email}</div>
                        <div style={{ marginTop: 6, display: 'flex', flexWrap: 'wrap', gap: 5, alignItems: 'center' }}>
                          <span style={{
                            background: 'oklch(0.93 0.04 280)', color: 'oklch(0.38 0.14 280)',
                            border: '1px solid oklch(0.82 0.08 280)',
                            fontSize: 11, fontWeight: 600, padding: '2px 9px', borderRadius: 20,
                          }}>{t('role.planning')}</span>
                          {linkedSups.map(s => (
                            <span key={s.id} style={{
                              display: 'inline-flex', alignItems: 'center', gap: 4,
                              background: C.accentBg, color: C.accent,
                              border: `1px solid ${C.accentBorder}`,
                              fontSize: 11, fontWeight: 500, padding: '2px 8px', borderRadius: 20,
                            }}>
                              {s.firstname} {s.name}
                              <button
                                onClick={() => removePlanningLink(u, s.id)}
                                disabled={updating === u.id}
                                style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0, display: 'flex', color: 'inherit', lineHeight: 1 }}
                                title={t('users.removePlanning')}
                              >×</button>
                            </span>
                          ))}
                          {canAddMore && (
                            <button
                              onClick={() => { setAddSupModal(u); setAddSupId('') }}
                              disabled={updating === u.id}
                              style={{
                                background: 'none', border: `1px dashed ${C.border}`, color: C.textDim,
                                borderRadius: 20, padding: '2px 10px', fontSize: 11, fontWeight: 500,
                                fontFamily: 'inherit', cursor: 'pointer',
                              }}
                              onMouseEnter={e => { e.currentTarget.style.borderColor = C.accent; e.currentTarget.style.color = C.accent }}
                              onMouseLeave={e => { e.currentTarget.style.borderColor = C.border; e.currentTarget.style.color = C.textDim }}
                            >+ {t('users.selectSupervisor')}</button>
                          )}
                        </div>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0, marginTop: 2 }}>
                        <button
                          onClick={() => removePlanning(u)} disabled={updating === u.id}
                          style={{
                            background: 'none', border: `1px solid ${C.border}`, color: C.textDim,
                            borderRadius: 7, padding: '5px 12px', fontSize: 12, fontWeight: 500,
                            fontFamily: 'inherit', cursor: updating === u.id ? 'not-allowed' : 'pointer',
                            opacity: updating === u.id ? 0.4 : 1, whiteSpace: 'nowrap',
                            transition: 'color 0.15s, border-color 0.15s',
                          }}
                          onMouseEnter={e => { e.currentTarget.style.borderColor = C.errorBorder; e.currentTarget.style.color = C.errorText }}
                          onMouseLeave={e => { e.currentTarget.style.borderColor = C.border; e.currentTarget.style.color = C.textDim }}
                        >{updating === u.id ? '…' : t('users.removePlanning')}</button>
                        <button
                          onClick={() => setConfirmDelete(u)}
                          title={t('users.deleteUser')}
                          style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.textDim, padding: 6, display: 'flex' }}
                          onMouseEnter={e => e.currentTarget.style.color = C.errorText}
                          onMouseLeave={e => e.currentTarget.style.color = C.textDim}
                        >
                          <svg width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
                            <path d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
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
            <div style={{ fontSize: 11, fontWeight: 600, color: C.textDim, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 10 }}>
              {`${t('users.otherAccounts')} (${workers.length})`}
            </div>
            {workers.length === 0 ? (
              <div style={{ ...card, justifyContent: 'center', padding: '24px 16px' }}>
                <span style={{ fontSize: 13, color: C.textDim }}>{t('users.noOtherAccounts')}</span>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {workers.map(user => (
                  <div key={user.id} style={card}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 14, fontWeight: 600, color: C.textPrimary, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {user.firstname || user.name ? `${user.firstname} ${user.name}`.trim() : '—'}
                      </div>
                      <div style={{ fontSize: 12, color: C.textDim, marginTop: 2 }}>{user.username || user.email}</div>
                      <div style={{ marginTop: 5 }}><RoleBadge role={user.role} /></div>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                      <PromoteBtn user={user} updating={updating} onPromote={() => promote(user)} />
                      <button
                        onClick={() => { setPlanningModal(user); setPlanningSelSups(new Set()); setPlanningError('') }}
                        disabled={updating === user.id || allSupervisors.length === 0}
                        style={{
                          background: 'none', border: `1px solid oklch(0.82 0.08 280)`,
                          color: 'oklch(0.38 0.14 280)', borderRadius: 7,
                          padding: '5px 12px', fontSize: 12, fontWeight: 500,
                          fontFamily: 'inherit', cursor: updating === user.id ? 'not-allowed' : 'pointer',
                          opacity: updating === user.id ? 0.4 : 1, whiteSpace: 'nowrap',
                          transition: 'opacity 0.15s',
                        }}
                      >{t('users.makePlanning')}</button>
                      <button
                        onClick={() => setConfirmDelete(user)}
                        title={t('users.deleteUser')}
                        style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.textDim, padding: 6, display: 'flex' }}
                        onMouseEnter={e => e.currentTarget.style.color = C.errorText}
                        onMouseLeave={e => e.currentTarget.style.color = C.textDim}
                      >
                        <svg width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
                          <path d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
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

function DemoteBtn({ sup, updating, onDemote }) {
  const { t } = useLanguage()
  const [hov, setHov] = useState(false)
  return (
    <button
      onClick={onDemote} disabled={updating === sup.id}
      onMouseEnter={() => setHov(true)} onMouseLeave={() => setHov(false)}
      style={{
        background: 'none', border: `1px solid ${hov ? C.errorBorder : C.border}`,
        color: hov ? C.errorText : C.textDim, borderRadius: 7,
        padding: '5px 12px', fontSize: 12, fontWeight: 500,
        fontFamily: 'inherit', cursor: updating === sup.id ? 'not-allowed' : 'pointer',
        opacity: updating === sup.id ? 0.4 : 1, transition: 'color 0.15s, border-color 0.15s',
        whiteSpace: 'nowrap',
      }}
    >{updating === sup.id ? '…' : t('users.removeSupervisor')}</button>
  )
}

function PromoteBtn({ user, updating, onPromote }) {
  const { t } = useLanguage()
  const [hov, setHov] = useState(false)
  return (
    <button
      onClick={onPromote} disabled={updating === user.id}
      onMouseEnter={() => setHov(true)} onMouseLeave={() => setHov(false)}
      style={{
        background: 'none', border: `1px solid ${hov ? 'oklch(0.45 0.15 240)' : 'oklch(0.30 0.08 240)'}`,
        color: hov ? C.accentHov : C.accent, borderRadius: 7,
        padding: '5px 12px', fontSize: 12, fontWeight: 500,
        fontFamily: 'inherit', cursor: updating === user.id ? 'not-allowed' : 'pointer',
        opacity: updating === user.id ? 0.4 : 1, transition: 'color 0.15s, border-color 0.15s',
        whiteSpace: 'nowrap',
      }}
    >{updating === user.id ? '…' : t('users.promote')}</button>
  )
}

// ── Projects Tab ─────────────────────────────────────────────────────────────

function ProjectsTab() {
  const { profile } = useAuth()
  const { t } = useLanguage()
  const [projects, setProjects]           = useState([])
  const [loading, setLoading]             = useState(true)
  const [form, setForm]                   = useState({ name: '' })
  const [stationCodes, setStationCodes]   = useState([{ code: '', label: '' }])
  const [submitting, setSubmitting]       = useState(false)
  const [error, setError]                 = useState('')
  const [deleting, setDeleting]           = useState(null)
  const [projectCodes, setProjectCodes]   = useState({})
  const [expandedProject, setExpandedProject] = useState(null)
  const [codeForm, setCodeForm]           = useState({ code: '', label: '' })
  const [submittingCode, setSubmittingCode] = useState(false)
  const [codeError, setCodeError]         = useState('')

  const fetchProjects = useCallback(async () => {
    const { data } = await supabase
      .from('projects')
      .select('id, name, created_at, created_by, users(firstname, name)')
      .order('created_at', { ascending: false })
    setProjects(data || [])
    setLoading(false)
  }, [])

  const fetchProjectCodes = useCallback(async (projectList) => {
    const ids = (projectList || projects).map(p => p.id)
    if (!ids.length) return
    const { data } = await supabase
      .from('project_codes')
      .select('id, project_id, code, label')
      .in('project_id', ids)
      .order('created_at', { ascending: true })
    const map = {}
    ;(data || []).forEach(c => {
      if (!map[c.project_id]) map[c.project_id] = []
      map[c.project_id].push(c)
    })
    setProjectCodes(map)
  }, [projects])

  useEffect(() => { fetchProjects() }, [fetchProjects])
  useEffect(() => { if (projects.length) fetchProjectCodes() }, [projects]) // eslint-disable-line

  async function handleCreate(e) {
    e.preventDefault()
    setError('')
    const validCodes = stationCodes.filter(c => c.code.trim())
    if (validCodes.length === 0) {
      setError(t('projTab.stationRequired'))
      return
    }
    setSubmitting(true)
    try {
      const { data: proj, error: dbErr } = await supabase.from('projects').insert({
        name: form.name.trim(),
        created_by: profile.id,
      }).select('id').single()
      if (dbErr) throw dbErr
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
      await fetchProjects()
    } catch (err) {
      setError(err.message)
    } finally {
      setSubmitting(false)
    }
  }

  async function handleDelete(project) {
    if (!confirm(t('projTab.deleteConfirm').replace('{name}', project.name))) return
    setDeleting(project.id)
    const { error: dbErr } = await supabase.from('projects').delete().eq('id', project.id)
    if (dbErr) alert(dbErr.message)
    else await fetchProjects()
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
      await fetchProjectCodes()
    } catch (err) { setCodeError(err.message) }
    finally { setSubmittingCode(false) }
  }

  async function handleDeleteCode(codeId) {
    const { error: dbErr } = await supabase.from('project_codes').delete().eq('id', codeId)
    if (dbErr) alert(dbErr.message)
    else await fetchProjectCodes()
  }

  return (
    <div>
      <div style={{ marginBottom: 24 }}>
        <div style={{ fontSize: 18, fontWeight: 700, color: C.textPrimary }}>{t('sup.tab.projects')}</div>
        <div style={{ fontSize: 13, color: C.textDim, marginTop: 3 }}>{t('projTab.subtitle')}</div>
      </div>

      {/* Create form */}
      <div style={{
        background: C.surface, border: `1px solid ${C.border}`,
        borderRadius: 12, padding: 20, marginBottom: 20,
      }}>
        <div style={{ fontSize: 13, fontWeight: 600, color: C.textPrimary, marginBottom: 14 }}>{t('projTab.new')}</div>
        <form onSubmit={handleCreate}>
          {/* Project name */}
          <div style={{ display: 'flex', gap: 10, alignItems: 'flex-end', flexWrap: 'wrap', marginBottom: 16 }}>
            <div style={{ flex: 1, minWidth: 160 }}>
              <label style={labelStyle}>{t('projTab.name')}</label>
              <input
                required value={form.name}
                onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
                placeholder={t('projTab.name')}
                style={inputStyle}
              />
            </div>
          </div>

          {/* Station codes — at least 1 required */}
          <div style={{ marginBottom: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
              <label style={{ ...labelStyle, marginBottom: 0 }}>
                {t('projTab.stations')} <span style={{ color: C.errorText }}>*</span>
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
                      onMouseEnter={e => e.currentTarget.style.color = C.errorText}
                      onMouseLeave={e => e.currentTarget.style.color = C.textDim}>
                      <svg width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"><path d="M6 18L18 6M6 6l12 12" /></svg>
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          <PrimaryBtn type="submit" disabled={submitting}>
            {submitting ? t('projTab.adding') : t('projTab.addProject')}
          </PrimaryBtn>
        </form>
        {error && (
          <div style={{ color: C.errorText, fontSize: 13, marginTop: 10 }}>{error}</div>
        )}
      </div>

      {/* Projects list */}
      {loading ? <Spinner /> : projects.length === 0 ? (
        <div style={{
          background: C.surface, border: `1px solid ${C.border}`,
          borderRadius: 12, padding: '48px 16px', textAlign: 'center',
          color: C.textDim, fontSize: 13,
        }}>{t('projTab.noProjects')}</div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          {projects.map(proj => {
            const codes = projectCodes[proj.id] || []
            const isExpanded = expandedProject === proj.id
            return (
              <div key={proj.id} style={{
                background: C.surface, border: `1px solid ${C.border}`,
                borderRadius: 10, overflow: 'hidden',
              }}>
                {/* Project header */}
                <div style={{ padding: '12px 16px', display: 'flex', alignItems: 'center', gap: 12 }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 14, fontWeight: 600, color: C.textPrimary, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {proj.name}
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 5, flexWrap: 'wrap' }}>
                      <span style={{ fontSize: 12, color: C.textDim }}>
                        {proj.users ? `${proj.users.firstname} ${proj.users.name}` : t('role.supervisor')}
                      </span>
                      <span style={{ fontSize: 12, color: C.textDim }}>{formatDate(proj.created_at)}</span>
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                    <button
                      onClick={() => {
                        setExpandedProject(isExpanded ? null : proj.id)
                        setCodeForm({ code: '', label: '' })
                        setCodeError('')
                      }}
                      style={{
                        display: 'flex', alignItems: 'center', gap: 5, fontSize: 12, fontWeight: 500,
                        background: isExpanded ? 'oklch(0.19 0.05 240)' : 'none',
                        border: `1px solid ${isExpanded ? 'oklch(0.33 0.10 240)' : C.border}`,
                        color: isExpanded ? 'oklch(0.59 0.19 240)' : C.textMuted,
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
                      style={{
                        background: 'none', border: 'none', padding: 6, display: 'flex',
                        cursor: deleting === proj.id ? 'not-allowed' : 'pointer',
                        color: C.textDim, opacity: deleting === proj.id ? 0.4 : 1,
                      }}
                      onMouseEnter={e => e.currentTarget.style.color = C.errorText}
                      onMouseLeave={e => e.currentTarget.style.color = C.textDim}
                      title={t('common.delete')}
                    >
                      <svg width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
                        <path d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                      </svg>
                    </button>
                  </div>
                </div>

                {/* Expanded: codes section */}
                {isExpanded && (
                  <div style={{ borderTop: `1px solid ${C.border}`, padding: '14px 16px', background: 'oklch(0.15 0.02 237)' }}>
                    {codes.length === 0 ? (
                      <div style={{ fontSize: 12, color: C.textDim, marginBottom: 14 }}>{t('projTab.noCodes')}</div>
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
                              onMouseEnter={e => e.currentTarget.style.color = C.errorText}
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

                    {/* Add code form */}
                    <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' }}>
                      <div>
                        <label style={{ ...labelStyle, fontSize: 11 }}>{t('projTab.activityCode')}</label>
                        <input
                          value={codeForm.code}
                          onChange={e => setCodeForm(f => ({ ...f, code: e.target.value }))}
                          placeholder="ACT-01"
                          style={{ ...inputStyle, width: 110, fontSize: 13 }}
                        />
                      </div>
                      <div style={{ flex: 1, minWidth: 140 }}>
                        <label style={{ ...labelStyle, fontSize: 11 }}>{t('projTab.descOptional')}</label>
                        <input
                          value={codeForm.label}
                          onChange={e => setCodeForm(f => ({ ...f, label: e.target.value }))}
                          placeholder={t('projTab.descOptional')}
                          style={{ ...inputStyle, fontSize: 13 }}
                        />
                      </div>
                      <PrimaryBtn
                        onClick={() => handleAddCode(proj.id)}
                        disabled={submittingCode || !codeForm.code.trim()}
                        style={{ padding: '8px 14px', fontSize: 13 }}
                      >
                        {submittingCode ? t('projTab.adding') : t('projTab.addCode')}
                      </PrimaryBtn>
                    </div>
                    {codeError && (
                      <div style={{ color: C.errorText, fontSize: 12, marginTop: 8 }}>{codeError}</div>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

// ── Week Chart ───────────────────────────────────────────────────────────────

function WeekChart({ data }) {
  const { t } = useLanguage()
  const max = Math.max(...data.map(d => d.hours), 1)
  const days = t('cal.days')
  return (
    <div style={{ display: 'flex', alignItems: 'flex-end', gap: 6, height: 128 }}>
      {data.map(d => {
        const heightPct = max > 0 ? (d.hours / max) * 100 : 0
        const date = new Date(d.date)
        const dayLabel = days[date.getDay()]
        return (
          <div key={d.date} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
            <span style={{ fontSize: 11, color: C.textDim, fontFamily: 'ui-monospace, monospace' }}>
              {d.hours > 0 ? `${d.hours}h` : ''}
            </span>
            <div style={{ width: '100%', display: 'flex', alignItems: 'flex-end', height: 80 }}>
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

// ── Worker Selector ──────────────────────────────────────────────────────────

function WorkerSelector({ workers, selectedIds, onChange }) {
  const { t } = useLanguage()
  const [open, setOpen] = useState(false)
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
          color: C.textMuted, borderRadius: 7, padding: '6px 12px',
          fontSize: 12, fontFamily: 'inherit', cursor: 'pointer',
        }}
        onMouseEnter={e => e.currentTarget.style.background = C.surfaceHov}
        onMouseLeave={e => e.currentTarget.style.background = C.surface}
      >
        <span>{label}</span>
        <svg width="10" height="10" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"
          style={{ transition: 'transform 0.15s', transform: open ? 'rotate(180deg)' : 'none' }}>
          <path strokeLinecap="round" strokeLinejoin="round" d="M19 9l-7 7-7-7" />
        </svg>
      </button>
      {open && (
        <>
          <div style={{ position: 'fixed', inset: 0, zIndex: 10 }} onClick={() => setOpen(false)} />
          <div style={{
            position: 'absolute', top: '100%', marginTop: 4,
            right: 0, background: C.surface, border: `1px solid ${C.border}`,
            borderRadius: 10, boxShadow: '0 12px 32px rgba(0,0,0,0.5)',
            zIndex: 20, minWidth: 180, maxHeight: 256, overflowY: 'auto', padding: '4px 0',
          }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', cursor: 'pointer' }}
              onMouseEnter={e => e.currentTarget.style.background = C.surfaceHov}
              onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
            >
              <input type="checkbox" checked={allSelected} onChange={toggleAll}
                style={{ accentColor: C.accent }} />
              <span style={{ fontSize: 13, fontWeight: 600, color: C.textPrimary }}>{t('workerSel.all')}</span>
            </label>
            <div style={{ height: 1, background: C.border, margin: '2px 0' }} />
            {workers.map(w => {
              const checked = allSelected || (selectedIds?.has(w.id) ?? false)
              return (
                <label key={w.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '8px 12px', cursor: 'pointer' }}
                  onMouseEnter={e => e.currentTarget.style.background = C.surfaceHov}
                  onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                >
                  <input type="checkbox" checked={checked} onChange={() => toggle(w.id)}
                    style={{ accentColor: C.accent }} />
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

// ── Overview Tab ─────────────────────────────────────────────────────────────

function OverviewTab() {
  const { profile } = useAuth()
  const { t } = useLanguage()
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
        supabase.from('users').select('id, firstname, name').eq('role', 'worker').order('name'),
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
    const filtered = selectedWorkerIds ? rawWeekRows.filter(r => selectedWorkerIds.has(r.worker_id)) : rawWeekRows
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
        supabase.from('timesheets').select('*, project_codes(code, label), project_phases(name)').order('date', { ascending: false }),
        supabase.from('users').select('id, name, firstname, email, username, role'),
        supabase.from('projects').select('id, name'),
      ])
      const rows = (timesheets || []).map(t => {
        const worker = (users || []).find(u => u.id === t.worker_id)
        const project = (projects || []).find(p => p.id === t.project_id)
        const duration = !t.is_anomaly && t.check_in && t.check_out
          ? ((new Date(t.check_out) - new Date(t.check_in)) / 3600000).toFixed(2) : ''
        return {
          'Date': t.date,
          'First Name': worker?.firstname || '',
          'Last Name': worker?.name || '',
          'Username': worker?.username || worker?.email || '',
          'Project': project?.name || '',
          'Activity Code': t.project_codes?.code || '',
          'Activity Label': t.project_codes?.label || '',
          'Phase': t.project_phases?.name || '',
          'Check-in': t.check_in ? new Date(t.check_in).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '',
          'Check-out': t.check_out ? new Date(t.check_out).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '',
          'Hours': duration,
          'Location': t.location_status_in || '',
          'שגוי': getAnomaly(t) === 'ANOMALY' ? 'שגוי' : (getAnomaly(t) || ''),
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

  if (loading) return <Spinner />

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16, flexWrap: 'wrap' }}>
        <div>
          <div style={{ fontSize: 13, color: C.accent, fontWeight: 600 }}>{t('dash.greeting')} {profile?.firstname}</div>
          <div style={{ fontSize: 18, fontWeight: 700, color: C.textPrimary, marginTop: 2 }}>{t('dash.overview')}</div>
          <div style={{ fontSize: 13, color: C.textDim, marginTop: 3 }}>{t('dash.platformSummary')}</div>
        </div>
        <PrimaryBtn onClick={handleExport} disabled={exporting}>
          <svg width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
            <path d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4" />
          </svg>
          {exporting ? t('dash.exporting') : t('dash.exportExcel')}
        </PrimaryBtn>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 12 }}>
        <StatCard label={t('dash.supervisors')} value={stats.supervisors} />
        <StatCard label={t('dash.workers')}     value={stats.workers} />
        <StatCard label={t('dash.projects')}    value={stats.projects} />
        <StatCard label={t('dash.activeNow')}   value={stats.active} green />
      </div>

      <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 12, padding: 20 }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
          <span style={{ fontSize: 11, fontWeight: 600, color: C.textDim, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
            {t('dash.weekHours')}
          </span>
          <WorkerSelector workers={allWorkers} selectedIds={selectedWorkerIds} onChange={setSelectedWorkerIds} />
        </div>
        <WeekChart data={weekData} />
      </div>
    </div>
  )
}

// ── Date Picker ──────────────────────────────────────────────────────────────

function DatePicker({ value, onChange }) {
  const { t, lang } = useLanguage()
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
  const locale = lang === 'he' ? 'he-IL' : lang === 'ru' ? 'ru-RU' : 'en-GB'
  function getDateStr(d) { return `${year}-${String(month+1).padStart(2,'0')}-${String(d).padStart(2,'0')}` }
  const monthLabel = new Date(year, month).toLocaleString(locale, { month: 'long', year: 'numeric' })
  function displayValue() {
    if (!value) return t('cal.selectDate')
    const [y, m, d] = value.split('-')
    return `${d}/${m}/${y}`
  }

  return (
    <div style={{ position: 'relative' }}>
      <button
        type="button" onClick={() => setOpen(o => !o)}
        style={{
          width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          background: 'oklch(0.97 0.005 240)', border: `1px solid ${C.border}`,
          borderRadius: 7, padding: '9px 12px', color: value ? C.textPrimary : C.textDim,
          fontSize: 13, fontFamily: 'inherit', cursor: 'pointer', outline: 'none',
        }}
        onMouseEnter={e => e.currentTarget.style.borderColor = C.accent}
        onMouseLeave={e => e.currentTarget.style.borderColor = C.border}
      >
        <span>{displayValue()}</span>
        <svg width="14" height="14" fill="none" stroke={C.textDim} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
          <path d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
        </svg>
      </button>
      {open && (
        <>
          <div style={{ position: 'fixed', inset: 0, zIndex: 40 }} onClick={() => setOpen(false)} />
          <div style={{
            position: 'absolute', top: '100%', marginTop: 4,
            background: C.surface, border: `1px solid ${C.border}`,
            borderRadius: 12, boxShadow: '0 16px 48px rgba(0,0,0,0.6)',
            zIndex: 50, padding: 12, width: 256,
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
              <NavBtn onClick={() => setViewDate(new Date(year, month-1, 1))} left />
              <span style={{ fontSize: 13, fontWeight: 600, color: C.textPrimary }}>{monthLabel}</span>
              <NavBtn onClick={() => setViewDate(new Date(year, month+1, 1))} />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 2, marginBottom: 4 }}>
              {dayHeaders.map(d => (
                <div key={d} style={{ textAlign: 'center', fontSize: 11, fontWeight: 500, color: C.textDim, padding: '4px 0' }}>{d}</div>
              ))}
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 2 }}>
              {cells.map((day, i) => {
                if (!day) return <div key={i} style={{ height: 32 }} />
                const dateStr = getDateStr(day)
                const isSelected = dateStr === value
                const isToday = dateStr === todayStr
                return (
                  <button key={i} type="button"
                    onClick={() => { onChange(dateStr); setOpen(false) }}
                    style={{
                      height: 32, width: '100%', borderRadius: 6, border: 'none',
                      fontSize: 12, fontWeight: 500, cursor: 'pointer', fontFamily: 'inherit',
                      background: isSelected ? C.accent : isToday ? 'oklch(0.93 0.03 250)' : 'transparent',
                      color: isSelected ? 'oklch(0.98 0.005 240)' : isToday ? C.accent : C.textMuted,
                      transition: 'background 0.1s',
                    }}
                    onMouseEnter={e => { if (!isSelected) e.currentTarget.style.background = C.surfaceHov }}
                    onMouseLeave={e => { if (!isSelected) e.currentTarget.style.background = isToday ? 'oklch(0.93 0.03 250)' : 'transparent' }}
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

function NavBtn({ onClick, left }) {
  const [hov, setHov] = useState(false)
  return (
    <button type="button" onClick={onClick}
      onMouseEnter={() => setHov(true)} onMouseLeave={() => setHov(false)}
      style={{
        background: hov ? C.surfaceHov : 'none', border: 'none', cursor: 'pointer',
        color: C.textMuted, padding: 6, borderRadius: 6, display: 'flex',
        transition: 'background 0.1s',
      }}
    >
      <svg width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
        <path d={left ? "M15 19l-7-7 7-7" : "M9 5l7 7-7 7"} />
      </svg>
    </button>
  )
}

// ── Edit Timesheet Modal ─────────────────────────────────────────────────────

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
    if (!date || !timeIn || !projectId) { setError(t('editTs.error')); return }
    setSaving(true)
    setError('')
    const outDate = nextDay ? addDays(date, 1) : date
    const updates = {
      date,
      project_id: projectId,
      project_code_id: codeId || null,
      check_in:  new Date(`${date}T${timeIn}`).toISOString(),
      check_out: timeOut ? new Date(`${outDate}T${timeOut}`).toISOString() : null,
    }
    const { error: e } = await supabase.from('timesheets').update(updates).eq('id', row.id)
    if (e) { setError(e.message); setSaving(false) }
    else onSave()
  }

  return (
    <div style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      zIndex: 50, padding: 16,
    }}>
      <div style={{
        background: C.surface, border: `1px solid ${C.border}`,
        borderRadius: 14, width: '100%', maxWidth: 360,
        boxShadow: '0 24px 64px rgba(0,0,0,0.6)', padding: 24,
      }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 20 }}>
          <div>
            <div style={{ fontSize: 15, fontWeight: 700, color: C.textPrimary }}>{t('editTs.title')}</div>
            <div style={{ fontSize: 12, color: C.textDim, marginTop: 3 }}>{workerName}</div>
          </div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.textDim, display: 'flex' }}
            onMouseEnter={e => e.currentTarget.style.color = C.textPrimary}
            onMouseLeave={e => e.currentTarget.style.color = C.textDim}
          >
            <svg width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>
        </div>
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
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div>
              <label style={labelStyle}>{t('addTs.checkin')}</label>
              <input type="time" value={timeIn} onChange={e => setTimeIn(e.target.value)} style={inputStyle} />
            </div>
            <div>
              <label style={labelStyle}>{t('addTs.checkout')}</label>
              <input type="time" value={timeOut} onChange={e => setTimeOut(e.target.value)} style={inputStyle} />
              <div style={{ fontSize: 11, color: C.textDim, marginTop: 4 }}>{t('addTs.emptyCheckout')}</div>
            </div>
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12.5, color: timeOut ? C.textMuted : C.textDim, cursor: timeOut ? 'pointer' : 'default', opacity: timeOut ? 1 : 0.5 }}>
            <input type="checkbox" checked={nextDay} disabled={!timeOut} onChange={e => setNextDay(e.target.checked)} style={{ margin: 0 }} />
            {t('addTs.nextDayCheckout')}
          </label>
        </div>
        {error && (
          <div style={{ background: C.errorBg, border: `1px solid ${C.errorBorder}`, borderRadius: 7, padding: '9px 12px', color: C.errorText, fontSize: 12, marginTop: 14 }}>
            {error}
          </div>
        )}
        <div style={{ display: 'flex', gap: 10, marginTop: 20 }}>
          <SecondaryBtn onClick={onClose} disabled={saving} style={{ flex: 1, justifyContent: 'center' }}>{t('common.cancel')}</SecondaryBtn>
          <PrimaryBtn onClick={handleSave} disabled={saving} style={{ flex: 1, justifyContent: 'center' }}>
            {saving
              ? <span style={{ width: 14, height: 14, borderRadius: '50%', border: '2px solid #fff', borderTopColor: 'transparent', animation: 'spin 0.7s linear infinite', display: 'inline-block' }} />
              : t('editTs.save')}
          </PrimaryBtn>
        </div>
      </div>
    </div>
  )
}

// ── Add Timesheet Modal ──────────────────────────────────────────────────────

function AddTimesheetModal({ workers, projects, workerProjectIds, onSave, onClose, defaultDate }) {
  const { t } = useLanguage()
  const [workerId,  setWorkerId]  = useState(workers[0]?.id || '')
  const [projectId, setProjectId] = useState('')
  const [codeId,    setCodeId]    = useState('')
  const [date,      setDate]      = useState(defaultDate || localToday())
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
    if (!workerId || !projectId || !date || !timeIn) {
      setError(t('addTs.errorFull'))
      return
    }
    setSaving(true)
    setError('')
    const outDate = nextDay ? addDays(date, 1) : date
    const entry = {
      worker_id:           workerId,
      project_id:          projectId,
      project_code_id:     codeId || null,
      date,
      check_in:            new Date(`${date}T${timeIn}`).toISOString(),
      check_out:           timeOut ? new Date(`${outDate}T${timeOut}`).toISOString() : null,
      location_status_in:  'MANUAL',
      location_status_out: timeOut ? 'MANUAL' : null,
    }
    const { error: e } = await supabase.from('timesheets').insert(entry)
    if (e) { setError(e.message); setSaving(false) }
    else onSave()
  }

  return (
    <div style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.7)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      zIndex: 50, padding: 16,
    }}>
      <div style={{
        background: C.surface, border: `1px solid ${C.border}`,
        borderRadius: 14, width: '100%', maxWidth: 360,
        boxShadow: '0 24px 64px rgba(0,0,0,0.6)', padding: 24,
      }}>
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 20 }}>
          <div>
            <div style={{ fontSize: 15, fontWeight: 700, color: C.textPrimary }}>{t('addTs.title')}</div>
            <div style={{ fontSize: 12, color: C.textDim, marginTop: 3 }}>{t('addTs.subtitle')}</div>
          </div>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.textDim, display: 'flex' }}
            onMouseEnter={e => e.currentTarget.style.color = C.textPrimary}
            onMouseLeave={e => e.currentTarget.style.color = C.textDim}
          >
            <svg width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
              <path d="M18 6L6 18M6 6l12 12" />
            </svg>
          </button>
        </div>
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
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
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
        </div>
        {error && (
          <div style={{ background: C.errorBg, border: `1px solid ${C.errorBorder}`, borderRadius: 7, padding: '9px 12px', color: C.errorText, fontSize: 12, marginTop: 12 }}>
            {error}
          </div>
        )}
        <div style={{ display: 'flex', gap: 10, marginTop: 20 }}>
          <SecondaryBtn onClick={onClose} disabled={saving} style={{ flex: 1, justifyContent: 'center' }}>{t('common.cancel')}</SecondaryBtn>
          <PrimaryBtn onClick={handleSave} disabled={saving || workerProjects.length === 0} style={{ flex: 1, justifyContent: 'center' }}>
            {saving
              ? <span style={{ width: 14, height: 14, borderRadius: '50%', border: '2px solid #fff', borderTopColor: 'transparent', animation: 'spin 0.7s linear infinite', display: 'inline-block' }} />
              : t('addTs.add')}
          </PrimaryBtn>
        </div>
      </div>
    </div>
  )
}

// ── Month Calendar ───────────────────────────────────────────────────────────

function MonthCalendar({ rows, workers, onEdit, onAdd }) {
  const { t, lang } = useLanguage()
  const [calDate, setCalDate] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1) })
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
  const locale = lang === 'he' ? 'he-IL' : lang === 'ru' ? 'ru-RU' : 'en-GB'
  function getDateStr(d) { return `${year}-${String(month+1).padStart(2,'0')}-${String(d).padStart(2,'0')}` }
  const monthLabel = new Date(year, month).toLocaleString(locale, { month: 'long', year: 'numeric' })

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
        <NavBtn onClick={() => setCalDate(new Date(year, month-1, 1))} left />
        <span style={{ fontSize: 13, fontWeight: 600, color: C.textPrimary }}>{monthLabel}</span>
        <NavBtn onClick={() => setCalDate(new Date(year, month+1, 1))} />
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 2, marginBottom: 4 }}>
        {dayHeaders.map(d => (
          <div key={d} style={{ textAlign: 'center', fontSize: 11, fontWeight: 500, color: C.textDim, padding: '4px 0' }}>{d}</div>
        ))}
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 2 }}>
        {cells.map((day, i) => {
          if (!day) return <div key={i} style={{ height: 64 }} />
          const dateStr = getDateStr(day)
          const dayRows = byDate[dateStr] || []
          const isToday = dateStr === todayStr
          return (
            <div key={i}
              onClick={() => onAdd(dateStr)}
              style={{
                height: 64, borderRadius: 8, padding: 4, cursor: 'pointer',
                border: `1px solid ${isToday ? 'oklch(0.40 0.1 240)' : dayRows.length > 0 ? C.border : C.border}`,
                background: isToday ? 'oklch(0.20 0.04 240)' : dayRows.length > 0 ? 'oklch(0.15 0.02 237)' : 'oklch(0.15 0.02 237)',
                transition: 'border-color 0.15s',
              }}
              onMouseEnter={e => e.currentTarget.style.borderColor = C.accent}
              onMouseLeave={e => e.currentTarget.style.borderColor = isToday ? 'oklch(0.40 0.1 240)' : C.border}
            >
              <div style={{
                fontSize: 11, marginBottom: 2, width: 20, height: 20,
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                borderRadius: '50%',
                background: isToday ? C.accent : 'none',
                color: isToday ? 'oklch(0.98 0.005 240)' : C.textDim,
                fontWeight: isToday ? 700 : 400,
              }}>{day}</div>
              <div style={{ overflow: 'hidden', display: 'flex', flexDirection: 'column', gap: 1 }}>
                {dayRows.slice(0, 2).map(r => {
                  const w = workers.find(w => w.id === r.worker_id)
                  return (
                    <div key={r.id}
                      onClick={e => { e.stopPropagation(); onEdit(r) }}
                      style={{
                        fontSize: 10, background: 'oklch(0.93 0.03 250)', color: C.accent,
                        borderRadius: 4, padding: '1px 5px', overflow: 'hidden',
                        textOverflow: 'ellipsis', whiteSpace: 'nowrap', lineHeight: 1.4,
                        cursor: 'pointer',
                      }}
                      onMouseEnter={e => e.currentTarget.style.background = 'oklch(0.87 0.04 250)'}
                      onMouseLeave={e => e.currentTarget.style.background = 'oklch(0.93 0.03 250)'}
                    >{w ? w.firstname : '—'}</div>
                  )
                })}
                {dayRows.length > 2 && (
                  <div style={{ fontSize: 10, color: C.textDim, lineHeight: 1.4 }}>+{dayRows.length - 2}</div>
                )}
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ── Admin Timesheets Tab ─────────────────────────────────────────────────────

function AdminTimesheetsTab() {
  const { t } = useLanguage()
  const now = new Date()
  const [filters, setFilters] = useState({
    from: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`,
    to:   localToday(),
    workerId: '', projectId: '',
  })
  const [rows,     setRows]     = useState([])
  const [workers,  setWorkers]  = useState([])
  const [projects, setProjects] = useState([])
  const [workerProjectIds, setWorkerProjectIds] = useState({})
  const [loading,  setLoading]  = useState(false)
  const [editRow,  setEditRow]  = useState(null)
  const [showAdd,  setShowAdd]  = useState(false)
  const [addDate,  setAddDate]  = useState(null)
  const [viewMode, setViewMode] = useState('table')

  useEffect(() => {
    supabase.from('users').select('id,firstname,name').neq('role','admin').order('name')
      .then(({ data }) => setWorkers(data || []))
    supabase.from('projects').select('id,name,project_codes(id,code,label)').order('name')
      .then(({ data }) => setProjects(data || []))
    supabase.from('worker_projects').select('worker_id,project_id')
      .then(({ data }) => {
        const map = {}
        ;(data || []).forEach(r => {
          if (!map[r.worker_id]) map[r.worker_id] = new Set()
          map[r.worker_id].add(r.project_id)
        })
        setWorkerProjectIds(map)
      })
  }, [])

  const fetchTimesheets = useCallback(async () => {
    setLoading(true)
    let q = supabase.from('timesheets').select('*, project_codes(code, label)')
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
    if (!confirm(t('ts.deleteConfirm'))) return
    await supabase.from('timesheets').delete().eq('id', id)
    fetchTimesheets()
  }

  function openAddForDate(dateStr) { setAddDate(dateStr); setShowAdd(true) }
  function setF(k) { return v => setFilters(f => ({ ...f, [k]: v })) }

  const viewToggleStyle = (active) => ({
    padding: '6px 8px', borderRadius: 6, border: 'none', cursor: 'pointer',
    background: active ? C.surfaceHov : 'transparent',
    color: active ? C.textPrimary : C.textDim,
    display: 'flex', alignItems: 'center', transition: 'background 0.1s',
  })

  return (
    <div>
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
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 16, marginBottom: 24, flexWrap: 'wrap' }}>
        <div>
          <div style={{ fontSize: 18, fontWeight: 700, color: C.textPrimary }}>{t('ts.title')}</div>
          <div style={{ fontSize: 13, color: C.textDim, marginTop: 3 }}>{t('ts.subtitle')}</div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: 3, display: 'flex' }}>
            <button onClick={() => setViewMode('table')} style={viewToggleStyle(viewMode === 'table')}>
              <svg width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
                <path d="M3 10h18M3 6h18M3 14h18M3 18h18" />
              </svg>
            </button>
            <button onClick={() => setViewMode('calendar')} style={viewToggleStyle(viewMode === 'calendar')}>
              <svg width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
                <path d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
              </svg>
            </button>
          </div>
          <PrimaryBtn onClick={() => { setAddDate(null); setShowAdd(true) }}>
            <svg width="13" height="13" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
              <path d="M12 4v16m8-8H4" />
            </svg>
            {t('ts.addDay')}
          </PrimaryBtn>
        </div>
      </div>

      {/* Filters */}
      <div style={{
        background: C.surface, border: `1px solid ${C.border}`,
        borderRadius: 12, padding: 16, marginBottom: 20,
        display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'flex-end',
      }}>
        <div>
          <label style={labelStyle}>{t('ts.from')}</label>
          <input type="date" value={filters.from} onChange={e => setF('from')(e.target.value)} style={{ ...inputStyle, width: 'auto' }} />
        </div>
        <div>
          <label style={labelStyle}>{t('ts.to')}</label>
          <input type="date" value={filters.to} onChange={e => setF('to')(e.target.value)} style={{ ...inputStyle, width: 'auto' }} />
        </div>
        <div>
          <label style={labelStyle}>{t('table.worker')}</label>
          <select value={filters.workerId} onChange={e => setF('workerId')(e.target.value)} style={{ ...inputStyle, width: 'auto' }}>
            <option value="">{t('ts.allWorkers')}</option>
            {workers.map(w => <option key={w.id} value={w.id}>{w.firstname} {w.name}</option>)}
          </select>
        </div>
        <div>
          <label style={labelStyle}>{t('table.project')}</label>
          <select value={filters.projectId} onChange={e => setF('projectId')(e.target.value)} style={{ ...inputStyle, width: 'auto' }}>
            <option value="">{t('ts.allProjects')}</option>
            {projects.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
        <div style={{ marginRight: 'auto', fontSize: 12, color: C.textDim, paddingBottom: 2 }}>
          {t('ts.records').replace('{n}', rows.length)}
        </div>
      </div>

      {/* Content */}
      {loading ? <Spinner /> : viewMode === 'calendar' ? (
        <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 12, padding: 20 }}>
          <MonthCalendar rows={rows} workers={workers} onEdit={row => setEditRow(row)} onAdd={dateStr => openAddForDate(dateStr)} />
        </div>
      ) : (
        <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 12, overflowX: 'auto' }}>
          <table style={{ width: '100%', minWidth: 680, borderCollapse: 'collapse' }}>
            <thead>
              <tr>
                {[t('table.worker'), t('table.date'), t('table.project'), t('projTab.activityCode'), t('table.checkin'), t('table.checkout'), t('table.duration'), t('table.anomaly'), ''].map(h => (
                  <th key={h} style={thStyle}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={9} style={{ ...tdStyle, textAlign: 'center', padding: '40px 14px', color: C.textDim }}>
                    {t('ts.noRecords')}
                  </td>
                </tr>
              ) : rows.map(row => {
                const worker  = workers.find(w => w.id === row.worker_id)
                const project = projects.find(p => p.id === row.project_id)
                const dur     = row.is_anomaly ? null : getDuration(row.check_in, row.check_out)
                const anomaly = getAnomaly(row)
                return (
                  <tr key={row.id} className="tr-hover" style={row.is_anomaly ? { opacity: 0.75 } : {}}>
                    <td style={{ ...tdStyle, color: C.textPrimary, fontWeight: 600 }}>
                      {worker ? `${worker.firstname} ${worker.name}` : '—'}
                    </td>
                    <td style={tdStyle}>{formatDate(row.date)}</td>
                    <td style={{ ...tdStyle, color: C.textPrimary }}>{project?.name || '—'}</td>
                    <td style={tdStyle}>
                      {row.project_codes?.code ? (
                        <span style={{ fontFamily: 'ui-monospace, monospace', fontSize: 11, color: C.accent, fontWeight: 600 }}>
                          {row.project_codes.code}
                        </span>
                      ) : '—'}
                    </td>
                    <td style={tdStyle}>{formatTime(row.check_in)}</td>
                    <td style={tdStyle}>{formatTime(row.check_out)}</td>
                    <td style={{ ...tdStyle, fontFamily: 'ui-monospace, monospace', color: C.accent }}>
                      {dur ? formatElapsed(dur) : '—'}
                    </td>
                    <td style={tdStyle}>
                      {anomaly && (
                        <span style={{
                          background: anomaly === 'ANOMALY' ? 'oklch(0.20 0.05 55)' : C.errorBg,
                          color: anomaly === 'ANOMALY' ? 'oklch(0.75 0.16 55)' : C.errorText,
                          border: `1px solid ${anomaly === 'ANOMALY' ? 'oklch(0.38 0.12 55)' : C.errorBorder}`,
                          fontSize: 10, fontWeight: 600, padding: '2px 8px', borderRadius: 20,
                        }}>{anomaly === 'ANOMALY' ? t('anomaly.anomaly') : anomaly}</span>
                      )}
                    </td>
                    <td style={{ ...tdStyle, borderBottom: `1px solid ${C.border}` }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        <button onClick={() => setEditRow(row)} title={t('ts.correctRecord')}
                          style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.textDim, padding: 4, display: 'flex' }}
                          onMouseEnter={e => e.currentTarget.style.color = C.accent}
                          onMouseLeave={e => e.currentTarget.style.color = C.textDim}
                        >
                          <svg width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
                            <path d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" />
                          </svg>
                        </button>
                        <button onClick={() => handleDelete(row.id)} title={t('ts.deleteRecord')}
                          style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.textDim, padding: 4, display: 'flex' }}
                          onMouseEnter={e => e.currentTarget.style.color = C.errorText}
                          onMouseLeave={e => e.currentTarget.style.color = C.textDim}
                        >
                          <svg width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24">
                            <path d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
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

// ── Holidays tab ────────────────────────────────────────────────────────────
// Manual, admin-only holidays list — nothing from the Hebcal API counts toward
// the יעד/working-days calculation until explicitly confirmed here.

function HolidaysTab() {
  const { t, lang } = useLanguage()
  const [year, setYear] = useState(new Date().getFullYear())
  const [rows, setRows] = useState([])
  const [loading, setLoading] = useState(true)
  const [suggestions, setSuggestions] = useState([])
  const [newDateFrom, setNewDateFrom] = useState(localToday())
  const [newDateTo, setNewDateTo] = useState(localToday())
  const [newLabel, setNewLabel] = useState('')
  const [saving, setSaving] = useState(false)
  const locale = { he: 'he-IL', en: 'en-US', ru: 'ru-RU' }[lang] || 'en-US'

  const load = useCallback(async () => {
    setLoading(true)
    const [holidayRows, hebcal] = await Promise.all([
      fetchHolidayRows(year),
      fetchHebcalSuggestions(year),
    ])
    setRows(holidayRows)
    const confirmedDates = new Set(holidayRows.map(h => h.date))
    setSuggestions(hebcal.filter(s => !confirmedDates.has(s.date)))
    setLoading(false)
  }, [year])

  useEffect(() => { load() }, [load])

  function datesInRange(from, to) {
    const start = from <= to ? from : to
    const end   = from <= to ? to : from
    const dates = []
    let cur = new Date(start + 'T00:00')
    const last = new Date(end + 'T00:00')
    while (cur <= last) {
      dates.push(`${cur.getFullYear()}-${String(cur.getMonth() + 1).padStart(2, '0')}-${String(cur.getDate()).padStart(2, '0')}`)
      cur.setDate(cur.getDate() + 1)
    }
    return dates
  }

  // `date` can be a single day or a { from, to } range — a company holiday
  // (e.g. Sukkot week) is usually several consecutive days, not added one by one.
  async function handleAdd(date, label) {
    if (!label?.trim()) return
    const dates = typeof date === 'string' ? [date] : datesInRange(date.from, date.to)
    if (dates.length === 0) return
    setSaving(true)
    await supabase.from('holidays').upsert(
      dates.map(d => ({ date: d, label: label.trim() })),
      { onConflict: 'date' }
    )
    setNewLabel('')
    setSaving(false)
    load()
  }

  async function handleDelete(id) {
    await supabase.from('holidays').delete().eq('id', id)
    load()
  }

  const years = []
  const ny = new Date().getFullYear()
  for (let y = ny - 1; y <= ny + 2; y++) years.push(y)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      <div>
        <h2 style={{ fontSize: 20, fontWeight: 700, color: C.textPrimary }}>{t('holidays.title')}</h2>
        <p style={{ fontSize: 13, color: C.textDim, marginTop: 2 }}>{t('holidays.subtitle')}</p>
      </div>

      <div style={{ width: 140 }}>
        <label style={labelStyle}>{t('holidays.year')}</label>
        <select value={year} onChange={e => setYear(Number(e.target.value))} style={inputStyle}>
          {years.map(y => <option key={y} value={y}>{y}</option>)}
        </select>
      </div>

      {/* Add manually — a range of consecutive days (e.g. a whole holiday week), not one by one */}
      <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 10, padding: 16, display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'flex-end' }}>
        <div style={{ width: 160 }}>
          <label style={labelStyle}>{t('ts.from')}</label>
          <DatePicker value={newDateFrom} onChange={v => { setNewDateFrom(v); if (newDateTo < v) setNewDateTo(v) }} />
        </div>
        <div style={{ width: 160 }}>
          <label style={labelStyle}>{t('ts.to')}</label>
          <DatePicker value={newDateTo} onChange={v => { setNewDateTo(v); if (v < newDateFrom) setNewDateFrom(v) }} />
        </div>
        <div style={{ flex: 1, minWidth: 180 }}>
          <label style={labelStyle}>{t('holidays.label')}</label>
          <input value={newLabel} onChange={e => setNewLabel(e.target.value)} placeholder={t('holidays.labelPlaceholder')} style={inputStyle} />
        </div>
        <PrimaryBtn onClick={() => handleAdd({ from: newDateFrom, to: newDateTo }, newLabel)} disabled={saving || !newLabel.trim()}>{t('common.add')}</PrimaryBtn>
      </div>

      {loading ? <Spinner /> : (
        <>
          {/* Confirmed holidays */}
          <div>
            <p style={{ fontSize: 13, fontWeight: 600, color: C.textPrimary, marginBottom: 10 }}>{t('holidays.confirmed')}</p>
            {rows.length === 0 ? (
              <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 10, padding: '24px 16px', textAlign: 'center', color: C.textDim, fontSize: 14 }}>
                {t('holidays.noHolidays')}
              </div>
            ) : (
              <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 10, overflow: 'hidden' }}>
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                    <thead><tr>
                      <th style={thStyle}>{t('holidays.date')}</th>
                      <th style={thStyle}>{t('holidays.label')}</th>
                      <th style={thStyle} />
                    </tr></thead>
                    <tbody>
                      {rows.map(h => (
                        <tr key={h.id}>
                          <td style={tdStyle}>{new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(h.date + 'T00:00'))}</td>
                          <td style={{ ...tdStyle, color: C.textPrimary, fontWeight: 500 }}>{h.label}</td>
                          <td style={tdStyle}>
                            <button onClick={() => handleDelete(h.id)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: C.textDim, display: 'flex' }}
                              onMouseEnter={e => e.currentTarget.style.color = C.errorText}
                              onMouseLeave={e => e.currentTarget.style.color = C.textDim}>
                              <svg width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" viewBox="0 0 24 24"><path d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg>
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>

          {/* Hebcal suggestions — review only, never auto-applied */}
          <div>
            <p style={{ fontSize: 13, fontWeight: 600, color: C.textPrimary, marginBottom: 2 }}>{t('holidays.suggestions')}</p>
            <p style={{ fontSize: 11.5, color: C.textDim, marginBottom: 10 }}>{t('holidays.suggestionsHint')}</p>
            {suggestions.length === 0 ? (
              <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 10, padding: '24px 16px', textAlign: 'center', color: C.textDim, fontSize: 14 }}>
                {t('holidays.noSuggestions')}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {suggestions.map(s => (
                  <div key={s.date} style={{ display: 'flex', alignItems: 'center', gap: 10, background: C.surface, border: `1px solid ${C.border}`, borderRadius: 8, padding: '9px 14px', flexWrap: 'wrap' }}>
                    <span style={{ fontSize: 13, fontFamily: 'ui-monospace, monospace', color: C.textMuted, minWidth: 100 }}>
                      {new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(s.date + 'T00:00'))}
                    </span>
                    <span style={{ flex: 1, fontSize: 13, color: C.textPrimary }}>{s.label}</span>
                    <button onClick={() => handleAdd(s.date, s.label)} style={{ background: C.accentBg, border: `1px solid ${C.accentBorder}`, color: C.accent, borderRadius: 6, padding: '5px 12px', fontSize: 12, fontWeight: 600, cursor: 'pointer', fontFamily: 'inherit' }}>
                      {t('holidays.confirm')}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  )
}

// ── Main ─────────────────────────────────────────────────────────────────────

export default function AdminPage() {
  const [tab, setTab] = useState('overview')
  const { t } = useLanguage()

  const TABS = [
    { id: 'overview',    label: t('admin.tab.overview'),    icon: 'M3 12l2-2m0 0l7-7 7 7M5 10v10a1 1 0 001 1h3m10-11l2 2m-2-2v10a1 1 0 01-1 1h-3m-6 0a1 1 0 001-1v-4a1 1 0 011-1h2a1 1 0 011 1v4a1 1 0 001 1m-6 0h6' },
    { id: 'supervisors', label: t('admin.tab.users'),       icon: 'M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0z' },
    { id: 'timesheets',  label: t('admin.tab.timesheets'),  icon: 'M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4' },
    { id: 'projects',    label: t('admin.tab.projects'),    icon: 'M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4' },
    { id: 'holidays',    label: t('admin.tab.holidays'),    icon: 'M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z' },
  ]

  return (
    <AppLayout role="admin" tabs={TABS} activeTab={tab} onTabChange={setTab}>
      {tab === 'overview'    && <OverviewTab />}
      {tab === 'supervisors' && <SupervisorsTab />}
      {tab === 'timesheets'  && <AdminTimesheetsTab />}
      {tab === 'projects'    && <ProjectsTab />}
      {tab === 'holidays'    && <HolidaysTab />}
    </AppLayout>
  )
}
