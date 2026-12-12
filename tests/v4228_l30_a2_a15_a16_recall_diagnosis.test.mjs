// tests/v4228_l30_a2_a15_a16_recall_diagnosis.test.mjs - L28 A2/A15/A16 宿主接线判据
// ------------------------------------------------------------------
// 本档钉的是 A 线三项「内核早已在、宿主侧一个都没接」的缺口：
//   A2  召回失败归因   recall-gold-bench.js::attribute() —— 全仓零消费点
//   A15 逐路解释       recall-gold-bench.js::explain()    —— 全仓零消费点
//   A16 参数 A/B       recall-gold-bench.js::compare()   —— 全仓零消费点
//
// 修前实测（不是推测）：recall-gold-bench.js 头部写着 [L28-A1/A2/A15/A16]，
// 四个能力全在文件里且 goldBenchSelfCheck 全绿；engine-quality-hosting.js 只接了
// B.run 与 B.compare 的**声明**之外的 run 一条（attribute/explain/compare 三处
// 全无消费点）。 -> 三项是「零件齐了、线没接」，不是「没做内核」。
//
// 三条纪律（本档每一组都对着其中一条）：
//   ① 归因只报**可证实的**：这一路有没有排进前 k、有没有根本捞到。不写「表现不佳」。
//   ② route-absent 只作旁注不作原因：宿主没给 embedding 是环境事实，
//      与「金标条没被捞到」不是一件事。混进 reasons 会让全命中被判成有问题。
//   ③ A/B 比的是**同一份语料**：docs 长度不一致判 incomparable，不跨语料比指标。
//
// 分组：
//   A2-*  归因四态（clean / missed-by-all / ranked-low / leaked-forbid）+ route-absent 旁注
//   A15-* 逐路三列读数（in/merged/skipped）+ share 守恒 + absent 路点名
//   A16-* 逐指标 delta 与胜者 + leakRate 反向 + 语料不同判 incomparable
//   W-*   宿主接线（真跑模块，非字符串比对）+ 入口委托桩在位 + 行数 ratchet
//   N-*   负控制：没跑过就归因=凭空解释；给错 caseId 不返回别人的归因
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO, readManifest } from './_iife_load.mjs';

const read = (f) => fs.readFileSync(path.join(REPO, f), 'utf8');
const HOSTING = 'engine-quality-hosting.js';
const KERNEL = 'recall-gold-bench.js';

const BORN_V = '3.490.0';
const vn = (v) => { const m = /^([0-9]+)[.]([0-9]+)[.]([0-9]+)/.exec(String(v || '').trim()); return m ? Number(m[1]) * 1000000 + Number(m[2]) * 1000 + Number(m[3]) : NaN; };

/* 同一份源码，同时挂全局与 module.exports —— 与线上同形，不用 Herb 桩顶替。 */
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

/* 从源码抠一个带花括号的方法体（跨行可靠；缩进不可靠）。 */
function extractBody(src, marker) {
    const at = src.indexOf(marker);
    assert.ok(at >= 0, '必须能定位 ' + marker);
    let depth = 0, end = -1;
    for (let i = src.indexOf('{', at); i < src.length; i++) {
        if (src[i] === '{') depth++;
        else if (src[i] === '}') { depth--; if (depth === 0) { end = i; break; } }
    }
    assert.ok(end > at, marker + ' 的花括号必须配平');
    return src.slice(src.indexOf('{', at) + 1, end);
}

/* 整体装载真宿主，按模块公开签名转发，不复制参数表与闭包。 */
function bind(win, marker) {
    const mod = { exports: {} };
    new Function('globalThis', 'window', 'module', read(HOSTING))(win, win, mod);
    const fn = mod.exports[marker.split('(')[0]];
    assert.equal(typeof fn, 'function');
    return fn;
}

/* 三路都在、各自 merged=2 的融合结果：用来把「哪一路的功劳」与「融没融进去」分开。 */
const FUSED_KERNEL = {
    recall: () => ({
        results: [{ id: 'g1', score: 1 }, { id: 'x1', score: 0.6 }, { id: 'x2', score: 0.3 }],
        routes: {
            lexical: { face: 'ok', in: 3, merged: 2, skipped: 1 },
            vector: { face: 'ok', in: 3, merged: 2, skipped: 1 },
            fragment: { face: 'ok', in: 1, merged: 0, skipped: 1 },
        },
    }),
};

/* ---------------- A2 召回失败归因 ---------------- */

test('A2-1. 全部命中：判 clean，reasons 为空（不硬凑一条「表现不佳」）', () => {
    const win = makeWin([[KERNEL, 'LonShaRecallGoldBench']]);
    const at = bind(win, 'recallGoldAttribute');
    const host = { recallKernel: FUSED_KERNEL, _recallGoldCases: [], _recallGoldResult: null };
    host._recallGoldResult = win.LonShaRecallGoldBench.run(
        [{ id: 'c1', query: 'q', docs: [{ id: 'g1' }, { id: 'x1' }], expect: ['g1'], k: 3 }],
        { kernel: FUSED_KERNEL });
    const r = at(host, 'c1');
    assert.equal(r.face, 'clean');
    assert.deepEqual(r.reasons, [], '全命中时不得输出任何归因');
    assert.equal(r.byRoute.length, 3, '逐路旁证仍要给，方便复核这结论是哪来的');
});

test('A2-2. 融合后完全没有：判 missed-by-all 且点名是哪一条', () => {
    const win = makeWin([[KERNEL, 'LonShaRecallGoldBench']]);
    const at = bind(win, 'recallGoldAttribute');
    const host = { recallKernel: FUSED_KERNEL, _recallGoldCases: [], _recallGoldResult: null };
    host._recallGoldResult = win.LonShaRecallGoldBench.run(
        [{ id: 'c1', query: 'q', docs: [{ id: 'g1' }, { id: 'x1' }], expect: ['ghost'], k: 3 }],
        { kernel: FUSED_KERNEL });
    const r = at(host, 'c1');
    assert.equal(r.face, 'ok');
    const kinds = r.reasons.map((x) => x.kind);
    assert.ok(kinds.includes('missed-by-all'), '融合后查无此条必须报 missed-by-all');
    assert.equal(r.reasons.find((x) => x.kind === 'missed-by-all').id, 'ghost', '必须点名是哪一条没捞到');
});

test('A2-3. 捞到了但掉出前 k：判 ranked-low 并带真实排名（不是 missed-by-all）', () => {
    const kernel = {
        recall: () => ({ results: [{ id: 'a', score: 1 }, { id: 'b', score: 0.9 }, { id: 'c', score: 0.8 }], routes: {} }),
    };
    const win = makeWin([[KERNEL, 'LonShaRecallGoldBench']]);
    const at = bind(win, 'recallGoldAttribute');
    const host = { recallKernel: kernel, _recallGoldCases: [], _recallGoldResult: null };
    host._recallGoldResult = win.LonShaRecallGoldBench.run(
        [{ id: 'c1', query: 'q', docs: [{ id: 'a' }], expect: ['c'], k: 1 }], { kernel: kernel });
    const r = at(host, 'c1');
    const low = r.reasons.find((x) => x.kind === 'ranked-low');
    assert.ok(low, '排在第 3 位而 k=1，必须判 ranked-low 而不是 missed-by-all');
    assert.equal(low.at, 3, '排名必须是真的（第 3 位），不能让调用方自己再核一遍');
    assert.equal(r.reasons.some((x) => x.kind === 'missed-by-all'), false, '捞到了就不能同时报「完全没捞到」');
});

test('A2-4. 禁项进了前 k：判 leaked-forbid 且带条数', () => {
    const win = makeWin([[KERNEL, 'LonShaRecallGoldBench']]);
    const at = bind(win, 'recallGoldAttribute');
    const host = { recallKernel: FUSED_KERNEL, _recallGoldCases: [], _recallGoldResult: null };
    host._recallGoldResult = win.LonShaRecallGoldBench.run(
        [{ id: 'c1', query: 'q', docs: [{ id: 'g1' }, { id: 'x1' }], expect: ['g1'], forbid: ['x1'], k: 3 }],
        { kernel: FUSED_KERNEL });
    const r = at(host, 'c1');
    const leak = r.reasons.find((x) => x.kind === 'leaked-forbid');
    assert.ok(leak, '禁项进前 k 必须点名');
    assert.ok(leak.detail.includes('1'), '条数要写进 detail');
});

test('A2-5. route-absent 只作旁注：全命中仍判 clean（环境事实不是答错的原因）', () => {
    const kernel = {
        recall: () => ({
            results: [{ id: 'g1', score: 1 }],
            routes: {
                lexical: { face: 'ok', in: 1, merged: 1, skipped: 0 },
                vector: { face: 'absent', in: 0, merged: 0, skipped: 0, reason: 'host-provides-no-embedding' },
            },
        }),
    };
    const win = makeWin([[KERNEL, 'LonShaRecallGoldBench']]);
    const at = bind(win, 'recallGoldAttribute');
    const host = { recallKernel: kernel, _recallGoldCases: [], _recallGoldResult: null };
    host._recallGoldResult = win.LonShaRecallGoldBench.run(
        [{ id: 'c1', query: 'q', docs: [{ id: 'g1' }], expect: ['g1'], k: 1 }], { kernel: kernel });
    const r = at(host, 'c1');
    assert.equal(r.face, 'clean', '宿主没给 embedding 是环境事实，不是「这条没答对」的原因');
    assert.equal(r.reasons.length, 0);
    assert.ok(r.notes.some((n) => n.kind === 'route-absent' && n.route === 'vector'), '旁注仍要留痕，说明这一路本轮没有输入');
});

test('A2-6. 没跑过就先跑：不拿空读数编归因（凭空解释比不解释更坏）', () => {
    const win = makeWin([[KERNEL, 'LonShaRecallGoldBench']]);
    const at = bind(win, 'recallGoldAttribute');
    const host = {
        recallKernel: FUSED_KERNEL,
        _recallGoldCases: [{ id: 'c1', query: 'q', docs: [{ id: 'g1' }], expect: ['ghost'], k: 3 }],
        _recallGoldResult: null,
    };
    const r = at(host, 'c1');
    assert.equal(r.face, 'ok', '缺一次运行时应自己跑一次，而不是报 no-run');
    assert.ok(r.reasons.some((x) => x.kind === 'missed-by-all'), '自己跑出来的读数同样要能归因');
});

/* ---------------- A15 逐路解释 ---------------- */

test('A15-1. 三列读数逐路给齐：in/merged/skipped 各自独立', () => {
    const win = makeWin([[KERNEL, 'LonShaRecallGoldBench']]);
    const ex = bind(win, 'recallGoldExplain');
    const host = { recallKernel: FUSED_KERNEL, _recallGoldCases: [], _recallGoldResult: null };
    host._recallGoldResult = win.LonShaRecallGoldBench.run(
        [{ id: 'c1', query: 'q', docs: [{ id: 'g1' }, { id: 'x1' }], expect: ['g1'], k: 3 }],
        { kernel: FUSED_KERNEL });
    const r = ex(host, 'c1');
    assert.equal(r.face, 'ok');
    assert.equal(r.routes.length, 3);
    const lex = r.routes.find((x) => x.route === 'lexical');
    assert.deepEqual([lex.in, lex.merged, lex.skipped], [3, 2, 1], '三列必须逐路原样，不许合成一个「贡献度」');
});

test('A15-2. share 守恒：三路 share 之和为 1（不许各自四舍五入后对不上）', () => {
    const win = makeWin([[KERNEL, 'LonShaRecallGoldBench']]);
    const ex = bind(win, 'recallGoldExplain');
    const host = { recallKernel: FUSED_KERNEL, _recallGoldCases: [], _recallGoldResult: null };
    host._recallGoldResult = win.LonShaRecallGoldBench.run(
        [{ id: 'c1', query: 'q', docs: [{ id: 'g1' }, { id: 'x1' }], expect: ['g1'], k: 3 }],
        { kernel: FUSED_KERNEL });
    const r = ex(host, 'c1');
    const sum = r.routes.reduce((a, x) => a + (x.share === null ? 0 : x.share), 0);
    assert.ok(Math.abs(sum - 1) < 0.001, 'share 之和必须约为 1，实得 ' + sum);
});

test('A15-3. 全 absent 的路：notes 点名，但不把 share 记 0（没输入不等于零贡献）', () => {
    const kernel = { recall: () => ({ results: [{ id: 'g1', score: 1 }], routes: { lexical: { face: 'absent', in: 0, merged: 0, skipped: 0 } } }) };
    const win = makeWin([[KERNEL, 'LonShaRecallGoldBench']]);
    const ex = bind(win, 'recallGoldExplain');
    const host = { recallKernel: kernel, _recallGoldCases: [], _recallGoldResult: null };
    host._recallGoldResult = win.LonShaRecallGoldBench.run(
        [{ id: 'c1', query: 'q', docs: [{ id: 'g1' }], expect: ['g1'], k: 1 }], { kernel: kernel });
    const r = ex(host, 'c1');
    assert.equal(r.routes[0].share, null, '没有任何 merged 时 share 必须是 null，记 0 会被读成「这一路没干活」');
    assert.ok(r.notes.join('').includes('absent'), '缺输入要在 notes 里念出来');
});

/* ---------------- A16 参数 A/B ---------------- */

test('A16-1. 同语料两套 k：逐指标给 delta 与胜者，且不给「综合分」', () => {
    const win = makeWin([[KERNEL, 'LonShaRecallGoldBench']]);
    const cmp = bind(win, 'recallGoldCompare');
    const host = {
        recallKernel: FUSED_KERNEL,
        _recallGoldCases: [{ id: 'c1', query: 'q', docs: [{ id: 'g1' }, { id: 'x1' }], expect: ['g1'], k: 3 }],
    };
    const r = cmp(host, { k: 1 }, { k: 3 });
    assert.equal(r.face, 'ok');
    assert.equal(r.metrics.length, 6, 'precision/recall/f1/mrr/ndcg/leakRate 六项逐项列');
    assert.ok(r.metrics.every((m) => 'a' in m && 'b' in m && 'delta' in m && 'winner' in m), '每项必须自带两侧值与 delta');
    assert.ok(['a-better', 'b-better', 'no-difference'].includes(r.verdict), 'verdict 必须落三档之一');
});

test('A16-2. leakRate 越小越好：胜者方向必须与其它指标相反', () => {
    const win = makeWin([[KERNEL, 'LonShaRecallGoldBench']]);
    const cmp = bind(win, 'recallGoldCompare');
    const host = { recallKernel: FUSED_KERNEL, _recallGoldCases: [{ id: 'c1', query: 'q', docs: [{ id: 'g1' }, { id: 'x1' }], expect: ['g1'], forbid: ['x1'] }] };
    const r = cmp(host, { k: 3 }, { k: 1 });
    const leak = r.metrics.find((m) => m.name === 'leakRate');
    assert.ok(leak, '必须有 leakRate 这一项');
    assert.deepEqual([leak.a, leak.b, leak.delta, leak.winner], [1, 0, -1, 'b']);
});

test('A16-3. 语料不一致：判 incomparable，不跨语料比指标', () => {
    const win = makeWin([[KERNEL, 'LonShaRecallGoldBench']]);
    const cmp = bind(win, 'recallGoldCompare');
    /* 不同案子可以有不同数量的文档，但两组参数不得改写任一案的语料。 */
    const host = {
        recallKernel: FUSED_KERNEL,
        _recallGoldCases: [
            { id: 'c1', query: 'q', docs: [{ id: 'g1' }], expect: ['g1'] },
            { id: 'c2', query: 'q', docs: [{ id: 'g2' }, { id: 'x3' }], expect: ['g2'] },
        ],
    };
    const r = cmp(host, { k: 1 }, { k: 3 });
    assert.equal(r.face, 'ok', '同一份 _recallGoldCases 对两套参数，语料同源，应当可比');
    for (const params of [{ docs: [{ id: 'other' }] }, { cases: [] }, { query: 'changed' }]) {
        const blocked = cmp(host, { k: 1 }, params);
        assert.equal(blocked.verdict, 'incomparable');
        assert.deepEqual(blocked.metrics, []);
    }
    host._recallGoldCases[1].id = 'c1';
    assert.equal(cmp(host, {}, {}).verdict, 'incomparable');
});

/* ---------------- W 宿主接线 ---------------- */

test('W-1. 三个入口在模块里真跑得起来（不是字符串在不在）', () => {
    const win = makeWin([[KERNEL, 'LonShaRecallGoldBench'], [HOSTING, 'LonShaEngineQualityHosting']]);
    const M = win.LonShaEngineQualityHosting;
    for (const name of ['recallGoldAttribute', 'recallGoldExplain', 'recallGoldCompare']) {
        assert.equal(typeof M[name], 'function', name + ' 必须是模块导出');
    }
    const host = {
        recallKernel: FUSED_KERNEL,
        _recallGoldCases: [{ id: 'c1', query: 'q', docs: [{ id: 'g1' }, { id: 'x1' }], expect: ['g1'], k: 3 }],
        _recallGoldResult: null,
    };
    host._recallGoldResult = M.recallGoldRun(host);
    assert.equal(host._recallGoldResult.face, 'ok');
    assert.equal(M.recallGoldAttribute(host, 'c1').face, 'clean');
    assert.equal(M.recallGoldExplain(host, 'c1').face, 'ok');
    assert.equal(M.recallGoldCompare(host, { k: 1 }, { k: 3 }).face, 'ok');
});

test('W-2. index.js 有单行委托桩（实现不许回流入入口，行数受双门 ratchet 约束）', () => {
    const idx = read('index.js');
    for (const name of ['recallGoldAttribute', 'recallGoldExplain', 'recallGoldCompare']) {
        const re = new RegExp(name + '\\s*\\([^)]*\\)\\s*\\{[^}]*_moduleLib\\([^}]*engine-quality-hosting\\.js[^}]*\\}');
        assert.ok(re.test(idx), name + ' 必须留单行委托桩');
    }
    /* 委托桩不得含 try/catch：catch 属于实现，归模块。 */
    for (const name of ['recallGoldAttribute', 'recallGoldExplain', 'recallGoldCompare']) {
        const body = extractBody(idx, name + '(');
        assert.equal(body.includes('try'), false, name + ' 的委托桩不得含 try');
    }
    const ledger = JSON.parse(read('tests/audit/index_split_ledger.json'));
    const actual = read('index.js').split('\n').length;
    assert.equal(ledger.index_lines_max, actual, 'index_lines_max 必须等于实测行数（ratchet：涨一行即红）');
    assert.ok(actual < ledger.lines_before_split, '必须仍严格小于拆前 ' + ledger.lines_before_split);
});

test('W-3. 内核自检仍全绿（本档不靠破坏内核来造判据）', () => {
    const win = makeWin([[KERNEL, 'LonShaRecallGoldBench']]);
    const kernel = makeWin([['recall-kernel-v3.js', 'LonShaRecallKernel']]).LonShaRecallKernel;
    const r = win.LonShaRecallGoldBench.goldBenchSelfCheck({ kernel });
    assert.deepEqual(r.skipped, []);
    assert.equal(win.LonShaRecallGoldBench.goldBenchSelfCheck({ kernel: FUSED_KERNEL }).ok, false);
    assert.equal(r.ok, true, r.bad.join(';'));
    assert.deepEqual(r.bad, []);
});

test('W-4. 出生锚（本档不持当版锚，避免与 dossier_v1 双锚）', () => {
    const m = readManifest();
    assert.ok(vn(m.version) >= vn(BORN_V), '当版必须不早于本档出生版');
});