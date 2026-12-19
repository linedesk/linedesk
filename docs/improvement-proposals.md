# Improvement proposals

A set of proposals for discussion, each grounded in the current code and aligned with the
[roadmap](../ROADMAP.md). Larger items are meant to start as an issue/discussion before any code,
per [CONTRIBUTING.md](../CONTRIBUTING.md); the smaller ones map to existing `good first issue`s.

The ★ items are the higher-impact ones, expanded below the table.

## Opportunity list

| # | Opportunity | Area | Size | Notes |
|---|---|---|---|---|
| ★A | Mid-call reply latency & connection warmth (extend the existing greeting prewarm) | voice agent | L | roadmap "Now" |
| ★B | Noisy-call robustness: background suppression, barge-in, endpointing tuning | voice agent | M–L | |
| ★C | Per-turn observability: optional tracing across STT→LLM→tool→TTS | voice agent | M | |
| ★D | Optional retrieval (RAG) for business knowledge at scale | actions / agent | XL | discussion-first |
| ★E | Cross-provider LLM fallback on timeout/error | voice agent | M | |
| F | Call-test `--json <file>` output (#314), load-test `--help` (#262) | voice agent | S | good first issue |
| G | Email collection rewrites valid / rejects `.at` addresses (#332) | voice agent | S–M | bug |
| H | Transcript: words after a cut-off line leak into an earlier line (#322) | api | M | bug |
| I | Calendar: `UNTIL` time compared by date (#320), DST last-hour (#327), slot books onto default calendar (#331) | integrations/api | M | bugs |
| J | Main DB pool connection timeout (#261) | api | S | good first issue |

## Details

Each item: **Problem · How it works today · Proposed approach · Effort · Path** (good-first-issue =
just do it; issue-first = agree the approach before coding).

### ★A. Mid-call reply latency & connection warmth

- **Problem:** the roadmap targets a greeting under 1.5s and replies in ~1s; on the phone, dead air
  is costly.
- **Today:** the *greeting* is already prewarmed/cached (`apps/agent/src/greeting-cache.ts`,
  `greeting-prewarm.ts`) and reply latency is measured (`apps/agent/src/turn-metrics.ts`); the 3-stage
  pipeline is `apps/agent/src/pipeline.ts` (Deepgram Flux turn detection).
- **Proposed approach (building on the above):** target *mid-call* replies — keep warm, streaming LLM
  and TTS clients per call so each turn skips connection setup; start TTS on the first finished LLM
  sentence rather than the whole reply; tune endpointing so generation starts sooner on a finished
  utterance; and add a `turn-metrics`-based assertion to the call test so latency regressions are
  caught. Each is a small, separable PR.
- **Effort:** L overall, split into S/M PRs. **Path:** issue-first (core behavior); the call-test
  assertion can ride with #314.

### ★B. Noisy-call robustness

- **Problem:** calls come from job sites, salons and clinics; background noise causes
  mis-transcription, false turn-ends, and the assistant talking over the caller.
- **Today:** STT default AssemblyAI with Deepgram fallback; turn detection via Deepgram Flux
  (`apps/agent/src/pipeline.ts`). No background/multi-speaker suppression stage.
- **Proposed approach:** an optional background/multi-speaker suppression stage plus barge-in tuning,
  behind the existing STT provider interface, off by default and enabled per call-quality level in
  `apps/agent/src/config.ts`. Validate with recorded noisy audio in a call test.
- **Effort:** M–L. **Path:** issue-first (changes audio behavior); add contract tests.

### ★C. Per-turn observability (optional tracing)

- **Problem:** when a call is slow or the assistant stalls, you need to see where the time went — STT
  finalize, LLM first token, each tool call, TTS first chunk.
- **Today:** observability is log-based (`apps/agent/src/turn-metrics.ts` emits reply-latency lines)
  plus Sentry for errors (`packages/scrub/src/sentry-node.ts`). No per-turn span tree.
- **Proposed approach:** an **optional** OpenTelemetry exporter that turns the existing `turn-metrics`
  events into spans (STT, LLM, each tool, TTS) with one trace per call, behind an env flag so
  self-hosters who don't want it pay nothing. Complements, not replaces, the current logging and Sentry.
- **Effort:** M. **Path:** issue-first; additive and self-host-friendly.

### ★D. Optional retrieval (RAG) for knowledge at scale

- **Problem:** business knowledge is prompt-only — the "About the business" text
  (`packages/actions/src/knowledge.ts`), injected into the system prompt
  (`packages/actions/src/call-prompt.ts`). That's ideal for a small business, but doesn't scale to a
  large website, long FAQ, price lists or policy documents, which can't all fit in the prompt.
- **Today:** no vector store, embeddings or retrieval; unanswered questions are logged to
  `knowledge_questions` for the owner to fill in.
- **Proposed approach:** retrieval **behind the existing knowledge interface**, opt-in per workspace and
  **off by default** (prompt-only stays the default). Use **pgvector** first — Postgres is already in the
  stack, so no new infra for self-hosters — to retrieve the top-k relevant snippets and inject only
  those. Respects "providers behind interfaces" and "self-hosting works at every commit."
- **Effort:** XL. **Path:** discussion-first — prompt-only looks deliberate, so this is a proposal to
  agree on, strongest framed as "optional, pgvector, zero new infra, off by default."

### ★E. Cross-provider LLM fallback on timeout/error

- **Problem:** a single LLM provider having a slow or failing minute shouldn't degrade a live call.
- **Today:** OpenRouter supports fallback *model lists*, and there's an OpenAI-speech backup voice and a
  Deepgram STT fallback; LLM fallback *across providers* (e.g. OpenAI → Anthropic → Gemini) on timeout
  isn't a first-class, provider-agnostic layer.
- **Proposed approach:** a small fallback wrapper in the agent's LLM selection (`apps/agent/src/config.ts`)
  that, on error or exceeding a per-turn latency budget, retries the turn on the next configured provider;
  configured as an ordered list in provider settings.
- **Effort:** M. **Path:** issue-first; contract test with a failing primary.

## Reliability & correctness (open tickets)

Low-risk fixes that also happen to be good first contributions: **#332** (email collection),
**#322** (transcript line leak), **#320 / #327 / #331** (calendar correctness), **#261** (DB pool
timeout), **#314 / #262** (agent test tooling).
