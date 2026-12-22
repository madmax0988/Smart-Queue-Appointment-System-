import { Link } from 'react-router-dom';
import { useAuthStore } from '../store/authStore';
import { roleHome } from '../utils/roles';

export default function NotFound() {
  const user = useAuthStore((s) => s.user);
  return (
    <div className="mx-auto mt-24 max-w-md px-4 text-center" data-testid="not-found">
      <p className="text-5xl font-bold text-brand-600">404</p>
      <h1 className="mt-3 text-2xl font-semibold">Page not found</h1>
      <p className="mt-2 text-slate-500">The page you&apos;re looking for doesn&apos;t exist or has moved.</p>
      <Link to={user ? roleHome(user.role) : '/'} className="btn-primary mt-6">
        {user ? 'Go to my dashboard' : 'Back to home'}
      </Link>
    </div>
  );
}
