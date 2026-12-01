import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import graph from '../unified-recall.js';
import books from '../memory-books.js';
import pipeline from '../engine-injection-pipeline.js';
import helpers from '../index-helpers.js';
import cognitive from '../cognitive-horizon-bucket-filter.js';
import core from '../memory-core.js';
import annual from '../engine-story-annual.js';
import ledgers from '../memory-ledgers.js';
import ur from '../unified-recall.js';
import { createRequire } from 'node:module';
const require_ = createRequire(import.meta.url);
const NG = require_('../narrative-generators.js');
const CSE = require_('../cse-engine.js');

const read = name => fs.readFileSync(new URL('../' + name, import.meta.url), 'utf8');
function section(file, begin, end) {
    const src = read(file), i = src.indexOf(begin), j = src.indexOf(end, i);
    assert.ok(i >= 0 && j > i, file + ': ' + begin);
    return src.slice(i, j);
}
const cast = ['Alice', 'Bob'];
const baseline = { text: '北门正在修桥' };
const foldConfig = {summaryFoldEnabled: true, summaryFoldThreshold: 5, summaryFoldBatchSize: 5};
const secret = '暗号是冬青';
test('折卷双账本：存档往返后，改源权限会撤回角色简报和年鉴读数中的副本', async () => {
    const sys = new core.SummarySystem(), db = new ledgers.DeltaBook(), cb = new ledgers.ConflictBook();
    Object.assign(sys, { deltaBook: db, conflicts: cb });
    sys.summaries = Array.from({length: 5}, (_, floor) => ({floor, text: floor ? baseline.text : secret}));
    assert.ok(await sys.maybeFold(foldConfig, {callAPI: async () => JSON.stringify({text: weekText,
        deltas: [{summary: secret, status: 'established'}], conflicts: [{claim: secret, canon: '旧暗号'}]})}));
    db.add(baseline.text, 'established', 7);
    const fresh = new core.SummarySystem(), deltas = new ledgers.DeltaBook(), conflicts = new ledgers.ConflictBook();
    for (const [target, src] of [[fresh,sys],[deltas,db],[conflicts,cb]]) target.import(JSON.parse(JSON.stringify(src.export())));
    const engine = {summary: fresh, deltaBook: deltas, conflicts, config: {config: {}}, captureCast: () => cast,
        buildNpcTierRecords: () => [], _qaKnownActors: () => cast, _injectionBlocksOf: () => []};
    for (const revoked of [false, true]) {
        if (revoked) fresh.summaries[0].knownBy = ['Bob'];
        const brief = pipeline.buildInjection(engine, [baseline], 'Alice');
        assert.equal(brief.includes('[未决矛盾'), !revoked);
        assert.equal(brief.includes('[已确证] ' + secret), !revoked);
        assert.ok(brief.includes('[已确证] ' + baseline.text));
        const rows = annual._o6RealOwners(engine).deltas;
        assert.equal(rows.some(r => r.summary === secret), !revoked);
        assert.ok(rows.some(r => r.summary === baseline.text));
    }
    assert.ok(visible(fresh.getActiveSummaries(), 'Bob', secret));
    assert.ok(JSON.stringify(conflicts.export()).includes(secret) && JSON.stringify(deltas.export()).includes(secret));
});
test('直接登记不能冲掉条目的读者声明；没有来源的旧条目只存档', () => {
    const db = new ledgers.DeltaBook(), cb = new ledgers.ConflictBook();
    db.addFromList([{summary: secret, knownBy: ['Bob']},{summary: baseline.text}], 3);
    cb.addFromExtracted([{subject: '口令', versionA: secret, versionB: '旧暗号', knownBy: ['Bob']},
        {subject: '北门', versionA: baseline.text, versionB: '北门尚未开工'}], 3, '');
    for (const book of [db,cb]) {
        assert.ok(!book.toPrompt().includes(secret)); assert.ok(book.toPrompt().includes(baseline.text));
        const saved = JSON.parse(JSON.stringify(book.export()));
        for (const r of Object.values(saved)[0]) delete r.ledgerOrigin;
        book.import(saved); assert.equal(book.toPrompt(), ''); assert.ok(JSON.stringify(book.export()).includes(secret));
    }
});
test('账本读者字段与认知过滤器同表；年鉴区分无账与无可共享行', () => {
    const fields = section('memory-ledgers.js', 'const AUDIENCE_FIELDS = ', ';');
    assert.deepEqual(JSON.parse(fields.slice(fields.indexOf('[')).replace(/'/g, '"')), Object.keys(cognitive.audienceOf(Object.fromEntries(
        ['owner','character','subject','scope','knownBy','clearanceLevel','circleId','circle','whisperWith','isRumor','unverified','via','lived','audienceConflict'].map(k => [k, 1])))));
    const db = new ledgers.DeltaBook();
    db.add(secret, 'established', 2, 'direct', {knownBy: ['Bob']});
    db.add(baseline.text, 'established', 2, 'direct', {scope: 'world'});
    const owners = book => annual._o6RealOwners({deltaBook: book, summary: new core.SummarySystem(), _qaKnownActors: () => cast});
    assert.deepEqual(owners(db).deltas.map(d => d.summary), [baseline.text]);
    assert.ok(owners(db).owners.includes('deltas'));
    const empty = new ledgers.DeltaBook(); empty.add(secret, 'established', 2, 'direct', {knownBy: ['Bob']});
    assert.deepEqual(owners(empty).deltas, []); assert.ok(owners(empty).owners.includes('deltas'));
    assert.equal(owners(undefined).deltas, null); assert.ok(owners(undefined).missing.includes('deltas'));
    assert.equal(db.export().deltas.length, 2);
});
test('手机回填的正史增量不带折卷行和带读者限制的直写行', () => {
    const src = read('index.js'), i = src.indexOf('const _backfillPayload'), line = src.slice(i, src.indexOf('\n', i));
    assert.ok(line.includes('deltaBook: {deltas: this.deltaBook?.getChangesSince?.(-1, 50) || []}'));
    const db = new ledgers.DeltaBook();
    db.add(secret, 'established', 2, 'vol_a'); db.add(secret + '直写', 'established', 2, 'direct', {knownBy: ['Bob']});
    db.add(baseline.text, 'established', 2);
    assert.deepEqual(db.getChangesSince(-1, 50).map(d => d.summary), [baseline.text]);
});
test('提取请求的 HISTORY 和新种子的前情只使用当前公共摘要', async () => {
    const summary = new core.SummarySystem();
    summary.summaries = [{floor: 0, text: secret}, {floor: 1, text: baseline.text}];
    const ctx = {window: {}, VERSION: 'test', PLUGIN_NAME: 'test', _moduleLib: () => null, errLog: e => {throw e;}};
    const seed = vm.runInNewContext('({' + section('index.js', '        generateCarryoverSeed(options', '        importCarryoverSeed(seed') + '}).generateCarryoverSeed', ctx);
    const extract = vm.runInNewContext('({' + section('index.js', '        async extractMemoryWithLLM(message)', '        // [v1.5] 抄 HCDiary cdCaptureCast') + '}).extractMemoryWithLLM', ctx);
    let prompt;
    const engine = {summary, config: {config: {extractionEnabled: true, lockedFactsEnabled: false, extractionPrompt: '{{HISTORY}}'}},
        getKnownCharacters: () => cast, extractMemorySimple: () => null, llm: {callAPI: async s => {prompt = s; return 'no JSON';}}};
    for (const restricted of [false, true]) {
        if (restricted) summary.summaries[0].knownBy = ['Bob'];
        await extract.call(engine, {mes: '测试本轮'});
        for (const out of [prompt, seed.call(engine).summaryRecap]) {
            assert.equal(out.includes(secret), !restricted);
            assert.ok(out.includes(baseline.text));
        }
    }
});
test('同场关系对：简报与变化游标只给实名知情者，旧单方条目不猜人', () => {
    const pairMem = new ledgers.PairMemory(), summary = new core.SummarySystem();
    const engine = {pairMem, summary, config: {config: {}}, captureCast: () => cast, buildNpcTierRecords: () => [], _injectionBlocksOf: () => []};
    pairMem.addEntry(...cast, 1, '', {event: baseline.text, knownBy: 'both'});
    pairMem.addEntry(...cast, 2, '', {event: secret, knownBy: ['Bob']});
    pairMem.addEntry(...cast, 3, '', {event: '旧单方暗语', knownBy: 'one'});
    for (const speaker of ['Alice', 'Bob', 'Eve', '']) {
        const brief = pipeline.buildInjection(engine, [{text: '普通召回'}], speaker);
        const changes = JSON.stringify(pairMem.getChangesSince(-1, [speaker]));
        for (const out of [brief, changes]) {
            assert.equal(out.includes(secret), speaker === 'Bob');
            assert.equal(out.includes(baseline.text), cast.includes(speaker));
            assert.ok(!out.includes('旧单方暗语'));
        }
    }
    const key = summary.summaryAudienceKey(pairMem.pairs);
    pairMem.pairs[0].entries[1].knownBy = [];
    assert.notEqual(summary.summaryAudienceKey(pairMem.pairs), key);
});
test('旧账和有歧义的卷编号不能给折卷账行作证', () => {
    const sys = new core.SummarySystem(), db = new ledgers.DeltaBook(), cb = new ledgers.ConflictBook();
    sys.summaries = [{foldLeafId: 'x', text: baseline.text}];
    const v = {id: 'vol_x', text: baseline.text, foldLeaves: ['x']};
    sys.volumes = [v, {...v, knownBy: ['Bob']}];
    db.import({deltas: [{summary: secret, status: 'established', evidenceFloor: 1}]});
    cb.import({conflicts: [{subject: '旧条目', versionA: secret, versionB: '版本乙'}]});
    db.add(secret + '新版', 'established', 1, v.id);
    const volumes = new Set(sys.getIntactVolumes().map(x => x.id));
    assert.equal(db.toPrompt({volumes}), ''); assert.equal(cb.toPrompt({volumes}), '');
    assert.deepEqual(db.getChangesSince(-1, 50, volumes), []);
    assert.equal(db.export().deltas.length, 2);
});
test('两种折卷账行跨存档按当前源撤权，保留直写和原始事实', async () => {
    const system = () => Object.assign(new core.SummarySystem(), {deltaBook: new ledgers.DeltaBook(), conflicts: new ledgers.ConflictBook()});
    const sys = system();
    sys.summaries = Array.from({length: 5}, (_, floor) => ({floor, text: floor ? baseline.text : secret}));
    const delta = '增量称' + secret, conflict = '旧版本称' + secret;
    assert.ok(await sys.maybeFold(foldConfig, {callAPI: async () => JSON.stringify({text: weekText,
        deltas: [{summary: delta, evidenceFloor: 4}], conflicts: [{claim: '新说法', canon: conflict}]})}));
    sys.deltaBook.add('公开增量修桥', 'established', 4);
    sys.conflicts.add('修桥进度', '公开版本甲', '公开版本乙');
    const live = system();
    for (const [a, b] of [[live, sys], [live.deltaBook, sys.deltaBook], [live.conflicts, sys.conflicts]]) a.import(JSON.parse(JSON.stringify(b.export())));
    const brief = () => pipeline.buildInjection({summary: live, deltaBook: live.deltaBook, conflicts: live.conflicts,
        config: {config: {}}, captureCast: () => cast, buildNpcTierRecords: () => [], _injectionBlocksOf: () => []}, [baseline], 'Alice');
    assert.ok(brief().includes(delta) && brief().includes(conflict));
    live.summaries[0].knownBy = ['Bob'];
    const after = brief();
    assert.ok(!after.includes(delta) && !after.includes(conflict));
    assert.ok(after.includes('公开增量修桥') && after.includes('公开版本甲'));
    assert.ok(visible(live.getActiveSummaries(), 'Bob', secret));
    assert.ok(live.deltaBook.export().deltas.some(d => d.summary === delta));
    assert.ok(live.conflicts.export().conflicts.some(c => c.versionA === conflict));
});
const weekText = '周记记下了众人经过北门的情况以及出城时的约定：' + secret;
const epochText = '史官整理了早期城镇的记录，记述了北门修缮期间众人通行时的约定：' + secret;
function historyOutput(sys, friendly) {
    const method = section('index.js', '        buildVolumeInjection() {', '        // [v3.0] SD:');
    const engine = {summary: sys, config: {config: {cacheFriendlyInjection: friendly}}, captureCast: () => cast,
        _sceneState: {inSceneCharacters: cast}, buildNpcTierRecords: () => [], _injectionBlocksOf: () => []};
    const brief = pipeline.buildInjection(engine, [baseline], 'Alice');
    assert.ok(brief.includes(baseline.text));
    const top = vm.runInNewContext('({' + method + '}).buildVolumeInjection').call(engine);
    return {brief, top};
}
for (const epoch of [false, true]) test('仅收紧源读者：' + (epoch ? '史记' : '周记') + '不再进入共享提示词', async () => {
    const sys = new core.SummarySystem();
    sys.summaries = Array.from({length: 5}, (_, floor) => ({floor, text: floor ? baseline.text : secret}));
    assert.ok(await sys.maybeFold(foldConfig, {callAPI: async () => JSON.stringify({text: weekText})}));
    if (epoch) assert.ok(await sys.maybeFoldHistorical({historicalFoldThreshold: 1}, {callAPI: async () => epochText}));
    const text = epoch ? epochText : weekText;
    const read = () => [historyOutput(sys, true).brief.includes(text), historyOutput(sys, false).top.includes(text),
        sys.searchVolumes().some(v => v.text.includes(secret))];
    assert.deepEqual(read(), [true, true, true]);
    sys.summaries[0].knownBy = ['Bob'];
    assert.deepEqual(read(), [false, false, false]);
    assert.ok(visible(sys.getActiveSummaries(), 'Bob', secret));
    assert.equal(visible(sys.getActiveSummaries(), 'Alice', secret), false);
});
test('增量基线的源权限跨存档仍有效；缺失来源的旧正文仅保留在存档', async () => {
    const sys = new core.SummarySystem();
    const llm = {callAPI: async () => JSON.stringify({text: weekText})};
    sys.summaries = Array.from({length: 5}, (_, floor) => ({floor, text: floor ? baseline.text : secret}));
    const first = await sys.maybeFold(foldConfig, llm);
    sys.summaries.push(...Array.from({length: 5}, (_, i) => ({floor: i+5, text: baseline.text})));
    const second = await sys.maybeFold(foldConfig, {callAPI: async s => {
        assert.ok(s.includes(first.text)); return JSON.stringify({text: weekText + ' 后续通行如常。'});
    }});
    const fresh = new core.SummarySystem();
    fresh.import(JSON.parse(JSON.stringify(sys.export())));
    assert.ok(fresh.searchVolumes().some(v => v.id === second.id));
    fresh.summaries[0].knownBy = ['Bob'];
    assert.deepEqual(fresh.searchVolumes(), []);
    fresh.volumes.push({id: 'legacy', publicFoldVersion: 1, text: secret});
    fresh.historical.push({id: 'old-h', text: secret});
    assert.ok(fresh.export().historical.some(h => h.id === 'old-h'));
    assert.ok(!historyOutput(fresh, false).top.includes(secret));
    assert.ok(!historyOutput(fresh, true).brief.includes(secret));
});
test('新卷只折叠公共源；私密源保持活跃，旧卷不作为基线', async () => {
    const sys = new core.SummarySystem(), fact = '暗号是冬青';
    sys.volumes.push({id: 'old', text: '旧卷密文'});
    const secret = {floor: 0, text: fact, knownBy: ['Bob']};
    sys.summaries = [secret, ...Array.from({length: 5}, (_, i) => ({floor: i+1, text: '北门修桥第' + i + '天'}))];
    let prompt;
    const vol = await sys.maybeFold({summaryFoldEnabled: true, summaryFoldThreshold: 5, summaryFoldBatchSize: 5},
        {callAPI: async s => { prompt = s; return JSON.stringify({text: '北门工人已经连续多日加固桥梁，行人依照指引从西侧通行。'}); }});
    assert.ok(vol);
    assert.ok(prompt.includes('北门修桥第4天'));
    assert.ok(!prompt.includes(fact) && !prompt.includes('旧卷密文'));
    assert.deepEqual(sys.getActiveSummaries(), [secret]);
    assert.ok(visible(sys.getActiveSummaries(), 'Bob', fact));
    assert.equal(visible(sys.getActiveSummaries(), 'Alice', fact), false);
});
test('同键融合不因通道次序丢失限制；冲突声明不能相互授权', () => {
    const method = section('index.js', '        hybridMerge(results) {', '            return top;') + 'return top; }';
    const merge = vm.runInNewContext('({' + method + '}).hybridMerge', {
        numOr: (x, d) => x ?? d, _cognitiveHorizonLib: () => cognitive
    }).bind({config: {config: {vectorTopK: 10}}});
    const plain = {id: 's', text: '密印封在地砖里'}, bob = {...plain, knownBy: ['Bob']};
    for (const [left, right] of [[plain, bob], [bob, plain], [bob, {...plain, owner: 'Alice'}]]) {
        const rows = merge({vector: [left], summary: [right]});
        assert.equal(rows[0].hits, 2);
        assert.equal(visible(rows, 'Alice', plain.text), false);
        assert.equal(visible(rows, 'Bob', plain.text), !right.owner);
    }
});
function visible(rows, speaker, fact) {
    const engine = { config: {config: {vectorTopK: 12, cacheFriendlyInjection: false}},
        captureCast: () => cast, _sceneState: {inSceneCharacters: cast},
        buildNpcTierRecords: () => [], _injectionBlocksOf: () => [] };
    const text = pipeline.buildInjection(engine, [...rows, baseline], speaker);
    assert.ok(text.includes(baseline.text), '公共基线');
    return text.includes(fact);
}
test('图谱证据句继承节点及 data 的读者范围', () => {
    const loop = section('index.js', 'for (const gc of graphCands)', '                        } catch');
    const fact = '密印藏在南墙第三块砖后';
    for (const nested of [true, false]) {
        const node = {id: 'e', type: 'event', name: '南墙', data: {content: fact}};
        (nested ? node.data : node).knownBy = ['Bob'];
        const candidateItems = [], _funnel = {};
        vm.runInNewContext(loop, {graphCands: [graph.nodeToCandidate(node, cognitive)], candidateItems, _funnel,
            _lut: '南墙', _lrt: '', unifiedRecall: graph, window: {}});
        assert.equal(_funnel.graphEvidence, 1);
        assert.ok(visible(candidateItems, 'Bob', fact));
        assert.equal(visible(candidateItems, 'Alice', fact), false);
    }
});
function corpus(engine) {
    const body = section('engine-execution-pipeline.js', 'const _docs = this.summary.getActiveSummaries()', 'this.bm25._corpusFp = _fp;') + 'this.bm25._corpusFp = _fp; }';
    vm.runInNewContext(body, {...engine, hash32: helpers.hash32});
}
function search(engine, query) {
    const body = section('engine-recall.js', 'const bmTopK =', '                } catch');
    const results = {};
    vm.runInNewContext(body, {engine, query, results});
    return results.bm25;
}
const higherConfig = {pyramidAutoExtend: true, historicalFoldThreshold: 1};
const bookOnly = {...higherConfig, pyramidTiers: ['日记', '周记', '史记', '书']};
const record = (calls, result) => ({callAPI: async prompt => { calls.push(prompt); return result; }});

test('公共史记可进入书；私密、旧档和有歧义的来源不发给模型', async () => {
    const sys = new core.SummarySystem(), calls = [];
    sys.addGrandChronicle(secret, {knownBy: ['Bob']});
    const ambiguous = sys.addGrandChronicle(secret);
    sys.historical.push({...ambiguous, knownBy: ['Bob']}, {id: 'legacy', text: secret});
    const safe = sys.addGrandChronicle(baseline.text);
    sys.genericTiers.push({tier: 3, name: '书', items: [{text: '旧书密文'}]});
    assert.equal(await sys.foldHigherTiers(higherConfig, record(calls, epochText.replace(secret, baseline.text))), true);
    assert.equal(calls.length, 2);
    assert.ok(calls.every(s => s.includes(baseline.text) && !s.includes(secret) && !s.includes('旧书密文')));
    assert.deepEqual(sys.genericTiers[0].items[1].tierParents, [safe.id]);
    assert.equal(await sys.foldHigherTiers(higherConfig, record(calls, epochText)), false);
    assert.equal(calls.length, 2, '已消费的公共源不会重折');
    assert.ok(sys.export().genericTiers[0].items.some(r => r.text === '旧书密文'));
});

test('存档往返后仅撤原摘要的知情权：旧书不再作为传奇输入，另一本公共书照常', async () => {
    const sys = new core.SummarySystem();
    sys.summaries = Array.from({length: 5}, (_, floor) => ({floor, text: floor ? baseline.text : secret}));
    assert.ok(await sys.maybeFold(foldConfig, record([], JSON.stringify({text: weekText}))));
    assert.ok(await sys.maybeFoldHistorical({historicalFoldThreshold: 1}, record([], epochText)));
    assert.ok(await sys.foldHigherTiers(bookOnly, record([], epochText)));
    sys.addGrandChronicle(baseline.text);
    assert.ok(await sys.foldHigherTiers(bookOnly, record([], epochText.replace(secret, baseline.text))));
    for (const revoked of [false, true]) {
        const fresh = new core.SummarySystem(), calls = [];
        fresh.import(JSON.parse(JSON.stringify(sys.export())));
        if (revoked) fresh.summaries[0].knownBy = ['Bob'];
        assert.ok(await fresh.foldHigherTiers(higherConfig, record(calls, epochText)));
        assert.equal(calls.length, 1);
        assert.equal(calls[0].includes(secret), !revoked);
        if (revoked) {
            assert.ok(calls[0].includes(baseline.text));
            assert.ok(visible(fresh.getActiveSummaries(), 'Bob', secret));
            assert.equal(visible(fresh.getActiveSummaries(), 'Alice', secret), false);
        }
    }
});

for (const tier of [3, 4]) test('模型等待期间撤销史记公开权限，不写入第' + tier + '层', async () => {
    const sys = new core.SummarySystem();
    const row = sys.addGrandChronicle(secret);
    if (tier === 4) assert.ok(await sys.foldHigherTiers(bookOnly, record([], epochText)));
    let calls = 0, finish;
    const pending = sys.foldHigherTiers(higherConfig, {callAPI: prompt => {
        calls++; assert.ok(prompt.includes(secret)); return new Promise(resolve => { finish = resolve; });
    }});
    assert.equal(calls, 1);
    row.knownBy = ['Bob']; finish(epochText);
    assert.equal(await pending, false);
    assert.ok(!sys.genericTiers.some(g => g.tier === tier));
});

test('两次同时折同一本书，先返回的结果只落盘一次', async () => {
    const sys = new core.SummarySystem(), finish = [];
    sys.addGrandChronicle(baseline.text);
    const llm = {callAPI: () => new Promise(resolve => finish.push(resolve))};
    const first = sys.foldHigherTiers(bookOnly, llm), second = sys.foldHigherTiers(bookOnly, llm);
    assert.equal(finish.length, 2);
    finish[1](epochText); assert.equal(await second, true);
    finish[0](weekText); assert.equal(await first, false);
    assert.deepEqual(sys.genericTiers[0].items.map(r => r.text), [epochText]);
});

const summaryEngine = row => ({bm25: new books.BM25(), summary: {getActiveSummaries: () => [row]},
    config: {config: {}}, computeRecallQuota: () => 1});
for (const rewrite of [false, true]) test('BM25 ' + (rewrite ? '重写补召回' : '主查询') + '保留读者', () => {
    const row = {floor: 4, text: '密印藏在南墙', knownBy: ['Bob']}, engine = summaryEngine(row);
    corpus(engine);
    const hits = search(engine, rewrite ? {text: '雪山', queries: ['密印']} : {text: '密印'});
    assert.ok(visible(hits, 'Bob', row.text));
    assert.equal(visible(hits, 'Alice', row.text), false);
});
test('同楼同正文，只收紧读者也使旧 BM25 文档失效', () => {
    const row = {floor: 4, text: '密印藏在南墙', knownBy: [...cast]}, engine = summaryEngine(row);
    corpus(engine);
    const first = engine.bm25.docs;
    assert.ok(visible(search(engine, {text: '密印'}), 'Alice', row.text));
    corpus(engine);
    assert.equal(engine.bm25.docs, first, '同语料不重建');
    row.knownBy.shift();
    corpus(engine);
    assert.notEqual(engine.bm25.docs, first, '权限改变须重建');
    const hits = search(engine, {text: '密印'});
    assert.ok(visible(hits, 'Bob', row.text));
    assert.equal(visible(hits, 'Alice', row.text), false);
});

const briefEngine = extra => Object.assign({summary: new core.SummarySystem(), config: {config: {}}, captureCast: () => cast,
    buildNpcTierRecords: () => [], _qaKnownActors: () => cast, _injectionBlocksOf: () => [], _sceneState: {inSceneCharacters: cast}}, extra);
test('提取器的 objective 是公共剧情，pov 只归 owner；空 owner 不算声明', () => {
    for (const [data, alice, bob] of [[{scope: 'objective', owner: ''}, true, true], [{scope: 'pov', owner: 'Bob'}, false, true], [{}, true, true]]) {
        const node = {id: 'n', type: 'event', name: '事件', data: {type: '事件', description: secret, ...data}};
        const c = ur.nodeToCandidate(node, {commonAudience: cognitive.commonAudience});
        const item = {...c.audience, graphEvidence: true, id: c.id, text: secret, source: 'graph:event'};
        assert.equal(pipeline.buildInjection(briefEngine(), [item], 'Alice').includes(secret), alice, JSON.stringify(data));
        assert.equal(pipeline.buildInjection(briefEngine(), [item], 'Bob').includes(secret), bob, JSON.stringify(data));
    }
    assert.deepEqual(cognitive.audienceOf({scope: 'pov'}), {scope: 'pov'}, '没有 owner 的 pov 不改写，仍按声明禁运');
});
test('角色日记带写作者：未说出口的心思只给本人', () => {
    const d = new NG.DiarySystem();
    d.diaries = {Bob: [{floor: 3, text: '今天很累', secret}]};
    for (const rows of [d.search(['Bob']).map(e => ({...e, source: 'diary'})), d.getChangesSince(-1, cast).map(e => ({...e, source: 'diary:change'}))]) {
        assert.equal(pipeline.buildInjection(briefEngine(), [baseline, ...rows], 'Alice').includes(secret), false);
        const bob = pipeline.buildInjection(briefEngine(), [baseline, ...rows], 'Bob');
        assert.ok(bob.includes(secret) && bob.includes(baseline.text));
    }
    assert.equal(d.diaries.Bob[0].owner, undefined, '读取视图不改原日记');
});
test('人物状态私密层只给该角色；剧情卡牌不铸 pov 事件', () => {
    const C = CSE.CSEngine || CSE, cse = new C();
    cse.set({character: 'Bob', field: '心事', value: secret, visibility: 'private', layer: 'situational'});
    cse.set({character: 'Bob', field: '情绪', value: '疲惫', visibility: 'observable', layer: 'situational'});
    const cards = new ledgers.CardCollection();
    assert.equal(cards.forgeFromEvents([{type: '密谈', description: secret, importance: 9, scope: 'pov', owner: 'Bob'},
        {type: '修桥', description: baseline.text, importance: 9, scope: 'objective', owner: ''}], 3, '', 8), 1);
    const alice = pipeline.buildInjection(briefEngine({cse, cards}), [baseline], 'Alice');
    assert.ok(!alice.includes(secret) && alice.includes('疲惫') && alice.includes('【修桥】'));
    assert.ok(pipeline.buildInjection(briefEngine({cse, cards}), [baseline], 'Bob').includes(secret));
});
test('手机回填只带公共提取行和双方共知的关系对', () => {
    const raw = {summary: baseline.text, characters: cast,
        events: [{description: secret, scope: 'pov', owner: 'Bob'}, {description: baseline.text, scope: 'objective', owner: ''}, '旧格式事件'],
        pov_memories: [{owner: 'Bob', content: secret}], secrets: [{secret, keeper: ['Bob']}], knowledge_changes: [{action: 'reveal', character: 'Bob', fact: secret}],
        cse_states: [{character: 'Bob', field: '心事', value: secret, visibility: 'private'}, {character: 'Bob', field: '情绪', value: '疲惫', visibility: 'observable'}]};
    const out = cognitive.shareableExtract(raw);
    assert.ok(!JSON.stringify(out).includes(secret));
    assert.equal(out.events.length, 2); assert.equal(out.cse_states.length, 1); assert.equal(out.summary, baseline.text);
    assert.ok(JSON.stringify(raw).includes(secret), '不改原提取结果');
    const src = read('index.js'), i = src.indexOf('const _backfillPayload'), line = src.slice(i, src.indexOf('\n', i));
    assert.ok(line.includes('_cognitiveHorizonLib()?.shareableExtract?.(extracted) ?? {}'));
    assert.ok(line.includes("(p.entries || []).filter(e => e?.knownBy === 'both')"));
});
test('大纲导演的规划请求只用公共摘要', async () => {
    const sys = new core.SummarySystem();
    sys.summaries = [{floor: 1, text: secret, knownBy: ['Bob']}, {floor: 2, text: baseline.text}];
    const od = new NG.OutlineDirector(); let prompt = '';
    od.stages = []; Object.defineProperty(od, 'exhausted', {get: () => true});
    await od.planNext({outlineAutoPlan: true}, {callAPI: async p => { prompt = p; return ''; }}, {summary: sys}, 9);
    assert.ok(prompt.includes(baseline.text) && !prompt.includes(secret));
});
