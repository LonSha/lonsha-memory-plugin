# Agent Note: Player panel, backfill and scoped preference recall

Status: implemented

## Problem

In the isolated Seraphina chat the player disclosed a drink preference, but the local extractor summarized only the reply. A second independent gate skipped retrieval for chats with five or fewer non-user turns. Neither an accurate transcript nor successful controlled prompt delivery established natural recall.

## Decision

Bind manual backfill to the scan, not merely to the context at execution. Both settings surfaces confirm the actual (at most 30) floors. Recheck after lock acquisition and extraction; stale work cannot advance the scan bookmark. The isolated ST run rejected A-to-B backfill with zero extraction, save or bookmark calls. Edit, swipe, message replacement and epoch changes also invalidated plans.

Source counts are aggregates, not individual save events. Snapshot the batch summary floor before awaiting host persistence; show it only against the retained batch. A rendered open promise at floor zero and an injected diagnostic refusal row both passed real browser checks. A real pointer toggle hid/revealed developer lanes across panel reopen.

Capture a narrow affirmative source during normal extraction, not during generation. Store the player's exact source, floor, avatar/chat scope and both swipe identities as a separate property of the reply summary. Do not add this text to general summary prose: folding and unscoped text indexes would propagate it outside its eligibility checks. The local search matches active summaries by scene, revalidates the source and permits a short chat to run ordinary recall only for a qualified match. The cue is built from surviving candidates and checked again at rendering. A rendered cue is not reusable cache evidence.

Switching to a different chat with no extension save previously retained the in-memory summaries and suspense list. An explicit identity change to an empty chat now invalidates pending extraction and clears the registered runtime memory surfaces without saving or deleting the old chat. The browser test uses the real suspense list and verifies that returning to the previous chat reloads its disclosure.

Manual scans start at zero because holes may predate the incremental bookmark. Only a confirmed, failure-free batch can advance it, never backwards. The two panels share a receipt formatter: extraction counts do not prove persistence. A busy lock has no receipt. After awaiting storage, revalidate the chat before associating the receipt with the scan. A failed save can leave an in-memory row; rescanning is not proof of durability.

An explicit same-turn drink choice suppresses the tested preference cue. Compare the two cafe requests at the same floor, with the same preceding history: consecutive similar scenes would also trigger the repetition guard and give a false pass.

## Alternatives considered

Backfill checks summary coverage under the extraction lock. A scan-time cache cannot tell whether another extraction finished while waiting. A covered target is a skip, not a new save receipt. Resume excludes omitted floors both as a stopping point and as evidence for open threads. For a direct question about a player's preference, a character's acknowledgement does not revoke the source; a later player choice or withdrawal still takes precedence.

A transcript scan would also find the words in the failing control, but would bypass extraction, selection and character knowledge. Turning off the short-chat guard entirely would make unrelated exchanges pay for retrieval. A scoped property leaves old archives readable without inventing evidence for them.

## Consequences

The original cafe assertion in `tests/host/player-round2.cjs` passes after save and reopen on the local fallback; the clock control has neither cue nor quote. Edit, deletion, either swipe and explicit withdrawal suppress the tested preference. Reversing the edit/swipe restores it. The separate host runner requires a disposable loopback ST profile and is not a standalone repository audit. Tested phrases and occasions are deliberately bounded and solo-only. No retroactive transcript mining, live model quality claim or release certification.

Related: [controlled delivery and player corrections](2026-11-28-player-continuity.md).
