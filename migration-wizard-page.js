/* ============================================================
 * migration-wizard-page.js - L29-EA14 迁移向导
 *
 * 【治的欠债】迁移内核（M7-O9）已经能把「跨项目搬记忆」做成一次可预览、可排除、
 *   可脱敏、可撤销的事务；但没有任何一面对玩家说清楚：
 *     · 这次要从哪个项目搬到哪个项目，几密级各多少条；
 *     · 哪些默认就被 fail-closed 留在原地，哪些是玩家手动放开的；
 *     · 目标已有同名键时，哪些条会被改名而不是覆盖；
 *     · 演练下来到底带走几条、留下几条、为什么留下；
 *     · 撤销凭据注入的是哪几个键，撤销之后目标还剩什么。
 *
 * 【六件事 + 导出】预览分组 / 逐条决策 / fail-closed 防越界 / 冲突预检 /
 *   演练结果与未迁移清单 / 撤销预览 / 导出。
 *
 * 【四条纪律】
 *   (1) 一律走内核：预览、决策、演练、撤销全部调 memory-migration-boundary，页面不自己判密级。
 *   (2) 演练不等于落库：本页只调纯函数拿结果，一个键都不写进任何项目。
 *   (3) 默认闭合被放开必须点名：私密/未证实的条被带走时，逐条红出来，不混进「都安排好了」。
 *   (4) 脱敏没给敏感词等于没脱敏：标了 anonymize 却没敏感词的条，单列出来红。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaMigrationWizardPage = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    var VERSION = '1.0.0-l29ea14';
    var MAX_ROWS = 40;
    var LEAK = /(\/home\/|node_modules|undefined|\[object Object\])/;
    var DECISION_LABEL = { include: '带走', exclude: '留下', anonymize: '脱敏带走' };
    var TIER_LABEL = {
        public_known: '公开已知',
        character_exclusive: '角色独知',
        private_self: '私密自知',
        unproven: '未证实'
    };
    var TIERS = ['public_known', 'character_exclusive', 'private_self', 'unproven'];
    var DECISIONS = ['include', 'exclude', 'anonymize'];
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
    function kernelOf() { return globalOf('LonShaMemoryMigrationBoundary'); }
    function storeOf() { return globalOf('LonShaPlayerFacesStore'); }
    function sourceOf(plugin) {
        var e = objOf(plugin && plugin.engine);
        return e ? objOf(e.migration) : null;
    }
    function tierLabel(t) { return TIER_LABEL[textOf(t)] || (textOf(t) || '密级未写'); }
    function decisionLabel(d) { return DECISION_LABEL[textOf(d)] || (textOf(d) || '未决策'); }
    /* 预览 + 逐条决策：非法决策值不许被内核静默降级成 exclude，这里先筛出来点名。 */
    function buildPreview(src, K) {
        var preview = K.generateMigrationPreview(
            textOf(src.sourceProjectId), textOf(src.targetProjectId), listOf(src.candidates));
        var decisions = objOf(src.decisions) || {};
        var invalid = [];
        Object.keys(decisions).forEach(function (key) {
            var d = textOf(decisions[key]);
            if (!d) return;
            if (DECISIONS.indexOf(d) < 0) { invalid.push(key + '=' + d); return; }
            preview = K.updateCandidateDecision(preview, key, d);
        });
        return { preview: preview, invalid: invalid };
    }
    /* ---------------- 1) 预览分组 ---------------- */
    function outlineSection(src, preview) {
        var cands = listOf(preview.candidates);
        if (!cands.length) {
            return {
                face: 'empty', rows: [], verdict: 'no-candidates', blockers: [],
                text: '源项目没有可搬的条目：这不是「都搬完了」，是这次没有候选。'
            };
        }
        var byTier = {};
        TIERS.forEach(function (t) { byTier[t] = 0; });
        cands.forEach(function (c) {
            var t = textOf(c.tier);
            byTier[t] = (byTier[t] || 0) + 1;
        });
        var branches = {};
        cands.forEach(function (c) { branches[textOf(c.branch) || 'main'] = 1; });
        var rows = TIERS.map(function (t) {
            return { group: '密级：' + tierLabel(t), count: textOf(byTier[t] || 0) };
        });
        DECISIONS.forEach(function (d) {
            rows.push({
                group: '决策：' + decisionLabel(d),
                count: textOf(d === 'include' ? preview.summary.includedCount
                    : d === 'exclude' ? preview.summary.excludedCount : preview.summary.anonymizedCount)
            });
        });
        return {
            face: 'ok', rows: rows, verdict: 'grouped', blockers: [],
            from: textOf(src.sourceProjectId) || '(源未写)',
            to: textOf(src.targetProjectId) || '(目标未写)',
            total: cands.length,
            byTier: byTier,
            branches: Object.keys(branches),
            text: ('从「' + (textOf(src.sourceProjectId) || '源未写') + '」搬到「'
                + (textOf(src.targetProjectId) || '目标未写') + '」：共 ' + textOf(cands.length)
                + ' 条，带走 ' + textOf(preview.summary.includedCount)
                + '、留下 ' + textOf(preview.summary.excludedCount)
                + '、脱敏带走 ' + textOf(preview.summary.anonymizedCount) + '；'
                + '密级分布 公开 ' + textOf(byTier.public_known || 0)
                + '、角色独知 ' + textOf(byTier.character_exclusive || 0)
                + '、私密 ' + textOf(byTier.private_self || 0)
                + '、未证实 ' + textOf(byTier.unproven || 0) + '。')
        };
    }
    /* ---------------- 2) 逐条决策 ---------------- */
    function decisionSection(src, preview, invalidList) {
        var cands = listOf(preview.candidates);
        var rows = cands.slice(0, MAX_ROWS).map(function (c) {
            return {
                key: textOf(c.factKey),
                tier: tierLabel(c.tier),
                decision: decisionLabel(c.decision),
                reason: clip(c.decisionReason, 60),
                content: clip(c.content, 40)
            };
        });
        var invalid = listOf(invalidList);
        var blockers = invalid.length ? ['invalid-decision'] : [];
        return {
            face: blockers.length ? 'error' : 'ok', rows: rows,
            verdict: invalid.length ? 'invalid-decision' : 'decided', blockers: blockers,
            invalid: invalid,
            text: (invalid.length
                ? ('有 ' + textOf(invalid.length) + ' 条决策值写错了（' + invalid.join('、')
                    + '）：只有 include / exclude / anonymize 三种，写错的不许被悄悄当成「留下」。')
                : ('逐条摆着：' + textOf(cands.length) + ' 条各带密级与理由，改哪条就改哪条，不整批一刀切。'))
        };
    }
    /* ---------------- 3) fail-closed 防越界 ---------------- */
    function failClosedSection(preview) {
        var cands = listOf(preview.candidates);
        var guarded = cands.filter(function (c) {
            return textOf(c.tier) === 'private_self' || textOf(c.tier) === 'unproven';
        });
        var lifted = [];
        var bareAnon = [];
        cands.forEach(function (c) {
            var tier = textOf(c.tier);
            var d = textOf(c.decision);
            if (d === 'include' && (tier === 'private_self' || tier === 'unproven')) lifted.push(c);
            if (d === 'anonymize' && listOf(c.sensitiveTokens).length === 0) bareAnon.push(c);
        });
        var blockers = [];
        if (lifted.some(function (c) { return textOf(c.tier) === 'private_self'; })) blockers.push('private-self-included');
        if (lifted.some(function (c) { return textOf(c.tier) === 'unproven'; })) blockers.push('unproven-included');
        if (bareAnon.length) blockers.push('anonymize-without-tokens');
        var rows = lifted.map(function (c) {
            return {
                key: textOf(c.factKey), tier: tierLabel(c.tier),
                decision: decisionLabel(c.decision), note: '默认应留下，当前被带走'
            };
        });
        bareAnon.forEach(function (c) {
            rows.push({
                key: textOf(c.factKey), tier: tierLabel(c.tier),
                decision: decisionLabel(c.decision), note: '没有敏感词：脱敏等于原样带过去'
            });
        });
        return {
            face: blockers.length ? 'error' : 'ok', rows: rows, blockers: blockers,
            verdict: blockers.length ? 'lifted' : 'closed',
            guarded: guarded.length, lifted: lifted.length, bareAnon: bareAnon.length,
            text: blockers.length
                ? ('默认闭合被放开了：' + textOf(lifted.length) + ' 条私密/未证实事实被带走，'
                    + textOf(bareAnon.length) + ' 条标了脱敏却没有敏感词。逐条点名在表里 —— '
                    + '要么改回「留下」，要么确认这是你要的。')
                : ('默认闭合生效：' + textOf(guarded.length) + ' 条私密/未证实事实一条都没带走。'
                    + '想带哪条就逐条显式放开，放开之后这一面会红给你看。')
        };
    }
    /* ---------------- 4) 冲突预检 ---------------- */
    function conflictSection(src, preview, drill) {
        var targetKeys = listOf(src.targetKeys).map(textOf);
        var keySet = {};
        targetKeys.forEach(function (k) { keySet[k] = 1; });
        var hit = listOf(preview.candidates).filter(function (c) {
            return textOf(c.decision) !== 'exclude' && keySet[textOf(c.factKey)] === 1;
        });
        var renamed = listOf(drill.migratedRecords).filter(function (r) {
            return textOf(r.factKey) !== textOf(r.originalFactKey);
        }).map(function (r) {
            return { original: textOf(r.originalFactKey), final: textOf(r.factKey) };
        });
        return {
            face: 'ok', rows: renamed.slice(0, MAX_ROWS).map(function (r) {
                return { original: r.original, final: r.final, note: '加源项目前缀，不覆盖目标原键' };
            }),
            verdict: hit.length ? 'renamed' : 'no-conflict', blockers: [],
            targetCount: targetKeys.length, conflicts: hit.length, renamedCount: renamed.length,
            text: hit.length
                ? ('目标已有 ' + textOf(targetKeys.length) + ' 个键，其中 ' + textOf(hit.length)
                    + ' 条同名：全部加源项目前缀改名，目标原键一个都不覆盖。')
                : ('目标已有 ' + textOf(targetKeys.length) + ' 个键，这次没有同名冲突：不需要改名。')
        };
    }
    /* ---------------- 5) 演练结果与未迁移清单 ---------------- */
    function resultSection(preview, drill) {
        var migrated = listOf(drill.migratedRecords);
        var left = listOf(drill.unmigratedManifest);
        var anonymized = migrated.filter(function (r) {
            return textOf(r.content).indexOf('[已脱敏]') >= 0;
        }).length;
        var rows = left.slice(0, MAX_ROWS).map(function (r) {
            return { key: textOf(r.factKey), tier: tierLabel(r.tier), reason: clip(r.reason, 60) };
        });
        return {
            face: 'ok', rows: rows, verdict: 'drilled', blockers: [],
            migrated: migrated.length, left: left.length, anonymized: anonymized,
            text: ('演练（不写任何库）：带走 ' + textOf(migrated.length) + ' 条，其中脱敏 '
                + textOf(anonymized) + ' 条；留下 ' + textOf(left.length)
                + ' 条，每条的留下理由都在表里。一次只算这一次，不走内核之外的估算。')
        };
    }
    /* ---------------- 6) 撤销预览 ---------------- */
    function revertSection(src, drill, K) {
        var receipt = objOf(drill.revertReceipt);
        if (!receipt) {
            return {
                face: 'absent', rows: [], verdict: 'no-receipt', blockers: [],
                text: '这次没有产出撤销凭据：没有凭据就没有「撤销」可点，不假装能退。'
            };
        }
        var injected = listOf(receipt.injectedKeys).map(textOf);
        var rows = injected.slice(0, MAX_ROWS).map(function (k) {
            return { key: k, note: '撤销时按这个键清除' };
        });
        var hasTarget = Array.isArray(src.targetRecords);
        var remaining = null;
        var cleared = null;
        if (hasTarget) {
            var rv = objOf(K.revertMigration(src.targetRecords, receipt));
            if (rv) {
                remaining = listOf(rv.remainingRecords).length;
                cleared = rv.clearedKeyCount;
            }
        }
        return {
            face: 'ok', rows: rows, verdict: hasTarget ? 'reverted-preview' : 'receipt-ready', blockers: [],
            receiptId: textOf(receipt.receiptId), injected: injected.length,
            remaining: remaining, cleared: cleared,
            text: (hasTarget
                ? ('撤销预演：凭据「' + textOf(receipt.receiptId) + '」按 ' + textOf(injected.length)
                    + ' 个注入键清除，目标剩 ' + textOf(remaining) + ' 条（清除 ' + textOf(cleared) + ' 条）。'
                    + '源项目本次一条都没写，撤销也不动它。')
                : ('撤销凭据「' + textOf(receipt.receiptId) + '」记下 ' + textOf(injected.length)
                    + ' 个注入键。没给目标现有记录，撤销预演不做 —— 不给数也不编数。'))
        };
    }
    /* ---------------- 7) 导出 ---------------- */
    function exportSection(parts, preview, drill) {
        var lines = [];
        lines.push('预览：' + textOf(parts.outline.text));
        lines.push('决策：' + textOf(parts.decision.text));
        lines.push('闭合：' + textOf(parts.failClosed.text));
        lines.push('冲突：' + textOf(parts.conflict.text));
        lines.push('演练：' + textOf(parts.result.text));
        lines.push('撤销：' + textOf(parts.revert.text));
        listOf(preview.candidates).slice(0, MAX_ROWS).forEach(function (c) {
            lines.push('  条 ' + textOf(c.factKey) + '（' + tierLabel(c.tier) + '，'
                + decisionLabel(c.decision) + '）：' + clip(c.content, 40));
        });
        listOf(drill.unmigratedManifest).forEach(function (r) {
            lines.push('  留下 ' + textOf(r.factKey) + '：' + clip(r.reason, 60));
        });
        listOf(drill.revertReceipt && drill.revertReceipt.injectedKeys).forEach(function (k) {
            lines.push('  注入键 ' + textOf(k));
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
        if (!src) return absentView('source-absent', '宿主没给迁移源（engine.migration）：读不到要搬什么，不假装「都安排好了」。');
        var K = kernelOf();
        if (!K || typeof K.generateMigrationPreview !== 'function' || typeof K.executeMigration !== 'function') {
            return absentView('kernel-absent', '迁移内核（LonShaMemoryMigrationBoundary）没装上：密级与决策都不可判，这一页不做。');
        }
        if (!Array.isArray(src.candidates)) {
            return absentView('candidates-absent', '宿主没给候选数组（engine.migration.candidates）：空批与「没加载」不能同形。');
        }
        var built = buildPreview(src, K);
        var preview = built.preview;
        var drill = objOf(K.executeMigration(preview, listOf(src.targetKeys))) || {
            migratedRecords: [], unmigratedManifest: [], revertReceipt: null
        };
        var outline = outlineSection(src, preview);
        var decision = decisionSection(src, preview, built.invalid);
        var failClosed = failClosedSection(preview);
        var conflict = conflictSection(src, preview, drill);
        var result = resultSection(preview, drill);
        var revert = revertSection(src, drill, K);
        var exp = exportSection({ outline: outline, decision: decision, failClosed: failClosed,
            conflict: conflict, result: result, revert: revert }, preview, drill);
        var sections = { outline: outline, decision: decision, failClosed: failClosed,
            conflict: conflict, result: result, revert: revert, export: exp };
        var blockers = [];
        Object.keys(sections).forEach(function (key) {
            listOf(sections[key].blockers).forEach(function (b) { if (blockers.indexOf(b) === -1) blockers.push(b); });
        });
        var self = null;
        try { self = objOf(K.memoryMigrationBoundarySelfCheck()); } catch (e) { self = null; }
        if (self && listOf(self.problems).length) blockers.push('kernel-selfcheck-failed');
        var empty = (outline.verdict === 'no-candidates');
        var summary = {
            version: VERSION,
            from: textOf(src.sourceProjectId),
            to: textOf(src.targetProjectId),
            total: preview.summary.totalCount,
            included: preview.summary.includedCount,
            excluded: preview.summary.excludedCount,
            anonymized: preview.summary.anonymizedCount,
            migrated: result.migrated,
            left: result.left,
            conflicts: conflict.conflicts,
            injected: revert.injected,
            blockers: blockers
        };
        var text = empty
            ? '源项目没有可搬的条目：这不是「都搬完了」，是这次没有候选。'
            : ('「' + (summary.from || '源未写') + '」搬到「' + (summary.to || '目标未写') + '」：共 '
                + textOf(summary.total) + ' 条，带走 ' + textOf(summary.included)
                + '、留下 ' + textOf(summary.excluded) + '、脱敏 ' + textOf(summary.anonymized)
                + '；同名冲突 ' + textOf(summary.conflicts) + ' 条，撤销凭据记 '
                + textOf(summary.injected) + ' 个键。'
                + (blockers.length ? ('待修：' + blockers.join('、') + '。') : '六项齐备。'));
        return {
            face: blockers.length ? 'error' : (empty ? 'empty' : 'ok'),
            reason: blockers.length ? 'blocked' : (empty ? 'no-candidates' : 'ok'),
            sections: sections, summary: summary, text: text
        };
    }
    var PAGES = {
        Q32: {
            id: 'Q32',
            title: '迁移向导',
            plan: 'L29-EA14',
            engine: { global: 'LonShaMigrationWizardPage', part: 'buildView', file: 'migration-wizard-page.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到要搬什么（不是「都安排好了」）。');
                var view = buildView(env.plugin);
                if (view.face !== 'ok' && view.face !== 'empty') return kit.blank(view.face === 'error' ? 'error' : 'absent', this.title, view.text);
                if (view.face === 'empty') return kit.blank('empty', this.title, view.text);
                var s = view.sections;
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '候选', value: view.summary.total },
                        { label: '带走', value: view.summary.included },
                        { label: '留下', value: view.summary.excluded },
                        { label: '脱敏', value: view.summary.anonymized },
                        { label: '同名冲突', value: view.summary.conflicts },
                        { label: '撤销键数', value: view.summary.injected }
                    ],
                    sections: [
                        { kind: 'table', title: '预览分组', columns: [{ key: 'group', label: '分组' }, { key: 'count', label: '条数' }], rows: s.outline.rows, emptyText: s.outline.text },
                        { kind: 'table', title: '逐条决策', columns: [{ key: 'key', label: '键' }, { key: 'tier', label: '密级' }, { key: 'decision', label: '决策' }, { key: 'reason', label: '理由' }, { key: 'content', label: '内容' }], rows: s.decision.rows, emptyText: s.decision.text },
                        { kind: 'table', title: '默认闭合', columns: [{ key: 'key', label: '键' }, { key: 'tier', label: '密级' }, { key: 'decision', label: '决策' }, { key: 'note', label: '说明' }], rows: s.failClosed.rows, emptyText: s.failClosed.text },
                        { kind: 'table', title: '同名冲突', columns: [{ key: 'original', label: '原键' }, { key: 'final', label: '迁移后键' }, { key: 'note', label: '说明' }], rows: s.conflict.rows, emptyText: s.conflict.text },
                        { kind: 'table', title: '演练结果', columns: [{ key: 'key', label: '留下的键' }, { key: 'tier', label: '密级' }, { key: 'reason', label: '为什么留下' }], rows: s.result.rows, emptyText: s.result.text },
                        { kind: 'table', title: '撤销预览', columns: [{ key: 'key', label: '注入键' }, { key: 'note', label: '说明' }], rows: s.revert.rows, emptyText: s.revert.text }
                    ],
                    notes: view.text.split('\n'),
                    actions: [
                        { id: 'save-wizard', label: '落盘本次迁移读数' },
                        { id: 'save-export', label: '落盘迁移导出' }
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
                    return Promise.resolve({ ok: false, persisted: false, reason: 'view-not-ok', face: view.face });
                }
                if (view.summary.blockers.length) {
                    return Promise.resolve({ ok: false, persisted: false, reason: 'blocked', blockers: view.summary.blockers });
                }
                if (view.face === 'empty') return Promise.resolve({ ok: false, persisted: false, reason: 'no-candidates' });
                if (actId === 'save-wizard') {
                    return Promise.resolve(S.write(plugin, 'Q32', {
                        wizard: {
                            at: Date.now(), total: view.summary.total, included: view.summary.included,
                            excluded: view.summary.excluded, anonymized: view.summary.anonymized,
                            conflicts: view.summary.conflicts, injected: view.summary.injected
                        }
                    })).then(function (w) {
                        return { ok: !!w.ok, persisted: !!w.persisted, total: view.summary.total, write: w };
                    });
                }
                if (actId === 'save-export') {
                    var ex = view.sections.export;
                    if (ex.verdict !== 'exported') return Promise.resolve({ ok: false, persisted: false, reason: ex.verdict });
                    return Promise.resolve(S.write(plugin, 'Q32', {
                        export: { at: Date.now(), bytes: ex.bytes, total: view.summary.total }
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
        outlineSection: outlineSection,
        decisionSection: decisionSection,
        failClosedSection: failClosedSection,
        conflictSection: conflictSection,
        resultSection: resultSection,
        revertSection: revertSection,
        exportSection: exportSection,
        PAGES: PAGES
    });
});
