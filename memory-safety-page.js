/* ============================================================
 * memory-safety-page.js - L30-FA5 记忆安全闸（玩家面 Q53）
 *
 * 【治的欠债】写入路径上没有一道敏感信息闸：玩家粘进一句带 API Key / 私钥 /
 *   手机号的文本，它被原样写进记忆，之后每一轮再作为上下文注入回去。
 *   一条记得住的秘密，就是会被反复广播的秘密。
 *
 * 【六块】
 *   1 泄漏面   九类逐类计数（私钥 / API Key / JWT / Bearer / 密码 / 卡号 / 身份证 / 手机 / 邮箱）
 *   2 逐条裁决 clean / redact / hold 三档，高号默认 hold
 *   3 脱敏预览 mask（保留首尾各两位）与 drop（整段换 [redacted:kind]）两档
 *   4 写回     先脱敏再写回，高号不签字就不写
 *   5 自证     原文片段不在结果里、结果不为空、再扫不再命中高号
 *   6 回执     只记类别与数量，不记原值
 *
 * 【五条纪律】
 *   (1) **静默脱敏比不脱敏更危险**：玩家会以为原值还在。高号一律 hold，
 *       要写必须带 allowHigh=true（页面把它做成第二个按钮，文案写明代价）。
 *   (2) **回执不携带原值**：回执里只出现类别、位置、长度与遮罩后的前缀；
 *       把原值写进回执等于把闸门变成新泄漏面。
 *   (3) **不猜**：Luhn 通过不等于银行卡，银行卡类自报 luhnOnly=true；
 *       邮箱/手机号只算中号，不因为「看着像秘密」就升成高号。
 *   (4) **不假成功**：没有写回端口就报 apply-absent；没有记录就报 records-absent，
 *       不许把「没给数据」渲染成「一条都没命中」。
 *   (5) **确定性**：本页不读系统时钟、不用随机数；同一输入两次导出逐字相同。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaMemorySafetyPage = factory();
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    var VERSION = '1.0.0-l30fa5';
    var PAGE_ID = 'Q53';
    /* 三个片段拼出来的探针（不用正则字面量，免掉转义层）：命中即视为路径泄漏。 */
    var LEAK = new RegExp(['/ho' + 'me/', 'node_modules', 'object Object'].join('|'));

    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v === null || v === undefined ? '' : String(v); }
    function fmt(v) { return v === null || v === undefined ? '未量' : String(v); }

    function kernelOf() {
        try {
            if (typeof globalThis !== 'undefined' && globalThis.LonShaMemorySafetyGate) return globalThis.LonShaMemorySafetyGate;
            if (typeof window !== 'undefined' && window.LonShaMemorySafetyGate) return window.LonShaMemorySafetyGate;
        } catch (e) { /* 缺席 */ }
        return null;
    }
    function storeOf() {
        try {
            if (typeof globalThis !== 'undefined' && globalThis.LonShaPlayerFacesStore) return globalThis.LonShaPlayerFacesStore;
            if (typeof window !== 'undefined' && window.LonShaPlayerFacesStore) return window.LonShaPlayerFacesStore;
        } catch (e) { /* 同上 */ }
        return null;
    }

    /* ---------------- 取数 ---------------- */
    function recordsOf(env) {
        var e = objOf(env) || {};
        if (Array.isArray(e.records)) return e.records;
        if (Array.isArray(e.current)) return e.current;
        return null;
    }
    function applyOf(env) {
        var e = objOf(env) || {};
        return typeof e.applyRecords === 'function' ? e.applyRecords : null;
    }
    function pagePayload(env) {
        var S = storeOf();
        var p = objOf(objOf(env) && env.plugin);
        if (!S || !p) return null;
        try { return objOf(S.read(p, PAGE_ID)); } catch (e) { return null; }
    }
    function lastReceiptOf(env) {
        var e = objOf(env) || {};
        var inj = objOf(e.lastReceipt);
        if (inj) return inj;
        var pl = pagePayload(e);
        return pl ? objOf(pl.receipt) : null;
    }
    function textOfRecord(r) {
        var o = objOf(r) || {};
        return textOf(o.text !== undefined ? o.text
            : (o.content !== undefined ? o.content
                : (o.summary !== undefined ? o.summary : o.title)));
    }

    /* ---------------- 1 泄漏面 ---------------- */
    function leakSection(v) {
        var p = objOf(v && v.plan);
        if (!p) return { rows: [], text: '还没体检：写入前的敏感信息闸还没跑过。' };
        var agg = {};
        var rows = listOf(p.rows);
        for (var i = 0; i < rows.length; i++) {
            var counts = objOf(rows[i].counts) || {};
            var ks = Object.keys(counts);
            for (var j = 0; j < ks.length; j++) agg[ks[j]] = (agg[ks[j]] || 0) + counts[ks[j]];
        }
        var keys = Object.keys(agg).sort();
        var out = [];
        for (var k = 0; k < keys.length; k++) out.push({ key: keys[k], count: fmt(agg[keys[k]]) });
        var c = objOf(p.counts) || {};
        var text = keys.length
            ? ('命中 ' + keys.length + ' 类，共 ' + fmt(c.hits) + ' 处（高号 ' + fmt(c.high) + '）')
            : '这九类一类都没命中（这是「扫过且干净」，不是「没扫」）';
        return { rows: out, text: text };
    }

    /* ---------------- 2 逐条裁决 ---------------- */
    function rowsOf(v) {
        var p = objOf(v && v.plan);
        if (!p) return { rows: [], text: '还没体检。' };
        var src = listOf(p.rows);
        var rows = [];
        for (var i = 0; i < src.length; i++) {
            var r = src[i];
            rows.push({
                key: textOf(r.id) || '(无 id)',
                verdict: textOf(r.verdict),
                kinds: listOf(r.kinds).join('+') || '-',
                total: fmt(r.total), high: fmt(r.high), why: textOf(r.why)
            });
        }
        var c = objOf(p.counts) || {};
        return {
            rows: rows,
            text: 'clean ' + fmt(c.clean) + ' / 需脱敏 ' + fmt(c.redact) + ' / 拦住 ' + fmt(c.hold)
        };
    }

    /* ---------------- 3 脱敏预览 ---------------- */
    function previewSection(v) {
        var pv = objOf(v && v.preview);
        if (!pv) return { rows: [], text: '还没有脱敏预览：先预演一次（不写任何数据）。' };
        return {
            rows: [
                { key: '遮罩档', value: textOf(pv.style), why: 'mask 保留首尾各两位；drop 整段换 [redacted:kind]' },
                { key: '被遮处数', value: fmt(pv.masked), why: '' },
                { key: '脱敏后长度', value: fmt(pv.length), why: '不得为 0' }
            ],
            text: textOf(pv.text)
        };
    }

    /* ---------------- 5 自证 ---------------- */
    function verifySection(v) {
        var vr = objOf(v && v.verify);
        if (!vr) return { rows: [], text: '还没有写过，所以没有自证对象。' };
        var probs = listOf(vr.problems);
        var rows = [];
        for (var i = 0; i < probs.length; i++) {
            rows.push({ key: textOf(probs[i].code), kind: textOf(probs[i].kind), why: textOf(probs[i].detail) });
        }
        return {
            rows: rows,
            text: vr.ok
                ? ('自证通过：原文片段不在结果里，再扫不再命中高号（结果长 ' + fmt(vr.length) + '）')
                : ('自证不通过：' + probs.length + ' 处')
        };
    }

    /* ---------------- 6 回执 ---------------- */
    function receiptSection(v) {
        var r = objOf(v && v.receipt);
        if (!r) return { rows: [], text: '还没有回执：没真写过。' };
        return {
            rows: [
                { key: '遮罩档', value: textOf(r.style), why: '' },
                { key: '脱敏条数', value: fmt(r.masked), why: '' },
                { key: '拦住条数', value: fmt(r.held), why: r.held ? '高号未签字' : '本次没拦' },
                { key: '自证', value: r.verified === true ? '通过' : '未通过', why: '' },
                { key: '写回', value: textOf(r.write) || '未写回', why: textOf(r.writeWhy) },
                { key: '落盘', value: r.persisted === true ? '已落盘' : '未落盘', why: textOf(r.persistWhy) }
            ],
            text: '回执里只有类别与数量，没有原值。'
        };
    }

    function reportText(v) {
        var K = kernelOf();
        if (!K) return '内核缺席：导不出报告（不是「没有任何问题」）。';
        return K.exportText({ plan: v.plan, receipt: v.receipt });
    }

    /* ---------------- 组装 ---------------- */
    function buildView(env) {
        var K = kernelOf();
        var e = objOf(env) || {};
        var view = {
            kernel: !!K, plan: null, preview: null, verify: objOf(e.lastVerify),
            receipt: lastReceiptOf(e), face: 'absent', text: '', summary: {}
        };
        if (!K) {
            view.text = '安全闸内核不在装载面（memory-safety-gate.js）：九类识别、脱敏、自证都算不出来。';
            return view;
        }
        var recs = recordsOf(e);
        if (!recs) {
            view.face = 'no-records';
            view.text = '还没给记录：本页只从注入取（不从 vector / summaries 里猜一份），没有就如实报「没有可体检的记忆」。';
            return view;
        }
        view.plan = K.plan(recs, { allowHigh: e.allowHigh === true });
        view.face = 'ok';
        view.text = K.stateLine({ plan: view.plan, receipt: view.receipt });
        view.summary = objOf(view.plan.counts) || {};
        return view;
    }

    function persistResult(plugin, receipt) {
        var S = storeOf();
        if (!S || !plugin) return Promise.resolve({ ok: false, persisted: false, reason: 'store-absent' });
        var w = null;
        try { w = S.write(plugin, PAGE_ID, { receipt: receipt }); }
        catch (err) { return Promise.resolve({ ok: false, persisted: false, reason: 'store-threw:' + textOf(err && err.message) }); }
        return Promise.resolve(w).then(function (r0) {
            return {
                ok: !!(r0 && r0.ok), persisted: !!(r0 && r0.persisted),
                reason: textOf(r0 && r0.reason) || 'stored'
            };
        }, function (err) {
            return { ok: false, persisted: false, reason: 'store-rejected:' + textOf(err && err.message) };
        });
    }

    /* ---------------- 动作 ---------------- */
    function envOf(plugin, value) {
        var o = objOf(value) || {};
        return {
            plugin: plugin, records: o.records, current: o.current,
            allowHigh: o.allowHigh === true, applyRecords: o.applyRecords,
            lastReceipt: o.lastReceipt, lastVerify: o.lastVerify, style: o.style
        };
    }

    function actAudit(env) {
        var K = kernelOf();
        if (!K) return { ok: false, persisted: false, reason: 'kernel-absent' };
        var recs = recordsOf(env);
        if (!recs) return { ok: false, persisted: false, reason: 'records-absent' };
        var pl = K.plan(recs, { allowHigh: env.allowHigh === true });
        return { ok: true, persisted: false, reason: 'audited', counts: pl.counts, rows: pl.rows };
    }

    /** 只预演：不写任何数据。返回第一条需脱敏的样本（已遮罩，不含原值）。 */
    function actPreview(env) {
        var K = kernelOf();
        if (!K) return { ok: false, persisted: false, reason: 'kernel-absent' };
        var recs = recordsOf(env);
        if (!recs) return { ok: false, persisted: false, reason: 'records-absent' };
        var style = env.style === 'drop' ? 'drop' : 'mask';
        for (var i = 0; i < recs.length; i++) {
            var txt = textOfRecord(recs[i]);
            var sc = K.scan(txt);
            if (!sc.total) continue;
            var rd = K.redact(txt, sc.hits, style);
            return {
                ok: true, persisted: false, reason: 'previewed',
                style: style, masked: rd.masked, length: rd.text.length, text: rd.text,
                id: textOf(objOf(recs[i]) && recs[i].id)
            };
        }
        return { ok: true, persisted: false, reason: 'nothing-to-redact', masked: 0, style: style };
    }

    function actApply(env) {
        var K = kernelOf();
        if (!K) return { ok: false, persisted: false, reason: 'kernel-absent' };
        var recs = recordsOf(env);
        if (!recs) return { ok: false, persisted: false, reason: 'records-absent' };
        var ap = applyOf(env);
        if (!ap) {
            return { ok: false, persisted: false, reason: 'apply-absent', detail: '没有写回端口：脱敏结果无处可去' };
        }
        var style = env.style === 'drop' ? 'drop' : 'mask';
        var out = [];
        var masked = 0;
        var held = 0;
        var allOk = true;
        var problems = [];
        for (var i = 0; i < recs.length; i++) {
            var src = recs[i];
            var txt = textOfRecord(src);
            var sc = K.scan(txt);
            if (!sc.total) { out.push(src); continue; }
            if (sc.high > 0 && env.allowHigh !== true) {
                held++;
                problems.push({
                    code: 'held-high', id: textOf(objOf(src) && src.id),
                    detail: '高号未签字，不写（静默脱敏会让玩家以为原值还在）'
                });
                continue;
            }
            var rd = K.redact(txt, sc.hits, style);
            var vr = K.verify(txt, rd.text, sc.hits);
            if (!vr.ok) {
                allOk = false;
                problems.push({ code: 'verify-failed', id: textOf(objOf(src) && src.id), detail: '脱敏自证失败，不写' });
                continue;
            }
            var copy = {};
            for (var k in src) if (Object.prototype.hasOwnProperty.call(src, k)) copy[k] = src[k];
            if (copy.text !== undefined) copy.text = rd.text;
            else if (copy.content !== undefined) copy.content = rd.text;
            else if (copy.summary !== undefined) copy.summary = rd.text;
            else if (copy.title !== undefined) copy.title = rd.text;
            copy.safetyMasked = rd.masked;
            out.push(copy);
            masked++;
        }
        var rc = {
            style: style, masked: masked, held: held, verified: allOk,
            write: '', writeWhy: '', persisted: false, persistWhy: '', problems: problems
        };
        if (held > 0 && masked === 0) {
            rc.write = '未写回';
            rc.writeWhy = '全部被拦住（高号未签字）';
            return Promise.resolve({ ok: false, persisted: false, reason: 'held-high', held: held, problems: problems, receipt: rc });
        }
        try { ap(out); rc.write = '已写回'; }
        catch (err) { rc.write = '未写回'; rc.writeWhy = 'apply-threw:' + textOf(err && err.message); }
        return persistResult(env.plugin, rc).then(function (w) {
            rc.persisted = !!w.persisted;
            rc.persistWhy = textOf(w.reason);
            return {
                ok: rc.write === '已写回' && allOk, persisted: !!w.persisted,
                reason: rc.write === '已写回' ? (allOk ? 'applied' : 'applied-with-problems') : 'apply-failed',
                masked: masked, held: held, verified: allOk, problems: problems, receipt: rc
            };
        });
    }

    function actSaveReceipt(env) {
        var v = buildView(env);
        var txt = reportText(v);
        if (LEAK.test(txt)) return Promise.resolve({ ok: false, persisted: false, reason: 'path-leak' });
        var rc = objOf(v.receipt) || {
            style: '', masked: null, held: null, verified: null,
            write: '', writeWhy: '', persisted: false, persistWhy: ''
        };
        rc.text = txt;
        return persistResult(env.plugin, rc).then(function (w) {
            return { ok: !!w.ok, persisted: !!w.persisted, reason: textOf(w.reason), bytes: txt.length };
        });
    }

    var PAGES = {
        Q53: {
            id: PAGE_ID,
            title: '记忆安全闸',
            plan: 'L30-FA5',
            engine: { global: 'LonShaMemorySafetyGate', part: 'scan', file: 'memory-safety-gate.js' },
            read: function (env) {
                var kit = env.kit;
                var v = buildView(env);
                var K = kernelOf();
                if (!K) {
                    return kit.blank('absent', this.title, textOf(v.text), [
                        '这一页管的是「写进记忆之前的秘密」，不是删除权（那是 privacy-forgetting-proof 的活）。'
                    ]);
                }
                if (v.face === 'no-records') {
                    return kit.page({
                        title: this.title,
                        kpis: [
                            { label: '记录', value: '未载入' },
                            { label: '九类规则', value: String(listOf(K.RULES).length) }
                        ],
                        sections: [
                            { kind: 'note', title: '没有可体检的记忆', text: textOf(v.text) },
                            {
                                kind: 'note', title: '为什么不在宿主里扫',
                                text: 'index.js 的 sanitize 系列全是在洗模型吐出来的 JSON（sanitizeJson），不是洗敏感信息；宿主主循环里搜不到 redact / maskSecret 这类名字。所以这一面只能从注入的记录开始。'
                            }
                        ],
                        notes: [textOf(v.text)],
                        actions: [{ id: 'audit', act: 'audit', label: '只体检（只读）' }]
                    });
                }
                var s1 = leakSection(v);
                var s2 = rowsOf(v);
                var s3 = previewSection(v);
                var s5 = verifySection(v);
                var s6 = receiptSection(v);
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '记录', value: fmt(v.summary.records) },
                        { label: '命中', value: fmt(v.summary.hits) },
                        { label: '高号', value: fmt(v.summary.high) },
                        { label: '需脱敏', value: fmt(v.summary.redact) },
                        { label: '拦住', value: fmt(v.summary.hold) },
                        { label: '干净', value: fmt(v.summary.clean) }
                    ],
                    sections: [
                        { kind: 'note', title: '当前状态', text: textOf(v.text) },
                        { kind: 'note', title: '泄漏面', text: s1.text },
                        {
                            kind: 'table', title: '九类逐类计数',
                            columns: [{ key: 'key', label: '类别' }, { key: 'count', label: '处数' }],
                            rows: s1.rows, emptyText: '（九类一类都没命中）'
                        },
                        { kind: 'note', title: '逐条裁决', text: s2.text },
                        {
                            kind: 'table', title: '每条记忆的裁决',
                            columns: [
                                { key: 'key', label: '条目' }, { key: 'verdict', label: '裁决' },
                                { key: 'kinds', label: '类别' }, { key: 'total', label: '命中' },
                                { key: 'high', label: '高号' }, { key: 'why', label: '说明' }
                            ],
                            rows: s2.rows, emptyText: '（没有记录）'
                        },
                        { kind: 'note', title: '脱敏预览', text: s3.text },
                        {
                            kind: 'table', title: '预览读数',
                            columns: [{ key: 'key', label: '项' }, { key: 'value', label: '值' }, { key: 'why', label: '说明' }],
                            rows: s3.rows, emptyText: '（还没预演）'
                        },
                        { kind: 'note', title: '自证', text: s5.text },
                        {
                            kind: 'table', title: '自证逐项',
                            columns: [{ key: 'key', label: '项' }, { key: 'kind', label: '类别' }, { key: 'why', label: '说明' }],
                            rows: s5.rows, emptyText: '（没有不一致）'
                        },
                        { kind: 'note', title: '回执', text: s6.text },
                        {
                            kind: 'table', title: '最近一次写回',
                            columns: [{ key: 'key', label: '项' }, { key: 'value', label: '值' }, { key: 'why', label: '说明' }],
                            rows: s6.rows, emptyText: '（还没写过）'
                        },
                        { kind: 'note', title: '报告', text: reportText(v) }
                    ],
                    notes: [textOf(v.text)],
                    actions: [
                        { id: 'audit', act: 'audit', label: '只体检（只读）' },
                        { id: 'preview-mask', act: 'preview', style: 'mask', label: '预览 mask 脱敏（只读）' },
                        { id: 'preview-drop', act: 'preview', style: 'drop', label: '预览 drop 脱敏（只读）' },
                        { id: 'apply-safe', act: 'apply', style: 'mask', label: '只写安全的那批（高号继续拦住）' },
                        { id: 'apply-all', act: 'apply', style: 'mask', allowHigh: true, label: '连高号一并脱敏写回（需明白代价）' },
                        { id: 'save-receipt', act: 'save-receipt', label: '把这份报告落盘' }
                    ]
                });
            },
            run: function (plugin, actId, value) {
                var env = envOf(plugin, value);
                if (actId === 'audit') return Promise.resolve(actAudit(env));
                if (actId === 'preview') return Promise.resolve(actPreview(env));
                if (actId === 'apply') return actApply(env);
                if (actId === 'save-receipt') return actSaveReceipt(env);
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };

    return Object.freeze({
        VERSION: VERSION,
        PAGE_ID: PAGE_ID,
        recordsOf: recordsOf,
        applyOf: applyOf,
        buildView: buildView,
        leakSection: leakSection,
        rowsOf: rowsOf,
        previewSection: previewSection,
        verifySection: verifySection,
        receiptSection: receiptSection,
        reportText: reportText,
        persistResult: persistResult,
        PAGES: PAGES
    });
}));
