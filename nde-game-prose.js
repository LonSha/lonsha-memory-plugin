/* ========================================================
 * nde-game-prose.js — [v3.490.0 缝合] 正文抽取（状态栏/思维链剥离 + 截断摘要）
 *
 * 【来源】缝合 NDE-V5 Standalone Script 的 nde-v5/harvester.ts：
 *         extractGameProse / parseTagList / escapeRegexLiteral / buildProseFallbackExcerpt /
 *         extractSummaryFromMessage / extractHistoricalSummaries，按插件规范重写为纯函数 UMD。
 *         非照抄：DEFAULT_STRIP_TAGS 参数化、字段口径Plugin 化，不搬它的预算/API/存储层。
 *
 * 【它治什么】从助手消息里剥掉 <think>/<status>/<options> 等非正文块，拿到真正的
 *   游戏正文；并从历史楼层抽 <summary> 摘要（首尾保底，中段省略）。记忆抽取、
 *   查询重写、诊断读数都需要「干净的正文」，此前插件没有统一的抽取口。
 *
 * 【四条承重纪律】
 *   ① game/自定义 prose 标签优先：命中即用其内容，不再做任何剥离；
 *   ② 剥离块级标签用「块正则」(成对)，行内标签用「标签正则」；含 table/progress/svg
 *      （即 layout/HUD 状态栏）的 div 整体剥离，普通 div 只去标签、文字保留；
 *   ③ 摘要首尾保底：最长文本保留 head 0.45 + tail 0.55，中段显式标「…[中段省略]…」；
 *   ④ 历史摘要保锚 + 保尾：第一条(开局)永远留，其后从尾部倒推塞进预算，中段可丢。
 *
 * 【边界】纯计算：不读 window/localStorage、不发请求、不改入参；同输入同输出。
 *   挂 window.LonShaNdeGameProse，双导出（CJS + 全局）。
 * ======================================================== */
(function (global) {
    'use strict';
    var DEFAULT_STRIP_TAGS = [
        'think_nya', 'think', 'thinking', 'thought', 'cot', 'audit', 'summary', 'options',
        'comment', 'nde_meta', 'UpdateVariable', 'status', 'statusbar', 'status_bar', 'bar',
        'hud', 'state', 'memory', 'mem', 'disclaimer', 'ooc', 'system_note', 'details',
        'style', 'script', 'table'
    ];
    function parseTagList(raw) {
        if (!raw || typeof raw !== 'string') return [];
        return Array.from(new Set(
            raw.split(/[\s,，;；|/]+/)
                .map(function (s) { return s.replace(/^[<\/]+|[>\/]+$/g, '').trim(); })
                .filter(function (s) { return /^[a-zA-Z_][\w-]{0,31}$/.test(s); })
        ));
    }
    function escapeRegexLiteral(s) {
        return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }
    function extractGameProse(mes, opts) {
        if (!mes) return '';
        var options = opts || {};
        var raw = String(mes);
        var proseTagCandidates = Array.from(new Set(
            (Array.isArray(options.proseTags) ? options.proseTags : []).concat(['game'])
                .filter(function (s) { return typeof s === 'string' && /^[a-zA-Z_][\w-]{0,31}$/.test(s); })
        ));
        for (var k = 0; k < proseTagCandidates.length; k++) {
            var tag = proseTagCandidates[k];
            var re = new RegExp('<' + escapeRegexLiteral(tag) + '\\b[^>]*>([\\s\\S]*?)<\\/' + escapeRegexLiteral(tag) + '>', 'i');
            var m = raw.match(re);
            if (m && m[1] && m[1].trim()) {
                return m[1].replace(/\n{3,}/g, '\n\n').trim();
            }
        }
        var t = raw;
        t = t.replace(/<!--[\s\S]*?-->/g, '').replace(/<StatusPlaceHolderImpl\s*\/?>/gi, '');
        var allStripTags = Array.from(new Set(
            DEFAULT_STRIP_TAGS.concat(Array.isArray(options.stripTags) ? options.stripTags : [])
                .filter(function (s) { return typeof s === 'string' && /^[a-zA-Z_][\w-]{0,31}$/.test(s); })
        ));
        if (allStripTags.length > 0) {
            var alt = allStripTags.map(escapeRegexLiteral).join('|');
            var blockRe = new RegExp('<(' + alt + ')\\b[^>]*>[\\s\\S]*?<\\/\\1>', 'gi');
            t = t.replace(blockRe, '');
        }
        t = t.replace(/```(?:html|css|json|yaml|yml|xml|status|hud)\b[\s\S]*?```/gi, '');
        t = t.replace(
            /<(div|section|aside)\b[^>]*(?:style=|class=)[^>]*>[\s\S]*?<\/\1>/gi,
            function (match) {
                return /(?:<table|<progress|<svg|background|border|grid|flex|status|hud|bar)/i.test(match) ? '' : match;
            }
        );
        var cleaned = t.replace(
            /<\/?(?:div|section|aside|span|font|center|br|hr|p|img)\b[^>]*>/gi,
            function (tag) { return /^<(?:br|hr|\/p|\/div)/i.test(tag) ? '\n' : ''; }
        ).replace(/\n{3,}/g, '\n\n').trim();
        if (cleaned) return cleaned;
        return raw.replace(/<[^>]+>/g, ' ').replace(/\s{2,}/g, ' ').trim();
    }
    function buildProseFallbackExcerpt(prose, maxChars) {
        var clean = String(prose || '').trim();
        var cap = Number(maxChars) || 1100;
        if (clean.length <= cap) return clean;
        var head = Math.floor(cap * 0.45);
        var tail = cap - head;
        return clean.slice(0, head) + '\n…[中段省略]…\n' + clean.slice(-tail);
    }
    function extractSummaryFromMessage(mes) {
        if (!mes) return '';
        var m = String(mes).match(/<summary\b[^>]*>([\s\S]*?)<\/summary>/i);
        return m && m[1] ? m[1].trim() : '';
    }
    function extractHistoricalSummaries(chat, recentStartIdx, maxChars, proseOpts) {
        if (!Array.isArray(chat) || recentStartIdx <= 0 || maxChars <= 0) return [];
        var options = proseOpts || {};
        var all = [];
        for (var i = 0; i < recentStartIdx; i++) {
            var m = chat[i];
            if (!m || m.is_system) continue;
            var raw = String(m.mes || '');
            if (!m.is_user) {
                var summary = extractSummaryFromMessage(raw);
                if (summary) {
                    all.push({ floor: i, summary: summary });
                } else if (i === 0) {
                    var prose = extractGameProse(raw, options);
                    if (prose) all.push({ floor: 0, summary: buildProseFallbackExcerpt(prose, 420) });
                }
            }
        }
        if (all.length === 0) return [];
        var totalLen = all.reduce(function (acc, item) { return acc + item.summary.length + 12; }, 0);
        if (totalLen <= maxChars) return all;
        var anchor = all[0];
        var budget = maxChars - (anchor.summary.length + 12);
        var tailKept = [];
        for (var j = all.length - 1; j >= 1; j--) {
            var cost = all[j].summary.length + 12;
            if (budget - cost < 0) break;
            tailKept.unshift(all[j]);
            budget -= cost;
        }
        return [anchor].concat(tailKept);
    }
    var api = {
        DEFAULT_STRIP_TAGS: DEFAULT_STRIP_TAGS,
        parseTagList: parseTagList,
        escapeRegexLiteral: escapeRegexLiteral,
        extractGameProse: extractGameProse,
        buildProseFallbackExcerpt: buildProseFallbackExcerpt,
        extractSummaryFromMessage: extractSummaryFromMessage,
        extractHistoricalSummaries: extractHistoricalSummaries
    };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    global.LonShaNdeGameProse = api;
})(typeof window !== 'undefined' ? window : globalThis);
