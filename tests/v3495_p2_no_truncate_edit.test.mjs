/* P2-3「行内编辑不截断」：写入面不得静默丢字，面板不得替用户删字。
 *
 * 背景（为什么这一项不能靠「显示层截断」解释过去）：
 *   读面 title 走 MAX_TEXT=160 是**显示**约定；写面 owner slot 上限 200 是**数据**约定。
 *   v3434 F 已钉住「编辑初值取 owner 原文」，但写入终点 `editMemory` 里原来还有
 *   `.slice(0, 200)`：用户粘贴 250 字，尾部 50 字被静默丢掉，返回值还是 ok:true。
 *   那不是截断显示，是把用户的字删了。本档钉三件事：
 *     ① 写入面超长必须**显式拒绝**（ok:false / reason:'too-long' / 带 length+limit）；
 *     ② 拒绝时 slot 一个字都不许改（不是「先写后修」）；
 *     ③ 面板编辑框**不许设 maxlength**（浏览器会静默吃字），只许照实计数 + 具名报。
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
const ORGANS_SOURCE = read('memory-organs.js');
const CENTER_SOURCE = read('memory-center.js');
const UI_SOURCE = __lsUI(f => read(f));
const C = require_(path.join(ROOT, 'memory-center.js'));

function loadBank(source = ORGANS_SOURCE) {
    const context = {
        console, globalThis: {}, window: undefined, module: { exports: {} },
        Math, Date, JSON, Number, String, Object, Array, Set, Map, Float32Array,
        fetch: async () => ({ ok: true })
    };
    vm.runInNewContext(source, context, { filename: 'memory-organs.js' });
    return context.module.exports.CharacterMemoryBank;
}
function loadCenter(source) {
    const context = { console, globalThis: {}, window: undefined, module: { exports: {} } };
    vm.runInNewContext(source, context, { filename: 'memory-center.js' });
    return context.module.exports;
}
function memoryRows(bank) {
    return bank.memoryCenterRows().map((x) => ({
        ref: 'char-mem:' + encodeURIComponent(x.char) + ':' + encodeURIComponent(x.item.id),
        title: x.item.text, detail: x.char + ' · ' + x.bucket, status: x.item.pinned ? 'pinned' : 'active',
        floor: x.item.floor, updatedFloor: x.item.editedAt || x.item.ts, revision: x.item.memoryRevision || 0,
        actors: [{ field: 'char', name: x.char }], text: x.item.text, memoryItem: x.item
    }));
}
function deps() {
    const Q = require_(path.join(ROOT, 'evidence-query.js'));
    const W = require_(path.join(ROOT, 'evidence-workbench.js'));
    return { query: Q.query, normalizeSpec: Q.normalizeSpec, upsertSaved: Q.upsertSaved,
        removeSaved: Q.removeSaved, replaySaved: Q.replaySaved, FILTERS: Q.FILTERS, LEDGERS: W.LEDGERS };
}
function fakeHost(bank) {
    return { charMem: bank, worldProg: { seedLedger: null, commitmentLedger: null, parallelLedger: null,
        secretLedger: null, recallEcho: null, echoLedger: null }, _factVersionState: { facts: [] },
        _parallelState: { pairs: [] }, _secretState: { secrets: [] }, _echoState: { echoes: [] },
        _eventCompleteness: { events: [] }, _repairState: { items: [] } };
}

/* 取真源码里的 `editMemory(...) { ... }` 段：判据要落在**真函数体**，不落在文件别处。 */
function editMemorySegment(source = ORGANS_SOURCE) {
    const at = source.indexOf('    editMemory(char, id, nextText, opts = {}) {');
    assert.ok(at > 0, '锚点 editMemory(char, id, nextText, opts = {}) 必须在真源码里命中一次');
    const end = source.indexOf('\n    /** [L13-O2] 编辑撤销', at);
    assert.ok(end > at, 'editMemory 段必须能被下一段注释收尾');
    return source.slice(at, end);
}
/* 取真源码里的行内编辑器段（`if (id === 'row.edit')` 起，到通用 handler 分派前）。 */
function inlineEditorSegment(source = UI_SOURCE) {
    const at = source.indexOf("if (id === 'row.edit') {");
    assert.ok(at > 0, "锚点 if (id === 'row.edit') { 必须命中");
    /* 注意：段内自己也有一次 `if (typeof h !== 'function')`（保存回调前置检查），
     *   所以收尾锚点必须用**缩进 + 紧跟 try** 的通用分派那一处，否则会截断在段中部。 */
    const end = source.indexOf("                    if (typeof h !== 'function') { toast('该动作未接：' + id); return; }\n                    try {", at);
    assert.ok(end > at, '行内编辑器段必须能被通用分派收尾');
    return source.slice(at, end);
}

test('P2-3 A1: 写入面 editMemory 不再有静默截断，且必须显式报 too-long', () => {
    const seg = editMemorySegment();
    assert.ok(!/\.slice\(\s*0\s*,\s*200\s*\)/.test(seg),
        '写入面不许出现 .slice(0, 200)（静默丢字）');
    assert.ok(!/\.substring\(\s*0\s*,\s*200\s*\)/.test(seg), '写入面不许用 substring 截断');
    assert.ok(/reason:\s*'too-long'/.test(seg), "超长必须显式返回 reason:'too-long'");
    assert.ok(/length:\s*raw\.length/.test(seg), '必须把「超了多少」如实报出（length）');
    assert.ok(/limit:\s*limit/.test(seg), '必须把上限一起报出（limit），面板才能说人话');
});

test('P2-3 A2: 超 200 字输入被拒，且 slot 一个字都没被改（不是先写后修）', () => {
    const Bank = loadBank();
    const bank = new Bank();
    const events = [];
    bank.bindOpLog({ log: (...args) => events.push(args) });
    const original = '甲'.repeat(199) + '煞';
    const item = bank.addRecent('苏晴', original, 7);
    assert.equal(item.text.length, 200, '前置：owner 原样持有 200 字');

    const before = bank.of('苏晴').recent[0].text;
    const revBefore = bank.of('苏晴').recent[0].memoryRevision;
    const oplogBefore = events.length;
    const r = bank.editMemory('苏晴', item.id, '乙'.repeat(201));

    assert.equal(r.ok, false, '超长必须拒收，不许假装成功');
    assert.equal(r.reason, 'too-long');
    assert.equal(r.length, 201, '如实报出输入长度');
    assert.equal(r.limit, 200, '如实报出上限');
    assert.equal(r.changed, false, '被拒时 changed 必须为 false');
    assert.equal(bank.of('苏晴').recent[0].text, before, '被拒时 slot 正文必须逐字不变');
    assert.equal(bank.of('苏晴').recent[0].text.slice(-1), '煞', '尾部原文仍在');
    assert.equal(events.length, oplogBefore, '被拒不得往 oplog 里留一条假流水');
    assert.equal(bank.of('苏晴').recent[0].memoryRevision, revBefore, '被拒不得推高 revision');
});

test('P2-3 A3: 恰好 200 字仍是可写上限，尾部逐字保留', () => {
    const Bank = loadBank();
    const bank = new Bank();
    const item = bank.addRecent('苏晴', '旧正文', 7);
    const next = '丙'.repeat(199) + '尾';
    const r = bank.editMemory('苏晴', item.id, next);
    assert.equal(r.ok, true, '200 字整必须能写入');
    assert.equal(r.reason, 'edited');
    assert.equal(bank.of('苏晴').recent[0].text.length, 200);
    assert.equal(bank.of('苏晴').recent[0].text.slice(-1), '尾', '第 200 字不得丢');
    /* 边界再确认：201 字立刻翻脸拒收（同一实例、同一方法）。 */
    const r2 = bank.editMemory('苏晴', item.id, '丁'.repeat(201));
    assert.equal(r2.ok, false);
    assert.equal(r2.reason, 'too-long');
});

test('P2-3 A4: 面板行内编辑框不设 maxlength，只照实计数 n/200', () => {
    const seg = inlineEditorSegment();
    /* 只看**属性**（`maxlength=`），不看注释里那句「刻意不设 maxlength」的说明。 */
    assert.ok(!/maxlength\s*=/i.test(seg), '编辑框不许设 maxlength 属性：浏览器会静默吃掉粘贴超出的字');
    assert.ok(/data-mc-inline-count/.test(seg), '必须有字数计数元素');
    assert.ok(/EDIT_LIMIT = 200/.test(seg), '面板上限必须与写入面同源同值（200）');
    assert.ok(/syncCount/.test(seg) && /addEventListener\('input'/.test(seg), '计数必须随输入更新');
    assert.ok(/_ta\.value = current/.test(seg), '初值写入必须显式赋值（不是 innerHTML 里塞，避免 HTML 注入与转义丢失）');
});

test('P2-3 A5: 超限时面板当场具名报「未写入」，handler 也带数字', () => {
    const seg = inlineEditorSegment();
    assert.ok(/未写入：正文/.test(seg), '保存前必须具名拒绝（说人话，不是静默或只说失败）');
    assert.ok(/超过上限/.test(seg), '必须报出上限');
    assert.ok(/return;/.test(seg), '超限必须提前返回，不得继续调用 handler');
    const hAt = UI_SOURCE.indexOf("plugin._memoryCenterHandlers['row.edit'] = async function (ctx) {");
    assert.ok(hAt > 0);
    const hSeg = UI_SOURCE.slice(hAt, hAt + 1600);
    assert.ok(/r\.reason === 'too-long'/.test(hSeg), 'handler 必须专门处理 too-long');
    assert.ok(/（未写入）/.test(hSeg), 'handler 必须明说「未写入」');
});

test('P2-3 A6: 读面仍截 160、写面仍是 200 —— 两面不许混用（防回退成显示串当初值）', () => {
    const Bank = loadBank();
    const bank = new Bank();
    const long = '甲'.repeat(199) + '煞';
    bank.addRecent('苏晴', long, 7);
    const face = C.dispatch(deps(), C.blankState(), {
        host: fakeHost(bank), apis: {}, memoryRows: memoryRows(bank),
        availableHandlers: C.ACTIONS.map((a) => a.id)
    });
    const row = face.memoryRows[0];
    assert.ok(row.title.length < 200 && row.title.endsWith('…'), '读面 title 是截断后的显示串');
    assert.equal(row.memoryItem.text.length, 200, '同一行 owner 原文必须仍是 200');
    /* 拿 owner 原文回写：长度与尾部都不变；拿显示串回写：尾部会丢 —— 判据能分辨两面。 */
    assert.equal(C.editRow({ charMem: bank }, row.ref, row.memoryItem.text).ok, true);
    assert.equal(bank.of('苏晴').recent[0].text.slice(-1), '煞');
});

test('P2-3 B1: 负控制 —— 把写入面恢复成静默 slice 截断，A1/A2 判据必须翻红', () => {
    const broken = ORGANS_SOURCE.replace(
        `        if (raw.length > limit) {
            return { ok: false, reason: 'too-long', changed: false, length: raw.length, limit: limit };
        }
        const next = raw;`,
        `        const next = raw.slice(0, 200);`);
    assert.notEqual(broken, ORGANS_SOURCE, '破坏必须真的命中写入面（否则本档是空转）');
    assert.ok(/\.slice\(\s*0\s*,\s*200\s*\)/.test(editMemorySegment(broken)), 'A1 判据在破坏源上必须报出静默截断');
    const Bank = loadBank(broken);
    const bank = new Bank();
    const item = bank.addRecent('苏晴', '甲'.repeat(199) + '煞', 7);
    const r = bank.editMemory('苏晴', item.id, '乙'.repeat(201));
    assert.equal(r.ok, true, '破坏后：超长输入「成功了」—— 这正是本项要消灭的假成功');
    assert.equal(bank.of('苏晴').recent[0].text.length, 200, '破坏后：尾部 1 字被静默吃掉');
});

test('P2-3 B2: 负控制 —— 给编辑框加 maxlength，A4 判据必须翻红', () => {
    const broken = UI_SOURCE.replace(
        "'<textarea class=\"ls-textarea\" style=\"min-height:72px;flex:1;\"></textarea>",
        "'<textarea class=\"ls-textarea\" maxlength=\"200\" style=\"min-height:72px;flex:1;\"></textarea>");
    assert.notEqual(broken, UI_SOURCE, '破坏必须真的命中编辑框模板');
    assert.ok(/maxlength\s*=/i.test(inlineEditorSegment(broken)), 'A4 判据在破坏源上必须检出 maxlength 属性');
});

test('P2-3 B3: 负控制 —— 抹掉 too-long 具名文案，A5 判据必须翻红', () => {
    const broken = UI_SOURCE.replace(/（未写入）/, '');
    assert.notEqual(broken, UI_SOURCE, '破坏必须真的命中 handler 文案');
    const hAt = broken.indexOf("plugin._memoryCenterHandlers['row.edit'] = async function (ctx) {");
    const hSeg = broken.slice(hAt, hAt + 1600);
    assert.ok(!/（未写入）/.test(hSeg), 'A5 判据在破坏源上必须报出缺文案');
});