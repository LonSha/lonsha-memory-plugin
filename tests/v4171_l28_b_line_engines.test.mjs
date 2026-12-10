// tests/v4171_l28_b_line_engines.test.mjs - L28 B 线：八个本仓独有度量内核 + 十页超级玩家面
// 钉的是四件真东西：
//   1) 八个子内核的正控制与**负控制**（亏损项必须报亏损，不许把「没数据」算成「健康」）；
//   2) 四态 ok / empty / absent / error 互不同形，且 absent 不冒充 empty；
//   3) 十页 S1~S10 在 ok / empty / absent 三种宿主状态下都给出**合法模型**（judgeModel 零问题）；
//   4) 三处写动作（S1 标已回响 / S7 调预算 / S8 标已复习）必须真落盘，且坏输入必须回 persisted:false。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO, loadIife, readManifest } from './_iife_load.mjs';

const read = (f) => fs.readFileSync(path.join(REPO, f), 'utf8');

/** 同一窗口装载：模块之间靠 window 全局互相看见，与宿主一致。 */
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

const CORE = [
    ['player-page-kit.js', 'LonShaPlayerPageKit'],
    ['player-faces-store.js', 'LonShaPlayerFacesStore'],
    ['echo-engines.js', 'LonShaEchoEngines']
];
const WITH_A = CORE.concat([
    ['injection-cache-ledger.js', 'LonShaInjectionCacheLedger'],
    ['recall-kernel-v3.js', 'LonShaRecallKernel'],
    ['recall-gold-bench.js', 'LonShaRecallGoldBench']
]);
const FULL = WITH_A.concat([
    ['player-pages-super.js', 'LonShaPlayerPagesSuper'],
    ['player-page-registry.js', 'LonShaPlayerPageRegistry']
]);

const E = () => loadIife('echo-engines.js', 'LonShaEchoEngines');

/* ---------------- B 内核自检 ---------------- */

test('B-K. echo-engines 自检必须全绿（八个子内核一次过）', () => {
    const r = E().echoEnginesSelfCheck();
    assert.equal(r.ok, true, '自检失败项：' + JSON.stringify(r.bad));
    assert.deepEqual(r.bad, []);
});

test('B-W. echo-engines 必须同时挂 window 与 globalThis（宿主按经典脚本加载）', () => {
    const win = makeWin([['echo-engines.js', 'LonShaEchoEngines']]);
    assert.equal(typeof win.LonShaEchoEngines.echoDebt, 'function');
    const src = read('echo-engines.js');
    assert.match(src, /window\.LonShaEchoEngines = api/);
    assert.match(src, /globalThis\.LonShaEchoEngines = api/);
    assert.match(src, /module\.exports = api/);
});

test('B1. echoDebt：说过没再提起的才计债，已回响的归零', () => {
    const e = E();
    const r = e.echoDebt([
        { id: 'a', subject: 'a', text: '说过', weight: 3 },
        { id: 'b', subject: 'b', text: '提过', echoes: 2 },
        { id: 'c', subject: 'c', text: '标记过', weight: 5, echoedAt: 10 }
    ]);
    assert.equal(r.face, 'ok');
    assert.equal(r.total, 3, '只有 a 欠 3：b 有 echoes、c 有 echoedAt 都不该计债');
    assert.deepEqual(r.rows.map((x) => x.id), ['a']);
    assert.equal(r.stats.clean, 2);
});

test('B1b. echoDebt 负控制：全部已回响时 face=clean 且 total=0（不是 ok）', () => {
    const r = E().echoDebt([{ id: 'a', text: 'x', echoes: 1 }]);
    assert.equal(r.face, 'clean');
    assert.equal(r.total, 0);
    assert.equal(r.worst, null);
});

test('B2. perspectiveDrift：facts 逐键比对为主，文本差只作退路', () => {
    const e = E();
    const r = e.perspectiveDrift({
        id: 'E1',
        views: [
            { by: 'jia', facts: { who: 'A', where: 'home' }, text: 'same words' },
            { by: 'yi', facts: { who: 'B', where: 'home' }, text: 'same words' }
        ]
    });
    assert.equal(r.face, 'ok');
    assert.equal(r.drift, 0.5, '两个键里差一个 = 0.5');
    assert.equal(r.worstPair.factDrift, 0.5);
    assert.deepEqual(r.worstPair.mismatched, ['who']);
});

test('B2b. perspectiveDrift 负控制：单视角必须 empty 且 drift=null（不能算「一致」）', () => {
    const r = E().perspectiveDrift({ id: 'E2', views: [{ by: 'jia', facts: { who: 'A' } }] });
    assert.equal(r.face, 'empty');
    assert.equal(r.drift, null);
    assert.equal(r.stats.pairs, 0);
    assert.equal(E().perspectiveDrift(null).face, 'absent');
});

test('B3. silenceGap：缺口与「在场却没说」分开计', () => {
    const e = E();
    const r = e.silenceGap([{ at: 1 }, { at: 2 }, { at: 9 }, { at: 10, present: [] }]);
    assert.equal(r.face, 'ok');
    assert.equal(r.stats.gapCount, 1, '2 到 9 之间只有一段缺口');
    assert.equal(r.stats.missingTotal, 6);
    assert.equal(r.stats.silentRounds, 1, 'present:[] 记一次静默');
    assert.equal(r.longest.missing, 6);
});

test('B3b. silenceGap 负控制：连续楼层判 clean，不是 ok', () => {
    const r = E().silenceGap([{ at: 1 }, { at: 2 }, { at: 3 }]);
    assert.equal(r.face, 'clean');
    assert.equal(r.stats.gapCount, 0);
    assert.equal(r.longest, null);
});

test('B4. hookDensity：未解钩子 / 明字符数 * 1000', () => {
    const e = E();
    const r = e.hookDensity([{ id: 'h1', text: 'abcd' }, { id: 'h2', text: 'efgh' }, { id: 'h3', text: 'ij', resolved: true }]);
    assert.equal(r.face, 'ok');
    assert.equal(r.stats.chars, 10, '字数口径含已解决条目');
    assert.equal(r.stats.open, 2);
    assert.equal(r.per1000, 200);
    assert.equal(r.overBudget, true, '200/千字远超默认预警线 8');
});

test('B4b. hookDensity 负控制：全空文本时 per1000=null 而不是 0', () => {
    const r = E().hookDensity([{ id: 'h1', text: '' }]);
    assert.equal(r.face, 'empty');
    assert.equal(r.per1000, null);
});

test('B5. anchorStability：改动次数 > 0 即不稳，按改动降序', () => {
    const e = E();
    const r = e.anchorStability({
        king: [{ value: 'a' }, { value: 'b' }, { value: 'c' }],
        city: [{ value: 'x' }, { value: 'x' }]
    });
    assert.equal(r.face, 'ok');
    assert.equal(r.stats.unstableCount, 1);
    assert.equal(r.unstable[0].key, 'king');
    assert.equal(r.unstable[0].changes, 2);
    assert.equal(r.rows.filter((x) => x.key === 'city')[0].stable, true);
});

test('B5b. anchorStability 负控制：全稳定判 clean；给 null 判 absent', () => {
    assert.equal(E().anchorStability({ a: [{ value: 'v' }, { value: 'v' }] }).face, 'clean');
    assert.equal(E().anchorStability(null).face, 'absent');
    assert.equal(E().anchorStability({}).face, 'empty');
});

test('B6. temporalCoherence：因果倒置与超窗分别计', () => {
    const e = E();
    const r = e.temporalCoherence([
        { id: 't1', at: 100, causeAt: 200 },
        { id: 't2', at: 100, span: 400 },
        { id: 't3', at: 100, causeAt: 50, span: 10 }
    ]);
    assert.equal(r.face, 'ok');
    assert.equal(r.stats.inversionCount, 1);
    assert.equal(r.inversions[0].id, 't1');
    assert.equal(r.inversions[0].late, 100);
    assert.equal(r.stats.windowCount, 1, 't2 的 span 400 超过默认 365');
    assert.equal(r.windows[0].over, 35);
});

test('B6b. temporalCoherence 负控制：无问题的时序判 clean，无 at 的事件判 absent', () => {
    assert.equal(E().temporalCoherence([{ id: 't', at: 1, causeAt: 0, span: 1 }]).face, 'clean');
    assert.equal(E().temporalCoherence([{ id: 't', at: 'not-a-number' }]).face, 'absent');
});

test('B7. attentionBudget：按优先级装预算，被砍必须写明原因', () => {
    const e = E();
    const r = e.attentionBudget([
        { id: 'c1', priority: 9, tokens: 800 },
        { id: 'c2', priority: 5, tokens: 900 },
        { id: 'c3', priority: 1, tokens: 100 }
    ], { budget: 1000 });
    assert.equal(r.face, 'ok');
    assert.deepEqual(r.kept.map((x) => x.id), ['c1', 'c3']);
    assert.deepEqual(r.dropped.map((x) => x.id), ['c2']);
    assert.equal(r.dropped[0].why, 'budget-exhausted');
    assert.equal(r.used, 900);
});

test('B7b. attentionBudget 负控制：单条超预算与预算用尽必须不同因', () => {
    const r = E().attentionBudget([{ id: 'big', priority: 9, tokens: 5000 }], { budget: 1000 });
    assert.equal(r.dropped[0].why, 'single-over-budget');
    assert.equal(r.stats.keptCount, 0);
});

test('B8. narrativeHalfLife：半衰期 = 基准 / 权重，剩余 <= 0 记该复习', () => {
    const e = E();
    const r = e.narrativeHalfLife([
        { id: 'n1', weight: 1, ageDays: 40 },
        { id: 'n2', weight: 4, ageDays: 5 }
    ], { baseDays: 30 });
    assert.equal(r.face, 'ok');
    const n1 = r.rows.filter((x) => x.id === 'n1')[0];
    const n2 = r.rows.filter((x) => x.id === 'n2')[0];
    assert.equal(n1.halfLifeDays, 30);
    assert.equal(n1.due, true, '30 天半衰期已过 40 天，该复习');
    assert.equal(n2.halfLifeDays, 7.5);
    assert.equal(n2.due, false);
    assert.deepEqual(r.dueNow.map((x) => x.id), ['n1']);
});

test('B8b. narrativeHalfLife 负控制：权重 0 不许算出无穷半衰期', () => {
    const r = E().narrativeHalfLife([{ id: 'n1', weight: 0, ageDays: 1 }]);
    const row = r.rows[0];
    assert.ok(isFinite(row.halfLifeDays), '权重 0 时半衰期仍必须是有限数：' + row.halfLifeDays);
    assert.equal(row.halfLifeDays, 300000);
});

test('B0. 四态不同形：absent 与 empty 不许同句，且 null 输入一律 absent', () => {
    const e = E();
    assert.equal(e.echoDebt(null).face, 'absent');
    assert.equal(e.echoDebt([]).face, 'empty');
    assert.equal(e.silenceGap(undefined).face, 'absent');
    assert.equal(e.silenceGap([]).face, 'empty');
    assert.equal(e.hookDensity(null).face, 'absent');
    assert.equal(e.hookDensity([]).face, 'empty');
});

/* ---------------- S 页玩家面 ---------------- */

const IDS = ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8', 'S9', 'S10'];

function samplePlugin() {
    return {
        engine: {
            records: [
                { id: 'n1', subject: 'n1', text: 'return promise', weight: 3, ageDays: 40 },
                { id: 'n2', subject: 'n2', text: 'echoed', echoes: 2 }
            ],
            perspectiveEvents: [{ id: 'E1', views: [{ by: 'jia', facts: { who: 'A' } }, { by: 'yi', facts: { who: 'B' } }] }],
            rounds: [{ at: 1 }, { at: 5 }],
            factHistory: { king: [{ value: 'jia' }, { value: 'yi' }] },
            timelineEvents: [{ id: 'T1', at: 10, causeAt: 20 }],
            injectCandidates: [{ id: 'c1', priority: 9, tokens: 800 }, { id: 'c2', priority: 5, tokens: 900 }],
            goldCases: [{ id: 'G1', query: 'promise', docs: [{ id: 'n1', text: 'return promise' }, { id: 'n2', text: 'other words' }], expect: ['n1'], forbid: [] }],
            injectionLedger: { rounds: [{ face: 'first', stableCount: 3, stableRatio: 1 }, { face: 'hit', stableCount: 3, stableRatio: 0.8 }] }
        }
    };
}

function writablePlugin() {
    const p = samplePlugin();
    p._persisted = 0;
    p.storage = { save() { p._persisted += 1; return true; } };
    p.getCurrentChatId = () => 'chat-1';
    p.collectExport = () => ({ ok: 1 });
    return p;
}

test('S-P0. 十页必须被注册表看见，且 id 与来源对齐', () => {
    const win = makeWin(FULL);
    const r = win.LonShaPlayerPageRegistry;
    const sup = r.list().filter((p) => p.source === 'super');
    assert.equal(sup.length, 10, 'super 来源必须恰好十页：实际 ' + sup.length);
    assert.deepEqual(sup.map((p) => p.id).sort(), IDS.slice().sort());
    assert.deepEqual(Object.keys(win.LonShaPlayerPagesSuper.PAGES).sort(), IDS.slice().sort());
});

test('S-P1. ok 态：十页全绿，且每页都过一次 judgeModel 零问题', () => {
    const win = makeWin(FULL);
    const r = win.LonShaPlayerPageRegistry;
    const kit = win.LonShaPlayerPageKit;
    const plugin = samplePlugin();
    const bad = [];
    IDS.forEach((id) => {
        const m = r.model(id, { plugin });
        if (m.face !== 'ok') { bad.push(id + ' 面=' + m.face + ' 文案=' + String(m.text || '').slice(0, 40)); return; }
        const problems = kit.judgeModel(m);
        if (problems.length) bad.push(id + ' 模型不合法：' + problems.join('；'));
    });
    assert.deepEqual(bad, []);
});

test('S-P2. empty 态：插件在但无数据时，十页必须是 empty 而不是 ok', () => {
    const win = makeWin(FULL);
    const r = win.LonShaPlayerPageRegistry;
    const plugin = { engine: {} };
    IDS.forEach((id) => {
        const m = r.model(id, { plugin });
        assert.equal(m.face, 'empty', id + ' 无数据时应判 empty，实际 ' + m.face);
        assert.ok(String(m.emptyText || m.text || '').length > 0, id + ' 的 empty 必须带一句人话');
    });
});

test('S-P3. absent 态：内核缺席时点名缺哪个文件，且不许冒充 empty', () => {
    const win = makeWin([
        ['player-page-kit.js', 'LonShaPlayerPageKit'],
        ['player-pages-super.js', 'LonShaPlayerPagesSuper']
    ]);
    const P = win.LonShaPlayerPagesSuper;
    const env = { kit: win.LonShaPlayerPageKit, plugin: samplePlugin() };
    const m = P.PAGES.S1.read(env);
    assert.equal(m.face, 'absent');
    assert.match(String(m.text), /echo-engines\.js/);
    assert.notEqual(m.face, 'empty');
});

test('S-P4. absent 态：宿主没给 plugin 时也判 absent（不是 empty）', () => {
    const win = makeWin(FULL);
    const r = win.LonShaPlayerPageRegistry;
    const m = r.model('S1');
    assert.equal(m.face, 'absent');
    assert.match(String(m.text), /宿主没有给插件实例/);
});

test('S-P5. 四态文案互不相同：ok / empty / absent 三句不许同形', () => {
    const win = makeWin(FULL);
    const r = win.LonShaPlayerPageRegistry;
    const okM = r.model('S1', { plugin: samplePlugin() });
    const emptyM = r.model('S1', { plugin: { engine: {} } });
    const absentM = r.model('S1');
    const texts = [okM.face, emptyM.face, absentM.face].join('|');
    assert.equal(texts, 'ok|empty|absent');
    const said = [String(okM.emptyText || ''), String(emptyM.text || ''), String(absentM.text || '')];
    assert.equal(new Set(said).size, 3, '三态文案必须互不相同：' + JSON.stringify(said));
});

test('S-P6. error 态：取值抛错必须转成 error 面并带原文', () => {
    const win = makeWin(FULL);
    const r = win.LonShaPlayerPageRegistry;
    const plugin = samplePlugin();
    Object.defineProperty(plugin.engine, 'records', { get() { throw new Error('坏数据'); } });
    const m = r.model('S1', { plugin });
    assert.equal(m.face, 'error');
    assert.match(String(m.text), /坏数据/);
});

test('S-A1. S1 写动作 ack 必须真落盘（persisted=true 且状态可回读）', async () => {
    const win = makeWin(FULL);
    const r = win.LonShaPlayerPageRegistry;
    const p = writablePlugin();
    const w = await r.runAction('S1', 'ack', p, 'n1');
    assert.equal(w.persisted, true);
    assert.equal(p._persisted, 1, '必须真的调了一次存档口');
    const st = win.LonShaPlayerFacesStore.read(p, 'S1');
    assert.deepEqual(st.acked, ['n1']);
});

test('S-A2. S7 写动作 budget 必须真落盘，且页面用新预算算账', async () => {
    const win = makeWin(FULL);
    const r = win.LonShaPlayerPageRegistry;
    const p = writablePlugin();
    const w = await r.runAction('S7', 'budget', p, '600');
    assert.equal(w.persisted, true);
    assert.equal(win.LonShaPlayerFacesStore.read(p, 'S7').budget, 600);
    const m = r.model('S7', { plugin: p });
    assert.equal(m.kpis.filter((k) => k.label === '预算')[0].value, 600);
});

test('S-A3. S8 写动作 review 必须真落盘', async () => {
    const win = makeWin(FULL);
    const r = win.LonShaPlayerPageRegistry;
    const p = writablePlugin();
    const w = await r.runAction('S8', 'review', p, 'n1');
    assert.equal(w.persisted, true);
    assert.deepEqual(win.LonShaPlayerFacesStore.read(p, 'S8').reviewed, ['n1']);
});

test('S-A4. 写动作负控制：未知动作 / 坏值 / 空 id 一律 persisted=false', async () => {
    const win = makeWin(FULL);
    const r = win.LonShaPlayerPageRegistry;
    const p = writablePlugin();
    assert.equal((await r.runAction('S1', 'nope', p, 'n1')).reason, 'unknown-action');
    assert.equal((await r.runAction('S7', 'budget', p, '-5')).reason, 'bad-budget');
    assert.equal((await r.runAction('S8', 'review', p, '')).reason, 'empty-id');
    assert.equal(p._persisted, 0, '坏输入一次都不许落盘');
});

test('S-A5. 写动作负控制：存档口缺席时必须如实回 persisted=false', async () => {
    const win = makeWin(FULL);
    const r = win.LonShaPlayerPageRegistry;
    const p = samplePlugin();
    const w = await r.runAction('S1', 'ack', p, 'n1');
    /* 存档口不在：整体 ok 必须是 false（不能对玩家说「成了」），但内存状态确实写进去了。
     * 两件事分开断言 —— 「写进内存」与「落进存档」本来就不是一回事。 */
    assert.equal(w.ok, false, '存档口不在时整体不许报成功');
    assert.equal(w.persisted, false, '不许冒充已落盘');
    assert.equal(w.reason, 'storage-absent');
    assert.deepEqual(win.LonShaPlayerFacesStore.read(p, 'S1').acked, ['n1'], '内存状态应当已写入');
});

test('REG. manifest 必须登记 echo-engines.js 与 player-pages-super.js', () => {
    const m = readManifest();
    assert.ok(m.extra_js.indexOf('echo-engines.js') >= 0, 'echo-engines.js 未进装载面');
    assert.ok(m.extra_js.indexOf('player-pages-super.js') >= 0, 'player-pages-super.js 未进装载面');
});

test('REG2. 两文件不许出现 emoji / 箭头 / 几何符号码点（棘轮门）', () => {
    const bad = [];
    ['echo-engines.js', 'player-pages-super.js'].forEach((f) => {
        read(f).split('\n').forEach((line, i) => {
            for (const ch of line) {
                const cp = ch.codePointAt(0);
                const hit = (cp >= 0x2190 && cp <= 0x21FF) || (cp >= 0x2460 && cp <= 0x24FF)
                    || (cp >= 0x25A0 && cp <= 0x27BF) || (cp >= 0x1F000 && cp <= 0x1FAFF)
                    || (cp >= 0x2B00 && cp <= 0x2BFF);
                if (hit) bad.push(f + ':' + (i + 1) + ' U+' + cp.toString(16).toUpperCase());
            }
        });
    });
    assert.deepEqual(bad.slice(0, 10), []);
});
