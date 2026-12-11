/* ============================================================
 * ui-seam-page.js - L30-CA9 呈现层接缝（玩家面）
 *
 * 【这一包补的是「面板叫不叫得起来，没人看得见」】
 *   `ui-panel-seam.js`（229 行）是呈现层与宿主之间的**唯一接缝**：往 plugin 上挂
 *   四个入口（openSummaryTree / openFloorPanel / openDataPanel / openUiPanel）并
 *   挂 V4 抽屉。它整条链都是 fail-open —— 接缝失败不影响记忆引擎读写。
 *   代价是：**它失败时是静音的**。玩家点「摘要树」，只看到一句 toast「模块未加载」，
 *   没有地方能回答「到底哪一环没接上、还试不试、是不是我的记忆坏了」。
 *   所以本页（Q45）把接缝的内部读数摆出来：接没接上、为什么没接上、四个面板模块
 *   哪几个不在场、四个入口在 plugin 上真的是不是函数、自检哪几条红了。
 *
 * 【六件事】
 *   ① 接缝状态（attached / note / tries，且「重试用尽」与「还在等」分开说）
 *   ② 四个 UI 模块在场情况（缺席的后果：那个入口只会 toast，不会变成空壳）
 *   ③ 四个入口实挂清单（直接从 plugin 上 typeof 读，不从文档抄）
 *   ④ 抽屉（mountV4 是接缝的一部分，挂在 attach 里）
 *   ⑤ 自检（selfCheck 的 total / failed / 逐条结果，fails 进 blockers）
 *   ⑥ 三个动作（真重接 / 真重挂抽屉 / 落盘读数）
 *
 * 【六条判据（都是从 ui-panel-seam.js 的纪律里读出来的）】
 *   (1) **「模块缺席」不是「面板里没内容」**：缺席要说「模块未加载」，因为这两件事
 *       对玩家的后果完全不同（一个要修安装，一个只是空）。本页对四个模块逐个报在场。
 *   (2) **重试次数用完必须报「不会再自己试了」**：tryAttach 最多 3 次（装载时 1 次 +
 *       DOMContentLoaded + 两次定时器），tries>=3 且未接上就是终局。写成「正在等待」
 *       是把放弃说成进行中。
 *   (3) **入口是否挂上，只能从 plugin 上读**：文档说「挂了四个」不算证据；本页对每个
 *       名字做 typeof，缺哪个点哪个。
 *   (4) **自检必须与宿主状态无关**：本轮修掉的内核缺陷就是这条 —— selfCheck 里
 *       `attach(null)` 会退回 `pluginOf()` 拿 `root.LonShaMemory`，而真宿主里那个全局
 *       永远在，于是自检在真宿主恒红、在 Node 恒绿。本页把 selfCheck 的 fails 原样列出，
 *       并且自己不去「解释」它：红了就是红了。
 *   (5) **fail-open 不是「记忆坏了」**：接缝失败只影响面板能不能被叫起来。页面必须
 *       写清这一句，否则玩家会把「面板打不开」读成「记忆丢了」。
 *   (6) **本页不自己挂面板**：所有挂载一律经 seam.attach / seam.mountV4，
 *       页面不复制那套挂载代码（复制一份就是两套真源，迟早分叉）。
 *
 * 【纪律】
 *   - 接缝模块不在装载面就报 `module-absent`，不当成「接缝坏了」。
 *   - 没有 plugin 实例时，入口一栏报 `plugin-absent`（「不知道」），不是「没挂」。
 *   - 本页不写 localStorage：落盘走 PlayerFacesStore。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaUiSeamPage = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    var VERSION = '1.0.0-l30ca9';
    var LEAK = /(\/home\/|node_modules|\[object Object\])/;
    var MAX_ROWS = 20;
    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v == null ? '' : String(v); }
    function numOf(v) { var n = Number(v); return isFinite(n) ? n : 0; }
    function seamOf() {
        try {
            if (typeof globalThis !== 'undefined' && globalThis.LonShaUiSeam) return globalThis.LonShaUiSeam;
            if (typeof window !== 'undefined' && window.LonShaUiSeam) return window.LonShaUiSeam;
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
    /* 四个 UI 模块的清单：名字、文件、缺席时哪个入口失效。
     * 这张表是**判据 (1)** 的落法：缺席不是「空」，是「这个入口叫不起来」。 */
    var MODULES = [
        { name: 'LonShaV4PanelUi', file: 'v4-panel-ui.js', feeds: 'openUiPanel（V4 抽屉）' },
        { name: 'LonShaSummaryTree', file: 'ui-summary-tree.js', feeds: 'openSummaryTree' },
        { name: 'LonShaFloorPanel', file: 'ui-floor-panel.js', feeds: 'openFloorPanel' },
        { name: 'LonShaDataPanels', file: 'ui-data-panels.js', feeds: 'openDataPanel（npc/scene/vars/items）' }
    ];
    var ENTRIES = ['openSummaryTree', 'openFloorPanel', 'openDataPanel', 'openUiPanel'];

    /* ---------------- ① 接缝状态 ---------------- */
    function statusSection(seam) {
        if (!seam) {
            return {
                state: 'absent', why: 'module-absent', attached: false, tries: '0',
                text: '接缝模块 ui-panel-seam.js 不在装载面：面板叫不叫得起来这件事，本页无从得知（不是「接缝坏了」）。'
            };
        }
        var st = null;
        try { st = objOf(seam.status ? seam.status() : null); } catch (e) {
            return { state: 'error', why: 'status-threw', attached: false, tries: '0', text: '读接缝状态时抛错：' + textOf(e && e.message) };
        }
        if (!st) return { state: 'error', why: 'status-shape', attached: false, tries: '0', text: '接缝状态读不出对象形状（status() 返回空）—— 这是接缝自己的问题，不是面板没有。' };
        var attached = st.attached === true;
        var tries = numOf(st.tries);
        var note = textOf(st.note);
        /* 判据 (2)：tries>=3 且未接上 = 终局，不是「进行中」 */
        var phase = attached ? 'attached' : (tries >= 3 ? 'retry-exhausted' : 'waiting');
        var text;
        if (attached) text = '接缝已接上（第 ' + textOf(tries) + ' 次尝试成功）：四个入口挂在宿主 plugin 上，读数是「' + note + '」。';
        else if (phase === 'retry-exhausted') text = '接缝**没有接上**，且重试已用尽（' + textOf(tries) + ' 次）—— 它不会再自己试了，读数是「' + note + '」。面板叫不起来是这个原因。';
        else text = '接缝还没接上（已试 ' + textOf(tries) + ' 次），它还会再试（DOMContentLoaded / 短延时）：读数是「' + note + '」。';
        text += ' 接缝是 fail-open 的：它没接上只影响面板能不能被叫起来，不影响记忆引擎读写。';
        return {
            state: 'ok', why: '', attached: attached, phase: phase,
            tries: textOf(tries), note: note,
            /* 自述必须原样带出来：modulesSection 要拿它和全局真读对照，
             * 这里丢掉字段会让「自述」永远读成空 —— 那恰好是判据 (1) 的反面。 */
            modules: objOf(st.modules) || {},
            text: text
        };
    }

    /* ---------------- ② 四个 UI 模块在场 ---------------- */
    function modulesSection(seam, st) {
        if (!seam) return { state: 'absent', why: 'module-absent', rows: [], present: '0', absent: '0', text: '接缝不在装载面：模块在场与否无从得知。' };
        var declared = objOf(st && st.modules) || {};
        var rows = [];
        var present = 0;
        var absent = 0;
        MODULES.forEach(function (m) {
            /* 判据 (1)：只信 status().modules 的自述 + 全局真读两处都看过才报在场。
             * 只有自述说在、全局却读不到 → 报「自述在、读不到」，这是接缝与装载面不一致。 */
            var selfSays = declared[m.file] === true;
            var reallyThere = false;
            try {
                reallyThere = !!(typeof globalThis !== 'undefined' && globalThis[m.name]) || !!(typeof window !== 'undefined' && window[m.name]);
            } catch (e) { reallyThere = false; }
            var state;
            if (selfSays && reallyThere) { state = 'present'; present += 1; }
            else if (!selfSays && !reallyThere) { state = 'absent'; absent += 1; }
            else { state = 'inconsistent'; }
            rows.push({
                file: m.file, feeds: m.feeds,
                state: state,
                self: selfSays ? '在' : '不在',
                real: reallyThere ? '在' : '不在',
                note: state === 'present' ? '可以打开'
                    : (state === 'absent' ? ('缺席：' + m.feeds + ' 会 toast「模块未加载」，不是空面板')
                        : '自述与全局不一致：接缝说「' + (selfSays ? '在' : '不在') + '」，装载面读「' + (reallyThere ? '在' : '不在') + '」')
            });
        });
        var inconsistent = rows.filter(function (r) { return r.state === 'inconsistent'; }).length;
        return {
            state: 'ok', why: '', rows: rows,
            present: textOf(present), absent: textOf(absent), inconsistent: textOf(inconsistent),
            text: '四个 UI 模块：在场 ' + textOf(present) + ' 个、缺席 ' + textOf(absent) + ' 个'
                + (inconsistent ? ('，另有 ' + textOf(inconsistent) + ' 个自述与装载面不一致') : '')
                + '。缺席的那几个，对应入口点下去只会 toast「模块未加载」—— **模块缺席不等于面板里没内容**，这两件事得分开看。'
        };
    }

    /* ---------------- ③ 四个入口实挂 ---------------- */
    function entriesSection(plugin) {
        if (!plugin) {
            return {
                state: 'absent', why: 'plugin-absent', rows: [], mounted: '0', missing: '0',
                text: '宿主没给插件实例：四个入口挂没挂**不知道**——本页不把「问不到」写成「没挂」。'
            };
        }
        var rows = [];
        var mounted = 0;
        var missing = 0;
        ENTRIES.forEach(function (name) {
            var isFn = false;
            try { isFn = typeof plugin[name] === 'function'; } catch (e) { isFn = false; }
            if (isFn) mounted += 1; else missing += 1;
            rows.push({
                entry: name,
                mounted: isFn ? '是' : '否',
                note: isFn ? '可以从面板入口叫起来' : '没挂上：点它没有任何反应（不是「点了但空」）'
            });
        });
        return {
            state: 'ok', why: '', rows: rows,
            mounted: textOf(mounted), missing: textOf(missing),
            text: '四个入口（从 plugin 上逐个 typeof 读，不看文档承诺）：挂上 ' + textOf(mounted) + ' 个、没挂 ' + textOf(missing) + ' 个。'
        };
    }

    /* ---------------- ④ 自检 ---------------- */
    function checkSection(seam) {
        if (!seam) return { state: 'absent', why: 'module-absent', rows: [], total: '0', failed: '0', fails: [], text: '接缝不在装载面：接缝自检查不了。' };
        var r = null;
        try { r = objOf(seam.selfCheck ? seam.selfCheck() : null); } catch (e) {
            return { state: 'error', why: 'selfcheck-threw', rows: [], total: '0', failed: '0', fails: [], text: '接缝自检抛错：' + textOf(e && e.message) };
        }
        if (!r) return { state: 'error', why: 'selfcheck-shape', rows: [], total: '0', failed: '0', fails: [], text: '接缝自检没返回对象形状。' };
        var checks = listOf(r.checks).slice(0, MAX_ROWS).map(function (c) {
            return { name: textOf(c && c.name), result: (c && c.ok) ? '通过' : '失败', detail: textOf(c && c.detail) };
        });
        var fails = listOf(r.fails).map(textOf);
        var total = numOf(r.total);
        var failed = numOf(r.failed);
        return {
            state: 'ok', why: '', rows: checks, total: textOf(total), failed: textOf(failed), fails: fails,
            ok: r.ok === true,
            text: '接缝自检 ' + textOf(total) + ' 条：通过 ' + textOf(total - failed) + ' 条、失败 ' + textOf(failed) + ' 条。'
                + (failed ? ('失败项：' + fails.join('；') + '。') : '全部通过。')
        };
    }

    /* ---------------- ⑤ 抽屉（附在 attach 里） ---------------- */
    function drawerSection(seam, st, modSec) {
        if (!seam) return { state: 'absent', why: 'module-absent', mounted: 'unknown', text: '接缝不在装载面：抽屉挂没挂不知道。' };
        var v4 = null;
        var rows = listOf(modSec && modSec.rows);
        for (var i = 0; i < rows.length; i++) if (rows[i].file === 'v4-panel-ui.js') v4 = rows[i];
        var present = v4 && v4.state === 'present';
        var attached = !!(st && st.attached);
        return {
            state: 'ok', why: '', mounted: present ? (attached ? 'yes' : 'not-yet') : 'module-absent',
            text: present
                ? (attached ? 'V4 抽屉随 attach 一起挂上了。宿主清过 DOM 后可以用 openUiPanel 重挂（本页也有「重挂抽屉」动作）。'
                    : 'v4-panel-ui.js 在场，但接缝还没接上 —— 抽屉也还没挂（先解决接缝，抽屉跟着走）。')
                : 'v4-panel-ui.js 不在装载面：抽屉挂不起来，openUiPanel 只会 toast。'
        };
    }

    function buildView(env) {
        var e = objOf(env) || {};
        var plugin = e.plugin || null;
        var seam = objOf(e.seam) || seamOf();
        var blockers = [];
        var warnings = [];
        var status = statusSection(seam);
        var modules = modulesSection(seam, status);
        var entries = entriesSection(plugin);
        var checks = checkSection(seam);
        var drawer = drawerSection(seam, status, modules);

        if (!seam) blockers.push('接缝模块不在装载面');
        if (status.state === 'error') blockers.push('接缝状态读不出（' + textOf(status.why) + '）');
        if (status.phase === 'retry-exhausted') warnings.push('接缝重试已用尽：面板不会再自己接上，需要宿主给 plugin 后手动重接');
        if (numOf(modules.absent) > 0) warnings.push('有 ' + modules.absent + ' 个 UI 模块缺席：对应入口只会 toast「模块未加载」');
        if (numOf(modules.inconsistent) > 0) warnings.push('有 ' + modules.inconsistent + ' 个模块自述与装载面不一致');
        if (entries.state === 'ok' && numOf(entries.missing) > 0) warnings.push('有 ' + entries.missing + ' 个入口没挂在 plugin 上');
        if (entries.state === 'absent') warnings.push('没有插件实例：入口挂没挂问不到（不是「没挂」）');
        if (numOf(checks.failed) > 0) blockers.push('接缝自检失败 ' + checks.failed + ' 条：' + listOf(checks.fails).slice(0, 3).join('；'));
        if (checks.state === 'error') blockers.push('接缝自检跑不起来（' + textOf(checks.why) + '）');

        var face;
        if (!seam) face = 'absent';
        else if (status.state === 'error' || checks.state === 'error' || numOf(checks.failed) > 0) face = 'error';
        else face = 'ok';

        var summary = {
            attached: status.attached === true,
            phase: textOf(status.phase || (status.attached ? 'attached' : 'unknown')),
            tries: status.tries || '0',
            modulesPresent: modules.present || '0', modulesAbsent: modules.absent || '0',
            entriesMounted: entries.mounted || '0', entriesMissing: entries.missing || '0',
            checksTotal: checks.total || '0', checksFailed: checks.failed || '0',
            drawer: textOf(drawer.mounted || 'unknown')
        };
        var text = '呈现层接缝：' + (summary.attached ? '已接上' : ('未接上（' + summary.phase + '，试了 ' + summary.tries + ' 次）'))
            + '；UI 模块在场 ' + summary.modulesPresent + ' / 缺席 ' + summary.modulesAbsent
            + '；四个入口挂上 ' + summary.entriesMounted + ' / 没挂 ' + summary.entriesMissing
            + '；自检 ' + summary.checksTotal + ' 条失败 ' + summary.checksFailed + ' 条。'
            + ' 接缝是 fail-open 的：它没接上只影响面板叫不叫得起来，不影响记忆引擎读写。'
            + (blockers.length ? ('待修：' + blockers.join('、') + '。') : '')
            + (warnings.length ? ('提醒：' + warnings.join('；') + '。') : '');
        var v = {
            face: face, reason: blockers.length ? 'blocked' : 'ok',
            summary: summary,
            sections: { status: status, modules: modules, entries: entries, check: checks, drawer: drawer },
            blockers: blockers, warnings: warnings, text: text,
            exportText: exportText
        };
        v.exportText_ = exportText(v.sections, v.summary);
        return v;
    }

    function exportText(sections, summary) {
        var s = objOf(sections) || {};
        var lines = ['【呈现层接缝】'];
        lines.push('状态：' + textOf(s.status && s.status.text));
        lines.push('模块：' + textOf(s.modules && s.modules.text));
        listOf(s.modules && s.modules.rows).forEach(function (r) { lines.push('  ' + r.file + ' · ' + r.state + '（供 ' + r.feeds + '）'); });
        lines.push('入口：' + textOf(s.entries && s.entries.text));
        listOf(s.entries && s.entries.rows).forEach(function (r) { lines.push('  ' + r.entry + ' 挂上=' + r.mounted); });
        lines.push('抽屉：' + textOf(s.drawer && s.drawer.text));
        lines.push('自检：' + textOf(s.check && s.check.text));
        listOf(s.check && s.check.rows).forEach(function (r) { lines.push('  [' + r.result + '] ' + r.name + (r.detail ? (' — ' + r.detail) : '')); });
        if (summary && summary.phase) lines.push('阶段：' + summary.phase);
        return lines.join('\n');
    }

    var PAGES = {
        Q45: {
            id: 'Q45',
            title: '呈现层接缝',
            plan: 'L30-CA9',
            engine: { global: 'LonShaUiSeamPage', part: 'buildView', file: 'ui-seam-page.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：接缝状态可以读，但入口挂没挂问不到。');
                var view = buildView(env);
                if (view.face !== 'ok') return kit.blank(view.face === 'error' ? 'error' : view.face, this.title, view.text);
                var s = view.sections;
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '接缝', value: (view.summary.attached ? '已接上' : view.summary.phase) + '（' + view.summary.tries + ' 次）' },
                        { label: 'UI 模块', value: s.modules.present + ' 在 / ' + s.modules.absent + ' 缺' },
                        { label: '入口', value: s.entries.mounted + ' 挂 / ' + s.entries.missing + ' 缺' },
                        { label: '自检', value: s.check.total + ' 条 · 失败 ' + s.check.failed }
                    ],
                    sections: [
                        { kind: 'note', title: '接缝状态（fail-open，不代表记忆坏了）', text: s.status.text },
                        { kind: 'table', title: '四个 UI 模块在场情况', columns: [{ key: 'file', label: '模块' }, { key: 'state', label: '判定' }, { key: 'feeds', label: '供给哪个入口' }, { key: 'note', label: '说明' }], rows: s.modules.rows, emptyText: s.modules.text },
                        { kind: 'note', title: '四个入口实挂（从 plugin 上逐个读）', text: s.entries.text },
                        { kind: 'table', title: '入口清单', columns: [{ key: 'entry', label: '入口' }, { key: 'mounted', label: '挂上' }, { key: 'note', label: '说明' }], rows: s.entries.rows, emptyText: s.entries.text },
                        { kind: 'note', title: 'V4 抽屉', text: s.drawer.text },
                        { kind: 'note', title: '接缝自检（红就是红，本页不解释）', text: s.check.text },
                        { kind: 'table', title: '自检逐条', columns: [{ key: 'name', label: '检查项' }, { key: 'result', label: '结果' }, { key: 'detail', label: '细节' }], rows: s.check.rows, emptyText: s.check.text }
                    ],
                    notes: view.text.split('\n'),
                    actions: [
                        { id: 'attach-now', label: '重接一次（真调 seam.attach）' },
                        { id: 'remount-drawer', label: '重挂 V4 抽屉' },
                        { id: 'save-snapshot', label: '落盘接缝读数' }
                    ]
                });
            },
            run: function (plugin, actId, env) {
                var e = objOf(env) || {};
                var seam = objOf(e.seam) || seamOf();
                if (!seam) return Promise.resolve({ ok: false, persisted: false, reason: 'module-absent' });
                if (actId === 'attach-now') {
                    var okAttach = false;
                    try { okAttach = seam.attach(plugin) === true; } catch (err) {
                        return Promise.resolve({ ok: false, persisted: false, reason: 'attach-threw', detail: textOf(err && err.message) });
                    }
                    var after = {};
                    try { after = objOf(seam.status()) || {}; } catch (e2) { after = {}; }
                    var S = storeOf();
                    if (!S) return Promise.resolve({ ok: true, persisted: false, reason: 'store-absent', attached: okAttach });
                    if (!plugin) return Promise.resolve({ ok: false, persisted: false, reason: 'plugin-absent', attached: okAttach });
                    return Promise.resolve(S.write(plugin, 'Q45', {
                        attach: { at: Date.now(), attempted: true, attached: okAttach, tries: numOf(after.tries), note: textOf(after.note) }
                    })).then(function (w) {
                        return { ok: !!w.ok, persisted: !!w.persisted, attached: okAttach, tries: numOf(after.tries), note: textOf(after.note), write: w };
                    });
                }
                if (actId === 'remount-drawer') {
                    var okMount = false;
                    try { okMount = seam.mountV4(plugin) === true; } catch (err3) {
                        return Promise.resolve({ ok: false, persisted: false, reason: 'mount-threw', detail: textOf(err3 && err3.message) });
                    }
                    var S3 = storeOf();
                    if (!S3) return Promise.resolve({ ok: true, persisted: false, reason: 'store-absent', mounted: okMount });
                    if (!plugin) return Promise.resolve({ ok: false, persisted: false, reason: 'plugin-absent', mounted: okMount });
                    return Promise.resolve(S3.write(plugin, 'Q45', {
                        drawer: { at: Date.now(), mounted: okMount }
                    })).then(function (w3) {
                        return { ok: !!w3.ok, persisted: !!w3.persisted, mounted: okMount, write: w3 };
                    });
                }
                if (actId === 'save-snapshot') {
                    var S2 = storeOf();
                    if (!S2) return Promise.resolve({ ok: false, persisted: false, reason: 'store-absent' });
                    if (!plugin) return Promise.resolve({ ok: false, persisted: false, reason: 'plugin-absent' });
                    var v = buildView(e);
                    if (v.blockers.length) return Promise.resolve({ ok: false, persisted: false, reason: 'blocked', blockers: v.blockers });
                    var ex = textOf(v.exportText_);
                    if (LEAK.test(ex)) return Promise.resolve({ ok: false, persisted: false, reason: 'path-leak' });
                    return Promise.resolve(S2.write(plugin, 'Q45', {
                        snapshot: {
                            at: Date.now(), attached: v.summary.attached, phase: v.summary.phase, tries: v.summary.tries,
                            modulesPresent: v.summary.modulesPresent, modulesAbsent: v.summary.modulesAbsent,
                            entriesMounted: v.summary.entriesMounted, entriesMissing: v.summary.entriesMissing,
                            checksTotal: v.summary.checksTotal, checksFailed: v.summary.checksFailed, bytes: ex.length
                        }
                    })).then(function (w4) { return { ok: !!w4.ok, persisted: !!w4.persisted, bytes: ex.length, write: w4 }; });
                }
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };

    return Object.freeze({
        VERSION: VERSION,
        buildView: buildView,
        statusSection: statusSection,
        modulesSection: modulesSection,
        entriesSection: entriesSection,
        checkSection: checkSection,
        drawerSection: drawerSection,
        exportText: exportText,
        MODULES: MODULES,
        ENTRIES: ENTRIES,
        PAGES: PAGES
    });
});
