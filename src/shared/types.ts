export type Decision = 'highlight' | 'keep' | 'collapse';
export const DECISIONS: readonly Decision[] = ['highlight', 'keep', 'collapse'];

/** Which rule collapsed a post. Derived by the policy, stored with feedback so a mistake can be attributed. */
export type CollapseCause = 'fear' | 'hype' | 'noise';

export const SIGNAL_NAMES = [
  'originality',
  'evidence',
  'reasoning',
  'usefulness',
  'sensationalism',
  'engagement_bait',
] as const;
export type SignalName = (typeof SIGNAL_NAMES)[number];
export type Signals = Record<SignalName, number>;

/** Raw model verdict. Presentation (collapse/highlight/keep) is derived by policy.ts. */
export interface Classification {
  decision: Decision;
  /** Model's self-estimate. NOT a calibrated probability. */
  confidence: number;
  reason: string;
  signals: Signals;
  /**
   * Fear appeal probability (0–1). Optional: absence means "not assessed" and the fear rule never fires.
   * It is never defaulted, because a neutral 0.5 could not be told apart from an assessed value.
   */
  fear?: number;
  /** Personalized probability of interest; absent for generic judgments. */
  interest?: number;
}

/**
 * A verdict copied from a similar post instead of asking the model (docs/design-repeats.md): the content fingerprint of
 * the post the model judged, and the estimated similarity (0.85–1, two decimals).
 */
export interface RepeatOf {
  fp: string;
  similarity: number;
}

/** A classification together with what produced it. Feedback keeps one so corrections can be re-scored offline. */
export interface ClassificationRecord {
  classification: Classification;
  model: string;
  promptVersion: string;
  /** Present when the classification was copied from a similar post rather than produced for this post. */
  repeatOf?: RepeatOf;
  /** Which rule collapsed the post, when it did. Absent for kept, highlighted and unlabelled records. */
  cause?: CollapseCause;
}

/** Everything about a post that is ever sent to the model. Untrusted third-party text. */
export interface PostInput {
  text: string;
  quoted?: string;
  linkTitle?: string;
  linkDescription?: string;
}

export type Mode = 'review' | 'active';
export interface Settings {
  enabled: boolean;
  mode: Mode;
  highlight: boolean;
  endpoint: string;
  model: string;
  apiKey: string;
  concurrency: number;
  timeoutMs: number;
  /** Optional USD per 1M tokens, used only for the cost estimate in the popup. */
  inputPricePerM: number | null;
  outputPricePerM: number | null;
  /** Recognise repeated templates: reuse a verdict for a long post that closely matches one the model judged. */
  repeats: boolean;
  /**
   * Deterministic hides: rules that act on LinkedIn's own markup, with no model call. Each is switchable on its own,
   * because "usually an advert" is a claim the reader may not accept; switching one off sends those posts through the
   * normal model path instead of hiding them.
   */
  hidePromoted: boolean;
  /** Feed modules ("Recommended for you", "Jobs recommended for you"): no post body, so off means they simply stay. */
  hideSuggested: boolean;
  /** Native "Starting a new position" celebration cards. */
  hideCareerCards: boolean;
  /** Collapse when the model is at least this confident (0.50–0.99). The fear threshold sits 0.10 above it. */
  collapseConfidence: number;
  /** When the popup last applied a fitted threshold (ms), so newer corrections can be counted. */
  calibratedAt?: number | null;
  /**
   * Whether the configured provider answers the fear question. false = the question is omitted and the rule is inert.
   * Written by Test connection; true until proven otherwise.
   */
  fearSupported?: boolean;
  /**
   * Optional second provider, used only when the first says it has no credit or rejects the key (see fallback.ts).
   * Empty endpoint = off. Its key is stored like the first one: never sent anywhere but its own host.
   */
  backupEndpoint?: string;
  backupModel?: string;
  backupApiKey?: string;
}

/** Settings as exposed to content scripts and the popup: the API key never leaves the background. */
export type PublicSettings = Omit<Settings, 'apiKey' | 'backupApiKey'> & { hasApiKey: boolean; hasBackupKey?: boolean; readerVersion?: string };

export type ErrorKind =
  | 'config'
  | 'auth'
  | 'rate_limit'
  | 'timeout'
  | 'network'
  | 'server'
  | 'parse'
  | 'aborted'
  /** Rejected by the background: malformed input, or a fingerprint that does not match it. */
  | 'invalid';

export type ClassifyResult =
  | { ok: true; classification: Classification; cached: boolean; model: string; promptVersion: string; repeatOf?: RepeatOf }
  | { ok: false; kind: ErrorKind; message: string };

export type Verdict = 'keep' | 'collapse';

export interface FeedbackEntry {
  verdict: Verdict;
  at: number;
  /** Local copy of the post text so feedback can be reviewed and exported as labeled data. */
  sample: string;
  modelDecision?: Decision;
  modelConfidence?: number;
  /** The full classification this entry corrected. Absent on entries saved by older versions. */
  classified?: ClassificationRecord;
}

export interface Stats {
  httpRequests: number;
  classified: number;
  cacheHits: number;
  /** Verdicts copied from a similar post (no model call). Counted separately from exact cache hits. */
  repeatHits: number;
  failures: number;
  /** Responses that lacked the fear answer while the provider was expected to support it. */
  fearUnanswered: number;
  promptTokens: number;
  completionTokens: number;
  totalLatencyMs: number;
}

export interface PageStats {
  tracked: number;
  classified: number;
  collapsed: number;
  highlighted: number;
  failed: number;
  /** Of the collapsed posts on screen, which rule did it. */
  collapsedFear: number;
  collapsedHype: number;
  collapsedNoise: number;
}

/** content script -> background */
export type ContentMessage =
  /** noRepeat: judge this post on its own ("Judge separately", or re-judging a post that has its own verdict). */
  | { type: 'classify'; fp: string; input: PostInput; noRepeat?: boolean }
  | { type: 'cancelAll' }
  /** The post's text grew: this fingerprint's request is no longer needed by this caller. */
  | { type: 'cancel'; fp: string }
  | { type: 'getState' }
  | {
      type: 'setFeedback';
      fp: string;
      verdict: Verdict | null;
      sample: string;
      modelDecision?: Decision;
      modelConfidence?: number;
      /** Validated by the background before it is stored. */
      classified?: ClassificationRecord;
    };

/** popup -> background (extension pages only) */
export type PopupMessage =
  | { type: 'getSettings' }
  | { type: 'saveSettings'; patch: Partial<Settings> }
  | { type: 'testConnection' }
  | { type: 'listModels' }
  | { type: 'getStats' }
  | { type: 'listFeedback' }
  | { type: 'clearFeedback' }
  | { type: 'clearCache' };

export type BackgroundMessage = ContentMessage | PopupMessage;

/** background/popup -> content script */
export type TabMessage = { type: 'settingsChanged' } | { type: 'getPageStats' };

export interface StateResponse {
  settings: PublicSettings;
  feedback: Record<string, Verdict>;
}
