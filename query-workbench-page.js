/* ============================================================
 * query-workbench-page.js - L29-EA16 查询工作台
 *
 * 【治的欠债】查询语法（L27-X8）能把一行「角色:阿明 时间:上周」解析成词项并给错误位置，
 *   排序解释（L23-X6）能把候选四路分数摊开；但两者之间那段没人做：
 *     · 词项到底落到哪条记录上，命中的是按哪个维度命中的；
 *     · 没命中的为什么没命中 —— 缺字段，还是值不含，还是自由文本没撞上；
 *     · 「解析失败」与「查无结果」是不是同形（必须有区别，否则玩家以为库里没有）；
 *     · 命中项按四路分排下来，哪一路没给分（unknown）而不是 0；
 *     · 存过的常用查询还能不能解析，坏的是哪一条。
 *
 * 【六件事 + 导出】解析 / 命中清单 / 排除原因 / 排序解释 / 常用查询 / 导出。
 *
 * 【四条纪律】
 *   (1) 一律走内核：解析走 query-syntax.parse，计数人话走 countLine，排序解释走 explainRanking。
 *   (2) 解析失败不给结果：宁可整页红，也不拿半解析的词项凑一份「查无结果」。
 *   (3) unknown 不许顶 0：某一路没给分就写「未给」，complete=false。
 *   (4) 本页只查不写库：只有「存这次查询」这一个动作会落盘。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaQueryWorkbenchPage = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    var VERSION = '1.0.0-l29ea16';
    var MAX_ROWS = 40;
    var LEAK = /(\/home\/|node_modules|undefined|\[object Object\])/;
    /* 维度 -> 记录上的候选字段名（第一个存在的就用它，不合并多字段）。 */
    var FIELD_OF = {
        character: ['character', 'subject', 'who', 'name'],
        scene: ['scene', 'place', 'where'],
        time: ['time', 'at', 'when'],
        source: ['source', 'from'],
        state: ['state', 'status'],
        tag: ['tags', 'tag']
    };
    var DIM_LABEL = {
        character: '角色', scene: '地点', time: '时间',
        source: '来源', state: '状态', tag: '标签'
    };
    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v == null ? '' : String(v); }
    function clip(v, n) {
        var s = textOf(v);
        return s.length > n ? (s.slice(0, n) + '...') : s;
    }
    function globalOf(name) {
        try {
            if (typeof globalThis !== 'undefined' && globalThis[name]) return globalThis[name];
            if (typeof window !== 'undefined' && window[name]) return window[name];
        } catch (e) { /* 宿主没有就按缺席处理 */ }
        return null;
    }
    function syntaxOf() { return globalOf('LonShaQuerySyntax'); }
    function rankOf() { return globalOf('LonShaRecallRankingExplain'); }
    function storeOf() { return globalOf('LonShaPlayerFacesStore'); }
    function sourceOf(plugin) {
        var e = objOf(plugin && plugin.engine);
        return e ? objOf(e.workbench) : null;
    }
    function dimLabel(d) { return DIM_LABEL[textOf(d)] || textOf(d); }
    /* 取记录在某维度上的值：找不到字段就 found=false（缺字段与值为空是两件事）。 */
    function fieldOf(rec, dim) {
        var names = FIELD_OF[dim] || [];
        var r = objOf(rec) || {};
        for (var i = 0; i < names.length; i++) {
            var k = names[i];
            if (r[k] === undefined || r[k] === null) continue;
            if (Object.prototype.hasOwnProperty.call(r, k)) {
                return { found: true, field: k, value: Array.isArray(r[k]) ? r[k].map(textOf).join(' ') : textOf(r[k]) };
            }
        }
        return { found: false, field: '', value: '' };
    }
    /* ---------------- 1) 解析 ---------------- */
    function parseSection(parsed, K) {
        var errors = listOf(parsed.errors);
        var terms = listOf(parsed.terms);
        var rows = terms.map(function (t) {
            return {
                dim: dimLabel(t.dim),
                raw: textOf(t.raw),
                value: clip(t.value, 30),
                at: textOf(t.at)
            };
        });
        return {
            face: errors.length ? 'error' : 'ok', rows: rows,
            verdict: errors.length ? 'parse-failed' : 'parsed',
            blockers: errors.length ? ['query-parse-failed'] : [],
            terms: terms.length, freeText: textOf(parsed.freeText),
            errors: errors,
            text: errors.length
                ? ('查询没解析成功，逐条给位置：' + errors.map(function (e) {
                    return ('第 ' + textOf(e.at) + ' 字 ' + textOf(e.why));
                }).join('；') + '。这一页不出结果 —— 半解析的查询给出来的「没找到」是假话。')
                : (K.describe(parsed) + '。词项 ' + textOf(terms.length) + ' 个'
                    + (parsed.freeText ? ('，其余按自然语言：' + clip(parsed.freeText, 40)) : '，没有自由文本') + '。')
        };
    }
    /* 逐条判定：每个词项都要过，第一个没过的维度就是排除原因。 */
    function judgeOne(rec, terms, freeText) {
        var r = objOf(rec) || {};
        for (var i = 0; i < terms.length; i++) {
            var t = terms[i];
            var got = fieldOf(r, t.dim);
            if (!got.found) {
                return { hit: false, why: ('缺字段「' + dimLabel(t.dim) + '」：这条没写，不能算命中') };
            }
            var val = textOf(got.value).toLowerCase();
            var want = textOf(t.value).toLowerCase();
            if (!want) return { hit: false, why: ('「' + dimLabel(t.dim) + '」的词项是空值：空值会让查询变宽') };
            if (val.indexOf(want) < 0) {
                return { hit: false, why: (dimLabel(t.dim) + '「' + clip(got.value, 20) + '」不含「' + clip(t.value, 20) + '」') };
            }
        }
        if (freeText) {
            var body = textOf(r.text).toLowerCase();
            if (body.indexOf(textOf(freeText).toLowerCase()) < 0) {
                return { hit: false, why: ('正文里没有「' + clip(freeText, 20) + '」（自由文本按正文匹配）') };
            }
        }
        return { hit: true, why: '' };
    }
    function runFilter(records, terms, freeText) {
        var hits = [];
        var misses = [];
        records.forEach(function (rec, i) {
            var r = objOf(rec) || {};
            var id = textOf(r.id) || ('rec-' + textOf(i));
            var j = judgeOne(r, terms, freeText);
            if (j.hit) hits.push({ id: id, rec: r });
            else misses.push({ id: id, why: j.why, text: clip(r.text, 30) });
        });
        return { hits: hits, misses: misses };
    }
    /* ---------------- 2) 命中清单 ---------------- */
    function hitSection(parsed, filtered, K) {
        var rows = filtered.hits.slice(0, MAX_ROWS).map(function (h) {
            return {
                id: h.id,
                character: clip(textOf(h.rec.character || h.rec.subject), 16) || '(未写)',
                time: clip(textOf(h.rec.time), 12) || '(未写)',
                text: clip(h.rec.text, 36)
            };
        });
        return {
            face: 'ok', rows: rows, verdict: filtered.hits.length ? 'hit' : 'no-hit', blockers: [],
            hits: filtered.hits.length, misses: filtered.misses.length,
            text: (K.countLine(parsed, filtered.hits.length)
                + (filtered.hits.length ? ('；另有 ' + textOf(filtered.misses.length) + ' 条被排除，原因在下表。')
                    : '；被排除 ' + textOf(filtered.misses.length) + ' 条的逐条原因在下表，不并成「都不匹配」。'))
        };
    }
    /* ---------------- 3) 排除原因 ---------------- */
    function missSection(filtered) {
        var rows = filtered.misses.slice(0, MAX_ROWS).map(function (m) {
            return { id: m.id, why: clip(m.why, 60), text: m.text };
        });
        return {
            face: 'ok', rows: rows, verdict: filtered.misses.length ? 'miss-listed' : 'no-miss', blockers: [],
            misses: filtered.misses.length,
            text: filtered.misses.length
                ? (textOf(filtered.misses.length) + ' 条被排除：每条写清是缺字段、值不含、还是自由文本没撞上 —— 三种原因不合并。')
                : '没有记录被排除：这一问把库里所有条目都带上了（这也是一种结论，不是没查）。'
        };
    }
    /* ---------------- 4) 排序解释 ---------------- */
    function rankSection(src, filtered, R) {
        if (!filtered.hits.length) {
            return {
                face: 'empty', rows: [], verdict: 'no-candidates', blockers: [],
                text: '没有命中项可排：排序解释只在有候选时做事，空清单不编分数。'
            };
        }
        var cands = filtered.hits.map(function (h) {
            return { id: h.id, scores: objOf(h.rec.scores) || {} };
        });
        var explained = objOf(R.explainRanking(cands, { weights: objOf(src.weights) || {} }));
        if (!explained || explained.face !== 'ranked') {
            return {
                face: 'error', rows: [], verdict: 'rank-unavailable', blockers: ['rank-failed'],
                text: '排序解释内核没给可用结果：不按未解释的顺序冒充「最相关」。'
            };
        }
        var textById = {};
        filtered.hits.forEach(function (h) { textById[h.id] = clip(h.rec.text, 20); });
        var rows = listOf(explained.items).slice(0, MAX_ROWS).map(function (it, i) {
            var parts = objOf(it.parts) || {};
            return {
                rank: textOf(i + 1),
                id: textOf(it.id),
                vector: cellOf(parts.vector),
                recency: cellOf(parts.recency),
                significance: cellOf(parts.significance),
                graph: cellOf(parts.graph),
                total: textOf(Math.round(Number(it.total) * 100) / 100),
                complete: it.complete ? '齐' : ('缺 ' + textOf(listOf(it.unknown).length) + ' 路'),
                text: textById[textOf(it.id)] || ''
            };
        });
        var incomplete = rows.filter(function (r) { return r.complete !== '齐'; }).length;
        return {
            face: 'ok', rows: rows, verdict: 'ranked', blockers: [],
            ranked: rows.length, incomplete: incomplete, complete: explained.complete !== false,
            text: ('按四路分排序：' + textOf(rows.length) + ' 条，其中 ' + textOf(incomplete)
                + ' 条有通道没给分（写「未给」，不顶 0）。权重来自宿主，本页不改口径。')
        };
    }
    function cellOf(v) { return v === 'unknown' ? '未给' : textOf(v); }
    /* ---------------- 5) 常用查询 ---------------- */
    function savedSection(src, K) {
        var saved = listOf(src.savedQueries);
        var rows = saved.slice(0, MAX_ROWS).map(function (q) {
            var text = typeof q === 'string' ? q : textOf(objOf(q) && q.query);
            var p = objOf(K.parse(text)) || { ok: false, terms: [], errors: [{ at: 1, why: '解析器没回包' }] };
            var first = listOf(p.errors)[0];
            return {
                query: clip(text, 40),
                verdict: p.ok ? '能用' : '写错了',
                terms: textOf(listOf(p.terms).length),
                why: p.ok ? '' : ('第 ' + textOf(first && first.at) + ' 字 ' + textOf(first && first.why))
            };
        });
        var broken = rows.filter(function (r) { return r.verdict !== '能用'; }).length;
        return {
            face: broken ? 'error' : 'ok', rows: rows,
            verdict: broken ? 'saved-query-broken' : (rows.length ? 'saved-ok' : 'no-saved'),
            blockers: broken ? ['saved-query-broken'] : [],
            saved: rows.length, broken: broken,
            text: !rows.length
                ? '还没有存过的查询：这一页第一次用，存下来的会在这里逐条复验能不能解析。'
                : (broken
                    ? (textOf(rows.length) + ' 条存过的查询里 ' + textOf(broken) + ' 条已经解析不了：坏的那条点名在上面，不静默跳过。')
                    : (textOf(rows.length) + ' 条存过的查询都还能解析。'))
        };
    }
    /* ---------------- 6) 导出 ---------------- */
    function exportSection(parts, parsed, filtered) {
        var lines = [];
        lines.push('解析：' + textOf(parts.parse.text));
        lines.push('命中：' + textOf(parts.hit.text));
        lines.push('排除：' + textOf(parts.miss.text));
        lines.push('排序：' + textOf(parts.rank.text));
        lines.push('常用：' + textOf(parts.saved.text));
        listOf(parsed.terms).forEach(function (t) {
            lines.push('  词项 ' + textOf(t.raw) + '（' + dimLabel(t.dim) + '）=' + clip(t.value, 30));
        });
        filtered.hits.slice(0, MAX_ROWS).forEach(function (h) {
            lines.push('  命中 ' + h.id + '：' + clip(h.rec.text, 40));
        });
        filtered.misses.slice(0, MAX_ROWS).forEach(function (m) {
            lines.push('  排除 ' + m.id + '：' + clip(m.why, 50));
        });
        var text = lines.join('\n');
        var leak = LEAK.test(text);
        return {
            face: leak ? 'error' : 'ok',
            rows: lines.map(function (l, i) { return { line: textOf(i + 1), text: l }; }),
            verdict: leak ? 'export-leaks-path' : 'exported',
            text: text, bytes: text.length,
            blockers: leak ? ['export-leaks-path'] : []
        };
    }
    function absentView(reason, text) {
        return { face: 'absent', reason: reason, sections: {}, text: text, summary: { blockers: [reason], warnings: [] } };
    }
    /* 解析失败时只出解析与导出两段：不给半份结果。 */
    function blockedView(parsed, K, src) {
        var parse = parseSection(parsed, K);
        var exp = exportSection({
            parse: parse, hit: { text: '未执行' }, miss: { text: '未执行' },
            rank: { text: '未执行' }, saved: { text: '未执行' }
        }, parsed, { hits: [], misses: [] });
        return {
            face: 'error', reason: 'query-parse-failed',
            sections: { parse: parse, export: exp },
            summary: {
                version: VERSION, terms: 0, hits: 0, misses: 0, incomplete: 0,
                saved: listOf(src.savedQueries).length,
                blockers: ['query-parse-failed'], warnings: []
            },
            text: parse.text
        };
    }
    function buildView(plugin) {
        var src = sourceOf(plugin);
        if (!src) return absentView('source-absent', '宿主没给查询源（engine.workbench）：读不到要查什么，不假装「一条没命中」。');
        var K = syntaxOf();
        var R = rankOf();
        if (!K || typeof K.parse !== 'function' || typeof K.countLine !== 'function') {
            return absentView('kernel-absent', '查询语法内核（LonShaQuerySyntax）没装上：词项与错误位置都不可判，这一页不做。');
        }
        if (!R || typeof R.explainRanking !== 'function') {
            return absentView('rank-kernel-absent', '排序解释内核（LonShaRecallRankingExplain）没装上：命中项为什么排在这里就说不清，这一页不做。');
        }
        if (!Array.isArray(src.records)) {
            return absentView('records-absent', '宿主没给记录数组（engine.workbench.records）：空库与「没加载」不能同形。');
        }
        var query = textOf(src.query);
        if (!query.trim()) {
            return {
                face: 'empty', reason: 'query-required', sections: {},
                summary: { version: VERSION, terms: 0, hits: 0, misses: 0, incomplete: 0, saved: listOf(src.savedQueries).length, blockers: [], warnings: [] },
                text: '还没有写查询：空查询不是「全部都命中」，这一页不拿整库冒充结果。'
            };
        }
        var parsed = objOf(K.parse(query)) || { ok: false, terms: [], errors: [{ at: 1, why: '解析器没回包' }], freeText: '' };
        if (parsed.ok !== true) return blockedView(parsed, K, src);
        var filtered = runFilter(listOf(src.records), listOf(parsed.terms), textOf(parsed.freeText));
        var parse = parseSection(parsed, K);
        var hit = hitSection(parsed, filtered, K);
        var miss = missSection(filtered);
        var rank = rankSection(src, filtered, R);
        var saved = savedSection(src, K);
        var exp = exportSection({ parse: parse, hit: hit, miss: miss, rank: rank, saved: saved }, parsed, filtered);
        var sections = { parse: parse, hit: hit, miss: miss, rank: rank, saved: saved, export: exp };
        var blockers = [];
        var warnings = [];
        Object.keys(sections).forEach(function (key) {
            listOf(sections[key].blockers).forEach(function (b) { if (blockers.indexOf(b) === -1) blockers.push(b); });
        });
        if (rank.verdict === 'ranked' && rank.complete === false) warnings.push('rank-incomplete');
        if (rank.verdict === 'no-candidates') warnings.push('no-candidates');
        var self = null;
        try { self = objOf(R.selfCheck()); } catch (e) { self = null; }
        if (self && self.ok === false) blockers.push('rank-kernel-selfcheck-failed');
        var summary = {
            version: VERSION,
            terms: listOf(parsed.terms).length,
            hits: filtered.hits.length,
            misses: filtered.misses.length,
            incomplete: rank.incomplete || 0,
            saved: saved.saved,
            blockers: blockers,
            warnings: warnings
        };
        return {
            face: blockers.length ? 'error' : 'ok',
            reason: blockers.length ? 'blocked' : 'ok',
            sections: sections, summary: summary,
            text: ('「' + clip(query, 30) + '」：词项 ' + textOf(summary.terms) + ' 个'
                + (summary.terms ? '' : '（整句按自然语言）')
                + '；命中 ' + textOf(summary.hits) + ' 条，排除 ' + textOf(summary.misses) + ' 条'
                + (summary.hits ? ('，其中 ' + textOf(summary.incomplete) + ' 条排序有通道没给分') : '')
                + '；常用查询 ' + textOf(summary.saved) + ' 条。'
                + (blockers.length ? ('待修：' + blockers.join('、') + '。') : '六项齐备。')
                + (warnings.length ? ('提醒：' + warnings.join('、') + '。') : ''))
        };
    }
    var PAGES = {
        Q34: {
            id: 'Q34',
            title: '查询工作台',
            plan: 'L29-EA16',
            engine: { global: 'LonShaQueryWorkbenchPage', part: 'buildView', file: 'query-workbench-page.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到要查什么（不是「一条没命中」）。');
                var view = buildView(env.plugin);
                if (view.face !== 'ok') return kit.blank(view.face === 'empty' ? 'empty' : (view.face === 'error' ? 'error' : 'absent'), this.title, view.text);
                var s = view.sections;
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '词项', value: view.summary.terms },
                        { label: '命中', value: view.summary.hits },
                        { label: '排除', value: view.summary.misses },
                        { label: '通道缺分', value: view.summary.incomplete },
                        { label: '常用查询', value: view.summary.saved },
                        { label: '待修', value: view.summary.blockers.length }
                    ],
                    sections: [
                        { kind: 'table', title: '解析', columns: [{ key: 'dim', label: '维度' }, { key: 'raw', label: '原字' }, { key: 'value', label: '值' }, { key: 'at', label: '位置' }], rows: s.parse.rows, emptyText: s.parse.text },
                        { kind: 'table', title: '命中清单', columns: [{ key: 'id', label: 'id' }, { key: 'character', label: '角色' }, { key: 'time', label: '时间' }, { key: 'text', label: '正文' }], rows: s.hit.rows, emptyText: s.hit.text },
                        { kind: 'table', title: '排除原因', columns: [{ key: 'id', label: 'id' }, { key: 'why', label: '为什么排除' }, { key: 'text', label: '正文' }], rows: s.miss.rows, emptyText: s.miss.text },
                        { kind: 'table', title: '排序解释', columns: [{ key: 'rank', label: '序' }, { key: 'id', label: 'id' }, { key: 'vector', label: '向量' }, { key: 'recency', label: '时近' }, { key: 'significance', label: '重要' }, { key: 'graph', label: '图谱' }, { key: 'total', label: '合计' }, { key: 'complete', label: '齐否' }], rows: s.rank.rows, emptyText: s.rank.text },
                        { kind: 'table', title: '常用查询', columns: [{ key: 'query', label: '查询' }, { key: 'verdict', label: '复验' }, { key: 'terms', label: '词项' }, { key: 'why', label: '为什么不能用了' }], rows: s.saved.rows, emptyText: s.saved.text },
                        { kind: 'table', title: '导出', columns: [{ key: 'line', label: '行' }, { key: 'text', label: '内容' }], rows: s.export.rows, emptyText: s.export.text }
                    ],
                    notes: view.text.split('\n'),
                    actions: [
                        { id: 'save-query', label: '把这次查询存成常用' },
                        { id: 'save-export', label: '落盘查询导出' }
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
                if (view.face === 'absent' || !view.sections) {
                    return Promise.resolve({ ok: false, persisted: false, reason: 'view-not-ok', face: view.face });
                }
                if (view.summary.blockers.length) {
                    return Promise.resolve({ ok: false, persisted: false, reason: 'blocked', blockers: view.summary.blockers });
                }
                if (view.face === 'empty') return Promise.resolve({ ok: false, persisted: false, reason: 'query-required' });
                if (actId === 'save-query') {
                    return Promise.resolve(S.writeAndRecord(plugin, 'Q34', 'queries', {
                        query: textOf(src.query), terms: view.summary.terms, hits: view.summary.hits
                    }, { keyField: 'query', cap: 20 })).then(function (w) {
                        return { ok: !!w.ok, persisted: !!w.persisted, hits: view.summary.hits, write: w };
                    });
                }
                if (actId === 'save-export') {
                    var ex = view.sections.export;
                    if (ex.verdict !== 'exported') return Promise.resolve({ ok: false, persisted: false, reason: ex.verdict });
                    return Promise.resolve(S.write(plugin, 'Q34', {
                        export: { at: Date.now(), bytes: ex.bytes, hits: view.summary.hits }
                    })).then(function (w) {
                        return { ok: !!w.ok, persisted: !!w.persisted, bytes: ex.bytes, write: w };
                    });
                }
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };
    return Object.freeze({
        VERSION: VERSION,
        buildView: buildView,
        parseSection: parseSection,
        hitSection: hitSection,
        missSection: missSection,
        rankSection: rankSection,
        savedSection: savedSection,
        exportSection: exportSection,
        PAGES: PAGES
    });
});