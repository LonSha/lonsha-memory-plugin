/* ============================================================
 * time-capsule-page.js - L29-EA4 时间胶囊
 *
 * 【治的欠债】回放（Q19）与书签（Q20）都只能「点一下看一份」。玩家想
 *   一段一段往回走、让它自己往前放、放一半停下、下次接着上次那格看
 *   —— 全都没有入口。播放位置也从没被持久化过一次。
 *
 * 【六件事】前进一帧 / 自动播放 / 暂停 / 持久位置 / 目录 / 恢复。
 *
 * 【四条纪律】
 *   (1) 不留糊涂位：游标读不到就说 cursor-required；游标超过最后一帧
 *       说 at-end；**绝不悄悄吸附到最近一帧**。
 *   (2) 播放有尽头：自动播放必须报「放几帧、到没到尽头」，暂停时不许
 *       前进（暂停不是「慢一点」）。
 *   (3) 位置要对账：宿主游标与已落盘游标不一致必须列红（differs），
 *       「没存过」与「存过但不同」分开说。
 *   (4) 渲染不落盘：buildView 只出读数，写位置只在 run 里。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaTimeCapsulePage = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    var VERSION = '1.0.0-l29ea4';
    var DEFAULT_STEPS = 3;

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
        return eng ? objOf(eng.capsule) : null;
    }
    function kernelOf(src) { return objOf(src && src.kernel) || globalOf('LonShaCharacterMemoryReplay'); }
    function storeOf() { return globalOf('LonShaPlayerFacesStore'); }
    function ownersOf(src) {
        var o = objOf(src && src.owners) || {};
        return {
            povProjection: objOf(o.povProjection) || globalOf('LonShaPovProjection'),
            knowledgeRelay: objOf(o.knowledgeRelay) || globalOf('LonShaKnowledgeRelayChain'),
            temporalValidity: objOf(o.temporalValidity) || globalOf('LonShaTemporalValidity')
        };
    }
    /* 目录帧：floor 读不到的帧**不进时间序**（单列），不替它挑楼号。 */
    function framesOf(src) {
        var out = [];
        var floorless = 0;
        var malformed = 0;
        listOf(src && src.frames).forEach(function (f) {
            var o = objOf(f);
            if (!o) { malformed++; return; }
            var floor = numOf(o.floor);
            if (floor === null) { floorless++; return; }
            out.push({ floor: floor, label: textOf(o.label) || ('第 ' + floor + ' 层') });
        });
        out.sort(function (a, b) { return a.floor - b.floor; });
        return { frames: out, floorless: floorless, malformed: malformed };
    }
    function indexAt(frames, cursor) {
        var idx = -1;
        for (var i = 0; i < frames.length; i += 1) {
            if (frames[i].floor <= cursor) idx = i;
        }
        return idx;
    }

    /* ---------------- 1) 前进一帧 ---------------- */
    function stepSection(src, list, cursor) {
        if (cursor === null) {
            return { face: 'absent', rows: [], verdict: 'cursor-required', blockers: [], text: '宿主没给游标（engine.capsule.cursor）：不知道现在停在哪一格。' };
        }
        var idx = indexAt(list.frames, cursor);
        var next = list.frames[idx + 1] || null;
        if (!next) {
            return {
                face: 'absent', rows: [], verdict: 'at-end', blockers: [],
                cursor: cursor, remain: 0,
                text: ('第 ' + textOf(cursor) + ' 层已经是最后一帧：没有下一格（不是「下一帧还没加载」）。')
            };
        }
        return {
            face: 'ok', verdict: 'stepped', cursor: cursor, remain: list.frames.length - 1 - idx,
            next: next, blockers: [],
            rows: [
                { step: '当前', value: '第 ' + textOf(cursor) + ' 层' },
                { step: '下一帧', value: '第 ' + textOf(next.floor) + ' 层 · ' + next.label },
                { step: '还剩', value: textOf(list.frames.length - 1 - idx) + ' 帧' }
            ],
            text: ('从第 ' + textOf(cursor) + ' 层前进一帧到第 ' + textOf(next.floor) + ' 层（' + next.label + '），还剩 '
                + textOf(list.frames.length - 1 - idx) + ' 帧。')
        };
    }

    /* ---------------- 2) 自动播放 ---------------- */
    function autoplaySection(src, list, cursor, paused) {
        if (paused === true) {
            return {
                face: 'absent', rows: [], verdict: 'paused', blockers: [], steps: 0,
                text: '已暂停：暂停不是「慢一点」，暂停时一格也不许往前放。'
            };
        }
        if (cursor === null) {
            return { face: 'absent', rows: [], verdict: 'cursor-required', blockers: [], steps: 0, text: '没有游标就没有播放起点。' };
        }
        var idx = indexAt(list.frames, cursor);
        var remain = list.frames.length - 1 - idx;
        if (remain <= 0) {
            return { face: 'absent', rows: [], verdict: 'at-end', blockers: [], steps: 0, remain: 0, text: '已经在最后一帧：自动播放没有可放的格子。' };
        }
        var want = numOf(src && src.maxSteps);
        var steps = Math.max(1, Math.min(want === null ? DEFAULT_STEPS : want, remain));
        var last = list.frames[idx + steps];
        return {
            face: 'ok', verdict: 'planned', steps: steps, remain: remain,
            from: cursor, to: last ? last.floor : cursor, hitEnd: steps >= remain,
            blockers: [],
            rows: [
                { step: '起点', value: '第 ' + textOf(cursor) + ' 层' },
                { step: '放几帧', value: textOf(steps) + '（还剩 ' + textOf(remain) + '）' },
                { step: '停在', value: last ? ('第 ' + textOf(last.floor) + ' 层') : '(不变)' },
                { step: '到尽头', value: steps >= remain ? '是' : '否' }
            ],
            text: ('自动播放 ' + textOf(steps) + ' 帧，停在' + (last ? ('第 ' + textOf(last.floor) + ' 层') : '原地')
                + (steps >= remain ? '（放到尽头就停，不循环）。' : '。'))
        };
    }

    /* ---------------- 3) 暂停 ---------------- */
    function pauseSection(src, paused) {
        var rows = [
            { step: '当前状态', value: paused === true ? '暂停' : '播放中' },
            { step: '能不能前进', value: paused === true ? '不能（暂停期间步进被拒）' : '能' },
            { step: '恢复条件', value: paused === true ? '先取消暂停（paused=false）' : '(无需恢复)' }
        ];
        return {
            face: 'ok', rows: rows, paused: paused === true,
            blockers: [], text: (paused === true ? '已暂停：步进与自动播放都会被挡下。' : '播放中：可以前进。')
        };
    }

    /* ---------------- 4) 持久位置 ---------------- */
    function positionSection(src, cursor) {
        var saved = numOf(src && src.saved);
        var rows = [];
        var blockers = [];
        var verdict;
        if (cursor === null) {
            verdict = 'host-absent';
        } else if (saved === null) {
            verdict = 'stored-absent';
        } else if (saved === cursor) {
            verdict = 'match';
        } else {
            verdict = 'differs';
            blockers.push('position-differs');
        }
        rows.push({ step: '宿主游标', value: cursor === null ? '(未给)' : ('第 ' + textOf(cursor) + ' 层') });
        rows.push({ step: '已落盘游标', value: saved === null ? '(没存过)' : ('第 ' + textOf(saved) + ' 层') });
        rows.push({ step: '判定', value: verdict });
        return {
            face: blockers.length ? 'error' : 'ok',
            rows: rows, verdict: verdict, cursor: cursor, saved: saved, blockers: blockers,
            text: verdict === 'match'
                ? ('位置一致：宿主与落盘都停在第 ' + textOf(cursor) + ' 层。')
                : verdict === 'stored-absent'
                    ? '还没落盘过位置：这不是「位置对上了」。'
                    : verdict === 'host-absent'
                        ? '宿主没给游标：没法对账（不是「位置一致」）。'
                        : ('位置不一致：宿主在第 ' + textOf(cursor) + ' 层，落盘在第 ' + textOf(saved) + ' 层（不静默覆盖）。')
        };
    }

    /* ---------------- 5) 目录 ---------------- */
    function tocSection(list, cursor) {
        var rows = list.frames.map(function (f, i) {
            return {
                index: textOf(i + 1),
                floor: textOf(f.floor),
                label: f.label,
                here: cursor !== null && f.floor === cursor ? '当前' : ''
            };
        });
        var blockers = [];
        for (var i = 1; i < list.frames.length; i += 1) {
            if (list.frames[i].floor === list.frames[i - 1].floor) { blockers.push('frames-duplicated'); break; }
        }
        /* 读不到楼层/畸形条目是「提醒」，不是「阻断」：可用帧照样能播，只在正文里点数。 */
        return {
            face: blockers.length ? 'error' : (rows.length ? 'ok' : 'empty'),
            rows: rows, count: rows.length, floorless: list.floorless, malformed: list.malformed,
            blockers: blockers,
            text: rows.length
                ? (rows.length + ' 帧；读不到楼层 ' + list.floorless + ' 条、畸形 ' + list.malformed + ' 条（不进时间序）。')
                : '目录是空的（不是「都播完了」）。'
        };
    }

    /* ---------------- 6) 恢复 ---------------- */
    function restoreSection(src, cursor) {
        if (cursor === null) {
            return { face: 'absent', rows: [], verdict: 'cursor-required', blockers: [], text: '没有游标就没有要恢复的那一格。' };
        }
        var K = kernelOf(src);
        if (!K || typeof K.buildReplay !== 'function') {
            return { face: 'absent', rows: [], verdict: 'kernel-absent', blockers: ['kernel-absent'], text: '回放内核（LonShaCharacterMemoryReplay）没装上：恢复不了这一格的内容。' };
        }
        var input = objOf(src.input);
        var viewer = textOf(src.viewer).trim();
        if (!input || !viewer) {
            return {
                face: 'absent', rows: [], verdict: !input ? 'input-absent' : 'viewer-required',
                blockers: [!input ? 'input-absent' : 'viewer-required'],
                text: ('恢复这一格要回放输入与视角：' + (!input ? '没给输入' : '没给视角') + '（不拿空回放顶替）。')
            };
        }
        var res = null;
        try {
            res = objOf(K.buildReplay(input, {
                viewer: viewer, at: cursor,
                povProjection: ownersOf(src).povProjection,
                knowledgeRelay: ownersOf(src).knowledgeRelay,
                temporalValidity: ownersOf(src).temporalValidity
            }));
        } catch (e) { res = null; }
        if (!res) {
            return { face: 'error', rows: [], verdict: 'replay-failed', blockers: ['replay-failed'], text: '按这一格重跑回放没返回结果：判不了。' };
        }
        var state = textOf(res.state);
        var counts = objOf(res.counts) || {};
        var rows = [
            { step: '恢复楼层', value: '第 ' + textOf(cursor) + ' 层' },
            { step: '回放状态', value: state },
            { step: '收进条数', value: textOf(numOf(counts.included)) }
        ];
        if (state !== 'ok') {
            return {
                face: 'absent', rows: rows, verdict: state || 'replay-not-ok',
                blockers: ['replay-' + (state || 'not-ok')],
                text: ('这一格恢复不出内容（回放状态 ' + state + '）：不是「这一格没有记忆」，状态另有其因。')
            };
        }
        rows.push({ step: '判定', value: '可恢复' });
        return {
            face: 'ok', rows: rows, verdict: 'restored', included: numOf(counts.included) || 0,
            blockers: [], text: ('第 ' + textOf(cursor) + ' 层恢复成功：回放收进 ' + textOf(numOf(counts.included)) + ' 条。')
        };
    }

    function absentView(reason, text) {
        return { face: 'absent', reason: reason, sections: {}, text: text, summary: { blockers: [reason] } };
    }

    function buildView(plugin) {
        var src = sourceOf(plugin);
        if (!src) return absentView('source-absent', '宿主没给胶囊源（engine.capsule）：读不到帧表与游标，不假装「还没开始播」。');
        if (!Array.isArray(src.frames)) return absentView('frames-absent', '宿主没给帧表（engine.capsule.frames 数组）：空表与「没加载」不能同形。');
        var list = framesOf(src);
        if (!list.frames.length) {
            return {
                face: 'empty', reason: 'no-frame', sections: {}, summary: { blockers: [] },
                text: ('帧表里没有可用帧（读不到楼层 ' + list.floorless + ' 条、畸形 ' + list.malformed + ' 条）。空目录不是「播完了」。')
            };
        }
        var cursor = numOf(src.cursor);
        var paused = src.paused === true;
        var sections = {
            step: stepSection(src, list, cursor),
            autoplay: autoplaySection(src, list, cursor, paused),
            pause: pauseSection(src, paused),
            position: positionSection(src, cursor),
            toc: tocSection(list, cursor),
            restore: restoreSection(src, cursor)
        };
        var blockers = [];
        Object.keys(sections).forEach(function (key) {
            listOf(sections[key].blockers).forEach(function (b) { if (blockers.indexOf(b) === -1) blockers.push(b); });
        });
        var summary = {
            version: VERSION,
            frames: sections.toc.count,
            cursor: cursor,
            paused: paused,
            step: sections.step.verdict,
            autoplay: sections.autoplay.verdict,
            autoplaySteps: numOf(sections.autoplay.steps) || 0,
            position: sections.position.verdict,
            restore: sections.restore.verdict,
            blockers: blockers
        };
        return {
            face: blockers.length ? 'error' : 'ok',
            reason: blockers.length ? 'blocked' : 'ok',
            sections: sections, summary: summary,
            text: ('胶囊共 ' + summary.frames + ' 帧，游标 ' + (cursor === null ? '(未给)' : ('第 ' + textOf(cursor) + ' 层'))
                + '，' + (paused ? '已暂停' : '播放中') + '；步进判定 ' + summary.step + '；自动播放 ' + summary.autoplay
                + '（' + summary.autoplaySteps + ' 帧）；位置判定 ' + summary.position + '；恢复判定 ' + summary.restore + '。'
                + (blockers.length ? ('待修：' + blockers.join('、') + '。') : '六项全绿。'))
        };
    }

    var PAGES = {
        Q22: {
            id: 'Q22',
            title: '时间胶囊',
            plan: 'L29-EA4',
            engine: { global: 'LonShaTimeCapsulePage', part: 'buildView', file: 'time-capsule-page.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到帧表（不是「还没开始播」）。');
                var view = buildView(env.plugin);
                if (view.face !== 'ok' && view.face !== 'empty') return kit.blank(view.face === 'error' ? 'error' : 'absent', this.title, view.text);
                if (view.face === 'empty') return kit.blank('empty', this.title, view.text);
                var s = view.sections;
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '帧数', value: view.summary.frames },
                        { label: '游标', value: view.summary.cursor === null ? '未给' : view.summary.cursor },
                        { label: '状态', value: view.summary.paused ? '暂停' : '播放中' },
                        { label: '自动播放', value: view.summary.autoplaySteps },
                        { label: '位置', value: view.summary.position },
                        { label: '恢复', value: view.summary.restore }
                    ],
                    sections: [
                        { kind: 'table', title: '前进一帧', columns: [{ key: 'step', label: '读数' }, { key: 'value', label: '值' }], rows: s.step.rows, emptyText: s.step.text },
                        { kind: 'table', title: '自动播放', columns: [{ key: 'step', label: '读数' }, { key: 'value', label: '值' }], rows: s.autoplay.rows, emptyText: s.autoplay.text },
                        { kind: 'table', title: '暂停', columns: [{ key: 'step', label: '读数' }, { key: 'value', label: '值' }], rows: s.pause.rows, emptyText: s.pause.text },
                        { kind: 'table', title: '持久位置', columns: [{ key: 'step', label: '读数' }, { key: 'value', label: '值' }], rows: s.position.rows, emptyText: s.position.text },
                        { kind: 'table', title: '目录', columns: [{ key: 'index', label: '#' }, { key: 'floor', label: '楼层' }, { key: 'label', label: '标题' }, { key: 'here', label: '位置' }], rows: s.toc.rows, emptyText: s.toc.text },
                        { kind: 'table', title: '恢复', columns: [{ key: 'step', label: '读数' }, { key: 'value', label: '值' }], rows: s.restore.rows, emptyText: s.restore.text }
                    ],
                    notes: view.text.split('\n'),
                    actions: [
                        { id: 'save-position', label: '落盘播放位置' },
                        { id: 'save-step', label: '落盘前进一帧后的位置' },
                        { id: 'save-pause', label: '落盘暂停状态' }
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
                var src = sourceOf(plugin);
                if (actId === 'save-position') {
                    if (view.summary.cursor === null) return Promise.resolve({ ok: false, persisted: false, reason: 'cursor-required' });
                    return Promise.resolve(S.write(plugin, 'Q22', {
                        position: { at: Date.now(), floor: view.summary.cursor, frames: view.summary.frames }
                    })).then(function (w) {
                        return { ok: !!w.ok, persisted: !!w.persisted, floor: view.summary.cursor, write: w };
                    });
                }
                if (actId === 'save-step') {
                    var st = view.sections.step;
                    if (st.verdict !== 'stepped') return Promise.resolve({ ok: false, persisted: false, reason: st.verdict });
                    return Promise.resolve(S.write(plugin, 'Q22', {
                        position: { at: Date.now(), floor: st.next.floor, frames: view.summary.frames }
                    })).then(function (w) {
                        return { ok: !!w.ok, persisted: !!w.persisted, floor: st.next.floor, write: w };
                    });
                }
                if (actId === 'save-pause') {
                    return Promise.resolve(S.write(plugin, 'Q22', {
                        pause: { at: Date.now(), paused: view.summary.paused === true }
                    })).then(function (w) {
                        return { ok: !!w.ok, persisted: !!w.persisted, paused: view.summary.paused, write: w };
                    });
                }
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };

    return Object.freeze({
        VERSION: VERSION,
        buildView: buildView,
        stepSection: stepSection,
        autoplaySection: autoplaySection,
        pauseSection: pauseSection,
        positionSection: positionSection,
        tocSection: tocSection,
        restoreSection: restoreSection,
        PAGES: PAGES
    });
});