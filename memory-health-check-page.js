/* ============================================================
 * memory-health-check-page.js - L29-EA11 记忆体检
 *
 * 【治的欠债】健康看板（L26-X7）与体检桥（L22-X4）都在内核里算好了，
 *   玩家侧却只有一块只看得到四格的板：坏了哪条、悬空在哪、该点哪儿去修、
 *   上次体检是什么样 —— 一个字都没有。这一页把体检做成可读的一张单子。
 *
 * 【六件事】总评 / 损坏 / 悬空与重复 / 分项体检 / 处置与历史 / 导出。
 *
 * 【四条纪律】
 *   (1) 不重算：损坏与悬空从看板内核来，四项读数从体检桥来，页面不数第二遍。
 *   (2) 损坏优先于增长：库里有坏条目时，总评不许读成「长得挺快」。
 *   (3) 零读数不戴健康帽子：体检桥在「读数全缺」时会退回 healthy，本页不采信。
 *   (4) 坏的是数据不是代码：损坏/悬空作为体检**结果**列出并给处置入口，
 *       不进 blockers；blockers 只留「读数本身算不出来」。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaMemoryHealthCheckPage = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    var VERSION = '1.0.0-l29ea11';
    var MAX_ROWS = 40;
    var LEAK = /(\/home\/|node_modules|undefined|\[object Object\])/;
    var GRADE_LETTER = { healthy: 'A', warning: 'C', critical: 'D', unknown: 'B' };
    var BOARD_LABEL = { broken: '有损坏', growing: '增长过快', anomaly: '比基线还少', unknown: '没有基线', ok: '正常' };
    var LEVEL_LABEL = { ok: '正常', warning: '注意', critical: '需要处理', unknown: '无读数' };
    /* 处置入口：每一项都能点进去（页码是本文件里已交付的玩家页）。 */
    var FIX_ENTRY = {
        broken: { action: '打开「修复记忆」逐条处理损坏项', page: '' },
        dangling: { action: '打开「关系」清理悬空引用', page: '' },
        duplicates: { action: '打开「修复记忆」合并重复 id', page: '' },
        conflicts: { action: '打开「冲突调解」逐条点名裁决', page: 'Q26' },
        stale: { action: '打开「记忆编年史」按剧情钟看陈旧条目', page: 'Q24' },
        zeroConsumption: { action: '打开「图谱探索」找孤立节点', page: 'Q23' }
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
    function sourceOf(plugin) { return objOf(objOf(plugin && plugin.engine) && plugin.engine.health); }
    function boardKernelOf() { return globalOf('LonShaMemoryHealthBoard'); }
    function checkupKernelOf() { return globalOf('LonShaMemoryCheckup'); }
    function storeOf() { return globalOf('LonShaPlayerFacesStore'); }
    function atText(at) {
        var n = numOf(at);
        if (n === null) return '';
        try { return new Date(n).toISOString(); } catch (e) { return ''; }
    }
    function boardOf(src) {
        var K = boardKernelOf();
        if (!K || typeof K.board !== 'function') return { board: null, reason: 'kernel-absent' };
        var b = null;
        try {
            b = objOf(K.board({
                records: listOf(src.records),
                relations: listOf(src.relations),
                baseline: objOf(src.baseline) || null,
                growthRatio: numOf(src.growthRatio) === null ? undefined : numOf(src.growthRatio)
            }));
        } catch (e) { b = null; }
        if (!b) return { board: null, reason: 'board-failed' };
        return { board: b, reason: '' };
    }
    function checkupOf(src) {
        var K = checkupKernelOf();
        if (!K || typeof K.checkup !== 'function') return { checkup: null, note: '', reason: 'kernel-absent' };
        var c = null;
        try { c = objOf(K.checkup(objOf(src.readings) || {})); } catch (e) { c = null; }
        if (!c) return { checkup: null, note: '', reason: 'checkup-failed' };
        var note = '';
        try { note = typeof K.checkupNote === 'function' ? textOf(K.checkupNote(c)) : ''; } catch (e) { note = ''; }
        return { checkup: c, note: note, reason: '' };
    }
    function itemsOf(c) { return listOf(c && c.items); }
    function knownItems(c) { return itemsOf(c).filter(function (it) { return textOf(it.level) !== 'unknown'; }); }
    /* ---------------- 1) 总评 ---------------- */
    function gradeSection(src, got, chk) {
        if (!got.board) {
            return {
                face: 'absent', rows: [], verdict: got.reason, grade: '—', gradeLetter: '—',
                blockers: ['board-failed'], state: '', letter: '—',
                text: got.reason === 'kernel-absent'
                    ? '健康看板内核（LonShaMemoryHealthBoard）没装上：损坏与悬空不可测，不按「健康」给绿。'
                    : '看板抛错（多半是增长比 <= 1 这类入参问题）：四格读数不可测。'
            };
        }
        var b = got.board;
        var state = textOf(b.state) || 'unknown';
        var boardVerdict = state === 'broken' ? 'critical'
            : (state === 'anomaly' || state === 'growing') ? 'warning'
                : (state === 'unknown') ? 'unknown' : 'healthy';
        var c = chk.checkup;
        var known = knownItems(c).length;
        var chkVerdict = 'unknown';
        if (c) {
            var face = textOf(c.face);
            chkVerdict = (face === 'critical') ? 'critical'
                : (face === 'warning') ? 'warning'
                    : (known ? 'healthy' : 'unknown');
        }
        var order = { healthy: 0, warning: 1, critical: 2 };
        var verdict;
        if (boardVerdict === 'unknown' || chkVerdict === 'unknown') {
            verdict = (boardVerdict === 'critical' || chkVerdict === 'critical') ? 'critical'
                : (boardVerdict === 'warning' || chkVerdict === 'warning') ? 'warning' : 'unknown';
        } else {
            verdict = order[chkVerdict] > order[boardVerdict] ? chkVerdict : boardVerdict;
        }
        var rows = [
            { item: '看板状态', value: state, note: BOARD_LABEL[state] || '' },
            { item: '条数 / 基线', value: textOf(numOf(b.total) || 0) + ' / ' + (numOf(b.baseline) === null ? '无基线' : textOf(b.baseline)),
                note: numOf(b.growth) === null ? '没有基线就不谈增长' : ('增长 ' + textOf(b.growth) + ' 倍（阈值 ' + textOf(b.growthRatio) + '）') },
            { item: '损坏 / 悬空', value: textOf(listOf(b.broken).length) + ' / ' + textOf(listOf(b.dangling).length),
                note: '损坏优先于增长：有坏条目就不谈长得快' },
            { item: '分项读数', value: c ? (textOf(known) + ' / ' + textOf(itemsOf(c).length) + ' 项有数') : '不可测',
                note: chk.note || (c ? '' : '体检桥缺席') }
        ];
        var text = ('总评 ' + verdict + '（' + GRADE_LETTER[verdict] + '）：看板「' + (BOARD_LABEL[state] || state) + '」'
            + '，条数 ' + textOf(numOf(b.total) || 0) + '、损坏 ' + textOf(listOf(b.broken).length)
            + '、悬空 ' + textOf(listOf(b.dangling).length) + '。');
        if (state === 'broken') text += '库里有坏条目：这一页不把「长得快」放在「坏了」前面。';
        if (c && !known) text += '分项读数一项都没有：体检桥在零读数时会退回 healthy，本页不采信这顶帽子。';
        return {
            face: 'ok', rows: rows, verdict: verdict, gradeLetter: GRADE_LETTER[verdict], state: state,
            letter: GRADE_LETTER[verdict], blockers: [],
            boardAction: textOf(b.action), total: numOf(b.total), baseline: numOf(b.baseline),
            growth: numOf(b.growth), broken: listOf(b.broken).length, dangling: listOf(b.dangling).length,
            knownItems: known, text: text
        };
    }
    /* ---------------- 2) 损坏 ---------------- */
    function corruptionSection(b) {
        var rows = listOf(b && b.broken).slice(0, MAX_ROWS).map(function (x) {
            var it = objOf(x) || {};
            return {
                id: textOf(it.id) || '(无 id)',
                at: numOf(it.at) === null ? '' : textOf(it.at),
                why: textOf(it.why)
            };
        });
        var n = listOf(b && b.broken).length;
        return {
            face: 'ok', rows: rows, verdict: n ? 'broken' : 'clean', broken: n, blockers: [],
            text: n
                ? (textOf(n) + ' 条损坏：逐条列在这里，每一条都要人去修（缺 id、正文空、id 撞车）。')
                : '没有损坏条目（这是看板核数据后的 0，不是没查）。'
        };
    }
    /* ---------------- 3) 悬空与重复 ---------------- */
    function danglingSection(b, chk) {
        var rows = listOf(b && b.dangling).slice(0, MAX_ROWS).map(function (x) {
            var it = objOf(x) || {};
            return {
                from: textOf(it.from) || '(空)',
                to: textOf(it.to) || '(空)',
                note: textOf(it.kind) || textOf(it.why) || '端点不在记忆库里'
            };
        });
        var dn = listOf(b && b.dangling).length;
        var dupItem = itemsOf(chk && chk.checkup).filter(function (it) { return textOf(it.key) === 'duplicates'; })[0] || null;
        var dup = dupItem ? numOf(dupItem.value) : null;
        var outRows = rows.concat([
            { from: '重复 id', to: dup === null ? '无读数' : textOf(dup), note: '来自宿主读数（体检桥），本页不重算' }
        ]);
        return {
            face: 'ok', rows: outRows, verdict: (dn || dup) ? 'has-dangling' : 'clean',
            dangling: dn, duplicates: dup, blockers: [],
            text: (textOf(dn) + ' 条悬空引用、重复 id ' + (dup === null ? '无读数' : textOf(dup))
                + '：悬空是「指向已经不在的记忆」，重复是「同一 id 出现两次」。两者都要清理，但都不在本页修。')
        };
    }
    /* ---------------- 4) 分项体检 ---------------- */
    function itemsSection(chk) {
        var c = chk.checkup;
        if (!c) {
            return { face: 'absent', rows: [], verdict: 'kernel-absent', blockers: [], known: 0,
                text: '体检桥（LonShaMemoryCheckup）没装上：四项分读数不可测，不用 0 冒充。' };
        }
        var items = itemsOf(c);
        var rows = items.map(function (it) {
            var v = numOf(it.value);
            return {
                label: textOf(it.label),
                value: v === null ? '无读数' : textOf(v),
                level: LEVEL_LABEL[textOf(it.level)] || textOf(it.level),
                note: v === null ? '缺这一格：不按 0 算' : ''
            };
        });
        var known = knownItems(c).length;
        return {
            face: 'ok', rows: rows, verdict: textOf(c.face), blockers: [], known: known,
            note: chk.note,
            text: (known
                ? (textOf(known) + ' / ' + textOf(items.length) + ' 项有读数：' + (chk.note || '按阈值分档。'))
                : '四项读数一项都没有：读不出来就说读不出来，不判健康。')
        };
    }
    /* ---------------- 5) 处置与历史 ---------------- */
    function todoRows(src, grade, dg) {  // 四项读数一律取宿主给的 readings，不重算
        var readings = objOf(src.readings) || {};
        var list = [];
        function add(key, count, label) {
            if (!count) return;
            var e = FIX_ENTRY[key] || { action: '', page: '' };
            list.push({ item: label, count: count, action: e.action, page: e.page });
        }
        add('broken', numOf(grade.broken) || 0, '损坏条目');
        add('dangling', numOf(dg.dangling) || 0, '悬空引用');
        add('duplicates', numOf(dg.duplicates) || 0, '重复 id');
        add('conflicts', numOf(readings.conflicts) || 0, '冲突');
        add('stale', numOf(readings.stale) || 0, '过期');
        add('zeroConsumption', numOf(readings.zeroConsumption) || 0, '零消费');
        return list;
    }
    function actionSection(src, grade, dg, saved) {  // 历史来自 store，不在本页算
        var todos = todoRows(src, grade, dg);
        var hist = saved ? objOf(saved.checkup) : null;
        var rows = todos.map(function (t) {
            return { item: t.item, count: textOf(t.count), action: t.action + (t.page ? ('（' + t.page + '）') : '') };
        });
        var lastAt = hist ? numOf(hist.at) : null;
        var lastTotal = hist ? numOf(hist.total) : null;
        var lastBroken = hist ? numOf(hist.broken) : null;
        rows.push({
            item: '上次体检',
            count: lastAt === null ? '无' : '',
            action: lastAt === null ? '还没有历史：这一次落盘之后就有对比了' : (atText(lastAt) + '，评级 ' + textOf(hist.grade) + '，条数 ' + textOf(lastTotal))
        });
        var delta = (lastTotal === null || numOf(grade.total) === null) ? null : (numOf(grade.total) - lastTotal);
        var brokenDelta = (lastBroken === null) ? null : ((numOf(grade.broken) || 0) - lastBroken);
        rows.push({
            item: '与上次比',
            count: delta === null ? '无对比' : textOf(delta),
            action: delta === null
                ? '没有可比的历史（第一次体检或历史缺席）'
                : ('条数 ' + (delta >= 0 ? '+' : '') + textOf(delta) + '，损坏 ' + (brokenDelta >= 0 ? '+' : '') + textOf(brokenDelta) + ' 条')
        });
        return {
            face: 'ok', rows: rows, verdict: todos.length ? 'actionable' : 'nothing-to-do',
            todos: todos.length, blockers: [], history: lastAt !== null, delta: delta,
            text: todos.length
                ? (textOf(todos.length) + ' 类待办：每一条都带处置入口（本页只指路，不改数据）。')
                : '没有待办项：损坏、悬空、重复、冲突、过期、零消费都是 0（这是读到的 0，不是没读）。'
        };
    }
    /* ---------------- 6) 导出 ---------------- */
    function exportSection(src, parts) {
        var lines = [];
        lines.push('体检：' + textOf(parts.grade.text));
        lines.push('损坏：' + textOf(parts.corruption.text));
        lines.push('悬空：' + textOf(parts.dangling.text));
        lines.push('分项：' + textOf(parts.items.text));
        lines.push('处置：' + textOf(parts.action.text));
        listOf(parts.corruption.rows).forEach(function (r) {
            lines.push('  坏条 ' + r.id + '（' + (r.at || '?') + '）：' + r.why);
        });
        listOf(parts.dangling.rows).forEach(function (r) {
            lines.push('  悬空 ' + r.from + ' 到 ' + r.to + '：' + r.note);
        });
        /* 原文逐条落纸（前 10 条）：查漏靠它。 */
        listOf(src.records).slice(0, 10).forEach(function (r, i) {
            var it = objOf(r) || {};
            var text = it.content === undefined ? it.text : it.content;
            lines.push('  记忆 ' + textOf(i) + '：' + textOf(it.id) + '｜' + clip(text, 40));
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
        if (!src) return absentView('source-absent', '宿主没给记忆库读数（engine.health）：读不到记忆，不假装「健康」。');
        var got = boardOf(src);
        if (!got.board && got.reason === 'kernel-absent') {
            return absentView('kernel-absent', '健康看板内核（LonShaMemoryHealthBoard）没装上：损坏与悬空不可测，这一页不做。');
        }
        var chk = checkupOf(src);
        var S = storeOf();
        var saved = null;
        if (S && typeof S.read === 'function') {
            try { saved = objOf(S.read(plugin, 'Q29')); } catch (e) { saved = null; }
        }
        var grade = gradeSection(src, got, chk);
        var corruption = corruptionSection(got.board);
        var dangling = danglingSection(got.board, chk);
        var items = itemsSection(chk);
        var action = actionSection(src, grade, dangling, saved);
        var exp = exportSection(src, { grade: grade, corruption: corruption, dangling: dangling, items: items, action: action });
        var sections = { grade: grade, corruption: corruption, dangling: dangling, items: items, action: action, export: exp };
        var blockers = [];
        Object.keys(sections).forEach(function (key) {
            listOf(sections[key].blockers).forEach(function (b) { if (blockers.indexOf(b) === -1) blockers.push(b); });
        });
        var summary = {
            version: VERSION,
            grade: grade.verdict,
            gradeLetter: grade.gradeLetter,
            state: grade.state,
            total: grade.total === undefined ? null : grade.total,
            broken: grade.broken === undefined ? null : grade.broken,
            dangling: grade.dangling === undefined ? null : grade.dangling,
            duplicates: dangling.duplicates === undefined ? null : dangling.duplicates,
            todos: action.todos === undefined ? null : action.todos,
            history: !!action.history,
            blockers: blockers
        };
        return {
            face: blockers.length ? 'error' : 'ok',
            reason: blockers.length ? 'blocked' : 'ok',
            sections: sections, summary: summary,
            text: ('体检 ' + textOf(summary.grade) + '（' + textOf(summary.gradeLetter) + '）；条数 '
                + (summary.total === null ? '不可测' : textOf(summary.total)) + '、损坏 '
                + (summary.broken === null ? '不可测' : textOf(summary.broken)) + '、悬空 '
                + (summary.dangling === null ? '不可测' : textOf(summary.dangling)) + '、重复 '
                + (summary.duplicates === null ? '无读数' : textOf(summary.duplicates)) + '；待办 '
                + (summary.todos === null ? '不可测' : textOf(summary.todos)) + ' 类。'
                + (blockers.length ? ('待修：' + blockers.join('、') + '。') : '六项齐备。'))
        };
    }
    var PAGES = {
        Q29: {
            id: 'Q29',
            title: '记忆体检',
            plan: 'L29-EA11',
            engine: { global: 'LonShaMemoryHealthCheckPage', part: 'buildView', file: 'memory-health-check-page.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到记忆库（不是「健康」）。');
                var view = buildView(env.plugin);
                if (view.face !== 'ok') return kit.blank(view.face === 'error' ? 'error' : 'absent', this.title, view.text);
                var s = view.sections;
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '评级', value: view.summary.gradeLetter },
                        { label: '条数', value: view.summary.total === null ? '?' : view.summary.total },
                        { label: '损坏', value: view.summary.broken === null ? '?' : view.summary.broken },
                        { label: '悬空', value: view.summary.dangling === null ? '?' : view.summary.dangling },
                        { label: '重复', value: view.summary.duplicates === null ? '无读数' : view.summary.duplicates },
                        { label: '待办', value: view.summary.todos === null ? '?' : view.summary.todos }
                    ],
                    sections: [
                        { kind: 'table', title: '总评', columns: [{ key: 'item', label: '项' }, { key: 'value', label: '值' }, { key: 'note', label: '说明' }], rows: s.grade.rows, emptyText: s.grade.text },
                        { kind: 'table', title: '损坏', columns: [{ key: 'id', label: '条目' }, { key: 'at', label: '位置' }, { key: 'why', label: '原因' }], rows: s.corruption.rows, emptyText: s.corruption.text },
                        { kind: 'table', title: '悬空与重复', columns: [{ key: 'from', label: '起点' }, { key: 'to', label: '终点' }, { key: 'note', label: '说明' }], rows: s.dangling.rows, emptyText: s.dangling.text },
                        { kind: 'table', title: '分项体检', columns: [{ key: 'label', label: '项' }, { key: 'value', label: '读数' }, { key: 'level', label: '档' }, { key: 'note', label: '说明' }], rows: s.items.rows, emptyText: s.items.text },
                        { kind: 'table', title: '处置与历史', columns: [{ key: 'item', label: '项' }, { key: 'count', label: '数量' }, { key: 'action', label: '处置 / 历史' }], rows: s.action.rows, emptyText: s.action.text },
                        { kind: 'table', title: '导出', columns: [{ key: 'line', label: '行' }, { key: 'text', label: '内容' }], rows: s.export.rows, emptyText: s.export.text }
                    ],
                    notes: view.text.split('\n'),
                    actions: [
                        { id: 'save-checkup', label: '落盘本次体检读数' },
                        { id: 'save-export', label: '落盘体检导出' }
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
                if (actId === 'save-checkup') {
                    if (view.summary.blockers.length) {
                        return Promise.resolve({ ok: false, persisted: false, reason: 'blocked', blockers: view.summary.blockers });
                    }
                    return Promise.resolve(S.write(plugin, 'Q29', {
                        checkup: {
                            at: Date.now(), grade: view.summary.grade, state: view.summary.state,
                            total: view.summary.total, broken: view.summary.broken,
                            dangling: view.summary.dangling, duplicates: view.summary.duplicates,
                            todos: view.summary.todos
                        }
                    })).then(function (w) {
                        return { ok: !!w.ok, persisted: !!w.persisted, grade: view.summary.grade, write: w };
                    });
                }
                if (actId === 'save-export') {
                    var ex = view.sections.export;
                    if (ex.verdict !== 'exported') return Promise.resolve({ ok: false, persisted: false, reason: ex.verdict });
                    return Promise.resolve(S.write(plugin, 'Q29', {
                        export: { at: Date.now(), bytes: ex.bytes, grade: view.summary.grade }
                    })).then(function (w) {
                        return { ok: !!w.ok, persisted: !!w.persisted, bytes: ex.bytes, write: w };
                    });
                }
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };
    return Object.freeze({
        VERSION: VERSION,
        buildView: buildView,
        gradeSection: gradeSection,
        corruptionSection: corruptionSection,
        danglingSection: danglingSection,
        itemsSection: itemsSection,
        actionSection: actionSection,
        exportSection: exportSection,
        PAGES: PAGES
    });
});