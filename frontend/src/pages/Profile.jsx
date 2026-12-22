import { useCallback, useEffect, useState } from 'react';
import client, { getErrorMessage } from '../api/client';
import { useAuthStore } from '../store/authStore';

export default function Profile() {
  const setSession = useAuthStore((state) => state.setSession);
  const [profile, setProfile] = useState(null);
  const [draftName, setDraftName] = useState('');
  const [editing, setEditing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadProfile = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const { data } = await client.get('/auth/me');
      setProfile(data.data);
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadProfile();
  }, [loadProfile]);

  const initials = profile?.name
    ?.split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('');

  const startEditing = () => {
    setDraftName(profile.name);
    setEditing(true);
    setError('');
    setNotice('');
  };

  const saveProfile = async (event) => {
    event.preventDefault();
    setSaving(true);
    setError('');
    setNotice('');
    try {
      const { data } = await client.patch('/auth/me', { name: draftName });
      setProfile(data.data.user);
      setDraftName(data.data.user.name);
      setSession(data.data.user, data.data.accessToken);
      setEditing(false);
      setNotice('Your profile name was updated.');
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <main className="mx-auto max-w-4xl px-4 py-6 sm:px-6 sm:py-9">
      <header className="mb-7">
        <p className="text-sm font-semibold text-brand-700">ACCOUNT</p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">Your profile</h1>
        <p className="mt-1 text-sm text-slate-500">Review the details associated with your Smart Queue account.</p>
      </header>

      {error && (
        <div role="alert" className="mb-5 flex flex-col gap-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700 sm:flex-row sm:items-center sm:justify-between">
          <span>{error}</span>
          {!profile && <button type="button" className="font-semibold underline" onClick={loadProfile} disabled={loading}>Try again</button>}
        </div>
      )}
      {notice && <p role="status" className="mb-5 rounded-lg bg-green-50 px-4 py-3 text-sm text-green-800">{notice}</p>}

      {loading && !profile && (
        <div role="status" className="card flex items-center gap-3 text-sm text-slate-500">
          <span className="h-5 w-5 animate-spin rounded-full border-2 border-brand-200 border-t-brand-600" />
          Loading your profile…
        </div>
      )}

      {profile && (
        <section aria-label="Profile details" className="card overflow-hidden p-0">
          <div className="flex flex-col gap-4 border-b border-slate-100 bg-gradient-to-r from-brand-50 to-white p-5 sm:flex-row sm:items-center sm:p-7">
            <div aria-hidden="true" className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-brand-600 text-xl font-bold text-white shadow-sm">
              {initials || '?'}
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-xl font-bold text-slate-900">{profile.name}</h2>
              <p className="mt-1 break-all text-sm text-slate-600">{profile.email}</p>
            </div>
            <div className="flex items-center gap-2 sm:ml-auto">
              <span className="w-fit rounded-full border border-brand-100 bg-white px-3 py-1 text-xs font-semibold capitalize text-brand-700">
                {profile.role.toLowerCase()}
              </span>
              {!editing && (
                <button type="button" className="btn-secondary px-3 py-1.5" onClick={startEditing}>Edit profile</button>
              )}
            </div>
          </div>

          <div className="divide-y divide-slate-100 px-5 sm:px-7">
            {editing ? (
              <form onSubmit={saveProfile} className="grid gap-3 py-4 sm:grid-cols-[12rem_1fr] sm:items-center sm:gap-4">
                <label className="text-sm font-medium text-slate-500" htmlFor="profile-name">Full name</label>
                <div>
                  <input
                    id="profile-name"
                    className="input"
                    value={draftName}
                    onChange={(event) => setDraftName(event.target.value)}
                    minLength={2}
                    maxLength={100}
                    required
                    autoComplete="name"
                    disabled={saving}
                  />
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button type="submit" className="btn-primary" disabled={saving || draftName.trim().length < 2}>
                      {saving ? 'Saving…' : 'Save changes'}
                    </button>
                    <button type="button" className="btn-secondary" onClick={() => setEditing(false)} disabled={saving}>Cancel</button>
                  </div>
                </div>
              </form>
            ) : (
              <dl><ProfileField label="Full name" value={profile.name} /></dl>
            )}
            <dl>
            <ProfileField label="Email address" value={profile.email} />
            <ProfileField label="Account type" value={profile.role.toLowerCase()} capitalize />
            </dl>
          </div>
          <div className="m-5 rounded-xl border border-blue-100 bg-blue-50/70 p-4 text-sm text-blue-900 sm:m-7">
            <p className="font-semibold">Profile information</p>
            <p className="mt-1 text-blue-800">You can update your name here. Email address and account type are read-only to protect account ownership and access.</p>
          </div>
        </section>
      )}
    </main>
  );
}

function ProfileField({ label, value, capitalize = false }) {
  return (
    <div className="grid gap-1 py-4 sm:grid-cols-[12rem_1fr] sm:items-center sm:gap-4">
      <dt className="text-sm font-medium text-slate-500">{label}</dt>
      <dd className={`break-words text-sm font-semibold text-slate-800 ${capitalize ? 'capitalize' : ''}`}>{value}</dd>
    </div>
  );
}
