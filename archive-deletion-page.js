/* ============================================================
 * archive-deletion-page.js - [L29-BA8] 真删除（六件成对）
 * ------------------------------------------------------------
 * 六件：单条删除 / 按来源删 / 按楼层删 / 全路径失效 /
 *       删除回执 / 脱敏导出。
 *
 * 判据来源（复用既有内核，不新造阈值）：
 *   · 删除与级联 —— memory-forget-cascade.forget：三档
 *     (mask / purge / purge_all)、四面 (body / index / summary / receipt)；
 *   · 全路径失效 —— verifyAbsent：recall / evidence / timeline /
 *     injectable 四读数，ok 只在四面都清净时为真；
 *   · 脱敏导出 —— privacy-forgetting-proof.exportJSON(desensitize)。
 *
 * 诚实边界：本页只把「删完的库」交给宿主的 apply 回调。
 *   宿主没给 apply，就只落盘快照并如实记 `appliedToHost:false`，
 *   **绝不声称宿主的真源已经改了**。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaArchiveDeletionPage = factory();
}(typeof window !== 'undefined' ? window : globalThis, function () {
    var VERSION = '1.0.0';

    function objOf(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v === null || v === undefined ? '' : String(v); }
    function numOf(v) { if (v === null || v === undefined || v === '') return null; var n = Number(v); return isFinite(n) ? n : null; }
    function cascadeOf() {
        if (typeof window !== 'undefined' && window.LonShaForgetCascade) return window.LonShaForgetCascade;
        if (typeof globalThis !== 'undefined' && globalThis.LonShaForgetCascade) return globalThis.LonShaForgetCascade;
        return null;
    }
    function proofOf() {
        if (typeof window !== 'undefined' && window.LonShaForgettingProof) return window.LonShaForgettingProof;
        if (typeof globalThis !== 'undefined' && globalThis.LonShaForgettingProof) return globalThis.LonShaForgettingProof;
        return null;
    }
    function storeOf() {
        if (typeof window !== 'undefined' && window.LonShaPlayerFacesStore) return window.LonShaPlayerFacesStore;
        if (typeof globalThis !== 'undefined' && globalThis.LonShaPlayerFacesStore) return globalThis.LonShaPlayerFacesStore;
        return null;
    }
    function sourceOf(plugin) {
        if (!plugin) return null;
        if (plugin.engine && objOf(plugin.engine.archiveDeletion)) return plugin.engine.archiveDeletion;
        if (objOf(plugin.archiveDeletion)) return plugin.archiveDeletion;
        return null;
    }
    function levelOf(src) {
        var lv = textOf(src.level);
        return lv || 'purge';
    }
    /** 按来源 / 楼层挑出目标（同一份库，两个不同维度）。 */
    function pickBySource(store, sel) {
        var sessionId = textOf(sel && sel.sessionId);
        var floor = numOf(sel && sel.floor);
        return listOf(store.memories).filter(function (m) {
            if (!objOf(m)) return false;
            if (sessionId && textOf(m.sessionId) !== sessionId) return false;
            if (floor !== null && numOf(m.floor) !== floor) return false;
            if (!sessionId && floor === null) return false;
            return true;
        }).map(function (m) { return textOf(m.id); }).filter(Boolean);
    }

    /** 导出面只收「还活着的」记录：purged / masked 的不许混进导出（删了却导出，等于没删）。 */
    function exportStoreOf(store) {
        var s = store || {};
        return {
            memories: listOf(s.memories).filter(function (m) { return !objOf(m) || (m.purged !== true && m.masked !== true); }),
            receipts: listOf(s.receipts)
        };
    }
    /** 算一遍删除结果（不改入参）。buildView 与 run 共用，避免两套判据。 */
    function computeDeletion(src) {
        var C = cascadeOf();
        var out = { faces: {}, plan: [], finalStore: null, bad: [], unknowns: [] };
        if (!C || typeof C.forget !== 'function') { out.bad.push('cascade-kernel-absent'); return out; }
        var store = (typeof C.createStore === 'function') ? C.createStore(src.store) : src.store;
        var level = levelOf(src);
        var steps = [];
        var singleId = textOf(src.targetId);
        if (singleId) steps.push({ id: singleId, why: 'single' });
        pickBySource(store, src.sourceSelector).forEach(function (id) { steps.push({ id: id, why: 'source' }); });
        pickBySource(store, { floor: src.floorSelector }).forEach(function (id) { steps.push({ id: id, why: 'floor' }); });
        /* 去重但保留首次出现的原因 */
        var seen = {};
        var uniq = [];
        steps.forEach(function (s) {
            var k = s.id;
            if (seen[k]) { if (seen[k].why !== s.why) seen[k].why = seen[k].why + '+' + s.why; return; }
            seen[k] = s; uniq.push(s);
        });
        var cur = store;
        uniq.forEach(function (s) {
            var r = C.forget(cur, s.id, level, { at: textOf(src.at) });
            if (!r.ok) {
                out.bad.push('forget-failed:' + s.id + ':' + listOf(r.bad).join(','));
                out.plan.push({ id: s.id, why: s.why, ok: false, level: textOf(r.level) || level, bad: listOf(r.bad).join(',') });
                return;
            }
            cur = r.store;
            out.plan.push({ id: s.id, why: s.why, ok: true, level: textOf(r.level), before: r.before || {} });
        });
        out.finalStore = cur;
        out.level = level;
        return out;
    }

    function buildView(plugin) {
        var src = sourceOf(plugin);
        if (!src) return { face: 'absent', reason: 'source-absent', text: '宿主没有给删除源：真删除不在装载面（不是「没有要删的」）。', sections: {}, summary: null };
        var C = cascadeOf();
        if (!C || typeof C.forget !== 'function') return { face: 'absent', reason: 'cascade-kernel-absent', text: 'memory-forget-cascade.js 没进装载面：删除不可用。', sections: {}, summary: null };
        var res = computeDeletion(src);
        var targets = res.plan;

        /* 1) 单条删除（含三档点名） */
        var singleRow = null;
        var singleId = textOf(src.targetId);
        if (singleId) {
            var r0 = targets.filter(function (x) { return x.id === singleId; })[0];
            singleRow = r0
                ? { id: singleId, level: r0.level, ok: r0.ok ? '已删' : ('失败 ' + textOf(r0.bad)), body: numOf((r0.before || {}).body) === null ? '未量' : (r0.before || {}).body, index: numOf((r0.before || {}).index) === null ? '未量' : (r0.before || {}).index, summary: numOf((r0.before || {}).summary) === null ? '未量' : (r0.before || {}).summary, receipt: numOf((r0.before || {}).receipt) === null ? '未量' : (r0.before || {}).receipt }
                : { id: singleId, level: levelOf(src), ok: '库里没有这条', body: '未量', index: '未量', summary: '未量', receipt: '未量' };
        }
        var single = {
            face: singleRow ? (singleRow.ok === '已删' ? 'ok' : 'error') : 'absent',
            rows: singleRow ? [singleRow] : [],
            text: singleRow ? '' : '没有指定单条目标：本页不会替你选一条删。'
        };

        /* 2) 按来源删 / 3) 按楼层删（同一份逐条回执，按 why 拆开展示） */
        var byWhy = function (why) {
            return targets.filter(function (x) { return textOf(x.why).indexOf(why) !== -1; });
        };
        function sectionOf(rows, emptyText) {
            return {
                face: rows.length ? 'ok' : 'empty',
                rows: rows.map(function (x) { return { id: x.id, level: x.level, ok: x.ok ? '已删' : ('失败 ' + textOf(x.bad)) }; }),
                text: rows.length ? '' : emptyText
            };
        }
        var srcSel = objOf(src.sourceSelector) ? src.sourceSelector : null;
        var bySource = sectionOf(byWhy('source'), srcSel ? '这个来源下没有匹配的记录（与「来源不存在」不同）。' : '没有给来源选择器：本页不会替你按来源批量删。');
        var floorNum = numOf(src.floorSelector);
        var byFloor = sectionOf(byWhy('floor'), floorNum !== null ? ('第 ' + floorNum + ' 楼没有匹配的记录。') : '没有给楼层：本页不会替你按楼层批量删。');

        /* 4) 全路径失效：逐 id 四读数 */
        var absentRows = [];
        var allGreen = true;
        if (res.finalStore && typeof C.verifyAbsent === 'function') {
            targets.forEach(function (t) {
                var v = C.verifyAbsent(res.finalStore, t.id);
                if (!v.ok) allGreen = false;
                absentRows.push({
                    id: t.id,
                    recall: v.recall ? '清净' : '仍可召回',
                    evidence: v.evidence ? '清净' : '仍在证据面',
                    timeline: v.timeline ? '清净' : '仍在时间线',
                    injectable: v.injectable ? '仍可注入' : '不可注入',
                    ok: v.ok ? '全路径清净' : '未清净'
                });
            });
        }
        var allPath = {
            face: absentRows.length ? (allGreen ? 'ok' : 'error') : 'empty',
            rows: absentRows,
            text: absentRows.length ? (allGreen ? '' : '至少一条在某个面上还查得到：按未删净处理。') : '没有可验的删除目标：不冒充「全路径清净」。'
        };

        /* 5) 删除回执（本次 + 宿主落盘过的） */
        var S = storeOf();
        var saved = (S && typeof S.read === 'function') ? (S.read(plugin, 'Q8') || {}) : {};
        var receiptRows = targets.map(function (x) {
            return {
                id: x.id,
                why: textOf(x.why),
                level: x.level,
                ok: x.ok ? '已删' : ('失败 ' + textOf(x.bad)),
                total: x.ok ? (numOf(x.before.body) || 0) + (numOf(x.before.index) || 0) + (numOf(x.before.summary) || 0) + (numOf(x.before.receipt) || 0) : '未量'
            };
        });
        var receipt = {
            face: receiptRows.length ? 'ok' : 'empty',
            rows: receiptRows,
            persisted: objOf(saved.deletion) ? '已落盘 ' + textOf(saved.deletion.at) : '未落盘',
            text: receiptRows.length ? '' : '本次没有删除动作：回执为空（与「删了 0 条」不同）。'
        };

        /* 6) 脱敏导出 */
        var P = proofOf();
        var exportStore = exportStoreOf(res.finalStore);
        var redacted = { face: 'absent', rows: [], residue: [], text: '脱敏导出内核（privacy-forgetting-proof.js）不在装载面。' };
        if (P && typeof P.exportJSON === 'function' && res.finalStore) {
            var pack = P.exportJSON(exportStore, { desensitize: true, all: true });
            var memories = listOf(pack.memories);
            /* 残留检查：导出文本里不许再出现原人物名 */
            var names = [];
            listOf(res.finalStore.memories).forEach(function (m) {
                listOf(objOf(m) ? m.persons : null).forEach(function (p) { if (textOf(p) && names.indexOf(textOf(p)) < 0) names.push(textOf(p)); });
            });
            var residue = [];
            memories.forEach(function (m) {
                var t = textOf(m.text) + ' ' + listOf(m.persons).join(' ');
                names.forEach(function (n) { if (t.indexOf(n) >= 0) residue.push({ id: textOf(m.id), name: n }); });
            });
            redacted = {
                face: residue.length ? 'error' : 'ok',
                rows: [
                    { metric: '导出条数', value: memories.length },
                    { metric: '脱敏', value: pack.desensitized ? '是' : '否' },
                    { metric: '原文人物数', value: names.length },
                    { metric: '残留', value: residue.length }
                ],
                residue: residue,
                text: residue.length ? '导出里仍能读到原人物名：脱敏不算通过。' : ''
            };
        }

        var summary = {
            level: res.level || levelOf(src),
            targets: targets.length,
            done: targets.filter(function (x) { return x.ok; }).length,
            failed: targets.filter(function (x) { return !x.ok; }).length,
            allPathClean: absentRows.length ? allGreen : false,
            reseeded: false,
            bad: res.bad
        };
        var sections = {
            single: single,
            bySource: bySource,
            byFloor: byFloor,
            allPath: allPath,
            receipt: receipt,
            redacted: redacted
        };
        var lines = [];
        lines.push('目标 ' + summary.targets + ' 条，已删 ' + summary.done + ' 条，档位 ' + summary.level + '。');
        lines.push('全路径：' + (absentRows.length ? (allGreen ? '四面都清净' : '仍有面查得到') : '未验') + '。');
        if (res.bad.length) lines.push('内核报错：' + res.bad.join('；'));
        return { face: 'ok', reason: '', sections: sections, summary: summary, nextStore: res.finalStore, exportStore: exportStore, text: lines.join('\n') };
    }

    var PAGES = {
        Q8: {
            id: 'Q8',
            title: '真删除',
            plan: 'L29-BA8',
            engine: { global: 'LonShaArchiveDeletionPage', part: 'buildView', file: 'archive-deletion-page.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到删除源（不是「没有要删的」）。');
                var view = buildView(env.plugin);
                if (view.face === 'absent') return kit.blank('absent', this.title, view.text);
                var sec = view.sections;
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '目标', value: view.summary.targets },
                        { label: '已删', value: view.summary.done },
                        { label: '失败', value: view.summary.failed },
                        { label: '档位', value: view.summary.level },
                        { label: '全路径', value: view.summary.targets ? (view.summary.allPathClean ? '清净' : '未清净') : '未验' }
                    ],
                    sections: [
                        { kind: 'table', title: '单条删除', columns: [{ key: 'id', label: '记录' }, { key: 'level', label: '档位' }, { key: 'ok', label: '结果' }, { key: 'body', label: '本体' }, { key: 'index', label: '索引' }, { key: 'summary', label: '摘要' }, { key: 'receipt', label: '回执' }], rows: sec.single.rows, emptyText: sec.single.text || '没有单条目标。' },
                        { kind: 'table', title: '按来源删', columns: [{ key: 'id', label: '记录' }, { key: 'level', label: '档位' }, { key: 'ok', label: '结果' }], rows: sec.bySource.rows, emptyText: sec.bySource.text || '没有来源目标。' },
                        { kind: 'table', title: '按楼层删', columns: [{ key: 'id', label: '记录' }, { key: 'level', label: '档位' }, { key: 'ok', label: '结果' }], rows: sec.byFloor.rows, emptyText: sec.byFloor.text || '没有楼层目标。' },
                        { kind: 'table', title: '全路径失效', columns: [{ key: 'id', label: '记录' }, { key: 'recall', label: '召回' }, { key: 'evidence', label: '证据' }, { key: 'timeline', label: '时间线' }, { key: 'injectable', label: '注入' }, { key: 'ok', label: '判定' }], rows: sec.allPath.rows, emptyText: sec.allPath.text || '没有可验目标。' },
                        { kind: 'table', title: '删除回执', columns: [{ key: 'id', label: '记录' }, { key: 'why', label: '来源' }, { key: 'level', label: '档位' }, { key: 'ok', label: '结果' }, { key: 'total', label: '清除面数' }], rows: sec.receipt.rows, emptyText: sec.receipt.text || '本次没有删除动作。' },
                        { kind: 'table', title: '脱敏导出', columns: [{ key: 'metric', label: '项' }, { key: 'value', label: '值' }], rows: sec.redacted.rows, emptyText: sec.redacted.text || '没有脱敏导出。' }
                    ],
                    notes: view.text.split('\n').concat([String(sec.receipt.persisted)]),
                    actions: [
                        { id: 'apply-delete', label: '把这次删除交给宿主并落盘回执' },
                        { id: 'export-redacted', label: '落盘一份脱敏导出读数' }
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
                if (actId === 'apply-delete') {
                    if (!view.summary.targets) return Promise.resolve({ ok: false, persisted: false, reason: 'no-targets' });
                    var appliedToHost = false;
                    var applyReason = 'host-apply-absent';
                    var applyResult = null;
                    if (typeof src.apply === 'function') {
                        try {
                            applyResult = src.apply(view.nextStore);
                            if (applyResult && typeof applyResult.then === 'function') {
                                return applyResult.then(function (r) {
                                    var okApply = !!(r && r.ok);
                                    return S.write(plugin, 'Q8', {
                                        deletion: {
                                            at: Date.now(), level: view.summary.level,
                                            targets: view.summary.targets, done: view.summary.done,
                                            appliedToHost: okApply, reason: okApply ? '' : textOf(r && r.reason)
                                        }
                                    }).then(function (w) {
                                        return { ok: !!w.ok, persisted: !!w.persisted, appliedToHost: okApply, reason: okApply ? '' : textOf(r && r.reason), write: w };
                                    });
                                });
                            }
                            appliedToHost = !!(applyResult && applyResult.ok);
                            applyReason = appliedToHost ? '' : textOf(applyResult && applyResult.reason) || 'host-apply-refused';
                        } catch (e) {
                            appliedToHost = false;
                            applyReason = 'host-apply-threw:' + textOf(e && e.message);
                        }
                    }
                    return Promise.resolve(S.write(plugin, 'Q8', {
                        deletion: {
                            at: Date.now(), level: view.summary.level,
                            targets: view.summary.targets, done: view.summary.done,
                            appliedToHost: appliedToHost, reason: applyReason
                        }
                    })).then(function (w) {
                        return { ok: !!w.ok, persisted: !!w.persisted, appliedToHost: appliedToHost, reason: applyReason, write: w };
                    });
                }
                if (actId === 'export-redacted') {
                    var P = proofOf();
                    if (!P || typeof P.exportJSON !== 'function') return Promise.resolve({ ok: false, persisted: false, reason: 'proof-kernel-absent' });
                    var pack = P.exportJSON(view.exportStore || view.nextStore, { desensitize: true, all: true });
                    if (view.sections.redacted.face === 'error') return Promise.resolve({ ok: false, persisted: false, reason: 'residue-present' });
                    return Promise.resolve(S.write(plugin, 'Q8', {
                        redacted: { at: Date.now(), count: listOf(pack.memories).length, desensitized: !!pack.desensitized }
                    })).then(function (w) {
                        return { ok: !!w.ok, persisted: !!w.persisted, count: listOf(pack.memories).length, write: w };
                    });
                }
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };
    return Object.freeze({ VERSION: VERSION, buildView: buildView, computeDeletion: computeDeletion, PAGES: PAGES });
}));