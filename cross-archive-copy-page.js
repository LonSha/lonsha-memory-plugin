/* ============================================================
 * cross-archive-copy-page.js - L29-EA15 跨档案复制
 *
 * 【治的欠债】可移植内核（L28-A9/A10/A11/A12）已经能把世界书、外部记忆包读成条目，
 *   也能把「条 vs 库」的比对拆成五档（insert / merge / duplicate / conflict / near-dup）；
 *   但没有任何一面对玩家说清楚：
 *     · 这份来源到底被认成了什么形态，读进几条，认不出的为什么认不出；
 *     · 逐条会落进哪一档，哪几条是真重复、哪几条是同一条的另一个 id；
 *     · 哪几条冲突，冲突在哪个字段、双方原值各是什么（内核不覆盖，本页更不覆盖）；
 *     · 合并会补哪些空字段，补完长什么样；
 *     · 复制完之后的清单能不能靠校验和自证没被改过。
 *
 * 【六件事 + 导出】来源识别 / 五档裁决 / 冲突原值 / 疑似复制品 / 合并预览 / 校验和自证 / 导出。
 *
 * 【四条纪律】
 *   (1) 一律走内核：读入走 fromWorldbook / fromForeignPack，裁决走 reconcile，自证走 exportPack。
 *   (2) 本页不写任何条目：五档全是预览，冲突一条都不覆盖。
 *   (3) 认不出就是认不出：malformed 与 empty 分开，不许用「导入 0 条」冒充成功。
 *   (4) 需要人裁决的（冲突、疑似复制品）单独计数，不混进「可以复制」。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaCrossArchiveCopyPage = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    var VERSION = '1.0.0-l29ea15';
    var MAX_ROWS = 40;
    var LEAK = /(\/home\/|node_modules|undefined|\[object Object\])/;
    var BUCKET_LABEL = {
        insert: '新增', merge: '可合并', duplicate: '真重复', conflict: '冲突', 'near-dup': '疑似复制品'
    };
    var BUCKETS = ['insert', 'merge', 'duplicate', 'conflict', 'near-dup'];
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
    function kernelOf() { return globalOf('LonShaMemoryPortability'); }
    function storeOf() { return globalOf('LonShaPlayerFacesStore'); }
    function sourceOf(plugin) {
        var e = objOf(plugin && plugin.engine);
        return e ? objOf(e.copy) : null;
    }
    /* 读入：数组按外部包、{entries:...} 按世界书、其余按外部包形状判 —— 三选一都不猜。 */
    function readIncoming(src, K) {
        var incoming = src.incoming;
        if (Array.isArray(incoming)) {
            var r = objOf(K.fromForeignPack(incoming)) || { face: 'malformed', items: [], reason: 'importer-absent' };
            r.shape = 'array';
            return r;
        }
        var o = objOf(incoming);
        if (!o) return { face: 'malformed', items: [], reason: 'incoming-not-object' };
        if (o.entries !== undefined) return objOf(K.fromWorldbook(o)) || { face: 'malformed', items: [], reason: 'importer-absent' };
        return objOf(K.fromForeignPack(o)) || { face: 'malformed', items: [], reason: 'importer-absent' };
    }
    /* ---------------- 1) 来源识别 ---------------- */
    function sourceSection(imported) {
        if (imported.face === 'malformed') {
            return {
                face: 'error', rows: [], verdict: 'malformed', blockers: ['source-malformed'],
                reason: textOf(imported.reason),
                text: ('这份来源认不出来（' + (textOf(imported.reason) || '未给原因')
                    + '）：不猜形态、不按「导入 0 条」蒙过去。')
            };
        }
        var items = listOf(imported.items);
        if (imported.face !== 'ok' || !items.length) {
            return {
                face: 'empty', rows: [], verdict: 'no-usable-entries', blockers: [],
                reason: textOf(imported.reason),
                text: '这份来源读出来一条可用条目都没有：不是「已经全都一样了」，是没有可复制的。'
            };
        }
        var rows = items.slice(0, MAX_ROWS).map(function (it, i) {
            return {
                seq: textOf(i + 1),
                id: textOf(it.id) || '(无 id)',
                subject: textOf(it.subject) || '(无主体)',
                text: clip(it.text, 40)
            };
        });
        return {
            face: 'ok', rows: rows, verdict: 'imported', blockers: [],
            count: items.length, shape: textOf(imported.shape) || (textOf(imported.scanned) ? 'worldbook' : ''),
            scanned: imported.scanned === undefined ? null : imported.scanned,
            text: ((textOf(imported.shape) ? ('形态 ' + textOf(imported.shape)) : '世界书来源')
                + '：读进 ' + textOf(items.length) + ' 条'
                + (imported.scanned === undefined ? '' : ('（扫描 ' + textOf(imported.scanned) + ' 条）'))
                + '；认不出的字段不猜，缺正文的条目直接不进候选。')
        };
    }
    /* ---------------- 2) 五档裁决 ---------------- */
    function verdictSection(rec) {
        var counts = objOf(rec.report && rec.report.counts) || {};
        var rows = BUCKETS.map(function (b) {
            return { bucket: BUCKET_LABEL[b], count: textOf(counts[b === 'near-dup' ? 'nearDup' : b] || 0), note: bucketNote(b) };
        });
        var needs = Number(counts.conflict || 0) + Number(counts.nearDup || 0);
        return {
            face: 'ok', rows: rows, verdict: 'reconciled', blockers: [],
            counts: counts, needsHuman: needs,
            text: ('五档摆开：新增 ' + textOf(counts.insert || 0) + '、可合并 ' + textOf(counts.merge || 0)
                + '、真重复 ' + textOf(counts.duplicate || 0) + '、冲突 ' + textOf(counts.conflict || 0)
                + '、疑似复制品 ' + textOf(counts.nearDup || 0) + '；其中需要人裁决的有 '
                + textOf(needs) + ' 条。')
        };
    }
    function bucketNote(b) {
        if (b === 'insert') return '库里没有这个 id，文本指纹也没撞：可以直接复制';
        if (b === 'merge') return '同 id 但对方补的是空字段：合并只填空';
        if (b === 'duplicate') return '同 id 同指纹：真重复，跳过';
        if (b === 'conflict') return '同 id 双方都有值且不同：内核不覆盖，本页也不覆盖';
        return '不同 id 但正文相同：疑似同一条的复制品，单列不静默丢';
    }
    /* ---------------- 3) 冲突原值 ---------------- */
    function conflictSection(rec) {
        var list = listOf(rec.result && rec.result.conflict);
        var rows = [];
        list.forEach(function (c) {
            listOf(c.fields).forEach(function (f) {
                rows.push({
                    id: textOf(c.id),
                    field: textOf(f.field),
                    base: clip(f.base, 24),
                    incoming: clip(f.incoming, 24)
                });
            });
        });
        if (rows.length > MAX_ROWS) rows = rows.slice(0, MAX_ROWS);
        return {
            face: list.length ? 'warn' : 'ok', rows: rows, blockers: [],
            verdict: list.length ? 'conflict-listed' : 'no-conflict',
            conflicts: list.length,
            text: list.length
                ? (textOf(list.length) + ' 条同 id 冲突：逐字段把库里原值和要进来的值并排放着，'
                    + '一个都不覆盖 —— 选哪边是人做的事，不是页面的默认。')
                : '没有同 id 冲突：库里已有的键这次不会被两条不同的值同时指向。'
        };
    }
    /* ---------------- 4) 疑似复制品 ---------------- */
    function nearDupSection(rec) {
        var list = listOf(rec.result && rec.result['near-dup']);
        var rows = list.slice(0, MAX_ROWS).map(function (x) {
            return {
                id: textOf(x.id),
                sameAs: textOf(x.sameAs),
                text: clip(x.incoming && x.incoming.text, 40)
            };
        });
        return {
            face: list.length ? 'warn' : 'ok', rows: rows, blockers: [],
            verdict: list.length ? 'near-dup-listed' : 'no-near-dup',
            nearDup: list.length,
            text: list.length
                ? (textOf(list.length) + ' 条不同 id 但正文相同：像是同一条的复制品。'
                    + '这里只单列，不替你丢 —— 丢掉哪一条是要人点的。')
                : '没有疑似复制品：这次的 id 与正文没有交叉撞车。'
        };
    }
    /* ---------------- 5) 合并预览 ---------------- */
    function mergeSection(rec) {
        var list = listOf(rec.result && rec.result.merge);
        var rows = list.map(function (m) {
            var base = objOf(m.base) || {};
            var merged = objOf(m.merged) || {};
            var filled = [];
            Object.keys(merged).forEach(function (k) {
                if (textOf(base[k]) !== textOf(merged[k])) filled.push(k + '=' + clip(merged[k], 16));
            });
            return {
                id: textOf(m.id),
                fill: filled.length ? filled.join('、') : '(没有字段需要补)',
                note: '只填库里为空的字段'
            };
        });
        return {
            face: 'ok', rows: rows.slice(0, MAX_ROWS), verdict: rows.length ? 'merge-preview' : 'no-merge', blockers: [],
            merges: rows.length,
            text: rows.length
                ? (textOf(rows.length) + ' 条可合并：逐条列出会补哪些空字段，已有值一律不动。')
                : '没有可合并的条目：同 id 的要么完全一样，要么整条冲突，没有中间地带。'
        };
    }
    /* ---------------- 6) 校验和自证 ---------------- */
    function verifySection(rec, K) {
        var incomingItems = listOf(rec.result && rec.result.insert);
        var mergedItems = listOf(rec.result && rec.result.merge).map(function (m) { return objOf(m.merged) || {}; });
        var after = incomingItems.concat(mergedItems);
        var packed = objOf(K.exportPack(after, {}));
        if (!packed) {
            return { face: 'error', rows: [], verdict: 'pack-absent', blockers: ['verify-failed'], text: '导出内核没回包：校验和不可自证，这一项不做。' };
        }
        if (packed.face === 'empty') {
            return {
                face: 'empty', rows: [], verdict: 'nothing-to-pack', blockers: [],
                text: '复制后没有新增条目：空包不编校验和，也不把空包当「已验证」。'
            };
        }
        var sum = textOf(packed.checksum);
        var ok = false;
        try { ok = !!(packed.verify && packed.verify(sum)); } catch (e) { ok = false; }
        var bad = false;
        try { bad = !!(packed.verify && packed.verify('fnv1a:wrong')); } catch (e) { bad = false; }
        var blockers = (ok && !bad) ? [] : ['verify-failed'];
        return {
            face: blockers.length ? 'error' : 'ok', rows: [
                { item: '复制后条数', value: textOf(after.length) },
                { item: '校验和', value: sum },
                { item: '同值自证', value: ok ? '通过' : '失败' },
                { item: '错值必须判假', value: bad ? '未判假（不合格）' : '判假（合格）' }
            ],
            verdict: blockers.length ? 'verify-failed' : 'verified', blockers: blockers,
            count: after.length, checksum: sum,
            text: (blockers.length
                ? '校验和不自证：同一份清单算两遍必须同值、错值必须判假，这一条没通过。'
                : ('复制后 ' + textOf(after.length) + ' 条清单的校验和是 ' + sum
                    + '：同内容同值、错值判假，换档之后靠它自证没被改过。'))
        };
    }
    /* ---------------- 7) 导出 ---------------- */
    function exportSection(parts, imported, rec) {
        var lines = [];
        lines.push('来源：' + textOf(parts.source.text));
        lines.push('裁决：' + textOf(parts.verdict.text));
        lines.push('冲突：' + textOf(parts.conflict.text));
        lines.push('复制品：' + textOf(parts.nearDup.text));
        lines.push('合并：' + textOf(parts.merge.text));
        lines.push('自证：' + textOf(parts.verify.text));
        listOf(imported.items).slice(0, MAX_ROWS).forEach(function (it) {
            lines.push('  条 ' + textOf(it.id) + '（' + textOf(it.subject) + '）：' + clip(it.text, 40));
        });
        listOf(rec.result && rec.result.conflict).forEach(function (c) {
            lines.push('  冲突 ' + textOf(c.id) + ' 字段 ' + listOf(c.fields).map(function (f) {
                return textOf(f.field);
            }).join('、'));
        });
        listOf(rec.result && rec.result['near-dup']).forEach(function (x) {
            lines.push('  复制品 ' + textOf(x.id) + ' 与 ' + textOf(x.sameAs) + ' 正文相同');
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
        if (!src) return absentView('source-absent', '宿主没给复制源（engine.copy）：读不到要复制什么，不假装「已经对齐」。');
        var K = kernelOf();
        if (!K || typeof K.reconcile !== 'function' || typeof K.fromForeignPack !== 'function') {
            return absentView('kernel-absent', '可移植内核（LonShaMemoryPortability）没装上：五档裁决不可算，这一页不做。');
        }
        if (!Array.isArray(src.existing)) {
            return absentView('existing-absent', '宿主没给现有条目数组（engine.copy.existing）：空库与「没加载」不能同形。');
        }
        var imported = readIncoming(src, K);
        var source = sourceSection(imported);
        if (source.verdict === 'malformed') {
            var exp0 = exportSection({ source: source, verdict: { text: '未裁决' }, conflict: { text: '未裁决' },
                nearDup: { text: '未裁决' }, merge: { text: '未裁决' }, verify: { text: '未裁决' } }, imported, { result: {} });
            return {
                face: 'error', reason: 'source-malformed',
                sections: { source: source, export: exp0 },
                summary: { version: VERSION, blockers: ['source-malformed'], warnings: [], counts: null },
                text: source.text
            };
        }
        if (source.verdict === 'no-usable-entries') {
            return {
                face: 'empty', reason: 'no-usable-entries',
                sections: { source: source }, summary: { version: VERSION, blockers: [], warnings: [], counts: null },
                text: source.text
            };
        }
        var rec = objOf(K.reconcile(listOf(src.existing), listOf(imported.items))) || {
            face: 'empty', report: { counts: {} }, result: {}
        };
        var verdict = verdictSection(rec);
        var conflict = conflictSection(rec);
        var nearDup = nearDupSection(rec);
        var merge = mergeSection(rec);
        var verify = verifySection(rec, K);
        var exp = exportSection({ source: source, verdict: verdict, conflict: conflict, nearDup: nearDup, merge: merge, verify: verify }, imported, rec);
        var sections = { source: source, verdict: verdict, conflict: conflict, nearDup: nearDup, merge: merge, verify: verify, export: exp };
        var blockers = [];
        var warnings = [];
        Object.keys(sections).forEach(function (key) {
            listOf(sections[key].blockers).forEach(function (b) { if (blockers.indexOf(b) === -1) blockers.push(b); });
        });
        if (verdict.needsHuman > 0) warnings.push('needs-human');
        var self = null;
        try { self = objOf(K.portabilitySelfCheck()); } catch (e) { self = null; }
        if (self && self.ok === false) blockers.push('kernel-selfcheck-failed');
        var counts = objOf(rec.report && rec.report.counts) || {};
        var summary = {
            version: VERSION,
            imported: listOf(imported.items).length,
            counts: counts,
            needsHuman: verdict.needsHuman,
            merges: merge.merges,
            checksum: verify.checksum || '',
            after: verify.count === undefined ? null : verify.count,
            blockers: blockers,
            warnings: warnings
        };
        return {
            face: blockers.length ? 'error' : 'ok',
            reason: blockers.length ? 'blocked' : 'ok',
            sections: sections, summary: summary,
            text: ('来源读进 ' + textOf(summary.imported) + ' 条：新增 ' + textOf(counts.insert || 0)
                + '、可合并 ' + textOf(counts.merge || 0) + '、真重复 ' + textOf(counts.duplicate || 0)
                + '、冲突 ' + textOf(counts.conflict || 0) + '、疑似复制品 ' + textOf(counts.nearDup || 0)
                + '；需要人裁决 ' + textOf(summary.needsHuman) + ' 条'
                + (summary.checksum ? ('；复制后 ' + textOf(summary.after) + ' 条的校验和 ' + summary.checksum) : '')
                + '。' + (blockers.length ? ('待修：' + blockers.join('、') + '。') : '六项齐备。')
                + (warnings.length ? ('提醒：' + warnings.join('、') + '。') : ''))
        };
    }
    var PAGES = {
        Q33: {
            id: 'Q33',
            title: '跨档案复制',
            plan: 'L29-EA15',
            engine: { global: 'LonShaCrossArchiveCopyPage', part: 'buildView', file: 'cross-archive-copy-page.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到要复制什么（不是「已经对齐」）。');
                var view = buildView(env.plugin);
                if (view.face !== 'ok') return kit.blank(view.face === 'empty' ? 'empty' : (view.face === 'error' ? 'error' : 'absent'), this.title, view.text);
                var s = view.sections;
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '读进', value: view.summary.imported },
                        { label: '新增', value: view.summary.counts.insert || 0 },
                        { label: '可合并', value: view.summary.counts.merge || 0 },
                        { label: '真重复', value: view.summary.counts.duplicate || 0 },
                        { label: '冲突', value: view.summary.counts.conflict || 0 },
                        { label: '需要人裁决', value: view.summary.needsHuman }
                    ],
                    sections: [
                        { kind: 'table', title: '来源识别', columns: [{ key: 'seq', label: '序' }, { key: 'id', label: 'id' }, { key: 'subject', label: '主体' }, { key: 'text', label: '正文' }], rows: s.source.rows, emptyText: s.source.text },
                        { kind: 'table', title: '五档裁决', columns: [{ key: 'bucket', label: '档' }, { key: 'count', label: '条数' }, { key: 'note', label: '口径' }], rows: s.verdict.rows, emptyText: s.verdict.text },
                        { kind: 'table', title: '冲突原值', columns: [{ key: 'id', label: 'id' }, { key: 'field', label: '字段' }, { key: 'base', label: '库里原值' }, { key: 'incoming', label: '要进来的值' }], rows: s.conflict.rows, emptyText: s.conflict.text },
                        { kind: 'table', title: '疑似复制品', columns: [{ key: 'id', label: 'id' }, { key: 'sameAs', label: '与谁相同' }, { key: 'text', label: '正文' }], rows: s.nearDup.rows, emptyText: s.nearDup.text },
                        { kind: 'table', title: '合并预览', columns: [{ key: 'id', label: 'id' }, { key: 'fill', label: '会补什么' }, { key: 'note', label: '口径' }], rows: s.merge.rows, emptyText: s.merge.text },
                        { kind: 'table', title: '校验和自证', columns: [{ key: 'item', label: '项' }, { key: 'value', label: '读数' }], rows: s.verify.rows, emptyText: s.verify.text }
                    ],
                    notes: view.text.split('\n'),
                    actions: [
                        { id: 'save-copy', label: '落盘本次复制读数' },
                        { id: 'save-export', label: '落盘复制导出' }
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
                if (view.face === 'empty') return Promise.resolve({ ok: false, persisted: false, reason: 'no-usable-entries' });
                var counts = view.summary.counts || {};
                if (actId === 'save-copy') {
                    return Promise.resolve(S.write(plugin, 'Q33', {
                        copy: {
                            at: Date.now(), imported: view.summary.imported,
                            insert: counts.insert || 0, merge: counts.merge || 0,
                            duplicate: counts.duplicate || 0, conflict: counts.conflict || 0,
                            nearDup: counts.nearDup || 0, needsHuman: view.summary.needsHuman
                        }
                    })).then(function (w) {
                        return { ok: !!w.ok, persisted: !!w.persisted, imported: view.summary.imported, write: w };
                    });
                }
                if (actId === 'save-export') {
                    var ex = view.sections.export;
                    if (ex.verdict !== 'exported') return Promise.resolve({ ok: false, persisted: false, reason: ex.verdict });
                    return Promise.resolve(S.write(plugin, 'Q33', {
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
        sourceSection: sourceSection,
        verdictSection: verdictSection,
        conflictSection: conflictSection,
        nearDupSection: nearDupSection,
        mergeSection: mergeSection,
        verifySection: verifySection,
        exportSection: exportSection,
        PAGES: PAGES
    });
});