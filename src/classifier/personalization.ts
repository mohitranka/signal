import { PROMPT_VERSION } from './prompt';
import type { FeedbackEntry, PostInput, Verdict } from '../shared/types';
import { words } from '../shared/similarity';

export interface ReaderExample {
  text: string;
  interested: boolean;
}

const normalize = (s: string) => s.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase();

/** Feedback stores truncated text: also exclude an expanded version of that same post. */
export function sameExample(a: string, b: string): boolean {
  const x = normalize(a), y = normalize(b);
  return !!x && !!y && (x.startsWith(y) || y.startsWith(x));
}

const STOP_WORDS = new Set('the and for that this with from are was were have has had you your our their they not but can will would could should about into than then when what how who its just more most some been also url'.split(' '));
const terms = (text: string) => new Set(words(text).filter((w) => w.length > 2 && !STOP_WORDS.has(w)));

/** Retrieve from the entire cumulative pool. Recency only breaks ties or supplies no-overlap examples. */
export function selectExamples(all: Record<string, FeedbackEntry>, input?: PostInput): ReaderExample[] {
  const selected: ReaderExample[] = [];
  const rows = Object.entries(all)
    .filter(([, e]) => e && (e.verdict === 'keep' || e.verdict === 'collapse') && typeof e.sample === 'string' && e.sample.trim())
    .map(([id, e]) => ({ id, ...e, text: e.sample.trim().slice(0, 1500), score: 0 }))
    .filter((e) => !input || !sameExample(e.text, input.text));
  if (input) {
    const query = terms(Object.values(input).join(' '));
    const documents = rows.map((e) => terms(e.text));
    const frequency = new Map<string, number>();
    for (const doc of documents) for (const word of doc) frequency.set(word, (frequency.get(word) ?? 0) + 1);
    // shortcut: lexical retrieval misses synonyms; add semantic retrieval only if held-out evidence warrants it.
    rows.forEach((e, i) => {
      const doc = documents[i]!;
      for (const word of query) if (doc.has(word)) e.score += Math.log(1 + rows.length / frequency.get(word)!);
      e.score /= Math.sqrt(Math.max(1, doc.size));
    });
  }
  rows.sort((a, b) => b.score - a.score || (Number(b.at) || 0) - (Number(a.at) || 0) || a.id.localeCompare(b.id));
  for (const verdict of ['keep', 'collapse'] as Verdict[]) {
    for (const e of rows) {
      if (e.verdict !== verdict || selected.some((x) => sameExample(e.text, x.text))) continue;
      if (selected.filter((x) => x.interested === (verdict === 'keep')).length >= (verdict === 'keep' ? 2 : 3)) break;
      selected.push({ text: e.text, interested: verdict === 'keep' });
    }
  }
  return selected.length >= 3 && selected.some((x) => x.interested) && selected.some((x) => !x.interested) ? selected : [];
}

/** Identity includes exact example text and labels, not timestamps or model predictions. */
export async function readerVersion(examples: ReaderExample[]): Promise<string> {
  if (!examples.length) return PROMPT_VERSION;
  return versionFor(examples);
}

/** Refresh open tabs for any pool change, even when the newest mark misses a recent-only shortlist. */
export async function feedbackVersion(all: Record<string, FeedbackEntry>): Promise<string> {
  if (!selectExamples(all).length) return PROMPT_VERSION;
  return versionFor(Object.entries(all).sort(([a], [b]) => a.localeCompare(b)).map(([id, e]) => [id, e?.sample, e?.verdict, e?.at]));
}

async function versionFor(value: unknown): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(value)));
  const id = Array.from(new Uint8Array(hash).subarray(0, 10), (b) => b.toString(16).padStart(2, '0')).join('');
  return `${PROMPT_VERSION}-p-${id}`;
}
