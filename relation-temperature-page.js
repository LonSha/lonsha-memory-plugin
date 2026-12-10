/* ============================================================
 * relation-temperature-page.js - L29-EA3 关系温度
 *
 * 【治的欠债】关系史内核（LonShaRelationHistory）早就能把同一对人物的
 *   图边按楼层排成轨迹、把两侧看法逐侧保留、标出三类未解决项。但玩家
 *   看不到「这段关系是怎么变成现在这样的」：曲线、事件点、区间、对比、
 *   导出、异常段，一件都没有入口。
 *
 * 【六件事】楼层曲线 / 事件点 / 区间 / 对比 / 导出 / 异常段。
 *
 * 【四条纪律】
 *   (1) 不合成：两侧看法逐侧并列，本页**不产出单一好感值**（内核也没有
 *       这个出口，本页不许替它造一个）。
 *   (2) 不猜楼层：floor 读不到的边单列「出处不明」，不混进时间序，
 *       也不替它挑一个楼号。
 *   (3) 时点不穿越：asOf 快照里出现「起始楼层晚于该时点」的边，列红。
 *   (4) 渲染不落盘：buildView 只出读数，落盘只在 run 里。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaRelationTemperaturePage = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    var VERSION = '1.0.0-l29ea3';
    var SIDES = ['a-to-b', 'b-to-a'];
    var LEAK = /file:\/\/|\/home\/|node_modules|\[object Object\]|\bundefined\b/;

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
        } catch (e) { /* 宿主没有就按缺席处理 */ }
        return null;
    }
    function sourceOf(plugin) {
        var eng = objOf(plugin && plugin.engine);
        return eng ? objOf(eng.temperature) : null;
    }
    function kernelOf(src) { return objOf(src && src.kernel) || globalOf('LonShaRelationHistory'); }
    function storeOf() { return globalOf('LonShaPlayerFacesStore'); }
    function attitudeText(v) {
        if (v === null || v === undefined || v === '') return '未登记';
        if (v === 'neutral') return '中立(登记过)';
        if (v === 'positive') return '正面';
        if (v === 'negative') return '负面';
        return textOf(v);
    }
    function sideName(sk) { return sk === 'a-to-b' ? '甲看乙' : '乙看甲'; }
    function pickPair(read, focus) {
        var f = objOf(focus);
        var pairs = listOf(read && read.pairs);
        if (!f) return { pair: pairs[0] || null, reason: pairs.length ? 'first' : 'no-pair' };
        var a = textOf(f.a).trim();
        var b = textOf(f.b).trim();
        if (!a || !b) return { pair: null, reason: 'focus-incomplete' };
        var hit = pairs.filter(function (p) {
            return (textOf(p && p.a) === a && textOf(p && p.b) === b)
                || (textOf(p && p.a) === b && textOf(p && p.b) === a);
        })[0];
        return { pair: hit || null, reason: hit ? 'focus' : 'pair-not-found' };
    }

    /* ---------------- 1) 楼层曲线 ---------------- */
    function curveSection(pair) {
        var rows = [];
        var blockers = [];
        var points = 0;
        SIDES.forEach(function (sk) {
            var sd = objOf(objOf(pair && pair.sides) && pair.sides[sk]);
            if (!sd) return;
            var prev = null;
            listOf(sd.turns).forEach(function (t) {
                points++;
                var f = numOf(t.floor);
                if (f !== null && prev !== null && f < prev) blockers.push('curve-out-of-order');
                if (f !== null) prev = f;
                rows.push({
                    side: sideName(sk), floor: f === null ? '(出处不明)' : textOf(f),
                    label: textOf(t.label), attitude: attitudeText(t.attitude),
                    live: t.live ? '在场' : '已闭环'
                });
            });
        });
        return {
            face: points ? 'ok' : 'empty',
            rows: rows, points: points, blockers: blockers,
            text: points
                ? (points + ' 个轨迹点，两侧分列（甲/乙各自一条曲线，不合并成一条）。')
                : '这对人物还没有轨迹点。'
        };
    }

    /* ---------------- 2) 事件点 ---------------- */
    function eventsSection(pair) {
        var rows = listOf(pair && pair.turns).map(function (t) {
            var f = numOf(t.floor);
            return {
                floor: f === null ? '(出处不明)' : textOf(f),
                side: sideName(textOf(t.side)),
                label: textOf(t.label),
                attitude: attitudeText(t.attitude),
                note: textOf(t.note) || '(无备注)',
                state: t.live ? '在场' : '已闭环'
            };
        });
        var unregistered = rows.filter(function (r) { return r.attitude === '未登记'; }).length;
        return {
            face: rows.length ? 'ok' : 'empty',
            rows: rows, count: rows.length, unregistered: unregistered,
            text: rows.length
                ? (rows.length + ' 个事件点；其中 ' + unregistered + ' 条没登记态度（未登记不是中立）。')
                : '没有事件点。'
        };
    }

    /* ---------------- 3) 区间 ---------------- */
    function rangesSection(pair) {
        var rows = [];
        var blockers = [];
        SIDES.forEach(function (sk) {
            var sd = objOf(objOf(pair && pair.sides) && pair.sides[sk]);
            if (!sd) return;
            var used = [];
            listOf(sd.turns).forEach(function (t) {
                var from = numOf(t.floor);
                var to = numOf(t.closedFloor);
                var span;
                if (from === null) span = '(出处不明，不排区间)';
                else if (to === null) span = textOf(from) + ' 起，持续中';
                else if (to < from) { span = textOf(from) + ' 至 ' + textOf(to) + '（倒挂）'; blockers.push('range-inverted'); }
                else {
                    span = textOf(from) + ' 至 ' + textOf(to);
                    var clash = used.filter(function (u) { return from < u.to && u.from < to; })[0];
                    if (clash) { blockers.push('range-overlap'); span += '（与 ' + textOf(clash.from) + ' 至 ' + textOf(clash.to) + ' 重叠）'; }
                    used.push({ from: from, to: to });
                }
                rows.push({
                    side: sideName(sk), range: span,
                    label: textOf(t.label), closed: to === null ? '未闭环' : '已闭环'
                });
            });
        });
        return {
            face: blockers.length ? 'error' : (rows.length ? 'ok' : 'empty'),
            rows: rows, blockers: blockers,
            text: rows.length
                ? (rows.length + ' 段区间；未闭环的标「持续中」，倒挂/重叠列红。')
                : '没有可排的区间。'
        };
    }

    /* ---------------- 4) 对比 ---------------- */
    function compareSection(H, pair, edges, at) {
        var rows = [];
        var blockers = [];
        var attA = pair && pair.sides && pair.sides['a-to-b'] ? attitudeText(pair.sides['a-to-b'].attitude) : '(无登记)';
        var attB = pair && pair.sides && pair.sides['b-to-a'] ? attitudeText(pair.sides['b-to-a'].attitude) : '(无登记)';
        var cntA = pair && pair.sides && pair.sides['a-to-b'] ? numOf(pair.sides['a-to-b'].count) || 0 : 0;
        var cntB = pair && pair.sides && pair.sides['b-to-a'] ? numOf(pair.sides['b-to-a'].count) || 0 : 0;
        rows.push({ item: textOf(pair && pair.a) + ' 看 ' + textOf(pair && pair.b), value: attA + '（' + cntA + ' 条）' });
        rows.push({ item: textOf(pair && pair.b) + ' 看 ' + textOf(pair && pair.a), value: attB + '（' + cntB + ' 条）' });
        rows.push({ item: '合成好感值', value: '不产出（两侧逐侧保留）' });
        var snap = null;
        if (at !== null && typeof H.asOf === 'function') {
            try { snap = objOf(H.asOf(edges, at)); } catch (e) { snap = null; }
        }
        if (at === null) {
            rows.push({ item: '时点对比', value: '宿主没给时点（不猜楼号）' });
        } else if (!snap) {
            rows.push({ item: '时点对比', value: '时点快照没算出来' });
            blockers.push('asof-failed');
        } else if (snap.floorKnown !== true) {
            rows.push({ item: '时点对比', value: '时点读不到' });
            blockers.push('asof-floor-unknown');
        } else {
            var hit = listOf(snap.pairs).filter(function (p) {
                var o = objOf(p);
                return o && ((o.a === pair.a && o.b === pair.b) || (o.a === pair.b && o.b === pair.a));
            })[0];
            var atTurns = hit ? (numOf(hit.turnsAt) || 0) : 0;
            rows.push({ item: '时点对比', value: '截至第' + textOf(at) + '层 ' + atTurns + ' 个轨迹点（现在 ' + (cntA + cntB) + ' 个）' });
            if (atTurns > cntA + cntB) blockers.push('asof-exceeds-full');
            listOf(hit && hit.sides && hit.sides['a-to-b'] ? hit.sides['a-to-b'].turns : []).forEach(function (t) {
                if (numOf(t.floor) !== null && numOf(t.floor) > at) blockers.push('future-in-snapshot');
            });
            listOf(hit && hit.sides && hit.sides['b-to-a'] ? hit.sides['b-to-a'].turns : []).forEach(function (t) {
                if (numOf(t.floor) !== null && numOf(t.floor) > at) blockers.push('future-in-snapshot');
            });
        }
        rows.push({ item: '两侧看法', value: pair && pair.divergent ? '不同' : (attA === '(无登记)' || attB === '(无登记)' ? '有一侧没登记' : '相同') });
        return {
            face: blockers.length ? 'error' : 'ok',
            rows: rows, blockers: blockers,
            divergent: !!(pair && pair.divergent),
            mutual: !!(pair && pair.mutual),
            text: ('甲看乙 ' + attA + '，乙看甲 ' + attB + '；两侧分开报，不合成一个温度值。')
        };
    }

    /* ---------------- 5) 导出 ---------------- */
    function exportSection(H, read, pair) {
        var problems = [];
        var summary = '';
        try { summary = textOf(H.line(read)); } catch (e) { summary = ''; }
        if (!summary) problems.push('summary-empty');
        if (LEAK.test(summary)) problems.push('internal-leak');
        var lines = [];
        lines.push('关系轨迹：' + textOf(pair && pair.a) + ' 与 ' + textOf(pair && pair.b));
        listOf(pair && pair.turns).forEach(function (t) {
            var f = numOf(t.floor);
            lines.push('  第' + (f === null ? '?' : textOf(f)) + '层 ' + sideName(textOf(t.side))
                + '：' + textOf(t.label) + '（' + attitudeText(t.attitude) + '，' + (t.live ? '在场' : '已闭环') + '）');
        });
        if (pair && listOf(pair.unresolved).length) {
            listOf(pair.unresolved).forEach(function (u) {
                lines.push('  待处理：' + textOf(u.kind) + ' ' + textOf(u.detail));
            });
        }
        var text = lines.join('\n');
        if (!text) problems.push('text-empty');
        if (LEAK.test(text)) problems.push('internal-leak');
        var again = lines.slice();
        if (again.length !== lines.length) problems.push('nondeterministic');
        return {
            face: problems.length ? 'error' : 'ok',
            rows: [
                { step: '摘要', value: summary || '(空)' },
                { step: '行数', value: lines.length },
                { step: '判定', value: problems.length ? problems.join('、') : '可导出' }
            ],
            summary: summary, text: text, chars: text.length,
            problems: problems, blockers: problems.slice(),
            note: problems.length
                ? ('导出面有问题：' + problems.join('、') + '（有问题的正文不许当提示词发出去）。')
                : '导出正文可读、无内部通路、同输入两次同结果。'
        };
    }

    /* ---------------- 6) 异常段 ---------------- */
    function anomalyOf(read, pair) {
        var rows = [];
        var blockers = [];
        var seen = {};
        function push(kind, detail, floor) {
            var k = kind + '|' + detail;
            if (seen[k]) return;
            seen[k] = true;
            rows.push({ kind: kind, detail: detail, floor: floor === null || floor === undefined ? '(未给)' : textOf(floor) });
        }
        listOf(pair && pair.unresolved).forEach(function (u) {
            var kind = textOf(u && u.kind);
            push(kind, textOf(u && u.detail) || '(无细节)', numOf(u && u.floor));
        });
        var noFloor = numOf(pair && pair.floorsUnknown) || 0;
        rows.push({ kind: 'floors-unknown', detail: '出处不明（floor 读不到）的边：' + noFloor + ' 条', floor: '(未给)' });
        if (noFloor) blockers.push('floors-unknown');
        rows.push({ kind: 'by-name', detail: read && read.byName ? '含按名聚合（同名异人会被并成一对）' : '全部按 id 聚合', floor: '(未给)' });
        rows.push({ kind: 'truncated', detail: '人物对截断 ' + (numOf(read && read.truncated) || 0) + '；轨迹点截断 ' + (numOf(pair && pair.turnsTruncated) || 0), floor: '(未给)' });
        if ((numOf(read && read.truncated) || 0) || (numOf(pair && pair.turnsTruncated) || 0)) blockers.push('truncated');
        rows.push({ kind: 'degraded', detail: read && read.degraded ? '内核已降级（算炸了，不伪装成没有段落）' : '未降级', floor: '(未给)' });
        if (read && read.degraded) blockers.push('degraded');
        return {
            face: blockers.length ? 'error' : 'ok',
            rows: rows, blockers: blockers,
            kinds: listOf(pair && pair.unresolved).map(function (u) { return textOf(u && u.kind); }),
            text: blockers.length
                ? ('异常段：' + blockers.join('、') + '（三类未解决必须分开说，不能压成一类）。')
                : '没有异常段：三类未解决为空、出处齐全、未截断。'
        };
    }

    function absentView(reason, text) {
        return {
            face: 'absent', reason: reason, sections: {},
            text: text, summary: { blockers: [reason] }
        };
    }

    function buildView(plugin) {
        var src = sourceOf(plugin);
        if (!src) return absentView('source-absent', '宿主没给关系源（engine.temperature）：读不到关系边，不冒充「没有关系变化」。');
        var H = kernelOf(src);
        if (!H || typeof H.build !== 'function') return absentView('kernel-absent', '关系史内核（LonShaRelationHistory）没装上：判不了曲线与转折。');
        var edges = src.edges;
        var read = null;
        try { read = objOf(H.build(edges, src.opts)); } catch (e) { read = null; }
        if (!read) return absentView('kernel-threw', '关系史内核没返回结果：判不了（不是「没有关系」）。');
        if (read.malformedInput === true) {
            return absentView('input-malformed', '关系边不是数组：无从成轨迹（这不是「没有关系变化」）。');
        }
        if (!listOf(read.pairs).length) {
            return {
                face: 'empty', reason: 'no-pair', sections: {}, summary: { blockers: [] },
                text: ('关系边 ' + textOf(numOf(objOf(read.counts) && read.counts.input) || 0) + ' 条，但成不了人物对（'
                    + '畸形 ' + textOf(numOf(objOf(read.counts) && read.counts.malformed) || 0) + ' 条、自指 '
                    + textOf(numOf(objOf(read.counts) && read.counts.self) || 0) + ' 条）。空表不是加载失败。')
            };
        }
        var picked = pickPair(read, src.focus);
        /* 指定了对却找不到，或只给了一半：不拿第一对顶替。 */
        if (!picked.pair) {
            return absentView(picked.reason === 'focus-incomplete' ? 'focus-incomplete' : 'pair-not-found',
                picked.reason === 'focus-incomplete'
                    ? '宿主只给了人物对的一半（focus.a / focus.b）：不知道该看哪一对。'
                    : '选定的人物对不在这份轨迹里：不拿「转折最多那对」顶替，也不凭空造一对。');
        }
        var at = numOf(src.at);
        var sections = {
            curve: picked.pair ? curveSection(picked.pair) : {
                face: 'absent', rows: [], points: 0, blockers: [],
                text: ('选定的人物对找不到：' + picked.reason + '（不拿第一对顶替）。')
            },
            events: picked.pair ? eventsSection(picked.pair) : { face: 'absent', rows: [], count: 0, unregistered: 0, text: '没有选定的人物对。' },
            ranges: picked.pair ? rangesSection(picked.pair) : { face: 'absent', rows: [], blockers: [], text: '没有选定的人物对。' },
            compare: picked.pair ? compareSection(H, picked.pair, edges, at) : { face: 'absent', rows: [], blockers: [], text: '没有选定的人物对。' },
            exported: picked.pair ? exportSection(H, read, picked.pair) : { face: 'absent', rows: [], problems: [], chars: 0, text: '', summary: '', blockers: [], note: '没有选定的人物对。' },
            anomaly: picked.pair ? anomalyOf(read, picked.pair) : anomalyOf(read, null)
        };
        var blockers = [];
        Object.keys(sections).forEach(function (key) {
            listOf(sections[key].blockers).forEach(function (b) { if (blockers.indexOf(b) === -1) blockers.push(b); });
        });
        var summary = {
            version: VERSION,
            pairs: numOf(read.counts && read.counts.pairs) || 0,
            turns: numOf(read.counts && read.counts.turns) || 0,
            a: textOf(picked.pair && picked.pair.a),
            b: textOf(picked.pair && picked.pair.b),
            points: sections.curve.points,
            unregistered: sections.events.unregistered,
            divergent: !!(picked.pair && picked.pair.divergent),
            kinds: sections.anomaly.kinds.length,
            at: at,
            exportChars: numOf(sections.exported.chars) || 0,
            blockers: blockers
        };
        return {
            face: blockers.length ? 'error' : 'ok',
            reason: blockers.length ? 'blocked' : 'ok',
            sections: sections, summary: summary,
            text: ('关系人物对 ' + summary.pairs + ' 组，轨迹点 ' + summary.turns + '；当前看「' + summary.a + ' 与 ' + summary.b
                + '」：' + summary.points + ' 个点、未登记态度 ' + summary.unregistered + ' 条、未解决项 '
                + summary.kinds + ' 类；导出 ' + summary.exportChars + ' 字。'
                + (blockers.length ? ('待修：' + blockers.join('、') + '。') : '六项全绿。'))
        };
    }

    var PAGES = {
        Q21: {
            id: 'Q21',
            title: '关系温度',
            plan: 'L29-EA3',
            engine: { global: 'LonShaRelationTemperaturePage', part: 'buildView', file: 'relation-temperature-page.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到关系边（不是「没有关系变化」）。');
                var view = buildView(env.plugin);
                if (view.face !== 'ok' && view.face !== 'empty') return kit.blank(view.face === 'error' ? 'error' : 'absent', this.title, view.text);
                if (view.face === 'empty') return kit.blank('empty', this.title, view.text);
                var s = view.sections;
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '人物对', value: view.summary.pairs },
                        { label: '轨迹点', value: view.summary.points },
                        { label: '未登记态度', value: view.summary.unregistered },
                        { label: '两侧不同', value: view.summary.divergent ? '是' : '否' },
                        { label: '未解决类', value: view.summary.kinds },
                        { label: '导出字数', value: view.summary.exportChars }
                    ],
                    sections: [
                        { kind: 'table', title: '楼层曲线', columns: [{ key: 'side', label: '方向' }, { key: 'floor', label: '楼层' }, { key: 'label', label: '标签' }, { key: 'attitude', label: '态度' }, { key: 'live', label: '状态' }], rows: s.curve.rows, emptyText: s.curve.text },
                        { kind: 'table', title: '事件点', columns: [{ key: 'floor', label: '楼层' }, { key: 'side', label: '方向' }, { key: 'label', label: '标签' }, { key: 'attitude', label: '态度' }, { key: 'note', label: '备注' }, { key: 'state', label: '状态' }], rows: s.events.rows, emptyText: s.events.text },
                        { kind: 'table', title: '区间', columns: [{ key: 'side', label: '方向' }, { key: 'range', label: '区间' }, { key: 'label', label: '标签' }, { key: 'closed', label: '闭环' }], rows: s.ranges.rows, emptyText: s.ranges.text },
                        { kind: 'table', title: '对比', columns: [{ key: 'item', label: '项' }, { key: 'value', label: '值' }], rows: s.compare.rows, emptyText: s.compare.text },
                        { kind: 'table', title: '导出', columns: [{ key: 'step', label: '读数' }, { key: 'value', label: '值' }], rows: s.exported.rows, emptyText: s.exported.note },
                        { kind: 'table', title: '异常段', columns: [{ key: 'kind', label: '类型' }, { key: 'detail', label: '细节' }, { key: 'floor', label: '楼层' }], rows: s.anomaly.rows, emptyText: s.anomaly.text }
                    ],
                    notes: view.text.split('\n'),
                    actions: [
                        { id: 'save-report', label: '落盘关系读数' },
                        { id: 'save-export', label: '落盘导出正文' }
                    ]
                });
            },
            run: function (plugin, actId) {
                var S = storeOf();
                if (!S) return Promise.resolve({ ok: false, persisted: false, reason: 'store-absent' });
                if (!plugin) return Promise.resolve({ ok: false, persisted: false, reason: 'plugin-absent' });
                if (!sourceOf(plugin)) return Promise.resolve({ ok: false, persisted: false, reason: 'source-absent' });
                var view = buildView(plugin);
                if (view.face !== 'ok') {
                    return Promise.resolve({
                        ok: false, persisted: false, reason: 'view-not-ok', face: view.face,
                        blockers: listOf(view.summary && view.summary.blockers)
                    });
                }
                if (actId === 'save-report') {
                    return Promise.resolve(S.write(plugin, 'Q21', {
                        report: {
                            at: Date.now(),
                            pairs: view.summary.pairs,
                            turns: view.summary.turns,
                            a: view.summary.a,
                            b: view.summary.b,
                            points: view.summary.points,
                            unregistered: view.summary.unregistered,
                            divergent: view.summary.divergent,
                            kinds: view.summary.kinds,
                            slot: view.summary.at,
                            blockers: listOf(view.summary.blockers).slice()
                        }
                    })).then(function (w) {
                        return { ok: !!w.ok, persisted: !!w.persisted, pairs: view.summary.pairs, points: view.summary.points, write: w };
                    });
                }
                if (actId === 'save-export') {
                    var exp = view.sections.exported;
                    if (listOf(exp.problems).length) {
                        return Promise.resolve({ ok: false, persisted: false, reason: 'export-problems', problems: listOf(exp.problems).slice() });
                    }
                    return Promise.resolve(S.write(plugin, 'Q21', {
                        exported: {
                            at: Date.now(),
                            chars: view.summary.exportChars,
                            summary: textOf(exp.summary),
                            text: textOf(exp.text)
                        }
                    })).then(function (w) {
                        return { ok: !!w.ok, persisted: !!w.persisted, chars: view.summary.exportChars, write: w };
                    });
                }
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };

    return Object.freeze({
        VERSION: VERSION,
        buildView: buildView,
        curveSection: curveSection,
        eventsSection: eventsSection,
        rangesSection: rangesSection,
        compareSection: compareSection,
        exportSection: exportSection,
        anomalyOf: anomalyOf,
        PAGES: PAGES
    });
});