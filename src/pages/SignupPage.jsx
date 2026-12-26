import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useLanguage } from '../context/LanguageContext'
import LanguageSelector from '../components/LanguageSelector'

const C = {
  bg:          'oklch(0.99 0.002 240)',
  inputBg:     'oklch(0.97 0.005 240)',
  inputBorder: 'oklch(0.86 0.018 240)',
  inputFocus:  'oklch(0.32 0.12 250)',
  accent:      'oklch(0.32 0.12 250)',
  accentHover: 'oklch(0.26 0.11 250)',
  textPrimary: 'oklch(0.22 0.07 255)',
  textMuted:   'oklch(0.45 0.05 250)',
  textDim:     'oklch(0.62 0.03 245)',
  errorBg:     'oklch(0.96 0.02 15)',
  errorBorder: 'oklch(0.78 0.12 15)',
  errorText:   'oklch(0.38 0.18 15)',
}

function TextInput({ style, ...props }) {
  const [focused, setFocused] = useState(false)
  return (
    <input
      {...props}
      style={{
        width: '100%',
        boxSizing: 'border-box',
        background: C.inputBg,
        border: `1px solid ${focused ? C.inputFocus : C.inputBorder}`,
        borderRadius: 7,
        padding: '11px 14px',
        color: C.textPrimary,
        fontSize: 16,
        fontFamily: 'inherit',
        outline: 'none',
        transition: 'border-color 0.15s',
        ...style,
      }}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
    />
  )
}

function Field({ label, children }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <label style={{ fontSize: 13, fontWeight: 500, color: C.textMuted }}>{label}</label>
      {children}
    </div>
  )
}

export default function SignupPage() {
  const navigate = useNavigate()
  const { t, dir } = useLanguage()
  const [form, setForm] = useState({ firstname: '', name: '', username: '', password: '' })
  const [error, setError]       = useState('')
  const [loading, setLoading]   = useState(false)
  const [btnHover, setBtnHover] = useState(false)

  function set(field) {
    return e => setForm(f => ({ ...f, [field]: e.target.value }))
  }

  async function handleSubmit(e) {
    e.preventDefault()
    setError('')
    const username = form.username.trim()
    if (!form.firstname.trim() || !form.name.trim() || !username || !form.password) {
      setError(t('signup.fieldsRequired')); return
    }
    if (form.password.length < 6) { setError(t('signup.passwordTooShort')); return }
    setLoading(true)
    try {
      const internalEmail = `${username}@sitetrack.local`
      const { data, error: signUpErr } = await supabase.auth.signUp({
        email: internalEmail,
        password: form.password,
        options: { data: { username, firstname: form.firstname.trim(), name: form.name.trim() } }
      })
      if (signUpErr) throw signUpErr
      navigate('/worker')
    } catch (err) {
      setError(err.message || t('signup.error'))
    } finally {
      setLoading(false)
    }
  }

  const pageStyle = {
    minHeight: '100svh',
    background: C.bg,
    fontFamily: "'Heebo', sans-serif",
    display: 'flex',
    flexDirection: 'column',
    alignItems: 'center',
    justifyContent: 'center',
    padding: '2rem 1.5rem',
  }

  return (
    <div style={pageStyle}>
      {/* Language selector top-right */}
      <div style={{ position: 'fixed', top: 16, right: 16 }}>
        <LanguageSelector />
      </div>

      <div style={{ width: '100%', maxWidth: 380 }}>

        {/* Header */}
        <div style={{ textAlign: 'center', marginBottom: '2.5rem' }}>
          <img
            src="/logo.jfif"
            alt="ELTA"
            style={{ display: 'block', width: 76, height: 76, borderRadius: 14, objectFit: 'cover', margin: '0 auto 1.125rem' }}
          />
          <div style={{
            fontFamily: "'Barlow Condensed', sans-serif",
            fontSize: '1.75rem',
            fontWeight: 700,
            color: C.textPrimary,
            letterSpacing: '-0.01em',
            lineHeight: 1.1,
          }}>
            ELTA Projects Tracker
          </div>
          <div style={{ fontSize: 13.5, color: C.textDim, marginTop: 6 }}>
            {t('signup.subtitle')}
          </div>
        </div>

        {/* Divider */}
        <div style={{ height: 1, background: C.inputBorder, marginBottom: '2rem', opacity: 0.6 }} />

        {/* Form */}
        <form dir={dir} onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: '1.125rem' }}>

          {/* Name row */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.75rem' }}>
            <Field label={t('signup.firstname')}>
              <TextInput
                type="text"
                value={form.firstname}
                onChange={set('firstname')}
                placeholder={t('signup.firstnamePlaceholder')}
              />
            </Field>
            <Field label={t('signup.lastname')}>
              <TextInput
                type="text"
                value={form.name}
                onChange={set('name')}
                placeholder={t('signup.lastnamePlaceholder')}
              />
            </Field>
          </div>

          <Field label={t('signup.username')}>
            <TextInput
              type="text"
              autoComplete="username"
              value={form.username}
              onChange={set('username')}
              placeholder={t('signup.usernamePlaceholder')}
            />
          </Field>

          <Field label={t('signup.password')}>
            <TextInput
              type="password"
              value={form.password}
              onChange={set('password')}
              placeholder={t('signup.passwordPlaceholder')}
            />
          </Field>

          {error && (
            <div style={{
              background: C.errorBg,
              border: `1px solid ${C.errorBorder}`,
              borderRadius: 7,
              padding: '10px 14px',
              color: C.errorText,
              fontSize: 13.5,
            }}>
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            onMouseEnter={() => setBtnHover(true)}
            onMouseLeave={() => setBtnHover(false)}
            style={{
              width: '100%',
              background: btnHover && !loading ? C.accentHover : C.accent,
              color: 'oklch(0.98 0.005 240)',
              fontFamily: "'Heebo', sans-serif",
              fontSize: 15,
              fontWeight: 600,
              border: 'none',
              borderRadius: 7,
              padding: '11px 14px',
              cursor: loading ? 'not-allowed' : 'pointer',
              opacity: loading ? 0.65 : 1,
              transition: 'background 0.15s, opacity 0.15s',
              marginTop: 4,
            }}
          >
            {loading ? t('signup.submitting') : t('signup.submit')}
          </button>
        </form>

        <p style={{ textAlign: 'center', fontSize: 13, color: C.textDim, marginTop: '1.5rem', direction: dir }}>
          {t('signup.hasAccount')}{' '}
          <Link to="/" style={{ color: C.inputFocus, fontWeight: 500, textDecoration: 'none' }}>
            {t('signup.loginLink')}
          </Link>
        </p>

      </div>
    </div>
  )
}
