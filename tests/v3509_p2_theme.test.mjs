/* P2-16「深色模式」：令牌化颜色 + 对比度不达标即红。
 *
 * 修前实测（读真源码 + 本项自己算出来的读数）：
 *   · 面板只有一套浅色令牌（.lonsha-overlay 上的 --ls-*），没有任何深色套；
 *   · 更糟的是浅色套里有三处小字本来就不达标 ——
 *     text-3 on bg-1/2/3 = 3.65 / 3.41 / 3.12（11px 徽标与提示行都用它）、
 *     warn on bg-1/2/3 = 3.70 / 3.45 / 3.16（遮蔽徽标与「判不了」档）、
 *     success on bg-2/bg-3 = 4.40 / 4.03。AA 对小字要求 4.5，这三处一直红着，只是没人算过。
 *
 * 本档钉：
 *   A. 判据本身可复算：hexOf / relLuminance（sRGB 线性化 + 0.2126/0.7152/0.0722）/
 *      contrastRatio = (亮+0.05)/(暗+0.05)，与前后景顺序无关；
 *   B. 令牌表两套（light / dark），逐对算「前景 on 背景」，任一低于 4.5 即 ok=false；
 *      取不到的令牌名记 bad-token 且**不许**判通过（判不了不是通过）；
 *   C. CSS 与判据**不许脱钩**：把 settings-ui 里两块深色令牌逐键解析出来，
 *      一是与内核表逐键比对，二是两块之间逐键比对（同一套值写两处，漂了就红）。
 *
 * 诚实边界：
 *   · 判据只覆盖记忆控制中心这一面真正用到的颜色（13 对），不假装覆盖全仓；
 *   · placeholder（text-4）与 alpha 令牌（--ls-line 等）不进红绿：placeholder 升到 4.5 就与
 *     次要正文同深、失去占位语义；alpha 令牌要先合成到背景才可算，本项不做合成；
 *   · 深色套只声明在本面板容器上，css/ 下的静态样式表未动；
 *   · 对比度是静态算式，不含实际字体渲染、字号缩放、系统强制反色等运行期因素。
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
    const cc = VM_CTX();
    new vm.Script(src, { filename: name }).runInNewContext(cc);
    return cc.module.exports;
};

/** 从 UI 文本里截一段 CSS 出来。 */
const sliceBetween = (src, from, to) => {
    const i = src.indexOf(from);
    if (i < 0) return '';
    const j = src.indexOf(to, i);
    return j < 0 ? '' : src.slice(i, j);
};
/** 把一段 CSS 里的 --ls-* 声明解析成 { 短名: 值 }。 */
const tokenMap = (chunk) => {
    const out = {};
    const re = /(--ls-[a-z0-9-]+)\s*:\s*([^;]+);/g;
    let m;
    while ((m = re.exec(chunk))) out[m[1].slice(5)] = m[2].trim();
    return out;
};
/** 判据表里这一面用到的 10 个 hex 令牌（alpha 令牌不在表里，见文件头边界）。 */
const HEX_KEYS = ['bg-1', 'bg-2', 'bg-3', 'text', 'text-2', 'text-3', 'accent', 'warn', 'danger', 'success'];

test('P2-16 A1: 相对亮度按 WCAG 2.1 线性化 —— 黑 0 / 白 1 / 中灰 0.2159', () => {
    assert.equal(C.relLuminance('#000000'), 0);
    assert.equal(C.relLuminance('#ffffff'), 1);
    assert.equal(C.relLuminance('#808080'), 0.2159);
    assert.equal(C.hexOf('#ABC'), '#aabbcc', '三位 hex 要展开成六位');
    assert.equal(C.hexOf(' #FBF7F0 '), '#fbf7f0', '两端空白要吃掉、大小写归一');
    for (const bad of [null, undefined, '', 'red', 'rgb(1,2,3)', 123, '#12345']) {
        assert.equal(C.hexOf(bad), null, '不是 hex 一律判不了：' + String(bad));
        assert.equal(C.relLuminance(bad), null);
    }
});

test('P2-16 A2: 对比度算式 —— 黑白 21:1、同色 1:1、与顺序无关、坏输入 null', () => {
    assert.equal(C.contrastRatio('#000000', '#ffffff'), 21);
    assert.equal(C.contrastRatio('#ffffff', '#000000'), 21, '前后景顺序不影响比值');
    assert.equal(C.contrastRatio('#2f6f63', '#2f6f63'), 1, '同色即 1');
    assert.equal(C.contrastRatio('red', '#ffffff'), null);
    assert.equal(C.contrastRatio('#fff', '#000'), 21, '三位 hex 也认');
    /* 阈值常量写死，别处引用它才不会有第二套标准。 */
    assert.equal(C.CONTRAST_TEXT_MIN, 4.5);
    assert.equal(C.CONTRAST_UI_MIN, 3);
});

test('P2-16 A3: 令牌表结构 —— 两套同键名，令牌对引用的键都在表里', () => {
    const light = Object.keys(C.THEME_TOKENS.light).sort();
    const dark = Object.keys(C.THEME_TOKENS.dark).sort();
    assert.deepEqual(dark, light, '深色套必须与浅色套同键名（只换值，不少键）');
    for (const k of light) {
        assert.equal(C.hexOf(C.THEME_TOKENS.light[k]), C.THEME_TOKENS.light[k], '浅色令牌必须是 hex：' + k);
        assert.equal(C.hexOf(C.THEME_TOKENS.dark[k]), C.THEME_TOKENS.dark[k], '深色令牌必须是 hex：' + k);
    }
    assert.ok(C.THEME_PAIRS.length >= 12, '这一面的前景/背景组合至少要 12 对，太少就是没真数');
    for (const p of C.THEME_PAIRS) {
        assert.ok(light.indexOf(p.fg) >= 0, '令牌对的前景必须在表里：' + p.fg);
        assert.ok(light.indexOf(p.bg) >= 0, '令牌对的背景必须在表里：' + p.bg);
        assert.ok(typeof p.where === 'string' && p.where.length > 0, '每对都要说清用在哪：' + p.fg + '/' + p.bg);
    }
    /* 不进红绿的那批必须单列且**不在** hex 表里，否则就是偷偷放宽。 */
    for (const a of C.THEME_ADVISORY) assert.equal(light.indexOf(a), -1, 'advisory 令牌不该混进可判定的表：' + a);
});

test('P2-16 A4: 两套都达标 —— 浅色最低 4.52、深色最低 5.43，且逐对可复算', () => {
    for (const scheme of ['light', 'dark']) {
        const f = C.contrastFace(scheme);
        assert.equal(f.kind, 'memory-center-contrast');
        assert.equal(f.scheme, scheme);
        assert.equal(f.total, C.THEME_PAIRS.length);
        assert.deepEqual(f.fails, [], scheme + ' 不许有低于 4.5 的对');
        assert.deepEqual(f.badTokens, [], scheme + ' 不许有取不到的令牌');
        assert.equal(f.ok, true);
        assert.equal(f.reason, '');
        assert.ok(f.worst.ratio >= C.CONTRAST_TEXT_MIN);
        /* 每一行都能用纯算式复算回来 —— 这是「可复算」的硬证据。 */
        for (const r of f.rows) {
            const again = C.contrastRatio(C.THEME_TOKENS[scheme][r.fg], C.THEME_TOKENS[scheme][r.bg]);
            assert.equal(r.ratio, again, '读数必须能复算：' + scheme + ' ' + r.fg + ' on ' + r.bg);
        }
    }
    assert.equal(C.contrastFace('light').worst.ratio, 4.52, '浅色最紧的一对是 text-3 on bg-3');
    assert.equal(C.contrastFace('light').worst.bg, 'bg-3');
    assert.equal(C.contrastFace('dark').worst.ratio, 5.43);
});

test('P2-16 A5: 两套一起判（深色不是另算一套标准）+ 未知主题判不了', () => {
    const t = C.themeFace();
    assert.equal(t.kind, 'memory-center-theme');
    assert.equal(t.ok, true);
    assert.deepEqual(t.schemes, ['light', 'dark']);
    assert.equal(t.light.ok, true);
    assert.equal(t.dark.ok, true);
    assert.match(t.note, /两套主题都达标/);
    assert.match(t.note, /4\.52/);
    assert.match(t.note, /5\.43/);
    assert.equal(t.writesNothing, true, '纯判据不许写东西');
    const weird = C.contrastFace('sepia');
    assert.equal(weird.ok, false, '没登记的主题不许判通过');
    assert.equal(weird.reason, 'unknown-scheme');
    assert.match(weird.note, /只有 light \/ dark 两套/);
});

test('P2-16 A6: CSS 与判据不许脱钩 —— 浅色块、两块深色块逐键比对', () => {
    const lightCss = tokenMap(sliceBetween(UI, 'color-scheme: light;', '/* [P2-16 深色模式] 深色套令牌'));
    assert.ok(Object.keys(lightCss).length >= 10, '浅色令牌块要能解析出来');
    for (const k of HEX_KEYS) {
        assert.equal(String(lightCss[k]).toLowerCase(), C.THEME_TOKENS.light[k],
            '浅色令牌 ' + k + ' 必须与判据表一致（不然算的不是真配出去的颜色）');
    }
    const darkA = tokenMap(sliceBetween(UI, '.lonsha-overlay[data-ls-scheme="dark"],', '@media (prefers-color-scheme: dark)'));
    const darkB = tokenMap(sliceBetween(UI, '@media (prefers-color-scheme: dark)', '.lonsha-overlay { position: fixed'));
    assert.ok(Object.keys(darkA).length >= 10, '显式切换的深色块要能解析出来');
    assert.ok(Object.keys(darkB).length >= 10, '跟随系统的深色块要能解析出来');
    assert.deepEqual(darkB, darkA, '同一套深色值写两处，必须逐键相同（漂了就红）');
    for (const k of HEX_KEYS) {
        assert.equal(String(darkA[k]).toLowerCase(), C.THEME_TOKENS.dark[k],
            '深色令牌 ' + k + ' 必须与判据表一致');
    }
    assert.ok(UI.indexOf('data-ls-scheme="dark"') >= 0, '面板必须能被显式切成深色');
    assert.ok(UI.indexOf('prefers-color-scheme: dark') >= 0, '没显式指定时要跟随系统');
    assert.ok(UI.indexOf('[data-ls-scheme="light"]') >= 0, '也要能显式钉回浅色（否则系统深色时无法覆盖）');
});

test('P2-16 A7: 这一面的 CSS 全部走令牌 —— 不许出现裸色值', () => {
    const lines = UI.split('\n').filter((l) => l.indexOf('.ls-mc') >= 0);
    assert.ok(lines.length >= 12, '记忆控制中心的样式行数不该只有几条（实 ' + lines.length + '）');
    const bare = [];
    for (const l of lines) {
        const m = /#[0-9a-fA-F]{3,8}|rgba?\([^)]*\)/.exec(l);
        if (m) bare.push(m[0] + ' @ ' + l.trim().slice(0, 50));
    }
    assert.deepEqual(bare, [], '记忆控制中心的样式不许写死颜色（令牌化是深色模式的前提）：\n' + bare.join('\n'));
});

test('P2-16 A8: 接线齐 —— 两段委托 / 面板读数 / 缺席具名', () => {
    assert.ok(ENGINE.indexOf('memoryCenterTheme(opts)') >= 0);
    assert.ok(ENGINE.indexOf('memoryCenterContrast(scheme, opts)') >= 0);
    assert.ok(ENGINE.indexOf('对比度判据不在场') >= 0, '判据缺席要具名，不许判「没问题」');
    assert.ok(INDEX.indexOf('memoryCenterTheme(opts)') >= 0);
    assert.ok(INDEX.indexOf('memoryCenterContrast(scheme, opts)') >= 0);
    assert.ok(UI.indexOf("s.memoryCenterTheme()") >= 0, '判定必须由内核出');
    assert.ok(UI.indexOf('data-mc="theme"') >= 0, '面板要印对比度读数');
    assert.ok(UI.indexOf('data-mc-theme-ok="') >= 0, '通过与否要机读');
    assert.ok(UI.indexOf('data-mc-theme-light="') >= 0, '浅色最低值要机读');
    assert.ok(UI.indexOf('data-mc-theme-dark="') >= 0, '深色最低值要机读');
});

test('P2-16 B1: 负控制 —— 深色底与正文同色，A4 必须翻红', () => {
    const broken = CENTER.replace("            'bg-1': '#14110d', 'bg-2': '#1c1813', 'bg-3': '#241f18',",
        "            'bg-1': '#f2ece0', 'bg-2': '#1c1813', 'bg-3': '#241f18',");
    assert.notEqual(broken, CENTER, '破坏必须命中深色 bg-1');
    const cx = loadBroken(broken, 'memory-center.broken-dark-bg.js');
    const f = cx.contrastFace('dark');
    assert.equal(f.ok, false);
    assert.equal(f.reason, 'contrast-fail');
    assert.ok(f.fails.length > 0, '必须点名哪几对不达标');
    assert.ok(f.fails.every((r) => r.ratio < r.min));
    assert.match(f.note, /低于 4\.5/);
});

test('P2-16 B2: 负控制 —— 把 text-3 退回修前的 #8a806c，A4 必须翻红（这就是本项修掉的真缺陷）', () => {
    const broken = CENTER.replace("'text-3': '#6f6657',", "'text-3': '#8a806c',");
    assert.notEqual(broken, CENTER, '破坏必须命中 text-3');
    const cx = loadBroken(broken, 'memory-center.broken-text3.js');
    const f = cx.contrastFace('light');
    assert.equal(f.ok, false, '旧值 3.65/3.41/3.12 本来就不达标');
    assert.equal(f.fails.length, 3, '三处 bg 都红');
    assert.equal(cx.themeFace().ok, false, '任一套红，整体就红');
});

test('P2-16 B3: 负控制 —— 令牌名打错，判据必须判不了而不是判通过', () => {
    const broken = CENTER.replace("{ fg: 'success', bg: 'bg-1', where: '成功回执' }",
        "{ fg: 'succes', bg: 'bg-1', where: '成功回执' }");
    assert.notEqual(broken, CENTER, '破坏必须命中令牌对');
    const cx = loadBroken(broken, 'memory-center.broken-token-name.js');
    const f = cx.contrastFace('light');
    assert.equal(f.ok, false);
    assert.equal(f.reason, 'bad-token');
    assert.equal(f.badTokens.length, 1);
    assert.equal(f.badTokens[0], 'succes / bg-1');
    assert.match(f.note, /判不了，不是通过/);
});

test('P2-16 B4: 负控制 —— 只改一处深色块，A6 的逐键比对必须翻红', () => {
    const once = UI.replace('--ls-text-3: #9d947f;', '--ls-text-3: #7a7263;');
    assert.notEqual(once, UI, '破坏必须命中深色 text-3');
    const a = tokenMap(sliceBetween(once, '.lonsha-overlay[data-ls-scheme="dark"],', '@media (prefers-color-scheme: dark)'));
    const b = tokenMap(sliceBetween(once, '@media (prefers-color-scheme: dark)', '.lonsha-overlay { position: fixed'));
    assert.notDeepEqual(b, a, '两块深色值不一致必须被逐键比对抓住');
    assert.equal(a['text-3'], '#7a7263');
    assert.equal(b['text-3'], '#9d947f');
});