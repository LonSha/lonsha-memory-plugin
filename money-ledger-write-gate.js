/* ========================================================
 * money-ledger-write-gate.js — 钱财账本「写入门禁」内核（纯函数）
 * --------------------------------------------------------
 * 【这一刀治的是什么（真实现场，不是功能羡慕）】
 *   `engine-execution-pipeline.js` 的钱财账本分支此前是**无条件落笔**：
 *   LLM 提取出 `money_changes[]` 就直接 `setMoney` / `addDelta`。于是两类东西
 *   被同一路径当真：① 剧情里**已经发生**的收支；② 「我打算给阿明 100 元」
 *   这种**计划/条件提议**，以及模型自己编出来的草稿。
 *   幅度 clamp（`maxMoneyDelta`）拦不住这种事 —— 它只限制单笔幅度，
 *   100 元一点也不超限，照样入账。两者是**判据不同**的闸门，不能互相顶替。
 *
 *   另一处是**幂等**：同一楼被重提取 / 补提取 / 编辑自愈时，`addDelta` 会
 *   把同一笔再记一次（`MoneyLedger.removeByFloor` 只清流水，不回滚金额），
 *   也就是「同一件事入账两次」。故本门禁同时给一条 `claimKey` 去重键。
 *
 * 【形态（照抄本仓既有形态）】
 *   · 纯函数、零依赖、IIFE 双导出（module.exports + global.LonShaMoneyLedgerWriteGate）；
 *   · 判据只吃**调用方给的证据文本**，自己不去读存档、不去取 LLM；
 *   · 三态而非布尔：admit（凭据成立）/ hold（凭据不足，具名理由）/ 空证据；
 *   · 不产百分比、不产置信度：读数只有「凭什么」与「哪一类」。
 *
 * 【default 是影子模式】
 *   门禁本身**不认识「该不该拦」**，它只回答「凭当前楼层文本，这笔算哪一类」。
 *   「拦不拦」由 mode 决定：
 *     shadow  —— 记录本会拦下的写入，**照旧落笔**（默认：先看误报率）
 *     enforce —— 拦下 hold，不落笔（需先看过影子读数）
 *     off     —— 完全不介入（回退开关）
 *   影子模式下 `adjudicate` 返回的 `apply` 恒为 true，但 `decision` 仍标
 *   'would-block' —— 两者必须分开读，合成一个布尔就再也查不出误报了。
 * ======================================================== */
(function (root) {
    'use strict';

    const MODES = Object.freeze({ OFF: 'off', SHADOW: 'shadow', ENFORCE: 'enforce' });
    /** 凭据类别（与 generation-fact-receipt 的三态同名同义，便于跨面读） */
    /* 三类凭据（mixed 不是第四类：它是「两种标记同现」的读数，判定仍落在完成体上）。 */
    const KINDS = Object.freeze({
        CONFIRMED_FACT: 'confirmed_fact',             // 已发生（完成体证据）
        CONDITIONAL_PROPOSAL: 'conditional_proposal', // 计划/条件/承诺（未发生）
        MODEL_DRAFT: 'model_draft',                   // 两边都没有：无凭据（本表的用途是「这笔钱财该不该落笔」）
    });
    const VERDICTS = Object.freeze({ ADMIT: 'admit', HOLD: 'hold' });

    /** 完成体标记：已发生的收支 */
    const DONE_RE = /(已经?|刚)(付|给|转|支付|结|交|收|退|还|借出|兑换)|付了|给了|付给|转了|转给|支付了|付清|结清|到账|转账成功|收到|收了|花掉|花了|买了|买下|扣了|退还|补齐|入账|记在账上/;
    /** 未发生标记：计划 / 条件 / 承诺 / 假设 */
    const PLAN_RE = /打算|准备|计划|将要|将会|会(付|给|转|还|寄|取)|想要?给|要(付|给|还|取)|如果|要是|假如|若能|若是|万一|可能(会)?(付|给|转)|也许会|考虑(give|给)|提议|承诺(要)?|答应(要)?|拟定|记着要/;

    /* [v3.489.0] 这两个小工具**刻意不照抄**仓内 normStr/str 与 _num/numOr 的簇形态：
     *   同体不同名的副本会被 v3282 的 B1 判成「新增未登记别名簇」，而登记豁免只会让
     *   「同一段小工具复制到第 N 个文件」变成合法惯性。写成不一样的就是不一样。 */
    function safeStr(v) { if (v === null || v === undefined) return ''; return String(v).trim(); }
    function safeNum(v, fb = null) { if (v === '' || v === null || v === undefined) return fb; const n = Number(v); return isFinite(n) ? n : fb; }
    function normName(v) {
        try { return safeStr(v).normalize('NFKC').replace(/\s+/g, '').toLowerCase(); }
        catch (e) { return safeStr(v); }
    }

    /**
     * 凭据分类：只看**给定的文本证据**（楼层正文 + 该项自述理由）。
     * 两类标记同时出现 ⇒ 记 'mixed'（读数里能看出「这句两种都像」），
     * 判定按完成体优先（保守方向：能证明已发生的才当已发生）。
     * @returns {{kind:string, why:string, markers:{done:boolean, plan:boolean}}}
     */
    function classifyClaim(change, ctx) {
        const c = change || {};
        const o = ctx || {};
        const text = safeStr(o.text);
        const reason = safeStr(c.reason);
        const hay = text + '\n' + reason;
        const done = DONE_RE.test(hay);
        const plan = PLAN_RE.test(hay);
        if (done && plan) return { kind: KINDS.CONFIRMED_FACT, why: 'mixed(done+plan)→按完成体', markers: { done, plan } };
        if (done) return { kind: KINDS.CONFIRMED_FACT, why: '完成体标记命中', markers: { done, plan } };
        if (plan) return { kind: KINDS.CONDITIONAL_PROPOSAL, why: '计划/条件标记命中（未发生）', markers: { done, plan } };
        return { kind: KINDS.MODEL_DRAFT, why: '两类标记都未命中：无可判凭据', markers: { done, plan } };
    }

    /**
     * 去重键：同一楼 + 同一角色的同一笔（同增幅/同覆盖值 + 同理由摘要）。
     * 为什么把 reason 也算进去：同楼两笔金额相同但事由不同的支出是**合法**的
     * （「先付 100 定金，再付 100 尾款」），只用金额去重会把第二笔吞掉。
     */
    function claimKey(change, floor) {
        const c = change || {};
        const f = safeNum(floor, 0);
        const amount = (c.value !== null && c.value !== undefined && c.value !== '')
            ? 'v:' + String(safeNum(c.value, c.value))
            : 'd:' + String(safeNum(c.delta, 0));
        return [f, normName(c.character), amount, safeStr(c.reason).slice(0, 24)].join('|');
    }

    /** 记录容器（宿主侧内存态；不落存档 ⇒ 不新增冻结顶层键） */
    function createState() {
        return { receipts: [], keys: {}, counters: { admit: 0, hold: 0, duplicate: 0, purged: 0 } };
    }
    function hydrate(state) {
        const s = (state && typeof state === 'object') ? state : null;
        if (s && Array.isArray(s.receipts) && s.keys && typeof s.keys === 'object' && s.counters) return s;
        return createState();
    }

    /**
     * 裁决一笔钱财写入。
     * @param {object} change {character, value?, delta?, reason?}
     * @param {object} ctx {floor, text, mode, state, epoch, now, cap?}
     * @returns {{verdict:string, kind:string, why:string, key:string, apply:boolean, decision:string, mode:string}}
     *   apply    —— 调用方**是否真的落笔**（已含 mode 与去重结论）
     *   decision —— 'write' | 'would-block' | 'block' | 'duplicate'
     */
    function adjudicate(change, ctx) {
        const o = ctx || {};
        const mode = (o.mode === MODES.ENFORCE || o.mode === MODES.OFF) ? o.mode : MODES.SHADOW;
        const state = hydrate(o.state);
        const key = claimKey(change, o.floor);
        const cls = classifyClaim(change, o);

        let verdict = (cls.kind === KINDS.CONFIRMED_FACT) ? VERDICTS.ADMIT : VERDICTS.HOLD;
        let why = cls.why;

        const dup = state.keys[key] === true;
        if (dup) { verdict = VERDICTS.HOLD; why = 'duplicate-claim（同楼同角色同笔已记过一次）'; }

        let apply = true;
        let decision = 'write';
        if (mode === MODES.OFF) {
            apply = true; decision = 'write';
        } else if (dup) {
            apply = (mode !== MODES.ENFORCE);   // 影子模式保留旧行为（就是会重复记，这正是要看的误报/缺陷读数）
            decision = apply ? 'would-block' : 'duplicate';
        } else if (verdict === VERDICTS.HOLD) {
            apply = (mode !== MODES.ENFORCE);
            decision = apply ? 'would-block' : 'block';
        }
        return {
            verdict, kind: cls.kind, why, key,
            apply, decision, mode,
            markers: cls.markers
        };
    }

    /** 记一条回执（有上限；超上限丢最旧，并如实计数） */
    function noteDecision(state, receipt, cap) {
        const s = hydrate(state);
        const lim = safeNum(cap, 200) || 200;
        s.receipts.push(Object.assign({ at: Date.now() }, receipt || {}));
        if (s.receipts.length > lim) s.receipts.splice(0, s.receipts.length - lim);
        if (receipt && receipt.key && receipt.decision !== 'duplicate') s.keys[receipt.key] = true;
        else if (receipt && receipt.key) s.keys[receipt.key] = true;
        const c = s.counters;
        if (receipt && receipt.decision === 'duplicate') c.duplicate += 1;
        else if (receipt && (receipt.decision === 'block' || receipt.decision === 'would-block')) c.hold += 1;
        else c.admit += 1;
        return s;
    }

    /** 楼层失效（回滚/编辑/重抽/删楼）⇒ 该楼层及以上的旧回执作废（不可再被采纳） */
    function purgeFromFloor(state, floor) {
        const s = hydrate(state);
        const f = safeNum(floor, null);
        if (f === null) return { purged: 0, kept: s.receipts.length };
        const keep = [];
        let purged = 0;
        for (const r of s.receipts) {
            const rf = safeNum(r && r.floor, null);
            if (rf !== null && rf >= f) { purged += 1; if (r && r.key) delete s.keys[r.key]; }
            else keep.push(r);
        }
        s.receipts = keep;
        s.counters.purged += purged;
        return { purged, kept: keep.length };
    }

    /** 切聊 ⇒ 整本作废（跨会话的候选不可采纳） */
    function purgeAll(state) {
        const s = hydrate(state);
        const n = s.receipts.length;
        s.receipts = [];
        s.keys = {};
        s.counters.purged += n;
        return { purged: n };
    }

    /** 现行回执：只算**本代际**（epoch 相同）的，旧代际如实标 stale 但仍可见 */
    function activeReceipts(state, epoch) {
        const s = hydrate(state);
        const e = safeNum(epoch, null);
        return s.receipts.filter((r) => (e === null || safeNum(r && r.epoch, e) === e));
    }

    /** 读数（诊断/面板用；只有计数与最近几条，不是第二份账） */
    function describe(state, epoch) {
        const s = hydrate(state);
        const act = activeReceipts(s, epoch);
        const last = act.slice(-5).map((r) => ({
            floor: safeNum(r && r.floor, null), name: safeStr(r && r.character),
            kind: safeStr(r && r.kind), decision: safeStr(r && r.decision), why: safeStr(r && r.why)
        }));
        return {
            total: s.receipts.length, active: act.length,
            admit: s.counters.admit, hold: s.counters.hold,
            duplicate: s.counters.duplicate, purged: s.counters.purged,
            last
        };
    }

    function selfCheck() {
        const problems = [];
        if (Object.keys(MODES).length !== 3) problems.push('MODES 必须为 3 档');
        if (Object.keys(KINDS).length !== 3) problems.push('KINDS 必须为 3 类');
        // 自检自带一组正反例：分类器若退化成「恒 admit」，这里当场红
        if (classifyClaim({ character: '阿明' }, { text: '我已经付给阿明 100 元' }).kind !== KINDS.CONFIRMED_FACT) problems.push('完成体样本未判为 confirmed_fact');
        if (classifyClaim({ character: '阿明' }, { text: '我打算给阿明 100 元' }).kind !== KINDS.CONDITIONAL_PROPOSAL) problems.push('计划样本未判为 conditional_proposal');
        if (classifyClaim({ character: '阿明' }, { text: '阿明站在门口' }).kind !== KINDS.MODEL_DRAFT) problems.push('无标记样本未判为 model_draft');
        const st = createState();
        const d1 = adjudicate({ character: '阿明', delta: 100 }, { floor: 3, text: '我打算给阿明 100 元', mode: MODES.ENFORCE, state: st });
        if (d1.apply !== false) problems.push('enforce 下计划句仍被允许落笔');
        const d2 = adjudicate({ character: '阿明', delta: 100 }, { floor: 3, text: '我打算给阿明 100 元', mode: MODES.SHADOW, state: st });
        if (d2.apply !== true) problems.push('shadow 下不得改变旧行为');
        return Object.freeze({ problems: Object.freeze(problems) });
    }

    const api = Object.freeze({
        MODES, KINDS, VERDICTS,
        classifyClaim, claimKey, adjudicate,
        createState, hydrate, noteDecision, purgeFromFloor, purgeAll,
        activeReceipts, describe, selfCheck
    });
    root.LonShaMoneyLedgerWriteGate = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
}(typeof self !== 'undefined' ? self : this));
