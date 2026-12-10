/* ============================================================
 * correction-entry-page.js - L29-BA17 纠正入口
 *
 * 【治的欠债】纠正内核（LonShaCorrectionLoop）早就有：applyCorrection
 *   会给修订号，rollback 能退，auditPack 能导出可校验的链。但玩家
 *   改错一条记忆没有入口，也看不到「改了什么、影响了哪、能不能退、
 *   下一轮会不会还用旧说法」。
 *
 * 【四条纪律】
 *   (1) 只改工作副本：applyCorrection 是纯函数，本页在宿主交来的 store
 *       上算，把结果落玩家页状态；**不假装已经改写了宿主记忆库**。
 *   (2) 回执要对账：修订号、receipt 条数、history 长度三者必须一致，
 *       不一致就是「改了但没留痕」，列红。
 *   (3) 撤销只退一步：只允许回到最近一版，跳到更早版本必须拒绝并说明。
 *   (4) 审计链要能自证：校验和翻转一份副本必须被拒收；拒不了就是假审计。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaCorrectionEntryPage = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    var VERSION = '1.0.0-l29ba17';
    var FIELDS = ['text', 'owner', 'at', 'type', 'voided'];

    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v == null ? '' : String(v); }
    function numOf(v) {
        if (v === null || v === undefined || v === '') return null;
        var n = Number(v);
        return isFinite(n) ? n : null;
    }
    function globalOf(name) {
        try {
            if (typeof globalThis !== 'undefined' && globalThis[name]) return globalThis[name];
            if (typeof window !== 'undefined' && window[name]) return window[name];
        } catch (e) { /* 宿主没有就按缺席处理 */ }
        return null;
    }
    function sourceOf(plugin) {
        var eng = plugin && objOf(plugin.engine);
        return eng ? objOf(eng.correction) : null;
    }
    function loopOf(src) { return objOf(src && src.loop) || globalOf('LonShaCorrectionLoop'); }
    function storeOf() { return globalOf('LonShaPlayerFacesStore'); }
    function pick(mem) {
        var m = objOf(mem) || {};
        var out = {};
        FIELDS.forEach(function (f) { out[f] = m[f] === undefined ? null : m[f]; });
        return out;
    }
    function sameJson(a, b) { return JSON.stringify(a) === JSON.stringify(b); }

    /* ---------------- 1) 原地编辑 ---------------- */
    function editSection(L, store, edit) {
        var e = objOf(edit);
        if (!e) {
            return { face: 'absent', rows: [], text: '宿主没给要改的条目（engine.correction.edit）：不猜改哪条。', applied: false };
        }
        var id = textOf(e.id).trim();
        var patch = objOf(e.patch);
        if (!id) return { face: 'error', rows: [], text: '补丁里没有条目 id：不知道改谁，拒绝执行。', applied: false };
        if (!patch) return { face: 'error', rows: [], text: '没给补丁内容（patch）：空的「纠正」不算纠正。', applied: false };
        var before = listOf(objOf(store) && store.memories).filter(function (m) { return textOf(m && m.id) === id; })[0];
        if (!before) return { face: 'error', rows: [], text: ('条目「' + id + '」不在记忆库里：改不了（不是「补丁没生效」）。'), applied: false, id: id };
        var res = null;
        try { res = L.applyCorrection(store, id, patch, { at: e.at }); } catch (err) { res = null; }
        if (!objOf(res)) return { face: 'error', rows: [], text: '内核 applyCorrection 没返回结果：判不了改没改成。', applied: false, id: id };
        if (!res.ok) {
            return {
                face: 'error', rows: [], applied: false, id: id,
                text: ('纠正被拒：' + listOf(res.bad).join('、') + '（内核拒绝，本页不绕过）。')
            };
        }
        var b = pick(before), a = pick(res.memory);
        var rows = FIELDS.map(function (f) {
            return {
                field: f,
                before: b[f] === null ? '(无)' : textOf(b[f]),
                after: a[f] === null ? '(无)' : textOf(a[f]),
                state: sameJson(b[f], a[f]) ? '未动' : '改了'
            };
        });
        var changed = rows.filter(function (r) { return r.state === '改了'; }).length;
        var idem = res.status === 'same';
        return {
            face: 'ok', rows: rows, applied: !idem, idem: idem, id: id,
            version: numOf(res.version), action: textOf(res.action),
            store: res.store, memory: res.memory, before: before, changed: changed,
            text: idem
                ? ('这次补丁与第 ' + textOf(res.version) + ' 版修订同键：幂等，没有重复落（该字段已经是这个值）。')
                : ('已生成第 ' + textOf(res.version) + ' 版修订（动作 ' + textOf(res.action) + '），改了 ' + changed + ' 个字段。')
        };
    }

    /* ---------------- 2) 修改回执 ---------------- */
    function receiptSection(L, storeAfter, editRes) {
        if (!editRes || !editRes.applied) {
            return { face: 'absent', rows: [], text: '这次没有真正落修订：没有新回执（幂等命中不算改动）。', count: 0, ok: true };
        }
        var receipts = listOf(objOf(storeAfter) && storeAfter.receipts);
        var mine = receipts.filter(function (r) { return objOf(r) && r.kind === 'correction' && textOf(r.id) === textOf(editRes.id); });
        var last = mine.length ? mine[mine.length - 1] : null;
        if (!last) {
            return { face: 'error', rows: [], count: 0, ok: false, text: '改了却没有回执：这条纠正没留痕（receipts 里找不到）。' };
        }
        var hist = null;
        try { hist = L.history(storeAfter, editRes.id); } catch (e) { hist = null; }
        var len = listOf(hist).length;
        var consistent = numOf(last.version) === editRes.version && len === editRes.version;
        var rows = [{
            kind: textOf(last.kind), id: textOf(last.id), action: textOf(last.action),
            version: numOf(last.version), at: textOf(last.at) || '(未记时间)'
        }];
        return {
            face: consistent ? 'ok' : 'error', rows: rows, count: mine.length, ok: consistent,
            histLen: len,
            text: consistent
                ? ('回执已留痕：第 ' + textOf(last.version) + ' 版 / 动作 ' + textOf(last.action) + '；修订链长度 ' + len + ' 与修订号一致。')
                : ('回执对不上账：回执版本 ' + textOf(last.version) + '、修订链长度 ' + len + '、本次修订号 ' + textOf(editRes.version) + ' 三者不一致。')
        };
    }

    /* ---------------- 3) 影响面 ---------------- */
    function impactSection(L, storeBefore, id) {
        var im = null;
        try { im = L.impact(storeBefore, id); } catch (e) { im = null; }
        if (!objOf(im)) return { face: 'error', rows: [], text: '内核 impact 没给读数：判不了影响面。', recalledTimes: null };
        var revs = 0;
        try { revs = listOf(L.history(storeBefore, id)).length; } catch (e) { revs = 0; }
        var rows = [
            { metric: '此前被召回', value: textOf(im.recalledTimes) + ' 次' },
            { metric: '最近一次', value: im.lastRound === null || im.lastRound === undefined ? '(没记轮次)' : ('第 ' + textOf(im.lastRound) + ' 轮') },
            { metric: '已有修订', value: textOf(revs) + ' 版' },
            { metric: '历史输出', value: im.recalledTimes > 0 ? '用过旧说法（纠正不回溯改写历史）' : '没受影响' }
        ];
        return {
            face: 'ok', rows: rows, recalledTimes: numOf(im.recalledTimes), revs: revs,
            text: textOf(im.note) + (im.recalledTimes > 0 ? '。这次只改今后的注入，已经说出去的那几轮不会变。' : '。')
        };
    }

    /* ---------------- 4) 单步撤销 ---------------- */
    function undoSection(L, storeAfter, id, want) {
        var hist = [];
        try { hist = listOf(L.history(storeAfter, id)); } catch (e) { hist = []; }
        if (!hist.length) {
            return { face: 'absent', rows: [], text: '这条没有任何修订：没有可撤回的一步。', latest: 0, canUndo: false, performed: false };
        }
        var latest = numOf(hist[hist.length - 1].version);
        var ask = objOf(want);
        if (!ask) {
            return {
                face: 'ok', rows: hist.map(function (h) {
                    return { version: numOf(h.version), action: textOf(h.action), at: textOf(h.at) || '(未记时间)' };
                }),
                latest: latest, canUndo: true, performed: false,
                text: ('可撤回最近一步（第 ' + latest + ' 版）；本页只支持退一步，不支持跳到更早版本。')
            };
        }
        var target = numOf(ask.version);
        if (target !== null && target !== latest) {
            return {
                face: 'error', rows: [], latest: latest, canUndo: true, performed: false, target: target,
                text: ('只支持撤回最近一步（第 ' + latest + ' 版）：请求退到第 ' + target + ' 版被拒，历史不能这样被改写。')
            };
        }
        var res = null;
        try { res = L.rollback(storeAfter, id, latest); } catch (e) { res = null; }
        if (!objOf(res)) return { face: 'error', rows: [], latest: latest, canUndo: true, performed: false, text: '内核 rollback 没返回结果：判不了退没退成。' };
        if (!res.ok) {
            return { face: 'error', rows: [], latest: latest, canUndo: true, performed: false, text: ('撤销被拒：' + listOf(res.bad).join('、') + '。') };
        }
        var rev = listOf(objOf(storeAfter) && storeAfter.revisions && storeAfter.revisions[id]).filter(function (r) { return numOf(r.version) === latest; })[0];
        var wantMem = pick(rev && rev.before);
        var gotMem = pick(res.memory);
        var exact = sameJson(wantMem, gotMem);
        var rows = FIELDS.map(function (f) {
            return {
                field: f,
                before: gotMem[f] === null ? '(无)' : textOf(gotMem[f]),
                after: wantMem[f] === null ? '(无)' : textOf(wantMem[f]),
                state: sameJson(wantMem[f], gotMem[f]) ? '一致' : '不一致'
            };
        });
        return {
            face: exact ? 'ok' : 'error', rows: rows, latest: latest, canUndo: true,
            performed: res.status !== 'same', restored: numOf(res.restoredVersion),
            store: res.store, memory: res.memory,
            text: exact
                ? ('已撤回第 ' + latest + ' 版：字段逐项回到修订前的值（版本 ' + textOf(res.restoredVersion) + ' 记为已回滚）。')
                : '撤回后与修订前快照对不上：撤销结果不可信。'
        };
    }

    /* ---------------- 5) 下一轮重新注入 ---------------- */
    function reinjectSection(L, storeAfter, id, nextTurn, beforeMem, afterMem) {
        var nt = objOf(nextTurn);
        if (!nt) {
            return { face: 'absent', rows: [], text: '宿主没给下一轮要注入的内容（engine.correction.nextTurn）：不冒充「会重新注入」。', stale: null };
        }
        var a = pick(afterMem), b = pick(beforeMem);
        var afterText = textOf(a.text), beforeText = textOf(b.text);
        var rows = [];
        var bad = [];
        if (nt.inject !== undefined) {
            var inj = textOf(nt.inject);
            var hasNew = afterText ? inj.indexOf(afterText) >= 0 : true;
            var hasOld = beforeText && beforeText !== afterText ? inj.indexOf(beforeText) >= 0 : false;
            rows.push({ check: '含改后的说法', value: hasNew ? '有' : '没有', state: hasNew ? '通过' : '不通过' });
            rows.push({ check: '含改前的说法', value: hasOld ? '有' : '没有', state: hasOld ? '不通过' : '通过' });
            if (!hasNew) bad.push('corrected-text-missing');
            if (hasOld) bad.push('stale-text-present');
        }
        if (nt.query !== undefined) {
            var q = textOf(nt.query);
            /* 内核 recall 只回 {id, score}，不带正文：内容必须回库里比对快照，不能读 r.text 冒充。 */
            var cur = null;
            listOf(objOf(storeAfter) && storeAfter.memories).forEach(function (m) {
                if (textOf(m && m.id) === id) cur = m;
            });
            var curText = textOf(cur && cur.text);
            var hit = null;
            try { hit = L.recall(storeAfter, q); } catch (e) { hit = null; }
            var ids = listOf(hit && hit.results).map(function (r) { return textOf(r && r.id); });
            var hitMine = ids.indexOf(id) >= 0;
            var okNew = hitMine && curText === afterText;
            rows.push({
                check: '按新内容检索',
                value: hitMine ? (curText === afterText ? '命中，且库里已是新说法' : '命中，但库里正文不是改后的说法') : '没命中',
                state: okNew ? '通过' : '不通过'
            });
            if (!okNew) bad.push('recall-by-new-text-failed');
            if (beforeText && beforeText !== afterText) {
                var oldHit = null;
                try { oldHit = L.recall(storeAfter, beforeText); } catch (e) { oldHit = null; }
                var oldIds = listOf(oldHit && oldHit.results).map(function (r) { return textOf(r && r.id); });
                var oldHitMine = oldIds.indexOf(id) >= 0;
                var stillOld = oldHitMine && curText === beforeText;
                rows.push({
                    check: '按旧内容检索',
                    value: !oldHitMine ? '已检索不到' : (stillOld ? '还能命中旧说法' : '仍会召回该条，但正文已是新说法（同义字面重叠，不是旧说法残留）'),
                    state: stillOld ? '不通过' : '通过'
                });
                if (stillOld) bad.push('old-text-still-recalled');
            }
        }
        if (!rows.length) {
            return { face: 'error', rows: [], text: '给了 nextTurn 但既没有 inject 也没有 query：验不了下一轮注入。', stale: null };
        }
        return {
            face: bad.length ? 'error' : 'ok', rows: rows, bad: bad, stale: bad.indexOf('stale-text-present') >= 0 || bad.indexOf('old-text-still-recalled') >= 0,
            text: bad.length
                ? ('下一轮注入还不干净：' + bad.join('、') + '（旧说法仍可能出现，等于纠正没进注入）。')
                : '下一轮注入预览已换成改后的说法，旧说法检索不到（本次只验内容替换，不验真机注入时序）。'
        };
    }

    /* ---------------- 6) 审计记录 ---------------- */
    function auditSection(L, storeAfter, id) {
        var pack = null, ver = null, replay = null;
        try { pack = L.auditPack(storeAfter, id); } catch (e) { pack = null; }
        if (!objOf(pack)) return { face: 'error', rows: [], text: '内核 auditPack 没给出审计包：判不了留痕。', checksum: '' };
        if (!pack.ok) {
            return { face: 'error', rows: [], text: ('审计包导不出：' + listOf(pack.bad).join('、') + '（条目不在库里）。'), checksum: '' };
        }
        try { ver = L.verifyAuditPack(pack); } catch (e) { ver = null; }
        try { replay = L.replayAudit(pack); } catch (e) { replay = null; }
        var rows = listOf(pack.chain).map(function (r) {
            return {
                version: numOf(r.version), action: textOf(r.action),
                at: textOf(r.at) || '(未记时间)',
                patch: JSON.stringify(patchOfSafe(r)),
                rolledBack: r.rolledBack === true ? '已回滚' : '有效'
            };
        });
        var verifyOk = !!objOf(ver) && ver.ok === true;
        var replayOk = !!objOf(replay) && replay.ok === true;
        var tampered = JSON.parse(JSON.stringify(pack));
        tampered.checksum = 'deadbeef';
        var tamperVer = null;
        try { tamperVer = L.verifyAuditPack(tampered); } catch (e) { tamperVer = null; }
        var tamperRejected = !!objOf(tamperVer) && tamperVer.ok === false;
        var face = 'ok';
        var why = '';
        if (!pack.chain.length) { face = 'empty'; why = '这条没有任何修订：审计链是空的（空链不是校验失败）。'; }
        else if (!verifyOk) { face = 'error'; why = '审计包自校验没过：' + listOf(ver && ver.bad).join('、') + '。'; }
        else if (!replayOk) { face = 'error'; why = '审计包重放对不上原链：' + listOf(replay && replay.bad).join('、') + '。'; }
        else if (!tamperRejected) { face = 'error'; why = '翻转校验和的一份副本仍被接受：这是假审计，留痕不可信。'; }
        return {
            face: face, rows: rows, checksum: textOf(pack.checksum),
            count: listOf(pack.chain).length, verifyOk: verifyOk, replayOk: replayOk,
            applied: objOf(replay) ? numOf(replay.applied) : null,
            tamperRejected: tamperRejected,
            text: why || ('审计链 ' + listOf(pack.chain).length + ' 版可校验：校验和 ' + textOf(pack.checksum) + '，重放复现 ' + textOf(objOf(replay) ? replay.applied : '?') + ' 步；翻转校验和的副本被拒收。')
        };
    }

    function patchOfSafe(r) {
        if (r && r.patch && typeof r.patch === 'object') return r.patch;
        var b = (r && r.before) || {}, a = (r && r.after) || {}, p = {};
        if (a.text !== b.text) p.text = a.text;
        if (a.owner !== b.owner) p.owner = a.owner;
        if (a.at !== b.at) p.at = a.at;
        if (a.type !== b.type) p.type = a.type;
        if (a.voided !== b.voided) p.voided = a.voided;
        return p;
    }

    /* ---------------- 汇总 ---------------- */
    function buildView(plugin) {
        var src = sourceOf(plugin);
        if (!src) {
            return { face: 'absent', reason: 'source-absent', sections: {}, text: '宿主没给纠正源（engine.correction）：没有可改的条目，不冒充「已能纠正」。', summary: {} };
        }
        var L = loopOf(src);
        if (!L || typeof L.applyCorrection !== 'function') {
            return { face: 'absent', reason: 'kernel-absent', sections: {}, text: '纠正内核（LonShaCorrectionLoop）没装上：判不了能不能改。', summary: {} };
        }
        var store = objOf(src.store);
        if (!store) {
            return { face: 'absent', reason: 'store-absent', sections: {}, text: '宿主没给记忆库快照：0 条与「没加载」不能同形。', summary: {} };
        }
        var edit = editSection(L, store, src.edit);
        if (edit.face === 'error' && !edit.id) {
            return { face: 'error', reason: 'edit-broken', sections: { edit: edit }, text: edit.text, summary: { blockers: ['edit'] } };
        }
        var storeAfter = edit.store || store;
        var targetId = textOf(src.id || (objOf(src.edit) && src.edit.id)).trim();
        var receipt = receiptSection(L, storeAfter, edit);
        var im = impactSection(L, store, targetId);
        var undo = undoSection(L, storeAfter, targetId, src.undo);
        var storeFinal = undo.store || storeAfter;
        var afterMem = (undo.performed ? undo.memory : edit.memory) ||
            listOf(storeAfter.memories).filter(function (m) { return textOf(m && m.id) === targetId; })[0];
        var beforeMem = edit.before ||
            listOf(store.memories).filter(function (m) { return textOf(m && m.id) === targetId; })[0];
        var reinj = reinjectSection(L, storeFinal, targetId, src.nextTurn, beforeMem, afterMem);
        var audit = auditSection(L, storeFinal, targetId);
        var blockers = [];
        if (edit.face === 'error') blockers.push('edit');
        if (receipt.face === 'error') blockers.push('receipt-mismatch');
        if (undo.face === 'error') blockers.push('undo');
        if (reinj.face === 'error') blockers.push('reinject');
        if (audit.face === 'error') blockers.push('audit');
        var summary = {
            version: VERSION, id: targetId,
            applied: !!edit.applied, idem: !!edit.idem, revision: edit.version || null,
            changed: numOf(edit.changed) || 0,
            receipts: receipt.count, history: numOf(receipt.histLen) || 0,
            recalledTimes: im.recalledTimes, canUndo: !!undo.canUndo,
            undoPerformed: !!undo.performed, reinjectOk: reinj.face === 'ok',
            stale: reinj.stale, auditCount: audit.count, checksum: audit.checksum,
            tamperRejected: !!audit.tamperRejected, blockers: blockers
        };
        var lines = [];
        lines.push(edit.text);
        lines.push(receipt.text);
        lines.push(im.text);
        lines.push(undo.text);
        lines.push(reinj.text);
        lines.push(audit.text);
        lines.push('边界：本页只在宿主交来的库副本上算修订，结果落玩家页状态；宿主真正的记忆库要不要采用，得宿主自己接 applyCorrection 的返回值。');
        return {
            face: 'ok', reason: '',
            sections: { edit: edit, receipt: receipt, impact: im, undo: undo, reinject: reinj, audit: audit },
            summary: summary, store: storeFinal, text: lines.join('\n')
        };
    }

    var PAGES = {
        Q17: {
            id: 'Q17',
            title: '纠正入口',
            plan: 'L29-BA17',
            engine: { global: 'LonShaCorrectionEntryPage', part: 'buildView', file: 'correction-entry-page.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到纠正源（不是「没有可改的条目」）。');
                var view = buildView(env.plugin);
                if (view.face !== 'ok') return kit.blank(view.face === 'error' ? 'error' : 'absent', this.title, view.text);
                var s = view.sections;
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '修订号', value: view.summary.revision === null ? '未改' : view.summary.revision },
                        { label: '改了字段', value: view.summary.changed },
                        { label: '此前召回', value: view.summary.recalledTimes === null ? '未量' : view.summary.recalledTimes },
                        { label: '审计版本', value: view.summary.auditCount }
                    ],
                    sections: [
                        { kind: 'table', title: '原地编辑', columns: [{ key: 'field', label: '字段' }, { key: 'before', label: '改前' }, { key: 'after', label: '改后' }, { key: 'state', label: '判定' }], rows: s.edit.rows, emptyText: s.edit.text || '没有补丁。' },
                        { kind: 'table', title: '修改回执', columns: [{ key: 'kind', label: '类型' }, { key: 'id', label: '条目' }, { key: 'action', label: '动作' }, { key: 'version', label: '版本' }, { key: 'at', label: '时间' }], rows: s.receipt.rows, emptyText: s.receipt.text || '没有新回执。' },
                        { kind: 'table', title: '影响面', columns: [{ key: 'metric', label: '项' }, { key: 'value', label: '值' }], rows: s.impact.rows, emptyText: s.impact.text || '没有影响面读数。' },
                        { kind: 'table', title: '单步撤销', columns: [{ key: 'field', label: '字段' }, { key: 'before', label: '撤回后' }, { key: 'after', label: '应为' }, { key: 'state', label: '判定' }], rows: s.undo.rows, emptyText: s.undo.text || '没有可撤回的修订。' },
                        { kind: 'table', title: '下一轮注入', columns: [{ key: 'check', label: '检查' }, { key: 'value', label: '结果' }, { key: 'state', label: '判定' }], rows: s.reinject.rows, emptyText: s.reinject.text || '没给下一轮注入内容。' },
                        { kind: 'table', title: '审计记录', columns: [{ key: 'version', label: '版本' }, { key: 'action', label: '动作' }, { key: 'at', label: '时间' }, { key: 'patch', label: '补丁' }, { key: 'rolledBack', label: '状态' }], rows: s.audit.rows, emptyText: s.audit.text || '没有审计链。' }
                    ],
                    notes: view.text.split('\n'),
                    actions: [
                        { id: 'save-report', label: '落盘纠正读数' },
                        { id: 'apply-undo', label: '执行单步撤销并落盘' }
                    ]
                });
            },
            run: function (plugin, actId) {
                var S = storeOf();
                if (!S) return Promise.resolve({ ok: false, persisted: false, reason: 'store-absent' });
                if (!plugin) return Promise.resolve({ ok: false, persisted: false, reason: 'plugin-absent' });
                if (!sourceOf(plugin)) return Promise.resolve({ ok: false, persisted: false, reason: 'source-absent' });
                var view = buildView(plugin);
                if (view.face !== 'ok') return Promise.resolve({ ok: false, persisted: false, reason: 'view-not-ok' });
                if (actId === 'save-report') {
                    return Promise.resolve(S.write(plugin, 'Q17', {
                        report: {
                            at: Date.now(),
                            id: view.summary.id,
                            applied: view.summary.applied,
                            revision: view.summary.revision,
                            changed: view.summary.changed,
                            receipts: view.summary.receipts,
                            history: view.summary.history,
                            recalledTimes: view.summary.recalledTimes,
                            canUndo: view.summary.canUndo,
                            reinjectOk: view.summary.reinjectOk,
                            auditCount: view.summary.auditCount,
                            checksum: view.summary.checksum,
                            blockers: listOf(view.summary.blockers).slice()
                        }
                    })).then(function (w) {
                        return {
                            ok: !!w.ok, persisted: !!w.persisted,
                            revision: view.summary.revision, changed: view.summary.changed,
                            history: view.summary.history, checksum: view.summary.checksum, write: w
                        };
                    });
                }
                if (actId === 'apply-undo') {
                    /* 只用于计算：store 的内存态绑在 plugin 对象上，克隆插件里写进去读不回来，
                     * 因此克隆只拿来算，落盘一律用原 plugin。 */
                    var src0 = sourceOf(plugin);
                    var L0 = loopOf(src0);
                    var plain = Object.assign({}, plugin, {
                        engine: Object.assign({}, plugin.engine, {
                            correction: Object.assign({}, src0, { undo: null })
                        })
                    });
                    var plainView = buildView(plain);
                    if (plainView.face !== 'ok') return Promise.resolve({ ok: false, persisted: false, reason: 'undo-view-not-ok' });
                    var sec = undoSection(L0, plainView.store, plainView.summary.id, {});
                    if (!sec.performed) {
                        return Promise.resolve({ ok: false, persisted: false, reason: 'undo-not-performed', detail: sec.text });
                    }
                    return Promise.resolve(S.write(plugin, 'Q17', {
                        undo: {
                            at: Date.now(),
                            id: plainView.summary.id,
                            latest: sec.latest,
                            restored: sec.restored,
                            memory: pick(sec.memory),
                            text: textOf(sec.text).slice(0, 160)
                        }
                    })).then(function (w) {
                        return { ok: !!w.ok, persisted: !!w.persisted, latest: sec.latest, restored: sec.restored, write: w };
                    });
                }
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };
    return Object.freeze({
        VERSION: VERSION,
        buildView: buildView,
        editSection: editSection,
        receiptSection: receiptSection,
        reinjectSection: reinjectSection,
        undoSection: undoSection,
        auditSection: auditSection,
        PAGES: PAGES
    });
});