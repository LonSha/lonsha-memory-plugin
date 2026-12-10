/* ============================================================
 * character-memory-replay.js - role-specific, floor-bounded replay composition
 * Composes existing POV, knowledge-trace, relay, and temporal owners.
 * Derived prompt material only; never persists a second fact store.
 * ============================================================ */
(function (root, factory) {
    if (typeof define === 'function' && define.amd) define([], factory);
    else if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaCharacterMemoryReplay = factory();
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    const MAX_ENTRIES = 12;
    const MAX_SCAN = 200;
    const MAX_TEXT = 300;
    const MAX_CHARS = 1800;

    function str(value, max = MAX_TEXT) {
        return String(value == null ? '' : value).replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max);
    }
    function floorOf(value) {
        if (typeof value === 'number' && Number.isFinite(value) && value >= 0) return Math.trunc(value);
        if (typeof value === 'string' && /^\d+$/.test(value.trim()) && Number.isFinite(Number(value))) return Math.trunc(Number(value.trim()));
        return null;
    }
    function loadLib(globalName, fileName) {
        try { if (typeof globalThis !== 'undefined' && globalThis[globalName]) return globalThis[globalName]; } catch (_) {}
        if (typeof require === 'function') {
            try { return require('./' + fileName); } catch (_) {}
        }
        return null;
    }
    function povProjector(opts) { return opts.povProjection !== undefined ? opts.povProjection : loadLib('LonShaPovProjection', 'pov-projection.js'); }
    function relayOwner(opts) { return opts.knowledgeRelay !== undefined ? opts.knowledgeRelay : loadLib('LonShaKnowledgeRelayChain', 'knowledge-relay-chain.js'); }
    function temporalOwner(opts) { return opts.temporalValidity !== undefined ? opts.temporalValidity : loadLib('LonShaTemporalValidity', 'temporal-validity-workflow.js'); }
    function refsFor(pov) {
        return new Set([pov.id, pov.factId, pov.experienceRef, ...(Array.isArray(pov.experienceRefs) ? pov.experienceRefs : [])]
            .map(value => str(value, 120)).filter(Boolean));
    }
    function isLinked(trace, refs) {
        return [trace.povId, trace.povRef, trace.memoryRef, trace.experienceRef, trace.factId, trace.evidenceKey]
            .some(value => refs.has(str(value, 120)));
    }
    function traceId(trace) { return str(trace.traceId || trace.id, 80); }
    function explainExcluded(out, id, reason) {
        if (!out.excludedReasons.some(item => item.id === str(id, 80) && item.reason === reason)) {
            out.excludedReasons.push({ id: str(id, 80), reason });
        }
    }
    function relayAllowed(trace, chains, relay, viewer, at, out) {
        const relayId = str(trace.relayFactId || trace.relayId, 120);
        const relayDeclared = !!relayId || trace.via === 'told' || trace.relayRequired === true || trace.requiresSecret === true || trace.hasSecret === true;
        if (!relayDeclared) return { floor: floorOf(trace.floor) };
        if (!relayId) { explainExcluded(out, traceId(trace), 'relay-reference-required'); return false; }
        const matches = chains.filter(item => item && str(item.factId, 120) === relayId);
        const chain = matches.length === 1 ? matches[0] : null;
        if (!chain) { explainExcluded(out, traceId(trace), 'relay-chain-missing'); return false; }
        if (!relay || typeof relay.isKnownAt !== 'function') {
            explainExcluded(out, traceId(trace), 'relay-module-unavailable');
            return false;
        }
        const status = relay.isKnownAt(chain, viewer, at);
        if (!status || status.known !== true) {
            explainExcluded(out, traceId(trace), (status && status.reason) || 'relay-not-authorized');
            return false;
        }
        if ((trace.requiresSecret === true || trace.hasSecret === true) && status.canAccessSecret !== true) {
            explainExcluded(out, traceId(trace), 'secret-not-authorized');
            return false;
        }
        const learned = floorOf(status.floor);
        if (learned === null || learned > at || status.hop?.authorized !== true) {
            explainExcluded(out, traceId(trace), 'relay-proof-invalid'); return false;
        }
        return { floor: Math.max(floorOf(trace.floor), learned) };
    }
    function temporalAllowed(trace, temporal, at, out) {
        const temporalStatuses = temporal && temporal.TEMPORAL_STATUS
            ? Object.values(temporal.TEMPORAL_STATUS) : [];
        const hasRange = ['validFromFloor', 'validUntilFloor']
            .some(key => Object.prototype.hasOwnProperty.call(trace, key));
        const hasLifecycleStatus = temporalStatuses.includes(trace.status);
        const isCancelled = trace.isCancelled === true;
        if (!hasRange && !hasLifecycleStatus && !isCancelled) return true;
        if (!temporal || typeof temporal.explainFact !== 'function') {
            explainExcluded(out, traceId(trace), 'temporal-module-unavailable');
            return false;
        }
        const verdict = temporal.explainFact(trace, { at, allowHistorical: true });
        if (!verdict || verdict.eligible !== true) {
            explainExcluded(out, traceId(trace), (verdict && verdict.reason) || 'temporal-ineligible');
            return false;
        }
        return true;
    }
    function projectionAt(P, pov, traces, secrets, viewer, at) {
        try {
            const result = P.project({ povs: [pov], traces, secrets, characters: [viewer] }, { viewer, at });
            const leak = result && result.leakScan;
            if (!result || result.degraded || !leak || leak.degraded === true
                || !Number.isFinite(leak.hits) || leak.hits !== 0
                || result.viewerKnown !== true || result.atKnown !== true) {
                return { ok: false, result: result || null };
            }
            return { ok: true, result };
        } catch (_) { return { ok: false, result: null }; }
    }
    function findPovRow(projected, id) {
        return (projected?.tiers?.knows || []).find(row => row && row.source === 'pov' && row.ref?.id === id) || null;
    }
    function findTraceRow(projected, trace) {
        const id = traceId(trace);
        if (!id) return null;
        for (const tier of ['knows', 'suspects', 'believes', 'blind', 'undecided']) {
            const row = (projected?.tiers?.[tier] || []).find(item => item && item.source === 'trace' && item.ref?.id === id);
            if (row) return row;
        }
        return null;
    }
    function visibleText(row) {
        if (!row || row.masked || !['knows', 'suspects', 'believes'].includes(row.tier)) return '';
        return str(row.title);
    }
    function buildReplay(input, options) {
        const src = input && typeof input === 'object' ? input : {};
        const opts = options && typeof options === 'object' ? options : {};
        const viewer = str(opts.viewer || src.viewer, 40);
        const at = floorOf(opts.at !== undefined ? opts.at : src.at);
        const P = povProjector(opts);
        const Relay = relayOwner(opts);
        const Temporal = temporalOwner(opts);
        const out = {
            kind: 'character_memory_replay', version: 1, state: 'unavailable',
            face: 'character-memory-replay', viewer, at, entries: [], excludedReasons: [],
            text: '', counts: { input: 0, included: 0, excluded: 0, truncated: 0 }, writesNothing: true
        };
        if (!viewer) { out.state = 'unknown-viewer'; explainExcluded(out, '', 'viewer-required'); return out; }
        if (at === null) { out.state = 'unknown-floor'; explainExcluded(out, '', 'floor-required'); return out; }
        if (!P || typeof P.project !== 'function') { out.state = 'module-absent'; explainExcluded(out, '', 'pov-projection-unavailable'); return out; }

        const allPovs = Array.isArray(src.povs) ? src.povs : (Array.isArray(src.povs?.povs) ? src.povs.povs : []);
        const allTraces = Array.isArray(src.traces) ? src.traces : (Array.isArray(src.traces?.traces) ? src.traces.traces : []);
        const povs = allPovs.slice(-MAX_SCAN).slice().sort((a, b) => (floorOf(b?.floor) ?? -1) - (floorOf(a?.floor) ?? -1));
        // An incomplete trace tail can resurrect a superseded belief. Keep experiences,
        // but do not derive cognition from a partially scanned history.
        const traces = allTraces.length <= MAX_SCAN ? allTraces : [];
        const secrets = Array.isArray(src.secrets) ? src.secrets : (Array.isArray(src.secrets?.items) ? src.secrets.items : []);
        const chains = Array.isArray(src.relayChains) ? src.relayChains : [];
        const maxChars = Number.isFinite(opts.maxChars) ? Math.max(0, Math.min(MAX_CHARS, Math.floor(opts.maxChars))) : MAX_CHARS;
        const header = `〔角色记忆回放｜${viewer}截至第${at}层〕\n当时的误信不是世界事实；后来的理解不得倒写进过去。`;
        let usedChars = header.length;
        out.counts.input = allPovs.length;
        out.counts.truncated = Math.max(0, allPovs.length - MAX_SCAN);
        if (allTraces.length > MAX_SCAN) explainExcluded(out, '', 'trace-scan-limit');

        const eligibleAt = (linked, point) => {
            const eligible = [];
            for (const trace of linked) {
                const tf = floorOf(trace.floor);
                if (tf === null) { explainExcluded(out, traceId(trace), 'trace-floor-unknown'); continue; }
                if (tf > point) continue;
                try {
                    const permission = relayAllowed(trace, chains, Relay, viewer, point, out);
                    if (!permission || !temporalAllowed(trace, Temporal, point, out)) continue;
                    // The projected learning floor cannot precede the relay proof.
                    eligible.push(Object.assign({}, trace, { floor: permission.floor }));
                } catch (_) { explainExcluded(out, traceId(trace), 'knowledge-owner-threw'); }
            }
            return eligible;
        };
        for (const rawPov of povs) {
            const pov = rawPov && typeof rawPov === 'object' ? rawPov : {};
            const id = str(pov.id, 60);
            const owner = str(pov.owner, 40);
            const sourceFloor = floorOf(pov.floor);
            if (!id || owner !== viewer || sourceFloor === null || sourceFloor > at) {
                explainExcluded(out, id, !id ? 'pov-id-missing' : owner !== viewer ? 'viewer-mismatch' : sourceFloor === null ? 'pov-floor-unknown' : 'pov-from-future');
                continue;
            }
            const refs = refsFor(pov);
            refs.add(id);
            const linked = traces.filter(trace => trace && typeof trace === 'object' && isLinked(trace, refs));
            const eventEligible = eligibleAt(linked, sourceFloor);
            const currentEligible = eligibleAt(linked, at);
            const projectedExperience = projectionAt(P, pov, [], [], viewer, sourceFloor);
            const experienceRow = findPovRow(projectedExperience.result, id);
            const originalExperience = projectedExperience.ok ? visibleText(experienceRow) : '';
            if (!originalExperience) {
                explainExcluded(out, id, projectedExperience.ok ? 'experience-not-proven-known' : 'experience-projection-degraded');
                continue;
            }

            const replayPov = { id, owner, content: originalExperience, floor: sourceFloor };
            const eventView = projectionAt(P, replayPov, eventEligible, secrets, viewer, sourceFloor);
            const currentView = projectionAt(P, replayPov, currentEligible, secrets, viewer, at);
            if (!eventView.ok || !currentView.ok) { explainExcluded(out, id, 'knowledge-projection-degraded'); continue; }

            const beliefAtTime = [];
            const currentUnderstanding = [];
            for (const trace of linked) {
                const eventRow = findTraceRow(eventView.result, trace);
                const eventFloor = floorOf(eventRow?.floor);
                if (eventRow?.tier === 'believes' && eventFloor !== null && eventFloor <= sourceFloor) {
                    const text = visibleText(eventRow);
                    if (text) beliefAtTime.push(text);
                }
                const currentRow = findTraceRow(currentView.result, trace);
                const traceFloor = floorOf(currentRow?.floor);
                if (currentRow && ['knows', 'suspects', 'believes'].includes(currentRow.tier)
                    && traceFloor !== null && traceFloor > sourceFloor && traceFloor <= at) {
                    const text = visibleText(currentRow);
                    if (text) currentUnderstanding.push({ text, tier: currentRow.tier, floor: traceFloor });
                }
            }
            const entry = {
                face: out.face, viewer, at, factId: id, memoryLayer: 'pov',
                knowledgeTier: 'knows', originalExperience,
                beliefAtTime: [...new Set(beliefAtTime)], currentUnderstanding,
                masked: false, sourceFloors: { experience: sourceFloor, current: at }, excludedReasons: []
            };
            const lines = [`- 第${sourceFloor}层：${originalExperience}`];
            for (const belief of entry.beliefAtTime) lines.push(`  当时我以为：${belief}`);
            for (const understanding of currentUnderstanding) {
                const label = understanding.tier === 'believes' ? '后来仍相信' : understanding.tier === 'suspects' ? '后来起疑' : '后来知道';
                lines.push(`  ${label}（第${understanding.floor}层）：${understanding.text}`);
            }
            entry.text = lines.join('\n');
            if (out.entries.length >= MAX_ENTRIES || usedChars + 1 + entry.text.length > maxChars) {
                out.counts.truncated++; continue;
            }
            usedChars += 1 + entry.text.length;
            out.entries.push(entry);
        }
        out.counts.included = out.entries.length;
        out.counts.excluded = out.excludedReasons.length;
        if (out.entries.length) {
            out.state = 'ok';
            out.text = `${header}\n${out.entries.map(entry => entry.text).join('\n')}`;
        } else if (out.state === 'unavailable') out.state = 'empty';
        return out;
    }
    return Object.freeze({ VERSION: 1, MAX_ENTRIES, MAX_CHARS, buildReplay });
}));
