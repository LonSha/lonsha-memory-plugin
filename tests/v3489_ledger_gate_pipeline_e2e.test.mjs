/* ============================================================
 * tests/v3489_ledger_gate_pipeline_e2e.test.mjs — v3.489.0 端到端对照
 * ------------------------------------------------------------
 * 【为什么还要这一档】
 *   上一档（v3489）证明「内核分得开」「代码里顺序对」。但顺序对**不等于**行为对：
 *   把 adjudicate 写在 if 里却忘记 continue、或把 mode 读成恒定值，静态判据都看不出来。
 *   本档用**真管线 + 假引擎**跑对照实验，读的是余额与回执的**结果**。
 *
 * 【三组对照（每组都必须出现差异，否则判据空转）】
 *   ① 同一句计划（「我打算给阿明 100 元」）：
 *        shadow  → 余额 +100（旧行为保留），回执记 would-block
 *        enforce → 余额不变，回执记 block
 *   ② 同一句完成（「我已经付给阿明 100 元」）：
 *        enforce → 余额 +100，回执记 write（凭据成立不得误杀）
 *   ③ 同一楼重放两次（模拟重提取/自愈）：
 *        enforce → 第二次不再加钱（幂等）
 *    并附「off 档 == v3.488 旧行为」的反向对照：余额照加、无拦。
 * ============================================================ */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const R = path.resolve(HERE, '..');
const read = (rel) => fs.readFileSync(path.join(R, rel), 'utf8');

/** 装一个最小 runnable 环境：管线 + 门禁，同处一个沙箱（与运行时同一装载面） */
function boot() {
    const sandbox = { console, Object, Array, String, Number, Math, Date, RegExp, Error, Set, Map, JSON, Promise };
    sandbox.window = sandbox;
    sandbox.self = sandbox;
    vm.createContext(sandbox);
    vm.runInContext(read('money-ledger-write-gate.js'), sandbox);
    vm.runInContext(read('engine-execution-pipeline.js'), sandbox);
    return sandbox.LonShaEngineExecutionPipeline;
}

/** 假引擎：只提供钱财分支所需的极小面，余额与流水自己记 */
function fakeEngine(mode) {
    const money = {};
    const log = [];
    return {
        money,
        log,
        config: { config: { enabled: true, debugMode: false, moneyLedgerEnabled: true, maxMoneyDelta: 0, moneyWriteGateMode: mode } },
        moneyLedger: {
            setMoney(name, amount, reason, floor) {
                const prev = Number(money[name] && money[name].amount) || 0;
                money[name] = { name, amount, reason, floor };
                log.push({ kind: 'set', name, amount, prev, floor });
                return true;
            },
            addDelta(name, delta, reason, floor) {
                const prev = Number(money[name] && money[name].amount) || 0;
                money[name] = { name, amount: prev + delta, reason, floor };
                log.push({ kind: 'delta', name, delta, prev, floor });
                return true;
            },
            getMoney(name) { return money[name] || null; },
            removeByFloor() { return 0; }
        },
        graph: { nodes: new Map(), snapshotGraph() {}, findCharacterByName() { return null; }, addNode() { return 'n'; }, addEdge() {} },
        opLog: { log() {} },
        invariants: { items: [] },
        summary: { getLockedFacts: () => [], createSummary: async () => null, compressSummary: (t) => t },
        getLatestStoryDate: () => '',
        extractStoryDate: () => '',
        resolveCharacterName: (n) => n,
        _scopeData: (d) => d,
        charMem: null, pov: null, status: null, timeline: null, clock: null,
        _mutationEpoch: 1
    };
}

const CASES = [
    { name: '计划句', text: '我打算给阿明 100 元', change: { character: '阿明', delta: 100, reason: '给钱' }, expect: { shadow: 100, enforce: 0 } },
    { name: '完成句', text: '我已经付给阿明 100 元', change: { character: '阿明', delta: 100, reason: '付款' }, expect: { shadow: 100, enforce: 100 } },
];

for (const c of CASES) {
    for (const mode of ['shadow', 'enforce']) {
        test(`E2E ${c.name} @ ${mode}：余额 = ${c.expect[mode]}`, async () => {
            const EP = boot();
            const eng = fakeEngine(mode);
            const message = { index: 4, mes: c.text };
            await EP.applyExtractedPayload(eng, { money_changes: [c.change] }, message, { rawForSynopsis: c.text, chatId: 'c1' });
            const got = Number(eng.money['阿明'] && eng.money['阿明'].amount) || 0;
            assert.equal(got, c.expect[mode], `${c.name} 在 ${mode} 下余额应为 ${c.expect[mode]}，实为 ${got}`);
        });
    }
}

test('E2E 被拦时回执真的记下了「为什么没写」', async () => {
    const EP = boot();
    const eng = fakeEngine('enforce');
    const text = '我打算给阿明 100 元';
    await EP.applyExtractedPayload(eng, { money_changes: [{ character: '阿明', delta: 100, reason: '给钱' }] }, { index: 4, mes: text }, { rawForSynopsis: text, chatId: 'c1' });
    const st = eng._moneyWriteGateState;
    assert.ok(st && Array.isArray(st.receipts) && st.receipts.length === 1, '必须恰好留下 1 条回执');
    assert.equal(st.receipts[0].decision, 'block');
    assert.equal(st.receipts[0].kind, 'conditional_proposal');
    assert.equal(st.receipts[0].floor, 4);
});

test('E2E 影子模式同样留下回执（否则误报率无从统计）', async () => {
    const EP = boot();
    const eng = fakeEngine('shadow');
    const text = '我打算给阿明 100 元';
    await EP.applyExtractedPayload(eng, { money_changes: [{ character: '阿明', delta: 100, reason: '给钱' }] }, { index: 4, mes: text }, { rawForSynopsis: text, chatId: 'c1' });
    const st = eng._moneyWriteGateState;
    assert.equal(st.receipts.length, 1);
    assert.equal(st.receipts[0].decision, 'would-block', '影子模式记 would-block 而不是 block');
});

test('E2E 幂等：同楼重放两次，enforce 下只入账一次', async () => {
    const EP = boot();
    const eng = fakeEngine('enforce');
    const text = '我已经付给阿明 100 元';
    const payload = { money_changes: [{ character: '阿明', delta: 100, reason: '付款' }] };
    await EP.applyExtractedPayload(eng, payload, { index: 7, mes: text }, { rawForSynopsis: text, chatId: 'c1' });
    const afterFirst = Number(eng.money['阿明'].amount) || 0;
    await EP.applyExtractedPayload(eng, payload, { index: 7, mes: text }, { rawForSynopsis: text, chatId: 'c1' });
    const afterSecond = Number(eng.money['阿明'].amount) || 0;
    assert.equal(afterFirst, 100);
    assert.equal(afterSecond, 100, '重放不得再记一次（实为 ' + afterSecond + '）');
});

test('E2E 反向对照：off 档 = 旧行为（计划句照加钱、回执全标 write）', async () => {
    const EP = boot();
    const eng = fakeEngine('off');
    const text = '我打算给阿明 100 元';
    await EP.applyExtractedPayload(eng, { money_changes: [{ character: '阿明', delta: 100, reason: '给钱' }] }, { index: 4, mes: text }, { rawForSynopsis: text, chatId: 'c1' });
    assert.equal(Number(eng.money['阿明'].amount), 100, 'off 档必须逐字保留旧行为');
    const st = eng._moneyWriteGateState;
    assert.equal(st.receipts.length, 1);
    assert.equal(st.receipts[0].decision, 'write', 'off 档不得声称拦过');
});

test('E2E 无钱变动的载荷不受影响（门禁不得误伤其它写入面）', async () => {
    const EP = boot();
    const eng = fakeEngine('enforce');
    await EP.applyExtractedPayload(eng, { characters: ['阿明'] }, { index: 2, mes: '阿明站在门口' }, { rawForSynopsis: '阿明站在门口', chatId: 'c1' });
    assert.deepEqual(eng.money, {}, '没有 money_changes 时余额面不得被动到');
    assert.equal(eng._moneyWriteGateState, undefined, '没走到钱财分支就不该建门禁状态');
});

test('E2E 门禁模块缺席 ⇒ 退回旧行为（不静默拦、也不炸）', async () => {
    const sandbox = { console, Object, Array, String, Number, Math, Date, RegExp, Error, Set, Map, JSON, Promise };
    sandbox.window = sandbox;
    sandbox.self = sandbox;
    vm.createContext(sandbox);
    // 刻意**不装**门禁模块，只装管线
    vm.runInContext(read('engine-execution-pipeline.js'), sandbox);
    const EP = sandbox.LonShaEngineExecutionPipeline;
    const eng = fakeEngine('enforce');
    const text = '我打算给阿明 100 元';
    await EP.applyExtractedPayload(eng, { money_changes: [{ character: '阿明', delta: 100, reason: '给钱' }] }, { index: 4, mes: text }, { rawForSynopsis: text, chatId: 'c1' });
    assert.equal(Number(eng.money['阿明'].amount), 100, '模块缺席必须退回旧行为（否则装错版本=记忆静默丢失）');
    /* 缺席时管线压根不进 `if (_gate && ...)` 分支，字段**从未被创建**（undefined）；
     * 宿主的查询口 `moneyWriteGateState()` 才会把它归一到 null。两者都表示「没假装有门禁」，
     * 所以这里用宽松比较 —— 要守住的是「不得留下一条看似存在的回执表」，而不是某个具体空值。 */
    assert.ok(eng._moneyWriteGateState == null, '缺席时不得留下门禁状态（不假装有门禁）');
});