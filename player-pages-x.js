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
        if (env?.project) return env.project(key);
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
        },
        /* ---- X11 来源可信度：来源徽标 + 按可信度过滤 + 证伪留痕（内核：source-credibility.js） ---- */
        'X11': {
            id: 'X11',
            title: '来源可信度',
            plan: 'L27-X11',
            engine: { global: 'LonShaSourceCredibility', file: 'source-credibility.js' },
            read(env) {
                const kit = env.kit;
                const txt = kit.asText, list = kit.asList, pick = kit.pick;
                const m = env.mod(this.engine.global);
                if (!m || typeof m.filter !== 'function') {
                    return kit.blank('absent', this.title,
                        'source-credibility.js 没进装载面：来源可信度没有可算的真源。');
                }
                const raw = list(pick(stateOf(env, 'records'),
                    (env.plugin && env.plugin.engine && env.plugin.engine.graph && env.plugin.engine.graph.nodes) || []));
                if (!raw.length) {
                    return kit.blank('empty', this.title,
                        '内核在（source-credibility.js），但这个聊天还没有条目可标来源（是「还没有」，不是「坏了」）。');
                }
                /* 把页面写下的调整叠到引擎记录上：id -> {source, credibility, refuted, audit}。 */
                const S = (env && typeof env.mod === 'function') ? env.mod('LonShaPlayerFacesStore') : null;
                const save = (S && typeof S.read === 'function' && env.plugin) ? S.read(env.plugin, 'X11') : null;
                const overrides = (save && save.overrides && typeof save.overrides === 'object') ? save.overrides : {};
                const all = m.normalizeList(raw).map(function(r) {
                    const o = (r.id && overrides[r.id]) ? overrides[r.id] : null;
                    if (!o) return r;
                    const merged = Object.assign({}, r, { source: m.dimOf(o.source || r.source), credibility: (o.credibility == null ? r.credibility : o.credibility), refuted: o.refuted === true });
                    merged.audit = r.audit.concat(Array.isArray(o.audit) ? o.audit : []);
                    return merged;
                });
                const sum = m.summary(all);
                const first = m.filter(all, { onlyFirsthand: true });
                const rows = all.map(function(r, i) {
                    return {
                        n: i + 1, id: r.id, src: m.labelOf(r.source), cred: String(r.credibility),
                        tag: r.refuted ? '已证伪（不进默认召回）' : (m.recalledByDefault(r) ? '默认召回' : '不进默认召回'),
                        text: txt(r.text).slice(0, 40)
                    };
                });
                const audits = [];
                all.forEach(function(r) { (r.audit || []).forEach(function(a) { audits.push({ rec: r.id, kind: String(a.kind), before: String(a.before), after: String(a.after), why: txt(a.why) }); }); });
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '总条数', value: String(sum.total) },
                        { label: '亲历', value: String(sum.firsthand) },
                        { label: '平均可信度', value: String(sum.avg) },
                        { label: '已证伪', value: String(sum.refuted) }
                    ],
                    sections: [
                        {
                            kind: 'table', title: '条目与来源徽标',
                            columns: [{ key: 'n', label: '#' }, { key: 'id', label: 'id' }, { key: 'src', label: '来源' }, { key: 'cred', label: '可信度' }, { key: 'tag', label: '召回' }, { key: 'text', label: '摘要' }],
                            rows: rows, emptyText: '没有条目。'
                        },
                        {
                            kind: 'table', title: '「仅亲历」过滤后（转述 / 推测 / 传闻 / 未标注必须都不在）',
                            columns: [{ key: 'n', label: '#' }, { key: 'id', label: 'id' }, { key: 'src', label: '来源' }, { key: 'cred', label: '可信度' }],
                            rows: first.map(function(r, i) { return { n: i + 1, id: r.id, src: m.labelOf(r.source), cred: String(r.credibility) }; }),
                            emptyText: '一条亲历都没有（那「仅亲历」视图就该是空的，不许拿别的来源充数）。'
                        },
                        {
                            kind: 'list', title: '调整留痕（谁 / 从多少到多少 / 为什么）',
                            items: audits.map(function(a) { return { text: a.rec + '：' + a.kind + ' ' + a.before + ' -> ' + a.after + (a.why ? ('（' + a.why + '）') : '') }; }),
                            emptyText: '还没有任何调整（都没动过不等于都可信）。'
                        }
                    ],
                    notes: ['标为证伪是硬排除：credibility 归 0 且不再进默认召回，并写进这条聊天。'],
                    actions: [{ act: 'refute', label: '把这条标为证伪', kind: 'text', placeholder: '条目 id' }]
                });
            },
            run(plugin, actId, value) {
                if (actId !== 'refute') return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
                return refuteRecord(plugin, String(value == null ? '' : value).trim());
            }
        }
    };

    /** X11：把一条记录标为证伪（内核 adjust + 写 overrides），返回 persisted。 */
    function refuteRecord(plugin, id) {
        const S = storeOf();
        const C = (root && root.LonShaSourceCredibility) ? root.LonShaSourceCredibility : null;
        if (!S || typeof S.write !== 'function') return Promise.resolve({ ok: false, persisted: false, reason: 'store-absent' });
        if (!C || typeof C.adjust !== 'function') return Promise.resolve({ ok: false, persisted: false, reason: 'kernel-absent' });
        if (!id) return Promise.resolve({ ok: false, persisted: false, reason: 'empty-id' });
        const rec = { id: id, source: 'relayed' };
        const r = C.adjust(rec, { kind: 'refute', by: '玩家', why: '页面标注' });
        if (!r.ok) return Promise.resolve({ ok: false, persisted: false, reason: r.reason });
        const prev = S.read(plugin, 'X11');
        const overrides = Object.assign({}, (prev && prev.overrides) || {});
        const p = overrides[id] || {};
        overrides[id] = { source: p.source || rec.source, credibility: r.record.credibility, refuted: true, audit: (Array.isArray(p.audit) ? p.audit : []).concat(r.record.audit.slice(-1)) };
        return S.write(plugin, 'X11', { overrides: overrides });
    }

    function list_of() { return Object.keys(PAGES).map((k) => PAGES[k]); }

    return {
        VERSION: VERSION, BATCH: BATCH, PAGES: PAGES, pages: list_of,
        STATE_TEXT: STATE_TEXT, STATE_COLOR: STATE_COLOR,
        saveQuery: saveQuery, recordHealthBaseline: recordHealthBaseline, refuteRecord: refuteRecord
    };
});