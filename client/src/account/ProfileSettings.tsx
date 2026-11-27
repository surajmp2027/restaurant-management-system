import { useEffect, useState } from 'react';
import { Check, LogOut, UserRound, X } from 'lucide-react';
import { apiFetch } from '../api';
import { useLanguage } from '../i18n';

interface ProfileData {
  name: string;
  email: string;
  role: string;
  preferredLanguage?: string;
}

export default function ProfileSettings({
  scope,
  workspaceLabel,
  onSignOut,
  close,
}: {
  scope: 'hotel' | 'platform';
  workspaceLabel?: string;
  onSignOut?: () => void;
  close: () => void;
}) {
  const { language, setLanguage, languageNames, t } = useLanguage();
  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  const token = localStorage.getItem(scope === 'platform' ? 'websone-platform-token' : 'websone-token') || '';

  useEffect(() => {
    if (!token) return;
    const path = scope === 'platform' ? '/platform/session' : '/auth/profile';
    apiFetch<{ staff?: ProfileData; admin?: ProfileData }>(path, { token })
      .then((res) => {
        const data = res.staff || res.admin || null;
        if (data) {
          setProfile(data);
          setName(data.name || '');
        }
      })
      .catch(() => undefined);
  }, [scope, token]);

  const save = async () => {
    setSaving(true);
    setError('');
    setSaved(false);
    try {
      const path = scope === 'platform' ? '/platform/profile' : '/auth/profile';
      const body = scope === 'hotel' ? { name: name.trim() || profile?.name, preferredLanguage: language } : { preferredLanguage: language };
      await apiFetch(path, { method: 'PATCH', token, body });
      setSaved(true);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Preference could not be saved to your profile.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] grid place-items-center bg-ink/55 p-4">
      <section className="w-full max-w-md rounded-xl bg-white p-6 shadow-2xl">
        <header className="flex items-start justify-between">
          <div>
            <p className="mb-1 text-[9px] font-bold tracking-[.15em] text-moss">
              {scope === 'platform' ? 'PLATFORM ACCOUNT' : 'HOTEL ACCOUNT'}
            </p>
            <h2 className="m-0 font-display text-xl font-extrabold">{t('profile.title')}</h2>
          </div>
          <button onClick={close} aria-label="Close"><X size={18} /></button>
        </header>

        {profile && (
          <div className="mt-4 flex items-center gap-3 rounded-xl bg-paper p-3">
            <span className="grid h-10 w-10 place-items-center rounded-full bg-ink text-xs font-bold text-white">
              <UserRound size={16} />
            </span>
            <div className="min-w-0 flex-1">
              <b className="block truncate text-xs">{profile.name}</b>
              <small className="block truncate text-[11px] text-ink/55">{profile.email}</small>
              <span className="mt-1 inline-block rounded-full bg-leaf px-2 py-0.5 text-[9px] font-bold uppercase text-moss">
                {profile.role}{workspaceLabel ? ` · ${workspaceLabel}` : ''}
              </span>
            </div>
          </div>
        )}

        {scope === 'hotel' && (
          <label className="mt-4 block text-xs font-bold">
            Display name
            <input
              value={name}
              onChange={(e) => { setName(e.target.value); setSaved(false); }}
              className="mt-1.5 w-full rounded-lg border border-ink/15 bg-white p-2.5 text-sm font-normal"
            />
          </label>
        )}

        <label className="mt-4 block text-xs font-bold">
          {t('profile.language')}
          <select
            value={language}
            onChange={(event) => {
              setLanguage(event.target.value as 'en' | 'hi' | 'kn');
              setSaved(false);
            }}
            className="mt-1.5 w-full rounded-lg border border-ink/15 bg-white p-2.5 text-sm font-normal"
          >
            {Object.entries(languageNames).map(([code, label]) => (
              <option value={code} key={code}>{label}</option>
            ))}
          </select>
        </label>

        {error && <p role="alert" className="mt-3 rounded-lg bg-orange-50 p-3 text-xs text-coral">{error}</p>}
        {saved && <p role="status" className="mt-3 flex items-center gap-2 text-xs font-semibold text-moss"><Check size={14} />Profile saved.</p>}

        <div className="mt-5 flex gap-2">
          <button
            disabled={saving}
            onClick={() => void save()}
            className="flex-1 rounded-lg bg-ink py-3 text-xs font-bold text-white disabled:opacity-50"
          >
            {saving ? 'Saving…' : t('profile.save')}
          </button>
          {onSignOut && (
            <button
              onClick={onSignOut}
              className="flex items-center justify-center gap-1.5 rounded-lg border border-ink/15 px-4 py-3 text-xs font-bold text-coral hover:bg-orange-50"
            >
              <LogOut size={14} />
              Sign out
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
