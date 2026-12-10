# Agent Note: Character memory replay orchestration

Status: implemented

## Problem

The repository can project knowledge by character and floor, preserve relay chains, and store subjective memories, but generation does not combine those records into one bounded replay block. Adding a second knowledge engine would duplicate existing ownership; injecting raw records risks future knowledge and private text crossing the character boundary.
## Decision
The generation pipeline builds a stateless, role-specific replay from POV memories and explicitly linked knowledge traces. `character-memory-replay.js` composes `pov-projection.js`, `knowledge-relay-chain.js`, and `temporal-validity-workflow.js`; it does not create another persistent fact store. The derived block stays transient on the `MemoryEngine` instance and declares `writesNothing: true`.
The replay distinguishes the original POV experience, the belief projected at the experience floor, and currently known linked interpretations. Links use declared identifiers such as `experienceRef`, POV id, fact id, or evidence key; unrelated traces are never inferred from character, floor, or text similarity. `PovMemory.add()` stores a bounded, deduplicated set of explicit experience references, and `applyExtractedPayload()` forwards those references and relevant relay and temporal metadata to their existing ledger owners.
Only projected, non-masked rows with valid viewer, floor, authorization, and required owner modules can produce prompt text. Missing or degraded evidence fails closed. Replay scanning and rendered text are bounded, and the injection pipeline applies its existing budget while recording replay provenance in the injection trace.
The replay module and its POV projection dependency load before `engine-injection-pipeline.js` in `manifest.json`.
Overlap audit: [the historical replay theater proposal](../../proposed/feature/2026-12-06-product-expansion-v27.md) covers reproducing the exact items injected at each historical floor and bookmarking a user playback. It is related by terminology but has a different source of truth and acceptance target; this decision covers character cognition during generation and does not consume historical injection receipts or add bookmarks. The [L14-X1 relay-chain note](../feature/2026-11-05-l14-x1-relay-chain.md) and [L14-X3 reinterpretation note](../feature/2026-11-05-l14-x3-character-reinterpretation.md) remain upstream owners and are reused without changing their contracts.
## Alternatives considered
- **Reimplement knowledge and time checks in the new module** — This would make replay self-contained, but it would duplicate five-tier POV, relay authorization, and temporal validity rules that already have independent owners and tests. The orchestration composes those contracts instead.
- **Expand the historical replay theater proposal to cover generation-time character cognition** — One replay UI could expose both views, but its acceptance criterion is exact historical injection parity and bookmarks; coupling generation to that state would make replay depend on a different persistence model. The scopes remain separate.
## Consequences
- Generation receives a bounded character-specific replay that can retain an experience and its contemporaneous mistaken belief while adding only later interpretations known by the replay floor. Legacy records without explicit links are omitted rather than guessed into an event.
- The extraction write path now carries explicit POV references, relay authorization, and temporal validity fields into the existing POV and knowledge-trace ledgers. The POV reference set is bounded and deduplicated.
- Replay text is subject to projection, authorization, temporal checks, and prompt budget truncation. Missing floor, viewer, dependency, or required authorization yields no associated replay text.
- The behavior is verified at the plugin output boundary: the real extraction write path populates the POV and knowledge-trace ledgers, replay reads both, and injection budget/provenance behavior is tested. This does not prove that a language model follows the prompt in a live SillyTavern session or account for content injected outside this plugin.
## Verification
- `node --test tests/character_memory_replay.test.mjs`: 13 tests pass, including historical/current knowledge separation, explicit-link behavior, relay and temporal boundaries, projection leaks, bounded references, injection budget and provenance, manifest order, browser-global loading, module-absent behavior, and real extraction-to-replay writes.
- Owner regressions for knowledge traces, POV projection, temporal validity, and relay chains: 56 tests pass.
- Execution, injection, source attribution, and budget regressions: 59 tests pass.
- Static syntax checks, manifest JSON parsing, and `git diff --check` pass for the complete implementation. The note-format checker passes this note; repository-wide note checks still report pre-existing violations in other notes and a dangling legacy link.
