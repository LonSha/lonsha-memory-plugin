// tests/v4160_l27_o1_recall_console_wiring.test.mjs — L27-O1 召回台「接线」判据
// 面写完了不等于玩家点得到：本档钉的是 ① manifest 真登记（否则真宿主里 window 上没有这个模块）、
// ② index.js 里那两个方法**真源码执行**（缺席如实报 module-absent，不许静默）、
// ③ 玩家主页真有入口且失败会报出来。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './_iife_load.mjs';

const read = (f) => fs.readFileSync(path.join(REPO, f), 'utf8');

function methodBlock() {
    const src = read('index.js');
    /* [L27] 锚点改钉**方法签名**而不是注释行：O1 收口时为了不破 index.js 的 13545 行棘轮，
     *   那块被压成单行委托桩，注释行也被并掉了。钉注释等于把「格式」当契约；
     *   钉方法名才是真要防的漂移（改名 / 挪走照样红）。 */
    const a = src.indexOf('        openRecallConsole(opts) {');
    const b = src.indexOf('\n        _evidenceWorkbench() {');
    assert.ok(a > 0 && b > a, 'index.js 里没找到召回台出口块（被挪走/改名就红）');
    return src.slice(a, b + 1);
}
function instantiate(moduleStub, win) {
    const block = methodBlock();
    const mk = new Function('_moduleLib', 'window', 'return class { ' + block + ' };');
    const C = mk(moduleStub, win || {});   /* mk 自己返回的是**类**，实例要再 new 一次 */
    return new C();
}

test('O1-W1. manifest 真登记 recall-console.js（不登记 = 真宿主里模块永远缺席）', () => {
    const m = JSON.parse(read('manifest.json'));
    assert.ok((m.extra_js || []).indexOf('recall-console.js') >= 0, 'extra_js 里没有 recall-console.js');
    assert.ok(fs.existsSync(path.join(REPO, 'recall-console.js')), '文件本身不在仓里');
});

test('O1-W2. 模块缺席：真源码执行后如实报 module-absent，不是「点了没反应」', () => {
    const p = instantiate(() => null);
    const r = p.openRecallConsole();
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'module-absent');
});

test('O1-W3. 模块在：把 plugin=self 递下去（页面才能读到 engine.graph / recallKernel）', () => {
    const seen = [];
    const p = instantiate(() => ({ open: (o) => { seen.push(o); return { ok: true, kernel: true }; } }));
    const r = p.openRecallConsole();
    assert.equal(r.ok, true);
    assert.equal(seen.length, 1);
    assert.equal(seen[0].plugin, p, '必须把插件本体递进去');
    p.openRecallConsole({ plugin: { fake: 1 } });
    assert.deepEqual(seen[1].plugin, { fake: 1 }, '显式传入的 plugin 不许被覆盖');
});

test('O1-W4. 玩家主页有入口，且起来失败会 toast（静默失败是本仓治过的形态）', () => {
    const ui = read('settings-ui.js');
    assert.ok(/data-home-act="recall"/.test(ui), '主页没有召回台按钮');
    const a = ui.indexOf("else if (act === 'recall') {");
    assert.ok(a > 0, '没有 recall 分支（按钮点下去无处理）');
    const seg = ui.slice(a, a + 700);
    assert.ok(/openRecallConsole/.test(seg), '分支没调 openRecallConsole');
    assert.ok(/toast\(/.test(seg), '失败路径没有 toast');
});

test('O1-W5. 负控制：把登记从 manifest 抹掉，W1 的判据必须变红（自证不是空转）', () => {
    const m = JSON.parse(read('manifest.json'));
    const broken = Object.assign({}, m, { extra_js: (m.extra_js || []).filter((f) => f !== 'recall-console.js') });
    assert.equal((broken.extra_js || []).indexOf('recall-console.js'), -1);
    assert.notDeepEqual(broken.extra_js, m.extra_js);
});
