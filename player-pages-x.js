/* ============================================================
 * player-pages-x.js — [L27 拓展线 X] 玩家面：X15 记忆体检首页
 * ------------------------------------------------------------
 * X 线的立项口径是「内核 + 面 + 持久化」三件成对。本文件只交付**面**这一件，
 *   并对另外两件如实标注现状：
 *     · 内核：已有且为真源 —— `memory-health-board.js` 的 `board()` / `tiles()`
 *       （四态 `broken / growing / anomaly / unknown / ok`，损坏优先于增长，
 *        没有基线一律判 unknown 而不是 ok）。本页不重算任何判定，只做映射。
 *     · 持久化：基线（`baseline.count/at`）与按天历史点本页**只读**；
 *       写入口（「建立基线」动作）尚未接线，故页脚写明「本页只读」。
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
                const baseline = pick(stateOf(env, 'healthBaseline'), null);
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
                    notes: ['本页只读：基线（建立 / 按天历史）的**写入口尚未接线**，故 X15 只到「面」这一件；内核是真源（memory-health-board.js），持久化待接。']
                });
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
                const saved = list(pick(stateOf(env, 'savedQueries'), []));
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
                            emptyText: '还没有存下的问法（存入口在宿主，本页只读）。'
                        }
                    ],
                    notes: ['本页只读：把这一问「存成我的问法」走宿主既有的保存查询通道，属下一刀。']
                });
            }
        }
    };

    function list_of() { return Object.keys(PAGES).map((k) => PAGES[k]); }

    return { VERSION: VERSION, BATCH: BATCH, PAGES: PAGES, pages: list_of, STATE_TEXT: STATE_TEXT, STATE_COLOR: STATE_COLOR };
});