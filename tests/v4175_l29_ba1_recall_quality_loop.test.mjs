// tests/v4175_l29_ba1_recall_quality_loop.test.mjs - L29-BA1 召回质量闭环（六件成对）
// 钉住的是「六件都必须真成对」，不是「跑起来不报错」：
//   1) 失败归因只报能证实的四类原因（leaked-forbid / missed-by-all / ranked-low / partial-recall），
//      通过案返回 null，没跑过的案判 case-not-run；
//   2) 逐路表既能读显式 routes，也能从 cases.routes 汇总，contributed 只在 unique>0 时为真；
//   3) 基线差分缺基线判 empty（未量），指标缺量判 unmeasured，不把「没量」当「没退化」；
//   4) 参数对比语料不同判 incomparable，不硬给胜者；
//   5) 错答簿按 caseId 去重、按 cap 保留最近 N 条；
//   6) 报告文本与页面四态（absent/empty/ok）各自不同形，两个写动作真落盘，失败自证。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './_iife_load.mjs';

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

const CORE = [
    ['player-page-kit.js', 'LonShaPlayerPageKit'],
    ['player-faces-store.js', 'LonShaPlayerFacesStore'],
    ['recall-quality-loop.js', 'LonShaRecallQualityLoop']
];

function load() {
    const win = makeWin(CORE);
    return {
        win,
        kit: win.LonShaPlayerPageKit,
        store: win.LonShaPlayerFacesStore,
        loop: win.LonShaRecallQualityLoop
    };
}

/* 一份覆盖四类失败与一条通过案的跑分：k=5 时 c1/c2/c4 失败，c3/c5 通过。 */
function run1(metrics) {
    return {
        id: 'run-1',
        caseIds: ['c1', 'c2', 'c3', 'c4', 'c5'],
        metrics: Object.assign({ precision: 0.6, recall: 0.6, f1: 0.6, mrr: 0.6, ndcg: 0.6 }, metrics || {}),
        routes: [
            { name: 'keyword', in: 5, merged: 3, unique: 1 },
            { name: 'vector', in: 4, merged: 2, unique: 0 }
        ],
        cases: [
            { caseId: 'c1', ranked: ['f1', 'a', 'b'], expect: ['a'], forbid: ['f1'], routes: [] },
            { caseId: 'c2', ranked: ['x', 'y'], expect: ['a'], forbid: [], routes: [] },
            { caseId: 'c3', ranked: ['x', 'a'], expect: ['a'], forbid: [], routes: [{ name: 'keyword', top: ['a'] }] },
            { caseId: 'c4', ranked: ['a', 'x'], expect: ['a', 'b'], forbid: [], routes: [] },
            { caseId: 'c5', ranked: ['a'], expect: ['a'], forbid: [] }
        ]
    };
}

function writablePlugin(extra) {
    const p = Object.assign({}, extra || {});
    p._saved = 0;
    p.storage = { save() { p._saved += 1; return true; } };
    p.getCurrentChatId = () => 'chat-1';
    p.collectExport = () => ({ ok: true });
    return p;
}

test('BA1-1 导出面齐全', () => {
    const { loop } = load();
    for (const fn of ['buildReport', 'attributeCase', 'attributeReport', 'routeTable', 'baselineOf', 'diffBaseline', 'compareRuns', 'appendWrong', 'reportText']) {
        assert.equal(typeof loop[fn], 'function', '缺纯函数 ' + fn);
    }
    assert.ok(loop.PAGES && loop.PAGES.Q1 && loop.PAGES.Q1.id === 'Q1');
});

test('BA1-2 失败归因四类互不相同，通过案为 null，没跑过判 case-not-run', () => {
    const { loop } = load();
    const r = run1();
    const byId = Object.fromEntries(r.cases.map((c) => [c.caseId, c]));
    assert.equal(loop.attributeCase(byId.c1, 5).reason, 'leaked-forbid');
    assert.equal(loop.attributeCase(byId.c2, 5).reason, 'missed-by-all');
    const rankedLow = loop.attributeCase(byId.c3, 1);
    assert.equal(rankedLow.reason, 'ranked-low');
    assert.equal(rankedLow.rank, 2);
    assert.equal(rankedLow.route, 'keyword');
    assert.equal(loop.attributeCase(byId.c4, 5).reason, 'partial-recall');
    assert.equal(loop.attributeCase(byId.c5, 5), null, '通过案不得给出失败原因');
    assert.equal(loop.attributeCase({ caseId: 'c9', face: 'absent' }, 5).reason, 'case-not-run');
    const report = loop.attributeReport(r, 5);
    assert.equal(report.length, 3);
    assert.deepEqual(report.map((x) => x.caseId), ['c1', 'c2', 'c4']);
});

test('BA1-3 逐路表读显式 routes 并从 cases 汇总，contributed 只在 unique>0 时为真', () => {
    const { loop } = load();
    const rows = loop.routeTable(run1());
    assert.equal(rows.length, 2);
    assert.equal(rows[0].name, 'keyword');
    assert.equal(rows[0].contributed, true);
    assert.equal(rows[1].contributed, false);
    const viaCases = { cases: [
        { routes: [{ name: 'a', in: 1, merged: 1, unique: 1 }] },
        { routes: [{ name: 'a', in: 2, merged: 1, unique: 0 }] }
    ] };
    const agg = loop.routeTable(viaCases);
    assert.equal(agg.length, 1);
    assert.equal(agg[0].in, 3);
    assert.equal(agg[0].unique, 1);
});

test('BA1-4 基线差分：缺基线判 empty，指标缺量判 unmeasured，退化才判 regressed', () => {
    const { loop } = load();
    const cur = run1().metrics;
    const noBase = loop.diffBaseline(null, cur);
    assert.equal(noBase.face, 'empty');
    assert.equal(noBase.reason, 'no-baseline');
    const same = loop.diffBaseline({ metrics: cur }, cur);
    assert.equal(same.face, 'ok');
    assert.equal(same.regressed, 0);
    const worse = loop.diffBaseline({ metrics: { precision: 0.9, recall: 0.9, f1: 0.9, mrr: 0.9, ndcg: 0.9 } }, cur);
    assert.equal(worse.regressed, 5);
    const partial = loop.diffBaseline({ metrics: { precision: 0.6, recall: null, f1: 0.6, mrr: 0.6, ndcg: 0.6 } }, cur);
    const recallRow = partial.rows.find((x) => x.key === 'recall');
    assert.equal(recallRow.verdict, 'unmeasured');
});

test('BA1-5 参数对比：语料不同判 incomparable，同语料给胜者', () => {
    const { loop } = load();
    const a = run1({ f1: 0.4 });
    const b = run1({ f1: 0.9 });
    const cmp = loop.compareRuns(a, b);
    assert.equal(cmp.face, 'ok');
    assert.equal(cmp.winner, 'b');
    assert.equal(loop.compareRuns({ caseIds: ['a'] }, { caseIds: ['b'] }).face, 'incomparable');
    assert.equal(loop.compareRuns(null, b).face, 'empty');
});

test('BA1-6 错答簿去重并按 cap 保留最近 N 条', () => {
    const { loop } = load();
    let book = [];
    book = loop.appendWrong(book, { caseId: 'c1', reason: 'leaked-forbid' }, 2);
    book = loop.appendWrong(book, { caseId: 'c2', reason: 'missed-by-all' }, 2);
    book = loop.appendWrong(book, { caseId: 'c1', reason: 'leaked-forbid' }, 2);
    assert.equal(book.length, 2, '去重后不得重复计同案');
    assert.equal(book[book.length - 1].caseId, 'c1');
    book = loop.appendWrong(book, { caseId: 'c3' }, 2);
    assert.equal(book.length, 2, '超过 cap 只保留最近 N 条');
    assert.equal(book[book.length - 1].caseId, 'c3');
    assert.equal(book[0].caseId, 'c1');
});

test('BA1-7 报告文本：未量不等于没有回归', () => {
    const { loop } = load();
    assert.match(loop.reportText({ face: 'empty' }), /没量过不等于没有回归/);
    const report = loop.buildReport({ runs: [run1()] }, { k: 5 });
    assert.equal(report.face, 'ok');
    assert.match(report.text, /用例 5 条，失败 3 条/);
    assert.match(report.text, /基线：未量/);
    const regressed = loop.buildReport({ runs: [run1()], baseline: { metrics: { precision: 0.9, recall: 0.9, f1: 0.9, mrr: 0.9, ndcg: 0.9 } } }, { k: 5 });
    assert.match(regressed.text, /基线：回归 5 项/);
});

test('BA1-8 buildReport 无跑分判 empty，两轮同语料给对比', () => {
    const { loop } = load();
    const empty = loop.buildReport({ runs: [] });
    assert.equal(empty.face, 'empty');
    assert.equal(empty.reason, 'no-run');
    const two = loop.buildReport({ runs: [run1({ f1: 0.4 }), run1({ f1: 0.9 })] }, { k: 5 });
    assert.equal(two.face, 'ok');
    assert.equal(two.comparison.face, 'ok');
    assert.equal(two.comparison.winner, 'b');
});

test('BA1-9 页面四态：宿主缺席判 absent，无跑分判 empty，有跑分判 ok 且模型合法', () => {
    const { loop, kit } = load();
    const page = loop.PAGES.Q1;
    const absent = page.read({ kit, plugin: null });
    assert.equal(absent.face, 'absent');
    assert.match(absent.absentText, /读不到跑分/);
    const p0 = writablePlugin({ engine: { recallQualityRuns: [] } });
    const empty = page.read({ kit, plugin: p0 });
    assert.equal(empty.face, 'empty');
    assert.match(empty.emptyText, /没量过不等于/);
    const p1 = writablePlugin({ engine: { recallQualityRuns: [run1()] } });
    const ok = page.read({ kit, plugin: p1 });
    assert.equal(ok.face, 'ok');
    assert.deepEqual(kit.judgeModel(ok), []);
    assert.ok(Array.isArray(ok.actions) && ok.actions.length === 2, '页面必须自报两个写动作');
});

test('BA1-10 baseline 写动作真落盘；save 回 false 时不补 ok:true', async () => {
    const { loop, store } = load();
    const page = loop.PAGES.Q1;
    const p = writablePlugin({ engine: { recallQualityRuns: [run1()] } });
    const res = await page.run(p, 'baseline');
    assert.equal(res.ok, true);
    assert.equal(res.persisted, true);
    assert.equal(p._saved, 1);
    const saved = store.read(p, 'Q1');
    assert.ok(saved && saved.baseline, '基线必须写进 Q1 页状态');
    assert.equal(saved.baseline.metrics.f1, 0.6);
    assert.deepEqual(saved.baseline.caseIds, ['c1', 'c2', 'c3', 'c4', 'c5']);

    const bad = writablePlugin({ engine: { recallQualityRuns: [run1()] } });
    bad.storage = { save() { return false; } };
    const failed = await page.run(bad, 'baseline');
    assert.equal(failed.ok, false);
    assert.equal(failed.persisted, false);
    assert.equal(failed.reason, 'save-returned-false');
});

test('BA1-11 collect-wrong 写动作把首条失败收进错答簿并落盘', async () => {
    const { loop, store } = load();
    const page = loop.PAGES.Q1;
    const p = writablePlugin({ engine: { recallQualityRuns: [run1()] } });
    const res = await page.run(p, 'collect-wrong');
    assert.equal(res.ok, true);
    assert.equal(res.persisted, true);
    const book = store.read(p, 'Q1').wrongBook;
    assert.equal(book.length, 1);
    assert.equal(book[0].caseId, 'c1');
    assert.equal(book[0].reason, 'leaked-forbid');
    const noRun = writablePlugin({ engine: { recallQualityRuns: [] } });
    assert.equal((await page.run(noRun, 'collect-wrong')).reason, 'no-run');
});

test('BA1-12 注册表接线：Q1 进页面清单且来源为 q', () => {
    const win = makeWin(CORE.concat([
        ['player-page-registry.js', 'LonShaPlayerPageRegistry']
    ]));
    const reg = win.LonShaPlayerPageRegistry;
    const ids = reg.list().map((p) => p.id);
    assert.ok(ids.includes('Q1'), 'Q1 必须进注册表页面清单');
    const hit = reg.get('Q1');
    assert.equal(hit.source, 'q');
    assert.equal(reg.SOURCES.q.file, 'recall-quality-loop.js');
});
