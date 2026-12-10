/* ============================================================
 * chronicle-page.js - L29-EA6 记忆编年史
 *
 * 【治的欠债】时间线（L22-X5）只把记忆排成一条升序点列就交差：没有分期、
 *   没有「时间不详」的名单、没有间隔告警、没有回源清单，也导不出一本
 *   能翻的编年史。玩家拿到的是一条不能读的长串。
 *
 * 【六件事】分期 / 条目 / 时间不详 / 间隔 / 回源 / 导出。
 *
 * 【四条纪律】
 *   (1) 排序只认内核：先后顺序一律走 memory-timeline.buildTimeline，
 *       本页不重排、不按墙钟补时刻。
 *   (2) 时间不详单列：读不到剧情钟的条目沉底并点名，绝不塞进某一卷。
 *   (3) 分期不吞点：落在任何一卷之外的记忆必须单列（uncovered），
 *       分期区间互相压住要列红（eras-overlap）。
 *   (4) 无源要数出来：缺 sourceKey 的条目单独计数，不假装「都能回源」。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaChroniclePage = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    var VERSION = '1.0.0-l29ea6';
    var DEFAULT_BAND = 100;
    var DEFAULT_GAP = 50;
    var MAX_ROWS = 60;
    var LEAK = /(\/home\/|node_modules|undefined|\[object Object\])/;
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
    function globalOf(name) {
        try {
            if (typeof globalThis !== 'undefined' && globalThis[name]) return globalThis[name];
            if (typeof window !== 'undefined' && window[name]) return window[name];
        } catch (e) { /* 宿主没有就按缺席处理 */ }
        return null;
    }
    function sourceOf(plugin) {
        var eng = objOf(plugin && plugin.engine);
        return eng ? objOf(eng.chronicle) : null;
    }
    function kernelOf(src) { return objOf(src && src.kernel) || globalOf('LonShaMemoryTimeline'); }
    function storeOf() { return globalOf('LonShaPlayerFacesStore'); }
    function timelineOf(src) {
        var K = kernelOf(src);
        if (!K || typeof K.buildTimeline !== 'function') return { timeline: null, reason: 'kernel-absent' };
        if (!Array.isArray(src && src.items)) return { timeline: null, reason: 'items-absent' };
        var r = null;
        try { r = objOf(K.buildTimeline(src.items)); } catch (e) { r = null; }
        if (!r) return { timeline: null, reason: 'kernel-failed' };
        if (r.face === 'invalid') return { timeline: null, reason: 'items-invalid' };
        return { timeline: r, reason: '' };
    }
    /* ---------------- 1) 分期 ---------------- */
    function partitionSection(src, timeline) {
        var points = listOf(timeline && timeline.points);
        if (!points.length) {
            return { face: 'empty', rows: [], verdict: 'no-point', eras: [], uncovered: [], blockers: [], text: '没有可排入编年史的记忆（不是「全都时间不详」）。' };
        }
        var host = listOf(src && src.eras);
        var eras = [];
        var blockers = [];
        if (host.length) {
            host.forEach(function (e, i) {
                var o = objOf(e) || {};
                var from = numOf(o.from);
                var to = numOf(o.to);
                eras.push({
                    name: textOf(o.name) || ('第 ' + (i + 1) + ' 卷'),
                    from: from, to: to,
                    raw: { from: from, to: to }
                });
            });
            for (var i = 0; i < eras.length; i += 1) {
                if (eras[i].from === null || eras[i].to === null) blockers.push('eras-incomplete');
                else if (eras[i].from > eras[i].to) blockers.push('eras-inverted');
            }
            for (var j = 1; j < eras.length; j += 1) {
                var a = eras[j - 1];
                var b = eras[j];
                if (a.to !== null && b.from !== null && b.from < a.to) blockers.push('eras-overlap');
            }
        } else {
            var band = numOf(src && src.bandSize);
            var step = band === null || band <= 0 ? DEFAULT_BAND : Math.round(band);
            var min = points[0].atMs;
            var max = points[points.length - 1].atMs;
            var start = Math.floor(min / step) * step;
            for (var at = start; at <= max; at += step) {
                eras.push({ name: ('第 ' + ((at - start) / step + 1) + ' 卷'), from: at, to: at + step, band: true });
            }
        }
        var counts = eras.map(function () { return 0; });
        var uncovered = [];
        points.forEach(function (p) {
            var hit = -1;
            for (var k = 0; k < eras.length; k += 1) {
                var e = eras[k];
                if (e.from === null || e.to === null) continue;
                if (p.atMs >= e.from && p.atMs < e.to) { hit = k; break; }
            }
            if (hit === -1) uncovered.push({ at: p.atMs, text: clip(p.text, 24), sourceKey: p.sourceKey });
            else counts[hit] += 1;
        });
        var rows = eras.map(function (e, i) {
            return {
                name: e.name,
                from: e.from === null ? '(未给)' : textOf(e.from),
                to: e.to === null ? '(未给)' : textOf(e.to),
                count: textOf(counts[i]),
                mode: e.band ? '自动分卷' : '宿主分期'
            };
        });
        return {
            face: blockers.length ? 'error' : 'ok',
            rows: rows, verdict: 'partitioned',
            eras: eras, counts: counts, uncovered: uncovered,
            manual: host.length > 0, blockers: blockers,
            text: (rows.length + ' 卷（' + (host.length ? '宿主给的分期' : '按 ' + textOf(numOf(src && src.bandSize) || DEFAULT_BAND) + ' 层自动分卷') + '）'
                + (uncovered.length ? ('；另有 ' + uncovered.length + ' 条落在卷外，单列不吞') : '；没有落在卷外的记忆')
                + (blockers.length ? ('；' + blockers.join('、')) : '') + '。')
        };
    }
    /* ---------------- 2) 条目 ---------------- */
    function entriesSection(timeline, partition) {
        var points = listOf(timeline && timeline.points);
        if (!points.length) {
            return { face: 'empty', rows: [], verdict: 'no-entry', blockers: [], text: '没有条目可列（不是「都被分卷吃掉了」）。' };
        }
        var eras = listOf(partition && partition.eras);
        var rows = [];
        var sameMoment = 0;
        var prev = null;
        points.forEach(function (p, i) {
            var name = '(卷外)';
            for (var k = 0; k < eras.length; k += 1) {
                var e = eras[k];
                if (e.from === null || e.to === null) continue;
                if (p.atMs >= e.from && p.atMs < e.to) { name = e.name; break; }
            }
            if (prev !== null && prev === p.atMs) sameMoment += 1;
            prev = p.atMs;
            rows.push({
                no: textOf(i + 1), era: name, at: textOf(p.atMs),
                text: clip(p.text, 40),
                source: p.sourceKey ? p.sourceKey : '(无来源键)'
            });
        });
        var truncated = rows.length > MAX_ROWS ? rows.length - MAX_ROWS : 0;
        if (truncated) rows = rows.slice(0, MAX_ROWS);
        return {
            face: 'ok', rows: rows, verdict: 'listed', count: points.length,
            truncated: truncated, sameMoment: sameMoment, blockers: [],
            text: (textOf(points.length) + ' 条按剧情钟升序成编年（内核给的顺序，本页不重排）'
                + (sameMoment ? ('；' + textOf(sameMoment) + ' 组同一时刻并存') : '')
                + (truncated ? ('；只列前 ' + textOf(MAX_ROWS) + ' 条，还有 ' + textOf(truncated) + ' 条') : '') + '。')
        };
    }
    /* ---------------- 3) 时间不详 ---------------- */
    function undatedSection(src, timeline) {
        var noClock = numOf(timeline && timeline.noClock) || 0;
        var rows = [];
        listOf(src && src.items).forEach(function (it) {
            var o = objOf(it);
            if (!o) return;
            var at = numOf(o.storyAt != null ? o.storyAt : o.at);
            if (at !== null) return;
            rows.push({
                id: textOf(o.id || o.memoryId) || '(无 id)',
                text: clip(o.text != null ? o.text : o.summary, 40),
                source: textOf(o.sourceKey) || '(无来源键)'
            });
        });
        return {
            face: noClock ? 'absent' : 'ok',
            rows: rows.slice(0, MAX_ROWS), verdict: noClock ? 'undated' : 'all-dated',
            count: noClock, blockers: [],
            text: noClock
                ? (textOf(noClock) + ' 条读不到剧情钟：沉底单列，绝不按墙钟顶替成「某个时刻」。')
                : '每条都有剧情钟，没有沉底的记忆。'
        };
    }
    /* ---------------- 4) 间隔 ---------------- */
    function gapsSection(src, timeline) {
        var points = listOf(timeline && timeline.points);
        if (points.length < 2) {
            return { face: 'empty', rows: [], verdict: 'too-few', maxGap: 0, alerts: 0, blockers: [], text: '不到两条有钟记忆：间隔无从谈起（不是「间隔为零」）。' };
        }
        var threshold = numOf(src && src.gapThreshold);
        var limit = threshold === null || threshold <= 0 ? DEFAULT_GAP : threshold;
        var gaps = [];
        for (var i = 1; i < points.length; i += 1) {
            gaps.push({ from: points[i - 1].atMs, to: points[i].atMs, delta: points[i].atMs - points[i - 1].atMs });
        }
        var alerts = gaps.filter(function (g) { return g.delta > limit; }).length;
        var sorted = gaps.slice().sort(function (a, b) { return b.delta - a.delta; });
        var maxGap = sorted[0] ? sorted[0].delta : 0;
        var rows = sorted.slice(0, 5).map(function (g) {
            return {
                from: textOf(g.from), to: textOf(g.to), delta: textOf(g.delta),
                flag: g.delta > limit ? '超阈值' : ''
            };
        });
        return {
            face: 'ok', rows: rows, verdict: alerts ? 'gapped' : 'even',
            maxGap: maxGap, alerts: alerts, limit: limit, blockers: [],
            text: (textOf(gaps.length) + ' 段间隔，最长 ' + textOf(maxGap) + '；超过 ' + textOf(limit) + ' 的有 ' + textOf(alerts) + ' 段。')
        };
    }
    /* ---------------- 5) 回源 ---------------- */
    function sourceSection(timeline) {
        var points = listOf(timeline && timeline.points);
        var byKey = {};
        var order = [];
        var missing = 0;
        points.forEach(function (p) {
            var key = textOf(p.sourceKey);
            if (!key) { missing += 1; return; }
            if (!byKey[key]) { byKey[key] = 0; order.push(key); }
            byKey[key] += 1;
        });
        var rows = order.map(function (k) { return { source: k, count: textOf(byKey[k]) }; });
        rows.push({ source: '(无来源键)', count: textOf(missing), note: missing ? '这些条目回不到原处' : '' });
        return {
            face: 'ok', rows: rows, verdict: missing ? 'source-missing' : 'sourced',
            unique: order.length, missing: missing, blockers: [],
            text: (textOf(order.length) + ' 个来源键，' + textOf(points.length - missing) + ' 条能回源'
                + (missing ? ('；' + textOf(missing) + ' 条没有来源键，如实列在这里（不假装都能回源）') : '；没有缺来源键的条目') + '。')
        };
    }
    /* ---------------- 6) 导出 ---------------- */
    function exportSection(src, timeline, partition, parts) {
        var lines = [];
        lines.push('编年史：' + textOf(timeline && timeline.face) + '，' + textOf(listOf(timeline && timeline.points).length) + ' 条有钟记忆。');
        lines.push('分期：' + textOf(parts.partition.text));
        listOf(partition && partition.eras).forEach(function (e, i) {
            lines.push(textOf(e.name) + '（' + textOf(e.from) + ' - ' + textOf(e.to) + '）：' + textOf(listOf(partition && partition.counts)[i]) + ' 条');
        });
        listOf(partition && partition.uncovered).forEach(function (u) {
            lines.push('(卷外) 第 ' + textOf(u.at) + ' 层：' + textOf(u.text));
        });
        /* 正文逐条落纸：编年史要能离线读，不只是卷号与计数。 */
        listOf(timeline && timeline.points).slice(0, 30).forEach(function (p) {
            lines.push('第 ' + textOf(p.atMs) + ' 层：' + clip(p.text, 60) + (p.sourceKey ? ('（' + textOf(p.sourceKey) + '）') : '（无来源键）'));
        });
        lines.push('时间不详：' + textOf(parts.undated.text));
        lines.push('间隔：' + textOf(parts.gaps.text));
        lines.push('回源：' + textOf(parts.source.text));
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
        if (!src) return absentView('source-absent', '宿主没给编年史源（engine.chronicle）：读不到记忆清单，不假装「一条记忆都没有」。');
        var got = timelineOf(src);
        if (!got.timeline) {
            var why = got.reason;
            return {
                face: 'absent', reason: why, sections: {}, summary: { blockers: [why] },
                text: why === 'kernel-absent'
                    ? '时间线内核（LonShaMemoryTimeline）没装上：不自己排一条时间线糊弄。'
                    : why === 'items-absent'
                        ? '宿主没给记忆清单（engine.chronicle.items 数组）：空清单与「没加载」不能同形。'
                        : '时间线内核判这批记忆读不出来（invalid）：不按空编年史处理。'
            };
        }
        var timeline = got.timeline;
        var partition = partitionSection(src, timeline);
        var entries = entriesSection(timeline, partition);
        var undated = undatedSection(src, timeline);
        var gaps = gapsSection(src, timeline);
        var source = sourceSection(timeline);
        var exp = exportSection(src, timeline, partition, { partition: partition, entries: entries, undated: undated, gaps: gaps, source: source });
        var sections = { partition: partition, entries: entries, undated: undated, gaps: gaps, source: source, export: exp };
        var blockers = [];
        Object.keys(sections).forEach(function (key) {
            listOf(sections[key].blockers).forEach(function (b) { if (blockers.indexOf(b) === -1) blockers.push(b); });
        });
        var points = listOf(timeline.points);
        var summary = {
            version: VERSION,
            face: textOf(timeline.face),
            points: points.length,
            noClock: numOf(timeline.noClock) || 0,
            eras: listOf(partition.eras).length,
            uncovered: listOf(partition.uncovered).length,
            gaps: numOf(gaps.alerts) || 0,
            maxGap: numOf(gaps.maxGap) || 0,
            sources: numOf(source.unique) || 0,
            missingSource: numOf(source.missing) || 0,
            blockers: blockers
        };
        return {
            face: blockers.length ? 'error' : (points.length ? 'ok' : 'empty'),
            reason: blockers.length ? 'blocked' : (points.length ? 'ok' : 'no-point'),
            sections: sections, summary: summary,
            text: ('编年史 ' + summary.points + ' 条有钟记忆（内核状态 ' + summary.face + '），时间不详 ' + summary.noClock
                + ' 条；分 ' + summary.eras + ' 卷、卷外 ' + summary.uncovered + ' 条；间隔告警 ' + summary.gaps
                + ' 段（最长 ' + summary.maxGap + '）；来源键 ' + summary.sources + ' 个、缺源 ' + summary.missingSource + ' 条。'
                + (blockers.length ? ('待修：' + blockers.join('、') + '。') : '六项全绿。'))
        };
    }
    var PAGES = {
        Q24: {
            id: 'Q24',
            title: '记忆编年史',
            plan: 'L29-EA6',
            engine: { global: 'LonShaChroniclePage', part: 'buildView', file: 'chronicle-page.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到记忆清单（不是「一条记忆都没有」）。');
                var view = buildView(env.plugin);
                if (view.face !== 'ok' && view.face !== 'empty') return kit.blank(view.face === 'error' ? 'error' : 'absent', this.title, view.text);
                if (view.face === 'empty') return kit.blank('empty', this.title, view.text);
                var s = view.sections;
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '有钟记忆', value: view.summary.points },
                        { label: '时间不详', value: view.summary.noClock },
                        { label: '卷', value: view.summary.eras },
                        { label: '卷外', value: view.summary.uncovered },
                        { label: '间隔告警', value: view.summary.gaps },
                        { label: '缺源', value: view.summary.missingSource }
                    ],
                    sections: [
                        { kind: 'table', title: '分期', columns: [{ key: 'name', label: '卷' }, { key: 'from', label: '起' }, { key: 'to', label: '止' }, { key: 'count', label: '条数' }, { key: 'mode', label: '方式' }], rows: s.partition.rows, emptyText: s.partition.text },
                        { kind: 'table', title: '条目', columns: [{ key: 'no', label: '#' }, { key: 'era', label: '卷' }, { key: 'at', label: '剧情钟' }, { key: 'text', label: '内容' }, { key: 'source', label: '来源键' }], rows: s.entries.rows, emptyText: s.entries.text },
                        { kind: 'table', title: '时间不详', columns: [{ key: 'id', label: 'id' }, { key: 'text', label: '内容' }, { key: 'source', label: '来源键' }], rows: s.undated.rows, emptyText: s.undated.text },
                        { kind: 'table', title: '间隔', columns: [{ key: 'from', label: '从' }, { key: 'to', label: '到' }, { key: 'delta', label: '间隔' }, { key: 'flag', label: '标记' }], rows: s.gaps.rows, emptyText: s.gaps.text },
                        { kind: 'table', title: '回源', columns: [{ key: 'source', label: '来源键' }, { key: 'count', label: '条数' }, { key: 'note', label: '说明' }], rows: s.source.rows, emptyText: s.source.text },
                        { kind: 'table', title: '导出', columns: [{ key: 'line', label: '行' }, { key: 'text', label: '内容' }], rows: s.export.rows, emptyText: s.export.text }
                    ],
                    notes: view.text.split('\n'),
                    actions: [
                        { id: 'save-chronicle', label: '落盘编年史摘要' },
                        { id: 'save-export', label: '落盘编年史导出' }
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
                if (actId === 'save-chronicle') {
                    if (!view.summary.points) return Promise.resolve({ ok: false, persisted: false, reason: 'no-point' });
                    return Promise.resolve(S.write(plugin, 'Q24', {
                        chronicle: {
                            at: Date.now(), points: view.summary.points, eras: view.summary.eras,
                            uncovered: view.summary.uncovered, noClock: view.summary.noClock
                        }
                    })).then(function (w) {
                        return { ok: !!w.ok, persisted: !!w.persisted, points: view.summary.points, write: w };
                    });
                }
                if (actId === 'save-export') {
                    var ex = view.sections.export;
                    if (ex.verdict !== 'exported') return Promise.resolve({ ok: false, persisted: false, reason: ex.verdict });
                    return Promise.resolve(S.write(plugin, 'Q24', {
                        export: { at: Date.now(), bytes: ex.bytes, points: view.summary.points }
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
        partitionSection: partitionSection,
        entriesSection: entriesSection,
        undatedSection: undatedSection,
        gapsSection: gapsSection,
        sourceSection: sourceSection,
        exportSection: exportSection,
        PAGES: PAGES
    });
});