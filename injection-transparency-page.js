/* ============================================================
 * injection-transparency-page.js - L29-EA9 注入透明
 *
 * 【治的欠债】注入回执（M-O3 / v3.298.0）已经把六类量、判据来源、逐块归因
 *   算清了，但只有调试口能看到。玩家问的是「这次到底塞了哪些、丢了哪些、
 *   丢了多少字符、有没有不可归因的部分」—— 页面上一个字都没有。
 *
 * 【六件事】六类量 / 判据来源 / 逐块归因 / 不可归因 / 容量口径 / 导出。
 *
 * 【四条纪律】
 *   (1) 六类量分列：候选、载荷、丢块、裁剪减、超预算、未知，各按自己的口径写，
 *       绝不互相折算（丢块字符与裁剪减少本来就不相等）。
 *   (2) 不可测就写不可测：量取不到写 null + 原因，不写 0。
 *   (3) 判据缺席要列红：块级归因不可用（unknown）是真缺陷 —— 这时「谁留下了」
 *       没有真源，必须让页面红起来。
 *   (4) 渲染不落盘：写回执只在 run 里。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaInjectionTransparencyPage = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    var VERSION = '1.0.0-l29ea9';
    var MAX_ROWS = 40;
    var LEAK = /(\/home\/|node_modules|undefined|\[object Object\])/;
    var QUANTITY_LABEL = {
        candidateChars: '候选字符',
        payloadChars: '载荷字符',
        droppedBlockChars: '丢块字符',
        trimReductionChars: '裁剪减少',
        budgetOverflowChars: '超预算',
        unknownChars: '不可归因'
    };
    var STATE_LABEL = { kept: '留下', dropped: '整块丢', partial: '切半', unknown: '不可判', empty: '空块' };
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
        return eng ? objOf(eng.injection) : null;
    }
    function kernelOf(src) { return objOf(src && src.kernel) || globalOf('LonShaInjectionReceipt'); }
    function storeOf() { return globalOf('LonShaPlayerFacesStore'); }
    function receiptOf(src) {
        var K = kernelOf(src);
        if (!K || typeof K.deriveReceipt !== 'function') return { receipt: null, reason: 'kernel-absent' };
        if (!Array.isArray(src && src.blocks)) return { receipt: null, reason: 'blocks-absent' };
        var rc = null;
        try {
            rc = objOf(K.deriveReceipt({
                trace: src.trace, blocks: src.blocks,
                payloadText: src.payloadText, preTrimChars: src.preTrimChars,
                budget: src.budget, now: src.now
            }));
        } catch (e) { rc = null; }
        if (!rc) return { receipt: null, reason: 'kernel-failed' };
        return { receipt: rc, reason: '' };
    }
    /* ---------------- 1) 六类量 ---------------- */
    function quantitiesSection(rc) {
        var q = objOf(rc.quantities) || {};
        var why = objOf(rc.quantitiesWhy) || {};
        var keys = ['candidateChars', 'payloadChars', 'droppedBlockChars', 'trimReductionChars', 'budgetOverflowChars', 'unknownChars'];
        var rows = keys.map(function (k) {
            var n = numOf(q[k]);
            return {
                name: QUANTITY_LABEL[k],
                value: n === null ? '不可测' : textOf(n),
                why: clip(why[k], 48) || (n === null ? '量取不到，不写 0' : '')
            };
        });
        var measured = keys.filter(function (k) { return numOf(q[k]) !== null; }).length;
        return {
            face: 'ok', rows: rows, verdict: 'measured',
            measured: measured, candidateChars: numOf(q.candidateChars) || 0,
            payloadChars: numOf(q.payloadChars), droppedBlockChars: numOf(q.droppedBlockChars),
            unknownChars: numOf(q.unknownChars) || 0, blockers: [],
            text: (textOf(measured) + ' / 6 类量有数；载荷 ' + (numOf(q.payloadChars) === null ? '不可测' : textOf(q.payloadChars))
                + '、候选 ' + textOf(numOf(q.candidateChars) || 0) + '、丢块 '
                + (numOf(q.droppedBlockChars) === null ? '不可测' : textOf(q.droppedBlockChars))
                + '、裁剪减少 ' + (numOf(q.trimReductionChars) === null ? '不可测' : textOf(q.trimReductionChars))
                + '、不可归因 ' + textOf(numOf(q.unknownChars) || 0) + '。各量口径不同，不互相折算。')
        };
    }
    /* ---------------- 2) 判据来源 ---------------- */
    function identitySection(rc) {
        var id = objOf(rc.identity) || {};
        var from = textOf(id.from) || 'unknown';
        var blocker = from === 'unknown';
        var rows = [
            { item: '判据来源', value: from, note: from === 'no-trim' ? '未发生裁剪，整批原样注入' : (from === 'trace' ? '块级清单可用' : (from === 'trace-span' ? '硬截断按区间判' : '不可用，不倒推')) },
            { item: '规模自证', value: textOf(id.scaleFrom) || '(未自证)', note: textOf(id.why) || '(通过)' },
            { item: '块数', value: textOf(numOf(id.blocks) || 0), note: '空块 ' + textOf(numOf(id.emptyBlocks) || 0) + ' 个不计入归因' },
            { item: '留下 / 丢 / 切半', value: textOf(numOf(id.keptBlocks) === null ? '不可测' : textOf(id.keptBlocks)) + ' / '
                + textOf(numOf(id.droppedBlocks) === null ? '不可测' : textOf(id.droppedBlocks)) + ' / '
                + textOf(numOf(id.partialBlocks) === null ? '不可测' : textOf(id.partialBlocks)), note: '不可判 ' + textOf(numOf(id.unknownBlocks) || 0) + ' 块' }
        ];
        return {
            face: blocker ? 'error' : 'ok',
            rows: rows, verdict: from, from: from,
            unknownBlocks: numOf(id.unknownBlocks) || 0,
            blockers: blocker ? ['attribution-unknown'] : [],
            text: blocker
                ? ('块级归因不可用（' + textOf(id.why) + '）：这一批「谁留下了」没有真源，**不许按文本反推**。')
                : ('判据来源 ' + from + (id.scaleFrom ? ('（规模自证 ' + textOf(id.scaleFrom) + '）') : '') + '：块级归因可用。')
        };
    }
    /* ---------------- 3) 逐块归因 ---------------- */
    function blocksSection(src, rc) {
        var blocks = listOf(rc.blocks);
        if (!blocks.length) {
            return { face: 'empty', rows: [], verdict: 'no-block', blockers: [], text: '没有候选块：不是「全部被丢」，是这一批本来就是空的。' };
        }
        var text = listOf(src && src.blocks);
        var rows = blocks.slice(0, MAX_ROWS).map(function (b) {
            return {
                i: textOf(b.i),
                chars: textOf(numOf(b.chars) || 0),
                state: STATE_LABEL[textOf(b.state)] || textOf(b.state),
                via: textOf(b.via),
                keptChars: numOf(b.keptChars) === null ? '不可测' : textOf(b.keptChars),
                preview: clip(text[b.i], 20)
            };
        });
        var truncated = blocks.length > MAX_ROWS ? blocks.length - MAX_ROWS : 0;
        return {
            face: 'ok', rows: rows, verdict: 'attributed', total: blocks.length, truncated: truncated, blockers: [],
            text: (textOf(blocks.length) + ' 块逐块归因：留下/整块丢/切半/不可判/空块 五态分列，切半记的是「入载荷的那部分」。'
                + (truncated ? ('只列前 ' + textOf(MAX_ROWS) + ' 块，还有 ' + textOf(truncated) + ' 块。') : ''))
        };
    }
    /* ---------------- 4) 不可归因 ---------------- */
    function unknownSection(rc) {
        var q = objOf(rc.quantities) || {};
        var id = objOf(rc.identity) || {};
        var unknownChars = numOf(q.unknownChars) || 0;
        var unknownBlocks = numOf(id.unknownBlocks) || 0;
        var rows = [
            { item: '不可归因字符', value: textOf(unknownChars), note: unknownChars ? '这些字符既不算留也不算丢' : '（测到的 0，不是没测）' },
            { item: '不可判块数', value: textOf(unknownBlocks), note: unknownBlocks ? '判据不足' : '(没有)' },
            { item: '反推？', value: '没有', note: '不按 includes 反推（未裁剪场景会偏向「全部留下」）' }
        ];
        return {
            face: 'ok', rows: rows, verdict: unknownChars ? 'unattributable' : 'attributable',
            unknownChars: unknownChars, unknownBlocks: unknownBlocks, blockers: [],
            text: unknownChars
                ? (textOf(unknownChars) + ' 字符 / ' + textOf(unknownBlocks) + ' 块不可归因：单列在这里，不掺进「丢了」或「留下」。')
                : '没有不可归因的字符（这是测到的 0）。'
        };
    }
    /* ---------------- 5) 容量口径 ---------------- */
    function capacitySection(src, rc) {
        var q = objOf(rc.quantities) || {};
        var d = objOf(rc.derived) || {};
        var budget = numOf(src && src.budget);
        var payload = numOf(q.payloadChars);
        var overflow = numOf(q.budgetOverflowChars);
        var frame = numOf(d.frameChars);
        var rows = [
            { item: '预算', value: budget === null ? '(未给)' : textOf(budget), note: budget === null ? '预算未知不判超支' : '' },
            { item: '载荷', value: payload === null ? '不可测' : textOf(payload), note: payload === null ? '未给最终注入文本' : '' },
            { item: '超预算', value: overflow === null ? '不可测' : textOf(overflow), note: overflow ? '软预算下常驻保护可超' : '(未超)' },
            { item: '封装字符', value: frame === null ? '不可核算' : textOf(frame), note: '首尾说明 + 块间分隔符' },
            { item: '裁剪减少', value: numOf(q.trimReductionChars) === null ? '不可测' : textOf(numOf(q.trimReductionChars)), note: '含封装，与丢块字符本不相等' }
        ];
        return {
            face: 'ok', rows: rows,
            verdict: overflow ? 'over-budget' : (payload === null ? 'payload-unknown' : 'within-budget'),
            overflow: overflow || 0, frameChars: frame, blockers: [],
            text: (budget === null
                ? '预算没给：只报载荷与封装，不判超支。'
                : ('预算 ' + textOf(budget) + '，载荷 ' + (payload === null ? '不可测' : textOf(payload))
                    + (overflow ? ('，超 ' + textOf(overflow) + ' 字符（软预算）') : '，没有超')
                    + '；封装字符 ' + (frame === null ? '不可核算' : textOf(frame)) + '（丢块字符与裁剪减少差的就是它）。'))
        };
    }
    /* ---------------- 6) 导出 ---------------- */
    function exportSection(rc, parts) {
        var K = kernelOf({});
        var lines = [];
        var line = '';
        if (K && typeof K.receiptLine === 'function') {
            try { line = textOf(K.receiptLine(rc)); } catch (e) { line = ''; }
        }
        lines.push('注入回执：' + (line || '(内核未给一行诊断)'));
        listOf(parts.quantities.rows).forEach(function (r) {
            lines.push('  ' + r.name + '：' + r.value + (r.why ? ('（' + r.why + '）') : ''));
        });
        lines.push('判据：' + textOf(parts.identity.text));
        lines.push('不可归因：' + textOf(parts.unknown.text));
        lines.push('容量：' + textOf(parts.capacity.text));
        listOf(parts.blocks.rows).forEach(function (r) {
            lines.push('  块 ' + r.i + ' [' + r.state + '] ' + r.chars + ' 字符，入载荷 ' + r.keptChars);
        });
        /* 原文逐条落纸（前 10 条）：查漏靠的就是这些原文 —— 只写读数不写原文，
         * "导出里有没有路径/对象串" 这件事根本查不出来（EA5/EA6 都踩过）。 */
        listOf(parts.sourceBlocks).slice(0, 10).forEach(function (t, i) {
            lines.push('  原文 ' + textOf(i) + '：' + clip(t, 40));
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
        if (!src) return absentView('source-absent', '宿主没给注入源（engine.injection）：读不到回执，不假装「这次什么都没注入」。');
        var got = receiptOf(src);
        if (!got.receipt) {
            return {
                face: 'absent', reason: got.reason, sections: {}, summary: { blockers: [got.reason] },
                text: got.reason === 'kernel-absent'
                    ? '注入回执内核（LonShaInjectionReceipt）没装上：不自己数一遍字符糊弄。'
                    : got.reason === 'blocks-absent'
                        ? '宿主没给候选块（engine.injection.blocks 数组）：空批与「没加载」不能同形。'
                        : '回执派生失败：六类量拿不到，不按「全部留下」处理。'
            };
        }
        var rc = got.receipt;
        var quantities = quantitiesSection(rc);
        var identity = identitySection(rc);
        var blocks = blocksSection(src, rc);
        var unknown = unknownSection(rc);
        var capacity = capacitySection(src, rc);
        var exp = exportSection(rc, { quantities: quantities, identity: identity, blocks: blocks, unknown: unknown, capacity: capacity, sourceBlocks: listOf(src.blocks) });
        var sections = { quantities: quantities, identity: identity, blocks: blocks, unknown: unknown, capacity: capacity, export: exp };
        var blockers = [];
        Object.keys(sections).forEach(function (key) {
            listOf(sections[key].blockers).forEach(function (b) { if (blockers.indexOf(b) === -1) blockers.push(b); });
        });
        var summary = {
            version: VERSION,
            blocks: numOf(blocks.total) || 0,
            from: textOf(identity.from),
            payloadChars: numOf(quantities.payloadChars),
            unknownChars: numOf(quantities.unknownChars) || 0,
            overflow: numOf(capacity.overflow) || 0,
            frameChars: numOf(capacity.frameChars),
            blockers: blockers
        };
        return {
            face: blockers.length ? 'error' : (summary.blocks ? 'ok' : 'empty'),
            reason: blockers.length ? 'blocked' : (summary.blocks ? 'ok' : 'no-block'),
            sections: sections, summary: summary,
            text: ('注入 ' + summary.blocks + ' 块；判据 ' + summary.from + '；'
                + (summary.payloadChars === null ? '载荷不可测' : ('载荷 ' + summary.payloadChars + ' 字符')) + '；不可归因 '
                + summary.unknownChars + ' 字符；超预算 ' + summary.overflow + ' 字符；'
                + (summary.frameChars === null ? '封装字符不可核算' : ('封装 ' + summary.frameChars + ' 字符')) + '。'
                + (blockers.length ? ('待修：' + blockers.join('、') + '。') : '六项全绿。'))
        };
    }
    var PAGES = {
        Q27: {
            id: 'Q27',
            title: '注入透明',
            plan: 'L29-EA9',
            engine: { global: 'LonShaInjectionTransparencyPage', part: 'buildView', file: 'injection-transparency-page.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到注入回执（不是「什么都没注入」）。');
                var view = buildView(env.plugin);
                if (view.face !== 'ok' && view.face !== 'empty') return kit.blank(view.face === 'error' ? 'error' : 'absent', this.title, view.text);
                if (view.face === 'empty') return kit.blank('empty', this.title, view.text);
                var s = view.sections;
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '块', value: view.summary.blocks },
                        { label: '判据', value: view.summary.from },
                        { label: '载荷', value: view.summary.payloadChars === null ? '不可测' : view.summary.payloadChars },
                        { label: '不可归因', value: view.summary.unknownChars },
                        { label: '超预算', value: view.summary.overflow },
                        { label: '封装', value: view.summary.frameChars === null ? '?' : view.summary.frameChars }
                    ],
                    sections: [
                        { kind: 'table', title: '六类量', columns: [{ key: 'name', label: '量' }, { key: 'value', label: '值' }, { key: 'why', label: '口径 / 原因' }], rows: s.quantities.rows, emptyText: s.quantities.text },
                        { kind: 'table', title: '判据来源', columns: [{ key: 'item', label: '项' }, { key: 'value', label: '值' }, { key: 'note', label: '说明' }], rows: s.identity.rows, emptyText: s.identity.text },
                        { kind: 'table', title: '逐块归因', columns: [{ key: 'i', label: '#' }, { key: 'chars', label: '字符' }, { key: 'state', label: '状态' }, { key: 'via', label: '判据' }, { key: 'keptChars', label: '入载荷' }, { key: 'preview', label: '预览' }], rows: s.blocks.rows, emptyText: s.blocks.text },
                        { kind: 'table', title: '不可归因', columns: [{ key: 'item', label: '项' }, { key: 'value', label: '值' }, { key: 'note', label: '说明' }], rows: s.unknown.rows, emptyText: s.unknown.text },
                        { kind: 'table', title: '容量口径', columns: [{ key: 'item', label: '项' }, { key: 'value', label: '值' }, { key: 'note', label: '说明' }], rows: s.capacity.rows, emptyText: s.capacity.text },
                        { kind: 'table', title: '导出', columns: [{ key: 'line', label: '行' }, { key: 'text', label: '内容' }], rows: s.export.rows, emptyText: s.export.text }
                    ],
                    notes: view.text.split('\n'),
                    actions: [
                        { id: 'save-receipt', label: '落盘注入回执读数' },
                        { id: 'save-export', label: '落盘注入回执导出' }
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
                if (actId === 'save-receipt') {
                    if (!view.summary.blocks) return Promise.resolve({ ok: false, persisted: false, reason: 'no-block' });
                    if (view.summary.blockers.length) return Promise.resolve({ ok: false, persisted: false, reason: 'blocked', blockers: view.summary.blockers });
                    if (view.summary.payloadChars === null) return Promise.resolve({ ok: false, persisted: false, reason: 'payload-unknown' });
                    return Promise.resolve(S.write(plugin, 'Q27', {
                        receipt: {
                            at: Date.now(), blocks: view.summary.blocks, from: view.summary.from,
                            payloadChars: view.summary.payloadChars, unknownChars: view.summary.unknownChars,
                            overflow: view.summary.overflow
                        }
                    })).then(function (w) {
                        return { ok: !!w.ok, persisted: !!w.persisted, payloadChars: view.summary.payloadChars, write: w };
                    });
                }
                if (actId === 'save-export') {
                    var ex = view.sections.export;
                    if (ex.verdict !== 'exported') return Promise.resolve({ ok: false, persisted: false, reason: ex.verdict });
                    return Promise.resolve(S.write(plugin, 'Q27', {
                        export: { at: Date.now(), bytes: ex.bytes, blocks: view.summary.blocks }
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
        quantitiesSection: quantitiesSection,
        identitySection: identitySection,
        blocksSection: blocksSection,
        unknownSection: unknownSection,
        capacitySection: capacitySection,
        exportSection: exportSection,
        PAGES: PAGES
    });
});