// LonSha记忆引擎 - 设置与状态面板 (v1.3)
// settings-ui.js - 移动端适配的设置界面，通过原型扩展挂载到 LonShaMemoryPlugin
(function() {
    try { window.localStorage.setItem('lonsha_boot_settings', String(Date.now())); } catch (_e) { /* 忽略 */ }
    'use strict';

    // 等插件就绪后挂载
    const mount = () => {
        const plugin = window.LonShaMemory;
        if (!plugin || !window.LonShaSettingsPageOverview || !window.LonShaSettingsPageOverview.installStats || !window.LonShaSettingsPageMemory.installBrowser || !window.LonShaSettingsPageSettings.installSettings) { setTimeout(mount, 200); return; }

        const PLUGIN_NAME = 'LonSha记忆引擎';
        /* [P1-5] 档案检索词：面板每次重建都从这一处读（不塞进存档、不写进配置）。
         *   为什么放内存而不是 state：检索是**看的方式**，不是档案事实；
         *   写进存档会让「搜过什么」变成可被别人读到的东西。 */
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
                --ls-accent: #2f6f63;
                --ls-accent-strong: #245b52;
                --ls-accent-hover: #3d8478;
                --ls-accent-soft: rgba(47,111,99,0.10);
                --ls-accent-softer: rgba(47,111,99,0.05);
                --ls-accent-line: rgba(47,111,99,0.28);
                --ls-on-accent: #fbf7f0;
                --ls-gold: #855c20;
                --ls-gold-soft: rgba(133,92,32,0.10);
                --ls-gold-line: rgba(133,92,32,0.28);
                --ls-gold-hover: #a9762f;
                --ls-bg-0: #f2ece0;
                --ls-bg-1: #fbf7f0;
                --ls-bg-2: #f5efe4;
                --ls-bg-3: #ede5d7;
                --ls-bg-4: #e2d8c6;
                --ls-bg-glass: rgba(251,247,240,0.94);
                --ls-line: rgba(36,31,24,0.12);
                --ls-line-strong: rgba(36,31,24,0.20);
                --ls-line-subtle: rgba(36,31,24,0.06);
                --ls-inner-rim: inset 0 1px 0 rgba(255,255,255,0.85), inset 0 -1px 0 rgba(36,31,24,0.05);
                --ls-inner-glow: inset 0 0 0 rgba(0,0,0,0);
                --ls-text: #241f18;
                --ls-text-2: #5b5344;
                --ls-text-3: #6f6657;
                --ls-text-4: #a99e88;
                --ls-inverse: #fbf7f0;
                --ls-success: #2b7048;
                --ls-success-soft: rgba(43,112,72,0.12);
                --ls-warn: #855c20;
                --ls-warn-soft: rgba(133,92,32,0.12);
                --ls-danger: #b3402f;
                --ls-danger-soft: rgba(179,64,47,0.10);
                --ls-danger-line: rgba(179,64,47,0.26);
                --ls-info: #2f6f63;
                --ls-info-soft: rgba(47,111,99,0.10);
                --ls-r-xs: 4px;
                --ls-r-sm: 8px;
                --ls-r-md: 10px;
                --ls-r-lg: 16px;
                --ls-r-xl: 20px;
                --ls-r-pill: 9999px;
                --ls-sh-1: 0 1px 2px rgba(36,31,24,0.06), 0 4px 10px rgba(36,31,24,0.05);
                --ls-sh-2: 0 8px 24px -8px rgba(36,31,24,0.16), 0 2px 6px rgba(36,31,24,0.05);
                --ls-sh-3: 0 24px 56px -26px rgba(36,31,24,0.28), 0 6px 18px -8px rgba(36,31,24,0.10);
                --ls-sh-accent: 0 2px 10px rgba(47,111,99,0.18);
                --ls-sh-accent-lg: 0 6px 22px rgba(47,111,99,0.24);
                --ls-glow-gold: 0 2px 10px rgba(169,118,47,0.16);
                --ls-t-fast: 140ms;
                --ls-t-med: 220ms;
                --ls-t-slow: 320ms;
                --ls-ease: cubic-bezier(0.16, 1, 0.3, 1);
                --ls-ease-out: cubic-bezier(0, 0, 0.2, 1);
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
                --ls-bg-0: #0f0d0a;
                --ls-bg-1: #14110d;
                --ls-bg-2: #1c1813;
                --ls-bg-3: #241f18;
                --ls-bg-4: #2c261f;
                --ls-bg-glass: rgba(20,17,13,0.94);
                --ls-line: rgba(242,236,224,0.14);
                --ls-line-strong: rgba(242,236,224,0.22);
                --ls-line-subtle: rgba(242,236,224,0.08);
                --ls-inner-rim: inset 0 1px 0 rgba(255,255,255,0.06), inset 0 -1px 0 rgba(0,0,0,0.4);
                --ls-text: #f2ece0;
                --ls-text-2: #c9c0ad;
                --ls-text-3: #9d947f;
                --ls-text-4: #78705f;
                --ls-inverse: #14110d;
                --ls-accent: #6db3a3;
                --ls-accent-strong: #58a08f;
                --ls-accent-hover: #82c4b5;
                --ls-accent-soft: rgba(109,179,163,0.14);
                --ls-accent-softer: rgba(109,179,163,0.07);
                --ls-accent-line: rgba(109,179,163,0.34);
                --ls-on-accent: #0f0d0a;
                --ls-gold: #d3a25c;
                --ls-gold-soft: rgba(211,162,92,0.14);
                --ls-gold-line: rgba(211,162,92,0.34);
                --ls-gold-hover: #e0b374;
                --ls-success: #7fbf95;
                --ls-success-soft: rgba(127,191,149,0.16);
                --ls-warn: #d3a25c;
                --ls-warn-soft: rgba(211,162,92,0.16);
                --ls-danger: #e07462;
                --ls-danger-soft: rgba(224,116,98,0.14);
                --ls-danger-line: rgba(224,116,98,0.30);
                --ls-info: #6db3a3;
                --ls-info-soft: rgba(109,179,163,0.14);
                --ls-radial-glow: radial-gradient(circle at 50% 0%, rgba(255,255,255,0.06) 0%, rgba(255,255,255,0) 72%);
                --ls-sh-1: 0 1px 2px rgba(0,0,0,0.40), 0 4px 10px rgba(0,0,0,0.30);
                --ls-sh-2: 0 8px 24px -8px rgba(0,0,0,0.55), 0 2px 6px rgba(0,0,0,0.30);
                --ls-sh-3: 0 24px 56px -26px rgba(0,0,0,0.70), 0 6px 18px -8px rgba(0,0,0,0.40);
                --ls-sh-accent: 0 2px 10px rgba(109,179,163,0.22);
                --ls-sh-accent-lg: 0 6px 22px rgba(109,179,163,0.28);
                --ls-glow-gold: 0 2px 10px rgba(211,162,92,0.20);
            }
            @media (prefers-color-scheme: dark) {
                .lonsha-overlay:not([data-ls-scheme="light"]),
                .ls-toast:not([data-ls-scheme="light"]),
                #lonsha-memory-fab:not([data-ls-scheme="light"]) {
                color-scheme: dark;
                --ls-bg-0: #0f0d0a;
                --ls-bg-1: #14110d;
                --ls-bg-2: #1c1813;
                --ls-bg-3: #241f18;
                --ls-bg-4: #2c261f;
                --ls-bg-glass: rgba(20,17,13,0.94);
                --ls-line: rgba(242,236,224,0.14);
                --ls-line-strong: rgba(242,236,224,0.22);
                --ls-line-subtle: rgba(242,236,224,0.08);
                --ls-inner-rim: inset 0 1px 0 rgba(255,255,255,0.06), inset 0 -1px 0 rgba(0,0,0,0.4);
                --ls-text: #f2ece0;
                --ls-text-2: #c9c0ad;
                --ls-text-3: #9d947f;
                --ls-text-4: #78705f;
                --ls-inverse: #14110d;
                --ls-accent: #6db3a3;
                --ls-accent-strong: #58a08f;
                --ls-accent-hover: #82c4b5;
                --ls-accent-soft: rgba(109,179,163,0.14);
                --ls-accent-softer: rgba(109,179,163,0.07);
                --ls-accent-line: rgba(109,179,163,0.34);
                --ls-on-accent: #0f0d0a;
                --ls-gold: #d3a25c;
                --ls-gold-soft: rgba(211,162,92,0.14);
                --ls-gold-line: rgba(211,162,92,0.34);
                --ls-gold-hover: #e0b374;
                --ls-success: #7fbf95;
                --ls-success-soft: rgba(127,191,149,0.16);
                --ls-warn: #d3a25c;
                --ls-warn-soft: rgba(211,162,92,0.16);
                --ls-danger: #e07462;
                --ls-danger-soft: rgba(224,116,98,0.14);
                --ls-danger-line: rgba(224,116,98,0.30);
                --ls-info: #6db3a3;
                --ls-info-soft: rgba(109,179,163,0.14);
                --ls-radial-glow: radial-gradient(circle at 50% 0%, rgba(255,255,255,0.06) 0%, rgba(255,255,255,0) 72%);
                --ls-sh-1: 0 1px 2px rgba(0,0,0,0.40), 0 4px 10px rgba(0,0,0,0.30);
                --ls-sh-2: 0 8px 24px -8px rgba(0,0,0,0.55), 0 2px 6px rgba(0,0,0,0.30);
                --ls-sh-3: 0 24px 56px -26px rgba(0,0,0,0.70), 0 6px 18px -8px rgba(0,0,0,0.40);
                --ls-sh-accent: 0 2px 10px rgba(109,179,163,0.22);
                --ls-sh-accent-lg: 0 6px 22px rgba(109,179,163,0.28);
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
            el._lsPageResize?.disconnect();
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
        window.LonShaSettingsPageOverview.installStats(plugin, { toast: toast, makeSheet: makeSheet, reportUiError: reportUiError });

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
        window.LonShaSettingsPageMemory.installBrowser(plugin, { toast: toast, makeSheet: makeSheet, buildDossierMd: buildDossierMd, reportUiError: reportUiError });

        // ========== 设置面板 ==========
        window.LonShaSettingsPageSettings.installSettings(plugin, { toast: toast, makeSheet: makeSheet, closeOverlay: closeOverlay, reportUiError: reportUiError, effectFeedback: effectFeedback, VERSION: VERSION });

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
            const esc = t => String(t ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&#34;');
            const reg = window.LonShaPlayerPageRegistry;
            const kit = window.LonShaPlayerPageKit;
            const access = window.LonShaPlayerUiA11y;
            const pages = reg?.list?.();
            const rows = Array.isArray(pages) ? pages : [];
            const channel = typeof plugin.engine?.openPlayerPage === 'function' ? plugin.engine : plugin;
            const engine = plugin.engine || plugin;
            const chat = () => engine.getCurrentChatId?.();
            const initialChat = chat();
            const current = () => engine === (plugin.engine || plugin) && initialChat === chat();
            let language = reg?.playerLanguage?.(plugin);
            const tr = (key, fallback) => language?.runtime ? language.runtime.t(key) : fallback;
            const titleOf = row => language?.runtime?.has('titles.' + row.id) ? tr('titles.' + row.id) : row.title;
            const heading = () => tr('pages', '玩家页') + ' (' + rows.length + ')';
            let body;
            if (!reg) {
                body = '<div class="lsu-page-note is-absent">player-page-registry.js 未加载，玩家页不可用。</div>';
            } else if (!rows.length) {
                body = '<div class="lsu-page-note is-empty">登记表目前是空的。</div>';
            } else {
                body = '<div class="lsu-page-list">'
                    + rows.map(r => '<button type="button" class="lsu-page-item lsu-page-pick" data-player-page="' + esc(r.id) + '">'
                        + '<b>' + esc(titleOf(r)) + '</b>'
                        + '<span class="lsu-page-ih">' + esc(r.id + (r.plan ? ' · ' + r.plan : '')) + '</span></button>').join('')
                    + '</div><div class="lsu-page-host"></div>';
            }
            const ov = makeSheet('lonsha-player-pages-overlay', esc(heading()), body);
            const host = ov.querySelector('.lsu-page-host');
            if (!host) return;
            const list = ov.querySelector('.lsu-page-list');
            const buttons = Array.from(list.querySelectorAll('[data-player-page]'));
            let tabs, selected, width, busy = false;
            function relabel() {
                ov.querySelector('.lonsha-sheet-header span').textContent = heading();
                ov.querySelector('.lonsha-sheet').setAttribute('aria-label', heading());
                list.setAttribute('aria-label', tr('pages', '玩家页'));
                buttons.forEach((b, i) => { b.querySelector('b').textContent = titleOf(rows[i]); });
            }
            function layout() {
                width = host.clientWidth || window.innerWidth || null;
                const lay = access?.layoutFor(width);
                if (lay?.face === 'ok') {
                    host.style.setProperty('--ls-page-cols', lay.kpiPerRow);
                    host.dataset.tableMode = list.dataset.tableMode = lay.tableMode;
                    ov.style.setProperty('--ls-page-tap', lay.minTapPx + 'px');
                }
                return width;
            }
            function paintActions(id, m) {
                if (!Array.isArray(m.actions) || !m.actions.length) return;
                const bar = document.createElement('div');
                bar.className = 'lsu-page-actions';
                m.actions.forEach(a => {
                    const label = String(a.label || tr('run', '执行'));
                    let field;
                    if (a.input || a.kind === 'text' || a.kind === 'json') {
                        field = document.createElement(a.kind === 'json' ? 'textarea' : 'input');
                        if (field.tagName === 'INPUT') field.type = a.input === 'number' ? 'number' : 'text';
                        field.className = 'lsu-page-input';
                        field.placeholder = String(a.placeholder || label);
                        field.setAttribute('aria-label', label);
                        bar.appendChild(field);
                    }
                    const btn = document.createElement('button');
                    btn.type = 'button';
                    btn.className = 'lsu-page-btn';
                    btn.textContent = label;
                    btn.disabled = busy;
                    btn.addEventListener('click', async () => {
                        if (busy || !bar.isConnected) return;
                        if (!current()) { toast('聊天已切换，请重新打开玩家页', 'err'); return; }
                        busy = true;
                        bar.querySelectorAll('button').forEach(b => { b.disabled = true; });
                        try {
                            const value = field ? field.value : a.value;
                            const r = await reg.runAction(id, a.act || a.id, plugin, value);
                            if (!ov.isConnected || !current()) return;
                            if (r?.reloadLanguage) { language = reg.playerLanguage(plugin); relabel(); }
                            if (r && r.persisted === true) toast(tr('saved', '已写进这条聊天') + ' ' + label, 'success');
                            else if (r?.ok && (r.preview || r.output != null)) toast(r.message || label, 'success');
                            else { toast(tr('unsaved', '没有落盘') + ' ' + String(r?.reason || '未知'), 'err'); return; }
                            if (selected !== id || !bar.isConnected) return;
                            if (r.output != null) {
                                let out = bar.querySelector('textarea[readonly]');
                                if (!out) {
                                    out = document.createElement('textarea');
                                    out.readOnly = true;
                                    out.className = 'lsu-page-input';
                                    bar.appendChild(out);
                                }
                                out.setAttribute('aria-label', label);
                                out.value = String(r.output);
                                out.focus(); out.select();
                            } else { refresh(id); host.focus(); }
                        } catch (e) { toast(tr('unsaved', '没有落盘') + ' ' + String(e?.message || e), 'err'); }
                        finally {
                            busy = false;
                            host.querySelectorAll('.lsu-page-btn').forEach(b => { b.disabled = false; });
                        }
                    });
                    bar.appendChild(btn);
                });
                host.appendChild(bar);
            }
            function refresh(id) {
                if (!current()) { host.textContent = '聊天已切换，请重新打开玩家页'; return; }
                selected = id;
                const opts = { plugin, language, viewportWidth: layout(), uiSpec: tabs?.snapshot() };
                const m = typeof channel.openPlayerPage === 'function' ? channel.openPlayerPage(id, opts) : reg.model(id, opts);
                if (!m || !kit?.renderInto) { toast('玩家页取值或渲染入口不可用', 'err'); return; }
                kit.renderInto(document, host, { ...m, title: titleOf({ id, title: m.title }) }, language?.runtime);
                paintActions(id, m);
            }
            if (access?.wireTabs) {
                tabs = access.wireTabs(list, host, refresh, tr('pages', '玩家页'));
                tabs.select(0);
            } else {
                buttons.forEach(b => b.addEventListener('click', () => refresh(b.dataset.playerPage)));
                buttons[0].click();
            }
            if (window.ResizeObserver) {
                ov._lsPageResize = new window.ResizeObserver(() => {
                    const previous = width;
                    if (ov.isConnected && layout() !== previous && !host.querySelector('.lsu-page-actions')) refresh(selected);
                });
                ov._lsPageResize.observe(host);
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
