/* ============================================================
 * recall-bench-page.js - L30-FA1 召回评测台（玩家面）
 *
 * 【治的欠债】这套评测早就存在，但玩家一次也跑不起来：
 *   · data/golden-recall-set.json（30 组 / 6 类 / k=5）在盘上；
 *   · recall-quality-bench.js 会把逐组命中、Recall@k、MRR、误召回算出来；
 *   · recall-quality-gate.js 会把读数与发布基线对表（data/golden-recall-baseline.json）；
 *   · tools/gen-recall-gate-baseline.mjs 是重切基线的唯一工具。
 *   可这条链只有 Node 侧（判据与工具）在走：玩家侧唯一相关的页 Q1「召回质量」
 *   读的是**这一轮聊天**的跑分（plugin.engine.recallQualityRuns）与它自己记的基线，
 *   与随包的 30 组金标、发布基线完全是两份数据。于是「改一次分词/参数有没有把召回弄坏」
 *   这个问题，玩家问不了、也看不见答案。
 *
 * 【本页与 Q1 的分工（写清楚，免得两页互相冒充）】
 *   Q1  闭环：这一轮答错了什么 / 错答簿 / 把当前读数记成基线（数据随聊天走）。
 *   Q49 评测台：拿随包金标与**发布基线**对表，回答「这版代码有没有退步」（数据随包走）。
 *   两者读的不是同一份数据，谁也不能替代谁。
 *
 * 【六件事 + 落盘】
 *   ① 金标集（版本 / k / 组数 / 六类分布 / 多金标组数）—— 集没载入时**不说**「没有金标集」
 *   ② 计分（Recall@k / MRR / 误召回 + 逐组命中与名次 + 未命中组带上集子里自带的 why）
 *   ③ 逐路表（每路单独跑 / 去掉它掉多少 / 判决），这是「两路融合到底是不是两路」的唯一读数
 *   ④ 回归闸（本轮快照 vs 随包发布基线：ok / regressed 具名 / unknown 不是绿）
 *   ⑤ 报告（确定性文本：无时间戳、无盘上路径，可逐字节对照）
 *   ⑥ 落盘（快照 / 报告，走 LonShaPlayerFacesStore，persisted=false 如实报）
 *
 * 【四条纪律】
 *   (1) 不自算第二套指标：分数只由 recall-quality-bench.runSet 出，回归只由
 *       recall-quality-gate.snapshot/judge 判。页面只排版与归因，不重算。
 *   (2) 「没载入」「取不到」「是空的」「跑失败」四件事四种文本：
 *         unknown（还没载入评测文件）/ absent（文件取不到，含 HTTP 码）
 *         empty（文件在，但 items 为空）/ error（解析或内核抛错）
 *       四种处置完全不同（去点载入 / 去查 404 / 去补金标 / 去看报错）。
 *   (3) 缺读数记 null 不记 0：集为空、路被拒、基线缺失，一律 null + 具名原因。
 *   (4) 页面不读盘（无 fs）：评测文件走宿主 fetch（与 index.js 读 manifest.json 同一形态），
 *       或由宿主/判据**注入** env.goldSet / env.goldBaseline；两条路都没有就报 unknown。
 *       这是本页唯一一处「看起来像读盘」的地方，写在此处备查。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaRecallBenchPage = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    var VERSION = '1.0.0-l30fa1';
    var LEAK = /(\/home\/|node_modules|\[object Object\])/;
    var SET_FILE = 'data/golden-recall-set.json';
    var BASE_FILE = 'data/golden-recall-baseline.json';
    var CACHE_KEY = '_recallBenchFiles';

    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
    function textOf(v) { return v === null || v === undefined ? '' : String(v); }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function numOrNull(v) {
        if (v === null || v === undefined || v === '') return null;
        var n = Number(v);
        return isFinite(n) ? n : null;
    }
    function round4(v) { return v === null ? null : Math.round(v * 10000) / 10000; }
    function fmt(v) { return v === null || v === undefined ? '未量' : String(v); }
    /* 内核与存储一律**字面量读**（不是 root[name] 字符串索引）：
     *   模块接线审计 scan_module_wiring B4 扫的是「源码里有没有真读这个全局」，
     *   字符串索引在它眼里等于零消费 —— 会把「接好了」误判成静默腐烂。 */
    function benchOf() {
        try {
            if (typeof globalThis !== 'undefined' && globalThis.LonShaRecallQualityBench) return globalThis.LonShaRecallQualityBench;
            if (typeof window !== 'undefined' && window.LonShaRecallQualityBench) return window.LonShaRecallQualityBench;
        } catch (e) { /* 宿主没有就按缺席处理 */ }
        return null;
    }
    function gateOf() {
        try {
            if (typeof globalThis !== 'undefined' && globalThis.LonShaRecallQualityGate) return globalThis.LonShaRecallQualityGate;
            if (typeof window !== 'undefined' && window.LonShaRecallQualityGate) return window.LonShaRecallQualityGate;
        } catch (e) { /* 同上 */ }
        return null;
    }
    function storeOf() {
        try {
            if (typeof globalThis !== 'undefined' && globalThis.LonShaPlayerFacesStore) return globalThis.LonShaPlayerFacesStore;
            if (typeof window !== 'undefined' && window.LonShaPlayerFacesStore) return window.LonShaPlayerFacesStore;
        } catch (e) { /* 同上 */ }
        return null;
    }
    /* ---------------- 取数：注入优先，其次宿主 fetch 缓存 ---------------- */
    function filesOf(env) {
        var e = objOf(env) || {};
        /* 注入式（判据、其他宿主、真机以外的驱动）：显式给了就是 ok，不再去猜文件。 */
        if (Object.prototype.hasOwnProperty.call(e, 'goldSet') || Object.prototype.hasOwnProperty.call(e, 'goldBaseline')) {
            var set = objOf(e.goldSet);
            var base = objOf(e.goldBaseline);
            var fail = [];
            if (!set) fail.push({ file: SET_FILE, why: 'not-injected' });
            if (!base) fail.push({ file: BASE_FILE, why: 'not-injected' });
            return {
                face: set ? 'ok' : 'partial', source: 'injected',
                set: set, baseline: base, fail: fail
            };
        }
        var p = objOf(e.plugin);
        if (p && p[CACHE_KEY]) return p[CACHE_KEY];
        if (p && objOf(p.engine) && p.engine[CACHE_KEY]) return p.engine[CACHE_KEY];
        return null;
    }
    function baseOf(env) {
        var p = objOf(env) && objOf(env.plugin);
        if (p && typeof p._r22BaseUrl === 'function') {
            try { return textOf(p._r22BaseUrl()); } catch (e) { /* 取不到就按相对路径解析 */ }
        }
        return '';
    }
    /** 一个文件取回来并解析；永远 resolve（失败进 why），不抛 —— 抛错会掩盖「404」与「JSON 坏」的区别。 */
    function readJsonVia(env, url) {
        var e = objOf(env) || {};
        var f = typeof e.fetchText === 'function' ? e.fetchText : null;
        if (f) {
            return Promise.resolve().then(function () { return f(url); }).then(function (t) {
                if (t === null || t === undefined) return { ok: false, why: 'no-text' };
                try { return { ok: true, json: JSON.parse(textOf(t)) }; }
                catch (err) { return { ok: false, why: 'json' }; }
            }, function (err) { return { ok: false, why: 'threw:' + textOf(err && err.message) }; });
        }
        if (typeof fetch !== 'function') return Promise.resolve({ ok: false, why: 'no-fetch' });
        return fetch(url, { cache: 'no-store' }).then(function (r) {
            if (!r || !r.ok) return { ok: false, why: 'http-' + textOf(r && r.status) };
            return r.text().then(function (t) {
                try { return { ok: true, json: JSON.parse(t) }; }
                catch (err) { return { ok: false, why: 'json' }; }
            });
        }, function (err) { return { ok: false, why: 'threw:' + textOf(err && err.message) }; });
    }
    /**
     * loadFiles(env) -> Promise<{face, set, baseline, fail[], source}>
     *   face: ok（两份都取到）/ partial（只取到一份）/ absent（一份都没取到）
     *   partial 不许当 ok：只有基线没有金标时，回归闸无从判（分母不在），页面必须分开报。
     */
    function loadFiles(env) {
        var base = baseOf(env);
        return Promise.all([
            readJsonVia(env, base + SET_FILE),
            readJsonVia(env, base + BASE_FILE)
        ]).then(function (res) {
            var a = res[0], b = res[1];
            var fail = [];
            if (!a.ok) fail.push({ file: SET_FILE, why: a.why });
            if (!b.ok) fail.push({ file: BASE_FILE, why: b.why });
            var face = (a.ok && b.ok) ? 'ok' : ((a.ok || b.ok) ? 'partial' : 'absent');
            var state = { face: face, source: 'fetch', set: a.ok ? a.json : null, baseline: b.ok ? b.json : null, fail: fail };
            var p = objOf(env) && objOf(env.plugin);
            if (p) { try { p[CACHE_KEY] = state; } catch (e) { /* 宿主冻结了实例就只返回不缓存 */ } }
            return state;
        });
    }
    /* ---------------- ① 金标集 ---------------- */
    function goldSection(files) {
        if (!files) {
            return {
                state: 'unknown', why: 'not-loaded', set: null, rows: [],
                text: '评测文件还没有载入：随包有 ' + SET_FILE + '（30 组金标）与 ' + BASE_FILE
                    + '（发布基线），点下面的「载入评测文件」读它们。这不是「没有金标集」。'
            };
        }
        if (files.face === 'absent') {
            return {
                state: 'absent', why: 'files-unreachable', set: null, rows: [],
                text: '评测文件取不到（' + listOf(files.fail).map(function (f) { return f.file + ':' + f.why; }).join('、')
                    + '）：这是取数失败，不是金标集为空。'
            };
        }
        var set = objOf(files.set);
        if (!set) {
            return {
                state: 'absent', why: 'set-missing', set: null, rows: [],
                text: '基线取到了，但金标集没取到（' + listOf(files.fail).map(function (f) { return f.file + ':' + f.why; }).join('、')
                    + '）：没有题目就没有分母，本页不出分。'
            };
        }
        var items = listOf(set.items);
        var cats = {};
        items.forEach(function (it) { var c = textOf(objOf(it) && it.category) || '（未分类）'; cats[c] = (cats[c] || 0) + 1; });
        var rows = Object.keys(cats).sort().map(function (c) { return { key: c, value: String(cats[c]) + ' 组' }; });
        if (!items.length) {
            return { state: 'empty', why: 'no-items', set: set, rows: rows, text: '金标集文件在，但 items 是空的：这是「没有题目」，不是「一道都不会」。' };
        }
        var multi = items.filter(function (it) { return listOf(objOf(it) && it.expectedIds).length > 1; }).length;
        return {
            state: 'ok', why: 'ok', set: set, rows: rows,
            summary: { version: textOf(set.version), k: numOrNull(set.k), count: items.length, multiGold: multi, categories: Object.keys(cats).length },
            text: '金标集 ' + textOf(set.version) + '：' + items.length + ' 组 / ' + Object.keys(cats).length + ' 类，k='
                + textOf(numOrNull(set.k) === null ? 5 : set.k) + '，多金标组 ' + multi + ' 组。'
        };
    }
    /* ---------------- ② 计分 ---------------- */
    function scoreSection(set, k) {
        var B = benchOf();
        if (!B || typeof B.runSet !== 'function') {
            return { state: 'absent', why: 'bench-absent', run: null, rows: [], text: 'recall-quality-bench.js 不在装载面：分数算不出来（不是 0 分）。' };
        }
        var run = null;
        try { run = B.runSet(set, { k: k }); }
        catch (e) { return { state: 'error', why: 'threw:' + textOf(e && e.message), run: null, rows: [], text: '跑分抛错：' + textOf(e && e.message) }; }
        if (!run || run.face !== 'ok') {
            var st = (run && run.face === 'empty') ? 'empty' : 'absent';
            return {
                state: st, why: textOf(run && run.reason), run: run, rows: [],
                text: st === 'empty' ? '金标集是空的：没有题目可跑（不是「一题都没答对」）。'
                    : '这一组跑不起来：' + textOf(run && run.reason)
            };
        }
        var rows = listOf(run.perItem).map(function (x) {
            return {
                id: textOf(x.id), category: textOf(x.category),
                hit: x.hit ? '命中' : '未命中',
                rank: x.rank === null || x.rank === undefined ? '—' : String(x.rank),
                top: listOf(x.top).join('、') || '（一条都没捞到）',
                why: textOf(x.why)
            };
        });
        var misses = listOf(run.perItem).filter(function (x) { return !x.hit; });
        var text = 'Recall@' + textOf(run.k) + '=' + fmt(run.metrics.recallAtK) + '，MRR=' + fmt(run.metrics.mrr)
            + '，误召回=' + fmt(run.metrics.falseRecall) + '；未命中 ' + misses.length + ' 组（'
            + misses.map(function (x) { return textOf(x.id); }).join('、') + '）。';
        return { state: 'ok', why: 'ok', run: run, rows: rows, misses: misses, text: text };
    }
    /* ---------------- ③ 逐路表（消融读数） ---------------- */
    /**
     * routeSection(set, k) -> { state, rows, refused[], text, verdict }
     *   每路两列：alone（只开这一路）/ cost（**去掉**这一路会掉多少 = union - 其余路融合）。
     *   cost 才是「它有没有独家贡献」的读数：alone 高但 cost=0 的路，是被另一路完全覆盖的路。
     */
    function routeSection(set, k) {
        var B = benchOf();
        if (!B || typeof B.runSet !== 'function') {
            return { state: 'absent', why: 'bench-absent', rows: [], refused: [], text: 'recall-quality-bench.js 不在装载面：逐路表算不出来。' };
        }
        var union = B.runSet(set, { k: k });
        if (union.face !== 'ok') {
            return { state: union.face === 'empty' ? 'empty' : 'absent', why: textOf(union.reason), rows: [], refused: listOf(union.routesRefused), text: '整集都跑不起来，逐路表没有分母。' };
        }
        var names = listOf(B.RUNNABLE_ROUTES);
        if (!names.length) names = ['lex', 'ngram'];
        var unionScore = numOrNull(union.metrics && union.metrics.recallAtK);
        var rows = names.map(function (n) {
            var alone = B.runSet(set, { k: k, routes: [n] });
            var others = names.filter(function (x) { return x !== n; });
            var without = others.length ? B.runSet(set, { k: k, routes: others }) : null;
            var aloneScore = alone.face === 'ok' ? numOrNull(alone.metrics && alone.metrics.recallAtK) : null;
            var withoutScore = (without && without.face === 'ok') ? numOrNull(without.metrics && without.metrics.recallAtK) : null;
            var cost = (unionScore === null || withoutScore === null) ? null : round4(unionScore - withoutScore);
            var verdict;
            if (cost === null) verdict = '未量（缺一路读数）';
            else if (cost <= 0) verdict = '可去掉（去掉不掉一分）';
            else if (cost >= 0.5) verdict = '主力（去掉掉一半以上）';
            else verdict = '补充';
            return { route: n, alone: fmt(aloneScore), cost: fmt(cost), verdict: verdict };
        });
        var carrying = rows.filter(function (r) { return r.verdict.indexOf('主力') === 0; });
        var idle = rows.filter(function (r) { return r.verdict.indexOf('可去掉') === 0; });
        var verdict;
        if (!carrying.length) verdict = 'no-carrier';
        else if (idle.length) verdict = 'fusion-equals-single';
        else verdict = 'two-routes';
        var text;
        if (verdict === 'fusion-equals-single') {
            text = '两路融合在这套金标上等于单路：' + carrying.map(function (r) { return r.route; }).join('、')
                + ' 是唯一有独家贡献的一路，' + idle.map(function (r) { return r.route; }).join('、')
                + ' 去掉不掉一分（它命中过的组，另一路也都命中）。「两路」是配置，不是证据。';
        } else if (verdict === 'no-carrier') {
            text = '没有任何一路单独撑起读数：' + rows.map(function (r) { return r.route + '(' + r.verdict + ')'; }).join('、') + '。';
        } else {
            text = '两路各有独家贡献：' + rows.map(function (r) { return r.route + ' 去掉掉 ' + r.cost; }).join('；') + '。';
        }
        return { state: 'ok', why: 'ok', rows: rows, refused: listOf(union.routesRefused), text: text, verdict: verdict, unionScore: unionScore };
    }
    /* ---------------- ④ 回归闸 ---------------- */
    function gateSection(run, baseline) {
        var G = gateOf();
        if (!G || typeof G.snapshot !== 'function' || typeof G.judge !== 'function') {
            return { state: 'absent', why: 'gate-absent', rows: [], text: 'recall-quality-gate.js 不在装载面：判不了回归（不是「没有回归」）。' };
        }
        if (!run || run.face !== 'ok') {
            return { state: 'unknown', why: 'no-run', rows: [], text: '没有本轮跑分，回归闸没有输入（不是通过）。' };
        }
        if (!objOf(baseline)) {
            return {
                state: 'unknown', why: 'no-baseline', rows: [],
                text: '没有发布基线（' + BASE_FILE + ' 未载入或取不到）：判不了回归。缺基线**不算绿**，也不算红。'
            };
        }
        var snap;
        var j;
        try {
            snap = G.snapshot(run, { set: SET_FILE });
            j = G.judge(snap, baseline);
        } catch (e) {
            return { state: 'error', why: 'threw:' + textOf(e && e.message), rows: [], text: '回归闸抛错：' + textOf(e && e.message) };
        }
        var bm = objOf(baseline.metrics) || {};
        var sm = objOf(snap.metrics) || {};
        var rows = ['recallAtK', 'mrr', 'falseRecall'].map(function (key) {
            var a = numOrNull(bm[key]);
            var b = numOrNull(sm[key]);
            return { metric: key, baseline: fmt(a), now: fmt(b), delta: fmt(a === null || b === null ? null : round4(b - a)) };
        });
        var regRows = listOf(j.regressed).map(function (r) {
            return { id: textOf(objOf(r) && r.id), was: textOf(objOf(r) && r.wasRank), now: textOf(objOf(r) && r.nowRank), why: textOf(objOf(r) && r.why) };
        });
        var text;
        if (j.ok === true) {
            text = '回归闸通过：与发布基线一致或更好'
                + (listOf(j.improved).length ? '（变好 ' + listOf(j.improved).length + ' 组）' : '') + '。';
        } else {
            text = '回归闸红了：回退 ' + regRows.length + ' 组'
                + (regRows.length ? '（' + regRows.map(function (r) { return r.id + '：' + r.was + ' -> ' + r.now; }).join('；') + '）' : '')
                + (listOf(j.bad).length ? '；结构问题：' + listOf(j.bad).join('、') : '') + '。';
        }
        return { state: j.ok === true ? 'ok' : 'regressed', why: j.ok === true ? 'ok' : 'regressed', rows: rows, regRows: regRows, judge: j, snapshot: snap, text: text };
    }
    /* ---------------- ⑤ 报告（确定性文本） ---------------- */
    function reportSection(parts) {
        var gold = parts.gold || {}, score = parts.score || {}, routes = parts.routes || {}, gate = parts.gate || {};
        var lines = [];
        lines.push('召回评测台报告（L30-FA1，VERSION ' + VERSION + '）');
        lines.push('[金标] ' + textOf(gold.text));
        lines.push('[计分] ' + textOf(score.text));
        lines.push('[逐路] ' + textOf(routes.text));
        lines.push('[回归] ' + textOf(gate.text));
        lines.push('[口径] 金标集与发布基线都是**数据不是代码**：增删组只改 data/*.json，不改判据。');
        lines.push('[边界] 这个读数只代表随包的这套金标（30 组 / 六类 / k=5），不代表玩家记忆里的召回质量；'
            + '尺子只有 lex（精确子串）与 ngram（字符二元余弦）两路，没有向量语义 —— 写别的路名不会得到读数。');
        lines.push('[分工] Q1「召回质量」是闭环（这一轮答错了什么 / 错答簿 / 记基线），本页是评测台（这版代码有没有退步）；两页读的不是同一份数据。');
        return { text: lines.join('\n') };
    }
    /* ---------------- 视图 ---------------- */
    function buildView(env) {
        var B = benchOf();
        var files = filesOf(env);
        var gold = goldSection(files);
        var set = gold.set;
        var k = set && numOrNull(set.k) !== null && numOrNull(set.k) > 0 ? Number(set.k) : 5;
        var score = set ? scoreSection(set, k) : { state: 'unknown', why: 'no-set', run: null, rows: [], text: '没有金标集，跑不出分（不是 0 分）。' };
        var routes = (set && score.state === 'ok') ? routeSection(set, k)
            : { state: 'unknown', why: 'no-score', rows: [], refused: [], text: '没有可跑的分，逐路表没有分母。' };
        var gate = gateSection(score.run, files && files.baseline);
        var report = reportSection({ gold: gold, score: score, routes: routes, gate: gate });

        var blockers = [];
        var warnings = [];
        if (!B) blockers.push('bench-kernel-absent');
        if (!files) blockers.push('files-not-loaded');
        else if (files.face === 'absent') blockers.push('files-unreachable');
        if (gold.state === 'empty') blockers.push('set-empty');
        if (score.state === 'error') blockers.push('score-threw');
        if (gate.state === 'unknown') warnings.push('gate-unknown:' + textOf(gate.why));
        if (gate.state === 'regressed') warnings.push('gate-regressed');
        if (routes.state === 'ok' && routes.verdict === 'fusion-equals-single') warnings.push('fusion-equals-single');
        if (listOf(routes.refused).length) warnings.push('route-refused:' + listOf(routes.refused).join(','));

        var face;
        if (!B) face = 'absent';
        else if (gold.state === 'error' || score.state === 'error') face = 'error';
        else if (gold.state === 'empty') face = 'empty';
        else if (gold.state !== 'ok') face = 'absent';
        else if (gate.state === 'regressed') face = 'error';
        else face = 'ok';

        var summary = {
            setVersion: textOf(set && set.version),
            setCount: set ? String(listOf(set.items).length) : '',
            multiGold: gold.summary ? String(gold.summary.multiGold) : '',
            recallAtK: score.state === 'ok' ? fmt(score.run.metrics.recallAtK) : '',
            mrr: score.state === 'ok' ? fmt(score.run.metrics.mrr) : '',
            falseRecall: score.state === 'ok' ? fmt(score.run.metrics.falseRecall) : '',
            routeVerdict: textOf(routes.verdict),
            gate: textOf(gate.state),
            filesSource: files ? textOf(files.source) : 'none'
        };
        var text = '召回评测台：金标 ' + (summary.setCount || '未载入') + ' 组'
            + '，Recall@' + k + '=' + (summary.recallAtK || '未量')
            + '，逐路判决 ' + (summary.routeVerdict || '未量')
            + '，回归闸 ' + (summary.gate || '未量') + '。'
            + (blockers.length ? '待办：' + blockers.join('、') + '。' : '六项齐备。')
            + (warnings.length ? '提醒：' + warnings.join('；') + '。' : '');

        var view = {
            face: face, reason: blockers.length ? 'blocked' : 'ok',
            summary: summary, sections: { gold: gold, score: score, routes: routes, gate: gate, report: report },
            blockers: blockers, warnings: warnings, text: text
        };
        view.exportText_ = exportText(view);
        return view;
    }
    /** 确定性导出：不含时间戳、不含盘上路径；同一读数两次导出逐字节相同。 */
    function exportText(view) {
        var v = objOf(view) || {};
        var s = objOf(v.sections) || {};
        var out = [textOf(objOf(s.report) && s.report.text)];
        if (LEAK.test(out[0])) return '（导出被拦下：文本里出现了盘上路径或对象串，宁可不出也不泄路径。）';
        return out[0];
    }
    var PAGES = {
        Q49: {
            id: 'Q49',
            title: '召回评测台',
            plan: 'L30-FA1',
            engine: { global: 'LonShaRecallQualityBench', part: 'runSet', file: 'recall-quality-bench.js' },
            read: function (env) {
                var kit = env.kit;
                var view = buildView(env);
                var s0 = view.sections;
                /* 内核不在装载面：这是真的「这块能力没有」，给 blank 是对的（没有按钮能修复它）。 */
                if (!benchOf() || !gateOf()) {
                    return kit.blank('absent', this.title,
                        '评测台要的两个内核不在装载面（recall-quality-bench.js / recall-quality-gate.js）：'
                        + '分数与回归都算不出来（不是 0 分、不是没有回归）。',
                        ['Q1「召回质量」是闭环（这一轮答错了什么），本页是评测台（这版代码有没有退步）：两页读的不是同一份数据。']);
                }
                if (view.face === 'empty') {
                    return kit.blank('empty', this.title, textOf(s0.gold.text));
                }
                /* 取数/解析抛错（不是「闸红了」）才给 error blank：读者要去的是报错，不是按钮。 */
                if (view.face === 'error' && s0.gate.state !== 'regressed') {
                    return kit.blank('error', this.title, view.text, view.warnings);
                }
                /* 其余所有状态都出**完整页**：未载入 / 取不到 / 闸红了 都需要把按钮（载入、落盘）留给玩家。
                 *   这是本页唯一偏离「非 ok 就 blank」的地方，理由写在这里：blank 不带 actions，
                 *   而「未载入」这一态的处置恰好只有一个 —— 点「载入评测文件」。
                 *   四态仍然分开：kpi 第一格与 notes 第一句都直说当前是哪一态。 */
                var s = s0;
                var scoreRows = listOf(s.score.rows).map(function (r) {
                    return { id: r.id, category: r.category, hit: r.hit, rank: r.rank, top: r.top };
                });
                var missRows = listOf(s.score.misses).map(function (x) {
                    return { id: textOf(x.id), category: textOf(x.category), why: textOf(x.why) };
                });
                var noteHead;
                if (view.face === 'ok') noteHead = textOf(view.text);
                else if (s0.gate.state === 'regressed') noteHead = '【回归闸红了】' + textOf(s0.gate.text);
                else noteHead = '【本页此刻不是 ok】' + textOf(s0.gold.text);
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '金标组数', value: view.summary.setCount || '未载入' },
                        { label: 'Recall@' + (s.score.run ? s.score.run.k : 5), value: view.summary.recallAtK || '未量' },
                        { label: 'MRR', value: view.summary.mrr || '未量' },
                        { label: '误召回', value: view.summary.falseRecall || '未量' },
                        { label: '逐路', value: view.summary.routeVerdict || '未量' },
                        { label: '回归闸', value: view.summary.gate || '未量' }
                    ],
                    sections: [
                        { kind: 'note', title: '当前状态', text: noteHead },
                        { kind: 'note', title: '金标集', text: s.gold.text },
                        { kind: 'table', title: '金标集分类分布', columns: [{ key: 'key', label: '类别' }, { key: 'value', label: '组数' }], rows: s.gold.rows, emptyText: '（集子里还没有分类）' },
                        { kind: 'note', title: '计分', text: s.score.text },
                        { kind: 'table', title: '逐组读数', columns: [{ key: 'id', label: '组' }, { key: 'category', label: '类' }, { key: 'hit', label: '命中' }, { key: 'rank', label: '名次' }, { key: 'top', label: '前 k' }], rows: scoreRows, emptyText: '（没有可跑的组）' },
                        { kind: 'table', title: '未命中归因（理由取自金标集自己写的 why）', columns: [{ key: 'id', label: '组' }, { key: 'category', label: '类' }, { key: 'why', label: '为什么该被召回' }], rows: missRows, emptyText: '（这套金标全部命中）' },
                        { kind: 'note', title: '逐路表', text: s.routes.text },
                        { kind: 'table', title: '逐路消融', columns: [{ key: 'route', label: '路' }, { key: 'alone', label: '只开它' }, { key: 'cost', label: '去掉它掉多少' }, { key: 'verdict', label: '判决' }], rows: s.routes.rows, emptyText: '（没有可跑的路）' },
                        { kind: 'note', title: '回归闸', text: s.gate.text },
                        { kind: 'table', title: '与发布基线对表', columns: [{ key: 'metric', label: '指标' }, { key: 'baseline', label: '基线' }, { key: 'now', label: '本轮' }, { key: 'delta', label: '差' }], rows: s.gate.rows, emptyText: '（没有基线：判不了回归）' },
                        { kind: 'note', title: '报告', text: s.report.text }
                    ],
                    notes: [noteHead].concat(view.warnings).filter(function (x) { return !!x; }),
                    actions: [
                        { id: 'load-files', act: 'load-files', label: '载入评测文件（随包金标 + 发布基线）' },
                        { id: 'save-report', act: 'save-report', label: '把这份报告落盘' },
                        { id: 'save-snapshot', act: 'save-snapshot', label: '把本轮快照记成基线（这条聊天）' }
                    ]
                });
            },
            run: function (plugin, actId, value) {
                var o = objOf(value) || {};
                var env = { plugin: plugin, fetchText: o.fetchText };
                if (actId === 'load-files') {
                    return loadFiles(env).then(function (state) {
                        return { ok: state.face === 'ok', persisted: false, reason: state.face, face: state.face, fail: state.fail, files: state };
                    }, function (e) {
                        return { ok: false, persisted: false, reason: 'load-threw:' + textOf(e && e.message) };
                    });
                }
                var S = storeOf();
                if (!S) return Promise.resolve({ ok: false, persisted: false, reason: 'store-absent' });
                if (!plugin) return Promise.resolve({ ok: false, persisted: false, reason: 'plugin-absent' });
                var view = buildView(env);
                if (view.face !== 'ok') return Promise.resolve({ ok: false, persisted: false, reason: 'view-' + view.face, blockers: view.blockers });
                var ex = view.exportText_;
                if (LEAK.test(ex)) return Promise.resolve({ ok: false, persisted: false, reason: 'path-leak' });
                if (actId === 'save-report') {
                    return Promise.resolve(S.write(plugin, 'Q49', {
                        report: { at: Date.now(), bytes: ex.length, recallAtK: view.summary.recallAtK, gate: view.summary.gate, text: ex }
                    })).then(function (w) {
                        return { ok: !!w.ok, persisted: !!w.persisted, bytes: ex.length, write: w };
                    });
                }
                if (actId === 'save-snapshot') {
                    return Promise.resolve(S.write(plugin, 'Q49', {
                        snapshot: { at: Date.now(), setVersion: view.summary.setVersion, snapshot: view.sections.gate.snapshot || null }
                    })).then(function (w) {
                        return { ok: !!w.ok, persisted: !!w.persisted, gate: view.summary.gate, write: w };
                    });
                }
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };

    return Object.freeze({
        VERSION: VERSION,
        SET_FILE: SET_FILE,
        BASE_FILE: BASE_FILE,
        buildView: buildView,
        filesOf: filesOf,
        loadFiles: loadFiles,
        goldSection: goldSection,
        scoreSection: scoreSection,
        routeSection: routeSection,
        gateSection: gateSection,
        reportSection: reportSection,
        exportText: exportText,
        PAGES: PAGES
    });
});
