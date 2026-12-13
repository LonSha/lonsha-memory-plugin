/* player-pages-b.js — [L27 批次 B/C · 可调面与来源面] O7 流水线 / O8 分块 / O9 准入 / O10 手机桥 / O11 取代链 / O12 证据中心 */
(function (root, factory) {
    const api = factory(root);
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (typeof window !== 'undefined') window.LonShaPlayerPagesB = api;
    if (typeof globalThis !== 'undefined') globalThis.LonShaPlayerPagesB = api;
})(typeof window !== 'undefined' ? window : globalThis, function (root) {
    'use strict';
    const VERSION = '1.0.0';
    const BATCH = 'B';
    function stateOf(env, key) {
        const p = env && env.plugin ? env.plugin : null;
        if (!p) return null;
        const hits = ['stmLtm', 'dualTime', 'goals'];
        if (hits.indexOf(key) >= 0) return null;
        /* [v3.490.0 · L28-A5] 与 a/c/x/x2/super/quality 同口径：MemoryGraph 的 nodes/edges 是 Map，
         *   本页 kit.asList() 只认数组 -> 不走这一层就永远报 empty（页面永远空）。
         *   刻意放在 hits 短路之后：那三个键在这一册里就是「读不到」，投影也不该替它编数据。 */
        if (env?.project) return env.project(key);
        const eng = p.engine || null;
        if (eng && eng[key] !== undefined) return eng[key];
        const ext = p.extensionSettings || null;
        if (ext && ext[key] !== undefined) return ext[key];
        return null;
    }
    function noState(kit, title, file, what) {
        return kit.blank('empty', title, '已接上 ' + file + '：这个聊天里还没有可读的' + what + '（是「还没有」，不是「坏了」）。');
    }
    function absent(kit, title, file) {
        return kit.blank('absent', title, file + ' 没进装载面：这块能力不在，页面不假装有。');
    }

    const PAGES = {
        'O7': {
            id: 'O7', title: '投影流水线', plan: 'L27-O7',
            engine: { global: 'LonShaProjectionPipeline', file: 'projection-pipeline.js' },
            read(env) {
                const kit = env.kit; const m = env.mod(this.engine.global);
                const txt = kit.asText, list = kit.asList, pick = kit.pick;
                if (!m) return absent(kit, this.title, this.engine.file);
                const run = stateOf(env, 'projectionRun') || stateOf(env, 'projection');
                const stages = list(m.PROJECTIONS);
                if (!run && !stages.length) return noState(kit, this.title, this.engine.file, '流水线阶段');
                const rows = stages.map((s, i) => ({
                    n: i + 1, name: txt(pick(s.name, s.id) || s),
                    cost: txt(pick(run && run.ms && run.ms[i], '')),
                    out: txt(pick(run && run.counts && run.counts[i], ''))
                }));
                const line = typeof m.pipelineLine === 'function' ? m.pipelineLine(run) : '';
                return kit.page({
                    title: this.title,
                    kpis: [{ label: '阶段数', value: String(rows.length) }, { label: '阶段读数', value: line ? '有' : '无' }],
                    sections: [{ kind: 'table', title: '四阶段', columns: [{ key: 'n', label: '#' }, { key: 'name', label: '阶段' }, { key: 'cost', label: '耗时(ms)' }, { key: 'out', label: '产出条数' }], rows: rows, emptyText: '引擎没有声明任何阶段。' }],
                    notes: ['单阶段重跑需要引擎写入口；本页只读。产出为 0 的阶段会在这里显示 0，不是空白。']
                });
            }
        },
        'O8': {
            id: 'O8', title: '文本分块检查器', plan: 'L27-O8',
            engine: { global: 'LonShaTextChunk', file: 'text-chunk.js' },
            read(env) {
                const kit = env.kit; const m = env.mod(this.engine.global);
                const txt = kit.asText, list = kit.asList, pick = kit.pick;
                if (!m) return absent(kit, this.title, this.engine.file);
                const sample = txt(pick(env && env.sampleText, ''));
                const size = pick(m.DEFAULT_CHUNK_SIZE, 0);
                const overlap = pick(m.DEFAULT_OVERLAP_PERCENT, 0);
                const chunks = sample && typeof m.chunkText === 'function' ? list(m.chunkText(sample, { size: size, overlapPercent: overlap })) : [];
                const rows = chunks.map((c, i) => ({ n: i + 1, len: txt(txt(c).length), head: txt(c).slice(0, 40) }));
                if (!sample) {
                    return kit.blank('empty', this.title, '还没有选样本文本：分块器已接上（默认块大小 ' + txt(size) + ' / 重叠 ' + txt(overlap) + '%），只是没有可切的文字。');
                }
                return kit.page({
                    title: this.title,
                    kpis: [{ label: '块数', value: String(chunks.length) }, { label: '总字符', value: txt(sample.length) }],
                    sections: [{ kind: 'table', title: '切分结果', columns: [{ key: 'n', label: '#' }, { key: 'len', label: '字符数' }, { key: 'head', label: '开头' }], rows: rows, emptyText: '样本没有被切成任何块（空文本）。' }],
                    notes: ['调块大小并写回索引需要引擎写入口；本页只展示当前口径下的切分。']
                });
            }
        },
        'O9': {
            id: 'O9', title: '事实准入裁决台', plan: 'L27-O9',
            engine: { global: 'LonShaNativeFactAdmission', file: 'native-fact-admission.js' },
            read(env) {
                const kit = env.kit; const m = env.mod(this.engine.global);
                const txt = kit.asText, list = kit.asList, pick = kit.pick;
                if (!m) return absent(kit, this.title, this.engine.file);
                const q = stateOf(env, 'factAdmission') || stateOf(env, 'admissionQueue');
                if (!q) return noState(kit, this.title, this.engine.file, '待裁决队列');
                const items = list(pick(q.items, q.queue));
                const rows = items.map((it, i) => ({
                    n: i + 1, text: txt(pick(it.text, it.raw) || '').slice(0, 60),
                    verdict: txt(pick(it.state, it.verdict)), why: txt(pick(it.reason, it.why))
                }));
                const rejected = rows.filter((r) => r.verdict === 'rejected').length;
                return kit.page({
                    title: this.title,
                    kpis: [{ label: '待裁决', value: String(rows.length) }, { label: '其中被拒', value: String(rejected) }],
                    sections: [{ kind: 'table', title: '队列', columns: [{ key: 'n', label: '#' }, { key: 'text', label: '原文' }, { key: 'verdict', label: '判定' }, { key: 'why', label: '理由' }], rows: rows, emptyText: '队列是空的（没有待裁决的事实）。' }],
                    notes: ['改判（准入/拒绝并留痕）需要引擎写入口，且必须真改变入库结果；本页只读，改判属下一刀。']
                });
            }
        },
        'O10': {
            id: 'O10', title: '手机事实桥', plan: 'L27-O10',
            engine: { global: 'LonShaPhoneFactBridge', file: 'phone-fact-bridge.js' },
            read(env) {
                const kit = env.kit; const m = env.mod(this.engine.global);
                const txt = kit.asText, list = kit.asList, pick = kit.pick;
                if (!m) return absent(kit, this.title, this.engine.file);
                const st = stateOf(env, 'phoneBridge') || stateOf(env, 'phone');
                const classes = list(m.EVENT_CLASSES);
                if (!st) return noState(kit, this.title, this.engine.file, '来料记录');
                const evs = list(pick(st.events, st.receipts));
                const rows = evs.map((e, i) => ({
                    n: i + 1, cls: txt(pick(e.cls, e.eventClass)), dir: txt(pick(e.dir, e.direction)),
                    n2: txt(pick(e.count, 1)), at: txt(pick(e.at, e.time))
                }));
                return kit.page({
                    title: this.title,
                    kpis: [{ label: '最近来料', value: String(rows.length) + ' 条' }, { label: '事件类', value: String(classes.length) + ' 类' }],
                    sections: [{ kind: 'table', title: '手机来料', columns: [{ key: 'n', label: '#' }, { key: 'cls', label: '类' }, { key: 'dir', label: '方向' }, { key: 'n2', label: '条数' }, { key: 'at', label: '时间' }], rows: rows, emptyText: '还没有手机来料（手机侧没同步过事件）。' }],
                    notes: ['按类关停来料需要引擎写入口；本页只读。']
                });
            }
        },
        'O11': {
            id: 'O11', title: '取代链', plan: 'L27-O11',
            engine: { global: 'LonShaSupersede', file: 'memory-supersede.js' },
            read(env) {
                const kit = env.kit; const m = env.mod(this.engine.global);
                const txt = kit.asText, list = kit.asList, pick = kit.pick;
                if (!m) return absent(kit, this.title, this.engine.file);
                const st = stateOf(env, 'supersede') || stateOf(env, 'supersedeChains');
                if (!st) return noState(kit, this.title, this.engine.file, '取代链');
                const chains = list(pick(st.chains, st.rows));
                const rows = chains.map((c, i) => ({
                    n: i + 1, from: txt(pick(c.from, c.oldId)), to: txt(pick(c.to, c.newId)),
                    kind: txt(pick(c.kind, '')), dangling: pick(c.dangling, false) ? '悬空' : ''
                }));
                const dang = rows.filter((r) => r.dangling).length;
                return kit.page({
                    title: this.title,
                    kpis: [{ label: '链数', value: String(rows.length) }, { label: '悬空', value: String(dang) }],
                    sections: [{ kind: 'table', title: '取代关系', columns: [{ key: 'n', label: '#' }, { key: 'from', label: '被取代' }, { key: 'to', label: '取代者' }, { key: 'kind', label: '类型' }, { key: 'dangling', label: '异常' }], rows: rows, emptyText: '还没有取代关系。' }],
                    notes: ['修复悬空链需要引擎写入口；本页只读，悬空会在这里点名。']
                });
            }
        },
        'O12': {
            id: 'O12', title: '引擎证据中心', plan: 'L27-O12',
            engine: { global: 'LonShaEngineEvidenceCenter', file: 'engine-evidence-center.js' },
            read(env) {
                const kit = env.kit; const m = env.mod(this.engine.global);
                const txt = kit.asText, list = kit.asList, pick = kit.pick;
                if (!m) return absent(kit, this.title, this.engine.file);
                const facets = typeof m.evidenceQueryFacets === 'function' ? m.evidenceQueryFacets(env.plugin) : null;
                const saved = typeof m.evidenceSavedQueries === 'function' ? m.evidenceSavedQueries(env.plugin) : null;
                const fl = list(facets && (facets.facets || facets));
                const sl = list(saved && (saved.queries || saved));
                if (!fl.length && !sl.length) {
                    return kit.blank('empty', this.title, '证据中心已接上：当前没有可聚合的维度，也没有存下来的查询（是「还没有」，不是「坏了」）。');
                }
                return kit.page({
                    title: this.title,
                    kpis: [{ label: '维度', value: String(fl.length) }, { label: '存下的查询', value: String(sl.length) }],
                    sections: [
                        { kind: 'list', title: '可聚合维度', items: fl.map((f) => ({ text: txt(pick(f.name, f.key) || f), hint: txt(pick(f.count, '')) })), emptyText: '没有维度。' },
                        { kind: 'list', title: '存下的查询', items: sl.map((q) => ({ text: txt(pick(q.label, q.key)) })), emptyText: '没有存下的查询。' }
                    ],
                    notes: ['把一组证据导出成可读文字并逐条回跳楼层，属下一刀（需要引擎提供按 id 回跳）。']
                });
            }
        }
    };
    const api = { VERSION: VERSION, BATCH: BATCH, PAGES: PAGES, list: () => Object.keys(PAGES).map((k) => PAGES[k]) };
    return api;
});