/* ============================================================
 * query-syntax.js — [L27-X8 内核] 记忆查询的最小语法解析（纯函数，零依赖）
 * ------------------------------------------------------------
 * 玩家原话（计划 X8）：「只有自然语言搜索，没法精确问『上周提过钱的所有条目』」。
 * 本内核只做一件事：把一行**结构化查询**解析成词项表，写错时给**可读原因与位置**。
 *
 * 三条纪律（都是本仓治过的形态）：
 *   1. 语法写错 -> `ok:false` + `errors[]`，**绝不返回空结果集**冒充「没找到」；
 *      「解析失败」与「查无结果」是两件事，混在一起等于让玩家以为库里没有。
 *   2. 维度名白名单 + 别名表：`角色/人物/character` 是同一个维度；不认识的维度要**点名**，
 *      不许静默丢弃（静默丢弃 = 查询悄悄变宽，结果看着有、其实不是问的那个）。
 *   3. 词项保留**原文字面**（`raw`）与解析后的值（`value`），下标算 1 基 ——
 *      玩家按错误位置回头改字时不用自己数。
 * ============================================================ */
(function (root, factory) {
    const api = factory(root);
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (typeof window !== 'undefined') window.LonShaQuerySyntax = api;
    if (typeof globalThis !== 'undefined') globalThis.LonShaQuerySyntax = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
    'use strict';
    const VERSION = '1.0.0';

    /* 维度白名单：键是规范化后的维度名，值是玩家可能写的别名（中英都要收）。 */
    const DIMS = Object.freeze({
        character: ['角色', '人物', 'character', 'who'],
        scene: ['地点', '场景', 'scene', 'where'],
        time: ['时间', '时段', 'time', 'when'],
        source: ['来源', '出处', 'source'],
        state: ['状态', 'state', 'status'],
        tag: ['标签', '记号', 'tag']
    });

    /* 别名 -> 规范维度名（构建一次，查表 O(1)）。 */
    const ALIAS = (function () {
        const m = {};
        Object.keys(DIMS).forEach((canon) => {
            m[canon.toLowerCase()] = canon;
            DIMS[canon].forEach((a) => { m[String(a).toLowerCase()] = canon; });
        });
        return Object.freeze(m);
    })();

    function dimOf(name) {
        const k = String(name === null || name === undefined ? '' : name).trim().toLowerCase();
        if (!k) return null;
        return Object.prototype.hasOwnProperty.call(ALIAS, k) ? ALIAS[k] : null;
    }

    const SEP = /[\s\u3000]/;

    /**
     * 解析一行查询。
     * @param {string} text 玩家输入（可含「维度:值」若干段 + 自由文本）
     * @returns {{ok:boolean, terms:Array, freeText:string, errors:Array, reading:string}}
     */
    function parse(text) {
        const src = String(text === null || text === undefined ? '' : text);
        const terms = [];
        const errors = [];
        let free = [];
        let i = 0;
        const n = src.length;

        while (i < n) {
            /* 跳过空白 */
            if (SEP.test(src[i])) { free.push(src[i]); i += 1; continue; }
            /* 找「维度:」这一段：从当前位置到第一个冒号前，必须是已知维度才按词项处理。 */
            let j = i;
            while (j < n && src[j] !== ':') j += 1;
            const head = src.slice(i, j);
            const canon = (j < n) ? dimOf(head) : null;
            if (canon === null) {
                /* 不是词项：整段当自由文本（直到空白），不消费冒号，保证「http://」这类写法不被切开。 */
                let k = i;
                while (k < n && !SEP.test(src[k])) k += 1;
                free.push(src.slice(i, k));
                i = k;
                /* 看起来像「X:值」但 X 不认识 -> 点名，不静默当自由文本放过。
                 * 判据：冒号紧跟在 e1e3：形如 latin/中文标识符且段内无空白、无斜杠。 */
                const looksUrl = (j + 1 < n) && (src[j + 1] === '/' || src[j + 1] === '\\');
                if (j < n && !looksUrl && /^[\w\u4e00-\u9fa5]+$/.test(head)) {
                    errors.push({ at: i + 1, why: '不认识的维度「' + head + '」: 可用 ' + Object.keys(DIMS).join(' / ') + '（中文别名也可以）' });
                }
                continue;
            }
            /* 词项：冒号后取到下一个空白；支持双引号包裹含空格的值。 */
            i = j + 1;
            let value = '';
            let quoted = false;
            if (i < n && (src[i] === '"' || src[i] === '\u201c')) {
                quoted = true;
                const close = src[i] === '"' ? '"' : '\u201d';
                i += 1;
                const start = i;
                while (i < n && src[i] !== close) i += 1;
                if (i >= n) {
                    errors.push({ at: start + 1, why: '「' + head + '」的值引号没有闭合' });
                    value = src.slice(start);
                } else {
                    value = src.slice(start, i);
                    i += 1;
                }
            } else {
                const start = i;
                while (i < n && !SEP.test(src[i])) i += 1;
                value = src.slice(start, i);
            }
            if (!quoted && value.trim() === '') {
                errors.push({ at: i + 1, why: '「' + head + ':」后面没有值（空值会让查询变宽，按错处理）' });
            }
            terms.push({ dim: canon, raw: head, value: value, at: j - head.length + 1 });
        }

        const freeText = free.join('').trim();
        return {
            ok: errors.length === 0,
            terms: terms,
            freeText: freeText,
            errors: errors,
            reading: errors.length === 0
                ? ('query-ok:' + terms.length)
                : ('query-bad:' + errors.length)
        };
    }

    /** 词项表 -> 人话（给「解析预览」用；顺序按输入顺序，不重排）。 */
    function describe(parsed) {
        const p = parsed && typeof parsed === 'object' ? parsed : {};
        const terms = Array.isArray(p.terms) ? p.terms : [];
        if (!terms.length) return '没有结构化词项：整句会按自然语言查。';
        return '按 ' + terms.map((t) => (t.raw || t.dim) + '=' + t.value).join('、') + ' 过滤'
            + (p.freeText ? '；其余按自然语言：' + p.freeText : '');
    }

    /** 结果计数的两种「没有」必须不同形：解析失败 != 查无结果。 */
    function countLine(parsed, hits) {
        const p = parsed && typeof parsed === 'object' ? parsed : {};
        if (p.ok !== true) {
            const e = Array.isArray(p.errors) ? p.errors : [];
            const first = e[0];
            return '查询没解析成功' + (first ? ('：第 ' + first.at + ' 字 ' + first.why) : '') + '（这不是「库里没有」）';
        }
        const n = (typeof hits === 'number' && isFinite(hits)) ? hits : 0;
        return n > 0 ? ('命中 ' + n + ' 条') : '语法没问题，但这一问一条都没捞到';
    }

    return { VERSION: VERSION, DIMS: DIMS, dimOf: dimOf, parse: parse, describe: describe, countLine: countLine };
});