/* ============================================================
 * tests/v3493_p2_result_jump.test.mjs — P2-2 结果跳转
 *
 * 本档按计划 `docs/planning/2026-12-05-ui-player-72-mem.md` 的 P2-2 口径：
 *   从结果跳到所属账与行并点亮；跳不到如实报。
 *
 * 真实现落点：
 *   1) memory-center.rowJumpFace(face, ref) 纯函数：从本页 rows 真找 ref，
 *      失败给 bad-ref / unknown-ledger / ledger-absent / not-on-page 具名原因。
 *   2) 结果行渲染 data-action="row.jump"，面板 handler 点亮并滚到该行。
 *   3) 引擎只委托 memory-center.rowJumpFace，不另写第二份账/行口径。
 *
 * 诚实边界：
 *   - 本项不宣称九账各有独立外部视图；控制中心就是九账结果的所属视图。
 *   - 真浏览器滚动、焦点与真触摸未在本档实测；本档测静态前提与纯函数。
 * ============================================================ */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { breakOnce } from './_break_kit.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const R = path.resolve(HERE, '..');
const require_ = createRequire(import.meta.url);
const read = (rel) => fs.readFileSync(path.join(R, rel), 'utf8');
const MOD = 'memory-center.js';
const MOD_SRC = read(MOD);
const UI_SRC = read('settings-ui.js');
const EC_SRC = read('engine-evidence-center.js');
const C = require_(path.join(R, MOD));
const Q = require_(path.join(R, 'evidence-query.js'));
const W = require_(path.join(R, 'evidence-workbench.js'));

const APIS = {};
for (const s of W.LEDGERS) APIS[s.id] = {};
const deps = () => ({
    query: Q.query, normalizeSpec: Q.normalizeSpec, upsertSaved: Q.upsertSaved,
    removeSaved: Q.removeSaved, replaySaved: Q.replaySaved,
    FILTERS: Q.FILTERS, LEDGERS: W.LEDGERS
});

function hostMix() {
    return {
        worldProg: {
            seedLedger: { items: [{ id: 's1', hook: '甲伏笔', source: 'seedLedger', status: 'open', floor: 1, updatedFloor: 1, revision: 1 }] },
            commitmentLedger: { items: [{ id: 'c1', content: '约定一', actor: '甲', counterpart: '乙', status: 'open', floor: 3, updatedFloor: 3, revision: 1 }] },
            parallelLedger: { items: [] },
            secretLedger: null,
            recallEcho: { items: [] },
            echoLedger: { items: [] }
        },
        _factVersionState: { facts: [] },
        _eventThreadState: { events: [] },
        _repairState: { repairs: [] }
    };
}
const faceOf = (state) => C.dispatch(deps(), Object.assign(C.blankState(), state || {}), { host: hostMix(), apis: APIS });
const jumpCount = (html) => (html.match(/data-action="row.jump"/g) || []).length;

function loadBroken(tag, anchor, repl) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'v3493-' + tag + '-'));
    const p = path.join(dir, MOD);
    fs.writeFileSync(p, breakOnce(MOD_SRC, anchor, repl, tag));
    const chk = require_('node:child_process').spawnSync(process.execPath, ['--check', p], { encoding: 'utf8' });
    assert.equal(chk.status, 0, '破坏副本须语法可过：' + String(chk.stderr).slice(-200));
    return require_(p);
}

/* ================== A · P2-2 结果跳转 ================== */
test('v3493 A1. 每个结果行都有真实定位入口（不是装饰文案）', () => {
    const f = faceOf({});
    assert.ok(f.rows.length > 0, '夹具须有结果行');
    const html = C.sheetHtml(f);
    assert.equal(jumpCount(html), f.rows.length, '定位按钮数须等于本页结果行数');
    assert.match(html, /data-ledger="seed"/, '行级来源键须仍在');
});

test('v3493 A2. 定位到本页真行：found=true 且账与行号可复算', () => {
    const f = faceOf({});
    const ref = f.rows[0].ref;
    const r = C.rowJumpFace(f, ref);
    assert.equal(r.found, true, '本页行必须能定位');
    assert.equal(r.reason, 'ok');
    assert.equal(r.ledger, f.rows[0].ledger);
    assert.equal(r.rowIndex, 0);
    assert.match(r.note, /不改条件、不写任何账/);
});

test('v3493 A3. 跳不到如实报：坏键 / 未知账 / 不在本页 / 账取不到四档不同形', () => {
    const f = faceOf({});
    const bad = C.rowJumpFace(f, 's1');
    assert.equal(bad.reason, 'bad-ref');
    const unknown = C.rowJumpFace(f, 'no-such-ledger:x');
    assert.equal(unknown.reason, 'unknown-ledger');
    const missing = C.rowJumpFace(f, 'seed:not-there');
    assert.equal(missing.reason, 'not-on-page');
    assert.match(missing.note, /不等于/);
    const absent = C.rowJumpFace(f, 'secret:any');
    assert.equal(absent.reason, 'ledger-absent');
    assert.ok([bad, unknown, missing, absent].every((x) => x.found !== true));
});

test('v3493 A4. 跳转只读：不改行、不改状态、不写账', () => {
    const f = faceOf({});
    const stateBefore = JSON.stringify(f.state);
    const rowsBefore = JSON.stringify(f.rows);
    C.rowJumpFace(f, f.rows[0].ref);
    assert.equal(JSON.stringify(f.state), stateBefore, '定位不得改界面状态');
    assert.equal(JSON.stringify(f.rows), rowsBefore, '定位不得改结果行');
});

test('v3493 A5. 宿主接线：面板点亮滚动，引擎单点委托，失败不静默', () => {
    assert.match(UI_SRC, /plugin\._memoryCenterHandlers\['row\.jump'\]\s*=\s*function/);
    assert.match(UI_SRC, /memoryCenterRowJump\(face, ref\)/);
    assert.match(UI_SRC, /scrollIntoView\(\{ block: 'center' \}\)/);
    assert.match(UI_SRC, /classList\.add\('ls-mc-jump-target'\)/);
    assert.match(UI_SRC, /toast\('跳不到：'/);
    assert.match(EC_SRC, /memoryCenterRowJump\(face, ref\)\s*\{/);
    assert.match(EC_SRC, /C\.rowJumpFace\(face, ref\)/);
});

/* ================== B · 负控制（真源码破坏） ================== */
const ANCHORS = Object.freeze({
    button: 'data-action="row.jump"',
    buttonBroken: 'data-action="row.jump-broken"',
    absent: "if (led.state === 'absent') { out.reason = 'ledger-absent';",
    absentBroken: "if (led.state === 'never-absent') { out.reason = 'ledger-absent';",
    found: 'out.found = true;',
    foundBroken: 'out.found = false;'
});

test('v3493 B1. 负控制：拆掉定位按钮 -> A1 必须现形', () => {
    const B = loadBroken('button', ANCHORS.button, ANCHORS.buttonBroken);
    const f = B.dispatch(deps(), B.blankState(), { host: hostMix(), apis: APIS });
    const html = B.sheetHtml(f);
    assert.equal(jumpCount(html), 0, '破坏后必须真的没有定位入口');
    assert.throws(() => assert.equal(jumpCount(html), f.rows.length), assert.AssertionError, '拆按钮后 A1 必须红');
});

test('v3493 B2. 负控制：抹掉账缺席档 -> A3 的 ledger-absent 必须现形', () => {
    const B = loadBroken('absent', ANCHORS.absent, ANCHORS.absentBroken);
    const f = B.dispatch(deps(), B.blankState(), { host: hostMix(), apis: APIS });
    const r = B.rowJumpFace(f, 'secret:any');
    assert.notEqual(r.reason, 'ledger-absent', '破坏后必须真的报不出账缺席');
    assert.throws(() => assert.equal(r.reason, 'ledger-absent'), assert.AssertionError, '抹掉缺席档后 A3 必须红');
});

test('v3493 B3. 负控制：把 found 写死为 false -> A2 必须现形', () => {
    const B = loadBroken('found', ANCHORS.found, ANCHORS.foundBroken);
    const f = B.dispatch(deps(), B.blankState(), { host: hostMix(), apis: APIS });
    const r = B.rowJumpFace(f, f.rows[0].ref);
    assert.equal(r.found, false, '破坏后必须真的定位失败');
    assert.throws(() => assert.equal(r.found, true), assert.AssertionError, '写死 false 后 A2 必须红');
});