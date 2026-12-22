import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuthStore } from '../store/authStore';
import { disconnectSocket } from '../store/socketStore';
import client from '../api/client';
import NotificationBell from './NotificationBell';

export default function Navbar() {
  const { user, clearSession } = useAuthStore();
  const navigate = useNavigate();
  const [darkMode, setDarkMode] = useState(() => {
    try {
      return localStorage.getItem('smart-queue-theme') === 'dark';
    } catch {
      return false;
    }
  });
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      localStorage.setItem('smart-queue-theme', darkMode ? 'dark' : 'light');
    } catch {
      // Theme still works for the current page when storage is unavailable.
    }
  }, [darkMode]);

  const handleLogout = async () => {
    setMobileMenuOpen(false);
    try {
      await client.post('/auth/logout'); // revokes the cookie's token server-side
    } catch {
      // ignore network errors on logout
    }
    disconnectSocket();
    clearSession();
    navigate('/login');
  };

  const roleHome = { CUSTOMER: '/dashboard', STAFF: '/staff', ADMIN: '/admin' }[user?.role] || '/';
  const closeMobileMenu = () => setMobileMenuOpen(false);

  return (
    <nav className="border-b border-slate-200 bg-white">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
        <Link to={user ? roleHome : '/'} className="whitespace-nowrap text-lg font-semibold text-brand-700">
          Smart Queue
        </Link>
        <div className="flex min-w-0 items-center gap-2 sm:gap-4">
          {user ? (
            <>
              <div className="hidden items-center gap-4 sm:flex">
                <RoleLinks user={user} />
              </div>
              <NotificationBell />
              <div className="hidden items-center gap-3 sm:flex">
                <ThemeButton darkMode={darkMode} onClick={() => setDarkMode((enabled) => !enabled)} />
                <span className="max-w-36 truncate text-sm text-slate-500">{user.name}</span>
                <button type="button" onClick={handleLogout} className="btn-secondary">Logout</button>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen((open) => !open)}
                className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50 sm:hidden"
                aria-label={mobileMenuOpen ? 'Close navigation menu' : 'Open navigation menu'}
                aria-expanded={mobileMenuOpen}
                aria-controls="mobile-navigation"
              >
                <MenuIcon open={mobileMenuOpen} />
              </button>
            </>
          ) : (
            <>
              <Link to="/login" className="text-sm text-slate-600 hover:text-brand-600">Login</Link>
              <Link to="/register" className="btn-primary px-3 sm:px-4">Sign up</Link>
            </>
          )}
        </div>
      </div>
      {user && mobileMenuOpen && (
        <div id="mobile-navigation" className="border-t border-slate-100 bg-white px-4 py-3 shadow-sm sm:hidden">
          <div className="mb-3 border-b border-slate-100 pb-3">
            <p className="text-sm font-semibold text-slate-900">{user.name}</p>
            <p className="mt-0.5 truncate text-xs text-slate-500">{user.email}</p>
          </div>
          <div className="grid gap-1">
            <RoleLinks user={user} onNavigate={closeMobileMenu} mobile />
            <Link to="/profile" onClick={closeMobileMenu} className="rounded-lg px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50">Profile</Link>
            <ThemeButton darkMode={darkMode} onClick={() => setDarkMode((enabled) => !enabled)} mobile />
            <button type="button" onClick={handleLogout} className="mt-1 rounded-lg px-3 py-2.5 text-left text-sm font-medium text-red-700 hover:bg-red-50">Log out</button>
          </div>
        </div>
      )}
    </nav>
  );
}

function RoleLinks({ user, onNavigate, mobile = false }) {
  const className = mobile
    ? 'rounded-lg px-3 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50'
    : 'text-sm font-medium text-slate-600 transition hover:text-brand-700';
  return (
    <>
      {user.role === 'CUSTOMER' && (
        <>
          <Link to="/dashboard" onClick={onNavigate} className={className}>Dashboard</Link>
          <Link to="/book" onClick={onNavigate} className={className}>Book an appointment</Link>
        </>
      )}
      {user.role === 'STAFF' && <Link to="/staff" onClick={onNavigate} className={className}>Staff</Link>}
      {user.role === 'ADMIN' && <Link to="/admin" onClick={onNavigate} className={className}>Admin</Link>}
    </>
  );
}

function ThemeButton({ darkMode, onClick, mobile = false }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={mobile
        ? 'flex items-center gap-2 rounded-lg px-3 py-2.5 text-left text-sm font-medium text-slate-700 hover:bg-slate-50'
        : 'rounded-full p-2 text-slate-600 transition hover:bg-slate-100 hover:text-brand-700'}
      aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
      title={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
    >
      <ThemeIcon darkMode={darkMode} />
      {mobile && (darkMode ? 'Light appearance' : 'Dark appearance')}
    </button>
  );
}

function ThemeIcon({ darkMode }) {
  return darkMode ? (
    <svg aria-hidden="true" className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2m0 16v2M4.93 4.93l1.42 1.42m11.3 11.3 1.42 1.42M2 12h2m16 0h2M4.93 19.07l1.42-1.42m11.3-11.3 1.42-1.42" strokeLinecap="round" />
    </svg>
  ) : (
    <svg aria-hidden="true" className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
      <path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5 8.6 8.6 0 1 0 20.5 14.2Z" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function MenuIcon({ open }) {
  return open ? (
    <svg aria-hidden="true" className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="m6 6 12 12M18 6 6 18" strokeLinecap="round" />
    </svg>
  ) : (
    <svg aria-hidden="true" className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M4 7h16M4 12h16M4 17h16" strokeLinecap="round" />
    </svg>
  );
}
