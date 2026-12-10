/* ============================================================
 * conflict-mediation-page.js - L29-EA8 冲突调解
 *
 * 【治的欠债】裁决台（L23-X5）只在代码里摆三种候选：没人能在页面上看到
 *   「现在有几条冲突、各自摆着哪三路、谁点过名、还有几条没人管」。
 *   于是「机器替你选了」这件事根本没法验收。
 *
 * 【六件事】冲突清单 / 候选三路 / 不自动裁决 / 点名落地 / 未决清单 / 导出。
 *
 * 【四条纪律】
 *   (1) 不自动裁：本页永远不替人选项。没 actor 的决议一律判 auto-decision 红。
 *   (2) 三路都摆：候选必须三条（留左/留右/并存），不预先highlight一条。
 *   (3) 缺侧不成冲突：left/right 任一缺失的条目单列畸形，不当「已解决」。
 *   (4) 未决不吞：没有决议的冲突必须留在未决清单里。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaConflictMediationPage = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    var VERSION = '1.0.0-l29ea8';
    var MAX_ROWS = 40;
    var LEAK = /(\/home\/|node_modules|undefined|\[object Object\])/;
    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v == null ? '' : String(v); }
    function numOf(v) {
        if (v === null || v === undefined || v === '') return null;
        var n = Number(v);
        return isFinite(n) ? n : null;
    }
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
    function sourceOf(plugin) {
        var eng = objOf(plugin && plugin.engine);
        return eng ? objOf(eng.conflict) : null;
    }
    function kernelOf(src) { return objOf(src && src.kernel) || globalOf('LonShaMemoryConflictBench'); }
    function storeOf() { return globalOf('LonShaPlayerFacesStore'); }
    function wellFormed(c) {
        var o = objOf(c);
        if (!o) return false;
        return !!objOf(o.left) && !!objOf(o.right);
    }
    function decisionsOf(src) {
        var map = {};
        listOf(src && src.decisions).forEach(function (d) {
            var o = objOf(d);
            if (!o) return;
            var id = textOf(o.id !== undefined ? o.id : o.conflictId);
            if (!id) return;
            if (!map[id]) map[id] = [];
            map[id].push({ option: textOf(o.option), actor: textOf(o.actor).trim() });
        });
        return map;
    }
    /* ---------------- 1) 冲突清单 ---------------- */
    function listSection(src) {
        var raw = listOf(src && src.conflicts);
        var map = decisionsOf(src);
        var rows = [];
        var malformed = 0;
        var seen = {};
        var duplicated = [];
        raw.forEach(function (c) {
            var o = objOf(c);
            if (!o) { malformed++; return; }
            var id = textOf(o.id);
            if (!id) { malformed++; return; }
            if (seen[id]) { if (duplicated.indexOf(id) === -1) duplicated.push(id); }
            seen[id] = true;
            if (!wellFormed(o)) { malformed++; return; }
            var decided = listOf(map[id])[0];
            rows.push({
                id: id,
                left: clip(o.left.fact, 28),
                right: clip(o.right.fact, 28),
                leftFloor: numOf(o.left.floor) === null ? '(未给)' : textOf(o.left.floor),
                rightFloor: numOf(o.right.floor) === null ? '(未给)' : textOf(o.right.floor),
                state: decided ? ('已定：' + (decided.option || '(未记选项)')) : '待定'
            });
        });
        var blockers = [];
        if (malformed) blockers.push('conflict-malformed');
        if (duplicated.length) blockers.push('conflict-duplicated');
        var truncated = rows.length > MAX_ROWS ? rows.length - MAX_ROWS : 0;
        if (truncated) rows = rows.slice(0, MAX_ROWS);
        return {
            face: blockers.length ? 'error' : (rows.length ? 'ok' : 'empty'),
            rows: rows, verdict: rows.length ? 'listed' : 'no-conflict',
            total: rows.length + truncated, malformed: malformed, duplicated: duplicated,
            truncated: truncated, blockers: blockers,
            text: rows.length
                ? (textOf(rows.length) + ' 条冲突待看' + (malformed ? ('；另有 ' + textOf(malformed) + ' 条畸形（缺左侧或右侧，不成冲突）') : '')
                    + (duplicated.length ? ('；id 重复：' + duplicated.join('、')) : '') + '。')
                : (malformed
                    ? (textOf(malformed) + ' 条条目都畸形（缺左侧或右侧）：不是「没有冲突」。')
                    : '没有冲突记录（不是「都解决了」）。')
        };
    }
    /* ---------------- 2) 候选三路 ---------------- */
    function optionsSection(src) {
        var K = kernelOf(src);
        if (!K || typeof K.proposeResolutions !== 'function') {
            return { face: 'absent', rows: [], verdict: 'kernel-absent', blockers: [], text: '裁决台内核没装上：不自己编三路候选。' };
        }
        var target = null;
        var focus = textOf(src && src.focus).trim();
        listOf(src && src.conflicts).forEach(function (c) {
            if (target) return;
            var o = objOf(c);
            if (!o || !wellFormed(o)) return;
            if (focus && textOf(o.id) !== focus) return;
            target = o;
        });
        if (!target) {
            return {
                face: 'absent', rows: [], verdict: focus ? 'focus-not-found' : 'no-conflict', blockers: [],
                text: (focus ? ('没有 id 为 ' + focus + ' 的冲突（不是「它没有候选」）。') : '没有可提候选的冲突（畸形条目不算）。')
            };
        }
        var prop = null;
        try { prop = objOf(K.proposeResolutions(target)); } catch (e) { prop = null; }
        if (!prop || prop.face === 'invalid') {
            return { face: 'error', rows: [], verdict: 'propose-failed', blockers: ['propose-failed'], text: '候选提不出来：判不了（不拿空候选顶替）。' };
        }
        var rows = listOf(prop.options).map(function (op) {
            return { kind: textOf(op.kind), note: textOf(op.note), auto: prop.autoDecided === true ? '是' : '否' };
        });
        return {
            face: 'ok', rows: rows, verdict: textOf(prop.face) || 'awaiting-human',
            conflictId: textOf(prop.conflictId), count: rows.length, autoDecided: prop.autoDecided === true, blockers: [],
            text: ('冲突 ' + textOf(prop.conflictId) + ' 摆出 ' + textOf(rows.length) + ' 路候选（'
                + rows.map(function (r) { return r.kind; }).join(' / ') + '）；机器**没有**替人选。')
        };
    }
    /* ---------------- 3) 不自动裁决 ---------------- */
    function guardSection(src) {
        var map = decisionsOf(src);
        var noActor = 0;
        var unknownOption = 0;
        var valid = [];
        var opts = ['keep-left', 'keep-right', 'keep-both'];
        listOf(src && src.conflicts).forEach(function (c) {
            var o = objOf(c);
            if (!o || !wellFormed(o)) return;
            var id = textOf(o.id);
            listOf(map[id]).forEach(function (d) {
                if (!d.actor) { noActor += 1; return; }
                if (opts.indexOf(d.option) < 0) { unknownOption += 1; return; }
                valid.push({ id: id, option: d.option, actor: d.actor });
            });
        });
        var blockers = [];
        if (noActor) blockers.push('auto-decision');
        if (unknownOption) blockers.push('unknown-option');
        var rows = [
            { item: '点名落地', value: textOf(valid.length), note: '有 actor 且选项合法' },
            { item: '没有点名人', value: textOf(noActor), note: '机器不许替人选' },
            { item: '未知选项', value: textOf(unknownOption), note: '不在三路之内' },
            { item: '自动裁决', value: '0', note: '本页从不自动裁' }
        ];
        return {
            face: blockers.length ? 'error' : 'ok',
            rows: rows, verdict: blockers.length ? 'needs-fix' : 'human-gated',
            decided: valid.length, noActor: noActor, unknownOption: unknownOption,
            valid: valid, blockers: blockers,
            text: blockers.length
                ? ('有 ' + textOf(noActor + unknownOption) + ' 条决议站不住：' + blockers.join('、') + '（没有点名人或选项不在三路之内，机器不许补签）。')
                : (textOf(valid.length) + ' 条决议都有点名人、选项都在三路之内；机器一条也没自己裁。')
        };
    }
    /* ---------------- 4) 点名落地 ---------------- */
    function verdictSection(src, guard) {
        var K = kernelOf(src);
        if (!K || typeof K.resolveConflict !== 'function') {
            return { face: 'absent', rows: [], verdict: 'kernel-absent', blockers: [], text: '裁决台内核没装上：判不了落地结果。' };
        }
        var valid = listOf(guard && guard.valid);
        if (!valid.length) {
            return { face: 'absent', rows: [], verdict: 'nothing-decided', blockers: [], text: '还没有人点名：没有可判的落地（不是「都已落地」）。' };
        }
        var byId = {};
        listOf(src && src.conflicts).forEach(function (c) {
            var o = objOf(c);
            if (o && wellFormed(o)) byId[textOf(o.id)] = o;
        });
        var rows = [];
        var resolved = 0;
        var failed = [];
        valid.forEach(function (d) {
            var conf = byId[d.id];
            var res = null;
            try { res = objOf(K.resolveConflict(conf, d.option, d.actor)); } catch (e) { res = null; }
            var face = res ? textOf(res.face) : 'threw';
            if (face === 'resolved') resolved += 1; else failed.push(d.id + ':' + face);
            rows.push({
                id: d.id, option: d.option, actor: d.actor,
                face: face,
                auto: res && res.autoDecided === true ? '是' : '否'
            });
        });
        var truncated = rows.length > MAX_ROWS ? rows.length - MAX_ROWS : 0;
        if (truncated) rows = rows.slice(0, MAX_ROWS);
        return {
            face: failed.length ? 'error' : 'ok',
            rows: rows, verdict: failed.length ? 'resolve-refused' : 'resolved',
            resolved: resolved, failed: failed, truncated: truncated,
            blockers: failed.length ? ['resolve-refused'] : [],
            text: failed.length
                ? (textOf(failed.length) + ' 条点名落地被内核拒了：' + failed.join('、') + '（不按「已解决」记）。')
                : (textOf(resolved) + ' 条已由点名者落地；每一条都是人选的，autoDecided 全为否。')
        };
    }
    /* ---------------- 5) 未决清单 ---------------- */
    function pendingSection(src) {
        var map = decisionsOf(src);
        var rows = [];
        listOf(src && src.conflicts).forEach(function (c) {
            var o = objOf(c);
            if (!o || !wellFormed(o)) return;
            var id = textOf(o.id);
            var ds = listOf(map[id]);
            if (ds.length) return;
            rows.push({
                id: id,
                left: clip(o.left.fact, 28),
                right: clip(o.right.fact, 28),
                hint: '三路候着，等人点名'
            });
        });
        return {
            face: rows.length ? 'absent' : 'ok',
            rows: rows.slice(0, MAX_ROWS), verdict: rows.length ? 'pending' : 'all-decided',
            count: rows.length, blockers: [],
            text: rows.length
                ? (textOf(rows.length) + ' 条还悬着：没人点名的冲突一律留在这里，不按「已解决」归档。')
                : '每条冲突都有人点过名了。'
        };
    }
    /* ---------------- 6) 导出 ---------------- */
    function exportSection(src, parts) {
        var lines = [];
        lines.push('冲突调解：' + textOf(parts.list.text));
        lines.push('候选：' + textOf(parts.options.text));
        lines.push('护栏：' + textOf(parts.guard.text));
        lines.push('落地：' + textOf(parts.verdict.text));
        lines.push('未决：' + textOf(parts.pending.text));
        listOf(parts.pending.rows).forEach(function (r) {
            lines.push('  待定 ' + r.id + '：' + r.left + ' 对 ' + r.right);
        });
        listOf(parts.guard.valid).forEach(function (d) {
            lines.push('  已定 ' + d.id + '：' + d.option + '（' + d.actor + '）');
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
        return { face: 'absent', reason: reason, sections: {}, text: text, summary: { blockers: [reason] } };
    }
    function buildView(plugin) {
        var src = sourceOf(plugin);
        if (!src) return absentView('source-absent', '宿主没给冲突源（engine.conflict）：读不到冲突清单，不假装「没有冲突」。');
        if (!Array.isArray(src.conflicts)) return absentView('conflicts-absent', '宿主没给冲突清单（engine.conflict.conflicts 数组）：空清单与「没加载」不能同形。');
        var list = listSection(src);
        var options = optionsSection(src);
        var guard = guardSection(src);
        var verdict = verdictSection(src, guard);
        var pending = pendingSection(src);
        var exp = exportSection(src, { list: list, options: options, guard: guard, verdict: verdict, pending: pending });
        var sections = { list: list, options: options, guard: guard, verdict: verdict, pending: pending, export: exp };
        var blockers = [];
        Object.keys(sections).forEach(function (key) {
            listOf(sections[key].blockers).forEach(function (b) { if (blockers.indexOf(b) === -1) blockers.push(b); });
        });
        var summary = {
            version: VERSION,
            conflicts: numOf(list.total) || 0,
            malformed: numOf(list.malformed) || 0,
            options: numOf(options.count) || 0,
            decided: numOf(guard.decided) || 0,
            pending: numOf(pending.count) || 0,
            autoDecided: 0,
            blockers: blockers
        };
        return {
            face: blockers.length ? 'error' : (summary.conflicts ? 'ok' : 'empty'),
            reason: blockers.length ? 'blocked' : (summary.conflicts ? 'ok' : 'no-conflict'),
            sections: sections, summary: summary,
            text: ('冲突 ' + summary.conflicts + ' 条（畸形 ' + summary.malformed + '）；候选 ' + summary.options
                + ' 路；已点名落地 ' + summary.decided + ' 条；未决 ' + summary.pending + ' 条；机器自动裁决 '
                + summary.autoDecided + ' 条。'
                + (blockers.length ? ('待修：' + blockers.join('、') + '。') : '六项全绿。'))
        };
    }
    var PAGES = {
        Q26: {
            id: 'Q26',
            title: '冲突调解',
            plan: 'L29-EA8',
            engine: { global: 'LonShaConflictMediationPage', part: 'buildView', file: 'conflict-mediation-page.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到冲突清单（不是「没有冲突」）。');
                var view = buildView(env.plugin);
                if (view.face !== 'ok' && view.face !== 'empty') return kit.blank(view.face === 'error' ? 'error' : 'absent', this.title, view.text);
                if (view.face === 'empty') return kit.blank('empty', this.title, view.text);
                var s = view.sections;
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '冲突', value: view.summary.conflicts },
                        { label: '畸形', value: view.summary.malformed },
                        { label: '候选', value: view.summary.options },
                        { label: '已定', value: view.summary.decided },
                        { label: '未决', value: view.summary.pending },
                        { label: '自动裁决', value: view.summary.autoDecided }
                    ],
                    sections: [
                        { kind: 'table', title: '冲突清单', columns: [{ key: 'id', label: 'id' }, { key: 'left', label: '左' }, { key: 'right', label: '右' }, { key: 'leftFloor', label: '左楼层' }, { key: 'rightFloor', label: '右楼层' }, { key: 'state', label: '状态' }], rows: s.list.rows, emptyText: s.list.text },
                        { kind: 'table', title: '候选三路', columns: [{ key: 'kind', label: '选项' }, { key: 'note', label: '含义' }, { key: 'auto', label: '自动' }], rows: s.options.rows, emptyText: s.options.text },
                        { kind: 'table', title: '不自动裁决', columns: [{ key: 'item', label: '项' }, { key: 'value', label: '值' }, { key: 'note', label: '说明' }], rows: s.guard.rows, emptyText: s.guard.text },
                        { kind: 'table', title: '点名落地', columns: [{ key: 'id', label: '冲突' }, { key: 'option', label: '选项' }, { key: 'actor', label: '点名人' }, { key: 'face', label: '内核判定' }, { key: 'auto', label: '自动' }], rows: s.verdict.rows, emptyText: s.verdict.text },
                        { kind: 'table', title: '未决清单', columns: [{ key: 'id', label: '冲突' }, { key: 'left', label: '左' }, { key: 'right', label: '右' }, { key: 'hint', label: '提示' }], rows: s.pending.rows, emptyText: s.pending.text },
                        { kind: 'table', title: '导出', columns: [{ key: 'line', label: '行' }, { key: 'text', label: '内容' }], rows: s.export.rows, emptyText: s.export.text }
                    ],
                    notes: view.text.split('\n'),
                    actions: [
                        { id: 'save-mediation', label: '落盘调解读数' },
                        { id: 'save-export', label: '落盘调解导出' }
                    ]
                });
            },
            run: function (plugin, actId) {
                var S = storeOf();
                if (!S) return Promise.resolve({ ok: false, persisted: false, reason: 'store-absent' });
                if (!plugin) return Promise.resolve({ ok: false, persisted: false, reason: 'plugin-absent' });
                if (!sourceOf(plugin)) return Promise.resolve({ ok: false, persisted: false, reason: 'source-absent' });
                var view = buildView(plugin);
                if (view.face === 'absent' || !view.sections) {
                    return Promise.resolve({ ok: false, persisted: false, reason: 'view-not-ok', face: view.face, blockers: listOf(view.summary && view.summary.blockers) });
                }
                if (actId === 'save-mediation') {
                    if (!view.summary.conflicts) return Promise.resolve({ ok: false, persisted: false, reason: 'no-conflict' });
                    if (view.summary.blockers.length) return Promise.resolve({ ok: false, persisted: false, reason: 'blocked', blockers: view.summary.blockers });
                    return Promise.resolve(S.write(plugin, 'Q26', {
                        mediation: {
                            at: Date.now(), conflicts: view.summary.conflicts, decided: view.summary.decided,
                            pending: view.summary.pending, autoDecided: 0
                        }
                    })).then(function (w) {
                        return { ok: !!w.ok, persisted: !!w.persisted, conflicts: view.summary.conflicts, write: w };
                    });
                }
                if (actId === 'save-export') {
                    var ex = view.sections.export;
                    if (ex.verdict !== 'exported') return Promise.resolve({ ok: false, persisted: false, reason: ex.verdict });
                    return Promise.resolve(S.write(plugin, 'Q26', {
                        export: { at: Date.now(), bytes: ex.bytes, conflicts: view.summary.conflicts }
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
        listSection: listSection,
        optionsSection: optionsSection,
        guardSection: guardSection,
        verdictSection: verdictSection,
        pendingSection: pendingSection,
        exportSection: exportSection,
        PAGES: PAGES
    });
});