/* ============================================================
 * tests/v3492_p2_workbench.test.mjs — [P2] 记忆工作台交互深度 成对套件
 *
 * 本档按计划 `docs/planning/2026-12-05-ui-player-72-mem.md` 的 P2 段逐项推进，
 * 每项落「真实现 + 可复算判据 + 至少一条负控制 + 诚实边界」。
 *
 * 已覆盖：
 *   P2-1 跨账全局搜索 —— 一次查九本账、结果按账分组、每行带来源键、扫描面四档分开报。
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

/** 混合宿主：三本有内容、一本空账、一本取不到、其余各一条 —— 四档同时在场才测得出区别。 */
function hostMix() {
    return {
        worldProg: {
            seedLedger: { items: [
                { id: 's1', hook: '甲伏笔', source: 'seedLedger', status: 'open', floor: 1, updatedFloor: 1, revision: 1 },
                { id: 's2', hook: '乙伏笔', source: 'seedLedger', status: 'open', floor: 2, updatedFloor: 2, revision: 1 }
            ] },
            commitmentLedger: { items: [
                { id: 'c1', content: '约定一', actor: '甲', counterpart: '乙', status: 'open', floor: 3, updatedFloor: 3, revision: 1 },
                { id: 'c2', content: '约定二', actor: '甲', counterpart: '丙', status: 'open', floor: 4, updatedFloor: 4, revision: 1 },
                { id: 'c3', content: '约定三', actor: '乙', counterpart: '丙', status: 'done', floor: 5, updatedFloor: 5, revision: 1 }
            ] },
            parallelLedger: { items: [
                { id: 'p1', title: '平行事', place: '西厢', when: '夜', status: 'open', floor: 6, updatedFloor: 6, revision: 1 }
            ] },
            secretLedger: null,
            recallEcho: { items: [] },
            echoLedger: { items: [{ char: '甲', mode: 'post', os: '回声一', floor: 7 }] }
        },
        _factVersionState: { facts: [{ id: 'f1', subject: '甲', predicate: '住', value: '老城', origin: 'dialog', floor: 8, updatedFloor: 8, revision: 2 }] },
        _eventThreadState: { events: [{ id: 'e1', title: '未了事', segments: [{ floor: 9 }], abandoned: false, revision: 1 }] },
        _repairState: { repairs: [{ id: 'r1', action: '改', subject: '甲', status: 'open', floor: 10 }] }
    };
}

const faceOf = (state) => C.dispatch(deps(), Object.assign(C.blankState(), state || {}), { host: hostMix(), apis: APIS });
const htmlOf = (state) => C.sheetHtml(faceOf(state));

/** 取所有分组头的账 id（按出现次序）。 */
function groupIds(html) {
    const out = [];
    const re = /class="ls-group ls-mc-ledgergroup" data-ledger="([^"]*)"/g;
    let m;
    while ((m = re.exec(html))) out.push(m[1]);
    return out;
}
function attr(html, name) {
    const m = new RegExp(name + '="([^"]*)"').exec(html);
    return m ? m[1] : null;
}
/** 只取汇总块那一段，避免与上方分组、下方备注的字符串撞车。 */
function tallySeg(html) {
    const i = html.indexOf('data-ledger-ok=');
    if (i < 0) return '';
    const j = html.indexOf('</div>', i);
    return html.slice(i, j < 0 ? html.length : j);
}

/* ── 破坏副本装载（真源码到真 require，不走 mock） ── */
function loadBroken(tag, anchor, repl) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'v3492-' + tag + '-'));
    const p = path.join(dir, MOD);
    fs.writeFileSync(p, breakOnce(MOD_SRC, anchor, repl, tag));
    const chk = require_('node:child_process').spawnSync(process.execPath, ['--check', p], { encoding: 'utf8' });
    assert.equal(chk.status, 0, '破坏副本须语法可过：' + String(chk.stderr).slice(-200));
    return require_(p);
}
const ANCHORS = Object.freeze({
    /* 分组容器类名（拆掉它 = 回到平铺，A1 必须现形）。 */
    group: String.raw`'<div class="ls-group ls-mc-ledgergroup" data-ledger="'`,
    groupBroken: String.raw`'<div class="ls-group ls-mc-flatg" data-flat-ledger="'`,
    /* 空账那一句（删掉 = 「空账」与「取不到」同形，A6 必须现形）。 */
    emptyLine: String.raw`if (empty) parts.push('<br>空账 ' + empty + ' 本：账在，里面一条都没有（真读数）。');`,
    emptyLineBroken: String.raw`if (empty) parts.push('');`,
    /* 组数恒 0（把组数写死 = 汇总与真分组脱钩，A5 必须现形）。 */
    groupCount: String.raw`groupedSummary(face, order.length)`,
    groupCountBroken: String.raw`groupedSummary(face, 0)`
});

/* ================== A · P2-1 跨账全局搜索 ================== */
test('v3492 A1. P2-1 结果按账分组：每个分组带账 id 与条数，且不止一组', () => {
    const f = faceOf({});
    const html = C.sheetHtml(f);
    const ids = groupIds(html);
    assert.ok(ids.length >= 2, '跨账命中须出现至少两个分组，实 ' + ids.length);
    for (const id of ids) {
        const seg = html.split('data-ledger="' + id + '"')[1] || '';
        assert.match(seg.slice(0, 60), /data-ledger-count="\d+"/, '分组 ' + id + ' 须带 data-ledger-count');
    }
    assert.ok(ids.every((id) => W.LEDGERS.some((s) => s.id === id)), '分组 id 须全部是九账登记表里的账：' + ids.join(','));
});

test('v3492 A2. P2-1 分组不丢行：分组内行数之和等于本页行数', () => {
    const f = faceOf({});
    const html = C.sheetHtml(f);
    const rowCount = (html.match(/class="ls-item ls-mc-row/g) || []).length;
    assert.equal(rowCount, f.rows.length, '渲染行数须等于本页行数（分组不得漏行），实 ' + rowCount + '/' + f.rows.length);
    const declared = [...html.matchAll(/data-ledger-count="(\d+)"/g)].reduce((s, m) => s + Number(m[1]), 0);
    assert.equal(declared, f.rows.length, '各分组自报条数之和须等于本页行数，实 ' + declared + '/' + f.rows.length);
});

test('v3492 A3. P2-1 组序不另立一套相关性：首组就是本页第一行所属账', () => {
    const f = faceOf({});
    const html = C.sheetHtml(f);
    const ids = groupIds(html);
    assert.equal(ids[0], f.rows[0].ledger, '首组须等于本页第一行的账（面板不得按账名/条数重排）');
    /* 组内条数应等于该账在本页的行数（不是按条数排过序的痕迹）。 */
    for (const id of ids) {
        const n = f.rows.filter((r) => r.ledger === id).length;
        const m = new RegExp('data-ledger="' + id + '"[^>]*data-ledger-count="(\\d+)"').exec(html);
        assert.equal(Number(m[1]), n, '分组 ' + id + ' 自报条数须等于其在本页的真实行数');
    }
});

test('v3492 A4. P2-1 每行带来源键：ref 前缀必须是九账 id', () => {
    const f = faceOf({});
    const html = C.sheetHtml(f);
    const refs = [...html.matchAll(/class="ls-item ls-mc-row[^"]*" data-ref="([^"]*)"/g)].map((m) => m[1]);
    assert.equal(refs.length, f.rows.length, '每一行都要有 data-ref');
    for (const ref of refs) {
        const cut = ref.indexOf(':');
        assert.ok(cut > 0, 'ref 须是「账:键」形态，实 ' + ref);
        assert.ok(W.LEDGERS.some((s) => s.id === ref.slice(0, cut)), 'ref 前缀须是九账 id，实 ' + ref);
    }
});

test('v3492 A5. P2-1 扫描面四档：读数与内核 coverage 双向一致，且组数不写死', () => {
    const f = faceOf({});
    const html = C.sheetHtml(f);
    const seg = tallySeg(html);
    assert.match(seg, /data-ledger-ok="\d+"/, '汇总须带 ok 读数');
    const cov = f.query.coverage;
    const c = cov.counts || {};
    assert.equal(Number(attr(seg, 'data-ledger-ok')), Number(c.ok) || 0, 'ok 读数须等于内核 coverage.counts.ok');
    assert.equal(Number(attr(seg, 'data-ledger-empty')), Number(c.empty) || 0, 'empty 读数须等于内核 coverage.counts.empty');
    assert.equal(Number(attr(seg, 'data-ledger-absent')), Number(c.absent) || 0, 'absent 读数须等于内核 coverage.counts.absent');
    assert.equal(Number(attr(seg, 'data-ledger-skipped')), Number(c.skipped) || 0, 'skipped 读数须等于内核 coverage.counts.skipped');
    assert.equal(Number(attr(seg, 'data-ledger-groups')), groupIds(html).length, '组数读数须等于真分组数');
    /* 四档必须真的各自在场（否则这条判据只在数 0）。 */
    assert.ok(Number(c.ok) > 0 && Number(c.empty) > 0 && Number(c.absent) > 0,
        '夹具须让 ok/empty/absent 三档同时非零，实 ' + JSON.stringify(c));
});

test('v3492 A6. P2-1 空账与取不到不同形：两种措辞各自在场且不互相冒充', () => {
    const seg = tallySeg(C.sheetHtml(faceOf({})));
    assert.match(seg, /空账 \d+ 本：账在，里面一条都没有/, '空账须有独立措辞（真读数）');
    assert.match(seg, /取不到 \d+ 本：模块没装，或这本从没写过/, '取不到须有独立措辞');
    assert.match(seg, /连账都没读到/, '取不到须点名「连账都没读到」，与空账拉开');
    assert.notEqual(seg.indexOf('空账 '), -1);
    assert.ok(seg.indexOf('空账 ') !== seg.indexOf('取不到 '), '两种措辞不得共用同一句话');
});

test('v3492 A7. P2-1 本页不出账不等于没命中（分页边界如实交代）', () => {
    const seg = tallySeg(C.sheetHtml(faceOf({})));
    assert.match(seg, /本页 \d+ 条/, '汇总须报本页条数');
    assert.match(seg, /不等于/, '须明写「本页没出现的账不等于没命中」');
    assert.match(seg, /分页/, '须点名分页是边界来源');
});

test('v3492 A8. P2-1 按条件排除的账单列（skipped 不并入 absent）', () => {
    const f = faceOf({ ledgers: ['seed'] });
    const seg = tallySeg(C.sheetHtml(f));
    const c = f.query.coverage.counts || {};
    assert.ok(Number(c.skipped) > 0, '按账条件查询须真的排除其他账，实 skipped=' + c.skipped);
    assert.equal(Number(attr(seg, 'data-ledger-skipped')), Number(c.skipped), 'skipped 读数须等于内核读数');
    assert.match(seg, /本次没扫 \d+ 本（按条件排除）/, 'skipped 须单列并说明是条件排除，不并入取不到');
});

test('v3492 A9. P2-1 零行时汇总仍在（不静默成一个空页）', () => {
    const f = faceOf({ text: '绝对不存在的词ZZZ' });
    assert.equal(f.rows.length, 0, '该查询须真的零行');
    const html = C.sheetHtml(f);
    assert.match(html, /本页无条目/, '零行时仍须说明本页无条目');
    assert.match(html, /data-ledger-groups="0"/, '零行时汇总仍须在场且组数为 0');
});

/* ================== B · P2-1 负控制（真源码破坏） ================== */
test('v3492 B1. 负控制：拆掉分组容器 -> A1 必须现形', () => {
    const B = loadBroken('flat', ANCHORS.group, ANCHORS.groupBroken);
    const html = B.sheetHtml(B.dispatch(deps(), Object.assign(B.blankState(), {}), { host: hostMix(), apis: APIS }));
    assert.equal(groupIds(html).length, 0, '破坏后必须真的没有分组（否则负控制无效）');
    assert.throws(() => {
        const ids = groupIds(html);
        assert.ok(ids.length >= 2, '跨账命中须出现至少两个分组，实 ' + ids.length);
    }, assert.AssertionError, '拆掉分组后 A1 必须红');
});

test('v3492 B2. 负控制：删掉空账那句 -> A6 必须现形', () => {
    const B = loadBroken('emptyline', ANCHORS.emptyLine, ANCHORS.emptyLineBroken);
    const f = B.dispatch(deps(), Object.assign(B.blankState(), {}), { host: hostMix(), apis: APIS });
    const html = B.sheetHtml(f);
    assert.doesNotMatch(html, /空账 \d+ 本：账在/, '破坏后必须真的没有空账措辞');
    assert.throws(() => {
        assert.match(tallySeg(html), /空账 \d+ 本：账在，里面一条都没有/);
    }, assert.AssertionError, '删掉空账措辞后 A6 必须红');
});

test('v3492 B3. 负控制：组数写死为 0 -> A5 必须现形', () => {
    const B = loadBroken('groupcount', ANCHORS.groupCount, ANCHORS.groupCountBroken);
    const f = B.dispatch(deps(), Object.assign(B.blankState(), {}), { host: hostMix(), apis: APIS });
    const html = B.sheetHtml(f);
    const seg = tallySeg(html);
    assert.throws(() => {
        assert.equal(Number(attr(seg, 'data-ledger-groups')), groupIds(html).length);
    }, assert.AssertionError, '组数写死后 A5 必须红');
    /* 反向对照：原版同判据必须通过。 */
    const ok = C.sheetHtml(faceOf({}));
    assert.equal(Number(attr(tallySeg(ok), 'data-ledger-groups')), groupIds(ok).length, '原版必须通过同判据');
});