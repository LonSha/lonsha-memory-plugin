/* P2-15「i18n 键表」：这一面的文案只有一个出处。
 *
 * 修前实测（读真源码）：记忆控制中心的文案是硬编码中文字面量散在渲染点里 ——
 *   态词 `label: '待查'`、可达性徽标 `>只读 · 查询结果</span>`、回执三档
 *   `'成功' / '部分成功' / '失败'`、读数三档 `'流畅' / '可察觉' / '卡'`。
 *   同一个词有好几个出处，改一处漏一处；缺一个也没人知道。
 *
 * 本档钉三件事：
 *   A. 键表 `I18N`（20 键）+ 取词 `t()`（缺键显形为 `[missing:键]`、支持 `{name}` 插值）+ 清单 `I18N_USED`；
 *   B. 判据 `i18nFace(used)` 双向核对：用到的键必须在表里（缺即红），表里多出的只作读数；
 *      `duplicate` 单列（同一个键登记两次是账本该对齐，不是「都命中」）；
 *   C. **来源唯一**：改键表的值，渲染出去的字就跟着变 —— 这是「只有一个出处」唯一的硬证据。
 *      光断言「字符串里有这个词」证明不了来源，因为硬编码也能过。
 *
 * 诚实边界：
 *   · 键表只覆盖**这一面**（态词 / 可达性徽标 / 确认按钮与那句提示 / 回执三档 / 读数三档）；
 *     全仓文案迁表是另一项工程，别拿本档当「全仓已 i18n」；
 *   · 只有中文一份键表，没有第二种语言 —— 所以它是「文案单一来源」，不是真多语言；
 *   · 面板不能 require 内核，确认条文案经宿主出口 `memoryCenterI18nText` 转一手；
 *     出口缺席时返回 `[missing:键]`（在按钮上现形），不静默回落到中文硬编码；
 *   · `t()` 不做 HTML 转义，调用点该 esc 的仍要 esc（本档不管转义，那是渲染层的责任）。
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

/** 夹具：一行账本投影 + 一行遮蔽 + 一行角色记忆（三档都在，剪掉 actions 就剩只读档）。 */
function faceWithRows(extra) {
    return Object.assign({}, realFace(), {
        rows: [
            { ref: 'commitment:1', ledger: 'commitment', ledgerLabel: '承诺账', title: '甲答应乙', floor: 3, status: 'open' },
            { ref: 'secret:9', ledger: 'secret', ledgerLabel: '秘密账', title: '身世', floor: 7, status: 'sealed', masked: true }
        ],
        memoryRows: [
            { ref: 'core:1', title: '她是剑修', floor: 2, status: 'active', memoryItem: { text: '她是剑修' } }
        ]
    }, extra || {});
}

const VM_CTX = () => ({
    console, globalThis: {}, window: undefined, module: { exports: {} },
    Math, Date, JSON, Number, String, Object, Array, Set, Map, Float32Array,
    fetch: async () => ({ ok: true })
});
const loadBroken = (src, name) => {
    const cc = VM_CTX();
    new vm.Script(src, { filename: name }).runInNewContext(cc);
    return cc.module.exports;
};

/** 键表里「这一面必须真用」的 17 个键：内核每处使用点都要有，否则就是登记了没做。 */
const KERNEL_KEYS = [
    'mc.state.panel', 'mc.state.result', 'mc.state.empty', 'mc.state.loading', 'mc.state.unknown', 'mc.state.error',
    'mc.access.editable', 'mc.access.disposition', 'mc.access.readonly', 'mc.access.masked',
    'mc.receipt.ok', 'mc.receipt.partial', 'mc.receipt.failed', 'mc.receipt.unknown',
    'mc.perf.fast', 'mc.perf.notice', 'mc.perf.slow'
];
/** 只在面板（settings-ui）用的三个键：面板拿不到内核，必须经宿主出口取词。 */
const PANEL_KEYS = ['mc.confirm.yes', 'mc.confirm.no', 'mc.confirm.hint'];

test('P2-15 A1: 键表 20 键、值非空、t() 逐键取回同一个值', () => {
    const keys = Object.keys(C.I18N);
    assert.equal(keys.length, 20, '键表应当 20 键（态词6 + 可达性4 + 确认3 + 回执4 + 读数3）');
    for (const k of keys) {
        const v = C.I18N[k];
        assert.equal(typeof v, 'string', '键值必须是字符串：' + k);
        assert.ok(v.length > 0, '键值不许为空：' + k);
        assert.equal(C.t(k), v, 't() 必须原样取回：' + k);
    }
    assert.ok(Object.isFrozen(C.I18N), '键表要冻结：运行期改键等于绕过唯一来源');
    assert.ok(Object.isFrozen(C.I18N_USED), '用到清单也要冻结');
});

test('P2-15 A2: 清单与键表双向对齐 —— 20 个用到、0 缺、0 重复、0 未用', () => {
    assert.equal(C.I18N_USED.length, 20, '清单必须逐条列出这一面用到的 20 个键');
    const f = C.i18nFace();
    assert.equal(f.kind, 'memory-center-i18n');
    assert.equal(f.total, 20);
    assert.equal(f.used, 20);
    assert.deepEqual(f.missing, [], '不许有缺键');
    assert.deepEqual(f.duplicate, [], '不许有重复登记');
    assert.deepEqual(f.unused, [], '不许有登记了却没用的键（那只是摆设）');
    assert.equal(f.ok, true);
    assert.equal(f.reason, '');
    assert.equal(f.writesNothing, true, '纯判据不许写东西');
    assert.match(f.note, /全部命中/);
});

test('P2-15 A3: 缺键当场显形 —— 不抛、不返回 undefined、不给中文兜底', () => {
    assert.equal(C.t('mc.nope'), '[missing:mc.nope]');
    assert.equal(C.t(''), '[missing:(空键)]');
    assert.equal(C.t(null), '[missing:(空键)]');
    assert.equal(C.t(undefined), '[missing:(空键)]');
    assert.equal(C.t({}), '[missing:(空键)]', '非字符串键不许被当成对象串进来');
    assert.equal(C.t('mc.confirm.yes', 'x'), '确认执行', 'vars 不是对象时按无插值处理，不炸');
    assert.equal(C.t('  mc.confirm.no  '), '取消', '键名两端空白要吃掉');
});

test('P2-15 A4: 插值 —— 变量全给就全换上，缺一个就把占位符留着（不许静默吞）', () => {
    const key = 'mc.confirm.hint';
    assert.match(C.I18N[key], /\{label\}/, '这条键必须真的是插值键，否则插值就是死代码');
    assert.match(C.I18N[key], /\{undo\}/);
    assert.equal(C.t(key, { label: '遗忘 甲', undo: '（这一条可恢复）' }), '遗忘 甲 —— 再点一次才执行（这一条可恢复）');
    assert.equal(C.t(key, { label: '乙' }), '乙 —— 再点一次才执行{undo}', '缺变量时占位符原样留着，看得见');
    assert.equal(C.t(key, { label: '丙', undo: '', extra: 'x' }), '丙 —— 再点一次才执行', '多给的变量不影响；空串照填');
    assert.equal(C.t(key, {}), '{label} —— 再点一次才执行{undo}', '一个变量都不给就整句是占位符');
});

test('P2-15 A5: 双向核对的三种读数 —— 缺键即红 / 重复单列 / 多出的只作读数', () => {
    const miss = C.i18nFace(['mc.nope', 'mc.confirm.yes']);
    assert.equal(miss.ok, false, '缺键必须判红');
    assert.equal(miss.reason, 'missing-keys');
    assert.deepEqual(miss.missing, ['mc.nope']);
    assert.deepEqual(miss.duplicate, []);
    assert.match(miss.note, /缺键 1 个/);
    assert.match(miss.note, /mc\.nope/);

    const dup = C.i18nFace(['mc.confirm.yes', 'mc.confirm.yes']);
    assert.deepEqual(dup.duplicate, ['mc.confirm.yes'], '同一个键登记两次要单列出来（账本该对齐）');
    assert.equal(dup.used, 1, '去重后只算一个用到');
    assert.equal(dup.ok, true, '重复登记不算缺键（但它也不该出现）');

    const one = C.i18nFace(['mc.perf.fast']);
    assert.equal(one.used, 1);
    assert.equal(one.unused.length, 19, '其余 19 个都算本面未用，只作读数');
    assert.equal(one.ok, true, '未用不是错，下一项可能就要用');

    assert.deepEqual(C.i18nFace('not-an-array').missing, [], '非数组入参退回清单，不当成缺键');
});

test('P2-15 A6: 来源唯一 —— 改键表的值，五个面渲染出去的字都跟着变', () => {
    /* 这一条是本档的核心：如果哪个渲染点还写死字面量，改键表就不会生效，这里立刻红。 */
    const broken = CENTER
        .replace("'mc.state.empty': '确实没有',", "'mc.state.empty': '确实没有ZZ',")
        .replace("'mc.access.editable': '可编辑',", "'mc.access.editable': '可编辑ZZ',")
        .replace("'mc.access.readonly': '只读 · 查询结果',", "'mc.access.readonly': '只读 · 查询结果ZZ',")
        .replace("'mc.receipt.ok': '成功',", "'mc.receipt.ok': '成功ZZ',")
        .replace("'mc.perf.fast': '流畅',", "'mc.perf.fast': '流畅ZZ',")
        .replace("'mc.confirm.hint': '{label} —— 再点一次才执行{undo}',", "'mc.confirm.hint': '{label} —— 再点一次才执行ZZ{undo}',");
    assert.notEqual(broken, CENTER, '破坏必须命中键表');
    const cx = loadBroken(broken, 'memory-center.i18n-sentinel.js');

    assert.equal(cx.stateToneFace('empty').label, '确实没有ZZ', '态词必须来自键表');
    assert.equal(cx.receiptFace({ ok: true, done: 1 }).label, '成功ZZ', '回执三档必须来自键表');
    assert.equal(cx.renderPerfFace({ ms: 1, rows: 1 }).label, '流畅ZZ', '读数三档必须来自键表');
    assert.equal(cx.t('mc.confirm.hint', { label: '甲', undo: '' }), '甲 —— 再点一次才执行ZZ', '确认提示必须来自键表');

    /* 渲染串：可编辑档（角色记忆银行）与只读档（无写动作的账本行）。 */
    const htmlMem = cx.sheetHtml(faceWithRows());
    assert.ok(htmlMem.indexOf('可编辑ZZ') >= 0, '可编辑徽标必须来自键表（原先写死在 HTML 串里）');
    const htmlRo = cx.sheetHtml(faceWithRows({ actions: [] }));
    assert.ok(htmlRo.indexOf('只读 · 查询结果ZZ') >= 0, '只读徽标必须来自键表');

    /* 本体的值没被动过：同一份面在原模块里仍是原文案。 */
    assert.equal(C.stateToneFace('empty').label, '确实没有');
    assert.ok(C.sheetHtml(faceWithRows()).indexOf('可编辑ZZ') < 0);
});

test('P2-15 A7: 20 个键都真有使用点 —— 登记了不用的就是摆设', () => {
    for (const k of KERNEL_KEYS) {
        const n = CENTER.split("'" + k + "'").length - 1;
        assert.ok(n >= 3, '内核里该有「键表 + 用到清单 + 真使用点」三处：' + k + '，实 ' + n);
    }
    for (const k of PANEL_KEYS) {
        const n = UI.split("'" + k + "'").length - 1;
        assert.ok(n >= 1, '面板必须有取词点：' + k + '，实 ' + n);
    }
    /* 面板不许再写死这两个按钮的字（写死就意味着改键表改不动它）。 */
    assert.equal(UI.indexOf('data-mc-confirm-yes>确认执行<'), -1, '确认按钮文案不许再写死中文');
    assert.equal(UI.indexOf('data-mc-confirm-no>取消<'), -1, '取消按钮文案不许再写死中文');
    assert.ok(UI.indexOf("esc(mcI18n('mc.confirm.yes'))") >= 0);
    assert.ok(UI.indexOf("esc(mcI18n('mc.confirm.no'))") >= 0);
    assert.ok(UI.indexOf("mcI18n('mc.confirm.hint'") >= 0, '确认提示那句也要走键');
});

test('P2-15 A8: 接线齐 —— 内核出口 / 宿主出口 / 面板读数 / 缺席具名', () => {
    assert.ok(ENGINE.indexOf('memoryCenterI18n(used, opts)') >= 0, 'engine 要能代内核判键表');
    assert.ok(ENGINE.indexOf('memoryCenterI18nText(key, vars)') >= 0, 'engine 要能给面板取词');
    assert.ok(ENGINE.indexOf("typeof C.t !== 'function'") >= 0, '取词出口要先确认内核有 t()');
    assert.ok(ENGINE.indexOf('i18n 核对不在场') >= 0, '缺席要具名，不许判「没问题」');
    assert.ok(INDEX.indexOf('memoryCenterI18n(used, opts)') >= 0, 'index 要转发核对');
    assert.ok(INDEX.indexOf('memoryCenterI18nText(key, vars)') >= 0, 'index 要转发取词');
    assert.ok(UI.indexOf('const mcI18n = (key, vars) => {') >= 0, '面板要有取词助手（带插值）');
    assert.ok(UI.indexOf('data-mc="i18n"') >= 0, '面板要印这面键表的读数');
    assert.ok(UI.indexOf('data-mc-i18n-missing="') >= 0, '缺键数要机读');
    assert.ok(UI.indexOf('data-mc-i18n-ok="') >= 0);
    assert.ok(UI.indexOf('data-mc-i18n-total="') >= 0);
    assert.ok(UI.indexOf("[missing:' + String(key || '') + ']'") >= 0, '出口缺席时必须显形，不许兜回中文');
});

test('P2-15 B1: 负控制 —— 删掉一个键，A2/A5 必须翻红且界面显形', () => {
    const broken = CENTER.replace("        'mc.receipt.partial': '部分成功',\n", '');
    assert.notEqual(broken, CENTER, '破坏必须命中键表');
    const cx = loadBroken(broken, 'memory-center.broken-missing-key.js');
    const f = cx.i18nFace();
    assert.equal(f.ok, false, '删了键就必须判红');
    assert.equal(f.missing.length, 1, '只该缺这一个键');
    assert.equal(f.missing[0], 'mc.receipt.partial');
    assert.match(f.note, /缺键 1 个/);
    /* 界面上必须现形，不许静默变成空串或落到别的字。 */
    assert.equal(cx.receiptFace({ ok: true, done: 3, failed: 1 }).label, '[missing:mc.receipt.partial]');
});

test('P2-15 B2: 负控制 —— 把一处 t() 换回字面量，A6 的来源唯一必须翻红', () => {
    const broken = CENTER.replace(
        "        const label = t(grade === 'fast' ? 'mc.perf.fast' : (grade === 'notice' ? 'mc.perf.notice' : 'mc.perf.slow'));",
        "        const label = grade === 'fast' ? '流畅' : (grade === 'notice' ? '可察觉' : '卡');")
        .replace("'mc.perf.fast': '流畅',", "'mc.perf.fast': '流畅ZZ',");
    assert.notEqual(broken, CENTER, '破坏必须命中读数 label');
    const cx = loadBroken(broken, 'memory-center.broken-literal.js');
    assert.equal(cx.renderPerfFace({ ms: 1, rows: 1 }).label, '流畅', '写死之后改键表不再生效（这正是要被抓住的）');
    assert.notEqual(cx.renderPerfFace({ ms: 1, rows: 1 }).label, '流畅ZZ');
});

test('P2-15 B3: 负控制 —— 让缺键静默返回空串，A3 必须翻红', () => {
    const broken = CENTER.replace(
        "        const base = raw === null ? ('[missing:' + (k || '(空键)') + ']') : String(raw);",
        "        const base = raw === null ? '' : String(raw);");
    assert.notEqual(broken, CENTER, '破坏必须命中缺键分支');
    const cx = loadBroken(broken, 'memory-center.broken-silent.js');
    assert.equal(cx.t('mc.nope'), '', '破坏后缺键静默成空串');
    assert.notEqual(cx.t('mc.nope'), '[missing:mc.nope]');
});