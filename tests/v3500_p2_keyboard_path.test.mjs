/* P2-8「键盘全路径」：Tab / Enter / Esc 要覆盖**所有**可点元素。
 *
 * 修前实测（本档落笔前的真读数）：
 *   ① 撤销栈顶入口是 `<div class="ls-btn" data-mc="audit-undo">` —— 不在 Tab 序里，
 *      回车不触发，键盘用户到不了这一面最不可逆的那个动作；
 *   ② `.ls-btn` 里其它 div（提案单 / 记忆操作单）同样只有样式、没有 Tab 位；
 *   ③ Esc 只有一刀：行内编辑框里按 Esc 会把**整页**收走（正在改的正文连页面一起消失）；
 *   ④ 没有任何读数说明「这一面到底有几个可点元素在 Tab 序里」—— 无从复算。
 *
 * 本档钉：
 *   A. 判据 `keyboardCoverage(html)` 吃**真渲染出来的 HTML 串**，逐标签判 Tab 可达性，
 *      洞逐条具名（no-tabindex / no-role / tabindex-negative），空页面不算达标；
 *   B. 面板侧三件事真接线：非原生 .ls-btn 补 role+tabindex、Enter/Space 分派、
 *      Esc 逐层退出（编辑框 -> 详情 -> 整页）；
 *   C. 接线三段齐全（内核判据 / engine 委托 / index 宿主方法表）——
 *      P2-2 的教训：引擎写了不转发，真宿主的 typeof 恒 undefined，整段静默跳过。
 *
 * 诚实边界：
 *   · 判据只看**静态 HTML 产物**（有没有 Tab 位），不模拟真实浏览器的 Tab 序列与
 *     WebView 的键盘事件差异；真机键盘仍需人工过一遍。
 *   · 焦点归还只做到「关闭编辑框/退出详情时还回触发它的那一下」；
 *     弹层栈全量归还（含丢失即具名）是 P2-9，未在本项收口。
 *   · 本档只覆盖记忆控制中心这一面及其骨架（hardenButtons / makeSheet）；
 *     其它 26 个视图的键盘细节未逐面复核。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
/* [O17] settings-ui.js 已拆成 3 个页文件；源码定位改用「页文件 + 骨架」拼接源，面板源码逐字同源，计数语义不变。 */
function __lsUI(__rf) { return ['settings-page-overview.js', 'settings-page-memory.js', 'settings-page-settings.js', 'settings-ui.js'].map(__rf).join('\n'); }


const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const read = (name) => fs.readFileSync(path.join(ROOT, name), 'utf8');
const require_ = createRequire(import.meta.url);
const C = require_(path.join(ROOT, 'memory-center.js'));
const UI = __lsUI(f => read(f));
const ENGINE = read('engine-evidence-center.js');
const INDEX = read('index.js');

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

/** 真页面：走内核真 step 拿面，再由内核真 sheetHtml 出串（不是手抄 HTML）。 */
function realFace(action, payload) {
    return C.step(deps, C.blankState(), action, payload || {}, ctx);
}

/** 面板里那条**生产字面量**（撤销栈顶入口）—— 逐字从 settings-ui.js 抽出来判。 */
const AUDIT_LIT = (() => {
    const m = /auditHtml \+= '(<\w+[^']*?data-mc="audit-undo"[\s\S]*?)';/.exec(UI);
    return m ? m[1] : '';
})();

test('P2-8 A1: 真页面（内核 sheetHtml 产出）里没有不可达的可点元素', () => {
    const face = realFace('navigate', { to: 'list' });
    const html = C.sheetHtml(face);
    const cov = C.keyboardCoverage(html);
    assert.ok(cov.activatable > 5, '这一面必须真有可点元素，否则判据没意义；实 ' + cov.activatable);
    assert.deepEqual(cov.holes, [], '不可达元素：' + JSON.stringify(cov.holes));
    assert.equal(cov.ok, true);
    assert.equal(cov.reachable, cov.activatable, '可达数必须等于可点数');
    assert.equal(cov.writesNothing, true, '判据是只读的');
    assert.match(cov.note, /键盘可达 18\/18|键盘可达 \d+\/\d+/);
});

test('P2-8 A2: 详情面与分页面同样零洞，且原生 select/input 被算作可达', () => {
    const det = realFace('navigate', { to: 'detail', ref: 'commitment:1' });
    assert.deepEqual(C.keyboardCoverage(C.sheetHtml(det)).holes, [], '详情面有洞');

    const multi = C.pagerHtml({ page: 2, pageSize: 30, pages: 5, total: 137 });
    const mcov = C.keyboardCoverage(multi);
    assert.deepEqual(mcov.holes, []);
    assert.ok(mcov.activatable >= 6, '多页分页至少有 上一页/下一页/跳转/末页/输入框/条数下拉，实 ' + mcov.activatable);

    const single = C.pagerHtml({ page: 1, pageSize: 30, pages: 1, total: 7 });
    const scov = C.keyboardCoverage(single);
    assert.deepEqual(scov.holes, []);
    assert.ok(scov.activatable >= 1, '单页也有条数下拉，实 ' + scov.activatable);
});

test('P2-8 A3: 判据真能判出洞（不是恒真）：div 式按钮 -> no-tabindex，补齐 -> 通过', () => {
    const div = '<div class="ls-btn" data-mc="audit-undo">撤销</div>';
    const bad = C.keyboardCoverage(div);
    assert.equal(bad.ok, false);
    assert.equal(bad.holes.length, 1);
    assert.equal(bad.holes[0].reason, 'no-tabindex');
    assert.equal(bad.holes[0].marker, 'data-mc=audit-undo', '洞必须带可定位的标记');

    const noRole = C.keyboardCoverage('<span class="ls-btn" tabindex="0" data-action="row.jump">跳</span>');
    assert.equal(noRole.ok, false);
    assert.equal(noRole.holes[0].reason, 'no-role', '有 tabindex 没 role 仍是洞（读屏与回车语义都缺）');

    const fixed = C.keyboardCoverage('<div class="ls-btn" role="button" tabindex="0" data-mc="audit-undo">撤销</div>');
    assert.equal(fixed.ok, true);
    assert.equal(fixed.reachable, 1);
});

test('P2-8 A4: 原生可聚焦却被摘出 Tab 序（tabindex="-1"）照样算洞', () => {
    const cov = C.keyboardCoverage('<button tabindex="-1" data-mc="x">a</button>');
    assert.equal(cov.ok, false);
    assert.equal(cov.holes.length, 1);
    assert.equal(cov.holes[0].reason, 'tabindex-negative');
});

test('P2-8 A5: 不可用元素记 inert（既不冒充可达，也不算洞）', () => {
    const cov = C.keyboardCoverage('<button disabled data-mc="x">a</button><button aria-disabled="true" data-mc="y">b</button>');
    assert.equal(cov.activatable, 2);
    assert.equal(cov.inert, 2);
    assert.equal(cov.reachable, 0);
    assert.deepEqual(cov.holes, []);
    assert.match(cov.note, /不可用/, '全 inert 必须照实说「没有一个可激活」，不能写「键盘可达 0/N」');
});

test('P2-8 A6: 空串与垃圾输入：不冒充达标，且不抛', () => {
    for (const bad of ['', null, undefined, 0, {}, '<div>纯文本</div>']) {
        const cov = C.keyboardCoverage(bad);
        assert.equal(cov.ok, false, '输入 ' + JSON.stringify(bad) + ' 不许被判成达标');
        assert.equal(cov.reason, 'empty');
        assert.deepEqual(cov.holes, []);
    }
});

test('P2-8 A7: 面板生产字面量（撤销栈顶入口）本身是键盘可达的', () => {
    assert.ok(AUDIT_LIT, '抽不到生产字面量：settings-ui.js 里 data-mc="audit-undo" 的写法变了');
    assert.match(AUDIT_LIT, /^<button type="button"/, '必须是原生 button');
    assert.match(AUDIT_LIT, /<\/button>$/, '闭合标签也要是 button');
    const cov = C.keyboardCoverage(AUDIT_LIT);
    assert.equal(cov.ok, true, '生产字面量有洞：' + JSON.stringify(cov.holes));
    assert.equal(cov.reachable, 1);
});

/** 面板侧接线判据：返回 '' 即通过，否则是具名失败原因。 */
function judgePanel(ui, engine, index) {
    if (!/auditHtml \+= '<button type="button" class="ls-btn" data-mc="audit-undo">/.test(ui)) return '撤销栈顶入口必须是原生 <button>（P2-8）';
    if (/<div class="ls-btn" data-mc="audit-undo">/.test(ui)) return '撤销栈顶入口仍有 div 版残留（键盘到不了）';
    if (ui.indexOf("if (!el.hasAttribute('role')) el.setAttribute('role', 'button');") < 0) return 'hardenButtons 必须给非原生 .ls-btn 补 role';
    if (ui.indexOf("if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '0');") < 0) return 'hardenButtons 必须给非原生 .ls-btn 补 tabindex（否则 Tab 到不了）';
    if (ui.indexOf("e.key === 'Enter' || e.key === ' '") < 0) return '缺 Enter/Space 激活非原生可点元素的分派';
    if (ui.indexOf("t.closest('[data-mc], [data-action], .ls-btn')") < 0) return 'Enter/Space 分派必须定向到真可点元素（不许在整棵树上乱 click）';
    if (ui.indexOf("ov.addEventListener('keydown'") < 0) return '缺 Esc 逐层退出（挂在 ov 上，冒泡早于骨架的 document 监听）';
    if (ui.indexOf('e.preventDefault(); e.stopPropagation();') < 0) return 'Esc 分层必须拦住骨架的「关整页」';
    if (ui.indexOf("[data-mc-inline-editor]") < 0) return 'Esc 第一层必须是行内编辑框';
    if (ui.indexOf('box.__lsOwner') < 0) return '关闭编辑框必须把焦点还回「编辑」那一下（否则 Tab 序从文档头重来）';
    if (ui.indexOf('s.memoryCenterKeyboardCoverage(body)') < 0) return '面板必须把**真渲染串**递进键盘判据';
    if (ui.indexOf('data-mc-kbd-reach') < 0) return '键盘读数必须机读（data-mc-kbd-reach）';
    if (engine.indexOf('memoryCenterKeyboardCoverage(html)') < 0) return 'engine 必须委托 keyboardCoverage';
    if (engine.indexOf("typeof C.keyboardCoverage !== 'function'") < 0) return 'engine 缺模块缺席时的具名 reason';
    if (index.indexOf('M.memoryCenterKeyboardCoverage(html)') < 0) return 'index 宿主方法表必须转发（P2-2 教训：不转发 = 真宿主恒 absent）';
    return '';
}

test('P2-8 A8: 接线三段齐（判据 / engine 委托 / index 转发）且面板三件事真在', () => {
    assert.equal(judgePanel(UI, ENGINE, INDEX), '');
});

test('P2-8 B1: 负控制 —— 把生产字面量换回 div，判据必须当场报洞', () => {
    const broken = AUDIT_LIT.replace('<button type="button" class="ls-btn"', '<div class="ls-btn"').replace('</button>', '</div>');
    assert.notEqual(broken, AUDIT_LIT, '破坏必须真的生效');
    const cov = C.keyboardCoverage(broken);
    assert.equal(cov.ok, false, '判据对 div 版必须给红，否则它是恒真的废判据');
    assert.equal(cov.holes.length, 1);
    assert.equal(cov.holes[0].reason, 'no-tabindex');
});

test('P2-8 B2: 负控制 —— 删掉 hardenButtons 的 tabindex 硬化，面板判据必须红', () => {
    const broken = UI.replace("                        if (!el.hasAttribute('tabindex')) el.setAttribute('tabindex', '0');\n", '');
    assert.notEqual(broken, UI, '破坏必须真的生效');
    const err = judgePanel(broken, ENGINE, INDEX);
    assert.notEqual(err, '');
    assert.match(err, /tabindex/);
});

test('P2-8 B3: 负控制 —— 删掉 index 宿主转发，判据必须红（复现 P2-2 那个洞的形状）', () => {
    const broken = INDEX.replace(/^.*memoryCenterKeyboardCoverage\(html\).*$/m, '');
    assert.notEqual(broken, INDEX, '破坏必须真的生效');
    const err = judgePanel(UI, ENGINE, broken);
    assert.notEqual(err, '');
    assert.match(err, /宿主方法表/);
});
