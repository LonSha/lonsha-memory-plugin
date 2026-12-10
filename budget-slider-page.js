/* ============================================================
 * budget-slider-page.js - L29-EA10 预算滑杆
 *
 * 【治的欠债】预算编排（M8-O5）与分层分配回执（L10-O5）都已在内核里算得清，
 *   玩家侧却没有一根能拖的滑杆：想知道「把预算从 1200 调到 800 会掉哪几条」，
 *   只能靠改源码重跑。这一页把「拖 / 看 / 存 / 恢复 / 分层 / 超限」做成一条链。
 *
 * 【六件事】滑杆 / 预览 / 保存与恢复 / 分层 / 超限告警 / 导出。
 *
 * 【四条纪律】
 *   (1) 预览必须走内核：本页一个字符都不自己数（不重算 admitted/sacrificed）。
 *   (2) 越界要红：当前值超出滑杆上下限，页面显示的数就不是生效值 —— 这是缺陷，不是提醒。
 *   (3) 没东西可装要判空：「候选为零」与「全部装得下」不同形，绝不共用一个绿。
 *   (4) 渲染不落盘：写预算只在 run 里。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaBudgetSliderPage = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    var VERSION = '1.0.0-l29ea10';
    var MAX_TICKS = 12;
    var MAX_ROWS = 40;
    var LEAK = /(\/home\/|node_modules|undefined|\[object Object\])/;
    var POOLS = ['POOL_CRITICAL', 'POOL_CONTEXTUAL', 'POOL_ATMOSPHERE', 'POOL_WORLD_LORE'];
    var POOL_LABEL = {
        POOL_CRITICAL: '核心锚点',
        POOL_CONTEXTUAL: '语境关联',
        POOL_ATMOSPHERE: '氛围残差',
        POOL_WORLD_LORE: '世界观背景'
    };
    /* 层级到池的映射：必需层是核心锚点；可选与冲突待决都靠语境撑；未知留白最外层。
     * 材料自带 pool 时一律以材料为准（本页不覆盖内核的归池语义）。 */
    var TIER_POOL = {
        mandatory: 'POOL_CRITICAL',
        optional: 'POOL_CONTEXTUAL',
        conflict: 'POOL_CONTEXTUAL',
        unknown: 'POOL_WORLD_LORE'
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
    function globalOf(name) {
        try {
            if (typeof globalThis !== 'undefined' && globalThis[name]) return globalThis[name];
            if (typeof window !== 'undefined' && window[name]) return window[name];
        } catch (e) { /* 宿主没有就按缺席处理 */ }
        return null;
    }
    function sourceOf(plugin) {
        var eng = objOf(plugin && plugin.engine);
        return eng ? objOf(eng.budget) : null;
    }
    function orchOf() { return globalOf('LonShaMemoryBudgetOrchestrator'); }
    function receiptKernelOf() { return globalOf('LonShaBudgetAllocationReceipt'); }
    function storeOf() { return globalOf('LonShaPlayerFacesStore'); }
    function savedOf(plugin, S) {
        if (!S || typeof S.read !== 'function') return { saved: null, readable: false };
        try { return { saved: objOf(S.read(plugin, 'Q28')), readable: true }; } catch (e) { return { saved: null, readable: false }; }
    }
    function atText(at) {
        var n = numOf(at);
        if (n === null) return '';
        try { return new Date(n).toISOString(); } catch (e) { return ''; }
    }
    /* ---------------- 1) 滑杆 ---------------- */
    function sliderSection(src) {
        var min = numOf(src.minBudget), max = numOf(src.maxBudget), step = numOf(src.step), cur = numOf(src.budget);
        if (min === null || max === null) {
            return { face: 'error', rows: [], verdict: 'no-range', blockers: ['range-unmeasurable'],
                text: '滑杆范围没给（上下限缺一样）：不猜一个数值糊弄。' };
        }
        if (max <= min) {
            return { face: 'error', rows: [], verdict: 'no-range', blockers: ['range-unmeasurable'],
                text: '上限 ' + textOf(max) + ' 不大于下限 ' + textOf(min) + '：滑杆没有可拖区间。' };
        }
        var blockers = [];
        if (cur === null) blockers.push('budget-unset');
        else if (cur < min || cur > max) blockers.push('budget-out-of-range');
        var st = (step === null || step <= 0) ? Math.max(1, Math.round((max - min) / 10)) : step;
        var n = Math.floor((max - min) / st);
        var ticks = [];
        var skip = (n > (MAX_TICKS - 1)) ? Math.ceil((n + 1) / MAX_TICKS) : 1;
        for (var i = 0; i <= n; i += skip) ticks.push(min + i * st);
        if (ticks[ticks.length - 1] !== max) ticks.push(max);
        var rows = ticks.map(function (v) {
            return {
                tick: textOf(v),
                here: (cur === v ? '当前' : ''),
                note: (v === max ? '上限' : (v === min ? '下限' : ''))
            };
        });
        var text = ('滑杆 ' + textOf(min) + ' 至 ' + textOf(max) + '，步长 ' + textOf(st)
            + '，共 ' + textOf(ticks.length) + ' 个刻度；当前 ' + (cur === null ? '没给' : textOf(cur)) + '。');
        if (blockers.indexOf('budget-out-of-range') !== -1) {
            text += '当前值越界（' + textOf(cur) + ' 不在 ' + textOf(min) + ' 至 ' + textOf(max) + ' 之间）：滑杆上的数字不是生效值，这是配置缺陷。';
        }
        if (blockers.indexOf('budget-unset') !== -1) {
            text += '当前预算没给：拖动位置未知，不按最小值冒充。';
        }
        return {
            face: blockers.length ? 'error' : 'ok',
            rows: rows, verdict: blockers.length ? 'range-defect' : 'ready', blockers: blockers,
            min: min, max: max, step: st, budget: cur, ticks: ticks.length,
            text: text
        };
    }
    /* ---------------- 2) 预览 ---------------- */
    function previewSection(src, budget) {
        var O = orchOf();
        if (!O || typeof O.orchestrateMemoryBudget !== 'function') {
            return { face: 'absent', rows: [], verdict: 'kernel-absent', blockers: [],
                text: '预算编排内核（LonShaMemoryBudgetOrchestrator）没装上：预览就是猜，不做。' };
        }
        var list = listOf(src.materials);
        if (!list.length) {
            return { face: 'empty', rows: [], verdict: 'no-material', blockers: [],
                limit: null, admitted: 0, sacrificed: 0, used: null,
                text: '候选材料一条都没有：这不是「全部装得下」，是没东西可装。' };
        }
        var r = null;
        try {
            r = objOf(O.orchestrateMemoryBudget(list, (budget === null ? undefined : budget), src.state || null,
                { perspectiveCharacter: textOf(src.perspectiveCharacter) }));
        } catch (e) { r = null; }
        if (!r) {
            return { face: 'absent', rows: [], verdict: 'orchestrate-failed', blockers: [],
                text: '预算编排抛错：收下/牺牲都不可测，不按「都装得下」给绿。' };
        }
        var limit = numOf(r.maxBudgetChars);
        var used = numOf(r.totalChars);
        var sacrificedRows = listOf(r.sacrificed).map(function (s) {
            var it = objOf(s) || {};
            return {
                id: textOf((objOf(it.item) || {}).id),
                reason: textOf(it.reason),
                required: numOf(it.requiredChars),
                remaining: numOf(it.remainingChars)
            };
        });
        var rows = [
            { item: '生效预算', value: limit === null ? '不可测' : textOf(limit),
                note: budget === null ? '当前没给，内核按默认值编排' : ('滑杆值 ' + textOf(budget)) },
            { item: '收下', value: textOf(numOf(r.admittedCount) || 0) + ' 条', note: '锁定项与必需层不会被挤掉' },
            { item: '牺牲', value: textOf(numOf(r.sacrificedCount) || 0) + ' 条', note: (numOf(r.sacrificedCount) || 0) ? '按分数从低到高被挤出' : '(没有挤出)' },
            { item: '用量', value: (used === null ? '不可测' : textOf(used)) + ' 字符', note: limit === null ? '' : ('占预算 ' + textOf(limit) ) }
        ];
        return {
            face: 'ok', rows: rows, verdict: 'previewed', blockers: [],
            limit: limit, used: used,
            admitted: numOf(r.admittedCount) || 0,
            sacrificed: numOf(r.sacrificedCount) || 0,
            sacrificedRows: sacrificedRows,
            text: ('按 ' + (limit === null ? '默认预算' : textOf(limit) + ' 字符') + ' 预览：收下 '
                + textOf(numOf(r.admittedCount) || 0) + ' 条、牺牲 ' + textOf(numOf(r.sacrificedCount) || 0)
                + ' 条，用量 ' + (used === null ? '不可测' : textOf(used)) + ' 字符。')
        };
    }
    /* ---------------- 3) 保存与恢复 ---------------- */
    function saveSection(src, saved, budget) {
        var last = saved ? objOf(saved.budget) : null;
        var lastVal = last ? numOf(last.value) : null;
        var def = numOf(src.defaultBudget);
        var verdict;
        if (lastVal === null) verdict = 'never-saved';
        else if (budget !== null && lastVal === budget) verdict = 'in-sync';
        else verdict = 'unsaved-change';
        var rows = [
            { item: '已存预算', value: lastVal === null ? '(从未保存)' : textOf(lastVal),
                note: lastVal === null ? '当前值只在本页存在' : ('存于 ' + (atText(last.at) || '(无时间)')) },
            { item: '当前拖动值', value: budget === null ? '不可测' : textOf(budget),
                note: verdict === 'unsaved-change' ? '与已存值不同：还没落盘' : '' },
            { item: '默认值', value: def === null ? '(未给)' : textOf(def),
                note: def === null ? '「恢复默认」不可用' : '「恢复默认」用它' },
            { item: '对比', value: verdict,
                note: verdict === 'in-sync' ? '(存的就是当前)' : (verdict === 'never-saved' ? '(没有可对比的存档)' : '(拖动未被保存)') }
        ];
        var text = verdict === 'in-sync'
            ? ('已存 ' + textOf(lastVal) + ' 与当前一致。')
            : (verdict === 'never-saved'
                ? '从未保存过预算：当前值关掉页面就没了。'
                : ('拖动到 ' + textOf(budget) + ' 还没保存：关掉页面会回到 ' + textOf(lastVal) + '。'));
        return { face: 'ok', rows: rows, verdict: verdict, blockers: [], saved: lastVal, def: def, text: text };
    }
    /* ---------------- 4) 分层 ---------------- */
    function itemsOf(src) {
        return listOf(src.materials).map(function (m) {
            var it = objOf(m) || {};
            var tier = textOf(it.tier);
            var pool = POOLS.indexOf(textOf(it.pool)) !== -1 ? textOf(it.pool) : (TIER_POOL[tier] || 'POOL_CONTEXTUAL');
            return {
                id: textOf(it.id),
                content: textOf(it.content),
                pool: pool,
                priority: numOf(it.priority) !== null ? numOf(it.priority) : (numOf(it.score) || 0)
            };
        });
    }
    function tiersSection(src, budget) {
        var R = receiptKernelOf();
        if (!R || typeof R.allocateBudgetWithReceipt !== 'function') {
            return { face: 'absent', rows: [], verdict: 'kernel-absent', blockers: [], poolsOver: 0, pools: [],
                text: '分层回执内核（LonShaBudgetAllocationReceipt）没装上：四池配额不可核算。' };
        }
        var rc = null;
        try {
            rc = objOf(R.allocateBudgetWithReceipt(itemsOf(src), {
                maxTotalTokens: (budget === null ? undefined : budget),
                poolCaps: objOf(src.poolCaps) || {}
            }));
        } catch (e) { rc = null; }
        if (!rc) {
            return { face: 'absent', rows: [], verdict: 'allocate-failed', blockers: [], poolsOver: 0, pools: [],
                text: '分层分配抛错：四池读数不可测。' };
        }
        var ps = objOf(rc.poolSummary) || {};
        var pools = [];
        var rows = [];
        var over = 0;
        POOLS.forEach(function (p) {
            var cell = objOf(ps[p]) || {};
            var cap = numOf(cell.cap);
            var used = numOf(cell.used);
            var isOver = (cap !== null && used !== null && used > cap);
            if (isOver) over += 1;
            pools.push({ pool: p, label: POOL_LABEL[p], cap: cap, used: used, over: isOver });
            rows.push({
                pool: POOL_LABEL[p],
                cap: cap === null ? '不可测' : textOf(cap),
                used: used === null ? '不可测' : textOf(used),
                rate: (cap === null || cap <= 0 || used === null) ? '不可算' : (Math.round((used / cap) * 100) + '%'),
                state: isOver ? '溢出（核心池受保护可超）' : '在配额内'
            });
        });
        return {
            face: 'ok', rows: rows, verdict: 'allocated', blockers: [], pools: pools, poolsOver: over,
            totalUsed: numOf(rc.totalTokensConsumed), maxTotal: numOf(rc.maxTotalTokens),
            rate: numOf(rc.utilizationRate),
            text: ('四池分层：' + textOf(numOf(rc.admittedCount) || 0) + ' 条收下、'
                + textOf(numOf(rc.droppedCount) || 0) + ' 条裁掉，token 用量 '
                + textOf(numOf(rc.totalTokensConsumed) || 0) + ' / ' + textOf(numOf(rc.maxTotalTokens) || 0)
                + (over ? ('；' + textOf(over) + ' 个池超出配额（核心锚点受保护，可越过池配额）。') : '；没有池超配额。'))
        };
    }
    /* ---------------- 5) 超限告警 ---------------- */
    function alertSection(src, budget, preview) {
        var max = numOf(src.maxBudget);
        var blockers = [];
        if (budget !== null && max !== null && budget > max) blockers.push('budget-over-max');
        var limit = preview ? numOf(preview.limit) : null;
        var used = preview ? numOf(preview.used) : null;
        var mandatoryOver = (used !== null && limit !== null && used > limit);
        if (mandatoryOver) blockers.push('mandatory-over-budget');
        var sacrificed = preview ? (numOf(preview.sacrificed) || 0) : 0;
        var rows = [
            { item: '滑杆上限', value: max === null ? '(未给)' : textOf(max),
                note: (budget !== null && max !== null && budget > max) ? ('当前 ' + textOf(budget) + ' 超出 ' + textOf(budget - max)) : '(未超)' },
            { item: '必需层用量', value: (used === null || limit === null) ? '不可测' : (textOf(used) + ' / ' + textOf(limit)),
                note: mandatoryOver ? '必需层自身超预算：锁定项也保不住，这是缺陷' : (limit === null ? '预算不可测' : '(必需层装得下)') },
            { item: '牺牲项', value: textOf(sacrificed) + ' 条',
                note: sacrificed ? '按分数挤出，逐条列在导出里' : '(没有牺牲)' },
            { item: '告警级别', value: blockers.length ? '红（待修）' : (sacrificed ? '黄（有取舍）' : '绿'),
                note: blockers.length ? blockers.join('、') : '' }
        ];
        return {
            face: blockers.length ? 'error' : 'ok', rows: rows,
            verdict: blockers.length ? 'over-limit' : (sacrificed ? 'sacrificed' : 'within-limit'),
            blockers: blockers, sacrificed: sacrificed,
            text: blockers.length
                ? ('超限告警：' + blockers.join('、') + '。')
                : (sacrificed
                    ? ('未超上限，但按当前预算挤掉了 ' + textOf(sacrificed) + ' 条（正常取舍，不是缺陷）。')
                    : '未超上限，也没有挤掉任何一条。')
        };
    }
    /* ---------------- 6) 导出 ---------------- */
    function exportSection(src, parts) {
        var lines = [];
        lines.push('预算滑杆：' + textOf(parts.slider.text));
        lines.push('预览：' + textOf(parts.preview.text));
        lines.push('保存：' + textOf(parts.saves.text));
        lines.push('分层：' + textOf(parts.tiers.text));
        lines.push('告警：' + textOf(parts.alert.text));
        listOf(parts.tiers.rows).forEach(function (r) {
            lines.push('  池 ' + r.pool + '：' + r.used + ' / ' + r.cap + '（' + r.rate + '，' + r.state + '）');
        });
        listOf(parts.preview.sacrificedRows).forEach(function (s) {
            lines.push('  牺牲 ' + s.id + '：' + s.reason
                + (s.required === null ? '' : ('，需要 ' + textOf(s.required) + ' 字符'))
                + (s.remaining === null ? '' : ('，余 ' + textOf(s.remaining) + ' 字符')));
        });
        /* 原文逐条落纸（前 10 条）：查漏靠它 —— 只写读数不写原文，导出里有没有路径根本查不出来。 */
        listOf(src.materials).slice(0, 10).forEach(function (m, i) {
            var it = objOf(m) || {};
            lines.push('  材料 ' + textOf(i) + '：' + textOf(it.id) + '｜' + clip(it.content, 40));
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
        if (!src) return absentView('source-absent', '宿主没给预算源（engine.budget）：读不到滑杆与候选，不假装「预算正好」。');
        var O = orchOf();
        if (!O || typeof O.orchestrateMemoryBudget !== 'function') {
            return absentView('kernel-absent', '预算编排内核（LonShaMemoryBudgetOrchestrator）没装上：预览就是猜，这一页不做。');
        }
        var S = storeOf();
        var got = savedOf(plugin, S);
        var budget = numOf(src.budget);
        var slider = sliderSection(src);
        var preview = previewSection(src, budget);
        var saves = saveSection(src, got.saved, budget);
        var tiers = tiersSection(src, budget);
        var alert = alertSection(src, budget, preview);
        var exp = exportSection(src, { slider: slider, preview: preview, saves: saves, tiers: tiers, alert: alert });
        var sections = { slider: slider, preview: preview, saves: saves, tiers: tiers, alert: alert, export: exp };
        var blockers = [];
        Object.keys(sections).forEach(function (key) {
            listOf(sections[key].blockers).forEach(function (b) { if (blockers.indexOf(b) === -1) blockers.push(b); });
        });
        var empty = (preview.verdict === 'no-material');
        var summary = {
            version: VERSION,
            budget: budget,
            min: slider.min === undefined ? null : slider.min,
            max: slider.max === undefined ? null : slider.max,
            admitted: preview.admitted === undefined ? null : preview.admitted,
            sacrificed: preview.sacrificed === undefined ? null : preview.sacrificed,
            used: preview.used === undefined ? null : preview.used,
            poolsOver: tiers.poolsOver === undefined ? null : tiers.poolsOver,
            inSync: saves.verdict === 'in-sync',
            saved: saves.saved,
            defaultBudget: saves.def,
            blockers: blockers
        };
        return {
            face: blockers.length ? 'error' : (empty ? 'empty' : 'ok'),
            reason: blockers.length ? 'blocked' : (empty ? 'no-material' : 'ok'),
            sections: sections, summary: summary,
            text: ('预算 ' + (budget === null ? '没给' : textOf(budget)) + '（滑杆 ' + textOf(summary.min) + ' 至 ' + textOf(summary.max) + '）；收下 '
                + (summary.admitted === null ? '不可测' : textOf(summary.admitted)) + ' 条、牺牲 '
                + (summary.sacrificed === null ? '不可测' : textOf(summary.sacrificed)) + ' 条；用量 '
                + (summary.used === null ? '不可测' : textOf(summary.used)) + ' 字符；溢出池 '
                + (summary.poolsOver === null ? '不可测' : textOf(summary.poolsOver)) + ' 个。'
                + (blockers.length ? ('待修：' + blockers.join('、') + '。') : '六项全绿。'))
        };
    }
    var PAGES = {
        Q28: {
            id: 'Q28',
            title: '预算滑杆',
            plan: 'L29-EA10',
            engine: { global: 'LonShaBudgetSliderPage', part: 'buildView', file: 'budget-slider-page.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到预算源（不是「预算正好」）。');
                var view = buildView(env.plugin);
                if (view.face !== 'ok' && view.face !== 'empty') return kit.blank(view.face === 'error' ? 'error' : 'absent', this.title, view.text);
                if (view.face === 'empty') return kit.blank('empty', this.title, view.text);
                var s = view.sections;
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '预算', value: view.summary.budget === null ? '没给' : view.summary.budget },
                        { label: '上限', value: view.summary.max === null ? '?' : view.summary.max },
                        { label: '收下', value: view.summary.admitted === null ? '?' : view.summary.admitted },
                        { label: '牺牲', value: view.summary.sacrificed === null ? '?' : view.summary.sacrificed },
                        { label: '用量', value: view.summary.used === null ? '?' : view.summary.used },
                        { label: '溢出池', value: view.summary.poolsOver === null ? '?' : view.summary.poolsOver }
                    ],
                    sections: [
                        { kind: 'table', title: '滑杆', columns: [{ key: 'tick', label: '刻度' }, { key: 'here', label: '当前' }, { key: 'note', label: '说明' }], rows: s.slider.rows, emptyText: s.slider.text },
                        { kind: 'table', title: '预览', columns: [{ key: 'item', label: '项' }, { key: 'value', label: '值' }, { key: 'note', label: '说明' }], rows: s.preview.rows, emptyText: s.preview.text },
                        { kind: 'table', title: '保存与恢复', columns: [{ key: 'item', label: '项' }, { key: 'value', label: '值' }, { key: 'note', label: '说明' }], rows: s.saves.rows, emptyText: s.saves.text },
                        { kind: 'table', title: '分层', columns: [{ key: 'pool', label: '池' }, { key: 'cap', label: '配额' }, { key: 'used', label: '已用' }, { key: 'rate', label: '占比' }, { key: 'state', label: '状态' }], rows: s.tiers.rows, emptyText: s.tiers.text },
                        { kind: 'table', title: '超限告警', columns: [{ key: 'item', label: '项' }, { key: 'value', label: '值' }, { key: 'note', label: '说明' }], rows: s.alert.rows, emptyText: s.alert.text },
                        { kind: 'table', title: '导出', columns: [{ key: 'line', label: '行' }, { key: 'text', label: '内容' }], rows: s.export.rows, emptyText: s.export.text }
                    ],
                    notes: view.text.split('\n'),
                    actions: [
                        { id: 'save-budget', label: '落盘当前预算' },
                        { id: 'restore-default', label: '恢复默认预算' }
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
                if (actId === 'save-budget') {
                    if (view.summary.blockers.length) {
                        return Promise.resolve({ ok: false, persisted: false, reason: 'blocked', blockers: view.summary.blockers });
                    }
                    if (view.summary.budget === null) return Promise.resolve({ ok: false, persisted: false, reason: 'budget-unset' });
                    return Promise.resolve(S.write(plugin, 'Q28', {
                        budget: {
                            at: Date.now(), value: view.summary.budget,
                            min: view.summary.min, max: view.summary.max
                        }
                    })).then(function (w) {
                        return { ok: !!w.ok, persisted: !!w.persisted, budget: view.summary.budget, write: w };
                    });
                }
                if (actId === 'restore-default') {
                    var def = view.summary.defaultBudget;
                    if (def === null || def === undefined) return Promise.resolve({ ok: false, persisted: false, reason: 'no-default' });
                    return Promise.resolve(S.write(plugin, 'Q28', {
                        budget: { at: Date.now(), value: def, restored: true }
                    })).then(function (w) {
                        return { ok: !!w.ok, persisted: !!w.persisted, budget: def, write: w };
                    });
                }
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };
    return Object.freeze({
        VERSION: VERSION,
        buildView: buildView,
        sliderSection: sliderSection,
        previewSection: previewSection,
        saveSection: saveSection,
        tiersSection: tiersSection,
        alertSection: alertSection,
        exportSection: exportSection,
        PAGES: PAGES
    });
});