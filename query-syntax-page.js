/* ============================================================
 * query-syntax-page.js - L29-BA15 查询解析页
 *
 * 【治的欠债】query-syntax 内核已经有六维白名单、双语别名、带位置的错误和词项原文，
 *   但玩家看不到：能写哪几个维度、写错了错在第几个字、解析出来的词项是不是自己写的那段字、
 *   剥掉词项后剩下的那句自然语言还对不对。
 *
 * 【四条纪律】
 *   (1) 维度与别名只读内核 DIMS/ALIAS（经 dimOf 逐个别名验一遍），页面不另抄一张表。
 *   (2) 写错必须给位置与原因：errors 的 at 是 1 基，页面按原文切片展示，不改口径。
 *   (3) 词项保真靠原文比对：term.at 落在原文里的那一段必须逐字等于 raw，
 *       对不上就是位置算错（这比"看起来像"可靠）。
 *   (4) 与自然语言一致：只有宿主给了自然语言同义句才判，没有就判 absent，不拿自由文本自证。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaQuerySyntaxPage = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    var VERSION = '1.0.0-l29ba15';
    var MAX_CASES = 30;

    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v == null ? '' : String(v); }
    function numOf(v) {
        if (v === null || v === undefined || v === '') return null;
        var n = Number(v);
        return isFinite(n) ? n : null;
    }
    function globalOf(name) {
        try {
            if (typeof globalThis !== 'undefined' && globalThis[name]) return globalThis[name];
            if (typeof window !== 'undefined' && window[name]) return window[name];
        } catch (e) { /* 缺席 */ }
        return null;
    }
    function sourceOf(plugin) {
        var eng = plugin && objOf(plugin.engine);
        return eng ? objOf(eng.querySyntax) : null;
    }
    function kernelOf(src) { return objOf(src && src.syntax) || globalOf('LonShaQuerySyntax'); }
    function storeOf() { return globalOf('LonShaPlayerFacesStore'); }

    /* ---------------- 1) 六维白名单与双语别名 ---------------- */
    function dimsSection(S) {
        if (!S || typeof S.dimOf !== 'function' || !objOf(S.DIMS)) {
            return { face: 'error', rows: [], text: '没有查询内核（DIMS/dimOf 缺席）：列不出维度白名单。', dims: [] };
        }
        var dims = Object.keys(S.DIMS);
        var rows = dims.map(function (canon) {
            var aliases = listOf(S.DIMS[canon]);
            var bad = aliases.filter(function (a) { return textOf(S.dimOf(a)) !== canon; });
            return {
                dim: canon,
                aliases: aliases.join('/'),
                count: aliases.length,
                state: bad.length ? ('别名对不上：' + bad.join('/')) : '全通'
            };
        });
        var thin = rows.filter(function (r) { return r.count < 2; }).map(function (r) { return r.dim; });
        var mism = rows.filter(function (r) { return r.state !== '全通'; }).map(function (r) { return r.dim; });
        var face = 'ok';
        var why = '';
        if (dims.length < 6) { face = 'error'; why = '维度少于 6 个（白名单缩了）：' + dims.join('/') + '。'; }
        else if (mism.length) { face = 'error'; why = '这些维度的别名解析不回自己：' + mism.join('、') + '。'; }
        else if (thin.length) { face = 'partial'; why = '这些维度只有一个写法（双语别名不全）：' + thin.join('、') + '。'; }
        return { face: face, rows: rows, text: why, dims: dims };
    }

    /* ---------------- 2) 解析（词项表） ---------------- */
    function parseSection(S, text) {
        if (!S || typeof S.parse !== 'function') {
            return { face: 'error', rows: [], text: '没有查询内核（parse 缺席）：解析不了。', parsed: null };
        }
        if (!textOf(text).trim()) {
            return { face: 'absent', rows: [], text: '没给查询文本：不冒充「解析过」。', parsed: null };
        }
        var p = S.parse(text);
        var rows = listOf(p && p.terms).map(function (t) {
            return {
                dim: textOf(t.dim), raw: textOf(t.raw), value: textOf(t.value), at: numOf(t.at)
            };
        });
        return {
            face: p && p.ok ? 'ok' : 'error',
            rows: rows, parsed: p,
            text: p && p.ok ? '' : ('查询没解析成功：' + listOf(p && p.errors).length + ' 处错（这不是「库里没有」）。'),
            freeText: textOf(p && p.freeText),
            reading: textOf(p && p.reading)
        };
    }

    /* ---------------- 3) 命名错误 ---------------- */
    /* 内核 errors[].at 指向「出错片段之后一位」（1 基、开区间右端），
     * 不是片段首字。直接当「第几字」印出去，会在短句上印出原文里不存在的位置
     * （例如 4 字的「颜色:红」会印成「第 5 字」）。这里从右端往回扫到空白，回推左端。 */
    function locationOf(src, at) {
        var n = src.length;
        var a = numOf(at);
        if (!a || a < 1) return { begin: 0, end: 0, span: '', beyond: false };
        var stop = Math.min(a, n + 1);
        var k = stop - 2;
        while (k >= 0 && !/\s/.test(src.charAt(k))) k -= 1;
        var begin = k + 2;
        return { begin: begin, end: stop - 1, span: src.slice(begin - 1, stop - 1), beyond: a > n + 1 };
    }
    function errorsSection(S, text) {
        if (!S || typeof S.parse !== 'function') {
            return { face: 'error', rows: [], text: '没有查询内核：点不出错在哪。' };
        }
        var p = S.parse(textOf(text));
        var errs = listOf(p && p.errors);
        var src = textOf(text);
        var rows = errs.map(function (e) {
            var loc = locationOf(src, e && e.at);
            return {
                at: loc.begin,
                end: loc.end,
                span: loc.span || '(空)',
                beyond: loc.beyond,
                why: textOf(e && e.why),
                around: loc.begin ? src.slice(loc.begin - 1, Math.min(src.length, loc.begin - 1 + 12)) : ''
            };
        });
        if (!textOf(text).trim()) return { face: 'absent', rows: [], text: '没给查询文本：没有可点的错。' };
        return {
            face: rows.length ? 'error' : 'ok',
            rows: rows,
            text: rows.length ? ('这些地方写错了，位置指片段首字：' + rows.map(function (r) { return '第 ' + r.at + ' 字「' + r.span + '」'; }).join('、') + '。' + (rows.some(function (r) { return r.beyond; }) ? ' 其中有的位置越过原文末尾，已收敛到片段左端。' : '')) : '',
            count: rows.length
        };
    }

    /* ---------------- 4) 词项保真 ---------------- */
    function fidelitySection(S, text) {
        if (!S || typeof S.parse !== 'function') {
            return { face: 'error', rows: [], text: '没有查询内核：验不了词项原文。' };
        }
        var src = textOf(text);
        var p = S.parse(src);
        var rows = [];
        var bad = [];
        listOf(p && p.terms).forEach(function (t) {
            var at = numOf(t.at);
            var raw = textOf(t.raw);
            var slice = (at && at >= 1) ? src.slice(at - 1, at - 1 + raw.length) : '';
            var okText = slice === raw;
            if (!okText) bad.push(textOf(t.dim) + '@' + textOf(at));
            rows.push({
                dim: textOf(t.dim), raw: raw, at: at,
                slice: slice || '(越界)',
                value: textOf(t.value),
                state: okText ? '原文对得上' : '原文对不上'
            });
        });
        var quotedOk = null;
        var urlOk = null;
        if (typeof S.parse === 'function') {
            var q = S.parse('人物:"阿 绣"');
            quotedOk = listOf(q.terms)[0] && textOf(listOf(q.terms)[0].value) === '阿 绣';
            var u = S.parse('看看 http://example.com/x 那条');
            urlOk = listOf(u.errors).length === 0 && textOf(u.freeText).indexOf('http://example.com/x') >= 0;
        }
        /* 这两行是内核自带的契约探针（不是本次输入的词项），位置列留空以免冒充真下标。 */
        var extras = [
            { dim: '(引号)', raw: '人物:"阿 绣"', at: null, slice: '引号值含空格', value: quotedOk ? '保留' : '被切开', state: quotedOk ? '保真通过' : '保真失败' },
            { dim: '(URL)', raw: 'http://example.com/x', at: null, slice: 'URL 不当维度', value: urlOk ? '不误报' : '误报维度错', state: urlOk ? '保真通过' : '保真失败' }
        ];
        var face = 'ok';
        var why = '';
        if (!textOf(text).trim()) { face = 'absent'; why = '没给查询文本：验不了保真。'; }
        else if (bad.length) { face = 'error'; why = '这些词项按 at 切回原文对不上（位置算错了）：' + bad.join('、') + '。'; }
        else if (!quotedOk || !urlOk) { face = 'error'; why = '引号或 URL 的保真检查没过（值被切开或 URL 被误当维度）。'; }
        return { face: face, rows: rows.concat(extras), text: why, bad: bad };
    }

    /* ---------------- 5) 解析预览 ---------------- */
    function previewSection(S, text) {
        if (!S || typeof S.describe !== 'function' || typeof S.countLine !== 'function') {
            return { face: 'error', rows: [], text: '没有查询内核（describe/countLine 缺席）：出不了预览。' };
        }
        if (!textOf(text).trim()) return { face: 'absent', rows: [], text: '没给查询文本：没有预览。' };
        var p = S.parse(text);
        var hits = numOf((p && p.hits)) ;
        return {
            face: 'ok',
            rows: [
                { metric: '解析读数', value: textOf(p && p.reading) },
                { metric: '词项数', value: listOf(p && p.terms).length },
                { metric: '自由文本', value: textOf(p && p.freeText) || '(空)' },
                { metric: '预览', value: S.describe(p) },
                { metric: '计数口径(0 命中)', value: S.countLine(p, hits === null ? 0 : hits) }
            ],
            text: ''
        };
    }

    /* ---------------- 6) 与自然语言一致 ---------------- */
    function paritySection(S, text, natural) {
        if (!S || typeof S.parse !== 'function') {
            return { face: 'error', rows: [], text: '没有查询内核：比不了自然语言。' };
        }
        var nat = textOf(natural).trim();
        if (!nat) {
            return { face: 'absent', rows: [], text: '宿主没给自然语言同义句：判不了「等价」（不拿自由文本自证）。' };
        }
        var p = S.parse(textOf(text));
        var free = textOf(p && p.freeText).trim();
        var okText = free === nat;
        return {
            face: okText ? 'ok' : 'error',
            rows: [
                { metric: '结构化查询', value: textOf(text) },
                { metric: '剥掉词项剩', value: free || '(空)' },
                { metric: '自然语言同义句', value: nat },
                { metric: '判定', value: okText ? '等价' : '不等价' }
            ],
            text: okText ? '' : ('剥掉词项后剩「' + (free || '空') + '」，与自然语言同义句「' + nat + '」不一致：两种问法给的不是同一套条件。'),
            equal: okText, free: free
        };
    }

    /* ---------------- 用例表 ---------------- */
    function casesSection(S, cases) {
        var list = listOf(cases);
        if (!list.length) return { face: 'absent', rows: [], text: '没给用例：只验了主查询这一句。' };
        var rows = list.slice(0, MAX_CASES).map(function (c) {
            var t = textOf(c && c.text);
            var p = S && typeof S.parse === 'function' ? S.parse(t) : null;
            var errs = listOf(p && p.errors);
            return {
                text: t,
                terms: listOf(p && p.terms).length,
                free: textOf(p && p.freeText) || '(空)',
                state: errs.length ? ('错 ' + errs.length + ' 处：第 ' + locationOf(t, errs[0].at).begin + ' 字') : '可解析'
            };
        });
        var bad = rows.filter(function (r) { return r.state !== '可解析'; }).length;
        return {
            face: 'ok', rows: rows, bad: bad,
            text: bad ? ('这些用例解析失败（用来验错，不是缺陷）：' + bad + ' 条。') : ''
        };
    }

    /* ---------------- 汇总 ---------------- */
    function buildView(plugin) {
        var src = sourceOf(plugin);
        if (!src) {
            return { face: 'absent', reason: 'source-absent', sections: {}, text: '宿主没给查询源（engine.querySyntax）：解析不了，不冒充「查得准」。', summary: {} };
        }
        var S = kernelOf(src);
        var text = textOf(src.text);
        var dims = dimsSection(S);
        var parsed = parseSection(S, text);
        var errors = errorsSection(S, text);
        var fid = fidelitySection(S, text);
        var prev = previewSection(S, text);
        var parity = paritySection(S, text, src.natural);
        var cases = casesSection(S, src.cases);
        var blockers = [];
        if (dims.face === 'error' || dims.face === 'partial') blockers.push('dims');
        if (parsed.face === 'error') blockers.push('parse-errors');
        if (fid.face === 'error') blockers.push('fidelity');
        if (parity.face === 'error') blockers.push('natural-mismatch');
        var summary = {
            dims: listOf(dims.dims).length,
            terms: listOf(parsed.rows).length,
            errors: numOf(errors.count) || 0,
            fidelityBad: listOf(fid.bad).length,
            freeText: parsed.freeText || '',
            parity: parity.equal === true,
            cases: listOf(cases.rows).length,
            blockers: blockers
        };
        var lines = [];
        lines.push('白名单 ' + summary.dims + ' 维；本句解析出 ' + summary.terms + ' 个词项，' + summary.errors + ' 处错。');
        lines.push('词项保真：' + (summary.fidelityBad ? ('对不上 ' + summary.fidelityBad + ' 个') : '全部对得上原文') + '。');
        lines.push('自然语言等价：' + (parity.face === 'absent' ? '未给同义句，判不了' : (summary.parity ? '等价' : '不等价')) + '。');
        return {
            face: 'ok', reason: '',
            sections: { dims: dims, parse: parsed, errors: errors, fidelity: fid, preview: prev, parity: parity, cases: cases },
            summary: summary, text: lines.join('\n')
        };
    }

    var PAGES = {
        Q15: {
            id: 'Q15',
            title: '查询解析',
            plan: 'L29-BA15',
            engine: { global: 'LonShaQuerySyntaxPage', part: 'buildView', file: 'query-syntax-page.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：解析不了（不是「没有语法」）。');
                var view = buildView(env.plugin);
                if (view.face !== 'ok') return kit.blank(view.face === 'error' ? 'error' : 'absent', this.title, view.text);
                var s = view.sections;
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '维度', value: view.summary.dims },
                        { label: '词项', value: view.summary.terms },
                        { label: '错误', value: view.summary.errors },
                        { label: '自然语言', value: view.sections.parity.face === 'absent' ? '判不了' : (view.summary.parity ? '等价' : '不等价') }
                    ],
                    sections: [
                        { kind: 'table', title: '维度白名单', columns: [{ key: 'dim', label: '维度' }, { key: 'aliases', label: '别名' }, { key: 'count', label: '写法数' }, { key: 'state', label: '状态' }], rows: s.dims.rows, emptyText: s.dims.text || '没有维度读数。' },
                        { kind: 'table', title: '词项表', columns: [{ key: 'dim', label: '维度' }, { key: 'raw', label: '原文' }, { key: 'value', label: '值' }, { key: 'at', label: '位置' }], rows: s.parse.rows, emptyText: s.parse.text || '没有词项。' },
                        { kind: 'table', title: '命名错误', columns: [{ key: 'at', label: '第几字' }, { key: 'why', label: '原因' }, { key: 'around', label: '原文片段' }], rows: s.errors.rows, emptyText: s.errors.text || '没有错误。' },
                        { kind: 'table', title: '词项保真', columns: [{ key: 'dim', label: '维度' }, { key: 'raw', label: '原文' }, { key: 'slice', label: '按位置切回' }, { key: 'value', label: '值' }, { key: 'state', label: '判定' }], rows: s.fidelity.rows, emptyText: s.fidelity.text || '没有保真读数。' },
                        { kind: 'table', title: '解析预览', columns: [{ key: 'metric', label: '项' }, { key: 'value', label: '值' }], rows: s.preview.rows, emptyText: s.preview.text || '没有预览。' },
                        { kind: 'table', title: '自然语言等价', columns: [{ key: 'metric', label: '项' }, { key: 'value', label: '值' }], rows: s.parity.rows, emptyText: s.parity.text || '判不了等价。' },
                        { kind: 'table', title: '用例', columns: [{ key: 'text', label: '查询' }, { key: 'terms', label: '词项' }, { key: 'free', label: '自由文本' }, { key: 'state', label: '状态' }], rows: s.cases.rows, emptyText: s.cases.text || '没有用例。' }
                    ],
                    notes: view.text.split('\n'),
                    actions: [
                        { id: 'save-report', label: '落盘解析读数' },
                        { id: 'save-reject-book', label: '把这些错词记进错词本' }
                    ]
                });
            },
            run: function (plugin, actId) {
                var S = storeOf();
                if (!S) return Promise.resolve({ ok: false, persisted: false, reason: 'store-absent' });
                if (!plugin) return Promise.resolve({ ok: false, persisted: false, reason: 'plugin-absent' });
                var src = sourceOf(plugin);
                if (!src) return Promise.resolve({ ok: false, persisted: false, reason: 'source-absent' });
                var view = buildView(plugin);
                if (view.face !== 'ok') return Promise.resolve({ ok: false, persisted: false, reason: 'view-not-ok' });
                if (actId === 'save-report') {
                    return Promise.resolve(S.write(plugin, 'Q15', {
                        report: {
                            at: Date.now(),
                            text: textOf(src.text),
                            dims: view.summary.dims,
                            terms: view.summary.terms,
                            errors: view.summary.errors,
                            fidelityBad: view.summary.fidelityBad,
                            freeText: view.summary.freeText,
                            parity: view.sections.parity.face === 'absent' ? null : view.summary.parity,
                            blockers: listOf(view.summary.blockers).slice()
                        }
                    })).then(function (w) {
                        return { ok: !!w.ok, persisted: !!w.persisted, terms: view.summary.terms, errors: view.summary.errors, write: w };
                    });
                }
                if (actId === 'save-reject-book') {
                    var errs = listOf(view.sections.errors.rows);
                    if (!errs.length) return Promise.resolve({ ok: false, persisted: false, reason: 'no-errors' });
                    return Promise.resolve(S.writeAndRecord(plugin, 'Q15', 'rejects', {
                        at: Date.now(), text: textOf(src.text), at1: errs[0].at, why: errs[0].why
                    }, { keyField: 'text' })).then(function (w) {
                        return { ok: !!w.ok, persisted: !!w.persisted, count: errs.length, write: w };
                    });
                }
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };
    return Object.freeze({
        VERSION: VERSION, buildView: buildView,
        dimsSection: dimsSection, parseSection: parseSection, errorsSection: errorsSection,
        fidelitySection: fidelitySection, previewSection: previewSection, paritySection: paritySection, PAGES: PAGES
    });
});