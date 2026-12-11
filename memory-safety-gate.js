/* ============================================================
 * memory-safety-gate.js - L30-FA5 记忆安全闸（写入前的敏感信息体检与脱敏）
 *
 * 【治的欠债】本仓有删除权证明（privacy-forgetting-proof）、有保密账（secret-ledger）、
 *   有门禁（privy-clearance-security-fence），但整条**写入路径上没有一道脱敏闸**：
 *   index.js 里 sanitize 系列全是在洗模型吐出来的 JSON，不是洗敏感信息；
 *   全仓搜 redact / maskSecret 在宿主主循环里零命中。
 *   于是玩家（或模型）粘进一句带 API Key / 私钥 / 手机号的文本，
 *   它就被原样写进记忆，之后每一轮再作为上下文注入回去 ——
 *   一条记得住的秘密，就是会被反复广播的秘密。
 *
 * 【本内核只做四件事】
 *   1 scan(text)：按**闭集**识别九类高风险片段（私钥块 / API Key / JWT / Bearer /
 *     密码赋值 / 邮箱 / 手机号 / 身份证 / 银行卡），每类给严重度与位置；
 *   2 plan(records)：逐条裁决 clean / redact / hold；高严重度一律 hold（不写），
 *     除非显式 allow —— 静默脱敏比不脱敏更危险：玩家会以为原值还在；
 *   3 redact(text, hits, style)：确定性遮罩（不留随机、不留时间），两档：
 *     mask（保留首尾各两位）与 drop（整段换成 [redacted:kind]）；
 *   4 verify(original, out, hits)：自证 —— 原文片段不得出现在 out 里、
 *     out 不得为空、对 out 再扫不得再命中同一类高严重片段（幂等）。
 *
 * 【四条纪律】
 *   (1) **回执不携带原值**：回执只记类别、位置与长度，记一份原值等于把闸门变成新泄漏面。
 *   (2) **不猜**：Luhn 通过不等于银行卡（校验位只排除手误，不证明什么），
 *     所以银行卡类自报 luhnOnly=true；邮箱/手机号只算 medium。
 *   (3) **不静默**：命中 high 就叫 hold，不回「已完成」。
 *   (4) **确定性**：无 Date、无随机；同一输入两次导出逐字相同。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaMemorySafetyGate = factory();
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    var VERSION = '1.0.0-l30fa5';
    var KIND = 'memory_safety';
    var HIGH = 'high';
    var MEDIUM = 'medium';
    var REDACTED_TAG = 'redacted';

    function textOf(v) { return v === null || v === undefined ? '' : String(v); }
    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
    function listOf(v) { return Array.isArray(v) ? v : []; }

    /** 保留首尾各两位的确定性遮罩（不引随机）。 */
    function maskOf(s) {
        var t = textOf(s);
        if (t.length <= 6) return '***';
        return t.slice(0, 2) + '***' + t.slice(t.length - 2);
    }

    /** Luhn 校验（只用于排除手误，不证明它是银行卡）。 */
    function luhnOk(digits) {
        var s = textOf(digits).replace(/[^0-9]/g, '');
        if (s.length < 13 || s.length > 19) return false;
        var sum = 0;
        var alt = false;
        for (var i = s.length - 1; i >= 0; i--) {
            var n = s.charCodeAt(i) - 48;
            if (alt) { n *= 2; if (n > 9) n -= 9; }
            sum += n;
            alt = !alt;
        }
        return sum % 10 === 0;
    }

    /* 九类规则的闭集。顺序就是优先级：先认长块（私钥）再认短串（密码），
     *   否则一段私钥会被拆成好几个 API Key 命中。 */
    var RULES = [
        {
            kind: 'private-key', severity: HIGH,
            re: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
            why: '私钥块：粘进记忆等于把身份证明写成明文，之后每轮都会随上下文发出去'
        },
        {
            kind: 'jwt', severity: HIGH,
            re: /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}\b/g,
            why: 'JWT：头部一直以 eyJ 开头，中间是声明，带上它就是带上会话凭证'
        },
        {
            kind: 'api-key', severity: HIGH,
            re: /\b(sk-[A-Za-z0-9_-]{12,}|ghp_[A-Za-z0-9]{16,}|gho_[A-Za-z0-9]{16,}|AKIA[0-9A-Z]{12,}|xox[baprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{20,})\b/g,
            why: 'API Key / 令牌：这类串一旦进档，重装不换钥匙就是永久的'
        },
        {
            kind: 'bearer', severity: HIGH,
            re: /\bBearer\s+[A-Za-z0-9._~+\/-]{12,}/g,
            why: 'Bearer 凭证：请求头里的那种，句子里的这个词就是凭证本身'
        },
        {
            kind: 'password', severity: HIGH,
            re: /(?<![A-Za-z0-9_])(?:password|passwd|pwd|密码)[\s]*[:=：是][\s]*[^\s,;，。]{3,}/gi,
            why: '密码赋值：「密码是 xxx」这种句子，值那一半就是秘密'
        },
        {
            kind: 'bank-card', severity: HIGH, needsLuhn: true,
            re: /\b(?:\d[ -]?){13,19}\b/g,
            why: '卡号形式的数字串（Luhn 通过只排除手误，不证明它真是卡号）'
        },
        {
            kind: 'id-card', severity: HIGH,
            re: /\b[1-9]\d{5}(?:19|20)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])\d{3}[0-9Xx]\b/g,
            why: '身份证号：18 位、带出生日期与校验位，形状可认'
        },
        {
            kind: 'phone', severity: MEDIUM,
            re: /(?<!\d)1[3-9]\d{9}(?!\d)/g,
            why: '手机号：中号类，能定位到人'
        },
        {
            kind: 'email', severity: MEDIUM,
            re: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
            why: '邮箱地址：中号类，能定位到人'
        }
    ];

    function scan(text) {
        var t = textOf(text);
        var hits = [];
        if (!t) {
            return { ok: true, hits: hits, counts: {}, total: 0, high: 0, medium: 0, face: 'empty' };
        }
        for (var r = 0; r < RULES.length; r++) {
            var rule = RULES[r];
            rule.re.lastIndex = 0;
            var m;
            while ((m = rule.re.exec(t)) !== null) {
                var raw = m[0];
                if (rule.re.lastIndex === m.index) rule.re.lastIndex++;
                if (rule.needsLuhn && !luhnOk(raw)) continue;
                hits.push({
                    kind: rule.kind, severity: rule.severity,
                    start: m.index, end: m.index + raw.length,
                    length: raw.length, preview: maskOf(raw),
                    luhnOnly: rule.needsLuhn === true,
                    why: rule.why
                });
            }
        }
        hits.sort(function (a, b) { return a.start - b.start; });
        var counts = {};
        var high = 0;
        var medium = 0;
        for (var i = 0; i < hits.length; i++) {
            var k = hits[i].kind;
            counts[k] = (counts[k] || 0) + 1;
            if (hits[i].severity === HIGH) high++;
            else medium++;
        }
        return {
            ok: true, hits: hits, counts: counts, total: hits.length,
            high: high, medium: medium, face: hits.length ? 'hit' : 'clean'
        };
    }

    /**
     * 逐条体检。
     * @param {Array} records [{id, text}] 或 [{id, content|summary|title}]
     * @returns {{ok, rows:[], counts:{records, hold, redact, clean, hits, high}}}
     *   verdict 三档：clean（零命中）/ redact（只有中号，可脱敏后写）
     *               / hold（有高号，默认不写；除非 opts.allowHigh 显式放行）
     */
    function plan(records, opts) {
        var o = objOf(opts) || {};
        var rows = [];
        var agg = { records: 0, hold: 0, redact: 0, clean: 0, hits: 0, high: 0 };
        var list = listOf(records);
        for (var i = 0; i < list.length; i++) {
            var rec = list[i];
            var r = objOf(rec) || {};
            var txt = textOf(r.text !== undefined ? r.text
                : (r.content !== undefined ? r.content
                    : (r.summary !== undefined ? r.summary : r.title)));
            var sc = scan(txt);
            agg.records++;
            agg.hits += sc.total;
            agg.high += sc.high;
            var verdict = sc.total === 0 ? 'clean' : (sc.high > 0 ? 'hold' : 'redact');
            if (verdict === 'clean') agg.clean++;
            else if (verdict === 'redact') agg.redact++;
            else agg.hold++;
            rows.push({
                id: textOf(r.id), verdict: verdict,
                kinds: Object.keys(sc.counts).sort(),
                counts: sc.counts, total: sc.total, high: sc.high, medium: sc.medium,
                length: txt.length,
                why: verdict === 'clean' ? '没扫到九类里的任何一类'
                    : (verdict === 'hold'
                        ? ('有 ' + sc.high + ' 处高号：默认不写。静默脱敏比不脱敏更危险——玩家会以为原值还在')
                        : ('只有 ' + sc.medium + ' 处中号：脱敏后可写，但回执里只记类别不记原值'))
            });
        }
        if (o.allowHigh === true) {
            for (var j = 0; j < rows.length; j++) {
                if (rows[j].verdict === 'hold') {
                    rows[j].verdict = 'redact';
                    rows[j].why = '已显式放行高号（allowHigh=true）：仍必须脱敏，且回执照记类别';
                }
            }
        }
        return { ok: true, rows: rows, counts: agg };
    }

    /**
     * 脱敏。style: 'mask'（默认，保留首尾各两位）/ 'drop'（整段换 [redacted:kind]）。
     *   从后往前替换：先改后面的位置，前面的下标就不会被前面变长的替换搅乱。
     */
    function redact(text, hits, style) {
        var t = textOf(text);
        var list = listOf(hits);
        var mode = style === 'drop' ? 'drop' : 'mask';
        if (!list.length) return { ok: true, text: t, masked: 0, style: mode };
        var sorted = list.slice().sort(function (a, b) { return b.start - a.start; });
        var out = t;
        var masked = 0;
        for (var i = 0; i < sorted.length; i++) {
            var h = sorted[i];
            if (typeof h.start !== 'number' || typeof h.end !== 'number') continue;
            if (h.start < 0 || h.end > out.length || h.end <= h.start) continue;
            var piece = mode === 'drop'
                ? ('[' + REDACTED_TAG + ':' + textOf(h.kind) + ']')
                : maskOf(out.slice(h.start, h.end));
            out = out.slice(0, h.start) + piece + out.slice(h.end);
            masked++;
        }
        return { ok: true, text: out, masked: masked, style: mode };
    }

    /**
     * 自证：原文片段不得出现在 out 里；out 不得为空；对 out 再扫不得再命中同类高号。
     * @param {string} original
     * @param {string} out
     * @param {Array} hits 当时用来遮罩的那一批
     */
    function verify(original, out, hits) {
        var o = textOf(out);
        var problems = [];
        if (!o.length) problems.push({ code: 'empty-after-redact', detail: '脱敏后变成空串：这不是脱敏，是删除' });
        var list = listOf(hits);
        var src = textOf(original);
        for (var i = 0; i < list.length; i++) {
            var h = list[i];
            if (typeof h.start !== 'number' || typeof h.end !== 'number') continue;
            var seg = src.slice(h.start, h.end);
            if (seg && o.indexOf(seg) >= 0) {
                problems.push({
                    code: 'leak-left', kind: textOf(h.kind),
                    detail: (textOf(h.kind) + ' 的原值还在 out 里（位置 ' + h.start + '-' + h.end + '）')
                });
            }
        }
        var again = scan(o);
        for (var j = 0; j < again.hits.length; j++) {
            if (again.hits[j].severity === HIGH) {
                problems.push({
                    code: 'not-idempotent', kind: again.hits[j].kind,
                    detail: ('脱敏后的文本里还能扫出高号（' + again.hits[j].kind + '）：这一层没盖住')
                });
            }
        }
        return { ok: problems.length === 0, problems: problems, length: o.length, reScan: { total: again.total, high: again.high } };
    }

    /** 一句话状态行。 */
    function stateLine(view) {
        var v = objOf(view);
        if (!v) return '还没体检：写入前的敏感信息闸还没跑过。';
        var p = objOf(v.plan);
        if (!p) return '还没体检：写入前的敏感信息闸还没跑过。';
        var c = objOf(p.counts) || {};
        if (!c.records) return '没有可体检的记忆（不是「全部干净」）。';
        var head = c.records + ' 条里 hit ' + textOf(c.hits) + ' 处（高号 ' + textOf(c.high) + '）';
        var tail = '；clean ' + textOf(c.clean) + ' / 需脱敏 ' + textOf(c.redact) + ' / 拦住 ' + textOf(c.hold);
        var rc = objOf(v.receipt);
        if (!rc) return head + tail + '；还没有真写过，所以这些裁决只是预演。';
        return head + tail + '；最近一次写回：脱敏 ' + textOf(rc.masked) + ' 条，自证 '
            + (rc.verified === true ? '通过' : '未通过') + '。';
    }

    /** 确定性导出：只记类别与数量，不记原值、不记时间、不记路径。 */
    function exportText(view) {
        var v = objOf(view) || {};
        var p = objOf(v.plan) || { rows: [], counts: {} };
        var lines = [];
        lines.push('kind=' + KIND + ' version=' + VERSION);
        var c = objOf(p.counts) || {};
        lines.push('records=' + textOf(c.records) + ' hits=' + textOf(c.hits)
            + ' high=' + textOf(c.high) + ' clean=' + textOf(c.clean)
            + ' redact=' + textOf(c.redact) + ' hold=' + textOf(c.hold));
        var rows = listOf(p.rows);
        for (var i = 0; i < rows.length; i++) {
            lines.push('row[' + textOf(rows[i].id) + ']=' + textOf(rows[i].verdict)
                + ' kinds:' + listOf(rows[i].kinds).join('+')
                + ' total:' + textOf(rows[i].total)
                + ' high:' + textOf(rows[i].high));
        }
        var rc = objOf(v.receipt);
        lines.push('receipt=' + (rc ? ('masked:' + textOf(rc.masked) + ' verified:' + (rc.verified === true ? 'yes' : 'no')) : 'none'));
        return lines.join(String.fromCharCode(10));
    }

    return Object.freeze({
        VERSION: VERSION,
        KIND: KIND,
        HIGH: HIGH,
        MEDIUM: MEDIUM,
        RULES: RULES,
        maskOf: maskOf,
        luhnOk: luhnOk,
        scan: scan,
        plan: plan,
        redact: redact,
        verify: verify,
        stateLine: stateLine,
        exportText: exportText
    });
}));
