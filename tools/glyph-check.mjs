#!/usr/bin/env node
/* ============================================================
 * tools/glyph-check.mjs — 字符图标 / emoji 门禁（零依赖，Node 18+）
 * ------------------------------------------------------------
 * 扫什么：给定根下 .js .mjs .cjs .css .html .htm .svg .md .json 的文本，统计两类码点：
 *   EMOJI  —— Extended_Pictographic（按 Unicode 15.1 的主要区段）、变体选择符 U+FE0F、零宽连接符 U+200D、
 *             键帽 U+20E3、区域指示符、标签字符；
 *   GLYPH  —— 常被拿来「当图标用」的符号区段：箭头 U+2190-21FF / U+2900-297F / U+2B00-2BFF、
 *             杂项技术 U+2300-23FF、几何图形 U+25A0-25FF、杂项符号 U+2600-26FF、装饰符号 U+2700-27BF、
 *             以及 U+3030 U+303D U+3297 U+3299 U+2122 U+2139 U+24C2。
 *
 * 2026-12-04 口径重建（判据面变更，owner 签字）：
 *   旧口径「任意码点 > 0 即 rc=1」在全仓天然红（实测 1500 文件 / 17657 命中行 / 26k 码点，
 *   大头是 CHANGELOG 的 U+2605 与散文里的 U+2192），因此它既没接进 npm run check、也没进
 *   node --test，只能手跑 —— 与 check:design 红了 10 天同族。改成**棘轮**：
 *
 *   1) 全仓逐文件读数冻结进 tests/audit/glyph_baseline.json；
 *      --ci 只在「某文件读数上升」或「出现带码点的新文件」时退出码 1；下降只提示下调基线。
 *   2) 另报一条**出货面剥注释读数**（index.js / ui/ / css/ 等非 tests|docs|tools 的 .js/.css/.html，
 *      先剥掉注释）：注释里写 U+2192 不算用量，这条才是「真的会渲染成图标」的口径。
 *   3) --strict 保留旧语义（指定路径必须零码点），给「新目录/新文件」用，也给负控制用。
 *
 * 用法：
 *   node tools/glyph-check.mjs                     # 报告 + 与基线对账（未上升即 rc=0）
 *   node tools/glyph-check.mjs --ci                # 同上，语义显式（npm run check:glyph 用它）
 *   node tools/glyph-check.mjs --update-baseline   # 把当前读数写回基线（人显式下调/上抬）
 *   node tools/glyph-check.mjs --strict [路径...]  # 旧口径：任一类码点 > 0 即 rc=1
 *   node tools/glyph-check.mjs --json              # 机器可读
 *   --baseline <path>：换一份基线（负控制/多树对账用）
 * 说明：正则全部用 \u 转义书写，本文件自身不含任何被检码点。
 * ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import { stripComments } from '../tests/_audit_lib.mjs';

const EXT = new Set(['.js', '.mjs', '.cjs', '.css', '.html', '.htm', '.svg', '.md', '.json']);
const JS_EXT = new Set(['.js', '.mjs', '.cjs']);
const SKIP_DIR = new Set(['node_modules', '.git', '.versions', '.metadata', '.cache', 'data']);
/* 瞬时探针不是被检面：有的判据会在仓根造 `.tmp_<name>_<ts>.js` 又删掉（v3227 同族），
 *   并行全量时它恰好存在 -> 读数凭空上升 -> 本门在「单跑必绿、全量偶红」的形态下误报。
 *   与 v3225 整仓镜像竞态的排除面同口径。 */
const SKIP_FILE_RE = /^\.tmp_/;
const DEFAULT_BASELINE = 'tests/audit/glyph_baseline.json';
const EMOJI = /[\u{1F000}-\u{1FAFF}\u{1F1E6}-\u{1F1FF}\u{E0020}-\u{E007F}\u{FE0F}\u{200D}\u{20E3}\u{2B50}\u{2B55}\u{231A}\u{231B}\u{23E9}-\u{23F3}\u{23F8}-\u{23FA}\u{25FD}\u{25FE}\u{2614}\u{2615}\u{2648}-\u{2653}\u{267F}\u{2693}\u{26A1}\u{26AA}\u{26AB}\u{26BD}\u{26BE}\u{26C4}\u{26C5}\u{26CE}\u{26D4}\u{26EA}\u{26F2}-\u{26F5}\u{26FA}\u{26FD}\u{2705}\u{270A}\u{270B}\u{2728}\u{274C}\u{274E}\u{2753}-\u{2755}\u{2757}\u{2795}-\u{2797}\u{27B0}\u{27BF}]/gu;
const GLYPH = /[\u{2190}-\u{21FF}\u{2300}-\u{23FF}\u{25A0}-\u{25FF}\u{2600}-\u{27BF}\u{2900}-\u{297F}\u{2B00}-\u{2BFF}\u{3030}\u{303D}\u{3297}\u{3299}\u{2122}\u{2139}\u{24C2}]/gu;

function* walk(p) {
    let st;
    try { st = fs.statSync(p); } catch { return; }
    if (st.isDirectory()) {
        for (const name of fs.readdirSync(p)) { if (!SKIP_DIR.has(name) && !SKIP_FILE_RE.test(name)) yield* walk(path.join(p, name)); }
    } else if (EXT.has(path.extname(p).toLowerCase())) {
        yield p;
    }
}

/** 一条文本里的两类码点计数（互相不重复算：emoji 已含的码点不再记 GLYPH）。 */
function count(text) {
    const e = text.match(EMOJI) || [];
    const g = (text.match(GLYPH) || []).filter((ch) => !e.includes(ch));
    return { emoji: e.length, glyph: g.length };
}

/** 剥注释：JS 用仓内同一把（tests/_audit_lib.mjs），CSS/HTML/SVG 用本地最小实现。
 *  为什么剥：注释里的箭头是散文，不是「当图标用」；不剥就会把「写了说明」当成「用了图标」。 */
function codeOnly(file, text) {
    const ext = path.extname(file).toLowerCase();
    if (JS_EXT.has(ext)) return stripComments(text);
    if (ext === '.css' || ext === '.html' || ext === '.htm' || ext === '.svg') {
        return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/<!--[\s\S]*?-->/g, '');
    }
    return text;
}

/** 出货面：会进包、会被渲染的东西。docs/tests/tools/.agents 与 .md/.json 一律不算。 */
function isShipped(file) {
    const f = file.replace(/^\.\//, '');
    if (/^(tests|docs|tools|\.agents|node_modules|\.versions|\.metadata)\//.test(f)) return false;
    if (/\.(md|json)$/i.test(f)) return false;
    return true;
}

function scanRoots(roots) {
    const perFile = {};      /* 全仓 raw 读数：棘轮的判据面 */
    const shipped = {};      /* 出货面剥注释读数：人读的那一条 */
    let files = 0;
    for (const root of roots) {
        for (const file of walk(root)) {
            files += 1;
            const text = fs.readFileSync(file, 'utf8');
            const raw = count(text);
            if (raw.emoji || raw.glyph) perFile[file] = raw;
            if (isShipped(file)) {
                const co = count(codeOnly(file, text));
                if (co.emoji || co.glyph) shipped[file] = co;
            }
        }
    }
    const sum = (m) => Object.values(m).reduce((a, b) => ({ emoji: a.emoji + b.emoji, glyph: a.glyph + b.glyph }), { emoji: 0, glyph: 0 });
    return { files, perFile, shipped, raw_total: sum(perFile), shipped_total: sum(shipped) };
}

const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const takeValue = (name) => {
    const i = argv.indexOf(name);
    let v = null;
    if (i >= 0) { v = argv[i + 1] || null; argv.splice(i, 2); }
    return v;
};
const baselinePath = takeValue('--baseline') || DEFAULT_BASELINE;
const asJson = flag('--json');
const asCi = flag('--ci');
const asStrict = flag('--strict');
const asUpdate = flag('--update-baseline');
const roots = argv.filter((a) => !a.startsWith('--'));
if (!roots.length) roots.push('.');

const report = scanRoots(roots);

/* ---------- --strict：旧语义，只用于「这块必须零码点」的子面 ---------- */
if (asStrict) {
    console.log(`[glyph-check --strict] 扫描 ${report.files} 个文件，emoji ${report.raw_total.emoji} · 字符图标 ${report.raw_total.glyph}`);
    for (const [file, r] of Object.entries(report.perFile).slice(0, 100)) console.log(`  ${file}  emoji=${r.emoji} glyph=${r.glyph}`);
    console.log(report.raw_total.emoji + report.raw_total.glyph === 0 ? '[OK] 零 emoji、零字符图标' : '[FAIL] 上面这些码点必须改用 shared/icons.js 的 SVG 图标');
    process.exit(report.raw_total.emoji + report.raw_total.glyph === 0 ? 0 : 1);
}

/* ---------- --update-baseline：把当前读数落盘 ---------- */
if (asUpdate) {
    const payload = {
        schema: 'glyph-baseline@1',
        note: '字符图标/emoji 棘轮基线。门（tools/glyph-check.mjs --ci）只在读数**上升**或**出现带码点的新文件**时退出码 1；'
            + '下降只打印提示，跑 --update-baseline 下调。files 是全仓 raw 读数（判据面），shipped_code 是出货面剥注释读数（人读）。'
            + '改判据面前请先读 tools/glyph-check.mjs 文件头的「口径重建」一段。',
        updated_at: new Date().toISOString().slice(0, 10),
        files_scanned: report.files,
        totals: report.raw_total,
        shipped_code: report.shipped_total,
        files: report.perFile,
        shipped_code_files: report.shipped,
    };
    fs.writeFileSync(baselinePath, JSON.stringify(payload, null, 2) + '\n', 'utf8');
    console.log(`[glyph-check] --update-baseline：已写入 ${baselinePath}`);
    console.log(`  全仓 raw：emoji ${report.raw_total.emoji} · 字符图标 ${report.raw_total.glyph}（${Object.keys(report.perFile).length} 个文件命中 / 扫 ${report.files} 个）`);
    console.log(`  出货面剥注释：emoji ${report.shipped_total.emoji} · 字符图标 ${report.shipped_total.glyph}（${Object.keys(report.shipped).length} 个文件命中）`);
    process.exit(0);
}

/* ---------- 默认 / --ci：与基线对账 ---------- */
let baseline = null;
if (fs.existsSync(baselinePath)) {
    try { baseline = JSON.parse(fs.readFileSync(baselinePath, 'utf8')); }
    catch (e) {
        console.error(`[glyph-check] 基线 ${baselinePath} 解析失败：${e.message}`);
        process.exit(2);
    }
}

if (asJson) {
    console.log(JSON.stringify({ ...report, baseline_found: !!baseline }, null, 2));
    process.exit(0);
}

console.log(`[glyph-check] 扫 ${report.files} 个文件；全仓 raw：emoji ${report.raw_total.emoji} · 字符图标 ${report.raw_total.glyph}（${Object.keys(report.perFile).length} 个文件命中）`);
console.log(`[glyph-check] 出货面（剥注释，真会被渲染的那面）：emoji ${report.shipped_total.emoji} · 字符图标 ${report.shipped_total.glyph}（${Object.keys(report.shipped).length} 个文件命中）`);

if (!baseline) {
    console.error(`[glyph-check] 找不到基线 ${baselinePath}；首次请跑 --update-baseline（须人工过目读数）`);
    process.exit(2);
}

const rises = [];
const news = [];
let drops = 0;
const baseFiles = baseline.files || {};
for (const [file, r] of Object.entries(report.perFile)) {
    const b = baseFiles[file];
    if (!b) { news.push({ file, r }); continue; }
    if (r.emoji > b.emoji || r.glyph > b.glyph) rises.push({ file, now: r, base: b });
    else if (r.emoji < b.emoji || r.glyph < b.glyph) drops += 1;
}
for (const file of Object.keys(baseFiles)) {
    const b = baseFiles[file];
    if ((b.emoji || b.glyph) && !report.perFile[file]) drops += 1;
}

const bad = rises.length + news.length;
for (const x of rises.slice(0, 20)) console.log(`  [上升] ${x.file}  emoji ${x.base.emoji}->${x.now.emoji} · 字符图标 ${x.base.glyph}->${x.now.glyph}`);
for (const x of news.slice(0, 20)) console.log(`  [新增] ${x.file}  emoji ${x.r.emoji} · 字符图标 ${x.r.glyph}（基线里没有这个文件）`);

if (bad) {
    console.log(`[FAIL] 读数上升 ${rises.length} 处、带码点的新文件 ${news.length} 个 —— 新增 UI 文案不许再用 emoji / 字符图标，请用 shared/icons.js 的 SVG；`
        + '确实是历史债要看清楚再跑 --update-baseline（那是人签字动作）');
    process.exit(asCi ? 1 : 0);
}
console.log(`[OK] 未上升（基线 ${baseline.updated_at}：emoji ${baseline.totals?.emoji} · 字符图标 ${baseline.totals?.glyph}）${drops ? `；另有 ${drops} 处下降，可跑 --update-baseline 下调棘轮` : ''}`);
process.exit(0);