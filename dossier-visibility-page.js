/* ============================================================
 * dossier-visibility-page.js - L29-BA12 深度档案可见性
 *
 * 【治的欠债】dossier 内核（schema 80 列 / store 六类 / render / inject）
 *   全都存在，但玩家看不到：谁被记了、哪一列填了、哪一列空着、
 *   想改一处怎么改、导出来长什么样、窄屏上怎么看。内核有，界面没有。
 *
 * 【三条纪律】
 *   (1) 读数只从内核取：列数读 C.census()、行数读 T.list()、行文本读 T.renderRow()；
 *      页面不自己数常量，也不把「计划里写的 57 列」当成读数（实际是 80 列，照实报）。
 *   (2) 空列不是错：列说明写着「没证据就留空」，所以空列只做**看得见**，
 *      只有「除身份列外全空」（等于没记）才在面上点名。
 *   (3) 不给宽度就不猜版面：窄屏判定必须先拿到视口宽度，否则判 absent。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaDossierVisibilityPage = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    var VERSION = '1.0.0-l29ba12';
    /** 计划口径写的是 57 列；实际列数以 census 为准，这里只用来算差额而不参与判定。 */
    var PLANNED_COLUMNS = 57;
    var MAX_HITS = 50;
    var SNIPPET = 40;
    var CARD_HEAD_MAX = 3;
    var CARD_BODY_WARN = 12;

    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v == null ? '' : String(v); }
    function numOf(v) {
        if (v === null || v === undefined || v === '') return null;
        var n = Number(v);
        return isFinite(n) ? n : null;
    }
    function globalOf(name) {
        try {
            if (typeof globalThis !== 'undefined' && globalThis[name]) return globalThis[name];
            if (typeof window !== 'undefined' && window[name]) return window[name];
        } catch (e) { /* 宿主没有这个全局就按缺席处理 */ }
        return null;
    }
    function sourceOf(plugin) {
        var eng = plugin && objOf(plugin.engine);
        return eng ? objOf(eng.dossier) : null;
    }
    function storeOf() { return globalOf('LonShaPlayerFacesStore'); }
    function a11yOf(src) { return objOf(src && src.a11y) || globalOf('LonShaPlayerUiA11y'); }

    /* ---------------- 1) 列规格 ---------------- */
    function specSection(C) {
        var census = null;
        try { census = C.census(); } catch (e) { census = null; }
        if (!objOf(census)) return { face: 'error', rows: [], text: '内核给不出列读数（census 失败）：不冒充列规格齐全。' };
        var kinds = listOf(C.KINDS);
        var minKinds = numOf(C.MIN_KINDS);
        var minCols = numOf(C.MIN_COLUMNS);
        var total = numOf(census.columns);
        var rows = kinds.map(function (k) {
            var cols = listOf(C.columns(k.key));
            var hard = cols.filter(function (c) { return !!c.hard; }).length;
            return {
                kind: textOf(k.label), key: textOf(k.key), columns: cols.length,
                idField: textOf(C.idField(k.key)), hard: hard,
                state: cols.length ? '有列' : '无列'
            };
        });
        var empty = rows.filter(function (r) { return r.columns <= 0; }).map(function (r) { return r.kind; });
        var shrunk = (minCols !== null && total !== null && total < minCols) ? (minCols + ' > ' + total) : '';
        var shortOfPlan = (total !== null && total < PLANNED_COLUMNS) ? (PLANNED_COLUMNS + ' > ' + total) : '';
        var face = 'ok';
        var why = '';
        if (!kinds.length) { face = 'empty'; why = '内核一类实体都没有：不冒充「六类都在」。'; }
        else if (empty.length) { face = 'error'; why = '这些类一列都没有：' + empty.join('、') + '。'; }
        else if (shrunk || shortOfPlan) { face = 'error'; why = '列数低于下界：' + (shrunk || shortOfPlan) + '。'; }
        else if ((minKinds !== null && kinds.length < minKinds) || !textOf(census.version)) {
            face = 'error'; why = '类数或规格版本读不全：判不了「列规格锁住」。';
        }
        var note = (total !== null && total > PLANNED_COLUMNS)
            ? ('计划口径写 ' + PLANNED_COLUMNS + ' 列，实际 ' + total + ' 列（扩列已锁在 MIN_COLUMNS=' + textOf(minCols) + '）。')
            : '';
        return {
            face: face, rows: rows, text: why,
            note: note,
            read: { version: textOf(census.version), kinds: numOf(census.kinds), columns: total, minKinds: minKinds, minColumns: minCols }
        };
    }

    /* ---------------- 2) 搜索 ---------------- */
    function snippet(v, needle) {
        var t = textOf(v);
        if (t.length <= SNIPPET) return t;
        var i = t.toLowerCase().indexOf(needle);
        if (i < 0) return t.slice(0, SNIPPET) + '...';
        var from = Math.max(0, i - 12);
        return (from > 0 ? '...' : '') + t.slice(from, from + SNIPPET) + (from + SNIPPET < t.length ? '...' : '');
    }
    function searchRows(T, C, state, q, kindFilter) {
        var needle = textOf(q).toLowerCase();
        var hits = [];
        var truncated = false;
        var scanned = 0;
        var kinds = listOf(C.KINDS);
        for (var i = 0; i < kinds.length; i++) {
            var k = kinds[i];
            if (kindFilter && kindFilter !== textOf(k.key)) continue;
            var rows = listOf(T.list(state, textOf(k.key)));
            var cols = listOf(C.columns(k.key));
            for (var r = 0; r < rows.length; r++) {
                var row = rows[r];
                var fields = objOf(row && row.fields) || {};
                scanned += 1;
                var hitCols = [];
                var firstValue = '';
                for (var c = 0; c < cols.length; c++) {
                    var v = textOf(fields[cols[c].key]);
                    if (!v) continue;
                    if (v.toLowerCase().indexOf(needle) >= 0) {
                        hitCols.push(textOf(cols[c].label));
                        if (!firstValue) firstValue = v;
                    }
                }
                if (!hitCols.length) continue;
                if (hits.length >= MAX_HITS) { truncated = true; break; }
                hits.push({
                    kind: textOf(k.label), key: textOf(k.key), id: textOf(row && row.id),
                    columns: hitCols.join('/'), text: snippet(firstValue, needle)
                });
            }
            if (truncated) break;
        }
        return { hits: hits, truncated: truncated, scanned: scanned };
    }
    function searchSection(T, C, state, query) {
        var q = textOf(query && query.q).trim();
        var kindFilter = textOf(query && query.kind).trim();
        if (!q) {
            return { face: 'absent', rows: [], hits: [], text: '宿主没给关键词：不冒充「搜过了」。', query: { q: '', kind: kindFilter } };
        }
        if (kindFilter && !C.kindOf(kindFilter)) {
            return { face: 'error', rows: [], hits: [], text: '搜索范围不是六类之一：' + kindFilter + '。', query: { q: q, kind: kindFilter } };
        }
        var got = searchRows(T, C, state, q, kindFilter);
        var face = got.hits.length ? 'ok' : 'empty';
        var text = got.hits.length ? '' : ('「' + q + '」一条都没命中（扫了 ' + got.scanned + ' 条）：档案里确实没有，不是没搜。');
        if (got.truncated) text = text || ('命中超过上限 ' + MAX_HITS + ' 条，只列前 ' + MAX_HITS + ' 条：结果被截断，不是只有这些。');
        return {
            face: face, rows: got.hits, hits: got.hits,
            text: text,
            query: { q: q, kind: kindFilter },
            truncated: got.truncated, scanned: got.scanned
        };
    }

    /* ---------------- 3) 空列标记 ---------------- */
    function emptySection(T, C, state) {
        var kinds = listOf(C.KINDS);
        var rows = [];
        var hollow = [];
        var totalCells = 0;
        var filledCells = 0;
        var anyRows = 0;
        for (var i = 0; i < kinds.length; i++) {
            var k = kinds[i];
            var list = listOf(T.list(state, textOf(k.key)));
            var cols = listOf(C.columns(k.key)).filter(function (c) { return !c.hard; });
            var emptyCells = 0;
            var cells = 0;
            var worst = null;
            for (var r = 0; r < list.length; r++) {
                var fields = objOf(list[r] && list[r].fields) || {};
                var e = 0;
                var empties = [];
                for (var c = 0; c < cols.length; c++) {
                    cells += 1;
                    if (textOf(fields[cols[c].key])) { /* 有值 */ } else { e += 1; empties.push(textOf(cols[c].label)); }
                }
                emptyCells += e;
                if (!worst || e > worst.empty) {
                    worst = {
                        id: textOf(list[r] && list[r].id), empty: e, of: cols.length,
                        labels: empties.slice(0, 5).join('/'), more: Math.max(0, empties.length - 5)
                    };
                }
                if (cols.length && e === cols.length) hollow.push(textOf(k.label) + ':' + textOf(list[r] && list[r].id));
            }
            anyRows += list.length;
            totalCells += cells;
            filledCells += (cells - emptyCells);
            rows.push({
                kind: textOf(k.label), rows: list.length, columns: cols.length,
                emptyCells: emptyCells,
                fillRate: cells ? Math.round((cells - emptyCells) * 100 / cells) : null,
                worst: worst ? (worst.id + ' 空 ' + worst.empty + '/' + worst.of + (worst.more ? ('（' + worst.labels + ' 等 ' + (worst.empty) + ' 列）') : (worst.labels ? ('（' + worst.labels + '）') : ''))) : '无行'
            });
        }
        var face = anyRows ? (hollow.length ? 'partial' : 'ok') : 'empty';
        var text = '';
        if (!anyRows) text = '档案里一行都没有：空列标记无处可标（不是「全填满了」）。';
        else if (hollow.length) text = '这些行除身份列外一个字都没填（等于没记）：' + hollow.slice(0, 8).join('、') + (hollow.length > 8 ? (' 等 ' + hollow.length + ' 条') : '') + '。';
        return {
            face: face, rows: rows, text: text,
            hollow: hollow,
            fillRate: totalCells ? Math.round(filledCells * 100 / totalCells) : null
        };
    }

    /* ---------------- 4) 编辑入口 ---------------- */
    function editPlan(T, C, state, edit) {
        var kind = textOf(edit && edit.kind);
        var id = textOf(edit && edit.id);
        var patch = objOf(edit && edit.patch);
        if (!C.kindOf(kind)) return { ok: false, reason: 'unknown-kind', rows: [] };
        if (!id) return { ok: false, reason: 'missing-id', rows: [] };
        if (!patch) return { ok: false, reason: 'bad-patch', rows: [] };
        var row = T.get(state, kind, id);
        if (!row) return { ok: false, reason: 'row-absent', rows: [] };
        var before = objOf(row.fields) || {};
        var merged = {};
        Object.keys(before).forEach(function (k) { merged[k] = before[k]; });
        Object.keys(patch).forEach(function (k) { merged[k] = patch[k]; });
        var v = C.validate(kind, merged);
        if (!v || !v.ok) return { ok: false, reason: 'invalid', reasons: listOf(v && v.reasons), rows: [] };
        var n = C.normalize(kind, merged);
        if (!n || !n.ok) return { ok: false, reason: textOf(n && n.reason) || 'normalize-failed', rows: [] };
        var idField = textOf(C.idField(kind));
        if (textOf(n.row[idField]) !== id) {
            return { ok: false, reason: 'id-rename-rejected', want: textOf(n.row[idField]), rows: [] };
        }
        var changed = [];
        var clipped = [];
        var rows = Object.keys(patch).map(function (k) {
            var was = textOf(before[k]);
            var now = textOf(n.row[k]);
            var state4 = '不变';
            if (was !== now) { changed.push(k); state4 = '变更'; }
            if (textOf(patch[k]).length > now.length) { clipped.push(k + ':' + textOf(patch[k]).length + ' > ' + now.length); state4 += '/截断'; }
            return { key: k, before: was || '(空)', after: now || '(空)', state: state4 };
        });
        return {
            ok: true, reason: '', rows: rows, changed: changed, clipped: clipped,
            dropped: listOf(n.droppedKeys), idField: idField, kind: kind, id: id
        };
    }
    function editSection(T, C, state, edit) {
        if (!objOf(edit)) {
            return { face: 'absent', rows: [], text: '宿主没给编辑补丁：不冒充「能改这一处」。', plan: null };
        }
        var plan = editPlan(T, C, state, edit);
        if (!plan.ok) {
            var why = {
                'unknown-kind': '编辑入口指向的类不存在：' + textOf(edit.kind) + '。',
                'row-absent': '要改的这一行在档案里不存在：' + textOf(edit.kind) + ' / ' + textOf(edit.id) + '。',
                'id-rename-rejected': '身份列不可改名（想换叫法请走别名归并）：想改成 ' + textOf(plan.want) + ' 被拒。',
                'bad-patch': '补丁不是对象：判不了改哪一列。',
                'missing-id': '没给行 id：定位不到要改的那一行。'
            }[plan.reason] || ('补丁被内核拒了：' + textOf(plan.reason) + (listOf(plan.reasons).length ? ('（' + listOf(plan.reasons).join(';') + '）') : '') + '。');
            return { face: 'error', rows: [], text: why, plan: plan };
        }
        var text = plan.dropped.length ? ('这些列不在规格里，已被丢弃：' + plan.dropped.join('、') + '。')
            : (plan.clipped.length ? ('超长列按上限截断：' + plan.clipped.join('、') + '。') : '');
        return { face: plan.changed.length ? 'ok' : 'empty', rows: plan.rows, text: text || (plan.changed.length ? '' : '补丁与现值一致：这不算改过。'), plan: plan };
    }

    /* ---------------- 5) 导出 ---------------- */
    function exportText(T, C, state, kindFilter) {
        var lines = [];
        var entries = 0;
        var rendered = 0;
        var blank = 0;
        var census = C.census();
        var kinds = listOf(C.KINDS);
        lines.push('深度档案导出：规格 v' + textOf(census.version) + '，' + textOf(census.kinds) + ' 类 ' + textOf(census.columns) + ' 列');
        for (var i = 0; i < kinds.length; i++) {
            var k = kinds[i];
            if (kindFilter && kindFilter !== textOf(k.key)) continue;
            var list = listOf(T.list(state, textOf(k.key)));
            lines.push('[' + textOf(k.label) + '] ' + list.length + ' 条');
            for (var r = 0; r < list.length; r++) {
                var id = textOf(list[r] && list[r].id);
                entries += 1;
                var t = '';
                try { t = textOf(T.renderRow(state, textOf(k.key), id)); } catch (e) { t = ''; }
                if (!t) {
                    blank += 1;
                    lines.push('  - ' + id + '（除身份列外没有可读内容）');
                    continue;
                }
                rendered += 1;
                lines.push('  - ' + t.replace(/\n/g, ' / '));
            }
        }
        var text = lines.join('\n');
        var leak = text.indexOf('[object') >= 0 || text.indexOf('engine.') >= 0;
        return { text: text, entries: entries, rendered: rendered, blank: blank, bytes: text.length, leak: leak };
    }
    function exportSection(T, C, state, kindFilter) {
        var ex = exportText(T, C, state, kindFilter);
        var face = ex.leak ? 'error' : (ex.entries ? 'ok' : 'empty');
        var text = ex.leak ? '导出里出现内部对象路径（[object 或 engine.）：这不给玩家看。'
            : (ex.entries ? (ex.blank ? ('有 ' + ex.blank + ' 行只有身份列，导出里如实标成「没有可读内容」。') : '')
                : '档案里一行都没有：导出只有表头，不是导出失败。');
        return { face: face, rows: [], text: text, export: ex };
    }

    /* ---------------- 6) 窄屏布局 ---------------- */
    function foldPlan(C, a11y, width) {
        var layout = null;
        if (a11y && typeof a11y.layoutFor === 'function') {
            try { layout = a11y.layoutFor(width); } catch (e) { layout = null; }
        }
        var byKernel = !!objOf(layout) && textOf(layout.tier) && textOf(layout.tier) !== 'unknown';
        if (!byKernel) {
            var w = numOf(width);
            layout = {
                face: 'partial', tier: (w === null ? 'unknown' : (w < 640 ? 'narrow' : (w < 960 ? 'medium' : 'wide'))),
                tableMode: (w !== null && w < 640 ? 'cards' : 'table'),
                minTapPx: null, kpiPerRow: null,
                notes: ['没有 a11y 内核：这一档是按本页阈值自算的，不是内核口径']
            };
        }
        var kinds = listOf(C.KINDS);
        var rows = kinds.map(function (k) {
            var cols = listOf(C.columns(k.key));
            var core = cols.filter(function (c) { return !!c.hard || c.rank === 1; });
            /* 卡头不能只有一列（否则窄屏上每张卡片只剩名字）：核心列在前，不足 CARD_HEAD_MAX 时
             * 按声明序补足。补的是"先出现的列"，与本仓 rank 排序口径一致。 */
            var head = core.slice();
            for (var i = 0; i < cols.length && head.length < CARD_HEAD_MAX; i++) {
                if (head.indexOf(cols[i]) < 0) head.push(cols[i]);
            }
            head = head.slice(0, CARD_HEAD_MAX);
            var body = cols.length - head.length;
            return {
                kind: textOf(k.label), columns: cols.length,
                head: head.map(function (c) { return textOf(c.label); }).join('/') || '(无列)',
                headCount: head.length, bodyCount: body,
                state: body > CARD_BODY_WARN ? ('卡体会很长（' + body + ' 列），建议分组折叠') : '可直接铺开'
            };
        });
        var tier = textOf(layout.tier);
        var minTap = numOf(layout.minTapPx);
        var face = 'ok';
        var why = '';
        if (tier === 'unknown' || numOf(width) === null) { face = 'absent'; why = '没拿到视口宽度：不猜宽/中/窄。'; }
        else if (!byKernel) { face = 'partial'; why = '没有 a11y 内核：这一档是按本页阈值自算的，不是内核口径。'; }
        else if (minTap !== null && minTap < 44 && tier === 'narrow') { face = 'error'; why = '窄屏点击区只有 ' + minTap + 'px，低于 44px。'; }
        return {
            face: face, rows: rows, text: why,
            layout: { width: numOf(width), tier: tier, tableMode: textOf(layout.tableMode), minTapPx: minTap, kpiPerRow: numOf(layout.kpiPerRow), byKernel: byKernel, notes: listOf(layout.notes) }
        };
    }

    /* ---------------- 汇总 ---------------- */
    function buildView(plugin) {
        var src = sourceOf(plugin);
        if (!src) {
            return { face: 'absent', reason: 'source-absent', sections: {}, text: '宿主没给档案源（engine.dossier）：读不到档案，不冒充「一切可见」。', summary: {} };
        }
        var C = objOf(src.schema) || globalOf('LonShaDossierSchema');
        var T = objOf(src.store) || globalOf('LonShaDossierStore');
        if (!C || !T) {
            return { face: 'absent', reason: 'kernel-absent', sections: {}, text: '档案内核（schema/store）没装上：判不了可见性。', summary: {} };
        }
        var state = src.state;
        if (!objOf(state)) {
            return { face: 'absent', reason: 'state-absent', sections: {}, text: '宿主没给档案状态：0 条与「没加载」不能同形。', summary: {} };
        }
        var spec = specSection(C);
        if (spec.face === 'error' && !spec.read.version) {
            return { face: 'error', reason: 'spec-broken', sections: { spec: spec }, text: spec.text, summary: { version: '', kinds: 0, columns: 0 } };
        }
        var search = searchSection(T, C, state, src.query);
        var empties = emptySection(T, C, state);
        var edit = editSection(T, C, state, src.edit);
        var ex = exportSection(T, C, state, textOf(src.exportKind).trim());
        var layout = foldPlan(C, a11yOf(src), src.width);
        var counts = {};
        try { counts = objOf(T.counts(state)) || {}; } catch (e) { counts = {}; }
        var totalRows = 0;
        Object.keys(counts).forEach(function (k) { totalRows += numOf(counts[k]) || 0; });
        var blockers = [];
        if (spec.face === 'error') blockers.push('spec');
        if (search.face === 'error') blockers.push('search');
        if (empties.face === 'partial') blockers.push('hollow:' + empties.hollow.length);
        if (edit.face === 'error') blockers.push('edit');
        if (ex.face === 'error') blockers.push('export-leak');
        if (layout.face === 'error') blockers.push('layout-tap');
        var summary = {
            version: spec.read.version, kinds: spec.read.kinds, columns: spec.read.columns,
            minColumns: spec.read.minColumns, planned: PLANNED_COLUMNS,
            gap: (spec.read.columns === null ? null : spec.read.columns - PLANNED_COLUMNS),
            rows: totalRows, hollow: empties.hollow.length, fillRate: empties.fillRate,
            hits: search.hits.length, queries: search.query.q ? 1 : 0,
            exportEntries: ex.export.entries, exportBytes: ex.export.bytes, leak: ex.export.leak,
            tier: layout.layout.tier, tableMode: layout.layout.tableMode, minTapPx: layout.layout.minTapPx,
            blockers: blockers
        };
        var lines = [];
        lines.push('规格 v' + summary.version + '：' + textOf(summary.kinds) + ' 类 ' + textOf(summary.columns) + ' 列（计划 ' + PLANNED_COLUMNS + ' 列，差 ' + textOf(summary.gap) + '）。');
        lines.push('档案 ' + totalRows + ' 条；列填充率 ' + (summary.fillRate === null ? '未量' : (summary.fillRate + '%')) + '；只填身份列的行 ' + summary.hollow + ' 条。');
        lines.push('搜索命中 ' + summary.hits + ' 条；导出 ' + summary.exportEntries + ' 条 / ' + summary.exportBytes + ' 字。');
        lines.push('版面 ' + summary.tier + '（' + summary.tableMode + '，点击区 ' + (summary.minTapPx === null ? '未量' : (summary.minTapPx + 'px')) + '）。');
        return {
            face: 'ok', reason: '',
            sections: { spec: spec, search: search, empties: empties, edit: edit, export: ex, layout: layout },
            summary: summary, counts: counts,
            text: lines.join('\n')
        };
    }

    var PAGES = {
        Q12: {
            id: 'Q12',
            title: '深度档案可见性',
            plan: 'L29-BA12',
            engine: { global: 'LonShaDossierVisibilityPage', part: 'buildView', file: 'dossier-visibility-page.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到档案源（不是「档案是空的」）。');
                var view = buildView(env.plugin);
                if (view.face !== 'ok') return kit.blank(view.face === 'error' ? 'error' : 'absent', this.title, view.text);
                var s = view.sections;
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '列数', value: view.summary.columns },
                        { label: '档案条数', value: view.summary.rows },
                        { label: '填充率', value: view.summary.fillRate === null ? '未量' : (view.summary.fillRate + '%') },
                        { label: '只填身份列', value: view.summary.hollow }
                    ],
                    sections: [
                        { kind: 'table', title: '列规格', columns: [{ key: 'kind', label: '类' }, { key: 'columns', label: '列' }, { key: 'idField', label: '身份列' }, { key: 'hard', label: '必填列' }, { key: 'state', label: '状态' }], rows: s.spec.rows, emptyText: s.spec.text || '没有列规格。' },
                        { kind: 'table', title: '搜索结果', columns: [{ key: 'kind', label: '类' }, { key: 'id', label: '条目' }, { key: 'columns', label: '命中列' }, { key: 'text', label: '片段' }], rows: s.search.rows, emptyText: s.search.text || '没有搜索结果。' },
                        { kind: 'table', title: '空列标记', columns: [{ key: 'kind', label: '类' }, { key: 'rows', label: '行' }, { key: 'columns', label: '可空列' }, { key: 'fillRate', label: '填充率' }, { key: 'worst', label: '最空的一行' }], rows: s.empties.rows, emptyText: s.empties.text || '没有空列读数。' },
                        { kind: 'table', title: '编辑入口', columns: [{ key: 'key', label: '列' }, { key: 'before', label: '现值' }, { key: 'after', label: '改后' }, { key: 'state', label: '判定' }], rows: s.edit.rows, emptyText: s.edit.text || '没有编辑补丁。' },
                        { kind: 'table', title: '窄屏布局', columns: [{ key: 'kind', label: '类' }, { key: 'columns', label: '列' }, { key: 'head', label: '卡头列' }, { key: 'bodyCount', label: '卡体列' }, { key: 'state', label: '判定' }], rows: s.layout.rows, emptyText: s.layout.text || '没拿到视口宽度。' },
                        { kind: 'table', title: '导出预览', columns: [{ key: 'metric', label: '项' }, { key: 'value', label: '值' }], rows: [
                            { metric: '导出条数', value: s.export.export.entries },
                            { metric: '可读行', value: s.export.export.rendered },
                            { metric: '只剩身份列的行', value: s.export.export.blank },
                            { metric: '导出字数', value: s.export.export.bytes },
                            { metric: '内部路径泄漏', value: s.export.export.leak ? '有' : '无' }
                        ], emptyText: s.export.text || '没有导出读数。' }
                    ],
                    notes: view.text.split('\n'),
                    actions: [
                        { id: 'save-report', label: '落盘可见性读数' },
                        { id: 'save-export', label: '落盘导出摘要' }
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
                    return Promise.resolve(S.write(plugin, 'Q12', {
                        report: {
                            at: Date.now(),
                            version: view.summary.version,
                            kinds: view.summary.kinds,
                            columns: view.summary.columns,
                            minColumns: view.summary.minColumns,
                            planned: view.summary.planned,
                            gap: view.summary.gap,
                            rows: view.summary.rows,
                            hollow: view.summary.hollow,
                            fillRate: view.summary.fillRate,
                            hits: view.summary.hits,
                            tier: view.summary.tier,
                            minTapPx: view.summary.minTapPx,
                            blockers: listOf(view.summary.blockers).slice()
                        }
                    })).then(function (w) {
                        return { ok: !!w.ok, persisted: !!w.persisted, columns: view.summary.columns, rows: view.summary.rows, write: w };
                    });
                }
                if (actId === 'save-export') {
                    var ex = view.sections.export.export;
                    return Promise.resolve(S.write(plugin, 'Q12', {
                        exportDigest: {
                            at: Date.now(),
                            entries: ex.entries,
                            bytes: ex.bytes,
                            leak: ex.leak,
                            head: textOf(ex.text).slice(0, 200)
                        }
                    })).then(function (w) {
                        return { ok: !!w.ok, persisted: !!w.persisted, entries: ex.entries, bytes: ex.bytes, leak: ex.leak, write: w };
                    });
                }
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };
    return Object.freeze({ VERSION: VERSION, buildView: buildView, editPlan: editPlan, searchRows: searchRows, exportText: exportText, foldPlan: foldPlan, PAGES: PAGES });
});
