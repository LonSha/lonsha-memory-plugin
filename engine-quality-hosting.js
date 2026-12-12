/* ============================================================
 * engine-quality-hosting.js - [v3.490.0 L28-A1/A5/A6/A13/A14] 质量三内核的宿主接线
 * ------------------------------------------------------------
 * 【为何单开一个模块，而不是留在 index.js 里】
 *   本批接线首批是内联写进入口的（127 行），当场被两道门禁拍红：
 *     · l22_o1_index_split  P6/P7：index.js 必须 <= 天花板且严格小于拆前 13546 行；
 *     · l23_o1_index_layer_blocker A2：天花板 === 实测行数（ratchet，涨一行即红）。
 *   两门合起来只允许一条路：实现进模块，入口只留委托桩。这与同批 A3 的
 *   _planInjectionSegments 归位（engine-injection-pipeline.js）是同一形态，不是为让门变绿
 *   而拆 —— 入口的职责本来就是装配，业务逻辑不该住在那里。
 *
 * 【做三件事，不做第四件】
 *   1. 立真源：把内核与页面之间缺的字段写进引擎实例；
 *   2. 做投影：MemoryGraph（nodes/edges 都是 Map）-> 普通数组，只此一处发生；
 *   3. 给别名：七个只读 getter，键名就是玩家页的契约（stateOf -> p.engine[key]）。
 *   不做的是重算内核判定：度/分量/热度分桶仍由 graph-view-model.js 算，
 *   金标四态仍由 recall-gold-bench.js 判，回归四档仍由 perf-regression-gate.js 判。
 *
 * 【纪律】
 *   · 模块不在装载面时如实报 absent 并说明原因，不留看起来成功了的同形兜底；
 *   · 缺量记 null 不记 0（0ms 会让回归门判成变快了）；
 *   · 抛错的探针进 skipped，不伪造读数。
 * ============================================================ */
(function (root, factory) {
    if (typeof define === 'function' && define.amd) define([], factory);
    else if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaEngineQualityHosting = factory();
}(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const VERSION = '1.0.0';

    /* 与宿主同名同义的两个取数口：入口把真实现注入进来，模块自身留最保守的本地实现。
     *   模块缺席时宿主不会走到这里；它只在内核缺席时如实报 absent。 */
    let _moduleLib = function (getter) {
        try {
            const v = getter();
            return v === undefined || v === null ? null : v;
        } catch (_) { return null; }
    };
    let errLog = function () {};

    function bindDeps(deps) {
        if (!deps || typeof deps !== 'object') return;
        if (typeof deps.moduleLib === 'function') _moduleLib = deps.moduleLib;
        if (typeof deps.errLog === 'function') errLog = deps.errLog;
    }

    /* 方法体逐字节取自 index.js（搬迁脚本按花括号配平抽取，不手抄）：
     *   搬完入口仍留同名委托桩，故 this 语义不变 —— 它们本来就只读写 engine 自己的字段。 */
    // 归因和贡献必须来自同一次运行，失败时保留原始四态和原因。
    function diagnose(host, id, op) {
        try {
            const bench = _moduleLib(() => window.LonShaRecallGoldBench, 'recall-gold-bench.js');
            if (!bench || typeof bench[op] !== 'function') return { face: 'absent', why: 'bench-absent' };
            const cached = host._recallGoldResult;
            const result = cached && cached.face === 'ok' ? cached : _ops.recallGoldRun.call(host);
            const cases = result.cases || [];
            if (result.face !== 'ok') return { face: result.face, why: result.why || cases[0]?.reason || 'no-cases' };
            const matches = id == null ? cases.filter(c => c.face === 'ok').slice(0, 1)
                : cases.filter(c => c.caseId === String(id));
            if (!matches.length) return { face: 'empty', why: 'case-not-found' };
            if (matches.length > 1) return { face: 'error', why: 'ambiguous-case-id' };
            return bench[op](matches[0]);
        } catch (e) {
            errLog(e, 'recallGold.' + op);
            return { face: 'error', why: String(e.message || e) };
        }
    }

    const _ops = {
        recallGoldRun(extraCases) {
            try {
                const B = _moduleLib(() => (typeof window !== "undefined" ? window.LonShaRecallGoldBench : null), "recall-gold-bench.js");
                if (!B || typeof B.run !== "function") {
                    this._recallGoldResult = { face: "absent", why: "recall-gold-bench.js 未进装载面" };
                    return this._recallGoldResult;
                }
                const list = Array.isArray(extraCases) && extraCases.length
                    ? extraCases : (Array.isArray(this._recallGoldCases) ? this._recallGoldCases : []);
                /* 内核缺席 / 空集都由内核自己出 face（absent / empty），这里不预判 ——
                 *   预判一次就是第二套口径。唯一由宿主给的是 kernel：召回内核挂在 engine 上。 */
                const r = B.run(list, { kernel: this.recallKernel || null });
                this._recallGoldResult = r;
                return r;
            } catch (e) { errLog(e, "recallGoldRun"); this._recallGoldResult = { face: "error", why: String((e && e.message) || e) }; return this._recallGoldResult; }

        },
        recallGoldRegister(cases) {
            try {
                const list = Array.isArray(cases) ? cases : [];
                this._recallGoldCases = list.filter((c) => c && typeof c === "object" && !Array.isArray(c)).map((c) => {
                    const o = { id: String(c.id ?? ""), query: String(c.query || "") };
                    if (Array.isArray(c.docs)) o.docs = c.docs;
                    if (Array.isArray(c.expect)) o.expect = c.expect;
                    if (Array.isArray(c.forbid)) o.forbid = c.forbid;
                    if (Number(c.k) > 0) o.k = Number(c.k);
                    if (c.routes && typeof c.routes === "object") o.routes = c.routes;
                    return o;
                });
                this._recallGoldResult = null;
                return { ok: true, count: this._recallGoldCases.length };
            } catch (e) { errLog(e, "recallGoldRegister"); return { ok: false, error: String((e && e.message) || e) }; }

        },
        recallGoldAttribute(caseId) { return diagnose(this, caseId, 'attribute'); },
        recallGoldExplain(caseId) { return diagnose(this, caseId, 'explain'); },
        /* A16 参数 A/B：同语料两套参数逐指标比胜负，语料不同判 incomparable。 */
        recallGoldCompare(a, b) {
            try {
                const B = _moduleLib(() => (typeof window !== "undefined" ? window.LonShaRecallGoldBench : null), "recall-gold-bench.js");
                if (!B || typeof B.compare !== "function") {
                    return { face: "absent", why: "recall-gold-bench.js 未进装载面" };
                }
                // 评测读数不是原始文档，不能拿它当下一轮的输入。
                const list = Array.isArray(this._recallGoldCases) ? this._recallGoldCases : [];
                if (!list.length) return { face: "empty", why: "no-cases" };
                return B.compare(a, b, list, { kernel: this.recallKernel || null });
            } catch (e) { errLog(e, "recallGoldCompare"); return { face: "error", why: String((e && e.message) || e) }; }
        },
        perfMeasure(probes, opts) {
            try {
                const P = _moduleLib(() => (typeof window !== "undefined" ? window.LonShaPerfRegressionGate : null), "perf-regression-gate.js");
                if (!P || typeof P.measure !== "function") {
                    return { readings: null, why: "perf-regression-gate.js 未进装载面" };
                }
                const r = P.measure(probes || {}, opts || {});
                this._perfReadings = r.readings;
                return r;
            } catch (e) { errLog(e, "perfMeasure"); return { readings: null, why: String((e && e.message) || e) }; }

        },
        perfVerdict(opts) {
            try {
                const P = _moduleLib(() => (typeof window !== "undefined" ? window.LonShaPerfRegressionGate : null), "perf-regression-gate.js");
                if (!P || typeof P.verdict !== "function") return { face: "absent", why: "perf-regression-gate.js 未进装载面" };
                /* 基线缺项由内核判 unmeasured（且 summary.pass 为 false）—— 宿主不补 0、不跳过，
                 *   「没量过」绝不能算通过。 */
                return P.verdict(this._perfReadings || {}, this._perfBaseline || {}, opts || { factor: 1.5 });
            } catch (e) { errLog(e, "perfVerdict"); return { face: "error", why: String((e && e.message) || e) }; }

        },
        _graphViewSnapshot() {
            try {
                const g = this.graph;
                if (!g || !g.nodes || typeof g.nodes.values !== 'function') return null;
                const nodes = Array.from(g.nodes.values()).map((n) => ({
                    id: String((n && n.id) || ''),
                    label: String((n && (n.name || n.label)) || (n && n.id) || ''),
                    /* heat 只有图谱节点自己带过这个字段时才给；不给就是 undefined，
                     *   由 T2 页如实报「没有任何节点带热度读数」而不是画成一桶。 */
                    heat: (n && typeof n.heat === 'number') ? n.heat
                        : ((n && typeof n.weight === 'number') ? n.weight : undefined),
                    weight: (n && typeof n.weight === 'number') ? n.weight : undefined,
                }));
                const edges = Array.from(g.edges.values()).map((e) => ({
                    /* MemoryGraph 的边用 from/to（不是 source/target）。内核其实两种都收
                     *   （adjacency 里写的是 `e.source !== undefined ? e.source : e.from`），
                     *   所以这里的映射**不是**为了避免假悬挂边 —— 本档真跑实测：把 from/to 原样
                     *   透传进去，边数与度数一样算得对。映射的理由是**契约单一**：页面与其他
                     *   消费方只认 source/target，不必知道底层图用的是 from/to。
                     *   （这条注释在首版写成了「不映射会判出假悬挂边」，是拍脑袋的判断，
                     *    真跑一次就推翻了 —— 留痕在此，免得下一个人照抄那个错理由。） */
                    source: String((e && (e.from !== undefined ? e.from : e.source)) || ''),
                    target: String((e && (e.to !== undefined ? e.to : e.target)) || ''),
                    weight: Number(e && e.weight) || 1,
                    label: String((e && e.label) || ''),
                    /* 已闭环的边（validTo 非空 / active false）不是当前关系，投影时如实带上
                     *   标记但不筛掉：筛掉会让「关系结束了」与「关系没存在过」同形。 */
                    active: !(e && (e.active === false || (e.validTo !== null && e.validTo !== undefined))),
                }));
                const stamp = nodes.length + ':' + edges.length;
                if (this._graphView && this._graphViewStamp === stamp) return this._graphView;
                this._graphView = { nodes: nodes, edges: edges };
                this._graphViewStamp = stamp;
                return this._graphView;
            } catch (e) { errLog(e, '_graphViewSnapshot'); return null; }

        }
    };

    /* 对外：每个方法都接受 (engine, ...args) —— engine 缺省用 this（与同批其它模块同形）。
     *   入口的委托桩写 M.recallGoldRun(this, extraCases)，所以 target 恒为引擎实例。 */
    const exportsObj = { VERSION: VERSION, bindDeps: bindDeps };
    Object.keys(_ops).forEach(function (name) {
        exportsObj[name] = function (engine) {
            const target = engine || this;
            const args = Array.prototype.slice.call(arguments, 1);
            return _ops[name].apply(target, args);
        };
    });
    return exportsObj;
}));
