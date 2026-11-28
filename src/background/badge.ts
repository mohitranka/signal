import { isFeedRoute } from '../adapter/linkedin';

/**
 * Toolbar badge for one tab: shown only where Signal actually runs (a LinkedIn feed page) and only while it is
 * enabled. Everywhere else — and on profiles, messaging, single posts — the badge is empty, so an "ON" badge means
 * "Signal is working in this tab right now".
 */
export function badgeText(url: string | undefined, enabled: boolean): string {
  if (!enabled || !url) return '';
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && u.hostname === 'www.linkedin.com' && isFeedRoute(u) ? 'ON' : '';
  } catch {
    return '';
  }
}
