// tests/v4193_l29_ea1_replay.test.mjs - L29-EA1 历史注入回放（六件成对）
// 1) 按楼回放；2) 来源标注；3) 裁剪对比；4) 双时间对照；5) 导出；6) 只读边界。
// 纪律：缺楼层/缺视角不许冒充「这层是空的」；渲染不许有副作用；预算只能单调。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './_iife_load.mjs';

/* [P1 位置无关] 这些绝对路径只用于「文本里真出现绝对路径」的被测场景，
 * 运行时拼出来，源码里不留 /home/ 字面量（scan_cross_repo_binding P1）。 */
const ABS_HOME = ['', 'home', 'user'].join('/');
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
/* 夹具：三个 owner + 回放内核 + 本页，全走同一份源码（不为测试另写实现）。 */
function load(opts) {
    const o = opts || {};
    const files = [
        ['player-page-kit.js', 'LonShaPlayerPageKit'],
        ['player-faces-store.js', 'LonShaPlayerFacesStore']
    ];
    if (o.projection !== false) files.push(['pov-projection.js', 'LonShaPovProjection']);
    files.push(['knowledge-relay-chain.js', 'LonShaKnowledgeRelayChain']);
    files.push(['temporal-validity-workflow.js', 'LonShaTemporalValidity']);
    if (o.kernel !== false) files.push(['character-memory-replay.js', 'LonShaCharacterMemoryReplay']);
    files.push(['replay-page.js', 'LonShaReplayPage']);
    const win = makeWin(files);
    return {
        win,
        kit: win.LonShaPlayerPageKit,
        store: win.LonShaPlayerFacesStore,
        replay: win.LonShaCharacterMemoryReplay,
        page: win.LonShaReplayPage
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
function plugin(over) {
    const o = over || {};
    const p = {};
    p.storage = o.storage || { save() { return true; } };
    p.getCurrentChatId = () => 'chat-1';
    p.collectExport = () => ({ ok: true });
    p.engine = {
        replay: Object.assign({
            input: { povs: [pov()], traces: [belief(), corrected()] },
            viewer: 'Alice',
            at: 120
        }, o.src || {})
    };
    return p;
}
function fakeRes(over) {
    return Object.assign({
        kind: 'character_memory_replay', version: 1, state: 'ok', face: 'character-memory-replay',
        viewer: 'Alice', at: 120, entries: [], excludedReasons: [],
        text: '', counts: { input: 0, included: 0, excluded: 0, truncated: 0 }, writesNothing: true
    }, over || {});
}

test('EA1-1 页面挂载与元数据', () => {
    const { page } = load();
    assert.equal(typeof page.VERSION, 'string');
    assert.match(page.VERSION, /l29ea1$/);
    assert.equal(page.PAGES.Q19.plan, 'L29-EA1');
    assert.equal(page.PAGES.Q19.engine.global, 'LonShaReplayPage');
    assert.equal(page.PAGES.Q19.engine.file, 'replay-page.js');
    assert.equal(page.PAGES.Q19.title, '历史注入回放');
});

test('EA1-2 六段齐备且带两个落盘动作', () => {
    const { page, kit } = load();
    const model = page.PAGES.Q19.read({ kit, plugin: plugin() });
    assert.equal(model.face, 'ok');
    assert.equal(model.kpis.length, 6);
    assert.equal(model.sections.length, 7);
    const titles = model.sections.map((s) => s.title);
    ['按楼回放', '来源标注', '排除原因', '裁剪对比', '双时间对照', '导出', '只读边界'].forEach((t) => {
        assert.ok(titles.indexOf(t) !== -1, '缺段：' + t);
    });
    assert.deepEqual(model.actions.map((a) => a.id), ['save-replay', 'save-export']);
});

test('EA1-3 按楼回放给出经历楼层与回放楼层', () => {
    const { page } = load();
    const v = page.buildView(plugin());
    assert.equal(v.face, 'ok');
    assert.equal(v.summary.state, 'ok');
    assert.equal(v.summary.included, 1);
    assert.equal(v.sections.byFloor.rows[0].expFloor, 90);
    assert.equal(v.sections.byFloor.rows[0].curFloor, 120);
    assert.match(v.sections.byFloor.text, /第90层/);
    assert.equal(v.sections.byFloor.future, 0);
});

test('EA1-4 缺楼层落 floor-required，不说成「这层没有记忆」', () => {
    const { page } = load();
    const v = page.buildView(plugin({ src: { at: null } }));
    assert.equal(v.face, 'absent');
    assert.equal(v.reason, 'floor-required');
    assert.match(v.text, /缺楼层不等于这一层空/);
    const noAt = plugin();
    delete noAt.engine.replay.at;
    assert.equal(page.buildView(noAt).reason, 'floor-required');
});

test('EA1-5 缺视角落 viewer-required，不拿全员视角顶替', () => {
    const { page } = load();
    const v = page.buildView(plugin({ src: { viewer: '' } }));
    assert.equal(v.face, 'absent');
    assert.equal(v.reason, 'viewer-required');
    assert.match(v.text, /全员视角/);
});

test('EA1-6 无回放源与无插件分别落 source-absent / absent', () => {
    const { page, kit } = load();
    const p = plugin();
    delete p.engine.replay;
    assert.equal(page.buildView(p).reason, 'source-absent');
    assert.equal(page.buildView({}).reason, 'source-absent');
    const m = page.PAGES.Q19.read({ kit, plugin: null });
    assert.equal(m.face, 'absent');
    assert.match(m.text, /不是「这一层没有记忆」/);
});

test('EA1-7 回放内核缺席落 kernel-absent', () => {
    const { page } = load({ kernel: false });
    const v = page.buildView(plugin());
    assert.equal(v.face, 'absent');
    assert.equal(v.reason, 'kernel-absent');
    assert.equal(v.summary.blockers[0], 'kernel-absent');
});

test('EA1-8 视角投影缺席落 projection-absent（不是空回放）', () => {
    const { page } = load({ projection: false });
    const v = page.buildView(plugin());
    assert.equal(v.face, 'absent');
    assert.equal(v.reason, 'projection-absent');
    assert.match(v.text, /LonShaPovProjection/);
});

test('EA1-9 来源标注带记忆层与两侧来源楼层', () => {
    const { page } = load();
    const v = page.buildView(plugin());
    const row = v.sections.source.rows[0];
    assert.equal(row.id, 'pov-90');
    assert.equal(row.layer, 'pov');
    assert.equal(row.expFloor, '90');
    assert.equal(row.curFloor, '120');
    assert.equal(row.later, 1);
    assert.equal(v.sections.source.unlabelled, 0);
});

test('EA1-10 别人的经历被排除且逐条写明原因', () => {
    const { page } = load();
    const v = page.buildView(plugin({
        src: { input: { povs: [pov(), pov({ id: 'pov-88', owner: 'Bob', floor: 88 })], traces: [belief(), corrected()] } }
    }));
    assert.equal(v.summary.included, 1);
    assert.ok(v.summary.excluded >= 1);
    const hit = v.sections.source.excluded.filter((x) => x.id === 'pov-88');
    assert.equal(hit.length, 1);
    assert.equal(hit[0].reason, 'viewer-mismatch');
});

test('EA1-11 紧预算裁掉的那条被点名，不是「无数据」', () => {
    const { page } = load();
    const v = page.buildView(plugin({ src: { budgets: [60, 1800] } }));
    assert.equal(v.face, 'ok');
    assert.equal(v.sections.trim.tightIncluded, 0);
    assert.equal(v.sections.trim.looseIncluded, 1);
    assert.deepEqual(v.sections.trim.lost, ['pov-90']);
    assert.equal(v.summary.trimLost, 1);
    assert.match(v.sections.trim.text, /pov-90/);
});

test('EA1-12 预算只能单调：紧预算不许多收，字数不许超预算', () => {
    const { page } = load();
    const v = page.buildView(plugin({ src: { budgets: [60, 1800] } }));
    const t = v.sections.trim;
    assert.ok(t.tightIncluded <= t.looseIncluded, '紧预算收进条数不得多于松预算');
    assert.deepEqual(t.gained, []);
    assert.ok(t.tightChars <= 60, '紧预算正文超预算：' + t.tightChars);
    assert.ok(t.looseChars <= 1800);
    assert.deepEqual(v.summary.blockers, []);
});

test('EA1-13 双时间对照分出「当时以为」与「后来知道」', () => {
    const { page } = load();
    const v = page.buildView(plugin());
    const rows = v.sections.twoTime.rows;
    assert.equal(rows.length, 2);
    assert.equal(rows[0].when, '当时以为');
    assert.equal(rows[0].floor, '90');
    assert.equal(rows[1].when, '后来知道');
    assert.equal(rows[1].floor, '120');
    assert.equal(v.sections.twoTime.drift, 0);
    assert.equal(v.summary.regress, 0);
});

test('EA1-14 后来的理解落回过去必须列红', () => {
    const { page } = load();
    const res = fakeRes({
        entries: [{
            factId: 'pov-90', memoryLayer: 'pov', originalExperience: '看见一封信',
            sourceFloors: { experience: 90, current: 120 },
            beliefAtTime: [], currentUnderstanding: [{ text: '信是伪造的', tier: 'knows', floor: 90 }],
            text: '- 第90层：看见一封信\n  后来知道（第90层）：信是伪造的'
        }],
        counts: { input: 1, included: 1, excluded: 0, truncated: 0 }
    });
    const s = page.twoTimeSection(res, { at: 120 });
    assert.equal(s.regress, 1);
    assert.ok(s.blockers.indexOf('later-written-back') !== -1);
    const over = fakeRes({
        entries: [{
            factId: 'pov-90', memoryLayer: 'pov', originalExperience: 'x',
            sourceFloors: { experience: 90, current: 120 },
            beliefAtTime: [], currentUnderstanding: [{ text: 'y', tier: 'knows', floor: 130 }],
            text: '- 第90层：x'
        }]
    });
    assert.ok(page.twoTimeSection(over, { at: 120 }).blockers.indexOf('later-from-future') !== -1);
});

test('EA1-15 结构化读数与导出正文漂移被抓', () => {
    const { page } = load();
    const res = fakeRes({
        entries: [{
            factId: 'pov-90', memoryLayer: 'pov', originalExperience: '看见一封信',
            sourceFloors: { experience: 90, current: 120 },
            beliefAtTime: ['信是伪造的'], currentUnderstanding: [{ text: '信是伪造的', tier: 'knows', floor: 120 }],
            text: '- 第90层：看见一封信'
        }]
    });
    const s = page.twoTimeSection(res, { at: 120 });
    assert.equal(s.drift, 2);
    assert.ok(s.blockers.indexOf('text-label-drift') !== -1);
});

test('EA1-16 导出可读、带表头、不漏内部通路', () => {
    const { page } = load();
    const v = page.buildView(plugin());
    const e = v.sections.exported;
    assert.deepEqual(e.problems, []);
    assert.ok(e.chars > 0);
    assert.match(e.text, /角色记忆回放/);
    assert.doesNotMatch(e.text, /\/home\/|\.js\b|undefined/);
    assert.equal(v.summary.exportChars, e.chars);
});

test('EA1-17 导出正文夹带内部通路必须被拒', () => {
    const { page } = load();
    const res = fakeRes({
        text: '〔角色记忆回放｜Alice截至第120层〕\n见 ' + ABS_HOME + '/lonsha-memory-plugin-fresh/character-memory-replay.js',
        counts: { input: 1, included: 1, excluded: 0, truncated: 0 }
    });
    const K = { buildReplay: () => res };
    const e = page.exportSection(K, { viewer: 'Alice', at: 120, input: {}, owners: {}, maxChars: null }, res);
    assert.ok(e.problems.indexOf('internal-leak') !== -1);
    assert.equal(e.face, 'error');
});

test('EA1-18 只读边界：自述不写 + 输入快照未变', () => {
    const { page } = load();
    const v = page.buildView(plugin());
    assert.equal(v.summary.writesNothing, true);
    assert.deepEqual(v.sections.readonly.blockers, []);
    assert.ok(v.sections.readonly.rows.some((r) => r.value === '未变'));
    const bad = page.readonlySection('a', 'b', { writesNothing: false, counts: {} });
    assert.equal(bad.face, 'error');
    assert.ok(bad.blockers.indexOf('input-mutated') !== -1);
    assert.ok(bad.blockers.indexOf('readonly-declared-false') !== -1);
});

test('EA1-19 渲染无副作用：同一输入连算两次同结果且不改输入', () => {
    const { page } = load();
    const p = plugin();
    const before = JSON.stringify(p.engine.replay.input);
    const a = JSON.stringify(page.buildView(p));
    const b = JSON.stringify(page.buildView(p));
    assert.equal(a, b, '同一 view 连算两次必须同结果');
    assert.equal(JSON.stringify(p.engine.replay.input), before, '渲染改了宿主的输入');
    assert.equal(p._playerFacesState, undefined, '渲染写了玩家页状态');
});

test('EA1-20 动作面与接线：落盘、未知动作、接线三处', async () => {
    const { page, kit, store } = load();
    const p = plugin();
    const r = await page.PAGES.Q19.run(p, 'save-replay');
    assert.equal(r.ok, true);
    assert.equal(r.included, 1);
    assert.equal(store.read(p, 'Q19').report.included, 1);
    const exp = await page.PAGES.Q19.run(p, 'save-export');
    assert.equal(exp.ok, true);
    assert.ok(exp.chars > 0);
    assert.match(store.read(p, 'Q19').exported.text, /角色记忆回放/);
    assert.equal((await page.PAGES.Q19.run(p, 'nope')).reason, 'unknown-action');
    const blocked = await page.PAGES.Q19.run(plugin({ src: { at: null } }), 'save-replay');
    assert.equal(blocked.reason, 'view-not-ok');
    assert.equal(blocked.face, 'absent');
    assert.equal((await page.PAGES.Q19.run(null, 'save-replay')).reason, 'plugin-absent');
    const man = JSON.parse(read('manifest.json'));
    assert.ok(man.extra_js.indexOf('replay-page.js') >= 0, 'replay-page.js must stay registered in extra_js'); /* [老化钉子] 原来钉「必须是清单最后一项」，后续包持续追加就永久变红；改成钉「在清单里」 */
    assert.match(read('player-page-registry.js'), /global: 'LonShaReplayPage', file: 'replay-page\.js'/);
    assert.match(read('player-page-registry.js'), /'legacy', 'rp'/); /* [老化钉子] 去掉「这几项在表尾」的 \] ，只钉相邻登记 */
    assert.ok(kit.VERSION);
});
