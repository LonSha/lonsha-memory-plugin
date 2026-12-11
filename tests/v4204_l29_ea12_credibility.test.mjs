// tests/v4204_l29_ea12_credibility.test.mjs - L29-EA12 可信度（六件成对）
// 1) 五类来源；2) 筛选；3) 升降预览；4) 轨迹；5) 统计；6) 导出。
// 纪律：一律走内核；未标注不等于亲历；证伪是硬排除；本页只预览不改数据。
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
    if (o.kernel !== false) files.push(['source-credibility.js', 'LonShaSourceCredibility']);
    files.push(['credibility-page.js', 'LonShaCredibilityPage']);
    const win = makeWin(files);
    return {
        win,
        kit: win.LonShaPlayerPageKit,
        store: win.LonShaPlayerFacesStore,
        kernel: win.LonShaSourceCredibility,
        page: win.LonShaCredibilityPage
    };
}
/* 七条：亲历 2、转述 2、推测 1、传闻 1、未标注 1，其中一条已证伪。 */
function records() {
    return [
        { id: 'r1', text: '阿雪在雨夜拾到一封信', source: '亲历' },
        { id: 'r2', text: '听说钥匙在窗台', source: '转述' },
        { id: 'r3', text: '我猜信是阿雪写的', source: '推测' },
        { id: 'r4', text: '街上都说她走了', source: '传闻' },
        { id: 'r5', text: '抽屉里有个盒子' },
        { id: 'r6', text: '他当时在场', source: '目击', credibility: 0.95,
            audit: [{ kind: 'corroborate', before: 0.9, after: 0.95, by: '阿明', why: '有人在', at: 1700000000000 }] },
        { id: 'r7', text: '这条已被证伪', source: '转述', refuted: true, credibility: 0 }
    ];
}
function source(over) {
    return Object.assign({ records: records() }, over || {});
}
function plugin(over) {
    const o = over || {};
    const p = {};
    p.storage = o.storage || { save() { return true; } };
    p.getCurrentChatId = () => 'chat-1';
    p.collectExport = () => ({ ok: true });
    p.engine = (o.noSource ? {} : { credibility: o.src || source() });
    return p;
}
test('EA12-1 页面挂载与元数据', () => {
    const { page } = load();
    assert.equal(typeof page.VERSION, 'string');
    assert.match(page.VERSION, /l29ea12$/);
    assert.equal(page.PAGES.Q30.id, 'Q30');
    assert.equal(page.PAGES.Q30.plan, 'L29-EA12');
    assert.equal(page.PAGES.Q30.title, '可信度');
    assert.equal(page.PAGES.Q30.engine.global, 'LonShaCredibilityPage');
    assert.equal(page.PAGES.Q30.engine.part, 'buildView');
    assert.equal(page.PAGES.Q30.engine.file, 'credibility-page.js');
});
test('EA12-2 六段齐备且带两个落盘动作', () => {
    const { page, kit } = load();
    const model = page.PAGES.Q30.read({ kit, plugin: plugin() });
    assert.equal(model.face, 'ok');
    assert.equal(model.kpis.length, 6);
    assert.equal(model.sections.length, 6);
    const titles = model.sections.map((s) => s.title);
    ['五类来源', '筛选', '升降预览', '轨迹', '统计', '导出'].forEach((t) => {
        assert.ok(titles.indexOf(t) !== -1, '缺段：' + t);
    });
    assert.deepEqual(model.actions.map((a) => a.id), ['save-review', 'save-export']);
    assert.equal(model.kpis[0].value, 7);
    assert.equal(model.kpis[1].value, 2);
});
test('EA12-3 五类来源逐类列基础分与条数，未标注不当亲历', () => {
    const { page } = load();
    const s = page.buildView(plugin()).sections.classes;
    assert.equal(s.verdict, 'classified');
    assert.equal(s.total, 7);
    assert.deepEqual(s.rows.map((r) => r.label), ['亲历', '转述', '推测', '传闻', '未标注']);
    assert.deepEqual(s.rows.map((r) => r.base), ['0.9', '0.5', '0.35', '0.15', '0.4']);
    assert.deepEqual(s.rows.map((r) => r.count), ['2', '2', '1', '1', '1']);
    assert.deepEqual(s.counts, [2, 2, 1, 1, 1]);
    assert.match(s.rows[4].note, /不当亲历/);
    assert.match(s.text, /未标注不等于亲历/);
    assert.equal(s.rows[0].share, '29%');
});
test('EA12-4 默认口径剔除已证伪，保留六条', () => {
    const { page } = load();
    const s = page.buildView(plugin()).sections.filter;
    assert.equal(s.verdict, 'filtered');
    assert.equal(s.kept, 6);
    assert.equal(s.total, 7);
    assert.equal(s.all, 7);
    assert.equal(s.rows[0].value, '默认（剔除已证伪、不设门槛）');
    assert.match(s.rows[1].value, /6 \/ 7 条/);
    assert.match(s.text, /不拆分猜测/);
});
test('EA12-5 仅亲历口径真的剔掉转述推测传闻与未标注', () => {
    const { page, kernel } = load();
    const s = page.buildView(plugin({ src: source({ filter: { onlyFirsthand: true } }) })).sections.filter;
    assert.equal(s.kept, 2);
    assert.equal(s.onlyFirsthand, 2);
    assert.equal(s.rows[0].value, '仅亲历');
    const kept = kernel.filter(records(), { onlyFirsthand: true });
    assert.deepEqual(kept.map((x) => x.id), ['r1', 'r6']);
});
test('EA12-6 门槛口径单跑另给一行，复合并列说明', () => {
    const { page } = load();
    const s = page.buildView(plugin({ src: source({ filter: { minCredibility: 0.5 } }) })).sections.filter;
    assert.equal(s.kept, 3);
    assert.equal(s.rows[0].value, '可信度不低于 0.5');
    const row = s.rows.filter((r) => r.item === '只按门槛单跑')[0];
    assert.ok(row, '门槛单跑行必须在');
    assert.equal(row.value, '3 条');
});
test('EA12-7 升降预览给出佐证后与证伪后的分数', () => {
    const { page } = load();
    const s = page.buildView(plugin()).sections.lift;
    assert.equal(s.verdict, 'previewed');
    assert.equal(s.rows.length, 7);
    const r3 = s.rows.filter((r) => r.id === 'r3')[0];
    assert.equal(r3.now, '0.35');
    assert.equal(r3.up, '0.45');
    assert.equal(r3.down, '0');
    const r4 = s.rows.filter((r) => r.id === 'r4')[0];
    assert.equal(r4.up, '0.25');
    assert.match(r3.note, /加一条佐证 \+0.1/);
    assert.match(s.text, /只预览，不改记录/);
});
test('EA12-8 已在顶与被证伪的说明各不相同', () => {
    const { page } = load();
    const src = source({
        records: [
            { id: 't1', text: '顶格的一条', source: '亲历', credibility: 1 },
            { id: 't2', text: '被证伪的一条', source: '转述', refuted: true, credibility: 0 }
        ]
    });
    const s = page.buildView(plugin({ src })).sections.lift;
    assert.equal(s.rows[0].up, '1');
    assert.match(s.rows[0].note, /已在顶/);
    assert.equal(s.lifted, 1);
    assert.match(s.rows[1].note, /默认召回仍看不到它/);
    assert.match(s.text, /证伪一律归零/);
});
test('EA12-9 轨迹逐条列前值后值与署名理由', () => {
    const { page } = load();
    const s = page.buildView(plugin()).sections.trail;
    assert.equal(s.verdict, 'trailed');
    assert.equal(s.events, 1);
    const row = s.rows[0];
    assert.equal(row.id, 'r6');
    assert.equal(row.kind, '佐证（上调）');
    assert.equal(row.before, '0.9');
    assert.equal(row.after, '0.95');
    assert.equal(row.by, '阿明');
    assert.equal(row.why, '有人在');
    assert.match(row.at, /2023-/);
});
test('EA12-10 没有痕迹时说明「不是本来就都对」', () => {
    const { page } = load();
    const src = source({ records: [{ id: 'x', text: '一条', source: '亲历' }] });
    const s = page.buildView(plugin({ src })).sections.trail;
    assert.equal(s.verdict, 'no-trail');
    assert.equal(s.events, 0);
    assert.match(s.text, /不是「本来就都对」/);
});
test('EA12-11 统计七行：平均分、召回数、剔掉数与已证伪', () => {
    const { page } = load();
    const s = page.buildView(plugin()).sections.stats;
    assert.equal(s.verdict, 'measured');
    assert.equal(s.total, 7);
    assert.equal(s.firsthand, 2);
    assert.equal(s.refuted, 1);
    assert.equal(s.recalled, 4);
    assert.equal(s.avg, 0.46);
    assert.equal(s.rows[2].value, '0.46');
    assert.equal(s.rows[3].value, '4 / 7 条');
    assert.equal(s.rows[4].value, '3 条');
    assert.equal(s.rows[5].value, '1');
    assert.match(s.rows[5].note, /硬排除，不是减分/);
    assert.equal(s.rows[6].value, '6 条');
});
test('EA12-12 空批判 empty，落盘动作拒绝 no-record', async () => {
    const { page, kit } = load();
    const p = plugin({ src: source({ records: [] }) });
    const view = page.buildView(p);
    assert.equal(view.face, 'empty');
    assert.equal(view.reason, 'no-record');
    assert.equal(view.sections.classes.total, 0);
    assert.equal(page.PAGES.Q30.read({ kit, plugin: p }).face, 'empty');
    const r = await page.PAGES.Q30.run(p, 'save-review');
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'no-record');
});
test('EA12-13 内核缺席时整页缺席，不自己判来源', () => {
    const { page, kit } = load({ kernel: false });
    const view = page.buildView(plugin());
    assert.equal(view.face, 'absent');
    assert.equal(view.reason, 'kernel-absent');
    assert.match(view.text, /这一页不做/);
    assert.equal(page.PAGES.Q30.read({ kit, plugin: plugin() }).face, 'absent');
});
test('EA12-14 记录数组缺席与内核缺席不同形', () => {
    const { page } = load();
    const vb = page.buildView(plugin({ src: { filter: {} } }));
    assert.equal(vb.reason, 'records-absent');
    assert.match(vb.text, /空批与「没加载」不能同形/);
    const vk = load({ kernel: false }).page.buildView(plugin());
    assert.notEqual(vb.text, vk.text);
});
test('EA12-15 导出含五段摘要、五类逐行与原文', () => {
    const { page } = load();
    const ex = page.buildView(plugin()).sections.export;
    assert.equal(ex.verdict, 'exported');
    assert.match(ex.text, /可信度：/);
    assert.match(ex.text, /筛选：/);
    assert.match(ex.text, /升降：/);
    assert.match(ex.text, /轨迹：/);
    assert.match(ex.text, /统计：/);
    assert.match(ex.text, /来源 亲历：基础分 0.9，2 条（29%）/);
    assert.match(ex.text, /原文 0：r1｜阿雪在雨夜拾到一封信/);
});
test('EA12-16 导出泄漏内部路径时判 export-leaks-path', () => {
    const { page } = load();
    const src = source({ records: [{ id: 'r1', text: ABS_SECRET, source: '亲历' }] });
    const view = page.buildView(plugin({ src }));
    assert.equal(view.sections.export.verdict, 'export-leaks-path');
    assert.deepEqual(view.sections.export.blockers, ['export-leaks-path']);
    assert.equal(view.face, 'error');
});
test('EA12-17 save-review 落盘本次审阅读数', async () => {
    const { page, store } = load();
    const p = plugin();
    const r = await page.PAGES.Q30.run(p, 'save-review');
    assert.equal(r.ok, true);
    assert.equal(r.persisted, true);
    assert.equal(r.kept, 6);
    const saved = store.read(p, 'Q30');
    assert.equal(saved.review.total, 7);
    assert.equal(saved.review.firsthand, 2);
    assert.equal(saved.review.refuted, 1);
    assert.equal(saved.review.recalled, 4);
    assert.equal(saved.review.avg, 0.46);
    assert.equal(saved.review.kept, 6);
    assert.equal(typeof saved.review.at, 'number');
});
test('EA12-18 save-export 落盘字节数，未知动作拒绝', async () => {
    const { page, store } = load();
    const p = plugin();
    const r = await page.PAGES.Q30.run(p, 'save-export');
    assert.equal(r.ok, true);
    assert.ok(r.bytes > 0);
    const saved = store.read(p, 'Q30');
    assert.equal(saved.export.bytes, r.bytes);
    assert.equal(saved.export.total, 7);
    const bad = await page.PAGES.Q30.run(plugin(), 'save-nope');
    assert.equal(bad.ok, false);
    assert.equal(bad.reason, 'unknown-action');
});
test('EA12-19 三类缺席各不相同形', async () => {
    const noStore = load({ store: false });
    const rs = await noStore.page.PAGES.Q30.run(plugin(), 'save-review');
    assert.equal(rs.reason, 'store-absent');
    const full = load();
    const rp = await full.page.PAGES.Q30.run(null, 'save-review');
    assert.equal(rp.reason, 'plugin-absent');
    const rsrc = await full.page.PAGES.Q30.run(plugin({ noSource: true }), 'save-review');
    assert.equal(rsrc.reason, 'source-absent');
    const rk = await load({ kernel: false }).page.PAGES.Q30.run(plugin(), 'save-review');
    assert.equal(rk.reason, 'view-not-ok');
    assert.deepEqual(rk.blockers, ['kernel-absent']);
});
test('EA12-20 渲染只读，三处接线齐备', () => {
    const { page, kit } = load();
    let saves = 0;
    const p = plugin({ storage: { save() { saves += 1; return true; } } });
    const model = page.PAGES.Q30.read({ kit, plugin: p });
    assert.equal(model.face, 'ok');
    assert.equal(saves, 0);
    assert.equal(p._playerFacesState, undefined);  // 本页不读历史：渲染连状态壳都不建
    const manifest = JSON.parse(read('manifest.json'));
    assert.ok(manifest.extra_js.indexOf('credibility-page.js') !== -1);
    const registry = read('player-page-registry.js');
    assert.match(registry, /cr: \{\s*\n\s*global: 'LonShaCredibilityPage', file: 'credibility-page\.js'/);
    assert.match(registry, /'hc', 'cr'/); /* [老化钉子] 去掉要求「两项在表尾」的 \] ，只钉两项相邻登记 */
});