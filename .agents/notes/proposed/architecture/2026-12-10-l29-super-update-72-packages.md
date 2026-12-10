# Agent Note: L29 super update — 36 capability packages

Status: proposed

## Problem

The plugin has saturated its engine layer: 506 active root modules, 183k lines, zero zero-consumption modules. What remains is not another kernel but the gap between kernels and the player: L28 delivered 16 of 36 items, leaving A2 and A7-A12/A15-A18 unwired to generation or player paths; L27's X line is recorded as "formally paired, shallow"; `index.js` still exposes `deleteMemory() { return false; }` while a separate four-tier deletion path exists; the 57-column dossier has no human-readable panel; and import/export exists only as kernels. Small one-button items cannot close these gaps. The unit must be a closed loop: read, preview, execute, receipt, undo, and persistence in one package.

## Proposal

Ship 36 packages in this repository, each with six mandatory sub-capabilities, paired with 36 packages in ruby-phone for 72 packages and 432 verifiable points. A package counts as complete only when all six sub-capabilities work end to end; three to five is recorded as a half package, fewer than three is not recorded. Gates, ledgers, and audit scripts remain per-package defaults and never consume a package slot.

## Package list

### Boundary line (18 packages): make existing capability real

1. **Recall quality loop** — failure attribution, per-route ranking, gold baseline, parameter comparison, wrong-answer book, regression report.
2. **Injection explainability** — injection receipt, source attribution, trim reason, budget occupancy, cache hit, retirement reason.
3. **Bilingual runtime** — language switch, fallback chain, missing-key marker, key inventory, persisted choice, gap export.
4. **Import pipeline** — worldbook import, external pack import, format validation, version compatibility, mapping preview, named rejection.
5. **Import adjudication** — five verdicts, per-row action, batch policy, conflict preview, execution receipt, whole-batch undo.
6. **Export and migration** — checksum, volume split, restore preflight, empty-slot drill, rollback point, manifest export.
7. **Archive isolation** — per-chat accounts, boundary declaration, cross-chat detection, legacy migration, isolation summary, out-of-bound alert.
8. **True deletion** — single delete, by source, by floor, all-path invalidation, delete receipt, redacted export.
9. **Right to forget** — scope preview, impact list, tiered execution, execution receipt, redacted export, audit trail.
10. **Accessibility** — narrow-screen tiers, keyboard path, aria labels, focus order, contrast, 44px targets.
11. **Player page governance** — four states, absence attribution, empty copy, error state, page registry, entry consistency.
12. **Dossier visibility** — 57 columns, search, empty-column marking, edit entry, export, narrow layout.
13. **Performance baseline** — median sampling, percentile readings, 1.5x line, missing-baseline rejection, report, trend.
14. **Parameter calibration** — A/B side by side, diff table, result replay, saved plan, one-click rollback, read-only boundary.
15. **Query parsing** — six-dimension allowlist, bilingual aliases, named errors, token fidelity, parse preview, parity with natural language.
16. **Worldline readability** — adjacency export, connected components, isolated nodes, dangling edges, component highlight, narrow folding.
17. **Correction entry** — in-place edit, edit receipt, impact surface, single-step undo, next-turn reinjection, audit record.
18. **Legacy entry closeout** — remove the `deleteMemory` stub, merge duplicate entries, unify semantics, migrate old calls, conflict alert, migration note.

### Expansion line (18 packages): new player-visible capability

1. **Historical injection replay** — replay by floor, source labels, trim comparison, dual-time contrast, export, read-only boundary.
2. **Replay bookmarks** — naming, list, delete, restore, share, version compatibility.
3. **Relationship temperature** — floor curve, event points, ranges, comparison, export, anomaly segments.
4. **Time capsule** — step forward, autoplay, pause, persisted position, table of contents, restore.
5. **Graph exploration** — adjacency, components, paths, highlight, export, filters.
6. **Memory chronicle** — floors, timeline, sources, confidence, filters, export.
7. **Memory card** — body, source, evidence, relations, edit, share.
8. **Conflict mediation** — side-by-side, diff, keep, merge, annotate, receipt.
9. **Injection transparency** — current blocks, reasons, trims, budget, sources, history.
10. **Budget slider** — drag, live preview, save, restore, tiers, over-limit alert.
11. **Memory health check** — grade, corruption, dangling, duplicates, actions, history.
12. **Credibility** — five source classes, filters, promote, demote, trail, statistics.
13. **Multi-archive overview** — list, size, health, recent change, compare, cleanup.
14. **Migration wizard** — preflight, field mapping, execute, rollback, report, retry.
15. **Cross-archive copy** — select, conflict verdict, execute, receipt, undo, statistics.
16. **Query workbench** — syntax, natural language, history, favourites, export, same result set.
17. **Memory sharing** — redaction, scope, format, checksum, watermark, receipt.
18. **Cognitive dual time** — experience, belief at the time, later understanding, contrast, correction, export.

## Alternatives considered

- **Keep shipping single-button items** — This matches the earlier 72-item plan but leaves each package shallow: a slider that cannot drag, a replay that cannot step, an import with no adjudication. Six mandatory sub-capabilities per package is the only way to make "72" mean the stated sixfold volume.
- **Add more engine kernels** — The repository already reports zero zero-consumption modules and 183k active lines. New kernels would deepen the same gap rather than close it.
- **Put all 72 packages in one repository note** — The two repositories have separate baselines, gates, and release trains. Each repository records its own 36 packages so a local reader is not forced to filter the other project.

## Acceptance criteria

- All 36 packages are listed with six sub-capabilities each, and every package names a player-visible or generation-path surface.
- A package is recorded complete only with all six sub-capabilities working; partial work is recorded as a half package with the missing items named.
- No package slot is spent on a pure gate, ledger, or audit script.
- This note is moved to implemented only when all 36 packages are complete; until then the progress ledger records per-package state.

## Risks

- The sixfold volume is a multi-release effort; compressing it into one commit would make review and rollback impossible.
- Existing kernels may already cover part of a package; each package must start with a real-read check and record "wire" versus "build" rather than rebuilding what exists.
- This plan can prove plugin output and UI behaviour, not that a live model follows the injected replay.
