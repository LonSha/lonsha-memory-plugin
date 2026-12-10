/* ============================================================
 * import-pipeline-page.js - [L29-BA4] 导入管线（六件成对）
 * ------------------------------------------------------------
 * 本包不实现第二套导入/校验算法：世界书、外部包、校验和、版本、
 * 合并预演一律走既有内核：
 *   memory-portability.js  fromWorldbook / fromForeignPack / verify / reconcile
 *   memory-migrate-pack.js verifyPack
 * 这里只把六件事接成一条玩家可见的导入预演页：
 *   1) 世界书导入    fromWorldbook -> 条目
 *   2) 外部包导入    fromForeignPack -> 条目
 *   3) 格式校验      verify(payload, checksum) 真比校验和
 *   4) 版本兼容      verifyPack(pack) 的 format/schema/sha 判定
 *   5) 映射预演      reconcile(existing, incoming) 五档计数
 *   6) 点名拒绝      malformed/empty/mismatch/rejected/conflict 各有原因
 *
 * 纪律：
 *   - 未提供某类输入判 absent，不冒充 empty；
 *   - 拒绝必须点名原因，不合并成「导入失败」；
 *   - 映射预演不写库，冲突单列交人裁决；
 *   - 写动作只保存预演读数，失败自证 persisted:false。
 * ============================================================ */
(function (root, factory) {
    var api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (typeof window !== 'undefined') window.LonShaImportPipelinePage = api;
    if (typeof globalThis !== 'undefined') globalThis.LonShaImportPipelinePage = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
    'use strict';
    var VERSION = '1.0.0';
    function objOf(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v === null || v === undefined ? '' : String(v); }
    function has(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
    function portabilityOf() {
        if (typeof window !== 'undefined' && window.LonShaMemoryPortability) return window.LonShaMemoryPortability;
        if (typeof globalThis !== 'undefined' && globalThis.LonShaMemoryPortability) return globalThis.LonShaMemoryPortability;
        return null;
    }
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
    function sourcesOf(plugin) {
        if (!plugin) return null;
        if (plugin.engine && objOf(plugin.engine.importSources)) return plugin.engine.importSources;
        if (objOf(plugin.importSources)) return plugin.importSources;
        return null;
    }
    function importSection(result, label) {
        if (!result) return { face: 'absent', items: 0, rows: [], text: label + '：未提供输入。' };
        if (result.face === 'ok') {
            return {
                face: 'ok', items: result.items.length,
                rows: result.items.slice(0, 20).map(function (x) {
                    return { id: textOf(x.id), subject: textOf(x.subject), source: textOf(x.source) };
                }),
                text: ''
            };
        }
        return {
            face: result.face === 'malformed' ? 'error' : 'empty',
            items: 0, rows: [],
            text: label + '：' + textOf(result.reason || result.face)
        };
    }
    function buildView(plugin) {
        var sources = sourcesOf(plugin);
        if (!sources) {
            return { face: 'absent', reason: 'sources-absent', text: '宿主没有给导入源：导入管线不在装载面（不是「没有可导入条目」）。', sections: {}, summary: null };
        }
        var P = portabilityOf();
        if (!P || typeof P.fromWorldbook !== 'function') {
            return { face: 'absent', reason: 'portability-kernel-absent', text: 'memory-portability.js 没进装载面：导入无法预演。', sections: {}, summary: null };
        }
        var wb = has(sources, 'worldbook') ? P.fromWorldbook(sources.worldbook) : null;
        var ext = has(sources, 'foreignPack') ? P.fromForeignPack(sources.foreignPack) : null;
        var wbSec = importSection(wb, '世界书');
        var extSec = importSection(ext, '外部包');
        /* 3) 格式校验 */
        var checksum = null;
        if (has(sources, 'payload') && has(sources, 'checksum')) {
            var okCheck = P.verify(sources.payload, sources.checksum);
            checksum = { face: okCheck ? 'ok' : 'mismatch', ok: okCheck, rows: [{ metric: 'expected', value: textOf(sources.checksum) }, { metric: 'result', value: okCheck ? '通过' : '不匹配' }], text: okCheck ? '' : '校验和与载荷不匹配，整包拒绝。' };
        } else {
            checksum = { face: 'absent', ok: null, rows: [], text: '未提供载荷与校验和：不冒充已验证。' };
        }
        /* 4) 版本兼容 */
        var M = migratePackOf();
        var version = null;
        if (has(sources, 'pack') && M && typeof M.verifyPack === 'function') {
            var v = M.verifyPack(sources.pack);
            version = { face: v.ok ? 'ok' : 'rejected', ok: !!v.ok, reason: textOf(v.reason), entries: v.entries, rows: [{ metric: 'format', value: textOf(sources.pack && sources.pack.format) }, { metric: 'schema', value: textOf(sources.pack && sources.pack.schema) }, { metric: 'verdict', value: v.ok ? '兼容' : textOf(v.reason) }], text: v.ok ? '' : ('包版本/校验被拒：' + textOf(v.reason)) };
        } else if (has(sources, 'pack')) {
            version = { face: 'absent', ok: null, reason: 'migrate-kernel-absent', entries: null, rows: [], text: 'memory-migrate-pack.js 没进装载面：版本兼容不可判。' };
        } else {
            version = { face: 'absent', ok: null, reason: 'not-provided', entries: null, rows: [], text: '未提供记忆包：版本兼容未检查。' };
        }
        /* 5) 映射预演 */
        var incoming = listOf(wb && wb.items).concat(listOf(ext && ext.items));
        var mapping = null;
        if (incoming.length) {
            var rec = P.reconcile(listOf(sources.existing), incoming);
            mapping = { face: rec.face, counts: rec.report.counts, needsHuman: rec.report.needsHuman, result: rec.result, rows: [
                { bucket: 'insert', count: rec.report.counts.insert },
                { bucket: 'merge', count: rec.report.counts.merge },
                { bucket: 'duplicate', count: rec.report.counts.duplicate },
                { bucket: 'conflict', count: rec.report.counts.conflict },
                { bucket: 'near-dup', count: rec.report.counts.nearDup }
            ], text: '' };
        } else {
            mapping = { face: 'empty', counts: null, needsHuman: 0, result: null, rows: [], text: '没有可映射的条目（世界书与外部包都没给出可用条目）。' };
        }
        /* 6) 点名拒绝 */
        var rejects = [];
        if (wb && (wb.face === 'malformed' || wb.face === 'empty')) rejects.push({ source: 'worldbook', reason: textOf(wb.reason || wb.face) });
        if (ext && (ext.face === 'malformed' || ext.face === 'empty')) rejects.push({ source: 'foreignPack', reason: textOf(ext.reason || ext.face) });
        if (checksum.face === 'mismatch') rejects.push({ source: 'checksum', reason: 'checksum-mismatch' });
        if (version.face === 'rejected') rejects.push({ source: 'pack', reason: version.reason || 'rejected' });
        listOf(mapping.result && mapping.result.conflict).forEach(function (c) { rejects.push({ source: 'mapping', reason: 'conflict:' + textOf(c.id) }); });
        listOf(mapping.result && mapping.result['near-dup']).forEach(function (c) { rejects.push({ source: 'mapping', reason: 'near-dup:' + textOf(c.id) }); });
        var rejection = { face: rejects.length ? 'ok' : 'empty', rows: rejects, text: rejects.length ? '' : '没有拒绝项（测到的 0）。' };
        var sections = { worldbook: wbSec, foreignPack: extSec, checksum: checksum, version: version, mapping: mapping, rejection: rejection };
        var summary = {
            worldbookItems: wbSec.items,
            foreignItems: extSec.items,
            checksumOk: checksum.face === 'ok' ? true : (checksum.face === 'mismatch' ? false : null),
            versionOk: version.face === 'ok' ? true : (version.face === 'rejected' ? false : null),
            insert: mapping.counts ? mapping.counts.insert : null,
            needsHuman: mapping.needsHuman,
            rejected: rejects.length
        };
        var lines = [];
        lines.push('世界书 ' + wbSec.items + ' 条，外部包 ' + extSec.items + ' 条。');
        lines.push('校验：' + (checksum.face === 'absent' ? '未提供' : (checksum.ok ? '通过' : '不匹配')) + '；版本：' + (version.face === 'absent' ? '未检查' : (version.ok ? '兼容' : '拒绝 ' + version.reason)) + '。');
        if (mapping.counts) lines.push('映射：新增 ' + mapping.counts.insert + '，合并 ' + mapping.counts.merge + '，重复 ' + mapping.counts.duplicate + '，冲突 ' + mapping.counts.conflict + '，近重复 ' + mapping.counts.nearDup + '。');
        lines.push('点名拒绝 ' + rejects.length + ' 条。');
        return {
            face: 'ok', reason: '',
            sections: sections, summary: summary,
            text: lines.join('\n')
        };
    }
    var PAGES = {
        Q4: {
            id: 'Q4',
            title: '导入管线',
            plan: 'L29-BA4',
            engine: { global: 'LonShaImportPipelinePage', part: 'buildView', file: 'import-pipeline-page.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到导入源（不是「没有可导入条目」）。');
                var view = buildView(env.plugin);
                if (view.face === 'absent') return kit.blank('absent', this.title, view.text);
                var sec = view.sections;
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '世界书', value: view.summary.worldbookItems },
                        { label: '外部包', value: view.summary.foreignItems },
                        { label: '待裁决', value: view.summary.needsHuman },
                        { label: '拒绝', value: view.summary.rejected }
                    ],
                    sections: [
                        { kind: 'table', title: '世界书导入', columns: [{ key: 'id', label: 'ID' }, { key: 'subject', label: '主体' }, { key: 'source', label: '来源' }], rows: sec.worldbook.rows, emptyText: sec.worldbook.text || '没有条目。' },
                        { kind: 'table', title: '外部包导入', columns: [{ key: 'id', label: 'ID' }, { key: 'subject', label: '主体' }, { key: 'source', label: '来源' }], rows: sec.foreignPack.rows, emptyText: sec.foreignPack.text || '没有条目。' },
                        { kind: 'table', title: '格式校验', columns: [{ key: 'metric', label: '项' }, { key: 'value', label: '值' }], rows: sec.checksum.rows, emptyText: sec.checksum.text || '未提供校验数据。' },
                        { kind: 'table', title: '版本兼容', columns: [{ key: 'metric', label: '项' }, { key: 'value', label: '值' }], rows: sec.version.rows, emptyText: sec.version.text || '未提供记忆包。' },
                        { kind: 'table', title: '映射预演', columns: [{ key: 'bucket', label: '档' }, { key: 'count', label: '数' }], rows: sec.mapping.rows, emptyText: sec.mapping.text || '没有可映射条目。' },
                        { kind: 'table', title: '点名拒绝', columns: [{ key: 'source', label: '来源' }, { key: 'reason', label: '原因' }], rows: sec.rejection.rows, emptyText: '没有拒绝项（测到的 0）。' }
                    ],
                    notes: view.text.split('\n'),
                    actions: [
                        { id: 'save-preview', label: '保存本次导入预演读数' }
                    ]
                });
            },
            run: function (plugin, actId) {
                var S = storeOf();
                if (!S) return Promise.resolve({ ok: false, persisted: false, reason: 'store-absent' });
                if (!plugin) return Promise.resolve({ ok: false, persisted: false, reason: 'plugin-absent' });
                var sources = sourcesOf(plugin);
                if (!sources) return Promise.resolve({ ok: false, persisted: false, reason: 'sources-absent' });
                if (actId === 'save-preview') {
                    var view = buildView(plugin);
                    if (view.face === 'absent') return Promise.resolve({ ok: false, persisted: false, reason: view.reason || 'view-absent' });
                    return S.write(plugin, 'Q4', { preview: { at: Date.now(), summary: view.summary } });
                }
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };
    return Object.freeze({
        VERSION: VERSION,
        buildView: buildView,
        PAGES: PAGES
    });
});