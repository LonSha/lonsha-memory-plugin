/* ============================================================
 * forgetting-right-page.js - [L29-BA9] 权利被遗忘（六件成对）
 * ------------------------------------------------------------
 * 六件：范围预演 / 影响清单 / 分档执行 / 执行回执 /
 *       脱敏导出 / 审计轨迹。
 *
 * 判据来源（复用既有内核）：
 *   · 范围与回执 —— privacy-forgetting-proof.SCOPES / forget：
 *     四档 scope（one / person / range / all），回执带
 *     deletedCount / deletedIds / digest / what / people；
 *   · 分档执行 —— memory-forget-cascade.forget 的三档
 *     (mask / purge / purge_all) 逐档跑同一批 id；
 *   · 脱敏导出 —— exportJSON(desensitize)；
 *   · 审计 —— receipts 里 kind='forget' 的历次记录 + denyList。
 *
 * 纪律：未知 scope 要点名拒绝，不许退回 all。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaForgettingRightPage = factory();
}(typeof window !== 'undefined' ? window : globalThis, function () {
    var VERSION = '1.0.0';

    function objOf(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v === null || v === undefined ? '' : String(v); }
    function numOf(v) { if (v === null || v === undefined || v === '') return null; var n = Number(v); return isFinite(n) ? n : null; }
    function proofOf() {
        if (typeof window !== 'undefined' && window.LonShaForgettingProof) return window.LonShaForgettingProof;
        if (typeof globalThis !== 'undefined' && globalThis.LonShaForgettingProof) return globalThis.LonShaForgettingProof;
        return null;
    }
    function cascadeOf() {
        if (typeof window !== 'undefined' && window.LonShaForgetCascade) return window.LonShaForgetCascade;
        if (typeof globalThis !== 'undefined' && globalThis.LonShaForgetCascade) return globalThis.LonShaForgetCascade;
        return null;
    }
    function storeOf() {
        if (typeof window !== 'undefined' && window.LonShaPlayerFacesStore) return window.LonShaPlayerFacesStore;
        if (typeof globalThis !== 'undefined' && globalThis.LonShaPlayerFacesStore) return globalThis.LonShaPlayerFacesStore;
        return null;
    }
    function sourceOf(plugin) {
        if (!plugin) return null;
        if (plugin.engine && objOf(plugin.engine.forgettingRight)) return plugin.engine.forgettingRight;
        if (objOf(plugin.forgettingRight)) return plugin.forgettingRight;
        return null;
    }
    var TIER_ORDER = ['mask', 'purge', 'purge_all'];
    function tierListOf(src) {
        var given = listOf(src.tiers).map(textOf).filter(function (t) { return TIER_ORDER.indexOf(t) >= 0; });
        if (!given.length) return ['purge'];
        /* 按档位由轻到重排（并入参顺序无关，但同一档去重） */
        var out = [];
        TIER_ORDER.forEach(function (t) { if (given.indexOf(t) >= 0) out.push(t); });
        return out;
    }

    function buildView(plugin) {
        var src = sourceOf(plugin);
        if (!src) return { face: 'absent', reason: 'source-absent', text: '宿主没有给遗忘源：权利被遗忘不在装载面（不是「没有可忘的」）。', sections: {}, summary: null };
        var P = proofOf();
        if (!P || typeof P.forget !== 'function') return { face: 'absent', reason: 'proof-kernel-absent', text: 'privacy-forgetting-proof.js 没进装载面：范围遗忘不可用。', sections: {}, summary: null };
        var scopes = listOf(P.SCOPES).map(textOf);
        var scope = textOf(src.scope);
        var target = objOf(src.target) ? src.target : {};

        /* 1) 范围预演：白名单 + 人话；未知 scope 点名拒绝，不退回 all */
        var known = scopes.indexOf(scope) >= 0;
        var preview = {
            face: known ? 'ok' : 'rejected',
            rows: [
                { metric: '范围', value: known ? scope : (scope || '未给') },
                { metric: '可选', value: scopes.join(' / ') },
                { metric: '说明', value: known ? textOf(src.scopeNote) || '按范围删除，按档位执行' : '未在白名单里：拒绝执行' }
            ],
            text: known ? '' : ('范围「' + (scope || '空') + '」不在白名单：不会退回 all。')
        };

        /* 影响清单：用内核预演一次（纯函数，不改入参） */
        var plan = { ok: false, ids: [], receipt: null, store: null, bad: [] };
        if (known) {
            var r = P.forget(src.store, scope, target, { at: textOf(src.at) });
            if (r && r.ok) {
                plan.ok = true;
                plan.ids = listOf(r.receipt && r.receipt.deletedIds);
                plan.receipt = r.receipt;
                plan.store = r.store;
            } else {
                plan.bad = listOf(r && r.bad);
            }
        }
        var memById = {};
        listOf(objOf(src.store) ? src.store.memories : null).forEach(function (m) {
            if (objOf(m)) memById[textOf(m.id)] = m;
        });
        var impactRows = plan.ids.map(function (id) {
            var m = memById[textOf(id)] || {};
            var t = textOf(m.text);
            return {
                id: textOf(id),
                excerpt: t.length > 24 ? (t.slice(0, 24) + '...') : (t || '（正文为空）'),
                people: listOf(m.persons).map(textOf).join(' ') || textOf(m.owner) || '未标',
                source: textOf(m.sessionId) + (numOf(m.floor) === null ? '' : (' / 第 ' + m.floor + ' 楼'))
            };
        });
        var impact = {
            face: impactRows.length ? 'ok' : (known ? 'empty' : 'rejected'),
            rows: impactRows,
            text: !known ? '范围未通过预演：影响面不成立。' : (impactRows.length ? '' : '这个范围下没有匹配记录（与「范围写错」不同）。')
        };

        /* 3) 分档执行：逐档对同一批 id 跑 cascade */
        var C = cascadeOf();
        var tiers = tierListOf(src);
        var tierRows = [];
        var tierStore = plan.store;
        var tierBad = [];
        if (C && typeof C.forget === 'function' && plan.ok) {
            var cur = plan.store;
            tiers.forEach(function (lv) {
                var done = 0, failed = 0, cleared = 0;
                plan.ids.forEach(function (id) {
                    var one = C.forget(cur, id, lv, { at: textOf(src.at) });
                    if (one && one.ok) {
                        cur = one.store;
                        done += 1;
                        cleared += (numOf(one.before && one.before.body) || 0) + (numOf(one.before && one.before.index) || 0)
                            + (numOf(one.before && one.before.summary) || 0) + (numOf(one.before && one.before.receipt) || 0);
                    } else {
                        failed += 1;
                        tierBad.push(lv + ':' + id + ':' + listOf(one && one.bad).join(','));
                    }
                });
                tierRows.push({ tier: lv, done: done, failed: failed, cleared: cleared, state: failed ? '有失败' : '完成' });
            });
            tierStore = cur;
        }
        var tiered = {
            face: tierRows.length ? (tierBad.length ? 'error' : 'ok') : 'absent',
            rows: tierRows,
            text: tierRows.length ? (tierBad.length ? ('有 ' + tierBad.length + ' 次执行失败：' + tierBad.join('；')) : '') : (C ? '没有可执行的范围。' : 'memory-forget-cascade.js 不在装载面：分档执行不可用。')
        };

        /* 4) 执行回执（内核 receipt，逐字段） */
        var rc = plan.receipt;
        var receipt = {
            face: rc ? 'ok' : 'absent',
            rows: rc ? [
                { metric: '范围', value: textOf(rc.scope) },
                { metric: '删除条数', value: numOf(rc.deletedCount) === null ? '未量' : rc.deletedCount },
                { metric: '摘要', value: textOf(rc.digest) },
                { metric: '涉及人物', value: listOf(rc.people).join(' ') || '无' },
                { metric: '人话', value: textOf(rc.what) },
                { metric: '面', value: listOf(rc.surfaces).join('/') }
            ] : [],
            text: rc ? '' : '没有执行回执：范围未通过，或内核没给回执。'
        };

        /* 5) 脱敏导出（只在回执成立时给） */
        var redacted = { face: 'absent', rows: [], residue: [], text: '没有执行结果：不导出。' };
        if (plan.store && typeof P.exportJSON === 'function') {
            var pack = P.exportJSON(plan.store, { desensitize: true, all: true });
            var mems = listOf(pack.memories);
            var names = listOf(rc && rc.people).map(textOf).filter(Boolean);
            var residue = [];
            mems.forEach(function (m) {
                var t = textOf(m.text) + ' ' + listOf(m.persons).join(' ');
                names.forEach(function (n) { if (t.indexOf(n) >= 0) residue.push({ id: textOf(m.id), name: n }); });
            });
            redacted = {
                face: residue.length ? 'error' : 'ok',
                rows: [
                    { metric: '导出条数', value: mems.length },
                    { metric: '脱敏', value: pack.desensitized ? '是' : '否' },
                    { metric: '被删人物', value: names.join(' ') || '无' },
                    { metric: '残留', value: residue.length }
                ],
                residue: residue,
                text: residue.length ? '导出里仍能读到被删人物：脱敏不算通过。' : ''
            };
        }

        /* 6) 审计轨迹：receipts 里 kind='forget' 的历次 + 拒绝名单 */
        var history = listOf(tierStore ? tierStore.receipts : (objOf(src.store) ? src.store.receipts : null))
            .filter(function (x) { return objOf(x) && textOf(x.kind) === 'forget'; });
        var deny = (typeof P.denyList === 'function') ? listOf(P.denyList(tierStore || src.store)) : [];
        var audit = {
            face: history.length ? 'ok' : 'empty',
            rows: history.map(function (h, i) {
                return {
                    index: i + 1,
                    scope: textOf(h.scope),
                    deleted: numOf(h.deleted) === null ? '未量' : h.deleted,
                    digest: textOf(h.digest),
                    people: listOf(h.people).join(' ') || '无',
                    at: textOf(h.at) || '未标时间'
                };
            }),
            deny: deny.map(textOf),
            text: history.length ? '' : '还没有任何遗忘审计记录（与「审计丢失」不同）。'
        };

        var summary = {
            scope: scope,
            scopeKnown: known,
            planned: plan.ids.length,
            tiers: tiers,
            tiersDone: tierRows.filter(function (r) { return r.failed === 0; }).length,
            digest: textOf(rc && rc.digest),
            auditCount: history.length,
            denyCount: deny.length,
            bad: plan.bad.concat(tierBad)
        };
        var sections = { preview: preview, impact: impact, tiered: tiered, receipt: receipt, redacted: redacted, audit: audit };
        var lines = [];
        lines.push('范围 ' + (scope || '未给') + '，命中 ' + summary.planned + ' 条，档位 ' + tiers.join(' > ') + '。');
        lines.push('回执摘要 ' + (summary.digest || '无') + '；审计 ' + summary.auditCount + ' 条。');
        if (summary.bad.length) lines.push('内核报错：' + summary.bad.join('；'));
        return { face: 'ok', reason: '', sections: sections, summary: summary, nextStore: tierStore, exportStore: plan.store, text: lines.join('\n') };
    }

    var PAGES = {
        Q9: {
            id: 'Q9',
            title: '权利被遗忘',
            plan: 'L29-BA9',
            engine: { global: 'LonShaForgettingRightPage', part: 'buildView', file: 'forgetting-right-page.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到遗忘源（不是「没有可忘的」）。');
                var view = buildView(env.plugin);
                if (view.face === 'absent') return kit.blank('absent', this.title, view.text);
                var sec = view.sections;
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '范围', value: view.summary.scope || '未给' },
                        { label: '命中', value: view.summary.planned },
                        { label: '档位', value: view.summary.tiers.join(' > ') },
                        { label: '审计', value: view.summary.auditCount }
                    ],
                    sections: [
                        { kind: 'table', title: '范围预演', columns: [{ key: 'metric', label: '项' }, { key: 'value', label: '值' }], rows: sec.preview.rows, emptyText: sec.preview.text || '没有范围。' },
                        { kind: 'table', title: '影响清单', columns: [{ key: 'id', label: '记录' }, { key: 'excerpt', label: '摘录' }, { key: 'people', label: '人物' }, { key: 'source', label: '来源' }], rows: sec.impact.rows, emptyText: sec.impact.text || '没有命中的记录。' },
                        { kind: 'table', title: '分档执行', columns: [{ key: 'tier', label: '档位' }, { key: 'done', label: '完成' }, { key: 'failed', label: '失败' }, { key: 'cleared', label: '清除面数' }, { key: 'state', label: '状态' }], rows: sec.tiered.rows, emptyText: sec.tiered.text || '没有可执行的范围。' },
                        { kind: 'table', title: '执行回执', columns: [{ key: 'metric', label: '项' }, { key: 'value', label: '值' }], rows: sec.receipt.rows, emptyText: sec.receipt.text || '没有回执。' },
                        { kind: 'table', title: '脱敏导出', columns: [{ key: 'metric', label: '项' }, { key: 'value', label: '值' }], rows: sec.redacted.rows, emptyText: sec.redacted.text || '没有导出。' },
                        { kind: 'table', title: '审计轨迹', columns: [{ key: 'index', label: '序' }, { key: 'scope', label: '范围' }, { key: 'deleted', label: '条数' }, { key: 'digest', label: '摘要' }, { key: 'people', label: '人物' }, { key: 'at', label: '时间' }], rows: sec.audit.rows, emptyText: sec.audit.text || '还没有审计记录。' }
                    ],
                    notes: view.text.split('\n').concat(sec.audit.deny.length ? ['拒绝名单：' + sec.audit.deny.join('、')] : []),
                    actions: [
                        { id: 'execute', label: '按范围执行遗忘并落盘回执' },
                        { id: 'export-audit', label: '落盘一份审计摘要' }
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
                if (actId === 'execute') {
                    if (!view.summary.scopeKnown) return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-scope:' + view.summary.scope });
                    if (!view.summary.planned) return Promise.resolve({ ok: false, persisted: false, reason: 'no-impact' });
                    if (view.summary.bad.length) return Promise.resolve({ ok: false, persisted: false, reason: 'kernel-failed' });
                    var appliedToHost = false;
                    var applyReason = 'host-apply-absent';
                    var out = null;
                    if (typeof src.apply === 'function') {
                        try {
                            out = src.apply(view.nextStore);
                        } catch (e) {
                            applyReason = 'host-apply-threw:' + textOf(e && e.message);
                        }
                    }
                    var finish = function (r) {
                        var okApply = !!(r && r.ok);
                        var why = okApply ? '' : (textOf(r && r.reason) || applyReason);
                        return Promise.resolve(S.write(plugin, 'Q9', {
                            execution: {
                                at: Date.now(), scope: view.summary.scope,
                                planned: view.summary.planned, digest: view.summary.digest,
                                tiers: view.summary.tiers, appliedToHost: okApply, reason: why
                            }
                        })).then(function (w) {
                            return { ok: !!w.ok, persisted: !!w.persisted, appliedToHost: okApply, reason: why, digest: view.summary.digest, write: w };
                        });
                    };
                    if (out && typeof out.then === 'function') return out.then(finish);
                    if (typeof src.apply !== 'function') return finish(null);
                    if (out && out.ok) return finish(out);
                    return finish(out || { ok: false, reason: applyReason });
                }
                if (actId === 'export-audit') {
                    var rows = view.sections.audit.rows;
                    if (!rows.length) return Promise.resolve({ ok: false, persisted: false, reason: 'no-audit-records' });
                    return Promise.resolve(S.write(plugin, 'Q9', {
                        audit: {
                            at: Date.now(), count: rows.length,
                            digests: rows.map(function (r) { return textOf(r.digest); }),
                            deny: listOf(view.sections.audit.deny)
                        }
                    })).then(function (w) {
                        return { ok: !!w.ok, persisted: !!w.persisted, count: rows.length, write: w };
                    });
                }
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };
    return Object.freeze({ VERSION: VERSION, buildView: buildView, PAGES: PAGES });
}));