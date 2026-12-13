import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import { AuthProvider, useAuth } from './context/AuthContext'
import { LanguageProvider } from './context/LanguageContext'
import ProtectedRoute from './components/ProtectedRoute'
import Login from './pages/Login'
import SignupPage from './pages/SignupPage'
import WorkerPage from './pages/WorkerPage'
import SupervisorPage from './pages/SupervisorPage'
import AdminPage from './pages/AdminPage'
import PlanningPage from './pages/PlanningPage'

function RootRedirect() {
  const { user, profile, loading } = useAuth()

  if (loading) {
    return (
      <div style={{ minHeight: '100svh', background: 'oklch(0.99 0.002 240)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ width: 32, height: 32, borderRadius: '50%', border: '2.5px solid oklch(0.88 0.015 240)', borderTopColor: 'oklch(0.32 0.12 250)', animation: 'spin 0.7s linear infinite' }} />
        <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
      </div>
    )
  }

  if (!user || !profile) return <Login />

  const redirectMap = { admin: '/admin', supervisor: '/supervisor', worker: '/worker', planning: '/planning' }
  return <Navigate to={redirectMap[profile.role] || '/'} replace />
}

export default function App() {
  return (
    <BrowserRouter>
      <LanguageProvider>
      <AuthProvider>
        <Routes>
          <Route path="/" element={<RootRedirect />} />
          <Route
            path="/worker"
            element={
              <ProtectedRoute allowedRole="worker">
                <WorkerPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/supervisor"
            element={
              <ProtectedRoute allowedRole="supervisor">
                <SupervisorPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin"
            element={
              <ProtectedRoute allowedRole="admin">
                <AdminPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/planning"
            element={
              <ProtectedRoute allowedRole="planning">
                <PlanningPage />
              </ProtectedRoute>
            }
          />
          <Route path="/signup" element={<SignupPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AuthProvider>
      </LanguageProvider>
    </BrowserRouter>
  )
}
