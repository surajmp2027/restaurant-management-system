import { useEffect, useState } from 'react';
import { Check, LogOut, Moon, ShieldCheck, Sun, UserRound, X } from 'lucide-react';
import { apiFetch } from '../api';
import { useLanguage } from '../i18n';
import { useTheme } from '../theme';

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
  const { theme, toggleTheme } = useTheme();
  const [profile, setProfile] = useState<ProfileData | null>(null);
  const [name, setName] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    const path = scope === 'platform' ? '/platform/session' : '/auth/profile';
    apiFetch<{ staff?: ProfileData; admin?: ProfileData }>(path)
      .then((res) => {
        const data = res.staff || res.admin || null;
        if (data) {
          setProfile(data);
          setName(data.name || '');
        }
      })
      .catch(() => undefined);
  }, [scope]);

  const save = async () => {
    setSaving(true);
    setError('');
    setSaved(false);
    try {
      const path = scope === 'platform' ? '/platform/profile' : '/auth/profile';
      const body =
        scope === 'hotel'
          ? { name: name.trim() || profile?.name, preferredLanguage: language }
          : { preferredLanguage: language };
      await apiFetch(path, { method: 'PATCH', body });
      if (profile && scope === 'hotel' && name.trim()) {
        setProfile({ ...profile, name: name.trim() });
      }
      setSaved(true);
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : 'Preference could not be saved to your profile.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] grid place-items-center bg-ink/55 p-4">
      <section className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-xl bg-white p-6 shadow-2xl">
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
          <div className="mt-4 space-y-3 rounded-xl border border-ink/10 bg-paper p-3.5">
            <div className="flex items-center gap-3">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-ink text-xs font-bold text-white">
                {profile.name
                  ? profile.name.split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase()
                  : <UserRound size={16} />}
              </span>
              <div className="min-w-0 flex-1">
                <b className="block truncate text-sm">{profile.name}</b>
                <small className="block truncate text-xs text-ink/60">{profile.email}</small>
              </div>
              <span className="shrink-0 rounded-full bg-leaf px-2.5 py-1 text-[9px] font-bold uppercase text-moss">
                {profile.role.replace(/-/g, ' ')}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-2 border-t border-ink/10 pt-2.5 text-[11px]">
              <div>
                <span className="block text-[9px] font-bold uppercase text-ink/45">Workspace</span>
                <b className="text-xs">{workspaceLabel || (scope === 'platform' ? 'Global Control' : 'Hotel')}</b>
              </div>
              <div>
                <span className="block text-[9px] font-bold uppercase text-ink/45">Session security</span>
                <span className="inline-flex items-center gap-1 font-semibold text-moss">
                  <ShieldCheck size={12} /> HttpOnly + CSRF
                </span>
              </div>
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

        <div className="mt-4 flex items-center justify-between rounded-lg border border-ink/10 px-3 py-2.5">
          <div>
            <b className="block text-xs">Appearance</b>
            <small className="text-[10px] text-ink/55">
              {theme === 'dark' ? 'Dark mode active' : 'Light mode active'}
            </small>
          </div>
          <button
            type="button"
            onClick={toggleTheme}
            className="flex items-center gap-1.5 rounded-lg border border-ink/15 bg-paper px-3 py-1.5 text-xs font-bold"
          >
            {theme === 'dark' ? <Sun size={13} /> : <Moon size={13} />}
            {theme === 'dark' ? 'Light mode' : 'Dark mode'}
          </button>
        </div>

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
