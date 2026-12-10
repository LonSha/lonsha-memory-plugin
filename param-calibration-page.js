/* ============================================================
 * param-calibration-page.js - L29-BA14 参数校准页
 *
 * 【治的欠债】settings-console 已经把 12 个参数摊成 {id, group, label, effect, impact}，
 *   impact 是算出来的读数。但「改一个参数会怎样」只能靠人脑猜：
 *   两组配置并排放不了、差在哪看不清、算出来的读数不可复演、
 *   调坏了没法回滚、敏感项能被顺手改掉。
 *
 * 【五条纪律】
 *   (1) 并排只读内核 view()：A/B 两侧的值、默认值、是否偏离、影响文案都来自同一份登记表。
 *   (2) 差异表只列真差异：值相等的项不进表（把 12 行全列出来等于没差）。
 *   (3) 复演=同配置重算两次，读数必须逐字一致；不一致就是不可复算，列红。
 *   (4) 只读边界由宿主显式给出（src.readOnly）；边界项在 A 或 B 里被改动即判违规并点名。
 *   (5) 回滚只回滚已存方案里的值，没有方案就说没有方案，不拿默认值冒充回滚。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaParamCalibrationPage = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    var VERSION = '1.0.0-l29ba14';
    var MAX_ROWS = 60;

    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v == null ? '' : String(v); }
    function numOf(v) {
        if (v === null || v === undefined || v === '') return null;
        var n = Number(v);
        return isFinite(n) ? n : null;
    }
    function same(a, b) { return JSON.stringify(a) === JSON.stringify(b); }
    function globalOf(name) {
        try {
            if (typeof globalThis !== 'undefined' && globalThis[name]) return globalThis[name];
            if (typeof window !== 'undefined' && window[name]) return window[name];
        } catch (e) { /* 缺席 */ }
        return null;
    }
    function sourceOf(plugin) {
        var eng = plugin && objOf(plugin.engine);
        return eng ? objOf(eng.calibration) : null;
    }
    function consoleOf(src) { return objOf(src && src.console) || globalOf('LonShaSettingsConsole'); }
    function storeOf() { return globalOf('LonShaPlayerFacesStore'); }

    /* ---------------- 1) A/B 并排 ---------------- */
    function sideBySide(C, a, b) {
        if (!C || typeof C.view !== 'function') {
            return { face: 'error', rows: [], text: '没有设置内核（view 缺席）：并排不了。', a: null, b: null };
        }
        var va = C.view(a || {});
        var vb = C.view(b || {});
        var rows = listOf(va.rows).map(function (row, i) {
            var other = listOf(vb.rows)[i] || {};
            return {
                group: textOf(row.groupLabel),
                label: textOf(row.label),
                a: textOf(row.current),
                b: textOf(other.current),
                def: textOf(row.def),
                same: same(row.current, other.current) ? '相同' : '不同'
            };
        });
        return {
            face: rows.length ? 'ok' : 'empty',
            rows: rows.slice(0, MAX_ROWS),
            text: rows.length ? '' : '内核一项参数都没登记：没有可并排的对象。',
            a: va, b: vb,
            deviated: { a: numOf(va.deviatedCount), b: numOf(vb.deviatedCount) }
        };
    }

    /* ---------------- 2) 差异表 ---------------- */
    function diffTable(C, a, b) {
        if (!C || typeof C.view !== 'function') {
            return { face: 'error', rows: [], text: '没有设置内核（view 缺席）：比不了差异。' };
        }
        var va = C.view(a || {});
        var vb = C.view(b || {});
        var rows = [];
        listOf(va.rows).forEach(function (row, i) {
            var other = listOf(vb.rows)[i] || {};
            if (same(row.current, other.current)) return;
            rows.push({
                id: textOf(row.id),
                label: textOf(row.label),
                a: textOf(row.current),
                b: textOf(other.current),
                impactA: textOf(row.impact),
                impactB: textOf(other.impact)
            });
        });
        return {
            face: rows.length ? 'ok' : 'empty',
            rows: rows,
            text: rows.length ? '' : 'A/B 两侧完全一致：没有差异可列（不是「差异没算出来」）。',
            count: rows.length
        };
    }

    /* ---------------- 3) 影响读数差异 ---------------- */
    function impactDiff(C, a, b) {
        if (!C || typeof C.budgetReading !== 'function') {
            return { face: 'error', rows: [], text: '没有设置内核（budgetReading 缺席）：算不出影响。' };
        }
        var ra = C.budgetReading(a || {});
        var rb = C.budgetReading(b || {});
        var keys = Object.keys(ra);
        var rows = keys.map(function (k) {
            if (k === 'note') return null;
            return { key: k, a: textOf(ra[k]), b: textOf(rb[k]), same: same(ra[k], rb[k]) ? '相同' : '不同' };
        }).filter(Boolean);
        var changed = rows.filter(function (r) { return r.same === '不同'; });
        return {
            face: 'ok', rows: rows,
            text: changed.length ? ('影响读数变了：' + changed.map(function (r) { return r.key; }).join('、') + '。') : '影响读数两侧一致。',
            noteA: textOf(ra.note), noteB: textOf(rb.note), changed: changed.map(function (r) { return r.key; })
        };
    }

    /* ---------------- 4) 复演 ---------------- */
    function replay(C, values) {
        if (!C || typeof C.view !== 'function' || typeof C.budgetReading !== 'function') {
            return { face: 'error', rows: [], text: '没有设置内核：复演不了。', ok: false };
        }
        var v1 = C.view(values || {});
        var v2 = C.view(values || {});
        var b1 = C.budgetReading(values || {});
        var b2 = C.budgetReading(values || {});
        var digest1 = JSON.stringify({ rows: listOf(v1.rows).map(function (r) { return [r.id, r.current, r.impact]; }), budget: b1 });
        var digest2 = JSON.stringify({ rows: listOf(v2.rows).map(function (r) { return [r.id, r.current, r.impact]; }), budget: b2 });
        var ok = digest1 === digest2;
        return {
            face: ok ? 'ok' : 'error',
            rows: [
                { metric: '复演次数', value: 2 },
                { metric: '读数指纹一致', value: ok ? '一致' : '不一致' },
                { metric: '指纹长度', value: digest1.length }
            ],
            text: ok ? '' : '同一配置两次重算读数不一致：这读数不可复演，不能拿来当校准依据。',
            ok: ok, digest: digest1
        };
    }

    /* ---------------- 5) 只读边界 ---------------- */
    function boundary(C, a, b, readOnly) {
        var locks = listOf(readOnly).map(textOf).filter(Boolean);
        if (!locks.length) {
            return { face: 'absent', rows: [], text: '宿主没声明只读项：判不了「哪些参数不许动」。', locks: [], violated: [] };
        }
        if (!C || typeof C.view !== 'function') {
            return { face: 'error', rows: [], text: '没有设置内核：核对不了只读项。', locks: locks, violated: [] };
        }
        var known = {};
        listOf(C.REGISTRY).forEach(function (it) { known[textOf(it.id)] = it; });
        var unknown = locks.filter(function (id) { return !known[id]; });
        var va = C.view(a || {});
        var vb = C.view(b || {});
        var rows = locks.map(function (id) {
            var ra = listOf(va.rows).filter(function (r) { return textOf(r.id) === id; })[0] || {};
            var rb = listOf(vb.rows).filter(function (r) { return textOf(r.id) === id; })[0] || {};
            var movedA = ra.deviated === true;
            var movedB = rb.deviated === true;
            return {
                id: id,
                label: textOf(ra.label || rb.label),
                lockValue: textOf(ra.def),
                a: textOf(ra.current) + (movedA ? '（已改）' : ''),
                b: textOf(rb.current) + (movedB ? '（已改）' : ''),
                state: (movedA || movedB) ? '越界' : '守界'
            };
        });
        var violated = rows.filter(function (r) { return r.state === '越界'; }).map(function (r) { return r.id; });
        var face = 'ok';
        var why = '';
        if (unknown.length) { face = 'error'; why = '这些只读项在登记表里不存在（边界写错了）：' + unknown.join('、') + '。'; }
        else if (violated.length) { face = 'error'; why = '这些只读项被改动了：' + violated.join('、') + '。'; }
        return {
            face: face, rows: rows, text: why, locks: locks,
            violated: violated, unknown: unknown
        };
    }

    /* ---------------- 6) 方案与回滚 ---------------- */
    function planSection(C, plan, a) {
        var p = objOf(plan);
        if (!p) {
            return { face: 'absent', rows: [], text: '还没存过方案：没有可回滚的目标（不拿默认值冒充回滚）。', plan: null };
        }
        var values = objOf(p.values) || {};
        var rows = Object.keys(values).map(function (k) {
            var it = listOf(C && C.REGISTRY).filter(function (x) { return textOf(x.id) === k; })[0] || {};
            var nowVsPlan = same((objOf(a) || {})[k], values[k]) ? '一致' : '不同';
            return { id: k, label: textOf(it.label), plan: textOf(values[k]), now: textOf((objOf(a) || {})[k]), state: nowVsPlan };
        });
        return {
            face: rows.length ? 'ok' : 'empty',
            rows: rows,
            text: rows.length ? '' : '方案里一个值都没有：回滚不到东西。',
            plan: { name: textOf(p.name), at: numOf(p.at), values: values, count: rows.length }
        };
    }

    /* ---------------- 汇总 ---------------- */
    function buildView(plugin) {
        var src = sourceOf(plugin);
        if (!src) {
            return { face: 'absent', reason: 'source-absent', sections: {}, text: '宿主没给校准源（engine.calibration）：并排不了，不冒充「调好了」。', summary: {} };
        }
        var C = consoleOf(src);
        var a = objOf(src.a);
        var b = objOf(src.b);
        if (!a && !b) {
            return { face: 'absent', reason: 'no-sides', sections: {}, text: 'A/B 两侧都没有配置：没有可校准的对象。', summary: {} };
        }
        var sides = sideBySide(C, a, b);
        var diff = diffTable(C, a, b);
        var impact = impactDiff(C, a, b);
        var rep = replay(C, a);
        var bound = boundary(C, a, b, src.readOnly);
        /* 方案优先用宿主交进来的；没交就读本页已落盘的那份（读不到才算「还没存过方案」）。 */
        var planSrc = objOf(src.plan);
        if (!planSrc) {
            var SP = storeOf();
            var recP = SP ? SP.read(plugin, 'Q14') : null;
            planSrc = objOf(recP && recP.plan);
        }
        var plan = planSection(C, planSrc, a);
        var blockers = [];
        if (sides.face === 'error') blockers.push('sides');
        if (impact.face === 'error') blockers.push('impact');
        if (!rep.ok) blockers.push('replay-mismatch');
        if (bound.face === 'error') blockers.push(bound.violated.length ? ('read-only:' + bound.violated.join(',')) : ('bad-lock:' + bound.unknown.join(',')));
        var summary = {
            params: listOf(sides.rows).length,
            diffs: numOf(diff.count) || 0,
            deviatedA: sides.deviated ? sides.deviated.a : null,
            deviatedB: sides.deviated ? sides.deviated.b : null,
            impactChanged: listOf(impact.changed).length,
            replayOk: rep.ok === true,
            locks: listOf(bound.locks).length,
            violated: listOf(bound.violated),
            planCount: plan.plan ? plan.plan.count : 0,
            planName: plan.plan ? plan.plan.name : '',
            blockers: blockers
        };
        var lines = [];
        lines.push('参数 ' + summary.params + ' 项；A 偏离 ' + textOf(summary.deviatedA) + ' 项，B 偏离 ' + textOf(summary.deviatedB) + ' 项；差异 ' + summary.diffs + ' 项。');
        lines.push('影响读数变化 ' + summary.impactChanged + ' 项；复演 ' + (summary.replayOk ? '一致' : '不一致') + '。');
        lines.push('只读边界 ' + summary.locks + ' 项' + (summary.violated.length ? ('，被改动：' + summary.violated.join('、')) : '，全部守住') + '。');
        lines.push('已存方案 ' + (summary.planName ? ('「' + summary.planName + '」' + summary.planCount + ' 个值') : '无') + '。');
        return {
            face: 'ok', reason: '',
            sections: { sides: sides, diff: diff, impact: impact, replay: rep, boundary: bound, plan: plan },
            summary: summary, text: lines.join('\n')
        };
    }

    var PAGES = {
        Q14: {
            id: 'Q14',
            title: '参数校准',
            plan: 'L29-BA14',
            engine: { global: 'LonShaParamCalibrationPage', part: 'buildView', file: 'param-calibration-page.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：校准不了（不是「参数都对」）。');
                var view = buildView(env.plugin);
                if (view.face !== 'ok') return kit.blank(view.face === 'error' ? 'error' : 'absent', this.title, view.text);
                var s = view.sections;
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '参数', value: view.summary.params },
                        { label: '差异项', value: view.summary.diffs },
                        { label: '复演', value: view.summary.replayOk ? '一致' : '不一致' },
                        { label: '越界项', value: view.summary.violated.length }
                    ],
                    sections: [
                        { kind: 'table', title: 'A/B 并排', columns: [{ key: 'group', label: '组' }, { key: 'label', label: '参数' }, { key: 'a', label: 'A' }, { key: 'b', label: 'B' }, { key: 'def', label: '默认' }, { key: 'same', label: '对比' }], rows: s.sides.rows, emptyText: s.sides.text || '没有并排读数。' },
                        { kind: 'table', title: '差异表', columns: [{ key: 'label', label: '参数' }, { key: 'a', label: 'A' }, { key: 'b', label: 'B' }, { key: 'impactA', label: 'A 影响' }, { key: 'impactB', label: 'B 影响' }], rows: s.diff.rows, emptyText: s.diff.text || '没有差异。' },
                        { kind: 'table', title: '影响读数', columns: [{ key: 'key', label: '读数' }, { key: 'a', label: 'A' }, { key: 'b', label: 'B' }, { key: 'same', label: '对比' }], rows: s.impact.rows, emptyText: s.impact.text || '没有影响读数。' },
                        { kind: 'table', title: '复演', columns: [{ key: 'metric', label: '项' }, { key: 'value', label: '值' }], rows: s.replay.rows, emptyText: s.replay.text || '没有复演读数。' },
                        { kind: 'table', title: '只读边界', columns: [{ key: 'label', label: '参数' }, { key: 'lockValue', label: '锁定值' }, { key: 'a', label: 'A' }, { key: 'b', label: 'B' }, { key: 'state', label: '判定' }], rows: s.boundary.rows, emptyText: s.boundary.text || '没声明只读项。' },
                        { kind: 'table', title: '已存方案', columns: [{ key: 'label', label: '参数' }, { key: 'plan', label: '方案值' }, { key: 'now', label: 'A 现值' }, { key: 'state', label: '对比' }], rows: s.plan.rows, emptyText: s.plan.text || '没有方案。' }
                    ],
                    notes: view.text.split('\n'),
                    actions: [
                        { id: 'save-plan', label: '把 A 侧存为方案' },
                        { id: 'rollback', label: '回滚到已存方案' }
                    ]
                });
            },
            run: function (plugin, actId) {
                var S = storeOf();
                if (!S) return Promise.resolve({ ok: false, persisted: false, reason: 'store-absent' });
                if (!plugin) return Promise.resolve({ ok: false, persisted: false, reason: 'plugin-absent' });
                var src = sourceOf(plugin);
                if (!src) return Promise.resolve({ ok: false, persisted: false, reason: 'source-absent' });
                var view = buildView(plugin);
                if (view.face !== 'ok') return Promise.resolve({ ok: false, persisted: false, reason: 'view-not-ok' });
                if (actId === 'save-plan') {
                    var a = objOf(src.a);
                    if (!a || !Object.keys(a).length) return Promise.resolve({ ok: false, persisted: false, reason: 'no-side-a' });
                    if (listOf(view.summary.violated).length) {
                        return Promise.resolve({ ok: false, persisted: false, reason: 'read-only-violated', violated: listOf(view.summary.violated).slice() });
                    }
                    var name = textOf(src.planName) || ('calibration-' + Date.now());
                    return Promise.resolve(S.write(plugin, 'Q14', {
                        plan: { at: Date.now(), name: name, values: JSON.parse(JSON.stringify(a)) }
                    })).then(function (w) {
                        return { ok: !!w.ok, persisted: !!w.persisted, name: name, count: Object.keys(a).length, write: w };
                    });
                }
                if (actId === 'rollback') {
                    var rec = S.read(plugin, 'Q14') || {};
                    var plan = objOf(rec.plan);
                    if (!plan || !Object.keys(objOf(plan.values) || {}).length) {
                        return Promise.resolve({ ok: false, persisted: false, reason: 'no-plan' });
                    }
                    var target = JSON.parse(JSON.stringify(plan.values));
                    return Promise.resolve(S.write(plugin, 'Q14', {
                        rollback: { at: Date.now(), name: textOf(plan.name), target: target, from: JSON.parse(JSON.stringify(objOf(src.a) || {})) }
                    })).then(function (w) {
                        return { ok: !!w.ok, persisted: !!w.persisted, name: textOf(plan.name), target: target, write: w };
                    });
                }
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };
    return Object.freeze({
        VERSION: VERSION, buildView: buildView,
        sideBySide: sideBySide, diffTable: diffTable, impactDiff: impactDiff,
        replay: replay, boundary: boundary, planSection: planSection, PAGES: PAGES
    });
});