/* ============================================================
 * config-effect-page.js - L30-CA10 配置生效时机（玩家面）
 *
 * 【这一包补的是「改了没反应，没人能查」】
 *   `config-effect-registry.js`（254 行）登记 230 个配置键各自**什么时候生效**：
 *   immediate（当前运行时立刻读）/ next-turn（下一次生成或提取入口）/
 *   next-session（重建引擎、重开对话才生效）。
 *
 *   上一轮审计把它写成「真无人读」——**这句话不准确，本页文件头当场订正**：
 *   它有一个读者 `settings-ui.js:88`，但那个读者只在**保存配置的那一刻**把它拼成
 *   一行 toast（`已生效；未登记：a,b`）。也就是说：玩家在保存的瞬间看到过一次，
 *   一分钟后再想问「我改的那项到底什么时候生效」，全仓没有任何地方能查 ——
 *   这正是「有读者 ≠ 可查阅」。
 *
 * 【六件事】
 *   ① 登记面规模（230 个键 / 三档各多少 / 有没有第四种档位）
 *   ② 改动反馈（给一组刚改的键 → 三档分组，每档写明它对玩家意味着什么）
 *   ③ 未登记键单列（**未登记 ≠ 立即生效**，这是本页最重要的一条）
 *   ④ 去重核对（同一个键传两次只能出一条，页面自己数输入重复）
 *   ⑤ 三档明细（每档前 N 个键 + 「还有 N 个没列出」）
 *   ⑥ 局限自陈（本页无法证明这张表与 ConfigManager 默认值同源）
 *
 * 【六条判据（都是从 config-effect-registry.js 与 settings-ui.js 的读法里读出来的）】
 *   (1) **未登记 ≠ 立即生效**：`getEffectAt` 对不认识的键返回 null；凡是把 null 当成
 *       immediate 的读法，都会把「这个键没登记」显示成「改完立刻生效」—— 玩家于是
 *       以为生效了、实际什么都没发生。本页把 null 单列成「未登记」并给出修法。
 *   (2) **档位值不在 LABELS 里 = 登记残缺**：三种档位是闭集，出现第四种就说明
 *       生成器与 LABELS 漂移了。本页对这种条目判 error，**不猜** label。
 *   (3) **去重是判据不是优化**：buildEffectFeedback 对同键去重；页面自己数
 *       「输入 N 个 / 去重 M 个」，否则「改了 5 项」和「改了 3 项」看起来一样。
 *   (4) **空档要说「这一档没有改动」**：三档在反馈里是**缺省省略**的，页面必须把
 *       省略翻译成人话，不能让读者以为「没显示 = 读取失败」。
 *   (5) **明细截断要留痕**：203 个 immediate 键不可能全列，列出 N 个就必须写「还有 M 个」。
 *   (6) **诚实局限**：这张表是 GENERATED（`tools/gen_config_effect_registry.mjs`
 *       从 ConfigManager 默认值 + settings-ui 收集键生成）。本页只能读**已生成的**表，
 *       没有能力核对它与当下的 ConfigManager 是否同源 —— 这句必须写在页面上，
 *       否则「表上有」会被读成「配置里一定有」。
 *
 * 【纪律】
 *   - 登记模块不在装载面就报 `module-absent`，不当成「所有配置都立即生效」。
 *   - 一律走内核：分组、去重、label 全部来自 config-effect-registry.js，页面不另写一份。
 *   - 本页不写 localStorage：落盘走 PlayerFacesStore。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaConfigEffectPage = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    var VERSION = '1.0.0-l30ca10';
    var LEAK = /(\/home\/|node_modules|\[object Object\])/;
    var MAX_ROWS = 20;
    /* 三档的语义：读自 settings-ui 的用法 + 本模块注释，不是为了好看而编的文案。 */
    var MEANING = {
        immediate: '改完这一项，下一次运行时读取就用新值 —— 不需要等。',
        'next-turn': '改完这一项，要等**下一次生成或提取入口**才读到（这一轮已经开始的生成看不出来）。',
        'next-session': '改完这一项，要**重建引擎 / 重开对话**才生效（当场怎么点都不会变）。'
    };
    var ORDER = ['immediate', 'next-turn', 'next-session'];
    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v == null ? '' : String(v); }
    function numOf(v) { var n = Number(v); return isFinite(n) ? n : 0; }
    function regOf() {
        try {
            if (typeof globalThis !== 'undefined' && globalThis.LonShaMemoryConfigEffects) return globalThis.LonShaMemoryConfigEffects;
            if (typeof window !== 'undefined' && window.LonShaMemoryConfigEffects) return window.LonShaMemoryConfigEffects;
        } catch (e) { /* 缺席按缺席处理 */ }
        return null;
    }
    function storeOf() {
        try {
            if (typeof globalThis !== 'undefined' && globalThis.LonShaPlayerFacesStore) return globalThis.LonShaPlayerFacesStore;
            if (typeof window !== 'undefined' && window.LonShaPlayerFacesStore) return window.LonShaPlayerFacesStore;
        } catch (e) { /* 同上 */ }
        return null;
    }

    /* ---------------- ① 登记面规模 + 档位合法性 ---------------- */
    function registrySection(reg) {
        if (!reg) {
            return {
                state: 'absent', why: 'module-absent', rows: [], total: '0', counts: {},
                text: '生效时机登记模块不在装载面：本页**不**把「读不到登记」当成「所有配置都立即生效」。'
            };
        }
        var map = objOf(reg.EFFECT_AT);
        if (!map) return { state: 'error', why: 'shape', rows: [], total: '0', counts: {}, text: '登记表不是对象形状（EFFECT_AT 读不出）：这张表本身有问题。' };
        var labels = objOf(reg.LABELS) || {};
        var keys = Object.keys(map);
        var counts = { immediate: 0, 'next-turn': 0, 'next-session': 0 };
        var bogus = [];
        keys.forEach(function (k) {
            var at = textOf(map[k]);
            if (Object.prototype.hasOwnProperty.call(counts, at)) counts[at] += 1;
            else bogus.push({ key: k, at: at });
        });
        /* 判据 (2)：档位是闭集 —— 出现第四种就判 error，不猜 label */
        var missingLabel = ORDER.filter(function (at) { return !labels[at]; });
        var rows = ORDER.map(function (at) {
            return {
                at: at,
                label: textOf(labels[at]) || '（缺 label）',
                count: textOf(counts[at]),
                meaning: textOf(MEANING[at])
            };
        });
        var state = (bogus.length || missingLabel.length) ? 'error' : 'ok';
        var text = '登记表共 ' + textOf(keys.length) + ' 个配置键：'
            + ORDER.map(function (at) { return textOf(labels[at] || at) + ' ' + textOf(counts[at]) + ' 个'; }).join(' / ') + '。'
            + (bogus.length ? (' **另有 ' + textOf(bogus.length) + ' 个键的档位不在三档闭集里**（' + bogus.slice(0, 3).map(function (b) { return b.key + '=' + b.at; }).join('、') + '）：这是登记残缺，不是「立即生效」。') : '')
            + (missingLabel.length ? (' LABELS 缺 ' + missingLabel.join('、') + '：页面不猜档位的人话，直接判红。') : '')
            + (bogus.length || missingLabel.length ? '' : ' 三档齐备、档位全在闭集内。');
        return { state: state, why: bogus.length ? 'bogus-effect' : (missingLabel.length ? 'label-missing' : ''), rows: rows, total: textOf(keys.length), counts: counts, bogus: bogus, missingLabel: missingLabel, text: text };
    }

    /* ---------------- ② 改动反馈（三档分组） ---------------- */
    function feedbackSection(reg, changedKeys) {
        if (!reg) return { state: 'absent', why: 'module-absent', rows: [], groups: [], text: '登记模块不在装载面：算不出改动何时生效。' };
        if (typeof reg.buildEffectFeedback !== 'function') {
            return { state: 'error', why: 'no-builder', rows: [], groups: [], text: '登记模块没有 buildEffectFeedback：本页不自己分组（自己分就等于第二份真源）。' };
        }
        var input = listOf(changedKeys).map(textOf).filter(function (k) { return k !== ''; });
        if (!input.length) {
            return {
                state: 'empty', why: 'no-changed-keys', rows: [], groups: [],
                text: '宿主没交「刚改了哪些键」：本页不猜你改了什么。给一组键名就能查到各自何时生效。'
            };
        }
        /* 判据 (3)：去重是判据 —— 页面自己数输入里的重复 */
        var seen = {};
        var dupes = 0;
        input.forEach(function (k) { if (seen[k]) dupes += 1; else seen[k] = 1; });
        var unique = Object.keys(seen);
        var groups = [];
        try { groups = listOf(reg.buildEffectFeedback(input)); } catch (e) {
            return { state: 'error', why: 'builder-threw', rows: [], groups: [], text: '分组时抛错：' + textOf(e && e.message) };
        }
        var known = {};
        groups.forEach(function (g) { listOf(g && g.keys).forEach(function (k) { known[textOf(k)] = 1; }); });
        /* 判据 (1)：null 必须单列，不许 fallback 到 immediate */
        var unknown = unique.filter(function (k) { return !known[k]; });
        var rows = ORDER.map(function (at) {
            var g = null;
            groups.forEach(function (x) { if (x && textOf(x.effect_at) === at) g = x; });
            var ks = g ? listOf(g.keys).map(textOf) : [];
            return {
                at: at,
                label: g ? textOf(g.label) : '—',
                count: textOf(ks.length),
                keys: ks.slice(0, MAX_ROWS).join('、') + (ks.length > MAX_ROWS ? ('…（另有 ' + textOf(ks.length - MAX_ROWS) + ' 个未列出）') : ''),
                /* 判据 (4)：空档说人话，不说「读取失败」 */
                note: ks.length ? textOf(MEANING[at]) : '这一档没有改动（不是读取失败）'
            };
        });
        var total = unique.length;
        var text = '刚改了 ' + textOf(input.length) + ' 个键（去重后 ' + textOf(total) + ' 个'
            + (dupes ? ('，其中有 ' + textOf(dupes) + ' 个重复') : '') + '）：'
            + ORDER.map(function (at) {
                var n = numOf((rows.filter(function (r) { return r.at === at; })[0] || {}).count);
                return textOf((reg.LABELS || {})[at] || at) + ' ' + textOf(n) + ' 个';
            }).join(' / ') + '。'
            + (unknown.length ? (' **未登记 ' + textOf(unknown.length) + ' 个**（' + unknown.slice(0, 5).join('、') + '）：未登记 ≠ 立即生效 —— 登记表里没有这个键，本页无法告诉你它什么时候生效，只能告诉你「查不到」。') : '');
        return { state: 'ok', why: '', rows: rows, groups: groups, unknown: unknown, dupes: textOf(dupes), inputCount: textOf(input.length), unique: textOf(total), text: text };
    }

    /* ---------------- ③ 三档明细 ---------------- */
    function detailSection(reg, limit) {
        if (!reg) return { state: 'absent', why: 'module-absent', rows: [], text: '登记模块不在装载面：列不出明细。' };
        var map = objOf(reg.EFFECT_AT) || {};
        var labels = objOf(reg.LABELS) || {};
        var cap = numOf(limit) > 0 ? numOf(limit) : MAX_ROWS;
        var rows = [];
        var truncated = 0;
        ORDER.forEach(function (at) {
            var ks = Object.keys(map).filter(function (k) { return textOf(map[k]) === at; });
            ks.slice(0, cap).forEach(function (k) {
                rows.push({ at: textOf(labels[at] || at), key: k });
            });
            if (ks.length > cap) truncated += ks.length - cap;
        });
        return {
            state: rows.length ? 'ok' : 'empty', why: '', rows: rows, truncated: textOf(truncated),
            text: '明细按档列出（每档前 ' + textOf(cap) + ' 个）'
                + (truncated ? ('，**还有 ' + textOf(truncated) + ' 个没列出**（截断要留痕）') : '，没有截断') + '。'
        };
    }

    /* ---------------- ④ 局限自陈 ---------------- */
    function limitSection(reg) {
        if (!reg) return { text: '登记模块不在装载面：连局限都无从谈起。' };
        return {
            text: '这张表是 **GENERATED**（`tools/gen_config_effect_registry.mjs` 从 ConfigManager 默认值 + settings-ui 收集键生成）。'
                + '本页只能读已生成的表，**没有能力核对它与当下的 ConfigManager 是否同源** —— 表上有，不代表配置里一定有；'
                + '表上没有，也不代表配置里没有。要改它请改生成器，别手改这张表（下次生成会覆盖）。'
        };
    }

    function buildView(env) {
        var e = objOf(env) || {};
        var reg = objOf(e.registry) || regOf();
        var blockers = [];
        var warnings = [];
        var registry = registrySection(reg);
        var feedback = feedbackSection(reg, e.changedKeys);
        var detail = detailSection(reg, e.detailLimit);
        var limit = limitSection(reg);

        if (!reg) blockers.push('生效时机登记模块不在装载面');
        if (registry.state === 'error') blockers.push('登记表本身有问题（' + textOf(registry.why) + '）');
        if (feedback.state === 'error') blockers.push('改动分组跑不起来（' + textOf(feedback.why) + '）');
        if (listOf(feedback.unknown).length) warnings.push('有 ' + listOf(feedback.unknown).length + ' 个键未登记：查不到它们何时生效（不是「立即生效」）');
        if (numOf(feedback.dupes) > 0) warnings.push('输入里有 ' + feedback.dupes + ' 个重复键，已去重（否则「改了 5 项」和「改了 3 项」看起来一样）');
        if (numOf(detail.truncated) > 0) warnings.push('明细截断 ' + detail.truncated + ' 条未列出（不是「没有这些键」）');

        var face;
        if (!reg) face = 'absent';
        else if (registry.state === 'error' || feedback.state === 'error') face = 'error';
        /* [CA10] 「宿主没交刚改了哪些键」不让整页失明：登记面与三档明细这时仍然可查，
         * 只有「改动反馈」那一栏报 empty。把缺席读成否定（无输入 ⇒ 整页空白）
         * 与本包要打的那个错是同一类。 */
        else face = 'ok';

        var summary = {
            total: registry.total || '0',
            immediate: textOf((registry.counts || {}).immediate || 0),
            nextTurn: textOf((registry.counts || {})['next-turn'] || 0),
            nextSession: textOf((registry.counts || {})['next-session'] || 0),
            changed: feedback.inputCount || '0', unique: feedback.unique || '0',
            unknown: textOf(listOf(feedback.unknown).length), dupes: feedback.dupes || '0'
        };
        var text = '配置生效时机：登记 ' + summary.total + ' 个键（已生效 ' + summary.immediate + ' / 下一轮 ' + summary.nextTurn + ' / 重开对话 ' + summary.nextSession + '）。'
            + (feedback.state === 'empty' ? ' 没有「刚改了哪些键」的输入，所以没有分组读数。' : (' 刚改 ' + summary.unique + ' 个（未登记 ' + summary.unknown + '）。'))
            + (blockers.length ? ('待修：' + blockers.join('、') + '。') : '')
            + (warnings.length ? ('提醒：' + warnings.join('；') + '。') : '');
        var v = {
            face: face, reason: blockers.length ? 'blocked' : 'ok',
            summary: summary,
            sections: { registry: registry, feedback: feedback, detail: detail, limit: limit },
            blockers: blockers, warnings: warnings, text: text,
            exportText: exportText
        };
        v.exportText_ = exportText(v.sections, v.summary);
        return v;
    }

    function exportText(sections, summary) {
        var s = objOf(sections) || {};
        var lines = ['【配置生效时机】'];
        lines.push('登记：' + textOf(s.registry && s.registry.text));
        listOf(s.registry && s.registry.rows).forEach(function (r) { lines.push('  ' + r.label + '（' + r.at + '）' + r.count + ' 个 · ' + r.meaning); });
        lines.push('改动：' + textOf(s.feedback && s.feedback.text));
        listOf(s.feedback && s.feedback.rows).forEach(function (r) {
            lines.push('  ' + r.label + ' ' + r.count + ' 个：' + (r.keys || '—') + ' — ' + r.note);
        });
        lines.push('明细：' + textOf(s.detail && s.detail.text));
        lines.push('局限：' + textOf(s.limit && s.limit.text));
        if (summary) lines.push('合计：' + summary.total + ' 键 / 未登记 ' + summary.unknown + ' / 重复 ' + summary.dupes);
        return lines.join('\n');
    }

    var PAGES = {
        Q46: {
            id: 'Q46',
            title: '配置生效时机',
            plan: 'L30-CA10',
            engine: { global: 'LonShaConfigEffectPage', part: 'buildView', file: 'config-effect-page.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：登记表可以读，但没有宿主就没有「刚改了哪些键」（不是「没有可查的配置」）。');
                var view = buildView(env);
                if (view.face !== 'ok') return kit.blank(view.face === 'error' ? 'error' : view.face, this.title, view.text);
                var s = view.sections;
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '登记键', value: s.registry.total },
                        { label: '已生效 / 下一轮 / 重开', value: view.summary.immediate + ' / ' + view.summary.nextTurn + ' / ' + view.summary.nextSession },
                        { label: '刚改（去重后）', value: view.summary.unique },
                        { label: '未登记', value: view.summary.unknown }
                    ],
                    sections: [
                        { kind: 'note', title: '登记面与档位合法性', text: s.registry.text },
                        { kind: 'table', title: '三档', columns: [{ key: 'label', label: '档位' }, { key: 'at', label: '原值' }, { key: 'count', label: '键数' }, { key: 'meaning', label: '对玩家意味着什么' }], rows: s.registry.rows, emptyText: s.registry.text },
                        { kind: 'note', title: '刚改的键什么时候生效', text: s.feedback.text },
                        { kind: 'table', title: '改动分组', columns: [{ key: 'label', label: '档位' }, { key: 'count', label: '键数' }, { key: 'keys', label: '是哪些键' }, { key: 'note', label: '说明' }], rows: s.feedback.rows, emptyText: s.feedback.text },
                        { kind: 'note', title: '三档明细（截断留痕）', text: s.detail.text },
                        { kind: 'table', title: '明细', columns: [{ key: 'at', label: '档位' }, { key: 'key', label: '配置键' }], rows: s.detail.rows, emptyText: s.detail.text },
                        { kind: 'note', title: '局限（这张表证明不了什么）', text: s.limit.text }
                    ],
                    notes: view.text.split('\n'),
                    actions: [
                        { id: 'save-snapshot', label: '落盘生效时机读数' },
                        { id: 'save-export', label: '落盘导出文本' }
                    ]
                });
            },
            run: function (plugin, actId, env) {
                var e = objOf(env) || {};
                var reg = objOf(e.registry) || regOf();
                if (!reg) return Promise.resolve({ ok: false, persisted: false, reason: 'module-absent' });
                var S = storeOf();
                if (!S) return Promise.resolve({ ok: false, persisted: false, reason: 'store-absent' });
                if (!plugin) return Promise.resolve({ ok: false, persisted: false, reason: 'plugin-absent' });
                var v = buildView(e);
                if (v.blockers.length) return Promise.resolve({ ok: false, persisted: false, reason: 'blocked', blockers: v.blockers });
                if (actId === 'save-snapshot') {
                    return Promise.resolve(S.write(plugin, 'Q46', {
                        snapshot: {
                            at: Date.now(), total: v.summary.total,
                            immediate: v.summary.immediate, nextTurn: v.summary.nextTurn, nextSession: v.summary.nextSession,
                            changed: v.summary.changed, unique: v.summary.unique,
                            unknown: v.summary.unknown, dupes: v.summary.dupes
                        }
                    })).then(function (w) { return { ok: !!w.ok, persisted: !!w.persisted, unknown: v.summary.unknown, write: w }; });
                }
                if (actId === 'save-export') {
                    var ex = textOf(v.exportText_);
                    if (LEAK.test(ex)) return Promise.resolve({ ok: false, persisted: false, reason: 'path-leak' });
                    return Promise.resolve(S.write(plugin, 'Q46', {
                        export: { at: Date.now(), bytes: ex.length, total: v.summary.total, unknown: v.summary.unknown }
                    })).then(function (w) { return { ok: !!w.ok, persisted: !!w.persisted, bytes: ex.length, write: w }; });
                }
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };

    return Object.freeze({
        VERSION: VERSION,
        buildView: buildView,
        registrySection: registrySection,
        feedbackSection: feedbackSection,
        detailSection: detailSection,
        limitSection: limitSection,
        exportText: exportText,
        MEANING: MEANING,
        ORDER: ORDER,
        PAGES: PAGES
    });
});