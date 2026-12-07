// tests/audit/scan_dossier_narrow_negctl.mjs
// P1-18 窄屏可读性门（scan_dossier_narrow.mjs）的**负控制**。
//
// 为什么重写：原形 `_dossier_narrow_negctl.mjs` 只在内存里改字符串、直接调 scan() 断言，
//   且以 `_` 开头 ⇒ scan_fixture_sync 的成对检查不认它，这道门在台账里是**零观测点**
//   （E4 原文：「既无配对负控制，也没有任何测试套件在它身上做真源码破坏」）。
//
// 纪律与 scan_dossier_empty_copy_negctl.mjs 逐条相同（K1–K9），不在此重复论证；
// 差别只在本门要抓的四类形态：定宽 / nowrap / 长不可断串 / 样式层换行兜底被抽掉。
//
// 退出码：0=负控制成立  1=负控制失效  2=结构漂移（门禁/被检文件不在，负控制无法建立）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..');
const GATE_REL = 'tests/audit/scan_dossier_narrow.mjs';
const GATE = path.join(REPO, GATE_REL);
const UI = path.join(REPO, 'settings-ui.js');
/* [L27-O17] 设置面已拆分：dossier 视图源码已随浏览器面板迁到页文件，按装载序拼接「页文件 + 骨架」后再切分支（源码逐字同源）。 */
const UI_PAGE_FILES = ['settings-page-overview.js', 'settings-page-memory.js', 'settings-page-settings.js'];
const readUiFace = () => UI_PAGE_FILES
    .map((f) => { try { return fs.readFileSync(path.join(REPO, f), 'utf8'); } catch (_e) { return ''; } })
    .filter(Boolean).concat([fs.readFileSync(UI, 'utf8')]).join(String.fromCharCode(10));

for (const p of [GATE, UI]) {
    if (!fs.existsSync(p)) {
        console.error('[dossier-narrow-negctl] 缺 ' + p + ' ——结构漂移（负控制无法建立，不给结论）');
        process.exit(2);
    }
}

/* 长不可断串样本：45 个 ASCII 连续字符（门禁门槛 ≥41）。长度在这里自证，
 *   免得「样本变短了但负控制照样绿」——那种绿是样本失效，不是判据在工作。 */
const LONG = 'examplehash' + 'x'.repeat(34);
if (LONG.length !== 45) throw new Error('长串样本长度不对：' + LONG.length);

const ANCHOR = '<div class="ls-hint">只画档案里写下来的连接';
/* 样式层兜底：把 .ls-hint 整条规则当锚点（含花括号），抽掉两个换行属性后原样放回。
 *   用整条规则当锚点而不是「找 .ls-hint { 再找下一个 }」：后者是结构猜测，
 *   本仓在这上面栽过（snapshot_index_structure 的配对花括号两次量错）。 */
const HINT_RULE = '.ls-hint { font-size: 12px; color: var(--ls-text-3); padding: 6px 4px; line-height: 1.55; overflow-wrap: anywhere; word-break: break-word; }';
const HINT_RULE_NO_WRAP = '.ls-hint { font-size: 12px; color: var(--ls-text-3); padding: 6px 4px; line-height: 1.55; }';

const CASES = [
    ['V0-原版对照', [], 0, '[dossier-narrow] 通过',
        '不破坏：同 fixture 机制下必须 exit 0（K9 阳性对照，缺它则后面翻红都不可归因）'],
    ['V1-分支内塞定宽', [[ANCHOR, '<div class="ls-hint" style="width:320px">只画档案里写下来的连接', 1]],
        1, '定宽',
        '窄屏上定宽会把内容挤成横向滚动；门禁必须点名定宽行'],
    ['V2-分支内塞 nowrap', [[ANCHOR, '<div class="ls-hint" style="white-space:nowrap">只画档案里写下来的连接', 1]],
        1, 'nowrap',
        'nowrap 让长句永远不折行（本仓最常被抄进面板的坏样式）'],
    ['V3-分支内塞 45 字符长串', [[ANCHOR, '<div class="ls-hint">' + LONG, 1]],
        1, '不可断长串',
        '哈希/ID 这类无分隔长串在窄屏会溢出容器；门禁必须点名'],
    ['V4-抽掉样式层换行兜底', [[HINT_RULE, HINT_RULE_NO_WRAP, 1]],
        1, '缺少 .ls-hint 的 overflow-wrap',
        '分支里没写坏样式、但样式层兜底被抽掉 —— 只看分支的门会全绿；门禁必须查到样式层'],
    ['V5-settings-ui.js 缺席', [['__DELETE__', null, 0]],
        2, 'STRUCTURAL DRIFT',
        '被检文件不在 ⇒ 必须 exit 2（不是 1、不是 0）：本门不具证明力时不许给结论']
];

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dossier-narrow-negctl-'));
const problems = [];
const rows = [];
const uiBefore = fs.readFileSync(UI);
const uiFaceBefore = readUiFace();

/* 夹具目录名必须是 ASCII：门禁的 ROOT 是 `new URL(import.meta.url).pathname` 派生的，
 *   而 pathname **不做百分号解码** —— 用中文目录名时 ROOT 会变成 %E5%8E%9F... 而与真目录对不上，
 *   于是每一组都变成「读不到 settings-ui.js / exit 2」（本轮实测：V0 竟先红，红在夹具自己身上）。
 *   目录名与用例名分开：名字给人看，目录名给机器找。 */
try {
    let caseNo = 0;
    for (const [name, steps, expectExit, marker, why] of CASES) {
        const dir = path.join(root, 'case-' + (caseNo++));
        fs.mkdirSync(path.join(dir, 'tests', 'audit'), { recursive: true });
        fs.copyFileSync(GATE, path.join(dir, GATE_REL));
        /* [L27-O17] 页文件必须物化（scan_fixture_sync 的 E2 要求「夹具照全门禁会读的每个文件」）。
         *   写成空串：破坏已整体写进骨架，页文件再给内容会把破坏冲淡（joined 里两份内容）。 */
        for (const f of UI_PAGE_FILES) fs.writeFileSync(path.join(dir, f), '');

        const uiDest = path.join(dir, 'settings-ui.js');
        if (steps.length === 1 && steps[0][0] === '__DELETE__') {
            if (fs.existsSync(uiDest)) fs.rmSync(uiDest);
        } else {
            /* 破坏作用在**整张设置面**上，再整体写回骨架（页文件不拷入临时树）=>
             *   子门禁读到的就是被破坏的那份面，与拆分前逐字节等价。 */
            let src = readUiFace();
            let ok = true;
            for (const [anchor, repl, hits] of steps) {
                const got = src.split(anchor).length - 1;
                if (got !== hits) {
                    problems.push(name + '：锚点命中 ' + got + ' 次（期望 ' + hits + '）—— 锚点已漂移，本组作废');
                    rows.push([name, '-', '锚点漂移 ' + got + '/' + hits, why]);
                    ok = false;
                    break;
                }
                src = src.split(anchor).join(repl);
            }
            if (!ok) continue;
            fs.writeFileSync(uiDest, src);
        }

        const r = spawnSync(process.execPath, [path.join(dir, GATE_REL)], { cwd: dir, encoding: 'utf8' });
        const out = (r.stdout || '') + (r.stderr || '');
        const codeOk = r.status === expectExit;
        const attrOk = out.includes(marker);
        if (!codeOk || !attrOk) {
            problems.push(name + '：期望 exit ' + expectExit + ' 且点名「' + marker + '」，实得 exit ' + r.status
                + (attrOk ? '' : '（点名未出现）') + '\n    ' + out.trim().split('\n').slice(-4).join('\n    '));
        }
        rows.push([name, String(r.status), codeOk && attrOk ? 'ok' : 'FAIL', why]);
    }
} finally {
    fs.rmSync(root, { recursive: true, force: true });
}

if (!fs.readFileSync(UI).equals(uiBefore) || readUiFace() !== uiFaceBefore) {
    problems.push('真仓库 settings-ui.js 在负控制跑批中被改动 —— 破坏必须只发生在临时树里（K3 破了）');
}

console.log('[dossier-narrow-negctl] ' + rows.length + ' 组');
for (const [n, code, st, why] of rows) console.log('  ' + st + '  ' + n.padEnd(28) + ' exit ' + code + '   ' + why.slice(0, 60));
if (problems.length) {
    console.error('[dossier-narrow-negctl] 失败：负控制不成立（判据恒绿 / 破坏不可归因 / 锚点漂移 / 临时树未清场）');
    for (const p of problems) console.error('  x ' + p);
    process.exitCode = 1;
} else {
    console.log('[dossier-narrow-negctl] 通过：' + rows.length + ' 组逐条翻红且点名正确，原版对照绿，真仓未被写入，临时树已回收。');
    process.exitCode = 0;
}