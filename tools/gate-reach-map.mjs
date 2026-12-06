#!/usr/bin/env node
/* ============================================================
 * tools/gate-reach-map.mjs — 「门到得了吗」可达性总表（零依赖，Node 18+）
 * ------------------------------------------------------------
 * 为什么需要它：本仓反复出现过同一类缺陷 —— **门写了，但到不了**：
 *   · 2026-12-04 实测 ①：`npm run check:design`（tools/design-debt-check.mjs）红了至少 10 天没人发现，
 *     因为 `--ci` 棘轮判定既不在 `node --test` 里、也不在 `npm run check` 里；
 *   · ②：浏览器账本的 `curVer===expires_at` 判定写在门里，但没有任何例行任务会走到那个分支；
 *   · ③：ruby-phone 侧 `upstream-face` 的 `--upstream` 最强档写了却从没人跑过。
 * 这三条都是「每次都靠人想起来」的形态。人会忘，所以把「谁在跑谁」变成一张可机械复算的表。
 *
 * 判法（本表的全部定义，别处不要另立口径）：
 *   对 tools/ 下每个 .mjs/.py 逐一在仓库里搜它的**文件名**（大小写敏感子串），然后按第一命中分类：
 *     REACHABLE_BY_TEST —— 至少一个 tests/ 下的文件提到它（即 `node tests/run.mjs` 会跑到）；
 *     REACHABLE_BY_NPM  —— package.json 的某个 script 提到它；
 *     ONLY_DOC          —— 只有 .md 提到（文档写了，机器不跑）；
 *     ONLY_CODE_OTHER   —— 只有非测试非文档代码提到；
 *     NO_REF            —— 全仓无人提（除了它自己）。
 *   后三类里，凡是**按设计就该一次性**的（bump_/rebind_/patch_/remeasure_/_ 前缀的迁移与补丁脚本）
 *   或已在 `allow` 表里写明原因的，视为已解释；其余一律算**孤儿**，`--check` 退出码 1。
 *
 * 用法：
 *   node tools/gate-reach-map.mjs             # 打印总表
 *   node tools/gate-reach-map.mjs --write     # 重写 tests/audit/gate_reach_map.json
 *   node tools/gate-reach-map.mjs --check     # 与盘上 JSON 对账；有未解释孤儿或读数漂移则退出码 1
 * ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import { stripComments } from '../tests/_audit_lib.mjs';

const ROOT = process.cwd();
const OUT = 'tests/audit/gate_reach_map.json';
const EXT = new Set(['.mjs', '.js', '.py', '.json', '.md', '.sh', '.yml', '.yaml']);
const SKIP_DIR = new Set(['node_modules', '.git', '.cache', 'data', '.versions', '.metadata']);

/* 一次性脚本的命名约定：这些文件天生不接例行任务，逐个写理由反而噪音。
 * 新增此类脚本请沿用前缀，否则会被 --check 当孤儿拦下（这正是本表想要的效果）。 */
const ONE_OFF_PREFIX = /^(_?bump|_?rebind|_?patch|_?remeasure)/;

/* 显式豁免表：每条必须写清「为什么不接例行任务」与「谁来盯它」。
 * 这里不许写「以后再说」——没有盯法的条目等于把门扔进黑洞。 */
const ALLOW = [
  /* 2026-12-06：抬版仪式工具。它取代了 v3485 / v3487 / v3488 三份逐行同构的一次性重绑脚本
   *   （副本一多，其中一份被改过就没人看得出来，而这里算的是行数上界）。
   *   为什么不接例行任务：它要人给 --version/--prev/--reason，且会改写宿主行数台账与上限。
   *   进 CI = 让机器替人签「这次接线没涨体量」——那正是本条要拦住的形态。
   *   谁来盯：每版抬版由人手工跑，跑完 rebuilds/history 留账；台账本身另有 scan_host_baseline 把关。 */
  {
    file: 'host_baseline_ritual.mjs',
    kind: 'ritual_manual_only',
    why: '抬版仪式工具：人工带 --version/--prev/--reason 触发，按探针读数重绑宿主基线并留账；' +
         '会改宿主行数台账与上界，故不进 CI，由每版人工触发 + scan_host_baseline 复核。',
  },
  /* 2026-12-04：glyph-check.mjs 已从本表移除 —— 它的判据面重建为棘轮并接进 npm script `check:glyph`，
   *   有例行任务跑到的门不需要豁免。改动前的条目（kind: red_unwired_ledgered，理由「按现口径天然红」）
   *   连同样本红台账第 14 条一起关闭，历史留在 tests/audit/preexisting_red_ledger.json 里。 */
  {
    file: 'full_engine_audit.py',
    kind: 'one_off_dead_path',
    why: '一次性盘点脚本，root 硬编码 /home/user/lonsha-memory-plugin（工作区早已改名 -fresh），跑不起来；' +
         '其结论已被后续 gen_module_consumption_ledger.mjs 取代。保留仅为历史。',
  },
  {
    file: 'analyze_ledger.mjs',
    kind: 'one_off_analysis',
    why: '人工排查用的台账分析器：只把 manifest.extra_js 与仓内实际消费情况打成人读的表，' +
         '没有红/绿语义，也没有退出码语义，因此不需要接进例行任务。',
  },
  {
    file: 'fix-empty-catch.mjs',
    kind: 'one_off_fix',
    why: '一次性改写器，当时批量补 catch 体的注释；再跑一次会重复改写。',
  },
  {
    file: 'audit-wiring.mjs',
    kind: 'diagnostic_manual',
    why: '人工诊断器（A1 死全局 / A2 死槽位 / A3 槽位错位 / A4 未登记 extra_js / A5 清单冗余 / A6 状态谎报 / A7 空订阅）。' +
         '2026-12-04 实测：A1/A2/A3/A5/A6/A7 全 0，A4=12（全是 bench/dev 模块，按设计不装），--strict 只对 A5 退出 1。' +
         '结论：它现在是绿的，但没有例行任务会跑它 —— 若哪天 A5 真出问题，同样是「红了没人知道」的形态。暂列人工按需。',
  },
  {
    file: 'bench-recall-v24.mjs',
    kind: 'manual_benchmark',
    why: '召回性能基准，复跑命令写在 docs/planning/2026-11-18-recall-perf-v24.md（人工按需跑，不进例行任务：机器不同读数不可比）。',
  },
  {
    file: 'strip-emoji.mjs',
    kind: 'one_off_fix',
    why: '一次性清理器，用正则剥 emoji；与 glyph-check 同源但只改不判。',
  },
];

function walk(dir, out) {
  for (const name of fs.readdirSync(dir)) {
    if (SKIP_DIR.has(name)) continue;
    const p = path.join(dir, name);
    let st;
    try { st = fs.statSync(p); } catch { continue; }
    if (st.isDirectory()) walk(p, out);
    else if (EXT.has(path.extname(name).toLowerCase())) out.push(p);
  }
  return out;
}

const tools = fs.readdirSync(path.join(ROOT, 'tools'))
  .filter((n) => n.endsWith('.mjs') || n.endsWith('.py'))
  .sort();

const refs = new Map(tools.map((t) => [t, []]));
const files = walk(ROOT, []);
for (const abs of files) {
  const rel = path.relative(ROOT, abs);
  /* 自指陷阱（同 registry-audit 的 R3b 形态）：本表自己写着全部工具文件名，
   * 一旦被扫进来，每个工具都会被读成 REACHABLE_BY_TEST —— 那是伪证，不是证据。 */
  if (rel === OUT) continue;
  const base = path.basename(abs);
  if (refs.has(base)) continue;            // 自己不算引用
  let txt;
  try { txt = fs.readFileSync(abs, 'utf8'); } catch { continue; }
  if (!txt) continue;
  /* 「被测试跑到」只能由**可执行**文件造成：tests/audit/*.json 这类台账里的点名是数据，不是接线。
   * 不区分这一步，台账（它按定义会写出每个门禁的文件名）就会把全仓门禁读成「已被测试覆盖」。 */
  const isTest = rel.startsWith('tests/') && /\.(mjs|js|cjs)$/.test(rel);
  /* 测试里的「提到」分两种，只认后者：
   *   ① 注释里写「本文件由 tools/x.mjs 生成」——这不是接线，是备注（很多生成器就是被这类
   *      备注顶成了「已被测试覆盖」，实际上没人跑它）；
   *   ② 剥掉注释后仍出现在代码/字符串里 —— 说明至少有人把它拼进命令或路径。
   * 判②用 tests/_audit_lib.mjs 的 stripComments（与 analyze_ledger 同一套剥注释口径）。 */
  const scanned = isTest ? stripComments(txt) : txt;
  for (const t of tools) {
    if (!scanned.includes(t)) continue;
    refs.get(t).push(path.relative(ROOT, abs));
  }
}

/* 版本专用取证探针：这些脚本的价值在于「当时在真宿主/真模型现场取一组读数」，读数已经
 *   固化进 tests/audit/*.json 与对应 v33xx 测试的期望值里。它们不是门（没有红/绿语义），
 *   也不该进例行任务（重跑需要有现场）。列在这里是为了让总表把它们与「被遗忘的门」区分开。 */
for (const f of ['v3323_probe.py', 'v3324_host_probe.mjs', 'v3324_probe.mjs', 'v3325_probe.mjs', 'v3326_probe.mjs']) {
  ALLOW.push({
    file: f,
    kind: 'one_off_probe',
    why: '版本专用取证探针：期望值已固化进 tests/audit/*.json 与 v33xx 测试，探针本身只在当时现场跑一次，' +
         '没有红/绿语义，不进例行任务。保留是为了让「这条期望值当初怎么来的」可复算。',
  });
}
const allowByFile = new Map(ALLOW.map((a) => [a.file, a]));
const rows = [];
const orphans = [];
for (const t of tools) {
  const r = refs.get(t);
  /* 与收集面的 isTest **同口径**：可执行文件才算「跑到」；tests/audit/*.json 是读数台账，
   *   它按定义会写出每个门禁的文件名 —— 把它算成接线，等于让台账替门禁作伪证。 */
  const tests = r.filter((p) => p.startsWith('tests/') && /\.(mjs|js|cjs)$/.test(p));
  const pkg = r.filter((p) => p === 'package.json');
  const docs = r.filter((p) => p.endsWith('.md'));
  const other = r.filter((p) => !tests.includes(p) && !pkg.includes(p) && !docs.includes(p));
  let cls;
  if (tests.length) cls = 'REACHABLE_BY_TEST';
  else if (pkg.length) cls = 'REACHABLE_BY_NPM';
  else if (docs.length) cls = 'ONLY_DOC';
  else if (other.length) cls = 'ONLY_CODE_OTHER';
  else cls = 'NO_REF';
  const allow = allowByFile.get(t) || null;
  const oneOff = ONE_OFF_PREFIX.test(t);
  const explained = cls === 'REACHABLE_BY_TEST' || cls === 'REACHABLE_BY_NPM' || !!allow || oneOff;
  if (!explained) orphans.push(t);
  rows.push({
    file: t,
    class: cls,
    explained_by: cls === 'REACHABLE_BY_TEST' ? 'test' : cls === 'REACHABLE_BY_NPM' ? 'npm-script'
      : allow ? 'allow-list' : oneOff ? 'one-off-prefix' : 'UNEXPLAINED',
    why: allow ? allow.why : oneOff ? '一次性迁移/补丁脚本（命名约定前缀）' : undefined,
    refs: { tests: tests.slice(0, 5), npm: pkg.length, docs: docs.slice(0, 3), other: other.slice(0, 3) },
  });
}

const summary = {};
for (const r of rows) summary[r.class] = (summary[r.class] || 0) + 1;

const map = {
  _note: '工具可达性总表：这里的每一行都在回答「谁会跑到它」。UNEXPLAINED 为 0 才算没有新的「门写了但到不了」。',
  generated_by: 'tools/gate-reach-map.mjs',
  tools_total: tools.length,
  summary,
  allow: ALLOW,
  unexplained: orphans,
  rows,
};

const args = process.argv.slice(2);
if (args.includes('--json')) {
  console.log(JSON.stringify(map, null, 2));
} else if (args.includes('--write')) {
  fs.writeFileSync(OUT, JSON.stringify(map, null, 2) + '\n');
  console.log('[gate-reach-map] 写入 ' + OUT + '（' + tools.length + ' 个工具，未解释 ' + orphans.length + ' 个）');
} else if (args.includes('--check')) {
  if (!fs.existsSync(OUT)) { console.error('[gate-reach-map] 缺少 ' + OUT + '，先跑 --write'); process.exit(1); }
  const disk = JSON.parse(fs.readFileSync(OUT, 'utf8'));
  if (JSON.stringify(disk.rows) !== JSON.stringify(rows)) {
    const diskMap = new Map(disk.rows.map((r) => [r.file, r]));
    const drift = rows.filter((r) => JSON.stringify(diskMap.get(r.file)) !== JSON.stringify(r))
      .map((r) => r.file + ' => ' + r.class + '/' + r.explained_by);
    const gone = disk.rows.filter((r) => !rows.some((x) => x.file === r.file)).map((r) => r.file);
    console.error('[gate-reach-map] 盘上读数与现场不一致：' + [...drift, ...gone.map((g) => g + ' (已删除或改名)')].join('; '));
    process.exit(1);
  }
  if (orphans.length) {
    console.error('[gate-reach-map] 未解释孤儿 ' + orphans.length + ' 个：' + orphans.join(', ') +
      '（要么接进测试/npm script，要么在 ALLOW 里写清原因）');
    process.exit(1);
  }
  console.log('[gate-reach-map] [OK] ' + tools.length + ' 个工具全部可解释，未解释 0 个');
} else {
  for (const r of rows) {
    const c = (r.class + '                    ').slice(0, 19);
    const f = (r.file + '                                        ').slice(0, 40);
    console.log(c + ' ' + f + ' ' + (r.explained_by === 'UNEXPLAINED' ? '!! UNEXPLAINED' : r.explained_by));
  }
  console.log('---');
  console.log('合计 ' + tools.length + ' 个，未解释 ' + orphans.length + ' 个' + (orphans.length ? '：' + orphans.join(', ') : ''));
}

if (orphans.length && !args.includes('--write') && !args.includes('--json')) process.exitCode = 1;