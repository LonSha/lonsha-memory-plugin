/* ============================================================
 * player-pages-x.js — [L27 拓展线 X] 玩家面：X15 记忆体检首页
 * ------------------------------------------------------------
 * X 线的立项口径是「内核 + 面 + 持久化」三件成对。本文件只交付**面**这一件，
 *   并对另外两件如实标注现状：
 *     · 内核：已有且为真源 —— `memory-health-board.js` 的 `board()` / `tiles()`
 *       （四态 `broken / growing / anomaly / unknown / ok`，损坏优先于增长，
 *        没有基线一律判 unknown 而不是 ok）。本页不重算任何判定，只做映射。
 *     · 持久化：写入口已在 `player-faces-store.js`（X 线共用；走 extensions.lonshaPlayerFacesState
 *       随聊天落盘，`writeAndRecord` 一条即落盘并回报 persisted），本文件只把它包成
 *       `recordHealthBaseline()` / `saveQuery()` 两个**具名动作**，页面上的按钮属下一刀。
 *   * 因此本项**不算 X15 交付完成**：登记表里登记的是「本页已交付」，
 *      而不是「X15 已立项通过」。这一点必须让读台账的人看得见。
 * ============================================================ */
(function (root, factory) {
    const api = factory(root);
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (typeof window !== 'undefined') window.LonShaPlayerPagesX = api;
    if (typeof globalThis !== 'undefined') globalThis.LonShaPlayerPagesX = api;
})(typeof window !== 'undefined' ? window : globalThis, function (root) {
    'use strict';
    const VERSION = '1.0.0';
    const BATCH = 'X';

    const STATE_TEXT = Object.freeze({
        broken: '有损坏 / 悬空（先处理它，别的读数都不算数）',
        growing: '增长过快（超过基线阈值）',
        anomaly: '条数比基线还少（先确认是不是被批量删过）',
        unknown: '没有基线：没量过不等于健康',
        ok: '暂无异常'
    });
    const STATE_COLOR = Object.freeze({
        broken: '红',
        anomaly: '红',
        growing: '黄',
        unknown: '黄',
        ok: '绿'
    });

    function stateOf(env, key) {
        const p = env && env.plugin ? env.plugin : null;
        if (!p) return null;
        if (p.engine && p.engine[key] !== undefined) return p.engine[key];
        if (p.extensionSettings && p.extensionSettings[key] !== undefined) return p.extensionSettings[key];
        return null;
    }

    /* X 线共用的写入口（真源在 player-faces-store.js；这里只做字面量取，别的地方不许再抄一份状态形状）。 */
    const storeOf = () => (root && root.LonShaPlayerFacesStore) ? root.LonShaPlayerFacesStore : null;
    /**
     * X15：把一次体检结果记成基线（`{count, at}`）。
     *   为什么必须走 store 而不是自己塞 state：写失败要能回 `persisted:false` ——
     *   「记了」与「没记」在页面上必须不同形，否则玩家会以为基线已在、下次体检判绿。
     */
    function recordHealthBaseline(plugin, count, at) {
        const S = storeOf();
        if (!S || typeof S.write !== 'function') return Promise.resolve({ ok: false, persisted: false, reason: 'store-absent' });
        const n = Number(count);
        if (!Number.isFinite(n) || n < 0) return Promise.resolve({ ok: false, persisted: false, reason: 'bad-count' });
        return S.write(plugin, 'X15', { baseline: { count: Math.floor(n), at: Number(at) || Date.now() } });
    }
    /** X8：把一句查询存成「我的问法」（去重靠原文，保留最近 20 条）。 */
    function saveQuery(plugin, text, opts) {
        const S = storeOf();
        if (!S || typeof S.writeAndRecord !== 'function') return Promise.resolve({ ok: false, persisted: false, reason: 'store-absent' });
        const t = String(text == null ? '' : text).trim();
        if (!t) return Promise.resolve({ ok: false, persisted: false, reason: 'empty-query' });
        const o = (opts && typeof opts === 'object') ? opts : {};
        return S.writeAndRecord(plugin, 'X8', 'savedQueries',
            { text: t, label: String(o.label || ('问法 ' + (new Date()).toLocaleDateString())) }, { cap: 20, keyField: 'text' });
    }
    const PAGES = {
        'X15': {
            id: 'X15',
            title: '记忆体检',
            plan: 'L27-X15',
            engine: { global: 'LonShaMemoryHealthBoard', file: 'memory-health-board.js' },
            read(env) {
                const kit = env.kit;
                const txt = kit.asText, list = kit.asList, pick = kit.pick;
                const m = env.mod(this.engine.global);
                if (!m || typeof m.board !== 'function') {
                    return kit.blank('absent', this.title,
                        'memory-health-board.js 没进装载面（或没有 board()）：体检没有可算的真源。');
                }
                /* 三条输入全是宿主侧既有的东西：条目、关系、基线。取不到就给 null，由引擎自己判 unknown。 */
                const records = list(pick(stateOf(env, 'records'), (env.plugin && env.plugin.engine && env.plugin.engine.graph && env.plugin.engine.graph.nodes) || []));
                const relations = list(pick(stateOf(env, 'relations'), []));
                /* 基线**先认落盘那份**（store 的 X15 页）：页面上「记作基线」写的就是它。
                 *   读不到才回落宿主旧键 —— 否则按钮写了、页面还按旧键判「无基线」，等于白写。 */
                const S = (env && typeof env.mod === 'function') ? env.mod('LonShaPlayerFacesStore') : null;
                const persisted = (S && typeof S.read === 'function' && env.plugin) ? S.read(env.plugin, 'X15') : null;
                const baseline = pick(persisted && persisted.baseline, pick(stateOf(env, 'healthBaseline'), null));
                if (!records.length) {
                    return kit.blank('empty', this.title,
                        '体检引擎在（memory-health-board.js），但这个聊天还没有条目可量（是「还没有」，不是「坏了」）。');
                }
                const b = m.board({ records: records, relations: relations, baseline: baseline });
                const rows = list(pick(b.broken, [])).map((r, i) => ({ n: i + 1, id: txt(r.id), why: txt(r.why) }));
                const dang = list(pick(b.dangling, [])).map((r, i) => ({ n: i + 1, from: txt(r.from), to: txt(r.to), why: '指向不存在的条目' }));
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '总条数', value: txt(b.total) },
                        { label: '基线条数', value: b.baseline === null ? '无基线' : txt(b.baseline) },
                        { label: '增长倍数', value: b.growth === null ? '无基线' : txt(b.growth) },
                        { label: '等级', value: txt(pick(STATE_COLOR[b.state], '?')), hint: txt(pick(STATE_TEXT[b.state], '')) }
                    ],
                    sections: [
                        {
                            kind: 'table', title: '损坏条目（引擎逐条点名）',
                            columns: [{ key: 'n', label: '#' }, { key: 'id', label: 'id' }, { key: 'why', label: '原因' }],
                            rows: rows, emptyText: '没有损坏条目（这一项是干净的）。'
                        },
                        {
                            kind: 'table', title: '悬空引用',
                            columns: [{ key: 'n', label: '#' }, { key: 'from', label: '从' }, { key: 'to', label: '指向' }, { key: 'why', label: '问题' }],
                            rows: dang, emptyText: '没有悬空引用（这一项是干净的）。'
                        },
                        {
                            kind: 'list', title: '下一动（引擎给的处理动作）',
                            items: [{ text: txt(pick(b.action, '')) || '（引擎没给动作）' }],
                            emptyText: '引擎没给动作。'
                        }
                    ],
                    notes: ['基线可写：「把当前条数记作基线」走 LonShaPlayerFacesStore（extensions.lonshaPlayerFacesState 随聊天落盘），下次体检按它判增长；按天历史点仍属下一刀。'],
                    /* [L27-X] 可做的动作由**页面自己声明**（入口只照着画）：入口若硬编码页面 id，
                     *   就等于给自己造了第二份真源（本仓治过的「清单漂移」）。 */
                    actions: [{ act: 'recordBaseline', label: '把当前条数记作基线', kind: 'button' }]
                });
            },
            run(plugin, actId, value) {
                if (actId === 'recordBaseline') {
                    const n = Number(value);
                    if (!Number.isFinite(n) || n < 0) return Promise.resolve({ ok: false, persisted: false, reason: 'bad-count' });
                    return recordHealthBaseline(plugin, n);
                }
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        },

        /* ---- X8 查询语法：解析预览 + 语法错误定位（内核：query-syntax.js） ---- */
        'X8': {
            id: 'X8',
            title: '查询语法',
            plan: 'L27-X8',
            engine: { global: 'LonShaQuerySyntax', file: 'query-syntax.js' },
            read(env) {
                const kit = env.kit;
                const txt = kit.asText, list = kit.asList, pick = kit.pick;
                const m = env.mod(this.engine.global);
                if (!m || typeof m.parse !== 'function') {
                    return kit.blank('absent', this.title,
                        'query-syntax.js 没进装载面：查询语法没有可解析的真源。');
                }
                /* 草稿来自两处：宿主给的样本文本，或这条聊天里存着的草稿状态。 */
                const draft = txt(pick((env && env.sampleText), pick(stateOf(env, 'queryDraft'), '')));
                if (!draft.trim()) {
                    return kit.blank('empty', this.title,
                        '解析器在（query-syntax.js），但还没有待解析的查询（是「还没有」，不是「坏了」）。写法示例：角色:小明 时间:上周 来源:亲历');
                }
                const p = m.parse(draft);
                const terms = list(pick(p.terms, [])).map((t, i) => ({
                    n: i + 1, dim: txt(t.dim), raw: txt(t.raw), value: txt(t.value), at: txt(t.at)
                }));
                const errs = list(pick(p.errors, [])).map((e, i) => ({ n: i + 1, at: txt(e.at), why: txt(e.why) }));
                /* 已存问法：**只认落盘那份**（player-faces-store 的 X8 页），读不到才回落宿主旧键。
                 *   为什么不先读 stateOf：宿主那条 `savedQueries` 在存档里并不存在（零写入点），
                 *   先读它会让「没存过」和「存过但没落盘」同形。 */
                const S = (env && typeof env.mod === 'function') ? env.mod('LonShaPlayerFacesStore') : null;
                const persisted = (S && typeof S.read === 'function' && env.plugin) ? S.read(env.plugin, 'X8') : null;
                const saved = list(pick(persisted && persisted.savedQueries, pick(stateOf(env, 'savedQueries'), [])));
                const head = (typeof m.describe === 'function') ? m.describe(p) : '';
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '词项数', value: String(terms.length) },
                        { label: '自由文本', value: p.freeText ? txt(p.freeText) : '（无）' },
                        { label: '解析结果', value: p.ok === true ? '可用' : '写错了' },
                        { label: '已存问法', value: String(saved.length) }
                    ],
                    sections: [
                        { kind: 'list', title: '这一问会被怎么理解', items: [{ text: txt(head) }], emptyText: '解析器没给说明。' },
                        {
                            kind: 'table', title: '词项（维度 / 原文 / 取值 / 位置，位置是 1 基）',
                            columns: [{ key: 'n', label: '#' }, { key: 'dim', label: '维度' }, { key: 'raw', label: '原文' }, { key: 'value', label: '取值' }, { key: 'at', label: '位置' }],
                            rows: terms, emptyText: '没有结构化词项：整句按自然语言查。'
                        },
                        {
                            kind: 'table', title: '语法错误（有几条就列几条，不截断）',
                            columns: [{ key: 'n', label: '#' }, { key: 'at', label: '位置' }, { key: 'why', label: '原因' }],
                            rows: errs, emptyText: '没有语法错误（这一问解析干净）。'
                        },
                        {
                            kind: 'table', title: '我的问法（宿主存的）',
                            columns: [{ key: 'n', label: '#' }, { key: 'label', label: '名称' }, { key: 'q', label: '查询' }],
                            rows: saved.map((q, i) => ({ n: i + 1, label: txt(pick(q.label, q.name)), q: txt(pick(q.query, q.text)) })),
                            emptyText: '还没有存下的问法（是「还没存」，不是「存不进去」）。'
                        }
                    ],
                    notes: ['写入口已接线（LonShaPlayerFacesStore.writeAndRecord -> extensions.lonshaPlayerFacesState 随聊天落盘）：下面那个按钮写的就是这一条。'],
                    actions: [{ act: 'saveQuery', label: '存成我的问法', kind: 'text', placeholder: '角色:小明 时间:上周 来源:亲历' }]
                });
            },
            run(plugin, actId, value) {
                if (actId === 'saveQuery') return saveQuery(plugin, value);
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };

    function list_of() { return Object.keys(PAGES).map((k) => PAGES[k]); }

    return {
        VERSION: VERSION, BATCH: BATCH, PAGES: PAGES, pages: list_of,
        STATE_TEXT: STATE_TEXT, STATE_COLOR: STATE_COLOR,
        saveQuery: saveQuery, recordHealthBaseline: recordHealthBaseline
    };
});