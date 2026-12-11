/* ============================================================
 * season-export-page.js - L30-CA8 换季存档包（玩家面）
 *
 * 【这一包补的是「记忆交不出去」】
 *   `season-export.js`（357 行）能把记忆压成人读的 Markdown 与机器吃的世界书 JSON，
 *   但第二轮审计把它归在「只被机器读、玩家从不看见」那一档：全仓没有页面入口，
 *   玩家换季/换卡时手上只有一份记忆 JSON —— 新档第一轮模型对旧档一无所知。
 *   所以本页（Q44）是它第一个玩家面：把「哪些内容会进包、哪些被排除、为什么被排除」
 *   先摆出来，再让人按一次导出。
 *
 * 【六件事 + 落盘】
 *   ① 材料规模（实体 / 事件 / 边 / 章节：ok-可用 / stale-旧摘要 / invalid-失效）
 *   ② 章节总览（只用 ok 章节；无 ok 时**退化**到高 salience 事件并写明「暂无有效章节」）
 *   ③ 核心实体排名（频次降序、并列按名字；被 maxEntities 截掉多少要报）
 *   ④ 认知差与秘密（只取仍有效的三种边；被作废排除的条数要报）
 *   ⑤ 未回收伏笔（open 状态、按楼层升序 —— 叙事顺序不是分数顺序）
 *   ⑥ 世界书导出（entries / skipped（key 空）/ cut（截断字数）三项一并报）+ 落盘
 *
 * 【六条判据（都是从 season-export.js 的纪律里读出来的）】
 *   (1) **stale 章节必须被排除，且排除数要被看见**：旧摘要冒充新剧情是本模块最坏的
 *       失败模式（包看着完整、内容全是过期结论，新档里没人能发现）。只报「有 3 章」
 *       而不说「另有 2 章是 stale 未采用」，等于把悄悄丢弃伪装成完整。
 *   (2) **key 为空的世界书条目 = 永不触发的僵尸**：内核会跳过并计数，页面必须把
 *       「跳过 N 个无名字实体（key 空 ⇒ 永不触发）」原样显示 —— 这是玩家唯一能看到
 *       自己少拿了什么的窗口。
 *   (3) **uid 必须等于它的键**：ST 导入按 uid 排序去重，键是 "3" 而 uid 是 7 会让
 *       顺序错乱、再导出一次就分叉。页面自己复核这一条（读回 JSON 逐条比对）并报红。
 *   (4) **已作废的认知差不许进包**：`invalidAtFloor` 有值即作废；把「她早就知道了」
 *       当「她不知道」写进新档，会直接污染下一季推理。页面把作废条数单列。
 *   (5) **截断要留痕**：内核在正文里写「…（已截断 N 字）」，页面再把总截断字数汇总一次。
 *   (6) **退化不是失败**：没有 ok 章节时用高 salience 事件顶上，但正文必须写着
 *       「暂无有效章节」，不能让人以为那就是章节总览。
 *
 * 【纪律】
 *   - 图与章节由宿主注入（`env.graph`、`env.chapters`）；没给就报 `materials-not-supplied`，
 *     绝不当成「没有可导出的内容」。
 *   - 一律走内核：总览/排名/认知差/伏笔/两个导出全部调 season-export.js，页面不另写一套压缩逻辑。
 *   - 本页不碰配置结构、不写 localStorage：落盘走 PlayerFacesStore。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaSeasonExportPage = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    var VERSION = '1.0.0-l30ca8';
    var LEAK = /(\/home\/|node_modules|\[object Object\])/;
    var MAX_ROWS = 20;

    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v == null ? '' : String(v); }
    function numOf(v) { var n = Number(v); return isFinite(n) ? n : 0; }
    function seOf() {
        try {
            if (typeof globalThis !== 'undefined' && globalThis.LonShaSeasonExport) return globalThis.LonShaSeasonExport;
            if (typeof window !== 'undefined' && window.LonShaSeasonExport) return window.LonShaSeasonExport;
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
    /* 材料判据：内核只要 events/entities/edges 三个集合，绝不要求更复杂的形状。 */
    function materialsOf(env) {
        var g = objOf(env && env.graph);
        if (!g) return null;
        var okShape = ['events', 'entities', 'edges'].some(function (k) {
            var v = g[k];
            return Array.isArray(v) || (v && typeof v.forEach === 'function' && typeof v.size === 'number');
        });
        if (!okShape) return null;
        return { graph: g, chapters: listOf(env && env.chapters) };
    }
    function countOf(coll) {
        if (Array.isArray(coll)) return coll.length;
        if (coll && typeof coll.size === 'number') return coll.size;
        return 0;
    }

    /* ---------------- ① 材料规模 + 章节可用性 ---------------- */
    function materialSection(se, mat) {
        if (!se) return { state: 'absent', why: 'module-absent', rows: [], text: '换季导出内核不在装载面：连能导出什么都不知道。' };
        if (!mat) {
            return { state: 'absent', why: 'materials-not-supplied', rows: [], text: '宿主没交记忆图（events / entities / edges）：没有材料就谈不上导出，本页不把「没材料」画成「没有可导出的内容」。' };
        }
        var g = mat.graph;
        var chapters = mat.chapters;
        var usable = 0;
        var stale = 0;
        var other = 0;
        chapters.forEach(function (c) {
            var st = textOf(c && c.status);
            if (st === 'ok') usable += 1;
            else if (st === 'stale') stale += 1;
            else other += 1;
        });
        var rows = [
            { what: '事件', count: textOf(countOf(g.events)), note: '章节总览退化时按 salience 取' },
            { what: '实体', count: textOf(countOf(g.entities)), note: '进世界书的候选' },
            { what: '边', count: textOf(countOf(g.edges)), note: '状态 / 认知差都在这层' },
            { what: '章节 · ok（可用）', count: textOf(usable), note: '只有这些进正文' },
            { what: '章节 · stale（旧摘要，排除）', count: textOf(stale), note: '拿它冒充新剧情是本模块最坏的失败' },
            { what: '章节 · 其它状态（排除）', count: textOf(other), note: 'invalid / 未处理等' }
        ];
        return {
            state: 'ok', why: '', rows: rows,
            usable: textOf(usable), stale: textOf(stale), other: textOf(other),
            text: '材料：' + textOf(countOf(g.entities)) + ' 实体 / ' + textOf(countOf(g.events)) + ' 事件 / ' + textOf(countOf(g.edges)) + ' 条边；'
                + '章节可用 ' + textOf(usable) + ' 条'
                + ((stale + other) ? ('，**另有 ' + textOf(stale + other) + ' 条被排除**（stale ' + textOf(stale) + ' / 其它 ' + textOf(other) + '）——排除不是坏事，不报才是。') : '，没有被排除的章节。')
        };
    }
    /* ---------------- ② 章节总览（退化要留名） ---------------- */
    function overviewSection(se, mat, opts) {
        if (!se) return { state: 'absent', why: 'module-absent', text: '内核不在装载面：算不了总览。' };
        if (!mat) return { state: 'absent', why: 'materials-not-supplied', text: '没有材料：总览空着。' };
        var out = '';
        try { out = textOf(se.overviewOf(mat.graph, mat.chapters, opts || {})); }
        catch (e) { return { state: 'error', why: textOf(e && e.message) || 'overview-threw', text: '生成总览时抛错：' + textOf(e && e.message) }; }
        var degraded = /^暂无有效章节/.test(out);
        var nothing = /^暂无有效章节或重要事件/.test(out);
        return {
            state: nothing ? 'empty' : 'ok', why: nothing ? 'no-material' : (degraded ? 'degraded' : ''),
            degraded: degraded, chars: textOf(out.length), text: out,
            note: degraded ? '（退化：没有 status=ok 的章节，这里列的是高 salience 事件 —— 它不是章节总览，别当章节读。）' : ''
        };
    }
    /* ---------------- ③ 核心实体排名 ---------------- */
    function entitySection(se, mat, opts) {
        if (!se) return { state: 'absent', why: 'module-absent', rows: [], text: '内核不在装载面：排不了实体。' };
        if (!mat) return { state: 'absent', why: 'materials-not-supplied', rows: [], text: '没有材料：排不了实体。' };
        var total = countOf(mat.graph.entities);
        var ranked = [];
        try { ranked = listOf(se.rankEntities(mat.graph, (opts && opts.maxEntities) || undefined)); }
        catch (e) { return { state: 'error', why: textOf(e && e.message) || 'rank-threw', rows: [], text: '排实体时抛错：' + textOf(e && e.message) }; }
        if (!ranked.length) {
            return { state: 'empty', why: 'no-entity', rows: [], excluded: '0', text: '内核排出 0 个实体（图里没有带 id 的实体）。' };
        }
        var rows = ranked.slice(0, MAX_ROWS).map(function (en) {
            var o = objOf(en) || {};
            var aliases = listOf(o.aliases).map(textOf).filter(function (x) { return x !== ''; });
            return {
                id: textOf(o.id), name: textOf(o.name) || textOf(o.id),
                keys: [textOf(o.name)].concat(aliases).filter(function (x) { return x !== ''; }).join(' / '),
                kind: textOf(o.kind)
            };
        });
        var excluded = Math.max(0, total - ranked.length);
        return {
            state: 'ok', why: '', rows: rows, ranked: textOf(ranked.length), excluded: textOf(excluded),
            text: '按出场频次取前 ' + textOf(ranked.length) + ' 个实体（并列按名字升序，保证每次导出顺序一致）'
                + (excluded ? ('；**另有 ' + textOf(excluded) + ' 个实体没进包**（超出上限，不是「不存在」）。') : '；全部实体都进包了。')
        };
    }
    /* ---------------- ④ 认知差与秘密（作废的要单列） ---------------- */
    function gapSection(se, mat) {
        if (!se) return { state: 'absent', why: 'module-absent', rows: [], text: '内核不在装载面：读不了认知差。' };
        if (!mat) return { state: 'absent', why: 'materials-not-supplied', rows: [], text: '没有材料：读不了认知差。' };
        var gaps = [];
        try { gaps = listOf(se.gapsOf(mat.graph)); }
        catch (e) { return { state: 'error', why: textOf(e && e.message) || 'gaps-threw', rows: [], text: '读认知差时抛错：' + textOf(e && e.message) }; }
        /* 页面自己数「被作废排除」的条数：内核只返回有效的，不会告诉你有多少被丢。 */
        var gapKinds = (se && se.GAP_LABELS && typeof se.GAP_LABELS === 'object') ? se.GAP_LABELS : {};
        var voided = 0;
        var edges = Array.isArray(mat.graph.edges) ? mat.graph.edges
            : (mat.graph.edges && typeof mat.graph.edges.forEach === 'function' ? (function () { var a = []; mat.graph.edges.forEach(function (x) { a.push(x); }); return a; })() : []);
        edges.forEach(function (e) {
            if (!e) return;
            if (!Object.prototype.hasOwnProperty.call(gapKinds, textOf(e.kind))) return;
            if (e.invalidAtFloor !== undefined && e.invalidAtFloor !== null) voided += 1;
        });
        var rows = gaps.slice(0, MAX_ROWS).map(function (e) {
            var o = objOf(e) || {};
            return {
                kind: textOf(gapKinds[textOf(o.kind)] || o.kind),
                from: textOf(o.fromId), to: textOf(o.toId), label: textOf(o.label) || textOf(o.detail)
            };
        });
        return {
            state: rows.length ? 'ok' : 'empty', why: rows.length ? '' : 'none-valid', rows: rows,
            count: textOf(gaps.length), voided: textOf(voided),
            text: (rows.length ? ('仍有效的认知差 ' + textOf(gaps.length) + ' 条（尚不知晓 / 错误认知 / 隐瞒三类）。') : '没有仍有效的认知差。')
                + (voided ? (' 另有 ' + textOf(voided) + ' 条已作废（invalidAtFloor 有值）**被排除**：把已被推翻的秘密写进新档，会直接污染下一季推理。') : '')
        };
    }
    /* ---------------- ⑤ 未回收伏笔 ---------------- */
    function loopSection(se, mat) {
        if (!se) return { state: 'absent', why: 'module-absent', rows: [], text: '内核不在装载面：读不了伏笔。' };
        if (!mat) return { state: 'absent', why: 'materials-not-supplied', rows: [], text: '没有材料：读不了伏笔。' };
        var loops = [];
        try { loops = listOf(se.openLoopsOf(mat.graph)); }
        catch (e) { return { state: 'error', why: textOf(e && e.message) || 'loops-threw', rows: [], text: '读伏笔时抛错：' + textOf(e && e.message) }; }
        var rows = loops.slice(0, MAX_ROWS).map(function (ev) {
            var o = objOf(ev) || {};
            var lp = objOf(o.openLoop) || {};
            return {
                floor: textOf(numOf(o.floorId)),
                what: textOf(lp.description),
                trigger: textOf(lp.triggerCondition) || '未注明'
            };
        });
        return {
            state: rows.length ? 'ok' : 'empty', why: rows.length ? '' : 'no-open-loop', rows: rows,
            count: textOf(loops.length),
            text: rows.length
                ? ('仍开着的伏笔 ' + textOf(loops.length) + ' 条，按楼层升序（叙事顺序，不是分数顺序）。')
                : '没有仍开着的伏笔（openLoop.status 全是 closed 或压根没有）。'
        };
    }
    /* ---------------- ⑥ 世界书导出 + uid 复核 ---------------- */
    function worldInfoSection(se, mat, opts) {
        if (!se) return { state: 'absent', why: 'module-absent', entries: '0', skipped: '0', cut: '0', text: '内核不在装载面：生成不了世界书。' };
        if (!mat) return { state: 'absent', why: 'materials-not-supplied', entries: '0', skipped: '0', cut: '0', text: '没有材料：生成不了世界书。' };
        var wi = null;
        try { wi = se.buildWorldInfoJson(mat.graph, mat.chapters, opts || {}); }
        catch (e) { return { state: 'error', why: textOf(e && e.message) || 'worldinfo-threw', entries: '0', skipped: '0', cut: '0', text: '生成世界书时抛错：' + textOf(e && e.message) }; }
        var o = objOf(wi) || {};
        /* ★ 自己复核「uid 与键一致」：内核对这条有纪律，但没有任何地方验证过它真的成立。 */
        var mismatch = [];
        var parsed = null;
        try { parsed = JSON.parse(textOf(o.json)); } catch (e2) { parsed = null; }
        if (parsed && objOf(parsed.entries)) {
            Object.keys(parsed.entries).forEach(function (k) {
                var ent = objOf(parsed.entries[k]);
                if (!ent) { mismatch.push(k + '→(非对象)'); return; }
                if (textOf(ent.uid) !== textOf(k)) mismatch.push(k + '→uid ' + textOf(ent.uid));
            });
        } else {
            mismatch.push('json 解析不出来');
        }
        var rows = [];
        if (parsed && objOf(parsed.entries)) {
            Object.keys(parsed.entries).slice(0, MAX_ROWS).forEach(function (k) {
                var ent = objOf(parsed.entries[k]) || {};
                rows.push({
                    uid: textOf(ent.uid), comment: textOf(ent.comment),
                    keys: listOf(ent.key).join(' / ') || '(常驻)',
                    constant: ent.constant === true ? '是' : '否',
                    chars: textOf(textOf(ent.content).length)
                });
            });
        }
        return {
            state: rows.length ? 'ok' : 'empty', why: rows.length ? '' : 'no-entry', rows: rows,
            entries: textOf(objOf(o) ? o.entries : 0), skipped: textOf(o.skipped), cut: textOf(o.cut),
            uidMismatch: mismatch, json: textOf(o.json),
            text: '世界书 ' + textOf(o.entries) + ' 条（含 1 条常驻总览）'
                + (numOf(o.skipped) ? ('；**跳过 ' + textOf(o.skipped) + ' 个无名字实体（key 空 ⇒ 永不触发，导进去也是僵尸条目）**') : '；没有被跳过的实体')
                + (numOf(o.cut) ? ('；截断 ' + textOf(o.cut) + ' 字（正文里带「已截断」字样）') : '；没有截断')
                + (mismatch.length ? ('；⚠️ uid 与键不一致 ' + textOf(mismatch.length) + ' 条：' + mismatch.slice(0, 3).join('、')) : '；uid 与键逐条一致 OK')
        };
    }
    /* ---------------- 导出 ---------------- */
    function exportText(s) {
        var lines = [];
        lines.push('换季存档包 · ' + s.material.text);
        lines.push('总览：' + (s.overview.degraded ? '（退化）' : '') + s.overview.chars + ' 字');
        s.overview.text.split('\n').slice(0, 8).forEach(function (l) { lines.push('  ' + l); });
        lines.push('实体：' + s.entity.text);
        s.entity.rows.forEach(function (r) { lines.push('  ' + r.id + ' ' + r.name + ' [' + r.kind + '] ' + r.keys); });
        lines.push('认知差：' + s.gap.text);
        s.gap.rows.forEach(function (r) { lines.push('  ' + r.kind + ' ' + r.from + '→' + r.to + ' ' + r.label); });
        lines.push('伏笔：' + s.loop.text);
        s.loop.rows.forEach(function (r) { lines.push('  楼层 ' + r.floor + ' ' + r.what); });
        lines.push('世界书：' + s.worldInfo.text);
        return lines.join('\n');
    }

    function buildView(env, over) {
        var e = objOf(env) || {};
        var o = objOf(over) || {};
        var se = seOf();
        var mat = materialsOf(e);
        var blockers = [];
        var warnings = [];

        var opts = objOf(o.opts) || objOf(e.opts) || {};
        var material = materialSection(se, mat);
        var overview = overviewSection(se, mat, opts);
        var entity = entitySection(se, mat, opts);
        var gap = gapSection(se, mat);
        var loop = loopSection(se, mat);
        var worldInfo = worldInfoSection(se, mat, opts);

        if (!se) blockers.push('换季导出内核不在装载面');
        if (!mat) warnings.push('宿主没交记忆图与章节：所有栏目按缺失报，导出动作拒绝执行');
        if (overview.state === 'ok' && overview.degraded) warnings.push('没有可用章节：总览已退化成高 salience 事件（不是章节总览）');
        if (numOf(material.stale) > 0) warnings.push('有 ' + material.stale + ' 条 stale 章节被排除（旧摘要不进新档）');
        if (numOf(entity.excluded) > 0) warnings.push('有 ' + entity.excluded + ' 个实体超出上限没进包');
        if (numOf(gap.voided) > 0) warnings.push('有 ' + gap.voided + ' 条已作废的认知差被排除');
        if (numOf(worldInfo.skipped) > 0) warnings.push('世界书跳过 ' + worldInfo.skipped + ' 个无名字实体（key 空 ⇒ 永不触发）');
        if (listOf(worldInfo.uidMismatch).length) blockers.push('世界书 uid 与键不一致 ' + listOf(worldInfo.uidMismatch).length + ' 条');

        var face;
        if (overview.state === 'error' || worldInfo.state === 'error' || listOf(worldInfo.uidMismatch).length) face = 'error';
        else if (!se || !mat) face = 'absent';
        else if (overview.state === 'empty') face = 'empty';
        else face = 'ok';

        var summary = {
            entities: entity.ranked || '0', events: textOf(countOf((mat || {}).graph && mat.graph.events)),
            chaptersOk: material.usable || '0', chaptersStale: material.stale || '0',
            gaps: gap.count || '0', voided: gap.voided || '0',
            loops: loop.count || '0', entries: worldInfo.entries || '0',
            skipped: worldInfo.skipped || '0', cut: worldInfo.cut || '0',
            degraded: overview.degraded === true
        };
        var text = '换季存档包：' + summary.entities + ' 个实体进包、' + summary.chaptersOk + ' 条可用章节（stale ' + summary.chaptersStale + ' 条排除）'
            + '；认知差 ' + summary.gaps + '（作废排除 ' + summary.voided + '）、伏笔 ' + summary.loops
            + '；世界书 ' + summary.entries + ' 条（跳过 ' + summary.skipped + '、截断 ' + summary.cut + ' 字）。'
            + (summary.degraded ? '总览已退化：没有可用章节。' : '')
            + (blockers.length ? ('待修：' + blockers.join('、') + '。') : '')
            + (warnings.length ? ('提醒：' + warnings.join('；') + '。') : '');

        var v = {
            face: face, reason: blockers.length ? 'blocked' : 'ok',
            summary: summary,
            sections: { material: material, overview: overview, entity: entity, gap: gap, loop: loop, worldInfo: worldInfo },
            blockers: blockers, warnings: warnings, text: text, exportText: exportText
        };
        v.exportText_ = exportText(v.sections);
        return v;
    }

    var PAGES = {
        Q44: {
            id: 'Q44',
            title: '换季存档包',
            plan: 'L30-CA8',
            engine: { global: 'LonShaSeasonExportPage', part: 'buildView', file: 'season-export-page.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到换季包（不是「没有可导出的内容」）。');
                var view = buildView(env);
                if (view.face !== 'ok') return kit.blank(view.face === 'error' ? 'error' : view.face, this.title, view.text);
                var s = view.sections;
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '实体进包', value: s.entity.ranked || '0' },
                        { label: '可用章节', value: (s.material.usable || '0') + '（stale ' + (s.material.stale || '0') + '）' },
                        { label: '认知差 / 作废', value: (s.gap.count || '0') + ' / ' + (s.gap.voided || '0') },
                        { label: '世界书条目', value: s.worldInfo.entries || '0' }
                    ],
                    sections: [
                        { kind: 'note', title: '材料与章节可用性（排除也要被看见）', text: s.material.text },
                        { kind: 'table', title: '材料明细', columns: [{ key: 'what', label: '材料' }, { key: 'count', label: '数量' }, { key: 'note', label: '说明' }], rows: s.material.rows, emptyText: s.material.text },
                        { kind: 'note', title: '章节总览' + (s.overview.degraded ? '（已退化）' : ''), text: s.overview.text },
                        { kind: 'note', title: '核心实体', text: s.entity.text },
                        { kind: 'table', title: '实体排名', columns: [{ key: 'id', label: 'ID' }, { key: 'name', label: '名字' }, { key: 'kind', label: '种类' }, { key: 'keys', label: '世界书触发词' }], rows: s.entity.rows, emptyText: s.entity.text },
                        { kind: 'note', title: '认知差与秘密', text: s.gap.text },
                        { kind: 'table', title: '认知差明细', columns: [{ key: 'kind', label: '类型' }, { key: 'from', label: '主体' }, { key: 'to', label: '对象' }, { key: 'label', label: '内容' }], rows: s.gap.rows, emptyText: s.gap.text },
                        { kind: 'note', title: '未回收伏笔', text: s.loop.text },
                        { kind: 'table', title: '伏笔明细', columns: [{ key: 'floor', label: '楼层' }, { key: 'what', label: '内容' }, { key: 'trigger', label: '触发条件' }], rows: s.loop.rows, emptyText: s.loop.text },
                        { kind: 'note', title: '世界书（导入 SillyTavern 前先看这三项）', text: s.worldInfo.text },
                        { kind: 'table', title: '世界书条目', columns: [{ key: 'uid', label: 'uid' }, { key: 'comment', label: '注释' }, { key: 'keys', label: '键' }, { key: 'constant', label: '常驻' }, { key: 'chars', label: '字数' }], rows: s.worldInfo.rows, emptyText: s.worldInfo.text }
                    ],
                    notes: view.text.split('\n'),
                    actions: [
                        { id: 'build-package', label: '生成换季包（Markdown + 世界书）并落盘' },
                        { id: 'save-snapshot', label: '落盘换季包摘要读数' },
                        { id: 'save-export', label: '落盘换季包导出文本' }
                    ]
                });
            },
            run: function (plugin, actId, env) {
                var e = objOf(env) || {};
                var se = seOf();
                if (!se) return Promise.resolve({ ok: false, persisted: false, reason: 'module-absent' });
                var mat = materialsOf(e);
                if (!mat) return Promise.resolve({ ok: false, persisted: false, reason: 'materials-not-supplied' });
                if (actId === 'build-package') {
                    var opts = objOf(e.opts) || {};
                    var md = '';
                    var wi = null;
                    try {
                        md = textOf(se.buildHandoverMarkdown(mat.graph, mat.chapters, opts));
                        wi = se.buildWorldInfoJson(mat.graph, mat.chapters, opts);
                    } catch (err) {
                        return Promise.resolve({ ok: false, persisted: false, reason: 'build-threw', detail: textOf(err && err.message) });
                    }
                    var receipt = '';
                    try { receipt = textOf(se.receiptOf(md, wi)); } catch (err2) { receipt = ''; }
                    var S = storeOf();
                    if (!S) return Promise.resolve({ ok: true, persisted: false, reason: 'store-absent', bytes: md.length, entries: numOf(wi && wi.entries), receipt: receipt });
                    if (!plugin) return Promise.resolve({ ok: false, persisted: false, reason: 'plugin-absent' });
                    if (LEAK.test(md)) return Promise.resolve({ ok: false, persisted: false, reason: 'path-leak' });
                    return Promise.resolve(S.write(plugin, 'Q44', {
                        package: {
                            at: Date.now(), markdownBytes: md.length, markdown: md,
                            entries: numOf(wi && wi.entries), skipped: numOf(wi && wi.skipped), cut: numOf(wi && wi.cut),
                            receipt: receipt
                        }
                    })).then(function (w) {
                        return {
                            ok: !!w.ok, persisted: !!w.persisted, bytes: md.length,
                            entries: numOf(w && wi && wi.entries), skipped: numOf(wi && wi.skipped), cut: numOf(wi && wi.cut),
                            receipt: receipt, write: w
                        };
                    });
                }
                var S2 = storeOf();
                if (!S2) return Promise.resolve({ ok: false, persisted: false, reason: 'store-absent' });
                if (!plugin) return Promise.resolve({ ok: false, persisted: false, reason: 'plugin-absent' });
                var view = buildView(e);
                if (view.blockers.length) return Promise.resolve({ ok: false, persisted: false, reason: 'blocked', blockers: view.blockers });
                var ex = view.exportText_;
                if (LEAK.test(ex)) return Promise.resolve({ ok: false, persisted: false, reason: 'path-leak' });
                if (actId === 'save-snapshot') {
                    return Promise.resolve(S2.write(plugin, 'Q44', {
                        snapshot: {
                            at: Date.now(), entities: view.summary.entities, chaptersOk: view.summary.chaptersOk,
                            chaptersStale: view.summary.chaptersStale, gaps: view.summary.gaps,
                            voided: view.summary.voided, loops: view.summary.loops, degraded: view.summary.degraded
                        }
                    })).then(function (w) { return { ok: !!w.ok, persisted: !!w.persisted, entries: view.summary.entities, write: w }; });
                }
                if (actId === 'save-export') {
                    return Promise.resolve(S2.write(plugin, 'Q44', {
                        export: { at: Date.now(), bytes: ex.length, loops: view.summary.loops }
                    })).then(function (w) { return { ok: !!w.ok, persisted: !!w.persisted, bytes: ex.length, write: w }; });
                }
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };

    return Object.freeze({
        VERSION: VERSION,
        buildView: buildView,
        materialSection: materialSection,
        overviewSection: overviewSection,
        entitySection: entitySection,
        gapSection: gapSection,
        loopSection: loopSection,
        worldInfoSection: worldInfoSection,
        exportText: exportText,
        PAGES: PAGES
    });
});