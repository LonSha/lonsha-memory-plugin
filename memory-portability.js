/* ============================================================
 * memory-portability.js - [L28-A9/A10/A11/A12] 世界书/外部包导入 + 去重裁决 + 校验和导出
 * ------------------------------------------------------------
 * 【为何要有它】
 *   同类项目里「从世界书导入」「从别的记忆插件迁移」是常见卖点，本仓**零命中**：
 *   玩家换过来只能从零开始喂。而只要做导入，就必然遇到三个真问题，多数项目都糊过去：
 *     ① 同一份数据导两次 -> 库里出现两份（条数翻倍，召回被稀释）；
 *     ② 外部条目与本库条目**内容不同但指同一件事** -> 要么盲目覆盖，要么两份都留；
 *     ③ 导出没有校验和 -> 换机器后不知道「这份包是不是被改过」。
 *
 * 【四件事】
 *   1. fromWorldbook(book)   -> 世界书 -> 条目（entries / 兼容 { entries: {0:{...}} } 形态）
 *   2. fromForeignPack(pack) -> 外部记忆包 -> 条目（宽松识别，认不出的字段不猜）
 *   3. reconcile(list, incoming) -> { insert, merge, conflict, duplicate, report } 五档（不是「去重/不去重」两档）
 *   4. exportPack(list, opts) -> { payload, checksum, manifest }，checksum 与 verify 对称
 *
 * 【纪律】
 *   · 冲突**绝不自动覆盖**：conflict 档原样返回两条，让人决定（自动覆盖等于悄悄删数据）；
 *   · 指纹用规范化字符串 + fnv1a，**与仓里 canonical-stringify 同口径**（不另造哈希）；
 *   · 认不出的输入返回 face='malformed' 与原因，不返回「导入 0 条」冒充成功。
 * ============================================================ */
(function (root, factory) {
    var api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (typeof window !== 'undefined') window.LonShaMemoryPortability = api;
    if (typeof globalThis !== 'undefined') globalThis.LonShaMemoryPortability = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
    'use strict';

    var VERSION = '1.0.0';

    function isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
    function asList(v) { return Array.isArray(v) ? v : []; }
    function asText(v) { return v === null || v === undefined ? '' : String(v); }

    /** 与仓里 canonical-stringify / cache-safe 同一 fnv1a（不另造哈希口径）。 */
    function fnv1a(str) {
        var s = String(str == null ? '' : str);
        var h = 2166136261;
        for (var i = 0; i < s.length; i += 1) {
            h ^= s.charCodeAt(i);
            h = Math.imul(h, 16777619);
        }
        return (h >>> 0).toString(36);
    }

    /** 文本指纹：**不含 id**，用来发现「不同 id 但同一条内容」的复制品。 */
    function textFingerprintOf(item) {
        var it = isObj(item) ? item : {};
        var t = firstText([it.text, it.content, it.memory, it.summary]);
        if (!t) return '';
        return fnv1a('text' + t.replace(/\s+/g, ' ').trim());
    }

    /** 规范化指纹：只取参与比对的字段，键按字典序 —— 同内容不同键序必须同指纹。 */
    function fingerprintOf(item) {
        var it = isObj(item) ? item : {};
        var parts = [];
        ['id', 'subject', 'type', 'text', 'content', 'time', 'at'].forEach(function (k) {
            if (it[k] !== undefined && it[k] !== null && asText(it[k]) !== '') parts.push(k + '=' + asText(it[k]));
        });
        if (!parts.length) return '';
        return fnv1a(parts.sort().join('\u0001'));
    }

    /** 世界书 -> 条目。支持数组 / { entries: [] } / { entries: { 0: {...} } } / 单条 entry。 */
    function fromWorldbook(book, opts) {
        var o = isObj(opts) ? opts : {};
        if (!isObj(book) && !Array.isArray(book)) return { face: 'malformed', items: [], reason: 'worldbook-not-object' };
        var raw = [];
        if (Array.isArray(book)) raw = book;
        else if (Array.isArray(book.entries)) raw = book.entries;
        else if (isObj(book.entries)) raw = Object.keys(book.entries).map(function (k) { return book.entries[k]; });
        else if (book.content !== undefined || book.key !== undefined) raw = [book];
        var items = [];
        raw.forEach(function (e, i) {
            if (!isObj(e)) return;
            var text = firstText([e.content, e.text, e.value, e.comment]);
            if (!text) return;
            var keys = Array.isArray(e.key) ? e.key : (Array.isArray(e.keys) ? e.keys : []);
            items.push({
                id: asText(e.id ?? e.uid ?? ('wb-' + i)),
                subject: asText(e.subject || keys[0] || o.defaultSubject || '世界书'),
                type: asText(e.type || 'lore'),
                text: text,
                source: 'worldbook', time: asText(e.time ?? e.at ?? e.timestamp),
                tags: keys.map(asText).filter(Boolean)
            });
        });
        if (!items.length) return { face: 'empty', items: [], reason: 'no-usable-entries' };
        return { face: 'ok', items: items, scanned: raw.length };
    }

    /** 外部记忆包 -> 条目。认三类常见形态：{ memories }, { nodes }, 数组。 */
    function fromForeignPack(pack) {
        if (Array.isArray(pack)) return normalizeForeign(pack, 'array');
        if (!isObj(pack)) return { face: 'malformed', items: [], reason: 'pack-not-object' };
        var arr = null, shape = '';
        if (Array.isArray(pack.memories)) { arr = pack.memories; shape = 'memories'; }
        else if (Array.isArray(pack.nodes)) { arr = pack.nodes; shape = 'nodes'; }
        else if (Array.isArray(pack.items)) { arr = pack.items; shape = 'items'; }
        if (!arr) return { face: 'malformed', items: [], reason: 'no-known-array-field' };
        return normalizeForeign(arr, shape);
    }

    function normalizeForeign(arr, shape) {
        var items = [];
        arr.forEach(function (e, i) {
            if (!isObj(e)) return;
            var text = firstText([e.text, e.content, e.memory, e.summary, e.value]);
            if (!text) return;
            items.push({
                id: asText(e.id ?? e.uuid ?? ('ext-' + i)),
                subject: asText(e.subject || e.character || e.name || '外部包'),
                type: asText(e.type || 'memory'),
                text: text,
                source: 'foreign' + (shape ? ':' + shape : ''),
                time: asText(e.time ?? e.at ?? e.timestamp),
                tags: asList(e.tags).map(asText).filter(Boolean)
            });
        });
        if (!items.length) return { face: 'empty', items: [], reason: 'no-usable-entries' };
        return { face: 'ok', items: items, shape: shape };
    }

    function firstText(list) {
        for (var i = 0; i < list.length; i += 1) {
            var t = asText(list[i]).trim();
            if (t) return t;
        }
        return '';
    }

    /**
     * reconcile(existing, incoming) -> 五档
     *   duplicate  同 id 且同指纹：跳过（真重复）
     *   merge      同 id、指纹不同但至少一字段为空：可合并（返回 merged 预览）
     *   conflict   同 id、指纹不同且双方字段都有值：**不自动覆盖**，交人裁决
     *   insert     库里没有这个 id（且文本指纹也没撞）：新增
     *   near-dup   不同 id 但文本指纹相同：疑似同一条的复制品，单列（不静默丢）
     */
    function reconcile(existing, incoming) {
        var cur = asList(existing).filter(isObj);
        var inc = asList(incoming).filter(isObj);
        var byId = Object.create(null);
        var byFp = Object.create(null);
        cur.forEach(function (x) {
            byId[asText(x.id)] = x;
            var fp = textFingerprintOf(x);
            if (fp) byFp[fp] = asText(x.id);
        });
        var out = { insert: [], merge: [], duplicate: [], conflict: [], 'near-dup': [] };
        var report = { scanned: inc.length };
        inc.forEach(function (x) {
            var id = asText(x.id);
            var fp = fingerprintOf(x);
            var hit = byId[id];
            if (hit) {
                if (fingerprintOf(hit) === fp) { out.duplicate.push({ id: id, incoming: x }); return; }
                var merged = previewMerge(hit, x);
                if (merged.clean) out.merge.push({ id: id, base: hit, incoming: x, merged: merged.value });
                else out.conflict.push({ id: id, base: hit, incoming: x, fields: merged.conflicts });
                return;
            }
            var tfp = textFingerprintOf(x);
            if (tfp && byFp[tfp]) { out['near-dup'].push({ id: id, sameAs: byFp[tfp], incoming: x }); return; }
            out.insert.push(x);
            if (tfp) byFp[tfp] = id;
        });
        report.counts = {
            insert: out.insert.length, merge: out.merge.length, duplicate: out.duplicate.length,
            conflict: out.conflict.length, nearDup: out['near-dup'].length
        };
        report.needsHuman = report.counts.conflict + report.counts.nearDup;
        return { face: inc.length ? 'ok' : 'empty', report: report, result: out };
    }

    /** 逐字段合并：只填 base 为空的字段；双方都有值且不同 -> 记冲突。 */
    function previewMerge(base, inc) {
        var b = isObj(base) ? base : {};
        var i = isObj(inc) ? inc : {};
        var out = {};
        Object.keys(b).forEach(function (k) { out[k] = b[k]; });
        var conflicts = [];
        Object.keys(i).forEach(function (k) {
            if (k === 'id') return;
            var bv = asText(b[k]).trim();
            var iv = asText(i[k]).trim();
            if (!bv && iv) { out[k] = i[k]; return; }
            if (bv && iv && bv !== iv) conflicts.push({ field: k, base: b[k], incoming: i[k] });
        });
        return { clean: conflicts.length === 0, conflicts: conflicts, value: out };
    }

    /**
     * exportPack(list, opts) -> { face, payload, checksum, manifest, verify }
     *   checksum 覆盖 payload 的规范化 JSON；verify(payload, checksum) 与它对称。
     */
    function exportPack(list, opts) {
        var o = isObj(opts) ? opts : {};
        var items = asList(list).filter(isObj).map(function (x) { return Object.assign({}, x); });
        if (!items.length) return { face: 'empty', payload: { version: 1, items: [] }, checksum: checksumOf({ version: 1, items: [] }), manifest: { count: 0 } };
        var payload = {
            version: Number(o.version) || 1,
            exportedAt: asText(o.exportedAt),
            items: items
        };
        var sum = checksumOf(payload);
        return {
            face: 'ok', payload: payload, checksum: sum,
            manifest: { count: items.length, version: payload.version, exportedAt: payload.exportedAt, checksum: sum },
            verify: function (got) { return verify(payload, got === undefined ? sum : got); }
        };
    }

    /** 规范化 JSON：键按字典序递归排序（跨机器同内容同哈希）。 */
    function canonicalize(v) {
        if (Array.isArray(v)) return '[' + v.map(canonicalize).join(',') + ']';
        if (isObj(v)) {
            return '{' + Object.keys(v).sort().map(function (k) {
                return JSON.stringify(k) + ':' + canonicalize(v[k]);
            }).join(',') + '}';
        }
        if (typeof v === 'string') return JSON.stringify(v);
        if (v === null) return 'null';
        if (typeof v === 'undefined') return 'null';
        if (typeof v === 'number') return isFinite(v) ? String(v) : 'null';
        if (typeof v === 'boolean') return v ? 'true' : 'false';
        return JSON.stringify(String(v));
    }

    function checksumOf(obj) { return 'fnv1a:' + fnv1a(canonicalize(obj)); }

    function verify(payload, checksum) { return checksumOf(payload) === asText(checksum); }

    // 只接收明示的字段。原生包先验版本和校验和，绝不把验签失败当成外部包重试。
    function parseImport(value, worldbook) {
        let input;
        const reject = reason => ({ face: 'malformed', reason, items: [] });
        try { input = typeof value === 'string' ? JSON.parse(value) : value; }
        catch { return reject('invalid-json'); }
        const native = isObj(input) && ('payload' in input || 'checksum' in input);
        if (native) {
            if (worldbook || input.payload?.version !== 1 || !Array.isArray(input.payload.items)) return reject('invalid-pack');
            if (!verify(input.payload, input.checksum)) return reject('checksum-mismatch');
            input = input.payload;
            if (!input.items.length) return { face: 'empty', reason: 'empty-pack', items: [] };
        }
        if (worldbook && !Array.isArray(input) && !(isObj(input) && (isObj(input.entries) || Array.isArray(input.entries) || 'content' in input || 'key' in input))) return reject('invalid-worldbook');
        const result = worldbook ? fromWorldbook(input) : fromForeignPack(input);
        if (result.face !== 'ok') return result;
        const ids = new Set();
        for (const item of result.items) {
            if (!item.id.trim() || ids.has(item.id)) return reject('duplicate-or-empty-id');
            ids.add(item.id);
        }
        if (native) {
            if (result.items.length !== input.items.length) return reject('invalid-pack-item');
            result.items.forEach((item, i) => { item.source = asText(input.items[i].source || 'portable'); });
        }
        return result;
    }

    function portabilitySelfCheck() {
        var bad = [];
        var wb = fromWorldbook({ entries: [{ uid: 1, key: ['阿明'], content: '阿明是店长' }, { uid: 2, key: ['店'], content: '店在海边' }] });
        if (wb.face !== 'ok' || wb.items.length !== 2) bad.push('世界书导入条数不符');
        if (wb.items[0].subject !== '阿明') bad.push('世界书首键应作为主体');
        if (fromWorldbook({}).face !== 'empty') bad.push('空世界书应判 empty');
        if (fromWorldbook('x').face !== 'malformed') bad.push('非法世界书应判 malformed');
        var ext = fromForeignPack({ memories: [{ id: 'm1', text: '外部一条', character: '小夏' }] });
        if (ext.face !== 'ok' || ext.items[0].subject !== '小夏') bad.push('外部包导入不符');
        if (fromForeignPack({ whatever: 1 }).face !== 'malformed') bad.push('认不出形态应判 malformed');

        var existing = [{ id: 'a', text: '同一条' }, { id: 'b', text: '旧的', time: '1' }, { id: 'c', text: '旧的三' }];
        var incoming = [
            { id: 'a', text: '同一条' },
            { id: 'b', text: '旧的', time: '2' },
            { id: 'd', text: '新的' },
            { id: 'd2', text: '同一条' }
        ];
        var rec = reconcile(existing, incoming);
        if (rec.result.duplicate.length !== 1) bad.push('同 id 同指纹应判 duplicate');
        if (rec.result.conflict.length !== 1) bad.push('同 id 字段冲突应判 conflict 且不覆盖');
        if (rec.result.insert.length !== 1) bad.push('新 id 应判 insert');
        if (rec.result['near-dup'].length !== 1) bad.push('不同 id 同文本应判 near-dup');
        if (rec.result.conflict.length && (rec.result.conflict[0].base.time !== '1' || rec.result.conflict[0].incoming.time !== '2')) bad.push('conflict 不得被自动改写（双方原值都要留着）');

        var mergeCase = reconcile([{ id: 'm', text: '有正文', time: '' }], [{ id: 'm', text: '有正文', time: '2020' }]);
        if (mergeCase.result.merge.length !== 1) bad.push('空字段应可 merge');

        var pack = exportPack(existing, { exportedAt: '2026-12-09' });
        if (pack.face !== 'ok' || !pack.verify()) bad.push('导出校验和应自证');
        if (pack.verify('fnv1a:wrong')) bad.push('错误校验和必须判假');
        var shuffled = { items: existing, version: 1, exportedAt: '2026-12-09' };
        if (checksumOf(shuffled) !== pack.checksum) bad.push('键序不同但内容相同时校验和必须一致');
        if (exportPack([]).face !== 'empty') bad.push('空导出应判 empty');
        return { ok: bad.length === 0, bad: bad };
    }

    return {
        VERSION: VERSION,
        fnv1a: fnv1a, canonicalize: canonicalize, checksumOf: checksumOf, verify: verify,
        fingerprintOf: fingerprintOf,
        parseImport, fromWorldbook: fromWorldbook, fromForeignPack: fromForeignPack,
        reconcile: reconcile, previewMerge: previewMerge, exportPack: exportPack,
        portabilitySelfCheck: portabilitySelfCheck
    };
});
