/* P2-13「动作回执」：每次动作返回 result 行（成功 / 失败 / 部分）。
 *
 * 修前实测（读真源码）：
 *   ① 面板动作全是 `toast(...)`：成功一闪就没，失败原因（needs-confirm / not-found / persist-failed）
 *      没有一处能回看 —— 玩家只能凭记忆「刚才那个是成功还是失败了」；
 *   ② 一次动作可能一部分成、一部分败（批量 / 存盘失败），toast 里必然被压成一边。
 *
 * 本档钉（三档 + 台账）：
 *   receiptFace(res) 归一成 result 行：status = partial（有成有败，**优先于** ok / failed）/ ok / failed / unknown，
 *   并带 tone / label / reason / done / failed / line（一行可读）。
 *   receiptLogFace(log) 汇总计数（cap 只截显示不截总数）；面板渲染 data-mc="receipts" 一节。
 *   分派处把 handler 的同步返回 / Promise / 抛错三种情况都落成回执。
 *
 * 诚实边界：
 *   · 判据只认「handler 真返回的结构化结果」；只切视图、只 toast 的老 handler 记成 void 成功，
 *     不是「假装有人读过的结果」；
 *   · 回执只留最近 40 条，是玩家可回看的痕迹，不是审计级日志；
 *   · 真机 toast 与回执是否同时出现未实测，本档只验判据、台账与接线。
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

test('P2-13 A1: 三档判定 —— 成功 / 部分成功 / 失败各不相同，且各自给 tone 与 label', () => {
    const ok = C.receiptFace({ actionId: 'row.forget', ok: true, changed: true, done: 1 });
    assert.equal(ok.kind, 'memory-center-receipt');
    assert.equal(ok.status, 'ok');
    assert.equal(ok.tone, 'ok');
    assert.equal(ok.label, '成功');
    assert.equal(ok.changed, true);
    assert.match(ok.line, /row\.forget · 成功/);
    assert.match(ok.line, /成 1 条/);

    const partial = C.receiptFace({ actionId: 'batch.forget', done: 3, failed: 2 });
    assert.equal(partial.status, 'partial', '有成有败必须是「部分成功」');
    assert.equal(partial.tone, 'info');
    assert.equal(partial.label, '部分成功');
    assert.equal(partial.ok, false, '部分成功不等于成功');
    assert.match(partial.line, /成 3 条/);
    assert.match(partial.line, /败 2 条/);

    const failed = C.receiptFace({ actionId: 'row.revoke', ok: false, reason: 'not-found' });
    assert.equal(failed.status, 'failed');
    assert.equal(failed.tone, 'danger');
    assert.equal(failed.label, '失败');
    assert.match(failed.line, /原因 not-found/);
    /* 三档文案两两不同：不能只换 data 属性。 */
    assert.equal(new Set([ok.label, partial.label, failed.label]).size, 3);
    assert.equal(new Set([ok.tone, partial.tone, failed.tone]).size, 3);
});

test('P2-13 A2: 部分成功优先于 ok / failed（一条都不能吞）', () => {
    /* 宿主嘴上说 ok，但确实败了两条 —— 不许按 ok 记。 */
    const a = C.receiptFace({ ok: true, done: 5, failed: 2 });
    assert.equal(a.status, 'partial', 'ok=true 也不能盖过失败条数');
    /* 宿主说 failed，但确实成了一条 —— 同样要说「部分」。 */
    const b = C.receiptFace({ ok: false, done: 1, failed: 1 });
    assert.equal(b.status, 'partial');
    /* 全败。 */
    assert.equal(C.receiptFace({ ok: false, done: 0, failed: 4 }).status, 'failed');
    /* 全成。 */
    assert.equal(C.receiptFace({ ok: true, done: 4, failed: 0 }).status, 'ok');
});

test('P2-13 A3: 说不清就说不清 —— 垃圾输入落 unknown，不冒充成功', () => {
    for (const bad of [null, undefined, 'x', 0, [], {}]) {
        const f = C.receiptFace(bad);
        assert.equal(f.writesNothing, true);
        assert.notEqual(f.status, 'ok', '没有结果不能记成成功：' + JSON.stringify(bad));
    }
    assert.equal(C.receiptFace({}).status, 'unknown');
    assert.equal(C.receiptFace({}).tone, 'unknown');
    assert.match(C.receiptFace({}).label, /不确定/);
    /* 只切视图的 void 动作：显式声明 void 才记成功（不清空就不敢猜）。 */
    assert.equal(C.receiptFace({ ok: true, void: true }).status, 'ok');
});

test('P2-13 A4: 回执台账 —— 三档计数 + 最新在前 + cap 只截显示', () => {
    const empty = C.receiptLogFace([]);
    assert.equal(empty.total, 0);
    assert.match(empty.note, /还没有动作回执/);
    const log = [
        { actionId: 'a', ok: true, done: 1 },
        { actionId: 'b', done: 2, failed: 1 },
        { actionId: 'c', ok: false, reason: 'thrown' },
        { actionId: 'd', ok: true, void: true }
    ];
    const f = C.receiptLogFace(log);
    assert.equal(f.total, 4);
    assert.deepEqual(f.counts, { ok: 2, partial: 1, failed: 1, unknown: 0 });
    assert.equal(f.items[0].actionId, 'd', '最新一条在最前');
    assert.match(f.note, /成功 2/);
    assert.match(f.note, /部分 1/);
    assert.match(f.note, /失败 1/);
    assert.equal(C.receiptLogFace(log, { cap: 2 }).items.length, 2);
    assert.equal(C.receiptLogFace(log, { cap: 2 }).total, 4, 'cap 不许截总数');
});

test('P2-13 A5: 接线齐 —— 分派处三种返回都落回执，面板有回执节', () => {
    assert.ok(UI.indexOf('const mcReceiptPush = (id, ref, res) =>') >= 0, '缺回执落账助手');
    assert.ok(UI.indexOf('s.memoryCenterReceipt(res)') >= 0, '回执必须由内核判据生成');
    assert.ok(UI.indexOf('Promise.resolve(_ret).then(') >= 0, '异步 handler 的 Promise 也要落回执');
    assert.ok(UI.indexOf('r === undefined ? { ok: true, void: true } : r') >= 0, 'void 动作要显式标注，不猜');
    assert.ok(UI.indexOf("mcReceiptPush(id, ref, { ok: false, reason: 'thrown'") >= 0, '抛错也要落一条失败回执');
    assert.ok(UI.indexOf('data-mc="receipts"') >= 0, '面板必须显示回执节');
    /* 写动作必须真的 return 结构化结果（否则失败原因永远说不出来）。 */
    assert.ok(UI.indexOf("return { ok: false, reason: (r && r.reason) || 'unknown', changed: false };") >= 0, '写动作失败要带 reason 返回');
    assert.ok(UI.indexOf("return { ok: persisted === true, changed: r.changed === true, reason: persisted ? '' : 'persist-failed'") >= 0, '遗忘要区分「写进去了没有」');
    assert.ok(UI.indexOf("text: r && r.ok ? (r.replayed ? '此前已撤回（幂等，未重复写）' : '已撤回该条') : '撤回未生效'") >= 0, '撤回回执要说幂等');
    /* 三段转发。 */
    assert.ok(ENGINE.indexOf('memoryCenterReceipt(res)') >= 0);
    assert.ok(ENGINE.indexOf('memoryCenterReceipts(log, opts)') >= 0);
    assert.ok(INDEX.indexOf('memoryCenterReceipt(res)') >= 0);
    assert.ok(INDEX.indexOf('memoryCenterReceipts(log, opts)') >= 0);
    /* 模块缺席时要说「不在场」，不能冒充成功。 */
    assert.ok(ENGINE.indexOf('回执判据不在场') > 0);
});

test('P2-13 B1: 负控制 —— 拆掉「部分成功优先」，A2 必须翻红', () => {
    const broken = CENTER.replace(
        "        if (d > 0 && f > 0) status = 'partial';",
        "        if (false) status = 'partial';");
    assert.notEqual(broken, CENTER, '破坏必须命中部分判定');
    const cx = loadBroken(broken, 'memory-center.broken-partial.js');
    assert.equal(cx.receiptFace({ ok: true, done: 5, failed: 2 }).status !== 'partial', true, '破坏后「部分成功」这一档消失');
    assert.equal(cx.receiptFace({ ok: true, done: 5, failed: 2 }).status, 'failed', '破坏后 5 成 2 败被压成「失败」，成功条数被吞掉');
});

test('P2-13 B2: 负控制 —— 把「说不清」当成成功，A3 必须翻红', () => {
    const broken = CENTER.replace(
        "        else status = (r.void === true) ? 'ok' : 'unknown';",
        "        else status = 'ok';");
    assert.notEqual(broken, CENTER, '破坏必须命中兜底档');
    const cx = loadBroken(broken, 'memory-center.broken-unknown.js');
    assert.equal(cx.receiptFace({}).status, 'ok', '破坏后没有结果也记成功');
});

test('P2-13 B3: 负控制 —— 让台账吞掉计数，A4 必须翻红', () => {
    const broken = CENTER.replace(
        "            if (counts[f.status] !== undefined) counts[f.status] += 1;",
        '            /* 破坏：不计数 */');
    assert.notEqual(broken, CENTER, '破坏必须命中计数');
    const cx = loadBroken(broken, 'memory-center.broken-count.js');
    const f = cx.receiptLogFace([{ ok: true }, { ok: false }]);
    assert.equal(f.counts.ok, 0);
    assert.notEqual(f.note, C.receiptLogFace([{ ok: true }, { ok: false }]).note);
});