/* ============================================================
 * aging-curve.js — [L30-FA14] 记忆老化曲线（Q62 的算账内核）
 * ------------------------------------------------------------
 * 【取证结论：仓里已有的三件，都不是「一批行各老到几分」】
 *   · `memory-salience-decay-curator.js`（v3.461）是**类**：带 baseDecayRate /
 *     emotionShieldMultiplier / pruneThreshold，算的是单条的显著度衰减 —— 但没有
 *     「一批行分别落在哪个年龄段、谁已经冷到该看」这种逐行读数，也没有年龄表。
 *   · `adaptive-memory-annealing-curve.js`（L11-O5）给的是**曲线系数**（对数退火、
 *     再激活冻结点），同样是逐条调用，不产出一批行的分布。
 *   · `frozen-freshness.js`（L22-O8）判的是**一次冻读取**的新鲜度三态（fresh / stale /
 *     expired），只有一个时刻，不是一批行。
 *   所以「给定 now 与半衰期，每行老到几分、年龄分布什么样、谁已经冷了、谁根本没有年龄」
 *   这四件事，仓里没有出口。
 *
 * 【四道闸】
 *   (1) **不读时钟**：`now` 必须由调用方给。没给 = absent（「不知道现在几点」不等于「都没有年龄」）。
 *   (2) **没有年龄的行单独一桶**：它们既不进任何年龄段，也不按 age=0 算成满分 ——
 *       「没记时间」与「刚写过」不是一回事。
 *   (3) **时钟倒退单独一桶**：age < 0 的行不进年龄段也不按 0 算，单列 `future` 并计数。
 *   (4) **三档散度分开**：冷（权重 < coldAt）/ 温（>= warmAt）/ 之间，逐行点名 + 计数；
 *       face 不许比读数更乐观（全冷不能报 fresh）。
 *
 * 【边界（如实登记）】
 *   纯函数：不用随机数、不用正则、不写任何存储（`applied` 恒 false）；绝不抛；
 *   只算「按半衰期的指数老化」这一种模型（别的衰减律请各自实现，别在这里加开关）；
 *   有界：年龄段最多 8 段、每档点名最多 20 行、曲线点最多 24 个；实机未验。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaAgingCurve = factory();
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    var VERSION = '1.0.0-l30fa14';
    var NL = String.fromCharCode(10);
    var MAX_BANDS = 8;
    var MAX_NAMED = 20;
    var MAX_POINTS = 24;
    var DEFAULT_BANDS = [1, 3, 7, 14];

    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v === null || v === undefined ? '' : String(v); }
    function numOf(v) { var n = Number(v); return isFinite(n) ? n : 0; }
    function isNum(v) { return typeof v === 'number' && isFinite(v); }

    /** 半衰期权重：0.5^(age/halfLife)，四位小数（确定性，不受浮点尾巴影响）。 */
    function weightOf(age, halfLife) {
        if (!isNum(age) || !isNum(halfLife) || halfLife <= 0) return null;
        if (age < 0) return null;
        var w = Math.pow(0.5, age / halfLife);
        return Math.round(w * 10000) / 10000;
    }

    /** 曲线点表：[1..n] 或调用方给的点。 */
    function curve(halfLife, points) {
        var hl = isNum(halfLife) ? halfLife : 0;
        var pts = listOf(points);
        if (!pts.length) { pts = []; for (var i = 1; i <= 16; i++) pts.push(i); }
        pts = pts.slice(0, MAX_POINTS);
        var out = [];
        for (var j = 0; j < pts.length; j++) {
            var a = numOf(pts[j]);
            out.push({ age: a, weight: hl > 0 ? weightOf(a, hl) : null });
        }
        return out;
    }

    function idOf(row) {
        var o = objOf(row);
        if (!o) return '';
        var cands = [o.id, o.key, o.rowId, o.uid];
        for (var i = 0; i < cands.length; i++) {
            var t = textOf(cands[i]);
            if (t) return t;
        }
        return '';
    }

    /** 一行有多老：显式 age 优先，其次 now - lastFloor/floor/at；都给不出 = null。 */
    function ageOf(row, now) {
        var o = objOf(row);
        if (!o) return null;
        if (isNum(o.age)) return o.age;
        var marks = [o.lastFloor, o.floor, o.at, o.lastSeen];
        for (var i = 0; i < marks.length; i++) {
            if (isNum(marks[i]) && isNum(now)) return now - marks[i];
        }
        return null;
    }

    /** 年龄段：[0,1) [1,3) [3,7) [7,14) [14,∞)。 */
    function bandOf(age, bands) {
        var bs = listOf(bands).slice().sort(function (a, b) { return a - b; });
        for (var i = 0; i < bs.length; i++) {
            if (age < bs[i]) return (i === 0 ? '0-' + bs[i] : bs[i - 1] + '-' + bs[i]);
        }
        return (bs.length ? (bs[bs.length - 1] + '+') : 'all');
    }

    /** 取字符串开头的数字（不用正则）：'14+' -> 14、'7-14' -> 7、'0-1' -> 0。 */
    function leadNumOf(v) {
        var t = textOf(v);
        var s = '';
        for (var i = 0; i < t.length; i++) {
            var ch = t.charAt(i);
            if (ch >= '0' && ch <= '9') { s += ch; continue; }
            break;
        }
        return s ? Number(s) : 0;
    }

    function plan(input) {
        var inp = objOf(input) || {};
        var rows = inp.rows;
        var now = inp.now;
        var halfLife = inp.halfLife;
        var bands = inp.bands === undefined ? DEFAULT_BANDS : listOf(inp.bands);
        var warmAt = isNum(inp.warmAt) ? inp.warmAt : 0.75;
        var coldAt = isNum(inp.coldAt) ? inp.coldAt : 0.25;
        var res = {
            kind: 'aging-curve', version: VERSION, applied: false,
            face: '', why: '',
            rowCount: Array.isArray(rows) ? rows.length : 0,
            now: isNum(now) ? now : null,
            halfLife: isNum(halfLife) ? halfLife : null,
            warmAt: warmAt, coldAt: coldAt,
            bands: bands.slice(0, MAX_BANDS),
            curve: [],
            bandCounts: [],
            bandsDeclared: bands.length,
            bandsDropped: Math.max(0, bands.length - MAX_BANDS),
            weighted: 0, noAge: 0, future: 0, invalidRow: 0,
            cold: [], warm: [], middle: [],
            coldCount: 0, warmCount: 0, middleCount: 0,
            namedTruncated: false,
            noAgeIds: [], futureIds: [],
            avgWeight: null
        };

        if (!Array.isArray(rows)) {
            res.face = 'absent';
            res.why = '没给这批行——老化算不出来，不是「都还很新」';
            return res;
        }
        if (!isNum(halfLife) || halfLife <= 0) {
            res.face = 'broken';
            res.why = '半衰期没给或不是正数：曲线没有刻度，算出来的分数是编的';
            return res;
        }
        if (!isNum(now)) {
            var explicitAge = 0;
            for (var z = 0; z < rows.length; z++) { if (isNum((objOf(rows[z]) || {}).age)) explicitAge++; }
            if (!explicitAge) {
                res.face = 'absent';
                res.why = '没给 now，而且没有一行带显式 age——不知道现在几点就算不出年龄';
                return res;
            }
            res.nowMissing = true;
        }
        if (warmAt <= coldAt) {
            res.face = 'broken';
            res.why = 'warmAt（' + warmAt + '）必须大于 coldAt（' + coldAt + '），否则冷热两档会重叠';
            return res;
        }
        if (!res.bands.length) {
            res.face = 'broken';
            res.why = '一个年龄段都没给：分布无从谈起';
            return res;
        }
        for (var b = 1; b < res.bands.length; b++) {
            if (!isNum(res.bands[b]) || res.bands[b] <= res.bands[b - 1]) {
                res.face = 'broken';
                res.why = '年龄段边界必须是递增数字：第 ' + (b + 1) + ' 个边界（' + textOf(res.bands[b]) + '）不合格';
                return res;
            }
        }
        if (!rows.length) {
            res.face = 'empty';
            res.why = '这批行是空的（0 行）——没有东西会老，不是「全都还新」';
            return res;
        }

        res.curve = curve(halfLife, inp.points);
        var bandMap = {};
        var bandOrder = [];
        var sum = 0;
        var weighted = 0;
        for (var i = 0; i < rows.length; i++) {
            var row = rows[i];
            if (!objOf(row)) { res.invalidRow++; continue; }
            var age = ageOf(row, now);
            if (age === null || !isNum(age)) {
                res.noAge++;
                if (res.noAgeIds.length < MAX_NAMED) res.noAgeIds.push(idOf(row) || ('#' + i));
                continue;
            }
            if (age < 0) {
                res.future++;
                if (res.futureIds.length < MAX_NAMED) res.futureIds.push(idOf(row) || ('#' + i));
                continue;
            }
            var w = weightOf(age, halfLife);
            weighted++;
            sum += w;
            var band = bandOf(age, res.bands);
            if (bandMap[band] === undefined) { bandMap[band] = 0; bandOrder.push(band); }
            bandMap[band]++;
            var entry = { id: idOf(row) || ('#' + i), age: age, weight: w };
            if (w < coldAt) { res.coldCount++; if (res.cold.length < MAX_NAMED) res.cold.push(entry); }
            else if (w >= warmAt) { res.warmCount++; if (res.warm.length < MAX_NAMED) res.warm.push(entry); }
            else { res.middleCount++; if (res.middle.length < MAX_NAMED) res.middle.push(entry); }
        }
        res.weighted = weighted;
        res.avgWeight = weighted ? Math.round((sum / weighted) * 10000) / 10000 : null;
        res.namedTruncated = res.coldCount > res.cold.length || res.warmCount > res.warm.length || res.middleCount > res.middle.length;
        res.bandCounts = bandOrder.map(function (k) { return { band: k, count: bandMap[k] }; });
        res.bandCounts.sort(function (x, y) {
            return leadNumOf(x.band) - leadNumOf(y.band);
        });

        if (!weighted) {
            res.face = 'unaged';
            res.why = (res.noAge + res.future) + ' 行都算不出年龄（没记时间 ' + res.noAge + ' / 时钟倒退 ' + res.future + '）——不是「都还新」' + tail;
            return res;
        }
        var tail = (res.nowMissing ? '；没给 now（只按显式 age 算）' : '') +
            (res.noAge ? ('；另有 ' + res.noAge + ' 行没记时间') : '') +
            (res.future ? ('；' + res.future + ' 行时钟倒退') : '');
        if (!res.coldCount && !res.middleCount) {
            res.face = 'fresh';
            res.why = weighted + ' 行全在温档（权重 >= ' + warmAt + '），没有一行冷下来' + tail;
            return res;
        }
        if (!res.warmCount && !res.middleCount) {
            res.face = 'cold';
            res.why = weighted + ' 行全冷（权重 < ' + coldAt + '）：这批没有一行还热着' + tail;
            return res;
        }
        res.face = 'drifting';
        res.why = (res.nowMissing ? '没给 now（只按显式 age 算）；' : '') + '冷 ' + res.coldCount + ' / 温 ' + res.warmCount + ' / 之间 ' + res.middleCount +
            (res.noAge ? ('；另有 ' + res.noAge + ' 行没记时间') : '') +
            (res.future ? ('；' + res.future + ' 行时钟倒退') : '');
        return res;
    }

    function stateLine(result) {
        var r = objOf(result);
        if (!r) return '没有读数';
        return textOf(r.face) + '：' + textOf(r.why);
    }

    /** 自证：给原始行就重算（recomputed）；否则只验账平（internal）并明说。 */
    function verify(result, rows) {
        var r = objOf(result);
        if (!r) return { ok: false, mode: 'none', problems: ['no-result'], checked: 0 };
        var problems = [];
        function n(v) { return numOf(v); }

        if (r.applied !== false) problems.push('applied-not-false');
        var classified = r.face !== 'absent' && r.face !== 'broken';
        if (classified) {
            if (n(r.weighted) + n(r.noAge) + n(r.future) + n(r.invalidRow) !== n(r.rowCount)) problems.push('row-coverage-drift');
            if (n(r.coldCount) + n(r.warmCount) + n(r.middleCount) !== n(r.weighted)) problems.push('tier-sum-drift');
            if (r.face === 'unaged' && n(r.weighted)) problems.push('face-unaged-with-weighted');
            if (r.face === 'fresh' && n(r.coldCount)) problems.push('face-fresh-with-cold');
            if (r.face === 'cold' && n(r.warmCount)) problems.push('face-cold-with-warm');
            if (r.face === 'drifting' && !n(r.coldCount) && !n(r.warmCount)) problems.push('face-drifting-without-both');
            var bandSum = 0;
            var bs = listOf(r.bandCounts);
            for (var i = 0; i < bs.length; i++) {
                bandSum += n(bs[i].count);
                if (n(bs[i].count) < 1) problems.push('band-empty:' + textOf(bs[i].band));
            }
            if (bandSum !== n(r.weighted)) problems.push('band-sum-drift');
            if (listOf(r.cold).length > MAX_NAMED || listOf(r.warm).length > MAX_NAMED || listOf(r.middle).length > MAX_NAMED) problems.push('named-over-cap');
            if (n(r.coldCount) < listOf(r.cold).length || n(r.warmCount) < listOf(r.warm).length || n(r.middleCount) < listOf(r.middle).length) problems.push('named-more-than-count');
            for (var j = 0; j < listOf(r.cold).length; j++) {
                var c = objOf(listOf(r.cold)[j]) || {};
                if (n(c.weight) >= n(r.coldAt)) problems.push('cold-row-not-cold:' + textOf(c.id));
                if (!isNum(c.weight)) problems.push('cold-row-weight-missing:' + textOf(c.id));
            }
            for (var k = 0; k < listOf(r.warm).length; k++) {
                var w2 = objOf(listOf(r.warm)[k]) || {};
                if (n(w2.weight) < n(r.warmAt)) problems.push('warm-row-not-warm:' + textOf(w2.id));
            }
            if (n(r.weighted) === 0 && r.avgWeight !== null) problems.push('avg-without-weighted');
            if (n(r.weighted) > 0 && r.avgWeight === null) problems.push('avg-missing');
        }

        var mode = 'internal';
        if (Array.isArray(rows)) {
            mode = 'recomputed';
            var again = plan({ rows: rows, now: r.now, halfLife: r.halfLife, bands: r.bands, warmAt: r.warmAt, coldAt: r.coldAt });
            if (again.face !== r.face) problems.push('recompute-face-drift');
            if (n(again.weighted) !== n(r.weighted)) problems.push('recompute-weighted-drift');
            if (n(again.noAge) !== n(r.noAge)) problems.push('recompute-noage-drift');
            if (n(again.future) !== n(r.future)) problems.push('recompute-future-drift');
            if (n(again.coldCount) !== n(r.coldCount)) problems.push('recompute-cold-drift');
            if (n(again.warmCount) !== n(r.warmCount)) problems.push('recompute-warm-drift');
            if (n(again.middleCount) !== n(r.middleCount)) problems.push('recompute-middle-drift');
            if (textOf(again.avgWeight) !== textOf(r.avgWeight)) problems.push('recompute-avg-drift');
            var a1 = listOf(again.bandCounts);
            var a2 = listOf(r.bandCounts);
            if (a1.length !== a2.length) problems.push('recompute-band-count');
            for (var m = 0; m < a1.length && m < a2.length; m++) {
                if (textOf(a1[m].band) !== textOf(a2[m].band) || n(a1[m].count) !== n(a2[m].count)) { problems.push('recompute-band-drift'); break; }
            }
        }

        return { ok: problems.length === 0, mode: mode, problems: problems, checked: n(r.rowCount) };
    }

    /** 导出：md（默认）/ tsv。曲线点 + 年龄段 + 冷热点名 + 没记时间的那批。 */
    function exportText(result, opts) {
        var r = objOf(result);
        var o = objOf(opts) || {};
        var fmt = textOf(o.format) || 'md';
        if (!r) return '（没有读数可导出）';
        var lines = [];
        if (fmt === 'tsv') {
            lines.push(['section', 'key', 'age', 'weight', 'count'].join('\t'));
            var cv = listOf(r.curve);
            for (var i = 0; i < cv.length; i++) lines.push(['curve', '', textOf(cv[i].age), textOf(cv[i].weight), ''].join('\t'));
            var bc = listOf(r.bandCounts);
            for (var j = 0; j < bc.length; j++) lines.push(['band', textOf(bc[j].band), '', '', textOf(bc[j].count)].join('\t'));
            var named = [['cold', listOf(r.cold)], ['warm', listOf(r.warm)], ['middle', listOf(r.middle)]];
            for (var k = 0; k < named.length; k++) {
                for (var m = 0; m < named[k][1].length; m++) {
                    lines.push([named[k][0], textOf(named[k][1][m].id), textOf(named[k][1][m].age), textOf(named[k][1][m].weight), ''].join('\t'));
                }
            }
            if (numOf(r.noAge)) lines.push(['no-age', textOf(listOf(r.noAgeIds).join(',')), '', '', textOf(r.noAge)].join('\t'));
            if (numOf(r.future)) lines.push(['future', textOf(listOf(r.futureIds).join(',')), '', '', textOf(r.future)].join('\t'));
            return lines.join(NL);
        }
        lines.push('# 记忆老化曲线');
        lines.push('');
        lines.push('- 状态：' + textOf(r.face) + '（' + textOf(r.why) + '）');
        lines.push('- 这批：' + textOf(r.rowCount) + ' 行 / 半衰期 ' + textOf(r.halfLife) + ' / now ' + textOf(r.now));
        lines.push('- 计入 ' + textOf(r.weighted) + ' 行，平均权重 ' + (r.avgWeight === null ? '（没有计入的行）' : textOf(r.avgWeight)));
        if (r.face === 'absent' || r.face === 'broken') return lines.join(NL);
        lines.push('');
        lines.push('## 曲线点（权重 = 0.5 ^ (age / 半衰期)）');
        lines.push('| age | 权重 |');
        lines.push('| --- | --- |');
        var c2 = listOf(r.curve);
        for (var a = 0; a < c2.length; a++) lines.push('| ' + textOf(c2[a].age) + ' | ' + textOf(c2[a].weight) + ' |');
        lines.push('');
        lines.push('## 年龄分布');
        var b2 = listOf(r.bandCounts);
        if (!b2.length) lines.push('（没有计入的行）');
        for (var b = 0; b < b2.length; b++) lines.push('- ' + textOf(b2[b].band) + '：' + textOf(b2[b].count) + ' 行');
        lines.push('');
        lines.push('## 冷（权重 < ' + textOf(r.coldAt) + '）' + textOf(r.coldCount) + ' 行');
        var cd = listOf(r.cold);
        if (!cd.length) lines.push('（没有一行冷下来）');
        for (var c = 0; c < cd.length; c++) lines.push('- ' + textOf(cd[c].id) + '：age ' + textOf(cd[c].age) + ' / 权重 ' + textOf(cd[c].weight));
        if (numOf(r.coldCount) > cd.length) lines.push('（另有 ' + (numOf(r.coldCount) - cd.length) + ' 行未列出）');
        lines.push('');
        lines.push('## 温（权重 >= ' + textOf(r.warmAt) + '）' + textOf(r.warmCount) + ' 行');
        if (!listOf(r.warm).length) lines.push('（没有一行还热着）');
        if (numOf(r.warmCount) > listOf(r.warm).length) lines.push('（另有 ' + (numOf(r.warmCount) - listOf(r.warm).length) + ' 行未列出）');
        lines.push('');
        if (numOf(r.noAge)) lines.push('没记时间（算不出年龄，未计入）：' + textOf(r.noAge) + ' 行' + (listOf(r.noAgeIds).length ? ('（' + listOf(r.noAgeIds).join('、') + '）') : ''));
        if (numOf(r.future)) lines.push('时钟倒退（age < 0，未计入）：' + textOf(r.future) + ' 行' + (listOf(r.futureIds).length ? ('（' + listOf(r.futureIds).join('、') + '）') : ''));
        return lines.join(NL);
    }

    return Object.freeze({
        VERSION: VERSION, maxBands: MAX_BANDS, maxNamed: MAX_NAMED, maxPoints: MAX_POINTS,
        weightOf: weightOf, curve: curve, idOf: idOf, ageOf: ageOf, bandOf: bandOf,
        plan: plan, stateLine: stateLine, verify: verify, exportText: exportText
    });
}));