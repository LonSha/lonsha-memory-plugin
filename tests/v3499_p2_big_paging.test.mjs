/* P2-7「大账分页」：900 条的账不能只靠「下一页」一页页点，且页内区间要能复算。
 *
 * 修前：pager 只有「第 x / y 页 · 命中 N 条」+ 上一页 / 下一页。
 *   ① 30 页的账要点到目标附近才能看，没有跳页、没有末页；
 *   ② 看不出「本页是第 31 - 60 条」（只有页号，没有区间读数）——「有没有漏看」判不了；
 *   ③ 每页条数固定在状态里（30），面板上改不了。
 * 本档钉：区间可复算 · 跳页/末页只在真多页时出现 · 每页条数走内核同一动作 · 换条数回第 1 页。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
/* [O17] settings-ui.js 已拆成 3 个页文件；源码定位改用「页文件 + 骨架」拼接源，面板源码逐字同源，计数语义不变。 */
function __lsUI(__rf) { return ['settings-page-overview.js', 'settings-page-memory.js', 'settings-page-settings.js', 'settings-ui.js'].map(__rf).join('\n'); }


const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const read = (name) => fs.readFileSync(path.join(ROOT, name), 'utf8');
const require_ = createRequire(import.meta.url);
const CENTER = read('memory-center.js');
const UI = __lsUI(f => read(f));
const C = require_(path.join(ROOT, 'memory-center.js'));
const Q = require_(path.join(ROOT, 'evidence-query.js'));
const W = require_(path.join(ROOT, 'evidence-workbench.js'));
const FL = require_(path.join(ROOT, 'fact-lifecycle.js'));
const FV = require_(path.join(ROOT, 'fact-version.js'));
const FS = require_(path.join(ROOT, 'fact-state.js'));

const APIS = {};
for (const s of W.LEDGERS) APIS[s.id] = {};
const HOST = {
    worldProg: { commitmentLedger: { items: [] }, seedLedger: { items: [] }, parallelLedger: { items: [] }, secretLedger: { items: [] }, recallEcho: null, echoLedger: null },
    _factVersionState: { facts: [] }, _eventThreadState: { events: [] }, _repairState: { repairs: [] }
};
const depsOf = () => ({
    query: Q.query, normalizeSpec: Q.normalizeSpec, upsertSaved: Q.upsertSaved,
    removeSaved: Q.removeSaved, replaySaved: Q.replaySaved, FILTERS: Q.FILTERS, LEDGERS: W.LEDGERS,
    FACT_LIFECYCLE: { RULES: FL.RULES, ACTION_SPEC: FL.ACTION_SPEC, DISPOSITIONS: FL.DISPOSITIONS },
    FACT_STATE: FS, versionsOf: FV.versionsOf, factState: () => HOST._factVersionState
});
const blank = () => C.blankState();

function rangeOf(html) {
    const m = /data-mc-range="([^"]*)"/.exec(html);
    return m ? m[1] : '';
}

test('P2-7 A1: 页内区间可复算（中页 / 末页 / 空集三档）', () => {
    const mid = C.pagerHtml({ page: 2, pageSize: 30, pages: 5, total: 137 });
    assert.equal(rangeOf(mid), '31-60/137', '第 2 页 = 第 31 - 60 条');
    assert.ok(mid.indexOf('本页第 31 - 60 条') >= 0, '人类可读读数也要在');
    const last = C.pagerHtml({ page: 5, pageSize: 30, pages: 5, total: 137 });
    assert.equal(rangeOf(last), '121-137/137', '末页不越界（不是 121-150）');
    const empty = C.pagerHtml({ page: 1, pageSize: 30, pages: 0, total: 0 });
    assert.equal(rangeOf(empty), '0-0/0', '空集说 0-0，不是 1-30');
});

test('P2-7 A2: 跳页 / 末页只在真多页时出现（单页给跳页是假控件）', () => {
    const multi = C.pagerHtml({ page: 1, pageSize: 30, pages: 4, total: 100 });
    assert.ok(/data-mc="page-ctl" data-role="jump"/.test(multi), '多页必须有跳转');
    assert.ok(/data-mc-page-input/.test(multi), '跳转要带页码输入框');
    assert.ok(/data-mc="page-ctl" data-role="last"/.test(multi), '多页必须有末页');
    const single = C.pagerHtml({ page: 1, pageSize: 30, pages: 1, total: 7 });
    assert.equal(/data-role="jump"/.test(single), false, '单页不得出现跳转');
    assert.equal(/data-role="last"/.test(single), false, '单页不得出现末页');
    assert.equal(/data-mc="page"/.test(single), false, '单页不得出现上一页/下一页（既有纪律）');
});

test('P2-7 A3: 每页条数下拉单页也给（一次多看几条是真需求），且当前值被选中', () => {
    const one = C.pagerHtml({ page: 1, pageSize: 30, pages: 1, total: 7 });
    assert.ok(/data-mc="page-ctl" data-role="size"/.test(one), '单页也要能改每页条数');
    assert.ok(/<option value="30" selected>/.test(one), '当前 30 必须选中（不是默认第一个就算）');
    const hundred = C.pagerHtml({ page: 1, pageSize: 100, pages: 2, total: 137 });
    assert.ok(/<option value="100" selected>/.test(hundred), '当前 100 必须选中');
    assert.equal(/<option value="30" selected>/.test(hundred), false);
});

test('P2-7 A4: 换每页条数回第 1 页；纯翻页落在目标页；越界夹到合法区间', () => {
    const deps = depsOf();
    const s1 = C.step(deps, Object.assign(blank(), { page: 3 }), 'page', { page: 7 }, { host: HOST, apis: APIS });
    assert.equal(s1.state.page, 7, '翻页按 n 落页');
    const s2 = C.step(deps, Object.assign(blank(), { page: 4, pageSize: 30 }), 'page', { pageSize: 100 }, { host: HOST, apis: APIS });
    assert.equal(s2.state.pageSize, 100);
    assert.equal(s2.state.page, 1, '换条数必须回第 1 页（留在旧页会看着像查不到）');
    const s3 = C.step(deps, blank(), 'page', { pageSize: 999 }, { host: HOST, apis: APIS });
    assert.equal(s3.state.pageSize, 200, '上限夹到 200');
    const s4 = C.step(deps, blank(), 'page', { pageSize: 0 }, { host: HOST, apis: APIS });
    assert.equal(s4.state.pageSize, 30, '非法值落回默认 30');
    const s5 = C.step(deps, blank(), 'page', { page: 0 }, { host: HOST, apis: APIS });
    assert.equal(s5.state.page, 1, 'page 0 落回 1');
});

test('P2-7 A5: 面板接线 —— 跳页/末页/每页条数都交给内核同一个 page 动作，只有一个回写点', () => {
    assert.ok(/\[data-mc="page-ctl"\]/.test(UI), '面板必须绑定 page-ctl');
    assert.ok(/applyPageStep\(\{ pageSize: Number\(el\.value\) \}\)/.test(UI), '每页条数走内核 page/pageSize');
    assert.ok(/role === 'last' \? el\.dataset\.page/.test(UI), '末页用 pager 真算出的 pages，不在面板里算');
    assert.ok(/querySelector\('\[data-mc-page-input\]'\)/.test(UI), '跳页读输入框的值');
    const writes = UI.split('plugin._memoryCenterState = face.state || plugin._memoryCenterState;').length - 1;
    assert.equal(writes, 4, '回写点仍须 4 处（新控件共用 applyPageStep，不许自己拼状态）');
});

test('P2-7 A6: 渲染纯函数（pagerHtml 不改入参）', () => {
    const p = { page: 2, pageSize: 30, pages: 5, total: 137 };
    const before = JSON.stringify(p);
    C.pagerHtml(p);
    assert.equal(JSON.stringify(p), before, 'pagerHtml 不得改写 pager 对象');
});

test('P2-7 B1: 负控制 —— 区间算错（不夹末页），A1 判据必须翻红', () => {
    const broken = CENTER.replace('const to = total === 0 ? 0 : Math.min(total, from + pageSize - 1);', 'const to = total === 0 ? 0 : (from + pageSize - 1);');
    assert.notEqual(broken, CENTER, '破坏必须命中区间上界');
    const ctx = { console, globalThis: {}, window: undefined, module: { exports: {} }, Math, Date, JSON, Number, String, Object, Array, Set, Map, Float32Array, fetch: async () => ({ ok: true }) };
    new vm.Script(broken, { filename: 'memory-center.broken-pager.js' }).runInNewContext(ctx);
    const html = ctx.module.exports.pagerHtml({ page: 5, pageSize: 30, pages: 5, total: 137 });
    assert.equal(/data-mc-range="121-150\/137"/.test(html), true, '破坏后：末页区间越界');
});

test('P2-7 B2: 负控制 —— 换条数不回第 1 页，A4 判据必须翻红', () => {
    /* 破坏形态必须是「保留旧页」：只删 ps 判定会让 page 落回 1（那是另一条规则，测不出「回旧页」）。 */
    const broken = CENTER.replace('st.page = (ps !== null || n === null || n < 1) ? 1 : Math.floor(n);', 'st.page = (n === null || n < 1) ? (st.page || 1) : Math.floor(n);');
    assert.notEqual(broken, CENTER, '破坏必须命中页码规则');
    const ctx = { console, globalThis: {}, window: undefined, module: { exports: {} }, Math, Date, JSON, Number, String, Object, Array, Set, Map, Float32Array, fetch: async () => ({ ok: true }) };
    new vm.Script(broken, { filename: 'memory-center.broken-pager2.js' }).runInNewContext(ctx);
    const s = ctx.module.exports.step(depsOf(), Object.assign(blank(), { page: 4 }), 'page', { pageSize: 100 }, { host: HOST, apis: APIS });
    assert.equal(s.state.page, 4, '破坏后：换了条数还停在旧页');
});

test('P2-7 B3: 负控制 —— 单页也渲染跳页，A2 判据必须翻红', () => {
    const broken = CENTER.replace('if (multi) {\n            parts.push(\'<input class="ls-input ls-mc-jump"', 'if (true) {\n            parts.push(\'<input class="ls-input ls-mc-jump"');
    assert.notEqual(broken, CENTER, '破坏必须命中多页门');
    const ctx = { console, globalThis: {}, window: undefined, module: { exports: {} }, Math, Date, JSON, Number, String, Object, Array, Set, Map, Float32Array, fetch: async () => ({ ok: true }) };
    new vm.Script(broken, { filename: 'memory-center.broken-pager3.js' }).runInNewContext(ctx);
    const html = ctx.module.exports.pagerHtml({ page: 1, pageSize: 30, pages: 1, total: 7 });
    assert.ok(/data-role="jump"/.test(html), '破坏后：单页也给了跳页（假控件）');
});