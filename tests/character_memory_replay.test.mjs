import test from 'node:test';
import assert from 'node:assert/strict';
import Replay from '../character-memory-replay.js';
// Projection is exercised through the replay engine's real owner calls.

import Relay from '../knowledge-relay-chain.js';
import Temporal from '../temporal-validity-workflow.js';
import Ledgers from '../memory-ledgers.js';
import Injection from '../engine-injection-pipeline.js';
import Execution from '../engine-execution-pipeline.js';
import Organs from '../memory-organs.js';
import FactLifecycle from '../fact-unified-lifecycle-matrix.js';
import KnowledgeTrace from '../knowledge-trace.js';
import { readManifest, loadIife } from './_iife_load.mjs';

const pov = (overrides = {}) => ({
    id: 'pov-90', owner: 'Alice', content: 'Alice found a sealed letter.', floor: 90,
    experienceRef: 'experience-90', ...overrides
});
const trace = (overrides = {}) => ({
    traceId: 'trace-1', character: 'Alice', fact: 'The letter was forged.',
    action: 'misbelieve', floor: 90, experienceRef: 'experience-90', ...overrides
});
const build = (povs, traces, options = {}) => Replay.buildReplay({ povs, traces }, {
    viewer: 'Alice', at: 120, ...options
});

test('replay keeps the event belief separate from later understanding at floors 90 and 120', () => {
    const result = build([pov()], [
        trace(),
        trace({ traceId: 'trace-2', action: 'correct', floor: 120 })
    ]);
    assert.equal(result.state, 'ok');
    assert.deepEqual(result.entries[0].beliefAtTime, ['The letter was forged.']);
    assert.deepEqual(result.entries[0].currentUnderstanding, [{
        text: 'The letter was forged.', tier: 'knows', floor: 120
    }]);
    assert.match(result.text, /当时我以为：The letter was forged/);
    assert.match(result.text, /后来知道（第120层）/);
    assert.equal(result.writesNothing, true);
});

test('legacy POV and knowledge rows are not associated by character, floor, or similar text', () => {
    const legacyPov = pov();
    delete legacyPov.experienceRef;
    const unrelated = trace({ fact: 'Unrelated belief.', floor: 90 });
    delete unrelated.experienceRef;
    const result = build([legacyPov], [unrelated]);
    assert.equal(result.entries.length, 1);
    assert.deepEqual(result.entries[0].beliefAtTime, []);
    assert.deepEqual(result.entries[0].currentUnderstanding, []);
    assert.doesNotMatch(result.text, /Unrelated belief/);
});

test('explicit POV id association is accepted, while future knowledge does not enter an earlier replay', () => {
    const linked = trace({ povId: 'pov-90', action: 'correct', floor: 120 });
    const result = build([pov()], [linked], { at: 100 });
    assert.equal(result.entries.length, 1);
    assert.deepEqual(result.entries[0].currentUnderstanding, []);
});

test('relay knowledge is checked at event and current floors independently', () => {
    const root = Relay.createRelayChain({ factId: 'relay-letter', originSpeaker: 'Alice', content: 'letter', floor: 90 });
    const shared = Relay.appendRelayHop(root.chain, { from: 'Alice', to: 'Alice', floor: 100 });
    assert.equal(shared.ok, false, 'self relay is prohibited');
    const chain = Relay.appendRelayHop(root.chain, { from: 'Alice', to: 'Bob', floor: 120 }).chain;
    const item = pov({ owner: 'Bob' });
    const linked = trace({
        character: 'Bob', action: 'acquire', floor: 90, via: 'told', relayFactId: 'relay-letter',
        experienceRef: 'experience-90'
    });
    const result = Replay.buildReplay({ povs: [item], traces: [linked], relayChains: [chain] }, {
        viewer: 'Bob', at: 130
    });
    assert.equal(result.entries.length, 1);
    assert.deepEqual(result.entries[0].beliefAtTime, []);
    assert.deepEqual(result.entries[0].currentUnderstanding, [{
        text: 'The letter was forged.', tier: 'knows', floor: 120
    }]);
});

test('secret relay without secret authorization and missing relay proof fail closed', () => {
    const root = Relay.createRelayChain({ factId: 'secret-1', originSpeaker: 'Alice', content: 'rumor', secret: 'hidden secret', floor: 90 });
    const chain = Relay.appendRelayHop(root.chain, { from: 'Alice', to: 'Bob', floor: 100, passSecret: false }).chain;
    const secretTrace = trace({
        traceId: 'secret-trace', character: 'Bob', action: 'acquire', via: 'told', relayFactId: 'secret-1',
        requiresSecret: true, floor: 100
    });
    const bobPov = pov({ owner: 'Bob' });
    const denied = Replay.buildReplay({ povs: [bobPov], traces: [secretTrace], relayChains: [chain] }, { viewer: 'Bob', at: 120 });
    assert.deepEqual(denied.entries[0].currentUnderstanding, []);
    assert.ok(denied.excludedReasons.some(item => item.reason === 'secret-not-authorized'));
    const missing = build([pov()], [trace({ via: 'told', relayFactId: 'missing' })]);
    assert.ok(missing.excludedReasons.some(item => item.reason === 'relay-chain-missing'));
});

test('masked, undecided, cancelled, unknown-floor, and unlinked traces never disclose text', () => {
    const rows = [
        trace({ traceId: 'blind', action: 'unaware', fact: 'Blind secret content.' }),
        trace({ traceId: 'cancelled', action: 'acquire', fact: 'Cancelled plan.', status: Temporal.TEMPORAL_STATUS.CANCELLED }),
        trace({ traceId: 'unknown-floor', action: 'misbelieve', fact: 'Unknown-floor belief.', floor: null }),
        trace({ traceId: 'future', action: 'misbelieve', fact: 'Future belief.', floor: 130 }),
        trace({ traceId: 'unlinked', action: 'misbelieve', fact: 'Unlinked belief.', experienceRef: 'other-exp' })
    ];
    const result = build([pov()], rows);
    for (const text of ['Blind secret content.', 'Cancelled plan.', 'Unknown-floor belief.', 'Future belief.', 'Unlinked belief.']) {
        assert.equal(result.text.includes(text), false, text + ' must not leak into replay');
    }
    assert.equal(result.entries.length, 1);
});

test('ordinary trace status is not misread as temporal lifecycle metadata', () => {
    let calls = 0;
    const temporal = {
        TEMPORAL_STATUS: Temporal.TEMPORAL_STATUS,
        explainFact() { calls++; return { eligible: false, reason: 'unexpected' }; }
    };
    const result = build([pov()], [trace({ status: 'active' })], { temporalValidity: temporal });
    assert.equal(calls, 0);
    assert.deepEqual(result.entries[0].beliefAtTime, ['The letter was forged.']);
});

test('projection without a valid leak-scan receipt is rejected', () => {
    const projection = {
        project() { return { viewerKnown: true, atKnown: true, degraded: false, tiers: { knows: [] } }; }
    };
    const result = build([pov()], [], { povProjection: projection });
    assert.equal(result.entries.length, 0);
    assert.ok(result.excludedReasons.some(item => item.reason === 'experience-projection-degraded'));
});

test('PovMemory stores explicit references with a bounded deduplicated list', () => {
    const ledger = new Ledgers.PovMemory();
    const first = ledger.add('Alice', 'Same experience', 90, { experienceRef: 'ref-1' });
    ledger.add('Alice', 'Same experience', 91, { experienceRef: 'ref-1' });
    for (let i = 2; i <= 30; i++) ledger.add('Alice', 'Same experience', 90 + i, { experienceRef: 'ref-' + i });
    assert.equal(first.experienceRefs.length, 20);
    assert.equal(new Set(first.experienceRefs).size, 20);
    assert.equal(first.experienceRefs.at(-1), 'ref-30');
});

function anyStub() {
    const stub = new Proxy(function () {}, {
        get: (_target, key) => {
            if (key === Symbol.toPrimitive) return () => '';
            if (key === 'then') return undefined;
            if (key === Symbol.iterator) return function* () {};
            if (key === 'length') return 0;
            if (key === 'toString') return () => '';
            return stub;
        },
        apply: () => stub
    });
    return stub;
}
function makeInjectionEngine(overrides = {}) {
    const real = {
        config: { config: {
            vectorTopK: 8, injectionBudget: 3000, memoryTokenBudget: 2700,
            recallTierEnabled: false, adaptiveBudget: false, debugMode: false,
            cacheFriendlyInjection: false, resonanceConsolidationEnabled: false
        } },
        pov: { export: () => [pov()] },
        worldProg: { knowledgeTraces: { traces: [trace()] }, secretLedger: { items: [] } },
        _currentSpeaker: 'Alice', _currentFloor: 120,
        getCurrentFloor: () => 120,
        summary: { getGrandChroniclePrompt: () => '', lockedFactsForPrompt: () => '' },
        graph: { nodes: new Map(), edges: new Map() },
        status: { getGeoPrompt: () => '', characters: {} },
        clock: { getContextPrompt: () => '', date: '' },
        ...overrides
    };
    return new Proxy(real, { get: (target, key) => key in target ? target[key] : anyStub() });
}

test('real buildInjection includes replay in final prompt and source counts, including replay-only turns', () => {
    Injection.bindDeps({
        _moduleLib: () => null,
        _characterMemoryReplayLib: () => Replay,
        errLog: () => {}
    });
    const engine = makeInjectionEngine();
    const text = Injection.buildInjection(engine, [], 'Alice');
    assert.match(text, /角色记忆回放/);
    assert.match(text, /Alice found a sealed letter/);
    assert.equal(engine._lastCharacterMemoryReplay.state, 'ok');
    assert.equal(engine._injectionTraceDraft.sourceBlocks.characterMemoryReplay, 1);
    Injection.bindDeps({
        _moduleLib: () => null,
        _characterMemoryReplayLib: () => ({
            buildReplay: () => ({ state: 'ok', text: '〔角色记忆回放〕' + '段'.repeat(1200) + 'REPLAY_TAIL_MARKER' })
        }),
        errLog: () => {}
    });
    const tiny = makeInjectionEngine({ config: { config: {
        vectorTopK: 8, injectionBudget: 400, memoryTokenBudget: 0,
        recallTierEnabled: false, adaptiveBudget: false, debugMode: false,
        cacheFriendlyInjection: false, resonanceConsolidationEnabled: false, budgetStrategy: 'balanced'
    } } });
    const tinyText = Injection.buildInjection(tiny, [], 'Alice');
    assert.equal(tiny._injectionTraceDraft.sourceBlocks.characterMemoryReplay, 1);
    assert.equal(tiny._lastCharacterMemoryReplay.state, 'ok');
    assert.equal(tinyText.includes('REPLAY_TAIL_MARKER'), false);
    assert.ok(tiny._lastBudgetStats.afterChars < tiny._lastBudgetStats.beforeChars);
    assert.ok(tiny._lastBudgetStats.droppedChars > 0);
});

test('manifest loads replay before the injection host and replay observes its own character cap', () => {
    const manifest = readManifest();
    assert.ok(manifest.extra_js.includes('character-memory-replay.js'));
    assert.equal(manifest.extra_js.filter(file => file === 'character-memory-replay.js').length, 1);
    assert.ok(manifest.extra_js.indexOf('pov-projection.js') < manifest.extra_js.indexOf('character-memory-replay.js'));
    assert.ok(manifest.extra_js.indexOf('character-memory-replay.js') < manifest.extra_js.indexOf('engine-injection-pipeline.js'));
    const result = build(Array.from({ length: 14 }, (_, i) => pov({ id: 'p' + i, floor: i + 1 })), [], { maxChars: 1800 });
    assert.ok(result.counts.included <= Replay.MAX_ENTRIES);
    assert.ok(result.counts.truncated > 0);
    assert.equal(result.writesNothing, true);
});

test('browser global loading exposes replay and missing owners fail closed without prompt text', () => {
    const globalReplay = loadIife('character-memory-replay.js', 'LonShaCharacterMemoryReplay');
    assert.equal(typeof globalReplay.buildReplay, 'function');
    const absent = globalReplay.buildReplay({ povs: [pov()] }, {
        viewer: 'Alice', at: 120, povProjection: null
    });
    assert.equal(absent.state, 'module-absent');
    assert.equal(absent.text, '');
    assert.equal(absent.writesNothing, true);
});

function makeExecutionEngine() {
    const povLedger = new Ledgers.PovMemory();
    const worldProg = new Organs.WorldProgress();
    worldProg.addPromise = () => null;
    worldProg.checkPromises = () => {};
    worldProg.decayArcs = () => {};
    const nodes = new Map();
    return {
        config: { config: {
            memoryHealingImmunityEnabled: false,
            povIsolation: true, worldProgressEnabled: true, suspenseEnabled: false,
            charMemEnabled: false, plotTimeline: false,
            outlineDirectorEnabled: false, sceneEnabled: false,
            itemLedgerEnabled: false, characterStateEnabled: false,
            protagonistTracking: false, todoTrackingEnabled: false,
            pairMemoryEnabled: false, moneyLedgerEnabled: false,
            conflictBookEnabled: false, cseEnabled: false,
            narrativePulseEnabled: false, cardCollectionEnabled: false,
            floorLedgerEnabled: false, autoSave: false, debugMode: false
        } },
        pov: povLedger,
        worldProg,
        readWorldLedger: () => {},
        optimizeMemory: () => {},
        extractStoryDate: () => '',
        graph: {
            nodes,
            snapshotGraph: () => {},
            findCharacterByName: name => Array.from(nodes.values()).find(node => node.name === name) || null,
            addNode(node) { const id = 'n_' + (nodes.size + 1); nodes.set(id, node); return id; },
            addEdge: () => {}
        },
        resolveCharacterName: name => String(name || '').trim(),
        _scopeData: data => data,
        opLog: { log: () => {} },
        getLatestStoryDate: () => '',
        checkTimeMonotonic: () => {},
        clock: { date: '', setTime: () => {}, syncFromNarrative: () => {}, readWorldAxisClock: () => {}, timeTagStats: { total: 0, paired: 0, unparseable: 0, calibrated: 0 } },
        timeline: { add: () => {} },
        summary: { createSummary: async () => null },
        status: { characters: {}, getNpcTiesRecords: () => [] },
        suspense: { openItems: () => [] },
        pulse: { beat: () => null },
        _absorbFactVersions: () => 0,
        _absorbEventSegments: () => 0,
        recordSeedFact: () => null,
        recordCommitmentFact: () => null,
        recordSecretFact: () => ({ ok: false, changed: false }),
        _stampFloorLedger: () => {},
        getCurrentChatId: () => 'replay-test',
        storage: { save: async () => false },
        recordSaveSource: () => {},
        recordSaveFailed: () => {}
    };
}

test('real applyExtractedPayload writes POV references and knowledge trace fields consumed by replay', async () => {
    const previousWindow = globalThis.window;
    globalThis.window = {
        LonShaKnowledgeTrace: KnowledgeTrace,
        LonShaFactLifecycleMatrix: FactLifecycle
    };
    const engine = makeExecutionEngine();
    const executionErrors = [];
    Execution.bindDeps({
        errLog: (error, tag) => executionErrors.push({ error, tag }),
        _branchGuardLib: () => null
    });
    try {
        await Execution.applyExtractedPayload(engine, {
            characters: ['Alice'],
            pov_memories: [{ owner: 'Alice', content: 'Alice found a sealed letter.', experienceRef: 'experience-90' }],
            knowledge_changes: [{
                character: 'Alice', fact: 'The letter was forged.', action: 'misbelieve',
                experienceRef: 'experience-90', evidenceKey: 'letter-evidence', validFromFloor: 90,
                relayRequired: false
            }]
        }, { index: 90, mes: 'Alice found a sealed letter.' }, { chatId: 'replay-test' });
        assert.equal(engine.pov.export().length, 1);
        assert.equal(engine.pov.export()[0].experienceRef, 'experience-90');
        assert.equal(engine.worldProg.knowledgeTraces.traces.length, 1, JSON.stringify(executionErrors.map(item => ({ tag: item.tag, error: String(item.error) }))));
        assert.equal(engine.worldProg.knowledgeTraces.traces[0].traceId, 'kt_1');
        assert.equal(engine.worldProg.knowledgeTraces.traces[0].experienceRef, 'experience-90');
        assert.equal(engine.worldProg.knowledgeTraces.traces[0].validFromFloor, 90);
        const result = Replay.buildReplay({
            povs: engine.pov.export(),
            traces: engine.worldProg.knowledgeTraces
        }, { viewer: 'Alice', at: 90 });
        assert.equal(result.state, 'ok');
        assert.deepEqual(result.entries[0].beliefAtTime, ['The letter was forged.']);
        assert.match(result.text, /Alice found a sealed letter/);
    } finally {
        if (previousWindow === undefined) delete globalThis.window;
        else globalThis.window = previousWindow;
        Execution.bindDeps({ errLog: console.error, _branchGuardLib: null });
    }
});
