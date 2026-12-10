/* ============================================================
 * injection-cache-ledger.js - [L28-A3/A4] 注入缓存账 + 稳定段单调守卫
 * ------------------------------------------------------------
 * 【为何要有它】
 *   cache-safe-injection-segments.js 已经能算「这一轮稳定段占多少、顺序指纹是什么」，
 *   但它只是**一次性读数**：没人记账，于是「上一轮缓存命中了没有」在文件上根本看不出，
 *   而同类项目（Memory Wizard）主打的就是 prompt cache 命中率。
 *   更糟的是没人守「稳定段不许缩水」：某轮少拼一个稳定块，前缀缓存整段作废，
 *   而读数照样显示 plannable / cacheSafe —— 绿得理直气壮，钱照烧。
 *
 * 【本模块两件事，各自可单测】
 *   1. record(ledger, plan)  -> 追加一轮账：orderHash / 稳定块 id 集合 / 命中与否；
 *      summarize(ledger)     -> 命中数、未命中数、连续未命中长度、首轮 excluded（不算 miss）；
 *   2. guard(prev, next)     -> 单调守卫：上一轮在稳定段里、这一轮不在，且**没有**
 *      retire 理由 => 判 violated 并点名是哪几块；有理由则记 retired。
 *
 * 【三条纪律】
 *   · 首轮没有 prev：face='first'，**不算 miss**（把首轮记成未命中，命中率永远上不去）；
 *   · 稳定块用 id 集合比对，不用顺序指纹单独比对：指纹变了但集合没变（只重排）
 *     与「少了块」是两件事，前者只是没命中最优，后者是真缩水；
 *   · retire 必须带理由字符串，空理由等于没理由（不许用 retire 洗白缩水）。
 *
 * 【不做什么】不取 token 真值、不发请求、不读 DOM：纯函数 + 一个可选持久化出口。
 * ============================================================ */
(function (root, factory) {
    var api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (typeof window !== 'undefined') window.LonShaInjectionCacheLedger = api;
    if (typeof globalThis !== 'undefined') globalThis.LonShaInjectionCacheLedger = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
    'use strict';

    var VERSION = '1.0.0';
    var MAX_ROUNDS = 200;

    function isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
    function asList(v) { return Array.isArray(v) ? v : []; }
    function asText(v) { return v === null || v === undefined ? '' : String(v); }

    /** 从 plan 结果里取稳定块 id 集合（plan = cache-safe 的返回值）。 */
    function stableIdsOf(plan) {
        var segs = asList(plan && plan.segments);
        var out = [];
        for (var i = 0; i < segs.length; i += 1) {
            if (asText(segs[i] && segs[i].kind) !== 'stable') continue;
            asList(segs[i].blocks).forEach(function (b) { out.push(asText(isObj(b) ? b.id : b)); });
        }
        return out.filter(function (x) { return x !== ''; });
    }

    /**
     * record(ledger, plan, opts) -> { ledger, entry, face }
     *   face: 'first'（无上一轮）/ 'hit'（指纹一致）/ 'miss'（指纹变了）/ 'empty'（不可规划）
     *   不可规划（malformed / no_stable）也记账，但不计入命中率分母 —— 那不是「缓存没命中」，
     *   是「这一轮根本没稳定段可缓存」。
     */
    function record(ledger, plan, opts) {
        var L = isObj(ledger) ? ledger : { rounds: [] };
        if (!Array.isArray(L.rounds)) L.rounds = [];
        var readings = isObj(plan && plan.readings) ? plan.readings : {};
        var state = asText(readings.state);
        var ids = stableIdsOf(plan);
        var entry = {
            at: asText(isObj(opts) && opts.at) || '',
            state: state,
            orderHash: asText(readings.orderHash),
            stableIds: ids,
            stableCount: ids.length,
            stableRatio: (readings.stableRatio === null || readings.stableRatio === undefined) ? null : Number(readings.stableRatio),
            cacheSafe: readings.cacheSafe === true
        };
        var prev = L.rounds.length ? L.rounds[L.rounds.length - 1] : null;
        if (state !== 'plannable') entry.face = 'empty';
        else if (!prev) entry.face = 'first';
        else if (!prev.orderHash || !entry.orderHash) entry.face = 'first';
        else entry.face = prev.orderHash === entry.orderHash ? 'hit' : 'miss';
        L.rounds.push(entry);
        if (L.rounds.length > MAX_ROUNDS) L.rounds = L.rounds.slice(-MAX_ROUNDS);
        return { ledger: L, entry: entry, face: entry.face };
    }

    /** summarize(ledger) -> 命中/未命中/连续未命中/首轮数/不可规划数。 */
    function summarize(ledger) {
        var rounds = asList(isObj(ledger) ? ledger.rounds : null);
        var hit = 0, miss = 0, first = 0, empty = 0;
        var streak = 0, maxStreak = 0;
        rounds.forEach(function (r) {
            var f = asText(r && r.face);
            if (f === 'hit') { hit += 1; streak = 0; }
            else if (f === 'miss') { miss += 1; streak += 1; if (streak > maxStreak) maxStreak = streak; }
            else if (f === 'first') { first += 1; streak = 0; }
            else { empty += 1; streak = 0; }
        });
        var denom = hit + miss;
        return {
            rounds: rounds.length, hit: hit, miss: miss, first: first, empty: empty,
            hitRate: denom > 0 ? Math.round((hit / denom) * 10000) / 10000 : null,
            currentMissStreak: streak, maxMissStreak: maxStreak
        };
    }

    /**
     * guard(prevEntry, nextEntry, retires) -> { face, lost:[], retired:[], detail }
     *   retires: [{ id, why }] —— why 为空字符串的条目**不算理由**，该块仍判 lost。
     *   face: 'ok'（没缩水）/ 'violated'（缩水且无理由）/ 'skipped'（任一侧不可规划）
     */
    function guard(prevEntry, nextEntry, retires) {
        var p = isObj(prevEntry) ? prevEntry : null;
        var n = isObj(nextEntry) ? nextEntry : null;
        if (!p || !n || asText(p.state) !== 'plannable' || asText(n.state) !== 'plannable') {
            return { face: 'skipped', lost: [], retired: [], detail: '任一侧不是 plannable，不判缩水' };
        }
        var why = {};
        asList(retires).forEach(function (r) {
            var id = asText(isObj(r) ? r.id : '');
            var w = asText(isObj(r) ? r.why : '');
            if (id && w) why[id] = w;
        });
        var prevIds = asList(p.stableIds).map(asText);
        var nextIds = {};
        asList(n.stableIds).forEach(function (x) { nextIds[asText(x)] = 1; });
        var lost = [], retired = [];
        prevIds.forEach(function (id) {
            if (nextIds[id]) return;
            if (why[id]) retired.push({ id: id, why: why[id] });
            else lost.push(id);
        });
        return {
            face: lost.length ? 'violated' : 'ok',
            lost: lost, retired: retired,
            detail: lost.length ? ('稳定段少了 ' + lost.length + ' 块且没有理由：' + lost.join(',')) : '稳定段未缩水'
        };
    }

    /** 账本自检：首轮不算 miss、缩水必红、有理由放行 —— 判据的正控制。 */
    function cacheLedgerSelfCheck() {
        var bad = [];
        var mk = function (ids, hash) {
            return {
                readings: { state: 'plannable', orderHash: hash, stableRatio: 0.9, cacheSafe: true },
                segments: [{ kind: 'stable', blocks: ids.map(function (i) { return { id: i, text: 't' }; }) }, { kind: 'volatile', blocks: [] }]
            };
        };
        var r1 = record({ rounds: [] }, mk(['a', 'b'], 'h1'));
        if (r1.face !== 'first') bad.push('首轮应为 first');
        var r2 = record(r1.ledger, mk(['a', 'b'], 'h1'));
        if (r2.face !== 'hit') bad.push('同指纹应为 hit');
        var r3 = record(r2.ledger, mk(['a'], 'h2'));
        if (r3.face !== 'miss') bad.push('指纹变化应为 miss');
        var s = summarize(r3.ledger);
        if (s.hit !== 1 || s.miss !== 1 || s.first !== 1) bad.push('汇总计数不符：' + JSON.stringify(s));
        if (s.hitRate !== 0.5) bad.push('命中率应为 0.5，实际 ' + s.hitRate);
        var g1 = guard(r1.entry, r3.entry, []);
        if (g1.face !== 'violated' || g1.lost.indexOf('b') < 0) bad.push('缩水应判 violated 且点名 b');
        var g2 = guard(r1.entry, r3.entry, [{ id: 'b', why: '人物档案已删除' }]);
        if (g2.face !== 'ok' || !g2.retired.length) bad.push('带理由应放行');
        var g3 = guard(r1.entry, r3.entry, [{ id: 'b', why: '' }]);
        if (g3.face !== 'violated') bad.push('空理由不算理由');
        return { ok: bad.length === 0, bad: bad };
    }

    return {
        VERSION: VERSION,
        MAX_ROUNDS: MAX_ROUNDS,
        stableIdsOf: stableIdsOf,
        record: record,
        summarize: summarize,
        guard: guard,
        cacheLedgerSelfCheck: cacheLedgerSelfCheck
    };
});
