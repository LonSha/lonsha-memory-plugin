/* ============================================================
 * player-pages-quality.js - [L28-T] A 线内核的玩家面（第二册）
 * ------------------------------------------------------------
 * 【为何必须有这一册】
 *   A 线七个内核交付后，seam 台账把其中五个判为 orphan：
 *   graph-view-model / i18n-runtime / memory-portability / perf-regression-gate / player-ui-a11y
 *   都有纯函数、都有自检，却没有任何宿主接缝或玩家入口。按本仓纪律那只能算「面膜」——
 *   内核在、能算、但没人看得见，也没有落点。这一册把它们逐项接到页面上，
 *   并且每页的读数一律从内核取，页面不自己再算一遍。
 *
 * 【六页对应】
 *   T1 图谱结构    graph-view-model.adjacency   邻接 / 连通分量 / 悬挂边 / 孤立点
 *   T2 图谱热度    graph-view-model.heatBuckets 热度分桶（空/均一/分布三态不同形）
 *   T3 多语言缺键  i18n-runtime.create          运行时取词与三类缺键分列
 *   T4 导入裁决    memory-portability.reconcile 去重 / 合并 / 冲突 / 近重四档 + 导出校验和
 *   T5 性能回归    perf-regression-gate.verdict 对基线的 1.5 倍回归门，缺基线不记通过
 *   T6 布局可达    player-ui-a11y.layoutFor/auditDom  窄屏降级与 aria 缺口
 *
 * 【纪律】
 *   · 内核缺席 -> absent 并点名缺哪个文件，绝不冒充 empty；
 *   · 内核在但真没数据 -> empty；输入非法 -> error（由注册表统一转面）；
 *   · 缺量一律 null，不写 0（0 是「量过且为零」，null 是「没量」）。
 * ============================================================ */
(function (root, factory) {
    var api = factory(root);
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (typeof window !== 'undefined') window.LonShaPlayerPagesQuality = api;
    if (typeof globalThis !== 'undefined') globalThis.LonShaPlayerPagesQuality = api;
})(typeof window !== 'undefined' ? window : globalThis, function (root) {
    'use strict';

    var VERSION = '1.0.0';
    var BATCH = 'T';

    /* 字面量读：scan_module_wiring 的 B4 只认源码里真读过的全局名。 */
    function graphOf() {
        if (typeof window !== 'undefined' && window.LonShaGraphViewModel) return window.LonShaGraphViewModel;
        if (typeof globalThis !== 'undefined' && globalThis.LonShaGraphViewModel) return globalThis.LonShaGraphViewModel;
        return null;
    }
    function i18nOf() {
        if (typeof window !== 'undefined' && window.LonShaI18nRuntime) return window.LonShaI18nRuntime;
        if (typeof globalThis !== 'undefined' && globalThis.LonShaI18nRuntime) return globalThis.LonShaI18nRuntime;
        return null;
    }
    function portabilityOf() {
        if (typeof window !== 'undefined' && window.LonShaMemoryPortability) return window.LonShaMemoryPortability;
        if (typeof globalThis !== 'undefined' && globalThis.LonShaMemoryPortability) return globalThis.LonShaMemoryPortability;
        return null;
    }
    function perfOf() {
        if (typeof window !== 'undefined' && window.LonShaPerfRegressionGate) return window.LonShaPerfRegressionGate;
        if (typeof globalThis !== 'undefined' && globalThis.LonShaPerfRegressionGate) return globalThis.LonShaPerfRegressionGate;
        return null;
    }
    function a11yOf() {
        if (typeof window !== 'undefined' && window.LonShaPlayerUiA11y) return window.LonShaPlayerUiA11y;
        if (typeof globalThis !== 'undefined' && globalThis.LonShaPlayerUiA11y) return globalThis.LonShaPlayerUiA11y;
        return null;
    }
    function storeOf() {
        if (typeof window !== 'undefined' && window.LonShaPlayerFacesStore) return window.LonShaPlayerFacesStore;
        if (typeof globalThis !== 'undefined' && globalThis.LonShaPlayerFacesStore) return globalThis.LonShaPlayerFacesStore;
        return null;
    }

    function stateOf(env, key) {
        /* [v3.490.0 · L28-A5] 与 x/x2/super 同口径：MemoryGraph 的 nodes/edges 是 Map，
         *   本页 kit.asList() 只认数组 -> 不加这一行就永远报 empty（页面永远空）。 */
        if (env?.project) return env.project(key);
        const p = env && env.plugin ? env.plugin : null;
        if (!p) return null;
        if (p.engine && p.engine[key] !== undefined) return p.engine[key];
        if (p.extensionSettings && p.extensionSettings[key] !== undefined) return p.extensionSettings[key];
        return null;
    }
    /* [v3.490.0 · L28-A5/A6] 优先读**对外契约键** graphView（数组投影），再兜底读 graph。
     *   为什么必须改（修前实测）：真机上 engine.graph 是 MemoryGraph 实例 ——
     *   nodes / edges 都是 Map，而本页 kit.asList() 只认数组，于是即使图谱里有几千个节点，
     *   T1/T2 也永远报 empty。「源码在、判据绿、页面永远空」正是本仓反复治过的第三层。
     *   兜底分支保留 graph：既有判据（v4172）注入的是数组形状的 graph 桩，不改它就仍绿；
     *   而真机走 graphView 分支。两条路各自成立，不互相掩盖。 */
    function graphOfEnv(env) {
        var v = stateOf(env, 'graphView');
        if (v && typeof v === 'object' && Array.isArray(v.nodes)) return v;
        var g = stateOf(env, 'graph');
        return (g && typeof g === 'object') ? g : null;
    }
    function readPage(plugin, id) {
        var S = storeOf();
        return (S && typeof S.read === 'function' && plugin) ? S.read(plugin, id) : null;
    }
    function absent(kit, title, file) {
        return kit.blank('absent', title, file + ' 没进装载面：这一页没有可算的真源（不是「没有数据」）。');
    }

    // 预览不是存档；只在本引擎、本聊天与相同基线下接受确认。
    const drafts = new WeakMap();
    const importing = new WeakSet();
    function portableRecords(plugin) {
        const e = plugin.engine;
        const nodes = e?.graph?.nodes;
        const raw = nodes?.has ? Array.from(nodes.values()) : stateOf({ plugin }, 'records') ?? nodes;
        if (!Array.isArray(raw)) return null;
        return raw.filter(Boolean).map(n => ({
            id: String(n.id ?? ''), subject: String(n.subject || n.name || ''), type: String(n.type || ''),
            text: String(n.text || n.content || n.memory || n.summary || ''),
            source: String(n.source || ''), time: String(n.time ?? n.at ?? ''),
            tags: Array.isArray(n.tags) ? n.tags.map(String) : []
        }));
    }
    function importActions(draft, report) {
        const actions = [
            { act: 'worldbook', kind: 'json', label: '预览世界书', placeholder: '粘贴世界书 JSON' },
            { act: 'pack', kind: 'json', label: '预览记忆包', placeholder: '粘贴外部包或完整可移植包 JSON' },
            { act: 'export', label: '导出有正文的记忆（JSON）' }
        ];
        if (draft) {
            actions.push({ act: 'confirm', label: '确认新增和互补合并，跳过冲突与近重', value: draft.token });
            if (report.needsHuman) actions.push({ act: 'copies', kind: 'json', label: '确认导入并另存指定冲突与近重', placeholder: '另存为副本的 ID 数组，例如 ["a"]，未列出的跳过' });
            actions.push({ act: 'cancel', label: '取消预览' });
        }
        return actions;
    }
    async function runImport(plugin, act, value) {
        const P = portabilityOf();
        const e = plugin?.engine;
        const reject = reason => ({ ok: false, persisted: false, reason });
        if (!P || !e) return reject('host-absent');
        const existing = portableRecords(plugin);
        if (!existing) return reject('records-absent');
        if (act === 'export') {
            const pack = P.exportPack(existing.filter(x => x.text.trim()), { exportedAt: new Date().toISOString() });
            return { ok: true, persisted: false, output: JSON.stringify(pack, null, 2) };
        }
        if (importing.has(e)) return reject('import-busy');
        if (act === 'cancel') { drafts.delete(e); return { ok: true, preview: true }; }
        const chat = e.getCurrentChatId?.();
        const g = e.graph;
        if (!chat || !g?.nodes?.has || !g.addNode || !g.rebuildNameIndex || !e._scopeData || !storeOf()?.persist) return reject('import-host-absent');
        const baseline = P.canonicalize(existing);
        if (act === 'pack' || act === 'worldbook') {
            drafts.delete(e);
            const parsed = P.parseImport(value, act === 'worldbook');
            if (parsed.face !== 'ok') return reject(parsed.reason);
            const token = P.checksumOf(parsed.items);
            drafts.set(e, { items: parsed.items, baseline, token, chat, graph: g });
            return { ok: true, preview: true, persisted: false, token };
        }
        if (!['copies', 'confirm'].includes(act)) return reject('unknown-action');
        const draft = drafts.get(e);
        if (!draft || draft.graph !== g || draft.chat !== chat || draft.baseline !== baseline || (act === 'confirm' && value !== draft.token)) return reject('preview-stale');
        const rows = P.reconcile(existing, draft.items).result;
        const disputed = rows.conflict.concat(rows['near-dup']);
        let copies = [];
        if (act === 'copies') {
            try { copies = JSON.parse(value); } catch { return reject('invalid-choice'); }
            if (!Array.isArray(copies) || !copies.length || copies.some(id => !disputed.some(row => row.id === id))) return reject('invalid-choice');
        }
        const additions = rows.insert.slice();
        const used = new Set(existing.concat(draft.items).map(x => x.id));
        for (const row of disputed) {
            if (!copies.includes(row.id)) continue;
            let id = row.id;
            while (used.has(id)) id += '-copy';
            used.add(id);
            additions.push({ ...row.incoming, id });
        }
        if (rows.merge.some(row => !g.nodes.has(row.id))) return reject('ambiguous-node-id');
        if (!additions.length && !rows.merge.length) {
            drafts.delete(e);
            return { ok: true, preview: true, persisted: false, message: '没有要写入的条目' };
        }
        const undo = new Map();
        let result;
        importing.add(e);
        try {
            for (const rec of additions) {
                if (g.nodes.has(rec.id)) return reject('id-collision');
                undo.set(rec.id, null);
                g.addNode(e._scopeData({ ...rec, name: rec.subject, content: rec.text }));
            }
            for (const row of rows.merge) {
                const node = g.nodes.get(row.id);
                undo.set(row.id, node);
                const next = { ...node };
                for (const [key, v] of Object.entries(row.merged)) {
                    if (!String(row.base[key] ?? '').trim() && String(v).trim()) next[key] = v;
                }
                g.nodes.set(row.id, next);
            }
            result = await storeOf().persist(plugin);
            if (result.persisted) drafts.delete(e);
            return result;
        } finally {
            importing.delete(e);
            if (!result?.persisted && e.graph === g && e.getCurrentChatId() === chat) {
                for (const [id, node] of undo) { if (node) g.nodes.set(id, node); else g.nodes.delete(id); }
                g.rebuildNameIndex();
            }
        }
    }

    var PAGES = {
        /* ---------- T1 图谱结构 ---------- */
        'T1': {
            id: 'T1', title: '图谱结构', plan: 'L28-A5', engine: { global: 'LonShaGraphViewModel', part: 'adjacency', file: 'graph-view-model.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到这个聊天的图谱（不是「没有数据」）。');
                var G = graphOf();
                if (!G) return absent(kit, this.title, 'graph-view-model.js');
                var g = graphOfEnv(env);
                var nodes = kit.asList(g && g.nodes);
                if (!nodes.length) return kit.blank('empty', this.title, '内核在，但图谱里还没有节点（不是「没有悬挂边」）。');
                var r = G.adjacency(nodes, kit.asList(g && g.edges));
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '节点', value: r.stats.nodeCount }, { label: '边', value: r.stats.edgeCount },
                        { label: '连通块', value: r.stats.componentCount }, { label: '孤立点', value: r.stats.isolatedCount }
                    ],
                    sections: [{
                        kind: 'table', title: '悬挂边（有边但端点不在节点表）',
                        columns: [{ key: 'source', label: '起' }, { key: 'target', label: '讫' }, { key: 'why', label: '原因' }],
                        rows: r.dangling, emptyText: '没有悬挂边：每条边两端都在节点表里。'
                    }],
                    notes: [
                        '重复边与自环已折叠：边数不是原始条数，是去重后的关系数。',
                        r.stats.isolatedCount > 0 ? '有 ' + r.stats.isolatedCount + ' 个节点没有任何关系：这些记忆召回时接不上上下文。' : '没有孤立节点。'
                    ]
                });
            }
        },

        /* ---------- T2 图谱热度 ---------- */
        'T2': {
            id: 'T2', title: '图谱热度', plan: 'L28-A6', engine: { global: 'LonShaGraphViewModel', part: 'heatBuckets', file: 'graph-view-model.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到热度读数（不是「没有数据」）。');
                var G = graphOf();
                if (!G) return absent(kit, this.title, 'graph-view-model.js');
                var g = graphOfEnv(env);
                var nodes = kit.asList(g && g.nodes);
                var vals = nodes.map(function (n) { return n && n.heat !== undefined ? n.heat : (n && n.weight); })
                    .filter(function (v) { return typeof v === 'number' && isFinite(v); });
                if (!vals.length) return kit.blank('empty', this.title, '没有任何节点带热度读数（不是「热度均一」）。');
                var r = G.heatBuckets(vals, { count: 5 });
                if (r.face === 'uniform') {
                    return kit.page({
                        title: this.title,
                        kpis: [{ label: '样本', value: r.stats.n }, { label: '取值', value: r.stats.min }, { label: '分桶', value: 1 }],
                        sections: [{ kind: 'table', title: '分桶', columns: [{ key: 'from', label: '从' }, { key: 'to', label: '到' }, { key: 'count', label: '个数' }], rows: r.buckets, emptyText: '（无分桶）' }],
                        notes: ['全部样本取值相同：只有一个桶，这不是「分布均匀」而是「量不出差异」。']
                    });
                }
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '样本', value: r.stats.n }, { label: '最小', value: r.stats.min },
                        { label: '最大', value: r.stats.max }, { label: '非空桶', value: r.stats.nonEmptyBuckets === undefined ? r.stats.bucketCount : r.stats.nonEmptyBuckets }
                    ],
                    sections: [{
                        kind: 'table', title: '热度分桶',
                        columns: [{ key: 'index', label: '桶' }, { key: 'from', label: '从' }, { key: 'to', label: '到' }, { key: 'count', label: '个数' }],
                        rows: r.buckets, emptyText: '（无分桶）'
                    }],
                    notes: ['分桶计数守恒：各桶个数之和等于样本数，不会漏算。']
                });
            }
        },

        /* ---------- T3 多语言缺键 ---------- */
        'T3': {
            id: 'T3', title: '多语言缺键', plan: 'L28-A7', engine: { global: 'LonShaI18nRuntime', part: 'create', file: 'i18n-runtime.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到语言包（不是「没有缺键」）。');
                var I = i18nOf();
                if (!I) return absent(kit, this.title, 'i18n-runtime.js');
                var packs = env.language?.packs || stateOf(env, 'i18nPacks');
                var lang = stateOf(env, 'i18nLang');
                if (!packs || typeof packs !== 'object') return kit.blank('empty', this.title, '宿主没有给语言包：没有包就谈不上缺键（不是「键都齐」）。');
                /* 回退语言必须由宿主给：硬编码成 'zh' 时，若当前语言也是 zh，
                 * 回退就等于自身，别的语言包里多出来的键会完全看不见（那正是「缺键」被吞掉的形态）。
                 * 宿主没给就取「语言包里第一个不是当前语言的」，再没有才落回当前语言。 */
                var cur = String(lang || 'zh');
                var fb = stateOf(env, 'i18nFallback');
                if (!fb) {
                    var names = Object.keys(packs).filter(function (k) { return k !== cur; });
                    fb = names.length ? names[0] : cur;
                }
                var rt = env.language?.runtime || I.create({ packs: packs, lang: cur, fallback: String(fb) });
                if (rt.face === 'absent') return kit.blank('absent', this.title, '语言包或当前语言不可用：运行时拒绝取词，不退回英文冒充。');
                var m = rt.missing();
                var both = kit.asList(m.both);
                var onlyCur = kit.asList(m.current);
                var onlyFb = kit.asList(m.fallback);
                var rows = both.map(function (k) { return { key: String(k), kind: '两边都缺', at: '（无译文）' }; })
                    .concat(onlyCur.map(function (k) { return { key: String(k), kind: '当前缺（有回退）', at: '回退可读' }; }))
                    .concat(onlyFb.map(function (k) { return { key: String(k), kind: '回退缺（当前有）', at: '当前可读' }; }));
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '当前语言', value: rt.lang }, { label: '回退语言', value: rt.fallback },
                        { label: '两边都缺', value: both.length }, { label: '只在一边缺', value: onlyCur.length + onlyFb.length }
                    ],
                    sections: [{
                        kind: 'table', title: '缺键清单',
                        columns: [{ key: 'key', label: '键' }, { key: 'kind', label: '缺法' }, { key: 'at', label: '可读性' }],
                        rows: rows, emptyText: '两套语言包键集一致，没有缺键。'
                    }],
                    actions: ['zh', 'en'].filter(function (k) { return !!packs[k] && k !== rt.lang; })
                        .map(function (k) { return { act: 'language', label: k === 'zh' ? '中文' : 'English', kind: 'button', value: k }; }),
                    notes: ['三类缺键分开列：「两边都缺」才是玩家真会看到占位符的那一批。']
                });
            },
            run: function (plugin, act, value) {
                var store = storeOf();
                if (!store) return { ok: false, persisted: false, reason: 'store-absent' };
                if (act !== 'language' || !['zh', 'en'].includes(value)) return { ok: false, persisted: false, reason: 'invalid-language' };
                return store.write(plugin, 'T3', { lang: value }).then(r => ({ ...r, reloadLanguage: r.persisted === true }));
            }
        },

        /* ---------- T4 导入裁决 ---------- */
        'T4': {
            id: 'T4', title: '导入裁决', plan: 'L28-A11', engine: { global: 'LonShaMemoryPortability', part: 'reconcile', file: 'memory-portability.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到待导入的包（不是「没有冲突」）。');
                var P = portabilityOf();
                if (!P) return absent(kit, this.title, 'memory-portability.js');
                var e = env.plugin.engine;
                var draft = drafts.get(e);
                if (draft && (draft.chat !== e.getCurrentChatId?.() || draft.graph !== e.graph)) { drafts.delete(e); draft = null; }
                var incoming = draft || stateOf(env, 'importPack');
                var items = kit.asList(incoming && (incoming.items || incoming.memories || incoming));
                if (!items.length) return Object.assign(kit.blank('empty', this.title, '还没有待导入的包。先预览，确认后才会写入。'), { actions: importActions() });
                var existing = portableRecords(env.plugin) || [];
                var r = P.reconcile(existing, items);
                var c = r.report.counts;
                var rows = [];
                r.result.insert.forEach(function (x) { rows.push({ id: String(x.id || ''), verdict: '新增', detail: '库里没有这一条' }); });
                r.result.merge.forEach(function (x) { rows.push({ id: String(x.id || ''), verdict: '可合并', detail: '同 id，字段互补不冲突' }); });
                r.result.duplicate.forEach(function (x) { rows.push({ id: String(x.id || ''), verdict: '重复', detail: '同 id 同内容，跳过即可' }); });
                r.result.conflict.forEach(function (x) { rows.push({ id: String(x.id || ''), verdict: '冲突', detail: '字段不一致：' + kit.asList(x.fields).map(function (f) { return f.field; }).join(',') }); });
                kit.asList(r.result['near-dup']).forEach(function (x) { rows.push({ id: String(x.id || ''), verdict: '近重', detail: '与 ' + x.sameAs + ' 内容相同但 id 不同' }); });
                var ex = P.exportPack(existing.filter(x => x.text.trim()), { version: 1 });
                for (const row of rows) {
                    const item = items.find(x => String(x.id) === row.id);
                    const old = existing.find(x => x.id === row.id);
                    row.detail += (old ? '；原文：' + old.text : '') + '；导入：' + (item?.text || '');
                }
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '待导入', value: r.report.scanned }, { label: '新增', value: c.insert },
                        { label: '冲突', value: c.conflict }, { label: '近重', value: c.nearDup }
                    ],
                    sections: [{
                        kind: 'table', title: '逐条裁决',
                        columns: [{ key: 'id', label: '条目' }, { key: 'verdict', label: '裁决' }, { key: 'detail', label: '依据' }],
                        rows: rows, emptyText: '（无待裁决条目）'
                    }],
                    actions: importActions(draft, r.report),
                    notes: [
                        r.report.needsHuman ? '有冲突条目需要人裁决：内核不替你选一个值，两边原值都留着。' : '没有冲突：可以整包导入。',
                        '导出校验和（规范化 JSON 的 fnv1a）：' + String(ex.checksum || '') + '，条数 ' + ex.manifest.count + '。'
                    ]
                });
            },
            run: runImport
        },

        /* ---------- T5 性能回归 ---------- */
        'T5': {
            id: 'T5', title: '性能回归', plan: 'L28-A14', engine: { global: 'LonShaPerfRegressionGate', part: 'verdict', file: 'perf-regression-gate.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到本次读数（不是「没有回归」）。');
                var G = perfOf();
                if (!G) return absent(kit, this.title, 'perf-regression-gate.js');
                var now = stateOf(env, 'perfReadings');
                var base = stateOf(env, 'perfBaseline') || readPage(env.plugin, 'T5');
                if (!now || typeof now !== 'object' || !Object.keys(now).length) return kit.blank('empty', this.title, '还没有本轮的耗时读数：没量过不等于没退化。');
                var r = G.verdict(now, base || {}, { factor: 1.5 });
                if (r.face === 'empty') return kit.blank('empty', this.title, '读数表为空：这一轮没有可判的探针。');
                var rows = r.rows.map(function (x) {
                    return {
                        name: x.name, now: x.now, base: x.base === null ? '（无基线）' : x.base,
                        ratio: x.ratio === null ? '（无从比）' : x.ratio, verdict: x.face + (x.why ? ' / ' + x.why : '')
                    };
                });
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '探针', value: r.summary.total },
                        { label: '回归', value: r.summary.regressed === undefined ? 0 : r.summary.regressed },
                        { label: '改善', value: r.summary.improved === undefined ? 0 : r.summary.improved },
                        { label: '无基线', value: r.summary.unmeasured === undefined ? 0 : r.summary.unmeasured }
                    ],
                    sections: [{
                        kind: 'table', title: '逐探针判定',
                        columns: [{ key: 'name', label: '探针' }, { key: 'now', label: '本次 ms' }, { key: 'base', label: '基线 ms' }, { key: 'ratio', label: '倍数' }, { key: 'verdict', label: '判定' }],
                        rows: rows, emptyText: '（无探针）'
                    }],
                    notes: [
                        '回归门：超过基线 1.5 倍才算回归；改善线 0.6 倍。',
                        /* [v3.490.0] 这一格修过两次，两次都是**只有真跑才现形**的形态：
                         *   ① 修前读 r.pass —— 而 verdict 的字段是 r.summary.pass，故三元式恒走
                         *      else：「本轮不通过」成了恒定文案（真通过时也在喊不通过，方向最坏）。
                         *   ② 改成读 summary.pass 之后仍然只有两句话：**缺基线**与**真回归**共用
                         *      同一句「本轮不通过」。于是玩家看到不通过，分不清是「有东西慢了」
                         *      还是「有东西没量过」—— 而这两件事的处置完全相反（前者回滚、
                         *      后者补基线）。判据 v4174 的 T5-2 就是被这一条绊住的。
                         *   现在三态各自成句，且都把**条数**说出来（不让人去数表格）。 */
                        r.summary && r.summary.pass === true
                            ? '本轮通过：无回归且无缺基线项。'
                            : ((r.summary && r.summary.regressed ? '本轮不通过：有 ' + r.summary.regressed + ' 项超 1.5 倍回归（上表已点名）。' : '')
                                + (r.summary && r.summary.unmeasured ? (r.summary.regressed ? '另有 ' : '本轮不通过：有 ') + r.summary.unmeasured + ' 项缺基线，缺基线项不算通过（无基线不等于没退化）。' : ''))
                    ],
                    actions: [{ id: 'baseline', label: '把本轮读数记成基线' }]
                });
            },
            run: function (plugin, actId, value) {
                if (actId !== 'baseline') return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
                var S = storeOf();
                if (!S || typeof S.write !== 'function') return Promise.resolve({ ok: false, persisted: false, reason: 'store-absent' });
                var now = plugin && plugin.engine ? plugin.engine.perfReadings : null;
                if (!now || typeof now !== 'object' || !Object.keys(now).length) {
                    return Promise.resolve({ ok: false, persisted: false, reason: 'no-readings' });
                }
                var clean = {};
                Object.keys(now).forEach(function (k) {
                    var v = Number(now[k]);
                    if (isFinite(v) && v >= 0) clean[k] = v;
                });
                if (!Object.keys(clean).length) return Promise.resolve({ ok: false, persisted: false, reason: 'no-valid-readings' });
                return S.write(plugin, 'T5', { readings: clean });
            }
        },

        /* ---------- T6 布局可达 ---------- */
        'T6': {
            id: 'T6', title: '布局可达', plan: 'L28-A18', engine: { global: 'LonShaPlayerUiA11y', part: 'layoutFor', file: 'player-ui-a11y.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到视口宽度（不是「布局合格」）。');
                var A = a11yOf();
                if (!A) return absent(kit, this.title, 'player-ui-a11y.js');
                var width = env.viewportWidth ?? stateOf(env, 'viewportWidth');
                if (width === null || width === undefined) return kit.blank('absent', this.title, '宿主没给视口宽度：不猜桌面/窄屏，按不可判定处理。');
                var lay = A.layoutFor(width);
                if (lay.face === 'absent') return kit.blank('absent', this.title, '视口宽度不可用：布局不可判定。');
                var spec = env.uiSpec || stateOf(env, 'uiSpec');
                var aud = spec ? A.auditDom(spec) : null;
                var gaps = aud ? kit.asList(aud.gaps) : [];
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '宽度', value: width }, { label: '档位', value: lay.tier },
                        { label: '每行 KPI', value: lay.kpiPerRow }, { label: '最小点击区', value: lay.minTapPx }
                    ],
                    sections: [{
                        kind: 'table', title: '可达性缺口',
                        columns: [{ key: 'node', label: '节点' }, { key: 'kind', label: '种类' }, { key: 'why', label: '缺什么' }],
                        rows: gaps, emptyText: aud ? '没有可达性缺口。' : '宿主没有给 UI 结构，未做 aria 审计（不是「审计通过」）。'
                    }],
                    notes: [
                        '窄屏表格转卡片但保留全部行：降级不许丢数据。',
                        '点击区不小于 44px 是窄屏硬线，不做「差不多」。'
                    ].concat(kit.asList(lay.notes))
                });
            }
        }
    };

    function pageIds() { return Object.keys(PAGES).sort(); }

    return {
        VERSION: VERSION,
        BATCH: BATCH,
        PAGES: PAGES,
        pageIds: pageIds
    };
});
