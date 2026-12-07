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
        }
    };

    function list_of() { return Object.keys(PAGES).map((k) => PAGES[k]); }

    return { VERSION: VERSION, BATCH: BATCH, PAGES: PAGES, pages: list_of, STATE_TEXT: STATE_TEXT, STATE_COLOR: STATE_COLOR };
});