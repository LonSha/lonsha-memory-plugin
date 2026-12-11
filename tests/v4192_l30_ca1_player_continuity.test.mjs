// tests/v4192_l30_ca1_player_continuity.test.mjs - L30-CA1 断点续读（六件成对）
// 1) 续读点；2) 场景用句；3) 进度三态；4) 回填徽章；5) 事实对账；6) 落盘回执。
// 纪律：一律走 player-continuity.js 的真口径，页面不自算第二套；
//       四态不同形（缺席 / 真空 / 抛错 / 有值），「没给」不许写成「没有」。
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
function load(withKernel = true) {
    const files = [['player-page-kit.js', 'LonShaPlayerPageKit'], ['player-faces-store.js', 'LonShaPlayerFacesStore']];
    if (withKernel) files.push(['player-continuity.js', 'LonShaPlayerContinuity']);
    files.push(['player-continuity-page.js', 'LonShaPlayerContinuityPage']);
    return makeWin(files);
}
/* 一段真实形状的对话：第 0 楼玩家当面说了偏好，第 5 楼正在点单（场景命中）。 */
function chatOf() {
    const m = (mes, isUser) => ({ mes, is_user: !!isUser, is_system: false, extra: {} });
    return {
        name2: '她', chatId: 'c1', chatMetadata: {}, characters: [{ avatar: 'a.png' }], characterId: 0,
        chat: [m('我对她说：“我喜欢冰水”', true), m('记住了。'), m('（下午）'), m('（傍晚）'),
            m('（夜里）'), m('想点单，来一杯', true)]
    };
}
function engineOf(extra) {
    return Object.assign({ _factVersionState: { facts: [
        { id: 'f1', subject: '我', predicate: '喜欢', value: '冰水', from: 0, evidence: 'chat' },
        { id: 'f2', subject: '我', predicate: '讨厌', value: '香菜', from: 0, evidence: 'chat' }
    ] } }, extra || {});
}

/* ---------------- A 四态：缺席 / 真空 / 有值 各说各话 ---------------- */
test('A1: 内核不在装载面 -> absent，且文案不得与 empty 同形', () => {
    const win = load(false);
    const view = win.LonShaPlayerContinuityPage.buildView({ ctx: chatOf(), plugin: {} });
    const s = view.sections.resume;
    assert.equal(s.state, 'absent');
    assert.equal(s.why, 'module-absent');
    assert.match(s.text, /不在装载面/);
    assert.doesNotMatch(s.text, /还没有玩家看得见的楼/);
    assert.equal(view.face, 'absent');
});
test('A2: 空对话 -> empty（不是 absent，也不是抛错）', () => {
    const win = load();
    const view = win.LonShaPlayerContinuityPage.buildView({ ctx: { chat: [], chatId: 'c0', chatMetadata: {} }, plugin: {} });
    assert.equal(view.sections.resume.state, 'empty');
    assert.match(view.sections.resume.text, /不是读不到/);
});
test('A3: 正常对话 -> ok，且续读楼号就是最后一条玩家看得见的楼', () => {
    const win = load();
    const view = win.LonShaPlayerContinuityPage.buildView({ ctx: chatOf(), plugin: {}, threads: [], rows: [] });
    assert.equal(view.sections.resume.state, 'ok');
    assert.equal(view.summary.floor, 5);
    assert.match(view.sections.resume.text, /续读到第 5 楼/);
});

/* ---------------- B 续读点：here + thread ---------------- */
test('B1: 未闭合线索被点名（floor 与文字都取真值）', () => {
    const win = load();
    const threads = [{ status: 'open', floor: 2, content: '（下午）' }, { status: 'closed', floor: 3, content: '（傍晚）' }];
    const view = win.LonShaPlayerContinuityPage.buildView({ ctx: chatOf(), plugin: {}, threads, rows: [] });
    assert.equal(view.summary.hasThread, true);
    assert.equal(view.sections.resume.thread.floor, 2);
    assert.match(view.sections.resume.text, /未闭合线索在第 2 楼/);
});
test('B2: 线索内容在原文里找不到 -> 不认（负控制：不许凭空造线索）', () => {
    const win = load();
    const threads = [{ status: 'open', floor: 2, content: '根本没说过的话' }];
    const view = win.LonShaPlayerContinuityPage.buildView({ ctx: chatOf(), plugin: {}, threads, rows: [] });
    assert.equal(view.summary.hasThread, false);
    assert.match(view.sections.resume.text, /没有未闭合的线索/);
});
test('B3: 宿主没交线索列表 -> 明说「没交」，不写成「真没有」', () => {
    const win = load();
    const view = win.LonShaPlayerContinuityPage.buildView({ ctx: chatOf(), plugin: {}, rows: [] });
    assert.ok(view.warnings.some((w) => /宿主没交线索列表/.test(w)));
});

/* ---------------- C 场景用句 ---------------- */
test('C1: 场景命中 -> 给出可用句（含原话）', () => {
    const win = load();
    const rows = [{ floor: 1, playerDisclosure: { scope: JSON.stringify(['', 'c1']), floor: 0, quote: '我喜欢冰水', source: '我对她说：“我喜欢冰水”', swipe: null, date: null, replySwipe: null, replyDate: null } }];
    const c = chatOf();
    /* scope 由内核按 [avatar, chatId] 拼，测试里让内核自己算：先取一次真 scope */
    const scope = win.LonShaPlayerContinuity.scope(c);
    rows[0].playerDisclosure.scope = scope;
    const view = win.LonShaPlayerContinuityPage.buildView({ ctx: c, plugin: {}, threads: [], rows });
    assert.equal(view.sections.expression.state, 'ok');
    assert.match(view.sections.expression.line, /我喜欢冰水/);
});
test('C2: 没有场景命中 -> empty（「这一刻用不上」不等于「偏好丢了」）', () => {
    const win = load();
    const c = chatOf();
    c.chat[5].mes = '（安静地坐着）';
    const view = win.LonShaPlayerContinuityPage.buildView({ ctx: c, plugin: {}, threads: [], rows: [] });
    assert.equal(view.sections.expression.state, 'empty');
    assert.match(view.sections.expression.text, /不是「偏好丢了」/);
});
test('C3: 宿主没交记忆行 -> absent（不是 empty）', () => {
    const win = load();
    const view = win.LonShaPlayerContinuityPage.buildView({ ctx: chatOf(), plugin: {}, threads: [] });
    assert.equal(view.sections.expression.state, 'absent');
    assert.equal(view.sections.expression.why, 'rows-not-supplied');
});

/* ---------------- D 进度三态 ---------------- */
test('D1: 没有引擎 -> absent（不是「都没做」）', () => {
    const win = load();
    const view = win.LonShaPlayerContinuityPage.buildView({ ctx: chatOf(), plugin: {}, threads: [], rows: [] });
    assert.equal(view.sections.progress.state, 'absent');
    assert.equal(view.sections.progress.why, 'engine-absent');
    assert.match(view.sections.progress.text, /不是「都没做」/);
});
test('D2: 引擎在场但什么都没确认 -> 三项「尚未确认」，不翻译成已完成', () => {
    const win = load();
    const view = win.LonShaPlayerContinuityPage.buildView({ ctx: chatOf(), plugin: { engine: engineOf() }, threads: [], rows: [] });
    assert.equal(view.sections.progress.state, 'ok');
    assert.deepEqual(view.sections.progress.rows.map((r) => r.value), ['尚未确认', '尚未确认', '尚未确认']);
    assert.equal(view.summary.pending, '3');
    assert.match(view.sections.progress.text, /不写成已完成/);
});

/* ---------------- E 回填徽章 ---------------- */
test('E1: 这一轮没跑回填 -> absent（不是「没有可回填的楼」）', () => {
    const win = load();
    const view = win.LonShaPlayerContinuityPage.buildView({ ctx: chatOf(), plugin: {}, threads: [], rows: [] });
    assert.equal(view.sections.backfill.state, 'absent');
    assert.equal(view.sections.backfill.why, 'no-run');
});
test('E2: 提取成功但没拿到保存确认 -> 徽章如实写「保存未确认」', () => {
    const win = load();
    const view = win.LonShaPlayerContinuityPage.buildView({ ctx: chatOf(), plugin: {}, threads: [], rows: [], backfill: { ok: 3, fail: 1, skipped: 0, persisted: false } });
    assert.equal(view.sections.backfill.state, 'ok');
    assert.match(view.sections.backfill.badge, /保存未确认/);
    assert.match(view.sections.backfill.text, /已提取 3 楼/);
});
test('E3: 全部失败 -> 徽章「提取失败」，不许写成「没有新增」', () => {
    const win = load();
    const view = win.LonShaPlayerContinuityPage.buildView({ ctx: chatOf(), plugin: {}, threads: [], rows: [], backfill: { ok: 0, fail: 2, skipped: 0 } });
    assert.match(view.sections.backfill.badge, /提取失败/);
});

/* ---------------- F 事实对账 ---------------- */
test('F1: 这一楼里出现过的事实被列出，且「未观测」与「已观测」分开', () => {
    const win = load();
    const c = chatOf();
    c.chat[5].mes = '想点单，来一杯冰水，不要香菜';
    const view = win.LonShaPlayerContinuityPage.buildView({ ctx: c, plugin: { engine: engineOf() }, threads: [], rows: [] });
    assert.equal(view.sections.facts.state, 'ok');
    assert.equal(view.sections.facts.rows.length, 2);
    assert.equal(view.sections.facts.rows.filter((r) => r.observed === '未观测').length, 2);
    assert.match(view.sections.facts.text, /真被观测到 0 条/);
});
test('F2: 这一楼没提到任何事实 -> empty（不是「对不上」）', () => {
    const win = load();
    const view = win.LonShaPlayerContinuityPage.buildView({ ctx: chatOf(), plugin: { engine: engineOf() }, threads: [], rows: [] });
    assert.equal(view.sections.facts.state, 'empty');
    assert.match(view.sections.facts.text, /不是「对不上」/);
});
test('F3: 没有引擎 -> absent，并且不许冒充 empty', () => {
    const win = load();
    const view = win.LonShaPlayerContinuityPage.buildView({ ctx: chatOf(), plugin: {}, threads: [], rows: [] });
    assert.equal(view.sections.facts.state, 'absent');
    assert.equal(view.sections.facts.why, 'engine-absent');
});

/* ---------------- G 导出确定性 ---------------- */
test('G1: 同一份读数导出两次逐字节相同', () => {
    const win = load();
    const env = { ctx: chatOf(), plugin: { engine: engineOf() }, threads: [], rows: [] };
    const a = win.LonShaPlayerContinuityPage.buildView(env).exportText_;
    const b = win.LonShaPlayerContinuityPage.buildView(env).exportText_;
    assert.equal(a, b);
    assert.match(a, /断点续读 · 第 5 楼/);
});
test('G2: 导出里不许出现内部路径', () => {
    const win = load();
    const text = win.LonShaPlayerContinuityPage.buildView({ ctx: chatOf(), plugin: { engine: engineOf() }, threads: [], rows: [] }).exportText_;
    assert.doesNotMatch(text, /\/home\/|node_modules/);
});

/* ---------------- H 落盘回执 ---------------- */
test('H1: 没有存储 -> store-absent（不是「存上了」）', async () => {
    const win = load();
    delete win.LonShaPlayerFacesStore;
    const r = await win.LonShaPlayerContinuityPage.PAGES.Q37.run({}, 'save-snapshot', { ctx: chatOf(), plugin: {} });
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'store-absent');
});
test('H2: 没有插件 -> plugin-absent', async () => {
    const win = load();
    const r = await win.LonShaPlayerContinuityPage.PAGES.Q37.run(null, 'save-snapshot', { ctx: chatOf() });
    assert.equal(r.reason, 'plugin-absent');
});
test('H3: 未知动作 -> unknown-action（不许当成成功）', async () => {
    const win = load();
    const r = await win.LonShaPlayerContinuityPage.PAGES.Q37.run({ engine: engineOf() }, 'do-something', { ctx: chatOf(), plugin: { engine: engineOf() }, threads: [], rows: [] });
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'unknown-action');
});
test('H4: 快照落盘走真回执，楼层与未确认项如实写进快照', async () => {
    const win = load();
    const writes = [];
    win.LonShaPlayerFacesStore = { write: (p, id, payload) => { writes.push({ id, payload }); return Promise.resolve({ ok: true, persisted: true }); } };
    const plugin = { engine: engineOf() };
    const r = await win.LonShaPlayerContinuityPage.PAGES.Q37.run(plugin, 'save-snapshot', { ctx: chatOf(), plugin, threads: [], rows: [] });
    assert.equal(r.ok, true);
    assert.equal(r.persisted, true);
    assert.equal(writes.length, 1);
    assert.equal(writes[0].id, 'Q37');
    assert.equal(writes[0].payload.snapshot.floor, 5);
    assert.equal(writes[0].payload.snapshot.pending, 3);
});
test('H5: 导回落盘按字节数记账，且不把未落盘说成已落盘', async () => {
    const win = load();
    win.LonShaPlayerFacesStore = { write: () => Promise.resolve({ ok: true, persisted: false }) };
    const plugin = { engine: engineOf() };
    const r = await win.LonShaPlayerContinuityPage.PAGES.Q37.run(plugin, 'save-export', { ctx: chatOf(), plugin, threads: [], rows: [] });
    assert.equal(r.ok, true);
    assert.equal(r.persisted, false);
    assert.ok(r.bytes > 0);
});

/* ---------------- I 页面契约 ---------------- */
test('I1: 页面登记为 Q37，且 read 走 kit 的四态骨架', () => {
    const win = load();
    const page = win.LonShaPlayerContinuityPage.PAGES.Q37;
    assert.equal(page.id, 'Q37');
    assert.equal(page.plan, 'L30-CA1');
    const kit = win.LonShaPlayerPageKit;
    const okEnv = { kit, plugin: { engine: engineOf() }, ctx: chatOf(), threads: [], rows: [] };
    const okPage = page.read(okEnv);
    assert.equal(okPage.face, 'ok');
    assert.ok(Array.isArray(okPage.sections) && okPage.sections.length >= 5);
    const absentPage = page.read({ kit, plugin: null });
    assert.equal(absentPage.face, 'absent');
});
test('I2: 六项里少给一件时，缺的那件按 absent 报，其余照常出值（不整页降级）', () => {
    const win = load();
    const view = win.LonShaPlayerContinuityPage.buildView({ ctx: chatOf(), plugin: { engine: engineOf() }, threads: [] });
    assert.equal(view.sections.resume.state, 'ok');
    assert.equal(view.sections.expression.state, 'absent');
    assert.equal(view.sections.progress.state, 'ok');
    assert.equal(view.face, 'ok');
});
test('I3: 旧入口 player-continuity-ui 不被本页取代（负控制：不许造第二个真源）', () => {
    const src = read('player-continuity-page.js');
    assert.doesNotMatch(src, /getContext\s*\(\s*\)\s*;/);
    assert.match(src, /LonShaPlayerContinuity/);
});
/* J 组：页面骨架契约 —— CA1 页面用的是 kind:'note'，而骨架的类型表原先不认它。
 *   这是本包交付后**真宿主路径**上的缺口：Q37.read 自己返回 ok，但 registry.model() 会调
 *   kit.judgeModel() 校验，note 不在 SECTION_KINDS 里 ⇒ 整页被判 error；
 *   渲染器又走 else 分支读 items（note 用 text）⇒ 屏幕上是「（空）」。 */
function kitOf(win) { return win.LonShaPlayerPageKit; }
test('J1: Q37 页面模型过骨架校验（problems 必须为空）——真宿主 registry.model 的同一道判据', () => {
    const win = load();
    const kit = kitOf(win);
    const m = win.LonShaPlayerContinuityPage.PAGES.Q37.read({ kit, plugin: { engine: engineOf() }, ctx: chatOf(), threads: [], rows: [] });
    assert.equal(m.face, 'ok');
    assert.deepEqual(kit.judgeModel(m), []);
    assert.ok(m.sections.some((s) => s.kind === 'note'));
});
test('J2: note 板块的正文必须进可读文本（不是画成空板块）', () => {
    const win = load();
    const kit = kitOf(win);
    const txt = kit.toText({ face: 'ok', title: 't', sections: [{ kind: 'note', title: '续读点', text: '续读到第 5 楼' }] });
    assert.match(txt, /续读到第 5 楼/);
});
test('J3: 空 note 必须报错（负控制：既没 text 也没 items 不能静默画空）', () => {
    const win = load();
    const kit = kitOf(win);
    const problems = kit.judgeModel({ face: 'ok', title: 't', sections: [{ kind: 'note', title: 'n' }] });
    assert.equal(problems.length, 1);
    assert.match(problems[0], /note/);
});
