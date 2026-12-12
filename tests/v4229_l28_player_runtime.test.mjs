// tests/v4229_l28_player_runtime.test.mjs - v3.490.0 玩家页真实模块与存档往返
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
function anyStub() {
    const s = new Proxy(function () {}, {
        get: (t, p) => {
            if (p === Symbol.toPrimitive) return () => '';
            if (p === 'then') return undefined;
            if (p === Symbol.iterator) return function* () {};
            if (p === 'length') return 0;
            if (p === 'toString') return () => '';
            return s;
        },
        apply: () => s,
    });
    return s;
}


function setup() {
    const w = {};
    for (const name of ['player-page-kit', 'player-faces-store', 'player-page-registry', 'player-pages-quality', 'player-pages-super', 'player-pages-x2', 'x-engines', 'echo-engines', 'i18n-runtime', 'player-ui-a11y', 'memory-portability', 'memory-core', 'recall-kernel-v3', 'recall-gold-bench', 'engine-quality-hosting', 'engine-persistence-ops', 'engine-injection-pipeline']) {
        const mod = { exports: {} };
        new Function('window', 'globalThis', 'module', read(name + '.js'))(w, w, mod);
        const globalName = name === 'recall-kernel-v3' ? 'LonShaRecallKernel' : 'LonSha' + name.split('-').map(p => p[0].toUpperCase() + p.slice(1)).join('');
        if (!w[globalName]) w[globalName] = mod.exports;
    }
    const P = w.LonShaEnginePersistenceOps, H = w.LonShaEngineQualityHosting;
    const archive = {};
    const eng = {
        graph: new w.LonShaMemoryCore.MemoryGraph(), chat: 'test', getCurrentChatId() { return this.chat; },
        _scopeData: x => ({ ...x, universe: 'current', projectId: 'test' }),
        _archiveExtensions: {}, _migrateImportRecovery: null, _playerFacesState: null, _recallGoldCases: null, _perfBaseline: null,
        _bumpEpoch() {}, storage: { _confirmed: null, save(id, data) { archive[id] = JSON.parse(JSON.stringify({ graph: data.graph, extensions: data.extensions, version: '3.490.0' })); return true; } },
        collectExport() { return P.collectExport.call(host); }
    };
    const host = new Proxy(eng, { get: (t, k) => k in t ? t[k] : anyStub() });
    for (const op of ['recallGoldRegister', 'recallGoldRun', 'recallGoldAttribute', 'recallGoldExplain', 'recallGoldCompare']) eng[op] = (...args) => H[op](eng, ...args);
    const plugin = { engine: eng };
    const reg = w.LonShaPlayerPageRegistry;
    const model = id => reg.model(id, { plugin, language: reg.playerLanguage(plugin) });
    const act = (id, op, v) => reg.runAction(id, op, plugin, v);
    return { w, plugin, eng, model, act, archive, load: (data, dryRun = false) => P.restoreFromPayload(host, data, { dryRun, source: 'v4229' }) };
}

test('T3 语言持久化在引擎，缺键审计含实际请求，恢复新聊天不串档', async () => {
    const { w, plugin, eng, model, act, archive, load } = setup();
    const reg = w.LonShaPlayerPageRegistry;
    const lang = reg.playerLanguage(plugin);
    assert.match(lang.runtime.t('runtime.unknown'), /missing/);
    assert.ok(lang.runtime.missing().both.includes('runtime.unknown'));
    assert.equal((await act('T3', 'language', 'en')).persisted, true);
    assert.equal(plugin._playerFacesState, undefined);
    assert.equal(archive.test.extensions.lonshaPlayerFacesState.pages.T3.lang, 'en');
    load({ version: '3.490.0', extensions: {} }, true);
    assert.equal(model('T3').kpis[0].value, 'en');
    load({ version: '3.490.0', extensions: {} });
    assert.equal(eng._playerFacesState, null);
    load(archive.test);
    assert.equal(model('T3').kpis[0].value, 'en');
});

test('T4 世界书预览零写入，冲突保留原件，显式另存选中副本，图谱重载后可按名字查询', async () => {
    const { eng, model, act, archive, load } = setup();
    eng.graph.addNode({ id: '0', name: 'original', text: 'old' });
    const rows = [{ uid: 0, content: 'new', key: ['newname'] }, { uid: 1, content: 'added', key: ['Alice'] }];
    const preview = await act('T4', 'worldbook', JSON.stringify({ entries: rows }));
    assert.equal(preview.preview, true);
    assert.equal(eng.graph.nodes.size, 1);
    assert.equal(archive.test, undefined);
    assert.ok(model('T4').actions.some(x => x.act === 'copies'));
    assert.equal((await act('T4', 'copies', '["unknown"]')).ok, false);
    const applied = await act('T4', 'copies', '["0"]');
    assert.equal(applied.persisted, true, JSON.stringify(applied));
    assert.equal(eng.graph.nodes.get('0').text, 'old');
    assert.equal(eng.graph.nodes.get('0-copy').text, 'new');
    assert.equal(eng.graph.nodes.get('1').projectId, 'test');
    eng.graph = new (eng.graph.constructor)();
    load(archive.test);
    assert.ok(eng.graph.nameIndex.get('Alice').includes('1'));
    const pack = JSON.parse((await act('T4', 'export')).output);
    assert.equal(pack.manifest.count, 3);
    assert.equal((await act('T4', 'pack', JSON.stringify(pack))).preview, true);
    pack.payload.items[0].text = 'tamper';
    assert.equal((await act('T4', 'pack', JSON.stringify(pack))).reason, 'checksum-mismatch');
    assert.equal((await act('T4', 'confirm', preview.token)).ok, false);
});

test('T4 会话或语料改变拒绝写入，落盘失败撤销本次节点与索引', async () => {
    const { eng, act } = setup();
    const json = JSON.stringify([{ text: 'one', name: 'Alice' }]);
    const start = () => act('T4', 'pack', json);
    const apply = p => act('T4', 'confirm', p.token);
    const first = await start();
    eng.chat = 'other';
    assert.equal((await apply(first)).reason, 'preview-stale');
    const second = await start();
    eng.graph.addNode({ id: 'old', name: 'Bob', text: 'two' });
    assert.equal((await apply(second)).reason, 'preview-stale');
    eng.storage.save = () => false;
    assert.equal((await apply(await start())).persisted, false);
    assert.equal(eng.graph.nodes.size, 1);
    assert.equal(eng.graph.nameIndex.has('Alice'), false);
    assert.ok(eng.graph.nameIndex.has('Bob'));
});

test('S9 登记与重载、选案、逐路解释、A/B 参数和拒绝换语料', async () => {
    const { act, model, archive, eng, load } = setup();
    assert.equal(model('S9').actions[0].act, 'register');
    const cases = ['g1', 'g2'].map(id => ({ id, query: 'apple', docs: [{ id: 'd', text: 'apple' }], expect: ['missing'] }));
    assert.equal((await act('S9', 'register', JSON.stringify(cases))).persisted, true);
    assert.equal((await act('S9', 'select', 'g2')).persisted, true);
    const compare = (a, b) => act('S9', 'compare', JSON.stringify({ a, b }));
    assert.equal((await compare({ docs: [] }, {})).ok, false);
    const saved = await compare({ k: 1 }, { k: 2 });
    assert.equal(saved.persisted, true, JSON.stringify(saved));
    eng._recallGoldCases = [];
    load(archive.test);
    const m = model('S9');
    assert.equal(m.face, 'ok', JSON.stringify(m));
    assert.match(m.sections[1].title, /g2/);
    assert.equal(m.sections[1].rows[0].kind, 'missed-by-all');
    assert.ok(m.sections[2].rows.length > 0);
    assert.equal(m.sections[3].rows.length, 6);
});

test('S1/S8 使用真实 Map，落盘再读的回响和复习实际参与计算', async () => {
    const { eng, model, act, archive, load } = setup();
    eng.graph.addNode({ id: 'n', name: 'Alice', text: 'promise', ageDays: 90, weight: 1 });
    assert.equal(model('S1').kpis[0].value, 1);
    assert.equal(model('S8').kpis[1].value, 1);
    await act('S1', 'ack', 'n');
    await act('S8', 'review', 'n');
    eng._playerFacesState = null;
    load(archive.test);
    assert.equal(model('S1').kpis[0].value, 0);
    assert.equal(model('S8').kpis[1].value, 0);
});

test('S2/S3/S5 读共享经历、剧情楼层和同事实多版状态，不展示角色私密原文', () => {
    const { eng, model } = setup();
    eng.pov = { povs: [{ owner: 'a', content: 'secret1', experienceRef: 'story' }, { owner: 'b', content: 'secret2', experienceRefs: ['story'] }] };
    eng.timeline = { entries: [{ floor: 1 }, { floor: 6 }] };
    eng.deltaBook = { deltas: [{ summary: 'same', status: 'uncertain' }, { summary: 'same', status: 'established' }] };
    assert.equal(model('S2').kpis[1].value, 1);
    assert.ok(!JSON.stringify(model('S2')).includes('secret'));
    assert.equal(model('S3').kpis[1].value, 4);
    assert.equal(model('S5').kpis[1].value, 1);
    eng.deltaBook.deltas.pop();
    assert.equal(model('S5').face, 'empty');
});

test('正式注入而非草稿供应 X5 X7 S7，切聊天失效，预算模拟读回', async () => {
    const { w, eng, model, act } = setup();
    const I = w.LonShaEngineInjectionPipeline;
    const blocks = I._injectionBlocksOf(eng, ['first', 'second'], 'first');
    eng._lastInjectionDraft = blocks;
    assert.notEqual(model('S7').face, 'ok');
    I._injectionRecord(eng, { html: 'first', tokens: 19, blocks, round: 3 });
    for (const id of ['X5', 'X7', 'S7']) assert.equal(model(id).face, 'ok', JSON.stringify(model(id)));
    assert.equal(model('X7').kpis[2].value, '19');
    assert.equal((await act('S7', 'budget', '12')).persisted, true);
    assert.equal(model('S7').kpis[0].value, 12);
    eng.chat = 'next';
    for (const id of ['X5', 'X7', 'S7']) assert.notEqual(model(id).face, 'ok');
});
