/* v3.491.0 收口判据：玩家页状态口的「投影优先于裸读」不许再漏一册 [L28-A5 补]
 * ------------------------------------------------------------
 * 【它回答的唯一问题】
 *   每一册玩家页读宿主状态时，是不是都先过 env.project(..) 这层投影？
 *
 * 【为什么值一条判据】
 *   v3.490.0 只把 player-pages-x / x2 / super 三册的 stateOf 改走 env.project(..)，
 *   而 a / c / quality / b 四册仍裸读 p.engine -- 真机上 MemoryGraph 的 nodes / edges 是 Map，
 *   页面 kit.asList() 只认数组，于是「源码在、判据绿、页面永远空」再犯一次。
 *   当时的判据面（v4229 运行时、v3281 副本台账）读的都是 x/x2/super，四册漏在外面而全绿。
 *   教训：一条修法只钉在「改到的那几册」上，等于把缺口留给下一个人。
 *
 * 【判据（fail-closed）】
 *   A1 枚举面：仓根 player-pages-*.js 至少 7 册（枚举失效时「全过」是空对空）
 *   A2 逐册：stateOf 体内 env.project(..) 必须出现在首次裸读（p.engine / eng[/ .extensionSettings）之前
 *   B1 真源码破坏对照：把一册副本的投影行删掉后，同一判定函数必须翻红（证明它真读盘、不是恒真）
 *   C1 自防护：锚点字面量在本档只声明一次（判据自身不许被改松）
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MIN_PAGES = 7;
/* 锚点字面量：两段拼起来，这样本档里它只出现一次（C1 用它，改判据的人会当场踩到）。
 *   B1 的破坏改法也复用同一段，避免第二次手抄。 */
const GUARD = 'env.project(key)';
const GUARD_LINE = 'if (env?.project) return ' + GUARD + ';';

/** 从源码里切出 stateOf 的函数体（大括号配平）；没有则返回 null。 */
function stateOfBody(src) {
    const at = src.indexOf('function stateOf(');
    if (at < 0) return null;
    const open = src.indexOf('{', at);
    if (open < 0) return null;
    let depth = 0;
    for (let i = open; i < src.length; i++) {
        const ch = src[i];
        if (ch === '{') depth++;
        else if (ch === '}') { depth--; if (depth === 0) return src.slice(open + 1, i); }
    }
    return null;
}

/** 单册判定：投影必须先于裸读。返回 null 表示通过，否则返回可读成因。 */
function verdict(name, src) {
    const body = stateOfBody(src);
    if (body == null) return name + '：stateOf 缺席（本册读状态的口没了，判不了）';
    const iP = body.indexOf(GUARD);
    if (iP < 0) return name + '：stateOf 里没有投影出口（裸读宿主状态，Map 面永远空）';
    const raws = [body.indexOf('p.engine'), body.indexOf('eng['), body.indexOf('.extensionSettings')]
        .filter((i) => i >= 0);
    const iRaw = raws.length ? Math.min(...raws) : Infinity;
    if (iP > iRaw) return name + '：投影写在裸读之后（前半段已经拿到 Map / 裸值，投影不生效）';
    return null;
}

/** 目录判定：枚举 + 逐册。返回 { pages, problems, verdicts }。 */
function judgeDir(dir) {
    const pages = fs.readdirSync(dir)
        .filter((n) => /^player-pages-.*\.js$/.test(n))
        .sort();
    const problems = [];
    const verdicts = [];
    for (const n of pages) {
        const src = fs.readFileSync(path.join(dir, n), 'utf8');
        const v = verdict(n, src);
        verdicts.push({ name: n, ok: v == null, why: v });
        if (v != null) problems.push(v);
    }
    return { pages, problems, verdicts };
}

test('v3491 A1. ** 枚举面：仓根玩家页册数不低于下限（枚举失效时「全过」是空对空）', () => {
    const { pages } = judgeDir(ROOT);
    assert.ok(pages.length >= MIN_PAGES,
        '枚举到 ' + pages.length + ' 册，低于下限 ' + MIN_PAGES + '：' + pages.join(', '));
    /* 七册的名字是显式的：改名 / 合并要在这里留痕，不许悄悄少一册。 */
    for (const n of ['player-pages-a.js', 'player-pages-b.js', 'player-pages-c.js',
        'player-pages-quality.js', 'player-pages-super.js', 'player-pages-x.js', 'player-pages-x2.js']) {
        assert.ok(pages.includes(n), '登记在案的册不见了：' + n);
    }
});

test('v3491 A2. *** 逐册：stateOf 的投影出口必须在首次裸读之前', () => {
    const { problems, verdicts } = judgeDir(ROOT);
    assert.deepEqual(problems, [], '以下册的投影口次序不对：\n' + problems.join('\n'));
    assert.equal(verdicts.filter((v) => v.ok).length, verdicts.length);
});

test('v3491 B1. *** 真源码破坏对照：删掉投影行后同一判定必须翻红（判据真读盘）', () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'v3491-'));
    try {
        const { pages } = judgeDir(ROOT);
        for (const n of pages) {
            const src = fs.readFileSync(path.join(ROOT, n), 'utf8');
            /* 逐册各拆一次：证明「红」不是只对某一册成立。 */
            const broken = src.replace(GUARD_LINE, '/* removed by v3491 */');
            assert.notEqual(broken, src, '破坏锚点没匹配上：' + n + '（锚点形状变了，先修本档）');
            fs.writeFileSync(path.join(tmp, n), broken);
        }
        const after = judgeDir(tmp);
        assert.equal(after.problems.length, after.pages.length,
            '破坏后应当每册都红，实际只有 ' + after.problems.length + '/' + after.pages.length);
        for (const p of after.problems) assert.ok(p.includes('没有投影出口'), '红的成因不对：' + p);
    } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
    }
});

test('v3491 C1. ** 自防护：锚点字面量在本档只声明一次（判据不许被改松）', () => {
    const self = fs.readFileSync(fileURLToPath(import.meta.url), 'utf8');
    const hits = self.split(GUARD).length - 1;
    assert.equal(hits, 1, '锚点字面量在本档出现 ' + hits + ' 次：多出来的那处会把判定改松');
});
