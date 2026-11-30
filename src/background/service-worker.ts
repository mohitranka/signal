import type { BackgroundMessage } from '../shared/types';
import { PROMPT_VERSION } from '../classifier/prompt';
import { badgeText } from './badge';
import { ClassifyService } from './classifyService';
import { createHandler } from './handlers';
import { RepeatIndex } from './repeatIndex';
import { isExtensionPage, waiterIdOf } from './sender';
import { CacheStore, FeedbackStore, SettingsStore, StatsStore, chromeKV } from './store';

// Keep the API key and feedback unreachable from content scripts, which share a process with the LinkedIn page.
void chrome.storage.local.setAccessLevel?.({ accessLevel: 'TRUSTED_CONTEXTS' });

const local = chromeKV(chrome.storage.local);
const settings = new SettingsStore(local);
const cache = new CacheStore(local);
const feedback = new FeedbackStore(local);
const stats = new StatsStore(chromeKV(chrome.storage.session));
const repeats = new RepeatIndex(local);
const service = new ClassifyService({ loadSettings: () => settings.load(), loadFeedback: () => feedback.all(), cache, stats, repeats });

// A new prompt version makes every cached verdict and signature unusable. Drop them on first load; a rollback to the
// previous build therefore starts cold (docs/designs/filter-fear-appeals.md).
void Promise.all([cache.purgeOtherPrompts(PROMPT_VERSION), repeats.purgeOtherPrompts(PROMPT_VERSION)]).catch(() => {});

/** "ON" on the toolbar icon of every tab Signal is actually running in (see badge.ts). */
function setBadge(tabId: number, url: string | undefined, enabled: boolean): void {
  void chrome.action.setBadgeText({ tabId, text: badgeText(url, enabled) }).catch(() => {});
}
async function syncBadges(): Promise<void> {
  try {
    const { enabled } = await settings.load();
    for (const tab of await chrome.tabs.query({})) if (tab.id !== undefined) setBadge(tab.id, tab.url, enabled);
  } catch {
    /* tabs unavailable: no badge, nothing else depends on it */
  }
}
void chrome.action.setBadgeBackgroundColor({ color: '#2f7d6d' }).catch(() => {});
chrome.tabs.onActivated.addListener(() => void syncBadges());
chrome.tabs.onUpdated.addListener((_id, info) => {
  if (info.url !== undefined) void syncBadges();
});
chrome.runtime.onStartup?.addListener(() => void syncBadges());

const handle = createHandler({
  service,
  settings,
  cache,
  feedback,
  stats,
  repeats,
  notifyTabs: () => {
    chrome.tabs
      .query({ url: ['https://www.linkedin.com/*'] })
      .then((tabs) => {
        for (const t of tabs) if (t.id !== undefined) chrome.tabs.sendMessage(t.id, { type: 'settingsChanged' }).catch(() => {});
      })
      .catch(() => {});
    void syncBadges(); // on/off changed
  },
});

chrome.runtime.onMessage.addListener((msg: BackgroundMessage, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) return false;
  // A content script sends on start and on every route change into or out of the feed, so its sender record is the
  // cheapest accurate trigger for that tab's badge.
  if (sender.tab?.id !== undefined) {
    const tab = sender.tab;
    void settings
      .load()
      .then((s) => setBadge(tab.id!, tab.url, s.enabled))
      .catch(() => {});
  }
  // Trust is decided by who sent it (our own extension page vs. anything else), not by whether it sits in a tab:
  // popup.html opened as a tab is still our page, and a content script always runs in a web page.
  const fromContent = !isExtensionPage(sender, chrome.runtime.getURL(''));
  handle(msg, fromContent, waiterIdOf(sender)).then(sendResponse, (e: Error) => sendResponse({ error: e.message }));
  return true; // async response
});

// Flush the cache and the repeat index before the worker is suspended.
chrome.runtime.onSuspend?.addListener(() => {
  void cache.flush();
  void repeats.flush();
});
