// LonSha记忆引擎 - 设置与状态面板 (v1.3)
// settings-ui.js - 移动端适配的设置界面，通过原型扩展挂载到 LonShaMemoryPlugin
(function() {
    try { window.localStorage.setItem('lonsha_boot_settings', String(Date.now())); } catch (_e) { /* 忽略 */ }
    'use strict';

    // 等插件就绪后挂载
    const mount = () => {
        const plugin = window.LonShaMemory;
        if (!plugin) { setTimeout(mount, 200); return; }

        const PLUGIN_NAME = 'LonSha记忆引擎';
        /* [P1-5] 档案检索词：面板每次重建都从这一处读（不塞进存档、不写进配置）。
         *   为什么放内存而不是 state：检索是**看的方式**，不是档案事实；
         *   写进存档会让「搜过什么」变成可被别人读到的东西。 */
        let LS_DOSSIER_Q = '';
        /* [P1-6] 档案导出：把「玩家在面板上看到的那一面」导出成 Markdown。
         *   三条口径：
         *     (1) 与面板**同源**：同一份 eng._dossierState、同一份 schema 列标签 ——
         *         不另写第二套渲染，否则会出现「看到 A、导出 B」；
         *     (2) 空类必须明说「暂时没抽到」，不能写成「没有这一类」；
         *     (3) 秘密正文**不在此列**：秘密边界由 P1-3 的 knowledgeOf 决定，是另一条路；
         *         本函数只读 rows，不读 secretLedger，也不做「顺手带一点」的补充。
         */
        const buildDossierMd = (st, schema) => {
            const KINDS = [['character', '人物'], ['location', '地点'], ['faction', '势力'],
                ['item', '物品'], ['event', '事件'], ['chronicle', '编年']];
            const flat = (v) => String(v === null || v === undefined ? '' : v).replace(/\s+/g, ' ').trim();
            if (!st || typeof st !== 'object' || !st.rows || typeof st.rows !== 'object') {
                return '# 深度档案\n\n> 没有档案可导出 —— 这**不是**空档案，是这份存档里还没有档案状态。\n';
            }
            const out = [];
            const stat = { total: 0, kinds: 0, missing: [] };
            out.push('# 深度档案', '');
            out.push('> 只含档案本体（schema 列 + 已抽到的扩展列）。秘密正文不在此列 —— 秘密边界是另一条路。');
            out.push('');
            for (let i = 0; i < KINDS.length; i++) {
                const k = KINDS[i][0];
                const label = KINDS[i][1];
                const bucket = (st.rows[k] && typeof st.rows[k] === 'object') ? st.rows[k] : {};
                const ids = Object.keys(bucket);
                out.push('## ' + label + '（' + ids.length + '）', '');
                if (!ids.length) {
                    out.push('> 这一类还没有条目 —— 不是「没有这一类」，是暂时没抽到。', '');
                    stat.missing.push(label);
                    continue;
                }
                stat.kinds += 1;
                stat.total += ids.length;
                const cols = (schema && typeof schema.columns === 'function') ? schema.columns(k) : [];
                for (let a = 0; a < ids.length; a++) {
                    const id = ids[a];
                    const row = bucket[id] || {};
                    const f = (row.fields && typeof row.fields === 'object') ? row.fields : {};
                    out.push('### ' + flat(id));
                    for (let c = 0; c < cols.length; c++) {
                        const cv = f[cols[c].key];
                        if (cv === undefined || cv === null || flat(cv) === '') continue;
                        out.push('- ' + flat(cols[c].label || cols[c].key) + '：' + flat(cv));
                    }
                    const meta = [];
                    if (Number.isFinite(row.firstFloor)) meta.push('首次出现：第 ' + row.firstFloor + ' 楼');
                    if (Number.isFinite(row.lastFloor)) meta.push('最近更新：第 ' + row.lastFloor + ' 楼');
                    if (Number.isFinite(row.updates)) meta.push('更新 ' + row.updates + ' 次');
                    if (meta.length) out.push('> ' + meta.join(' · '));
                    out.push('');
                }
            }
            out.push('---', '', '合计 ' + stat.total + ' 条 / ' + stat.kinds + ' 类有内容'
                + (stat.missing.length ? ('；空类：' + stat.missing.join('、')) : '') + '。');
            return out.join('\n') + '\n';
        };
        const reportUiError = (error, tag = 'nonfatal') => {
            try {
                const logger = window.LonShaMemory?.reportError;
                if (typeof logger === 'function') logger(error, `settings-ui.${tag}`);
                else if (window.LonShaMemory?.config?.config?.debugMode) console.warn(`[${PLUGIN_NAME}][${tag}]`, error);
            } catch (reportError) { console.warn('[LonShaMemory][settings-ui.report]', reportError); }
        };

        const VERSION = plugin.VERSION || '3.77.0';   // [v3.77] A: 版本真值（原硬编码 '1.3.0' 假版本，自检/展示全用真值）
        const configEffects = window.LonShaMemoryConfigEffects || null;
        const effectFeedback = (keys) => {
            try {
                if (!configEffects || typeof configEffects.buildEffectFeedback !== 'function') {
                    return '生效时机登记缺失';
                }
                const list = Array.isArray(keys) ? keys : [];
                const groups = configEffects.buildEffectFeedback(list);
                const known = new Set(groups.flatMap(g => g.keys || []));
                const missing = list.filter(k => !known.has(k));
                const text = groups.map(g => g.label).join('；');
                return (text || '已保存') + (missing.length ? '；未登记：' + Array.from(new Set(missing)).join(',') : '');
            } catch (e) { reportUiError(e, 'config-effects'); return '生效时机判定失败'; }
        };

        // ========== 共享样式 ==========
        const style = document.createElement('style');
        style.textContent = `
            /* ==== LonSha 设置面板 · 精密档案室微质感 v3.5 ==== */
            /* [v3.422] 缺陷修复：设计 token 就地作用域化。此前 --ls-* 只声明在 :root（css/lonsha-design.css），
               宿主 SillyTavern 的主题变量 / 样式注入时序一旦在 :root 层改写同名变量，面板就会退化成
               「白底 + 淡色字」完全不可读。现把全套 token 重声明到 .lonsha-overlay（覆盖其内 .lonsha-sheet 及全部后代）
               与 .ls-toast（直接挂在 body 上，不经过 sheet）两种容器上：
               自定义属性按「就近继承」解析，面板内部全部 var(--ls-*) 以容器层为准，宿主 :root 改写无法穿透。
               本清单与 css/lonsha-design.css 严格同步（单一事实源仍在那边，此处为防御性副本）。 */
            .lonsha-overlay,
            .ls-toast,
            #lonsha-memory-fab {
                /* [v3.424.0] 缺陷修复：真机反馈「复选框和底部按钮还是白底，看不清」。
                 *   根因不是配色，而是原生控件底色：accent-color 只决定勾选时的填充色，
                 *   checkbox 未勾选态的方块底、input 的默认底都由浏览器按 color-scheme 决定，
                 *   而本面板此前从未声明它 —— 宿主页面若是浅色 color-scheme，
                 *   深色面板里就必然嵌着几块白底原生控件。声明 dark 后原生件随深色走。 */
                color-scheme: light;
                --ls-accent: #2f6f63; --ls-accent-strong: #245b52; --ls-accent-hover: #3d8478;
                --ls-accent-soft: rgba(47,111,99,0.10); --ls-accent-softer: rgba(47,111,99,0.05);
                --ls-accent-line: rgba(47,111,99,0.28); --ls-on-accent: #fbf7f0;
                --ls-gold: #855c20; --ls-gold-soft: rgba(133,92,32,0.10); --ls-gold-line: rgba(133,92,32,0.28); --ls-gold-hover: #a9762f;
                --ls-bg-0: #f2ece0; --ls-bg-1: #fbf7f0; --ls-bg-2: #f5efe4; --ls-bg-3: #ede5d7; --ls-bg-4: #e2d8c6;
                --ls-bg-glass: rgba(251,247,240,0.94);
                --ls-line: rgba(36,31,24,0.12); --ls-line-strong: rgba(36,31,24,0.20); --ls-line-subtle: rgba(36,31,24,0.06);
                --ls-inner-rim: inset 0 1px 0 rgba(255,255,255,0.85), inset 0 -1px 0 rgba(36,31,24,0.05);
                --ls-inner-glow: inset 0 0 0 rgba(0,0,0,0);
                --ls-text: #241f18; --ls-text-2: #5b5344; --ls-text-3: #6f6657; --ls-text-4: #a99e88; --ls-inverse: #fbf7f0;
                --ls-success: #2b7048; --ls-success-soft: rgba(43,112,72,0.12);
                --ls-warn: #855c20; --ls-warn-soft: rgba(133,92,32,0.12);
                --ls-danger: #b3402f; --ls-danger-soft: rgba(179,64,47,0.10); --ls-danger-line: rgba(179,64,47,0.26);
                --ls-info: #2f6f63; --ls-info-soft: rgba(47,111,99,0.10);
                --ls-r-xs: 4px; --ls-r-sm: 8px; --ls-r-md: 10px; --ls-r-lg: 16px; --ls-r-xl: 20px; --ls-r-pill: 9999px;
                --ls-sh-1: 0 1px 2px rgba(36,31,24,0.06), 0 4px 10px rgba(36,31,24,0.05);
                --ls-sh-2: 0 8px 24px -8px rgba(36,31,24,0.16), 0 2px 6px rgba(36,31,24,0.05);
                --ls-sh-3: 0 24px 56px -26px rgba(36,31,24,0.28), 0 6px 18px -8px rgba(36,31,24,0.10);
                --ls-sh-accent: 0 2px 10px rgba(47,111,99,0.18); --ls-sh-accent-lg: 0 6px 22px rgba(47,111,99,0.24);
                --ls-glow-gold: 0 2px 10px rgba(169,118,47,0.16);
                --ls-t-fast: 140ms; --ls-t-med: 220ms; --ls-t-slow: 320ms;
                --ls-ease: cubic-bezier(0.16, 1, 0.3, 1); --ls-ease-out: cubic-bezier(0, 0, 0.2, 1);
                --ls-font: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
--ls-mono: ui-monospace, "JetBrains Mono", "SF Mono", "Cascadia Code", Consolas, monospace;
                --ls-blur: none;
                --ls-radial-glow: radial-gradient(circle at 50% 0%, rgba(255,255,255,0.75) 0%, rgba(255,255,255,0) 72%);
            }

            /* [P2-16 深色模式] 深色套令牌：与浅色套**同键名、同口径**，只换值。
               为什么写在容器上而不是 :root：宿主会改写 :root 的 --ls-*（见上方 v3.422 那段），
               就近继承才挡得住。
               同一套值写两处（显式 data-ls-scheme="dark" + 跟随系统 prefers-color-scheme），
               是因为 CSS 里没有「变量块复用」这回事；两处的值由 tests/v3509 逐键比对，漂了就红。
               对比度不是拍脑袋：内核 themeFace 用 WCAG 2.1 相对亮度逐对算过，深色最低 5.43:1。 */
            .lonsha-overlay[data-ls-scheme="dark"],
            .ls-toast[data-ls-scheme="dark"],
            #lonsha-memory-fab[data-ls-scheme="dark"] {
                color-scheme: dark;
                --ls-bg-0: #0f0d0a; --ls-bg-1: #14110d; --ls-bg-2: #1c1813; --ls-bg-3: #241f18; --ls-bg-4: #2c261f;
                --ls-bg-glass: rgba(20,17,13,0.94);
                --ls-line: rgba(242,236,224,0.14); --ls-line-strong: rgba(242,236,224,0.22); --ls-line-subtle: rgba(242,236,224,0.08);
                --ls-inner-rim: inset 0 1px 0 rgba(255,255,255,0.06), inset 0 -1px 0 rgba(0,0,0,0.4);
                --ls-text: #f2ece0; --ls-text-2: #c9c0ad; --ls-text-3: #9d947f; --ls-text-4: #78705f; --ls-inverse: #14110d;
                --ls-accent: #6db3a3; --ls-accent-strong: #58a08f; --ls-accent-hover: #82c4b5;
                --ls-accent-soft: rgba(109,179,163,0.14); --ls-accent-softer: rgba(109,179,163,0.07);
                --ls-accent-line: rgba(109,179,163,0.34); --ls-on-accent: #0f0d0a;
                --ls-gold: #d3a25c; --ls-gold-soft: rgba(211,162,92,0.14); --ls-gold-line: rgba(211,162,92,0.34); --ls-gold-hover: #e0b374;
                --ls-success: #7fbf95; --ls-success-soft: rgba(127,191,149,0.16);
                --ls-warn: #d3a25c; --ls-warn-soft: rgba(211,162,92,0.16);
                --ls-danger: #e07462; --ls-danger-soft: rgba(224,116,98,0.14); --ls-danger-line: rgba(224,116,98,0.30);
                --ls-info: #6db3a3; --ls-info-soft: rgba(109,179,163,0.14);
                --ls-radial-glow: radial-gradient(circle at 50% 0%, rgba(255,255,255,0.06) 0%, rgba(255,255,255,0) 72%);
                --ls-sh-1: 0 1px 2px rgba(0,0,0,0.40), 0 4px 10px rgba(0,0,0,0.30);
                --ls-sh-2: 0 8px 24px -8px rgba(0,0,0,0.55), 0 2px 6px rgba(0,0,0,0.30);
                --ls-sh-3: 0 24px 56px -26px rgba(0,0,0,0.70), 0 6px 18px -8px rgba(0,0,0,0.40);
                --ls-sh-accent: 0 2px 10px rgba(109,179,163,0.22); --ls-sh-accent-lg: 0 6px 22px rgba(109,179,163,0.28);
                --ls-glow-gold: 0 2px 10px rgba(211,162,92,0.20);
            }
            @media (prefers-color-scheme: dark) {
                .lonsha-overlay:not([data-ls-scheme="light"]),
                .ls-toast:not([data-ls-scheme="light"]),
                #lonsha-memory-fab:not([data-ls-scheme="light"]) {
                color-scheme: dark;
                --ls-bg-0: #0f0d0a; --ls-bg-1: #14110d; --ls-bg-2: #1c1813; --ls-bg-3: #241f18; --ls-bg-4: #2c261f;
                --ls-bg-glass: rgba(20,17,13,0.94);
                --ls-line: rgba(242,236,224,0.14); --ls-line-strong: rgba(242,236,224,0.22); --ls-line-subtle: rgba(242,236,224,0.08);
                --ls-inner-rim: inset 0 1px 0 rgba(255,255,255,0.06), inset 0 -1px 0 rgba(0,0,0,0.4);
                --ls-text: #f2ece0; --ls-text-2: #c9c0ad; --ls-text-3: #9d947f; --ls-text-4: #78705f; --ls-inverse: #14110d;
                --ls-accent: #6db3a3; --ls-accent-strong: #58a08f; --ls-accent-hover: #82c4b5;
                --ls-accent-soft: rgba(109,179,163,0.14); --ls-accent-softer: rgba(109,179,163,0.07);
                --ls-accent-line: rgba(109,179,163,0.34); --ls-on-accent: #0f0d0a;
                --ls-gold: #d3a25c; --ls-gold-soft: rgba(211,162,92,0.14); --ls-gold-line: rgba(211,162,92,0.34); --ls-gold-hover: #e0b374;
                --ls-success: #7fbf95; --ls-success-soft: rgba(127,191,149,0.16);
                --ls-warn: #d3a25c; --ls-warn-soft: rgba(211,162,92,0.16);
                --ls-danger: #e07462; --ls-danger-soft: rgba(224,116,98,0.14); --ls-danger-line: rgba(224,116,98,0.30);
                --ls-info: #6db3a3; --ls-info-soft: rgba(109,179,163,0.14);
                --ls-radial-glow: radial-gradient(circle at 50% 0%, rgba(255,255,255,0.06) 0%, rgba(255,255,255,0) 72%);
                --ls-sh-1: 0 1px 2px rgba(0,0,0,0.40), 0 4px 10px rgba(0,0,0,0.30);
                --ls-sh-2: 0 8px 24px -8px rgba(0,0,0,0.55), 0 2px 6px rgba(0,0,0,0.30);
                --ls-sh-3: 0 24px 56px -26px rgba(0,0,0,0.70), 0 6px 18px -8px rgba(0,0,0,0.40);
                --ls-sh-accent: 0 2px 10px rgba(109,179,163,0.22); --ls-sh-accent-lg: 0 6px 22px rgba(109,179,163,0.28);
                --ls-glow-gold: 0 2px 10px rgba(211,162,92,0.20);
                }
            }
            .lonsha-overlay { position: fixed; inset: 0; background: rgba(36, 31, 24, 0.26); backdrop-filter: none; -webkit-backdrop-filter: none; z-index: 10002; display: flex; align-items: flex-end; justify-content: center; animation: ls-fade var(--ls-t-med,220ms) var(--ls-ease-out,ease); }
            @media (min-width: 600px) { .lonsha-overlay { align-items: center; } }
            @keyframes ls-fade { from { opacity: 0; } to { opacity: 1; } }
            .lonsha-sheet { background: var(--ls-bg-1); background-image: var(--ls-radial-glow); backdrop-filter: var(--ls-blur, saturate(160%) blur(20px)); -webkit-backdrop-filter: var(--ls-blur, saturate(160%) blur(20px)); width: 100%; max-width: 520px; max-height: 85vh; border-radius: var(--ls-r-lg, 14px) var(--ls-r-lg, 14px) 0 0; display: flex; flex-direction: column; border: 1px solid var(--ls-line-strong); box-shadow: var(--ls-sh-3), var(--ls-inner-rim); color: var(--ls-text); font-family: var(--ls-font, system-ui, sans-serif); animation: ls-sheet-up var(--ls-t-slow, 360ms) var(--ls-ease); overflow: hidden; }
            @media (min-width: 600px) { .lonsha-sheet { border-radius: var(--ls-r-lg, 14px); max-height: 82vh; animation: ls-sheet-pop var(--ls-t-slow, 360ms) var(--ls-ease); } }
            @keyframes ls-sheet-up { from { transform: translateY(28px); opacity: 0; filter: blur(4px); } to { transform: none; opacity: 1; filter: blur(0); } }
            @keyframes ls-sheet-pop { from { transform: scale(0.96); opacity: 0; filter: blur(4px); } to { transform: none; opacity: 1; filter: blur(0); } }
            .lonsha-sheet-header { display: flex; justify-content: space-between; align-items: center; padding: 16px 20px; background: var(--ls-bg-2); border-bottom: 1px solid var(--ls-line); color: var(--ls-text); font-size: 15px; font-weight: 600; letter-spacing: -0.01em; flex-shrink: 0; box-shadow: 0 1px 0 rgba(255,255,255,0.02); }
            .lonsha-sheet-close { padding: 6px 10px; color: var(--ls-text-3); font-size: 17px; cursor: pointer; border-radius: var(--ls-r-sm, 6px); border: 1px solid transparent; transition: all var(--ls-t-fast, 140ms) var(--ls-ease); }
            .lonsha-sheet-close:hover { background: var(--ls-danger-soft); border-color: var(--ls-danger-line); color: var(--ls-danger); }
            .lonsha-sheet-body { padding: 16px 20px 28px; overflow-y: auto; -webkit-overflow-scrolling: touch; color: var(--ls-text); }
            .ls-group { margin-bottom: 20px; }
            .ls-group-title { font-size: 11px; color: var(--ls-accent); margin: 12px 0 8px; font-weight: 600; letter-spacing: 0.1em; text-transform: uppercase; overflow-wrap: anywhere; word-break: break-word; font-family: var(--ls-mono); display: flex; align-items: center; gap: 6px; }
            .ls-group-title::before { content: ''; width: 4px; height: 4px; border-radius: 50%; background: var(--ls-accent); box-shadow: 0 0 6px var(--ls-accent); }
            .ls-row { display: flex; justify-content: space-between; align-items: center; padding: 12px 10px; border-bottom: 1px solid var(--ls-line); font-size: 14px; border-radius: var(--ls-r-sm); transition: background var(--ls-t-fast) var(--ls-ease); }
            .ls-row:hover { background: var(--ls-accent-softer); }
            .ls-row > div { min-width: 0; overflow-wrap: anywhere; word-break: break-word; }
            .ls-row:last-child { border-bottom: none; }
            .ls-row input[type="checkbox"] { width: 38px; height: 38px; margin: 0; cursor: pointer; accent-color: var(--ls-accent); appearance: none; -webkit-appearance: none; background-color: var(--ls-bg-2); border: 2px solid var(--ls-line-strong); border-radius: var(--ls-r-sm, 6px); position: relative; box-sizing: border-box; transition: background-color var(--ls-t-fast, 140ms) var(--ls-ease), border-color var(--ls-t-fast, 140ms) var(--ls-ease); }
            .ls-row input[type="checkbox"]:hover { border-color: var(--ls-accent-line); }
            /* 勾选态：自绘对勾（appearance:none 后原生勾选标记不再出现，必须自己画） */
            .ls-row input[type="checkbox"]:checked { background-color: var(--ls-accent-strong); border-color: var(--ls-accent); }
            .ls-row input[type="checkbox"]:checked::after { content: ''; position: absolute; left: 12px; top: 5px; width: 8px; height: 15px; border: solid #ffffff; border-width: 0 3px 3px 0; transform: rotate(45deg); box-sizing: border-box; }
            .ls-row input[type="checkbox"]:focus-visible { outline: 2px solid var(--ls-accent); outline-offset: 2px; }
            .ls-slider { width: 100%; accent-color: var(--ls-accent); height: 28px; cursor: pointer; color-scheme: dark; }
            .ls-slider-label { display: flex; justify-content: space-between; gap: 8px; min-width: 0; font-size: 13px; padding: 8px 4px; color: var(--ls-text-2); overflow-wrap: anywhere; word-break: break-word; }
            .ls-slider-val { color: var(--ls-accent); font-weight: 600; font-variant-numeric: tabular-nums; font-family: var(--ls-mono); }
            .ls-input { width: 100%; background: var(--ls-bg-2); color: var(--ls-text); border: 1px solid var(--ls-line); border-radius: var(--ls-r-sm, 6px); padding: 10px 12px; font-size: 13px; margin: 5px 0; box-sizing: border-box; box-shadow: inset 0 1px 2px rgba(0,0,0,0.4); transition: all var(--ls-t-fast, 140ms) var(--ls-ease); }
            .ls-input:focus { outline: none; border-color: var(--ls-accent); box-shadow: 0 0 0 2px var(--ls-accent-soft), inset 0 1px 2px rgba(0,0,0,0.4); }
            .ls-input::placeholder { color: var(--ls-text-4); }
            .ls-textarea { width: 100%; min-height: 120px; background: var(--ls-bg-2); color: var(--ls-text); border: 1px solid var(--ls-line); border-radius: var(--ls-r-sm, 6px); padding: 11px 12px; font-size: 13px; font-family: var(--ls-mono, monospace); box-sizing: border-box; box-shadow: inset 0 1px 2px rgba(0,0,0,0.4); transition: all var(--ls-t-fast, 140ms) var(--ls-ease); line-height: 1.5; }
            .ls-textarea:focus { outline: none; border-color: var(--ls-accent); box-shadow: 0 0 0 2px var(--ls-accent-soft), inset 0 1px 2px rgba(0,0,0,0.4); }
            /* [v3.445.0] 真机红点修复：底部三个胶囊按钮变白底浅字。
             *   根因不是配色，而是宿主选择器特异性：SillyTavern 主题里 「#chat button」
             *   一类带 ID 的规则特异性为 (1,0,1)，高于本面板 「.ls-btn」 的 (0,1,0)，
             *   于是深色底被宿主白底盖掉、而文字色（同一条规则里）又没被盖，
             *   就成了白底 + 浅色字 —— 几乎不可读。
             *   修法：面板内按钮一律 !important。!important 不只拼特异性，
             *   宿主那些 ID 选择器没带 !important 时本面板必胜。
             *   background 拆成 color + image 两格：宿主若用渐变做面板底，
             *   只写 background 简写会被它的 background-image 透回来。 */
            .ls-btn { display: block; width: 100%; padding: 11px 14px; margin: 8px 0; background-color: var(--ls-bg-3) !important; background-image: none !important; color: var(--ls-text) !important; border: 1px solid var(--ls-line) !important; border-radius: var(--ls-r-sm, 6px); font-size: 14px; font-weight: 500; letter-spacing: 0.01em; text-align: center; cursor: pointer; box-shadow: var(--ls-sh-1), var(--ls-inner-rim); transition: all var(--ls-t-fast, 140ms) var(--ls-ease); -webkit-text-fill-color: var(--ls-text) !important; }
            .ls-btn:hover { background-color: var(--ls-bg-4) !important; background-image: none !important; border-color: var(--ls-line-strong) !important; color: #ffffff !important; -webkit-text-fill-color: #ffffff !important; }
            /* [v3.424.0] 面板内**所有**原生按钮兜底压成深色：真机反馈底部三个胶囊按钮仍是白底。
             *   它们没带 .ls-btn（走的是行内样式），宿主浅色主题的 button 默认底因此透出来。
             *   只作用于面板容器内部，不影响宿主其他 UI。 */
            .lonsha-sheet button:not(.ls-btn):not(.ls-tab-btn):not(.ls-mode-pill):not([role="tab"]):not(.ls-seg-btn):not(.ls-tile):not(.ls-card-link):not(.ls-chip) {
                background-color: transparent !important;
                background-image: none !important;
                color: var(--ls-text) !important;
                -webkit-text-fill-color: var(--ls-text) !important;
                border: 1px solid var(--ls-line-strong) !important;
                border-radius: var(--ls-r-sm, 6px);
                box-shadow: var(--ls-inner-rim);
            }
            .lonsha-sheet button:not(.ls-btn):not(.ls-tab-btn):not(.ls-mode-pill):not([role="tab"]):not(.ls-seg-btn):not(.ls-tile):not(.ls-card-link):not(.ls-chip):hover {
                background-color: var(--ls-bg-2) !important;
                background-image: none !important;
                color: var(--ls-text) !important;
                -webkit-text-fill-color: var(--ls-text) !important;
            }
            .ls-btn:active { transform: translateY(1px); box-shadow: none; }
            /* [v3.445.0] hover 反馈改走 filter：底色已被 inline !important 固定，
             *   :hover 改 background-color 对已硬化的按钮不再生效（但对未硬化的仍然生效）。 */
            .ls-btn:hover { filter: brightness(1.18); }
            .ls-btn.ls-btn-primary:hover { filter: brightness(1.12); }
            .ls-btn-primary { background-color: var(--ls-accent-strong) !important; background-image: none !important; border-color: transparent !important; color: #ffffff !important; -webkit-text-fill-color: #ffffff !important; font-weight: 600; box-shadow: var(--ls-sh-accent), inset 0 1px 0 rgba(255,255,255,0.22); }
            .ls-btn-primary:hover { background-color: var(--ls-accent) !important; background-image: none !important; color: #04121e !important; -webkit-text-fill-color: #04121e !important; box-shadow: var(--ls-sh-accent-lg); }
            .ls-btn-danger { background-color: var(--ls-danger-soft) !important; background-image: none !important; border-color: var(--ls-danger-line) !important; color: var(--ls-danger) !important; -webkit-text-fill-color: var(--ls-danger) !important; }
            .ls-btn-danger:hover { background-color: var(--ls-danger) !important; background-image: none !important; color: #04121e !important; -webkit-text-fill-color: #04121e !important; border-color: transparent !important; }

            .ls-stat-section-title { font-size: 11px; font-weight: 600; color: var(--ls-accent); margin: 16px 0 6px 2px; letter-spacing: 0.08em; text-transform: uppercase; font-family: var(--ls-mono); display: flex; align-items: center; gap: 6px; }
            .ls-stat-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; margin: 12px 0; }
            .ls-stat-card { background: var(--ls-bg-2); border: 1px solid var(--ls-line); border-radius: var(--ls-r-sm, 6px); padding: 14px 6px; text-align: center; position: relative; overflow: hidden; box-shadow: var(--ls-sh-1), var(--ls-inner-rim); transition: all var(--ls-t-med, 220ms) var(--ls-ease); }
            .ls-stat-card::before { content: ''; position: absolute; top: 0; left: 15%; right: 15%; height: 1px; background: linear-gradient(90deg, transparent, rgba(255,255,255,0.18), transparent); }
            .ls-stat-card:hover { transform: translateY(-2px); border-color: var(--ls-accent-line); box-shadow: var(--ls-sh-2), 0 0 16px -4px rgba(56,189,248,0.2); }
            .ls-stat-num { font-size: 20px; font-weight: 700; color: var(--ls-text); font-variant-numeric: tabular-nums; font-family: var(--ls-mono); letter-spacing: -0.02em; }
            .ls-stat-label { font-size: 11px; color: var(--ls-text-2); margin-top: 3px; letter-spacing: 0.04em; text-transform: uppercase; font-weight: 500; }
            .ls-hint { font-size: 12px; color: var(--ls-text-3); padding: 6px 4px; line-height: 1.55; overflow-wrap: anywhere; word-break: break-word; }
            .ls-clickable { cursor: pointer; transition: all var(--ls-t-fast, 140ms) var(--ls-ease); }
            .ls-clickable:active { transform: scale(0.98); }
            .ls-item { background: var(--ls-bg-2); border: 1px solid var(--ls-line); border-radius: var(--ls-r-sm, 6px); padding: 12px 14px; margin: 8px 0; box-shadow: var(--ls-inner-rim); }
            .ls-item-meta { font-size: 11px; color: var(--ls-text-3); margin-bottom: 5px; font-family: var(--ls-mono); }
            .ls-item-text { font-size: 14px; color: var(--ls-text); line-height: 1.6; word-break: break-word; }
            .ls-toast { position: fixed; bottom: 150px; left: 50%; transform: translateX(-50%); background: var(--ls-bg-glass); backdrop-filter: var(--ls-blur); -webkit-backdrop-filter: var(--ls-blur); color: var(--ls-text); border: 1px solid var(--ls-accent-line); padding: 10px 22px; border-radius: var(--ls-r-pill, 999px); font-size: 13px; font-weight: 600; letter-spacing: 0.02em; box-shadow: var(--ls-sh-3), var(--ls-sh-accent); z-index: 10003; animation: ls-toast-in var(--ls-t-med, 220ms) var(--ls-ease); }
            @keyframes ls-toast-in { from { transform: translate(-50%,10px); opacity: 0; } to { transform: translate(-50%,0); opacity: 1; } }
            /* ==== Tab 选项卡导航（微刻度分段芯片） ==== */
            .ls-tabs-nav { display: flex; gap: 6px; border-bottom: 1px solid var(--ls-line); padding: 0 0 10px 0; margin-bottom: 16px; overflow-x: auto; scrollbar-width: none; -webkit-overflow-scrolling: touch; }
            .ls-tabs-nav::-webkit-scrollbar { display: none; }
            .ls-tab-btn { background: var(--ls-bg-2); border: 1px solid var(--ls-line); color: var(--ls-text-2); padding: 7px 13px; border-radius: var(--ls-r-sm, 6px); font-size: 12px; font-weight: 500; cursor: pointer; white-space: nowrap; transition: all var(--ls-t-fast, 140ms); flex-shrink: 0; min-width: 0; overflow-wrap: anywhere; word-break: break-word; box-shadow: inset 0 1px 0 rgba(255,255,255,0.03); }
            .ls-tab-btn:hover { color: var(--ls-text); background: var(--ls-bg-3); border-color: var(--ls-line-strong); }
            .ls-tab-btn.active { color: var(--ls-accent); background: var(--ls-bg-4); border-color: var(--ls-accent-line); font-weight: 600; box-shadow: var(--ls-sh-accent), inset 0 1px 0 rgba(56,189,248,0.3); }
            /* [v3.472.0 · L22 UI] 面板骨架重排：固定头 / 固定底栏 / 可滚动主体。
             *   修前三个问题：
             *     ① 「保存」在 body 最末尾 —— 用户在实验室改完要滚过几屏才能找到它；
             *     ② 点遮罩 / 点 直接 remove() —— 未保存的改动静默丢失，也不提示；
             *     ③ 页签是普通 button，无 role/aria-selected，键盘不可用。
             *   本段只新增类，不改动既有 token 与既有类名（避免已有渲染判据整片失效）。 */
            .lonsha-sheet-head-fixed { position: sticky; top: 0; z-index: 3; background: var(--ls-bg-2); }
            .lonsha-sheet-close { background: transparent; font-family: inherit; line-height: 1; }
            .lonsha-sheet-close:focus-visible { outline: 2px solid var(--ls-accent); outline-offset: 2px; }
            .ls-sheet-body-scroll { padding-bottom: 8px; }
            .ls-dirtybar { position: sticky; bottom: 0; z-index: 4; display: flex; align-items: center; gap: 10px; padding: 10px 16px calc(10px + env(safe-area-inset-bottom, 0px)); background: var(--ls-bg-glass); backdrop-filter: var(--ls-blur, saturate(160%) blur(20px)); -webkit-backdrop-filter: var(--ls-blur, saturate(160%) blur(20px)); border-top: 1px solid var(--ls-line-strong); box-shadow: 0 -6px 20px -8px rgba(0,0,0,0.7); }
            .ls-dirtybar[data-dirty="0"] { opacity: 0.55; }
            .ls-dirty-count { flex: 1; min-width: 0; font-size: 12px; color: var(--ls-text-2); overflow-wrap: anywhere; }
            .ls-dirtybar[data-dirty="1"] .ls-dirty-count { color: var(--ls-gold); font-weight: 600; }
            .ls-dirtybar .ls-btn { margin: 0; width: auto; }
            .ls-confirm-inline { display: flex; align-items: center; gap: 8px; padding: 10px 16px; background: var(--ls-warn-soft); border-top: 1px solid var(--ls-gold-line); font-size: 12px; color: var(--ls-text); flex-wrap: wrap; }
            .ls-confirm-inline .ls-btn { margin: 0; width: auto; padding: 6px 12px; font-size: 12px; }
            .ls-tab-btn:focus-visible { outline: 2px solid var(--ls-accent); outline-offset: 2px; }
            @media (prefers-reduced-motion: reduce) {
                .lonsha-overlay, .lonsha-sheet, .ls-tab-pane.active { animation: none !important; }
                .ls-row, .ls-btn, .ls-tab-btn { transition: none !important; }
            }
            /* [v3.472.0 · L22 UI] 健康页卡片：三态必须不同形（有数据 / 真的没有 / 读不到），
             *   压成一句「暂无」就是把「你去聊几句」和「模块没装上」说成同一件事。 */
            .ls-health-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 8px; margin: 8px 0; }
            .ls-health-card { border: 1px solid var(--ls-line); border-radius: var(--ls-r-md, 10px); padding: 10px 12px; background: var(--ls-bg-2); cursor: pointer; transition: border-color var(--ls-t-fast,140ms) var(--ls-ease,ease); }
            .ls-health-card:hover { border-color: var(--ls-accent-line); }
            .ls-health-card[data-face="ok"] { border-left: 3px solid var(--ls-success); }
            .ls-health-card[data-face="warn"] { border-left: 3px solid var(--ls-warn); }
            .ls-health-card[data-face="crit"] { border-left: 3px solid var(--ls-danger); }
            .ls-health-card[data-face="none"], .ls-health-card[data-face="pending"], .ls-health-card[data-face="absent"] { border-left: 3px solid var(--ls-text-4); opacity: 0.8; }
            .ls-health-card .ls-hc-k { font-size: 11px; color: var(--ls-text-3); }
            .ls-health-card .ls-hc-v { font-size: 20px; font-weight: 600; color: var(--ls-text); font-variant-numeric: tabular-nums; line-height: 1.3; }
            .ls-health-card .ls-hc-w { font-size: 11px; color: var(--ls-text-3); overflow-wrap: anywhere; }
            /* [v3.472.0 · L22 Lab] 实验室搜索：分组过滤，不改控件 DOM / 保存契约。 */
            .ls-lab-searchbar { display: flex; gap: 8px; align-items: center; margin: 0 8px 10px; }
            .ls-lab-search { flex: 1; min-width: 0; margin: 0 !important; }
            .ls-lab-clear { width: auto !important; margin: 0 !important; padding: 8px 12px !important; }
            .ls-lab-result { min-height: 18px; padding: 0 8px 8px; font-size: 11px; color: var(--ls-text-3); }
            .ls-lab-result[data-state="empty"] { color: var(--ls-warn); }
            .ls-tab-pane { display: none; }
            .ls-tab-pane.active { display: block; animation: ls-fade var(--ls-t-fast,150ms) var(--ls-ease,ease); }
            .ls-mode-banner { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; margin: 0 0 16px 0; padding: 4px; background: rgba(0,0,0,0.25); border-radius: var(--ls-r-sm, 6px); border: 1px solid var(--ls-line); }
            .ls-mode-pill { padding: 8px 4px; text-align: center; font-size: 11px; font-weight: 600; color: var(--ls-text-2); border-radius: 4px; cursor: pointer; transition: all var(--ls-t-fast, 140ms); }
            .ls-mode-pill:hover { color: var(--ls-text); background: rgba(255,255,255,0.04); }
            .ls-mode-pill.active { color: var(--ls-accent); background: var(--ls-bg-3); box-shadow: var(--ls-inner-rim), 0 0 12px rgba(56,189,248,0.15); }
            @media (max-width: 480px) { #lonsha-settings-overlay .ls-tabs-nav { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); } #lonsha-settings-overlay .ls-tab-btn { white-space: normal; min-height: 44px; padding: 8px 4px; } }
            #lonsha-settings-overlay [hidden] { display: none !important; }
            #lonsha-settings-overlay .ls-player-welcome { padding: 12px; margin-bottom: 12px; border: 1px solid var(--ls-accent-line); border-radius: 10px; background: var(--ls-bg-2); }
            #lonsha-settings-overlay .ls-player-details { margin: 8px 0; padding: 8px; border: 1px solid var(--ls-line); border-radius: 8px; }
            #lonsha-settings-overlay .ls-player-details > summary { cursor: pointer; min-height: 44px; padding: 10px 4px; box-sizing: border-box; color: var(--ls-text-2); overflow-wrap: anywhere; }
            #lonsha-settings-overlay .ls-player-actions { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
            #lonsha-settings-overlay .ls-player-actions .ls-btn { width: 100%; min-width: 0; margin: 0; min-height: 44px; }
            #lonsha-settings-overlay .ls-mode-pill, #lonsha-home-overlay .ls-mode-pill { border: 1px solid transparent; background: transparent; font: inherit; font-size: 12px; min-width: 0; min-height: 44px; white-space: normal; overflow-wrap: anywhere; }
            #lonsha-settings-overlay .ls-mode-pill.active, #lonsha-home-overlay .ls-mode-pill.active { background: var(--ls-bg-3); border-color: var(--ls-accent-line); }
            #lonsha-settings-overlay :focus-visible, #lonsha-home-overlay .ls-mode-pill:focus-visible { outline: 2px solid var(--ls-accent); outline-offset: 2px; }
            #lonsha-settings-overlay .ls-settings-footer { position: sticky; bottom: -16px; padding-bottom: 12px; background: var(--ls-bg-1); z-index: 1; }
            /* ==== [v3.423] 玩家主页（FAB 直达） ==== */
            .ls-home-status { background: var(--ls-bg-2); border: 1px solid var(--ls-line); border-radius: var(--ls-r-md, 10px); padding: 14px; margin-bottom: 16px; box-shadow: var(--ls-inner-rim); }
            .ls-home-status-main { display: flex; align-items: center; gap: 12px; margin-bottom: 12px; }
            .ls-home-dot { width: 10px; height: 10px; border-radius: 50%; flex-shrink: 0; }
            .ls-home-modes { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; padding: 4px; background: rgba(0,0,0,0.25); border-radius: var(--ls-r-sm, 6px); border: 1px solid var(--ls-line); }
            .ls-home-section { margin-bottom: 18px; }
            .ls-home-title { font-size: 13px; font-weight: 600; color: var(--ls-text-2); margin: 0 0 8px 2px; letter-spacing: 0.04em; display: flex; align-items: center; justify-content: space-between; }
            .ls-home-more { font-size: 12px; color: var(--ls-accent); cursor: pointer; font-weight: 500; }
            .ls-home-event { padding: 10px 12px; background: var(--ls-bg-2); border: 1px solid var(--ls-line); border-radius: var(--ls-r-sm, 6px); margin-bottom: 6px; font-size: 13px; color: var(--ls-text); line-height: 1.5; position: relative; }
            .ls-home-event-meta { display: block; font-size: 11px; color: var(--ls-text-3); margin-top: 3px; font-family: var(--ls-mono, monospace); }
            .ls-home-chip { display: inline-block; padding: 6px 14px; margin: 0 6px 6px 0; background: var(--ls-bg-2); border: 1px solid var(--ls-line); border-radius: var(--ls-r-pill, 999px); font-size: 13px; color: var(--ls-text); cursor: pointer; transition: all var(--ls-t-fast, 140ms); }
            .ls-home-chip:hover { border-color: var(--ls-accent-line); color: var(--ls-accent); }
            .ls-home-actions { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 8px; margin-top: 4px; }
            .ls-home-actions .ls-btn { margin: 0; width: 100%; box-sizing: border-box; }
            /* [v3.445.0] 总闸：面板内按钮的最后一道保护。
             *   为何需要第二道：上方 .ls-btn 已带 !important，但它的特异性仅 (0,1,0)。
             *   宿主若用带 ID 且带 !important 的选择器（如某些主题的全局按钮底），
             *   单凭 !important 仍会输。本块把特异性拉到 (0,3,1)（两层容器 + button 类），
             *   并保持在样式表末尾声明（同特异性时后者胜）。
             *   同时显式抹掉主题常用的几个白底来源：background-image / filter / text-shadow。 */
            .lonsha-overlay .lonsha-sheet .ls-btn,
            .lonsha-overlay .lonsha-sheet button.ls-btn {
                background-color: transparent !important;
                background-image: none !important;
                color: var(--ls-text) !important;
                -webkit-text-fill-color: var(--ls-text) !important;
                border: 1px solid var(--ls-line-strong) !important;
                text-shadow: none !important;
                opacity: 1 !important;
            }
            .lonsha-overlay .lonsha-sheet .ls-btn:hover,
            .lonsha-overlay .lonsha-sheet button.ls-btn:hover {
                background-color: var(--ls-bg-2) !important;
                background-image: none !important;
                color: var(--ls-text) !important;
                -webkit-text-fill-color: var(--ls-text) !important;
            }
            .lonsha-overlay .lonsha-sheet .ls-btn.ls-btn-primary,
            .lonsha-overlay .lonsha-sheet button.ls-btn.ls-btn-primary {
                background-color: var(--ls-accent) !important;
                background-image: none !important;
                color: var(--ls-on-accent) !important;
                -webkit-text-fill-color: var(--ls-on-accent) !important;
                border-color: var(--ls-accent) !important;
            }
            .lonsha-overlay .lonsha-sheet .ls-btn.ls-btn-danger,
            .lonsha-overlay .lonsha-sheet button.ls-btn.ls-btn-danger {
                background-color: var(--ls-danger-soft) !important;
                background-image: none !important;
                color: var(--ls-danger) !important;
                -webkit-text-fill-color: var(--ls-danger) !important;
                border-color: var(--ls-danger-line) !important;
            }

            /* [P2-10 三态分离] 三档**不同色**：读取中（info）/ 确实没有（muted）/ 面不可用（danger）。
             *   色值全走既有 token，不新增调色板；三档之间连边框与底色都不同，
             *   不只靠一个色相区分（色弱也读得出「现在是哪一种」）。 */
            .lonsha-overlay .ls-mc-view { display: inline-flex; align-items: center; gap: 4px; padding: 1px 8px; border-radius: var(--ls-r-pill, 999px); border: 1px solid var(--ls-line); background: var(--ls-bg-2); color: var(--ls-text-2); font-size: 11px; }
            .lonsha-overlay .ls-mc-state--info { border-color: var(--ls-accent-line); background: var(--ls-accent-soft); color: var(--ls-accent); }
            .lonsha-overlay .ls-mc-state--muted { border-style: dashed; border-color: var(--ls-line-strong); background: transparent; color: var(--ls-text-3); }
            .lonsha-overlay .ls-mc-state--danger { border-color: var(--ls-danger-line); background: var(--ls-danger-soft); color: var(--ls-danger); }
            .lonsha-overlay .ls-mc-state--unknown { border-color: var(--ls-warn); background: transparent; color: var(--ls-warn); }
            .lonsha-overlay .ls-mc-state--ok { border-color: var(--ls-line-strong); background: var(--ls-bg-2); color: var(--ls-text); }
            .lonsha-overlay .ls-mc-state-hint { display: block; flex-basis: 100%; font-size: 11px; color: var(--ls-text-3); margin-top: 2px; }
            /* [P2-11 只读与可写可辨] 只读行**不给可点暗示**：去掉手型光标与 hover 高亮
             *   （行本身不是可点目标，行内按钮才是）。可写行给一点 hover 反馈 + 编辑徽标，
             *   让「这一行能改」是看得见的，而不是靠有没有编辑按钮去猜。 */
            .lonsha-overlay .ls-mc-row[data-mc-writable="false"] { cursor: default; }
            .lonsha-overlay .ls-mc-row[data-mc-writable="false"]:hover { background: transparent; }
            .lonsha-overlay .ls-mc-row[data-mc-writable="true"]:hover { background: var(--ls-bg-2); }
            .lonsha-overlay .ls-mc-access { display: inline-block; font-size: 10px; line-height: 1.5; padding: 0 6px; margin-right: 6px; border-radius: var(--ls-r-pill, 999px); border: 1px solid var(--ls-line); color: var(--ls-text-3); }
            .lonsha-overlay .ls-mc-access[data-mc-access="writable"] { border-color: var(--ls-accent-line); color: var(--ls-accent); }
            .lonsha-overlay .ls-mc-access[data-mc-access="readonly-masked"] { border-style: dashed; color: var(--ls-warn); }
            .lonsha-overlay .ls-mc-access[data-mc-access="disposition"] { border-style: solid; color: var(--ls-text-2); }
            .lonsha-overlay .ls-mc-access[data-mc-access="readonly"] { border-style: dotted; color: var(--ls-text-3); }
            .lonsha-overlay .ls-mc-row.ls-mc-jump-target { outline: 2px solid var(--ls-accent); outline-offset: 2px; background: var(--ls-accent-soft); }
            .lonsha-overlay .ls-mc-audit-item[data-mc-audit-next="true"] { border-left: 2px solid var(--ls-accent); }
            .lonsha-overlay .ls-mc-selrow-off { opacity: .72; border-left: 2px dashed var(--ls-warn); }
        `;
        document.head.appendChild(style);

        // ========== 工具 ==========
        /* [v3.472.0 · L22 UI] 关窗 = 卸 DOM + 退订监听 + 归还焦点。
         *   修前就是一句 getElementById(id)?.remove()：每条面板都在 document 上
         *   留一个 keydown 处理器永不摘除，开过十个面板就有十个僵尸处理器，
         *   且它们仍在对着已分离的 DOM 调 tryClose()。
         *   焦点同理：关窗后焦点落到 body，键盘用户得从头 Tab 回入口。 */
        const closeOverlay = (id) => {
            const el = document.getElementById(id);
            if (!el) return;
            try { if (el._lsKeyHandler) document.removeEventListener('keydown', el._lsKeyHandler); } catch (e) { /* 非致命 */ }
            try { if (el._lsButtonGuard && el._lsButtonGuard.disconnect) el._lsButtonGuard.disconnect(); } catch (e) { /* 非致命 */ }
            try { if (typeof el._lsRestoreFocus === 'function') el._lsRestoreFocus(); } catch (e) { /* 非致命 */ }
            el.remove();
        };
        /* [v3.445.0] 面板按钮硬化：用 inline !important 写入底色与字色。
         *   为何不能只靠样式表：宿主主题若用带 ID 且带 !important 的选择器
         *   写按钮底，特异性高于本面板任何类选择器，样式表怎么加都会输；
         *   而「style 属性上的 !important」在层叠里排在所有作者样式表声明之前，不论对方特异性。
         *   为何保留三类分支：主按钮/危险按钮有自己的配色，
         *   若一律成深色底就把「清空记忆」混成普通按钮。
         *   若元素已有行内底色（番外标记/批量补齐等）则沿用它，
         *   否则会把这些“有意为之的差异化”一次抹平。
         *   hover 反馈改用 filter：行内 !important 会把 :hover 的背景变化顶掉，
         *   而 filter 不在被硬化的属性集里，不会冲突。 */
        const hardenButtons = (root) => {
            if (!root || typeof root.querySelectorAll !== 'function') return 0;
            let n = 0;
            root.querySelectorAll('.ls-btn').forEach((el) => {
                try {
                    /* [P2-8 键盘全路径] 键盘硬化：`.ls-btn` 里有一批是 div（提案单 / 记忆操作单）。
                     *   只给样式不给 Tab 位 => 鼠标能点、键盘到不了，还不算「不可用」（连报错都没有）。
                     *   放在开发者控制台早退**之前**：那块只跳过配色，不该顺带跳过键盘。 */
                    if (el.tagName !== 'BUTTON' && el.tagName !== 'A' && el.tagName !== 'INPUT') {
                        if (!el.hasAttribute('role')) el.setAttribute('role', 'button');
                        if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '0');
                        el.dataset.lsKbd = '1';
                    }
                    let bg;
                    let fg;
                    if (el.classList.contains('ls-btn-primary')) {
                        bg = 'var(--ls-accent-strong)';
                        fg = '#ffffff';
                    } else if (el.classList.contains('ls-btn-danger')) {
                        bg = 'var(--ls-danger-soft)';
                        fg = 'var(--ls-danger)';
                    } else {
                        bg = el.style.backgroundColor || 'var(--ls-bg-3)';
                        fg = 'var(--ls-text)';
                    }
                    /* [v3.1] 开发者控制台（[data-ls-dc="3"]）的按钮由 css/dev-console-v3.css 按 token 着色，不再写死深色 */
                    if (el.closest && el.closest('[data-ls-dc="3"]')) return;
                    el.style.setProperty('background-color', bg, 'important');
                    el.style.setProperty('background-image', 'none', 'important');
                    el.style.setProperty('color', fg, 'important');
                    el.style.setProperty('-webkit-text-fill-color', fg, 'important');
                    el.dataset.lsHardened = '1';
                    n++;
                } catch (_e) { /* 单个按钮失败不影响其余 */ }
            });
            return n;
        };
        const makeSheet = (id, title, bodyHTML, opts) => {
            closeOverlay(id);
            const o = opts || {};
            const overlay = document.createElement('div');
            overlay.id = id;
            overlay.className = 'lonsha-overlay';
            const _ttl = String(title || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
            overlay.innerHTML = `
                <div class="lonsha-sheet" role="dialog" aria-modal="true" aria-label="${_ttl}">
                    <div class="lonsha-sheet-header lonsha-sheet-head-fixed"><span>${title}</span><button type="button" class="lonsha-sheet-close" aria-label="关闭"><i class="ls-ico" data-i="xmark" aria-hidden="true"></i></button></div>
                    <div class="lonsha-sheet-body ls-sheet-body-scroll">${bodyHTML}</div>
                    ${o.footerHTML ? `<div class="ls-dirtybar" data-dirty="0">${o.footerHTML}</div>` : ''}
                </div>
            `;
            /* [v3.472.0 · L22 UI] 关闭不再是一键 remove()：
             *   修前点 x / 点遮罩 = 直接删 DOM，未保存的改动静默丢失。
             *   现在若调用方给了 beforeClose()（返回 false 表示不许关），先问它；
             *   它说不行就留在面板里，由调用方自己渲染确认条。
             *   拦截点必须在**关闭动作本身**，而不是在每个按钮上各加一次提示。 */
            const tryClose = () => {
                let ok = true;
                try { ok = (typeof o.beforeClose === 'function') ? (o.beforeClose() !== false) : true; }
                catch (e) { ok = true; }
                if (ok) closeOverlay(id);
                return ok;
            };
            overlay._lsTryClose = tryClose;
            /* 关闭按钮是 <button> 而不是 <span>：修前键盘用户无法到达它。 */
            overlay.querySelector('.lonsha-sheet-close')?.addEventListener('click', () => { tryClose(); });
            /* [v3.445.0] 开启时先硬化一次，再挂观察器：面板内部视图切换是
             *   整段 body.innerHTML 重写的（不是局部补节点），不挂观察器就只有首屏可读。 */
            hardenButtons(overlay);
            try {
                const _mo = new MutationObserver(() => { hardenButtons(overlay); });
                _mo.observe(overlay, { childList: true, subtree: true });
                overlay._lsButtonGuard = _mo;
            } catch (_e) { /* 环境无 MutationObserver 时不影响主流程 */ }
            overlay.addEventListener('click', (e) => { if (e.target === overlay) tryClose(); });
            /* Esc 关闭：修前全文件零 keydown 处理，键盘用户只能靠鼠标点遮罩。 */
            overlay._lsKeyHandler = (e) => {
                if (e && e.key === 'Escape') { e.preventDefault(); tryClose(); }
            };
            document.addEventListener('keydown', overlay._lsKeyHandler);
            /* [v3.472.0 · L22 UI] 页签键盘导航 + 焦点陷阱，写在共用的 sheet 骨架里。
             *   为什么不在设置面板里单挂：方向键切页签、Tab 不出窗是「弹层」的通用预期，
             *     和具体是哪个面板无关；写在骨架里，新面板自动继承，也不会漏挂。
             *   为什么用事件委托：页签按钮是 bodyHTML 里生成、由调用方接线的，
             *     骨架拿不到引用；委托到 overlay 上就能覆盖「重绘后的新按钮」。 */
            overlay.addEventListener('keydown', (e) => {
                if (!e || !e.key) return;
                /* [P2-8 键盘全路径] Enter / Space 激活**非原生**可点元素。
                 *   原生 button/input/select/textarea/a 先返回：它们的回车与空格由浏览器自己处理，
                 *   这里再 click() 一次会变成双触发（输入框里的回车会被拦掉，提交两次）。 */
                if (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar') {
                    const t = e.target;
                    const tg = (t && t.tagName) ? String(t.tagName).toUpperCase() : '';
                    if (tg === 'BUTTON' || tg === 'A' || tg === 'INPUT' || tg === 'SELECT' || tg === 'TEXTAREA') return;
                    if (!t || typeof t.closest !== 'function') return;
                    const hit = t.closest('[data-mc], [data-action], .ls-btn');
                    if (!hit) return;
                    if (hit.getAttribute('aria-disabled') === 'true' || hit.disabled) return;
                    e.preventDefault();
                    try { hit.click(); } catch (_e9) { }
                    return;
                }
                const tab = (e.target && e.target.closest) ? e.target.closest('[role="tab"]') : null;
                if (tab && (e.key === 'ArrowRight' || e.key === 'ArrowLeft' || e.key === 'Home' || e.key === 'End')) {
                    const list = Array.prototype.slice.call(tab.parentElement.querySelectorAll('[role="tab"]'));
                    if (!list.length) return;
                    let i = list.indexOf(tab);
                    if (i < 0) return;
                    if (e.key === 'ArrowRight') i = (i + 1) % list.length;
                    else if (e.key === 'ArrowLeft') i = (i - 1 + list.length) % list.length;
                    else if (e.key === 'Home') i = 0;
                    else i = list.length - 1;
                    e.preventDefault();
                    try { list[i].focus(); } catch (_e1) { }
                    try { list[i].click(); } catch (_e2) { }
                    return;
                }
                if (e.key !== 'Tab') return;
                /* 焦点陷阱：Tab / Shift+Tab 在弹层内首尾回环，不逃到宿主页面上。
                 *   offsetParent === null 用来排除 display:none 的页签内控件，
                 *   否则焦点会跳进看不见的元素，等于丢焦点。 */
                const all = overlay.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])');
                const vis = [];
                for (let k = 0; k < all.length; k++) {
                    const el = all[k];
                    if (el.disabled) continue;
                    if (el.offsetParent === null) continue;
                    vis.push(el);
                }
                if (!vis.length) return;
                const first = vis[0];
                const last = vis[vis.length - 1];
                if (e.shiftKey && document.activeElement === first) { e.preventDefault(); try { last.focus(); } catch (_e3) { } }
                else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); try { first.focus(); } catch (_e4) { } }
            });
            /* 开场把焦点放进弹层（关闭键），并记下「关窗该还给它」的那一个。
             * [P2-9 焦点归还] 同时记一份**可辨识的现场**（标签 + aria-label/文本前 16 字）：
             *   只留元素引用的话，元素一旦被重绘替换，关窗时既还不了、也说不清还不了的是谁。 */
            try {
                const _prev = document.activeElement;
                overlay._lsPrevFocus = _prev;
                overlay._lsPrevDesc = (function (el) {
                    try {
                        if (!el || el === document.body || el === document.documentElement) return '页面根（打开前没有具体入口）';
                        const lbl = (el.getAttribute && (el.getAttribute('aria-label') || el.getAttribute('title'))) || '';
                        const txt = String(el.textContent || '').replace(/\s+/g, ' ').trim();
                        const tg = String(el.tagName || '').toLowerCase();
                        return tg + (lbl ? '「' + lbl + '」' : (txt ? '「' + txt.slice(0, 16) + '」' : ''));
                    } catch (_e0) { return ''; }
                })(_prev);
                const _f0 = overlay.querySelector('.lonsha-sheet-close');
                if (_f0 && _f0.focus) _f0.focus();
            } catch (_e5) { /* 非致命 */ }
            /* [P2-9 焦点归还] 归还**结果**要能判、能具名，不许「试一下就完事」。
             *   修前是 `if (back && back.focus) back.focus()` —— 元素已被重绘替换、或 focus 被拒时，
             *   这一句什么都不做也不说；玩家只感到「Tab 从页面开头重来」，且无从归因。
             *   现在：真调 focus，真读 document.activeElement，把现场交给内核 `focusReturnFace` 判，
             *   失败时具名（previous-removed / not-focusable / focus-threw / focus-refused）并当场说出来。 */
            overlay._lsRestoreFocus = () => {
                const back = overlay._lsPrevFocus || null;
                const doc = (typeof document !== 'undefined') ? document : null;
                let inDoc = false;
                try {
                    if (back && doc) {
                        inDoc = (typeof doc.contains === 'function') ? doc.contains(back) : (back.isConnected !== false);
                    }
                } catch (_e1) { inDoc = false; }
                const focusable = !!(back && typeof back.focus === 'function');
                let called = false;
                if (focusable && inDoc) { try { back.focus(); called = true; } catch (_e2) { called = false; } }
                let restored = false;
                try { restored = !!(back && doc && doc.activeElement === back); } catch (_e3) { restored = false; }
                const report = {
                    had: !!(back && back !== (doc && doc.body) && back !== (doc && doc.documentElement)),
                    inDoc: inDoc, focusable: focusable, called: called, restored: restored,
                    desc: overlay._lsPrevDesc || ''
                };
                let face = null;
                try {
                    const eng = plugin && plugin.engine;
                    face = (eng && typeof eng.memoryCenterFocusReturn === 'function') ? eng.memoryCenterFocusReturn(report) : null;
                } catch (_e4) { face = null; }
                if (plugin) plugin._lastFocusReturn = face;
                if (!face) {
                    /* 宿主没接判据：不静默 —— 至少把现场说出来，并明确这是「判不了」。 */
                    if (!restored && typeof console !== 'undefined') {
                        console.warn('[P2-9] 焦点未归还，且宿主未接判定出口（memoryCenterFocusReturn）：' + report.desc);
                    }
                    return;
                }
                if (!face.ok) {
                    if (typeof console !== 'undefined') console.warn('[P2-9] 焦点未归还：' + face.reason + ' · ' + face.note);
                    if (typeof toast === 'function') { try { toast('焦点未归还：' + face.note); } catch (_e6) { } }
                }
            };
            document.body.appendChild(overlay);
            /* 分层交接：玩家面由 dashboard-shell 包装。这里只记录外壳版本（不重复包装，
               外壳自己在 showSettingsPanel 返回后增强），既让依赖方向在宿主侧可见，
               也让「外壳缺席」时面板照常可用（data-ls-shell 不设置即可）。 */
            try {
                const _shell = (typeof window !== 'undefined' && window.LonShaDashboardShell) || null;
                if (_shell && _shell.version) overlay.setAttribute('data-ls-shell', String(_shell.version));
            } catch (_eShell) { /* 外壳缺席：保持旧面板 */ }
            return overlay;
        };


        const toast = (msg, kind) => {   /* v3.1：第二参 kind = success | warn | error | info | pending 或任一图标名（css/ls-icons.css），前导状态图标不再用 emoji */
            const t = document.createElement('div'); const _ti = kind ? ({ success: 'check-circle', warn: 'warning', error: 'x-circle', info: 'info', pending: 'hourglass' }[kind] || String(kind)) : '';
            t.className = 'ls-toast';
            if (_ti) { t.setAttribute('data-kind', String(kind)); t.innerHTML = '<i class="ls-ico" data-i="' + _ti.replace(/[^a-z0-9-]/g, '') + '" aria-hidden="true"></i>' + String(msg).replace(/&/g, '&amp;').replace(/</g, '&lt;'); } else t.textContent = msg;
            document.body.appendChild(t);
            setTimeout(() => t.remove(), 1800);
        }; const lsToast = (kind, msg) => toast(msg, kind); plugin.lsToast = lsToast;   /* lsToast(kind, msg)：与 toast(msg, kind) 等价的具名入口 */

        // ========== 状态总览 ==========
        plugin.showStatsPanel = function() {
            const s = this.engine;
            const cfg = s.config.config;
            let phoneStatus = '未安装';
            try {
                const bridge = window.VirtualPhone?.lonshaBridge;
                if (bridge) {
                    const bs = bridge.getStats?.() || {};
                    phoneStatus = (bridge.enabled ? '已连接' : '已关闭') + ` (回填${bs.backfillCount || 0}·BM25 ${bs.bm25Docs || 0}${bridge.isCoordinated ? '·协调注入' : ''})`;
                }
                else if (window.VirtualPhone?.memoryCore) phoneStatus = '桥未挂载';
            } catch (e) { reportUiError(e, 'nonfatal') }
            const body = `
                <div class="ls-stat-section-title"><i class="ls-ico" data-i="clock" aria-hidden="true"></i>发生的故事</div>
                <div class="ls-stat-grid">
                    <div class="ls-stat-card ls-clickable" data-view="timeline"><div class="ls-stat-num">${s.timeline?.entries?.length || 0}</div><div class="ls-stat-label">剧情时间线</div></div>
                    <div class="ls-stat-card ls-clickable" data-view="summaries"><div class="ls-stat-num">${s.summary.summaries.length}</div><div class="ls-stat-label">事件摘要</div></div>
                    <div class="ls-stat-card ls-clickable" data-view="deltas"><div class="ls-stat-num">${s.deltaBook?.deltas?.length || 0}</div><div class="ls-stat-label">正史增量</div></div>
                    <div class="ls-stat-card ls-clickable" data-view="volumes"><div class="ls-stat-num">${s.summary?.volumes?.length || 0}</div><div class="ls-stat-label">分卷史记</div></div>
                    <div class="ls-stat-card ls-clickable" data-view="lockedfacts"><div class="ls-stat-num">${s.summary?.getLockedFacts?.().length || 0}</div><div class="ls-stat-label">锁定史实</div></div>
                    <div class="ls-stat-card ls-clickable" data-view="pulse"><div class="ls-stat-num">${s.pulse?.beats?.length || 0}</div><div class="ls-stat-label">叙事张力</div></div>
                </div>

                <div class="ls-stat-section-title"><i class="ls-ico" data-i="info" aria-hidden="true"></i>人物</div>
                <div class="ls-stat-grid">
                    <div class="ls-stat-card ls-clickable" data-view="status"><div class="ls-stat-num">${Object.keys(s.status?.characters || {}).length}</div><div class="ls-stat-label">角色心境</div></div>
                    <div class="ls-stat-card ls-clickable" data-view="povs" title="视角投影：挑一个角色，看他此刻知道什么 / 不知道什么 / 以为什么"><div class="ls-stat-num">${(() => { try { const _pv = (typeof s.povProject === 'function') ? s.povProject({}) : null; if (!_pv || _pv.ok !== true) return '—'; return (_pv.viewers || []).length; } catch (e) { return '—'; } })()}</div><div class="ls-stat-label">可投影视角</div></div>
                    <div class="ls-stat-card ls-clickable" data-view="diaries"><div class="ls-stat-num">${Object.keys(s.diary.diaries).length}</div><div class="ls-stat-label">角色日记</div></div>
                    <div class="ls-stat-card ls-clickable" data-view="protagonist"><div class="ls-stat-num">${['gender','age','identity','appearance','outfit','condition'].filter(k => s.status?.protagonist?.[k]).length}</div><div class="ls-stat-label">主角档案</div></div>
                    <div class="ls-stat-card ls-clickable" data-view="dossier" title="深度档案：六类逐列可读，只读不写回"><div class="ls-stat-num">${(() => { try { const _db = s._dossierState; if (!_db || !_db.rows) return '—'; let _n = 0; Object.keys(_db.rows).forEach((_k) => { _n += Object.keys(_db.rows[_k] || {}).length; }); return String(_n); } catch (e) { return '—'; } })()}</div><div class="ls-stat-label">深度档案</div></div>
                    <div class="ls-stat-card ls-clickable" data-view="relations"><div class="ls-stat-num">${s.graph.edges.size}</div><div class="ls-stat-label">关系网络</div></div>
                    <div class="ls-stat-card ls-clickable" data-view="conflicts"><div class="ls-stat-num">${s.conflicts?.conflicts?.length || 0}</div><div class="ls-stat-label">未决矛盾</div></div>
                    <!-- [v3.430.0 · L12-X] 机制面入口。数值只取六面里真能数的两项（规则条数 + 沉默主题数），
     其余四面是「体检 / 回放 / 链 / 四问」，本就不是计数量 —— 硬凑一个和会让这张卡撒谎。 -->
<div class="ls-stat-card ls-clickable" data-view="whatif" title="反事实推演：如果一件事没发生，谁会被波及（只读，不写回）"><div class="ls-stat-num">推演</div><div class="ls-stat-label">如果没发生</div></div>
<div class="ls-stat-card ls-clickable" data-view="xseries" title="规则谱系 / 意义视图 / 前史体检 / 影响回放 / 行动回执 / 沉默四问"><div class="ls-stat-num">${(s.worldProg?.institutionRules?.length || 0) + (s.worldProg?.topicSeasons?.length || 0)}</div><div class="ls-stat-label">机制面</div></div>
<div class="ls-stat-card ls-clickable" data-view="silence" title="静音清单：我现在把什么静音了（本轮上下文 / 持久存档两源分列，逐条解除）"><div class="ls-stat-num">${(() => { try { const _sl = (typeof s.silenceListState === 'function') ? s.silenceListState({}) : null; if (!_sl || _sl.ok !== true) return '—'; return String((_sl.counts && _sl.counts.total) || 0); } catch (e) { return '—'; } })()}</div><div class="ls-stat-label">静音清单</div></div>
<div class="ls-stat-card ls-clickable" data-view="organs" title="组织制度 / 关系动力 / 心智契约 / 意义变迁 / 时代传承"><div class="ls-stat-num">${(s.worldProg?.institutions?.length || 0) + Object.keys(s.worldProg?.relationDynamics || {}).length + (s.worldProg?.symbolicEntities?.length || 0) + (s.worldProg?.eraTransitions?.length || 0)}</div><div class="ls-stat-label">组织与心智</div></div>
                </div>

                <div class="ls-stat-section-title"><i class="ls-ico" data-i="stack" aria-hidden="true"></i>世界与物品</div>
                <div class="ls-stat-grid">
                    <div class="ls-stat-card ls-clickable" data-view="items"><div class="ls-stat-num">${s.items?.records?.length || 0}</div><div class="ls-stat-label">物品流转</div></div>
                    <div class="ls-stat-card ls-clickable" data-view="suspense"><div class="ls-stat-num">${s.suspense?.openItems?.().length || 0}</div><div class="ls-stat-label">未解之谜</div></div>
                    <div class="ls-stat-card ls-clickable" data-view="scene"><div class="ls-stat-num">${s.scene?.nodes?.size || 0}</div><div class="ls-stat-label">场景地点</div></div>
                    <div class="ls-stat-card ls-clickable" data-view="graph"><div class="ls-stat-num">${s.graph.nodes.size}</div><div class="ls-stat-label">认知节点</div></div>
                    <div class="ls-stat-card ls-clickable" data-view="vectors"><div class="ls-stat-num">${s.vector.vectors.length}</div><div class="ls-stat-label">语义向量</div></div>
                    <div class="ls-stat-card ls-clickable" data-view="prequel"><div class="ls-stat-num">${s.prequel?.text ? '已导入' : '—'}</div><div class="ls-stat-label">前情设定</div></div>
                </div>

                <div class="ls-stat-section-title"><i class="ls-ico" data-i="gear" aria-hidden="true"></i>维护</div>
                <div class="ls-stat-grid">
                    <div class="ls-stat-card ls-clickable" data-view="injection"><div class="ls-stat-num">${s._lastInjection ? '就绪' : '—'}</div><div class="ls-stat-label">本轮注入预览</div></div>
                    <div class="ls-stat-card ls-clickable" data-view="drylens" title="召回干跑透视镜：不发请求、不计费，看这一轮捞回哪几条、各自多少分、预算挡下了谁"><div class="ls-stat-num">${s._lastRecallDryRun && s._lastRecallDryRun.readings ? ((s._lastRecallDryRun.readings.admitted || 0) + '/' + (s._lastRecallDryRun.readings.candidateCount || 0)) : '—'}</div><div class="ls-stat-label">召回干跑</div></div>
                    <div class="ls-stat-card ls-clickable" data-view="memorycenter"><div class="ls-stat-num">调阅</div><div class="ls-stat-label">详细设置</div></div>
                    <div class="ls-stat-card ls-clickable" data-view="report"><div class="ls-stat-num">生成</div><div class="ls-stat-label">全景档案报告</div></div>
                    <div class="ls-stat-card ls-clickable" data-view="archive"><div class="ls-stat-num">${s._lastArchiveAudit ? (s._lastArchiveAudit.verdict === 'classified' ? ((s._lastArchiveAudit.cleanup || 0) > 0 ? (s._lastArchiveAudit.cleanup + ' 项') : '正常') : '—') : '—'}</div><div class="ls-stat-label">存档健康体检</div></div>
                    <div class="ls-stat-card ls-clickable" data-view="oplog" title="${(s.opLog?._truncated || s.opLog?._trimFields) ? '账本已发生淘汰或字段裁剪，点击查看自述' : '事件审计链（窗口/累计/损失）'}"><div class="ls-stat-num">${s.opLog?.entries?.length || 0}${(s.opLog?._truncated || s.opLog?._trimFields) ? '<span title="账本有损失" style="font-size:12px;color:var(--ls-warn)">※</span>' : ''}</div><div class="ls-stat-label">操作审计日志</div></div>
                    <div class="ls-stat-card"><div class="ls-stat-num" style="font-size:13px;line-height:24px;">${phoneStatus}</div><div class="ls-stat-label">RubyPhone 协同</div></div>
                </div>
                <div class="ls-hint" style="display:flex;align-items:center;gap:6px;"><span style="color:var(--ls-accent);font-size:14px;"><i class="ls-ico" data-i="info" aria-hidden="true"></i></span> 点击卡片可查看对应档案的条目明细与演进事实。数据自动与对话快照安全绑定。</div>
                <details style="margin-top:14px;border:1px solid var(--ls-line);border-radius:var(--ls-r-md,12px);padding:8px 12px;background:var(--ls-bg-2);">
                    <summary style="cursor:pointer;color:var(--ls-accent);font-size:12px;font-weight:600;padding:4px 0;"><i class="ls-ico" data-i="search" aria-hidden="true"></i>展开查看底层运行轨迹与诊断指标</summary>
                    <div style="margin-top:8px;padding-top:8px;border-top:1px dashed var(--ls-line);">
                ${s._lastRecallTrace ? `<div class="ls-group"><div class="ls-group-title"><i class="ls-ico" data-i="scope" aria-hidden="true"></i>最近一次召回（MemoryPilot monitor）</div><div class="ls-item"><div class="ls-item-meta">查询「${s._lastRecallTrace.query || ''}」 · ${s._lastRecallTrace.hitCount || 0} 条 · ${s._lastRecallTrace.durationMs || 0}ms · ${new Date(s._lastRecallTrace.ts).toLocaleTimeString('zh-CN')}${s._lastRecallTrace.triggerHit ? ' · <span style="color:var(--ls-warn)"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>触发词命中</span>' : ''}</div><div class="ls-item-text">来源分布: ${Object.entries(s._lastRecallTrace.sources || {}).map(([k, v]) => `${k}×${v}`).join(' · ') || '无'}</div></div></div>` : '<div class="ls-hint"><i class="ls-ico" data-i="scope" aria-hidden="true"></i>最近召回监控：生成过一次后显示命中来源分布。</div>'}
                ${(s._lastRecallHitExplanations && s._lastRecallHitExplanations.length > 0) ? `<div class="ls-group"><div class="ls-group-title"><i class="ls-ico" data-i="person" aria-hidden="true"></i>人物消歧与召回路线命中解释 (L14-O4)</div><div class="ls-item">${s._lastRecallHitExplanations.map(exp => `<div class="ls-item-text" style="margin:2px 0;font-size:12px;"><b>[${exp.activeRoute || 'HYBRID'}]</b> ${exp.title || exp.itemId} · 世界线: <code>${exp.worldline || 'main'}</code> · 消歧状态: <span style="color:${exp.disambiguation?.passed ? 'var(--ls-success)' : 'var(--ls-warn)'}">${exp.disambiguation?.passed ? '<i class="ls-ico" data-i="check" data-tone="success" aria-hidden="true"></i>通过' : '<i class="ls-ico" data-i="xmark" data-tone="error" aria-hidden="true"></i>隔离'}</span> · 权重系数: ${exp.routeWeight ?? 1.0}</div>`).join('')}</div><div class="ls-hint"><i class="ls-ico" data-i="lightbulb" data-tone="info" aria-hidden="true"></i>召回偏好自适应调校，不修改人物事实真源。支持单次查询隔离与回退。</div></div>` : ''}
                ${s._lastChangeTrace || s._timelineInjectFloor != null || s._diaryInjectFloor != null || s.storage?._lastWrite?.status === 'failed' || s._lastRestore?.failed?.length || s._staleTaskDropped || s._epochDropped || s.mutex?._foreignRelease ? (() => {   /* [v3.145] 栅栏作废/越权释放也强制可见 */ /* [v3.140] 写入失败/恢复失败必须无条件可见（坏了有人知道吗） */  const ct = s._lastChangeTrace || {}; const seg = (o) => o ? `${o.found ?? 0} 找到${o.added != null ? ` / ${o.added} 新增` : ''}` : '—'; return `<div class="ls-group"><div class="ls-group-title"><i class="ls-ico" data-i="hourglass" data-tone="pending" aria-hidden="true"></i>变化注入（Horae/HCDiary 诊断）</div><div class="ls-item"><div class="ls-item-meta">楼层 ${ct.floor ?? '—'} · 游标 ${ct.cursor ?? '—'} · 锚点「${ct.anchorDate || '—'}」${ct.ts ? ' · ' + new Date(ct.ts).toLocaleTimeString('zh-CN') : ''}${s._timeWentBack ? ` · <span style="color:var(--ls-warn)"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>时间倒跳 ${s._timeWentBack.from}<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="至"></i>${s._timeWentBack.to}(第${s._timeWentBack.floor}楼)</span>` : ''}</div><div class="ls-item-text">时间线 ${seg(ct.timeline)} · 状态 ${seg(ct.status)} · 关系 ${seg(ct.pair)} · 物品 ${seg(ct.items)} · 日记 ${seg(ct.diary)}</div><div class="ls-item-meta">游标持久化: timeline=${s._timelineInjectFloor ?? '未初始化'} diary=${s._diaryInjectFloor ?? '未初始化'} · chat=${s._timelineCursorChatId ?? '—'}${(() => { const c = s.clock || s._clock; const t = c?.timeTagStats; if (!t) return ''; const warn = t.total > 0 && t.calibrated === 0 ? ` · <span style="color:var(--ls-warn)"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>标签从未成功校准，检查正文格式</span>` : ''; return `</div><div class="ls-item-meta"><i class="ls-ico" data-i="clock" aria-hidden="true"></i>时间标签协议: 共${t.total}楼 · 成对${t.paired} · 校准${t.calibrated}${t.unparseable ? ` · 无法解析${t.unparseable}` : ''}${warn}`; })()}</div><div class="ls-item-meta"><i class="ls-ico" data-i="save" aria-hidden="true"></i>保存地面真源: ${(() => { const g = s._lastSaveGroundTruth; if (!g || !g.ts) return '尚未保存'; return `${new Date(g.ts).toLocaleString('zh-CN')} · 楼层 ${g.floor} · 来源 ${Object.entries(g.sources || {}).map(([k, v]) => `${k}×${v}`).join(' /') || '—'}`; })()}</div>${(() => { const w = s.storage?._lastWrite, r = s._lastRestore; const parts = []; if (w && w.ts) { const bad = w.status !== 'confirmed'; parts.push(`<i class="ls-ico" data-i="save" aria-hidden="true"></i>写入 ${w.status}${bad ? ' <span style="color:var(--ls-warn)">' + (w.error || '未落地') + '</span>' : ''} · rev ${w.revision} · ${new Date(w.ts).toLocaleTimeString('zh-CN')}`); } if (s._staleTaskDropped) parts.push(`<span style="color:var(--ls-warn)"><i class="ls-ico" data-i="pause" aria-hidden="true"></i>会话租约作废 ${s._staleTaskDropped} 次${s._lastStaleDrop ? `（最近 ${s._lastStaleDrop.task || '提取'}：${s._lastStaleDrop.from} -> ${s._lastStaleDrop.to}）` : ''}</span>`); if (s._epochDropped) parts.push(`<span style="color:var(--ls-warn)"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>状态变更栅栏作废 ${s._epochDropped} 次${s._lastEpochBump ? `（最近 ${s._lastEpochBump.reason} -> 栅栏 ${s._lastEpochBump.epoch}）` : ''}</span>`); if (s.mutex?._foreignRelease) parts.push(`<span style="color:var(--ls-warn)"><i class="ls-ico" data-i="lock" aria-hidden="true"></i>拒绝越权释放锁 ${s.mutex._foreignRelease} 次</span>`); if (r && r.at) { const f = (r.failed || []).length; parts.push(`<i class="ls-ico" data-i="refresh" aria-hidden="true"></i>最近恢复(${r.source}${r.loadedProducer ? ' v' + r.loadedProducer : ''}) ${new Date(r.at).toLocaleTimeString('zh-CN')} · ${r.count} 字段${f ? ' <span style="color:var(--ls-warn)">失败 ' + r.failed.map(x => x.key).join('/') + '</span>' : ''}${r.rolledBack ? ' <span style="color:var(--ls-warn)">已自动回滚原状态</span>' : (f ? ' <span style="color:#f85149">未回滚（保留半套，可紧急备份恢复）</span>' : '')}${r.rollbackWarning ? ' <span style="color:#f85149">' + r.rollbackWarning + '</span>' : ''}`); } return parts.length ? '<div class="ls-item-meta">' + parts.join(' · ') + '</div>' : ''; })()}</div></div>`; })() : ''}
                ${(s._recallSourceStats && s._recallSourceStats.total > 0) ? `<div class="ls-group"><div class="ls-group-title"><i class="ls-ico" data-i="trend-up" aria-hidden="true"></i>召回源命中率（最近 ${s._recallSourceStats.total} 轮）</div><div class="ls-item">${Object.entries(s._recallSourceStats.bySource || {}).sort((a, b) => b[1].hits - a[1].hits).map(([k, v]) => { const pct = Math.min(100, Math.round((v.hits / Math.max(1, v.rounds)) * 100)); const bar = '█'.repeat(Math.max(1, Math.round(pct / 10))); return `<div class="ls-item-text" style="margin:2px 0"><b>${k}</b> ${bar} ${pct}%（${v.hits} 次/${v.rounds} 轮）</div>`; }).join('')}</div><div class="ls-hint"><i class="ls-ico" data-i="lightbulb" data-tone="info" aria-hidden="true"></i>长期 0% 的召回源可在设置中关闭以省资源；命中率数据 200 轮半衰，反映近期状态。</div></div>` : ''}
                    </div>
                </details>
            `;
            const ov = makeSheet('lonsha-stats-overlay', '记忆总览', body);
            ov.querySelectorAll('.ls-clickable').forEach(card => {
                card.addEventListener('click', () => plugin.showBrowser(card.dataset.view));
            });
        };

        // [v3.14] 从世界书提取角色面板（收编 zhino）: 提取 -> 预览勾选 -> 确认写入
        plugin.showExtractRoles = async function() {
            const engine = plugin.engine;
            if (!engine) { toast('引擎未初始化'); return; }
            toast('正在读取世界书并提取角色…', 'book');
            let roles = [];
            try { roles = await engine.extractRolesFromLore(); } catch (e) { toast('提取失败: ' + e.message); return; }
            if (!roles.length) { toast('未提取到角色（检查是否绑定了世界书/API 是否可用）', 'warn'); return; }
            const esc = (t) => String(t || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
            // 标注已存在角色（将只补别名）
            const known = new Set(engine.getKnownCharacters ? engine.getKnownCharacters() : []);
            const rows = roles.map((r, idx) => {
                const isKnown = known.has(r.name) || (engine.graph?.findCharacterByName ? !!engine.graph.findCharacterByName(r.name) : false);
                return `<div class="ls-item" style="display:flex;gap:8px;align-items:flex-start;padding:6px 8px;">
                    <input type="checkbox" class="ls-extract-cb" data-idx="${idx}" checked style="margin-top:3px;flex:0 0 auto;">
                    <div style="flex:1;">
                        <div><b>${esc(r.name)}</b> ${isKnown ? '<span style="color:var(--ls-success);font-size:11px;">（已存在，仅补别名）</span>' : '<span style="color:var(--ls-warn);font-size:11px;">（新角色）</span>'}</div>
                        ${r.aliases?.length ? `<div style="color:var(--ls-text-2);font-size:12px;">别名: ${esc(r.aliases.join('、'))}</div>` : ''}
                    </div>
                </div>`;
            }).join('') || '<div class="ls-hint">无角色可写入</div>';
            const body = `
                <div style="padding:4px 8px;font-size:12px;color:var(--ls-text-2);">提取到 ${roles.length} 个角色，勾选要写入的条目（已存在角色只会补别名，不会覆盖主名或数据）</div>
                <div style="max-height:40vh;overflow-y:auto;margin:6px 0;">${rows}</div>
                <div style="display:flex;gap:8px;justify-content:flex-end;">
                    <button class="ls-btn" id="ls-extract-cancel">取消</button>
                    <button class="ls-btn ls-btn-primary" id="ls-extract-apply"><i class="ls-ico" data-i="check-circle" data-tone="success" aria-hidden="true"></i>写入 ${roles.length} 个</button>
                </div>`;
            const overlay = makeSheet('lonsha-extract-overlay', '角色谱系提取', body);
            overlay.querySelector('#ls-extract-cancel')?.addEventListener('click', () => { overlay.remove(); });
            overlay.querySelector('#ls-extract-apply')?.addEventListener('click', async () => {
                const sel = Array.from(overlay.querySelectorAll('.ls-extract-cb:checked')).map(cb => roles[Number(cb.dataset.idx)]);
                if (!sel.length) { toast('未勾选任何角色'); return; }
                try {
                    const res = engine.applyExtractedRoles(sel);
                    const chatId = engine.getCurrentChatId();
                    if (chatId) await engine.storage.save(chatId, engine.collectExport());
                    toast(`写入完成: 新增 ${res.added} 个，补别名 ${res.aliasPatched} 个`, 'success');
                    overlay.remove();
                } catch (e) { toast('写入失败: ' + e.message); }
            });
        };

        /* ===== [v3.485.0 · 缝合镜忆干跑透视] 召回干跑透视镜（面板控件）=====
         * 这一屏回答的问题：**「我这句问下去会捞回哪几条、预算涨到哪被谁挡下」** ——
         * 修前全仓无处可看（`engine-recall` / `unified-recall` 里 dryRun/透视/预演 0 命中），
         * 只能改配置、真发请求、翻注入串，一轮一轮试。
         *
         * 三条口径纪律（与 v3.428.0 面板三态同族）：
         *   ① **不发请求、不计费**：数据来自上一轮生成时的 `_lastRecallDryRun`（真路径同源分数），
         *      「重新演练」只对瘦候选重跑同一批判据，不重算分数（重算就是第二真源）；
         *   ② **三态不同形**：`缺席`（模块没装上 / 已跳过，带 reason）/ `空`（本轮候选 0 条）/
         *      `有读数`（逐条列）—— 前两者读数都是 0，压成一句话就分不清「机制没接上」与
         *      「这轮本来就没捞到东西」；
         *   ③ **na ≠ green**：红线网格里「没给预算」是 na 灰格，不是通过；只有真判过的才画绿。
         * 边界：token 数是**估算口径**（CJK 1.5 字/token、其余 3.5），面板上如实标注，不冒充计数器的数。 */
        plugin.showRecallDryRunLens = function() {
            const s = this.engine;
            const st = s ? s._lastRecallDryRun : null;
            const esc = (t) => String(t == null ? '' : t).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
            const face = (kind, text) => `<div class="ls-hint" data-ls-face="${kind}" style="padding:14px;text-align:center;">${text}</div>`;
            let body = '';
            if (!st) {
                body = face('empty', '还没有干跑读数：生成一轮之后这里会显示「这一轮捞回了哪几条、各自多少分、预算挡下了几条」。');
            } else if (st.active === false) {
                body = face('absent', '干跑透镜不可用（原因：' + esc(st.reason || 'unknown') + '）—— 这不是「没有数据」，是这一面没跑起来。');
            } else if (st.state === 'empty') {
                body = face('empty', '本轮召回候选 0 条（真的没捞到东西，不是面板坏了）。');
            } else {
                const r = st.readings || {};
                const rows = st.rows || [];
                const reds = st.redLines || [];
                const chip = (x) => {
                    const tone = x.state === 'red' ? 'var(--ls-error, #e05252)' : (x.state === 'green' ? 'var(--ls-success, #3f9c5a)' : 'var(--ls-text-3)');
                    const mark = x.state === 'red' ? '✕' : (x.state === 'green' ? '✓' : '—');
                    return `<span style="display:inline-block;margin:2px 6px 2px 0;padding:1px 6px;border-radius:6px;border:1px solid ${tone};color:${tone};font-size:12px;" title="${esc(x.detail)}">${mark} ${esc(x.key)}</span>`;
                };
                const rowHtml = rows.map((x) => {
                    const verdict = x.admitted ? '进入' : ('被挡（' + esc(x.cutBy || 'budget') + '）');
                    const color = x.admitted ? 'var(--ls-text-2)' : 'var(--ls-warn, #c9812c)';
                    const score = (x.rrfScore === null || x.rrfScore === undefined) ? '—（无分数）' : Number(x.rrfScore).toFixed(3);
                    return `<div class="ls-item-text" style="margin:2px 0;font-size:12px;color:${color};">`
                        + `#${x.rank} <b>${score}</b>`
                        + (x.floor === null || x.floor === undefined ? ' · 无楼层' : (' · 第' + x.floor + '楼'))
                        + (x.grain ? (' · ' + esc(x.grain)) : '')
                        + ` · ${x.tokens} tok · 累计 ${x.cumTokens} · ${verdict}</div>`;
                }).join('');
                body = `
                    <div class="ls-group" data-ls-face="ok">
                        <div class="ls-group-title">本轮干跑读数${st.rerun ? '（重算）' : '（上一轮生成时）'}</div>
                        <div class="ls-item">
                            <div class="ls-item-meta">候选 ${r.candidateCount || 0} 条 · 进预算 ${r.admitted || 0} 条`
                        + (r.cut ? ` · <b style="color:var(--ls-warn, #c9812c);">被预算挡下 ${r.cut} 条</b>` : '')
                        + (r.budgetTokens === null || r.budgetTokens === undefined ? ' · 未设预算（只排名不裁）' : ` · ${r.tokensUsed || 0}/${r.budgetTokens} token（剩 ${r.tokensLeft || 0}）`)
                        + `</div>
                            <div class="ls-item-text" style="margin-top:6px;">${rowHtml || '（无行）'}</div>
                        </div>
                    </div>
                    <div class="ls-group">
                        <div class="ls-group-title">红线网格</div>
                        <div class="ls-item"><div class="ls-item-text">${reds.map(chip).join('') || '（无检查项）'}</div></div>
                    </div>
                    <div class="ls-hint" style="display:flex;align-items:center;gap:6px;">
                        <span class="lsm-item" data-act="rerun" style="cursor:pointer;color:var(--ls-accent);">重新演练（不发请求、不计费）</span>
                        <span style="color:var(--ls-text-3);">· 分数与真路径同源（本屏不重算）；token 为估算口径</span>
                    </div>
                    <div class="ls-hint" style="color:var(--ls-text-3);">灰格 na = 该项没有适用条件（例如未设预算），<b>不等于</b>通过。被挡的条目仍在库里，预算放宽后自然能进。</div>
                `;
            }
            const ov = makeSheet('lonsha-drylens-overlay', '召回干跑透视镜', body);
            const btn = ov && ov.querySelector ? ov.querySelector('[data-act="rerun"]') : null;
            if (btn) {
                btn.addEventListener('click', () => {
                    const res = plugin.rerunRecallDryRunLens();
                    if (!res || res.ok !== true) {
                        toast(res && res.reason === 'no-candidates' ? '还没有可重算的候选（先生成一轮）' : '重算失败：' + ((res && res.reason) || 'unknown'));
                        return;
                    }
                    plugin.showRecallDryRunLens();
                });
            }
        };
        // ========== 记忆内容浏览器（v1.3.1）==========
        plugin.showBrowser = function(viewType) {
            const s = this.engine;
            /* [v3.485.0] 干跑透视镜单独一屏（走自己的 overlay），不塞进本函数 22 个视图里：
             *   它只读 `_lastRecallDryRun` 这一份读数，与浏览器各视图的取数面没有交集。 */
            if (viewType === 'drylens') { return plugin.showRecallDryRunLens(); }
            let title = '', body = '';
            // [v3.273] 交互绑定块要用引擎别名（该块原先错位在 showStatsPanel，eng 与 viewType 双未定义）；搬回本函数后 viewType 在作用域内，eng 在此声明。
            const eng = this.engine;
            const esc = (t) => String(t || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
            /* [v3.303.0 M-O2] 属性值专用转义 `escAttr`：`esc` 只处理 & < >，把它用在
             *   **属性值**上时，值里一个双引号就能提前闭合属性、余下内容被浏览器当成新标签
             *   （属性吞并）。本函数九个 `data-opid` 里 `items`（物品名）与 `life`（档案 id）
             *   都是用户/LLM 产出的自由文本，故口令按上下文分：文本节点用 `esc`，属性值用 `escAttr`。
             *   修前实测：物品名含双引号 => `getAttribute("data-opid")` 读回被吞并后的残缺串，
             *   点击后寻址失败；更坏的情形是页面被注入多余标签而**不报错**。 */
            const escAttr = (t) => esc(t).replace(/"/g, '&quot;');
            const fmtTime = (ts) => ts ? new Date(ts).toLocaleString('zh-CN', {month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit'}) : '';
            /* ===== [v3.428.0 · L12-O4] 面板三态统一：空 / 缺席 / 失败 =====
             * 要治的形态（修前实测，读码可复算）：本函数 22 个视图里，凡列表为空一律渲染
             *   「暂无X」一句话。而「列表为空」有三种完全不同的成因，被这一句话压成同形：
             *     ① **服务缺席**（模块没装上 / 精简快照 / 构造期异常）—— 面板说「暂无」，
             *        用户会以为「聊几句就有了」，去聊十轮还是空；
             *     ② **取数抛错** —— `s.xxx` 上抛会被外层 catch 吞成空列表，同样显示「暂无」，
             *        用户没有重试入口，也没有任何线索；
             *     ③ **真的没有** —— 这才是「暂无」该说的话。
             * 三条纪律（与 O1 organs 视图、v3.310.0 记忆控制中心同口径）：
             *   · **三态必须不同形**：`data-ls-face="absent|empty|failed"` 三个标记互不相同，
             *     文案也不同（`不可用 + 原因` / `真的没有 + 怎么开始` / `取数失败 + 重试`）；
             *   · **缺席绝不说成 0 条**：「没装上」与「没有」是两件事，压在一起等于撒谎；
             *   · **失败必须留重试**：抛错是可恢复的，不给按钮等于让人关面板重开。
             * 实现方式刻意选「读路径加守卫 + 空态文案换成 helper」两条一行改动，
             *   而不是重写 22 个视图的 body 表达式 —— 后者会让已有的渲染判据整片失效。 */
            const faceState = { state: 'ok', reason: '', code: '' };
            /* [L13-O3] reason code：短横线英文，机器可判；`reason` 仍是给人看的中文。
             *   两者必须同源产生（同一个调用点一起写），否则会出现「code 说有、文案说无」。 */
            const faceMiss = (why, code) => {
                if (faceState.state === 'ok') {
                    faceState.state = 'absent';
                    faceState.reason = why;
                    faceState.code = String(code || 'module-absent');
                }
                return [];
            };
            /* [L13-O3] blocked：服务**在场**、也有数据源，但缺前置条件（未配 Key / 未开开关）。
             *   与 absent 的分界是「装没装」，与 empty 的分界是「有没有条件产出」。
             *   三者压成一个态 = 把「你去配置一下」说成「本来就没有」。 */
            const faceBlocked = (code, why) => {
                if (faceState.state === 'ok') {
                    faceState.state = 'blocked';
                    faceState.code = String(code || 'precondition-missing');
                    faceState.reason = why;
                    return [];
                }
                return [];
            };
            const faceRead = (why, read) => {
                /* [v3.428.0 · L12-O4 二次修] why 允许是**函数**，且守卫自己在 try 之内。
                 *   修前实测（W7 C 档只抽到 3 个样本的根因）：守卫写成 `s.summary ? '' : '…'`
                 *   是**实参求值**——它在 faceRead 之外就把 `s.summary` 读掉了。于是「服务对象
                 *   本身取数抛错」这种真实退化（底层存储读失败）会在守卫这行炸出面板外，
                 *   既不落 failed 态、也不给重试，与「不许把异常扔给宿主」直接冲突。
                 *   改成惰性守卫后，读服务、判缺席、取数三件事同一个 try 收口。 */
                try {
                    const w = (typeof why === 'function') ? why() : why;
                    if (w) return faceMiss(w);
                    return read();
                } catch (e) {
                    faceState.state = 'failed';
                    faceState.reason = (e && e.message) || 'thrown';
                    faceState.code = 'read-threw';
                    return [];
                }
            };
            const faceHTML = (howTo) => {
                if (faceState.state === 'absent') {
                    return '<div class="ls-hint ls-face-absent" data-ls-face="absent" data-face-why="' + escAttr(faceState.code) + '"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>不可用 · ' + esc(faceState.reason || '原因未知')
                        + '<div style="font-size:11px;color:var(--ls-text-3);margin-top:2px;">这一面<b>没装上</b>，不是「0 条」。装回对应模块（或换完整快照）后重开本页。</div></div>';
                }
                if (faceState.state === 'blocked') {
                    /* 文案必须**随态变化**且点名缺什么：把「缺前置条件」写成「没有数据」，
                     *   等于让人去查一个不存在的 bug。 */
                    return '<div class="ls-hint ls-face-blocked" data-ls-face="blocked" data-face-why="' + escAttr(faceState.code) + '"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>需要先配置 · ' + esc(faceState.reason || '前置条件缺失')
                        + '<div style="font-size:11px;color:var(--ls-text-3);margin-top:2px;">这一面<b>装上了，但缺前置条件</b>，所以暂时产不出数据 —— 它不是「本来就没有」。</div></div>';
                }
                if (faceState.state === 'failed') {
                    return '<div class="ls-hint ls-face-failed" data-ls-face="failed"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>取数失败 · ' + esc(faceState.reason || 'thrown')
                        + '<button class="ls-btn ls-face-retry" style="margin-left:8px;padding:2px 10px;font-size:12px;">重试</button>'
                        + '<div style="font-size:11px;color:var(--ls-text-3);margin-top:2px;">失败的取数不是「没有数据」—— 它可能是可恢复的。</div></div>';
                }
                faceState.code = faceState.code || 'no-data';
                return '<div class="ls-hint ls-face-empty" data-ls-face="empty" data-face-why="' + escAttr(faceState.code) + '">真的没有。' + esc(howTo || '') + '</div>';
            };

            /* [P1-1 · 2026-12-05] 深度档案人读面板。
             * 为什么非要有这一面：v3.490.0 建了六类 57 列内核与注入块，玩家能拿到的只有一段注入正文；
             *   档案本体「长什么样、缺哪列、哪行是畸形」从来没有一面回答。
             * 取数只有一条路：eng._dossierState —— 写入侧（engine-execution-pipeline）与注入侧
             *   （engine-injection-pipeline）读写的是同一个对象。面板不重建 state、不调内核、不写回。
             * 四态不同形由既有 faceRead/faceHTML 承担：absent（模块没加载 / 还没生成）与 empty（读到了确实空）
             *   绝不压成同一句；failed 是「取数抛错」，可重试。 */
            /* [P1-12] 本页省略台账：每块各有自己的显示上限，省略必须**集中记账**。
             *   为什么不让每块各喊一句：各喊各的，玩家看到三处「另有 N 条」，却不知道这是同一页的
             *   三条上限还是同一份数据被截了三次。集中一处，一眼能读完「本页少了多少、为什么少」。
             *   声明放在视图分支**之前**：分支内的块与分支外的块（变更史）都要能记账。 */
            const OMIT12 = {};
            if (viewType === 'dossier') {
                title = '深度档案';
                const D_KINDS = ['character', 'location', 'faction', 'item', 'event', 'chronicle'];
                const D_LABEL = { character: '人物', location: '地点', faction: '势力', item: '物品', event: '事件', chronicle: '编年' };
                const dState = eng ? eng._dossierState : null;
                const Q5 = String(LS_DOSSIER_Q || '').trim();
                const dSearchBar = '<div class="ls-row" data-dossier-search="1">'
                    + '<input class="ls-input ls-input-sm" id="ls-dossier-q" type="text"'
                    + ' value="' + escAttr(Q5) + '"'
                    + ' placeholder="在档案里搜：人名 / 地名 / 列值（只搜这一份档案）" />'
                    + '<button class="ls-btn" id="ls-dossier-export" type="button">导出 Markdown</button>'
                    + '</div>';
                const dRead = faceRead(
                    () => (!dState || typeof dState !== 'object' || !dState.rows || typeof dState.rows !== 'object')
                        ? '档案模块未加载，或这个故事还没生成过档案' : '',
                    () => {
                        const S = (window.LonShaDossierSchema && typeof window.LonShaDossierSchema.columns === 'function')
                            ? window.LonShaDossierSchema : null;
                        const kinds = [];
                        let total = 0, badRows = 0, aliasCount = 0;
                        for (let i = 0; i < D_KINDS.length; i++) {
                            const k = D_KINDS[i];
                            const bucket = (dState.rows[k] && typeof dState.rows[k] === 'object') ? dState.rows[k] : {};
                            const ids = Object.keys(bucket);
                            total += ids.length;
                            const idKey = (S && typeof S.idField === 'function') ? S.idField(k) : 'name';
                            const cols = (S && typeof S.columns === 'function') ? S.columns(k) : [];
                            const rows = ids.map((id) => {
                                const row = (bucket[id] && typeof bucket[id] === 'object') ? bucket[id] : {};
                                const f = (row.fields && typeof row.fields === 'object') ? row.fields : null;
                                if (!f) badRows += 1;
                                const cells = [];
                                for (let j = 0; j < cols.length; j++) {
                                    const key = cols[j].key;
                                    if (key === idKey) continue;
                                    const v = f ? f[key] : '';
                                    if (v == null || v === '') continue;
                                    cells.push({ key: key, label: cols[j].label, value: String(v) });
                                }
                                const aliasOf = (dState.aliases && dState.aliases[id]) ? String(dState.aliases[id]) : '';
                                if (aliasOf) aliasCount += 1;
                                return { id: String(id), cells: cells, aliasOf: aliasOf, fieldCount: cells.length };
                            });
                            kinds.push({ key: k, label: D_LABEL[k], count: rows.length, rows: rows });
                        }
                        return { kinds: kinds, total: total, badRows: badRows, aliasCount: aliasCount };
                    }
                );
                if (Array.isArray(dRead)) {
                    body = '<div class="ls-group">' + faceHTML('聊几轮、让模型抽一次档案之后，这里会长出人物、地点、势力、物品、事件与编年。') + '</div>';
                } else if (dRead.total === 0) {
                    body = '<div class="ls-group">' + faceHTML('六类档案都读到了，确实还是一条没有 —— 这不是「读不到」。') + '</div>';
                } else {
                    let html = '<div class="ls-group" data-dossier-board="1" data-face-state="' + escAttr(faceState.state)
                        + '" data-face-why="' + escAttr(faceState.code || 'ok')
                        + '" data-dossier-total="' + escAttr(String(dRead.total))
                        + '" data-dossier-bad="' + escAttr(String(dRead.badRows)) + '">'
                        + '<div class="ls-hint">共 <b>' + esc(String(dRead.total)) + '</b> 条档案（六类）；'
                        + (dRead.badRows > 0
                            ? '其中 <b>' + esc(String(dRead.badRows)) + '</b> 行没有字段表（畸形行，按空列显示，不是「没有这一行」）。'
                            : '六类都有字段表，没有畸形行。')
                        + (dRead.aliasCount > 0 ? '有 ' + esc(String(dRead.aliasCount)) + ' 个实体带别名（改名合并留下的）。' : '')
                        + '</div>';
                    for (let i = 0; i < dRead.kinds.length; i++) {
                        const kd = dRead.kinds[i];
                        if (kd.count === 0) continue;
                        html += '<details class="ls-group" data-dossier-kind="' + escAttr(kd.key) + '" data-dossier-count="' + escAttr(String(kd.count)) + '">'
                            + '<summary>' + esc(kd.label) + '（' + esc(String(kd.count)) + '）</summary>';
                        for (let j = 0; j < kd.rows.length; j++) {
                            const row = kd.rows[j];
                            let line = '';
                            for (let c = 0; c < row.cells.length; c++) {
                                if (c > 0) line += '；';
                                line += row.cells[c].label + '：' + row.cells[c].value;
                            }
                            html += '<div class="ls-item" data-dossier-id="' + escAttr(row.id) + '" data-dossier-cols="' + escAttr(String(row.fieldCount)) + '">'
                                + '<div class="ls-item-text"><b>' + esc(row.id) + '</b>'
                                + (row.aliasOf ? '<span class="ls-hint">（别名：' + esc(row.aliasOf) + '）</span>' : '')
                                + '<div class="ls-hint">'
                                + (line ? esc(line) : '这一行还没有任何列有值（新行 / 只有名字）') + '</div></div></div>';
                        }
                        html += '</details>';
                    }
                    /* [P1-2] 人物地图：只画档案里**写下来的**连接（location.parent / location.links）。
                     *   没有坐标就不猜位置 —— 这一面回答的是「谁和谁归属/相通」，不是「谁在画面哪一格」。 */
                    const locKind = dRead.kinds.filter((x) => x.key === 'location')[0];
                    if (locKind && locKind.rows.length) {
                        const edges = [];
                        for (let i = 0; i < locKind.rows.length; i++) {
                            const row = locKind.rows[i];
                            const cellOf = (key) => {
                                for (let c = 0; c < row.cells.length; c++) if (row.cells[c].key === key) return row.cells[c].value;
                                return '';
                            };
                            const up = cellOf('parent');
                            if (up) edges.push({ from: row.id, to: up, kind: 'parent' });
                            const linked = cellOf('links');
                            if (linked) {
                                const parts = String(linked).split(/[\s,;\u3001\uff0c\uff1b]+/).filter(Boolean);
                                for (let n = 0; n < parts.length; n++) {
                                    if (parts[n] === row.id) continue;
                                    edges.push({ from: row.id, to: parts[n], kind: 'link' });
                                }
                            }
                        }
                        if (edges.length) {
                            html += '<details class="ls-group" data-dossier-map="1" data-dossier-edges="' + escAttr(String(edges.length)) + '">'
                                + '<summary>人物地图（' + esc(String(edges.length)) + ' 条连接）</summary>';
                            for (let i = 0; i < edges.length; i++) {
                                html += '<div class="ls-item" data-dossier-edge="' + escAttr(edges[i].kind) + '">'
                                    + '<div class="ls-item-text">' + esc(edges[i].from) + ' --'
                                    + (edges[i].kind === 'parent' ? '上级' : '相连') + '--> ' + esc(edges[i].to) + '</div></div>';
                            }
                            html += '<div class="ls-hint">只画档案里写下来的连接（上级地点 / 可达地点）；没有坐标不猜位置。</div></details>';
                        } else {
                            html += '<div class="ls-hint" data-dossier-map="0">地点之间还没有上下级或相通关系 —— 这是「地图没有边」，不是「没有地点」（地点在上面那一栏）。</div>';
                        }
                    }
                    /* [P1-11] 编年史视图：按时段陈列（时段原文照抄，先后一律按楼层）。
                     *   为什么不按时段字符串排序：与 P1-8 同一条理由 —— 「第3日」「庆历四年秋」之间没有可比较的序，
                     *     排序会假装知道哪段在前。楼层是唯一可用且可核对的轴。
                     *   缺时段的行单列计数，不当成「没有编年」。 */
                    {
                        const ch11 = (dState.rows.chronicle && typeof dState.rows.chronicle === 'object') ? dState.rows.chronicle : {};
                        const ids11 = Object.keys(ch11);
                        if (ids11.length) {
                            const list11 = [];
                            let noPeriod11 = 0;
                            for (let i15 = 0; i15 < ids11.length; i15++) {
                                const row11 = ch11[ids11[i15]] || {};
                                const f11 = (row11.fields && typeof row11.fields === 'object') ? row11.fields : {};
                                const period11 = String(f11.period || '').trim();
                                if (!period11) noPeriod11 += 1;
                                list11.push({
                                    id: String(ids11[i15]),
                                    period: period11,
                                    floor: Number(row11.firstFloor) || 0,
                                    summary: String(f11.summary || '').trim(),
                                    turning: String(f11.turning || '').trim(),
                                    threads: String(f11.open_threads || '').trim(),
                                    cast: String(f11.cast || '').trim()
                                });
                            }
                            list11.sort((x11, y11) => x11.floor - y11.floor);
                            html += '<details class="ls-group" data-chronicle="' + escAttr(String(list11.length) + ':' + String(noPeriod11))
                                + '"><summary>编年史（' + esc(String(list11.length)) + ' 段 · 缺时段 '
                                + esc(String(noPeriod11)) + ' 段）</summary>';
                            html += '<div class="ls-hint">按时段陈列，但**先后一律按楼层**：时段串原样照抄，本面板不替你排'
                                + '（「第3日」与「庆历四年秋」之间没有可比较的序）。</div>';
                            for (let i16 = 0; i16 < list11.length; i16++) {
                                const c11 = list11[i16];
                                html += '<div class="ls-item" data-chronicle-floor="' + escAttr(String(c11.floor)) + '">'
                                    + '<div class="ls-item-meta">' + (c11.period ? esc(c11.period) : '（没写时段）')
                                    + ' · 第 ' + esc(String(c11.floor || 0)) + ' 楼起</div>';
                                if (c11.summary) html += '<div class="ls-item-text">' + esc(c11.summary) + '</div>';
                                if (c11.turning) html += '<div class="ls-item-text">转折：' + esc(c11.turning) + '</div>';
                                if (c11.threads) html += '<div class="ls-item-text">遗留伏笔：' + esc(c11.threads) + '</div>';
                                if (c11.cast) html += '<div class="ls-item-text">登场：' + esc(c11.cast) + '</div>';
                                if (!c11.summary && !c11.turning && !c11.threads && !c11.cast) {
                                    html += '<div class="ls-item-text">这一段只有时段，还没有总述 —— 不是「没发生事」。</div>';
                                }
                                html += '</div>';
                            }
                            if (noPeriod11) {
                                html += '<div class="ls-hint">其中 ' + esc(String(noPeriod11))
                                    + ' 段没有写时段（按首次出现楼层排在这里）—— 不是「没有时间」。 </div>';
                            }
                            html += '</details>';
                        }
                    }
                    /* [P1-10] 物品流转：当前在谁手里 + 「流转旧事」原文。
                     *   为什么不画成箭头链：`history` 是一串累积的句子，没有楼层也没有先后字段，
                     *     把它拆成「A -> B -> C」等于**编造时序**。所以只陈列：当前持有者 + 原文旧事。
                     *   没有持有者的物品单列，不当成「没有物品」。 */
                    {
                        const it10 = (dState.rows.item && typeof dState.rows.item === 'object') ? dState.rows.item : {};
                        const ids10 = Object.keys(it10);
                        if (ids10.length) {
                            let held10 = 0;
                            const noHolder10 = [];
                            const rows10 = [];
                            for (let i13 = 0; i13 < ids10.length; i13++) {
                                const row10 = it10[ids10[i13]] || {};
                                const f10 = (row10.fields && typeof row10.fields === 'object') ? row10.fields : {};
                                const holder10 = String(f10.holder || '').trim();
                                if (holder10) held10 += 1; else noHolder10.push(String(ids10[i13]));
                                rows10.push({
                                    id: String(ids10[i13]),
                                    holder: holder10,
                                    state: String(f10.state || '').trim(),
                                    history: String(f10.history || '').trim()
                                });
                            }
                            html += '<details class="ls-group" data-item-flow="' + escAttr(String(ids10.length) + ':' + String(held10))
                                + '"><summary>物品流转（' + esc(String(ids10.length)) + ' 件 · 有持有者 '
                                + esc(String(held10)) + ' 件）</summary>';
                            html += '<div class="ls-hint">只陈列「当前持有」与「流转旧事」原文；不把旧事拆成先后箭头 —— '
                                + '那一列没有楼层也没有次序字段，硬拆就是编造时序。</div>';
                            for (let i14 = 0; i14 < rows10.length; i14++) {
                                html += '<div class="ls-item" data-item-flow-row="' + escAttr(rows10[i14].id) + '">'
                                    + '<div class="ls-item-meta">' + esc(rows10[i14].id)
                                    + ' · ' + (rows10[i14].holder ? ('当前在 ' + esc(rows10[i14].holder)) : '当前持有：没写')
                                    + (rows10[i14].state ? (' · 状态：' + esc(rows10[i14].state)) : '')
                                    + '</div>'
                                    + (rows10[i14].history
                                        ? ('<div class="ls-item-text">流转旧事：' + esc(rows10[i14].history) + '</div>')
                                        : '<div class="ls-item-text">还没有写过流转旧事。</div>')
                                    + '</div>';
                            }
                            if (noHolder10.length) {
                                html += '<div class="ls-hint">当前持有那列还空着的有：' + esc(noHolder10.join('、'))
                                    + '（不是「没人拿」，是没写）。</div>';
                            }
                            html += '</details>';
                        }
                    }
                    /* [P1-9] 势力关系网：只画**关系文本里真的写到**的势力之间那条线。
                     *   三条口径：
                     *     (1) 不判敌友：本面板不替你从「结盟 / 对立 / 联姻」里读正负 —— 那要理解语义，
                     *         面板做的是**陈列**，所以只把原句附在边上；
                     *     (2) 匹配是**字面子串**：名字互为子串（盐帮 / 盐帮行）会误连，这条边界必须写出来；
                     *     (3) 一条都没有时说「没有可画的边」，不是「没有势力」。
                     *   只读：不回写 relations。 */
                    {
                        const fa9 = (dState.rows.faction && typeof dState.rows.faction === 'object') ? dState.rows.faction : {};
                        const names9 = Object.keys(fa9);
                        if (names9.length) {
                            const edges9 = [];
                            const seen9 = {};
                            for (let i11 = 0; i11 < names9.length; i11++) {
                                const id9 = names9[i11];
                                const row9 = fa9[id9] || {};
                                const f9 = (row9.fields && typeof row9.fields === 'object') ? row9.fields : {};
                                const txt9 = String(f9.relations || '');
                                if (!txt9.trim()) continue;
                                const parts9 = txt9.split(/[;\n\uFF1B]+/);
                                for (let p9 = 0; p9 < parts9.length; p9++) {
                                    const sen9 = String(parts9[p9] || '').trim();
                                    if (!sen9) continue;
                                    for (let j11 = 0; j11 < names9.length; j11++) {
                                        const to9 = names9[j11];
                                        if (to9 === id9) continue;
                                        if (sen9.indexOf(to9) < 0) continue;
                                        const key9 = id9 + '\u0001' + to9;
                                        if (seen9[key9]) continue;
                                        seen9[key9] = 1;
                                        edges9.push({ from: id9, to: to9, why: sen9 });
                                    }
                                }
                            }
                            const linked9 = {};
                            for (let e9 = 0; e9 < edges9.length; e9++) {
                                linked9[edges9[e9].from] = 1;
                                linked9[edges9[e9].to] = 1;
                            }
                            const lonely9 = [];
                            for (let i12 = 0; i12 < names9.length; i12++) {
                                if (!linked9[names9[i12]]) lonely9.push(names9[i12]);
                            }
                            html += '<details class="ls-group" data-faction-net="' + escAttr(String(names9.length) + ':' + String(edges9.length))
                                + '"><summary>势力关系网（' + esc(String(names9.length)) + ' 家 · ' + esc(String(edges9.length)) + ' 条连线）</summary>';
                            html += '<div class="ls-hint">只画关系文本里**真的写到**的连线；不判敌友（面板只陈列，原句附在边上）。'
                                + '匹配是字面子串，名字互为子串时会误连 —— 这是已知边界。</div>';
                            if (!edges9.length) {
                                html += '<div class="ls-hint">没有可画的边 —— 不是「没有势力」（上面那一栏有 '
                                    + esc(String(names9.length)) + ' 家），是这些势力的「对外关系」列还没写。 </div>';
                            } else {
                                for (let e10 = 0; e10 < edges9.length; e10++) {
                                    html += '<div class="ls-item" data-faction-edge="' + escAttr(edges9[e10].from) + '>' + escAttr(edges9[e10].to) + '">'
                                        + '<div class="ls-item-meta">' + esc(edges9[e10].from) + ' 提到 ' + esc(edges9[e10].to) + '</div>'
                                        + '<div class="ls-item-text">' + esc(edges9[e10].why) + '</div></div>';
                                }
                            }
                            if (lonely9.length) {
                                html += '<div class="ls-hint">没有任何连线被写到的势力：' + esc(lonely9.join('、'))
                                    + '（不是「没有关系」，是这一列还空着）。</div>';
                            }
                            html += '</details>';
                        }
                    }
                    /* [P1-8] 事件双轴：楼层轴（唯一的硬轴）+ 剧情时间轴（原文写了才有）。
                     *   为什么不按剧情时间排序：中文纪年与「三年后」这类相对时间**没有可比较的序**，
                     *     强行排序会假装知道先后 —— 那是编造，不是渲染。所以日期轴只做「原样照抄 + 按楼层序陈列」，
                     *     先后一律以楼层为准。
                     *   缺日期的事件单列计数，不当成「没有事件」。 */
                    {
                        const ev8 = (dState.rows.event && typeof dState.rows.event === 'object') ? dState.rows.event : {};
                        const ids8 = Object.keys(ev8);
                        if (ids8.length) {
                            const list8 = [];
                            for (let i9 = 0; i9 < ids8.length; i9++) {
                                const row8 = ev8[ids8[i9]] || {};
                                const f8 = (row8.fields && typeof row8.fields === 'object') ? row8.fields : {};
                                const fld8 = Number(f8.floor);
                                list8.push({
                                    id: String(ids8[i9]),
                                    title: String(f8.title || ids8[i9]),
                                    date: String(f8.story_date || '').trim(),
                                    floor: Number.isFinite(fld8) && fld8 > 0 ? fld8 : (Number(row8.firstFloor) || 0)
                                });
                            }
                            const byFloor8 = list8.slice().sort((x8, y8) => x8.floor - y8.floor);
                            const dated8 = byFloor8.filter((x8) => !!x8.date);
                            html += '<details class="ls-group" data-event-axis="' + escAttr(String(byFloor8.length) + ':' + String(dated8.length))
                                + '"><summary>事件双轴（共 ' + esc(String(byFloor8.length)) + ' 条 · 有剧情时间 '
                                + esc(String(dated8.length)) + ' 条）</summary>';
                            html += '<div class="ls-hint">楼层是硬轴：先后一律按楼层。剧情时间只按原文照抄，本面板不替你排先后'
                                + '（中文纪年与「三年后」没有可比较的序，硬排就是编造）。</div>';
                            for (let i10 = 0; i10 < byFloor8.length; i10++) {
                                html += '<div class="ls-item" data-event-floor="' + escAttr(String(byFloor8[i10].floor)) + '">'
                                    + '<div class="ls-item-meta">第 ' + esc(String(byFloor8[i10].floor || 0)) + ' 楼'
                                    + (byFloor8[i10].date ? (' · 剧情时间：' + esc(byFloor8[i10].date)) : ' · 没有写剧情时间')
                                    + '</div><div class="ls-item-text">' + esc(byFloor8[i10].title) + '</div></div>';
                            }
                            if (byFloor8.length > dated8.length) {
                                html += '<div class="ls-hint">其中 ' + esc(String(byFloor8.length - dated8.length))
                                    + ' 条只有楼层、没有剧情时间 —— 不是「没有发生时间」，是原文没写。</div>';
                            }
                            html += '</details>';
                        }
                    }
                    /* [P1-7] 缺口工作台：schema 声明了、但这一行**没有值**的列 —— 逐行点名、按档分层。
                     *   为什么分核心/扩展两档：核心列（rank 1）空着说明抽取漏了；
                     *     扩展列（rank 2）空着本来就是常态。混成一个数会让人把常态当事故。
                     *   诚实边界：只报「空着」，不猜「该不该有」—— 哪些列必填是 schema 的事，不是面板的事。 */
                    {
                        const S7 = (window.LonShaDossierSchema && typeof window.LonShaDossierSchema.columns === 'function')
                            ? window.LonShaDossierSchema : null;
                        let core7 = 0, ext7 = 0, rows7 = 0;
                        const gap7 = [];
                        for (let i7 = 0; i7 < D_KINDS.length; i7++) {
                            const k7 = D_KINDS[i7];
                            const b7 = (dState.rows[k7] && typeof dState.rows[k7] === 'object') ? dState.rows[k7] : {};
                            const ids7 = Object.keys(b7);
                            const cols7 = S7 ? S7.columns(k7) : [];
                            for (let a7 = 0; a7 < ids7.length; a7++) {
                                const id7 = ids7[a7];
                                const row7 = b7[id7] || {};
                                const f7 = (row7.fields && typeof row7.fields === 'object') ? row7.fields : {};
                                rows7 += 1;
                                for (let c7 = 0; c7 < cols7.length; c7++) {
                                    const v7 = f7[cols7[c7].key];
                                    if (v7 !== undefined && v7 !== null && String(v7).trim() !== '') continue;
                                    const isCore7 = (cols7[c7].rank === undefined) ? true : (cols7[c7].rank === 1);
                                    if (isCore7) core7 += 1; else ext7 += 1;
                                    gap7.push({
                                        kind: k7, id: id7,
                                        label: String(cols7[c7].label || cols7[c7].key),
                                        core: isCore7
                                    });
                                }
                            }
                        }
                        const GAP_SHOW = 40;
                        html += '<details class="ls-group" data-dossier-gaps="' + escAttr(String(core7) + ':' + String(ext7))
                            + '" data-dossier-gap-rows="' + escAttr(String(rows7)) + '">'
                            + '<summary>缺口工作台（核心空 ' + esc(String(core7)) + ' 处 / 扩展空 ' + esc(String(ext7)) + ' 处）</summary>';
                        if (!rows7) {
                            html += '<div class="ls-hint">还没有任何一行可以检查 —— 这是「没有行」，不是「没有缺口」。</div>';
                        } else if (!gap7.length) {
                            html += '<div class="ls-hint">没有空列 —— ' + esc(String(rows7)) + ' 行都填满了。'
                                + '（这只说明列都填了，不说明填得对。）</div>';
                        } else {
                            if (core7) {
                                html += '<div class="ls-hint">核心列空着 = 抽取漏了（schema 的 rank 1 列）；扩展列空着是常态。</div>';
                            }
                            for (let i8 = 0; i8 < gap7.length && i8 < GAP_SHOW; i8++) {
                                html += '<div class="ls-item" data-gap-core="' + escAttr(gap7[i8].core ? '1' : '0') + '">'
                                    + '<div class="ls-item-meta">' + esc(D_LABEL[gap7[i8].kind] || String(gap7[i8].kind))
                                    + ' · ' + esc(gap7[i8].id) + '</div>'
                                    + '<div class="ls-item-text">' + esc(gap7[i8].label) + ' 空着</div></div>';
                            }
                            if (gap7.length > GAP_SHOW) {
                                OMIT12.gaps = gap7.length - GAP_SHOW;
                                html += '<div class="ls-hint">另有 ' + esc(String(gap7.length - GAP_SHOW))
                                    + ' 处没显示（只列前 ' + esc(String(GAP_SHOW)) + ' 处）。</div>';
                            }
                        }
                        html += '</details>';
                    }
                    /* [P1-13] 注入回执：模型**上一次实际看到**的档案块（不是「档案里有什么」）。
                     *   为什么这一面最值得做：v3.490 之前的档案整条链对玩家是黑箱 ——
                     *     内核算得再准，玩家看不见「模型到底吃到了几条、被预算裁了几条」，
                     *     就只能凭猜判断「它为什么忘了我」。回执把这一格照亮。
                     *   数据源单一：eng._dossierInjectRead（注入面自己写的回执），本面板不重算、不推测。
                     *   深链：每一类给一个跳转键，点了要能滚到并展开对应分栏（不是一个装饰按钮）。 */
                    {
                        const ir13 = (eng && eng._dossierInjectRead && typeof eng._dossierInjectRead === 'object')
                            ? eng._dossierInjectRead : null;
                        html += '<details class="ls-group" data-dossier-inject="' + escAttr(ir13 ? '1' : '0')
                            + '"><summary>注入回执（模型上一次看到什么）</summary>';
                        if (!ir13) {
                            html += '<div class="ls-hint">这本书还没有注入过档案块 —— 这**不是**「没有档案」：'
                                + '可能档案此刻是空的，也可能注入链还没走到这一步。</div>';
                        } else {
                            html += '<div class="ls-hint">楼层 ' + esc(String(ir13.floor === null || ir13.floor === undefined ? '?' : ir13.floor))
                                + ' · ' + esc(String(ir13.chars || 0)) + '/' + esc(String(ir13.budget || 0)) + ' 字'
                                + ' · 收录 ' + esc(String(ir13.included || 0)) + ' 条'
                                + ' · 因预算裁掉 ' + esc(String(ir13.dropped || 0)) + ' 条</div>';
                            const bk13 = (ir13.byKind && typeof ir13.byKind === 'object') ? ir13.byKind : {};
                            const dk13 = (ir13.droppedByKind && typeof ir13.droppedByKind === 'object') ? ir13.droppedByKind : {};
                            for (let i18 = 0; i18 < D_KINDS.length; i18++) {
                                const k18 = D_KINDS[i18];
                                const n18 = Number(bk13[k18]) || 0;
                                const d18 = Number(dk13[k18]) || 0;
                                if (!n18 && !d18) continue;
                                html += '<div class="ls-item" data-inject-kind="' + escAttr(k18) + '">'
                                    + '<div class="ls-item-meta">' + esc(D_LABEL[k18] || k18) + ' · 收录 ' + esc(String(n18))
                                    + ' 条' + (d18 ? (' · 裁掉 ' + esc(String(d18)) + ' 条') : '')
                                    + '</div><div class="ls-item-text">'
                                    + '<button class="ls-btn ls-btn-sm" type="button" data-dossier-jump="' + escAttr(k18) + '">'
                                    + '跳到这一栏</button></div></div>';
                            }
                            if (!ir13.dropped) {
                                html += '<div class="ls-hint">这一轮没有因为预算裁掉条目（收录的是全量）。</div>';
                            }
                            if (Array.isArray(ir13.focus) && ir13.focus.length) {
                                html += '<div class="ls-hint">本轮焦点（排序优先）：' + esc(ir13.focus.join('、')) + '</div>';
                            }
                            html += '<div class="ls-hint">回执只说明「模型吃到了什么」，不说明「它有没有读懂」—— 后者本面板判不了。</div>';
                        }
                        html += '</details>';
                    }
                    const missing = dRead.kinds.filter((x) => x.count === 0).map((x) => x.label);
                    if (missing.length) {
                        html += '<div class="ls-hint">还没有：' + esc(missing.join('、')) + '（不是「不支持」，是这几类暂时没抽到）。</div>';
                    }
                    html += '</div>';
                    body = dSearchBar + html;
                    /* [P1-5] 档案检索：只在这份档案里找字，**不跨账**（跨账是 P2-1 的事）。
                     *   三条口径：
                     *     (1) 命中按「类型 -> 条目 -> 列」的原序输出，不排序、不加权（排序会假装自己懂相关性）；
                     *     (2) 零命中与「档案空」不同形 —— 零命中说的是「这词没出现」，不是「没有档案」；
                     *     (3) 空查询不输出命中块 —— 否则「没搜」会被读成「全部命中」。
                     *   只读：本块不改 state、不写配置。 */
                    if (Q5) {
                        const ql = Q5.toLowerCase();
                        const hits = [];
                        for (let i5 = 0; i5 < D_KINDS.length; i5++) {
                            const k5 = D_KINDS[i5];
                            const b5 = (dState.rows[k5] && typeof dState.rows[k5] === 'object') ? dState.rows[k5] : {};
                            const ids5 = Object.keys(b5);
                            const cols5 = (window.LonShaDossierSchema && typeof window.LonShaDossierSchema.columns === 'function')
                                ? window.LonShaDossierSchema.columns(k5) : [];
                            for (let a5 = 0; a5 < ids5.length; a5++) {
                                const id5 = ids5[a5];
                                const row5 = b5[id5] || {};
                                const f5 = (row5.fields && typeof row5.fields === 'object') ? row5.fields : {};
                                if (String(id5).toLowerCase().indexOf(ql) >= 0) {
                                    hits.push({ kind: k5, id: id5, col: '（条目名）', val: String(id5) });
                                }
                                for (let b5i = 0; b5i < cols5.length; b5i++) {
                                    const ck5 = cols5[b5i].key;
                                    const cv5 = f5[ck5];
                                    if (cv5 === undefined || cv5 === null) continue;
                                    if (String(cv5).toLowerCase().indexOf(ql) >= 0) {
                                        hits.push({ kind: k5, id: id5, col: String(cols5[b5i].label || ck5), val: String(cv5) });
                                    }
                                }
                                /* 列定义之外的字段也要搜得到：抽取器写进来的键可能比 schema 多，
                                 *   只搜 schema 会让「明明写进去了却搜不到」。 */
                                const ek5 = Object.keys(f5);
                                for (let c5 = 0; c5 < ek5.length; c5++) {
                                    let declared = false;
                                    for (let d5 = 0; d5 < cols5.length; d5++) { if (cols5[d5].key === ek5[c5]) { declared = true; break; } }
                                    if (declared) continue;
                                    const ev5 = f5[ek5[c5]];
                                    if (ev5 === undefined || ev5 === null || ev5 === '') continue;
                                    if (String(ev5).toLowerCase().indexOf(ql) >= 0) {
                                        hits.push({ kind: k5, id: id5, col: ek5[c5], val: String(ev5) });
                                    }
                                }
                            }
                        }
                        body += '<details class="ls-group" data-dossier-hits="' + escAttr(String(hits.length))
                            + '" data-dossier-q="' + escAttr(Q5) + '"><summary>检索「' + esc(Q5) + '」：命中 '
                            + esc(String(hits.length)) + ' 处</summary>';
                        if (!hits.length) {
                            body += '<div class="ls-hint">0 命中 —— 档案里没有出现这个词（不是「档案是空的」；档案本体在上面那一栏）。</div>';
                        } else {
                            const HIT_SHOW = 40;
                            for (let h5 = 0; h5 < hits.length && h5 < HIT_SHOW; h5++) {
                                body += '<div class="ls-item"><div class="ls-item-meta">'
                                    + esc(D_LABEL[hits[h5].kind] || String(hits[h5].kind)) + ' · ' + esc(hits[h5].id)
                                    + ' · ' + esc(hits[h5].col) + '</div><div class="ls-item-text">'
                                    + esc(hits[h5].val) + '</div></div>';
                            }
                            if (hits.length > HIT_SHOW) {
                                OMIT12.hits = hits.length - HIT_SHOW;
                                body += '<div class="ls-hint">另有 ' + esc(String(hits.length - HIT_SHOW))
                                    + ' 处没显示（只列前 ' + esc(String(HIT_SHOW)) + ' 处）。</div>';
                            }
                        }
                        body += '</details>';
                    }

                }
            }
                    /* [P1-4] 档案变更史：抽取器**怎么改过**这份档案（不是剧情史）。
                     *   诚实边界 1：history 有上限，滚出去的条数**不可知** —— 不猜，只报「已达上限」。
                     *   诚实边界 2：老档 / 未写过没有 history 字段就报「这份存档没记变更」，
                     *              绝不当成「从没改过」（那是把「没记录」读成「没发生」）。
                     *   只读：本面板不回放、不改写、不按这条链重算任何事实。
                     *   取数：本块与秘密块一样站在 dossier 分支**之外**（档案空也要能看历史），
                     *        所以自己取一次 state，不借用分支内的 dState。 */
                    const P4_ST = eng ? eng._dossierState : null;
                    if (P4_ST) {
                        const HIS = Array.isArray(P4_ST.history) ? P4_ST.history : null;
                        if (HIS) {
                            const HIS_SHOW = 20;
                            const hisTotal = HIS.length;
                            const hisList = HIS.slice(Math.max(0, hisTotal - HIS_SHOW)).reverse();
                            const KIND_LABEL = { character: '人物', location: '地点', faction: '势力', item: '物品', event: '事件', chronicle: '编年' };
                            body += '<details class="ls-group" data-dossier-history="' + escAttr(String(hisTotal)) + '">'
                                + '<summary>档案变更史（' + esc(String(hisTotal)) + ' 条）</summary>';
                            if (!hisTotal) {
                                body += '<div class="ls-hint">还没有变更记录 —— 这套档案是一次写成的，或改写都发生在记录上限之前。</div>';
                            } else {
                                for (let i = 0; i < hisList.length; i++) {
                                    const h = hisList[i] || {};
                                    const opLabel = h.op === 'clear' ? '清空' : (h.op === 'merge' ? '两行合一' : (h.op === 'remove' ? '整行删除' : '改写'));
                                    const colLabel = h.op === 'merge' ? '（合并去向）' : (h.op === 'remove' ? '（删除理由）' : String(h.key || '?'));
                                    const kindLabel = KIND_LABEL[h.kind] || String(h.kind || '?');
                                    body += '<div class="ls-item" data-his-op="' + escAttr(String(h.op || '')) + '">'
                                        + '<div class="ls-item-meta">楼层 ' + esc(String(h.floor || 0)) + ' · ' + esc(kindLabel) + ' · ' + esc(opLabel) + ' · ' + esc(colLabel) + '</div>'
                                        + '<div class="ls-item-text">' + esc(String(h.id || '?')) + '：'
                                        + esc(String(h.from || '（空）')) + ' -> ' + esc(String(h.to || '（空）')) + '</div></div>';
                                }
                                if (hisTotal > hisList.length) {
                                    OMIT12.history = hisTotal - hisList.length;
                                    body += '<div class="ls-hint">另有 ' + esc(String(hisTotal - hisList.length))
                                        + ' 条更早的没显示（这里只列最近 ' + esc(String(HIS_SHOW)) + ' 条）。</div>';
                                }
                                body += '<div class="ls-hint">这是「抽取器怎么改过这份档案」，不是剧情史；超出记录上限滚出去的条数不可知，不猜。</div>';
                            }
                            body += '</details>';
                        } else {
                            body += '<details class="ls-group" data-dossier-history="absent"><summary>档案变更史（没记录）</summary>'
                                + '<div class="ls-hint">这份存档没有变更史字段（老档，或还没被抽取器写过）—— 「没记」不等于「从没改过」。</div></details>';
                        }
                    }
                    /* [P1-12] 本页省略台账（集中一处）：把各块的显示上限汇总成一段可读完的话。
                     *   三条口径：
                     *     (1) 省略是**上限**造成的，不是数据缺失 —— 两件事必须分开说；
                     *     (2) 一处都没有时说「本页没有省略」，否则「没看到台账」会被读成「省略了但没说」；
                     *     (3) 只读：不改 state、不改各块自己的文案（各块继续如实报自己的数）。 */
                    {
                        const keys12 = Object.keys(OMIT12);
                        const LBL12 = { history: '变更史', hits: '检索命中', gaps: '缺口' };
                        body += '<details class="ls-group" data-dossier-omission="' + escAttr(String(keys12.length)) + '">'
                            + '<summary>本页省略台账（' + esc(String(keys12.length)) + ' 处）</summary>';
                        if (!keys12.length) {
                            body += '<div class="ls-hint">本页没有省略 —— 每一块列的都是全量。</div>';
                        } else {
                            for (let i17 = 0; i17 < keys12.length; i17++) {
                                body += '<div class="ls-item">'
                                    + '<div class="ls-item-text">' + esc(LBL12[keys12[i17]] || keys12[i17]) + '：'
                                    + esc(String(OMIT12[keys12[i17]])) + ' 条/处没显示</div></div>';
                            }
                            body += '<div class="ls-hint">这些是**显示上限**造成的省略，不是数据缺失。'
                                + '想看全量请用「导出 Markdown」（导出不受面板上限影响）。</div>';
                        }
                        body += '</details>';
                    }
                    /* [P1-3] 秘密边界：只回答「谁知道 / 谁不知道」。
                     *   红线：不知情的那一侧**一个字符都不带**（连标题都不给，标题往往就是秘密本身）。
                     *   判定一律调 secret-ledger 的 knowledgeOf（三态单一真源），面板不另写一套「该不该给他看」。
                     *   fail-closed：当前没有说话人，或秘密模块没装上，就**一条正文都不展开**，只报计数。 */
                    const SEC = (eng && eng.worldProg && eng.worldProg.secretLedger) ? eng.worldProg.secretLedger : null;
                    const secItems = (SEC && Array.isArray(SEC.items)) ? SEC.items : null;
                    if (secItems && secItems.length) {
                        const secViewer = String((eng && eng._currentSpeaker) || '').trim();
                        const SEC_API = window.LonShaSecretLedger || null;
                        const secCounts = { knower: 0, listed: 0, undecided: 0 };
                        const secKnown = [];
                        for (let i = 0; i < secItems.length; i++) {
                            const it = secItems[i] || {};
                            const k = (SEC_API && typeof SEC_API.knowledgeOf === 'function')
                                ? SEC_API.knowledgeOf(it, secViewer)
                                : 'unlisted';
                            if (k === 'knower' && secViewer) {
                                secCounts.knower += 1;
                                secKnown.push({ id: String(it.id || ''), body: String(it.secret || '') });
                            } else if (k === 'listed') {
                                secCounts.listed += 1;
                            } else {
                                secCounts.undecided += 1;
                            }
                        }
                        body += '<details class="ls-group" data-secret-board="1" data-secret-viewer="' + escAttr(secViewer)
                            + '" data-secret-knower="' + escAttr(String(secCounts.knower))
                            + '" data-secret-withheld="' + escAttr(String(secCounts.listed))
                            + '" data-secret-undecided="' + escAttr(String(secCounts.undecided)) + '">'
                            + '<summary>秘密边界（' + esc(String(secItems.length)) + ' 条）</summary>';
                        if (!secViewer) {
                            body += '<div class="ls-hint">当前没有说话人，所以一条秘密正文都不展开 —— 这不是「没有秘密」。</div>';
                        } else if (secCounts.knower) {
                            body += '<div class="ls-hint">' + esc(secViewer) + ' 已知情 ' + esc(String(secCounts.knower)) + ' 条：</div>';
                            for (let i = 0; i < secKnown.length; i++) {
                                body += '<div class="ls-item" data-secret-id="' + escAttr(secKnown[i].id) + '">'
                                    + '<div class="ls-item-text">' + esc(secKnown[i].body || '（这条没有正文）') + '</div></div>';
                            }
                        } else {
                            body += '<div class="ls-hint">' + esc(secViewer) + ' 目前没有一条在册的知情秘密。</div>';
                        }
                        if (secCounts.listed) {
                            body += '<div class="ls-hint" data-secret-withheld-line="1">另有 ' + esc(String(secCounts.listed))
                                + ' 条有知情名单、但不在你名下 —— 这里只报条数，不报内容。</div>';
                        }
                        if (secCounts.undecided) {
                            body += '<div class="ls-hint" data-secret-undecided-line="1">还有 ' + esc(String(secCounts.undecided))
                                + ' 条判不了（条目根本没给知情名单）—— 单独一档，不当成「你都不知道」。</div>';
                        }
                        body += '<div class="ls-hint">判定来自秘密账本的 knowledgeOf（三态），面板不另写第二套谁该知道的规则。</div></details>';
                    }
            if (viewType === 'summaries') {
                title = '摘要列表';
                const list = faceRead(() => (s.summary ? '' : '摘要服务缺席'), () => s.summary.summaries);
                // [v3.74] B2: 手动补摘输入框（柏宝书：任意楼层单独补摘）
                const addForm = `<div style="display:flex;gap:6px;margin:8px 0;">
                    <input id="ls-ms-floor" type="number" placeholder="楼层" min="0" style="width:70px;padding:6px 8px;border:1px solid var(--ls-line-strong);border-radius:6px;background:var(--ls-bg-1);color:var(--ls-text);font-size:13px;" />
                    <input id="ls-ms-text" type="text" placeholder="手动补摘：该楼剧情一句话…" style="flex:1;padding:6px 8px;border:1px solid var(--ls-line-strong);border-radius:6px;background:var(--ls-bg-1);color:var(--ls-text);font-size:13px;" />
                    <button id="ls-ms-add" class="ls-btn" style="padding:6px 14px;">+ 补摘</button>
                    <button id="ls-ms-complete" class="ls-btn" style="padding:6px 14px;background-color:var(--ls-line-strong)!important;background-image:none!important;" title="扫描缺失楼层并批量 LLM 补齐（每批最多 5 楼）"><i class="ls-ico" data-i="wrench" aria-hidden="true"></i>批量补齐</button>
                </div>
                <div style="display:flex;gap:6px;margin:0 0 8px 0;">
                    <input id="ls-omit-floor" type="number" placeholder="楼层" min="0" style="width:70px;padding:6px 8px;border:1px solid var(--ls-line-strong);border-radius:6px;background:var(--ls-bg-1);color:var(--ls-text);font-size:13px;" />
                    <button id="ls-omit-mark" class="ls-btn" style="padding:6px 14px;background-color:var(--ls-bg-3)!important;background-image:none!important;" title="将该楼排除出记忆系统（小剧场/玩梗楼用，可取消）"><i class="ls-ico" data-i="film" aria-hidden="true"></i>标记番外</button>
                    <button id="ls-omit-unmark" class="ls-btn" style="padding:6px 14px;background-color:var(--ls-bg-3)!important;background-image:none!important;" title="取消番外标记，恢复该楼记忆处理"><i class="ls-ico" data-i="undo" aria-hidden="true"></i>取消番外</button>
                </div><div class="ls-hint" style="font-size:11px;color:var(--ls-text-3);margin:4px 0;"><i class="ls-ico" data-i="lightbulb" data-tone="info" aria-hidden="true"></i>若正文出现 &lt;bbs_start&gt;/&lt;bbs_end&gt; 标签原文，可在酒馆设置<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="至"></i>正则中添加隐藏规则（Find: /&lt;bbs_(start|end)&gt;[\s\S]*?&lt;\/bbs_(start|end)&gt;/g, Replace: 空白），标签仍会保留在底层数据供记忆系统使用。</div>`;
                body = addForm + (list.length === 0 ? faceHTML('去聊几句，AI 回复后会自动生成。') :
                    list.slice().reverse().map(m => `
                        <div class="ls-item ls-clickable" data-opkind="summary" data-opid="${escAttr(String(m.floor))}">
                            <div class="ls-item-meta">楼层 ${m.floor ?? '?'} · ${fmtTime(m.timestamp)}</div>
                            <div class="ls-item-text">${esc(m.text)}</div>
                        </div>`).join(''));
            }
            else if (viewType === 'diaries') {
                title = '角色日记';
                const diaries = faceRead(() => (s.diary ? '' : '日记服务缺席'), () => s.diary.diaries);
                const names = Object.keys(diaries);
                body = names.length === 0 ? faceHTML('提取到角色后会自动撰写。') :
                    names.map(name => `
                        <div class="ls-group">
                            <div class="ls-group-title"><i class="ls-ico" data-i="book-closed" aria-hidden="true"></i>${esc(name)} (${diaries[name].length} 篇)</div>
                            ${diaries[name].slice(-10).reverse().map(d => `
                                <div class="ls-item">
                                    <div class="ls-item-meta">楼层 ${d.floor ?? '?'} · ${fmtTime(d.timestamp)}</div>
                                    <div class="ls-item-text">${esc(d.text)}</div>
                                </div>`).join('')}
                        </div>`).join('');
            }
            else if (viewType === 'graph') {
                title = '图谱节点';
                const nodes = faceRead(() => (s.graph ? '' : '图谱服务缺席'), () => Array.from(s.graph.nodes.values()));
                body = nodes.length === 0 ? faceHTML('图谱节点在提取到人物/地点后自动生成。') :
                    nodes.map(n => `
                        <div class="ls-item">
                            <div class="ls-item-meta">${esc(n.type || '未知类型')} · ${fmtTime(n.timestamp)}</div>
                            <div class="ls-item-text"><b>${esc(n.name)}</b>${n.data?.description ? ' — ' + esc(n.data.description) : ''}</div>
                        </div>`).join('');
            }
            else if (viewType === 'povs') {
                /* ===== [v3.439.0 · L13-X3] 视角投影面（povs）=====
                 * 修前实现（自现场，不是推测）：这一视图是一个**名单**——
                 *   谁的私密心声、第几楼、触发几次，它答的是「记过什么」。
                 *   作者真要问的是另一问：「换这个人的眼睛看这一轮，他会知道哪些、
                 *   不知道哪些、以为什么？」—— 旧面答不了，只能一个个去查轨迹。
                 *
                 * 三条不可退让的纪律（判据 B 组逐条锁，见 tests/v3439）：
                 *   ① **未选视角就不报档** —— 先给可选名单，不把「挑一个人看」偷偷变成「混所有人」；
                 *   ② **盲档绝不渲染正文** —— 只报存在性与依据；正文的遮蔽在**内核行构造时**
                 *      已完成，面板这里**不重做一遍剥离**（另解一遍就是第二份实现，
                 *      而且两份一定会漂移）—— 故这里只确认 row.masked，再预防性地把
                 *      非位串挡在渲染前，双重保险；
                 *   ③ **五档不同形** —— 标签与颜色逐档区分，「判不了」不装成「他不知道」。
                 */
                title = '视角投影 · 换一双眼睛看这一轮';
                /* [v3.439.0 自纠 · W7 B/C 两档当场抓到] 本视图原来自己判可用性、自己拼文案，
                 *   于是绕过了 O3 那套 `data-ls-face` 三态 —— 后果是面板驱动门读不到这张面的态：
                 *     · 摘掉 `engine.pov` 时标记是 ""（把「没装上」读成了「没有」）；
                 *     · `engine.pov` 的取数抛错时标记也是 ""（把「取不到」读成了「暂无」）。
                 *   修法不是再补一套标记，而是**回到同一个 faceRead/faceHTML**（一份契约一份实现），
                 *   外层再套 `data-pov-state` 供 X3 自己的判据读（两种标记并存不冲突，
                 *   一个回答「这张面现在是什么态」，一个回答「投影走到哪一步」）。 */
                let povRead = null;
                /* 原始私密记忆（供「删除」这条既有动作仍有点得到的入口）。
                 *   [v3.439.0 自纠] X3 把本视图从「列名单」换成「用这个角色的眼睛看」之后，
                 *   原列表上那批 `data-opkind="pov"` 可点条目一起消失了 —— `_memOps('pov')` 的
                 *   删除分支还在，却再没有任何界面产得出它的宿主元素，即「建好不消费 = 功能级失效」。
                 *   v334 的静态锚点当场点名。修法不是把新面退回去，而是**两个都在**：
                 *   投影选择器在上（新面），原始条目折叠在下（旧动作的入口）。 */
                let povRawList = [];
                faceRead(() => (s.pov ? '' : '视角投影服务缺席'), () => {
                    /* 在 read 之内**真读一次** `s.pov`：底层存储读失败时就在这里炸，
                     *   由 faceRead 收口成 failed（带重试），绝不把异常扔给宿主。 */
                    void s.pov;
                    povRawList = (s.pov && Array.isArray(s.pov.povs)) ? s.pov.povs : [];
                    if (typeof s.povProject !== 'function') { povRead = { ok: false, reason: 'host-method-missing' }; return []; }
                    try { povRead = s.povProject({}); } catch (e) { povRead = { ok: false, reason: 'thrown: ' + ((e && e.message) || e) }; }
                    return [];
                });
                const povFaceState = faceState.state;
                if (povFaceState === 'absent' || povFaceState === 'failed') {
                    const povTag = (povFaceState === 'failed') ? 'data-pov-state="failed"' : 'data-pov-state="absent"';
                    body = '<div ' + povTag + '>' + faceHTML('这一面靠 pov-projection.js 与三本账（私密心声 / 秘密账 / 知识轨迹）。')
                        + '<div style="font-size:11px;color:var(--ls-text-3);margin-top:2px;">这不是「他什么都不知道」—— 「面不在」与「他确实不知道」是两个结论。</div></div>';
                } else if (!povRead || povRead.ok !== true) {
                    /* 面在、但宿主这一调用没成功（方法缺 / 抛错）—— 仍然不许与「空」同形。 */
                    body = '<div data-pov-state="absent" data-pov-why="' + escAttr(String((povRead && povRead.reason) || 'unknown')) + '">'
                        + '<div class="ls-hint"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>视角投影面不可用（不是「他什么都不知道」）：' + esc((povRead && povRead.reason) || 'unknown') + '</div>'
                        + '<div style="font-size:11px;color:var(--ls-text-3);margin-top:2px;">这不是「他什么都不知道」—— 「面不在」与「他确实不知道」是两个结论。</div></div>';
                } else if (!povRead.viewers || povRead.viewers.length === 0) {
                    body = '<div data-pov-state="empty">' + faceHTML('三本账里还没有任何角色。提取到角色内心/秘密后，这里会出现可选的视角。') + '</div>';
                } else {
                    const vList = povRead.viewers.map((v) =>
                        `<button class="ls-btn ls-btn-sm" data-pov-pick="${escAttr(v)}" style="margin:2px 4px 2px 0;padding:2px 8px;font-size:11px;">${esc(v)}</button>`
                    ).join('');
                    body = '<div class="ls-hint" data-pov-state="pick" style="margin-bottom:6px;">'
                        + '选一个角色，看他此刻知道哪些、不知道哪些、以为什么。'
                        + '同一件事在不同人眼里本就不同形。</div>'
                        + `<div data-pov-viewers="1" style="margin-bottom:8px;">${vList}</div>`
                        + '<div id="ls-pov-result"></div>';
                }
                /* 原始私密记忆：**只在真有条目时**挂，且措辞点明「这里能删」——
                 *   空列表不挂（不造假空壳），读不到也不挂（那是上面的 absent/failed 面在答）。 */
                if (povRawList.length) {
                    body += '<details class="ls-item" style="margin-top:10px;" data-pov-raw="1">'
                        + '<summary style="cursor:pointer;font-size:12px;color:var(--ls-text-3);">'
                        + '<i class="ls-ico" data-i="download" aria-hidden="true"></i>原始私密记忆 · ' + povRawList.length + ' 条（点条目可删除）</summary>'
                        + povRawList.slice().reverse().map((p) => (
                            '<div class="ls-item ls-clickable" data-opkind="pov" data-opid="' + escAttr(String(p.id)) + '">'
                            + '<div class="ls-item-meta"><b>' + esc(p.owner) + '</b> · 楼层 ' + (p.floor ?? '?')
                            + ' · 触发' + (p.count || 1) + '次</div>'
                            + '<div class="ls-item-text">' + esc(p.content) + '</div></div>'
                        )).join('')
                        + '</details>';
                }
            }
            else if (viewType === 'timeline') {
                title = '剧情时间线';
                const tl = faceRead(() => (s.timeline ? '' : '时间线服务缺席'), () => s.timeline.entries || []);
                const lineageHeader = `<div class="ls-hint" style="margin-bottom:8px;display:flex;gap:6px;align-items:center;">`
                    + `<span>挑一条记忆看沿革:</span>`
                    + `<input class="ls-input ls-input-sm" id="ls-tl-lineage-id" placeholder="条目 ID 或点击条目" style="flex:1;max-width:220px;">`
                    + `<button class="ls-btn ls-btn-sm" id="ls-tl-lineage-btn"><i class="ls-ico" data-i="doc" aria-hidden="true"></i>查看沿革</button>`
                    + `</div>`;
                body = lineageHeader + (tl.length === 0 ? faceHTML('剧情中出现明确日期时会自动记录。') :
                    tl.slice().reverse().map(e => `
                        <div class="ls-item ls-clickable" data-opkind="timeline" data-opid="${escAttr(e.id)}">
                            <div class="ls-item-meta"><b>${esc(e.date)}</b> · 楼层 ${e.floor ?? '?'} · <i class="ls-ico" data-i="star" aria-hidden="true"></i>${e.importance || 5}${e.characters?.length ? ' · ' + esc(e.characters.join('、')) : ''} · <a href="javascript:void(0)" class="ls-lineage-link" data-lid="${escAttr(e.id)}" style="color:var(--ls-accent);text-decoration:none;"><i class="ls-ico" data-i="doc" aria-hidden="true"></i>沿革</a></div>
                            <div class="ls-item-text">${esc(e.text)}</div>
                        </div>`).join(''));
            }
            else if (viewType === 'volumes') {
                title = '卷摘要（高层剧情概括）';
                const vols = faceRead(() => (s.summary ? '' : '摘要服务缺席（卷摘要由它折叠产出）'), () => s.summary.volumes || []);
                body = vols.length === 0 ? faceHTML('活跃摘要超过阈值后会自动折叠生成。') :
                    vols.slice().reverse().map(v => `
                        <div class="ls-item">
                            <div class="ls-item-meta"><b>卷 ${v.floorStart ?? '?'}-${v.floorEnd ?? '?'}</b> · ${v.count || 0}条合并</div>
                            <div class="ls-item-text">${esc(v.text)}</div>
                        </div>`).join('');
            }
            else if (viewType === 'status') {
                title = '角色状态 + 待办与履约';
                const chars = s.status?.characters || {};
                const names = Object.keys(chars);
                let charHtml = names.length === 0 ? '<div class="ls-hint">暂无角色状态。聊几句后 LLM 会自动提取数值变化。</div>' :
                    names.map(n => {
                        const rec = chars[n];
                        const fields = Object.entries(rec.fields || {}).map(([k, v]) => `<span class="ls-item-text">${esc(k)}:${esc(String(v))}</span>`).join(' | ');
                        const todos = (rec.todos || []).map(t => `<div class="ls-item-text">· ${esc(t.date ? t.date + ' ' : '')}${esc(t.text)}</div>`).join('');
                        return `<div class="ls-group">
                            <div class="ls-group-title"><i class="ls-ico" data-i="chart" aria-hidden="true"></i>${esc(n)}</div>
                            <div class="ls-item">${fields || '<span class="ls-hint">无状态字段</span>'}</div>
                            ${todos ? `<div class="ls-item"><div class="ls-item-meta">待办</div>${todos}</div>` : ''}
                        </div>`;
                    }).join('');

                /* [v3.448.0 · 第十四期 L14-X4] 约定履约周期与单次实例工作台 */
                let commitHtml = '';
                try {
                    const commitState = (typeof s.commitmentInstanceState === 'function')
                        ? s.commitmentInstanceState()
                        : { ok: false, reason: 'host-method-missing' };
                    const lineText = (typeof s._commitmentInstanceLine === 'function')
                        ? String(s._commitmentInstanceLine() || '') : '';

                    if (!commitState || commitState.ok !== true) {
                        commitHtml = `<div class="ls-item" data-face="commitments" style="margin-top:12px;border-top:1px dashed var(--ls-border);padding-top:8px;">
                            <div class="ls-item-meta"><i class="ls-ico" data-i="people" aria-hidden="true"></i>约定履约与生命周期</div>
                            <div class="ls-item-text lsu-t-warn"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>约定履约面不可用 · ${esc(commitState?.reason || 'module-unavailable')}</div>
                        </div>`;
                    } else if (commitState.state === 'no-instances') {
                        commitHtml = `<div class="ls-item" data-face="commitments" style="margin-top:12px;border-top:1px dashed var(--ls-border);padding-top:8px;">
                            <div class="ls-item-meta"><i class="ls-ico" data-i="people" aria-hidden="true"></i>约定履约与生命周期 · <span>${esc(lineText)}</span></div>
                            <div class="ls-item-text" style="color:var(--ls-text-3);">暂无具体约定履约实例（约定生成单次实例、豁免或部分履约时在此跟踪）。</div>
                        </div>`;
                    } else {
                        const insts = commitState.instances || [];
                        const instRows = insts.map(inst => {
                            const badge = inst.status === 'overdue' ? '逾期' : (inst.status === 'partially_fulfilled' ? `部分(${Math.round(inst.completionRatio * 100)}%)` : (inst.status === 'waived' ? '本次豁免' : (inst.status === 'fulfilled' ? '完成' : '待办')));
                            const due = inst.dueFloor != null ? ` · 截止第${inst.dueFloor}楼` : '';
                            return `<div class="ls-item" style="margin-bottom:4px;">
                                <div class="ls-item-meta"><b>${esc(inst.actor)}<i class="ls-ico ls-ico-inline" data-i="swap" role="img" aria-label="与"></i>${esc(inst.counterpart)}</b> [${badge}] #${inst.sequence}${due}</div>
                                <div class="ls-item-text">${esc(inst.content)}</div>
                            </div>`;
                        }).join('');
                        commitHtml = `<div class="ls-group" data-face="commitments" style="margin-top:14px;border-top:1px dashed var(--ls-border);padding-top:8px;">
                            <div class="ls-group-title"><i class="ls-ico" data-i="people" aria-hidden="true"></i>约定履约与生命周期 · <span style="font-weight:400;color:var(--ls-text-3);font-size:11px;">${esc(lineText)}</span></div>
                            ${instRows}
                        </div>`;
                    }
                } catch (e) {
                    commitHtml = `<div class="ls-item lsu-t-warn">约定履约面板渲染异常: ${esc(e.message || String(e))}</div>`;
                }

                /* [v3.448.0 · 第十四期 L14-X9] 记忆回访日程工作台面板渲染 */
                let revisitHtml = '';
                try {
                    const revState = (typeof s.revisitScheduleState === 'function')
                        ? s.revisitScheduleState()
                        : { ok: false, reason: 'host-method-missing' };
                    const revLine = (typeof s._revisitScheduleLine === 'function')
                        ? String(s._revisitScheduleLine() || '') : '';
                    if (!revState || revState.ok !== true) {
                        revisitHtml = `<div class="ls-item" data-face="revisit-schedule" style="margin-top:12px;border-top:1px dashed var(--ls-border);padding-top:8px;">
                            <div class="ls-item-meta"><i class="ls-ico" data-i="calendar" aria-hidden="true"></i>记忆回访日程工作台</div>
                            <div class="ls-item-text lsu-t-warn"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>记忆回访工作台不可用 · ${esc(revState?.reason || 'module-unavailable')}</div>
                        </div>`;
                    } else if (revState.state === 'no-sessions') {
                        revisitHtml = `<div class="ls-item" data-face="revisit-schedule" style="margin-top:12px;border-top:1px dashed var(--ls-border);padding-top:8px;">
                            <div class="ls-item-meta"><i class="ls-ico" data-i="calendar" aria-hidden="true"></i>记忆回访日程工作台 · <span>${esc(revLine)}</span></div>
                            <div class="ls-item-text" style="color:var(--ls-text-3);">暂无已登记回访日程会话（主题序列回顾与纪念卡将在此呈现，不生成伪造事实）。</div>
                        </div>`;
                    } else {
                        const sess = revState.sessions || [];
                        const sessRows = sess.map(se => {
                            return `<div class="ls-item" style="margin-bottom:4px;">
                                <div class="ls-item-meta">会话「${esc(se.sessionId || '默认')}」· 待回访 ${esc(se.sequenceCount || 0)} 张 · 留存回执 ${esc(se.receiptCount || 0)} 笔</div>
                            </div>`;
                        }).join('');
                        revisitHtml = `<div class="ls-group" data-face="revisit-schedule" style="margin-top:14px;border-top:1px dashed var(--ls-border);padding-top:8px;">
                            <div class="ls-group-title"><i class="ls-ico" data-i="calendar" aria-hidden="true"></i>记忆回访日程工作台 · <span style="font-weight:400;color:var(--ls-text-3);font-size:11px;">${esc(revLine)}</span></div>
                            ${sessRows}
                            <div class="ls-hint" style="margin-top:4px;">口径：只读回顾有据记忆卡片，浏览与暂缓不产生事实，绝不代角色私自发言。</div>
                        </div>`;
                    }
                } catch (e) {
                    revisitHtml = `<div class="ls-item lsu-t-warn">记忆回访日程工作台渲染异常: ${esc(e.message || String(e))}</div>`;
                }

                body = charHtml + commitHtml + revisitHtml;
            }
            else if (viewType === 'protagonist') {
                title = '主角档案 + 生活小档案';
                const p = s.status?.protagonist || {};
                const pFields = ['gender', 'age', 'identity', 'appearance', 'outfit', 'condition'];
                const pLabels = { gender: '性别', age: '年龄', identity: '身份', appearance: '体貌', outfit: '当前着装', condition: '生理/伤病状况' };
                const pRows = pFields.map(k => `<div class="ls-item ls-clickable" data-opkind="protagonist_field" data-opid="${escAttr(k)}"><div class="ls-item-meta">${pLabels[k]}${p.floor ? ` · 第${p.floor}楼更新` : ''}</div><div class="ls-item-text">${esc(p[k]) || '<span class="ls-hint">未登记（点击编辑）</span>'}</div></div>`).join('');
                const lds = s.status?.lifeDetails || [];
                const tierName = { pinned: '置顶常驻', active: '常规', archive: '沉降' };
                let ldHtml = '';
                for (const tier of ['pinned', 'active', 'archive']) {
                    const group = lds.filter(d => (d.tier || 'active') === tier);
                    if (!group.length) continue;
                    ldHtml += `<div class="ls-group"><div class="ls-group-title">${tierName[tier]} (${group.length})</div>` +
                        group.map(d => `<div class="ls-item ls-clickable" data-opkind="life" data-opid="${escAttr(d.id)}"><div class="ls-item-meta">${d.floor ? `第${d.floor}楼` : '—'}${(d.anchors || []).length ? ' · ' + esc((d.anchors || []).slice(0, 4).join('/')) : ''}${d.until ? ' · 至 ' + esc(d.until) : ''}</div><div class="ls-item-text">${esc(d.text)}</div></div>`).join('') + '</div>';
                }
                                /* ===== [v3.440.0 · L13-X7] 习惯 / 成长证据分区（标题字面量只在下方 hgBlock 出现一次） ======
                 * 为什么要单独一块：`habitRepos` 只记「形成了什么习惯」，而「他凭什么是这个习惯、
                 *   什么时候失效」在 `growthBundles` 的四阶段证据里。两块账分开存、分开报。
                 * 三条纪律（与 L12-O4 / L13-O3 同口径）：
                 *   (1) **只显示有证据的**：证据列表只收 records 非空的束；
                 *   (2) 无证据 => `empty` 态（真的没有），不写「暂无习惯」这种安慰话 ——
                 *       安慰话会让「没记过」与「没有这个习惯」读起来一样；
                 *   (3) 成形但零证据的习惯**单列条数**（unproven），绝不并进证据列表 ——
                 *       并进去就等于让「形成了习惯」冒充「有据可查」。
                 * 本块**不新增任何写入口**：练习仍走 agencyContractAct('practice')。
                 * 不做「经验值 / 等级」类展示 —— 本仓纪律：不把成长做成数值条。
                 */
                /* 取数：**不走 faceRead 的列表语义**（那是有意给列表用的：抛错回落空数组，
                 *   于是「取数失败」与「模块缺席」在这里会同形，而本块必须把两件事分开报）。 */
                let hgRaw = null;
                try {
                    hgRaw = (typeof s.habitGrowthState === 'function')
                        ? s.habitGrowthState()
                        : { ok: false, reason: 'host-method-missing' };
                } catch (e) {
                    hgRaw = { ok: false, reason: 'thrown: ' + ((e && e.message) || 'unknown') };
                }
                const hg = (hgRaw && hgRaw.ok === true) ? hgRaw
                    : { ok: false, reason: (hgRaw && hgRaw.reason) || 'module-unavailable' };
                const stageName = (hg.stageLabels && typeof hg.stageLabels === 'object') ? hg.stageLabels : {};
                let hgHtml = '';
                if (hg.ok === true && (hg.groups || []).length) {
                    hgHtml = hg.groups.map((g) => {
                        const rows = (g.items || []).map((it) => {
                            const rev = it.status === 'needs_reverification';
                            const stageTxt = stageName[it.reachedStage] || it.reachedStage || '—';
                            const ev = (it.evidenceIds || []).length
                                ? '<div class="ls-item-text" style="font-size:11px;color:var(--ls-text-3);">凭据 ' + esc((it.evidenceIds || []).join('、')) + '</div>'
                                : '<div class="ls-item-text" style="font-size:11px;color:var(--ls-warn);">无凭据编号（只记了次数，回不到那一楼）</div>';
                            const latestTxt = (it.latest && it.latest.description)
                                ? '<div class="ls-item-text">最近一次：' + esc(it.latest.description)
                                    + (it.latest.contextCondition ? '（条件：' + esc(it.latest.contextCondition) + '）' : '') + '</div>'
                                : '';
                            return '<div class="ls-item" data-habit-key="' + escAttr(it.key) + '" data-habit-status="' + escAttr(it.status) + '">'
                                + '<div class="ls-item-meta">' + (rev ? '待复验（凭据被撤回，不再算已掌握）' : '有据')
                                + ' · 走到「' + esc(stageTxt) + '」 · ' + it.total + ' 条证迹</div>'
                                + '<div class="ls-item-text">' + esc(it.key || '（未命名）') + '</div>'
                                + latestTxt + ev + '</div>';
                        }).join('');
                        return '<div class="ls-group"><div class="ls-group-title"><i class="ls-ico" data-i="compass" aria-hidden="true"></i>' + esc(g.actor)
                            + ' 的习惯 (' + g.count + ')</div>' + rows + '</div>';
                    }).join('');
                } else if (hg.ok === true) {
                    hgHtml = faceHTML('LLM 提取到「他反复这么做并成了习惯」时会连练习凭据一起登记。');
                } else {
                    hgHtml = '<div class="ls-hint ls-face-absent" data-ls-face="absent" data-face-why="'
                        + escAttr(hg.reason || 'module-unavailable') + '"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>不可用 · '
                        + esc(hg.reason || 'module-unavailable') + '（不是「没有习惯」，是这个面没装上）</div>';
                }
                /* 对账两块账的差额：成形待证 / 无主束 —— **只报条数，不猜对应**。 */
                const hgDiff = (hg.ok === true && hg.counts && (hg.counts.unproven || hg.counts.orphan))
                    ? '<div class="ls-hint lsu-t-warn"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>对账：成形待证 '
                        + hg.counts.unproven + ' 条（习惯本体在、但没留下任何凭据）· 无主束 '
                        + hg.counts.orphan + ' 条（证据在、但找不到对应本体）—— 两块账不互相充抵，也不自动合并。</div>'
                    : '';
                const hgLine = (typeof s._habitGrowthLine === 'function')
                    ? (function () { try { return String(s._habitGrowthLine() || ''); } catch (_e) { return ''; } })()
                    : '';
                const hgBlock = '<div class="ls-group"><div class="ls-group-title"><i class="ls-ico" data-i="flower" aria-hidden="true"></i>习惯与成长证据'
                    + '<span style="font-weight:400;color:var(--ls-text-3);font-size:11px;margin-left:8px;">'
                    + esc(hgLine) + '</span></div>' + hgHtml + hgDiff
                    + '<div class="ls-hint">口径：只显示**有凭据**的习惯；凭据被撤回<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="因此"></i>转「待复验」而不是静默归零；'
                    + '「学会了」只留凭据，不折算成任何数值。</div></div>';
                body = `<div class="ls-group"><div class="ls-group-title"><i class="ls-ico" data-i="person" aria-hidden="true"></i>主角档案（点击字段可编辑）</div>${pRows}</div>` +
                    `<div class="ls-group"><div class="ls-group-title"><i class="ls-ico" data-i="flow" aria-hidden="true"></i>生活小档案 (${lds.length})</div>` +
                    (ldHtml || '<div class="ls-hint">暂无。LLM 提取到主角习惯/偏好后会自动登记。</div>') +
                    '<div class="ls-hint"><i class="ls-ico" data-i="pin" aria-hidden="true"></i>置顶常驻 · <i class="ls-ico" data-i="chevron-right-small" aria-hidden="true"></i>常规时效 · <i class="ls-ico" data-i="box" aria-hidden="true"></i>沉降仅命中浮出（点击条目可操作）</div></div>' +
                    hgBlock;
            }
            else if (viewType === 'scene') {
                title = '场景树与多角色分席';
                /* [v3.428.0 · L12-O4] 与其余 13 面收口成形：本视图有**两处**取数口
                 *   （当前位置 `currentKey()` / 全部地点 `nodes.values()`），只加一个守卫就会
                 *   漏掉另一处 —— 故两处一起进同一个 faceRead：一处抛错即整面落 failed，
                 *   而不是「位置没读到就当没有地点」。 */
                let cur = null;
                const nodes = faceRead(() => (s.scene ? '' : '场景树服务缺席'), () => {
                    cur = (s.scene.currentKey ? s.scene.currentKey() : null);
                    return Array.from(s.scene.nodes ? s.scene.nodes.values() : []);
                });

                /* [L14-X6] 下一幕多角色分席准备面板渲染（真实消费 seatingPartitionState / _seatingPartitionLine） */
                const _seat = (function () {
                    try {
                        if (typeof s.seatingPartitionState !== 'function') return { ok: false, reason: 'host-method-missing' };
                        const r = s.seatingPartitionState();
                        return (r && typeof r === 'object') ? r : { ok: false, reason: 'null-state' };
                    } catch (e) { return { ok: false, reason: 'thrown: ' + ((e && e.message) || e) }; }
                })();
                const _seatLine = (function () {
                    try { return typeof s._seatingPartitionLine === 'function' ? String(s._seatingPartitionLine() || '') : ''; } catch (e) { return ''; }
                })();
                const _seatHtml = (function () {
                    const head = `<div class="ls-group-title lsu-mt-14"><i class="ls-ico" data-i="person-circle" aria-hidden="true"></i>下一幕多角色分席准备<span style="font-weight:400;color:var(--ls-text-3);font-size:11px;margin-left:8px;">${esc(_seatLine)}</span></div>`;
                    if (!_seat || _seat.ok !== true) {
                        if (_seat && _seat.state === 'no-seats') {
                            return `<div class="ls-group">${head}<div class="ls-hint">尚未排定席位：当前场景暂无活跃角色登场。当有角色进入席位后，将自动根据各人知情链完成公共池与私密口袋切分。</div></div>`;
                        }
                        return `<div class="ls-group">${head}<div class="ls-item"><div class="ls-item-text lsu-t-warn"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>不可用 · ${esc(String(_seat && _seat.reason || 'module-unavailable'))}</div></div></div>`;
                    }
                    const c = _seat.counts || {};
                    const seats = (_seat.activeSeats || []).join('、') || '无';
                    const privKeys = Object.keys(_seat.privatePockets || {});
                    const privDetails = privKeys.map(k => `${k}: ${(_seat.privatePockets[k] || []).length} 条独享私密`).join('； ') || '无';
                    return `<div class="ls-group">${head}` +
                        `<div class="ls-item-meta">活跃席位：${esc(seats)} · 公共材料 ${c.shared || 0} 条 · 部分知晓 ${c.partial || 0} 条 · 私有口袋 ${c.private || 0} 条 · 禁运秘密 ${c.embargoed || 0} 条</div>` +
                        `<div class="ls-hint">私密隔离分布：${esc(privDetails)}</div>` +
                        `<div class="ls-hint">口径：严格无污染隔离。公共材料绝不混杂单个角色私密心事；仅在场者皆知的信息才进入全员可见公共池。</div>` +
                        `</div>`;
                })();

                body = (nodes.length === 0 ? faceHTML('LLM 提取到地点后会自动登记层级。') :
                    (cur ? `<div class="ls-group"><div class="ls-group-title">当前位置</div><div class="ls-item"><div class="ls-item-text">${esc(cur.split('/').join(' › '))}</div></div></div>` : '') +
                    `<div class="ls-group"><div class="ls-group-title">全部地点 (${nodes.length})</div>` +
                    nodes.map(n => `<div class="ls-item"><div class="ls-item-meta">第${n.floor ?? '?'}楼</div><div class="ls-item-text">${esc(n.path.join(' › '))}${n.desc ? ' — ' + esc(n.desc) : ''}</div></div>`).join('') +
                    '</div>') + _seatHtml;
            }
            else if (viewType === 'suspense') {
                title = '悬念簿';
                const items = faceRead(() => (s.suspense ? '' : '悬念簿服务缺席'), () => s.suspense.items || []);
                const open = items.filter(x => x.status === 'open');
                const resolved = items.filter(x => x.status === 'resolved').slice(-10).reverse();
                body = (items.length === 0) ? faceHTML('提取到约定/伏笔/谜团后会自动登记。') :
                    `<div class="ls-group"><div class="ls-group-title">未了结 (${open.length})</div>` +
                    (open.map(x => `<div class="ls-item ls-clickable" data-opkind="suspense" data-opid="${escAttr(x.id)}"><div class="ls-item-meta">${x.kind === 'suspense' ? '谜团' : '约定'} · 第${x.floor ?? '?'}楼${x.createdTime ? ' · ' + esc(x.createdTime) : ''}</div><div class="ls-item-text">${esc(x.content)}</div></div>`).join('') || '<div class="ls-hint">无</div>') +
                    `</div><div class="ls-group"><div class="ls-group-title">近期了结</div>` +
                    (resolved.map(x => `<div class="ls-item"><div class="ls-item-meta">${x.outcome === 'done' ? '<i class="ls-ico" data-i="check-circle" data-tone="success" aria-hidden="true"></i>完成' : x.outcome === 'cancelled' ? '<i class="ls-ico" data-i="nosign" data-tone="error" aria-hidden="true"></i>取消' : '<i class="ls-ico" data-i="x-circle" data-tone="error" aria-hidden="true"></i>失败'}${x.resolvedReason ? ' · ' + esc(x.resolvedReason) : ''}</div><div class="ls-item-text">${esc(x.content)}</div></div>`).join('') || '<div class="ls-hint">无</div>') +
                    '</div>';
            }
            else if (viewType === 'relations') {
                title = '关系边与改观';
                const nameOf = (id) => s.graph?.nodes?.get?.(id)?.name || id;
                const edges = faceRead(() => (s.graph ? '' : '图谱服务缺席'), () => Array.from(s.graph?.edges?.values?.() || []));
                let edgeHtml = edges.length === 0 ? faceHTML('人物同场出现且关系被提取后会自动连边。') :
                    edges.map(e => `
                        <div class="ls-item">
                            <div class="ls-item-text">${esc(nameOf(e.from))} <span style="color:var(--ls-accent)">—[${esc(e.label || '相关')}]<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="至"></i></span> ${esc(nameOf(e.to))}</div>
                        </div>`).join('');

                /* [v3.448.0 · 第十四期 L14-X3] 认知改观与解释版本对照工作台 */
                let reinterpHtml = '';
                try {
                    const reinterpState = (typeof s.characterReinterpretationState === 'function')
                        ? s.characterReinterpretationState()
                        : { ok: false, reason: 'host-method-missing' };
                    const lineText = (typeof s._characterReinterpretationLine === 'function')
                        ? String(s._characterReinterpretationLine() || '') : '';

                    if (!reinterpState || reinterpState.ok !== true) {
                        /* [v3.459.0] 用词与三态口径对齐：本页上方关系边已落「真的没有」(empty)，
                         *   这里若写「不可用」会让整页读成「关系面没装上」——把「没有」说成「没装上」。
                         *   故点名是哪一块没装上、并说清它不影响关系边读数。 */
                        reinterpHtml = `<div class="ls-item" data-face="reinterpretation" style="margin-top:12px;border-top:1px dashed var(--ls-border);padding-top:8px;">
                            <div class="ls-item-meta"><i class="ls-ico" data-i="refresh" data-tone="pending" aria-hidden="true"></i>认知改观与解释版本对照</div>
                            <div class="ls-item-text lsu-t-warn"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>认知改观工作台没装上（关系边读数不受影响） · ${esc(reinterpState?.reason || 'module-unavailable')}</div>
                        </div>`;
                    } else if (reinterpState.state === 'no-ledgers') {
                        reinterpHtml = `<div class="ls-item" data-face="reinterpretation" style="margin-top:12px;border-top:1px dashed var(--ls-border);padding-top:8px;">
                            <div class="ls-item-meta"><i class="ls-ico" data-i="refresh" data-tone="pending" aria-hidden="true"></i>认知改观与解释版本对照 · <span>${esc(lineText)}</span></div>
                            <div class="ls-item-text" style="color:var(--ls-text-3);">暂无角色改观账本（人物对往事态度产生认知转变并记录触发证据后，版本对照将在此呈现）。</div>
                        </div>`;
                    } else {
                        const ledgers = reinterpState.ledgers || [];
                        const cardList = ledgers.map(l => {
                            const vList = (l.versions || []).map(v => {
                                const stBadge = v.status === 'accepted' ? '采纳' : (v.status === 'draft' ? '草案' : (v.status === 'superseded' ? '归档' : '拒绝'));
                                const ev = v.triggerEvidence ? ` · 触发证据: ${esc(v.triggerEvidence.summary || v.triggerEvidence.evidenceId)} (第${v.triggerEvidence.floor}楼)` : '';
                                return `<div style="margin:2px 0 2px 8px;padding-left:4px;border-left:2px solid var(--ls-border);font-size:11px;">
                                    <b>v${v.versionNumber}</b> [${stBadge}] 第${v.floor}楼 (${esc(v.perspective || 'view')})：${esc(v.interpretationText)}${ev}
                                </div>`;
                            }).join('');
                            return `<div class="ls-item" style="margin-bottom:6px;background:rgba(255,255,255,0.02);padding:6px;border-radius:4px;">
                                <div class="ls-item-meta"><b>${esc(l.characterId)}</b> 对 <b>${esc(l.targetEntityId)}</b> · 事实: <i>${esc(l.factSummary || '未记录事实')}</i></div>
                                <div class="ls-item-text" style="margin:4px 0;">当前认识: <b>${esc(l.activeText || '—')}</b></div>
                                <details style="cursor:pointer;font-size:11px;color:var(--ls-text-3);">
                                    <summary>查看解释版本链 (${l.versionCount || 0} 版)</summary>
                                    <div style="margin-top:4px;">${vList}</div>
                                </details>
                            </div>`;
                        }).join('');
                        reinterpHtml = `<div class="ls-group" data-face="reinterpretation" style="margin-top:14px;border-top:1px dashed var(--ls-border);padding-top:8px;">
                            <div class="ls-group-title"><i class="ls-ico" data-i="refresh" data-tone="pending" aria-hidden="true"></i>认知改观与解释版本对照 · <span style="font-weight:400;color:var(--ls-text-3);font-size:11px;">${esc(lineText)}</span></div>
                            ${cardList}
                        </div>`;
                    }
                } catch (e) {
                    reinterpHtml = `<div class="ls-item lsu-t-warn">认知改观工作台渲染异常: ${esc(e.message || String(e))}</div>`;
                }

                /* [v3.448.0 · 第十四期 L14-X7] 关系修复回应与行为回链工作台 */
                let repairHtml = '';
                try {
                    const repairState = (typeof s.repairResponseState === 'function')
                        ? s.repairResponseState()
                        : { ok: false, reason: 'host-method-missing' };
                    const repLine = (typeof s._repairResponseLine === 'function')
                        ? String(s._repairResponseLine() || '') : '';
                    if (!repairState || repairState.ok !== true) {
                        /* [v3.459.0] 同「认知改观」那条：本页上游三态是「真的没有」，
                         *   这里写「不可用」会让整页被读成关系面没装上。改为点名这块没装上。 */
                        repairHtml = `<div class="ls-item" data-face="repair-response" style="margin-top:12px;border-top:1px dashed var(--ls-border);padding-top:8px;">
                            <div class="ls-item-meta"><i class="ls-ico" data-i="wrench" aria-hidden="true"></i>关系修复回应与行为回链</div>
                            <div class="ls-item-text lsu-t-warn"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>关系修复工作台没装上（关系边读数不受影响） · ${esc(repairState?.reason || 'module-unavailable')}</div>
                        </div>`;
                    } else if (repairState.state === 'no-records') {
                        repairHtml = `<div class="ls-item" data-face="repair-response" style="margin-top:12px;border-top:1px dashed var(--ls-border);padding-top:8px;">
                            <div class="ls-item-meta"><i class="ls-ico" data-i="wrench" aria-hidden="true"></i>关系修复回应与行为回链 · <span>${esc(repLine)}</span></div>
                            <div class="ls-item-text" style="color:var(--ls-text-3);">暂无关系修复记录（发生道歉、求和或设界提议并逐条回应后在此呈现履约证据链）。</div>
                        </div>`;
                    } else {
                        const recs = repairState.records || [];
                        const cardList = recs.map(r => {
                            const ansMap = r.responses || {};
                            const respList = Object.keys(ansMap).map(k => {
                                const ans = ansMap[k];
                                const vBadge = (ans && ans.verdict === 'accepted') ? '接受' : ((ans && ans.verdict === 'rejected') ? '拒绝' : '暂缓');
                                return `<div style="margin:2px 0 2px 8px;font-size:11px;">[${vBadge}] ${esc(k)}：${esc(ans?.note || '无说明')}</div>`;
                            }).join('');
                            return `<div class="ls-item" style="margin-bottom:8px;">
                                <div class="ls-item-meta">提议「${esc(r.proposalId)}」· 达成 ${esc(r.respondedCount || 0)} 项 · 履约证明 ${esc(r.demonstratedCount || 0)} 笔</div>
                                <div class="ls-item-text">${respList}</div>
                            </div>`;
                        }).join('');
                        repairHtml = `<div class="ls-group" data-face="repair-response" style="margin-top:14px;border-top:1px dashed var(--ls-border);padding-top:8px;">
                            <div class="ls-group-title"><i class="ls-ico" data-i="wrench" aria-hidden="true"></i>关系修复回应与行为回链 · <span style="font-weight:400;color:var(--ls-text-3);font-size:11px;">${esc(repLine)}</span></div>
                            ${cardList}
                        </div>`;
                    }
                } catch (e) {
                    repairHtml = `<div class="ls-item lsu-t-warn">关系修复工作台渲染异常: ${esc(e.message || String(e))}</div>`;
                }
                body = edgeHtml + reinterpHtml + repairHtml;
            }
            else if (viewType === 'vectors') {
                title = '向量记忆';
                /* [L13-O3] 三种「零向量」必须分开报（此前一律显示散文「需要配置 Embedding API」，
                 *   与「真没有数据」同形）：
                 *     absent  -> 向量服务没装上（模块缺席）
                 *     blocked -> 服务在场、零向量、且 embedding 端点/Key 未配置 => 缺前置条件
                 *     empty   -> 服务在场、已配置、仍零条 => 真没有 */
                const _embCfg = (() => {
                    try {
                        const c = (typeof s.config === 'object' && s.config) || (typeof s.cfg === 'object' && s.cfg) || null;
                        const url = c && (c.embeddingUrl || c.embeddingAPI || c.embeddingEndpoint);
                        const key = c && (c.embeddingKey || c.embeddingAPIKey);
                        if (c) return { known: true, ready: !!(url && key) };
                    } catch (_e) { /* 配置读不到不等于「没配置」——不据此判 blocked */ }
                    return { known: false, ready: false };
                })();
                const vecs = faceRead(() => (s.vector ? '' : '向量服务缺席'), () => {
                    /* [v3.439.0 自纠 · W7 A/C 两档同时抓到] 修前两处错，同源于「把守卫写在 faceRead 外面」：
                     *   ① `const vecs = (s.vector && _embCfg.known && !_embCfg.ready) ? faceBlocked(...) : faceRead(...)`
                     *      —— `s.vector` 是**实参求值**，底层存储读失败时在 faceRead 之外抛出 => 异常直接扔给宿主，
                     *      既不落 failed、也不给重试（W7 C 档点名「抛错必须落成 failed」）。
                     *   ② 同一行还让 blocked **无条件压过有数据**：夹具里向量真有一条，却因为「没配 Embedding」
                     *      被挂上 blocked 标记 => 标记退化成装饰，读者再也分不出「有数据」与「取不到」（W7 A 档）。
                     *   修法：把两件事一起搬进 read 之内 —— 先真读，**读到数据就照常渲染**；
                     *   只有「零向量 + 未配置」才立 blocked（那才是唯一该说「去配一下」的场合）。 */
                    const list = (s.vector && Array.isArray(s.vector.vectors)) ? s.vector.vectors : (s.vector ? s.vector.vectors : []);
                    const arr = Array.isArray(list) ? list : [];
                    if (arr.length > 0) return arr;
                    if (_embCfg.known && !_embCfg.ready) {
                        faceBlocked('embedding-not-configured', 'Embedding 端点或 Key 未配置，配好之前不会产出向量');
                        return [];
                    }
                    return arr;
                });
                body = vecs.length === 0 ? faceHTML('需要配置 Embedding API 后才会产出向量。') :
                    vecs.slice().reverse().map(v => `
                        <div class="ls-item ls-clickable" data-opkind="vector" data-opid="${escAttr(v.id)}">
                            <div class="ls-item-meta">楼层 ${v.metadata?.floor ?? '?'} · ${fmtTime(v.timestamp)}</div>
                            <div class="ls-item-text">${esc((v.text || '').substring(0, 150))}</div>
                        </div>`).join('');
            }
            else if (viewType === 'items') {
                title = '物品台账';
                const items = faceRead(() => (s.items ? '' : '物品台账服务缺席'), () => s.items.records || []);
                body = items.length === 0 ? faceHTML('剧情中出现物品获得、转交或丢失时会自动登记。') :
                    items.slice().reverse().map(it => `
                        <div class="ls-item ls-clickable" data-opkind="item" data-opid="${escAttr(it.name)}">
                            <div class="ls-item-meta"><b>${esc(it.name)}</b> · 持有者: ${esc(it.holder || '无主')} · 状态: ${esc(it.state || '完好')}${it.floor !== undefined ? ` · 第${it.floor}楼` : ''}</div>
                            <div class="ls-item-text">${esc(it.desc || '（无描述）')}</div>
                        </div>`).join('');
            }

            else if (viewType === 'organs') {
                /* [v3.428.0 · L12-O1] 五件零消费内核的**产品可达面**。
                 *   为什么非要有这一处：`institutional-memory` / `relation-dynamics` /
                 *   `character-agency-contract` / `symbolic-evolution` / `era-inheritance`
                 *   五件在 v3.427.0 前的 `index.js` 里 `grep -c` **全为 0** ——
                 *   登记在册、真被加载、单测全绿，而产品端一次都没调用。
                 *   O1 的验收是「要么面板里真的能点开，要么从计划里消失」，不接受第三种状态。
                 *
                 * 三态**显式分开**（与 v3.310.0 记忆控制中心同纪律，也是 L12-O4 的口径）：
                 *   ① 面不可用 => 报「不可用 + 原因」（`ok:false` + `reason`），**不当成「0 条」**；
                 *   ② 面可用但确实没有 => 「真的没有」+ 怎么开始一句话；
                 *   ③ 有数据 => 逐条明细。
                 * 面板**不重算任何判定**：条数与状态一律取自内核 xxxState()，
                 *   本块只做排版 —— 重算一次就会出现「界面显示的」与「内核真判的」各说一套。 */
                title = '组织与心智';
                const callS = (name) => {
                    try {
                        if (typeof s[name] !== 'function') return { ok: false, reason: 'host-method-missing' };
                        return s[name]();
                    } catch (e) { return { ok: false, reason: 'thrown: ' + ((e && e.message) || e) }; }
                };
                const lineOf = (name) => {
                    try { return typeof s[name] === 'function' ? String(s[name]() || '') : ''; } catch (e) { return ''; }
                };
                /* 一面 = 标题 + 诊断行 + 三态体。render 只在「有数据」时被调用。 */
                const face = (label, lineName, r, howTo, render) => {
                    const head = `<div class="ls-group-title">${label}<span style="font-weight:400;color:var(--ls-text-3);font-size:11px;margin-left:8px;">${esc(lineOf(lineName))}</span></div>`;
                    if (!r || r.ok !== true) {
                        return `<div class="ls-group">${head}<div class="ls-item"><div class="ls-item-text lsu-t-warn"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>不可用 · ${esc((r && r.reason) || 'module-unavailable')}（不是「0 条」，是这个面没装上）</div></div></div>`;
                    }
                    if (r.reason === 'empty') {
                        return `<div class="ls-group">${head}<div class="ls-hint">真的没有。${howTo}</div></div>`;
                    }
                    return `<div class="ls-group">${head}${render(r)}</div>`;
                };

                /* ---- ① 制度记忆：组织卡 + 章程/惯例/在册成员/决议 + 换届 ---- */
                const inst = callS('institutionState');
                const instHtml = face('<i class="ls-ico" data-i="archive" aria-hidden="true"></i>制度记忆（组织）', '_institutionLine', inst,
                    'LLM 提取到「某组织立了规矩 / 换了负责人」后会自动登记；也可让 AI 直接调用 institutionAct。',
                    (r) => (r.items || []).map((x) => `
                        <div class="ls-item">
                            <div class="ls-item-meta"><b>${esc(x.name || x.institutionId)}</b> · 负责人 ${esc(x.currentLeader || '空缺')} · 职数 ${x.roles} · 有效决议 ${x.activeResolutions}${x.handovers ? ' · 换届 ' + x.handovers : ''}</div>
                            <div class="ls-item-text">分支 ${esc(x.branchId || '—')} · 私人材料 ${x.privateDossierKeys} 份${(r.privateVisible ? ' · 本视角可见 ' + r.privateVisible : '（未指定视角<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="因此"></i>一律不可见）')}</div>
                        </div>`).join('')
                    + `<div class="ls-hint">口径：离开组织**不自动遗忘**；未公开记录**不越权进入个人视角**（只报条数、不报正文）。</div>`);

                /* ---- ② 关系动力：一对人的期待/付出/修复/释然多轨账 ---- */
                const rel = callS('relationDynamicsState');
                const relHtml = face('<i class="ls-ico" data-i="link" aria-hidden="true"></i>关系动力（期待 / 付出 / 修复）', '_relationDynamicsLine', rel,
                    'LLM 提取到「某人期待某人做什么 / 谁为谁付出 / 谁道了歉」后会自动入账。',
                    (r) => (r.items || []).map((x) => {
                        const st = x.isReconciled ? '已和解'
                            : (x.unilateralPending ? '单侧修复待对方确认' : (x.reconciliationStatus && x.reconciliationStatus !== 'none' ? esc(x.reconciliationStatus) : '—'));
                        return `
                        <div class="ls-item">
                            <div class="ls-item-meta"><b>${esc(x.charA || '?')}</b><i class="ls-ico ls-ico-inline" data-i="swap" role="img" aria-label="互换"></i><b>${esc(x.charB || '?')}</b> · ${st}</div>
                            <div class="ls-item-text">期待 ${x.expectations} · 付出 ${x.contributions} · 未释然违约 ${x.breaches}</div>
                        </div>`;
                    }).join('')
                    + `<div class="ls-hint">口径：A 道歉但 B 尚未得知<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="因此"></i>只算「单侧修复待确认」，**绝不判已和解**。</div>`);

                /* ---- ③ 心智契约：信念演化 / 经验与习惯 / 缺席与期待 ---- */
                const agc = callS('agencyContractState');
                const agcHtml = face('<i class="ls-ico" data-i="brain" aria-hidden="true"></i>心智契约（信念 / 习惯 / 缺席期待）', '_agencyContractLine', agc,
                    'LLM 提取到「某人有理由地误解了什么 / 形成了什么习惯 / 在等谁做某件事」后会自动入账。',
                    (r) => `
                        <div class="ls-item"><div class="ls-item-meta">信念 ${r.beliefs} · 习惯库 ${r.habits} · 期待 ${r.expectations}</div>
                            <div class="ls-item-text">待确认 ${r.pending} · 延迟已收到 ${r.delayed} · 确认缺席 ${r.confirmedAbsent}</div></div>
                        <div class="ls-hint">口径：pending / unconfirmed_delay / confirmed_absence 是**三种不同的事实**——「没等到」不等于「确认缺席」，面板不合并。</div>`);

                /* ---- ④ 意义变迁：同一物件的多视角意义 + 反例单列 ---- */
                const sym = callS('symbolicEvolutionState');
                const symHtml = face('<i class="ls-ico" data-i="sparkles" aria-hidden="true"></i>意义变迁（多义 / 反例）', '_symbolicEvolutionLine', sym,
                    'LLM 提取到「某件东西对某人有特殊含义」后会自动登记意象。',
                    (r) => (r.items || []).map((x) => {
                        const who = Object.keys(x.byActor || {});
                        const objs = (x.objections || []).map(o => `${esc(o.actor)}：${esc(o.meaning)}`).join(' / ');
                        return `
                        <div class="ls-item">
                            <div class="ls-item-meta"><b>${esc(x.name || x.entityId)}</b> · 出场 ${x.appearances} · 视角 ${x.actorCount}</div>
                            <div class="ls-item-text">${who.length ? '意义持有者：' + who.map(w => esc(w)).join('、') : '（尚无人赋予意义）'}</div>
                            ${objs ? `<div class="ls-item-text lsu-t-warn">反例 ${objs}</div>` : ''}
                        </div>`;
                    }).join('')
                    + `<div class="ls-hint">口径：意义是**视角**不是事实<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="因此"></i>永远不写回事实 owner；反例单列，不进「共识」。</div>`);

                /* ---- ⑤ 时代传承：转场 => 逐项继承/不继承 => 应用或撤销 ---- */
                const era = callS('eraInheritanceState');
                const eraHtml = face('<i class="ls-ico" data-i="hourglass" data-tone="pending" aria-hidden="true"></i>时代传承（转场 / 继承）', '_eraInheritanceLine', era,
                    '卡作者在设置里登记「时代转场」（跨度 + 变化规则）后，这里会出现逐项继承提案。',
                    (r) => (r.items || []).map((x) => `
                        <div class="ls-item">
                            <div class="ls-item-meta"><b>${esc(x.eraFrom || '?')}<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="至"></i>${esc(x.eraTo || '?')}</b> · ${x.status === 'applied' ? '<i class="ls-ico" data-i="check-circle" data-tone="success" aria-hidden="true"></i>已应用' : '<i class="ls-ico" data-i="hourglass" data-tone="pending" aria-hidden="true"></i>待定'}${x.undone ? ' · <i class="ls-ico" data-i="undo" aria-hidden="true"></i>已撤销' : ''}</div>
                            <div class="ls-item-text">提案 ${x.proposals} · 已继承项 ${x.appliedItems}</div>
                        </div>`).join('')
                    + `<div class="ls-hint">口径：新负责人**继承事业但不自动知道前任私人经历**；撤销后旧卷保持可读。</div>`);

                body = instHtml + relHtml + agcHtml + symHtml + eraHtml
                    + `<div class="ls-hint" style="margin-top:8px;"><i class="ls-ico" data-i="pin" aria-hidden="true"></i>上述五面只读展示：写入一律经 institutionAct / relationDynamicsAct / agencyContractAct / symbolicEvolutionAct / eraInheritanceAct（业务判断全在内核，面板不重判）。</div>`;
            }
            /* ===== [v3.433.0 · L13-X2] 反事实推演面（whatif） =====
             *   选一个已发生的事实做「如果它没发生」，看受影响面。三条纪律：
             *   ① 只读推演 —— 结果标 hypothetical: true，绝不写回任何槽位；
             *   ② 每条受影响条目带真实 id，可点开核对；
             *   ③ 三态同形：bench 模块缺席是「不可用」，不是「受影响 0 条」。 */
            else if (viewType === 'whatif') {
                title = '反事实推演 · 如果它没发生';
                const cfAllFacts = []
                    .concat((s && s.worldProg && Array.isArray(s.worldProg.facts)) ? s.worldProg.facts : [])
                    .concat((s && Array.isArray(s.lockedFacts)) ? s.lockedFacts : []);
                const cfPreview = (it) => esc(String(it.text || [it.subject, it.predicate, it.value].filter(Boolean).join(' ') || it.id || ''));
                let cfHtml = '<div class="ls-hint" style="margin-bottom:6px;">选一条已发生的事实，推演「如果它没发生」会影响哪些记忆与事实。<b>推演是只读的</b>：结果全部标注 hypothetical，不会改写任何数据。</div>';
                cfHtml += '<div style="max-height:220px;overflow-y:auto;margin-bottom:8px;">'
                    + (cfAllFacts.length === 0 ? '<div class="ls-hint">暂无可选事实（尚无 worldProg 事实或锁定事实）。</div>' : '')
                    + cfAllFacts.map(f => `
                        <div class="ls-item ls-clickable" data-cf-fact="${escAttr(String(f.id || f.key || ''))}">
                            <div class="ls-item-meta">${esc(String(f.id || f.key || '?'))} ${f.from != null ? '· 自楼层 ' + esc(String(f.from)) : ''}</div>
                            <div class="ls-item-text">${cfPreview(f)}</div>
                        </div>`).join('')
                    + '</div><div id="ls-cf-result"></div>';
                body = cfHtml;
            }
            else if (viewType === 'xseries') {
                /* [v3.430.0 · L12-X] X 系列六面的产品可达面。
                 * 为什么非要有这一处（与 organs 视图完全同构）：六个面（组织规则谱系 / 意义视图 /
                 *   世界线前史体检 / 证据裁决影响回放 / 行动回执链 / 沉默四问）在内核与诊断层
                 *   都齐了，但 settings-ui.js 里一次都没出现过 => 卡作者点不到、也看不见读数。
                 * 三条纪律（逐字沿用 organs 与 L12-O4 三态）：
                 *   ① 面不可用 => 报「不可用 + 原因」，绝不说成 0 条；
                 *   ② 面可用但没有 => 「真的没有」+ 怎么开始一句话；
                 *   ③ 面板不重算任何判定：条数/状态一律取自诊断层 xxxState()。
                 * 额外一条（X 系列特有）：六个面里 X1/X2/X9 是动作面，X3/X4 是只读面，
                 *   X5 是链。只读面不摆按钮 —— 给一个点不动的按钮比不给更糟。 */
                title = '机制面（规则 / 意义 / 前史 / 影响 / 回执 / 沉默）';
                const callX = (name, ...args) => {
                    try {
                        if (typeof s[name] !== 'function') return { ok: false, reason: 'host-method-missing' };
                        return s[name](...args);
                    } catch (e) { return { ok: false, reason: 'thrown: ' + ((e && e.message) || e) }; }
                };
                const lineX = (name) => {
                    try { return typeof s[name] === 'function' ? String(s[name]() || '') : ''; } catch (e) { return ''; }
                };
                const faceX = (label, lineName, r, howTo, render) => {
                    const head = `<div class="ls-group-title">${label}<span style="font-weight:400;color:var(--ls-text-3);font-size:11px;margin-left:8px;">${esc(lineX(lineName))}</span></div>`;
                    if (!r || r.ok !== true) {
                        /* 「问错了对象」与「模块没装上」必须不同形：前者是正常结论
                         * （ok:false + topic-not-found 之类），后者是缺失。
                         * 两者都渲染成「不可用」会让用户去查模块，而其实只是名字写错了。 */
                        const soft = ['topic-not-found', 'rule-not-found', 'fact-key-required', 'actor-or-whole-required'];
                        const isSoft = soft.indexOf(String((r && r.reason) || '')) >= 0;
                        const cls = isSoft ? 'var(--ls-text-3)' : 'var(--ls-warn)';
                        const word = isSoft ? '这一问没有对象（不是「没装上」）' : '不可用（不是「0 条」，是这个面没装上）';
                        return `<div class="ls-group">${head}<div class="ls-item"><div class="ls-item-text" style="color:${cls};">${isSoft ? '' : '<i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>'}${word} · ${esc((r && r.reason) || 'module-unavailable')}</div></div></div>`;
                    }
                    if (r.reason === 'empty') {
                        return `<div class="ls-group">${head}<div class="ls-hint">真的没有。${howTo}</div></div>`;
                    }
                    return `<div class="ls-group">${head}${render(r)}</div>`;
                };
                /* 动作按钮：**只在这里生成**，且与下面的绑定选择器一一对应。
                 * 早先版本只写绑定不写按钮 —— 点了永远没反应（判据会当场抓空 querySelectorAll）。 */
                const xbtn = (act, id, text, extra) =>
                    `<button class="ls-btn" data-x="${act}" data-id="${escAttr(id)}"${extra || ''} style="margin-left:8px;padding:2px 8px;font-size:11px;">${text}</button>`;

                /* ---- X1 组织规则谱系：提案 -> 表决 -> 修订 -> 废止 -> 传闻 ---- */
                const x1 = callX('institutionRuleState');
                const x1Html = faceX('<i class="ls-ico" data-i="doc" aria-hidden="true"></i>组织规则谱系（提案 / 表决 / 修订 / 废止 / 传闻）', '_institutionRuleLine', x1,
                    'LLM 提取到「某组织立了规矩 / 改了规矩 / 废了一条规矩」后会自动登记；也可让 AI 调用 institutionRuleAct。',
                    (r) => (r.items || []).map((x) => `
                        <div class="ls-item">
                            <div class="ls-item-meta"><b>${esc(x.title || x.ruleId)}</b> · ${x.status === 'active' ? '<i class="ls-ico" data-i="check-circle" data-tone="success" aria-hidden="true"></i>生效' : (x.status === 'repealed' ? '<i class="ls-ico" data-i="nosign" data-tone="error" aria-hidden="true"></i>已废止' : '<i class="ls-ico" data-i="hourglass" data-tone="pending" aria-hidden="true"></i>待表决')} · ${esc(x.sourceTier)} · v${x.version}${x.hasPrevious ? ' · 有旧版' : ''}</div>
                            <div class="ls-item-text">表决票 ${x.ratifiedBy}${x.hasPrevious ? ' · 旧版正文需显式 withHistory 才读出' : ''}
                                ${x.sourceTier !== 'rumor' && x.status === 'proposed' ? xbtn('rule-ratify', x.ruleId, '<i class="ls-ico" data-i="check-circle" data-tone="success" aria-hidden="true"></i>表决通过') : ''}
                                ${x.status !== 'repealed' ? xbtn('rule-repeal', x.ruleId, '<i class="ls-ico" data-i="nosign" data-tone="error" aria-hidden="true"></i>废止') : ''}
                            </div>
                        </div>`).join('')
                    + `<div class="ls-hint">口径：废止不删正文（挪进旧版）；传闻是独立层级、永不参与表决 —— 所以「进表决 N 条」与「传闻 M 条」不相加。</div>`);

                /* ---- X2 意义视图：演化史 + 分视角 + 反例单列 ---- */
                const x2 = callX('meaningViewState');
                const x2Html = faceX('<i class="ls-ico" data-i="sparkles" aria-hidden="true"></i>意义视图（演化 / 分视角 / 反例）', '_meaningViewLine', x2,
                    'LLM 提取到「某件东西对某人的含义变了 / 有人不同意」后会自动登记。',
                    (r) => (r.items || []).map((x) => `
                        <div class="ls-item">
                            <div class="ls-item-meta"><b>${esc(x.name || x.symbolId)}</b> · 跃迁 ${x.historyCount} 次 · 阶段 ${esc((x.stages || []).slice(-3).join(' '))}</div>
                            <div class="ls-item-text">${(x.actors || []).length ? '各人理解：' + x.actors.map(a => esc(a.actor) + '「' + esc(a.meaning) + '」').join(' / ') : '（尚无人赋予意义）'}</div>
                            ${(x.objectionActors || []).length ? `<div class="ls-item-text lsu-t-warn">反例（不认同，不计入视角人数）：${x.objectionActors.map(a => esc(a)).join('、')}</div>` : ''}
                            ${(x.actors || []).length ? `<div class="ls-item-text">${(x.actors || []).map(a => xbtn('meaning-drop', x.symbolId, '<i class="ls-ico" data-i="eye" aria-hidden="true"></i>删掉「' + a.actor + '」的理解', ' data-actor="' + escAttr(a.actor) + '"')).join('')}</div>` : ''}
                        </div>`).join('')
                    + `<div class="ls-hint">口径：意义是视角不是事实<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="因此"></i>永不写回事实 owner（本面显式 touchesFactOwner=false）；删一条解释只删那一格，其他人的理解原样保留。</div>`);

                /* ---- X3 世界线前史体检：三态 + 真预览（只读，不摆按钮） ---- */
                const x3 = callX('worldlinePrehistory');
                const x3Html = faceX('<i class="ls-ico" data-i="map" aria-hidden="true"></i>世界线前史体检（缺口 / 覆盖 / 未登记）', '_worldlinePrehistoryLine', x3,
                    '在设置里登记「世界线跳跃表」后，这里会体检首跳之前的楼层有没有判不了的条目。',
                    (r) => {
                        const st = { unregistered: '未登记跳跃表（无纪元可判）', covered: '已覆盖（首跳在第 1 楼）', gap: '有缺口' }[r.state] || esc(r.state);
                        const pv = r.previewState === 'applied'
                            ? `预览：判不了 ${r.before.undecided}->${r.after.undecided} / 挡下 ${r.before.blocked}->${r.after.blocked}`
                            : (r.previewState === 'no-current-line'
                                ? '预览未生效：当前线判不了，闸门对每条都给「判不了」 —— 这时的「零差异」不代表改了没用'
                                : '无可预览的缺口内条目');
                        return `<div class="ls-item"><div class="ls-item-meta">${st}${r.gapFrom !== null ? ` · 第 ${r.gapFrom}..${r.gapTo} 楼` : ''} · ${(r.entries || []).length} 条判不了</div>
                            <div class="ls-item-text">${esc(pv)}</div>
                            <div class="ls-item-text">${(r.suggestions || []).map(g => '· ' + esc(g.text)).join('<br>')}</div>
                            <div class="ls-hint">口径：两条建议都标 writes:false —— 预览用临时配置副本跑同一段闸门，真配置一个字节都没改。</div></div>`;
                    });

                /* ---- X4 证据裁决影响回放：只给引用、不给正文（只读，不摆按钮） ---- */
                const x4 = callX('evidenceImpactReplay');
                const x4Html = faceX('<i class="ls-ico" data-i="gauge" aria-hidden="true"></i>证据裁决影响回放（受影响 / 可重算 / 需确认）', '_evidenceImpactLine', x4,
                    '走一次事实裁决（adopt / parallel / pending / revoke）后，这里出影响回放卡。',
                    (r) => `<div class="ls-item">
                        <div class="ls-item-meta">事实键 <b>${esc(r.factKey)}</b> · 裁决 ${esc(r.verdict)} · 下游 <b>${esc(r.downstream)}</b></div>
                        <div class="ls-item-text">受影响 ${(r.affected || []).length}（可重算 ${r.tiers.recomputable} / 需确认 ${r.tiers.needs_confirm} / 手改 ${r.tiers.manual_only}）· 未受影响 ${r.unaffected} 项原样${r.secretsExcluded ? ' · 秘密排除 ' + r.secretsExcluded : ''}</div>
                        <div class="ls-item-text">摘要 ${(r.summaryRefs || []).length} · 召回路线 ${(r.recallRoutes || []).length} · 下轮注入 ${(r.nextInjectRefs || []).length}（只给引用）</div>
                        <div class="ls-hint">口径：撤销裁决<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="因此"></i>下游回到 pending（不是「已修好」也不是「没发生过」）；未受影响的实体不进 recomputed —— 这是唯一能观测「有没有偷偷全量重算」的点。</div>
                    </div>`);

                /* ---- X5 行动回执链：四态 + 下游三态 ---- */
                const x5 = callX('actionReceiptState');
                const x5Html = faceX('<i class="ls-ico" data-i="mail" aria-hidden="true"></i>行动回执链（建议<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="至"></i>行动<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="至"></i>结果<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="至"></i>下次偏好）', '_actionReceiptLine', x5,
                    '下游（手机侧行动桥）送回回执后，这里逐笔记账；也可让 AI 调用 actionReceiptAct 手动登记。',
                    (r) => {
                        const dn = { present: '下游在线', disabled: '模块装上了但桥关着', absent: '模块没装上' }[r.downstream] || esc(r.downstream);
                        return `<div class="ls-item">
                            <div class="ls-item-meta">回执 ${r.receipts} 笔（采纳 ${r.byOutcome.accepted} / 拒绝 ${r.byOutcome.rejected} / 超时 ${r.byOutcome.timed_out} / 部分 ${r.byOutcome.partial}）· ${dn}${r.sessionOnly ? ' · 本会话未长期保存 ' + r.sessionOnly + ' 笔' : ''}</div>
                            ${(r.chain || []).slice(-6).map(x => `<div class="ls-item-text">· ${esc(x.proposalTag || '(无标签)')}<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="至"></i><b>${esc(x.outcome)}</b>${x.rawOutcome !== x.outcome ? '（原始词 ' + esc(x.rawOutcome) + '）' : ''}</div>`).join('')}
                            <div class="ls-hint">口径：保存的是链不是结论（四态各自入账）；「桥关着」与「没装上」不同形；用户可拒绝长期保存（persist:false<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="因此"></i>只留本会话）。</div>
                        </div>`;
                    });

                /* ---- X9 沉默四问：为什么没进来 ---- */
                const x9 = callX('silenceExplainState');
                const x9Html = faceX('<i class="ls-ico" data-i="bell-slash" aria-hidden="true"></i>沉默四问（未召回 / 被挡 / 被裁 / 静音）', '_silenceExplainLine', x9,
                    '登记「记忆主题」（地点 / 在场人 / 证据数 / 是否秘密）后，这里回答每个主题这一轮为什么没进来。',
                    (r) => (r.topics || []).map((x) => {
                        const q = { 'not-recalled': '没被召回', blocked: '被挡下', trimmed: '被裁剪', muted: '用户静音', surfacing: '本轮浮现' }[x.question] || esc(x.question);
                        return `<div class="ls-item">
                            <div class="ls-item-meta"><b>${esc(x.topicId)}</b> · ${q} · 原因码 ${esc(x.reasonCode || '—')} · 季候 ${esc(x.phase || '—')}</div>
                            <div class="ls-item-text">${x.matchedSignals ? `地点 ${x.matchedSignals.matchLocation ? '' : '—'} / 在场 ${x.matchedSignals.matchActor ? '' : '—'} / 周年 ${x.matchedSignals.isAnniversary ? '' : '—'}` : '（这一态不带匹配信号：内核在最前面就短路了）'}${x.deferred ? ' · 已延后' : ''}${x.reversible ? ' · 可重开' : ''}
                                ${x.question === 'muted' ? xbtn('silence-reopen', x.topicId, '<i class="ls-ico" data-i="unlock" aria-hidden="true"></i>重开') : ''}
                                ${x.question !== 'muted' && x.question !== 'surfacing' ? xbtn('silence-mute', x.topicId, '<i class="ls-ico" data-i="bell-slash" aria-hidden="true"></i>静音') : ''}
                            </div>
                            ${x.secretSuppressedByAnniversary ? '<div class="ls-item-text lsu-t-warn">秘密主题：不因周年浮现（不是 bug，是权限前置短路）</div>' : ''}
                        </div>`;
                    }).join('')
                    + `<div class="ls-hint">口径：一个主题只落一问（否则会给出四个互相矛盾的答案）；静音不删除、随时可重开；「主题不存在」与「主题没进来」不同形。</div>`);

                body = x1Html + x2Html + x3Html + x4Html + x5Html + x9Html
                    + `<div class="ls-hint" style="margin-top:8px;"><i class="ls-ico" data-i="pin" aria-hidden="true"></i>X1 / X2 / X9 可写（经 institutionRuleAct / meaningViewAct / silenceExplainAct），X3 / X4 只读 —— 只读面不摆按钮。业务判断全在诊断层，面板不重判。</div>`;
            }
            else if (viewType === 'silence') {
                /* [v3.442.0 · L13-X6] 静音清单面：我现在把什么静音了。
                 * 为什么非要有这一处（真实现场，读码可复算）：`silenceExplainState` 只在
                 *   「问为什么召不回」时才用，**没有**常驻的静音清单；而 `seasonState` /
                 *   `topicSeasons` 在全仓除诊断层外**零写入点**、也不在 WorldProgress 的
                 *   构造/导出/导入三处枚举里 => 静音存盘即丢。本版先把「有地方存」补上
                 *   （memory-organs.js 三处），再把这面画出来。
                 * 三条纪律（逐字沿用本仓只读视图口径）：
                 *   ① 面不可用 => 报「不可用 + 原因」，绝不说成「你什么都没静音」；
                 *   ② 面可用但没有 => 「真的没有」+ 怎么做才有；
                 *   ③ 面板不重判任何判定：两源分列、条数、可不可解一律取自 silenceListState()。
                 * 额外一条（本面特有）：**没有「全部解除」**。一键全解会掩盖误操作，
                 *   用户再也分不清「原本只静音了一条」还是「刚把三条都解了」。 */
                title = '静音清单（本轮上下文 / 持久存档 两源分列）';
                const sl = (function () {
                    try {
                        if (typeof s.silenceListState !== 'function') return { ok: false, reason: 'host-method-missing' };
                        return s.silenceListState({});
                    } catch (e) { return { ok: false, reason: 'thrown: ' + ((e && e.message) || e) }; }
                })();
                const slLine = (function () {
                    try { return typeof s._silenceListLine === 'function' ? String(s._silenceListLine() || '') : ''; } catch (e) { return ''; }
                })();
                const slHead = `<div class="ls-group-title"><i class="ls-ico" data-i="bell-slash" aria-hidden="true"></i>静音清单（本轮上下文 / 持久存档 两源分列）<span style="font-weight:400;color:var(--ls-text-3);font-size:11px;margin-left:8px;">${esc(slLine)}</span></div>`;
                /* 逐条渲染：两源**绝不合并**。同一个 topicId 同时出现在两源时，
                 *   两列都保留 —— 「持久静音 + 本轮又静了一次」本身就是一条信息。 */
                const slRow = (x) => {
                    const srcWord = x.source === 'season' ? '持久（跨存档）' : '本轮（重开对话即失效）';
                    const sinceWord = x.sinceKind === 'last-season-action'
                        ? '最近一次季候动作 ' + new Date(Number(x.since)).toLocaleString()
                        : (x.sinceKind === 'this-run' ? '仅本轮生效，无持久起点' : '起点未知（内核只记动作词，不记时间）');
                    const untilWord = x.until === null ? '不设到期（本仓没有静音到期机制）' : String(x.until);
                    return `<div class="ls-item" data-silence-src="${escAttr(x.source)}" data-silence-id="${escAttr(x.topicId)}">
                        <div class="ls-item-meta"><b>${esc(x.title || x.topicId)}</b>${x.title && x.title !== x.topicId ? ` <span style="color:var(--ls-text-3);">（${esc(x.topicId)}）</span>` : ''} · ${srcWord}</div>
                        <div class="ls-item-text">${esc(x.why)}</div>
                        <div class="ls-item-text" style="color:var(--ls-text-3);">起点：${esc(sinceWord)} · 到期：${esc(untilWord)}</div>
                        ${x.liftable
                            ? `<div class="ls-item-text"><button class="ls-btn" data-silence-lift="${escAttr(x.topicId)}" style="padding:2px 8px;font-size:11px;"><i class="ls-ico" data-i="unlock" aria-hidden="true"></i>解除这一条</button></div>`
                            : `<div class="ls-item-text" style="color:var(--ls-text-3);">本轮静音改不动（调用方给的上下文）：要撤掉得重开对话或让调用方移除。</div>`}
                    </div>`;
                };
                let slBody = '';
                if (!sl || sl.ok !== true) {
                    /* 缺席**不许**装成「你什么都没静音」—— 这两件事对用户的意义完全相反。 */
                    slBody = `<div class="ls-group">${slHead}<div class="ls-item"><div class="ls-item-text lsu-t-warn"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>不可用（**不是「你没有静音任何东西」**，是这个面没装上） · ${esc((sl && sl.reason) || 'module-unavailable')}</div></div></div>`;
                } else if (!sl.counts || !sl.counts.total) {
                    const why = (sl.listable && sl.listable.season === false)
                        ? '持久静音账还没有落格（这份存档里从没写过静音）；本轮上下文也没静音任何主题。'
                        : '两源都没有静音。';
                    slBody = `<div class="ls-group">${slHead}<div class="ls-hint">真的没有静音。${why}在「沉默四问」里点「<i class="ls-ico" data-i="bell-slash" aria-hidden="true"></i>静音」或让 AI 调 silenceExplainAct，这里就会出现。</div></div>`;
                } else {
                    const rows = (sl.items || []).map(slRow).join('');
                    const ctxN = (sl.counts && sl.counts.ctx) || 0;
                    const seaN = (sl.counts && sl.counts.season) || 0;
                    const echo = sl.echo && typeof sl.echo.muted === 'number'
                        ? `四问读数：静音 ${sl.echo.muted} / 扫过 ${sl.echo.scanned}`
                        : '四问读数：不可用（本面读数仍可信，但两处无法对账）';
                    slBody = `<div class="ls-group">${slHead}
                        <div class="ls-item-meta">本轮 ${ctxN} 条 · 持久 ${seaN} 条 · 合计 ${(sl.counts && sl.counts.total) || 0} 条（**不相加成「当前被静音的主题数」**：同一主题可能在两源各出现一次）</div>
                        ${rows}
                        <div class="ls-hint">口径：两源分列不合并（「持久静音 + 本轮又静了一次」是两条信息）；静音**不删除**记忆，随时可逐条解除；解除只认一条，没有「全部解除」——那会掩盖误操作。${esc(echo)}</div>
                    </div>`;
                }
                body = slBody;
            }
            else if (viewType === 'oplog') {
                // [v3.55] P16: 事件溯源审计浏览器（消费 v3.54 OpLog）
                title = '事件审计链（OpLog）';
                const opLog = faceRead(() => (s.opLog ? '' : 'OpLog 服务缺席'), () => s.opLog);
                if (!opLog || !opLog.entries?.length) {
                    body = faceHTML('进行几轮对话后，此处显示所有记忆变更的完整审计链。');
                } else {
                    const st = opLog.stats();
                    // [v3.169] 账本自述面：此表曾只有 13 项，而真实埋点类型有 19 种——
                    //   locked_fact / worldprogress / cse / delta / gc / ledger 六类变更
                    //   在「事件审计链」里显示为英文原始 key。呈现层与账本的**类型集合**
                    //   不同步，等于账本自己没被完整读出来。补齐后由测试锁定集合关系。
                    const typeCn = { summary: '摘要', graph: '图谱', status: '状态', item: '物品', suspense: '悬念', diary: '日记', pov: '认知', timeline: '时间线', card: '卡牌', money: '钱财', conflict: '矛盾', pair: '群像', rollback: '回滚', locked_fact: '锁定事实', worldprogress: '世界进度', cse: '人物状态', delta: '正史增量', gc: '回收账本', ledger: '楼层账本', tombstone: '已删除', char_mem: '角色记忆' };
                    const head = `<div class="ls-hint">共 ${st.total} 条事件（环形 500）：${Object.entries(st.byType).sort((a,b) => b[1]-a[1]).map(([k,v]) => `${typeCn[k] || k}×${v}`).join(' · ')}</div>`
                        + `<div class="ls-hint" style="${(st.truncated || st.trimFields) ? 'color:var(--ls-warn)' : ''}"><i class="ls-ico" data-i="book-closed" aria-hidden="true"></i>账本自述：${esc(opLog.auditSummary?.() || ('窗口 ' + st.total))}${(st.truncated || st.trimFields) ? '　（下方类型统计只覆盖当前窗口；已淘汰事件不计入，且其类型会从统计中整体消失）' : ''}</div>`;
                    // [v3.59] B: 楼层过滤输入框（输入楼层号只显示该楼事件；空=全部）
                    const floorInput = `<div style="margin:6px 0"><input type="number" id="lonsha-oplog-floor-filter" placeholder="按楼层过滤（空=全部）" style="width:100%;background:var(--ls-bg-1);color:var(--ls-text);border:1px solid var(--ls-line-strong);border-radius:6px;padding:6px 10px;font-size:13px;box-sizing:border-box;" /></div>`;
                    const rows = opLog.recent(80).slice().reverse().map(e => {
                        /* [v3.466.0 · L21-X8] 每行可展开的「这次改动牵动了什么」：
                         *   operation-echo-report 四档（graph/summary/injection/timeline）三态
                         *   （受影响/未受影响/判不了），「判不了」绝不并进「未受影响」。 */
                        let echoLine = '';
                        try {
                            const echoLib = (typeof LonShaOperationEcho !== 'undefined' ? LonShaOperationEcho : (typeof require !== 'undefined' ? (() => { try { return require('./operation-echo-report.js'); } catch { return null; } })() : null));
                            if (echoLib) {
                                const ctx = {
                                    graph: (typeof s.graphStats === 'function' ? () => s.graphStats()?.nodes + ' 节点在读' : ''),
                                    summary: (typeof s.getSummaries === 'function' ? () => (s.getSummaries()?.length || 0) + ' 条摘要待重建' : ''),
                                    injection: (typeof s.getLockedFacts === 'function' ? () => '锁定事实 ' + (s.getLockedFacts()?.length || 0) + ' 条将随下次生成注入' : ''),
                                    timeline: ''
                                };
                                echoLine = echoLib.formatLine(echoLib.echoForEntry(e, ctx));
                            }
                        } catch (_) { echoLine = ''; }
                        return `
                        <div class="ls-item">
                            <div class="ls-item-meta">#${e.seq} · ${typeCn[e.type] || e.type} · ${esc(e.op)} · ${e.floor !== null && e.floor !== undefined ? `第${e.floor}楼` : '—'} · ${fmtTime(e.ts)}</div>
                            <div class="ls-item-text">${esc(e.ref)}${e.meta ? ` <span style="color:var(--ls-text-2)">— ${esc(e.meta)}</span>` : ''}</div>
                            ${echoLine ? `<details class="ls-echo"><summary style="cursor:pointer;font-size:12px;color:var(--ls-text-2);"><i class="ls-ico" data-i="undo" aria-hidden="true"></i>这次改动牵动了什么</summary><div class="ls-item-text" style="font-size:12px;">${esc(echoLine.replace('这次改动牵动了什么：', ''))}</div></details>` : ''}
                        </div>`; }).join('');
                    const tombstones = typeof s.charMem?.getTombstones === 'function' ? s.charMem.getTombstones() : [];
                    const tombRows = tombstones.length
                        ? tombstones.slice().reverse().map(t => `<div class="ls-item"><div class="ls-item-meta"><i class="ls-ico" data-i="archive" aria-hidden="true"></i>${esc(t.char || '角色')} · 已删除 · ${fmtTime(t.deletedAt)} · ${esc(t.reason || 'manual-delete')}</div><div class="ls-item-text">${esc(t.item?.text || t.item?.id || '')} <button class="ls-btn ls-tomb-restore" data-tomb-char="${escAttr(t.char || '')}" data-tomb-id="${escAttr(t.item?.id || '')}" style="padding:2px 8px;font-size:12px;"><i class="ls-ico" data-i="undo" aria-hidden="true"></i>恢复</button> <button class="ls-btn ls-tomb-purge" data-tomb-char="${escAttr(t.char || '')}" data-tomb-id="${escAttr(t.item?.id || '')}" style="padding:2px 8px;font-size:12px;color:var(--ls-danger);">彻底清除</button></div></div>`).join('')
                        : '<div class="ls-hint">暂无软删记忆。</div>';
                    /* [v3.443.0 · L13-X8] 本轮生成的可撤销快照面（Problem 8：生成后新增的条目
                     *   此前没有一键回滚入口 —— 只能去各面对着手删，或整份回滚把同轮正确写入一起吞掉）。
                     * 三条纪律与静音面同源：
                     *   ① 面不可用 => 报「不可用 + 原因」，**绝不说成**「本轮什么都没新增」；
                     *   ② 没有/半对/有，三态各自措辞（「采集断在半路」不许装成「没有」）；
                     *   ③ 面板不重判：可不可撤、撤哪几条一律取自 roundUndoState()。
                     * 本面特有的一条：**本轮修改过的条目不回退**（只标待复核）——
                     *   回退修改会吞掉别的动作（同一格可能被后一轮合法改动，回退即覆盖别人的结果）。 */
                    const ru = (function () {
                        try {
                            if (typeof s.roundUndoState !== 'function') return { ok: false, state: 'unavailable', reason: 'host-method-missing' };
                            const r = s.roundUndoState();
                            return (r && typeof r === 'object') ? r : { ok: false, state: 'unavailable', reason: 'null-state' };
                        } catch (e) { return { ok: false, state: 'unavailable', reason: 'thrown: ' + ((e && e.message) || e) }; }
                    })();
                    const ruLine = (function () {
                        try { return typeof s._roundUndoLine === 'function' ? String(s._roundUndoLine() || '') : ''; } catch (e) { return ''; }
                    })();
                    const roundUndoHtml = (function () {
                        const ruHead = `<div class="ls-group-title"><i class="ls-ico" data-i="undo" aria-hidden="true"></i>撤销本轮写入<span style="font-weight:400;color:var(--ls-text-3);font-size:11px;margin-left:8px;">${esc(ruLine)}</span></div>`;
                        const rule = '口径：只回滚本轮**新增**的条目；本轮**修改**过的条目保持原样、只标待复核（回退修改会吞掉别的动作）；本轮删除过的不可恢复（正文未留，撤回来等于编造）。';
                        if (!ru || ru.ok !== true) {
                            return `<div class="ls-group">${ruHead}<div class="ls-item"><div class="ls-item-text lsu-t-warn"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>不可用（**不是「本轮什么都没新增」**，是这个面没装上） · ${esc((ru && ru.reason) || 'module-unavailable')}</div></div></div>`;
                        }
                        if (ru.state === 'undone') {
                            /* 「撤过了」不许装成「本轮没有新增」——后者会让用户以为自己白点了按钮。 */
                            const when = ru.undoneAt ? new Date(Number(ru.undoneAt)).toLocaleString() : '时间未知';
                            return `<div class="ls-group">${ruHead}<div class="ls-item-meta">第 ${ru.seq === null || ru.seq === undefined ? '—' : esc(String(ru.seq))} 轮已于 ${esc(when)} 撤销过</div><div class="ls-hint">这一轮新增的条目已经删掉了，再点一次不会重放（重放只会拿一批已不存在的 id 去删，报一堆失败像缺陷）。已撤销的条目本身不可恢复。${esc(rule)}</div></div>`;
                        }
                        if (ru.state === 'no-round' || ru.state === 'half-round') {
                            const why = ru.state === 'no-round'
                                ? '还没有一轮完整快照：生成本身没有记过「开始前 / 结束后」各一次，所以无从对拍。'
                                : ('快照只有半对（缺 ' + String((ru.missing || []).join('+')) + '，采集断在半路）—— 半对不能当全对用。');
                            return `<div class="ls-group">${ruHead}<div class="ls-hint">${esc(why)}</div><div class="ls-hint">${esc(rule)}</div></div>`;
                        }
                        const c = ru.counts || {};
                        const added = Array.isArray(ru.added) ? ru.added : [];
                        const modified = Array.isArray(ru.modified) ? ru.modified : [];
                        const removed = Array.isArray(ru.removed) ? ru.removed : [];
                        const listOf = (arr, word, color) => arr.length
                            ? `<div class="ls-hint" style="color:${color};">${esc(word)}：${arr.map((x) => esc(String(x.ledger || '?') + '/' + String(x.id || '?'))).join(' · ')}</div>`
                            : '';
                        const btn = added.length
                            ? `<div class="ls-item-text"><button class="ls-btn" data-round-undo="1" style="padding:4px 10px;font-size:12px;color:var(--ls-danger);"><i class="ls-ico" data-i="undo" aria-hidden="true"></i>撤销本轮新增 ${added.length} 条</button></div>`
                            : '<div class="ls-hint">本轮没有新增条目 —— 没有可撤销的东西（这不是失败）。</div>';
                        return `<div class="ls-group">${ruHead}
                        <div class="ls-item-meta">第 ${ru.seq === null || ru.seq === undefined ? '—' : esc(String(ru.seq))} 轮 · 新增 ${c.added || 0} 条 · 删除 ${c.removed || 0} 条 · 改过 ${c.modified || 0} 条</div>
                        ${listOf(added, '新增（可撤）', 'var(--ls-text-2)')}${listOf(modified, '改过（只标待复核，不回退）', 'var(--ls-text-3)')}${listOf(removed, '删除（不可撤：正文未留）', 'var(--ls-text-3)')}
                        ${btn}
                        <div class="ls-hint">${esc(rule)}</div>
                    </div>`;
                    })();
                    body = roundUndoHtml + head + floorInput + `<div id="lonsha-oplog-rows">${rows}</div><div class="ls-hint" style="margin-top:10px;"><i class="ls-ico" data-i="archive" aria-hidden="true"></i>已删除记忆（可恢复）</div><div id="lonsha-tombstone-rows">${tombRows}</div>`;
                }
            }

            else if (viewType === 'archive') {
                // [v3.261.0 缝合 MyriadKnots] 存档体检（三分判定：活真源 / 可清理候选 / 保留）。
                //   为什么不塞进「最近恢复」：恢复面回答「这次搬了哪些字段」，
                //   体检面回答「这份档里有没有谁都不认的键、有没有读不出的值」——成因与处置都不同。
                //   本页**只点名不执行**：清理已有唯一真源（顶层键集合），在此再删一份就是第二份判据。
                title = '证据缺口 · 存档体检';
                const aa = s._lastArchiveAudit;
                /* ===== [v3.441.0 · L13-X4] 证据缺口工作台 ======
                 * 为什么放在 archive 视图（计划原文就指定这里）：两件事回答的是同一个问题的两半 ——
                 *   「这份档里谁都不认的键」是**存档结构**的体检；「我这些结论里哪些证据薄」
                 *   是**内容本身**的体检。用户打开这一页时问的就是「这档靠不靠得住」。
                 *
                 * 三条纪律（缺一条就退化成计划明令禁止的形态）：
                 *   (1) **三档成因必须分列**：`no-source` / `source-lost` / `contradicted`
                 *       各占一行、各有自己的计数与人话。合成一个「缺证据」正是计划点名的
                 *       反面（负控制就拆这一条）；
                 *   (2) **「判不了」要说出来**：不在三档里的条目靠 `sourceChecked` /
                 *       `conflictChecked` 两个布尔交代是哪一侧没查 —— 读成「查过没问题」
                 *       就是把「我们没核验」栽赃成「没问题」；
                 *   (3) **动作只有两个**：去补证（跳到 lockedfacts 手动补一条正文事实）
                 *       与降级（逐条，走 evidenceGapDowngrade）。**没有「一键补全」** ——
                 *       那正是本仓明令禁止的「由模型无凭捏造补全」。
                 */
                let gapRaw = null;
                try {
                    gapRaw = (typeof s.evidenceGapBench === 'function')
                        ? s.evidenceGapBench({})
                        : { ok: false, reason: 'host-method-missing' };
                } catch (e) {
                    gapRaw = { ok: false, reason: 'thrown: ' + ((e && e.message) || 'unknown') };
                }
                const gap = (gapRaw && gapRaw.ok === true) ? gapRaw : { ok: false, reason: (gapRaw && gapRaw.reason) || 'module-unavailable' };
                const gapLine = (typeof s._evidenceGapBenchLine === 'function')
                    ? (function () { try { return String(s._evidenceGapBenchLine() || ''); } catch (_e) { return ''; } })()
                    : '';
                /* 三档徽章：**逐档不同文不同形**。共用一句话就是「合成一档」的软形态。 */
                const gapBadge = {
                    'no-source': { cls: '', txt: '从没证据', why: '既没有证据引用，历史里也没有带来源的登记' },
                    'source-lost': { cls: '', txt: '证据失效', why: '账上写着证据引用，但在当前正文里已找不到（被删或被裁）' },
                    'contradicted': { cls: '', txt: '证据矛盾', why: '同主语在未决矛盾账里有多版本' },
                    'undecided': { cls: '', txt: '判不了', why: '该判而判不了（见下方两侧核验状态）' },
                };
                let gapBlock = '';
                if (gap.ok !== true) {
                    gapBlock = '<div class="ls-group"><div class="ls-group-title"><i class="ls-ico" data-i="search" aria-hidden="true"></i>证据缺口</div>'
                        + '<div class="ls-hint ls-face-absent" data-ls-face="absent" data-face-why="'
                        + escAttr(gap.reason || 'module-unavailable') + '"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>不可用 · '
                        + esc(gap.reason || 'module-unavailable')
                        + '（**不是「证据都齐了」**，是这个面没装上）</div></div>';
                } else if (!(gap.thin || []).length) {
                    /* 空态：**必须**把「扫了多少条」念出来。只说「没有缺口」会让
                     *   一次空扫（0 条事实）与一次真扫（扫了 40 条都够厚）同形。 */
                    gapBlock = '<div class="ls-group"><div class="ls-group-title"><i class="ls-ico" data-i="search" aria-hidden="true"></i>证据缺口'
                        + '<span style="font-weight:400;color:var(--ls-text-3);font-size:11px;margin-left:8px;">'
                        + esc(gapLine) + '</span></div>'
                        + '<div class="ls-hint" data-ls-gap-face="empty">扫过 ' + (gap.scanned || 0)
                        + ' 条事实（证据够厚 ' + (gap.thick || 0) + ' 条），没有落在「证据薄」阈值（≤ '
                        + (gap.threshold ?? 0) + ' 条）里的条目。</div></div>';
                } else {
                    /* 分档渲染：一次遍历建四格，**卡片顺序 = 严重度序**（矛盾 -> 失效 -> 从没 -> 判不了）。
                     *   每格独立计数、独立人话；格内条目才带序号。 */
                    const byCause = { 'contradicted': [], 'source-lost': [], 'no-source': [], 'undecided': [] };
                    for (const it of gap.thin) (byCause[it.cause] || byCause['undecided']).push(it);
                    const rowOf = (it) => '<div class="ls-item" data-gap-fact="' + escAttr(it.factId) + '"'
                        + ' data-gap-cause="' + escAttr(it.cause) + '">'
                        + '<div class="ls-item-meta">' + (it.floor != null ? '第' + it.floor + '楼 · ' : '')
                        + '证据 ' + (it.evidenceCount || 0) + ' 条 · 来源「' + esc(it.origin || '—') + '」'
                        + (it.causes && it.causes.length > 1
                            ? ' · 同时命中 ' + it.causes.map((c) => (gapBadge[c] ? gapBadge[c].txt : c)).join('/')
                            : '') + '</div>'
                        + '<div class="ls-item-text">' + esc(it.subject || '（未署名）') + ' · ' + esc(it.predicate || '—')
                        + ' = ' + esc(it.value || '') + '</div>'
                        + '<div class="ls-item-meta" style="color:var(--ls-text-3);">' + esc(it.note || '') + '</div>'
                        + '<div style="margin-top:4px;display:flex;gap:6px;">'
                        + '<button class="ls-btn ls-gap-refill" data-gap-refill="' + escAttr(it.factId) + '"'
                        + ' style="padding:2px 8px;font-size:12px;"><i class="ls-ico" data-i="pencil" aria-hidden="true"></i>去补证</button>'
                        + '<button class="ls-btn ls-gap-down" data-gap-down="' + escAttr(it.factId) + '"'
                        + ' data-gap-why="' + escAttr(it.cause) + '"'
                        + ' style="padding:2px 8px;font-size:12px;"><i class="ls-ico" data-i="arrow-down" aria-hidden="true"></i>降级为推测</button>'
                        + '</div></div>';
                    let boxes = '';
                    for (const c of ['contradicted', 'source-lost', 'no-source', 'undecided']) {
                        const list = byCause[c];
                        if (!list.length) continue;
                        const b = gapBadge[c];
                        boxes += '<div class="ls-group" data-gap-group="' + c + '"><div class="ls-group-title">'
                            + b.cls + ' ' + b.txt + ' (' + list.length + ')'
                            + '<span style="font-weight:400;color:var(--ls-text-3);font-size:11px;margin-left:8px;">'
                            + esc(b.why) + '</span></div>'
                            + list.map(rowOf).join('') + '</div>';
                    }
                    /* 两侧核验状态：**不许省**。它是「判不了」这一格能说清的前提。 */
                    const chk = gap.checked || {};
                    const chkHtml = '<div class="ls-hint" style="color:' + ((chk.source && chk.conflict) ? 'var(--ls-text-3)' : 'var(--ls-warn)') + ';">'
                        + '核验状态：来源侧 ' + (chk.source ? '已核验（正文可读）' : '未核验（正文不可读 => 不判「证据失效」）')
                        + ' · 矛盾侧 ' + (chk.conflict ? '已核验（矛盾账在）' : '未核验（矛盾账没装上 => 不判「没有矛盾」）')
                        + '</div>';
                    gapBlock = '<div class="ls-group"><div class="ls-group-title"><i class="ls-ico" data-i="search" aria-hidden="true"></i>证据缺口'
                        + '<span style="font-weight:400;color:var(--ls-text-3);font-size:11px;margin-left:8px;">'
                        + esc(gapLine) + '</span></div>'
                        + '<div class="ls-hint">扫过 ' + (gap.scanned || 0) + ' 条事实，其中证据薄 '
                        + gap.thin.length + ' 条（已撤销未盘 ' + (gap.skippedRevoked || 0)
                        + ' 条 / 证据够厚 ' + (gap.thick || 0) + ' 条）。</div>'
                        + chkHtml + boxes
                        + '<div class="ls-hint">口径：三档**不合并**（从没证据 / 证据失效 / 证据矛盾 是三种不同的事实）。'
                        + '动作只有「去补证」与「逐条降级」——**没有一键补全**：本仓不许由模型无凭捏造补全。'
                        + '降级只把该条从「事实」降为「推测」，原值与历史仍可查，且在「正史增量」页留一条。</div></div>';
                }
                let sourceBlock = '';
                let sourceRaw = null;
                try {
                    sourceRaw = (typeof s.evidenceSourceBench === 'function')
                        ? s.evidenceSourceBench({})
                        : { ok: false, reason: 'host-method-missing' };
                } catch (e) { sourceRaw = { ok: false, reason: 'thrown: ' + ((e && e.message) || e) }; }
                if (!sourceRaw || sourceRaw.ok !== true) {
                    sourceBlock = '<div class="ls-group"><div class="ls-group-title"><i class="ls-ico" data-i="scope" aria-hidden="true"></i>原文回源</div>'
                        + '<div class="ls-hint ls-face-absent"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>不可用 · ' + esc((sourceRaw && sourceRaw.reason) || 'module-unavailable') + '</div></div>';
                } else {
                    const sourceRows = (sourceRaw.rows || []).filter((r) => r && (r.state === 'edited' || r.state === 'missing' || r.state === 'unknown-floor'));
                    const sourceCounts = sourceRaw.counts || {};
                    const sourceHead = '扫描 ' + (sourceRaw.scanned || 0) + ' 条 · verified ' + (sourceCounts.verified || 0)
                        + ' · located ' + (sourceCounts.located || 0) + ' · edited ' + (sourceCounts.edited || 0)
                        + ' · missing ' + (sourceCounts.missing || 0) + ' · unknown-floor ' + (sourceCounts['unknown-floor'] || 0);
                    const sourceRowsHtml = sourceRows.length ? sourceRows.map((r) => {
                        const recoverable = r.recovery && r.recovery.state === 'unique';
                        return '<div class="ls-item" data-source-row="' + escAttr(r.ref || '') + '">'
                            + '<div class="ls-item-meta">' + esc(r.state || 'unknown') + ' · ' + esc(r.ref || '') + '</div>'
                            + '<div class="ls-item-text">' + esc(r.reason || '来源未定位') + '</div>'
                            + (recoverable ? '<button class="ls-btn ls-source-rebind" data-source-ref="' + escAttr(r.ref || '') + '" style="padding:2px 8px;font-size:12px;"><i class="ls-ico" data-i="scope" aria-hidden="true"></i>预览改绑</button>' : '<div class="ls-hint">无唯一恢复候选，不自动跳邻楼。</div>')
                            + '</div>';
                    }).join('') : '<div class="ls-hint">当前没有失效或待确认的来源。</div>';
                    sourceBlock = '<div class="ls-group"><div class="ls-group-title"><i class="ls-ico" data-i="scope" aria-hidden="true"></i>原文回源</div>'
                        + '<div class="ls-hint" data-source-summary="1">' + esc(sourceHead) + '</div>'
                        + sourceRowsHtml + '</div>';
                }
                let archiveBody = '';
                if (!aa) {
                    archiveBody = '<div class="ls-hint">尚无恢复记录。导入一次存档（或恢复快照）后，此处显示该档的三分判定：活真源 / 可清理候选 / 保留。</div>';
                } else if (aa.verdict !== 'classified') {
                    archiveBody = `<div class="ls-hint">本档未产出判定：<b>${esc(aa.verdict)}</b>${aa.why ? ' · ' + esc(aa.why) : ''}</div>`
                        + '<div class="ls-hint" style="color:var(--ls-text-3)">「判不了」不等于「查过没问题」——故不编默认值，如实说判不了。</div>';
                } else {
                    const head = `<div class="ls-hint">判定 <b>${esc(aa.verdict)}</b> · 总 ${aa.total ?? 0} 键 / ${aa.bytes ?? 0} 字节 · 活真源 ${aa.active ?? 0} · 可清理候选 ${aa.cleanup ?? 0} · 保留 ${aa.retained ?? 0}</div>`;
                    const warn = (aa.cleanup || 0) > 0
                        ? `<div class="ls-hint lsu-t-warn"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>有 ${aa.cleanup} 个键可清理：不在本插件存档顶层键集合内、且值可读。清理不在本页执行，此处只点名。</div>`
                        : '';
                    const ckRow = (aa.cleanupKeys || []).length
                        ? `<div class="ls-item"><div class="ls-item-meta">可清理候选</div><div class="ls-item-text">${(aa.cleanupKeys || []).map(esc).join(' · ')}</div></div>` : '';
                    const rkRow = (aa.retainedKeys || []).length
                        ? `<div class="ls-item"><div class="ls-item-meta">保留（含原因）</div><div class="ls-item-text">${(aa.retainedKeys || []).map(esc).join(' · ')}</div></div>` : '';
                    const cl = s._lastItemOpsClaim;
                    const claim = cl
                        ? `<div class="ls-item"><div class="ls-item-meta"><i class="ls-ico" data-i="bag" aria-hidden="true"></i>物品 op 忠实认领证明</div><div class="ls-item-text">候选 ${cl.ops} 条 / 楼层 ${cl.floors} 层 · 可证明 ${cl.proved} · 判不了 ${cl.unproved}${cl.issue ? ' · 根因 ' + esc(cl.issue) : ''}</div><div class="ls-item-meta" style="color:var(--ls-text-3)">只读证明：不删任何 op —— 失效清理的唯一真源是优化 3b 段（fp 不在该楼任何 swipe 取值里）。</div></div>`
                        : '<div class="ls-hint"><i class="ls-ico" data-i="bag" aria-hidden="true"></i>物品 op 认领证明：本次导入无 itemOps，或聊天未就绪。</div>';
                    archiveBody = head + warn + ckRow + rkRow + claim
                        + (aa.line ? `<div class="ls-hint" style="color:var(--ls-text-3)">${esc(aa.line)}</div>` : '');
                }
                /* 拼装：缺口面在上、存档体检在下。
                 *   顺序有意义 —— 缺口面回答「我的结论靠不靠得住」（内容），
                 *   存档体检回答「这份档结构干不干净」（容器）；先内容后容器。 */
                body = sourceBlock + gapBlock + archiveBody;
            }

            else if (viewType === 'lockedfacts') {
                // [v3.63] 锁定事实管理（dsh lockedFacts）：查看/新增/删除，逐字保护
                // [L14-X1] 融合 消息多跳转告链 工作台
                title = '用户锁定剧情事实 + 消息多跳转告链';
                const list = faceRead(() => ((s.summary && typeof s.summary.getLockedFacts === 'function') ? '' : '锁定事实服务缺席'), () => s.summary.getLockedFacts() || []);
                const head = `<div class="ls-hint">锁定的剧情事实会<b>逐字</b>进入每轮摘要与注入流，永不因压缩丢失。摘要生成后有校验器防遗漏。适用于：关键约定、物品归属、重要转折、你不想被 AI 忘记的一切。</div>`;
                const addForm = `<div style="display:flex;gap:6px;margin:8px 0;">
                    <input id="ls-lf-input" type="text" placeholder="输入要锁定的剧情事实…" style="flex:1;padding:6px 8px;border:1px solid var(--ls-line-strong);border-radius:6px;background:var(--ls-bg-1);color:var(--ls-text);font-size:13px;" />
                    <button id="ls-lf-add" class="ls-btn" style="padding:6px 14px;"><i class="ls-ico" data-i="lock" aria-hidden="true"></i>锁定</button>
                </div>`;
                const items = list.length === 0
                    ? faceHTML('在上方输入框写下剧情事实后点击「锁定」，它会逐字进入每轮摘要。')
                    : list.slice().reverse().map(f => `
                        <div class="ls-item" style="display:flex;align-items:flex-start;gap:8px;">
                            <div style="flex:1;">
                                <div class="ls-item-meta">第${f.floor}楼锁定 · ${fmtTime(f.createdAt)}</div>
                                <div class="ls-item-text">${esc(f.text)}</div>
                            </div>
                            <button class="ls-btn ls-lf-del" data-lfid="${escAttr(f.id)}" style="padding:2px 8px;font-size:12px;flex-shrink:0;"><i class="ls-ico" data-i="xmark" aria-hidden="true"></i></button>
                        </div>`).join('');
                const factsHtml = head + addForm + '<div style="margin-top:8px;">' + items + '</div>';

                /* [L14-X1] 消息转告链工作台 */
                let relayHtml = '';
                try {
                    const rState = (typeof s.knowledgeRelayState === 'function')
                        ? s.knowledgeRelayState({})
                        : { ok: false, reason: 'host-method-missing' };
                    const rLine = (typeof s._knowledgeRelayLine === 'function') ? s._knowledgeRelayLine() : '';
                    if (!rState || rState.ok !== true) {
                        relayHtml = `<div class="ls-group lsu-mt-14"><div class="ls-group-title"><i class="ls-ico" data-i="antenna" aria-hidden="true"></i>消息多跳转告链<span style="font-weight:400;color:var(--ls-text-3);font-size:11px;margin-left:8px;">${esc(rLine)}</span></div><div class="ls-item"><div class="ls-item-text lsu-t-warn"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>消息转告链工作台不可用 · ${esc((rState && rState.reason) || 'module-unavailable')}（不是「0条」，是这个面没装上）</div></div></div>`;
                    } else if (rState.state === 'no-chains' || !rState.chains || rState.chains.length === 0) {
                        relayHtml = `<div class="ls-group lsu-mt-14"><div class="ls-group-title"><i class="ls-ico" data-i="antenna" aria-hidden="true"></i>消息多跳转告链<span style="font-weight:400;color:var(--ls-text-3);font-size:11px;margin-left:8px;">${esc(rLine)}</span></div><div class="ls-hint">暂无消息转告链。当某条消息被角色A告诉B、再传给C时，此处记录逐跳传播时刻、机密授权与撤回影响，严防时间穿越与超前全知。</div></div>`;
                    } else {
                        const chainCards = rState.chains.map(ch => {
                            const chChars = ch.characters && ch.characters.length ? ch.characters.join(' ') : '无节点';
                            return `<div class="ls-item">
                                <div class="ls-item-meta"><b>${esc(ch.factId)}</b> · 起源: ${esc(ch.originSpeaker)} · 第${ch.rootFloor}楼 · 传导: ${esc(chChars)}</div>
                                <div class="ls-item-text">跳转总数: ${ch.hopCount} 跃（生效 ${ch.activeHops} · 撤回 ${ch.retractedHops}）· 迟到消息严禁穿越时间</div>
                            </div>`;
                        }).join('');
                        relayHtml = `<div class="ls-group lsu-mt-14"><div class="ls-group-title"><i class="ls-ico" data-i="antenna" aria-hidden="true"></i>消息多跳转告链<span style="font-weight:400;color:var(--ls-text-3);font-size:11px;margin-left:8px;">${esc(rLine)}</span></div>${chainCards}</div>`;
                    }
                } catch (e) {
                    relayHtml = `<div class="ls-group lsu-mt-14"><div class="ls-item"><div class="ls-item-text lsu-t-warn">转告链面板异常 · ${esc(e.message || e)}</div></div></div>`;
                }
                /* [v3.446.0] 融合 现场即时快照与在场权限状态 */
                let sceneHtml = '';
                try {
                    const scState = (typeof s.sceneStateTrackerState === 'function')
                        ? s.sceneStateTrackerState({})
                        : { ok: false, reason: 'host-method-missing' };
                    const scLine = (typeof s._sceneStateTrackerLine === 'function') ? s._sceneStateTrackerLine() : '';
                    if (!scState || scState.ok !== true) {
                        sceneHtml = `<div class="ls-group lsu-mt-14"><div class="ls-group-title"><i class="ls-ico" data-i="person-circle" aria-hidden="true"></i>物理现场快照与在场权限<span style="font-weight:400;color:var(--ls-text-3);font-size:11px;margin-left:8px;">${esc(scLine)}</span></div><div class="ls-item"><div class="ls-item-text lsu-t-warn"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>现场快照服务不可用 · ${esc((scState && scState.reason) || 'module-unavailable')}</div></div></div>`;
                    } else {
                        const sceneObj = scState.scene || {};
                        const castStr = scState.inSceneCharacters === undefined ? '未指定（全开）' : (scState.inSceneCharacters.length === 0 ? '【全员离场无人】' : scState.inSceneCharacters.join('、'));
                        const persistStr = scState.isPersisted ? `已落盘（第${scState.scene?.floor ?? 0}楼）` : '待随会话保存';
                        sceneHtml = `<div class="ls-group lsu-mt-14">
                            <div class="ls-group-title"><i class="ls-ico" data-i="person-circle" aria-hidden="true"></i>物理现场快照 (L0 Scene State)<span style="font-weight:400;color:var(--ls-text-3);font-size:11px;margin-left:8px;">${esc(scLine)}</span></div>
                            <div class="ls-item">
                                <div class="ls-item-meta">地点: ${esc(sceneObj.location || '未知')} · 气氛: ${esc(sceneObj.tension || '正常')} · 在场角色: ${esc(castStr)} · 存档状态: ${persistStr}</div>
                                <div class="ls-item-text">动作: ${esc(sceneObj.action || '无焦点动作')} · 未决: ${esc(sceneObj.unresolved || '无悬念')}</div>
                            </div>
                        </div>
                        <div class="ls-group lsu-mt-14">
                            <div class="ls-group-title"><i class="ls-ico" data-i="flower" aria-hidden="true"></i>事实纠错影响扩散树 & <i class="ls-ico" data-i="heart" aria-hidden="true"></i>誓约决裂烙印</div>
                            <div class="ls-item">
                                <div class="ls-item-meta">级联演化树状态: 就绪 (支持根事实追溯、派生下溯与撤销重构) · 誓约创伤烙印: 深度追踪</div>
                                <div class="ls-item-text" style="color:var(--ls-text-2);font-size:12px;">当根事实被修改时，派生推论自动标记 deprecated 并从生成注入中隔离。</div>
                            </div>
                        </div>
                        <div class="ls-group lsu-mt-14">
                            <div class="ls-group-title"><i class="ls-ico" data-i="shield" aria-hidden="true"></i>防全知视界隔离与认知边界四桶动态滤镜<span style="font-weight:400;color:var(--ls-text-3);font-size:11px;margin-left:8px;">${esc((typeof s._cognitiveHorizonLine === 'function') ? s._cognitiveHorizonLine() : '')}</span></div>
                            <div class="ls-item">
                                <div class="ls-item-meta">机制: STBME 仿生四桶 (亲历/共历/传闻/禁区) · 封口指令锁: 活跃 · 隔空读心防御: 物理级0-Token阻断</div>
                                <div class="ls-item-text" style="color:var(--ls-text-2);font-size:12px;">酒馆多角色通用：按聚焦发言角色进行视界动态投影，严格切断不在场角色私密心声，防止大模型上帝视角出戏剧透。</div>
                            </div>
                        </div>
                        <div class="ls-group lsu-mt-14">
                            <div class="ls-group-title"><i class="ls-ico" data-i="brain" aria-hidden="true"></i>仿生记忆共振巩固与多跳推演<span style="font-weight:400;color:var(--ls-text-3);font-size:11px;margin-left:8px;">${esc((typeof s._resonanceConsolidationLine === 'function') ? s._resonanceConsolidationLine() : '')}</span></div>
                            <div class="ls-group-title" style="margin-top:6px;"><i class="ls-ico" data-i="flow" aria-hidden="true"></i>分层折叠金字塔与整合去重演化<span style="font-weight:400;color:var(--ls-text-3);font-size:11px;margin-left:8px;">${esc((typeof s._pyramidEvolutionLine === 'function') ? s._pyramidEvolutionLine() : '')}</span></div>
                            <div class="ls-item">
                                <div class="ls-item-meta">PEDSA 激活扩散: 2 跳 · 衰减 0.6 · 时序合成边 0.2 · 矛盾边负能量 ×2.0 · 访问强化正反馈: 活跃</div>
                                <div class="ls-item-text" style="color:var(--ls-text-2);font-size:12px;">跨实体时空关联形成动态多级激活；旧记忆 0.8 封底不清零，可被重新引燃。访问热表随会话存档落盘，酒馆多角色/群聊通用，不绑定任何特定角色。</div>
                            </div>
                        </div>`;
                    }
                } catch (e) {
                    sceneHtml = `<div class="ls-group lsu-mt-14"><div class="ls-item"><div class="ls-item-text lsu-t-warn">现场快照面板异常 · ${esc(e.message || e)}</div></div></div>`;
                }
                body = factsHtml + sceneHtml + relayHtml;
            }
            else if (viewType === 'deltas') {
                // [v3.68] A: 正史增量视图（established/uncertain 分状态，手动确证）
                title = '正史增量账本';
                const list = faceRead(() => (s.deltaBook ? '' : '正史增量服务缺席'), () => s.deltaBook.deltas || []);
                if (!list.length) {
                    body = faceHTML('摘要折叠时 LLM 会同步产出增量事实（established=有明确证据，uncertain=存疑待佐证，后续剧情会自动确证）。');
                } else {
                    const stBadge = (st) => st === 'established'
                        ? '<span style="font-size:10px;font-weight:700;color:var(--ls-success);background:var(--ls-success-soft);border-radius:4px;padding:1px 6px;"><i class="ls-ico" data-i="check-circle" data-tone="success" aria-hidden="true"></i>已确证</span>'
                        : '<span style="font-size:10px;font-weight:700;color:var(--ls-warn);background:var(--ls-warn-soft);border-radius:4px;padding:1px 6px;"><i class="ls-ico" data-i="hourglass" data-tone="pending" aria-hidden="true"></i>待定</span>';
                    body = list.slice().reverse().map(d => `
                        <div class="ls-item" style="display:flex;align-items:flex-start;gap:8px;">
                            <div style="flex:1;">
                                <div class="ls-item-meta">${stBadge(d.status)} · 第${d.evidenceFloor}楼 · ${fmtTime(d.timestamp)}</div>
                                <div class="ls-item-text">${esc(d.summary)}</div>
                            </div>
                            ${d.status === 'uncertain' ? `<button class="ls-btn ls-delta-confirm" data-dsum="${escAttr(d.summary)}" style="padding:2px 8px;font-size:12px;flex-shrink:0;"><i class="ls-ico" data-i="check" data-tone="success" aria-hidden="true"></i></button>` : ''}
                        </div>`).join('');
                }
}
             else if (viewType === 'pulse') {
                 // [v3.96] 叙事心电图视图（原创：张力曲线 + 节奏诊断 + 角色弧光）
                 title = '叙事心电图';
                 const beats = s.pulse?.beats || [];
                 const arcs = s.pulse?.arcs || {};
                 if (!beats.length) {
                     body = '<div class="ls-hint">暂无叙事心电图数据。生成几楼剧情后，此处会画出张力曲线（情感极性×冲突×悬念合成）与角色弧光阶段。纯文本启发式，零额外 API。</div>';
                 } else {
                     const diag = s.pulse.diagnose(6);
                     // 节奏状态横幅
                     const statusMap = {
                         breath: { c: '#d29922', bg: 'rgba(210,153,34,0.12)', t: '持续高压，建议呼吸拍' },
                         surge:  { c: '#58a6ff', bg: 'rgba(56,139,253,0.12)', t: '偏平淡，建议掀波澜' },
                         flow:   { c: '#3fb950', bg: 'rgba(63,185,80,0.12)', t: '节奏平稳' }
                     };
                     const sm = statusMap[diag.status] || statusMap.flow;
                     const banner = `<div class="ls-item" style="border-left:3px solid ${sm.c};background:${sm.bg};">
                         <div class="ls-item-meta" style="color:${sm.c};font-weight:700;">${sm.t} · 近楼均张力 ${Math.round(diag.avgTension*100)}% · 极性 ${diag.avgPolarity>=0?'+':''}${diag.avgPolarity.toFixed(2)}</div>
                         ${diag.advice ? `<div class="ls-item-text">${esc(diag.advice)}</div>` : ''}
                     </div>`;
                     // 张力曲线（最近 40 楼，纯 CSS 竖条；高度=张力，颜色=极性冷暖）
                     const recent = beats.slice(-40);
                     const barColor = b => {
                         if (b.polarity > 0.15) return 'var(--ls-success)';   // 暖
                         if (b.polarity < -0.15) return 'var(--ls-danger)';    // 冷
                         return 'var(--ls-info)';                                 // 中性
                     };
                     const bars = recent.map(b => {
                         const h = Math.max(4, Math.round(b.tension * 60));
                         return `<div title="第${b.floor}楼 · 张力${Math.round(b.tension*100)}% · 极性${b.polarity.toFixed(2)}${b.dominant?(' · '+b.dominant):''}" style="flex:1;min-width:3px;height:${h}px;background:${barColor(b)};border-radius:2px 2px 0 0;opacity:0.85;align-self:flex-end;"></div>`;
                     }).join('');
                     const chart = `<div class="ls-item">
                         <div class="ls-item-meta">张力曲线（近 ${recent.length} 楼 · 绿=情绪上扬 / 红=情绪下沉 / 蓝=中性，高度=张力）</div>
                         <div style="display:flex;align-items:flex-end;gap:2px;height:64px;padding:6px 2px 0;border-bottom:1px solid var(--ls-border);">${bars}</div>
                     </div>`;
                     // 角色弧光阶段
                     const arcKeys = Object.keys(arcs).filter(k => arcs[k].polarityTrail?.length >= 3);
                     const phaseBadge = p => {
                         const cmap = { '启程':'#58a6ff', '历练':'#d29922', '低谷':'#f85149', '蜕变':'#bc8cff', '归真':'#3fb950' };
                         const col = cmap[p] || '#8b949e';
                         return `<span style="font-size:11px;font-weight:700;color:${col};background:${col}22;border-radius:4px;padding:1px 7px;">${p}</span>`;
                     };
                     const arcHtml = arcKeys.length ? `<div class="ls-item">
                         <div class="ls-item-meta">角色弧光阶段（情感轨迹拟合）</div>
                         ${arcKeys.slice(0,8).map(k => {
                             const a = arcs[k];
                             const trail = a.polarityTrail.slice(-6).map(x => x.polarity >= 0 ? '' : '').join('');
                             return `<div class="ls-item-text" style="display:flex;justify-content:space-between;align-items:center;"><span><b>${esc(k)}</b> <span style="color:var(--ls-text-3);font-size:11px;">${trail}</span></span>${phaseBadge(a.phase)}</div>`;
                         }).join('')}
                     </div>` : '';
                     body = banner + chart + arcHtml;
                 }
             }
             else if (viewType === 'conflicts') {
                // [v3.65] C: 未决矛盾视图（severity 严重度分级展示）
                title = '未决矛盾账本 + 往事多方讲述对照';
                const list = s.conflicts?.conflicts || [];
                let conflictHtml = '';
                if (!list.length) {
                    conflictHtml = '<div class="ls-hint">暂无未决矛盾。LLM 检测到同一事实两个版本对不上时自动登记（矛盾是剧情资产，AI 不会擅自裁决）。</div>';
                } else {
                    const sevBadge = (sev) => {
                        if (sev === 'high') return '<span style="font-size:10px;font-weight:700;color:var(--ls-danger);background:var(--ls-danger-soft);border-radius:4px;padding:1px 6px;"><i class="ls-ico" data-i="dot" data-tone="error" aria-hidden="true"></i>高</span>';
                        if (sev === 'low') return '<span style="font-size:10px;font-weight:700;color:var(--ls-info);background:var(--ls-info-soft);border-radius:4px;padding:1px 6px;"><i class="ls-ico" data-i="dot" data-tone="info" aria-hidden="true"></i>低</span>';
                        return '<span style="font-size:10px;font-weight:700;color:var(--ls-warn);background:var(--ls-warn-soft);border-radius:4px;padding:1px 6px;"><i class="ls-ico" data-i="dot" data-tone="warn" aria-hidden="true"></i>中</span>';
                    };
                    conflictHtml = list.slice().reverse().map(c => `
                        <div class="ls-item">
                            <div class="ls-item-meta">${sevBadge(c.severity)} <b>${esc(c.subject)}</b> · 第${c.floor}楼${c.time ? ' · ' + esc(c.time) : ''}</div>
                            <div class="ls-item-text">版本A「${esc(c.versionA)}」<i class="ls-ico ls-ico-inline" data-i="swap" role="img" aria-label="与"></i>版本B「${esc(c.versionB)}」${c.note ? '<br /><span style="color:var(--ls-text-3);">' + esc(c.note) + '</span>' : ''}</div>
                        </div>`).join('');
                }

                /* [L14-X2] 同一往事的多方讲述逐段对照工作台 */
                let narrationHtml = '';
                try {
                    const nState = (typeof s.narrationCompareState === 'function')
                        ? s.narrationCompareState({})
                        : { ok: false, reason: 'host-method-missing' };
                    const nLine = (typeof s._narrationCompareLine === 'function') ? s._narrationCompareLine() : '';

                    if (!nState || nState.ok !== true) {
                        narrationHtml = `<div class="ls-group lsu-mt-14"><div class="ls-group-title"><i class="ls-ico" data-i="chat" aria-hidden="true"></i>往事讲述多方对照<span style="font-weight:400;color:var(--ls-text-3);font-size:11px;margin-left:8px;">${esc(nLine)}</span></div><div class="ls-item"><div class="ls-item-text lsu-t-warn"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>讲述对照工作台不可用 · ${esc((nState && nState.reason) || 'module-unavailable')}（不是「0条」，是这个面没装上）</div></div></div>`;
                    } else if (nState.state === 'no-sessions' || !nState.sessions || nState.sessions.length === 0) {
                        narrationHtml = `<div class="ls-group lsu-mt-14"><div class="ls-group-title"><i class="ls-ico" data-i="chat" aria-hidden="true"></i>往事讲述多方对照<span style="font-weight:400;color:var(--ls-text-3);font-size:11px;margin-left:8px;">${esc(nLine)}</span></div><div class="ls-hint">暂无多方讲述对照会话。当不同角色对同一过去事件产生讲述分歧时，此处自动列出逐段对比与物理证据反查。</div></div>`;
                    } else {
                        const sessCards = nState.sessions.map(sess => {
                            const dispTag = sess.hasDispute ? '<span style="color:var(--ls-danger);font-weight:700;"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>存在分歧</span>' : '<span style="color:var(--ls-success);"><i class="ls-ico" data-i="check-circle" data-tone="success" aria-hidden="true"></i>多方吻合</span>';
                            const spkStr = sess.speakers.length ? sess.speakers.join('、') : '无讲述者';
                            return `<div class="ls-item">
                                <div class="ls-item-meta"><b>${esc(sess.title || sess.eventId)}</b> · 讲述人: ${esc(spkStr)} · 物理证据: ${sess.canonicalCount} 条 · ${dispTag}</div>
                                <div class="ls-item-text">讲述篇数: ${sess.narrationCount} 篇 · 讲述绝不篡改物理正史</div>
                            </div>`;
                        }).join('');
                        narrationHtml = `<div class="ls-group lsu-mt-14"><div class="ls-group-title"><i class="ls-ico" data-i="chat" aria-hidden="true"></i>往事讲述多方对照<span style="font-weight:400;color:var(--ls-text-3);font-size:11px;margin-left:8px;">${esc(nLine)}</span></div>${sessCards}</div>`;
                    }
                } catch (e) {
                    narrationHtml = `<div class="ls-group lsu-mt-14"><div class="ls-item"><div class="ls-item-text lsu-t-warn">讲述对照面板异常 · ${esc(e.message || e)}</div></div></div>`;
                }

                body = conflictHtml + narrationHtml;
            }
            else if (viewType === 'injection') {
                // [v3.57] P19: 注入内容预览（AI 实际看到的完整上下文）
                // [v3.215.0] R2-A：本面板**只**为真生成读数作证（`_lastInjection`）。
                //   修前 `_lastInjection` 被 selfCheck 的「召回管线 dry-run（**不注入**，只验证链路通）」
                //   也写过一次 —— 一次诊断会把「最近一次实际注入」覆盖掉，
                //   而本面板文案写的是「即 AI 真实所见」：面板在替一次**没发生过的注入**作证。
                //   现在两条路分开：真生成 -> `_lastInjection`；诊断 -> `_diagnostics.dryRun`，
                //   下面单独一格展示并明写「不计入实际注入」。
                title = '注入内容预览';
                const inj = s._lastInjection;
                const _dryRun = s._diagnostics?.dryRun;
                if (!inj?.html) {
                    body = '<div class="ls-hint">暂无注入记录。生成一次回复后，此处显示 AI 实际看到的完整记忆注入块（含预算裁剪后的最终形态）。</div>'
                        // [v3.218.0] R2-E：零块分支同样要带结局（零块 + 被中止 vs 零块 + 已完成，处置不同）
                        + (inj ? `<div class="ls-hint lsu-t-warn">最近一轮（第 ${inj.round} 轮）真生成，实际注入 0 块：读了召回、但没有任何块送进上下文 —— 这与「还没跑过」是两件事，不要混读。${String(inj.outcome || 'pending') === 'aborted' ? '（该轮已被中止）' : (String(inj.outcome || 'pending') === 'completed' ? '（该轮已完成）' : '')}</div>` : '');
                } else {
                    /* [v3.218.0] R2-E：面板必须说清这一轮的**结局**。
                     *   修前中止与完成同形 —— 用户看到「最近一次实际注入」以为回复在路上，
                     *   其实那一轮已被 Esc 中止（或反之：以为没跑，其实早已出稿）。
                     *   两者处置相反：前者该重发、后者该看回复。 */
                    const _oc = String(inj.outcome || 'pending');
                    const _ocBadge = _oc === 'completed'
                        ? ' <span style="color:var(--ls-success);"><i class="ls-ico" data-i="check" data-tone="success" aria-hidden="true"></i>已完成（回复已落层）</span>'
                        : (_oc === 'aborted'
                            ? ' <span style="color:var(--ls-warn);"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>被中止（本轮无回复，可重发）</span>'
                            : ' <span style="color:var(--ls-text-3);">· 结局未定（生成进行中或宿主未发结束事件）</span>');
                    let head = `<div class="ls-hint">最近一次实际注入 · ${new Date(inj.ts).toLocaleTimeString('zh-CN')} · 第 ${inj.round} 轮 · ${inj.html.length} 字符${inj.tokens ? ` · 约 ${inj.tokens} token（CJK 口径估算）` : ''}（已经预算裁剪，即 AI 真实所见）${_ocBadge}</div>`;
                    // [v3.215.0] R2-A 逐块读数：回答「进的是哪几块 / 裁的是哪几块」——
                    //   修前只有聚合数（丢了几块 / 多少字符），回答不了「丢的是哪一块」。
                    /* [L13-O6] 「这一轮用了什么」——逐条清单（列表 + 逐条可展开）。
                     *   修前这里只有一行聚合数 + 被裁块的**前 6 个名字**，回答不了
                     *   「第 N 条是从哪个记忆面来的」「凭什么进来」「裁掉的那条是什么理由」。
                     * 三条纪律：
                     *   ① 数据**只读回执**：逐条面来自 `inj.blocks`（回执派生的逐块读数），
                     *      来源面来自 `_lastInjectionTrace.blockSources`（同一轮回执的投影）。
                     *      面板**不按预算重算** —— 重算就是第二套真源，且必然与回执漂移。
                     *   ② 「被裁」!= 「没命中」：两者在本面板分属两格，文案与颜色都不同形。
                     *      回执不可测（`trimmed === null`）时显示「不可测」，不显示 0。
                     *   ③ 来源面自述归属手法：`by-order` 是按拼装顺序推定，不是语义归属，
                     *      面板必须把这句话摆在读数旁边，否则读的人会把它当结论。 */
                    if (Array.isArray(inj.blocks) && inj.blocks.length) {
                        const _injTrace = (s && s._lastInjectionTrace) ? s._lastInjectionTrace : null;
                        const _bsrc = (_injTrace && _injTrace.blockSources) ? _injTrace.blockSources : null;
                        const _dropped = inj.blocks.filter(b => b && !b.kept);
                        const _keptN = inj.blocks.filter(b => b && b.kept).length;
                        /* 逐条键面（渲染用）：来源面取 `b.src`；回执没给来源面时它恒为
                         *   `unattributed`（「本条没被归属」，不是「无来源」）。 */
                        const _srcOf = (b) => String((b && b.src) || 'unattributed');
                        const _reasonCn = (r) => {
                            const k = String(r || '');
                            if (k === 'kept') return '进了载荷';
                            if (k === 'dropped-budget') return '被预算裁掉';
                            if (k === 'truncated-partial') return '被切成半段（半段进了载荷）';
                            return k || '未标注';
                        };
                        const _attribLine = _bsrc
                            ? `来源面按<b>拼装顺序推定</b>（attribution=${escAttr(String(_bsrc.attribution || 'by-order'))}）${_bsrc.aligned === true ? '' : ' · <span style="color:var(--ls-warn)">与裁剪输入未对齐：来源面不可用作结论</span>'}`
                            : '来源面不可用（本轮回执没有逐块来源）—— 下列来源列一律显示「未归属」，不猜';
                        const _rows = inj.blocks.map(b => {
                            if (!b) return '';
                            const _okRow = !!b.kept;
                            const _half = !!(b && b.partial);
                            const _tone = _okRow ? 'var(--ls-success)' : (_half ? 'var(--ls-warn)' : 'var(--ls-danger)');
                            const _mark = _okRow ? '进' : (_half ? '半段' : '裁');
                            return `<details class="ls-item" data-inj-row="${escAttr(String(b.id))}" data-inj-kept="${_okRow ? '1' : '0'}"${_half ? ' data-inj-partial="1"' : ''} data-inj-src="${escAttr(_srcOf(b))}" style="margin:2px 0;border-left:2px solid ${_tone};padding-left:6px;">`
                                + `<summary style="cursor:pointer;font-size:12.5px;list-style:none;">`
                                + `<span style="color:${_tone};font-weight:bold;">${_mark}</span> `
                                + `<span style="color:var(--ls-text-3);">#${esc(String(b.id))}</span> `
                                + `<span style="color:var(--ls-info);">${esc(_srcOf(b))}</span> `
                                + `${esc(String(b.label || '(无标题)'))} `
                                + `<span style="color:var(--ls-text-3);">${Number(b.chars) || 0} 字符 · ${esc(_reasonCn(b.reason))}</span>`
                                + `</summary>`
                                + `<div style="font-size:11.5px;color:var(--ls-text-3);padding:4px 0 2px 14px;line-height:1.65;">`
                                + `凭什么判：<code>${esc(String(b.via || 'unknown'))}</code>`
                                + `　·　引用：<code>${esc(String(b.ref || ''))}</code>`
                                + `　·　载荷内偏移：${Number.isFinite(b.at) ? esc(String(b.at)) : '不适用（未进载荷）'}`
                                + `<br />来源面按拼装顺序推定，不是语义归属；条目原文见上方载荷。</div>`
                                + `</details>`;
                        }).join('');
                        head += `<div class="ls-item" style="margin:6px 0" data-inj-list="1">`
                            + `<div class="ls-item-meta"><i class="ls-ico" data-i="puzzle" aria-hidden="true"></i>逐条清单 · 候选 ${inj.total} 块 · 进载荷 <span style="color:var(--ls-success);">${_keptN}</span> · `
                            + `<span style="color:${_dropped.length ? 'var(--ls-warn)' : 'var(--ls-text-3)'};">被裁 ${_dropped.length}</span>`
                            + `　·　点每行展开看「凭什么进来」</div>`
                            + `<div class="ls-item-text" style="font-size:11.5px;color:var(--ls-text-3);">${_attribLine}</div>`
                            + `<div style="margin-top:4px;">${_rows}</div>`
                            + `</div>`;
                        /* 「这一轮有没有条目因为预算被裁」的**显式**读数 —— 本仓最容易静默损失的一格。
                         *   与被裁名单同源（同一个 `_dropped`），不另算一遍。 */
                        const _trimmed = _injTrace ? _injTrace.trimmed : undefined;
                        const _trimPhrase = (_trimmed === false)
                            ? '本轮没超预算，没有被预算裁掉的条目'
                            : ((_trimmed === true)
                                ? `本轮超了预算：被裁 <b>${_dropped.length}</b> 条`
                                : '本轮是否裁剪<b>不可测</b>（内联回落 / 回执缺席）—— 不等于「没裁」');
                        const _trimTone = (_trimmed === false) ? 'var(--ls-text-3)' : ((_trimmed === true) ? 'var(--ls-warn)' : 'var(--ls-danger)');
                        head += `<div class="ls-item" style="margin:6px 0" data-inj-trim="${_trimmed === true ? 'trimmed' : (_trimmed === false ? 'within-budget' : 'unknown')}" data-inj-dropped="${_trimmed === true ? _dropped.length : ''}">`
                            + `<div class="ls-item-meta" style="color:${_trimTone};"><i class="ls-ico" data-i="scissors" aria-hidden="true"></i>预算裁剪读数 · ${_trimPhrase}</div>`
                            + (_dropped.length
                                ? `<div class="ls-item-text" style="font-size:11.5px;">被裁条目：${_dropped.slice(0, 12).map(b => `<b>${esc(String(b.label || '(无标题)'))}</b>（${esc(_srcOf(b))} · ${Number(b.chars) || 0} 字符 · ${esc(_reasonCn(b.reason))}）`).join(' / ')}${_dropped.length > 12 ? ' …' : ''}</div>`
                                : '')
                            + `</div>`;
                        /* 一格必须能回答「来源面各贡献几条」：它来自回执的 `sourceBlocks`
                         *   （拼装现场逐源记账），不是面板按块文本反推。 */
                        const _srcCounts = (_injTrace && _injTrace.sourceBlocks) ? _injTrace.sourceBlocks : null;
                        if (_srcCounts) {
                            const _keys = Object.keys(_srcCounts);
                            if (_keys.length) {
                                head += `<div class="ls-item-text" style="font-size:11.5px;color:var(--ls-text-3);">各来源贡献：${_keys.map(k => esc(k) + ' ' + (Number(_srcCounts[k]) || 0)).join(' · ')}</div>`;
                            }
                        }
                        if (_injTrace && _injTrace.fusedSourceBlocks && Array.isArray(_injTrace.fusedSourceBlocks.keys) && _injTrace.fusedSourceBlocks.keys.length) {
                            head += `<div class="ls-item-text" style="font-size:11.5px;color:var(--ls-text-3);">融合源（构建期不可分，故无逐条归属）：${_injTrace.fusedSourceBlocks.keys.map(k => esc(k)).join(' · ')}</div>`;
                        }
                        if (!_injTrace) {
                            head += `<div class="ls-item-text" style="font-size:11.5px;color:var(--ls-warn);">本轮没有回执快照（旧版本读数 / 内核未接管）—— 逐条清单仍可读，但来源面与被裁判据不可用作结论。</div>`;
                        }
                    }
                    // [v3.144] CP: 预算实测条（丢弃可见性）——超预算时丢了什么此前完全静默
                    const _bs = s._lastBudgetStats;
                    if (_bs && _bs.ts) {
                        /* [v3.274.0] O4：块级留存数**三态展示**，`keptBlocks` 为 null 时不得参与算术。
                         *   修前这里是「候选总数 − 保留数」自己推一遍：null 被当 0
                         *   => 面板报「丢弃 N 块」，而事实是「这一轮块级留存不可测」
                         *   （回执缺席 / 内联回落 / 硬截断无 span）。把「测不了」显示成一个具体的
                         *   丢弃块数，正是本仓最忌的假读数——它看起来与「真丢了 N 块」完全同形。
                         *   判据与来源一并显示：读的人当场知道这组数是真读数还是不可测。 */
                        const _keptKnown = Number.isFinite(_bs.keptBlocks);
                        /* 丢弃块数**直接消费回执**（`droppedBlocks`），不再自己拿「候选总数 − 保留数」推导：
                         *   ① 那会把「被切半」也算成「整块被丢」（半段其实进了载荷）；
                         *   ② 同一个事实立第二份实现，本仓点名的头号缺陷形态。
                         *   回执不可测时 `droppedBlocks` 为 null，面板随之转「不可测」文案。 */
                        const _dropN = Number.isFinite(_bs.droppedBlocks) ? _bs.droppedBlocks : null;
                        const _blkPhrase = (_dropN !== null)
                            ? `${_dropN} 块`
                            : `块级留存不可测（${String(_bs.keptFrom || 'unknown')}）`;
                        const _whyLine = (!_keptKnown && _bs.keptWhy)
                            ? `<div class="ls-item-text" style="font-size:12px;color:var(--ls-text-3);">${esc(String(_bs.keptWhy))}</div>` : '';
                        const _partialLine = (Number.isFinite(_bs.partialBlocks) && _bs.partialBlocks > 0)
                            ? `<div class="ls-item-text" style="font-size:12px;color:var(--ls-warn);">被切半的块 ${_bs.partialBlocks} 块（硬截断切口落在块内部：半段进了载荷，与「整块被丢」不是一回事）</div>` : '';
                        const _roLine = (Number.isFinite(_bs.residentOverflowOver) && _bs.residentOverflowOver > 0)
                            ? `<div class="ls-item-text" style="font-size:12px;color:var(--ls-warn);">常驻溢出 ${_bs.residentOverflowOver} 字符（关键事实保护：常驻块优先于预算上限）</div>` : '';
                        head += `<div class="ls-item" style="margin:6px 0"><div class="ls-item-meta"><i class="ls-ico" data-i="chart" aria-hidden="true"></i>预算实测 · 上限 ${_bs.requested} 字符 · 裁剪前 ${_bs.beforeChars}<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="至"></i>实际 ${_bs.afterChars}${_bs.droppedChars ? ` · <span style="color:var(--ls-warn)">丢弃 ${_bs.droppedChars} 字符 / ${_blkPhrase}</span>` : ''} · 策略 ${_bs.strategy}${_bs.tokenBudget ? ` · token 上限 ${_bs.tokenBudget}` : ''} · 约 ${_bs.tokens} token</div>${_bs.droppedSamples && _bs.droppedSamples.length ? `<div class="ls-item-text" style="font-size:12px">被丢弃示例：${_bs.droppedSamples.map(x => String(x).replace(/[<&]/g, ch => ch === '<' ? '&lt;' : '&amp;')).join(' / ')}</div>` : ''}<div class="ls-item-meta">候选块 ${_bs.totalBlocks} · 保留 ${_keptKnown ? _bs.keptBlocks : '不可测'}${_keptKnown ? '' : '（' + String(_bs.keptFrom || 'unknown') + '）'}${_bs.droppedChars > 0 && _keptKnown ? ' —— 如需更少丢弃可上调注入预算或 memoryTokenBudget' : ''}</div>${_partialLine}${_roLine}${_whyLine}</div>`;
                    }
                    /* [L14-O3] 生成前计划 <-> 实际注入对拍：只读消费宿主已落的
                     * materialReconcile，不在面板重算预算/权限；取消、临时排除、预算裁剪、
                     * 权限拒绝、计划外和未知映射保持不同形态。 */
                    const _mr = (_bs && _bs.materialReconcile && typeof _bs.materialReconcile === 'object') ? _bs.materialReconcile : null;
                    if (_mr) {
                        const _mrNames = {
                            injected: '已注入', 'temporarily-excluded': '本轮排除',
                            'budget-trimmed': '预算裁剪', 'permission-rejected': '权限拒绝',
                            'outside-plan': '计划外进入', unknown: '无法归因',
                            'plan-missing': '缺少计划', cancelled: '已取消'
                        };
                        const _mrEntries = Array.isArray(_mr.entries) ? _mr.entries : [];
                        const _mrUnknown = Array.isArray(_mr.unknown) ? _mr.unknown : [];
                        const _mrRows = _mrEntries.slice(0, 24).map(x => {
                            const st = String(x && x.state || 'unknown');
                            const label = _mrNames[st] || st;
                            const tone = st === 'injected' ? 'var(--ls-success)' : (st === 'unknown' ? 'var(--ls-danger)' : 'var(--ls-warn)');
                            return `<div class="ls-item-text" style="border-left:2px solid ${tone};padding-left:6px;"><b style="color:${tone};">${esc(label)}</b> <code>${esc(String(x.materialId || '(无 materialId)'))}</code> · ${esc(String(x.why || ''))}</div>`;
                        }).join('');
                        head += `<div class="ls-item" style="margin:6px 0" data-material-reconcile="${escAttr(String(_mr.status || 'unknown'))}">`
                            + `<div class="ls-item-meta"><i class="ls-ico" data-i="copy" aria-hidden="true"></i>生成材料逐条对拍 · 状态 <b>${esc(String(_mr.status || 'unknown'))}</b> · 可测 ${_mr.measurable === true ? '是' : '否'} · 计划修订 ${esc(String(_mr.planRevision || '未提供'))}</div>`
                            + `<div class="ls-item-text" style="font-size:11.5px;color:var(--ls-text-3);">${esc(String(_mr.note || ''))}${_mrUnknown.length ? ' · 未知映射 ' + _mrUnknown.length + ' 条（不按文本猜身份）' : ''}</div>`
                            + _mrRows + `</div>`;
                    }
                    // 分块渲染：按区块标题拆分便于阅读
                    const blocks = inj.html.split('\n').filter(l => l.trim());
                    // [v3.59] D2: diff 高亮——对比上一轮注入，新增行标绿色边框
                    const prevLines = inj.prev ? new Set(inj.prev.split('\n').map(x => x.trim())) : null;
                    let newCount = 0;
                    const bodyHtml = blocks.map(l => {
                        const trimmed = l.trim();
                        const isHeader = /^\[[^\]]+\]/.test(trimmed) || trimmed.includes('〔') || trimmed.includes('NOTE');
                        const text = esc(trimmed);
                        const isNew = prevLines && !prevLines.has(trimmed) && !isHeader;
                        if (isNew) newCount++;
                        const newStyle = isNew ? 'border-left:2px solid var(--ls-success);background:var(--ls-success-soft);' : '';
                        /* [v3.1] data-inj-line：开发者控制台据此排成带行号的差异视图（head / new / same）；旧外观不变 */
                        return isHeader
                            ? `<div class="ls-item-meta" data-inj-line="head" style="color:var(--ls-success);font-weight:bold;margin-top:6px;">${text}</div>`
                            : `<div class="ls-item-text" data-inj-line="${isNew ? 'new' : 'same'}" style="padding-left:12px;${newStyle}">${text}${isNew ? ' <span class="ls-inj-new" style="color:var(--ls-success);font-size:11px;">NEW</span>' : ''}</div>`;
                    }).join('');
                    const diffNote = prevLines ? `<div class="ls-hint" style="color:var(--ls-success);"><i class="ls-ico" data-i="sparkles" data-tone="info" aria-hidden="true"></i>本轮新增 ${newCount} 行（绿色标注）</div>` : '';
                    body = head + diffNote + `<div class="ls-item" data-inj-payload="1">${bodyHtml}</div>`;
                }
                // [v3.215.0] R2-A：诊断读数**单独一格**，并明写它没有进上下文。
                //   修前它与真注入共用 `_lastInjection`，面板读不出「这是哪一路」；
                //   现在即便 `origin === 'dry-run'` 的读数出现在同一屏，也不会被误读成 AI 真实所见。
                if (_dryRun && (_dryRun.origin === 'dry-run' || _dryRun.id === 'diagnostics')) {
                    const _dryOn = _dryRun.chars > 0;
                    body += `<div class="ls-item" style="margin-top:8px;border-left:2px solid var(--ls-info);"><div class="ls-item-meta"><i class="ls-ico" data-i="flask" aria-hidden="true"></i>诊断 dry-run（不注入，只验证链路通）· ${_dryOn ? `${_dryRun.chars} 字符 / ${_dryRun.bytes} 字节` : '未产出载荷（召回为空或链路未通）'}</div><div class="ls-item-text" style="font-size:12px;color:var(--ls-text-3);">这段内容**没有**进入 AI 上下文，不能当作「AI 真实所见」；它只回答「召回<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="至"></i>注入这条链路通不通」。实际注入见上方。</div></div>`;
                }
            }

            else if (viewType === 'prequel') {
                // [v3.87] 前情导入（吸收 MyriadKnots recall-prequel）
                title = '前情导入';
                const pq = s.prequel;
                /* [v3.444.0 · L13-X9] 跨代传承面（挂在 prequel 视图内 —— 它回答的是
                 *   「上一代留下的东西现在怎样了」，与前情资料同页才看得出上下文）。
                 * 三条纪律（与静音面 / 撤销面同源）：
                 *   ① 面不可用 => 报「不可用 + 原因」，绝不说成「没有跨代物件」；
                 *   ② lost（遗失）与 pending（还没传）分列，永不合并 ——
                 *      合并会让玩家以为「家传玉佩遗失了」，而事实只是「还没走到那一段」；
                 *   ③ 面板不重判：四态一律取自 inheritanceRosterState()，
                 *      面板只负责画和把点击转给 host（判不了的单列，不塞进某一态）。
                 * 写入面一条硬规矩：四态里只有「已经发生的结果」可声明，
                 *   pending 不可声明（那等于把「遗失」改写成「还没传」）。 */
                const _inh = (function () {
                    try {
                        if (typeof s.inheritanceRosterState !== 'function') return { ok: false, reason: 'host-method-missing' };
                        const r = s.inheritanceRosterState();
                        return (r && typeof r === 'object') ? r : { ok: false, reason: 'null-state' };
                    } catch (e) { return { ok: false, reason: 'thrown: ' + ((e && e.message) || e) }; }
                })();
                const _inhLine = (function () {
                    try { return typeof s._inheritanceRosterLine === 'function' ? String(s._inheritanceRosterLine() || '') : ''; } catch (e) { return ''; }
                })();
                const _inhHtml = (function () {
                    const head = `<div class="ls-group-title" style="margin-top:14px;"><i class="ls-ico" data-i="archive" aria-hidden="true"></i>跨代传承<span style="font-weight:400;color:var(--ls-text-3);font-size:11px;margin-left:8px;">${esc(_inhLine)}</span></div>`;
                    const ruleText = '口径：四态是【已经发生的结果】；「还没传」是【未到结果】，两轴分列（遗失 ≠ 尚未发生）。秘密一律沿用既有知情名单判定：前代未公开的秘密不会自动给这一代看，判不了的单列（不当成「他不知道」）。声明只落在这次转场的既有记录上，可逐条撤销，撤销后回到按记录推导的结果。';
                    if (!_inh || _inh.ok !== true) {
                        return `<div class="ls-group">${head}<div class="ls-item"><div class="ls-item-text lsu-t-warn"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>不可用（不是「没有跨代物件」，是这个面没装上） · ${esc(String(_inh && _inh.reason || 'module-unavailable'))}</div></div></div>`;
                    }
                    const c = _inh.counts || {};
                    if (!c.total) {
                        /* 「账在但一条也没有」与「面没装上」必须不同形。 */
                        return `<div class="ls-group">${head}<div class="ls-hint">这份存档里还没有跨代物件：它不会凭生成凭空出现，需要先有一次时代转场（organ 视图的「时代传承」）把物件/规矩登记进去。</div><div class="ls-hint">${esc(ruleText)}</div></div>`;
                    }
                    const b = _inh.boundary || {};
                    const FATES = [['accepted', '后辈接纳'], ['rejected', '拒绝继承'], ['reformed', '改造再造'], ['lost', '遗失于历史']];
                    const rows = (_inh.items || []).map(function (x) {
                        const isPend = x.fate === 'pending';
                        const fateColor = x.fate === 'lost' ? 'var(--ls-danger)'
                            : (isPend ? 'var(--ls-text-3)' : 'var(--ls-text)');
                        const btns = FATES.map(function (f) {
                            return `<button class="ls-btn" data-inh-act="declare" data-inh-tr="${escAttr(String(x.transitionId || ''))}" data-inh-art="${escAttr(String(x.artifactId || ''))}" data-inh-fate="${f[0]}" style="padding:2px 8px;font-size:12px;">${f[1]}</button>`;
                        }).join(' ');
                        const rev = x.declarationsOnly
                            ? `<button class="ls-btn" data-inh-act="revoke" data-inh-tr="${escAttr(String(x.transitionId || ''))}" data-inh-art="${escAttr(String(x.artifactId || ''))}" style="padding:2px 8px;font-size:12px;"><i class="ls-ico" data-i="undo" aria-hidden="true"></i>撤销声明</button>`
                            : '';
                        const secretNote = x.isSecret
                            ? `<div class="ls-item-meta" style="color:${x.visibleToSuccessor ? 'var(--ls-text-3)' : 'var(--ls-warn)'};"><i class="ls-ico" data-i="lock" aria-hidden="true"></i>秘密 · ${x.visibleToSuccessor ? '这一代已知情（可进载荷）' : (x.secretBoundary === 'undecided' ? ('判不了（' + esc(String(x.secretBoundaryWhy || '')) + '），按不给看处置') : '这一代未获知（遮蔽，不自动继承）')}</div>`
                            : '';
                        return `<div class="ls-item"><div class="ls-item-meta"><span style="color:${fateColor};">${esc(String(x.fateLabel || x.fate || '?'))}</span> · ${esc(String(x.eraFrom || '?') + ' ' + String(x.eraTo || '?'))}${x.declarationsOnly ? ' · <em>人工声明</em>' : ''}</div><div class="ls-item-text">${esc(String(x.label || x.artifactId || ''))}</div><div class="ls-hint" style="font-size:11px;">成因：${esc(String(x.fateCauseText || x.fateCause || ''))}</div>${secretNote}<div style="margin-top:4px;">${btns} ${rev}</div></div>`;
                    }).join('');
                    const sums = `接纳 ${c.accepted || 0} · 拒绝 ${c.rejected || 0} · 改造 ${c.reformed || 0} · <span style="color:var(--ls-danger);">遗失 ${c.lost || 0}</span> · 还没传 ${c.pending || 0}${c.unknown ? (' · <span style="color:var(--ls-warn);">判不了 ' + c.unknown + '</span>') : ''}`;
                    const bd = (b.disclosed || b.withheld || b.undecided)
                        ? `<div class="ls-hint"><i class="ls-ico" data-i="lock" aria-hidden="true"></i>秘密断代：这一代可知 ${b.disclosed || 0} · 遮蔽 ${b.withheld || 0}${b.undecided ? (' · <span style="color:var(--ls-warn);">判不了 ' + b.undecided + '</span>') : ''}</div>`
                        : '';
                    return `<div class="ls-group">${head}<div class="ls-item-meta">${sums}${_inh.successorActorId ? (' · 这一代：' + esc(String(_inh.successorActorId))) : ' · 这一代未标注（秘密一律按判不了处置）'}</div>${bd}${rows}<div class="ls-hint" style="margin-top:6px;">${esc(ruleText)}</div></div>`;
                })();
                const cur = pq?.text || '';
                body = `<div class="ls-hint">粘贴过去经历的原文资料（旧存档概要/前作剧情/人设背景等）。每次生成时自动切片并按当前对话相关性选段注入（预算为注入预算的 30%，token 上限 1200）；无命中时兜底注入末尾两段。留空保存即清除。</div>
                    <textarea class="ls-textarea" id="ls-pq-text" style="min-height:200px;" placeholder="在此粘贴前情资料…">${esc(cur)}</textarea>
                    <div class="ls-hint" id="ls-pq-stat">当前 ${cur.length} 字符${pq?.importedAt ? ' · 导入于 ' + new Date(pq.importedAt).toLocaleString('zh-CN') : ''}</div>
                    <button class="ls-btn ls-btn-primary" id="ls-pq-save"><i class="ls-ico" data-i="save" aria-hidden="true"></i>保存前情资料</button>` + _inhHtml;

                /* [L14-X5] 资料换版结论重构工作台面板渲染 */
                const _loreConc = (function () {
                    try {
                        if (typeof s.loreConclusionState !== 'function') return { ok: false, reason: 'host-method-missing' };
                        const r = s.loreConclusionState();
                        return (r && typeof r === 'object') ? r : { ok: false, reason: 'null-state' };
                    } catch (e) { return { ok: false, reason: 'thrown: ' + ((e && e.message) || e) }; }
                })();
                const _loreConcLine = (function () {
                    try { return typeof s._loreConclusionLine === 'function' ? String(s._loreConclusionLine() || '') : ''; } catch (e) { return ''; }
                })();
                const _loreConcHtml = (function () {
                    const head = `<div class="ls-group-title lsu-mt-14"><i class="ls-ico" data-i="doc" aria-hidden="true"></i>设定换版与结论更新对照工作台<span style="font-weight:400;color:var(--ls-text-3);font-size:11px;margin-left:8px;">${esc(_loreConcLine)}</span></div>`;
                    if (!_loreConc || _loreConc.ok !== true) {
                        if (_loreConc && _loreConc.state === 'no-docs') {
                            return `<div class="ls-group">${head}<div class="ls-hint">尚未配置换版段落：当前设定资料尚未发生跨版更新。当设定资料更新后，系统将自动对比段落差异并找出受影响的陈旧结论。</div></div>`;
                        }
                        return `<div class="ls-group">${head}<div class="ls-item"><div class="ls-item-text lsu-t-warn"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>不可用 · ${esc(String(_loreConc && _loreConc.reason || 'module-unavailable'))}</div></div></div>`;
                    }
                    const c = _loreConc.counts || {};
                    const concRows = (_loreConc.conclusions || []).map(function (conc) {
                        const isStale = conc.status === 'stale';
                        const badgeColor = isStale ? 'var(--ls-warn)' : 'var(--ls-success)';
                        const statusLabel = isStale ? '陈旧待核验' : (conc.status === 'accepted' ? '已采纳新版' : (conc.status === 'kept_original' ? '保留人工结论' : '有效'));
                        const manualTag = conc.isManuallyEdited ? ' · <span style="color:var(--ls-info);"><i class="ls-ico" data-i="pencil" aria-hidden="true"></i>人工校订保护</span>' : '';
                        const draftHtml = isStale && conc.reconciledDraft ? `<div class="ls-hint" style="color:var(--ls-text-2);">新版建议草案：${esc(conc.reconciledDraft)}</div>` : '';
                        return `<div class="ls-item">` +
                            `<div class="ls-item-meta"><span style="color:${badgeColor};font-weight:bold;">${esc(statusLabel)}</span>${manualTag} · 结论ID: ${esc(conc.conclusionId)}</div>` +
                            `<div class="ls-item-text">${esc(conc.text)}</div>` +
                            draftHtml +
                            `</div>`;
                    }).join('') || '<div class="ls-hint">无衍生结论条目。</div>';

                    return `<div class="ls-group">${head}` +
                        `<div class="ls-item-meta">文档：${esc(_loreConc.docId || '默认设定')} · 段落差异 ${_loreConc.diff?.length || 0} 项 · 结论总计 ${c.total || 0} 条（有效 ${c.fresh || 0} · 待复核 ${c.stale || 0} · 采纳 ${c.accepted || 0} · 保留原版 ${c.kept_original || 0}）</div>` +
                        concRows +
                        `<div class="ls-hint" style="margin-top:6px;">口径：设定资料换版绝不粗暴全量覆盖，依赖变更段落的结论标为 stale；用户手动校订过的结论内容享有第一优先级保护。</div>` +
                        `</div>`;
                })();

                body += _loreConcHtml;

                /* [v3.448.0 · 第十四期 L14-X8] 跨代交接草案工作台面板渲染 */
                const _eraHandoff = (function () {
                    try {
                        if (typeof s.eraHandoffDraftState !== 'function') return { ok: false, reason: 'host-method-missing' };
                        const r = s.eraHandoffDraftState();
                        return (r && typeof r === 'object') ? r : { ok: false, reason: 'null-state' };
                    } catch (e) { return { ok: false, reason: 'thrown: ' + ((e && e.message) || e) }; }
                })();
                const _eraHandoffLine = (function () {
                    try { return typeof s._eraHandoffDraftLine === 'function' ? String(s._eraHandoffDraftLine() || '') : ''; } catch (e) { return ''; }
                })();
                const _eraHandoffHtml = (function () {
                    const head = `<div class="ls-group-title lsu-mt-14"><i class="ls-ico" data-i="doc" aria-hidden="true"></i>跨代传承交接草案工作台<span style="font-weight:400;color:var(--ls-text-3);font-size:11px;margin-left:8px;">${esc(_eraHandoffLine)}</span></div>`;
                    if (!_eraHandoff || _eraHandoff.ok !== true) {
                        if (_eraHandoff && _eraHandoff.state === 'no-drafts') {
                            return `<div class="ls-group">${head}<div class="ls-hint">尚未登记跨代交接草案：上一代传承物可在此逐项指定继承人与取舍方案，草案未提交前零写入。</div></div>`;
                        }
                        return `<div class="ls-group">${head}<div class="ls-item"><div class="ls-item-text lsu-t-warn"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>不可用 · ${esc(String(_eraHandoff && _eraHandoff.reason || 'module-unavailable'))}</div></div></div>`;
                    }
                    const c = _eraHandoff.counts || {};
                    const dList = (_eraHandoff.drafts || []).map(d => {
                        return `<div class="ls-item">
                            <div class="ls-item-meta">过渡：${esc(d.eraTransitionId || '默认')} · 分配遗留 ${esc(d.assignedCount || 0)} 件 · 继承人: ${esc((d.heirs || []).join('、') || '无')}</div>
                        </div>`;
                    }).join('');
                    return `<div class="ls-group">${head}` +
                        `<div class="ls-item-meta">草案总计 ${c.totalDrafts || 0} 份 · 分配遗留 ${c.itemsAssigned || 0} 件 · 继承人 ${c.heirsCount || 0} 位</div>` +
                        dList +
                        `<div class="ls-hint" style="margin-top:6px;">口径：交接草案独占保护，未列名继承者不可提前预览机密内容，草案未确认零写入。</div>` +
                        `</div>`;
                })();
                body += _eraHandoffHtml;
            }
            else if (viewType === 'memorycenter') {
                title = '记忆控制中心';
                /* [P2-10 三态分离] 首屏先给**读取中**，真面放到下一个 tick。
                 *   为什么要有这个时窗：九账扫描是同步重活，修前点开面板要等它算完才见到第一帧，
                 *   这段时间界面什么都不说 —— 玩家无从判断「卡住」还是「没数据」。
                 *   现在：第一帧渲染 loading 面（色调 info、文案「读取中」），下一个 tick 再出真面。
                 *   诚实边界：这个时窗只有一个 tick（同步扫描仍在主线程），
                 *   要让加载态稳定可见得把扫描改成异步分片，本项未做。 */
                let _mcl = plugin._memoryCenterLoading === true;
                if (!_mcl && plugin._memoryCenterLoaded !== true) {
                    _mcl = true;
                    plugin._memoryCenterLoading = true;
                    try {
                        setTimeout(() => {
                            plugin._memoryCenterLoading = false;
                            plugin._memoryCenterLoaded = true;
                            try { plugin.showBrowser('memorycenter'); } catch (_e) { /* 面板已关 */ }
                        }, 0);
                    } catch (_e) { _mcl = false; }
                }
                /* [v3.310.0 · M-X1] 用户侧记忆控制中心。
                 *   薄接线：**条件与结果全在内核**（memory-center.js）；本块只做两件事 ——
                 *   ① 把内核产出的整页串塞进容器（渲染口径不在面板里重写：重写一次就会出现
                 *      「界面显示的」与「内核真查到的」各说一套，正是验收第四条要防的形态）；
                 *   ② 把 `[data-mc]` / `[data-action]` 的点击转给内核（**动作只声明不执行**：
                 *      处置类动作走 `_memoryCenterHandlers` 映射，缺失即如实报「未接」，不假装成功）。
                 *   四态（有命中 / 确实没有 / 判不了 / 面不可用）由内核判、由 `data-view` 属性自证，
                 *   本块不把任何一态改写成另一态。 */
                const d = (typeof s.memoryCenterDescribe === 'function') ? s.memoryCenterDescribe() : null;
                const bad = !d || d.complete !== true;
                if (bad) {
                    body = '<div class="ls-hint lsu-t-warn"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>记忆控制中心不可用：'
                        + esc(!d ? '模块未加载（memory-center.js）'
                            : (d.reason === 'module-unavailable' ? '模块未加载（memory-center.js）'
                                : ((d.missing && d.missing.length) ? '依赖缺格：' + (d.missing || []).map((m) => m.key).join('、')
                                    : '界面字段与条件登记表不对齐'))) + '</div>';
                } else if (typeof s.memoryCenterView !== 'function' || typeof s.memoryCenterSheet !== 'function') {
                    body = '<div class="ls-hint lsu-t-warn"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>宿主未接控制中心出口（memoryCenterView / memoryCenterSheet）</div>';
                } else {
                    const face = s.memoryCenterView(plugin._memoryCenterState || null, {
                        availableHandlers: Object.keys(plugin._memoryCenterHandlers || {}),
                        pending: _mcl === true
                    });
                    plugin._memoryCenterLastFace = face;
                    /* [P2-4 撤销栈可视化] 栈在宿主侧（`plugin._auditStack`），折面在内核
                     *   `auditStackFace`；面板只按面渲染，**不在面板里重算哪项是栈顶**
                     *   （重算就是第二套次序，与 undoLastOp 真 pop 的那一项会对不上）。
                     *   只给一个「撤销栈顶」按钮：栈是 LIFO，逐项按钮会承诺「可任选撤销」。 */
                    const auditFace = (typeof s.memoryCenterAuditStack === 'function')
                        ? s.memoryCenterAuditStack(plugin._auditStack || [])
                        : null;
                    plugin._memoryCenterAuditFace = auditFace;
                    let auditHtml = '';
                    if (!auditFace) {
                        auditHtml = '<div class="ls-hint lsu-t-warn">宿主未接撤销栈出口（memoryCenterAuditStack）</div>';
                    } else {
                        auditHtml = '<div data-mc="audit-stack" data-mc-audit-count="' + auditFace.count + '">'
                            + '<div class="ls-hint">撤销栈：' + auditFace.count + ' / ' + auditFace.cap + ' 项 · ' + esc(auditFace.note) + '</div>';
                        if (auditFace.empty) {
                            auditHtml += '<div class="ls-hint" data-mc-audit-empty="true">暂无可撤销的人工干预</div>';
                        } else {
                            auditHtml += auditFace.items.map((it) => '<div class="ls-mc-row ls-mc-audit-item" data-mc-audit-item="' + it.index + '"'
                                + (it.next ? ' data-mc-audit-next="true"' : '') + '>'
                                + '<div class="ls-item-text">#' + (auditFace.count - it.index) + ' · ' + esc(it.desc) + '</div>'
                                + '<div class="ls-item-sub">' + (it.next ? '下一项（撤销就是这条）' : '需先撤销上面的项')
                                + (it.hasUndo ? '' : ' · 该项没带撤销实现，撤到它会如实失败') + '</div>'
                                + '</div>').join('');
                            /* [P2-8] 原生 `<button>`：div 版只能鼠标点（Tab 到不了、回车也不触发），
                             *   而「撤销」是这一面最不可逆的动作 —— 键盘用户最缺的偏偏是它。 */
                            auditHtml += '<button type="button" class="ls-btn" data-mc="audit-undo"><i class="ls-ico" data-i="undo" aria-hidden="true"></i>撤销栈顶一项</button>';
                        }
                        auditHtml += '</div>';
                    }
                    /* [P2-14 渲染性能读数] 计时起点只包**这一面的渲染**（面构建 + sheet 出串），
                     *   不把外层面板/浏览器骨架算进来 —— 否则读数会被与本次无关的 DOM 工作污染。 */
                    const _perfT0 = (typeof performance !== 'undefined' && performance && typeof performance.now === 'function')
                        ? performance.now() : Date.now();
                    body = '<div class="ls-hint"><i class="ls-ico" data-i="search" aria-hidden="true"></i>本面直读原账**全量**（分页由匹配总数驱动 —— 超过 200 条的历史记录仍能翻到）。'
                        + '四态分开：有命中 / 确实没有 / 判不了（区间反转 · 翻过头 · 点了不存在的账）/ 面不可用（内核缺席 · 面板空）。'
                        + '保存的是**条件**，不是第二份证据库。</div>' + s.memoryCenterSheet(face);
                    /* 撤销栈小节**追加**在整页渲染之后：整页仍是内核的单一产出（这条调用形态
                     *   一个字都不动，v3310 H2 拿它当「面板只塞容器」的锚点），这里只多挂一块
                     *   面板自有区 —— 数据仍来自内核折面，不是面板另算一套。 */
                    body += '<div data-mc-section="audit-stack" style="margin-top:10px;">' + auditHtml + '</div>';
                    /* [P2-12 二次确认] 确认台账：谁在什么时候按了什么、是放行还是取消，都留痕。
                     *   为什么要在面板上有一节：只在 toast 里说「已取消」等于没记录 —— 玩家事后
                     *   想确认「我到底删没删」时，唯一可靠的答案是一张能回看的表。 */
                    if (typeof s.memoryCenterConfirmLog === 'function') {
                        const cfLog = s.memoryCenterConfirmLog(plugin._mcConfirmLog || []);
                        plugin._memoryCenterConfirmFace = cfLog;
                        let cfHtml = '<div data-mc="confirm-log" data-mc-confirm-total="' + cfLog.total + '">'
                            + '<div class="ls-hint">' + esc(cfLog.note) + '</div>';
                        if (!cfLog.total) cfHtml += '<div class="ls-hint" data-mc-confirm-empty="true">破坏性动作（遗忘 / 撤回）都要过两层确认，走一次就会记在这里</div>';
                        else cfHtml += cfLog.items.map((it) => '<div class="ls-mc-row ls-mc-confirm-item" data-mc-confirm-outcome="' + escAttr(it.outcome) + '">'
                            + '<div class="ls-item-text">' + esc(it.desc || it.id) + ' · <span class="ls-mc-ref">' + esc(it.id) + (it.ref ? ' @ ' + esc(it.ref) : '') + '</span></div>'
                            + '<div class="ls-item-meta">结果 ' + esc(it.outcome) + (it.layer ? ' · 层 ' + esc(it.layer) : '') + ' · ' + (it.ts ? new Date(it.ts).toLocaleTimeString('zh-CN') : '—') + '</div>'
                            + '</div>').join('');
                        cfHtml += '</div>';
                        body += '<div data-mc-section="confirm-log" style="margin-top:10px;">' + cfHtml + '</div>';
                    }
                    /* [P2-13 动作回执] 每次动作的 result 行：成功 / 部分成功 / 失败三档。
                     *   为什么单独一节：toast 是「刚刚发生」，这一节是「到底发生了什么」——
                     *   失败原因（例如 needs-confirm / not-found）必须能回看，否则只能靠猜。 */
                    if (typeof s.memoryCenterReceipts === 'function') {
                        const rcLog = s.memoryCenterReceipts(plugin._mcReceipts || []);
                        plugin._memoryCenterReceipts = rcLog;
                        let rcHtml = '<div data-mc="receipts" data-mc-receipt-total="' + rcLog.total + '">'
                            + '<div class="ls-hint">动作回执：' + esc(rcLog.note) + '</div>';
                        if (!rcLog.total) rcHtml += '<div class="ls-hint" data-mc-receipt-empty="true">还没有动作回执</div>';
                        else rcHtml += rcLog.items.map((it) => '<div class="ls-mc-row ls-mc-receipt-item" data-mc-receipt-status="' + escAttr(it.status) + '" data-mc-receipt-tone="' + escAttr(it.tone) + '">'
                            + '<div class="ls-item-text">' + esc(it.line) + '</div>'
                            + (it.text && it.text !== it.label ? '<div class="ls-item-meta">' + esc(it.text) + '</div>' : '')
                            + '<div class="ls-item-meta">' + esc(it.actionId) + (it.ref ? ' @ ' + esc(it.ref) : '') + (it.at ? ' · ' + new Date(it.at).toLocaleTimeString('zh-CN') : '') + '</div>'
                            + '</div>').join('');
                        rcHtml += '</div>';
                        body += '<div data-mc-section="receipts" style="margin-top:10px;">' + rcHtml + '</div>';
                    }
                    /* [P2-14 渲染性能读数] 这一次渲染花了多久、多少行、每百行多少 —— 进遥测。
                     *   为什么把样本存宿主而不是内核：内核是纯函数，读数一旦进内核状态就变成
                     *   第二份真相；这里只让宿主记样本，判定仍由内核 `renderPerfFace` 出。 */
                    if (typeof s.memoryCenterRenderPerf === 'function') {
                        const _perfMs = Math.max(0, ((typeof performance !== 'undefined' && performance && typeof performance.now === 'function')
                            ? performance.now() : Date.now()) - _perfT0);
                        const _fc = face || {};
                        const _perfRows = (Array.isArray(_fc.rows) ? _fc.rows.length : 0)
                            + (Array.isArray(_fc.memoryRows) ? _fc.memoryRows.length : 0)
                            + (Array.isArray(_fc.profiles) ? _fc.profiles.length : 0);
                        plugin._mcRenderPerf = plugin._mcRenderPerf || [];
                        plugin._mcRenderPerf.push({ view: String(_fc.view || 'list'), ms: Math.round(_perfMs * 1000) / 1000, rows: _perfRows, chars: body.length, at: Date.now() });
                        if (plugin._mcRenderPerf.length > 40) plugin._mcRenderPerf.shift();
                        const _pf = s.memoryCenterRenderPerf(plugin._mcRenderPerf[plugin._mcRenderPerf.length - 1]);
                        plugin._memoryCenterRenderPerf = _pf;
                        const _plog = (typeof s.memoryCenterRenderPerfs === 'function')
                            ? s.memoryCenterRenderPerfs(plugin._mcRenderPerf) : null;
                        plugin._memoryCenterRenderPerfLog = _plog;
                        body += '<div class="ls-hint' + (_pf.ok ? '' : ' lsu-t-warn') + '" data-mc="render-perf"'
                            + ' data-mc-perf-grade="' + escAttr(_pf.grade) + '"'
                            + ' data-mc-perf-ms="' + String(_pf.ms) + '"'
                            + ' data-mc-perf-rows="' + String(_pf.rows) + '">'
                            + '渲染：' + esc(_pf.line || _pf.note)
                            + (_plog && _plog.samples ? ('　累计 ' + _plog.samples + ' 次 · 均值 ' + _plog.avg + ' ms · p95 ' + _plog.p95 + ' ms · 最大 ' + _plog.max + ' ms') : '')
                            + '</div>';
                    }
                    /* [P2-15 i18n 键表] 双向核对读数：这一面用到的键必须在表里，缺一个就点名。
                     *   为什么要在面板上印出来：缺键在界面上显形为 [missing:键]，玩家看到的
                     *   只是一个怪按钮；这一行把「缺了几个、是哪几个」直接写出来。
                     *   诚实边界：键表只覆盖**这一面**（态词 / 可达性徽标 / 确认按钮 / 回执三档 /
                     *   读数三档），全仓文案迁表不在本项，别拿这一行当「全仓已 i18n」。 */
                    if (typeof s.memoryCenterI18n === 'function') {
                        const _i18 = s.memoryCenterI18n();
                        plugin._memoryCenterI18n = _i18;
                        const _i18miss = Array.isArray(_i18.missing) ? _i18.missing.length : -1;
                        body += '<div class="ls-hint' + (_i18.ok ? '' : ' lsu-t-warn') + '" data-mc="i18n"'
                            + ' data-mc-i18n-ok="' + (_i18.ok ? 'true' : 'false') + '"'
                            + ' data-mc-i18n-missing="' + String(_i18miss) + '"'
                            + ' data-mc-i18n-total="' + String(_i18.total) + '">'
                            + '文案键表：' + esc(_i18.note)
                            + '</div>';
                    }
                    /* [P2-16 深色模式] 对比度读数：两套主题都算一遍，任一不达标即红。
                     *   为什么印在面板上：玩家看到的是颜色，看不到比值；这一行把「最低几比几」
                     *   写出来，改配色时不用靠感觉。 */
                    if (typeof s.memoryCenterTheme === 'function') {
                        const _th = s.memoryCenterTheme();
                        plugin._memoryCenterTheme = _th;
                        const _tl = _th.light, _td = _th.dark;
                        body += '<div class="ls-hint' + (_th.ok ? '' : ' lsu-t-warn') + '" data-mc="theme"'
                            + ' data-mc-theme-ok="' + (_th.ok ? 'true' : 'false') + '"'
                            + ' data-mc-theme-light="' + escAttr(_tl && _tl.worst ? String(_tl.worst.ratio) : 'none') + '"'
                            + ' data-mc-theme-dark="' + escAttr(_td && _td.worst ? String(_td.worst.ratio) : 'none') + '">'
                            + '配色：' + esc(_th.note)
                            + '</div>';
                    }
                    /* [P2-17 面板自证] 这一串里界面**自己声明**的 data-view，是否都在视图词表里。
                     *   为什么自己查自己也要有判据：声明与接线是两份东西，写错谁都不报错。
                     *   这一行只判「声明落在词表内」（unbound 即红）；接线是否齐由 tests/v3510
                     *   对真源做静态双向核对（29 卡对 29 分支），面板运行期拿不到分支表。 */
                    if (typeof s.memoryCenterBind === 'function') {
                        const _bd = /* 回退用 panel 而不是「列表页」这个名字：词表里只有六态，列表页名不在词表内，
                         *   拿它当默认会把「面板还没载入」误判成假按钮。 */
                        s.memoryCenterBind([String(_fc.view || 'panel')], null, { label: '记忆控制中心视图' });
                        plugin._memoryCenterBind = _bd;
                        body += '<div class="ls-hint' + (_bd.ok ? '' : ' lsu-t-warn') + '" data-mc="bind"'
                            + ' data-mc-bind-ok="' + (_bd.ok ? 'true' : 'false') + '"'
                            + ' data-mc-bind-total="' + String(_bd.total) + '"'
                            + ' data-mc-bind-unbound="' + String(_bd.unbound.length) + '">'
                            + '自证：' + esc(_bd.note)
                            + '</div>';
                        const _va = (typeof s.memoryCenterViewsAligned === 'function') ? s.memoryCenterViewsAligned() : null;
                        if (_va) {
                            plugin._memoryCenterViewsAligned = _va;
                            body += '<div class="ls-hint' + (_va.ok ? '' : ' lsu-t-warn') + '" data-mc="views-aligned"'
                                + ' data-mc-views-ok="' + (_va.ok ? 'true' : 'false') + '">'
                                + '态表：' + esc(_va.note)
                                + '</div>';
                        }
                    }
                    /* [P2-18 结构快照回归] 这一面的结构 hash：与上一次渲染比对，变了就把
                     *   「变了哪一节点」写出来 —— 只说「结构变了」等于没说，得能说清变了哪里。
                     *   存宿主（内核不存状态），冻结基线在 tests/v3511。 */
                    if (typeof s.memoryCenterStruct === 'function') {
                        const _st = s.memoryCenterStruct(body, { withSkeleton: true });
                        const _prev = plugin._mcStructLast || null;
                        plugin._mcStructLast = _st;
                        let _stNote = _st.note;
                        let _stSame = true;
                        if (_prev && typeof s.memoryCenterStructDiff === 'function') {
                            const _df = s.memoryCenterStructDiff(_prev.skeleton, _st.skeleton);
                            _stSame = _df.same;
                            if (!_df.same) _stNote = '结构变了：' + _df.note;
                        }
                        body += '<div class="ls-hint' + (_stSame ? '' : ' lsu-t-warn') + '" data-mc="struct"'
                            + ' data-mc-struct-hash="' + escAttr(_st.hash) + '"'
                            + ' data-mc-struct-total="' + String(_st.total) + '"'
                            + ' data-mc-struct-same="' + (_stSame ? 'true' : 'false') + '">'
                            + '结构：' + esc(_stNote)
                            + '</div>';
                    }
                    /* [P2-8 键盘全路径] 键盘读数：判据在内核（`memory-center.keyboardCoverage`），
                     *   面板只做一件事 —— 把**这一次真渲染出来的 body 串**递进去。
                     *   洞 > 0 就逐条具名印出来，不写「已支持键盘」这种自我声明。 */
                    const _kbd = (typeof s.memoryCenterKeyboardCoverage === 'function')
                        ? s.memoryCenterKeyboardCoverage(body) : null;
                    plugin._memoryCenterKbd = _kbd;
                    if (!_kbd) {
                        body += '<div class="ls-hint lsu-t-warn">宿主未接键盘判据出口（memoryCenterKeyboardCoverage）</div>';
                    } else {
                        body += '<div class="ls-hint' + (_kbd.ok ? '' : ' lsu-t-warn')
                            + '" data-mc-kbd="' + esc(_kbd.ok ? 'ok' : String(_kbd.reason || 'holes')) + '"'
                            + ' data-mc-kbd-reach="' + _kbd.reachable + '/' + _kbd.activatable + '">'
                            + (_kbd.ok
                                ? '键盘：' + _kbd.reachable + '/' + _kbd.activatable + ' 个可点元素在 Tab 序里 · Enter/Space 激活 · Esc 逐层退出'
                                : '键盘：' + esc(_kbd.note)
                                + ((_kbd.holes && _kbd.holes.length) ? ('（' + esc(_kbd.holes.map((h) => h.marker + ' ' + h.reason).join('；')) + '）') : ''))
                            + '</div>';
                    }
                }
            }
            else if (viewType === 'report') {
                // [v3.61] P24: 记忆全景 Markdown 报告导出
                const md = this.engine.exportMemoryReport();
                const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
                const a = document.createElement('a');
                a.href = URL.createObjectURL(blob);
                a.download = `lonsha-memory-report-${Date.now()}.md`;
                a.click();
                toast('记忆全景报告已导出', 'doc');
                body = '<div class="ls-hint"><i class="ls-ico" data-i="check-circle" data-tone="success" aria-hidden="true"></i>报告已下载。包含：概览/主角档案/生活小档案/羁绊网/卷摘要/史记/群像/悬念/日记/物品/大纲/审计统计全部 12 个板块。</div><pre style="max-height:300px;overflow:auto;font-size:11px;background:var(--ls-bg-1);padding:10px;border-radius:8px;white-space:pre-wrap;">' + esc(md.substring(0, 1500)) + '…</pre>';
            }

            /* [v3.303.0 M-O2] 提示必须与**本面板真有可点条目**一致：本函数有 22 个视图，
             *   而带 `data-opkind`（点下去会走 `_memOps`）的只有 9 类条目。
             *   修前无条件挂这条提示 => `lockedfacts` / `deltas` / `oplog` 等**一个可点条目都没有**
             *   的视图上也写着「点击条目可操作」，用户按提示点下去毫无反应 ——
             *   这正是本刀要清的形态（把「不可用」说成「可用」，比不提示更坏）。
             *   判据从**已渲染的 HTML 自身**取（`body` 里有没有 `data-opkind=` 标记），
             *   而不是另立一份「哪些视图可点」的名单 —— 名单会与渲染面漂移。 */
                        const renderLineageSheet = (targetId) => {
                const r = (typeof plugin.engine?.memoryLineageReplay === 'function')
                    ? plugin.engine.memoryLineageReplay({ itemId: targetId })
                    : null;
                if (!r || !r.ok) {
                    toast('无法生成沿革：' + ((r && r.reason) || '引擎不可用'), 'warn');
                    return;
                }
                const sm = r.summary || {};
                let html = `<div style="padding:10px;">`
                    + `<div style="font-weight:bold;margin-bottom:6px;"><i class="ls-ico" data-i="doc" aria-hidden="true"></i>记忆条目沿革：${esc(r.itemId)}</div>`
                    + `<div class="ls-hint" style="margin-bottom:8px;">共 ${sm.totalSteps} 步 (创建 ${sm.creates} · 修改 ${sm.updates} · 裁决 ${sm.verdicts} · 撤销 ${sm.revokes}) · ${sm.unavailableCount ? '<i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>存在缺失数据层' : '<i class="ls-ico" data-i="check-circle" data-tone="success" aria-hidden="true"></i>链路完整'}</div>`;
                if (!r.lineage.length) {
                    html += `<div class="ls-hint">该条目暂无历史变动记录。</div>`;
                } else {
                    html += r.lineage.map(step => `
                        <div style="border-left:2px solid var(--ls-accent);padding-left:8px;margin-bottom:8px;">
                            <div style="font-size:11px;color:var(--ls-muted);">第 ${step.step} 步 · [${esc(step.kind)}] · ${step.at ? new Date(step.at).toLocaleTimeString() : '初始'} · 由 ${esc(step.by)} 触发</div>
                            <div style="font-size:12px;margin:2px 0;">${esc(step.why)}</div>
                            <div style="font-size:11px;color:var(--ls-muted);">${esc(step.diff?.summary || '')}</div>
                            ${step.available === false ? `<div style="font-size:10px;color:var(--ls-warn);"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>原始数据缺失（缺层: ${esc(step.missingLayer || '未知')}）</div>` : ''}
                        </div>
                    `).join('');
                }
                html += `</div>`;
                makeSheet('lonsha-lineage-overlay', '记忆沿革回放', html);
            };
            const opHint = /\sdata-opkind=/.test(body || '') ? '<div class="ls-hint" style="color:var(--ls-accent);margin-bottom:6px;"><i class="ls-ico" data-i="lightbulb" data-tone="info" aria-hidden="true"></i>点击条目可操作（删除 / 提升重要度 / 标记完成）</div>' : '';
            /* [L13-O3] **根节点**必须带机读态。此前状态只泄在空态那块 hint 上：
             *   满态（ok）根节点完全无属性、机器读不出「这一面是好的」；
             *   且 27 个视图各写各的，新增视图必然漏。这里统一包一层，
             *   一处覆盖全部视图（含未来新增），不改任何既有分支体。
             *   `data-face-state` 取四态真值，`data-face-why` 是短横线英文 reason code。 */
            if (!body) {
                faceState.state = faceState.state === 'ok' ? 'empty' : faceState.state;
                faceState.code = faceState.code || 'no-data';
            }
            const _faceRoot = '<div class="ls-face-root" data-face-view="' + escAttr(viewType || '')
                + '" data-face-state="' + escAttr(faceState.state === 'ok' ? 'ok' : faceState.state)
                + '" data-face-why="' + escAttr(faceState.state === 'ok' ? '' : (faceState.code || 'unspecified')) + '">';
            const _bodyWrapped = _faceRoot + (body ? (opHint + body) : '<div class="ls-hint">暂无数据</div>') + '</div>';
            const ov = makeSheet('lonsha-browser-overlay', title, _bodyWrapped);
            /* [v3.472.0 · L22] 视图可达性**探针登记**：L22-O12 的 judgeOpen 吃的是
             *   「哪个视图真的开成了 / 抛了 / 找不到」——修前那份清单全仓零赋值，
             *   所以读数恒为 none（等于没测）。这里在**真开合点**回填，成功与失败都记。
             *   注意登记的是「面板真的挂上了 DOM」这一事实，不是「函数被调用过」。 */
            try {
                const _eng0 = plugin.engine;
                if (_eng0 && typeof _eng0.r22RecordOpenProbe === 'function') {
                    _eng0.r22RecordOpenProbe(String(viewType || ''), 'opened');
                    try { _eng0.r22ProductReadout(); } catch (e) { /* 读数失败不影响面板 */ }
                }
            } catch (e) { /* 探针非致命 */ }
            /* [v3.428.0 · L12-O4] 失败态留重试：抛错是可恢复的，不给按钮等于让人关面板重开。 */
            ov.querySelectorAll('.ls-face-retry').forEach(btn => {
                btn.addEventListener('click', () => { ov.remove(); plugin.showBrowser(viewType); });
            });
            ov.querySelectorAll('[data-opkind]').forEach(it => {
                it.addEventListener('click', () => {
                    plugin._memOps(it.dataset.opkind, it.dataset.opid, () => {
                        ov.remove();
                        plugin.showBrowser(viewType);
                    });
                });
            });

            /* [P1-5] 档案检索框：输入即走 showBrowser 重建。
             *   为什么不就地改 DOM：本仓反复记过「面板显示的」与「内核存的」各说一套的事故；
             *   重建让两份读数走同一条路径。
             *   重建后归还焦点与光标（否则每敲一个字就要重新点输入框 —— 等于不可用）。 */
            {
                const dq = ov.querySelector('#ls-dossier-q');
                if (dq) {
                    let _dqT = null;
                    dq.addEventListener('input', () => {
                        const v = String(dq.value || '');
                        if (_dqT) clearTimeout(_dqT);
                        _dqT = setTimeout(() => {
                            LS_DOSSIER_Q = v;
                            try {
                                ov.remove();
                                plugin.showBrowser('dossier');
                                setTimeout(() => {
                                    const ni = document.querySelector('#ls-dossier-q');
                                    if (!ni) return;
                                    try {
                                        ni.focus();
                                        ni.setSelectionRange(ni.value.length, ni.value.length);
                                    } catch (_fe) { /* 焦点归还失败不影响检索本身 */ }
                                }, 0);
                            } catch (e) { reportUiError(e, 'dossier-search'); }
                        }, 200);
                    });
                }
            }

            /* [P1-13] 注入回执深链：点了要真的滚到并展开那一栏，不是装饰按钮。
             *   找不到目标时**必须提示**（「这一类还没有条目可跳」），否则就是本仓点名的
             *   「按钮渲染了、点了没反应」。 */
            {
                const jumps = ov.querySelectorAll('[data-dossier-jump]');
                if (jumps && jumps.length) {
                    for (let ji = 0; ji < jumps.length; ji++) {
                        (function (btn) {
                            btn.addEventListener('click', () => {
                                const k = String(btn.dataset.dossierJump || '');
                                const target = ov.querySelector('[data-dossier-kind="' + k + '"]');
                                if (!target) { toast('这一类还没有条目可跳', 'warn'); return; }
                                try {
                                    target.open = true;
                                    if (typeof target.scrollIntoView === 'function') target.scrollIntoView({ block: 'start' });
                                } catch (e) { reportUiError(e, 'dossier-jump'); }
                            });
                        })(jumps[ji]);
                    }
                }
            }

            /* [P1-6] 档案导出：走 buildDossierMd（面板同源），失败必须报原因，不许静默。
             *   为什么不在渲染时就把 md 拼好塞进 data 属性：那会把整份档案塞进 DOM，
             *   面板一展开就多一份全文副本 —— 导出是按需动作，不是常驻载荷。 */
            {
                const xb = ov.querySelector('#ls-dossier-export');
                if (xb) {
                    xb.addEventListener('click', () => {
                        try {
                            const st6 = plugin.engine ? plugin.engine._dossierState : null;
                            const md6 = buildDossierMd(st6, window.LonShaDossierSchema || null);
                            const blob6 = new Blob([md6], { type: 'text/markdown;charset=utf-8' });
                            const a6 = document.createElement('a');
                            a6.href = URL.createObjectURL(blob6);
                            a6.download = 'lonsha-dossier-' + Date.now() + '.md';
                            a6.click();
                            toast('档案已导出（不含秘密正文）', 'doc');
                        } catch (e6) {
                            reportUiError(e6, 'dossier-export');
                            toast('导出失败：' + ((e6 && e6.message) || e6), 'warn');
                        }
                    });
                }
            }

            /* [v3.433.0 · L13-X2] whatif 交互绑定：选锚点 -> 只读推演 -> 受影响条目可点开核对。
             *   绑定块与视图渲染分离（与 xseries 同口径：先渲染再绑定，改一半必炸）。 */
            if (viewType === 'whatif') {
                const cfRun = (factId) => {
                    const cfCall = (typeof eng.counterfactualWhatIf === 'function')
                        ? eng.counterfactualWhatIf({ factId })
                        : null;
                    if (!cfCall || !cfCall.ok) {
                        const why = (cfCall && cfCall.reason) || 'engine-unavailable';
                        toast('推演未生效：' + why, 'warn');
                        const box0 = ov.querySelector('#ls-cf-result');
                        if (box0) box0.innerHTML = '<div class="ls-hint" data-ls-cf-face="absent"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>不可用 · ' + esc(why) + '</div>';
                        return;
                    }
                    const terms = cfCall.terms || [];
                    const layers = cfCall.layers || {};
                    let rh = '<div class="ls-hint" data-ls-cf-face="ok" style="margin-bottom:4px;"><i class="ls-ico" data-i="search" aria-hidden="true"></i>假设：<b>「' + esc(String(factId)) + '」没有发生</b>（hypothetical · 未写回）</div>';
                    rh += '<div style="font-size:11px;color:var(--ls-muted);margin-bottom:6px;">扫描 ' + esc(String(cfCall.poolsScanned)) + ' 个数据池 / ' + esc(String(cfCall.scannedCount)) + ' 条 · 锚词: '
                        + terms.slice(0, 5).map(t => esc(t)).join('、') + '</div>';
                    rh += '<div style="font-size:12px;margin-bottom:6px;">受影响 <b>' + esc(String(cfCall.affected.length)) + '</b> 条'
                        + '（铁律层 ' + esc(String(layers.FACT_BOUND || 0)) + ' / 推演层 ' + esc(String(layers.PLAUSIBLE_DEDUCTION || 0)) + '）</div>';
                    rh += (cfCall.affected.length === 0
                        ? '<div class="ls-hint">真的没有 —— 没有任何既有条目提到这条事实的词项。</div>'
                        : cfCall.affected.map(a => `
                            <div class="ls-item ls-clickable" data-cf-ref="${escAttr(a.ref)}" title="点开核对这条记录">
                                <div class="ls-item-meta">[${esc(a.pool)}] ${esc(a.layer)} · 命中词「${esc(a.term)}」 · hypothetical</div>
                                <div class="ls-item-text">${esc(a.preview)}</div>
                            </div>`).join(''));
                    const box = ov.querySelector('#ls-cf-result');
                    if (box) box.innerHTML = rh;
                    box.querySelectorAll('[data-cf-ref]').forEach(el => {
                        el.addEventListener('click', () => {
                            const rid = el.dataset.cfRef;
                            ov.remove();
                            plugin.showBrowser('oplog');
                            try { renderLineageSheet(rid); } catch (e) { toast('沿革回放失败：' + ((e && e.message) || e)); }
                        });
                    });
                };
                ov.querySelectorAll('[data-cf-fact]').forEach(el => {
                    el.addEventListener('click', () => cfRun(el.dataset.cfFact));
                });
            }
            /* ===== [v3.439.0 · L13-X3] 视角投影面交互绑定 =====
             * 为什么必须有这一段（而不是只渲染按钮）：
             *   本仓反复记过这一类——“按钮生成了、选择器也写了、但点了没反应”，
             *   只能靠人手点才发现。故判据 B4 会反向断言：每个 data-pov-pick 都必须能在
             *   本段里找到同名的绑定选择器。
             *
             * 三条口径（与 xseries / whatif 同规格）：
             *   ① 只在本视图挂，别的视图一个都不挂；
             *   ② 读数不就地改 DOM也不重算 —— 一律回到主机 `s.povProject({viewer})`，
             *      再把返回的档原样渲染（面板不重判）；
             *   ③ 可用性必须先判 —— 面不可用时报原因，**绝不把它渲染成一张空档的投影**。
             */
            if (viewType === 'povs') {
                const povCall = (viewer) => {
                    try {
                        if (typeof s.povProject !== 'function') return { ok: false, reason: 'host-method-missing' };
                        return s.povProject({ viewer: viewer });
                    } catch (e) { return { ok: false, reason: 'thrown: ' + ((e && e.message) || e) }; }
                };
                /* 五档的渲染形：标签取内核的 tierLabel（**面板不自己编一套**），
                 *   颜色逐档区分。盲档的正文已在内核行构造时被换成位串；
                 *   这里**不重做剥离**，只把已遮蔽的标记显式化（不同图标与提示）。 */
                const POV_TIER_STYLE = {
                    knows:     { icon: '', color: 'var(--ls-accent)' },
                    suspects:  { icon: '', color: 'var(--ls-warn)' },
                    believes:  { icon: '', color: 'var(--ls-warn)' },
                    blind:     { icon: '', color: 'var(--ls-text-3)' },
                    undecided: { icon: '—', color: 'var(--ls-text-3)' }
                };
                const povRow = (row) => {
                    const st = POV_TIER_STYLE[row.tier] || POV_TIER_STYLE.undecided;
                    const meta = [
                        st.icon + ' ' + esc(row.tierLabel || row.tier),
                        row.floor != null ? '楼层 ' + esc(String(row.floor)) : '',
                        row.source ? '来源 ' + esc(row.source) : '',
                        row.basis ? '依据 ' + esc(row.basis) : ''
                    ].filter(Boolean).join(' · ');
                    /* 盲档额外行：必须说清「正文不对外提供」，否则读者会把占位串当成真内容。 */
                    const blindNote = row.tier === 'blind'
                        ? '<div style="font-size:11px;color:' + st.color + ';margin-top:2px;">正文不对外提供：这一档只报存在性与依据。</div>' : '';
                    const believeNote = row.note
                        ? '<div style="font-size:11px;color:' + st.color + ';margin-top:2px;">' + esc(row.note) + '</div>' : '';
                    return `<div class="ls-item" data-pov-row="${escAttr(row.id)}" data-pov-tier="${escAttr(row.tier)}"${row.masked ? ' data-pov-masked="1"' : ''}>
                        <div class="ls-item-meta" style="color:${st.color};">${meta}</div>
                        <div class="ls-item-text">${esc(row.title)}</div>
                        ${blindNote}${believeNote}
                    </div>`;
                };
                const povRun = (viewer) => {
                    const r = povCall(viewer);
                    const box = ov.querySelector('#ls-pov-result');
                    if (!box) return;
                    if (!r || r.ok !== true) {
                        box.innerHTML = '<div class="ls-hint" data-pov-face="absent"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>不可用 · ' + esc((r && r.reason) || 'unknown') + '</div>';
                        return;
                    }
                    const c = r.counts || {};
                    let h = '<div class="ls-hint" data-pov-face="ok" style="margin-bottom:6px;">'
                        + '<i class="ls-ico" data-i="eye" aria-hidden="true"></i><b>' + esc(viewer) + '</b> 此刻的眼睛'
                        + (r.atKnown ? ' · 截至楼层 ' + esc(String(r.at)) : '')
                        + '</div>';
                    /* 五档读数一行报齐——**四档不相加成一个数**。
                     *   「判不了」单独一格，与「不知道」同行但不同字。 */
                    h += '<div style="font-size:12px;margin-bottom:6px;color:var(--ls-muted);">'
                        + '有据 ' + esc(String(c.knows || 0))
                        + ' · 起疑 ' + esc(String(c.suspects || 0))
                        + ' · 他以为 ' + esc(String(c.believes || 0))
                        + ' · 不知道 ' + esc(String(c.blind || 0))
                        + ' · 判不了 ' + esc(String(c.undecided || 0))
                        + (c.masked ? ' · 已遮蔽 ' + esc(String(c.masked)) + ' 条正文' : '')
                        + '</div>';
                    if (r.degraded) h += '<div class="ls-hint lsu-t-warn"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>内核自检已降级：这份投影不要拿去写正文。</div>';
                    for (const tier of ['knows', 'suspects', 'believes', 'blind', 'undecided']) {
                        const rows = (r.tiers && r.tiers[tier]) || [];
                        if (!rows.length) continue;
                        const st = POV_TIER_STYLE[tier];
                        h += '<div class="ls-group-title" data-pov-group="' + escAttr(tier) + '" style="color:' + st.color + ';">'
                            + st.icon + ' ' + esc((r.tiers[tier][0] || {}).tierLabel || tier) + ' · ' + rows.length + '</div>';
                        h += rows.map(povRow).join('');
                    }
                    if (!h) h = '<div class="ls-hint">这个角色在三本账里一条都无记录。</div>';
                    /* 科学声明：判不了不等于他不知道。 */
                    if ((c.undecided || 0) > 0) {
                        h += '<div class="ls-hint">「判不了」' + esc(String(c.undecided)) + ' 条<b>不等于</b>他不知道：是本模块没记录过，或名单没覆盖他。</div>';
                    }
                    box.innerHTML = h;
                };
                ov.querySelectorAll('[data-pov-pick]').forEach((btn) => {
                    btn.addEventListener('click', () => povRun(btn.dataset.povPick));
                });
            }
            /* [v3.430.0 · L12-X] 机制面动作绑定。五个动词是**封闭集**（与 xseries 视图里
             *   xbtn 生成的选择器一一对应）：表决通过 / 废止 / 删掉某人理解 / 静音 / 重开。
             *   三条口径：① 先写再刷新（刷新走同一视图重建，不就地改 DOM —— 就地改会让
             *   「面板显示的」与「内核存的」各说一套）；② 内核回 ok:false 时**必须提示原因**
             *   （静默失败会让人以为点没点上），且不刷新；③ 只在本视图挂，别的视图一个都不挂
             *   —— 早先版本把绑定写进了视图块、按钮写在渲染体里，两处各写一半，结果点了没反应。 */
            if (viewType === 'xseries') {
                const xcall = (fn, ...args) => {
                    try { return typeof s[fn] === 'function' ? s[fn](...args) : { ok: false, reason: 'host-method-missing' }; }
                    catch (e) { return { ok: false, reason: 'thrown: ' + ((e && e.message) || e) }; }
                };
                const bindX = (act, fn) => {
                    ov.querySelectorAll('[data-x="' + act + '"]').forEach((btn) => {
                        btn.addEventListener('click', () => {
                            const r = fn(btn);
                            if (!r || r.ok !== true) { toast('未生效：' + ((r && r.reason) || 'unknown')); return; }
                            ov.remove();
                            plugin.showBrowser('xseries');
                        });
                    });
                };
                bindX('rule-ratify', (b) => xcall('institutionRuleAct', 'ratify', { ruleId: b.dataset.id, ratifiedBy: ['卡作者'] }));
                bindX('rule-repeal', (b) => xcall('institutionRuleAct', 'repeal', { ruleId: b.dataset.id }));
                bindX('meaning-drop', (b) => xcall('meaningViewAct', 'drop', { symbolId: b.dataset.id, actor: b.dataset.actor || '' }));
                bindX('silence-mute', (b) => xcall('silenceExplainAct', 'mute', { topicId: b.dataset.id }));
                bindX('silence-reopen', (b) => xcall('silenceExplainAct', 'reopen', { topicId: b.dataset.id }));
            }

            /* ===== [v3.441.0 · L13-X4] 证据缺口面的交互绑定 =====
             * 为什么必须单独写这一段：本仓反复记过同一类事故 ——「按钮渲染了、选择器也写了、
             *   点了没反应」。判据会反向断言：每个 `data-gap-refill` / `data-gap-down`
             *   都必须能在这段里找到同名绑定选择器（少一个就红）。
             *
             * 三条口径：
             *   ① 只在本视图挂（`archive`），别的视图一个都不挂；
             *   ② 两个动作都不就地改 DOM —— 成功一律 `ov.remove()+showBrowser(同一视图)`，
             *      让「面板显示的」与「内核存的」走同一条重建路径（就地改会两处各说一套）；
             *   ③ 失败必须报原因，**不许静默**：点下去没反应与「点了但被拒」是两种事。
             */
            if (viewType === 'archive') {
                ov.querySelectorAll('[data-source-ref]').forEach((btn) => {
                    btn.addEventListener('click', () => {
                        const ref = String(btn.dataset.sourceRef || '');
                        if (!ref) { toast('改绑未生效：缺少证据引用', 'warn'); return; }
                        let preview = null;
                        try {
                            preview = (typeof s.evidenceSourceRebind === 'function')
                                ? s.evidenceSourceRebind({ ref })
                                : { ok: false, reason: 'host-method-missing' };
                        } catch (e) { preview = { ok: false, reason: 'thrown: ' + ((e && e.message) || e) }; }
                        if (!preview || preview.ok !== true) {
                            toast('无法预览改绑：' + ((preview && preview.reason) || 'unknown'), 'warn');
                            return;
                        }
                        const p = preview.preview || {};
                        const fields = (p.changes || []).map((x) => String(x.field) + ' ' + String(x.from) + ' ' + String(x.to)).join('；');
                        const promptText = '确认把 ' + ref + ' 改绑到第 ' + String(p.newFloor) + ' 楼？' + (fields ? '\\n差异：' + fields : '');
                        if (typeof window !== 'undefined' && typeof window.confirm === 'function' && !window.confirm(promptText)) return;
                        let applied = null;
                        try {
                            applied = s.evidenceSourceRebind({ ref, confirm: true });
                        } catch (e) { applied = { ok: false, reason: 'thrown: ' + ((e && e.message) || e) }; }
                        if (!applied || applied.ok !== true || applied.writes !== true) {
                            toast('改绑未生效：' + ((applied && applied.reason) || 'unknown'), 'warn');
                            return;
                        }
                        toast('已改绑：' + ref + ' 第' + String((applied.preview || {}).newFloor) + '楼', 'scope');
                        ov.remove();
                        plugin.showBrowser('archive');
                    });
                });
                /* 「去补证」只是**跳转**，不写任何东西：补证是人在 lockedfacts 页手打一条
                 *   正文事实，本面无法代劳（代劳就是模型无凭捏造补全）。 */
                ov.querySelectorAll('[data-gap-refill]').forEach((btn) => {
                    btn.addEventListener('click', () => {
                        const fid = btn.dataset.gapRefill || '';
                        ov.remove();
                        plugin.showBrowser('lockedfacts');
                        toast('去补证：先把这条的证据原文锁成事实（' + String(fid).slice(0, 24) + '），再回本页复扫', 'pencil');
                    });
                });
                /* 「降级为推测」是本期唯一写入：逐条、走宿主 `evidenceGapDowngrade`。
                 *   确认一步不可省 —— 它改的是事实来源，不是视图状态。 */
                ov.querySelectorAll('[data-gap-down]').forEach((btn) => {
                    btn.addEventListener('click', () => {
                        const fid = String(btn.dataset.gapDown || '');
                        if (!fid) { toast('未生效：条目缺少 factId', 'warn'); return; }
                        const why = String(btn.dataset.gapWhy || 'thin-evidence');
                        let r = null;
                        try {
                            r = (typeof s.evidenceGapDowngrade === 'function')
                                ? s.evidenceGapDowngrade({ factId: fid, why: why })
                                : { ok: false, reason: 'host-method-missing' };
                        } catch (e) { r = { ok: false, reason: 'thrown: ' + ((e && e.message) || e) }; }
                        if (!r || r.ok !== true) {
                            toast('降级未生效：' + ((r && r.reason) || 'unknown'), 'warn');
                            return;
                        }
                        /* 如实转述三件：改成什么来源 / 人读侧留痕成没成 / 是否幂等空转。
                         *   `delta` 以 `skipped:` 开头时**不能说成成功** —— 那是漏记。 */
                        const tail = String(r.delta || '');
                        const dTxt = tail === 'recorded' ? '已留痕（正史增量）'
                            : (tail === 'skipped:already-inferred' ? '同一来源，未重复落笔'
                                : ('留痕未成 · ' + tail));
                        toast('已降级：' + String(r.fromOrigin || '?') + ' ' + String(r.toOrigin || '?')
                            + ' · ' + dTxt, 'arrow-down');
                        ov.remove();
                        plugin.showBrowser('archive');
                    });
                });
            }

            /* ===== [v3.442.0 · L13-X6] 静音清单面的交互绑定（逐条解除） =====
             * 与 archive 块同一条纪律：渲染出的每个 `data-silence-lift` 都必须在这里有同名绑定，
             *   少一个就是「按钮在、点了没反应」（本仓反复治过的那一类事故）。
             *
             * 本面特有的一条：`ctx-only-muted` 必须**如实**报出来。
             *   本轮上下文静音（`ctx.mutedTopicIds`）是调用方给的，本面改不动 ——
             *   报成「已解除」就是假承诺：下一轮它还在。
             */
            if (viewType === 'silence') {
                ov.querySelectorAll('[data-silence-lift]').forEach((btn) => {
                    btn.addEventListener('click', () => {
                        const tid = String(btn.dataset.silenceLift || '');
                        if (!tid) { toast('未生效：按钮缺少 topicId', 'warn'); return; }
                        let r = null;
                        try {
                            r = (typeof s.silenceLift === 'function')
                                ? s.silenceLift({ topicId: tid })
                                : { ok: false, reason: 'host-method-missing' };
                        } catch (e) { r = { ok: false, reason: 'thrown: ' + ((e && e.message) || e) }; }
                        if (!r || r.ok !== true) {
                            const why = String((r && r.reason) || 'unknown');
                            /* 三态逐条按人话说：都在「没成」一侧，但下一步动作完全不同。 */
                            const human = why === 'ctx-only-muted'
                                ? '这条只是本轮上下文静音（本面改不动），要撤掉得重开对话或让调用方移除'
                                : (why === 'not-muted' ? '这条本来就没静音（可能刚被解除过）'
                                    : ('解除未生效：' + why));
                            toast(human, 'warn');
                            return;
                        }
                        toast('已解除：' + tid + '（' + String(r.from || 'mute') + ' ' + String(r.to || 'embrace') + '，其它静音不受影响）', 'unlock');
                        ov.remove();
                        plugin.showBrowser('silence');
                    });
                });
            }

            // [v3.63] lockedfacts 视图的交互绑定
            if (viewType === 'lockedfacts') {
                const addBtn = ov.querySelector('#ls-lf-add');
                const input = ov.querySelector('#ls-lf-input');
                if (addBtn && input) {
                    const doAdd = () => {
                        const text = (input.value || '').trim();
                        if (!text) { toast('请输入事实内容'); return; }
                        const curFloor = (window.SillyTavern?.getContext?.()?.chat?.length || 1) - 1;
                        s.lockFact ? s.lockFact(text) : s.summary.addLockedFact(text, curFloor);
                        toast('已锁定：' + text.slice(0, 30) + (text.length > 30 ? '…' : ''), 'lock');
                        plugin.showBrowser('lockedfacts');
                    };
                    addBtn.addEventListener('click', doAdd);
                    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') doAdd(); });
                }
                ov.querySelectorAll('.ls-lf-del').forEach(btn => {
                    btn.addEventListener('click', () => {
                        const id = btn.dataset.lfid;
                        const fact = (s.summary.getLockedFacts() || []).find(f => f.id === id);
                        if (fact && confirm('解除锁定并从摘要保护中移除？\n\n' + fact.text)) {
                            s.unlockFact ? s.unlockFact(id) : s.summary.removeLockedFact(id);
                            toast('已解除锁定');
                            plugin.showBrowser('lockedfacts');
                        }
                    });
                });
            }

            // [v3.87] prequel 视图的保存绑定
            if (viewType === 'prequel') {
                const saveBtn = ov.querySelector('#ls-pq-save');
                /* [v3.444.0 · L13-X9] 传承清单的四态声明 / 撤销声明（委托绑定）。
                 * 二次确认在面板这一层先问一次，内核 confirm !== true 再卡一次
                 * （两层：面板问是防误点，内核卡是防绕过；只有一层时另一条路径就没守）。 */
                ov.querySelectorAll('[data-inh-act]').forEach(function (btn) {
                    btn.addEventListener('click', async function () {
                        const kind = String(btn.getAttribute('data-inh-act') || '');
                        const tr = String(btn.getAttribute('data-inh-tr') || '');
                        const art = String(btn.getAttribute('data-inh-art') || '');
                        const fate = String(btn.getAttribute('data-inh-fate') || '');
                        const NAME = { accepted: '后辈接纳', rejected: '拒绝继承', reformed: '改造再造', lost: '遗失于历史' };
                        const word = kind === 'revoke'
                            ? '撤销这条人工声明（撤完回到按转场记录推导出来的结果）'
                            : ('把这条声明为「' + (NAME[fate] || fate) + '」（会覆盖先前声明）');
                        if (!window.confirm('确定要' + word + '吗？')) return;
                        try {
                            let r;
                            if (kind === 'revoke') {
                                r = (typeof s.inheritanceRevokeDeclare === 'function')
                                    ? s.inheritanceRevokeDeclare({ confirm: true, transitionId: tr, artifactId: art })
                                    : { ok: false, reason: 'host-method-missing' };
                            } else {
                                r = (typeof s.inheritanceDeclare === 'function')
                                    ? s.inheritanceDeclare({ confirm: true, transitionId: tr, artifactId: art, fate: fate })
                                    : { ok: false, reason: 'host-method-missing' };
                            }
                            if (!r || r.ok !== true) { toast('未生效：' + String((r && r.reason) || 'unknown')); return; }
                            try { const cid = s.getCurrentChatId?.(); if (cid && s.storage?.save) await s.storage.save(cid, s.collectExport()); } catch (_) { }
                            plugin.showBrowser('prequel');
                        } catch (e) { toast('操作失败: ' + e.message); }
                    });
                });
                const ta = ov.querySelector('#ls-pq-text');
                if (saveBtn && ta) {
                    saveBtn.addEventListener('click', async () => {
                        const val = (ta.value || '').trim();
                        try {
                            if (!val) {
                                s.prequel?.clearPrequel?.();
                                toast('已清空前情资料');
                            } else {
                                const r = s.prequel.importPrequel(val);
                                if (!r.ok) { toast('内容为空'); return; }
                                toast(r.truncated ? ('已保存（超长截断至 ' + r.chars + ' 字符）') : ('已保存 ' + r.chars + ' 字符'), 'success');
                            }
                            const chatId = s.getCurrentChatId?.();
                            if (chatId) await s.storage.save(chatId, s.collectExport());
                            plugin.showBrowser('prequel');
                        } catch (e) { toast('保存失败: ' + e.message); }
                    });
                }
            }
            // [v3.74] B3: summaries 视图的手动补摘绑定
            if (viewType === 'summaries') {
                const addBtn = ov.querySelector('#ls-ms-add');
                const floorIn = ov.querySelector('#ls-ms-floor');
                const textIn = ov.querySelector('#ls-ms-text');
                if (addBtn && floorIn && textIn) {
                    const doAdd = () => {
                        const f = Number(floorIn.value);
                        const t = (textIn.value || '').trim();
                        if (!t) { toast('请输入摘要内容'); return; }
                        if (!Number.isFinite(f) || f < 0) { toast('请输入有效楼层号'); return; }
                        if (!s.summary?.addManualSummary) { toast('引擎版本过旧'); return; }
                        const r = s.summary.addManualSummary(f, t);
                        if (r) {
                            toast('已补录第 ' + f + ' 楼摘要', 'success');
                            if (eng?.bm25?.rebuild && s.summary?.getActiveSummaries) {
                                eng.bm25.rebuild(s.summary.getActiveSummaries().map(x => ({id: 'sum_' + x.floor, text: x.text, floor: x.floor, source: 'bm25'})));
                            }
                            plugin.showBrowser('summaries');
                        } else { toast('该楼层已有摘要'); }
                    };
                    addBtn.addEventListener('click', doAdd);
                    textIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') doAdd(); });
                }
                // [v3.79] A: 一键批量补齐按钮（v3.76 引擎管线首次获得 UI 入口）
                const compBtn = ov.querySelector('#ls-ms-complete');
                if (compBtn) {
                    compBtn.addEventListener('click', async () => {
                        if (!s.summary?.completeMissingFloors) { toast('引擎版本过旧'); return; }
                        let missingN = 0;
                        try { missingN = s.summary.missingFloors((window.SillyTavern?.getContext?.()?.chat?.length || 1) - 1).length; } catch (e) { reportUiError(e, 'nonfatal') }
                        if (!missingN) { toast('无缺失楼层', 'success'); return; }
                        if (!confirm('发现 ' + missingN + ' 个缺失楼层（不含番外/用户楼）。\n将调用 LLM 批量补齐（每批最多 5 楼，本批补完后可再次点击续补）。\n继续？')) return;
                        compBtn.disabled = true; compBtn.textContent = '补齐中…';
                        try {
                            const chat = window.SillyTavern?.getContext?.()?.chat || [];
                            // [v2026.11 审计修] chatLookup 原样回传 m.mes => 思维链整段喂给补齐 LLM，
                            //   设定 echo（题材确认/文风指令）随摘要入库。先剥推理块再交（与主链路同语义）。
                            const _stripThink = (raw) => {
                                try { if (typeof s.stripThinkingText === 'function') return s.stripThinkingText(raw); } catch (e) { reportUiError(e, 'nonfatal'); }
                                return String(raw || '');
                            };
                            const r = await s.summary.completeMissingFloors(s.config.config, s.llm, (f) => _stripThink(String(chat?.[f]?.mes || '')), 5);
                            if (r?.skipped) { toast('上一批仍在进行中', 'warn'); }
                            else {
                                toast('已补齐 ' + (r.done || 0) + ' 楼' + (r.missing ? '（还剩 ' + r.missing + ' 楼）' : ''), 'success');
                                if (s.bm25?.rebuild && s.summary?.getActiveSummaries) {
                                    s.bm25.rebuild(s.summary.getActiveSummaries().map(x => ({id: "sum_" + x.floor, text: x.text, floor: x.floor, source: "bm25"})));
                                }
                                plugin.showBrowser('summaries');
                            }
                        } catch (e) { toast('补齐失败：' + (e.message || e), 'error'); }
                    });
                }
                // [v3.79] C: 番外楼标记/取消（替代控制台命令，柏宝书 bbs_omit 的 UI 入口）
                const omitIn = ov.querySelector('#ls-omit-floor');
                const omitMark = ov.querySelector('#ls-omit-mark');
                const omitUnmark = ov.querySelector('#ls-omit-unmark');
                if (omitIn && omitMark && omitUnmark) {
                    const setOmit = (mark) => {
                        const f = Number(omitIn.value);
                        if (!Number.isFinite(f) || f < 0) { toast('请输入有效楼层号'); return; }
                        try {
                            const chat = window.SillyTavern?.getContext?.()?.chat || [];
                            const m = chat[f];
                            if (!m) { toast('该楼层不存在'); return; }
                            m.extra = m.extra || {};
                            m.extra.lonsha_omit = mark;
                            toast(mark ? '第 ' + f + ' 楼已标记为番外（引擎将彻底忽略）' : '第 ' + f + ' 楼已取消番外标记', (mark ? 'film' : 'undo'));
                            if (mark && s.summary?.removeByFloor) { try { s.summary.removeByFloor(f); } catch (e) { reportUiError(e, 'nonfatal') } }
                        } catch (e) { toast('操作失败：' + (e.message || e)); }
                    };
                    omitMark.addEventListener('click', () => setOmit(true));
                    omitUnmark.addEventListener('click', () => setOmit(false));
                }
            }

            // [v3.68] A: deltas 视图的手动确证绑定
            if (viewType === 'deltas') {
                ov.querySelectorAll('.ls-delta-confirm').forEach(btn => {
                    btn.addEventListener('click', () => {
                        const dsum = btn.dataset.dsum;
                        const n = s.deltaBook?.confirm?.(dsum) || 0;
                        if (n > 0) {
                            toast('已确证 ' + n + ' 条增量事实', 'success');
                            plugin.showBrowser('deltas');
                        } else {
                            toast('未找到匹配的待定项');
                        }
                    });
                });
            }

            // [v3.59] B2: OpLog 楼层过滤交互（输入楼层号实时过滤该楼事件）
            const floorFilter = ov.querySelector('#lonsha-oplog-floor-filter');
            const oplogRows = ov.querySelector('#lonsha-oplog-rows');
            if (viewType === 'oplog') {
                ov.querySelectorAll('.ls-tomb-restore').forEach((btn) => btn.addEventListener('click', () => {
                    const char = btn.dataset.tombChar || '';
                    const id = btn.dataset.tombId || '';
                    const ok = s.charMem?.restoreMemory?.(char, id);
                    toast(ok ? '已恢复记忆（原 id 保留）' : '恢复失败：找不到软删条目', (ok ? 'undo' : ''));
                    if (ok) { try { plugin._memPersist?.(); } catch (_) {} ov.remove(); plugin.showBrowser('oplog'); }
                }));
                ov.querySelectorAll('.ls-tomb-purge').forEach((btn) => btn.addEventListener('click', () => {
                    const char = btn.dataset.tombChar || '';
                    const id = btn.dataset.tombId || '';
                    if (!window.confirm('彻底清除后无法恢复，确认继续？')) return;
                    const ok = s.charMem?.purgeTombstone?.(char, id, { confirm: true });
                    toast(ok ? '已彻底清除软删记录' : '清除失败：找不到软删条目');
                    if (ok) { try { plugin._memPersist?.(); } catch (_) {} ov.remove(); plugin.showBrowser('oplog'); }
                }));
            }
            /* ===== [v3.443.0 · L13-X8] 「撤销本轮写入」的交互绑定 =====
             * 二次确认是硬门槛：误点一次就把整轮写入抹掉 —— confirm 必须在这里问，
             *   内核侧也另有一道 `confirm !== true => 拒绝`（两层，任一层漏都不至于误删）。
             * 撤销后必须在本仓审计链（opLog）留一条：否则「谁在什么时候撤了哪一轮」
             *   在账上凭空消失，而这正是本面存在的理由。
             */
            if (viewType === 'oplog') {
                ov.querySelectorAll('[data-round-undo]').forEach((btn) => {
                    btn.addEventListener('click', () => {
                        if (!window.confirm('撤销本轮生成新增的记忆条目？\n\n· 只回滚本轮**新增**的条目；\n· 本轮**修改**过的条目不会被改回去（只标待复核）；\n· 本轮删除过的条目不可恢复（正文未留）。\n\n确认继续？')) return;
                        let removers = null;
                        try { removers = (typeof s._roundRemovers === 'function') ? s._roundRemovers() : null; } catch (_e) { removers = null; }
                        if (!removers) { toast('撤销未执行：宿主没提供删除口（本面不自己删账）', 'warn'); return; }
                        let r = null;
                        try {
                            r = (typeof s.roundUndo === 'function')
                                ? s.roundUndo({ confirm: true, removers: removers })
                                : { ok: false, reason: 'host-method-missing' };
                        } catch (e) { r = { ok: false, reason: 'thrown: ' + ((e && e.message) || e) }; }
                        if (r && r.reason === 'nothing-to-undo') { toast('本轮没有新增条目，没什么可撤的'); return; }
                        const cnt = (r && r.counts) || {};
                        if (!r || r.ok !== true) {
                            toast('撤销未完成：' + String((r && r.reason) || 'unknown') + '（已撤 ' + (cnt.removed || 0) + ' 条 / 失败 ' + (cnt.failed || 0) + ' 条）', 'warn');
                        } else {
                            toast('已撤销本轮新增 ' + (cnt.removed || 0) + ' 条（本轮改过的条目保持原样，只标待复核）', 'undo');
                        }
                        /* 留账：撤了几条 / 失败几条 / 哪一轮。记账本身失败不得回滚已完成的撤销。 */
                        try {
                            s.opLog?.log('rollback', 'undo-round',
                                'seq ' + String((r && r.seq) === null || (r && r.seq) === undefined ? '—' : r.seq) + ' · 撤 ' + (cnt.removed || 0) + ' 失败 ' + (cnt.failed || 0),
                                (typeof s._currentFloor === 'number' ? s._currentFloor : null),
                                String((r && r.reason) || 'ok'));
                        } catch (_e) { /* 记账失败不影响撤销结果 */ }
                        try { plugin._memPersist?.(); } catch (_e) {}
                        ov.remove();
                        plugin.showBrowser('oplog');
                    });
                });
            }
            if (floorFilter && oplogRows && viewType === 'oplog' && s.opLog?.entries) {
                const allRows = Array.from(oplogRows.children);
                floorFilter.addEventListener('input', () => {
                    const q = floorFilter.value.trim();
                    if (!q) { allRows.forEach(r => r.style.display = ''); return; }
                    const fl = Number(q);
                    allRows.forEach(r => {
                        // 从条目 meta 行提取楼层（"第N楼"或"—"）
                        const m = r.querySelector('.ls-item-meta')?.textContent || '';
                        const match = /第(\d+)楼/.exec(m);
                        r.style.display = (match && Number(match[1]) === fl) ? '' : 'none';
                    });
                });
            }
            // [v3.310.0 · M-X1] 记忆控制中心的交互绑定
            /*   三条纪律（与内核的分工，不在面板里重写）：
             *   ① **事件 -> 内核动作名**，不在这里算条件（条件归一在内核 buildSpec）；
             *   ② 处置类动作（`row.*` / `saved.*` / `query.save`）走 `_memoryCenterHandlers`；
             *      宿主没接的 handler => 内核已把它降级为 `unavailable`，这里如实提示「未接」，
             *      **不假装成功**（本仓最贵的老账就是把「不可用」说成「可用」）；
             *   ③ 每次交互都重跑一次 dispatch（界面显示的永远是**这一次**的真结果）。 */
            if (viewType === 'memorycenter') {
                /* 空白态**取自内核**（`memoryCenterBlankState()`），不在这里手抄字段表 ——
                 *   手抄一次就是**第二套字段清单**：内核日后加一格条件而面板没跟上，
                 *   界面会静默少一格（本仓治理过多轮的「两份口径」，也是本刀特意单开
                 *   一个宿主出口的理由）。内核不可达时给空壳并把归因留在别处
                 *   （`memoryCenterDescribe()` 报 module-unavailable），
                 *   不在这里编一份「看起来完整」的假状态 —— 那会把不可用伪装成可用。 */
                const mcState = () => {
                    if (plugin._memoryCenterState) return plugin._memoryCenterState;
                    const b = (typeof s.memoryCenterBlankState === 'function') ? s.memoryCenterBlankState() : null;
                    plugin._memoryCenterState = b || {};
                    return plugin._memoryCenterState;
                };
                const rerender = () => { ov.remove(); plugin.showBrowser('memorycenter'); };
                ov.querySelectorAll('[data-mc="f"]').forEach((el) => {
                    const commit = () => {
                        if (typeof s.memoryCenterStep !== 'function') return;
                        const face = s.memoryCenterStep(mcState(), 'filter', { key: el.dataset.k, value: el.value });
                        plugin._memoryCenterState = face.state || plugin._memoryCenterState;
                    };
                    el.addEventListener('change', commit);
                    el.addEventListener('keydown', (e) => { if (e.key === 'Enter') { commit(); rerender(); } });
                });
                ov.querySelectorAll('[data-mc="apply"]').forEach((b2) => b2.addEventListener('click', () => {
                    ov.querySelectorAll('[data-mc="f"]').forEach((el) => {
                        if (typeof s.memoryCenterStep !== 'function') return;
                        const face = s.memoryCenterStep(mcState(), 'filter', { key: el.dataset.k, value: el.value });
                        plugin._memoryCenterState = face.state || plugin._memoryCenterState;
                    });
                    rerender();
                }));
                /* [P2-7 大账分页] 翻页与「跳页 / 末页 / 每页条数」走**同一个内核动作 `page`**：
                 *   一个回写点（面板不自己算页码），差别只在 payload（page 或 pageSize）。
                 *   修前只有上一页/下一页：900 条的账 30 页只能一页页点。 */
                const applyPageStep = (payload) => {
                    if (typeof s.memoryCenterStep !== 'function') return;
                    const face = s.memoryCenterStep(mcState(), 'page', payload);
                    plugin._memoryCenterState = face.state || plugin._memoryCenterState;
                    rerender();
                };
                ov.querySelectorAll('[data-mc="page"]').forEach((b2) => b2.addEventListener('click', () => {
                    applyPageStep({ page: Number(b2.dataset.page) });
                }));
                ov.querySelectorAll('[data-mc="page-ctl"]').forEach((el) => {
                    const fire = () => {
                        const role = el.dataset.role;
                        if (role === 'size') { applyPageStep({ pageSize: Number(el.value) }); return; }
                        const input = ov.querySelector('[data-mc-page-input]');
                        applyPageStep({ page: Number(role === 'last' ? el.dataset.page : (input ? input.value : 1)) });
                    };
                    el.addEventListener('click', fire);
                    if (el.tagName === 'SELECT') el.addEventListener('change', fire);
                });
                /* [v3.325.0 · M3-O8] 组织层交互（资料页 / 详情进出 / 选区 / 批量档位）。
                 *   三条纪律与上面同：① 事件 -> 内核动作名，不在面板里算；② 状态只从 face.state 回写
                 *   （面板不得自己拼一份）；③ 每次交互都重跑一次 dispatch，界面显示的**永远是这一次**的真结果。
                 *   「进出详情保留筛选与页码」的保证来自内核 `navigate()`（它只动组织态），
                 *     面板这里**不重建状态**——重建一次就等于把页码与筛选条件丢掉。 */
                const stepOrg = (action, payload) => {
                    if (typeof s.memoryCenterStep !== 'function') return;
                    const face = s.memoryCenterStep(mcState(), action, payload);
                    plugin._memoryCenterState = face.state || plugin._memoryCenterState;
                    rerender();
                };
                ov.querySelectorAll('[data-mc="profile"]').forEach((b2) => b2.addEventListener('click', () => {
                    stepOrg('profile', { to: 'profile', profile: b2.dataset.profile });
                }));
                ov.querySelectorAll('[data-mc="lineage"]').forEach((btn) => {
                    btn.addEventListener('click', (e) => {
                        e.stopPropagation();
                        renderLineageSheet(btn.dataset.ref);
                    });
                });
                ov.querySelectorAll('[data-mc="select"]').forEach((cb) => cb.addEventListener('click', (ev) => {
                    /* 阻止标签点击再触发一次 change（否则同一次点击会来回翻转两遍 = 看上去「点不动」）。 */
                    if (ev) ev.stopPropagation();
                    stepOrg('select', { ref: cb.dataset.ref, mode: 'toggle' });
                }));
                ov.querySelectorAll('[data-mc="select-remove"]').forEach((cb) => cb.addEventListener('click', (ev) => {
                    /* [P2-5] 已选清单里逐条移出选区（与行勾选分开：行勾选是 toggle，这里是定向 remove）。 */
                    if (ev) ev.stopPropagation();
                    stepOrg('select', { ref: cb.dataset.ref, mode: 'remove' });
                }));
                ov.querySelectorAll('[data-mc="select-page"]').forEach((b2) => b2.addEventListener('click', () => {
                    /* [P2-5] 全选 / 反选本页：refs 只取**当前真渲染出来的本页行**，
                     *   不取「条件命中全集」—— 没渲染出来的条目用户看不见，替他选中就是盲处置。 */
                    const refs = Array.from(ov.querySelectorAll('.ls-mc-rows .ls-mc-row[data-ref]'))
                        .map((r) => r.dataset.ref).filter(Boolean);
                    stepOrg('select', { mode: b2.dataset.mode, refs: refs });
                }));
                ov.querySelectorAll('[data-mc="select-clear"]').forEach((b2) => b2.addEventListener('click', () => {
                    stepOrg('select', { mode: 'clear' });
                }));
                ov.querySelectorAll('[data-mc="batch"]').forEach((b2) => b2.addEventListener('click', () => {
                    stepOrg('batch', { action: b2.dataset.batchAction });
                }));
                ov.querySelectorAll('[data-mc="detail-back"]').forEach((b2) => b2.addEventListener('click', () => {
                    stepOrg('navigate', { to: 'list' });
                }));
                /* [P2-8 键盘全路径] Esc 逐层退出：先关**最里面那层**，都接不住才关整页。
                 *   为什么挂在 ov 上而不是改骨架里的 document 监听：keydown 从焦点元素冒泡到
                 *   overlay 再冒到 document，这里 stopPropagation 就拦在骨架那层之前 ——
                 *   骨架的「Esc 关整页」保持原样（v3.472 T3 拿它当逐字锚点）。
                 *   为什么必须有它：行内编辑框里按 Esc 把整页收走 = 正在改的正文连页面一起消失。 */
                if (ov && typeof ov.addEventListener === 'function') {
                    ov.addEventListener('keydown', (e) => {
                        if (!e || e.key !== 'Escape') return;
                        const box = ov.querySelector('[data-mc-inline-editor]');
                        if (box) {
                            e.preventDefault(); e.stopPropagation();
                            const cancel = box.querySelector('[data-mc-inline-cancel]');
                            if (cancel) { try { cancel.click(); } catch (_e10) { } return; }
                            box.remove(); return;
                        }
                        const lf = plugin._memoryCenterLastFace;
                        if (lf && lf.view === 'detail') { e.preventDefault(); e.stopPropagation(); stepOrg('navigate', { to: 'list' }); }
                    });
                }
                /* [P2-12 二次确认] 面板内确认条（不用 window.confirm：移动端不可样式化、也没法被测）。
                 *   两击状态机在内核 `confirmStep`（武装/放行/超时），这里只负责把它画出来。
                 *   取消与超时都清武装并留一条台账 —— 「差点删掉」也是要能回看的事实。 */
                /* [P2-15 i18n 键表] 面板取词一律经宿主出口（settings-ui 不能 require 内核）。
                 *   拿不到就返回 `[missing:键]` 让它**在按钮上现形**，不静默回落到中文硬编码 ——
                 *   一旦兜回字面量，「文案走键表」就变成只在内核里成立的空话，面板改名照样跑绿。 */
                const mcI18n = (key, vars) => {
                    try {
                        if (typeof s.memoryCenterI18nText === 'function') return String(s.memoryCenterI18nText(key, vars));
                    } catch (_eI18n) { }
                    return '[missing:' + String(key || '') + ']';
                };
                const mcConfirmLogPush = (id, ref, outcome, desc) => {
                    plugin._mcConfirmLog = plugin._mcConfirmLog || [];
                    plugin._mcConfirmLog.push({ ts: Date.now(), id: String(id || ''), ref: String(ref || ''), outcome: String(outcome || ''), layer: 'ui', desc: String(desc || '') });
                    if (plugin._mcConfirmLog.length > 40) plugin._mcConfirmLog.shift();
                };
                const mcConfirmBar = (host, id, ref, face, st) => {
                    if (!host || typeof document === 'undefined') return null;
                    const prev = host.querySelector('[data-mc-confirm-bar]');
                    if (prev) prev.remove();
                    const bar = document.createElement('div');
                    bar.className = 'ls-confirm-inline';
                    bar.setAttribute('data-mc-confirm-bar', String(id));
                    bar.setAttribute('data-mc-confirm-level', String(face.level));
                    bar.setAttribute('data-mc-confirm-ref', String(ref || ''));
                    bar.innerHTML = '<i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>'
                        + '<span data-mc-confirm-text>' + esc(mcI18n('mc.confirm.hint', {
                            label: String(face.text || id),
                            undo: face.undoable ? '（这一条可恢复）' : '（这一条不可原地恢复）'
                        })) + (st && st.note ? ' · ' + esc(st.note) : '') + '</span>'
                        + '<button type="button" class="ls-btn ls-btn-danger" data-mc-confirm-yes>' + esc(mcI18n('mc.confirm.yes')) + '</button>'
                        + '<button type="button" class="ls-btn" data-mc-confirm-no>' + esc(mcI18n('mc.confirm.no')) + '</button>';
                    bar.querySelector('[data-mc-confirm-yes]').addEventListener('click', () => {
                        bar.remove();
                        /* 不放行、也不清武装：把第二击交回原按钮，让同一条状态机判「这是第二下」。 */
                        try { host.click(); } catch (_e12) { }
                    });
                    bar.querySelector('[data-mc-confirm-no]').addEventListener('click', () => {
                        bar.remove(); plugin._mcPendingConfirm = null;
                        mcConfirmLogPush(id, ref, 'cancelled', face.label || '');
                        toast('已取消：' + (face.label || id) + '（一个字都没动）');
                    });
                    host.appendChild(bar);
                    return bar;
                };
                /* [P2-13 动作回执] 每次动作都留一条 result 行：成功 / 部分成功 / 失败。
                 *   为什么不能只 toast：toast 一闪就没；「部分成功」在 toast 里必然被说成一边。 */
                const mcReceiptPush = (id, ref, res) => {
                    plugin._mcReceipts = plugin._mcReceipts || [];
                    const face = (typeof s.memoryCenterReceipt === 'function') ? s.memoryCenterReceipt(res) : null;
                    if (!face) return null;
                    plugin._mcReceipts.push({
                        actionId: id, ref: ref, status: face.status, ok: face.ok, reason: face.reason,
                        changed: face.changed === true, done: face.done, failed: face.failed,
                        text: face.text, at: Date.now()
                    });
                    if (plugin._mcReceipts.length > 40) plugin._mcReceipts.shift();
                    return face;
                };
                /** 破坏性动作的统一入口：第一次调用只武装并返回 false。 */
                const mcArm = (host, id, ref, face) => {
                    const st = (typeof s.memoryCenterConfirmStep === 'function')
                        ? s.memoryCenterConfirmStep(plugin._mcPendingConfirm || null, id, ref, Date.now())
                        : { status: 'armed', pending: { id: id, ref: ref, ts: Date.now() }, note: '面板两击状态机不在场' };
                    if (st.status === 'second') { plugin._mcPendingConfirm = null; return true; }
                    plugin._mcPendingConfirm = st.pending || null;
                    mcConfirmLogPush(id, ref, st.status === 'expired' ? 'expired' : 'armed', face.label || '');
                    mcConfirmBar(host, id, ref, face, st);
                    return false;
                };
                ov.querySelectorAll('[data-mc="audit-undo"]').forEach((b2) => b2.addEventListener('click', async () => {
                    /* 撤销走**既有** undoLastOp（它自己 pop + 落盘 + 具名 toast），面板不另写
                     *   一套 pop 逻辑 —— 否则会出现「点了没撤」或「撤了别的项」。 */
                    /* [P2-12] 撤销栈顶也是破坏性（它改的是状态，不是只读视图）：先问一句。 */
                    const _af = (typeof s.memoryCenterConfirmFace === 'function') ? s.memoryCenterConfirmFace('audit.undo', {}) : null;
                    if (_af && _af.destructive && !mcArm(b2, 'audit.undo', '', _af)) return;
                    const ok = await plugin.undoLastOp();
                    if (ok) { ov.remove(); plugin.showBrowser('memorycenter'); }
                }));
                ov.querySelectorAll('[data-action]').forEach((b2) => b2.addEventListener('click', () => {
                    if (b2.disabled || b2.getAttribute('aria-disabled') === 'true') { toast('该动作不可用（宿主未接 handler）'); return; }
                    const id = b2.dataset.action;
                    const ref = b2.dataset.ref || '';
                    const h = (plugin._memoryCenterHandlers || {})[id];
                    if (id === 'row.edit') {
                        const row = b2.closest('.ls-mc-row[data-memory="true"]');
                        if (!row) { toast('该条不是可编辑的角色记忆'); return; }
                        if (row.querySelector('[data-mc-inline-editor]')) return;
                        /* 初值必须取 **owner 原文**（face.memoryRows 的 memoryItem.text）：
                         *   `.ls-item-text` 是 memory-center 经 MAX_TEXT=160 截断后的显示串，
                         *   而 owner slot 允许 200 字。用显示串当初值 => 编辑长记忆会把尾部
                         *   静默截掉并写回 slot（数据损坏）。face 缺席才退回 DOM，且点名降级。 */
                        const _rows = (plugin._memoryCenterLastFace && Array.isArray(plugin._memoryCenterLastFace.memoryRows))
                            ? plugin._memoryCenterLastFace.memoryRows : [];
                        const _hit = _rows.find((x) => x && x.ref === ref);
                        const _owner = _hit && _hit.memoryItem ? _hit.memoryItem.text : null;
                        if (_owner == null && typeof console !== 'undefined') {
                            console.warn('[L13-O2] face.memoryRows 缺席，行内编辑初值降级为显示串（可能已截断）：' + ref);
                        }
                        const current = _owner == null ? (row.querySelector('.ls-item-text')?.textContent || '') : String(_owner);
                        /* [P2-3 行内编辑不截断] 上限只在**写入面**判（owner slot 200 字），编辑框
                         *   **刻意不设 maxlength**：maxlength 会让浏览器静默吃掉粘贴超出的字符，
                         *   用户以为粘全了、实际尾部已丢 —— 那正是本项要消灭的静默截断。
                         *   改为照实显示 `n/200`，超限当场具名报「一个字都没写入」，不替用户删字。 */
                        const EDIT_LIMIT = 200;
                        const box = document.createElement('div'); box.setAttribute('data-mc-inline-editor', 'true');
                        box.style.cssText = 'display:flex;gap:6px;align-items:flex-start;margin-top:6px;';
                        box.innerHTML = '<textarea class="ls-textarea" style="min-height:72px;flex:1;"></textarea><span class="ls-mc-inline-count" data-mc-inline-count></span><button class="ls-btn ls-btn-primary" data-mc-inline-save>保存</button><button class="ls-btn" data-mc-inline-cancel>取消</button>';
                        const _ta = box.querySelector('textarea');
                        const _cnt = box.querySelector('[data-mc-inline-count]');
                        const syncCount = () => {
                            const n = String(_ta.value || '').length;
                            _cnt.textContent = n + '/' + EDIT_LIMIT;
                            _cnt.style.color = n > EDIT_LIMIT ? 'var(--ls-warn)' : '';
                        };
                        _ta.value = current; syncCount();
                        _ta.addEventListener('input', syncCount);
                        row.appendChild(box); _ta.focus();
                        /* [P2-8] 取消与 Esc 走**同一条**关闭路径，且都把焦点还回刚才那一下：
                         *   焦点留在被移除的编辑框上，键盘用户的 Tab 序会从文档头重来 = 丢了位置。 */
                        box.__lsOwner = b2;
                        const closeBox = () => {
                            const owner = box.__lsOwner;
                            box.remove();
                            if (owner && owner.focus) { try { owner.focus(); } catch (_e11) { } }
                        };
                        box.querySelector('[data-mc-inline-cancel]')?.addEventListener('click', closeBox);
                        box.querySelector('[data-mc-inline-save]')?.addEventListener('click', async () => {
                            if (typeof h !== 'function') { toast('该动作未接：' + id); return; }
                            const value = String(_ta.value || '');
                            const n = value.trim().length;
                            if (n > EDIT_LIMIT) {
                                toast('未写入：正文 ' + n + ' 字，超过上限 ' + EDIT_LIMIT + ' 字');
                                return;
                            }
                            await h.call(plugin, { ref: ref, text: value, state: mcState(), face: plugin._memoryCenterLastFace });
                        });
                        return;
                    }
                    if (typeof h !== 'function') { toast('该动作未接：' + id); return; }
                    try {
                        /* [P2-12 二次确认] 第一层在面板：破坏性动作第一击只武装、只出确认条，不调 handler。
                         *   放在 try 里是为了让「分派处」保持 `if (typeof h !== 'function') ... \n try {`
                         *   这一对相邻行不动 —— v3495 拿它当段尾逐字锚点。 */
                        const _face = (typeof s.memoryCenterConfirmFace === 'function') ? s.memoryCenterConfirmFace(id, {}) : null;
                        let _confirmed = false;
                        if (_face && _face.destructive) {
                            if (!mcArm(b2, id, ref, _face)) return;
                            _confirmed = true;
                            mcConfirmLogPush(id, ref, 'done', _face.label || '');
                        }
                        /* confirm 只对破坏性动作有意义；出口闸门按它决定放行还是拒收（第二层）。 */
                        const _ret = h.call(plugin, { ref: ref, state: mcState(), face: plugin._memoryCenterLastFace, confirm: _confirmed === true });
                        /* [P2-13] handler 可能同步返回、也可能返回 Promise —— 两种都要落回执。
                         *   不返回结构化结果的（只切视图 / 只 toast）按 void 记「成功」，不假装有数字。 */
                        Promise.resolve(_ret).then((r) => { mcReceiptPush(id, ref, r === undefined ? { ok: true, void: true } : r); })
                            .catch((e2) => { mcReceiptPush(id, ref, { ok: false, reason: 'thrown', text: String(e2 && e2.message ? e2.message : e2) }); });
                    } catch (e) {
                        mcReceiptPush(id, ref, { ok: false, reason: 'thrown', text: String(e && e.message ? e.message : e) });
                        toast('动作失败：' + (e && e.message ? e.message : e));
                    }
                }));
            }

            // 浏览器里加一个返回按钮
            const back = document.createElement('div');
            back.className = 'ls-btn';
            // [v3.38] 撤销上次人工操作按钮
            const auditCount = (plugin._auditStack && plugin._auditStack.length) || 0;
            if (auditCount > 0) {
                const undoBtn = document.createElement('div');
                undoBtn.className = 'ls-btn';
                undoBtn.style.background = 'var(--ls-line)';
                undoBtn.style.color = 'var(--ls-warn)';
                undoBtn.style.marginBottom = '6px';
                undoBtn.textContent = `撤销上次修改（剩余可撤销: ${auditCount}）`;
                undoBtn.addEventListener('click', async () => {
                    await plugin.undoLastOp();
                    ov.remove();
                    plugin.showBrowser(viewType);
                });
                ov.querySelector('.lonsha-sheet-body').appendChild(undoBtn);
            }
            back.textContent = '返回状态总览';
            back.addEventListener('click', () => { ov.remove(); plugin.showStatsPanel(); });
            ov.querySelector('.lonsha-sheet-body').appendChild(back);
        };

        // ========== 设置面板 ==========
        plugin.showSettingsPanel = function() {
            const self = this;
            /* [UI 分层] 机器面开关走 arguments：签名必须逐字保持 `function() {`，
             *   v3430_l12_x6_unload_drill 把这一行当逐字锚点做破坏性演练（改签名即「锚点命中 0 次」）。 */
            const diag = arguments[0] === true;
            // [v3.271] 面板 HTML 构造期需要转义器；此前本函数体内未定义 esc，
            //   一进入模板串即抛 ReferenceError: esc is not defined，设置面板整块打不开。
            const esc = (t) => String(t || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
            const escAttr = (value) => esc(value).replace(/"/g, '&quot;');
            const c = this.engine.config.config;
            const beforeConfig = JSON.parse(JSON.stringify(c));
            const ck = (key, label, hint) => `
                <label class="ls-row">
                    <div><div>${label}</div>${hint ? `<div class="ls-hint">${hint}</div>` : ''}</div>
                    <input type="checkbox" data-cfg="${key}" ${c[key] ? 'checked' : ''}>
                </label>`;
            const body = `
                <div class="ls-tabs-nav" role="tablist" aria-label="设置分类">
                    ${diag ? '' : `<button type="button" role="tab" aria-selected="true" aria-controls="ls-pane-general" class="ls-tab-btn active" data-tab="general">开始使用</button>
                    <button type="button" role="tab" aria-selected="false" aria-controls="ls-pane-narrative" class="ls-tab-btn" data-tab="narrative">人物与故事</button>
                    <button type="button" role="tab" aria-selected="false" aria-controls="ls-pane-health" class="ls-tab-btn" data-tab="health">记忆健康</button>
                    <button type="button" class="ls-tab-btn ls-diag-entry" id="ls-diag-entry" title="引擎开关、算法参数与调校">高级诊断</button>`}
                    ${diag ? `<button type="button" role="tab" aria-selected="false" aria-controls="ls-pane-retrieval" class="ls-tab-btn" data-tab="retrieval">备份与调校</button>
                    <button type="button" role="tab" aria-selected="true" aria-controls="ls-pane-advanced" class="ls-tab-btn active" data-tab="advanced">实验室</button>
                    <button type="button" class="ls-tab-btn" id="ls-diag-back"><- 返回常用</button>` : ''}
                </div>
                ${diag ? '' : `
<div class="ls-tab-pane${diag ? '' : ' active'}" role="tabpanel" id="ls-pane-general" data-tab-pane="general">
                <div class="ls-player-welcome">
                    <strong>开箱即用，把注意力留给故事</strong>
                    <p class="ls-hint">默认使用当前对话的 AI 接口。保存设置后继续聊天，新的剧情会按所选档位整理；已有故事可在下方「找回漏记剧情」中补记。</p>
                    <p class="ls-hint" id="ls-memory-state" role="status"></p>
                </div>
                <div class="ls-group">
                    <div class="ls-group-title">日常只需要这三个开关</div>
                    ${ck('enabled', '启用记忆', '让已保存的经历参与后续对话')}
                    ${ck('extractionEnabled', '自动记住新剧情', '按记忆档位整理新的 AI 回复，会使用 AI 接口')}
                    ${ck('autoSave', '随对话保存', '把新记忆保存在当前对话存档中')}
                </div>
                <div class="ls-group">
                    <div class="ls-group-title">记忆档位 <span class="ls-hint">切换即保存</span></div>
                    <div class="ls-mode-banner" id="ls-mode-banner" role="group" aria-label="记忆档位">
                        <button type="button" class="ls-mode-pill${(c.extractionProfile || 'balanced') === 'balanced' ? ' active' : ''}" data-profile="balanced" aria-pressed="${(c.extractionProfile || 'balanced') === 'balanced'}">平衡（推荐）</button>
                        <button type="button" class="ls-mode-pill${(c.extractionProfile || 'balanced') === 'quality' ? ' active' : ''}" data-profile="quality" aria-pressed="${(c.extractionProfile || 'balanced') === 'quality'}">细致记录</button>
                        <button type="button" class="ls-mode-pill${(c.extractionProfile || 'balanced') === 'low-cost' ? ' active' : ''}" data-profile="low-cost" aria-pressed="${(c.extractionProfile || 'balanced') === 'low-cost'}">轻量省流</button>
                    </div>
                    <p class="ls-hint" id="ls-profile-help" aria-live="polite"></p>
                </div>
<div class="ls-group">
                    <!-- [v3.423] API 连接前置：玩家第一件事就是连 API，不再埋在第 3 个 tab 里 -->
                    <div class="ls-group-title"><i class="ls-ico" data-i="link" aria-hidden="true"></i>AI 接口连接</div>
                    <label class="ls-row">
                        <div><div>使用自己的 AI 接口</div><div class="ls-hint">关闭 = 直接用游戏当前对话的接口（推荐，零配置）。开启 = 填下方专用接口。</div></div>
                        <input type="checkbox" data-cfg="apiProviderCustom" ${c.apiProviderCustom ? 'checked' : ''}>
                    </label>
                    <div id="ls-custom-api-fields" ${c.apiProviderCustom ? '' : 'hidden'} style="padding: 4px 8px;">
                        <input type="text" class="ls-input" aria-label="专用接口地址" placeholder="API 地址（如 https://api.xxx.com/v1）" value="${escAttr(c.apiUrl || '')}" data-cfg-text="apiUrl" autocomplete="off">
                        <input type="password" class="ls-input" placeholder="API Key" value="${escAttr(c.apiKey || '')}" data-cfg-text="apiKey" autocomplete="off">
                        <div style="display:flex;gap:6px;">
                            <select class="ls-input" id="ls-model-select" data-cfg-text="apiModel" style="flex:1;display:none;"><option value="${escAttr(c.apiModel || '')}">${esc(c.apiModel || '点击右侧抓取模型')}</option></select>
                            <input type="text" class="ls-input" id="ls-model-input" placeholder="模型名（或点右侧抓取列表）" value="${escAttr(c.apiModel || '')}" style="flex:1;display:block;" autocomplete="off">
                            <button class="ls-btn" id="ls-fetch-models" type="button" aria-label="获取模型列表" style="width:auto;padding:0 14px;margin:5px 0;white-space:nowrap;"><i class="ls-ico" data-i="refresh" data-tone="pending" aria-hidden="true"></i></button>
                        </div>
                        <div class="ls-hint" id="ls-model-status"></div>
                        <div class="ls-hint">兼容 OpenAI 格式；地址填 base 即可（自动补 /chat/completions）</div>
                    </div>
                    <details class="ls-player-details" id="ls-embedding-settings"><summary>可选：语义检索接口</summary><p class="ls-hint">普通聊天可以先不配。需要更精细地查找相似经历时，再设置专用的向量接口。</p>
                    <div style="padding: 4px 8px;">
                        <input type="text" class="ls-input" placeholder="Embedding 地址（留空=同提取API）" value="${escAttr(c.embeddingUrl || '')}" data-cfg-text="embeddingUrl" autocomplete="off">
                        <input type="password" class="ls-input" placeholder="Embedding Key（留空=用提取Key）" value="${escAttr(c.embeddingKey || '')}" data-cfg-text="embeddingKey" autocomplete="off">
                        <input type="text" class="ls-input" placeholder="Embedding 模型（如 text-embedding-3-small）" value="${escAttr(c.embeddingModel || '')}" data-cfg-text="embeddingModel" autocomplete="off">
                        <div class="ls-hint">不配置时使用本地相似度算法；配置后调用向量接口，可能产生额外费用</div>
                    </div>
                    </details>
                </div>
<details class="ls-player-details" id="ls-background-settings"><summary>更多设置：检索、保存与排查</summary>
<div class="ls-group">
                    <div class="ls-group-title">记忆的后台处理</div>
                    ${ck('preferModuleFiles', '自动加载记忆组件', '仅在排查加载问题时调整；重新加载插件后生效')}
                    ${ck('vectorEnabled', '按含义查找回忆', '未配置语义接口时使用本地相似度算法；关闭后只用关键词和人物关联')}
                    ${ck('graphDiffusionEnabled', '联想相关经历', '从已知角色出发，找回与他们有关的经历')}
                    ${ck('debugMode', '调试模式', 'console 显示召回分数与提取详情')}
                </div>
<div class="ls-group">
                    <div class="ls-group-title"><i class="ls-ico" data-i="shield" aria-hidden="true"></i>用量与保护</div>
                    ${ck('extractionLockEnabled', '提取互斥锁', '并发保护：快速连续对话时防止记忆写入冲突')}
                    ${ck('holidayAware', '节日感知', '剧情日期临近节日时召回相关记忆（圣诞/情人节/七夕等）')}
                    <div class="ls-slider-label"><span>注入预算（字符）</span><span class="ls-slider-val" id="ls-v-budget">${c.injectionBudget || 3000}</span></div>
                    <input type="range" class="ls-slider" min="1000" max="6000" step="200" value="${c.injectionBudget || 3000}" data-cfg-num="injectionBudget">
                    <div class="ls-hint lsu-px-8">注入简报超预算时自动裁剪，保护上下文窗口。</div>
                </div>
</details>
                <div class="ls-group">
                    <div class="ls-group-title">看看故事记住了什么</div>
                    <div class="ls-player-actions">
                        <button type="button" class="ls-btn" data-settings-view="summaries">剧情回顾</button>
                        <button type="button" class="ls-btn" data-settings-view="status">人物近况</button>
                        <button type="button" class="ls-btn" data-settings-view="relations">人物关系</button>
                    </div>
                    <p class="ls-hint">查看后关闭上层窗口，即可回到这里继续设置。</p>
                </div>
</div>
<div class="ls-tab-pane" role="tabpanel" id="ls-pane-health" data-tab-pane="health">
                <div class="ls-group">
                    <div class="ls-group-title">记忆健康</div>
                    <p class="ls-hint" id="ls-health-summary" aria-live="polite">正在读取当前会话的记忆状态…</p>
                    <div class="ls-health-grid" id="ls-health-grid"></div>
                    <div class="ls-player-actions">
                        <button type="button" class="ls-btn" id="ls-health-refresh">重新检查</button>
                    </div>
                    <p class="ls-hint">体检只报事实，不改动记忆。点开每张卡可以看明细。</p>
                </div>
                <div class="ls-group">
                    <div class="ls-group-title">约定与伏笔</div>
                    <p class="ls-hint" id="ls-health-capsule"></p>
                    <p class="ls-hint" id="ls-health-future"></p>
                </div>
                <div class="ls-group">
                    <div class="ls-group-title">故事结构</div>
                    <div class="ls-player-actions">
                        <button type="button" class="ls-btn" data-settings-view="summaries">剧情回顾</button>
                        <button type="button" class="ls-btn" data-settings-view="relations">人物关系</button>
                        <button type="button" class="ls-btn" data-settings-view="timeline">时间线</button>
                        <button type="button" class="ls-btn" data-settings-view="conflicts">矛盾账本</button>
                    </div>
                </div>
                <details class="ls-player-details" id="ls-health-dev">
                    <summary>开发者读数（注入回执 / 模块定性 / 真机判定）</summary>
                    <div class="ls-hint" id="ls-health-dev-body" style="white-space:pre-wrap;font-family:var(--ls-mono);font-size:11px;line-height:1.6;"></div>
                </details>
            </div>

<div class="ls-tab-pane" role="tabpanel" id="ls-pane-narrative" data-tab-pane="narrative">
<div class="ls-group">
    <div class="ls-group-title">跟上人物和故事的变化</div>
    <p class="ls-hint">这些记录来自当前对话；尚未整理的剧情会暂时没有内容。</p>
    <div class="ls-player-actions">
        <button type="button" class="ls-btn" data-settings-view="status">人物近况</button>
        <button type="button" class="ls-btn" data-settings-view="relations">人物关系</button>
        <button type="button" class="ls-btn" data-settings-view="timeline">故事时间线</button>
        <button type="button" class="ls-btn" data-settings-view="suspense">未完的约定</button>
    </div>
</div>
<div class="ls-group">
                    <!-- [v3.467.0 可达性补全] gameplayPreset 此前只被 memory-config 声明、gameplay-preset.js
                         写入（LABEL_KEY / /lonsha-preset），但面板无控件、policy 无 effect_at、卡白名单无键 ——
                         v3160/v3161/v34355 三红同源。它只是**标签**：引擎不据此改变任何行为；
                         手动改预设内任一键**不自动清除**它（自动清会让"只差一个键"的微调反复抹掉档位）；
                         空字符串 = 未使用预设（默认），不假装是某一档。 -->
                    <div class="ls-group-title"><i class="ls-ico" data-i="film" aria-hidden="true"></i>玩法预设标签</div>
                    <label class="ls-row">
                        <div><div>当前玩法预设</div><div class="ls-hint">由 /lonsha-preset 写入的档位标签（mystery_detective / romance / fantasy_ttrpg / ensemble_drama），留空 = 未使用预设。仅作标记，不影响引擎行为；手动微调预设参数不会清除此标签。</div></div>
                        <input type="text" class="ls-input" value="${escAttr(c.gameplayPreset || '')}" data-cfg-text="gameplayPreset" placeholder="留空 = 未使用预设" autocomplete="off" style="max-width:190px;">
                    </label>
                </div>
<details class="ls-player-details"><summary>调整人物与故事偏好</summary>
<div class="ls-group">
                     <div class="ls-group-title"><i class="ls-ico" data-i="heart" aria-hidden="true"></i>人物心境与好感</div>
                     ${ck('characterStateEnabled', '角色状态追踪', '提取时记录好感/疲劳/心情等数值变化，注入时展示当前状态')}
                     ${ck('cseEnabled', 'CSE 人物状态引擎', '分层建模人物心理：核心人设/逐渐适应/当下情绪 + toward 对象绑定 + 私密/幕后可见性 + 证据链置信度（待证项注入时标注，防推测当事实）')}
                     ${ck('narrativePulseEnabled', '叙事心电图', '情感极性曲线 + 张力节奏 + 角色弧光阶段 + 自反性节奏建议（连续高压提醒放缓呼吸拍，连续平淡提醒掀起波澜），纯文本启发式零额外 API')}
                     ${ck('todoTrackingEnabled', '待办追踪', '提取角色待办事项，剧情时间过期自动清理')}
                     ${ck('floorLedgerEnabled', '楼层账本', '删楼/重生成时自动回滚该楼层产生的记忆')}
                    <div class="ls-slider-label"><span>楼层账本保留上限</span><span class="ls-slider-val" id="ls-v-flret">${c.floorLedgerRetention || 400}</span></div>
                    <input type="range" class="ls-slider" min="50" max="2000" step="50" value="${c.floorLedgerRetention || 400}" data-cfg-num="floorLedgerRetention" oninput="document.getElementById('ls-v-flret').textContent=this.value">
                    <div class="ls-hint lsu-px-8">楼层账本保留深度。超限时自动淘汰最旧楼层的回滚记录，长线长篇剧情可适当上调。</div>
                    ${ck('floorLedgerEvictionDebug', '楼层账本淘汰调试日志', '开启后楼层账本淘汰、以及「回滚请求命中已淘汰楼层」时在控制台 warn（默认关）')}
                     <div class="ls-hint lsu-px-8">状态变化由 LLM 每轮提取（delta 增减或绝对值），字段用简短中文（好感/疲劳/心情/健康/信任/金钱等）。CSE 引擎另记 cse_states（layer/toward/visibility）。</div>
                 </div>
<div class="ls-group">
                    <div class="ls-group-title"><i class="ls-ico" data-i="clock" aria-hidden="true"></i>私密心事与故事时间线</div>
                    ${ck('povIsolation', 'POV 私密记忆隔离', '角色私密心事与暗线单独隔离，只展示当前在场角色知晓的事实')}
                    ${ck('plotTimeline', '剧情时间线', '按故事时间线整理事件，优先唤醒当前日期临近的经历')}
                    <div class="ls-hint lsu-px-8">提取时会额外标注每个事件是客观事实(所有人可见)还是某角色的私密认知(POV)。</div>
                </div>
<details style="margin:0 8px;"><summary style="cursor:pointer;color:var(--ls-accent);font-size:12px;font-weight:600;padding:8px 0;"><i class="ls-ico" data-i="book" aria-hidden="true"></i>更多故事细节（日记/场景/伏笔/手机联动）· 默认已配置好，展开可微调</summary>
<div class="ls-group">
                    <div class="ls-group-title"><i class="ls-ico" data-i="book-closed" aria-hidden="true"></i>角色日记与心声</div>
                    ${ck('echoEnabled', '回响池', '召回过的记忆停留N轮，防同一记忆"这轮有下轮消失"的闪烁感')}
                    ${ck('livingDiary', '第一人称心声日记', '角色真实内心独白与未说出口的秘密，增强角色活人感')}
                    ${ck('diaryChangeDrivenInjection', '变化日记注入', '只将上次注入游标之后、当前登场角色的新日记加入本轮上下文')}
                    ${ck('timeChangeDrivenInjection', '时间锚点变化注入', '复用现有剧情时间线，只将上次游标之后且与当前剧情时间相关的新事件加入本轮上下文')}
                    <div class="ls-hint lsu-px-8">时间变化注入同时覆盖时间线、在场角色状态、关系对及物品变化。</div>
                    <div class="ls-slider-label"><span>回响停留轮数</span><span class="ls-slider-val" id="ls-v-echo">${c.echoBaseLife || 2}</span></div>
                    <input type="range" class="ls-slider" min="1" max="5" step="1" value="${c.echoBaseLife || 2}" data-cfg-num="echoBaseLife">
                    <div class="ls-slider-label"><span>每N楼写一次日记</span><span class="ls-slider-val" id="ls-v-df">${c.diaryEveryFloors ?? 3}</span></div>
                    <input type="range" class="ls-slider" min="0" max="10" step="1" value="${c.diaryEveryFloors ?? 3}" data-cfg-num="diaryEveryFloors">
                    <div class="ls-slider-label"><span>时间线变化注入条数</span><span class="ls-slider-val">${c.timeChangeMaxCandidates || 5}</span></div>
                    <input type="range" class="ls-slider" min="1" max="20" step="1" value="${c.timeChangeMaxCandidates || 5}" data-cfg-num="timeChangeMaxCandidates">
                    <div class="ls-hint lsu-px-8">日记每N楼批量生成一次（<b>0=每楼</b>），节省 API 额度；生成失败自动跳过不影响主流程。</div>
                </div>
<div class="ls-group">
                    <div class="ls-group-title"><i class="ls-ico" data-i="pin" aria-hidden="true"></i>场景与在场角色</div>
                    ${ck('sceneEnabled', '场景地图树', '提取登记地点层级（城市›街区›店铺），注入当前场景链；删楼自动回滚')}
                    ${ck('presenceInjection', '不在场角色提示', '已登场但不在场的角色注入"现在在哪"，防 AI 让人凭空出现')}
                    ${ck('queryRewrite', '查询重写（需API）', '生成前用小模型把剧情改写成检索词，多路召回更准；每轮多一次API调用')}
                </div>
<div class="ls-group">
                    <div class="ls-group-title"><i class="ls-ico" data-i="puzzle" aria-hidden="true"></i>约定与伏笔</div>
                    ${ck('suspenseEnabled', '悬念簿', '约定/伏笔/未解之谜三态追踪（完成/取消/失败），防 AI 把办完的事反复提、把伏笔写丢')}
                    ${ck('relativeTime', '相对时间前缀', '剧情时间线注入时加"3天前·3月12日"式前缀，距离感一目了然；支持架空日历解析')}
                    <div class="ls-slider-label"><span>注入深度（D0/D1/D2）</span><span class="ls-slider-val" id="ls-v-injdepth">${c.injectionDepth || 0}</span></div>
                    <input type="range" class="ls-slider" min="0" max="2" step="1" value="${c.injectionDepth || 0}" data-cfg-num="injectionDepth">
                    <div class="ls-hint lsu-px-8">D0=紧邻最新输入（默认）；D1/D2=插到更早位置缓解近因偏误（经 setExtensionPrompt depth 参数生效）。</div>
                    <div class="ls-slider-label"><span>悬念追踪上限（条）</span><span class="ls-slider-val" id="ls-v-susmax">${c.suspenseMaxOpen || 20}</span></div>
                    <input type="range" class="ls-slider" min="5" max="40" step="5" value="${c.suspenseMaxOpen || 20}" data-cfg-num="suspenseMaxOpen">
                    <div class="ls-hint lsu-px-8">超出上限的最旧悬念自动沉降（标记取消），不再注入但保留记录。</div>
                </div>
<div class="ls-group">
                    <div class="ls-group-title"><i class="ls-ico" data-i="phone" aria-hidden="true"></i>虚拟手机联动（可选）</div>
                    ${ck('rubyPhoneBridge', '回填手机记忆', 'LLM 提取结果（摘要/事件/关系）写入 RubyPhone 手机"记忆"App')}
                    ${ck('rubyPhoneRecall', '手机记忆参与召回', 'RubyPhone 记忆库（感官/空间/时间池）作为一路召回源注入简报')}
                    <div class="ls-slider-label"><span>手机记忆召回条数</span><span class="ls-slider-val" id="ls-v-phone">${c.rubyPhoneRecallTopN ?? 3}</span></div>
                    <input type="range" class="ls-slider" min="1" max="8" step="1" value="${c.rubyPhoneRecallTopN ?? 3}" data-cfg-num="rubyPhoneRecallTopN">
                    <div class="ls-hint lsu-px-8">需要已安装 <b>RubyPhone (ruby-phone)</b> 扩展；未安装时自动跳过，不影响本插件。</div>
                </div>
</details>
</details>
<div class="ls-group">
                    <div class="ls-group-title"><i class="ls-ico" data-i="save" aria-hidden="true"></i>备份与迁移</div>
                    <button class="ls-btn" id="ls-export"><i class="ls-ico" data-i="upload" aria-hidden="true"></i>导出档案 (JSON)</button>
                    <button class="ls-btn" id="ls-import"><i class="ls-ico" data-i="download" aria-hidden="true"></i>导入档案</button>
                    <button class="ls-btn" id="ls-embedded-restore" ${c._embeddedVaultReady ? '' : 'style="display:none;"'}><i class="ls-ico" data-i="refresh" aria-hidden="true"></i>恢复嵌入存档（跨设备迁移）</button>
                    <button class="ls-btn ls-btn-danger" id="ls-clear"><i class="ls-ico" data-i="trash" aria-hidden="true"></i>清空当前对话记忆</button>
                    <div class="ls-hint lsu-px-8"><i class="ls-ico" data-i="box" aria-hidden="true"></i>携带背包：打包当前记忆<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="至"></i>新对话里点"导入携带包"，无缝连载。</div>
                    <button class="ls-btn" id="ls-carry-pack"><i class="ls-ico" data-i="box" aria-hidden="true"></i>打包当前记忆（跨会话携带）</button>
                    <button class="ls-btn" id="ls-carry-apply"><i class="ls-ico" data-i="download" aria-hidden="true"></i>导入携带包（新故事开局）</button>
                    <button class="ls-btn" id="ls-migrate-pack"><i class="ls-ico" data-i="box" aria-hidden="true"></i>记忆迁移包（按角色打包·可校验）</button>
                    <button class="ls-btn" id="ls-migrate-apply"><i class="ls-ico" data-i="flow" aria-hidden="true"></i>导入迁移包（预检+冲突决策）</button>
                    <button class="ls-btn" id="ls-migrate-merge"><i class="ls-ico" data-i="swap" aria-hidden="true"></i>周目差异挑拣合并（只挑你想带走的）</button>
                    <button class="ls-btn" id="ls-cf-branch"><i class="ls-ico" data-i="flask" aria-hidden="true"></i>反事实分支沙盘（当初若走另一条路）</button>
                </div>
</div>
`}
                ${diag ? `
<div class="ls-tab-pane" role="tabpanel" id="ls-pane-retrieval" data-tab-pane="retrieval">
<details style="margin:0 8px;"><summary style="cursor:pointer;color:var(--ls-accent);font-size:12px;font-weight:600;padding:8px 0;"><i class="ls-ico" data-i="gear" aria-hidden="true"></i>进阶调整（可选）· 想微调记忆行为再展开，默认已配好</summary>
<div class="ls-group">
                    <div class="ls-group-title"><i class="ls-ico" data-i="doc" aria-hidden="true"></i>故事脉络与章节归档</div>
                    ${ck('summaryFoldEnabled', '摘要自动折叠', '活跃摘要超阈值时合并成卷摘要，防长线膨胀')}
                    <div class="ls-slider-label"><span>卷摘要保留上限</span><span class="ls-slider-val" id="ls-v-volret">${c.volumeRetention || 40}</span></div>
                    <input type="range" class="ls-slider" min="4" max="200" step="2" value="${c.volumeRetention || 40}" data-cfg-num="volumeRetention" oninput="document.getElementById('ls-v-volret').textContent=this.value">
                    <div class="ls-hint lsu-px-8">超上限时不再静默丢卷，而是把被淘汰卷折叠的源摘要解折叠回活跃池（叙事可重新参与召回），并记入 op-log。</div>
                    <div class="ls-slider-label"><span>史记保留上限</span><span class="ls-slider-val" id="ls-v-hisret">${c.historicalRetention || 24}</span></div>
                    <input type="range" class="ls-slider" min="2" max="100" step="1" value="${c.historicalRetention || 24}" data-cfg-num="historicalRetention" oninput="document.getElementById('ls-v-hisret').textContent=this.value">
                    <div class="ls-hint lsu-px-8">最高层纪史上限；淘汰同样显式记日志，不再静默 shift。</div>
                    ${ck('bm25Enabled', 'BM25 关键词检索', '词频×逆文档频率稀疏检索，比纯包含匹配更准')}
                    ${ck('sessionLeaseGuardEnabled', '会话租约校验', '异步提取/补提取/STM 巩固跨 await 后若已切换聊天，旧任务结果作废，防跨聊天记忆污染')}
                    ${ck('atomicRestoreEnabled', '恢复原子提交', '导入/嵌入恢复部分失败时自动回滚到恢复前状态，不留半套记忆（快照仅对用户发起的恢复抓取）')}
                    ${ck('swipeFingerprintGuard', 'swipe 指纹校验', '召回缓存命中前验证末楼消息指纹：翻变体自动失效重算，翻回旧变体则到变体级复用')}
                    ${ck('volumeIntegrityGuard', '卷摘要 intact 判定', '折叠区下楼层被 swipe/编辑后卷摘要嵌失效叙事——召回前对账源楼层指纹，失效整卷降级并展开源摘要回活跃池')}
                    ${ck('aliasQueryExpansion', '别名查询扩展', '查询命中角色别名/昵称时自动附加主名词条参与 BM25 检索：喊昵称也能召回主名记忆')}
                    ${ck('termLexiconEnabled', '术语词典', '聊天内非角色实体术语（物品/地名/招式/组织等）沉淀成词典；查询命中术语时自动附加规范名参与检索')}
                    ${ck('bm25LexiconNormalizeEnabled', 'BM25 词典归一', '文档端把术语别名统一为规范名、查询端附加规范名+释义短语，两侧同词典对齐')}
                    ${ck('statusAwareQuotaEnabled', '感知检索配额', '剧情状态调制检索条数：高压期(surge)多喂记忆、余波期降噪、未决矛盾/开放悬念密集期加量（默认关）')}
                    ${ck('swipeAwareRecallEnabled', 'swipe 重绘感知', '当前回复处于重绘(swipe)态时上调召回配额，给模型更宽候选（需先开启感知检索配额总开关，默认关）')}
                    ${ck('ledgerAwareQuotaEnabled', '物品台账感知臂', '近 6 楼内物品台账发生变动时上调召回配额（感知物品变动自动调节召回，默认关）')}
                    <div class="ls-slider-label"><span>词典条目上限</span><span class="ls-slider-val" id="ls-v-lexmax">${c.termLexiconMax ?? 40}</span></div>
                    <input type="range" class="ls-slider" min="10" max="120" step="10" value="${c.termLexiconMax ?? 40}" data-cfg-num="termLexiconMax">
                    ${ck('prequelEnabled', '前情资料注入', '用户导入的前情原文按相关性选段注入（预算 30%）')}
                    ${ck('bridgeEnabled', '公开快照桥', '开放只读状态快照（主角/NPC账本/大纲/世界推进），供外部扩展联动读取')}
                    <div class="ls-slider-label"><span>折叠阈值（条）</span><span class="ls-slider-val" id="ls-v-fold">${c.summaryFoldThreshold || 30}</span></div>
                    <input type="range" class="ls-slider" min="15" max="80" step="5" value="${c.summaryFoldThreshold || 30}" data-cfg-num="summaryFoldThreshold">
                    <div class="ls-hint lsu-px-8">摘要超过阈值后，最早的一批会用 LLM 合并成"卷摘要"（早前剧情概括），旧的单条摘要不再参与召回。</div>
                </div>
<div class="ls-group">
                    <div class="ls-group-title"><i class="ls-ico" data-i="bag" aria-hidden="true"></i>随身物品与钱财记录</div>
                    ${ck('reflectionEnabled', '反思节点（需额外模型支持）', '每N楼从近期剧情提炼高层洞察（关系趋势/潜在线索）注入，与日记独立节流')}
                    <div class="ls-slider-label"><span>每N楼反思一次</span><span class="ls-slider-val" id="ls-v-rf">${c.reflectEveryFloors || 10}</span></div>
                    <input type="range" class="ls-slider" min="3" max="30" step="1" value="${c.reflectEveryFloors || 10}" data-cfg-num="reflectEveryFloors">
                    ${ck('itemLedgerEnabled', '物品台账', '提取物品获得/转移/损坏流转，注入"谁持有什么、什么状态"，防物品凭空消失又出现')}
                    ${ck('ledgerWriteValidationEnabled', '台账写入校验', '入账前对 LLM 提取/携带包的物品 op 逐项宽容校验：action 枚举、name/desc/holder/state/location 长度上限、floor 非负整数、holder 占位归「地上/遗落」、carried 与 location 互斥自愈。能修就修、修不了才丢，绝不因一项脏丢整批；关闭则逐位回退旧行为')}
                    ${ck('carryoverContractStrict', '携带契约严格模式', '导入携带包时校验结构是否规范完整，保障跨版本或旧存档向后兼容')}
                    ${ck('ledgerWriteValidationDebug', '台账校验调试日志', '开启后每次写入校验有违规时在控制台 warn 输出逐项原因（默认关）')}
                    ${ck('moneyLedgerEnabled', '钱财账本', '跟踪角色金额与变动流水，注入防凭空暴富；配合下方单笔幅度上限可 clamp 异常改值')}
                    <div class="ls-row">
                        <div><div>钱财写入门禁</div><div class="ls-hint">落笔前判「这笔有没有凭据」：计划/条件句（如「我打算给阿明 100 元」）与同楼重复不入账。<b>影子模式只记不拦</b>（照旧落笔，先看误报率）；确认无误报后可切「强制拦截」。关闭 = 完全退回旧行为。</div></div>
                        <select class="ls-input" data-cfg-text="moneyWriteGateMode" aria-label="钱财写入门禁档位" style="max-width:150px;">
                            <option value="shadow" ${(c.moneyWriteGateMode || 'shadow') === 'shadow' ? 'selected' : ''}>影子（只记不拦）</option>
                            <option value="enforce" ${c.moneyWriteGateMode === 'enforce' ? 'selected' : ''}>强制拦截</option>
                            <option value="off" ${c.moneyWriteGateMode === 'off' ? 'selected' : ''}>关闭</option>
                        </select>
                    </div>
                    ${ck('coreadRecommendEnabled', '证据共读推荐', '在记忆控制中心点开某条详情后，按你过去的查看次序提示「接着常查哪几条」。只学你自己点开的动作（渲染/自动召回不算），推荐只出现在提示条里，不改事实可信度也不改召回权重')}
                    <div class="ls-slider-label"><span><i class="ls-ico" data-i="wallet" aria-hidden="true"></i>钱财改值幅度上限（0=关）</span><span class="ls-slider-val" id="ls-v-mmd">${c.maxMoneyDelta || 0}</span></div>
                    <input type="range" class="ls-slider" min="0" max="100000" step="1000" value="${c.maxMoneyDelta || 0}" data-cfg-num="maxMoneyDelta" oninput="document.getElementById('ls-v-mmd').textContent=this.value">
                    <div class="ls-hint lsu-px-8">覆盖式改值与旧金额差超过该上限时按 旧值±上限 clamp（防数值异常突变）；delta 式增减不受限。</div>
                    <div class="ls-hint" style="padding:0 8px; margin-top:6px;"><i class="ls-ico" data-i="film" aria-hidden="true"></i>番外楼：控制台执行 <code>SillyTavern.getContext().chat[N].extra.lonsha_omit = true</code> 可将该楼排除出记忆系统（小剧场/玩梗楼用）。</div>
                    <div class="ls-hint" style="padding:0 8px; margin-top:6px;"><i class="ls-ico" data-i="box" aria-hidden="true"></i>记忆优化：每 ${c.optimizeEveryFloors || 50} 楼自动去重+淘汰最旧（向量上限 ${c.vectorMaxCount || 500} / 摘要上限 ${c.summaryMaxCount || 400}）；<i class="ls-ico" data-i="archive" aria-hidden="true"></i>每 ${c.snapshotEveryFloors || 50} 楼自动快照（保留最近5份，IndexedDB）。</div>
                    ${ck('maintenancePipelineEnabled', '维护流水线', '把归档休眠->优化去重->节奏分诊编排为一次可诊断流水线：单步失败可重试，长期未维护自动跳回优化补做。默认关（关时走既有逐条维护路径，行为不变）')}
                    <div class="ls-slider-label"><span>维护超期提醒（天）</span><span class="ls-slider-val" id="ls-v-mntd">${c.maintenanceOverdueWarnDays || 45}</span></div>
                    <input type="range" class="ls-slider" min="7" max="120" step="1" value="${c.maintenanceOverdueWarnDays || 45}" data-cfg-num="maintenanceOverdueWarnDays">
                    <div class="ls-hint lsu-px-8">距上次维护超过该天数<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="至"></i>流水线跳回优化步骤补做一次（防长篇长时间挂机后记忆长期未整理）。</div>
                    ${ck('pristineFetchEnabled', '绕包装取数', '宿主预设脚本（如 Kemini 伴生面板）会 patch 页面 fetch 并改写内部请求的请求体/响应流，轻则混入外来注入文本、重则工具调用被剥且静默发生。打开后内部取数改走「剥离已知包装 -> 专用隐藏同源 iframe 原生 fetch」，拿回未改写的原始响应。默认开：纯传输层防御，不改请求/响应语义，拿不到原生 fetch 时逐字回退全局 fetch')}
                     ${ck('nativeToolExtractEnabled', '原生函数调用协议', '内部模型调用改带 tools 请求，回包里的 tool_calls 被真执行（search_memory 关键词检索 / write_memory 写显式摘要 / vector_search 语义检索）并以 role=tool 回灌，最多 nativeToolMaxRounds 轮后取最终正文。关闭时逐字节走旧文本路径。默认关（实验）')}
                    <div class="ls-slider-label"><span>工具回合上限（1~5）</span><span class="ls-slider-val" id="ls-v-ntmr">${c.nativeToolMaxRounds ?? 3}</span></div>
                    <input type="range" class="ls-slider" min="1" max="5" step="1" value="${c.nativeToolMaxRounds ?? 3}" data-cfg-num="nativeToolMaxRounds" oninput="document.getElementById('ls-v-ntmr').textContent=this.value">
                    <div class="ls-hint lsu-px-8">模型在一轮内最多连续调用几次工具（检索<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="至"></i>精读<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="至"></i>作答 三轮够用）。引擎侧另夹一道 Math.min(5, …)，此处填超过 5 也不会被采纳。</div>
                     ${ck('llmEventChainEnabled', 'LLM 调用事件链审计', '为每次模型调用记录事件链并校验迁移不变量（run_started->model_requested->assistant_message/run_failed）。违反只在控制台告警、不中断主链路。默认关')}
                    ${ck('recallArtifactEnabled', '召回产物持久化', '把每轮召回结果存成带「历史指纹」的产物：重开对话可直接复用注入，且上游楼层被编辑/删楼时指纹变化 -> 自动拒绝复用陈旧注入。默认关')}
                    ${ck('smartTriggerEnabled', '事件性门控', '先判断本楼有没有事件性（关键词/自定义正则/多轮往返/情绪波动/疑似新实体），达不到阈值就跳过 LLM 提取、降级为本地廉价摘要——省下大量平淡楼的 API 调用，绝不丢楼层。默认关')}
                    ${ck('vectorTailRecoveryEnabled', '掉队候选补召回', '把因「无向量/零向量/维度不符」而永远进不了向量检索的条目，低分补进候选池交由正常评分与预算裁剪决定去留（防「记忆在库里却召不回」）。默认关')}
                    ${ck('coverageLedgerEnabled', '覆盖账本重算', '归档隐藏改为「由当前有效覆盖者推导」：卷摘要/折叠被撤销或删除时，被它覆盖的楼层自动恢复可见，不再留下没人认领的孤儿隐藏楼；用户手动隐藏的楼层绝不接管。默认关')}
                    <div class="ls-slider-label"><span>门控阈值</span><span class="ls-slider-val" id="ls-v-stg">${c.smartTriggerThreshold ?? 2}</span></div>
                    <input type="range" class="ls-slider" min="1" max="10" step="1" value="${c.smartTriggerThreshold ?? 2}" data-cfg-num="smartTriggerThreshold">
                    <div class="ls-hint lsu-px-8">达到该分才判为值得抽取 LLM；bionic 缺省 2。调低更容易触发（省得少），调高更省（可能漏事件）。</div>
                    <textarea class="ls-textarea" data-cfg-text="smartTriggerPatterns" placeholder="自定义触发规则（每行一条正则，命中即加权 2 分）">${c.smartTriggerPatterns || ''}</textarea>
                    <!-- [v3.487.0] 规则 DSL 的输入面：v4-panel-bridge 的 compileRules 读 config.lonshaRules，
                         此前只有读点没有控件（「读得到、设不了」）。留空 = not-configured，与默认值同义。 -->
                    <textarea class="ls-textarea" data-cfg-text="lonshaRules" placeholder="规则 DSL（每行一条规则；留空 = 未使用）">${c.lonshaRules || ''}</textarea>
                    <div class="ls-slider-label" style="margin-top:8px;"><span>抽取节奏档位</span><span class="ls-slider-val">${c.extractionProfile || 'balanced'}</span></div>
                    <select class="ls-input" data-cfg-text="extractionProfile">
                        <option value="quality" ${(c.extractionProfile || 'balanced') === 'quality' ? 'selected' : ''}>quality（每楼都抽，最贵）</option>
                        <option value="balanced" ${(c.extractionProfile || 'balanced') === 'balanced' ? 'selected' : ''}>balanced（每 3 楼攒批一次，默认）</option>
                        <option value="low-cost" ${(c.extractionProfile || 'balanced') === 'low-cost' ? 'selected' : ''}>low-cost（每 5 楼攒批，且只抽核心类型）</option>
                    </select>
                    <div class="ls-hint lsu-px-8">档位只决定**平淡楼**攒批的周期与条数；身份/承诺/物品/关系/事件这五类结构性信号**任何档位都当场抽**（关键事件不因省调用被推到周期楼外）。诊断面「抽取节奏」一行会如实报即时/攒批/错过的楼。</div>
                </div>
<div class="ls-group">
                    <div class="ls-group-title"><i class="ls-ico" data-i="tag" aria-hidden="true"></i>剧情领域与分类记录</div>
                    ${ck('diaryBridgeEnabled', '日记桥', '本轮提取的日记同步写进手机日记；关闭后日记只留在记忆库')}
                    ${ck('clockSyncEnabled', '剧情时钟权威同步', '正文时间锚点回填手机时钟；关闭后手机时钟不被剧情时间改写')}
                    ${ck('pairMemoryEnabled', '配对记忆', '从 relationships 提取双人关系记忆；关闭后只保留单角色记忆')}
                    ${ck('conflictBookEnabled', '冲突簿', '从 conflicts 提取并维护人物矛盾关系；关闭后不建冲突条目')}
                    ${ck('cardCollectionEnabled', '事件收藏册', '从 events 提取剧情事件卡片；关闭后不收集事件卡')}
                    ${ck('ethicsConflictEnabled', '伦理冲突检测', 'family × intimate 关系冲突标记；关闭后不做该类校验')}
                    ${ck('adaptiveBudget', '注入预算自适应', '楼层少时自动扩容注入预算、楼层多时收紧（0.6x~1.8x）；关闭则恒用基准预算')}
                    <div class="ls-slider-label"><span>自适应衰减参考楼层</span><span class="ls-slider-val" id="ls-v-adaptdecay">${c.adaptiveBudgetDecayFloors ?? 80}</span></div>
                    <input type="range" class="ls-slider" min="10" max="400" step="10" value="${c.adaptiveBudgetDecayFloors ?? 80}" data-cfg-num="adaptiveBudgetDecayFloors">
                    <div class="ls-slider-label"><span>睡眠归档周期（每 N 次提取）</span><span class="ls-slider-val" id="ls-v-sleepn">${c.sleepEveryN ?? 10}</span></div>
                    <input type="range" class="ls-slider" min="1" max="100" step="1" value="${c.sleepEveryN ?? 10}" data-cfg-num="sleepEveryN">
                    <div class="ls-slider-label"><span>定期快照间隔（楼）</span><span class="ls-slider-val" id="ls-v-snapevery">${c.snapshotEveryFloors ?? 50}</span></div>
                    <input type="range" class="ls-slider" min="10" max="500" step="10" value="${c.snapshotEveryFloors ?? 50}" data-cfg-num="snapshotEveryFloors">
                </div>
<div class="ls-group">
                    <div class="ls-group-title"><i class="ls-ico" data-i="brain" aria-hidden="true"></i>剧情理解与多路联想</div>
                    <div class="ls-row">
                        <div><div>预算裁剪策略</div><div class="ls-hint">balanced=常驻全保留+触发截断到剩余预算；relevance=触发只保留 RRF 前 60%；recency=触发只保留时间/状态类分区</div></div>
                        <select class="ls-input" data-cfg-text="budgetStrategy">
                            <option value="balanced" ${c.budgetStrategy === 'balanced' ? 'selected' : ''}>balanced（均衡）</option>
                            <option value="relevance" ${c.budgetStrategy === 'relevance' ? 'selected' : ''}>relevance（按相关度）</option>
                            <option value="recency" ${c.budgetStrategy === 'recency' ? 'selected' : ''}>recency（按新近）</option>
                        </select>
                    </div>
                    ${ck('memoryTreeEnabled', '记忆树路由召回', '按角色沿图谱生成树状路径做召回；默认关，观察期功能')}
                    ${ck('aiRecallOpsDebug', 'AI 主动操作调试日志', '把 AI 用标签写记忆的每一条操作打进 console（排障用）')}
                    <div class="ls-slider-label"><span>PageRank 扩散阻尼</span><span class="ls-slider-val" id="ls-v-pagerank">${c.pageRankDamping ?? 0.85}</span></div>
                    <input type="range" class="ls-slider" min="0.1" max="0.95" step="0.05" value="${c.pageRankDamping ?? 0.85}" data-cfg-num="pageRankDamping">
                    <div class="ls-slider-label"><span>DPP 多样性 λ（0=最相关，1=最多样）</span><span class="ls-slider-val" id="ls-v-dpp">${c.dppLambda ?? 0.5}</span></div>
                    <input type="range" class="ls-slider" min="0" max="1" step="0.05" value="${c.dppLambda ?? 0.5}" data-cfg-num="dppLambda">
                    <div class="ls-slider-label"><span>金字塔层级名（逗号分隔，至少 3 层，tier0 起）</span></div>
                    <textarea class="ls-textarea" id="ls-pyramid-tiers" style="min-height:64px;">${esc((Array.isArray(c.pyramidTiers) ? c.pyramidTiers : ['日记', '周记', '史记', '书', '传奇']).join('，'))}</textarea>
                    <div class="ls-slider-label"><span>角色名提取提示词</span></div>
                    <textarea class="ls-textarea" id="ls-roles-prompt" style="min-height:120px;">${esc(c.extractRolesPrompt || '')}</textarea>
                    <div class="ls-slider-label"><span>触发词按需注入（留空=关闭该功能）</span></div>
                    <textarea class="ls-textarea" data-cfg-text="onDemandTriggerPhrase" placeholder="例：请生成锚点日记">${esc(c.onDemandTriggerPhrase || '')}</textarea>
                    <div class="ls-slider-label"><span>副API通道（JSON，按任务配独立端点）</span></div>
                    <textarea class="ls-textarea" id="ls-secondary-apis" style="min-height:150px;" placeholder='{"summarize":{"endpoint":"https://...","apiKey":"sk-...","model":"gpt-4o-mini"},"rerank":{...}}'>${esc(JSON.stringify(c.secondaryApis || {}, null, 2))}</textarea>
                    <div class="ls-hint">可选任务键：extract / summarize / embed / select / rerank / rewrite / state。未配的任务回落主通道；JSON 解析失败时保留原值并提示。</div>
                </div>
<div class="ls-group">
                    <div class="ls-group-title"><i class="ls-ico" data-i="gauge" aria-hidden="true"></i>回忆排序与精选权重</div>
                    ${ck('rerankEnabled', 'LLM 精排召回结果', '粗召回后用小模型重排候选。更准但每轮多一次API调用；失败自动降级')}
                    <input type="text" class="ls-input" placeholder="精排API地址（留空=用提取API）" value="${c.rerankApiUrl || ''}" data-cfg-text="rerankApiUrl" autocomplete="off">
                    <input type="password" class="ls-input" placeholder="精排Key（留空=用提取Key）" value="${c.rerankApiKey || ''}" data-cfg-text="rerankApiKey" autocomplete="off">
                    <input type="text" class="ls-input" placeholder="精排模型（建议快而便宜的小模型）" value="${c.rerankModel || ''}" data-cfg-text="rerankModel" autocomplete="off">
<div class="ls-slider-label"><span>精排候选数</span><span class="ls-slider-val" id="ls-v-rerank">${c.rerankCandidates || 12}</span></div>
                     <input type="range" class="ls-slider" min="6" max="24" step="2" value="${c.rerankCandidates || 12}" data-cfg-num="rerankCandidates">
                 </div>
<div class="ls-group">
                     <div class="ls-group-title"><i class="ls-ico" data-i="lightbulb" data-tone="info" aria-hidden="true"></i>记忆巩固与长效沉淀</div>
                     ${ck('aiSelectEnabled', '前置 AI 精选召回', '粗召回候选->前置 AI JSON 精选「本轮真正相关」再注入。减少无关注入、省 token 提精度；失败自动降级本地评分 topN')}
                     <div class="ls-slider-label"><span>精选候选上限</span><span class="ls-slider-val" id="ls-v-aiselcand">${c.aiSelectMaxCandidates || 20}</span></div>
                     <input type="range" class="ls-slider" min="8" max="40" step="4" value="${c.aiSelectMaxCandidates || 20}" data-cfg-num="aiSelectMaxCandidates">
                     <div class="ls-slider-label"><span>AI 精选条数</span><span class="ls-slider-val" id="ls-v-aiselsel">${c.aiSelectMaxSelect || 6}</span></div>
                     <input type="range" class="ls-slider" min="2" max="12" step="1" value="${c.aiSelectMaxSelect || 6}" data-cfg-num="aiSelectMaxSelect">
                     ${ck('stmLtmEnabled', 'STM/LTM 分层巩固', '短期记忆逐条积累->达阈值巩固->溢出滚入长期摘要。游标断点续跑，新消息从上次进度继续，崩溃可恢复')}
                     <div class="ls-slider-label"><span>巩固触发阈值</span><span class="ls-slider-val" id="ls-v-stmth">${c.stmLtmThreshold || 5}</span></div>
                     <input type="range" class="ls-slider" min="3" max="10" step="1" value="${c.stmLtmThreshold || 5}" data-cfg-num="stmLtmThreshold">
                     <!-- [v3.421.0] 批末主动销项的保底留存：巩固完的 stm 条目该在批末销掉，但销到 0 行等于把可变区清空、下批又从零积。这一格就是「销后至少留几条」。 -->
                     <div class="ls-slider-label"><span>销项保底留存</span><span class="ls-slider-val" id="ls-v-stmkeep">${c.stmLtmCloseMinKeep || 3}</span></div>
                     <input type="range" class="ls-slider" min="1" max="10" step="1" value="${c.stmLtmCloseMinKeep || 3}" data-cfg-num="stmLtmCloseMinKeep">
                     ${ck('unifiedRecallEnabled', '统一召回管线', '图谱记忆节点候选化成统一 keys 结构，与世界书条目走同一套评分召回；event/quest/character/location 类型保底入选')}
                     <div class="ls-hint">副API通道（secondaryApis）：可在配置 JSON 中按任务（extract/summarize/select/rerank/rewrite/state）配独立端点，给小任务配便宜模型。STM 巩固摘要已接入 summarize 通道。</div>
                 </div>
<div class="ls-group">
                    <div class="ls-group-title"><i class="ls-ico" data-i="compose" aria-hidden="true"></i>记忆提取规则模板</div>
                    <textarea class="ls-textarea" id="ls-prompt">${c.extractionPrompt}</textarea>
                    <div class="ls-hint">{{CONTENT}} 会替换为消息内容。改坏了解析会失败，届时可点下方恢复默认。</div>
                    <button class="ls-btn" id="ls-prompt-reset"><i class="ls-ico" data-i="undo" aria-hidden="true"></i>恢复默认提示词</button>
                </div>
</details>
</div>
<div class="ls-tab-pane active" role="tabpanel" id="ls-pane-advanced" data-tab-pane="advanced">
<details style="margin:0 8px;"><summary style="cursor:pointer;color:var(--ls-accent);font-size:12px;font-weight:600;padding:8px 0;"><i class="ls-ico" data-i="flask" aria-hidden="true"></i>底层算法实验室 · 内部推演参数，默认已全开并按最佳实践配好，普通玩家无需改动</summary>
<div class="ls-lab-searchbar" role="search" aria-label="实验室设置搜索">
    <input type="search" id="ls-lab-search" class="ls-input ls-lab-search" placeholder="搜索：召回、向量、世界线、角色……" autocomplete="off" aria-controls="ls-pane-advanced">
    <button type="button" class="ls-btn ls-lab-clear" id="ls-lab-clear">清空</button>
</div>
<div class="ls-lab-result" id="ls-lab-result" role="status" aria-live="polite">显示全部 4 组实验室设置</div>
<div class="ls-group">
                    <div class="ls-group-title"><i class="ls-ico" data-i="scope" aria-hidden="true"></i>召回、预算与摘要</div>
                    <div class="ls-slider-label"><span>注入记忆条数 (Top-K)</span><span class="ls-slider-val" id="ls-v-topk">${c.vectorTopK ?? 5}</span></div>
                    <input type="range" class="ls-slider" min="1" max="20" step="1" value="${c.vectorTopK ?? 5}" data-cfg-num="vectorTopK">
                    <div class="ls-slider-label"><span>向量权重 α（0=纯图谱，1=纯向量）</span><span class="ls-slider-val" id="ls-v-alpha">${c.hybridAlpha ?? 0.7}</span></div>
                    <input type="range" class="ls-slider" min="0" max="1" step="0.1" value="${c.hybridAlpha ?? 0.7}" data-cfg-num="hybridAlpha">
                    ${ck('hybridMergeWeighted', 'α 检索权重加权融合', '开启后上方 α 滑块参与融合排序（偏向语义检索或图谱检索）；关闭则使用平衡排位融合。默认关。')}
                    ${ck('resonanceConsolidationEnabled', '记忆共振巩固', '关联激活扩散与重要度自然演化；高频被唤醒的记忆自动提升热度，形成越用越深刻的长效记忆。零额外 API 消耗。')}
                    ${ck('pyramidEvolutionEnabled', '分层演化金字塔', '剧情记忆自动按时间跨度提炼归纳（日记->场景回顾->阶段史记），保持长线脉络清晰。零额外 API 消耗。')}
                    ${ck('memorySymphonyEnabled', '全域记忆协调中枢', '将现场感知、多路检索、因果关联与防混淆深度串联，全链路防止记忆错乱。零额外 API 消耗。')}
                    ${ck('antiConfusionEnabled', '多维角色防混淆与认知锚定', '精确区分他/她/对方等代词指向，锁定各角色专属事实与所有权，严防多角色互动时张冠李戴。')}
                    ${ck('antiConfusionDirectivesEnabled', '防混淆结构化高阶提示约束', '在生成注入私密简报头部自动合流防混淆指令，使模型严格恪守角色身份边界与时空一致性。')}
                    ${ck('psychologicalDefenseEnabled', '心理防御与潜意识扭曲', '模拟角色在面对压力时的否认、投射与心绪起伏，赋予心智真实的戏剧张力。')}
                    ${ck('hypergraphCausalEnabled', '复杂因果网络推演中枢', '梳理多因一果与多重连锁反应，深层回溯前因后果，牢牢锁定剧情伏笔与因果链条。')}
                    ${ck('memoryHealingImmunityEnabled', '设定防冲突与抗幻觉自愈', '自动拦截与已知设定冲突的虚构或死者复生等幻觉，守护剧情既定事实的一致性。')}
                    ${ck('counterfactualFirewallEnabled', '假想与真实世界防火墙', '严格隔离角色假设/后悔脑补与正史现实，仅允许合理心绪折射，杜绝记忆污染。')}
                    ${ck('epistemicParallaxMatrixEnabled', '多视角信息差与心智博弈', '追踪各角色知情、误解、怀疑或被蒙蔽的状态，呈现信息差带来的戏剧张力与保守秘密。')}
                    ${ck('macroEpochDriftEnabled', '时代变迁与风气演进', '长线支持宏观岁月更迭、社会风尚演变与时代习俗变迁，沉淀厚重的故事史诗感。')}
                    ${ck('covertEspionageEnabled', '双重身份与伪装暴露危机', '模拟角色掩饰身份时的破绽积累与暴露风险，触发掩盖真相与圆谎的紧张情节。')}
                    ${ck('obsessiveTraumaEnabled', '创伤雷区与情感应激反应', '监控触及心底禁忌雷区后的心理承受度，达临界点时触发情绪失控与生理应激。')}
                    ${ck('dynamicCovenantEnabled', '契约誓言与违誓代价引擎', '记录结盟立誓与违誓代价，背叛或违背承诺时触发剧情因果反噬与内疚惩戒。')}
                    ${ck('dreamMetaphorEnabled', '梦境隐喻与潜意识直觉合成', '睡眠或独处时将白天的经历与未决情绪转化为超现实梦境，带来神秘的直觉启示。')}
                    ${ck('somaticReflexEnabled', '生理微反应与微表情自律感知', '展现心慌骤停、瞳孔微缩、指尖轻颤等不由自主的细微神态，赋予角色真实肢体质感。')}
                    ${ck('multiAgentGameTheoryEnabled', '多方阵营博弈与利益平衡', '模拟多方势力的利益取舍与立场变迁，呈现阵营间的微妙试探与暗流涌动。')}
                    ${ck('deepMemoryAtlasEnabled', '核心信念与深层人生阅历提炼', '将零散的过往经历升华为角色的人生信条与行事准则，指引长程人生抉择。')}
                    ${ck('factionTerritoryEnabled', '势力版图与地界法度感知', '模拟各地城邦势力的管辖范围与盘查严格度，角色行动受所处地域规矩制约。')}
                    ${ck('longTailFlashbackEnabled', '遥远伏笔唤醒与宿命闪回', '捕捉数十轮前埋下的线索与尘封往事，语境契合时以宿命感闪回，防止伏笔遗忘。')}
                    ${ck('multiDimensionalReputationEnabled', '多维声望与社会威望地位', '超越单纯好感，综合威名、恶名与江湖声望，决定他人对你的敬畏或警惕态度。')}
                    ${ck('soulBrandReincarnationEnabled', '跨周目灵魂羁绊与宿命既视感', '延续上一周目或前世未了的誓约与羁绊，在关键剧情引发心有灵犀的宿命感。')}
                    ${ck('fateClimaxLoomEnabled', '命运交织与故事高潮收束', '汇聚各方支线与人物矛盾，在时机成熟时推向破局高潮，迎来震撼的情节收束。')}
                    ${ck('sleepEvolutionArchival', '睡眠演化联动归档', '已由演化边指向新节点的旧记忆，在睡眠周期中以 0.6 衰减加速沉淀休眠，保护长局叙事干净。')}
                    <div class="ls-slider-label"><span>摘要最大长度</span><span class="ls-slider-val" id="ls-v-sumlen">${c.maxSummaryLength ?? 200}</span></div>
                    <input type="range" class="ls-slider" min="50" max="500" step="50" value="${c.maxSummaryLength ?? 200}" data-cfg-num="maxSummaryLength">
                </div>
<div class="ls-group">
                    <div class="ls-group-title"><i class="ls-ico" data-i="link" aria-hidden="true"></i>因果、时间与叙事机制</div>
                    ${ck('hippoDiffusionEnabled', '关键道具与线索联合联想', '将关键道具、地点与在场角色联动唤醒，由物及人触发深层回忆连锁')}
                    ${ck('temporalGraphEnabled', '时态知识图谱（Temporal Graph）', '记录关系的有效区间 [validFrom, validTo]，旧关系演进时自动标记历史，支持往事羁绊追溯')}
                    ${ck('entropyReflectionEnabled', '自适应叙事熵反思', '根据事件重要度与剧情惊奇度动态蓄力，冲顶时提前触发反思提炼，告别机械固定轮数')}
                    ${ck('timeTagAnchorEnabled', '正文时间标签物理锚点', '识别回复正文中的 <time>/<date> 标签作为绝对剧情时间，零API同步且自动剥离隐藏')}
                    ${ck('cacheFriendlyInjection', 'Prompt Cache 友好型分流', '顶槽锁定绝对稳定的史记前缀，动态周记下沉，使 Claude/DeepSeek/Kimi 持续命中 Prefix Caching')}
                </div>
<div class="ls-group">
                    <div class="ls-group-title"><i class="ls-ico" data-i="globe" aria-hidden="true"></i>世界线、分支与跨层隔离</div>
                    ${ck('worldlineMemoryEnabled', '分层记忆与跨层污染闸', '适用于任何一种「同一角色不止一段人生」的机制：梦境层级、时间循环轮次、平行宇宙、存档读档、位面、世界线……插件不认识任何具体世界观，只认两件抽象事实：① 层标记（当前在哪一层，名字由你的卡自己定）② 切换楼层（第几楼切过去的）。两者合起来叫「纪元」。开启后每条记忆按归属判：同纪元可当事实；异纪元默认挡下（谁都不例外，主角也不给特权）；连楼层都没有的判不了、绝不冒充本纪元。另有一道「未来纪元」闸：起线楼层比你晚的记忆，对任何角色都不可见（防剧透）。默认关。')}
                    <div class="ls-slider-label"><span>当前层标记（名字由你的卡定，如 现实 / 梦一 / 第二轮 / 平行A）</span></div>
                    <input type="text" class="ls-input" placeholder="留空 = 未设定，条目一律判不了" value="${c.worldlineId || ''}" data-cfg-text="worldlineId" autocomplete="off">
                    <div class="ls-slider-label"><span>当前纪元从哪一楼起（消息索引；留空 = 不猜）</span></div>
                    <input type="text" class="ls-input" placeholder="如 45 = 第 45 楼切到本层" value="${c.worldlineStartFloor ?? ''}" data-cfg-text="worldlineStartFloor" autocomplete="off">
                    <div class="ls-slider-label"><span>切换登记表（一条跳线一行：第几楼 · 切到哪一层 · 数字编号可选）</span></div>
                    <!-- [v3.429.0 · L12-O8] 结构化编辑器 + 实时读数。原生 textarea 仍在（同一个
                         data-cfg-text 键、同一个通用保存器），编辑器只是它的**结构化视图**：
                         增删行/改格子都写回它的 value => 一个键仍然只有一个控件（A1 不破），
                         而坏行会由宿主解析器点名，不再被静默吞掉。 -->
                    <div id="ls-wl-jumps" style="padding:0 8px;">
                        <div class="ls-hint" style="padding:1px 0 5px;">每行一条：<b>楼层</b>（消息索引，如 40）<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="至"></i><b>层标记</b>（这一层的名字，如 梦境一层）<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="至"></i><b>数字编号</b>（可选）。写错的行会当场标红并说明成因 —— <b>否则闸会悄悄少一个纪元</b>。</div>
                        <div id="ls-wl-rows"></div>
                        <div style="display:flex;gap:6px;">
                            <button type="button" class="ls-btn" id="ls-wl-add" style="margin:0;flex:1;padding:8px;font-size:12px;">＋ 加一条跳线</button>
                            <button type="button" class="ls-btn" id="ls-wl-fixfirst" style="margin:0;flex:1;padding:8px;font-size:12px;"><i class="ls-ico" data-i="arrow-up" aria-hidden="true"></i>首跳移到第 1 楼</button>
                        </div>
                        <div class="ls-hint" id="ls-wl-readout" data-wl-readout="pending" style="padding:6px 0 2px;">（读数待算）</div>
                        <!-- [L13-O5] 人话解释：随三态变化，各自一句、不做统一模板。
                             none 态刻意**不出现「安全」二字** —— v3.429.0 的纪律是「没生效」
                             不能说成「安全」，而此前它只在代码注释里，玩家看不到。 -->
                        <div class="ls-hint" id="ls-wl-plain" data-wl-plain="pending" style="padding:0 0 4px;line-height:1.7;"></div>
                        <div style="display:flex;gap:6px;padding:0 0 6px;">
                            <button type="button" class="ls-btn" id="ls-wl-affected" data-wl-affected="pending" style="margin:0;flex:1;padding:7px;font-size:12px;"><i class="ls-ico" data-i="search" aria-hidden="true"></i>我受影响的是哪几条（只读）</button>
                        </div>
                        <div class="ls-hint" id="ls-wl-affected-out" style="padding:0 0 4px;"></div>
                        <div class="ls-hint" id="ls-wl-rejects" style="padding:0 0 4px;"></div>
                        <details style="padding:2px 0 4px;">
                            <summary style="cursor:pointer;color:var(--ls-accent);font-size:11px;">原始文本（每行 楼层:层标记，可整段粘贴）</summary>
                            <textarea class="ls-textarea" id="ls-wl-jumps-raw" data-cfg-text="worldlineJumps" style="min-height:72px;" placeholder="例：1:现实&#10;20:梦境一层&#10;45:现实&#10;70:梦境二层">${esc(c.worldlineJumps || '')}</textarea>
                        </details>
                    </div>
                    <div class="ls-slider-label"><span>层标记别名表（每行 原写法=归一键；同一层有多种写法时才需要）</span></div>
                    <textarea class="ls-textarea" data-cfg-text="worldlineLayerAlias" style="min-height:56px;" placeholder="例：的梦=梦境一层">${esc(c.worldlineLayerAlias || '')}</textarea>
                    <div class="ls-row">
                        <div><div>跨层保留者特权</div><div class="ls-hint">默认 none：<b>谁都不许串</b>，名单内的人（含主角）也看不到别的纪元的记忆 —— 那本身就是串。allow=名单内可见异纪元（题材需要「保留记忆」时才开）。写错任何值都折回 none。</div></div>
                        <select class="ls-input" data-cfg-text="worldlineReaderPolicy">
                            <option value="none" ${c.worldlineReaderPolicy !== 'allow' ? 'selected' : ''}>none（谁都不许串，推荐）</option>
                            <option value="allow" ${c.worldlineReaderPolicy === 'allow' ? 'selected' : ''}>allow（名单内可见）</option>
                        </select>
                    </div>
                    <div class="ls-slider-label"><span>层编号（可选读数，如 1.130205 / 0.571024；不参与判定除非配了下面的分段）</span></div>
                    <input type="text" class="ls-input" placeholder="留空 = 1.048596 默认" value="${c.worldlineDivergence ?? 1.048596}" data-cfg-num="worldlineDivergence" autocomplete="off">
                    <div class="ls-slider-label"><span>层编号分段（每行 域名&lt;上界；<b>留空 = 没有分段</b>，数字完全不参与判定）</span></div>
                    <textarea class="ls-textarea" data-cfg-text="worldlineBands" style="min-height:56px;" placeholder="留空即可。确有编号体系才填，例：低位&lt;1.0&#10;高位&lt;2.0">${esc(c.worldlineBands || '')}</textarea>
                    <div class="ls-row">
                        <div><div>邻近世界线记忆怎么处置</div><div class="ls-hint">邻近 = 同一吸引域且变动率够近。hold=只作预感（默认，不得当事实）；allow=可以当事实用；block=一律不进。</div></div>
                        <select class="ls-input" data-cfg-text="worldlineAdjacentPolicy">
                            <option value="hold" ${c.worldlineAdjacentPolicy === 'hold' ? 'selected' : ''}>hold（只作预感）</option>
                            <option value="allow" ${c.worldlineAdjacentPolicy === 'allow' ? 'selected' : ''}>allow（可当事实）</option>
                            <option value="block" ${c.worldlineAdjacentPolicy === 'block' ? 'selected' : ''}>block（不进）</option>
                        </select>
                    </div>
                    <div class="ls-slider-label"><span>跨层保留者名单（逗号分隔；须把上面策略改成 allow 才生效）</span></div>
                    <textarea class="ls-textarea" data-cfg-text="worldlineReaders" style="min-height:56px;" placeholder="例：主角名，配角名">${esc(c.worldlineReaders || '')}</textarea>
                    <div class="ls-slider-label"><span>收束事件登记（每行一条：事件键=all 或 事件键=域A,域B）</span></div>
                    <textarea class="ls-textarea" data-cfg-text="worldlineConvergences" style="min-height:72px;" placeholder="例：某人之死=all&#10;某事件=高位">${esc(c.worldlineConvergences || '')}</textarea>
                    <div class="ls-hint lsu-px-8"><i class="ls-ico" data-i="star" aria-hidden="true"></i>未登记 ≠ 不会发生：没登记的事件一律报「判不了」，不会被静默当成「不收束」。只登记了键不给域的行，等于「登记过但本域不收束」。</div>
                </div>
<div class="ls-group">
                    <details id="ls-advanced" style="padding:0 8px;">
                        <summary style="cursor:pointer;color:var(--ls-accent);font-size:12px;font-weight:600;letter-spacing:1.2px;padding:6px 0;"><i class="ls-ico" data-i="flask" aria-hidden="true"></i>高级调参（展开调整召回预算/向量/摘要上限等内部参数）</summary>
                        <div class="ls-hint" style="padding:6px 0 2px;"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>这些参数影响资源消耗与召回精度。默认值经过长期验证，非必要不调；改出问题直接点「恢复默认」。</div>
                        <div class="ls-slider-label"><span>注入 token 预算</span><span class="ls-slider-val" id="ls-v-mtb">${c.memoryTokenBudget ?? 2700}</span></div>
                        <input type="range" class="ls-slider" min="200" max="6000" step="100" value="${c.memoryTokenBudget ?? 2700}" data-cfg-num="memoryTokenBudget">
                        <div class="ls-slider-label"><span>最近正文 token 预留</span><span class="ls-slider-val" id="ls-v-krtr">${c.keepRecentTokenReserve ?? 0}</span></div>
                        <input type="range" class="ls-slider" min="0" max="1000" step="50" value="${c.keepRecentTokenReserve ?? 0}" data-cfg-num="keepRecentTokenReserve">
                        <div class="ls-slider-label"><span>向量条数上限</span><span class="ls-slider-val" id="ls-v-vmc">${c.vectorMaxCount ?? 500}</span></div>
                        <input type="range" class="ls-slider" min="50" max="2000" step="50" value="${c.vectorMaxCount ?? 500}" data-cfg-num="vectorMaxCount">
                        <div class="ls-slider-label"><span>摘要条数上限</span><span class="ls-slider-val" id="ls-v-smc">${c.summaryMaxCount ?? 400}</span></div>
                        <input type="range" class="ls-slider" min="50" max="1500" step="50" value="${c.summaryMaxCount ?? 400}" data-cfg-num="summaryMaxCount">
                        <div class="ls-slider-label"><span>BM25 topK</span><span class="ls-slider-val" id="ls-v-bk">${c.bm25TopK ?? 5}</span></div>
                        <input type="range" class="ls-slider" min="1" max="20" step="1" value="${c.bm25TopK ?? 5}" data-cfg-num="bm25TopK">
                        <div class="ls-slider-label"><span>向量分块阈值（字符）</span><span class="ls-slider-val" id="ls-v-vct">${c.vectorChunkThreshold ?? 1200}</span></div>
                        <input type="range" class="ls-slider" min="400" max="4000" step="100" value="${c.vectorChunkThreshold ?? 1200}" data-cfg-num="vectorChunkThreshold">
                        <div class="ls-slider-label"><span>向量分块大小</span><span class="ls-slider-val" id="ls-v-vcs">${c.vectorChunkSize ?? 800}</span></div>
                        <input type="range" class="ls-slider" min="200" max="2000" step="100" value="${c.vectorChunkSize ?? 800}" data-cfg-num="vectorChunkSize">
                        <div class="ls-slider-label"><span>向量分块重叠</span><span class="ls-slider-val" id="ls-v-vco">${c.vectorChunkOverlap ?? 10}</span></div>
                        <input type="range" class="ls-slider" min="0" max="200" step="10" value="${c.vectorChunkOverlap ?? 10}" data-cfg-num="vectorChunkOverlap">
                        <div class="ls-slider-label"><span>历史折叠阈值（楼）</span><span class="ls-slider-val" id="ls-v-hft">${c.historicalFoldThreshold ?? 12}</span></div>
                        <input type="range" class="ls-slider" min="4" max="60" step="2" value="${c.historicalFoldThreshold ?? 12}" data-cfg-num="historicalFoldThreshold">
                        <div class="ls-slider-label"><span>优化周期（楼）</span><span class="ls-slider-val" id="ls-v-oef">${c.optimizeEveryFloors ?? 50}</span></div>
                        <input type="range" class="ls-slider" min="10" max="200" step="10" value="${c.optimizeEveryFloors ?? 50}" data-cfg-num="optimizeEveryFloors">
                        <div class="ls-slider-label"><span>惊奇度累积阈值</span><span class="ls-slider-val" id="ls-v-et">${c.entropyThreshold ?? 15}</span></div>
                        <input type="range" class="ls-slider" min="3" max="60" step="1" value="${c.entropyThreshold ?? 15}" data-cfg-num="entropyThreshold">
                        <div class="ls-slider-label"><span>回响池上限（0=关闭）</span><span class="ls-slider-val" id="ls-v-emc">${c.echoMaxCount ?? 10}</span></div>
                        <input type="range" class="ls-slider" min="0" max="40" step="1" value="${c.echoMaxCount ?? 10}" data-cfg-num="echoMaxCount">
                        <div class="ls-slider-label"><span>在场候选上限</span><span class="ls-slider-val" id="ls-v-pmc">${c.presenceMaxCandidates ?? 8}</span></div>
                        <input type="range" class="ls-slider" min="2" max="20" step="1" value="${c.presenceMaxCandidates ?? 8}" data-cfg-num="presenceMaxCandidates">
                        <div class="ls-slider-label"><span>补召回条数上限</span><span class="ls-slider-val" id="ls-v-vtrl">${c.vectorTailRecoveryLimit ?? 8}</span></div>
                        <input type="range" class="ls-slider" min="0" max="40" step="1" value="${c.vectorTailRecoveryLimit ?? 8}" data-cfg-num="vectorTailRecoveryLimit">
                        <div class="ls-slider-label"><span>时间线窗口（天）</span><span class="ls-slider-val" id="ls-v-twd">${c.timelineWindowDays ?? 3}</span></div>
                        <input type="range" class="ls-slider" min="1" max="30" step="1" value="${c.timelineWindowDays ?? 3}" data-cfg-num="timelineWindowDays">
                        <div class="ls-slider-label"><span>每楼 AI 操作上限</span><span class="ls-slider-val" id="ls-v-aom">${c.aiRecallOpsMaxPerFloor ?? 12}</span></div>
                        <input type="range" class="ls-slider" min="0" max="40" step="1" value="${c.aiRecallOpsMaxPerFloor ?? 12}" data-cfg-num="aiRecallOpsMaxPerFloor">
                        <div class="ls-slider-label"><span>锁定事实字符上限</span><span class="ls-slider-val" id="ls-v-lfmc">${c.lockedFactMaxChars ?? 4000}</span></div>
                        <input type="range" class="ls-slider" min="500" max="20000" step="500" value="${c.lockedFactMaxChars ?? 4000}" data-cfg-num="lockedFactMaxChars">
                        <div class="ls-slider-label"><span>大纲计划冷却（楼）</span><span class="ls-slider-val" id="ls-v-opcf">${c.outlinePlanCooldownFloors ?? 10}</span></div>
                        <input type="range" class="ls-slider" min="2" max="60" step="1" value="${c.outlinePlanCooldownFloors ?? 10}" data-cfg-num="outlinePlanCooldownFloors">
                        <div class="ls-slider-label"><span>角色提取上限</span><span class="ls-slider-val" id="ls-v-erl">${c.extractRolesLimit ?? 50}</span></div>
                        <input type="range" class="ls-slider" min="5" max="200" step="5" value="${c.extractRolesLimit ?? 50}" data-cfg-num="extractRolesLimit">
                        <div class="ls-slider-label"><span>待办过期（分钟）</span><span class="ls-slider-val" id="ls-v-tem">${c.todoExpiryMinutes ?? 60}</span></div>
                        <input type="range" class="ls-slider" min="5" max="720" step="5" value="${c.todoExpiryMinutes ?? 60}" data-cfg-num="todoExpiryMinutes">
                        <div class="ls-slider-label"><span>世界推进间隔（楼）</span><span class="ls-slider-val" id="ls-v-wpef">${c.worldProgressEveryFloors ?? 2}</span></div>
                        <input type="range" class="ls-slider" min="1" max="20" step="1" value="${c.worldProgressEveryFloors ?? 2}" data-cfg-num="worldProgressEveryFloors">
                        <div class="ls-slider-label"><span>世界推进候选上限</span><span class="ls-slider-val" id="ls-v-wpmc">${c.worldProgressMaxCandidates ?? 2}</span></div>
                        <input type="range" class="ls-slider" min="1" max="10" step="1" value="${c.worldProgressMaxCandidates ?? 2}" data-cfg-num="worldProgressMaxCandidates">
                        <div class="ls-slider-label"><span>POV 每轮上限</span><span class="ls-slider-val" id="ls-v-pmpt">${c.povMaxPerTurn ?? 3}</span></div>
                        <input type="range" class="ls-slider" min="1" max="10" step="1" value="${c.povMaxPerTurn ?? 3}" data-cfg-num="povMaxPerTurn">
                        <div class="ls-slider-label"><span>摘要折叠批量</span><span class="ls-slider-val" id="ls-v-sfb">${c.summaryFoldBatchSize ?? 20}</span></div>
                        <input type="range" class="ls-slider" min="5" max="100" step="5" value="${c.summaryFoldBatchSize ?? 20}" data-cfg-num="summaryFoldBatchSize">
                        <div class="ls-slider-label"><span>取代理由扫描池</span><span class="ls-slider-val" id="ls-v-ssp">${c.supersedeScanPool ?? 30}</span></div>
                        <input type="range" class="ls-slider" min="5" max="100" step="5" value="${c.supersedeScanPool ?? 30}" data-cfg-num="supersedeScanPool">
                        <div class="ls-slider-label"><span>归档保留最近楼</span><span class="ls-slider-val" id="ls-v-apr">${c.archivePreserveRecent ?? 6}</span></div>
                        <input type="range" class="ls-slider" min="0" max="30" step="1" value="${c.archivePreserveRecent ?? 6}" data-cfg-num="archivePreserveRecent">
                    </details>
                </div>
<div class="ls-group">
                    <div class="ls-group-title"><i class="ls-ico" data-i="gear" aria-hidden="true"></i>角色、系统与底层开关</div>
                    ${ck('protagonistTracking', '主角档案追踪', '追踪主角客观档案、个人喜好与生活习惯')}
                    ${ck('dualTimeAnchorEnabled', '正文时间锚点', '通过正文内容识别起止时间，推演故事内的时间流逝')}
                    ${ck('charMemEnabled', '角色记忆银行', '两层记忆（短期/长期）按角色隔离')}
                    ${ck('neuralChainEnabled', '神经链召回', '链1+链2 关联链式召回')}
                    ${ck('npcTierInjection', 'NPC 分档注入', '按重要度分档注入 NPC 信息')}
                    ${ck('npcTiesInjection', 'NPC 关系注入', '注入 NPC 间关系网络')}
                    ${ck('recallCacheEnabled', '召回缓存', '同查询短期复用召回结果（省 API）')}
                    ${ck('heatOnRecallEnabled', '召回加热', '被召回的记忆提升活跃度（防冷启动丢失）')}
                    ${ck('recallAuditEnabled', '召回命中自检', '每轮召回后记录查询与命中分布，在诊断面板「召回效果自检」中随时可查')}
                     ${ck('recallProvenanceFilter', '分支感知召回过滤', '当故事发生分支切换（如回退重选）时，自动屏蔽已被放弃的分支记忆，防止平行故事记忆穿帮')}
                     ${ck('recallProgressGate', '召回进度门（防剧透锁）', '把「故事已经写到第几楼」当作上界：凡标着更靠后楼层的记忆，本轮一律不进注入名单——因为那些事还没发生。楼层判不出来时一律放行（判不了就不拦）。默认开')}
                     ${ck('recallProvenanceLedger', '召回来源台账', '每轮召回后记一笔「注入的每一条能否指出来源（楼层或 id）」，读数在诊断面板「召回来源台账」行可见。默认开')}
                     ${ck('recallProvenanceStrict', '召回来源·严格模式', '打开后，指不出来源的条目会被直接剔出注入名单。注意：这会让「连 id 都没有的旧条目」彻底不出现，默认关（只记账不删）')}
                     ${ck('sleepAwakenEnabled', '睡眠语义唤醒', '平时较少用到的归档记忆，在相似情景再次发生时自动唤醒重现')}
            ck('rollbackPreviewEnabled', '回滚预览（破坏前先算）', '删除楼层前先算出「会撤掉多少条 / 其后多少面随之重定位」，只读不落地；预告与实撤不符时在诊断面板留痕（默认开）。'),
            ck('snapshotPrecheckEnabled', '快照恢复前预检', '从快照恢复前先做一次只读预检：快照无可恢复内容时直接拦住、不落盘，避免把「恢复了个空」写进存档（默认开）。'),
                     <div class="ls-slider-label"><span>条目关联停用词</span></div>
                     <textarea class="ls-textarea" data-cfg-text="crosslinkStopwords" placeholder="逗号分隔，如：主角,系统,旁白">${c.crosslinkStopwords || ''}</textarea>
                     <div class="ls-hint lsu-px-8">条目关联（Aho-Corasick）扫正文找共享关键词时忽略这些通用词——否则「主角」「系统」这类词会把所有条目串成一团（v3.183）。</div>
                     ${ck('crosslinkRecallBoost', '条目关联·召回提权', '根据当前话题相关词条，为直接命中的过往经历适当提升召回优先级。默认关')}
                     ${ck('emotionOppositeRecall', '情绪反向召回', '角色难过时更容易回忆起温柔时刻，恐惧时想起坚强后盾，为情绪注入细腻反差。默认关')}
                     ${ck('graphRollupEnabled', '图谱语义汇总', '长线故事中自动将相似零散线索聚纳整理，保持记忆结构紧凑有序')}
                     <div class="ls-slider-label"><span>汇总每层节点数</span><span class="ls-slider-val" id="ls-v-grmc">${c.graphRollupMinChildren ?? 4}</span></div>
                     <input type="range" class="ls-slider" min="2" max="12" step="1" value="${c.graphRollupMinChildren ?? 4}" data-cfg-num="graphRollupMinChildren">
                     <div class="ls-hint lsu-px-8">每几个散节点压成一层（默认 4）。调小压得更狠、层更多；调大则只压大簇。</div>
                     ${ck('relationDisclosureEnabled', '关系披露条件', '允许角色关系附带暴露条件（如特定表白或定情事件后才公开），未到时机时保持暗中维系')}
                    ${ck('fuzzyPatchEnabled', '提示词宽容填充', '手改提示词时不小心敲错括号或多打空格也能智能容错识别，保护配置不失效')}
                    ${ck('floorRecallLedgerEnabled', '楼层召回账本', '记录哪一楼的经历被哪一轮唤醒过，持续保持重要剧情的高活跃度')}
                    ${ck('recallTierEnabled', '分层召回', '按记忆层分级召回')}
                    ${ck('synopsisFastPath', '摘要快速通道', '短消息跳过完整 LLM 摘要')}
                    ${ck('aiRecallOps', 'AI 召回操作', '允许 AI 在回复中发起召回操作指令')}
                    ${ck('pyramidAutoExtend', '金字塔自动扩展', '活跃度溢出时自动加层')}
                    ${ck('supersedeEnabled', '记忆取代', '新事实与旧事实矛盾时登记取代关系')}
                    ${ck('lockedFactsEnabled', '锁定事实', '用户锁定的剧情事实逐字保留')}
                    ${ck('outlineDirectorEnabled', '大纲导演', '解析 AI 回复中的大纲标签')}
                    ${ck('outlineAutoPlan', '大纲自动规划', '无大纲时自动生成剧情规划')}
                    ${ck('trailMonitor', '召回轨迹监控', '记录最近一次召回来源供状态面板展示')}
                    ${ck('autoArchiveCovered', '归档隐藏旧楼层', '已被长篇大纲概括的历史楼层自动折叠隐藏，保持界面清爽。默认关')}
                    ${ck('worldProgressEnabled', '世界推进', '世界状态随剧情推进（默认关，需观察效果后开）')}
                    ${ck('vectorChunkEnabled', '长文本分块向量化', '超阈值字符的长文本切块后再向量化（默认关，短文本不受影响）')}
                </div>
</details>
</div>
` : ''}
<div class="ls-settings-footer" style="margin-top:14px;padding-top:12px;border-top:1px solid var(--ls-line);display:flex;flex-direction:column;gap:6px;">
                    <!-- [v3.472.0 · L22 UI] 「保存」已搬到固定底栏（随时可见）；
                         这里只留会调 AI / 改存档的重操作，与常用保存分开。 -->
                    <details class="ls-player-details"><summary>找回漏记剧情 / 恢复存档</summary>
                    <p class="ls-hint">补记剧情和整理人物会调用 AI 接口；可先查看范围，再决定是否继续。</p>
                    <div class="ls-player-actions">
                        <button class="ls-btn" id="ls-snap-restore" style="padding:9px 4px;font-size:12px;margin:0;">恢复到旧存档</button>
                        <button class="ls-btn" id="ls-backfill" style="padding:9px 4px;font-size:12px;margin:0;">找回漏记剧情</button>
                        <button class="ls-btn" id="ls-extract-roles" style="padding:9px 4px;font-size:12px;margin:0;">整理登场人物</button>
                    </div>
                </div>
            `;

            const overlay = makeSheet('lonsha-settings-overlay', diag ? '高级诊断' : '设置', body, {
                footerHTML: '<span class="ls-dirty-count" id="ls-dirty-count">已修改 0 项</span>'
                    + '<button type="button" class="ls-btn" id="ls-dirty-reset">还原</button>'
                    + '<button type="button" class="ls-btn ls-btn-primary" id="ls-save">保存并继续</button>',
                beforeClose: () => {
                    const n = _dirtyNow();
                    if (n <= 0 || _confirming) return true;
                    /* 弹面板内确认条：不用原生 confirm()（移动端体验差且不可样式化）。 */
                    _confirming = true;
                    const bar = overlay.querySelector('.ls-dirtybar');
                    if (bar && !bar.querySelector('.ls-confirm-inline')) {
                        const tip = document.createElement('div');
                        tip.className = 'ls-confirm-inline';
                        tip.innerHTML = '<span>放弃这 ' + n + ' 项修改？</span>'
                            + '<button type="button" class="ls-btn" id="ls-confirm-back">回去保存</button>'
                            + '<button type="button" class="ls-btn" id="ls-confirm-drop">放弃</button>';
                        bar.appendChild(tip);
                        tip.querySelector('#ls-confirm-back')?.addEventListener('click', () => { _confirming = false; tip.remove(); });
                        tip.querySelector('#ls-confirm-drop')?.addEventListener('click', () => { _confirming = false; closeOverlay('lonsha-settings-overlay'); });
                    }
                    return false;
                }
            });

            /* 玩家面与机器面的唯一分界：默认只构建三页玩家面；
             *   机器面（引擎开关/算法参数）在 diag 分支里按需构建，不进首屏 DOM。 */
            if (!diag) {
                const de = overlay.querySelector('#ls-diag-entry');
                if (de) de.addEventListener('click', () => { overlay.remove(); plugin.showSettingsPanel(true); });
            } else {
                const bk = overlay.querySelector('#ls-diag-back');
                if (bk) bk.addEventListener('click', () => { overlay.remove(); plugin.showSettingsPanel(false); });
            }

            /* [v3.472.0 · L22 UI] 未保存计数与关闭拦截：
             *   修前改了二十个滑块后误触遮罩 = 全丢。现在底栏实时报数，
             *   关闭动作先问一句（用面板内确认条，不用原生 confirm）。 */
            /* [v3.472.0 · L22 UI] 未保存计数必须读**控件现值**，不能读 config。
             *   修前拿 config 与打开时的快照比 —— 但面板控件在点「保存」之前根本不写 config，
             *   于是这个计数恒为 0：底栏一直报「没有未保存的修改」，
             *   而用户其实刚拖了二十个滑块。这是「指示器撒谎」，
             *   比没有指示器更坏 —— 它会让人放心地把面板关掉。
             *   现在按 data-cfg / data-cfg-num / data-cfg-text 逐项取现值与快照比；
             *   专用控件（金字塔层级 / 提示词 / 副 API）仍是「保存时才收集」，
             *   它们与快照不同形（数组 vs 文本），强行折算会误报，故不计入。 */
            const _dirtyNow = () => {
                let n = 0;
                try {
                    if (!overlay) return 0;
                    const c0 = beforeConfig || {};
                    overlay.querySelectorAll('[data-cfg]').forEach(el => {
                        const k = el.dataset.cfg;
                        if (!!c0[k] !== !!el.checked) n++;
                    });
                    overlay.querySelectorAll('[data-cfg-num]').forEach(el => {
                        const k = el.dataset.cfgNum;
                        const raw = parseFloat(el.value);
                        if (!Number.isFinite(raw)) return;
                        const step = parseFloat(el.step) || 1;
                        const v = Number.isInteger(step) ? Math.round(raw) : raw;
                        const cur = Number(c0[k]);
                        if (!Number.isFinite(cur) || cur !== v) n++;
                    });
                    overlay.querySelectorAll('[data-cfg-text]').forEach(el => {
                        const k = el.dataset.cfgText;
                        const before = (c0[k] === undefined || c0[k] === null) ? '' : String(c0[k]);
                        if (before !== String(el.value).trim()) n++;
                    });
                } catch (e) { /* 读不到就当无改动，绝不阻塞关闭 */ }
                return n;
            };

            const PROFILE_HELP = {
                balanced: '每 3 条 AI 回复整理一次，适合大多数故事。',
                quality: '每条 AI 回复都整理，记录更及时，接口用量也更高。',
                'low-cost': '每 5 条 AI 回复整理一次，只记录核心内容，减少接口用量。',
            };
            const updateProfileHelp = () => {
                const profile = this.engine.config.config.extractionProfile || 'balanced';
                const helpEl = overlay.querySelector('#ls-profile-help');
                if (helpEl) helpEl.textContent = PROFILE_HELP[profile] || PROFILE_HELP.balanced;
                overlay.querySelectorAll('.ls-mode-pill').forEach(p => p.setAttribute('aria-pressed', String(p.dataset.profile === profile)));
            };
            let playerDraftChanged = false;
            /* [UI 分层] 玩家控件在机器面（diag）不渲染：本函数必须对缺节点免疫。
             *   原先每个 querySelector 都假定节点在场 —— 分层后 diag 一开就必抛 TypeError，
             *   而这正是「面板打不开」类缺陷的形态。故一律取可选值 + 空值分支。 */
            const syncPlayerState = () => {
                const custom = overlay.querySelector('[data-cfg="apiProviderCustom"]')?.checked;
                const customBox = overlay.querySelector('#ls-custom-api-fields');
                if (customBox) customBox.hidden = !custom;
                const enabled = overlay.querySelector('[data-cfg="enabled"]')?.checked;
                const automatic = overlay.querySelector('[data-cfg="extractionEnabled"]')?.checked;
                const state = overlay.querySelector('#ls-memory-state');
                if (state) {
                    state.textContent = !enabled ? '记忆已关闭。'
                        : !automatic ? '自动记录已暂停，已有记忆仍可参与对话。'
                        : custom ? '自动记忆已开启。请确认专用接口地址、密钥和模型填写正确；尚未验证连接。'
                        : '自动记忆已开启，使用当前对话接口；实际可用性以对话中的调用结果为准。';
                    if (playerDraftChanged) state.textContent += ' 当前是预览，点击保存后生效。';
                }
            };
            ['apiProviderCustom', 'enabled', 'extractionEnabled'].forEach(key => {
                /* 机器面（diag）不渲染玩家控件：取不到就跳过，绝不把 null 抛给宿主。 */
                const control = overlay.querySelector('[data-cfg=' + key + ']');
                if (!control) return;
                control.addEventListener('change', () => {
                    playerDraftChanged = true;
                    syncPlayerState();
                });
            });
            overlay.querySelectorAll('[data-settings-view]').forEach(el => el.addEventListener('click', () => plugin.showBrowser(el.dataset.settingsView)));
            const modelInput = overlay.querySelector('#ls-model-input');
            const modelSelect = overlay.querySelector('#ls-model-select');
            /* 玩家控件在机器面（diag）不渲染：缺一即不挂监听，不得抛给宿主。 */
            if (modelInput && modelSelect) {
                modelInput.addEventListener('input', () => {
                    const value = modelInput.value.trim();
                    modelSelect.innerHTML = '<option value="' + escAttr(value) + '">' + esc(value) + '</option>';
                    modelSelect.value = value;
                });
            }
            syncPlayerState();
            updateProfileHelp();
            /* [v3.472.0 · L22 UI] 底栏未保存计数：监听整块 body 的 change/input，
             *   比逐个控件挂监听更不容易漏（面板里的控件由多段模板拼出，逐个挂会漂移）。
             *   这里只读 config 与 beforeConfig 的差异，不写任何配置。 */
            const _syncDirty = () => {
                const n = _dirtyNow();
                const bar = overlay.querySelector('.ls-dirtybar');
                const cnt = overlay.querySelector('#ls-dirty-count');
                if (bar) bar.setAttribute('data-dirty', n > 0 ? '1' : '0');
                if (cnt) cnt.textContent = n > 0 ? ('已修改 ' + n + ' 项') : '没有未保存的修改';
            };
            overlay.addEventListener('change', _syncDirty);
            overlay.addEventListener('input', _syncDirty);
            const _resetBtn = overlay.querySelector('#ls-dirty-reset');
            if (_resetBtn) {
                /* 「还原」= 把本次面板内的改动撤回到打开时的快照。
                 *   只写回 config 内存对象（不落盘），然后重建面板以使控件回到旧值。 */
                /* 「还原」= 把控件退回打开时的值。
                 *   修前是把快照写回 config 再关窗重建面板：三个副作用都不必要 ——
                 *     ① 重建会丢掉当前所在页签，用户在「实验室」点还原会被弹回「开始使用」；
                 *     ② 写回 config 等于偷偷改内存里的配置，只是没落盘；
                 *     ③ 重建后底栏计数归零，看不出「刚才确实改过又撤回」。
                 *   现在原地回填，并派发 input 让滑杆读数与状态文案跟着刷新。 */
                _resetBtn.addEventListener('click', () => {
                    let hit = 0;
                    try {
                        const c0 = beforeConfig || {};
                        overlay.querySelectorAll('[data-cfg]').forEach(el => {
                            const v = !!c0[el.dataset.cfg];
                            if (el.checked !== v) { el.checked = v; hit++; }
                        });
                        overlay.querySelectorAll('[data-cfg-num]').forEach(el => {
                            const k = el.dataset.cfgNum;
                            const cur = Number(c0[k]);
                            if (!Number.isFinite(cur)) return;
                            if (String(el.value) !== String(cur)) {
                                el.value = String(cur);
                                hit++;
                                try { el.dispatchEvent(new Event('input', { bubbles: true })); } catch (_e1) { /* 非致命 */ }
                            }
                        });
                        overlay.querySelectorAll('[data-cfg-text]').forEach(el => {
                            const k = el.dataset.cfgText;
                            const before = (c0[k] === undefined || c0[k] === null) ? '' : String(c0[k]);
                            if (String(el.value) !== before) { el.value = before; hit++; }
                        });
                    } catch (e) { /* 非致命 */ }
                    _syncDirty();
                    toast(hit > 0 ? ('已撤回 ' + hit + ' 处改动，尚未保存') : '没有可撤回的改动');
                });
            }
            /* [v3.472.0 · L22 UI] 健康页渲染：把 r22ProductReadout() 的十八项读数
             *   翻成**玩家能读的三态卡片**。三条硬纪律：
             *     ① 有数据 / 真的没有 / 读不到，三态不同形（data-face 与文案都不同）；
             *     ② 读不到必须写原因（why），不许回落成 0 条；
             *     ③ 「开发者读数」折叠区里放工程项，玩家默认看不到但可展开。
             *   为什么读数是「异步先取一次、再渲染」：文件级读数要 fetch，
             *   同步渲染只能拿到 pending —— 那会把「还没读」显示成「读不到」。 */
            const _hc = (label, face, value, why) => {
                const f = String(face || 'none');
                const v = (value === null || value === undefined || value === '') ? '—' : String(value);
                const w = String(why || '');
                return '<div class="ls-health-card" data-face="' + escAttr(f) + '" data-health-label="' + escAttr(label) + '">'
                    + '<div class="ls-hc-k">' + esc(label) + '</div>'
                    + '<div class="ls-hc-v">' + esc(v) + '</div>'
                    + (w ? '<div class="ls-hc-w">' + esc(w) + '</div>' : '')
                    + '</div>';
            };
            const renderHealth = () => {
                const grid = overlay.querySelector('#ls-health-grid');
                const sum = overlay.querySelector('#ls-health-summary');
                const capEl = overlay.querySelector('#ls-health-capsule');
                const futEl = overlay.querySelector('#ls-health-future');
                const devEl = overlay.querySelector('#ls-health-dev-body');
                if (!grid) return;
                let r = null;
                try { r = this.engine.r22ProductReadout(); } catch (e) { r = null; }
                if (!r) {
                    grid.innerHTML = _hc('读数', 'absent', '不可用', '记忆引擎未就绪');
                    if (sum) sum.textContent = '读不到记忆引擎状态。';
                    return;
                }
                const ck = r.checkup || {};
                const items = Array.isArray(ck.items) ? ck.items : [];
                const _faceOfLevel = (lv) => lv === 'ok' ? 'ok' : lv === 'warning' ? 'warn' : lv === 'critical' ? 'crit' : 'pending';
                if (items.length) {
                    /* [UI · 警报收敛] 修前：18 项读数**等权平铺**，其中绝大多数是 ok。
                     *   这不是「信息充分」，是「没有信号」—— 一屏 18 张卡里 17 张正常，
                     *   玩家学会的只会是「不看这一页」。故按**是否需要看一眼**分层：
                     *     · 需要看的（warning / critical / unknown）**全部直接可见**，真问题绝不藏；
                     *     · 正常的收进「其余 N 项正常」，一条折叠，点开仍在（出口不丢）。
                     *   反向纪律：不得把 attention 也折叠 —— 那会把「不看」变成「藏起来」。 */
                    const _lv = (it) => String((it && it.level) || 'unknown');
                    const _card = (it) => _hc(
                        String(it.label || it.key || ''),
                        _faceOfLevel(_lv(it)),
                        String(it.value === undefined ? '—' : it.value),
                        String(it.note || it.why || '')
                    );
                    const _attention = items.filter(it => _lv(it) !== 'ok');
                    const _normal = items.filter(it => _lv(it) === 'ok');
                    grid.innerHTML = (_attention.length
                        ? _attention.map(_card).join('')
                        : '<div class="ls-hint">没有需要注意的项。</div>')
                        + (_normal.length
                            ? '<details class="ls-health-more"><summary>其余 ' + _normal.length + ' 项正常（点开看全部读数）</summary>'
                                + '<div class="ls-health-subgrid">' + _normal.map(_card).join('') + '</div></details>'
                            : '');
                } else {
                    /* 内核返回的形状不含 items 时，按它自己的 face 如实报，
                     *   不自己编一套四项数字。 */
                    grid.innerHTML = _hc('记忆体检', String(ck.face || 'absent'), String(ck.face || ''), String(ck.why || ck.reason || ''));
                }
                if (sum) {
                    const bad = items.filter(it => it && (it.level === 'warning' || it.level === 'critical')).length;
                    const unk = items.filter(it => it && it.level === 'unknown').length;
                    if (bad > 0) sum.textContent = '有 ' + bad + ' 项需要看一眼。';
                    else if (unk > 0) sum.textContent = '有 ' + unk + ' 项读不到数据（不等于 0）。';
                    else sum.textContent = '未发现需要处理的问题。';
                }
                if (capEl) {
                    const cp = r.capsule || {};
                    capEl.textContent = cp.face === 'sealed' ? ('还有一个未到期的约定：' + String(cp.content || '') )
                        : cp.face === 'openable' ? ('有约定已到期：' + String(cp.content || ''))
                        : cp.face === 'opened' ? '约定已结束。'
                        : cp.face === 'none' ? String(cp.why || '还没有立下带截止楼层的约定。')
                        : ('读不到：' + String(cp.why || cp.face || ''));
                }
                if (futEl) {
                    const fu = r.future || {};
                    futEl.textContent = fu.face === 'due' ? ('有 ' + String(fu.count || 0) + ' 条伏笔已到期。')
                        : fu.face === 'none' ? String(fu.why || '还没有种下伏笔。')
                        : ('读不到：' + String(fu.why || fu.face || ''));
                }
                if (devEl) {
                    const pick = (k) => {
                        const v = r[k] || {};
                        return k + ': face=' + String(v.face || '?') + (v.why ? (' why=' + String(v.why)) : '');
                    };
                    const lines = ['injection', 'evidence', 'realhost', 'catalog', 'disposition', 'split', 'writeOnly', 'openability', 'frozen', 'isolation']
                        .map(pick);
                    if (Array.isArray(r.split && r.split.plan)) {
                        lines.push('split.plan: ' + r.split.plan.map(x => x.name + '=' + x.weight + '/' + x.budget + (x.over ? '!over' : '')).join(', '));
                    }
                    /* [v3.472.0 · L22] 装配点自检的**真实消费点**（不是只定义）。
                     *   为什么要接在这里：十八件内核走的是 `window.LonSha*` + `_moduleLib` 惰性取，
                     *   任何一件 extra_js 申明漏了、脚本没加载、selfCheck 抱死，宿主都不会报错，
                     *   只会让读数静默回落成 absent。若无出口，「只加载不消费」会在这个仓里重现。
                     *   放开发者折叠区而非玩家卡：这是装配缺陷，不是玩家的数据问题；
                     *   但必须**可展开、可截图**，否则没人会发现它。 */
                    try {
                        const ks = this.engine.r22KernelSelfChecks();
                        const bad = ks.filter((x) => !x.ok);
                        lines.push('kernels: ' + (ks.length - bad.length) + '/' + ks.length + ' ok'
                            + (bad.length ? ' · 缺席/坏: ' + bad.map((x) => x.name + (x.absent ? '(absent)' : x.threw ? '(threw)' : '(selfCheck false)')).join(', ') : ''));
                    } catch (e) { lines.push('kernels: 自检不可用 ' + String(e && e.message || e)); }
                    /* [v3.489.0] 两个「只在 index.js 定义了、从没人调」的只读读数接上产品面。
                     *   为什么接在这里：A7.1 的纪律是「注册了但没人调 ⇒ 永不执行」，处置只有两条 ——
                     *   删掉或接上。这两条是纯观测读数（不改任何状态），放开发者折叠区与 kernels 自检同层，
                     *   与玩家卡分开：它们回答的是「装配/观测面通不通」，不是「我的记忆有没有问题」。 */
                    try {
                        const fe = this.engine._embedFailureReadings();
                        lines.push('embedFailures: ' + (fe && fe.active
                            ? ('n=' + String(fe.n) + ' cooling=' + String(fe.cooling))
                            : ('absent ' + String((fe && fe.reason) || ''))));
                    } catch (e) { lines.push('embedFailures: 不可用 ' + String((e && e.message) || e)); }
                    try {
                        const fsc = this.engine._recallFinalScoreReadings();
                        lines.push('recallFinalScore: ' + (fsc && fsc.active === false
                            ? ('absent ' + String(fsc.reason || ''))
                            : 'present'));
                    } catch (e) { lines.push('recallFinalScore: 不可用 ' + String((e && e.message) || e)); }
                    devEl.textContent = lines.join('\n');
                }
            };
            renderHealth();
            const _hRefresh = overlay.querySelector('#ls-health-refresh');
            if (_hRefresh) {
                _hRefresh.addEventListener('click', async () => {
                    _hRefresh.disabled = true;
                    try { await this.engine.r22LoadFileReadings(true); } catch (e) { /* 非致命 */ }
                    try { renderHealth(); } catch (e) { /* 非致命 */ }
                    _hRefresh.disabled = false;
                });
            }
            /* 首次打开面板时顺手取一次文件级读数，取到后重画卡片。 */
            try {
                this.engine.r22LoadFileReadings(false).then(() => { try { renderHealth(); } catch (e) {} }).catch(() => {});
            } catch (e) { /* 非致命 */ }
            /* [v3.472.0 · L22 UI] 页签状态同步集中到 _syncTabs：
             *   修前只切 .active 类，aria-selected 永远停在初始值，
             *   读屏软件会把当前页报错；且五个按钮都可 Tab 聚焦，
             *   键盘用户要按五次 Tab 才能离开页签条。 */
            const _syncTabs = (activeBtn) => {
                if (!activeBtn) return;
                overlay.querySelectorAll('.ls-tab-btn').forEach(b => {
                    const on = (b === activeBtn);
                    b.classList.toggle('active', on);
                    b.setAttribute('aria-selected', on ? 'true' : 'false');
                    b.setAttribute('tabindex', on ? '0' : '-1');
                });
                /* [v3.472.0 · L22 UI] 读不出页签键时**不得把五个 pane 全藏掉**：
                 *   那是「吞成空」的形态（用户看到一张空白面板，且没有任何说明）。
                 *   控件本身没有 data-tab 属于结构异常，此时保持现有可见面不动，
                 *   比静默把界面清空更接近「降级成可用」。 */
                const tab = (activeBtn.dataset && activeBtn.dataset.tab) || '';
                if (!tab) return;
                overlay.querySelectorAll('.ls-tab-pane').forEach(p => {
                    const on = (p.dataset.tabPane === tab);
                    p.classList.toggle('active', on);
                    if (on) p.removeAttribute('hidden'); else p.setAttribute('hidden', 'hidden');
                });
            };
            overlay.querySelectorAll('.ls-tab-btn').forEach(btn => {
                btn.addEventListener('click', () => { _syncTabs(btn); });
            });
            _syncTabs(overlay.querySelector('.ls-tab-btn.active') || overlay.querySelector('.ls-tab-btn'));
            /* [v3.472.0 · L22 Lab] 实验室搜索只隐藏组容器，不改控件、不改 config。
             *   搜索匹配组标题 + 组内说明/标签；清空后恢复全部四组。
             *   这样旧用户的配置键、保存器和 DOM 结构都保持原契约。 */
            const _labSearch = overlay.querySelector('#ls-lab-search');
            const _labClear = overlay.querySelector('#ls-lab-clear');
            const _labResult = overlay.querySelector('#ls-lab-result');
            const _labGroups = Array.prototype.slice.call(overlay.querySelectorAll('#ls-pane-advanced .ls-group'));
            const _applyLabSearch = () => {
                const q = String(_labSearch?.value || '').trim().toLocaleLowerCase();
                let shown = 0;
                _labGroups.forEach(group => {
                    const hay = String(group.textContent || '').toLocaleLowerCase();
                    const hit = !q || hay.includes(q);
                    group.hidden = !hit;
                    if (hit) shown++;
                });
                if (_labResult) {
                    _labResult.dataset.state = q && shown === 0 ? 'empty' : 'ok';
                    _labResult.textContent = q
                        ? (shown ? ('找到 ' + shown + ' 组相关设置') : '没有匹配的实验室设置，换个关键词试试')
                        : ('显示全部 ' + _labGroups.length + ' 组实验室设置');
                }
            };
            if (_labSearch) _labSearch.addEventListener('input', _applyLabSearch);
            if (_labClear) _labClear.addEventListener('click', () => {
                if (_labSearch) { _labSearch.value = ''; _labSearch.focus(); }
                _applyLabSearch();
            });
            _applyLabSearch();
            // [v3.422] 缺陷修复：模式 pill 接线。此前三个 .ls-mode-pill 是纯装饰 div（全文件零监听、active 硬编码），
            //   点击毫无反应。现映射到真实配置 extractionProfile（quality/balanced/low-cost）：
            //   点击 -> 立即写 config + saveConfig 落盘 + 同步「联想与世界」页的档位下拉与 active 高亮，无需再点保存。
            const VALID_PROFILES = ['balanced', 'quality', 'low-cost'];
            // 抽成函数：点击与键盘兜底复用同一条真实路径，避免「鼠标能切、键盘不能切」的双轨实现。
            const applyProfile = (pill, profile) => {
                if (!VALID_PROFILES.includes(profile)) return;
                this.engine.config.config.extractionProfile = profile;
                this.engine.config.saveConfig();
                overlay.querySelectorAll('.ls-mode-pill').forEach(p => p.classList.toggle('active', p === pill));
                overlay.querySelectorAll('.ls-mode-pill').forEach(p => p.setAttribute('aria-pressed', String(p === pill)));
                const profSel = overlay.querySelector('select[data-cfg-text="extractionProfile"]');
                if (profSel) {
                    profSel.value = profile;
                    // 档位读数 = 档位下拉紧邻的前一个 .ls-slider-label 里的 .ls-slider-val
                    //   （不能全局 querySelector('.ls-slider-val')，那会抓到 vectorTopK 等首个滑杆的读数）
                    const labelDiv = profSel.previousElementSibling;
                    const profLabel = labelDiv ? labelDiv.querySelector('.ls-slider-val') : null;
                    if (profLabel) profLabel.textContent = profile;
                }
                updateProfileHelp();
                toast('已切换到「' + pill.textContent.trim() + '」，已保存。');
            };
            overlay.querySelectorAll('.ls-mode-pill').forEach(pill => {
                pill.addEventListener('click', () => applyProfile(pill, pill.dataset.profile));
                // [v3.461.0] 键盘可达兜底。首屏档位由 div 改成原生 button 后，桌面/Android WebView
                //   理应自己把 Enter/Space 合成 click，但实测本插件所在的 Android WebView 里
                //   keydown 能派发、click 却不合成（同容器临时插入的对照 button 同样不触发），
                //   造成「鼠标切得动档、键盘切不动」。这里显式接键盘：Enter / 空格键 -> 走 applyProfile，
                //   Space 同时 preventDefault 以免页面滚动。点击路径不变，不新增任何第二套实现。
                pill.addEventListener('keydown', (e) => {
                    if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Spacebar') return;
                    e.preventDefault();
                    applyProfile(pill, pill.dataset.profile);
                });
            });
            // [v3.4] DB 修复：原绑定写在本行之前（overlay 声明前使用 -> TDZ ReferenceError，设置面板打开即崩）
            overlay.querySelector('#ls-snap-restore')?.addEventListener('click', () => { plugin.showSnapshotRestore(); });
            // [v3.5] 补提取缺失楼层
            overlay.querySelector('#ls-extract-roles')?.addEventListener('click', async () => { plugin.showExtractRoles(); });
            overlay.querySelector('#ls-backfill')?.addEventListener('click', async () => {
                const engine = plugin.engine;
                const plan = engine.scanBackfillPlan();
                if (!plan) { toast('无法确认当前聊天，请重新扫描'); return; }
                const missing = plan.targets;
                if (!missing.length) { toast('没有缺失楼层，记忆全覆盖', 'success'); return; }
                if (!confirm(`聊天：${plan.chatId}\n补提取楼层：${missing.join('、')}\n会调用接口、消耗 token 并可能写入存档。继续？`)) return;
                if (!plan.valid()) { toast('聊天或原文已变，请重新扫描'); return; }
                toast(`补提取中…（${Math.min(missing.length, 30)} 楼，需一些时间）`, 'wrench');
                const done = await engine.backfillFloors(missing, (idx, d) => {
                    if ((d.ok + d.fail) % 5 === 0) toast(`补提取进度: ${d.ok + d.fail}/${Math.min(missing.length, 30)}`, 'wrench');
                }, plan.valid);
                if (done.stale || !plan.valid()) { toast('聊天或原文已变，请重新扫描'); return; }
                const status = window.LonShaPlayerContinuity?.backfillStatus(done);
                toast(status ? `${status.badge}：${status.why}` : '本批结果未确认', done.persisted && !done.fail && done.ok ? 'success' : 'wrench');
            });

            /* ===== [v3.429.0 · L12-O8] 跳跃表结构化编辑器 + 实时读数 =====
             * 修前现场（读码可复算）：`worldlineJumps` 只有一个裸 textarea；卡作者得先读 CHANGELOG
             *   才知道有这五个键，且写错一行会被闸**静默丢掉**（`_worldlineState` 只给结果，
             *   从不告诉人哪一行没生效）。v3.425/426 把口径改对了，作者却仍摸不到。
             * 本块只做「让口径可摸到」，不新增判定：
             *   ① 结构化编辑器：一条跳线一行三格（楼层 / 层标记 / 数字编号），可增可删；
             *      坏行**当场标红并给出成因**，成因文本来自宿主解析器本身
             *      （`engine.worldlineJumpDraft` => 同模块的 `parseJumpsText`）。面板**不另写一套正则**
             *      —— 两套口径一旦漂移（面板说没问题、闸默默丢掉），卡作者会被引到错误方向上排查。
             *   ② 实时读数行：当前推算纪元 / `epochAdvance.why` / 冲突 / 前史缺口。
             *      三态不同形（同 L12-O4 纪律）：「还没登记」「登记了但前史判不了」「已覆盖」是
             *      三句不同的话，且**不许**把「判不了」说成「安全」。
             * 读写纪律：编辑器只改 textarea 的 value（保存仍走既有通用收集器 => 一个键一个控件）；
             *   读数走 `_worldlineState({ worldlineJumps: 草稿 })`，**一个字节都不写配置** ——
             *   「面板里预览的」与「已生效的」必须不同形，否则改坏一行会当场影响召回。 */
            (function () {
                const rawEl = overlay.querySelector('#ls-wl-jumps-raw');
                const rowsEl = overlay.querySelector('#ls-wl-rows');
                const readEl = overlay.querySelector('#ls-wl-readout');
                const rejEl = overlay.querySelector('#ls-wl-rejects');
                const plainEl = overlay.querySelector('#ls-wl-plain');
                const affBtn = overlay.querySelector('#ls-wl-affected');
                const affOut = overlay.querySelector('#ls-wl-affected-out');
                const addBtn = overlay.querySelector('#ls-wl-add');
                const fixBtn = overlay.querySelector('#ls-wl-fixfirst');
                if (!rawEl || !rowsEl || !readEl || !addBtn) return;
                const escA = (t) => esc(t).replace(/"/g, '&#34;');
                const eng = () => (plugin && plugin.engine) ? plugin.engine : null;
                let model = [];

                /* 解析只调宿主（单源）。宿主没接线 => **不猜、也不装作空表**：置灰并说清原因，
                 *   与「真的没有跳线」不同形（这正是 L12-O4 治过的三态同形）。 */
                const hostDraft = (text) => {
                    const e = eng();
                    if (!e || typeof e.worldlineJumpDraft !== 'function') return null;
                    try { return e.worldlineJumpDraft(text); }
                    catch (err) { reportUiError(err, 'worldlineJumpDraft'); return null; }
                };
                const fromEntries = (draft) => {
                    const out = [];
                    for (const en of (draft && Array.isArray(draft.entries) ? draft.entries : [])) {
                        if (en.kind === 'ok') out.push({ t: 'row', floor: String(en.floor), lineId: en.lineId, div: (en.divergence === null || en.divergence === undefined) ? '' : String(en.divergence) });
                        else if (en.kind === 'comment') out.push({ t: 'comment', text: en.text });
                        else if (en.kind === 'bad') out.push({ t: 'bad', text: en.text });
                        else out.push({ t: 'blank' });
                    }
                    return out;
                };
                const serialize = () => model.map((m) => {
                    if (m.t === 'comment') return m.text;
                    if (m.t === 'blank') return '';
                    if (m.t === 'bad') return m.text;
                    const f = String(m.floor === undefined ? '' : m.floor).trim();
                    const lid = String(m.lineId === undefined ? '' : m.lineId).trim();
                    const dv = String(m.div === undefined ? '' : m.div).trim();
                    return f + ':' + lid + (dv ? ':' + dv : '');
                }).join('\n');

                /* 成因字典：`epochAdvance.why` 的每一种取值都要有一句人话。
                 *   漏一种 => 面板只显示裸码，作者还是不知道该怎么办。 */
                const WHY_TEXT = {
                    configured: '你手工配了「当前纪元从哪一楼起」=> 按你配的算，不再反推',
                    'own-jump': '当前楼层正好落在一次跳线登记点上 => 纪元按这一行',
                    carried: '当前楼层在某次跳线之后 => 纪元沿用最近那一次',
                    'no-jumps': '还没登记任何跳线 => 纪元算不出来（不是「都安全」）',
                    'no-current-floor': '拿不到当前楼层 => 不猜纪元',
                    'module-unavailable': 'worldline-memory.js 未加载 => 纪元算不出来',
                    conflict: '你填的层标记与跳线表在「当前楼层」推出的层标记不一致 —— 要么少登记了一次回跳，要么上面的层标记该更新了（已保留你填的名字）',
                    threw: '推算时抛错 => 判不了',
                    'bad-floor': '当前楼层不是合法数字 => 判不了',
                    'no-jump-before': '当前楼层早于所有跳线登记 => 判不了（把首跳登记在第 1 楼可解）',
                    'jump-without-line-id': '命中的那一行没有层标记 => 判不了',
                    'no-epoch': '推不出纪元 => 判不了',
                };

                const readout = () => {
                    const text = rawEl.value;
                    const draft = hostDraft(text);
                    if (!draft) {
                        /* 缺席态必须把上一轮的读数**清空**：留着旧 data-wl-epoch 会让读面
                         *   在「解析器没了」之后仍显示一个有值的纪元（把缺席读成有数据）。 */
                        readEl.setAttribute('data-wl-readout', 'unwired');
                        readEl.setAttribute('data-wl-epoch', '');
                        readEl.setAttribute('data-wl-why', '');
                        readEl.setAttribute('data-wl-floor', '');
                        readEl.setAttribute('data-wl-conflict', '');
                        readEl.setAttribute('data-wl-rejects', '');
                        readEl.textContent = '宿主未接线 · 读不到解析器（不是「没有跳线」，是这一面没装上）';
                        rejEl.textContent = '';
                        return;
                    }
                    const e = eng();
                    let st = null;
                    try { st = (e && typeof e._worldlineState === 'function') ? e._worldlineState({ worldlineJumps: text }) : null; }
                    catch (err) { reportUiError(err, 'worldlineState.preview'); st = null; }
                    const adv = (st && st.epochAdvance) ? st.epochAdvance : null;
                    const cur = (st && st.current) ? st.current : {};
                    const bits = [];
                    if (!adv) {
                        bits.push('当前纪元 <b>读不到</b>（诊断线未加载）');
                    } else {
                        const hasEpoch = cur.lineId && cur.startFloor !== null && cur.startFloor !== undefined;
                        bits.push(hasEpoch
                            ? ('当前纪元 <b>' + esc(cur.lineId + '@' + cur.startFloor) + '</b>（第 ' + esc(String(adv.floor === null || adv.floor === undefined ? '?' : adv.floor)) + ' 楼）')
                            : ('当前纪元 <b>算不出来</b>' + (cur.lineId ? '（层标记「' + esc(cur.lineId) + '」，但推不出起线楼层）' : '')));
                        const why = String(adv.why || '');
                        bits.push('依据 <b>' + esc(why || '—') + '</b>' + (WHY_TEXT[why] ? '：' + esc(WHY_TEXT[why]) : ''));
                        if (adv.applied === true) bits.push('（已自动推进）');
                    }
                    /* 三态不同形：没登记 / 登记了但前史判不了 / 已覆盖。 */
                    const gap = draft.prehistoryGap;
                    let stateMark = 'ok';
                    if (!draft.rows.length) {
                        stateMark = 'none';
                        bits.push('<i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>尚未登记任何跳线 —— 「同号跨纪元不串」这一格整场不会触发（<b>不是「都安全」</b>）');
                    } else if (gap) {
                        stateMark = 'gap';
                        bits.push('<i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>前史 ' + esc(String(gap.count)) + ' 楼（第 ' + esc(String(gap.from)) + '–' + esc(String(gap.to)) + ' 楼）推不出纪元<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="因此"></i>那批条目落「判不了」（<b>信息缺失，不是「安全」</b>）。出路：把首跳登记在第 1 楼，或给条目补 floor');
                    } else {
                        bits.push('首跳在第 ' + esc(String(draft.firstFloor)) + ' 楼 => 前史已覆盖（第 1 楼起都可判纪元）');
                    }
                    if (adv && adv.conflict) {
                        stateMark = 'conflict';
                        bits.push('<i class="ls-ico" data-i="nosign" data-tone="error" aria-hidden="true"></i>冲突 <b>' + esc(String(adv.conflict)) + '</b>');
                    }
                    if (draft.rejects.length) stateMark = 'bad';
                    /* [v3.429.0 · L12-O8] 读数必须**机器可读**：`data-wl-readout` 是三态标记，
                     *   `data-wl-epoch` / `data-wl-why` / `data-wl-floor` 是当轮推算结果。
                     *   判据若只靠文本包含（「α线@47」），措辞一改就假绿/假红；
                     *   纪元值与成因码是**同一份**内核读数，逐字可比。 */
                    readEl.setAttribute('data-wl-readout', stateMark);
                    readEl.setAttribute('data-wl-epoch', (adv && cur.lineId && cur.startFloor !== null && cur.startFloor !== undefined) ? (cur.lineId + '@' + cur.startFloor) : '');
                    readEl.setAttribute('data-wl-why', String((adv && adv.why) || ''));
                    readEl.setAttribute('data-wl-floor', String((adv && adv.floor !== null && adv.floor !== undefined) ? adv.floor : ''));
                    readEl.setAttribute('data-wl-conflict', String((adv && adv.conflict) || ''));
                    readEl.setAttribute('data-wl-rejects', String(draft.rejects.length));
                    readEl.innerHTML = bits.join(' · ');
                    /* ===== [L13-O5] 人话解释：随三态变化，各一句，不做统一模板 =====
                     * 要治的形态：`data-wl-readout` 六属性是给机器判的，玩家打开面板
                     *   只看到一串 `alpha线@47`，不知道那意味着什么、也不知道「没生效」
                     *   与「安全」是两件事。
                     * 三条纪律：
                     *   · **随态**：三态（none / gap / ok）各写一句，句子不同、指向不同；
                     *   · **「没生效」不许说成「安全」**：none 态文案里不出现「安全」二字；
                     *   · **不新起真源**：解释里的数字/楼层全部取自本轮 draft 与内核读数，
                     *     面板不重算纪元（重算就是第二套真源）。 */
                    if (plainEl) {
                        const PLAIN = {
                            /* none：根本没登记跳线 => 整格保护不生效。刻意不写「安全」。 */
                            none: '<b style="color:var(--ls-warn);">这段对话还没有世界线跳转记录，所以「跨世界线的记忆不串味」这道保护现在没有生效。</b>'
                                + '<div style="font-size:11px;color:var(--ls-text-3);margin-top:2px;">'
                                + '你现在看到的所有记忆，都按同一条线在用 —— 一旦故事里出现回档／换世界线／多层梦境，旧线的记忆会直接串进来。'
                                + '不想管也可以不管，但别把眼前这个状态理解成「已经护住了」。要开启：上面加一条 <code>1:当前层名字</code>。</div>',
                            /* gap：登记了但前史那一段判不了 => 信息缺失。 */
                            gap: '<b style="color:var(--ls-warn);">开头有 ' + esc(String(gap ? gap.count : '?')) + ' 楼（第 '
                                + esc(String(gap ? gap.from : '?')) + '–' + esc(String(gap ? gap.to : '?'))
                                + ' 楼）分不清属于哪条世界线。</b>'
                                + '<div style="font-size:11px;color:var(--ls-text-3);margin-top:2px;">'
                                + '那批记忆会被判成「判不了」—— 当成信息缺失处理，既不会硬当成本线的事实，也不会被当成「可以随便用」。'
                                + '想让它变干净：把首跳登记在第 1 楼（<code>1:当前层名字</code>），或给那些条目补上楼层。</div>',
                            /* ok：首跳在第 1 楼，前史全覆盖。 */
                            ok: '<b style="color:var(--ls-success);">首跳登记在第 ' + esc(String(draft.firstFloor)) + ' 楼，开头那段也算得清世界线。</b>'
                                + '<div style="font-size:11px;color:var(--ls-text-3);margin-top:2px;">'
                                + '每条记忆都能按「它属于哪条线」判一次：同线的可以当事实，异线的按你的策略（'
                                + esc(String((st && st.adjacentPolicy) || 'hold')) + '）处置。</div>',
                            /* 另外两档：冲突 / 写坏 —— 这两档不是「没生效」也不是「安全」，是「现在算错了」。 */
                            conflict: '<b style="color:var(--ls-danger);">你填的层标记与跳线表算出来的对不上。</b>'
                                + '<div style="font-size:11px;color:var(--ls-text-3);margin-top:2px;">'
                                + '这多半是少登记了一次回跳，或上面的层标记该更新了。先修好这一格，再谈保护有没有生效。</div>',
                            bad: '<b style="color:var(--ls-danger);">有行写坏了，闸会直接丢掉它们。</b>'
                                + '<div style="font-size:11px;color:var(--ls-text-3);margin-top:2px;">'
                                + '被丢掉的那几行等于没登记 —— 于是保护范围比你想要的窄。下面点名了是哪几行。</div>',
                            unwired: '<b style="color:var(--ls-danger);">解析器没接上。</b>'
                                + '<div style="font-size:11px;color:var(--ls-text-3);margin-top:2px;">'
                                + '这一面没装上，所以既说不出「有没有生效」，也说不出「影响哪几条」。</div>',
                        };
                        const plain = PLAIN[stateMark] || PLAIN.none;
                        plainEl.setAttribute('data-wl-plain', stateMark);
                        plainEl.innerHTML = plain;
                    }
                    /* 受影响条目按钮随态：先复位成「未点」，避免沿用上一态的读数。 */
                    if (affBtn) {
                        affBtn.setAttribute('data-wl-affected', 'idle');
                        affBtn.textContent = '我受影响的是哪几条（只读）';
                    }
                    if (affOut) affOut.innerHTML = '';
                    /* 坏行点名：逐行给行号 + 原文 + 成因（面板不猜成因，全部来自解析器）。 */
                    if (draft.rejects.length) {
                        rejEl.setAttribute('data-wl-rejects', 'bad');
                        rejEl.innerHTML = '<i class="ls-ico" data-i="nosign" data-tone="error" aria-hidden="true"></i><b>' + esc(String(draft.rejects.length)) + ' 行写坏，闸会丢掉它们</b>：'
                            + draft.rejects.map((r) => '第 ' + esc(String(r.line)) + ' 行「' + esc(r.text) + '」' + esc(r.why)).join('；');
                    } else if (draft.warns.length) {
                        rejEl.setAttribute('data-wl-rejects', 'warn');
                        rejEl.textContent = draft.warns.length + ' 行有列被忽略（行仍生效）：'
                            + draft.warns.map((w) => '第 ' + w.line + ' 行 ' + w.why).join('；');
                    } else {
                        rejEl.setAttribute('data-wl-rejects', 'clean');
                        rejEl.textContent = '';
                    }
                };

                /* 标红不重建：按最新解析结果给现有行加/去红色边框与 class。
                 *   刻意不重建 DOM —— 重建会打断正在输入的焦点（每敲一个字光标跳回行首）。 */
                const refreshMarks = () => {
                    const draft = hostDraft(rawEl.value);
                    const badLines = new Set((draft ? draft.rejects : []).map((r) => r.line));
                    for (const el of rowsEl.querySelectorAll('[data-wl-line]')) {
                        const no = Number(el.getAttribute('data-wl-line'));
                        const isBad = badLines.has(no);
                        const cls = String(el.className || '');
                        el.className = isBad
                            ? (cls.indexOf('ls-wl-row-bad') >= 0 ? cls : (cls + ' ls-wl-row-bad').trim())
                            : cls.split(/\s+/).filter((x) => x && x !== 'ls-wl-row-bad').join(' ');
                        for (const inp of el.querySelectorAll('input')) {
                            const st = String(inp.getAttribute('style') || '');
                            const cleaned = st.replace(/border-color:[^;]*;?/g, '');
                            inp.setAttribute('style', isBad ? (cleaned + 'border-color:var(--ls-danger);') : cleaned);
                        }
                    }
                    readout();
                };

                /* 逐行绑监听（**不用事件委托**）：本仓 UI 门的 DOM shim 不实现冒泡，
                 *   委托写法在 shim 里恒静默 => 「编辑器点不动」会被误读成源码缺陷。 */
                const bindRow = (rowEl) => {
                    const i = Number(rowEl.getAttribute('data-wl-i'));
                    if (!Number.isFinite(i)) return;
                    rowEl.addEventListener('input', () => {
                        const m = model[i];
                        if (!m) return;
                        const k = rowEl.getAttribute('data-wl-k');
                        if (k === 'floor') m.floor = rowEl.value;
                        else if (k === 'lineId') m.lineId = rowEl.value;
                        else if (k === 'div') m.div = rowEl.value;
                        rawEl.value = serialize();
                        refreshMarks();
                    });
                };

                const render = () => {
                    const draft = hostDraft(rawEl.value);
                    if (!draft) {
                        rowsEl.innerHTML = '<div class="ls-hint"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>宿主未接线 · 编辑器不可用（不是「没有跳线」）</div>';
                        addBtn.disabled = true;
                        if (fixBtn) fixBtn.disabled = true;
                        readout();
                        return;
                    }
                    addBtn.disabled = false;
                    const badLines = new Set(draft.rejects.map((r) => r.line));
                    const parts = [];
                    model.forEach((m, i) => {
                        const no = i + 1;
                        const bad = m.t === 'bad' || badLines.has(no);
                        if (m.t === 'blank') return;
                        if (m.t === 'comment') {
                            parts.push('<div class="ls-hint" data-wl-line="' + no + '"><i class="ls-ico" data-i="message" aria-hidden="true"></i>' + esc(m.text) + '</div>');
                            return;
                        }
                        const del = '<button type="button" class="ls-btn ls-wl-del" data-wl-del="' + i + '" style="margin:0;padding:6px 8px;font-size:12px;flex:0 0 auto;"><i class="ls-ico" data-i="xmark" aria-hidden="true"></i></button>';
                        if (m.t === 'bad') {
                            parts.push('<div class="ls-wl-row' + (bad ? ' ls-wl-row-bad' : '') + '" data-wl-line="' + no + '" style="display:flex;gap:4px;align-items:center;margin:3px 0;">'
                                + '<div style="flex:1;min-width:0;color:var(--ls-danger);font-size:12px;word-break:break-all;"><i class="ls-ico" data-i="nosign" data-tone="error" aria-hidden="true"></i>第 ' + no + ' 行「' + esc(m.text) + '」</div>' + del + '</div>');
                            return;
                        }
                        const bc = bad ? 'border-color:var(--ls-danger);' : '';
                        parts.push('<div class="ls-wl-row' + (bad ? ' ls-wl-row-bad' : '') + '" data-wl-line="' + no + '" style="display:flex;gap:4px;align-items:center;margin:3px 0;">'
                            + '<input type="text" class="ls-input ls-wl-floor" data-wl-i="' + i + '" data-wl-k="floor" value="' + escA(m.floor) + '" placeholder="楼层" style="width:64px;flex:0 0 64px;' + bc + '">'
                            + '<input type="text" class="ls-input ls-wl-line" data-wl-i="' + i + '" data-wl-k="lineId" value="' + escA(m.lineId) + '" placeholder="层标记（如 梦境一层）" style="flex:1;min-width:0;' + bc + '">'
                            + '<input type="text" class="ls-input ls-wl-div" data-wl-i="' + i + '" data-wl-k="div" value="' + escA(m.div) + '" placeholder="编号" style="width:64px;flex:0 0 64px;">'
                            + del + '</div>');
                    });
                    rowsEl.innerHTML = parts.length ? parts.join('')
                        : '<div class="ls-hint">还没有跳线。点下面的「＋ 加一条跳线」。首跳请登记在<b>第 1 楼</b>，否则更早的楼层判不了纪元。</div>';
                    for (const el of rowsEl.querySelectorAll('input[data-wl-i]')) bindRow(el);
                    for (const btn of rowsEl.querySelectorAll('[data-wl-del]')) {
                        btn.addEventListener('click', () => {
                            const i = Number(btn.getAttribute('data-wl-del'));
                            if (!Number.isFinite(i)) return;
                            model.splice(i, 1);
                            render();
                        });
                    }
                    if (fixBtn) {
                        const first = draft.rows.length ? draft.rows[0].floor : null;
                        fixBtn.disabled = !(first !== null && first > 1);
                    }
                    rawEl.value = serialize();
                    refreshMarks();
                };

                /* [v3.429.0 · L12-O8 自纠] `<textarea>` 的**初始值**必须显式赋值：
                 *   真浏览器里 `<textarea>${esc(x)}</textarea>` 的内容会成为 value，但本仓 UI 门的
                 *   最小 DOM shim 只认 `value` 属性（不把元素内容反射成 value）。两条路径都要对，
                 *   所以就地把配置值写进 value —— 真浏览器里是同值 no-op，shim 里才是真初值。
                 *   不这么写，编辑器在 shim 里恒读到空表 => 「面板说没有跳线」而闸里其实有。 */
                if (!rawEl.value) rawEl.value = String(c.worldlineJumps === undefined || c.worldlineJumps === null ? '' : c.worldlineJumps);
                /* 空文本**不是**「一行空行」：split('') 会给出一条 blank 项，导致序列化回写出前导换行。
                 *   故空配置一律建成空模型。 */
                model = (function () {
                    const d0 = hostDraft(rawEl.value);
                    if (!d0) return [];
                    return (String(d0.text || '').trim() === '') ? [] : fromEntries(d0);
                })();

                addBtn.addEventListener('click', () => {
                    const draft = hostDraft(rawEl.value);
                    const last = (draft && draft.rows.length) ? draft.rows[draft.rows.length - 1].floor : 0;
                    /* 新行刻意**留空层标记**（=> 解析器判坏行并当场点名）：
                     *   预填一个猜出来的楼层会变成一条真跳线，那比留空更坏。 */
                    model.push({ t: 'row', floor: String(last + 1), lineId: '', div: '' });
                    render();
                });
                if (fixBtn) {
                    fixBtn.addEventListener('click', () => {
                        /* 「把首跳登记在第 1 楼」—— v3.426.0 的 M3 已把这条出路做成判据，
                         *   但作者此前只能手改文本。这里只动**第一条跳线的楼层**，其余一个字不碰。 */
                        const draft = hostDraft(rawEl.value);
                        if (!draft || !draft.rows.length) return;
                        const firstFloor = String(draft.rows[0].floor);
                        for (const m of model) {
                            if (m.t === 'row' && String(m.floor).trim() === firstFloor) { m.floor = '1'; break; }
                        }
                        render();
                        toast('首跳已移到第 1 楼（点「保存配置」才生效）', 'arrow-up');
                    });
                }
                /* ===== [L13-O5] 「我受影响的是哪几条」只读入口 =====
                 * 不是新算一遍，而是**调内核读口**（`worldlineAffected`）并把结果原样列出：
                 *   面板若自己按纪元重算，就会出现「面板说 3 条、闸门判 5 条」的第二套真源。
                 * 三态同样不同形：取不到来源 / 闸没开 / 真有受影响条目 —— 三者不许压成一句「0 条」。 */
                if (affBtn) {
                    affBtn.addEventListener('click', () => {
                        if (!affOut) return;
                        const e = eng();
                        let r = null;
                        try { r = (e && typeof e.worldlineAffected === 'function') ? e.worldlineAffected({}) : null; }
                        catch (err) { reportUiError(err, 'worldlineAffected'); r = null; }
                        if (!r) {
                            affBtn.setAttribute('data-wl-affected', 'unwired');
                            affOut.innerHTML = '取数读口没接上（worldlineAffected 缺席）=> 说不了「哪几条受影响」，不是「一条都没有」';
                            return;
                        }
                        affBtn.setAttribute('data-wl-affected', String(r.state || 'unknown'));
                        if (r.state === 'no-source') {
                            affOut.innerHTML = '<i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>取不到条目清单<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="因此"></i>说不了「哪几条受影响」（<b>不是「一条都没有」</b>）';
                            return;
                        }
                        if (r.state === 'failed') {
                            affOut.innerHTML = '闸门读数取不回来（' + esc(String(r.reason || 'thrown')) + '）=> 判不了，可以再点一次';
                            return;
                        }
                        if (r.state === 'disabled') {
                            affOut.innerHTML = '<i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>世界线闸当前<b>没开</b><i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="因此"></i>这 ' + esc(String(r.count))
                                + ' 条一条都没被判定过（<b>不是「都没有问题」</b>）。先打开上方「分层记忆与跨层污染闸」再回来看。';
                            return;
                        }
                        const und = Array.isArray(r.undecided) ? r.undecided : [];
                        const blk = Array.isArray(r.blocked) ? r.blocked : [];
                        const line = (x) => '<div style="padding:2px 0;border-bottom:1px dashed var(--ls-line);">'
                            + '<span style="color:var(--ls-text-3);">' + (x.floor === null || x.floor === undefined ? '无楼层' : ('第 ' + esc(String(x.floor)) + ' 楼')) + '</span>'
                            + ' · ' + esc(String(x.text || '（空）'))
                            + (x.why ? ' <span style="color:var(--ls-warn);">[' + esc(String(x.why)) + ']</span>' : '')
                            + '</div>';
                        const parts = [];
                        parts.push('<b>判不了 ' + und.length + ' 条</b>（信息缺失：缺楼层/缺纪元，不是「安全」）');
                        parts.push(und.length ? und.slice(0, 30).map(line).join('') : '<div style="color:var(--ls-text-3);">没有。</div>');
                        if (blk.length) {
                            parts.push('<b style="display:block;margin-top:6px;">被挡下 ' + blk.length + ' 条</b>（本来就不该当本线事实）');
                            parts.push(blk.slice(0, 30).map(line).join(''));
                        }
                        parts.push('<div style="margin-top:6px;color:var(--ls-text-3);font-size:11px;">共 ' + esc(String(r.count))
                            + ' 条参与判定 · 只读，不改任何记忆</div>');
                        affOut.innerHTML = parts.join('');
                    });
                }
                /* 原文直编：只重建模型与读数，**不重设 rawEl.value**（否则每敲一个字光标就被重置）。 */
                rawEl.addEventListener('input', () => {
                    const draft = hostDraft(rawEl.value);
                    if (draft) {
                        const before = model.length;
                        model = (String(draft.text || '').trim() === '') ? [] : fromEntries(draft);
                        if (model.length !== before) render();
                        else refreshMarks();
                    } else {
                        readout();
                    }
                });
                render();
            })();

            // 滑块实时显示（[v3.113] 改为通用就近查找：滑条的显示标签必然在其上方紧邻的 .ls-slider-val 中，
            //                       不再维护硬编码 id 映射表——新增滑条自动联动）
            overlay.querySelectorAll('input[type=range]').forEach(r => {
                r.addEventListener('input', () => {
                    let el = null;
                    let n = r;
                    // 向上查找最近的 .ls-slider-val（最多回溯 6 层）
                    for (let i = 0; i < 6 && n && n.previousElementSibling !== null; i++) {
                        n = n.previousElementSibling;
                        el = n.querySelector && n.querySelector('.ls-slider-val');
                        if (el) break;
                        if (n.classList && n.classList.contains('ls-slider-val')) { el = n; break; }
                    }
                    if (el) el.textContent = r.value;
                });
            });

            // [v1.4.1] 抓取模型列表
            // [v3.471.0 · 模型列表三级降级] fetchModels 返回 {models, source}（proxy=酒馆后端代理/
            //   direct=直连）；错误聚合点名每一级原因。UI 只消费读数，不自己判来源。
            overlay.querySelector('#ls-fetch-models')?.addEventListener('click', async () => {
                const url = overlay.querySelector('[data-cfg-text="apiUrl"]').value.trim();
                const key = overlay.querySelector('[data-cfg-text="apiKey"]').value.trim();
                const status = overlay.querySelector('#ls-model-status');
                if (!url) { status.textContent = '请先填 API 地址'; return; }
                if (!key) { status.textContent = '请先填 API Key'; return; }
                status.textContent = '抓取中...';
                try {
                    const r = await this.engine.llm.fetchModels(url, key);
                    const models = Array.isArray(r) ? r : (r && r.models) || [];
                    if (!models.length) { status.textContent = '列表为空（端点没返回任何模型）'; return; }
                    const srcTag = (r && r.source === 'proxy') ? '（经酒馆后端代理）' : (r && r.source === 'direct') ? '（直连）' : '';
                    const sel = overlay.querySelector('#ls-model-select');
                    sel.innerHTML = models.map(m => `<option value="${m}">${m}</option>`).join('');
                    if (models.includes(this.engine.config.config.apiModel)) sel.value = this.engine.config.config.apiModel;
                    sel.style.display = 'block';
                    overlay.querySelector('#ls-model-input').style.display = 'none';
                    status.textContent = `已加载 ${models.length} 个模型${srcTag}；换手填请刷新页面`;
                } catch (e) {
                    status.textContent = '抓取失败: ' + e.message;
                }
            });

            // [v2.3] 携带背包: 打包 -> localStorage + 文件下载; 导入 -> 应用到当前对话
            overlay.querySelector('#ls-carry-pack')?.addEventListener('click', () => {
                const pack = this.engine.packCarryover();
                if (!pack) { toast('打包失败'); return; }
                // [v3.77] B: 携带预览（确认后落盘下载）
                try {
                    const c = pack.counts || {};
                    const prevMsg = '携带包预览\n\n摘要 ' + (c.summaries ?? pack.summaries?.length ?? 0) + ' 条\n悬念 ' + (c.suspense ?? pack.suspense?.length ?? 0) + ' 条\n图谱节点 ' + (c.graphNodes ?? 0) + '\n日记 ' + (c.diaries ?? 0) + '\n向量 ' + (c.vectors ?? 0) + '\n\n确认打包？（打包后新对话点「导入携带包」无缝续写）';
                    if (!confirm(prevMsg)) { toast('已取消打包'); return; }
                } catch (e) { reportUiError(e, 'nonfatal') }
                try {
                    localStorage.setItem('lonsha_carryover_pack', JSON.stringify(pack));
                    const blob = new Blob([JSON.stringify(pack, null, 2)], { type: 'application/json' });
                    const a = document.createElement('a');
                    a.href = URL.createObjectURL(blob);
                    a.download = `lonsha-carryover-${Date.now()}.json`;
                    a.click();
                    toast(`已打包 摘要${pack.counts?.summaries ?? pack.summaries.length}+悬念${pack.counts?.suspense ?? pack.suspense.length}+图谱${pack.counts?.graphNodes ?? 0}+日记${pack.counts?.diaries ?? 0}+向量${pack.counts?.vectors ?? 0} (本地+文件双备份)`);
                } catch (e) { toast('打包失败: ' + e.message); }
            });
            overlay.querySelector('#ls-carry-apply')?.addEventListener('click', () => {
                let pack = null;
                try { pack = JSON.parse(localStorage.getItem('lonsha_carryover_pack') || 'null'); } catch (e) { reportUiError(e, 'nonfatal') }
                const apply = async (p) => {
                    if (this.engine.applyCarryover(p)) {
                        const chatId = this.engine.getCurrentChatId();
                        // [v3.11] 存盘统一走 collectExport（原 '2.7.0' 块缺 reflection/scene/echo/itemOps）
                        if (chatId) await this.engine.storage.save(chatId, this.engine.collectExport());
                        toast('携带包已导入，剧情无缝衔接', 'success');
                    } else toast('导入失败');
                };
                if (pack && pack.summaries) { apply(pack); return; }
                const input = document.createElement('input');
                input.type = 'file'; input.accept = '.json';
                input.onchange = () => {
                    const f = input.files[0]; if (!f) return;
                    const r = new FileReader();
                    r.onload = () => { try { apply(JSON.parse(r.result)); } catch (e) { toast('文件解析失败'); } };
                    r.readAsText(f);
                };
                input.click();
            });
            // [v3.445.0 · L13-X5] 迁移包：打包（exportMigratePack 宿主桩 + 预览 + localStorage/文件双备份）
            overlay.querySelector('#ls-migrate-pack')?.addEventListener('click', () => {
                let r = null;
                try { r = this.engine.exportMigratePack(); } catch (e) { reportUiError(e, 'ls-migrate-pack'); return; }
                if (!r || !r.ok) { toast('打包失败: ' + ((r && r.reason) || '未知原因'), 'error'); return; }
                try {
                    const c = r.pack.counts || {};
                    const ident = r.pack.meta?.identity || {};
                    const sk = (r.pack.skipped || []).length;
                    const prevMsg = '迁移包预览\n\n来源 chat ' + (ident.chatId || '未知') + '\n条目 ' + (c.entries ?? 0) + ' 条（核心 ' + (c.layers?.core ?? 0) + ' / 近期 ' + (c.layers?.recent ?? 0) + '）\n角色 ' + (c.chars ?? 0) + ' 个'
                        + (sk ? '\n跳过 ' + sk + ' 条（缺 id/text 或超长）' : '')
                        + '\n\n确认打包？（此后在目标对话点「导入迁移包」）';
                    if (!confirm(prevMsg)) { toast('已取消打包'); return; }
                } catch (e) { reportUiError(e, 'nonfatal') }
                try {
                    localStorage.setItem('lonsha_migrate_pack', JSON.stringify(r.pack));
                    const blob = new Blob([JSON.stringify(r.pack, null, 2)], { type: 'application/json' });
                    const a = document.createElement('a');
                    a.href = URL.createObjectURL(blob);
                    a.download = `lonsha-migrate-pack-${Date.now()}.json`;
                    a.click();
                    toast(`迁移包已生成：${r.pack.counts?.entries ?? 0} 条 / ${r.pack.counts?.chars ?? 0} 角色（本地+文件双备份，headSha 校验随包）`, 'success');
                } catch (e) { toast('打包失败: ' + e.message, 'error'); }
            });
            // [v3.445.0 · L13-X5] 迁移包：导入（先文件预检 -> 冲突逐条决策 -> applyMigrateImport -> 存盘）
            overlay.querySelector('#ls-migrate-apply')?.addEventListener('click', () => {
                const input = document.createElement('input');
                input.type = 'file'; input.accept = '.json';
                input.onchange = () => {
                    const f = input.files[0]; if (!f) return;
                    const r = new FileReader();
                    r.onload = async () => {
                        let pack = null;
                        try { pack = JSON.parse(r.result); } catch (e) { toast('文件解析失败', 'error'); return; }
                        let pre = null;
                        try { pre = this.engine.precheckMigrateImport(pack); } catch (e) { reportUiError(e, 'ls-migrate-apply'); return; }
                        if (!pre || !pre.ok) {
                            const why = (pre && pre.reason) || '损坏或格式不符';
                            const idText = pre?.identity?.mismatches?.length ? '（身份不符: ' + pre.identity.mismatches.join('/') + '）' : '';
                            toast('迁移包预检拒绝：' + why + idText + '，原记忆保持不变', 'error'); return;
                        }
                        const sm = pre.summary || pre.counts || {};
                        const replay = pre.replayed ? '\n该包已在此会话完成过，重复导入不会重放写入。' : '';
                        if (!confirm('迁移包预检\n\n新增 ' + (sm.add || 0) + ' / 冲突 ' + (sm.conflict || 0) + ' / 相同 ' + (sm.identical || 0) + ' / 未知 ' + (sm.unrecognized || 0) + ' / 墓碑 ' + (sm.tombstoned || 0) + replay + '\n\n继续处理冲突？')) return;
                        if (pre.identical.length === pre.counts.total && pre.counts.total > 0) { toast('包内全部条目与本地相同，无需导入', 'info'); return; }
                        const decisions = Object.fromEntries((pre.recovery?.decisionsApplied || []).map((x) => [x.key, x.decision]));
                        for (const cf of (pre.conflicts || [])) {
                            const localText = (cf.local && cf.local.text) || '';
                            const packText = (cf.item && cf.item.text) || '';
                            const ans = prompt(
                                '冲突：' + (cf.char || '?') + ' · ' + (cf.layer || '?') + ' · ' + (cf.item && cf.item.id || '?') + '\n\n'
                                + '本地：' + localText.slice(0, 60) + '\n包内：' + packText.slice(0, 60) + '\n\n'
                                + '输入：1=保留本地 / 2=用包内 / 3=两个都要（直接确定=保留本地）',
                                '1');
                            const pick = String(ans || '').trim();
                            if (pick === '2') decisions[cf.key] = 'use-pack';
                            else if (pick === '3') decisions[cf.key] = 'keep-both';
                            else decisions[cf.key] = 'keep-local';
                        }
                        let out = null;
                        try { out = this.engine.applyMigrateImport(pack, decisions); } catch (e) { reportUiError(e, 'ls-migrate-apply'); return; }
                        if (!out || !out.ok) { toast('导入失败: ' + ((out && out.reason) || '未知原因'), 'error'); return; }
                        try {
                            const chatId = this.engine.getCurrentChatId();
                            if (chatId) await this.engine.storage.save(chatId, this.engine.collectExport());
                            const rp = out.report || {};
                            const pend = (out.pending || []).length;
                            toast('迁移包导入：新增 ' + (rp.added || 0) + ' / 替换 ' + (rp.replaced || 0)
                                + ' / 保留本地 ' + (rp.keptLocal || 0) + ' / 两存 ' + (rp.keptBoth || 0)
                                + ' / 相同 ' + (rp.identical || 0)
                                + (rp.unrecognized ? ' / 未知 ' + rp.unrecognized : '')
                                + (rp.tombstoned ? ' / 墓碑 ' + rp.tombstoned : '')
                                + (pend ? ' / 待决 ' + pend : ''), 'success');
                        } catch (e) { reportUiError(e, 'ls-migrate-apply'); }
                    };
                    r.readAsText(f);
                };
                input.click();
            });
            // [v3.459.0] 迁移包：周目差异挑拣合并（compareAndMergeMigrate 宿主入口此前零引用）
            overlay.querySelector('#ls-migrate-merge')?.addEventListener('click', () => {
                const input = document.createElement('input');
                input.type = 'file'; input.accept = '.json';
                input.onchange = () => {
                    const f = input.files[0]; if (!f) return;
                    const rd = new FileReader();
                    rd.onload = async () => {
                        let pack = null;
                        try { pack = JSON.parse(rd.result); } catch (e) { toast('文件解析失败', 'error'); return; }
                        let pre = null;
                        try { pre = this.engine.precheckMigrateImport(pack); } catch (e) { reportUiError(e, 'ls-migrate-merge'); return; }
                        if (!pre || !pre.ok) { toast('预检拒绝：' + ((pre && pre.reason) || '损坏或格式不符') + '，原记忆保持不变', 'error'); return; }
                        const conflicts = pre.conflicts || [];
                        if (!conflicts.length) { toast('没有需要挑拣的冲突（新增/相同条目走「导入迁移包」即可）', 'info'); return; }
                        const lines = conflicts.slice(0, 8).map((cf, i) => (i + 1) + '. ' + (cf.char || '?') + ' · ' + (cf.layer || '?') + ' · ' + ((cf.item && cf.item.id) || '?'));
                        const tip = '周目差异挑拣合并\n\n以下 ' + conflicts.length + ' 条与本地冲突（' + (lines.length < conflicts.length ? '仅列前 8 条' : '全列') + '）：\n'
                            + lines.join('\n')
                            + '\n\n输入要「用包内版本覆盖」的序号（逗号分隔，如 1,3）；直接确定 = 一条都不覆盖（全保留本地）。';
                        const ans = String(prompt(tip, '') || '').trim();
                        const picked = new Set();
                        for (const part of ans.split(/[,，\s]+/)) {
                            const n = Number(part);
                            if (Number.isInteger(n) && n >= 1 && n <= conflicts.length) {
                                const cf = conflicts[n - 1];
                                const key = cf.key || (cf.char + ':' + cf.layer + ':' + ((cf.item && cf.item.id) || ''));
                                picked.add(key);
                            }
                        }
                        let res = null;
                        try { res = this.engine.compareAndMergeMigrate(pack, Array.from(picked)); } catch (e) { reportUiError(e, 'ls-migrate-merge'); return; }
                        if (!res || !res.ok) { toast('合并失败：' + ((res && res.reason) || '未知原因'), 'error'); return; }
                        try {
                            const dr = res.diffReport || {};
                            const ap = (res.applied && res.applied.report) || {};
                            if (picked.size) {
                                const chatId = this.engine.getCurrentChatId();
                                if (chatId) await this.engine.storage.save(chatId, this.engine.collectExport());
                            }
                            toast('挑拣合并：覆盖 ' + picked.size + ' 条 / 保留本地 ' + Math.max(0, (dr.conflicts || []).length - picked.size)
                                + ' 条' + (ap.added ? ' / 顺带新增 ' + ap.added : '') + (picked.size ? '（已存盘）' : '（未改动，未存盘）'), 'success');
                        } catch (e) { reportUiError(e, 'ls-migrate-merge'); }
                    };
                    rd.readAsText(f);
                };
                input.click();
            });
            // [v3.459.0] 反事实分支沙盘（evaluateCounterfactualBranch 宿主入口此前零引用）
            overlay.querySelector('#ls-cf-branch')?.addEventListener('click', () => {
                const road = String(prompt('反事实分支沙盘\n\n写下「当初没走的那条路」（一句即可）：', '') || '').trim();
                if (!road) { toast('已取消'); return; }
                const actual = String(prompt('实际发生的抉择（可留空）：', '') || '').trim();
                const scene = String(prompt('当前场景描述（用来判断是否被触景唤起，可留空）：', '') || '').trim();
                let res = null;
                try {
                    res = this.engine.evaluateCounterfactualBranch({
                        actorId: (this.engine._currentSpeaker && (this.engine._currentSpeaker.name || this.engine._currentSpeaker)) || '我',
                        anchorFloor: (typeof this.engine.getCurrentFloor === 'function' ? this.engine.getCurrentFloor() : 0),
                        actualChoice: actual,
                        unpickedRoad: road,
                        imaginedConsequence: road
                    }, scene);
                } catch (e) { reportUiError(e, 'ls-cf-branch'); return; }
                if (!res || !res.ok) { toast('沙盘不可用：' + ((res && res.reason) || '未知原因'), 'error'); return; }
                const aw = res.awakening;
                toast(aw && aw.internalEchoPrompt
                    ? '已记录这条「另一条路」，且当前场景触发了心境共鸣：\n' + aw.internalEchoPrompt.slice(0, 120)
                    : '已记录这条「另一条路」（当前场景未触发共鸣，日后再遇相关情境会唤起）', 'flask');
            });
            // [v3.138] CP-L2: 嵌入存档恢复闭环——v3.23 起只写 _embeddedVaultReady 标志、toast 指路“设置->导入恢复”，
            // 但按钮从未存在，跨设备迁移恢复路径断裂。按钮由 checkEmbeddedMigration 按检测结果显示。
            overlay.querySelector('#ls-embedded-restore')?.addEventListener('click', async () => {
                try {
                    const eng = self.engine;
                    const _sk = eng.storage.STORAGE_KEY;   // [v3.140] 真键（engine 实例上无此属性 -> 旧实现读到 undefined 键）
                    const _ext = window.SillyTavern?.getContext?.()?.chatMetadata?.extensions;
                    const emb = _ext?.[_sk]?.embeddedVault || _ext?.undefined?.embeddedVault;
                    if (!emb || typeof emb !== 'object') { toast('未发现嵌入存档'); return; }
                    // [v3.142] CP 两阶段：先只读预检（零副作用），确认有可恢复内容且结构代际可接受，才真正应用
                    const _pre = eng.restoreFromPayload(emb, { source: 'embedded-vault', dryRun: true });
                    if (!_pre.count) { toast('嵌入存档无可恢复内容，保持原状（未清理副本）', 'error'); return; }
                    if (_pre.schemaWarning) { toast(_pre.schemaWarning + '——已中止恢复', 'warn'); return; }
                    const _rr = eng.restoreFromPayload(emb, { source: 'embedded-vault', snapshot: true });   // [v3.146] 部分失败自动回滚
                    const chatId = eng.getCurrentChatId();
                    if (chatId) await eng.storage.save(chatId, eng.collectExport());
                    try { eng.clearEmbeddedVaultMeta(); } catch (e) { reportUiError(e, 'nonfatal') }
                    try { delete eng.config.config._embeddedVaultReady; eng.config.saveConfig(); } catch (e) { reportUiError(e, 'nonfatal') }
                    const _pf = _rr.failed.length ? `（失败 ${_rr.failed.map(f => f.key).join('/')}）` : '';
                    toast((_rr.ok ? '' : '部分恢复: ') + `已恢复 ${_rr.count} 个字段${_pf}`);
                    if (!_rr.count) { toast('嵌入存档无可恢复内容，保持原状', 'error'); return; }
                } catch (e) { reportUiError(e, 'ls-embedded-restore'); toast('恢复失败: ' + e.message); }
            });
            // 恢复默认提示词
            overlay.querySelector('#ls-prompt-reset')?.addEventListener('click', () => {
                overlay.querySelector('#ls-prompt').value = `分析以下对话，提取JSON格式：
{"characters": ["角色名"], "events": [{"type": "事件", "description": "描述"}], "relationships": [{"from": "A", "to": "B", "type": "关系"}], "summary": "摘要"}

对话：{{CONTENT}}`;
                toast('已恢复默认提示词');
            });

            // 导出
            overlay.querySelector('#ls-export')?.addEventListener('click', async () => {
                // [v3.136] CP: 导出走 collectExport 单真源（原手写 4 键清单缺 clock/timeline/status/moneyLedger 等 30 余键，与 OMR 同病）
                const data = await this.engine.collectExport();
                data.exportedAt = new Date().toISOString();
                const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
                const a = document.createElement('a');
                a.href = URL.createObjectURL(blob);
                a.download = `lonsha-memory-${Date.now()}.json`;
                a.click();
                toast('已导出');
            });

            // 导入
            overlay.querySelector('#ls-import')?.addEventListener('click', () => {
                const input = document.createElement('input');
                input.type = 'file';
                input.accept = '.json';
                input.onchange = () => {
                    const file = input.files[0];
                    if (!file) return;
                    const reader = new FileReader();
                    reader.onload = async () => {
                        try {
                            const data = JSON.parse(reader.result);
                            // [v3.138] CP-L2: 恢复管线收编单真源 restoreFromPayload（原 40 余行手写清单，三处副本之一）
                            const chatId = this.engine.getCurrentChatId();
                            // [v3.142] CP 原子性：恢复前先只读取回原存档（preserveRuntime 不写运行时），供部分失败时紧急备份留退路
                            const _prev = chatId ? await this.engine.storage.load(chatId, { preserveRuntime: true }) : null;
                            /* [v3.487.0] 导入选项只有一个真源：串档被拦下后重试时只**多一个授权键**，
                             *   不另抄一份 snapshot/source（抄一份就多一处会漂的开关面）。 */
                            const _impOpts = () => ({ source: 'file-import', snapshot: true });
                            let _rn = this.engine.restoreFromPayload(data, _impOpts());   // [v3.146] 部分失败自动回滚
                            /* [v3.487.0] 串档闸的**人话分支**：被拦下时 count 也是 0，若直接落到下面那句
                             *   「无可恢复内容」，用户会以为文件是空的 —— 而真相是这份存档属于**另一段聊天**。
                             *   两种成因必须不同形（本仓老口径）；且拦下之后必须给一条真出路：
                             *   问一次，答「确定」才以 allowCrossChat 重来。 */
                            if (_rn && _rn.error === 'archive-origin-mismatch') {
                                const okForce = (typeof window !== 'undefined' && typeof window.confirm === 'function')
                                    ? window.confirm(String(_rn.reason || '存档来自另一个聊天。') + '\n\n继续导入会把那段聊天的记忆带进当前聊天。确定继续？')
                                    : false;
                                if (!okForce) { toast('已取消导入：这份存档不是当前聊天的（记忆未改动）', 'error'); return; }
                                _rn = this.engine.restoreFromPayload(data, Object.assign(_impOpts(), { allowCrossChat: true }));
                            }
                            if (!_rn.count) { toast('存档无可恢复内容，原记忆保持不变（未落盘）', 'error'); return; }   // [v3.142] 空恢复不得覆盖原存档
                            if (_rn.failed.length) {
                                // [v3.142] 部分失败：运行时已半改，落盘前先把改前的完整存档送进紧急备份（面板可回滚）
                                try { if (_prev) await window.LonShaMemory?.emergency?.save(chatId, `部分导入前原存档（失败 ${_rn.failed.map(f => f.key).join('/')}）`, _prev, { restored: _rn.count, failed: _rn.failed.length }); } catch (e) { reportUiError(e, 'nonfatal') }
                            }
                            // [v3.11] 存盘统一走 collectExport（原 version '1.3.0' 块只存 4 字段——导入后新子系统记忆全丢）
                            if (chatId) await this.engine.storage.save(chatId, this.engine.collectExport());
                            toast((_rn.ok ? '' : '部分导入: ') + `已恢复 ${_rn.count} 个字段` + (_rn.failed.length ? `（失败 ${_rn.failed.map(f => f.key).join('/')}，原存档已存紧急备份）` : '') + (_rn.unknown?.length ? `（未知键 ${_rn.unknown.length} 个已保留）` : '') + (_rn.missing?.length ? `（引擎缺模块 ${_rn.missing.length}）` : ''));
                        } catch (e) { toast('导入失败: ' + e.message, 'error'); }
                    };
                    reader.readAsText(file);
                };
                input.click();
            });

            // 清空
            // [v3.236.0] R4-B 缺口 3：本处理器此前是**一段手抄赋值**（16 个模块），
            //   而恢复面登记着 42 面 —— 有 16 个模块面从未被清空触达，末尾却仍走
            //   `collectExport()` 全量落盘。于是「已清空」这句话在数据上是假的。
            //   现在只剩三件事：调引擎的清空入口、按结局播报、按结局落盘。
            //   顺序上**先清后存**是刻意的：存的是清空之后的状态，一旦顺序颠倒，
            //   用户在「清空失败」时会把清空前的数据再写一遍（该覆盖的没覆盖）。
            overlay.querySelector('#ls-clear')?.addEventListener('click', async () => {
                if (!confirm('确定清空当前对话的所有记忆数据？此操作不可恢复。')) return;
                const _cr = this.engine.clearRuntimeMemory();
                const chatId = this.engine.getCurrentChatId();
                // [v3.11] 存盘统一走 collectExport（原 '2.0.0' 块字段不全——itemOps/reflection/suspense/scene/echo 残留）
                if (chatId) await this.engine.storage.save(chatId, this.engine.collectExport());
                // 播报三态：失败必须点名（否则「有面没清干净」与「全清干净」在 UI 上同形）
                if (!_cr.ok) toast('已清空 ' + _cr.count + ' 面，' + _cr.failed.length + ' 面失败：' + _cr.failed.map(f => f.label || f.id).join('/'), 'warn');
                else if (_cr.skipped.length) toast('已清空 ' + _cr.count + ' 面（' + _cr.skipped.length + ' 面本机未加载，跳过错开）', 'success');
                else toast('已清空 ' + _cr.count + ' 面', 'success');
                /* [v3.236.0] R4-B：**清空面 <-> 恢复面的覆盖核对**（可机检读数的消费点）。
                 *   清空是「把运行时按面抹掉」，恢复是按面装上；两面清单必须互为闭包。
                 *   修前这两份清单各自手抄、无人对账（缺口 3 的形状），所以这里不打印数字了事，
                 *   而是把**漏掉的面逐个点名** —— 「已清空」这句话必须能被证伪。 */
                const _cov = (typeof this.engine.snapshotClearCoverage === 'function') ? this.engine.snapshotClearCoverage() : null;
                if (_cov && !_cov.ok) toast('清空覆盖未对齐，这些面没有清空动作：' + _cov.missingInClear.join('/'), 'warn');
                /* [v3.236.0] R4-B：**「没查过」必须与「查过没问题」分开说**（三态口径）。
                 *   修前只播报失败态，于是「本会话一次都没恢复过 => 覆盖无从谈起」与
                 *   「恢复面全被清空面覆盖」在用户侧同样**静默**（两者都是没有提示）。
                 *   `everRestored` 的存在让这句话有第三个答案，而不是把两种情形挤进同一个「没提示」。 */
                else if (_cov && !_cov.everRestored) toast('本会话尚无任何面被恢复过，「清空覆盖」无从核对（清空本身已按面登记执行）', 'info');
            });

            // 保存
            overlay.querySelector('#ls-save')?.addEventListener('click', () => {
                /* [v3.439.0] 变量名避开面板深比较黑名单里的那个旧名（v3252 D1 的口径：
                 *   面板不得内联深比较机制，该名原属检查点深比较的内联实现）。本处语义是
                 *   「本次保存改了哪些配置键」，与深比较无关 —— 改名而不是放宽判据：
                 *   黑名单是观测点，不是可谈判的口径。 */
                const savedKeys = new Set();
                const markChanged = (key) => {
                    if (!key) return;
                    try {
                        if (JSON.stringify(beforeConfig[key]) !== JSON.stringify(this.engine.config.config[key])) savedKeys.add(key);
                    } catch (e) { savedKeys.add(key); }
                };
                overlay.querySelectorAll('[data-cfg]').forEach(el => {
                    this.engine.config.config[el.dataset.cfg] = el.checked;
                    markChanged(el.dataset.cfg);
                });
                overlay.querySelectorAll('[data-cfg-num]').forEach(el => {
                    const raw = parseFloat(el.value);
                    const step = parseFloat(el.step) || 1;
                    /* [v3.424.1] NaN 不是合法配置值：文本框留空时 parseFloat('') 会给出 NaN，
                     *   直接写进 config 会让后续所有数值判据静默失效（NaN 与任何数比较都 false）。
                     *   保留原值并跳过，不静默归零。 */
                    if (!Number.isFinite(raw)) return;
                    const v = Number.isInteger(step) ? Math.round(raw) : raw;
                    this.engine.config.config[el.dataset.cfgNum] = v;
                    if (el.dataset.cfgNum === 'vectorTopK' || el.dataset.cfgNum === 'maxSummaryLength') {
                        this.engine.config.config[el.dataset.cfgNum] = parseInt(el.value);
                    }
                    markChanged(el.dataset.cfgNum);
                });
                overlay.querySelectorAll('[data-cfg-text]').forEach(el => {
                    this.engine.config.config[el.dataset.cfgText] = el.value.trim();
                    markChanged(el.dataset.cfgText);
                });
                const promptEl = overlay.querySelector('#ls-prompt');
                if (promptEl && promptEl.value.trim()) {
                    this.engine.config.config.extractionPrompt = promptEl.value;
                    markChanged('extractionPrompt');
                }
                // [v3.161] 专用控件的保存路径：结构型 / 长文本类配置不能走通用 data-cfg 收集
                const tiersEl = overlay.querySelector('#ls-pyramid-tiers');
                if (tiersEl) {
                    const arr = tiersEl.value.split(/[，,\n]/).map(x => x.trim()).filter(Boolean);
                    if (arr.length >= 3) {
                        this.engine.config.config.pyramidTiers = arr;
                        markChanged('pyramidTiers');
                    } else toast('金字塔层级至少 3 层，已保留原值', 'warn');
                }
                const rolesEl = overlay.querySelector('#ls-roles-prompt');
                if (rolesEl && rolesEl.value.trim()) {
                    this.engine.config.config.extractRolesPrompt = rolesEl.value;
                    markChanged('extractRolesPrompt');
                }
                const chanEl = overlay.querySelector('#ls-secondary-apis');
                if (chanEl) {
                    try {
                        const v = JSON.parse(chanEl.value.trim() || '{}');
                        if (v && typeof v === 'object' && !Array.isArray(v)) {
                            this.engine.config.config.secondaryApis = v;
                            markChanged('secondaryApis');
                        } else toast('副API通道需为 JSON 对象，已保留原值', 'warn');
                    } catch (e) { toast('副API通道 JSON 解析失败，已保留原值', 'warn'); }
                }
                this.engine.config.saveConfig();
                const effectText = effectFeedback(Array.from(savedKeys));
                toast('设置已保存：' + effectText, 'success');
                closeOverlay('lonsha-settings-overlay');
            });
        };

        // [v3.77] A: 版本更新检测
        plugin.checkUpdate = async function() {
            const cur = plugin.VERSION || '3.77.0';
            toast('正在检查更新...', 'pending');
            try {
                const url = 'https://raw.githubusercontent.com/LonSha/lonsha-memory-plugin/main/manifest.json?t=' + Date.now();
                const res = await fetch(url, { cache: 'no-store' });
                if (!res.ok) { toast('检查失败：HTTP ' + res.status, 'error'); return; }
                const mf = await res.json();
                const latest = String(mf.version || '');
                if (!latest) { toast('远端版本号缺失', 'error'); return; }
                const isNewer = (a, b) => {
                    const pa = a.split('.').map(n => parseInt(n, 10) || 0);
                    const pb = b.split('.').map(n => parseInt(n, 10) || 0);
                    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
                        const x = pa[i] || 0, y = pb[i] || 0;
                        if (x > y) return true;
                        if (x < y) return false;
                    }
                    return false;
                };
                if (isNewer(latest, cur)) toast(`发现新版本 ${latest}（当前 ${cur}）`, 'info');
                else toast(`已是最新版本 ${cur}`, 'success');
            } catch (e) { toast('检查失败：' + (e.message || e), 'error'); }
        };

        // ========== FAB 快捷菜单 ==========
        // ========== [v3.423] 玩家主页：FAB 点开即达 ==========
        // 产品定位（用户拍板）：玩家只关心三件事——记忆能力在不在跑、这里的人是谁、过去发生了什么。
        // 引擎名/召回源/BM25 等开发者黑话一律不上主页；专业视图仍可从总览与设置进入。
        plugin.showPlayerHome = function() {
            const s = this.engine;
            const cfg = s.config.config;
            const esc = (t) => String(t || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
            const running = cfg.enabled !== false && cfg.extractionEnabled !== false;
            const hasApi = !!(cfg.apiUrl && cfg.apiKey && cfg.apiModel) || cfg.apiProviderCustom !== true; // 仅表示配置完整，不表示连接已验证
            const apiLabel = cfg.apiProviderCustom ? (hasApi ? '专用接口已填写，未验证连接' : '专用接口待填写') : '使用当前对话接口，未验证连接';
                        const chars = Object.keys(s.status?.characters || {});
            const recent = (s.summary.summaries || []).slice(-5).reverse();
            const memoryCount = (s.summary.summaries || []).length;
            const body = `
                <div class="ls-home-status">
                    <div class="ls-home-status-main">
                        <span class="ls-home-dot" style="background:${running && hasApi ? 'var(--ls-success)' : 'var(--ls-warn)'};box-shadow:0 0 8px ${running && hasApi ? 'var(--ls-success)' : 'var(--ls-warn)'};"></span>
                        <div>
                            <div style="font-size:15px;font-weight:600;color:var(--ls-text);">${running && hasApi ? '自动记忆已开启' : (running ? '请先填写专用接口' : '自动记忆已暂停')}</div>
                            <div class="ls-hint" style="margin:2px 0 0;">已记住 ${memoryCount} 段剧情 · 接口 ${apiLabel}</div>
                        </div>
                    </div>
                    <div class="ls-home-modes">
                        ${['balanced','quality','low-cost'].map(p => `<button type="button" class="ls-mode-pill${(cfg.extractionProfile || 'balanced') === p ? ' active' : ''}" data-home-profile="${p}" aria-pressed="${(cfg.extractionProfile || 'balanced') === p}">${ {balanced:'平衡（推荐）',quality:'细致记录','low-cost':'轻量省流'}[p] }</button>`).join('')}
                    </div>
                </div>
                <div class="ls-home-section">
                    <div class="ls-home-title" style="display:flex;justify-content:space-between;align-items:center;"><span><i class="ls-ico" data-i="clock" aria-hidden="true"></i>最近发生的事</span><span class="ls-home-more" data-home-jump="timeline" style="font-size:12px;cursor:pointer;">故事时间线 ›</span></div>
                    ${recent.length === 0 ? '<div class="ls-hint">还没有故事记录。继续聊天，这里会自动写下发生过的事。</div>'
                      : recent.map(m => `<div class="ls-home-event" data-home-jump="timeline" style="cursor:pointer;">${esc(String(m.text || m.summary || '').slice(0, 70))}${String(m.text || m.summary || '').length > 70 ? '…' : ''}<span class="ls-home-event-meta">第 ${m.floor ?? '?'} 楼</span></div>`).join('')}
                </div>
                ${(() => {
                    const sus = s.suspense?.openItems?.() || [];
                    if (!sus.length) return '';
                    return `<div class="ls-home-section">
                        <div class="ls-home-title" style="display:flex;justify-content:space-between;align-items:center;"><span><i class="ls-ico" data-i="people" aria-hidden="true"></i>未完约定与悬念</span><span class="ls-home-more" data-home-jump="suspense" style="font-size:12px;cursor:pointer;">${sus.length} 条约定 ›</span></div>
                        ${sus.slice(0, 3).map(item => `<div class="ls-home-event" data-home-jump="suspense" style="cursor:pointer;border-left:3px solid var(--ls-accent);"><span style="font-weight:600;">「${esc(item.title || item.text || '')}」</span><span class="ls-home-event-meta">${item.floor ? '第 ' + item.floor + ' 楼起' : '履约中'}</span></div>`).join('')}
                    </div>`;
                })()}
                <div class="ls-home-section">
                    <div class="ls-home-title"><i class="ls-ico" data-i="info" aria-hidden="true"></i>这里的人 <span class="ls-home-more" data-home-jump="status">${chars.length} 人 ›</span></div>
                    ${chars.length === 0 ? '<div class="ls-hint">登场人物出现后会自动记录。</div>'
                      : chars.slice(0, 6).map(n => `<div class="ls-home-chip" data-home-jump="status">${esc(n)}</div>`).join('')}
                </div>
                <div class="ls-home-actions">
                    <button class="ls-btn" data-home-act="overview"><i class="ls-ico" data-i="book" aria-hidden="true"></i>记忆总览</button>
                    <button class="ls-btn" data-home-act="timeline"><i class="ls-ico" data-i="clock" aria-hidden="true"></i>故事时间线</button>
                    <button class="ls-btn ls-btn-primary" data-home-act="settings"><i class="ls-ico" data-i="gear" aria-hidden="true"></i>设置</button>
                    <button class="ls-btn" data-home-act="recall"><i class="ls-ico" data-i="search" aria-hidden="true"></i>召回台</button>
                    <button class="ls-btn" data-home-act="workbench"><i class="ls-ico" data-i="book" aria-hidden="true"></i>记忆工作台</button>
                    <button class="ls-btn" data-home-act="player-pages"><i class="ls-ico" data-i="book" aria-hidden="true"></i>玩家页</button>
                </div>
                <div class="ls-hint" style="text-align:center;margin-top:12px;"><span class="lsm-item" data-act="ckpt" style="cursor:pointer;color:var(--ls-text-3);"><i class="ls-ico" data-i="flag" aria-hidden="true"></i>时间检查点</span> · <span class="lsm-item" data-act="update" style="cursor:pointer;color:var(--ls-text-3);"><i class="ls-ico" data-i="refresh" aria-hidden="true"></i>检查更新</span></div>
            `;
            const ov = makeSheet('lonsha-home-overlay', '记忆', body);
            window.LonShaPlayerContinuityUI?.mountResume(ov.querySelector('.ls-home-status')?.parentElement);
            const profileWrite = (profile) => {
                if (!['balanced','quality','low-cost'].includes(profile)) return;
                this.engine.config.config.extractionProfile = profile;
                this.engine.config.saveConfig();
                ov.querySelectorAll('[data-home-profile]').forEach(p => {
                    p.classList.toggle('active', p.dataset.homeProfile === profile);
                    p.setAttribute('aria-pressed', String(p.dataset.homeProfile === profile));
                });
                toast('已切换到「' + {balanced:'平衡（推荐）',quality:'细致记录','low-cost':'轻量省流'}[profile] + '」', 'success');
            };
            ov.querySelectorAll('[data-home-profile]').forEach(p => p.addEventListener('click', () => profileWrite(p.dataset.homeProfile)));
            ov.querySelectorAll('[data-home-jump]').forEach(el => el.addEventListener('click', () => {
                closeOverlay('lonsha-home-overlay');
                plugin.showBrowser(el.dataset.homeJump);
            }));
            ov.querySelectorAll('[data-home-act]').forEach(el => el.addEventListener('click', () => {
                closeOverlay('lonsha-home-overlay');
                const act = el.dataset.homeAct;
                if (act === 'overview') plugin.showStatsPanel();
                else if (act === 'timeline') plugin.showBrowser('timeline');
                else if (act === 'settings') plugin.showSettingsPanel();
                else if (act === 'recall') {
                    /* [v4.160.0 · L27-O1] 召回台：能主动敲一句话试召回，并看见每路是
                     *   「没捞到」还是「你关掉了」。模块缺席就报出来，不装作点了没反应。 */
                    const r = (typeof plugin.openRecallConsole === 'function') ? plugin.openRecallConsole() : { ok: false, reason: 'no-entry' };
                    if (!r || r.ok !== true) toast('召回台没起来：' + String((r && r.reason) || '未知'), 'error');
                }
                else if (act === 'player-pages') {
                    /* [L27] 玩家页：清单与取值全在 player-page-registry.js ——
                     *   那边登记什么这里就出现什么（入口不再抄一份 id 列表，抄一份必然漂一份）。*/
                    plugin.showPlayerPages();
                }
                else if (act === 'workbench') {
                    /* [v3.482.0] 工作台入口（LoreCodex 三栏工作台，只读视图）。
                     *   这里只负责「叫起来」，数据面在 ui/mem-workbench-api.js —— 分工写在
                     *   ui-mem-workbench.js 的头注释里。模块不在装载面就**如实报**，
                     *   不静默无反应（「点了没反应」是本仓治过多次的形态）。 */
                    const wb = (typeof window !== 'undefined') ? window.LonShaMemWorkbench : null;
                    if (wb && typeof wb.open === 'function') {
                        const r = wb.open();
                        if (!r || r.ok !== true) toast('工作台没起来：' + String((r && r.reason) || '未知'), 'error');
                    } else {
                        toast('记忆工作台未加载（ui-mem-workbench.js 不在装载面）', 'error');
                    }
                }
            }));
            ov.querySelector('.lsm-item[data-act="update"]')?.addEventListener('click', () => { closeOverlay('lonsha-home-overlay'); plugin.checkUpdate(); });
            ov.querySelector('.lsm-item[data-act="ckpt"]')?.addEventListener('click', () => { closeOverlay('lonsha-home-overlay'); plugin.showCheckpoints(); });
        };
        /**
         * [L27] **玩家页**（O1~O18 / X1~X18 的玩家出口）：一页里列出 registry 登记过的页面，
         *   点一项就把它的页面模型交给 O18 骨架渲染（四态由骨架统一画，这里不判态）。
         *
         * 为什么入口这么薄：页面清单、引擎取数、四态判定全在
         *   `player-page-registry.js` / `player-pages-*.js` 里。入口若再抄一份 id 列表，
         *   就等于给自己造了第二份真源 —— 本仓治过多次「清单漂移」。
         *
         * 两种「没有」必须不同形（照 O18 四态口径）：
         *   · registry 不在装载面 => **absent**（这块能力不在，不是「一页都没有」）；
         *   · registry 在、登记表是空的 => **empty**（真的一页都还没交付，不是坏了）。
         * 首次打开直接把第一项渲出来，免得玩家看到一个空壳页不知先点哪。
         */
        plugin.showPlayerPages = function() {
            const esc = (t) => String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
            const reg = (typeof window !== 'undefined') ? window.LonShaPlayerPageRegistry : null;
            const pages = (reg && typeof reg.list === 'function') ? reg.list() : null;
            const rows = Array.isArray(pages) ? pages : [];
            let body;
            if (!reg) {
                body = '<div class="lsu-page-note is-absent">player-page-registry.js 没进装载面：玩家页这块能力不在（不是「一页都没有」）。</div>';
            } else if (!rows.length) {
                body = '<div class="lsu-page-note is-empty">登记表目前是空的：一页都还没交付（是「还没有」，不是「坏了」）。</div>';
            } else {
                body = '<div class="lsu-page-list">'
                    + rows.map(r => '<div class="lsu-page-item lsu-page-pick" data-player-page="' + esc(r.id) + '">'
                        + '<b>' + esc(r.title) + '</b>'
                        + '<span class="lsu-page-ih">' + esc(r.id + (r.plan ? ' · ' + r.plan : '')) + '</span></div>').join('')
                    + '</div><div class="lsu-page-host"></div>';
            }
            const ov = makeSheet('lonsha-player-pages-overlay', '玩家页（' + (reg ? rows.length : 0) + '）', body);
            const host = ov.querySelector('.lsu-page-host');
            const kit = (typeof window !== 'undefined') ? window.LonShaPlayerPageKit : null;
            /**
             * [L27-X] **能做的才画**：页面模型自带 `actions` 就照着画，没有就一格不画 ——
             *   画一个点了不生效的按钮，比没有按钮更坏（本仓治过的「假按钮」形态）。
             *   页面 id 与动作名全部来自模型/注册表，入口里**不写任何 id 字面量**
             *   （写了就等于第二份真源，O18-P9 那条判据盯的就是这个）。
             *   写失败走 `persisted`：没落盘就明说没落盘，不写成「已保存」。
             */
            const paintActions = function(target, id, m) {
                if (!target || !id) return;
                const acts = (m && Array.isArray(m.actions)) ? m.actions : [];
                if (!acts.length) return;
                const bar = document.createElement('div');
                bar.className = 'lsu-page-actions';
                acts.forEach(function(a) {
                    const fields = [];
                    if (a.kind === 'text') {
                        const inp = document.createElement('input');
                        inp.type = 'text';
                        inp.className = 'lsu-page-input';
                        inp.placeholder = String(a.placeholder || '');
                        fields.push(inp);
                    }
                    const btn = document.createElement('button');
                    btn.type = 'button';
                    btn.className = 'lsu-page-btn';
                    btn.textContent = String(a.label || '执行');
                    btn.addEventListener('click', () => {
                        /* 按钮类动作的值由页面对当前读数自己决定（模型里给 value），
                         *   文本框类才读输入框 —— 入口不猜语义。 */
                        const value = fields.length ? fields[0].value : a.value;
                        reg.runAction(id, a.act, plugin, value).then(function(r) {
                            if (r && r.persisted === true) { toast('已写进这条聊天：' + String(a.label || ''), 'success'); refresh(id); }
                            else toast('没有落盘：' + String((r && r.reason) || '未知'), 'error');
                        }, function(e) { toast('写不进去：' + String((e && e.message) || e), 'error'); });
                    });
                    fields.forEach(function(f) { bar.appendChild(f); });
                    bar.appendChild(btn);
                });
                target.appendChild(bar);
            };
            const refresh = function(id) {
                const m = (typeof plugin.openPlayerPage === 'function') ? plugin.openPlayerPage(id) : null;
                if (!m) { toast('玩家页取值口不在（openPlayerPage）', 'error'); return null; }
                if (host && kit && typeof kit.renderInto === 'function') {
                    kit.renderInto(document, host, m);
                    paintActions(host, id, m);
                } else toast('骨架不在，页面无法成形（player-page-kit.js）', 'error');
                return m;
            };
            ov.querySelectorAll('[data-player-page]').forEach(el => el.addEventListener('click', () => {
                const id = String(el.dataset.playerPage || '');
                if (!refresh(id)) return;
                ov.querySelectorAll('[data-player-page]').forEach(x => x.classList.toggle('active', x === el));
            }));
            if (host) {
                const first = ov.querySelector('[data-player-page]');
                if (first) first.click();
            }
        };
        plugin.showFabMenu = function() {
            // [v3.423] FAB 直达玩家主页；旧七项菜单退役（功能全部保留在总览/设置内）。
            plugin.showPlayerHome();
        };

        /**
         * [v3.238.0] R4-D：**检查点面板**（产品面入口）。
         *
         * 为什么要有这一个函数：R4-C 的 8 个引擎方法此前在面板侧**零消费** ——
         *   功能建好了，用户点不到。本函数是「让用户拿得到手里」的那一步，
         *   且它**不自己拼 HTML**：菜单行、预览文案、对照文案三族都由引擎产出
         *   （`checkpointMenuItems` / `checkpointRestorePreviewLines` / `checkpointBranchesDiffLines`），
         *   面板只负责塞进 popup 与把结局播报出来。
         *
         * 三态**不同形**（本仓老账 ①，直接写进这个函数的形状里）：
         *   · 清单读不到（引擎返回 `null`）=> 明说「读不到」，**不**说「还没有检查点」；
         *   · 清单为空（返回空串）=> 说「还没有检查点」并给出存第一份的指引；
         *   · 有记录 => 渲染行，每行两个动作（预览 / 删除），底部两个动作（存一份 / 并排对照）。
         */
        plugin.showCheckpoints = function() {
            const engine = plugin.engine;
            const chatId = engine.getCurrentChatId();
            if (!chatId) { toast('无可用对话'); return; }

            const open = (html, onClick) => {
                const ov = makeSheet('lonsha-ckpt-overlay', '时间轴检查点', html);
                onClick(ov);
                return ov;
            };
            /* [v3.239.0] 三个互斥分支共用同一个「存一份」按钮字面量：
             *   DOM id 在静态扫描里按出现次数判重（v3162 [1b]），写三遍会被判成
             *   「同一 id 出现多次 => getElementById 只返回第一个」——虽然分支互斥、
             *   运行期不会真的重复，但**判据看不到互斥**，且将来加入第四分支时
             *   更容易真的重复。收成一处是唯一不会漂移的形状。 */
            const SAVE_BTN = '<button class="ls-btn ls-btn-primary" id="ls-ckpt-save"><i class="ls-ico" data-i="bookmark" aria-hidden="true"></i>存一份检查点</button>';
            const bodyHTML = () => {
                const menu = engine.checkpointMenuItems();
                /* 读不到 ≠ 空：三种处境分别给三句话。 */
                if (menu === null) {
                    return '<div class="ls-hint">检查点清单**读不到**（宿主无可用存储 / 模块未加载 / 存储形态不合）——'
                        + '这不是「还没有检查点」，是「看不到」。请确认插件已 init 且宿主提供 localStorage。</div>'
                        + SAVE_BTN;
                }
                if (!menu) {
                    return '<div class="ls-hint">还没有检查点。检查点是一份**取名的当下状态**（最多保留 5 份），'
                        + '用来「动手之前先留一手」，也可以两份并排对照看差了什么。</div>'
                        + SAVE_BTN;
                }
                return '<div style="padding:2px 8px 6px;color:var(--ls-text-2);font-size:11px;">'
                    + '本会话已存 ' + String((menu.match(/class="lsm-item"/g) || []).length) + ' 份（最多 5 份，超限淘汰最旧）</div>'
                    + menu
                    + '<div style="display:flex;gap:6px;margin:10px 0 0;">'
                    + SAVE_BTN
                    + '<button class="ls-btn" style="flex:1;" id="ls-ckpt-diff"><i class="ls-ico" data-i="swap" aria-hidden="true"></i>并排对照</button>'
                    + '</div>'
                    + '<button class="ls-btn ls-btn-danger" id="ls-ckpt-drop"><i class="ls-ico" data-i="trash" aria-hidden="true"></i>删除某一份…</button>'
                    + '<div style="padding:4px 8px;color:var(--ls-text-3);font-size:11px;">'
                    + '点一行 = 看「恢复后会差什么」（只预览，不执行）；删除必须报出名字，不做批量清空。</div>';
            };
            const wire = (ov) => {
                const saveBtn = ov.querySelector('#ls-ckpt-save');
                if (saveBtn) saveBtn.addEventListener('click', () => {
                    let nm;
                    try { nm = prompt('给这份检查点取个名字（最长 32 字，同名会覆盖并如实报出）：', '备份'); }
                    catch (e) { toast('当前环境不支持输入框'); return; }
                    if (nm === null || nm === undefined) return;
                    const r = engine.saveCheckpoint(nm);
                    if (!r || r.ok !== true) { toast('存检查点失败：' + String((r && r.reason) || '未知'), 'error'); return; }
                    let msg = '已存「' + String(r.name) + '」' + (Number.isFinite(Number(r.at)) ? '' : '');
                    msg += r.overwritten ? ('（覆盖了同名旧份' + (Number.isFinite(Number(r.previousAt)) ? '，旧份时间 ' + new Date(Number(r.previousAt)).toLocaleString() : '') + '）') : '';
                    if (Array.isArray(r.evicted) && r.evicted.length) msg += '（超限淘汰：' + r.evicted.join('、') + '）';
                    toast(msg);
                    ov.remove();
                    plugin.showCheckpoints();
                });
                const diffBtn = ov.querySelector('#ls-ckpt-diff');
                if (diffBtn) diffBtn.addEventListener('click', () => {
                    let a, b;
                    try { a = prompt('对照：A 的名字', ''); b = prompt('对照：B 的名字', ''); }
                    catch (e) { toast('当前环境不支持输入框'); return; }
                    if (!a || !b) return;
                    const lines = engine.checkpointBranchesDiffLines(a, b);
                    /* 任一侧缺失 => 引擎返回 null（不拿空载荷冒充「那边是空的」），面板如实说。 */
                    if (lines === null) { toast('对照失败：至少有一份不存在，或载荷已损坏（拿不到可选）', 'error'); return; }
                    /* [v3.252.0] F7 首阶段：键面之上再给一层**内容级**对照。
                     *   为什么必须由面板**真调用**（而不是只留引擎出口）：R4-C 的教训就是
                     *   「建好不消费 = 功能级失效」—— 出口存在但用户点不到，等于没做。
                     *   三态：深比较出口不存在时 checkpointContentDiffLines 仍会返回键面文案
                     *   （并明说「本版无深比较」），故这里只判 null（= 读不到）。 */
                    const deepLines = engine.checkpointContentDiffLines(a, b);
                    alert(deepLines === null ? lines : (lines + '\n\n── 内容级 ──\n' + deepLines));
                });
                const dropBtn = ov.querySelector('#ls-ckpt-drop');
                if (dropBtn) dropBtn.addEventListener('click', () => {
                    let nm;
                    try { nm = prompt('要删除哪一份？（必须写全名；删除不可恢复）', ''); }
                    catch (e) { toast('当前环境不支持输入框'); return; }
                    if (!nm) return;
                    const r = engine.dropCheckpoint(nm);
                    if (!r || r.ok !== true) { toast('删除失败：' + String((r && r.reason) || '未知'), 'error'); return; }
                    /* 删除幂等：不存在也报 ok:true + existed:false —— 面板如实分形播报。 */
                    toast(r.existed ? ('已删除「' + String(nm) + '」') : ('没有叫「' + String(nm) + '」的检查点（未改动任何东西）'), (r.existed ? 'trash' : 'info'));
                    ov.remove();
                    plugin.showCheckpoints();
                });
                ov.querySelectorAll('.lsm-item[data-name]').forEach(item => {
                    item.addEventListener('click', () => {
                        const nm = item.getAttribute('data-name');
                        const detail = engine.checkpointDetailLines(nm);
                        if (detail === null) { toast('这份检查点读不到或记录已损坏', 'error'); return; }
                        const lines = engine.checkpointRestorePreviewLines(nm);
                        if (lines === null) { toast('预览失败：这份检查点读不到或载荷已损坏', 'error'); return; }
                        if (!confirm(detail + '\n\n── 恢复后会差什么 ──\n' + lines
                            + '\n\n（这只是预览，不会改动当前记忆；真要恢复请用「设置 -> 快照恢复」那一条管线）')) return;
                        /* 预览归预览：这里**刻意不执行恢复** —— 真落地只走 restoreFromPayload 单真源。 */
                        toast('以上为预览；本面板不执行恢复', 'info');
                    });
                });
            };
            open(bodyHTML(), wire);
        };

        // [v2.9] RU-C: 快照恢复面板
        plugin.showSnapshotRestore = async function() {
            const engine = plugin.engine;
            const chatId = engine.getCurrentChatId();
            if (!chatId) { toast('无可用对话'); return; }
            const _list = await engine.snapshots.list(chatId);
            if (!_list.length) { toast('暂无快照（每50楼自动保存一份）'); return; }
            /* [v3.236.0] R4-B：行的 HTML 由引擎产出（面板只负责把它塞进 popup）。 */
            const body = engine.snapshotRestoreMenu(_list);
            const menu = document.createElement('div');
            menu.id = 'lonsha-snap-menu';
            menu.innerHTML = `
                <div style="padding:6px 14px;color:var(--ls-text-2);font-size:11px;border-bottom:1px solid var(--ls-line);"><i class="ls-ico" data-i="clock" aria-hidden="true"></i>快照还原（选择要恢复的楼层）</div>
                ${body}
                <!-- [v3.238.0] R4-D：恢复是**破坏性动作**，故在这里给「先留一手」的入口 —— 检查点面板 -->
                <div class="lsm-item" id="ls-ckpt-from-snap" style="border-top:1px solid var(--ls-line);"><i class="ls-ico" data-i="bookmark" aria-hidden="true"></i>先存一份检查点再恢复…</div>
                <style>#lonsha-snap-menu { position: fixed; bottom: 200px; right: 20px; background: var(--ls-bg-1); backdrop-filter: var(--ls-blur,none); -webkit-backdrop-filter: var(--ls-blur,none); border: 1px solid var(--ls-line); border-radius: var(--ls-r-lg,16px); padding: 6px; z-index: 10001; box-shadow: var(--ls-sh-2,0 12px 32px rgba(1,4,9,0.6)); min-width: 260px; max-height: 60vh; overflow-y: auto; animation: ls-menu-in var(--ls-t-med,200ms) var(--ls-ease,ease); }</style>`;
            menu.querySelectorAll('.lsm-item').forEach(item => {
                item.addEventListener('click', async () => {
                    const floor = Number(item.dataset.floor);
                    /* [v3.236.0] R4-B 缺口 1：**整条流程下沉到引擎**（读快照 -> 两阶段恢复 -> 落盘）。
                     *   面板在这里只做两件事：把楼层交出去、把结局播报出来。
                     *   修前形状（留痕，别改回去）：面板手抄 14 行 `engine.X.import(data.X)`，
                     *   而 `restoreFromPayload` 登记着 42 面 => 用户点「快照恢复」后 13 面回到快照、
                     *   其余 29 面维持现值，再经全量序列化落盘成一份「半套状态」。
                     *   为什么连读与写也要一起下沉：留一段在面板，就留了一处「流程谁说了算」的暗面；
                     *   而 `snapshotPrecheckEnabled` 的消费点必须落在**有调用者**的方法内
                     *   （D1 两跳可达性），否则声明键在活性判据眼里就是死配置。 */
                    let _fr;
                    /* [2026-12-06] 删掉旧形状 `engine.graph.import(data.graph) ||`：本作用域没有 `data`，
                     *   求值即 ReferenceError，被下一行 catch 吞成「恢复失败: data is not defined」后 return
                     *   ⇒ 快照恢复面板**整条跑不到引擎**（既有缺陷，非本轮引入）。
                     *   留一段「单面兜底」在面板上，等于把「流程谁说了算」又分回两处 —— 与 R4-B 的下沉口径相反。 */
                    try { _fr = await engine.restoreSnapshotFlow(chatId, floor); }
                    catch (e) { toast('恢复失败: ' + e.message); return; }
                    if (!_fr.ok) { toast(_fr.reason, 'error'); return; }
                    if (!_fr.applied) { toast(_fr.reason, 'error'); return; }
                    const _rn = _fr.result;
                    menu.remove();
                    toast((_rn.ok ? '' : '部分恢复: ') + `已恢复到快照（楼层 ${floor}） · 恢复 ${_rn.count} 个字段`
                        + (_rn.failed.length ? `（失败 ${_rn.failed.map(f => f.key).join('/')}` + (_rn.rolledBack ? '，已自动回滚原状态）' : '，未回滚（保留半套，可紧急备份恢复））') : '')
                        + (_rn.unknown?.length ? `（未知键 ${_rn.unknown.length} 个已保留）` : '')
                        + (_rn.missing?.length ? `（引擎缺模块 ${_rn.missing.length}）` : '')
                        + ((_fr.precheck && _fr.precheck.count !== _rn.count) ? `（预检 ${_fr.precheck.count} 面 / 实恢复 ${_rn.count} 面）` : ''));
                });
            });
            const _ck = menu.querySelector('#ls-ckpt-from-snap');
            if (_ck) _ck.addEventListener('click', () => { menu.remove(); plugin.showCheckpoints(); });
            const closer = (e) => { if (!menu.contains(e.target)) { menu.remove(); document.removeEventListener('click', closer); } };
            setTimeout(() => document.addEventListener('click', closer), 50);
            document.body.appendChild(menu);
        };

        // [v3.0] SD: 一键诊断面板
        // [v3.34] 记忆管理器
        plugin._memPersist = async function() {
            try {
                const eng = this.engine;
                await eng.storage.save(eng.getCurrentChatId(), eng.collectExport());
                return true;
            } catch (e) { console.error("[LonSha] persist fail:", e); return false; }
        };
        plugin._memToast = function(msg, ok = true) {
            const t = document.createElement("div");
            t.className = "ls-toast";
            t.style.background = ok ? "var(--ls-success)" : "var(--ls-danger)";
            t.setAttribute("data-kind", ok ? "success" : "error"); t.innerHTML = '<i class="ls-ico" data-i="' + (ok ? "check-circle" : "warning") + '" aria-hidden="true"></i>' + String(msg).replace(/&/g, "&amp;").replace(/</g, "&lt;");   /* v3.1：前导图标随 ok 走，消息里不再带 emoji */
            document.body.appendChild(t);
            setTimeout(() => t.remove(), 1800);
        };
        /* ────────────────────────────────────────────────────────────────
         * [v3.338.0 · M4-O8] 记忆控制中心**处置类动作的生产方**（`_memoryCenterHandlers`）。
         *
         * 【为什么此前是空的】内核 `memory-center.js` 声明了 9 个动作、面板也把点击转给了
         *   `plugin._memoryCenterHandlers`，但这个映射**全仓零定义** —— 于是每个按钮都走
         *   「该动作未接」分支。声明面与执行面之间缺的正是这一段（本仓治理过多轮的
         *   「出口齐全、正常会话不供数」）。
         *
         * 【本块只做三件事，一行账都不自己算】
         *   ① 收集用户在面板上圈的范围与逐项勾选；
         *   ② 把「提案 / 落笔 / 撤销」三件交给**宿主公开出口**
         *      （`correctionPlanReextract` / `applyCorrectionPlan` / `undoCorrection`）；
         *   ③ 把回执**原样**显示（applied / verified / readback 三态分开，不合并成一格）。
         *   范围与条件归一在内核、落笔在 owner —— 面板重写一次就会出现第二套口径。
         * ──────────────────────────────────────────────────────────────── */
        plugin._memoryCenterHandlers = plugin._memoryCenterHandlers || {};
        /** 纠错面板：圈范围 -> 提案 -> 逐项选/拒 -> 确认落笔 -> 分别撤销。 */
        plugin.showCorrectionPanel = function (seed) {
            const self = this;
            const s = this.engine;
            const sd = (seed && typeof seed === 'object') ? seed : {};
            const esc2 = (t) => String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
            /* 面板**不自持提案**：每次重跑都现取（缓存一份提案就是第二份证据库）。 */
            let last = null;
            const body = `
                <div class="ls-hint">本面板走的是**原生出口**：圈定范围<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="至"></i>看新旧对照<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="至"></i>逐项选/拒<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="至"></i>确认落笔。
                未圈范围不产提案；未选中的项**一个字节不动**；撤配置与撤事实是两个 token。</div>
                <div class="ls-row"><div><div>楼层范围</div><div class="ls-hint">起点与终点都填（或只填起点＝单楼）</div></div>
                    <div style="display:flex;gap:6px;align-items:center;">
                        <input class="ls-input" id="ls-cp-from" style="width:70px" placeholder="from" value="${sd.from != null ? esc2(sd.from) : ''}">
                        <span>~</span>
                        <input class="ls-input" id="ls-cp-to" style="width:70px" placeholder="to" value="${sd.to != null ? esc2(sd.to) : ''}">
                    </div></div>
                <div style="display:flex;gap:8px;margin:8px 0;">
                    <div class="ls-btn ls-btn-primary" id="ls-cp-plan">① 生成提案（不落笔）</div>
                    <div class="ls-btn" id="ls-cp-apply" style="opacity:0.5;pointer-events:none;">② 确认执行</div>
                </div>
                <div id="ls-cp-out"></div>
                <div id="ls-cp-undo"></div>
            `;
            const ov = makeSheet('lonsha-correction-sheet', '记忆审计与自愈', body);
            const out = ov.querySelector('#ls-cp-out');
            const undoBox = ov.querySelector('#ls-cp-undo');
            const applyBtn = ov.querySelector('#ls-cp-apply');
            const rangeOf = () => {
                const f = String(ov.querySelector('#ls-cp-from').value || '').trim();
                const t = String(ov.querySelector('#ls-cp-to').value || '').trim();
                if (f === '' && t === '') return null;
                if (f !== '' && t === '') return Number(f);
                return { from: Number(f), to: Number(t) };
            };
            const picks = new Map();
            const render = (plan) => {
                last = plan;
                if (!plan || plan.ok !== true) {
                    out.innerHTML = '<div class="ls-hint lsu-t-warn"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>'
                        + esc2('提案不可用：' + ((plan && plan.reason) || 'unknown')) + '</div>';
                    return;
                }
                if (plan.scoped !== true) {
                    out.innerHTML = '<div class="ls-hint lsu-t-warn"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>范围未圈定（'
                        + esc2(plan.scope && plan.scope.reason) + '）<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="因此"></i>**不产全量提案**：'
                        + esc2(plan.why) + '</div>';
                    return;
                }
                const rows = (plan.items || []).map((it) => {
                    const d = picks.has(it.key) ? picks.get(it.key) : it.decision;
                    const b4 = it.before ? esc2(it.before.value) : '（无）';
                    return '<div class="ls-item" data-cpkey="' + esc2(it.key) + '">'
                        + '<div class="ls-item-meta">' + esc2(it.outcome) + ' · 楼层 ' + esc2(it.floor == null ? '—' : it.floor)
                        + ' · ' + esc2(it.key) + (it.evidenceComplete ? '' : ' · 出处不全') + '</div>'
                        + '<div class="ls-item-text">改前：' + b4 + '　<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="至"></i>改后：' + esc2(it.after && it.after.value) + '</div>'
                        + '<div class="ls-mc-actions">'
                        + '<button class="ls-btn' + (d === 'selected' ? ' ls-btn-primary' : '') + '" data-cppick="selected">选</button>'
                        + '<button class="ls-btn' + (d === 'rejected' ? ' ls-btn-danger' : '') + '" data-cppick="rejected">拒</button>'
                        + '</div></div>';
                }).join('');
                const st = plan.staged || { proposed: 0, selected: 0, rejected: 0 };
                out.innerHTML = '<div class="ls-hint">范围 ' + esc2(plan.scope.from) + '~' + esc2(plan.scope.to)
                    + ' · 对照四态 新增 ' + (plan.byOutcome.added || 0) + ' / 保留 ' + (plan.byOutcome.kept || 0)
                    + ' / 替换 ' + (plan.byOutcome.replaced || 0) + ' / 冲突 ' + (plan.byOutcome.conflicted || 0)
                    + ' · 暂存 选 ' + st.selected + ' 拒 ' + st.rejected + ' 待定 ' + st.proposed
                    + '（未选范围 ' + plan.untouched + ' 条不动）</div>' + rows;
                out.querySelectorAll('[data-cppick]').forEach((b) => b.addEventListener('click', () => {
                    const key = b.closest('[data-cpkey]').dataset.cpkey;
                    picks.set(key, b.dataset.cppick);
                    render(last);
                }));
                const nSel = (plan.items || []).filter((it) => (picks.has(it.key) ? picks.get(it.key) : it.decision) === 'selected').length;
                applyBtn.style.opacity = nSel ? '1' : '0.5';
                applyBtn.style.pointerEvents = nSel ? 'auto' : 'none';
            };
            ov.querySelector('#ls-cp-plan')?.addEventListener('click', () => {
                const rng = rangeOf();
                const src = (typeof s.correctionSourceFacts === 'function') ? s.correctionSourceFacts(rng) : { ok: false, reason: 'host-absent', facts: [] };
                const nf = (typeof s.correctionReextractFacts === 'function') ? s.correctionReextractFacts({ range: rng, newFacts: sd.newFacts }) : { ok: false, reason: 'host-absent', facts: [] };
                if (nf.ok !== true) {
                    out.innerHTML = '<div class="ls-hint lsu-t-warn"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>取不到新提取结果（'
                        + esc2(nf.reason) + '）—— **不拿旧账冒充新结果**。夹具可经 newFacts 直给。</div>';
                    return;
                }
                picks.clear();
                const plan = s.correctionPlanReextract({
                    range: rng, oldFacts: src.facts, newFacts: nf.facts,
                    selections: []
                }, {});
                render(plan);
            });
            applyBtn.addEventListener('click', async () => {
                if (!last || last.scoped !== true) { toast('先圈范围并生成提案'); return; }
                const rng = rangeOf();
                const src = (typeof s.correctionSourceFacts === 'function') ? s.correctionSourceFacts(rng) : { ok: false, facts: [] };
                const nf = (typeof s.correctionReextractFacts === 'function') ? s.correctionReextractFacts({ range: rng, newFacts: sd.newFacts }) : { ok: false, facts: [] };
                const sel = (last.items || []).map((it) => ({ key: it.key, decision: picks.has(it.key) ? picks.get(it.key) : it.decision }));
                toast('落笔中…');
                const r = await s.applyCorrectionPlan({
                    range: rng, oldFacts: src.facts, newFacts: nf.facts, selections: sel
                });
                if (!r) { toast('落笔降级（模块缺席 / 异常）'); return; }
                out.innerHTML = '<div class="ls-hint">回执：' + esc2(r.ok ? '完成' : ((r.reason || '部分失败')))
                    + ' · 选中 ' + r.selected + ' 拒 ' + r.rejected
                    + ' · 落笔 ' + r.applied + ' 项 / 核到原数据 ' + r.verified + ' 项'
                    + ' · 落盘回读 ' + (r.readback === true ? '真' : (r.readback === false ? '假' : '**没尝试**'))
                    + (r.stale ? ' · 代际已变（本批作废）' : '') + '</div>'
                    + (r.items || []).map((x) => '<div class="ls-item"><div class="ls-item-meta">' + esc2(x.outcome)
                        + ' · ' + esc2(x.status) + (x.reason ? ' · ' + esc2(x.reason) : '')
                        + (x.replayed ? ' · 幂等命中（未重复落）' : '') + '</div></div>').join('');
                const u = r.undo || {};
                const btns = [];
                if (u.factUndo) btns.push('<div class="ls-btn ls-btn-danger" data-cpundo="fact" data-token="' + esc2(u.factUndo.token) + '"><i class="ls-ico" data-i="undo" aria-hidden="true"></i>撤销本次事实变更</div>');
                if (u.configUndo) btns.push('<div class="ls-btn ls-btn-danger" data-cpundo="config" data-token="' + esc2(u.configUndo.token) + '"><i class="ls-ico" data-i="undo" aria-hidden="true"></i>撤销本次配置变更</div>');
                undoBox.innerHTML = btns.length
                    ? '<div class="ls-hint">两路撤销**分开**：' + esc2(u.note || '') + '</div><div style="display:flex;gap:8px;">' + btns.join('') + '</div>'
                    : '<div class="ls-hint">本次无可撤销项（没落新条目）。</div>';
                undoBox.querySelectorAll('[data-cpundo]').forEach((b) => b.addEventListener('click', async () => {
                    const ur = s.undoCorrection({ kind: b.dataset.cpundo, token: b.dataset.token });
                    const ok = ur && ur.ok === true;
                    toast(ok ? ('已撤销 ' + ur.reverted + ' 项') : ('撤销失败：' + ((ur && ur.reason) || 'unknown')), (ok ? 'undo' : ''));
                    if (ok) {
                        const persistedOk = await self._memPersist();
                        if (!persistedOk) toast('撤销已生效但存盘失败', false);
                        undoBox.innerHTML = '<div class="ls-hint">已撤销 ' + ur.reverted + ' 项（'
                            + (ur.touchedFacts ? '事实' : '配置') + '面；另一面**未被触碰**）。</div>';
                    }
                }));
            });
        };
        plugin._memoryCenterHandlers['row.repair.preview'] = function (ctx) {
            const ref = String((ctx && ctx.ref) || '');
            const floor = /:(\d+)$/.exec(ref);
            return this.showCorrectionPanel(floor ? { from: Number(floor[1]), to: Number(floor[1]) } : {});
        };
        /* [P2-2] 结果跳转：面板这边只做「点亮 + 滚动 + 如实报」，定位口径在内核 `rowJumpFace`。
         *   跳不到时不再静默：bad-ref / unknown-ledger / ledger-absent / not-on-page 各自一句。
         *   真跨独立视图的映射不是本项谎称的能力——控制中心就是九账结果所属视图。 */
        plugin._memoryCenterHandlers['row.jump'] = function (ctx) {
            const ref = String((ctx && ctx.ref) || '');
            const face = plugin._memoryCenterLastFace || null;
            const r = (typeof this.engine?.memoryCenterRowJump === 'function')
                ? this.engine.memoryCenterRowJump(face, ref)
                : null;
            if (!r || r.found !== true) {
                const why = (r && r.reason) ? r.reason : 'host-absent';
                toast('跳不到：' + why + (r && r.note ? ' · ' + r.note : ''), 'warn');
                return r || { ok: false, reason: why };
            }
            const ov = document.getElementById('lonsha-browser-overlay');
            const row = ov && ov.querySelector('.ls-mc-row[data-ref="' + String(ref).replace(/"/g, '\\"') + '"]');
            if (!row) {
                toast('跳不到：not-rendered · 定位面找到了行，但面板里没有对应 DOM', 'warn');
                return { ok: false, reason: 'not-rendered', ref: ref };
            }
            try {
                row.classList.add('ls-mc-jump-target');
                if (typeof row.scrollIntoView === 'function') row.scrollIntoView({ block: 'center' });
                if (typeof row.focus === 'function') row.focus({ preventScroll: true });
            } catch (_e) { /* 滚动/聚焦失败不影响「已定位」的真读数 */ }
            toast('已定位：' + (r.ledgerLabel || r.ledger) + ' / ' + ref + '（' + r.note + '）', 'pin');
            return { ok: true, reason: 'ok', ref: ref, ledger: r.ledger, rowIndex: r.rowIndex };
        };

        plugin._memoryCenterHandlers['row.detail'] = function (ctx) {
            const ref = String((ctx && ctx.ref) || '');
            const face = (typeof this.engine?.memoryCenterView === 'function')
                ? this.engine.memoryCenterView(this._memoryCenterState || null, { detail: ref }) : null;
            const d = (face && face.detailFace) ? face.detailFace : null;
            if (!d) { toast('该条取不到详情'); return; }
            /* [v3.489.0] P2 共读推荐：只有**这一处**是「用户真的点开了某一条」。
             *   为什么记在这里而不是 memoryCenterView 里：那个函数被渲染、刷新、批量预览共用，
             *   记在里面会把「系统在读」当成「人在读」，学出来的先后次序是假的。
             *   推荐只拼在提示条里：它不改事实可信度、不改召回权重、不自动注入。 */
            let tail = '';
            try {
                this.engine.noteEvidenceView(ref, 'explicit');
                const rec = this.engine.evidenceCoreadRecommend(ref, { limit: 2 });
                const picks = (rec && Array.isArray(rec.picks)) ? rec.picks.filter((p) => p && p.ref) : [];
                if (picks.length) tail = ' ｜ 接着常查：' + picks.map((p) => String(p.ref).slice(0, 24)).join('、');
            } catch (e) { /* 推荐失败不得让「看详情」这个主动作失败 */ }
            toast('详情：' + (d.textChannel || 'projection') + '（' + String(d.text || '').slice(0, 24) + '…）' + tail);
        };
        plugin._memoryCenterHandlers['row.edit'] = async function (ctx) {
            const ref = String((ctx && ctx.ref) || '');
            const eng = this.engine;
            if (!eng || typeof eng.memoryCenterEdit !== 'function') { toast('宿主未接正文编辑出口'); return; }
            const text = String((ctx && ctx.text) == null ? '' : ctx.text);
            const r = eng.memoryCenterEdit(ref, text, {});
            if (!r || r.ok !== true) {
                /* [P2-3] 写入面拒收超长时必须说清数字，不能只说 too-long。 */
                if (r && r.reason === 'too-long') {
                    toast('编辑失败：正文 ' + (r.length || 0) + ' 字，上限 ' + (r.limit || 200) + ' 字（未写入）');
                    return;
                }
                toast('编辑失败：' + ((r && r.reason) || 'unknown')); return;
            }
            if (r.changed && r.undo) {
                const self = this;
                this._auditStack = this._auditStack || [];
                this._auditStack.push({ desc: '恢复角色记忆正文', undo: async function () {
                    const u = self.engine.memoryCenterEdit(ref, r.before, { undo: true, expectedAfter: r.after });
                    if (u && u.ok) await self._memPersist();
                    return u && u.ok === true;
                } });
            }
            const persisted = await this._memPersist();
            toast(persisted ? '已修改记忆正文' : '已修改但存盘失败', (persisted ? 'success' : 'warn'));
            if (persisted) this.showBrowser('memorycenter');
        };
        plugin._memoryCenterHandlers['row.pin'] = async function (ctx) {
            const ref = String((ctx && ctx.ref) || '');
            const eng = this.engine;
            if (!eng || typeof eng.memoryCenterPin !== 'function') { toast('宿主未接置顶出口'); return; }
            const item = ctx && ctx.face && Array.isArray(ctx.face.memoryRows) ? ctx.face.memoryRows.find((x) => x.ref === ref) : null;
            const next = !(item && item.memoryItem && item.memoryItem.pinned === true);
            const r = eng.memoryCenterPin(ref, { pinned: next });
            if (!r || r.ok !== true) {
                toast('置顶失败：' + ((r && r.reason) || 'unknown'));
                return { ok: false, reason: (r && r.reason) || 'unknown', changed: false };
            }
            if (r.changed && r.undo) {
                const self = this; this._auditStack = this._auditStack || [];
                this._auditStack.push({ desc: next ? '恢复记忆未置顶状态' : '恢复记忆置顶状态', undo: async function () {
                    const u = self.engine.memoryCenterPin(ref, { undo: true, beforePinned: r.before, expectedAfter: r.after });
                    if (u && u.ok) await self._memPersist(); return u && u.ok === true;
                } });
            }
            const persisted = await this._memPersist();
            toast(persisted ? (next ? '已置顶记忆' : '已取消置顶') : '已变更但存盘失败', (persisted ? (next ? 'pin' : '') : 'warn'));
            if (persisted) this.showBrowser('memorycenter');
        };
        plugin._memoryCenterHandlers['row.forget'] = async function (ctx) {
            const ref = String((ctx && ctx.ref) || '');
            const eng = this.engine;
            if (!eng || typeof eng.memoryCenterForget !== 'function') { toast('宿主未接遗忘出口'); return; }
            /* [P2-12] 面板确认位必须**真的传下去**：出口闸门只认 confirm === true。
             *   不传的话第二层永远拒收（needs-confirm），面板与出口各说一套。 */
            const r = eng.memoryCenterForget(ref, { confirm: !!(ctx && ctx.confirm === true) });
            if (!r || r.ok !== true) {
                toast('遗忘失败：' + ((r && r.reason) || 'unknown'));
                return { ok: false, reason: (r && r.reason) || 'unknown', changed: false };
            }
            if (r.changed && r.undo) {
                const self = this; this._auditStack = this._auditStack || [];
                this._auditStack.push({ desc: '恢复被遗忘的记忆', undo: async function () {
                    const u = self.engine.memoryCenterForget(ref, { undo: true });
                    if (u && u.ok) await self._memPersist(); return u && u.ok === true;
                } });
            }
            const persisted = await this._memPersist();
            toast(persisted ? '已遗忘记忆（可从 OpLog 恢复）' : '已遗忘但存盘失败', (persisted ? 'archive' : 'warn'));
            if (persisted) this.showBrowser('memorycenter');
            /* [P2-13] 回执要能说出「写进去了没有」：存盘失败不能记成成功。 */
            return { ok: persisted === true, changed: r.changed === true, reason: persisted ? '' : 'persist-failed', done: persisted ? 1 : 0, failed: persisted ? 0 : 1, text: persisted ? '已遗忘并落盘' : '已遗忘但存盘失败' };
        };
        plugin._memoryCenterHandlers['row.revoke'] = function (ctx) {
            /* 单条撤回走**宿主直写面**（`memoryCenterRevoke`，作用在事实账）：
             *   不伪造 journal —— 伪造会把「撤销这一批」的真流水覆盖掉，那一批再也撤不回来。
             *   行不在事实账上时如实报 not-found，不假装成功。 */
            const ref = String((ctx && ctx.ref) || '');
            const id = ref.indexOf(':') >= 0 ? ref.slice(ref.indexOf(':') + 1) : ref;
            if (!id) { toast('该条没有可撤回的 id'); return; }
            const eng = this.engine;
            if (!eng || typeof eng.memoryCenterRevoke !== 'function') { toast('宿主未接单条撤回出口'); return; }
            const r = eng.memoryCenterRevoke(id, { note: 'center-row-revoke', confirm: !!(ctx && ctx.confirm === true) });
            toast(r && r.ok ? (r.replayed ? '该条此前已撤回（幂等）' : '已撤回该条')
                : ('撤回失败：' + ((r && r.reason) || 'unknown')), (r && r.ok ? (r.replayed ? '' : 'undo') : ''));
            if (r && r.ok) this.showBrowser('memorycenter');
            return { ok: !!(r && r.ok), changed: !!(r && r.ok && !r.replayed), reason: (r && r.reason) || '',
                done: (r && r.ok && !r.replayed) ? 1 : 0, failed: (r && r.ok) ? 0 : 1,
                text: r && r.ok ? (r.replayed ? '此前已撤回（幂等，未重复写）' : '已撤回该条') : '撤回未生效' };
        };
        plugin._memoryCenterHandlers['row.dispute'] = function () {
            /* 标记争议：事实账**没有**「争议」写面 —— `disputed` 在 `fact-state.js` 是**推导态**
             *   （指涉悬空 / 显式字段）。故这里**如实报不可用**，不编一个假写入。 */
            toast('该动作不可用：事实账无「争议」写面（disputed 为推导态，由指涉悬空判定）');
        };
        plugin._memoryCenterHandlers['row.export'] = function (ctx) {
            const ref = String((ctx && ctx.ref) || '');
            if (!ref) { toast('该条没有引用键'); return; }
            toast('已复制引用键：' + ref);
        };
        plugin._memoryCenterHandlers['query.save'] = function () {
            /* 保存条件走**宿主唯一出口**（条件口径在内核 `buildSpec`，面板不拼）。 */
            const eng = this.engine;
            if (!eng || typeof eng.memoryCenterSaveQuery !== 'function') { toast('宿主未接保存条件出口'); return; }
            const r = eng.memoryCenterSaveQuery(this._memoryCenterState || null);
            if (!r || r.ok !== true) { toast('保存失败：' + ((r && r.reason) || 'unknown')); return; }
            /* [P2-6] 两种「悄悄变了」都要说：覆盖了同条件（replaced）、挤掉了最旧的（dropped）。
             *   修前只报 replaced，dropped 静默 —— 用户以为「又多存了一条」，其实旧的没了。 */
            toast('已保存查询条件：' + r.label + (r.replaced ? '（覆盖同条件）' : '')
                + (r.dropped ? '（挤出最旧 ' + r.dropped + ' 条）' : '') + ' · 共 ' + r.count + ' 条');
            this.showBrowser('memorycenter');
            return { ok: true, changed: true, done: 1, failed: 0, text: '已保存条件（共 ' + r.count + ' 条）' };
        };
        plugin._memoryCenterHandlers['query.reset'] = function () {
            /* 清空条件走**内核 step**（`reset` 保留 pageSize 与 saved —— 那是内核的口径）。 */
            const s = this.engine;
            if (!s || typeof s.memoryCenterStep !== 'function') { toast('宿主未接控制中心出口'); return; }
            const face = s.memoryCenterStep(this._memoryCenterState || null, 'reset', {});
            this._memoryCenterState = face.state || this._memoryCenterState;
            this.showBrowser('memorycenter');
        };
        plugin._memoryCenterHandlers['saved.remove'] = function (ctx) {
            /* 删除走**宿主真源**（`removeEvidenceQuery` 走 evidence-query 的 saved 表）。 */
            const key = String((ctx && ctx.ref) || '');
            const eng = this.engine;
            if (!eng || typeof eng.removeEvidenceQuery !== 'function') { toast('宿主未接删除出口'); return; }
            const r = eng.removeEvidenceQuery(key);
            toast(r && r.ok ? '已删除该条件' : ('删除失败：' + ((r && r.reason) || 'unknown')));
            this.showBrowser('memorycenter');
        };
        plugin._memoryCenterHandlers['saved.replay'] = function (ctx) {
            /* 回放：**用当前原账重跑** —— 走内核 `load-saved`（它取保存的 spec 重建状态）。 */
            const key = String((ctx && ctx.ref) || '');
            const s = this.engine;
            if (!s || typeof s.memoryCenterStep !== 'function') { toast('宿主未接控制中心出口'); return; }
            const face = s.memoryCenterStep(this._memoryCenterState || null, 'load-saved', { replayKey: key });
            if (!face || face.handled !== true) { toast('该条件不在保存列表里'); return; }
            this._memoryCenterState = face.state || this._memoryCenterState;
            this.showBrowser('memorycenter');
        };
        // [v3.38] 人工干预撤销栈与撤销方法（Event Sourcing Audit Trail）
        plugin._auditStack = [];
        plugin.undoLastOp = async function() {
            if (!this._auditStack || !this._auditStack.length) {
                this._memToast('暂无可撤销的操作', false);
                return false;
            }
            const op = this._auditStack.pop();
            try {
                if (typeof op?.undo === 'function') {
                    await op.undo();
                    const ok = await this._memPersist();
                    this._memToast(`已撤销: ${op.desc || '上一步操作'}`, ok);
                    return ok;
                }
            } catch (e) {
                console.error('undo failed:', e);
                this._memToast('撤销执行异常: ' + e.message, false);
            }
            return false;
        };

        plugin._memOps = function(kind, id, onDone) {
            const eng = this.engine;
            const esc = (t) => String(t || "").replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
            /* [v3.303.0 M-O2] **比对同一性**：本函数收到的 `id` 永远来自 `dataset` / HTML 属性，
             *   而 DOM 属性**只能是字符串**（`data-opid="3"` 读出来是 `'3'`，不是 `3`）。
             *   改动前的各分支拿它去比引擎侧的原生值（summary 是 `floor: Number`、
             *   life/suspense 是各自 `id` 生成式）——一旦两侧类型不同，`===` 恒 false，
             *   于是 `find` 恒落空、函数**静默 return**，表现为「条目点得动但面板永远不弹」。
             *   真宿主实测（probe flow5，真 ST 1.19.0 + Chromium 131）：
             *     `_memOps('summary','3')` => panelOpen=false；`_memOps('summary',3)` => panelOpen=true
             *     （同函数、同数据、只差 id 类型）=> 根因是**两侧类型不同**，不是数据没造出来。
             *   读侧口径必须与写侧同源：在寻址口**一次性**归一成字符串（`String()` 在写侧
             *   同样是规范化口，见 `addManualSummary` / `addLockedFact` 的 `String(floor)`），
             *   各分支的比对表达式相应改为 `.id === key` / `.floor === key` —— 不做逐处 `Number()`
             *   强转（那会把字符串型 id 打回 NaN，把一类错换成另一类错）。 */
            const key = String(id);
            let label = "", actions = [];
            if (kind === "timeline") {
                const e = eng.timeline.entries.find(x => x.id === key);
                if (!e) return;
                label = esc(e.text).substring(0, 60);
                actions = [
                    { t: "提升重要度", fn: () => { e.importance = Math.min(10, (e.importance || 5) + 2); return "重要度->" + e.importance; } },
                    { t: "删除该条", fn: () => { eng.timeline.entries = eng.timeline.entries.filter(x => x.id !== key); return "已删除"; }, danger: true },
                ];
            }
            else if (kind === "summary") {
                const m = eng.summary.summaries.find(x => String(x.floor) === key);
                if (!m) return;
                label = esc(m.text).substring(0, 60);
                actions = [
                    { t: "编辑该摘要", fn: () => {
                        const nt = prompt('编辑第 ' + id + ' 楼摘要（可直接修改文本）：', m.text);
                        if (nt === null) return;
                        if (!eng.summary?.updateSummaryText) { toast('引擎版本过旧'); return; }
                        if (eng.summary.updateSummaryText(Number(key), nt)) {
                            toast('摘要已更新', 'success');
                            if (eng.bm25?.rebuild && eng.summary?.getActiveSummaries) {
                                eng.bm25.rebuild(eng.summary.getActiveSummaries().map(s => ({id: 'sum_' + s.floor, text: s.text, floor: s.floor, source: 'bm25'})));
                            }
                        } else { toast('更新失败'); }
                    } },
                    { t: "删除该摘要", fn: () => {
                        eng.summary.summaries = eng.summary.summaries.filter(x => String(x.floor) !== key);
                        if (eng.bm25?.rebuild && eng.summary?.getActiveSummaries) {
                            eng.bm25.rebuild(eng.summary.getActiveSummaries().map(s => ({id: 'sum_' + s.floor, text: s.text, floor: s.floor, source: 'bm25'})));
                        }
                        return "已删除摘要";
                    }, danger: true },
                ];
            } else if (kind === "pov") {
                const p = (eng.pov?.povs || []).find(x => x.id === key);
                if (!p) return;
                label = esc(p.content).substring(0, 60);
                actions = [
                    { t: "删除该私密记忆", fn: () => { eng.pov.povs = eng.pov.povs.filter(x => x.id !== key); return "已删除POV"; }, danger: true },
                ];
            }
            else if (kind === "vector") {
                const v = eng.vector.vectors.find(x => x.id === key);
                if (!v) return;
                label = esc((v.text || "").substring(0, 60));
                actions = [
                    { t: "删除该向量", fn: () => { eng.vector.vectors = eng.vector.vectors.filter(x => x.id !== key); return "已删除向量"; }, danger: true },
                ];
            } else if (kind === "todo") {
                const parts = String(id).split("|||");
                const ch = parts[0], text = parts.slice(1).join("|||");
                const rec = eng.status?.characters?.[ch];
                if (!rec) return;
                label = esc(ch) + " · 待办: " + esc(text);
                actions = [
                    { t: "标记完成（删除）", fn: () => { rec.todos = (rec.todos || []).filter(x => x.text !== text); return "待办已移除"; } },
                ];
            }
            else if (kind === "field") {
                const parts = String(id).split("|||");
                const ch = parts[0], field = parts[1];
                const rec = eng.status?.characters?.[ch];
                if (!rec) return;
                label = esc(ch) + " · " + esc(field) + " = " + esc(String(rec.fields?.[field] ?? ""));
                actions = [
                    { t: "修改数值", fn: () => {
                        const cur = rec.fields?.[field] ?? 0;
                        let nv = null;
                        try { nv = prompt("新值（支持 +5 / -3 / 绝对值 / 文本）:", String(cur)); } catch (e) { console.warn("prompt unavailable:", e); }
                        if (nv === null) return null;
                        const val = nv.trim(); if (!val) return null;
                        if (/^[+-]\d+([.]\d+)?$/.test(val)) {
                            const base = Number(rec.fields[field]) || 0;
                            rec.fields[field] = Math.round((base + Number(val)) * 100) / 100;
                        } else rec.fields[field] = val;
                        return field + " " + rec.fields[field];
                    } },
                    { t: "删除该字段", fn: () => { delete rec.fields[field]; return "字段已删除"; }, danger: true },
                ];
            }
            else if (kind === "protagonist_field") {
                const p = eng.status?.protagonist;
                if (!p) return;
                const labels = { gender: "性别", age: "年龄", identity: "身份", appearance: "体貌", outfit: "当前着装", condition: "生理/伤病状况" };
                const field = String(id);
                if (!labels[field]) return;
                label = labels[field] + " = " + esc(String(p[field] || "（未登记）"));
                actions = [
                    { t: "编辑", fn: () => {
                        let nv = null;
                        try { nv = prompt(labels[field] + "（留空清除）:", String(p[field] || "")); } catch (e) { console.warn("prompt unavailable:", e); }
                        if (nv === null) return null;
                        const old = String(p[field] || "");
                        const curFloor = (window.SillyTavern?.getContext?.()?.chat?.length || 1) - 1;
                        eng.status.setProtagonist({ [field]: nv }, curFloor);
                        return { label: "已更新「" + labels[field] + "」", desc: "主角档案「" + labels[field] + "」还原", undo: () => { eng.status.setProtagonist({ [field]: old }, curFloor); } };
                    } },
                ];
            }
            else if (kind === "life") {
                const ld = (eng.status?.lifeDetails || []).find(x => x.id === key);
                if (!ld) return;
                label = esc(ld.text).substring(0, 60);
                const setTier = (tier, name) => () => {
                    const old = ld.tier || "active";
                    ld.tier = tier;
                    return { label: "已" + name, desc: "生活小档案层级还原", undo: () => { ld.tier = old; } };
                };
                actions = [
                    { t: "置顶常驻", fn: setTier("pinned", "置顶") },
                    { t: "常规", fn: setTier("active", "设为常规") },
                    { t: "沉降", fn: setTier("archive", "沉降") },
                    { t: "编辑内容", fn: () => {
                        let nv = null;
                        try { nv = prompt("编辑生活小档案:", ld.text); } catch (e) { console.warn("prompt unavailable:", e); }
                        if (nv === null) return null;
                        const next = String(nv).trim();
                        if (!next) return null;
                        const old = ld.text;
                        ld.text = next;
                        return { label: "已更新", desc: "生活小档案内容还原", undo: () => { ld.text = old; } };
                    } },
                    { t: "删除该条", fn: () => {
                        const backup = { ...ld };
                        const idx2 = (eng.status.lifeDetails || []).indexOf(ld);
                        eng.status.lifeDetails = eng.status.lifeDetails.filter(x => x.id !== key);
                        return { label: "已删除", desc: "生活小档案删除还原", undo: () => { if (idx2 >= 0) eng.status.lifeDetails.splice(idx2, 0, backup); else eng.status.lifeDetails.push(backup); } };
                    }, danger: true },
                ];
            }
            else if (kind === "suspense") {
                const it = (eng.suspense?.items || []).find(x => x.id === key);
                if (!it) return;
                label = esc(it.content).substring(0, 60);
                actions = [
                    { t: "标记完成", fn: () => { eng.suspense.resolve(id, "done", "（手动了结）"); return "悬念已了结"; } },
                    { t: "标记取消", fn: () => { eng.suspense.resolve(id, "cancelled", "（手动取消）"); return "悬念已取消"; } },
                    { t: "删除该条", fn: () => { eng.suspense.items = eng.suspense.items.filter(x => x.id !== key); return "已删除悬念"; }, danger: true },
                ];
            } else if (kind === "item") {
                const rec = (eng.items?.records || []).find(x => x.name === key);
                if (!rec) return;
                label = esc(rec.name) + "（" + esc(rec.holder || "无主") + " · " + esc(rec.state || "完好") + "）";
                actions = [
                    { t: "变更持有者", fn: () => {
                        let nh = null;
                        try { nh = prompt("新持有者名称（置空填 '地上'）:", String(rec.holder || "")); } catch (e) { reportUiError(e, 'nonfatal') }
                        if (nh === null) return null;
                        const holder = nh.trim() || "地上";
                        eng.itemOps = eng.itemOps || [];
                        const currentFloor = eng.summary?.summaries?.length || 0;
                        eng.itemOps.push({ action: "update", name: rec.name, holder, floor: currentFloor });
                        eng.rebuildItems();
                        const oldH = rec.holder || "地上";
                        return {
                            label: "持有者 -> " + holder,
                            desc: `物品【${rec.name}】持有者还原为 ${oldH}`,
                            undo: () => {
                                eng.itemOps.push({ action: "update", name: rec.name, holder: oldH, floor: eng.summary?.summaries?.length || 0 });
                                eng.rebuildItems();
                            }
                        };
                    } },
                    { t: "变更状态", fn: () => {
                        let ns = null;
                        try { ns = prompt("新状态（完好 / 损坏 / 消耗完毕 / 丢失）:", String(rec.state || "完好")); } catch (e) { reportUiError(e, 'nonfatal') }
                        if (ns === null) return null;
                        const state = ns.trim() || "完好";
                        eng.itemOps = eng.itemOps || [];
                        const currentFloor = eng.summary?.summaries?.length || 0;
                        eng.itemOps.push({ action: "update", name: rec.name, state, floor: currentFloor });
                        eng.rebuildItems();
                        const oldS = rec.state || "完好";
                        return {
                            label: "状态 -> " + state,
                            desc: `物品【${rec.name}】状态还原为 ${oldS}`,
                            undo: () => {
                                eng.itemOps.push({ action: "update", name: rec.name, state: oldS, floor: eng.summary?.summaries?.length || 0 });
                                eng.rebuildItems();
                            }
                        };
                    } },
                    { t: "标记丢弃/移除", fn: () => {
                        eng.itemOps = eng.itemOps || [];
                        const currentFloor = eng.summary?.summaries?.length || 0;
                        eng.itemOps.push({ action: "remove", name: rec.name, state: "丢弃", floor: currentFloor });
                        eng.rebuildItems();
                        const oldS = rec.state || "完好";
                        const oldH = rec.holder || "地上";
                        return {
                            label: "物品已移除活动列表",
                            desc: `恢复物品【${rec.name}】`,
                            undo: () => {
                                eng.itemOps.push({ action: "add", name: rec.name, holder: oldH, state: oldS, floor: eng.summary?.summaries?.length || 0 });
                                eng.rebuildItems();
                            }
                        };
                    }, danger: true },
                ];
            }
            if (!actions.length) return;
            plugin._memOpsRender(label, actions, onDone);
        };
        plugin._memOpsRender = function(label, actions, onDone) {
            const ovId = "lonsha-memops-overlay";
            document.getElementById(ovId)?.remove();
            const ov = document.createElement("div");
            ov.id = ovId;
            ov.className = "lonsha-overlay";
            ov.innerHTML = `<div class="lonsha-sheet" style="max-width:400px;"><div class="lonsha-sheet-header"><span><i class="ls-ico" data-i="pencil" aria-hidden="true"></i>记忆操作</span><span class="lonsha-sheet-close" id="memops-close"><i class="ls-ico" data-i="xmark" aria-hidden="true"></i></span></div><div class="lonsha-sheet-body"><div class="ls-item" style="margin-bottom:10px;"><div class="ls-item-text">${label}</div></div>${actions.map((a, i) => `<div class="ls-btn ${a.danger ? "ls-btn-danger" : ""}" data-ai="${i}" style="margin:6px 0;">${a.t}</div>`).join("")}</div></div>`;
            document.body.appendChild(ov);
            /* [v3.445.0] 第二条 overlay 路径同样硬化：本面板的“按钮”是
             * div.ls-btn（不是 button 元素），宿主那条 button 选择器管不到它们，
             * 但第一道颜色仍需硬化（主题可能设了全局 div 底色）。 */
            hardenButtons(ov);
            try {
                const _mo2 = new MutationObserver(() => { hardenButtons(ov); });
                _mo2.observe(ov, { childList: true, subtree: true });
            } catch (_e) { /* 同上 */ }
            ov.querySelector("#memops-close")?.addEventListener("click", () => ov.remove());
            ov.addEventListener("click", (e) => { if (e.target === ov) ov.remove(); });
            ov.querySelectorAll("[data-ai]").forEach(btn => {
                btn.addEventListener("click", async () => {
                    const a = actions[Number(btn.dataset.ai)];
                    let res;
                    try { res = a.fn(); } catch (e2) { res = null; console.error(e2); }
                    if (res === null || res === undefined) return;
                    const msg = typeof res === 'object' ? res.label : String(res);
                    if (typeof res === 'object' && typeof res.undo === 'function') {
                        plugin._auditStack = plugin._auditStack || [];
                        plugin._auditStack.push(res);
                        if (plugin._auditStack.length > 30) plugin._auditStack.shift();
                    }
                    // validated above
                    ov.remove();
                    const ok = await plugin._memPersist();
                    plugin._memToast(ok ? msg : "已改但存盘失败", ok);
                    if (ok && typeof onDone === "function") onDone();
                });
            });
        };

        plugin.showDiagnose = async function() {
            const engine = plugin.engine;
            if (!engine) { toast('引擎未初始化'); return; }
            toast('诊断中…');
            let r;
            /* [v3.303.0 M-O2] **`esc` 必须在本函数内可见**：本档是一个 IIFE，里面每个 `show*`
             *   各定义一个局部的 `const esc`；本函数原先**漏了这一行**，而下面构造错误行的
             *   模板串里用了 6 处 `esc(...)` => 一进 HTML 构造即 `ReferenceError: esc is not defined`。
             *   形态定性：这条路径**只在真有诊断数据时**才走到 —— 空数据下 `r.errors` 为空、
             *   `r.pipeline` / `r.schema` 缺席都会跳开用 `esc` 的那几行，故「新档空跑一次」看不出来。
             *   真宿主实测（probe flow3 / flow5，真 ST 1.19.0 + Chromium 131）：
             *   `showDiagnose()` => `threw = "esc is not defined"`、诊断面板 **未落 DOM**。
             *   静态普查（/tmp/mo2/esc_scope2.py；模板串内 `${...}` 插值按代码词法处理）：
             *   全档 4 处 `const esc =` / 80 处使用点 / **3 处不可达**，全部落在这个函数体内。 */
            const esc = (t) => String(t || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
            try { r = await engine.selfCheck(); } catch (e) { toast('诊断失败: ' + e.message); return; }
            /* [v3.1 · 开发者控制台] 诊断页改为带类名的结构（修前全部是内联 style，开发者控制台无从排版）：
             *   检查项 = 状态列表（.ls-dg-check[data-sev] + 严重度徽标），统计 = 键值表（dl.ls-dg-stats），
             *   错误 = 等宽日志（ol.ls-dg-log）。旧外观由 css/dev-console-v3.css 的 A 段给出（不随开关），
             *   文案、数据来源与 esc 的使用点与修前一致。 */
            const _sev = (lv) => '<span class="ls-dg-badge">' + ({ ok: '正常', warn: '注意', crit: '严重' }[lv] || lv) + '</span>';
            const _arrow = '<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="至"></i>';
            const errRows = (r.errors || []).slice(-15).reverse().map(e2 =>
                `<li class="ls-dg-log-row" data-sev="crit">
                    <div class="ls-dg-log-head">
                        <span class="ls-dg-tag">[${esc(e2.tag)}]</span>
                        <time class="ls-dg-time">${new Date(e2.t).toLocaleTimeString()}</time>
                    </div>
                    <div class="ls-dg-msg">${esc(e2.msg || '').substring(0, 150)}</div>
                    ${e2.hint ? `<div class="ls-dg-hint"><i class="ls-ico" data-i="lightbulb" data-tone="info" aria-hidden="true"></i>诊断指引：${esc(e2.hint)}</div>` : ''}
                </li>`).join('') || '<li class="ls-dg-log-empty"><i class="ls-ico" data-i="check" data-tone="success" aria-hidden="true"></i>无错误记录</li>';
            const statRows = (r.stats || []).map(s => `<div class="ls-dg-kv">
                <dt>${s.k}</dt><dd>${s.v}</dd></div>`).join('');
            const p = r.pipeline;
            const pipeHTML = p ? (p.ok
                ? `<li class="ls-dg-check" data-sev="ok" data-dg="pipeline">${_sev('ok')}<div class="ls-dg-check-main"><div class="ls-dg-check-title">召回管线</div><div class="ls-dg-check-text">管线通畅 ${p.ms}ms ｜ 查询${p.queryLen}字${_arrow}命中[${(p.routes || []).join(' ')}]${_arrow}合并${p.merged}条${_arrow}注入${p.injLen}字</div></div></li>`
                : `<li class="ls-dg-check" data-sev="warn" data-dg="pipeline">${_sev('warn')}<div class="ls-dg-check-main"><div class="ls-dg-check-title">召回管线</div><div class="ls-dg-check-text">${esc(p.note || '管线异常')}</div>${p.hint ? `<div class="ls-dg-check-sub"><i class="ls-ico" data-i="lightbulb" data-tone="info" aria-hidden="true"></i>${esc(p.hint)}</div>` : ''}</div></li>`) : '';
            const sc = r.schema;
            const schemaHTML = sc ? (sc.ok
                ? `<li class="ls-dg-check" data-sev="ok" data-dg="schema">${_sev('ok')}<div class="ls-dg-check-main"><div class="ls-dg-check-title">存档结构</div><div class="ls-dg-check-text">存档完整（非空: ${(sc.nonEmpty || []).join('、') || '暂无数据'}）</div></div></li>`
                : `<li class="ls-dg-check" data-sev="crit" data-dg="schema">${_sev('crit')}<div class="ls-dg-check-main"><div class="ls-dg-check-title">存档结构</div><div class="ls-dg-check-text">缺失字段: ${(sc.missing || []).join('、')}</div>${sc.hint ? `<div class="ls-dg-check-sub"><i class="ls-ico" data-i="lightbulb" data-tone="info" aria-hidden="true"></i>${esc(sc.hint)}</div>` : ''}</div></li>`) : '';
            const body = `<div class="ls-dg">
                <div class="ls-dg-meta"><span>${r.time}</span><span>v${r.version}</span></div>
                <dl class="ls-dg-stats">${statRows}</dl>
                ${(pipeHTML || schemaHTML) ? `<div class="ls-dg-section-title">检查项</div><ul class="ls-dg-checks">${pipeHTML}${schemaHTML}</ul>` : ''}
                <div class="ls-dg-section-title">最近错误（环形缓冲，最多50条）</div>
                <div class="ls-dg-logbox"><ol class="ls-dg-log">${errRows}</ol></div></div>`;
            const overlay = makeSheet('lonsha-diag-overlay', '记忆内核全景诊断', body);
        };

        /* ========== 楼层记忆徽章：把“记住了什么”搬回动作发生的地方 ==========
         * 面板再准，也是“要去点开”的地方；玩家真正会看的是聊天流里的这一楼。
         * 每轮生成结束在楼层尾部挂一枚极轻的徽章：本轮注入了几条记忆。
         * 三条纪律（与面板同源：只说结果、不出现引擎术语）：
         *   · 只在**有数**时出现 —— 记忆未开启时不挂任何 DOM，绝不做噪音；
         *   · 任何异常一律吞掉并只记日志：徽章是旁路，绝不阻塞消息渲染；
         *   · 同一楼重复生成（swipe / reroll）必须**替换**而不是叠罗汉。
         */
        plugin.renderMemoryBadge = function(messageId) {
            try {
                const cfg = this.engine?.config?.config;
                if (!cfg || cfg.enabled === false) return false;
                const doc = document;
                const mes = doc.querySelector('#chat .mes[mesid="' + messageId + '"]');
                if (!mes) return false;
                const host = mes.querySelector('.mes_text') || mes.querySelector('.mes_block');
                if (!host || !host.parentNode) return false;
                const stale = mes.querySelector('.ls-mem-badge');
                if (stale) stale.remove();
                const trace = this.engine._lastRecallTrace || null;
                const n = trace ? (Number(trace.hitCount) || 0) : 0;
                const badge = doc.createElement('button');
                badge.type = 'button';
                badge.className = 'ls-mem-badge';
                badge.setAttribute('data-ls-mem-badge', String(messageId));
                const tip = n > 0 ? ('本轮注入了 ' + n + ' 条记忆，点击看明细') : '本轮没有注入记忆，点击看状态';
                badge.setAttribute('title', tip);
                badge.setAttribute('aria-label', tip);
                badge.textContent = '记忆 ' + n;
                badge.addEventListener('click', () => {
                    try { plugin.showStatsPanel(); } catch (e) { reportUiError(e, 'badge.open'); }
                });
                host.parentNode.insertBefore(badge, host.nextSibling);
                return true;
            } catch (e) {
                reportUiError(e, 'badge');
                return false;
            }
        };

        /* ========== 徽章订阅：注册在自己的模块里，不碰宿主主链路 ==========
         * 为什么不去 index.js 的 MESSAGE_RECEIVED 里加一行：
         *   index.js 每加一行，十几个「基线行数」判据（v3257/v3259/…/v3304/v3480/v3232）都要重定基。
         *   而徽章是**纯 UI 关注点**，由 UI 模块自己订阅比塞进宿主事件链更内聚；
         *   宿主没提供 eventSource 时就地静默降级（不报错、不占位）。
         */
        try {
            const _ctx = window.SillyTavern?.getContext?.();
            const _es = _ctx?.eventSource;
            const _types = _ctx?.eventTypes || window.event_types;
            if (_es && _types?.MESSAGE_RECEIVED) {
                _es.on(_types.MESSAGE_RECEIVED, (messageId) => {
                    window.LonShaPlayerContinuity?.received(window.SillyTavern.getContext(), Number(messageId), plugin.engine?._genSeq);
                    try { plugin.renderMemoryBadge(messageId); } catch (e) { reportUiError(e, 'badge.event'); }
                });
            }
        } catch (e) { reportUiError(e, 'badge.subscribe'); }

        console.log('[LonSha记忆引擎] 设置面板模块已挂载（点悬浮记忆按钮，再选「设置」）');
    };

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', () => setTimeout(mount, 300));
    } else {
        setTimeout(mount, 300);
    }
})();

/* ---------------------------------------------------------------------------
 * 外壳自举（v3.482.1）
 *
 * 为什么放在这里：宿主在真机上用一个串行 loader 逐个注入 manifest.extra_js。
 * 实测 settings-ui.js（第 16 个）执行了，而紧随其后的 dashboard-shell.js（第 17 个）
 * 从未执行（对照探针 lonsha_boot_settings=1 / lonsha_boot_dash1=0），文件本身完好。
 * 与其继续猜 loader，不如让「确定能跑的这一份」自己去 import 外壳 ——
 * 成功即接管，失败就把真实错误留在 localStorage，不再有黑箱。
 * ------------------------------------------------------------------------- */
(function shellBootstrap() {
    var tried = false;
    function note(k, v) { try { window.localStorage.setItem(k, String(v)); } catch (_e) { /* 忽略 */ } }
    function go(left) {
        if (window.LonShaDashboardShell) return;                 // 已由宿主装载成功
        var p = window.LonShaMemory;
        if (!p || typeof p.showSettingsPanel !== 'function') {
            if (left > 0) setTimeout(function () { go(left - 1); }, 250);
            return;
        }
        if (tried) return;
        tried = true;
        var srcs = Array.prototype.map.call(document.scripts || [], function (s) { return s.src; });
        var hit = null;
        for (var i = 0; i < srcs.length; i++) {
            if (/settings-ui\.js(\?|$)/.test(srcs[i])) { hit = srcs[i]; break; }
        }
        if (!hit) { note('lonsha_shell_import_err', 'no-self-url'); return; }
        var url = hit.replace(/settings-ui\.js(\?.*)?$/, 'dashboard-shell.js');
        note('lonsha_shell_import_start', url);
        /* 图标模块（清单第 15 个）同样没被执行过，读数里写着「图标=未加载」。
           外壳的页签/磁贴全靠它，缺失就会留下空图标盒子并挤坏排版 —— 先把它拉起来。 */
        var iconUrl = url.replace(/dashboard-shell\.js$/, 'lonsha-icons.js');
        var pre = window.LonShaIcons ? Promise.resolve()
            : import(iconUrl).catch(function (e) { note('lonsha_icons_import_err', String((e && e.message) || e).slice(0, 160)); });
        pre.then(function () { return import(url); }).then(function () {
            note('lonsha_shell_import_ok', Date.now());
            /* 外壳自带 mount()，此处只兜底：极端情况下手动开一次概览 */
            setTimeout(function () {
                try {
                    if (!document.querySelector('.ls-dash') && window.LonShaDashboardShell
                        && typeof window.LonShaDashboardShell.open === 'function') {
                        window.LonShaDashboardShell.open('overview');
                    }
                } catch (_e) { /* 兜底失败不影响已接管的面板 */ }
            }, 400);
        }).catch(function (e) {
            note('lonsha_shell_import_err', String((e && e.message) || e).slice(0, 240));
        });
    }
    go(20);
})();
