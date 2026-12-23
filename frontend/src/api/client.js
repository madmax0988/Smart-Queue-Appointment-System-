import axios from 'axios';
import { useAuthStore } from '../store/authStore';

const client = axios.create({
  baseURL: import.meta.env.VITE_API_URL || 'http://localhost:4000/api',
  withCredentials: true, // send the HttpOnly refresh cookie to /auth/*
});

// One shared in-flight refresh, so parallel 401s (and the startup restore)
// rotate the cookie once instead of racing each other.
let refreshingPromise = null;

export function refreshSession() {
  if (!refreshingPromise) {
    refreshingPromise = axios
      .post(`${client.defaults.baseURL}/auth/refresh`, null, { withCredentials: true })
      .then(({ data }) => {
        useAuthStore.getState().setSession(data.data.user, data.data.accessToken);
        return data.data;
      })
      .finally(() => { refreshingPromise = null; });
  }
  return refreshingPromise;
}

/** Restores a remembered session on page load; signs out if the cookie is gone/expired. */
export async function restoreSession() {
  const { user, ready, clearSession } = useAuthStore.getState();
  if (!user || ready) return;
  try {
    await refreshSession();
  } catch (err) {
    // Only a definite rejection signs the user out; a network blip keeps them
    // remembered so the next request can retry.
    if (err?.response) clearSession();
    else useAuthStore.setState({ ready: true });
  }
}

client.interceptors.request.use((config) => {
  const { accessToken } = useAuthStore.getState();
  if (accessToken) config.headers.Authorization = `Bearer ${accessToken}`;
  return config;
});

client.interceptors.response.use(
  (res) => res,
  async (error) => {
    const { response, config } = error;
    const isAuthCall = config?.url?.startsWith('/auth/');
    if (response?.status === 401 && !config._retried && !isAuthCall) {
      config._retried = true;
      const { user, clearSession } = useAuthStore.getState();
      if (!user) return Promise.reject(error); // nobody signed in: nothing to refresh
      try {
        const { accessToken } = await refreshSession();
        config.headers.Authorization = `Bearer ${accessToken}`;
        return client(config);
      } catch (refreshErr) {
        clearSession();
        return Promise.reject(refreshErr);
      }
    }
    return Promise.reject(error);
  }
);

export function getErrorMessage(error) {
  if (error?.response?.data?.message) return error.response.data.message;
  if (!error?.response) return 'Could not reach the server. Please check your connection and try again.';
  return error?.message || 'Something went wrong. Please try again.';
}

export default client;
