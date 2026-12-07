/* P2-5「批量选择」：全选本页要真能全选，跨页选的条目要看得见，到上限要报不许静默丢。
 *
 * 修前的事实（不是假想）：
 *   ① 只有行上一个勾选框 + 一个「已选 N 条」读数：200 条一页时逐条点，等于没有批量；
 *   ② 跨页选的条目在处置前**完全看不见**（只有一个数字），也没法单独去掉一条（只能全清）；
 *   ③ 选到第 201 条时 `.slice(0, 200)` **静默丢**，用户以为选上了，实际没有。
 * 本档钉四件事：全选/反选本页以「本页真渲染行」为准 · 选区折面逐条可读 · 上限拒整批并具名 · 全程只读。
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
function hostOf() {
    return {
        worldProg: {
            commitmentLedger: { items: [
                { id: 'cm1', actor: '苏晴', counterpart: '林一', content: '住=老城', status: 'open', floor: 3, updatedFloor: 4, revision: 2 },
                { id: 'cm2', actor: '林一', counterpart: '阿青', content: '第二件', status: 'done', floor: 25, updatedFloor: 25, revision: 1 }
            ] },
            seedLedger: { items: [{ id: 's1', hook: '零楼伏笔', source: 'seedLedger', status: 'open', floor: 0, updatedFloor: 0, revision: 1 }] },
            parallelLedger: { items: [{ id: 'p1', title: '无楼层的事', who: [], status: 'open' }] },
            secretLedger: { items: [{ id: 'k1', keeper: '苏晴', secret: '她其实在躲', status: 'open', floor: 7 }] },
            recallEcho: null, echoLedger: null
        },
        _factVersionState: { facts: [
            { id: 'f1', subject: '苏晴', predicate: '住', value: '老城', origin: 'dialog', status: 'active', from: 1, to: 5, floor: 1, revision: 1 },
            { id: 'f2', subject: '苏晴', predicate: '住', value: '新城', origin: 'dialog', status: 'active', from: 6, to: null, floor: 6, revision: 2 }
        ] },
        _eventThreadState: { events: [] },
        _repairState: { repairs: [] }
    };
}
const HOST = hostOf();
const depsOf = (over) => Object.assign({
    query: Q.query, normalizeSpec: Q.normalizeSpec, upsertSaved: Q.upsertSaved,
    removeSaved: Q.removeSaved, replaySaved: Q.replaySaved, FILTERS: Q.FILTERS, LEDGERS: W.LEDGERS,
    FACT_LIFECYCLE: { RULES: FL.RULES, ACTION_SPEC: FL.ACTION_SPEC, DISPOSITIONS: FL.DISPOSITIONS },
    FACT_STATE: FS, versionsOf: FV.versionsOf, factState: () => HOST._factVersionState
}, over || {});
const blank = () => C.blankState();
function faceWith(over) {
    return C.dispatch(depsOf(), Object.assign(blank(), over || {}), { host: HOST, apis: APIS });
}

test('P2-5 A1: 选区折面逐条可读（本页 / 跨页分开数，不是只给一个总数）', () => {
    const face = faceWith({ actor: '苏晴' });
    assert.ok(face.rows.length > 0, '前置：先要有本页行');
    const onRef = face.rows[0].ref;
    const f = C.selectionFace(Object.assign({}, face, { selection: [onRef, '__off-page__'] }));
    assert.equal(f.kind, 'memory-center-selection');
    assert.equal(f.count, 2);
    assert.equal(f.onPageCount, 1);
    assert.equal(f.offPageCount, 1, '不在本页的那条必须单独计数');
    assert.equal(f.items[0].ref, onRef, '清单顺序 = 选区顺序（不改写用户的选择次序）');
    assert.equal(f.items[0].onPage, true);
    assert.equal(f.items[0].title, face.rows[0].title, '本页行的标题直接取本页真行');
    assert.equal(f.items[1].onPage, false);
    assert.ok(/不在本页/.test(f.note), 'note 必须说清「有几条不在本页」');
    assert.equal(f.cap, C.SELECTION_CAP);
    const empty = C.selectionFace(Object.assign({}, face, { selection: [] }));
    assert.equal(empty.count, 0);
    assert.equal(empty.note, '未选任何条');
});

test('P2-5 A2: 到上限时「再加选」被拒，且如实具名（不静默丢）', () => {
    const face = faceWith({ actor: '苏晴' });
    const full = [];
    for (let i = 0; i < C.SELECTION_CAP; i++) full.push('fake:' + i);
    const st = Object.assign(blank(), { selection: full });
    const s = C.step(depsOf(), st, 'select', { ref: 'fake:overflow', mode: 'add' }, { host: HOST, apis: APIS });
    assert.equal(s.ignored, 'selection-cap', '超上限必须具名（不许 slice 静默丢，也不许假装成功）');
    assert.equal(s.state.selection.length, C.SELECTION_CAP, '被拒时选区原样不动');
    assert.equal(s.selection.indexOf('fake:overflow'), -1, '被拒的条目不得混进选区');
    const sf = C.selectionFace(s);
    assert.equal(sf.atCap, true);
    assert.ok(/上限/.test(sf.note));
});

test('P2-5 A3: 全选本页 / 反选本页（以本页真行 refs 为准，重复选不产生重复条目）', () => {
    const face = faceWith({ actor: '苏晴' });
    const refs = face.rows.map((r) => r.ref);
    assert.ok(refs.length > 1, '前置：本页至少两行');
    const s1 = C.step(depsOf(), blank(), 'select', { mode: 'page-add', refs: refs }, { host: HOST, apis: APIS });
    assert.equal(s1.handled, true);
    assert.deepEqual(s1.selection.slice(), refs, '全选本页 = 本页每一条都进选区');
    const s2 = C.step(depsOf(), s1.state, 'select', { mode: 'page-add', refs: refs }, { host: HOST, apis: APIS });
    assert.equal(s2.selection.length, refs.length, '再点一次不得产生重复条目（去重）');
    const s3 = C.step(depsOf(), s2.state, 'select', { mode: 'page-remove', refs: [refs[0]] }, { host: HOST, apis: APIS });
    assert.equal(s3.selection.length, refs.length - 1, '反选本页按 refs 移除');
    assert.equal(s3.selection.indexOf(refs[0]), -1);
    const s4 = C.step(depsOf(), blank(), 'select', { mode: 'page-add', refs: [] }, { host: HOST, apis: APIS });
    assert.equal(s4.ignored, 'select-page-empty', '本页没有行时必须具名（不静默当作全选 0 条成功）');
});

test('P2-5 A4: 面板渲染出选区读数、全选/反选入口、已选清单与逐条移出', () => {
    const face = faceWith({ actor: '苏晴' });
    const onRef = face.rows[0].ref;
    const html = C.sheetHtml(Object.assign({}, face, { selection: [onRef, '__off-page__'] }));
    assert.ok(html.indexOf('已选 2 条') >= 0, '保留既有「已选 N 条」读数');
    assert.ok(/data-mc-sel-meta="1\/2"/.test(html), '机读属性必须给出「本页/总数」');
    assert.ok(html.indexOf('· 1 条不在本页') >= 0, '筛选条上要直接说清跨页条数');
    assert.ok(/data-mc="select-page" data-mode="page-add"/.test(html), '必须有「全选本页」');
    assert.ok(/data-mc="select-page" data-mode="page-remove"/.test(html), '必须有「反选本页」');
    assert.ok(/data-mc-sel-item="__off-page__" data-mc-sel-onpage="false"/.test(html), '跨页条目必须在清单里可读');
    assert.ok(/data-mc="select-remove" data-ref="__off-page__"/.test(html), '每条都要能单独移出选区');
    const empty = C.sheetHtml(Object.assign({}, face, { selection: [] }));
    assert.equal(/data-mc-selection=/.test(empty), false, '没选任何条时不出空清单块（不占位骗人）');
});

test('P2-5 A5: 面板接线 —— 全选本页只取本页真渲染行，勾选框支持自带 mode', () => {
    assert.ok(/data-mc="select-page"/.test(UI), '面板必须绑定 select-page');
    assert.ok(/\.ls-mc-rows \.ls-mc-row\[data-ref\]/.test(UI), 'refs 只能取本页真渲染行（不许用条件命中全集）');
    assert.ok(/\[data-mc="select-remove"\]/.test(UI), '清单内移出选区要有独立绑定（不与行勾选混用）');
    assert.ok(/stepOrg\('select', \{ ref: cb.dataset.ref, mode: 'remove' \}\)/.test(UI), '移出必须走内核 select/remove');
    assert.ok(/stepOrg\('select', \{ mode: b2\.dataset\.mode, refs: refs \}\)/.test(UI), '全选/反选必须交给内核 step，面板自己不算选区');
    assert.ok(/ls-mc-selrow-off/.test(UI), '跨页条目要有可辨认的样式');
});

test('P2-5 A6: 折面只读（不改 face.selection）', () => {
    const face = faceWith({ actor: '苏晴' });
    const sel = [face.rows[0].ref, '__off-page__'];
    const f2 = Object.assign({}, face, { selection: sel });
    const before = sel.slice();
    C.selectionFace(f2);
    assert.deepEqual(sel, before, 'selectionFace 不得改动传入的选区');
    assert.equal(f2.selection.length, 2);
    assert.equal(sel[1], '__off-page__');
});

test('P2-5 B1: 负控制 —— 把「在本页」判定抹成恒 false，A1 判据必须翻红', () => {
    const broken = CENTER.replace('const r = byRef[ref] || null;', 'const r = null;');
    assert.notEqual(broken, CENTER, '破坏必须命中本页判定');
    const ctx = { console, globalThis: {}, window: undefined, module: { exports: {} }, Math, Date, JSON, Number, String, Object, Array, Set, Map, Float32Array, fetch: async () => ({ ok: true }) };
    new vm.Script(broken, { filename: 'memory-center.broken-sel.js' }).runInNewContext(ctx);
    const face = faceWith({ actor: '苏晴' });
    const f = ctx.module.exports.selectionFace(Object.assign({}, face, { selection: [face.rows[0].ref] }));
    assert.equal(f.onPageCount, 0, '破坏后：本页的条目也被算成「不在本页」');
});

test('P2-5 B2: 负控制 —— 去掉去重，A3 判据必须翻红', () => {
    const broken = CENTER.replace('for (const x of next) if (uniq.indexOf(x) < 0) uniq.push(x);', 'for (const x of next) uniq.push(x);');
    assert.notEqual(broken, CENTER, '破坏必须命中去重');
    const ctx = { console, globalThis: {}, window: undefined, module: { exports: {} }, Math, Date, JSON, Number, String, Object, Array, Set, Map, Float32Array, fetch: async () => ({ ok: true }) };
    new vm.Script(broken, { filename: 'memory-center.broken-sel2.js' }).runInNewContext(ctx);
    const B = ctx.module.exports;
    const face = faceWith({ actor: '苏晴' });
    const refs = face.rows.map((r) => r.ref);
    const s1 = B.step(depsOf(), blank(), 'select', { mode: 'page-add', refs: refs }, { host: HOST, apis: APIS });
    const s2 = B.step(depsOf(), s1.state, 'select', { mode: 'page-add', refs: refs }, { host: HOST, apis: APIS });
    assert.ok(s2.selection.length > refs.length, '破坏后：再点一次就多出一倍条目');
});

test('P2-5 B3: 负控制 —— 上限改回静默 slice，A2 判据必须翻红', () => {
    const broken = CENTER.replace(
        "if (uniq.length > SELECTION_CAP) { act.ignored = 'selection-cap'; act.cap = SELECTION_CAP; return false; }",
        'if (uniq.length > SELECTION_CAP) { st.selection = uniq.slice(0, SELECTION_CAP); return true; }');
    assert.notEqual(broken, CENTER, '破坏必须命中上限分支');
    const ctx = { console, globalThis: {}, window: undefined, module: { exports: {} }, Math, Date, JSON, Number, String, Object, Array, Set, Map, Float32Array, fetch: async () => ({ ok: true }) };
    new vm.Script(broken, { filename: 'memory-center.broken-sel3.js' }).runInNewContext(ctx);
    const B = ctx.module.exports;
    const full = [];
    for (let i = 0; i < C.SELECTION_CAP; i++) full.push('fake:' + i);
    const s = B.step(depsOf(), Object.assign(blank(), { selection: full }), 'select', { ref: 'fake:overflow', mode: 'add' }, { host: HOST, apis: APIS });
    assert.notEqual(s.ignored, 'selection-cap', '破坏后：超上限不再具名报（静默丢）');
    assert.equal(s.state.selection.length, C.SELECTION_CAP);
});