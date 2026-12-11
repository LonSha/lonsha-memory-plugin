/* ============================================================
 * memory-compaction.js - L30-FA2 长期记忆压实（内核，纯算法）
 *
 * 【治的欠债】长期记忆（engine.summary.summaries：逐楼日报 -> volumes 卷 -> historical 史记）
 *   一路只增不压，且仓里三处「会删数据」的机制都不是这件事：
 *     memory-gc.dedupeByText        只管向量库（vector.vectors），不看日报；
 *     memory-gc.capSummaries        只删**已折叠**的日报（按上限淘汰，不判重复）；
 *     hierarchical-compaction-ledger 是「摘要 -> 场景 -> 纪元」的文案折叠，不删任何原始条。
 *   于是真机上会出现同一段正文在两条日报里各写一遍（恢复备份、seed 前情承接、
 *   分支合并、归档位移都能造成），玩家既看不见、也无法处置。
 *   本模块答的只有一句：**哪几条日报是同一件事，并掉之后还能不能还原。**
 *
 * 【六件事对应的五个函数】
 *   scan   -> 归组（哪些是重复）+ 逐条拒绝命名（进不了组的为什么进不了）
 *   plan   -> 合并方案（留哪条、并掉哪条、并掉之后哪些楼层会空）+ 回执
 *   apply  -> 真正产出新数组 + 撤销账本（journal）；**不改传进来的容器与元素**
 *   undo   -> 按原始下标回插 + 还原被改写的保留条，逐字节还原到压实前
 *   exportText -> 确定性文本（无时间戳、无盘上路径），可两次导出逐字节对照
 *
 * 【三条纪律（与 memory-gc 同规，不是重新发明）】
 *   1 **零写**：一律返回新数组/新对象，不就地改 items、也不改成员对象。
 *      写回主权在调用方（宿主决定放回 engine.summary.summaries，页面决定是否真的按下去）。
 *   2 **不在内核里读时钟**：`Date.now()` 会让同一输入产生两种回执，判据无法复算。
 *      时间只出现在页面落盘那一层。
 *   3 **判不了要具名**：进不了组的条目必须逐条带 why 出现在 refused 里，
 *      绝不静默算成「不是重复」——那和「已经查过且不重复」是两件事。
 *
 * 【三处必须写明的判断（都是真机上会咬人的，不是风格问题）】
 *   (A) 跨楼层并组**默认拒绝**（reason `floors-would-be-uncovered`）。
 *       删掉楼层 30 的日报之后，引擎的空洞回填（memory-core 里 covered=summaries.map(floor)）
 *       会认为 30 没写过，于是**再生成一条**——压完立刻长回来，还是同一条重复。
 *       故默认拒绝并具名列出「会空的楼层」；调用方显式给 allowUncoveredFloors 才执行。
 *   (B) 已折叠进卷的日报（folded + volumeId）**拒绝压实**：卷摘要的溯源锚就是这条原始日报，
 *       把它并掉等于让「这句话从哪来」永久答不出。memory-gc.capSummaries 删它是因为
 *       上限压顶（容量问题）；本模块是去重（语义问题），两者的「可删」不是同一个判据。
 *   (C) 逐字相同的两句**不等于**重复记忆：范围（它的 scope）不同就是两个事件。
 *       故 scan 接受 scopeOf 注入（与 memory-gc.dedupeByText 的第四参同形）：
 *       未注入 = 纯文本键；undefined = 同一范围；字符串 = 进「文本+范围」键；
 *       null / 抛异常 = 不参与去重并计 scopeUnknown（判不了必须看得见）。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        var api = factory();
        root.LonShaMemoryCompaction = api;
    }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    /** 本面结构版本：journal 形状一变必须抬这个数，防「旧账本配新面」静默错还原。 */
    var VERSION = '1.0.0-l30fa2';
    /** 读数 kind（消费方可据此判「这是不是本面产出的账本」）。 */
    var KIND = 'memory_compaction';

    /**
     * 拒绝词表（**受控**）。写成对象常量而不是散落的字符串字面量：
     *   拒绝理由是要被玩家读的，散写就会漂成 'no-text' / 'notext' / '缺少文本' 三种。
     */
    var REFUSE = Object.freeze({
        notObject: 'not-an-object',
        noId: 'no-id',
        noText: 'no-text',
        tooShort: 'too-short',
        duplicateId: 'duplicate-id',
        folded: 'folded-into-volume',
        scopeUnknown: 'scope-unknown'
    });

    /** 短于这个长度的正文不参与去重：「好的」「收到」「……」逐字相同但不是同一段记忆。 */
    var MIN_CHARS = 6;

    /* ---------------- 小工具（不改入参） ---------------- */
    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v === null || v === undefined ? '' : String(v); }
    function numOrNull(v) {
        if (v === null || v === undefined || v === '') return null;
        var n = Number(v);
        return isFinite(n) ? n : null;
    }
    function floorOf(v) { return numOrNull(objOf(v) && objOf(v).floor); }

    /**
     * 指纹：把「看起来一样」收敛成「键一样」。
     *   口径三条，缺一条就会把同一段正文判成两条不同：
     *     1 剥零宽字符（\u200b-\u200d / \ufeff）—— 从聊天记录、导出文件、备份包里复制来的文本常带；
     *     2 所有空白（含换行、制表、全角空格）折成一个空格再 trim —— 摘要换行位置不该决定它是不是重复；
     *     3 转小写 —— 只有大小写差别的两句（Memory / memory）在本模块口径里算同一件事。
     *   **不做**去标点、不做同义改写、不做模糊匹配：那是另一件事（相似度），
     *   混进来就会让「重复了多少条」变成一个没人能复算的数。
     */
    function fingerprint(text) {
        var s = textOf(text);
        s = s.replace(/[\u200b-\u200d\ufeff]/g, '');
        s = s.replace(/\s+/g, ' ').trim();
        return s.toLowerCase();
    }

    /** 组的显示键：指纹前 40 字（空指纹不该出现，但真为空时给具名占位而不是空串）。 */
    function labelOf(fp) {
        var s = textOf(fp);
        if (!s) return '（空指纹）';
        return s.length > 40 ? (s.slice(0, 40) + '...') : s;
    }

    /**
     * 归组扫描。
     *   items: 长期记忆条目数组（真身是 engine.summary.summaries）
     *   opts:
     *     minChars  最短正文长度（默认 MIN_CHARS）
     *     scopeOf   范围注入（见文件头判断 C）；默认不注入 = 纯文本键
     *     maxRows   只保留前 N 组（默认不截断：截断会让「重复了多少条」变成谎话）
     * 返回 {face, groups, refused, stats}：
     *   face: absent（没给数组，不是「没有重复」）/ empty（给了但一条组都没成）/ ok
     *   stats: {total, grouped, groups, dropCandidates, savedChars, scopeKnown, scopeUnknown}
     */
    function scan(items, opts) {
        var o = objOf(opts) || {};
        if (!Array.isArray(items)) {
            return {
                face: 'absent', why: 'items-not-array', groups: [], refused: [],
                stats: { total: 0, grouped: 0, groups: 0, dropCandidates: 0, savedChars: 0, scopeKnown: 0, scopeUnknown: 0 }
            };
        }
        var minChars = Number.isFinite(o.minChars) && o.minChars > 0 ? Number(o.minChars) : MIN_CHARS;
        var sc = typeof o.scopeOf === 'function' ? o.scopeOf : null;

        var buckets = {};      // key -> [member]
        var order = [];        // key 首次出现的次序（组的输出顺序必须确定）
        var refused = [];
        var seenIds = {};
        var scopeKnown = 0;
        var scopeUnknown = 0;

        for (var i = 0; i < items.length; i++) {
            var it = items[i];
            var rec = objOf(it);
            if (!rec) {
                refused.push({ at: i, id: '', floor: null, why: REFUSE.notObject });
                continue;
            }
            var id = textOf(rec.id);
            var floor = floorOf(rec);
            if (!id) {
                refused.push({ at: i, id: '', floor: floor, why: REFUSE.noId });
                continue;
            }
            if (seenIds[id]) {
                refused.push({ at: i, id: id, floor: floor, why: REFUSE.duplicateId });
                continue;
            }
            seenIds[id] = true;

            var raw = textOf(rec.text);
            var fp = fingerprint(raw);
            if (!fp) {
                refused.push({ at: i, id: id, floor: floor, why: REFUSE.noText });
                continue;
            }
            if (fp.length < minChars) {
                refused.push({ at: i, id: id, floor: floor, why: REFUSE.tooShort });
                continue;
            }
            /* 判断 B：已折叠进卷的日报是卷摘要的溯源锚，压掉它就答不出「这句话从哪来」。 */
            if (rec.folded === true && textOf(rec.volumeId)) {
                refused.push({ at: i, id: id, floor: floor, why: REFUSE.folded });
                continue;
            }

            var key = fp;
            if (sc) {
                var scope;
                try { scope = sc(rec); } catch (e) { scope = null; }
                if (scope === undefined) {
                    key = fp;
                } else if (scope === null || scope === '') {
                    scopeUnknown += 1;
                    key = fp + '\u0000scope-unknown-' + scopeUnknown;
                    refused.push({ at: i, id: id, floor: floor, why: REFUSE.scopeUnknown });
                    continue;
                } else {
                    scopeKnown += 1;
                    key = fp + '\u0000' + textOf(scope);
                }
            }

            var member = {
                at: i, id: id, floor: floor,
                chars: fp.length,
                folded: rec.folded === true,
                locked: rec.locked === true || rec.pinned === true,
                key: key
            };
            if (!buckets[key]) { buckets[key] = []; order.push(key); }
            buckets[key].push(member);
        }

        var groups = [];
        var grouped = 0;
        var dropCandidates = 0;
        var savedChars = 0;
        for (var g = 0; g < order.length; g++) {
            var k = order[g];
            var members = buckets[k];
            if (members.length < 2) continue;
            var keep = keepOf(members);
            var dropIds = [];
            for (var m = 0; m < members.length; m++) {
                grouped += 1;
                if (members[m].id !== keep.id) {
                    dropIds.push(members[m].id);
                    dropCandidates += 1;
                    savedChars += members[m].chars;
                }
            }
            dropIds.sort();
            groups.push({
                key: k,
                label: labelOf(k.split('\u0000')[0]),
                members: members.slice(),
                keepId: keep.id,
                keepFloor: keep.floor,
                dropIds: dropIds,
                droppedChars: savedCharsOf(members, keep.id)
            });
        }
        function savedCharsOf(list, keepId) {
            var n = 0;
            for (var x = 0; x < list.length; x++) if (list[x].id !== keepId) n += list[x].chars;
            return n;
        }

        var face = groups.length ? 'ok' : 'empty';
        return {
            face: face,
            why: groups.length ? '' : 'no-duplicate-groups',
            groups: groups,
            refused: refused,
            stats: {
                total: items.length,
                grouped: grouped,
                groups: groups.length,
                dropCandidates: dropCandidates,
                savedChars: savedChars,
                scopeKnown: scopeKnown,
                scopeUnknown: scopeUnknown
            }
        };
    }

    /**
     * 保留规则（**单一、可复算**，顺序即优先级）：
     *   1 锁定的优先（locked/pinned：玩家钉住的那条不许被并掉）；
     *   2 正文更长者优先（信息多）；
     *   3 floor 更大者优先（更靠近现在）；
     *   4 id 字典序更大者优先（完全平手时的确定性兜底，避免「谁先谁赢」随装载顺序漂）。
     * 写成「排序后取第一」而不是四条 if：四条 if 少写一条也没有判据会红。
     */
    function keepOf(members) {
        var sorted = members.slice().sort(function (a, b) {
            if (a.locked !== b.locked) return a.locked ? -1 : 1;
            if (a.chars !== b.chars) return b.chars - a.chars;
            var af = a.floor === null ? -Infinity : a.floor;
            var bf = b.floor === null ? -Infinity : b.floor;
            if (af !== bf) return bf - af;
            return a.id < b.id ? 1 : (a.id > b.id ? -1 : 0);
        });
        return sorted[0];
    }

    /**
     * 合并方案 + 回执。
     *   回执（receipt）里**没有时间**：时间由落盘那一层加，内核只答「并了什么」。
     *   missingFloors：被并掉的楼层里，**并完之后整份记忆里再没有第二条日报**的那些楼 ——
     *     判断 A 的读数，正是它与空回填撞车的地方。
     */
    function plan(items, opts) {
        var o = objOf(opts) || {};
        var s = scan(items, o);
        var base = {
            kind: KIND, version: VERSION,
            face: s.face, why: s.why, groups: [], receipt: null, blockers: [], refused: s.refused
        };
        if (s.face === 'absent') return base;

        var list = items;
        var dropped = {};
        var mergeRows = [];
        for (var i = 0; i < s.groups.length; i++) {
            var grp = s.groups[i];
            var keepMember = null;
            for (var j = 0; j < grp.members.length; j++) if (grp.members[j].id === grp.keepId) keepMember = grp.members[j];
            if (!keepMember) continue;   // 不该发生；发生了也不合并（宁可少并，不可错并）
            var floors = [];
            for (var f = 0; f < grp.members.length; f++) {
                var fl = grp.members[f].floor;
                if (fl !== null && floors.indexOf(fl) < 0) floors.push(fl);
            }
            floors.sort(function (a, b) { return a - b; });
            var absorbed = floors.filter(function (x) { return x !== keepMember.floor; });
            for (var d = 0; d < grp.dropIds.length; d++) dropped[grp.dropIds[d]] = true;
            mergeRows.push({
                key: grp.key,
                label: grp.label,
                keepId: grp.keepId,
                keepFloor: keepMember.floor,
                dropIds: grp.dropIds,
                floors: floors,
                absorbedFloors: absorbed
            });
        }

        /* 判断 A 的读数：并完之后哪些楼层彻底没有日报了。 */
        var remaining= {};
        for (var k = 0; k < list.length; k++) {
            var r = objOf(list[k]);
            if (!r) continue;
            var rid = textOf(r.id);
            if (dropped[rid]) continue;
            var rf = floorOf(r);
            if (rf !== null) remaining[rf] = true;
        }
        var missingFloors = [];
        for (var mi = 0; mi < mergeRows.length; mi++) {
            var ab = mergeRows[mi].absorbedFloors;
            for (var ai = 0; ai < ab.length; ai++) {
                if (!remaining[ab[ai]] && missingFloors.indexOf(ab[ai]) < 0) missingFloors.push(ab[ai]);
            }
        }
        missingFloors.sort(function (a, b) { return a - b; });

        var receipt = {
            kind: KIND, version: VERSION,
            groups: mergeRows.length,
            dropped: s.stats.dropCandidates,
            savedChars: s.stats.savedChars,
            absorbedFloors: missingFloors.slice(),
            missingFloors: missingFloors.slice(),
            refused: s.refused.length,
            refusedWhy: countWhy(s.refused)
        };

        base.groups = mergeRows;
        base.receipt = receipt;
        if (s.face === 'empty') return base;   // 没有可并的组：face 仍是 empty，不是 ok
        if (missingFloors.length && o.allowUncoveredFloors !== true) {
            base.blockers.push({ reason: 'floors-would-be-uncovered', floors: missingFloors, text: '并掉这些楼层之后，日报面上它们不再有记录（引擎的空洞回填会认为没写过）：' + missingFloors.join('、') });
        }
        return base;
    }

    function countWhy(refused) {
        var out = {};
        var list = listOf(refused);
        for (var i = 0; i < list.length; i++) {
            var w = textOf(objOf(list[i]) && list[i].why) || 'unknown';
            out[w] = (out[w] || 0) + 1;
        }
        return out;
    }

    /**
     * 执行压实：返回**新数组** + 撤销账本。
     *   拒绝语（具名，页面直接展示，不翻译成「失败」）：
     *     plan-absent          没有方案
     *     nothing-to-compact   方案里没有可并的组（空 ≠ 成功）
     *     floors-would-be-uncovered 会留下无日报的楼层（判断 A），要显式 allowUncoveredFloors
     *     plan-stale           方案里的下标/ id 与当前数组对不上（拿旧方案压新数据 = 静默并错条）
     *   journal 形状：
     *     {kind, version, removed:[{at, record}], replaced:[{id, before}], absorbedFloors, receipt}
     *     record/before 都是**深拷贝**：撤销要还原的是当时那份内容，不是后来被改过的同一对象引用。
     */
    function apply(items, pl, opts) {
        var o = objOf(opts) || {};
        var p = objOf(pl);
        if (!Array.isArray(items)) return { ok: false, reason: 'items-not-array' };
        if (!p || p.kind !== KIND) return { ok: false, reason: 'plan-absent' };
        if (p.face !== 'ok' || !listOf(p.groups).length) return { ok: false, reason: 'nothing-to-compact' };
        if (listOf(p.blockers).length && o.allowUncoveredFloors !== true) {
            return { ok: false, reason: 'floors-would-be-uncovered', floors: listOf(p.blockers[0] && p.blockers[0].floors) };
        }

        /* 方案与现场必须对得上：按 id 定位，找不到就整单拒绝（半途并一半是静默错并）。 */
        var byId = {};
        for (var i = 0; i < items.length; i++) {
            var rec = objOf(items[i]);
            if (!rec) continue;
            var id = textOf(rec.id);
            if (id) byId[id] = { at: i, record: rec };
        }
        var groups = listOf(p.groups);
        for (var g = 0; g < groups.length; g++) {
            var grp = objOf(groups[g]);
            if (!grp || !byId[textOf(grp.keepId)]) return { ok: false, reason: 'plan-stale', missing: textOf(grp && grp.keepId) };
            var drops = listOf(grp.dropIds);
            for (var d = 0; d < drops.length; d++) {
                if (!byId[textOf(drops[d])]) return { ok: false, reason: 'plan-stale', missing: textOf(drops[d]) };
            }
        }

        var dropSet = {};
        var mergedById = {};
        for (var g2 = 0; g2 < groups.length; g2++) {
            var grp2 = objOf(groups[g2]);
            var keepId = textOf(grp2.keepId);
            var dropIds = listOf(grp2.dropIds).map(textOf);
            for (var d2 = 0; d2 < dropIds.length; d2++) dropSet[dropIds[d2]] = true;
            mergedById[keepId] = {
                compactedFrom: dropIds.slice().sort(),
                floors: listOf(grp2.floors).slice(),
                absorbedFloors: listOf(grp2.absorbedFloors).slice(),
                compactedAtVersion: VERSION
            };
        }

        var out = [];
        var removed = [];
        var replaced = [];
        for (var i2 = 0; i2 < items.length; i2++) {
            var cur = items[i2];
            var curObj = objOf(cur);
            var curId = curObj ? textOf(curObj.id) : '';
            if (curObj && dropSet[curId]) {
                removed.push({ at: i2, record: clone(curObj) });
                continue;                      // 被并掉的条不再进入新数组
            }
            if (curObj && mergedById[curId]) {
                var next = clone(curObj);
                next.compactedFrom = mergedById[curId].compactedFrom;
                next.floors = mergedById[curId].floors;
                next.absorbedFloors = mergedById[curId].absorbedFloors;
                next.compactedAtVersion = mergedById[curId].compactedAtVersion;
                replaced.push({ id: curId, before: clone(curObj) });
                out.push(next);
                continue;
            }
            out.push(cur);
        }

        removed.sort(function (a, b) { return a.at - b.at; });
        var journal = {
            kind: KIND, version: VERSION,
            removed: removed,
            replaced: replaced,
            absorbedFloors: listOf(p.receipt && p.receipt.missingFloors).slice(),
            receipt: {
                groups: groups.length,
                dropped: removed.length,
                savedChars: (p.receipt && p.receipt.savedChars) || 0,
                absorbedFloors: listOf(p.receipt && p.receipt.missingFloors).slice()
            }
        };
        return { ok: true, items: out, journal: journal, receipt: journal.receipt };
    }

    /**
     * 撤销：按**原始下标升序回插**，并把被改写的保留条换回 before。
     *   为什么要记原始下标而不是「append 到末尾」：日报是按 floor 排序的，
     *   追加到末尾会让 summaries 的顺序变掉，引擎按顺序取的读数（取最近 N 条）就会变 ——
     *   那样「撤销」只是把数据还回来了，行为没还回来。
     */
    function undo(items, journal) {
        var j = objOf(journal);
        if (!j || j.kind !== KIND) return { ok: false, reason: 'journal-absent' };
        if (j.version !== VERSION) return { ok: false, reason: 'journal-version', want: VERSION, got: textOf(j.version) };
        if (!Array.isArray(items)) return { ok: false, reason: 'items-not-array' };

        /* 二次撤销必须被拦住：journal 里的 removed 条目如果**已经在现场**，再回插一次就是把同一条复制两份。
         *   教训：原先这里判 j.undone 标志，可那标志从头到尾没有任何人置位（页面不写、内核不写），
         *   是一条「看起来在拦」的死判据——判据永远为 false 就等于没写。改为判现场状态，不依赖谁记得置位。 */
        var present = {};
        for (var pi = 0; pi < items.length; pi++) {
            var pr = objOf(items[pi]);
            if (pr) present[textOf(pr.id)] = true;
        }
        var rows0 = listOf(j.removed);
        for (var ri = 0; ri < rows0.length; ri++) {
            var rr = objOf(rows0[ri]);
            var rid = textOf(rr && objOf(rr.record) && rr.record.id);
            if (rid && present[rid]) return { ok: false, reason: 'already-restored', id: rid };
        }

        var out = items.slice();
        var replaced = listOf(j.replaced);
        for (var r = 0; r < replaced.length; r++) {
            var row = objOf(replaced[r]);
            if (!row) continue;
            var want = textOf(row.id);
            for (var i = 0; i < out.length; i++) {
                var cur = objOf(out[i]);
                if (cur && textOf(cur.id) === want) { out[i] = clone(row.before); break; }
            }
        }
        var removed = listOf(j.removed).slice().sort(function (a, b) { return a.at - b.at; });
        for (var k = 0; k < removed.length; k++) {
            var rec = objOf(removed[k]);
            if (!rec) continue;
            var at = Number(rec.at);
            if (!isFinite(at) || at < 0) at = out.length;
            if (at > out.length) at = out.length;
            out.splice(at, 0, clone(rec.record));
        }
        return {
            ok: true,
            items: out,
            receipt: { restored: removed.length, unmerged: replaced.length, absorbedFloors: listOf(j.absorbedFloors).slice() }
        };
    }

    /** 深拷贝（只认本面真会出现的形状：对象/数组/标量；函数与循环引用不在数据里）。 */
    function clone(v) {
        if (v === null || typeof v !== 'object') return v;
        if (Array.isArray(v)) return v.map(clone);
        var out = {};
        for (var k in v) if (Object.prototype.hasOwnProperty.call(v, k)) out[k] = clone(v[k]);
        return out;
    }

    /* 导出文本里出现这些就是泄路径或没序列化的对象：宁可不出也不泄。 */
    var LEAK = /(\/home\/|node_modules|\[object Object\])/;

    /**
     * 确定性导出：同一份回执两次导出逐字节相同（无时间戳、无盘上路径、键序固定）。
     *   组与拒绝名单一律排序后输出 —— 否则同一批数据换个装载顺序就出两份不同的报告。
     */
    function exportText(receipt, extra) {
        var r = objOf(receipt) || {};
        var e = objOf(extra) || {};
        var lines = [];
        lines.push('长期记忆压实回执（L30-FA2，内核 ' + VERSION + '）');
        lines.push('[组数] ' + textOf(r.groups) + ' 组，并掉 ' + textOf(r.dropped) + ' 条，省 ' + textOf(r.savedChars) + ' 字');
        lines.push('[并掉的楼层] ' + (listOf(r.missingFloors).length ? listOf(r.missingFloors).join('、') : '无（没有楼层因此变空）'));
        var byWhy = objOf(r.refusedWhy) || {};
        var keys = Object.keys(byWhy).sort();
        lines.push('[拒绝] ' + (keys.length ? keys.map(function (k) { return k + ' x' + byWhy[k]; }).join('；') : '无（每条都进了组）'));
        if (Object.prototype.hasOwnProperty.call(e, 'groups')) {
            var gs = listOf(e.groups).slice().sort(function (a, b) { return textOf(a && a.keepId) < textOf(b && b.keepId) ? -1 : 1; });
            for (var i = 0; i < gs.length; i++) {
                var g = objOf(gs[i]) || {};
                lines.push('  - 留 ' + textOf(g.keepId) + '（楼层 ' + textOf(g.keepFloor) + '），并 ' + listOf(g.dropIds).join(',') + '');
            }
        }
        lines.push('[口径] 只判逐字重复（剥零宽 + 折空白 + 转小写），不判同义改写、不判相似度：相似度是另一件事。');
        lines.push('[边界] 已折叠进卷的日报不压实（它是卷摘要的溯源锚）；跨楼层并组默认拒绝（会留下无日报的楼层）。');
        var out = lines.join('\n');
        if (LEAK.test(out)) return '（导出被拦下：文本里出现了盘上路径或对象串，宁可不出也不泄路径。）';
        return out;
    }

    return Object.freeze({
        VERSION: VERSION,
        KIND: KIND,
        REFUSE: REFUSE,
        MIN_CHARS: MIN_CHARS,
        fingerprint: fingerprint,
        scan: scan,
        keepOf: keepOf,
        plan: plan,
        apply: apply,
        undo: undo,
        clone: clone,
        exportText: exportText
    });
}));
