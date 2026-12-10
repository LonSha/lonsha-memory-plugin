/* ============================================================
 * cognitive-dual-time-page.js - L29-EA18 认知双时间
 *
 * 【治的欠债】双时间内核（M6-O5 / dual-time.js）已经把「何时发生 / 何时被说出来 /
 *   何时被谁知道」拆成三根轴，也能按楼裁当时视角、追问当时读到的版本；
 *   但没有一面对玩家说清楚：
 *     · 这条经历的三个时间各是什么，哪一轴还不知道；
 *     · 学得比说得还早的那条是哪里矛盾（要标出来，不许偷偷修正）；
 *     · 站在第 N 楼，谁已经知道、谁还没知道、哪条判不了；
 *     · 第 N 楼当时读到的是哪个版本（还没知道 / 判不了要分开）；
 *     · 两条经历谁先谁后（不可比也要有名字）；
 *     · 哪些是闪回、哪些只有半截日期。
 *
 * 【六件事 + 导出】三轴分账 / 自洽点名 / 当时视角 / 版本追溯 / 相对先后 / 闪回与部分日期 / 导出。
 *
 * 【四条纪律】
 *   (1) 一律走内核：归一走 normalizeCoords，裁视角走 projectAt/visibleAt，
 *       追版本走 versionAt，比先后走 orderOf —— 页面不自算第二套时间。
 *   (2) 未知就是未知：任何一轴不知道就写「未知」，不拿楼层顺序顶剧情日期。
 *   (3) 不一致只标不修：learned 早于 disclosed 点名并保留原值，改掉等于把矛盾藏起来。
 *   (4) 三种回答不合并：可知 / 还没知道 / 判不了各有各的话，导出一并保留。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaCognitiveDualTimePage = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    var VERSION = '1.0.0-l29ea18';
    var MAX_ROWS = 24;
    var MAX_PAIRS = 12;
    var LEAK = /(\/home\/|node_modules|undefined|\[object Object\])/;
    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v == null ? '' : String(v); }
    function globalOf(name) {
        try {
            if (typeof globalThis !== 'undefined' && globalThis[name]) return globalThis[name];
            if (typeof window !== 'undefined' && window[name]) return window[name];
        } catch (e) { /* 宿主没有就按缺席处理 */ }
        return null;
    }
    function kernelOf() { return globalOf('LonShaDualTime'); }
    function storeOf() { return globalOf('LonShaPlayerFacesStore'); }
    function sourceOf(plugin) {
        var e = objOf(plugin && plugin.engine);
        return e ? objOf(e.dualTime) : null;
    }
    /* 一轴的人话：点 / 区间 / 端点颠倒 / 未知 各有各的写法，不合并。 */
    function axisText(a) {
        var x = objOf(a);
        if (!x) return '未知';
        if (x.state === 'point') return textOf(x.at);
        if (x.state === 'range') return (x.lo == null ? '?' : textOf(x.lo)) + '~' + (x.hi == null ? '?' : textOf(x.hi));
        if (x.state === 'inconsistent') return textOf(x.lo) + '~' + textOf(x.hi) + '（端点颠倒）';
        return '未知';
    }
    function unknownAxesOf(coords) {
        var n = 0;
        coords.forEach(function (c) {
            [c.occurred, c.disclosed, c.learned].forEach(function (a) {
                if (!a || a.state === 'unknown') n += 1;
            });
        });
        return n;
    }
    /* ---------------- 1) 三轴分账 ---------------- */
    function axesSection(coords) {
        var rows = coords.slice(0, MAX_ROWS).map(function (c) {
            return {
                subject: textOf(c.subject), actor: textOf(c.actor) || '(叙述层)',
                occurred: axisText(c.occurred), disclosed: axisText(c.disclosed), learned: axisText(c.learned),
                state: (c.consistency && c.consistency.ok === false) ? '不一致' : '自洽'
            };
        });
        var unknown = unknownAxesOf(coords);
        return {
            face: 'ok', rows: rows, verdict: 'axes-listed', blockers: [],
            coords: coords.length, unknown: unknown,
            text: ('坐标 ' + textOf(coords.length) + ' 条，三轴分开记：何时发生 / 何时被说出来 / 何时被谁知道。'
                + (unknown
                    ? ('三轴里 ' + textOf(unknown) + ' 处是未知 —— 未知就是未知，不拿楼层顺序顶剧情日期。')
                    : '三轴都有读数。'))
        };
    }
    /* ---------------- 2) 自洽点名（只标不修） ---------------- */
    function consistencySection(coords) {
        var bad = coords.filter(function (c) { return c.consistency && c.consistency.ok === false; });
        var rows = bad.slice(0, MAX_ROWS).map(function (c) {
            return {
                subject: textOf(c.subject), actor: textOf(c.actor) || '(叙述层)',
                why: textOf(c.consistency.why),
                disclosed: axisText(c.disclosed), learned: axisText(c.learned)
            };
        });
        if (!bad.length) {
            return {
                face: 'ok', rows: [], verdict: 'consistent', blockers: [], bad: 0,
                text: '没有不自洽的坐标：每条都是先披露、后得知（发生时间早于披露时间不算错，闪回是合法叙事）。'
            };
        }
        return {
            face: 'warn', rows: rows, verdict: 'inconsistent-listed', blockers: [],
            bad: bad.length,
            text: ('有 ' + textOf(bad.length) + ' 条坐标学得比说得还早（learned 早于 disclosed）：已标不一致，原值一律不改 —— '
                + '改掉就把矛盾藏起来了，而这正是要修的数据。')
        };
    }
    /* ---------------- 3) 当时视角（三种回答分开） ---------------- */
    function viewSection(coords, floor, actor, K) {
        if (floor == null) {
            return {
                face: 'absent', rows: [], verdict: 'floor-absent', blockers: [],
                visible: 0, hidden: 0, unknown: 0,
                text: '没给当前楼层（engine.dualTime.floor）：当时视角不做 —— 不给数也不编数。'
            };
        }
        var proj = objOf(K.projectAt(coords, floor, { actor: actor })) || { visible: [], hidden: [], unknown: [] };
        var rows = [];
        listOf(proj.visible).forEach(function (c) {
            rows.push({ subject: textOf(c.subject), actor: textOf(c.actor) || '(叙述层)', known: '可知', detail: '当时已经知道' });
        });
        listOf(proj.hidden).forEach(function (c) {
            var v = objOf(K.visibleAt(c, floor)) || {};
            rows.push({
                subject: textOf(c.subject), actor: textOf(c.actor) || '(叙述层)', known: '还没知道',
                detail: (v.learnedAt == null ? '获知楼层未给' : ('第 ' + textOf(v.learnedAt) + ' 楼才知道'))
            });
        });
        listOf(proj.unknown).forEach(function (c) {
            rows.push({ subject: textOf(c.subject), actor: textOf(c.actor) || '(叙述层)', known: '判不了', detail: '获知时间未知，不默认已知也不默认未知' });
        });
        var visibleN = listOf(proj.visible).length;
        var hiddenN = listOf(proj.hidden).length;
        var unknownN = listOf(proj.unknown).length;
        return {
            face: 'ok', rows: rows.slice(0, MAX_ROWS), verdict: 'view-projected', blockers: [],
            visible: visibleN, hidden: hiddenN, unknown: unknownN,
            text: ('第 ' + textOf(floor) + ' 楼' + (actor ? ('（只看 ' + actor + '）') : '')
                + '：可知 ' + textOf(visibleN) + ' 条，还没知道 ' + textOf(hiddenN) + ' 条，判不了 ' + textOf(unknownN) + ' 条 —— '
                + '三种不合并：他那时还不知道与不知道他那时知不知道是两件事。')
        };
    }
    /* ---------------- 4) 版本追溯 ---------------- */
    function versionSection(coords, floor, K) {
        if (floor == null) {
            return {
                face: 'absent', rows: [], verdict: 'floor-absent', blockers: [], traced: 0,
                text: '没给当前楼层（engine.dualTime.floor）：版本追溯不做 —— 不给数也不编数。'
            };
        }
        var rows = coords.slice(0, MAX_ROWS).map(function (c) {
            var v = objOf(K.versionAt(c, floor)) || { version: 'unknown', why: 'not-object' };
            var shown = textOf(v.version);
            if (shown === 'not-yet') shown = '还没知道';
            else if (shown === 'unknown') shown = '判不了';
            return { subject: textOf(c.subject), at: textOf(floor), version: shown, why: textOf(v.why) };
        });
        var traced = rows.filter(function (r) { return r.version !== '还没知道' && r.version !== '判不了'; }).length;
        return {
            face: 'ok', rows: rows, verdict: 'version-traced', blockers: [], traced: traced,
            text: ('第 ' + textOf(floor) + ' 楼当时读到的版本：' + textOf(traced) + ' 条能答，其余写「还没知道」或「判不了」—— '
                + '历史视角取的是当时那一个版本，不是现在这个。')
        };
    }
    /* ---------------- 5) 相对先后（不可比也有名字） ---------------- */
    function orderSection(coords, K) {
        var pairs = [];
        for (var i = 0; i < coords.length && pairs.length < MAX_PAIRS; i += 1) {
            for (var j = i + 1; j < coords.length && pairs.length < MAX_PAIRS; j += 1) {
                pairs.push({ from: coords[i], to: coords[j] });
            }
        }
        var word = { before: '早于', after: '晚于', overlap: '重叠', incomparable: '不可比' };
        var count = { before: 0, after: 0, overlap: 0, incomparable: 0 };
        var rows = pairs.map(function (p) {
            var o = textOf(K.orderOf(p.from, p.to));
            if (!word[o]) o = 'incomparable';
            count[o] += 1;
            return { from: textOf(p.from.subject), to: textOf(p.to.subject), order: word[o] };
        });
        if (!rows.length) {
            return {
                face: 'ok', rows: [], verdict: 'order-empty', blockers: [],
                before: 0, after: 0, overlap: 0, incomparable: 0,
                text: coords.length ? '只有一条坐标：先后比较要有两条才谈得上。' : '一条坐标都没有：先后比较无从谈起。'
            };
        }
        return {
            face: 'ok', rows: rows, verdict: 'order-listed', blockers: [],
            before: count.before, after: count.after, overlap: count.overlap, incomparable: count.incomparable,
            text: ('比较 ' + textOf(rows.length) + ' 组：早于 ' + textOf(count.before) + ' / 晚于 ' + textOf(count.after)
                + ' / 重叠 ' + textOf(count.overlap) + ' / 不可比 ' + textOf(count.incomparable)
                + ' —— 不可比是有名字的答案，不猜一个顺序。')
        };
    }
    /* ---------------- 6) 闪回与部分日期 ---------------- */
    function flashbackSection(coords) {
        var rows = [];
        coords.forEach(function (c) {
            var occ = objOf(c.occurred) || {};
            var halfOpen = occ.state === 'range' && (occ.lo == null || occ.hi == null);
            if (c.flashback) {
                rows.push({
                    subject: textOf(c.subject), kind: '闪回',
                    detail: '发生 ' + axisText(occ) + ' 早于披露 ' + axisText(c.disclosed) + '：合法叙事，不拿披露时间顶发生时间'
                });
            } else if (halfOpen) {
                rows.push({ subject: textOf(c.subject), kind: '部分日期', detail: '只知道 ' + axisText(occ) + ' 这一段，另一端不补' });
            } else if (occ.state === 'inconsistent') {
                rows.push({ subject: textOf(c.subject), kind: '端点颠倒', detail: axisText(occ) + '：不静默交换' });
            }
        });
        if (!rows.length) {
            return {
                face: 'ok', rows: [], verdict: 'no-flashback', blockers: [], flagged: 0,
                text: '没有闪回标记，也没有半开区间：每条发生时间都给了单点。'
            };
        }
        return {
            face: 'ok', rows: rows.slice(0, MAX_ROWS), verdict: 'flashback-listed', blockers: [], flagged: rows.length,
            text: ('部分日期与闪回 ' + textOf(rows.length) + ' 条：区间只给端点，另一端不补；闪回不借披露时间顶发生时间。')
        };
    }
    /* ---------------- 7) 导出 ---------------- */
    function exportSection(parts, coords) {
        var lines = [];
        lines.push('三轴：' + textOf(parts.axes.text));
        lines.push('自洽：' + textOf(parts.consistency.text));
        lines.push('当时：' + textOf(parts.view.text));
        lines.push('版本：' + textOf(parts.version.text));
        lines.push('先后：' + textOf(parts.order.text));
        lines.push('部分：' + textOf(parts.flashback.text));
        coords.slice(0, MAX_ROWS).forEach(function (c) {
            lines.push('  坐标 ' + textOf(c.subject) + '（' + (textOf(c.actor) || '叙述层') + '）：发生 ' + axisText(c.occurred)
                + ' / 披露 ' + axisText(c.disclosed) + ' / 获知 ' + axisText(c.learned));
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
        return { face: 'absent', reason: reason, sections: {}, text: text, summary: { blockers: [reason], warnings: [] } };
    }
    function buildView(plugin) {
        var src = sourceOf(plugin);
        if (!src) return absentView('source-absent', '宿主没给双时间源（engine.dualTime）：读不到三轴，不假装「时间都对上了」。');
        var K = kernelOf();
        if (!K || typeof K.normalizeCoords !== 'function' || typeof K.visibleAt !== 'function'
            || typeof K.projectAt !== 'function' || typeof K.versionAt !== 'function' || typeof K.orderOf !== 'function') {
            return absentView('kernel-absent', '双时间内核（LonShaDualTime）没装上：三轴与当时视角都不可判，这一页不做。');
        }
        if (!Array.isArray(src.coords)) {
            return absentView('coords-absent', '宿主没给坐标表（engine.dualTime.coords 必须是数组）：空账与「没加载」不能同形。');
        }
        var coords = listOf(K.normalizeCoords(src.coords));
        if (!coords.length && src.coords.length) {
            return absentView('coords-invalid', '坐标表里没有一条能归一（缺 subject）：这一页不出半份读数。');
        }
        var floor = (src.floor == null || src.floor === '') ? null : Number(src.floor);
        if (floor != null && !isFinite(floor)) floor = null;
        var actor = textOf(src.actor);
        var axes = axesSection(coords);
        var consistency = consistencySection(coords);
        var view = viewSection(coords, floor, actor, K);
        var version = versionSection(coords, floor, K);
        var order = orderSection(coords, K);
        var flashback = flashbackSection(coords);
        var exp = exportSection({ axes: axes, consistency: consistency, view: view, version: version, order: order, flashback: flashback }, coords);
        var sections = { axes: axes, consistency: consistency, view: view, version: version, order: order, flashback: flashback, export: exp };
        var blockers = [];
        var warnings = [];
        Object.keys(sections).forEach(function (key) {
            listOf(sections[key].blockers).forEach(function (b) { if (blockers.indexOf(b) === -1) blockers.push(b); });
        });
        if (consistency.bad > 0) warnings.push('dual-time-inconsistent');
        if (floor == null) warnings.push('floor-absent');
        var self = null;
        try { self = objOf(K.selfCheck()); } catch (e) { self = null; }
        if (self && self.ok === false) blockers.push('kernel-selfcheck-failed');
        var summary = {
            version: VERSION,
            coords: axes.coords,
            unknownAxes: axes.unknown,
            inconsistent: consistency.bad,
            floor: floor,
            visible: view.visible,
            hidden: view.hidden,
            unknownView: view.unknown,
            traced: version.traced,
            incomparable: order.incomparable,
            flagged: flashback.flagged,
            blockers: blockers,
            warnings: warnings
        };
        return {
            face: blockers.length ? 'error' : 'ok',
            reason: blockers.length ? 'blocked' : 'ok',
            sections: sections, summary: summary,
            text: ('坐标 ' + textOf(summary.coords) + ' 条：三轴未知 ' + textOf(summary.unknownAxes) + ' 处、不一致 '
                + textOf(summary.inconsistent) + ' 条；第 ' + (floor == null ? '(未给)' : textOf(floor)) + ' 楼当时可知 '
                + textOf(summary.visible) + ' / 还没知道 ' + textOf(summary.hidden) + ' / 判不了 ' + textOf(summary.unknownView)
                + '；版本答得出 ' + textOf(summary.traced) + ' 条；先后不可比 ' + textOf(summary.incomparable) + ' 组。'
                + (blockers.length ? ('待修：' + blockers.join('、') + '。') : '六项齐备。')
                + (warnings.length ? ('提醒：' + warnings.join('、') + '。') : ''))
        };
    }
    var PAGES = {
        Q36: {
            id: 'Q36',
            title: '认知双时间',
            plan: 'L29-EA18',
            engine: { global: 'LonShaCognitiveDualTimePage', part: 'buildView', file: 'cognitive-dual-time-page.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到三轴（不是「时间都对上了」）。');
                var view = buildView(env.plugin);
                if (view.face !== 'ok') return kit.blank(view.face === 'error' ? 'error' : 'absent', this.title, view.text);
                var s = view.sections;
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '坐标条数', value: view.summary.coords },
                        { label: '三轴未知', value: view.summary.unknownAxes },
                        { label: '不一致', value: view.summary.inconsistent },
                        { label: '当时可知', value: view.summary.visible },
                        { label: '还没知道', value: view.summary.hidden },
                        { label: '判不了', value: view.summary.unknownView }
                    ],
                    sections: [
                        { kind: 'table', title: '三轴分账', columns: [{ key: 'subject', label: '坐标' }, { key: 'actor', label: '角色' }, { key: 'occurred', label: '何时发生' }, { key: 'disclosed', label: '何时说出' }, { key: 'learned', label: '何时得知' }, { key: 'state', label: '自洽' }], rows: s.axes.rows, emptyText: s.axes.text },
                        { kind: 'table', title: '自洽点名', columns: [{ key: 'subject', label: '坐标' }, { key: 'actor', label: '角色' }, { key: 'why', label: '为什么不自洽' }, { key: 'disclosed', label: '披露' }, { key: 'learned', label: '得知' }], rows: s.consistency.rows, emptyText: s.consistency.text },
                        { kind: 'table', title: '当时视角', columns: [{ key: 'subject', label: '坐标' }, { key: 'actor', label: '角色' }, { key: 'known', label: '这一楼' }, { key: 'detail', label: '说明' }], rows: s.view.rows, emptyText: s.view.text },
                        { kind: 'table', title: '版本追溯', columns: [{ key: 'subject', label: '坐标' }, { key: 'at', label: '楼层' }, { key: 'version', label: '当时版本' }, { key: 'why', label: '理由' }], rows: s.version.rows, emptyText: s.version.text },
                        { kind: 'table', title: '相对先后', columns: [{ key: 'from', label: '坐标' }, { key: 'to', label: '对谁' }, { key: 'order', label: '先后' }], rows: s.order.rows, emptyText: s.order.text },
                        { kind: 'table', title: '闪回与部分日期', columns: [{ key: 'subject', label: '坐标' }, { key: 'kind', label: '类型' }, { key: 'detail', label: '说明' }], rows: s.flashback.rows, emptyText: s.flashback.text }
                    ],
                    notes: view.text.split('\n'),
                    actions: [
                        { id: 'save-snapshot', label: '落盘这次时间读数' },
                        { id: 'save-export', label: '落盘双时间导出' }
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
                    return Promise.resolve({ ok: false, persisted: false, reason: 'view-not-ok', face: view.face });
                }
                if (view.summary.blockers.length) {
                    return Promise.resolve({ ok: false, persisted: false, reason: 'blocked', blockers: view.summary.blockers });
                }
                if (actId === 'save-snapshot') {
                    return Promise.resolve(S.write(plugin, 'Q36', {
                        snapshot: {
                            at: Date.now(), coords: view.summary.coords, unknownAxes: view.summary.unknownAxes,
                            inconsistent: view.summary.inconsistent, floor: view.summary.floor,
                            visible: view.summary.visible, hidden: view.summary.hidden, unknownView: view.summary.unknownView
                        }
                    })).then(function (w) {
                        return { ok: !!w.ok, persisted: !!w.persisted, visible: view.summary.visible, write: w };
                    });
                }
                if (actId === 'save-export') {
                    var ex = view.sections.export;
                    if (ex.verdict !== 'exported') return Promise.resolve({ ok: false, persisted: false, reason: ex.verdict });
                    return Promise.resolve(S.write(plugin, 'Q36', {
                        export: { at: Date.now(), bytes: ex.bytes, coords: view.summary.coords }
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
        axesSection: axesSection,
        consistencySection: consistencySection,
        viewSection: viewSection,
        versionSection: versionSection,
        orderSection: orderSection,
        flashbackSection: flashbackSection,
        exportSection: exportSection,
        axisText: axisText,
        PAGES: PAGES
    });
});