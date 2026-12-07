/* P2-10「三态分离」：空 / 加载 / 错误必须**不同色不同文**，且「加载中」不许由内核猜。
 *
 * 修前实测：
 *   ① `VIEW_STATES` 只有 panel/result/empty/unknown/error 五态，**没有加载态** ——
 *      账本还没载入回来时，宿主只能渲染出一个 error 面（「面不可用」）；
 *   ② 三态在界面上同色同形：`data-view` 只背了一个英文态名，没有色档、没有标签、没有处置提示。
 *      于是玩家读不出「该换条件（空）」/「该等一等（加载中）」/「该修面（错误）」这三种完全不同的处置。
 *
 * 本档钉：
 *   A. 呈现表 `STATE_TONES` + 判据 `stateToneFace(view)`：三态三元组（色档/图标/标签）与 hint 两两不同，
 *      可复算（distinctKey）；未登记的态落 unknown 档并具名；
 *   B. 「读取中」只由宿主显式声明（`dispatch` 的 `opts.pending === true`）——
 *      内核不猜：九账全 state-missing 既可能是「马上就好」也可能是「宿主压根没接上」，猜错任一边都是诬告；
 *   C. 真渲染串逐态带 `data-mc-state-tone` / `data-mc-state-label` / 逐态 hint，面板按色档上色（CSS 三档）。
 *
 * 诚实边界：
 *   · 色档只用既有 token 的五个档（neutral/ok/muted/info/danger），没有引入新调色板；
 *     Node 侧验不到真机配色，只验「三态取到的档位不同 + 渲染串里的档位属性不同」。
 *   · 面板首屏「读取中」的时窗只有**一个 tick**（九账扫描仍在主线程同步跑）；
 *     要让加载态稳定可见必须把扫描改成异步分片，本项未做，如实记。
 *   · 未做深色模式对比度校验（那是 P2-16）。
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
const UI = read('settings-page-overview.js') + '\n' + read('settings-page-memory.js') + '\n' + read('settings-page-settings.js') + '\n' + read('settings-ui.js'); /* [O17] */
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

/** 三态分离的核心判据：三态的两两 distinctKey / hint 都不同，且色档各异。 */
function judgeThreeStates(Cx) {
    const e = Cx.stateToneFace('empty');
    const l = Cx.stateToneFace('loading');
    const r = Cx.stateToneFace('error');
    for (const [n, f] of [['empty', e], ['loading', l], ['error', r]]) {
        if (f.ok !== true || f.known !== true) return n + ' 必须是登记过的态';
        if (f.writesNothing !== true) return n + ' 的呈现面必须只读';
        if (!f.hint || f.hint.length < 6) return n + ' 必须带一句能指导处置的 hint';
    }
    const keys = [e.distinctKey, l.distinctKey, r.distinctKey];
    if (new Set(keys).size !== 3) return '三态的（色档+图标+标签）三元组必须两两不同，实 ' + JSON.stringify(keys);
    if (new Set([e.hint, l.hint, r.hint]).size !== 3) return '三态的 hint 必须两两不同（同文 = 同形）';
    if (new Set([e.tone, l.tone, r.tone]).size !== 3) return '三态的色档必须两两不同，实 ' + JSON.stringify([e.tone, l.tone, r.tone]);
    if (e.tone !== 'muted') return '「确实没有」用 muted 档（不是危险色，也不是信息色）';
    if (l.tone !== 'info') return '「读取中」用 info 档';
    if (r.tone !== 'danger') return '「面不可用」用 danger 档';
    if (Cx.stateToneFace('result').tone !== 'ok') return '有命中用 ok 档';
    if (Cx.stateToneFace('unknown').tone !== 'unknown') return '判不了用 unknown 档（与三种主态都不同）；实 ' + Cx.stateToneFace('unknown').tone;
    return '';
}

test('P2-10 A1: 空 / 加载 / 错误三态：色档、图标、标签、hint 两两不同', () => {
    assert.equal(judgeThreeStates(C), '');
});

test('P2-10 A2: 未登记的态落 unknown 档并具名（不冒充任何已知态）', () => {
    const f = C.stateToneFace('weird-view');
    assert.equal(f.ok, false);
    assert.equal(f.known, false);
    assert.equal(f.reason, 'unregistered-view');
    assert.equal(f.tone, 'unknown');
    assert.equal(f.view, 'weird-view', '要把原值带出来，否则不知道是哪个态没登记');
    /* 空输入按「还没查」处理，不是 unknown。 */
    assert.equal(C.stateToneFace('').view, 'panel');
    assert.equal(C.stateToneFace(null).view, 'panel');
});

test('P2-10 A3: 真渲染串逐态自证色档与标签，且三份 hint 文本两两不同', () => {
    const base = realFace();
    const mk = (view, reason) => C.sheetHtml(Object.assign({}, base, { view: view, reason: reason }));
    const eh = mk('empty', 'no-match');
    const lh = mk('loading', 'ledgers-not-ready');
    const rh = mk('error', 'scan-surface-absent');

    assert.match(eh, /data-view="empty"/);
    assert.match(eh, /data-mc-state-tone="muted"/);
    assert.match(eh, /data-mc-state-label="确实没有"/);
    assert.match(eh, /ls-mc-state--muted/);

    assert.match(lh, /data-view="loading"/);
    assert.match(lh, /data-mc-state-tone="info"/);
    assert.match(lh, /data-mc-state-label="读取中"/);
    assert.match(lh, /ls-mc-state--info/);

    assert.match(rh, /data-view="error"/);
    assert.match(rh, /data-mc-state-tone="danger"/);
    assert.match(rh, /data-mc-state-label="面不可用"/);
    assert.match(rh, /ls-mc-state--danger/);

    const hints = [eh, lh, rh].map((h) => (/data-mc-state-hint="[^"]*">([^<]*)</.exec(h) || [, ''])[1]);
    assert.equal(new Set(hints).size, 3, '三态 hint 必须两两不同，实 ' + JSON.stringify(hints));
    assert.ok(hints[1].indexOf('等') >= 0, '加载态的 hint 必须指明「等一等」这一处置');
    assert.ok(hints[2].indexOf('修面') >= 0, '错误态的 hint 必须指明「修面」这一处置');
    assert.ok(hints[0].indexOf('换条件') >= 0, '空态的 hint 必须指明「换条件」这一处置');
});

test('P2-10 A4: 加载态只由宿主显式声明；不声明时同一批依赖仍判「面不可用」（两态不许互相吞）', () => {
    const pending = C.dispatch(deps, C.blankState(), { host: HOST, apis: APIS, pending: true });
    assert.equal(pending.view, 'loading');
    assert.equal(pending.reason, 'ledgers-not-ready');
    assert.deepEqual(pending.rows, [], '读取中不许带结果行');
    assert.equal(pending.pager.total, 0);
    assert.ok(pending.notes.join('|').indexOf('pending') >= 0, 'note 必须说清是宿主声明的 pending');

    const notPending = C.dispatch(deps, C.blankState(), { host: HOST, apis: APIS });
    assert.equal(notPending.view, 'error', '没声明 pending 时九账全空仍是面不可用（原判不许被加载态吞掉）');
    assert.equal(notPending.reason, 'scan-surface-absent');
});

test('P2-10 A5: 六态词表与自检真读数一致（新增态必须进词表，不许只出现在渲染里）', () => {
    assert.deepEqual(C.VIEW_STATES.slice(), ['panel', 'result', 'empty', 'loading', 'unknown', 'error']);
    for (const v of C.VIEW_STATES) assert.equal(C.stateToneFace(v).known, true, '词表里的每个态都必须有呈现档：' + v);
    const sc = C.selfCheck(deps);
    assert.equal(sc.viewsComplete, true);
    assert.equal(sc.ok, true, '自检须为真：' + JSON.stringify(sc));
});

test('P2-10 A6: 呈现判据是纯函数：任何输入都不抛，也不写任何东西', () => {
    for (const bad of [undefined, null, 0, {}, [], 'result', 'nuke', 'A'.repeat(200)]) {
        const f = C.stateToneFace(bad);
        assert.equal(f.writesNothing, true);
        assert.equal(typeof f.tone, 'string');
        assert.equal(typeof f.label, 'string');
        assert.equal(typeof f.hint, 'string');
    }
    /* text(v, 20) 截到 20 字并补一个省略号（共 21 字）。 */
    assert.equal(C.stateToneFace('A'.repeat(200)).view.length, 21, 'view 名要截断，不许把超长串带进 DOM');
});

test('P2-10 A7: 面板按色档上色（三档不同 CSS）+ 首屏声明 pending', () => {
    for (const cls of ['ls-mc-state--info', 'ls-mc-state--muted', 'ls-mc-state--danger']) {
        assert.ok(UI.indexOf('.' + cls + ' {') >= 0, '缺色档样式：' + cls);
    }
    assert.ok(UI.indexOf('plugin._memoryCenterLoading = true;') >= 0, '面板首屏必须声明「还在读」');
    assert.ok(UI.indexOf('pending: _mcl === true') >= 0, '声明必须真递进内核（opts.pending）');
    assert.ok(UI.indexOf("plugin.showBrowser('memorycenter')") >= 0, '下一个 tick 必须换成真面');
});

test('P2-10 B1: 负控制 —— 把空态与加载态的色档写成同一档，A1 判据必须翻红', () => {
    /* [P2-15] 文案走键后 label 已不是字面量，破坏点改成「色档」本身 —— 判据要看的是三态同形，
     *   不是那个词怎么写的。 */
    const broken = CENTER.replace("loading: { tone: 'info', icon: 'clock'", "loading: { tone: 'muted', icon: 'clock'");
    assert.notEqual(broken, CENTER, '破坏必须命中 loading 的色档');
    const c = VM_CTX();
    new vm.Script(broken, { filename: 'memory-center.broken-tone.js' }).runInNewContext(c);
    const err = judgeThreeStates(c.module.exports);
    assert.notEqual(err, '');
    assert.match(err, /色档/);
});

test('P2-10 B2: 负控制 —— 抹掉三态 hint 的差异（同文），A1 判据必须翻红', () => {
    const broken = CENTER.replace("hint: '账本还没载入回来，这一次不算结果 —— 等一等再判'", "hint: '面查过了，确实没有命中 —— 该换条件，不是面坏了'");
    assert.notEqual(broken, CENTER, '破坏必须命中 loading 的 hint');
    const c = VM_CTX();
    new vm.Script(broken, { filename: 'memory-center.broken-hint.js' }).runInNewContext(c);
    const err = judgeThreeStates(c.module.exports);
    assert.notEqual(err, '');
    assert.match(err, /hint/);
});

test('P2-10 B3: 负控制 —— 删掉 dispatch 的 pending 短路，A4 判据必须翻红', () => {
    const broken = CENTER.replace("        if (o.pending === true) {\n            base.view = 'loading';", "        if (false) {\n            base.view = 'loading';");
    assert.notEqual(broken, CENTER, '破坏必须命中 pending 短路');
    const c = VM_CTX();
    c.window = undefined;
    new vm.Script(broken, { filename: 'memory-center.broken-pending.js' }).runInNewContext(c);
    const cx = c.module.exports;
    const pending = cx.dispatch(deps, cx.blankState(), { host: HOST, apis: APIS, pending: true });
    assert.notEqual(pending.view, 'loading', '破坏后：宿主说「还在读」也不再被当成加载态 —— 又回到把加载误报成面坏了');
});