/* ============================================================
 * compaction-page.js - L30-FA2 长期记忆压实（玩家面 Q50）
 *
 * 【治的欠债】引擎里「日报」（engine.summary.summaries）一路只增不压：
 *   恢复备份、seed 前情承接、分支合并、归档位移都会让同一段正文在两条日报里各写一遍。
 *   玩家能看到的只有「记忆 N 条」，看不到「其中两条其实是同一件事、并掉能省多少、
 *   并掉之后还能不能还原」。这一页把这三件事一次答完。
 *
 * 【六件事】
 *   ① 现状      日报 / 已折叠 / 卷 / 史记 / 锁定事实 各多少（四态分开）
 *   ② 重复组    指纹相同的那几条是谁，留哪条、并掉哪条、省多少字
 *   ③ 合并预览  楼层并集 + **会变空的楼层**（这是本页最有价值的那一列）
 *   ④ 拒绝名单  进不了组的逐条具名（缺 id / 缺正文 / 太短 / 已折叠进卷 / 范围判不出）
 *   ⑤ 回执      最近一次真压实的账（组数 / 并掉几条 / 省字 / 落盘状态）
 *   ⑥ 撤销      撤销账本在不在、还能不能撤、撤过一次之后为什么不能再撤
 *
 * 【四条纪律】
 *   (1) 不自算第二套判定：归组 / 方案 / 撤销全由 memory-compaction.js 出，页面只排版与落盘。
 *   (2) 四态四种文本：
 *         absent（引擎没挂长期记忆这一面，装配没跑完）
 *         empty （挂上了，但日报是空的 —— 没有可比的东西）
 *         ok    （有读数）
 *         error （内核抛错）
 *       四种处置不同（去看装配 / 去写记忆 / 直接压实 / 去看报错）。
 *   (3) 缺读数记 null 不记 0：「没有重复组」是 0，「没扫到」是 null，两者不许同形。
 *   (4) **本页是全仓少数会改玩家记忆的页**：只改一处 engine.summary.summaries，
 *       每次改都留撤销账本，并且账本与回执都落盘（走 LonShaPlayerFacesStore）。
 *       落盘失败（含单页 8KB 上限）如实报 persisted=false，绝不说「已保存」。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaCompactionPage = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    var VERSION = '1.0.0-l30fa2';
    var PAGE_ID = 'Q50';
    var LEAK = /(\/home\/|node_modules|\[object Object\])/;

    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v === null || v === undefined ? '' : String(v); }
    function fmt(v) { return v === null || v === undefined ? '未量' : String(v); }
    function clip(s, n) {
        var t = textOf(s);
        return t.length > n ? (t.slice(0, n) + '...') : t;
    }

    /* 内核与存储一律**字面量读**（不是 root[name] 字符串索引）：
     *   模块接线审计 scan_module_wiring B4 扫的是「源码里有没有真读这个全局」，
     *   字符串索引在它眼里等于零消费 —— 会把「接好了」误判成静默腐烂。 */
    function kernelOf() {
        try {
            if (typeof globalThis !== 'undefined' && globalThis.LonShaMemoryCompaction) return globalThis.LonShaMemoryCompaction;
            if (typeof window !== 'undefined' && window.LonShaMemoryCompaction) return window.LonShaMemoryCompaction;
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

    /* ---------------- 取数：注入优先，其次真引擎 ---------------- */
    /**
     * memoryOf(env) -> {face, summaries[], folded, volumes, historical, locked, source}
     *   face: ok（真读到数组）/ absent（引擎没挂这一面；**不是**「没有重复」）
     * 注入式（判据、别的宿主）：env.compaction = {items: [...] | null} 显式给，就不再猜引擎。
     */
    function memoryOf(env) {
        var e = objOf(env) || {};
        var inj = objOf(e.compaction);
        if (inj && Object.prototype.hasOwnProperty.call(inj, 'items')) {
            if (!Array.isArray(inj.items)) {
                return { face: 'absent', why: 'injected-items-not-array', summaries: [], folded: 0, volumes: 0, historical: 0, locked: 0, source: 'injected' };
            }
            var list = inj.items;
            return {
                face: 'ok', why: '', summaries: list, source: 'injected',
                folded: countFolded(list),
                volumes: listOf(inj.volumes).length,
                historical: listOf(inj.historical).length,
                locked: listOf(inj.lockedFacts).length
            };
        }
        var p = objOf(e.plugin);
        var eng = p ? objOf(p.engine) : null;
        var ss = eng ? objOf(eng.summary) : null;
        if (!ss || !Array.isArray(ss.summaries)) {
            return { face: 'absent', why: ss ? 'summaries-not-array' : 'engine-summary-absent', summaries: [], folded: 0, volumes: 0, historical: 0, locked: 0, source: 'engine' };
        }
        var rows = ss.summaries;
        return {
            face: 'ok', why: '', summaries: rows, source: 'engine',
            folded: countFolded(rows),
            volumes: listOf(ss.volumes).length,
            historical: listOf(ss.historical).length,
            locked: listOf(ss.lockedFacts).length
        };
    }
    function countFolded(rows) {
        var n = 0;
        for (var i = 0; i < listOf(rows).length; i++) {
            var r = objOf(rows[i]);
            if (r && r.folded === true) n += 1;
        }
        return n;
    }

    /* ---------------- ① 现状 ---------------- */
    function statusSection(mem) {
        var m = objOf(mem) || { face: 'absent' };
        if (m.face === 'absent') {
            return {
                face: 'absent', rows: [],
                text: '取不到长期记忆这一面（' + textOf(m.why) + '）：引擎的 summary 没有挂上，或 summaries 不是数组。'
                    + '这是「装配还没跑完」或「这一面缺席」，**不是**「没有重复的日报」。'
            };
        }
        var rows = [
            { key: '日报（summaries）', value: String(listOf(m.summaries).length) + ' 条', note: '逐楼摘要，压实的对象' },
            { key: '其中已折叠（folded）', value: String(m.folded) + ' 条', note: '已揉进卷摘要：本轮不压实（它是溯源锚）' },
            { key: '卷（volumes）', value: String(m.volumes) + ' 个', note: '二级摘要' },
            { key: '史记（historical）', value: String(m.historical) + ' 个', note: '三级摘要' },
            { key: '锁定事实（lockedFacts）', value: String(m.locked) + ' 条', note: '玩家钉住的事实，本页不碰' }
        ];
        if (!listOf(m.summaries).length) {
            return { face: 'empty', rows: rows, text: '长期记忆挂上了，但日报是空的（0 条）：没有可比的东西，所以「重复组」这一格是空的，不是「查过且没有重复」。' };
        }
        return {
            face: 'ok', rows: rows,
            text: '长期记忆：日报 ' + listOf(m.summaries).length + ' 条（已折叠 ' + m.folded + ' 条）、卷 ' + m.volumes + ' 个、史记 ' + m.historical + ' 个、锁定事实 ' + m.locked + ' 条。'
        };
    }

    /* ---------------- ② 重复组 ---------------- */
    function groupRows(sc) {
        return listOf(sc && sc.groups).map(function (g) {
            var o = objOf(g) || {};
            return {
                label: clip(o.label, 40),
                members: String(listOf(o.members).length),
                keep: textOf(o.keepId) + (o.keepFloor === null ? '' : '（楼层 ' + o.keepFloor + '）'),
                drop: listOf(o.dropIds).join(', '),
                saved: String(o.droppedChars)
            };
        });
    }
    function groupSection(sc) {
        if (!sc) return { face: 'absent', rows: [], text: '还没扫描：重复组为空不是「没有重复」，是「还没查」。' };
        if (sc.face === 'absent') return { face: 'absent', rows: [], text: '没拿到日报数组，归组无从开始（不是「没有重复」）。' };
        if (sc.face === 'empty') {
            return { face: 'empty', rows: [], text: '查过了：' + sc.stats.total + ' 条日报里没有两条逐字相同。这是「查过且不重复」，与「没扫到」不同形。' };
        }
        return {
            face: 'ok', rows: groupRows(sc),
            text: '查过 ' + sc.stats.total + ' 条日报：' + sc.stats.groups + ' 组重复，涉及 ' + sc.stats.grouped + ' 条，可并掉 ' + sc.stats.dropCandidates + ' 条，省 ' + sc.stats.savedChars + ' 字。'
        };
    }

    /* ---------------- ③ 合并预览 ---------------- */
    function mergeSection(pl) {
        if (!pl) return { face: 'absent', rows: [], blocks: [], text: '没有方案：先扫描。' };
        var rows = listOf(pl.groups).map(function (g) {
            var o = objOf(g) || {};
            return {
                keep: textOf(o.keepId),
                floor: o.keepFloor === null ? '无楼层' : String(o.keepFloor),
                drop: listOf(o.dropIds).join(', '),
                floors: listOf(o.floors).join(','),
                absorbed: listOf(o.absorbedFloors).length ? listOf(o.absorbedFloors).join(',') : '无'
            };
        });
        var blocks = listOf(pl.blockers).map(function (b) {
            var o = objOf(b) || {};
            return { reason: textOf(o.reason), floors: listOf(o.floors).join(','), text: textOf(o.text) };
        });
        var text;
        if (pl.face === 'empty') {
            text = '没有可合并的组：方案是空的（不是「已经压实过了」）。';
        } else if (blocks.length) {
            text = '方案会留下没有日报的楼层（' + blocks[0].floors + '）：并掉之后引擎的空洞回填会认为这些楼层没写过，'
                + '于是**再生成一条**，压完立刻长回来。默认拒绝执行；要执行必须显式按「接受楼层空洞」。';
        } else {
            text = '方案：' + listOf(pl.groups).length + ' 组，可并掉 ' + (pl.receipt ? pl.receipt.dropped : 0) + ' 条，省 ' + (pl.receipt ? pl.receipt.savedChars : 0) + ' 字。'
                + (pl.receipt && listOf(pl.receipt.missingFloors).length ? '会变空的楼层：' + listOf(pl.receipt.missingFloors).join('、') + '。' : '没有楼层因此变空，可以放心压。');
        }
        return { face: blocks.length ? 'blocked' : (pl.face === 'ok' ? 'ok' : 'empty'), rows: rows, blocks: blocks, text: text };
    }

    /* ---------------- ④ 拒绝名单 ---------------- */
    function REFUSE_TEXT(why) {
        var m = {
            'not-an-object': '不是对象（脏条）',
            'no-id': '没有 id（无法定位，撤不回来）',
            'no-text': '没有正文（空摘要无法判重）',
            'too-short': '正文太短（「好的」「收到」逐字相同但不是同一段记忆）',
            'duplicate-id': 'id 重复（两条同 id，撤不回来）',
            'folded-into-volume': '已折叠进卷（它是卷摘要的溯源锚，压掉就答不出「这句话从哪来」）',
            'scope-unknown': '范围判不出（判不了就不并：并错一条比少并一条糟）'
        };
        var k = textOf(why);
        return m[k] ? m[k] : ('未登记的拒绝理由：' + k);
    }
    function refuseSection(sc) {
        if (!sc) return { face: 'absent', rows: [], text: '还没扫描：拒绝名单为空不是「一条都没被拒」。' };
        var rows = listOf(sc.refused).map(function (r) {
            var o = objOf(r) || {};
            return {
                at: String(o.at),
                id: textOf(o.id) || '（无 id）',
                floor: o.floor === null || o.floor === undefined ? '无楼层' : String(o.floor),
                why: textOf(o.why),
                text: REFUSE_TEXT(o.why)
            };
        });
        var counts = {};
        for (var i = 0; i < rows.length; i++) counts[rows[i].why] = (counts[rows[i].why] || 0) + 1;
        var keys = Object.keys(counts).sort();
        var head = rows.length
            ? '进不了组的有 ' + rows.length + ' 条（' + keys.map(function (k) { return k + ' x' + counts[k]; }).join('；') + '）：'
            : '没有进不了组的条目：每一条都参与了归组。';
        return { face: rows.length ? 'ok' : 'empty', rows: rows, text: head };
    }

    /* ---------------- ⑤ 回执 / ⑥ 撤销 ---------------- */
    function receiptOf(env) {
        var e = objOf(env) || {};
        var inj = objOf(e.compaction);
        if (inj && Object.prototype.hasOwnProperty.call(inj, 'receipt')) return objOf(inj.receipt);
        var S = storeOf();
        var p = objOf(e.plugin);
        if (!S || !p) return null;
        var page = S.read(p, PAGE_ID);
        return objOf(objOf(page) && page.receipt);
    }
    function journalOf(env) {
        var e = objOf(env) || {};
        var inj = objOf(e.compaction);
        if (inj && Object.prototype.hasOwnProperty.call(inj, 'journal')) return objOf(inj.journal);
        var S = storeOf();
        var p = objOf(e.plugin);
        if (!S || !p) return null;
        var page = S.read(p, PAGE_ID);
        return objOf(objOf(page) && page.journal);
    }
    function receiptSection(env) {
        var r = receiptOf(env);
        if (!r) {
            return { face: 'absent', text: '还没有压实过：没有回执。这不是「压实了 0 组」—— 一次都没跑过。' };
        }
        return {
            face: 'ok', receipt: r,
            text: '最近一次压实：' + textOf(r.groups) + ' 组，并掉 ' + textOf(r.dropped) + ' 条，省 ' + textOf(r.savedChars) + ' 字'
                + (listOf(r.missingFloors).length ? '；由此变空的楼层：' + listOf(r.missingFloors).join('、') : '；没有楼层因此变空')
                + '。'
        };
    }
    function undoSection(env) {
        var j = journalOf(env);
        if (!j) {
            return { face: 'absent', text: '没有撤销账本：要么还没压实过，要么账本没落盘（单页 8KB 上限）——后者意味着这次压实撤不回来了。' };
        }
        var removed = listOf(j.removed);
        var replaced = listOf(j.replaced);
        return {
            face: 'ok', journal: j,
            text: '撤销账本在：可还原 ' + removed.length + ' 条被并掉的日报、' + replaced.length + ' 条被改写的保留条'
                + (listOf(j.absorbedFloors).length ? '（含楼层空洞 ' + listOf(j.absorbedFloors).join('、') + '）' : '')
                + '。撤销后逐字节回到压实前（顺序也回原样，不是追加到末尾）。'
        };
    }

    /* ---------------- ⑦ 报告（确定性文本） ---------------- */
    function reportSection(parts) {
        var lines = [];
        lines.push('长期记忆压实报告（L30-FA2，页面 ' + VERSION + '）');
        lines.push('[现状] ' + textOf(objOf(parts.status) && parts.status.text));
        lines.push('[重复组] ' + textOf(objOf(parts.group) && parts.group.text));
        lines.push('[合并预览] ' + textOf(objOf(parts.merge) && parts.merge.text));
        lines.push('[拒绝名单] ' + textOf(objOf(parts.refuse) && parts.refuse.text));
        lines.push('[回执] ' + textOf(objOf(parts.receipt) && parts.receipt.text));
        lines.push('[撤销] ' + textOf(objOf(parts.undo) && parts.undo.text));
        lines.push('[口径] 只判逐字重复（剥零宽 + 折空白 + 转小写），不判同义改写、不判相似度；相似度是另一件事。');
        lines.push('[边界] 已折叠进卷的日报不压实；跨楼层并组默认拒绝，因为并掉之后引擎会把那些楼层当没写过、再生成一条。');
        lines.push('[分工] Q49 召回评测台答「这版代码有没有退步」（数据随包走）；本页答「这些日报能不能并」（数据随记忆走）。');
        var out = lines.join('\n');
        if (LEAK.test(out)) return { text: '（导出被拦下：文本里出现了盘上路径或对象串，宁可不出也不泄路径。）' };
        return { text: out };
    }

    /* ---------------- 视图 ---------------- */
    /**
     * buildView(env) -> {face, status, group, merge, refuse, receipt, undo, report, blockers, summary, text}
     *   env.compaction 注入 {items, journal, receipt, volumes, historical, lockedFacts}（判据/别的宿主）
     *   env.plugin     真宿主：读 engine.summary，落盘走 LonShaPlayerFacesStore
     *   opts.allowUncoveredFloors 由 run('apply-force') 传给内核；buildView 也接受，便于预览「接受空洞之后」的样子
     */
    function buildView(env, opts) {
        var o = objOf(opts) || {};
        var e = objOf(env) || {};
        var K = kernelOf();
        var mem = memoryOf(e);
        var status = statusSection(mem);

        var sc = null;
        var pl = null;
        var err = null;
        if (K && mem.face === 'ok' && listOf(mem.summaries).length) {
            try {
                sc = K.scan(mem.summaries, {});
                pl = K.plan(mem.summaries, { allowUncoveredFloors: o.allowUncoveredFloors === true });
            } catch (ex) { err = 'kernel-threw:' + textOf(ex && ex.message); }
        } else if (K && mem.face === 'ok') {
            sc = { face: 'empty', why: 'no-summaries', groups: [], refused: [], stats: { total: 0, grouped: 0, groups: 0, dropCandidates: 0, savedChars: 0, scopeKnown: 0, scopeUnknown: 0 } };
            pl = { kind: K.KIND, face: 'empty', why: 'no-summaries', groups: [], blockers: [], receipt: null, refused: [] };
        }

        var group = groupSection(sc);
        var merge = mergeSection(pl);
        var refuse = refuseSection(sc);
        var receipt = receiptSection(e);
        var undo = undoSection(e);
        var report = reportSection({ status: status, group: group, merge: merge, refuse: refuse, receipt: receipt, undo: undo });

        var blockers = [];
        if (!K) blockers.push('kernel-absent');
        if (mem.face === 'absent') blockers.push('memory-' + textOf(mem.why));
        if (err) blockers.push('scan-threw');
        if (mem.face === 'empty' || (sc && sc.face === 'empty')) blockers.push('no-summaries');

        var face;
        if (!K) face = 'absent';
        else if (err) face = 'error';
        else if (mem.face === 'absent') face = 'absent';
        else if (mem.face === 'empty' || (sc && sc.face === 'empty')) face = 'empty';
        else face = 'ok';

        var summary = {
            summaries: mem.face === 'ok' ? listOrNull(listOf(mem.summaries).length) : null,
            folded: mem.face === 'ok' ? String(mem.folded) : '',
            groups: sc ? String(sc.stats.groups) : '',
            dropCandidates: sc ? String(sc.stats.dropCandidates) : '',
            savedChars: sc ? String(sc.stats.savedChars) : '',
            refused: sc ? String(listOf(sc.refused).length) : '',
            planFace: merge.face,
            missingFloors: pl && pl.receipt ? listOf(pl.receipt.missingFloors).join(',') : '',
            journal: undo.face === 'ok' ? 'yes' : 'no',
            source: textOf(mem.source)
        };
        var text = '长期记忆压实：日报 ' + (summary.summaries === null ? '未读到' : summary.summaries + ' 条')
            + '，重复 ' + (summary.groups === '' ? '未扫' : summary.groups + ' 组')
            + '，可并掉 ' + (summary.dropCandidates === '' ? '未扫' : summary.dropCandidates + ' 条')
            + '，方案 ' + (summary.planFace || '未定')
            + '，撤销账本 ' + summary.journal + '。'
            + (blockers.length ? '待办：' + blockers.join('、') + '。' : '六项齐备。');

        var view = {
            face: face, reason: blockers.length ? 'blocked' : 'ok',
            summary: summary,
            sections: { status: status, group: group, merge: merge, refuse: refuse, receipt: receipt, undo: undo, report: report },
            blockers: blockers, text: text, error: err
        };
        view.exportText_ = exportText(view);
        return view;
    }
    function listOrNull(n) { return n === null || n === undefined ? null : String(n); }

    /** 确定性导出：不含时间戳、不含盘上路径；同一读数两次导出逐字节相同。 */
    function exportText(view) {
        var v = objOf(view) || {};
        var s = objOf(v.sections) || {};
        var out = textOf(objOf(s.report) && s.report.text);
        if (LEAK.test(out)) return '（导出被拦下：文本里出现了盘上路径或对象串，宁可不出也不泄路径。）';
        return out;
    }

    /* ---------------- 写回（本页唯一会改玩家记忆的地方） ---------------- */
    /**
     * writeBack(env, items) -> {ok, target, before, after, reason}
     *   只写一处：engine.summary.summaries。注入式宿主则写回注入对象（判据据此断言真写回了）。
     *   不改别的字段（volumes/historical/lockedFacts 一概不动）。
     */
    function writeBack(env, items) {
        var e = objOf(env) || {};
        var inj = objOf(e.compaction);
        if (inj && Object.prototype.hasOwnProperty.call(inj, 'items') && Array.isArray(inj.items)) {
            var before = inj.items.length;
            inj.items = items;
            return { ok: true, target: 'env.compaction.items', before: before, after: items.length };
        }
        var p = objOf(e.plugin);
        var eng = p ? objOf(p.engine) : null;
        var ss = eng ? objOf(eng.summary) : null;
        if (!ss || !Array.isArray(ss.summaries)) return { ok: false, reason: 'memory-absent' };
        var n0 = ss.summaries.length;
        ss.summaries = items;
        return { ok: true, target: 'engine.summary.summaries', before: n0, after: items.length };
    }

    /** 落盘：回执永远尝试；账本可能超单页 8KB，超了就只落回执并**如实报**账本没落。 */
    function persistResult(plugin, receipt, journal) {
        var S = storeOf();
        if (!S) return Promise.resolve({ persisted: false, reason: 'store-absent' });
        if (!plugin || typeof plugin !== 'object') return Promise.resolve({ persisted: false, reason: 'plugin-absent' });
        var payload = { receipt: receipt };
        if (journal) payload.journal = journal;
        return Promise.resolve(S.write(plugin, PAGE_ID, payload)).then(function (w) {
            var ok = !!objOf(w) && objOf(w).ok === true;
            var persisted = ok && objOf(w).persisted === true;
            if (ok) return { ok: true, persisted: persisted, bytes: objOf(w).bytes, journalSaved: !!journal };
            var why = textOf(objOf(w) && w.reason) || 'write-failed';
            if (why !== 'too-big') return { ok: false, persisted: false, reason: why };
            /* 超上限：把账本摘掉只落回执，并明说账本没落 —— 这一句是本页「如实报」的关键。 */
            return Promise.resolve(S.write(plugin, PAGE_ID, { receipt: receipt, journalOverflow: { at: null, why: 'too-big', max: 8192 } })).then(function (w2) {
                return {
                    ok: !!objOf(w2) && objOf(w2).ok === true,
                    persisted: !!objOf(w2) && objOf(w2).persisted === true,
                    reason: 'journal-too-big',
                    journalSaved: false
                };
            });
        }, function (err) {
            return { ok: false, persisted: false, reason: 'persist-threw:' + textOf(err && err.message) };
        });
    }

    var PAGES = {
        Q50: {
            id: PAGE_ID,
            title: '长期记忆压实',
            plan: 'L30-FA2',
            engine: { global: 'LonShaMemoryCompaction', part: 'plan', file: 'memory-compaction.js' },
            read: function (env) {
                var kit = env.kit;
                var view = buildView(env);
                var s = view.sections;
                /* 内核不在装载面：这块能力真的没有（没有按钮能修复它）。 */
                if (!kernelOf()) {
                    return kit.blank('absent', this.title,
                        '压实要的内核不在装载面（memory-compaction.js）：归组、方案、撤销都算不出来（不是「没有重复」）。',
                        ['这一页只做逐字重复的合并；同义改写与相似度是另一件事，不在本页口径里。']);
                }
                if (view.face === 'absent') {
                    return kit.blank('absent', this.title, textOf(s.status.text),
                        ['Q49 召回评测台答「这版代码有没有退步」；本页答「这些日报能不能并」：两页读的不是同一份数据。']);
                }
                if (view.face === 'error') {
                    return kit.blank('error', this.title, textOf(view.error || view.text));
                }
                if (view.face === 'empty') {
                    return kit.blank('empty', this.title, textOf(s.status.text));
                }
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '日报', value: fmt(view.summary.summaries) },
                        { label: '重复组', value: view.summary.groups || '0' },
                        { label: '可并掉', value: view.summary.dropCandidates || '0' },
                        { label: '省字', value: view.summary.savedChars || '0' },
                        { label: '拒绝', value: view.summary.refused || '0' },
                        { label: '撤销账本', value: view.summary.journal === 'yes' ? '在' : '无' }
                    ],
                    sections: [
                        { kind: 'note', title: '当前状态', text: view.text },
                        { kind: 'note', title: '长期记忆的面', text: s.status.text },
                        { kind: 'table', title: '各层条数', columns: [{ key: 'key', label: '面' }, { key: 'value', label: '条数' }, { key: 'note', label: '说明' }], rows: s.status.rows, emptyText: '（这一面取不到）' },
                        { kind: 'note', title: '重复组', text: s.group.text },
                        { kind: 'table', title: '逐组读数', columns: [{ key: 'label', label: '正文（指纹前 40 字）' }, { key: 'members', label: '成员' }, { key: 'keep', label: '保留' }, { key: 'drop', label: '并掉' }, { key: 'saved', label: '省字' }], rows: s.group.rows, emptyText: '（没有逐字相同的组）' },
                        { kind: 'note', title: '合并预览', text: s.merge.text },
                        { kind: 'table', title: '合并方案', columns: [{ key: 'keep', label: '保留 id' }, { key: 'floor', label: '楼层' }, { key: 'drop', label: '并掉 id' }, { key: 'floors', label: '楼层并集' }, { key: 'absorbed', label: '并掉的楼层' }], rows: s.merge.rows, emptyText: '（没有可合并的组）' },
                        { kind: 'note', title: '拒绝名单', text: s.refuse.text },
                        { kind: 'table', title: '进不了组的条目（逐条具名）', columns: [{ key: 'at', label: '位置' }, { key: 'id', label: 'id' }, { key: 'floor', label: '楼层' }, { key: 'why', label: '理由' }, { key: 'text', label: '为什么' }], rows: s.refuse.rows, emptyText: '（每一条都参与了归组）' },
                        { kind: 'note', title: '回执', text: s.receipt.text },
                        { kind: 'note', title: '撤销', text: s.undo.text },
                        { kind: 'note', title: '报告', text: s.report.text }
                    ],
                    notes: [view.text].filter(function (x) { return !!x; }),
                    actions: [
                        { id: 'apply', act: 'apply', label: '按方案压实（会改记忆，留撤销账本）' },
                        { id: 'apply-force', act: 'apply-force', label: '压实并接受楼层空洞（引擎可能随后回填）' },
                        { id: 'undo', act: 'undo', label: '撤销上一次压实（逐字节还原）' },
                        { id: 'save-receipt', act: 'save-receipt', label: '把这份回执落盘' },
                        { id: 'scan', act: 'scan', label: '重新扫描（只读，不改记忆）' }
                    ]
                });
            },
            run: function (plugin, actId, value) {
                var o = objOf(value) || {};
                var env = { plugin: plugin, compaction: o.compaction };
                var K = kernelOf();

                if (actId === 'scan') {
                    var v0 = buildView(env);
                    return Promise.resolve({
                        ok: v0.face === 'ok', persisted: false, reason: 'scan-' + v0.face,
                        summaries: v0.summary.summaries, groups: v0.summary.groups,
                        dropCandidates: v0.summary.dropCandidates, refused: v0.summary.refused
                    });
                }
                if (!K) return Promise.resolve({ ok: false, persisted: false, reason: 'kernel-absent' });

                if (actId === 'undo') {
                    var mem = memoryOf(env);
                    if (mem.face !== 'ok') return Promise.resolve({ ok: false, persisted: false, reason: 'memory-' + mem.face });
                    var j = journalOf(env);
                    if (!j) return Promise.resolve({ ok: false, persisted: false, reason: 'journal-absent' });
                    var un = K.undo(mem.summaries, j);
                    if (!un.ok) return Promise.resolve({ ok: false, persisted: false, reason: un.reason, id: un.id || '' });
                    var wb = writeBack(env, un.items);
                    if (!wb.ok) return Promise.resolve({ ok: false, persisted: false, reason: wb.reason });
                    var rec2 = { kind: K.KIND, version: K.VERSION, groups: 0, dropped: -un.receipt.restored, savedChars: 0, missingFloors: [], undone: true };
                    return persistResult(plugin, rec2, null).then(function (w) {
                        return { ok: true, persisted: w.persisted, writeBack: wb, restored: un.receipt.restored, unmerged: un.receipt.unmerged, write: w };
                    });
                }

                if (actId === 'save-receipt') {
                    var v1 = buildView(env);
                    if (v1.face !== 'ok') return Promise.resolve({ ok: false, persisted: false, reason: 'view-' + v1.face });
                    var pl1 = K.plan(memoryOf(env).summaries, {});
                    var ex = exportText(v1);
                    if (LEAK.test(ex)) return Promise.resolve({ ok: false, persisted: false, reason: 'path-leak' });
                    var receipt = Object.assign({}, pl1.receipt, { text: ex, planFace: pl1.face });
                    return persistResult(plugin, receipt, journalOf(env)).then(function (w) {
                        return { ok: !!w.ok, persisted: !!w.persisted, reason: w.reason || 'saved', journalSaved: w.journalSaved === true, bytes: ex.length };
                    });
                }

                if (actId === 'apply' || actId === 'apply-force') {
                    var force = actId === 'apply-force';
                    var mem2 = memoryOf(env);
                    if (mem2.face !== 'ok') return Promise.resolve({ ok: false, persisted: false, reason: 'memory-' + mem2.face });
                    var opts = { allowUncoveredFloors: force };
                    var pl2 = K.plan(mem2.summaries, opts);
                    var res = K.apply(mem2.summaries, pl2, opts);
                    if (!res.ok) return Promise.resolve({ ok: false, persisted: false, reason: res.reason, floors: res.floors || [] });
                    var wb2 = writeBack(env, res.items);
                    if (!wb2.ok) return Promise.resolve({ ok: false, persisted: false, reason: wb2.reason });
                    var rec = Object.assign({}, res.receipt, { text: K.exportText(res.receipt, { groups: pl2.groups }) });
                    return persistResult(plugin, rec, res.journal).then(function (w2) {
                        return {
                            ok: true, persisted: w2.persisted,
                            reason: w2.reason || 'compacted',
                            groups: res.receipt.groups, dropped: res.receipt.dropped,
                            missingFloors: res.receipt.absorbedFloors,
                            writeBack: wb2,
                            journalSaved: w2.journalSaved === true,
                            write: w2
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
        memoryOf: memoryOf,
        statusSection: statusSection,
        groupSection: groupSection,
        mergeSection: mergeSection,
        refuseSection: refuseSection,
        receiptSection: receiptSection,
        undoSection: undoSection,
        reportSection: reportSection,
        buildView: buildView,
        exportText: exportText,
        writeBack: writeBack,
        REFUSE_TEXT: REFUSE_TEXT,
        PAGES: PAGES
    });
});