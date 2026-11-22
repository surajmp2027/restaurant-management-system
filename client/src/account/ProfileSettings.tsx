import { useState } from 'react';
import { Check, X } from 'lucide-react';
import { apiFetch } from '../api';
import { useLanguage } from '../i18n';

export default function ProfileSettings({ scope, close }: { scope: 'hotel' | 'platform'; close: () => void }) {
  const { language, setLanguage, languageNames, t } = useLanguage();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  const save = async () => {
    setSaving(true); setError(''); setSaved(false);
    try {
      const path = scope === 'platform' ? '/platform/profile' : '/auth/profile';
      const token = localStorage.getItem(scope === 'platform' ? 'websone-platform-token' : 'websone-token') || '';
      await apiFetch(path, { method: 'PATCH', token, body: { preferredLanguage: language } });
      setSaved(true);
    } catch (requestError) { setError(requestError instanceof Error ? requestError.message : 'Preference could not be saved to your profile.'); }
    finally { setSaving(false); }
  };
  return <div className="fixed inset-0 z-[70] grid place-items-center bg-ink/55 p-4"><section className="w-full max-w-sm rounded-xl bg-white p-5 shadow-2xl"><header className="flex items-start justify-between"><div><p className="mb-1 text-[9px] font-bold tracking-[.15em] text-moss">{scope === 'platform' ? 'PLATFORM ACCOUNT' : 'HOTEL ACCOUNT'}</p><h2 className="m-0 font-display text-xl font-extrabold">{t('profile.title')}</h2></div><button onClick={close} aria-label="Close"><X size={18} /></button></header><label className="mt-5 block text-xs font-bold">{t('profile.language')}<select value={language} onChange={(event) => { setLanguage(event.target.value as 'en' | 'hi' | 'kn'); setSaved(false); }} className="mt-2 w-full rounded-lg border border-ink/15 bg-white p-3 text-sm">{Object.entries(languageNames).map(([code, name]) => <option value={code} key={code}>{name}</option>)}</select></label>{error && <p role="alert" className="mt-3 rounded-lg bg-orange-50 p-3 text-xs text-coral">{error}</p>}{saved && <p role="status" className="mt-3 flex items-center gap-2 text-xs font-semibold text-moss"><Check size={14} />Profile preference saved.</p>}<button disabled={saving} onClick={() => void save()} className="mt-5 w-full rounded-lg bg-ink py-3 text-xs font-bold text-white disabled:opacity-50">{saving ? 'Saving…' : t('profile.save')}</button></section></div>;
}