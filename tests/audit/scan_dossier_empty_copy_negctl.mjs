// tests/audit/scan_dossier_empty_copy_negctl.mjs
// P1-14 深档案空态文案门（scan_dossier_empty_copy.mjs）的**负控制**。
//
// 为什么重写：本文件原形是 `_dossier_empty_copy_negctl.mjs`，它只把 settings-ui.js 读进内存、
//   在字符串上做替换、直接调用 scan() 断言 failures —— 三形态假绿里它同时占了两条：
//     ① 破坏不落盘 ⇒ 「判据在读我临时造的那份内存串」而不是「判据在跑真源码」；
//     ② 没有独立树 ⇒ 一旦有人改成写盘就会污染真仓，反过来又没人敢改。
//   更糟的是它以 `_` 开头，scan_fixture_sync 的成对检查根本不认它 ⇒ 这道门在台账里
//   等于**零观测点**（scan_fixture_sync E4 当场报出：无配对负控制、也无套件破坏引用）。
//
// 本档纪律（每条对应一种会真实发生的假绿）：
//   K1 破坏必须写到盘上：改完的文件落在独立 fixture 树里，判据读的只能是那份。
//   K2 门禁必须真跑：spawnSync(node, [门禁副本])，不是「读代码想象它会红」。
//   K3 独立树：mkdtempSync 造树，真仓零写入（附加自证：跑完核对真 settings-ui.js 未被改动）。
//   K4 定点检查：每个锚点必须**恰中期望次数**，否则该组作废（防锚点漂移后静默跳过）。
//   K5 按归因翻红：不只断言退出码，还断言**缺陷点名**出现在输出里（红得对，不是红得巧）。
//   K6 目标指向副本：门禁的 ROOT 是「自己所在位置的 ../..」，故夹具树照搬目录层级
//      （<tmp>/tests/audit/scan_dossier_empty_copy.mjs + <tmp>/settings-ui.js）。
//   K7 清场：临时树必须回收。
//   K8 三态出口。
//   K9 阳性对照：V0 原版对照必须 exit 0（否则后面所有「翻红」都不可归因）。
//
// 退出码：0=负控制成立  1=负控制失效  2=结构漂移（门禁/被检文件不在，负控制无法建立）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..');
const GATE_REL = 'tests/audit/scan_dossier_empty_copy.mjs';
const GATE = path.join(REPO, GATE_REL);
const UI = path.join(REPO, 'settings-ui.js');
/* [L27-O17] 设置面已拆分：dossier 视图源码已随浏览器面板迁到页文件，按装载序拼接「页文件 + 骨架」后再切分支（源码逐字同源）。 */
const UI_PAGE_FILES = ['settings-page-overview.js', 'settings-page-memory.js', 'settings-page-settings.js'];
const readUiFace = () => UI_PAGE_FILES
    .map((f) => { try { return fs.readFileSync(path.join(REPO, f), 'utf8'); } catch (_e) { return ''; } })
    .filter(Boolean).concat([fs.readFileSync(UI, 'utf8')]).join(String.fromCharCode(10));

for (const p of [GATE, UI]) {
    if (!fs.existsSync(p)) {
        console.error('[dossier-empty-negctl] 缺 ' + p + ' ——结构漂移（负控制无法建立，不给结论）');
        process.exit(2);
    }
}

/* 每组：[名字, 步骤表, 期望退出码, 期望点名, 为什么这一组必须红]
 *   步骤表 = [[锚点, 替换为, 期望命中数], ...]；锚点为 null 表示「把该文件删掉」（结构漂移组）。
 *   命中数写死而不动态取：动态取等于「锚点漂到哪算哪」，破坏位置就不可复现了。 */
const CASES = [
    ['V0-原版对照', [], 0, '[dossier-empty-copy] 通过',
        '不破坏：同 fixture 机制下必须 exit 0。少了这一组，后面每一组的「翻红」都可能是夹具本身坏的（K9 阳性对照）'],
    ['V1-分支内塞禁用同形词', [['<div class="ls-hint">只画档案里写下来的连接', '<div class="ls-hint">暂无数据', 1]],
        1, '禁用同形词',
        '把「真的没有」写成「暂无数据」正是本门存在的理由；A 段（禁用同形词）必须点名'],
    ['V2-抹掉「判不了」这一档', [['判不了', '后续再说', 49], ['不可知', '后续再说', 2]],
        1, '四档有档位从未出现',
        '把判不了档的词全换掉：只禁同形词是拦不住的（全删干净也能「通过」），B 段（四档正向覆盖）必须点名'],
    ['V3-抹掉省略自证（上限类）', [[' 处没显示（只列前 ', ' 处内容较多（更多内容请查看', 2]],
        1, '另有',
        '把「只列前 N / 没显示 N 处」换成「更多内容请查看」= 省略不再自证；C 段（省略必须自证）必须点名'],
    ['V4-settings-ui.js 缺席', [['__DELETE__', null, 0]],
        2, 'STRUCTURAL DRIFT',
        '被检文件不在 ⇒ 「一个都不合格」与「根本没得判」在读数上同形。必须 exit 2 而不是 1（本仓 v3.490.0 才修过这一条）']
];

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dossier-empty-copy-negctl-'));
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
            /* 结构漂移组：文件压根不在（不写盘 = 缺席本身就是破坏） */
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
            fs.writeFileSync(uiDest, src);          // K1 破坏落到盘上
        }

        const r = spawnSync(process.execPath, [path.join(dir, GATE_REL)], { cwd: dir, encoding: 'utf8' });
        const out = (r.stdout || '') + (r.stderr || '');
        const codeOk = r.status === expectExit;
        const attrOk = out.includes(marker);    // K5 按归因翻红
        if (!codeOk || !attrOk) {
            problems.push(name + '：期望 exit ' + expectExit + ' 且点名「' + marker + '」，实得 exit ' + r.status
                + (attrOk ? '' : '（点名未出现）') + '\n    ' + out.trim().split('\n').slice(-4).join('\n    '));
        }
        rows.push([name, String(r.status), codeOk && attrOk ? 'ok' : 'FAIL', why]);
    }
} finally {
    fs.rmSync(root, { recursive: true, force: true });   // K7 清场
}

// 真仓零污染自证：整轮跑完，真 settings-ui.js 必须逐字节不变（K3 的读数化）
if (!fs.readFileSync(UI).equals(uiBefore) || readUiFace() !== uiFaceBefore) {
    problems.push('真仓库 settings-ui.js 在负控制跑批中被改动 —— 破坏必须只发生在临时树里（K3 破了）');
}

console.log('[dossier-empty-negctl] ' + rows.length + ' 组');
for (const [n, code, st, why] of rows) console.log('  ' + st + '  ' + n.padEnd(28) + ' exit ' + code + '   ' + why.slice(0, 60));
if (problems.length) {
    console.error('[dossier-empty-negctl] 失败：负控制不成立（判据恒绿 / 破坏不可归因 / 锚点漂移 / 临时树未清场）');
    for (const p of problems) console.error('  x ' + p);
    process.exitCode = 1;
} else {
    console.log('[dossier-empty-negctl] 通过：' + rows.length + ' 组逐条翻红且点名正确，原版对照绿，真仓未被写入，临时树已回收。');
    process.exitCode = 0;
}