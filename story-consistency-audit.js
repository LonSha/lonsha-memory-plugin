/* ============================================================
 * story-consistency-audit.js — [L30-FA8] 剧情一致性审计（只指出矛盾，不自动修）
 * ------------------------------------------------------------
 * 【为什么要有这一面】
 *   本仓已有 memory-conflict-healing-arbitrator / conflict-adjudication-bench / conflict-mediation-page，
 *   它们做的是**裁决与修**：给两个说法打分、选一个、写回。
 *   但没有一件能在修之前回答：「这一条到底跟哪一条对不上，证据在哪」。
 *   实测缺口三条：
 *     ① 裁决器直接给结果，玩家看不到「另一侧的原话与楼层」；
 *     ② 「同一楼层写法不同」与「不同楼层的设定演进」被算成同一类，处置相反
 *        （前者是 bug，后者可能是剧情需要）；
 *     ③ 缺主语 / 缺谓词 / 缺值的事实被当成「没矛盾」—— 那是「判不了」，不是「一致」。
 *
 * 【口径（四条，一条也不省）】
 *   ① **只报不修**：本模块不返回任何写回值，每条结论都带 requiresUserChoice=true、applied=false；
 *      「我帮你改好了」不在这一面。
 *   ② **矛盾 = 同键不同值且同楼层（或两侧都没楼层）**；不同楼层不同值归「时间线变更」，
 *      另行列出，不当矛盾。
 *   ③ **证据两侧都要点名**：每条冲突带两边 id / 楼层 / 值，自证时会回头核对 id 是否真存在、
 *      值是否真对得上。
 *   ④ **判不了要单列**：缺主语/谓词/值的事实进 incomplete，文案与「一致」不同。
 *
 * 【确定性】不读系统时钟、不用随机数、不用正则；导出只写 id / 键 / 值 / 楼层，不抄正文。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaStoryConsistency = factory();
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    var VERSION = '1.0.0-l30fa8';
    var KIND = 'story_consistency';

    function textOf(v) { return v === null || v === undefined ? '' : String(v); }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
    function floorOf(v) {
        if (v === null || v === undefined || v === '') return null;
        var n = Number(v);
        return Number.isFinite(n) ? n : null;
    }
    function keyOf(c) {
        return textOf(c.subject) + '|' + textOf(c.predicate);
    }
    function valueOf(c) {
        return textOf(c.value).trim();
    }

    function judgeable(c) {
        return !!(textOf(c.subject) && textOf(c.predicate) && valueOf(c));
    }

    function auditOf(input) {
        var o = objOf(input) || {};
        var rows = listOf(o.claims);
        var base = {
            ok: true, kind: KIND, applied: false, autoFix: false,
            claims: [], conflicts: [], timeline: [], incomplete: [], duplicates: [],
            counts: { claims: 0, judged: 0, conflicts: 0, timeline: 0, incomplete: 0, duplicates: 0 },
            why: ''
        };
        if (!rows.length) {
            base.face = 'absent';
            base.why = 'claims-absent';
            return base;
        }
        var i = 0;
        var j = 0;
        var claims = [];
        var seenIds = [];
        for (i = 0; i < rows.length; i++) {
            var row = objOf(rows[i]) || {};
            var id = textOf(row.id) || ('claim-' + i);
            if (seenIds.indexOf(id) >= 0) base.duplicates.push({ id: id, why: 'dup-id' });
            seenIds.push(id);
            claims.push({
                id: id, subject: textOf(row.subject), predicate: textOf(row.predicate),
                value: valueOf(row), floor: floorOf(row.floor), source: textOf(row.source),
                key: keyOf(row), judged: judgeable(row)
            });
            if (!judgeable(row)) base.incomplete.push({
                id: id, key: keyOf(row), why: !textOf(row.subject) ? 'subject-missing' : (!textOf(row.predicate) ? 'predicate-missing' : 'value-missing')
            });
        }
        var judged = claims.filter(function (c) { return c.judged; });
        for (i = 0; i < judged.length; i++) {
            for (j = i + 1; j < judged.length; j++) {
                var a = judged[i];
                var b = judged[j];
                if (a.key !== b.key) continue;
                if (a.value === b.value) { base.duplicates.push({ id: b.id, why: 'same-value-as:' + a.id }); continue; }
                var sameFloor = (a.floor === b.floor);
                if (sameFloor) {
                    base.conflicts.push({
                        key: a.key, why: a.floor === null ? 'no-floor-on-either-side' : 'same-floor-different-value',
                        sides: [
                            { id: a.id, value: a.value, floor: a.floor },
                            { id: b.id, value: b.value, floor: b.floor }
                        ],
                        requiresUserChoice: true, applied: false
                    });
                } else {
                    base.timeline.push({
                        key: a.key, sides: [
                            { id: a.id, value: a.value, floor: a.floor },
                            { id: b.id, value: b.value, floor: b.floor }
                        ],
                        requiresUserChoice: true, applied: false
                    });
                }
            }
        }
        base.claims = claims;
        base.counts = {
            claims: claims.length, judged: judged.length, conflicts: base.conflicts.length,
            timeline: base.timeline.length, incomplete: base.incomplete.length, duplicates: base.duplicates.length
        };
        if (!judged.length) {
            base.face = 'unjudgeable';
            base.why = 'all-claims-incomplete';
            return base;
        }
        if (base.conflicts.length) {
            base.face = 'conflicts';
            base.why = 'same-floor-different-value';
            return base;
        }
        if (base.incomplete.length) {
            base.face = 'partial';
            base.why = 'some-claims-incomplete';
            return base;
        }
        base.face = 'consistent';
        base.why = base.timeline.length ? 'consistent-with-timeline-changes' : 'consistent';
        return base;
    }

    function verify(result, input) {
        var r = objOf(result) || {};
        var o = objOf(input) || {};
        var again = auditOf(o);
        var problems = [];
        var i = 0;
        var j = 0;
        if (r.applied === true) problems.push('claims-applied-by-auditor');
        if (r.autoFix === true) problems.push('auto-fix-declared');
        if (listOf(r.conflicts).length !== listOf(again.conflicts).length) problems.push('conflict-count-drift');
        if (listOf(r.timeline).length !== listOf(again.timeline).length) problems.push('timeline-count-drift');
        if (listOf(r.incomplete).length !== listOf(again.incomplete).length) problems.push('incomplete-count-drift');
        if (textOf(r.face) !== textOf(again.face)) problems.push('face-drift:' + textOf(r.face) + '!=' + textOf(again.face));
        var byId = {};
        var rows = listOf(o.claims);
        for (i = 0; i < rows.length; i++) {
            var row = objOf(rows[i]) || {};
            byId[textOf(row.id) || ('claim-' + i)] = row;
        }
        var groups = listOf(r.conflicts).concat(listOf(r.timeline));
        for (i = 0; i < groups.length; i++) {
            var g = objOf(groups[i]) || {};
            var sides = listOf(g.sides);
            if (sides.length !== 2) problems.push('evidence-side-count:' + textOf(g.key));
            if (g.requiresUserChoice !== true) problems.push('no-user-choice-flag:' + textOf(g.key));
            if (g.applied !== false) problems.push('applied-flag-wrong:' + textOf(g.key));
            for (j = 0; j < sides.length; j++) {
                var s = objOf(sides[j]) || {};
                var src = byId[textOf(s.id)];
                if (!src) { problems.push('evidence-id-missing:' + textOf(s.id)); continue; }
                if (valueOf(src) !== textOf(s.value)) problems.push('evidence-value-drift:' + textOf(s.id));
                if (floorOf(src.floor) !== s.floor) problems.push('evidence-floor-drift:' + textOf(s.id));
            }
            if (sides.length === 2 && textOf(sides[0].value) === textOf(sides[1].value)) problems.push('not-a-conflict:' + textOf(g.key));
        }
        return { ok: problems.length === 0, kind: KIND, problems: problems };
    }

    function stateLine(r) {
        var v = objOf(r) || {};
        var c = objOf(v.counts) || {};
        if (v.face === 'absent') return '一条说法都没有可审（不是「剧情一致」）';
        if (v.face === 'unjudgeable') return textOf(c.claims) + ' 条说法全部判不了（缺主语 / 谓词 / 值）—— 不是一致';
        if (v.face === 'conflicts') return textOf(c.conflicts) + ' 处矛盾（同键不同值且同层），另有时间线变更 ' + textOf(c.timeline) + ' 处；本页只指出，不改写';
        if (v.face === 'partial') return '可判的 ' + textOf(c.judged) + ' 条没有矛盾，但 ' + textOf(c.incomplete) + ' 条判不了（不能算一致）';
        return textOf(c.judged) + ' 条可判说法没有矛盾' + (c.timeline ? ('；另有 ' + textOf(c.timeline) + ' 处跨层变更（时间线）') : '');
    }

    function exportText(r) {
        var v = objOf(r) || {};
        var c = objOf(v.counts) || {};
        var out = [];
        out.push('face=' + textOf(v.face) + ' why=' + (textOf(v.why) || '-'));
        out.push('claims=' + textOf(c.claims) + ' judged=' + textOf(c.judged) + ' conflicts=' + textOf(c.conflicts) + ' timeline=' + textOf(c.timeline) + ' incomplete=' + textOf(c.incomplete));
        var i = 0;
        for (i = 0; i < listOf(v.conflicts).length; i++) {
            var g = v.conflicts[i];
            out.push('conflict ' + textOf(g.key) + ' | ' + listOf(g.sides).map(function (s) { return textOf(s.id) + '=' + textOf(s.value) + '@' + textOf(s.floor); }).join(' vs '));
        }
        for (i = 0; i < listOf(v.timeline).length; i++) {
            var t = v.timeline[i];
            out.push('timeline ' + textOf(t.key) + ' | ' + listOf(t.sides).map(function (s) { return textOf(s.id) + '=' + textOf(s.value) + '@' + textOf(s.floor); }).join(' -> '));
        }
        for (i = 0; i < listOf(v.incomplete).length; i++) {
            out.push('incomplete ' + textOf(v.incomplete[i].id) + ' | ' + textOf(v.incomplete[i].why));
        }
        return out.join(String.fromCharCode(10));
    }

    return {
        VERSION: VERSION, KIND: KIND,
        audit: auditOf, verify: verify, stateLine: stateLine, exportText: exportText
    };
}));
