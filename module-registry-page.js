/* ============================================================
 * module-registry-page.js - L30-CA11 模块加载归因（玩家/诊断面）
 *
 * 【这一包补的是「哪个模块没装上、为什么，没人能查」】
 *   `module-registry.js`（137 行）把「取库失败」拆成六态：
 *   ok / absent（无此文件）/ broken（文件在但加载抛，带 error）/ stub（取到但缺方法）
 *   / missing-symbol（全局名对但值为空）/ not-attempted（没试过）。
 *   它自己文件头写着两条硬事实：
 *     · 宿主取库口 `_moduleLib` 把「文件不存在 / 文件在但坏了 / 全局名写错」**压成同一个 null**——
 *       这正是本模块存在的理由；
 *     · 加载顺序的正确性「是巧合」：**没有任何判据写着依赖必须先加载**。
 *
 *   而现在的事实（本页文件头当场记账，因为后人会重犯）：
 *     · `classify/probe/line` 有一个读者 —— `engine-self-check.js:1322`，只在自检里拼一行；
 *     · `orderCheck`（为「顺序靠巧合」这条写的守卫）在**生产代码里零消费者**，
 *       全仓只有 tests/v3209 与 v3210 在调它。也就是说：守卫写好了，没人跑。
 *
 *   所以本页（Q47）干三件事：把六态读数摆出来、**真跑一次 orderCheck**、
 *   并把「没声明依赖」与「顺序正确」这两件事分开说。
 *
 * 【六件事】
 *   ① 六态分布（按 KINDS 的严重度顺序，不按字母）
 *   ② 逐模块归因表（file / kind / why；broken 必须带 error 原文）
 *   ③ 一行读数 line()（内核原样，页面不改写成「全部可用」）
 *   ④ orderCheck 三态分开：缺依赖 / 顺序倒挂 / 未知使用方（**不许合并计数**）
 *   ⑤ 「依赖表为空」= 顺序无人守（不是「顺序没问题」）
 *   ⑥ 落盘（快照 / 导出文本）
 *
 * 【六条判据（都是从 module-registry.js 的三态纪律里读出来的）】
 *   (1) **not-attempted ≠ absent**：前者是「本模块还没查」，后者是「查了确实没有」。
 *       把没查过的模块塞进缺席数，等于用「没查」冒充「查过」——本仓最忌的假绿。
 *   (2) **依赖表为空 ≠ 顺序正确**：`orderCheck(list, {})` 会返回 ok:true,
 *       但那是「没有任何声明」的 ok，不是「声明了且都满足」。页面必须把这两种 ok 分开，
 *       否则一个空依赖表就能把「顺序靠巧合」粉饰成「顺序已验证」。
 *   (3) **三种坏法分开报**：缺依赖（声明了但清单没有）/ 顺序倒挂（依赖在使用方之后）
 *       / 未知使用方（依赖表里的人不在清单里）处置完全不同，合并成「N 个问题」等于没报。
 *   (4) **broken 要带 error 原文**：吞掉 error 就退回到「三种坏了同形」，那正是本模块要打的错。
 *   (5) **stub 要点名缺哪些方法**（missed），只说「模块不可用」等于让读者自己去猜。
 *   (6) **line() 不允许被改写**：内核的一行读数自己会点名缺席；页面若把它重述成
 *       「模块加载正常」，就把点名功能关掉了。
 *
 * 【纪律】
 *   - 登记模块不在装载面 → `module-absent`；此时**不**报「0 个模块有问题」。
 *   - 依赖表由宿主注入（`env.deps`）；没注入报 `deps-not-supplied`，不当成「没有依赖」。
 *   - 加载清单由宿主注入（`env.list`）；没注入就只做体检与一行读数，不做顺序判定。
 *   - 本页不写 localStorage：落盘走 PlayerFacesStore。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaModuleRegistryPage = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    var VERSION = '1.0.0-l30ca11';
    var LEAK = /(\/home\/|node_modules|\[object Object\])/;
    var MAX_ROWS = 30;
    /* 六态的人话：与内核 KINDS 一一对应，且按严重度——顺序本身是判据的一部分。 */
    var KIND_TEXT = {
        ok: '可用',
        absent: '取不到（无此文件 / 全局未挂载）',
        broken: '文件在但加载抛异常',
        stub: '取到了但缺必需方法',
        'missing-symbol': '全局符号未挂载（拼写或挂载目标分歧）',
        'not-attempted': '尚未尝试（没查过，不是「没有」）'
    };
    var KIND_ORDER = ['ok', 'absent', 'broken', 'stub', 'missing-symbol', 'not-attempted'];
    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v == null ? '' : String(v); }
    function numOf(v) { var n = Number(v); return isFinite(n) ? n : 0; }
    function mrOf() {
        try {
            if (typeof globalThis !== 'undefined' && globalThis.LonShaModuleRegistry) return globalThis.LonShaModuleRegistry;
            if (typeof window !== 'undefined' && window.LonShaModuleRegistry) return window.LonShaModuleRegistry;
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

    /* ---------------- ① 六态分布 + ② 逐模块归因 ---------------- */
    function readingsSection(mr, entries) {
        if (!mr) {
            return {
                state: 'absent', why: 'module-absent', rows: [], counts: {}, ok: '0', total: '0',
                text: '模块加载登记表不在装载面：本页**不**报「0 个模块有问题」——那会把「没查」说成「查过、没问题」。'
            };
        }
        if (typeof mr.probe !== 'function') {
            return { state: 'error', why: 'no-probe', rows: [], counts: {}, ok: '0', total: '0', text: '登记表没有 probe：归因做不了（本页不自己写一份六态判定）。' };
        }
        var list = listOf(entries);
        if (!list.length) {
            return {
                state: 'empty', why: 'no-readings', rows: [], counts: {}, ok: '0', total: '0',
                text: '宿主没交「体检了哪些模块」：没有输入就没有读数（不是「全部可用」）。'
            };
        }
        var rows = [];
        var probed = [];
        var counts = {};
        var attempted = 0;
        list.slice(0, MAX_ROWS).forEach(function (e) {
            var r = null;
            try { r = objOf(mr.probe(objOf(e) || {})); } catch (err) {
                r = { file: textOf((e || {}).file), kind: 'broken', why: 'probe 抛错：' + textOf(err && err.message) };
            }
            var kind = textOf((r || {}).kind) || 'not-attempted';
            /* 一行读数吃的是**读数**（带 kind），不是原始 entries —— 原样收一份回传。 */
            probed.push({ file: textOf((r || {}).file), kind: kind, why: textOf((r || {}).why), missed: listOf((r || {}).missed) });
            counts[kind] = (counts[kind] || 0) + 1;
            if (kind !== 'not-attempted') attempted += 1;
            var missed = listOf((r || {}).missed).map(textOf);
            rows.push({
                file: textOf((r || {}).file),
                kind: kind,
                kindText: textOf(KIND_TEXT[kind] || kind),
                /* 判据 (4)：broken 带 error 原文；判据 (5)：stub 点名缺的方法 */
                why: textOf((r || {}).why) + (missed.length ? ('｜缺：' + missed.join('、')) : '')
            });
        });
        var truncated = list.length > MAX_ROWS ? list.length - MAX_ROWS : 0;
        var head = KIND_ORDER.filter(function (k) { return counts[k]; }).map(function (k) { return textOf(KIND_TEXT[k]) + ' ' + textOf(counts[k]); }).join(' · ');
        var text = '体检 ' + textOf(list.length) + ' 个模块：' + (head || '（无）') + '。'
            + ' 其中**已尝试 ' + textOf(attempted) + ' 个、尚未尝试 ' + textOf(counts['not-attempted'] || 0) + ' 个**'
            + '（「尚未尝试」不是「没有」——两件事分开数才是本模块的纪律）。'
            + (truncated ? (' 表格只列前 ' + textOf(MAX_ROWS) + ' 个，**另有 ' + textOf(truncated) + ' 个未列出**。') : '');
        return {
            state: 'ok', why: '', rows: rows, counts: counts,
            ok: textOf(counts.ok || 0), total: textOf(list.length),
            attempted: textOf(attempted), notAttempted: textOf(counts['not-attempted'] || 0),
            truncated: textOf(truncated), probed: probed, text: text
        };
    }

    /* ---------------- ③ 一行读数（内核原样） ---------------- */
    function lineSection(mr, readings) {
        if (!mr) return { state: 'absent', why: 'module-absent', text: '登记表不在装载面：一行读数取不到。' };
        if (typeof mr.line !== 'function') return { state: 'error', why: 'no-line', text: '登记表没有 line()：一行读数取不到。' };
        var rs = listOf(readings);
        if (!rs.length) return { state: 'empty', why: 'no-readings', text: '没有读数：内核在这种情况下自己会说「尚无读数（未体检）」，本页不替它编一句。' };
        var raw = '';
        try { raw = textOf(mr.line(rs)); } catch (e) {
            return { state: 'error', why: 'line-threw', text: '内核一行读数抛错：' + textOf(e && e.message) };
        }
        /* 判据 (6)：原样透传，页面不改写 */
        return { state: 'ok', why: '', raw: raw, text: '内核一行读数（原样，未改写）：' + raw };
    }

    /* ---------------- ④/⑤ 顺序校验 ---------------- */
    function orderSection(mr, list, deps) {
        if (!mr) return { state: 'absent', why: 'module-absent', rows: [], text: '登记表不在装载面：顺序校验做不了。' };
        if (typeof mr.orderCheck !== 'function') return { state: 'error', why: 'no-ordercheck', rows: [], text: '登记表没有 orderCheck：本页不自己写一份顺序判定。' };
        var l = listOf(list);
        if (!l.length) {
            return { state: 'absent', why: 'list-not-supplied', rows: [], text: '宿主没交加载清单（extra_js 顺序）：没有清单就谈不上顺序（不是「顺序没问题」）。' };
        }
        var d = objOf(deps);
        if (!d) {
            return {
                state: 'absent', why: 'deps-not-supplied', rows: [],
                text: '宿主没交依赖表：**依赖没声明 ≠ 依赖都满足**。登记表里那句「当前顺序是对的，但正确性是巧合」，在没有依赖表时原样成立。'
            };
        }
        var declared = Object.keys(d).length;
        var total = 0;
        Object.keys(d).forEach(function (k) { total += listOf(d[k]).length; });
        var r = null;
        try { r = objOf(mr.orderCheck(l, d)) || {}; } catch (e) {
            return { state: 'error', why: 'ordercheck-threw', rows: [], text: '顺序校验抛错：' + textOf(e && e.message) };
        }
        var before = listOf(r.before), after = listOf(r.after), missing = listOf(r.missing), unknown = listOf(r.unknown);
        var rows = [];
        before.forEach(function (x) {
            rows.push({ verdict: '顺序正确', pair: textOf(x.dep) + ' 在 ' + textOf(x.user) + ' 之前', detail: '#' + textOf(x.depAt) + ' → #' + textOf(x.userAt) });
        });
        after.forEach(function (x) {
            rows.push({ verdict: '**倒挂**', pair: textOf(x.dep) + ' 在使用方 ' + textOf(x.user) + ' **之后**', detail: '#' + textOf(x.depAt) + ' → #' + textOf(x.userAt) + '：该模块会整体不执行' });
        });
        missing.forEach(function (x) {
            rows.push({ verdict: '**缺依赖**', pair: textOf(x.user) + ' 声明了 ' + textOf(x.dep), detail: '清单里没有这个文件' });
        });
        unknown.forEach(function (u) {
            rows.push({ verdict: '**未知使用方**', pair: textOf(u), detail: '依赖表里的人不在本次清单里：两张表不是同一份' });
        });
        /* 判据 (2)：空依赖表 = 无人守，不是「已验证」 */
        var vacuous = declared === 0;
        var state = (after.length || missing.length || unknown.length) ? 'error' : (vacuous ? 'empty' : 'ok');
        var text = '顺序校验：清单 ' + textOf(l.length) + ' 个文件、依赖声明 ' + textOf(declared) + ' 条（共 ' + textOf(total) + ' 条依赖）。'
            + ' 顺序正确 ' + textOf(before.length) + ' 对 / **倒挂 ' + textOf(after.length) + ' 对** / **缺依赖 ' + textOf(missing.length) + ' 条** / **未知使用方 ' + textOf(unknown.length) + ' 个**。'
            + (vacuous ? ' **依赖表是空的** —— 顺序此时**无人守**（这样得到的 ok 不是「验证过」，是「没声明」）。' : '')
            + (state === 'error' ? ' 三种坏法分别点名：倒挂会让该模块整体不执行，缺依赖说明声明的文件不在清单里，未知使用方说明两张表对不上。' : '');
        return {
            state: state, why: vacuous ? 'declared-empty' : '', rows: rows,
            declared: textOf(declared), before: textOf(before.length), after: textOf(after.length),
            missing: textOf(missing.length), unknown: textOf(unknown.length),
            wentOk: r.ok === true, text: text
        };
    }

    function buildView(env) {
        var e = objOf(env) || {};
        var mr = objOf(e.registry) || mrOf();
        var blockers = [];
        var warnings = [];
        var readings = readingsSection(mr, e.entries);
        /* line() 要的是 probe 读数（带 kind），不是宿主交的原始 entries；
         * 传错会让内核把每个模块读成 kind=undefined，一行读数变成「0/N」。 */
        var line = lineSection(mr, readings.probed || []);
        var order = orderSection(mr, e.list, e.deps);

        if (!mr) blockers.push('模块加载登记表不在装载面');
        if (readings.state === 'error') blockers.push('归因跑不起来（' + textOf(readings.why) + '）');
        if (line.state === 'error') blockers.push('一行读数跑不起来（' + textOf(line.why) + '）');
        if (order.state === 'error') blockers.push('加载顺序有问题（' + textOf(order.why) + '）');
        if (numOf(readings.notAttempted) > 0) warnings.push('有 ' + readings.notAttempted + ' 个模块尚未体检：没查 ≠ 没问题');
        if (numOf((readings.counts || {}).broken) > 0) warnings.push('有 ' + textOf((readings.counts || {}).broken) + ' 个模块文件在但加载抛异常（真缺陷，不是配置问题）');
        if (order.state === 'empty') warnings.push('依赖表为空：加载顺序无人守（正确性仍是巧合）');
        if (order.state === 'absent') warnings.push('顺序校验缺输入（' + textOf(order.why) + '）');
        if (numOf(readings.truncated) > 0) warnings.push('归因表截断 ' + readings.truncated + ' 条未列出');

        var face;
        if (!mr) face = 'absent';
        else if (readings.state === 'error' || line.state === 'error' || order.state === 'error') face = 'error';
        else if (readings.state === 'empty') face = 'empty';
        else face = 'ok';

        var summary = {
            total: readings.total || '0', okN: readings.ok || '0',
            attempted: readings.attempted || '0', notAttempted: readings.notAttempted || '0',
            broken: textOf((readings.counts || {}).broken || 0),
            declared: order.declared || '0', before: order.before || '0',
            after: order.after || '0', missing: order.missing || '0', unknown: order.unknown || '0',
            vacuous: order.state === 'empty'
        };
        var text = '模块加载归因：体检 ' + summary.total + ' 个（可用 ' + summary.okN + '、已尝试 ' + summary.attempted + '、未体检 ' + summary.notAttempted + '、加载抛异常 ' + summary.broken + '）。'
            + ' 顺序校验：依赖声明 ' + summary.declared + ' 条，倒挂 ' + summary.after + ' / 缺依赖 ' + summary.missing + ' / 未知使用方 ' + summary.unknown + '。'
            + (summary.vacuous ? ' 依赖表为空：顺序**无人守**。' : '')
            + (blockers.length ? ('待修：' + blockers.join('、') + '。') : '')
            + (warnings.length ? ('提醒：' + warnings.join('；') + '。') : '');
        var v = {
            face: face, reason: blockers.length ? 'blocked' : 'ok',
            summary: summary,
            sections: { readings: readings, line: line, order: order },
            blockers: blockers, warnings: warnings, text: text,
            exportText: exportText
        };
        v.exportText_ = exportText(v.sections, v.summary);
        return v;
    }

    function exportText(sections, summary) {
        var s = objOf(sections) || {};
        var lines = ['【模块加载归因】'];
        lines.push('体检：' + textOf(s.readings && s.readings.text));
        listOf(s.readings && s.readings.rows).forEach(function (r) { lines.push('  ' + r.file + ' · ' + r.kind + '（' + r.kindText + '）' + (r.why ? (' — ' + r.why) : '')); });
        lines.push('一行读数：' + textOf(s.line && (s.line.raw || s.line.text)));
        lines.push('顺序：' + textOf(s.order && s.order.text));
        listOf(s.order && s.order.rows).forEach(function (r) { lines.push('  [' + r.verdict + '] ' + r.pair + ' — ' + r.detail); });
        if (summary) lines.push('合计：' + summary.total + ' 模块 / 未体检 ' + summary.notAttempted + ' / 倒挂 ' + summary.after);
        return lines.join('\n');
    }

    var PAGES = {
        Q47: {
            id: 'Q47',
            title: '模块加载归因',
            plan: 'L30-CA11',
            engine: { global: 'LonShaModuleRegistryPage', part: 'buildView', file: 'module-registry-page.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：归因读数可以读，但没有宿主就没有「本会话体检了哪些模块」。');
                var view = buildView(env);
                if (view.face !== 'ok') return kit.blank(view.face === 'error' ? 'error' : view.face, this.title, view.text);
                var s = view.sections;
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '体检模块', value: s.readings.total },
                        { label: '未体检', value: view.summary.notAttempted },
                        { label: '加载抛异常', value: view.summary.broken },
                        { label: '顺序倒挂 / 缺依赖', value: view.summary.after + ' / ' + view.summary.missing }
                    ],
                    sections: [
                        { kind: 'note', title: '六态分布（「未体检」与「取不到」分开数）', text: s.readings.text },
                        { kind: 'table', title: '逐模块归因', columns: [{ key: 'file', label: '模块' }, { key: 'kindText', label: '判定' }, { key: 'why', label: '根因' }], rows: s.readings.rows, emptyText: s.readings.text },
                        { kind: 'note', title: '一行读数（内核原样）', text: s.line.text },
                        { kind: 'note', title: '加载顺序校验', text: s.order.text },
                        { kind: 'table', title: '顺序明细', columns: [{ key: 'verdict', label: '判定' }, { key: 'pair', label: '关系' }, { key: 'detail', label: '位置 / 说明' }], rows: s.order.rows, emptyText: s.order.text }
                    ],
                    notes: view.text.split('\n'),
                    actions: [
                        { id: 'save-snapshot', label: '落盘归因读数' },
                        { id: 'save-export', label: '落盘导出文本' }
                    ]
                });
            },
            run: function (plugin, actId, env) {
                var e = objOf(env) || {};
                var mr = objOf(e.registry) || mrOf();
                if (!mr) return Promise.resolve({ ok: false, persisted: false, reason: 'module-absent' });
                var S = storeOf();
                if (!S) return Promise.resolve({ ok: false, persisted: false, reason: 'store-absent' });
                if (!plugin) return Promise.resolve({ ok: false, persisted: false, reason: 'plugin-absent' });
                var v = buildView(e);
                if (v.blockers.length) return Promise.resolve({ ok: false, persisted: false, reason: 'blocked', blockers: v.blockers });
                if (actId === 'save-snapshot') {
                    return Promise.resolve(S.write(plugin, 'Q47', {
                        snapshot: {
                            at: Date.now(), total: v.summary.total, ok: v.summary.okN,
                            attempted: v.summary.attempted, notAttempted: v.summary.notAttempted,
                            broken: v.summary.broken, declared: v.summary.declared,
                            after: v.summary.after, missing: v.summary.missing, vacuous: v.summary.vacuous,
                            counts: v.sections.readings.counts || {}
                        }
                    })).then(function (w) { return { ok: !!w.ok, persisted: !!w.persisted, notAttempted: v.summary.notAttempted, write: w }; });
                }
                if (actId === 'save-export') {
                    var ex = textOf(v.exportText_);
                    if (LEAK.test(ex)) return Promise.resolve({ ok: false, persisted: false, reason: 'path-leak' });
                    return Promise.resolve(S.write(plugin, 'Q47', {
                        export: { at: Date.now(), bytes: ex.length, total: v.summary.total, after: v.summary.after }
                    })).then(function (w) { return { ok: !!w.ok, persisted: !!w.persisted, bytes: ex.length, write: w }; });
                }
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };

    return Object.freeze({
        VERSION: VERSION,
        buildView: buildView,
        readingsSection: readingsSection,
        lineSection: lineSection,
        orderSection: orderSection,
        exportText: exportText,
        KIND_ORDER: KIND_ORDER,
        KIND_TEXT: KIND_TEXT,
        PAGES: PAGES
    });
});