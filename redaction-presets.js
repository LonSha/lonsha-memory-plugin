/* ============================================================
 * redaction-presets.js — [L30-FA16] 分享脱敏预设（Q64 的算账内核）
 * ------------------------------------------------------------
 * 【取证结论：仓里已有的三件，都不是「具名预设 + 逐规则命中账」】
 *   · memory-share-page.js（L29-EA17）有「脱敏查漏」一节，但它调的是宿主
 *     exportJSON 的**一个** desensitize 开关：脱敏规则是一套写死的（人名换占位符），
 *     既不能换档，也不会告诉你**每一条规则各命中几次**。
 *   · privacy-forgetting-proof.js（R24-X5）的脱敏同样是单一占位符口径，
 *     面向「删除回执」，不是「分享给谁看的时候该脱到什么程度」。
 *   · preset-pack.js（L26-X4）/ gameplay-preset.js（v3.467）是**参数预设**分发
 *     （质量档参数、玩法流派），与「文本脱敏规则集」不是一回事。
 *   缺的是：**多个具名预设**（反馈用 / 社区用 / 只留结构用）、每个预设是一串
 *   可点名的规则、逐规则命中可对账、以及**残留查漏**——脱敏之后再去搜原来的
 *   人名/号码还在不在，在就红，而不是打完标记就宣称干净。
 *
 * 【为什么 core 是 verify 而不是替换】
 *   替换本身很简单，会错的是账：声称脱敏了却漏了一条规则、逐行命中与合计对不上、
 *   某个 needle 换完之后还留在文本里（重叠、占位符里又写了原名、规则顺序反了）——
 *   这些只有「把最终文本再扫一遍 + 重算重跑」才抓得住。所以本内核的 verify
 *   有两条腿：原地账目自洽（internal）与逐行重算（recomputed）。
 *
 * 【七档 face（互不冒名）】
 *   absent    —— 没给预设 / 没给这批行（不是「没有东西要脱」）
 *   broken    —— 预设表坏了：没有 id、id 重复、零规则、未知规则类型、
 *                规则缺 needle、占位符与原文相同、截断长度不是正数、规则超上限；
 *                或选了一个不存在的预设（选择面坏了，不是「已按默认脱敏」）
 *   empty     —— 这批行是 0 行（不是「全都干净」）
 *   unchosen  —— 预设表在、但没选（只给对照，不动文本）
 *   clean     —— 按预设跑完，一次都没命中（原文本来就没有可脱的东西）
 *   redacted  —— 有命中，且残留查漏为零
 *   leaked    —— 跑完还有 needle 留在文本里（这不是「脱敏完成」）
 *
 * 【边界（诚实）】
 *   本包只查**完整残留**：被截断切成半截的名字、换一种写法（同音、缩写、
 *   中间插空格）都查不出来。查漏不是「保证匿名」，是「保证这一套规则真跑过了」。
 *
 * 【本包不做的事】
 *   不读时钟、不用随机数、不用正则（全部逐字符扫描）；不写任何记忆；applied 恒 false。
 * ============================================================ */

(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaRedactionPresets = factory();
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    var VERSION = '3.490.0';
    var NL = String.fromCharCode(10);
    var TAB = String.fromCharCode(9);
    var MAX_RULES = 12;
    var MAX_ROWS = 24;
    var PREVIEW_CAP = 160;
    var KINDS = ['mask', 'drop', 'digits', 'truncate'];
    var DEFAULT_MASK = '【某人】';
    var DEFAULT_DIGITS = '【数字】';
    var PLACEHOLDERS = ['【某人】', '【数字】', '【截断】'];

    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v === null || v === undefined ? '' : String(v); }
    function numOf(v) { var n = Number(v); return isFinite(n) ? n : 0; }
    function isNum(v) { return typeof v === 'number' && isFinite(v); }
    function isDigit(ch) { return ch >= '0' && ch <= '9'; }

    /** 预设名：id / key / name 取第一个非空。 */
    function idOf(p) {
        var o = objOf(p);
        if (!o) return '';
        var cands = [o.id, o.key, o.name];
        for (var i = 0; i < cands.length; i++) {
            var t = textOf(cands[i]).trim();
            if (t) return t;
        }
        return '';
    }
    function labelOf(p) {
        var o = objOf(p);
        if (!o) return '';
        var t = textOf(o.label || o.title || o.id).trim();
        return t.length > 40 ? (t.slice(0, 40) + '…') : t;
    }

    /** 出现次数（逐字符扫描，不用正则；空 needle 记 0 次）。 */
    function countOf(text, needle) {
        var t = textOf(text);
        var n = textOf(needle);
        if (!n) return 0;
        var hits = 0;
        var i = 0;
        while (i <= t.length - n.length) {
            if (t.slice(i, i + n.length) === n) { hits++; i += n.length; continue; }
            i++;
        }
        return hits;
    }

    /** 全量替换（不用正则）：返回替换后的文本与被替换的次数。 */
    function replaceAll(text, needle, withText) {
        var t = textOf(text);
        var n = textOf(needle);
        if (!n) return { text: t, hits: 0 };
        var out = '';
        var hits = 0;
        var i = 0;
        while (i < t.length) {
            if (t.slice(i, i + n.length) === n) { out += textOf(withText); hits++; i += n.length; continue; }
            out += t.charAt(i);
            i++;
        }
        return { text: out, hits: hits };
    }

    /** 数字串替换：连续数字算一次命中（逐字符，不用正则）。 */
    function maskDigits(text, placeholder) {
        var t = textOf(text);
        var out = '';
        var hits = 0;
        var i = 0;
        while (i < t.length) {
            if (isDigit(t.charAt(i))) {
                var j = i;
                while (j < t.length && isDigit(t.charAt(j))) j++;
                out += textOf(placeholder);
                hits++;
                i = j;
                continue;
            }
            out += t.charAt(i);
            i++;
        }
        return { text: out, hits: hits };
    }

    function normRule(rule, index) {
        var o = objOf(rule);
        if (!o) return { bad: 'not-object', index: index };
        var kind = textOf(o.kind || o.type).trim();
        if (KINDS.indexOf(kind) < 0) return { bad: 'unknown-kind:' + (kind || '（空）'), index: index };
        var out = { index: index, kind: kind, hits: 0 };
        if (kind === 'mask' || kind === 'drop') {
            var needle = textOf(o.needle !== undefined ? o.needle : o.find);
            if (!needle) return { bad: 'needle-missing', index: index };
            out.needle = needle;
            if (kind === 'mask') {
                var w = textOf(o['with'] !== undefined ? o['with'] : (o.to !== undefined ? o.to : DEFAULT_MASK));
                if (!w) return { bad: 'placeholder-missing', index: index };
                if (w === needle) return { bad: 'placeholder-same-as-needle', index: index };
                out['with'] = w;
            }
        }
        if (kind === 'digits') out.placeholder = textOf(o.placeholder || '【数字】');
        if (kind === 'truncate') {
            if (!isNum(o.n) || o.n <= 0) return { bad: 'length-invalid', index: index };
            out.n = Math.floor(o.n);
        }
        return out;
    }

    /** 一条规则落到文本上：返回新文本与这条规则命中几次。 */
    function applyRule(text, rule) {
        var t = textOf(text);
        if (!rule) return { text: t, hits: 0 };
        if (rule.kind === 'mask') return replaceAll(t, rule.needle, rule['with'] || DEFAULT_MASK);
        if (rule.kind === 'drop') return replaceAll(t, rule.needle, '');
        if (rule.kind === 'digits') return maskDigits(t, rule.placeholder || DEFAULT_DIGITS);
        if (rule.kind === 'truncate') {
            if (!isNum(rule.n) || rule.n <= 0) return { text: t, hits: 0 };
            if (t.length <= rule.n) return { text: t, hits: 0 };
            return { text: t.slice(0, rule.n) + '…', hits: 1 };
        }
        return { text: t, hits: 0 };
    }

    /** 按规则顺序跑完整套，逐条记命中；顺带查残留（完整 needle 还在就算漏）。 */
    function applyRules(text, rules) {
        var t = textOf(text);
        var ruleHits = [];
        for (var i = 0; i < rules.length; i++) {
            var r = applyRule(t, rules[i]);
            t = r.text;
            ruleHits.push({ index: i, kind: rules[i].kind, hits: r.hits });
        }
        var leaks = [];
        for (var k = 0; k < rules.length; k++) {
            var rr = rules[k];
            if (rr.kind === 'mask' || rr.kind === 'drop') {
                if (countOf(t, rr.needle) > 0) leaks.push({ kind: 'needle', needle: rr.needle });
            }
            if (rr.kind === 'digits') {
                for (var j = 0; j < t.length; j++) {
                    if (isDigit(t.charAt(j))) { leaks.push({ kind: 'digits', needle: '#' }); break; }
                }
            }
        }
        var hits = 0;
        for (var m = 0; m < ruleHits.length; m++) hits += ruleHits[m].hits;
        return { text: t, hits: hits, ruleHits: ruleHits, leaks: leaks };
    }

    function rowTextOf(row) {
        var o = objOf(row);
        if (!o) return '';
        var cands = [o.text, o.summary, o.body, o.content, o.preview];
        for (var i = 0; i < cands.length; i++) {
            var t = textOf(cands[i]);
            if (t) return t;
        }
        return '';
    }
    function rowIdOf(row, i) {
        var o = objOf(row);
        if (!o) return '#' + (i + 1);
        var cands = [o.id, o.key, o.rowId, o.uid];
        for (var j = 0; j < cands.length; j++) {
            var t = textOf(cands[j]);
            if (t) return t;
        }
        return '#' + (i + 1);
    }

    function clip(s, n) {
        var t = textOf(s);
        if (t.length <= n) return t;
        return t.slice(0, n) + '…';
    }

    function plan(input) {
        var inp = objOf(input) || {};
        var presetsRaw = inp.presets;
        var rows = inp.rows;
        var presetId = textOf(inp.preset).trim();
        var maxRows = isNum(inp.maxRows) ? Math.max(1, Math.floor(inp.maxRows)) : MAX_ROWS;
        var previewCap = isNum(inp.previewCap) ? Math.max(20, Math.floor(inp.previewCap)) : PREVIEW_CAP;
        var res = {
            kind: 'redaction-presets', version: VERSION, applied: false,
            face: '', why: '',
            preset: presetId || null,
            maxRows: maxRows, previewCap: previewCap,
            presets: [], presetCount: 0, droppedPresets: 0,
            chosen: null,
            rows: [], droppedRows: 0,
            leaks: [], leakTruncated: false,
            counts: {
                rows: 0, redactedRows: 0, cleanRows: 0,
                hitTotal: 0, maskHits: 0, dropHits: 0, digitHits: 0, truncations: 0,
                leaked: 0
            }
        };

        if (!Array.isArray(presetsRaw)) {
            res.face = 'absent';
            res.why = '一个脱敏预设都没给——不知道按哪套规则脱，不是「没有东西要脱」';
            return res;
        }
        if (!Array.isArray(rows)) {
            res.face = 'absent';
            res.why = '没给这批行——没有要脱的文本，不是「全都干净」';
            return res;
        }

        var seen = {};
        var bad = [];
        var presets = [];
        for (var i = 0; i < presetsRaw.length; i++) {
            var pid = idOf(presetsRaw[i]);
            if (!pid) { bad.push('第 ' + (i + 1) + ' 个预设没有 id'); continue; }
            if (seen[pid]) { bad.push('预设 id 重复：' + pid); continue; }
            seen[pid] = true;
            var rulesRaw = listOf((objOf(presetsRaw[i]) || {}).rules);
            if (!rulesRaw.length) { bad.push('预设 ' + pid + ' 一条规则都没有（等于宣称脱敏但什么都没做）'); continue; }
            if (rulesRaw.length > MAX_RULES) { bad.push('预设 ' + pid + ' 的规则数 ' + rulesRaw.length + ' 超过上限 ' + MAX_RULES); continue; }
            var rules = [];
            var ruleBad = '';
            for (var r = 0; r < rulesRaw.length; r++) {
                var nr = normRule(rulesRaw[r], r);
                if (nr.bad) { ruleBad = '预设 ' + pid + ' 第 ' + (r + 1) + ' 条规则：' + nr.bad; break; }
                rules.push(nr);
            }
            if (ruleBad) { bad.push(ruleBad); continue; }
            presets.push({ id: pid, label: labelOf(presetsRaw[i]) || pid, rules: rules });
        }
        if (bad.length) {
            res.face = 'broken';
            res.why = bad.join('；');
            return res;
        }

        res.presetCount = presets.length;
        for (var p = 0; p < presets.length; p++) {
            var ks = [];
            for (var q = 0; q < presets[p].rules.length; q++) {
                if (ks.indexOf(presets[p].rules[q].kind) < 0) ks.push(presets[p].rules[q].kind);
            }
            res.presets.push({
                id: presets[p].id, label: presets[p].label,
                ruleCount: presets[p].rules.length, kinds: ks,
                chosen: presetId ? presets[p].id === presetId : false
            });
        }

        if (!rows.length) {
            res.face = 'empty';
            res.why = '这批行是空的（0 行）——没有要脱的文本，不是「全都干净」';
            return res;
        }
        if (!presetId) {
            res.face = 'unchosen';
            res.why = '预设表有 ' + presets.length + ' 套，但没选哪一套——文本一个字都没动';
            return res;
        }
        var chosen = null;
        for (var c = 0; c < presets.length; c++) { if (presets[c].id === presetId) { chosen = presets[c]; break; } }
        if (!chosen) {
            res.face = 'broken';
            res.why = '选的预设「' + presetId + '」不在预设表里——选择面坏了，不是「已按默认脱敏」';
            return res;
        }
        res.chosen = { id: chosen.id, label: chosen.label, ruleCount: chosen.rules.length };

        var kept = rows.slice(0, maxRows);
        res.droppedRows = Math.max(0, rows.length - kept.length);
        var c2 = res.counts;
        for (var x = 0; x < kept.length; x++) {
            var got = applyRules(rowTextOf(kept[x]), chosen.rules);
            var id = rowIdOf(kept[x], x);
            c2.rows++;
            c2.hitTotal += got.hits;
            for (var rh = 0; rh < got.ruleHits.length; rh++) {
                var kd = got.ruleHits[rh].kind;
                if (kd === 'mask') c2.maskHits += got.ruleHits[rh].hits;
                else if (kd === 'drop') c2.dropHits += got.ruleHits[rh].hits;
                else if (kd === 'digits') c2.digitHits += got.ruleHits[rh].hits;
                else if (kd === 'truncate') c2.truncations += got.ruleHits[rh].hits;
            }
            if (got.hits > 0) c2.redactedRows++; else c2.cleanRows++;
            for (var lk = 0; lk < got.leaks.length; lk++) {
                res.leaks.push({ id: id, kind: got.leaks[lk].kind, needle: got.leaks[lk].needle });
            }
            res.rows.push({
                id: id,
                preview: clip(got.text, previewCap),
                hits: got.hits,
                ruleHits: got.ruleHits,
                truncated: got.text.length > previewCap
            });
        }
        c2.leaked = res.leaks.length;
        res.leakTruncated = res.leaks.length > MAX_ROWS;
        if (res.leaks.length > MAX_ROWS) res.leaks = res.leaks.slice(0, MAX_ROWS);

        if (c2.leaked > 0) {
            res.face = 'leaked';
            res.why = '按「' + chosen.id + '」跑完，' + c2.leaked + ' 处原样残留（改完再扫一遍还在）——这不叫脱敏完成';
            return res;
        }
        if (!c2.hitTotal) {
            res.face = 'clean';
            res.why = '按「' + chosen.id + '」跑完，' + c2.rows + ' 行一次都没命中——原文本来就没有这套规则要找的东西';
            return res;
        }
        res.face = 'redacted';
        res.why = '按「' + chosen.id + '」脱了 ' + c2.rows + ' 行：命中 ' + c2.hitTotal +
            ' 处（换名 ' + c2.maskHits + ' / 去字 ' + c2.dropHits + ' / 数字 ' + c2.digitHits +
            ' / 截断 ' + c2.truncations + '），残留查漏 0';
        return res;
    }

    /** 自证：给了预设与原始行就逐行重算（recomputed），否则只查账（internal）。 */
    function verify(result, presets, rows, preset) {
        var problems = [];
        var push = function (p) { if (problems.indexOf(p) < 0) problems.push(p); };
        var r = objOf(result);
        if (!r) return { ok: false, mode: 'internal', problems: ['result-absent'], checked: 0 };
        var c = objOf(r.counts) || {};
        var list = listOf(r.rows);
        var sumHits = 0;
        var kindSum = { mask: 0, drop: 0, digits: 0, truncate: 0 };
        var i;
        for (i = 0; i < list.length; i++) {
            var row = objOf(list[i]) || {};
            var hits = numOf(row.hits);
            var rh = listOf(row.ruleHits);
            var rowSum = 0;
            for (var k = 0; k < rh.length; k++) {
                rowSum += numOf(rh[k].hits);
                var kd = textOf(rh[k].kind);
                if (kindSum[kd] !== undefined) kindSum[kd] += numOf(rh[k].hits);
            }
            sumHits += hits;
            if (rowSum !== hits) push('row-hit-drift:' + textOf(row.id));
            if (textOf(row.preview).length > numOf(r.previewCap) + 1) push('preview-over-cap:' + textOf(row.id));
        }
        if (sumHits !== numOf(c.hitTotal)) push('hit-total-drift');
        if (kindSum.mask !== numOf(c.maskHits)) push('mask-hit-drift');
        if (kindSum.drop !== numOf(c.dropHits)) push('drop-hit-drift');
        if (kindSum.digits !== numOf(c.digitHits)) push('digit-hit-drift');
        if (kindSum.truncate !== numOf(c.truncations)) push('truncate-hit-drift');
        if (numOf(c.redactedRows) + numOf(c.cleanRows) !== numOf(c.rows)) push('row-class-drift');
        if (numOf(c.leaked) !== listOf(r.leaks).length) push('leak-count-drift');
        if (r.face === 'clean' && numOf(c.hitTotal) > 0) push('face-clean-with-hits');
        if (r.face === 'redacted' && !(numOf(c.hitTotal) > 0)) push('face-redacted-without-hits');
        if (r.face === 'leaked' && !(numOf(c.leaked) > 0)) push('face-leaked-without-leak');
        if ((r.face === 'clean' || r.face === 'redacted') && numOf(c.leaked) > 0) push('leaks-without-leaked-face');
        if (r.face === 'redacted' && numOf(c.hitTotal) !== 0 && numOf(c.rows) === 0) push('redacted-with-zero-rows');
        if (r.applied !== false) push('applied-not-false');

        var mode = 'internal';
        if (Array.isArray(presets) && Array.isArray(rows)) {
            var again = plan({
                presets: presets, rows: rows, preset: preset,
                maxRows: r.maxRows, previewCap: r.previewCap
            });
            mode = 'recomputed';
            if (again.face !== r.face) push('face-drift:' + textOf(r.face) + '->' + again.face);
            else if (again.face === 'clean' || again.face === 'redacted' || again.face === 'leaked') {
                if (again.rows.length !== list.length) push('row-count-drift');
                for (i = 0; i < list.length && i < again.rows.length; i++) {
                    if (numOf(again.rows[i].hits) !== numOf(list[i].hits)) push('row-recompute-drift:' + textOf(list[i].id));
                    if (textOf(again.rows[i].preview) !== textOf(list[i].preview)) push('preview-drift:' + textOf(list[i].id));
                }
                if (again.leaks.length !== listOf(r.leaks).length) push('leak-recompute-drift');
            }
        }
        return { ok: problems.length === 0, mode: mode, problems: problems, checked: list.length + 1 };
    }

    /** 导出：md（给人看，带预设规则与残留）或 tsv（给机器看）。 */
    function exportText(result, opts) {
        var r = objOf(result) || {};
        var format = textOf((objOf(opts) || {}).format) || 'md';
        var list = listOf(r.rows);
        var c = objOf(r.counts) || {};
        var i;
        if (format === 'tsv') {
            var out = [['section', 'id', 'kind', 'hits', 'text'].join(TAB)];
            var presets = listOf(r.presets);
            for (i = 0; i < presets.length; i++) {
                out.push(['preset', textOf(presets[i].id), textOf(presets[i].kinds.join('+')), numOf(presets[i].ruleCount), textOf(presets[i].label)].join(TAB));
            }
            for (i = 0; i < list.length; i++) {
                out.push(['row', textOf(list[i].id), 'all', numOf(list[i].hits), textOf(list[i].preview)].join(TAB));
            }
            var leaks = listOf(r.leaks);
            for (i = 0; i < leaks.length; i++) {
                out.push(['leak', textOf(leaks[i].id), textOf(leaks[i].kind), 1, textOf(leaks[i].needle)].join(TAB));
            }
            return out.join(NL);
        }
        var lines = [];
        lines.push('# 分享脱敏预设（' + textOf(r.face) + '）');
        lines.push('');
        lines.push('- 选中的预设：' + (r.chosen ? textOf(r.chosen.id) + '（' + textOf(r.chosen.label) + '，' + numOf(r.chosen.ruleCount) + ' 条规则）' : '（没选）'));
        lines.push('- 行：' + numOf(c.rows) + '（脱过 ' + numOf(c.redactedRows) + ' / 本来就干净 ' + numOf(c.cleanRows) + '）');
        lines.push('- 命中：' + numOf(c.hitTotal) + '（换名 ' + numOf(c.maskHits) + ' / 去字 ' + numOf(c.dropHits) +
            ' / 数字 ' + numOf(c.digitHits) + ' / 截断 ' + numOf(c.truncations) + '）；残留 ' + numOf(c.leaked));
        lines.push('- ' + textOf(r.why));
        lines.push('');
        lines.push('| 预设 | 规则数 | 规则类型 |');
        lines.push('|---|---|---|');
        var ps = listOf(r.presets);
        for (i = 0; i < ps.length; i++) {
            lines.push('| ' + textOf(ps[i].id) + (ps[i].chosen ? '（已选）' : '') + ' | ' + numOf(ps[i].ruleCount) + ' | ' + textOf(ps[i].kinds.join(' / ')) + ' |');
        }
        if (list.length) {
            lines.push('');
            lines.push('| 行 | 命中 | 脱敏后 |');
            lines.push('|---|---|---|');
            for (i = 0; i < list.length; i++) {
                lines.push('| ' + textOf(list[i].id) + ' | ' + numOf(list[i].hits) + ' | ' + textOf(list[i].preview) + ' |');
            }
        }
        var lk = listOf(r.leaks);
        if (lk.length) {
            lines.push('');
            lines.push('残留（改完还在，这不是完成）：');
            for (i = 0; i < lk.length; i++) lines.push('- ' + textOf(lk[i].id) + '：' + textOf(lk[i].kind) + ' ' + textOf(lk[i].needle));
            if (r.leakTruncated) lines.push('…还有更多残留未列出');
        }
        if (r.droppedRows) lines.push('', '另有 ' + r.droppedRows + ' 行超出上限未参与');
        lines.push('', '边界：只查完整残留；被截成半截的名字、同音/缩写/插空格的写法查不出来。');
        return lines.join(NL);
    }

    return {
        VERSION: VERSION,
        KINDS: KINDS.slice(),
        PLACEHOLDERS: PLACEHOLDERS.slice(),
        MAX_RULES: MAX_RULES,
        MAX_ROWS: MAX_ROWS,
        idOf: idOf,
        countOf: countOf,
        replaceAll: replaceAll,
        maskDigits: maskDigits,
        normRule: normRule,
        applyRule: applyRule,
        applyRules: applyRules,
        rowTextOf: rowTextOf,
        plan: plan,
        verify: verify,
        exportText: exportText
    };
}));