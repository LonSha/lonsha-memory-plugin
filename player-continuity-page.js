/* ============================================================
 * player-continuity-page.js - L30-CA1 断点续读（玩家面）
 *
 * 【治的欠债】player-continuity.js（218 行）+ player-continuity-ui.js（76 行）已经把
 *   五件事算准了：续读点、场景里能用的那句偏好、整理/保存/注入三态、回填状态徽章、
 *   事实对账。但这些读数只喂给 index.js 与两条生成流水线 —— **玩家一个都看不见**：
 *   续到哪了、上一句线索是什么、这段记忆到底存没存上、这次注入的是哪一类提示，
 *   全靠玩家自己猜。tools/analyze_ledger.mjs 修掉形态缺陷后，它属于
 *   「只被机器读、玩家从不看见」这一类（不是没人读，是没人看得见）。
 *
 * 【六件事 + 落盘】
 *   ① 续读点（here：最后一条玩家看得见的楼 + 未闭合线索）
 *   ② 场景用句（expression：这一刻要不要用行动照顾已知偏好）
 *   ③ 进度三态（organized / saved / injected，未确认写「尚未确认」）
 *   ④ 回填徽章（backfillStatus：本批提取到几楼、是否获保存确认）
 *   ⑤ 事实对账（matches：这一楼里哪条事实真的被观测到）
 *   ⑥ 落盘（快照 / 导出，走 LonShaPlayerFacesStore，回执如实）
 *
 * 【四条纪律】
 *   (1) 一律走内核：续读走 resume，用句走 expression，三态走 progress，
 *       徽章走 backfillStatus，对账走 matches —— 页面不自算第二套口径。
 *   (2) 四态不同形：模块不在 -> absent；接上了真没有 -> empty；抛错 -> error；
 *       取到值 -> ok。四条文案互不相同。
 *   (3) 「没给」不等于「没有」：宿主没交线索列表 / 记忆行 / 回填结果时，
 *       报 absent 并点名缺哪一件，不许写成「一条都没有」。
 *   (4) 未确认就是未确认：三态里的「尚未确认」原样保留，不翻译成「已完成」。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaPlayerContinuityPage = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    var VERSION = '1.0.0-l30ca1';
    var MAX_FACTS = 20;
    var LEAK = /(\/home\/|node_modules|\[object Object\])/;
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
    function pcOf() { return globalOf('LonShaPlayerContinuity'); }
    function storeOf() { return globalOf('LonShaPlayerFacesStore'); }
    /* 真宿主：env 不给就向内核要（内核的 ctx 自己读 SillyTavern）；测试：env.ctx 直接注入。 */
    function ctxOf(env) {
        if (env && env.ctx) return env.ctx;
        var pc = pcOf();
        if (!pc || typeof pc.ctx !== 'function') return null;
        try { return pc.ctx(); } catch (e) { return { _ctxError: textOf(e && e.message) }; }
    }
    function engineOf(env) {
        var p = objOf(env && env.plugin);
        return p ? objOf(p.engine) : null;
    }

    /* ---------------- 1) 续读点 ---------------- */
    function resumeSection(pc, c, threads) {
        if (!pc || typeof pc.resume !== 'function') {
            return { state: 'absent', why: 'module-absent', here: null, thread: null, text: '断点续读内核不在装载面：读不到续读点（不是「没有未完的对话」）。' };
        }
        var r = null;
        try { r = pc.resume(c, threads); } catch (e) { return { state: 'error', why: textOf(e && e.message), here: null, thread: null, text: '读到一半抛错：' + textOf(e && e.message) }; }
        if (!r || !r.here) {
            return { state: 'empty', why: 'no-visible-floor', here: null, thread: null, text: '这段对话里还没有玩家看得见的楼（不是读不到）。' };
        }
        return {
            state: 'ok', why: '', here: r.here, thread: r.thread || null,
            text: '续读到第 ' + textOf(r.here.floor) + ' 楼；'
                + (r.thread ? ('未闭合线索在第 ' + textOf(r.thread.floor) + ' 楼') : '没有未闭合的线索')
        };
    }
    /* ---------------- 2) 场景用句 ---------------- */
    function expressionSection(pc, c, rows) {
        if (!pc || typeof pc.expression !== 'function') {
            return { state: 'absent', why: 'module-absent', line: '', text: '连续性内核不在装载面：算不出这一场能不能用那句偏好。' };
        }
        if (rows === null) {
            return { state: 'absent', why: 'rows-not-supplied', line: '', text: '宿主没交记忆行：算不出这一场的可用句（不是「没有偏好」）。' };
        }
        var line = '';
        try { line = pc.expression(c, rows) || ''; } catch (e) { return { state: 'error', why: textOf(e && e.message), line: '', text: '算用句时抛错：' + textOf(e && e.message) }; }
        if (!line) return { state: 'empty', why: 'no-scene-hit', line: '', text: '这一刻的场面用不上那句偏好（不是「偏好丢了」）。' };
        return { state: 'ok', why: '', line: line, text: line };
    }
    /* ---------------- 3) 进度三态 ---------------- */
    function progressSection(pc, c, engine) {
        if (!pc || typeof pc.progress !== 'function') {
            return { state: 'absent', why: 'module-absent', rows: [], text: '连续性内核不在装载面：三态读不到。' };
        }
        if (!engine) return { state: 'absent', why: 'engine-absent', rows: [], text: '宿主没给引擎：整理 / 保存 / 注入三态都读不到（不是「都没做」）。' };
        var p = {};
        try { p = pc.progress(c, engine) || {}; } catch (e) { return { state: 'error', why: textOf(e && e.message), rows: [], text: '读三态时抛错：' + textOf(e && e.message) }; }
        var rows = [
            { key: 'organized', label: '整理到', value: textOf(p.organized) || '尚未确认' },
            { key: 'saved', label: '存到', value: textOf(p.saved) || '尚未确认' },
            { key: 'injected', label: '本轮注入', value: textOf(p.injected) || '尚未确认' }
        ];
        var pending = rows.filter(function (r) { return r.value === '尚未确认'; }).length;
        return { state: 'ok', why: '', rows: rows, pending: pending,
            text: '整理 ' + rows[0].value + ' / 保存 ' + rows[1].value + ' / 注入 ' + rows[2].value
                + (pending ? ('（其中 ' + textOf(pending) + ' 项尚未确认，不写成已完成）') : '') };
    }
    /* ---------------- 4) 回填徽章 ---------------- */
    function backfillSection(pc, result) {
        if (!pc || typeof pc.backfillStatus !== 'function') {
            return { state: 'absent', why: 'module-absent', badge: '', text: '连续性内核不在装载面：回填状态读不到。' };
        }
        if (result === null) return { state: 'absent', why: 'no-run', badge: '', text: '这一轮没扫描过回填（不是「没有可回填的楼」）。' };
        var st = null;
        try { st = pc.backfillStatus(objOf(result) || {}); } catch (e) { return { state: 'error', why: textOf(e && e.message), badge: '', text: '读徽章时抛错：' + textOf(e && e.message) }; }
        return { state: 'ok', why: '', badge: textOf(st && st.badge), text: textOf(st && st.why) || textOf(st && st.badge) };
    }
    /* ---------------- 5) 事实对账 ---------------- */
    function factSection(pc, c, engine, floor, quote) {
        if (!pc || typeof pc.matches !== 'function') {
            return { state: 'absent', why: 'module-absent', rows: [], text: '连续性内核不在装载面：对不了账。' };
        }
        if (!engine) return { state: 'absent', why: 'engine-absent', rows: [], text: '宿主没给引擎：读不到事实账（不是「一条事实都没有」）。' };
        if (floor == null || floor < 0) return { state: 'absent', why: 'floor-unknown', rows: [], text: '读不到续读楼号：这一楼对不了账。' };
        var got = [];
        try { got = listOf(pc.matches(c, floor, engine, textOf(quote))); } catch (e) { return { state: 'error', why: textOf(e && e.message), rows: [], text: '对账时抛错：' + textOf(e && e.message) }; }
        var rows = got.slice(0, MAX_FACTS).map(function (x) {
            var f = objOf(x && x.fact) || {};
            return {
                subject: textOf(f.subject), predicate: textOf(f.predicate), value: textOf(f.value),
                observed: x.observed ? '已观测' : '未观测', floor: textOf(f.from)
            };
        });
        if (!rows.length) return { state: 'empty', why: 'no-fact-on-floor', rows: [], text: '这一楼里没有可对账的事实（不是「对不上」）。' };
        var obs = rows.filter(function (r) { return r.observed === '已观测'; }).length;
        return { state: 'ok', why: '', rows: rows, observed: obs, cut: got.length > MAX_FACTS,
            text: '这一楼可对账 ' + textOf(got.length) + ' 条，其中真被观测到 ' + textOf(obs) + ' 条'
                + (got.length > MAX_FACTS ? ('（只列前 ' + textOf(MAX_FACTS) + ' 条）') : '') };
    }
    /* ---------------- 导出（确定性：同一份读数两次逐字节相同） ---------------- */
    function exportText(v) {
        var lines = [];
        lines.push('断点续读 · 第 ' + textOf(v.resume.here ? v.resume.here.floor : '(无)') + ' 楼');
        lines.push('续读：' + v.resume.text);
        lines.push('用句：' + (v.expression.line || '这一刻用不上'));
        v.progress.rows.forEach(function (r) { lines.push(r.label + '：' + r.value); });
        lines.push('回填：' + (v.backfill.badge ? (v.backfill.badge + ' · ' + v.backfill.text) : '这一轮没扫描过'));
        lines.push('对账：' + v.facts.text);
        v.facts.rows.forEach(function (r) { lines.push('  ' + r.subject + '.' + r.predicate + ' = ' + r.value + ' [' + r.observed + ']'); });
        return lines.join('\n');
    }

    function buildView(env) {
        var pc = pcOf();
        var c = ctxOf(env);
        var engine = engineOf(env);
        var blockers = [];
        var warnings = [];
        if (!pc) blockers.push('连续性内核不在装载面');
        if (!c) blockers.push('宿主没有聊天上下文');
        if (c && c._ctxError) blockers.push('读上下文抛错：' + c._ctxError);

        var threads = Array.isArray(env && env.threads) ? env.threads : null;
        var rows = Array.isArray(env && env.rows) ? env.rows : null;
        var backRun = (env && env.backfill !== undefined) ? env.backfill : null;

        var resume = resumeSection(pc, c, threads || []);
        var expression = expressionSection(pc, c, rows);
        var progress = progressSection(pc, c, engine);
        var backfill = backfillSection(pc, backRun);
        var floor = resume.here ? resume.here.floor : null;
        var quote = resume.here ? resume.here.text : '';
        var facts = factSection(pc, c, engine, floor, quote);

        var sections = { resume: resume, expression: expression, progress: progress, backfill: backfill, facts: facts };
        var summary = {
            floor: floor,
            hasThread: !!(resume.thread),
            pending: textOf(progress.pending),
            observed: textOf(facts.observed || 0),
            facts: facts.rows.length,
            face: resume.state
        };
        if (threads === null) warnings.push('宿主没交线索列表：只说「没有未闭合线索」时不代表真没有');
        if (rows === null) warnings.push('宿主没交记忆行：用句一栏按缺席报');
        if (backRun === null) warnings.push('这一轮没跑回填：徽章一栏按缺席报');
        if (resume.state === 'absent' || resume.state === 'error') blockers.push('续读点读不到');

        var face = blockers.length ? (resume.state === 'error' ? 'error' : 'absent') : 'ok';
        var text = '续读到 ' + (floor == null ? '(无)' : ('第 ' + textOf(floor) + ' 楼'))
            + '：' + resume.text
            + ' 用句 ' + (expression.state === 'ok' ? '可用' : (expression.state === 'empty' ? '这一刻用不上' : expression.state))
            + '；三态 ' + (progress.state === 'ok' ? textOf(progress.pending) + ' 项未确认' : progress.state)
            + '；对账 ' + (facts.state === 'ok' ? textOf(facts.observed) + '/' + textOf(facts.rows.length) : facts.state) + '。'
            + (blockers.length ? ('待修：' + blockers.join('、') + '。') : '六项齐备。')
            + (warnings.length ? ('提醒：' + warnings.join('；') + '。') : '');

        var v = { face: face, reason: blockers.length ? 'blocked' : 'ok', summary: summary, sections: sections, blockers: blockers, warnings: warnings, text: text, exportText: exportText };
        v.exportText_ = exportText({ resume: resume, expression: expression, progress: progress, backfill: backfill, facts: facts });
        return v;
    }

    var PAGES = {
        Q37: {
            id: 'Q37',
            title: '断点续读',
            plan: 'L30-CA1',
            engine: { global: 'LonShaPlayerContinuityPage', part: 'buildView', file: 'player-continuity-page.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到续读点（不是「没有未完的对话」）。');
                var view = buildView(env);
                if (view.face !== 'ok') return kit.blank(view.face === 'error' ? 'error' : 'absent', this.title, view.text);
                var s = view.sections;
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '续读楼', value: view.summary.floor == null ? '(无)' : view.summary.floor },
                        { label: '未闭合线索', value: view.summary.hasThread ? '有' : '无' },
                        { label: '未确认项', value: view.summary.pending },
                        { label: '已观测事实', value: view.summary.observed },
                        { label: '可对账事实', value: view.summary.facts }
                    ],
                    sections: [
                        { kind: 'note', title: '续读点', text: s.resume.text },
                        { kind: 'note', title: '这一刻的用句', text: s.expression.text },
                        { kind: 'table', title: '整理 / 保存 / 注入', columns: [{ key: 'label', label: '环节' }, { key: 'value', label: '读到' }], rows: s.progress.rows, emptyText: s.progress.text },
                        { kind: 'note', title: '回填状态', text: s.backfill.text },
                        { kind: 'table', title: '事实对账（这一楼）', columns: [{ key: 'subject', label: '主体' }, { key: 'predicate', label: '字段' }, { key: 'value', label: '值' }, { key: 'observed', label: '观测' }, { key: 'floor', label: '来自' }], rows: s.facts.rows, emptyText: s.facts.text }
                    ],
                    notes: view.text.split('\n'),
                    actions: [
                        { id: 'save-snapshot', label: '落盘这次续读读数' },
                        { id: 'save-export', label: '落盘断点续读导出' }
                    ]
                });
            },
            run: function (plugin, actId, env) {
                var S = storeOf();
                if (!S) return Promise.resolve({ ok: false, persisted: false, reason: 'store-absent' });
                if (!plugin) return Promise.resolve({ ok: false, persisted: false, reason: 'plugin-absent' });
                var view = buildView(env || { plugin: plugin });
                if (view.face === 'absent') return Promise.resolve({ ok: false, persisted: false, reason: 'view-absent', blockers: view.blockers });
                if (view.blockers.length) return Promise.resolve({ ok: false, persisted: false, reason: 'blocked', blockers: view.blockers });
                var ex = view.exportText_;
                if (LEAK.test(ex)) return Promise.resolve({ ok: false, persisted: false, reason: 'path-leak' });
                if (actId === 'save-snapshot') {
                    return Promise.resolve(S.write(plugin, 'Q37', {
                        snapshot: {
                            at: Date.now(), floor: view.summary.floor, hasThread: view.summary.hasThread,
                            pending: Number(view.summary.pending) || 0, observed: Number(view.summary.observed) || 0,
                            facts: view.summary.facts
                        }
                    })).then(function (w) {
                        return { ok: !!w.ok, persisted: !!w.persisted, floor: view.summary.floor, write: w };
                    });
                }
                if (actId === 'save-export') {
                    return Promise.resolve(S.write(plugin, 'Q37', {
                        export: { at: Date.now(), bytes: ex.length, floor: view.summary.floor }
                    })).then(function (w) {
                        return { ok: !!w.ok, persisted: !!w.persisted, bytes: ex.length, write: w };
                    });
                }
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };

    return Object.freeze({
        VERSION: VERSION,
        buildView: buildView,
        resumeSection: resumeSection,
        expressionSection: expressionSection,
        progressSection: progressSection,
        backfillSection: backfillSection,
        factSection: factSection,
        exportText: exportText,
        PAGES: PAGES
    });
});
