const CONSENT_KEY = 'dinecore-consent-v1';
const LEGACY_COOKIE_ACK = 'dinecore-cookie-ack';
const UTM_KEY = 'dinecore-utm';

export type ConsentPreferences = {
  essential: true;
  analytics: boolean;
  preferences: boolean;
  decided: boolean;
  updatedAt: string;
};

const DEFAULT_CONSENT: ConsentPreferences = {
  essential: true,
  analytics: false,
  preferences: true,
  decided: false,
  updatedAt: '',
};

export function getConsentState(): ConsentPreferences {
  try {
    const raw = localStorage.getItem(CONSENT_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ConsentPreferences>;
      return {
        essential: true,
        analytics: Boolean(parsed.analytics),
        preferences: parsed.preferences !== false,
        decided: Boolean(parsed.decided),
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : '',
      };
    }
    if (localStorage.getItem(LEGACY_COOKIE_ACK)) {
      return { ...DEFAULT_CONSENT, decided: true };
    }
  } catch {
    // ignore
  }
  return { ...DEFAULT_CONSENT };
}

export function saveConsentState(next: { analytics: boolean; preferences: boolean }): ConsentPreferences {
  const saved: ConsentPreferences = {
    essential: true,
    analytics: Boolean(next.analytics),
    preferences: Boolean(next.preferences),
    decided: true,
    updatedAt: new Date().toISOString(),
  };
  try {
    localStorage.setItem(CONSENT_KEY, JSON.stringify(saved));
    localStorage.setItem(LEGACY_COOKIE_ACK, '1');
    if (!saved.analytics) {
      sessionStorage.removeItem(UTM_KEY);
    }
  } catch {
    // ignore
  }
  return saved;
}

export function revokeOptionalConsent(): ConsentPreferences {
  const revoked = saveConsentState({ analytics: false, preferences: false });
  return revoked;
}

export function openConsentPreferences(): void {
  window.dispatchEvent(new CustomEvent('dinecore:open-consent'));
}
