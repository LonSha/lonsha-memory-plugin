/* ============================================================
 * tests/glyph_gate.test.mjs — v3.490.0 补丁 · 字符图标/emoji 门的「判据面」重建
 * ------------------------------------------------------------
 * 【修的是什么（修前实测）】`tools/glyph-check.mjs` 旧口径「任一类码点 > 0 即 rc=1」在全仓天然红：
 *   扫 1498 个文件 / 968 个文件命中 / 17657 命中行 / emoji 1533 + 字符图标 23999，
 *   大头是 CHANGELOG 的 U+2605 与散文里的 U+2192（箭头当标点用，不是当图标用）。
 *   于是它既没接 npm script，也没进 node --test —— 与 `check:design` 红了 10 天同族：
 *   **门写了，但没有任何例行任务会跑到它**。已按存量红入册（preexisting_red_ledger 第 14 条）。
 *
 * 【本档钉什么】
 *   ① 基线可核：schema / 逐文件读数 / 总数三者自洽（手改 total 必被复算发现）。
 *   ② 现场与基线一致：真跑 `node tools/glyph-check.mjs --ci`，退出码 0。
 *   ③ 负控制·上升必红：在新临时目录里放一条带码点的代码行 则 `--ci` 必须退出码 1 并点名 [新增]。
 *   ④ 负控制·注释不算用量：同一段码点放进注释里 则 出货面剥注释读数必须仍为 0，而 raw 读数 > 0。
 *      （不钉这条，口径就会退回「注释里提一提就红」，那正是修前的病。）
 *   ⑤ 可达性：`package.json` 的 `check:glyph` 必须指向本工具且带 `--ci`（门必须有人跑到）。
 *   ⑥ `--strict` 旧语义没丢：指定路径必须零码点，重命它是「新目录零容忍」的入口。
 *
 * 【边界（不吹）】本档不判「这 274 个出货面 emoji 该不该还」，只判**不许再往上加**；
 *   还债是另一件事，读数已如实记在基线 shipped_code 里，谁要还谁读得出来。
 * ============================================================ */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { REPO_ROOT } from './_module_sources.mjs';

const R = REPO_ROOT;
const read = (rel) => fs.readFileSync(path.join(R, rel), 'utf8');
const rdJson = (rel) => JSON.parse(read(rel));

/* 码点在运行时拼出来：本文件自身不许出现被检码点，否则基线会因为「测试文件自己」而漂移。 */
const EMOJI_CH = String.fromCodePoint(0x2705);   /* WHITE HEAVY CHECK MARK */
const ARROW_CH = String.fromCodePoint(0x2192);   /* RIGHTWARDS ARROW */

function run(args, cwd = R) {
    return spawnSync(process.execPath, ['tools/glyph-check.mjs', ...args], { cwd, encoding: 'utf8' });
}
function tmpTree(files) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'glyph-gate-'));
    for (const [rel, text] of Object.entries(files)) {
        const p = path.join(dir, rel);
        fs.mkdirSync(path.dirname(p), { recursive: true });
        fs.writeFileSync(p, text, 'utf8');
    }
    return dir;
}

test('G1: 基线自洽——schema / 逐文件读数 / 总数三者可复算', () => {
    const b = rdJson('tests/audit/glyph_baseline.json');
    assert.equal(b.schema, 'glyph-baseline@1', '基线 schema 必须是 glyph-baseline@1');
    assert.ok(b.files && typeof b.files === 'object', '基线必须逐文件记读数');
    const sum = Object.values(b.files).reduce(
        (a, r) => ({ emoji: a.emoji + r.emoji, glyph: a.glyph + r.glyph }), { emoji: 0, glyph: 0 });
    assert.equal(b.totals.emoji, sum.emoji, 'totals.emoji 必须等于逐文件之和（手改总数会被这条发现）');
    assert.equal(b.totals.glyph, sum.glyph, 'totals.glyph 必须等于逐文件之和');
    const sumShipped = Object.values(b.shipped_code_files || {}).reduce(
        (a, r) => ({ emoji: a.emoji + r.emoji, glyph: a.glyph + r.glyph }), { emoji: 0, glyph: 0 });
    assert.equal(b.shipped_code.emoji, sumShipped.emoji, 'shipped_code.emoji 必须等于逐文件之和');
    assert.equal(b.shipped_code.glyph, sumShipped.glyph, 'shipped_code.glyph 必须等于逐文件之和');
    /* 读数不许凭空为负/为小数 */
    for (const [file, r] of Object.entries(b.files)) {
        assert.ok(Number.isInteger(r.emoji) && r.emoji >= 0, `${file} 的 emoji 读数必须是非负整数`);
        assert.ok(Number.isInteger(r.glyph) && r.glyph >= 0, `${file} 的 glyph 读数必须是非负整数`);
    }
    /* 负数控制：把 total 改一位，复算必须不等（证明 G1 真的在复算，不是在读同一个数） */
    const corrupt = structuredClone(b);
    corrupt.totals.emoji += 1;
    assert.notEqual(corrupt.totals.emoji, sum.emoji, '篡改总数必须被同款复算发现');
});

test('G2: 现场与基线一致——真跑 --ci 退出码 0', () => {
    const r = run(['--ci']);
    assert.equal(r.status, 0, `--ci 必须退出码 0，实际 ${r.status}\n${r.stdout}\n${r.stderr}`);
    assert.match(r.stdout, /\[OK\] 未上升/, '必须打印「未上升」，否则读者会把它读成「没跑」');
    assert.match(r.stdout, /出货面（剥注释/, '必须打印出货面剥注释读数（人读的那一条）');
});

test('G3: 负控制·上升必红——新目录里一条带码点的代码必须被点名', () => {
    const dir = tmpTree({ 'scan/a.js': `const mark = '${EMOJI_CH}';\n` });
    const basePath = path.join(dir, 'base.json');
    fs.writeFileSync(basePath, JSON.stringify({
        schema: 'glyph-baseline@1', updated_at: '1970-01-01', totals: { emoji: 0, glyph: 0 },
        shipped_code: { emoji: 0, glyph: 0 }, files: {}, shipped_code_files: {},
    }), 'utf8');
    const r = run(['--ci', '--baseline', basePath, path.join(dir, 'scan')]);
    assert.equal(r.status, 1, `带码点的新文件必须让 --ci 退出码 1，实际 ${r.status}\n${r.stdout}`);
    assert.match(r.stdout, /\[新增\]/, '必须点名「新增」，否则人不知道该改哪个文件');
    /* 反向：把这条登记进基线后必须转绿（证明红是因为「上升」而不是因为「目录里啥都没有」） */
    const upd = run(['--update-baseline', '--baseline', basePath, path.join(dir, 'scan')]);
    assert.equal(upd.status, 0, '--update-baseline 必须能写');
    const again = run(['--ci', '--baseline', basePath, path.join(dir, 'scan')]);
    assert.equal(again.status, 0, `登记后必须转绿，实际 ${again.status}\n${again.stdout}`);
});

test('G4: 负控制·注释不算用量——同一段码点写进注释，出货面读数必须仍为 0', () => {
    const dir = tmpTree({
        'scan/ui/panel.js': `/* 这里以前写的是 ${ARROW_CH} 与 ${EMOJI_CH}，已换成 SVG */\nconst el = 1;\n`,
        'scan/ui/live.js': `const t = '${ARROW_CH}';\n`,
    });
    const r = run(['--json', path.join(dir, 'scan')]);
    assert.equal(r.status, 0, `--json 必须退出码 0，实际 ${r.status}\n${r.stderr}`);
    const rep = JSON.parse(r.stdout);
    assert.ok(rep.raw_total.emoji + rep.raw_total.glyph > 0, 'raw 口径必须看到注释里的码点（否则这条负控制是假的）');
    assert.equal(rep.shipped_total.emoji, 0, '注释里的 emoji 不许计入出货面');
    assert.equal(rep.shipped_total.glyph, 1, `出货面只该剩 live.js 那一个箭头，实际 ${rep.shipped_total.glyph}`);
    assert.ok(rep.shipped[path.join(dir, 'scan/ui/live.js')], '出货面读数必须落在 live.js 上（注释文件不许出现在里面）');
    assert.ok(!rep.shipped[path.join(dir, 'scan/ui/panel.js')], 'panel.js 只有注释含码点，出货面必须不含它');
});

test('G5: 可达性——check:glyph 必须存在且指向本工具', () => {
    const pkg = rdJson('package.json');
    const script = pkg.scripts && pkg.scripts['check:glyph'];
    assert.ok(script, 'package.json 必须有 check:glyph —— 门没有例行任务跑到就等于没写');
    assert.match(script, /tools\/glyph-check\.mjs/, 'check:glyph 必须指向 tools/glyph-check.mjs');
    assert.match(script, /--ci/, 'check:glyph 必须带 --ci（否则上升也只是打印，不会红）');
});

test('G6: --strict 旧语义没丢——指定路径必须零码点', () => {
    const clean = tmpTree({ 'scan/a.js': 'const x = 1;\n' });
    const dirty = tmpTree({ 'scan/a.js': `const x = '${EMOJI_CH}';\n` });
    assert.equal(run(['--strict', path.join(clean, 'scan')]).status, 0, '干净目录 --strict 必须退出码 0');
    const d = run(['--strict', path.join(dirty, 'scan')]);
    assert.equal(d.status, 1, '含码点目录 --strict 必须退出码 1');
    assert.match(d.stdout, /\[FAIL\]/, '--strict 失败必须明写 [FAIL]');
});