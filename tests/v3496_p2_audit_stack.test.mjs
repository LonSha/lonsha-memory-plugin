/* P2-4「撤销栈可视化」：栈是宿主的，折面是内核的，面板只按面渲染。
 *
 * 为什么不能只在面板里数长度：
 *   撤销栈本身是 LIFO（`undoLastOp` 只 pop 栈顶）。可视化若只说「剩 3 项」，
 *   用户不知道下一次撤销的是哪一条 —— 点下去才发现撤错了，已经落盘。
 *   本档钉四件事：
 *     ① 折面给出**逐项**读数（描述、原始下标、是否带撤销实现）；
 *     ② 顺序可复算：栈顶在前，`items[k].index === count-1-k`；
 *     ③ 只读：折面不许改传进来的栈；
 *     ④ 接线三处都要在（memory-center 折面 / engine 委托 / index 宿主方法表）——
 *        ④ 是对 P2-2 的补洞：那时只写了 engine 侧，宿主方法表漏了转发，
 *        真宿主会永远报 host-absent（实现写了没接上 = 没做）。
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
const ENGINE = read('engine-evidence-center.js');
const INDEX = read('index.js');
const UI = __lsUI(f => read(f));
const C = require_(path.join(ROOT, 'memory-center.js'));

test('P2-4 A1: 空栈是「确实没有」，不是「判不了」', () => {
    for (const input of [[], undefined, null, 'not-an-array']) {
        const f = C.auditStackFace(input);
        assert.equal(f.kind, 'memory-center-audit-stack');
        assert.equal(f.count, 0);
        assert.deepEqual(f.items, []);
        assert.equal(f.empty, true);
        assert.equal(f.nextIndex, -1);
        assert.equal(f.nextDesc, '');
        assert.equal(f.writesNothing, true);
        assert.ok(/暂无/.test(f.note), '空态必须说清「暂无可撤销」，不能空着');
    }
});

test('P2-4 A2: 栈顶在前、原始下标可复算，且只有栈顶被标成「下一项」', () => {
    const stack = [{ desc: '最早', undo: () => {} }, { desc: '中间', undo: () => {} }, { desc: '最新', undo: () => {} }];
    const f = C.auditStackFace(stack);
    assert.equal(f.count, 3);
    assert.equal(f.items.length, 3);
    assert.equal(f.items[0].desc, '最新', 'items[0] 必须是栈顶（最后推入的那条）');
    assert.equal(f.items[2].desc, '最早');
    for (let k = 0; k < f.items.length; k++) assert.equal(f.items[k].index, f.count - 1 - k, '下标可复算');
    assert.equal(f.items.filter((x) => x.next === true).length, 1, '只能有一项是「下一项」');
    assert.equal(f.items[0].next, true);
    assert.equal(f.nextIndex, 2, 'nextIndex 是栈顶在原始数组里的下标');
    assert.equal(f.nextDesc, '最新');
});

test('P2-4 A3: 描述字段两处写入点都认（desc / label），都没有才落「未命名操作」', () => {
    const stack = [
        { desc: '有 desc', undo: () => {} },
        { label: '有 label', undo: () => {} },
        { undo: () => {} },
        { desc: '   ', label: '  ', undo: () => {} }
    ];
    const f = C.auditStackFace(stack);
    const byIndex = (i) => f.items.find((x) => x.index === i).desc;
    assert.equal(byIndex(0), '有 desc');
    assert.equal(byIndex(1), '有 label', 'label 也是本栈的合法描述来源（_memOps 推的对象只有 label）');
    assert.equal(byIndex(2), '未命名操作', '两个字段都没有 则 具名兜底，不编造内容');
    assert.equal(byIndex(3), '未命名操作', '空白描述等同没有');
});

test('P2-4 A4: hasUndo 如实读（没带撤销实现的项不许装成可撤）', () => {
    const stack = [{ desc: '可撤', undo: () => {} }, { desc: '没实现' }];
    const f = C.auditStackFace(stack);
    assert.equal(f.items[0].hasUndo, false, '栈顶「没实现」必须如实 false');
    assert.equal(f.items[1].hasUndo, true);
    assert.equal(f.nextUndoable, false, 'nextUndoable 取栈顶真值');
    const g = C.auditStackFace([{ desc: 'x', undo: () => {} }]);
    assert.equal(g.nextUndoable, true);
});

test('P2-4 A5: 折面只读 —— 不改栈、不出共享引用', () => {
    const stack = [{ desc: 'a', undo: () => {} }, { desc: 'b' }];
    const beforeLen = stack.length;
    const beforeRefs = stack.slice();
    const f = C.auditStackFace(stack);
    assert.equal(stack.length, beforeLen, '长度不得被改');
    for (let i = 0; i < beforeLen; i++) assert.equal(stack[i], beforeRefs[i], '元素不得被替换');
    f.items[0].desc = '被面板改坏了';
    assert.equal(stack[1].desc, 'b', '改 items 不得回写栈（否则可视化变成第二份状态）');
    assert.equal(f.writesNothing, true);
});

test('P2-4 A6: 接线三处都在（折面 / engine 委托 / index 宿主方法表），面板按面渲染', () => {
    assert.ok(/function auditStackFace\(stack, opts\)/.test(CENTER), '内核必须有 auditStackFace');
    assert.ok(/auditStackFace, AUDIT_CAP,/.test(CENTER), '必须导出（否则 engine 委托取不到）');
    assert.ok(/memoryCenterAuditStack\(stack, opts\) \{/.test(ENGINE), 'engine 侧必须有委托');
    assert.ok(/memoryCenterAuditStack\(stack, opts\) \{ const M = _moduleLib/.test(INDEX), 'index 宿主方法表必须转发（缺了真宿主恒报 host-absent）');
    assert.ok(/memoryCenterRowJump\(face, ref\) \{ const M = _moduleLib/.test(INDEX), 'P2-2 的跳转同样必须在宿主方法表里（本档补洞判据）');
    assert.ok(/data-mc="audit-stack"/.test(UI), '面板必须渲染撤销栈小节');
    assert.ok(/data-mc-audit-count=/.test(UI), '必须把栈长写成机读属性（可复算）');
    assert.ok(/data-mc-audit-item=/.test(UI), '必须逐项渲染');
    assert.ok(/暂无可撤销的人工干预/.test(UI), '空态要有具名文案');
    assert.ok(/data-mc="audit-undo"/.test(UI), '必须有「撤销栈顶」入口');
    assert.ok(/await plugin\.undoLastOp\(\)/.test(UI), '撤销必须走既有 undoLastOp，不另写一套 pop');
});

test('P2-4 B1: 负控制 —— 抹掉描述兜底，A3 判据必须翻红', () => {
    const broken = CENTER.replace("desc: raw || '未命名操作',", "desc: raw,");
    assert.notEqual(broken, CENTER, '破坏必须命中描述兜底');
    const m = { exports: {} };
    /* 用真源码在隔离上下文里跑一遍：改动的是真文件内容，不是另写一份替身。 */
    const ctx = { console, globalThis: {}, window: undefined, module: m, Math, Date, JSON, Number, String, Object, Array, Set, Map, Float32Array, fetch: async () => ({ ok: true }) };
    new vm.Script(broken, { filename: 'memory-center.broken.js' }).runInNewContext(ctx);
    const f = ctx.module.exports.auditStackFace([{ undo: () => {} }]);
    assert.equal(f.items[0].desc, '', '破坏后：没有描述就真的空着 —— 正是本项要消灭的形态');
});

test('P2-4 B2: 负控制 —— 顺序改成「最旧在前」，A2 判据必须翻红', () => {
    const broken = CENTER.replace('for (let i = count - 1; i >= 0; i--) {', 'for (let i = 0; i < count; i++) {');
    assert.notEqual(broken, CENTER, '破坏必须命中遍历方向');
    const m = { exports: {} };
    const ctx = { console, globalThis: {}, window: undefined, module: m, Math, Date, JSON, Number, String, Object, Array, Set, Map, Float32Array, fetch: async () => ({ ok: true }) };
    new vm.Script(broken, { filename: 'memory-center.broken2.js' }).runInNewContext(ctx);
    const f = ctx.module.exports.auditStackFace([{ desc: '最早' }, { desc: '最新' }]);
    assert.equal(f.items[0].desc, '最早', '破坏后：栈顶跑到最后 —— 面板就会把「最早」标成下一项');
});

test('P2-4 B3: 负控制 —— 删掉宿主方法表的 rowJump 转发，A6 判据必须翻红', () => {
    const line = INDEX.split('\n').find((l) => l.indexOf('memoryCenterRowJump(face, ref) { const M = _moduleLib') === 0 || l.trim().indexOf('memoryCenterRowJump(face, ref) { const M = _moduleLib') === 0);
    assert.ok(line, '前置：真源码里确实有这条转发');
    const broken = INDEX.replace(line + '\n', '');
    assert.notEqual(broken, INDEX);
    assert.ok(!/memoryCenterRowJump\(face, ref\) \{ const M = _moduleLib/.test(broken), 'A6 判据在破坏源上必须报出缺转发');
});