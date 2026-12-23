import { Navigate, useLocation } from 'react-router-dom';
import { useAuthStore } from '../store/authStore';

export default function ProtectedRoute({ roles, children }) {
  const user = useAuthStore((s) => s.user);
  const ready = useAuthStore((s) => s.ready);
  const location = useLocation();

  // A remembered user is still being verified against the refresh cookie.
  if (!ready) return <div className="p-8 text-center text-slate-500" role="status">Restoring your session…</div>;

  // Remember where they were going so login can send them back there.
  if (!user) return <Navigate to="/login" replace state={{ from: location }} />;
  if (roles && !roles.includes(user.role)) return <Navigate to="/" replace />;

  return children;
}
