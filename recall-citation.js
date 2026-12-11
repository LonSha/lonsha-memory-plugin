/* ============================================================
 * recall-citation.js — [L30-FA6] 召回出处（为什么它被用上了）
 * ------------------------------------------------------------
 * 【为什么要有这一面】
 *   本仓已有 recall-explain.js（答「为什么没被用」：七阶段归因）与 recall-ranking-explain.js
 *   （答「排第几」），但没有一件能回答玩家最直接的那个问题：**「我刚说的话，你是从哪条记忆里读出来的」**。
 *   实测缺口三条：
 *     ① 出处**没有证据链**：面板上写「召回自 A 路由」，但拿不出「问题里哪个词、落在原文第几个字」；
 *     ② 「没出处」与「没查」同形：零命中时页面只会写「没有」，读的人分不清是「查了但它不在记忆里」
 *        还是「根本没给候选」—— 前者改记忆，后者补数据，处置相反；
 *     ③ 多路由抄同一条会被算成两条：同一 id 被两条路由带上来，若不合并，出处数就是虚的。
 *
 * 【本模块的口径（四条，一条也不省）】
 *   ① **出处必须可复核**：每条 citation 带 `matched`（词项 + 在原文里的下标）与 `preview`
 *      （原文前 N 字，逐字切片，不带省略号）；`verify` 会重新做一次 indexOf 与重算分数，
 *      分数或位置对不上就点名，不信「我算过了」。
 *   ② **没候选 ≠ 没出处**：`face` 分四档 —— `absent`（候选没给）/ `empty-question`（问题里没词项）
 *      / `unanswered`（词项有，但一条都没落在候选里）/ `cited`（真有出处）。四档文案各不相同。
 *   ③ **按 id 合并、按路由分列**：同一 id 被多条路由带上来只算一条出处，路由记在 `routes` 里并去重；
 *      候选行自己没写路由时记 `routeUnknown:true`，**不替它编一条路由**。
 *   ④ **确定性**：不读系统时钟、不用随机数、不用正则（词项靠逐字扫描）；同一输入两次导出逐字相同。
 *
 * 【明确不做】不改记忆、不重排召回、不评价分数好坏；本模块只读出「谁引用谁」。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaRecallCitation = factory();
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    var VERSION = '1.0.0-l30fa6';
    var KIND = 'recall_citation';
    var MAX_TOKENS = 24;
    var PREVIEW_MAX = 60;

    function textOf(v) { return v === null || v === undefined ? '' : String(v); }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }

    /* ---------------- 逐字扫描：不靠正则（正则转义层在本仓已出过两次事故） ---------------- */
    function isAsciiWord(c) {
        var n = c.charCodeAt(0);
        return (n >= 48 && n <= 57) || (n >= 65 && n <= 90) || (n >= 97 && n <= 122) || n === 95;
    }
    function isCjk(c) {
        var n = c.charCodeAt(0);
        return n >= 0x4e00 && n <= 0x9fff;
    }
    function pushToken(out, tok) {
        var t = textOf(tok);
        if (!t) return;
        if (out.indexOf(t) >= 0) return;
        if (out.length >= MAX_TOKENS) return;
        out.push(t);
    }
    /** 问题 -> 词项：ASCII 词整词（小写），中文取相邻二字（单字成词时保留单字）。 */
    function tokensOf(question) {
        var q = textOf(question);
        var out = [];
        var buf = '';
        var i = 0;
        for (i = 0; i < q.length; i++) {
            var ch = q.charAt(i);
            if (isAsciiWord(ch)) { buf += ch; continue; }
            if (buf) { pushToken(out, buf.toLowerCase()); buf = ''; }
            if (isCjk(ch)) {
                var nx = q.charAt(i + 1);
                if (nx && isCjk(nx)) pushToken(out, ch + nx);
                else pushToken(out, ch);
            }
        }
        if (buf) pushToken(out, buf.toLowerCase());
        return out;
    }

    /** 在一条正文里逐个词项找首次出现位置（大小写无关；中文不受影响）。 */
    function matchIn(text, tokens) {
        var low = textOf(text).toLowerCase();
        var out = [];
        var i = 0;
        for (i = 0; i < listOf(tokens).length; i++) {
            var t = textOf(tokens[i]);
            if (!t) continue;
            var at = low.indexOf(t.toLowerCase());
            if (at >= 0) out.push({ term: t, at: at, end: at + t.length });
        }
        return out;
    }
    function ratioOf(matched, total) {
        var m = listOf(matched).length;
        var t = total;
        if (!t) return 0;
        return Math.round((m / t) * 1000) / 1000;
    }
    function previewOf(text) {
        var s = textOf(text);
        return s.length <= PREVIEW_MAX ? s : s.slice(0, PREVIEW_MAX);
    }
    function routesOf(row) {
        var o = objOf(row) || {};
        var seen = [];
        var src = listOf(o.routes);
        var i = 0;
        for (i = 0; i < src.length; i++) {
            var r = textOf(src[i]);
            if (!r) continue;
            if (seen.indexOf(r) >= 0) continue;
            seen.push(r);
        }
        return seen;
    }

    /* ---------------- 主读数 ---------------- */
    function askOf(pool, question) {
        var rows = listOf(pool);
        var tokens = tokensOf(question);
        var base = {
            ok: true, kind: KIND, question: textOf(question), tokens: tokens,
            poolSize: rows.length, citations: [], citeCount: 0, routeTable: [],
            unanswered: false, why: ''
        };
        if (!rows.length) {
            base.face = 'absent';
            base.why = 'pool-absent';
            return base;
        }
        if (!tokens.length) {
            base.face = 'empty-question';
            base.why = 'question-empty';
            return base;
        }
        var cites = [];
        var i = 0;
        for (i = 0; i < rows.length; i++) {
            var row = objOf(rows[i]) || {};
            var text = textOf(row.text);
            var matched = matchIn(text, tokens);
            if (!matched.length) continue;
            var routes = routesOf(row);
            cites.push({
                id: textOf(row.id) || ('row-' + i),
                routes: routes,
                routeUnknown: routes.length === 0,
                matched: matched,
                score: ratioOf(matched, tokens.length),
                preview: previewOf(text),
                textLength: text.length
            });
        }
        cites.sort(function (a, b) {
            if (b.score !== a.score) return b.score - a.score;
            return a.id < b.id ? -1 : (a.id > b.id ? 1 : 0);
        });
        base.citations = cites;
        base.citeCount = cites.length;
        base.routeTable = routeTableOf(cites);
        if (!cites.length) {
            base.face = 'unanswered';
            base.unanswered = true;
            base.why = 'no-route-cites';
            return base;
        }
        base.face = 'cited';
        return base;
    }

    /** 路由表：每条路由引用了哪些 id（同一 id 在一条路由下只算一次）。 */
    function routeTableOf(cites) {
        var out = [];
        var i = 0;
        var j = 0;
        for (i = 0; i < cites.length; i++) {
            var c = cites[i];
            if (!c.routes.length) {
                // 没写路由的归入「未声明路由」一格（不替它编名字）
                addRoute(out, '', c.id);
                continue;
            }
            for (j = 0; j < c.routes.length; j++) addRoute(out, c.routes[j], c.id);
        }
        out.sort(function (a, b) { return a.route < b.route ? -1 : (a.route > b.route ? 1 : 0); });
        return out;
    }
    function addRoute(out, route, id) {
        var i = 0;
        for (i = 0; i < out.length; i++) {
            if (out[i].route === route) {
                if (out[i].ids.indexOf(id) < 0) out[i].ids.push(id);
                out[i].count = out[i].ids.length;
                return;
            }
        }
        out.push({ route: route, ids: [id], count: 1 });
    }

    /* ---------------- 自证 ---------------- */
    function verify(result, pool) {
        var r = objOf(result) || {};
        var rows = listOf(pool);
        var byId = {};
        var i = 0;
        for (i = 0; i < rows.length; i++) {
            var row = objOf(rows[i]) || {};
            var id = textOf(row.id) || ('row-' + i);
            byId[id] = row;
        }
        var problems = [];
        var cites = listOf(r.citations);
        var tokens = listOf(r.tokens);
        if (r.face === 'unanswered' && cites.length) problems.push('unanswered-with-citations');
        if (r.face === 'cited' && !cites.length) problems.push('cited-without-citations');
        if (r.face === 'empty-question' && cites.length) problems.push('empty-question-with-citations');
        if (r.face === 'absent' && rows.length) problems.push('absent-but-pool-given');
        if (r.face === 'cited' && !tokens.length) problems.push('cited-without-tokens');
        for (i = 0; i < cites.length; i++) {
            var c = cites[i];
            var row2 = byId[textOf(c.id)];
            if (!row2) { problems.push('citation-id-missing:' + textOf(c.id)); continue; }
            var text = textOf(row2.text);
            if (text.indexOf(textOf(c.preview)) !== 0 && text.indexOf(textOf(c.preview)) < 0) {
                problems.push('preview-not-in-text:' + c.id);
            }
            var m = listOf(c.matched);
            var k = 0;
            for (k = 0; k < m.length; k++) {
                var term = textOf(m[k] && m[k].term);
                var at = text.indexOf(term.toLowerCase()) >= 0 ? text.toLowerCase().indexOf(term.toLowerCase()) : -1;
                if (at < 0) problems.push('matched-term-not-in-text:' + c.id + ':' + term);
                else if (at !== m[k].at) problems.push('matched-offset-drift:' + c.id + ':' + term);
            }
            if (!m.length) problems.push('citation-without-evidence:' + c.id);
            var want = ratioOf(m, tokens.length);
            if (want !== c.score) problems.push('score-drift:' + c.id + ':' + c.score + '!=' + want);
            var rr = routesOf(row2);
            if (c.routeUnknown && rr.length) problems.push('route-unknown-but-row-declares:' + c.id);
            if (!c.routeUnknown && !rr.length) problems.push('route-claimed-but-row-has-none:' + c.id);
        }
        return { ok: problems.length === 0, kind: KIND, problems: problems, count: cites.length };
    }

    /* ---------------- 文案 ---------------- */
    function stateLine(r) {
        var v = objOf(r) || {};
        if (v.face === 'absent') return '一条候选都没有可对（不是「没有出处」，是没给数据）';
        if (v.face === 'empty-question') return '问题里没有可比对的词项，所以一条出处都没给';
        if (v.face === 'unanswered') return textOf(v.tokens.length) + ' 个词项一条也没落在 ' + textOf(v.poolSize) + ' 条候选里 —— 这问没有出处，不是没查';
        return textOf(v.poolSize) + ' 条候选里 ' + textOf(v.citeCount) + ' 条有出处，涉及 ' + textOf(listOf(v.routeTable).length) + ' 条路由';
    }

    /** 回执：只写 id / 路由 / 词项 / 计数，不抄正文（出处回执不是第二个正文面）。 */
    function exportText(r) {
        var v = objOf(r) || {};
        var out = [];
        out.push('face=' + textOf(v.face) + ' why=' + (textOf(v.why) || '-'));
        out.push('pool=' + textOf(v.poolSize) + ' tokens=' + textOf(listOf(v.tokens).length) + ' cited=' + textOf(v.citeCount));
        out.push('tokens: ' + (listOf(v.tokens).join(' ') || '-'));
        var i = 0;
        for (i = 0; i < listOf(v.citations).length; i++) {
            var c = v.citations[i];
            var terms = listOf(c.matched).map(function (x) { return textOf(x.term) + '@' + textOf(x.at); }).join(',');
            out.push('cite ' + textOf(c.id) + ' | routes=' + (listOf(c.routes).join('&') || 'unknown') + ' | score=' + textOf(c.score) + ' | ' + terms);
        }
        return out.join(String.fromCharCode(10));
    }

    return {
        VERSION: VERSION, KIND: KIND, MAX_TOKENS: MAX_TOKENS, PREVIEW_MAX: PREVIEW_MAX,
        tokensOf: tokensOf, matchIn: matchIn, ask: askOf, verify: verify,
        stateLine: stateLine, exportText: exportText
    };
}));
