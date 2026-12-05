/* P2-11「只读与可写可辨」：可写性不是布尔，是三档，且遮蔽行一律不发写动作。
 *
 * 修前实测（真串）：
 *   ① 查询行（账本投影）与角色记忆行长得一模一样，都带「沿革 / 定位」按钮；
 *      可写性只靠「有没有编辑按钮」间接表达 —— 按钮缺 handler 时又是 disabled，看着更像只读；
 *   ② 行上没有任何机读/人读标记说「这行能不能写」，玩家只能自己猜；
 *   ③ 遮蔽行照样拿到 row.revoke / row.dispute 这类真实写动作（点了真会写）。
 *
 * 本档钉（三档口径）：
 *   editable    在 memoryRows 且带 memoryItem，正文可改；
 *   disposition 不在 memoryRows，但带着写类动作（如撤销/争议）—— 能处置、改不了正文；
 *   readonly    都没有（遮蔽行也归这档，另带 readonly-masked 徽标）。
 *   违规只保留 `editable-without-entry`：说可编辑却没有可用 row.edit 入口。
 *   硬规矩：遮蔽行不发放写动作，被挡下的条数记 hiddenWrites（只作读数，不参与判档）。
 *
 * 诚实边界：
 *   · 判档依据是「行数据来源 + 真给出去的动作」，不探测 owner 槽位是否真可写；
 *     槽位级写入能力仍由 editMemory 的 `too-long` / `slot-missing` 等真实回报负责。
 *   · 自动化只到「渲染串里有没有可点暗示」这层，真机光标形状与 hover 观感未实测。
 *   · 只覆盖记忆控制中心这一面；其它视图的行（如档案列表）未纳入。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const read = (name) => fs.readFileSync(path.join(ROOT, name), 'utf8');
const require_ = createRequire(import.meta.url);
const CENTER = read('memory-center.js');
const ENGINE = read('engine-evidence-center.js');
const INDEX = read('index.js');
const UI = read('settings-ui.js');
const C = require_(path.join(ROOT, 'memory-center.js'));
const Q = require_(path.join(ROOT, 'evidence-query.js'));
const W = require_(path.join(ROOT, 'evidence-workbench.js'));
const FL = require_(path.join(ROOT, 'fact-lifecycle.js'));
const FV = require_(path.join(ROOT, 'fact-version.js'));
const FS = require_(path.join(ROOT, 'fact-state.js'));

const APIS = {};
for (const led of W.LEDGERS) APIS[led.id] = {};
const HOST = {
    worldProg: { commitmentLedger: { items: [] }, seedLedger: { items: [] }, parallelLedger: { items: [] }, secretLedger: { items: [] }, recallEcho: null, echoLedger: null },
    _factVersionState: { facts: [] }, _eventThreadState: { events: [] }, _repairState: { repairs: [] }
};
const deps = {
    query: Q.query, normalizeSpec: Q.normalizeSpec, upsertSaved: Q.upsertSaved,
    removeSaved: Q.removeSaved, replaySaved: Q.replaySaved, FILTERS: Q.FILTERS, LEDGERS: W.LEDGERS,
    FACT_LIFECYCLE: { RULES: FL.RULES, ACTION_SPEC: FL.ACTION_SPEC, DISPOSITIONS: FL.DISPOSITIONS },
    FACT_STATE: FS, versionsOf: FV.versionsOf, factState: () => HOST._factVersionState
};
const ctx = { host: HOST, apis: APIS };
const realFace = () => C.step(deps, C.blankState(), 'navigate', { to: 'list' }, ctx);

const VM_CTX = () => ({
    console, globalThis: {}, window: undefined, module: { exports: {} },
    Math, Date, JSON, Number, String, Object, Array, Set, Map, Float32Array,
    fetch: async () => ({ ok: true })
});

/** 夹具：一行账本投影（带撤销/争议 = 可处置）+ 一行遮蔽 + 一行角色记忆（可编辑）。 */
function faceWithRows(extra) {
    const base = realFace();
    return Object.assign({}, base, {
        rows: [
            { ref: 'commitment:1', ledger: 'commitment', ledgerLabel: '承诺账', title: '甲答应乙', floor: 3, status: 'open' },
            { ref: 'secret:9', ledger: 'secret', ledgerLabel: '秘密账', title: '身世', floor: 7, status: 'sealed', masked: true }
        ],
        memoryRows: [
            { ref: 'core:1', title: '她是剑修', floor: 2, status: 'active', memoryItem: { text: '她是剑修' } }
        ]
    }, extra || {});
}

const byRefOf = (f) => {
    const out = {};
    for (const it of f.items) out[it.ref] = it;
    return out;
};

test('P2-11 A1: 三档判定 —— 可改正文 / 可处置 / 只读各一行，且各带具名来源', () => {
    const f = C.accessFace(faceWithRows());
    assert.equal(f.kind, 'memory-center-row-access');
    assert.equal(f.total, 3);
    assert.deepEqual(f.byLevel, { editable: 1, disposition: 1, readonly: 1 });
    assert.equal(f.writableCount, 1, '可改正文只有角色记忆行');
    assert.equal(f.dispositionCount, 1);
    assert.equal(f.readonlyCount, 1);
    assert.equal(f.ok, true);
    assert.deepEqual(f.violations, []);
    const b = byRefOf(f);
    assert.equal(b['core:1'].level, 'editable');
    assert.equal(b['core:1'].why, 'role-memory');
    assert.equal(b['commitment:1'].level, 'disposition', '带撤销/争议的账本行是「能处置」不是「能改」');
    assert.equal(b['commitment:1'].why, 'ledger-disposition');
    assert.ok(b['commitment:1'].writeActions.length >= 1, '可处置档必须点名能做什么：' + JSON.stringify(b['commitment:1'].writeActions));
    assert.equal(b['commitment:1'].writable, false, '可处置不等于可编辑');
    assert.equal(b['secret:9'].level, 'readonly');
    assert.equal(b['secret:9'].why, 'masked');
    assert.match(f.note, /可改正文 1 行/);
    assert.match(f.note, /可处置 1 行/);
    assert.match(f.note, /只读 1 行/);
});

test('P2-11 A2: 遮蔽行一律不发写动作 —— 挡下的条数是读数，不是判档依据', () => {
    const f = C.accessFace(faceWithRows());
    const b = byRefOf(f);
    assert.equal(b['secret:9'].hiddenWrites, 2, '遮蔽行本该挡住 2 个写动作（revoke/dispute），实 ' + b['secret:9'].hiddenWrites);
    assert.deepEqual(b['secret:9'].writeActions, [], '遮蔽行不得留下任何写动作');
    assert.equal(f.hiddenWrites, 2);
    assert.match(f.note, /遮蔽行另挡下 2 个写动作/);
    /* 未遮蔽的同类账本行照旧拿到这两个动作 —— 说明挡的是「遮蔽」，不是把所有写动作一刀砍掉。 */
    assert.deepEqual(b['commitment:1'].writeActions.slice(0, 2).sort(), ['row.dispute', 'row.revoke']);
});

test('P2-11 A3: 真渲染串 —— 三档徽标文案互不相同，且遮蔽行段落内一个写动作都没有', () => {
    const html = C.sheetHtml(faceWithRows());
    assert.ok(html.indexOf('data-mc-access="readonly-masked"') >= 0, '缺遮蔽徽标');
    assert.ok(html.indexOf('只读 · 正文遮蔽') >= 0);
    assert.ok(html.indexOf('data-mc-access="disposition"') >= 0, '缺可处置徽标');
    assert.ok(html.indexOf('可处置 · 改不了正文') >= 0, '可处置必须说清「改不了正文」，不能只说「可写」');
    /* 纯只读档要另造：本仓账本行默认都带撤销/争议（可处置），没有写动作的账本行才是只读。 */
    const base2 = realFace();
    const quiet = Object.assign({}, base2, {
        actions: (base2.actions || []).filter((a) => a && a.kind !== 'write' && a.declaredKind !== 'write'),
        rows: [{ ref: 'commitment:1', ledger: 'commitment', ledgerLabel: '承诺账', title: '甲答应乙' }],
        memoryRows: []
    });
    const html2 = C.sheetHtml(quiet);
    assert.ok(html2.indexOf('data-mc-access="readonly"') >= 0, '缺只读徽标');
    assert.ok(html2.indexOf('只读 · 查询结果') >= 0, '只读徽标文案要能读');
    assert.equal(C.accessFace(quiet).items[0].level, 'readonly');
    assert.ok(html.indexOf('data-mc-access="writable"') >= 0, '缺可编辑徽标');
    assert.ok(html.indexOf('data-mc-writable="true"') >= 0, '记忆行机读属性必须是 true');
    /* 四档文案两两不同（不能靠换个 data 属性冒充）。 */
    const labels = ['只读 · 正文遮蔽', '可处置 · 改不了正文', '只读 · 查询结果', '可编辑'];
    assert.equal(new Set(labels).size, 4);
    for (const s of labels) assert.ok((html + html2).indexOf(s) >= 0, '缺文案：' + s);
    /* 遮蔽行片段内不得出现写动作入口。 */
    const i = html.indexOf('data-ref="secret:9"');
    const j = html.indexOf('data-ref="core:1"');
    assert.ok(i >= 0 && j > i, '抽不到遮蔽行片段');
    const seg = html.slice(i, j);
    for (const a of ['row.revoke', 'row.dispute', 'row.edit', 'row.pin', 'row.forget']) {
        assert.equal(seg.indexOf('data-action="' + a + '"') < 0, true, '遮蔽行不得出现写动作按钮：' + a);
    }
    /* 只读/可写两档的光标与 hover 靠机读属性分开。 */
    assert.match(html, /data-ref="core:1"[^>]*data-mc-writable="true"/);
});

test('P2-11 A4: 动作单一真源 —— rowActionsFor 第 4 参遮写不遮读', () => {
    const acts = C.ACTIONS;
    const open = C.rowActionsFor(acts, 'row', false, false).map((a) => a.id);
    const shut = C.rowActionsFor(acts, 'row', false, true).map((a) => a.id);
    assert.ok(open.indexOf('row.revoke') >= 0, '未遮蔽时必须给得出撤销，实 ' + JSON.stringify(open));
    assert.equal(shut.indexOf('row.revoke'), -1, '遮蔽后不得给撤销，实 ' + JSON.stringify(shut));
    assert.equal(shut.indexOf('row.dispute'), -1, '遮蔽后不得给争议');
    /* 读类动作不受影响（否则「看不见正文」连「沿革」都点不了，是另一种坑）。 */
    const read = (list) => list.filter((id) => id === 'row.jump' || id === 'row.lineage');
    assert.deepEqual(read(shut), read(open), '遮蔽不得顺带砍掉读动作');
    /* 第 4 参缺省时按不遮蔽处理（向后兼容，调用点不必全改）。 */
    assert.deepEqual(C.rowActionsFor(acts, 'row', false).map((a) => a.id), open);
});

test('P2-11 A5: 说可编辑却没有编辑入口 = 唯一保留的违规', () => {
    const base = realFace();
    const noEdit = (base.actions || []).filter((a) => a && a.id !== 'row.edit');
    const f = C.accessFace(Object.assign({}, base, {
        rows: [],
        memoryRows: [{ ref: 'core:1', title: '她是剑修', memoryItem: { text: '她是剑修' } }],
        actions: noEdit
    }));
    assert.equal(f.items[0].level, 'editable');
    assert.equal(f.items[0].editAvailable, false);
    assert.equal(f.items[0].violation, 'editable-without-entry');
    assert.equal(f.ok, false);
    assert.equal(f.violations.length, 1);
    assert.match(f.note, /可达性自相矛盾/);
});

test('P2-11 A6: 判据只读、不抛、垃圾输入不冒充', () => {
    for (const bad of [null, undefined, 'x', 0, {}, []]) {
        const f = C.accessFace(bad);
        assert.equal(f.total, 0);
        assert.equal(f.violations.length, 0);
        assert.equal(f.writableCount, 0, '没有行就不能冒充「有可写行」');
        assert.equal(f.ok, true);
    }
});

test('P2-11 A7: 三段接线齐 + 四档徽标各有样式 + 只读行不给可点暗示', () => {
    assert.ok(ENGINE.indexOf('memoryCenterAccess(face)') >= 0, 'engine 必须委托 accessFace');
    assert.ok(ENGINE.indexOf("typeof C.accessFace !== 'function'") >= 0, 'engine 缺模块缺席的具名 reason');
    assert.ok(INDEX.indexOf('M.memoryCenterAccess(face)') >= 0, 'index 宿主方法表必须转发');
    assert.ok(UI.indexOf('.ls-mc-row[data-mc-writable="false"] { cursor: default; }') >= 0, '只读行必须去掉手型光标');
    assert.ok(UI.indexOf('.ls-mc-row[data-mc-writable="false"]:hover { background: transparent; }') >= 0, '只读行不得有 hover 高亮');
    assert.ok(UI.indexOf('.ls-mc-row[data-mc-writable="true"]:hover') >= 0, '可写行要有 hover 反馈');
    for (const k of ['writable', 'disposition', 'readonly', 'readonly-masked']) {
        assert.ok(UI.indexOf('.ls-mc-access[data-mc-access="' + k + '"]') >= 0, '徽标缺样式：' + k);
    }
});

test('P2-11 B1: 负控制 —— 撤掉遮蔽过滤，A2 判据必须翻红', () => {
    const broken = CENTER.replace(
        "            if (masked === true && (a.declaredKind || a.kind) === 'write') continue;",
        '            /* 破坏：不过滤遮蔽 */');
    assert.notEqual(broken, CENTER, '破坏必须命中遮蔽过滤行');
    const c = VM_CTX();
    new vm.Script(broken, { filename: 'memory-center.broken-masked.js' }).runInNewContext(c);
    const cx = c.module.exports;
    const got = cx.rowActionsFor(cx.ACTIONS, 'row', false, true).map((a) => a.id);
    assert.ok(got.indexOf('row.revoke') >= 0, '破坏后遮蔽行又拿到撤销，实 ' + JSON.stringify(got));
    const f = cx.accessFace(faceWithRows());
    assert.equal(byRefOf(f)['secret:9'].hiddenWrites, 0, '破坏后 hiddenWrites 归零');
    assert.notEqual(f.note, C.accessFace(faceWithRows()).note);
});

test('P2-11 B2: 负控制 —— 把「可处置」文案说成「只读」，A3 必须翻红', () => {
    /* [P2-15] 文案走键后渲染串里不再有那句字面量，破坏点改成「把可处置档的键换成只读档的键」——
     *   这正是玩家会踩的那种错：能撤销的行被说成只读。 */
    const broken = CENTER.replace("t('mc.access.disposition')", "t('mc.access.readonly')");
    assert.notEqual(broken, CENTER, '破坏必须命中可处置档的取词');
    const c = VM_CTX();
    new vm.Script(broken, { filename: 'memory-center.broken-tag.js' }).runInNewContext(c);
    const cx = c.module.exports;
    const html = cx.sheetHtml(faceWithRows());
    assert.equal(html.indexOf('可处置 · 改不了正文') >= 0, false, '破坏后「可处置」这档没人说了');
    /* 三档里两档文案相同 = 分档失效。 */
    const kinds = ['只读 · 正文遮蔽', '只读 · 查询结果'].filter((s) => html.indexOf(s) >= 0);
    assert.ok(kinds.length >= 1);
});

test('P2-11 B3: 负控制 —— 让可处置行也说成可编辑，A1 必须翻红', () => {
    const broken = CENTER.replace(
        "            const level = masked ? 'readonly' : (isMem ? 'editable' : (writes.length ? 'disposition' : 'readonly'));",
        "            const level = masked ? 'readonly' : (isMem || writes.length ? 'editable' : 'readonly');");
    assert.notEqual(broken, CENTER, '破坏必须命中分档计算');
    const c = VM_CTX();
    new vm.Script(broken, { filename: 'memory-center.broken-level.js' }).runInNewContext(c);
    const cx = c.module.exports;
    const f = cx.accessFace(faceWithRows());
    assert.equal(f.byLevel.disposition, 0, '破坏后「可处置」档消失（被并进可编辑）');
    assert.equal(f.writableCount, 2, '破坏后可写被虚报成 2 行');
});