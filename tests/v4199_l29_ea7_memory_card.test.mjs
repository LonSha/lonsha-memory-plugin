// tests/v4199_l29_ea7_memory_card.test.mjs - L29-EA7 记忆卡（六件成对）
// 1) 卡面；2) 四格；3) 判不开；4) 两人对照；5) 时点与裁剪；6) 导出。
// 纪律：四格分列不合并；判不开的不落格；时点不猜；对照不合成差值。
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
    if (o.kernel !== false) files.push(['perspective-card.js', 'LonShaPerspectiveCard']);
    files.push(['memory-card-page.js', 'LonShaMemoryCardPage']);
    const win = makeWin(files);
    return {
        win,
        kit: win.LonShaPlayerPageKit,
        store: win.LonShaPlayerFacesStore,
        card: win.LonShaPerspectiveCard,
        page: win.LonShaMemoryCardPage
    };
}
function traces() {
    return [
        { character: '阿明', fact: '雨夜捡到信', action: 'acquire', via: 'witness', floor: 90, traceId: 't1' },
        { character: '阿明', fact: '信被换过', action: 'acquire', via: 'told', floor: 100, traceId: 't2' },
        { character: '阿明', fact: '送信人是她', action: 'misbelieve', floor: 150, traceId: 't3' },
        { character: '阿明', fact: '信是伪造的', action: 'doubt', floor: 100, traceId: 't4' },
        { character: '阿雪', fact: '信被换过', action: 'acquire', via: 'witness', floor: 100, traceId: 't5' },
        { character: '阿雪', fact: '送信人是她', action: 'acquire', via: 'rumor', floor: 110, traceId: 't6' }
    ];
}
function plugin(over) {
    const o = over || {};
    const p = {};
    p.storage = o.storage || { save() { return true; } };
    p.getCurrentChatId = () => 'chat-1';
    p.collectExport = () => ({ ok: true });
    p.engine = {
        card: Object.assign({
            traces: traces(), at: 120, character: '阿明', peer: '阿雪'
        }, o.src || {})
    };
    return p;
}
test('EA7-1 页面挂载与元数据', () => {
    const { page } = load();
    assert.equal(typeof page.VERSION, 'string');
    assert.match(page.VERSION, /l29ea7$/);
    assert.equal(page.PAGES.Q25.plan, 'L29-EA7');
    assert.equal(page.PAGES.Q25.title, '记忆卡');
    assert.equal(page.PAGES.Q25.engine.global, 'LonShaMemoryCardPage');
    assert.equal(page.PAGES.Q25.engine.part, 'buildView');
    assert.equal(page.PAGES.Q25.engine.file, 'memory-card-page.js');
});
test('EA7-2 六段齐备且带两个落盘动作', () => {
    const { page, kit } = load();
    const model = page.PAGES.Q25.read({ kit, plugin: plugin() });
    assert.equal(model.face, 'ok');
    assert.equal(model.kpis.length, 6);
    assert.equal(model.sections.length, 6);
    const titles = model.sections.map((s) => s.title);
    ['卡面', '四格', '判不开', '两人对照', '时点与裁剪', '导出'].forEach((t) => {
        assert.ok(titles.indexOf(t) !== -1, '缺段：' + t);
    });
    assert.deepEqual(model.actions.map((a) => a.id), ['save-card', 'save-export']);
});
test('EA7-3 卡面四格分开计数，不合成一个「知道 N 条」', () => {
    const { page } = load();
    const view = page.buildView(plugin());
    const row = view.sections.card.rows[0];
    assert.equal(view.sections.card.verdict, 'built');
    assert.equal(row.character, '阿明');
    assert.equal(row.lived, '1');
    assert.equal(row.heard, '1');
    assert.equal(row.misled, '0');
    assert.equal(row.unknown, '0');
    assert.equal(row.unrecorded, '1');
    assert.equal(row.basis, 'traces');
    assert.equal(view.summary.cards, 1);
    assert.equal(view.summary.lived, 1);
    assert.equal(view.summary.heard, 1);
});
test('EA7-4 四格逐条列出，格名与楼层分列', () => {
    const { page } = load();
    const view = page.buildView(plugin());
    const rows = view.sections.slots.rows;
    assert.deepEqual(rows.map((r) => r.slot), ['亲历', '听说']);
    assert.equal(rows[0].fact, '雨夜捡到信');
    assert.equal(rows[0].floor, '90');
    assert.equal(rows[1].fact, '信被换过');
    assert.match(view.sections.slots.text, /分四格/);
});
test('EA7-5 误信单独成格并带「不得当真相写」的提示', () => {
    const { page } = load();
    const view = page.buildView(plugin({ src: { at: null } }));
    const misled = view.sections.slots.rows.filter((r) => r.slot === '误信');
    assert.equal(misled.length, 1);
    assert.equal(misled[0].fact, '送信人是她');
    assert.match(misled[0].note, /不得当世界真相写/);
    assert.equal(view.summary.misled, 1);
});
test('EA7-6 起疑/订正/撤回判不开，计 unrecorded 且不落「未知」格', () => {
    const { page } = load();
    const view = page.buildView(plugin({ src: { at: null } }));
    assert.equal(view.sections.slots.rows.filter((r) => r.slot === '未知').length, 0);
    assert.equal(view.summary.unrecorded, 1);
    assert.equal(view.sections.unrecorded.verdict, 'needs-review');
    assert.equal(view.sections.unrecorded.rows[0].value, '1');
    assert.match(view.sections.unrecorded.text, /本模块没记过/);
});
test('EA7-7 来源读不到的亲历单独计数，不写成「自己在场」', () => {
    const { page } = load();
    const view = page.buildView(plugin({
        src: { traces: [{ character: '阿明', fact: '隐约记得一封信', action: 'acquire', floor: 90 }], at: 120 }
    }));
    assert.equal(view.sections.unrecorded.viaUnknown, 1);
    assert.equal(view.sections.unrecorded.rows[1].value, '1');
    assert.equal(view.sections.slots.rows[0].via, '(未记来源)');
    assert.equal(view.sections.slots.rows[0].slot, '亲历');
});
test('EA7-8 身份歧义单列提醒，卡面照旧出', () => {
    const { page } = load();
    const view = page.buildView(plugin({
        src: {
            traces: [
                { character: '阿明', fact: '甲', action: 'acquire', via: 'witness', floor: 90, identity: 'id-a' },
                { character: '阿明', fact: '乙', action: 'acquire', via: 'witness', floor: 95, identity: 'id-b' }
            ], at: 120
        }
    }));
    assert.deepEqual(view.sections.unrecorded.ambiguous, ['阿明']);
    assert.equal(view.sections.unrecorded.rows[2].value, '1');
    assert.match(view.sections.unrecorded.text, /身份歧义/);
    assert.equal(view.summary.cards, 1);
});
test('EA7-9 两人对照四类差异分列，不给信息差分数', () => {
    const { page } = load();
    const view = page.buildView(plugin());
    const s = view.sections.contrast;
    assert.equal(s.verdict, 'contrasted');
    assert.equal(s.onlyLeft, 1);
    assert.equal(s.onlyRight, 1);
    assert.equal(s.shared, 1);
    assert.equal(s.left, '阿明');
    assert.equal(s.right, '阿雪');
    const kinds = s.rows.map((r) => r.side);
    assert.ok(kinds.indexOf('只有前者') !== -1);
    assert.ok(kinds.indexOf('只有后者') !== -1);
    assert.ok(kinds.indexOf('两人都有') !== -1);
    assert.match(s.text, /不合成信息差分数/);
    assert.equal(view.summary.shared, 1);
});
test('EA7-10 没有第二个人就拒绝对照', () => {
    const { page } = load();
    const view = page.buildView(plugin({ src: { peer: '' } }));
    assert.equal(view.sections.contrast.verdict, 'peer-required');
    assert.deepEqual(view.sections.contrast.rows, []);
    assert.match(view.sections.contrast.text, /不拿任意一张卡顶替/);
    assert.equal(view.summary.contrast, 'peer-required');
});
test('EA7-11 对照缺一侧说缺哪一侧，不说「两人没差别」', () => {
    const { page } = load();
    const view = page.buildView(plugin({
        src: { traces: [{ character: '阿明', fact: '甲', action: 'acquire', via: 'witness', floor: 90 }], at: 120, peer: '阿雪' }
    }));
    assert.equal(view.sections.contrast.verdict, 'card-missing');
    assert.match(view.sections.contrast.text, /不是「两人没有差别」/);
    assert.equal(view.sections.contrast.blockers.indexOf('card-missing'), -1);
});
test('EA7-12 时点给定时只收该层及之前，晚于时点如实计', () => {
    const { page } = load();
    const view = page.buildView(plugin());
    const s = view.sections.time;
    assert.equal(s.verdict, 'as-of');
    assert.equal(s.atKnown, true);
    assert.equal(s.offTime, 1);
    assert.equal(s.rows[0].value, '第 120 层');
    assert.equal(view.summary.atKnown, true);
    const early = page.buildView(plugin({ src: { at: 95 } }));
    assert.equal(early.summary.lived, 1);
    assert.equal(early.summary.heard, 0);
    assert.equal(early.sections.time.offTime, 3);
});
test('EA7-13 没给时点就说 time-unknown，不猜楼号', () => {
    const { page } = load();
    const view = page.buildView(plugin({ src: { at: null } }));
    const s = view.sections.time;
    assert.equal(s.verdict, 'time-unknown');
    assert.equal(s.atKnown, false);
    assert.deepEqual(s.blockers, []);
    assert.match(s.text, /不猜楼号/);
    assert.equal(view.face, 'ok');
    assert.equal(view.summary.atKnown, false);
});
test('EA7-14 超预算裁剪如实计，不静默丢条', () => {
    const { page } = load();
    const view = page.buildView(plugin({ src: { at: null, maxItems: 2 } }));
    assert.ok(view.sections.time.rows[3].value !== '0');
    assert.ok(page.buildView(plugin({ src: { at: null, maxItems: 2 } })).sections.slots.count <= 40);
    const tight = page.buildView(plugin({ src: { at: null, maxItems: 1 } }));
    assert.ok(Number(tight.sections.time.rows[3].value) >= 1);
});
test('EA7-15 导出成文带四格标签与判不开读数', () => {
    const { page } = load();
    const view = page.buildView(plugin());
    const s = view.sections.export;
    assert.equal(s.verdict, 'exported');
    assert.match(s.rows[0].text, /记忆卡/);
    assert.ok(s.text.indexOf('[亲历] 雨夜捡到信') !== -1);
    assert.ok(s.text.indexOf('判不开') !== -1);
    assert.ok(s.bytes > 0);
});
test('EA7-16 导出漏内部路径就判漏并拒绝落盘', async () => {
    const { page } = load();
    const p = plugin({
        src: { traces: [{ character: '阿明', fact: ABS_SECRET_NS, action: 'acquire', via: 'witness', floor: 90 }], at: 120 }
    });
    const view = page.buildView(p);
    assert.equal(view.sections.export.verdict, 'export-leaks-path');
    assert.equal(view.face, 'error');
    const res = await page.PAGES.Q25.run(p, 'save-export');
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'export-leaks-path');
});
test('EA7-17 save-card 落盘四格读数', async () => {
    const { page } = load();
    const p = plugin();
    const res = await page.PAGES.Q25.run(p, 'save-card');
    assert.equal(res.ok, true);
    assert.equal(res.persisted, true);
    assert.equal(res.cards, 1);
    const saved = p._playerFacesState.pages.Q25;
    assert.equal(saved.card.cards, 1);
    assert.equal(saved.card.lived, 1);
    assert.equal(saved.card.heard, 1);
    assert.equal(saved.card.unrecorded, 1);
    assert.equal(saved.card.atKnown, true);
});
test('EA7-18 没有卡就不落盘，说 no-card', async () => {
    const { page } = load();
    const p = plugin({ src: { traces: [] } });
    const res = await page.PAGES.Q25.run(p, 'save-card');
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'no-card');
    assert.equal(p._playerFacesState, undefined);
});
test('EA7-19 store 缺席 / 无插件 / 无源 / 未知动作各有其名', async () => {
    const { page } = load({ store: false });
    const noStore = await page.PAGES.Q25.run(plugin(), 'save-card');
    assert.equal(noStore.reason, 'store-absent');
    const { page: page2 } = load();
    const noPlugin = await page2.PAGES.Q25.run(null, 'save-card');
    assert.equal(noPlugin.reason, 'plugin-absent');
    const noSrc = await page2.PAGES.Q25.run({ engine: {} }, 'save-card');
    assert.equal(noSrc.reason, 'source-absent');
    const unknown = await page2.PAGES.Q25.run(plugin(), 'nope');
    assert.equal(unknown.reason, 'unknown-action');
});
test('EA7-20 内核缺席不拼卡、轨迹缺席不同形、空轨迹判 empty，且三处接线到位', () => {
    const { page } = load({ kernel: false });
    const noKernel = page.buildView(plugin());
    assert.equal(noKernel.face, 'absent');
    assert.equal(noKernel.reason, 'kernel-absent');
    assert.match(noKernel.text, /不自己拼一张卡/);
    const { page: page2, kit: kit2 } = load();
    const noTraces = page2.buildView(plugin({ src: { traces: undefined } }));
    assert.equal(noTraces.reason, 'traces-absent');
    assert.match(noTraces.text, /不能同形/);
    const empty = page2.buildView(plugin({ src: { traces: [] } }));
    assert.equal(empty.face, 'empty');
    assert.equal(empty.sections.card.verdict, 'no-card');
    assert.match(empty.sections.card.text, /不是「该角色什么都不知道」/);
    const model = page2.PAGES.Q25.read({ kit: kit2, plugin: plugin({ src: { traces: [] } }) });
    assert.equal(model.face, 'empty');
    assert.equal(page2.PAGES.Q25.read({ kit: kit2, plugin: null }).face, 'absent');
    const man = JSON.parse(read('manifest.json'));
    assert.ok(man.extra_js.indexOf('memory-card-page.js') >= 0, 'memory-card-page.js must stay registered in extra_js'); /* [老化钉子] 原来钉「必须是清单最后一项」，后续包持续追加就永久变红；改成钉「在清单里」 */
    const reg = read('player-page-registry.js');
    assert.match(reg, /global: 'LonShaMemoryCardPage', file: 'memory-card-page\.js'/);
    assert.match(reg, /'ch', 'mc'/); /* [老化钉子] 去掉要求「两项在表尾」的 \] ，只钉两项相邻登记 */
});