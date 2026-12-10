/* ============================================================
 * credibility-page.js - L29-EA12 可信度
 *
 * 【治的欠债】来源可信度内核（L27-X11）已经能判五类来源、能按来源或分数过滤、
 *   能接受佐证/证伪并留审计痕迹 —— 但玩家侧看不到任何一条：库里哪条是亲历、
 *   哪条是传闻、哪条被证伪过、上调过几次，全在数据里躺着。
 *
 * 【六件事】五类来源 / 筛选 / 升降预览 / 轨迹 / 统计 / 导出。
 *
 * 【四条纪律】
 *   (1) 一律走内核：分类、过滤、升降、汇总都调 source-credibility，页面不自己判来源。
 *   (2) 未标注不等于亲历：没写来源的按未标注低分算，筛选「仅亲历」必须真的把它剔掉。
 *   (3) 证伪是硬排除：证伪后可信度归零且默认召回看不到，本页如实这么写。
 *   (4) 本页只预览不落改：升降是「若加一条佐证/证伪会变成什么」，改数据不在这一页。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaCredibilityPage = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    var VERSION = '1.0.0-l29ea12';
    var MAX_ROWS = 40;
    var LEAK = /(\/home\/|node_modules|undefined|\[object Object\])/;
    var KIND_LABEL = {
        corroborate: '佐证（上调）',
        refute: '证伪（归零）',
        retract: '撤回（回基础分）'
    };
    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v == null ? '' : String(v); }
    function numOf(v) {
        if (v === null || v === undefined || v === '') return null;
        var n = Number(v);
        return isFinite(n) ? n : null;
    }
    function clip(v, n) {
        var s = textOf(v);
        return s.length > n ? (s.slice(0, n) + '...') : s;
    }
    function score(n) {
        var v = numOf(n);
        return v === null ? '不可测' : String(Math.round(v * 100) / 100);
    }
    function globalOf(name) {
        try {
            if (typeof globalThis !== 'undefined' && globalThis[name]) return globalThis[name];
            if (typeof window !== 'undefined' && window[name]) return window[name];
        } catch (e) { /* 宿主没有就按缺席处理 */ }
        return null;
    }
    function sourceOf(plugin) { return objOf(objOf(plugin && plugin.engine) && plugin.engine.credibility); }
    function kernelOf() { return globalOf('LonShaSourceCredibility'); }
    function storeOf() { return globalOf('LonShaPlayerFacesStore'); }
    function atText(at) {
        var n = numOf(at);
        if (n === null) return '';
        try { return new Date(n).toISOString(); } catch (e) { return ''; }
    }
    /* ---------------- 1) 五类来源 ---------------- */
    function classesSection(src, K) {
        var list = K.normalizeList(listOf(src.records));
        var keys = Object.keys(K.TYPES);
        var total = list.length;
        var rows = keys.map(function (key) {
            var t = K.TYPES[key];
            var n = list.filter(function (x) { return x.source === key; }).length;
            return {
                label: textOf(t.label),
                base: score(t.base),
                count: textOf(n),
                share: total ? (Math.round((n / total) * 100) + '%') : '不可算',
                note: key === 'unspecified' ? '没写来源：按未标注算，不当亲历' : ''
            };
        });
        return {
            face: 'ok', rows: rows, verdict: 'classified', blockers: [],
            total: total, counts: rows.map(function (r) { return numOf(r.count) || 0; }),
            text: ('五类来源分列（共 ' + textOf(total) + ' 条）：亲历基础分 '
                + score(K.TYPES.firsthand.base) + '、转述 ' + score(K.TYPES.relayed.base)
                + '、推测 ' + score(K.TYPES.inferred.base) + '、传闻 ' + score(K.TYPES.rumor.base)
                + '、未标注 ' + score(K.TYPES.unspecified.base) + '。未标注不等于亲历。')
        };
    }
    /* ---------------- 2) 筛选 ---------------- */
    function filterSection(src, K) {
        var records = listOf(src.records);
        var opt = objOf(src.filter) || {};
        var kept = K.filter(records, opt);
        var onlyFirst = K.filter(records, { onlyFirsthand: true });
        var withRefuted = K.filter(records, { includeRefuted: true });
        var minGiven = numOf(opt.minCredibility);
        var minOnly = (minGiven === null) ? null : K.filter(records, { minCredibility: minGiven });
        var mode = [];
        if (opt.onlyFirsthand === true) mode.push('仅亲历');
        if (minGiven !== null) mode.push('可信度不低于 ' + score(minGiven));
        if (opt.includeRefuted === true) mode.push('含已证伪');
        var rows = [
            { item: '当前口径', value: mode.length ? mode.join(' + ') : '默认（剔除已证伪、不设门槛）', note: '口径由宿主给' },
            { item: '保留', value: textOf(kept.length) + ' / ' + textOf(records.length) + ' 条',
                note: '调内核 filter，页面不自己判' },
            { item: '仅亲历单跑', value: textOf(onlyFirst.length) + ' 条', note: '转述/推测/传闻/未标注全剔' },
            { item: '不设门槛且含已证伪', value: textOf(withRefuted.length) + ' 条', note: '这是全量，不是召回口径' }
        ];
        if (minOnly) {
            rows.push({ item: '只按门槛单跑', value: textOf(minOnly.length) + ' 条', note: '与「仅亲历」可叠加' });
        }
        return {
            face: 'ok', rows: rows, verdict: 'filtered', blockers: [],
            kept: kept.length, total: records.length, all: withRefuted.length,
            onlyFirsthand: onlyFirst.length,
            text: ('当前口径下保留 ' + textOf(kept.length) + ' / ' + textOf(records.length) + ' 条；'
                + '「仅亲历」单跑保留 ' + textOf(onlyFirst.length) + ' 条。'
                + '复合口径被剔掉的原因不拆分猜测 —— 要拆就换单一口径再筛一次。')
        };
    }
    /* ---------------- 3) 升降预览 ---------------- */
    function liftSection(src, K) {
        var list = K.normalizeList(listOf(src.records));
        var step = numOf(src.corroborateStep);
        if (step === null) step = 0.1;
        var capped = 0;
        var lifted = list.filter(function (x) { return x.credibility < 1; }).length;
        var rows = list.slice(0, MAX_ROWS).map(function (x) {
            var up = K.adjust(x, { kind: 'corroborate', step: step, at: 0, by: '(预览)' });
            var down = K.adjust(x, { kind: 'refute', at: 0, by: '(预览)' });
            if (up && up.ok && up.record.credibility === x.credibility) capped += 1;
            return {
                id: x.id || '(无 id)',
                source: K.labelOf(x.source),
                now: score(x.credibility),
                up: up && up.ok ? score(up.record.credibility) : '不可测',
                down: down && down.ok ? score(down.record.credibility) : '不可测',
                note: x.refuted
                    ? '已被证伪：加佐证可回一点，但默认召回仍看不到它'
                    : (x.credibility >= 1 ? '已在顶：佐证不再加分' : ('加一条佐证 +' + score(step)))
            };
        });
        return {
            face: 'ok', rows: rows, verdict: 'previewed', blockers: [],
            total: list.length, lifted: lifted, capped: capped, step: step,
            text: ('升降预览（佐证步长 ' + score(step) + '）：可上调 ' + textOf(lifted) + ' 条，'
                + '其余 ' + textOf(list.length - lifted) + ' 条已在顶。证伪一律归零并置 refuted，'
                + '默认召回当场看不到它。本页只预览，不改记录。')
        };
    }
    /* ---------------- 4) 轨迹 ---------------- */
    function trailSection(src, K) {
        var list = K.normalizeList(listOf(src.records));
        var rows = [];
        var counts = {};
        list.forEach(function (x) {
            listOf(x.audit).forEach(function (a) {
                var it = objOf(a) || {};
                var kind = textOf(it.kind);
                counts[kind] = (counts[kind] || 0) + 1;
                rows.push({
                    id: x.id || '(无 id)',
                    kind: KIND_LABEL[kind] || (kind || '(未知)'),
                    before: score(it.before),
                    after: score(it.after),
                    by: textOf(it.by) || '(未署名)',
                    why: clip(it.why, 30) || '(未写理由)',
                    at: atText(it.at) || '(无时间)'
                });
            });
        });
        if (rows.length > MAX_ROWS) rows = rows.slice(0, MAX_ROWS);
        var kinds = Object.keys(counts).map(function (k) { return (KIND_LABEL[k] || k) + ' ' + textOf(counts[k]); });
        return {
            face: 'ok', rows: rows, verdict: rows.length ? 'trailed' : 'no-trail', blockers: [],
            events: rows.length, counts: counts,
            text: rows.length
                ? (textOf(rows.length) + ' 条调整痕迹：' + kinds.join('、') + '。每次调整都有 before/after，谁、为什么、何时。')
                : '没有任何调整痕迹：这不是「本来就都对」，是从没被上调或证伪过。'
        };
    }
    /* ---------------- 5) 统计 ---------------- */
    function statsSection(src, K, filter) {
        var records = listOf(src.records);
        var s = K.summary(records);
        var total = numOf(s.total) || 0;
        var first = numOf(s.firsthand) || 0;
        var refuted = numOf(s.refuted) || 0;
        var recalled = numOf(s.recalled) || 0;
        var rows = [
            { item: '总条数', value: textOf(total), note: '' },
            { item: '亲历占比', value: total ? (Math.round((first / total) * 100) + '%') : '不可算',
                note: textOf(first) + ' 条亲历' },
            { item: '平均可信度', value: score(s.avg), note: '五类基础分混合后的实测值' },
            { item: '默认召回', value: textOf(recalled) + ' / ' + textOf(total) + ' 条',
                note: '未证伪且可信度不低于 ' + score(K.DEFAULT_RECALL_MIN) },
            { item: '默认召回剔掉', value: textOf(total - recalled) + ' 条',
                note: '低分与已证伪都算剔掉，原因不同但都不进默认召回' },
            { item: '已证伪', value: textOf(refuted), note: refuted ? '硬排除，不是减分' : '(没有)' },
            { item: '筛选后', value: textOf(filter.kept) + ' 条', note: '按宿主口径' }
        ];
        return {
            face: 'ok', rows: rows, verdict: 'measured', blockers: [],
            total: total, firsthand: first, refuted: refuted, recalled: recalled, avg: numOf(s.avg),
            text: ('统计：共 ' + textOf(total) + ' 条，亲历 ' + textOf(first) + ' 条，平均可信度 '
                + score(s.avg) + '，默认召回 ' + textOf(recalled) + ' 条，已证伪 ' + textOf(refuted) + ' 条。')
        };
    }
    /* ---------------- 6) 导出 ---------------- */
    function exportSection(src, parts, K) {
        var lines = [];
        lines.push('可信度：' + textOf(parts.classes.text));
        lines.push('筛选：' + textOf(parts.filter.text));
        lines.push('升降：' + textOf(parts.lift.text));
        lines.push('轨迹：' + textOf(parts.trail.text));
        lines.push('统计：' + textOf(parts.stats.text));
        listOf(parts.classes.rows).forEach(function (r) {
            lines.push('  来源 ' + r.label + '：基础分 ' + r.base + '，' + r.count + ' 条（' + r.share + '）');
        });
        listOf(parts.lift.rows).forEach(function (r) {
            lines.push('  条目 ' + r.id + '（' + r.source + '）：当前 ' + r.now + '，佐证后 ' + r.up + '，证伪后 ' + r.down);
        });
        listOf(parts.trail.rows).forEach(function (r) {
            lines.push('  痕迹 ' + r.id + '：' + r.kind + ' ' + r.before + ' 到 ' + r.after + '，' + r.by + '，' + r.why);
        });
        /* 原文逐条落纸（前 10 条）：查漏靠它。 */
        K.normalizeList(listOf(src.records)).slice(0, 10).forEach(function (x, i) {
            lines.push('  原文 ' + textOf(i) + '：' + textOf(x.id) + '｜' + clip(x.text, 40));
        });
        var text = lines.join('\n');
        var leak = LEAK.test(text);
        return {
            face: leak ? 'error' : 'ok',
            rows: lines.map(function (l, i) { return { line: textOf(i + 1), text: l }; }),
            verdict: leak ? 'export-leaks-path' : 'exported',
            text: text, bytes: text.length,
            blockers: leak ? ['export-leaks-path'] : []
        };
    }
    function absentView(reason, text) {
        return { face: 'absent', reason: reason, sections: {}, text: text, summary: { blockers: [reason] } };
    }
    function buildView(plugin) {
        var src = sourceOf(plugin);
        if (!src) return absentView('source-absent', '宿主没给可信度源（engine.credibility）：读不到来源与分数，不按「都可信」给绿。');
        var K = kernelOf();
        if (!K || typeof K.filter !== 'function' || typeof K.normalizeList !== 'function') {
            return absentView('kernel-absent', '来源可信度内核（LonShaSourceCredibility）没装上：五类来源与升降都不可测，这一页不做。');
        }
        if (!Array.isArray(src.records)) {
            return absentView('records-absent', '宿主没给记录数组（engine.credibility.records）：空批与「没加载」不能同形。');
        }
        var classes = classesSection(src, K);
        var filter = filterSection(src, K);
        var lift = liftSection(src, K);
        var trail = trailSection(src, K);
        var stats = statsSection(src, K, filter);
        var exp = exportSection(src, { classes: classes, filter: filter, lift: lift, trail: trail, stats: stats }, K);
        var sections = { classes: classes, filter: filter, lift: lift, trail: trail, stats: stats, export: exp };
        var blockers = [];
        Object.keys(sections).forEach(function (key) {
            listOf(sections[key].blockers).forEach(function (b) { if (blockers.indexOf(b) === -1) blockers.push(b); });
        });
        var empty = (classes.total === 0);
        var summary = {
            version: VERSION,
            total: classes.total,
            firsthand: stats.firsthand,
            refuted: stats.refuted,
            recalled: stats.recalled,
            avg: stats.avg,
            kept: filter.kept,
            trail: trail.events,
            blockers: blockers
        };
        return {
            face: blockers.length ? 'error' : (empty ? 'empty' : 'ok'),
            reason: blockers.length ? 'blocked' : (empty ? 'no-record' : 'ok'),
            sections: sections, summary: summary,
            text: ('可信度：共 ' + textOf(summary.total) + ' 条，亲历 ' + textOf(summary.firsthand) + ' 条，平均 '
                + score(summary.avg) + '，默认召回 ' + textOf(summary.recalled) + ' 条，已证伪 '
                + textOf(summary.refuted) + ' 条；当前口径保留 ' + textOf(summary.kept) + ' 条；调整痕迹 '
                + textOf(summary.trail) + ' 条。'
                + (blockers.length ? ('待修：' + blockers.join('、') + '。') : '六项齐备。'))
        };
    }
    var PAGES = {
        Q30: {
            id: 'Q30',
            title: '可信度',
            plan: 'L29-EA12',
            engine: { global: 'LonShaCredibilityPage', part: 'buildView', file: 'credibility-page.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到来源可信度（不是「都可信」）。');
                var view = buildView(env.plugin);
                if (view.face !== 'ok' && view.face !== 'empty') return kit.blank(view.face === 'error' ? 'error' : 'absent', this.title, view.text);
                if (view.face === 'empty') return kit.blank('empty', this.title, view.text);
                var s = view.sections;
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '条数', value: view.summary.total },
                        { label: '亲历', value: view.summary.firsthand },
                        { label: '平均', value: score(view.summary.avg) },
                        { label: '已证伪', value: view.summary.refuted },
                        { label: '默认召回', value: view.summary.recalled },
                        { label: '筛后', value: view.summary.kept }
                    ],
                    sections: [
                        { kind: 'table', title: '五类来源', columns: [{ key: 'label', label: '来源' }, { key: 'base', label: '基础分' }, { key: 'count', label: '条数' }, { key: 'share', label: '占比' }, { key: 'note', label: '说明' }], rows: s.classes.rows, emptyText: s.classes.text },
                        { kind: 'table', title: '筛选', columns: [{ key: 'item', label: '项' }, { key: 'value', label: '值' }, { key: 'note', label: '说明' }], rows: s.filter.rows, emptyText: s.filter.text },
                        { kind: 'table', title: '升降预览', columns: [{ key: 'id', label: '条目' }, { key: 'source', label: '来源' }, { key: 'now', label: '当前' }, { key: 'up', label: '佐证后' }, { key: 'down', label: '证伪后' }, { key: 'note', label: '说明' }], rows: s.lift.rows, emptyText: s.lift.text },
                        { kind: 'table', title: '轨迹', columns: [{ key: 'id', label: '条目' }, { key: 'kind', label: '调整' }, { key: 'before', label: '前' }, { key: 'after', label: '后' }, { key: 'by', label: '谁' }, { key: 'why', label: '为什么' }, { key: 'at', label: '何时' }], rows: s.trail.rows, emptyText: s.trail.text },
                        { kind: 'table', title: '统计', columns: [{ key: 'item', label: '项' }, { key: 'value', label: '值' }, { key: 'note', label: '说明' }], rows: s.stats.rows, emptyText: s.stats.text },
                        { kind: 'table', title: '导出', columns: [{ key: 'line', label: '行' }, { key: 'text', label: '内容' }], rows: s.export.rows, emptyText: s.export.text }
                    ],
                    notes: view.text.split('\n'),
                    actions: [
                        { id: 'save-review', label: '落盘本次可信度审阅' },
                        { id: 'save-export', label: '落盘可信度导出' }
                    ]
                });
            },
            run: function (plugin, actId) {
                var S = storeOf();
                if (!S) return Promise.resolve({ ok: false, persisted: false, reason: 'store-absent' });
                if (!plugin) return Promise.resolve({ ok: false, persisted: false, reason: 'plugin-absent' });
                if (!sourceOf(plugin)) return Promise.resolve({ ok: false, persisted: false, reason: 'source-absent' });
                var view = buildView(plugin);
                if (view.face === 'absent' || !view.sections) {
                    return Promise.resolve({ ok: false, persisted: false, reason: 'view-not-ok', face: view.face, blockers: listOf(view.summary && view.summary.blockers) });
                }
                if (view.summary.blockers.length) {
                    return Promise.resolve({ ok: false, persisted: false, reason: 'blocked', blockers: view.summary.blockers });
                }
                if (view.face === 'empty') return Promise.resolve({ ok: false, persisted: false, reason: 'no-record' });
                if (actId === 'save-review') {
                    return Promise.resolve(S.write(plugin, 'Q30', {
                        review: {
                            at: Date.now(), total: view.summary.total,
                            firsthand: view.summary.firsthand, refuted: view.summary.refuted,
                            recalled: view.summary.recalled, avg: view.summary.avg,
                            kept: view.summary.kept
                        }
                    })).then(function (w) {
                        return { ok: !!w.ok, persisted: !!w.persisted, kept: view.summary.kept, write: w };
                    });
                }
                if (actId === 'save-export') {
                    var ex = view.sections.export;
                    if (ex.verdict !== 'exported') return Promise.resolve({ ok: false, persisted: false, reason: ex.verdict });
                    return Promise.resolve(S.write(plugin, 'Q30', {
                        export: { at: Date.now(), bytes: ex.bytes, total: view.summary.total }
                    })).then(function (w) {
                        return { ok: !!w.ok, persisted: !!w.persisted, bytes: ex.bytes, write: w };
                    });
                }
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };
    return Object.freeze({
        VERSION: VERSION,
        buildView: buildView,
        classesSection: classesSection,
        filterSection: filterSection,
        liftSection: liftSection,
        trailSection: trailSection,
        statsSection: statsSection,
        exportSection: exportSection,
        PAGES: PAGES
    });
});