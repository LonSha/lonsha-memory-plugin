/* ============================================================
 * injection-explain-page.js - [L29-BA2] 注入可解释性（六件成对）
 * ------------------------------------------------------------
 * 本包不实现第二份裁剪/回执算法：回执一律由 injection-receipt.js
 * 的 deriveReceipt() 派生（六类量、identity、resident 都是那一份）。
 * 这里只把回执与调用方提供的三件外部事实接成玩家可读的解释页：
 *   1) 注入回执    deriveReceipt 的原样读数
 *   2) 来源归因    按 block.source 分组，读每组的保留/丢弃/不可归因
 *   3) 裁剪原因    逐块给出 fits-budget / over-budget / hard-truncated / unattributable
 *   4) 预算占用    载荷、预算、溢出量、token 口径
 *   5) 缓存命中    hit / key / reason（未提供判 absent，不冒充 miss）
 *   6) 退休原因    retired 清单（未提供判 absent，空清单判 empty）
 *
 * 纪律：
 *   - 回执不可测时逐块记 unknown，不退回 includes 反推；
 *   - 缓存未提供与缓存 miss 是两件事（absent vs ok(hit:false)）；
 *   - 退休清单未提供与「查了没有退休」是两件事（absent vs empty）；
 *   - 页面读数只来自 buildExplain，页面不自己再算一遍。
 * ============================================================ */
(function (root, factory) {
    var api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (typeof window !== 'undefined') window.LonShaInjectionExplain = api;
    if (typeof globalThis !== 'undefined') globalThis.LonShaInjectionExplain = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
    'use strict';
    var VERSION = '1.0.0';
    function objOf(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v === null || v === undefined ? '' : String(v); }
    function numOf(v) { if (v === null || v === undefined || v === '') return null; var n = Number(v); return isFinite(n) ? n : null; }
    function receiptOf() {
        if (typeof window !== 'undefined' && window.LonShaInjectionReceipt) return window.LonShaInjectionReceipt;
        if (typeof globalThis !== 'undefined' && globalThis.LonShaInjectionReceipt) return globalThis.LonShaInjectionReceipt;
        return null;
    }
    function storeOf() {
        if (typeof window !== 'undefined' && window.LonShaPlayerFacesStore) return window.LonShaPlayerFacesStore;
        if (typeof globalThis !== 'undefined' && globalThis.LonShaPlayerFacesStore) return globalThis.LonShaPlayerFacesStore;
        return null;
    }
    /** 候选块归一：字符串或对象都收；缺来源记 (unlabeled)，不猜。 */
    function blocksOf(snapshot) {
        return listOf(snapshot && snapshot.blocks).map(function (b, i) {
            if (typeof b === 'string') return { i: i, text: b, source: '(unlabeled)', resident: false, trimReason: '', retired: false };
            var o = objOf(b) ? b : {};
            return {
                i: i,
                text: textOf(o.text),
                source: textOf(o.source) || '(unlabeled)',
                resident: o.resident === true,
                trimReason: textOf(o.trimReason),
                retired: o.retired === true
            };
        });
    }
    /* ---------- 1) 回执 ---------- */
    function receiptSection(receipt) {
        var q = objOf(receipt.quantities) ? receipt.quantities : {};
        var why = objOf(receipt.quantitiesWhy) ? receipt.quantitiesWhy : {};
        var keys = ['candidateChars', 'payloadChars', 'droppedBlockChars', 'trimReductionChars', 'budgetOverflowChars', 'unknownChars'];
        var rows = keys.map(function (k) {
            return { metric: k, value: numOf(q[k]) === null ? '不可测' : q[k], why: textOf(why[k]) };
        });
        var from = textOf(receipt.identity && receipt.identity.from);
        return {
            face: from === 'unknown' ? 'empty' : 'ok',
            from: from,
            rows: rows,
            text: from === 'unknown' ? '裁剪回执不可用：逐块归因不可测（不倒推）。' : ('回执来源 ' + from + '。')
        };
    }
    /* ---------- 2) 来源归因 ---------- */
    function sourceSection(receipt, blocks) {
        var bySource = {};
        listOf(receipt.blocks).forEach(function (b) {
            var src = blocks[b.i] ? blocks[b.i].source : '(unlabeled)';
            if (!bySource[src]) bySource[src] = { source: src, blocks: 0, kept: 0, dropped: 0, partial: 0, unknown: 0, chars: 0 };
            var g = bySource[src];
            g.blocks += 1;
            g.chars += b.chars;
            if (b.state === 'kept') g.kept += 1;
            else if (b.state === 'dropped') g.dropped += 1;
            else if (b.state === 'partial') g.partial += 1;
            else if (b.state === 'unknown') g.unknown += 1;
        });
        var rows = Object.keys(bySource).map(function (k) { return bySource[k]; });
        var from = textOf(receipt.identity && receipt.identity.from);
        return {
            face: from === 'unknown' ? 'empty' : (rows.length ? 'ok' : 'empty'),
            rows: rows,
            text: from === 'unknown' ? '来源归因挂在不可测的回执上：只列出候选来源，不判保留。' : ''
        };
    }
    /* ---------- 3) 裁剪原因 ---------- */
    function trimSection(receipt, blocks) {
        var from = textOf(receipt.identity && receipt.identity.from);
        var rows = [];
        listOf(receipt.blocks).forEach(function (b) {
            if (b.state === 'empty') return;
            var reason;
            if (b.state === 'kept') reason = 'fits-budget';
            else if (b.state === 'partial') reason = 'hard-truncated';
            else if (b.state === 'dropped') reason = textOf(blocks[b.i] && blocks[b.i].trimReason) || 'over-budget';
            else reason = 'unattributable';
            rows.push({ index: b.i, source: blocks[b.i] ? blocks[b.i].source : '(unlabeled)', state: b.state, reason: reason, chars: b.chars });
        });
        return {
            face: from === 'unknown' ? 'empty' : 'ok',
            rows: rows,
            text: from === 'unknown' ? '裁剪是否发生不可测：逐块原因不猜。' : ''
        };
    }
    /* ---------- 4) 预算占用 ---------- */
    function budgetSection(snapshot, receipt) {
        var q = objOf(receipt.quantities) ? receipt.quantities : {};
        var cap = objOf(receipt.capacity) ? receipt.capacity : {};
        var payload = numOf(q.payloadChars);
        var budget = numOf(cap.budget);
        var overflow = numOf(q.budgetOverflowChars);
        var rows = [
            { metric: 'payloadChars', value: payload === null ? '不可测' : payload },
            { metric: 'budget', value: budget === null ? '不可测' : budget },
            { metric: 'budgetOverflowChars', value: overflow === null ? '不可测' : overflow },
            { metric: 'tokenBudget', value: numOf(cap.tokenBudget) === null ? '未提供' : cap.tokenBudget },
            { metric: 'tokenSource', value: textOf(cap.tokenSource) || '未提供' },
            { metric: 'strategy', value: textOf(cap.strategy) || '未提供' }
        ];
        return {
            face: (payload === null || budget === null) ? 'empty' : 'ok',
            overBudget: overflow !== null && overflow > 0,
            rows: rows,
            text: (payload === null || budget === null) ? '载荷或预算不可测：占用比不硬算。' : ''
        };
    }
    /* ---------- 5) 缓存命中 ---------- */
    function cacheSection(snapshot) {
        if (!Object.prototype.hasOwnProperty.call(snapshot, 'cache')) {
            return { face: 'absent', hit: null, rows: [], text: '调用方没有提供缓存读数：没给不等于没命中。' };
        }
        var c = objOf(snapshot.cache) ? snapshot.cache : null;
        if (!c) return { face: 'absent', hit: null, rows: [], text: '缓存读数为空：没给不等于没命中。' };
        var hit = (c.hit === true) ? true : ((c.hit === false) ? false : null);
        var rows = [
            { metric: 'hit', value: hit === null ? '不可测' : (hit ? '是' : '否') },
            { metric: 'key', value: textOf(c.key) || '未提供' },
            { metric: 'reason', value: textOf(c.reason) || '未提供' }
        ];
        return {
            face: hit === null ? 'empty' : 'ok',
            hit: hit,
            rows: rows,
            text: hit === null ? '缓存命中不可测：不按 miss 记账。' : ''
        };
    }
    /* ---------- 6) 退休原因 ---------- */
    function retirementSection(snapshot) {
        if (!Object.prototype.hasOwnProperty.call(snapshot, 'retired')) {
            return { face: 'absent', rows: [], text: '调用方没有提供退休清单：没给不等于没有退休。' };
        }
        var rows = listOf(snapshot.retired).map(function (r, i) {
            var o = objOf(r) ? r : {};
            return { id: textOf(o.id) || ('#' + (i + 1)), reason: textOf(o.reason) || '未给原因' };
        });
        return {
            face: rows.length ? 'ok' : 'empty',
            rows: rows,
            text: rows.length ? '' : '本轮没有退休记忆（查过了，是空清单）。'
        };
    }
    /* ---------- 组合 ---------- */
    function buildExplain(snapshot) {
        var s = objOf(snapshot) ? snapshot : null;
        if (!s) {
            return {
                face: 'empty', reason: 'no-snapshot', text: '还没有注入快照：没量过不等于没有注入。',
                sections: { receipt: { face: 'empty', rows: [] }, source: { face: 'empty', rows: [] }, trim: { face: 'empty', rows: [] }, budget: { face: 'empty', rows: [] }, cache: { face: 'empty', rows: [] }, retirement: { face: 'empty', rows: [] } },
                receipt: null, summary: null
            };
        }
        var R = receiptOf();
        if (!R || typeof R.deriveReceipt !== 'function') {
            return {
                face: 'absent', reason: 'receipt-kernel-absent', text: 'injection-receipt.js 没进装载面：回执无法派生（不是「没有注入」）。',
                sections: { receipt: { face: 'absent', rows: [] }, source: { face: 'absent', rows: [] }, trim: { face: 'absent', rows: [] }, budget: { face: 'absent', rows: [] }, cache: { face: 'absent', rows: [] }, retirement: { face: 'absent', rows: [] } },
                receipt: null, summary: null
            };
        }
        var blocks = blocksOf(s);
        var residentIdx = [];
        blocks.forEach(function (b) { if (b.resident) residentIdx.push(b.i); });
        var receipt = R.deriveReceipt({
            trace: s.trace || null,
            blocks: blocks.map(function (b) { return b.text; }),
            payloadText: s.payloadText,
            preTrimChars: s.preTrimChars,
            budget: s.budget,
            tokenBudget: s.tokenBudget,
            tokenSource: s.tokenSource,
            strategy: s.strategy,
            residentIdx: residentIdx,
            frame: s.frame
        });
        var sections = {
            receipt: receiptSection(receipt),
            source: sourceSection(receipt, blocks),
            trim: trimSection(receipt, blocks),
            budget: budgetSection(s, receipt),
            cache: cacheSection(s),
            retirement: retirementSection(s)
        };
        var id = receipt.identity || {};
        var summary = {
            blocks: numOf(id.blocks),
            kept: numOf(id.keptBlocks),
            dropped: numOf(id.droppedBlocks),
            partial: numOf(id.partialBlocks),
            unknown: numOf(id.unknownBlocks),
            sources: sections.source.rows.length,
            cacheHit: sections.cache.hit,
            retired: sections.retirement.rows.length
        };
        var lines = [];
        lines.push('候选 ' + textOf(id.blocks) + ' 块：保留 ' + textOf(id.keptBlocks) + '，丢弃 ' + textOf(id.droppedBlocks) + '，切半 ' + textOf(id.partialBlocks) + '，不可归因 ' + textOf(id.unknownBlocks) + '。');
        if (sections.receipt.from === 'unknown') lines.push('回执：不可测（逐块不判，不倒推）。');
        if (sections.budget.face === 'ok') lines.push('预算：载荷 ' + textOf(sections.budget.rows[0].value) + ' / 预算 ' + textOf(sections.budget.rows[1].value) + (sections.budget.overBudget ? '（超预算）' : '（未超）') + '。');
        if (sections.cache.face === 'absent') lines.push('缓存：未提供读数（不等于没命中）。');
        else if (sections.cache.face === 'empty') lines.push('缓存：命中不可测。');
        else lines.push('缓存：' + (sections.cache.hit ? '命中' : '未命中') + '。');
        if (sections.retirement.face === 'absent') lines.push('退休：未提供清单（不等于没有退休）。');
        else if (sections.retirement.face === 'empty') lines.push('退休：空清单。');
        else lines.push('退休：' + sections.retirement.rows.length + ' 条。');
        return {
            face: 'ok',
            reason: '',
            sections: sections,
            receipt: receipt,
            summary: summary,
            text: lines.join('\n')
        };
    }
    /* ---------- 页面 Q2 ---------- */
    var PAGES = {
        Q2: {
            id: 'Q2',
            title: '注入解释',
            plan: 'L29-BA2',
            engine: { global: 'LonShaInjectionExplain', part: 'buildExplain', file: 'injection-explain-page.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到注入快照（不是「没有注入」）。');
                var snap = (env.plugin.engine && env.plugin.engine.injectionExplainSnapshot) || env.plugin.injectionExplainSnapshot || null;
                if (!snap) return kit.blank('empty', this.title, '还没有注入快照：没量过不等于没有注入。');
                var report = buildExplain(snap);
                if (report.face === 'absent') return kit.blank('absent', this.title, report.text);
                var sec = report.sections;
                var toRows = function (rows, cols) {
                    return rows.map(function (r) {
                        var out = {};
                        cols.forEach(function (c) { out[c] = r[c]; });
                        return out;
                    });
                };
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '候选块', value: report.summary.blocks === null ? '不可测' : report.summary.blocks },
                        { label: '丢弃', value: report.summary.dropped === null ? '不可测' : report.summary.dropped },
                        { label: '来源', value: report.summary.sources },
                        { label: '缓存', value: sec.cache.face === 'ok' ? (sec.cache.hit ? '命中' : '未命中') : '未提供' }
                    ],
                    sections: [
                        { kind: 'table', title: '注入回执', columns: [{ key: 'metric', label: '量' }, { key: 'value', label: '值' }, { key: 'why', label: '口径/原因' }], rows: sec.receipt.rows, emptyText: '没有回执读数。' },
                        { kind: 'table', title: '来源归因', columns: [{ key: 'source', label: '来源' }, { key: 'blocks', label: '块' }, { key: 'kept', label: '保留' }, { key: 'dropped', label: '丢弃' }, { key: 'unknown', label: '不可归因' }], rows: toRows(sec.source.rows, ['source', 'blocks', 'kept', 'dropped', 'unknown']), emptyText: '没有来源读数。' },
                        { kind: 'table', title: '裁剪原因', columns: [{ key: 'source', label: '来源' }, { key: 'state', label: '状态' }, { key: 'reason', label: '原因' }, { key: 'chars', label: '字符' }], rows: toRows(sec.trim.rows, ['source', 'state', 'reason', 'chars']), emptyText: '没有裁剪记录。' },
                        { kind: 'table', title: '预算占用', columns: [{ key: 'metric', label: '项' }, { key: 'value', label: '值' }], rows: sec.budget.rows, emptyText: '没有预算读数。' },
                        { kind: 'table', title: '缓存命中', columns: [{ key: 'metric', label: '项' }, { key: 'value', label: '值' }], rows: sec.cache.rows, emptyText: '未提供缓存读数。' },
                        { kind: 'table', title: '退休原因', columns: [{ key: 'id', label: '记忆' }, { key: 'reason', label: '原因' }], rows: sec.retirement.rows, emptyText: '未提供退休清单。' }
                    ],
                    notes: report.text.split('\n'),
                    actions: [
                        { id: 'pin', label: '把本轮注入回执钉住' }
                    ]
                });
            },
            run: function (plugin, actId) {
                var S = storeOf();
                if (!S) return Promise.resolve({ ok: false, persisted: false, reason: 'store-absent' });
                if (!plugin) return Promise.resolve({ ok: false, persisted: false, reason: 'plugin-absent' });
                var snap = (plugin.engine && plugin.engine.injectionExplainSnapshot) || plugin.injectionExplainSnapshot || null;
                if (!snap) return Promise.resolve({ ok: false, persisted: false, reason: 'no-snapshot' });
                var report = buildExplain(snap);
                if (report.face === 'absent') return Promise.resolve({ ok: false, persisted: false, reason: 'receipt-kernel-absent' });
                if (actId === 'pin') {
                    return S.write(plugin, 'Q2', {
                        pinned: { at: Date.now(), from: report.sections.receipt.from, summary: report.summary }
                    });
                }
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };
    return Object.freeze({
        VERSION: VERSION,
        buildExplain: buildExplain,
        PAGES: PAGES
    });
});