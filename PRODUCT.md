# Signal

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

People using their own LinkedIn feed who want to retain useful posts and reduce unwanted content.

## Product Purpose

Personal Chrome extension that classifies LinkedIn posts using a user-configured decision provider, collapses confident unwanted posts, and highlights insightful ones.

## Operating Context

Chrome Manifest V3 extension. Settings live in the toolbar popup; reversible controls appear inside the LinkedIn feed. Review mode precedes Active mode. Light and dark follow system preferences.

## Capabilities and Constraints

Preserve existing functionality, terminology, permissions, provider configuration, corrections, personalization, session reporting, export, and reset. No backend, account, or telemetry. Feedback stays in local browser storage; configured providers receive classification inputs and selected feedback examples. Uncertain classifications and errors fail open. All LinkedIn DOM knowledge belongs in `src/adapter/linkedin.ts`.

## Brand Commitments

Signal. “Keep the insight. Lose the noise.” Redesign covers popup and feed controls, with product constraints unchanged (confirmed).

## Evidence on Hand

`README.md` documents behavior, limitations, privacy, account risks, and evaluation evidence. Do not turn synthetic or correction-selected results into unsupported accuracy claims.

## Product Principles

- A wrongly hidden good post costs more than a missed bad one.
- Every collapse remains reversible.
- Existing settings and feedback survive presentation changes.
- Keep classification uncertainty and provider failures visible and understandable.
