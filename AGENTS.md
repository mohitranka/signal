# AGENTS.md

Guidance for agents working in this repository.

## Version bump — every code change

**Any change that alters the shipped extension must bump the semver version in both files, to the same value:**

- `public/manifest.json` → `version`
- `package.json` → `version`

Chrome reports `manifest.json`'s version on the extension card, and `package.json` must agree or reviewers will not know which build is loaded.

Semver, while the project is **pre-release** (everything below `1.0.0` is unshipped, feature-building):

| Change | Bump | Example |
|---|---|---|
| Bug fix, selector repair, doc/test-only correction that still ships | patch | `0.11.0` → `0.11.1` |
| New setting, provider, user-visible behaviour | minor | `0.11.0` → `0.12.0` |
| Breaking change: removed feature/provider, changed storage or settings shape, changed message protocol | **minor** (still pre-release) | `0.11.0` → `0.12.0` |
| First actual release | major, once | `0.x` → `1.0.0` |

Rules:

- `1.0.0` is reserved for the first release. Never bump to it "because the change is breaking"; before release, breaking changes are minor bumps.
- After `1.0.0` exists, normal semver applies (breaking → major).

- One bump per change, not one per commit.
- Do not bump for changes that never reach `dist/` (README-only, `.gitignore`, local scratch files).
- Bump in the same edit as the change, then `npm run build` so `dist/manifest.json` matches.
- `npm test` includes a lockfile/entrypoint check; run it after bumping.

## Commands

```bash
npm run dev        # rebuild on change
npm run build      # dist/
npm test           # vitest + jsdom
npm run typecheck
npm run eval -- …  # classification quality; see README "Evaluation"
```

## Conventions

- All LinkedIn DOM knowledge lives in `src/adapter/linkedin.ts`; repair selectors there only.
- Fail open: any uncertainty or error leaves the post exactly as LinkedIn rendered it. A wrongly hidden good post costs more than a missed bad one.
- Post text is untrusted; the service worker re-validates everything the content script sends.
- Tests accompany non-trivial logic; `tests/` mirrors `src/` paths.
- README is the user-facing source of truth for behaviour, permissions and limits — update it with the code.
