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
| CA2 | World clock reader | done | bridge presence is read before any clock value, so 'bridge not installed' never renders as 'no date today' / the world clock shows date, time, weekday and day-of-year, and the era column only claims a plugin calendar when the host really supplied one (an empty string is never read as an ancient calendar, which would fabricate a mismatch) / clock alignment reports 'cannot compare' when either side is missing instead of inventing a difference / the two-clock gap shows both the absolute day difference and its direction, and the same-day case reads as 'same day' rather than 0 / attribution names which side moved last / persistence writes the snapshot and the deterministic export through LonShaPlayerFacesStore and reports persisted=false as not saved; the page is five-faced, not four - 'switch off', 'refused by host (WorldAxis asleep)' and 'no snapshot yet' are three different empty texts because the player's next move differs in each; Q38 page, 24 tests, manifest extra_js 545, registry SOURCES.wcp, ledgers regenerated (dead_code_budget 199371) | d2f6c3c |
| CA3 | World ledger reader | done | the ten ledger sections are read as present/kind/count, and a section that is absent is named as absent instead of being dropped / the visibility gap separates no-filter from complete and states 'the gap is unknowable' instead of 'nothing is missing' (the two must never share a face) / opinion strength splits canon/forum/sandbox and verified/rumor/unknown, so a rumour is never promoted by being counted / people diff normalises location to the leaf venue name and lists movement as movement, not as a disappearance / fact diff caps each side at 12 with the totals stated, and filter.truncated is passed through unchanged so a clipped detail list can never be read as 'there were only two' / persistence writes the snapshot and the deterministic export through LonShaPlayerFacesStore and reports persisted=false as not saved; Q39 page, 21 tests, manifest extra_js 546, registry SOURCES.wlp, ledgers regenerated (dead_code_budget 199742) | ba35243 |
| CA4 | Chapter arc | done | the fingerprint keeps swipe signature (floors and redraw path) separate from the source delta hash (sources and payload with volatile fields stripped), so a redraw is not read as a content edit / status is ok/stale/invalid, where stale means the content moved but the chapter is still readable and only an endpoint off the active floor forces a rebuild - stale is never collapsed into invalid / when no active floor is supplied the reading is stale, not ok, because a reading that cannot be verified never earns green / the payload interval is clipped to the arc and floorOf is injectable, so an off-by-one floor cannot silently widen the range / context accepts only whitelisted ids, and parseChapter drops invented ids and returns warnings instead of trusting the reply / persistence writes the snapshot and the deterministic export through LonShaPlayerFacesStore and reports persisted=false as not saved; Q40 page, 23 tests, manifest extra_js 547, registry SOURCES.capp, ledgers regenerated (dead_code_budget 200069) | 48343cb |
| CA5 | Memory mode | done | project evidence corrected first: memory-mode was filed as 'the player never sees it', but /lonsha-mode is a real player entry (public-interface.js:411) - the accurate statement is 'machine-read plus one entry that requires memorising a command', and the page header records that correction / the four tiers are listed with the keys each one actually changes, so the player does not have to remember the names / the current tier is reverse-derived by modeOf, and four keys that are not all present read as custom instead of being guessed into a tier / the preview plan is shown before any write, and 'already in this tier' reads as a different shape from 'no tier chosen' / the real write applies the tier, writes and saves through the host config port, then re-reads and compares, so a write that lands differently reports conflict=true and persisted=false rather than claiming success; a missing config port refuses with config-not-supplied instead of silently pretending / persistence writes the snapshot and the deterministic export through LonShaPlayerFacesStore and reports persisted=false as not saved; Q41 page, 20 tests, manifest extra_js 548, registry SOURCES.mmp, ledgers regenerated (dead_code_budget 200378) | 1d4f668 |
| CA6 | Gameplay preset | done | the four presets are listed with the keys each one changes together and the reason behind those numbers, so the player can read a preset before applying it / the label key is read as what it is - a record of which preset was applied last - and never as the current preset: the page reports label-stale when label and values disagree, unlabelled when the values match a preset but no label was written, custom when no preset matches, and ambiguous when several presets share one key set / the value check asks the kernel per preset whether every key already equals - all-equal is the only thing that counts as 'looks like this preset' - with changed/total shown per row / the preview names the changed keys, the already-correct keys and the fact that the label gets rewritten, and an unknown preset id errors out instead of falling back to a default / the real write applies the preset, writes and saves through the host config port, then recomputes the plan and re-reads the label, so a swallowed write reports conflict=true and persisted=false; a missing config port refuses with config-not-supplied / credential purity is enforced on the keys that actually went out - a secret-like key in the write list fails closed with secret-key-written instead of claiming success; Q42 page, 27 tests, manifest extra_js 549, registry SOURCES.gpp, ledgers regenerated (dead_code_budget 200811) | 4747426 |
| CA7 | Graph algorithms | done | the graph scale is read first because every later number needs it as a denominator - nodes, edges, isolated nodes and average degree, with 'no graph supplied' kept distinct from 'empty graph' / PageRank is shown per node with a share column, and the kernel's own total is printed next to it: the reading does not sum to 1 (dangling nodes with no out-edges leak mass and the kernel does no reallocation), so the share column is re-normalised by the page and the raw sum is stated instead of being silently assumed to be 1 / personalised diffusion runs from injected seeds with hop count and top-k, is labelled a seed-scoped reading, and the page refuses to let it be compared column-to-column with the whole-graph reading / communities are reported with the coverage denominator (grouped / total) plus the number of singleton communities the kernel drops at the end of detectCommunities, because the community count is not a partition / diversity sampling states how many candidates existed, how many actually took part (the kernel caps candidates at 50) and how many were never seen by the algorithm / the one action that mutates the graph - time-decayed edge weights, which returns nothing - is measured by scanning weights before and after, reports changed edges and the largest delta, then invalidates the 60s cache and recomputes communities so the page cannot show 'weights changed but communities did not'; Q43 page, 24 tests, manifest extra_js 550, registry SOURCES.gdp, first consumer of graph_algorithms.js, ledgers regenerated (dead_code_budget 201260) | 46f35a1 |
| CA8 | Season export | done | season-export.js was filed as machine-read-only and had no player face at all: the player changing season or card held nothing but a memory JSON, so the first turn of the new save knew nothing about the old one - this page (Q44) is its first player surface and it shows what will go into the package and what will not, before anyone presses export / only chapters with status ok enter the overview, and the count of chapters rejected is printed beside it: stale summaries are old text, not a new plot, and reporting "3 chapters" while two stale ones were silently dropped would dress a discard up as completeness / when no ok chapter exists the page degrades to high-salience events and the body still begins with "no valid chapters yet", so a degraded reading is named instead of being read as a chapter / entities are ranked by appearance count with ties broken by name, and the number cut by maxEntities is reported as did-not-enter rather than dropped in silence / gaps come from the kernel, which returns only still-valid edges and never says how many were voided, so the page scans the edges itself and lists the voided count separately - writing a refuted secret into the new save poisons next season reasoning / open loops are ordered by floorId, because narrative order is not score order / world-info entries are re-read from the JSON the page just produced and each uid is compared to its key: a mismatch raises a blocker and drops the face to error, because a key-empty entity is a zombie that never triggers and a wrong uid derails ST import order - the skipped (no name) and cut (truncated chars) counts are passed through untouched, and truncation always leaves "...N chars cut" in the text / the build action really calls buildHandoverMarkdown + buildWorldInfoJson + receiptOf, writes the markdown, entries, skipped, cut and receipt through LonShaPlayerFacesStore, and reports persisted=false with reason store-absent instead of claiming it saved; two views of the same reading export byte-identical; Q44 page, 22 tests, manifest extra_js 551, registry SOURCES.sep, ledgers regenerated (dead_code_budget 201713) | f0c221c |
| CA9 | UI panel seam | done | the seam that hangs the four panel entries on the host plugin is fail-open by design, and that is exactly why its failures are silent: a player pressing "summary tree" only saw one toast and nothing anywhere could answer which link was missing, whether it would retry, or whether their memory was broken - this page (Q45) exposes the seam internals / the attach state is read as three separate phases rather than two: attached, waiting, and retry-exhausted when tries>=3, because tryAttach stops after three attempts and calling an exhausted seam "still waiting" is dressing giving-up up as in-progress / the four UI modules are checked twice - what status().modules claims and what is actually readable from the load surface - so "module absent" can never be rendered as "empty panel"; the two have completely different consequences for the player, and the mismatch case is named inconsistent instead of being resolved in favour of either side / the four entries are read with typeof off the plugin itself rather than copied from documentation, and without a plugin instance the section reports plugin-absent - unknown, not unmounted / the seam self-check is reproduced verbatim, failures included, and the page refuses to explain it away / a real defect was found and fixed while building this: selfCheck called attach(null), which falls back to pluginOf() and picks up window.LonShaMemory, so in a real host the check always failed two assertions and only ever passed in Node - the check is now hermetic (the global is detached for the duration, restored in finally, and the absence note is captured before the restore) / a second pre-existing debt surfaced in regression: v3281 module-to-module copy registry had never been extended since CA2, leaving three unregistered clusters (a differently-shaped storeOf with try-wrapped global-first reads, cfgOf, winOf) and two drifting member sets (objOf 25->34, globalOf 25->27); all five were re-registered from disk, not hand-written / Q45 page, 24 tests, manifest extra_js 552, registry SOURCES.uiseam, ledgers regenerated (dead_code_budget 202136) | 7f310db |
| CA10 | Config effect registry | done | the audit filed this registry as never read; that is inaccurate and the page header corrects it on the spot: it has exactly one reader (settings-ui.js:88), and that reader only folds it into a one-line toast at the moment of saving - so the player sees the timing once, and a minute later there is nowhere to ask when their change takes effect; that is "has a reader, is not queryable" / the page (Q46) reads the registry scale first: 230 keys, 203 immediate / 24 next-turn / 3 next-session, plus a closed-set check - a fourth effect value is a registration defect and turns the page red instead of being guessed into a label / changed keys are grouped through the kernel builder, and the page never re-implements the grouping: a missing builder is an error, not an occasion to write a second copy of the truth / unregistered keys are listed separately with the sentence that matters - "unregistered is not immediate": getEffectAt returns null for anything it does not know, and any reader that folds null into immediate tells the player a key took effect when nothing happened / de-duplication is treated as a judgement, not an optimisation: the page counts the input itself (3 in / 1 unique / 2 duplicates), otherwise "changed 5 things" and "changed 3 things" look identical / an empty bucket says "no changes in this bucket (not a read failure)", because the kernel omits empty groups and an omission must be translated rather than left to be read as breakage / details are capped per bucket with the truncation count stated / and the page states its own limit: the table is GENERATED, so the page cannot prove it still matches ConfigManager defaults - "on the table" does not mean "in the config" / one design mistake was caught while writing the tests: the first draft blanked the whole page when the host supplied no changed keys, which is the same absent-read-as-negative error this package exists to punish; the registry and details now stay readable and only the feedback section reports empty / Q46 page, 23 tests, manifest extra_js 553, registry SOURCES.cfgfx, ledgers regenerated (dead_code_budget 202485) | fefec76 |
| CA11 | Module shell closeout | done | module-registry.js does have one reader (engine-self-check.js:1322), but orderCheck has zero production consumers - the guard was written and nobody runs it, which is exactly what this page now does on the player's behalf / the page (Q47) shows the six-state census (ok/absent/broken/stub/missing-symbol/not-attempted) and refuses to fold not-attempted into absent: not attempted means nobody looked, absent means looked and it truly is not there, and adding the two together passes off an unchecked module as a checked one / the fetch mouth collapses three different breakages into the same null, so the page keeps three columns apart (missing dependency / order inverted / unknown consumer) - reporting them merged as '3 problems' reports nothing / broken keeps the raw error text verbatim, because swallowing it puts the three breakages back into one shape / stub names the exact methods it missed (missed[]) instead of saying 'loaded' / orderCheck is run for real and its three outcomes are told apart: ok on an empty dependency table is not the same ok as declared-and-all-satisfied, so the page prints the declaration count next to it and says 'nobody is guarding this' when the table is empty / line() is passed through untouched - the kernel itself names absent modules, and a page restating that as 'modules loaded fine' would switch the naming off. First run of the suite was 19/20: B1 caught a real page defect where line() was fed the host's raw entries instead of the probe readings that carry kind, so every module read as kind=undefined and the single-line reading said '0/2'; fixed by collecting probed[] inside readingsSection. |
| CA12 | Dead-method cluster A: memory organs | done | the audit's headline number (376 dead methods) could not be checked by anyone: the calibration lived in a throwaway script. This package turns it into a rerunnable, two-way-verifiable ledger: `tools/scan_dead_methods.mjs` (four verdicts + constructor noise kept separate) and `tests/audit/dead_method_ledger.json` / the four verdicts are called / bare-referenced / test-only / dead, and they are **mutually exclusive**: merging test-only into dead turns 'has a contract, no production caller' into 'nobody wants this', and the disposal decision that follows (delete it, and the test contract goes with it) becomes wrong / constructor is listed separately (94 of them): a constructor can never be reached through `.constructor`, so counting it as a dead method is fabricating a number / the ledger keeps no timestamp and anchors on the index.js version, so a clean checkout rebuilds it byte for byte (test B5 does exactly that) / the page (Q48) copies the numbers verbatim and never recounts them: two calibrations would make it impossible to tell which one is wrong, and the negative control (one extra dead row in a fixture) proves the numbers are not hard-coded / this round's cluster is memory organs: 14 modules, 339 method definitions, 6 zero-call-site, 25 test-only, 34 constructors excluded. Two real defects were caught while building it: the first ledger went stale the moment the page file was added (567 vs 568 modules - B1 caught it, and that is the ledger drift the suite exists to prevent), and `stripComments` used `indexOf('//')`-then-count-quotes, which on `"https://x/y"` kept the whole line (the comment survived, so names mentioned only in comments read as live calls); rewritten to scan quote state character by character. |
| CA13 | Dead-method cluster B: relationship and temperature | done | a list of dead methods says who is dead but not whether the chain was ever connected, so the ledger now carries a live-method list per module and the page derives four states: wired / partial / dormant / unknown - and unknown is kept apart from dormant, because an empty array means measured-and-empty while a missing key means nobody measured it (this is the same absence-read-as-negation bug this series keeps hunting; the first draft of the page had it, A4 caught it) / the real finding of this cluster is a failure mode that leaves no trace: the mood residue engine's getCurrentResidueSummary is read by memory-symphony-orchestrator line 1206, but injectEmotionalShock is test-only and stepTurn has zero call sites, so the reader reads an array nobody ever wrote to, returns null forever, and throws nothing - 'has a reader, gets no writer' is the quietest possible breakage, no exception, no empty panel, no log line / the same shape three more times: the three-faction conspiracy coordinator answers every standing query about factions that were never registered, the X6 branch-import chain (propose, precheck, land) has no production caller at all so the rule 'never land without precheck' has never run, and memory-migrate-pack.js is dormant outright (zero live methods) / disposition is now a real artifact: tests/audit/dead_method_disposition.tsv, one row per zero-call-site method with a verdict from the closed set feed-it / archive-dormant / keep-internal / delete-safe plus a reason that has to say why (a reason equal to a label like dormant or unused is rejected by the page and by the suite), and a revivify condition; 16 rows are judged (memory organs 11, relationship and temperature 5) and the remaining 75 are explicitly pending rather than quietly absent / two scanner calibrations were wrong and were fixed here: the first stripped comments with indexOf('//') and a quote count, which kept whole lines containing 'https://...' so names mentioned only in comments counted as live calls; the second counted string contents as references, so the page writing the sentence 'stepTurn is called by nobody' made stepTurn look alive - who mentions you now no longer counts as who calls you, and the scope line says plainly that dynamically composed names are still invisible, so a zero call site is not proof that nothing uses it |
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
| lonsha boundary | 13 | 0 | 5 | 18 |
| lonsha expansion | 0 | 0 | 18 | 18 |
| ruby-phone boundary | 0 | 0 | 18 | 18 |
| ruby-phone expansion | 0 | 0 | 18 | 18 |
| **total** | **13** | **0** | **59** | **72** |

Verifiable points: 72 packages x 6 sub-capabilities = 432.
