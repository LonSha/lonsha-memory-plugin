# Super update ledger — 72 packages, 432 points

Baseline: lonsha `cf55d5e` / ruby-phone `2b97abc`.

Rules: a package is `done` only when all six sub-capabilities work end to end; `half` means three to five with the missing ones named; `todo` means fewer than three. Gates, ledgers, and audit scripts are per-package defaults and never consume a slot. No new app is added in ruby-phone; no new pure kernel is added in lonsha.

Source notes:
- lonsha 36 packages: `.agents/notes/proposed/architecture/2026-12-10-l29-super-update-72-packages.md`
- ruby-phone 36 packages: `.agents/notes/proposed/architecture/2026-12-10-r28-super-update-72-packages.md`

## Batch plan

| Batch | Content | Packages |
|---|---|---|
| 1 | Boundary A1-A6 + Boundary B1-B6 | 12 |
| 2 | Boundary A7-A12 + Boundary B7-B12 | 12 |
| 3 | Boundary A13-A18 + Boundary B13-B18 | 12 |
| 4 | Expansion A1-A6 + Expansion B1-B6 | 12 |
| 5 | Expansion A7-A12 + Expansion B7-B12 | 12 |
| 6 | Expansion A13-A18 + Expansion B13-B18 | 12 |

## lonsha — 36 packages

| # | Package | State | Done sub-capabilities | Commit |
|---|---|---|---|---|
| BA1 | Recall quality loop | done | attribution four reasons / per-route table / baseline diff (unmeasured) / param compare (incomparable) / wrong-book dedupe+cap / report text + Q1 four-state page with two persisted write actions | c0d9690 |
| BA2 | Injection explainability | done | receipt six quantities / source attribution / per-block trim reason / budget occupancy / cache hit (absent vs miss) / retirement reason (absent vs empty) + Q2 page with pin action | 5347086 |
| BA3 | Bilingual runtime | done | language switch (unknown-lang rejected) / two-level fallback chain / missing-key marker [[missing:lang:key]] / key inventory / persisted choice (store over engine) / gap export + Q3 page | d3b8f73 |
| BA4 | Import pipeline | done | worldbook import / external pack import / checksum verify / pack version verify / reconcile five-bucket mapping preview / named rejection + Q4 page with save-preview | 8c71f12 |
| BA5 | Import adjudication | done | five verdicts / conflict preview / per-row decisions / batch policy (keep-local/use-pack/keep-both) / execution receipt / whole-batch undo point + Q5 page | 88c2122 |
| BA6 | Export and migration | done | checksum / volume split / restore preflight / empty-slot drill / rollback point / manifest export + Q6 page | 8ae74aa |
| BA7 | Archive isolation | done | per-chat accounts (chatId+epoch identity) / boundary declaration / cross-chat detection / legacy migration / isolation summary / out-of-bound alert + Q7 page | 707aba9 |
| BA8 | True deletion | done | single delete (3 levels) / by source / by floor / all-path invalidation (4 readings) / delete receipt / redacted export with residue self-check + Q8 page | e75a04b |
| BA9 | Right to forget | done | scope preview (whitelist, unknown rejected) / impact list / tiered execution / execution receipt / redacted export with residue check / audit trail + Q9 page | 95667af |
| BA10 | Accessibility | done | narrow/medium/wide tiers / keyboard path (4 cases + HTML coverage holes) / aria gaps per node / focus return + order / dual-theme contrast / 44px targets + Q10 page | 880a8f7 |
| BA11 | Player page governance | done | four-state coverage probe / per-page model vs registry / registry list-vs-SOURCES mutual coverage / entry consistency (manifest vs SOURCES.file) / side-chain attribution for non-registry pages / blocker persistence + Q11 page | a89fd2a |
| BA12 | Dossier visibility | done | column spec from live census (80 cols vs planned 57, gap named) / cross-kind search with kind filter and zero-hit copy / empty-column marking with fill rate and identity-only rows named / edit preview (identity rename rejected, unknown dropped, overlong clipped) / export with readable-vs-blank rows and no internal paths / narrow card layout (kernel tiers, 44px, no guessing without width) + Q12 page | 6cac3fb |
| BA13 | Performance baseline | done | median sampling via kernel measure (reps, skipped probes counted) / percentile readings from raw samples (p50/p95/max/spread, absent without samples) / 1.5x line with absolute ms floor via kernel verdict / baseline-missing rejected as unmeasured / report persistence / trend from stored history (one point is not a trend) + Q13 page | 597edf4 |
| BA14 | Parameter calibration | done | A/B side-by-side from kernel view (values, defaults, deviation counts) / diff table listing only real differences / impact-reading diff via budgetReading / replay (same config twice, digest must match) / saved plan with one-click rollback (no plan means no rollback) / read-only boundary with named violations + Q14 page | 1e3b0f4 |
| BA15 | Query parsing | done | six-dim whitelist re-verified per alias (zh/en, case-folded) / term table with dim, raw, value and 1-based start / named errors with re-derived span (kernel at is an exclusive right edge, so the page walks back to the real first char; a 4-char text can no longer print "char 5") / term fidelity by slicing raw back out of the source plus quote-with-space and URL contract probes / preview via describe+countLine with parse-failure kept distinct from zero-hit / natural-language equivalence only when the host supplies the paraphrase + Q15 page (20 tests) | 4c17cb5 |
| BA16 | Worldline readability | done | adjacency export from kernel buildGraph (out/in/degree + neighbor list + digest) / connected components by union-find over valid edges, members must sum to node count / isolated nodes cross-checked against degree (kernel claim vs page recount, ghost ids named) / dangling edges listed verbatim with an accounting identity relations = valid + dangling + missing-endpoint (a kernel that drops edges goes red) / component highlight by BFS hops from a host-supplied focus (unreachable members listed, missing focus is absent not a guess) / narrow folding via a11y layoutFor with cards mode preserving every row (no width means absent) + Q16 page (20 tests) | 977629b |
| BA17 | Correction entry | done | in-place edit via kernel applyCorrection with field-by-field before/after (idempotent repeat is named, not double-counted) / edit receipt reconciled against revision number and chain length (changed-but-no-receipt goes red) / impact surface from kernel impact (recall count, last round, history output named as not rewritten) / single-step undo only, exact field restore proven against the revision snapshot, earlier jumps refused / next-turn reinjection checked by recall hit plus store snapshot text (kernel recall returns ids only) with stale-text red / audit pack verify + replay + tamper-rejection self-proof + Q17 page (20 tests) | 853fd97 |
| BA18 | Legacy entry closeout | half | done: stub-vs-real detection (fallback constant stub named as such, never read as "delete failed") / duplicate entries across core+recent listed / four entry semantics tabulated and divergences named / merge duplicates = delete all copies then restore one (render is plan-only, action applies it) / conflict alerts limited to checkable facts (duplicate id, postcondition residue) / legacy call migration ledger + memory-center.forgetRow now checks the method face first (memory-delete-absent / memory-restore-absent instead of not-found) + Q18 page (20 tests). **Missing:** the literal "remove the deleteMemory stub" was not done — OrganFallback.deleteMemory is kept because v3264 A requires the fallback method face to match the real class name by name; the stub is instead made unreachable-as-"missing" and labelled on the page | 8fe570b |
| EA1 | Historical injection replay | done | floor-bounded replay via kernel buildReplay with viewer+at (missing floor/viewer lands floor-required/viewer-required instead of an empty layer) / per-entry source labels (memoryLayer plus sourceFloors on both sides) with unlabelled rows going red / trim contrast across two char budgets where the tight budget names every dropped entry and counts must stay monotonic (inverted budget or over-budget text goes red) / dual-time table splitting believed-at-the-time from later understanding, with later floors falling back into the past or past the replay floor going red plus structured-vs-text label drift detection / export text checked for header, internal path leaks and determinism on repeat calls / read-only boundary: kernel writesNothing must be true and the input snapshot must be byte-identical after two renders; Q19 page (20 tests) | be93816 |
| EA2 | Replay bookmarks | done | naming validates a draft into an explicit verdict (name-required / name-too-long / name-taken / floor-required / viewer-required) and never silently renames or backfills a floor / list ordered by createdAt with a fingerprint-present column, and duplicate names surfaced as dirty data instead of two good bookmarks / delete distinguishes planned from not-found from ambiguous (duplicate target refused) and only writes on the action / restore re-runs the stored config and compares the book fingerprint, so a changed underlying memory reports source-drifted instead of a false success / share builds a portable payload whose checksum self-verifies, is key-order independent and rejects a tampered copy / version compatibility classifies schema 1 (legacy, no fingerprint), 2 (current) and unknown future schemas as version-unsupported rather than guessing; Q20 page (20 tests) | 360ebab |
| EA3 | Relationship temperature | done | floor curve keeps the two directions as two series (never merged) and flags any out-of-order floor / event points show label/attitude/note with an unregistered attitude kept distinct from an explicitly neutral one / ranges print floor-to-close spans, mark open spans as ongoing and go red on an inverted or overlapping range / comparison lists each side separately with no synthesised affinity value, and the as-of snapshot refuses to exceed the full point count or carry a future floor / export renders the pair trajectory with a kernel summary line and rejects internal paths / anomaly segments keep the three unresolved kinds apart plus unknown floors, name-keyed grouping and truncation; Q21 page (20 tests) | 5438d29 |
| EA4 | Time capsule | done | frame table is sorted by floor with floor-less and malformed entries counted separately, never forced into the timeline / a missing host cursor reports cursor-required and passing the last frame reports at-end instead of snapping to the nearest frame / autoplay reports how many frames it will play and whether it hits the end, and a paused capsule advances zero frames / persistent position separates host-absent, stored-absent, match and differs, and a mismatch goes red rather than silently overwriting / toc marks the current frame and goes red on duplicated floors / restore re-runs the real replay for that frame and reports the replay state name when it is not ok; Q22 page (20 tests) | ae0ce5f |
| EA5 | Graph exploration | done | neighbourhood expansion reports how many hops it walked and marks each step as following or reversing a directed edge / path tracing names both endpoints, keeps same-node and node-not-found apart and says no-path instead of not-computed / connected clusters keep isolated memories in their own list instead of merging them / degree ranking prints out-degree, in-degree and total as three columns with zero-degree nodes listed separately / graph health splits dangling relations, self loops and duplicated record ids, and only duplicated ids block because the graph silently eats one copy / export writes a snapshot with a node list and refuses to persist when an internal path leaks; Q23 page (20 tests) | 949e696 |
| EA6 | Memory chronicle | done | volumes come from the host eras or fall back to floor bands, and memories outside every volume are listed separately instead of swallowed / entries keep the kernel order and print volume, story clock and source key, with same-moment items counted apart / undated memories sink to their own list and are never replaced by a wall clock / gaps report the longest span and alert count against a threshold, and a single memory says too-few instead of zero gap / the source list counts unique keys and states how many entries cannot be traced back / export writes volume headers plus every entry line and refuses to persist when an internal path leaks; Q24 page (20 tests) | 15009d3 |
| EA7 | Memory card | done | the card face counts lived, heard, misled and unknown as four separate columns instead of one known-count / every slot entry prints its fact, floor and source, and misled entries carry a do-not-write-as-world-truth note / doubt, correct and retract are counted as unrecorded and never pushed into the unknown slot, and an acquire with a missing source is flagged instead of treated as eyewitness / two characters are contrasted as onlyLeft, onlyRight, shared and misledSide with no synthesised difference score / a missing time point reports time-unknown instead of treating the full set as one moment, and truncation is counted / export writes the four slot labels plus unrecorded reads and refuses to persist on a leaked path; Q25 page (20 tests) | 261dc02 |
| EA8 | Conflict mediation | done | the conflict list shows both sides with their floors and separates decided from pending / every conflict offers exactly three candidate resolutions and states that the machine chose none of them / a decision without a named actor is flagged auto-decision and an option outside the three is flagged unknown-option, so nothing can be signed on the machine behalf / each named decision is re-checked through the kernel and a refusal is reported as refused instead of resolved / conflicts nobody decided stay in a pending list rather than being archived as solved / export writes the candidates, decided rows and pending rows and refuses to persist when an internal path leaks; Q26 page (20 tests) | 29512f1 |
| EA9 | Injection transparency | done | all six quantities are reported side by side with their own definitions and never converted into each other / an unmeasurable quantity reads as unmeasurable instead of 0 and the reason is printed next to it / the attribution source is stated as one of no-trim, trace, trace-span or unknown and unknown is flagged attribution-unknown so the page cannot be green while nobody knows which block was kept / every candidate block is listed as kept, dropped, partial, unknown or empty with the characters that really entered the payload and partial blocks report the exact kept prefix / unattributable characters are counted separately as a measured zero or as the whole batch, never inferred back from includes / the capacity section explains why the dropped-block characters and the trim reduction differ and attributes the difference to the frame characters, and export writes the one-line diagnostic plus the block texts and refuses to persist when an internal path leaks; Q27 page (20 tests) | 20fbd0d |
| EA10 | Budget slider | done | the slider draws ticks from the real min, max and step and marks the live position instead of inventing a value / a budget outside the range or missing entirely is flagged as a defect rather than shown as if it were in force / preview is produced by the budget orchestrator so the admitted and sacrificed counts are the kernel numbers, and an empty candidate list reads as no-material rather than everything fits / the save state distinguishes never-saved, in-sync and unsaved-change, and the default value drives the restore action / the tier table reads the four pools from the transparent allocation receipt and reports a protected core pool that legally exceeds its own cap / over-limit alert raises budget-over-max and mandatory-over-budget separately, and export writes every pool, every sacrifice reason and the material texts and refuses to persist when an internal path leaks; Q28 page (20 tests) | 5a635bb |
| EA11 | Memory health check | done | the overall grade comes from the health board and the checkup bridge together and drops to D as soon as one record is broken, so a damaged library can never be read as merely growing fast / corruption lists every bad record with its position and reason (missing id, empty body, duplicated id) instead of only a count / dangling relations are listed endpoint by endpoint and the duplicate count is taken from the host readings rather than recounted on the page / the four checkup items show their own thresholds and a missing reading stays unmeasured instead of becoming zero, and an all-unknown reading set is not accepted as the healthy hat the bridge falls back to / the disposal section only lists non-zero items and points each of them at a delivered page, and the history row compares totals and broken counts against the last persisted checkup / export writes every summary line, every broken record, every dangling edge and the record texts and refuses to persist when an internal path leaks; Q29 page (20 tests) | 9d5a449 |
| EA12 | Credibility | done | the five source classes are listed with their own base scores and counts, and an unlabelled record is counted as unspecified instead of being silently promoted to firsthand / the filter row reports what the host filter actually kept and runs the single-criterion variants separately rather than guessing why a compound filter dropped something / the lift preview shows for every record what one corroboration would do and what a refutation would do, stating that a refutation drops it to zero and out of default recall / the trail lists every adjustment with before, after, who, why and when, and an empty trail is stated as never adjusted rather than all correct / the statistics report the measured average credibility, default recall count, how many were excluded and how many are refuted / export writes the summaries, the five class rows, the lift previews, the trail and the record texts and refuses to persist when an internal path leaks; Q30 page (20 tests) | 0c6e5a6 |
| EA13 | Multi-archive overview | todo | — | — |
| EA14 | Migration wizard | todo | — | — |
| EA15 | Cross-archive copy | todo | — | — |
| EA16 | Query workbench | todo | — | — |
| EA17 | Memory sharing | todo | — | — |
| EA18 | Cognitive dual time | todo | — | — |

## ruby-phone — 36 packages

| # | Package | State | Done sub-capabilities | Commit |
|---|---|---|---|---|
| BO1 | moments social | todo | — | — |
| BO2 | investigation board | todo | — | — |
| BO3 | darknet trading | todo | — | — |
| BO4 | audio playback | todo | — | — |
| BO5 | network connectivity | todo | — | — |
| BO6 | security scan | todo | — | — |
| BO7 | hardware monitor | todo | — | — |
| BO8 | caphealth weekly | todo | — | — |
| BO9 | accessdesk visitors | todo | — | — |
| BO10 | sullydesk tickets | todo | — | — |
| BO11 | ledger budget | todo | — | — |
| BO12 | tarot log | todo | — | — |
| BO13 | lexiscore progress | todo | — | — |
| BO14 | freehome layout | todo | — | — |
| BO15 | keyboard setup | todo | — | — |
| BO16 | asset portfolio | todo | — | — |
| BO17 | memory browser | todo | — | — |
| BO18 | long-list stability | todo | — | — |
| EO1 | Full backup | todo | — | — |
| EO2 | Multilingual runtime | todo | — | — |
| EO3 | Home widget | todo | — | — |
| EO4 | Lock screen | todo | — | — |
| EO5 | Notification centre | todo | — | — |
| EO6 | Global search | todo | — | — |
| EO7 | Cross-app undo | todo | — | — |
| EO8 | Clipboard | todo | — | — |
| EO9 | File manager | todo | — | — |
| EO10 | Permission centre | todo | — | — |
| EO11 | Offline queue | todo | — | — |
| EO12 | Startup performance | todo | — | — |
| EO13 | Media memory | todo | — | — |
| EO14 | State bus | todo | — | — |
| EO15 | Data health check | todo | — | — |
| EO16 | Theme system | todo | — | — |
| EO17 | Accessibility | todo | — | — |
| EO18 | Quick actions | todo | — | — |