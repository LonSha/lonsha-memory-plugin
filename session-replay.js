/* ============================================================
 * session-replay.js — [L30-FA10] 会话回放（按楼层步进 / 停住 / 从停住处继续）
 * ------------------------------------------------------------
 * 【这一刀治的是什么】
 *   本仓已有 replay-page.js（Q19，L29-EA1）：它能把**某一层**的角色记忆摊开，
 *   给条目标来源、分「当时以为 / 后来知道」、按预算裁剪。缺的是**会话**：
 *     ① 从第 1 层走到第 N 层，一步一步往前（往后）翻；
 *     ② 能停住，停住之后不许偷偷又往前走（停 == 停）；
 *     ③ 从停住的那一层**继续**，而不是从头再来；
 *     ④ 走过的路（played）与停在哪一层要能落盘，下次打开接着看。
 *
 * 【口径（三条）】
 *   ① **状态只能由事件日志产生**：每次步进/停/继续都记成一条事件，verify 拿事件
 *      从头重放一遍，重放结果必须与当前状态逐项相同。否则「我是走过来的」就只是
 *      一句自我描述。
 *   ② **停就是停**：stopped 为真时步进一律拒绝（reason=stopped），要继续必须先 resume。
 *   ③ **边界不赖给别人**：到第一层还要往前、到最后一层还要往后，都返回只读的
 *      at-start / at-end，并保持状态不变（不是「悄悄停在原地但说走到了」）。
 *
 * 【五档 face（互不冒名）】
 *   absent   —— 一层都没有（不是「看完了」）
 *   idle     —— 打开了但一步没走（不是「回到起点」）
 *   playing  —— 走到了某一层，后面还有路
 *   stopped  —— 停住了（stopAt 就是当前层）
 *   at-end   —— 已经到最后一层
 *
 * 【确定性】不读系统时钟、不用随机数、不用正则。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaSessionReplay = factory();
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    var VERSION = '1.0.0-l30fa10';
    var KIND = 'session_replay';
    var MAX_FLOORS = 20000;

    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v === null || v === undefined ? '' : String(v); }
    function numOf(v) {
        if (v === null || v === undefined || v === '') return null;
        var n = Number(v);
        return isFinite(n) ? n : null;
    }
    function intOf(v, d) { var n = numOf(v); return n === null ? d : Math.floor(n); }

    /* 楼层表：只收整数，去重、升序；超过 MAX_FLOORS 直接截断并在 selfCheck 里点名。 */
    function floorsOf(raw) {
        var list = listOf(raw);
        var out = [];
        var dropped = 0;
        for (var i = 0; i < list.length; i++) {
            var n = numOf(list[i]);
            if (n === null) { dropped++; continue; }
            var f = Math.floor(n);
            if (out.indexOf(f) < 0) out.push(f);
        }
        out.sort(function (a, b) { return a - b; });
        if (out.length > MAX_FLOORS) out = out.slice(0, MAX_FLOORS);
        return { floors: out, dropped: dropped };
    }

    function idxOf(floors, f) {
        for (var i = 0; i < floors.length; i++) if (floors[i] === f) return i;
        return -1;
    }

    /* 事件只能有四类：open / step / stop / resume。别的都不认（不猜）。 */
    function apply(state, ev) {
        var e = objOf(ev) || {};
        var op = textOf(e.op);
        var floors = listOf(state.floors);
        /* 状态是整份继承的：只改这几格，其余（floors / frames / initial）必须原样带下去。
           上一版漏了这一步，return 回来的 state 只剩五个字段 —— 这正是『读到的不是结果』的同一族错误。 */
        var s = {};
        for (var k in state) { if (Object.prototype.hasOwnProperty.call(state, k)) s[k] = state[k]; }
        s.cursor = state.cursor;
        s.played = listOf(state.played).slice();
        s.stopped = state.stopped === true;
        s.stopAt = state.stopAt;
        s.events = listOf(state.events).slice();
        if (op === 'step') {
            if (s.stopped) return { ok: false, reason: 'stopped', state: s };
            if (!floors.length) return { ok: false, reason: 'no-floors', state: s };
            var dir = textOf(e.dir) === 'prev' ? 'prev' : 'next';
            var cur = s.cursor === null ? -1 : idxOf(floors, s.cursor);
            if (dir === 'next' && s.cursor !== null && cur === floors.length - 1) return { ok: false, reason: 'at-end', state: s };
            if (dir === 'next' && s.cursor === null && !floors.length) return { ok: false, reason: 'at-end', state: s };
            if (dir === 'prev' && (s.cursor === null || cur === 0)) return { ok: false, reason: 'at-start', state: s };
            var to = dir === 'next' ? floors[s.cursor === null ? 0 : cur + 1] : floors[cur - 1];
            s.cursor = to;
            if (s.played.indexOf(to) < 0) s.played.push(to);
            s.events.push({ op: 'step', dir: dir, to: to });
            return { ok: true, reason: 'stepped', state: s, at: to };
        }
        if (op === 'stop') {
            if (s.cursor === null) return { ok: false, reason: 'nothing-to-stop', state: s };
            if (s.stopped && s.stopAt === s.cursor) return { ok: true, reason: 'already-stopped', state: s, stopAt: s.stopAt };
            s.stopped = true;
            s.stopAt = s.cursor;
            s.events.push({ op: 'stop', at: s.cursor });
            return { ok: true, reason: 'stopped-here', state: s, stopAt: s.cursor };
        }
        if (op === 'resume') {
            if (!s.stopped) return { ok: false, reason: 'not-stopped', state: s };
            s.stopped = false;
            var from = s.stopAt;
            s.stopAt = null;
            s.events.push({ op: 'resume', from: from });
            return { ok: true, reason: 'resumed', state: s, resumedAt: from };
        }
        return { ok: false, reason: 'unknown-op', state: s };
    }

    function open(input) {
        var inp = objOf(input) || {};
        var ff = floorsOf(inp.floors);
        var frames = {};
        var rawFrames = listOf(inp.frames);
        for (var i = 0; i < rawFrames.length; i++) {
            var fr = objOf(rawFrames[i]) || {};
            var f = numOf(fr.floor);
            if (f === null) continue;
            /* 只记真能走到的楼层：表里没有的楼层不存帧（存了也永远看不到）。 */
            if (ff.floors.indexOf(Math.floor(f)) < 0) continue;
            frames[Math.floor(f)] = listOf(fr.lines).length;
        }
        var start = numOf(inp.start);
        var cursor = null;
        var played = [];
        if (start !== null && ff.floors.length && idxOf(ff.floors, Math.floor(start)) >= 0) {
            cursor = Math.floor(start);
            played = [cursor];
        }
        return {
            kind: KIND, version: VERSION,
            floors: ff.floors, droppedFloors: ff.dropped, frames: frames,
            cursor: cursor, played: played, stopped: false, stopAt: null,
            /* start 是入口参数，不是一步动作：把它记成 initial，日志留空。
               上一版把 start 也当一事件写入，重放时等于多走一步，自证必红。 */
            initial: cursor,
            events: []
        };
    }

    function step(state, dir) {
        var st = objOf(state);
        if (!st || st.kind !== KIND) return { ok: false, reason: 'no-session', state: null };
        return apply(st, { op: 'step', dir: textOf(dir) === 'prev' ? 'prev' : 'next' });
    }
    function stop(state) {
        var st = objOf(state);
        if (!st || st.kind !== KIND) return { ok: false, reason: 'no-session', state: null };
        return apply(st, { op: 'stop' });
    }
    function resume(state) {
        var st = objOf(state);
        if (!st || st.kind !== KIND) return { ok: false, reason: 'no-session', state: null };
        return apply(st, { op: 'resume' });
    }

    function stateOf(state) {
        var st = objOf(state) || {};
        var floors = listOf(st.floors);
        var played = listOf(st.played);
        var cursor = numOf(st.cursor);
        var res = {
            kind: KIND, version: VERSION, face: 'absent', why: 'no-floors',
            total: floors.length, played: played.length, at: cursor,
            remaining: 0, progress: 0, stopped: st.stopped === true, stopAt: numOf(st.stopAt),
            lines: null, text: ''
        };
        if (!floors.length) { res.text = '一层都没有：不是「看完了」，是没给楼层表。'; return res; }
        var cur = cursor === null ? -1 : idxOf(floors, cursor);
        res.remaining = cur < 0 ? floors.length : Math.max(0, floors.length - 1 - cur);
        res.progress = played.length / floors.length;
        var frames = objOf(st.frames) || {};
        if (cursor !== null && frames[String(cursor)] !== undefined) res.lines = frames[String(cursor)];
        if (res.stopped) { res.face = 'stopped'; res.why = 'paused-here'; }
        else if (cursor === null) { res.face = 'idle'; res.why = 'not-started'; }
        else if (cur === floors.length - 1) { res.face = 'at-end'; res.why = 'reached-last-floor'; }
        else { res.face = 'playing'; res.why = 'walking'; }
        res.text = stateLine(res);
        return res;
    }

    function stateLine(res) {
        var r = objOf(res) || {};
        var f = textOf(r.face);
        if (f === 'absent') return '一层都没有：不是「看完了」，是没给楼层表。';
        if (f === 'idle') return '已打开 ' + textOf(r.total) + ' 层，但一步没走（不是「回到起点」）。';
        if (f === 'stopped') return '停在第 ' + textOf(r.stopAt) + ' 层：要继续得先说继续，本页不会自己往前翻。';
        if (f === 'at-end') return '到最后一层（第 ' + textOf(r.at) + ' 层）：后面没路了，往前翻会返回 at-end。';
        if (f === 'playing') return '现在在第 ' + textOf(r.at) + ' 层，已走过 ' + textOf(r.played) + ' / ' + textOf(r.total) + ' 层，后面还有 ' + textOf(r.remaining) + ' 层。';
        return '未量。';
    }

    /* ------------------------------------------------------------
     * verify：拿事件日志从头重放一遍，结果必须与当前状态逐项相同。
     * ------------------------------------------------------------ */
    function verify(state) {
        var P = [];
        var st = objOf(state);
        if (!st) return { ok: false, problems: ['session-absent'] };
        if (st.kind !== KIND) P.push('kind-drift');
        var floors = listOf(st.floors);
        var played = listOf(st.played);
        var events = listOf(st.events);

        /* 1. 楼层表本身 */
        for (var i = 0; i < floors.length; i++) {
            if (typeof floors[i] !== 'number' || !isFinite(floors[i])) P.push('floor-not-number');
            if (i > 0 && floors[i] <= floors[i - 1]) P.push('floors-not-ascending:' + floors[i]);
        }
        /* 2. 走过的路 */
        var seen = {};
        for (var j = 0; j < played.length; j++) {
            if (seen[played[j]]) P.push('played-dup:' + played[j]);
            seen[played[j]] = true;
            if (idxOf(floors, played[j]) < 0) P.push('played-not-a-floor:' + played[j]);
        }
        var cursor = numOf(st.cursor);
        if (cursor !== null) {
            if (idxOf(floors, cursor) < 0) P.push('cursor-not-a-floor');
            if (!seen[cursor]) P.push('cursor-not-played');
        } else if (played.length) P.push('played-without-cursor');
        /* 3. 停住面 */
        var stopAt = numOf(st.stopAt);
        if (st.stopped === true) {
            if (stopAt === null) P.push('stopped-without-stopAt');
            else if (stopAt !== cursor) P.push('stopAt-not-cursor');
        } else if (st.stopAt !== null && st.stopAt !== undefined) P.push('stopAt-without-stopped');
        /* 4. 帧与当前层 */
        var frames = objOf(st.frames) || {};
        if (cursor !== null) {
            var k = String(cursor);
            if (frames[k] !== undefined && (typeof frames[k] !== 'number' || !isFinite(frames[k]))) P.push('frame-lines-not-number');
        }
        /* 5. 重放事件日志 */
        if (st.initial !== undefined) {
            /* 事件日志为空也要重放：清空日志必须当场翻红，否则「走过的路」就只是一句自称。 */
            var re = open({ floors: floors, start: st.initial });
            for (var e = 0; e < events.length; e++) {
                var ev = objOf(events[e]) || {};
                var out = apply(re, { op: textOf(ev.op), dir: textOf(ev.dir) });
                if (!out.ok) { P.push('event-rejected:' + textOf(ev.op) + ':' + textOf(out.reason)); break; }
                re = out.state;
            }
            if (re.cursor !== cursor) P.push('replay-cursor-drift');
            if (re.played.join(',') !== played.join(',')) P.push('replay-played-drift');
            if ((re.stopped === true) !== (st.stopped === true)) P.push('replay-stopped-drift');
            if (numOf(re.stopAt) !== stopAt) P.push('replay-stopAt-drift');
        }
        return { ok: P.length === 0, problems: P };
    }

    function exportText(state) {
        var st = objOf(state) || {};
        var s = stateOf(st);
        var lines = [];
        lines.push('kind=' + KIND + ' face=' + textOf(s.face) + ' at=' + textOf(s.at) + ' played=' + textOf(s.played) + '/' + textOf(s.total) + ' stopped=' + (s.stopped ? 'true' : 'false'));
        var floors = listOf(st.floors);
        for (var i = 0; i < floors.length; i++) {
            var mark = floors[i] === s.at ? '>' : ' ';
            var frames = objOf(st.frames) || {};
            var n = frames[String(floors[i])];
            lines.push(mark + ' floor ' + floors[i] + (n === undefined ? '' : ' (' + n + ' lines)'));
        }
        return lines.join(String.fromCharCode(10));
    }

    var api = Object.freeze({
        VERSION: VERSION, KIND: KIND,
        open: open, step: step, stop: stop, resume: resume, stateOf: stateOf,
        stateLine: stateLine, verify: verify, exportText: exportText
    });
    return api;
}));
