/* ============================================================
 * persona-knowledge-ledger.js — [L30-FA7] 谁知道什么（人物-事实台账）
 * ------------------------------------------------------------
 * 【为什么要有这一面】
 *   本仓有 knowledge-network / knowledge-trace / knowledge-relay-chain，它们讲的是**知识在系统里怎么流**；
 *   relation-temperature-page 讲的是**两个人之间冷不冷**。没有一件能回答：「这条事实，谁听说过、谁还不知道」。
 *   实测缺口三条：
 *     ① 玩家问「她怎么好像不知道这件事」时，面板拿不出「谁知道」的台账，只能凭剧情猜；
 *     ② 「这条谁都不知道」与「这条大家都不记得」同形 —— 前者是漏注入，后者是设定里就没有，处置相反；
 *     ③ 缺口（某人不知道某条）与孤证（一条谁都不知道）混在一起数，读的人无法判断该补注入还是该改设定。
 *
 * 【口径（四条）】
 *   ① **事实按 id 唯一**：同 id 出现两次就是台账坏了（dup-fact-id），不做「后写覆盖」的静默处理；
 *   ② **声称知道的人必须在人物表里**：不在表里的记 unknown-knower 并点名，不替他建档；
 *   ③ **缺口与孤证分列**：缺口 = 有人知道但有人不知道（补注入/补场景）；
 *      孤证 = 一条谁都不知道（设定漏了或注入漏了，两句不同的处置）；
 *   ④ **自证**：verify 重算矩阵、缺口与计数，对不上就点名；导出只写 id / 人数 / 姓名，不抄正文。
 *
 * 【明确不做】不改谁记得、不写记忆、不评价剧情；只把「谁知道什么」摊开。
 * 【确定性】不读系统时钟、不用随机数、不用正则。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaPersonaKnowledge = factory();
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    var VERSION = '1.0.0-l30fa7';
    var KIND = 'persona_knowledge';
    var PREVIEW_MAX = 40;

    function textOf(v) { return v === null || v === undefined ? '' : String(v); }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
    function previewOf(v) {
        var s = textOf(v);
        return s.length <= PREVIEW_MAX ? s : s.slice(0, PREVIEW_MAX);
    }
    function uniq(list) {
        var out = [];
        var i = 0;
        for (i = 0; i < listOf(list).length; i++) {
            var t = textOf(list[i]);
            if (!t) continue;
            if (out.indexOf(t) >= 0) continue;
            out.push(t);
        }
        return out;
    }

    /* ---------------- 人物表 ---------------- */
    function personasOf(facts, declared) {
        var out = uniq(declared);
        var i = 0;
        var j = 0;
        var rows = listOf(facts);
        for (i = 0; i < rows.length; i++) {
            var row = objOf(rows[i]) || {};
            var kb = listOf(row.knownBy);
            for (j = 0; j < kb.length; j++) {
                var p = textOf(kb[j]);
                if (p && out.indexOf(p) < 0) out.push(p);
            }
        }
        out.sort();
        return out;
    }

    /* ---------------- 矩阵 ---------------- */
    function auditOf(input) {
        var o = objOf(input) || {};
        var rows = listOf(o.facts);
        var declared = listOf(o.personas);
        var personas = personasOf(rows, declared);
        var base = {
            ok: true, kind: KIND, facts: [], personas: personas,
            gaps: [], orphans: [], unknownKnowers: [], dupIds: [],
            counts: { facts: 0, personas: personas.length, gaps: 0, orphans: 0, unknown: 0 },
            why: ''
        };
        if (!rows.length) {
            base.face = 'absent';
            base.why = 'facts-absent';
            return base;
        }
        var seen = [];
        var i = 0;
        var j = 0;
        var facts = [];
        for (i = 0; i < rows.length; i++) {
            var row = objOf(rows[i]) || {};
            var id = textOf(row.id) || ('fact-' + i);
            if (seen.indexOf(id) >= 0) { base.dupIds.push(id); continue; }
            seen.push(id);
            var knownBy = uniq(row.knownBy);
            var missing = [];
            for (j = 0; j < personas.length; j++) {
                if (knownBy.indexOf(personas[j]) < 0) missing.push(personas[j]);
            }
            var unknown = [];
            for (j = 0; j < knownBy.length; j++) {
                if (personas.indexOf(knownBy[j]) < 0) unknown.push(knownBy[j]);
            }
            facts.push({ id: id, preview: previewOf(row.text), knowers: knownBy, missing: missing, unknown: unknown });
            if (unknown.length) base.unknownKnowers.push({ id: id, personas: unknown });
            if (!knownBy.length) base.orphans.push({ id: id, preview: previewOf(row.text) });
            else if (missing.length) base.gaps.push({ id: id, preview: previewOf(row.text), missing: missing });
        }
        base.facts = facts;
        base.counts = {
            facts: facts.length, personas: personas.length,
            gaps: base.gaps.length, orphans: base.orphans.length, unknown: base.unknownKnowers.length
        };
        if (!facts.length) {
            base.face = 'absent';
            base.why = 'facts-absent';
            return base;
        }
        if (base.dupIds.length) {
            base.face = 'broken';
            base.why = 'dup-fact-id';
            return base;
        }
        if (base.orphans.length === facts.length) {
            base.face = 'no-knower';
            base.why = 'nobody-knows';
            return base;
        }
        if (base.gaps.length || base.orphans.length) {
            base.face = 'gaps';
            base.why = base.orphans.length ? 'gaps-and-orphans' : 'gaps-only';
            return base;
        }
        base.face = 'uniform';
        base.why = 'everyone-knows-everything';
        return base;
    }

    /** 单个人物视角：谁知道、谁还不知道（两条都点名）。 */
    function viewOf(ledger, persona) {
        var l = objOf(ledger) || {};
        var who = textOf(persona);
        var facts = listOf(l.facts);
        var known = [];
        var missing = [];
        var i = 0;
        for (i = 0; i < facts.length; i++) {
            if (listOf(facts[i].knowers).indexOf(who) >= 0) known.push(facts[i].id);
            else missing.push(facts[i].id);
        }
        return {
            ok: !!who, persona: who, known: known, missing: missing,
            counts: { known: known.length, missing: missing.length },
            why: who ? '' : 'persona-absent'
        };
    }

    /* ---------------- 自证 ---------------- */
    function verify(ledger, input) {
        var l = objOf(ledger) || {};
        var o = objOf(input) || {};
        var problems = [];
        var again = auditOf(o);
        var i = 0;
        if (listOf(l.dupIds).length) problems.push('dup-fact-id:' + listOf(l.dupIds).join(','));
        if (listOf(l.facts).length !== listOf(again.facts).length) problems.push('fact-count-drift');
        if (listOf(l.gaps).length !== listOf(again.gaps).length) problems.push('gap-count-drift');
        if (listOf(l.orphans).length !== listOf(again.orphans).length) problems.push('orphan-count-drift');
        if (textOf(l.face) !== textOf(again.face)) problems.push('face-drift:' + textOf(l.face) + '!=' + textOf(again.face));
        if (listOf(l.personas).join(',') !== listOf(again.personas).join(',')) problems.push('persona-set-drift');
        var facts = listOf(l.facts);
        for (i = 0; i < facts.length; i++) {
            var f = objOf(facts[i]) || {};
            var kn = listOf(f.knowers);
            var ms = listOf(f.missing);
            var k = 0;
            for (k = 0; k < kn.length; k++) {
                if (listOf(l.personas).indexOf(kn[k]) < 0) problems.push('unknown-knower:' + textOf(f.id) + ':' + kn[k]);
            }
            if (kn.length + ms.length !== listOf(l.personas).length) problems.push('row-coverage-drift:' + textOf(f.id));
        }
        return { ok: problems.length === 0, kind: KIND, problems: problems };
    }

    function stateLine(l) {
        var v = objOf(l) || {};
        var c = objOf(v.counts) || {};
        if (v.face === 'absent') return '一条事实都没有可对（不是「谁都不知道」）';
        if (v.face === 'broken') return '台账坏了：有重复的事实 id（' + listOf(v.dupIds).join(',') + '），先修档再谈谁知道';
        if (v.face === 'no-knower') return textOf(c.facts) + ' 条事实一条都没有人知道 —— 是「没人被写进去」，不是「大家都不记得」';
        if (v.face === 'gaps') return textOf(c.facts) + ' 条事实 / ' + textOf(c.personas) + ' 个人物：缺口 ' + textOf(c.gaps) + ' 条，孤证 ' + textOf(c.orphans) + ' 条';
        return textOf(c.facts) + ' 条事实 / ' + textOf(c.personas) + ' 个人物：没有缺口（每条都人人都知道）';
    }

    function exportText(l) {
        var v = objOf(l) || {};
        var c = objOf(v.counts) || {};
        var out = [];
        out.push('face=' + textOf(v.face) + ' why=' + (textOf(v.why) || '-'));
        out.push('facts=' + textOf(c.facts) + ' personas=' + textOf(c.personas) + ' gaps=' + textOf(c.gaps) + ' orphans=' + textOf(c.orphans));
        out.push('personas: ' + (listOf(v.personas).join(', ') || '-'));
        var i = 0;
        for (i = 0; i < listOf(v.facts).length; i++) {
            var f = v.facts[i];
            out.push('fact ' + textOf(f.id) + ' | knows=' + (listOf(f.knowers).join('&') || '-') + ' | missing=' + (listOf(f.missing).join('&') || '-'));
        }
        return out.join(String.fromCharCode(10));
    }

    return {
        VERSION: VERSION, KIND: KIND, PREVIEW_MAX: PREVIEW_MAX,
        personasOf: personasOf, audit: auditOf, view: viewOf, verify: verify,
        stateLine: stateLine, exportText: exportText
    };
}));
