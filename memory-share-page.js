/* ============================================================
 * memory-share-page.js - L29-EA17 记忆分享
 *
 * 【治的欠债】迁移包内核（R25-X8 / R26-X8 / R26-O6）已经能做：按人/模态/时段选段导出、
 *   带校验和、幂等导入、以及「已执行遗忘权的人不得随包回流」的双向拦截；
 *   但没有任何一面对玩家说清楚：
 *     · 这份包到底选了谁、哪个时段，库里还有多少条**没**进去、为什么；
 *     · 禁入名单有谁，哪些条因此被拦在包外；
 *     · 校验和是多少，改一个字节之后能不能被发现（不能靠嘴说「防篡改」）；
 *     · 脱敏之后人名是不是真没了（要查漏，不是打个标记就算）；
 *     · 跟上次同步比，新增几条、改过几条、几条没变（空增量要明说没有改动）；
 *     · 对方导进去会新增几条、跳过几条、拒收几条。
 *
 * 【六件事 + 导出】选段 / 禁入名单 / 校验和与篡改 / 脱敏查漏 / 增量 / 模拟导入 / 导出。
 *
 * 【四条纪律】
 *   (1) 一律走内核：选段走 exportPack，验真走 verifyPack，导入走 importPack，增量走 exportDelta。
 *   (2) 防篡改要当场自证：本页构造一份被改过的包去验，验不出来的话这条不算过。
 *   (3) 脱敏要查漏：脱敏导出文本里若还能搜到原人名，红出来，不认「已脱敏」的标记。
 *   (4) 本页不写库：所有导入都是「模拟对方」的纯函数演练，只有两个落盘动作会写 store。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaMemorySharePage = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    var VERSION = '1.0.0-l29ea17';
    var MAX_ROWS = 40;
    var LEAK = /(\/home\/|node_modules|undefined|\[object Object\])/;
    var SELECTOR_FIELDS = ['person', 'modality', 'from', 'to'];
    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v == null ? '' : String(v); }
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
    function kernelOf() { return globalOf('LonShaForgettingProof'); }
    function storeOf() { return globalOf('LonShaPlayerFacesStore'); }
    function sourceOf(plugin) {
        var e = objOf(plugin && plugin.engine);
        return e ? objOf(e.share) : null;
    }
    /* ---------------- 1) 选段 ---------------- */
    function selectSection(store, packed, selector) {
        var total = listOf(store.memories).length;
        var picked = packed.pack ? packed.pack.count : 0;
        var deniedOut = listOf(packed.excluded).length;
        var skipped = total - picked - deniedOut;
        var rows = SELECTOR_FIELDS.map(function (f) {
            return { field: f, value: textOf(selector[f]) || '(不限)' };
        });
        rows.push({ field: '选中条数', value: textOf(picked) });
        rows.push({ field: '库里总条数', value: textOf(total) });
        return {
            face: 'ok', rows: rows, verdict: picked ? 'packed' : 'no-entry', blockers: [],
            picked: picked, total: total, skipped: skipped < 0 ? 0 : skipped, deniedOut: deniedOut,
            text: ('库里 ' + textOf(total) + ' 条，选进包里 ' + textOf(picked) + ' 条'
                + (skipped > 0 ? ('，另有 ' + textOf(skipped) + ' 条不在选择器范围内（没选就是没带，不是漏了）') : '')
                + (deniedOut ? ('，' + textOf(deniedOut) + ' 条因禁入名单被拦下') : '')
                + '。选择器：' + SELECTOR_FIELDS.map(function (f) {
                    return f + '=' + (textOf(selector[f]) || '不限');
                }).join('，') + '。')
        };
    }
    /* ---------------- 2) 禁入名单 ---------------- */
    function deniedSection(packed) {
        var denied = listOf(packed.denied).map(textOf);
        var excluded = listOf(packed.excluded);
        var rows = excluded.slice(0, MAX_ROWS).map(function (x) {
            return { id: textOf(x.id), people: listOf(x.people).map(textOf).join('、'), why: clip(x.why, 60) };
        });
        if (!denied.length) {
            return {
                face: 'ok', rows: rows, verdict: 'no-denied', blockers: [],
                denied: 0, excluded: excluded.length,
                text: '没有禁入名单：这份档里没有执行过遗忘权的回执，所以没有人被禁止随包回流。'
            };
        }
        return {
            face: excluded.length ? 'warn' : 'ok', rows: rows,
            verdict: excluded.length ? 'denied-excluded' : 'denied-clean', blockers: [],
            denied: denied.length, deniedPeople: denied, excluded: excluded.length,
            text: ('禁入名单 ' + textOf(denied.length) + ' 人（' + denied.join('、') + '）'
                + (excluded.length
                    ? ('；这次有 ' + textOf(excluded.length) + ' 条因他们被拦在包外 —— 已执行遗忘权的事实不随包回流，这是对的那一边。')
                    : '；这次没有条目牵扯到他们，包是干净的。'))
        };
    }
    /* ---------------- 3) 校验和与篡改 ---------------- */
    function checksumSection(packed, K) {
        var pack = packed.pack;
        var verified = objOf(K.verifyPack(pack)) || { ok: false, bad: ['verify-absent'] };
        /* 防篡改自证：复制一份、塞一条进去，必须被判假。判不出来这条不算过。 */
        var tampered = null;
        var tamperCaught = false;
        try {
            tampered = JSON.parse(JSON.stringify(pack));
            tampered.entries = listOf(tampered.entries).concat([{
                id: 'tampered-1', text: '这条是页面为了验真塞进去的', at: '', floor: null,
                type: '', modality: 'text', people: []
            }]);
            var tv = objOf(K.verifyPack(tampered));
            tamperCaught = !!(tv && tv.ok === false && listOf(tv.bad).indexOf('checksum-mismatch') >= 0);
        } catch (e) { tamperCaught = false; }
        var blockers = [];
        if (!verified.ok) blockers.push('pack-invalid');
        if (!tamperCaught) blockers.push('tamper-undetected');
        return {
            face: blockers.length ? 'error' : 'ok', rows: [
                { item: '包类型', value: textOf(pack && pack.kind) },
                { item: '版本', value: textOf(pack && pack.version) },
                { item: '条数', value: textOf(pack && pack.count) },
                { item: '校验和', value: textOf(pack && pack.checksum) },
                { item: '验真结果', value: verified.ok ? '合格' : ('不合格：' + listOf(verified.bad).join('、')) },
                { item: '改一条之后', value: tamperCaught ? '判假（合格）' : '没判假（不合格）' }
            ],
            verdict: blockers.length ? 'pack-invalid' : 'pack-verified', blockers: blockers,
            checksum: textOf(pack && pack.checksum), bytes: textOf(pack ? JSON.stringify(pack).length : 0),
            text: (blockers.length
                ? ('包的校验没过：' + (verified.ok ? '' : ('验真 ' + listOf(verified.bad).join('、')))
                    + (tamperCaught ? '' : '；改过一条之后仍然判真，这条不算过') + '。这个包不该发出去。')
                : ('校验和 ' + textOf(pack && pack.checksum) + '：自带验真合格，改一条之后立刻判假 —— '
                    + '换机器、转发、留底都能靠这一行自证没被动过。'))
        };
    }
    /* ---------------- 4) 脱敏查漏 ---------------- */
    function maskSection(store, K) {
        var names = [];
        listOf(store.memories).forEach(function (m) {
            listOf(K.peopleOf(m)).forEach(function (p) {
                var s = textOf(p);
                if (s && names.indexOf(s) < 0) names.push(s);
            });
        });
        var masked = null;
        try { masked = objOf(K.exportJSON(store, { all: true, desensitize: true })); } catch (e) { masked = null; }
        if (!masked) {
            return {
                face: 'error', rows: [], verdict: 'mask-unavailable', blockers: ['mask-unavailable'],
                masked: 0, leaks: [],
                text: '脱敏导出没回包：这一项不做，也不拿「标了已脱敏」当结论。'
            };
        }
        var text = JSON.stringify(masked);
        var leaks = names.filter(function (n) { return text.indexOf(n) >= 0; });
        return {
            face: leaks.length ? 'error' : 'ok', rows: [
                { item: '脱敏导出条数', value: textOf(masked.count) },
                { item: '标记', value: masked.desensitized ? '已脱敏' : '未脱敏' },
                { item: '库里人名数', value: textOf(names.length) },
                { item: '查漏命中', value: leaks.length ? leaks.join('、') : '一个都没有' }
            ],
            verdict: leaks.length ? 'mask-leaks-name' : 'masked-clean',
            blockers: leaks.length ? ['mask-leaks-name'] : [],
            masked: masked.count, names: names.length, leaks: leaks,
            text: (leaks.length
                ? ('脱敏之后文本里还能搜到 ' + textOf(leaks.length) + ' 个原人名（' + leaks.join('、')
                    + '）：标了「已脱敏」不算数，搜得到就是没脱干净。')
                : ('脱敏导出 ' + textOf(masked.count) + ' 条：' + textOf(names.length)
                    + ' 个人名一律换成「人物N」，整包文本里一个原人名都搜不到。'))
        };
    }
    /* ---------------- 5) 增量 ---------------- */
    function deltaSection(store, selector, lastSync, K) {
        var d = objOf(K.exportDelta(store, selector, lastSync)) || null;
        if (!d) {
            return {
                face: 'error', rows: [], verdict: 'delta-unavailable', blockers: ['delta-unavailable'],
                added: 0, changed: 0, unchanged: 0,
                text: '增量内核没回结果：这一项不做，也不拿整包冒充「没改动」。'
            };
        }
        var added = listOf(d.added).length;
        var changed = listOf(d.changed).length;
        return {
            face: 'ok', rows: [
                { item: '新增', value: textOf(added) },
                { item: '改过', value: textOf(changed) },
                { item: '未变（不带）', value: textOf(d.unchanged) },
                { item: '这次是不是空增量', value: d.empty ? '是（没有改动）' : '不是' }
            ],
            verdict: d.empty ? 'delta-empty' : 'delta-ready', blockers: [],
            added: added, changed: changed, unchanged: d.unchanged, empty: !!d.empty,
            checksum: textOf(d.pack && d.pack.checksum),
            text: textOf(d.reason)
        };
    }
    /* ---------------- 6) 模拟对方导入 ---------------- */
    function importSection(target, packed, K) {
        var t = objOf(target);
        if (!t) {
            return {
                face: 'absent', rows: [], verdict: 'target-absent', blockers: [],
                added: 0, skipped: 0, blocked: 0,
                text: '没给对方的库（engine.share.target）：模拟导入不做 —— 不给数也不编数。'
            };
        }
        var r = objOf(K.importPack(t, packed.pack)) || { ok: false, bad: ['import-absent'] };
        if (!r.ok) {
            return {
                face: 'error', rows: [], verdict: 'import-rejected', blockers: ['import-verify-failed'],
                added: 0, skipped: 0, blocked: 0,
                text: ('对方库拒收这个包：' + listOf(r.bad).join('、') + '。先修包再谈分享。')
            };
        }
        var blocked = listOf(r.blocked);
        var rows = blocked.slice(0, MAX_ROWS).map(function (b) {
            return { id: textOf(b.id), people: listOf(b.people).map(textOf).join('、'), why: clip(b.why, 60) };
        });
        return {
            face: 'ok', rows: rows, verdict: 'import-simulated', blockers: [],
            added: r.added, skipped: r.skipped, blocked: r.blockedCount,
            total: r.total,
            text: ('模拟对方导入：新增 ' + textOf(r.added) + ' 条，跳过 ' + textOf(r.skipped)
                + ' 条（同 id 同正文，导两次库内存量不翻倍）'
                + (r.blockedCount
                    ? ('，拒收 ' + textOf(r.blockedCount) + ' 条（对方已经为这些人执行过遗忘权）')
                    : '，没有拒收')
                + '；导入后对方共 ' + textOf(r.total) + ' 条。')
        };
    }
    /* ---------------- 7) 导出 ---------------- */
    function exportSection(parts, packed) {
        var lines = [];
        lines.push('选段：' + textOf(parts.select.text));
        lines.push('禁入：' + textOf(parts.denied.text));
        lines.push('验真：' + textOf(parts.checksum.text));
        lines.push('脱敏：' + textOf(parts.mask.text));
        lines.push('增量：' + textOf(parts.delta.text));
        lines.push('导入：' + textOf(parts.import.text));
        listOf(packed.pack && packed.pack.entries).slice(0, MAX_ROWS).forEach(function (e) {
            lines.push('  包内 ' + textOf(e.id) + '（' + listOf(e.people).map(textOf).join('、') + '）：' + clip(e.text, 40));
        });
        listOf(packed.excluded).forEach(function (x) {
            lines.push('  拦下 ' + textOf(x.id) + '：' + listOf(x.people).map(textOf).join('、'));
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
        return { face: 'absent', reason: reason, sections: {}, text: text, summary: { blockers: [reason], warnings: [] } };
    }
    function buildView(plugin) {
        var src = sourceOf(plugin);
        if (!src) return absentView('source-absent', '宿主没给分享源（engine.share）：读不到要分享什么，不假装「包已经干净」。');
        var K = kernelOf();
        if (!K || typeof K.exportPack !== 'function' || typeof K.verifyPack !== 'function') {
            return absentView('kernel-absent', '遗忘权与迁移包内核（LonShaForgettingProof）没装上：选了谁、验没验得了都不可判，这一页不做。');
        }
        var store = objOf(src.store);
        if (!store || !Array.isArray(store.memories)) {
            return absentView('store-absent', '宿主没给源库（engine.share.store.memories）：空库与「没加载」不能同形。');
        }
        var selector = objOf(src.selector) || {};
        var packed = objOf(K.exportPack(store, selector)) || null;
        if (!packed) {
            return absentView('pack-absent', '导出内核没回包：选段与禁入都不可算，这一页不做。');
        }
        var select = selectSection(store, packed, selector);
        var denied = deniedSection(packed);
        var checksum = checksumSection(packed, K);
        var mask = maskSection(store, K);
        var delta = deltaSection(store, selector, src.lastSync, K);
        var imp = importSection(src.target, packed, K);
        var exp = exportSection({ select: select, denied: denied, checksum: checksum, mask: mask, delta: delta, import: imp }, packed);
        var sections = { select: select, denied: denied, checksum: checksum, mask: mask, delta: delta, import: imp, export: exp };
        var blockers = [];
        var warnings = [];
        Object.keys(sections).forEach(function (key) {
            listOf(sections[key].blockers).forEach(function (b) { if (blockers.indexOf(b) === -1) blockers.push(b); });
        });
        if (denied.excluded > 0) warnings.push('denied-excluded');
        if (delta.empty) warnings.push('delta-empty');
        if (select.picked === 0) warnings.push('no-entry');
        var self = null;
        try { self = objOf(K.privacySelfCheck()); } catch (e) { self = null; }
        if (self && self.ok === false) blockers.push('kernel-selfcheck-failed');
        var summary = {
            version: VERSION,
            picked: select.picked,
            total: select.total,
            denied: denied.denied,
            excluded: denied.excluded,
            checksum: checksum.checksum,
            masked: mask.masked,
            leaks: mask.leaks.length,
            deltaAdded: delta.added,
            deltaChanged: delta.changed,
            importAdded: imp.added,
            importSkipped: imp.skipped,
            importBlocked: imp.blocked,
            blockers: blockers,
            warnings: warnings
        };
        return {
            face: blockers.length ? 'error' : 'ok',
            reason: blockers.length ? 'blocked' : 'ok',
            sections: sections, summary: summary,
            text: ('包里 ' + textOf(summary.picked) + '/' + textOf(summary.total) + ' 条；禁入名单 '
                + textOf(summary.denied) + ' 人，拦下 ' + textOf(summary.excluded) + ' 条；校验和 '
                + (summary.checksum || '(未给)') + '；脱敏查漏 ' + textOf(summary.leaks) + ' 处；增量 新增 '
                + textOf(summary.deltaAdded) + ' / 改过 ' + textOf(summary.deltaChanged) + '；对方导入后新增 '
                + textOf(summary.importAdded) + '、跳过 ' + textOf(summary.importSkipped)
                + '、拒收 ' + textOf(summary.importBlocked) + '。'
                + (blockers.length ? ('待修：' + blockers.join('、') + '。') : '六项齐备。')
                + (warnings.length ? ('提醒：' + warnings.join('、') + '。') : ''))
        };
    }
    var PAGES = {
        Q35: {
            id: 'Q35',
            title: '记忆分享',
            plan: 'L29-EA17',
            engine: { global: 'LonShaMemorySharePage', part: 'buildView', file: 'memory-share-page.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到要分享什么（不是「包已经干净」）。');
                var view = buildView(env.plugin);
                if (view.face !== 'ok') return kit.blank(view.face === 'error' ? 'error' : 'absent', this.title, view.text);
                var s = view.sections;
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '包里条数', value: view.summary.picked },
                        { label: '库里条数', value: view.summary.total },
                        { label: '禁入人数', value: view.summary.denied },
                        { label: '拦下条数', value: view.summary.excluded },
                        { label: '脱敏查漏', value: view.summary.leaks },
                        { label: '对方新增', value: view.summary.importAdded }
                    ],
                    sections: [
                        { kind: 'table', title: '选段', columns: [{ key: 'field', label: '项' }, { key: 'value', label: '值' }], rows: s.select.rows, emptyText: s.select.text },
                        { kind: 'table', title: '禁入名单', columns: [{ key: 'id', label: '条' }, { key: 'people', label: '牵扯的人' }, { key: 'why', label: '为什么拦' }], rows: s.denied.rows, emptyText: s.denied.text },
                        { kind: 'table', title: '校验和与篡改', columns: [{ key: 'item', label: '项' }, { key: 'value', label: '读数' }], rows: s.checksum.rows, emptyText: s.checksum.text },
                        { kind: 'table', title: '脱敏查漏', columns: [{ key: 'item', label: '项' }, { key: 'value', label: '读数' }], rows: s.mask.rows, emptyText: s.mask.text },
                        { kind: 'table', title: '增量', columns: [{ key: 'item', label: '项' }, { key: 'value', label: '读数' }], rows: s.delta.rows, emptyText: s.delta.text },
                        { kind: 'table', title: '模拟导入', columns: [{ key: 'id', label: '被拒条' }, { key: 'people', label: '牵扯的人' }, { key: 'why', label: '为什么拒' }], rows: s.import.rows, emptyText: s.import.text }
                    ],
                    notes: view.text.split('\n'),
                    actions: [
                        { id: 'save-share', label: '落盘本次分享读数' },
                        { id: 'save-export', label: '落盘分享导出' }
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
                    return Promise.resolve({ ok: false, persisted: false, reason: 'view-not-ok', face: view.face });
                }
                if (view.summary.blockers.length) {
                    return Promise.resolve({ ok: false, persisted: false, reason: 'blocked', blockers: view.summary.blockers });
                }
                if (actId === 'save-share') {
                    return Promise.resolve(S.write(plugin, 'Q35', {
                        share: {
                            at: Date.now(), picked: view.summary.picked, total: view.summary.total,
                            denied: view.summary.denied, excluded: view.summary.excluded,
                            checksum: view.summary.checksum, leaks: view.summary.leaks,
                            importAdded: view.summary.importAdded
                        }
                    })).then(function (w) {
                        return { ok: !!w.ok, persisted: !!w.persisted, picked: view.summary.picked, write: w };
                    });
                }
                if (actId === 'save-export') {
                    var ex = view.sections.export;
                    if (ex.verdict !== 'exported') return Promise.resolve({ ok: false, persisted: false, reason: ex.verdict });
                    return Promise.resolve(S.write(plugin, 'Q35', {
                        export: { at: Date.now(), bytes: ex.bytes, checksum: view.summary.checksum || '' }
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
        selectSection: selectSection,
        deniedSection: deniedSection,
        checksumSection: checksumSection,
        maskSection: maskSection,
        deltaSection: deltaSection,
        importSection: importSection,
        exportSection: exportSection,
        PAGES: PAGES
    });
});