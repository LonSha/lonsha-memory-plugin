/* ============================================================
 * season-export.js — [v3.490.0] 换季存档继承包（Markdown + SillyTavern 世界书）
 * ------------------------------------------------------------
 * 【为什么要有这一面 / 缺的是哪一层】
 *   本仓能"记住"，但**不能把记住的东西交出去**。开新档（换季 / 换卡 / 换聊天）时，
 *   用户手上只有一份导出的记忆 JSON —— 里面全是条目与账本，没有任何东西能被
 *   直接读进新档：卡作者要的是"上一季发生了什么、谁现在是什么状态、哪些伏笔还悬着"。
 *   后果可复现：新档第一轮，模型对旧档一无所知，用户只能手动粘贴几条摘要。
 *
 * 【本模块的职责（三条，都是"把已有数据压成可读块"的机制）】
 *   ① `buildHandoverMarkdown()` —— 人读的继承包：章节总览 + 核心实体当前状态 +
 *      认知差/秘密 + 未回收伏笔；
 *   ② `buildWorldInfoJson()` —— 机器吃的世界书（SillyTavern world info 格式），
 *      一条常驻总览 + 每个核心实体一条按名字触发；
 *   ③ `receiptOf()` —— 一行回执（字数/条目数/被跳过与被截断的条数），
 *      让"导出成功但少了 12 个实体"这件事在回执里就有名字。
 *
 * 【★ 五条硬纪律（每条都对应一种会真实发生的坏结果）】
 *   ① **只用 status==='ok' 的章节**：stale 章节是"旧摘要"，拿它冒充新剧情是本模块
 *      最坏的失败模式（导出包看着完整，内容全是过期结论，且新档里没人能发现）。
 *      没有 ok 章节时**退化**到高 salience 事件，并在正文里写明"暂无有效章节"。
 *   ② **key 为空的实体整条跳过并计数**：世界书条目靠 key 触发，key 空数组 = 永不触发
 *      的僵尸条目 —— 它占着版面、看着有内容，实际一次都不会被注入。
 *   ③ **uid 必须与它的键一致**：ST 导入后按 uid 排序/去重，键是 "3" 而 uid 是 7
 *      会让条目顺序错乱且导出再导入一次就分叉。
 *   ④ **只导仍有效的认知差**（`invalidAtFloor === undefined`）：已被推翻的秘密写进
 *      新档 = 把"她其实早就知道了"当成"她不知道"，直接污染下一季的推理。
 *   ⑤ **截断如实留痕**：单条内容超上限时截断并写"…（已截断 N 字）"，
 *      静默丢会让作者以为那部分本来就不存在。
 *
 * 【出处】机制吸收 memograph（SillyTavern 网状记忆扩展）seasonExport.ts：
 *   章节优先的总览 / 实体频次排序 / 认知差与未回收伏笔分节 / 世界书条目结构
 *   （uid·key·comment·content·constant·selective·order·position）。
 *   **不照搬**它的 ProjectedGraph（Map 形态）与类型：本仓传数组（存储单元是 entries），
 *   这里做一层归一（`_norm`），Map 与数组都收。
 *   也**不照搬**它的 40 条上限硬编码 —— 上限可注入，默认 40。
 * ============================================================ */
'use strict';
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        var api = factory();
        /* ★ 挂载必须用全仓被机器认得的字面前缀（`_consumption_lib` 只认 window./global./globalThis.）。 */
        if (typeof globalThis !== 'undefined') {
            globalThis.LonShaSeasonExport = api;
        } else {
            root.LonShaSeasonExport = api;
        }
    }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    var VERSION = '3.490.0';

    /** 最多导出多少个核心实体（可注入）。 */
    var MAX_ENTITIES = 40;
    /** 单条世界书内容的上限字符数（超了截断并留痕）。 */
    var MAX_ENTRY_CHARS = 1500;
    /** 退化总览里最多列多少条高 salience 事件。 */
    var MAX_FALLBACK_EVENTS = 20;
    /** 退化的门槛：salience >= 0.7 才算"重要事件"。 */
    var SALIENCE_FLOOR = 0.7;
    var KIND_LABELS = { character: '角色', person: '角色', item: '物品', location: '地点', faction: '组织', concept: '概念' };
    /* 三种"认知差"边：这三类东西是换季时最该继承的 —— 它们决定下一季谁被误导。 */
    var GAP_LABELS = { UNAWARE_OF: '尚不知晓', MISBELIEVES: '错误认知', CONCEALS: '隐瞒' };

    /* ---------- 归一：Map 与数组都收（本仓传数组，memograph 传 Map） ---------- */
    function _list(v) {
        if (Array.isArray(v)) return v;
        if (v && typeof v.forEach === 'function' && typeof v.size === 'number') {
            var out = [];
            v.forEach(function (x) { out.push(x); });
            return out;
        }
        return [];
    }
    function _norm(graph) {
        var g = (graph && typeof graph === 'object') ? graph : {};
        return { events: _list(g.events), entities: _list(g.entities), edges: _list(g.edges) };
    }
    function _str(v) { return (v === null || v === undefined) ? '' : String(v); }
    function _num(v) { var n = Number(v); return isFinite(n) ? n : 0; }
    /** 内容清洗：统一换行、去零宽字符、把 undefined/NaN 之类漏出来的脏串换成空。 */
    function _clean(text) {
        return _str(text)
            .replace(/\r\n?/g, '\n')
            .replace(/[\u200B-\u200D\uFEFF]/g, '')
            .replace(/\bundefined\b|\bNaN\b|\[object Object\]/g, '')
            .replace(/[ \t]+$/gm, '')
            .trim();
    }
    /** 截断并留痕（★ 纪律⑤）。 */
    function _cut(text, cap) {
        var t = _str(text);
        var limit = isFinite(Number(cap)) ? Math.max(32, Number(cap)) : MAX_ENTRY_CHARS;
        if (t.length <= limit) return { text: t, cut: 0 };
        return { text: t.slice(0, limit) + '\n…（已截断 ' + (t.length - limit) + ' 字）', cut: t.length - limit };
    }
    function _nodeName(graph, id) {
        var key = String(id);
        var ens = graph.entities;
        for (var i = 0; i < ens.length; i += 1) {
            if (ens[i] && String(ens[i].id) === key) return _clean(ens[i].name) || key;
        }
        var evs = graph.events;
        for (var j = 0; j < evs.length; j += 1) {
            if (evs[j] && String(evs[j].id) === key) return _clean(evs[j].atom) || key;
        }
        return key;
    }
    function _edgeText(graph, edge) {
        var e = edge || {};
        var tail = _clean(e.detail) ? '；' + _clean(e.detail) : '';
        return _nodeName(graph, e.fromId) + ' → ' + _nodeName(graph, e.toId) + '：' + (_clean(e.label) || _clean(e.kind)) + tail;
    }
    function _gapText(graph, edge) {
        return (GAP_LABELS[_str(edge && edge.kind)] || _clean(edge && edge.kind)) + '：' + _edgeText(graph, edge);
    }
    function _loopText(event) {
        var lp = (event && event.openLoop) || {};
        return _clean(lp.description) + '；触发条件：' + (_clean(lp.triggerCondition) || '未注明')
            + '；来源楼层：' + _num(event && event.floorId);
    }

    /** 认知差与秘密：只取**仍有效**的三种边（★ 纪律④）。 */
    function gapsOf(graphLike) {
        var g = _norm(graphLike);
        return g.edges.filter(function (e) {
            if (!e) return false;
            if (e.invalidAtFloor !== undefined && e.invalidAtFloor !== null) return false;
            return Object.prototype.hasOwnProperty.call(GAP_LABELS, _str(e.kind));
        });
    }
    /** 未回收伏笔：openLoop.status === 'open'，按楼层升序（叙事顺序，不是分数顺序）。 */
    function openLoopsOf(graphLike) {
        var g = _norm(graphLike);
        return g.events.filter(function (e) {
            return e && e.openLoop && _str(e.openLoop.status) === 'open';
        }).sort(function (a, b) { return _num(a.floorId) - _num(b.floorId); });
    }
    /**
     * 实体频次排序：出场次数（作为 actor/target 出现在事件里）降序，
     * 并列时按**名字**升序 —— 并列必须有序，否则每次导出的条目顺序都在抖，
     * 用户会以为"导出结果不稳定"。
     */
    function rankEntities(graphLike, limit) {
        var g = _norm(graphLike);
        var cap = isFinite(Number(limit)) ? Math.max(1, Number(limit)) : MAX_ENTITIES;
        var freq = {};
        g.events.forEach(function (e) {
            if (!e) return;
            _list(e.actorIds).concat(_list(e.targetIds)).forEach(function (id) {
                var k = String(id);
                freq[k] = (freq[k] || 0) + 1;
            });
        });
        return g.entities.filter(function (en) { return en && en.id !== undefined && en.id !== null; })
            .map(function (en) { return { entity: en, count: freq[String(en.id)] || 0 }; })
            .sort(function (a, b) {
                if (b.count !== a.count) return b.count - a.count;
                var na = _clean(a.entity.name) || String(a.entity.id);
                var nb = _clean(b.entity.name) || String(b.entity.id);
                return na < nb ? -1 : (na > nb ? 1 : 0);
            })
            .slice(0, cap)
            .map(function (x) { return x.entity; });
    }

    /**
     * 剧情章节总览。
     * ★ 纪律①：**只用 ok 章节**。stale/invalid 章节一律不进正文（它们是旧摘要）。
     */
    function overviewOf(graphLike, chapters, opts) {
        var o = (opts && typeof opts === 'object') ? opts : {};
        var g = _norm(graphLike);
        var list = _list(chapters).filter(function (c) { return c && _str(c.status) === 'ok'; })
            .sort(function (a, b) { return _num(a.floorStart) - _num(b.floorStart); });
        if (list.length) {
            return list.map(function (c) {
                var changes = _list(c.netStateChanges).map(_clean).filter(Boolean);
                return '### ' + (_clean(c.title) || '(无题)') + '（楼层 ' + _num(c.floorStart) + '–' + _num(c.floorEnd) + '）\n'
                    + '时间跨度：' + (_clean(c.storyTimeSpan) || '未注明') + '\n\n'
                    + (_clean(c.summary) || '（无摘要）') + '\n\n'
                    + '净状态变化：' + (changes.length ? changes.join('；') : '无');
            }).join('\n\n');
        }
        /* 退化路径：没有 ok 章节 ⇒ 用高 salience 事件顶上，并**明说**这是退化（不假装是章节）。 */
        var floor = isFinite(Number(o.salienceFloor)) ? Number(o.salienceFloor) : SALIENCE_FLOOR;
        var maxEv = isFinite(Number(o.maxFallbackEvents)) ? Math.max(1, Number(o.maxFallbackEvents)) : MAX_FALLBACK_EVENTS;
        var events = g.events.filter(function (e) { return e && _num(e.salience) >= floor; })
            .sort(function (a, b) { return (_num(b.salience) - _num(a.salience)) || (_num(a.floorId) - _num(b.floorId)); })
            .slice(0, maxEv)
            .sort(function (a, b) { return _num(a.floorId) - _num(b.floorId); });
        if (!events.length) return '暂无有效章节或重要事件。';
        return '暂无有效章节，重要事件如下：\n' + events.map(function (e) {
            var st = _clean(e.storyTime) ? '（' + _clean(e.storyTime) + '）' : '';
            return '- 楼层 ' + _num(e.floorId) + st + '：[' + (_clean(e.modality) || 'FACT') + '] ' + (_clean(e.atom) || '(空)');
        }).join('\n');
    }

    /** 单实体小节：种类/别名/摘要 + 当前有效状态（STATE 边且未被作废）。 */
    function entityBlock(graphLike, entity) {
        var g = _norm(graphLike);
        var en = entity || {};
        var id = String(en.id);
        var states = g.edges.filter(function (e) {
            if (!e) return false;
            if (_str(e.kind) !== 'STATE') return false;
            if (e.invalidAtFloor !== undefined && e.invalidAtFloor !== null) return false;
            return String(e.fromId) === id || String(e.toId) === id;
        });
        var aliases = _list(en.aliases).map(_clean).filter(Boolean);
        return '种类：' + (KIND_LABELS[_str(en.kind)] || _clean(en.kind) || '未注明') + '\n'
            + '别名：' + (aliases.length ? aliases.join('、') : '无') + '\n'
            + '摘要：' + (_clean(en.summary) || '无') + '\n'
            + '当前有效状态：' + (states.length ? '\n' + states.map(function (e) { return '- ' + _edgeText(g, e); }).join('\n') : '无');
    }

    /** 三节的公共文本（Markdown 与世界书条目 0 都用它，保证两边口径一致）。 */
    function sectionsOf(graphLike, chapters, opts) {
        var g = _norm(graphLike);
        var gaps = gapsOf(g);
        var loops = openLoopsOf(g);
        return {
            overview: '## 剧情章节总览\n\n' + overviewOf(g, chapters, opts),
            gaps: '## 当前认知差与秘密\n\n' + (gaps.length ? gaps.map(function (e) { return '- ' + _gapText(g, e); }).join('\n') : '无。'),
            loops: '## 未回收伏笔\n\n' + (loops.length ? loops.map(function (e) { return '- ' + _loopText(e); }).join('\n') : '无。'),
            gapCount: gaps.length,
            loopCount: loops.length
        };
    }

    /**
     * 人读的换季继承包（Markdown）。
     * @param {object} graphLike {events, entities, edges}（数组或 Map 皆可）
     * @param {Array} chapters 章节（只有 status==='ok' 的进正文）
     * @param {{characterName?:string, maxEntities?:number, maxEntryChars?:number}} [opts]
     * @returns {string}
     */
    function buildHandoverMarkdown(graphLike, chapters, opts) {
        var o = (opts && typeof opts === 'object') ? opts : {};
        var g = _norm(graphLike);
        var sec = sectionsOf(g, chapters, o);
        var ents = rankEntities(g, o.maxEntities);
        var name = _clean(o.characterName);
        var head = '# 新季存档继承包' + (name ? ' · ' + name : '');
        var body = ents.length ? ents.map(function (en) {
            return '### ' + (_clean(en.name) || String(en.id)) + '\n\n' + _cut(entityBlock(g, en), o.maxEntryChars).text;
        }).join('\n\n') : '无。';
        return [head, sec.overview, '## 核心角色与实体当前状态\n\n' + body, sec.gaps, sec.loops].join('\n\n');
    }

    /**
     * SillyTavern 世界书 JSON（可直接导入）。
     * 结构：{entries: {"<uid>": {uid,key,keysecondary,comment,content,constant,selective,disable,order,position}}}
     * ★ 纪律②③：key 空的实体**整条跳过**；uid 与键严格一致。
     * @returns {{json:string, entries:number, skipped:number, cut:number}}
     */
    function buildWorldInfoJson(graphLike, chapters, opts) {
        var o = (opts && typeof opts === 'object') ? opts : {};
        var g = _norm(graphLike);
        var sec = sectionsOf(g, chapters, o);
        var ents = rankEntities(g, o.maxEntities);
        var loops = openLoopsOf(g);
        var gaps = gapsOf(g);
        var name = _clean(o.characterName);
        var entries = {};
        var skipped = 0;
        var cutChars = 0;
        /* 条目 0：常驻总览（constant=true 恒注入；selective=false 不参与关键词筛选）。 */
        var head = [name ? '角色：' + name : '', sec.overview, sec.gaps, sec.loops].filter(Boolean).join('\n\n');
        var headCut = _cut(head, o.maxEntryChars);
        cutChars += headCut.cut;
        entries['0'] = {
            uid: 0, key: [], keysecondary: [], comment: '前季总览与未决伏笔',
            content: headCut.text, constant: true, selective: false, disable: false, order: 100, position: 0
        };
        var related = function (entity, id) {
            if (String(id) === String(entity.id)) return true;
            var evs = g.events;
            for (var i = 0; i < evs.length; i += 1) {
                var e = evs[i];
                if (e && String(e.id) === String(id)) {
                    return _list(e.actorIds).concat(_list(e.targetIds)).some(function (x) { return String(x) === String(entity.id); });
                }
            }
            return false;
        };
        ents.forEach(function (en) {
            var keys = [];
            var seen = {};
            [_clean(en.name)].concat(_list(en.aliases).map(_clean)).forEach(function (k) {
                if (!k || seen[k]) return;
                seen[k] = 1;
                keys.push(k);
            });
            if (!keys.length) { skipped += 1; return; }   // ★ 纪律②：key 空 = 永不触发的僵尸条目
            var relLoops = loops.filter(function (ev) {
                if (related(en, ev && ev.id)) return true;
                return g.edges.some(function (edge) {
                    if (!edge) return false;
                    if (edge.invalidAtFloor !== undefined && edge.invalidAtFloor !== null) return false;
                    var from = String(edge.fromId);
                    var to = String(edge.toId);
                    var me = String(en.id);
                    var evId = String(ev && ev.id);
                    return (from === me && to === evId) || (to === me && from === evId);
                });
            });
            var relGaps = gaps.filter(function (edge) { return related(en, edge.fromId) || related(en, edge.toId); });
            var body = [
                '实体：' + (_clean(en.name) || String(en.id)) + '\n' + entityBlock(g, en),
                '未决伏笔：' + (relLoops.length ? '\n' + relLoops.map(function (ev) { return '- ' + _loopText(ev); }).join('\n') : '无'),
                '认知差与秘密：' + (relGaps.length ? '\n' + relGaps.map(function (edge) { return '- ' + _gapText(g, edge); }).join('\n') : '无')
            ].join('\n\n');
            var c = _cut(body, o.maxEntryChars);
            cutChars += c.cut;
            var uid = Object.keys(entries).length;   // 0 已占位 ⇒ 从 1 起，且与键严格一致（★ 纪律③）
            entries[String(uid)] = {
                uid: uid, key: keys, keysecondary: [], comment: _clean(en.name) || String(en.id),
                content: c.text, constant: false, selective: true, disable: false, order: 100 + uid, position: 0
            };
        });
        return { json: JSON.stringify({ entries: entries }, null, 2), entries: Object.keys(entries).length, skipped: skipped, cut: cutChars };
    }

    /** 一行回执：让"导出成功但少了 12 个实体"这件事有名字。 */
    function receiptOf(md, wi) {
        var mdText = _str(md);
        var w = (wi && typeof wi === 'object') ? wi : {};
        var parts = ['换季包 ' + mdText.length + ' 字'];
        if (w.entries !== undefined) {
            parts.push('世界书 ' + _num(w.entries) + ' 条');
            if (_num(w.skipped)) parts.push('跳过 ' + _num(w.skipped) + ' 个无名字实体（key 空 ⇒ 永不触发）');
            if (_num(w.cut)) parts.push('截断 ' + _num(w.cut) + ' 字');
        }
        return parts.join('，');
    }

    return Object.freeze({
        VERSION: VERSION,
        MAX_ENTITIES: MAX_ENTITIES,
        MAX_ENTRY_CHARS: MAX_ENTRY_CHARS,
        MAX_FALLBACK_EVENTS: MAX_FALLBACK_EVENTS,
        SALIENCE_FLOOR: SALIENCE_FLOOR,
        KIND_LABELS: Object.freeze(KIND_LABELS),
        GAP_LABELS: Object.freeze(GAP_LABELS),
        rankEntities: rankEntities,
        gapsOf: gapsOf,
        openLoopsOf: openLoopsOf,
        overviewOf: overviewOf,
        entityBlock: entityBlock,
        sectionsOf: sectionsOf,
        buildHandoverMarkdown: buildHandoverMarkdown,
        buildWorldInfoJson: buildWorldInfoJson,
        receiptOf: receiptOf
    });
});
