/* P2-9「焦点归还」：弹层关闭要回到原焦点；丢了就必须**具名**，不许静默。
 *
 * 修前实测：归还就是一句
 *   `if (back && back.focus) try { back.focus() } catch {}`
 *   —— 三种失败形态全都无声：① 原入口在关窗期间被整段重绘替换（引用已脱离文档）；
 *   ② 原入口没有 focus 方法；③ focus() 被拒（被别的元素抢走）。玩家只感到
 *   「Tab 从页面开头重来」，而且无从归因。
 *
 * 本档钉：
 *   A. 判定 `focusReturnFace(report)` 吃宿主**真读到的**现场（had/inDoc/focusable/called/restored），
 *      六档判定次序稳定、后四种一律 lost=true 并具名；`no-previous` 明确不算丢失；
 *   B. 宿主侧归还**真读 document.activeElement** 复验，再把报告交给内核判，
 *      失败时 console.warn + toast 具名（不静默）；
 *   C. 三段接线齐全（内核判定 / engine 委托 / index 宿主方法表）。
 *
 * 诚实边界：
 *   · 本档只判「一次关闭」的归还；多级弹层叠加时的**逐层**归还仍未做（骨架目前是单层 overlay，
 *     记忆中心的行内编辑框/详情属于同层内的视图切换，已在 P2-8 单独处理）。
 *   · 报告来自宿主的 DOM 读取，Node 侧只能判「报告 -> 结论」这一层；
 *     真浏览器里 focus 的可见性（元素被 display:none 隐藏但仍在文档内）未纳入判定。
 *   · 未在真机/真浏览器点击验证；无键盘事件模拟。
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

const VM_CTX = () => ({
    console, globalThis: {}, window: undefined, module: { exports: {} },
    Math, Date, JSON, Number, String, Object, Array, Set, Map, Float32Array,
    fetch: async () => ({ ok: true })
});

test('P2-9 A1: 还回去了 —— ok，并说出还给了谁', () => {
    const f = C.focusReturnFace({ had: true, inDoc: true, focusable: true, called: true, restored: true, desc: 'button「记忆控制中心」' });
    assert.equal(f.kind, 'memory-center-focus-return');
    assert.equal(f.ok, true);
    assert.equal(f.reason, 'restored');
    assert.equal(f.restored, true);
    assert.equal(f.lost, false);
    assert.equal(f.who, 'button「记忆控制中心」');
    assert.match(f.note, /还给/);
    assert.match(f.note, /记忆控制中心/, 'note 必须带得回原入口，否则「还给了谁」还是不知道');
    assert.equal(f.writesNothing, true);
});

test('P2-9 A2: 打开前焦点在页面根 —— 没有可丢的东西，具名 no-previous 且不算丢失', () => {
    const f = C.focusReturnFace({ had: false, inDoc: false, focusable: false, called: false, restored: false, desc: '页面根（打开前没有具体入口）' });
    assert.equal(f.ok, true, '没有落点可还不等于丢失');
    assert.equal(f.reason, 'no-previous');
    assert.equal(f.lost, false);
    assert.match(f.note, /页面根/);
});

test('P2-9 A3: 原入口已不在文档 —— lost，具名 previous-removed', () => {
    const f = C.focusReturnFace({ had: true, inDoc: false, focusable: true, called: false, restored: false, desc: 'button「编辑」' });
    assert.equal(f.ok, false);
    assert.equal(f.lost, true);
    assert.equal(f.reason, 'previous-removed');
    assert.match(f.note, /不在文档/);
    assert.match(f.note, /编辑/, '具名必须点到是谁');
});

test('P2-9 A4: 原入口不可聚焦 / focus 抛错 —— 两档分开具名，不许合并成一句「失败了」', () => {
    const nf = C.focusReturnFace({ had: true, inDoc: true, focusable: false, called: false, restored: false, desc: 'div「列表行」' });
    assert.equal(nf.reason, 'not-focusable');
    assert.equal(nf.lost, true);
    assert.match(nf.note, /focus 方法/);

    const th = C.focusReturnFace({ had: true, inDoc: true, focusable: true, called: false, restored: false, desc: 'button「沿革」' });
    assert.equal(th.reason, 'focus-threw');
    assert.equal(th.lost, true);
    assert.match(th.note, /抛错/);
});

test('P2-9 A5: 调了 focus 但焦点没落上 —— 具名 focus-refused（最常见的「被抢走」）', () => {
    const f = C.focusReturnFace({ had: true, inDoc: true, focusable: true, called: true, restored: false, desc: 'button「回到列表」' });
    assert.equal(f.reason, 'focus-refused');
    assert.equal(f.lost, true);
    assert.match(f.note, /没落/);
});

test('P2-9 A6: 没有报告就等于判不了（不冒充已归还），且任何垃圾输入都不抛', () => {
    for (const bad of [null, undefined, 'not-an-object', 0, false]) {
        const f = C.focusReturnFace(bad);
        assert.equal(f.ok, false, '输入 ' + String(bad) + ' 不许被判成已归还');
        assert.equal(f.reason, 'no-report');
        assert.equal(f.restored, false);
    }
    /* 空对象：had 不为 true，按「没有落点」判 —— 但仍不得抛、不得写成 restored。 */
    const empty = C.focusReturnFace({});
    assert.equal(empty.reason, 'no-previous');
    assert.equal(empty.restored, false);
});

/** 宿主侧接线判据：'' 即通过。 */
function judgeHost(ui, engine, index) {
    const body = (function () {
        const i = ui.indexOf('overlay._lsRestoreFocus = () => {');
        return i < 0 ? '' : ui.slice(i, i + 2600);
    })();
    if (!body) return '缺少归还实现（overlay._lsRestoreFocus）';
    if (body.indexOf('const back = overlay._lsPrevFocus || null;') < 0) return '归还必须从记录的原入口出发';
    if (body.indexOf('doc.contains(back)') < 0) return '必须真判原入口是否仍在文档里（document.contains）';
    if (body.indexOf('back.focus(); called = true;') < 0) return '必须真调 focus 并记录是否调成';
    if (body.indexOf('doc.activeElement === back') < 0) return '必须真读 document.activeElement 复验，不许由归还方自己声明成功';
    if (body.indexOf('eng.memoryCenterFocusReturn(report)') < 0) return '报告必须交给内核判（engine.memoryCenterFocusReturn）';
    if (body.indexOf('plugin._lastFocusReturn = face') < 0) return '判定结果要留在宿主侧可查';
    if (body.indexOf("console.warn('[P2-9] 焦点未归还：'") < 0) return '失败必须具名告警，不许静默';
    if (body.indexOf("toast('焦点未归还：'") < 0) return '失败必须当场告诉玩家（toast）';
    if (ui.indexOf('overlay._lsPrevDesc = (function (el) {') < 0) return '开窗时必须记下原入口的可辨识描述（否则具名只能写「未记名」）';
    if (ui.indexOf("if (typeof el._lsRestoreFocus === 'function') el._lsRestoreFocus();") < 0) return '关窗必须调用归还（closeOverlay）';
    if (engine.indexOf('memoryCenterFocusReturn(report)') < 0) return 'engine 必须委托 focusReturnFace';
    if (engine.indexOf("typeof C.focusReturnFace !== 'function'") < 0) return 'engine 缺模块缺席时的具名 reason';
    if (index.indexOf('M.memoryCenterFocusReturn(report)') < 0) return 'index 宿主方法表必须转发（P2-2 教训：不转发 = 真宿主恒 absent）';
    return '';
}

test('P2-9 A7: 三段接线齐（判定 / engine 委托 / index 转发），宿主报真现场而非自证成功', () => {
    assert.equal(judgeHost(UI, ENGINE, INDEX), '');
});

test('P2-9 B1: 负控制 —— 把 restored 判成恒真，A3/A5 判据必须翻红', () => {
    const broken = CENTER.replace('out.restored = r.restored === true;', 'out.restored = true;');
    assert.notEqual(broken, CENTER, '破坏必须命中 restored 读取');
    const ctx = VM_CTX();
    new vm.Script(broken, { filename: 'memory-center.broken-focus.js' }).runInNewContext(ctx);
    const f = ctx.module.exports.focusReturnFace({ had: true, inDoc: false, focusable: true, called: false, restored: false, desc: 'button「编辑」' });
    assert.equal(f.reason, 'restored', '破坏后：丢了也说还了 —— 正是本项要消灭的形态');
    assert.equal(f.lost, false);
});

test('P2-9 B2: 负控制 —— 抹掉「原入口已不在文档」这一档，A3 判据必须翻红', () => {
    const broken = CENTER.replace("if (r.inDoc === false) { out.reason = 'previous-removed';", "if (false) { out.reason = 'previous-removed';");
    assert.notEqual(broken, CENTER, '破坏必须命中 inDoc 档');
    const ctx = VM_CTX();
    new vm.Script(broken, { filename: 'memory-center.broken-focus2.js' }).runInNewContext(ctx);
    const f = ctx.module.exports.focusReturnFace({ had: true, inDoc: false, focusable: true, called: false, restored: false, desc: 'button「编辑」' });
    assert.notEqual(f.reason, 'previous-removed', '破坏后：入口没了被降级成「不可聚焦/被拒」，归因就错了');
});

test('P2-9 B3: 负控制 —— 抹掉宿主侧的 activeElement 复验，A7 判据必须红', () => {
    const broken = UI.replace("try { restored = !!(back && doc && doc.activeElement === back); } catch (_e3) { restored = false; }", 'const restored = true;');
    assert.notEqual(broken, UI, '破坏必须命中复验那一行');
    const err = judgeHost(broken, ENGINE, INDEX);
    assert.notEqual(err, '');
    assert.match(err, /activeElement/);
});