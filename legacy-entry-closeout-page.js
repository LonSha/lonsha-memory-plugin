/* ============================================================
 * legacy-entry-closeout-page.js - L29-BA18 旧入口收口
 *
 * 【治的欠债】删除这条链上有四个入口，语义各不相同：
 *   · CharacterMemoryBank.deleteMemory —— 按 id 扫**两个池**、软删入墓碑、
 *     事后复核残留（_lastUniqueHit 四态）；
 *   · index.js 的 OrganFallback.deleteMemory —— organs 缺席时的**常量桩**，
 *     永远 false（保留同名是因为 v3264 A 要求退路方法面与真实现逐名对齐）；
 *   · memory-center.forgetRow —— 原先写 `slot.deleteMemory?.(...)`，方法不在时
 *     可选链给 undefined，于是 reason 落 'not-found'：「判不了」被写成「没有」；
 *   · purgeTombstone —— 用 filter 删全部墓碑，与上面那条不是一套语义。
 *
 * 【本包做的收口】
 *   (1) 桩只会存在于 organs 缺席的退路里，页面必须把它**如实标出**，
 *       不许当成「删除失败」，更不许当成「没有这条」；
 *   (2) 旧调用先查方法面再调（memory-center 已改），页面把清单逐条对账；
 *   (3) 重复条目（同 id 在 core/recent 各一份）合并 = 删全部副本 + 恢复一份；
 *   (4) 冲突提醒只看可复核的事实：重复 id、事后残留、以及「说删了但没留痕」。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaLegacyEntryCloseoutPage = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    var VERSION = '1.0.0-l29ba18';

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
        } catch (e) { /* 宿主没有就按缺席处理 */ }
        return null;
    }
    function sourceOf(plugin) {
        var eng = plugin && objOf(plugin.engine);
        return eng ? objOf(eng.legacy) : null;
    }
    function storeOf() { return globalOf('LonShaPlayerFacesStore'); }
    function poolsOf(B, char) {
        var out = { core: [], recent: [] };
        try { var p = objOf(B.of(char)); if (p) { out.core = listOf(p.core); out.recent = listOf(p.recent); } } catch (e) { /* 读不到就空 */ }
        return out;
    }
    function countsOf(pools) {
        var m = {};
        listOf(pools.core).forEach(function (x) { var id = textOf(x && x.id); if (id) m[id] = (m[id] || 0) + 1; });
        listOf(pools.recent).forEach(function (x) { var id = textOf(x && x.id); if (id) m[id] = (m[id] || 0) + 1; });
        return m;
    }
    function dupList(pools) {
        var c = countsOf(pools), out = [];
        Object.keys(c).forEach(function (id) {
            if (c[id] > 1) {
                out.push({
                    id: id, total: c[id],
                    core: listOf(pools.core).filter(function (x) { return textOf(x && x.id) === id; }).length,
                    recent: listOf(pools.recent).filter(function (x) { return textOf(x && x.id) === id; }).length
                });
            }
        });
        return out.sort(function (a, b) { return b.total - a.total || (a.id < b.id ? -1 : 1); });
    }

    /* ---------------- 1) 桩与实现 ---------------- */
    function stubSection(B) {
        var has = B && typeof B.deleteMemory === 'function';
        var rows = [
            { method: 'deleteMemory', present: has ? '有' : '没有', kind: has ? (B._absent === true ? '常量桩（organs 缺席退路）' : '真实现') : '(入口不存在)' },
            { method: 'restoreMemory', present: typeof (B && B.restoreMemory) === 'function' ? '有' : '没有', kind: typeof (B && B.restoreMemory) === 'function' ? '真实现' : '(入口不存在)' },
            { method: 'listTombstones', present: typeof (B && B.listTombstones) === 'function' ? '有' : '没有', kind: typeof (B && B.listTombstones) === 'function' ? '可读墓碑' : '(入口不存在)' },
            { method: '_lastUniqueHit', present: B && B._lastUniqueHit !== undefined ? '有' : '没有', kind: B && B._lastUniqueHit !== undefined ? '后置条件读数' : '(没有复核读数)' }
        ];
        if (!has) {
            return { face: 'error', rows: rows, kind: 'absent', text: '这个宿主根本没有删除入口（不是「删除失败」，也不是「这条不存在」）。' };
        }
        if (B._absent === true) {
            return {
                face: 'partial', rows: rows, kind: 'fallback-stub',
                text: '当前是 organs 缺席时的**常量桩**：它删不掉任何东西。同名保留是 v3264 A 的退路方法面对账要求，所以本包不硬删它，而是让调用面先查方法面（memory-center 已改），不再把桩读成「没有这条」。'
            };
        }
        return { face: 'ok', rows: rows, kind: 'real', text: '当前是真实现：按 id 扫两个池、软删入墓碑、事后复核残留。' };
    }

    /* ---------------- 2) 重复条目 ---------------- */
    function duplicateSection(B, char) {
        var pools = poolsOf(B, char);
        var dups = dupList(pools);
        var total = listOf(pools.core).length + listOf(pools.recent).length;
        if (!total) {
            return { face: 'empty', rows: [], list: [], text: ('角色「' + textOf(char) + '」池里一条记忆都没有：没有可合并的重复项（空池不是「合并失败」）。'), total: 0 };
        }
        return {
            face: 'ok',
            rows: dups.map(function (d) { return { id: d.id, core: d.core, recent: d.recent, total: d.total }; }),
            list: dups, total: total,
            text: dups.length
                ? ('发现 ' + dups.length + ' 个 id 在两个池里有多份副本：合并口径是「删全部副本 + 恢复一份」。')
                : ('池里 ' + total + ' 条记忆，同 id 没有重复副本。')
        };
    }

    /* ---------------- 3) 语义统一 ---------------- */
    function semanticsSection(B) {
        var rows = [
            { entry: 'deleteMemory', semantics: '按 id 扫 core+recent 全部副本，逐份入墓碑，事后复核零命中', state: typeof B.deleteMemory === 'function' ? '在' : '缺' },
            { entry: 'restoreMemory', semantics: '从墓碑取一份；池里已有就不再复制（already-present）', state: typeof B.restoreMemory === 'function' ? '在' : '缺' },
            { entry: 'purgeTombstone', semantics: '按 id filter 清墓碑（只动墓碑，不动活体）', state: typeof B.purgeTombstone === 'function' ? '在' : '缺' },
            { entry: 'forgetRow（memory-center）', semantics: '先查方法面；没有实现报 memory-delete-absent，不再退化成 not-found', state: '已收口' }
        ];
        var missing = rows.filter(function (r) { return r.state === '缺'; }).map(function (r) { return r.entry; });
        var hasPost = B._lastUniqueHit !== undefined || typeof B.deleteMemory === 'function';
        return {
            face: missing.length ? 'error' : 'ok', rows: rows, missing: missing,
            text: missing.length
                ? ('这些入口缺实现：' + missing.join('、') + '（缺入口不等于「没有可删的」）。')
                : ('四条入口语义已划清：删除只走 deleteMemory 一套口径（扫全部副本 + 墓碑 + 后置条件），墓碑清理单独一条。' + (hasPost ? '' : ' 但没有 _lastUniqueHit 复核读数：删没删干净判不了。'))
        };
    }

    /* ---------------- 4) 合并重复条目 ----------------
     * 渲染不许有副作用：buildView 只出**计划**，真正动手在 save-merge 动作里。
     *   （先前版本在 buildView 里就删+恢复，第二次渲染时已经没得可合，
     *    动作于是永远报「没执行」——这是自己给自己挖的坑。） */
    function mergeSection(B, char, id) {
        var pools = poolsOf(B, char);
        var dups = dupList(pools);
        if (!dups.length) {
            return { face: 'absent', planned: false, performed: false, rows: [], text: '没有重复条目：合并这一步不需要做。' };
        }
        var target = textOf(id).trim();
        var pick = target ? dups.filter(function (d) { return d.id === target; })[0] : dups[0];
        if (!pick) {
            return { face: 'error', planned: false, performed: false, rows: [], text: ('指定的 id「' + target + '」没有重复副本：不拿别的条目顶替。') };
        }
        return {
            face: 'ok', planned: true, performed: false, rows: [
                { step: '待合并副本', value: pick.total },
                { step: 'core / recent', value: pick.core + ' / ' + pick.recent },
                { step: '合并口径', value: '删全部副本 + 恢复一份' }
            ], id: pick.id, before: pick.total,
            text: ('计划合并「' + pick.id + '」：' + pick.total + ' 份副本先删净再恢复一份（点保存才动手）。')
        };
    }
    function applyMerge(B, char, id) {
        var plan = mergeSection(B, char, id);
        if (plan.face !== 'ok' || !plan.planned) {
            return { face: plan.face, performed: false, rows: [], id: textOf(plan.id), text: plan.text };
        }
        var before = plan.before, pickId = plan.id;
        var del = false;
        try { del = B.deleteMemory(char, pickId, { deletedBy: 'legacy-closeout', reason: 'merge-duplicates' }); } catch (e) { del = false; }
        var hit = objOf(B._lastUniqueHit);
        var tombs = [];
        try { tombs = listOf(B.listTombstones(char)).filter(function (t) { return textOf(objOf(t && t.item) && t.item.id) === pickId; }); } catch (e) { tombs = []; }
        var restored = false;
        try { restored = B.restoreMemory(char, pickId) === true; } catch (e) { restored = false; }
        var after = countsOf(poolsOf(B, char))[pickId] || 0;
        var ok = del === true && after === 1 && (!hit || textOf(hit.verdict) === 'hit');
        var rows = [
            { step: '合并前副本', value: before },
            { step: '删后残留', value: hit ? numOf(hit.remain) : null },
            { step: '墓碑条数', value: tombs.length },
            { step: '恢复一份', value: restored ? '成功' : '失败' },
            { step: '合并后副本', value: after }
        ];
        return {
            face: ok ? 'ok' : 'error', performed: true, rows: rows, id: pickId,
            before: before, after: after, verdict: hit ? textOf(hit.verdict) : '',
            text: ok
                ? ('已合并「' + pickId + '」：' + before + ' 份副本删净（墓碑 ' + tombs.length + ' 条），再恢复一份，现在恰好 1 份。')
                : ('合并没做成：「' + pickId + '」删后残留 ' + textOf(after) + ' 份，判定 ' + (hit ? textOf(hit.verdict) : '无读数') + '。删不干净必须喊出来。')
        };
    }

    /* ---------------- 5) 冲突提醒 ---------------- */
    function conflictSection(B, char, dups, mergeRes) {
        var alerts = [];
        listOf(dups).forEach(function (d) {
            alerts.push({ kind: '重复副本', id: d.id, detail: 'core ' + d.core + ' 份 / recent ' + d.recent + ' 份', fatal: false });
        });
        var hit = objOf(B && B._lastUniqueHit);
        if (hit && textOf(hit.verdict) === 'postcondition-failed') {
            alerts.push({ kind: '事后残留', id: textOf(hit.id), detail: '删过手但仍有 ' + textOf(hit.remain) + ' 份', fatal: true });
        }
        if (mergeRes && mergeRes.performed && mergeRes.face === 'error') {
            alerts.push({ kind: '合并未达成', id: textOf(mergeRes.id), detail: '合并后仍不是恰好一份', fatal: true });
        }
        if (hit && textOf(hit.verdict) === 'miss') {
            alerts.push({ kind: '删除未命中', id: textOf(hit.id), detail: '按 id 删的时候一份都没命中', fatal: true });
        }
        var fatal = alerts.filter(function (a) { return a.fatal; }).length;
        return {
            face: fatal ? 'error' : 'ok', rows: alerts, fatal: fatal, count: alerts.length,
            text: fatal
                ? ('有 ' + fatal + ' 条必须处理的冲突：' + alerts.filter(function (a) { return a.fatal; }).map(function (a) { return a.kind + '（' + a.id + '）'; }).join('、') + '。')
                : (alerts.length ? ('提醒 ' + alerts.length + ' 条（重复副本可在本页合并；没有必须拦下的冲突）。') : '没有冲突：池里没有重复副本，也没有删后残留的读数。')
        };
    }

    /* ---------------- 6) 旧调用迁移 ---------------- */
    function migrateSection(calls) {
        var list = listOf(calls);
        if (!list.length) {
            return { face: 'absent', rows: [], text: '宿主没交旧调用清单（engine.legacy.calls）：不冒充「旧调用都迁完了」。', pending: 0 };
        }
        var rows = list.map(function (c) {
            var x = objOf(c) || {};
            var checked = x.checked === true;
            var optional = x.optional === true;
            return {
                name: textOf(x.name) || '(未命名)',
                pattern: textOf(x.pattern) || '(未写)',
                checked: checked ? '先查方法面' : '直接可选链',
                state: (optional && !checked) ? '未迁移（会把「没实现」读成「没有」）' : '已迁移'
            };
        });
        var pending = rows.filter(function (r) { return /未迁移/.test(r.state); }).length;
        return {
            face: pending ? 'error' : 'ok', rows: rows, pending: pending,
            text: pending
                ? ('还有 ' + pending + ' 处旧调用没迁移：它们仍可能把「宿主没有这个能力」报成「这条已经没有了」。')
                : ('旧调用 ' + rows.length + ' 处全部先查方法面再调：没有实现时报 memory-delete-absent / memory-restore-absent。')
        };
    }

    /* ---------------- 汇总 ---------------- */
    function buildView(plugin) {
        var src = sourceOf(plugin);
        if (!src) {
            return { face: 'absent', reason: 'source-absent', sections: {}, text: '宿主没给收口源（engine.legacy）：没有可收口的入口，不冒充「旧入口已收口」。', summary: {} };
        }
        var B = objOf(src.bank) || globalOf('LonShaCharacterMemoryBank');
        if (!B) {
            return { face: 'absent', reason: 'bank-absent', sections: {}, text: '没拿到记忆库实例（engine.legacy.bank）：判不了桩与语义。', summary: {} };
        }
        var char = textOf(src.char).trim();
        if (!char) {
            return { face: 'absent', reason: 'char-absent', sections: {}, text: '没给角色名：池子按角色分，不知道看谁的就判不了。', summary: {} };
        }
        var stub = stubSection(B);
        var duplicated = duplicateSection(B, char);
        var semantics = semanticsSection(B);
        var merge = mergeSection(B, char, src.merge);
        var conflict = conflictSection(B, char, duplicated.list, merge);
        var migrate = migrateSection(src.calls);
        var blockers = [];
        if (stub.face === 'error') blockers.push('stub-absent-entry');
        if (semantics.face === 'error') blockers.push('semantics-missing');
        if (merge.face === 'error') blockers.push('merge-failed');
        if (conflict.face === 'error') blockers.push('conflict');
        if (migrate.face === 'error') blockers.push('legacy-calls-pending');
        var summary = {
            version: VERSION, char: char,
            impl: stub.kind,
            pool: duplicated.total, dups: listOf(duplicated.list).length,
            mergePlanned: !!merge.planned, mergeId: textOf(merge.id), mergeBefore: numOf(merge.before),
            conflicts: listOf(conflict.rows).length, fatal: numOf(conflict.fatal) || 0,
            legacy: listOf(migrate.rows).length, pending: numOf(migrate.pending) || 0,
            blockers: blockers
        };
        var lines = [];
        lines.push('实现：' + (stub.kind === 'real' ? '真实现' : (stub.kind === 'fallback-stub' ? '常量桩（organs 缺席退路）' : '没有入口')) + '。');
        lines.push(duplicated.text);
        lines.push(semantics.text);
        lines.push(merge.text);
        lines.push(conflict.text);
        lines.push(migrate.text);
        lines.push('迁移说明：删除只走 CharacterMemoryBank.deleteMemory 一套口径（扫 core+recent 全部副本 -> 逐份入墓碑 -> 事后复核零命中）；调用方必须先查方法面，没有实现就报 memory-delete-absent，不得退化成 not-found。OrganFallback.deleteMemory 的常量桩按 v3264 A 的方法面对账保留，但它只在 organs 缺席时可达，且已不能被静默误读。');
        return {
            face: 'ok', reason: '',
            sections: { stub: stub, duplicate: duplicated, semantics: semantics, merge: merge, conflict: conflict, migrate: migrate },
            summary: summary, text: lines.join('\n')
        };
    }

    var PAGES = {
        Q18: {
            id: 'Q18',
            title: '旧入口收口',
            plan: 'L29-BA18',
            engine: { global: 'LonShaLegacyEntryCloseoutPage', part: 'buildView', file: 'legacy-entry-closeout-page.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到收口源（不是「没有旧入口」）。');
                var view = buildView(env.plugin);
                if (view.face !== 'ok') return kit.blank(view.face === 'error' ? 'error' : 'absent', this.title, view.text);
                var s = view.sections;
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '池里条数', value: view.summary.pool },
                        { label: '重复 id', value: view.summary.dups },
                        { label: '冲突', value: view.summary.conflicts },
                        { label: '旧调用待迁', value: view.summary.pending }
                    ],
                    sections: [
                        { kind: 'table', title: '桩与实现', columns: [{ key: 'method', label: '入口' }, { key: 'present', label: '在不在' }, { key: 'kind', label: '性质' }], rows: s.stub.rows, emptyText: s.stub.text || '没有入口读数。' },
                        { kind: 'table', title: '重复条目', columns: [{ key: 'id', label: 'id' }, { key: 'core', label: 'core' }, { key: 'recent', label: 'recent' }, { key: 'total', label: '合计' }], rows: s.duplicate.rows, emptyText: s.duplicate.text || '没有重复条目。' },
                        { kind: 'table', title: '语义统一', columns: [{ key: 'entry', label: '入口' }, { key: 'semantics', label: '语义' }, { key: 'state', label: '状态' }], rows: s.semantics.rows, emptyText: s.semantics.text || '没有语义读数。' },
                        { kind: 'table', title: '合并结果', columns: [{ key: 'step', label: '步骤' }, { key: 'value', label: '值' }], rows: s.merge.rows, emptyText: s.merge.text || '没有需要合并的重复条目。' },
                        { kind: 'table', title: '冲突提醒', columns: [{ key: 'kind', label: '类型' }, { key: 'id', label: 'id' }, { key: 'detail', label: '细节' }], rows: s.conflict.rows, emptyText: s.conflict.text || '没有冲突。' },
                        { kind: 'table', title: '旧调用迁移', columns: [{ key: 'name', label: '调用点' }, { key: 'pattern', label: '写法' }, { key: 'checked', label: '方法面' }, { key: 'state', label: '状态' }], rows: s.migrate.rows, emptyText: s.migrate.text || '没交旧调用清单。' }
                    ],
                    notes: view.text.split('\n'),
                    actions: [
                        { id: 'save-report', label: '落盘收口读数' },
                        { id: 'save-merge', label: '落盘合并结果' }
                    ]
                });
            },
            run: function (plugin, actId) {
                var S = storeOf();
                if (!S) return Promise.resolve({ ok: false, persisted: false, reason: 'store-absent' });
                if (!plugin) return Promise.resolve({ ok: false, persisted: false, reason: 'plugin-absent' });
                if (!sourceOf(plugin)) return Promise.resolve({ ok: false, persisted: false, reason: 'source-absent' });
                var view = buildView(plugin);
                if (view.face !== 'ok') return Promise.resolve({ ok: false, persisted: false, reason: 'view-not-ok' });
                if (actId === 'save-report') {
                    return Promise.resolve(S.write(plugin, 'Q18', {
                        report: {
                            at: Date.now(),
                            char: view.summary.char,
                            impl: view.summary.impl,
                            pool: view.summary.pool,
                            dups: view.summary.dups,
                            mergePlanned: view.summary.mergePlanned,
                            mergeId: view.summary.mergeId,
                            conflicts: view.summary.conflicts,
                            fatal: view.summary.fatal,
                            legacy: view.summary.legacy,
                            pending: view.summary.pending,
                            blockers: listOf(view.summary.blockers).slice()
                        }
                    })).then(function (w) {
                        return {
                            ok: !!w.ok, persisted: !!w.persisted,
                            dups: view.summary.dups, conflicts: view.summary.conflicts,
                            pending: view.summary.pending, write: w
                        };
                    });
                }
                if (actId === 'save-merge') {
                    var srcNow = sourceOf(plugin);
                    var m = applyMerge(objOf(srcNow.bank), textOf(srcNow.char).trim(), srcNow.merge);
                    if (!m.performed) return Promise.resolve({ ok: false, persisted: false, reason: 'merge-not-performed', detail: m.text });
                    return Promise.resolve(S.write(plugin, 'Q18', {
                        merge: {
                            at: Date.now(),
                            id: textOf(m.id),
                            before: numOf(m.before),
                            after: numOf(m.after),
                            verdict: textOf(m.verdict),
                            ok: m.face === 'ok',
                            text: textOf(m.text).slice(0, 160)
                        }
                    })).then(function (w) {
                        return { ok: !!w.ok, persisted: !!w.persisted, id: textOf(m.id), after: numOf(m.after), write: w };
                    });
                }
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };
    return Object.freeze({
        VERSION: VERSION,
        buildView: buildView,
        stubSection: stubSection,
        mergeSection: mergeSection,
        applyMerge: applyMerge,
        migrateSection: migrateSection,
        PAGES: PAGES
    });
});