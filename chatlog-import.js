/* ============================================================
 * chatlog-import.js — [L30-FA11] 聊天记录导入（解析 / 分段 / 去重 / 映射预演 / 撤销单）
 * ------------------------------------------------------------
 * 【这一刀治的是什么】
 *   本仓能把「档案 / 归档」导进来（import-pipeline、import-adjudication），也能把
 *   模型吐的载荷收成档案行（dossier-parse）。但玩家手里最常见的东西没人收：
 *   **一整段聊天记录**。实测缺三件事：
 *     ① 说话人归并：同一人连着几行是一段，不是一行一段；
 *     ② 重复段：群里复读、贴了两遍的记录，导进去就是两条一样的记忆；
 *     ③ 映射预演：先让人看见「哪几段会变成记忆、哪几段被当成重复」，再决定要不要写。
 *
 * 【口径（四条）】
 *   ① **没归到人的行**不算段：计入 loose 并逐行点名，不假装它是一句「未知角色」的台词。
 *   ② **去重按归一文本**（折叠空白）：先出现的那段留下，后面的标 duplicateOf，
 *      且它不进入映射表（预演里就看得见）。
 *   ③ **本内核不写任何东西**：applied 恒 false，映射表只是预演；undo 给的是
 *      「如果真写了，撤回要撤哪几条」的清单，而不是真的撤。
 *   ④ **两端都自证**：verify 重算计数/去重/映射；verifyUndo 验撤销单恰好是被创建的那批。
 *
 * 【五档 face（互不冒名）】
 *   absent    —— 一段文本都没给（不是「全都重复」）
 *   unparsed  —— 有行但一句都没归到人（不是「没有新内容」）
 *   partial   —— 归上了人，但有行没归上（逐行点名）
 *   deduped   —— 分段全被判成重复（一行新的都没有）
 *   ok        —— 有新的段可以映成记忆
 *
 * 【确定性】不读系统时钟、不用随机数、不用正则。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaChatlogImport = factory();
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    var VERSION = '1.0.0-l30fa11';
    var KIND = 'chatlog_import';
    var MAX_SPEAKER = 24;
    var PREVIEW_MAX = 40;

    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v === null || v === undefined ? '' : String(v); }
    function intOf(v, d) { var n = Number(v); return isFinite(n) ? Math.floor(n) : d; }

    /* 折叠空白：去重与预览都用同一套口径，先折再比。 */
    function normText(s) {
        var src = textOf(s);
        var out = '';
        var space = false;
        for (var i = 0; i < src.length; i++) {
            var ch = src.charAt(i);
            if (ch === ' ' || ch === '	' || ch === String.fromCharCode(13)) { space = true; continue; }
            if (space && out.length) out += ' ';
            space = false;
            out += ch;
        }
        return out.trim();
    }
    function clip(s, n) {
        var t = textOf(s);
        return t.length <= n ? t : t.slice(0, n);
    }

    /* 行首是不是一个说话人：冒号（中英）前面那段短、且不含句读 —— 只认这两种分隔。 */
    function splitLine(line) {
        var t = textOf(line);
        var cut = -1;
        for (var i = 0; i < t.length; i++) {
            var c = t.charAt(i);
            if (c !== ':' && c !== String.fromCharCode(65306)) continue;
            /* 网址 / 时间的冒号：冒号后面紧跟着数字或斜线，不当分隔符 */
            var nxt = t.charAt(i + 1);
            if (nxt === String.fromCharCode(47) || nxt === String.fromCharCode(47)) continue;
            cut = i;
            break;
        }
        if (cut <= 0) return { speaker: '', body: t };
        var head = t.slice(0, cut).trim();
        var body = t.slice(cut + 1).trim();
        if (!head || !body) return { speaker: '', body: t };
        if (head.length > MAX_SPEAKER) return { speaker: '', body: t };
        for (var k = 0; k < head.length; k++) {
            var ch = head.charAt(k);
            if (ch === String.fromCharCode(12290) || ch === String.fromCharCode(65292) || ch === ' ' || ch === String.fromCharCode(65281)) return { speaker: '', body: t };
        }
        return { speaker: head, body: body };
    }

    function linesOf(text) {
        var raw = textOf(text).split(String.fromCharCode(10));
        var out = [];
        for (var i = 0; i < raw.length; i++) {
            var t = raw[i];
            if (t.charAt(t.length - 1) === String.fromCharCode(13)) t = t.slice(0, t.length - 1);
            out.push(t);
        }
        return out;
    }

    /* ------------------------------------------------------------
     * plan({ text }) —— 一次完整预演：分段 / 去重 / 映射表 / 撤销单。
     * ------------------------------------------------------------ */
    function plan(input) {
        var inp = objOf(input) || {};
        var text = textOf(inp.text);
        var result = {
            kind: KIND, version: VERSION, applied: false,
            face: 'absent', why: 'no-text',
            knownKeys: [],
            counts: { lines: 0, blank: 0, loose: 0, segments: 0, created: 0, duplicates: 0, chars: 0 },
            segments: [], duplicates: [], loose: [], mapping: [],
            preview: ''
        };
        if (!text.trim()) { result.preview = ''; return result; }

        var lines = linesOf(text);
        var segs = [];
        var cur = null;
        var loose = [];
        var blank = 0;
        for (var i = 0; i < lines.length; i++) {
            var ln = lines[i];
            if (!ln.trim()) { blank++; continue; }
            var sp = splitLine(ln);
            if (!sp.speaker) { loose.push({ line: i + 1, text: clip(normText(ln), PREVIEW_MAX) }); continue; }
            if (!cur || cur.speaker !== sp.speaker) {
                cur = { speaker: sp.speaker, lines: 0, chars: 0, parts: [], firstLine: i + 1 };
                segs.push(cur);
            }
            cur.lines += 1;
            cur.chars += sp.body.length;
            cur.parts.push(sp.body);
        }

        /* known：已经在记忆里的归一文本。命中的段不会被当新段（这是「同一份记录导两遍」的防线）。 */
        var knownKeys = [];
        var rawKnown = listOf(inp.known);
        for (var kk = 0; kk < rawKnown.length; kk++) {
            var kn = normText(rawKnown[kk]);
            if (kn && knownKeys.indexOf(kn) < 0) knownKeys.push(kn);
        }
        knownKeys.sort();
        var knownSet = {};
        for (var ks = 0; ks < knownKeys.length; ks++) knownSet[knownKeys[ks]] = true;

        var segments = [];
        var seen = {};
        var duplicates = [];
        var created = [];
        for (var j = 0; j < segs.length; j++) {
            var s = segs[j];
            var body = s.parts.join(' ');
            var key = normText(body);
            var id = 'seg' + (j + 1);
            var seg = {
                id: id, speaker: s.speaker, lines: s.lines, chars: s.chars,
                floor: j + 1, firstLine: s.firstLine,
                key: key, duplicateOf: '', origin: ''
            };
            if (knownSet[key]) { seg.duplicateOf = ''; seg.origin = 'memory'; duplicates.push(seg); }
            else if (seen[key]) { seg.duplicateOf = seen[key]; seg.origin = 'text'; duplicates.push(seg); }
            else { seen[key] = id; created.push(seg); }
            segments.push(seg);
        }

        var mapping = created.map(function (s) {
            return { id: s.id, kind: 'event', speaker: s.speaker, floor: s.floor, chars: s.chars, text: s.text === undefined ? '' : s.text };
        });
        /* 映射行的正文只给预演用的短切片：真导入时才由调用方按 id 去取原文。 */
        for (var m = 0; m < mapping.length; m++) {
            var src = segs[m] || null;
            mapping[m].preview = clip(normText(src ? src.parts.join(' ') : ''), PREVIEW_MAX);
        }

        var totalChars = 0;
        for (var c0 = 0; c0 < segments.length; c0++) totalChars += segments[c0].chars;

        result.counts = {
            lines: lines.length, blank: blank, loose: loose.length,
            segments: segments.length, created: created.length, duplicates: duplicates.length,
            chars: totalChars
        };
        result.segments = segments.map(function (s) {
            return { id: s.id, speaker: s.speaker, lines: s.lines, chars: s.chars, floor: s.floor, duplicateOf: s.duplicateOf, origin: s.origin, key: s.key };
        });
        result.duplicates = duplicates.map(function (s) { return { id: s.id, duplicateOf: s.duplicateOf, origin: s.origin, floor: s.floor }; });
        result.knownKeys = knownKeys;
        result.loose = loose;
        result.mapping = mapping;

        if (!segments.length) { result.face = 'unparsed'; result.why = 'no-segment'; }
        else if (!created.length) { result.face = 'deduped'; result.why = 'nothing-new'; }
        else if (loose.length) { result.face = 'partial'; result.why = 'some-lines-unattributed'; }
        else { result.face = 'ok'; result.why = 'ready-to-map'; }
        result.preview = mapping.map(function (x) { return x.id + ' | ' + x.speaker + ' | ' + x.preview; }).join(String.fromCharCode(10));
        return result;
    }

    /* ------------------------------------------------------------
     * undo(result) —— 「如果真写了，撤回要撤哪几条」的清单（不是真撤）。
     * ------------------------------------------------------------ */
    function undo(result) {
        var r = objOf(result);
        if (!r || r.kind !== KIND) return { ok: false, reason: 'no-plan', restored: [], restoredChars: 0 };
        var ids = listOf(r.mapping).map(function (x) { return textOf(x && x.id); }).filter(Boolean);
        if (!ids.length) return { ok: true, reason: 'nothing-to-undo', restored: [], restoredChars: 0 };
        ids.sort();
        var chars = listOf(r.mapping).reduce(function (a, x) { return a + intOf(x && x.chars, 0); }, 0);
        return { ok: true, reason: 'listed', restored: ids, restoredChars: chars };
    }

    function verifyUndo(result, undoResult) {
        var P = [];
        var r = objOf(result);
        var u = objOf(undoResult);
        if (!r || r.kind !== KIND) return { ok: false, problems: ['undo-unknown-plan'] };
        if (!u) return { ok: false, problems: ['undo-absent'] };
        var want = listOf(r.mapping).map(function (x) { return textOf(x && x.id); }).sort();
        var got = listOf(u.restored).map(textOf).sort();
        if (want.join('|') !== got.join('|')) P.push('undo-set-drift');
        var dupIds = listOf(r.duplicates).map(function (x) { return textOf(x && x.id); });
        for (var i = 0; i < got.length; i++) if (dupIds.indexOf(got[i]) >= 0) P.push('undo-includes-duplicate:' + got[i]);
        var chars = listOf(r.mapping).reduce(function (a, x) { return a + intOf(x && x.chars, 0); }, 0);
        if (intOf(u.restoredChars, -1) !== chars) P.push('undo-chars-drift');
        return { ok: P.length === 0, problems: P };
    }

    function idSetOf(rows, key) {
        var m = {};
        var list = listOf(rows);
        for (var i = 0; i < list.length; i++) {
            var id = textOf(list[i] && list[i][key || 'id']);
            if (id) m[id] = true;
        }
        return m;
    }

    /* ------------------------------------------------------------
     * verify(result) —— 重算账：分段 / 去重 / 映射 / 字数 四本账必须对得上。
     * ------------------------------------------------------------ */
    function verify(result) {
        var P = [];
        var r = objOf(result);
        if (!r) return { ok: false, problems: ['result-absent'] };
        if (r.kind !== KIND) P.push('kind-drift');
        if (r.applied !== false) P.push('applied-not-false');

        var segs = listOf(r.segments);
        var dups = listOf(r.duplicates);
        var map = listOf(r.mapping);
        var c = objOf(r.counts) || {};

        /* 1. 分段：id 唯一、楼层递增、说话人非空 */
        var seen = {};
        for (var i = 0; i < segs.length; i++) {
            var s = segs[i];
            var id = textOf(s && s.id);
            if (!id) P.push('segment-without-id');
            if (seen[id]) P.push('segment-dup:' + id);
            seen[id] = true;
            if (!textOf(s && s.speaker)) P.push('segment-without-speaker:' + id);
            if (i > 0 && intOf(s.floor, -1) <= intOf(segs[i - 1].floor, -1)) P.push('segment-floor-not-ascending:' + id);
            if (intOf(s.lines, 0) <= 0) P.push('segment-without-lines:' + id);
            if (intOf(s.chars, 0) < 0) P.push('segment-chars-negative:' + id);
        }

        /* 2. 去重：每条重复都指向一个更早的段，且它不在映射表里 */
        var mapIds = idSetOf(map);
        for (var d = 0; d < dups.length; d++) {
            var du = dups[d];
            var to = textOf(du && du.duplicateOf);
            var org = textOf(du && du.origin);
            if (org === 'memory') {
                var keyOfDup = textOf((segs.filter(function (x) { return x.id === du.id; })[0] || {}).key);
                if (listOf(r.knownKeys).indexOf(keyOfDup) < 0) P.push('duplicate-known-missing:' + textOf(du.id));
            } else if (org !== 'text') P.push('duplicate-origin-unknown:' + textOf(du.id));
            else if (!to) P.push('duplicate-without-origin:' + textOf(du.id));
            else if (!seen[to]) P.push('duplicate-origin-missing:' + to);
            else if (intOf(du.floor, 0) <= intOf((segs.filter(function (x) { return x.id === to; })[0] || {}).floor, 0)) P.push('duplicate-not-later:' + textOf(du.id));
            if (mapIds[textOf(du && du.id)]) P.push('duplicate-in-mapping:' + textOf(du.id));
        }

        /* 3. 映射表：恰好是没被判重复的那些段 */
        if (map.length + dups.length !== segs.length) P.push('segment-coverage-drift');
        for (var m = 0; m < map.length; m++) {
            var row = map[m];
            if (!mapIds[textOf(row && row.id)]) P.push('mapping-without-id');
            if (textOf(row && row.kind) !== 'event') P.push('mapping-kind-drift:' + textOf(row.id));
            if (!textOf(row && row.preview)) P.push('mapping-without-preview:' + textOf(row.id));
            if (!seen[textOf(row && row.id)]) P.push('mapping-not-a-segment:' + textOf(row.id));
        }

        /* 4. 计数与字数 */
        if (intOf(c.segments, -1) !== segs.length) P.push('segment-count-drift');
        if (intOf(c.created, -1) !== map.length) P.push('created-count-drift');
        if (intOf(c.duplicates, -1) !== dups.length) P.push('duplicate-count-drift');
        if (intOf(c.loose, -1) !== listOf(r.loose).length) P.push('loose-count-drift');
        var total = segs.reduce(function (a, x) { return a + intOf(x && x.chars, 0); }, 0);
        if (intOf(c.chars, -1) !== total) P.push('chars-drift');

        /* 5. face 与三个计数自洽 */
        var f = textOf(r.face);
        if (f === 'ok' && !map.length) P.push('face-ok-without-mapping');
        if (f === 'deduped' && map.length) P.push('face-deduped-with-mapping');
        if (f === 'unparsed' && segs.length) P.push('face-unparsed-with-segments');
        if (f === 'ok' && listOf(r.loose).length) P.push('face-ok-with-loose');
        if (f !== 'absent' && f !== 'unparsed' && f !== 'deduped' && f !== 'ok' && f !== 'partial') P.push('face-unknown');

        return { ok: P.length === 0, problems: P };
    }

    function stateLine(result) {
        var r = objOf(result) || {};
        var c = objOf(r.counts) || {};
        var f = textOf(r.face);
        if (f === 'absent') return '没给文本：不是「全都重复」，是没东西可导。';
        if (f === 'unparsed') return '有 ' + textOf(c.lines) + ' 行，但一句都没归到说话人（没有『名字: 台词』这种写法）——不导。';
        if (f === 'deduped') return '分段 ' + textOf(c.segments) + ' 段，一行新的都没有（重复 ' + textOf(c.duplicates) + ' 段，其中已在记忆里的也挡掉了）：导了等于没导。';
        if (f === 'partial') return '可导 ' + textOf(c.created) + ' 段（重复 ' + textOf(c.duplicates) + ' 段），另有 ' + textOf(c.loose) + ' 行没归到人，逐行列在下面。';
        if (f === 'ok') return '可导 ' + textOf(c.created) + ' 段 / ' + textOf(c.chars) + ' 字，重复 ' + textOf(c.duplicates) + ' 段已挡在映射表外。';
        return '未量。';
    }

    function exportText(result) {
        var r = objOf(result) || {};
        var lines = [];
        lines.push('kind=' + KIND + ' face=' + textOf(r.face) + ' applied=' + (r.applied === false ? 'false' : textOf(r.applied)));
        var map = listOf(r.mapping);
        for (var i = 0; i < map.length; i++) {
            lines.push('create ' + textOf(map[i].id) + ' | ' + textOf(map[i].speaker) + ' | floor ' + textOf(map[i].floor) + ' | ' + textOf(map[i].chars) + ' chars');
        }
        var dups = listOf(r.duplicates);
        for (var j = 0; j < dups.length; j++) lines.push('skip ' + textOf(dups[j].id) + ' | duplicate of ' + textOf(dups[j].duplicateOf));
        var c = objOf(r.counts) || {};
        lines.push('counts lines=' + textOf(c.lines) + ' segments=' + textOf(c.segments) + ' created=' + textOf(c.created) + ' duplicates=' + textOf(c.duplicates) + ' loose=' + textOf(c.loose));
        return lines.join(String.fromCharCode(10));
    }

    var api = Object.freeze({
        VERSION: VERSION, KIND: KIND,
        normText: normText, splitLine: splitLine, plan: plan,
        undo: undo, verifyUndo: verifyUndo, verify: verify,
        stateLine: stateLine, exportText: exportText
    });
    return api;
}));
