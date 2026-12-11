/* ============================================================
 * search-facets.js — [L30-FA13] 搜索分面（Q61 的算账内核）
 * ------------------------------------------------------------
 * 【为什么需要这一面（取证结论，不是「多几个筛选框」）】
 *   · `evidence-query.js`（X1）已有组合筛选：账本 / 参与者 / 楼层区间 / 状态 / 来源 / 修订号，
 *     逐条件**与**语义，还能分页排序 —— 但它只回答「哪些条命中」，**不回答「每个取值各有多少条」**。
 *     玩家拿不到「这批里 mandatory 3 条、optional 9 条」这种读数，只能一条条翻。
 *   · `injection-receipt-facets.js`（L22-O2）虽然叫 facets，但它汇总的是**注入回执的六条路径**
 *     是否齐备（present / missing），不是把一批记忆行按字段聚合。
 *   · `cognitive-horizon-bucket-filter.js` 做的是时间桶过滤，同样不是聚合。
 *   所以「一批行按字段各有多少条、缺这个字段的有几条、一个字段是多值怎么算、
 *   选了某个取值之后还剩几条」这四件事，仓里没有出口。
 *
 * 【四道闸】
 *   (1) **缺字段单独一桶**：没有这个字段的行不进任何一个取值桶，而是进 `missing`，
 *       否则「一批里 3 条没层」会被读成「这批只有 7 条」。
 *   (2) **多值按行计一次**：字段值是数组时，同一行里重复的取值只算一次（`multiDup` 另报），
 *       且 `count` 之和可以大于行数——那说明这个字段是多值的，页面必须写出来。
 *   (3) **收窄是减法且可回放**：每一步都记 before/after，after 不得大于 before；
 *       收窄到 0 条要说「这次筛选一条也不匹配」，不是「这批没有行」。
 *   (4) **选择项必须来自已声明的字段**：选了没声明的字段就 broken（先修账，不猜玩家想筛什么）。
 *
 * 【三态纪律】
 *   · `undefined`（缺这个字段）/ `null` / `''`（空串）/`0` 四种桶用 kind 分开，绝不合并；
 *   · 取值桶有上限，超了报 `moreValues`（截断不得与「就这么多」同形）；
 *   · 自证两档：给原始行 → `recomputed` 真重算；只给结果 → `internal` 只验账平并**明说**。
 *
 * 【边界（如实登记）】
 *   纯函数：不读时钟、不用随机数、不用正则、不写任何存储（`applied` 恒 false）；绝不抛；
 *   有界：每字段最多 maxValues 个取值桶、收窄步骤最多 8 步、id 样本最多 200 条；
 *   不做语义解释（字段名是什么含义、取值该不该合并，是本页之外的知识）；实机未验。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaSearchFacets = factory();
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    var VERSION = '1.0.0-l30fa13';
    var NL = String.fromCharCode(10);
    var SEP = String.fromCharCode(1);
    var MAX_VALUES = 12;
    var MAX_STEPS = 8;
    var MAX_IDS = 200;

    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v === null || v === undefined ? '' : String(v); }
    function numOf(v) { var n = Number(v); return isFinite(n) ? n : 0; }

    function kindOf(v) {
        if (v === undefined) return 'missing';
        if (v === null) return 'null';
        if (Array.isArray(v)) return 'array';
        var t = typeof v;
        if (t === 'number') return isFinite(v) ? 'number' : 'number-nan';
        return t;
    }

    /** 取值桶 id：类型 + 值，四种空态各自成桶（null / '' / 0 / 缺失 不同形）。 */
    function bucketId(v) {
        var k = kindOf(v);
        if (k === 'missing') return k + SEP;
        if (k === 'null') return k + SEP;
        if (k === 'number') return 'number' + SEP + String(v);
        if (k === 'number-nan') return 'number-nan' + SEP;
        if (k === 'boolean') return 'boolean' + SEP + String(v);
        return k + SEP + textOf(v);
    }

    function facetName(f) {
        if (typeof f === 'string') return f;
        var o = objOf(f);
        return o ? textOf(o.field || o.name) : '';
    }

    /** 声明面的规范化：字符串数组 / {field} 数组都收；空名与重名都记下来。 */
    function normFields(fields) {
        var out = { names: [], blank: 0, dup: [], declared: false, multi: {} };
        if (!Array.isArray(fields)) return out;
        out.declared = true;
        for (var i = 0; i < fields.length; i++) {
            var name = facetName(fields[i]);
            if (!name) { out.blank++; continue; }
            var o = objOf(fields[i]);
            var seen = false;
            for (var j = 0; j < out.names.length; j++) { if (out.names[j] === name) { seen = true; break; } }
            if (seen) {
                var dupSeen = false;
                for (var q = 0; q < out.dup.length; q++) { if (out.dup[q] === name) { dupSeen = true; break; } }
                if (!dupSeen) out.dup.push(name);
                continue;
            }
            out.names.push(name);
            out.multi[name] = !!(o && o.multi === true);
        }
        return out;
    }

    /** 选面规范化：{field, ids[]} 列表；也接受单个 {field, id}。 */
    function normSelect(select) {
        var out = { steps: [], bad: [] };
        var list = Array.isArray(select) ? select : (objOf(select) ? [select] : []);
        for (var i = 0; i < list.length; i++) {
            var s = objOf(list[i]);
            if (!s) { out.bad.push('select-not-object'); continue; }
            var field = textOf(s.field);
            if (!field) { out.bad.push('select-without-field'); continue; }
            var ids = [];
            if (s.id !== undefined && s.id !== null) ids.push(textOf(s.id));
            var arr = Array.isArray(s.ids) ? s.ids : (Array.isArray(s.values) ? s.values : []);
            for (var j = 0; j < arr.length; j++) {
                var id = textOf(arr[j]);
                var has = false;
                for (var q = 0; q < ids.length; q++) { if (ids[q] === id) { has = true; break; } }
                if (!has && id) ids.push(id);
            }
            if (!ids.length) { out.bad.push('select-without-id:' + field); continue; }
            out.steps.push({ field: field, ids: ids });
        }
        return out;
    }

    /** 取一行的取值桶 id 列表（数组取值按元素展开，行内去重；缺字段/空数组都进 missing）。 */
    function idsOf(row, field) {
        var o = objOf(row) || {};
        if (!Object.prototype.hasOwnProperty.call(o, field)) return { ids: [], missing: true, dup: 0, empty: false };
        var v = o[field];
        if (v === undefined) return { ids: [], missing: true, dup: 0, empty: false };
        if (!Array.isArray(v)) return { ids: [bucketId(v)], missing: false, dup: 0, empty: false };
        if (!v.length) return { ids: [], missing: false, dup: 0, empty: true };
        var ids = [];
        var dup = 0;
        for (var i = 0; i < v.length; i++) {
            var id = bucketId(v[i]);
            var seen = false;
            for (var j = 0; j < ids.length; j++) { if (ids[j] === id) { seen = true; break; } }
            if (seen) { dup++; continue; }
            ids.push(id);
        }
        return { ids: ids, missing: false, dup: dup, empty: false };
    }

    /** 一个字段的分面：取值桶 + 缺失 / 多值 / 空数组 / 行内重复。 */
    function facetOf(rows, field, maxValues) {
        var buckets = {};
        var order = [];
        var missing = 0;
        var emptyArr = 0;
        var multiRows = 0;
        var dupInRow = 0;
        for (var i = 0; i < rows.length; i++) {
            var got = idsOf(rows[i], field);
            if (got.missing) { missing++; continue; }
            if (got.empty) { emptyArr++; continue; }
            if (got.ids.length > 1) multiRows++;
            dupInRow += got.dup;
            for (var j = 0; j < got.ids.length; j++) {
                var id = got.ids[j];
                if (buckets[id] === undefined) {
                    buckets[id] = { id: id, kind: textOf(id).split(SEP)[0], value: textOf(id).slice(textOf(id).indexOf(SEP) + 1), count: 0 };
                    order.push(id);
                }
                buckets[id].count++;
            }
        }
        var all = [];
        for (var k = 0; k < order.length; k++) all.push(buckets[order[k]]);
        all.sort(function (a, b) {
            if (b.count !== a.count) return b.count - a.count;
            return a.id < b.id ? -1 : (a.id > b.id ? 1 : 0);
        });
        var cap = numOf(maxValues) > 0 ? Math.floor(numOf(maxValues)) : MAX_VALUES;
        var kept = all.slice(0, cap);
        return {
            field: field,
            values: kept,
            valueCount: all.length,
            moreValues: Math.max(0, all.length - kept.length),
            missing: missing,
            emptyArray: emptyArr,
            multiRows: multiRows,
            dupInRow: dupInRow,
            countedRows: rows.length - missing - emptyArr
        };
    }

    /** 按步骤收窄：逐条件**与**语义，每一步记 before/after。 */
    function narrowOf(rows, steps) {
        var cur = rows.slice();
        var trace = [];
        for (var i = 0; i < steps.length; i++) {
            var st = steps[i];
            var before = cur.length;
            var keep = [];
            for (var j = 0; j < cur.length; j++) {
                var got = idsOf(cur[j], st.field);
                if (got.missing) continue;
                var hit = false;
                for (var a = 0; a < got.ids.length && !hit; a++) {
                    for (var b = 0; b < st.ids.length; b++) {
                        if (got.ids[a] === st.ids[b]) { hit = true; break; }
                    }
                }
                if (hit) keep.push(cur[j]);
            }
            cur = keep;
            trace.push({ field: st.field, ids: st.ids.slice(), before: before, after: cur.length });
        }
        return { rows: cur, trace: trace };
    }

    /** 主入口：一批行 + 声明面 + 选择面 -> 分面表 + 收窄结果 + 六档 face。 */
    function plan(input) {
        var inp = objOf(input) || {};
        var rawRows = inp.rows;
        var fields = normFields(inp.fields);
        var select = normSelect(inp.select);
        var res = {
            kind: 'search-facets', version: VERSION, applied: false,
            face: '', why: '',
            rowCount: Array.isArray(rawRows) ? rawRows.length : 0,
            fields: fields.names.slice(),
            facets: [],
            totalValues: 0,
            select: select.steps,
            selectBad: select.bad.slice(),
            narrowed: null,
            rowIds: [],
            rowIdsTruncated: false,
            problems: []
        };

        if (!Array.isArray(rawRows)) {
            res.face = 'absent';
            res.why = '没给这批行（数组）——分面算不出来，不是「一个取值都没有」';
            return res;
        }
        if (!fields.declared || !fields.names.length) {
            res.face = 'broken';
            res.why = fields.declared
                ? ('声明面里没有可用的字段名' + (fields.blank ? ('（' + fields.blank + ' 个空名）') : ''))
                : '没声明按哪些字段分面——先说要按什么分';
            return res;
        }
        if (fields.dup.length) {
            res.face = 'broken';
            res.why = '同一字段声明了两次：' + fields.dup.join('、');
            return res;
        }
        var badSelect = select.bad.slice();
        for (var s = 0; s < select.steps.length; s++) {
            var decl = false;
            for (var t = 0; t < fields.names.length; t++) { if (fields.names[t] === select.steps[s].field) { decl = true; break; } }
            if (!decl) badSelect.push('select-undeclared-field:' + select.steps[s].field);
        }
        if (badSelect.length) {
            res.face = 'broken';
            res.selectBad = badSelect;
            res.why = '选择面有问题（先修账，不猜）：' + badSelect.join('、');
            return res;
        }
        if (!rawRows.length) {
            res.face = 'empty';
            res.why = '这批行是空的（0 行）——没有东西可分，不是「全都不匹配」';
            return res;
        }

        var maxValues = inp.maxValues;
        for (var i = 0; i < fields.names.length; i++) {
            var f = facetOf(rawRows, fields.names[i], maxValues);
            res.facets.push(f);
            res.totalValues += f.valueCount;
        }

        var steps = select.steps.slice(0, MAX_STEPS);
        res.selectTruncated = select.steps.length > steps.length;
        var nar = narrowOf(rawRows, steps);
        var matchedIds = [];
        for (var m = 0; m < nar.rows.length; m++) {
            var id = '';
            var o = objOf(nar.rows[m]) || {};
            var cands = [o.id, o.key, o.rowId, o.uid];
            for (var c = 0; c < cands.length; c++) {
                var tv = textOf(cands[c]);
                if (tv) { id = tv; break; }
            }
            matchedIds.push(id);
        }
        res.narrowed = {
            matched: nar.rows.length,
            dropped: rawRows.length - nar.rows.length,
            trace: nar.trace,
            ids: matchedIds.slice(0, MAX_IDS),
            idsTruncated: matchedIds.length > MAX_IDS,
            allIdsKnown: matchedIds.every(function (x) { return !!x; })
        };
        res.rowIds = matchedIds.slice(0, MAX_IDS);

        if (!steps.length) {
            res.face = 'open';
            res.why = '没选任何取值：' + rawRows.length + ' 行全在，' + fields.names.length + ' 个字段共 ' + res.totalValues + ' 个取值';
            return res;
        }
        if (!nar.rows.length) {
            res.face = 'narrowed';
            res.why = '收窄到 0 条：不是这批没有行（这批 ' + rawRows.length + ' 行），是这次筛选一条也不匹配';
            return res;
        }
        res.face = 'narrowed';
        res.why = '收窄到 ' + nar.rows.length + ' 条（原 ' + rawRows.length + ' 行，剔掉 ' + (rawRows.length - nar.rows.length) + ' 行）';
        return res;
    }

    function stateLine(result) {
        var r = objOf(result);
        if (!r) return '没有读数';
        return (textOf(r.face) + '：' + textOf(r.why));
    }

    /**
     * 自证：给原始行就真重算（recomputed）；否则只验账平（internal）并明说验不了内容。
     */
    function verify(result, rows, fields, select) {
        var r = objOf(result);
        if (!r) return { ok: false, mode: 'none', problems: ['no-result'], checked: 0 };
        var problems = [];
        var facets = listOf(r.facets);
        var nar = objOf(r.narrowed) || {};
        var trace = listOf(nar.trace);
        var steps = listOf(r.select);

        function n(v) { return numOf(v); }

        if (r.applied !== false) problems.push('applied-not-false');
        if (r.face === 'open' && steps.length) problems.push('face-open-with-selection');
        if (r.face === 'narrowed' && !steps.length) problems.push('face-narrowed-without-selection');
        if (r.face === 'empty' && n(r.rowCount)) problems.push('face-empty-with-rows');
        if (r.face === 'absent' && n(r.rowCount)) problems.push('face-absent-with-rows');
        if (r.face === 'narrowed' && n(nar.matched) > n(r.rowCount)) problems.push('matched-over-rows');

        // 每个字段：取值桶计数 + 缺失桶 + 多值/重复桶 + 截断
        for (var i = 0; i < facets.length; i++) {
            var f = objOf(facets[i]) || {};
            var vals = listOf(f.values);
            var sum = 0;
            for (var j = 0; j < vals.length; j++) {
                var v = objOf(vals[j]) || {};
                var c = n(v.count);
                if (c < 1) problems.push('value-count-below-one:' + textOf(f.field) + '/' + textOf(v.id));
                if (!textOf(v.id)) problems.push('value-without-id:' + textOf(f.field));
                if (!textOf(v.kind)) problems.push('value-without-kind:' + textOf(f.field) + '/' + textOf(v.id));
                sum += c;
            }
            if (sum + n(f.moreValues) > n(f.countedRows) * Math.max(1, n(f.multiRows))) problems.push('facet-over-count:' + textOf(f.field));
            if (n(f.missing) + n(f.emptyArray) + n(f.countedRows) !== n(r.rowCount)) problems.push('facet-coverage-drift:' + textOf(f.field));
            if (n(f.valueCount) - vals.length !== n(f.moreValues)) problems.push('facet-cap-drift:' + textOf(f.field));
            if (n(f.multiRows) === 0 && n(f.dupInRow)) problems.push('dup-without-multi:' + textOf(f.field));
            if (sum > n(r.rowCount)) {
                if (n(f.multiRows) === 0) problems.push('facet-sum-over-rows-without-multi:' + textOf(f.field));
                if (listOf(f.values).length === n(f.valueCount) && !(sum === n(f.countedRows))) problems.push('facet-sum-drift:' + textOf(f.field));
            }
            // 单值字段且未截断时，桶和必须等于被计行数
            if (n(f.multiRows) === 0 && n(f.moreValues) === 0 && sum !== n(f.countedRows)) problems.push('facet-sum-drift:' + textOf(f.field));
        }

        // 收窄步骤：单调递减、字段已声明、后一步不得比前一步多
        var prev = n(r.rowCount);
        for (var k = 0; k < trace.length; k++) {
            var st = objOf(trace[k]) || {};
            if (n(st.before) > prev) problems.push('step-before-drift:' + textOf(st.field));
            if (n(st.after) > n(st.before)) problems.push('step-grew:' + textOf(st.field));
            var declared = false;
            for (var q = 0; q < listOf(r.fields).length; q++) { if (listOf(r.fields)[q] === st.field) { declared = true; break; } }
            if (!declared) problems.push('step-undeclared-field:' + textOf(st.field));
            prev = n(st.after);
        }
        if (trace.length && n(nar.matched) !== n(trace[trace.length - 1].after)) problems.push('matched-drift');
        if (!trace.length && steps.length) problems.push('selection-without-trace');
        // 只在真分过类的面上验守恒：absent / broken 面根本没分类，守恒无从谈起。
        if ((r.face === 'open' || r.face === 'narrowed') && n(nar.dropped) + n(nar.matched) !== n(r.rowCount)) problems.push('narrowed-conservation-drift');
        if (listOf(nar.ids).length > MAX_IDS) problems.push('ids-over-cap');
        if (n(nar.matched) < listOf(nar.ids).length) problems.push('ids-more-than-matched');

        var mode = 'internal';
        if (Array.isArray(rows) && Array.isArray(fields)) {
            mode = 'recomputed';
            var again = plan({ rows: rows, fields: fields, select: select === undefined ? r.select : select, maxValues: r.maxValues });
            if (again.face !== r.face) problems.push('recompute-face-drift');
            if (listOf(again.facets).length !== facets.length) problems.push('recompute-facet-count');
            for (var a = 0; a < facets.length && a < listOf(again.facets).length; a++) {
                var f1 = objOf(listOf(again.facets)[a]) || {};
                var f2 = objOf(facets[a]) || {};
                if (textOf(f1.field) !== textOf(f2.field)) { problems.push('recompute-field-order'); continue; }
                if (n(f1.missing) !== n(f2.missing)) problems.push('recompute-missing-drift:' + textOf(f2.field));
                if (n(f1.valueCount) !== n(f2.valueCount)) problems.push('recompute-value-count-drift:' + textOf(f2.field));
                if (n(f1.multiRows) !== n(f2.multiRows)) problems.push('recompute-multi-drift:' + textOf(f2.field));
                var v1 = listOf(f1.values);
                var v2 = listOf(f2.values);
                for (var b = 0; b < v2.length; b++) {
                    var o1 = objOf(v1[b]) || {};
                    var o2 = objOf(v2[b]) || {};
                    if (textOf(o1.id) !== textOf(o2.id) || n(o1.count) !== n(o2.count)) { problems.push('recompute-bucket-drift:' + textOf(f2.field)); break; }
                }
            }
            if (n((objOf(again.narrowed) || {}).matched) !== n(nar.matched)) problems.push('recompute-matched-drift');
        }

        return { ok: problems.length === 0, mode: mode, problems: problems, checked: facets.length + trace.length };
    }

    /** 导出：md（默认）/ tsv。截断与缺失都写出来。 */
    function exportText(result, opts) {
        var r = objOf(result);
        var o = objOf(opts) || {};
        var fmt = textOf(o.format) || 'md';
        if (!r) return '（没有读数可导出）';
        var facets = listOf(r.facets);
        var nar = objOf(r.narrowed) || {};
        var lines = [];
        if (fmt === 'tsv') {
            lines.push(['field', 'bucket', 'kind', 'value', 'count'].join('\t'));
            for (var i = 0; i < facets.length; i++) {
                var f = objOf(facets[i]) || {};
                var vals = listOf(f.values);
                for (var j = 0; j < vals.length; j++) {
                    var v = objOf(vals[j]) || {};
                    lines.push([textOf(f.field), textOf(v.id), textOf(v.kind), textOf(v.value), textOf(v.count)].join('\t'));
                }
                if (numOf(f.missing)) lines.push([textOf(f.field), 'missing', 'missing', '（缺这个字段）', textOf(f.missing)].join('\t'));
                if (numOf(f.moreValues)) lines.push([textOf(f.field), '#more', '', '其余未列', textOf(f.moreValues)].join('\t'));
            }
            return lines.join(NL);
        }
        lines.push('# 搜索分面');
        lines.push('');
        lines.push('- 状态：' + textOf(r.face) + '（' + textOf(r.why) + '）');
        lines.push('- 这批：' + textOf(r.rowCount) + ' 行 / ' + textOf(listOf(r.fields).length) + ' 个字段');
        if (r.face === 'absent' || r.face === 'broken') return lines.join(NL);
        for (var a = 0; a < facets.length; a++) {
            var fa = objOf(facets[a]) || {};
            lines.push('');
            lines.push('## ' + textOf(fa.field) + '（取值 ' + textOf(fa.valueCount) + ' 个，计入 ' + textOf(fa.countedRows) + ' 行）');
            if (!listOf(fa.values).length) lines.push('（没有取值）');
            else {
                lines.push('| 取值 | 类型 | 条数 |');
                lines.push('| --- | --- | --- |');
                var vv = listOf(fa.values);
                for (var b = 0; b < vv.length; b++) {
                    lines.push('| ' + (textOf(vv[b].value) === '' ? '（空）' : textOf(vv[b].value)) + ' | ' + textOf(vv[b].kind) + ' | ' + textOf(vv[b].count) + ' |');
                }
            }
            if (numOf(fa.moreValues)) lines.push('（另有 ' + textOf(fa.moreValues) + ' 个取值未列出）');
            if (numOf(fa.missing)) lines.push('缺这个字段：' + textOf(fa.missing) + ' 行');
            if (numOf(fa.emptyArray)) lines.push('空数组：' + textOf(fa.emptyArray) + ' 行');
            if (numOf(fa.multiRows)) lines.push('多值行：' + textOf(fa.multiRows) + ' 行（每行每个取值只计一次）');
            if (numOf(fa.dupInRow)) lines.push('行内重复取值：' + textOf(fa.dupInRow) + ' 次（已折叠）');
        }
        lines.push('');
        lines.push('## 收窄');
        var tr = listOf(nar.trace);
        if (!tr.length) lines.push('（没选任何取值：' + textOf(r.rowCount) + ' 行全在）');
        else {
            lines.push('| 字段 | 选的取值 | 之前 | 之后 |');
            lines.push('| --- | --- | --- | --- |');
            for (var t = 0; t < tr.length; t++) {
                lines.push('| ' + textOf(tr[t].field) + ' | ' + listOf(tr[t].ids).join('、') + ' | ' + textOf(tr[t].before) + ' | ' + textOf(tr[t].after) + ' |');
            }
            lines.push('');
            lines.push('结果：' + textOf(nar.matched) + ' 条（剔掉 ' + textOf(nar.dropped) + ' 条）');
        }
        return lines.join(NL);
    }

    return Object.freeze({
        VERSION: VERSION, maxValues: MAX_VALUES, maxSteps: MAX_STEPS, maxIds: MAX_IDS,
        kindOf: kindOf, bucketId: bucketId, idsOf: idsOf, facetOf: facetOf,
        narrowOf: narrowOf, plan: plan, stateLine: stateLine,
        verify: verify, exportText: exportText
    });
}));