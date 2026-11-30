/* v3.489.0 宿主基线重绑（照 rebind_host_beast_v3488.mjs 的算法逐行搬，只改 VER/PREV、ROOT 推导与说明文案）：
 *   跑探针 → 逐读数落盘 → 当版在 rebuilds/history 留账。
 *   纪律（沿用 r25 起）：抬升只走脚本、算式只此一处、note 必须与末条 history 同源。
 *   [v3.489.0] ROOT 改成本文件位置推导：v3488 那份写死 `/home/user/lmp-fresh`，
 *     换 checkout 目录后整份脚本会静默读错树（本版实测仓库在 lonsha-memory-plugin-fresh）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const __dir = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dir, '..');
const BASE = path.join(ROOT, 'tests', 'audit', 'host_beast_baseline.json');
const VER = 'v3.489.0';
const PREV = 'v3.488.0';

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
const reason = '[' + VER + '] 缝合 Horon 三条机制的当版重绑：入口 index.js ' + t + ' 行（'
    + (deltaLines >= 0 ? '+' : '') + deltaLines + '）、成员数 ' + probe.member_count + '；行上界'
    + (raiseC ? '**上抬至 ' + newC + '**' : '**不抬，仍为 ' + lb.ceiling + '**')
    + '（余量 ' + (newC - t) + ' <= slack ' + maxSlack + '）、成员上界'
    + (raiseM ? '**上抬至 ' + newM + '**' : '**不抬，仍为 ' + lb.member_ceiling + '**')
    + '。合并面 ' + surface + ' 行，TOP5 占 ' + readings.top5_pct + '%，TOP40 占 ' + readings.top40_pct + '%。'
    + '入口增量全部是**接线**（两个取库口 + 六个宿主出口：门禁状态/描述/按楼层作废/整本作废、'
    + '共读记录/推荐/描述），业务实现全部住新模块（money-ledger-write-gate 227 行 / '
    + 'evidence-coread-recommend 187 行），没有一行业务内联；另把首次写入的多行写法按仓风压成紧凑单行，'
    + '净增 26 行。';
lb.ceiling = newC;
lb.member_ceiling = newM;
lb.note = reason;
(lb.history = lb.history || []).push({ ceiling: newC, member_ceiling: newM, milestone_version: VER, reason });

base.rebuilds[VER] = {
    reason: '[' + VER + '] 缝合 Horon 三条写入侧/提示侧机制：① 钱财账本写入门禁（新模块 '
        + 'money-ledger-write-gate.js）—— 三态凭据分类 + `apply`/`decision` 双字段裁决，影子模式只记不拦，'
        + '接线在 setMoney/addDelta **之前**，幅度 clamp 一字未动；② 失效事件抑制 —— 回执挂在 '
        + 'rollbackFloor 的 _bumpEpoch **之后**与 CHAT_CHANGED，作废时同时删去重键；③ 证据共读推荐'
        + '（新模块 evidence-coread-recommend.js）—— 只学 `source===\'explicit\'` 的「看详情」点击。'
        + '刻意不新增存档顶层键（ARCHIVE_TOP_LEVEL_KEYS 冻结），状态只存宿主内存、跨会话不持久。'
        + '引擎侧 +' + (surface - old.surface_lines) + ' 行，宿主零业务内联。',
    readings,
    /* 判据 v3232 F1 要求重建记录**四件齐备**（reason/readings/unchanged/not_done）。 */
    unchanged: [
        '幅度 clamp（maxMoneyDelta）逻辑一字未动：门禁只看「有没有凭据」，clamp 只管「改值幅度」，两条判据不同、不互相顶替',
        '默认 shadow + coreadRecommendEnabled=true：未切档时每笔钱财仍按旧行为落笔，唯一差别是多记一条可追溯回执（上限 200 条）',
        '存档顶层键零新增：ARCHIVE_TOP_LEVEL_KEYS 是冻结契约（v3139 强制键集相等），门禁/共读状态只活在本会话内存',
        '本版只量不拆：未拆任何宿主巨兽成员（入口 +' + deltaLines + ' 行全是库口/宿主出口/必要时序挂点）'
    ],
    not_done: '本版交付两个纯函数模块 + 三处真路径接线（管线钱财分支 / rollbackFloor + CHAT_CHANGED / '
        + 'settings-ui 的 row.detail）+ 34 条判据；未做跨会话持久化（存档契约不动，留给将来的显式迁移）；'
        + '未在真机 ST 上切 enforce 观察误报率；未拆宿主巨兽成员。',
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
console.log('delta total ' + deltaLines + ' surface ' + (surface - old.surface_lines) + ' members ' + (probe.member_count - old.member_count));