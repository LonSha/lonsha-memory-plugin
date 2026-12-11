/* ============================================================
 * floor-scrubber-page.js - L30-FA3 按楼层擦除（玩家面 Q51）
 *
 * 【治的欠债】宿主早就有 rollbackFloor（级联 12 个子系统），可玩家侧三个洞：
 *   删之前看不见这一楼留下了什么、删之中拿不到一份账、删之后撤不回来。
 *   这一页把这三件事做成一次可核对的流程：
 *     预览（数各面）-> 快照（落账本）-> 委派宿主删 -> 残留校验 -> 报告。
 *
 * 【六块】
 *   1 现状    六面逐面读数（日报 / 向量 / 悬念 / 反思 / 群像 / 账本键）
 *   2 撤回边界 哪两面撤不回来（群像条目 / 楼层账本键），**按下去之前**就要知道
 *   3 六面不读 另有六面本页一个数都不报，具名说清为什么不报
 *   4 快照与擦除 账本在不在、可还回几条；擦除只能委派宿主
 *   5 残留校验 删完再数一遍：没删净的逐面点名
 *   6 还原与报告 按原始下标回插；确定性导出（无时间戳、无盘上路径）
 *
 * 【五条纪律（每条都对应一类真实事故）】
 *   (1) **删除动作本页不实现**：只调 engine.rollbackFloor。理由写在 floor-scrubber.js 头上
 *       （index.js 7490 原话：同一个动作两处调用，就必然有一处是死的）。本页抄一份删除规则，
 *       两份必然漂移，而漂移的后果是「删了但没人知道删的是哪一套」。
 *   (2) **先落账本，再动手**。账本落不下去就不删 —— 撤不回来的删除不允许按。
 *       这一条不是风格：删完再说「抱歉账本没存下」时，数据已经在另一边没了。
 *   (3) **不报假 0**：六面本页读不到的行，一律不写 0 条，写「本页不读」并说清原因。
 *       玩家读到「0 条」会当成「这层没留东西」，与「没查」是两件完全不同的事。
 *   (4) **二次还原按现场状态判**：不靠调用方记得置标志（那个标志没人置位，判据就永远为假）。
 *   (5) **落盘失败如实报**：persisted=false 就是 false，回执里也照记；绝不说「已保存」。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaFloorScrubberPage = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    var VERSION = '1.0.0-l30fa3';
    var PAGE_ID = 'Q51';
    var LEAK = /(\/home\/|node_modules|\[object Object\])/;

    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v === null || v === undefined ? '' : String(v); }
    function fmt(v) { return v === null || v === undefined ? '未量' : String(v); }
    function numOrNull(v) {
        if (v === null || v === undefined || v === '') return null;
        var n = Number(v);
        return isFinite(n) ? n : null;
    }

    /* 内核与存储一律**字面量读**：模块接线审计扫的是「源码里有没有真读这个全局」，
     * 字符串索引在它眼里等于零消费，会把「接好了」误判成静默腐烂。 */
    function kernelOf() {
        try {
            if (typeof globalThis !== 'undefined' && globalThis.LonShaFloorScrubber) return globalThis.LonShaFloorScrubber;
            if (typeof window !== 'undefined' && window.LonShaFloorScrubber) return window.LonShaFloorScrubber;
        } catch (e) { /* 宿主没有就按缺席处理 */ }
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
    /**
     * rootOf(env)：被擦的那棵树。真宿主是 plugin.engine（MemoryEngine 实例，
     *   summary / vector / suspense / reflection / pairMem / ledger 全挂在它身上，
     *   rollbackFloor 也在它身上）；判据用 env.floorRoot 注入同形对象。
     */
    function rootOf(env) {
        var e = objOf(env) || {};
        if (Object.prototype.hasOwnProperty.call(e, 'floorRoot')) return objOf(e.floorRoot);
        var p = objOf(e.plugin);
        var eng = p ? objOf(p.engine) : null;
        return eng;
    }
    /** 宿主级联入口：没有它就只能预览与校验，不能删。 */
    function hostOf(env) {
        var rt = rootOf(env);
        if (rt && typeof rt.rollbackFloor === 'function') return rt;
        return null;
    }
    function pagePayload(env) {
        var S = storeOf();
        var p = objOf(objOf(env) && env.plugin);
        if (!S || !p) return null;
        try { return objOf(S.read(p, PAGE_ID)); } catch (e) { return null; }
    }
    function journalOf(env) {
        var e = objOf(env) || {};
        var inj = objOf(e.journal);
        if (inj && inj.kind === 'floor_scrub') return inj;
        var pl = pagePayload(e);
        var j = pl ? objOf(pl.journal) : null;
        return j && j.kind === 'floor_scrub' ? j : null;
    }
    /* 回执来源：显式注入（判据与入口）优先，其次落盘的单页负载。
     *   为何要给注入口：擦除发生在同一个会话里时，入口手里已经有回执，
     *   再去读一次盘上负载等于向**可能失败的那一步**多要一次答案。
     *   注入仍走同一个形状（objOf），不会让两边出现两套字段。 */
    function lastReceiptOf(env) {
        var e = objOf(env) || {};
        var inj = objOf(e.lastReceipt);
        if (inj) return inj;
        var pl = pagePayload(e);
        return pl ? objOf(pl.receipt) : null;
    }
    /**
     * floorOf(env)：这一页要擦哪一层。
     *   优先级：显式 env.floor（判据与入口传入）> 落盘账本里记的楼层（玩家上次擦的那层）> 无。
     *   **不猜**：猜错一位擦掉的就是别人的记忆，故没有就如实渲染「还没选楼层」。
     */
    function floorOf(env) {
        var e = objOf(env) || {};
        var given = numOrNull(e.floor);
        if (given !== null) return given;
        var j = journalOf(e);
        var jf = j ? numOrNull(j.floor) : null;
        if (jf !== null) return jf;
        var rc = lastReceiptOf(e);
        return rc ? numOrNull(rc.floor) : null;
    }
    /** 四个可还回面的当前位置（还原只认这四本数组）。 */
    function arraysOf(env) {
        var rt = rootOf(env);
        if (!rt) return null;
        var sum = objOf(rt.summary);
        var vec = objOf(rt.vector);
        var sus = objOf(rt.suspense);
        var ref = objOf(rt.reflection);
        return {
            summaries: sum && Array.isArray(sum.summaries) ? sum.summaries : listOf(null),
            vectors: vec && Array.isArray(vec.vectors) ? vec.vectors : listOf(null),
            suspense: sus && Array.isArray(sus.items) ? sus.items : listOf(null),
            reflection: ref && Array.isArray(ref.items) ? ref.items : listOf(null)
        };
    }
    /* 还原的写回目标（**只有这四条**：与内核 SURFACES 里 undoable 的四面一一对应）。 */
    var TARGETS = {
        summaries: { holder: 'summary', field: 'summaries', label: '日报' },
        vectors: { holder: 'vector', field: 'vectors', label: '向量' },
        suspense: { holder: 'suspense', field: 'items', label: '悬念簿' },
        reflection: { holder: 'reflection', field: 'items', label: '反思' }
    };
    /**
     * writeBackRestore(env, arrays) -> {ok, wrote[], skipped[], reason}
     *   只写回账本里真有的那几面，且只在宿主确实挂着那一面时才写。
     *   跳过要**逐面记账**：静默跳过等于「还原了一部分而报告说全好了」。
     */
    function writeBackRestore(env, arrays) {
        var rt = rootOf(env);
        if (!rt) return { ok: false, reason: 'root-absent', wrote: [], skipped: [] };
        var a = objOf(arrays);
        if (!a) return { ok: false, reason: 'arrays-absent', wrote: [], skipped: [] };
        var wrote = [];
        var skipped = [];
        var keys = Object.keys(a);
        for (var i = 0; i < keys.length; i++) {
            var k = keys[i];
            var t = TARGETS[k];
            if (!t) { skipped.push({ key: k, why: 'no-target（本页不认识这一面，不猜它写哪儿）' }); continue; }
            var holder = objOf(rt[t.holder]);
            if (!holder) { skipped.push({ key: k, why: 'holder-absent（宿主没挂 ' + t.holder + '）' }); continue; }
            if (!Array.isArray(holder[t.field])) { skipped.push({ key: k, why: 'field-not-array（' + t.holder + '.' + t.field + ' 不是数组）' }); continue; }
            holder[t.field] = a[k];
            wrote.push(k);
        }
        if (!wrote.length) return { ok: false, reason: 'no-target', wrote: wrote, skipped: skipped };
        return { ok: true, reason: 'written', wrote: wrote, skipped: skipped };
    }

    /* ---------------- 1 现状 ---------------- */
    function statusSection(pv) {
        var p = objOf(pv);
        if (!p) {
            return { face: 'absent', rows: [], text: '还没预览：按楼层擦除之前必须先数一遍（不知道会删什么就不要按）。' };
        }
        if (p.face === 'absent') return { face: 'absent', rows: [], text: textOf(p.text) };
        var rows = listOf(p.rows).map(function (r) {
            return {
                key: textOf(r.label), count: String(r.count),
                undo: r.undoable ? '可撤销' : '不可撤销',
                why: textOf(r.why)
            };
        });
        var uns = listOf(p.unsupported).map(function (u) {
            return { key: textOf(u.label), count: '不报', undo: '-', why: textOf(u.why) };
        });
        return { face: p.face, rows: rows.concat(uns), text: textOf(p.text) };
    }

    /* ---------------- 2 撤回边界 ---------------- */
    function undoNoticeSection(pv) {
        var p = objOf(pv);
        if (!p || p.face === 'absent') {
            return { face: 'absent', rows: [], text: '得先有预览读数，才知道哪两面撤不回来。' };
        }
        var rows = [];
        for (var i = 0; i < listOf(p.rows).length; i++) {
            var r = objOf(p.rows[i]) || {};
            if (r.undoable) continue;
            rows.push({ key: textOf(r.label), count: String(r.count), why: textOf(r.why) });
        }
        return {
            face: rows.length ? 'ok' : 'empty',
            rows: rows,
            /* 这一句是全页最该被读到的一句：**不可撤销**不是免责声明，是按下去之前的告知。 */
            text: rows.length
                ? '注意：上面这些面的数据撤不回来（半还原比不还原更糟：会造出「数据回来了、账本对不上」的树）。'
                    + '本页只对日报 / 向量 / 悬念簿 / 反思四面做还原。'
                : '这一层在不可撤销的两面上没有条目（群像 0 / 账本键无）。'
        };
    }

    /* ---------------- 3 六面不读 ---------------- */
    function opaqueSection(kernel) {
        var K = kernel || kernelOf();
        var list = K ? listOf(K.OPAQUE) : [];
        var rows = list.map(function (o) {
            return { key: textOf(objOf(o) && o.label), why: textOf(objOf(o) && o.why) };
        });
        return {
            face: rows.length ? 'ok' : 'empty',
            rows: rows,
            /* 为什么不是 0：报 0 会让玩家以为「这层在这面没留东西」，而事实是本页没读。 */
            text: rows.length
                ? '这 ' + rows.length + ' 面由宿主 rollbackFloor 级联处理，本页**一个数都不报**（报 0 会骗人：'
                    + '玩家会以为这层在这些面没留东西，而事实是本页没读）。'
                : '内核不在装载面，连「哪六面不读」都报不出来。'
        };
    }

    /* ---------------- 4 快照与擦除 ---------------- */
    function snapshotSection(journal, hostReady) {
        var j = objOf(journal);
        if (!j) {
            return {
                face: 'absent', rows: [],
                text: hostReady
                    ? '账本还没有：按「擦除」会**先落账本再动手**；账本落不下去就不删。'
                    : '账本还没有，而且宿主级联入口（engine.rollbackFloor）不在装载面：本页只能预览与校验，不能删。'
            };
        }
        var counts = objOf(j.counts) || {};
        var rows = Object.keys(TARGETS).map(function (k) {
            return { key: TARGETS[k].label, count: fmt(numOrNull(counts[k]) === null ? 0 : counts[k]), undo: '可撤销' };
        });
        var total = 0;
        Object.keys(TARGETS).forEach(function (k) { total += numOrNull(counts[k]) === null ? 0 : Number(counts[k]); });
        return {
            face: total > 0 ? 'ok' : 'empty',
            rows: rows,
            text: '账本在：楼层 ' + textOf(j.floor) + ' 的快照共 ' + total + ' 条（可还回），版本 ' + textOf(j.version) + '。'
                + '还原按**原始下标**回插，不是追加到末尾（只还原数据不还原行为等于没还原）。'
        };
    }

    /* ---------------- 5 残留校验 ---------------- */
    function residueSection(rs) {
        var r = objOf(rs);
        if (!r) return { face: 'absent', rows: [], text: '还没擦除，或还没校验：删完之后再数一遍才有读数。' };
        var rows = listOf(r.rows).map(function (x) {
            return { key: textOf(objOf(x) && x.label), count: String(objOf(x) && x.count), undo: (objOf(x) && Number(x.count) === 0) ? '干净' : '还剩' };
        });
        return { face: r.clean === true ? 'ok' : 'empty', rows: rows, text: textOf(r.text) };
    }

    /* ---------------- 6 还原与报告 ---------------- */
    function restoreSection(journal, chk) {
        var j = objOf(journal);
        if (!j) return { face: 'absent', rows: [], text: '没有账本就没有还原：这一页不会假装「还能撤」。' };
        var c = objOf(chk);
        if (c && c.restored === true) {
            return {
                face: 'empty', rows: [],
                text: '账本里的行已经回到 ' + textOf(c.key) + ' 这一面上了：再还原一次就是复制两份，'
                    + '故本页按**现场状态**拦住第二次（不靠谁记得置标志）。'
            };
        }
        return {
            face: 'ok', rows: [],
            text: '账本可还回楼层 ' + textOf(j.floor) + ' 的日报 / 向量 / 悬念簿 / 反思：按原始下标升序回插，'
                + '宿主没挂的那一面逐面记「跳过」，不静默略过。'
        };
    }

    function receiptSection(receipt) {
        var rc = objOf(receipt);
        if (!rc) return { face: 'absent', rows: [], text: '还没有回执：这一页还没真擦过一层。' };
        var rows = [];
        rows.push({ key: '楼层', value: fmt(rc.floor), note: rc.kind ? textOf(rc.kind) : '' });
        rows.push({ key: '宿主返回', value: fmt(rc.host), note: rc.host === 1 ? '级联走完（返回计数不是账）' : (textOf(rc.hostThrew) ? '抛错：' + textOf(rc.hostThrew) : '宿主拒绝或没走') });
        var snap = objOf(rc.snapshotCounts) || {};
        rows.push({ key: '快照', value: Object.keys(snap).map(function (k) { return k + ' ' + fmt(snap[k]); }).join(' / ') || '无', note: '可还回四面的条数' });
        rows.push({ key: '残留', value: fmt(rc.residueLeft), note: rc.residueClean === true ? '级联删净了' : '没删净（读数，不是失败）' });
        return {
            face: 'ok', rows: rows,
            text: '回执：楼层 ' + textOf(rc.floor) + '，宿主返回 ' + fmt(rc.host)
                + '，擦前已知面 ' + fmt(rc.known) + ' 条，擦后残留 ' + fmt(rc.residueLeft) + ' 条。'
        };
    }

    function reportSection(view) {
        var v = objOf(view) || {};
        var t = exportText(v);
        return { face: t ? 'ok' : 'empty', rows: [], text: t };
    }

    /** 确定性导出：无时间戳、无盘上路径；同一读数两次导出逐字节相同。 */
    function exportText(view) {
        var v = objOf(view) || {};
        var K = kernelOf();
        var S = objOf(v.sections) || {};
        var pv = objOf(v.pv);
        var rs = objOf(v.residue);
        if (!K) return '';
        var lines = [];
        lines.push('按楼层擦除报告（L30-FA3 玩家面 ' + PAGE_ID + '，内核 ' + textOf(K.VERSION) + '）');
        if (!pv) {
            lines.push('[楼层] 未选（未预览）');
        } else {
            lines.push('[楼层] ' + textOf(pv.floor) + '（预览 ' + textOf(pv.face) + '）');
            var rows = listOf(pv.rows);
            for (var i = 0; i < rows.length; i++) {
                var r = objOf(rows[i]) || {};
                lines.push('  - ' + textOf(r.label) + '：' + textOf(r.count) + ' 条（' + (r.undoable ? '可撤销' : '不可撤销') + '）');
            }
            var un = listOf(pv.unsupported);
            for (var j = 0; j < un.length; j++) {
                lines.push('  - ' + textOf(objOf(un[j]) && un[j].label) + '：取不到（引擎没挂 / 形状不认识）');
            }
            var op = listOf(pv.opaque);
            for (var k = 0; k < op.length; k++) {
                lines.push('  - ' + textOf(objOf(op[k]) && op[k].label) + '：本页不读（宿主级联处理）');
            }
            lines.push('[状态行] ' + textOf(K.stateLine(pv, rs)));
        }
        var rc = objOf(v.receipt);
        if (rc) lines.push('[回执] 宿主返回 ' + fmt(rc.host) + '，擦后残留 ' + fmt(rc.residueLeft) + ' 条');
        lines.push('[口径] 删除只由宿主 rollbackFloor 执行；本页只做预览 / 快照 / 残留校验 / 还原，不复制删除规则。');
        lines.push('[边界] 可撤销的只有日报、向量、悬念簿、反思四面；群像条目与楼层账本键只数不还；另有六面本页不读。');
        var out = lines.join('\n');
        if (LEAK.test(out)) return '（导出被拦下：文本里出现了盘上路径或对象串，宁可不出也不泄路径。）';
        return out;
    }

    /* ---------------- 视图装配 ---------------- */
    function buildView(env) {
        var K = kernelOf();
        var rt = rootOf(env);
        var host = hostOf(env);
        var fl = floorOf(env);
        var blockers = [];
        var err = '';
        var pv = null;

        if (!K) blockers.push('kernel-absent');
        if (!rt) blockers.push('root-absent');
        if (fl === null) blockers.push('floor-not-chosen');
        if (!host) blockers.push('host-absent');

        if (K && rt) {
            try { pv = K.preview(rt, fl); } catch (e) { err = textOf(e && e.message); }
        }
        var journal = journalOf(env);
        var receipt = lastReceiptOf(env);
        /* 删过没有，决定「残留」这一列能不能报数。
         *   没删过时各面本来就满着，若照样把「当前条数」当残留报，那是**读数撒谎**：
         *   玩家会读到「擦除后残留 7 条（级联没删净）」，而其实一次都还没删。
         *   故没有真删过的回执，残留一律按「未校验」渲染。 */
        var deleted = !!(receipt && (numOrNull(receipt.host) !== null || textOf(receipt.hostThrew) !== ''));
        var rs = null;
        if (K && rt && pv && pv.face !== 'absent' && deleted) {
            /* 真删过才数：这一列必须对应「删了之后」，不能对应「什么也没做」。 */
            try { rs = K.residue(rt, pv.floor); } catch (e2) { rs = null; }
        }
        var chk = null;
        if (K && journal) {
            var cur = arraysOf(env);
            try { chk = cur ? K.alreadyRestored(cur, journal) : null; } catch (e3) { chk = null; }
        }

        var face;
        if (!K || !rt) face = 'absent';
        else if (err) face = 'error';
        else if (pv && pv.face === 'empty') face = 'empty';
        else face = 'ok';

        var sections = {
            status: statusSection(pv),
            undo: undoNoticeSection(pv),
            opaque: opaqueSection(K),
            snapshot: snapshotSection(journal, !!host),
            residue: residueSection(rs),
            restore: restoreSection(journal, chk),
            receipt: receiptSection(receipt)
        };
        var totals = pv && objOf(pv.totals) ? pv.totals : { known: null, undoable: null, opaque: null };
        var summary = {
            floor: fl === null ? '' : String(fl),
            known: totals.known === null ? '' : String(totals.known),
            undoable: totals.undoable === null ? '' : String(totals.undoable),
            opaque: totals.opaque === null ? '' : String(totals.opaque),
            journal: journal ? 'yes' : 'no',
            host: host ? 'yes' : 'no',
            residue: rs ? String(rs.left) : '',
            face: pv ? textOf(pv.face) : 'none'
        };
        var text = fl === null
            ? '还没选楼层：先填一个楼层号再预览（楼层号错一位，擦掉的就是别人的记忆）。'
            : (K && pv ? textOf(K.stateLine(pv, rs)) : '内核不在装载面：预览 / 快照 / 残留校验都算不出来（不是「这层没留东西」）。')
                + (blockers.length ? ' 待办：' + blockers.join('、') + '。' : '');
        var view = {
            face: face, reason: blockers.length ? 'blocked' : 'ok',
            floor: fl, pv: pv, residue: rs, journal: journal, receipt: receipt,
            summary: summary, sections: sections, blockers: blockers, text: text, error: err
        };
        view.sections.report = reportSection(view);
        view.exportText_ = exportText(view);
        return view;
    }

    /* ---------------- 落盘 ---------------- */
    /**
     * persistJournal(plugin, snap, injected)
     *   擦除前的**前置条件**：账本先落地。注入式（判据）视为「已在手」。
     *   为什么先于删除：删完再说「账本没存下」时，数据已经在另一边没了。
     */
    function persistJournal(plugin, snap, injected) {
        if (objOf(injected) && injected.kind === 'floor_scrub') {
            return Promise.resolve({ ok: true, journalSaved: true, persisted: false, reason: 'injected' });
        }
        var S = storeOf();
        if (!S) return Promise.resolve({ ok: false, journalSaved: false, persisted: false, reason: 'store-absent' });
        if (!plugin || typeof plugin !== 'object') return Promise.resolve({ ok: false, journalSaved: false, persisted: false, reason: 'plugin-absent' });
        return Promise.resolve(S.write(plugin, PAGE_ID, { journal: snap })).then(function (w) {
            var ok = !!objOf(w) && objOf(w).ok === true && objOf(w).persisted === true;
            return {
                ok: ok, journalSaved: ok, persisted: ok, bytes: objOf(w) && objOf(w).bytes,
                reason: ok ? 'journal-saved' : (textOf(objOf(w) && w.reason) || 'journal-write-failed')
            };
        }, function (err) {
            return { ok: false, journalSaved: false, persisted: false, reason: 'journal-threw:' + textOf(err && err.message) };
        });
    }
    /** 回执永远先尝试落；超单页 8KB 就摘掉账本只落回执，并**如实报**账本没落。 */
    function persistResult(plugin, receipt, journal) {
        var S = storeOf();
        if (!S) return Promise.resolve({ ok: false, persisted: false, reason: 'store-absent', journalSaved: false });
        if (!plugin || typeof plugin !== 'object') return Promise.resolve({ ok: false, persisted: false, reason: 'plugin-absent', journalSaved: false });
        var payload = { receipt: receipt };
        if (journal) payload.journal = journal;
        return Promise.resolve(S.write(plugin, PAGE_ID, payload)).then(function (w) {
            var ok = !!objOf(w) && objOf(w).ok === true;
            var persisted = ok && objOf(w).persisted === true;
            if (ok) return { ok: true, persisted: persisted, bytes: objOf(w).bytes, journalSaved: !!journal, reason: persisted ? 'saved' : 'not-persisted' };
            var why = textOf(objOf(w) && w.reason) || 'write-failed';
            if (why !== 'too-big') return { ok: false, persisted: false, reason: why, journalSaved: false };
            return Promise.resolve(S.write(plugin, PAGE_ID, { receipt: receipt, journalOverflow: { at: null, why: 'too-big', max: 8192 } })).then(function (w2) {
                return {
                    ok: !!objOf(w2) && objOf(w2).ok === true,
                    persisted: !!objOf(w2) && objOf(w2).persisted === true,
                    reason: 'journal-too-big',
                    journalSaved: false
                };
            });
        }, function (err) {
            return { ok: false, persisted: false, reason: 'persist-threw:' + textOf(err && err.message), journalSaved: false };
        });
    }

    var PAGES = {
        Q51: {
            id: PAGE_ID,
            title: '按楼层擦除',
            plan: 'L30-FA3',
            engine: { global: 'LonShaFloorScrubber', part: 'preview', file: 'floor-scrubber.js' },
            read: function (env) {
                var kit = env.kit;
                var view = buildView(env);
                var s = view.sections;
                if (!kernelOf()) {
                    return kit.blank('absent', this.title,
                        '擦除要的内核不在装载面（floor-scrubber.js）：预览、快照、残留校验、还原都算不出来（不是「这层没留东西」）。',
                        ['这一页只管按楼层擦；按时间或按角色擦是另一件事，不在本页口径里。']);
                }
                if (view.floor === null) {
                    /* 「还没选楼层」既不是 absent 也不是 empty：面板是好的，等玩家给一个楼层号。 */
                    return kit.page({
                        title: this.title,
                        kpis: [
                            { label: '楼层', value: '未选' },
                            { label: '宿主级联', value: view.summary.host === 'yes' ? '在' : '不在' },
                            { label: '账本', value: view.summary.journal === 'yes' ? '在' : '无' }
                        ],
                        sections: [
                            { kind: 'note', title: '先选楼层', text: view.text },
                            { kind: 'note', title: '六面不读', text: s.opaque.text },
                            { kind: 'table', title: '本页一个数都不报的六面', columns: [{ key: 'key', label: '面' }, { key: 'why', label: '为什么不报' }], rows: s.opaque.rows, emptyText: '（内核不在装载面）' },
                            { kind: 'note', title: '撤回边界', text: '可撤销的只有日报 / 向量 / 悬念簿 / 反思四面；群像条目与楼层账本键只数不还。' }
                        ],
                        notes: [view.text],
                        actions: [{ id: 'preview', act: 'preview', label: '按楼层预览（只读，不改任何数据）' }]
                    });
                }
                if (view.face === 'absent') {
                    return kit.blank('absent', this.title, textOf(view.text),
                        ['Q50 长期记忆压实答「这些日报能不能并」；本页答「这一楼留下了什么、删了怎么还」：两页读同一棵树，做的事不同。']);
                }
                if (view.face === 'error') {
                    return kit.blank('error', this.title, textOf(view.error || view.text));
                }
                if (view.face === 'empty') {
                    return kit.blank('empty', this.title, textOf(s.status.text),
                        ['这是「查过且是空的」，不是「没查」；另有 ' + view.summary.opaque + ' 面本页不读。']);
                }
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '楼层', value: view.summary.floor },
                        { label: '已知面', value: view.summary.known },
                        { label: '可撤销', value: view.summary.undoable },
                        { label: '不读面', value: view.summary.opaque },
                        { label: '账本', value: view.summary.journal === 'yes' ? '在' : '无' },
                        { label: '残留', value: view.summary.residue === '' ? '未校验' : view.summary.residue }
                    ],
                    sections: [
                        { kind: 'note', title: '当前状态', text: view.text },
                        { kind: 'note', title: '各面读数', text: s.status.text },
                        { kind: 'table', title: '这一楼在各面的条数', columns: [{ key: 'key', label: '面' }, { key: 'count', label: '条数' }, { key: 'undo', label: '能否还原' }, { key: 'why', label: '说明' }], rows: s.status.rows, emptyText: '（这一面取不到）' },
                        { kind: 'note', title: '撤回边界（按下去之前就该知道）', text: s.undo.text },
                        { kind: 'table', title: '撤不回来的面', columns: [{ key: 'key', label: '面' }, { key: 'count', label: '条数' }, { key: 'why', label: '为什么撤不回来' }], rows: s.undo.rows, emptyText: '（这一层在这两面没有条目）' },
                        { kind: 'note', title: '六面不读', text: s.opaque.text },
                        { kind: 'table', title: '本页一个数都不报的六面', columns: [{ key: 'key', label: '面' }, { key: 'why', label: '为什么不报' }], rows: s.opaque.rows, emptyText: '（内核不在装载面）' },
                        { kind: 'note', title: '快照与擦除', text: s.snapshot.text },
                        { kind: 'table', title: '账本里可还回的四面', columns: [{ key: 'key', label: '面' }, { key: 'count', label: '条数' }, { key: 'undo', label: '口径' }], rows: s.snapshot.rows, emptyText: '（还没有账本）' },
                        { kind: 'note', title: '残留校验', text: s.residue.text },
                        { kind: 'table', title: '擦后逐面残留', columns: [{ key: 'key', label: '面' }, { key: 'count', label: '还剩' }, { key: 'undo', label: '口径' }], rows: s.residue.rows, emptyText: '（还没擦除）' },
                        { kind: 'note', title: '还原', text: s.restore.text },
                        { kind: 'note', title: '回执', text: s.receipt.text },
                        { kind: 'table', title: '最近一次擦除的账', columns: [{ key: 'key', label: '项' }, { key: 'value', label: '值' }, { key: 'note', label: '说明' }], rows: s.receipt.rows, emptyText: '（还没擦过）' },
                        { kind: 'note', title: '报告', text: s.report.text }
                    ],
                    notes: [view.text],
                    actions: [
                        { id: 'preview', act: 'preview', label: '重新预览（只读，不改任何数据）' },
                        { id: 'scrub', act: 'scrub', label: '先落账本再擦除（委派宿主级联）' },
                        { id: 'residue', act: 'residue', label: '只做残留校验（删除之后再数一遍）' },
                        { id: 'restore', act: 'restore', label: '按账本还原（原始下标回插）' },
                        { id: 'save-receipt', act: 'save-receipt', label: '把这份报告落盘' }
                    ]
                });
            },
            run: function (plugin, actId, value) {
                var o = objOf(value) || {};
                var env = { plugin: plugin, floor: o.floor, floorRoot: o.floorRoot, journal: o.journal };
                var K = kernelOf();
                var rt = rootOf(env);

                if (actId === 'preview') {
                    if (!K) return Promise.resolve({ ok: false, persisted: false, reason: 'kernel-absent' });
                    if (!rt) return Promise.resolve({ ok: false, persisted: false, reason: 'root-absent' });
                    var n0 = K.normFloor(o.floor);
                    if (!n0.ok) return Promise.resolve({ ok: false, persisted: false, reason: n0.why });
                    var pv0 = K.preview(rt, n0.floor);
                    return Promise.resolve({
                        ok: pv0.face === 'ok', persisted: false, reason: 'preview-' + textOf(pv0.face),
                        floor: n0.floor, face: textOf(pv0.face),
                        known: pv0.totals.known, undoable: pv0.totals.undoable, opaque: pv0.totals.opaque,
                        rows: listOf(pv0.rows).map(function (r) { return { key: r.key, count: r.count, undoable: r.undoable }; })
                    });
                }

                if (actId === 'residue') {
                    if (!K) return Promise.resolve({ ok: false, persisted: false, reason: 'kernel-absent' });
                    if (!rt) return Promise.resolve({ ok: false, persisted: false, reason: 'root-absent' });
                    var rs0 = K.residue(rt, o.floor === undefined ? floorOf(env) : o.floor);
                    if (!rs0.ok) return Promise.resolve({ ok: false, persisted: false, reason: rs0.reason });
                    return Promise.resolve({ ok: true, persisted: false, reason: rs0.clean ? 'clean' : 'leftover', floor: rs0.floor, left: rs0.left, clean: rs0.clean });
                }

                if (actId === 'save-receipt') {
                    var v1 = buildView(env);
                    var ex = exportText(v1);
                    if (LEAK.test(ex)) return Promise.resolve({ ok: false, persisted: false, reason: 'path-leak' });
                    var rec1 = {
                        kind: K ? K.KIND : 'floor_scrub', version: K ? K.VERSION : '',
                        floor: v1.floor, host: null, hostThrew: '',
                        snapshotCounts: v1.journal ? objOf(v1.journal.counts) : null,
                        residueLeft: v1.residue ? v1.residue.left : null,
                        residueClean: v1.residue ? v1.residue.clean === true : null,
                        known: v1.summary.known === '' ? null : numOrNull(v1.summary.known),
                        text: ex
                    };
                    return persistResult(plugin, rec1, v1.journal).then(function (w1) {
                        return { ok: !!w1.ok, persisted: !!w1.persisted, reason: w1.reason || 'saved', journalSaved: w1.journalSaved === true, bytes: ex.length };
                    });
                }

                if (actId === 'scrub') {
                    if (!K) return Promise.resolve({ ok: false, persisted: false, reason: 'kernel-absent' });
                    if (!rt) return Promise.resolve({ ok: false, persisted: false, reason: 'root-absent' });
                    var n1 = K.normFloor(o.floor);
                    if (!n1.ok) return Promise.resolve({ ok: false, persisted: false, reason: n1.why });
                    var host = hostOf(env);
                    if (!host) return Promise.resolve({ ok: false, persisted: false, reason: 'host-absent', floor: n1.floor });
                    /* 快照必须在调用宿主**之前**取：宿主动手之后再去拷，拷到的是残骸。 */
                    var snap = K.snapshot(rt, n1.floor);
                    if (!snap.ok) return Promise.resolve({ ok: false, persisted: false, reason: snap.reason, floor: n1.floor });
                    var pvPre = K.preview(rt, n1.floor);
                    return persistJournal(plugin, snap, o.journal).then(function (pj) {
                        /* 撤不回来的删除不允许按：账本没落地就到此为止。 */
                        if (!pj.ok) {
                            return {
                                ok: false, persisted: false, reason: 'journal-not-persisted',
                                floor: n1.floor, snapshot: objOf(snap.counts), journalSaved: false,
                                detail: pj.reason
                            };
                        }
                        var hr = null;
                        var threw = '';
                        try { hr = host.rollbackFloor(n1.floor); }
                        catch (e) { threw = textOf(e && e.message); }
                        var rs1 = K.residue(rt, n1.floor);
                        var rec2 = {
                            kind: K.KIND, version: K.VERSION, floor: n1.floor,
                            host: numOrNull(hr), hostThrew: threw,
                            snapshotCounts: objOf(snap.counts),
                            residueLeft: rs1.ok ? rs1.left : null,
                            residueClean: rs1.ok ? rs1.clean === true : null,
                            known: objOf(pvPre) && objOf(pvPre.totals) ? pvPre.totals.known : null,
                            undoable: objOf(pvPre) && objOf(pvPre.totals) ? pvPre.totals.undoable : null
                        };
                        return persistResult(plugin, rec2, snap).then(function (w2) {
                            var hostOk = numOrNull(hr) === 1;
                            return {
                                ok: hostOk && !threw, persisted: !!w2.persisted,
                                reason: threw ? 'host-threw' : (hostOk ? 'scrubbed' : 'host-refused'),
                                floor: n1.floor,
                                host: rec2.host, hostThrew: threw,
                                snapshot: objOf(snap.counts),
                                residue: rs1.ok ? { left: rs1.left, clean: rs1.clean } : { left: null, clean: null },
                                journalSaved: w2.journalSaved === true,
                                write: w2
                            };
                        });
                    }, function (err) {
                        return { ok: false, persisted: false, reason: 'journal-threw:' + textOf(err && err.message), floor: n1.floor };
                    });
                }

                if (actId === 'restore') {
                    if (!K) return Promise.resolve({ ok: false, persisted: false, reason: 'kernel-absent' });
                    if (!rt) return Promise.resolve({ ok: false, persisted: false, reason: 'root-absent' });
                    var j = journalOf(env);
                    if (!j) return Promise.resolve({ ok: false, persisted: false, reason: 'journal-absent' });
                    var cur = arraysOf(env);
                    if (!cur) return Promise.resolve({ ok: false, persisted: false, reason: 'arrays-absent' });
                    var chk = K.alreadyRestored(cur, j);
                    /* 按现场状态拦第二次：判据永远为假就等于没写，故不靠标志。 */
                    if (chk.restored) return Promise.resolve({ ok: false, persisted: false, reason: 'already-restored', key: chk.key });
                    var res = K.restore(cur, j);
                    if (!res.ok) return Promise.resolve({ ok: false, persisted: false, reason: res.reason });
                    var wb = writeBackRestore(env, res.arrays);
                    if (!wb.ok) return Promise.resolve({ ok: false, persisted: false, reason: wb.reason, skipped: wb.skipped, restored: res.receipt.restored });
                    var rec3 = {
                        kind: K.KIND, version: K.VERSION, floor: j.floor,
                        host: null, hostThrew: '',
                        snapshotCounts: objOf(j.counts),
                        residueLeft: null, residueClean: null,
                        known: null, restored: res.receipt.restored, wrote: wb.wrote
                    };
                    return persistResult(plugin, rec3, j).then(function (w3) {
                        return {
                            ok: true, persisted: !!w3.persisted, reason: 'restored',
                            floor: j.floor, restored: res.receipt.restored,
                            per: res.receipt.per, wrote: wb.wrote, skipped: wb.skipped,
                            journalSaved: w3.journalSaved === true
                        };
                    });
                }
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };

    return Object.freeze({
        VERSION: VERSION,
        PAGE_ID: PAGE_ID,
        rootOf: rootOf,
        hostOf: hostOf,
        floorOf: floorOf,
        journalOf: journalOf,
        arraysOf: arraysOf,
        writeBackRestore: writeBackRestore,
        statusSection: statusSection,
        undoNoticeSection: undoNoticeSection,
        opaqueSection: opaqueSection,
        snapshotSection: snapshotSection,
        residueSection: residueSection,
        restoreSection: restoreSection,
        receiptSection: receiptSection,
        reportSection: reportSection,
        buildView: buildView,
        exportText: exportText,
        TARGETS: TARGETS,
        PAGES: PAGES
    });
});
