/* ============================================================
 * replay-page.js - L29-EA1 历史注入回放
 *
 * 【治的欠债】回放内核（LonShaCharacterMemoryReplay）早就有：
 *   buildReplay 能按楼层切片、给每条经历标来源、区分「当时以为」
 *   与「后来知道」、按字数预算裁剪，并且声明不写任何库。但玩家
 *   看不到「这一刻的角色记忆长什么样、被裁掉了什么、哪句话是后
 *   来的理解」。本页只做组合，不新增第二份事实库。
 *
 * 【四条纪律】
 *   (1) 楼层缺席就如实说缺席：宿主没给 at / viewer，落
 *       unknown-floor / unknown-viewer，不当成「这一层没有记忆」。
 *   (2) 后来的理解不许倒写进过去：每条 later 的 floor 必须落在
 *       (经历楼层, 回放楼层] 里；落回去就列红。
 *   (3) 预算只能单调：紧预算的条数不得多于松预算；文字长度不得
 *       超过预算（内核把表头也算在内）。
 *   (4) 渲染不许有副作用：buildView 只出读数，落盘只在 run 里。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaReplayPage = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    var VERSION = '1.0.0-l29ea1';
    var DEFAULT_BUDGETS = [420, 1800];
    /* 导出面不许漏内部通路与 JS 字面量（漏一个就等于把实现细节塞进提示词）。 */
    var LEAK = /file:\/\/|\/home\/|node_modules|\[object Object\]|\bundefined\b|\bNaN\b/;
    var HEADER_MARK = '角色记忆回放';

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
        return eng ? objOf(eng.replay) : null;
    }
    function kernelOf(src) { return objOf(src && src.kernel) || globalOf('LonShaCharacterMemoryReplay'); }
    function storeOf() { return globalOf('LonShaPlayerFacesStore'); }
    /* 三个 owner 都要取到：少一个投影就降级，回放会把每条都排除。 */
    function ownersOf(src) {
        var o = objOf(src && src.owners) || {};
        return {
            povProjection: objOf(o.povProjection) || globalOf('LonShaPovProjection'),
            knowledgeRelay: objOf(o.knowledgeRelay) || globalOf('LonShaKnowledgeRelayChain'),
            temporalValidity: objOf(o.temporalValidity) || globalOf('LonShaTemporalValidity')
        };
    }
    function snapshotOf(input) {
        return JSON.stringify({
            povs: input.povs === undefined ? null : input.povs,
            traces: input.traces === undefined ? null : input.traces,
            secrets: input.secrets === undefined ? null : input.secrets,
            relayChains: input.relayChains === undefined ? null : input.relayChains
        });
    }
    /* 只调内核，不改任何外部状态。maxChars 传 null 表示用内核默认预算。 */
    function callReplay(K, ctx, maxChars) {
        var opts = {
            viewer: ctx.viewer,
            at: ctx.at,
            povProjection: ctx.owners.povProjection,
            knowledgeRelay: ctx.owners.knowledgeRelay,
            temporalValidity: ctx.owners.temporalValidity
        };
        if (maxChars !== null && maxChars !== undefined) opts.maxChars = maxChars;
        try { return objOf(K.buildReplay(ctx.input, opts)); } catch (e) { return null; }
    }
    function budgetsOf(src) {
        var raw = listOf(src && src.budgets).map(numOf).filter(function (n) { return n !== null && n >= 0; });
        if (raw.length >= 2) return [Math.min(raw[0], raw[1]), Math.max(raw[0], raw[1])];
        return DEFAULT_BUDGETS.slice();
    }

    /* ---------------- 1) 按楼回放 ---------------- */
    function floorSection(res, ctx) {
        var at = ctx.at;
        var rows = listOf(res.entries).map(function (entry) {
            var sf = objOf(entry.sourceFloors) || {};
            return {
                id: textOf(entry.factId),
                viewer: textOf(entry.viewer),
                at: entry.at === undefined ? null : entry.at,
                expFloor: numOf(sf.experience),
                curFloor: numOf(sf.current),
                experience: textOf(entry.originalExperience)
            };
        });
        var blockers = [];
        var future = rows.filter(function (r) { return r.expFloor !== null && at !== null && r.expFloor > at; });
        if (future.length) blockers.push('future-entry');
        var floorless = rows.filter(function (r) { return r.expFloor === null; });
        if (floorless.length) blockers.push('entry-floor-unknown');
        var span = rows.length
            ? Math.min.apply(null, rows.map(function (r) { return r.expFloor === null ? at : r.expFloor; }))
            : null;
        return {
            face: rows.length ? 'ok' : 'empty',
            rows: rows, count: rows.length, earliest: span,
            future: future.length, floorless: floorless.length, blockers: blockers,
            text: rows.length
                ? ('回放「' + textOf(res.viewer) + '」截至第' + textOf(res.at) + '层：' + rows.length + ' 条经历，最早一条在第' + textOf(span) + '层。')
                : ('内核给回放状态「' + textOf(res.state) + '」：这一层没有可回放的经历（不是「回放失败」）。')
        };
    }

    /* ---------------- 2) 来源标注 ---------------- */
    function sourceSection(res) {
        var rows = listOf(res.entries).map(function (entry) {
            var sf = objOf(entry.sourceFloors) || {};
            return {
                id: textOf(entry.factId),
                layer: textOf(entry.memoryLayer) || '(未标)',
                expFloor: textOf(sf.experience),
                curFloor: textOf(sf.current),
                beliefs: listOf(entry.beliefAtTime).length,
                later: listOf(entry.currentUnderstanding).length
            };
        });
        var excluded = listOf(res.excludedReasons).map(function (item) {
            return { id: textOf(item && item.id) || '(整体)', reason: textOf(item && item.reason) };
        });
        var blockers = [];
        var unlabelled = listOf(res.entries).filter(function (entry) {
            var sf = objOf(entry.sourceFloors);
            return !textOf(entry.memoryLayer) || !sf
                || numOf(sf.experience) === null || numOf(sf.current) === null;
        }).length;
        if (unlabelled) blockers.push('source-unlabelled');
        return {
            face: rows.length || excluded.length ? 'ok' : 'empty',
            rows: rows, excluded: excluded, unlabelled: unlabelled, blockers: blockers,
            text: rows.length
                ? (rows.length + ' 条经历都带来源楼层；另有 ' + excluded.length + ' 条被排除并写明原因。')
                : (excluded.length
                    ? ('没有可回放条目，排除原因 ' + excluded.length + ' 条（逐条写明，不糊成「无数据」）。')
                    : '没有任何来源读数。')
        };
    }

    /* ---------------- 3) 裁剪对比 ---------------- */
    function trimSection(K, ctx, budgets) {
        var tight = callReplay(K, ctx, budgets[0]);
        var loose = callReplay(K, ctx, budgets[1]);
        if (!tight || !loose) {
            return {
                face: 'error', rows: [], lost: [], gained: [], blockers: ['trim-kernel-no-result'],
                text: '内核在给预算时没返回结果：判不了裁掉了什么。'
            };
        }
        var tightIds = listOf(tight.entries).map(function (e) { return textOf(e.factId); });
        var looseIds = listOf(loose.entries).map(function (e) { return textOf(e.factId); });
        var lost = looseIds.filter(function (id) { return tightIds.indexOf(id) === -1; });
        var gained = tightIds.filter(function (id) { return looseIds.indexOf(id) === -1; });
        var tightChars = textOf(tight.text).length;
        var looseChars = textOf(loose.text).length;
        var tc = objOf(tight.counts) || {};
        var lc = objOf(loose.counts) || {};
        var blockers = [];
        if (gained.length) blockers.push('budget-inverted');
        if (tightChars > budgets[0]) blockers.push('budget-overrun-tight');
        if (looseChars > budgets[1]) blockers.push('budget-overrun-loose');
        if (numOf(tc.truncated) === null || numOf(lc.truncated) === null) blockers.push('trim-count-missing');
        var rows = [
            { step: '预算(紧/松)', value: budgets[0] + ' / ' + budgets[1] },
            { step: '条数(紧/松)', value: textOf(numOf(tc.included)) + ' / ' + textOf(numOf(lc.included)) },
            { step: '字数(紧/松)', value: tightChars + ' / ' + looseChars },
            { step: '裁剪条数(紧/松)', value: textOf(numOf(tc.truncated)) + ' / ' + textOf(numOf(lc.truncated)) },
            { step: '紧预算裁掉', value: lost.length ? lost.join('、') : '(无)' }
        ];
        return {
            face: 'ok', rows: rows, lost: lost, gained: gained,
            tightChars: tightChars, looseChars: looseChars,
            tightIncluded: numOf(tc.included), looseIncluded: numOf(lc.included),
            tightTruncated: numOf(tc.truncated), looseTruncated: numOf(lc.truncated),
            blockers: blockers,
            text: ('紧预算 ' + budgets[0] + ' 字留 ' + textOf(numOf(tc.included)) + ' 条、裁 ' + textOf(numOf(tc.truncated))
                + ' 条；松预算 ' + budgets[1] + ' 字留 ' + textOf(numOf(lc.included)) + ' 条。被紧预算裁掉的：'
                + (lost.length ? lost.join('、') : '无') + '。')
        };
    }

    /* ---------------- 4) 双时间对照 ---------------- */
    function labelOf(tier) {
        return tier === 'believes' ? '后来仍相信' : tier === 'suspects' ? '后来起疑' : '后来知道';
    }
    function twoTimeSection(res, ctx) {
        var at = ctx.at;
        var rows = [];
        var blockers = [];
        var beliefs = 0;
        var later = 0;
        listOf(res.entries).forEach(function (entry) {
            var sf = objOf(entry.sourceFloors) || {};
            var expFloor = numOf(sf.experience);
            listOf(entry.beliefAtTime).forEach(function (belief) {
                beliefs++;
                rows.push({
                    id: textOf(entry.factId), when: '当时以为', floor: textOf(expFloor),
                    tier: 'believes', text: textOf(belief), state: 'ok'
                });
            });
            listOf(entry.currentUnderstanding).forEach(function (item) {
                later++;
                var floor = numOf(item && item.floor);
                var state = 'ok';
                if (floor === null) { state = 'later-floor-unknown'; blockers.push('later-floor-unknown'); }
                else if (expFloor !== null && floor <= expFloor) { state = 'later-written-back'; blockers.push('later-written-back'); }
                else if (at !== null && floor > at) { state = 'later-from-future'; blockers.push('later-from-future'); }
                rows.push({
                    id: textOf(entry.factId), when: labelOf(textOf(item && item.tier)),
                    floor: textOf(floor), tier: textOf(item && item.tier), text: textOf(item && item.text), state: state
                });
            });
        });
        /* 结构化读数与导出正文必须同源：正文里认不出的标签就是漂移。 */
        var drift = 0;
        listOf(res.entries).forEach(function (entry) {
            var body = textOf(entry.text);
            listOf(entry.beliefAtTime).forEach(function (belief) {
                if (body.indexOf('当时我以为：' + textOf(belief)) === -1) drift++;
            });
            listOf(entry.currentUnderstanding).forEach(function (item) {
                var want = labelOf(textOf(item && item.tier)) + '（第' + textOf(item && item.floor) + '层）';
                if (body.indexOf(want) === -1) drift++;
            });
        });
        if (drift) blockers.push('text-label-drift');
        var regress = rows.filter(function (r) { return r.state === 'later-written-back'; }).length;
        return {
            face: rows.length ? 'ok' : 'empty',
            rows: rows, drift: drift, regress: regress, beliefs: beliefs, later: later,
            blockers: blockers,
            text: rows.length
                ? ('当场误信 ' + beliefs + ' 条；后来理解 ' + later + ' 条；倒写回过去 ' + regress + ' 条。')
                : '没有「当时以为 / 后来知道」的对照条目（不是「两者没差别」）。'
        };
    }

    /* ---------------- 5) 导出 ---------------- */
    function exportSection(K, ctx, res) {
        var again = callReplay(K, ctx, ctx.maxChars);
        var text = textOf(res.text);
        var counts = objOf(res.counts) || {};
        var problems = [];
        if ((numOf(counts.included) || 0) > 0 && !text) problems.push('text-empty');
        if (text && text.indexOf(HEADER_MARK) === -1) problems.push('header-missing');
        if (LEAK.test(text)) problems.push('internal-leak');
        if (!again || textOf(again.text) !== text) problems.push('nondeterministic');
        if (res.writesNothing !== true) problems.push('readonly-declared-false');
        var rows = [
            { step: '字数', value: text.length },
            { step: '行数', value: text ? text.split('\n').length : 0 },
            { step: '判定', value: problems.length ? problems.join('、') : '可导出' }
        ];
        return {
            face: problems.length ? 'error' : 'ok',
            rows: rows, text: text, chars: text.length, problems: problems,
            blockers: problems.slice(),
            note: problems.length
                ? ('导出面有问题：' + problems.join('、') + '（有问题的正文不许当提示词发出去）。')
                : '导出正文可读、无内部通路、同样输入两次同结果。'
        };
    }

    /* ---------------- 6) 只读边界 ---------------- */
    function readonlySection(before, after, res) {
        var counts = objOf(res.counts) || {};
        var rows = [
            { step: '内核自述 writesNothing', value: String(res.writesNothing) },
            { step: '输入快照是否变化', value: before === after ? '未变' : '已变' },
            { step: '条目数(输入/回放)', value: textOf(numOf(counts.input)) + ' / ' + textOf(numOf(counts.included)) }
        ];
        var blockers = [];
        if (res.writesNothing !== true) blockers.push('readonly-declared-false');
        if (before !== after) blockers.push('input-mutated');
        return {
            face: blockers.length ? 'error' : 'ok',
            rows: rows, blockers: blockers,
            text: blockers.length
                ? ('只读边界被破：' + blockers.join('、') + '。回放不许改宿主记忆库，也不许改自己的输入。')
                : '只读边界成立：内核自述不写，调用前后的输入快照逐字节相同。'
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
        if (!src) return absentView('source-absent', '宿主没给回放源（engine.replay）：读不到「给谁、回放哪一层」，不冒充「这一层没有记忆」。');
        var K = kernelOf(src);
        if (!K || typeof K.buildReplay !== 'function') return absentView('kernel-absent', '回放内核（LonShaCharacterMemoryReplay）没装上：判不了回放能不能成立。');
        var input = objOf(src.input);
        if (!input) return absentView('input-absent', '宿主没给回放输入（engine.replay.input 的 povs/traces）：空表与「没加载」不能同形。');
        var ctx = {
            viewer: textOf(src.viewer).trim(),
            at: numOf(src.at),
            input: input,
            owners: ownersOf(src),
            maxChars: numOf(src.maxChars)
        };
        var before = snapshotOf(input);
        var res = callReplay(K, ctx, ctx.maxChars);
        if (!res) return absentView('kernel-no-result', '内核 buildReplay 没返回结果：判不了（不是「没有可回放经历」）。');
        var state = textOf(res.state);
        if (state === 'unknown-viewer') return absentView('viewer-required', '宿主没给回放对象（viewer）：不知道给谁回放，不拿「全员视角」顶替。');
        if (state === 'unknown-floor') return absentView('floor-required', '宿主没给楼层（at）：按楼回放没有位置。缺楼层不等于这一层空。');
        if (state === 'module-absent') return absentView('projection-absent', '视角投影内核（LonShaPovProjection）没装上：回放无法证明「当时不知道」，索性不出内容。');
        if (state === 'unavailable') return absentView('unavailable', '内核给的是 unavailable：回放不成立，原因见排除表（不猜）。');
        var budgets = budgetsOf(src);
        var sections = {
            byFloor: floorSection(res, ctx),
            source: sourceSection(res),
            trim: trimSection(K, ctx, budgets),
            twoTime: twoTimeSection(res, ctx),
            exported: exportSection(K, ctx, res),
            readonly: readonlySection(before, snapshotOf(input), res)
        };
        var blockers = [];
        Object.keys(sections).forEach(function (key) {
            listOf(sections[key].blockers).forEach(function (b) { if (blockers.indexOf(b) === -1) blockers.push(b); });
        });
        var counts = objOf(res.counts) || {};
        var summary = {
            version: VERSION,
            state: state,
            viewer: textOf(res.viewer),
            at: numOf(res.at),
            input: numOf(counts.input) || 0,
            included: numOf(counts.included) || 0,
            excluded: numOf(counts.excluded) || 0,
            truncated: numOf(counts.truncated) || 0,
            writesNothing: res.writesNothing === true,
            beliefs: sections.twoTime.beliefs,
            later: sections.twoTime.later,
            regress: sections.twoTime.regress,
            trimLost: listOf(sections.trim.lost).length,
            exportChars: numOf(sections.exported.chars) || 0,
            blockers: blockers
        };
        if (state === 'empty') {
            var why = listOf(res.excludedReasons).map(function (item) {
                return (textOf(item && item.id) || '(整体)') + ':' + textOf(item && item.reason);
            });
            return {
                face: 'empty', reason: 'no-replayable-entry', sections: sections, summary: summary,
                text: ('这一层没有可回放的经历（内核状态 empty）。排除原因逐条列出，不糊成「无数据」：'
                    + (why.length ? why.join('；') : '内核未给原因') + '。')
            };
        }
        return {
            face: blockers.length ? 'error' : 'ok',
            reason: blockers.length ? 'blocked' : 'ok',
            sections: sections, summary: summary,
            text: ('回放「' + summary.viewer + '」截至第' + textOf(summary.at) + '层：输入 ' + summary.input
                + ' 条，收进 ' + summary.included + ' 条，排除 ' + summary.excluded + ' 条，裁剪 ' + summary.truncated + ' 条；'
                + '当场误信 ' + summary.beliefs + ' 条，后来理解 ' + summary.later + ' 条，倒写回过去 ' + summary.regress
                + ' 条；紧预算裁掉 ' + summary.trimLost + ' 条；导出 ' + summary.exportChars + ' 字；只读自述 '
                + String(summary.writesNothing) + '。' + (blockers.length ? ('待修：' + blockers.join('、') + '。') : '六项全绿。'))
        };
    }

    var PAGES = {
        Q19: {
            id: 'Q19',
            title: '历史注入回放',
            plan: 'L29-EA1',
            engine: { global: 'LonShaReplayPage', part: 'buildView', file: 'replay-page.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到回放源（不是「这一层没有记忆」）。');
                var view = buildView(env.plugin);
                if (view.face !== 'ok' && view.face !== 'empty') return kit.blank(view.face === 'error' ? 'error' : 'absent', this.title, view.text);
                if (view.face === 'empty') return kit.blank('empty', this.title, view.text);
                var s = view.sections;
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '收进条数', value: view.summary.included },
                        { label: '排除条数', value: view.summary.excluded },
                        { label: '裁剪条数', value: view.summary.truncated },
                        { label: '后来理解', value: view.summary.later },
                        { label: '紧预算裁掉', value: view.summary.trimLost },
                        { label: '导出字数', value: view.summary.exportChars }
                    ],
                    sections: [
                        { kind: 'table', title: '按楼回放', columns: [{ key: 'id', label: '经历' }, { key: 'expFloor', label: '发生楼层' }, { key: 'curFloor', label: '回放楼层' }, { key: 'experience', label: '当时看到' }], rows: s.byFloor.rows, emptyText: s.byFloor.text },
                        { kind: 'table', title: '来源标注', columns: [{ key: 'id', label: '经历' }, { key: 'layer', label: '记忆层' }, { key: 'expFloor', label: '来源楼层' }, { key: 'curFloor', label: '当前楼层' }, { key: 'beliefs', label: '当场误信' }, { key: 'later', label: '后来理解' }], rows: s.source.rows, emptyText: s.source.text },
                        { kind: 'table', title: '排除原因', columns: [{ key: 'id', label: '条目' }, { key: 'reason', label: '原因' }], rows: s.source.excluded, emptyText: '没有条目被排除。' },
                        { kind: 'table', title: '裁剪对比', columns: [{ key: 'step', label: '读数' }, { key: 'value', label: '值' }], rows: s.trim.rows, emptyText: s.trim.text },
                        { kind: 'table', title: '双时间对照', columns: [{ key: 'id', label: '经历' }, { key: 'when', label: '时间点' }, { key: 'floor', label: '楼层' }, { key: 'text', label: '说法' }, { key: 'state', label: '判定' }], rows: s.twoTime.rows, emptyText: s.twoTime.text },
                        { kind: 'table', title: '导出', columns: [{ key: 'step', label: '读数' }, { key: 'value', label: '值' }], rows: s.exported.rows, emptyText: s.exported.note },
                        { kind: 'table', title: '只读边界', columns: [{ key: 'step', label: '读数' }, { key: 'value', label: '值' }], rows: s.readonly.rows, emptyText: s.readonly.text }
                    ],
                    notes: view.text.split('\n'),
                    actions: [
                        { id: 'save-replay', label: '落盘回放读数' },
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
                if (actId === 'save-replay') {
                    return Promise.resolve(S.write(plugin, 'Q19', {
                        report: {
                            at: Date.now(),
                            viewer: view.summary.viewer,
                            floor: view.summary.at,
                            state: view.summary.state,
                            input: view.summary.input,
                            included: view.summary.included,
                            excluded: view.summary.excluded,
                            truncated: view.summary.truncated,
                            beliefs: view.summary.beliefs,
                            later: view.summary.later,
                            regress: view.summary.regress,
                            trimLost: view.summary.trimLost,
                            writesNothing: view.summary.writesNothing,
                            blockers: listOf(view.summary.blockers).slice()
                        }
                    })).then(function (w) {
                        return {
                            ok: !!w.ok, persisted: !!w.persisted,
                            included: view.summary.included, state: view.summary.state, write: w
                        };
                    });
                }
                if (actId === 'save-export') {
                    var exp = view.sections.exported;
                    if (listOf(exp.problems).length) {
                        return Promise.resolve({
                            ok: false, persisted: false, reason: 'export-problems',
                            problems: listOf(exp.problems).slice()
                        });
                    }
                    return Promise.resolve(S.write(plugin, 'Q19', {
                        exported: {
                            at: Date.now(),
                            chars: view.summary.exportChars,
                            lines: textOf(exp.text).split('\n').length,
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
        DEFAULT_BUDGETS: DEFAULT_BUDGETS,
        buildView: buildView,
        floorSection: floorSection,
        sourceSection: sourceSection,
        trimSection: trimSection,
        twoTimeSection: twoTimeSection,
        exportSection: exportSection,
        readonlySection: readonlySection,
        PAGES: PAGES
    });
});
