import { getConsentState } from './consent';

const UTM_KEY = 'dinecore-utm';

export type UtmData = {
  utm_source?: string;
  utm_medium?: string;
  utm_campaign?: string;
  utm_term?: string;
  utm_content?: string;
  referrer?: string;
};

const UTM_PARAMS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'] as const;

export function captureUtmParams(): UtmData {
  try {
    if (!getConsentState().analytics) {
      sessionStorage.removeItem(UTM_KEY);
      return {};
    }
    const search = new URLSearchParams(window.location.search);
    const next: UtmData = {};
    for (const key of UTM_PARAMS) {
      const val = search.get(key)?.trim();
      if (val) next[key] = val.slice(0, 100);
    }
    if (document.referrer && !document.referrer.startsWith(window.location.origin)) {
      next.referrer = document.referrer.slice(0, 200);
    }
    if (Object.keys(next).length > 0) {
      sessionStorage.setItem(UTM_KEY, JSON.stringify(next));
      return next;
    }
    const existing = sessionStorage.getItem(UTM_KEY);
    return existing ? (JSON.parse(existing) as UtmData) : {};
  } catch {
    return {};
  }
}

export function getUtmParams(): UtmData {
  return captureUtmParams();
}
