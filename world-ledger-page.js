/* ============================================================
 * world-ledger-page.js - L30-CA3 世界账簿（玩家面）
 *
 * 【治的欠债】world-ledger-reader.js（419 行）把五件事算得很细：
 *   账本九节的形状摘要、**不可观测缺口**（WorldAxis 只外供显式标记的暗流）、
 *   舆情三分（canon / forum / sandbox + claim 强度）、人物位置对读、权威事实对读。
 *   但这五件只被推演侧诊断面与生成流水线读，**玩家一个都看不见**：
 *   他的世界里有多少暗流从一开始就没被交给他、推演侧记的「崔莺莺在城南车站」
 *   与本插件记的「在邮局」哪个才算数 —— 这些正是剧情会崩的地方。
 *
 * 【六件事 + 落盘】
 *   ① 账本形状（summarizeLedger：九节各自 present / kind / count）
 *   ② 不可观测缺口（visibilityGap：no-filter / complete / gapped / full）
 *   ③ 舆情三分（opinionStrength：canon / forum / sandbox + verified / rumor / unknown）
 *   ④ 人物对读（diffPeople：对上几个 / 位置不一致 / 只在一边）
 *   ⑤ 事实对读（diffFacts：共有 / 只在推演侧 / 只在本插件）
 *   ⑥ 落盘（快照 / 导出）
 *
 * 【四条纪律】
 *   (1) 一律走内核：形状、缺口、舆情、两处对读全部调 world-ledger-reader，
 *       页面只做措辞，不自算第二套缺口率。
 *   (2) **no-filter 与 complete 必须分开**：「上游没告诉我有没有缺口」与
 *       「上游告诉我没缺口」信息量完全不同，压成一态等于伪造一个「没有缺口」。
 *   (3) 「没给」不等于「没有」：宿主没交本地人物表 / 本地事实键时，对读一栏报
 *       absent 并点名缺哪一件，绝不报成「两边完全一致」。
 *   (4) 缺口率分母用「外供 + 未标记」，与内核同口径；页面不重算。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaWorldLedgerPage = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    var VERSION = '1.0.0-l30ca3';
    var LEAK = /(\/home\/|node_modules|\[object Object\])/;
    var MAX_ROWS = 24;

    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v == null ? '' : String(v); }
    /* 内核与存储一律字面量读（B4 只认源码里的真读）。 */
    function wlOf() {
        try {
            if (typeof globalThis !== 'undefined' && globalThis.LonShaWorldLedgerReader) return globalThis.LonShaWorldLedgerReader;
            if (typeof window !== 'undefined' && window.LonShaWorldLedgerReader) return window.LonShaWorldLedgerReader;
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
    function winOf(env) {
        var w = objOf(env && env.win);
        if (w) return w;
        return (typeof globalThis !== 'undefined') ? globalThis : null;
    }

    /* ---------------- 1) 账本形状 ---------------- */
    function shapeSection(wl, ledger) {
        if (!wl || typeof wl.summarizeLedger !== 'function') {
            return { state: 'absent', why: 'module-absent', rows: [], present: 0, empty: 0, missing: 0, text: '世界账簿内核不在装载面：九节形状读不到。' };
        }
        if (!ledger || ledger.ok !== true) {
            return { state: 'empty', why: textOf(ledger && ledger.reason) || 'no-snapshot', rows: [], present: 0, empty: 0, missing: 0, text: '没有可读快照，所以没有账本形状（不是「账本是空的」）。' };
        }
        var keys = listOf(wl.LEDGER_SECTIONS);
        var shape = {};
        try { shape = wl.summarizeLedger(ledger.snapshot) || {}; }
        catch (e) { return { state: 'error', why: textOf(e && e.message), rows: [], present: 0, empty: 0, missing: 0, text: '读形状时抛错：' + textOf(e && e.message) }; }
        var rows = keys.slice(0, MAX_ROWS).map(function (k) {
            var s = objOf(shape[k]) || {};
            return {
                section: k,
                kind: textOf(s.kind) || 'absent',
                count: textOf(s.count || 0),
                present: s.present ? '有' : '无'
            };
        });
        var present = rows.filter(function (r) { return r.present === '有'; }).length;
        var empty = rows.filter(function (r) { return r.kind === 'empty'; }).length;
        var missing = keys.length - present;
        return {
            state: present > 0 ? 'ok' : 'empty', why: present > 0 ? '' : 'all-sections-absent', rows: rows,
            present: present, empty: empty, missing: missing,
            text: present > 0
                ? ('九节里 ' + textOf(present) + ' 节在场（其中 ' + textOf(empty) + ' 节明确是空的），' + textOf(missing) + ' 节上游没给')
                : '九节全都不在场：上游这一版没外供账本（不是「世界是空的」）'
        };
    }
    /* ---------------- 2) 不可观测缺口 ---------------- */
    function gapSection(wl, ledger) {
        if (!wl || typeof wl.visibilityGap !== 'function') {
            return { state: 'absent', why: 'module-absent', gap: null, text: '世界账簿内核不在装载面：缺口读不到。' };
        }
        if (!ledger || ledger.ok !== true) {
            return { state: 'empty', why: textOf(ledger && ledger.reason) || 'no-snapshot', gap: null, text: '没有快照：缺口不可知（与「没有缺口」不同）。' };
        }
        var g = null;
        try { g = wl.visibilityGap(ledger.snapshot) || {}; }
        catch (e) { return { state: 'error', why: textOf(e && e.message), gap: null, text: '读缺口时抛错：' + textOf(e && e.message) }; }
        var v = textOf(g.verdict);
        var t;
        if (v === 'no-filter') t = '上游没有 filter 块：**缺口不可知**（这不是「没有缺口」）。';
        else if (v === 'complete') t = '上游明确告诉我：没有未外供的暗流。';
        else if (v === 'full') t = '上游全量放行（includeHidden 开着）：不存在不可观测缺口。';
        else if (v === 'gapped') t = '有 ' + textOf(g.notMarkedCount) + ' 条暗流未被外供（外供 ' + textOf(g.exported) + ' 条，缺口率 ' + textOf(g.gapRatio) + '）。';
        else t = '缺口读数认不出：' + v;
        var rows = listOf(g.notMarked).slice(0, MAX_ROWS).map(function (x) { return { name: textOf(x) }; });
        return {
            state: v === 'no-filter' ? 'empty' : 'ok', why: v === 'no-filter' ? 'no-filter' : '', gap: g, rows: rows,
            text: t,
            truncated: g.truncated === true,
            presumeUnknown: textOf(g.presumeUnknown)
        };
    }
    /* ---------------- 3) 舆情三分 ---------------- */
    function opinionSection(wl, ledger) {
        if (!wl || typeof wl.opinionStrength !== 'function') {
            return { state: 'absent', why: 'module-absent', opinion: null, rows: [], text: '世界账簿内核不在装载面：舆情强度读不到。' };
        }
        if (!ledger || ledger.ok !== true) {
            return { state: 'empty', why: textOf(ledger && ledger.reason) || 'no-snapshot', opinion: null, rows: [], text: '没有快照：舆情三分读不到（不是「没有任何舆情」）。' };
        }
        var o = null;
        try { o = wl.opinionStrength(ledger.snapshot) || {}; }
        catch (e) { return { state: 'error', why: textOf(e && e.message), opinion: null, rows: [], text: '读舆情时抛错：' + textOf(e && e.message) }; }
        if (!o.present) return { state: 'empty', why: 'opinion-absent', opinion: o, rows: [], text: '快照里没有 opinion 块：上游这一版没外供舆情（不是「没有舆情」）。' };
        var rows = [
            { kind: '已核实新闻(canon)', count: textOf(o.canon), strength: '可当事实引用' },
            { kind: '论坛传闻(forum)', count: textOf(o.forum), strength: '不可当事实' },
            { kind: '闲逛(sandbox/NON-CANON)', count: textOf(o.sandbox), strength: '不进正史' },
            { kind: 'claim=已核实', count: textOf(o.verified), strength: '强' },
            { kind: 'claim=待核实', count: textOf(o.rumor), strength: '弱' },
            { kind: 'claim=没写', count: textOf(o.unknown), strength: '强度未知（与「知道是传闻」不同）' }
        ];
        var total = Number(o.canon || 0) + Number(o.forum || 0) + Number(o.sandbox || 0);
        return {
            state: total > 0 ? 'ok' : 'empty', why: total > 0 ? '' : 'no-opinion-rows', opinion: o, rows: rows,
            text: total > 0
                ? ('三档共 ' + textOf(total) + ' 条：canon ' + textOf(o.canon) + ' / forum ' + textOf(o.forum) + ' / sandbox ' + textOf(o.sandbox)
                    + '；强度 已核实 ' + textOf(o.verified) + ' / 待核实 ' + textOf(o.rumor) + ' / 没写 ' + textOf(o.unknown))
                : '三档都空：上游明确说没有舆情（与读不到不同）'
        };
    }
    /* ---------------- 4) 人物对读 ---------------- */
    function peopleSection(wl, ledger, localMap) {
        if (!wl || typeof wl.diffPeople !== 'function') {
            return { state: 'absent', why: 'module-absent', diff: null, rows: [], text: '世界账簿内核不在装载面：人物对读做不了。' };
        }
        if (!ledger || ledger.ok !== true) {
            return { state: 'empty', why: textOf(ledger && ledger.reason) || 'no-snapshot', diff: null, rows: [], text: '没有快照：人物对读做不了（不是「人物都在原地」）。' };
        }
        var local = objOf(localMap);
        if (local === null) {
            return { state: 'absent', why: 'local-map-not-supplied', diff: null, rows: [], text: '宿主没交本插件的人物位置表：对读做不了（不是「两边完全一致」）。' };
        }
        var d = null;
        try { d = wl.diffPeople(ledger.snapshot, local) || {}; }
        catch (e) { return { state: 'error', why: textOf(e && e.message), diff: null, rows: [], text: '对读时抛错：' + textOf(e && e.message) }; }
        if (!d.hasWorld && !d.hasLocal) {
            return { state: 'empty', why: 'both-sides-empty', diff: d, rows: [], text: '两边都还没人物表：无从对读（不是「全都对上了」）。' };
        }
        var rows = [];
        listOf(d.mismatched).slice(0, MAX_ROWS).forEach(function (m) {
            var o = objOf(m) || {};
            rows.push({ name: textOf(o.name), world: textOf(o.world), local: textOf(o.local), verdict: '位置不一致' });
        });
        listOf(d.worldOnly).slice(0, MAX_ROWS).forEach(function (n) { rows.push({ name: textOf(n), world: '有', local: '无', verdict: '只在推演侧' }); });
        listOf(d.localOnly).slice(0, MAX_ROWS).forEach(function (n) { rows.push({ name: textOf(n), world: '无', local: '有', verdict: '只在本插件' }); });
        var mism = listOf(d.mismatched).length;
        return {
            state: rows.length ? 'ok' : 'empty', why: rows.length ? '' : 'all-matched', diff: d, rows: rows,
            text: rows.length
                ? ('对上 ' + textOf(d.matched) + ' 人；不一致 ' + textOf(mism) + ' 人，只在推演侧 ' + textOf(listOf(d.worldOnly).length) + '，只在本插件 ' + textOf(listOf(d.localOnly).length))
                : ('两边人物表完全对得上（' + textOf(d.matched) + ' 人位置一致）：这不是「对读失败」')
        };
    }
    /* ---------------- 5) 事实对读 ---------------- */
    function factsSection(wl, ledger, localKeys) {
        if (!wl || typeof wl.diffFacts !== 'function') {
            return { state: 'absent', why: 'module-absent', diff: null, rows: [], text: '世界账簿内核不在装载面：事实对读做不了。' };
        }
        if (!ledger || ledger.ok !== true) {
            return { state: 'empty', why: textOf(ledger && ledger.reason) || 'no-snapshot', diff: null, rows: [], text: '没有快照：事实对读做不了。' };
        }
        if (localKeys === null) {
            return { state: 'absent', why: 'local-keys-not-supplied', diff: null, rows: [], text: '宿主没交本插件的事实键：对读做不了（不是「两边事实一致」）。' };
        }
        var d = null;
        try { d = wl.diffFacts(ledger.snapshot, localKeys) || {}; }
        catch (e) { return { state: 'error', why: textOf(e && e.message), diff: null, rows: [], text: '对读时抛错：' + textOf(e && e.message) }; }
        if (!d.hasWorld && !d.hasLocal) {
            return { state: 'empty', why: 'both-sides-empty', diff: d, rows: [], text: '两边都还没有事实表：无从对读。' };
        }
        var rows = [];
        listOf(d.worldOnly).forEach(function (k) { rows.push({ key: textOf(k), side: '只在推演侧（已结算，但本插件不知道）' }); });
        listOf(d.localOnly).forEach(function (k) { rows.push({ key: textOf(k), side: '只在本插件（推演侧没结算）' }); });
        return {
            state: rows.length ? 'ok' : 'empty', why: rows.length ? '' : 'all-shared', diff: d, rows: rows,
            text: rows.length
                ? ('共有 ' + textOf(d.shared) + ' 条；推演侧独有 ' + textOf(d.worldOnlyTotal || listOf(d.worldOnly).length)
                    + ' 条，本插件独有 ' + textOf(d.localOnlyTotal || listOf(d.localOnly).length) + ' 条')
                : ('两侧事实键完全一致（' + textOf(d.shared) + ' 条）：这不是「没读到」')
        };
    }
    /* ---------------- 导出 ---------------- */
    function exportText(v) {
        var lines = [];
        lines.push('世界账簿 · ' + (v.shape.state === 'ok' ? '有读数' : v.shape.state));
        lines.push('形状：' + v.shape.text);
        v.shape.rows.forEach(function (r) { lines.push('  ' + r.section + ' = ' + r.kind + '（' + r.count + ' 条）'); });
        lines.push('缺口：' + v.gap.text);
        lines.push('舆情：' + v.opinion.text);
        lines.push('人物：' + v.people.text);
        lines.push('事实：' + v.facts.text);
        return lines.join('\n');
    }

    function buildView(env) {
        var e = objOf(env) || {};
        var wl = wlOf();
        var win = winOf(e);
        var blockers = [];
        var warnings = [];

        var ledger = null;
        if (wl && typeof wl.readLedger === 'function') {
            try { ledger = wl.readLedger({ win: win, reason: textOf(e.reason) || 'l30-ca3-page' }); }
            catch (err) { ledger = { ok: false, reason: 'thrown' }; }
        }
        if (!ledger || ledger.ok !== true) {
            var r = textOf(ledger && ledger.reason);
            blockers.push('读不到世界账本：' + (r || 'no-reader'));
        }
        var shape = shapeSection(wl, ledger);
        var gap = gapSection(wl, ledger);
        var opinion = opinionSection(wl, ledger);
        var localPeople = (e.localPeople === undefined) ? null : objOf(e.localPeople);
        var localFacts = (e.localFacts === undefined) ? null : listOf(e.localFacts);
        var people = peopleSection(wl, ledger, localPeople);
        var facts = factsSection(wl, ledger, localFacts);

        if (!wl) blockers.push('世界账簿内核不在装载面');
        if (localPeople === null) warnings.push('宿主没交本插件人物位置表：人物对读按缺席报');
        if (localFacts === null) warnings.push('宿主没交本插件事实键：事实对读按缺席报');
        if (gap.state === 'empty' && gap.why === 'no-filter') warnings.push('上游无 filter 块：缺口不可知，不要当成「没有缺口」');

        var face;
        if (!wl || (shape.state === 'error' || gap.state === 'error' || opinion.state === 'error' || people.state === 'error' || facts.state === 'error')) face = 'error';
        else if (!ledger || ledger.ok !== true) face = textOf(ledger && ledger.reason) === 'thrown' ? 'error' : 'absent';
        else face = 'ok';

        var summary = {
            sectionsPresent: textOf(shape.present),
            sectionsMissing: textOf(shape.missing),
            gapVerdict: textOf(gap.gap && gap.gap.verdict),
            gapCount: textOf(gap.gap && gap.gap.notMarkedCount),
            opinionTotal: textOf(opinion.opinion ? (Number(opinion.opinion.canon || 0) + Number(opinion.opinion.forum || 0) + Number(opinion.opinion.sandbox || 0)) : ''),
            peopleMismatch: textOf(people.diff ? listOf(people.diff.mismatched).length : ''),
            factsWorldOnly: textOf(facts.diff ? (facts.diff.worldOnlyTotal || 0) : '')
        };

        var text = '世界账簿 ' + (ledger && ledger.ok ? '已读到' : '未读到')
            + '：九节在场 ' + summary.sectionsPresent + ' / ' + textOf(listOf(wl && wl.LEDGER_SECTIONS).length || 0)
            + '；缺口 ' + (summary.gapVerdict || gap.state)
            + '；舆情 ' + summary.opinionTotal + ' 条'
            + '；人物不一致 ' + summary.peopleMismatch + ' 人。'
            + (blockers.length ? ('待修：' + blockers.join('、') + '。') : '六项齐备。')
            + (warnings.length ? ('提醒：' + warnings.join('；') + '。') : '');

        var v = {
            face: face, reason: blockers.length ? 'blocked' : 'ok',
            summary: summary,
            sections: { shape: shape, gap: gap, opinion: opinion, people: people, facts: facts },
            blockers: blockers, warnings: warnings, text: text, exportText: exportText
        };
        v.exportText_ = exportText(v.sections);
        return v;
    }

    var PAGES = {
        Q39: {
            id: 'Q39',
            title: '世界账簿',
            plan: 'L30-CA3',
            engine: { global: 'LonShaWorldLedgerPage', part: 'buildView', file: 'world-ledger-page.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到世界账簿（不是「世界是空的」）。');
                var view = buildView(env);
                if (view.face !== 'ok') return kit.blank(view.face === 'error' ? 'error' : (view.face === 'empty' ? 'empty' : 'absent'), this.title, view.text);
                var s = view.sections;
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '账本节数', value: view.summary.sectionsPresent + ' / ' + textOf((s.shape.rows || []).length) },
                        { label: '缺口', value: view.summary.gapVerdict || '(不可知)' },
                        { label: '未外供暗流', value: view.summary.gapCount || '0' },
                        { label: '舆情条数', value: view.summary.opinionTotal || '0' },
                        { label: '人物不一致', value: view.summary.peopleMismatch || '0' },
                        { label: '推演侧独有事实', value: view.summary.factsWorldOnly || '0' }
                    ],
                    sections: [
                        { kind: 'note', title: '缺口（不可观测）', text: s.gap.text },
                        { kind: 'table', title: '九节形状', columns: [{ key: 'section', label: '节' }, { key: 'kind', label: '形态' }, { key: 'count', label: '条数' }, { key: 'present', label: '在场' }], rows: s.shape.rows, emptyText: s.shape.text },
                        { kind: 'table', title: '舆情三分与强度', columns: [{ key: 'kind', label: '档' }, { key: 'count', label: '条' }, { key: 'strength', label: '能不能当事实' }], rows: s.opinion.rows, emptyText: s.opinion.text },
                        { kind: 'note', title: '人物对读', text: s.people.text },
                        { kind: 'table', title: '人物差异', columns: [{ key: 'name', label: '人' }, { key: 'world', label: '推演侧' }, { key: 'local', label: '本插件' }, { key: 'verdict', label: '判定' }], rows: s.people.rows, emptyText: s.people.text },
                        { kind: 'table', title: '事实差异', columns: [{ key: 'key', label: '事实键' }, { key: 'side', label: '只有哪一边' }], rows: s.facts.rows, emptyText: s.facts.text }
                    ],
                    notes: view.text.split('\n'),
                    actions: [
                        { id: 'save-snapshot', label: '落盘这份账簿读数' },
                        { id: 'save-export', label: '落盘账簿导出' }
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
                    return Promise.resolve(S.write(plugin, 'Q39', {
                        snapshot: {
                            at: Date.now(),
                            sectionsPresent: Number(view.summary.sectionsPresent) || 0,
                            gapVerdict: view.summary.gapVerdict,
                            gapCount: Number(view.summary.gapCount) || 0,
                            opinionTotal: Number(view.summary.opinionTotal) || 0,
                            peopleMismatch: Number(view.summary.peopleMismatch) || 0
                        }
                    })).then(function (w) { return { ok: !!w.ok, persisted: !!w.persisted, write: w }; });
                }
                if (actId === 'save-export') {
                    return Promise.resolve(S.write(plugin, 'Q39', {
                        export: { at: Date.now(), bytes: ex.length, gapVerdict: view.summary.gapVerdict }
                    })).then(function (w) { return { ok: !!w.ok, persisted: !!w.persisted, bytes: ex.length, write: w }; });
                }
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };

    return Object.freeze({
        VERSION: VERSION,
        buildView: buildView,
        shapeSection: shapeSection,
        gapSection: gapSection,
        opinionSection: opinionSection,
        peopleSection: peopleSection,
        factsSection: factsSection,
        exportText: exportText,
        PAGES: PAGES
    });
});