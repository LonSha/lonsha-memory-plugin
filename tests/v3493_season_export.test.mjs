// tests/v3493_season_export.test.mjs — 换季存档继承包（Markdown + SillyTavern 世界书）
// 第四项缝合（memograph 四项能力的最后一项）：吸收 seasonExport.ts 的**机制**：
//   章节优先的剧情总览 / 实体频次排序 / 认知差与未回收伏笔分节 /
//   世界书条目结构（uid·key·comment·content·constant·selective·order·position）。
//   不照搬它的 ProjectedGraph（Map 形态）与硬编码 40 上限：这里做一层归一（Map/数组都收），
//   上限可注入。
//
// ★ 本文件不写任何版本号字面（同 v3491/v3492 的教训）：G 段运行时读宿主再互比。
//
// 覆盖：
//   A 归一面（Map/数组都收、脏输入不抛、纯函数不改入参、清洗脏串）
//   B 总览面（★ 只用 ok 章节；stale 绝不上正文；退化要明说；两者皆无要如实说"暂无"）
//   C 实体面（频次排序 + 并列稳定、上限可注入、只看未作废的 STATE）
//   D 认知差/伏笔面（★ 只导仍有效的；三类 gap；伏笔按楼层升序）
//   E 世界书面（★ uid 与键一致、key 空跳过并计数、key 去重、条目 0 常驻、结构字段齐）
//   F 截断面（超长截断并留痕、cut 如实计数）
//   G 回执面（字数/条数/跳过/截断都要有名字）
//   H 边界面（无 require/IO/网络、字面挂载、导出冻结、模块与宿主同版、extra_js 在册）
//   I 第七入口 `/lonsha-season`（依赖缺失 failed、md/worldinfo 回执、章节披露、脏子命令抛）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const HERE = path.dirname(new URL(import.meta.url).pathname);
const ROOT = path.resolve(HERE, '..');
const requireFromHere = createRequire(import.meta.url);
const S = requireFromHere(path.join(ROOT, 'season-export.js'));
const PI = requireFromHere(path.join(ROOT, 'public-interface.js'));
const SRC = fs.readFileSync(path.join(ROOT, 'season-export.js'), 'utf8');
const IDX_SRC = fs.readFileSync(path.join(ROOT, 'index.js'), 'utf8');
const MANIFEST = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
function versionOfIndex() {
    const m = /const VERSION\s*=\s*'([^']+)'/.exec(IDX_SRC);
    return m ? m[1] : '';
}
/** 一份可复用的「上一季存档」：两条事件（一条高 salience 且带未回收伏笔）、两个实体、四条边。 */
function seasonGraph() {
    return {
        events: [
            {
                id: 'E1', floorId: 3, salience: 0.9, atom: '甲提出结盟', modality: 'FACT',
                actorIds: ['N1'], targetIds: ['N2'],
                openLoop: { status: 'open', description: '盟约到底签不签', triggerCondition: '下次见面' }
            },
            { id: 'E2', floorId: 7, salience: 0.4, atom: '乙拒绝', modality: 'FACT', actorIds: ['N2'], targetIds: [] },
            {
                id: 'E3', floorId: 11, salience: 0.8, atom: '甲发现乙已另立盟', modality: 'BELIEF',
                actorIds: ['N1'], targetIds: ['N2'],
                openLoop: { status: 'closed', description: '已回收', triggerCondition: '' }
            }
        ],
        entities: [
            { id: 'N1', name: '甲', kind: 'person', aliases: ['阿甲'], summary: '盟主' },
            { id: 'N2', name: '乙', kind: 'person', aliases: [], summary: '边境将领' }
        ],
        edges: [
            { fromId: 'N1', toId: 'N2', kind: 'MISBELIEVES', label: '以为乙会同意' },
            { fromId: 'N1', toId: 'N2', kind: 'CONCEALS', label: '藏了刀', invalidAtFloor: 9 },
            { fromId: 'N1', toId: 'N2', kind: 'STATE', label: '伤势', detail: '重伤' },
            { fromId: 'N1', toId: 'N2', kind: 'STATE', label: '住所', detail: '旧营', invalidAtFloor: 10 },
            { fromId: 'N2', toId: 'N1', kind: 'UNAWARE_OF', label: '不知道甲换了立场' }
        ]
    };
}
function okChapter(extra) {
    return Object.assign({
        id: 'CH_0_12', floorStart: 0, floorEnd: 12, title: '结盟谈判', storyTimeSpan: '第三日',
        summary: '甲提出结盟，乙拒绝，双方改谈条件。', netStateChanges: ['关系：甲→乙 转为待定'], status: 'ok'
    }, extra || {});
}
/* ══════════════════════════ A. 归一面 ══════════════════════════ */
test('v3493 A1. Map 与数组都收（本仓传数组，memograph 传 Map —— 归一写在模块里）', () => {
    const arr = seasonGraph();
    const asMap = {
        events: new Map(arr.events.map((e) => [e.id, e])),
        entities: new Map(arr.entities.map((e) => [e.id, e])),
        edges: new Map(arr.edges.map((e, i) => [String(i), e]))
    };
    assert.deepStrictEqual(S.rankEntities(asMap).map((e) => e.id), S.rankEntities(arr).map((e) => e.id),
        '两种形态必须得到同样的排序结果');
    assert.strictEqual(S.gapsOf(asMap).length, S.gapsOf(arr).length);
    assert.strictEqual(S.openLoopsOf(asMap).length, S.openLoopsOf(arr).length);
});

test('v3493 A2. 脏输入一律不抛：null/数字/字符串/缺字段', () => {
    for (const g of [null, undefined, 0, 'x', [], {}, { events: 'no' }, { events: [null, 1, 'a'] }]) {
        assert.doesNotThrow(() => S.buildHandoverMarkdown(g, null), 'Markdown：' + JSON.stringify(g));
        assert.doesNotThrow(() => S.buildWorldInfoJson(g, undefined), '世界书：' + JSON.stringify(g));
        assert.doesNotThrow(() => S.rankEntities(g));
        assert.doesNotThrow(() => S.gapsOf(g));
        assert.doesNotThrow(() => S.openLoopsOf(g));
    }
    assert.strictEqual(S.buildWorldInfoJson(null).entries, 1, '空图谱也要有那条常驻总览（否则导入的是空世界书）');
});

test('v3493 A3. 纯函数：不改入参（排序用的是副本）', () => {
    const g = seasonGraph();
    const snap = JSON.stringify(g);
    S.buildHandoverMarkdown(g, [okChapter()]);
    S.buildWorldInfoJson(g, [okChapter()]);
    S.rankEntities(g);
    S.openLoopsOf(g);
    assert.strictEqual(JSON.stringify(g), snap, '★ 导出不得就地排序/改写调用方数据');
});

test('v3493 A4. 脏串清洗：undefined / NaN / [object Object] 不得漏进产物', () => {
    const g = {
        events: [{ id: 'E1', floorId: 1, salience: 0.9, atom: undefined, modality: undefined, actorIds: ['N1'] }],
        entities: [{ id: 'N1', name: '甲', kind: 'weird', aliases: [undefined, ''], summary: undefined }],
        edges: []
    };
    const md = S.buildHandoverMarkdown(g, []);
    const wi = S.buildWorldInfoJson(g, []);
    assert.ok(!/\bundefined\b|\bNaN\b|\[object Object\]/.test(md + wi.json), '产物里不得出现内部变量痕迹');
    assert.match(md, /未注明|无/, '缺字段要写成"未注明/无"，而不是留空');
});
/* ══════════════════════════ B. 总览面 ══════════════════════════ */
test('v3493 B1. ★ 只用 status===\'ok\' 的章节；stale/invalid 一个字都不能上正文', () => {
    const stale = okChapter({ id: 'CH_A', title: '旧章', summary: '过期结论：盟约已签', status: 'stale' });
    const bad = okChapter({ id: 'CH_B', title: '坏章', summary: '过期结论：乙已死', status: 'invalid' });
    const out = S.overviewOf(seasonGraph(), [okChapter(), stale, bad]);
    assert.match(out, /结盟谈判/);
    assert.ok(!/过期结论/.test(out), '★ stale 章节是旧摘要，拿去冒充新剧情是最坏的失败模式');
    assert.ok(!/旧章|坏章/.test(out));
});

test('v3493 B2. 章节按楼层升序排（叙事顺序，不是数组顺序）', () => {
    const out = S.overviewOf(seasonGraph(), [okChapter({ floorStart: 20, floorEnd: 30, title: '后章' }), okChapter({ floorStart: 0, floorEnd: 10, title: '前章' })]);
    assert.ok(out.indexOf('前章') < out.indexOf('后章'), '实：' + out);
});

test('v3493 B3. 没有 ok 章节 ⇒ 退化到高 salience 事件，且**明说**这是退化', () => {
    const out = S.overviewOf(seasonGraph(), [okChapter({ status: 'stale' })]);
    assert.match(out, /暂无有效章节/, '★ 必须说清这是退化，不能假装是章节');
    assert.match(out, /甲提出结盟/, 'salience 0.9 应进退化列表');
    assert.match(out, /甲发现乙已另立盟/, 'salience 0.8 也应进');
    assert.ok(!/乙拒绝/.test(out), 'salience 0.4 低于门槛 0.7，不该进');
});

test('v3493 B4. 门槛与条数可注入；两者皆无时如实说"暂无"', () => {
    const lowBar = S.overviewOf(seasonGraph(), [], { salienceFloor: 0.3 });
    assert.match(lowBar, /乙拒绝/, '门槛降到 0.3 时低分事件应进');
    const one = S.overviewOf(seasonGraph(), [], { maxFallbackEvents: 1 });
    assert.strictEqual((one.match(/^- 楼层/gm) || []).length, 1, '条数上限必须生效');
    assert.match(S.overviewOf({ events: [] }, []), /暂无有效章节或重要事件/, '空档必须说"暂无"，不能返回空串');
});

test('v3493 B5. 章节正文带时间跨度与净状态变化（这两项决定下一季能不能接上）', () => {
    const out = S.overviewOf(seasonGraph(), [okChapter()]);
    assert.match(out, /时间跨度：第三日/);
    assert.match(out, /净状态变化：关系：甲→乙 转为待定/);
    const noChange = S.overviewOf(seasonGraph(), [okChapter({ netStateChanges: [] })]);
    assert.match(noChange, /净状态变化：无/, '没有净变化要写"无"，不能整行消失');
});
/* ══════════════════════════ C. 实体面 ══════════════════════════ */
test('v3493 C1. 频次排序：出场多在前；并列按名字升序（并列必须有确定顺序）', () => {
    const g = {
        events: [
            { id: 'E1', floorId: 1, actorIds: ['B'], targetIds: ['C'] },
            { id: 'E2', floorId: 2, actorIds: ['B'], targetIds: [] }
        ],
        entities: [{ id: 'A', name: '甲' }, { id: 'B', name: '乙' }, { id: 'C', name: '丙' }],
        edges: []
    };
    const ids = S.rankEntities(g).map((e) => e.id);
    assert.strictEqual(ids[0], 'B', '出现两次的必须排第一，实：' + ids.join(','));
    /* 并列按**码位**升序：'丙' U+4E19 < '甲' U+7532，所以 C 在 A 前。
     *   为什么不用 localeCompare：它随宿主 ICU 版本变，同一份档在两台机器上会导出
     *   不同的条目顺序，用户会以为"导出结果不稳定"。码位序虽然不合语感，但确定。 */
    assert.deepStrictEqual(ids.slice(1), ['C', 'A'], '并列按码位升序，实：' + ids.slice(1).join(','));
    assert.deepStrictEqual(S.rankEntities(g).map((e) => e.id), ids, '★ 同一输入两次排序必须一致');
});

test('v3493 C2. 实体上限可注入，默认 40', () => {
    assert.strictEqual(S.MAX_ENTITIES, 40);
    const g = { events: [], entities: Array.from({ length: 60 }, (_, i) => ({ id: 'N' + i, name: '名' + i })), edges: [] };
    assert.strictEqual(S.rankEntities(g).length, 40, '默认上限必须生效');
    assert.strictEqual(S.rankEntities(g, 5).length, 5, '上限必须可注入');
    assert.strictEqual(S.rankEntities(g, 0).length, 1, '上限 0 也至少留 1 个（否则导出空包）');
});

test('v3493 C3. 当前有效状态：只取未作废的 STATE，且不把认知差混进来', () => {
    const block = S.entityBlock(seasonGraph(), { id: 'N1', name: '甲', kind: 'person', aliases: ['阿甲'], summary: '盟主' });
    assert.match(block, /种类：角色/, 'person 必须映射成中文种类');
    assert.match(block, /别名：阿甲/);
    assert.match(block, /- 甲 → 乙：伤势；重伤/, '未作废的 STATE 要进当前状态');
    assert.ok(!/住所/.test(block), '★ invalidAtFloor 已作废的 STATE 不得当成"当前状态"');
    assert.ok(!/以为乙会同意/.test(block), '认知差不属于"当前状态"（它在单独一节）');
});

test('v3493 C4. 无名字实体仍能成节（占位用 id），但不会因此丢数据', () => {
    const g = seasonGraph();
    const md = S.buildHandoverMarkdown(g, [], {});
    assert.match(md, /### 甲/);
    const unnamed = S.buildHandoverMarkdown({ events: [], entities: [{ id: 'X1', name: '', kind: 'item' }], edges: [] }, []);
    assert.match(unnamed, /### X1/, '无名实体用 id 占位（正文不能整节消失）');
    assert.match(unnamed, /种类：物品/);
});
/* ══════════════════════════ D. 认知差/伏笔面 ══════════════════════════ */
test('v3493 D1. ★ 只导仍有效的认知差（invalidAtFloor 已作废的必须排除）', () => {
    const gaps = S.gapsOf(seasonGraph()).map((e) => e.kind);
    assert.deepStrictEqual(gaps.sort(), ['MISBELIEVES', 'UNAWARE_OF'], '实：' + gaps.join(','));
    assert.ok(!gaps.includes('CONCEALS'), '★ 已作废的"隐瞒"写进新档 = 把"她早知道了"当成"她不知道"');
});

test('v3493 D2. invalidAtFloor: null 视为有效；三类 gap 都要有中文标签', () => {
    const g = { events: [], entities: [], edges: [{ fromId: 'A', toId: 'B', kind: 'CONCEALS', label: '藏信', invalidAtFloor: null }] };
    assert.deepStrictEqual(S.gapsOf(g).length, 1, 'null 与 undefined 同义（都是"未作废"）');
    assert.deepStrictEqual(Object.keys(S.GAP_LABELS).sort(), ['CONCEALS', 'MISBELIEVES', 'UNAWARE_OF']);
    assert.match(S.sectionsOf(g, []).gaps, /隐瞒：.*藏信/);
});

test('v3493 D3. 未回收伏笔：只取 open，按楼层升序', () => {
    const loops = S.openLoopsOf(seasonGraph());
    assert.strictEqual(loops.length, 1, 'closed 的不能算未回收');
    assert.strictEqual(loops[0].id, 'E1');
    const many = {
        events: [
            { id: 'L2', floorId: 20, openLoop: { status: 'open', description: '晚' } },
            { id: 'L1', floorId: 5, openLoop: { status: 'open', description: '早' } }
        ], entities: [], edges: []
    };
    assert.deepStrictEqual(S.openLoopsOf(many).map((e) => e.id), ['L1', 'L2'], '按楼层升序＝叙事顺序');
});

test('v3493 D4. 伏笔正文写清触发条件与来源楼层；未注明也要说"未注明"', () => {
    const out = S.sectionsOf(seasonGraph(), []).loops;
    assert.match(out, /盟约到底签不签/);
    assert.match(out, /触发条件：下次见面/);
    assert.match(out, /来源楼层：3/);
    const bare = S.sectionsOf({ events: [{ id: 'L', floorId: 2, openLoop: { status: 'open', description: 'x' } }], entities: [], edges: [] }, []).loops;
    assert.match(bare, /触发条件：未注明/, '缺触发条件要显式写"未注明"（否则下一季没法判断何时回收）');
});
/* ══════════════════════════ E. 世界书面 ══════════════════════════ */
test('v3493 E1. 结构合法：entries 是对象、每条字段齐全、uid 与键严格一致', () => {
    const wi = S.buildWorldInfoJson(seasonGraph(), [okChapter()]);
    const obj = JSON.parse(wi.json);
    assert.ok(obj && typeof obj.entries === 'object' && !Array.isArray(obj.entries), 'entries 必须是对象');
    const keys = Object.keys(obj.entries);
    assert.ok(keys.length >= 3, '条目 0 + 两个实体，实：' + keys.join(','));
    for (const k of keys) {
        const e = obj.entries[k];
        assert.strictEqual(String(e.uid), k, '★ uid 必须与键一致（否则导入后顺序错乱、再导出一次就分叉）');
        for (const f of ['key', 'keysecondary', 'comment', 'content', 'constant', 'selective', 'disable', 'order', 'position']) {
            assert.ok(f in e, '条目缺字段 ' + f + '：' + k);
        }
        assert.ok(Array.isArray(e.key) && Array.isArray(e.keysecondary), 'key 必须是数组');
        assert.strictEqual(typeof e.content, 'string');
        assert.ok(e.content.length > 0, '内容不得为空串（空条目在 ST 里显示为飘红）');
    }
});

test('v3493 E2. 条目 0 是常驻总览（constant + 不过滤），实体条目按名字触发', () => {
    const obj = JSON.parse(S.buildWorldInfoJson(seasonGraph(), [okChapter()]).json);
    assert.strictEqual(obj.entries['0'].constant, true, '条目 0 必须常驻（否则新档第一轮根本看不到总览）');
    assert.strictEqual(obj.entries['0'].selective, false);
    assert.deepStrictEqual(obj.entries['0'].key, [], '常驻条目不需要关键词');
    const ent = Object.keys(obj.entries).filter((k) => k !== '0').map((k) => obj.entries[k]);
    assert.ok(ent.every((e) => e.constant === false && e.selective === true), '实体条目要按关键词触发');
    const jia = ent.filter((e) => e.comment === '甲')[0];
    assert.deepStrictEqual(jia.key, ['甲', '阿甲'], 'key 必须含名字与别名（实：' + JSON.stringify(jia.key) + '）');
    assert.ok(jia.order > 100, '实体条目排在总览之后（order 递增）');
});

test('v3493 E3. ★ key 为空的实体整条跳过并**计数**（僵尸条目永不触发）', () => {
    const g = seasonGraph();
    g.entities.push({ id: 'N3', name: '', kind: 'concept', aliases: [], summary: '无名概念' });
    const wi = S.buildWorldInfoJson(g, []);
    assert.strictEqual(wi.skipped, 1, '★ 必须报出跳过了几个，而不是静默丢');
    const obj = JSON.parse(wi.json);
    assert.ok(!Object.keys(obj.entries).some((k) => obj.entries[k].comment === 'N3'), '无名实体不得成为条目');
    assert.ok(Object.keys(obj.entries).every((k) => obj.entries[k].key.length > 0 || k === '0'),
        '除常驻总览外，任何条目的 key 都不能为空');
});

test('v3493 E4. key 去重、去空、去空白；同名别名不重复触发', () => {
    const g = { events: [], entities: [{ id: 'A', name: '甲', aliases: ['甲', '  ', '阿甲', '阿甲'] }], edges: [] };
    const obj = JSON.parse(S.buildWorldInfoJson(g, []).json);
    assert.deepStrictEqual(obj.entries['1'].key, ['甲', '阿甲'], '实：' + JSON.stringify(obj.entries['1'].key));
});

test('v3493 E5. 实体条目里带上**与它相关**的伏笔与认知差（不是全量倾倒）', () => {
    const obj = JSON.parse(S.buildWorldInfoJson(seasonGraph(), [okChapter()]).json);
    const jia = Object.keys(obj.entries).map((k) => obj.entries[k]).filter((e) => e.comment === '甲')[0];
    assert.match(jia.content, /盟约到底签不签/, '甲参与的伏笔要带上');
    assert.match(jia.content, /以为乙会同意/, '甲相关的认知差要带上');
    const yi = Object.keys(obj.entries).map((k) => obj.entries[k]).filter((e) => e.comment === '乙')[0];
    assert.match(yi.content, /不知道甲换了立场/, '乙自己那条 UNAWARE_OF 要出现在乙的条目里');
    assert.ok(!/藏了刀/.test(jia.content + yi.content), '★ 已作废的 CONCEALS 不得出现在任何条目里');
});
/* ══════════════════════════ F. 截断面 ══════════════════════════ */
test('v3493 F1. 超长内容截断并留痕，cut 如实累计（不静默丢）', () => {
    const longSummary = '细节'.repeat(2000);
    const g = { events: [], entities: [{ id: 'A', name: '甲', summary: longSummary }], edges: [] };
    const wi = S.buildWorldInfoJson(g, [], { maxEntryChars: 200 });
    assert.ok(wi.cut > 0, '必须报出截断了多少字');
    const obj = JSON.parse(wi.json);
    assert.match(obj.entries['1'].content, /已截断 \d+ 字/, '★ 截断必须在正文里留痕（静默丢会让作者以为本来就没有）');
    assert.ok(obj.entries['1'].content.length <= 200 + 40, '截断后长度必须收敛');
});

test('v3493 F2. 上限有地板值（注入 1 也不会把内容截成空）', () => {
    const wi = S.buildWorldInfoJson(seasonGraph(), [], { maxEntryChars: 1 });
    const obj = JSON.parse(wi.json);
    assert.ok(obj.entries['1'].content.length > 20, '上限过低时必须收回到地板值，否则所有条目都变空串');
    assert.ok(wi.cut > 0);
});
/* ══════════════════════════ G. 回执面 ══════════════════════════ */
test('v3493 G1. 回执把字数/条数/跳过/截断都写出来', () => {
    const md = S.buildHandoverMarkdown(seasonGraph(), [okChapter()]);
    const wi = S.buildWorldInfoJson(seasonGraph(), [okChapter()]);
    const line = S.receiptOf(md, wi);
    assert.match(line, /换季包 \d+ 字/);
    assert.match(line, /世界书 \d+ 条/);
    assert.ok(line.length < 200, '回执必须是一行');
    const withSkip = S.receiptOf(md, { entries: 2, skipped: 3, cut: 120 });
    assert.match(withSkip, /跳过 3 个无名字实体/);
    assert.match(withSkip, /截断 120 字/);
    assert.doesNotThrow(() => S.receiptOf(null, null), 'null 也不能抛');
});
/* ══════════════════════════ H. 边界面 ══════════════════════════ */
test('v3493 H1. 零依赖、零 IO、零网络、零定时器（纯函数模块）', () => {
    assert.ok(!/\brequire\s*\(/.test(SRC), '★ 不得 require');
    assert.ok(!/\bimport\s+/.test(SRC), '不得用 ESM import');
    assert.ok(!/localStorage|indexedDB|IDBDatabase/.test(SRC), '★ 持久层归宿主');
    assert.ok(!/\bfetch\s*\(|XMLHttpRequest/.test(SRC), '★ 请求通道归宿主');
    assert.ok(!/setTimeout|setInterval/.test(SRC), '不得引入定时器');
    assert.ok(!/writeFile|readFileSync|\bfs\./.test(SRC), '★ 落盘归宿主导出面板（本模块只算不写）');
    assert.ok(!/Blob|download/i.test(SRC), '不得自己造下载通道（那是宿主的事，也是本模块不许碰的边界）');
});

test('v3493 H2. 挂载用字面 globalThis.LonShaSeasonExport，且同时支持 CommonJS', () => {
    assert.ok(/globalThis\.LonShaSeasonExport\s*=/.test(SRC), '★ 挂载点必须写成字面 globalThis.LonShaSeasonExport');
    assert.ok(/typeof module === 'object' && module\.exports/.test(SRC), '必须支持 CommonJS（测试要 require 它）');
});

test('v3493 H3. 导出冻结且集合稳定；上限常量是行为契约', () => {
    assert.ok(Object.isFrozen(S), '★ 导出对象必须冻结');
    assert.deepStrictEqual(Object.keys(S).sort(), [
        'GAP_LABELS', 'KIND_LABELS', 'MAX_ENTITIES', 'MAX_ENTRY_CHARS', 'MAX_FALLBACK_EVENTS', 'SALIENCE_FLOOR',
        'VERSION', 'buildHandoverMarkdown', 'buildWorldInfoJson', 'entityBlock', 'gapsOf', 'openLoopsOf',
        'overviewOf', 'rankEntities', 'receiptOf', 'sectionsOf'
    ], '导出集合变化即接口变化，必须显式改这里');
    assert.ok(Object.isFrozen(S.GAP_LABELS) && Object.isFrozen(S.KIND_LABELS));
    assert.strictEqual(S.MAX_ENTRY_CHARS, 1500);
    assert.strictEqual(S.SALIENCE_FLOOR, 0.7);
});

test('v3493 H4. 模块版本与宿主同版（同版新增：本模块不单独抬版）', () => {
    assert.match(versionOfIndex(), /^[0-9]+[.][0-9]+[.][0-9]+$/, 'index.js 版本形态非法：' + versionOfIndex());
    assert.strictEqual(S.VERSION, versionOfIndex(), '实：' + S.VERSION + ' !! ' + versionOfIndex());
});

test('v3493 H5. manifest.extra_js 登记 season-export.js（否则宿主不装载）', () => {
    const list = MANIFEST.extra_js || [];
    assert.ok(list.includes('season-export.js'), '★ extra_js 未登记 season-export.js');
    assert.ok(list.includes('chapter-arc.js'), '上一件 chapter-arc.js 也必须仍在册（换季包的章节来源）');
});
/* ══════════════════════════ I. 第七入口 ══════════════════════════ */
function fakeParser() {
    const rec = { objects: [], plain: [] };
    return {
        rec,
        parser: {
            addCommandObject(o) { rec.objects.push(o); },
            addCommand(name, cb, aliases, help) { rec.plain.push({ name, callback: cb, aliases, help }); }
        }
    };
}
function emptyReport() { return { season: { state: 'absent', reason: null, path: null } }; }
function depsFor(chapters, extra) {
    const f = fakeParser();
    return Object.assign({
        seasonModule: () => S,
        arcSourcesOf: () => seasonGraph(),
        arcChapters: () => chapters,
        dynamicImport: async () => ({ SlashCommandParser: f.parser }),
        _fake: f
    }, extra || {});
}
async function armSeason(deps) {
    const rep = emptyReport();
    await PI.registerSeasonExport(rep, deps);
    const f = deps._fake;
    const o = f.rec.objects[0] || f.rec.plain[0];
    return { rep, fn: o ? o.callback : null, f };
}

test('v3493 I1. 依赖缺失 ⇒ failed + 指名，且绝不抛', async () => {
    for (const [deps, want] of [[{}, /season-export\.js 未加载/], [{ seasonModule: () => S }, /arcSourcesOf/]]) {
        const rep = emptyReport();
        await assert.doesNotReject(() => PI.registerSeasonExport(rep, Object.assign({ dynamicImport: async () => ({}) }, deps)));
        assert.strictEqual(rep.season.state, 'failed');
        assert.match(String(rep.season.reason), want);
    }
});

test('v3493 I2. md 子命令：报字数 + 章节披露 + 预览 + 明说「只算不写」', async () => {
    const { rep, fn } = await armSeason(depsFor([okChapter(), okChapter({ id: 'X', title: '旧', status: 'stale' })]));
    assert.strictEqual(rep.season.state, 'ready', '实：' + rep.season.reason);
    const out = fn({}, []);
    assert.match(out, /换季继承包（Markdown）：\d+ 字/);
    assert.match(out, /章节：可用 1 \/ 共 2（1 条非 ok 未进包/);
    assert.match(out, /结盟谈判/);
    assert.match(out, /只算不写/, '★ 必须说清它没有落盘（否则用户以为文件已生成）');
    assert.match(out, /用法/);
});

test('v3493 I3. worldinfo 子命令：报条数/跳过/截断与条目清单；无章节时如实说暂无', async () => {
    const { fn } = await armSeason(depsFor([]));
    const out = fn({}, ['worldinfo']);
    assert.match(out, /世界书 JSON）：\d+ 字节 \/ \d+ 条/);
    assert.match(out, /章节：暂无（总览将退化为重要事件列表）/);
    assert.match(out, /条目：0=/, '条目清单要能看出编号与注释');
    assert.match(out, /实体 key 全部非空/);
    assert.match(out, /无截断/);
    assert.match(fn({}, ['wi']), /世界书 JSON/, 'wi 是 worldinfo 的别名（少打几个字不算错）');
});

test('v3493 I4. 脏子命令必须抛给人看（静默返回提示 = 让用户以为跑过了）', async () => {
    const { fn } = await armSeason(depsFor([]));
    assert.throws(() => fn({}, ['nope']), /未知子命令/);
});

test('v3493 I5. 注册路径与接线：命令名带 NS 前缀、两种 parser 都兜、register() 真调用', async () => {
    const { f } = await armSeason(depsFor([], { makeCommandObject: (p) => ({ name: p.name, callback: (a, u) => 'ok' }) }));
    assert.strictEqual(f.rec.objects.length, 1, '有 makeCommandObject 时必须优先走对象路径');
    assert.strictEqual(f.rec.objects[0].name, PI.NS + '-season');
    const fl = fakeParser();
    delete fl.parser.addCommandObject;
    const { rep, fn } = await armSeason(depsFor([], { _fake: fl, dynamicImport: async () => ({ SlashCommandParser: fl.parser }) }));
    assert.strictEqual(rep.season.path, 'addCommand', '旧宿主必须落到 addCommand 并留痕');
    assert.strictEqual(typeof fn, 'function');
    assert.strictEqual(typeof PI.registerSeasonExport, 'function', '★ 必须导出（register 带幂等标记）');
    const piSrc = fs.readFileSync(path.join(ROOT, 'public-interface.js'), 'utf8');
    assert.ok(/await registerSeasonExport\(report, deps\);/.test(piSrc), 'register() 里必须真的调用第七入口');
    assert.ok(/换季包=\$\{rep\?\.season\?\.state/.test(IDX_SRC), '注册日志必须报第七入口状态（坏了没人知道等于没接）');
    assert.ok(/seasonModule: \(\) => \{[\s\S]{0,200}window\.LonShaSeasonExport/.test(IDX_SRC),
        '★ 宿主必须用字面 window.LonShaSeasonExport 认领（扫描器只认字面）');
});