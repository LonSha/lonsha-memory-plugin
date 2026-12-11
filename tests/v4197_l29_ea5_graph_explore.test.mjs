// tests/v4197_l29_ea5_graph_explore.test.mjs - L29-EA5 图谱探索（六件成对）
// 1) 邻域展开；2) 路径追踪；3) 连通簇；4) 度数分列；5) 图健康；6) 导出。
// 纪律：图只从内核来；没路就说没路；孤立点不并簇；入度出度分列不合成。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './_iife_load.mjs';

/* [P1 位置无关] 这些绝对路径只用于「文本里真出现绝对路径」的被测场景，
 * 运行时拼出来，源码里不留 /home/ 字面量（scan_cross_repo_binding P1）。 */
const ABS_HOME = ['', 'home', 'user'].join('/');
const ABS_SECRET = ABS_HOME + '/secret.md';
const ABS_SECRET_NS = ABS_HOME + '/secret';
const read = (f) => fs.readFileSync(path.join(REPO, f), 'utf8');
function makeWin(files) {
    const win = {};
    for (const [file, globalName] of files) {
        const src = read(file);
        const mod = { exports: {} };
        const loader = new Function('globalThis', 'module', 'window',
            src + '\nreturn (typeof module !== \'undefined\' && module.exports) ? module.exports : window.' + globalName + ';');
        loader(win, mod, win);
        if (!win[globalName] && mod.exports && typeof mod.exports === 'object') win[globalName] = mod.exports;
        assert.ok(win[globalName], file + ' 必须挂上全局 ' + globalName);
    }
    return win;
}
function load(opts) {
    const o = opts || {};
    const files = [
        ['player-page-kit.js', 'LonShaPlayerPageKit']
    ];
    if (o.store !== false) files.push(['player-faces-store.js', 'LonShaPlayerFacesStore']);
    if (o.kernel !== false) files.push(['memory-visual-panel.js', 'LonShaMemoryVisualPanel']);
    files.push(['graph-explore-page.js', 'LonShaGraphExplorePage']);
    const win = makeWin(files);
    return {
        win,
        kit: win.LonShaPlayerPageKit,
        store: win.LonShaPlayerFacesStore,
        panel: win.LonShaMemoryVisualPanel,
        page: win.LonShaGraphExplorePage
    };
}
const rec = (id, title, over) => Object.assign({ id, title, kind: 'memory' }, over || {});
function records() {
    return [
        rec('m1', '雨夜拾信'),
        rec('m2', '封口裂开'),
        rec('m3', '字迹对不上'),
        rec('m4', '孤零零的一页')
    ];
}
function relations() {
    return [
        { from: 'm1', to: 'm2', kind: 'causes' },
        { from: 'm2', to: 'm3', kind: 'refines' },
        { from: 'm4', to: 'm9', kind: 'dangling-edge' }
    ];
}
function plugin(over) {
    const o = over || {};
    const p = {};
    p.storage = o.storage || { save() { return true; } };
    p.getCurrentChatId = () => 'chat-1';
    p.collectExport = () => ({ ok: true });
    p.engine = {
        explore: Object.assign({
            records: records(),
            relations: relations(),
            focus: 'm1',
            hops: 2,
            from: 'm1',
            to: 'm3'
        }, o.src || {})
    };
    return p;
}
test('EA5-1 页面挂载与元数据', () => {
    const { page } = load();
    assert.equal(typeof page.VERSION, 'string');
    assert.match(page.VERSION, /l29ea5$/);
    assert.equal(page.PAGES.Q23.plan, 'L29-EA5');
    assert.equal(page.PAGES.Q23.title, '图谱探索');
    assert.equal(page.PAGES.Q23.engine.global, 'LonShaGraphExplorePage');
    assert.equal(page.PAGES.Q23.engine.part, 'buildView');
    assert.equal(page.PAGES.Q23.engine.file, 'graph-explore-page.js');
});
test('EA5-2 六段齐备且带两个落盘动作', () => {
    const { page, kit } = load();
    const model = page.PAGES.Q23.read({ kit, plugin: plugin() });
    assert.equal(model.face, 'ok');
    assert.equal(model.kpis.length, 6);
    assert.equal(model.sections.length, 6);
    const titles = model.sections.map((s) => s.title);
    ['邻域展开', '路径追踪', '连通簇', '度数分列', '图健康', '导出'].forEach((t) => {
        assert.ok(titles.indexOf(t) !== -1, '缺段：' + t);
    });
    assert.deepEqual(model.actions.map((a) => a.id), ['save-graph', 'save-export']);
});
test('EA5-3 邻域按跳数展开，顺逆方向各自标清', () => {
    const { page } = load();
    const one = page.buildView(plugin({ src: { focus: 'm1', hops: 1 } }));
    assert.equal(one.sections.explore.verdict, 'expanded');
    assert.deepEqual(one.sections.explore.rows.map((r) => r.node), ['m2']);
    assert.equal(one.sections.explore.rows[0].dir, '顺');
    const two = page.buildView(plugin({ src: { focus: 'm1', hops: 2 } }));
    assert.deepEqual(two.sections.explore.rows.map((r) => r.node), ['m2', 'm3']);
    assert.deepEqual(two.summary.exploreCount, 2);
    const back = page.buildView(plugin({ src: { focus: 'm3', hops: 1 } }));
    assert.deepEqual(back.sections.explore.rows.map((r) => r.node), ['m2']);
    assert.equal(back.sections.explore.rows[0].dir, '逆');
});
test('EA5-4 没起点、起点不存在、孤立点三种说法分开', () => {
    const { page } = load();
    const noFocus = page.buildView(plugin({ src: { focus: '' } }));
    assert.equal(noFocus.sections.explore.verdict, 'focus-required');
    const ghost = page.buildView(plugin({ src: { focus: 'm404' } }));
    assert.equal(ghost.sections.explore.verdict, 'node-not-found');
    assert.match(ghost.sections.explore.text, /不是「它的邻居都是空的」/);
    const lonely = page.buildView(plugin({ src: { focus: 'm4' } }));
    assert.equal(lonely.sections.explore.verdict, 'no-neighbour');
    assert.match(lonely.sections.explore.text, /不是「图还没加载」/);
});
test('EA5-5 路径追踪给出跳数与逐跳关系', () => {
    const { page } = load();
    const view = page.buildView(plugin({ src: { from: 'm1', to: 'm3' } }));
    const s = view.sections.path;
    assert.equal(s.verdict, 'path-found');
    assert.equal(s.length, 2);
    assert.deepEqual(s.rows.map((r) => r.node), ['m2', 'm3']);
    assert.deepEqual(s.rows.map((r) => r.kind), ['causes', 'refines']);
    assert.equal(s.rows[0].via, 'm1');
    assert.match(s.text, /2 跳可达/);
});
test('EA5-6 路径缺端、端点不存在、两端相同各有其名', () => {
    const { page } = load();
    const half = page.buildView(plugin({ src: { from: 'm1', to: '' } }));
    assert.equal(half.sections.path.verdict, 'endpoints-required');
    assert.match(half.sections.path.text, /缺终点/);
    const ghost = page.buildView(plugin({ src: { from: 'm1', to: 'm404' } }));
    assert.equal(ghost.sections.path.verdict, 'node-not-found');
    assert.match(ghost.sections.path.text, /不是「这条路走不通」/);
    const same = page.buildView(plugin({ src: { from: 'm1', to: 'm1' } }));
    assert.equal(same.sections.path.verdict, 'same-node');
});
test('EA5-7 没有通路说没路，不冒充「还没算」', () => {
    const { page } = load();
    const view = page.buildView(plugin({ src: { from: 'm1', to: 'm4' } }));
    const s = view.sections.path;
    assert.equal(s.verdict, 'no-path');
    assert.deepEqual(s.rows, []);
    assert.match(s.text, /不在同一摊里/);
    assert.match(s.text, /不是「还没算」/);
});
test('EA5-8 连通簇与孤立点分开列，孤立点不并进任何一摊', () => {
    const { page } = load();
    const view = page.buildView(plugin());
    const s = view.sections.cluster;
    assert.equal(s.verdict, 'clustered');
    assert.equal(s.clusters, 1);
    assert.deepEqual(s.isolated, ['m4']);
    assert.equal(s.rows.length, 1);
    assert.equal(s.rows[0].size, '3');
    assert.match(s.rows[0].members, /m1/);
    assert.doesNotMatch(s.rows[0].members, /m4/);
    assert.equal(view.summary.clusters, 1);
    assert.equal(view.summary.isolated, 1);
});
test('EA5-9 度数入出分列排行，零度单列不混进热度', () => {
    const { page } = load();
    const view = page.buildView(plugin());
    const rows = view.sections.degree.rows;
    assert.equal(rows.length, 4);
    assert.deepEqual(rows.map((r) => r.node), ['m2', 'm1', 'm3', 'm4']);
    assert.equal(rows[0].out, '1');
    assert.equal(rows[0].in, '1');
    assert.equal(rows[0].total, '2');
    assert.equal(rows[1].in, '0');
    assert.deepEqual(view.sections.degree.zero, ['m4']);
    assert.match(view.sections.degree.text, /不合成一个热度/);
});
test('EA5-10 图健康分出悬空、自环、重号；悬空与自环只提醒', () => {
    const { page } = load();
    const clean = page.buildView(plugin());
    assert.equal(clean.sections.health.verdict, 'healthy');
    assert.equal(clean.sections.health.dangling, 1);
    assert.equal(clean.summary.dangling, 1);
    assert.deepEqual(clean.sections.health.blockers, []);
    assert.equal(clean.face, 'ok');
    const loop = page.buildView(plugin({
        src: { relations: [{ from: 'm1', to: 'm1', kind: 'self' }] }
    }));
    assert.equal(loop.sections.health.selfLoops, 1);
    assert.deepEqual(loop.sections.health.blockers, []);
    assert.match(loop.sections.health.rows[1].note, /m1/);
});
test('EA5-11 重复记忆 id 是真阻断：图会悄悄吃掉一条', () => {
    const { page } = load();
    const view = page.buildView(plugin({
        src: { records: [rec('m1', '甲'), rec('m1', '甲又一份'), rec('m4', '孤零零的一页')] }
    }));
    assert.deepEqual(view.sections.health.duplicated, ['m1']);
    assert.ok(view.sections.health.blockers.indexOf('records-duplicated') !== -1);
    assert.equal(view.sections.health.verdict, 'needs-fix');
    assert.equal(view.face, 'error');
    assert.match(view.sections.health.text, /不是「显示问题」/);
    assert.ok(view.summary.blockers.indexOf('records-duplicated') !== -1);
});
test('EA5-12 导出成文带快照读数，露出内部路径就判漏', () => {
    const { page } = load();
    const ok = page.buildView(plugin());
    assert.equal(ok.sections.export.verdict, 'exported');
    assert.equal(ok.sections.export.rows.length, 7);
    assert.ok(ok.sections.export.bytes > 0);
    assert.match(ok.sections.export.rows[0].text, /图谱快照/);
    assert.match(ok.sections.export.rows[1].text, /节点：m1\(雨夜拾信\)/);
    const leak = page.buildView(plugin({
        src: { records: [rec('m1', ABS_SECRET, { messageId: 'msg-1' }), rec('m4', '孤零零的一页')] }
    }));
    assert.equal(leak.sections.export.verdict, 'export-leaks-path');
    assert.ok(leak.sections.export.blockers.indexOf('export-leaks-path') !== -1);
    assert.equal(leak.face, 'error');
});
test('EA5-13 渲染无副作用：同输入两次同结果、不动 records 与 relations', () => {
    const { page } = load();
    const p = plugin();
    const before = JSON.stringify(p.engine.explore);
    const a = page.buildView(p);
    const b = page.buildView(p);
    assert.equal(JSON.stringify(a), JSON.stringify(b));
    assert.equal(JSON.stringify(p.engine.explore), before);
    assert.equal(p._playerFacesState, undefined);
    assert.equal(a.sections.cluster.clusters, 1);
});
test('EA5-14 save-graph 落盘快照读数', async () => {
    const { page } = load();
    const p = plugin();
    const res = await page.PAGES.Q23.run(p, 'save-graph');
    assert.equal(res.ok, true);
    assert.equal(res.persisted, true);
    assert.equal(res.nodes, 4);
    const saved = p._playerFacesState.pages.Q23;
    assert.equal(saved.graph.nodes, 4);
    assert.equal(saved.graph.edges, 2);
    assert.equal(saved.graph.dangling, 1);
    assert.match(saved.graph.reading, /visual-graph/);
});
test('EA5-15 空图不落盘快照，说 no-node', async () => {
    const { page } = load();
    const p = plugin({ src: { records: [], relations: [], focus: '', from: '', to: '' } });
    const res = await page.PAGES.Q23.run(p, 'save-graph');
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'no-node');
    assert.equal(p._playerFacesState, undefined);
});
test('EA5-16 save-export 落盘导出字节数', async () => {
    const { page } = load();
    const p = plugin();
    const res = await page.PAGES.Q23.run(p, 'save-export');
    assert.equal(res.ok, true);
    assert.ok(res.bytes > 0);
    assert.equal(p._playerFacesState.pages.Q23.export.bytes, res.bytes);
});
test('EA5-17 导出漏内部路径时拒绝落盘，理由原样报出', async () => {
    const { page } = load();
    const p = plugin({
        src: { records: [rec('m1', ABS_SECRET), rec('m4', '孤零零的一页')] }
    });
    const res = await page.PAGES.Q23.run(p, 'save-export');
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'export-leaks-path');
    assert.equal(p._playerFacesState === undefined, true);
});
test('EA5-18 取不到 store / 没有插件 / 无源 / 未知动作各有其名', async () => {
    const { page } = load({ store: false });
    const noStore = await page.PAGES.Q23.run(plugin(), 'save-graph');
    assert.equal(noStore.reason, 'store-absent');
    const { page: page2 } = load();
    const noPlugin = await page2.PAGES.Q23.run(null, 'save-graph');
    assert.equal(noPlugin.reason, 'plugin-absent');
    const noSrc = await page2.PAGES.Q23.run({ engine: {} }, 'save-graph');
    assert.equal(noSrc.reason, 'source-absent');
    const unknown = await page2.PAGES.Q23.run(plugin(), 'nope');
    assert.equal(unknown.reason, 'unknown-action');
});
test('EA5-19 内核缺席不自己造图；空图判 empty 不冒充「只有孤立点」', () => {
    const { page } = load({ kernel: false });
    const noKernel = page.buildView(plugin());
    assert.equal(noKernel.face, 'absent');
    assert.equal(noKernel.reason, 'kernel-absent');
    assert.match(noKernel.text, /不自己造一张图/);
    const { page: page2, kit: kit2 } = load();
    const empty = page2.buildView(plugin({ src: { records: [], relations: [], focus: '', from: '', to: '' } }));
    assert.equal(empty.face, 'empty');
    assert.equal(empty.sections.cluster.verdict, 'empty');
    assert.match(empty.sections.cluster.text, /不是「只有孤立点」/);
    const model = page2.PAGES.Q23.read({ kit: kit2, plugin: plugin({ src: { records: [], relations: [] } }) });
    assert.equal(model.face, 'empty');
    const noPlugin = page2.PAGES.Q23.read({ kit: kit2, plugin: null });
    assert.equal(noPlugin.face, 'absent');
});
test('EA5-20 动作面与三处接线（manifest / registry / list）', () => {
    const { page } = load();
    assert.deepEqual(Object.keys(page.PAGES), ['Q23']);
    assert.deepEqual(Object.keys(page.PAGES.Q23).sort(),
        ['engine', 'id', 'plan', 'read', 'run', 'title'].sort());
    const man = JSON.parse(read('manifest.json'));
    assert.ok(man.extra_js.indexOf('graph-explore-page.js') >= 0, 'graph-explore-page.js must stay registered in extra_js'); /* [老化钉子] 原来钉「必须是清单最后一项」，后续包持续追加就永久变红；改成钉「在清单里」 */
    const reg = read('player-page-registry.js');
    assert.match(reg, /global: 'LonShaGraphExplorePage', file: 'graph-explore-page\.js'/);
    assert.match(reg, /'tc', 'gx'/); /* [老化钉子] 去掉要求「两项在表尾」的 \] ，只钉两项相邻登记 */
});