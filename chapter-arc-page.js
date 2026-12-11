/* ============================================================
 * chapter-arc-page.js - L30-CA4 章节弧（玩家面）
 *
 * 【治的欠债】chapter-arc.js（413 行）已经把章节弧这件最难的事做完了：
 *   内容指纹（楼层/重绘路径 + 来源增量）、ok/stale/invalid 三态判定、
 *   区间载荷裁剪、白名单上下文、模型回包的严格解析（丢弃编造 ID）。
 *   但这些读数只喂给章节生成流水线与诊断面 —— **玩家看不见**：
 *   这一章到底还作不作数（上次重绘之后它已经 stale 了）、
 *   摘要多长、里程碑是哪三个事件、这一段净变化了什么、模型有没有编 ID。
 *   这正是「章节记忆悄悄过期了，玩家还在拿它当真」的地方。
 *
 * 【六件事 + 落盘】
 *   ① 内容指纹（fingerprintOf：swipeSignature / sourceDeltaHash）
 *   ② 三态判定（statusOf：ok / stale / invalid + 具体原因）
 *   ③ 载荷裁剪（buildPayload：保留几条事件/实体/边、丢了几条）
 *   ④ 白名单上下文（contextOf：合法事件 ID / 实体 ID 各几个）
 *   ⑤ 回包解析（parseChapter：章节 + 被丢弃的编造 ID + 警告）
 *   ⑥ 落盘（快照 / 导出）
 *
 * 【四条纪律】
 *   (1) 一律走内核：指纹、三态、裁剪、上下文、解析全部调 chapter-arc。
 *   (2) **stale 不是 invalid**：内容变了只标记不删；区间端点不在活动楼层才 invalid。
 *       stale 章节仍然可读（只是要重算），把它画成「没有章节」会误导玩家重写剧情。
 *   (3) 「没给」不等于「没有」：没交图谱 / 没交楼层区间 / 没交模型回包时，
 *       对应栏目报 absent 并点名缺哪一件，不报成「0 条事件」。
 *   (4) 编造的 ID 必须念出来：parseChapter 丢掉的 keyEntityIds/milestoneEventIds
 *       要显示为「丢弃 N 个不存在的 ID」，而不是静默消失。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaChapterArcPage = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    var VERSION = '1.0.0-l30ca4';
    var LEAK = /(\/home\/|node_modules|\[object Object\])/;
    var MAX_ROWS = 20;

    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v == null ? '' : String(v); }
    function caOf() {
        try {
            if (typeof globalThis !== 'undefined' && globalThis.LonShaChapterArc) return globalThis.LonShaChapterArc;
            if (typeof window !== 'undefined' && window.LonShaChapterArc) return window.LonShaChapterArc;
        } catch (e) { /* 缺席按缺席处理 */ }
        return null;
    }
    function storeOf() {
        try {
            if (typeof globalThis !== 'undefined' && globalThis.LonShaPlayerFacesStore) return globalThis.LonShaPlayerFacesStore;
            if (typeof window !== 'undefined' && window.LonShaPlayerFacesStore) return window.LonShaPlayerFacesStore;
        } catch (e) { /* 同上 */ }
        return null;
    }

    /* ---------------- 1) 内容指纹 ---------------- */
    function printSection(ca, env) {
        if (!ca || typeof ca.fingerprintOf !== 'function') {
            return { state: 'absent', why: 'module-absent', fp: null, text: '章节弧内核不在装载面：算不出内容指纹。' };
        }
        var hasAny = (env.swipes !== undefined) || (env.sources !== undefined) || (env.payload !== undefined);
        if (!hasAny) {
            return { state: 'absent', why: 'sources-not-supplied', fp: null, text: '宿主没交楼层路径 / 来源 / 载荷：算不出指纹（不是「内容没变」）。' };
        }
        var fp = null;
        try { fp = ca.fingerprintOf({ swipes: env.swipes, sources: env.sources, payload: env.payload }); }
        catch (e) { return { state: 'error', why: textOf(e && e.message), fp: null, text: '算指纹时抛错：' + textOf(e && e.message) }; }
        return { state: 'ok', why: '', fp: fp, text: '路径指纹 ' + textOf(fp && fp.swipeSignature) + ' · 内容指纹 ' + textOf(fp && fp.sourceDeltaHash) };
    }
    /* ---------------- 2) 三态判定 ---------------- */
    function statusSection(ca, chapter, fp, activeFloors) {
        if (!ca || typeof ca.statusOf !== 'function') {
            return { state: 'absent', why: 'module-absent', status: '', reason: '', text: '章节弧内核不在装载面：判不了这一章还作不作数。' };
        }
        if (!chapter) {
            return { state: 'absent', why: 'chapter-not-supplied', status: '', reason: '', text: '这一区间还没有章节弧：无从判定（不是「已失效」）。' };
        }
        var r = null;
        try { r = ca.statusOf(chapter, fp, activeFloors); }
        catch (e) { return { state: 'error', why: textOf(e && e.message), status: '', reason: '', text: '判三态时抛错：' + textOf(e && e.message) }; }
        var st = textOf(r && r.status);
        var why = textOf(r && r.reason);
        if (st === 'ok') return { state: 'ok', status: 'ok', reason: '', text: '这一章仍然作数（区间在活动楼层内，内容指纹也没变）。' };
        if (st === 'stale') return { state: 'stale', status: 'stale', reason: why, text: '这一章**已过期但还留着**：' + why + '。过期只做标记、不删，重算即可。' };
        if (st === 'invalid') return { state: 'invalid', status: 'invalid', reason: why, text: '这一章的区间本身不成立：' + why + '。需要按新区间重做。' };
        return { state: 'error', status: st, reason: why, text: '三态读数认不出：' + st };
    }
    /* ---------------- 3) 载荷裁剪 ---------------- */
    function payloadSection(ca, env, start, end) {
        if (!ca || typeof ca.buildPayload !== 'function') {
            return { state: 'absent', why: 'module-absent', payload: null, counts: {}, text: '章节弧内核不在装载面：裁不了载荷。' };
        }
        if (env.graph === undefined) {
            return { state: 'absent', why: 'graph-not-supplied', payload: null, counts: {}, text: '宿主没交事件图谱：裁不了载荷（不是「这段 0 条事件」）。' };
        }
        if (start === null || end === null) {
            return { state: 'absent', why: 'floors-not-supplied', payload: null, counts: {}, text: '宿主没交楼层区间：裁不了载荷。' };
        }
        var p = null;
        try { p = ca.buildPayload(env.graph || {}, start, end, { floorOf: (typeof env.floorOf === 'function' ? env.floorOf : undefined) }); }
        catch (e) { return { state: 'error', why: textOf(e && e.message), payload: null, counts: {}, text: '裁载荷时抛错：' + textOf(e && e.message) }; }
        var counts = {
            events: listOf(p && p.events).length,
            entities: listOf(p && p.entities).length,
            edges: listOf(p && p.edges).length,
            dropped: Number(p && p.dropped) || 0
        };
        if (!counts.events) {
            return { state: 'empty', why: 'no-event-in-range', payload: p, counts: counts, text: '这个区间里没有事件（不是「图谱读不到」）：' + textOf(start) + ' ~ ' + textOf(end) + ' 楼。' };
        }
        return {
            state: 'ok', why: '', payload: p, counts: counts,
            text: '区间 ' + textOf(start) + ' ~ ' + textOf(end) + '：事件 ' + textOf(counts.events) + ' 条、实体 ' + textOf(counts.entities)
                + ' 个、边 ' + textOf(counts.edges) + ' 条' + (counts.dropped ? ('（超上限丢弃 ' + textOf(counts.dropped) + ' 条）') : '')
        };
    }
    /* ---------------- 4) 白名单上下文 ---------------- */
    function ctxSection(ca, payload, payloadState) {
        if (!ca || typeof ca.contextOf !== 'function') {
            return { state: 'absent', why: 'module-absent', ctx: null, text: '章节弧内核不在装载面：数不出白名单。' };
        }
        if (payloadState !== 'ok') {
            return { state: 'absent', why: 'payload-not-ready', ctx: null, text: '载荷没裁出来：白名单也就没有（不是「一个合法 ID 都没有」）。' };
        }
        var c = null;
        try { c = ca.contextOf(payload); }
        catch (e) { return { state: 'error', why: textOf(e && e.message), ctx: null, text: '数白名单时抛错：' + textOf(e && e.message) }; }
        var ev = Object.keys(objOf(c && c.eventIds) || {}).length;
        var en = Object.keys(objOf(c && c.entityIds) || {}).length;
        return { state: 'ok', why: '', ctx: c, events: ev, entities: en, text: '本区间合法事件 ID ' + textOf(ev) + ' 个、实体 ID ' + textOf(en) + ' 个（模型只能从这两个名单里挑）。' };
    }
    /* ---------------- 5) 回包解析 ---------------- */
    function parseSection(ca, env, ctx, start, end) {
        if (!ca || typeof ca.parseChapter !== 'function') {
            return { state: 'absent', why: 'module-absent', chapter: null, fabricated: null, warnings: [], text: '章节弧内核不在装载面：解析不了模型回包。' };
        }
        if (env.raw === undefined) {
            return { state: 'absent', why: 'raw-not-supplied', chapter: null, fabricated: null, warnings: [], text: '这一轮还没拿到模型回包：无从解析（不是「模型交了空章节」）。' };
        }
        var r = null;
        try { r = ca.parseChapter(env.raw, ctx || { eventIds: {}, entityIds: {} }, { floorStart: start, floorEnd: end }); }
        catch (e) { return { state: 'error', why: textOf(e && e.message), chapter: null, fabricated: null, warnings: [], text: '解析回包时抛错：' + textOf(e && e.message) }; }
        if (!r || r.ok !== true) {
            return { state: 'error', why: textOf(r && r.reason), chapter: null, fabricated: null, warnings: [], text: '模型回包不合规：' + textOf(r && r.reason) };
        }
        var c = objOf(r.chapter) || {};
        var fab = objOf(r.fabricated) || {};
        var dropped = listOf(fab.keyEntityIds).length + listOf(fab.milestoneEventIds).length;
        var warnings = listOf(r.warnings).map(textOf);
        return {
            state: 'ok', why: '', chapter: c, fabricated: fab, warnings: warnings,
            title: textOf(c.title), summary: textOf(c.summary), summaryLen: textOf(c.summary).length,
            milestones: listOf(c.milestoneEventIds).length, keyEntities: listOf(c.keyEntityIds).length,
            netChanges: listOf(c.netStateChanges).length, dropped: dropped,
            text: '章节「' + textOf(c.title) + '」摘要 ' + textOf(textOf(c.summary).length) + ' 字，里程碑 ' + textOf(listOf(c.milestoneEventIds).length)
                + ' 个事件，关键实体 ' + textOf(listOf(c.keyEntityIds).length) + ' 个，净变化 ' + textOf(listOf(c.netStateChanges).length) + ' 条'
                + (dropped ? ('；**丢弃 ' + textOf(dropped) + ' 个不存在的 ID**') : '')
                + (warnings.length ? ('（警告：' + warnings.join('；') + '）') : '')
        };
    }
    /* ---------------- 导出 ---------------- */
    function exportText(v) {
        var lines = [];
        lines.push('章节弧 · ' + (v.status.status || '未判定'));
        lines.push('指纹：' + v.print.text);
        lines.push('三态：' + v.status.text);
        lines.push('载荷：' + v.payload.text);
        lines.push('白名单：' + v.ctx.text);
        lines.push('回包：' + v.parse.text);
        if (v.parse.chapter) {
            lines.push('  标题：' + textOf(v.parse.chapter.title));
            lines.push('  摘要：' + textOf(v.parse.chapter.summary));
            listOf(v.parse.chapter.netStateChanges).slice(0, MAX_ROWS).forEach(function (s) { lines.push('  净变化：' + textOf(s)); });
        }
        return lines.join('\n');
    }

    function buildView(env) {
        var e = objOf(env) || {};
        var ca = caOf();
        var blockers = [];
        var warnings = [];

        var start = (e.floorStart === undefined || e.floorStart === null) ? null : Number(e.floorStart);
        var end = (e.floorEnd === undefined || e.floorEnd === null) ? null : Number(e.floorEnd);
        if (start !== null && !isFinite(start)) start = null;
        if (end !== null && !isFinite(end)) end = null;

        var print = printSection(ca, e);
        var chapter = objOf(e.chapter);
        var status = statusSection(ca, chapter, print.fp, e.activeFloors);
        var payload = payloadSection(ca, e, start, end);
        var ctx = ctxSection(ca, payload.payload, payload.state);
        var parse = parseSection(ca, e, ctx.ctx, start, end);

        if (!ca) blockers.push('章节弧内核不在装载面');
        if (print.state === 'absent') warnings.push('指纹没算：' + print.why);
        if (status.state === 'stale') warnings.push('这一章已过期（stale）：只标记不删，重算即可');
        if (status.state === 'invalid') blockers.push('章节区间不成立：' + status.reason);
        if (payload.state === 'absent') warnings.push('载荷没裁：' + payload.why);
        if (parse.state === 'error') blockers.push('模型回包不合规：' + parse.why);
        if (parse.state === 'ok' && parse.dropped) warnings.push('模型编造了 ' + textOf(parse.dropped) + ' 个不存在的 ID，已被丢弃');

        var face;
        if (!ca || parse.state === 'error' || status.state === 'invalid') face = 'error';
        else if (!chapter && payload.state !== 'ok') face = 'absent';
        else if (payload.state === 'empty') face = 'empty';
        else face = 'ok';

        var summary = {
            status: status.status,
            reason: status.reason,
            events: textOf(payload.counts.events || 0),
            entities: textOf(payload.counts.entities || 0),
            edges: textOf(payload.counts.edges || 0),
            droppedEvents: textOf(payload.counts.dropped || 0),
            title: parse.title || '',
            summaryLen: textOf(parse.summaryLen || 0),
            milestones: textOf(parse.milestones || 0),
            netChanges: textOf(parse.netChanges || 0),
            fabricated: textOf(parse.dropped || 0)
        };

        var text = '章节弧 ' + (start === null ? '(未给区间)' : (textOf(start) + ' ~ ' + textOf(end)))
            + '：三态 ' + (summary.status || status.state)
            + '；载荷 事件 ' + summary.events + ' / 实体 ' + summary.entities
            + '；回包 ' + (parse.state === 'ok' ? ('「' + summary.title + '」' + summary.summaryLen + ' 字') : parse.state)
            + '。'
            + (blockers.length ? ('待修：' + blockers.join('、') + '。') : '六项齐备。')
            + (warnings.length ? ('提醒：' + warnings.join('；') + '。') : '');

        var v = {
            face: face, reason: blockers.length ? 'blocked' : 'ok',
            summary: summary,
            sections: { print: print, status: status, payload: payload, ctx: ctx, parse: parse },
            blockers: blockers, warnings: warnings, text: text, exportText: exportText
        };
        v.exportText_ = exportText(v.sections);
        return v;
    }

    var PAGES = {
        Q40: {
            id: 'Q40',
            title: '章节弧',
            plan: 'L30-CA4',
            engine: { global: 'LonShaChapterArcPage', part: 'buildView', file: 'chapter-arc-page.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到章节弧（不是「这一章不存在」）。');
                var view = buildView(env);
                if (view.face !== 'ok') return kit.blank(view.face === 'error' ? 'error' : (view.face === 'empty' ? 'empty' : 'absent'), this.title, view.text);
                var s = view.sections;
                var changes = listOf(s.parse.chapter && s.parse.chapter.netStateChanges).slice(0, MAX_ROWS).map(function (x) { return { text: textOf(x) }; });
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '这一章', value: view.summary.status || '(未判定)' },
                        { label: '摘要字数', value: view.summary.summaryLen },
                        { label: '里程碑', value: view.summary.milestones + ' 个事件' },
                        { label: '关键实体', value: textOf(s.parse.keyEntities || 0) + ' 个' },
                        { label: '净变化', value: view.summary.netChanges + ' 条' },
                        { label: '丢弃编造 ID', value: view.summary.fabricated }
                    ],
                    sections: [
                        { kind: 'note', title: '这一章还作不作数', text: s.status.text },
                        { kind: 'note', title: '内容指纹', text: s.print.text },
                        { kind: 'note', title: '区间载荷', text: s.payload.text },
                        { kind: 'note', title: '白名单', text: s.ctx.text },
                        { kind: 'note', title: '模型回包', text: s.parse.text },
                        { kind: 'table', title: '这一段净状态变化', columns: [{ key: 'text', label: '净变化' }], rows: changes, emptyText: '这一章没有净状态变化（模型没报，或还没解析回包）。' }
                    ],
                    notes: view.text.split('\n'),
                    actions: [
                        { id: 'save-snapshot', label: '落盘这一章的读数' },
                        { id: 'save-export', label: '落盘章节弧导出' }
                    ]
                });
            },
            run: function (plugin, actId, env) {
                var S = storeOf();
                if (!S) return Promise.resolve({ ok: false, persisted: false, reason: 'store-absent' });
                if (!plugin) return Promise.resolve({ ok: false, persisted: false, reason: 'plugin-absent' });
                var view = buildView(env || { plugin: plugin });
                if (view.blockers.length) return Promise.resolve({ ok: false, persisted: false, reason: view.face === 'absent' ? 'view-absent' : 'blocked', blockers: view.blockers });
                var ex = view.exportText_;
                if (LEAK.test(ex)) return Promise.resolve({ ok: false, persisted: false, reason: 'path-leak' });
                if (actId === 'save-snapshot') {
                    return Promise.resolve(S.write(plugin, 'Q40', {
                        snapshot: {
                            at: Date.now(), status: view.summary.status, events: Number(view.summary.events) || 0,
                            summaryLen: Number(view.summary.summaryLen) || 0, milestones: Number(view.summary.milestones) || 0,
                            fabricated: Number(view.summary.fabricated) || 0
                        }
                    })).then(function (w) { return { ok: !!w.ok, persisted: !!w.persisted, write: w }; });
                }
                if (actId === 'save-export') {
                    return Promise.resolve(S.write(plugin, 'Q40', {
                        export: { at: Date.now(), bytes: ex.length, status: view.summary.status }
                    })).then(function (w) { return { ok: !!w.ok, persisted: !!w.persisted, bytes: ex.length, write: w }; });
                }
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };

    return Object.freeze({
        VERSION: VERSION,
        buildView: buildView,
        printSection: printSection,
        statusSection: statusSection,
        payloadSection: payloadSection,
        ctxSection: ctxSection,
        parseSection: parseSection,
        exportText: exportText,
        PAGES: PAGES
    });
});