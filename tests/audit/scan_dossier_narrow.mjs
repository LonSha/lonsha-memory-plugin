/**
 * [P1-18] 深档案面板的窄屏前提门
 *
 * 为什么单独一道：全局 `scan_ui_narrow_layout` 只看 CSS 面；而档案面板新增的 12 个块
 * 全是**运行时拼出来的 HTML**，定宽行 / 不换行长串都藏在这些字符串里，CSS 面带不到。
 *
 * 口径（只查静态前提，真窄屏必须在真 ST 里点过才算数 —— 这一条写在这儿，不许忘）：
 *   1) 分支内禁止 `style="width:<数字>` 定宽（`max-width` 不算，它本身就是窄屏友好的）；
 *   2) 分支内禁止 `white-space:nowrap`；
 *   3) 分支内禁止不可断的长串（连续 ASCII ≥ 41 字符：长 URL / 哈希会撑破窄屏）；
 *   4) 分支内若有内联 `display:flex` 行，每一行都必须带可收缩的类（`ls-row` / `ls-hint`）。
 *      现状读数是 0 行 —— 这一条目前不构成判据，只报读数，如实写在这儿，
 *      不假装它验过什么（新建块要是用了内联 flex，这里会开始真正生效）。
 *   5) 样式兜底必须在：`.ls-hint` 与 `.ls-item-text` 都带 `overflow-wrap` 或 `word-break`。
 *      没有这一层，1-3 只保证「不主动作恶」，而字段值里的长中文/长英文仍然撑破；
 *      这一条是本门唯一能真正翻红的静态前提。
 *   6) 假绿防线：切出的分支长度必须 ≥ 30000 字符，否则切片失效时门自己红。
 *
 * 退出码：0=卫生 / 1=真缺陷 / 2=结构漂移（输入面不在场或读不到 ⇒ 本门不具证明力，绝不返回 0）。
 * 用法：node tests/audit/scan_dossier_narrow.mjs [--json]
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');

const MIN_BRANCH = 30000;
const LONG_TOKEN_MIN = 41;

export function sliceDossier(ui) {
    const start = "if (viewType === 'dossier') {";
    const end = "if (viewType === 'summaries') {";
    const a = ui.indexOf(start);
    if (a < 0) throw new Error('缺起点锚：dossier 分支');
    if (ui.indexOf(start, a + 1) >= 0) throw new Error('起点锚不唯一：dossier 分支');
    const b = ui.indexOf(end, a);
    if (b < a) throw new Error('缺终点锚：summaries 分支');
    return ui.slice(a, b);
}

/** 取某条 CSS 规则的声明体（`.cls {` 到最近的 `}`），找不到返回空串。 */
export function cssBody(ui, selector) {
    const i = ui.indexOf(selector + ' {');
    if (i < 0) return '';
    const j = ui.indexOf('}', i);
    if (j < 0) return '';
    return ui.slice(i, j);
}

export function scan(ui) {
    const seg = sliceDossier(ui);
    const lines = seg.split('\n');

    const fixedWidth = [];
    const nowrap = [];
    const longTokens = [];
    let inlineFlex = 0;
    const flexUnsafe = [];

    for (const L of lines) {
        if (/style="[^"]*\bwidth:\s*\d/.test(L)) fixedWidth.push(L.trim().slice(0, 120));
        if (/white-space:\s*nowrap/.test(L)) nowrap.push(L.trim().slice(0, 120));
        const toks = L.match(new RegExp('[A-Za-z0-9_\\-./:%]{' + LONG_TOKEN_MIN + ',}', 'g'));
        if (toks) for (const t of toks) longTokens.push(t.slice(0, 60));
        if (/display:\s*flex/.test(L)) {
            inlineFlex++;
            // 可收缩：ls-row（样式表里有 .ls-row > div { min-width:0 }）或 ls-hint（有 overflow-wrap:anywhere）
            if (!/ls-row|ls-hint/.test(L)) flexUnsafe.push(L.trim().slice(0, 140));
        }
    }

    const hintCss = cssBody(ui, '.ls-hint');
    const itemTextCss = cssBody(ui, '.ls-item-text');
    const cssSafe = {
        hint: /overflow-wrap|word-break/.test(hintCss),
        itemText: /overflow-wrap|word-break/.test(itemTextCss)
    };

    const fails = [];
    if (fixedWidth.length) fails.push('定宽行 ' + fixedWidth.length + ' 处');
    if (nowrap.length) fails.push('nowrap ' + nowrap.length + ' 处');
    if (longTokens.length) fails.push('不可断长串 ' + longTokens.length + ' 处');
    if (flexUnsafe.length) fails.push('内联 flex 行缺可收缩类 ' + flexUnsafe.length + ' 处');
    if (!cssSafe.hint) fails.push('缺少 .ls-hint 的 overflow-wrap / word-break 兜底');
    if (!cssSafe.itemText) fails.push('缺少 .ls-item-text 的 overflow-wrap / word-break 兜底');
    if (seg.length < MIN_BRANCH) fails.push('分支只切到 ' + seg.length + ' 字符（< ' + MIN_BRANCH + '），切片可能失效');

    return {
        ok: fails.length === 0,
        branchLen: seg.length,
        inlineFlex,
        cssSafe,
        fixedWidth,
        nowrap,
        longTokens,
        flexUnsafe,
        failures: fails
    };
}

const isMain = process.argv[1] && process.argv[1].endsWith('scan_dossier_narrow.mjs');
if (isMain) {
    /* ★ 结构漂移与真缺陷必须分码（[v3.490.0] 修）：settings-ui.js 读不到时
     *   「一个都不合格」与「根本没得判」在读数上同形，而下游处理完全不同 ——
     *   前者去修文案/样式，后者去查装载面。故这里 exit 2，不学 exit 1。 */
    let ui = '';
    try {
        ui = ['settings-page-overview.js', 'settings-page-memory.js', 'settings-page-settings.js']
            .map((f) => { try { return readFileSync(path.join(ROOT, f), 'utf8'); } catch (_e) { return ''; } })
            .filter(Boolean).concat([readFileSync(path.join(ROOT, 'settings-ui.js'), 'utf8')])
            .join(String.fromCharCode(10));
    } catch (e) {
        console.error('[STRUCTURAL DRIFT] 读不到 ' + path.join(ROOT, 'settings-ui.js')
            + '：' + String((e && e.message) || e) + ' —— 本门不具证明力（exit 2，不是 0 也不是 1）');
        process.exit(2);
    }
    const r = scan(ui);
    if (process.argv.includes('--json')) {
        console.log(JSON.stringify(r, null, 2));
    } else {
        console.log('[dossier-narrow] 分支 ' + r.branchLen + ' 字符'
            + ' | 内联 flex ' + r.inlineFlex
            + ' | 定宽 ' + r.fixedWidth.length
            + ' | nowrap ' + r.nowrap.length
            + ' | 长不可断串 ' + r.longTokens.length
            + ' | 样式兜底 hint=' + (r.cssSafe.hint ? '有' : '无') + ' item-text=' + (r.cssSafe.itemText ? '有' : '无'));
        for (const x of r.fixedWidth) console.log('  x 定宽：' + x);
        for (const x of r.nowrap) console.log('  x nowrap：' + x);
        for (const x of r.longTokens) console.log('  x 长串：' + x);
        for (const x of r.flexUnsafe) console.log('  x flex 缺可收缩类：' + x);
        for (const x of r.failures) console.log('  x ' + x);
        console.log(r.ok
            ? '[dossier-narrow] 通过：无定宽、无 nowrap、无长不可断串、样式层有换行兜底（真窄屏仍需在真 ST 里点过）'
            : '[dossier-narrow] 未通过');
    }
    if (!r.ok) process.exitCode = 1;
}