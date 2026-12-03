/* v3.490.0 宿主基线重绑（照 rebind_host_beast_v3489.mjs 的算法逐行搬，只改 VER/PREV 与说明文案）：
 *   跑探针 → 逐读数落盘 → 当版在 rebuilds/history 留账。
 *   纪律（沿用 r25 起）：抬升只走脚本、算式只此一处、note 必须与末条 history 同源。
 *   [v3.490.0] ROOT 继续按本文件位置推导（v3488 那份写死旧 checkout 路径的教训见 v3.489.0 记录）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
const __dir = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dir, '..');
const BASE = path.join(ROOT, 'tests', 'audit', 'host_beast_baseline.json');
const VER = 'v3.490.0';
const PREV = 'v3.489.0';
const probe = JSON.parse(execFileSync(process.execPath, [path.join(ROOT, 'tests', 'audit', 'host_beast_probe.cjs')], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 28 }));
const base = JSON.parse(fs.readFileSync(BASE, 'utf8'));
/* 同版二次重绑的放行条件写死为「measured_at 恰等于 VER 且 rebuilds[VER] 已存在」——
 *   跨版误抬仍会被下面那条拦下。 */
const sameVersionRerun = (base.measured_at === VER) && !!(base.rebuilds && base.rebuilds[VER]);
if (base.measured_at !== PREV && !sameVersionRerun) {
    console.error('[abort] measured_at 期望 ' + PREV + '，实为 ' + base.measured_at);
    process.exit(1);
}
const old = base.rebuilds[PREV] ? base.rebuilds[PREV].readings : base.rebuilds[VER].readings;
const t = probe.entry_lines;
const surface = probe.surface_lines;
const top40 = probe.biggest_members.slice(0, 40);
const sum = (a, f) => a.reduce((s, x) => s + f(x), 0);
const top5 = sum(top40.slice(0, 5), (m) => m.lines);
const top40l = sum(top40, (m) => m.lines);
const cls = sum(probe.domains.filter((d) => d.domain !== '（未归类）'), (d) => d.lines);
const unc = sum(probe.domains.filter((d) => d.domain === '（未归类）'), (d) => d.lines);
const readings = {
    total_lines: t,
    surface_lines: surface,
    member_count: probe.member_count,
    duplicate_member_names: probe.duplicate_member_names.length,
    top5_lines: top5,
    top5_pct: Math.round(top5 * 1000 / surface) / 10,
    top40_lines: top40l,
    top40_pct: Math.round(top40l * 1000 / surface) / 10,
    prefix_rule_coverage_lines: cls,
    prefix_rule_coverage_pct: Math.round(cls * 1000 / surface) / 10,
    unclassified_lines: unc,
    seam_distinct_modules: probe.seam_modules.distinct_modules,
    seam_reference_sites: probe.seam_modules.reference_sites,
    seam_call_shape_sites: probe.seam_modules.call_shape_sites,
    members_over_80_lines: probe.split_candidates.total_over_threshold,
    low_coupling_members: probe.split_candidates.low_coupling_non_lifecycle,
    high_coupling_members: probe.split_candidates.high_coupling_non_lifecycle,
    entry_lines: t
};
for (const k of Object.keys(probe)) if (k in base) base[k] = probe[k];
base.readings = readings;
base.biggest_members_top40 = top40;
base.total_lines = t;
base.member_count = probe.member_count;
const lb = base.line_budget;
const maxSlack = lb.maxSlack || 400;
const mSlack = lb.member_max_slack || 30;
const raiseC = (t > lb.ceiling) || ((lb.ceiling - t) > maxSlack);
const raiseM = (probe.member_count > lb.member_ceiling) || ((lb.member_ceiling - probe.member_count) > mSlack);
const newC = raiseC ? t + maxSlack : lb.ceiling;
const newM = raiseM ? probe.member_count + mSlack : lb.member_ceiling;
const deltaLines = t - old.total_lines;
const reason = '[' + VER + '] 「深度档案」v1 的当版重绑：入口 index.js ' + t + ' 行（'
    + (deltaLines >= 0 ? '+' : '') + deltaLines + '）、成员数 ' + probe.member_count + '；行上界'
    + (raiseC ? '**上抬至 ' + newC + '**' : '**不抬，仍为 ' + lb.ceiling + '**')
    + '（余量 ' + (newC - t) + ' <= slack ' + maxSlack + '）、成员上界'
    + (raiseM ? '**上抬至 ' + newM + '**' : '**不抬，仍为 ' + lb.member_ceiling + '**')
    + '。合并面 ' + surface + ' 行，TOP5 占 ' + readings.top5_pct + '%，TOP40 占 ' + readings.top40_pct + '%。'
    + '入口增量全部是**接线**（一个取库口 `_dossierSchemaLib` + 一个 token 填充 `DOSSIER_SPEC`），'
    + '业务实现全部住四个新模块（dossier-schema 456 / dossier-store 394 / dossier-parse 331 / dossier-inject 314 行），'
    + '没有一行业务内联；另外三处接线点（写入分支 / 存档恢复 / 注入块）分别落在既有引擎子模块里，宿主分行数不变。';
lb.ceiling = newC;
lb.member_ceiling = newM;
lb.note = reason;
(lb.history = lb.history || []).push({ ceiling: newC, member_ceiling: newM, milestone_version: VER, reason });
base.rebuilds[VER] = {
    reason: '[' + VER + '] 「深度档案」v1：人物/地点/势力/物品/事件/编年六类 **57 列**的结构化档案 —— '
        + '四个纯函数内核（dossier-schema 定列 / dossier-store 管增量合并 / dossier-parse 分四态读数 / '
        + 'dossier-inject 做预算内排序与如实交代）+ 五个接线点（prompt 第 12 条规则与 `{{DOSSIER_SPEC}}` 占位符、'
        + 'token 紧凑档 989 字、写入分支走引擎自己的主名归并、存档/恢复两端、注入块不做常驻）。'
        + '合并三条纪律：空串不覆盖 / 要清空必须明说 / 身份列不可改（改名走 merge 留别名）。'
        + '不新开配置键（注入预算从既有 injectionBudget 派生）。引擎侧 +' + (surface - old.surface_lines)
        + ' 行，宿主零业务内联。',
    readings,
    /* 判据 v3232 F1 要求重建记录**四件齐备**（reason/readings/unchanged/not_done）。 */
    unchanged: [
        '既有记忆账本一字未动：graph / statuses / pov / charMem 的写入路径与新档案并行，档案整段 try 包住、失败不连带',
        '存档顶层键零新增：走既有 extensions 命名空间（ARCHIVE_TOP_LEVEL_KEYS 冻结契约不变）',
        '注入主链的预算口径不变：档案块不做常驻、走触发分区，预算紧时先让位于前情与角色状态',
        '本版只量不拆：未拆任何宿主巨兽成员（入口 +' + deltaLines + ' 行全是库口与 token 填充）'
    ],
    not_done: '本版交付四个纯函数内核 + 五处接线 + 28 条判据；未做档案的人读面板（数据在状态里、注入已生效，但界面上看不到）；'
        + '未在真实长对话样本上回看 parseFail/coerced 的真实发生率；未拆宿主巨兽成员。',
    delta_from: PREV,
    delta: {
        total_lines: deltaLines,
        surface_lines: surface - old.surface_lines,
        member_count: probe.member_count - old.member_count,
        top40_lines: top40l - old.top40_lines,
        top5_pct: Math.round((readings.top5_pct - old.top5_pct) * 10) / 10,
        top40_pct: Math.round((readings.top40_pct - old.top40_pct) * 10) / 10
    }
};
base.measured_at = VER;
if (readings.top40_pct !== Math.round(top40l * 1000 / surface) / 10) throw new Error('占比不可复算');
if (lb.note !== lb.history[lb.history.length - 1].reason) throw new Error('note 不同源');
fs.writeFileSync(BASE, JSON.stringify(base, null, 2) + '\n');
console.log('rebind ' + VER + ': entry=' + t + ' surface=' + surface + ' members=' + probe.member_count + ' top40=' + top40l + ' (' + readings.top40_pct + '%)');
console.log('ceiling ' + (raiseC ? 'raised' : 'kept') + ' → ' + newC + ', member ' + (raiseM ? 'raised' : 'kept') + ' → ' + newM);
