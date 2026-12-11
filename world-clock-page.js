/* ============================================================
 * world-clock-page.js - L30-CA2 世界时钟（玩家面）
 *
 * 【治的欠债】world-clock-reader.js（281 行）把五件事都算准了：
 *   桥的在场/启用/休眠归因、世界钟解析（公历 ISO → 日期/时刻/星期）、
 *   历法可对齐性判定、双钟差（世界钟 vs 本插件时钟）、一句话归因。
 *   但这份读数只被生成流水线读（engine-injection / engine-recall），
 *   **玩家从来看不见「我这个世界现在是哪一天几点、和故事里的日子差几天」**：
 *   历法判定不准直接影响「今天是第几天」的叙事，玩家只能在正文里猜。
 *   修掉判据形态缺陷后它属于「只被机器读、玩家从不看见」这一类。
 *
 * 【六件事 + 落盘】
 *   ① 桥在场态（bridgeSource：mounted / enabled / refused / hasSnapshot）
 *   ② 世界钟读数（readWorldClock：日期 / 时刻 / 星期 / 天序 / 历法）
 *   ③ 历法可对齐性（clockEra(本插件日期)：公历 / 无从对齐）
 *   ④ 双钟差（diffClocks：same / world-behind / world-ahead + 天数）
 *   ⑤ 归因一句话（describeRead：为什么没读到，不许含糊成「读不到」）
 *   ⑥ 落盘（快照 / 导出，回执如实；persisted=false 不写成已存）
 *
 * 【四条纪律】
 *   (1) 一律走内核：桥态走 bridgeSource，读数走 readWorldClock，差值走 diffClocks，
 *       归因走 describeRead —— 页面不自算第二套历法。
 *   (2) 五态不同形：不是只有四态 ——
 *         absent（桥没装 / 内核没进装载面）
 *         empty （桥装好了但没启用 / 休眠 / 拉不出快照 / 快照里没有世界钟）
 *         error （契约版本不一致 / 读取抛错）
 *         ok    （真有日期）
 *       「没启用」与「没装」处置完全相反（前者去开开关、后者去装组件），不能同形。
 *   (3) 「没给」不等于「没有」：宿主没交本插件日期时不判「历法不可对齐」，
 *       而是报 absent 并点名缺哪一件 —— 空串被当成「另一套历法」会伪造出一次冲突。
 *   (4) 未确认就是未确认：拉不到快照时 exportText 里写「未读到」，不写「未知日期」。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaWorldClockPage = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    var VERSION = '1.0.0-l30ca2';
    var LEAK = /(\/home\/|node_modules|\[object Object\])/;

    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
    function textOf(v) { return v == null ? '' : String(v); }
    function globalOf(name) {
        try {
            if (typeof globalThis !== 'undefined' && globalThis[name]) return globalThis[name];
            if (typeof window !== 'undefined' && window[name]) return window[name];
        } catch (e) { /* 宿主没有就按缺席处理 */ }
        return null;
    }
    /* 内核与存储一律**字面量读**（不是 root[name] 字符串索引）：
     *   模块接线审计 scan_module_wiring B4 扫的是「源码里有没有真读这个全局」，
     *   字符串索引在它眼里等于零消费 —— 那会把「接好了」误判成「静默腐烂」。
     *   这条纪律 CA1 页面已经吃过一次亏，这里直接照做。 */
    function wcOf() {
        try {
            if (typeof globalThis !== 'undefined' && globalThis.LonShaWorldClockReader) return globalThis.LonShaWorldClockReader;
            if (typeof window !== 'undefined' && window.LonShaWorldClockReader) return window.LonShaWorldClockReader;
        } catch (e) { /* 宿主没有就按缺席处理 */ }
        return null;
    }
    function storeOf() {
        try {
            if (typeof globalThis !== 'undefined' && globalThis.LonShaPlayerFacesStore) return globalThis.LonShaPlayerFacesStore;
            if (typeof window !== 'undefined' && window.LonShaPlayerFacesStore) return window.LonShaPlayerFacesStore;
        } catch (e) { /* 同上 */ }
        return null;
    }
    function winOf(env) {
        var w = objOf(env && env.win);
        if (w) return w;
        return (typeof globalThis !== 'undefined') ? globalThis : null;
    }

    /* 桥态：readWorldAxisSnapshot 的 reason 与 bridgeSource 的 reason 是两套口径，
     * 这里只做**映射**，不合成第三种（合成会把「休眠」与「未装」压成一格）。 */
    var REASON_FACE = {
        'thrown': 'error',
        'contract-mismatch': 'error',
        'not-mounted': 'absent',
        'disabled': 'empty',
        'refused': 'empty',
        'no-snapshot': 'empty',
        'pull-failed': 'empty'
    };
    function faceOfReason(reason) { return REASON_FACE[textOf(reason)] || 'empty'; }

    /* ---------------- 1) 桥在场态 ---------------- */
    function bridgeSection(wc, win) {
        if (!wc || typeof wc.bridgeSource !== 'function') {
            return { state: 'absent', why: 'module-absent', reason: 'module-absent', rows: [], text: '世界时钟内核不在装载面：连「WorldAxis 装没装」都读不到。' };
        }
        var s = null;
        try { s = wc.bridgeSource(wc.WORLDAXIS_BRIDGE_ID, win) || {}; }
        catch (e) { return { state: 'error', why: textOf(e && e.message), reason: 'thrown', rows: [], text: '探桥时抛错：' + textOf(e && e.message) }; }
        var rows = [
            { key: 'mounted', label: '桥挂上了', value: s.mounted ? '是' : '否' },
            { key: 'enabled', label: '世界桥开关', value: s.enabled === null ? '桥没有开关口（无从判断）' : (s.enabled ? '已启用' : '已关闭') },
            { key: 'hasSnapshot', label: '有可外供快照', value: s.hasSnapshot ? '有' : '没有' },
            { key: 'refused', label: '被拒绝过', value: s.refused ? ('是（累计 ' + textOf(s.refuses) + ' 次）') : '否' }
        ];
        var state = (s.mounted ? 'ok' : 'absent');
        var text;
        if (!s.mounted) text = 'WorldAxis 世界桥没挂在全局上（组件未安装或未加载）—— 这不是「世界钟今天没有读数」。';
        else if (s.reason === 'disabled') text = '桥在，但世界桥开关是关的（WorldAxis 侧开关）：读数拿不到，去那边打开。';
        else if (s.reason === 'refused') text = '桥在，但被它拒绝了（' + textOf(s.refuses) + ' 次）：WorldAxis 默认休眠，这属于正常态，不是故障。';
        else if (s.reason === 'no-snapshot') text = '桥在，但还没有可外供的快照：等它推一次世界状态。';
        else if (s.reason === 'probe-threw') text = '探桥时它的 getter 抛了：桥对象不健康。';
        else text = '桥就绪（' + textOf(s.reason) + '）。';
        return { state: state, why: s.reason, reason: textOf(s.reason), rows: rows, source: s, text: text };
    }
    /* ---------------- 2) 世界钟读数 ---------------- */
    function clockSection(wc, read) {
        if (!wc || typeof wc.readWorldClock !== 'function') {
            return { state: 'absent', why: 'module-absent', clock: null, text: '世界时钟内核不在装载面：读不到日期。' };
        }
        if (!read || read.ok !== true) {
            return { state: 'empty', why: 'no-snapshot', clock: null, text: '没有可读的快照，所以没有世界钟（不是「世界钟坏了」）。' };
        }
        var c = null;
        try { c = wc.readWorldClock(read.snapshot); }
        catch (e) { return { state: 'error', why: textOf(e && e.message), clock: null, text: '解析世界钟时抛错：' + textOf(e && e.message) }; }
        if (!c) {
            return { state: 'empty', why: 'unsupported-calendar', clock: null, text: '快照里有 worldClock，但 iso 不是公历 ISO（古历/架空历）—— 本插件无从对齐，故不给日期而不猜。' };
        }
        return { state: 'ok', why: '', clock: c, text: c.date + ' ' + c.time + '（' + c.weekday + '）' + (c.label ? (' · ' + c.label) : '') };
    }
    /* ---------------- 3) 历法可对齐性 ---------------- */
    function eraSection(wc, storyDate) {
        if (!wc || typeof wc.clockEra !== 'function') {
            return { state: 'absent', why: 'module-absent', storyEra: '', storyDate: '', text: '世界时钟内核不在装载面：判不了本插件这一侧是什么历法。' };
        }
        if (storyDate === null || storyDate === undefined || textOf(storyDate).trim() === '') {
            return { state: 'absent', why: 'story-date-not-supplied', storyEra: '', storyDate: '', text: '宿主没交本插件这一侧的日期：历法判不了（不是「两边历法不同」）。' };
        }
        var era = '';
        try { era = wc.clockEra(storyDate); }
        catch (e) { return { state: 'error', why: textOf(e && e.message), storyEra: '', storyDate: textOf(storyDate), text: '判历法时抛错：' + textOf(e && e.message) }; }
        return {
            state: 'ok', why: '', storyEra: textOf(era), storyDate: textOf(storyDate),
            text: textOf(era) === 'gregorian'
                ? ('本插件日期「' + textOf(storyDate) + '」是公历：可与世界钟按天对差')
                : ('本插件日期「' + textOf(storyDate) + '」不是公历形态：本插件无从把它与世界钟对齐（这不是错误，是让路的依据）')
        };
    }
    /* ---------------- 4) 双钟差 ---------------- */
    function diffSection(wc, clock, storyDate) {
        if (!wc || typeof wc.diffClocks !== 'function') {
            return { state: 'absent', why: 'module-absent', diff: null, text: '世界时钟内核不在装载面：算不出双钟差。' };
        }
        if (!clock || !clock.date) return { state: 'absent', why: 'world-date-absent', diff: null, text: '世界钟没有日期：差值是「无从比较」，不是「差 0 天」。' };
        if (storyDate === null || storyDate === undefined || textOf(storyDate).trim() === '') {
            return { state: 'absent', why: 'story-date-not-supplied', diff: null, text: '宿主没交本插件日期：算不出差几天（不是「同一天」）。' };
        }
        var d = null;
        try { d = wc.diffClocks(clock.date, storyDate); }
        catch (e) { return { state: 'error', why: textOf(e && e.message), diff: null, text: '算差值时抛错：' + textOf(e && e.message) }; }
        if (!d || d.comparable !== true) {
            var v = textOf(d && d.verdict);
            var why = v === 'incompatible-era' ? 'incompatible-era' : 'unparsable';
            return {
                state: 'empty', why: why, diff: d || null,
                text: v === 'incompatible-era'
                    ? '两侧历法形态不同（一侧古历一侧公历）：不硬比，这不是数据缺失。'
                    : '有一侧的日期解析不出年月日：不硬比。'
            };
        }
        var verdictText = d.verdict === 'same' ? '同一天'
            : (d.verdict === 'world-behind' ? ('世界钟落后本插件 ' + textOf(d.days) + ' 天')
                : ('世界钟领跑本插件 ' + textOf(Math.abs(Number(d.days) || 0)) + ' 天'));
        return { state: 'ok', why: '', diff: d, text: verdictText };
    }
    /* ---------------- 5) 归因一句话 ---------------- */
    function describeSection(wc, read) {
        if (!wc || typeof wc.describeRead !== 'function') {
            return { state: 'absent', why: 'module-absent', line: '', text: '世界时钟内核不在装载面：没有归因。' };
        }
        var line = '';
        try { line = wc.describeRead(read) || ''; }
        catch (e) { return { state: 'error', why: textOf(e && e.message), line: '', text: '生成归因时抛错：' + textOf(e && e.message) }; }
        if (!line) return { state: 'empty', why: 'no-line', line: '', text: '内核给了空归因（不是「没问题」）。' };
        return { state: 'ok', why: '', line: line, text: line };
    }
    /* ---------------- 导出（确定性：同一份读数两次逐字节相同） ---------------- */
    function exportText(v) {
        var lines = [];
        lines.push('世界时钟 · ' + (v.clock.clock ? (v.clock.clock.date + ' ' + v.clock.clock.time) : '未读到'));
        lines.push('桥：' + v.bridge.text);
        lines.push('世界钟：' + v.clock.text);
        lines.push('本插件历法：' + v.era.text);
        lines.push('双钟差：' + v.diff.text);
        lines.push('归因：' + (v.describe.line || '（没有归因）'));
        return lines.join('\n');
    }

    /* 差值的一行人话：verdict 的符号口径容易读反（days 为负＝世界钟在前），
     * 故这里只做措辞，不做计算 —— 计算归 diffClocks。 */
    function diffLabel(s) {
        var v = textOf(s && s.verdict);
        if (!v) return '(无)';
        if (v === 'same') return '同一天';
        if (v === 'world-behind') return '落后 ' + textOf(s.days) + ' 天';
        if (v === 'world-ahead') return '领跑 ' + textOf(Math.abs(Number(s.days) || 0)) + ' 天';
        return v;
    }

    function buildView(env) {
        var e = objOf(env) || {};
        var wc = wcOf();
        var win = winOf(e);
        var blockers = [];
        var warnings = [];

        var bridge = bridgeSection(wc, win);

        var read = null;
        if (wc && typeof wc.readWorldAxisSnapshot === 'function') {
            try { read = wc.readWorldAxisSnapshot({ win: win, reason: textOf(e.reason) || 'l30-ca2-page' }); }
            catch (err) { read = { ok: false, reason: 'thrown', source: null, snapshot: null }; }
        }
        var readFace = read ? faceOfReason(read.reason) : 'absent';
        var clock = clockSection(wc, read);
        var storyDate = (e.storyDate === undefined) ? null : e.storyDate;
        var era = eraSection(wc, storyDate);
        var clockDate = clock.clock ? clock.clock.date : null;
        var diff = diffSection(wc, clock.clock, storyDate);
        var describe = describeSection(wc, read);

        if (!wc) blockers.push('世界时钟内核不在装载面');
        if (bridge.state === 'absent') blockers.push('世界桥没挂上');
        if (bridge.state === 'error') blockers.push('探桥抛错');
        if (clock.state === 'error') blockers.push('世界钟解析抛错');
        if (readFace === 'error') blockers.push('拉取快照失败：' + textOf(read && read.reason));
        if (!read || read.ok !== true) blockers.push('没有可读快照：' + textOf(read && read.reason));
        if (storyDate === null) warnings.push('宿主没交本插件日期：历法与差值两栏按缺席报');
        if (clock.state === 'empty' && read && read.ok === true) warnings.push('快照里没有可用世界钟：这是对方历法形态，不是本插件读不到');

        var face;
        if (!wc || bridge.state === 'absent' || bridge.state === 'error' || clock.state === 'error' || readFace === 'error') face = (clock.state === 'error' || bridge.state === 'error' || readFace === 'error') ? 'error' : 'absent';
        else if (clock.state !== 'ok') face = 'empty';
        else face = 'ok';

        var sections = { bridge: bridge, clock: clock, era: era, diff: diff, describe: describe };
        var summary = {
            date: clock.clock ? clock.clock.date : '',
            time: clock.clock ? clock.clock.time : '',
            weekday: clock.clock ? clock.clock.weekday : '',
            dayIndex: clock.clock ? textOf(clock.clock.dayIndex) : '',
            bridgeReason: textOf(bridge.reason),
            storyEra: textOf(era.storyEra),
            verdict: textOf(diff.diff && diff.diff.verdict),
            days: (diff.diff && diff.diff.days !== null && diff.diff.days !== undefined) ? textOf(diff.diff.days) : ''
        };

        var text = '世界时钟 ' + (clock.clock ? (clock.clock.date + ' ' + clock.clock.time) : '未读到')
            + '：' + bridge.text
            + ' 双钟差 ' + (diff.state === 'ok' ? diff.text : diff.state)
            + '。' + (blockers.length ? ('待修：' + blockers.join('、') + '。') : '六项齐备。')
            + (warnings.length ? ('提醒：' + warnings.join('；') + '。') : '');

        var v = {
            face: face, reason: blockers.length ? 'blocked' : 'ok',
            summary: summary, sections: sections, blockers: blockers, warnings: warnings,
            text: text, exportText: exportText
        };
        v.exportText_ = exportText({ bridge: bridge, clock: clock, era: era, diff: diff, describe: describe });
        return v;
    }

    var PAGES = {
        Q38: {
            id: 'Q38',
            title: '世界时钟',
            plan: 'L30-CA2',
            engine: { global: 'LonShaWorldClockPage', part: 'buildView', file: 'world-clock-page.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到世界时钟（不是「今天没有日期」）。');
                var view = buildView(env);
                if (view.face !== 'ok') {
                    var f = view.face === 'error' ? 'error' : (view.face === 'empty' ? 'empty' : 'absent');
                    return kit.blank(f, this.title, view.text);
                }
                var s = view.sections;
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '世界日期', value: view.summary.date || '(无)' },
                        { label: '时刻', value: view.summary.time || '(无)' },
                        { label: '星期', value: view.summary.weekday || '(无)' },
                        { label: '天序', value: view.summary.dayIndex || '(无)' },
                        { label: '双钟差', value: diffLabel(view.summary) },
                        { label: '桥', value: view.summary.bridgeReason }
                    ],
                    sections: [
                        { kind: 'note', title: '桥在场态', text: s.bridge.text },
                        { kind: 'note', title: '世界钟读数', text: s.clock.text },
                        { kind: 'note', title: '本插件历法', text: s.era.text },
                        { kind: 'note', title: '双钟差', text: s.diff.text },
                        { kind: 'table', title: '桥的四个读数', columns: [{ key: 'label', label: '读数' }, { key: 'value', label: '值' }], rows: s.bridge.rows, emptyText: s.bridge.text },
                        { kind: 'note', title: '归因', text: s.describe.text }
                    ],
                    notes: view.text.split('\n'),
                    actions: [
                        { id: 'save-snapshot', label: '落盘这个世界钟读数' },
                        { id: 'save-export', label: '落盘世界时钟导出' }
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
                    return Promise.resolve(S.write(plugin, 'Q38', {
                        snapshot: {
                            at: Date.now(), date: view.summary.date, time: view.summary.time,
                            weekday: view.summary.weekday, verdict: view.summary.verdict, days: view.summary.days
                        }
                    })).then(function (w) {
                        return { ok: !!w.ok, persisted: !!w.persisted, date: view.summary.date, write: w };
                    });
                }
                if (actId === 'save-export') {
                    return Promise.resolve(S.write(plugin, 'Q38', {
                        export: { at: Date.now(), bytes: ex.length, date: view.summary.date }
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
        bridgeSection: bridgeSection,
        clockSection: clockSection,
        eraSection: eraSection,
        diffSection: diffSection,
        describeSection: describeSection,
        exportText: exportText,
        PAGES: PAGES
    });
});
