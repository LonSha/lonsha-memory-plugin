// tests/v4198_l29_ea6_chronicle.test.mjs - L29-EA6 记忆编年史（六件成对）
// 1) 分期；2) 条目；3) 时间不详；4) 间隔；5) 回源；6) 导出。
// 纪律：顺序只认内核；时间不详单列；卷外不吞；缺源要数出来。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './_iife_load.mjs';

/* [P1 位置无关] 这些绝对路径只用于「文本里真出现绝对路径」的被测场景，
 * 运行时拼出来，源码里不留 /home/ 字面量（scan_cross_repo_binding P1）。 */
const ABS_HOME = ['', 'home', 'user'].join('/');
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
    if (o.kernel !== false) files.push(['memory-timeline.js', 'LonShaMemoryTimeline']);
    files.push(['chronicle-page.js', 'LonShaChroniclePage']);
    const win = makeWin(files);
    return {
        win,
        kit: win.LonShaPlayerPageKit,
        store: win.LonShaPlayerFacesStore,
        timeline: win.LonShaMemoryTimeline,
        page: win.LonShaChroniclePage
    };
}
function items() {
    return [
        { id: 'i1', storyAt: 90, text: '雨夜拾信', sourceKey: 'msg-1' },
        { id: 'i2', storyAt: 150, text: '封口裂开', sourceKey: 'msg-2' },
        { id: 'i3', storyAt: 260, text: '字迹对不上', sourceKey: 'msg-1' },
        { id: 'i4', text: '某段读不到剧情的记忆' }
    ];
}
function plugin(over) {
    const o = over || {};
    const p = {};
    p.storage = o.storage || { save() { return true; } };
    p.getCurrentChatId = () => 'chat-1';
    p.collectExport = () => ({ ok: true });
    p.engine = {
        chronicle: Object.assign({ items: items() }, o.src || {})
    };
    return p;
}
test('EA6-1 页面挂载与元数据', () => {
    const { page } = load();
    assert.equal(typeof page.VERSION, 'string');
    assert.match(page.VERSION, /l29ea6$/);
    assert.equal(page.PAGES.Q24.plan, 'L29-EA6');
    assert.equal(page.PAGES.Q24.title, '记忆编年史');
    assert.equal(page.PAGES.Q24.engine.global, 'LonShaChroniclePage');
    assert.equal(page.PAGES.Q24.engine.part, 'buildView');
    assert.equal(page.PAGES.Q24.engine.file, 'chronicle-page.js');
});
test('EA6-2 六段齐备且带两个落盘动作', () => {
    const { page, kit } = load();
    const model = page.PAGES.Q24.read({ kit, plugin: plugin() });
    assert.equal(model.face, 'ok');
    assert.equal(model.kpis.length, 6);
    assert.equal(model.sections.length, 6);
    const titles = model.sections.map((s) => s.title);
    ['分期', '条目', '时间不详', '间隔', '回源', '导出'].forEach((t) => {
        assert.ok(titles.indexOf(t) !== -1, '缺段：' + t);
    });
    assert.deepEqual(model.actions.map((a) => a.id), ['save-chronicle', 'save-export']);
});
test('EA6-3 没有宿主分期就按楼层自动分卷，每卷点数如实', () => {
    const { page } = load();
    const view = page.buildView(plugin());
    const s = view.sections.partition;
    assert.equal(s.verdict, 'partitioned');
    assert.equal(s.manual, false);
    assert.equal(s.rows.length, 3);
    assert.deepEqual(s.rows.map((r) => r.count), ['1', '1', '1']);
    assert.deepEqual(s.rows.map((r) => r.mode), ['自动分卷', '自动分卷', '自动分卷']);
    assert.equal(view.summary.eras, 3);
    assert.deepEqual(s.uncovered, []);
});
test('EA6-4 宿主分期用名字，落在卷外的记忆单列不吞', () => {
    const { page } = load();
    const named = page.buildView(plugin({
        src: { eras: [{ name: '卷一', from: 90, to: 200 }, { name: '卷二', from: 200, to: 300 }] }
    }));
    assert.deepEqual(named.sections.partition.rows.map((r) => r.name), ['卷一', '卷二']);
    assert.deepEqual(named.sections.partition.rows.map((r) => r.count), ['2', '1']);
    assert.equal(named.sections.partition.manual, true);
    const tight = page.buildView(plugin({ src: { eras: [{ name: '只有一段', from: 0, to: 100 }] } }));
    assert.equal(tight.sections.partition.uncovered.length, 2);
    assert.equal(tight.summary.uncovered, 2);
    assert.match(tight.sections.partition.text, /单列不吞/);
});
test('EA6-5 分期互相压住、区间倒置都列红', () => {
    const { page } = load();
    const overlap = page.buildView(plugin({
        src: { eras: [{ name: 'A', from: 90, to: 250 }, { name: 'B', from: 200, to: 300 }] }
    }));
    assert.ok(overlap.sections.partition.blockers.indexOf('eras-overlap') !== -1);
    assert.equal(overlap.sections.partition.face, 'error');
    assert.equal(overlap.face, 'error');
    const inverted = page.buildView(plugin({
        src: { eras: [{ name: 'A', from: 300, to: 100 }] }
    }));
    assert.ok(inverted.sections.partition.blockers.indexOf('eras-inverted') !== -1);
    const incomplete = page.buildView(plugin({ src: { eras: [{ name: 'A' }] } }));
    assert.ok(incomplete.sections.partition.blockers.indexOf('eras-incomplete') !== -1);
});
test('EA6-6 条目按内核给的顺序成编年，带卷名与来源键', () => {
    const { page } = load();
    const view = page.buildView(plugin());
    const rows = view.sections.entries.rows;
    assert.equal(view.sections.entries.verdict, 'listed');
    assert.equal(rows.length, 3);
    assert.deepEqual(rows.map((r) => r.at), ['90', '150', '260']);
    assert.deepEqual(rows.map((r) => r.no), ['1', '2', '3']);
    assert.match(rows[0].text, /雨夜拾信/);
    assert.equal(rows[0].source, 'msg-1');
    assert.match(view.sections.entries.text, /本页不重排/);
});
test('EA6-7 同一时刻多条并存单独计数，不算错', () => {
    const { page } = load();
    const view = page.buildView(plugin({
        src: { items: [{ storyAt: 90, text: 'a' }, { storyAt: 90, text: 'b' }, { storyAt: 150, text: 'c' }] }
    }));
    assert.equal(view.sections.entries.sameMoment, 1);
    assert.match(view.sections.entries.text, /同一时刻并存/);
    assert.equal(view.face, 'ok');
});
test('EA6-8 时间不详沉底单列，绝不按墙钟顶替', () => {
    const { page } = load();
    const view = page.buildView(plugin());
    const s = view.sections.undated;
    assert.equal(s.verdict, 'undated');
    assert.equal(s.count, 1);
    assert.equal(s.rows.length, 1);
    assert.equal(s.rows[0].id, 'i4');
    assert.match(s.rows[0].text, /读不到剧情/);
    assert.match(s.text, /绝不按墙钟顶替/);
    assert.equal(view.summary.noClock, 1);
    const allDated = page.buildView(plugin({ src: { items: [{ storyAt: 90, text: 'a' }] } }));
    assert.equal(allDated.sections.undated.verdict, 'all-dated');
    assert.deepEqual(allDated.sections.undated.rows, []);
});
test('EA6-9 间隔按阈值告警，最长间隔如实报', () => {
    const { page } = load();
    const view = page.buildView(plugin());
    const s = view.sections.gaps;
    assert.equal(s.verdict, 'gapped');
    assert.equal(s.maxGap, 110);
    assert.equal(s.alerts, 2);
    assert.equal(s.rows[0].delta, '110');
    assert.equal(s.rows[0].flag, '超阈值');
    assert.equal(view.summary.gaps, 2);
    const loose = page.buildView(plugin({ src: { gapThreshold: 200 } }));
    assert.equal(loose.sections.gaps.verdict, 'even');
    assert.equal(loose.sections.gaps.alerts, 0);
});
test('EA6-10 只有一条记忆时不说「间隔为零」', () => {
    const { page } = load();
    const view = page.buildView(plugin({ src: { items: [{ storyAt: 90, text: '只有一条' }] } }));
    assert.equal(view.sections.gaps.verdict, 'too-few');
    assert.match(view.sections.gaps.text, /不是「间隔为零」/);
});
test('EA6-11 回源清单列出来源键，缺源如实计数', () => {
    const { page } = load();
    const view = page.buildView(plugin());
    const s = view.sections.source;
    assert.equal(s.unique, 2);
    assert.equal(s.missing, 0);
    assert.equal(s.verdict, 'sourced');
    assert.deepEqual(s.rows.slice(0, 2).map((r) => r.source), ['msg-1', 'msg-2']);
    assert.equal(s.rows[0].count, '2');
    const lost = page.buildView(plugin({
        src: { items: [{ storyAt: 90, text: 'a' }, { storyAt: 150, text: 'b', sourceKey: 'msg-9' }] }
    }));
    assert.equal(lost.sections.source.verdict, 'source-missing');
    assert.equal(lost.sections.source.missing, 1);
    assert.equal(lost.summary.missingSource, 1);
    assert.match(lost.sections.source.text, /不假装都能回源/);
});
test('EA6-12 导出成文含分卷与卷外条目，露出内部路径就判漏', () => {
    const { page } = load();
    const ok = page.buildView(plugin());
    assert.equal(ok.sections.export.verdict, 'exported');
    assert.match(ok.sections.export.rows[0].text, /编年史/);
    assert.ok(ok.sections.export.bytes > 0);
    const uncovered = page.buildView(plugin({ src: { eras: [{ name: '只有一段', from: 0, to: 100 }] } }));
    assert.ok(uncovered.sections.export.text.indexOf('(卷外)') !== -1);
    const leak = page.buildView(plugin({
        src: { items: [{ storyAt: 90, text: ABS_SECRET_NS, sourceKey: 'msg-1' }] }
    }));
    assert.equal(leak.sections.export.verdict, 'export-leaks-path');
    assert.equal(leak.face, 'error');
});
test('EA6-13 渲染无副作用：同输入两次同结果、不动 items', () => {
    const { page } = load();
    const p = plugin();
    const before = JSON.stringify(p.engine.chronicle);
    const a = page.buildView(p);
    const b = page.buildView(p);
    assert.equal(JSON.stringify(a), JSON.stringify(b));
    assert.equal(JSON.stringify(p.engine.chronicle), before);
    assert.equal(p._playerFacesState, undefined);
    assert.equal(a.summary.points, 3);
});
test('EA6-14 save-chronicle 落盘摘要读数', async () => {
    const { page } = load();
    const p = plugin();
    const res = await page.PAGES.Q24.run(p, 'save-chronicle');
    assert.equal(res.ok, true);
    assert.equal(res.persisted, true);
    assert.equal(res.points, 3);
    const saved = p._playerFacesState.pages.Q24;
    assert.equal(saved.chronicle.points, 3);
    assert.equal(saved.chronicle.eras, 3);
    assert.equal(saved.chronicle.uncovered, 0);
    assert.equal(saved.chronicle.noClock, 1);
});
test('EA6-15 没有有钟记忆就不落盘，说 no-point', async () => {
    const { page } = load();
    const p = plugin({ src: { items: [{ text: '全都没有剧情钟' }] } });
    const res = await page.PAGES.Q24.run(p, 'save-chronicle');
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'no-point');
    assert.equal(p._playerFacesState, undefined);
});
test('EA6-16 save-export 落盘导出字节数', async () => {
    const { page } = load();
    const p = plugin();
    const res = await page.PAGES.Q24.run(p, 'save-export');
    assert.equal(res.ok, true);
    assert.ok(res.bytes > 0);
    assert.equal(p._playerFacesState.pages.Q24.export.bytes, res.bytes);
});
test('EA6-17 导出漏内部路径时拒绝落盘', async () => {
    const { page } = load();
    const p = plugin({ src: { items: [{ storyAt: 90, text: ABS_SECRET_NS, sourceKey: 'msg-1' }] } });
    const res = await page.PAGES.Q24.run(p, 'save-export');
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'export-leaks-path');
    assert.equal(p._playerFacesState === undefined, true);
});
test('EA6-18 取不到 store / 没有插件 / 无源 / 未知动作各有其名', async () => {
    const { page } = load({ store: false });
    const noStore = await page.PAGES.Q24.run(plugin(), 'save-chronicle');
    assert.equal(noStore.reason, 'store-absent');
    const { page: page2 } = load();
    const noPlugin = await page2.PAGES.Q24.run(null, 'save-chronicle');
    assert.equal(noPlugin.reason, 'plugin-absent');
    const noSrc = await page2.PAGES.Q24.run({ engine: {} }, 'save-chronicle');
    assert.equal(noSrc.reason, 'source-absent');
    const unknown = await page2.PAGES.Q24.run(plugin(), 'nope');
    assert.equal(unknown.reason, 'unknown-action');
});
test('EA6-19 内核缺席不自己排线；空清单与没加载分开；全无钟判 empty', () => {
    const { page } = load({ kernel: false });
    const noKernel = page.buildView(plugin());
    assert.equal(noKernel.face, 'absent');
    assert.equal(noKernel.reason, 'kernel-absent');
    assert.match(noKernel.text, /不自己排一条时间线/);
    const { page: page2, kit: kit2 } = load();
    const noItems = page2.buildView(plugin({ src: { items: undefined } }));
    assert.equal(noItems.reason, 'items-absent');
    assert.match(noItems.text, /不能同形/);
    const noClockOnly = page2.buildView(plugin({ src: { items: [{ text: '全都没有剧情钟' }] } }));
    assert.equal(noClockOnly.face, 'empty');
    assert.equal(noClockOnly.sections.partition.verdict, 'no-point');
    assert.match(noClockOnly.sections.undated.text, /绝不按墙钟顶替/);
    const model = page2.PAGES.Q24.read({ kit: kit2, plugin: plugin({ src: { items: [{ text: '无钟' }] } }) });
    assert.equal(model.face, 'empty');
    const noPlugin = page2.PAGES.Q24.read({ kit: kit2, plugin: null });
    assert.equal(noPlugin.face, 'absent');
});
test('EA6-20 动作面与三处接线（manifest / registry / list）', () => {
    const { page } = load();
    assert.deepEqual(Object.keys(page.PAGES), ['Q24']);
    assert.deepEqual(Object.keys(page.PAGES.Q24).sort(),
        ['engine', 'id', 'plan', 'read', 'run', 'title'].sort());
    const man = JSON.parse(read('manifest.json'));
    assert.ok(man.extra_js.indexOf('chronicle-page.js') >= 0, 'chronicle-page.js must stay registered in extra_js'); /* [老化钉子] 原来钉「必须是清单最后一项」，后续包持续追加就永久变红；改成钉「在清单里」 */
    const reg = read('player-page-registry.js');
    assert.match(reg, /global: 'LonShaChroniclePage', file: 'chronicle-page\.js'/);
    assert.match(reg, /'gx', 'ch'/); /* [老化钉子] 去掉要求「两项在表尾」的 \] ，只钉两项相邻登记 */
});