/* ============================================================
 * accessibility-page.js - [L29-BA10] 无障碍（六件成对）
 * ------------------------------------------------------------
 * 六件：窄屏三档 / 键盘路径 / aria 标注 / 焦点顺序 /
 *       对比度 / 44px 点击区。
 *
 * 判据来源（复用既有内核，不自造阈值）：
 *   · 窄屏三档与最小点击区 —— player-ui-a11y.layoutFor：
 *     wide 32px / medium 40px / narrow 44px，宽度缺失判 absent；
 *   · 键盘路径 —— keyboardMap + step（越界停/回绕两种口径）；
 *     覆盖漏洞用 memory-center.keyboardCoverage 读真实 HTML；
 *   · aria —— player-ui-a11y.auditDom 逐节点比对期望 role/attrs；
 *   · 焦点归还 —— memory-center.focusReturnFace（restored /
 *     previous-removed / not-focusable / focus-threw / focus-refused）；
 *   · 对比度 —— memory-center.themeFace：两套主题逐对，阈值
 *     CONTRAST_TEXT_MIN=4.5 / CONTRAST_UI_MIN=3。
 *
 * 纪律：没给宽度、没给焦点报告、没给 HTML 都判 absent 并说清
 *   「判不了」，绝不默认通过。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaAccessibilityPage = factory();
}(typeof window !== 'undefined' ? window : globalThis, function () {
    var VERSION = '1.0.0';

    function objOf(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v === null || v === undefined ? '' : String(v); }
    function numOf(v) { if (v === null || v === undefined || v === '') return null; var n = Number(v); return isFinite(n) ? n : null; }
    function a11yOf() {
        if (typeof window !== 'undefined' && window.LonShaPlayerUiA11y) return window.LonShaPlayerUiA11y;
        if (typeof globalThis !== 'undefined' && globalThis.LonShaPlayerUiA11y) return globalThis.LonShaPlayerUiA11y;
        return null;
    }
    function centerOf() {
        if (typeof window !== 'undefined' && window.LonShaMemoryCenter) return window.LonShaMemoryCenter;
        if (typeof globalThis !== 'undefined' && globalThis.LonShaMemoryCenter) return globalThis.LonShaMemoryCenter;
        return null;
    }
    function storeOf() {
        if (typeof window !== 'undefined' && window.LonShaPlayerFacesStore) return window.LonShaPlayerFacesStore;
        if (typeof globalThis !== 'undefined' && globalThis.LonShaPlayerFacesStore) return globalThis.LonShaPlayerFacesStore;
        return null;
    }
    function sourceOf(plugin) {
        if (!plugin) return null;
        if (plugin.engine && objOf(plugin.engine.accessibilityAudit)) return plugin.engine.accessibilityAudit;
        if (objOf(plugin.accessibilityAudit)) return plugin.accessibilityAudit;
        return null;
    }

    function buildView(plugin) {
        var src = sourceOf(plugin);
        if (!src) return { face: 'absent', reason: 'source-absent', text: '宿主没有给无障碍源：无障碍审计不在装载面（不是「全都达标」）。', sections: {}, summary: null };
        var A = a11yOf();
        if (!A || typeof A.layoutFor !== 'function') return { face: 'absent', reason: 'a11y-kernel-absent', text: 'player-ui-a11y.js 没进装载面：无障碍审计不可用。', sections: {}, summary: null };

        /* 1) 窄屏三档 */
        var width = numOf(src.width);
        var layout = A.layoutFor(width);
        var tiers = {
            face: layout.face === 'ok' ? 'ok' : 'absent',
            rows: [
                { metric: '视口宽度', value: width === null ? '未给' : width },
                { metric: '档位', value: layout.tier },
                { metric: '每行 KPI', value: layout.kpiPerRow === null ? '未定' : layout.kpiPerRow },
                { metric: '表格', value: layout.tableMode },
                { metric: '分页', value: layout.tabsMode },
                { metric: '最小点击区', value: layout.minTapPx === null ? '未定' : (layout.minTapPx + 'px') }
            ],
            notes: listOf(layout.notes),
            text: layout.face === 'ok' ? '' : '未拿到视口宽度：不猜桌面/窄屏。'
        };

        /* 2) 键盘路径 */
        var count = numOf(src.itemCount);
        var keyboard = { face: 'absent', rows: [], holes: [], text: '没有给可聚焦项数：键盘路径判不了。' };
        if (count !== null && typeof A.keyboardMap === 'function') {
            var km = A.keyboardMap(count, { wrap: src.wrap === true });
            var keys = listOf(km.keys);
            var walk = [
                { case: '首项左移', got: A.step(0, count, 'ArrowLeft'), want: 0 },
                { case: '末项右移', got: A.step(count - 1, count, 'ArrowRight'), want: count - 1 },
                { case: 'Home', got: A.step(Math.floor(count / 2), count, 'Home'), want: 0 },
                { case: 'End', got: A.step(0, count, 'End'), want: count - 1 }
            ];
            if (src.wrap === true) {
                walk[0] = { case: '首项左移（回绕）', got: A.step(0, count, 'ArrowLeft', { wrap: true }), want: count - 1 };
                walk[1] = { case: '末项右移（回绕）', got: A.step(count - 1, count, 'ArrowRight', { wrap: true }), want: 0 };
            }
            var rows = walk.map(function (w) {
                return { case: w.case, got: w.got, want: w.want, ok: w.got === w.want ? '一致' : '不一致' };
            });
            var C = centerOf();
            var cov = (C && typeof C.keyboardCoverage === 'function' && textOf(src.html)) ? C.keyboardCoverage(textOf(src.html)) : null;
            var holes = cov ? listOf(cov.holes) : [];
            keyboard = {
                face: rows.every(function (r) { return r.ok === '一致'; }) ? (holes.length ? 'partial' : 'ok') : 'error',
                rows: rows,
                keys: keys,
                holes: holes,
                coverage: cov ? { activatable: cov.activatable, reachable: cov.reachable, inert: cov.inert, note: textOf(cov.note) } : null,
                text: !rows.length ? '没有可走的键位。' : (holes.length ? ('有 ' + holes.length + ' 个可点元素不在键盘序里。') : '')
            };
        }

        /* 3) aria 标注 */
        var nodes = listOf(src.nodes);
        var aria = { face: 'absent', rows: [], text: '没有给节点清单：aria 标注判不了。' };
        if (nodes.length && typeof A.auditDom === 'function') {
            var audit = A.auditDom({ nodes: nodes });
            var gaps = listOf(audit.gaps);
            aria = {
                face: gaps.length ? 'error' : 'ok',
                rows: nodes.map(function (n) {
                    var want = (typeof A.ariaFor === 'function') ? A.ariaFor(textOf(n && n.kind)) : { face: 'unknown', role: '', attrs: [] };
                    var mine = gaps.filter(function (g) { return textOf(g && g.id) === textOf(n && n.id); });
                    return {
                        id: textOf(n && n.id) || '(未命名)',
                        kind: textOf(n && n.kind),
                        role: textOf(want.role) || '未知',
                        attrs: listOf(want.attrs).join(' '),
                        ok: mine.length ? ('缺 ' + mine.map(function (g) { return textOf(g && g.why) || textOf(g && g.missing); }).join(' ')) : '齐'
                    };
                }),
                text: gaps.length ? ('有 ' + gaps.length + ' 处 aria 缺口。') : ''
            };
        }

        /* 4) 焦点顺序 / 归还 */
        var C2 = centerOf();
        var focus = { face: 'absent', rows: [], text: '没有焦点归还报告：判不了（不冒充已归还）。' };
        if (objOf(src.focusReport) && C2 && typeof C2.focusReturnFace === 'function') {
            var fr = C2.focusReturnFace(src.focusReport);
            focus = {
                face: fr.ok ? 'ok' : 'error',
                rows: [
                    { metric: '入口', value: textOf(fr.who) || '未记名' },
                    { metric: '结论', value: textOf(fr.reason) },
                    { metric: '已归还', value: fr.restored ? '是' : '否' },
                    { metric: '丢失', value: fr.lost ? '是' : '否' }
                ],
                text: textOf(fr.note)
            };
        }
        var order = listOf(src.focusOrder).map(textOf);
        var orderSection = {
            face: order.length ? 'ok' : 'empty',
            rows: order.map(function (id, i) { return { index: i + 1, id: id }; }),
            text: order.length ? '' : '没有给焦点顺序：不猜 Tab 序。'
        };

        /* 5) 对比度（两套主题逐对） */
        var contrast = { face: 'absent', rows: [], text: '对比度内核（memory-center.themeFace）不在装载面。' };
        if (C2 && typeof C2.themeFace === 'function') {
            var tf = C2.themeFace(objOf(src.contrastOptions) ? src.contrastOptions : {});
            var rows2 = [];
            [['浅色', tf.light], ['深色', tf.dark]].forEach(function (pair) {
                var label = pair[0], face = pair[1] || {};
                if (face.worst) {
                    rows2.push({ scheme: label, total: face.total, worst: textOf(face.worst.ratio), min: numOf(face.min) === null ? '未定' : face.min, ok: face.ok ? '达标' : '不达标' });
                } else {
                    rows2.push({ scheme: label, total: 0, worst: '无', min: numOf(face.min) === null ? '未定' : face.min, ok: textOf(face.reason) || '判不了' });
                }
            });
            contrast = {
                face: tf.ok ? 'ok' : 'error',
                rows: rows2,
                text: textOf(tf.note)
            };
        }

        /* 6) 44px 点击区 */
        var minTap = numOf(layout.minTapPx);
        var targets = listOf(src.targets);
        var tap = { face: 'absent', rows: [], text: '没有给点击区读数：判不了。' };
        if (targets.length && minTap !== null) {
            var bad = [];
            var rows3 = targets.map(function (t) {
                var px = numOf(t && t.px);
                var ok = px !== null && px >= minTap;
                if (!ok) bad.push(textOf(t && t.id) || '(未命名)');
                return {
                    id: textOf(t && t.id) || '(未命名)',
                    px: px === null ? '未量' : (px + 'px'),
                    min: minTap + 'px',
                    ok: ok ? '达标' : (px === null ? '未量' : '偏小')
                };
            });
            tap = {
                face: bad.length ? 'error' : 'ok',
                rows: rows3,
                text: bad.length ? ('有 ' + bad.length + ' 个点击区小于 ' + minTap + 'px：' + bad.join('、')) : ''
            };
        }

        var summary = {
            tier: layout.tier,
            minTapPx: minTap,
            keyboardOk: keyboard.face === 'ok',
            ariaGaps: aria.face === 'error' ? listOf(aria.rows).filter(function (r) { return r.ok !== '齐'; }).length : 0,
            contrastOk: contrast.face === 'ok',
            tapBad: tap.face === 'error' ? listOf(tap.rows).filter(function (r) { return r.ok === '偏小'; }).length : 0,
            focusOk: focus.face === 'ok',
            widthKnown: width !== null
        };
        var sections = { tiers: tiers, keyboard: keyboard, aria: aria, focus: focus, order: orderSection, contrast: contrast, tap: tap };
        var lines = [];
        lines.push('档位 ' + summary.tier + '，最小点击区 ' + (minTap === null ? '未定' : (minTap + 'px')) + '。');
        lines.push('aria 缺口 ' + summary.ariaGaps + '，点击区偏小 ' + summary.tapBad + '，对比度 ' + (summary.contrastOk ? '达标' : '未达标') + '。');
        if (!summary.widthKnown) lines.push('视口宽度未给：三档与点击区阈值都判不了。');
        return { face: 'ok', reason: '', sections: sections, summary: summary, text: lines.join('\n') };
    }

    var PAGES = {
        Q10: {
            id: 'Q10',
            title: '无障碍',
            plan: 'L29-BA10',
            engine: { global: 'LonShaAccessibilityPage', part: 'buildView', file: 'accessibility-page.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到无障碍源（不是「全都达标」）。');
                var view = buildView(env.plugin);
                if (view.face === 'absent') return kit.blank('absent', this.title, view.text);
                var sec = view.sections;
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '档位', value: view.summary.tier },
                        { label: '点击区', value: view.summary.minTapPx === null ? '未定' : (view.summary.minTapPx + 'px') },
                        { label: 'aria 缺口', value: view.summary.ariaGaps },
                        { label: '偏小点击区', value: view.summary.tapBad },
                        { label: '对比度', value: view.summary.contrastOk ? '达标' : '未达标' }
                    ],
                    sections: [
                        { kind: 'table', title: '窄屏三档', columns: [{ key: 'metric', label: '项' }, { key: 'value', label: '值' }], rows: sec.tiers.rows, emptyText: sec.tiers.text || '没有视口读数。' },
                        { kind: 'table', title: '键盘路径', columns: [{ key: 'case', label: '用例' }, { key: 'got', label: '实得' }, { key: 'want', label: '应为' }, { key: 'ok', label: '判定' }], rows: sec.keyboard.rows, emptyText: sec.keyboard.text || '没有可走的键位。' },
                        { kind: 'table', title: 'aria 标注', columns: [{ key: 'id', label: '节点' }, { key: 'kind', label: '类型' }, { key: 'role', label: 'role' }, { key: 'attrs', label: 'attrs' }, { key: 'ok', label: '判定' }], rows: sec.aria.rows, emptyText: sec.aria.text || '没有节点清单。' },
                        { kind: 'table', title: '焦点归还', columns: [{ key: 'metric', label: '项' }, { key: 'value', label: '值' }], rows: sec.focus.rows, emptyText: sec.focus.text || '没有焦点报告。' },
                        { kind: 'table', title: '焦点顺序', columns: [{ key: 'index', label: '序' }, { key: 'id', label: '节点' }], rows: sec.order.rows, emptyText: sec.order.text || '没有焦点顺序。' },
                        { kind: 'table', title: '对比度', columns: [{ key: 'scheme', label: '主题' }, { key: 'total', label: '对数' }, { key: 'worst', label: '最低比' }, { key: 'min', label: '下限' }, { key: 'ok', label: '判定' }], rows: sec.contrast.rows, emptyText: sec.contrast.text || '没有对比度读数。' },
                        { kind: 'table', title: '点击区', columns: [{ key: 'id', label: '目标' }, { key: 'px', label: '实测' }, { key: 'min', label: '下限' }, { key: 'ok', label: '判定' }], rows: sec.tap.rows, emptyText: sec.tap.text || '没有点击区读数。' }
                    ],
                    notes: view.text.split('\n').concat(listOf(sec.tiers.notes)),
                    actions: [
                        { id: 'save-audit', label: '落盘本次无障碍读数' },
                        { id: 'save-gaps', label: '落盘待修缺口清单（仍标未修）' }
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
                if (actId === 'save-audit') {
                    return Promise.resolve(S.write(plugin, 'Q10', {
                        audit: {
                            at: Date.now(),
                            tier: view.summary.tier,
                            minTapPx: view.summary.minTapPx,
                            ariaGaps: view.summary.ariaGaps,
                            tapBad: view.summary.tapBad,
                            contrastOk: view.summary.contrastOk,
                            focusOk: view.summary.focusOk
                        }
                    })).then(function (w) {
                        return { ok: !!w.ok, persisted: !!w.persisted, tier: view.summary.tier, write: w };
                    });
                }
                if (actId === 'save-gaps') {
                    var gaps = [];
                    listOf(view.sections.aria.rows).forEach(function (r) { if (r.ok !== '齐') gaps.push({ kind: 'aria', id: r.id, why: r.ok }); });
                    listOf(view.sections.tap.rows).forEach(function (r) { if (r.ok === '偏小') gaps.push({ kind: 'tap', id: r.id, why: r.px + ' < ' + r.min }); });
                    listOf(view.sections.keyboard.holes).forEach(function (h) { gaps.push({ kind: 'keyboard', id: textOf(h && h.id) || textOf(h), why: textOf(h && h.note) }); });
                    if (!gaps.length) return Promise.resolve({ ok: false, persisted: false, reason: 'no-gaps' });
                    return Promise.resolve(S.write(plugin, 'Q10', {
                        gaps: { at: Date.now(), stillOpen: true, count: gaps.length, items: gaps }
                    })).then(function (w) {
                        return { ok: !!w.ok, persisted: !!w.persisted, count: gaps.length, stillOpen: true, write: w };
                    });
                }
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };
    return Object.freeze({ VERSION: VERSION, buildView: buildView, PAGES: PAGES });
}));