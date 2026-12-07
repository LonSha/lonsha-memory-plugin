/* P2-12「二次确认」：破坏性动作两层确认，且都记审计。
 *
 * 修前实测（读真源码）：
 *   ① `row.forget` 一次点击就把记忆从 bank 里删掉（settings-ui 直接 eng.memoryCenterForget(ref, {})），
 *      面板没有确认条、内核 forgetRow 也不看任何确认位；
 *   ② `row.revoke` 同样一次点击撤回一条事实 —— 撤回在 fact-version 里是**不可原地恢复**的；
 *   ③ 撤销栈顶（`data-mc="audit-undo"`）同样一按就 pop；
 *   ④ 「差点删掉」这件事没有任何留痕：取消发生在 toast 里，事后查不到。
 *
 * 本档钉（两层 + 台账）：
 *   第一层 面板：破坏性动作第一击只武装（内核 `confirmStep` 状态机），出确认条，不调 handler；
 *   第二层 真源/出口：`confirmGate` 没收到 `confirm === true` 就返回 `needs-confirm`，
 *          内核 `forgetRow` 与宿主 `memoryCenterForget` / `memoryCenterRevoke` 各自独立过闸。
 *   台账：每次武装 / 放行 / 取消 / 拒收都进 `_mcConfirmLog`，面板用 `confirmLogFace` 渲染。
 *
 * 诚实边界：
 *   · 本档验的是「判据 + 闸门 + 状态机 + 接线」，真机点击时序（确认条出现位置）未实测；
 *   · 未登记动作按破坏性处理（宁可多问一句）—— 这是**故意保守**，不是「全都危险」；
 *   · level 1（删条件 / 撤销栈顶）只问一次、出口不拦：它们改的是组织态，不是正文或事实；
 *   · 台账只留最近 40 条（宿主侧裁剪），不是审计级不可篡改日志。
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

const VM_CTX = () => ({
    console, globalThis: {}, window: undefined, module: { exports: {} },
    Math, Date, JSON, Number, String, Object, Array, Set, Map, Float32Array,
    fetch: async () => ({ ok: true })
});
const loadBroken = (src, name) => {
    const c = VM_CTX();
    new vm.Script(src, { filename: name }).runInNewContext(c);
    return c.module.exports;
};

test('P2-12 A1: 判据单一真源 —— 哪些动作要问两句，按表判且具名层级', () => {
    const forget = C.confirmFace('row.forget');
    assert.equal(forget.kind, 'memory-center-confirm');
    assert.equal(forget.destructive, true);
    assert.equal(forget.level, 2);
    assert.deepEqual(forget.layers, ['ui', 'exit'], '两层：面板 + 出口');
    assert.equal(forget.undoable, true, '遗忘可恢复，文案要能说清');
    assert.match(forget.text, /遗忘/);
    const revoke = C.confirmFace('row.revoke');
    assert.equal(revoke.level, 2);
    assert.equal(revoke.undoable, false, '撤回不可原地恢复');
    /* level 1：只改组织态，问一次就够（出口不拦）。 */
    for (const id of ['audit.undo', 'saved.remove']) {
        const f = C.confirmFace(id);
        assert.equal(f.level, 1, id + ' 应为 1 档');
        assert.equal(f.destructive, false, id + ' 不该走出口闸门');
        assert.deepEqual(f.layers, ['ui']);
    }
    /* 只读动作不问。 */
    for (const id of ['row.detail', 'row.export', 'saved.replay', 'query.reset']) {
        const f = C.confirmFace(id);
        assert.equal(f.level, 0, id + ' 不该打断');
        assert.equal(f.destructive, false);
        assert.deepEqual(f.layers, []);
    }
    /* 已登记、可撤销的写动作（编辑 / 置顶）：编辑框与按钮本身即那一次确认，不额外打断。 */
    for (const id of ['row.edit', 'row.pin', 'query.save']) {
        const f = C.confirmFace(id);
        assert.equal(f.level, 0, id + ' 已有自己的那一次确认');
        assert.equal(f.destructive, false);
        assert.match(f.note, /不额外打断/);
    }
    /* 批量条数要说进文案（「删 12 条」不能只说「删」）。 */
    assert.match(C.confirmFace('row.forget', { rows: 12 }).text, /共 12 条/);
    assert.equal(C.confirmFace('row.forget', { rows: 1 }).text, C.confirmFace('row.forget').text);
});

test('P2-12 A2: 未登记动作按破坏性处理（宁可多问一句，不冒充安全）', () => {
    for (const id of ['row.unknown', '', 'row.forget2', 'batch.purge']) {
        const f = C.confirmFace(id);
        assert.equal(f.destructive, true, '未登记不得自称安全：' + id);
        assert.equal(f.level, 2);
        assert.deepEqual(f.layers, ['ui', 'exit']);
        assert.match(f.note, /未登记/);
    }
    /* 但它是「保守」不是「诬告」：note 要说清这是保守判定。 */
    assert.match(C.confirmFace('row.unknown').note, /宁可多问一句/);
});

test('P2-12 A3: 出口闸门 —— 没确认就拒收，且拒收是失败回报不是抛错', () => {
    const g = C.confirmGate('row.forget', {});
    assert.ok(g, '未确认必须拦');
    assert.equal(g.ok, false);
    assert.equal(g.reason, 'needs-confirm');
    assert.equal(g.changed, false, '拒收不得声称有变化');
    assert.equal(g.confirm.level, 2, '拒收要把「问什么」一起带回去');
    assert.equal(C.confirmGate('row.forget', { confirm: true }), null, '确认后放行');
    assert.ok(C.confirmGate('row.forget', { confirm: 'true' }), '字符串 true 不算确认');
    assert.ok(C.confirmGate('row.forget', { confirm: 1 }), '数字 1 也不算确认');
    /* level 1 / 0 出口不拦（面板问过就够）。 */
    assert.equal(C.confirmGate('audit.undo', {}), null);
    assert.equal(C.confirmGate('row.detail', {}), null);
});

test('P2-12 A4: 两击状态机 —— 第一击武装、第二击放行、超时重武装、换行重武装', () => {
    const t0 = 1000000;
    const s1 = C.confirmStep(null, 'row.forget', 'core:1', t0);
    assert.equal(s1.status, 'armed');
    assert.deepEqual(s1.pending, { id: 'row.forget', ref: 'core:1', ts: t0 });
    const s2 = C.confirmStep(s1.pending, 'row.forget', 'core:1', t0 + 3000);
    assert.equal(s2.status, 'second');
    assert.equal(s2.pending, null, '放行后必须清武装（否则第二下变第三下）');
    /* 换行：不能拿 A 行的确认去删 B 行。 */
    assert.equal(C.confirmStep(s1.pending, 'row.forget', 'core:2', t0 + 3000).status, 'armed');
    /* 换动作同理。 */
    assert.equal(C.confirmStep(s1.pending, 'row.revoke', 'core:1', t0 + 3000).status, 'armed');
    /* 超时：走开一会儿再回来，第二击不该直接删。 */
    const late = C.confirmStep(s1.pending, 'row.forget', 'core:1', t0 + C.CONFIRM_TTL + 1);
    assert.equal(late.status, 'expired');
    assert.match(late.note, /已失效/);
    assert.equal(late.pending.ts, t0 + C.CONFIRM_TTL + 1, '失效后重新武装，时间取当下');
    /* 恰好等于 TTL 边界仍算有效（判据要说清边界）。 */
    assert.equal(C.confirmStep(s1.pending, 'row.forget', 'core:1', t0 + C.CONFIRM_TTL).status, 'second');
});

test('P2-12 A5: 真源第二层 —— forgetRow 不带确认一个字都不动', () => {
    const events = [];
    const bank = new Map();
    bank.set('苏晴', [{ id: 'm1', text: '旧的角色记忆' }]);
    const slot = {
        deleteMemory(char, id) { events.push('delete:' + id); bank.get(char).splice(0, 1); return true; },
        restoreMemory(char, id) { events.push('restore:' + id); bank.get(char).push({ id: id, text: '旧的角色记忆' }); return true; }
    };
    const host = { charMem: slot };
    const ref = 'char-mem:' + encodeURIComponent('苏晴') + ':m1';
    const plain = C.forgetRow(host, ref, {});
    assert.equal(plain.ok, false, '未确认不得写入');
    assert.equal(plain.reason, 'needs-confirm');
    assert.equal(events.length, 0, '未确认时写入面一次都没被调用');
    assert.equal(bank.get('苏晴').length, 1, '记忆还在');
    const done = C.forgetRow(host, ref, { confirm: true });
    assert.equal(done.ok, true);
    assert.deepEqual(events, ['delete:m1']);
    /* undo 是恢复动作，本身不破坏，不需要确认位（否则「想恢复也恢复不了」）。 */
    const back = C.forgetRow(host, ref, { undo: true });
    assert.equal(back.ok, true, '撤销不该被第二层拦住');
});

test('P2-12 A6: 确认台账 —— 五档分别计数，且说清「还没有记录」不等于「都安全」', () => {
    const empty = C.confirmLogFace([]);
    assert.equal(empty.total, 0);
    assert.equal(empty.writesNothing, true);
    assert.match(empty.note, /还没有二次确认记录/);
    const log = [
        { ts: 1, id: 'row.forget', ref: 'core:1', outcome: 'armed', layer: 'ui', desc: '遗忘' },
        { ts: 2, id: 'row.forget', ref: 'core:1', outcome: 'done', layer: 'ui', desc: '遗忘' },
        { ts: 3, id: 'row.revoke', ref: 'c:2', outcome: 'cancelled', layer: 'ui', desc: '撤回' },
        { ts: 4, id: 'row.forget', ref: 'core:9', outcome: 'rejected', layer: 'exit', desc: '遗忘' },
        { ts: 5, id: 'row.forget', ref: 'core:8', outcome: 'expired', layer: 'ui', desc: '遗忘' }
    ];
    const f = C.confirmLogFace(log);
    assert.equal(f.total, 5);
    assert.deepEqual(f.counts, { armed: 1, done: 1, cancelled: 1, rejected: 1, expired: 1 });
    assert.equal(f.items[0].outcome, 'expired', '最新一条在最前（栈顶口径）');
    assert.equal(f.items.length, 5);
    assert.match(f.note, /放行 1/);
    assert.match(f.note, /取消 1/);
    /* cap 只截显示，不截总数 —— 截了总数就成了「少报」。 */
    assert.equal(C.confirmLogFace(log, { cap: 2 }).items.length, 2);
    assert.equal(C.confirmLogFace(log, { cap: 2 }).total, 5);
});

test('P2-12 A7: 接线齐 —— 面板、宿主出口、内核三处都在（缺一层就只是「问了一句」）', () => {
    /* 面板层：确认条 + 武装 + confirm 位真的传下去。 */
    assert.ok(UI.indexOf('data-mc-confirm-bar') >= 0, '面板缺确认条');
    assert.ok(UI.indexOf('const mcArm = (host, id, ref, face) =>') >= 0, '面板缺统一武装入口');
    assert.ok(UI.indexOf('s.memoryCenterConfirmFace(id, {})') >= 0, '面板必须读内核判据');
    assert.ok(UI.indexOf("if (!mcArm(b2, id, ref, _face)) return;") >= 0, '第一击必须拦住、不许调 handler');
    assert.ok(UI.indexOf('confirm: _confirmed === true') >= 0, '确认位必须传给 handler');
    assert.ok(UI.indexOf('eng.memoryCenterForget(ref, { confirm: ') >= 0, '遗忘出口必须带确认位');
    assert.ok(UI.indexOf("eng.memoryCenterRevoke(id, { note: 'center-row-revoke', confirm: ") >= 0, '撤回出口必须带确认位');
    assert.ok(UI.indexOf("s.memoryCenterConfirmFace('audit.undo', {})") >= 0, '撤销栈顶也要问');
    assert.ok(UI.indexOf('data-mc="confirm-log"') >= 0, '面板必须显示确认台账');
    /* 出口层：宿主两条出口各自过闸（任一层漏都不至于误删）。 */
    assert.match(INDEX, /memoryCenterForget\(ref, opts\) \{[\s\S]{0,400}confirmGate\('row\.forget'/);
    assert.match(INDEX, /memoryCenterRevoke\(id, note\) \{[\s\S]{0,500}confirmGate\('row\.revoke'/);
    assert.ok(INDEX.indexOf('memoryCenterConfirmFace(actionId, opts)') >= 0, 'index 必须转发判据');
    assert.ok(INDEX.indexOf('memoryCenterConfirmStep(pending, actionId, ref, now)') >= 0, 'index 必须转发状态机');
    assert.ok(INDEX.indexOf('memoryCenterConfirmLog(log, opts)') >= 0, 'index 必须转发台账');
    /* 引擎层：委托在场，且模块缺席时**按破坏性处理**（不冒充安全）。 */
    assert.ok(ENGINE.indexOf('memoryCenterConfirmFace(actionId, opts)') >= 0);
    assert.ok(ENGINE.indexOf('memoryCenterConfirmStep(pending, actionId, ref, now)') >= 0);
    assert.ok(ENGINE.indexOf('memoryCenterConfirmLog(log, opts)') >= 0);
    const absent = ENGINE.indexOf('二次确认判据不在场');
    assert.ok(absent > 0, '模块缺席要有具名 reason');
    assert.ok(ENGINE.slice(absent, absent + 200).indexOf('按破坏性处理') > 0, '缺席时不能当安全');
});

test('P2-12 B1: 负控制 —— 抹掉出口闸门，A5 的「未确认不写」必须翻红', () => {
    const broken = CENTER.replace(
        "            const gate = confirmGate('row.forget', o);\n            if (gate) return Object.assign(out, { reason: gate.reason, confirm: gate.confirm });",
        '            /* 破坏：不过闸 */');
    assert.notEqual(broken, CENTER, '破坏必须命中 forgetRow 闸门');
    const cx = loadBroken(broken, 'memory-center.broken-gate.js');
    const events = [];
    const host = { charMem: { deleteMemory: () => { events.push('delete'); return true; } } };
    const r = cx.forgetRow(host, 'char-mem:' + encodeURIComponent('苏晴') + ':m1', {});
    assert.equal(r.ok, true, '破坏后未确认也敢写');
    assert.deepEqual(events, ['delete'], '写入面被直接调用');
});

test('P2-12 B2: 负控制 —— 把两击状态机改成「第一击就放行」，A4 必须翻红', () => {
    const broken = CENTER.replace(
        "        if (fresh) return { status: 'second', id: id, ref: r, pending: null, ttl: CONFIRM_TTL, note: '第二击放行' };",
        "        if (true) return { status: 'second', id: id, ref: r, pending: null, ttl: CONFIRM_TTL, note: '第二击放行' };");
    assert.notEqual(broken, CENTER, '破坏必须命中状态机');
    const cx = loadBroken(broken, 'memory-center.broken-step.js');
    assert.equal(cx.confirmStep(null, 'row.forget', 'core:1', 1).status, 'second', '破坏后第一击就放行');
});

test('P2-12 B3: 负控制 —— 把未登记动作当成安全，A2 必须翻红', () => {
    const broken = CENTER.replace(
        "                destructive: true, level: 2, layers: ['ui', 'exit'],\n                text: '未登记动作：'",
        "                destructive: false, level: 0, layers: [],\n                text: '未登记动作：'");
    assert.notEqual(broken, CENTER, '破坏必须命中未登记分支');
    const cx = loadBroken(broken, 'memory-center.broken-unknown.js');
    const f = cx.confirmFace('row.unknown');
    assert.equal(f.destructive, false, '破坏后未登记动作自称安全');
    assert.equal(cx.confirmGate('row.unknown', {}), null, '破坏后出口也不再拦');
});