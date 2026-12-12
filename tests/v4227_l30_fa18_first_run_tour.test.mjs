// tests/v4227_l30_fa18_first_run_tour.test.mjs - L30-FA18 首次上手引导
// 内核 first-run-tour.js（步骤表 / 前置依赖 / 显式跳过 / 完成判定 / 三项账闭合 / 自证重放 / 导出）
// 玩家面 first-run-tour-page.js（Q66：八档 face、逐步三项账、当前步、现场会话三步、tsv/md、落盘）
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './_iife_load.mjs';

const read = (f) => fs.readFileSync(path.join(REPO, f), 'utf8');
const K = (await import('../first-run-tour.js')).default;
globalThis.LonShaFirstRunTour = K;
const PG = (await import('../first-run-tour-page.js')).default;
globalThis.LonShaFirstRunTourPage = PG;
const kit = (await import('../player-page-kit.js')).default;

const NL = String.fromCharCode(10);
const TAB = String.fromCharCode(9);
const clone = (x) => JSON.parse(JSON.stringify(x));

// 三步表：b 有前置 a；c 无前置。既测有前置的拒绝，也测无前置的通吃。
const STEP_A = { id: 'a', title: '打开面板', body: '第一次打开插件时先看这儿。' };
const STEP_B = { id: 'b', title: '建一份记忆', body: '没有档就教不了回看。', requires: 'a' };
const STEP_C = { id: 'c', title: '试着回看', body: '档建好了再学这个。' };
const GATED = [STEP_A, STEP_B, STEP_C];
const FLAT = [STEP_A, { id: 'b', title: '建一份记忆', body: '没有档就教不了回看。' }, STEP_C];

const openGated = () => K.open({ steps: GATED });
const openFlat = () => K.open({ steps: FLAT });

/* ============== A 内核面 ============== */
test('v4227 A1. * 导出面齐全，两个文件都不读时钟、不用随机数、不用正则', () => {
  for (const k of ['open', 'enter', 'next', 'skip', 'resume', 'done', 'finish',
    'stateOf', 'stateLine', 'verify', 'receiptOf', 'exportText', 'settle']) {
    assert.equal(typeof K[k], 'function', k);
  }
  for (const f of ['first-run-tour.js', 'first-run-tour-page.js']) {
    const s = read(f);
    assert.equal(s.includes('Date.now'), false, f);
    assert.equal(s.includes('new Date'), false, f);
    assert.equal(s.includes('Math.random'), false, f);
    assert.equal(s.includes('RegExp'), false, f);
  }
});

test('v4227 A2. ** 纯函数：同一张步骤表开两次，逐字相同', () => {
  assert.deepEqual(K.open({ steps: GATED }), K.open({ steps: GATED }));
});

test('v4227 A3. *** 内核不持有写回通道，applied 恒 false', () => {
  const r = K.done(openGated(), 'a');
  assert.equal('applied' in r, false);
  const s = read('first-run-tour.js');
  assert.equal(s.includes('persist('), false);
  assert.equal(s.includes('player-faces-store'), false);
});

test('v4227 A4. *** 八档面各就各位，没有引导 / 表坏 / 一步没做分开', () => {
  assert.equal(K.open().face, 'absent');
  assert.equal(K.open({}).face, 'absent');
  assert.equal(K.open({ steps: [] }).face, 'absent');
  // absent 不是在 settle 里被 dismissed 冒充的
  assert.equal(K.stateOf(K.open({})).face, 'absent');
  // broken：id 重复 / 空标题 / 空正文 / 前置指向不存在的步 / 前置指自己
  assert.equal(K.open({ steps: [STEP_A, STEP_A] }).face, 'broken');
  assert.equal(K.open({ steps: [{ id: 'a', title: '', body: 'x' }] }).face, 'broken');
  assert.equal(K.open({ steps: [{ id: 'a', title: 'A', body: '' }] }).face, 'broken');
  assert.equal(K.open({ steps: [STEP_A, { id: 'b', title: 'B', body: 'y', requires: 'zz' }] }).face, 'broken');
  assert.equal(K.open({ steps: [{ id: 'a', title: 'A', body: 'x', requires: 'a' }] }).face, 'broken');
  assert.equal(K.open({ steps: GATED, start: 'zz' }).face, 'broken');
  // not-started：步骤都在，一步没做
  assert.equal(K.stateOf(openGated()).face, 'not-started');
});

test('v4227 A5. ** requires 写成单个字符串是合法简写，且真的管用', () => {
  const s = openGated();
  assert.deepEqual(s.steps[1].requires, ['a']);
  assert.deepEqual(s.steps[2].requires, []);
  // 写成数组也一样
  assert.deepEqual(K.open({ steps: [STEP_A, { id: 'b', title: 'B', body: 'y', requires: ['a'] }, STEP_C] })
    .steps[1].requires, ['a']);
});

test('v4227 A6. ** requires 写成别的类型当场坏表，不把 constraint 悄悄丢空', () => {
  // 这是本包最怕的形态：前置静默消失 -> 「没建过档就教怎么回看」也会被放行
  const s = K.open({ steps: [STEP_A, { id: 'b', title: 'B', body: 'y', requires: 42 }, STEP_C] });
  assert.equal(s.face, 'broken');
  assert.ok(s.problems.includes('requires-not-a-string:b'), s.problems.join(';'));
});

test('v4227 A7. *** 前置没满足：done / enter / next 一律拒绝并点名缺谁', () => {
  const s = openGated();
  const d = K.done(s, 'b');
  assert.equal(d.ok, false);
  assert.equal(d.reason, K.REASONS.ENTER_MISSING_REQ);
  assert.deepEqual(d.missing, ['a']);
  const e = K.enter(s, 'b');
  assert.equal(e.ok, false);
  assert.equal(e.reason, K.REASONS.ENTER_MISSING_REQ);
  // 拒绝不许改写读数：信封上没有 reading，state 一步没动
  assert.equal('reading' in e, false);
  assert.equal(d.state.done.length, 0);
  // 做完前置就放行
  assert.equal(K.done(s, 'a').ok, true);
  assert.equal(K.done(K.done(s, 'a').state, 'b').ok, true);
});

test('v4227 A8. *** 完成是声明不是推断：剩余为零只是 ready，finish 才给 finished', () => {
  const s = openGated();
  const a = K.done(s, 'a');
  const b = K.done(a.state, 'b');
  const c = K.done(b.state, 'c');
  assert.equal(c.face, 'ready');
  assert.equal(c.reading.canFinish, true);
  assert.equal(c.state.finished, false);
  const f = K.finish(c.state);
  assert.equal(f.ok, true);
  assert.equal(f.face, 'finished');
  assert.equal(f.reading.finished, true);
  // 收尾只能一次
  assert.equal(K.finish(f.state).ok, false);
  assert.equal(K.finish(f.state).reason, K.REASONS.FINISH_ALREADY);
});

test('v4227 A9. *** 全部跳过不是看完了：dismissed 面拒绝收尾', () => {
  const s = K.skip(K.skip(K.skip(openFlat(), 'a', '知道'), 'b', '会了'), 'c', '跳过');
  assert.equal(s.face, 'dismissed');
  assert.equal(s.reading.done, 0);
  assert.equal(s.reading.skipped, 3);
  assert.equal(s.reading.canFinish, false);
  const f = K.finish(s.state);
  assert.equal(f.ok, false);
  assert.equal(f.reason, K.REASONS.FINISH_NOTHING_DONE);
  // 有前置的表同样成立：跳过不受前置约束，dismissed 一样拒绝
  const g = K.skip(K.skip(K.skip(openGated(), 'a', '知道'), 'b', '会了'), 'c', '跳过');
  assert.equal(g.face, 'dismissed');
  assert.equal(K.finish(g.state).reason, K.REASONS.FINISH_NOTHING_DONE);
});

test('v4227 A10. ** 跳过必须带理由；没理由的跳过被拒，跳过可反悔', () => {
  const s = openFlat();
  assert.equal(K.skip(s, 'a').ok, false);
  assert.equal(K.skip(s, 'a').reason, K.REASONS.SKIP_NO_REASON);
  assert.equal(K.skip(s, 'zz', 'x').ok, false);
  const sk = K.skip(s, 'a', '已会');
  assert.equal(sk.face, 'skipped');
  assert.equal(sk.state.skipped.a, '已会');
  // 跳过的步不能再 done
  assert.equal(K.done(sk.state, 'a').ok, false);
  assert.equal(K.done(sk.state, 'a').reason, K.REASONS.ENTER_SKIPPED);
  // resume 把它放回剩余
  const rs = K.resume(sk.state, 'a');
  assert.equal(rs.ok, true);
  assert.equal(rs.reading.remaining, 3);
  assert.equal(rs.reading.done, 0);
  // 没跳过过的步不能 resume
  assert.equal(K.resume(rs.state, 'a').ok, false);
  assert.equal(K.resume(rs.state, 'a').reason, K.REASONS.RESUME_NOT_SKIPPED);
});

test('v4227 A11. ** next 只往前走：不原地打转，也不绕回起点', () => {
  // 这是实测抓到过的缺陷：每轮从第 0 步重新扫，会把后退写成「下一步」
  const n1 = K.next(openFlat());
  const n2 = K.next(n1.state);
  const n3 = K.next(n2.state);
  const n4 = K.next(n3.state);
  assert.equal(n1.reading.cursor, 'a');
  assert.equal(n2.reading.cursor, 'b');
  assert.equal(n3.reading.cursor, 'c');
  assert.equal(n4.ok, false);
  assert.equal(n4.reason, K.REASONS.NEXT_NONE);
  // 给了起点就从起点之后走，不从 0 绕
  assert.equal(K.open({ steps: FLAT, start: 'b' }).cursor, 'b');
  assert.equal(K.next(K.open({ steps: FLAT, start: 'b' })).reading.cursor, 'c');
});

test('v4227 A12. ** next 不能重复给同一个候选（原地不动不算一步）', () => {
  const n1 = K.next(openFlat());
  const again = K.next(n1.state);
  assert.notEqual(again.state.cursor, n1.state.cursor);
});

test('v4227 A13. *** 三项账闭合：done ∪ skipped ∪ remaining === 全集且互不相交', () => {
  // 走到中间态
  const s = K.done(openGated(), 'a');
  const v = K.verify(s.state, s.state);
  assert.equal(v.ok, true, v.problems.join(';'));
  // 混一步跳过
  const sk = K.skip(s.state, 'c', '暂不需要');
  const v2 = K.verify(sk.state, sk.state);
  assert.equal(v2.ok, true, v2.problems.join(';'));
  const rd = K.stateOf(sk.state);
  assert.equal(rd.done + rd.skipped + rd.remaining, rd.total);
});

test('v4227 A14. *** 自证有了 state 就重放（recomputed），没有就只验不变式（internal）', () => {
  const a = K.done(openGated(), 'a');
  const b = K.done(a.state, 'b');
  const c = K.done(b.state, 'c');
  const f = K.finish(c.state);
  // 只给读数（或什么都不给）：internal。
  // 注意：reading 上没有 events，所以内核算不出过程——这正是 internal 该出现的地方。
  assert.equal(K.verify().mode, 'internal');
  assert.equal(K.verify(K.stateOf(f.state)).mode, 'internal');
  // 给 state / 信封：recomputed
  assert.equal(K.verify(f).mode, 'recomputed');
  assert.equal(K.verify(f.state, f).mode, 'recomputed');
  assert.equal(K.verify(a.state).mode, 'recomputed');
  assert.equal(K.verify(a.state, a).ok, true);
  assert.equal(K.verify(b.state, b).ok, true);
  assert.equal(K.verify(c.state, c).ok, true);
  assert.equal(K.verify(f.state, f).ok, true);
});

test('v4227 A15. *** 重放能抓出伪造：动 done 清单就翻红', () => {
  const a = K.done(openGated(), 'a');
  const bad = clone(a.state);
  bad.done.push('c');
  bad.doneOrder.push('c');
  bad.remaining = [];
  const v = K.verify(bad);
  assert.equal(v.ok, false);
  assert.ok(v.mode === 'recomputed');
  assert.ok(v.problems.join(';').includes('重放'));
});

test('v4227 A16. ** 拒绝的调用不改写读数，信封不带 reading', () => {
  // 拒绝的信封只带 ok/reason/state/missing，没有 face/reading
  const d = K.done(openGated(), 'b');
  assert.equal(d.ok, false);
  assert.equal('face' in d, false);
  assert.equal('reading' in d, false);
  // 成功的信封才带读数
  const a = K.done(openGated(), 'a');
  assert.equal('face' in a, true);
  assert.equal('reading' in a, true);
  assert.equal(a.face, a.reading.face);
});

test('v4227 A17. ** 信封与裸 state 都能当 state 传（六处入口一致）', () => {
  const a = K.done(openFlat(), 'a');
  // 信封
  assert.equal(K.done(a, 'b').ok, true);
  assert.equal(K.done(a.state, 'b').ok, true);
  assert.equal(K.skip(a, 'a', 'x').ok, false); // 已 done 的步不能跳
  assert.equal(K.resume(a, 'a').ok, false);
  assert.equal(K.finish(a).ok, false);
  assert.equal(K.next(a).ok, true);
  assert.equal(K.enter(a, 'a').ok, false);
});

test('v4227 A18. ** md / tsv 到处不全，tsv 四列带 state 与 requires', () => {
  const a = K.done(openFlat(), 'a');
  const rd = K.stateOf(a.state);
  const md = K.exportText(rd, { state: a.state });
  assert.ok(md.startsWith('# 首次上手引导'), md.slice(0, 20));
  // 空指不许写成「停在第 步」
  assert.equal(md.includes('停在第 ' + rd.cursor), false);
  assert.ok(md.includes('（还没停在哪一步上）'), md);
  // md 带跳过理由
  const sk = K.skip(a.state, 'b', '暂时不用');
  const md2 = K.exportText(K.stateOf(sk.state), { state: sk.state });
  assert.ok(md2.includes('- b：暂时不用'), md2);
  // tsv 表头与四列（用 GATED：b 有前置 a，requires 一列才有东西可看）
  const g = K.done(openGated(), 'a');
  const tsv = K.exportText(K.stateOf(g.state), { state: g.state, format: 'tsv' });
  const lines = tsv.split(NL);
  assert.equal(lines[0], ['step', 'state', 'requires', 'skip_reason'].join(TAB));
  assert.equal(lines.length, 4); // 表头 + 三步
  assert.ok(lines[2].startsWith('b' + TAB + 'remaining' + TAB + 'a' + TAB), lines[2]);
});

test('v4227 A19. ** 回执只写账，不抄步骤正文', () => {
  const a = K.done(openGated(), 'a');
  const rc = K.receiptOf(K.stateOf(a.state));
  assert.equal(rc.face, 'walking');
  assert.equal(rc.done, '1');
  assert.equal(rc.remaining, '2');
  assert.equal(rc.finished, 'false');
  const s = JSON.stringify(rc);
  // STEP_A.body / STEP_A.title 都不在回执里
  assert.equal(s.includes('第一次打开'), false, s);
  assert.equal(s.includes('打开面板'), false, s);
});

test('v4227 A20. ** settle 在空表上不把 absent 冒充成 dismissed', () => {
  const ab = K.open({});
  const after = K.settle(ab);
  assert.equal(after.face, 'absent');
});

/* ============== B 玩家面 ============== */
test('v4227 B1. * 内核缺席时页面说「算不了」，不说「引导已经走完」', () => {
  const keep = globalThis.LonShaFirstRunTour;
  delete globalThis.LonShaFirstRunTour;
  try {
    const v = PG.buildView({ steps: GATED });
    assert.equal(v.face, 'kernel-absent');
    assert.ok(v.text.includes('算不了'), v.text);
  } finally {
    globalThis.LonShaFirstRunTour = keep;
  }
});

test('v4227 B2. ** 八档 face 一一映射到页面四态，没有引导与全被跳过分属两态', () => {
  // absent -> absent；broken -> error；not-started / dismissed -> empty；其余 -> ok
  assert.equal(PG.buildView({}).face, 'absent');
  assert.equal(PG.buildView({ steps: GATED }).face, 'empty');
  const done = K.done(openGated(), 'a');
  assert.equal(PG.buildView({ steps: GATED, session: done.state }).face, 'ok');
  const allskip = K.skip(K.skip(K.skip(openFlat(), 'a', '知道'), 'b', '会了'), 'c', '跳过');
  const vk = PG.buildView({ steps: FLAT, session: allskip.state });
  assert.equal(vk.tourFace, 'dismissed');
  assert.equal(vk.face, 'empty');
  assert.equal(PG.buildView({ steps: [STEP_A, { id: 'b', title: 'B', body: 'y' }, { id: 'c', title: '', body: 'z' }] }).face, 'error');
  assert.equal(Object.keys(PG.FACE_MAP).length, 8);
});

test('v4227 B3. ** 页面读数跟内核一致，逐步三项账一张表', () => {
  const done = K.done(openFlat(), 'a');
  const v = PG.buildView({ steps: FLAT, session: done.state });
  assert.equal(v.face, 'ok');
  assert.equal(v.reading.done, 1);
  assert.equal(v.reading.remaining, 2);
  const s1 = PG.ledgerSection(v);
  assert.deepEqual(s1.rows.map((r) => r.state), ['done', 'remaining', 'remaining']);
  // 走完三步再读数：三步全 done
  const all = K.finish(K.done(K.done(K.done(openFlat(), 'a').state, 'b').state, 'c').state);
  const v2 = PG.buildView({ steps: FLAT, session: all.state, events: all.state.events });
  assert.deepEqual(PG.ledgerSection(v2).rows.map((r) => r.state), ['done', 'done', 'done']);
});

test('v4227 B4. ** 跳过的理由写在账上，且跳过不算做过', () => {
  const sk = K.skip(openFlat(), 'a', '已会');
  const v = PG.buildView({ steps: FLAT, session: sk.state });
  const s1 = PG.ledgerSection(v);
  assert.deepEqual(s1.rows.map((r) => r.why), ['已会', '', '']);
  assert.equal(s1.rows[0].state, 'skipped');
  const s2 = PG.coverageSection(v);
  const map = {};
  for (const it of s2.items) map[it.label] = it.value;
  assert.equal(map['做过'], '0');
  assert.equal(map['跳过'], '1');
  assert.equal(map['还没着落'], '2');
});

test('v4227 B5. ** 页面自带自证，读数路径是 recomputed', () => {
  const all = K.finish(K.done(K.done(K.done(openFlat(), 'a').state, 'b').state, 'c').state);
  const v = PG.buildView({ steps: FLAT, session: all.state, events: all.state.events });
  assert.equal(v.check.ok, true, v.check.problems.join(';'));
  assert.equal(v.check.mode, 'recomputed');
  const s5 = PG.verifySection(v);
  assert.ok(s5.text.includes('recomputed'), s5.text);
  // 没给事件日志时是 internal，并且不许说成已验过过程
  const v2 = PG.buildView({ steps: FLAT, session: openFlat() });
  assert.equal(v2.check.mode, 'internal');
  assert.ok(PG.verifySection(v2).text.includes('验不了过程'), PG.verifySection(v2).text);
});

test('v4227 B6. ** 前置挡住时页面点名缺谁，不把「做不了」画成正在走', () => {
  const s = K.open({ steps: GATED, start: 'b' });
  s.steps = s.steps; // 保持引用
  // 起点 b 的前置 a 还没做：currentBlocked 必须点名 a
  const st = clone(s);
  st.startedAt = 'b';
  st.cursor = 'b';
  const v = PG.buildView({ steps: GATED, session: st });
  const s1 = PG.ledgerSection(v);
  assert.equal(s1.rows[1].blocked, 'a', JSON.stringify(s1.rows));
  assert.ok(PG.currentText(v).includes('被前置挡住'), PG.currentText(v));
  assert.ok(PG.currentText(v).includes('不是「已经做过了」'), PG.currentText(v));
});

test('v4227 B7. ** 当前步为空指时说「还没停在哪一步上」，不写「正在第几步」', () => {
  const done = K.done(openFlat(), 'a');
  const v = PG.buildView({ steps: FLAT, session: done.state });
  assert.equal(v.reading.cursor, null);
  const t = PG.currentText(v);
  assert.ok(t.includes('还没停在哪一步上'), t);
  assert.ok(t.includes('这不是「正在第 0 步」'), t);
  // 空表文案也不许出现半截句子：不写空括号，也不把 null/undefined 当序号
  // 注意：这里查的是「停在第 步」这种空序号形态，不是「正在第 」四个字——
  // 上一行刚要求文案里点名「这不是正在第 0 步」，那两个断言不可能同时为真。
  assert.equal(t.includes('正在第 步'), false);
  assert.equal(t.includes('正在第 ' + 'null'), false);
  assert.equal(t.includes('正在第 ' + 'undefined'), false);
  assert.equal(t.includes('()'), false);
});

test('v4227 B8. ** 现场会话三步：enter / done / finish 各自如实报', async () => {
  const page = PG.PAGES.Q66;
  const env = { kit: kit, steps: FLAT, session: K.done(openFlat(), 'a').state };
  const w = await page.run('p1', 'walk', env);
  assert.equal(w.ok, true, w.reason);
  assert.equal(w.face, 'finished');
  assert.equal(w.reading.done, 3);
  // 已收尾的会话：内核如实拒绝，页面不许自己编一个 finished
  const all = K.finish(K.done(K.done(K.done(openFlat(), 'a').state, 'b').state, 'c').state);
  const w2 = await page.run('p1', 'walk', { kit: kit, steps: FLAT, session: all.state });
  assert.equal(w2.ok, false);
  assert.equal(w2.reading.done, 3);
  // 全跳过的会话：同样如实拒绝
  const allskip = K.skip(K.skip(K.skip(openFlat(), 'a', '知道'), 'b', '会了'), 'c', '跳过');
  const w3 = await page.run('p1', 'walk', { kit: kit, steps: FLAT, session: allskip.state });
  assert.equal(w3.ok, false);
  assert.equal(w3.reading.done, 0);
  // 没给会话：不算「引导走完了」
  const w4 = await page.run('p1', 'walk', { kit: kit, steps: FLAT });
  assert.equal(w4.ok, false);
  assert.equal(w4.reason, 'no-session');
  // 认不出的动作
  const w5 = await page.run('p1', 'zzz', env);
  assert.equal(w5.ok, false);
  assert.equal(w5.reason, 'unknown-action');
});

test('v4227 B9. ** 只读视图不替玩家做决定：没给 walk 就按 session 原样读数', () => {
  // 走到一半的会话不能被自动走完成「已收尾」
  const one = K.done(openFlat(), 'a');
  const v = PG.buildView({ steps: FLAT, session: one.state });
  assert.equal(v.walk, null);
  assert.equal(v.reading.done, 1);
  assert.notEqual(v.reading.face, 'finished');
});

test('v4227 B10. * 导出动作给全文预览；动作清单四项', async () => {
  const page = PG.PAGES.Q66;
  const env = { kit: kit, steps: FLAT, session: K.done(openFlat(), 'a').state };
  const view = page.read(env);
  assert.ok(view.sections.length > 5);
  for (const s of view.sections) {
    assert.ok(['note', 'table', 'kpi'].includes(s.kind), String(s.kind));
    if (s.kind === 'table') assert.ok(Array.isArray(s.rows));
  }
  assert.equal(view.actions.length, 4);
  assert.deepEqual(view.actions.map((a) => a.act), ['walk', 'export-tsv', 'export-md', 'save-receipt']);
  const md = await page.run('p1', 'export-md', env);
  assert.equal(md.ok, true);
  assert.ok(md.length > 0);
  const tsv = await page.run('p1', 'export-tsv', env);
  assert.equal(tsv.ok, true);
  assert.ok(tsv.preview.split(NL)[0].includes(TAB));
});

test('v4227 B11. ** 落盘只写回执，且不带步骤正文', async () => {
  const wrote = [];
  globalThis.LonShaPlayerFacesStore = {
    read: () => null,
    write: (plugin, pageId, value) => {
      wrote.push({ plugin, pageId, value });
      return Promise.resolve({ ok: true, persisted: true, reason: 'stored' });
    }
  };
  try {
    const page = PG.PAGES.Q66;
    const env = { kit: kit, steps: FLAT, session: K.done(openFlat(), 'a').state };
    const saved = await page.run('p1', 'save-receipt', env);
    assert.equal(saved.persisted, true);
    assert.equal(wrote.length, 1);
    assert.equal(wrote[0].pageId, 'Q66');
    const rc = wrote[0].value.receipt;
    const s = JSON.stringify(rc);
    assert.equal(s.includes('第一次打开'), false, s);
    assert.equal(s.includes('打开面板'), false, s);
    assert.equal(rc.face, 'walking');
    assert.equal(rc.done, '1');
    assert.equal(rc.finished, 'false');
  } finally {
    delete globalThis.LonShaPlayerFacesStore;
  }
});

/* ============== H 仓内证据与登记 ============== */
test('v4227 H1. *** 与 session-replay 分工：它是楼层游标，本包管前置与完成判定', () => {
  const sr = read('session-replay.js');
  assert.ok(sr.includes('floors') || sr.includes('cursor'), 'session-replay 应还在');
  const mine = read('first-run-tour.js');
  // 本包不认楼层那一套
  assert.equal(mine.includes('floors'), false);
  assert.equal(mine.includes('floor'), false);
  // 但认 requires：前置不是建议，是判据
  assert.ok(mine.includes('requires'));
  assert.ok(mine.includes('unmetReq'));
});

test('v4227 H2. *** 与 player-continuity 分工：它给三格 resume point，本包给步骤三项账', () => {
  const pc = read('player-continuity.js');
  assert.ok(pc.includes('organized') || pc.includes('resume'), 'player-continuity 应还在');
  const mine = read('first-run-tour.js');
  // 只看实现体（去掉文件头的取证注释），那两格一次都不该出现在代码里
  const code = mine.slice(mine.indexOf('(function (root, factory)'));
  assert.equal(code.includes('organized'), false, code.slice(0, 200));
  assert.equal(code.includes('injected'), false);
  assert.equal(code.includes('resume point'), false);
});

test('v4227 H3. *** 宿主导航里没有这份引导账：这一面只能自己做', () => {
  const s = read('index.js');
  assert.equal(s.includes('LonShaFirstRunTour'), false);
  assert.equal(s.includes('first_run_tour'), false);
});

test('v4227 H4. ** manifest 与注册表已登记', () => {
  const m = JSON.parse(read('manifest.json'));
  assert.ok(m.extra_js.includes('first-run-tour.js'));
  assert.ok(m.extra_js.includes('first-run-tour-page.js'));
  const reg = read('player-page-registry.js');
  assert.ok(reg.includes('first-run-tour-page.js'));
  assert.ok(reg.includes('frt'));
});

test('v4227 H5. * Q66 的引擎声明与内核全局名对得上', () => {
  const e = PG.PAGES.Q66.engine;
  assert.equal(e.global, 'LonShaFirstRunTour');
  assert.equal(e.file, 'first-run-tour.js');
  assert.equal(e.part, 'plan');
  assert.equal(PG.PAGE_ID, 'Q66');
  assert.equal(PG.PAGES.Q66.plan, 'L30-FA18');
});

test('v4227 H6. * 两个文件在盘上，带严格模式与 UMD 尾巴', () => {
  for (const f of ['first-run-tour.js', 'first-run-tour-page.js']) {
    const s = read(f);
    assert.ok(s.includes("'use strict'"), f);
    assert.ok(s.trimEnd().endsWith('}));'), f);
    assert.equal(s.includes('require('), false, f);
    assert.equal(s.includes('class '), false, f);
  }
});