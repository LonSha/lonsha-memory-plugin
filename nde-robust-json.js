/* ========================================================
 * nde-robust-json.js — [v3.490.0 缝合] 对象 JSON 稳健解析（多候选 + 截断闭合 + 内嵌引号修复）
 *
 * 【来源】缝合 NDE-V5 Standalone Script 的 nde-v5/llm.ts：
 *         parseRobustJson / repairJsonText / closeTruncatedJson / extractBalancedJson /
 *         splitThinkingAndBody / diagnoseJsonFailure，按插件规范重写为纯函数 UMD 模块。
 *
 * 【与既有模块的分工（重要，不重复造轮子）】
 *   · loose-json.js      —— 数组恢复（LLM 输出 [{...},...] 被截断时逐项保住完整项）；
 *   · model-response.js  —— 上游网关响应形状归一化（content 分片 / toolCalls / finishReason）；
 *   · 本模块             —— **对象** JSON（{...}）的稳健解析：从带围栏/带标签/带前后废话的
 *                           文本里，用多候选 + 四级修复尝试取出第一个合法对象。三者互补。
 *
 * 【五级尝试（每个候选都走一遍，先成功先返回）】
 *   ① 原样 parse；② repairJsonText(不转义内嵌引号)；③ repairJsonText(转义内嵌引号)；
 *   ④ closeTruncatedJson(repair(...)) 补闭合括号；⑤ 全部失败返回 null（不猜、不抛）。
 *
 * 【四条承重纪律】
 *   ① <nde_json>/<snowflake_json> 标签内容优先于裸文本；
 *   ② 候选去重且有序：balanced 首个 {…} → 首尾 {…} → 首个 { 到尾 → 全文；
 *   ③ 只接受对象（非数组、非 null）—— 数组交给 loose-json；
 *   ④ 思维链与正文分离，<think> 块归 thinking 不进 cleanText。
 *
 * 【边界】纯计算：不读 window/localStorage、不发请求、不改入参；同输入同输出。
 *   挂 window.LonShaNdeRobustJson，双导出（CJS + 全局）。
 * ======================================================== */
(function (global) {
    'use strict';

    function splitThinkingAndBody(raw, explicitReasoning) {
        var thinking = explicitReasoning ? String(explicitReasoning).trim() : '';
        var clean = String(raw || '').trim();
        var thinkBlocks = [];
        clean = clean.replace(/<(think|thinking|thought|think_nya)\b[^>]*>([\s\S]*?)<\/\1>/gi, function (_, _tag, inner) {
            if (inner && inner.trim()) thinkBlocks.push(inner.trim());
            return '';
        }).trim();
        if (thinkBlocks.length > 0) {
            thinking = thinking ? thinking + '\n' + thinkBlocks.join('\n\n') : thinkBlocks.join('\n\n');
        }
        return { thinking: thinking, cleanText: clean };
    }

    function repairJsonText(raw, escapeInnerQuotes) {
        var s = String(raw || '').trim();
        if (!s) return s;
        var out = '';
        var inStr = false;
        var esc2 = false;
        for (var i = 0; i < s.length; i++) {
            var ch = s[i];
            var code = ch.charCodeAt(0);
            if (inStr) {
                if (esc2) { esc2 = false; out += ch; }
                else if (ch === '\\') { esc2 = true; out += ch; }
                else if (ch === '"') {
                    if (escapeInnerQuotes) {
                        var j = i + 1;
                        while (j < s.length && /\s/.test(s[j])) j++;
                        var nextCh = j < s.length ? s[j] : '';
                        if (nextCh === '' || nextCh === ',' || nextCh === '}' || nextCh === ']' || nextCh === ':') {
                            inStr = false; out += ch;
                        } else {
                            out += '\\"';
                        }
                    } else { inStr = false; out += ch; }
                }
                else if (ch === '\n') out += '\\n';
                else if (ch === '\r') out += '';
                else if (ch === '\t') out += '\\t';
                else if (code < 32) out += '';
                else out += ch;
            } else {
                if (ch === '"') inStr = true;
                out += ch;
            }
        }
        return out.replace(/,\s*([}\]])/g, '$1');
    }

    function closeTruncatedJson(raw) {
        var s = String(raw || '').trim();
        if (!s || s.charAt(0) !== '{') return s;
        var stack = [];
        var inStr = false;
        var esc2 = false;
        var out = '';
        for (var i = 0; i < s.length; i++) {
            var ch = s[i];
            out += ch;
            if (inStr) {
                if (esc2) esc2 = false;
                else if (ch === '\\') esc2 = true;
                else if (ch === '"') inStr = false;
            } else {
                if (ch === '"') inStr = true;
                else if (ch === '{') stack.push('}');
                else if (ch === '[') stack.push(']');
                else if (ch === '}' || ch === ']') {
                    if (stack.length > 0 && stack[stack.length - 1] === ch) stack.pop();
                }
            }
        }
        if (inStr) {
            if (esc2 && out.slice(-1) === '\\') out = out.slice(0, -1);
            out += '"';
        }
        for (var pass = 0; pass < 4; pass++) {
            var before = out;
            out = out.replace(/,\s*$/, '');
            out = out.replace(/([{,]\s*"(?:\\.|[^"\\])*"\s*:\s*)$/, function (m) { return m.charAt(0) === '{' ? '{' : ''; });
            out = out.replace(/([{,]\s*"(?:\\.|[^"\\])*"\s*)$/, function (m) { return m.charAt(0) === '{' ? '{' : ''; });
            out = out.replace(/,\s*$/, '');
            if (out === before) break;
        }
        var finalStack = [];
        var fStr = false;
        var fEsc = false;
        for (var k = 0; k < out.length; k++) {
            var c = out[k];
            if (fStr) {
                if (fEsc) fEsc = false;
                else if (c === '\\') fEsc = true;
                else if (c === '"') fStr = false;
            } else {
                if (c === '"') fStr = true;
                else if (c === '{') finalStack.push('}');
                else if (c === '[') finalStack.push(']');
                else if (c === '}' || c === ']') {
                    if (finalStack.length > 0 && finalStack[finalStack.length - 1] === c) finalStack.pop();
                }
            }
        }
        out = out.replace(/,\s*$/, '');
        while (finalStack.length > 0) out += finalStack.pop();
        return out.replace(/,\s*([}\]])/g, '$1');
    }

    function extractBalancedJson(str, startIdx) {
        var depth = 0;
        var inStr = false;
        var esc2 = false;
        for (var i = startIdx; i < str.length; i++) {
            var ch = str[i];
            if (inStr) {
                if (esc2) esc2 = false;
                else if (ch === '\\') esc2 = true;
                else if (ch === '"') inStr = false;
            } else {
                if (ch === '"') inStr = true;
                else if (ch === '{') depth++;
                else if (ch === '}') {
                    depth--;
                    if (depth === 0) return str.slice(startIdx, i + 1);
                }
            }
        }
        return str.slice(startIdx);
    }

    function parseRobustJson(text) {
        if (!text) return null;
        var s = String(text).replace(/```(?:json5?|json)?\s*/gi, '').replace(/```/g, '').trim();
        var tagMatch = s.match(/<(?:nde_json|snowflake_json)\b[^>]*>([\s\S]*?)<\/(?:nde_json|snowflake_json)>/i);
        if (tagMatch && tagMatch[1]) s = tagMatch[1].trim();
        var candidates = [];
        var firstBrace = s.indexOf('{');
        if (firstBrace !== -1) {
            candidates.push(extractBalancedJson(s, firstBrace));
            var lastBrace = s.lastIndexOf('}');
            if (lastBrace > firstBrace) candidates.push(s.slice(firstBrace, lastBrace + 1));
            candidates.push(s.slice(firstBrace));
        }
        candidates.push(s);
        var unique = [];
        var seen = Object.create(null);
        for (var i = 0; i < candidates.length; i++) {
            if (candidates[i] && !seen[candidates[i]]) { seen[candidates[i]] = 1; unique.push(candidates[i]); }
        }
        for (var c = 0; c < unique.length; c++) {
            var cand = unique[c];
            var attempts = [
                cand,
                repairJsonText(cand, false),
                repairJsonText(cand, true),
                closeTruncatedJson(repairJsonText(cand, true))
            ];
            for (var a = 0; a < attempts.length; a++) {
                var attempt = attempts[a];
                if (!attempt) continue;
                try {
                    var obj = JSON.parse(attempt);
                    if (obj && typeof obj === 'object' && !Array.isArray(obj)) return obj;
                } catch (e) { /* 下一个候选 */ }
            }
        }
        return null;
    }

    function diagnoseJsonFailure(cleanText, finishReason) {
        var len = String(cleanText || '').length;
        var tail = len > 120 ? String(cleanText).slice(-120) : String(cleanText || '');
        var syntaxMsg = '';
        try { JSON.parse(repairJsonText(cleanText, false)); }
        catch (err) { syntaxMsg = err instanceof Error ? err.message : String(err); }
        var truncatedHint = /length|max_tokens/i.test(String(finishReason || ''))
            ? '⚠️ 检测到输出达到 max_tokens 上限被截断！请把最大输出 Token 调高。' : '';
        return [truncatedHint, '共 ' + len + ' 字' + (finishReason ? ' · finish_reason=' + finishReason : ''),
            syntaxMsg ? '语法定位：' + syntaxMsg : '', '末尾片段：…' + tail].filter(Boolean).join(' ｜ ');
    }

    var api = {
        splitThinkingAndBody: splitThinkingAndBody,
        repairJsonText: repairJsonText,
        closeTruncatedJson: closeTruncatedJson,
        extractBalancedJson: extractBalancedJson,
        parseRobustJson: parseRobustJson,
        diagnoseJsonFailure: diagnoseJsonFailure
    };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    global.LonShaNdeRobustJson = api;
})(typeof window !== 'undefined' ? window : globalThis);