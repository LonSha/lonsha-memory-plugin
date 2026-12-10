/* ============================================================
 * perf-regression-gate.js - [L28-A13/A14] 性能取证扩面 + 回归门（棘轮）
 * ------------------------------------------------------------
 * 【为何要有它】
 *   tests/audit/perf_baseline.json 只有 **7 个读数**，且全是场所/账本两条线；
 *   召回主路径（切词 / 建索引 / BM25 / 三路融合）一个数都没有。
 *   更要紧的是：**有基线但没有门**。基线躺在 json 里，改慢了没人红 ——
 *   同类项目里普遍连基线都没有，我们比它们多的只有「一份文件」，不是「一道门」。
 *
 * 【两件事】
 *   1. measure(probe) -> { readings, meta }：把探针跑 N 次取**中位数**（均值会被一次 GC 拖飞）；
 *   2. verdict(readings, baseline, opts) -> 逐项四档：
 *        ok        在容差内
 *        regressed 超容差（默认 1.5x）且超过绝对噪声地板
 *        improved  明显变快（只提示下调基线，不红）
 *        unmeasured 基线里没有这一项 / 本次没量到 —— **不当作通过**
 *
 * 【纪律】
 *   · 慢读数只在**同时**超过倍数与绝对毫秒地板时才判红：0.02ms -> 0.04ms 是噪声，不是回归；
 *   · 基线缺项判 unmeasured 而不是 ok：新增探针没登记基线，等于没有门；
 *   · 不写盘、不改基线：抬/降基线是人的动作，工具只出裁决（与仓里既有棘轮同纪律）。
 * ============================================================ */
(function (root, factory) {
    var api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (typeof window !== 'undefined') window.LonShaPerfRegressionGate = api;
    if (typeof globalThis !== 'undefined') globalThis.LonShaPerfRegressionGate = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
    'use strict';

    var VERSION = '1.0.0';
    var DEFAULT_FACTOR = 1.5;
    var DEFAULT_FLOOR_MS = 1.0;
    var DEFAULT_IMPROVE_FACTOR = 0.6;

    function isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
    function asList(v) { return Array.isArray(v) ? v : []; }
    function asText(v) { return v === null || v === undefined ? '' : String(v); }
    function round3(v) { return Math.round(v * 1000) / 1000; }

    /** 中位数（偶数取中间两值均值）；空集返回 null。 */
    function median(list) {
        var v = asList(list).map(Number).filter(function (x) { return isFinite(x); }).sort(function (a, b) { return a - b; });
        if (!v.length) return null;
        var mid = Math.floor(v.length / 2);
        return v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
    }

    /**
     * measure(probe, opts) -> { readings, meta }
     *   probe: { name: fn } 或 fn（返回毫秒读数）；opts.reps 默认 5。
     */
    function measure(probe, opts) {
        var o = isObj(opts) ? opts : {};
        var reps = Number(o.reps) > 0 ? Math.floor(Number(o.reps)) : 5;
        var probes = typeof probe === 'function' ? { probe: probe } : (isObj(probe) ? probe : {});
        var names = Object.keys(probes);
        if (!names.length) return { readings: {}, meta: { reps: reps, measured: 0, skipped: [] } };
        var readings = {};
        var skipped = [];
        names.forEach(function (n) {
            var fn = probes[n];
            if (typeof fn !== 'function') { skipped.push({ name: n, why: 'not-a-function' }); return; }
            var samples = [], err = null;
            for (var i = 0; i < reps; i += 1) {
                var t0 = now();
                try { fn(); } catch (e) { err = asText((e && e.message) || e); break; }
                samples.push(now() - t0);
            }
            if (err) { skipped.push({ name: n, why: 'threw:' + err }); return; }
            readings[n] = round3(median(samples));
        });
        return {
            readings: readings,
            meta: { reps: reps, measured: Object.keys(readings).length, skipped: skipped, basis: 'median' }
        };
    }

    function now() {
        if (typeof process !== 'undefined' && process.hrtime && process.hrtime.bigint) {
            return Number(process.hrtime.bigint()) / 1e6;
        }
        return Date.now();
    }

    /**
     * verdict(readings, baseline, opts) -> { face, rows, summary }
     *   baseline 既可以是 { readings: {...} } 也可以直接是扁平对象（兼容既有 perf_baseline.json）。
     */
    function verdict(readings, baseline, opts) {
        var o = isObj(opts) ? opts : {};
        var factor = Number(o.factor) > 0 ? Number(o.factor) : DEFAULT_FACTOR;
        var floorMs = Number(o.floorMs) >= 0 ? Number(o.floorMs) : DEFAULT_FLOOR_MS;
        var improve = Number(o.improveFactor) > 0 ? Number(o.improveFactor) : DEFAULT_IMPROVE_FACTOR;
        var base = isObj(baseline) && isObj(baseline.readings) ? baseline.readings : (isObj(baseline) ? baseline : {});
        var cur = isObj(readings) ? readings : {};
        var names = Object.keys(cur).sort();
        if (!names.length) return { face: 'empty', rows: [], summary: { total: 0 } };
        var rows = names.map(function (n) {
            var c = Number(cur[n]);
            var b = Number(base[n]);
            if (!isFinite(b)) return { name: n, now: c, base: null, ratio: null, face: 'unmeasured', why: 'baseline-missing' };
            if (!isFinite(c)) return { name: n, now: null, base: b, ratio: null, face: 'unmeasured', why: 'reading-missing' };
            var ratio = b > 0 ? Math.round((c / b) * 1000) / 1000 : null;
            var face = 'ok', why = '';
            if (ratio !== null && ratio >= factor && c - b >= floorMs) { face = 'regressed'; why = '超 ' + factor + 'x 且增加 ' + round3(c - b) + 'ms'; }
            else if (ratio !== null && ratio <= improve && b - c >= floorMs) { face = 'improved'; why = '降到 ' + ratio + 'x，可下调基线'; }
            return { name: n, now: c, base: b, ratio: ratio, face: face, why: why };
        });
        var count = function (f) { return rows.filter(function (r) { return r.face === f; }).length; };
        var summary = {
            total: rows.length, ok: count('ok'), regressed: count('regressed'),
            improved: count('improved'), unmeasured: count('unmeasured'),
            factor: factor, floorMs: floorMs
        };
        summary.pass = summary.regressed === 0 && summary.unmeasured === 0;
        return { face: summary.pass ? 'ok' : (summary.regressed ? 'regressed' : 'unmeasured'), rows: rows, summary: summary };
    }

    /** 生成一行给人看的裁决文本（CI 里直接打印）。 */
    function toText(v) {
        var r = isObj(v) ? v : {};
        var s = isObj(r.summary) ? r.summary : {};
        var lines = ['性能门：' + asText(r.face || 'unknown') + '（共 ' + asText(s.total || 0) + ' 项 / 回归 ' + asText(s.regressed || 0) + ' / 基线与本次都没量到 ' + asText(s.unmeasured || 0) + '）'];
        asList(r.rows).forEach(function (row) {
            if (row.face === 'ok') return;
            lines.push('  [' + row.face + '] ' + row.name + ' 现值=' + asText(row.now) + 'ms 基线=' + asText(row.base) + 'ms ' + asText(row.why));
        });
        return lines.join('\n');
    }

    function perfGateSelfCheck() {
        var bad = [];
        var m = measure({ fast: function () { return 1; } }, { reps: 3 });
        if (m.meta.measured !== 1 || typeof m.readings.fast !== 'number') bad.push('measure 未产出读数');
        var skip = measure({ bad: 'not-fn' }, { reps: 2 });
        if (skip.meta.skipped.length !== 1) bad.push('非函数探针应进 skipped');
        var throwing = measure({ boom: function () { throw new Error('x'); } }, { reps: 2 });
        if (throwing.meta.skipped.length !== 1) bad.push('抛错探针应进 skipped 而不是 0ms');

        var base = { readings: { a: 10, b: 2, c: 5 } };
        var v1 = verdict({ a: 10.5, b: 2.1, c: 5 }, base);
        if (v1.summary.ok !== 3) bad.push('容差内应全 ok');
        var v2 = verdict({ a: 20, b: 2, c: 5 }, base);
        if (v2.summary.regressed !== 1) bad.push('2x 回归应判 regressed');
        var v3 = verdict({ a: 10, b: 2, c: 5, d: 1 }, base);
        if (v3.summary.unmeasured !== 1) bad.push('基线缺项应判 unmeasured 而不是 ok');
        if (v3.summary.pass) bad.push('有 unmeasured 时不得判 pass');
        var v4 = verdict({ a: 10, b: 2, c: 2 }, base);
        if (v4.summary.improved !== 1) bad.push('大幅变快应判 improved');
        var v5 = verdict({ tiny: 0.02 }, { readings: { tiny: 0.01 } });
        if (v5.summary.regressed !== 0) bad.push('0.01->0.02ms 是噪声，不许判回归');
        if (verdict({}, {}).face !== 'empty') bad.push('无读数应判 empty');
        if (toText(v2).indexOf('regressed') < 0) bad.push('裁决文本应点名回归项');
        return { ok: bad.length === 0, bad: bad };
    }

    return {
        VERSION: VERSION,
        DEFAULT_FACTOR: DEFAULT_FACTOR, DEFAULT_FLOOR_MS: DEFAULT_FLOOR_MS,
        median: median, measure: measure, verdict: verdict, toText: toText,
        perfGateSelfCheck: perfGateSelfCheck
    };
});
