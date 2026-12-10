/* ============================================================
 * export-migration-page.js - [L29-BA6] 导出与迁移（六件成对）
 * ------------------------------------------------------------
 * 本包不实现第二套导出/校验算法：导出包、校验和、清单一律走
 * memory-portability.js 的 exportPack()/verify()；
 * 记忆包版本仍走 memory-migrate-pack.js 的 verifyPack()。
 * 六件：
 *   1) 校验和      exportPack().checksum（规范化 JSON 的 fnv1a）
 *   2) 分卷       按 maxItems 切片，每卷独立 checksum/manifest
 *   3) 恢复预检   verify(payload, checksum) + verifyPack(pack)
 *   4) 空槽演练   exportPack([]) 必须判 empty 且仍给 checksum
 *   5) 回滚点     save-rollback 留下 checksum 与条数
 *   6) 清单导出   manifest {count,version,checksum}
 *
 * 纪律：
 *   - 空槽是「真空」不是错误，演练要能区分；
 *   - 恢复预检校验和不符即拒绝，不软化；
 *   - 回滚点只记真实导出读数，没有就说没有；
 *   - 写动作失败自证 persisted:false。
 * ============================================================ */
(function (root, factory) {
    var api = factory();
    if (typeof module === 'object' && module.exports) module.exports = api;
    if (typeof window !== 'undefined') window.LonShaExportMigrationPage = api;
    if (typeof globalThis !== 'undefined') globalThis.LonShaExportMigrationPage = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
    'use strict';
    var VERSION = '1.0.0';
    function objOf(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v === null || v === undefined ? '' : String(v); }
    function numOf(v) { if (v === null || v === undefined || v === '') return null; var n = Number(v); return isFinite(n) ? n : null; }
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
    function sourceOf(plugin) {
        if (!plugin) return null;
        if (plugin.engine && objOf(plugin.engine.exportSource)) return plugin.engine.exportSource;
        if (objOf(plugin.exportSource)) return plugin.exportSource;
        return null;
    }
    function splitVolumes(items, maxItems) {
        var max = Math.max(1, numOf(maxItems) || 50);
        var out = [];
        for (var i = 0; i < items.length; i += max) out.push(items.slice(i, i + max));
        return out;
    }
    function buildView(plugin) {
        var src = sourceOf(plugin);
        if (!src) return { face: 'absent', reason: 'source-absent', text: '宿主没有给导出源：导出与迁移不在装载面（不是「没有可导出条目」）。', sections: {}, summary: null };
        var P = portabilityOf();
        if (!P || typeof P.exportPack !== 'function') return { face: 'absent', reason: 'portability-kernel-absent', text: 'memory-portability.js 没进装载面：导出不可用。', sections: {}, summary: null };
        var items = listOf(src.items);
        var pack = P.exportPack(items, { version: numOf(src.version) || 1 });
        var checksum = { face: pack.checksum ? 'ok' : 'empty', checksum: textOf(pack.checksum), rows: [{ metric: 'checksum', value: textOf(pack.checksum) }, { metric: 'items', value: items.length }] };
        /* 2) 分卷 */
        var volumes = splitVolumes(items, src.maxItems);
        var volumeRows = volumes.map(function (chunk, i) {
            var vp = P.exportPack(chunk, { version: numOf(src.version) || 1 });
            return { index: i + 1, count: chunk.length, checksum: textOf(vp.checksum) };
        });
        var volumeSection = { face: volumeRows.length ? 'ok' : 'empty', rows: volumeRows, text: volumeRows.length ? '' : '没有条目可分卷。' };
        /* 3) 恢复预检 */
        var M = migratePackOf();
        var restore = null;
        if (objOf(src.restore)) {
            var r = src.restore;
            var checkOk = (r.payload !== undefined && r.checksum !== undefined) ? P.verify(r.payload, r.checksum) : null;
            var versionOk = null;
            var versionReason = '';
            if (objOf(r.pack) && M && typeof M.verifyPack === 'function') {
                var v = M.verifyPack(r.pack);
                versionOk = !!v.ok;
                versionReason = textOf(v.reason);
            }
            var rejected = (checkOk === false) || (versionOk === false);
            restore = {
                face: rejected ? 'rejected' : 'ok',
                checksumOk: checkOk, versionOk: versionOk, versionReason: versionReason,
                rows: [
                    { metric: 'checksum', value: checkOk === null ? '未提供' : (checkOk ? '通过' : '不匹配') },
                    { metric: 'packVersion', value: versionOk === null ? '未检查' : (versionOk ? '兼容' : '拒绝 ' + versionReason) }
                ],
                text: rejected ? '恢复预检未通过：拒绝恢复。' : ''
            };
        } else {
            restore = { face: 'absent', checksumOk: null, versionOk: null, versionReason: '', rows: [], text: '未提供恢复数据：不冒充已验证。' };
        }
        /* 4) 空槽演练 */
        var empty = P.exportPack([], { version: numOf(src.version) || 1 });
        var drill = {
            face: (empty.face === 'empty' && !!empty.checksum) ? 'ok' : 'error',
            emptyFace: textOf(empty.face),
            checksum: textOf(empty.checksum),
            rows: [{ metric: 'emptyFace', value: textOf(empty.face) }, { metric: 'emptyChecksum', value: textOf(empty.checksum) }],
            text: (empty.face === 'empty' && !!empty.checksum) ? '' : '空槽演练未给出可判的 empty + checksum。'
        };
        /* 5) 回滚点 */
        var S = storeOf();
        var saved = (S && typeof S.read === 'function') ? (S.read(plugin, 'Q6') || {}) : {};
        var rollback = objOf(saved.rollback)
            ? { face: 'ok', rows: [{ metric: 'at', value: textOf(saved.rollback.at) }, { metric: 'checksum', value: textOf(saved.rollback.checksum) }, { metric: 'count', value: saved.rollback.count }] }
            : { face: 'empty', rows: [], text: '还没有回滚点：本批尚未保存。' };
        /* 6) 清单 */
        var manifest = pack.manifest || {};
        var manifestSection = { face: pack.face === 'empty' ? 'empty' : 'ok', rows: [
            { metric: 'count', value: numOf(manifest.count) === null ? 0 : manifest.count },
            { metric: 'version', value: numOf(manifest.version) === null ? '未提供' : manifest.version },
            { metric: 'checksum', value: textOf(manifest.checksum) }
        ], text: pack.face === 'empty' ? '没有条目：清单为空槽。' : '' };
        var sections = { checksum: checksum, volumes: volumeSection, restore: restore, drill: drill, rollback: rollback, manifest: manifestSection };
        var summary = {
            items: items.length, checksum: textOf(pack.checksum), volumes: volumeRows.length,
            restoreOk: restore.face === 'ok' ? true : (restore.face === 'rejected' ? false : null),
            drillOk: drill.face === 'ok', rollback: rollback.face === 'ok'
        };
        var lines = [];
        lines.push('条目 ' + summary.items + '，分卷 ' + summary.volumes + '，校验和 ' + summary.checksum + '。');
        lines.push('恢复预检：' + (restore.face === 'absent' ? '未提供' : (restore.face === 'ok' ? '通过' : '拒绝')) + '；空槽演练：' + (drill.face === 'ok' ? '通过' : '失败') + '。');
        if (summary.rollback) lines.push('已有回滚点。');
        return { face: 'ok', reason: '', sections: sections, summary: summary, text: lines.join('\n'), pack: pack };
    }
    var PAGES = {
        Q6: {
            id: 'Q6',
            title: '导出与迁移',
            plan: 'L29-BA6',
            engine: { global: 'LonShaExportMigrationPage', part: 'buildView', file: 'export-migration-page.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到导出源（不是「没有可导出条目」）。');
                var view = buildView(env.plugin);
                if (view.face === 'absent') return kit.blank('absent', this.title, view.text);
                var sec = view.sections;
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '条目', value: view.summary.items },
                        { label: '分卷', value: view.summary.volumes },
                        { label: '空槽演练', value: view.summary.drillOk ? '通过' : '失败' },
                        { label: '可回滚', value: view.summary.rollback ? '是' : '否' }
                    ],
                    sections: [
                        { kind: 'table', title: '校验和', columns: [{ key: 'metric', label: '项' }, { key: 'value', label: '值' }], rows: sec.checksum.rows, emptyText: '没有校验和。' },
                        { kind: 'table', title: '分卷', columns: [{ key: 'index', label: '卷' }, { key: 'count', label: '条数' }, { key: 'checksum', label: '校验和' }], rows: sec.volumes.rows, emptyText: sec.volumes.text || '没有分卷。' },
                        { kind: 'table', title: '恢复预检', columns: [{ key: 'metric', label: '项' }, { key: 'value', label: '值' }], rows: sec.restore.rows, emptyText: sec.restore.text || '未提供恢复数据。' },
                        { kind: 'table', title: '空槽演练', columns: [{ key: 'metric', label: '项' }, { key: 'value', label: '值' }], rows: sec.drill.rows, emptyText: sec.drill.text || '未演练。' },
                        { kind: 'table', title: '回滚点', columns: [{ key: 'metric', label: '项' }, { key: 'value', label: '值' }], rows: sec.rollback.rows, emptyText: sec.rollback.text || '还没有回滚点。' },
                        { kind: 'table', title: '清单', columns: [{ key: 'metric', label: '项' }, { key: 'value', label: '值' }], rows: sec.manifest.rows, emptyText: sec.manifest.text || '没有清单。' }
                    ],
                    notes: view.text.split('\n'),
                    actions: [
                        { id: 'save-rollback', label: '为本次导出留下回滚点' },
                        { id: 'drill-empty', label: '跑一次空槽演练' }
                    ]
                });
            },
            run: function (plugin, actId) {
                var S = storeOf();
                if (!S) return Promise.resolve({ ok: false, persisted: false, reason: 'store-absent' });
                if (!plugin) return Promise.resolve({ ok: false, persisted: false, reason: 'plugin-absent' });
                var src = sourceOf(plugin);
                if (!src) return Promise.resolve({ ok: false, persisted: false, reason: 'source-absent' });
                var P = portabilityOf();
                if (!P || typeof P.exportPack !== 'function') return Promise.resolve({ ok: false, persisted: false, reason: 'portability-kernel-absent' });
                if (actId === 'save-rollback') {
                    var pack = P.exportPack(listOf(src.items), { version: numOf(src.version) || 1 });
                    return S.write(plugin, 'Q6', { rollback: { at: Date.now(), checksum: textOf(pack.checksum), count: listOf(src.items).length } });
                }
                if (actId === 'drill-empty') {
                    var empty = P.exportPack([], { version: numOf(src.version) || 1 });
                    return S.write(plugin, 'Q6', { drill: { at: Date.now(), face: textOf(empty.face), checksum: textOf(empty.checksum) } });
                }
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };
    return Object.freeze({ VERSION: VERSION, buildView: buildView, PAGES: PAGES });
});