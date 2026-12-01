#!/usr/bin/env node
/**
 * 统一测试聚合 runner
 *
 * 设计：为每个 *.test.mjs 派生独立子进程（node --test <file>），
 *   隔离各测试间的全局状态污染（global/window/ST mock），
 *   按可用并发度并行执行，失败可精确定位到单个文件。
 *
 * 用法：
 *   node tests/run.mjs [--audit] [--serial] [--jobs N] [--audit-jobs N] [pattern ...]
 *     --audit        跑完测试后追加执行 tests/audit/ 下的扫描脚本
 *     --serial       强制串行（等价 --jobs 1；审计段仍按 --audit-jobs）
 *     --jobs N       指定测试段并发子进程数（默认 CPU 核数-1，上限 8）
 *     --audit-jobs N 指定审计段并发度（默认 min(4, 测试段并发)）[v3.206.0]
 *     pattern        只跑文件名包含该 pattern 的测试（可多个，OR 语义）
 *
 * 退出码：全部通过 0；任一失败 1。
 * 环境变量：
 *   TEST_JOBS     同 --jobs（命令行优先）
 *   TEST_TIMEOUT  单文件超时毫秒（默认 300000）
 *   TEST_SUMMARY_JSON  机器读摘要落盘路径（汇总表的结构化形态）[v3.241.0]
 */
import { readdirSync, existsSync, mkdirSync, mkdtempSync, rmSync, statSync, writeFileSync, readFileSync as require$readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import os from 'node:os';

const HERE = dirname(fileURLToPath(import.meta.url)); // tests/
const REPO = dirname(HERE);                            // repo 根
const AUDIT_DIR = join(HERE, 'audit');

/* [v3.431.0] 临时根改落磁盘：本机 /tmp 是 tmpfs（占 RAM，上限 5.6G）。
 *   全量回归里 114 个测试/审计探针各自 mkdtemp 镜像树，一次全量实测累积
 *   4.3G · 3 万目录 · 12 万文件，把内存挤到 free 只剩 600MB；而清理只写在
 *   各自的 finally 里 —— 被杀 / 超时 / 阻断就永久留在 **RAM** 里，下一轮继续叠。
 *   修法：由 runner 统一决定临时根并写回 process.env.TMPDIR，子进程一律继承
 *   （runOne 用的是 env: process.env，故单改此处即覆盖全部 mkdtemp 调用点，
 *   不必逐文件改 114 处）。
 *   取值顺序：LONSHA_TEST_TMP → 仓库同级目录（磁盘）→ os.tmpdir()。
 *   路径一律按 REPO 推导，脚本里不出现任何绝对路径字面量
 *   （scan_cross_repo_binding 的 P1/P7 口径）。 */
function pickTmpBase() {
  const cands = [];
  if (process.env.LONSHA_TEST_TMP) cands.push(process.env.LONSHA_TEST_TMP);
  cands.push(join(dirname(REPO), '.lonsha-test-tmp'));
  cands.push(os.tmpdir());
  for (const base of cands) {
    try {
      mkdirSync(base, { recursive: true });
      const probe = mkdtempSync(join(base, 'probe-'));
      rmSync(probe, { recursive: true, force: true });
      return base;
    } catch { /* 试下一个候选 */ }
  }
  return os.tmpdir();
}

/* 每轮一个独立 run 根，收尾整棵删；顺手清掉历史崩溃遗留的 run 根。
 * 老化阈值取 6h：一轮全量约 5~8 分钟，并发跑同一仓库两轮也不会超过；
 * 而 kill -9（exit handler 不跑）留下的残留在下一轮就被收掉。 */
const STALE_RUN_MS = 6 * 60 * 60 * 1000;
function makeRunTmp() {
  const base = pickTmpBase();
  let reaped = 0;
  try {
    for (const d of readdirSync(base)) {
      if (!d.startsWith('lonsha-run-')) continue;
      const p = join(base, d);
      try {
        if (Date.now() - statSync(p).mtimeMs > STALE_RUN_MS) {
          rmSync(p, { recursive: true, force: true });
          reaped++;
        }
      } catch { /* 单个删不掉不阻断 */ }
    }
  } catch { /* base 读不到就不扫 */ }
  const dir = mkdtempSync(join(base, 'lonsha-run-'));
  process.env.TMPDIR = dir;
  process.env.TMP = dir;
  process.env.TEMP = dir;
  if (reaped) console.log(`[run] 已回收 ${reaped} 个历史遗留临时根（>6h）`);
  return dir;
}

// ---------- 参数解析 ----------
const args = process.argv.slice(2);
const OPT = { audit: false, jobs: 0, auditJobs: 0, patterns: [] };
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  if (a === '--audit') OPT.audit = true;
  else if (a === '--serial') OPT.jobs = 1;
  else if (a === '--jobs') OPT.jobs = parseInt(args[++i], 10) || 0;
  /* [v3.206.0] 审计段并发度独立于测试段：审计脚本内部还会自己 spawn 子进程
   *   （node --check / 镜像树子进程），与测试段同并发会撞沙箱进程上限（EAGAIN）。 */
  else if (a === '--audit-jobs') OPT.auditJobs = parseInt(args[++i], 10) || 0;
  else OPT.patterns.push(a);
}
if (!OPT.jobs) {
  const env = parseInt(process.env.TEST_JOBS || '', 10);
  OPT.jobs = Number.isFinite(env) && env > 0 ? env : Math.min(8, Math.max(2, os.cpus().length - 1));
}
/* [v3.354.0] 单文件超时默认 120000 → 300000：v3159（审计回退对等性）在 7 路并发下
 *   单文件实测 103s（[2d] 健康树一项占 92.6s），单跑也贴近 120s 上限；
 *   全量并发下内存压力推高耗时，120s 不再是安全余量（此前须以
 *   V3159_AUDIT_TIMEOUT=300000 V3159_AUDIT_JOBS=4 手工绕行）。
 *   抬默认不改环境变量覆写口（TEST_TIMEOUT 仍优先）。 */
/* ★ [v3.474.0 · L23 收口] 300000 → 420000（**第二次**抬，理由与判据同步更新）：
 *   v3.354.0 那次的根因是「并发余量」（v3159 单文件 103s，贴近 120s 上限）。本轮同因复现且更重：
 *   [2d] 要跑的 audit 脚本从 43 个涨到 **73 个**，v3159 单跑实测 **155s**；7 路并发 + 本机
 *   swap 压力（实测 swap 用至 7GB）下墙钟再翻约 2 倍 ⇒ 300s 被稳定打穿（两次全量均 TIMEOUT
 *   于 300037ms，且 [2d] 单跑 14/14 全绿）。这不是「用抬阈值掩盖超时」：被判的东西是好的，
 *   被打穿的只是这个看门狗本身的余量假设 —— 但**仍按下限处理**：只抬到够用（1.4×），
 *   并把 v3205 的「不得改大」守卫锚同步到新值（它自己的注释要求「再抬须改本条判据并留理由」）。 */
const TIMEOUT = parseInt(process.env.TEST_TIMEOUT || '', 10) || 420000;
/* [v3.206.0] 审计段并发度：默认 min(4, 测试段并发)。
 *   实测审计段串行占 --audit 总耗时 64%（39 脚本 47.5s / 总 74.1s），故并行有实收；
 *   但审计脚本里有 15 个会自建 mkdtemp 镜像树、若干会再 spawn 子进程，
 *   上限压到 4 是为了不与测试段抢同一批进程槽位（v3.205.0 的 EAGAIN 教训）。 */
if (!OPT.auditJobs) {
  const env = parseInt(process.env.AUDIT_JOBS || '', 10);
  OPT.auditJobs = Number.isFinite(env) && env > 0 ? env : Math.min(4, OPT.jobs);
}

// ---------- 收集测试 ----------
function collectTests() {
  if (!existsSync(HERE)) return [];
  return readdirSync(HERE)
    .filter(f => f.endsWith('.test.mjs'))
    .filter(f => OPT.patterns.length === 0 || OPT.patterns.some(p => f.includes(p)))
    .sort()
    .map(f => join(HERE, f));
}

// ---------- 单文件子进程执行 ----------
// useTestRunner=true  走 node --test（测试套件）；false 直接 node 执行（audit 扫描器）
/* [v3.205.0] T7 真根因：**孙进程泄漏**。
 *   node --test 默认 --test-isolation=process，会把每个用例放进自己的子进程；
 *   audit 扫描器也会派 `node --check` 子进程。原先超时只 `child.kill('SIGKILL')`——
 *   杀掉的是直接子进程，**孙进程被孤儿化**（PPID 变 1）继续吃 CPU。
 *   实测污染链：某轮偶发超时 → 残留 8~12 个孤儿 node → 后续每一轮都被抢 CPU →
 *   更多文件超时（实测 v3159 由 50s 劣化到 339s、v3181 由 1.3s 到 66s）→ 更多孤儿。
 *   即「并行偶发假红」是**自劣化正反馈**，不是随机的。
 *   修法：子进程放独立进程组（detached），超时与正常收尾都按 **进程组** 杀
 *   （kill(-pid)），从根上不产生孤儿。阈值一律不动 —— 阈值不是病根。 */
function killGroup(child) {
  try { process.kill(-child.pid, 'SIGKILL'); } catch { /* 组可能已不存在 */ }
  try { child.kill('SIGKILL'); } catch { /* 直接子进程兜底 */ }
}
function runOne(file, useTestRunner = true, attempt = 0) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    const argv = useTestRunner ? ['--test', file] : [file];
    let child;
    try {
      child = spawn(process.execPath, argv, {
        cwd: REPO,
        /* [v3.474.0 · L23 收口] 把**本层并发度**通报给子进程：本仓有若干档测试自己还会
         *   再派一层并发（如 v3159 的 [2d] 并发跑 audit 脚本）。子层不知道外层开多大，
         *   就只能默认满开，于是「外层 7 × 内层 4 = 28 进程抢 8 核」——CPU 密集脚本的
         *   墙钟被拉长数倍，兜底超时先到，健康树被记成红（实测 scan_break_kit_negctl：
         *   单跑 42.9s 全绿 / 嵌套下被 120s 超时杀掉）。阈值不是病根，**总并发**才是。
         *   `runOne` 每次只执行一个文件，故通报值恒为当前测试段并发度 OPT.jobs。 */
        env: { ...process.env, TEST_SUMMARY_JSON: undefined, LONSHA_TEST_JOBS: String(OPT.jobs) },
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: true, // 独立进程组：孙进程随组一起收，避免孤儿残留
      });
    } catch (e) {
      return resolve(retryOrFail(e, file, useTestRunner, attempt, t0));
    }
    let out = '', err = '', killed = false, truncated = false;
    /* [v3.206.0] 单进程输出上限：审计脚本偶有 FAIL 时会把整棵树打出来。
     *   这里只截**累积**（判据仍看退出码与已收内容），并在汇总里点名，
     *   避免「一个大输出把整轮内存吃光」这种与判据无关的失败形态。 */
    const MAX_OUT = 4 * 1024 * 1024;
    child.stdout.on('data', d => { if (out.length < MAX_OUT) out += d; else truncated = true; });
    child.stderr.on('data', d => { if (err.length < MAX_OUT) err += d; else truncated = true; });
    const timer = setTimeout(() => { killed = true; killGroup(child); }, TIMEOUT);
    child.on('close', (code) => {
      clearTimeout(timer);
      // 正常退出也可能留下未收尾的孙进程（父进程先于子进程结束）：一并收割
      killGroup(child);
      const ms = Date.now() - t0;
      resolve({ file, code: killed ? -1 : (code ?? 1), killed, ms, out, err, truncated });
    });
    child.on('error', (e) => {
      clearTimeout(timer);
      killGroup(child);
      /* [v3.205.0] T7 残余成因：**spawn 本身失败**（非判据失败）。
       *   实测（7 路真实并发、v3177 单跑 9 次）里的红是这样来的：
       *   断言 A3 报 `node:fs:441` —— 那是 execFileSync/spawn 连子进程都没起得来
       *   （EAGAIN「资源暂时不可用」，本沙箱还有 `fork: Function not implemented`
       *   同族），与「被测的门坏了」毫无关系。旧实现把它当 exit=1，于是整个文件
       *   被记成假红；而它恰恰**不是**计时阈值能解释的（A1 在同一轮是 ✓）。
       *   修法：只对**资源类**错误码重试（真缺陷会跨重试持续存在，判据不因此放宽；
       *   非资源类错误维持原行为）。退避 300ms 让进程槽位释放。 */
      const code = e && (e.code || e.errno);
      const RESOURCE = new Set(['EAGAIN', 'ENOMEM', 'EMFILE', 'ENFILE', 'EWOULDBLOCK']);
      if (RESOURCE.has(code) && attempt < 3) {
        setTimeout(() => resolve(runOne(file, useTestRunner, attempt + 1)), 300);
        return;
      }
      resolve({ file, code: 1, killed: false, ms: Date.now() - t0, out, err: String(e) });
    });
  });
}
/** spawn 抛异常（同步路径）时的同一策略：资源类错误重试，否则立即失败 */
function retryOrFail(e, file, useTestRunner, attempt, t0) {
  const code = e && (e.code || e.errno);
  const RESOURCE = new Set(['EAGAIN', 'ENOMEM', 'EMFILE', 'ENFILE', 'EWOULDBLOCK']);
  if (RESOURCE.has(code) && attempt < 3) {
    return new Promise((resolve) => setTimeout(
      () => resolve(runOne(file, useTestRunner, attempt + 1)), 300));
  }
  return { file, code: 1, killed: false, ms: Date.now() - t0, out: '', err: String(e) };
}

/* [v3.205.0] T7 验收基建：失败现场落盘。
 *   TODO T7 的验收协议写着「先把偶发定住（把该文件在负载下的实际报错落盘）」，
 *   但旧 runner 只在结尾打印一行文件名 —— 失败现场（哪个断言、耗时读多少）随
 *   进程消失，于是「偶发」记了三个月也定不住。
 *   TEST_FAIL_DUMP=<dir> 时把每个失败文件的完整 stdout/stderr 写成
 *   <dir>/<文件名>.log，供事后逐条对现场。默认关闭（不改变既有输出与退出码）。 */
function dumpFailure(r, name) {
  const dir = process.env.TEST_FAIL_DUMP;
  if (!dir) return;
  try {
    mkdirSync(dir, { recursive: true });
    const out = join(dir, name.replace(/[\\/]/g, '_') + '.log');
    writeFileSync(out, 'file: ' + r.file + '\n'
      + 'code: ' + r.code + ' | killed: ' + r.killed + ' | ms: ' + r.ms + '\n'
      + '===== stdout =====\n' + r.out + '\n===== stderr =====\n' + r.err + '\n');
    console.log('    ↳ 失败现场已落盘: ' + out);
  } catch (e) {
    console.log('    ↳ 失败现场落盘失败: ' + (e && e.message));
  }
}

/* [v3.205.0] T7 残余成因：**环境资源耗尽冒充判据失败**。
 *   实测（7 路真实并发下把 v3177 单跑 9 次）抓到失败现场：
 *     断言 A1 = ✓，而 A3 报 `node:fs:441` —— 那是被测文件**自己**用 execFileSync
 *     起子进程时没起得来（EAGAIN「资源暂时不可用」；本沙箱另有同族的
 *     `fork: Function not implemented`）。它和「被测的门坏了」毫无关系，
 *     也和 6000ms 计时阈值毫无关系（A1 在同一轮是 ✓）。
 *   旧 runner 只见 exit=1，于是整个文件被记成假红 —— 这正是 T7 记了三个月没定住的原因。
 *   修法：对**带环境资源耗尽指纹**的失败做有限重试（最多 3 次、递增退避），
 *     且**每次重试都打印出来**（绿不许来自被静默吞掉的重跑）。真缺陷会跨重试持续，
 *     判据不因此放宽；重试过的文件在汇总里单独点名。 */
const RESOURCE_SIG = /EAGAIN|EMFILE|ENFILE|ENOMEM|Resource temporarily unavailable|fork: Function not implemented|node:fs:\d+/;
const RETRY_MAX = 3;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function runWithRetry(file, useTestRunner) {
  const label = file.replace(REPO + '/', '');
  let r = await runOne(file, useTestRunner);
  if (r.code === 0 || r.killed) return r;
  if (!RESOURCE_SIG.test(r.out + '\n' + r.err)) return r;
  for (let i = 1; i <= RETRY_MAX; i++) {
    const sig = (r.out + '\n' + r.err).split('\n')
      .find((l) => RESOURCE_SIG.test(l)) || '(资源耗尽指纹)';
    console.log(`  ⟳ ${label} 疑似环境资源耗尽（非判据失败），第 ${i} 次重试：${sig.trim().slice(0, 110)}`);
    await sleep(500 * i);
    r = await runOne(file, useTestRunner);
    if (r.code === 0) { r.retried = i; r.envRetry = true; return r; }
    if (r.killed) return r;
  }
  return r;
}

// ---------- 并发池 ----------
async function pool(items, jobs, worker) {
  const results = new Array(items.length);
  let idx = 0;
  const lanes = Array.from({ length: Math.min(jobs, items.length) }, async () => {
    while (idx < items.length) {
      const i = idx++;
      results[i] = await worker(items[i]);
    }
  });
  await Promise.all(lanes);
  return results;
}

/* [v3.241.0] 失败归因抽取：只看退出码不够，要能一眼看到**第一条真错误行**。
 *   「门禁时只看汇总表」的前提是汇总表里带得动归因 —— 否则还是得逐条翻输出。
 *   这里的形态是「从子进程输出里挑第一条像错误的行」，**只用于摘要展示**，
 *   判据一律仍以退出码为准（摘要不参与判定，避免把「像错误的行」当成判据）。 */
const ERR_SIG = /AssertionError|Error:|SyntaxError|TypeError|ReferenceError|not ok|\[.*\] *失败|✗/;
/* TAP 形态的失败详情行 —— **必须先于下面的标题行判据**：
 *   [CI 实测缺陷] 旧实现只找 ERR_SIG 的首个命中，而 TAP 里那条是
 *   `not ok 1 - <用例名>`（旧 TAP 输出**不含断言原文**）。于是 Node 20/22 的 CI 上
 *   归因行只带得出用例名 → v3241 D1「表行须带第一条错误原文」必红；
 *   而本地 Node 24 是 spec 输出（`✖ <用例名>` 之后紧跟 AssertionError 行），
 *   恰好跳过标题行命中断言行 —— 同一个缺陷在本地是隐形的。
 *   两种报告器的「真错误行」不同形，抽取就必须对**报告器无关**。 */
const TAP_ERR = /^\s*error:\s*(?:'(.*)'|"(.*)"|(.*))$/;
function firstError(r) {
  const lines = ((r.err || '') + '\n' + (r.out || '')).split('\n')
    .map((l) => l.trim()).filter(Boolean);
  for (const l of lines) {
    const m = TAP_ERR.exec(l);
    if (m) {
      const msg = (m[1] != null ? m[1] : m[2] != null ? m[2] : m[3]) || '';
      if (msg.trim()) return msg.trim().slice(0, 160);
    }
  }
  const hit = lines.find((l) => ERR_SIG.test(l));
  return hit ? hit.slice(0, 160) : '(无输出)';
}

// ---------- TAP 摘要提取（尽力而为） ----------
function summarize(r) {
  const text = r.out + '\n' + r.err;
  // node --test TAP 摘要行为 "ℹ pass N" / "ℹ fail N"（兼容旧版 "# pass N"）
  const pass = /[ℹ#]\s*pass (\d+)/.exec(text);
  const fail = /[ℹ#]\s*fail (\d+)/.exec(text);
  return {
    pass: pass ? +pass[1] : null,
    fail: fail ? +fail[1] : null,
  };
}

function auditScripts() {
  if (!existsSync(AUDIT_DIR)) return [];
  return readdirSync(AUDIT_DIR).filter(f => f.endsWith('.mjs') && !f.startsWith('_')).sort().map(f => join(AUDIT_DIR, f));
}

/** 摘要里的版本读法：只读**真源** index.js，读不到就记 'unknown'（摘要不 fail-closed）。 */
function VERSION_OF_REPO() {
  try {
    const m = /const VERSION = '([0-9]+[.][0-9]+[.][0-9]+)'/.exec(
      readFileSyncSafe(join(REPO, 'index.js')));
    return m ? m[1] : 'unknown';
  } catch (e) { return 'unknown'; }
}
function readFileSyncSafe(p) {
  try { return require$readFileSync(p); } catch (e) { return ''; }
}

async function main() {
  const tests = collectTests();
  if (tests.length === 0) {
    console.error('[run] 未匹配到任何测试文件');
    process.exit(1);
  }
  /* [v3.431.0] 临时根落磁盘：必须在任何 spawn 之前建立，子进程才会继承。
   *   收尾（正常/异常/被信号打断）统一整棵删除；删除本身失败不影响判定。 */
  const runTmp = makeRunTmp();
  const dropRunTmp = () => {
    try { rmSync(runTmp, { recursive: true, force: true }); } catch { /* 忽略 */ }
  };
  process.once('exit', dropRunTmp);
  for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
    process.once(sig, () => { dropRunTmp(); process.exit(1); });
  }
  console.log(`[run] ${tests.length} 个测试文件 | 并发 ${OPT.jobs} | 单文件超时 ${TIMEOUT}ms`);
  console.log(`[run] 临时根 ${runTmp}（不在内存盘上）\n`);
  const t0 = Date.now();
  // This suite starts its own audit pool; give it the runner to itself.
  const nestedAudit = tests.filter(f => f.endsWith("v3159_audit_failclosed_and_fallback_parity.test.mjs"));
  const regular = tests.filter(f => !nestedAudit.includes(f));
  const results = await pool(regular, OPT.jobs, runWithRetry);
  for (const f of nestedAudit) results.push(await runWithRetry(f));

  let totalPass = 0, totalFail = 0, anyFail = false;
  let auditSummary = null;
  const failed = [];
  for (const r of results) {
    const { pass, fail } = summarize(r);
    if (pass != null) totalPass += pass;
    if (fail != null) totalFail += fail;
    const name = r.file.replace(REPO + '/', '');
    const ok = r.code === 0 && !r.killed;
    if (!ok) {
      anyFail = true;
      r.firstError = firstError(r);   // [v3.241.0] 汇总表要带得动归因
      failed.push(r);
      const tag = r.killed ? 'TIMEOUT' : `exit=${r.code}`;
      console.log(`  ✗ ${name}  (${r.ms}ms, ${tag})`);
      if (process.env.TEST_FAIL_DUMP) dumpFailure(r, name);
    }
  }
  const wall = ((Date.now() - t0) / 1000).toFixed(1);
  console.log('');
  console.log(`[run] 通过断言 ${totalPass} | 失败断言 ${totalFail} | 文件 ${tests.length - failed.length}/${tests.length} 通过 | 耗时 ${wall}s`);

  // 环境重试过的文件单独点名：绿不许来自「悄悄重跑」，但也别淹没真红
  const retried = results.filter((r) => r && r.envRetry);
  if (retried.length) {
    console.log(`[run] 其中 ${retried.length} 个文件经环境资源耗尽重试后转绿（重试次数已打印在上方，逐条可查）:`);
    for (const r of retried) console.log(`  ⟳ ${r.file.replace(REPO + '/', '')} ×${r.retried}`);
  }

  if (failed.length) {
    console.log('\n[run] 失败文件明细（重跑定位）:');
    for (const r of failed) {
      console.log(`  node --test ${r.file.replace(REPO + '/', '')}`);
    }
  }

  // ---------- 审计档 ----------
  /* [v3.206.0] 审计段并发化 + 成本可定位。
   *   实测：39 个审计脚本串行合计 47.5s，占 --audit 总耗时 74.1s 的 64%；
   *   最慢单个 5.97s（scan_v3193_host_matrix_negctl）。
   *   并行安全性已逐项核对（不是「看起来没冲突」）：
   *     · 40 个脚本里无固定 /tmp 路径（唯一 /tmp 字面量在跨仓扫描器的正则里）；
   *     · 共享库只有一个 tests/_audit_lib.mjs 且只被读；
   *     · 唯一会写仓库内的 dead_code_budget.mjs 只在 --bump 分支写，
   *       而本段一律以**无参**方式执行（不会进 bump 分支）；
   *     · 15 个脚本自建 mkdtemp 镜像并 finally 清理 → 互不重叠。
   *   仍然有界：并发度由 --audit-jobs 控制（默认 min(4, 测试段并发)），
   *   并沿用 runOne 的进程组收割（killGroup）与资源类错误重试。 */
  if (OPT.audit && !anyFail) {
    const scripts = auditScripts();
    if (scripts.length) {
      const a0 = Date.now();
      console.log(`\n[audit] 执行 ${scripts.length} 个审计脚本（并发 ${Math.min(OPT.auditJobs, scripts.length)}）`);
      const results = await pool(scripts, OPT.auditJobs, (s) => runOne(s, false));
      for (const r of results) {
        const ok = r.code === 0; // audit 脚本是独立扫描器，直接以退出码判定
        console.log(`  ${ok ? '✓' : '✗'} ${r.file.replace(REPO + '/', '')} (${r.ms}ms)`
          + (r.truncated ? ' [输出已截断]' : ''));
        if (!ok) {
          anyFail = true;
          /* 失败必须能定位到**脚本与阶段**：先给可直接重跑的定位命令，
           *   再给 stderr/stdout 摘要（v3.205.0 验收协议要求的「定住现场」）。 */
          console.log(`    ↳ 重跑定位: node ${r.file.replace(REPO + '/', '')}`);
          const detail = (r.err || '').trim() || (r.out || '').trim();
          console.log('    ↳ 现场摘要: ' + (detail ? detail.slice(-800) : '(无输出)'));
        }
      }
      const aWall = ((Date.now() - a0) / 1000).toFixed(1);
      const passed = results.filter((r) => r.code === 0).length;
      const slowest = [...results].sort((a, b) => b.ms - a.ms).slice(0, 3)
        .map((r) => `${r.file.replace(REPO + '/', '')}(${r.ms}ms)`).join(' · ');
      console.log(`[audit] 通过 ${passed}/${results.length} | 耗时 ${aWall}s | 最慢 3：${slowest}`);
      auditSummary = {
        total: results.length, passed,
        failed: results.filter((r) => r.code !== 0).map((r) => ({
          script: r.file.replace(REPO + '/', ''), status: r.code,
          duration: r.ms, firstError: firstError(r),
        })),
        slowest: [...results].sort((a, b) => b.ms - a.ms).slice(0, 3)
          .map((r) => ({ script: r.file.replace(REPO + '/', ''), duration: r.ms })),
        wall: Number(aWall),
      };
    }
  }

  /* [v3.241.0] 汇总表与机器读摘要。
   *   为什么加：失败清单此前只在**输出流里**（人得往上翻），audit 段只给一行
   *   `通过 N/M` —— 「门禁时只看汇总表」这句话当时没有可看的东西。
   *   这里把两段收成同一张表（{阶段, 名, 退出码, 耗时, 第一条错误}），
   *   并在 TEST_SUMMARY_JSON 有值时落盘结构化摘要（供后续脚本/看板消费）。
   *   摘要**不参与判定**：退出码仍是唯一判据（摘要只负责把归因摆在眼前）。 */
  const summary = {
    version: VERSION_OF_REPO(),
    at: new Date().toISOString(),
    /* [v3.286.0 · O8] 覆盖范围自述：本摘要来自一次**全量**还是**定向采样**。
     *   为什么必须自述：计划 O8 要求「为测试成本建立热点读数」，而读数的解释力
     *   完全取决于覆盖面 —— 定向采样的 wall 与 slowest 不能冒充全量。
     *   重绑工具（tools/_rebind_test_cost.py）据此写 scope，扫描器据此分档判定。 */
    scope: {
      patterns: OPT.patterns.slice(),
      full: OPT.patterns.length === 0,
      jobs: OPT.jobs,
      testedAt: new Date().toISOString(),
    },
    tests: {
      total: tests.length, passed: tests.length - failed.length,
      failed: failed.map((r) => ({
        file: r.file.replace(REPO + '/', ''), status: r.killed ? 'timeout' : r.code,
        duration: r.ms, firstError: r.firstError || firstError(r),
      })),
      /* [v3.286.0 · O8] 全量逐档耗时（不只失败档）。
       *   修前：只有 failed[] 带 duration ⇒ 通过的档耗时只活在屏幕输出里，
       *   「哪个档最慢」在磁盘上无从复算，O8 的「热点读数」没有交付物。 */
      slowest: [...results]
        .filter(Boolean)
        .map((r) => ({ file: r.file.replace(REPO + '/', ''), duration: r.ms, status: r.killed ? 'timeout' : r.code }))
        .sort((a, b) => (b.duration - a.duration) || a.file.localeCompare(b.file))
        .slice(0, 30),
      wall: Number(wall),
    },
    audit: auditSummary,
    ok: !anyFail,
  };
  if (failed.length || (auditSummary && auditSummary.failed.length)) {
    console.log('');
    console.log('[run] 失败汇总表（阶段 | 名 | 退出码 | 耗时 | 第一条错误）:');
    for (const r of failed) {
      console.log('  test  | ' + r.file.replace(REPO + '/', '') + ' | '
        + (r.killed ? 'timeout' : r.code) + ' | ' + r.ms + 'ms | ' + (r.firstError || firstError(r)));
    }
    for (const a of (auditSummary ? auditSummary.failed : [])) {
      console.log('  audit | ' + a.script + ' | ' + a.status + ' | ' + a.duration + 'ms | ' + a.firstError);
    }
  }
  const dumpPath = process.env.TEST_SUMMARY_JSON;
  if (dumpPath) {
    try {
      writeFileSync(dumpPath, JSON.stringify(summary, null, 2));
      console.log('[run] 结构化摘要已落盘: ' + dumpPath);
    } catch (e) {
      console.log('[run] 摘要落盘失败（不影响判定）: ' + (e && e.message));
    }
  }

  process.exit(anyFail ? 1 : 0);
}

main().catch(e => { console.error('[run] 运行器异常:', e); process.exit(1); });
