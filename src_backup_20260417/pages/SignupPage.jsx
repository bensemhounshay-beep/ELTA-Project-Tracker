import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'

export default function SignupPage() {
  const navigate = useNavigate()
  const [form, setForm] = useState({ firstname: '', name: '', email: '', password: '' })
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [emailSent, setEmailSent] = useState(false)

  function set(field) {
    return e => setForm(f => ({ ...f, [field]: e.target.value }))
  }

  async function handleSubmit(e) {
    e.preventDefault()
    setError('')
    setLoading(true)
    try {
      const { data, error: signUpErr } = await supabase.auth.signUp({
        email: form.email.trim(),
        password: form.password,
        options: {
          data: {
            firstname: form.firstname.trim(),
            name: form.name.trim()
          }
        }
      })

      if (signUpErr) throw signUpErr

      // If session returned immediately (email confirmation disabled)
      if (data.session) {
        navigate('/worker')
        return
      }

      // Email confirmation required
      setEmailSent(true)
    } catch (err) {
      setError(err.message || 'הרישום נכשל')
    } finally {
      setLoading(false)
    }
  }

  if (emailSent) {
    return (
      <div className="min-h-screen bg-gray-900 flex flex-col items-center justify-center px-4">
        <div className="w-full max-w-sm text-center">
          <div className="inline-flex items-center justify-center w-16 h-16 bg-green-900/40 border border-green-700 rounded-2xl mb-4">
            <svg className="w-8 h-8 text-green-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
            </svg>
          </div>
          <h2 className="text-xl font-bold text-white mb-2">בדוק את האימייל שלך</h2>
          <p className="text-gray-400 text-sm mb-6">
            שלחנו קישור אישור ל <span className="text-white font-medium">{form.email}</span>.
            לחץ על הקישור לאימות החשבון.
          </p>
          <Link to="/" className="text-blue-400 hover:text-blue-300 text-sm font-medium transition-colors">
            חזרה לכניסה
          </Link>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-gray-900 flex flex-col items-center justify-center px-4">
      <div className="w-full max-w-sm">
        {/* Logo */}
        <div className="text-center mb-8">
          <img src="/logo.jfif" alt="ELTA" className="w-16 h-16 rounded-2xl object-cover mb-4 mx-auto shadow-lg" />
          <h1 className="text-2xl font-bold text-white">צור חשבון</h1>
          <p className="text-gray-400 mt-1 text-sm">ELTA Projects Tracker — רישום עובד</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-sm font-medium text-gray-400 mb-1">שם פרטי</label>
              <input
                type="text"
                required
                value={form.firstname}
                onChange={set('firstname')}
                placeholder="יוסי"
                className="w-full bg-gray-800 border border-gray-700 rounded-xl px-4 py-3 text-white placeholder-gray-500 focus:outline-none focus:border-blue-500 transition-colors"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-gray-400 mb-1">שם משפחה</label>
              <input
                type="text"
                required
                value={form.name}
                onChange={set('name')}
                placeholder="כהן"
                className="w-full bg-gray-800 border border-gray-700 rounded-xl px-4 py-3 text-white placeholder-gray-500 focus:outline-none focus:border-blue-500 transition-colors"
              />
            </div>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-400 mb-1">אימייל</label>
            <input
              type="email"
              required
              value={form.email}
              onChange={set('email')}
              placeholder="yossi@company.com"
              className="w-full bg-gray-800 border border-gray-700 rounded-xl px-4 py-3 text-white placeholder-gray-500 focus:outline-none focus:border-blue-500 transition-colors"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-400 mb-1">סיסמה</label>
            <input
              type="password"
              required
              minLength={6}
              value={form.password}
              onChange={set('password')}
              placeholder="לפחות 6 תווים"
              className="w-full bg-gray-800 border border-gray-700 rounded-xl px-4 py-3 text-white placeholder-gray-500 focus:outline-none focus:border-blue-500 transition-colors"
            />
          </div>

          {error && (
            <div className="bg-red-900/40 border border-red-700 rounded-xl px-4 py-3 text-red-400 text-sm">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full bg-blue-500 hover:bg-blue-600 disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold rounded-xl px-4 py-3 transition-colors"
          >
            {loading ? 'יוצר חשבון…' : 'צור חשבון'}
          </button>
        </form>

        <p className="text-center text-sm text-gray-500 mt-6">
          כבר יש לך חשבון?{' '}
          <Link to="/" className="text-blue-400 hover:text-blue-300 font-medium transition-colors">
            כניסה
          </Link>
        </p>
      </div>
    </div>
  )
}
