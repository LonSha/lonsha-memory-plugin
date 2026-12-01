# Agent Note: Player continuity at the chat boundary

Status: implemented

## Problem

A reply can be wrong even when the fact ledger is right. Correcting one must not silently rewrite the other. The resume view and preference cues also need evidence from this chat, not a plausible continuation.

## Decision

Keep reply-only feedback separate from versioned fact changes and scoped character-knowledge rules. Verify saves by reading the chat back. Both home views link an open thread to its matching source floor. Preference cues require a direct disclosure and a matching candidate after visibility filtering.

Apply scoped line filtering at both prompt slots and the interceptor fallback. A slot write is evidence of plugin output, not evidence of why a model answered.

## Alternatives considered

Converting every injection block to a string would bypass the budget-tier exception, but an array of enriched facts is not a prompt. The atmosphere adapter joins a residual to an allowed fact and emits only its textual cue. A guessed mood without a matching fact supplies no text.

## Consequences

A missing source or unmatched disclosure can leave a view or cue empty. Literal, scoped projection is not a semantic privacy filter. The fact and scope-rule saves are not an atomic transaction.

The isolated host check reopens the same chat before testing both prompt slots with controlled candidates. Test slot failure separately on an outgoing copy. These checks establish delivery to the host, not native recall quality or model compliance.
