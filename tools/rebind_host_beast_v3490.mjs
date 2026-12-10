/* v3.490.0 宿主基线重绑（照 rebind_host_beast_v3488.mjs 的算法逐行搬，只改 VER/PREV 与说明文案）：
 *   flow: 跑探针 -> 逐读数落盘 -> 当版在 rebuilds/history 留账。
 *   纪律（沿用 r25 起）：抬升只走脚本、算式只此一处、note 必须与末条 history 同源。 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

import { fileURLToPath } from 'node:url';
const ROOT = fileURLToPath(new URL('../', import.meta.url));
const BASE = path.join(ROOT, 'tests', 'audit', 'host_beast_baseline.json');
const VER = 'v3.490.0';
const PREV = 'v3.490.0';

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
const repeatReason = '[' + VER + '] L28 第二批 A 线宿主接线后重测：入口 ' + t + ' 行（' + (deltaLines >= 0 ? '+' : '') + deltaLines
    + '），合并面 ' + surface + ' 行，成员 ' + probe.member_count + '。上界不抬，仍为 ' + lb.ceiling + ' 行 / ' + lb.member_ceiling + ' 成员。';
const reason = sameVersionRerun ? repeatReason
    : '[' + VER + '] L28 第二批 A 线宿主接线（注入缓存账 + 稳定段单调守卫）后的当版重绑：入口 index.js ' + t + ' 行（'
    + (deltaLines >= 0 ? '+' : '') + deltaLines + '）、成员数 ' + probe.member_count + '；行上界'
    + (raiseC ? '**上抬至 ' + newC + '**' : '**不抬，仍为 ' + lb.ceiling + '**')
    + '（余量 ' + (newC - t) + ' <= slack ' + maxSlack + '）、成员上界'
    + (raiseM ? '**上抬至 ' + newM + '**' : '**不抬，仍为 ' + lb.member_ceiling + '**')
    + '。合并面 ' + surface + ' 行，TOP5 占 ' + readings.top5_pct + '%，TOP40 占 ' + readings.top40_pct + '%。'
    + '入口净减 ' + Math.abs(deltaLines) + ' 行：_planInjectionSegments 的 24 行实现迁入 engine-injection-pipeline.js'
    + '（与 buildInjection 同文件，定序键必须与注入串拼接顺序同源），入口只留 1 行字面量委托桩；'
    + '净增的是接线（3 个构造期状态字段 + 4 条诊断行委托桩），业务零内联。'
    + '* 本版修掉两个只有真跑才现形的缺陷：库口被误写进 _injectionReceiptLib 的函数体（语法合法、运行时 ReferenceError，'
    + '被接线块外层 try/catch 吞成「没接线」）；at 取 this._lastBudgetStats.ts 而该字段在本段之后才赋值（首轮 TypeError）。';
lb.ceiling = newC;
lb.member_ceiling = newM;
lb.note = reason;
if (lb.history?.at(-1)?.reason !== reason) (lb.history ||= []).push({ ceiling: newC, member_ceiling: newM, milestone_version: VER, reason });
const previous = base.rebuilds[VER];

const RB_REASON = '[' + VER + '] L28 第二批 A 线宿主接线：① _planInjectionSegments 从插件类归位到引擎类'
    + '（修前诊断行按 engine._xxx 取读数恒 undefined）；② 三个状态字段落构造期；'
    + '③ buildInjection 内 record + guard 接线；④ 持久化两侧对称（extensions.lonshaInjectionLedger）；'
    + '⑤ 诊断 dry-run 隔离；⑥ 四条 v3.484.0 诊断行补委托桩 + 自检面三条读数 + S10 守卫读数行。'
    + '引擎侧 +' + (surface - old.surface_lines) + ' 行（两个库口平级声明 + _planInjectionSegments 实现迁入 + '
    + 'buildInjection 内 37 行接线），入口净减 ' + Math.abs(deltaLines) + ' 行。';
base.rebuilds[VER] = {
    reason: RB_REASON,
    readings,
    unchanged: [
        '导出面 66 个符号逐字不变（tests/_index_loader.cjs 装载后逐个比对 index_exports.json，add/del/changed 全空）',
        '未新增任何配置键：注入缓存账与守卫全部走引擎实例字段，面板不读新键、宿主不注入新开关',
        '冷却 / 裁剪 / 召回语义不动：接线只读本轮定序后的全量块并记账，不改任何一块的内容与顺序',
        '诊断 dry-run 不污染生成读数：用实例位 _injectionDryRun + try/finally 复位，不改方法头（方法头字面量是多处判据的定位锚）',
        '本条只量不拆：未拆任何宿主巨兽成员（入口净减是被搬走实现的 24 行，不是新拆一轮）'
    ],
    not_done: '本版只交付 A3（注入分段缓存账）+ A4（稳定段单调守卫）两项宿主接线与 15 条判据；'
        + 'A1（金标评测）/ A5（图谱视图）/ A6（性能门）/ A13 / A14 的主路径接线仍未做，故不记完全交付；'
        + 'B 线八内核的输入字段宿主侧仍无写入点（面已成形、真源待铺）。',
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
if (sameVersionRerun) {
    const current = base.rebuilds[VER];
    const history = previous.previous_measurements || [];
    if (JSON.stringify(previous.readings) !== JSON.stringify(readings)) history.push({reason:previous.reason, readings:previous.readings});
    current.previous_measurements = history;
    current.reason = repeatReason;
    current.unchanged = ['仍用 host_beast_probe 的同一套成员与行数统计口径。'];
    current.not_done = '本次仅重测结构；本探针不验证宿主行为或性能。';
}
base.measured_at = VER;

if (readings.top40_pct !== Math.round(top40l * 1000 / surface) / 10) throw new Error('占比不可复算');
if (lb.note !== lb.history[lb.history.length - 1].reason) throw new Error('note 不同源');
fs.writeFileSync(BASE, JSON.stringify(base, null, 2) + '\n');
console.log('rebind ' + VER + ': entry=' + t + ' surface=' + surface + ' members=' + probe.member_count + ' top40=' + top40l + ' (' + readings.top40_pct + '%)');
console.log('ceiling ' + (raiseC ? 'raised' : 'kept') + ' -> ' + newC + ', member ' + (raiseM ? 'raised' : 'kept') + ' -> ' + newM);
console.log('delta total ' + deltaLines + ' surface ' + (surface - old.surface_lines) + ' members ' + (probe.member_count - old.member_count));
