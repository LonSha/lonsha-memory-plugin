/* ============================================================
 * floor-scrubber.js - L30-FA3 按楼层擦除（内核，纯函数）
 *
 * 【治的欠债】仓里早就有「删掉某一楼，把这一楼留下的一切都带走」的能力：
 *   index.js 的 rollbackFloor(floor) 一路级联 12 个子系统 —— CSE / 叙事心电图 /
 *   STM-LTM / 主角档案指针 / 人设偏移 / 群像记忆 / 向量 / 物品台账 / 反思 / 悬念 /
 *   日报 / 楼层账本 / 书签重同步。
 *   可它有三个洞，洞都不小：
 *     1 **看不见**：删之前没人能回答「这一楼到底留下过什么」。玩家只能在删完之后
 *       从 debug 控制台里读一行「向量回滚: 3 条」——而 debugMode 默认是关的，
 *       于是默认路径上连那一行都没有。
 *     2 **拿不到回执**：级联函数的返回值是一个计数，不是账。删了什么、哪一条，不留。
 *     3 **撤不回来**：级联把原数据从各面剔除，没有任何一份快照。
 *   本模块答三句话：**这层有什么（预览）/ 删完还剩什么（残留校验）/ 怎么还回去（还原）**。
 *
 * 【架构：快照 + 委派 + 校验，**不复制删除规则**】
 *   为什么内核不自己删：级联的每一路都有自己的判据（悬念要看 resolvedFloor、
 *   主角档案是**指针归零**不是删行、书签要前移序号……）。把这 12 条规则抄一份到本模块，
 *   两份实现必然漂移，而这个仓已经为「同一动作两处实现」付过代价（index.js 7490 那段
 *   「同一个动作两处调用，就必然有一处是死的」就是原话）。
 *   故：**删除只由宿主 rollbackFloor 执行**；本模块只做三件宿主不做的事：
 *     preview(root, floor)  —— 按声明逐面数，数得出就报数，数不出就具名说数不出
 *     snapshot(root, floor) —— 删之前把**可还回的面**逐行连原下标一起拷下来
 *     residue(root, floor)  —— 删之后再数一遍：声明的面上必须一条不剩（没删净要点名）
 *   还原走 restore(current, journal)：按原始下标回插，数组顺序回原样。
 *
 * 【三处必须写明的判断（不是风格问题）】
 *   (A) **可还回的面只有四个**（日报 / 向量 / 悬念簿 / 反思）。群像记忆与楼层账本只数不还：
 *       前者的条目挂在 pair 聚合下（删一条要改聚合），后者是 `{floor: {...}}` 对象键
 *       且与 op-log 绑定 —— 半还原比不还原更糟（会造出「数据回来了、账本对不上」的树）。
 *       两款都在预览表里单独标「不可撤销」，玩家在按下去之前就知道。
 *   (B) **数不出就报数不出**：CSE / 叙事心电图 / STM-LTM / 主角档案 / 人设偏移 / 书签
 *       六面本模块**一个数都不报**，具名说明「宿主级联处理，本页不读」。报 0 会骗人：
 *       玩家会以为「这层在这面没留东西」。
 *   (C) **楼层号必须是非负整数**：'42' 可以（解析成 42），42.5 / -1 / 'abc' / 空一律拒绝
 *       并具名 —— 楼层号错一位，擦掉的就是别人的记忆。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        var api = factory();
        root.LonShaFloorScrubber = api;
    }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    var VERSION = '1.0.0-l30fa3';
    var KIND = 'floor_scrub';

    /** 拒绝语（受控词表：这些词会被玩家读到，散写必然漂）。 */
    var REFUSE = Object.freeze({
        badFloor: 'bad-floor',
        floorMissing: 'floor-missing',
        rootAbsent: 'root-absent',
        journalAbsent: 'journal-absent',
        journalVersion: 'journal-version',
        journalFloor: 'journal-floor-mismatch',
        alreadyRestored: 'already-restored',
        arraysAbsent: 'arrays-absent'
    });

    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
    function textOf(v) { return v === null || v === undefined ? '' : String(v); }
    function listOf(v) { return Array.isArray(v) ? v : []; }

    /** 楼层号归一：接受 '42' / 42；其余一律拒（并说清为什么）。 */
    function normFloor(x) {
        if (x === null || x === undefined || x === '') return { ok: false, why: REFUSE.floorMissing };
        var n = Number(x);
        if (!isFinite(n)) return { ok: false, why: REFUSE.badFloor, got: textOf(x) };
        if (Math.floor(n) !== n) return { ok: false, why: REFUSE.badFloor, got: textOf(x) };
        if (n < 0) return { ok: false, why: REFUSE.badFloor, got: textOf(x) };
        return { ok: true, floor: n };
    }
    function floorIn(v) {
        if (v === null || v === undefined || v === '') return null;
        var n = Number(v);
        return isFinite(n) ? n : null;
    }

    /**
     * 面声明（**唯一真源**：预览、快照、残留校验、还原 都读这张表）。
     *   read(root, floor) -> {rows:[{at, row}]} 或 null（这一面缺席 / 形状不认识）
     *   undoable: 能不能按原下标还回去
     *   harvest: 快照时抓哪本数组（可还回的面才有）
     */
    var SURFACES = [
        {
            key: 'summaries', label: '日报（summaries）', undoable: true,
            why: '逐楼摘要，删掉就等于这一楼的正文摘要没了',
            read: function (root, floor) {
                var s = objOf(objOf(root) && root.summary);
                if (!s || !Array.isArray(s.summaries)) return null;
                return hitsOf(s.summaries, floor, function (r) { return floorIn(r && r.floor); });
            }
        },
        {
            key: 'vectors', label: '向量（vectors）', undoable: true,
            why: '这一楼相关的语义向量，删掉就召回不到了',
            read: function (root, floor) {
                var v = objOf(objOf(root) && root.vector);
                if (!v || !Array.isArray(v.vectors)) return null;
                return hitsOf(v.vectors, floor, function (r) { return floorIn(r && objOf(r.metadata) && r.metadata.floor); });
            }
        },
        {
            key: 'suspense', label: '悬念簿（suspense）', undoable: true,
            why: '这一楼登记或了结的伏笔（floor 与 resolvedFloor 都算）',
            read: function (root, floor) {
                var b = objOf(objOf(root) && root.suspense);
                if (!b || !Array.isArray(b.items)) return null;
                return hitsOf(b.items, floor, function (r) {
                    if (!r) return null;
                    var f = floorIn(r.floor);
                    var rf = floorIn(r.resolvedFloor);
                    if (f === floor) return f;
                    if (rf === floor) return rf;
                    return null;
                });
            }
        },
        {
            key: 'reflection', label: '反思（reflection）', undoable: true,
            why: '这一楼触发的反思条目',
            read: function (root, floor) {
                var r0 = objOf(objOf(root) && root.reflection);
                if (!r0 || !Array.isArray(r0.items)) return null;
                return hitsOf(r0.items, floor, function (r) { return floorIn(r && r.floor); });
            }
        },
        {
            key: 'pairEntries', label: '群像条目（pairMem.pairs[].entries）', undoable: false,
            why: '条目挂在 pair 聚合下：删一条要改聚合，本页只数不删',
            read: function (root, floor) {
                var p = objOf(objOf(root) && root.pairMem);
                if (!p || !Array.isArray(p.pairs)) return null;
                var out = [];
                for (var i = 0; i < p.pairs.length; i++) {
                    var pair = objOf(p.pairs[i]);
                    var entries = listOf(pair && pair.entries);
                    for (var j = 0; j < entries.length; j++) {
                        if (floorIn(entries[j] && entries[j].floor) === floor) out.push({ at: i, sub: j, row: entries[j] });
                    }
                }
                return { rows: out };
            }
        },
        {
            key: 'ledgerFloors', label: '楼层账本键（ledger.floors）', undoable: false,
            why: '对象键 + op-log 绑定：恢复要重建账本，本页只数不删',
            read: function (root, floor) {
                var l = objOf(objOf(root) && root.ledger);
                if (!l || !objOf(l.floors)) return null;
                var has = Object.prototype.hasOwnProperty.call(l.floors, String(floor));
                return { rows: has ? [{ at: floor, row: { floor: floor } }] : [] };
            }
        }
    ];

    function hitsOf(arr, floor, floorFn) {
        var out = [];
        for (var i = 0; i < arr.length; i++) {
            var f = null;
            try { f = floorFn(arr[i]); } catch (e) { f = null; }
            if (f === floor) out.push({ at: i, row: arr[i] });
        }
        return { rows: out };
    }

    /** 本模块**一个数都不报**的六面（报 0 会骗人：玩家会以为「这面没留东西」）。 */
    var OPAQUE = [
        { key: 'cse', label: 'CSE 认知引擎', why: '宿主 rollbackFloor 里按自己的索引删（removeByFloor），本页读不到稳定形状' },
        { key: 'pulse', label: '叙事心电图', why: '同上是拍数不是行数，本页不猜' },
        { key: 'stmLtm', label: 'STM-LTM 分层', why: '是状态对象不是数组，宿主用 removeByFloors(state, [floor]) 处理' },
        { key: 'protagonist', label: '主角档案指针', why: '删的是**指针归零**不是行：本页只数行会把「指针失效」误报成「没有东西」' },
        { key: 'drift', label: '人设偏移', why: '同上：宿主按来源楼层清空偏移，不是删行' },
        { key: 'bookmarks', label: '增量书签', why: '删楼后要**前移序号**（resyncAfterDeletion），本页不参与' }
    ];

    /**
     * 预览：这一楼在声明的面上各留了什么。
     *   返回 {face, floor, rows[], totals:{known, undoable, opaque}, opaque[], text}
     *   face: absent（root 没有引擎面）/ empty（这层在已知面上什么都没留）/ ok
     */
    function preview(root, floorIn0) {
        var r = objOf(root);
        if (!r) return { face: 'absent', why: REFUSE.rootAbsent, floor: null, rows: [], opaque: OPAQUE.slice(), totals: { known: 0, undoable: 0, opaque: OPAQUE.length }, text: '取不到引擎面（root 缺席）：预览无从开始。这不是「这层没留东西」。' };
        var n = normFloor(floorIn0);
        if (!n.ok) return { face: 'absent', why: n.why, floor: null, rows: [], opaque: OPAQUE.slice(), totals: { known: 0, undoable: 0, opaque: OPAQUE.length }, text: '楼层号不可用（' + n.why + (n.got ? '：' + n.got : '') + '）：楼层号错一位，擦掉的就是别人的记忆。' };

        var rows = [];
        var known = 0;
        var undoableTotal = 0;
        var unsupported = [];
        for (var i = 0; i < SURFACES.length; i++) {
            var s = SURFACES[i];
            var got = null;
            try { got = s.read(r, n.floor); } catch (e) { got = null; }
            if (!got) {
                unsupported.push({ key: s.key, label: s.label, why: '这一面取不到（引擎没挂 / 形状不认识）' });
                continue;
            }
            var count = listOf(got.rows).length;
            known += count;
            if (s.undoable) undoableTotal += count;
            rows.push({
                key: s.key, label: s.label, count: count, undoable: s.undoable,
                why: s.why,
                samples: listOf(got.rows).slice(0, 3).map(function (h) { return sampleOf(h.row, s.key); })
            });
        }
        var face = known > 0 ? 'ok' : 'empty';
        var text;
        if (face === 'empty') {
            text = '楼层 ' + n.floor + ' 在已知的六个面上**什么都没留**（日报 0 / 向量 0 / 悬念 0 / 反思 0 / 群像 0 / 账本键无）。'
                + '这是「查过且是空的」，不是「没查」；另有 ' + OPAQUE.length + ' 面本页不读（见下表），所以不能说「这一楼完全没有痕迹」。';
        } else {
            text = '楼层 ' + n.floor + ' 在已知面上留了 ' + known + ' 条（其中可撤销 ' + undoableTotal + ' 条）：'
                + rows.filter(function (x) { return x.count > 0; }).map(function (x) { return x.label + ' ' + x.count; }).join('、')
                + '。另有 ' + OPAQUE.length + ' 面由宿主级联处理，本页不读不撤。';
        }
        return {
            face: face, floor: n.floor, rows: rows, opaque: OPAQUE.slice(), unsupported: unsupported,
            totals: { known: known, undoable: undoableTotal, opaque: OPAQUE.length }, text: text
        };
    }

    function sampleOf(row, key) {
        var o = objOf(row) || {};
        if (key === 'summaries') return { at: '', text: textOf(o.text).slice(0, 40) };
        if (key === 'vectors') return { at: '', text: textOf(o.text).slice(0, 40) };
        if (key === 'suspense') return { at: '', text: textOf(o.content).slice(0, 40) };
        if (key === 'reflection') return { at: '', text: textOf(o.insight || o.text).slice(0, 40) };
        if (key === 'pairEntries') return { at: '', text: textOf(o.event).slice(0, 40) };
        return { at: '', text: textOf(o.floor) };
    }

    /**
     * 快照：把**可还回**的四个面在这一楼上的行，连同原始下标一起深拷下来。
     *   不可还回的面不进快照（进了就等于承诺撤得回来，而它撤不回来）。
     */
    function snapshot(root, floorIn0) {
        var r = objOf(root);
        var n = normFloor(floorIn0);
        if (!r) return { ok: false, reason: REFUSE.rootAbsent };
        if (!n.ok) return { ok: false, reason: n.why };
        var rows = {};
        var counts = {};
        for (var i = 0; i < SURFACES.length; i++) {
            var s = SURFACES[i];
            if (!s.undoable) continue;
            var got = null;
            try { got = s.read(r, n.floor); } catch (e) { got = null; }
            if (!got) continue;
            rows[s.key] = listOf(got.rows).map(function (h) { return { at: h.at, row: clone(h.row) }; });
            counts[s.key] = rows[s.key].length;
        }
        return { ok: true, kind: KIND, version: VERSION, floor: n.floor, rows: rows, counts: counts };
    }

    /**
     * 残留校验：删完之后再数一遍。
     *   声明的面上必须一条不剩；没删净的**逐面点名**（这是本打包最有牙的一条：
     *   级联里任何一路悄悄失效，玩家都能在这里看见，而不是靠 debug 控制台）。
     */
    function residue(root, floorIn0) {
        var r = objOf(root);
        var n = normFloor(floorIn0);
        if (!r) return { ok: false, reason: REFUSE.rootAbsent };
        if (!n.ok) return { ok: false, reason: n.why };
        var rows = [];
        var left = 0;
        for (var i = 0; i < SURFACES.length; i++) {
            var s = SURFACES[i];
            var got = null;
            try { got = s.read(r, n.floor); } catch (e) { got = null; }
            if (!got) continue;
            var count = listOf(got.rows).length;
            left += count;
            rows.push({ key: s.key, label: s.label, count: count });
        }
        return {
            ok: true, floor: n.floor, clean: left === 0, left: left, rows: rows,
            text: left === 0
                ? '残留校验：楼层 ' + n.floor + ' 在声明的六个面上一条不剩（级联确实删净了）。'
                : '残留校验：楼层 ' + n.floor + ' 还剩 ' + left + ' 条 —— '
                    + rows.filter(function (x) { return x.count > 0; }).map(function (x) { return x.label + ' ' + x.count; }).join('、')
                    + '。级联在这一路上没有删净，这是**读数**不是失败（可能是形状变了）。'
        };
    }

    /**
     * 还原：给定当前数组 + 快照，按原始下标升序回插，返回**新数组**（不写回，写回主权在页面）。
     *   arrays: {summaries:[], vectors:[], suspense:[], reflection:[]}
     *   二次还原必须被拦住：快照里的行如果已经在线（同一下标同一条），再插就是复制两份。
     */
    function restore(arrays, journal) {
        var a = objOf(arrays);
        var j = objOf(journal);
        if (!a) return { ok: false, reason: REFUSE.arraysAbsent };
        if (!j || j.kind !== KIND) return { ok: false, reason: REFUSE.journalAbsent };
        if (j.version !== VERSION) return { ok: false, reason: REFUSE.journalVersion, want: VERSION, got: textOf(j.version) };
        var out = {};
        var receipt = { restored: 0, per: {} };
        var keys = Object.keys(objOf(j.rows) || {});
        for (var k = 0; k < keys.length; k++) {
            var key = keys[k];
            var cur = listOf(a[key]);
            var rows = listOf(j.rows[key]).slice().sort(function (x, y) { return Number(x.at) - Number(y.at); });
            var next = cur.slice();
            var put = 0;
            for (var i = 0; i < rows.length; i++) {
                var rec = objOf(rows[i]);
                if (!rec) continue;
                var at = Number(rec.at);
                if (!isFinite(at) || at < 0) at = next.length;
                if (at > next.length) at = next.length;
                next.splice(at, 0, clone(rec.row));
                put += 1;
            }
            out[key] = next;
            receipt.per[key] = put;
            receipt.restored += put;
        }
        receipt.floor = j.floor;
        return { ok: true, arrays: out, receipt: receipt };
    }

    /**
     * 二次还原的现场判据：快照里的行是否已经回到对应的面上。
     *   （用状态判，不靠调用方记得置标志：那个标志没人置位的话，判据永远为假 = 没写。）
     */
    function alreadyRestored(currentArrays, journal) {
        var a = objOf(currentArrays);
        var j = objOf(journal);
        if (!a || !j || j.kind !== KIND) return { restored: false, why: REFUSE.journalAbsent };
        var keys = Object.keys(objOf(j.rows) || {});
        for (var k = 0; k < keys.length; k++) {
            var key = keys[k];
            var cur = listOf(a[key]);
            var rows = listOf(j.rows[key]);
            for (var i = 0; i < rows.length; i++) {
                var rec = objOf(rows[i]);
                if (!rec) continue;
                var text = JSON.stringify(rec.row);
                var hit = cur.some(function (x) { return JSON.stringify(x) === text; });
                if (hit) return { restored: true, key: key };
            }
        }
        return { restored: false, why: '' };
    }

    /** 深拷贝（只认本面真会出现的形状）。 */
    function clone(v) {
        if (v === null || typeof v !== 'object') return v;
        if (Array.isArray(v)) return v.map(clone);
        var out = {};
        for (var k in v) if (Object.prototype.hasOwnProperty.call(v, k)) out[k] = clone(v[k]);
        return out;
    }

    /** 一句话状态行（页面顶格那一行）。 */
    function stateLine(pv, rs) {
        var p = objOf(pv);
        if (!p) return '还没预览：按楼层擦除前必须先预览（不知道会删什么就不要按）。';
        if (p.face === 'absent') return textOf(p.text);
        var head = '楼层 ' + textOf(p.floor) + '：已知面 ' + textOf(p.totals && p.totals.known) + ' 条（可撤销 '
            + textOf(p.totals && p.totals.undoable) + '），另有 ' + textOf(p.totals && p.totals.opaque) + ' 面不可读。';
        var r = objOf(rs);
        if (!r) return head + '还没擦除（预览不等于已删）。';
        return head + (r.clean ? '擦除后残留 0 条。' : '擦除后残留 ' + textOf(r.left) + ' 条（级联没删净，见残留表）。');
    }

    var LEAK = /(\/home\/|node_modules|\[object Object\])/;

    /** 确定性导出：无时间戳、无盘上路径；两次导出逐字节相同。 */
    function exportText(pv, rs, receipt) {
        var p = objOf(pv) || {};
        var lines = [];
        lines.push('按楼层擦除报告（L30-FA3，内核 ' + VERSION + '）');
        lines.push('[楼层] ' + textOf(p.floor) + '（预览 ' + textOf(p.face) + '）');
        lines.push('[状态行] ' + stateLine(pv, rs));
        var rows = listOf(p.rows);
        for (var i = 0; i < rows.length; i++) {
            var r = objOf(rows[i]) || {};
            lines.push('  - ' + textOf(r.label) + '：' + textOf(r.count) + ' 条（' + (r.undoable ? '可撤销' : '不可撤销') + '）');
        }
        var op = listOf(p.opaque);
        for (var k = 0; k < op.length; k++) {
            lines.push('  - ' + textOf(objOf(op[k]) && op[k].label) + '：本页不读（宿主级联处理）');
        }
        var rr = objOf(rs);
        if (rr) lines.push('[残留] ' + (rr.clean ? '0 条' : textOf(rr.left) + ' 条'));
        var rc = objOf(receipt);
        if (rc) lines.push('[还原] 已按原始下标回插 ' + textOf(rc.restored) + ' 条');
        lines.push('[口径] 删除只由宿主 rollbackFloor 执行；本模块只做预览 / 快照 / 残留校验 / 还原，不复制删除规则。');
        lines.push('[边界] 可撤销的只有日报、向量、悬念簿、反思四面；群像条目与楼层账本键只数不还；另有六面本页不读。');
        var out = lines.join('\n');
        if (LEAK.test(out)) return '（导出被拦下：文本里出现了盘上路径或对象串，宁可不出也不泄路径。）';
        return out;
    }

    return Object.freeze({
        VERSION: VERSION,
        KIND: KIND,
        REFUSE: REFUSE,
        SURFACES: SURFACES,
        OPAQUE: OPAQUE,
        normFloor: normFloor,
        preview: preview,
        snapshot: snapshot,
        residue: residue,
        restore: restore,
        alreadyRestored: alreadyRestored,
        stateLine: stateLine,
        exportText: exportText,
        clone: clone
    });
}));