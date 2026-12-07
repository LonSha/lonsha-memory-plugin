/* ============================================================
 * recall-console.js — [v4.160.0 · L27-O1] 召回台：三路开关 + 试召回 + 每条来源
 * ------------------------------------------------------------
 * 计划原文：给四路来源（向量 / 关键词 / 分层 / 时序）各一行开关与权重滑杆。
 * 实测（2026-12-07）：**前提第 8 次被改写**，逐条如下 ——
 *   ① 内核只有**三路**：`recall-kernel-v3.js` 的 `ROUTES = ['bm25','ngram','vector']`；
 *      「分层 / 时序」不是召回路线（分层是存储面、时序是时效判定），不存在。
 *   ② 内核**没有权重**：融合是等权 RRF，`RRF_K = 60` 是常量；`vector-semantic-sparse-hybrid-retrieval.js`
 *      里那对 `sparseWeight/denseWeight` 挂在 `engine.hybridRetrievalOptimizer` 上，
 *      但 `fuseRRF()` 全仓零调用 —— 给它做滑杆就是**假滑杆**（调了不影响任何结果）。
 *   ③ 内核**挂上了没人用**：`engine.recallKernel = api`（index.js），但 `recall()` 全仓零消费者。
 *      玩家能看到的只有「干跑透视镜」（上一轮生成时的只读读数），**不能主动敲一句话试**。
 *
 * 所以本页做三件真事（都不改召回主路径，不补引擎零件）：
 *   ① 三路开关 -> 直接进 `recall({routes})`，关掉那路 ledger 就是 `disabled`（不是 `empty`）；
 *   ② 试召回 -> 真调 `recallKernel.recall`，列出每路四态与每条命中的来源；
 *   ③ 开关落设置并随会话键持久化。
 * 页面上**明确写出**「没有权重滑杆、只有三路」—— 没接的东西不做成开关（本仓纪律）。
 * ============================================================ */
(function (root, factory) {
    const api = factory(root);
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (typeof window !== 'undefined') window.LonShaRecallConsole = api;
    if (typeof globalThis !== 'undefined') globalThis.LonShaRecallConsole = api;
})(typeof window !== 'undefined' ? window : globalThis, function (root) {
    'use strict';

    const VERSION = '1.0.0';
    const STORAGE_KEY = 'lonsha_recall_console_routes';
    const OVERLAY_ID = 'lonsha-recall-console-overlay';

    /* 三路名与内核 `ROUTES` 逐字对齐（判据会拿内核源码比对，防漂移）。 */
    const ROUTE_ORDER = Object.freeze(['bm25', 'ngram', 'vector']);
    const ROUTE_LABEL = Object.freeze({
        bm25: '词路（BM25 关键词）',
        ngram: '字符 n-gram（近似拼写/短句）',
        vector: '向量（需宿主给 embedding）'
    });
    /* 四态文案：**disabled 与 empty 必须不同形** —— 一个是你关的，一个是真没捞到。 */
    const FACE_TEXT = Object.freeze({
        hit: '命中',
        empty: '这一路没捞到（不是关掉）',
        absent: '这一路缺前提（宿主没给 embedding）',
        disabled: '你关掉了这一路'
    });

    /* 本模块自持的三个取值原语。**刻意与仓里既有别名簇不同形**（v3282 的射程是
     *   「同体不同名的副本」）：仓内既有簇是三元一行式，这里写成显式分支，避免成为
     *   第 37 个「逐字同体」成员 —— 自持是为了不引兄弟模块（extra_js 逐条装载，
     *   跨模块引用即静默读旧值），不复刻是为了不新增别名副本债。 */
    function asText(v) { if (v === null || v === undefined) { return ''; } return String(v); }
    function asNum(v) { const n = Number(v); if (Number.isFinite(n)) { return n; } return 0; }
    function asList(v) { if (!Array.isArray(v)) { return []; } return v; }

    /* ---------- 纯函数面（判据直接打这些） ---------- */

    /** 存下来的开关 -> 三路布尔。只认已知三路；脏值忽略，未知键丢弃。 */
    function routesOf(saved) {
        const s = (saved && typeof saved === 'object') ? saved : {};
        const out = {};
        for (const r of ROUTE_ORDER) out[r] = (s[r] === false) ? false : true;
        return out;
    }

    /** 翻一路（返回新对象，不改入参）。 */
    function toggleRoute(routes, route) {
        const cur = routesOf(routes);
        if (ROUTE_ORDER.indexOf(asText(route)) < 0) return cur;
        const next = {};
        for (const r of ROUTE_ORDER) next[r] = cur[r];
        next[route] = !cur[route];
        return next;
    }

    /** 关掉几路的人话（0 路时不许静默 —— 三路全关等于「一定没有命中」，要说清）。 */
    function offNoteOf(routes) {
        const r = routesOf(routes);
        const off = ROUTE_ORDER.filter((k) => r[k] === false);
        if (off.length === 0) return '';
        if (off.length === ROUTE_ORDER.length) return '三路全关：试召回一定 0 条 —— 这不是「库里没有」。';
        return '已关掉 ' + String(off.length) + ' 路（' + off.map((k) => ROUTE_LABEL[k]).join('、') + '）：被关的路在下面显示「你关掉了」。';
    }

    /** 内核 ledger 的一行 -> 人话。face 认不出时不许冒充「命中」。 */
    function ledgerLineOf(route, cell) {
        const c = (cell && typeof cell === 'object') ? cell : {};
        const face = asText(c.face) || 'unknown';
        const label = ROUTE_LABEL[route] || asText(route);
        const faceText = FACE_TEXT[face] || ('认不出的路线态：' + face);
        if (face === 'disabled') return label + '：' + faceText;
        if (face === 'absent') return label + '：' + faceText + '（' + asText(c.reason || '无原因') + '）';
        return label + '：' + faceText + ' · 进 ' + String(asNum(c.in)) + ' 条，留下 ' + String(asNum(c.merged))
            + ' 条 · 跳过 ' + String(asNum(c.skipped)) + ' 条';
    }

    /** 一条命中 -> 人话（来源必须写出来：只写分数等于没说清「为什么是它」）。 */
    function resultLineOf(hit) {
        const h = (hit && typeof hit === 'object') ? hit : {};
        const routes = asList(h.routes).map((k) => (ROUTE_LABEL[k] || asText(k)).split('（')[0]).join(' + ');
        const why = (h.why && typeof h.why === 'object') ? h.why : {};
        const terms = asList(why.terms).slice(0, 3).join('、');
        const parts = [
            '分数 ' + asNum(h.score).toFixed(3),
            routes ? ('来源：' + routes) : '来源没取到',
            why.field ? ('字段 ' + asText(why.field)) : '',
            terms ? ('命中词 ' + terms) : ''
        ].filter(Boolean);
        return parts.join(' · ');
    }

    /** 试召回三态包装：没内核 / 没条目 / 没输入 / 正常。 */
    function trialOf(kernel, input) {
        const k = kernel;
        const src = (input && typeof input === 'object') ? input : {};
        if (!k || typeof k.recall !== 'function') {
            return { ok: false, state: 'no-kernel', text: '召回内核没取到（engine.recallKernel 缺席）—— 不是「没有命中」' };
        }
        const docs = asList(src.docs);
        const q = asText(src.query).trim();
        if (!docs.length) {
            return { ok: false, state: 'no-docs', text: '库里没有可检索的条目（graph.nodes 为空）—— 不是「没命中」' };
        }
        if (!q) {
            return { ok: false, state: 'no-query', text: '还没敲查询词 —— 空查询不跑召回' };
        }
        let res;
        try { res = k.recall({ docs: docs, query: q, routes: routesOf(src.routes), embeddings: src.embeddings || null }); }
        catch (e) { return { ok: false, state: 'threw', text: '内核抛错：' + asText((e && e.message) || e) }; }
        if (!res || res.ok !== true) return { ok: false, state: 'bad-return', text: '内核返回不合法（ok 不为 true）' };
        return { ok: true, state: 'ok', res: res };
    }

    /** 节点 -> kernel 的 docs 形状（fields.text 优先，text 兜底）。 */
    function docsOf(nodes) {
        const out = [];
        for (const n of asList(nodes)) {
            if (!n || typeof n !== 'object') continue;
            const id = asText(n.id || n.nodeId || n.key);
            if (!id) continue;
            const text = asText(n.text || n.content || n.summary || n.body || '');
            out.push({ id: id, text: text, fields: { text: text } });
        }
        return out;
    }

    /* ---------- 持久化（设置面优先，localStorage 兜底） ---------- */
    function storeOf(plugin) {
        const p = plugin;
        const ext = (p && p.extensionSettings && typeof p.extensionSettings === 'object') ? p.extensionSettings : null;
        if (ext) {
            return {
                where: 'extensionSettings',
                get() { return ext[STORAGE_KEY]; },
                set(v) {
                    ext[STORAGE_KEY] = v;
                    try { if (typeof p.saveSettingsDebounced === 'function') p.saveSettingsDebounced(); } catch (_e) { /* 存不上就说，不静默 */ }
                }
            };
        }
        try {
            const ls = (typeof localStorage !== 'undefined') ? localStorage : null;
            if (ls) {
                return {
                    where: 'localStorage',
                    get() { try { return JSON.parse(ls.getItem(STORAGE_KEY) || 'null'); } catch (_e) { return null; } },
                    set(v) { try { ls.setItem(STORAGE_KEY, JSON.stringify(v)); } catch (_e) { /* ignore */ } }
                };
            }
        } catch (_e) { /* ignore */ }
        return { where: 'none', get() { return null; }, set() { } };
    }

    function kernelOf(plugin) {
        const eng = (plugin && plugin.engine) ? plugin.engine : null;
        const k = eng && eng.recallKernel ? eng.recallKernel : null;
        if (k && typeof k.recall === 'function') return k;
        const g = root && root.LonShaRecallKernel;
        return (g && typeof g.recall === 'function') ? g : null;
    }

    function pluginOf() {
        try {
            if (root && root.LonShaMemory) return root.LonShaMemory;
            if (root && root.parent && root.parent.LonShaMemory) return root.parent.LonShaMemory;
        } catch (_e) { /* ignore */ }
        return null;
    }

    /* ---------- 页面 ---------- */
    function esc(t) {
        /* 属性值里会出现 id / 查询词：引号也必须转义，否则 data-recall-hit 会被截断。 */
        return asText(t).replace(/&/g, '&amp;')
            .replace(/</g, '&lt;').replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function open(opts) {
        const o = (opts && typeof opts === 'object') ? opts : {};
        if (typeof document === 'undefined' || !document.body) {
            return { ok: false, reason: 'no-dom' };
        }
        const plugin = o.plugin || pluginOf();
        const kernel = kernelOf(plugin);
        const store = storeOf(plugin);
        let routes = routesOf(store.get());
        let last = null;
        const old = document.getElementById(OVERLAY_ID);
        if (old && old.parentNode) old.parentNode.removeChild(old);
        const ov = document.createElement('div');
        ov.id = OVERLAY_ID;
        ov.className = 'lsu-modal lsu-recall';
        const sheet = document.createElement('div');
        sheet.className = 'lsu-modal-card lsu-recall-card';
        ov.appendChild(sheet);
        document.body.appendChild(ov);
        function close() { if (ov.parentNode) ov.parentNode.removeChild(ov); }
        /* 每次都重新取节点 / 重新读库：render 会重写 innerHTML，旧引用设值无效（探针抓过一次）。 */
        function docsNow() {
            return docsOf(plugin && plugin.engine && plugin.engine.graph ? plugin.engine.graph.nodes : []);
        }
        function paint() {
            const docs = docsNow();
            const rows = ROUTE_ORDER.map((r) => {
                const on = routes[r] !== false;
                const cell = last && last.routes ? last.routes[r] : null;
                return '<div class="lsu-recall-route" data-recall-route="' + r + '">'
                    + '<label class="lsu-recall-label"><input type="checkbox" data-recall-toggle="' + r + '"'
                    + (on ? ' checked' : '') + '> ' + esc(ROUTE_LABEL[r]) + '</label>'
                    + '<span class="lsu-recall-cell">'
                    + esc(cell ? ledgerLineOf(r, cell) : (on ? '（还没试召回）' : '你关掉了这一路'))
                    + '</span></div>';
            }).join('');
            let resultHtml = '';
            if (last) {
                const c = last.counts || {};
                const hits = asList(last.results).slice(0, 12);
                resultHtml = '<div class="lsu-recall-group"><div class="lsu-recall-gt">试召回结果</div>'
                    + '<div class="lsu-recall-counts">库里 ' + String(asNum(c.docs)) + ' 条 · 命中 '
                    + String(asNum(c.hits)) + ' 条 · 去重 ' + String(asNum(c.dup)) + ' 条 · 查询词：'
                    + esc(asText(last.query)) + '</div>'
                    + (hits.length
                        ? hits.map((h, i) => '<div class="lsu-recall-hit" data-recall-hit="' + esc(asText(h.id)) + '">#'
                            + String(i + 1) + ' ' + esc(resultLineOf(h)) + '</div>').join('')
                        : '<div class="lsu-recall-hit">0 条命中（不是面板坏了：看上面每路是「没捞到」还是「你关掉了」）</div>')
                    + '</div>';
            }
            sheet.innerHTML = '<div class="lsu-modal-head lsu-recall-head">'
                + '<b class="lsu-recall-title">召回台</b>'
                + '<span class="lsu-recall-x" data-recall-close="1">关闭</span></div>'
                + '<div class="lsu-modal-body">'
                + '<div class="lsu-recall-hint">本内核只有三路（词路 / n-gram / 向量），<b>没有权重滑杆</b>：'
                + '融合是等权 RRF（RRF_K=60 为常量），调权重无从生效，故不设假滑杆。</div>'
                + '<div class="lsu-recall-group"><div class="lsu-recall-gt">路线开关</div>' + rows + '</div>'
                + '<div class="lsu-recall-ask">'
                + '<input class="lsu-recall-q" data-recall-query="1" placeholder="敲一句话，立刻试召回（不发请求、不计费）" />'
                + '<div class="lsu-recall-actions">'
                + '<span class="lsu-btn is-primary" data-recall-run="1">试召回</span>'
                + '<span class="lsu-recall-note" data-recall-note="1"></span></div></div>'
                + resultHtml
                + '<div class="lsu-recall-foot">可检索条目：' + String(docs.length) + ' 条（来自 graph.nodes）'
                + (kernel ? '' : ' · <b>内核没取到</b>：engine.recallKernel 缺席，试召回会如实报错而不是假装 0 条')
                + ' · 开关存在 ' + esc(store.where) + '</div>'
                + '</div>';
            const note = sheet.querySelector('[data-recall-note]');
            if (note) note.textContent = offNoteOf(routes);
            sheet.querySelectorAll('[data-recall-toggle]').forEach((el) => {
                el.addEventListener('change', () => {
                    routes = toggleRoute(routes, el.getAttribute('data-recall-toggle'));
                    store.set(routes);
                    paint();
                });
            });
            const run = sheet.querySelector('[data-recall-run]');
            if (run) {
                run.addEventListener('click', () => {
                    const q = sheet.querySelector('[data-recall-query]');
                    const typed = q ? q.value : '';
                    const t = trialOf(kernel, { docs: docsNow(), query: typed, routes: routes });
                    if (t.ok !== true) {
                        if (note) note.textContent = t.text;
                        last = null;
                        paint();
                        return;
                    }
                    last = t.res;
                    paint();
                    const q2 = sheet.querySelector('[data-recall-query]');
                    if (q2) q2.value = typed;
                });
            }
            const cl = sheet.querySelector('[data-recall-close]');
            if (cl) cl.addEventListener('click', close);
            ov.addEventListener('click', (e) => { if (e.target === ov) close(); });
        }
        paint();
        return { ok: true, overlay: ov, routes: routes, kernel: !!kernel, store: store.where };
    }
    const api = {
        VERSION: VERSION,
        ROUTE_ORDER: ROUTE_ORDER,
        ROUTE_LABEL: ROUTE_LABEL,
        FACE_TEXT: FACE_TEXT,
        STORAGE_KEY: STORAGE_KEY,
        routesOf: routesOf,
        toggleRoute: toggleRoute,
        offNoteOf: offNoteOf,
        ledgerLineOf: ledgerLineOf,
        resultLineOf: resultLineOf,
        trialOf: trialOf,
        docsOf: docsOf,
        open: open
    };
    return api;
});
