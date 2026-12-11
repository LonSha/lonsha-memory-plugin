# Agent Note: L30 super update - 36 capability packages (round 2)
Status: proposed
Baseline: lonsha `37d4700` (72/72 done, 432 points).

## Problem

Round 1 closed the 432 points and left the engine layer saturated: 556 root modules, 199,026 lines,
543 modules analysed. What the round did not fix is the **opposite** shape of the same disease:
the engine is no longer thin, part of it is **unowned**.

The first reading was wrong, and the way it was wrong is itself the evidence. `tools/analyze_ledger.mjs`
reported **12 modules with zero production call sites**. Before building a plan on that number I checked
each of the twelve by hand, and found the reading was a **judgement-surface defect**: the tool only
recognised a module's global when it was written `window.LonShaXxx = ...` or `globalThis.XxxLib = ...`,
while half this repository publishes itself as `globalThis.LonShaXxx = ...` or `root.LonShaXxx = ...`
and is read back as `window.LonShaXxx` from `index.js`. After teaching the tool all three spellings and
counting consumption by **bare name** (`tools/analyze_ledger.mjs` patched in this round), the real number is
**5 modules with zero production call sites**:

- `graph_algorithms.js` (425 lines), `world-ledger-reader.js` (419), `world-clock-reader.js` (281),
  `config-effect-registry.js` (254), `modules_combined.js` - about 1,380 lines nobody reads.

The other seven (`player-continuity` / `player-continuity-ui` / `gameplay-preset` / `memory-mode` /
`chapter-arc` / `season-export` / `ui-panel-seam`) are **consumed from kernels and pipelines but have no
player face**: `index.js` and the injection pipelines call them on every generation, while no player can
read or change what they decided. They stay in the boundary line, but the claim is corrected: not
"nobody reads it" but "the player never sees it".

That distinction matters for the plan, so it is recorded as a correction rather than quietly rewritten:

- **5 modules nobody reads** -> packages CA2, CA3, CA7, CA10, CA11 (wire them into a real loop).
- **7 modules read only by machines** -> packages CA1, CA4, CA5, CA6, CA8, CA9 (give them a player face
  with four states, a receipt and persistence).
- The weak-module ledger still carries **65 orchestrator-only** modules, and the dead-method ledger
  pins **376** methods with `0` new - the same backlog one level down, which packages CA12 to CA18 take.

Round 1 answered "does this capability exist end to end"; round 2 must answer "does any player ever
touch it". Single-button items cannot close that; the unit stays a closed loop.

## Proposal

Ship 36 packages in this repository, each with six mandatory sub-capabilities, paired with 36 packages
in ruby-phone for 72 packages and 432 verifiable points. A package counts as complete only when all six
sub-capabilities work end to end; three to five is a half package with the missing ones named; fewer
than three is not recorded. Gates, ledgers, and audit scripts remain per-package defaults and never
consume a package slot. No new pure kernel is added: every package must consume an existing module.

## Package list

### Boundary line (18 packages): make the zero-call surface real

1. **Player continuity** - resume point / open thread / preference expression / three-stage progress
   reading / backfill badge / persisted receipt (`player-continuity.js` + `-ui.js`, 294 lines;
   called by `index.js` and both pipelines every generation, no player face).
2. **World clock reader** - era and season mapping / clock reading / drift detection / missing source as
   absent / panel line / export (`world-clock-reader.js`, 281).
3. **World ledger reader** - ledger rows / totals / orphan rows / cross-read with personas / panel line /
   export (`world-ledger-reader.js`, 419).
4. **Chapter arc** - arc spans / pacing / gap detection / per-arc entries / panel / export
   (`chapter-arc.js`, 413).
5. **Memory mode** - mode table / switch preview / live effect reading / unknown mode refused /
   receipt / persistence (`memory-mode.js`, 324).
6. **Gameplay preset** - preset list / apply / diff / rollback / unknown keys rejected / export
   (`gameplay-preset.js`, 245).
7. **Graph algorithms** - connected components / shortest path / centrality / isolated nodes /
   dangling edges / panel (`graph_algorithms.js`, 425).
8. **Season export** - season boundary / volume split / checksum / manifest / restore preflight /
   redaction (`season-export.js`, 357).
9. **UI panel seam** - seam registry / mount and unmount / duplicate mount refused / missing host
   as absent / receipt / persistence (`ui-panel-seam.js`, 229).
10. **Config effect registry** - declared-vs-live table / unclaimed effect named / panel / receipt /
    export / registry regeneration (`config-effect-registry.js`, 254).
11. **Module shell closeout** - split `modules_combined.js` into real sources / import parity /
    duplicate symbols named / consumption ledger / panel / note.
12. **Dead-method cluster A: memory organs** - wire the memory-side dead methods to real call paths,
    with a receipt per method and a named refusal for the ones that stay unowned.
13. **Dead-method cluster B: relationship and temperature**.
14. **Dead-method cluster C: time and clock**.
15. **Dead-method cluster D: injection and budget**.
16. **Dead-method cluster E: player pages**.
17. **Weak-module uplift** - first 20 orchestrator-only modules moved to product, each with the reading
    that proves a product consumer.
18. **Player page registry closure** - registry vs SOURCES vs manifest three-way parity, four-state
    probe per page, entry consistency, blockers persisted.

### Expansion line (18 packages): new player-visible capability

1. **Recall evaluation bench** - gold set, scoring, per-route table, regression gate, report, export.
2. **Memory compaction** - long-term dedupe and merge with receipts, undo, refusal naming.
3. **Floor scrubber** - scrub by floor, preview at floor, restore, state line, export.
4. **Cross-archive sync** - two-way diff, merge preview, conflict receipt, undo, state, export.
5. **Memory safety** - PII redaction, leak scan, quarantine, receipt, restore, export.
6. **Explanation Q&A** - why was this recalled: per-route citations, unanswered named.
7. **Persona relationship ledger** - who knows what, per-persona view, gaps, receipt, export.
8. **Story consistency audit** - contradiction finder with evidence, no auto-fix, receipt, export.
9. **Memory budget autopilot** - tiering, eviction receipts, undo, drift alert, export.
10. **Session replay** - replay by floor with state, stop and resume, receipt, export.
11. **Chat-log import** - parse, segment, dedupe, mapping preview, receipt, undo.
12. **Memory snapshot diff** - two snapshots side by side, changed rows named, export.
13. **Search facets** - time, persona, source, confidence facets with zero-hit copy.
14. **Aging curve** - decay and refresh with receipts, curve reading, export.
15. **Prompt budget planner** - per-block allocation, preview, over-budget refusal, export.
16. **Share redaction presets** - preset table, apply preview, residue scan, receipt, export.
17. **Long-term digest** - weekly digest with sources, empty week named, export.
18. **First-run tour** - guided steps, state persisted, skip and resume, receipt, export.

## Discipline (default per package, never a slot)

- Kernel + player face + persistence are one unit; missing one is a face mask, not a delivery.
- Four states `{ok,empty,absent,error}` keep four distinct texts; judges compare literals.
- Ledgers (`extra_js` / `dead_code_budget` / `consumption` / `loading_surface` / `state-report` /
  PLAN size rows) are regenerated by the official generators, never hand-edited.
- New files carry no emoji or icon code points (glyph ratchet).
- A dead method may be wired or deleted, never baselined without a written reason.
