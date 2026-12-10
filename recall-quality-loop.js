/* ============================================================
 * recall-quality-loop.js - [L29-BA1] 召回质量闭环（六件成对）
 * ------------------------------------------------------------
 * 本包不实现第二份召回算法，只把 recall-gold-bench.js 已有的
 * 跑分/归因/对比结果接成一条闭环：
 *   1) 失败归因    attributeReport() 把每个失败案归到具体原因与路线
 *   2) 逐路排名    routeTable() 汇总每路 in/merged/unique
 *   3) 金标基线    baselineOf() / diffBaseline()
 *   4) 参数对比    compareRuns()
 *   5) 错答样本簿  appendWrong() + player-faces-store 落盘
 *   6) 回归报告    reportText()
 *
 * 纪律：
 *   - 指标缺量记 null，不记 0；
 *   - 归因只报能证实的（该路是否进前 k、是否根本没捞到），不猜；
 *   - 页面读数一律来自这里，页面不自己再算一遍。
 * ============================================================ */
(function (root, factory) {
    var api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (typeof window !== 'undefined') window.LonShaRecallQualityLoop = api;
    if (typeof globalThis !== 'undefined') globalThis.LonShaRecallQualityLoop = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
    'use strict';
    var VERSION = '1.0.0';
    function objOf(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v === null || v === undefined ? '' : String(v); }
    function idOf(v) { return textOf(objOf(v) ? v.id : v).trim(); }
    function numOf(v) { if (v === null || v === undefined || v === '') return null; var n = Number(v); return isFinite(n) ? n : null; }
    function round4(v) { return v === null || v === undefined ? null : Math.round(Number(v) * 10000) / 10000; }

    /* ---------- 1) 失败归因 ---------- */
    /**
     * 单案归因：返回 null 表示这条案子没失败（或只查 forbid 且未命中 forbid）。
     * reason 只在这四种里：leaked-forbid / missed-by-all / ranked-low / partial-recall。
     */
    function attributeCase(c, k) {
        var cs = objOf(c) ? c : {};
        if (textOf(cs.face) && textOf(cs.face) !== 'ok') {
            return { caseId: textOf(cs.caseId), reason: textOf(cs.reason) || 'case-not-run', route: '' };
        }
        var ranked = listOf(cs.ranked).map(idOf).filter(Boolean);
        var expect = listOf(cs.expect).map(idOf).filter(Boolean);
        var forbid = listOf(cs.forbid).map(idOf).filter(Boolean);
        var top = ranked.slice(0, Math.max(1, numOf(k) || 5));
        var leaked = top.filter(function (x) { return forbid.indexOf(x) >= 0; });
        if (leaked.length) {
            return { caseId: textOf(cs.caseId), reason: 'leaked-forbid', route: '', leaked: leaked };
        }
        if (!expect.length) return null;
        var hitTop = top.filter(function (x) { return expect.indexOf(x) >= 0; });
        if (hitTop.length === expect.length) return null;
        var hitAny = ranked.filter(function (x) { return expect.indexOf(x) >= 0; });
        var route = '';
        listOf(cs.routes).forEach(function (r) {
            if (route) return;
            var tops = listOf(r && r.top).map(idOf);
            if (tops.some(function (x) { return expect.indexOf(x) >= 0; })) route = textOf(r.name);
        });
        if (!hitAny.length) return { caseId: textOf(cs.caseId), reason: 'missed-by-all', route: '' };
        if (hitTop.length) return { caseId: textOf(cs.caseId), reason: 'partial-recall', route: route, hit: hitTop };
        return { caseId: textOf(cs.caseId), reason: 'ranked-low', route: route, rank: ranked.indexOf(hitAny[0]) + 1 };
    }
    function attributeReport(run, k) {
        var cases = listOf(run && run.cases);
        var out = [];
        cases.forEach(function (c) {
            var a = attributeCase(c, k);
            if (a) out.push(a);
        });
        return out;
    }

    /* ---------- 2) 逐路排名 ---------- */
    function routeTable(run) {
        var rows = listOf(run && run.routes).map(function (r) {
            var x = objOf(r) ? r : {};
            return {
                name: textOf(x.name) || '(未命名)',
                in: numOf(x.in),
                merged: numOf(x.merged),
                unique: numOf(x.unique),
                contributed: (numOf(x.unique) || 0) > 0
            };
        });
        if (rows.length) return rows;
        var agg = {};
        listOf(run && run.cases).forEach(function (c) {
            listOf(c && c.routes).forEach(function (r) {
                var name = textOf(r && r.name) || '(未命名)';
                if (!agg[name]) agg[name] = { name: name, in: 0, merged: 0, unique: 0, contributed: false };
                agg[name].in += numOf(r.in) || 0;
                agg[name].merged += numOf(r.merged) || 0;
                agg[name].unique += numOf(r.unique) || 0;
                if ((numOf(r.unique) || 0) > 0) agg[name].contributed = true;
            });
        });
        return Object.keys(agg).map(function (k2) { return agg[k2]; });
    }

    /* ---------- 3) 金标基线 ---------- */
    function baselineOf(report, at) {
        var r = objOf(report) ? report : {};
        return {
            v: 1,
            at: numOf(at) || Date.now(),
            metrics: objOf(r.metrics) ? JSON.parse(JSON.stringify(r.metrics)) : null,
            cases: numOf(r.summary && r.summary.cases),
            caseIds: listOf(r.caseIds).map(textOf)
        };
    }
    /**
     * 基线差分：只在两边都有同一指标时给 delta；缺量记 null 并把 verdict 记 unmeasured。
     * 缺基线不等于没退化，故 face 为 empty 时调用方必须显示「未量」而不是「通过」。
     */
    function diffBaseline(base, current) {
        var b = objOf(base) && objOf(base.metrics) ? base.metrics : null;
        var c = objOf(current) ? current : null;
        if (!b || !c) return { face: 'empty', reason: 'no-baseline', rows: [] };
        var keys = ['precision', 'recall', 'f1', 'mrr', 'ndcg'];
        var rows = keys.map(function (key) {
            var bv = numOf(b[key]);
            var cv = numOf(c[key]);
            var delta = (bv === null || cv === null) ? null : round4(cv - bv);
            var verdict = delta === null ? 'unmeasured' : (delta < -0.01 ? 'regressed' : (delta > 0.01 ? 'improved' : 'flat'));
            return { key: key, base: bv, now: cv, delta: delta, verdict: verdict };
        });
        var measured = rows.filter(function (x) { return x.verdict !== 'unmeasured'; });
        return {
            face: measured.length ? 'ok' : 'empty',
            reason: measured.length ? 'ok' : 'no-comparable-metric',
            rows: rows,
            regressed: rows.filter(function (x) { return x.verdict === 'regressed'; }).length,
            improved: rows.filter(function (x) { return x.verdict === 'improved'; }).length
        };
    }

    /* ---------- 4) 参数对比 ---------- */
    function compareRuns(a, b) {
        if (!objOf(a) || !objOf(b)) return { face: 'empty', reason: 'two-runs-required', rows: [] };
        var idsA = listOf(a.caseIds).map(textOf);
        var idsB = listOf(b.caseIds).map(textOf);
        if (idsA.length && idsB.length && JSON.stringify(idsA) !== JSON.stringify(idsB)) {
            return { face: 'incomparable', reason: 'different-corpus', rows: [] };
        }
        var ma = objOf(a.metrics) ? a.metrics : {};
        var mb = objOf(b.metrics) ? b.metrics : {};
        var keys = ['precision', 'recall', 'f1', 'mrr', 'ndcg'];
        var rows = keys.map(function (key) {
            var av = numOf(ma[key]);
            var bv = numOf(mb[key]);
            return {
                key: key, a: av, b: bv,
                delta: (av === null || bv === null) ? null : round4(bv - av),
                winner: (av === null || bv === null) ? 'unmeasured' : (bv > av ? 'b' : (bv < av ? 'a' : 'tie'))
            };
        });
        var scored = rows.filter(function (x) { return x.winner !== 'unmeasured'; });
        var bWins = scored.filter(function (x) { return x.winner === 'b'; }).length;
        var aWins = scored.filter(function (x) { return x.winner === 'a'; }).length;
        return {
            face: scored.length ? 'ok' : 'empty',
            rows: rows,
            winner: aWins === bWins ? 'tie' : (bWins > aWins ? 'b' : 'a'),
            params: { a: textOf(a.params || a.id), b: textOf(b.params || b.id) }
        };
    }

    /* ---------- 5) 错答样本簿 ---------- */
    function appendWrong(book, item, cap) {
        var list = listOf(book).slice();
        var it = objOf(item) ? item : {};
        var key = textOf(it.caseId).trim();
        if (key) {
            for (var i = list.length - 1; i >= 0; i -= 1) {
                if (textOf(list[i] && list[i].caseId).trim() === key) list.splice(i, 1);
            }
        }
        list.push({
            caseId: key,
            query: textOf(it.query),
            reason: textOf(it.reason),
            route: textOf(it.route),
            at: numOf(it.at) || Date.now()
        });
        var c = Math.max(1, numOf(cap) || 20);
        return list.length > c ? list.slice(list.length - c) : list;
    }

    /* ---------- 6) 回归报告 ---------- */
    function reportText(report) {
        var r = objOf(report) ? report : {};
        if (r.face === 'empty') return '还没有可判的跑分：没量过不等于没有回归。';
        var s = objOf(r.summary) ? r.summary : {};
        var lines = [];
        lines.push('用例 ' + textOf(s.cases) + ' 条，失败 ' + textOf(s.failed) + ' 条。');
        if (objOf(r.metrics)) {
            lines.push('P=' + textOf(r.metrics.precision) + ' R=' + textOf(r.metrics.recall)
                + ' F1=' + textOf(r.metrics.f1) + ' MRR=' + textOf(r.metrics.mrr));
        }
        var d = objOf(r.baselineDiff) ? r.baselineDiff : null;
        if (!d || d.face !== 'ok') lines.push('基线：未量（没有基线不等于通过）。');
        else lines.push('基线：回归 ' + textOf(d.regressed) + ' 项，改善 ' + textOf(d.improved) + ' 项。');
        var c = objOf(r.comparison) ? r.comparison : null;
        if (c && c.face === 'ok') lines.push('参数对比：' + textOf(c.params && c.params.a) + ' vs ' + textOf(c.params && c.params.b) + '，胜者 ' + textOf(c.winner) + '。');
        if (c && c.face === 'incomparable') lines.push('参数对比：语料不同，不可比（不硬给胜者）。');
        lines.push('错答簿：' + textOf(listOf(r.wrongBook).length) + ' 条。');
        return lines.join('\n');
    }

    /* ---------- 组合 ---------- */
    function buildReport(input, opts) {
        var src = objOf(input) ? input : {};
        var o = objOf(opts) ? opts : {};
        var k = Math.max(1, numOf(o.k) || 5);
        var runs = listOf(src.runs);
        if (!runs.length) {
            return { face: 'empty', reason: 'no-run', failures: [], routes: [], wrongBook: listOf(src.wrongBook), text: reportText({ face: 'empty' }) };
        }
        var last = objOf(runs[runs.length - 1]) ? runs[runs.length - 1] : {};
        var prev = runs.length > 1 && objOf(runs[runs.length - 2]) ? runs[runs.length - 2] : null;
        var failures = attributeReport(last, k);
        var routes = routeTable(last);
        var metrics = objOf(last.metrics) ? last.metrics : null;
        var baseDiff = metrics ? diffBaseline(src.baseline, metrics) : { face: 'empty', reason: 'no-metrics', rows: [] };
        var comparison = prev ? compareRuns(prev, last) : { face: 'empty', reason: 'single-run', rows: [] };
        var cases = listOf(last.cases);
        var summary = {
            cases: numOf(last.caseCount) === null ? cases.length : numOf(last.caseCount),
            failed: failures.length,
            passed: Math.max(0, (numOf(last.caseCount) === null ? cases.length : numOf(last.caseCount)) - failures.length)
        };
        var report = {
            face: 'ok',
            runId: textOf(last.id),
            at: numOf(last.at),
            params: last.params || null,
            metrics: metrics,
            caseIds: listOf(last.caseIds).length ? listOf(last.caseIds).map(textOf) : cases.map(function (c) { return textOf(c && c.caseId); }),
            summary: summary,
            failures: failures,
            routes: routes,
            baselineDiff: baseDiff,
            comparison: comparison,
            wrongBook: listOf(src.wrongBook),
            baseline: src.baseline || null
        };
        report.text = reportText(report);
        return report;
    }

    /* ---------- 页面 Q1 ---------- */
    function storeOf() {
        if (typeof window !== 'undefined' && window.LonShaPlayerFacesStore) return window.LonShaPlayerFacesStore;
        if (typeof globalThis !== 'undefined' && globalThis.LonShaPlayerFacesStore) return globalThis.LonShaPlayerFacesStore;
        return null;
    }
    function readSaved(plugin) {
        var S = storeOf();
        return (S && typeof S.read === 'function') ? S.read(plugin, 'Q1') : null;
    }
    function runsOf(plugin) {
        if (!plugin || !plugin.engine) return [];
        if (Array.isArray(plugin.engine.recallQualityRuns)) return plugin.engine.recallQualityRuns;
        if (Array.isArray(plugin.recallQualityRuns)) return plugin.recallQualityRuns;
        return [];
    }
    var PAGES = {
        Q1: {
            id: 'Q1',
            title: '召回质量',
            plan: 'L29-BA1',
            engine: { global: 'LonShaRecallQualityLoop', part: 'buildReport', file: 'recall-quality-loop.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到跑分（不是「没有失败」）。');
                var runs = runsOf(env.plugin);
                var saved = readSaved(env.plugin) || {};
                if (!runs.length) {
                    return kit.blank('empty', this.title,
                        saved.baseline ? '还没有本轮跑分：已有基线，但这一轮没量过。' : '还没有跑过金标集：没量过不等于召回没问题。');
                }
                var report = buildReport({ runs: runs, baseline: saved.baseline, wrongBook: saved.wrongBook }, { k: 5 });
                var diff = report.baselineDiff;
                var baseText = diff.face !== 'ok'
                    ? '未量'
                    : (diff.regressed ? '回归 ' + diff.regressed : '无回归');
                var failRows = report.failures.map(function (f) {
                    return { caseId: f.caseId, reason: f.reason, route: f.route || '（无独有命中）' };
                });
                var routeRows = report.routes.map(function (r) {
                    return { name: r.name, in: r.in, merged: r.merged, unique: r.unique, contributed: r.contributed ? '是' : '否' };
                });
                var wrongRows = report.wrongBook.map(function (w) {
                    return { caseId: w.caseId, reason: w.reason, route: w.route || '' };
                });
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '用例', value: report.summary.cases },
                        { label: '失败', value: report.summary.failed },
                        { label: 'F1', value: report.metrics && report.metrics.f1 !== null ? report.metrics.f1 : '未量' },
                        { label: '基线', value: baseText }
                    ],
                    sections: [
                        { kind: 'table', title: '失败归因', columns: [{ key: 'caseId', label: '用例' }, { key: 'reason', label: '原因' }, { key: 'route', label: '独有命中路线' }], rows: failRows, emptyText: '本轮没有失败案。' },
                        { kind: 'table', title: '逐路贡献', columns: [{ key: 'name', label: '路线' }, { key: 'in', label: '进池' }, { key: 'merged', label: '合入' }, { key: 'unique', label: '独有' }, { key: 'contributed', label: '有贡献' }], rows: routeRows, emptyText: '没有逐路读数。' },
                        { kind: 'table', title: '错答簿', columns: [{ key: 'caseId', label: '用例' }, { key: 'reason', label: '原因' }, { key: 'route', label: '路线' }], rows: wrongRows, emptyText: '还没有收过错答。' }
                    ],
                    notes: report.text.split('\n'),
                    actions: [
                        { id: 'baseline', label: '把本轮记为金标基线' },
                        { id: 'collect-wrong', label: '把首条失败收进错答簿' }
                    ]
                });
            },
            run: function (plugin, actId, value) {
                var S = storeOf();
                if (!S) return Promise.resolve({ ok: false, persisted: false, reason: 'store-absent' });
                if (!plugin) return Promise.resolve({ ok: false, persisted: false, reason: 'plugin-absent' });
                var saved = readSaved(plugin) || {};
                var runs = runsOf(plugin);
                if (!runs.length) return Promise.resolve({ ok: false, persisted: false, reason: 'no-run' });
                var report = buildReport({ runs: runs, baseline: saved.baseline, wrongBook: saved.wrongBook }, { k: 5 });
                if (actId === 'baseline') {
                    if (report.face !== 'ok') return Promise.resolve({ ok: false, persisted: false, reason: 'no-report' });
                    return S.write(plugin, 'Q1', { baseline: baselineOf(report) });
                }
                if (actId === 'collect-wrong') {
                    var first = report.failures[0];
                    if (!first) return Promise.resolve({ ok: false, persisted: false, reason: 'no-failure' });
                    var book = appendWrong(saved.wrongBook, first, 20);
                    return S.write(plugin, 'Q1', { wrongBook: book });
                }
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };

    return Object.freeze({
        VERSION: VERSION,
        buildReport: buildReport,
        attributeCase: attributeCase,
        attributeReport: attributeReport,
        routeTable: routeTable,
        baselineOf: baselineOf,
        diffBaseline: diffBaseline,
        compareRuns: compareRuns,
        appendWrong: appendWrong,
        reportText: reportText,
        PAGES: PAGES
    });
});