/* ============================================================
 * import-adjudication-page.js - [L29-BA5] 导入裁决（六件成对）
 * ------------------------------------------------------------
 * 本包不实现第二套裁决算法：五档判定与写入一律走
 * memory-migrate-pack.js 的 precheckImport()/applyImport()。
 * 这里只把裁决装成玩家可操作的页面：
 *   1) 五档判定    add / conflict / identical / unrecognized / tombstoned
 *   2) 逐行动作    decisionsApplied 逐条记录（keep-local/use-pack/keep-both）
 *   3) 批量策略    apply-policy 一次把同一策略套到全部冲突
 *   4) 冲突预览    precheck 的 conflicts 逐行列出，不自动覆盖
 *   5) 执行回执    applyImport 的 report 逐项
 *   6) 整批撤销    写入前先留 undo 点，undo 动作把上一份本地状态交回
 *
 * 纪律：
 *   - 校验失败判 rejected 并点名原因，不静默吞；
 *   - 未给决策的冲突记 pending，不默认替玩家选；
 *   - undo 点只在真写入成功后留下；没有 undo 点时不假装能撤销；
 *   - 写动作失败自证 persisted:false。
 * ============================================================ */
(function (root, factory) {
    var api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (typeof window !== 'undefined') window.LonShaImportAdjudicationPage = api;
    if (typeof globalThis !== 'undefined') globalThis.LonShaImportAdjudicationPage = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
    'use strict';
    var VERSION = '1.0.0';
    var DECISIONS = ['keep-local', 'use-pack', 'keep-both'];
    function objOf(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v === null || v === undefined ? '' : String(v); }
    function migratePackOf() {
        if (typeof window !== 'undefined' && window.LonShaMigratePack) return window.LonShaMigratePack;
        if (typeof globalThis !== 'undefined' && globalThis.LonShaMigratePack) return globalThis.LonShaMigratePack;
        return null;
    }
    function storeOf() {
        if (typeof window !== 'undefined' && window.LonShaPlayerFacesStore) return window.LonShaPlayerFacesStore;
        if (typeof globalThis !== 'undefined' && globalThis.LonShaPlayerFacesStore) return globalThis.LonShaPlayerFacesStore;
        return null;
    }
    function srcOf(plugin) {
        if (!plugin) return null;
        if (plugin.engine && objOf(plugin.engine.importAdjudication)) return plugin.engine.importAdjudication;
        if (objOf(plugin.importAdjudication)) return plugin.importAdjudication;
        return null;
    }
    function buildView(plugin) {
        var src = srcOf(plugin);
        if (!src) return { face: 'absent', reason: 'source-absent', text: '宿主没有给裁决输入：导入裁决不在装载面（不是「没有冲突」）。', sections: {}, summary: null };
        var M = migratePackOf();
        if (!M || typeof M.precheckImport !== 'function') return { face: 'absent', reason: 'migrate-kernel-absent', text: 'memory-migrate-pack.js 没进装载面：裁决不可用。', sections: {}, summary: null };
        var pre = M.precheckImport(src.pack, src.local);
        if (!pre.ok) {
            return { face: 'rejected', reason: textOf(pre.reason), text: '整包被拒：' + textOf(pre.reason), sections: {}, summary: null };
        }
        var decisions = objOf(src.decisions) ? src.decisions : {};
        var apply = M.applyImport(src.pack, src.local, decisions);
        var verdictRows = [
            { verdict: 'add', count: pre.counts.add },
            { verdict: 'conflict', count: pre.counts.conflict },
            { verdict: 'identical', count: pre.counts.identical },
            { verdict: 'unrecognized', count: pre.counts.unrecognized },
            { verdict: 'tombstoned', count: pre.counts.tombstoned }
        ];
        var conflictRows = listOf(pre.conflicts).map(function (c) {
            return { key: textOf(c.key), char: textOf(c.char), layer: textOf(c.layer), id: textOf(c.item && c.item.id), localText: textOf(c.local && c.local.text) };
        });
        var decisionRows = listOf(apply.decisionsApplied).map(function (d) { return { key: textOf(d.key), decision: textOf(d.decision) }; });
        listOf(apply.pending).forEach(function (p) { decisionRows.push({ key: textOf(p.key), decision: 'pending' }); });
        var receiptRows = Object.keys(apply.report).map(function (k) { return { metric: k, value: apply.report[k] }; });
        var undo = null;
        var S = storeOf();
        var saved = (S && typeof S.read === 'function') ? (S.read(plugin, 'Q5') || {}) : {};
        if (objOf(saved.undo)) undo = { face: 'ok', at: saved.undo.at, rows: [{ metric: 'undoAt', value: textOf(saved.undo.at) }, { metric: 'policy', value: textOf(saved.policy) || '未记录' }] };
        else undo = { face: 'empty', at: null, rows: [], text: '还没有撤销点：本批尚未执行写入。' };
        var sections = {
            verdicts: { face: 'ok', rows: verdictRows },
            conflicts: { face: conflictRows.length ? 'ok' : 'empty', rows: conflictRows, text: conflictRows.length ? '' : '没有冲突（测到的 0）。' },
            decisions: { face: decisionRows.length ? 'ok' : 'empty', rows: decisionRows, text: decisionRows.length ? '' : '还没有裁决记录。' },
            policy: { face: 'ok', conflictCount: pre.counts.conflict, options: DECISIONS.slice() },
            receipt: { face: apply.ok ? 'ok' : 'rejected', rows: receiptRows },
            undo: undo
        };
        var summary = {
            add: pre.counts.add, conflict: pre.counts.conflict, identical: pre.counts.identical,
            unrecognized: pre.counts.unrecognized, tombstoned: pre.counts.tombstoned,
            pending: apply.report.pending, written: apply.report.written, undo: undo.face === 'ok'
        };
        var lines = [];
        lines.push('五档：新增 ' + summary.add + '，冲突 ' + summary.conflict + '，相同 ' + summary.identical + '，不可识别 ' + summary.unrecognized + '，已墓碑 ' + summary.tombstoned + '。');
        lines.push('本批写入 ' + summary.written + '，待裁决 ' + summary.pending + '。');
        if (summary.undo) lines.push('已有撤销点，可整批回退。');
        return { face: 'ok', reason: '', sections: sections, summary: summary, text: lines.join('\n'), pre: pre, apply: apply };
    }
    var PAGES = {
        Q5: {
            id: 'Q5',
            title: '导入裁决',
            plan: 'L29-BA5',
            engine: { global: 'LonShaImportAdjudicationPage', part: 'buildView', file: 'import-adjudication-page.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到裁决输入（不是「没有冲突」）。');
                var view = buildView(env.plugin);
                if (view.face === 'absent') return kit.blank('absent', this.title, view.text);
                if (view.face === 'rejected') return kit.blank('error', this.title, view.text);
                var sec = view.sections;
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '新增', value: view.summary.add },
                        { label: '冲突', value: view.summary.conflict },
                        { label: '待裁决', value: view.summary.pending },
                        { label: '可撤销', value: view.summary.undo ? '是' : '否' }
                    ],
                    sections: [
                        { kind: 'table', title: '五档判定', columns: [{ key: 'verdict', label: '档' }, { key: 'count', label: '数' }], rows: sec.verdicts.rows, emptyText: '没有判定读数。' },
                        { kind: 'table', title: '冲突预览', columns: [{ key: 'key', label: '键' }, { key: 'char', label: '角色' }, { key: 'id', label: 'ID' }, { key: 'localText', label: '本地文本' }], rows: sec.conflicts.rows, emptyText: sec.conflicts.text || '没有冲突。' },
                        { kind: 'table', title: '逐行动作', columns: [{ key: 'key', label: '键' }, { key: 'decision', label: '裁决' }], rows: sec.decisions.rows, emptyText: sec.decisions.text || '还没有裁决。' },
                        { kind: 'table', title: '执行回执', columns: [{ key: 'metric', label: '项' }, { key: 'value', label: '值' }], rows: sec.receipt.rows, emptyText: '没有回执。' },
                        { kind: 'table', title: '撤销点', columns: [{ key: 'metric', label: '项' }, { key: 'value', label: '值' }], rows: sec.undo.rows, emptyText: sec.undo.text || '还没有撤销点。' }
                    ],
                    notes: view.text.split('\n'),
                    actions: [
                        { id: 'apply-policy', label: '按策略裁决全部冲突（值=keep-local|use-pack|keep-both）' },
                        { id: 'undo', label: '撤销本批（回到上一份本地状态）' }
                    ]
                });
            },
            run: function (plugin, actId, value) {
                var S = storeOf();
                if (!S) return Promise.resolve({ ok: false, persisted: false, reason: 'store-absent' });
                if (!plugin) return Promise.resolve({ ok: false, persisted: false, reason: 'plugin-absent' });
                var src = srcOf(plugin);
                if (!src) return Promise.resolve({ ok: false, persisted: false, reason: 'source-absent' });
                var M = migratePackOf();
                if (!M || typeof M.applyImport !== 'function') return Promise.resolve({ ok: false, persisted: false, reason: 'migrate-kernel-absent' });
                if (actId === 'apply-policy') {
                    var policy = textOf(value).trim();
                    if (DECISIONS.indexOf(policy) < 0) return Promise.resolve({ ok: false, persisted: false, reason: 'bad-policy', detail: policy || '(空)' });
                    var pre = M.precheckImport(src.pack, src.local);
                    if (!pre.ok) return Promise.resolve({ ok: false, persisted: false, reason: 'rejected', detail: textOf(pre.reason) });
                    var decisions = {};
                    listOf(pre.conflicts).forEach(function (c) { decisions[textOf(c.key)] = policy; });
                    var apply = M.applyImport(src.pack, src.local, decisions);
                    if (!apply.ok) return Promise.resolve({ ok: false, persisted: false, reason: textOf(apply.reason) || 'apply-failed' });
                    return S.write(plugin, 'Q5', {
                        receipt: { at: Date.now(), policy: policy, report: apply.report, decisionsApplied: apply.decisionsApplied },
                        undo: { at: Date.now(), local: src.local }
                    });
                }
                if (actId === 'undo') {
                    var saved = S.read(plugin, 'Q5') || {};
                    if (!objOf(saved.undo)) return Promise.resolve({ ok: false, persisted: false, reason: 'no-undo-point' });
                    return S.write(plugin, 'Q5', { restored: { at: Date.now(), local: saved.undo.local }, undo: null });
                }
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };
    return Object.freeze({ VERSION: VERSION, buildView: buildView, PAGES: PAGES });
});