/* ============================================================
 * tests/audit/_dossier_realhost_judge.mjs —— dossier 真宿主读数的**唯一**判据体
 * ------------------------------------------------------------
 * 【这份文件为什么存在（而不是把阈值写进 test 里）】
 *   本仓的既有纪律是「阈值唯一真源」：`_realhost_judge.mjs` 把 load/write/worldline 的阈值
 *   收在一处，`_realhost_readings_shape.mjs` 只做形状，`l23_o4_*.test.mjs` 只做接门与负控制。
 *   同一事实写两处 ⇒ 改一处漏一处，最后两套口径互相掩护（本仓 v3.2xx 期栽过）。
 *   所以 dossier 这份读数也一样：**数字与期望值全在本文件**，判据文件只调用、不重写。
 *
 * 【它与 `_realhost_judge.mjs` 的关系】
 *   主题不同（那边是装载面/写盘闭环/世界线纪元，这边是深度档案的五个面），
 *   故**另持一份**而不是扩展那边 —— 扩展会让「档案没验」与「宿主没验」在读数上同形。
 *   结构上也刻意不同形：那边是三个 `judgeX(block)` 函数 + 一个汇总，
 *   这边是「一张期望表 + 一个遍历器」，避免成为它的逐字副本（v3281/v3282 的账本口径）。
 *
 * 【判据口径（读数读什么就在这里定，别处不再解释）】
 *   A 形状：schema / verdict / ok / blocks / defects / pageErrors / readings 五件齐全且互不矛盾。
 *   B 覆盖面：五个面都必须在（少一个面 = 少一类失效形态没人管）。
 *   C 数值：每个面的关键读数**逐条比期望值**（不是「有这条读数就算过」）。
 *   D 自洽：`verdict:'success'` 与 `defects` 非空不允许同时成立（缺陷被吞）。
 *
 * 用法：import { judgeDossierReadings } from './audit/_dossier_realhost_judge.mjs';
 * ============================================================ */

/** 读数文件的 schema 标识：改形状必须改它（不然老读数会被新判据按新口径读）。 */
export const SCHEMA = 'dossier-realhost@1';

/** 五个面：mount / spec / write / persist / inject。少一个都不算「验过」。 */
export const BLOCKS = ['mount', 'spec', 'write', 'persist', 'inject'];

/** 元块：探针在五个面之外记的「关于这份读数本身」的账（`pre` 记版本、`tail` 记页面异常）。
 *  它们**允许存在但不要求存在**（不是「面」），故不进 BLOCKS；但同样必须带 source ——
 *  否则「版本从哪读来的」「异常是哪抓的」就成了无人认领的断言。 */
export const META_BLOCKS = ['pre', 'tail'];

/* 深档的结构下界：六类、57 列。
 *   这是**设备快照口径**（`dossier_realhost_readings.json` 拍在 v1：六类 57 列），判据判的是那份读数，
 *   不是现行代码。现行规格只许更细：它的精确列数由 `tests/dossier_v1.test.mjs` A2 钉住，
 *   而「现行不得低于快照」由 `dossier_v1_realhost.test.mjs` A1 交叉核对（两件事分开，各管一段）。
 *   抬版加列**不需要重跑探针**（加列不会让旧读数变成假话，只会让它变成下界），
 *   但缩列必须重跑 —— 那时旧读数会高于现行，交叉核对会当场翻红并点名。 */
export const MIN_KINDS = 6;
export const MIN_COLUMNS = 57;

/** 紧凑档上界：它是**每楼都发**的那一份，超了就是每楼都在烧上下文。 */
export const MAX_COMPACT = 1400;

/** 至少这么多条读数：防「只落两三条就算跑过」。当前实测 31 条（v3.490.0 补了 lenArithmetic / exportShape 两条），故余量取 25。 */
export const MIN_READINGS = 25;

/** 首轮六类各应落几条 —— 与探针喂进去的样本**同一份真源**（character 喂了两个人）。 */
export const EXPECT_ROWS = Object.freeze({
    character: 2, location: 1, faction: 1, item: 1, event: 1, chronicle: 1,
});

/** 唯一合法终态：success（没有缺陷）与 product-defect（有缺陷且已点名）。 */
export const VERDICTS = ['success', 'product-defect'];

/** 把平铺读数折成 `{ block: { key: value } }`。重复键按后者覆盖并记账（不静默）。 */
export function regroupByBlock(readings) {
    const out = {};
    const dup = [];
    for (const r of readings || []) {
        if (!r || typeof r !== 'object') continue;
        const b = String(r.block || '');
        const k = String(r.key || '');
        if (!b || !k) continue;
        if (!out[b]) out[b] = {};
        if (Object.prototype.hasOwnProperty.call(out[b], k)) dup.push(b + '.' + k);
        out[b][k] = r.value;
    }
    return { grouped: out, dup };
}

/** 单条值比对：期望值与实测值不同形时，报错要能看出「谁期望什么」。 */
function eq(problems, where, got, want) {
    const a = JSON.stringify(got);
    const b = JSON.stringify(want);
    if (a !== b) problems.push(where + ' 应为 ' + b + '，实为 ' + a);
}

/** 真值比对：只认 true，`"true"` / 1 一律不算（同形化是这类读数最常见的烂法）。 */
function isTrue(problems, where, got) {
    if (got !== true) problems.push(where + ' 必须为 true，实为 ' + JSON.stringify(got));
}

/**
 * 判一份 dossier 真宿主读数。
 * @param {object} doc `tests/audit/dossier_realhost_readings.json` 的内容
 * @returns {{ok:boolean, problems:string[], blocks:string[], checkedKeys:string[]}}
 */
export function judgeDossierReadings(doc) {
    const problems = [];
    if (!doc || typeof doc !== 'object' || Array.isArray(doc)) {
        return { ok: false, problems: ['读数不是对象'], blocks: [], checkedKeys: [] };
    }
    /* ── A 形状 ── */
    eq(problems, 'schema', doc.schema, SCHEMA);
    if (VERDICTS.indexOf(doc.verdict) < 0) problems.push('verdict 不属于（' + VERDICTS.join(' / ') + '）：' + JSON.stringify(doc.verdict));
    if (typeof doc.ok !== 'boolean') problems.push('ok 必须是布尔，实为 ' + JSON.stringify(doc.ok));
    if (!Array.isArray(doc.defects)) problems.push('defects 必须是数组');
    if (!Array.isArray(doc.pageErrors)) problems.push('pageErrors 必须是数组');
    if (!Array.isArray(doc.readings)) problems.push('readings 必须是数组');
    if (typeof doc.version !== 'string' || !/^\d+\.\d+\.\d+$/.test(doc.version)) {
        problems.push('version 必须是 x.y.z，实为 ' + JSON.stringify(doc.version));
    }
    if (problems.length) return { ok: false, problems, blocks: [], checkedKeys: [] };

    /* ── D 终态自洽（先判，否则后面按块判会被「已宣布成功」带偏） ── */
    const defects = doc.defects;
    if (doc.verdict === 'success') {
        if (doc.ok !== true) problems.push("verdict 是 success 但 ok 不是 true");
        if (defects.length) problems.push("verdict 是 success 却有 " + defects.length + ' 条 defects（缺陷被吞）');
    } else {
        if (!defects.length) problems.push("verdict 是 product-defect 但 defects 为空（缺陷没被点名）");
        if (doc.ok !== false) problems.push('verdict 是 product-defect 但 ok 不是 false');
    }
    for (const d of defects) {
        if (!d || typeof d.block !== 'string' || typeof d.msg !== 'string' || !d.msg) {
            problems.push('defect 形状不合（必须带 block 与 msg）：' + JSON.stringify(d));
        }
    }
    if (doc.pageErrors.length) problems.push('真页面有未捕获异常：' + doc.pageErrors.slice(0, 2).join(' | '));

    /* ── B 覆盖面 ── */
    const flags = doc.blocks;
    if (!flags || typeof flags !== 'object' || Array.isArray(flags)) {
        return { ok: false, problems: problems.concat(['blocks 必须是对象']), blocks: [], checkedKeys: [] };
    }
    for (const b of BLOCKS) if (flags[b] !== true) problems.push('面 ' + b + ' 未成立：' + JSON.stringify(flags[b]));

    const { grouped, dup } = regroupByBlock(doc.readings);
    if (dup.length) problems.push('读数键重复（记账有两份真源）：' + dup.join(', '));
    const has = (b, k) => grouped[b] && Object.prototype.hasOwnProperty.call(grouped[b], k);
    const val = (b, k) => (has(b, k) ? grouped[b][k] : undefined);
    const checkedKeys = [];
    const need = (b, k) => {
        checkedKeys.push(b + '.' + k);
        if (!has(b, k)) problems.push('缺读数 ' + b + '.' + k + '（这个面没被真回答）');
        return has(b, k);
    };
    if (doc.readings.length < MIN_READINGS) {
        problems.push('读数只有 ' + doc.readings.length + ' 条，少于下界 ' + MIN_READINGS);
    }
    for (const r of doc.readings) {
        if (!r || typeof r !== 'object' || typeof r.block !== 'string' || typeof r.key !== 'string') {
            problems.push('读数条目形状不合：' + JSON.stringify(r));
            continue;
        }
        if (BLOCKS.indexOf(r.block) < 0 && META_BLOCKS.indexOf(r.block) < 0) problems.push('读数落在未知面：' + r.block);
        if (!('source' in r)) problems.push('读数缺来源 ' + r.block + '.' + r.key + '（读数必须能追到凭什么这么说）');
    }

    /* ── C 数值：逐面逐条比期望 ── */
    /* mount：四件都装起来 + 6 类 57 列 + 四个 selfCheck 全 ok */
    if (need('mount', 'globals')) {
        const g = val('mount', 'globals');
        if (!Array.isArray(g) || g.length !== 4 || !g.every((x) => x === true)) {
            problems.push('mount.globals 必须是四个 true，实为 ' + JSON.stringify(g));
        }
    }
    if (need('mount', 'census')) {
        const c = val('mount', 'census') || {};
        eq(problems, 'mount.census.kinds', c.kinds, MIN_KINDS);
        eq(problems, 'mount.census.columns', c.columns, MIN_COLUMNS);
    }
    for (const who of ['schema', 'store', 'parse', 'inject']) {
        const k = 'selfCheck.' + who;
        if (need('mount', k)) {
            const v = val('mount', k) || {};
            if (v.ok !== true) problems.push(who + '.selfCheck 在真页面未通过：bad=' + JSON.stringify(v.bad));
        }
    }
    /* spec：紧凑档不超上界、列键不漏、模板里真有占位符且填得进去 */
    if (need('spec', 'compactLen')) {
        const n = val('spec', 'compactLen');
        if (!(typeof n === 'number' && n > 0)) problems.push('spec.compactLen 必须为正数，实为 ' + JSON.stringify(n));
        else if (n > MAX_COMPACT) problems.push('紧凑档 ' + n + ' 字超过上界 ' + MAX_COMPACT + '（每楼都发的块不该这么大）');
    }
    if (need('spec', 'missingInCompact')) {
        const m = val('spec', 'missingInCompact');
        if (!Array.isArray(m) || m.length) problems.push('紧凑档缺列键：' + JSON.stringify(m));
    }
    if (need('spec', 'keyCount')) eq(problems, 'spec.keyCount', val('spec', 'keyCount'), MIN_COLUMNS);
    if (need('spec', 'promptWiring')) {
        const w = val('spec', 'promptWiring') || {};
        if (!(w.placeholderCount >= 1)) {
            problems.push('真机 extractionPrompt 模板里 {{DOSSIER_SPEC}} 占位符个数 ' + JSON.stringify(w.placeholderCount)
                + '（0 = 列规格到不了模型：模块装着、产品面空转）');
        }
        const f = w.fill || {};
        if (!(f.applied >= 1)) problems.push('占位符没被填上：fill.applied=' + JSON.stringify(f.applied));
        if (!Array.isArray(f.missed) || f.missed.length) problems.push('占位符填充有未命中：' + JSON.stringify(f.missed));
        if (!(f.len > 0)) problems.push('填完的 prompt 长度不是正数：' + JSON.stringify(f.len));
        if (f.hasKeys !== true) problems.push('填进去的 prompt 里找不到档案列键（appearance/secret）');
        if (f.hasPlaceholder !== false) problems.push('填进去的 prompt 里仍是「档案列规格未加载」占位文案');
        if (f.stillHasToken !== false) problems.push('填完仍残留 {{DOSSIER_SPEC}}');
    }
    if (need('spec', 'lenArithmetic')) {
        const a = val('spec', 'lenArithmetic') || {};
        /* 纯替换自洽：填进去的长度 == 模板长 - 占位符总长 + 紧凑档长。
         *   比「填进去里有列键」更细一层：能照出 patchTokens 顺手 trim / normalize（长度对不上），
         *   以及「模板里还有第二个占位符写法没被计入」。注意占位符原文长 16 字（不是 17），
         *   故这里一律从读数里取 phLenSum，**不在判据里手抄常数**。 */
        if (!(a.tplLen > 0) || !(a.compactLen > 0)) {
            problems.push('spec.lenArithmetic 缺模板长或档长：' + JSON.stringify(a).slice(0, 200));
        } else {
            const expect = a.tplLen - a.phLenSum + a.compactLen;
            if (a.expectFilledLen !== expect) {
                problems.push('spec.lenArithmetic.expectFilledLen 算错：' + a.expectFilledLen + ' ≠ ' + expect);
            }
            if (a.delta !== 0) {
                problems.push('填进去的 prompt 长度不自洽：delta=' + JSON.stringify(a.delta) + '，读数=' + JSON.stringify(a).slice(0, 220));
            }
        }
    }
    /* write：六类接通条数 / 空串不覆盖 / "-" 真清空 / 归并不分叉 / 未知列被丢 */
    if (need('write', 'afterCreate')) {
        const c = val('write', 'afterCreate') || {};
        for (const k of Object.keys(EXPECT_ROWS)) {
            eq(problems, 'write.afterCreate.' + k, c[k], EXPECT_ROWS[k]);
        }
    }
    if (need('write', 'emptyStringKeepsOld')) {
        const e = val('write', 'emptyStringKeepsOld') || {};
        if (!e.appearance) problems.push('空串覆盖了旧值 appearance：' + JSON.stringify(e.appearance));
        if (!e.identity) problems.push('身份列被空串抹掉：' + JSON.stringify(e.identity));
    }
    if (need('write', 'dashClears')) {
        const d = val('write', 'dashClears') || {};
        if (d.secret !== null && d.secret !== '') problems.push('"-" 没清空 secret：' + JSON.stringify(d.secret));
        if (!(d.clearedStat >= 1)) problems.push('"-" 清空未计 stats.cleared：' + JSON.stringify(d.clearedStat));
    }
    if (need('write', 'aliasMerge')) {
        const a = val('write', 'aliasMerge') || {};
        eq(problems, 'write.aliasMerge.rows', a.rows, EXPECT_ROWS.character);
        if (!a.id) problems.push('别名归并后取不到主名：' + JSON.stringify(a.id));
        if (!a.status) problems.push('别名归并后新列未写入：' + JSON.stringify(a.status));
    }
    if (need('write', 'canonRename')) {
        const c = val('write', 'canonRename') || {};
        if (!Array.isArray(c.renames) || !c.renames.length) {
            problems.push('canon 归并没有留下 renames 读数：' + JSON.stringify(c.renames));
        }
        if (!c.goal) problems.push('canon 归并后新列没落到既有行：' + JSON.stringify(c.goal));
        eq(problems, 'write.canonRename.rows', c.rows, EXPECT_ROWS.character);
    }
    if (need('write', 'edges')) {
        const e = val('write', 'edges') || {};
        if (!e.parent) problems.push('地点 parent 边缺失：' + JSON.stringify(e.parent));
        if (!e.links) problems.push('地点 links 边缺失：' + JSON.stringify(e.links));
    }
    if (need('write', 'unknownColumnDropped')) {
        const u = val('write', 'unknownColumnDropped') || {};
        eq(problems, 'write.unknownColumnDropped.droppedKeys', u.droppedKeys, 1);
        if (u.factionIdeology !== null) {
            problems.push('未知列被硬塞进行里（faction.ideology=' + JSON.stringify(u.factionIdeology) + '）');
        }
    }
    /* persist：存档面真带、往返一致、恢复路径点名 */
    if (need('persist', 'carried')) isTrue(problems, 'persist.carried（collectExport 是否带 lonshaDossierState）', val('persist', 'carried'));
    if (need('persist', 'roundTrip')) {
        const r = val('persist', 'roundTrip') || {};
        isTrue(problems, 'persist.roundTrip.identical', r.identical);
        if (!r.appearance) problems.push('恢复后列值丢失：' + JSON.stringify(r.appearance));
        const rs = r.restored;
        if (!Array.isArray(rs) || rs.indexOf('extensions.lonshaDossierState') < 0) {
            problems.push('restoreFromPayload 的 restored 里没有 lonshaDossierState：' + JSON.stringify(rs).slice(0, 200));
        }
    }
    if (need('persist', 'exportShape')) {
        const sh = val('persist', 'exportShape') || {};
        /* 形状比 carried 更细：`extensions 缺失`（存档面没挂上）与
         *   `extensions 在但没这个键`（档案没挂到存档面）是两条不同的路，判据必须能分开点名。 */
        isTrue(problems, 'persist.exportShape.hasPayload', sh.hasPayload);
        isTrue(problems, 'persist.exportShape.hasExtensions', sh.hasExtensions);
        const ks = sh.extKeys;
        if (!Array.isArray(ks) || ks.indexOf('lonshaDossierState') < 0) {
            problems.push('collectExport 的 extensions 里没有 lonshaDossierState：' + JSON.stringify(ks || null).slice(0, 200));
        }
    }
    /* inject：紧预算如实交代 / 焦点优先 / 松预算不省 / 空档空块 */
    if (need('inject', 'tight')) {
        const t = val('inject', 'tight') || {};
        if (!(t.dropped > 0)) problems.push('紧预算下 dropped 不是正数：' + JSON.stringify(t.dropped));
        if (t.hasOmissionLine !== true) problems.push('块尾没有如实交代省略条数（静默截断）');
    }
    if (need('inject', 'focusFirst')) isTrue(problems, 'inject.focusFirst', val('inject', 'focusFirst'));
    if (need('inject', 'loose')) {
        const l = val('inject', 'loose') || {};
        eq(problems, 'inject.loose.dropped', l.dropped, 0);
    }
    if (need('inject', 'empty')) {
        const e = val('inject', 'empty') || {};
        if (e.text !== '') problems.push('空档产出了非空块：' + JSON.stringify(String(e.text).slice(0, 80)));
        isTrue(problems, 'inject.empty.isEmpty', e.isEmpty);
    }

    return { ok: problems.length === 0, problems, blocks: BLOCKS.slice(), checkedKeys };
}
