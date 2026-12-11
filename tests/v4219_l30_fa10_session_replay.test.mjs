// tests/v4219_l30_fa10_session_replay.test.mjs - L30-FA10 会话回放
// 内核 session-replay.js（按楼层步进 / 停就是停 / 从停住处继续 / 事件日志自证）
// 玩家面 session-replay-page.js（Q58：楼层表、走过的路、跨会话续读、落盘）
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './_iife_load.mjs';

const read = (f) => fs.readFileSync(path.join(REPO, f), 'utf8');
const K = (await import('../session-replay.js')).default;
globalThis.LonShaSessionReplay = K;
const PG = (await import('../session-replay-page.js')).default;
globalThis.LonShaSessionReplayPage = PG;
const kit = (await import('../player-page-kit.js')).default;
const store = (await import('../player-faces-store.js')).default;
globalThis.LonShaPlayerFacesStore = store;

const FL = [1, 2, 5, 9, 13];
const FRAMES = [{ floor: 1, lines: ['a', 'b'] }, { floor: 5, lines: ['c'] }];
const clone = (x) => JSON.parse(JSON.stringify(x));

function walk(dirs) {
  let st = K.open({ floors: FL });
  for (const d of dirs) st = K.step(st, d).state;
  return st;
}

/* ============== A 内核面 ============== */
test('v4219 A1. ★ 导出面齐全，两个文件都不读时钟、不用随机数', () => {
  for (const k of ['open', 'step', 'stop', 'resume', 'stateOf', 'verify', 'exportText']) assert.equal(typeof K[k], 'function', k);
  for (const f of ['session-replay.js', 'session-replay-page.js']) {
    const s = read(f);
    assert.equal(s.includes('Date.now'), false, f);
    assert.equal(s.includes('Math.random'), false, f);
  }
});

test('v4219 A2. ★★ 纯函数：同一串操作两次走出来的会话逐字相同', () => {
  assert.deepEqual(walk(['next', 'next', 'prev']), walk(['next', 'next', 'prev']));
});

test('v4219 A3. ★★ 不改入参：走一轮，原会话逐字一样', () => {
  const st = K.open({ floors: FL });
  const before = JSON.stringify(st);
  K.step(st, 'next');
  K.stop(st);
  assert.equal(JSON.stringify(st), before);
});

/* ============== B 楼层表 ============== */
test('v4219 B1. ★★★ 楼层表去重升序，非数字被丢掉并计数', () => {
  const st = K.open({ floors: [5, 1, 'x', 5, 2.7, null] });
  assert.deepEqual(st.floors, [1, 2, 5]);
  assert.equal(st.droppedFloors, 2);
  assert.equal(K.verify(st).ok, true);
});

test('v4219 B2. ★★ 帧只取行数，楼层不在表里就不记', () => {
  const st = K.open({ floors: [1, 5], frames: [{ floor: 1, lines: [1, 2, 3] }, { floor: 77, lines: [1] }] });
  assert.equal(st.frames[String(1)], 3);
  assert.equal(st.frames[String(77)], undefined);
});

test('v4219 B3. ★★★ 起始层不在表里就当没开始（不四舍五入到最近一层）', () => {
  const st = K.open({ floors: [1, 5], start: 3 });
  assert.equal(st.cursor, null);
  assert.equal(K.stateOf(st).face, 'idle');
});

/* ============== C 步进与边界 ============== */
test('v4219 C1. ★★★ 第一次往前翻落在第一层（不是零）', () => {
  const r = K.step(K.open({ floors: FL }), 'next');
  assert.equal(r.ok, true);
  assert.equal(r.at, 1);
});

test('v4219 C2. ★★★ 走到最后一层还要往前：返回 at-end 且状态不动', () => {
  const st = walk(['next', 'next', 'next', 'next', 'next']);
  assert.equal(K.stateOf(st).at, 13);
  const r = K.step(st, 'next');
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'at-end');
  assert.equal(r.state.cursor, 13);
});

test('v4219 C3. ★★★ 在第一层还要往回：返回 at-start 且状态不动', () => {
  const st = walk(['next']);
  const r = K.step(st, 'prev');
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'at-start');
  assert.equal(r.state.cursor, 1);
});

test('v4219 C4. ★★★ 往回翻也是走：played 记下来，前进后退都算走过', () => {
  const st = walk(['next', 'next', 'next', 'prev']);
  assert.deepEqual(st.played, [1, 2, 5]);
  assert.equal(st.cursor, 2);
  assert.equal(K.verify(st).ok, true, JSON.stringify(K.verify(st).problems));
});

test('v4219 C5. ★★ 空楼层表步进：no-floors（不是 at-end）', () => {
  const r = K.step(K.open({ floors: [] }), 'next');
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'no-floors');
});

/* ============== D 停与续 ============== */
test('v4219 D1. ★★★ 停住之后不许偷偷往前走（停就是停）', () => {
  const st = walk(['next', 'next']);
  const s1 = K.stop(st);
  assert.equal(s1.ok, true);
  assert.equal(s1.stopAt, 2);
  const r = K.step(s1.state, 'next');
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'stopped');
  assert.equal(r.state.cursor, 2);
});

test('v4219 D2. ★★★ 继续之后回到停住的那一层（不从下一层开始）', () => {
  const st = K.stop(walk(['next', 'next'])).state;
  const r = K.resume(st);
  assert.equal(r.ok, true);
  assert.equal(r.resumedAt, 2);
  assert.equal(r.state.cursor, 2);
  assert.equal(K.step(r.state, 'next').at, 5);
});

test('v4219 D3. ★★ 没停就继续：not-stopped（不是「已继续」）', () => {
  const r = K.resume(walk(['next']));
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'not-stopped');
});

test('v4219 D4. ★★ 一步没走就停：nothing-to-stop', () => {
  const r = K.stop(K.open({ floors: FL }));
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'nothing-to-stop');
});

test('v4219 D5. ★★ 同一层再停一次：already-stopped（不重复记事件）', () => {
  const st = K.stop(walk(['next'])).state;
  const n = st.events.length;
  const r = K.stop(st);
  assert.equal(r.reason, 'already-stopped');
  assert.equal(r.state.events.length, n);
});

/* ============== E 五档 face ============== */
test('v4219 E1. ★★★ 没楼层：absent（不是「看完了」）', () => {
  const s = K.stateOf(K.open({ floors: [] }));
  assert.equal(s.face, 'absent');
  assert.equal(s.text.includes('看完了'), true);
  assert.equal(s.text.includes('不是'), true);
});

test('v4219 E2. ★★ 打开了没走 = idle（不是「回到起点」）', () => {
  const s = K.stateOf(K.open({ floors: FL }));
  assert.equal(s.face, 'idle');
  assert.equal(s.text.includes('一步没走'), true);
});

test('v4219 E3. ★★ 走着 = playing，到最后一层 = at-end，停住 = stopped', () => {
  assert.equal(K.stateOf(walk(['next'])).face, 'playing');
  assert.equal(K.stateOf(walk(['next', 'next', 'next', 'next', 'next'])).face, 'at-end');
  assert.equal(K.stateOf(K.stop(walk(['next'])).state).face, 'stopped');
});

test('v4219 E4. ★★★ 五档文案互不相同', () => {
  const lines = [
    K.stateOf(K.open({ floors: [] })).text,
    K.stateOf(K.open({ floors: FL })).text,
    K.stateOf(walk(['next'])).text,
    K.stateOf(K.stop(walk(['next'])).state).text,
    K.stateOf(walk(['next', 'next', 'next', 'next', 'next'])).text
  ];
  assert.equal(new Set(lines).size, 5, JSON.stringify(lines));
});

/* ============== F 自证（事件日志重放） ============== */
test('v4219 F1. ★★★ 走 / 停 / 继续 之后自证都过', () => {
  const st = walk(['next', 'next', 'next']);
  assert.equal(K.verify(st).ok, true, JSON.stringify(K.verify(st).problems));
  const stopped = K.stop(st).state;
  assert.equal(K.verify(stopped).ok, true, JSON.stringify(K.verify(stopped).problems));
  const resumed = K.resume(stopped).state;
  assert.equal(K.verify(resumed).ok, true, JSON.stringify(K.verify(resumed).problems));
});

test('v4219 F2. ★★★ 把位置改到不存在的楼层：点名 cursor-not-a-floor', () => {
  const bad = clone(walk(['next']));
  bad.cursor = 99;
  assert.ok(K.verify(bad).problems.includes('cursor-not-a-floor'));
});

test('v4219 F3. ★★★ 走过的路里没有当前位置：点名 cursor-not-played', () => {
  const bad = clone(walk(['next', 'next']));
  bad.played = [5];
  assert.ok(K.verify(bad).problems.includes('cursor-not-played'), JSON.stringify(K.verify(bad).problems));
});

test('v4219 F4. ★★★ 停着却没有 stopAt：点名 stopped-without-stopAt', () => {
  const bad = clone(walk(['next']));
  bad.stopped = true;
  bad.stopAt = null;
  assert.ok(K.verify(bad).problems.includes('stopped-without-stopAt'));
});

test('v4219 F5. ★★★ 把事件日志清空：重放对不上，点名 replay-cursor-drift', () => {
  const bad = clone(walk(['next', 'next']));
  bad.events = [];
  assert.ok(K.verify(bad).problems.includes('replay-cursor-drift'), JSON.stringify(K.verify(bad).problems));
});

test('v4219 F6. ★★ 楼层表乱序 / 重复：点名 floors-not-ascending', () => {
  const bad = clone(walk(['next']));
  bad.floors = [5, 1];
  assert.ok(K.verify(bad).problems.includes('floors-not-ascending:1'));
});

test('v4219 F7. ★★ 走过的路里有重复：点名 played-dup', () => {
  const bad = clone(walk(['next']));
  bad.played = [1, 1];
  assert.ok(K.verify(bad).problems.includes('played-dup:1'));
});

/* ============== G 导出 ============== */
test('v4219 G1. ★★★ 导出只写楼层与计数，当前层有标记', () => {
  const t = K.exportText(walk(['next', 'next']));
  assert.ok(t.includes('face=playing'));
  assert.ok(t.includes('> floor 2'));
  assert.ok(t.includes('floor 9'));
});

test('v4219 G2. ★★ 导出确定：两次逐字相同', () => {
  assert.equal(K.exportText(walk(['next'])), K.exportText(walk(['next'])));
});

/* ============== H 玩家面 Q58 ============== */
test('v4219 H1. ★★★ 内核缺席：页报 absent（不是「没有楼层」）', () => {
  const bak = globalThis.LonShaSessionReplay;
  delete globalThis.LonShaSessionReplay;
  try {
    const page = PG.PAGES.Q58.read({ plugin: {}, kit: kit, floors: FL });
    assert.equal(page.face, 'absent');
    assert.ok(String(page.text).includes('不是'));
  } finally {
    globalThis.LonShaSessionReplay = bak;
  }
});

test('v4219 H2. ★★★ 没楼层：文案不冒充「看完了」', () => {
  const page = PG.PAGES.Q58.read({ plugin: {}, kit: kit, floors: [] });
  assert.ok(JSON.stringify(page).includes('没给楼层表'), JSON.stringify(page).slice(0, 400));
});

test('v4219 H3. ★★★ KPI 是真读数（与内核同一组数）', () => {
  const page = PG.PAGES.Q58.read({ plugin: {}, kit: kit, floors: FL, frames: FRAMES });
  const m = {};
  for (const k of page.kpis) m[k.label] = k.value;
  assert.equal(m['现在'], '未开始');
  assert.equal(m['走过'], '0/5');
  assert.equal(m['后面'], '5');
  assert.equal(m['停着'], '否');
  assert.equal(m['自证'], '通过');
});

test('v4219 H4. ★★★ 逐层表：行数来自帧，当前层标在这层', () => {
  const st = K.step(K.step(K.open({ floors: FL, frames: FRAMES }), 'next').state, 'next').state;
  const v = PG.buildView({ floors: FL, frames: FRAMES, session: st });
  const s = PG.floorSection(v);
  assert.equal(s.rows.length, 5);
  const one = s.rows.filter((r) => r.floor === '1')[0];
  assert.equal(one.lines, '2');
  assert.equal(one.seen, '走过');
  const two = s.rows.filter((r) => r.floor === '2')[0];
  assert.equal(two.here, '在这层');
});

test('v4219 H5. ★★★ 动作 step：位置与 face 都是真读数', async () => {
  const r = await PG.PAGES.Q58.run({}, 'step', { floors: FL });
  assert.equal(r.ok, true);
  assert.equal(r.at, 1);
  assert.equal(r.face, 'playing');
});

test('v4219 H6. ★★★ 动作 stop 之后 step 被拒：reason 说 stopped', async () => {
  const s1 = await PG.PAGES.Q58.run({}, 'stop', { floors: FL, session: walk(['next']) });
  assert.equal(s1.ok, true);
  assert.equal(s1.stopAt, 1);
  const s2 = await PG.PAGES.Q58.run({}, 'step', { floors: FL, session: s1.state });
  assert.equal(s2.ok, false);
  assert.equal(s2.reason, 'stopped');
});

test('v4219 H7. ★★★ 动作 resume：回到停住层，且之后真能往下走', async () => {
  const stopped = K.stop(walk(['next', 'next'])).state;
  const r = await PG.PAGES.Q58.run({}, 'resume', { floors: FL, session: stopped });
  assert.equal(r.ok, true);
  assert.equal(r.resumedAt, 2);
  const n = await PG.PAGES.Q58.run({}, 'step', { floors: FL, session: r.state });
  assert.equal(n.at, 5);
});

test('v4219 H8. ★★★ 跨会话续读：回执说停在第 2 层，打开就在第 2 层且停着', () => {
  const v = PG.buildView({ floors: FL, lastReceipt: { at: '2', stopped: true, played: '2', total: '5' } });
  assert.equal(v.face, 'stopped');
  assert.equal(v.state.at, 2);
  assert.equal(v.state.stopped, true);
  assert.equal(PG.verifySection(v).ok, true, JSON.stringify(PG.verifySection(v)));
});

test('v4219 H9. ★★ 回执没说过停住，就不冒充停着', () => {
  const v = PG.buildView({ floors: FL, lastReceipt: { at: '2', stopped: false } });
  assert.equal(v.state.stopped, false);
  assert.equal(v.face, 'playing');
});

test('v4219 H10. ★★★ 落盘：真写了才叫 persisted', async () => {
  const fakePlugin = {
    getCurrentChatId: () => 'chat-1',
    collectExport: () => ({ ok: true }),
    storage: { save: () => Promise.resolve(true) }
  };
  const w = await PG.persistResult(fakePlugin, { at: '2', stopped: true });
  assert.equal(w.persisted, true, JSON.stringify(w));
});

test('v4219 H11. ★★ 没有写入口：如实报 store-absent', async () => {
  const bak = globalThis.LonShaPlayerFacesStore;
  delete globalThis.LonShaPlayerFacesStore;
  try {
    const w = await PG.persistResult({}, { at: '1' });
    assert.equal(w.reason, 'store-absent');
  } finally {
    globalThis.LonShaPlayerFacesStore = bak;
  }
});

test('v4219 H12. ★★ 未知动作拒', async () => {
  const r = await PG.PAGES.Q58.run(null, 'nope', { floors: FL });
  assert.equal(r.reason, 'unknown-action');
});

test('v4219 H13. ★★ 没落过盘就说「只是预演」', () => {
  const s = PG.receiptSection({ receipt: null });
  assert.ok(s.text.includes('还没落过盘'));
  assert.equal(s.rows.length, 0);
});

test('v4219 H14. ★★ 页面不出绝对路径、不出 object Object', () => {
  const page = JSON.stringify(PG.PAGES.Q58.read({ plugin: {}, kit: kit, floors: FL, frames: FRAMES }));
  const abs = String.fromCharCode(47) + 'home' + String.fromCharCode(47);
  assert.equal(page.includes(abs), false);
  assert.equal(page.includes('object Object'), false);
});

/* ============== I 真仓证据与登记 ============== */
test('v4219 I1. ★★★ 与 Q19 回放页的分工：它摊开一层，本页管走这条路', () => {
  const q19 = read('replay-page.js');
  assert.ok(q19.includes('buildReplay') || q19.includes('replay'));
  assert.equal(q19.includes('session-replay'), false);
  const mine = read('session-replay.js');
  assert.equal(mine.includes('write'), false, '内核不得持有写回通道');
});

test('v4219 I2. ★★★ 宿主里没有会话游标：停在哪一层只能由本页记', () => {
  const s = read('index.js');
  assert.equal(s.includes('LonShaSessionReplay'), false);
  assert.equal(s.includes('session_replay'), false);
});

test('v4219 I3. ★★ manifest 与注册表已登记', () => {
  const m = JSON.parse(read('manifest.json'));
  assert.ok(m.extra_js.includes('session-replay.js'));
  assert.ok(m.extra_js.includes('session-replay-page.js'));
  const reg = read('player-page-registry.js');
  assert.ok(reg.includes('session-replay-page.js'));
  assert.ok(reg.includes('srp'));
});

test('v4219 I4. ★ Q58 真在注册表的页面清单里', async () => {
  const reg = (await import('../player-page-registry.js')).default;
  const ids = reg.list().map((p) => p.id);
  assert.ok(ids.includes('Q58'), ids.slice(-6).join(','));
});

test('v4219 I5. ★ 两个文件在盘上，带严格模式与 UMD 尾巴', () => {
  for (const f of ['session-replay.js', 'session-replay-page.js']) {
    const s = read(f);
    assert.ok(s.includes(String.fromCharCode(39) + 'use strict' + String.fromCharCode(39)), f);
    assert.ok(s.trim().endsWith('}));'), f);
  }
});

test('v4219 I6. ★ 内核不用正则', () => {
  const s = read('session-replay.js');
  assert.equal(s.includes('RegExp'), false);
  assert.equal(s.includes('new Reg'), false);
});
