/**
 * [P1-14] 深档案面板的空态文案治理门
 *
 * 为什么要有这道门：本仓反复记过同一种病 —— 「真的没有」「还没抽到」「判不了」「模块缺席」
 * 四种情形被写成同一句「暂无数据」。玩家读不出差别，就会把「抽不到」当成「没有」，
 * 把「模块没装」当成「这故事没内容」。
 *
 * 口径（三段，各自独立可失败）：
 *   A 禁用同形词 —— 分支内出现 暂无 / 无数据 / N/A / 空列表 / 未找到 / 没有数据 即红；
 *     这类词把四档压成一档，是本门唯一无条件禁止的东西。
 *   B 四档正向覆盖 —— 四档各自的用词必须在分支里真的出现过至少一次。
 *     只禁同形词是不够的：全都删干净也能「通过」，那是把空态治理成哑巴。
 *   C 省略必须自证 —— 凡是写着「另有 N …」的提示，同一句必须说清「为什么只给这么多」。
 *     这里的「为什么」有两种，各有各的诚实说法：
 *       C1 显示上限（本页只列前 N）-> 必须说「上限 / 没显示 / 导出可看全量」；
 *       C2 权限遮蔽（按秘密账本只报条数）-> 必须说「只报条数 / 不报内容」。
 *     两种都不许混成一句「更多内容请查看」。
 *
 * 为什么不做「每条 ls-hint 必须带诚实标记」：分支里的 ls-hint 有一半是行内小标签
 * （「共 3 条」「（别名：x）」），它们不是空态文案。逐条强制诚实标记只会逼着文案
 * 长出假话，所以本条不采用 —— 这是个被否掉的口径，写在这里防止以后有人再提。
 *
 * 假通过防线：词表自检 + 命中条数下限。正则或切片一旦失效（拿不到东西），
 * 门自己红，而不是安静地全绿。
 *
 * 退出码：0=卫生 / 1=真缺陷 / 2=结构漂移（输入面不在场或读不到 ⇒ 本门不具证明力，绝不返回 0）。
 * 用法：node tests/audit/scan_dossier_empty_copy.mjs [--json]
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');

export const BANNED = ['暂无', '无数据', 'N/A', '空列表', '未找到', '没有数据'];

export const FOUR_TIERS = [
    { key: 'absent', name: '真的没有', words: ['真的没有', '不是「没有', '不是「空'] },
    { key: 'unpicked', name: '还没抽到', words: ['还没', '没写', '没抽到'] },
    { key: 'unjudged', name: '判不了', words: ['判不了', '不可知'] },
    { key: 'missing', name: '模块缺席', words: ['没装', '不支持', '模块'] }
];

const MIN_HINTS = 20;
const MIN_OMIT_LINES = 4;
// 上限类「另有」至少 3 条：这是 P1-12 的承诺（变更史 20 / 命中 40 / 缺口 40）。
// 少一条就说明某处截断没登记，而不是「这页刚好没省略」。
const MIN_CAP_OMITS = 3;

/** 从 settings-ui.js 源码里切出 dossier 视图分支（起止锚各恰一处，失配即抛）。 */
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

/**
 * 词表自检：拿合成串验证匹配函数本身是活的。
 * 这一条不测产品，测的是这道门自己 —— 词表被改坏 / 正则失效时这里先红。
 */
export function selftest() {
    const fails = [];
    const banned = (t) => BANNED.some((w) => t.includes(w));
    if (!banned('暂无数据')) fails.push('禁用词表失效：合成串「暂无数据」没被拦住');
    if (!banned('N/A')) fails.push('禁用词表失效：合成串「N/A」没被拦住');
    if (banned('真的没有 —— 这是一个空档')) fails.push('禁用词表误伤：诚实文案被判成禁用词');
    const fake = '真的没有 / 还没抽到 / 判不了 / 模块没装';
    for (const t of FOUR_TIERS) {
        if (!t.words.some((w) => fake.includes(w))) fails.push('档位词表失效：' + t.name);
    }
    return fails;
}

export function scan(ui) {
    const seg = sliceDossier(ui);
    const st = selftest();

    // A 禁用同形词
    const bannedHits = BANNED.filter((w) => seg.includes(w));

    // B 四档覆盖
    const tierHits = {};
    const tierMiss = [];
    for (const t of FOUR_TIERS) {
        const n = t.words.reduce((s, w) => s + (seg.split(w).length - 1), 0);
        tierHits[t.key] = n;
        if (n === 0) tierMiss.push(t.name);
    }

    // C 省略必须自证
    // 注意：文案是跨行拼接的（'另有 ' + esc(...) 换行后接 ' 处没显示…'），
    // 所以按物理行判会全部误报。这里从「另有」行起累积到该语句结束（最多 4 行）。
    const lines = seg.split('\n');
    const omitLines = [];
    const omitUnsigned = [];
    let omitCap = 0;
    let omitSecret = 0;
    for (let i = 0; i < lines.length; i++) {
        if (!lines[i].includes('另有')) continue;
        let chunk = '';
        for (let j = i; j < Math.min(i + 4, lines.length); j++) {
            chunk += lines[j];
            if (chunk.includes('</div>')) break;
        }
        omitLines.push(chunk.replace(/\s+/g, ' ').trim().slice(0, 160));
        const isCap = /上限|没显示|导出/.test(chunk);
        const isSecret = /只报条数|不报内容/.test(chunk);
        if (isCap) omitCap++;
        else if (isSecret) omitSecret++;
        else omitUnsigned.push(chunk.replace(/\s+/g, ' ').trim().slice(0, 200));
    }

    const hintCount = (seg.match(/ls-hint/g) || []).length;

    const fails = [];
    if (st.length) fails.push(...st);
    if (bannedHits.length) fails.push('禁用同形词：' + bannedHits.join(' / '));
    if (tierMiss.length) fails.push('四档有档位从未出现：' + tierMiss.join(' / '));
    if (omitUnsigned.length) fails.push('「另有」提示没说清为什么只给这么多：' + omitUnsigned.length + ' 处');
    if (omitCap < MIN_CAP_OMITS) fails.push('上限类「另有」少于 ' + MIN_CAP_OMITS + ' 条（' + omitCap + '），某处截断可能没登记');
    if (omitLines.length < MIN_OMIT_LINES) fails.push('「另有」提示过少（' + omitLines.length + ' < ' + MIN_OMIT_LINES + '），正则或切片可能失效');
    if (hintCount < MIN_HINTS) fails.push('ls-hint 过少（' + hintCount + ' < ' + MIN_HINTS + '），切片可能失效');

    return {
        ok: fails.length === 0,
        hintCount,
        bannedHits,
        tierHits,
        tierMiss,
        omitCount: omitLines.length,
        omitCap,
        omitSecret,
        omitUnsigned,
        omitLines,
        failures: fails
    };
}

const isMain = process.argv[1] && process.argv[1].endsWith('scan_dossier_empty_copy.mjs');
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
        console.log('[dossier-empty-copy] ls-hint ' + r.hintCount
            + ' | 禁用同形词 ' + r.bannedHits.length
            + ' | 另有行 ' + r.omitCount + '（上限 ' + r.omitCap + ' / 权限 ' + r.omitSecret + '）'
            + ' | 四档 ' + FOUR_TIERS.map((t) => t.name + ':' + r.tierHits[t.key]).join(' '));
        for (const x of r.bannedHits) console.log('  x 禁用词：' + x);
        for (const x of r.omitUnsigned) console.log('  x 「另有」未说清上限：' + x);
        for (const x of r.failures) console.log('  x ' + x);
        console.log(r.ok
            ? '[dossier-empty-copy] 通过：四档不同形，每条省略都自证是显示上限'
            : '[dossier-empty-copy] 未通过');
    }
    if (!r.ok) process.exitCode = 1;
}