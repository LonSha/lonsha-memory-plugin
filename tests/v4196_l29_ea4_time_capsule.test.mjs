// tests/v4196_l29_ea4_time_capsule.test.mjs - L29-EA4 时间胶囊（六件成对）
// 1) 前进一帧；2) 自动播放；3) 暂停；4) 持久位置；5) 目录；6) 恢复。
// 纪律：没游标就说没游标；到尽头就说尽头；暂停期间一格不动；位置不一致列红；渲染不落盘。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './_iife_load.mjs';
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
/* 夹具：三个 owner + 回放内核 + 本页，全走同一份源码（恢复段是真回放）。 */
function load(opts) {
    const o = opts || {};
    const files = [
        ['player-page-kit.js', 'LonShaPlayerPageKit']
    ];
    if (o.store !== false) files.push(['player-faces-store.js', 'LonShaPlayerFacesStore']);
    if (o.projection !== false) files.push(['pov-projection.js', 'LonShaPovProjection']);
    files.push(['knowledge-relay-chain.js', 'LonShaKnowledgeRelayChain']);
    files.push(['temporal-validity-workflow.js', 'LonShaTemporalValidity']);
    if (o.kernel !== false) files.push(['character-memory-replay.js', 'LonShaCharacterMemoryReplay']);
    files.push(['time-capsule-page.js', 'LonShaTimeCapsulePage']);
    const win = makeWin(files);
    return {
        win,
        kit: win.LonShaPlayerPageKit,
        store: win.LonShaPlayerFacesStore,
        replay: win.LonShaCharacterMemoryReplay,
        page: win.LonShaTimeCapsulePage
    };
}
const pov = (over) => Object.assign({
    id: 'pov-90', owner: 'Alice', content: 'Alice found a sealed letter.',
    floor: 90, experienceRef: 'experience-90'
}, over || {});
const belief = (over) => Object.assign({
    traceId: 'trace-1', character: 'Alice', fact: 'The letter was forged.',
    action: 'misbelieve', floor: 90, experienceRef: 'experience-90'
}, over || {});
const corrected = (over) => Object.assign({
    traceId: 'trace-2', character: 'Alice', fact: 'The letter was forged.',
    action: 'correct', floor: 120, experienceRef: 'experience-90'
}, over || {});
function frames() {
    // 故意乱序落盘：页面必须自己排成时间序。
    return [
        { floor: 120, label: '封口裂开' },
        { floor: 90, label: '雨夜拾信' },
        { floor: 150, label: '字迹对不上' }
    ];
}
function plugin(over) {
    const o = over || {};
    const p = {};
    p.storage = o.storage || { save() { return true; } };
    p.getCurrentChatId = () => 'chat-1';
    p.collectExport = () => ({ ok: true });
    p.engine = {
        capsule: Object.assign({
            frames: frames(),
            cursor: 120,
            paused: false,
            saved: 120,
            viewer: 'Alice',
            input: { povs: [pov()], traces: [belief(), corrected()] }
        }, o.src || {})
    };
    if (o.engine !== undefined) p.engine = o.engine;
    return p;
}
test('EA4-1 页面挂载与元数据', () => {
    const { page } = load();
    assert.equal(typeof page.VERSION, 'string');
    assert.match(page.VERSION, /l29ea4$/);
    assert.equal(page.PAGES.Q22.plan, 'L29-EA4');
    assert.equal(page.PAGES.Q22.title, '时间胶囊');
    assert.equal(page.PAGES.Q22.engine.global, 'LonShaTimeCapsulePage');
    assert.equal(page.PAGES.Q22.engine.part, 'buildView');
    assert.equal(page.PAGES.Q22.engine.file, 'time-capsule-page.js');
});
test('EA4-2 六段齐备且带三个落盘动作', () => {
    const { page, kit } = load();
    const model = page.PAGES.Q22.read({ kit, plugin: plugin() });
    assert.equal(model.face, 'ok');
    assert.equal(model.kpis.length, 6);
    assert.equal(model.sections.length, 6);
    const titles = model.sections.map((s) => s.title);
    ['前进一帧', '自动播放', '暂停', '持久位置', '目录', '恢复'].forEach((t) => {
        assert.ok(titles.indexOf(t) !== -1, '缺段：' + t);
    });
    assert.deepEqual(model.actions.map((a) => a.id), ['save-position', 'save-step', 'save-pause']);
});
test('EA4-3 帧表按楼层排序，读不到楼层的帧单列不进时间序', () => {
    const { page } = load();
    const view = page.buildView(plugin({
        src: { frames: [{ floor: 150, label: 'c' }, { label: '没有楼层' }, { floor: 90, label: 'a' }, null] }
    }));
    assert.equal(view.face, 'ok');
    assert.deepEqual(view.sections.toc.rows.map((r) => r.floor), ['90', '150']);
    assert.equal(view.sections.toc.floorless, 1);
    assert.equal(view.sections.toc.malformed, 1);
    assert.equal(view.sections.toc.count, 2);
    assert.deepEqual(view.sections.toc.blockers, []);
    assert.match(view.sections.toc.text, /读不到楼层 1 条、畸形 1 条/);
});
test('EA4-4 没游标说没游标，越过最后一帧说尽头（不吸附）', () => {
    const { page } = load();
    const noCursor = page.buildView(plugin({ src: { cursor: null } }));
    assert.equal(noCursor.sections.step.verdict, 'cursor-required');
    assert.equal(noCursor.sections.autoplay.verdict, 'cursor-required');
    assert.equal(noCursor.sections.restore.verdict, 'cursor-required');
    const atEnd = page.buildView(plugin({ src: { cursor: 150 } }));
    assert.equal(atEnd.sections.step.verdict, 'at-end');
    assert.equal(atEnd.sections.step.remain, 0);
    assert.match(atEnd.sections.step.text, /最后一帧/);
    assert.match(atEnd.sections.step.text, /没有下一格/);
});
test('EA4-5 前进一帧报下一格与剩余帧数', () => {
    const { page } = load();
    const view = page.buildView(plugin({ src: { cursor: 90 } }));
    const s = view.sections.step;
    assert.equal(s.verdict, 'stepped');
    assert.equal(s.next.floor, 120);
    assert.equal(s.remain, 2);
    assert.equal(s.rows.length, 3);
    assert.match(s.rows[2].value, /2 帧/);
    assert.equal(view.summary.step, 'stepped');
});
test('EA4-6 暂停时自动播放一格都不放', () => {
    const { page } = load();
    const view = page.buildView(plugin({ src: { paused: true } }));
    const s = view.sections.autoplay;
    assert.equal(s.verdict, 'paused');
    assert.equal(s.steps, 0);
    assert.match(s.text, /暂停不是「慢一点」/);
    assert.equal(view.sections.pause.paused, true);
    assert.match(view.sections.pause.rows[1].value, /不能/);
    assert.equal(view.summary.paused, true);
});
test('EA4-7 自动播放默认 3 帧，放不下就停在尽头并标 hitEnd', () => {
    const { page } = load();
    const wide = page.buildView(plugin({ src: { cursor: 90, maxSteps: 9 } }));
    assert.equal(wide.sections.autoplay.steps, 2);
    assert.equal(wide.sections.autoplay.hitEnd, true);
    assert.equal(wide.sections.autoplay.to, 150);
    const narrow = page.buildView(plugin({
        src: { cursor: 90, maxSteps: 1, frames: [{ floor: 90 }, { floor: 120 }, { floor: 150 }, { floor: 180 }] }
    }));
    assert.equal(narrow.sections.autoplay.steps, 1);
    assert.equal(narrow.sections.autoplay.hitEnd, false);
    assert.equal(narrow.sections.autoplay.remain, 3);
    const dflt = page.buildView(plugin({
        src: { cursor: 90, frames: [{ floor: 90 }, { floor: 100 }, { floor: 110 }, { floor: 120 }, { floor: 130 }] }
    }));
    assert.equal(dflt.sections.autoplay.steps, 3);
    assert.equal(dflt.sections.autoplay.to, 120);
});
test('EA4-8 位置四态分开说，不一致列红不静默覆盖', () => {
    const { page } = load();
    const match = page.buildView(plugin({ src: { cursor: 120, saved: 120 } }));
    assert.equal(match.sections.position.verdict, 'match');
    assert.deepEqual(match.sections.position.blockers, []);
    const differs = page.buildView(plugin({ src: { cursor: 120, saved: 90 } }));
    assert.equal(differs.sections.position.verdict, 'differs');
    assert.equal(differs.sections.position.face, 'error');
    assert.equal(differs.face, 'error');
    assert.ok(differs.summary.blockers.indexOf('position-differs') !== -1);
    assert.match(differs.sections.position.text, /不静默覆盖/);
    const stored = page.buildView(plugin({ src: { cursor: 120, saved: null } }));
    assert.equal(stored.sections.position.verdict, 'stored-absent');
    assert.match(stored.sections.position.text, /不是「位置对上了」/);
    const host = page.buildView(plugin({ src: { cursor: null, saved: 120 } }));
    assert.equal(host.sections.position.verdict, 'host-absent');
    assert.match(host.sections.position.text, /不是「位置一致」/);
});
test('EA4-9 目录逐帧列出、当前格打标、重复楼层列红', () => {
    const { page } = load();
    const view = page.buildView(plugin({ src: { cursor: 120 } }));
    const rows = view.sections.toc.rows;
    assert.equal(rows.length, 3);
    assert.deepEqual(rows.map((r) => r.index), ['1', '2', '3']);
    assert.equal(rows[1].here, '当前');
    assert.equal(rows[0].here, '');
    assert.match(rows[0].label, /雨夜拾信/);
    assert.match(rows[1].label, /封口裂开/);
    const dup = page.buildView(plugin({ src: { frames: [{ floor: 90 }, { floor: 90 }] } }));
    assert.ok(dup.sections.toc.blockers.indexOf('frames-duplicated') !== -1);
    assert.equal(dup.sections.toc.face, 'error');
});
test('EA4-10 恢复走真回放：ok 说可恢复，非 ok 说状态名', () => {
    const { page } = load();
    const ok = page.buildView(plugin({ src: { cursor: 120 } }));
    assert.equal(ok.sections.restore.verdict, 'restored');
    assert.ok(ok.sections.restore.included >= 1);
    assert.match(ok.sections.restore.text, /恢复成功/);
    const blankPov = page.buildView(plugin({
        src: { cursor: 120, input: { povs: [], traces: [] } }
    }));
    assert.notEqual(blankPov.sections.restore.verdict, 'restored');
    assert.ok(blankPov.sections.restore.blockers.length >= 1);
    assert.match(blankPov.sections.restore.text, /不是「这一格没有记忆」/);
});
test('EA4-11 内核缺席、帧表缺席、源缺席各有其名', () => {
    const { page } = load({ kernel: false });
    const noKernel = page.buildView(plugin({ src: { cursor: 120 } }));
    assert.equal(noKernel.sections.restore.verdict, 'kernel-absent');
    assert.equal(noKernel.face, 'error');
    const { page: page2, kit: kit2 } = load();
    const noFrames = page2.buildView(plugin({ src: { frames: undefined } }));
    assert.equal(noFrames.face, 'absent');
    assert.equal(noFrames.reason, 'frames-absent');
    assert.match(noFrames.text, /空表与「没加载」不能同形/);
    const noSrc = page2.buildView({ engine: {} });
    assert.equal(noSrc.reason, 'source-absent');
    const noPlugin = page2.PAGES.Q22.read({ kit: kit2, plugin: null });
    assert.equal(noPlugin.face, 'absent');
});
test('EA4-12 空帧表判 empty，不当作播完了', () => {
    const { page, kit } = load();
    const view = page.buildView(plugin({ src: { frames: [] } }));
    assert.equal(view.face, 'empty');
    assert.equal(view.reason, 'no-frame');
    assert.match(view.text, /空目录不是「播完了」/);
    const model = page.PAGES.Q22.read({ kit, plugin: plugin({ src: { frames: [] } }) });
    assert.equal(model.face, 'empty');
});
test('EA4-13 渲染无副作用：同输入两次同结果、不动帧表与游标、不写落盘状态', () => {
    const { page } = load();
    const p = plugin();
    const before = JSON.stringify(p.engine.capsule);
    const a = page.buildView(p);
    const b = page.buildView(p);
    assert.equal(JSON.stringify(a), JSON.stringify(b));
    assert.equal(JSON.stringify(p.engine.capsule), before);
    assert.equal(p._playerFacesState, undefined);
    assert.equal(a.sections.toc.count, 3);
});
test('EA4-14 save-position 落盘当前游标', async () => {
    const { page } = load();
    const p = plugin({ src: { cursor: 120 } });
    const res = await page.PAGES.Q22.run(p, 'save-position');
    assert.equal(res.ok, true);
    assert.equal(res.persisted, true);
    assert.equal(res.floor, 120);
    const saved = p._playerFacesState && p._playerFacesState.pages && p._playerFacesState.pages.Q22;
    assert.ok(saved, '落盘状态必须挂在原插件对象上');
    assert.equal(saved.position.floor, 120);
    assert.equal(saved.position.frames, 3);
});
test('EA4-15 save-position 没游标就拒，不瞎存一层', async () => {
    const { page } = load();
    const res = await page.PAGES.Q22.run(plugin({ src: { cursor: null } }), 'save-position');
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'cursor-required');
    assert.equal(res.persisted, false);
});
test('EA4-16 save-step 落盘的是下一帧楼层', async () => {
    const { page } = load();
    const p = plugin({ src: { cursor: 90 } });
    const res = await page.PAGES.Q22.run(p, 'save-step');
    assert.equal(res.ok, true);
    assert.equal(res.floor, 120);
    const saved = p._playerFacesState.pages.Q22;
    assert.equal(saved.position.floor, 120);
});
test('EA4-17 save-step 到尽头就拒，理由原样报出', async () => {
    const { page } = load();
    const res = await page.PAGES.Q22.run(plugin({ src: { cursor: 150 } }), 'save-step');
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'at-end');
});
test('EA4-18 save-pause 落盘暂停状态', async () => {
    const { page } = load();
    const p = plugin({ src: { paused: true } });
    const res = await page.PAGES.Q22.run(p, 'save-pause');
    assert.equal(res.ok, true);
    assert.equal(res.paused, true);
    assert.equal(p._playerFacesState.pages.Q22.pause.paused, true);
});
test('EA4-19 取不到 store / 没有插件 / 未知动作各有其名', async () => {
    const { page } = load({ store: false });
    const noStore = await page.PAGES.Q22.run(plugin(), 'save-position');
    assert.equal(noStore.ok, false);
    assert.equal(noStore.reason, 'store-absent');
    const { page: page2 } = load();
    const noPlugin = await page2.PAGES.Q22.run(null, 'save-position');
    assert.equal(noPlugin.reason, 'plugin-absent');
    const noSrc = await page2.PAGES.Q22.run({ engine: {} }, 'save-position');
    assert.equal(noSrc.reason, 'source-absent');
    const unknown = await page2.PAGES.Q22.run(plugin(), 'nope');
    assert.equal(unknown.ok, false);
    assert.equal(unknown.reason, 'unknown-action');
    const blank = await page2.PAGES.Q22.run(plugin({ src: { frames: undefined } }), 'save-position');
    assert.equal(blank.reason, 'view-not-ok');
});
test('EA4-20 动作面与三处接线（manifest / registry / list）', () => {
    const { page } = load();
    assert.deepEqual(Object.keys(page.PAGES), ['Q22']);
    assert.deepEqual(Object.keys(page.PAGES.Q22).sort(),
        ['engine', 'id', 'plan', 'read', 'run', 'title'].sort());
    const man = JSON.parse(read('manifest.json'));
    assert.ok(man.extra_js.indexOf('time-capsule-page.js') >= 0, 'time-capsule-page.js must stay registered in extra_js'); /* [老化钉子] 原来钉「必须是清单最后一项」，后续包持续追加就永久变红；改成钉「在清单里」 */
    const reg = read('player-page-registry.js');
    assert.match(reg, /global: 'LonShaTimeCapsulePage', file: 'time-capsule-page\.js'/);
    assert.match(reg, /'rt', 'tc'/); /* [老化钉子] 去掉要求「两项在表尾」的 \] ，只钉两项相邻登记 */
});
