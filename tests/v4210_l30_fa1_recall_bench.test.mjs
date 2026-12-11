// tests/v4210_l30_fa1_recall_bench.test.mjs - L30-FA1 召回评测台（gold set / scoring / per-route / gate / report / export）
//
// 这一包打的错是「评测存在，但玩家一次也跑不起来」：
//   data/golden-recall-set.json（30 组 / 6 类 / k=5）在盘上、recall-quality-bench 会算分、
//   recall-quality-gate 会与发布基线对表，可这条链只有 Node 侧在走。玩家侧的 Q1「召回质量」
//   读的是这一轮聊天的跑分，与随包金标是两份数据 —— 于是「改一次分词有没有把召回弄坏」
//   这个问题在玩家侧没有答案。
//
// 写页面时先修了尺子上的三处「没量被读成量到」：
//   ① 未知路名被静默算成 ngram（传 'vector' 也能得 0.8333，逐路表能打出一行假读数）；
//   ② 空金标集照算 `sRecall / (items.length || 1)`，打出一份 recallAtK=0 的「零分」；
//   ③ 多金标组只认 expectedIds[0]，同组第二条会被记成误召回。
// 判据分组：A 尺子（含旧行为的负控制）/ B 真仓读数 / C 四态与负控制 / D 接线 / E 载入动作真跑。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './_iife_load.mjs';

const read = (f) => fs.readFileSync(path.join(REPO, f), 'utf8');
const exists = (f) => fs.existsSync(path.join(REPO, f));
const SET = JSON.parse(read('data/golden-recall-set.json'));
const BASE = JSON.parse(read('data/golden-recall-baseline.json'));

const B = (await import('../recall-quality-bench.js')).default;
const G = (await import('../recall-quality-gate.js')).default;
/* 页面用**字面量读**取内核（scan_module_wiring B4 的纪律），所以判据里先把它们挂到 globalThis。 */
globalThis.LonShaRecallQualityBench = B;
globalThis.LonShaRecallQualityGate = G;
const P = (await import('../recall-bench-page.js')).default;
const kit = (await import('../player-page-kit.js')).default;
const registry = (await import('../player-page-registry.js')).default;
/* 真机上每个页面模块都会把自己挂在 global 上；注册表 SOURCES.read() 是**字面量读**，
 *   判据里必须照真机挂一遍，否则 list() 看不到 Q49（那会是判据骗人，不是注册表漏登）。 */
globalThis.LonShaRecallBenchPage = P;

/* 一个最小宿主：有 _r22BaseUrl（页面用它拼相对路径）与 _recallBenchFiles（载入后的缓存）。 */
function hostStub(extra) {
    return Object.assign({ _r22BaseUrl: () => '/scripts/extensions/lonsha/' }, extra || {});
}
const pageEnv = (opts) => Object.assign({ kit: kit, plugin: hostStub() }, opts || {});
const viewWith = (opts) => P.buildView(pageEnv(opts));

/* ---------------- A. 尺子 ---------------- */

test('A1 未知路名不再被顶成 ngram：一路都跑不起来时 face=absent、metrics 全 null', () => {
    const r = B.runSet(SET, { routes: ['vector'] });
    assert.equal(r.face, 'absent');
    assert.equal(r.reason, 'no-runnable-route');
    assert.deepEqual(r.routesRefused, ['vector']);
    assert.deepEqual(r.metrics, { recallAtK: null, mrr: null, falseRecall: null }, '没量不是 0 分');
    assert.equal(r.perItem.length, 0);
});

test('A2 负控制：旧实现会把 lex+bogus 当 lex+ngram（0.8333）；现在扔掉了 bogus，只剩 lex 的 0.1', () => {
    const mixed = B.runSet(SET, { routes: ['lex', 'bogus'] });
    const lexOnly = B.runSet(SET, { routes: ['lex'] });
    assert.deepEqual(mixed.routesRun, ['lex']);
    assert.deepEqual(mixed.routesRefused, ['bogus']);
    assert.equal(mixed.metrics.recallAtK, lexOnly.metrics.recallAtK);
    assert.notEqual(mixed.metrics.recallAtK, 0.8333, '若等于 0.8333 说明 bogus 又被算成了 ngram');
});

test('A3 空金标集不等于零分：face=empty，三项指标 null', () => {
    const r = B.runSet({ version: 'x', k: 5, items: [] }, {});
    assert.equal(r.face, 'empty');
    assert.equal(r.reason, 'no-items');
    assert.equal(r.metrics.recallAtK, null);
    assert.equal(r.metrics.mrr, null);
    assert.equal(r.metrics.falseRecall, null);
    assert.equal(r.count, 0);
});

test('A4 多金标组按任一命中判：命中第二条也得 hit，且不再被记成误召回', () => {
    const set = {
        k: 2,
        items: [{
            id: 'm1', category: '多金标', query: '蓝鲸',
            memories: [{ id: 'b', text: '蓝鲸的事' }, { id: 'z', text: '无关' }],
            expectedIds: ['a', 'b'], why: 'a 与 b 都算对'
        }]
    };
    const r = B.runSet(set, { routes: ['ngram'] });
    assert.equal(r.multiGold, 1);
    assert.equal(r.perItem[0].gold, 2);
    assert.equal(r.perItem[0].hit, true, '命中任一金标即算命中');
    assert.equal(r.perItem[0].rank, 1);
    assert.equal(r.perItem[0].falseRate, 0, '另一条金标不许被记成误召回');
});

test('A5 现有金标集读数不变（尺子修正是语义修正，不是换题）：30 组、六类、0.8333/0.8333/0.0667', () => {
    const r = B.runSet(SET, { k: 5 });
    assert.equal(r.face, 'ok');
    assert.equal(r.count, 30);
    assert.equal(r.multiGold, 0);
    assert.deepEqual(r.metrics, BASE.metrics, '与发布基线逐项一致：修完尺子读数不许动');
    assert.equal(G.judge(G.snapshot(r, { set: 'golden-recall-set.json' }), BASE).ok, true);
});

/* ---------------- B. 真仓读数（注入真文件） ---------------- */

test('B1 金标集栏：版本 / 30 组 / 6 类 / k=5 / 多金标 0', () => {
    const v = viewWith({ goldSet: SET, goldBaseline: BASE });
    assert.equal(v.sections.gold.state, 'ok');
    assert.equal(v.summary.setCount, '30');
    assert.equal(v.summary.multiGold, '0');
    assert.match(v.sections.gold.text, /30 组 \/ 6 类/);
    assert.match(v.sections.gold.text, /k=5/);
    assert.equal(v.sections.gold.rows.length, 6);
});

test('B2 计分栏：Recall@5 0.8333 / MRR 0.8333 / 误召回 0.0667，未命中 5 组且理由取自集子', () => {
    const v = viewWith({ goldSet: SET, goldBaseline: BASE });
    assert.equal(v.sections.score.state, 'ok');
    assert.equal(v.summary.recallAtK, '0.8333');
    assert.equal(v.summary.mrr, '0.8333');
    assert.equal(v.summary.falseRecall, '0.0667');
    assert.equal(v.sections.score.misses.map((x) => x.id).join(','), 'g06,g08,g09,g17,g28');
    const byId = new Map(SET.items.map((it) => [it.id, it.why]));
    v.sections.score.misses.forEach((m) => assert.equal(m.why, byId.get(m.id), '未命中理由必须是集子里自己写的那句'));
});

test('B3 逐路表：lex 去掉不掉一分、ngram 是唯一主力 ⇒ 判决 fusion-equals-single', () => {
    const v = viewWith({ goldSet: SET, goldBaseline: BASE });
    const rows = new Map(v.sections.routes.rows.map((r) => [r.route, r]));
    assert.equal(rows.get('lex').alone, '0.1');
    assert.equal(rows.get('lex').cost, '0', '去掉 lex 一分不掉（它命中过的组 ngram 也都命中）');
    assert.equal(rows.get('lex').verdict, '可去掉（去掉不掉一分）');
    assert.equal(rows.get('ngram').alone, '0.8333');
    assert.equal(rows.get('ngram').cost, '0.7333');
    assert.match(rows.get('ngram').verdict, /^主力/);
    assert.equal(v.sections.routes.verdict, 'fusion-equals-single');
    assert.match(v.sections.routes.text, /「两路」是配置，不是证据/);
});

test('B4 回归闸：与随包发布基线一致 ⇒ ok，三条指标 delta 全 0', () => {
    const v = viewWith({ goldSet: SET, goldBaseline: BASE });
    assert.equal(v.sections.gate.state, 'ok');
    v.sections.gate.rows.forEach((r) => assert.equal(r.delta, '0', r.metric));
    assert.match(v.sections.gate.text, /通过/);
});

test('B5 报告：确定性（两次导出逐字节相同）、八段齐、不含盘上路径', () => {
    const a = viewWith({ goldSet: SET, goldBaseline: BASE }).exportText_;
    const b = viewWith({ goldSet: SET, goldBaseline: BASE }).exportText_;
    assert.equal(a, b, '同一读数两次导出必须逐字节相同（无时间戳）');
    ['[金标]', '[计分]', '[逐路]', '[回归]', '[口径]', '[边界]', '[分工]'].forEach((k) => assert.ok(a.includes(k), k));
    assert.ok(!/\/home\//.test(a), '不许把盘上路径写进报告');
    assert.ok(!/node_modules/.test(a));
});

test('B6 页面模型：Q49 读得出完整页（sections 齐、动作齐、face=ok）', () => {
    const m = P.PAGES.Q49.read.call(P.PAGES.Q49, pageEnv({ goldSet: SET, goldBaseline: BASE }));
    assert.equal(m.face, 'ok');
    assert.deepEqual(kit.judgeModel(m), [], '页面模型必须合法');
    const titles = m.sections.map((s) => s.title);
    ['金标集', '计分', '逐路表', '逐路消融', '回归闸', '报告'].forEach((t) => assert.ok(titles.includes(t), t));
    const acts = m.actions.map((x) => x.act);
    ['load-files', 'save-report', 'save-snapshot'].forEach((a) => assert.ok(acts.includes(a), a));
    assert.equal(m.kpis[0].value, '30');
});

/* ---------------- C. 四态与负控制 ---------------- */

test('C1 未载入 ≠ 没有金标集：face=absent、blocker 具名、文本直说随包有', () => {
    const v = P.buildView(pageEnv());
    assert.equal(v.face, 'absent');
    assert.ok(v.blockers.includes('files-not-loaded'));
    assert.equal(v.sections.gold.state, 'unknown');
    assert.match(v.sections.gold.text, /这不是「没有金标集」/);
    assert.equal(v.summary.recallAtK, '', '未载入不许显示 0');
});

test('C2 未载入时仍是可用页（要留「载入」按钮）：blank 不带 actions,所以这里必须是 page', () => {
    const m = P.PAGES.Q49.read.call(P.PAGES.Q49, pageEnv());
    assert.equal(m.face, 'ok', 'kit.page 的 ok（页面成形）');
    assert.ok(m.actions.some((x) => x.act === 'load-files'), '未载入的唯一处置就是点载入');
    assert.match(m.kpis[0].value, /未载入/);
    assert.match(m.sections[0].text, /不是 ok/);
});

test('C3 文件取不到（404）与「集子为空」不同形：前者 absent 且带 HTTP 码', () => {
    const v = P.buildView(pageEnv({
        plugin: hostStub({ _recallBenchFiles: { face: 'absent', source: 'fetch', set: null, baseline: null, fail: [{ file: P.SET_FILE, why: 'http-404' }, { file: P.BASE_FILE, why: 'http-404' }] } })
    }));
    assert.equal(v.sections.gold.state, 'absent');
    assert.match(v.sections.gold.text, /http-404/);
    assert.ok(!/空/.test(v.sections.gold.why), '取不到不许说成空');
});

test('C4 集子为空：face=empty，read 给 empty blank，且不说「一题都没答对」', () => {
    const emptySet = { version: 'x', k: 5, items: [] };
    const v = P.buildView(pageEnv({ goldSet: emptySet, goldBaseline: BASE }));
    assert.equal(v.face, 'empty');
    assert.equal(v.sections.gold.state, 'empty');
    assert.match(v.sections.gold.text, /不是「一道都不会」/);
    const m = P.PAGES.Q49.read.call(P.PAGES.Q49, pageEnv({ goldSet: emptySet, goldBaseline: BASE }));
    assert.equal(m.face, 'empty');
    assert.ok(typeof m.emptyText === 'string' && m.emptyText.length > 0);
});

test('C5 缺基线：闸判 unknown（不是绿也不是红），告警具名', () => {
    const v = P.buildView(pageEnv({ goldSet: SET, goldBaseline: null }));
    assert.equal(v.sections.gate.state, 'unknown');
    assert.equal(v.sections.gate.why, 'no-baseline');
    assert.ok(v.warnings.some((w) => w.indexOf('gate-unknown') === 0));
    assert.match(v.sections.gate.text, /不算绿/);
});

test('C6 基线比现在好 ⇒ 闸红且逐组具名；此时仍给完整页（红的时候要用导出）', () => {
    const better = JSON.parse(JSON.stringify(BASE));
    better.metrics = { recallAtK: 1, mrr: 1, falseRecall: 0 };
    Object.keys(better.groups).forEach((k) => { better.groups[k] = { hit: true, rank: 1 }; });
    const v = P.buildView(pageEnv({ goldSet: SET, goldBaseline: better }));
    assert.equal(v.sections.gate.state, 'regressed');
    assert.ok(v.sections.gate.regRows.length >= 5, JSON.stringify(v.sections.gate.regRows.map((r) => r.id)));
    assert.ok(v.sections.gate.regRows.some((r) => r.id === 'g06'), '错过的那几组必须点名');
    assert.equal(v.face, 'error');
    const m = P.PAGES.Q49.read.call(P.PAGES.Q49, pageEnv({ goldSet: SET, goldBaseline: better }));
    assert.equal(m.face, 'ok', '闸红不是内核缺席：页面要继续可用（导出动作在）');
    assert.ok(m.actions.some((x) => x.act === 'save-report'));
    assert.match(m.notes[0], /回归闸红了/);
});

test('C7 内核缺席 ⇒ absent blank（不是 0 分）', () => {
    const savedB = globalThis.LonShaRecallQualityBench;
    const savedG = globalThis.LonShaRecallQualityGate;
    delete globalThis.LonShaRecallQualityBench;
    delete globalThis.LonShaRecallQualityGate;
    try {
        const m = P.PAGES.Q49.read.call(P.PAGES.Q49, pageEnv({ goldSet: SET, goldBaseline: BASE }));
        assert.equal(m.face, 'absent');
        assert.match(m.absentText, /不在装载面/);
    } finally {
        globalThis.LonShaRecallQualityBench = savedB;
        globalThis.LonShaRecallQualityGate = savedG;
    }
});

test('C8 store 缺席 ⇒ 落盘如实报 store-absent（不写成已存）', async () => {
    const saved = globalThis.LonShaPlayerFacesStore;
    delete globalThis.LonShaPlayerFacesStore;
    try {
        const r = await P.PAGES.Q49.run(hostStub({ _recallBenchFiles: { face: 'ok', source: 'fetch', set: SET, baseline: BASE, fail: [] } }), 'save-report', null);
        assert.equal(r.ok, false);
        assert.equal(r.persisted, false);
        assert.equal(r.reason, 'store-absent');
    } finally {
        if (saved !== undefined) globalThis.LonShaPlayerFacesStore = saved;
    }
});

/* ---------------- D. 接线 ---------------- */

test('D1 注册表：rbp 登记了页面文件与全局名，list() 里点得到 Q49（read+run 齐）', () => {
    assert.equal(registry.SOURCES.rbp.file, 'recall-bench-page.js');
    assert.equal(registry.SOURCES.rbp.global, 'LonShaRecallBenchPage');
    const ids = registry.list().map((p) => p.id);
    assert.ok(ids.includes('Q49'), 'Q49 必须进登记表（未交付的项才不登记）');
    const page = registry.get('Q49');
    assert.equal(typeof page.read, 'function');
    assert.equal(typeof page.run, 'function');
});

test('D2 manifest.extra_js 里登记了页面文件（不登记=装载面没有它）', () => {
    const mf = JSON.parse(read('manifest.json'));
    assert.ok(mf.extra_js.includes('recall-bench-page.js'));
    assert.ok(mf.extra_js.includes('recall-quality-bench.js'), '尺子也得在装载面');
});

test('D3 页面文件在盘上、UMD 双出口、且不读盘（无 require/readFileSync/fs）', () => {
    assert.ok(exists('recall-bench-page.js'));
    const src = read('recall-bench-page.js');
    assert.ok(src.includes('module.exports = factory()'));
    assert.ok(src.includes('root.LonShaRecallBenchPage = factory()'));
    assert.ok(!/\brequire\(/.test(src), '页面不许 require');
    assert.ok(!/readFileSync|node:fs/.test(src), '页面不许读盘');
});

test('D4 VERSION 断言方向而不是整串（CA16 的教训：写死版本会把下一个包弄红）', () => {
    assert.match(P.VERSION, /^\d+\.\d+\.\d+-l30fa1$/);
    const src = read('recall-bench-page.js');
    assert.match(src, /var VERSION = '\d+\.\d+\.\d+-l30fa1'/);
});

test('D5 页面形态标准：恰好 read + run 两个方法（CA16 的 standard 判据）', () => {
    const keys = Object.keys(P.PAGES.Q49).filter((k) => typeof P.PAGES.Q49[k] === 'function');
    assert.deepEqual(keys.sort(), ['read', 'run']);
});

/* ---------------- E. 载入动作真跑（不打网络） ---------------- */

test('E1 载入动作端到端：fetchText 注入真文件 ⇒ face=ok、落进宿主缓存，再读页面就有数', async () => {
    const texts = {};
    texts[P.SET_FILE] = read('data/golden-recall-set.json');
    texts[P.BASE_FILE] = read('data/golden-recall-baseline.json');
    const plugin = hostStub();
    const r = await P.PAGES.Q49.run(plugin, 'load-files', { fetchText: (url) => texts[String(url).replace(/^.*(data\/)/, '$1')] });
    assert.equal(r.face, 'ok');
    assert.ok(plugin._recallBenchFiles, '宿主缓存必须落格（页面下次读它）');
    const v = P.buildView({ plugin: plugin });
    assert.equal(v.sections.gold.state, 'ok');
    assert.equal(v.summary.recallAtK, '0.8333');
    assert.equal(v.summary.filesSource, 'fetch');
});

test('E2 只取到一份时 face=partial：金标在就出分，基线缺就判 unknown（两件事分开报）', async () => {
    const plugin = hostStub();
    const r = await P.PAGES.Q49.run(plugin, 'load-files', {
        fetchText: (url) => (String(url).includes('golden-recall-set') ? read('data/golden-recall-set.json') : null)
    });
    assert.equal(r.face, 'partial');
    const v = P.buildView({ plugin: plugin });
    assert.equal(v.sections.gold.state, 'ok');
    assert.equal(v.summary.recallAtK, '0.8333');
    assert.equal(v.sections.gate.state, 'unknown');
    assert.match(v.sections.gold.text, /30 组/);
});
