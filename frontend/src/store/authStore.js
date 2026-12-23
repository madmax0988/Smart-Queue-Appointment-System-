import { create } from 'zustand';
import { disconnectSocket } from './socketStore';

const STORAGE_KEY = 'smart-queue-auth';

// Only the (non-secret) user profile is persisted, so the UI can render the
// right chrome immediately. The access token lives in memory only, and the
// refresh token is an HttpOnly cookie that JavaScript cannot read.
function loadUser() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    // Older versions stored tokens here too; rewrite without them.
    if (parsed.accessToken || parsed.refreshToken) persistUser(parsed.user || null);
    return parsed.user || null;
  } catch {
    return null;
  }
}

function persistUser(user) {
  try {
    if (user) localStorage.setItem(STORAGE_KEY, JSON.stringify({ user }));
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    // ignore storage failures (private mode, quota, etc.)
  }
}

const initialUser = loadUser();

export const useAuthStore = create((set) => ({
  user: initialUser,
  accessToken: null,
  // False while a remembered user's session is being restored from the cookie.
  ready: !initialUser,
  setSession: (user, accessToken) => {
    persistUser(user);
    set({ user, accessToken, ready: true });
  },
  clearSession: () => {
    persistUser(null);
    set({ user: null, accessToken: null, ready: true });
    disconnectSocket();
  },
}));
