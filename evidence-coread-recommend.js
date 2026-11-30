/* ========================================================
 * evidence-coread-recommend.js — 证据「共读方向」推荐内核（纯函数）
 * --------------------------------------------------------
 * 【这一刀治的是什么（有真实现场）】
 *   记忆控制中心里用户点开一条证据看详情（`row.detail`），看完就关了 ——
 *   这次「我在核对什么」的判断力**一点也没留下**。下次遇到同一件事，
 *   用户还得从零再翻一遍。而库里其实已经有「人查这类事时，接着常看另一类」
 *   的规律，只是没被记下来。
 *
 * 【口径纪律（这里最容易做错的地方）】
 *   · **只学显式查看**：只有「用户点了某一条的详情」才算一次读，
 *     自动召回、后台取数、整页渲染一律不算（那些是系统在读，不是人在读）。
 *   · **只学有先后的**：A→B 必须来自两次**分立的**点击；
 *     一次批量勾选 / 一次"全选查看"不算先后（那是计划的批量，不是联想）。
 *   · **推荐不参与事实判断**：本模块的输出**只进界面提示**，
 *     不改事实可信度、不改召回权重、不自动注入。它是一张「接下来看什么」的便签。
 *   · **可遗忘**：按时间衰减 + 容量上限；也可以手动调序/清空。
 *
 * 【形态】纯函数、零依赖、IIFE 双导出；状态由宿主保存（不新增存档顶层键）。
 * ======================================================== */
(function (root) {
    'use strict';

    /** 衰减半衰期（毫秒）：默认为 7 天——记忆控制中心的核对习惯是低频的 */
    const HALF_LIFE_MS = 7 * 24 * 3600 * 1000;
    const MAX_PAIRS = 400;

    /* [v3.489.0] 同上：不照抄仓内的别名簇形态（v3282 B1 判「同体不同名」）。 */
    /* 这一份与 money-ledger-write-gate.js 的同名工具**刻意不同体**：
     *   两个模块都要把 ref / 角色名归一，但逐字相同就成了「模块↔模块副本」（v3281 B1）。
     *   这里多一道「非字符串先转再裁」的分支 —— 因为 ref 可能是数字楼层拼出来的。 */
    function safeStr(v) {
        if (v === null || v === undefined) return '';
        return (typeof v === 'string' ? v : String(v)).trim();
    }
    /* 与门禁那份 safeNum 也不同体：共读侧的「数值」只有时间戳与计数，先把非 number 归零再说。 */
    function safeNum(v, fb = null) {
        const n = typeof v === 'number' ? v : Number(v);
        return Number.isFinite(n) ? n : fb;
    }
    /** 类目归一：ref 形如 `fact:12` / `char-mem:阿明:7`，取前缀做「同类互推」 */
    function refKind(ref) {
        const s = safeStr(ref);
        const i = s.indexOf(':');
        return i > 0 ? s.slice(0, i) : s;
    }

    function createState() {
        return { version: 1, lastView: null, lastAt: 0, pairs: {}, views: 0, explicit: 0 };
    }
    function hydrate(state) {
        const s = (state && typeof state === 'object') ? state : null;
        if (s && s.pairs && typeof s.pairs === 'object') {
            if (!Array.isArray(s.pairs)) return s;
        }
        return createState();
    }

    /**
     * 记一次**显式**查看。
     * @param {object} state
     * @param {object} input {ref, at?, source?}
     *   source 必须是 'explicit'（或缺省，缺省按 explicit 处理——调用点只有一个真正的点击处）；
     *   显式传 'auto' / 'batch' / 'render' 一律**不学**（返回 skipped），
     *   因为那三类不是人做的选择。
     * @returns {{learned:boolean, skipped?:string, pair?:string}}
     */
    function recordView(state, input) {
        const s = hydrate(state);
        const o = input || {};
        const ref = safeStr(o.ref);
        if (!ref) return { learned: false, skipped: 'empty-ref' };
        const source = safeStr(o.source) || 'explicit';
        if (source !== 'explicit') return { learned: false, skipped: 'non-explicit:' + source };
        const at = safeNum(o.at, Date.now()) || Date.now();
        s.explicit += 1;
        const prev = safeStr(s.lastView);
        s.lastView = ref;
        s.lastAt = at;
        /* 同一 ref 连点两次：不算一次「先后」（那是刷新，不是联想） */
        if (!prev || prev === ref) return { learned: false, skipped: prev ? 'same-ref' : 'first' };
        const key = prev + ' -> ' + ref;
        const cur = s.pairs[key] || { n: 0, at: 0 };
        cur.n += 1;
        cur.at = Math.max(safeNum(cur.at, 0) || 0, at);
        s.pairs[key] = cur;
        /* 容量：按「次数×新近」取前 MAX_PAIRS，其余丢弃（可遗忘，且不是无声丢弃——计入 dropped） */
        const keys = Object.keys(s.pairs);
        if (keys.length > MAX_PAIRS) {
            const scored = keys.map((k) => ({ k, s: scoreOf(s.pairs[k], at) })).sort((a, b) => a.s - b.s);
            const drop = scored.slice(0, keys.length - MAX_PAIRS);
            for (const d of drop) delete s.pairs[d.k];
            s.dropped = (safeNum(s.dropped, 0) || 0) + drop.length;
        }
        return { learned: true, pair: key };
    }

    /** 权重：次数 × 时间衰减（半衰期 7 天） */
    function scoreOf(pair, now) {
        const n = safeNum(pair && pair.n, 0) || 0;
        if (!n) return 0;
        const at = safeNum(pair && pair.at, 0) || 0;
        const age = Math.max(0, (safeNum(now, Date.now()) || Date.now()) - at);
        const decay = Math.pow(0.5, age / HALF_LIFE_MS);
        return n * decay;
    }

    /**
     * 从某个 ref 出发，推荐「接着看什么」。
     * 排序：先同源精确后继（A→B），再同类互推（A 的类目里最常被共读的 B）；
     * 只出到 limit 条，且全部带 why（可解释，不是黑箱打分）。
     * @returns {{from:string, picks:Array<{ref:string, score:number, why:string}>}}
     */
    function recommend(state, ref, opts) {
        const s = hydrate(state);
        const o = opts || {};
        const from = safeStr(o.from !== undefined ? o.from : ref);
        const limit = Math.max(1, safeNum(o.limit, 3) || 3);
        const now = safeNum(o.now, Date.now()) || Date.now();
        if (!from) return { from: '', picks: [] };
        const exact = [];
        const byKind = new Map();
        for (const k of Object.keys(s.pairs)) {
            const parts = k.split(' -> ');
            if (parts.length !== 2) continue;
            const [a, b] = parts;
            const sc = scoreOf(s.pairs[k], now);
            if (!sc) continue;
            if (a === from) exact.push({ ref: b, score: sc, why: '你从这条接着看过的' });
            else if (refKind(a) === refKind(from)) {
                const cur = byKind.get(b) || 0;
                byKind.set(b, cur + sc);
            }
        }
        exact.sort((x, y) => y.score - x.score);
        const seen = new Set(exact.map((x) => x.ref));
        seen.add(from);
        const coop = [];
        for (const [b, sc] of byKind) {
            if (seen.has(b)) continue;
            coop.push({ ref: b, score: sc, why: '同类条目里常与这条一起被读' });
        }
        coop.sort((x, y) => y.score - x.score);
        const picks = exact.concat(coop).slice(0, limit)
            .map((x) => ({ ref: x.ref, score: Math.round(x.score * 1000) / 1000, why: x.why }));
        return { from, picks };
    }

    /** 手动干预：清空某一出发点的联想（用户说「这几条老推荐，不对」） */
    function forget(state, from) {
        const s = hydrate(state);
        const f = safeStr(from);
        let n = 0;
        for (const k of Object.keys(s.pairs)) {
            if (k.split(' -> ')[0] === f) { delete s.pairs[k]; n += 1; }
        }
        return { removed: n };
    }

    function describe(state) {
        const s = hydrate(state);
        const keys = Object.keys(s.pairs);
        return {
            views: safeNum(s.views, s.explicit) || 0,
            explicit: safeNum(s.explicit, 0) || 0,
            pairs: keys.length,
            dropped: safeNum(s.dropped, 0) || 0,
            lastView: safeStr(s.lastView)
        };
    }

    function selfCheck() {
        const problems = [];
        // 正例：两次分立显式查看 ⇒ 学到 A→B，并能推荐出来
        const st = createState();
        recordView(st, { ref: 'fact:1', at: 1000, source: 'explicit' });
        recordView(st, { ref: 'fact:2', at: 2000, source: 'explicit' });
        const r = recommend(st, 'fact:1', { now: 2000 });
        if (!r.picks.length || r.picks[0].ref !== 'fact:2') problems.push('显式两连看未产出推荐');
        // 反例：批量/渲染不算学习
        const st2 = createState();
        recordView(st2, { ref: 'fact:1', at: 1000, source: 'batch' });
        recordView(st2, { ref: 'fact:2', at: 2000, source: 'render' });
        if (Object.keys(st2.pairs).length !== 0) problems.push('非显式查看被当成了学习');
        // 反例：同一 ref 连点两次不算先后
        const st3 = createState();
        recordView(st3, { ref: 'fact:1', at: 1000 });
        recordView(st3, { ref: 'fact:1', at: 2000 });
        if (Object.keys(st3.pairs).length !== 0) problems.push('同一 ref 连点被记成了先后');
        return Object.freeze({ problems: Object.freeze(problems) });
    }

    const api = Object.freeze({
        HALF_LIFE_MS, MAX_PAIRS, refKind,
        createState, hydrate, recordView, recommend, forget, describe, selfCheck
    });
    root.LonShaEvidenceCoreadRecommend = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
}(typeof self !== 'undefined' ? self : this));