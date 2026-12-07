/* ============================================================
 * source-credibility.js — [L27-X11 内核] 记忆条目的来源类型与可信度
 * ------------------------------------------------------------
 * 玩家原话（计划 X11）：「道听途说与亲眼所见在库里同等权重，召回时混在一起」。
 * 本内核只做三件事（纯函数，零依赖）：
 *   1. 给条目判一个**来源类型**（亲历 / 转述 / 推测 / 传闻 / 未标注）与基础可信度；
 *   2. 按来源或可信度**过滤**（「仅亲历」必须真的把转述/传闻剔掉，不是只换个标签）；
 *   3. 接受**后续证据**上调 / 下调可信度，并留下可回看的调整痕迹（谁、何时、为什么）。
 *
 * 三条纪律：
 *   · 「未标注」不等于「亲历」：没来源就按未标注的低分算，不许默认成可信（没量过不等于健康）；
 *   · 证伪是**硬排除**（credibility 归 0 + refuted:true），默认召回必须看不到它 —— 不是减分装样子；
 *   · 每次调整都追加一条 audit（含 before/after），否则「上调过」与「本来就这么高」在文件上同形。
 * ============================================================ */
(function (root, factory) {
    const api = factory(root);
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (typeof window !== 'undefined') window.LonShaSourceCredibility = api;
    if (typeof globalThis !== 'undefined') globalThis.LonShaSourceCredibility = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
    'use strict';
    const VERSION = '1.0.0';
    /* 来源类型：base 是「无后续证据时的默认可信度」。别名收中英两套（玩家可能写「目击」「转述」）。 */
    const TYPES = Object.freeze({
        firsthand: { label: '亲历', base: 0.9, aliases: ['亲历', '亲眼', '目击', 'firsthand', 'witnessed', 'observed'] },
        relayed: { label: '转述', base: 0.5, aliases: ['转述', '听说', '他人', 'relayed', 'reported', 'hearsay'] },
        inferred: { label: '推测', base: 0.35, aliases: ['推测', '推断', '猜', 'inferred', 'guess'] },
        rumor: { label: '传闻', base: 0.15, aliases: ['传闻', '谣言', '小道', 'rumor', 'rumour', 'gossip'] },
        unspecified: { label: '未标注', base: 0.4, aliases: ['未标注', '未知', 'unspecified', 'unknown', ''] }
    });
    const DEFAULT_RECALL_MIN = 0.4;   /* 默认召回门槛：低于它（传闻、被压过的）不进默认召回 */

    const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
    const clamp01 = (n) => Math.max(0, Math.min(1, Number(n)));

    /* 归一来源类型：认得出就归到白名单键，认不出 -> unspecified（不静默当亲历）。 */
    function dimOf(raw) {
        const s = String(raw == null ? '' : raw).trim().toLowerCase();
        if (!s) return 'unspecified';
        const keys = Object.keys(TYPES);
        for (let i = 0; i < keys.length; i++) {
            const t = TYPES[keys[i]];
            if (t.aliases.some((a) => a && a.toLowerCase() === s)) return keys[i];
        }
        return 'unspecified';
    }
    function labelOf(raw) { return TYPES[dimOf(raw)].label; }
    function baseOf(raw) { return TYPES[dimOf(raw)].base; }

    /**
     * 归一一条记录：得到 { id, text, source, credibility, refuted, audit[] }。
     *   已有 credibility 就尊重（可能是上次调整后的值），否则取来源基础分。
     */
    function normalize(rec) {
        const r = isObj(rec) ? rec : {};
        const source = dimOf(r.source != null ? r.source : r.sourceType);
        const base = (r.credibility != null && Number.isFinite(Number(r.credibility))) ? clamp01(r.credibility) : TYPES[source].base;
        return {
            id: String(r.id == null ? '' : r.id),
            text: String(r.text == null ? (r.summary == null ? '' : r.summary) : r.text),
            source: source,
            credibility: base,
            refuted: r.refuted === true,
            audit: Array.isArray(r.audit) ? r.audit.slice() : []
        };
    }
    function normalizeList(list) { return (Array.isArray(list) ? list : []).map(normalize); }

    /** 默认召回判据：没被证伪 + 可信度不低于门槛。 */
    function recalledByDefault(rec, min) {
        const n = normalize(rec);
        if (n.refuted) return false;
        const m = (min == null) ? DEFAULT_RECALL_MIN : clamp01(min);
        return n.credibility >= m;
    }

    /**
     * 过滤。两种口径可叠加：
     *   · onlyFirsthand: true -> 只留 source === 'firsthand'（转述/推测/传闻/未标注全剔）；
     *   · minCredibility: 数值 -> 只留 credibility >= 该值；
     *   · includeRefuted: true 才把被证伪的也留下（默认剔除）。
     */
    function filter(list, opts) {
        const o = isObj(opts) ? opts : {};
        const min = (o.minCredibility == null) ? null : clamp01(o.minCredibility);
        return normalizeList(list).filter((n) => {
            if (o.onlyFirsthand === true && n.source !== 'firsthand') return false;
            if (min != null && n.credibility < min) return false;
            if (o.includeRefuted !== true && n.refuted) return false;
            return true;
        });
    }

    /**
     * 接受后续证据后调整一条记录，返回**新记录**（不改入参）并追加 audit。
     *   kind: 'refute'（证伪，硬归 0）/ 'corroborate'（佐证，+step）/ 'retract'（撤回证伪，回基础分）
     */
    function adjust(rec, evidence) {
        const n = normalize(rec);
        const e = isObj(evidence) ? evidence : {};
        const kind = String(e.kind || '');
        const before = n.credibility;
        let after = before;
        let refuted = n.refuted;
        if (kind === 'refute') { after = 0; refuted = true; }
        else if (kind === 'corroborate') { after = clamp01(before + (Number.isFinite(Number(e.step)) ? Number(e.step) : 0.1)); refuted = false; }
        else if (kind === 'retract') { after = TYPES[n.source].base; refuted = false; }
        else return { ok: false, reason: 'unknown-evidence', detail: kind || '(空)' };
        n.credibility = after;
        n.refuted = refuted;
        n.audit = n.audit.concat([{
            kind: kind, before: before, after: after,
            by: String(e.by == null ? '玩家' : e.by),
            why: String(e.why == null ? '' : e.why),
            at: Number(e.at) || Date.now()
        }]);
        return { ok: true, record: n };
    }

    /** 汇总读数：总数 / 亲历数 / 平均可信度（保留两位）/ 已证伪数 / 默认召回到的条数。 */
    function summary(list) {
        const all = normalizeList(list);
        const n = all.length;
        const first = all.filter((x) => x.source === 'firsthand').length;
        const refuted = all.filter((x) => x.refuted).length;
        const sum = all.reduce((a, x) => a + x.credibility, 0);
        const recalled = all.filter((x) => recalledByDefault(x)).length;
        return {
            total: n, firsthand: first, refuted: refuted, recalled: recalled,
            avg: n ? Number((sum / n).toFixed(2)) : 0
        };
    }

    return {
        VERSION: VERSION, TYPES: TYPES, DEFAULT_RECALL_MIN: DEFAULT_RECALL_MIN,
        dimOf: dimOf, labelOf: labelOf, baseOf: baseOf,
        normalize: normalize, normalizeList: normalizeList,
        recalledByDefault: recalledByDefault, filter: filter, adjust: adjust, summary: summary
    };
});