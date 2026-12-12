/* ============================================================
 * player-ui-a11y.js - [L28-A17/A18] 窄屏降级 + 键盘/aria 可达
 * ------------------------------------------------------------
 * 【为何要有它】
 *   同类项目里，面板基本只在桌面上设计：窄屏一格挤四个 kpi、表格横向溢出，
 *   键盘用户焦点跳不到分页条，屏幕阅读器听到的是一堆没有角色的 div。
 *   本仓 41 个 App 的玩家面更重（1963 行玩家页），不解决这个，等于「只对鼠标用户发布」。
 *
 * 【本模块只出「怎么降」的规划，不碰 DOM 创建】：
 *   1. layoutFor(width)  -> { tier, kpiPerRow, tableMode, tabsMode, notes }
 *        tier: 'wide' (>=960) / 'medium' (>=640) / 'narrow' (<640)
 *        tableMode: 'table'（真表格）/ 'cards'（转卡片列表，不横向滚动）
 *        tabsMode:  'row'（横排）/ 'scroll'（可横滑但保焦点）/ 'stack'（竖排一列）
 *   2. keyboardMap(ids)  -> 分页条键盘契约（Left Right Home End + Enter/Space 激活），含 wrap 开关
 *   3. ariaFor(kind)     -> 每个 UI 部位该带什么 role / aria-*（缺一项都算不可达）
 *   4. auditDom(spec)    -> 对一份「声明式 UI 描述」查可达性缺口，出清单不抛错
 *
 * 【纪律】窄屏不是「隐藏内容」：cards 模式必须**保留每一行**，只换排布；
 *   隐藏等于把信息在小屏上删掉，那是最常见的假降级。
 * ============================================================ */
(function (root, factory) {
    var api = factory();
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (typeof window !== 'undefined') window.LonShaPlayerUiA11y = api;
    if (typeof globalThis !== 'undefined') globalThis.LonShaPlayerUiA11y = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
    'use strict';

    var VERSION = '1.0.0';
    var WIDE_MIN = 960;
    var MEDIUM_MIN = 640;

    function isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
    function asList(v) { return Array.isArray(v) ? v : []; }
    function asText(v) { return v === null || v === undefined ? '' : String(v); }

    /**
     * layoutFor(width) -> { face, tier, kpiPerRow, tableMode, tabsMode, minTapPx, notes }
     *   face: 'ok' 有宽度读数 / 'absent' 宽度没给或不是正数（不猜成桌宽）
     */
    function layoutFor(width) {
        var w = Number(width);
        if (!isFinite(w) || w <= 0) {
            return { face: 'absent', tier: 'unknown', kpiPerRow: null, tableMode: 'table', tabsMode: 'row', minTapPx: null, notes: ['未拿到视口宽度：不猜桌面/窄屏，按不可判定处理'] };
        }
        if (w >= WIDE_MIN) {
            return { face: 'ok', tier: 'wide', kpiPerRow: 4, tableMode: 'table', tabsMode: 'row', minTapPx: 32, notes: [] };
        }
        if (w >= MEDIUM_MIN) {
            return { face: 'ok', tier: 'medium', kpiPerRow: 3, tableMode: 'table', tabsMode: 'scroll', minTapPx: 40, notes: ['中屏：表格保留但缩字号，分页条可横滑'] };
        }
        return { face: 'ok', tier: 'narrow', kpiPerRow: 2, tableMode: 'cards', tabsMode: 'scroll', minTapPx: 44, notes: ['窄屏：表格转卡片（保留全部行），点击区不小于 44px'] };
    }

    /**
     * keyboardMap(count, opts) -> { face, keys:[{key, action}], wrap, order }
     *   分页条键盘契约：Left Right 移动焦点、Home/End 首末、Enter/Space 激活当前项。
     */
    function keyboardMap(count, opts) {
        var n = Number(count);
        if (!isFinite(n) || n <= 0) return { face: 'empty', keys: [], wrap: false, order: [] };
        var o = isObj(opts) ? opts : {};
        var wrap = o.wrap === true;
        var order = [];
        for (var i = 0; i < n; i += 1) order.push(i);
        return {
            face: 'ok',
            keys: [
                { key: 'ArrowLeft', action: 'focus-prev' },
                { key: 'ArrowRight', action: 'focus-next' },
                { key: 'Home', action: 'focus-first' },
                { key: 'End', action: 'focus-last' },
                { key: 'Enter', action: 'activate' },
                { key: ' ', action: 'activate' }
            ],
            wrap: wrap,
            order: order,
            arrowSemantics: o.vertical === true ? 'Up/Down' : 'Left/Right'
        };
    }

    /** 步进：给定当前序号与按键，返回下一个序号（不越界就不动；wrap 时循环）。 */
    function step(index, count, key, opts) {
        var n = Number(count) || 0;
        var i = Number(index) || 0;
        if (n <= 0) return null;
        var o = isObj(opts) ? opts : {};
        var wrap = o.wrap === true;
        var prevKey = o.vertical === true ? 'ArrowUp' : 'ArrowLeft';
        var nextKey = o.vertical === true ? 'ArrowDown' : 'ArrowRight';
        var v = i;
        if (key === prevKey) v = i - 1;
        else if (key === nextKey) v = i + 1;
        else if (key === 'Home') v = 0;
        else if (key === 'End') v = n - 1;
        else return i;
        if (v < 0) return wrap ? n - 1 : 0;
        if (v >= n) return wrap ? 0 : n - 1;
        return v;
    }

    /**
     * ariaFor(kind) -> { role, attrs }（认不出的 kind 返回 role='' 并标 unknown）
     */
    function ariaFor(kind) {
        var k = asText(kind);
        var table = {
            tabs: { role: 'tablist', attrs: ['aria-label'] },
            tab: { role: 'tab', attrs: ['aria-selected', 'aria-controls', 'tabindex'] },
            panel: { role: 'tabpanel', attrs: ['aria-labelledby', 'tabindex'] },
            table: { role: 'table', attrs: ['aria-label', 'aria-rowcount'] },
            row: { role: 'row', attrs: [] },
            cell: { role: 'cell', attrs: [] },
            button: { role: 'button', attrs: ['aria-pressed'] },
            status: { role: 'status', attrs: ['aria-live'] },
            dialog: { role: 'dialog', attrs: ['aria-modal', 'aria-labelledby'] }
        };
        if (Object.prototype.hasOwnProperty.call(table, k)) {
            return { face: 'ok', kind: k, role: table[k].role, attrs: table[k].attrs.slice() };
        }
        return { face: 'unknown', kind: k, role: '', attrs: [] };
    }

    /**
     * auditDom(spec) -> { face, gaps:[{ node, kind, why }] }
     *   spec = { nodes: [{ kind, id, role?, attrs?, label?, selected?, controls? }] }
     *   只查「按 ariaFor 该有却没有」的项，不做价值判断。
     */
    function auditDom(spec) {
        var s = isObj(spec) ? spec : {};
        var nodes = asList(s.nodes).filter(isObj);
        if (!nodes.length) return { face: 'empty', gaps: [] };
        var gaps = [];
        nodes.forEach(function (n) {
            var want = ariaFor(n.kind);
            var id = asText(n.id) || ('#' + asText(n.kind));
            if (want.face === 'unknown') { gaps.push({ node: id, kind: asText(n.kind), why: 'kind 未登记 aria 契约' }); return; }
            if (asText(n.role) !== want.role) gaps.push({ node: id, kind: asText(n.kind), why: 'role 应为 ' + want.role + '，实际 ' + (asText(n.role) || '(空)') });
            var have = {};
            asList(n.attrs).forEach(function (a) { have[asText(a)] = 1; });
            want.attrs.forEach(function (a) {
                if (have[a]) return;
                /* tabindex 对 tab/tabpanel 只要求「有一个」（选中项 0，其余 -1），这里只查有没有 */
                gaps.push({ node: id, kind: asText(n.kind), why: '缺 ' + a });
            });
            if (asText(n.kind) === 'tab' && n.selected === true && asText(n.attrs && n.attrs.tabindex) !== '0' && !asList(n.attrs).some(function (a) { return asText(a).indexOf('tabindex="0"') === 0; })) {
                gaps.push({ node: id, kind: 'tab', why: '选中 tab 应 tabindex="0"' });
            }
        });
        return { face: gaps.length ? 'gaps' : 'ok', gaps: gaps };
    }

    // 读真实 DOM 的属性，而不是把 ariaFor 的要求复制成一份通过报告。
    function wireTabs(list, panel, onSelect, label) {
        const tabs = Array.from(list.querySelectorAll('[data-player-page]'));
        const set = (el, name, v) => el.setAttribute(name, String(v));
        let current = -1;
        set(list, 'role', ariaFor('tabs').role);
        set(list, 'aria-label', label);
        set(list, 'aria-orientation', 'vertical');
        set(panel, 'role', ariaFor('panel').role);
        set(panel, 'tabindex', 0);
        panel.id = 'lonsha-player-panel';
        function select(i) {
            if (!tabs[i]) return;
            current = i;
            tabs.forEach((tab, j) => {
                set(tab, 'tabindex', i === j ? 0 : -1);
                set(tab, 'aria-selected', i === j);
                tab.classList.toggle('active', i === j);
            });
            set(panel, 'aria-labelledby', tabs[i].id);
            onSelect(tabs[i].dataset.playerPage);
        }
        tabs.forEach((tab, i) => {
            tab.id = 'lonsha-player-tab-' + i;
            set(tab, 'role', ariaFor('tab').role);
            set(tab, 'aria-controls', panel.id);
            tab.addEventListener('click', () => select(i));
            tab.addEventListener('keydown', e => {
                if (e.altKey || e.metaKey || e.ctrlKey) return;
                if (!['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(e.key)) return;
                e.preventDefault();
                const next = step(i, tabs.length, e.key, { vertical: true, wrap: true });
                tabs[next].focus();
                select(next);
            });
        });
        function snapshot() {
            const nodes = [list, ...tabs, panel].map((el, i) => {
                const attrs = el.getAttributeNames();
                if (el.hasAttribute('tabindex')) attrs.push('tabindex="' + el.getAttribute('tabindex') + '"');
                return { kind: i === 0 ? 'tabs' : el === panel ? 'panel' : 'tab', id: el.id,
                    role: el.getAttribute('role'), attrs, selected: el.getAttribute('aria-selected') === 'true' };
            });
            return { nodes };
        }
        return { select, snapshot, current: () => current };
    }

    function uiA11ySelfCheck() {
        var bad = [];
        if (layoutFor(1200).tier !== 'wide') bad.push('1200 应为 wide');
        if (layoutFor(800).tier !== 'medium') bad.push('800 应为 medium');
        var nar = layoutFor(360);
        if (nar.tier !== 'narrow' || nar.tableMode !== 'cards') bad.push('360 应转 cards');
        if (nar.minTapPx !== 44) bad.push('窄屏点击区应 44px');
        if (layoutFor(null).face !== 'absent') bad.push('未给宽度应判 absent（不猜桌宽）');
        var km = keyboardMap(3);
        if (km.face !== 'ok' || km.keys.length < 6) bad.push('键盘映射缺键');
        if (step(0, 3, 'ArrowLeft') !== 0) bad.push('不 wrap 时左越界应停 0');
        if (step(0, 3, 'ArrowLeft', { wrap: true }) !== 2) bad.push('wrap 时左越界应到末项');
        if (step(1, 3, 'End') !== 2) bad.push('End 应到末项');
        if (step(2, 3, 'Enter') !== 2) bad.push('Enter 不移动焦点');
        if (ariaFor('tabs').role !== 'tablist') bad.push('tabs 应为 tablist');
        if (ariaFor('xxx').face !== 'unknown') bad.push('未知 kind 应判 unknown');
        var ok = auditDom({ nodes: [{ kind: 'tabs', id: 't', role: 'tablist', attrs: ['aria-label'] }] });
        if (ok.face !== 'ok') bad.push('合规节点不应报缺口：' + JSON.stringify(ok.gaps));
        var bad2 = auditDom({ nodes: [{ kind: 'tab', id: 't1', role: 'tab', attrs: ['aria-selected'] }] });
        if (bad2.face !== 'gaps') bad.push('缺 aria-controls 应报缺口');
        if (auditDom({ nodes: [] }).face !== 'empty') bad.push('空描述应判 empty');
        return { ok: bad.length === 0, bad: bad };
    }

    return {
        VERSION: VERSION, wireTabs: wireTabs,
        WIDE_MIN: WIDE_MIN, MEDIUM_MIN: MEDIUM_MIN,
        layoutFor: layoutFor, keyboardMap: keyboardMap, step: step,
        ariaFor: ariaFor, auditDom: auditDom,
        uiA11ySelfCheck: uiA11ySelfCheck
    };
});
