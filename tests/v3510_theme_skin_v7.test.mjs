/* ============================================================
   tests/v3510_theme_skin_v7.test.mjs — v7 换皮（夜色 / 三套皮肤 / 动效 / 收层）的判据
   ------------------------------------------------------------
   守的是这次换皮的四件事：
   A. 单一真源：.lmp 的 --p-* 是 --ls-* 的别名，不再在本地 color-mix；
      memory-panel.css 里不再有旧夜色冰蓝 #38bdf8 / 黑板 #0e1218 的硬编码。
   B. 夜色 + 三套皮肤都在 lonsha-design.css，且皮肤块写在明暗块之后
      （同权 0,2,0：后者胜才是「皮肤盖过明暗」）。
   C. 动效：入场/退场/切页 keyframes 在，close() 挂 .lmp-out，render() 写 data-anim。
   D. 收层：design.css 带 ?v= 查询串（cache bust，替代被删的 :root 抄写副本）；
      dashboard-v2/v3 不再进 @import；减少动效仍有全局兜底。
   ============================================================ */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const DESIGN = read('css/lonsha-design.css');
const PANEL = read('css/memory-panel.css');
const STYLE = read('css/style.css');
const SHELL = read('dashboard-shell.js');

test('V7-1 【真源】.lmp 的 --p-* 是 --ls-* 别名（不再本地 color-mix）', () => {
    const at = PANEL.indexOf('\n.lmp {');
    assert.ok(at > 0, 'memory-panel.css 里找不到 .lmp 块');
    const block = PANEL.slice(at, PANEL.indexOf('color-scheme: light;', at));
    for (const [p, ls] of [
        ['--p-paper', '--ls-bg-1'], ['--p-ink', '--ls-text'], ['--p-accent', '--ls-accent'],
        ['--p-ok', '--ls-success'], ['--p-warn', '--ls-warn'], ['--p-danger', '--ls-danger'],
    ]) {
        assert.ok(block.includes(p + ': var(' + ls + ');'), p + ' 应指向 ' + ls);
    }
});

test('V7-2 【夜色】不再是旧黑曜石冰蓝，且对齐 memory-center 的 THEME_TOKENS.dark', () => {
    assert.equal(PANEL.includes('#0e1218'), false, '旧黑夜 #0e1218 残留');
    assert.equal(PANEL.includes('#38bdf8'), false, '旧冰蓝 #38bdf8 残留');
    const iDark = DESIGN.indexOf(':root[data-lonsha-theme="dark"]');
    assert.ok(iDark > 0, 'design.css 缺夜色块');
    const dark = DESIGN.slice(iDark, DESIGN.indexOf(':root[data-lonsha-skin="night"]'));
    for (const hex of ['#14110d', '#1c1813', '#241f18', '#f2ece0', '#c9c0ad', '#9d947f', '#6db3a3', '#d3a25c', '#e07462', '#7fbf95']) {
        assert.ok(dark.includes(hex), '夜色缺 ' + hex + '（对齐 memory-center.js THEME_TOKENS.dark）');
    }
});

test('V7-3 【皮肤】三套皮肤块都在，且写在明暗块之后（同权后者胜）', () => {
    const iDark = DESIGN.indexOf(':root[data-lonsha-theme="dark"]');
    for (const sk of ['night', 'pastel', 'jade']) {
        const i = DESIGN.indexOf(':root[data-lonsha-skin="' + sk + '"]');
        assert.ok(i > 0, '缺皮肤 ' + sk);
        assert.ok(i > iDark, sk + ' 必须写在明暗块之后');
    }
});

test('V7-4 【接线】shell 写 data-lonsha-skin，面板有 色调 选择', () => {
    assert.ok(SHELL.includes("skin: 'lonsha.ui.skin'"), 'LS_KEYS 缺 skin');
    assert.ok(SHELL.includes("html.setAttribute('data-lonsha-skin', sk)"), 'applyTheme 未写 skin 属性');
    assert.ok(SHELL.includes('function setSkin') && SHELL.includes('function getSkin'), '缺 setSkin/getSkin');
    assert.ok(SHELL.includes('data-dash-skin'), '面板缺 skin 选择按钮');
    for (const l of ['纸墨', '夜墨', '粉彩', '青玉']) assert.ok(SHELL.includes(l), '缺皮肤标签 ' + l);
});

test('V7-5 【动效】入场/退场/切页都在，且减少动效仍有兜底', () => {
    for (const k of ['lmp-scrim-in', 'lmp-sheet-in', 'lmp-scrim-out', 'lmp-sheet-out', 'lmp-view-in', 'lmp-tab-in']) {
        assert.ok(PANEL.includes('@keyframes ' + k), '缺 keyframes ' + k);
    }
    assert.ok(PANEL.includes('.lmp.lmp-out'), '缺退场规则');
    assert.ok(SHELL.includes("classList.add('lmp-out')"), 'close() 未挂 .lmp-out');
    assert.ok(PANEL.includes('.lmp-body[data-anim="1"] .lmp-view'), '缺切页动效钩子');
    assert.ok(SHELL.includes("body.dataset.anim = swapped ? '1' : '0'"), 'render() 未写 data-anim');
    assert.ok(DESIGN.includes('prefers-reduced-motion: reduce'), '缺减少动效兜底');
});

test('V7-6 【收层】design.css 带 ?v= 且 dashboard-v2/v3 不再 @import', () => {
    assert.ok(/@import\s+url\("\.\/lonsha-design\.css\?v=\d+"\)/.test(STYLE), 'design.css 应带 ?v= 查询串');
    const imports = [...STYLE.matchAll(/@import\s+url\(["']?\.?\/*([\w.-]+\.css)/g)].map((m) => m[1]);
    assert.equal(imports.includes('dashboard-v2.css'), false, 'dashboard-v2.css 仍被 @import');
    assert.equal(imports.includes('dashboard-v3.css'), false, 'dashboard-v3.css 仍被 @import');
    assert.ok(imports.includes('memory-panel.css'), 'memory-panel 必须还在 import 里');
});
