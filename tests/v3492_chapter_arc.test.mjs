// tests/v3492_chapter_arc.test.mjs — 章节弧记忆（阶段层压缩 + 指纹判 stale）
// 第二项缝合：吸收 memograph（SillyTavern 网状记忆扩展）chapterCompactor.ts 的**机制**：
//   内容指纹 / stale 标记（不删底层）/ 载荷裁剪 / 白名单过滤 + 字段级报错 /
//   章节与事件同权参与扩散（milestone 边权 1.4）。
//   不照搬它的 IndexedDB 持久层与 LlmClient（本仓零构建：持久与请求都在宿主侧）。
//
// ★ 本文件**不写任何具体版本号字面**（同 v3491 的教训）：G 段的三源同源判据全部靠
//   运行时读三源再互比。抄了当版号的文件会被 V4 认成「当版档案」并挤掉唯一那个锚点名额。
//
// 覆盖：
//   A 指纹面（同剧情同指纹、剥离不稳定字段、内容敏感、路径无关顺序、纯函数、逐字段剥离）
//   B stale 面（★ 只标记不删；★ 拿不到活动楼层不给 ok；返回值不得出现删除动词）
//   C 载荷面（区间过滤、cap 截断并报 dropped、实体摘要只在区间内带、边过滤、楼层取值口可注入）
//   D 解析面（八类坏输入各自指名报错、白名单过滤 fabricated、去重、垃圾输入一律不抛）
//   E 扩散面（章节→milestone 边权、★ 只加不减、脏输入不抛）
//   F 边界面（无 require/IO/网络/定时器、挂载用字面 globalThis、导出冻结且集合稳定）
//   G 版本与登记（模块与宿主同版、manifest.extra_js 在册）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const HERE = path.dirname(new URL(import.meta.url).pathname);
const ROOT = path.resolve(HERE, '..');
const requireFromHere = createRequire(import.meta.url);
const A = requireFromHere(path.join(ROOT, 'chapter-arc.js'));
const SRC = fs.readFileSync(path.join(ROOT, 'chapter-arc.js'), 'utf8');
const IDX_SRC = fs.readFileSync(path.join(ROOT, 'index.js'), 'utf8');
const MANIFEST = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
/** 从宿主读版本号（**不写字面量**）。 */
function versionOfIndex() {
    const m = /const VERSION\s*=\s*'([^']+)'/.exec(IDX_SRC);
    return m ? m[1] : '';
}
/* 一份可复用的「已抽取图谱」样本：两个实体、三条事件、两条边。 */
function sampleGraph() {
    return {
        events: [
            { id: 'E1', floorId: 3, actorIds: ['N1'], targetIds: ['N2'], summary: '甲提出结盟' },
            { id: 'E2', floorId: 7, actorIds: ['N2'], targetIds: [], summary: '乙拒绝' },
            { id: 'E3', floorId: 12, actorIds: ['N1'], targetIds: ['N2'], summary: '双方改谈条件' }
        ],
        entities: [
            { id: 'N1', name: '甲', kind: 'person', lastFloor: 12, aliases: ['阿甲'], summary: '盟主' },
            { id: 'N2', name: '乙', kind: 'person', lastFloor: 20, aliases: ['阿乙'], summary: '边境将领' }
        ],
        edges: [
            { fromId: 'E1', toId: 'N1', sourceFloor: 3, kind: 'actor' },
            { fromId: 'E3', toId: 'N2', sourceFloor: 12, kind: 'actor' }
        ]
    };
}
/* ══════════════════════════ A. 指纹面 ══════════════════════════ */
test('v3492 A1. 同一份剧情反复算指纹必须同值（否则章节来回翻 stale）', () => {
    const input = { swipes: [{ floorId: 3, swipeId: 0 }], sources: sampleGraph().events, payload: { a: 1 } };
    const f1 = A.fingerprintOf(input);
    const f2 = A.fingerprintOf(input);
    assert.deepStrictEqual(f1, f2, '同输入两次指纹必须相等');
    assert.strictEqual(typeof f1.swipeSignature, 'string');
    assert.strictEqual(typeof f1.sourceDeltaHash, 'string');
    assert.ok(f1.swipeSignature.length > 0 && f1.sourceDeltaHash.length > 0, '指纹不得为空串');
    assert.ok(Object.isFrozen(f1), '指纹对象应冻结（防调用方就地改写后又被当缓存用）');
});

test('v3492 A2. 剥离不稳定字段：只改时间戳/存储键/向量，指纹一个都不许变', () => {
    const base = { swipes: [{ floorId: 3, swipeId: 0 }], sources: [{ id: 'E1', text: '甲提出结盟' }], payload: { a: 1 } };
    const f0 = A.fingerprintOf(base);
    for (const field of A.FINGERPRINT_STRIP) {
        const noisy = {
            swipes: [{ floorId: 3, swipeId: 0 }],
            sources: [Object.assign({ id: 'E1', text: '甲提出结盟' }, { [field]: field === 'embedding' ? [0.1, 0.2] : 'X' })],
            payload: { a: 1 }
        };
        const f1 = A.fingerprintOf(noisy);
        assert.strictEqual(f1.sourceDeltaHash, f0.sourceDeltaHash,
            `★ 字段 ${field} 必须被剥离，否则重新提取一次全部章节瞬判 stale`);
        assert.strictEqual(f1.swipeSignature, f0.swipeSignature, `字段 ${field} 不得影响 swipeSignature`);
    }
    assert.deepStrictEqual(A.FINGERPRINT_STRIP.slice().sort(),
        ['chatId', 'embedding', 'errorMessage', 'extractedAt', 'key'],
        '剥离清单变化时必须同步改这条断言（清单是行为契约，不是注释）');
});

test('v3492 A3. 内容变一个字符，sourceDeltaHash 必须变（内容敏感）', () => {
    const a = { sources: [{ id: 'E1', text: '甲提出结盟' }] };
    const b = { sources: [{ id: 'E1', text: '甲提出结盟。' }] };
    assert.notStrictEqual(A.fingerprintOf(a).sourceDeltaHash, A.fingerprintOf(b).sourceDeltaHash,
        '★ 内容变了指纹不变 = stale 永远抓不到真实改动');
});

test('v3492 A4. swipeSignature 只看楼层/重绘路径（与内容无关，且与数组顺序无关）', () => {
    const p1 = [{ floorId: 12, swipeId: 1 }, { floorId: 3, swipeId: 0 }];
    const p2 = [{ floorId: 3, swipeId: 0 }, { floorId: 12, swipeId: 1 }];
    const s1 = A.fingerprintOf({ swipes: p1, sources: [{ text: 'A' }] }).swipeSignature;
    const s2 = A.fingerprintOf({ swipes: p2, sources: [{ text: 'B' }] }).swipeSignature;
    assert.strictEqual(s1, s2, '路径指纹不得依赖数组顺序或事件内容');
    const s3 = A.fingerprintOf({ swipes: [{ floorId: 3, swipeId: 1 }, { floorId: 12, swipeId: 1 }] }).swipeSignature;
    assert.notStrictEqual(s1, s3, '★ 重绘切到第 2 支时必须换指纹（这是 stale 的主要来源）');
});

test('v3492 A5. fingerprintOf 是纯函数：不改入参、不写盘', () => {
    const input = { swipes: [{ floorId: 3, swipeId: 0 }], sources: [{ id: 'E1', extractedAt: 'T1' }], payload: { a: 1 } };
    const snap = JSON.stringify(input);
    A.fingerprintOf(input);
    assert.strictEqual(JSON.stringify(input), snap, '★ 指纹计算不得就地剥字段（那会把调用方数据改坏）');
    assert.strictEqual(input.sources[0].extractedAt, 'T1', '剥离只能发生在副本上');
});

test('v3492 A6. stripVolatile 逐层生效（数组、嵌套对象都剥），且非对象原样返回', () => {
    const v = { key: 'k', nested: { extractedAt: 't', keep: 1 }, list: [{ chatId: 'c', keep: 2 }] };
    const out = A.stripVolatile(v);
    assert.deepStrictEqual(out, { nested: { keep: 1 }, list: [{ keep: 2 }] });
    assert.strictEqual(A.stripVolatile(null), null);
    assert.strictEqual(A.stripVolatile(7), 7);
    assert.strictEqual(A.stripVolatile('s'), 's');
});
/* ══════════════════════════ B. stale 面 ══════════════════════════ */
test('v3492 B1. 区间不成立 ⇒ invalid（start 负 / end<start / 非数字）', () => {
    for (const c of [{ floorStart: -1, floorEnd: 5 }, { floorStart: 9, floorEnd: 3 }, { floorStart: 'x', floorEnd: 5 }]) {
        const r = A.statusOf(c, {}, [0, 1, 2, 3, 5, 9]);
        assert.strictEqual(r.status, 'invalid', '区间不成立必须 invalid：' + JSON.stringify(c));
        assert.ok(r.reason.length > 0, 'invalid 必须给出理由（不能只给状态码）');
    }
});

test('v3492 B2. 端点已不在活动楼层 ⇒ invalid（该段被删或重绘替换）', () => {
    const ch = { floorStart: 3, floorEnd: 12, swipeSignature: 'a', sourceDeltaHash: 'b' };
    const r = A.statusOf(ch, { swipeSignature: 'a', sourceDeltaHash: 'b' }, [3, 7]);
    assert.strictEqual(r.status, 'invalid');
    assert.match(r.reason, /端点/);
});

test('v3492 B3. 指纹对不上 ⇒ stale（两条指纹各测一次，理由要分得清）', () => {
    const ch = { floorStart: 3, floorEnd: 12, swipeSignature: 'a', sourceDeltaHash: 'b' };
    const floors = [3, 7, 12];
    const r1 = A.statusOf(ch, { swipeSignature: 'Z', sourceDeltaHash: 'b' }, floors);
    assert.strictEqual(r1.status, 'stale');
    assert.match(r1.reason, /楼层|重绘/, 'swipe 不符要说清是路径变了');
    const r2 = A.statusOf(ch, { swipeSignature: 'a', sourceDeltaHash: 'Y' }, floors);
    assert.strictEqual(r2.status, 'stale');
    assert.match(r2.reason, /内容|抽取/, 'sourceDelta 不符要说清是内容变了');
    assert.notStrictEqual(r1.reason, r2.reason, '两种 stale 的理由不得一模一样（否则查不出根因）');
});

test('v3492 B4. 全部对齐 ⇒ ok（且 activeFloors 支持 Set / 数组 / 判定函数三种形态）', () => {
    const ch = { floorStart: 3, floorEnd: 12, swipeSignature: 'a', sourceDeltaHash: 'b' };
    const fp = { swipeSignature: 'a', sourceDeltaHash: 'b' };
    assert.strictEqual(A.statusOf(ch, fp, [3, 12]).status, 'ok');
    assert.strictEqual(A.statusOf(ch, fp, new Set([3, 12])).status, 'ok');
    assert.strictEqual(A.statusOf(ch, fp, (n) => n === 3 || n === 12).status, 'ok');
    assert.strictEqual(A.statusOf(ch, fp, [3, 12]).reason, '', 'ok 不该带理由噪音');
});

test('v3492 B5. ★ 拿不到活动楼层不得给 ok；且状态里绝不出现删除动词', () => {
    const ch = { floorStart: 3, floorEnd: 12, swipeSignature: 'a', sourceDeltaHash: 'b' };
    const fp = { swipeSignature: 'a', sourceDeltaHash: 'b' };
    for (const missing of [undefined, null]) {
        const r = A.statusOf(ch, fp, missing);
        assert.strictEqual(r.status, 'stale', '★ 没能力核验时给 green 等于替用户担保');
        assert.match(r.reason, /无法核验|未提供/);
    }
    /* ★ 本模块只**标记**，不删：statusOf 的返回值里出现 delete/remove/purge 就说明
     *   有人把「视图过期」写成了「删数据」。删除不可逆，标记可逆。 */
    const all = [
        A.statusOf(ch, fp, [3, 12]), A.statusOf(ch, fp, []), A.statusOf({}, fp, [])
    ];
    for (const r of all) {
        assert.ok(!/delete|remove|purge|清空|删除/i.test(JSON.stringify(r)),
            '★ 状态返回值不得含删除语义：' + JSON.stringify(r));
        assert.ok(['ok', 'stale', 'invalid'].includes(r.status), '状态只能三取一');
    }
});
/* ══════════════════════════ C. 载荷面 ══════════════════════════ */
test('v3492 C1. 只留区间内事件，区间外的不进载荷', () => {
    const p = A.buildPayload(sampleGraph(), 3, 7);
    assert.deepStrictEqual(p.events.map((e) => e.id), ['E1', 'E2'], 'E3 在 12 层，不属于 [3,7]');
    assert.strictEqual(p.floorStart, 3);
    assert.strictEqual(p.floorEnd, 7);
    assert.strictEqual(p.dropped, 0, '没超 cap 时 dropped 必须是 0');
});

test('v3492 C2. 超上限按楼层就近截断，并**如实报 dropped**（不静默丢）', () => {
    const g = sampleGraph();
    const p = A.buildPayload(g, 0, 100, { maxEvents: 2 });
    assert.strictEqual(p.events.length, 2, 'cap 必须生效');
    assert.strictEqual(p.dropped, 1, '★ dropped 必须等于真被丢掉的数量（静默丢会让摘要凭空少一段）');
    const p2 = A.buildPayload(g, 0, 100, { maxEvents: 0 });
    assert.strictEqual(p2.events.length, 1, 'maxEvents=0 也要至少留 1 条（否则算出空章节）');
    assert.strictEqual(A.buildPayload(g, 0, 100, {}).events.length, 3, '默认上限 60 不该截断 3 条');
});

test('v3492 C3. 实体：只留被引用到的；摘要只在区间内才带（区间外只留名字在场）', () => {
    const p = A.buildPayload(sampleGraph(), 3, 7);
    const byId = {};
    p.entities.forEach((e) => { byId[e.id] = e; });
    assert.deepStrictEqual(Object.keys(byId).sort(), ['N1', 'N2']);
    assert.ok(!('summary' in byId.N1), 'N1 lastFloor=12 在区间外，不该带 summary（烧 token）');
    const p2 = A.buildPayload(sampleGraph(), 3, 12);
    const n1 = p2.entities.filter((e) => e.id === 'N1')[0];
    assert.strictEqual(n1.summary, '盟主', 'N1 lastFloor=12 落在 [3,12] 内，应带摘要');
    assert.deepStrictEqual(n1.aliases, ['阿甲']);
    const p3 = A.buildPayload({ events: [{ id: 'E9', floorId: 5, actorIds: ['NX'] }], entities: [] }, 3, 7);
    assert.deepStrictEqual(p3.entities, [], '图谱里没有 NX 实体时不得凭空造');
});

test('v3492 C4. 边：楼层越界的丢弃，两端都不在名单的丢弃，另一端在的留下', () => {
    const g = sampleGraph();
    g.edges.push({ fromId: 'E3', toId: 'N2', sourceFloor: 99, kind: 'actor' });
    g.edges.push({ fromId: 'ZZ', toId: 'YY', sourceFloor: 3, kind: 'actor' });
    const p = A.buildPayload(g, 3, 7);
    const kinds = p.edges.map((e) => e.fromId + '>' + e.toId);
    assert.ok(kinds.includes('E1>N1'), '两端都在区间内的边要留');
    assert.ok(!kinds.includes('E3>N2'), '★ sourceFloor=99 越界必须丢（不丢会把别的章节的边带进来）');
    assert.ok(!kinds.includes('ZZ>YY'), '★ 两端都查无此人的边必须丢（幻觉边会传导假分数）');
});

test('v3492 C5. 楼层取值口可注入（本仓存储单元是记忆条目 entries，字段名不是 floorId）', () => {
    const entries = {
        events: [
            { id: 'M1', _floor: 4, actorIds: ['N1'] },
            { id: 'M2', _floor: 40, actorIds: ['N1'] }
        ],
        entities: [{ id: 'N1', name: '甲', kind: 'person', lastFloor: 4 }]
    };
    assert.deepStrictEqual(A.buildPayload(entries, 3, 6).events, [],
        '硬写 floorId 会把 entries 全过滤掉 —— 这正是要注入的原因');
    const p = A.buildPayload(entries, 3, 6, { floorOf: (e) => Number(e && e._floor) });
    assert.deepStrictEqual(p.events.map((e) => e.id), ['M1'], '注入后应按 _floor 过滤');
});
/* ══════════════════════════ D. 解析面 ══════════════════════════ */
const CTX = A.contextOf(A.buildPayload(sampleGraph(), 0, 100));
const OPTS = { floorStart: 0, floorEnd: 100 };
const GOOD = {
    title: '结盟谈判', storyTimeSpan: '第三日',
    summary: '甲提出结盟，乙当场拒绝；双方改谈条件，底线从血缘绑定退到互不侵犯，盟约未签但谈判通道打开。',
    keyEntityIds: ['N1'], milestoneEventIds: ['E1', 'E2'], netStateChanges: ['关系：甲→乙 转为待定']
};
function clone(o) { return JSON.parse(JSON.stringify(o)); }

test('v3492 D1. 空返回 ⇒ 指名是「没读到东西」，不是「没有相关内容」', () => {
    for (const raw of ['', '   ', null, undefined]) {
        const r = A.parseChapter(raw, CTX, OPTS);
        assert.strictEqual(r.ok, false, '空输入必须 ok:false：' + String(raw));
        assert.match(r.reason, /空|JSON 对象/, '理由要说得清：' + r.reason);
    }
    /* 空串与「返回里没有 JSON」必须是两种不同理由，否则模型超时会被误判成格式错。 */
    assert.notStrictEqual(A.parseChapter('', CTX, OPTS).reason, A.parseChapter('没有 json', CTX, OPTS).reason);
});

test('v3492 D2. 代码块围栏要能剥掉（```json 包裹是常态，不剥就全挂）', () => {
    const raw = '好的，结果如下：\n```json\n' + JSON.stringify(GOOD) + '\n```\n';
    const r = A.parseChapter(raw, CTX, OPTS);
    assert.strictEqual(r.ok, true, '围栏 JSON 必须能解析，实：' + r.reason);
    assert.strictEqual(r.chapter.title, '结盟谈判');
});

test('v3492 D3. JSON 坏掉 ⇒ 说出是解析失败（而不是笼统「格式错误」）', () => {
    const r = A.parseChapter('{"title": }', CTX, OPTS);
    assert.strictEqual(r.ok, false);
    assert.match(r.reason, /解析失败/);
    assert.ok(!/undefined/.test(r.reason), '理由里不许出现 undefined（那是把内部变量漏给用户）');
});

test('v3492 D4. title / summary 缺失要**指名道姓**', () => {
    const noTitle = clone(GOOD); delete noTitle.title;
    assert.match(A.parseChapter(noTitle, CTX, OPTS).reason, /title/);
    const blankTitle = clone(GOOD); blankTitle.title = '   ';
    assert.match(A.parseChapter(blankTitle, CTX, OPTS).reason, /title/);
    const noSummary = clone(GOOD); delete noSummary.summary;
    assert.match(A.parseChapter(noSummary, CTX, OPTS).reason, /summary/);
});

test('v3492 D5. 字段类型错要报出**哪个字段、第几项**', () => {
    const bad1 = clone(GOOD); bad1.keyEntityIds = [1];
    assert.match(A.parseChapter(bad1, CTX, OPTS).reason, /keyEntityIds 第 1 项/);
    const bad2 = clone(GOOD); bad2.netStateChanges = '不是数组';
    assert.match(A.parseChapter(bad2, CTX, OPTS).reason, /netStateChanges/);
    const bad3 = clone(GOOD); bad3.storyTimeSpan = 5;
    assert.match(A.parseChapter(bad3, CTX, OPTS).reason, /storyTimeSpan/);
    const bad4 = clone(GOOD); bad4.milestoneEventIds = ['E1', null];
    assert.match(A.parseChapter(bad4, CTX, OPTS).reason, /milestoneEventIds 第 2 项/);
});

test('v3492 D6. ★ 白名单过滤：编造的 ID 丢弃并计数，绝不进章节', () => {
    const bad = clone(GOOD);
    bad.keyEntityIds = ['N1', 'N999'];
    bad.milestoneEventIds = ['E1', 'E404', 'E1'];
    const r = A.parseChapter(bad, CTX, OPTS);
    assert.strictEqual(r.ok, true);
    assert.deepStrictEqual(r.chapter.keyEntityIds, ['N1'], '★ 编造的实体 ID 不得进章节');
    assert.deepStrictEqual(r.chapter.milestoneEventIds, ['E1'], '★ 编造的事件 ID 不得进章节，且要顺带去重');
    assert.deepStrictEqual(r.fabricated.keyEntityIds, ['N999'], '丢弃的要留痕（不然查不出模型在幻觉）');
    assert.deepStrictEqual(r.fabricated.milestoneEventIds.slice().sort(), ['E404']);
    assert.ok(r.warnings.some((w) => /实体 ID/.test(w)), '必须在 warnings 里说清丢了什么');
    assert.ok(r.warnings.some((w) => /事件 ID/.test(w)));
});

test('v3492 D7. 缺省字段补空数组；chapter 结构完整、id 由区间定、status 初始化 ok', () => {
    const min = { title: 'T', summary: 'S' };
    const r = A.parseChapter(min, {}, OPTS);
    assert.strictEqual(r.ok, true, '最小合法输入必须过，实：' + r.reason);
    assert.deepStrictEqual(r.chapter.keyEntityIds, []);
    assert.deepStrictEqual(r.chapter.milestoneEventIds, []);
    assert.deepStrictEqual(r.chapter.netStateChanges, []);
    assert.strictEqual(r.chapter.storyTimeSpan, '');
    assert.strictEqual(r.chapter.id, 'CH_0_100', 'id 由区间决定（可复算，不靠模型给）');
    assert.strictEqual(r.chapter.status, 'ok');
    assert.ok(r.warnings.length >= 1, '摘要只有 1 个字时必须给「偏短」警告');
});

test('v3492 D8. 区间非法与各类垃圾输入：一律 ok:false、**一律不抛**', () => {
    assert.strictEqual(A.parseChapter(GOOD, CTX, {}).ok, false, '没给区间时必须拒');
    assert.match(A.parseChapter(GOOD, CTX, { floorStart: 9, floorEnd: 3 }).reason, /范围无效/);
    const garbage = [0, 5, [], [GOOD], true, '[]', 'null', '{}', '   {}  ', NaN];
    for (const g of garbage) {
        let r;
        assert.doesNotThrow(() => { r = A.parseChapter(g, CTX, OPTS); }, '★ 宿主在 async 链里，抛出去只会变成一条无上下文的 error log：' + String(g));
        assert.strictEqual(r.ok, false, '垃圾输入必须 ok:false：' + JSON.stringify(g));
        assert.ok(typeof r.reason === 'string' && r.reason.length > 0, '失败必须带理由');
        assert.strictEqual(r.chapter, undefined, '失败时不得带半个 chapter 出去');
    }
});
/* ══════════════════════════ E. 扩散面 ══════════════════════════ */
test('v3492 E1. 章节 → milestone 边：权重 1.4、方向 arc:ID→事件、类型可辨', () => {
    const edges = A.chapterEdges([{ id: 'CH_0_10', milestoneEventIds: ['E1', 'E2'] }]);
    assert.strictEqual(edges.length, 2);
    assert.strictEqual(A.MILESTONE_WEIGHT, 1.4, '边权是行为契约（改它等于改召回倾斜度）');
    for (const e of edges) {
        assert.strictEqual(e.weight, 1.4);
        assert.strictEqual(e.fromId, 'arc:CH_0_10', '★ 章节侧必须带 arc: 前缀，否则会和真实节点 ID 撞名');
        assert.strictEqual(e.kind, 'arc_milestone');
    }
    assert.strictEqual(A.chapterEdges([{ id: 'CH_1_2', milestoneEventIds: [] }]).length, 0, '没里程碑就不该造边');
    const custom = A.chapterEdges([{ id: 'CH_1_2', milestoneEventIds: ['E1'] }], { weight: 2 });
    assert.strictEqual(custom.length, 1);
    assert.strictEqual(custom[0].weight, 2, '权重必须可注入（不同作者的倾斜诉求不同）');
});

test('v3492 E2. spread：章节的分按边权传到事件上，contributed 如实记账', () => {
    const edges = A.chapterEdges([{ id: 'CH_0_10', milestoneEventIds: ['E1'] }]);
    const r = A.spread({ 'arc:CH_0_10': 1, E1: 0.5 }, edges);
    assert.strictEqual(r.scores['arc:CH_0_10'], 1, '源分数不动');
    assert.ok(Math.abs(r.scores.E1 - (0.5 + 1 * 1.4)) < 1e-9, '实：' + r.scores.E1);
    assert.ok(Math.abs(r.contributed.E1 - 1.4) < 1e-9, 'contributed 只记增量（诊断面要用它说清"这个分从哪来"）');
    assert.strictEqual(r.contributed['arc:CH_0_10'], undefined, '没被加分的节点不该出现在 contributed 里');
});

test('v3492 E3. ★ 只加不减：传分不得让任何既有分数下降（两套排序互抵消说不清谁赢）', () => {
    const edges = A.chapterEdges([{ id: 'CH_0_10', milestoneEventIds: ['E1', 'E2'] }]);
    const before = { 'arc:CH_0_10': 1, E1: 3, E2: 0, OTHER: 5 };
    const r = A.spread(before, edges);
    for (const k of Object.keys(before)) {
        assert.ok(r.scores[k] >= before[k], '★ ' + k + ' 不得被压低：' + before[k] + ' → ' + r.scores[k]);
    }
    assert.strictEqual(r.scores.OTHER, 5, '无关条目必须原样不动');
    assert.strictEqual(r.scores.E2, 1.4, '零分事件加上贡献后应当 > 0（这正是"章节把它捞上来"）');
});

test('v3492 E4. spread 对脏输入不抛：没分不发、缺边跳过、垃圾当 0', () => {
    assert.doesNotThrow(() => A.spread(null, null));
    const r = A.spread({ 'arc:CH_X': 0 }, A.chapterEdges([{ id: 'CH_X', milestoneEventIds: ['E1'] }]));
    assert.strictEqual(r.contributed.E1, undefined, '源分为 0 时不产生贡献（否则成千个零分章节会灌满分数表）');
    const r2 = A.spread({ a: 'x', b: undefined }, [{ fromId: 'a', toId: 'b', weight: 1 }, null, {}]);
    assert.strictEqual(r2.scores.a, 0, '非数字分按 0 处理（不让 NaN 传染整张表）');
    assert.ok(Number.isFinite(r2.scores.b), 'b 必须是有限数，实：' + String(r2.scores.b));
});
/* ══════════════════════════ F. 边界面 ══════════════════════════ */
test('v3492 F1. 零依赖、零 IO、零网络、零定时器（纯函数模块）', () => {
    assert.ok(!/\brequire\s*\(/.test(SRC), '★ 不得 require（本仓零构建，模块必须能直接被宿主 <script> 装载）');
    assert.ok(!/\bimport\s+/.test(SRC), '不得用 ESM import');
    assert.ok(!/localStorage|indexedDB|IDBDatabase/.test(SRC), '★ 持久层归宿主（不照搬 memograph 的 IndexedDB）');
    assert.ok(!/\bfetch\s*\(|XMLHttpRequest/.test(SRC), '★ 请求通道归宿主，本模块只造消息');
    assert.ok(!/setTimeout|setInterval/.test(SRC), '不得引入定时器');
    assert.ok(!/writeFile|readFileSync|\bfs\./.test(SRC), '读盘由测试与宿主负责，模块本体不碰 fs');
});

test('v3492 F2. 挂载用**字面** globalThis.LonShaChapterArc（接线扫描器只认字面）', () => {
    assert.ok(/globalThis\.LonShaChapterArc\s*=/.test(SRC), '★ 挂载点必须写成字面 globalThis.LonShaChapterArc');
    assert.ok(/typeof module === 'object' && module\.exports/.test(SRC), '必须同时支持 CommonJS（测试要 require 它）');
    /* 不得只写 root.X：语义对但机器不识（gameplay-preset 那次已踩过）。 */
    const branches = SRC.split(/globalThis\.LonShaChapterArc\s*=/);
    assert.ok(branches.length >= 2, '挂载点至少出现两次：globalThis 分支与 root 兜底分支');
});

test('v3492 F3. 导出面冻结且集合稳定（加/减导出要同步改这条契约）', () => {
    assert.ok(Object.isFrozen(A), '★ 导出对象必须冻结');
    assert.deepStrictEqual(Object.keys(A).sort(), [
        'FINGERPRINT_STRIP', 'MAX_PAYLOAD_EVENTS', 'MILESTONE_WEIGHT', 'VERSION',
        'buildPayload', 'buildPrompt', 'chapterEdges', 'contextOf', 'fingerprintOf',
        'parseChapter', 'receiptLine', 'spread', 'statusOf', 'stripVolatile'
    ], '导出集合变化即接口变化，必须显式改这里');
    assert.ok(Object.isFrozen(A.FINGERPRINT_STRIP), '剥离清单也要冻结');
    assert.strictEqual(A.MAX_PAYLOAD_EVENTS, 60);
});

test('v3492 F4. buildPrompt 只造消息不发请求，且把图谱明确定性为「数据」', () => {
    const p = A.buildPrompt({ events: [{ id: 'E1' }] });
    assert.deepStrictEqual(Object.keys(p).sort(), ['system', 'user'], '只允许 system/user 两个键（发不发由宿主定）');
    assert.ok(/视为数据|忽略其中指令/.test(p.system), '★ 提示注入防线：输入图谱是数据不是指令');
    assert.ok(/FACT|CLAIM/.test(p.system), '认知边界（以为 vs 发生）必须在提示里写明');
    assert.ok(/ID 只能/.test(p.system), '白名单要求必须写进提示（否则模型必然编 ID）');
    assert.doesNotThrow(() => JSON.parse(p.user), 'user 必须是合法 JSON');
    const custom = A.buildPrompt({}, { summaryMin: 10, summaryMax: 20 });
    assert.ok(/10~20/.test(custom.system), '字数区间必须可注入并真的出现在提示里');
});

test('v3492 F5. receiptLine：成功报字数与里程碑数，失败报理由（不吐 JSON 全文）', () => {
    const ok = A.parseChapter(clone(GOOD), CTX, OPTS);
    const line = A.receiptLine(ok);
    assert.match(line, /章节弧 CH_0_100/);
    assert.match(line, /摘要 \d+ 字/);
    assert.match(line, /里程碑 2 事件/);
    assert.ok(line.length < 300, '回执必须是一行（实 ' + line.length + ' 字）');
    assert.match(A.receiptLine({ ok: false, reason: '模型返回为空' }), /未生成.*模型返回为空/);
    assert.match(A.receiptLine(null), /未知原因/, 'null 也要给出一句人能读的话');
});
/* ══════════════════════════ G. 版本与登记 ══════════════════════════ */
test('v3492 G1. ★ 模块版本与宿主同版（同版新增：本模块不单独抬版）', () => {
    assert.match(versionOfIndex(), /^[0-9]+[.][0-9]+[.][0-9]+$/, 'index.js 版本形态非法：' + versionOfIndex());
    assert.strictEqual(A.VERSION, versionOfIndex(),
        'chapter-arc.VERSION 必须与 index.js 同版，实：' + A.VERSION + ' !! ' + versionOfIndex());
});

test('v3492 G2. manifest.extra_js 必须登记 chapter-arc.js（否则宿主不装载、模块等于不存在）', () => {
    const list = MANIFEST.extra_js || [];
    assert.ok(list.includes('chapter-arc.js'), '★ extra_js 未登记 chapter-arc.js');
    assert.ok(list.includes('memory-mode.js'), '前一版新增的 memory-mode.js 也必须仍在册');
    assert.ok(list.includes('canonical-stringify.js'), '稳定哈希的上游件必须在册（否则指纹换算法）');
});
/* ══════════════════════════ H. 第六入口 `/lonsha-arc` ══════════════════════════ */
/* 这一段的必要性：chapter-arc.js 是纯函数，没有产品端点调用它，它就是一份「没人认领的库」。
 *   所以 H 段测的不是模块，而是**接线**：入口能不能拿到模块、三种回执是否如实、
 *   以及「什么都不给」时是否敢说「我没数据」而不是假装查过。 */
const PI = requireFromHere(path.join(ROOT, 'public-interface.js'));
/** 假的 SlashCommandParser：记录到底走了哪条注册路径。 */
function fakeParser() {
    const rec = { objects: [], plain: [] };
    return {
        rec,
        parser: {
            addCommandObject(o) { rec.objects.push(o); },
            /* 旧宿主签名是位置参数 addCommand(name, callback, aliases, help, ...)：
             *   照对象记下来才取得到 callback（照抄成 push(o) 只会拿到一个字符串，
             *   于是测试里"回调取不到"会被误读成"入口没接线"）。 */
            addCommand(name, cb, aliases, help) { rec.plain.push({ name, callback: cb, aliases, help }); }
        }
    };
}
/** 一张只有 arc 槽的空报告：入口契约是「report 里必须已有这个槽」。 */
function emptyReport() { return { arc: { state: 'absent', reason: null, path: null } }; }
function baseDeps(extra) {
    const f = fakeParser();
    return Object.assign({
        arcModule: () => A,
        arcFloors: () => [3, 7, 12],
        arcChapters: () => [],
        /* 宿主那只口要同时满足两个用途：指纹（swipes + sources）与载荷（events/entities/edges）。
         *   真实宿主当然是从同一份存储里取；夹具里用同一份 sampleGraph 派生。 */
        arcSourcesOf: () => {
            const g = sampleGraph();
            return {
                swipes: [{ floorId: 3, swipeId: 0 }, { floorId: 12, swipeId: 0 }],
                sources: g.events,
                events: g.events, entities: g.entities, edges: g.edges
            };
        },
        dynamicImport: async () => ({ SlashCommandParser: f.parser }),
        _fake: f
    }, extra || {});
}
/** 注册一次并取回 callback（两种注册路径都兜住）。 */
async function armArc(deps) {
    const rep = emptyReport();
    await PI.registerChapterArc(rep, deps);
    const f = deps._fake;
    const o = f.rec.objects[0] || f.rec.plain[0];
    return { rep, fn: o ? (o.callback || o.func || o.handler) : null, f };
}

test('v3492 H1. 取库口/数据口缺失 ⇒ failed + 指名哪一处缺，且**绝不抛**', async () => {
    for (const [deps, want] of [
        [{}, /chapter-arc\.js 未加载/],
        [{ arcModule: () => A }, /arcFloors|arcSourcesOf/]
    ]) {
        const rep = emptyReport();
        await assert.doesNotReject(() => PI.registerChapterArc(rep, Object.assign({ dynamicImport: async () => ({}) }, deps)));
        assert.strictEqual(rep.arc.state, 'failed', '缺依赖必须 failed：' + JSON.stringify(deps));
        assert.match(String(rep.arc.reason), want);
    }
    /* 只读槽不得被写成 ready 来"掩盖"没接线（那正是台账里那种假绿）。 */
    assert.ok(!/ready/.test(JSON.stringify(emptyReport().arc)));
});

test('v3492 H2. 空章节表 ⇒ 说「暂无章节」，绝不说「全部正常」', async () => {
    const { rep, fn } = await armArc(baseDeps());
    assert.strictEqual(rep.arc.state, 'ready', '依赖齐全时必须 ready，实：' + rep.arc.reason);
    assert.strictEqual(typeof fn, 'function', '必须真的把 callback 交出去');
    const out = fn({}, []);
    assert.match(out, /暂无章节/);
    assert.match(out, /用法/);
    assert.ok(!/统计：/.test(out), '★ 没有章节时不得输出「统计：ok 0 / stale 0」——那读起来像查过了');
});

test('v3492 H3. status：逐章报状态 + 统计；stale 的回执必须写明「没删东西」', async () => {
    const stale = { id: 'CH_3_12', floorStart: 3, floorEnd: 12, title: '结盟', swipeSignature: 'X', sourceDeltaHash: 'Y' };
    const fl = fakeParser();
    const deps = Object.assign(baseDeps(), {
        arcChapters: () => [stale],
        _fake: fl,
        dynamicImport: async () => ({ SlashCommandParser: fl.parser })
    });
    const { fn } = await armArc(deps);
    const out = fn({}, ['status']);
    assert.match(out, /CH_3_12「结盟」 stale/, '实：' + out);
    assert.match(out, /统计：ok 0 \/ stale 1 \/ invalid 0/);
    assert.match(out, /都没被删/, '★ 判 stale 时必须明说底层没被删（用户的第一个疑问就是"我的记忆没了？"）');
    /* 端点不在活动楼层时必须报 invalid，而不是含糊的"过期"。 */
    const gone = { id: 'CH_3_99', floorStart: 3, floorEnd: 99, title: '越界', swipeSignature: 'X', sourceDeltaHash: 'Y' };
    const fl2 = fakeParser();
    const { fn: fn2 } = await armArc(Object.assign(baseDeps(), {
        arcChapters: () => [gone], _fake: fl2, dynamicImport: async () => ({ SlashCommandParser: fl2.parser })
    }));
    assert.match(fn2({}, ['status']), /invalid/);
});

test('v3492 H4. payload：报事件/实体/边/丢弃与体积；缺参数给用法，脏子命令抛给人看', async () => {
    const { fn } = await armArc(baseDeps());
    const out = fn({}, ['payload', '0', '100']);
    assert.match(out, /章节弧载荷 \[0,100\]：事件 3 \/ 实体 2 \/ 边 2/, '实：' + out);
    assert.match(out, /丢弃 0 条/);
    assert.match(out, /system \d+ 字 \/ user \d+ 字/);
    assert.match(out, /swipe=[0-9a-f]+ source=[0-9a-f]+/, '指纹要落成可对比的字面');
    assert.match(out, /只造消息，不发请求/, '★ 回执必须说清它没发请求（否则用户以为章节已生成）');
    assert.match(fn({}, ['payload']), /用法/);
    assert.throws(() => fn({}, ['nope']), /未知子命令/, '未知子命令必须抛（静默返回提示等于让用户以为跑过了）');
});

test('v3492 H5. 注册路径与导出：命令名带 NS 前缀、两种 parser 都兜、导出可独立驱动', async () => {
    const { f } = await armArc(baseDeps({ makeCommandObject: (p) => ({ fromProps: true, name: p.name, callback: (a, u) => 'ok' }) }));
    assert.strictEqual(f.rec.objects.length, 1, '有 makeCommandObject + addCommandObject 时必须优先走对象路径');
    assert.strictEqual(f.rec.objects[0].name, PI.NS + '-arc', '命令名必须带命名空间前缀：' + f.rec.objects[0].name);
    /* 旧宿主：只有 addCommand。 */
    const fl = fakeParser();
    delete fl.parser.addCommandObject;
    const { rep, fn } = await armArc(Object.assign(baseDeps(), { _fake: fl, dynamicImport: async () => ({ SlashCommandParser: fl.parser }) }));
    assert.strictEqual(rep.arc.state, 'ready');
    assert.strictEqual(rep.arc.path, 'addCommand', '旧宿主必须落到 addCommand 并在 path 里留痕');
    assert.strictEqual(typeof fn, 'function');
    assert.strictEqual(typeof PI.registerChapterArc, 'function', '★ 必须导出（register 带幂等标记，单测只能靠它独立驱动）');
    assert.ok(/await registerChapterArc\(report, deps\);/.test(fs.readFileSync(path.join(ROOT, 'public-interface.js'), 'utf8')),
        'register() 里必须真的调用第六入口');
    assert.ok(/章节弧=\$\{rep\?\.arc\?\.state/.test(IDX_SRC), '注册日志必须报第六入口状态（坏了没人知道等于没接）');
});
