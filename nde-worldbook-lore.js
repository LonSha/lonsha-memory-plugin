/* ========================================================
 * nde-worldbook-lore.js — [v3.490.0 缝合] 活跃世界书词条精选（按扫描文本命中 + 噪声过滤 + 预算截断）
 *
 * 【来源】缝合 NDE-V5 Standalone Script 的 nde-v5/harvester.ts：
 *         selectActiveWorldbookLore / hashSimple / WORLDBOOK_NOISE_TITLE_RE /
 *         WORLDBOOK_ACU_CONTENT_RE，按插件规范重写为纯函数 UMD 模块。
 *         非照抄：不搬它的预算表 / API / chatBinding，只取「按当前文本命中哪些词条」这一确定性选择器。
 *
 * 【它治什么】记忆注入要让「当前剧情相关的世界书词条」进上下文，但不能把 MVU/ACU 的
 *   变量更新噪声、包裹标记、纯标签残片也塞进去。此前插件没有统一的「词条命中选择器」。
 *
 * 【五条承重纪律】
 *   ① 关闭的词条（enabled===false / disable===true）一律不进；
 *   ② 噪声标题（mvu_update / ACU / 变量列表 / WrapperStart / 控制器…）与 ACU 内容整条丢弃；
 *   ③ constant 词条恒命中，其余按 strategy.keys / keys 关键字在扫描文本里子串命中；
 *   ④ 同标题同内容只出一次（title::FNV1a 去重），constant 排在非 constant 前；
 *   ⑤ 预算截断：放不下时若余量 >180 字则截尾加「…」，否则整条丢弃并停。
 *
 * 【边界】纯计算：不读 window/localStorage、不发请求、不改入参；同输入同输出。
 *   挂 window.LonShaNdeWorldbookLore，双导出（CJS + 全局）。
 * ======================================================== */
(function (global) {
    'use strict';
    var WORLDBOOK_NOISE_TITLE_RE = /(?:^\[mvu_update\]|^TavernDB-ACU-|^ACU[-_]|变量更新规则|变量输出格式|变量列表|-(?:开始|结束|表头|索引)$|Wrapper(?:Start|End)$|包裹-(?:上|下)$|内容指导控制器|癖好指导控制器|剧情控制器|核心指导|NPC生成规则|NSFW元数据|自动(?:剧情)?总结|第三方总结)/i;
    var WORLDBOOK_ACU_CONTENT_RE = /(?:TavernDB-ACU-|ACU-CustomExport|<!--\s*ACU|【重要角色表】[\s\S]{0,80}\|.*\||自动剧情总结生成)/i;

    function hashSimple(str) {
        var h = 2166136261;
        var s = String(str || '');
        for (var i = 0; i < s.length; i++) {
            h ^= s.charCodeAt(i);
            h = Math.imul(h, 16777619);
        }
        return (h >>> 0).toString(36);
    }

    function selectActiveWorldbookLore(entries, recentScanText, maxChars) {
        if (!Array.isArray(entries) || entries.length === 0) {
            return { text: '', keys: [] };
        }
        var cap = Number(maxChars) || 48e3;
        var scanLower = String(recentScanText || '').toLowerCase();
        var matched = [];
        var seenSig = Object.create(null);
        for (var i = 0; i < entries.length; i++) {
            var e = entries[i];
            if (!e || e.enabled === false || e.disable === true) continue;
            var content = String(e.content || '').trim();
            if (!content) continue;
            var title = String(e.name || e.comment || '未命名词条').trim();
            if (WORLDBOOK_NOISE_TITLE_RE.test(title)) continue;
            if (WORLDBOOK_ACU_CONTENT_RE.test(content)) continue;
            if (content.length < 48 && /^<\/?[a-zA-Z0-9_\-\u4e00-\u9fff]+>$/.test(content)) continue;
            var sig = title + '::' + hashSimple(content);
            if (seenSig[sig]) continue;
            var isConstant = Boolean(e.constant || (e.strategy && e.strategy.type === 'constant'));
            var keys = (e.strategy && Array.isArray(e.strategy.keys)) ? e.strategy.keys
                : (Array.isArray(e.keys) ? e.keys : []);
            var hit = isConstant;
            if (!hit && keys.length > 0 && scanLower) {
                for (var j = 0; j < keys.length; j++) {
                    var kw = String(keys[j] || '').trim().toLowerCase();
                    if (kw.length > 0 && scanLower.indexOf(kw) >= 0) { hit = true; break; }
                }
            }
            if (hit) {
                seenSig[sig] = 1;
                matched.push({ title: title, content: content, isConstant: isConstant });
            }
        }
        // 降序：constant(true=1) 排在非 constant(false=0) 前——与文件头纪律④一致。
        matched.sort(function (a, b) { return Number(b.isConstant) - Number(a.isConstant); });
        var chunks = [];
        var usedKeys = [];
        var usedChars = 0;
        for (var k = 0; k < matched.length; k++) {
            var item = matched[k];
            var block = '【' + item.title + '】\n' + item.content;
            if (usedChars + block.length > cap) {
                var remain = cap - usedChars;
                if (remain > 180) {
                    chunks.push(block.slice(0, remain - 1) + '…');
                    usedKeys.push(item.title);
                }
                break;
            }
            chunks.push(block);
            usedKeys.push(item.title);
            usedChars += block.length + 2;
        }
        return { text: chunks.join('\n\n'), keys: usedKeys };
    }

    var api = {
        WORLDBOOK_NOISE_TITLE_RE: WORLDBOOK_NOISE_TITLE_RE,
        WORLDBOOK_ACU_CONTENT_RE: WORLDBOOK_ACU_CONTENT_RE,
        hashSimple: hashSimple,
        selectActiveWorldbookLore: selectActiveWorldbookLore
    };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    global.LonShaNdeWorldbookLore = api;
})(typeof window !== 'undefined' ? window : globalThis);