/* ============================================================
 * page-governance-page.js - [L29-BA11] 玩家页治理（六件成对）
 * ------------------------------------------------------------
 * 六件：四态 / 缺席归因 / 空文案 / 错误态 / 页面注册表 / 入口一致性。
 *
 * 判据来源（复用既有内核，不新造形状）：
 *   · 四态与模型合法性 —— player-page-kit.judgeModel（ok 太瘦、
 *     非 ok 必须带一句人话、table 无行必须给 emptyText）；
 *   · 真取值 —— player-page-registry.model(id, {plugin})：
 *     缺席由 null 插件探，取值抛错一律转 error 面；
 *   · 注册表 —— registry.list() / registry.SOURCES；
 *   · 入口 —— manifest.extra_js 里的页面文件与 SOURCES.file 对齐。
 *
 * 纪律：某一面没有探测样本就记 unprobed 并点名，
 *   **绝不把「没测过」算成「通过」**。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaPageGovernancePage = factory();
}(typeof window !== 'undefined' ? window : globalThis, function () {
    var VERSION = '1.0.0';

    function objOf(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v === null || v === undefined ? '' : String(v); }
    function numOf(v) { if (v === null || v === undefined || v === '') return null; var n = Number(v); return isFinite(n) ? n : null; }
    function registryOf() {
        if (typeof window !== 'undefined' && window.LonShaPlayerPageRegistry) return window.LonShaPlayerPageRegistry;
        if (typeof globalThis !== 'undefined' && globalThis.LonShaPlayerPageRegistry) return globalThis.LonShaPlayerPageRegistry;
        return null;
    }
    function kitOf() {
        if (typeof window !== 'undefined' && window.LonShaPlayerPageKit) return window.LonShaPlayerPageKit;
        if (typeof globalThis !== 'undefined' && globalThis.LonShaPlayerPageKit) return globalThis.LonShaPlayerPageKit;
        return null;
    }
    function storeOf() {
        if (typeof window !== 'undefined' && window.LonShaPlayerFacesStore) return window.LonShaPlayerFacesStore;
        if (typeof globalThis !== 'undefined' && globalThis.LonShaPlayerFacesStore) return globalThis.LonShaPlayerFacesStore;
        return null;
    }
    function sourceOf(plugin) {
        if (!plugin) return null;
        if (plugin.engine && objOf(plugin.engine.pageGovernance)) return plugin.engine.pageGovernance;
        if (objOf(plugin.pageGovernance)) return plugin.pageGovernance;
        return null;
    }
    var FACES = ['absent', 'empty', 'error'];
    /** 缺席归因：文本里要么给出具名原因（带连字符的 reason 词），要么至少不是空话。 */
    function attributed(text) {
        var t = textOf(text).trim();
        if (!t) return false;
        return t.indexOf('-') >= 0 || /assent|absent|source|kernel|未|不在|没有|读不到/.test(t);
    }

    function buildView(plugin) {
        var src = sourceOf(plugin);
        if (!src) return { face: 'absent', reason: 'source-absent', text: '宿主没有给治理源：页面治理审计不在装载面（不是「全部合规」）。', sections: {}, summary: null };
        var R = registryOf();
        if (!R || typeof R.model !== 'function' || typeof R.list !== 'function') return { face: 'absent', reason: 'registry-kernel-absent', text: 'player-page-registry.js 没进装载面：治理审计不可用。', sections: {}, summary: null };
        var kit = kitOf();

        /* 逐探测：实际面 vs 期望面 */
        var probes = listOf(src.probes).filter(objOf);
        var probeRows = probes.map(function (p) {
            var id = textOf(p.id);
            var expect = textOf(p.face) || 'absent';
            var model = null;
            try {
                model = R.model(id, { plugin: (p.plugin === undefined ? null : p.plugin) });
            } catch (e) {
                model = { face: 'error', errorText: '探测抛错：' + textOf(e && e.message), text: '探测抛错：' + textOf(e && e.message) };
            }
            var actual = textOf(model && model.face);
            var problems = (kit && typeof kit.judgeModel === 'function') ? listOf(kit.judgeModel(model)) : [];
            return {
                id: id,
                expect: expect,
                actual: actual,
                text: textOf(model && (model.text || model[actual + 'Text'])) || textOf(model && model.absentText),
                problems: problems,
                ok: actual === expect && problems.length === 0
            };
        });

        /* 1) 四态覆盖 */
        var coverRows = FACES.map(function (f) {
            var mine = probeRows.filter(function (r) { return r.expect === f; });
            var pass = mine.filter(function (r) { return r.ok; }).length;
            return { face: f, samples: mine.length, pass: pass, state: !mine.length ? '未探测' : (pass === mine.length ? '通过' : '不通过') };
        });
        var unprobed = coverRows.filter(function (r) { return r.state === '未探测'; }).map(function (r) { return r.face; });
        var fourStates = {
            face: !probeRows.length ? 'absent' : (unprobed.length ? 'partial' : (coverRows.every(function (r) { return r.state === '通过'; }) ? 'ok' : 'error')),
            rows: coverRows,
            text: !probeRows.length ? '没有任何探测样本：四态一个都没验（不是「四态齐全」）。' : (unprobed.length ? ('这些面没有样本：' + unprobed.join('、')) : '')
        };

        /* 逐页模型表 */
        var pageRows = probeRows.map(function (r) {
            return { id: r.id, expect: r.expect, actual: r.actual, ok: r.ok ? '一致' : ('不一致' + (r.problems.length ? '（' + r.problems.join('；') + '）' : '')) };
        });

        /* 2) 缺席归因 */
        var absentRows = probeRows.filter(function (r) { return r.expect === 'absent'; });
        var absentBad = absentRows.filter(function (r) { return !attributed(r.text); });
        var absence = {
            face: !absentRows.length ? 'absent' : (absentBad.length ? 'error' : 'ok'),
            rows: absentRows.map(function (r) { return { id: r.id, text: r.text || '(空)', ok: attributed(r.text) ? '有归因' : '空话' }; }),
            text: !absentRows.length ? '没有缺席样本：不冒充「每个缺席都说得清」。' : (absentBad.length ? ('这些页缺席没给原因：' + absentBad.map(function (r) { return r.id; }).join('、')) : '')
        };

        /* 3) 空文案 */
        var emptyRows = probeRows.filter(function (r) { return r.expect === 'empty'; });
        var emptyBad = emptyRows.filter(function (r) { return !textOf(r.text).trim(); });
        var emptyCopy = {
            face: !emptyRows.length ? 'absent' : (emptyBad.length ? 'error' : 'ok'),
            rows: emptyRows.map(function (r) { return { id: r.id, text: r.text || '(空)', ok: textOf(r.text).trim() ? '有文案' : '没文案' }; }),
            text: !emptyRows.length ? '没有空态样本：不冒充分得清「空」与「没加载」。' : (emptyBad.length ? ('这些页空态没文案：' + emptyBad.map(function (r) { return r.id; }).join('、')) : '')
        };

        /* 4) 错误态 */
        var errRows = probeRows.filter(function (r) { return r.expect === 'error'; });
        var errBad = errRows.filter(function (r) { return !textOf(r.text).trim(); });
        var errorFace = {
            face: !errRows.length ? 'absent' : (errBad.length ? 'error' : 'ok'),
            rows: errRows.map(function (r) { return { id: r.id, text: r.text || '(空)', ok: textOf(r.text).trim() ? '点名' : '静默' }; }),
            text: !errRows.length ? '没有错误态样本：不冒充「错误会被点名」。' : (errBad.length ? ('这些页错误态没点名：' + errBad.map(function (r) { return r.id; }).join('、')) : '')
        };

        /* 5) 页面注册表：list() 与 SOURCES 是否互相覆盖 */
        var listed = [];
        try { listed = listOf(R.list()); } catch (e) { listed = []; }
        var ids = listed.map(function (p) { return textOf(p && p.id); }).filter(Boolean);
        var sources = objOf(R.SOURCES) ? R.SOURCES : {};
        var srcKeys = Object.keys(sources).filter(function (k) { return k !== 'kit'; });
        var notListed = srcKeys.filter(function (k) {
            return !listed.some(function (p) { return textOf(p && p.source) === k; });
        });
        var expectIds = listOf(src.expectIds).map(textOf).filter(Boolean);
        var missingIds = expectIds.filter(function (id) { return ids.indexOf(id) < 0; });
        var extraIds = ids.filter(function (id) { return expectIds.length > 0 && expectIds.indexOf(id) < 0; });
        var registry = {
            face: !listed.length ? 'absent' : ((notListed.length || missingIds.length) ? 'error' : 'ok'),
            rows: [
                { metric: '已登记页', value: ids.length },
                { metric: '登记来源', value: srcKeys.length },
                { metric: '来源没产页', value: notListed.length ? notListed.join(' ') : '无' },
                { metric: '期望缺页', value: missingIds.length ? missingIds.join(' ') : '无' },
                { metric: '多余页', value: extraIds.length ? extraIds.join(' ') : '无' }
            ],
            text: !listed.length ? '注册表一页都没有：不是「都合规」。' : (notListed.length ? ('这些来源登记了却没产出页面：' + notListed.join('、')) : (missingIds.length ? ('这些页没登记：' + missingIds.join('、')) : ''))
        };

        /* 6) 入口一致性：manifest 里的页面文件 vs SOURCES.file */
        var manifestFiles = listOf(src.manifestFiles).map(textOf).filter(Boolean);
        var declaredFiles = srcKeys.map(function (k) { return textOf(sources[k] && sources[k].file); }).filter(Boolean);
        var pageFilesInManifest = manifestFiles.filter(function (f) { return /-page\.js$/.test(f); });
        var missingInManifest = declaredFiles.filter(function (f) { return manifestFiles.indexOf(f) < 0; });
        var undeclared = pageFilesInManifest.filter(function (f) { return declaredFiles.indexOf(f) < 0; });
        /* 7) 旁装载链归属：有的页面不归玩家页注册表管（如 optional-engine-registry），
         *    必须由调用方把「另一条链登记了哪些文件」交进来，页面才敢说那是已知出处；
         *    交不进来的，一律当「来历不明」列红，不许默认放过。 */
        var chains = listOf(src.altChains).filter(function (c) { return objOf(c) && textOf(c.name); });
        var chainFiles = {};
        chains.forEach(function (c) {
            listOf(c.files).map(textOf).filter(Boolean).forEach(function (f) { chainFiles[f] = textOf(c.name); });
        });
        var sideCovered = undeclared.filter(function (f) { return !!chainFiles[f]; });
        var missingInRegistry = undeclared.filter(function (f) { return !chainFiles[f]; });
        var entry = {
            face: !pageFilesInManifest.length ? 'absent'
                : (missingInManifest.length || missingInRegistry.length ? 'error'
                    : (sideCovered.length ? 'partial' : 'ok')),
            rows: [
                { metric: '入口页文件', value: pageFilesInManifest.length },
                { metric: '注册表声明', value: declaredFiles.length },
                { metric: '入口有登记无', value: missingInRegistry.length ? missingInRegistry.join(' ') : '无' },
                { metric: '旁链已登记', value: sideCovered.length ? sideCovered.map(function (f) { return f + '(' + chainFiles[f] + ')'; }).join(' ') : '无' },
                { metric: '旁链未给', value: sideCovered.length && !chains.length ? '未交出旁链清单' : '无' },
                { metric: '登记有入口无', value: missingInManifest.length ? missingInManifest.join(' ') : '无' }
            ],
            text: !pageFilesInManifest.length ? '宿主没给 manifest 页面清单：入口一致性判不了（不冒充一致）。'
                : ((missingInManifest.length || missingInRegistry.length) ? '入口与注册表不一致：一边有一边没有。'
                    : (sideCovered.length ? ('这些页面不归玩家页注册表管、由旁链装载：' + sideCovered.join('、') + '。单表未收口，记半包。') : ''))
        };

        var summary = {
            pages: ids.length,
            probes: probeRows.length,
            probesOk: probeRows.filter(function (r) { return r.ok; }).length,
            unprobed: unprobed,
            registryOk: registry.face === 'ok',
            entryOk: entry.face === 'ok',
            entryFace: entry.face,
            sidePages: sideCovered.slice(),
            sideChainsGiven: chains.map(function (c) { return textOf(c.name); }),
            blockers: probeRows.filter(function (r) { return !r.ok; }).map(function (r) { return r.id; })
                .concat(notListed).concat(missingIds)
                .concat(missingInManifest).concat(missingInRegistry)
        };
        var sections = {
            fourStates: fourStates,
            pages: { face: pageRows.length ? 'ok' : 'absent', rows: pageRows, text: pageRows.length ? '' : '没有逐页模型：不冒充已核。' },
            absence: absence,
            emptyCopy: emptyCopy,
            errorFace: errorFace,
            registry: registry,
            entry: entry
        };
        var lines = [];
        lines.push('登记 ' + summary.pages + ' 页，探测 ' + summary.probes + ' 条，一致 ' + summary.probesOk + ' 条。');
        lines.push('四态：' + (unprobed.length ? ('缺样本 ' + unprobed.join('、')) : '三面都有样本') + '。');
        if (summary.blockers.length) lines.push('阻塞项 ' + summary.blockers.length + ' 个：' + summary.blockers.join('、'));
        return { face: 'ok', reason: '', sections: sections, summary: summary, text: lines.join('\n') };
    }

    var PAGES = {
        Q11: {
            id: 'Q11',
            title: '页面治理',
            plan: 'L29-BA11',
            engine: { global: 'LonShaPageGovernancePage', part: 'buildView', file: 'page-governance-page.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到治理源（不是「全部合规」）。');
                var view = buildView(env.plugin);
                if (view.face === 'absent') return kit.blank('absent', this.title, view.text);
                var sec = view.sections;
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '登记页', value: view.summary.pages },
                        { label: '探测', value: view.summary.probes },
                        { label: '一致', value: view.summary.probesOk },
                        { label: '阻塞项', value: view.summary.blockers.length }
                    ],
                    sections: [
                        { kind: 'table', title: '四态覆盖', columns: [{ key: 'face', label: '面' }, { key: 'samples', label: '样本' }, { key: 'pass', label: '通过' }, { key: 'state', label: '状态' }], rows: sec.fourStates.rows, emptyText: sec.fourStates.text || '没有探测样本。' },
                        { kind: 'table', title: '逐页模型', columns: [{ key: 'id', label: '页' }, { key: 'expect', label: '期望' }, { key: 'actual', label: '实得' }, { key: 'ok', label: '判定' }], rows: sec.pages.rows, emptyText: sec.pages.text || '没有逐页模型。' },
                        { kind: 'table', title: '缺席归因', columns: [{ key: 'id', label: '页' }, { key: 'text', label: '文案' }, { key: 'ok', label: '判定' }], rows: sec.absence.rows, emptyText: sec.absence.text || '没有缺席样本。' },
                        { kind: 'table', title: '空文案', columns: [{ key: 'id', label: '页' }, { key: 'text', label: '文案' }, { key: 'ok', label: '判定' }], rows: sec.emptyCopy.rows, emptyText: sec.emptyCopy.text || '没有空态样本。' },
                        { kind: 'table', title: '错误态', columns: [{ key: 'id', label: '页' }, { key: 'text', label: '文案' }, { key: 'ok', label: '判定' }], rows: sec.errorFace.rows, emptyText: sec.errorFace.text || '没有错误态样本。' },
                        { kind: 'table', title: '页面注册表', columns: [{ key: 'metric', label: '项' }, { key: 'value', label: '值' }], rows: sec.registry.rows, emptyText: sec.registry.text || '没有注册表读数。' },
                        { kind: 'table', title: '入口一致性', columns: [{ key: 'metric', label: '项' }, { key: 'value', label: '值' }], rows: sec.entry.rows, emptyText: sec.entry.text || '没有入口读数。' }
                    ],
                    notes: view.text.split('\n'),
                    actions: [
                        { id: 'save-report', label: '落盘本次治理读数' },
                        { id: 'save-blockers', label: '落盘阻塞项清单（仍标未修）' }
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
                    return Promise.resolve(S.write(plugin, 'Q11', {
                        report: {
                            at: Date.now(),
                            pages: view.summary.pages,
                            probes: view.summary.probes,
                            probesOk: view.summary.probesOk,
                            unprobed: listOf(view.summary.unprobed).slice(),
                            registryOk: view.summary.registryOk,
                            entryOk: view.summary.entryOk,
                            entryFace: view.summary.entryFace,
                            sidePages: listOf(view.summary.sidePages).slice(),
                            sideChainsGiven: listOf(view.summary.sideChainsGiven).slice()
                        }
                    })).then(function (w) {
                        return { ok: !!w.ok, persisted: !!w.persisted, pages: view.summary.pages, write: w };
                    });
                }
                if (actId === 'save-blockers') {
                    var blockers = listOf(view.summary.blockers);
                    if (!blockers.length) return Promise.resolve({ ok: false, persisted: false, reason: 'no-blockers' });
                    return Promise.resolve(S.write(plugin, 'Q11', {
                        blockers: { at: Date.now(), stillOpen: true, count: blockers.length, items: blockers }
                    })).then(function (w) {
                        return { ok: !!w.ok, persisted: !!w.persisted, count: blockers.length, stillOpen: true, write: w };
                    });
                }
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };
    return Object.freeze({ VERSION: VERSION, buildView: buildView, attributed: attributed, PAGES: PAGES });
}));