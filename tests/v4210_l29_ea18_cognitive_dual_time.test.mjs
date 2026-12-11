// tests/v4210_l29_ea18_cognitive_dual_time.test.mjs - L29-EA18 认知双时间（六件成对）
// 1) 三轴分账；2) 自洽点名；3) 当时视角；4) 版本追溯；5) 相对先后；6) 闪回与部分日期；7) 导出。
// 纪律：未知就是未知；不一致只标不修；可知/还没知道/判不了 三种回答不合并；不可比是有名字的答案。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './_iife_load.mjs';

/* [P1 位置无关] 这些绝对路径只用于「文本里真出现绝对路径」的被测场景，
 * 运行时拼出来，源码里不留 /home/ 字面量（scan_cross_repo_binding P1）。 */
const ABS_HOME = ['', 'home', 'user'].join('/');
const ABS_X = ABS_HOME + '/x';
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
    if (o.dt !== false) files.push(['dual-time.js', 'LonShaDualTime']);
    files.push(['cognitive-dual-time-page.js', 'LonShaCognitiveDualTimePage']);
    const win = makeWin(files);
    return {
        win,
        kit: win.LonShaPlayerPageKit,
        store: win.LonShaPlayerFacesStore,
        dt: win.LonShaDualTime,
        page: win.LonShaCognitiveDualTimePage
    };
}
/* 五条坐标：
 *   e1 闪回（发生 10，披露 100，得知 100）；
 *   e2 发生时间是两端都有的区间 5~9；
 *   e3 得知比披露还早（30 < 100），且发生时间未知；
 *   e4 只有半截发生时间（80 起，不知道到哪），得知时间也未知；
 *   e5 同一账两个版本（v1 在 100 楼、v2 在 110 楼）。 */
function coords() {
    return [
        { subject: 'e1', actor: '阿明', occurred: 10, disclosed: 100, learned: 100, flashback: true },
        { subject: 'e2', actor: '阿明', occurred: { lo: 5, hi: 9 }, disclosed: 100, learned: 100 },
        { subject: 'e3', actor: '阿青', disclosed: 100, learned: 30 },
        { subject: 'e4', actor: '老周', occurred: { lo: 80 }, disclosed: 210 },
        {
            subject: 'e5', actor: '阿明', occurred: 10, disclosed: 100, learned: 110, version: 'v2',
            versionTrail: [{ version: 'v1', learnedAt: 100 }, { version: 'v2', learnedAt: 110 }]
        }
    ];
}
function srcOf(over) {
    return Object.assign({ coords: coords(), floor: 105, actor: '' }, over || {});
}
function plugin(over) {
    const o = over || {};
    const p = {};
    p.storage = o.storage || { save() { return true; } };
    p.getCurrentChatId = () => 'chat-1';
    p.collectExport = () => ({ ok: true });
    p.engine = (o.noSource ? {} : { dualTime: o.src || srcOf() });
    return p;
}
test('EA18-1 页面挂载与元数据', () => {
    const { page } = load();
    assert.match(page.VERSION, /l29ea18$/);
    assert.equal(page.PAGES.Q36.id, 'Q36');
    assert.equal(page.PAGES.Q36.plan, 'L29-EA18');
    assert.equal(page.PAGES.Q36.title, '认知双时间');
    assert.equal(page.PAGES.Q36.engine.global, 'LonShaCognitiveDualTimePage');
    assert.equal(page.PAGES.Q36.engine.part, 'buildView');
    assert.equal(page.PAGES.Q36.engine.file, 'cognitive-dual-time-page.js');
    assert.equal(typeof page.PAGES.Q36.run, 'function');
});
test('EA18-2 六段齐备且带两个落盘动作', () => {
    const { page, kit } = load();
    const model = page.PAGES.Q36.read({ kit, plugin: plugin() });
    assert.equal(model.face, 'ok');
    assert.equal(model.kpis.length, 6);
    assert.deepEqual(model.sections.map((s) => s.title),
        ['三轴分账', '自洽点名', '当时视角', '版本追溯', '相对先后', '闪回与部分日期']);
    assert.deepEqual(model.actions.map((a) => a.id), ['save-snapshot', 'save-export']);
    assert.equal(model.sections.every((s) => s.kind === 'table'), true);
    assert.match(model.notes[0], /六项齐备/);
});
test('EA18-3 三轴分开记，不知道的写未知', () => {
    const { page } = load();
    const view = page.buildView(plugin());
    const axes = view.sections.axes;
    assert.equal(axes.verdict, 'axes-listed');
    assert.equal(axes.coords, 5);
    assert.equal(axes.rows.length, 5);
    assert.equal(axes.rows[0].occurred, '10');
    assert.equal(axes.rows[0].disclosed, '100');
    assert.equal(axes.rows[0].learned, '100');
    assert.equal(axes.rows[0].state, '自洽');
    assert.equal(axes.rows[2].state, '不一致');
    assert.equal(axes.rows[3].learned, '未知');
    assert.equal(view.summary.unknownAxes, 2);
    assert.match(axes.text, /三轴里 2 处是未知 —— 未知就是未知，不拿楼层顺序顶剧情日期/);
});
test('EA18-4 区间轴按端点写，不硬凑一个点', () => {
    const { page } = load();
    const axes = page.buildView(plugin()).sections.axes;
    assert.equal(axes.rows[1].occurred, '5~9');
    assert.equal(axes.rows[3].occurred, '80~?');
    assert.equal(axes.rows[2].occurred, '未知');
});
test('EA18-5 学得比说得还早的那条点名且原值不改', () => {
    const { page } = load();
    const view = page.buildView(plugin());
    const con = view.sections.consistency;
    assert.equal(con.face, 'warn');
    assert.equal(con.verdict, 'inconsistent-listed');
    assert.equal(con.bad, 1);
    assert.equal(con.rows[0].subject, 'e3');
    assert.equal(con.rows[0].why, 'learned-before-disclosed');
    assert.equal(con.rows[0].learned, '30');
    assert.equal(con.rows[0].disclosed, '100');
    assert.match(con.text, /原值一律不改 —— 改掉就把矛盾藏起来了/);
    assert.equal(view.summary.inconsistent, 1);
    assert.ok(view.summary.warnings.includes('dual-time-inconsistent'));
});
test('EA18-6 全部自洽时说法不同', () => {
    const { page } = load();
    const list = coords().filter((c) => c.subject !== 'e3');
    const con = page.buildView(plugin({ src: srcOf({ coords: list }) })).sections.consistency;
    assert.equal(con.face, 'ok');
    assert.equal(con.verdict, 'consistent');
    assert.equal(con.rows.length, 0);
    assert.match(con.text, /没有不自洽的坐标/);
});
test('EA18-7 站在第 105 楼：可知四条、判不了一条', () => {
    const { page } = load();
    const view = page.buildView(plugin());
    const v = view.sections.view;
    assert.equal(v.verdict, 'view-projected');
    assert.equal(v.visible, 4);
    assert.equal(v.hidden, 0);
    assert.equal(v.unknown, 1);
    assert.equal(v.rows[0].known, '可知');
    const e4 = v.rows.filter((r) => r.subject === 'e4')[0];
    assert.equal(e4.known, '判不了');
    assert.match(e4.detail, /不默认已知也不默认未知/);
    assert.equal(view.summary.visible, 4);
    assert.equal(view.summary.unknownView, 1);
});
test('EA18-8 站在第 50 楼：还没知道要给出获知楼层', () => {
    const { page } = load();
    const view = page.buildView(plugin({ src: srcOf({ floor: 50 }) }));
    const v = view.sections.view;
    assert.equal(v.visible, 1);
    assert.equal(v.hidden, 3);
    assert.equal(v.unknown, 1);
    const e1 = v.rows.filter((r) => r.subject === 'e1')[0];
    assert.equal(e1.known, '还没知道');
    assert.match(e1.detail, /第 100 楼才知道/);
    assert.match(v.text, /三种不合并：他那时还不知道与不知道他那时知不知道是两件事/);
});
test('EA18-9 给了角色就只看这个角色', () => {
    const { page } = load();
    const v = page.buildView(plugin({ src: srcOf({ floor: 50, actor: '阿明' }) })).sections.view;
    assert.equal(v.visible, 0);
    assert.equal(v.hidden, 3);
    assert.equal(v.unknown, 0);
    assert.equal(v.rows.length, 3);
    assert.deepEqual(v.rows.map((r) => r.subject), ['e1', 'e2', 'e5']);
    assert.match(v.text, /只看 阿明/);
});
test('EA18-10 没给楼层时当时视角与版本都不预演', () => {
    const { page } = load();
    const view = page.buildView(plugin({ src: srcOf({ floor: null }) }));
    assert.equal(view.face, 'ok');
    assert.equal(view.sections.view.face, 'absent');
    assert.equal(view.sections.view.verdict, 'floor-absent');
    assert.equal(view.sections.version.verdict, 'floor-absent');
    assert.match(view.sections.view.text, /不给数也不编数/);
    assert.ok(view.summary.warnings.includes('floor-absent'));
    const bad = page.buildView(plugin({ src: srcOf({ floor: '不是楼层' }) }));
    assert.equal(bad.sections.view.verdict, 'floor-absent');
});
test('EA18-11 第 105 楼读到的是当时那个版本', () => {
    const { page } = load();
    const ver = page.buildView(plugin()).sections.version;
    assert.equal(ver.verdict, 'version-traced');
    assert.equal(ver.traced, 1);
    const e5 = ver.rows.filter((r) => r.subject === 'e5')[0];
    assert.equal(e5.version, 'v1');
    const e1 = ver.rows.filter((r) => r.subject === 'e1')[0];
    assert.equal(e1.version, '判不了');
    assert.equal(e1.why, 'no-axis');
    assert.match(ver.text, /历史视角取的是当时那一个版本，不是现在这个/);
});
test('EA18-12 到第 120 楼版本换成后一个', () => {
    const { page } = load();
    const ver = page.buildView(plugin({ src: srcOf({ floor: 120 }) })).sections.version;
    const e5 = ver.rows.filter((r) => r.subject === 'e5')[0];
    assert.equal(e5.version, 'v2');
});
test('EA18-13 还没获知时版本写还没知道，不写当前版本', () => {
    const { page } = load();
    const ver = page.buildView(plugin({ src: srcOf({ floor: 50 }) })).sections.version;
    assert.equal(ver.traced, 0);
    const e1 = ver.rows.filter((r) => r.subject === 'e1')[0];
    assert.equal(e1.version, '还没知道');
    const e3 = ver.rows.filter((r) => r.subject === 'e3')[0];
    assert.equal(e3.version, '判不了');
});
test('EA18-14 先后四答各自计数', () => {
    const { page } = load();
    const order = page.buildView(plugin()).sections.order;
    assert.equal(order.verdict, 'order-listed');
    assert.equal(order.rows.length, 10);
    assert.equal(order.before, 3);
    assert.equal(order.after, 2);
    assert.equal(order.overlap, 1);
    assert.equal(order.incomparable, 4);
    assert.match(order.text, /比较 10 组：早于 3 \/ 晚于 2 \/ 重叠 1 \/ 不可比 4/);
});
test('EA18-15 不可比是有名字的答案，不猜顺序', () => {
    const { page } = load();
    const order = page.buildView(plugin()).sections.order;
    const bad = order.rows.filter((r) => r.from === 'e3' || r.to === 'e3');
    assert.equal(bad.length, 4);
    assert.equal(bad.every((r) => r.order === '不可比'), true);
    assert.match(order.text, /不可比是有名字的答案，不猜一个顺序/);
    assert.equal(page.buildView(plugin()).summary.incomparable, 4);
});
test('EA18-16 闪回与部分日期分开写', () => {
    const { page } = load();
    const fb = page.buildView(plugin()).sections.flashback;
    assert.equal(fb.verdict, 'flashback-listed');
    assert.equal(fb.flagged, 2);
    assert.equal(fb.rows[0].subject, 'e1');
    assert.equal(fb.rows[0].kind, '闪回');
    assert.equal(fb.rows[1].subject, 'e4');
    assert.equal(fb.rows[1].kind, '部分日期');
    assert.match(fb.rows[1].detail, /另一端不补/);
});
test('EA18-17 空坐标表各段给空态而不是零读数', () => {
    const { page } = load();
    const view = page.buildView(plugin({ src: srcOf({ coords: [] }) }));
    assert.equal(view.face, 'ok');
    assert.equal(view.sections.axes.coords, 0);
    assert.match(view.sections.axes.text, /坐标 0 条/);
    assert.equal(view.sections.order.verdict, 'order-empty');
    assert.match(view.sections.order.text, /一条坐标都没有/);
    assert.equal(view.sections.flashback.verdict, 'no-flashback');
    assert.equal(view.sections.export.verdict, 'exported');
});
test('EA18-18 导出含三轴与逐条坐标', () => {
    const { page } = load();
    const exp = page.buildView(plugin()).sections.export;
    assert.equal(exp.verdict, 'exported');
    assert.match(exp.text, /三轴：坐标 5 条/);
    assert.match(exp.text, /当时：第 105 楼：可知 4 条/);
    assert.match(exp.text, /坐标 e1（阿明）：发生 10 \/ 披露 100 \/ 获知 100/);
    assert.match(exp.text, /坐标 e4（老周）：发生 80~\?/);
    assert.ok(exp.rows.length > 8);
});
test('EA18-19 导出查漏：路径类字符串一出就报 leak', () => {
    const { page } = load();
    const parts = {
        axes: { text: '日志在' + ABS_X + '' }, consistency: { text: '' }, view: { text: '' },
        version: { text: '' }, order: { text: '' }, flashback: { text: '' }
    };
    const exp = page.exportSection(parts, []);
    assert.equal(exp.verdict, 'export-leaks-path');
    assert.ok(exp.blockers.includes('export-leaks-path'));
    const clean = page.exportSection({
        axes: { text: '干净' }, consistency: { text: '' }, view: { text: '' },
        version: { text: '' }, order: { text: '' }, flashback: { text: '' }
    }, []);
    assert.equal(clean.verdict, 'exported');
});
test('EA18-20 落盘读数、落盘导出、未知动作与阻断面', async () => {
    const { page, store } = load();
    const p = plugin();
    const s = await page.PAGES.Q36.run(p, 'save-snapshot');
    assert.equal(s.ok, true);
    assert.equal(s.persisted, true);
    assert.equal(s.visible, 4);
    const saved = store.read(p, 'Q36');
    assert.equal(saved.snapshot.coords, 5);
    assert.equal(saved.snapshot.inconsistent, 1);
    assert.equal(saved.snapshot.hidden, 0);
    assert.equal(typeof saved.snapshot.at, 'number');
    const e = await page.PAGES.Q36.run(p, 'save-export');
    assert.equal(e.ok, true);
    assert.ok(store.read(p, 'Q36').export.bytes > 0);
    const unknown = await page.PAGES.Q36.run(p, 'nope');
    assert.equal(unknown.reason, 'unknown-action');
    const l = load();
    /* 内核导出面是冻结的：换一个包装对象代替全局，只改 selfCheck。 */
    l.win.LonShaDualTime = Object.assign({}, l.dt, { selfCheck: () => ({ ok: false, problems: ['x'] }) });
    const blocked = await l.page.PAGES.Q36.run(plugin(), 'save-snapshot');
    assert.equal(blocked.reason, 'blocked');
    assert.ok(blocked.blockers.includes('kernel-selfcheck-failed'));
    assert.equal(l.page.buildView(plugin()).face, 'error');
});
test('EA18-21 四种缺席各不同形且渲染只读', async () => {
    const { page, kit } = load();
    assert.equal(page.buildView(plugin({ noSource: true })).reason, 'source-absent');
    assert.match(page.buildView(plugin({ noSource: true })).text, /不假装「时间都对上了」/);
    const noKernel = load({ dt: false }).page.buildView(plugin());
    assert.equal(noKernel.reason, 'kernel-absent');
    assert.match(noKernel.text, /这一页不做/);
    const noCoords = page.buildView(plugin({ src: srcOf({ coords: null }) }));
    assert.equal(noCoords.reason, 'coords-absent');
    assert.match(noCoords.text, /空账与「没加载」不能同形/);
    const invalid = page.buildView(plugin({ src: srcOf({ coords: [{ actor: '甲' }] }) }));
    assert.equal(invalid.reason, 'coords-invalid');
    assert.match(invalid.text, /不出半份读数/);
    const src = srcOf();
    const before = JSON.stringify(src);
    const model = page.PAGES.Q36.read({ kit, plugin: plugin({ src }) });
    assert.equal(model.face, 'ok');
    assert.equal(JSON.stringify(src), before);
    const runNoStore = await load({ store: false }).page.PAGES.Q36.run(plugin(), 'save-snapshot');
    assert.equal(runNoStore.reason, 'store-absent');
    const runNoPlugin = await page.PAGES.Q36.run(null, 'save-snapshot');
    assert.equal(runNoPlugin.reason, 'plugin-absent');
    const registry = read('player-page-registry.js');
    assert.match(registry, /dt: \{/);
    assert.match(registry, /LonShaCognitiveDualTimePage/);
    assert.match(registry, /cognitive-dual-time-page\.js/);
    assert.ok(registry.includes("'sh', 'dt'"));
    const manifest = JSON.parse(read('manifest.json'));
    assert.ok(manifest.extra_js.includes('cognitive-dual-time-page.js'));
});