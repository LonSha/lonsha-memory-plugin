// LonSha记忆引擎 - Dashboard 外壳 (v1.1)
// v1.1（随 Dashboard v2 一起提交）：只新增两个只读扩展事件，渲染 / ID / API 与 v1.0 完全一致：
//   window  'lonsha:dashboard-enhanced'  detail = { dash, overlay, legacy, plugin, state, diag, setView, refreshHealth, isDev }
//   .ls-dash 'ls-dash:view'               detail = { view }
//   ui/dashboard-v2.js 监听它们来升级视觉；没装 v2 时事件无人监听，行为不变。
// ui/dashboard-shell.js —— 在不改 settings-ui.js 一行代码的前提下，把设置面板包装成
// 「概览 / 记忆 / 设置」三入口的玩家 Dashboard；原 general / narrative / health /
// retrieval / advanced 五个页签整体收进「开发者模式」。
//
// 契约（不破坏既有 API）：
//   · plugin.showSettingsPanel / showPlayerHome / showStatsPanel / showBrowser … 签名与行为不变；
//     本文件只在 showSettingsPanel 返回后对已生成的 #lonsha-settings-overlay 做「包装」。
//   · 原有 DOM 节点只「搬家」不重建：所有 id（ls-pane-general、ls-save、data-cfg …）、
//     事件监听、保存 / 未保存计数 / 关闭拦截逻辑全部保持原样。
//   · 原页签切换仍走 settings-ui 自己的 _syncTabs（通过 .click() 触发），不复制它的逻辑。
//   · 主题：<html data-lonsha-theme="light|dark">；auto 时按 SillyTavern 背景亮度决定。
//
// 加载：manifest.json -> extra_js 中紧跟 "settings-ui.js" 之后加入 "ui/dashboard-shell.js"；
//       样式由 css/style.css 顶部 @import 的 dashboard.css 提供。
// 关闭：localStorage.setItem('lonsha.ui.dashboard', 'off') 后刷新，即回到旧面板。
(function () {
    /* 执行探针：证明本文件确实被浏览器执行过（对照 lonsha_boot_settings）。 */
    try { window.localStorage.setItem('lonsha_boot_dash1', String(Date.now())); } catch (_e) { /* 忽略 */ }
    'use strict';
    /* v1.2：图标一律走 LonShaIcons（ui/lonsha-icons.js，原创 SVG）；没加载时退化为空，不再出现任何字符图标 */
    const I = (name, opts) => { try { const L = window.LonShaIcons; return L ? L.svg(name, opts) : ''; } catch (_) { return ''; } };

    const VERSION = '1.2.0';
    const LS_KEYS = {
        enabled: 'lonsha.ui.dashboard',   // 'off' 关闭外壳
        theme: 'lonsha.ui.theme',         // 'auto' | 'light' | 'dark'
        skin: 'lonsha.ui.skin',           // ''（纸墨）| 'night' | 'pastel' | 'jade'
        themeSource: 'lonsha.ui.themeSource', // 'brand' | 'st'
        dev: 'lonsha.ui.devMode',         // '1' 开启开发者模式
        fab: 'lonsha.ui.fabTarget',       // 'dashboard'（默认）| 'home'
        view: 'lonsha.ui.lastView',
        homeTarget: 'lonsha.ui.homeTarget',   // 'dashboard'（默认）| 'home'（回落旧主页）
    };
    const LEGACY_STYLE_MARKER = 'LonSha 设置面板 · 精密档案室微质感';
    const OVERLAY_ID = 'lonsha-settings-overlay';
    const PROFILES = [
        { id: 'balanced', label: '平衡', hint: '推荐' },
        { id: 'quality', label: '细致', hint: '记得更多' },
        { id: 'low-cost', label: '省流', hint: '更少调用' },
    ];

    const store = {
        get(k, d) { try { const v = window.localStorage.getItem(k); return v == null ? d : v; } catch (_) { return d; } },
        set(k, v) { try { window.localStorage.setItem(k, String(v)); } catch (_) { /* 隐私模式忽略 */ } },
    };
    const esc = (t) => String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const warn = (tag, e) => { try { (window.LonShaMemory?.reportError || console.warn)(e, 'dashboard-shell.' + tag); } catch (_) { /* 忽略 */ } };

    // ------------------------------------------------------------------
    // 主题
    // ------------------------------------------------------------------
    function parseRgb(str) {
        const m = /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+))?/.exec(String(str || ''));
        if (!m) return null;
        return { r: +m[1], g: +m[2], b: +m[3], a: m[4] == null ? 1 : +m[4] };
    }
    function relLum({ r, g, b }) {
        const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
        return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
    }
    /** 读取 SillyTavern 主题明暗：优先 --SmartThemeBlurTintColor，其次 body 背景，最后系统偏好 */
    function detectHostScheme() {
        try {
            const root = getComputedStyle(document.documentElement);
            const probe = document.createElement('span');
            probe.style.cssText = 'position:absolute;visibility:hidden;pointer-events:none;color:var(--SmartThemeBlurTintColor, transparent)';
            document.body.appendChild(probe);
            const tint = parseRgb(getComputedStyle(probe).color);
            probe.remove();
            if (tint && tint.a > 0.05) return relLum(tint) < 0.35 ? 'dark' : 'light';
            const bg = parseRgb(getComputedStyle(document.body).backgroundColor);
            if (bg && bg.a > 0.05) return relLum(bg) < 0.35 ? 'dark' : 'light';
            void root;
        } catch (e) { warn('detect-scheme', e); }
        return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
    function applyTheme() {
        const pref = store.get(LS_KEYS.theme, 'auto');
        const resolved = pref === 'light' || pref === 'dark' ? pref : detectHostScheme();
        const html = document.documentElement;
        html.setAttribute('data-lonsha-theme', resolved);
        html.setAttribute('data-lonsha-theme-pref', pref);
        /* 皮肤（v7）：整张纸换一套（纸墨/夜墨/粉彩/青玉）。
           与明暗是正交的两件事 —— skin 是全量 token 覆盖，CSS 里写在明暗块之后，
           同权后者胜，所以挂了 skin 时明暗开关让位。空串 = 纸墨（跟随明暗）。 */
        const sk = store.get(LS_KEYS.skin, '');
        if (SKINS.indexOf(sk) >= 0) html.setAttribute('data-lonsha-skin', sk);
        else rmAttr(html, 'data-lonsha-skin');
        if (store.get(LS_KEYS.themeSource, 'brand') === 'st') html.setAttribute('data-lonsha-theme-source', 'st');
        else rmAttr(html, 'data-lonsha-theme-source');
        return resolved;
    }
    const SKINS = ['night', 'pastel', 'jade'];
    function setTheme(pref) {
        store.set(LS_KEYS.theme, ['light', 'dark', 'auto'].includes(pref) ? pref : 'auto');
        return applyTheme();
    }
    /* 皮肤：不合法的值一律当 '纸墨'（空串）—— 不把脏值写进 DOM 属性。 */
    function setSkin(name) {
        store.set(LS_KEYS.skin, SKINS.includes(name) ? name : '');
        return applyTheme();
    }
    function getSkin() {
        const sk = store.get(LS_KEYS.skin, '');
        return SKINS.includes(sk) ? sk : '';
    }

    // ------------------------------------------------------------------
    // 旧内联样式下线（只在 dashboard.css 确实已加载时才做，避免面板失去样式）
    // ------------------------------------------------------------------
    function cssReady() {
        try { return getComputedStyle(document.documentElement).getPropertyValue('--ls-dash-css').trim() === '1'; }
        catch (_) { return false; }
    }
    /* 属性删除守卫：判据里用假 DOM（没有 removeAttribute），裸调会把整个外壳拖崩。
     * 外壳是「可选增强」—— 它炸掉不该让面板一起不可用，所以这里一律吞掉并继续。 */
    const rmAttr = (el, key) => { try { if (el && typeof el.removeAttribute === 'function') el.removeAttribute(key); } catch (_e) { /* 假 DOM */ } };

    /* 外壳能力探针：把「同伴模块在不在场」写成一份读数（overlay.dataset.lsDashCaps）。
     * 只在装配点汇总一次，避免每个模块各自探测、各自判断降级。 */
    function probeModules() {
        const v = (o) => (o && typeof o.version === 'string' ? o.version : '');
        return ['icons=' + v(window.LonShaIcons), 'v2=' + v(window.LonShaDashboardV2), 'dev=' + v(window.LonShaDevConsole)].join(';');
    }

    function neutralizeLegacyStyle() {
        if (!cssReady()) return false;
        let n = 0;
        document.querySelectorAll('style:not([data-ls-neutralized])').forEach((el) => {
            if ((el.textContent || '').indexOf(LEGACY_STYLE_MARKER) >= 0) {
                el.setAttribute('media', 'not all');
                el.setAttribute('data-ls-neutralized', VERSION);
                n++;
            }
        });
        return n > 0;
    }

    // ------------------------------------------------------------------
    // 数据读取（只读，全部容错；读不到 ≠ 0，用 null 区分）
    // ------------------------------------------------------------------
    function readState(plugin) {
        const s = plugin && plugin.engine;
        const cfg = (s && s.config && s.config.config) || {};
        const summaries = s && s.summary && Array.isArray(s.summary.summaries) ? s.summary.summaries : null;
        let suspense = null;
        try { suspense = s && s.suspense && typeof s.suspense.openItems === 'function' ? (s.suspense.openItems() || []) : null; } catch (e) { warn('suspense', e); }
        const chars = s && s.status && s.status.characters ? Object.keys(s.status.characters) : null;
        const running = cfg.enabled !== false && cfg.extractionEnabled !== false;
        const hasApi = cfg.apiProviderCustom === true ? !!(cfg.apiUrl && cfg.apiKey && cfg.apiModel) : true;
        return {
            progress: window.LonShaPlayerContinuity?.progress(window.SillyTavern?.getContext?.(), s),
            cfg,
            running,
            hasApi,
            profile: cfg.extractionProfile || 'balanced',
            memoryCount: summaries ? summaries.length : null,
            recent: summaries ? summaries.slice(-4).reverse() : null,
            suspense,
            chars,
        };
    }

    // ------------------------------------------------------------------
    // 视图模板
    // ------------------------------------------------------------------
    const num = (v) => (v == null ? '—' : String(v));
    function heroHTML(st) {
        const state = !st.running ? 'off' : (st.hasApi ? 'ok' : 'warn');
        const title = state === 'ok' ? '自动整理已开启' : (state === 'warn' ? '还差一步：填写专用接口' : '自动记忆已暂停');
        const sub = state === 'ok'
            ? '新剧情将按当前设置整理。'
            : (state === 'warn' ? '去「设置」填好接口地址、密钥和模型。' : '在「设置」里打开「启用记忆」和「自动记住新剧情」。');
        return `<div class="ls-hero" data-state="${state}" role="status">
                <span class="ls-hero-dot" aria-hidden="true"></span>
                <div><div class="ls-hero-title">${title}</div><div class="ls-hero-sub">${sub}</div></div>
            </div>`;
    }
    function profileSegHTML(st, name) {
        return `<div class="ls-seg" role="radiogroup" aria-label="记忆档位" data-dash-profiles="${name}">
            ${PROFILES.map(p => `<button type="button" class="ls-seg-btn" role="radio" data-dash-profile="${p.id}" aria-checked="${st.profile === p.id}" title="${esc(p.hint)}">${esc(p.label)}</button>`).join('')}
        </div>`;
    }
    function overviewHTML(st) {
        const recent = st.recent;
        const sus = st.suspense;
        const susN = sus ? sus.length : null;
        return `<section class="ls-dash-pane" id="ls-dash-overview" role="tabpanel" aria-labelledby="ls-dash-tab-overview" tabindex="0">
            <div class="ls-overview-grid">
                <div class="ls-card ls-card-wide">
                    ${heroHTML(st)}
                    ${Object.entries({organized:'最近整理的摘要',saved:'确认保存的摘要',injected:'上轮写入提示'}).map(([k,label]) => `<div class="ls-hint">${label}：${esc(st.progress?.[k] || '尚未确认')}</div>`).join('')}
                    <div class="ls-kpis">
                        <div class="ls-kpi"><div class="ls-kpi-v">${num(st.memoryCount)}</div><div class="ls-kpi-k">段剧情已记住</div></div>
                        <div class="ls-kpi"><div class="ls-kpi-v">${num(st.chars ? st.chars.length : null)}</div><div class="ls-kpi-k">位登场人物</div></div>
                        <div class="ls-kpi" data-tone="${susN ? 'warn' : 'ok'}"><div class="ls-kpi-v">${num(susN)}</div><div class="ls-kpi-k">条未完约定</div></div>
                    </div>
                </div>
                <div class="ls-card">
                    <div class="ls-card-head"><h3 class="ls-card-title">记忆档位</h3><span class="ls-badge" data-tone="muted">切换即保存</span></div>
                    ${profileSegHTML(st, 'overview')}
                    <div class="ls-card-head"><h3 class="ls-card-title">记忆健康</h3><button type="button" class="ls-card-link" data-dash-go="health">详情${I('chevron-right')}</button></div>
                    <div class="ls-meter" id="ls-dash-health-meter" data-tone="ok" role="meter" aria-label="记忆健康度" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><span style="width:0%"></span></div>
                    <p class="ls-hint" id="ls-dash-health-text">正在体检…</p>
                </div>
                <div class="ls-card">
                    <div class="ls-card-head"><h3 class="ls-card-title">最近记住的事</h3><button type="button" class="ls-card-link" data-dash-act="timeline">时间线${I('chevron-right')}</button></div>
                    ${recent == null
                        ? '<div class="ls-empty" data-kind="error"><span class="ls-empty-ico" aria-hidden="true">' + I('warning') + '</span>暂时读不到记忆数据，重开面板试试。</div>'
                        : (recent.length === 0
                            ? '<div class="ls-empty"><span class="ls-empty-ico" aria-hidden="true">' + I('sparkles') + '</span>还没有记录。继续聊天，这里会自动写下发生过的事。</div>'
                            : `<ul class="ls-list">${recent.map(m => {
                                const text = String(m.text || m.summary || '');
                                return `<li class="ls-list-item"><div class="ls-list-main"><div class="ls-list-text">${esc(text.slice(0, 80))}${text.length > 80 ? '…' : ''}</div><div class="ls-list-meta">第 ${esc(m.floor ?? '?')} 楼</div></div></li>`;
                            }).join('')}</ul>`)}
                </div>
                ${susN ? `<div class="ls-card ls-card-wide">
                    <div class="ls-card-head"><h3 class="ls-card-title">未完的约定与悬念</h3><button type="button" class="ls-card-link" data-dash-act="suspense">全部 ${susN} 条${I('chevron-right')}</button></div>
                    <ul class="ls-list">${sus.slice(0, 3).map(it => `<li class="ls-list-item"><span class="ls-badge" data-tone="warn">约定</span><div class="ls-list-main"><div class="ls-list-text">${esc(it.content || it.title || it.text || '')}</div><div class="ls-list-meta">${it.floor != null ? '第 ' + esc(it.floor) + ' 楼起' : '进行中'}</div></div></li>`).join('')}</ul>
                </div>` : ''}
            </div>
        </section>`;
    }
    function memoryHTML(st, plugin) {
        const has = (fn) => typeof plugin[fn] === 'function';
        const viz = ['showVisualizer', 'openVisualizer', 'showVisualPanel', 'showMemoryVisual'].find(has);
        const tiles = [
            has('showStatsPanel') && { act: 'overview', ico: 'book', t: '记忆总览', s: '所有档案一览' },
            has('showBrowser') && { act: 'timeline', ico: 'clock', t: '故事时间线', s: '按楼层回看' },
            has('showBrowser') && { act: 'people', ico: 'people', t: '人物', s: st.chars ? `${st.chars.length} 位登场` : '登场人物档案' },
            has('showBrowser') && { act: 'suspense', ico: 'flag', t: '约定与悬念', s: st.suspense ? `${st.suspense.length} 条未完` : '未兑现的承诺' },
            viz && { act: 'viz', ico: 'graph', t: '关系图', s: '谁和谁有关', fn: viz },
            has('showCheckpoints') && { act: 'ckpt', ico: 'bookmark', t: '检查点', s: '先存一份再动手' },
            has('showCorrectionPanel') && { act: 'correct', ico: 'pencil', t: '纠正记忆', s: '记错了就改' },
        ].filter(Boolean);
        const chars = st.chars || [];
        return `<section class="ls-dash-pane" id="ls-dash-memory" role="tabpanel" aria-labelledby="ls-dash-tab-memory" tabindex="0">
            <div class="ls-tiles">
                ${tiles.map(x => `<button type="button" class="ls-tile" data-dash-act="${x.act}"${x.fn ? ` data-dash-fn="${x.fn}"` : ''}><span class="ls-tile-ico" aria-hidden="true" data-ico="${x.ico}">${I(x.ico)}</span><span class="ls-tile-title">${x.t}</span><span class="ls-tile-sub">${esc(x.s)}</span></button>`).join('')}
            </div>
            <div class="ls-card u-mt-3">
                <div class="ls-card-head"><h3 class="ls-card-title">这里的人</h3>${chars.length ? `<button type="button" class="ls-card-link" data-dash-act="people">全部${I('chevron-right')}</button>` : ''}</div>
                ${chars.length
                    ? `<div class="ls-chips">${chars.slice(0, 12).map(n => `<button type="button" class="ls-home-chip" data-dash-act="people">${esc(n)}</button>`).join('')}</div>`
                    : '<div class="ls-empty"><span class="ls-empty-ico" aria-hidden="true">' + I('person') + '</span>人物出现后会自动建档。</div>'}
            </div>
        </section>`;
    }
    /* 强调色真源在 dashboard-v2.js 的 ACCENTS；这里只放一份同值名单，
       用途是给设置页 schema 生成选项（真源写值、这里只写标签）。 */
    const ACCENT_KEYS = ['ice', 'iris', 'rose', 'jade', 'amber', 'graphite'];
    const ACCENT_LABELS = { ice: '冰蓝', iris: '鸢尾', rose: '蔷薇', jade: '青玉', amber: '琥珀', graphite: '石墨' };

    function settingsExtraHTML(dev) {
        const pref = store.get(LS_KEYS.theme, 'auto');
        const src = store.get(LS_KEYS.themeSource, 'brand');
        return `<div class="ls-dash-settings-extra">
            <div class="ls-group">
                <div class="ls-group-title">外观</div>
                <div class="ls-seg" role="radiogroup" aria-label="主题">
                    ${[['auto', '跟随酒馆'], ['light', '浅色'], ['dark', '深色']].map(([v, l]) => `<button type="button" class="ls-seg-btn" role="radio" data-dash-theme="${v}" aria-checked="${pref === v}">${l}</button>`).join('')}
                </div>
                <label class="ls-row ls-switch"><span class="ls-switch-text"><span class="ls-switch-title">配色跟随酒馆主题</span><br><span class="ls-switch-sub">面板底色和文字色取自当前 SillyTavern 主题</span></span><input type="checkbox" data-dash-themesrc ${src === 'st' ? 'checked' : ''}></label>
            </div>
            <div class="ls-group">
                <div class="ls-group-title">进阶</div>
                <label class="ls-row ls-switch"><span class="ls-switch-text"><span class="ls-switch-title">开发者模式</span><br><span class="ls-switch-sub">显示检索、实验室、体检详情等调参页</span></span><input type="checkbox" data-dash-dev ${dev ? 'checked' : ''}></label>
            </div>
            <div class="ls-group">
                <div class="ls-group-title">外观细则</div>
                <button type="button" class="ls-btn" data-ls-open-appearance>打开外观设置面板</button>
                <div class="ls-switch-sub">声明式设置页（ui-settings-panel.js 渲染，lonsha-settings.css 提供视觉）：视觉层 v2 / v3、强调色、开发者模式、外壳总开关。改完重新打开面板即生效。</div>
            </div>
        </div>`;
    }
    /* v1.2：宿主面板（settings-ui.js）的「界面骨架」文字里常带字符图标（页签、标题、按钮）。
       只清理骨架元素的前导 / 独立字符图标，绝不碰记忆正文与用户输入；页签按 data-tab 换成 SVG。
       正则全部用 \u 转义书写，本文件不含任何字符图标本身。 */
    const GLYPH_RE = /[\u{1F000}-\u{1FAFF}\u{2190}-\u{21FF}\u{2300}-\u{23FF}\u{25A0}-\u{25FF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}\u{20E3}]+\s*/gu;
    const TAB_ICONS = { general: 'sparkles', narrative: 'book', health: 'heart-pulse', retrieval: 'archive', advanced: 'wand' };
    const CHROME = '.ls-tab-btn, .lonsha-sheet-header > span, .lonsha-sheet-close, .ls-btn, .ls-section-title, .ls-group-title, .ls-card-title, .ls-health-more > summary, .ls-switch-title';
    function scrubChromeGlyphs(root) {
        if (!root || !root.querySelectorAll) return 0;
        let n = 0;
        root.querySelectorAll(CHROME).forEach((el) => {
            if (el.closest('.ls-dash-title') || el.dataset.lsScrubbed) return;
            const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
            const texts = [];
            while (walker.nextNode()) texts.push(walker.currentNode);
            let hit = false;
            texts.forEach((t) => { const v = t.nodeValue, nv = v.replace(GLYPH_RE, ''); if (nv !== v) { t.nodeValue = nv; hit = true; n++; } });
            if (!hit) return;
            el.dataset.lsScrubbed = '1';
            const ico = el.classList.contains('lonsha-sheet-close') ? 'xmark'
                : (el.id === 'ls-diag-back' ? 'chevron-left' : (el.id === 'ls-diag-entry' ? 'wand' : TAB_ICONS[el.dataset.tab]));
            if (ico) el.insertAdjacentHTML('afterbegin', I(ico));
        });
        return n;
    }

    function navHTML() {
        const tabs = [['overview', 'rings', '概览'], ['memory', 'brain', '记忆'], ['settings', 'gear', '设置'], ['dev', 'cmd', '开发者']];
        return `<div class="ls-dash-nav" role="tablist" aria-label="记忆引擎" aria-orientation="horizontal">
            ${tabs.map(([id, ico, label]) => `<button type="button" class="ls-dash-tab" role="tab" id="ls-dash-tab-${id}" data-dash-tab="${id}" aria-selected="false" tabindex="-1" aria-controls="${id === 'settings' || id === 'dev' ? 'ls-dash-legacy' : 'ls-dash-' + id}"><span class="ls-dash-tab-ico" aria-hidden="true">${I(ico, { fill: true }) || I(ico)}</span><span class="ls-dash-tab-label">${label}</span></button>`).join('')}
        </div>`;
    }

    // ------------------------------------------------------------------
    // 包装
    // ------------------------------------------------------------------
    let pendingView = null;

    /* 接管失败必须是看得见的：修前这里只 console.warn，用户在真机上只能得到
       「和以前一样」，而排查者拿不到任何信号。 */
    function showEnhanceError(overlay, err, stage) {
        try {
            if (!overlay || !overlay.insertAdjacentHTML) return;
            const msg = (err && (err.message || err)) || '未知错误';
            overlay.insertAdjacentHTML('afterbegin',
                '<div class="ls-dash-devnote" role="note" data-ls-enhance-error="1" style="border-left:3px solid #c0392b">'
                + '<span>外壳接管失败（' + esc(String(stage || '')) + '）：' + esc(String(msg).slice(0, 180)) + '</span></div>');
        } catch (_e) { /* 提示失败也不能再抛 */ }
    }

    function enhance(overlay, plugin, diag) {
        if (!overlay || overlay.dataset.lsDash === '1') return null;
        const sheet = overlay.querySelector('.lonsha-sheet');
        const body = overlay.querySelector('.lonsha-sheet-body');
        if (!sheet || !body) return null;
        neutralizeLegacyStyle();
        overlay.dataset.lsDash = '1';
        /* 读数探针失败不许把整个接管拖崩（修前：这里抛错会带着 lsDash='1' 一起留下，
           面板从此再也接管不了，而用户只看到「和以前一样」）。 */
        try { overlay.dataset.lsDashCaps = probeModules(); } catch (_e) { overlay.dataset.lsDashCaps = 'probe-failed'; }
        sheet.classList.add('ls-dash-sheet');
        try { overlay.querySelectorAll('[data-ls-shell-mark]').forEach((n) => n.remove()); } catch (_e) { /* 记号清理失败无妨 */ }
        const head = overlay.querySelector('.lonsha-sheet-header > span');
        if (head) {
            head.textContent = '';
            head.classList.add('ls-dash-title');
            /* 题首两行：主题 + 一句用途（world-axis 顶栏同款）。副标题只在正常面出现，
               开发者面已经有 ‹ 返回 与门禁读数，再塞一句话只会挤掉标题。 */
            const sub = diag ? '' : '<span class="ls-dash-title-sub">你聊过的，它自己整理好了</span>';
            head.insertAdjacentHTML('afterbegin', `<span class="ls-dash-title-ico" aria-hidden="true">${I('brain', { fill: true })}</span><span class="ls-dash-title-text">${diag ? '记忆引擎 · 开发者' : '记忆引擎'}</span>${sub}`);
        }
        scrubChromeGlyphs(overlay);

        /* 默认开（默认值 '0' -> '1'）：做完了却默认关着，用户永远不知道有这一层。
         * 显式关过仍尊重（存 '0' 即关），只是「没存过」时算开。 */
        let dev = diag || store.get(LS_KEYS.dev, '0') === '1';
        const st = readState(plugin);

        // 1. 原 body 内容整体搬入 .ls-dash-legacy（节点搬家，监听器与 id 不变）
        const legacy = document.createElement('div');
        legacy.className = 'ls-dash-legacy';
        legacy.id = 'ls-dash-legacy';
        legacy.setAttribute('role', 'tabpanel');
        while (body.firstChild) legacy.appendChild(body.firstChild);
        legacy.insertAdjacentHTML('afterbegin', '<div class="ls-dash-devnote" role="note"><span aria-hidden="true">' + I('cmd') + '</span><span>开发者模式：以下是引擎的全部原始页签与调参项。普通游玩不需要改动这里。</span></div>');
        /* 外观闸读数：把决定「看起来像不像新 UI」的四道闸印在面板上。
         *   每一道都曾默认关着、且没有任何界面提示 —— 用户只能觉得「做了没效果」。
         *   现在一眼可见：v2 / v3 / dev 是否开、v2 的 CSS 探针是否就绪。 */
        try {
            const gateOn = (k) => (store.get(k, '1') === '1' ? '开' : '关');
            const iconVer = (window.LonShaIcons && window.LonShaIcons.version) || '未加载';
            /* 两个探针是两个变量：主 CSS 看 --ls-dash-css，v2 看 --ls-dash-v2-css。 */
            const v2CssReady = () => {
                try { return getComputedStyle(document.documentElement)
                    .getPropertyValue('--ls-dash-v2-css').trim() === '1'; }
                catch (_e) { return false; }
            };
            const gateLine = '外观闸：v2=' + gateOn('lonsha.ui.v2')
                + ' · v3=' + gateOn('lonsha.ui.v3')
                + ' · dev=' + (dev ? '开' : '关')
                + ' · 主CSS=' + (cssReady() ? '就绪' : '未就绪')
                + ' · v2CSS=' + (v2CssReady() ? '就绪' : '未就绪')
                + ' · 图标=' + iconVer;
            legacy.insertAdjacentHTML('afterbegin',
                '<div class="ls-dash-devnote" role="note" data-ls-gates="1"><span>'
                + esc(gateLine) + '</span></div>');
        } catch (_e) { /* 读数失败不能影响面板 */ }
        legacy.insertAdjacentHTML('beforeend', settingsExtraHTML(dev));

        // 2. 外壳
        const dash = document.createElement('div');
        dash.className = 'ls-dash';
        dash.dataset.dev = dev ? '1' : '0';
        dash.innerHTML = navHTML() + '<div class="ls-dash-main">' + overviewHTML(st) + memoryHTML(st, plugin) + '</div>';
        dash.querySelector('.ls-dash-main').appendChild(legacy);
        body.appendChild(dash);

        const legacyTab = (name) => legacy.querySelector(`.ls-tab-btn[data-tab="${name}"]`);

        // 3. 视图切换
        const setView = (view, focus) => {
            if (view === 'dev' && !dev) view = 'overview';
            if (view === 'settings' && diag) {   // 诊断构建里没有 general 面：回到常规构建再打开设置
                reopen(plugin, overlay, 'settings', false);
                return;
            }
            dash.dataset.view = view;
            store.set(LS_KEYS.view, view);
            dash.querySelectorAll('.ls-dash-tab').forEach((b) => {
                const on = b.dataset.dashTab === view;
                b.setAttribute('aria-selected', on ? 'true' : 'false');
                b.tabIndex = on ? 0 : -1;
                if (on && focus) b.focus();
            });
            legacy.setAttribute('aria-labelledby', 'ls-dash-tab-' + (view === 'dev' ? 'dev' : 'settings'));
            if (view === 'settings') { const g = legacyTab('general'); if (g && g.getAttribute('aria-selected') !== 'true') g.click(); }
            body.scrollTop = 0;
            try { dash.dispatchEvent(new CustomEvent('ls-dash:view', { detail: { view } })); } catch (_) { /* 旧浏览器 */ }
        };
        dash.querySelectorAll('.ls-dash-tab').forEach((b) => b.addEventListener('click', () => setView(b.dataset.dashTab)));
        dash.querySelector('.ls-dash-nav').addEventListener('keydown', (e) => {
            const keys = ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'Home', 'End'];
            if (!keys.includes(e.key)) return;
            const list = Array.from(dash.querySelectorAll('.ls-dash-tab')).filter(b => b.offsetParent !== null);
            let i = list.indexOf(document.activeElement);
            if (i < 0) return;
            e.preventDefault(); e.stopPropagation();   // 不让 sheet 骨架的通用页签处理器再处理一次
            if (e.key === 'Home') i = 0; else if (e.key === 'End') i = list.length - 1;
            else i = (i + (e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length;
            setView(list[i].dataset.dashTab, true);
        });

        // 4. 动作：先走原面板的关闭拦截（有未保存改动会弹确认条，不会丢数据）
        const go = (fn) => {
            if (typeof overlay._lsTryClose === 'function' && overlay._lsTryClose() === false) return;
            try { fn(); } catch (e) { warn('action', e); }
        };
        dash.addEventListener('click', (e) => {
            const el = e.target.closest('[data-dash-act],[data-dash-go],[data-dash-profile],[data-dash-theme]');
            if (!el || !dash.contains(el)) return;
            if (el.dataset.dashGo === 'health') {
                if (!dev) { setDev(true); }
                setView('dev');
                const h = legacyTab('health'); if (h) h.click();
                return;
            }
            if (el.dataset.dashProfile) { writeProfile(el.dataset.dashProfile); return; }
            if (el.dataset.dashTheme) {
                setTheme(el.dataset.dashTheme);
                dash.querySelectorAll('[data-dash-theme]').forEach(b => b.setAttribute('aria-checked', String(b.dataset.dashTheme === el.dataset.dashTheme)));
                return;
            }
            const act = el.dataset.dashAct;
            const map = {
                overview: () => plugin.showStatsPanel(),
                timeline: () => plugin.showBrowser('timeline'),
                people: () => plugin.showBrowser('status'),
                suspense: () => plugin.showBrowser('suspense'),
                ckpt: () => plugin.showCheckpoints(),
                correct: () => plugin.showCorrectionPanel(),
                viz: () => plugin[el.dataset.dashFn](),
            };
            if (map[act]) go(map[act]);
        });

        // 5. 档位：优先代理点击原面板的档位按钮（复用它的保存与提示逻辑）
        const writeProfile = (id) => {
            const orig = legacy.querySelector(`#ls-mode-banner [data-profile="${id}"]`);
            if (orig) orig.click();
            else {
                try {
                    plugin.engine.config.config.extractionProfile = id;
                    plugin.engine.config.saveConfig();
                } catch (e) { warn('profile', e); return; }
            }
            dash.querySelectorAll('[data-dash-profile]').forEach(b => b.setAttribute('aria-checked', String(b.dataset.dashProfile === id)));
        };

        // 6. 开发者模式开关 / 跟随 ST 配色
        const setDev = (on) => {
            dev = !!on;
            store.set(LS_KEYS.dev, dev ? '1' : '0');
            dash.dataset.dev = dev ? '1' : '0';
            const box = legacy.querySelector('[data-dash-dev]'); if (box) box.checked = dev;
            if (!dev && dash.dataset.view === 'dev') setView('settings');
        };
        legacy.querySelector('[data-dash-dev]')?.addEventListener('change', (e) => { e.stopPropagation(); setDev(e.target.checked); });
        legacy.querySelector('[data-dash-themesrc]')?.addEventListener('change', (e) => {
            e.stopPropagation();
            store.set(LS_KEYS.themeSource, e.target.checked ? 'st' : 'brand');
            applyTheme();
        });

        /* 声明式设置页入口：ui-settings-panel.js 的第一个真实消费者。
           写的是真键（lonsha.ui.v2 / v3 / accent / devMode / dashboard），
           保存成功后才清脏值 —— 由 ui-settings-panel 的 pickSaveState 保证。 */
        legacy.querySelector('[data-ls-open-appearance]')?.addEventListener('click', (e) => {
            e.stopPropagation();
            const P = window.LonShaSettingsPanel;
            if (!P || typeof P.openSettingsPanel !== 'function') {
                warn('settings-panel', new Error('ui-settings-panel.js 未加载（manifest.extra_js 是否登记？）'));
                return;
            }
            const K = { v2: 'lonsha.ui.v2', v3: 'lonsha.ui.v3', accent: 'lonsha.ui.accent', enabled: LS_KEYS.enabled };
            const accentNow = (() => { const a = store.get(K.accent, 'ice'); return ACCENT_KEYS.indexOf(a) < 0 ? 'ice' : a; })();
            const res = P.openSettingsPanel({
                title: '外观设置',
                schema: {
                    title: '外观与开关',
                    sub: '由 ui-settings-panel.js 按 schema 渲染；值写入 lonsha.ui.*，与现网读取点同一份键',
                    version: '1',
                    groups: [
                        {
                            id: 'visual', title: '视觉层',
                            rows: [
                                { key: K.v2, label: 'v2 视觉层', kind: 'switch', default: true, desc: '新概览 / 记忆页骨架。关闭回落 v1 平铺版', effect: '重新打开面板后生效' },
                                { key: K.v3, label: 'v3 精修层', kind: 'switch', default: true, desc: 'iOS 字阶 / 玻璃 / 更密的分组（需 v2 已开）', effect: '重新打开面板后生效' },
                                { key: K.accent, label: '强调色', kind: 'select', default: 'ice', options: ACCENT_KEYS.map((k) => ({ value: k, label: ACCENT_LABELS[k] })), effect: '立即生效' },
                            ],
                        },
                        {
                            id: 'switches', title: '开关',
                            rows: [
                                { key: LS_KEYS.dev, label: '开发者模式', kind: 'switch', default: true, desc: '显示检索、实验室、体检详情等调参页' },
                                { key: K.enabled, label: '面板外壳', kind: 'seg', default: 'on', options: [{ value: 'on', label: '开' }, { value: 'off', label: '关' }], desc: '关闭后不再接管设置面板', effect: '重新打开面板后生效' },
                            ],
                        },
                    ],
                },
                values: {
                    [K.v2]: store.get(K.v2, '1') === '1',
                    [K.v3]: store.get(K.v3, '1') === '1',
                    [K.accent]: accentNow,
                    [LS_KEYS.dev]: dev,
                    [K.enabled]: store.get(K.enabled, 'on') === 'off' ? 'off' : 'on',
                },
                write: (patch) => new Promise((resolve, reject) => {
                    try {
                        const has = (k) => Object.prototype.hasOwnProperty.call(patch, k);
                        if (has(K.v2)) store.set(K.v2, patch[K.v2] ? '1' : '0');
                        if (has(K.v3)) store.set(K.v3, patch[K.v3] ? '1' : '0');
                        if (has(K.accent)) store.set(K.accent, String(patch[K.accent]));
                        if (has(LS_KEYS.dev)) setDev(!!patch[LS_KEYS.dev]);
                        if (has(K.enabled)) store.set(K.enabled, patch[K.enabled] === 'off' ? 'off' : 'on');
                        const V2 = window.LonShaDashboardV2;   // 已开着的面板即时跟随
                        if (V2) {
                            if (typeof V2.enable === 'function') V2.enable(store.get(K.v2, '1') === '1');
                            if (typeof V2.enableV3 === 'function') V2.enableV3(store.get(K.v3, '1') === '1');
                            if (typeof V2.setAccent === 'function') V2.setAccent(store.get(K.accent, 'ice'));
                        }
                        resolve();
                    } catch (err) { reject(err); }
                }),
            });
            if (!res || !res.ok) warn('settings-panel', new Error((res && (res.reason || res.error)) || '设置页渲染失败'));
        });

        // 7. 健康度镜像：settings-ui 异步渲染健康卡，这里只读结果
        const mirrorHealth = () => {
            const grid = legacy.querySelector('#ls-health-grid');
            const meter = dash.querySelector('#ls-dash-health-meter');
            const text = dash.querySelector('#ls-dash-health-text');
            if (!meter || !text) return;
            if (!grid) { text.textContent = '打开开发者模式可查看体检详情。'; return; }
            const cards = Array.from(grid.querySelectorAll('.ls-health-card'));
            const measured = cards.filter(c => ['ok', 'warn', 'crit'].includes(c.dataset.face));
            if (!measured.length) { text.textContent = '还没有足够的数据，多聊几轮再来看。'; return; }
            const warnN = measured.filter(c => c.dataset.face === 'warn').length;
            const critN = measured.filter(c => c.dataset.face === 'crit').length;
            const pct = Math.round(((measured.length - warnN * 0.5 - critN) / measured.length) * 100);
            meter.dataset.tone = critN ? 'crit' : (warnN ? 'warn' : 'ok');
            meter.setAttribute('aria-valuenow', String(pct));
            meter.firstElementChild.style.width = Math.max(4, pct) + '%';
            text.textContent = critN ? `有 ${critN} 项需要处理，点「详情」看看。`
                : (warnN ? `整体正常，有 ${warnN} 项值得留意。` : '一切正常。');
        };
        mirrorHealth();
        try {
            const hg = legacy.querySelector('#ls-health-grid');
            if (hg) { const mo = new MutationObserver(mirrorHealth); mo.observe(hg, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-face'] }); overlay._lsDashHealthMO = mo; }
        } catch (e) { warn('health-mo', e); }

        // 8. 初始视图
        const initial = pendingView || (diag ? 'dev' : store.get(LS_KEYS.view, 'overview'));
        pendingView = null;
        setView(initial === 'dev' && !dev ? 'overview' : initial);

        // 9. v1.1：通知扩展（ui/dashboard-v2.js 等）。只给只读快照与两个回调，不暴露内部可变状态
        try {
            window.dispatchEvent(new CustomEvent('lonsha:dashboard-enhanced', {
                detail: { dash, overlay, legacy, plugin, state: st, diag, setView: (v) => setView(v), refreshHealth: mirrorHealth, isDev: () => dev },
            }));
        } catch (e) { warn('ext-event', e); }
        return dash;
    }

    function reopen(plugin, overlay, view, diag) {
        if (typeof overlay._lsTryClose === 'function' && overlay._lsTryClose() === false) return;
        pendingView = view;
        plugin.showSettingsPanel(diag === true);
    }

    // ------------------------------------------------------------------
    // 挂载
    // ------------------------------------------------------------------
    /* 挂载自诊断：真机上「脚本加载了但界面没变」曾经零痕迹。
       这里把每个阶段与失败原因都写进 localStorage，排查时可读、可复算。 */
    const diagWrite = (stage, err) => {
        try {
            window.localStorage.setItem('lonsha_shell_diag', JSON.stringify({
                v: VERSION, stage: String(stage || ''),
                err: err ? String((err && (err.message || err)) || err).slice(0, 300) : '',
                at: Date.now(),
            }));
        } catch (_e) { /* 写不进也不影响主流程 */ }
    };

    const mount = () => {
        const plugin = window.LonShaMemory;
        if (!plugin || typeof plugin.showSettingsPanel !== 'function') {
            diagWrite('wait-plugin', 'plugin=' + (!!plugin) + ' showSettingsPanel=' + (plugin && typeof plugin.showSettingsPanel));
            setTimeout(mount, 250); return;
        }
        if (plugin.__lsDashShell) { diagWrite('already-mounted', plugin.__lsDashShell); return; }
        try {
            diagWrite('mount-enter');
            mountInner(plugin);
            plugin.__lsDashShell = VERSION;   // 只有装配真的走完才落这个标记
            diagWrite('mounted');
        } catch (e) {
            warn('mount', e);
            diagWrite('mount-failed', e);
        }
    };

    function mountInner(plugin) {

        applyTheme();
        try {
            const mq = window.matchMedia('(prefers-color-scheme: dark)');
            (mq.addEventListener ? mq.addEventListener.bind(mq, 'change') : mq.addListener.bind(mq))(() => applyTheme());
        } catch (_) { /* 旧浏览器 */ }
        // ST 切换主题时会改写 <body> 或 :root 的 style / class
        try {
            const mo = new MutationObserver(() => { if (store.get(LS_KEYS.theme, 'auto') === 'auto') applyTheme(); });
            mo.observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'class'] });
            mo.observe(document.body, { attributes: true, attributeFilter: ['style', 'class'] });
        } catch (_) { /* 非致命 */ }

        neutralizeLegacyStyle();
        if (store.get(LS_KEYS.enabled, 'on') === 'off') { diagWrite('disabled-by-key', 'lonsha.ui.dashboard=off'); return; }

        const original = plugin.showSettingsPanel;
        const wrapped = function () {
            const diag = arguments[0] === true;
            /* 非开发者面一律交给新面板（v6，独立根 .lmp）。这一步放在包裹层内部，
               所以不管谁调用 showSettingsPanel，都不会再落到旧外壳上。 */
            if (!diag && window.LonShaPanel && typeof window.LonShaPanel.open === 'function') {
                try { window.LonShaPanel.open('overview'); return true; } catch (_e) { /* 失败再走旧路 */ }
            }
            const ret = original.apply(this, arguments);
            /* 宿主可能在 original 返回后才把面板挂进 DOM（异步渲染 / rAF），
               修前只试一次，撞上就是「外壳没接管」而毫无痕迹。改为有限重试。 */
            const attempt = (left) => {
                const ov = document.getElementById(OVERLAY_ID);
                if (!ov) {
                    if (left > 0) setTimeout(() => attempt(left - 1), 50);
                    return;
                }
                /* 自证记号：证明「这条路径确实执行了」。接管成功会被 enhance 一并搬走，
                   失败则留在原地面板上 —— 用户截一张图就能区分「没走这条路 / 走了但失败」。 */
                try {
                    if (!ov.querySelector('[data-ls-shell-mark]')) {
                        ov.insertAdjacentHTML('afterbegin',
                            '<div data-ls-shell-mark="1" class="ls-dash-devnote" role="note">'
                            + '<span>外壳 v' + esc(VERSION) + ' 已进入（尝试接管…）</span></div>');
                    }
                } catch (_e) { /* 记号失败不影响接管 */ }
                try {
                    const out = enhance(ov, plugin, diag);
                    if (!out && left > 0 && ov.dataset.lsDash !== '1') setTimeout(() => attempt(left - 1), 50);
                } catch (e) {
                    warn('enhance', e);
                    delete ov.dataset.lsDash;          // 允许重新尝试
                    showEnhanceError(ov, e, 'enhance');
                }
            };
            attempt(6);
            return ret;
        };
        wrapped.__lsOriginal = original;
        plugin.showSettingsPanel = wrapped;

        /* 日常入口同样接线：showPlayerHome 生成 #lonsha-home-overlay（标题「记忆」），
           这是用户真正停留的那一屏。此前只包了 showSettingsPanel，所以新外壳只在
           「设置」按钮后面，日常界面一点没变 —— 本处补上。存 'home' 可回落旧主页。 */
        if (typeof plugin.showPlayerHome === 'function') {
            const originalHome = plugin.showPlayerHome;
            const wrappedHome = function () {
                if (store.get(LS_KEYS.homeTarget, 'dashboard') === 'home') {
                    return originalHome.apply(this, arguments);
                }
                pendingView = 'overview';
                return plugin.showSettingsPanel();
            };
            /* 注意：这里直接走 plugin.showSettingsPanel（已是包裹版），
               因此增强与重试逻辑只有一份，不在两处维护。 */
            wrappedHome.__lsOriginal = originalHome;
            plugin.showPlayerHome = wrappedHome;
        }

        /* 覆盖「不是经过 plugin.showSettingsPanel」的创建路径（重新渲染、其它入口）。
           修前只包函数，一旦宿主自己重建面板，外壳就再也接不上，且毫无痕迹。 */
        try {
            if (typeof MutationObserver === 'function' && document.body) {
                const mo = new MutationObserver((muts) => {
                    for (const m of muts) {
                        for (const n of m.addedNodes) {
                            if (!n || n.nodeType !== 1) continue;
                            const cand = (n.id === OVERLAY_ID) ? n
                                : (n.querySelector ? n.querySelector('#' + OVERLAY_ID) : null);
                            if (!cand || cand.dataset.lsDash === '1') continue;
                            requestAnimationFrame(() => {
                                if (!cand.isConnected || cand.dataset.lsDash === '1') return;
                                try { enhance(cand, plugin, false); }
                                catch (e) {
                                    warn('enhance-mo', e);
                                    delete cand.dataset.lsDash;
                                    showEnhanceError(cand, e, 'observer');
                                }
                            });
                        }
                    }
                });
                mo.observe(document.body, { childList: true, subtree: true });
            }
        } catch (e) { warn('observer', e); }

        // FAB 默认直达 Dashboard 概览；localStorage 'lonsha.ui.fabTarget' = 'home' 可恢复旧主页
        if (typeof plugin.showFabMenu === 'function' && store.get(LS_KEYS.fab, 'dashboard') === 'dashboard') {
            const originalFab = plugin.showFabMenu;
            plugin.showFabMenu = function () { pendingView = 'overview'; return plugin.showSettingsPanel(); };
            plugin.showFabMenu.__lsOriginal = originalFab;
        }
    };

    window.LonShaDashboardShell = {
        version: VERSION,
        scrubGlyphs: scrubChromeGlyphs,
        setTheme,
        getTheme: () => store.get(LS_KEYS.theme, 'auto'),
        setSkin,
        getSkin,
        applyTheme,
        setDevMode: (on) => store.set(LS_KEYS.dev, on ? '1' : '0'),
        isDevMode: () => store.get(LS_KEYS.dev, '0') === '1',   // 默认开，见上
        open: (view) => { pendingView = view || 'overview'; window.LonShaMemory?.showSettingsPanel(); },
        enhance: (overlay, diag) => enhance(overlay, window.LonShaMemory, diag === true),
        neutralizeLegacyStyle,
        probeModules,
        /* 外壳的 localStorage 取数口：dashboard-v2 复用它，避免第二份同 md5 的 store 副本 */
        _store: store,
        _internals: { detectHostScheme, readState, relLum, parseRgb },
    };

    try { window.localStorage.setItem('lonsha_boot_dash2', String(Date.now())); } catch (_e) { /* 忽略 */ }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true });
    else mount();
})();

/* ============================================================
   LonSha 记忆引擎 · 新面板（v6）— 从零重写，不再复用宿主外壳
   ------------------------------------------------------------
   为什么另起一个面板：旧面板是「宿主 settings-ui.js 生成外壳 → dashboard-shell
   再往里塞三个视图 → 五层 CSS 互相盖」，结果是
     · 改了 CSS 看不出变化（窗口件在 .ls-dash 之外、通杀规则带 important）
     · 每次改一项都跳开发者页（dev 默认开 + 重渲染回落到 legacy 页签）
     · 改完还要点「保存并继续」（dirtybar 二次确认）
   本文件不碰旧外壳：自己建 DOM、自己画、自己存盘。旧面板只作为「高级设置」的
   深链接入口，用户不点就永不出现。

   约定
   · 只在用户手势后打开（进酒馆自动弹窗的根因就在「无手势也 open」）
   · 任何开关/档位改动立即写盘（saveConfig），没有保存按钮
   · 不做 tab 跳转：切页只换视图，不重建外壳，不碰 legacy
   ============================================================ */
(function () {
    'use strict';
    /* 已内联进 dashboard-shell.js：不再依赖 manifest.extra_js 是否被请求。 */
    if (window.LonShaPanel) return;

    const CLS = 'lmp';
    const I = (name) => {
        try { return (window.LonShaIcons && window.LonShaIcons.svg) ? window.LonShaIcons.svg(name) : ''; } catch (_e) { return ''; }
    };
    const esc = (t) => String(t == null ? '' : t)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&#34;');
    const safe = (fn, d) => { try { const v = fn(); return v === undefined ? d : v; } catch (_e) { return d; } };
    /* ---------- 外壳（第一个 IIFE）的取数口 ----------
       本面板是独立的第二个 IIFE，作用域里没有外壳的 store / setTheme。
       早先直接写 store.get(...) 是错的：设置页一渲染就 ReferenceError，整页空白。
       外壳已把 _store / setTheme / applyTheme 挂在 window.LonShaDashboardShell 上
       （注释原话：避免第二份同 md5 的 store 副本），这里就复用，不再自带一份。 */
    const SHELL = () => safe(() => window.LonShaDashboardShell, null) || null;
    const LS_KEYS = {
        theme: 'lonsha.ui.theme',
        skin: 'lonsha.ui.skin',
        themeSource: 'lonsha.ui.themeSource',
        dev: 'lonsha.ui.devMode',
    };
    const store = {
        get(k, d) {
            return safe(() => {
                const S = SHELL();
                if (S && S._store) { const v = S._store.get(k, null); return v == null ? d : v; }
                const v = window.localStorage.getItem(k);
                return v == null ? d : v;
            }, d);
        },
        set(k, v) {
            safe(() => {
                const S = SHELL();
                if (S && S._store) return S._store.set(k, v);
                window.localStorage.setItem(k, String(v));
                return null;
            }, null);
        },
    };
    /* 主题走外壳那一套（含 <html data-lonsha-theme> 与酒馆配色同步），本面板不自建。 */
    const setTheme = (v) => safe(() => { const S = SHELL(); if (S && S.setTheme) return S.setTheme(v); return null; }, null);
    const applyTheme = () => safe(() => { const S = SHELL(); if (S && S.applyTheme) return S.applyTheme(); return null; }, null);
    const setSkin = (v) => safe(() => { const S = SHELL(); if (S && S.setSkin) return S.setSkin(v); return null; }, null);

    /* ---------- 用户手势门：没有手势就不许开 ---------- */
    let lastGestureAt = 0;
    const markGesture = () => { lastGestureAt = Date.now(); };
    ['pointerdown', 'touchstart', 'keydown', 'click'].forEach((t) => {
        document.addEventListener(t, markGesture, { capture: true, passive: true });
    });
    const hasGesture = () => (Date.now() - lastGestureAt) < 2000;

    /* ---------- 数据 ---------- */
    const cfg = () => safe(() => window.LonShaMemory.engine.config.config, {}) || {};
    const saveCfg = () => safe(() => window.LonShaMemory.engine.config.saveConfig(), null);

    function readState() {
        const p = window.LonShaMemory;
        const s = safe(() => p.engine, null);
        const c = cfg();
        const summaries = safe(() => (Array.isArray(s.summary.summaries) ? s.summary.summaries : null), null);
        const suspense = safe(() => (typeof s.suspense.openItems === 'function' ? (s.suspense.openItems() || []) : null), null);
        const chars = safe(() => (s.status.characters ? Object.keys(s.status.characters) : null), null);
        const timeline = safe(() => (s.timeline && Array.isArray(s.timeline.entries) ? s.timeline.entries : null), null);
        /* 值域取引擎真值：quality / balanced / low-cost。
           曾经这里写成 lite/balanced/deep —— 与引擎不符，读出来永远是「均衡」。 */
        const profileMap = { quality: '细致记录', balanced: '平衡', 'low-cost': '轻量省流' };
        return {
            progress: safe(() => window.LonShaPlayerContinuity?.progress(window.SillyTavern?.getContext?.(), s), null),
            enabled: c.enabled !== false,
            auto: c.extractionEnabled !== false,
            profile: c.extractionProfile || 'balanced',
            profileLabel: profileMap[c.extractionProfile] || '均衡',
            count: summaries ? summaries.length : null,
            chars: chars ? chars.length : null,
            suspense: suspense ? suspense.length : null,
            recent: summaries ? summaries.slice(-4).reverse() : null,
            openItems: suspense ? suspense.slice(0, 3) : null,
            timelineCount: timeline ? timeline.length : null,
            running: c.enabled !== false && c.extractionEnabled !== false,
        };
    }

    /* ---------- 视图 ---------- */
    function statusHTML(st) {
        const tone = !st.enabled ? 'off' : (st.auto ? 'ok' : 'warn');
        const title = !st.enabled ? '记忆已关' : (st.auto ? '自动整理已开启' : '只记你手动要记的');
        const sub = !st.enabled
            ? '打开下面的开关，它才会开始整理你聊过的东西。'
            : (st.auto ? '继续聊天就行，新的剧情它会自己整理。' : '打开「自动记住新剧情」，就不用每次手动点。');
        return `<div class="lmp-status" data-tone="${tone}">
            <span class="lmp-dot" aria-hidden="true"></span>
            <div class="lmp-status-txt"><b>${title}</b><span>${sub}</span></div>
        </div>`;
    }

    function metricsHTML(st) {
        const one = (v, k) => `<div class="lmp-metric"><b>${v == null ? '—' : v}</b><span>${k}</span></div>`;
        return `<div class="lmp-metrics">
            ${one(st.count, '记得的剧情')}${one(st.chars, '登场人物')}${one(st.suspense, '未完的约定')}
        </div>`;
    }

    function overviewHTML(st) {
        const rows = st.recent == null
            ? '<p class="lmp-note">暂时读不到记忆数据。关掉面板再打开试试。</p>'
            : (st.recent.length === 0
                ? '<p class="lmp-note">这里还空着。接着聊，它会自己把发生过的事记下来。</p>'
                : st.recent.map((m) => {
                    const t = String(m.text || m.summary || '');
                    return `<li class="lmp-row"><span class="lmp-row-main">${esc(t.slice(0, 70))}${t.length > 70 ? '…' : ''}</span><span class="lmp-row-meta">第 ${esc(m.floor ?? '?')} 楼</span></li>`;
                }).join(''));
        const sus = !st.openItems || st.openItems.length === 0
            ? ''
            : `<section class="lmp-sec"><h3>未完的约定</h3><ul class="lmp-list">${st.openItems.map((it) =>
                `<li class="lmp-row"><span class="lmp-row-main">${esc(it.content || it.title || it.text || '')}</span><span class="lmp-row-meta">${it.floor != null ? '第 ' + esc(it.floor) + ' 楼起' : '进行中'}</span></li>`).join('')}</ul></section>`;
        return `<div class="lmp-view" data-view="overview">
            ${statusHTML(st)}
            <ul class="lmp-list">${Object.entries({organized:'最近整理的摘要',saved:'确认保存的摘要',injected:'上轮写入提示'}).map(([k,label]) => `<li class="lmp-row"><span>${label}</span><span>${esc(st.progress?.[k] || '尚未确认')}</span></li>`).join('')}</ul>
            ${metricsHTML(st)}
            <section class="lmp-sec"><h3>最近记住的事</h3><ul class="lmp-list">${rows === '' ? '' : rows}</ul></section>
            ${sus}
        </div>`;
    }

    const ACTS = [
        ['timeline', 'clock', '故事时间线', '按楼层回看发生过什么', 'showBrowser', 'timeline'],
        ['people', 'people', '人物', '出场过的人，各自记得什么', 'showBrowser', 'people'],
        ['suspense', 'flag', '约定与悬念', '没兑现的承诺', 'showBrowser', 'suspense'],
        ['ckpt', 'bookmark', '检查点', '先存一份再动手', 'showCheckpoints'],
        ['viz', 'graph', '关系图', '谁和谁有关', 'showVisualizer'],
        ['correct', 'pencil', '纠正记忆', '记错了就改', 'showCorrectionPanel'],
    ];
    function memoryHTML(st) {
        const p = window.LonShaMemory || {};
        const rows = ACTS.filter((a) => typeof p[a[4]] === 'function').map(([id, ico, t, s]) => {
            const extra = id === 'people' ? (st.chars != null ? st.chars + ' 人' : '') : (id === 'suspense' ? (st.suspense != null ? st.suspense + ' 条' : '') : '');
            return `<button type="button" class="lmp-row lmp-row-btn" data-act="${id}">
                <span class="lmp-row-ico" aria-hidden="true">${I(ico)}</span>
                <span class="lmp-row-main">${t}<em>${s}</em></span>
                ${extra ? `<span class="lmp-row-meta">${extra}</span>` : ''}
                <span class="lmp-chev" aria-hidden="true">›</span>
            </button>`;
        }).join('');
        return `<div class="lmp-view" data-view="memory"><div class="lmp-stack">${rows || '<p class="lmp-note">这个版本还没装这些浏览入口。</p>'}</div></div>`;
    }

    function switchRow(key, title, sub, on) {
        return `<label class="lmp-row lmp-switch">
            <span class="lmp-row-main">${title}<em>${sub}</em></span>
            <input type="checkbox" data-cfg="${key}" ${on ? 'checked' : ''}>
            <span class="lmp-track" aria-hidden="true"></span>
        </label>`;
    }
    /* segRow 已移除（v6.4）：档位改由 laneHowHTML 里的 <select> 承担。
       留着它会成为死代码 —— 本仓对「声明了但没人调」的零件有门禁。 */
    /* ==================================================================
       设置页（v6.4 重构）
       ------------------------------------------------------------------
       治的病（用户原话）：「点高级设置就返回概览，不然没地方输入那个 api」。

       根因不是按钮绑错，而是**v6 面板此前没有承载输入能力的零件**：
       doAct('advanced') 先 close2() 关掉本面板、再打去旧面板 —— 于是用户
       一进高级设置就被踢回概览。旧面板是当时唯一有 input 的地方。

       改法照抄 world-axis 的 lane（动线）模式：
         · 设置仍是**同一页**，用一条分组条切换分组，**不跳页、不关面板**；
         · 分组按「玩家会问的问题」分，不按子系统分；
         · 每页顶部一句 hint 说明「这一页回答什么」；
         · 输入控件就画在页内，改完即存（无保存按钮），与全仓一致。
       旧面板那条路仍然保留（作为「完整设置」的逃生口），但它不再是
       填 API 的唯一入口 —— 也不再把用户从面板里踢出去。

       顺手修掉的真实缺陷：本面板原先把档位写成 lite/balanced/deep，
       而引擎真实值域是 quality/balanced/low-cost（memory-config.js:370、
       gameplay-preset.js，engine-diagnostic-lines-part-a.js:1498）。
       写 lite/deep 进去 = 引擎读不到、静默回落到默认 —— 用户以为改了。
       ================================================================== */
/* v6.6：旧面板（settings-ui.js，5974 行）**整体拆掉**，不再留「完整设置」逃生口。
       它的全部可编辑项已搬进本面板的 5 条 lane：
         conn 接口（主接口 + 语义检索 + 精排）、how 怎么记、lab 微调（60 个数值键）、
         diag 体检（就地跑自检）、ui 界面（主题 / 配色 / 开发者模式）。
       world-axis 也是这么收的：旧设置页整页删，新页的分组就是唯一入口。 */
    const LANES = [
        { id: 'conn', label: '接口', hint: '自动整理要用一个 AI 接口。不填也行，默认借用当前对话的接口（零配置）。' },
        { id: 'how', label: '怎么记', hint: '记多细、每次记多少。改这里就够了，不用动下面的。' },
        { id: 'lab', label: '微调', hint: '引擎内部参数，默认值都是调好的。真要动，一次改一项，改完看几楼效果。' },
        { id: 'diag', label: '体检', hint: '就地跑一次自检：召回通不通、存档缺不缺、最近有没有报错。' },
        { id: 'dev', label: '开发者', hint: '导出档案、找回漏记、看结构化原始读数。反馈问题时用得上。' },
        { id: 'ui', label: '界面', hint: '主题、配色、开发者模式。' },
    ];
    let lane = 'conn';
    const PROFILE_OPTS = [
        ['quality', '细致记录', '每楼都抽，最贵'],
        ['balanced', '平衡', '每 3 楼攒批一次（推荐）'],
        ['low-cost', '轻量省流', '每 5 楼攒批，只抽核心类型'],
    ];

    /* ---------- 微调字段表：旧面板 60 个数值键的**唯一真源** ----------
       为什么用表而不是手写 60 段 HTML：手写会有三处必错——
       漏键、区间抄错、键名打错（打错的键引擎读不到，静默回默认）。
       表的行格式：[键, 人话标签, 最小, 最大, 步长]。
       校验见 checkLabCoverage()：与旧面板 collect 的键名集合逐一对账。 */
    const LAB_GROUPS = [
        { t: '召回与注入', rows: [
            ['bm25TopK', '字面匹配池大小', 1, 20, 1],
            ['hybridAlpha', '语义检索占比（0 全字面 / 1 全语义）', 0, 1, 0.05],
            ['dppLambda', '结果去重强度', 0, 1, 0.05],
            ['rerankCandidates', '送进精排的候选数', 6, 24, 2],
            ['vectorMaxCount', '向量库最多存几条', 50, 2000, 50],
            ['vectorChunkSize', '分块字数', 100, 2000, 100],
            ['vectorChunkOverlap', '分块重叠字数', 0, 200, 10],
            ['vectorChunkThreshold', '超长才分块的门槛（字）', 400, 4000, 100],
            ['vectorTailRecoveryLimit', '尾部补捞上限', 1, 40, 1],
            ['supersedeScanPool', '新旧替换扫描池', 5, 100, 5],
            ['injectionBudget', '每轮注入预算（字）', 200, 6000, 200],
            ['injectionDepth', '注入到第几条消息', 0, 2, 1],
            ['memoryTokenBudget', '记忆总预算（字）', 500, 6000, 100],
            ['keepRecentTokenReserve', '给近期楼层预留（字）', 0, 1000, 50],
        ] },
        { t: '摘要与抽取', rows: [
            ['summaryMaxCount', '摘要条数上限', 10, 1500, 50],
            ['summaryFoldThreshold', '摘要折叠阈值', 10, 80, 5],
            ['summaryFoldBatchSize', '每次折叠几条', 5, 100, 5],
            ['historicalFoldThreshold', '历史折成卷的阈值', 8, 60, 2],
            ['historicalRetention', '历史保留几条', 4, 100, 1],
            ['archivePreserveRecent', '归档时保近几条', 1, 30, 1],
            ['volumeRetention', '卷最多保留几卷', 4, 200, 2],
            ['lockedFactMaxChars', '锁定事实长度上限（字）', 500, 20000, 500],
            ['entropyThreshold', '信息量门槛（低于就不记）', 3, 60, 1],
            ['extractRolesLimit', '每轮最多抽几个角色', 5, 200, 5],
            ['termLexiconMax', '术语表上限', 10, 120, 10],
        ] },
        { t: '剧情与世界线', rows: [
            ['timelineWindowDays', '时间线窗口（天）', 1, 30, 1],
            ['timeChangeMaxCandidates', '时间变更候选数', 1, 20, 1],
            ['suspenseMaxOpen', '未回收伏笔上限', 5, 40, 5],
            ['echoBaseLife', '回声基础寿命', 1, 5, 1],
            ['echoMaxCount', '回声条数上限', 0, 40, 1],
            ['todoExpiryMinutes', '待办过期时间（分钟）', 5, 720, 5],
            ['maintenanceOverdueWarnDays', '维护逾期提醒（天）', 1, 120, 1],
            ['worldProgressEveryFloors', '世界推进间隔（楼）', 1, 20, 1],
            ['worldProgressMaxCandidates', '世界推进候选数', 1, 10, 1],
            ['outlinePlanCooldownFloors', '大纲冷却（楼）', 1, 60, 1],
            ['diaryEveryFloors', '日记间隔（楼）', 0, 10, 1],
            ['povMaxPerTurn', '每回合视角切换上限', 1, 10, 1],
            ['worldlineDivergence', '世界线发散度', 0.5, 3, 0.05],
        ] },
        { t: '节奏与维护', rows: [
            ['aiRecallOpsMaxPerFloor', 'AI 召回次数上限/楼', 1, 40, 1],
            ['aiSelectMaxCandidates', 'AI 挑选候选数', 4, 40, 4],
            ['aiSelectMaxSelect', 'AI 挑选条数', 2, 12, 1],
            ['nativeToolMaxRounds', '工具调用轮数', 1, 5, 1],
            ['smartTriggerThreshold', '智能触发阈值', 1, 10, 1],
            ['sleepEveryN', '睡眠间隔（楼）', 1, 100, 1],
            ['reflectEveryFloors', '反思间隔（楼）', 3, 30, 1],
            ['optimizeEveryFloors', '优化间隔（楼）', 10, 200, 10],
            ['snapshotEveryFloors', '快照间隔（楼）', 10, 500, 10],
            ['floorLedgerRetention', '楼层账本保留条数', 200, 2000, 50],
            ['adaptiveBudgetDecayFloors', '预算衰减楼层', 10, 400, 10],
            ['graphRollupMinChildren', '关系图收敛所需子节点', 2, 12, 1],
            ['pageRankDamping', 'PageRank 阻尼', 0, 0.95, 0.05],
            ['stmLtmThreshold', '短期转长期的阈值', 3, 10, 1],
            ['stmLtmCloseMinKeep', '收束时最少保留', 1, 10, 1],
            ['presenceMaxCandidates', '在场候选数', 1, 20, 1],
            ['maxMoneyDelta', '单次金钱变动上限（0 不限）', 0, 100000, 1000],
            ['rubyPhoneRecallTopN', '手机联动召回数', 1, 8, 1],
        ] },
    ];
    /* 其余散项（文本）。世界线那几项是 JSON / 列表，写错引擎会忽略，
       所以给一句提示，而不是假装能校验。 */
    const LAB_TEXTS = [
        ['worldlineId', '当前世界线'],
        ['worldlineLayerAlias', '层别名'],
        ['worldlineStartFloor', '起始楼层'],
        ['worldlineBands', '世界线区间'],
        ['worldlineConvergences', '收束点'],
        ['worldlineJumps', '跳线点'],
        ['worldlineReaders', '读取者'],
        ['worldlineReaderPolicy', '读取规则'],
        ['worldlineAdjacentPolicy', '相邻线策略'],
        ['smartTriggerPatterns', '智能触发词'],
        ['onDemandTriggerPhrase', '按需触发口令'],
        ['budgetStrategy', '预算策略'],
        ['gameplayPreset', '玩法预设'],
        ['crosslinkStopwords', '交叉链接停用词'],
    ];

    const devEnabled = () => store.get(LS_KEYS.dev, '0') === '1';
    const laneAllowed = id => !['lab', 'dev'].includes(id) || devEnabled();
    function lanesHTML() {
        return `<div class="lmp-lanes" role="tablist" aria-label="设置分组">
            ${LANES.filter(l => laneAllowed(l.id)).map((l) => `<button type="button" role="tab" class="lmp-lane" data-lane="${l.id}" aria-selected="${lane === l.id}">${l.label}</button>`).join('')}
        </div>`;
    }
    const laneHintHTML = () => {
        const cur = LANES.find((l) => l.id === lane) || LANES[0];
        return `<p class="lmp-lane-hint">${cur.hint}</p>`;
    };

    /* 一行字段：左标签右控件。
       注意这里用 <div> 而不是 <label>：右侧控件有时本身就是一个 <label>
       （开关），label 嵌 label 是无效 HTML，点击行为在各浏览器上不一致。 */
    function frow(k, sub, ctrl) {
        return `<div class="lmp-frow"><span class="lmp-frow-k">${k}${sub ? `<em>${sub}</em>` : ''}</span>${ctrl}</div>`;
    }
    const textIn = (key, ph, val) =>
        `<input class="lmp-input" type="text" data-cfg-text="${key}" placeholder="${esc(ph)}" value="${esc(val == null ? '' : val)}" autocomplete="off" spellcheck="false">`;
    const pwdIn = (key, ph, val) =>
        `<input class="lmp-input" type="password" data-cfg-text="${key}" placeholder="${esc(ph)}" value="${esc(val == null ? '' : val)}" autocomplete="off">`;
    /* 数值框**不用** type="number"。真机实测：宿主的 `input[type="number"]` 规则带
       !important，把底色抢成纯黑（截图里「微调」整页那一片黑块就是它），而
       同样的 (0,2,0) 规则对 type="text" 是有效的 —— 说明问题不是特异性不够，
       是类型选择器上被钉了 !important。继续抬特异性只会走到「我们也加 !important」，
       那是设计债门禁明令只降不升的东西。
       改法：text + inputmode="decimal"，手机键盘照样弹数字，取值照旧 parseFloat；
       step / min / max 挪到 data-*，因为 text 类型读不到 .step 属性。 */
    const numIn = (key, val, min, max, step) =>
        `<input class="lmp-input" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" data-cfg-num="${key}" data-min="${min}" data-max="${max}" data-step="${step || 1}" value="${esc(val == null ? '' : val)}">`;
    /* 选项组也不用原生 <select>，理由同上（宿主对 select 同样钉了 !important）。
       改成按钮组：数据照旧写在 data-choice-key / data-choice-val，点击就地换态。 */
    function choiceIn(key, opts, cur) {
        const on = (v) => (String(cur) === v ? ' on' : '');
        return `<div class="lmp-choices" role="radiogroup">
            ${opts.map(([v, l, h]) => `<button type="button" class="lmp-choice${on(v)}" role="radio" aria-checked="${String(cur) === v}" data-choice-key="${key}" data-choice-val="${esc(v)}"><b>${esc(l)}</b>${h ? `<em>${esc(h)}</em>` : ''}</button>`).join('')}
        </div>`;
    }
    function selIn(key, opts, cur) {
        return `<select class="lmp-input" data-cfg-text="${key}">${opts.map(([v, l]) =>
            `<option value="${esc(v)}"${String(cur === v) === 'true' || (cur == null && v === '') ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
    }

    /* ---------- 设置页的四个表单 lane：同一套组件骨架 ----------
       表单类组件有一条硬纪律：state 恒为 ready。
       理由是可编辑性 —— 工厂只在 ready 时渲染 body，若把「还没填」做成 empty，
       用户就看不到输入框、也就没法填了。所以「填没填」写在徽标和一句话里。
       真正该用 absent 的只有一种情况：cfg() 读不到配置对象 —— 那时填什么都存不下来。 */
    /* cfg() 会把「读不到」兜底成 {}，所以不能用它判断配置在不在 ——
       空配置（新用户第一次打开）和"引擎没挂上"是两回事，前者必须能填。
       判据直接看 engine.config.config 这个对象是否真的存在。 */
    const cfgOK = () => {
        const s = safe(() => window.LonShaMemory.engine, null);
        const box = s && s.config;
        const c = box && box.config;
        return (c && typeof c === 'object') ? c : null;
    };
    const CONN_COMPS = [
        {
            id: 'provider',
            title: '用哪个接口',
            sub: '默认跟着你当前对话走，不用配。想用别的（比如更便宜的模型）再打开下面这个开关。',
            probe() {
                const c = cfgOK();
                if (!c) return { state: 'absent', why: '读不到引擎的配置对象（cfg() 是空的）—— 这一页填什么都存不下来。' };
                return { state: 'ready', badge: c.apiProviderCustom ? '自己的接口' : '跟随对话' };
            },
            acts: () => [],
            body() {
                const c = cfgOK() || {};
                const custom = !!c.apiProviderCustom;
                return frow('使用自己的接口', custom ? '已开启，填下面的地址与密钥' : '关着 = 借用当前对话的接口',
                    `<label class="lmp-switch lmp-switch-inrow"><input type="checkbox" data-cfg="apiProviderCustom"${custom ? ' checked' : ''}><span class="lmp-track" aria-hidden="true"></span></label>`);
            },
        },
        {
            id: 'endpoint',
            title: '地址与密钥',
            sub: '兼容 OpenAI 格式。地址填到 base 就行，会自动补 /chat/completions。',
            probe() {
                const c = cfgOK();
                if (!c) return { state: 'absent', why: '读不到配置对象，地址与密钥没有落点。' };
                if (!c.apiProviderCustom) return { state: 'ready', badge: '不用填', why: '上面开关关着，这一格先不生效；想用自己的接口再打开开关。' };
                const n = [c.apiUrl, c.apiKey, c.apiModel].filter((v) => String(v || '').trim()).length;
                return { state: 'ready', badge: n === 3 ? '已填齐' : '缺 ' + (3 - n) + ' 项' };
            },
            acts: () => [],
            body() {
                const c = cfgOK() || {};
                const custom = !!c.apiProviderCustom;
                return `<div data-conn-fields>
                        ${textIn('apiUrl', 'https://api.xxx.com/v1', c.apiUrl)}
                        ${pwdIn('apiKey', 'sk-…（只存在你自己的配置里）', c.apiKey)}
                        <div class="lmp-inline">
                            ${textIn('apiModel', '模型名，如 gpt-4o-mini', c.apiModel)}
                            <button type="button" class="lmp-mini" data-act="fetch-models">抓取</button>
                        </div>
                        ${custom ? '' : '<span data-conn-warn>现在开关是关着的，填了也先不用；想用就打开上面那个开关。</span>'}
                        <p class="lmp-lane-hint" data-model-status></p>
                    </div>`;
            },
        },
        {
            id: 'embedding',
            title: '语义检索接口（可选）',
            sub: '不配也能用，走字面匹配。配了按含义找回忆更准，要挑支持 embeddings 的接口。',
            probe() {
                const c = cfgOK();
                if (!c) return { state: 'absent', why: '读不到配置对象，语义检索这格没有落点。' };
                const n = [c.embeddingUrl, c.embeddingKey, c.embeddingModel].filter((v) => String(v || '').trim()).length;
                if (!n) return { state: 'ready', badge: '没配', why: '三项都空着 = 走字面匹配，功能不残；想更准再填。' };
                return { state: 'ready', badge: n === 3 ? '已填齐' : '已填 ' + n + '/3' };
            },
            acts: () => [],
            body() {
                const c = cfgOK() || {};
                return textIn('embeddingUrl', 'https://api.xxx.com/v1', c.embeddingUrl)
                    + pwdIn('embeddingKey', '密钥（和上面主接口可以不同）', c.embeddingKey)
                    + textIn('embeddingModel', '模型名，如 text-embedding-ada-002', c.embeddingModel);
            },
        },
        {
            id: 'rerank',
            title: '精排接口（可选）',
            sub: '召回之后再排一次序。记忆很多（几百条以上）时才值得配。',
            probe() {
                const c = cfgOK();
                if (!c) return { state: 'absent', why: '读不到配置对象，精排这格没有落点。' };
                const n = [c.rerankApiUrl, c.rerankApiKey, c.rerankModel].filter((v) => String(v || '').trim()).length;
                if (!n) return { state: 'ready', badge: '没配', why: '三项都空着 = 不做精排，照常召回；记忆攒到几百条以上再考虑。' };
                return { state: 'ready', badge: n === 3 ? '已填齐' : '已填 ' + n + '/3' };
            },
            acts: () => [],
            body() {
                const c = cfgOK() || {};
                return textIn('rerankApiUrl', 'https://api.xxx.com/v1', c.rerankApiUrl)
                    + pwdIn('rerankApiKey', '密钥', c.rerankApiKey)
                    + textIn('rerankModel', '模型名', c.rerankModel);
            },
        },
    ];
    function laneConnHTML() {
        return `${lanesHTML()}${laneHintHTML()}${CONN_COMPS.map((x) => compHTML(x)).join('')}`;
    }

/* ---------- 怎么记 ---------- */
    const HOW_COMPS = [
        {
            id: 'profile',
            title: '记忆档位',
            sub: '只影响平淡楼的攒批频率。身份、承诺、物品、关系、事件这五类关键信号，任何档位都当场抽。',
            probe() {
                const c = cfgOK();
                if (!c) return { state: 'absent', why: '读不到配置对象，档位改了也存不下来。' };
                const prof = c.extractionProfile || 'balanced';
                const p = PROFILE_OPTS.find((x) => x[0] === prof) || PROFILE_OPTS[1];
                return { state: 'ready', badge: p[1] };
            },
            acts: () => [],
            body() {
                const c = cfgOK() || {};
                return choiceIn('extractionProfile', PROFILE_OPTS, c.extractionProfile || 'balanced');
            },
        },
        {
            id: 'numbers',
            title: '长度与条数',
            sub: '两项最常改的数值，其余在「微调」页。',
            probe() {
                const c = cfgOK();
                if (!c) return { state: 'absent', why: '读不到配置对象，这两项改了也存不下来。' };
                return { state: 'ready', badge: '2 项' };
            },
            acts: () => [],
            body() {
                const c = cfgOK() || {};
                return frow('单条摘要长度', '超长会截断', numIn('maxSummaryLength', c.maxSummaryLength, 50, 2000, 10))
                    + frow('召回条数', '每次回忆带几条进上下文', numIn('vectorTopK', c.vectorTopK, 1, 30, 1));
            },
        },
    ];
    function laneHowHTML() {
        return `${lanesHTML()}${laneHintHTML()}${HOW_COMPS.map((x) => compHTML(x)).join('')}`;
    }

/* ---------- 微调：旧面板 60 个数值键 + 14 个文本键，全部表驱动 ----------
       LAB_GROUPS 是键名的唯一真源（校验见 checkLabCoverage），这里只把它翻成组件，
       所以「加一个数值键」仍然只改表、不改渲染：LAB_COMPS 是 map 出来的。 */
    const LAB_COMPS = LAB_GROUPS.map((g, gi) => ({
        id: 'lab-' + (gi + 1),
        title: g.t,
        sub: '',
        probe() {
            if (!cfgOK()) return { state: 'absent', why: '读不到配置对象，这一组数值改了也存不下来。' };
            return { state: 'ready', badge: g.rows.length + ' 项' };
        },
        acts: () => [],
        body() {
            const c = cfgOK() || {};
            return g.rows.map((r) => frow(r[1], r[0], numIn(r[0], c[r[0]], r[2], r[3], r[4]))).join('');
        },
    })).concat([{
        id: 'lab-texts',
        title: '世界线与联动',
        sub: '后面几条是列表 / JSON。写错引擎会当成没写（不报错也不生效），改完记得看一眼引擎是否认。',
        probe() {
            if (!cfgOK()) return { state: 'absent', why: '读不到配置对象，这几条文本改了也存不下来。' };
            return { state: 'ready', badge: LAB_TEXTS.length + ' 项' };
        },
        acts: () => [],
        body() {
            const c = cfgOK() || {};
            return LAB_TEXTS.map(([k, l]) => frow(l, k, textIn(k, '留空 = 用默认', c[k]))).join('');
        },
    }]);
    function laneLabHTML() {
        return `${lanesHTML()}${laneHintHTML()}
            <p class="lmp-note">改一项、聊几楼、看效果。一次改一堆出问题就不知道是哪一项。</p>
            ${LAB_COMPS.map((x) => compHTML(x)).join('')}`;
    }

    /* ---------- 体检：四张便签，各有三态 ----------
       改造前这一页是「一张大卡 + 一个容器」，跑完只换容器内容，页面说不出
       「这张卡现在是没数据、还是根本测不了」。改造后与开发者页同一套骨架：
       每个读数都是独立组件，自己回答 ready / empty / absent。
       顺序即阅读顺序：先按钮，再总体，再链路，最后异常。 */
    let lastDiag = null;
    let diagBusy = false;
    /* 严重度只用来填徽标，不用来改 state —— state 只有 ready/empty/absent 三种，
       把「注意」硬塞进 state 会让三态语义失效，门禁探针也会立刻发现。 */
    function diagSev() {
        const r = lastDiag;
        if (!r || r.fatal) return null;
        if (r.schema && r.schema.ok === false) return ['严重', 'crit'];
        if ((r.errors || []).length || (r.pipeline && r.pipeline.ok === false)) return ['注意', 'warn'];
        return ['正常', 'ok'];
    }
    const diagKV = (k, v) => `<div class="lmp-frow"><span class="lmp-frow-k">${esc(k)}</span><span class="lmp-frow-v lmp-ro">${esc(v)}</span></div>`;
    const diagLine = (tone, title, text, hint) => `<div class="lmp-frow" data-tone="${tone}">
        <span class="lmp-frow-k">${esc(title)}<em>${esc(text)}</em>${hint ? `<em>${esc(hint)}</em>` : ''}</span>
        <span class="lmp-frow-v lmp-ro">${tone === 'ok' ? '正常' : (tone === 'crit' ? '严重' : '注意')}</span>
    </div>`;
    /* 报错条目单独一种行：消息里有英文调用栈片段（this.checkEmbeddedMigration
       is not a function — 【内部引用空指针】……），横排右对齐必然挤到卡外，
       所以标签在上、消息在下、整行左对齐、允许任意处断行。 */
    const diagErrRow = (title, msg) => `<div class="lmp-frow lmp-frow-stack">
        <span class="lmp-frow-k">${esc(title)}</span>
        <span class="lmp-frow-v lmp-err-msg">${esc(msg)}</span>
    </div>`;

    const DIAG_COMPS = [
        {
            id: 'run',
            title: '跑一次体检',
            sub: '只读：不会写入档，也不会改你的配置。真机上大约一秒。',
            probe() {
                const e = engOf();
                if (!e || typeof e.selfCheck !== 'function') {
                    return { state: 'absent', why: '这个版本的引擎没有 selfCheck —— 体检跑不了，下面几张卡也就都没有读数。' };
                }
                if (diagBusy) return { state: 'empty', badge: '正在跑', why: '已经发出去了，等引擎回话（真机上大约一秒）。' };
                if (!lastDiag) return { state: 'empty', badge: '还没跑', why: '这一版面板打开后还没跑过 —— 点一次就知道引擎现在怎么样。' };
                if (lastDiag.fatal) return { state: 'empty', badge: '没跑起来', why: '体检本身抛了：' + lastDiag.fatal + '。这不是「一切正常」，是这次没测成。' };
                const sev = diagSev();
                return { state: 'ready', badge: sev ? sev[0] : '已跑', tone: sev ? sev[1] : '' };
            },
            acts: (st) => (diagBusy ? [] : [['selfcheck', st === 'ready' ? '再跑一次' : '跑一次体检']]),
            body: () => '',
        },
        {
            id: 'stat',
            title: '档案概览',
            sub: '这一档现在有多少条、引擎是哪个版本 —— 体检顺带读回来的。',
            probe() {
                if (!lastDiag) return { state: 'empty', badge: '还没跑', why: '体检还没跑过，没有读数可看。' };
                if (lastDiag.fatal) return { state: 'empty', badge: '没测成', why: '这次体检抛了错，概览读不到。' };
                const n = (lastDiag.stats || []).length;
                if (!n) return { state: 'empty', badge: '0 项', why: '这次体检没带统计项（stats 是空的）—— 多半是这个版本的引擎没实现这一项。' };
                return { state: 'ready', badge: n + ' 项' };
            },
            acts: () => [],
            body() {
                const r = lastDiag;
                return diagKV('跑的时间', r.time || '—')
                    + diagKV('引擎版本', r.version || '—')
                    + (r.stats || []).map((s) => diagKV(s.k, s.v)).join('');
            },
        },
        {
            id: 'pipe',
            title: '链路',
            sub: '召回管线与存档结构。管线异常会写明卡在哪一步。',
            probe() {
                if (!lastDiag) return { state: 'empty', badge: '还没跑', why: '体检还没跑过，链路没测到。' };
                if (lastDiag.fatal) return { state: 'empty', badge: '没测成', why: '这次体检抛了错，链路没测到。' };
                const p = lastDiag.pipeline;
                const sc = lastDiag.schema;
                if (!p && !sc) return { state: 'absent', why: '这次体检既没带 pipeline 也没带 schema —— 这个版本的引擎没有这两项读数，判不了链路好坏。' };
                const sev = diagSev();
                return { state: 'ready', badge: sev ? sev[0] : '部分', tone: sev ? sev[1] : '' };
            },
            acts: () => [],
            body() {
                const p = lastDiag.pipeline;
                const sc = lastDiag.schema;
                const pipe = p ? (p.ok
                    ? diagLine('ok', '召回管线', `${p.ms}ms · 查询 ${p.queryLen} 字 → 命中 [${(p.routes || []).join(' ')}] → 合并 ${p.merged} 条 → 注入 ${p.injLen} 字`)
                    : diagLine('warn', '召回管线', p.note || '管线异常', p.hint)) : '';
                const schema = sc ? (sc.ok
                    ? diagLine('ok', '存档结构', '完整（非空：' + ((sc.nonEmpty || []).join('、') || '暂无数据') + '）')
                    : diagLine('crit', '存档结构', '缺字段：' + (sc.missing || []).join('、'), sc.hint)) : '';
                return pipe + schema;
            },
        },
        {
            id: 'err',
            title: '最近错误',
            sub: '引擎自己记的报错，最多显示最近 8 条。反馈问题时连这段一起贴。',
            probe() {
                if (!lastDiag) return { state: 'empty', badge: '还没跑', why: '体检还没跑过，错误清单也跟着没读出来。' };
                if (lastDiag.fatal) return { state: 'empty', badge: '没测成', why: '这次体检抛了错。' };
                const n = (lastDiag.errors || []).length;
                if (!n) return { state: 'empty', badge: '0 条', why: '跑过了，引擎一条错都没记 —— 这是「没有」，不是「没查到」。' };
                return { state: 'ready', badge: n + ' 条', tone: 'warn' };
            },
            acts: () => [],
            body() {
                return (lastDiag.errors || []).slice(-8).reverse().map((e) => diagErrRow(
                    '[' + (e.tag || '?') + '] ' + new Date(e.t).toLocaleTimeString(),
                    String(e.msg || '').slice(0, 300) + (e.hint ? ' — ' + e.hint : '')
                )).join('');
            },
        },
    ];
    const diagCompsHTML = () => DIAG_COMPS.map((c) => compHTML(c)).join('');
    function laneDiagHTML() {
        return `${lanesHTML()}${laneHintHTML()}
            <div data-diag-out>${diagCompsHTML()}</div>
            <p class="lmp-note">这一页只读：跑一次体检不会写档、不会改配置。上面每张卡都自己回答「有数据 / 真没有 / 判不了」，不会把两者压成一句「暂无」。</p>`;
    }

    /* ---------- 开发者：柏宝书式组件 ----------
       这一页按柏宝书那套面板的四条形态纪律来做（CHANGELOG 里有记载）：
       ① 形状即品牌      —— 一个组件一卡，卡头永远是「标记 + 标题 + 状态徽」，
                            不读正文也知道这卡现在是哪种状态。
       ② 贴边半隐        —— 卡与卡之间不留空档，只隔一道细线，整页像一叠便签。
       ③ 展开不脱流      —— 导出框 / 原始读数不 display:none，用 grid 行高 0fr→1fr
                            撑开，下面的卡片跟着让位，不跳一下。
       ④ 三态必须不同形  —— absent（判不了）/ empty（真没有）/ ready（有数据）
                            三种状态的点形、边框、徽标、句子全不一样。
                            不许把「判不了」说成「安全」，也不许把两者压成一句「暂无」：
                            用户要靠这个区分「引擎坏了」和「本来就没有」。
       加一个组件 = 往 DEV_COMPS 里加一项，渲染函数不动。

       内容取舍（与旧机器面对照过）：旧面板「高级诊断」里的「备份与调校」「实验室」
       两页，其中 plugin.showSnapshotRestore() / plugin.showExtractRoles() 全仓
       都没有定义，点下去只抛 TypeError —— 坏按钮不搬，搬过来等于把缺陷换个门牌。
       真正可用的（时间线 / 人物 / 悬念 / 检查点 / 关系图 / 纠正）留在「记忆」页，
       这一页只放「记忆」页没有、但引擎确实提供的东西。 */
    let missingFloors = [];
    let scanPlan = null;
    let scanPhase = 'idle';      /* idle 未扫 | scanned 扫过 | backfilled 刚补完 */
    let lastBackfill = null;
    let exportEmpty = null;      /* 上一次导出拿到空字符串时的标签（用于 empty 三态） */
    const engOf = () => safe(() => window.LonShaMemory.engine, null);

    /* 组件表。每一项都要能明确回答一件事：probe() 返回三态里的哪一种。 */
    const DEV_COMPS = [
        {
            id: 'export',
            title: '导出档案',
            sub: '导出结果会填进下面的框里，长按全选就能复制走。不上传、不落盘。',
            probe() {
                const e = engOf();
                if (!e) return { state: 'absent', why: '引擎还没挂上（window.LonShaMemory.engine 是空的），现在没有东西可导。' };
                const md = typeof e.exportMemoryReport === 'function';
                const json = typeof e.collectExport === 'function';
                if (!md && !json) return { state: 'absent', why: '这个版本的引擎两个导出接口都没有（exportMemoryReport / collectExport 都不在）。' };
                if (exportEmpty) {
                    return { state: 'empty', badge: '0 字符', why: '刚才点了「' + exportEmpty + '」，引擎回了空字符串 —— 这不等于出错，可能这档还没有内容可导。' };
                }
                return { state: 'ready', badge: md && json ? 'MD + JSON' : (md ? 'MD' : 'JSON') };
            },
            acts: () => [['export-report', '导出可读档案（Markdown）'], ['export-json', '导出全量数据（JSON）']],
            body: () => `<div class="lmp-fold" data-fold="export"><div class="lmp-fold-in">
                    <textarea class="lmp-ta" data-export-out rows="10" spellcheck="false" placeholder="点上面的按钮，内容会出现在这里"></textarea>
                </div></div>`,
        },
        {
            id: 'missing',
            title: '找回漏记',
            sub: '先扫一遍有没有楼层没记上；确认后再逐楼补抽。补抽要调接口，费 token。',
            probe() {
                const e = engOf();
                if (!e || typeof e.scanMissingFloors !== 'function') {
                    return { state: 'absent', why: '这个版本的引擎没有 scanMissingFloors，扫不出漏记，补提取也就无从下手。' };
                }
                const canBack = typeof e.backfillFloors === 'function';
                if (scanPlan && !scanPlan.valid()) return { state:'empty', badge:'需重新扫描', why:'聊天或原文已变。' };
                if (scanPhase === 'running') return { state:'empty', badge:'提取中', why:'本批尚未结束。' };
                if (scanPhase === 'backfilled' && lastBackfill) {
                    return { state:'empty', ...lastBackfill };
                }
                if (scanPhase !== 'scanned') {
                    return { state: 'empty', badge: '待扫描', why: '还没扫过 —— 点一次「扫描」才知道有没有漏。' };
                }
                if (!missingFloors.length) {
                    return { state: 'empty', badge: '0 楼', why: '扫过了，每一楼都记上了，没有漏记。' };
                }
                return {
                    state: 'ready',
                    badge: scanPlan.count + ' 楼待补',
                    why: canBack ? '' : '这个版本没有 backfillFloors，只能看、不能补。',
                };
            },
            acts: (st) => (st === 'ready' ? [['scan-missing', '重新扫描'], ['backfill', '开始补提取']] : [['scan-missing', '扫描']]),
            body() {
                const head = missingFloors.slice(0, 12).join('、');
                const list = head + (missingFloors.length > 12 ? ' …' : '');
                return `<div class="lmp-frow"><span class="lmp-frow-k">漏记楼层</span><span class="lmp-frow-v lmp-ro">${esc(list)}</span></div>
                    <div class="lmp-frow"><span class="lmp-frow-k">进度</span><span class="lmp-frow-v" data-missing-live>未开始</span></div>`;
            },
        },
        {
            id: 'save',
            title: '存盘来源',
            sub: '哪一次存盘成功了、哪一次被拒了。排查「聊了没记住」先看这里。',
            probe() {
                const e = engOf();
                if (!e || typeof e.getSaveSourceReport !== 'function') {
                    return { state: 'absent', why: '这个版本没有存盘记录接口（getSaveSourceReport）。' };
                }
                const r = safe(() => e.getSaveSourceReport(), null);
                if (!r) return { state: 'absent', why: '接口在，但这次没读出来（返回空）。' };
                const rows = Array.isArray(r.rows) ? r.rows : [];
                if (!rows.length && !r.lastAt) {
                    return { state: 'empty', badge: '0 条', why: '一次存盘都还没发生过 —— 这是「还没有」，不是「失败了」。' };
                }
                return { state: 'ready', badge: rows.length + ' 条', data: { r: r, rows: rows } };
            },
            acts: () => [],
            body(x) {
                const r = x.data.r;
                const rows = x.data.rows;
                const row = (k, v) => `<div class="lmp-frow"><span class="lmp-frow-k">${esc(k)}</span><span class="lmp-frow-v lmp-ro">${esc(v)}</span></div>`;
                const list = rows.map(o => row(o.source || '?', `尝试 ${o.attempted} · 成功 ${o.persisted} · 拒绝 ${o.denied}`)).join('');
                return row('最近登记', r.lastAt ? new Date(r.lastAt).toLocaleString() : '尚未确认')
                    + (r.lastDenied ? row('最近被拒', [r.lastDenied.source, r.lastDenied.reason].filter(Boolean).join('：')) : '')
                    + list;
            },
        },
        {
            id: 'raw',
            title: '原始读数',
            sub: '体检结果的结构化原文。反馈问题时把这段贴过来最有用。',
            probe() {
                const e = engOf();
                if (!e || typeof e.selfCheck !== 'function') {
                    return { state: 'absent', why: '引擎没挂上，或者没有 selfCheck —— 体检跑不了，也就没有原始读数。' };
                }
                if (!lastDiag) {
                    return { state: 'empty', badge: '还没跑', why: '引擎在，但这次打开面板还没跑过体检 —— 去「体检」页点一次，回来就有。' };
                }
                return { state: 'ready', badge: '已就绪' };
            },
            acts: () => [['raw-diag', '展开原始 JSON']],
            body: () => `<div class="lmp-fold" data-fold="raw"><div class="lmp-fold-in">
                    <textarea class="lmp-ta" data-raw-out rows="12" spellcheck="false" placeholder="点上面的按钮，体检原文会出现在这里"></textarea>
                </div></div>`,
        },
    ];

    /* 组件工厂：骨架只有这一份。三态在这里分支，组件自己只管「答状态 / 给内容」。 */
    function compHTML(c) {
        let r;
        try {
            const x = c.probe();
            r = (x && x.state) ? x : { state: 'absent', why: '组件没有回答状态（probe 返回空）' };
        } catch (e) {
            r = { state: 'absent', why: '读状态时抛错：' + ((e && e.message) || e) };
        }
        const state = ['ready', 'empty', 'absent'].indexOf(r.state) >= 0 ? r.state : 'absent';
        const badge = r.badge || (state === 'ready' ? '有数据' : (state === 'empty' ? '空' : '判不了'));
        /* 判不了的时候不给按钮：给了也点不出东西，只会变成第二个「点了没反应」的按钮。 */
        const acts = state === 'absent' ? [] : (safe(() => c.acts(state), []) || []);
        const body = state === 'ready' ? safe(() => c.body(r), '') : '';
        /* tone 与 state 是两件事：state 答「有没有数据」，tone 答「数据本身好不好」。
           把「注意 / 严重」塞进 state 会让三态语义失效，所以单开一个属性。 */
        const tone = r.tone ? ` data-tone="${esc(r.tone)}"` : '';
        return `<section class="lmp-comp" data-comp="${esc(c.id)}" data-state="${state}"${tone}>
            <div class="lmp-comp-hd">
                <span class="lmp-comp-mark" aria-hidden="true"></span>
                <span class="lmp-comp-t">${esc(c.title)}</span>
                <span class="lmp-comp-badge">${esc(badge)}</span>
            </div>
            ${c.sub ? `<p class="lmp-comp-s">${esc(c.sub)}</p>` : ''}
            ${r.why ? `<p class="lmp-note">${esc(r.why)}</p>` : ''}
            ${body}
            ${acts.map((a) => `<button type="button" class="lmp-btn" data-act="${esc(a[0])}">${esc(a[1])}</button>`).join('')}
        </section>`;
    }
    /* 旧名保留：探针与既有调用点都按 devCompHTML 取，改一行别名比改十处调用安全。 */
    const devCompHTML = compHTML;

    function laneDevHTML() {
        return `${lanesHTML()}${laneHintHTML()}
            ${DEV_COMPS.map(devCompHTML).join('')}
            <p class="lmp-note">这一页只有「补提取」会写档，其余都只读。补提取要调接口、费 token，所以点之前会再问一次。</p>`;
    }

/* ---------- 界面：主题 / 配色 / 开发者模式 ---------- */
    /* dev 是函数参数（来自 store 的开发者开关），组件表是 const 拿不到，
       所以在 laneUiHTML 里先落到模块级变量，组件 probe 再读它。 */
    let uiDevOn = false;
    const UI_COMPS = [
        {
            id: 'theme',
            title: '主题',
            sub: '面板自己的底色。默认跟随酒馆，也可以在这里钉死一种。',
            probe() {
                const pref = store.get(LS_KEYS.theme, 'auto');
                const label = { auto: '跟随酒馆', light: '浅色', dark: '深色' }[pref] || '跟随酒馆';
                return { state: 'ready', badge: label };
            },
            acts: () => [],
            body() {
                const pref = store.get(LS_KEYS.theme, 'auto');
                const src = store.get(LS_KEYS.themeSource, 'brand');
                const skin = store.get(LS_KEYS.skin, '');
                const seg = `<div class="lmp-lanes" role="radiogroup" aria-label="主题">
                    ${[['auto', '跟随酒馆'], ['light', '浅色'], ['dark', '深色']].map(([v, l]) => `<button type="button" class="lmp-lane" role="radio" data-dash-theme="${v}" aria-selected="${pref === v}">${l}</button>`).join('')}
                </div>`;
                /* 色调（v7）：明暗是「同一张纸的明暗」，色调是「换一张纸」。
                   它自带明暗，所以选中后明暗那三档让位（CSS 里皮肤块写在明暗块之后）。 */
                const skins = `<div class="lmp-lanes lmp-skins" role="radiogroup" aria-label="色调">
                    ${[['', '纸墨'], ['night', '夜墨'], ['pastel', '粉彩'], ['jade', '青玉']].map(([v, l]) => `<button type="button" class="lmp-lane" role="radio" data-dash-skin="${v}" aria-selected="${skin === v}">${l}</button>`).join('')}
                </div>`;
                return seg + skins + frow('配色跟随酒馆', '面板底色与文字色取自当前 SillyTavern 主题',
                    `<label class="lmp-switch lmp-switch-inrow"><input type="checkbox" data-dash-themesrc${src === 'st' ? ' checked' : ''}><span class="lmp-track" aria-hidden="true"></span></label>`);
            },
        },
        {
            id: 'devmode',
            title: '开发者模式',
            sub: '显示微调、完整导出与原始读数。基础体检始终可用。',
            probe: () => ({ state: 'ready', badge: uiDevOn ? '已打开' : '关着' }),
            acts: () => [],
            body() {
                return `<label class="lmp-row lmp-switch"><span class="lmp-row-main">显示开发者工具</span><input type="checkbox" data-dash-dev${uiDevOn ? ' checked' : ''}><span class="lmp-track" aria-hidden="true"></span></label>`;
            },
        },
    ];
    function laneUiHTML(dev) {
        uiDevOn = !!dev;
        return `${lanesHTML()}${laneHintHTML()}${UI_COMPS.map((x) => compHTML(x)).join('')}`;
    }

    function settingsHTML(st) {
        if (!laneAllowed(lane)) lane = 'conn';
        const c = cfg();
        const dev = store.get(LS_KEYS.dev, '0') === '1';
        const inner = lane === 'how' ? laneHowHTML(c)
            : lane === 'lab' ? laneLabHTML(c)
                : lane === 'diag' ? laneDiagHTML()
                    : lane === 'dev' ? laneDevHTML()
                        : lane === 'ui' ? laneUiHTML(dev)
                            : laneConnHTML(c);
        return `<div class="lmp-view" data-view="settings">
            <div class="lmp-stack">
                ${switchRow('enabled', '启用记忆', '关掉就什么都不记了', st.enabled)}
                ${switchRow('extractionEnabled', '自动记住新剧情', '每轮聊完自己整理，不用你点', st.auto)}
            </div>
            ${inner}
            <p class="lmp-note">改动即时生效，没有保存按钮。</p>
        </div>`;
    }

    /* ---------- 壳 ---------- */
    let root = null;
    let view = 'overview';
    let renderedView = null;   /* 上一次真正画出来的视图；render() 用它判断「这次是不是切页」 */

    /* ---------- 控件上色：唯一稳赢的一招是行内 !important ----------
       真机事实：宿主给 `input[type="text"]`、`input[type="number"]`、`select`
       钉了 !important 的底色。证据是同一个面板里 type="password" 的框是白的、
       type="text" 的是黑的 —— 只有类型选择器能解释这种差异。
       为什么 CSS 层再也赢不了：
         · 抬特异性没用 —— @important 高于任何普通声明，与特异性无关；
         · @layer 也没用 —— 宿主的规则不在 layer 里，而无 layer 的 !important
           优先级**高于**任何 layer 内的 !important；
         · 唯一的最高位是「行内 + !important」，它在层叠顺序里排最后。
       代价与取舍：这属于内联样式，门禁 inline 计数 686 -> 689（如实登记）。
       只作用于本面板的控件，随每次 render 重建，不留残留；颜色取自计算值
       （实打实的 rgb()），不把 color-mix 的中间态写进去。 */
    function skinControls() {
        if (!root) return;
        const sheet = root.querySelector('.lmp-sheet') || root;
        let bg = '';
        let fg = '';
        try {
            bg = getComputedStyle(sheet).backgroundColor || '';
            fg = getComputedStyle(root).color || '';
        } catch (_e) { return; }
        if (!bg || !fg) return;
        const list = root.querySelectorAll('input.lmp-input, textarea.lmp-ta');
        for (let i = 0; i < list.length; i++) {
            const el = list[i];
            try {
                el.style.setProperty('background-color', bg, 'important');
                /* 万一宿主用的是 background 简写或渐变：background-image 画在
                   background-color 之上，不清掉就仍会盖成深色。 */
                el.style.setProperty('background-image', 'none', 'important');
                el.style.setProperty('color', fg, 'important');
                /* 故意不写 -webkit-text-fill-color：它会把 ::placeholder 一起染色，
                   占位提示就和正文一个色，等于没有提示。 */
            } catch (_e) { /* 假 DOM 或只读环境，忽略 */ }
        }
    }

    function render() {
        if (!root) return;
        const st = readState();
        const body = root.querySelector('.lmp-body');
        /* 切页才播入场动效：同页重绘（拨一下开关、填完一格）不该整页再闪一次。
           body 是常驻节点，data-anim 由 0 切到 1驱动 CSS 里的 .lmp-view 动画；
           而 innerHTML 已重建，所以同值连续不会重播。 */
        const swapped = renderedView !== view;
        renderedView = view;
        body.innerHTML = view === 'overview' ? overviewHTML(st) : (view === 'memory' ? memoryHTML(st) : settingsHTML(st));
        body.dataset.anim = swapped ? '1' : '0';
        if (view === 'overview') window.LonShaPlayerContinuityUI?.mountResume(body);
        root.querySelectorAll('.lmp-tabs button').forEach((b) => {
            const on = b.dataset.view === view;
            b.setAttribute('aria-selected', on ? 'true' : 'false');
            b.classList.toggle('on', on);
        });
        skinControls();
    }

    function toast(msg) {
        if (!root) return;
        let t = root.querySelector('.lmp-toast');
        if (!t) { t = document.createElement('div'); t.className = 'lmp-toast'; root.appendChild(t); }
        t.textContent = msg;
        t.classList.add('show');
        clearTimeout(t._h);
        t._h = setTimeout(() => t.classList.remove('show'), 1400);
    }

    function openPanel(startView) {
        if (!hasGesture()) return false;
        if (root) { if (startView) { view = startView; render(); } return true; }
        if (!window.LonShaMemory) return false;
        view = startView || 'overview';
        /* 每次**新开**面板都把分组条复位到第一组：lane 是模块级状态，
           不复位的话上次停在「更多」，这次进来还停在「更多」——
           用户点的是「设置」，看到的却不是接口页。 */
        lane = 'conn';
        renderedView = null;   /* 新开的面板：首帧算「切页」，入场动效要播 */
        root = document.createElement('div');
        root.className = CLS;
        root.setAttribute('role', 'dialog');
        root.setAttribute('aria-modal', 'true');
        root.setAttribute('aria-label', '记忆引擎');
        root.innerHTML = `
            <div class="lmp-sheet">
                <header class="lmp-head">
                    <span class="lmp-title">记忆引擎<i class="lmp-ver">v7</i></span>
                    <button type="button" class="lmp-x" aria-label="关闭">✕</button>
                </header>
                <div class="lmp-body" tabindex="0"></div>
                <nav class="lmp-tabs" role="tablist" aria-label="分区">
                    <button type="button" role="tab" data-view="overview">${I('rings')}<span>概览</span></button>
                    <button type="button" role="tab" data-view="memory">${I('brain')}<span>记忆</span></button>
                    <button type="button" role="tab" data-view="settings">${I('gear')}<span>设置</span></button>
                </nav>
            </div>`;
        document.body.appendChild(root);
        document.documentElement.classList.add('lmp-lock');

        root.addEventListener('click', (e) => {
            if (e.target === root) return close();
            const tab = e.target.closest('.lmp-tabs button');
            if (tab) { view = tab.dataset.view; render(); return; }
            if (e.target.closest('.lmp-x')) return close();
            /* 分组条：只切 lane，不跳页、不关面板 */
            const ln = e.target.closest('.lmp-lane');
            if (ln && ln.dataset.lane) { lane = ln.dataset.lane; render(); return; }
            /* 界面页的主题分段：写 store 后整体重画（本页无输入框，重画不会丢焦点） */
            const thm = e.target.closest('[data-dash-theme]');
            if (thm) { setTheme(thm.dataset.dashTheme); render(); return; }
            /* 色调（皮肤）：同样写 store 后重画 —— 整张纸换一套色，选中的样张立刻可见 */
            const sk = e.target.closest('[data-dash-skin]');
            if (sk) { setSkin(sk.dataset.dashSkin); render(); return; }
            /* .lmp-seg 的点击分支已移除（v6.4）：档位改用 select，页内已无分段控件。
               CSS 里的 .lmp-seg 规则保留 —— 它是通用件，别处可能需要。 */
            /* 选项组（记忆档位这类）：就地换选中态，不重画 —— 重画会把滚动位置
               弄丢，用户刚点的那一项会跳出视野。 */
            const ch = e.target.closest('[data-choice-key]');
            if (ch) {
                const key = ch.dataset.choiceKey;
                const val = ch.dataset.choiceVal;
                const c = cfg();
                if (c[key] === val) return;
                c[key] = val;
                saveCfg();
                const grp = ch.parentElement;
                if (grp) {
                    grp.querySelectorAll('[data-choice-key]').forEach((b) => {
                        const isOn = b === ch;
                        b.classList.toggle('on', isOn);
                        b.setAttribute('aria-checked', isOn ? 'true' : 'false');
                    });
                }
                const name = ch.querySelector('b');
                toast('已改：' + (name ? name.textContent : val));
                return;
            }
            const act = e.target.closest('[data-act]');
            if (act) { doAct(act.dataset.act); }
        });
        root.addEventListener('change', (e) => {
            /* 界面页的两个开关：themeSource / devMode 存在 localStorage，不是引擎配置，
               所以走 store 而不是 cfg()，别混。 */
            const ts = e.target.closest('input[data-dash-themesrc]');
            if (ts) {
                store.set(LS_KEYS.themeSource, ts.checked ? 'st' : 'brand');
                applyTheme();
                toast(ts.checked ? '配色跟随酒馆' : '配色用本面板自己的');
                return;
            }
            const dv = e.target.closest('input[data-dash-dev]');
            if (dv) {
                store.set(LS_KEYS.dev, dv.checked ? '1' : '0');
                render();
                root.querySelector('[data-dash-dev]')?.focus();
                toast(dv.checked ? '开发者模式已打开' : '开发者模式已关');
                return;
            }
            /* 下拉框（data-cfg-text 的 select）：即时存，不重建 body ——
               重建会把刚聚焦的控件摘掉，真机上表现为「选完弹回去」。 */
            const sel = e.target.closest('select[data-cfg-text]');
            if (sel) {
                const c = cfg();
                c[sel.dataset.cfgText] = sel.value;
                saveCfg();
                toast('已改：' + (sel.options[sel.selectedIndex] || {}).text);
                return;
            }
            const box = e.target.closest('input[data-cfg]');
            if (!box) return;
            const c = cfg();
            c[box.dataset.cfg] = !!box.checked;
            saveCfg();
            /* 打开 / 关掉「使用自己的接口」：地址栏**一直可见**（用户要能随时输入），
               只切换那句「现在没启用」的提示。用 DOM 显隐而不是重渲染：
               重渲染会让键盘收起、焦点丢失。 */
            if (box.dataset.cfg === 'apiProviderCustom') {
                const warn = root.querySelector('[data-conn-warn]');
                if (warn) warn.hidden = box.checked;
                const sub = box.closest('.lmp-frow')?.querySelector('.lmp-frow-k > em');
                if (sub) sub.textContent = box.checked ? '已开启，填下面的地址与密钥' : '关着 = 借用当前对话的接口';
            } else {
                render();
            }
            toast(box.checked ? '已打开' : '已关闭');
        });
        /* 文本 / 数字：失焦即存。不用 input 事件逐字存盘 —— 那会让每个按键
           都触发一次 saveConfig（真机上卡）。也不重建 body，原因同上。
           只在值**真的变了**才写盘并提示：点一下输入框又点走、或者点旁边的
           「抓取」按钮（会先触发失焦）都不该弹「已保存」。 */
        root.addEventListener('focusout', (e) => {
            const t = e.target.closest('[data-cfg-text], [data-cfg-num]');
            if (!t || t.tagName === 'SELECT') return;
            const c = cfg();
            let next;
            if (t.dataset.cfgNum) {
                const raw = parseFloat(t.value);
                /* NaN 不是合法配置：留空时 parseFloat 会给出 NaN，写进 config 会让
                   后续所有数值判据静默失效（NaN 与任何数比较都是 false）。
                   保留原值并跳过，不静默归零。 */
                if (!Number.isFinite(raw)) return;
                /* 数值框改成 type="text" 之后 .step 读不到了，步长与区间都从 data-* 取。
                   顺带做区间夹取：超范围的键引擎会当成没写，用户以为改了其实没生效。 */
                const step = parseFloat(t.dataset.step) || 1;
                let next = Number.isInteger(step) ? Math.round(raw) : raw;
                const mn = parseFloat(t.dataset.min);
                const mx = parseFloat(t.dataset.max);
                if (Number.isFinite(mn) && next < mn) next = mn;
                if (Number.isFinite(mx) && next > mx) next = mx;
                if (String(next) !== t.value) t.value = String(next);
                if (c[t.dataset.cfgNum] === next) return;
                c[t.dataset.cfgNum] = next;
            } else {
                next = String(t.value || '').trim();
                if (String(c[t.dataset.cfgText] == null ? '' : c[t.dataset.cfgText]) === next) return;
                c[t.dataset.cfgText] = next;
            }
            saveCfg();
            toast('已保存');
        });
        const onKey = (e) => { if (e.key === 'Escape') close(); };
        document.addEventListener('keydown', onKey);
        root._onKey = onKey;
        render();
        return true;
    }

    function doAct(id) {
        const p = window.LonShaMemory || {};
        const close2 = () => close();
        try {
            if (id === 'timeline') { close2(); return p.showBrowser && p.showBrowser('timeline'); }
            if (id === 'people') { close2(); return p.showBrowser && p.showBrowser('people'); }
            if (id === 'suspense') { close2(); return p.showBrowser && p.showBrowser('suspense'); }
            if (id === 'ckpt') { close2(); return p.showCheckpoints && p.showCheckpoints(); }
            if (id === 'viz') {
                close2();
                const fn = ['showVisualizer', 'openVisualizer', 'showVisualPanel', 'showMemoryVisual'].find((k) => typeof p[k] === 'function');
                return fn && p[fn]();
            }
            if (id === 'correct') { close2(); return p.showCorrectionPanel && p.showCorrectionPanel(); }
            /* v6.4：抓取模型。此前这个按钮在旧面板里，新面板没入口。
               复用旧面板那套逻辑不划算（它要 overlay 里的一堆 id），
               这里就地按 OpenAI /models 取一次，只做一件事：读回列表填进输入框的候选。 */
            if (id === 'fetch-models') { return fetchModels(); }
            /* 体检：就地跑 engine.selfCheck()。
               以前点「高级设置」会关掉本面板去开旧面板的诊断页；现在旧面板拆了，
               自检结果就渲染在本页的 [data-diag-out] 里。 */
            if (id === 'selfcheck') { return runSelfCheck(); }
            /* 开发者页（v6.10） */
            if (id === 'export-report') { return exportText(() => p.engine && p.engine.exportMemoryReport(), '可读档案'); }
            if (id === 'export-json') {
                return exportText(() => {
                    const d = p.engine && p.engine.collectExport();
                    return d ? JSON.stringify(d, null, 2) : '';
                }, '全量数据');
            }
            if (id === 'scan-missing') { return scanMissing(); }
            if (id === 'backfill') { return backfill(); }
            if (id === 'raw-diag') { return showRawDiag(); }
        } catch (e) {
            try { (window.LonShaMemory.reportError || console.warn)(e, 'memory-panel.act.' + id); } catch (_e) { /* 忽略 */ }
        }
        return null;
    }

    /* ---------- 开发者页的四个动作（v6.11 组件化） ---------- */
    /* 导出一律走「填进文本框让你自己复制」：真机上 WebView 的 a[download]
       行为各不相同，有的直接没反应；写进 textarea 是最不依赖环境的一条路。
       展开用 grid 行高撑开（openFold），不用 display:none —— 见 CSS 里「展开不脱流」。 */
    function openFold(key) {
        const f = root && root.querySelector('[data-fold="' + key + '"]');
        if (f) f.classList.add('is-open');
        return f;
    }
    function exportText(get, label) {
        /* 顺序很关键：先算内容、先记状态，最后才碰 DOM。
           这样「引擎回了空」这个状态在没挂载时也能成立（探针与预渲染都靠这条）。 */
        let text = '';
        try { text = String(get() || ''); } catch (e) { text = '导出失败：' + (e && e.message ? e.message : e); }
        if (!text) {
            /* 空结果是一种状态，不是一次静默失败：刷成 empty 态，
               句子里写清「引擎回了空」，跟 absent（判不了）分开。 */
            exportEmpty = label;
            render();
            return;
        }
        exportEmpty = null;
        const out = root && root.querySelector('[data-export-out]');
        if (!out) return;
        out.value = text;
        openFold('export');
        skinControls();
        toast(label + ' ' + text.length + ' 字符，长按全选复制');
    }
    function scanMissing() {
        const e = engOf();
        if (!e || typeof e.scanMissingFloors !== 'function') { toast('这个版本没有扫描接口'); return; }
        scanPlan = safe(() => e.scanBackfillPlan(), null);
        missingFloors = scanPlan?.targets || [];
        if (!scanPlan) { scanPhase = 'idle'; render(); toast('无法确认当前聊天，请重新扫描'); return; }
        scanPhase = 'scanned';
        lastBackfill = null;
        render();   /* 徽标与三态形状跟着变：待扫描 → N 楼待补 / 0 楼 */
        toast(scanPlan.count ? '发现 ' + scanPlan.count + ' 楼漏记' : '没有漏记');
    }
    function backfill() {
        const e = engOf();
        if (!e || typeof e.backfillFloors !== 'function') { toast('这个版本没有补提取接口'); return; }
        if (!missingFloors.length) { toast('先点「扫描」，看看有没有漏记'); return; }
        const plan = scanPlan;
        const reset = () => { scanPlan = null; missingFloors = []; scanPhase = 'idle'; render(); toast('聊天或原文已变，请重新扫描'); };
        const valid = () => scanPlan === plan && engOf() === e && plan.valid();
        if (!plan || !valid()) { reset(); return; }
        if (scanPhase !== 'scanned') return;
        const n = Math.min(missingFloors.length, 30);
        if (typeof confirm !== 'function' || !confirm(`聊天：${plan.chatId}\n补提取楼层：${plan.targets.join('、')}\n会调用接口、消耗 token 并可能写入存档。继续？`)) return;
        if (!valid()) { reset(); return; }
        scanPhase = 'running';
        const live = root && root.querySelector('[data-missing-live]');
        const say = (t) => { if (live) live.textContent = t; };
        say('正在补 0/' + n);
        toast('补提取中…共 ' + n + ' 楼');
        Promise.resolve(e.backfillFloors(missingFloors.slice(0, n), (i, d) => {
            const done = (d && d.ok ? d.ok : 0) + (d && d.fail ? d.fail : 0);
            if (done) say('正在补 ' + done + '/' + n);
        }, valid)).then((d) => {
            if (scanPlan !== plan) return;
            if (d?.stale || !valid()) { reset(); return; }
            lastBackfill = window.LonShaPlayerContinuity?.backfillStatus(d || {}) || {badge:'结果未确认', why:'无法读取本批结果。'};
            missingFloors = [];
            scanPhase = 'backfilled';
            render();
            toast(lastBackfill.badge);
        }).catch((err) => {
            if (scanPlan !== plan) return;
            scanPhase = 'scanned';
            say('补提取失败：' + (err && err.message ? err.message : err));
            toast('补提取失败');
        });
    }
    function showRawDiag() {
        /* 先讲为什么给不了，再去摸节点：否则在 empty 态上点一下会静默返回，
           又变成「点了没反应」的老毛病。 */
        if (!lastDiag) { toast('先到「体检」页跑一次，再来展开'); return; }
        const out = root && root.querySelector('[data-raw-out]');
        if (!out) return;
        out.value = JSON.stringify(lastDiag, null, 2);
        openFold('raw');
        skinControls();
        toast('已展开（长按可复制）');
    }

    /* ---------- 抓取模型列表（v6.4） ---------- */
    function fetchModels() {
        const c = cfg();
        const url = String(c.apiUrl || '').trim();
        const key = String(c.apiKey || '').trim();
        const st = root && root.querySelector('[data-model-status]');
        const say = (t) => { if (st) st.textContent = t; };
        if (!url || !key) { say('先把地址和密钥填上，再点抓取。'); return; }
        say('正在抓取…');
        const base = url.replace(/\/+$/, '');
        const endpoint = /\/v\d+$/.test(base) ? base + '/models' : base + '/v1/models';
        fetch(endpoint, { headers: { Authorization: 'Bearer ' + key } })
            .then((r) => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
            .then((j) => {
                const list = (j && Array.isArray(j.data) ? j.data : []).map((m) => m && m.id).filter(Boolean);
                if (!list.length) { say('接口回了空列表，手填模型名也行。'); return; }
                const inp = root && root.querySelector('input[data-cfg-text="apiModel"]');
                if (inp) {
                    inp.value = list[0];
                    const cc = cfg();
                    cc.apiModel = list[0];
                    saveCfg();
                }
                say('抓到 ' + list.length + ' 个，已填第一个：' + list[0] + '（想要别的直接改文本框）');
            })
            .catch((e) => say('抓取失败（' + (e && e.message ? e.message : e) + '）。手填模型名一样能用。'));
    }

    /* ---------- 就地体检（v6.6） ---------- */
    function runSelfCheck() {
        const eng = safe(() => window.LonShaMemory.engine, null);
        if (!eng || typeof eng.selfCheck !== 'function') { toast('这个版本没有自检接口'); return; }
        diagBusy = true;
        const paint = () => { const o = root && root.querySelector('[data-diag-out]'); if (o) o.innerHTML = diagCompsHTML(); };
        paint();
        Promise.resolve()
            .then(() => eng.selfCheck())
            .then((r) => { lastDiag = r || { fatal: '空结果' }; })
            .catch((e) => { lastDiag = { fatal: (e && e.message) || String(e) }; })
            .then(() => { diagBusy = false; paint(); });
    }

    function close() {
        if (!root) return;
        const r = root;
        root = null;
        try { document.removeEventListener('keydown', r._onKey); } catch (_e) { /* 忽略 */ }
        document.documentElement.classList.remove('lmp-lock');
        /* 退场（v7）：挂 .lmp-out 让遮罩淡出、面板下沉 140ms，再摘节点 —— 与入场对称。
           减少动效、或假 DOM（没有 classList.add）时立刻摘，不拖时间（同步语义不变：root 已置空）。 */
        let reduced = false;
        try { reduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches); } catch (_e) { /* 忽略 */ }
        if (reduced || !r.classList || typeof r.classList.add !== 'function') {
            try { if (typeof r.remove === 'function') r.remove(); } catch (_e) { /* 忽略 */ }
            return;
        }
        r.classList.add('lmp-out');
        setTimeout(() => { try { if (typeof r.remove === 'function') r.remove(); } catch (_e) { /* 忽略 */ } }, 140);
    }

    /* ---------- 接线：把所有入口都指向新面板 ---------- */
    function wire() {
        const p = window.LonShaMemory;
        if (!p) return;
        if (!p.__lmpWired) {
            p.__lmpWired = true;
            /* v6.6：不再保存旧面板「真身」。设置项全部搬进本面板的五条 lane，
               旧面板（settings-ui.js，5974 行）不再有任何可达入口 —— 照 world-axis 的做法整页退役。 */
            try { console.log('[LonSha] 面板 v6.6 已加载'); } catch (_e) { /* 忽略 */ }
        }
        /* 入口必须「反复压」：dashboard-shell 会在插件就绪后再包一次 showSettingsPanel，
           只覆盖一次就会被它包回去 —— 用户看到的仍然是旧面板（这就是上一版失效的原因）。 */
        p.showPanel = () => { openPanel('overview'); };
        p.showFabMenu = () => { openPanel('overview'); };
        p.showSettingsPanel = function (diag) {
            /* 旧的开发者面（diag=true）改成落本面板的「体检」页：
               同样是读数、自检、报错清单，但不再打开那张 5974 行的旧设置页。 */
            if (diag === true) {
                /* 顺序要紧：openPanel 内部会把 lane 复位成 'conn'（用户点「设置」要看到接口页），
                   所以先开面板、再设 lane、最后重画，否则会被复位回接口页。 */
                if (!openPanel('settings')) return false;
                lane = 'diag';
                render();
                return true;
            }
            openPanel('overview');
            return true;
        };
        p.__lmpOpen = openPanel;
        p.__lmpClose = close;
    }

    /* 前 16 秒内每 400ms 重压一次；之后停手（不再占 CPU） */
    let tries = 0;
    const boot = setInterval(() => {
        wire();
        if (++tries > 40) clearInterval(boot);
    }, 400);

    window.LonShaPanel = { open: openPanel, close, version: '6.0.0' };
})();
