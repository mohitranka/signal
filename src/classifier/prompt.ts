/**
 * Part of the cache key and of every stored classification: bump it whenever the questions Signal asks change
 * (src/classifier/systemone.ts), so old verdicts are never reused under the new wording.
 */
export const PROMPT_VERSION = 'v6';
