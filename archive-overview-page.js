/* ============================================================
 * archive-overview-page.js - L29-EA13 多档案总览
 *
 * 【治的欠债】存档体检（v3.261.0）能对**一份**载荷做活/可清理/保留三分判定，
 *   但玩家手里往往有好几份档（主线、支线、旧导入），谁大谁小、哪份脏、哪份最近动过、
 *   两份之间差哪些键 —— 没有任何一面回答。这一页把多档摆在一起看。
 *
 * 【五件事 + 导出】清单与体积 / 体检 / 最近变化 / 对比 / 清理候选 / 导出。
 *
 * 【四条纪律】
 *   (1) 一律走内核：每份档都调 archive-audit 的 classifyArchive，页面不自己数键、不自己量字节。
 *   (2) 契约缺席不许出清理候选：内核已保证「没有契约时全是 retained」，本页把这条红出来。
 *   (3) 判不了的单列：载荷畸形、契约不可读各自点名，不并进「没问题」。
 *   (4) 本页只列候选，不删任何键：删除是另一件事（且必须人点名）。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaArchiveOverviewPage = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    var VERSION = '1.0.0-l29ea13';
    var MAX_ROWS = 40;
    var LEAK = /(\/home\/|node_modules|undefined|\[object Object\])/;
    var GROUP_LABEL = { ledger: '账本', state: '状态', config: '配置', other: '其他' };
    var HEALTH_LABEL = { healthy: '干净', cleanup: '有可清理', retained: '有判不了的', invalid: '判不了' };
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
    function sourceOf(plugin) { return objOf(objOf(plugin && plugin.engine) && plugin.engine.archives); }
    function kernelOf() { return globalOf('LonShaArchiveAudit'); }
    function storeOf() { return globalOf('LonShaPlayerFacesStore'); }
    function atText(at) {
        var n = numOf(at);
        if (n === null) return '';
        try { return new Date(n).toISOString(); } catch (e) { return ''; }
    }
    /* 每份档跑一次内核，得到全页共用的一份读数（不重复分类）。 */
    function auditsOf(src, K) {
        return listOf(src.archives).map(function (a, i) {
            var it = objOf(a) || {};
            var contract = null;
            try { contract = K.inspectArchiveContract(it.activeKeys); } catch (e) { contract = null; }
            /* 数组契约在 classifyArchive 里是合法形态（全部归 ledger），但 inspectArchiveContract
             * 对数组一律回 'unreadable' —— 这里按分类器的口径判，不能把数组契约误报成不可读。 */
            var contractState = (it.activeKeys == null) ? 'absent'
                : (Array.isArray(it.activeKeys) || typeof it.activeKeys === 'string') ? 'ok'
                : (contract === 'unreadable') ? 'unusable' : 'ok';
            var res = null;
            try { res = objOf(K.classifyArchive(it.payload, it.activeKeys)); } catch (e) { res = null; }
            /* 判不了的档（ok=false）不拿内核的 0 当读数：0 是「查了没有」，判不了是「没查成」。 */
            var stats = (res && res.ok) ? objOf(res.stats) : null;
            return {
                id: textOf(it.id),
                name: textOf(it.name) || textOf(it.id) || ('档 ' + textOf(i)),
                updatedAt: numOf(it.updatedAt),
                contractState: contractState,
                ok: !!(res && res.ok),
                reason: res ? textOf(res.reason) : '无法分类',
                stats: stats,
                keys: stats ? (numOf(objOf(stats.total).count) || 0) : null,
                bytes: stats ? (numOf(objOf(stats.total).bytes) || 0) : null,
                active: stats ? (numOf(objOf(stats.active).count) || 0) : null,
                cleanup: stats ? (numOf(objOf(stats.cleanup).count) || 0) : null,
                retained: stats ? (numOf(objOf(stats.retained).count) || 0) : null,
                entries: res ? listOf(res.entries) : []
            };
        });
    }
    /* ---------------- 1) 清单与体积 ---------------- */
    function listSection(src, audits) {
        if (!audits.length) {
            return {
                face: 'empty', rows: [], verdict: 'no-archive', blockers: [],
                count: 0, keys: 0, bytes: 0, biggest: '',
                text: '一份档案都没有：这不是「都很干净」，是没有可看的档。'
            };
        }
        var rows = audits.map(function (a) {
            return {
                name: a.name,
                id: a.id || '(无 id)',
                keys: a.keys === null ? '判不了' : textOf(a.keys),
                bytes: a.bytes === null ? '判不了' : textOf(a.bytes),
                updated: atText(a.updatedAt) || '(无时间)'
            };
        });
        var keys = 0, bytes = 0, biggest = '', bigBytes = -1;
        audits.forEach(function (a) {
            if (a.keys !== null) keys += a.keys;
            if (a.bytes !== null) bytes += a.bytes;
            if (a.bytes !== null && a.bytes > bigBytes) { bigBytes = a.bytes; biggest = a.name; }
        });
        return {
            face: 'ok', rows: rows, verdict: 'listed', blockers: [],
            count: audits.length, keys: keys, bytes: bytes, biggest: biggest,
            text: (textOf(audits.length) + ' 份档，共 ' + textOf(keys) + ' 键 / ' + textOf(bytes) + ' 字节；'
                + '体积最大的是「' + biggest + '」。体积按内核序列化后 UTF-8 计，判不了的档不进合计。')
        };
    }
    /* ---------------- 2) 体检 ---------------- */
    function healthSection(audits) {
        var blockers = [];
        var rows = audits.map(function (a) {
            var state = !a.ok ? 'invalid'
                : ((a.retained || 0) > 0 ? 'retained' : ((a.cleanup || 0) > 0 ? 'cleanup' : 'healthy'));
            var note = '';
            if (a.contractState === 'absent') { note = '没有契约：全部键都判不了，也不出清理候选'; if (blockers.indexOf('contract-absent') < 0) blockers.push('contract-absent'); }
            else if (a.contractState === 'unusable') { note = '契约不可读（不是数组也不是键组表）'; if (blockers.indexOf('contract-unusable') < 0) blockers.push('contract-unusable'); }
            else if (!a.ok) { note = a.reason || '载荷畸形'; if (blockers.indexOf('archive-invalid') < 0) blockers.push('archive-invalid'); }
            return {
                name: a.name,
                state: HEALTH_LABEL[state] || state,
                active: a.active === null ? '判不了' : textOf(a.active),
                cleanup: a.cleanup === null ? '判不了' : textOf(a.cleanup),
                retained: a.retained === null ? '判不了' : textOf(a.retained),
                note: note
            };
        });
        return {
            face: blockers.length ? 'error' : 'ok', rows: rows,
            verdict: blockers.length ? 'needs-attention' : 'measured', blockers: blockers,
            text: blockers.length
                ? ('体检有待修：' + blockers.join('、') + '。契约缺席/不可读时，内核一份清理候选都不会给 —— 那是对的，不是漏了。')
                : ('逐档三分判定：活键是当前契约认的、可清理是不在册但结构完好的、保留是判不了的。'
                    + '判不了的键一律留在原地，本页只点它的名。')
        };
    }
    /* ---------------- 3) 最近变化 ---------------- */
    function recentSection(audits) {
        var timed = audits.filter(function (a) { return a.updatedAt !== null; });
        var untimed = audits.filter(function (a) { return a.updatedAt === null; });
        timed.sort(function (x, y) { return y.updatedAt - x.updatedAt; });
        var rows = timed.slice(0, 5).map(function (a, i) {
            return {
                rank: textOf(i + 1),
                name: a.name,
                updated: atText(a.updatedAt),
                note: i === 0 ? '最近动过的一档' : ''
            };
        });
        untimed.forEach(function (a) {
            rows.push({ rank: '-', name: a.name, updated: '(无时间)', note: '没有更新时间：不参与排序，也不假设它没动过' });
        });
        return {
            face: 'ok', rows: rows, verdict: timed.length ? 'ranked' : 'no-time', blockers: [],
            timed: timed.length, untimed: untimed.length, latest: timed.length ? timed[0].name : '',
            text: (timed.length
                ? ('按更新时间排：最近改动的是「' + timed[0].name + '」（' + atText(timed[0].updatedAt) + '）。')
                : '没有一份档带更新时间：不排先后，也不把「没写时间」当成「没改过」。')
                + (untimed.length ? ('另有 ' + textOf(untimed.length) + ' 份档无时间，单列在表尾。') : '')
        };
    }
    /* ---------------- 4) 对比 ---------------- */
    function compareSection(src, audits) {
        var focusId = textOf(src.focus);
        var peerId = textOf(src.peer);
        if (!focusId) return { face: 'absent', rows: [], verdict: 'focus-required', blockers: [], text: '没指定要比哪一份（focus）：两份都没有，就没有差异可言。' };
        if (!peerId) return { face: 'absent', rows: [], verdict: 'peer-required', blockers: [], text: '没指定对手档（peer）：单个档谈不上对比。' };
        var left = audits.filter(function (a) { return a.id === focusId; })[0] || null;
        var right = audits.filter(function (a) { return a.id === peerId; })[0] || null;
        if (!left) return { face: 'absent', rows: [], verdict: 'focus-not-found', blockers: [], text: '找不到 focus 指定的档（' + focusId + '）：不拿别的档顶替。' };
        if (!right) return { face: 'absent', rows: [], verdict: 'peer-not-found', blockers: [], text: '找不到 peer 指定的档（' + peerId + '）：不拿别的档顶替。' };
        if (focusId === peerId) return { face: 'absent', rows: [], verdict: 'same-archive', blockers: [], text: '两侧是同一份档：自己和自己比没有差异。' };
        var lk = left.entries.map(function (e) { return textOf(e.key); });
        var rk = right.entries.map(function (e) { return textOf(e.key); });
        var onlyLeft = lk.filter(function (k) { return rk.indexOf(k) < 0; });
        var onlyRight = rk.filter(function (k) { return lk.indexOf(k) < 0; });
        var shared = lk.filter(function (k) { return rk.indexOf(k) >= 0; });
        var rows = [
            { side: '键数', left: left.keys === null ? '判不了' : textOf(left.keys), right: right.keys === null ? '判不了' : textOf(right.keys) },
            { side: '体积', left: left.bytes === null ? '判不了' : textOf(left.bytes), right: right.bytes === null ? '判不了' : textOf(right.bytes) },
            { side: '活键', left: left.active === null ? '判不了' : textOf(left.active), right: right.active === null ? '判不了' : textOf(right.active) }
        ];
        onlyLeft.slice(0, 10).forEach(function (k) { rows.push({ side: '只在左：' + k, left: '有', right: '没有' }); });
        onlyRight.slice(0, 10).forEach(function (k) { rows.push({ side: '只在右：' + k, left: '没有', right: '有' }); });
        return {
            face: 'ok', rows: rows, verdict: 'compared', blockers: [],
            onlyLeft: onlyLeft.length, onlyRight: onlyRight.length, shared: shared.length,
            text: ('「' + left.name + '」对「' + right.name + '」：共有 ' + textOf(shared.length)
                + ' 键，只在左 ' + textOf(onlyLeft.length) + ' 个，只在右 ' + textOf(onlyRight.length) + ' 个。'
                + '两侧都判不了的档不做「差异为零」的结论。')
        };
    }
    /* ---------------- 5) 清理候选 ---------------- */
    function cleanupSection(audits) {
        var rows = [];
        var bytes = 0;
        var blocked = [];
        audits.forEach(function (a) {
            if (a.contractState !== 'ok') { blocked.push(a.name); return; }
            a.entries.forEach(function (e) {
                if (textOf(e.verdict) !== 'cleanup') return;
                var b = numOf(e.bytes) || 0;
                bytes += b;
                rows.push({
                    archive: a.name,
                    key: textOf(e.key),
                    group: GROUP_LABEL[textOf(e.group)] || textOf(e.group),
                    bytes: textOf(b)
                });
            });
        });
        var total = rows.length;
        if (rows.length > MAX_ROWS) rows = rows.slice(0, MAX_ROWS);
        return {
            face: 'ok', rows: rows, verdict: total ? 'cleanup-listed' : 'nothing-to-clean', blockers: [],
            total: total, bytes: bytes, blocked: blocked,
            text: total
                ? (textOf(total) + ' 个可清理键（共 ' + textOf(bytes) + ' 字节）：不在当前契约里但结构完好。'
                    + '本页只列候选，不删任何一个 —— 删除必须人点名。')
                : ('没有可清理的键（这是判完的 0，不是没查）。'
                    + (blocked.length ? ('注意 ' + textOf(blocked.length) + ' 份档因契约问题不出候选：' + blocked.join('、') + '。') : ''))
        };
    }
    /* ---------------- 6) 导出 ---------------- */
    function exportSection(src, parts, audits, K) {
        var lines = [];
        lines.push('总览：' + textOf(parts.list.text));
        lines.push('体检：' + textOf(parts.health.text));
        lines.push('变化：' + textOf(parts.recent.text));
        lines.push('对比：' + textOf(parts.compare.text));
        lines.push('清理：' + textOf(parts.cleanup.text));
        audits.forEach(function (a) {
            lines.push('  档 ' + a.name + '（' + (a.id || '无 id') + '）：' + textOf(K.line(a.stats ? { ok: a.ok, reason: a.reason, stats: a.stats } : null)));
        });
        listOf(parts.cleanup.rows).forEach(function (r) {
            lines.push('  候选 ' + r.archive + ' 的 ' + r.key + '（' + r.group + '，' + r.bytes + ' 字节）');
        });
        /* 原文逐条落纸（前 10 个键名）：查漏靠它。 */
        var dumped = 0;
        audits.forEach(function (a) {
            listOf(a.entries).forEach(function (e) {
                if (dumped >= 10) return;
                dumped += 1;
                lines.push('  键名 ' + textOf(dumped) + '：' + textOf(e.key) + '（' + textOf(e.verdict) + '）');
            });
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
        if (!src) return absentView('source-absent', '宿主没给档案源（engine.archives）：读不到任何一份档，不假装「都很干净」。');
        var K = kernelOf();
        if (!K || typeof K.classifyArchive !== 'function' || typeof K.inspectArchiveContract !== 'function') {
            return absentView('kernel-absent', '存档体检内核（LonShaArchiveAudit）没装上：键数与体积都不可测，这一页不做。');
        }
        if (!Array.isArray(src.archives)) {
            return absentView('archives-absent', '宿主没给档案数组（engine.archives.archives）：空批与「没加载」不能同形。');
        }
        var audits = auditsOf(src, K);
        var list = listSection(src, audits);
        var health = healthSection(audits);
        var recent = recentSection(audits);
        var compare = compareSection(src, audits);
        var cleanup = cleanupSection(audits);
        var exp = exportSection(src, { list: list, health: health, recent: recent, compare: compare, cleanup: cleanup }, audits, K);
        var sections = { list: list, health: health, recent: recent, compare: compare, cleanup: cleanup, export: exp };
        var blockers = [];
        Object.keys(sections).forEach(function (key) {
            listOf(sections[key].blockers).forEach(function (b) { if (blockers.indexOf(b) === -1) blockers.push(b); });
        });
        var empty = (list.verdict === 'no-archive');
        var summary = {
            version: VERSION,
            count: list.count,
            keys: list.keys,
            bytes: list.bytes,
            biggest: list.biggest,
            cleanup: cleanup.total,
            cleanupBytes: cleanup.bytes,
            retained: audits.reduce(function (acc, a) { return acc + (a.retained || 0); }, 0),
            latest: recent.latest,
            blockers: blockers
        };
        return {
            face: blockers.length ? 'error' : (empty ? 'empty' : 'ok'),
            reason: blockers.length ? 'blocked' : (empty ? 'no-archive' : 'ok'),
            sections: sections, summary: summary,
            text: empty
                ? '一份档案都没有：这不是「都很干净」，是没有可看的档。'
                : ('档案 ' + textOf(summary.count) + ' 份，共 ' + textOf(summary.keys) + ' 键 / '
                + textOf(summary.bytes) + ' 字节；可清理 ' + textOf(summary.cleanup) + ' 个（'
                + textOf(summary.cleanupBytes) + ' 字节）；判不了 ' + textOf(summary.retained) + ' 键；最近改动 '
                + (summary.latest || '无时间').replace(/^/, '「') + '」。'
                + (blockers.length ? ('待修：' + blockers.join('、') + '。') : '六项齐备。'))
        };
    }
    var PAGES = {
        Q31: {
            id: 'Q31',
            title: '多档案总览',
            plan: 'L29-EA13',
            engine: { global: 'LonShaArchiveOverviewPage', part: 'buildView', file: 'archive-overview-page.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到任何一份档（不是「都很干净」）。');
                var view = buildView(env.plugin);
                if (view.face !== 'ok' && view.face !== 'empty') return kit.blank(view.face === 'error' ? 'error' : 'absent', this.title, view.text);
                if (view.face === 'empty') return kit.blank('empty', this.title, view.text);
                var s = view.sections;
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '档案', value: view.summary.count },
                        { label: '总键数', value: view.summary.keys },
                        { label: '总体积', value: view.summary.bytes },
                        { label: '可清理', value: view.summary.cleanup },
                        { label: '判不了', value: view.summary.retained },
                        { label: '最近改动', value: view.summary.latest || '无时间' }
                    ],
                    sections: [
                        { kind: 'table', title: '清单与体积', columns: [{ key: 'name', label: '档案' }, { key: 'id', label: 'id' }, { key: 'keys', label: '键数' }, { key: 'bytes', label: '字节' }, { key: 'updated', label: '更新时间' }], rows: s.list.rows, emptyText: s.list.text },
                        { kind: 'table', title: '体检', columns: [{ key: 'name', label: '档案' }, { key: 'state', label: '状态' }, { key: 'active', label: '活' }, { key: 'cleanup', label: '可清理' }, { key: 'retained', label: '判不了' }, { key: 'note', label: '说明' }], rows: s.health.rows, emptyText: s.health.text },
                        { kind: 'table', title: '最近变化', columns: [{ key: 'rank', label: '序' }, { key: 'name', label: '档案' }, { key: 'updated', label: '更新时间' }, { key: 'note', label: '说明' }], rows: s.recent.rows, emptyText: s.recent.text },
                        { kind: 'table', title: '对比', columns: [{ key: 'side', label: '项' }, { key: 'left', label: '左（focus）' }, { key: 'right', label: '右（peer）' }], rows: s.compare.rows, emptyText: s.compare.text },
                        { kind: 'table', title: '清理候选', columns: [{ key: 'archive', label: '档案' }, { key: 'key', label: '键' }, { key: 'group', label: '组' }, { key: 'bytes', label: '字节' }], rows: s.cleanup.rows, emptyText: s.cleanup.text },
                        { kind: 'table', title: '导出', columns: [{ key: 'line', label: '行' }, { key: 'text', label: '内容' }], rows: s.export.rows, emptyText: s.export.text }
                    ],
                    notes: view.text.split('\n'),
                    actions: [
                        { id: 'save-overview', label: '落盘本次总览读数' },
                        { id: 'save-export', label: '落盘总览导出' }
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
                if (view.summary.blockers.length) {
                    return Promise.resolve({ ok: false, persisted: false, reason: 'blocked', blockers: view.summary.blockers });
                }
                if (view.face === 'empty') return Promise.resolve({ ok: false, persisted: false, reason: 'no-archive' });
                if (actId === 'save-overview') {
                    return Promise.resolve(S.write(plugin, 'Q31', {
                        overview: {
                            at: Date.now(), count: view.summary.count, keys: view.summary.keys,
                            bytes: view.summary.bytes, cleanup: view.summary.cleanup,
                            retained: view.summary.retained, latest: view.summary.latest
                        }
                    })).then(function (w) {
                        return { ok: !!w.ok, persisted: !!w.persisted, count: view.summary.count, write: w };
                    });
                }
                if (actId === 'save-export') {
                    var ex = view.sections.export;
                    if (ex.verdict !== 'exported') return Promise.resolve({ ok: false, persisted: false, reason: ex.verdict });
                    return Promise.resolve(S.write(plugin, 'Q31', {
                        export: { at: Date.now(), bytes: ex.bytes, count: view.summary.count }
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
        listSection: listSection,
        healthSection: healthSection,
        recentSection: recentSection,
        compareSection: compareSection,
        cleanupSection: cleanupSection,
        exportSection: exportSection,
        PAGES: PAGES
    });
});