# Super update ledger round 2 - 72 packages, 432 points

Baseline: lonsha `37d4700` / ruby-phone `8fc6d30`.

Rules: a package is `done` only when all six sub-capabilities work end to end; `half` means three to five
with the missing ones named; `todo` means fewer than three. Gates, ledgers, and audit scripts are
per-package defaults and never consume a slot. No new app directory in ruby-phone; no new pure kernel in
lonsha.

Source notes:
- lonsha 36 packages: `.agents/notes/proposed/architecture/2026-12-11-l30-super-update-72-round2.md`
- ruby-phone 36 packages: `.agents/notes/proposed/architecture/2026-12-11-r29-super-update-72-round2.md`

## Why a round 2 exists

Round 1 answered "does this capability exist end to end" and closed 432 points. It did not answer
"does any player ever touch it". The two readings that open this round:

- lonsha: the tool first said **12 modules with zero production call sites**; auditing the twelve by hand
  showed the number was a **judgement-surface defect** (the tool only knew `window.LonShaXxx` and
  `globalThis.XxxLib`, while half the repo publishes as `globalThis.LonShaXxx` / `root.LonShaXxx` and is
  read back as `window.LonShaXxx`). `tools/analyze_ledger.mjs` is patched in this round to count by bare
  name; the corrected reading is **5 modules nobody reads** - `graph_algorithms` (425),
  `world-ledger-reader` (419), `world-clock-reader` (281), `config-effect-registry` (254),
  `modules_combined` - plus **7 modules read only by machines and never by a player**
  (`player-continuity` / `player-continuity-ui` / `gameplay-preset` / `memory-mode` / `chapter-arc` /
  `season-export` / `ui-panel-seam`). Still on the books: 65 orchestrator-only modules, 376 dead methods.
- ruby-phone: **372 dead methods** (memory 34 / wechat 24 / games 14 / reading 12 / calendar 11 /
  creationdesk 11 / diagdesk 7 / health 7 / security 7 / settings 7 ...), 77 binding-level zero
  consumption exports, 38 frozen zero-consumption exports, 51 files over the size ceiling at 449,234 lines.

## Batch plan

| Batch | Content | Packages |
|---|---|---|
| 1 | lonsha CA1-CA6 + ruby-phone CO1-CO6 | 12 |
| 2 | lonsha CA7-CA12 + ruby-phone CO7-CO12 | 12 |
| 3 | lonsha CA13-CA18 + ruby-phone CO13-CO18 | 12 |
| 4 | lonsha FA1-FA6 + ruby-phone FO1-FO6 | 12 |
| 5 | lonsha FA7-FA12 + ruby-phone FO7-FO12 | 12 |
| 6 | lonsha FA13-FA18 + ruby-phone FO13-FO18 | 12 |

## lonsha - 36 packages

| # | Package | State | Done sub-capabilities | Commit |
|---|---|---|---|---|
| CA1 | Player continuity | done | resume point comes from the kernel (the last floor the player can actually see) and the open thread is only named when its text is still findable in the original message, so an invented thread is dropped (B2) / the scene line is produced only when the scene really matches, and a non-match reads as 'this moment does not use it' instead of 'the preference is gone' / the three-stage reading keeps unconfirmed steps as unconfirmed and never translates them into done, with the pending count stated on the page / the backfill badge separates confirmed-saved, save-unconfirmed, extraction-failed and no-new-summary / fact reconciliation lists every fact on that floor as observed or unobserved instead of merging the two / persistence writes the snapshot and the deterministic export through LonShaPlayerFacesStore and reports persisted=false as not saved; Q37 page, 27 tests, manifest extra_js 544, registry SOURCES.pcc, ledgers regenerated (dead_code_budget 198984) | 6dec4ef |
| CA2 | World clock reader | todo | - | - |
| CA3 | World ledger reader | todo | - | - |
| CA4 | Chapter arc | todo | - | - |
| CA5 | Memory mode | todo | - | - |
| CA6 | Gameplay preset | todo | - | - |
| CA7 | Graph algorithms | todo | - | - |
| CA8 | Season export | todo | - | - |
| CA9 | UI panel seam | todo | - | - |
| CA10 | Config effect registry | todo | - | - |
| CA11 | Module shell closeout | todo | - | - |
| CA12 | Dead-method cluster A: memory organs | todo | - | - |
| CA13 | Dead-method cluster B: relationship and temperature | todo | - | - |
| CA14 | Dead-method cluster C: time and clock | todo | - | - |
| CA15 | Dead-method cluster D: injection and budget | todo | - | - |
| CA16 | Dead-method cluster E: player pages | todo | - | - |
| CA17 | Weak-module uplift | todo | - | - |
| CA18 | Player page registry closure | todo | - | - |
| FA1 | Recall evaluation bench | todo | - | - |
| FA2 | Memory compaction | todo | - | - |
| FA3 | Floor scrubber | todo | - | - |
| FA4 | Cross-archive sync | todo | - | - |
| FA5 | Memory safety | todo | - | - |
| FA6 | Explanation Q&A | todo | - | - |
| FA7 | Persona relationship ledger | todo | - | - |
| FA8 | Story consistency audit | todo | - | - |
| FA9 | Memory budget autopilot | todo | - | - |
| FA10 | Session replay | todo | - | - |
| FA11 | Chat-log import | todo | - | - |
| FA12 | Memory snapshot diff | todo | - | - |
| FA13 | Search facets | todo | - | - |
| FA14 | Aging curve | todo | - | - |
| FA15 | Prompt budget planner | todo | - | - |
| FA16 | Share redaction presets | todo | - | - |
| FA17 | Long-term digest | todo | - | - |
| FA18 | First-run tour | todo | - | - |

## ruby-phone - 36 packages

| # | Package | State | Done sub-capabilities | Commit |
|---|---|---|---|---|
| CO1 | memory second pass | todo | - | - |
| CO2 | wechat group admin | todo | - | - |
| CO3 | games lobby | todo | - | - |
| CO4 | reading shelf | todo | - | - |
| CO5 | calendar recurrence | todo | - | - |
| CO6 | creationdesk drafts | todo | - | - |
| CO7 | diagdesk ledger | todo | - | - |
| CO8 | health trends | todo | - | - |
| CO9 | security review | todo | - | - |
| CO10 | settings search | todo | - | - |
| CO11 | archive bin | todo | - | - |
| CO12 | needsim | todo | - | - |
| CO13 | recall drill | todo | - | - |
| CO14 | wangxiang | todo | - | - |
| CO15 | chars editor | todo | - | - |
| CO16 | date flow | todo | - | - |
| CO17 | diary book | todo | - | - |
| CO18 | audio queue | todo | - | - |
| FO1 | Clipboard history | todo | - | - |
| FO2 | Recents and multitask | todo | - | - |
| FO3 | Lock screen | todo | - | - |
| FO4 | Bluetooth peripherals | todo | - | - |
| FO5 | Location and privacy | todo | - | - |
| FO6 | Storage manager | todo | - | - |
| FO7 | Battery saver | todo | - | - |
| FO8 | Parental controls | todo | - | - |
| FO9 | Profiles | todo | - | - |
| FO10 | Runtime i18n | todo | - | - |
| FO11 | Camera pipeline | todo | - | - |
| FO12 | Share sheet | todo | - | - |
| FO13 | Gesture navigation | todo | - | - |
| FO14 | Notification centre | todo | - | - |
| FO15 | OTA check | todo | - | - |
| FO16 | Device self-repair | todo | - | - |
| FO17 | Widget host | todo | - | - |
| FO18 | Cross-app search | todo | - | - |

## Counts

| Line | done | half | todo | total |
|---|---|---|---|---|
| lonsha boundary | 1 | 0 | 17 | 18 |
| lonsha expansion | 0 | 0 | 18 | 18 |
| ruby-phone boundary | 0 | 0 | 18 | 18 |
| ruby-phone expansion | 0 | 0 | 18 | 18 |
| **total** | **1** | **0** | **71** | **72** |

Verifiable points: 72 packages x 6 sub-capabilities = 432.
