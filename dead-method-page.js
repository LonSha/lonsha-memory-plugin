/* ============================================================
 * dead-method-page.js - L30-CA12 死方法账本（玩家/维护者面）
 *
 * 【这一包补的是「写好了没人跑」这件事本身不可见】
 *   第二轮审计报出 lonsha 有 376 个「零调用方法」，但它们散在 500+ 个模块里，
 *   任何人想问「哪些能力写好了宿主从来没调过」都只能自己 grep 一遍。而审计那句
 *   「376 个死方法」本身也**没法核对**：口径写在一次性脚本里，跑完就没了。
 *
 *   本页（Q48）把口径固化成 `tools/scan_dead_methods.mjs`（四档判定 + 构造器单列），
 *   并把结果按簇摊开：先做「记忆器官」簇（CA12），CA13-CA16 同一页面加簇。
 *
 * 【四档判定（页面的每一行都带着自己的判决，不合并）】
 *   called           有 `.name` 调用点（活）
 *   bare-referenced  无 `.name`，但别处有裸标识符（导出表 / 回调 / 解构后调用 —— 可能活）
 *   test-only        **只有 tests/ 提到**：契约面活、生产面死
 *   dead             三者皆无
 *   另有 `constructorExcluded`：构造器**不可能**出现 `.constructor` 调用点。
 *
 * 【六条判据】
 *   (1) **页面不许自己重算口径**：`totals` 与逐簇数字原样来自账本，页面只排版。
 *       页面自己数一遍再展示，等于造了第二套口径 —— 两套口径哪个错都看不出来。
 *   (2) **test-only ≠ dead**：只有测试在调 ≠ 有人用。把两档合并成「N 个死方法」，
 *       就把「有契约、生产没人调」说成「彻底没人要」，处置动作会跟着做错（删掉契约面）。
 *   (3) **构造器噪声必须单列**：构造器混进 dead 计数就是数字造假 —— 这一档永远死。
 *   (4) **零调用点 ≠ 可删**：文本口径，不解析 AST、不追动态拼名。页面写「零调用点」，
 *       不写「未使用」；处置栏默认 pending，页面不替人做删除决定。
 *   (5) **缺席 ≠ 0**：宿主没交账本 → `absent`，绝不显示「0 个死方法」。
 *   (6) **簇名不认识就说认不出**：报 `unknown-cluster` 并列出手上所有簇，
 *       不静默退到 `other`（那会让「查错簇」看起来像「这一簇很干净」）。
 *
 * 【纪律】
 *   - 纯函数：账本由宿主注入（`env.ledger`），本页不读文件、不碰配置结构。
 *   - 本页不写 localStorage：落盘走 PlayerFacesStore。
 *   - 与审计 376 的口径差要在页面上写清楚（审计把 test-only 并入死代码，本工具单列），
 *     否则两个数字摆在一起必然被人当成一个错。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaDeadMethodPage = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    var VERSION = '1.0.0-l30ca12';
    var MAX_ROWS = 40;
    var CLUSTER_TITLE = {
        'memory-organs': '记忆器官',
        'relationship-temperature': '关系与温度',
        'time-clock': '时间与钟',
        'injection-budget': '注入与预算',
        'player-pages': '玩家页面',
        other: '未归簇'
    };
    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v == null ? '' : String(v); }
    function numOf(v) { var n = Number(v); return isFinite(n) ? n : 0; }
    function storeOf() {
        try {
            if (typeof globalThis !== 'undefined' && globalThis.LonShaPlayerFacesStore) return globalThis.LonShaPlayerFacesStore;
            if (typeof window !== 'undefined' && window.LonShaPlayerFacesStore) return window.LonShaPlayerFacesStore;
        } catch (e) { /* 缺席按缺席处理 */ }
        return null;
    }
    function ledgerOf(env) {
        var e = objOf(env) || {};
        if (objOf(e.ledger)) return objOf(e.ledger);
        try {
            if (typeof globalThis !== 'undefined' && objOf(globalThis.LonShaDeadMethodLedger)) return globalThis.LonShaDeadMethodLedger;
            if (typeof window !== 'undefined' && objOf(window.LonShaDeadMethodLedger)) return window.LonShaDeadMethodLedger;
        } catch (e2) { /* 同上 */ }
        return null;
    }

    /* ① 规模面：数字原样取账本，页面只做加法以外的排版。 */
    function scaleSection(l, clusterKey) {
        var t = objOf(l.totals) || {};
        var c = objOf((objOf(l.clusters) || {})[clusterKey]) || {};
        var rows = [
            { what: '模块数', all: numOf(t.modules), cluster: listOf(c.modules).length, note: '根级产品模块（.bak 与隐藏文件不算）' },
            { what: '方法定义', all: numOf(t.definitions), cluster: numOf(c.definitions), note: '口径：行首 2+ 空白的 name(...) { 或 name: function' },
            { what: '零调用点', all: numOf(t.dead), cluster: listOf(c.dead).length, note: '四档里的 dead：产品面与 tests 都没出现过' },
            { what: '裸引用（可能在用）', all: numOf(t.bareReferenced), cluster: listOf(c.bareReferenced).length, note: '别处有裸标识符：导出表 / 回调 / 解构后调用' },
            { what: '仅测试引用', all: numOf(t.testOnly), cluster: listOf(c.testOnly).length, note: '契约面活着、生产面没人调（≠ 死）' },
            { what: '构造器（已排除）', all: numOf(t.constructorExcluded), cluster: numOf(c.constructorExcluded), note: '构造器不可能出现 .constructor 调用点，单列以免冒充死方法' }
        ];
        return {
            rows: rows,
            text: '本簇「' + (CLUSTER_TITLE[clusterKey] || clusterKey) + '」：' + listOf(c.modules).length + ' 个模块 / '
                + numOf(c.definitions) + ' 个方法定义 / 零调用点 ' + listOf(c.dead).length
                + '（全仓 ' + numOf(t.dead) + '）/ 仅测试引用 ' + listOf(c.testOnly).length
                + '（全仓 ' + numOf(t.testOnly) + '）/ 构造器已单列 ' + numOf(c.constructorExcluded) + ' 个不计入。'
        };
    }

    /* ② 死方法明细：模块:行号 + 方法名，截断要留痕。 */
    function deadSection(l, clusterKey) {
        var c = objOf((objOf(l.clusters) || {})[clusterKey]) || {};
        var all = listOf(c.dead);
        var rows = all.slice(0, MAX_ROWS).map(function (r) {
            return { module: textOf(r.module), line: numOf(r.line), name: textOf(r.name) };
        });
        var cut = Math.max(0, all.length - rows.length);
        return {
            rows: rows,
            total: all.length,
            cut: cut,
            text: all.length
                ? ('零调用点方法 ' + all.length + ' 个' + (cut ? '（只列前 ' + rows.length + ' 行，另 ' + cut + ' 行未显示）' : '') + '：这些名字在全仓没有一处 `.name` 调用点。')
                : '本簇没有零调用点方法 —— 注意：这只说明「产品面与 tests 都没有引用」，不说明这些方法一定被正确接线。'
        };
    }

    /* ③ 仅测试引用明细：与死方法**分栏**，这是判据 (2) 的落地点。 */
    function testOnlySection(l, clusterKey) {
        var c = objOf((objOf(l.clusters) || {})[clusterKey]) || {};
        var all = listOf(c.testOnly);
        var rows = all.slice(0, MAX_ROWS).map(function (r) {
            return { module: textOf(r.module), line: numOf(r.line), name: textOf(r.name) };
        });
        var cut = Math.max(0, all.length - rows.length);
        return {
            rows: rows,
            total: all.length,
            cut: cut,
            text: all.length
                ? ('只有 tests/ 在调的有 ' + all.length + ' 个' + (cut ? '（只列前 ' + rows.length + ' 行，另 ' + cut + ' 行未显示）' : '')
                    + '：契约面活着、生产面没人调。这一档**不算死方法**，但也不等于「有人用」——把它们合并进死方法数，处置时就会连测试契约一起删掉。')
                : '本簇没有「仅测试引用」的方法。'
        };
    }

    /* ④ 可及性交叉：宿主给了 probe 才判，没给就 unknown（不许猜成「不可达」）。 */
    function probeSection(l, env, clusterKey) {
        var e = objOf(env) || {};
        var probe = objOf(e.probe);
        if (!probe) {
            return { state: 'unknown', rows: [], text: '宿主没有交「模块公开面」读数：本页只能报「零调用点」，不能判断这些名字在运行时是否取得到（缺席 ≠ 不可达）。' };
        }
        var c = objOf((objOf(l.clusters) || {})[clusterKey]) || {};
        var mods = listOf(c.modules);
        var rows = [];
        var reachable = 0;
        var absentMods = 0;
        for (var i = 0; i < mods.length; i++) {
            var m = textOf(mods[i]);
            var p = objOf(probe[m]);
            if (!p) { absentMods++; rows.push({ module: m, state: 'unknown', surface: '', note: '宿主未提供该模块读数' }); continue; }
            var surface = listOf(p.surface);
            if (surface.length) reachable++;
            rows.push({
                module: m,
                state: surface.length ? 'on-surface' : 'no-surface',
                surface: surface.join(' / '),
                note: surface.length ? '公开面可见（名字取得到）' : '公开面无成员（取不到名字）'
            });
        }
        return {
            state: absentMods === mods.length ? 'unknown' : 'ok',
            rows: rows,
            reachable: reachable,
            absentMods: absentMods,
            text: '本簇 ' + mods.length + ' 个模块：' + reachable + ' 个模块有公开面读数'
                + (absentMods ? '，另有 ' + absentMods + ' 个模块宿主没交读数（按未知处理，不按不可达）' : '')
                + '。注意：公开面可见 ≠ 被调用 —— 名字取得到、宿主从来没调，仍然是零调用点。'
        };
    }

    /* ⑤ 口径与局限：这一栏是这一页存在的理由，不能省。 */
    function scopeSection(l) {
        var scope = textOf(l.scope);
        var ver = textOf(l.index_version);
        return {
            text: '口径（账本自带，页面不改写）：' + (scope || '（账本未声明口径 —— 这份账本不可信）')
                + ' 版本锚 v' + (ver || 'unknown') + '。'
                + '与审计「376 个死方法」的差额来自档位划分：审计把「仅测试引用」并入死代码，本工具单列一档；'
                + '两个数字都在，但不能互相替代 —— 想知道「删掉安全吗」要看的是本页的四档，不是那个总数。'
        };
    }

    function buildView(env) {
        var e = objOf(env) || {};
        var l = ledgerOf(e);
        if (!l) {
            return {
                face: 'absent',
                text: '宿主没有交死方法账本（env.ledger 与 globalThis.LonShaDeadMethodLedger 都没有）：读不到账本，不是「没有死方法」。账本由 tools/scan_dead_methods.mjs --write 生成。',
                sections: {}, totals: null
            };
        }
        var clusters = objOf(l.clusters) || {};
        var clusterKey = textOf(e.cluster) || 'memory-organs';
        if (!objOf(clusters[clusterKey])) {
            return {
                face: 'error',
                text: '账本里没有簇「' + clusterKey + '」：认不出这个簇名，不等于这一簇干净。手上的簇是：'
                    + Object.keys(clusters).join(' / ') + '。',
                sections: {}, totals: objOf(l.totals), blockers: ['unknown-cluster']
            };
        }
        if (!textOf(l.scope)) {
            return {
                face: 'error',
                text: '账本没有 scope 声明：无法确认这份数字是按哪套口径扫出来的（缺口径的账本不许当读数）。',
                sections: {}, totals: objOf(l.totals), blockers: ['scope-missing']
            };
        }
        var scale = scaleSection(l, clusterKey);
        var dead = deadSection(l, clusterKey);
        var testOnly = testOnlySection(l, clusterKey);
        var probe = probeSection(l, e, clusterKey);
        var scope = scopeSection(l);
        var notes = [
            scale.text,
            dead.text,
            testOnly.text,
            probe.text,
            scope.text
        ];
        return {
            face: 'ok',
            cluster: clusterKey,
            clusterTitle: CLUSTER_TITLE[clusterKey] || clusterKey,
            totals: objOf(l.totals),
            sections: { scale: scale, dead: dead, testOnly: testOnly, probe: probe, scope: scope },
            summary: {
                modules: listOf((clusters[clusterKey] || {}).modules).length,
                definitions: numOf((clusters[clusterKey] || {}).definitions),
                dead: dead.total,
                testOnly: testOnly.total,
                constructorExcluded: numOf((clusters[clusterKey] || {}).constructorExcluded),
                probeState: probe.state
            },
            notes: notes,
            text: notes.join('\n')
        };
    }

    var PAGES = {
        Q48: {
            id: 'Q48',
            title: '死方法账本（按簇）',
            plan: 'L30-CA12',
            engine: { global: 'LonShaDeadMethodPage', part: 'buildView', file: 'dead-method-page.js' },
            read: function (env) {
                var kit = env.kit;
                var e = objOf(env) || {};
                var l = ledgerOf(e);
                if (!l) return kit.blank('absent', this.title, '宿主没有交死方法账本：读不到账本，不是「没有死方法」。');
                var view = buildView(e);
                if (view.face !== 'ok') return kit.blank(view.face === 'error' ? 'error' : view.face, this.title, view.text);
                var s = view.sections;
                return kit.page({
                    title: this.title + '·' + view.clusterTitle,
                    kpis: [
                        { label: '本簇零调用点', value: String(view.summary.dead) },
                        { label: '仅测试引用', value: String(view.summary.testOnly) },
                        { label: '方法定义', value: String(view.summary.definitions) },
                        { label: '构造器已排除', value: String(view.summary.constructorExcluded) }
                    ],
                    sections: [
                        { kind: 'note', title: '怎么读这一页', text: s.scale.text },
                        { kind: 'table', title: '规模（本簇 / 全仓）', columns: [{ key: 'what', label: '项' }, { key: 'cluster', label: '本簇' }, { key: 'all', label: '全仓' }, { key: 'note', label: '口径' }], rows: s.scale.rows, emptyText: s.scale.text },
                        { kind: 'note', title: '零调用点（dead）', text: s.dead.text },
                        { kind: 'table', title: '零调用点明细', columns: [{ key: 'module', label: '模块' }, { key: 'line', label: '行' }, { key: 'name', label: '方法' }], rows: s.dead.rows, emptyText: s.dead.text },
                        { kind: 'note', title: '仅测试引用（≠ 死）', text: s.testOnly.text },
                        { kind: 'table', title: '仅测试引用明细', columns: [{ key: 'module', label: '模块' }, { key: 'line', label: '行' }, { key: 'name', label: '方法' }], rows: s.testOnly.rows, emptyText: s.testOnly.text },
                        { kind: 'note', title: '公开面可及性（宿主读数）', text: s.probe.text },
                        { kind: 'table', title: '公开面读数', columns: [{ key: 'module', label: '模块' }, { key: 'state', label: '状态' }, { key: 'surface', label: '公开面' }, { key: 'note', label: '说明' }], rows: s.probe.rows, emptyText: s.probe.text },
                        { kind: 'note', title: '口径与局限（必读）', text: s.scope.text }
                    ],
                    notes: [s.scope.text],
                    actions: [
                        { id: 'save-snapshot', label: '落盘本簇读数' }
                    ]
                });
            },
            run: function (plugin, actId, env) {
                var e = objOf(env) || {};
                var l = ledgerOf(e);
                if (!l) return Promise.resolve({ ok: false, persisted: false, reason: 'ledger-absent' });
                var view = buildView(e);
                if (view.face !== 'ok') return Promise.resolve({ ok: false, persisted: false, reason: 'not-ok', face: view.face });
                var S = storeOf();
                if (!S) return Promise.resolve({ ok: false, persisted: false, reason: 'store-absent' });
                if (!plugin) return Promise.resolve({ ok: false, persisted: false, reason: 'plugin-absent' });
                if (actId === 'save-snapshot') {
                    return Promise.resolve(S.write(plugin, 'Q48', {
                        snapshot: {
                            at: Date.now(), cluster: view.cluster,
                            modules: view.summary.modules, definitions: view.summary.definitions,
                            dead: view.summary.dead, testOnly: view.summary.testOnly,
                            constructorExcluded: view.summary.constructorExcluded,
                            probeState: view.summary.probeState
                        }
                    })).then(function (w) {
                        return { ok: !!w.ok, persisted: !!w.persisted, dead: view.summary.dead, write: w };
                    });
                }
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };

    return Object.freeze({
        VERSION: VERSION,
        buildView: buildView,
        scaleSection: scaleSection,
        deadSection: deadSection,
        testOnlySection: testOnlySection,
        probeSection: probeSection,
        scopeSection: scopeSection,
        CLUSTER_TITLE: CLUSTER_TITLE,
        PAGES: PAGES
    });
});