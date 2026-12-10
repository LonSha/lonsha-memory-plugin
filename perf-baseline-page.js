/* ============================================================
 * perf-baseline-page.js - L29-BA13 性能基线页
 *
 * 【治的欠债】perf-regression-gate 有 measure / verdict / 1.5x 门，
 *   但玩家与维护者看不到：这次量了哪几项、中位数多少、p95 多少、
 *   哪一项超了 1.5x、哪一项基线里压根没登记、这段时间是变快还是变慢。
 *
 * 【四条纪律】
 *   (1) 分位只从原始样本算：没给 samples 就把 p95 记「未量」，
 *       绝不用中位数冒充 p95（那是把最慢的那 5% 藏起来）。
 *   (2) 判据只走内核 verdict：倍数、绝对毫秒地板、unmeasured 由内核定，
 *       页面不自己写 1.5 或 1.0 这两个数。
 *   (3) 基线缺项不算通过：内核判 unmeasured 的项在这页面上列红并点名。
 *   (4) 趋势要先有历史：只给一次读数就说「上升/下降」是编。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaPerfBaselinePage = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    var VERSION = '1.0.0-l29ba13';
    var MIN_SAMPLES = 3;
    var TREND_FLOOR = 0.05;

    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v == null ? '' : String(v); }
    function numOf(v) {
        if (v === null || v === undefined || v === '') return null;
        var n = Number(v);
        return isFinite(n) ? n : null;
    }
    function round3(v) { return Math.round(v * 1000) / 1000; }
    function globalOf(name) {
        try {
            if (typeof globalThis !== 'undefined' && globalThis[name]) return globalThis[name];
            if (typeof window !== 'undefined' && window[name]) return window[name];
        } catch (e) { /* 缺席 */ }
        return null;
    }
    function sourceOf(plugin) {
        var eng = plugin && objOf(plugin.engine);
        return eng ? objOf(eng.perf) : null;
    }
    function gateOf(src) { return objOf(src && src.gate) || globalOf('LonShaPerfRegressionGate'); }
    function storeOf() { return globalOf('LonShaPlayerFacesStore'); }

    /** 分位：nearest-rank，1..99；空集或非数返回 null。 */
    function percentile(samples, p) {
        var v = listOf(samples).map(numOf).filter(function (x) { return x !== null; }).sort(function (a, b) { return a - b; });
        if (!v.length) return null;
        var q = numOf(p);
        if (q === null || q <= 0 || q > 100) return null;
        var idx = Math.ceil((q / 100) * v.length) - 1;
        if (idx < 0) idx = 0;
        return v[idx];
    }

    /* ---------------- 1) 中位数采样 ---------------- */
    function sampleSection(gate, probes, reps) {
        if (!gate || typeof gate.measure !== 'function') {
            return { face: 'error', rows: [], text: '没有性能内核（measure 缺席）：量不了，不冒充量过。', readings: {}, meta: {} };
        }
        var names = Object.keys(objOf(probes) || {});
        if (!names.length) {
            return { face: 'empty', rows: [], text: '没给探针：没有可量的对象（不是「每一项都快」）。', readings: {}, meta: {} };
        }
        var n = numOf(reps);
        var m = gate.measure(probes, { reps: n === null ? 5 : n });
        var readings = objOf(m && m.readings) || {};
        var meta = objOf(m && m.meta) || {};
        var skipped = listOf(meta.skipped);
        var rows = names.map(function (name) {
            var ms = numOf(readings[name]);
            var skip = skipped.filter(function (s) { return textOf(s && s.name) === name; })[0];
            return {
                name: name,
                ms: ms === null ? '未量' : round3(ms),
                state: skip ? ('跳过：' + textOf(skip.why)) : (ms === null ? '未产出读数' : '中位数')
            };
        });
        var face = 'ok';
        var why = '';
        if (!Object.keys(readings).length) { face = 'error'; why = '所有探针都没产出读数：这次采样无效。'; }
        else if (skipped.length) { face = 'partial'; why = '有 ' + skipped.length + ' 个探针被跳过（抛错或不是函数），读数不完整。'; }
        return {
            face: face, rows: rows, text: why, readings: readings,
            meta: { reps: numOf(meta.reps), measured: numOf(meta.measured), skipped: skipped, basis: textOf(meta.basis) }
        };
    }

    /* ---------------- 2) 分位读数 ---------------- */
    function percentileSection(samples, readings) {
        var sets = objOf(samples);
        if (!sets) {
            return { face: 'absent', rows: [], text: '没给原始样本：分位读不出（不拿中位数冒充 p95）。' };
        }
        var names = Object.keys(sets);
        if (!names.length) {
            return { face: 'empty', rows: [], text: '样本是空的：分位读不出（不是「没有慢请求」）。' };
        }
        var rows = names.map(function (name) {
            var s = listOf(sets[name]).map(numOf).filter(function (x) { return x !== null; });
            var p50 = percentile(s, 50);
            var p95 = percentile(s, 95);
            var max = s.length ? s.slice().sort(function (a, b) { return a - b; })[s.length - 1] : null;
            var spread = (p50 !== null && p50 > 0 && p95 !== null) ? round3(p95 / p50) : null;
            return {
                name: name, samples: s.length,
                p50: p50 === null ? '未量' : round3(p50),
                p95: p95 === null ? '未量' : round3(p95),
                max: max === null ? '未量' : round3(max),
                spread: spread === null ? '未量' : (spread + 'x'),
                state: s.length < MIN_SAMPLES ? ('样本不足（' + s.length + '/' + MIN_SAMPLES + '）') : '可读'
            };
        });
        var thin = rows.filter(function (r) { return r.samples < MIN_SAMPLES; }).map(function (r) { return r.name; });
        var face = thin.length === rows.length ? 'partial' : 'ok';
        return {
            face: face, rows: rows,
            text: thin.length ? ('这些项样本太少（少于 ' + MIN_SAMPLES + ' 次），分位只能当参考：' + thin.join('、') + '。') : '',
            thin: thin
        };
    }

    /* ---------------- 3) 1.5x 判定 ---------------- */
    function gateSection(gate, readings, baseline, opts) {
        var emptySummary = { total: null, ok: null, regressed: null, improved: null, unmeasured: null, factor: null, floorMs: null, pass: false };
        if (!gate || typeof gate.verdict !== 'function') {
            return { face: 'error', rows: [], text: '没有性能内核（verdict 缺席）：判不了回归。', verdict: null, summary: emptySummary, missing: [], regressedItems: [] };
        }
        var names = Object.keys(objOf(readings) || {});
        if (!names.length) {
            return { face: 'empty', rows: [], text: '本次没有任何读数：判不了回归（不是「没有回归」）。', verdict: null, summary: emptySummary, missing: [], regressedItems: [] };
        }
        var o = objOf(opts) || {};
        var v = gate.verdict(readings, objOf(baseline) || {}, {
            factor: numOf(o.factor) === null ? undefined : numOf(o.factor),
            floorMs: numOf(o.floorMs) === null ? undefined : numOf(o.floorMs),
            improveFactor: numOf(o.improveFactor) === null ? undefined : numOf(o.improveFactor)
        });
        var rows = listOf(v && v.rows).map(function (r) {
            return {
                name: textOf(r.name),
                now: numOf(r.now) === null ? '未量' : round3(r.now),
                base: numOf(r.base) === null ? '未登记' : round3(r.base),
                ratio: numOf(r.ratio) === null ? '未量' : (numOf(r.ratio) + 'x'),
                face: textOf(r.face),
                why: textOf(r.why)
            };
        });
        var s = objOf(v && v.summary) || {};
        var miss = listOf(v && v.rows).filter(function (r) { return textOf(r.face) === 'unmeasured'; }).map(function (r) { return textOf(r.name); });
        var bad = listOf(v && v.rows).filter(function (r) { return textOf(r.face) === 'regressed'; }).map(function (r) { return textOf(r.name); });
        var face = 'ok';
        var why = '';
        if (bad.length) { face = 'error'; why = '这些项超过 ' + textOf(s.factor) + 'x 且超过 ' + textOf(s.floorMs) + 'ms 地板：' + bad.join('、') + '。'; }
        else if (miss.length) { face = 'error'; why = '这些项基线里没登记（判 unmeasured，不算通过）：' + miss.join('、') + '。'; }
        return {
            face: face, rows: rows, text: why, verdict: v,
            summary: { total: numOf(s.total), ok: numOf(s.ok), regressed: numOf(s.regressed), improved: numOf(s.improved), unmeasured: numOf(s.unmeasured), factor: numOf(s.factor), floorMs: numOf(s.floorMs), pass: s.pass === true },
            missing: miss, regressedItems: bad
        };
    }

    /* ---------------- 4) 趋势 ---------------- */
    function trendSection(history) {
        var h = listOf(history);
        if (!h.length) {
            return { face: 'absent', rows: [], text: '没有历史读数：趋势读不出（一次读数不是趋势）。' };
        }
        var last = objOf(h[h.length - 1]) || {};
        var prev = h.length > 1 ? (objOf(h[h.length - 2]) || {}) : null;
        var cur = objOf(last.p95) || objOf(last.readings) || {};
        var old = prev ? (objOf(prev.p95) || objOf(prev.readings) || {}) : {};
        var names = Object.keys(cur);
        if (!names.length) {
            return { face: 'empty', rows: [], text: '最近一条历史里没有读数：趋势读不出。' };
        }
        var rows = names.map(function (name) {
            var c = numOf(cur[name]);
            var b = prev ? numOf(old[name]) : null;
            var delta = (b === null || c === null || b <= 0) ? null : (c - b);
            var state = '首条';
            var dir = '无对照';
            if (delta !== null) {
                if (c > b * (1 + TREND_FLOOR)) { state = '变慢'; dir = '上升'; }
                else if (c < b * (1 - TREND_FLOOR)) { state = '变快'; dir = '下降'; }
                else { state = '持平'; dir = '持平'; }
            }
            return {
                name: name,
                now: c === null ? '未量' : round3(c),
                prev: b === null ? '无' : round3(b),
                delta: delta === null ? '未量' : round3(delta),
                state: state, dir: dir
            };
        });
        return {
            face: prev ? 'ok' : 'partial',
            rows: rows,
            text: prev ? '' : '只有一条历史：只能列现值，判不了「变快还是变慢」。',
            points: h.length,
            slow: rows.filter(function (r) { return r.state === '变慢'; }).map(function (r) { return r.name; })
        };
    }

    /* ---------------- 汇总 ---------------- */
    function buildView(plugin) {
        var src = sourceOf(plugin);
        if (!src) {
            return { face: 'absent', reason: 'source-absent', sections: {}, text: '宿主没给性能源（engine.perf）：量不了，不冒充「跑得快」。', summary: {} };
        }
        var gate = gateOf(src);
        var sample = sampleSection(gate, src.probes, src.reps);
        if (sample.face === 'empty') {
            return { face: 'absent', reason: 'no-probes', sections: { sample: sample }, text: sample.text, summary: { measured: 0, blockers: ['no-probes'] } };
        }
        if (sample.face === 'error') {
            return { face: 'error', reason: 'sample-failed', sections: { sample: sample }, text: sample.text, summary: { measured: 0, blockers: ['sample'] } };
        }
        var pct = percentileSection(src.samples, sample.readings);
        var gateSec = gateSection(gate, sample.readings, src.baseline, src.opts);
        /* 趋势历史优先用宿主交进来的；没交就读本页已落盘的那份（读不到才算没有历史）。 */
        var hist = listOf(src.history);
        if (!hist.length) {
            var S = storeOf();
            var rec = S ? S.read(plugin, 'Q13') : null;
            hist = listOf(rec && rec.trend);
        }
        var trend = trendSection(hist);
        var p95 = {};
        listOf(pct.rows).forEach(function (r) { if (typeof r.p95 === 'number') p95[r.name] = r.p95; });
        var blockers = [];
        if (sample.face === 'error') blockers.push('sample');
        if (sample.face === 'partial') blockers.push('skipped:' + listOf(sample.meta.skipped).length);
        if (gateSec.face === 'error') blockers.push(gateSec.regressedItems.length ? ('regressed:' + gateSec.regressedItems.join(',')) : ('unmeasured:' + gateSec.missing.join(',')));
        if (listOf(pct.thin).length) blockers.push('thin:' + listOf(pct.thin).length);
        var summary = {
            probes: Object.keys(objOf(src.probes) || {}).length,
            measured: numOf(sample.meta.measured),
            skipped: listOf(sample.meta.skipped).length,
            reps: numOf(sample.meta.reps),
            p50: listOf(pct.rows).map(function (r) { return r.p50; }),
            p95: p95,
            thin: listOf(pct.thin).length,
            pass: gateSec.summary.pass === true,
            regressed: numOf(gateSec.summary.regressed),
            unmeasured: numOf(gateSec.summary.unmeasured),
            factor: numOf(gateSec.summary.factor),
            floorMs: numOf(gateSec.summary.floorMs),
            trendPoints: numOf(trend.points) || 0,
            slow: listOf(trend.slow),
            blockers: blockers
        };
        var lines = [];
        lines.push('采样 ' + textOf(summary.reps) + ' 次，产出 ' + textOf(summary.measured) + ' 项中位数，跳过 ' + summary.skipped + ' 项。');
        lines.push('分位：' + (listOf(pct.rows).length ? listOf(pct.rows).map(function (r) { return r.name + ' p50=' + r.p50 + ' p95=' + r.p95; }).join('；') : '未给原始样本。'));
        lines.push('回归门：' + (summary.pass ? '通过' : '未通过') + '（' + textOf(summary.factor) + 'x / ' + textOf(summary.floorMs) + 'ms 地板；回归 ' + textOf(summary.regressed) + ' 项，基线缺项 ' + textOf(summary.unmeasured) + ' 项）。');
        lines.push('趋势：' + (summary.trendPoints ? (summary.trendPoints + ' 个采样点') : '没有历史') + (summary.slow.length ? ('，变慢：' + summary.slow.join('、')) : '') + '。');
        return {
            face: 'ok', reason: '',
            sections: { sample: sample, percentiles: pct, gate: gateSec, trend: trend },
            summary: summary, text: lines.join('\n')
        };
    }

    var PAGES = {
        Q13: {
            id: 'Q13',
            title: '性能基线',
            plan: 'L29-BA13',
            engine: { global: 'LonShaPerfBaselinePage', part: 'buildView', file: 'perf-baseline-page.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：量不了性能（不是「没有问题」）。');
                var view = buildView(env.plugin);
                var s = view.sections;
                if (view.face !== 'ok') return kit.blank(view.face === 'error' ? 'error' : 'absent', this.title, view.text);
                var gateRows = [{
                    metric: '倍数线', value: textOf(view.summary.factor) + 'x'
                }, {
                    metric: '噪声地板', value: textOf(view.summary.floorMs) + 'ms'
                }, {
                    metric: '回归项', value: view.summary.regressed
                }, {
                    metric: '基线缺项', value: view.summary.unmeasured
                }, {
                    metric: '判定', value: view.summary.pass ? '通过' : '未通过'
                }];
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '采样项', value: view.summary.measured === null ? '未量' : view.summary.measured },
                        { label: '回归项', value: view.summary.regressed === null ? '未量' : view.summary.regressed },
                        { label: '基线缺项', value: view.summary.unmeasured === null ? '未量' : view.summary.unmeasured },
                        { label: '趋势点', value: view.summary.trendPoints }
                    ],
                    sections: [
                        { kind: 'table', title: '中位数采样', columns: [{ key: 'name', label: '探针' }, { key: 'ms', label: '中位数(ms)' }, { key: 'state', label: '状态' }], rows: s.sample.rows, emptyText: s.sample.text || '没有采样读数。' },
                        { kind: 'table', title: '分位读数', columns: [{ key: 'name', label: '项' }, { key: 'samples', label: '样本' }, { key: 'p50', label: 'p50' }, { key: 'p95', label: 'p95' }, { key: 'max', label: 'max' }, { key: 'spread', label: 'p95/p50' }, { key: 'state', label: '状态' }], rows: s.percentiles.rows, emptyText: s.percentiles.text || '没有分位读数。' },
                        { kind: 'table', title: '回归判定', columns: [{ key: 'name', label: '项' }, { key: 'now', label: '现值' }, { key: 'base', label: '基线' }, { key: 'ratio', label: '比值' }, { key: 'face', label: '判定' }, { key: 'why', label: '原因' }], rows: s.gate.rows, emptyText: s.gate.text || '没有判定读数。' },
                        { kind: 'table', title: '门读数', columns: [{ key: 'metric', label: '项' }, { key: 'value', label: '值' }], rows: gateRows, emptyText: '没有门读数。' },
                        { kind: 'table', title: '趋势', columns: [{ key: 'name', label: '项' }, { key: 'now', label: '本次' }, { key: 'prev', label: '上次' }, { key: 'delta', label: '差' }, { key: 'state', label: '判定' }], rows: s.trend.rows, emptyText: s.trend.text || '没有历史读数。' }
                    ],
                    notes: view.text.split('\n'),
                    actions: [
                        { id: 'save-report', label: '落盘本次性能读数' },
                        { id: 'save-trend', label: '把 p95 追加到趋势历史' }
                    ]
                });
            },
            run: function (plugin, actId) {
                var S = storeOf();
                if (!S) return Promise.resolve({ ok: false, persisted: false, reason: 'store-absent' });
                if (!plugin) return Promise.resolve({ ok: false, persisted: false, reason: 'plugin-absent' });
                if (!sourceOf(plugin)) return Promise.resolve({ ok: false, persisted: false, reason: 'source-absent' });
                var view = buildView(plugin);
                if (view.face !== 'ok') return Promise.resolve({ ok: false, persisted: false, reason: 'view-not-ok' });
                if (actId === 'save-report') {
                    return Promise.resolve(S.write(plugin, 'Q13', {
                        report: {
                            at: Date.now(),
                            reps: view.summary.reps,
                            measured: view.summary.measured,
                            skipped: view.summary.skipped,
                            p95: JSON.parse(JSON.stringify(view.summary.p95)),
                            pass: view.summary.pass,
                            regressed: view.summary.regressed,
                            unmeasured: view.summary.unmeasured,
                            factor: view.summary.factor,
                            floorMs: view.summary.floorMs,
                            blockers: listOf(view.summary.blockers).slice()
                        }
                    })).then(function (w) {
                        return { ok: !!w.ok, persisted: !!w.persisted, measured: view.summary.measured, pass: view.summary.pass, write: w };
                    });
                }
                if (actId === 'save-trend') {
                    var p95 = view.summary.p95;
                    if (!Object.keys(objOf(p95) || {}).length) {
                        return Promise.resolve({ ok: false, persisted: false, reason: 'no-percentile' });
                    }
                    var prevRec = S.read(plugin, 'Q13') || {};
                    var prevTrend = listOf(prevRec.trend);
                    var at = Date.now();
                    if (prevTrend.length) {
                        var lastAt = numOf(prevTrend[prevTrend.length - 1] && prevTrend[prevTrend.length - 1].at);
                        if (lastAt !== null && at <= lastAt) at = lastAt + 1;
                    }
                    return Promise.resolve(S.writeAndRecord(plugin, 'Q13', 'trend', { at: at, p95: p95 }, { keyField: 'at' })).then(function (w) {
                        return { ok: !!w.ok, persisted: !!w.persisted, points: Object.keys(p95).length, write: w };
                    });
                }
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };
    return Object.freeze({
        VERSION: VERSION, buildView: buildView, percentile: percentile,
        sampleSection: sampleSection, percentileSection: percentileSection,
        gateSection: gateSection, trendSection: trendSection, PAGES: PAGES
    });
});