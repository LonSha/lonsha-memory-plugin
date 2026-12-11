/* ============================================================
 * snapshot-row-diff.js — [L30-FA12] 记忆快照逐行对比（Q60 的算账内核）
 * ------------------------------------------------------------
 * 【为什么另起一个出口，而不是复用 snapshot-checkpoint.js】
 *   仓里已有两套对照，但都不是「记忆行」的账：
 *     · `diffPayloads`      —— 键面 + 字节 + 代际（`{balance:100}` vs `{balance:900}` 零读数）；
 *     · `diffPayloadsDeep`  —— 载荷对象内部的**路径级**深比较（changes[] / sets[] / capped[]）。
 *   两者都按「键 / 路径」组织，回答的是「这个对象里哪条路径变了」。
 *   本包要回答的是另一件事：**两份快照里，哪几行记忆是新的、哪几行没了、哪几行改了哪一格**。
 *   行的身份是行自己的 id（不是路径），两侧并排，逐行点名，且能导出。
 *   就地改 diffPayloadsDeep 会把既有判据（v3237 F 组 / v3239 B3、B4 / v3252 F7）的含义改掉，
 *   那是「同一处改动静默改掉既有断言」，本仓已经治过好几轮。
 *
 * 【口径：两侧都要给，缺一侧不是「没差异」】
 *   只给 after 不给 before，能算出的只有「after 有几行」，不能算「新增了几行」——
 *   那需要知道 before 有什么。所以缺任一侧一律 `absent`，并点名缺的是哪一侧。
 *
 * 【三态纪律】
 *   ① 行的三种来源不同形：`missing`（源里根本没这项）/ `null`（有这项、值是空）/
 *      `0`、`''`（有这项、值是空串或零）——必靠 kindOf + sig 分开，不许压成「空」；
 *   ② 统计口径三态可分：`truncated` 为真时**其余没列**（如实报数），
 *      绝不与「就这么多」同形（`truncatedCounts` 每桶各自报）；
 *   ③ 自证两档：拿到原始两侧 → `mode:'recomputed'`（真重算再逐项对）；
 *      只拿到结果 → `mode:'internal'`（只能验账平，**不能**验内容，如实说）。
 *
 * 【边界（如实登记）】
 *   · 纯函数：不读时钟、不用随机数、不用正则、不写任何 store（`applied` 恒 false）；
 *   · 绝不抛：任何畸形输入都收敛成 face + why；
 *   · 有界：每桶最多 maxRows 行、每行最多 maxFields 格、每格文本 clip 到 40 字、
 *     深比较深度 4、未变 id 样本 50 条；
 *   · 只认行对象上的 id / key / rowId 作身份，不做语义猜测（那是各域自己的知识）；
 *   · 实机未验。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaSnapshotRowDiff = factory();
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    var VERSION = '1.0.0-l30fa12';
    var NL = String.fromCharCode(10);
    var MAX_ROWS = 200;
    var MAX_FIELDS = 12;
    var MAX_DEPTH = 4;
    var MAX_TEXT = 40;
    var MAX_UNCHANGED_SAMPLE = 50;

    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v === null || v === undefined ? '' : String(v); }
    function numOf(v) { var n = Number(v); return isFinite(n) ? n : 0; }

    /** 值类型：missing / null / string / number / number-nan / boolean / array / object / ... */
    function kindOf(v) {
        if (v === undefined) return 'missing';
        if (v === null) return 'null';
        if (Array.isArray(v)) return 'array';
        var t = typeof v;
        if (t === 'number') return isFinite(v) ? 'number' : 'number-nan';
        if (t === 'string' || t === 'boolean' || t === 'object' || t === 'function' || t === 'symbol') return t;
        return t;
    }

    /**
     * 值的规范签名：同签名 <=> 同值（在深度上限内）。
     * 深度到顶不假装相等，写成 'depth-limit' —— 「没看下去」不与「一样」同形。
     */
    function sig(v, depth) {
        var d = depth === undefined ? 0 : depth;
        var k = kindOf(v);
        if (k === 'missing') return 'u:';
        if (k === 'null') return 'n:';
        if (k === 'string') return 's:' + v;
        if (k === 'number') return 'd:' + String(v);
        if (k === 'number-nan') return 'd:NaN';
        if (k === 'boolean') return 'b:' + String(v);
        if (k === 'function' || k === 'symbol') return k + ':' + textOf(v && v.name);
        if (d >= MAX_DEPTH) return 'depth-limit:' + k;
        if (k === 'array') {
            var parts = [];
            for (var i = 0; i < v.length; i++) parts.push(sig(v[i], d + 1));
            return 'a:[' + parts.join(',') + ']';
        }
        if (k === 'object') {
            var keys = [];
            for (var key in v) { if (Object.prototype.hasOwnProperty.call(v, key)) keys.push(key); }
            keys.sort();
            var out = [];
            for (var j = 0; j < keys.length; j++) out.push(keys[j] + '=' + sig(v[keys[j]], d + 1));
            return 'o:{' + out.join(',') + '}';
        }
        return k + ':?';
    }

    /** 给玩家看的短值：过长截断并留记号（截断不得与「就这么短」同形）。 */
    function clip(s, n) {
        var t = textOf(s);
        var lim = n === undefined ? MAX_TEXT : n;
        if (t.length <= lim) return t;
        return t.slice(0, lim) + '…';
    }

    /** 一格里给页面/导出用的三件套：类型 + 短文本 + 是否被截断。 */
    function cellOf(v) {
        var k = kindOf(v);
        var raw = k === 'missing' ? '' : (k === 'null' ? 'null' : (typeof v === 'object' ? sig(v, MAX_DEPTH - 1) : textOf(v)));
        var full = textOf(raw);
        return {
            kind: k,
            value: clip(full),
            truncated: full.length > MAX_TEXT
        };
    }

    /** 行身份：id / key / rowId，只认这三个字段（不做语义猜测）。 */
    function idOf(row) {
        var o = objOf(row);
        if (!o) return '';
        var cands = [o.id, o.key, o.rowId];
        for (var i = 0; i < cands.length; i++) {
            var v = cands[i];
            if (v === undefined || v === null) continue;
            if (typeof v === 'object') continue;
            var t = textOf(v);
            if (t) return t;
        }
        return '';
    }

    /** 行摘要：优先 name/text/title/summary/preview，退化为「（无摘要）」。 */
    function labelOf(row) {
        var o = objOf(row) || {};
        var cands = [o.name, o.title, o.text, o.summary, o.preview, o.label];
        for (var i = 0; i < cands.length; i++) {
            var t = textOf(cands[i]);
            if (t) return clip(t, MAX_TEXT);
        }
        return '（无摘要）';
    }

    /** 把一侧整理成 {given, rows, reason, noId, dupIds, order, byId}。 */
    function normSide(side, tag) {
        var out = {
            tag: textOf(tag), given: false, rows: [], reason: '', noId: 0,
            dupIds: [], order: [], byId: {}, invalid: 0
        };
        if (side === undefined || side === null) { out.reason = 'missing-side'; return out; }
        out.given = true;
        var rows = null;
        if (Array.isArray(side)) rows = side;
        else {
            var o = objOf(side);
            if (o) {
                if (Array.isArray(o.rows)) rows = o.rows;
                else if (Array.isArray(o.items)) rows = o.items;
                else if (Array.isArray(o.entries)) rows = o.entries;
            }
        }
        if (!rows) { out.reason = 'no-rows-array'; return out; }
        out.rows = rows;
        for (var i = 0; i < rows.length; i++) {
            var row = rows[i];
            if (!objOf(row)) { out.invalid++; continue; }
            var id = idOf(row);
            if (!id) { out.noId++; continue; }
            if (Object.prototype.hasOwnProperty.call(out.byId, id)) {
                var seen = false;
                for (var q = 0; q < out.dupIds.length; q++) { if (out.dupIds[q] === id) { seen = true; break; } }
                if (!seen) out.dupIds.push(id);
                continue;
            }
            out.byId[id] = row;
            out.order.push(id);
        }
        out.dupIds.sort();
        return out;
    }

    /** 两侧同 id 的字段级差异（逐格）。 */
    function fieldDiff(beforeRow, afterRow) {
        var b = objOf(beforeRow) || {};
        var a = objOf(afterRow) || {};
        var names = [];
        var seen = {};
        var k;
        for (k in b) { if (Object.prototype.hasOwnProperty.call(b, k) && !seen[k]) { seen[k] = true; names.push(k); } }
        for (k in a) { if (Object.prototype.hasOwnProperty.call(a, k) && !seen[k]) { seen[k] = true; names.push(k); } }
        names.sort();
        var all = [];
        for (var i = 0; i < names.length; i++) {
            var f = names[i];
            if (f === 'id' || f === 'key' || f === 'rowId') continue;
            var bv = b[f];
            var av = a[f];
            if (sig(bv) === sig(av)) continue;
            all.push({
                field: f,
                before: cellOf(bv),
                after: cellOf(av),
                kindChanged: kindOf(bv) !== kindOf(av)
            });
        }
        var kept = all.slice(0, MAX_FIELDS);
        return { fields: kept, fieldCount: all.length, moreFields: Math.max(0, all.length - kept.length) };
    }

    /** 主入口：两份快照 -> 新增 / 消失 / 变更 / 未变 + 五档 face。 */
    function plan(input) {
        var inp = objOf(input) || {};
        var maxRows = numOf(inp.maxRows) > 0 ? Math.floor(numOf(inp.maxRows)) : MAX_ROWS;
        var before = normSide(inp.before, 'before');
        var after = normSide(inp.after, 'after');
        var res = {
            kind: 'snapshot-row-diff', version: VERSION, applied: false,
            face: '', why: '', maxRows: maxRows,
            beforeCount: before.rows.length, afterCount: after.rows.length,
            counts: {
                beforeRows: before.rows.length, afterRows: after.rows.length,
                added: 0, removed: 0, changed: 0, unchanged: 0, fields: 0,
                invalidRows: before.invalid + after.invalid,
                noId: before.noId + after.noId
            },
            rows: { added: [], removed: [], changed: [] },
            ids: { added: [], removed: [], changed: [] },
            unchangedIds: [], unchangedIdsTruncated: false,
            truncatedCounts: { added: 0, removed: 0, changed: 0 },
            capped: false,
            dupIds: before.dupIds.concat(after.dupIds),
            sides: {
                before: { given: before.given, reason: before.reason, count: before.rows.length, order: before.order },
                after: { given: after.given, reason: after.reason, count: after.rows.length, order: after.order }
            }
        };

        if (!before.given || !after.given) {
            res.face = 'absent';
            res.why = !before.given && !after.given ? '两侧都没给' : (!before.given ? '没给 before（只给 after 算不出新增）' : '没给 after（只给 before 算不出消失）');
            return res;
        }
        if (before.reason || after.reason) {
            res.face = 'absent';
            res.why = (before.reason ? ('before ' + before.reason) : '') + (before.reason && after.reason ? ' / ' : '') + (after.reason ? ('after ' + after.reason) : '');
            return res;
        }
        if (res.dupIds.length || res.counts.noId) {
            res.face = 'broken';
            res.why = (res.dupIds.length ? ('同一 id 出现多次：' + res.dupIds.slice(0, 6).join('、')) : '') +
                (res.dupIds.length && res.counts.noId ? '；' : '') +
                (res.counts.noId ? (res.counts.noId + ' 行没有 id（行身份不明无法对齐）') : '') +
                '——先修账再对比';
            return res;
        }

        var addedIds = [];
        var changedIds = [];
        var unchangedIds = [];
        for (var i = 0; i < after.order.length; i++) {
            var id = after.order[i];
            if (!Object.prototype.hasOwnProperty.call(before.byId, id)) { addedIds.push(id); continue; }
            var fd = fieldDiff(before.byId[id], after.byId[id]);
            if (!fd.fieldCount) { unchangedIds.push(id); continue; }
            changedIds.push({ id: id, fd: fd, row: after.byId[id] });
        }
        var removedIds = [];
        for (var j = 0; j < before.order.length; j++) {
            if (!Object.prototype.hasOwnProperty.call(after.byId, before.order[j])) removedIds.push(before.order[j]);
        }

        res.ids.added = addedIds;
        res.ids.removed = removedIds;
        res.ids.changed = changedIds.map(function (x) { return x.id; });

        var cutAdded = addedIds.slice(0, maxRows);
        var cutRemoved = removedIds.slice(0, maxRows);
        var cutChanged = changedIds.slice(0, maxRows);

        res.rows.added = cutAdded.map(function (x) { return { id: x, label: labelOf(after.byId[x]) }; });
        res.rows.removed = cutRemoved.map(function (x) { return { id: x, label: labelOf(before.byId[x]) }; });
        res.rows.changed = cutChanged.map(function (x) {
            return {
                id: x.id,
                label: labelOf(x.row),
                fieldCount: x.fd.fieldCount,
                moreFields: x.fd.moreFields,
                fields: x.fd.fields.map(function (f) {
                    return {
                        field: f.field, kindChanged: f.kindChanged,
                        before: f.before, after: f.after
                    };
                })
            };
        });

        res.truncatedCounts.added = Math.max(0, addedIds.length - cutAdded.length);
        res.truncatedCounts.removed = Math.max(0, removedIds.length - cutRemoved.length);
        res.truncatedCounts.changed = Math.max(0, changedIds.length - cutChanged.length);
        res.capped = res.truncatedCounts.added + res.truncatedCounts.removed + res.truncatedCounts.changed > 0;

        var fieldsTotal = 0;
        for (var m = 0; m < changedIds.length; m++) fieldsTotal += changedIds[m].fd.fieldCount;

        res.counts.added = addedIds.length;
        res.counts.removed = removedIds.length;
        res.counts.changed = changedIds.length;
        res.counts.unchanged = unchangedIds.length;
        res.counts.fields = fieldsTotal;

        var sample = unchangedIds.slice(0, MAX_UNCHANGED_SAMPLE);
        res.unchangedIds = sample;
        res.unchangedIdsTruncated = unchangedIds.length > sample.length;

        if (!res.beforeCount && !res.afterCount) {
            res.face = 'empty';
            res.why = '两侧都是空账（没有任何行）——没东西可比，不是「完全一样」';
            return res;
        }
        if (!res.counts.added && !res.counts.removed && !res.counts.changed) {
            res.face = 'same';
            res.why = '两侧 ' + res.afterCount + ' 行逐行对齐，没有新增、没有消失、没有改动';
            return res;
        }
        res.face = 'diff';
        res.why = '新增 ' + res.counts.added + ' / 消失 ' + res.counts.removed + ' / 变更 ' + res.counts.changed + ' / 未变 ' + res.counts.unchanged;
        return res;
    }

    /** 一句状态。 */
    function stateLine(result) {
        var r = objOf(result);
        if (!r) return '没有读数';
        var c = objOf(r.counts) || {};
        if (r.face === 'absent') return '缺账，比不了：' + textOf(r.why);
        if (r.face === 'broken') return '账本重复或缺 id，先修账：' + textOf(r.why);
        if (r.face === 'empty') return '两侧都是空账：' + textOf(r.why);
        if (r.face === 'same') return '逐行一致：' + textOf(r.why);
        return textOf(r.why) + (r.capped ? '（每桶最多列 ' + textOf(r.maxRows) + ' 行，余下只报数）' : '');
    }

    /**
     * 自证：
     *   · 给了原始两侧 -> 真重算再逐项对（mode='recomputed'）；
     *   · 只给结果     -> 只验账平（mode='internal'），并**明说**没验内容。
     */
    function verify(result, before, after) {
        var r = objOf(result);
        var problems = [];
        if (!r) return { ok: false, mode: 'none', problems: ['no-result'], checked: 0 };
        var c = objOf(r.counts) || {};
        var tr = objOf(r.truncatedCounts) || {};
        var rows = objOf(r.rows) || {};
        var ids = objOf(r.ids) || {};

        function n(v) { return numOf(v); }
        function arr(x) { return listOf(x); }

        var g = arr(rows.added).length;
        var rm = arr(rows.removed).length;
        var ch = arr(rows.changed).length;
        var pageSum = g + rm + ch;

        // 1. 桶内长度不得超过 maxRows
        var lim = n(r.maxRows) > 0 ? n(r.maxRows) : MAX_ROWS;
        if (g > lim) problems.push('added-over-cap');
        if (rm > lim) problems.push('removed-over-cap');
        if (ch > lim) problems.push('changed-over-cap');

        // 2. 三桶互斥（同一 id 不许落在两类里）
        var bucket = {};
        function mark(list, name) {
            for (var i = 0; i < list.length; i++) {
                var id = textOf(list[i]);
                if (!id) { problems.push(name + '-blank-id'); continue; }
                if (bucket[id] === undefined) bucket[id] = name;
                else problems.push('id-in-two-buckets:' + id);
            }
        }
        mark(arr(ids.added), 'added');
        mark(arr(ids.removed), 'removed');
        mark(arr(ids.changed), 'changed');

        // 3. 未变 id 不许与三桶相交
        var unch = arr(r.unchangedIds);
        for (var u = 0; u < unch.length; u++) {
            if (bucket[textOf(unch[u])] !== undefined) problems.push('unchanged-in-bucket:' + textOf(unch[u]));
        }
        if (n(c.unchanged) < unch.length) problems.push('unchanged-count-below-sample');

        // 4. 计数与名单一致（截断时只要求「名单 + 截断 = 计数」）
        if (n(tr.added) + g !== n(c.added)) problems.push('added-count-drift');
        if (n(tr.removed) + rm !== n(c.removed)) problems.push('removed-count-drift');
        if (n(tr.changed) + ch !== n(c.changed)) problems.push('changed-count-drift');

        // 5. 每个 changed 行至少要有一格差异；且每格前后签名必须不同
        var fieldsSeen = 0;
        for (var i2 = 0; i2 < arr(rows.changed).length; i2++) {
            var row = objOf(arr(rows.changed)[i2]);
            if (!row) { problems.push('changed-row-not-object'); continue; }
            var fs = arr(row.fields);
            if (n(row.fieldCount) < 1) problems.push('changed-without-field:' + textOf(row.id));
            if (!fs.length) problems.push('changed-without-field-list:' + textOf(row.id));
            if (fs.length > MAX_FIELDS) problems.push('fields-over-cap:' + textOf(row.id));
            if (n(row.fieldCount) - fs.length !== n(row.moreFields)) problems.push('more-fields-drift:' + textOf(row.id));
            for (var q = 0; q < fs.length; q++) {
                fieldsSeen++;
                var f = objOf(fs[q]) || {};
                var bb = objOf(f.before) || {};
                var aa = objOf(f.after) || {};
                if (textOf(bb.kind) === textOf(aa.kind) && textOf(bb.value) === textOf(aa.value) && bb.truncated !== true && aa.truncated !== true) {
                    problems.push('equal-cell-in-change:' + textOf(row.id) + '/' + textOf(f.field));
                }
                if (bb.kind === 'missing' && aa.kind === 'missing') problems.push('both-missing-cell:' + textOf(row.id) + '/' + textOf(f.field));
            }
        }
        if (!arr(rows.changed).length && n(c.fields)) problems.push('fields-without-changed-rows');

        // 6. 两侧行数守恒（用**全量计数**，不是可见行数——截断时可见的更少）
        //    只在「真分过类」的面上验：absent / broken 面根本没做分类，守恒无从谈起。
        var capped = r.capped === true;
        var classified = r.face !== 'absent' && r.face !== 'broken';
        if (classified) {
            var afterSum = n(c.added) + n(c.unchanged) + n(c.changed);
            var beforeSum = n(c.removed) + n(c.unchanged) + n(c.changed);
            if (!capped && afterSum !== n(c.afterRows)) problems.push('after-rows-unaccounted');
            if (!capped && beforeSum !== n(c.beforeRows)) problems.push('before-rows-unaccounted');
            if (afterSum > n(c.afterRows)) problems.push('after-rows-over');
            if (beforeSum > n(c.beforeRows)) problems.push('before-rows-over');
        }

        // 7. face 与读数一致（face 不许比读数更乐观）
        var total = n(c.added) + n(c.removed) + n(c.changed);
        if (r.face === 'same' && total > 0) problems.push('face-same-with-changes');
        if (r.face === 'diff' && total === 0) problems.push('face-diff-without-changes');
        if (r.face === 'empty' && (n(c.beforeRows) || n(c.afterRows))) problems.push('face-empty-with-rows');
        if (r.face === 'absent' && total > 0) problems.push('face-absent-with-changes');
        if (r.face === 'broken' && !arr(r.dupIds).length && !n(c.noId)) problems.push('face-broken-without-cause');
        if (r.applied !== false) problems.push('applied-not-false');

        // 8. 给了原始两侧就真重算
        var mode = 'internal';
        if (before !== undefined && after !== undefined) {
            mode = 'recomputed';
            var again = plan({ before: before, after: after, maxRows: r.maxRows });
            if (again.face !== r.face) problems.push('recompute-face-drift');
            if (n(again.counts.added) !== n(c.added)) problems.push('recompute-added-drift');
            if (n(again.counts.removed) !== n(c.removed)) problems.push('recompute-removed-drift');
            if (n(again.counts.changed) !== n(c.changed)) problems.push('recompute-changed-drift');
            if (n(again.counts.unchanged) !== n(c.unchanged)) problems.push('recompute-unchanged-drift');
            if (n(again.counts.fields) !== n(c.fields)) problems.push('recompute-fields-drift');
            var idSets = [['added', again.ids.added, arr(ids.added)], ['removed', again.ids.removed, arr(ids.removed)], ['changed', again.ids.changed, arr(ids.changed)]];
            for (var s = 0; s < idSets.length; s++) {
                var nm = idSets[s][0];
                var a1 = idSets[s][1];
                var a2 = idSets[s][2];
                if (a1.length !== a2.length) { problems.push('recompute-' + nm + '-id-count'); continue; }
                for (var z = 0; z < a1.length; z++) {
                    if (textOf(a1[z]) !== textOf(a2[z])) { problems.push('recompute-' + nm + '-id-order'); break; }
                }
            }
            if (listOf(again.unchangedIds).length !== unch.length) problems.push('recompute-unchanged-sample-drift');
        }

        return {
            ok: problems.length === 0, mode: mode, problems: problems,
            checked: pageSum + fieldsSeen, fields: fieldsSeen
        };
    }

    /** 导出：md（默认）/ tsv / json。三档都不许把「截断」写成「就这些」。 */
    function exportText(result, opts) {
        var r = objOf(result);
        var o = objOf(opts) || {};
        var fmt = textOf(o.format) || 'md';
        if (!r) return '（没有读数可导出）';
        if (fmt === 'json') {
            return JSON.stringify({
                face: r.face, why: r.why, counts: r.counts,
                truncatedCounts: r.truncatedCounts, capped: r.capped,
                added: r.rows.added, removed: r.rows.removed, changed: r.rows.changed
            });
        }
        var c = objOf(r.counts) || {};
        var tr = objOf(r.truncatedCounts) || {};
        var rows = objOf(r.rows) || {};
        var lines = [];
        if (fmt === 'tsv') {
            lines.push(['bucket', 'id', 'field', 'before', 'after', 'label'].join('\t'));
            var add = listOf(rows.added);
            for (var i = 0; i < add.length; i++) lines.push(['added', textOf(add[i].id), '', '', '', textOf(add[i].label)].join('\t'));
            var rem = listOf(rows.removed);
            for (var j = 0; j < rem.length; j++) lines.push(['removed', textOf(rem[j].id), '', '', '', textOf(rem[j].label)].join('\t'));
            var cha = listOf(rows.changed);
            for (var k = 0; k < cha.length; k++) {
                var fs = listOf(cha[k].fields);
                for (var f = 0; f < fs.length; f++) {
                    lines.push(['changed', textOf(cha[k].id), textOf(fs[f].field), textOf(fs[f].before.kind) + ':' + textOf(fs[f].before.value), textOf(fs[f].after.kind) + ':' + textOf(fs[f].after.value), textOf(cha[k].label)].join('\t'));
                }
                if (!fs.length) lines.push(['changed', textOf(cha[k].id), '', '', '', textOf(cha[k].label)].join('\t'));
            }
            if (r.capped) lines.push(['#capped', textOf(tr.added) + '/' + textOf(tr.removed) + '/' + textOf(tr.changed), '', '', '', '其余未列'].join('\t'));
            return lines.join(NL);
        }
        lines.push('# 记忆快照对比');
        lines.push('');
        lines.push('- 状态：' + textOf(r.face) + '（' + textOf(r.why) + '）');
        lines.push('- 两侧行数：before ' + textOf(c.beforeRows) + ' / after ' + textOf(c.afterRows));
        if (r.face === 'absent' || r.face === 'broken') {
            lines.push('- 说明：账没齐，**没有**做逐行对比（不是「没有差异」）');
            return lines.join(NL);
        }
        lines.push('- 结论：新增 ' + textOf(c.added) + ' / 消失 ' + textOf(c.removed) + ' / 变更 ' + textOf(c.changed) + ' / 未变 ' + textOf(c.unchanged));
        lines.push('');
        lines.push('## 新增（after 有、before 没有）');
        if (!listOf(rows.added).length) lines.push('（无）');
        else {
            lines.push('| id | 摘要 |');
            lines.push('| --- | --- |');
            var A = listOf(rows.added);
            for (var a = 0; a < A.length; a++) lines.push('| ' + textOf(A[a].id) + ' | ' + textOf(A[a].label) + ' |');
        }
        if (tr.added) lines.push('（另有 ' + textOf(tr.added) + ' 条新增未列出，上限 ' + textOf(r.maxRows) + '）');
        lines.push('');
        lines.push('## 消失（before 有、after 没有）');
        if (!listOf(rows.removed).length) lines.push('（无）');
        else {
            lines.push('| id | 摘要 |');
            lines.push('| --- | --- |');
            var R = listOf(rows.removed);
            for (var b = 0; b < R.length; b++) lines.push('| ' + textOf(R[b].id) + ' | ' + textOf(R[b].label) + ' |');
        }
        if (tr.removed) lines.push('（另有 ' + textOf(tr.removed) + ' 条消失未列出，上限 ' + textOf(r.maxRows) + '）');
        lines.push('');
        lines.push('## 变更（逐行逐格并排）');
        if (!listOf(rows.changed).length) lines.push('（无）');
        else {
            lines.push('| id | 字段 | before | after |');
            lines.push('| --- | --- | --- | --- |');
            var C = listOf(rows.changed);
            for (var x = 0; x < C.length; x++) {
                var F = listOf(C[x].fields);
                for (var y = 0; y < F.length; y++) {
                    lines.push('| ' + textOf(C[x].id) + ' | ' + textOf(F[y].field) + ' | ' +
                        textOf(F[y].before.kind) + ':' + textOf(F[y].before.value) + ' | ' +
                        textOf(F[y].after.kind) + ':' + textOf(F[y].after.value) + ' |');
                }
                if (numOf(C[x].moreFields)) lines.push('| ' + textOf(C[x].id) + ' | （另有 ' + textOf(C[x].moreFields) + ' 格未列出） | | |');
            }
        }
        if (tr.changed) lines.push('（另有 ' + textOf(tr.changed) + ' 行变更未列出，上限 ' + textOf(r.maxRows) + '）');
        lines.push('');
        lines.push('## 未变');
        lines.push(textOf(c.unchanged) + ' 行未变' + (r.unchangedIdsTruncated ? '（样本只列前 ' + textOf(listOf(r.unchangedIds).length) + ' 条）' : '') + '。');
        return lines.join(NL);
    }

    return Object.freeze({
        VERSION: VERSION,
        maxRows: MAX_ROWS, maxFields: MAX_FIELDS, maxDepth: MAX_DEPTH, maxText: MAX_TEXT,
        kindOf: kindOf, sig: sig, clip: clip, cellOf: cellOf,
        idOf: idOf, labelOf: labelOf, normSide: normSide, fieldDiff: fieldDiff,
        plan: plan, stateLine: stateLine, verify: verify, exportText: exportText
    });
}));
