import { Navigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'

export default function ProtectedRoute({ children, allowedRole }) {
  const { user, profile, loading } = useAuth()

  if (loading) {
    return (
      <div className="min-h-screen bg-gray-900 flex items-center justify-center">
        <div className="w-8 h-8 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }

  if (!user || !profile) return <Navigate to="/" replace />

  if (allowedRole && profile.role !== allowedRole) {
    const redirectMap = { admin: '/admin', supervisor: '/supervisor', worker: '/worker', planning: '/planning' }
    return <Navigate to={redirectMap[profile.role] || '/'} replace />
  }

  return children
}
