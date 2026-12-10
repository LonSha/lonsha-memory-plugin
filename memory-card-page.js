/* ============================================================
 * memory-card-page.js - L29-EA7 记忆卡
 *
 * 【治的欠债】视角卡（perspective-card）能算出四格，却只能在代码里读：
 *   没有一个「卡面」，玩家/作者看不到这张卡长什么样、哪一格空着、
 *   哪些轨迹判不开、跟另一个人的卡差在哪。
 *
 * 【六件事】卡面 / 四格 / 判不开 / 两人对照 / 时点与裁剪 / 导出。
 *
 * 【四条纪律】
 *   (1) 四格分列：亲历、听说、误信、未知各自成列，绝不合并成「知道 N 条」。
 *   (2) 判不开的不落格：doubt/correct/retract 计入 unrecorded 并单独点名，
 *       不塞进「未知」那一格。
 *   (3) 时点不猜：没给楼层就说 time-unknown，不拿「全量」冒充「某一刻」。
 *   (4) 对照不合成：两人信息差只列 onlyLeft/onlyRight/shared/misledSide，
 *       不给「信息差分数」。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaMemoryCardPage = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    var VERSION = '1.0.0-l29ea7';
    var SLOTS = ['lived', 'heard', 'misled', 'unknown'];
    var SLOT_LABEL = { lived: '亲历', heard: '听说', misled: '误信', unknown: '未知' };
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
        return eng ? objOf(eng.card) : null;
    }
    function kernelOf(src) { return objOf(src && src.kernel) || globalOf('LonShaPerspectiveCard'); }
    function storeOf() { return globalOf('LonShaPlayerFacesStore'); }
    function buildOf(src) {
        var K = kernelOf(src);
        if (!K || typeof K.build !== 'function') return { read: null, reason: 'kernel-absent' };
        if (!Array.isArray(src && src.traces)) return { read: null, reason: 'traces-absent' };
        var res = null;
        try {
            res = objOf(K.build(src.traces, {
                at: src.at, character: src.character,
                maxItems: src.maxItems, maxPerSlot: src.maxPerSlot
            }));
        } catch (e) { res = null; }
        if (!res) return { read: null, reason: 'kernel-failed' };
        return { read: res, reason: '' };
    }
    function cardOf(read, character) {
        var list = listOf(read && read.cards);
        for (var i = 0; i < list.length; i += 1) {
            if (!character || list[i].character === character) return list[i];
        }
        return null;
    }
    /* ---------------- 1) 卡面 ---------------- */
    function cardSection(read) {
        var cards = listOf(read && read.cards);
        if (!cards.length) {
            return {
                face: 'empty', rows: [], verdict: 'no-card', blockers: [],
                text: (read && read.malformedInput
                    ? '轨迹不是数组：无从成卡（不是「卡是空的」）。'
                    : '这批轨迹成不了卡：没有一条能归到某个角色（不是「该角色什么都不知道」）。')
            };
        }
        var rows = cards.map(function (c) {
            var n = objOf(c.counts) || {};
            return {
                character: textOf(c.character),
                lived: textOf(numOf(n.lived) || 0),
                heard: textOf(numOf(n.heard) || 0),
                misled: textOf(numOf(n.misled) || 0),
                unknown: textOf(numOf(n.unknown) || 0),
                unrecorded: textOf(numOf(c.unrecorded) || 0),
                basis: textOf(c.basis)
            };
        });
        var incomplete = cards.filter(function (c) { return c.slotsComplete !== true; }).length;
        return {
            face: 'ok', rows: rows, verdict: 'built',
            cards: cards.length, incomplete: incomplete, blockers: [],
            text: (textOf(cards.length) + ' 张卡；四格齐的 ' + textOf(cards.length - incomplete) + ' 张'
                + (incomplete ? ('，还有 ' + textOf(incomplete) + ' 张四格不齐（列在下面）') : '') + '。')
        };
    }
    /* ---------------- 2) 四格 ---------------- */
    function slotsSection(read) {
        var cards = listOf(read && read.cards);
        if (!cards.length) {
            return { face: 'empty', rows: [], verdict: 'no-slot', blockers: [], text: '没有卡就没有四格可列。' };
        }
        var rows = [];
        cards.forEach(function (c) {
            SLOTS.forEach(function (s) {
                listOf(c[s]).forEach(function (it) {
                    rows.push({
                        character: textOf(c.character),
                        slot: SLOT_LABEL[s],
                        fact: clip(it.fact, 40),
                        floor: numOf(it.floor) === null ? '(无楼层)' : textOf(it.floor),
                        via: textOf(it.via) || '(未记来源)',
                        note: it.revoked ? '已撤回' : clip(it.note, 20)
                    });
                });
            });
        });
        var truncated = rows.length > MAX_ROWS ? rows.length - MAX_ROWS : 0;
        if (truncated) rows = rows.slice(0, MAX_ROWS);
        return {
            face: 'ok', rows: rows, verdict: 'slots',
            count: rows.length, truncated: truncated, blockers: [],
            text: (textOf(rows.length) + ' 条落格；亲历/听说/误信/未知**分四格**，误信的条目不得当世界真相写'
                + (truncated ? ('；只列前 ' + textOf(MAX_ROWS) + ' 条，还有 ' + textOf(truncated) + ' 条') : '') + '。')
        };
    }
    /* ---------------- 3) 判不开的轨迹 ---------------- */
    function unrecordedSection(read) {
        var cards = listOf(read && read.cards);
        var unrecorded = numOf(read && read.counts && read.counts.unrecorded) || 0;
        var viaUnknown = 0;
        var ambiguous = [];
        cards.forEach(function (c) {
            viaUnknown += numOf(c.viaUnknown) || 0;
            if (c.ambiguousIdentity) ambiguous.push(textOf(c.character));
        });
        var rows = [
            { item: '判不开的轨迹', value: textOf(unrecorded), note: '起疑/订正/撤回不落任何一格' },
            { item: '来源读不到的亲历', value: textOf(viaUnknown), note: '不写成「自己在场」' },
            { item: '身份歧义', value: textOf(ambiguous.length), note: ambiguous.length ? ambiguous.join(', ') : '(没有)' },
            { item: '无楼层轨迹', value: textOf(numOf(read && read.counts && read.counts.noFloor) || 0), note: '不进任何时点' },
            { item: '畸形轨迹', value: textOf(numOf(read && read.counts && read.counts.malformed) || 0), note: '缺角色或缺事实' }
        ];
        return {
            face: 'ok', rows: rows, verdict: (unrecorded || ambiguous.length) ? 'needs-review' : 'clean',
            unrecorded: unrecorded, viaUnknown: viaUnknown, ambiguous: ambiguous, blockers: [],
            text: (unrecorded
                ? (textOf(unrecorded) + ' 条判不开的轨迹单列在这里：它们既不是「知道」也不是「不知道」，是「本模块没记过」。')
                : '没有判不开的轨迹。')
                + (ambiguous.length ? ('另有身份歧义：' + ambiguous.join('、') + '（同一角色两种身份，卡面要人看）。') : '')
        };
    }
    /* ---------------- 4) 两人对照 ---------------- */
    function contrastSection(src) {
        var peer = textOf(src && src.peer).trim();
        if (!peer) {
            return { face: 'absent', rows: [], verdict: 'peer-required', blockers: [], text: '没有第二个人：对照要给 peer（不拿任意一张卡顶替）。' };
        }
        var K = kernelOf(src);
        if (!K || typeof K.contrast !== 'function') {
            return { face: 'absent', rows: [], verdict: 'kernel-absent', blockers: [], text: '视角卡内核没给 contrast：不自己算差值。' };
        }
        var mine = cardOf(buildOf(src).read, textOf(src && src.character).trim());
        var readB = null;
        try { readB = objOf(K.build(src.traces, { at: src.at, character: peer })); } catch (e) { readB = null; }
        var theirs = cardOf(readB, peer);
        if (!mine || !theirs) {
            return {
                face: 'absent', rows: [], verdict: 'card-missing', blockers: [],
                text: ('对照缺一侧：' + (!mine ? (textOf(src && src.character) || '(未指名)') : peer) + ' 在这批轨迹里没有卡（不是「两人没有差别」）。')
            };
        }
        var diff = null;
        try { diff = objOf(K.contrast(mine, theirs)); } catch (e) { diff = null; }
        if (!diff) {
            return { face: 'error', rows: [], verdict: 'contrast-failed', blockers: ['contrast-failed'], text: '对照算不出来：判不了（不拿空差异顶替）。' };
        }
        var d = objOf(diff.diff) || {};
        var rows = [];
        listOf(d.onlyLeft).forEach(function (x) { rows.push({ side: '只有前者', fact: clip(x.fact, 40), left: listOf(x.left).join('/'), right: '' }); });
        listOf(d.onlyRight).forEach(function (x) { rows.push({ side: '只有后者', fact: clip(x.fact, 40), left: '', right: listOf(x.right).join('/') }); });
        listOf(d.shared).forEach(function (x) { rows.push({ side: '两人都有', fact: clip(x.fact, 40), left: listOf(x.left).join('/'), right: listOf(x.right).join('/') }); });
        listOf(d.misledSide).forEach(function (x) { rows.push({ side: '有误信', fact: clip(x.fact, 40), left: listOf(x.left).join('/'), right: listOf(x.right).join('/') }); });
        var truncated = rows.length > MAX_ROWS ? rows.length - MAX_ROWS : 0;
        if (truncated) rows = rows.slice(0, MAX_ROWS);
        return {
            face: 'ok', rows: rows, verdict: 'contrasted',
            left: textOf(diff.left && diff.left.character), right: textOf(diff.right && diff.right.character),
            onlyLeft: listOf(d.onlyLeft).length, onlyRight: listOf(d.onlyRight).length,
            shared: listOf(d.shared).length, misledSide: listOf(d.misledSide).length,
            truncated: truncated, blockers: [],
            text: (textOf(diff.left && diff.left.character) + ' 与 ' + textOf(diff.right && diff.right.character) + '：只有前者 '
                + textOf(listOf(d.onlyLeft).length) + ' 条、只有后者 ' + textOf(listOf(d.onlyRight).length)
                + ' 条、两人都有 ' + textOf(listOf(d.shared).length) + ' 条、涉及误信 ' + textOf(listOf(d.misledSide).length)
                + ' 条（**不合成信息差分数**）。')
        };
    }
    /* ---------------- 5) 时点与裁剪 ---------------- */
    function timeSection(read) {
        var atKnown = read && read.atKnown === true;
        var counts = objOf(read && read.counts) || {};
        var rows = [
            { item: '时点', value: atKnown ? ('第 ' + textOf(read.at) + ' 层') : '(未给)', note: atKnown ? '只收该层及之前的轨迹' : '给的是全量，不冒充某一刻' },
            { item: '晚于时点', value: textOf(numOf(counts.offTime) || 0), note: '不计入这张卡' },
            { item: '无楼层', value: textOf(numOf(counts.noFloor) || 0), note: '不进任何时点' },
            { item: '裁剪条数', value: textOf(numOf(read && read.truncated) || 0), note: '超预算被裁，如实计' }
        ];
        if (!atKnown) {
            return {
                face: 'absent', rows: rows, verdict: 'time-unknown', blockers: [],
                atKnown: false, offTime: numOf(counts.offTime) || 0, noFloor: numOf(counts.noFloor) || 0,
                text: '没给时点楼层：这张卡是全量的，不能当「某一刻他知道什么」（不猜楼号）。'
            };
        }
        return {
            face: 'ok', rows: rows, verdict: 'as-of', blockers: [],
            atKnown: true, offTime: numOf(counts.offTime) || 0, noFloor: numOf(counts.noFloor) || 0,
            truncated: numOf(read && read.truncated) || 0,
            text: ('时点第 ' + textOf(read.at) + ' 层：晚于时点 ' + textOf(numOf(counts.offTime) || 0) + ' 条未计入、无楼层 '
                + textOf(numOf(counts.noFloor) || 0) + ' 条不进任何时点、裁剪 ' + textOf(numOf(read && read.truncated) || 0) + ' 条。')
        };
    }
    /* ---------------- 6) 导出 ---------------- */
    function exportSection(read, parts) {
        var lines = [];
        var K = kernelOf({});
        lines.push('记忆卡：' + (K && typeof K.line === 'function'
            ? textOf(K.line(read))
            : ('角色 ' + textOf(numOf(read && read.counts && read.counts.characters) || 0))));
        lines.push('时点：' + textOf(parts.time.text));
        listOf(read && read.cards).forEach(function (c) {
            lines.push('角色 ' + textOf(c.character) + '（亲历 ' + textOf(numOf(c.counts && c.counts.lived) || 0)
                + ' / 听说 ' + textOf(numOf(c.counts && c.counts.heard) || 0)
                + ' / 误信 ' + textOf(numOf(c.counts && c.counts.misled) || 0)
                + ' / 未知 ' + textOf(numOf(c.counts && c.counts.unknown) || 0)
                + ' / 判不开 ' + textOf(numOf(c.unrecorded) || 0) + '）');
            SLOTS.forEach(function (s) {
                listOf(c[s]).forEach(function (it) {
                    lines.push('  [' + SLOT_LABEL[s] + '] ' + clip(it.fact, 60)
                        + (numOf(it.floor) === null ? '' : ('（第 ' + textOf(it.floor) + ' 层）'))
                        + (it.revoked ? ' [已撤回]' : ''));
                });
            });
        });
        lines.push('判不开：' + textOf(parts.unrecorded.text));
        lines.push('对照：' + textOf(parts.contrast.text));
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
        if (!src) return absentView('source-absent', '宿主没给记忆卡源（engine.card）：读不到轨迹，不假装「他什么都不知道」。');
        var got = buildOf(src);
        if (!got.read) {
            return {
                face: 'absent', reason: got.reason, sections: {}, summary: { blockers: [got.reason] },
                text: got.reason === 'kernel-absent'
                    ? '视角卡内核（LonShaPerspectiveCard）没装上：不自己拼一张卡糊弄。'
                    : got.reason === 'traces-absent'
                        ? '宿主没给轨迹（engine.card.traces 数组）：空轨迹与「没加载」不能同形。'
                        : '视角卡内核建卡失败：拿不到四格，不按空卡处理。'
            };
        }
        var read = got.read;
        var card = cardSection(read);
        var slots = slotsSection(read);
        var unrecorded = unrecordedSection(read);
        var contrast = contrastSection(src);
        var time = timeSection(read);
        var exp = exportSection(read, { card: card, slots: slots, unrecorded: unrecorded, contrast: contrast, time: time });
        var sections = { card: card, slots: slots, unrecorded: unrecorded, contrast: contrast, time: time, export: exp };
        var blockers = [];
        if (read.degraded === true) blockers.push('kernel-degraded');
        Object.keys(sections).forEach(function (key) {
            listOf(sections[key].blockers).forEach(function (b) { if (blockers.indexOf(b) === -1) blockers.push(b); });
        });
        var summary = {
            version: VERSION,
            cards: numOf(card.cards) || 0,
            characters: numOf(read.counts && read.counts.characters) || 0,
            lived: numOf(read.counts && read.counts.lived) || 0,
            heard: numOf(read.counts && read.counts.heard) || 0,
            misled: numOf(read.counts && read.counts.misled) || 0,
            unknown: numOf(read.counts && read.counts.unknown) || 0,
            unrecorded: numOf(read.counts && read.counts.unrecorded) || 0,
            atKnown: read.atKnown === true,
            contrast: contrast.verdict,
            shared: numOf(contrast.shared) || 0,
            blockers: blockers
        };
        return {
            face: blockers.length ? 'error' : (summary.cards ? 'ok' : 'empty'),
            reason: blockers.length ? 'blocked' : (summary.cards ? 'ok' : 'no-card'),
            sections: sections, summary: summary,
            text: ('记忆卡 ' + summary.cards + ' 张：亲历 ' + summary.lived + ' / 听说 ' + summary.heard
                + ' / 误信 ' + summary.misled + ' / 未知 ' + summary.unknown + '，判不开 ' + summary.unrecorded
                + '；时点 ' + (summary.atKnown ? ('第 ' + textOf(read.at) + ' 层') : '未给') + '；对照 ' + summary.contrast
                + '（两人都有 ' + summary.shared + ' 条）。'
                + (blockers.length ? ('待修：' + blockers.join('、') + '。') : '六项全绿。'))
        };
    }
    var PAGES = {
        Q25: {
            id: 'Q25',
            title: '记忆卡',
            plan: 'L29-EA7',
            engine: { global: 'LonShaMemoryCardPage', part: 'buildView', file: 'memory-card-page.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到轨迹（不是「他什么都不知道」）。');
                var view = buildView(env.plugin);
                if (view.face !== 'ok' && view.face !== 'empty') return kit.blank(view.face === 'error' ? 'error' : 'absent', this.title, view.text);
                if (view.face === 'empty') return kit.blank('empty', this.title, view.text);
                var s = view.sections;
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '卡', value: view.summary.cards },
                        { label: '亲历', value: view.summary.lived },
                        { label: '听说', value: view.summary.heard },
                        { label: '误信', value: view.summary.misled },
                        { label: '判不开', value: view.summary.unrecorded },
                        { label: '时点', value: view.summary.atKnown ? '有' : '未给' }
                    ],
                    sections: [
                        { kind: 'table', title: '卡面', columns: [{ key: 'character', label: '角色' }, { key: 'lived', label: '亲历' }, { key: 'heard', label: '听说' }, { key: 'misled', label: '误信' }, { key: 'unknown', label: '未知' }, { key: 'unrecorded', label: '判不开' }, { key: 'basis', label: '依据' }], rows: s.card.rows, emptyText: s.card.text },
                        { kind: 'table', title: '四格', columns: [{ key: 'character', label: '角色' }, { key: 'slot', label: '格' }, { key: 'fact', label: '事实' }, { key: 'floor', label: '楼层' }, { key: 'via', label: '来源' }, { key: 'note', label: '备注' }], rows: s.slots.rows, emptyText: s.slots.text },
                        { kind: 'table', title: '判不开', columns: [{ key: 'item', label: '项' }, { key: 'value', label: '值' }, { key: 'note', label: '说明' }], rows: s.unrecorded.rows, emptyText: s.unrecorded.text },
                        { kind: 'table', title: '两人对照', columns: [{ key: 'side', label: '差异' }, { key: 'fact', label: '事实' }, { key: 'left', label: '前者' }, { key: 'right', label: '后者' }], rows: s.contrast.rows, emptyText: s.contrast.text },
                        { kind: 'table', title: '时点与裁剪', columns: [{ key: 'item', label: '项' }, { key: 'value', label: '值' }, { key: 'note', label: '说明' }], rows: s.time.rows, emptyText: s.time.text },
                        { kind: 'table', title: '导出', columns: [{ key: 'line', label: '行' }, { key: 'text', label: '内容' }], rows: s.export.rows, emptyText: s.export.text }
                    ],
                    notes: view.text.split('\n'),
                    actions: [
                        { id: 'save-card', label: '落盘记忆卡读数' },
                        { id: 'save-export', label: '落盘记忆卡导出' }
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
                if (actId === 'save-card') {
                    if (!view.summary.cards) return Promise.resolve({ ok: false, persisted: false, reason: 'no-card' });
                    return Promise.resolve(S.write(plugin, 'Q25', {
                        card: {
                            at: Date.now(), cards: view.summary.cards, lived: view.summary.lived,
                            heard: view.summary.heard, misled: view.summary.misled,
                            unknown: view.summary.unknown, unrecorded: view.summary.unrecorded,
                            atKnown: view.summary.atKnown
                        }
                    })).then(function (w) {
                        return { ok: !!w.ok, persisted: !!w.persisted, cards: view.summary.cards, write: w };
                    });
                }
                if (actId === 'save-export') {
                    var ex = view.sections.export;
                    if (ex.verdict !== 'exported') return Promise.resolve({ ok: false, persisted: false, reason: ex.verdict });
                    return Promise.resolve(S.write(plugin, 'Q25', {
                        export: { at: Date.now(), bytes: ex.bytes, cards: view.summary.cards }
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
        cardSection: cardSection,
        slotsSection: slotsSection,
        unrecordedSection: unrecordedSection,
        contrastSection: contrastSection,
        timeSection: timeSection,
        exportSection: exportSection,
        PAGES: PAGES
    });
});