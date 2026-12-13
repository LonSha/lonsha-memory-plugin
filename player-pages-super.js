/* ============================================================
 * player-pages-super.js - [L28-B9~B18] 超级玩家面：十个度量页
 * ------------------------------------------------------------
 * 【为何要另开一册而不是塞进 player-pages-x2】
 *   x2 那十五页消费的是 x-engines（折旧/胶囊/回放/温度…），它们回答「这条记忆现在什么状态」；
 *   本册十页消费的是 echo-engines 与 A 线四件新内核，回答的是**「这段剧情健康吗」**：
 *   欠了多少回响、谁在美化事实、哪里断了沉默、伏笔埋得比填得多、关键事实被改了几次、
 *   因果有没有倒着发生、注入预算砍了谁、哪条该复习了，外加召回质量与缓存命中两张账。
 *   两类问题的数据源不同、四态判据不同，合进一册会让人分不清「没数据」与「没装模块」。
 *
 * 【十页对应】
 *   S1 回响债      echo-engines.echoDebt
 *   S2 视角漂移    echo-engines.perspectiveDrift
 *   S3 沉默缺口    echo-engines.silenceGap
 *   S4 钩子密度    echo-engines.hookDensity
 *   S5 锚点稳定    echo-engines.anchorStability
 *   S6 时序自洽    echo-engines.temporalCoherence
 *   S7 注意力预算  echo-engines.attentionBudget
 *   S8 叙事半衰期  echo-engines.narrativeHalfLife
 *   S9 召回质量    recall-gold-bench.run
 *   S10 注入缓存账 injection-cache-ledger.summarize
 *
 * 【纪律（与 O18/X 线一致）】
 *   · 读数一律来自内核，页面不算第二遍；
 *   · 内核缺席 -> absent（不是 empty）；内核在但真没数据 -> empty；
 *   · 有写入口的三页（S1 标已回响 / S7 调预算 / S8 标已复习）必须真落盘，
 *     persisted !== true 一律如实回报，绝不冒充成功。
 * ============================================================ */
(function (root, factory) {
    var api = factory(root);
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (typeof window !== 'undefined') window.LonShaPlayerPagesSuper = api;
    if (typeof globalThis !== 'undefined') globalThis.LonShaPlayerPagesSuper = api;
})(typeof window !== 'undefined' ? window : globalThis, function (root) {
    'use strict';

    var VERSION = '1.0.0';
    var BATCH = 'S';
    var STORE_KEY = 'extensions.lonshaPlayerFacesState';

    /*  [L28] 字面量读，不用 window[name] 字符串索引。
     *  scan_module_wiring 的 B4 在源码里找的是「有没有真读这个全局名」；
     *  字符串索引在它眼里等于零消费，会把「接好了」误判成静默腐烂。
     *  每条读都写成 window.LonShaXxx / globalThis.LonShaXxx 的样子。 */
    function storeOf() {
        if (typeof window !== 'undefined' && window.LonShaPlayerFacesStore) return window.LonShaPlayerFacesStore;
        if (typeof globalThis !== 'undefined' && globalThis.LonShaPlayerFacesStore) return globalThis.LonShaPlayerFacesStore;
        return null;
    }
    function echoOf() {
        if (typeof window !== 'undefined' && window.LonShaEchoEngines) return window.LonShaEchoEngines;
        if (typeof globalThis !== 'undefined' && globalThis.LonShaEchoEngines) return globalThis.LonShaEchoEngines;
        return null;
    }
    function benchOf() {
        if (typeof window !== 'undefined' && window.LonShaRecallGoldBench) return window.LonShaRecallGoldBench;
        if (typeof globalThis !== 'undefined' && globalThis.LonShaRecallGoldBench) return globalThis.LonShaRecallGoldBench;
        return null;
    }
    function recallKernelOf() {
        if (typeof window !== 'undefined' && window.LonShaRecallKernel) return window.LonShaRecallKernel;
        if (typeof globalThis !== 'undefined' && globalThis.LonShaRecallKernel) return globalThis.LonShaRecallKernel;
        return null;
    }
    function ledgerOf() {
        if (typeof window !== 'undefined' && window.LonShaInjectionCacheLedger) return window.LonShaInjectionCacheLedger;
        if (typeof globalThis !== 'undefined' && globalThis.LonShaInjectionCacheLedger) return globalThis.LonShaInjectionCacheLedger;
        return null;
    }

    function stateOf(env, key) {
        if (env?.project) return env.project(key);
        const p = env && env.plugin ? env.plugin : null;
        if (!p) return null;
        if (p.engine && p.engine[key] !== undefined) return p.engine[key];
        if (p.extensionSettings && p.extensionSettings[key] !== undefined) return p.extensionSettings[key];
        return null;
    }
    function nodesOf(env) {
        var kit = env.kit;
        var raw = kit.pick(stateOf(env, 'records'),
            (env.plugin && env.plugin.engine && env.plugin.engine.graph && env.plugin.engine.graph.nodes) || []);
        return kit.asList(raw);
    }
    function readPage(plugin, id) {
        var S = storeOf();
        return (S && typeof S.read === 'function' && plugin) ? S.read(plugin, id) : null;
    }
    function patchPage(plugin, id, patch) {
        var S = storeOf();
        if (!S || typeof S.write !== 'function') return Promise.resolve({ ok: false, persisted: false, reason: 'store-absent' });
        var prev = S.read(plugin, id);
        var base = (prev && typeof prev === 'object' && !Array.isArray(prev)) ? prev : {};
        return S.write(plugin, id, Object.assign({}, base, patch));
    }

    /** 统一的「内核缺席」页：点名缺哪个文件，不冒充 empty。 */
    function absent(kit, title, file) {
        return kit.blank('absent', title, file + ' 没进装载面：这一页没有可算的真源（不是「没有数据」）。');
    }

    const goldBusy = new WeakSet();
    const goldInput = { act: 'register', kind: 'json', label: '登记并替换本聊天金标集', placeholder: '[{"id":"q1","query":"查询","docs":[{"id":"a","text":"资料"}],"expect":["a"]}]' };
    async function runGold(plugin, act, value) {
        const e = plugin?.engine;
        const reject = reason => ({ ok: false, persisted: false, reason });
        if (!e || !storeOf()?.persist) return reject('host-absent');
        if (goldBusy.has(e)) return reject('gold-busy');
        const cases = e.goldCases ?? e._recallGoldCases;
        if (act === 'select') {
            const id = String(value ?? '').trim();
            if (!id || !Array.isArray(cases) || cases.filter(c => String(c.id) === id).length !== 1) return reject('case-not-found-or-ambiguous');
            return patchPage(plugin, 'S9', { caseId: id });
        }
        let parsed;
        try { parsed = JSON.parse(value); } catch { return reject('invalid-json'); }
        if (act === 'compare') {
            const valid = p => p && typeof p === 'object' && !Array.isArray(p) && Object.keys(p).every(k => k === 'k' || k === 'routes')
                && (p.k === undefined || (Number.isSafeInteger(p.k) && p.k > 0))
                && (p.routes === undefined || (p.routes && typeof p.routes === 'object' && !Array.isArray(p.routes)));
            if (!valid(parsed?.a) || !valid(parsed?.b)) return reject('invalid-parameters');
            const check = e.recallGoldCompare?.(parsed.a, parsed.b);
            if (check?.face !== 'ok') return reject(check?.why || check?.verdict || 'comparison-absent');
            return patchPage(plugin, 'S9', { params: { a: parsed.a, b: parsed.b } });
        }
        if (act !== 'register' || !e.recallGoldRegister) return reject('action-absent');
        const ids = new Set();
        if (!Array.isArray(parsed) || !parsed.length) return reject('empty-gold');
        for (const c of parsed) {
            const id = String(c?.id ?? '').trim();
            if (!id || ids.has(id) || typeof c.query !== 'string' || !c.query.trim() || !Array.isArray(c.docs) || !c.docs.length
                || c.docs.some(d => !String(d?.id ?? '').trim() || typeof d.text !== 'string')
                || new Set(c.docs.map(d => String(d.id))).size !== c.docs.length
                || [c.expect, c.forbid].some(v => v !== undefined && !Array.isArray(v))
                || (!c.expect?.length && !c.forbid?.length)) return reject('invalid-case');
            c.id = id; ids.add(id);
        }
        const previous = e._recallGoldCases, result = e._recallGoldResult;
        const registered = e.recallGoldRegister(parsed);
        if (!registered?.ok) return reject('registration-rejected');
        const batch = e._recallGoldCases;
        goldBusy.add(e);
        try {
            const saved = await storeOf().persist(plugin);
            if (!saved.persisted && e._recallGoldCases === batch) { e._recallGoldCases = previous; e._recallGoldResult = result; }
            return saved;
        } finally { goldBusy.delete(e); }
    }
    function diagnosis(e, r, state, B) {
        const tables = [];
        const table = (title, cols, rows, emptyText) => tables.push({ kind: 'table', title,
            columns: Object.entries(cols).map(([key, label]) => ({ key, label })), rows, emptyText });
        const c = r.cases.find(x => x.caseId === state.caseId) || r.cases.find(x => x.face === 'ok');
        if (!c) return tables;
        const a = e.recallGoldAttribute ? e.recallGoldAttribute(c.caseId) : B.attribute(c);
        const b = e.recallGoldExplain ? e.recallGoldExplain(c.caseId) : B.explain(c);
        table('归因：' + c.caseId, { kind: '原因', id: '目标', detail: '依据' }, a.reasons || [], a.face === 'clean' ? '没有发现召回失误' : a.why || a.face);
        table('逐路解释：' + c.caseId, { route: '路径', face: '状态', in: '输入', merged: '合入', skipped: '跳过', share: '占比' },
            (b.routes || []).map(x => ({ ...x, share: x.share ?? '未测' })), b.why || '没有路径读数');
        if (state.params && e.recallGoldCompare) {
            const result = e.recallGoldCompare(state.params.a, state.params.b);
            table('参数 A/B：' + (result.verdict || result.face), { name: '指标', a: 'A', b: 'B', delta: '差值', winner: '胜者' },
                (result.metrics || []).map(x => ({ ...x, a: x.a ?? '未测', b: x.b ?? '未测', delta: x.delta ?? '未测' })), result.why || '不可比较');
        }
        return tables;
    }

    var PAGES = {
        /* ---------- S1 回响债 ---------- */
        'S1': {
            id: 'S1', title: '回响债', plan: 'L28-B1', engine: { global: 'LonShaEchoEngines', part: 'echoDebt', file: 'echo-engines.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到这个聊天里的事项（不是「没有数据」）。');
                var E = echoOf();
                if (!E) return absent(kit, this.title, 'echo-engines.js');
                var nodes = nodesOf(env);
                if (!nodes.length) return kit.blank('empty', this.title, '内核在，但这个聊天还没有记忆条目可算回响债。');
                var persisted = readPage(env.plugin, 'S1');
                const marked = new Set(kit.asList(persisted?.acked));
                const acked = nodes.filter(n => marked.has(String(n.id))).length;
                var r = E.echoDebt(nodes.map(n => marked.has(String(n.id)) ? { ...n, echoes: 1 } : n));
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '欠回响', value: r.stats.owing }, { label: '总额度', value: r.total },
                        { label: '已回响', value: r.stats.clean }, { label: '已标记', value: acked }
                    ],
                    sections: [{
                        kind: 'table', title: '欠着回响的条目',
                        columns: [{ key: 'id', label: '条目 ID' }, { key: 'subject', label: '主体' }, { key: 'weight', label: '权重' }, { key: 'owed', label: '欠' }],
                        rows: r.rows.map(function (x) { return { id: x.id, subject: x.subject || x.id, weight: x.weight, owed: x.owed }; }),
                        emptyText: '没有欠回响的条目（每条都至少被再提起过一次）。'
                    }],
                    notes: [r.face === 'clean' ? '全部条目都已被回响过。' : '权重越高欠得越多：这些是「说过但再没提起」的记忆。'],
                    actions: [{ id: 'ack', label: '标记已回响', input: 'id' }]
                });
            },
            run: function (plugin, actId, value) {
                if (actId !== 'ack') return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
                var id = String(value || '');
                if (!id) return Promise.resolve({ ok: false, persisted: false, reason: 'empty-id' });
                var prev = readPage(plugin, 'S1') || {};
                var acked = Array.isArray(prev.acked) ? prev.acked.slice() : [];
                if (acked.indexOf(id) < 0) acked.push(id);
                return patchPage(plugin, 'S1', { acked: acked });
            }
        },

        /* ---------- S2 视角漂移 ---------- */
        'S2': {
            id: 'S2', title: '视角漂移', plan: 'L28-B2', engine: { global: 'LonShaEchoEngines', part: 'perspectiveDrift', file: 'echo-engines.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到这个聊天里的事项（不是「没有数据」）。');
                var E = echoOf();
                if (!E) return absent(kit, this.title, 'echo-engines.js');
                var events = kit.asList(stateOf(env, 'perspectiveEvents'));
                if (!events.length) return kit.blank('empty', this.title, '还没有登记过「同一事件的多个视角」，无从比对（不是一致）。');
                var rows = events.map(function (e) {
                    var d = E.perspectiveDrift(e);
                    return { id: String((e && e.id) || ''), views: d.stats ? d.stats.n : 0, drift: d.drift === null ? '（单视角）' : d.drift };
                });
                return kit.page({
                    title: this.title,
                    kpis: [{ label: '事件数', value: rows.length }, { label: '有分歧', value: rows.filter(function (r) { return typeof r.drift === 'number' && r.drift > 0; }).length }],
                    sections: [{
                        kind: 'table', title: '逐事件分歧度',
                        columns: [{ key: 'id', label: '事件' }, { key: 'views', label: '视角数' }, { key: 'drift', label: '最大分歧' }],
                        rows: rows, emptyText: '（无事件）'
                    }],
                    notes: ['分歧度按 facts 逐键比对；facts 缺失时才退到文本差，两者不混成一个数。']
                });
            }
        },

        /* ---------- S3 沉默缺口 ---------- */
        'S3': {
            id: 'S3', title: '沉默缺口', plan: 'L28-B3', engine: { global: 'LonShaEchoEngines', part: 'silenceGap', file: 'echo-engines.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到这个聊天里的事项（不是「没有数据」）。');
                var E = echoOf();
                if (!E) return absent(kit, this.title, 'echo-engines.js');
                var rounds = kit.asList(stateOf(env, 'rounds'));
                if (!rounds.length) return kit.blank('empty', this.title, '没有楼层序列可查（不是「没有沉默」）。');
                var r = E.silenceGap(rounds);
                return kit.page({
                    title: this.title,
                    kpis: [{ label: '缺口', value: r.stats.gapCount }, { label: '缺轮次', value: r.stats.missingTotal }, { label: '在场却静默', value: r.stats.silentRounds }],
                    sections: [{
                        kind: 'table', title: '缺口清单',
                        columns: [{ key: 'from', label: '从' }, { key: 'to', label: '到' }, { key: 'missing', label: '缺' }],
                        rows: r.gaps, emptyText: '相邻楼层连续，没有缺口。'
                    }],
                    notes: [env.plugin.engine?.rounds ? '轮次来自宿主记录。' : '按剧情时间线记录的楼层统计，缺口只表示时间线缺记。', '「缺轮次」与「在场却一句没说」分开计：前者是没记录，后者是有记录但空。']
                });
            }
        },

        /* ---------- S4 钩子密度 ---------- */
        'S4': {
            id: 'S4', title: '钩子密度', plan: 'L28-B4', engine: { global: 'LonShaEchoEngines', part: 'hookDensity', file: 'echo-engines.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到这个聊天里的事项（不是「没有数据」）。');
                var E = echoOf();
                if (!E) return absent(kit, this.title, 'echo-engines.js');
                var nodes = nodesOf(env);
                if (!nodes.length) return kit.blank('empty', this.title, '没有条目可算钩子密度。');
                var r = E.hookDensity(nodes);
                return kit.page({
                    title: this.title,
                    kpis: [{ label: '每千字钩子', value: r.per1000 === null ? '（无字数）' : r.per1000 }, { label: '未解', value: r.stats.open }, { label: '已解', value: r.stats.resolved }],
                    sections: [{
                        kind: 'list', title: '未解钩子',
                        items: r.hooks.slice(0, 20).map(function (h) { return { text: h.text, hint: '#' + h.id }; }),
                        emptyText: '所有钩子都已回收。'
                    }],
                    notes: [r.overBudget === true ? '密度超过预警线（' + r.stats.warnAt + '/千字）：埋坑比填坑快。' : r.overBudget === false ? '密度在预警线内。' : '没有字数读数，无法判密度。']
                });
            }
        },

        /* ---------- S5 锚点稳定性 ---------- */
        'S5': {
            id: 'S5', title: '锚点稳定性', plan: 'L28-B5', engine: { global: 'LonShaEchoEngines', part: 'anchorStability', file: 'echo-engines.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到这个聊天里的事项（不是「没有数据」）。');
                var E = echoOf();
                if (!E) return absent(kit, this.title, 'echo-engines.js');
                var hist = stateOf(env, 'factHistory');
                if (!hist || typeof hist !== 'object' || !Object.keys(hist).length) return kit.blank('empty', this.title, '没有关键事实的版本史（不是「全部稳定」）。');
                var r = E.anchorStability(hist);
                return kit.page({
                    title: this.title,
                    kpis: [{ label: '事实数', value: r.stats.facts }, { label: '被改过', value: r.stats.unstableCount }, { label: '总改动', value: r.stats.totalChanges }],
                    sections: [{
                        kind: 'table', title: '不稳定的事实',
                        columns: [{ key: 'key', label: '事实' }, { key: 'versions', label: '版本数' }, { key: 'changes', label: '改动次数' }],
                        rows: r.unstable, emptyText: '所有关键事实在各版本里都没变过。'
                    }],
                    notes: ['改得越多越不可靠：这类事实不该作为召回的唯一依据。']
                });
            }
        },

        /* ---------- S6 时序自洽 ---------- */
        'S6': {
            id: 'S6', title: '时序自洽', plan: 'L28-B6', engine: { global: 'LonShaEchoEngines', part: 'temporalCoherence', file: 'echo-engines.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到这个聊天里的事项（不是「没有数据」）。');
                var E = echoOf();
                if (!E) return absent(kit, this.title, 'echo-engines.js');
                var events = kit.asList(stateOf(env, 'timelineEvents'));
                if (!events.length) return kit.blank('empty', this.title, '没有带时间的事件可查时序。');
                var r = E.temporalCoherence(events);
                if (!r.stats) return kit.blank('absent', this.title, '没有可用于时序比较的时间。');
                return kit.page({
                    title: this.title,
                    kpis: [{ label: '事件数', value: r.stats.n }, { label: '因果倒置', value: r.stats.inversionCount }, { label: '超窗', value: r.stats.windowCount }],
                    sections: [{
                        kind: 'table', title: '问题事件',
                        columns: [{ key: 'id', label: '事件' }, { key: 'kind', label: '类型' }, { key: 'detail', label: '详情' }],
                        rows: r.inversions.map(function (x) { return { id: x.id, kind: '因果倒置', detail: '因晚于果 ' + x.late }; })
                            .concat(r.windows.map(function (x) { return { id: x.id, kind: '超窗', detail: '超出 ' + x.over + ' 天' }; })),
                        emptyText: '时序自洽：没有因果倒置，也没有超窗事件。'
                    }],
                    notes: ['因果倒置 = 因发生的时间晚于果，这种条目召回后会让剧情自相矛盾。']
                });
            }
        },

        /* ---------- S7 注意力预算 ---------- */
        'S7': {
            id: 'S7', title: '注意力预算', plan: 'L28-B7', engine: { global: 'LonShaEchoEngines', part: 'attentionBudget', file: 'echo-engines.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到这个聊天里的事项（不是「没有数据」）。');
                var E = echoOf();
                if (!E) return absent(kit, this.title, 'echo-engines.js');
                var cands = kit.asList(stateOf(env, 'injectCandidates'));
                if (!cands.length) return kit.blank('empty', this.title, '这一轮没有注入候选（不是「预算够用」）。');
                var persisted = readPage(env.plugin, 'S7');
                var budget = kit.pick(persisted && persisted.budget, 1200);
                var r = E.attentionBudget(cands, { budget: budget });
                return kit.page({
                    title: this.title,
                    kpis: [{ label: '预算', value: budget }, { label: '已用', value: r.used }, { label: '利用率', value: r.stats.utilization === null ? '（无预算）' : r.stats.utilization }, { label: '被砍', value: r.stats.droppedCount }],
                    sections: [
                        { kind: 'table', title: '保留', columns: [{ key: 'id', label: '条目' }, { key: 'priority', label: '优先级' }, { key: 'tokens', label: 'token' }], rows: r.kept, emptyText: '（无保留项）' },
                        { kind: 'table', title: '被砍', columns: [{ key: 'id', label: '条目' }, { key: 'tokens', label: 'token' }, { key: 'why', label: '原因' }], rows: r.dropped, emptyText: '没有条目被砍。' }
                    ],
                    notes: [cands.some(x => x.estimated) ? '按已提交的注入块估算 token，预算仅用于本页模拟。' : '按候选的 token 读数模拟。', '被砍的条目一律写明原因：单条超预算与预算用尽不是一回事。'],
                    actions: [{ id: 'budget', label: '调整预算', input: 'number' }]
                });
            },
            run: function (plugin, actId, value) {
                if (actId !== 'budget') return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
                var n = Number(value);
                if (!Number.isSafeInteger(n) || n <= 0) return Promise.resolve({ ok: false, persisted: false, reason: 'bad-budget' });
                return patchPage(plugin, 'S7', { budget: Math.floor(n) });
            }
        },

        /* ---------- S8 叙事半衰期 ---------- */
        'S8': {
            id: 'S8', title: '叙事半衰期', plan: 'L28-B8', engine: { global: 'LonShaEchoEngines', part: 'narrativeHalfLife', file: 'echo-engines.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到这个聊天里的事项（不是「没有数据」）。');
                var E = echoOf();
                if (!E) return absent(kit, this.title, 'echo-engines.js');
                var nodes = nodesOf(env);
                if (!nodes.length) return kit.blank('empty', this.title, '没有条目可算半衰期。');
                const dates = readPage(env.plugin, 'S8')?.reviewedAt || {};
                const now = Date.now();
                const measured = nodes.map(n => {
                    const stamp = dates[n.id];
                    if (Number.isFinite(stamp)) return { ...n, reviewedAtDays: Math.max(0, now - stamp) / 86400000 };
                    if (n.ageDays != null || n.reviewedAtDays != null) return n;
                    if (Number.isFinite(n.timestamp)) return { ...n, ageDays: Math.max(0, now - n.timestamp) / 86400000 };
                    return null;
                }).filter(Boolean);
                if (!measured.length) return kit.blank('absent', this.title, '未提供记忆日期或已过天数。');
                var r = E.narrativeHalfLife(measured);
                return kit.page({
                    title: this.title,
                    kpis: [{ label: '条目', value: r.stats.n }, { label: '该复习', value: r.stats.dueCount }, { label: '基准天数', value: r.stats.baseDays }],
                    sections: [{
                        kind: 'table', title: '该复习的条目',
                        columns: [{ key: 'id', label: '条目' }, { key: 'halfLifeDays', label: '半衰期' }, { key: 'ageDays', label: '已过' }, { key: 'remaining', label: '剩余' }],
                        rows: r.dueNow, emptyText: '没有到期的条目：都还在半衰期内。'
                    }],
                    notes: ['半衰期 = 基准天数 / 权重：越重要的记忆越耐久，但不等于永不忘。'],
                    actions: [{ id: 'review', label: '标记已复习', input: 'id' }]
                });
            },
            run: function (plugin, actId, value) {
                if (actId !== 'review') return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
                var id = String(value || '');
                if (!id) return Promise.resolve({ ok: false, persisted: false, reason: 'empty-id' });
                var prev = readPage(plugin, 'S8') || {};
                var reviewed = Array.isArray(prev.reviewed) ? prev.reviewed.slice() : [];
                if (reviewed.indexOf(id) < 0) reviewed.push(id);
                return patchPage(plugin, 'S8', { reviewed, reviewedAt: { ...prev.reviewedAt, [id]: Date.now() } });
            }
        },

        /* ---------- S9 召回质量 ---------- */
        'S9': {
            id: 'S9', title: '召回质量', plan: 'L28-A1', engine: { global: 'LonShaRecallGoldBench', part: 'run', file: 'recall-gold-bench.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到这个聊天里的事项（不是「没有数据」）。');
                var B = benchOf();
                if (!B) return absent(kit, this.title, 'recall-gold-bench.js');
                const e = env.plugin.engine || {};
                const state = readPage(env.plugin, 'S9') || {};
                const inputs = e.recallGoldRegister ? [goldInput] : [];
                var cases = kit.asList(stateOf(env, 'goldCases') ?? e._recallGoldCases);
                if (!cases.length) return { ...kit.blank('empty', this.title, '还没有登记金标集：没有金标就没有「准不准」这个读数。'), actions: inputs };
                var r = e.recallGoldRun ? e.recallGoldRun() : B.run(cases, { kernel: recallKernelOf() });
                if (r.face !== 'ok') return { ...kit.blank(['absent', 'empty'].includes(r.face) ? r.face : 'err', this.title, r.why || r.cases?.[0]?.reason || '评测没有完成'), actions: inputs };
                if (e.recallGoldAttribute) inputs.push({ act: 'select', kind: 'text', label: '选择诊断案件', placeholder: '案件 ID' });
                if (e.recallGoldCompare) inputs.push({ act: 'compare', kind: 'json', label: '比较并保存参数', placeholder: '{"a":{"k":1},"b":{"k":5}}' });
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: 'P', value: r.summary.precision === null ? '（无金标）' : r.summary.precision },
                        { label: 'R', value: r.summary.recall === null ? '（无金标）' : r.summary.recall },
                        { label: 'MRR', value: r.summary.mrr === null ? '（无金标）' : r.summary.mrr },
                        { label: 'nDCG', value: r.summary.ndcg === null ? '（无金标）' : r.summary.ndcg }
                    ],
                    sections: [{
                        kind: 'table', title: '逐案读数',
                        columns: [{ key: 'id', label: '案子' }, { key: 'recall', label: 'R' }, { key: 'mrr', label: 'MRR' }],
                        rows: r.cases.map(function (c) { return { id: c.caseId, recall: c.face === 'ok' ? c.metrics.prf.recall : c.face, mrr: c.face === 'ok' ? c.metrics.mrr : '-' }; }),
                        emptyText: '（无案子）'
                    }, ...diagnosis(e, r, state, B)],
                    actions: inputs,
                    notes: ['指标为 null 表示这条案子没有金标可对，不是 0 分。']
                });
            },
            run: runGold
        },

        /* ---------- S10 注入缓存账 ---------- */
        'S10': {
            id: 'S10', title: '注入缓存账', plan: 'L28-A3', engine: { global: 'LonShaInjectionCacheLedger', part: 'summarize', file: 'injection-cache-ledger.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到这个聊天里的事项（不是「没有数据」）。');
                var L = ledgerOf();
                if (!L) return absent(kit, this.title, 'injection-cache-ledger.js');
                var ledger = stateOf(env, 'injectionLedger');
                if (!ledger || !kit.asList(ledger.rounds).length) return kit.blank('empty', this.title, '还没有注入轮次账（首轮之后才会有命中读数）。');
                var s = L.summarize(ledger);
                /* [v3.491.0 · A4] 稳定段单调守卫读数：与命中率**分列**。
                 *   命中率答「上次能不能复用」；守卫答「稳定段有没有在没人打招呼的情况下缩水」。
                 *   两件事一起读会把「缓存没命中」与「本轮少拼了一块常驻内容」当成同一个现象。 */
                var gd = stateOf(env, 'injectionStableGuard');
                var gdLine = !gd ? '守卫：本轮无可比上一轮（首轮或上一轮不可规划）'
                    : (gd.face === 'violated' ? '守卫：**稳定段缩水 ' + kit.asList(gd.lost).length + ' 块且无理由**（' + kit.asList(gd.lost).join('、') + '）'
                        : (gd.face === 'skipped' ? '守卫：任一侧不可规划，本轮不判缩水' : '守卫：稳定段未缩水'));
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '轮次', value: s.rounds }, { label: '命中', value: s.hit }, { label: '未命中', value: s.miss },
                        { label: '命中率', value: s.hitRate === null ? '（无可比轮次）' : s.hitRate }
                    ],
                    sections: [{
                        kind: 'table', title: '最近轮次',
                        columns: [{ key: 'face', label: '结果' }, { key: 'stableCount', label: '稳定块' }, { key: 'stableRatio', label: '稳定占比' }],
                        rows: kit.asList(ledger.rounds).slice(-10).reverse(), emptyText: '（无轮次）'
                    }],
                    notes: [
                        '首轮记 first，不进命中率分母：把首轮算成未命中，命中率永远上不去。',
                        s.maxMissStreak > 1 ? '最长连续未命中 ' + s.maxMissStreak + ' 轮：稳定段可能在抖动。' : '未出现连续未命中。',
                        gdLine
                    ]
                });
            }
        }
    };

    function pageIds() { return Object.keys(PAGES).sort(); }

    return {
        VERSION: VERSION,
        BATCH: BATCH,
        STORE_KEY: STORE_KEY,
        PAGES: PAGES,
        pageIds: pageIds
    };
});
