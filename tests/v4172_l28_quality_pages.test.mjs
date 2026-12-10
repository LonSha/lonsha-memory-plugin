// tests/v4172_l28_quality_pages.test.mjs - L28 T 册：A 线五个内核的玩家面
// 钉住的是「三件成对」的第三件：内核有了、页面有了、还得**真消费**（seam 台账 orphan 归零）。
//   1) 六页在 ok 态下 judgeModel 零问题，在 empty 态下必须是 empty 而不是 ok；
//   2) 内核缺席时判 absent 并点名文件，绝不冒充 empty；
//   3) 宿主缺席判 absent；T6 在没给视口宽度时必须判 absent（不猜桌面/窄屏）；
//   4) 写动作（T5 记基线）真落盘，坏读数不许落盘；
//   5) 台账：五个内核在 seam 台账里不再是 orphan。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO, readManifest } from './_iife_load.mjs';

const read = (f) => fs.readFileSync(path.join(REPO, f), 'utf8');

function makeWin(files) {
    const win = {};
    for (const [file, globalName] of files) {
        const src = read(file);
        const mod = { exports: {} };
        const loader = new Function('globalThis', 'module', 'window',
            src + '\nreturn (typeof module !== \'undefined\' && module.exports) ? module.exports : window.' + globalName + ';');
        loader(win, mod, win);
        if (!win[globalName] && mod.exports && typeof mod.exports === 'object') win[globalName] = mod.exports;
        assert.ok(win[globalName], file + ' 必须挂上全局 ' + globalName);
    }
    return win;
}

const KERNELS = [
    ['graph-view-model.js', 'LonShaGraphViewModel'],
    ['i18n-runtime.js', 'LonShaI18nRuntime'],
    ['memory-portability.js', 'LonShaMemoryPortability'],
    ['perf-regression-gate.js', 'LonShaPerfRegressionGate'],
    ['player-ui-a11y.js', 'LonShaPlayerUiA11y']
];
const BASE = [
    ['player-page-kit.js', 'LonShaPlayerPageKit'],
    ['player-faces-store.js', 'LonShaPlayerFacesStore']
];
const FULL = BASE.concat(KERNELS, [
    ['player-pages-quality.js', 'LonShaPlayerPagesQuality'],
    ['player-page-registry.js', 'LonShaPlayerPageRegistry']
]);

const IDS = ['T1', 'T2', 'T3', 'T4', 'T5', 'T6'];

function okPlugin() {
    return {
        engine: {
            graph: {
                nodes: [{ id: 'a', label: 'A', heat: 1 }, { id: 'b', label: 'B', heat: 5 }, { id: 'c', heat: 9 }],
                edges: [{ source: 'a', target: 'b' }, { source: 'a', target: 'zz' }]
            },
            i18nPacks: { zh: { hello: 'ni hao' }, en: { hello: 'hello', extra: 'only-en' } },
            i18nLang: 'zh',
            records: [{ id: 'a', text: 'same' }, { id: 'b', text: 'old', time: '1' }],
            importPack: { items: [{ id: 'a', text: 'same' }, { id: 'b', text: 'old', time: '2' }, { id: 'n', text: 'new' }] },
            perfReadings: { recall: 12, graph: 30 },
            perfBaseline: { readings: { recall: 8, graph: 30 } },
            viewportWidth: 400,
            uiSpec: { nodes: [{ kind: 'tab', id: 't1', role: 'tab', attrs: ['aria-selected', 'aria-controls', 'tabindex'] }] }
        }
    };
}

function writablePlugin() {
    const p = okPlugin();
    p._saved = 0;
    p.storage = { save() { p._saved += 1; return true; } };
    p.getCurrentChatId = () => 'chat-1';
    p.collectExport = () => ({ ok: 1 });
    return p;
}

test('T-K. 五个内核自检必须全绿（否则页面读的是不可信的读数）', () => {
    const win = makeWin(KERNELS);
    const checks = [
        ['graphViewModelSelfCheck', 'LonShaGraphViewModel'],
        ['i18nRuntimeSelfCheck', 'LonShaI18nRuntime'],
        ['portabilitySelfCheck', 'LonShaMemoryPortability'],
        ['perfGateSelfCheck', 'LonShaPerfRegressionGate'],
        ['uiA11ySelfCheck', 'LonShaPlayerUiA11y']
    ];
    const bad = [];
    checks.forEach(([fn, g]) => {
        const m = win[g];
        assert.equal(typeof m[fn], 'function', g + ' 必须导出 ' + fn);
        const r = m[fn]();
        if (!r || r.ok !== true) bad.push(g + '.' + fn + ' -> ' + JSON.stringify(r && r.bad));
    });
    assert.deepEqual(bad, []);
});

test('T-W. 五个内核都同时挂 window 与 globalThis', () => {
    KERNELS.forEach(([file, g]) => {
        const src = read(file);
        assert.match(src, new RegExp('window\\.' + g + ' = api'), file + ' 缺 window 挂载');
        assert.match(src, new RegExp('globalThis\\.' + g + ' = api'), file + ' 缺 globalThis 挂载');
    });
});

test('T-P0. 六页被注册表看见，且 id 与来源对齐', () => {
    const win = makeWin(FULL);
    const r = win.LonShaPlayerPageRegistry;
    const q = r.list().filter((p) => p.source === 'quality');
    assert.equal(q.length, 6, 'quality 来源必须恰好六页：实际 ' + q.length);
    assert.deepEqual(q.map((p) => p.id).sort(), IDS.slice().sort());
    assert.deepEqual(Object.keys(win.LonShaPlayerPagesQuality.PAGES).sort(), IDS.slice().sort());
});

test('T-P1. ok 态：六页全绿且 judgeModel 零问题', () => {
    const win = makeWin(FULL);
    const r = win.LonShaPlayerPageRegistry;
    const kit = win.LonShaPlayerPageKit;
    const plugin = okPlugin();
    const bad = [];
    IDS.forEach((id) => {
        const m = r.model(id, { plugin });
        if (m.face !== 'ok') { bad.push(id + ' 面=' + m.face + ' 文案=' + String(m.text || '').slice(0, 50)); return; }
        const problems = kit.judgeModel(m);
        if (problems.length) bad.push(id + ' 模型不合法：' + problems.join('；'));
    });
    assert.deepEqual(bad, []);
});

test('T-P2. 内核缺席判 absent 并点名文件（不许冒充 empty）', () => {
    const win = makeWin(BASE.concat([
        ['player-pages-quality.js', 'LonShaPlayerPagesQuality'],
        ['player-page-registry.js', 'LonShaPlayerPageRegistry']
    ]));
    const r = win.LonShaPlayerPageRegistry;
    const plugin = okPlugin();
    const want = { T1: 'graph-view-model.js', T2: 'graph-view-model.js', T3: 'i18n-runtime.js', T4: 'memory-portability.js', T5: 'perf-regression-gate.js', T6: 'player-ui-a11y.js' };
    IDS.forEach((id) => {
        const m = r.model(id, { plugin });
        assert.equal(m.face, 'absent', id + ' 内核缺席应判 absent，实际 ' + m.face);
        assert.ok(String(m.text).indexOf(want[id]) >= 0, id + ' 必须点名缺 ' + want[id] + '，实际：' + String(m.text).slice(0, 60));
    });
});

test('T-P3. 宿主缺席判 absent（不是 empty）', () => {
    const win = makeWin(FULL);
    const r = win.LonShaPlayerPageRegistry;
    IDS.forEach((id) => {
        const m = r.model(id);
        assert.equal(m.face, 'absent', id + ' 无插件实例应判 absent');
        assert.match(String(m.text), /宿主没有给插件实例/);
    });
});

test('T-P4. empty 态：插件在但没数据，T1~T5 判 empty', () => {
    const win = makeWin(FULL);
    const r = win.LonShaPlayerPageRegistry;
    const plugin = { engine: {} };
    ['T1', 'T2', 'T3', 'T4', 'T5'].forEach((id) => {
        const m = r.model(id, { plugin });
        assert.equal(m.face, 'empty', id + ' 无数据应判 empty，实际 ' + m.face);
        assert.ok(String(m.emptyText || m.text || '').length > 0);
    });
});

test('T-P5. T6 负控制：没给视口宽度必须判 absent，不许猜桌面', () => {
    const win = makeWin(FULL);
    const r = win.LonShaPlayerPageRegistry;
    const p = okPlugin();
    delete p.engine.viewportWidth;
    const m = r.model('T6', { plugin: p });
    assert.equal(m.face, 'absent');
    assert.match(String(m.text), /视口宽度/);
});

test('T1a. 图谱结构：悬挂边与孤立点分别计数', () => {
    const win = makeWin(FULL);
    const r = win.LonShaPlayerPageRegistry;
    const m = r.model('T1', { plugin: okPlugin() });
    const kpi = (label) => m.kpis.filter((k) => k.label === label)[0].value;
    assert.equal(kpi('节点'), 3);
    assert.equal(kpi('边'), 1, 'a-b 一条；a-zz 是悬挂边不计入边数');
    assert.equal(kpi('孤立点'), 1, 'c 没有任何关系');
    const rows = m.sections[0].rows;
    assert.equal(rows.length, 1);
    assert.equal(rows[0].why, 'endpoint-not-in-nodes');
});

test('T2a. 图谱热度：分桶计数守恒（各桶之和 = 样本数）', () => {
    const win = makeWin(FULL);
    const r = win.LonShaPlayerPageRegistry;
    const m = r.model('T2', { plugin: okPlugin() });
    const rows = m.sections[0].rows;
    const sum = rows.reduce((a, x) => a + x.count, 0);
    assert.equal(sum, 3, '三份热度样本必须全部分进桶');
    assert.ok(rows.length >= 1);
});

test('T2b. 图谱热度负控制：全部取值相同判「量不出差异」，不是「分布均匀」', () => {
    const win = makeWin(FULL);
    const r = win.LonShaPlayerPageRegistry;
    const p = okPlugin();
    p.engine.graph.nodes = [{ id: 'a', heat: 5 }, { id: 'b', heat: 5 }];
    const m = r.model('T2', { plugin: p });
    assert.equal(m.face, 'ok');
    assert.match(m.notes.join(' '), /量不出差异/);
    assert.equal(m.sections[0].rows.length, 1);
});

test('T3a. 多语言：三类缺键分开列，只在回退有的键不算玩家会看到的占位符', () => {
    const win = makeWin(FULL);
    const r = win.LonShaPlayerPageRegistry;
    const m = r.model('T3', { plugin: okPlugin() });
    const rows = m.sections[0].rows;
    /* 当前语言 zh 缺 extra、回退 en 有：玩家照样能读到（走回退），
     * 所以它归「当前缺（有回退）」—— 与「两边都缺」必须分开列。 */
    const onlyCur = rows.filter((x) => x.kind === '当前缺（有回退）');
    assert.equal(onlyCur.length, 1, 'extra 只在 en 有，zh 缺 -> 归「当前缺」');
    assert.equal(onlyCur[0].key, 'extra');
    assert.equal(rows.filter((x) => x.kind === '两边都缺').length, 0);
});

test('T4a. 导入裁决：四档裁决各归其位，冲突不覆盖原值', () => {
    const win = makeWin(FULL);
    const r = win.LonShaPlayerPageRegistry;
    const m = r.model('T4', { plugin: okPlugin() });
    const rows = m.sections[0].rows;
    const byId = {};
    rows.forEach((x) => { byId[x.id] = x.verdict; });
    assert.equal(byId.a, '重复', '同 id 同内容');
    assert.equal(byId.b, '冲突', '同 id 但 time 不同');
    assert.equal(byId.n, '新增');
    const kpi = (label) => m.kpis.filter((k) => k.label === label)[0].value;
    assert.equal(kpi('冲突'), 1);
    assert.match(m.notes.join(' '), /两边原值都留着/);
});

test('T4b. 导入裁决：导出校验和存在且条数对齐', () => {
    const win = makeWin(FULL);
    const r = win.LonShaPlayerPageRegistry;
    const m = r.model('T4', { plugin: okPlugin() });
    const note = m.notes.join(' ');
    assert.match(note, /导出校验和/);
    assert.match(note, /条数 2/);
});

test('T5a. 性能回归：超基线 1.5 倍判回归，缺基线记 unmeasured', () => {
    const win = makeWin(FULL);
    const r = win.LonShaPlayerPageRegistry;
    const p = okPlugin();
    p.engine.perfReadings = { recall: 20, graph: 30, brand: 5 };
    p.engine.perfBaseline = { readings: { recall: 8, graph: 30 } };
    const m = r.model('T5', { plugin: p });
    const rows = m.sections[0].rows;
    const byName = {};
    rows.forEach((x) => { byName[x.name] = x.verdict; });
    assert.match(byName.recall, /regressed/, '20 / 8 = 2.5 倍，超过 1.5');
    assert.match(byName.graph, /ok/);
    assert.match(byName.brand, /unmeasured/);
    assert.match(m.notes.join(' '), /缺基线项不算通过/);
});

test('T5b. 性能回归负控制：全无基线时不许判通过', () => {
    const win = makeWin(FULL);
    const r = win.LonShaPlayerPageRegistry;
    const p = okPlugin();
    p.engine.perfBaseline = null;
    const m = r.model('T5', { plugin: p });
    assert.match(m.notes.join(' '), /本轮不通过/);
});

test('T5-A1. 写动作 baseline 必须真落盘，且只收有限数', async () => {
    const win = makeWin(FULL);
    const r = win.LonShaPlayerPageRegistry;
    const p = writablePlugin();
    p.engine.perfReadings = { recall: 12, bad: 'x', also: -3 };
    const w = await r.runAction('T5', 'baseline', p, '');
    assert.equal(w.persisted, true);
    assert.equal(p._saved, 1);
    const st = win.LonShaPlayerFacesStore.read(p, 'T5');
    assert.deepEqual(st.readings, { recall: 12 }, '坏读数与负值不许进基线');
});

test('T5-A2. 写动作负控制：没有读数 / 未知动作一律 persisted=false', async () => {
    const win = makeWin(FULL);
    const r = win.LonShaPlayerPageRegistry;
    const p = writablePlugin();
    p.engine.perfReadings = {};
    assert.equal((await r.runAction('T5', 'baseline', p, '')).reason, 'no-readings');
    p.engine.perfReadings = { recall: 1 };
    assert.equal((await r.runAction('T5', 'nope', p, '')).reason, 'unknown-action');
    assert.equal(p._saved, 0);
});

test('T6a. 布局可达：窄屏转卡片但保留全部行，点击区不小于 44px', () => {
    const win = makeWin(FULL);
    const r = win.LonShaPlayerPageRegistry;
    const m = r.model('T6', { plugin: okPlugin() });
    const kpi = (label) => m.kpis.filter((k) => k.label === label)[0].value;
    assert.equal(kpi('档位'), 'narrow');
    assert.equal(kpi('每行 KPI'), 2);
    assert.equal(kpi('最小点击区'), 44);
});

test('T6b. 布局可达：没给 uiSpec 时如实说「未做审计」，不说「审计通过」', () => {
    const win = makeWin(FULL);
    const r = win.LonShaPlayerPageRegistry;
    const p = okPlugin();
    delete p.engine.uiSpec;
    const m = r.model('T6', { plugin: p });
    assert.match(m.sections[0].emptyText, /未做 aria 审计/);
});

test('SEAM. 五个内核在 seam 台账里不再是 orphan（三件成对的第三件）', () => {
    const tsv = read('tests/audit/extra_js_seam_ledger.tsv');
    const lines = tsv.split('\n').filter((l) => l.trim());
    const orphans = lines.filter((l) => /\torphan\t/.test(l)).map((l) => l.split('\t')[0]);
    assert.deepEqual(orphans, [], '仍有 orphan 模块：' + orphans.join(','));
});

test('REG. manifest 必须登记 player-pages-quality.js', () => {
    const m = readManifest();
    assert.ok(m.extra_js.indexOf('player-pages-quality.js') >= 0, 'player-pages-quality.js 未进装载面');
});

test('REG2. 新文件不许出现 emoji / 箭头 / 几何符号码点', () => {
    const bad = [];
    ['player-pages-quality.js'].forEach((f) => {
        read(f).split('\n').forEach((line, i) => {
            for (const ch of line) {
                const cp = ch.codePointAt(0);
                if ((cp >= 0x2190 && cp <= 0x21FF) || (cp >= 0x25A0 && cp <= 0x27BF) || (cp >= 0x1F000 && cp <= 0x1FAFF) || (cp >= 0x2B00 && cp <= 0x2BFF)) {
                    bad.push(f + ':' + (i + 1) + ' U+' + cp.toString(16).toUpperCase());
                }
            }
        });
    });
    assert.deepEqual(bad.slice(0, 10), []);
});
