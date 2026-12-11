// tests/v4200_l29_ea8_conflict_mediation.test.mjs - L29-EA8 冲突调解（六件成对）
// 1) 冲突清单；2) 候选三路；3) 不自动裁决；4) 点名落地；5) 未决清单；6) 导出。
// 纪律：机器不替人选项；缺侧不成冲突；不点名的决议一律列红；未决不吞。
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
    if (o.kernel !== false) files.push(['memory-conflict-bench.js', 'LonShaMemoryConflictBench']);
    files.push(['conflict-mediation-page.js', 'LonShaConflictMediationPage']);
    const win = makeWin(files);
    return {
        win,
        kit: win.LonShaPlayerPageKit,
        store: win.LonShaPlayerFacesStore,
        bench: win.LonShaMemoryConflictBench,
        page: win.LonShaConflictMediationPage
    };
}
function conflicts() {
    return [
        { id: 'c1', left: { fact: '信是阿雪写的', floor: 90 }, right: { fact: '信不是阿雪写的', floor: 120 } },
        { id: 'c2', left: { fact: '钥匙在左边口袋', floor: 100 }, right: { fact: '钥匙在右边口袋', floor: 110 } }
    ];
}
function plugin(over) {
    const o = over || {};
    const p = {};
    p.storage = o.storage || { save() { return true; } };
    p.getCurrentChatId = () => 'chat-1';
    p.collectExport = () => ({ ok: true });
    p.engine = {
        conflict: Object.assign({
            conflicts: conflicts(),
            decisions: [{ id: 'c1', option: 'keep-both', actor: '阿明' }]
        }, o.src || {})
    };
    return p;
}
test('EA8-1 页面挂载与元数据', () => {
    const { page } = load();
    assert.equal(typeof page.VERSION, 'string');
    assert.match(page.VERSION, /l29ea8$/);
    assert.equal(page.PAGES.Q26.plan, 'L29-EA8');
    assert.equal(page.PAGES.Q26.title, '冲突调解');
    assert.equal(page.PAGES.Q26.engine.global, 'LonShaConflictMediationPage');
    assert.equal(page.PAGES.Q26.engine.part, 'buildView');
    assert.equal(page.PAGES.Q26.engine.file, 'conflict-mediation-page.js');
});
test('EA8-2 六段齐备且带两个落盘动作', () => {
    const { page, kit } = load();
    const model = page.PAGES.Q26.read({ kit, plugin: plugin() });
    assert.equal(model.face, 'ok');
    assert.equal(model.kpis.length, 6);
    assert.equal(model.sections.length, 6);
    const titles = model.sections.map((s) => s.title);
    ['冲突清单', '候选三路', '不自动裁决', '点名落地', '未决清单', '导出'].forEach((t) => {
        assert.ok(titles.indexOf(t) !== -1, '缺段：' + t);
    });
    assert.deepEqual(model.actions.map((a) => a.id), ['save-mediation', 'save-export']);
});
test('EA8-3 冲突清单亮出两侧与楼层，已决待定分开标', () => {
    const { page } = load();
    const view = page.buildView(plugin());
    const rows = view.sections.list.rows;
    assert.equal(view.sections.list.verdict, 'listed');
    assert.deepEqual(rows.map((r) => r.id), ['c1', 'c2']);
    assert.equal(rows[0].leftFloor, '90');
    assert.equal(rows[0].rightFloor, '120');
    assert.match(rows[0].state, /已定：keep-both/);
    assert.equal(rows[1].state, '待定');
    assert.equal(view.summary.conflicts, 2);
});
test('EA8-4 缺左侧/右侧的条目单列畸形，不说「没有冲突」', () => {
    const { page } = load();
    const view = page.buildView(plugin({
        src: { conflicts: [{ id: 'c9', left: { fact: '只有左边', floor: 90 } }, null], decisions: [] }
    }));
    assert.equal(view.sections.list.malformed, 2);
    assert.equal(view.sections.list.total, 0);
    assert.ok(view.sections.list.blockers.indexOf('conflict-malformed') !== -1);
    assert.equal(view.face, 'error');
    assert.match(view.sections.list.text, /不是「没有冲突」/);
    assert.equal(view.summary.malformed, 2);
});
test('EA8-5 同 id 冲突重复是真阻断（决议会落到两条上）', () => {
    const { page } = load();
    const view = page.buildView(plugin({
        src: {
            conflicts: [
                { id: 'c1', left: { fact: 'A', floor: 90 }, right: { fact: 'B', floor: 100 } },
                { id: 'c1', left: { fact: 'C', floor: 110 }, right: { fact: 'D', floor: 120 } }
            ], decisions: []
        }
    }));
    assert.deepEqual(view.sections.list.duplicated, ['c1']);
    assert.ok(view.summary.blockers.indexOf('conflict-duplicated') !== -1);
    assert.equal(view.face, 'error');
});
test('EA8-6 候选永远三路，且标记机器没有替人选', () => {
    const { page } = load();
    const view = page.buildView(plugin());
    const s = view.sections.options;
    assert.equal(s.count, 3);
    assert.deepEqual(s.rows.map((r) => r.kind), ['keep-left', 'keep-right', 'keep-both']);
    assert.deepEqual(s.rows.map((r) => r.auto), ['否', '否', '否']);
    assert.equal(s.verdict, 'awaiting-human');
    assert.match(s.text, /没有/);
    assert.match(s.rows[2].note, /并存/);
});
test('EA8-7 指定 focus 就给那一条的候选，找不到就说找不到', () => {
    const { page } = load();
    const focused = page.buildView(plugin({ src: { focus: 'c2' } }));
    assert.equal(focused.sections.options.conflictId, 'c2');
    assert.equal(focused.sections.options.count, 3);
    const ghost = page.buildView(plugin({ src: { focus: 'c404' } }));
    assert.equal(ghost.sections.options.verdict, 'focus-not-found');
    assert.match(ghost.sections.options.text, /不是「它没有候选」/);
});
test('EA8-8 没有点名人的决议判 auto-decision 红，机器不许补签', () => {
    const { page } = load();
    const view = page.buildView(plugin({
        src: { decisions: [{ id: 'c1', option: 'keep-left', actor: '' }] }
    }));
    const s = view.sections.guard;
    assert.equal(s.verdict, 'needs-fix');
    assert.equal(s.noActor, 1);
    assert.ok(s.blockers.indexOf('auto-decision') !== -1);
    assert.equal(view.face, 'error');
    assert.match(s.text, /不许补签/);
    assert.equal(view.summary.decided, 0);
});
test('EA8-9 三路之外的选项也列红，不当成「选了别的」', () => {
    const { page } = load();
    const view = page.buildView(plugin({
        src: { decisions: [{ id: 'c1', option: 'keep-random', actor: '阿明' }] }
    }));
    assert.equal(view.sections.guard.unknownOption, 1);
    assert.ok(view.sections.guard.blockers.indexOf('unknown-option') !== -1);
    assert.equal(view.face, 'error');
});
test('EA8-10 点名落地经内核确认 resolved，autoDecided 全为否', () => {
    const { page } = load();
    const view = page.buildView(plugin());
    const s = view.sections.verdict;
    assert.equal(s.verdict, 'resolved');
    assert.equal(s.resolved, 1);
    assert.equal(s.rows[0].id, 'c1');
    assert.equal(s.rows[0].actor, '阿明');
    assert.equal(s.rows[0].face, 'resolved');
    assert.equal(s.rows[0].auto, '否');
    assert.match(s.text, /都是人选的/);
    assert.equal(view.summary.autoDecided, 0);
});
test('EA8-11 没人点名就没有落地可判，不说「都已落地」', () => {
    const { page } = load();
    const view = page.buildView(plugin({ src: { decisions: [] } }));
    const s = view.sections.verdict;
    assert.equal(s.verdict, 'nothing-decided');
    assert.deepEqual(s.rows, []);
    assert.match(s.text, /不是「都已落地」/);
    assert.equal(view.summary.decided, 0);
});
test('EA8-12 未决清单留住没点名的冲突', () => {
    const { page } = load();
    const view = page.buildView(plugin());
    const s = view.sections.pending;
    assert.equal(s.verdict, 'pending');
    assert.equal(s.count, 1);
    assert.equal(s.rows[0].id, 'c2');
    assert.match(s.rows[0].hint, /等人点名/);
    assert.match(s.text, /不按「已解决」归档/);
    assert.equal(view.summary.pending, 1);
    const allDone = page.buildView(plugin({
        src: { decisions: [{ id: 'c1', option: 'keep-both', actor: '阿明' }, { id: 'c2', option: 'keep-left', actor: '阿雪' }] }
    }));
    assert.equal(allDone.sections.pending.verdict, 'all-decided');
    assert.equal(allDone.summary.pending, 0);
});
test('EA8-13 导出成文列出候选、落地与未决条目', () => {
    const { page } = load();
    const view = page.buildView(plugin());
    const s = view.sections.export;
    assert.equal(s.verdict, 'exported');
    assert.match(s.rows[0].text, /冲突调解/);
    assert.ok(s.text.indexOf('已定 c1：keep-both（阿明）') !== -1);
    assert.ok(s.text.indexOf('待定 c2') !== -1);
    assert.ok(s.bytes > 0);
});
test('EA8-14 导出漏内部路径就判漏并拒绝落盘', async () => {
    const { page } = load();
    const p = plugin({
        src: {
            conflicts: [{ id: 'c1', left: { fact: ABS_SECRET_NS, floor: 90 }, right: { fact: 'B', floor: 100 } }],
            decisions: []
        }
    });
    const view = page.buildView(p);
    assert.equal(view.sections.export.verdict, 'export-leaks-path');
    assert.equal(view.face, 'error');
    const res = await page.PAGES.Q26.run(p, 'save-export');
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'export-leaks-path');
});
test('EA8-15 渲染无副作用：同输入两次同结果、不动 conflicts 与 decisions', () => {
    const { page } = load();
    const p = plugin();
    const before = JSON.stringify(p.engine.conflict);
    const a = page.buildView(p);
    const b = page.buildView(p);
    assert.equal(JSON.stringify(a), JSON.stringify(b));
    assert.equal(JSON.stringify(p.engine.conflict), before);
    assert.equal(p._playerFacesState, undefined);
    assert.equal(a.summary.autoDecided, 0);
});
test('EA8-16 save-mediation 落盘调解读数', async () => {
    const { page } = load();
    const p = plugin();
    const res = await page.PAGES.Q26.run(p, 'save-mediation');
    assert.equal(res.ok, true);
    assert.equal(res.persisted, true);
    assert.equal(res.conflicts, 2);
    const saved = p._playerFacesState.pages.Q26;
    assert.equal(saved.mediation.conflicts, 2);
    assert.equal(saved.mediation.decided, 1);
    assert.equal(saved.mediation.pending, 1);
    assert.equal(saved.mediation.autoDecided, 0);
});
test('EA8-17 有阻断时不落盘调解读数，理由原样报出', async () => {
    const { page } = load();
    const p = plugin({ src: { decisions: [{ id: 'c1', option: 'keep-left', actor: '' }] } });
    const res = await page.PAGES.Q26.run(p, 'save-mediation');
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'blocked');
    assert.ok(res.blockers.indexOf('auto-decision') !== -1);
    assert.equal(p._playerFacesState, undefined);
});
test('EA8-18 没有冲突就不落盘，说 no-conflict', async () => {
    const { page } = load();
    const p = plugin({ src: { conflicts: [], decisions: [] } });
    const res = await page.PAGES.Q26.run(p, 'save-mediation');
    assert.equal(res.ok, false);
    assert.equal(res.reason, 'no-conflict');
    assert.equal(p._playerFacesState, undefined);
});
test('EA8-19 store 缺席 / 无插件 / 无源 / 未知动作各有其名', async () => {
    const { page } = load({ store: false });
    const noStore = await page.PAGES.Q26.run(plugin(), 'save-mediation');
    assert.equal(noStore.reason, 'store-absent');
    const { page: page2 } = load();
    assert.equal((await page2.PAGES.Q26.run(null, 'save-mediation')).reason, 'plugin-absent');
    assert.equal((await page2.PAGES.Q26.run({ engine: {} }, 'save-mediation')).reason, 'source-absent');
    assert.equal((await page2.PAGES.Q26.run(plugin(), 'nope')).reason, 'unknown-action');
});
test('EA8-20 内核缺席不编候选、清单缺席不同形、空清单判 empty，且三处接线到位', () => {
    const { page } = load({ kernel: false });
    const view = page.buildView(plugin());
    assert.equal(view.sections.options.verdict, 'kernel-absent');
    assert.match(view.sections.options.text, /不自己编三路候选/);
    assert.equal(view.sections.verdict.verdict, 'kernel-absent');
    const { page: page2, kit: kit2 } = load();
    const noList = page2.buildView(plugin({ src: { conflicts: undefined } }));
    assert.equal(noList.reason, 'conflicts-absent');
    assert.match(noList.text, /不能同形/);
    const empty = page2.buildView(plugin({ src: { conflicts: [], decisions: [] } }));
    assert.equal(empty.face, 'empty');
    assert.equal(empty.sections.list.verdict, 'no-conflict');
    assert.match(empty.sections.list.text, /不是「都解决了」/);
    assert.equal(page2.PAGES.Q26.read({ kit: kit2, plugin: plugin({ src: { conflicts: [] } }) }).face, 'empty');
    assert.equal(page2.PAGES.Q26.read({ kit: kit2, plugin: null }).face, 'absent');
    const man = JSON.parse(read('manifest.json'));
    assert.ok(man.extra_js.indexOf('conflict-mediation-page.js') >= 0, 'conflict-mediation-page.js must stay registered in extra_js'); /* [老化钉子] 原来钉「必须是清单最后一项」，后续包持续追加就永久变红；改成钉「在清单里」 */
    const reg = read('player-page-registry.js');
    assert.match(reg, /global: 'LonShaConflictMediationPage', file: 'conflict-mediation-page\.js'/);
    assert.match(reg, /'mc', 'cf'/); /* [老化钉子] 去掉要求「两项在表尾」的 \] ，只钉两项相邻登记 */
});