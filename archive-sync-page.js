/* ============================================================
 * archive-sync-page.js - L30-FA4 跨档同步（玩家面 Q52）
 *
 * 【治的欠债】L26-X1 写了 archivePortability（导出 / 导入三模式 / 差异预览），
 *   宿主 index.js 也把它挂上了 engine.archivePortability —— 然后全仓没有任何一处调它。
 *   导出没人调、导入没人调、差异预览没人调：能力带开关，线也接上了，动作从未发生。
 *   这一页是它**第一个也是唯一一个**玩家面。
 *
 * 【六块】
 *   1 档案体检   schema / 条数 / id 唯一性 / 可读文案 / 导出时间，逐项判
 *   2 方向       谁新谁旧；读不到时间就说「无从判断」，不说「一样新」
 *   3 三模式预演 replace 会丢哪几条（逐条点名）/ merge 哪些同 id 保留本地 / fill-empty 不动已有值
 *   4 执行       把预演交给宿主导入，丢条不签字就不许按
 *   5 对账       真跑完的 records 与预演是否一致；不一致逐项点名
 *   6 回执与导出 确定性报告；导出的档案可落盘，供另一端当 incoming
 *
 * 【六条纪律】
 *   (1) **不自己归并**：adds/conflicts/identical/onlyLocal 一律吃 host.previewImport。
 *       本页抄一份按 id 归并的逻辑，就等于造出第二份合并规则。
 *   (2) **replace 的丢失必须签字**：losses>0 且未 allowLossy 就拒，一步数据都不碰。
 *       宿主的 importArchive 在 replace 下 conflicts 恒为空、reading 永远是
 *       archive-imported：这次删除在它的返回值里看不出来。
 *   (3) **不假成功**：没有写回端口就是 apply-absent，不是「导入成功」。
 *       宿主 importArchive 是纯函数，返回 records 就结束了，没人把它写回去。
 *   (4) **不猜宿主内部结构**：本地记录只认注入（env.current / env.records），不从
 *       vector / summaries 里猜一份「大概就是这些」——猜错方向就是拿别人的记忆去换。
 *   (5) **四态分清**：absent（没内核）/ no-archive（没档案）/ empty（查过 0 条）
 *       / error（致命项）/ suspect（能导但有疑点），任何一项都不许塌成「0 条」。
 *   (6) **导出无时间戳**：本页不造 Date.now，导出档案的 exportedAt 写 null，
 *       并在读数里直说「时间恒为 null，所以谁新谁旧无从判断」。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaArchiveSyncPage = factory();
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    var VERSION = '1.0.0-l30fa4';
    var PAGE_ID = 'Q52';
    var LEAK = /(\/home\/|node_modules|\[object Object\])/;

    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v === null || v === undefined ? '' : String(v); }
    function fmt(v) { return v === null || v === undefined ? '未量' : String(v); }

    function kernelOf() {
        try {
            if (typeof globalThis !== 'undefined' && globalThis.LonShaArchiveSync) return globalThis.LonShaArchiveSync;
            if (typeof window !== 'undefined' && window.LonShaArchiveSync) return window.LonShaArchiveSync;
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
    function portabilityOf(env) {
        var e = objOf(env) || {};
        if (Object.prototype.hasOwnProperty.call(e, 'portability')) return objOf(e.portability);
        var p = objOf(e.plugin);
        var eng = p ? objOf(p.engine) : null;
        return eng ? objOf(eng.archivePortability) : null;
    }

    /** 三个真需要的口。宿主挂载条件只查了导出与导入（index.js:12343），
     *   previewImport 不在条件里，所以「能挂上、预演算不出」是真实可达的组合。 */
    function portsOf(env) {
        var api = portabilityOf(env);
        if (!api) return { face: 'absent', api: null, export: false, import: false, preview: false };
        var canExport = typeof api.exportArchive === 'function';
        var canImport = typeof api.importArchive === 'function';
        var canPreview = typeof api.previewImport === 'function';
        return {
            face: canExport && canImport ? 'ok' : 'broken',
            api: api, export: canExport, import: canImport, preview: canPreview
        };
    }

    function pagePayload(env) {
        var S = storeOf();
        var p = objOf(objOf(env) && env.plugin);
        if (!S || !p) return null;
        try { return objOf(S.read(p, PAGE_ID)); } catch (e) { return null; }
    }

    /** 本地记录：只认注入，不从任何内部结构里猜。 */
    function currentOf(env) {
        var e = objOf(env) || {};
        if (Array.isArray(e.current)) return e.current;
        if (Array.isArray(e.records)) return e.records;
        return null;
    }

    /** 档案：显式 env.archive > 本页上次落盘的档案（让导出真能被另一端当 incoming 取回）。 */
    function archiveOf(env) {
        var e = objOf(env) || {};
        var inj = objOf(e.archive);
        if (inj) return inj;
        var pl = pagePayload(e);
        return pl ? objOf(pl.archive) : null;
    }

    function lastReceiptOf(env) {
        var e = objOf(env) || {};
        var inj = objOf(e.lastReceipt);
        if (inj) return inj;
        var pl = pagePayload(e);
        return pl ? objOf(pl.receipt) : null;
    }

    /** 写回端口：函数或 {holder, field}。两者都是显式注入，没有就当缺席。 */
    function applierOf(env) {
        var e = objOf(env) || {};
        if (typeof e.applyRecords === 'function') return { kind: 'fn', fn: e.applyRecords };
        var t = objOf(e.target);
        if (t && objOf(t.holder) && typeof t.field === 'string') return { kind: 'field', target: t };
        return null;
    }

    function writeBackSync(env, records) {
        var ap = applierOf(env);
        if (!ap) {
            return {
                ok: false, reason: 'apply-absent',
                detail: '没有写回端口：宿主 importArchive 只返回 records，不会自己落地。'
            };
        }
        try {
            if (ap.kind === 'fn') {
                ap.fn(listOf(records));
                return { ok: true, reason: 'applied', detail: '已通过注入的写回函数落地。' };
            }
            ap.target.holder[ap.target.field] = listOf(records);
            return { ok: true, reason: 'applied', detail: '已写入 ' + textOf(ap.target.field) + '。' };
        } catch (err) {
            return { ok: false, reason: 'apply-threw', detail: textOf(err && err.message) };
        }
    }

    /* ---------------- 1 体检 ---------------- */
    function healthSection(v) {
        var au = objOf(v && v.audit);
        if (!au) return { face: 'absent', rows: [], text: '还没有档案可体检。' };
        var rows = listOf(au.issues).map(function (it) {
            return {
                key: textOf(it.code), severity: textOf(it.severity),
                count: fmt(it.count), why: textOf(it.detail)
            };
        });
        var c = objOf(au.counts) || {};
        var body = textOf(au.why)
            + '（items ' + fmt(c.items) + ' 条 / 唯一 id ' + fmt(c.unique)
            + ' / 重复 ' + fmt(c.duplicates) + ' / 无 id ' + fmt(c.noId)
            + ' / 无文案 ' + fmt(c.noText) + ' / 档案自称 ' + fmt(c.count) + ' 条）';
        return { face: au.face, rows: rows, text: body };
    }

    /* ---------------- 2 方向 ---------------- */
    function directionSection(v) {
        var d = objOf(v && v.direction);
        if (!d) return { face: 'absent', rows: [], text: '没有两份档案可比方向。' };
        var label = { 'a-newer': '甲更新', 'b-newer': '乙更新', same: '两份同时间', unknown: '无从判断' };
        var rows = [
            { key: '甲导出时间', value: fmt(d.aStamp), why: d.aStamp === null ? '读不到（不是 0）' : '' },
            { key: '乙导出时间', value: fmt(d.bStamp), why: d.bStamp === null ? '读不到（不是 0）' : '' },
            { key: '方向', value: label[d.state] || textOf(d.state), why: '只作提示，不是合并依据' }
        ];
        return { face: textOf(d.state), rows: rows, text: textOf(d.why) };
    }

    /* ---------------- 3 三模式预演 ---------------- */
    function modesSection(v) {
        var rows = listOf(v && v.modes);
        if (!rows.length) {
            return { face: 'absent', rows: [], text: '预演算不出来（宿主没给 previewImport 的四个数组，或没有档案）。' };
        }
        var out = rows.map(function (r) {
            return {
                key: textOf(r.mode), adds: fmt(r.adds), conflicts: fmt(r.conflicts),
                losses: fmt(r.lossCount), result: fmt(r.resultCount),
                verdict: textOf(r.verdict), why: textOf(r.note)
            };
        });
        return {
            face: 'ok', rows: out,
            text: '三模式行数 ' + rows.length + '；replace 的「会丢」一栏是逐条点名的条数，不是估计。'
        };
    }

    /* ---------------- 5 对账 ---------------- */
    function verifySection(v) {
        var vr = objOf(v && v.verify);
        if (!vr) {
            return {
                face: 'unverified', rows: [],
                text: '还没有真跑过导入：所以「会丢多少」全是预演，一行都没被核对过。'
            };
        }
        var rows = listOf(vr.problems).map(function (p) {
            return { key: textOf(p.code), id: textOf(p.id), why: textOf(p.detail) };
        });
        return {
            face: vr.ok ? 'ok' : 'drift', rows: rows,
            text: vr.ok
                ? ('对账通过：真跑出 ' + fmt(vr.count) + ' 条（按唯一 id 计），与预演一致。')
                : ('对账不通过：' + listOf(vr.problems).length + ' 处与预演不一致。')
        };
    }

    /* ---------------- 6 回执 ---------------- */
    function receiptSection(v) {
        var r = objOf(v && v.receipt);
        if (!r) return { face: 'absent', rows: [], text: '还没有回执：没真跑过导入。' };
        var rows = [
            { key: '模式', value: textOf(r.mode), why: '' },
            { key: '结果条数', value: fmt(r.count), why: '按唯一 id 计' },
            { key: '丢条', value: fmt(r.lossCount), why: r.lossCount ? 'replace 下仅存在于本地的条目' : '本次没丢条目' },
            { key: '对账', value: r.verified === true ? '通过' : '未通过', why: r.verified === null ? '这一份回执不是导入回执' : '' },
            { key: '写回', value: textOf(r.write) || '未写回', why: textOf(r.writeWhy) },
            { key: '落盘', value: r.persisted === true ? '已落盘' : '未落盘', why: textOf(r.persistWhy) }
        ];
        return { face: 'ok', rows: rows, text: '这一份回执是当场算的，不是从盘上再读一次的。' };
    }

    function reportText(v) {
        var K = kernelOf();
        if (!K) return '内核缺席：导不出报告（不是「没有任何问题」）。';
        return K.exportText({ audit: v.audit, direction: v.direction, modes: v.modes, receipt: v.receipt });
    }

    /* ---------------- 组装视图 ---------------- */
    function planRows(K, ports, cur, arc) {
        var preview = null;
        var why = '';
        if (!cur) why = '没有本地记录可预演（本页只从注入取，不从内部结构里猜）。';
        else if (!ports.api) why = '宿主没挂 archivePortability。';
        else if (!ports.preview) why = '宿主没给 previewImport：预演算不出来，但导入端口在（这个组合真能到）。';
        else {
            try { preview = ports.api.previewImport(cur, listOf(arc.items)); }
            catch (err) { why = textOf(err && err.message); }
        }
        var out = [];
        for (var i = 0; i < K.MODES.length; i++) {
            var pr = K.planFrom(preview, K.MODES[i], {
                currentCount: cur ? cur.length : null,
                incomingCount: listOf(arc.items).length
            });
            if (pr.ok) out.push(pr.row);
            else out.push({
                mode: K.MODES[i], adds: '-', conflicts: '-', identical: '-',
                onlyLocal: '-', losses: [], lossCount: '-', resultCount: '-',
                verdict: 'unplannable', fillsUnknown: false,
                note: textOf(pr.why) || why
            });
        }
        return out;
    }

    function buildView(env) {
        var K = kernelOf();
        var e = objOf(env) || {};
        var view = {
            kernel: !!K, ports: portsOf(e), audit: null, direction: null, modes: [],
            verify: objOf(e.lastVerify), receipt: lastReceiptOf(e),
            face: 'absent', text: '', summary: {}
        };
        if (!K) {
            view.face = 'absent';
            view.text = '对账内核不在装载面（archive-sync.js）：档案体检、方向、三模式预演、对账都算不出来。';
            return view;
        }
        var arc = archiveOf(e);
        if (!arc) {
            view.face = 'no-archive';
            view.text = '还没有档案：跨档同步要从一份 lonsha-archive/1 档案开始（可以先用「导出当前记忆」造一份）。';
            view.summary = { face: 'no-archive' };
            return view;
        }
        var au = K.auditArchive(arc);
        view.audit = au;
        view.direction = K.direction(objOf(e.aArchive) || null, arc);
        view.modes = planRows(K, view.ports, currentOf(e), arc);
        view.face = au.face;
        view.text = K.stateLine({ audit: au, direction: view.direction, receipt: view.receipt });
        var lost = 0;
        for (var i = 0; i < view.modes.length; i++) {
            if (typeof view.modes[i].lossCount === 'number') lost += view.modes[i].lossCount;
        }
        view.summary = {
            face: au.face,
            items: objOf(au.counts) ? au.counts.items : null,
            unique: objOf(au.counts) ? au.counts.unique : null,
            issues: listOf(au.issues).length,
            lost: lost,
            modes: view.modes.length,
            direction: view.direction ? textOf(view.direction.state) : 'unknown',
            verified: view.verify ? (view.verify.ok === true ? 'yes' : 'no') : 'none'
        };
        return view;
    }

    function persistResult(plugin, receipt, archive) {
        var S = storeOf();
        if (!S || !plugin) return Promise.resolve({ ok: false, persisted: false, reason: 'store-absent' });
        var payload = { receipt: receipt };
        if (objOf(archive)) payload.archive = archive;
        var w = null;
        try {
            /* store.write 是异步的（它要真落盘）：不 await 就等于把 Promise 当成结果，
             *   ok/persisted 全读成 undefined —— 这正是本仓反过的「读了一个不是结果的东西」。 */
            w = S.write(plugin, PAGE_ID, payload);
        } catch (err) {
            return Promise.resolve({ ok: false, persisted: false, reason: 'store-threw:' + textOf(err && err.message) });
        }
        return Promise.resolve(w).then(function (r0) {
            return {
                ok: !!(r0 && r0.ok), persisted: !!(r0 && r0.persisted),
                reason: textOf(r0 && r0.reason) || 'stored'
            };
        }, function (err) {
            return { ok: false, persisted: false, reason: 'store-rejected:' + textOf(err && err.message) };
        });
    }

    /* ---------------- 五个动作（拆开写：动作与动作之间不共享闭包变量） ---------------- */
    function envOf(plugin, value) {
        var o = objOf(value) || {};
        return {
            plugin: plugin, current: o.current, records: o.records,
            archive: o.archive, applyRecords: o.applyRecords, target: o.target,
            portability: o.portability, lastReceipt: o.lastReceipt,
            lastVerify: o.lastVerify, aArchive: o.aArchive
        };
    }

    function actAudit(env) {
        var K = kernelOf();
        if (!K) return { ok: false, persisted: false, reason: 'kernel-absent' };
        var arc = archiveOf(env);
        if (!arc) return { ok: false, persisted: false, reason: 'no-archive' };
        var au = K.auditArchive(arc);
        return {
            ok: au.ok, persisted: false, reason: 'audit-' + textOf(au.face),
            face: textOf(au.face),
            issues: listOf(au.issues).map(function (it) { return textOf(it.code); }),
            items: objOf(au.counts) ? au.counts.items : null
        };
    }

    function actPlan(env) {
        var K = kernelOf();
        if (!K) return { ok: false, persisted: false, reason: 'kernel-absent' };
        var ports = portsOf(env);
        var cur = currentOf(env);
        var arc = archiveOf(env);
        if (!arc) return { ok: false, persisted: false, reason: 'no-archive' };
        if (!cur) return { ok: false, persisted: false, reason: 'current-absent' };
        if (!ports.api) return { ok: false, persisted: false, reason: 'portability-absent' };
        if (!ports.preview) return { ok: false, persisted: false, reason: 'preview-absent' };
        var preview = null;
        try { preview = ports.api.previewImport(cur, listOf(arc.items)); }
        catch (err) { return { ok: false, persisted: false, reason: 'preview-threw:' + textOf(err && err.message) }; }
        var modes = [];
        for (var i = 0; i < K.MODES.length; i++) {
            var r = K.planFrom(preview, K.MODES[i], {
                currentCount: cur.length, incomingCount: listOf(arc.items).length
            });
            if (r.ok) modes.push(r.row);
        }
        return { ok: modes.length === K.MODES.length, persisted: false, reason: 'planned', modes: modes };
    }

    function actExport(env) {
        var ports = portsOf(env);
        var cur = currentOf(env);
        if (!ports.api || !ports.export) return Promise.resolve({ ok: false, persisted: false, reason: 'export-absent' });
        if (!cur) return Promise.resolve({ ok: false, persisted: false, reason: 'current-absent' });
        var out = null;
        try { out = ports.api.exportArchive(cur, { now: null }); }
        catch (err) { return Promise.resolve({ ok: false, persisted: false, reason: 'export-threw:' + textOf(err && err.message) }); }
        var arc = objOf(out && out.archive);
        if (!arc) {
            return Promise.resolve({ ok: false, persisted: false, reason: 'export-shape-unknown' });
        }
        var rc = {
            mode: 'export',
            count: typeof arc.count === 'number' ? arc.count : listOf(arc.items).length,
            lossCount: 0, verified: null, write: '', writeWhy: '',
            persisted: false, persistWhy: ''
        };
        return persistResult(env.plugin, rc, arc).then(function (w) {
            return {
                ok: true, persisted: !!w.persisted, reason: 'exported',
                count: rc.count, exportedAt: arc.exportedAt === undefined ? null : arc.exportedAt,
                persistWhy: textOf(w.reason)
            };
        });
    }

    function actSync(env, mode, allowLossy) {
        var K = kernelOf();
        if (!K) return { ok: false, persisted: false, reason: 'kernel-absent' };
        if (K.MODES.indexOf(mode) < 0) return { ok: false, persisted: false, reason: 'unknown-mode' };
        var ports = portsOf(env);
        var cur = currentOf(env);
        var arc = archiveOf(env);
        if (!ports.api || !ports.import) return { ok: false, persisted: false, reason: 'import-absent' };
        if (!cur) return { ok: false, persisted: false, reason: 'current-absent' };
        if (!arc) return { ok: false, persisted: false, reason: 'no-archive' };
        if (!ports.preview && mode === 'replace') {
            return { ok: false, persisted: false, reason: 'preview-absent', detail: 'replace 会丢条目，没预演就不许按。' };
        }
        var row = null;
        if (ports.preview) {
            var preview = null;
            try { preview = ports.api.previewImport(cur, listOf(arc.items)); }
            catch (err) { return { ok: false, persisted: false, reason: 'preview-threw:' + textOf(err && err.message) }; }
            var pr = K.planFrom(preview, mode, {
                currentCount: cur.length, incomingCount: listOf(arc.items).length
            });
            if (!pr.ok) return { ok: false, persisted: false, reason: textOf(pr.reason) };
            row = pr.row;
            if (row.lossCount > 0 && allowLossy !== true) {
                return {
                    ok: false, persisted: false, reason: K.REFUSE.lossyNeedsConsent,
                    mode: mode, losses: row.losses, lossCount: row.lossCount,
                    detail: 'replace 会让 ' + row.lossCount + ' 条仅存在于本地的记忆消失；确认后带 allowLossy=true 再调。'
                };
            }
        }
        var out = null;
        try { out = ports.api.importArchive(cur, listOf(arc.items), mode); }
        catch (err) { return { ok: false, persisted: false, reason: 'import-threw:' + textOf(err && err.message) }; }
        var recs = listOf(objOf(out) && out.records);
        var ver = row
            ? K.verifyOutcome(recs, row)
            : { ok: false, count: recs.length, problems: [{ code: 'no-plan', detail: '没有预演，因此没有可对账的对象。' }] };
        var wb = writeBackSync(env, recs);
        var rc = {
            mode: mode, count: ver.count,
            lossCount: row ? row.lossCount : null,
            verified: ver.ok === true,
            write: wb.ok ? '已写回' : '未写回', writeWhy: textOf(wb.reason) + (wb.detail ? ('：' + textOf(wb.detail)) : ''),
            persisted: false, persistWhy: ''
        };
        var base = {
            mode: mode, count: ver.count,
            lossCount: rc.lossCount, verified: ver.ok === true,
            problems: ver.problems, verify: ver,
            write: textOf(wb.reason), writeWhy: textOf(wb.detail)
        };
        return persistResult(env.plugin, rc).then(function (w) {
            rc.persisted = !!w.persisted;
            rc.persistWhy = textOf(w.reason);
            var res = objOf(base) || {};
            res.ok = ver.ok && wb.ok;
            res.persisted = !!w.persisted;
            res.reason = ver.ok ? (wb.ok ? 'synced' : 'synced-not-applied') : 'verify-drift';
            res.receipt = rc;
            return res;
        });
    }

    function actSaveReceipt(env) {
        var v = buildView(env);
        var text = reportText(v);
        if (LEAK.test(text)) return Promise.resolve({ ok: false, persisted: false, reason: 'path-leak' });
        var rc = objOf(v.receipt) || {
            mode: 'none', count: null, lossCount: null, verified: null,
            write: '', writeWhy: '', persisted: false, persistWhy: ''
        };
        rc.text = text;
        return persistResult(env.plugin, rc, archiveOf(env)).then(function (w) {
            return { ok: !!w.ok, persisted: !!w.persisted, reason: textOf(w.reason), bytes: text.length };
        });
    }

    var PAGES = {
        Q52: {
            id: PAGE_ID,
            title: '跨档同步',
            plan: 'L30-FA4',
            engine: { global: 'LonShaArchiveSync', part: 'auditArchive', file: 'archive-sync.js' },
            read: function (env) {
                var kit = env.kit;
                var v = buildView(env);
                if (!kernelOf()) {
                    return kit.blank('absent', this.title, textOf(v.text), [
                        '导出与导入的宿主内核在 L26-X1 就有了（engine.archivePortability）；缺席的只是这一页对账用的 archive-sync.js。'
                    ]);
                }
                if (v.face === 'no-archive') {
                    return kit.page({
                        title: this.title,
                        kpis: [
                            { label: '档案', value: '未载入' },
                            { label: '导入端口', value: v.ports.import ? '在' : '不在' },
                            { label: '预演端口', value: v.ports.preview ? '在' : '不在' }
                        ],
                        sections: [
                            { kind: 'note', title: '还没有档案', text: textOf(v.text) },
                            {
                                kind: 'note', title: '宿主内核的实情',
                                text: 'engine.archivePortability 已被挂上（index.js 12341-12343），但全仓没有任何一处调用它：导出没人调、导入没人调、差异预览没人调。这一页是它的第一个调用者。'
                            },
                            {
                                kind: 'note', title: '导出时间守恒',
                                text: '宿主 exportArchive 只在传了 now 时才写 exportedAt，而全仓无一处传 now，所以带出去的档案时间恒为 null：两份档案谁新谁旧无从判断，本页如实报「无从判断」，不报「一样新」。'
                            }
                        ],
                        notes: [textOf(v.text)],
                        actions: [{ id: 'export', act: 'export', label: '导出当前记忆（落盘，供另一端当 incoming）' }]
                    });
                }
                if (v.face === 'error') {
                    return kit.blank('error', this.title, textOf(v.audit && v.audit.why), [
                        '致命项修掉之前不许导：宿主的 importArchive 不看 schema、也不看 count，它真的会照导。'
                    ]);
                }
                if (v.face === 'empty') {
                    return kit.blank('empty', this.title, textOf(v.audit && v.audit.why), [
                        '这是「档案里真的一条都没有」，不是「没读到档案」。'
                    ]);
                }
                var s1 = healthSection(v);
                var s2 = directionSection(v);
                var s3 = modesSection(v);
                var s5 = verifySection(v);
                var s6 = receiptSection(v);
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '档案条数', value: fmt(v.summary.items) },
                        { label: '唯一 id', value: fmt(v.summary.unique) },
                        { label: '疑点', value: fmt(v.summary.issues) },
                        { label: '会丢', value: fmt(v.summary.lost) },
                        { label: '方向', value: v.summary.direction },
                        {
                            label: '对账',
                            value: v.summary.verified === 'none' ? '未校验' : (v.summary.verified === 'yes' ? '通过' : '未通过')
                        }
                    ],
                    sections: [
                        { kind: 'note', title: '当前状态', text: textOf(v.text) },
                        { kind: 'note', title: '档案体检', text: s1.text },
                        {
                            kind: 'table', title: '体检逐项',
                            columns: [
                                { key: 'key', label: '项' }, { key: 'severity', label: '程度' },
                                { key: 'count', label: '数' }, { key: 'why', label: '说明' }
                            ],
                            rows: s1.rows, emptyText: '（体检干净：没有一项对不上）'
                        },
                        { kind: 'note', title: '方向（只作提示）', text: s2.text },
                        {
                            kind: 'table', title: '两份档案的时间',
                            columns: [{ key: 'key', label: '项' }, { key: 'value', label: '值' }, { key: 'why', label: '说明' }],
                            rows: s2.rows, emptyText: '（没有两份档案）'
                        },
                        { kind: 'note', title: '三模式预演', text: s3.text },
                        {
                            kind: 'table', title: '每个模式会发生什么',
                            columns: [
                                { key: 'key', label: '模式' }, { key: 'adds', label: '新增' },
                                { key: 'conflicts', label: '冲突' }, { key: 'losses', label: '会丢' },
                                { key: 'result', label: '结果条数' }, { key: 'verdict', label: '裁决' }
                            ],
                            rows: s3.rows, emptyText: '（预演算不出来）'
                        },
                        {
                            kind: 'table', title: '各模式的说明',
                            columns: [{ key: 'key', label: '模式' }, { key: 'why', label: '说明' }],
                            rows: s3.rows, emptyText: '（预演算不出来）'
                        },
                        { kind: 'note', title: '对账', text: s5.text },
                        {
                            kind: 'table', title: '对账逐项',
                            columns: [{ key: 'key', label: '项' }, { key: 'id', label: '条目' }, { key: 'why', label: '说明' }],
                            rows: s5.rows, emptyText: '（没有不一致）'
                        },
                        { kind: 'note', title: '回执', text: s6.text },
                        {
                            kind: 'table', title: '最近一次导入的账',
                            columns: [{ key: 'key', label: '项' }, { key: 'value', label: '值' }, { key: 'why', label: '说明' }],
                            rows: s6.rows, emptyText: '（还没导入过）'
                        },
                        { kind: 'note', title: '报告', text: reportText(v) }
                    ],
                    notes: [textOf(v.text)],
                    actions: [
                        { id: 'audit', act: 'audit', label: '只体检（只读，不改任何数据）' },
                        { id: 'plan', act: 'plan', label: '三模式预演（只读）' },
                        { id: 'export', act: 'export', label: '导出当前记忆（落盘）' },
                        { id: 'sync-merge', act: 'sync', mode: 'merge', label: '按 merge 导入（保留本地）' },
                        { id: 'sync-fill', act: 'sync', mode: 'fill-empty', label: '按 fill-empty 导入（只填空白）' },
                        { id: 'sync-replace', act: 'sync', mode: 'replace', label: '按 replace 导入（会丢仅本地，需签字）' },
                        { id: 'save-receipt', act: 'save-receipt', label: '把这份报告落盘' }
                    ]
                });
            },
            run: function (plugin, actId, value) {
                var env = envOf(plugin, value);
                var o = objOf(value) || {};
                if (actId === 'audit') return Promise.resolve(actAudit(env));
                if (actId === 'plan') return Promise.resolve(actPlan(env));
                if (actId === 'export') return actExport(env);
                if (actId === 'sync') return Promise.resolve(actSync(env, textOf(o.mode), o.allowLossy));
                if (actId === 'save-receipt') return actSaveReceipt(env);
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };

    return Object.freeze({
        VERSION: VERSION,
        PAGE_ID: PAGE_ID,
        portabilityOf: portabilityOf,
        portsOf: portsOf,
        currentOf: currentOf,
        archiveOf: archiveOf,
        applierOf: applierOf,
        writeBackSync: writeBackSync,
        healthSection: healthSection,
        directionSection: directionSection,
        modesSection: modesSection,
        verifySection: verifySection,
        receiptSection: receiptSection,
        buildView: buildView,
        reportText: reportText,
        persistResult: persistResult,
        PAGES: PAGES
    });
}));
