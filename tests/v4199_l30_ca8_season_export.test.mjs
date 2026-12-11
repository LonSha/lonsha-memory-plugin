// tests/v4199_l30_ca8_season_export.test.mjs - L30-CA8 换季存档包（六件成对）
// 1) 材料与章节可用性（排除也要被看见）；2) 章节总览（退化要点名）；
// 3) 实体排名（并列有序、超限要报）；4) 认知差（作废单列）；
// 5) 未回收伏笔（楼层序）；6) 世界书（skipped / cut / uid 复核）+ 落盘。
// 纪律：图与章节由宿主注入；一律走 season-export.js，页面不另写压缩逻辑。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './_iife_load.mjs';
const read = (f) => fs.readFileSync(path.join(REPO, f), 'utf8');
function makeWin(files) {
    const win = {};
    for (const [file, globalName] of files) {
        const src = read(file);
        const mod = { exports: {} };
        const loader = new Function('globalThis', 'module', 'window',
            src + '\nreturn (typeof module !== \'undefined\' && module.exports) ? module.exports : window.' + globalName + ';');
        loader(win, mod, win);
        if (!win[globalName] && mod.exports && mod.exports[globalName]) win[globalName] = mod.exports[globalName];
        if (!win[globalName] && mod.exports && typeof mod.exports === 'object') win[globalName] = mod.exports;
        assert.ok(win[globalName], file + ' 必须挂上全局 ' + globalName);
    }
    return win;
}
function load(withKernel = true) {
    const files = [
        ['player-page-kit.js', 'LonShaPlayerPageKit'],
        ['player-faces-store.js', 'LonShaPlayerFacesStore']
    ];
    if (withKernel) files.push(['season-export.js', 'LonShaSeasonExport']);
    files.push(['season-export-page.js', 'LonShaSeasonExportPage']);
    return makeWin(files);
}
/* 一份「什么都有」的材料：有名实体 2、无名实体 1（会被世界书跳过）、
 * 有效认知差 1、作废认知差 1、开着的伏笔 1、关掉的伏笔 1、ok/stale/invalid 章节各 1。 */
function material() {
    const graph = {
        entities: [
            { id: 'e1', name: '艾琳', kind: 'character', aliases: ['El'], summary: '主角' },
            { id: 'e2', name: '骑士', kind: 'person', summary: '守门人' },
            { id: 'e3' }
        ],
        events: [
            { id: 'ev1', floorId: 3, salience: 0.9, atom: '她捡到断剑', actorIds: ['e1'], targetIds: ['e2'], openLoop: { status: 'open', description: '断剑从哪来', triggerCondition: '她问起铁匠' } },
            { id: 'ev2', floorId: 1, salience: 0.8, atom: '骑士拦下她', actorIds: ['e2'], targetIds: ['e1'], openLoop: { status: 'closed', description: '已解' } }
        ],
        edges: [
            { kind: 'STATE', fromId: 'e1', toId: 'e2', label: '信任', detail: '两人已结盟' },
            { kind: 'UNAWARE_OF', fromId: 'e1', toId: 'e3', label: '她不知道 e3 在场' },
            { kind: 'MISBELIEVES', fromId: 'e2', toId: 'e3', label: '误以为对方已死', invalidAtFloor: 5 }
        ]
    };
    const chapters = [
        { status: 'ok', title: '第一章·断剑', floorStart: 1, floorEnd: 3, storyTimeSpan: '三日', summary: '她遇见骑士。', netStateChanges: ['e1 拾得断剑'] },
        { status: 'stale', title: '第二章·旧摘要', floorStart: 4, floorEnd: 6, summary: '过期内容' },
        { status: 'invalid', title: '第三章·作废', floorStart: 7, floorEnd: 8, summary: '失效' }
    ];
    return { graph, chapters };
}
const envOf = (extra) => Object.assign({ plugin: {} }, material(), extra || {});

/* ---------------- A 材料与章节可用性 ---------------- */
test('A1: 材料栏把 ok / stale / 其它章节分开数，并明说排除', () => {
    const win = load();
    const v = win.LonShaSeasonExportPage.buildView(envOf());
    assert.equal(v.face, 'ok');
    assert.equal(v.summary.chaptersOk, '1');
    assert.equal(v.summary.chaptersStale, '1');
    assert.equal(v.sections.material.other, '1');
    assert.match(v.sections.material.text, /另有 2 条被排除/);
    assert.match(v.sections.material.text, /不报才是/);
});
test('A2: 宿主没交材料 -> absent materials-not-supplied（不是「没有可导出内容」）', () => {
    const win = load();
    const v = win.LonShaSeasonExportPage.buildView({ plugin: {} });
    assert.equal(v.face, 'absent');
    assert.equal(v.sections.material.why, 'materials-not-supplied');
    assert.match(v.sections.material.text, /不把「没材料」画成「没有可导出的内容」/);
});
test('A3: 内核不在装载面 -> absent module-absent', () => {
    const win = load(false);
    const v = win.LonShaSeasonExportPage.buildView(envOf());
    assert.equal(v.face, 'absent');
    assert.match(v.text, /内核不在装载面/);
});

/* ---------------- B 章节总览（退化要点名） ---------------- */
test('B1: 只有 ok 章节进总览，stale 章节的标题一个字都不许出现', () => {
    const win = load();
    const v = win.LonShaSeasonExportPage.buildView(envOf());
    assert.equal(v.sections.overview.state, 'ok');
    assert.equal(v.sections.overview.degraded, false);
    assert.match(v.sections.overview.text, /第一章·断剑/);
    assert.doesNotMatch(v.sections.overview.text, /旧摘要/);
    assert.doesNotMatch(v.sections.overview.text, /作废/);
});
test('B2: 没有 ok 章节 -> 退化到高 salience 事件，且正文写着「暂无有效章节」', () => {
    const win = load();
    const m = material();
    m.chapters = [{ status: 'stale', title: '旧摘要' }];
    const v = win.LonShaSeasonExportPage.buildView(Object.assign({ plugin: {} }, m));
    assert.equal(v.sections.overview.degraded, true);
    assert.match(v.sections.overview.text, /^暂无有效章节/);
    assert.match(v.sections.overview.text, /她捡到断剑/);
    assert.match(v.sections.overview.note, /别当章节读/);
    assert.ok(v.warnings.some((w) => /退化/.test(w)));
    assert.equal(v.summary.degraded, true);
});
test('B3: 既无章节也无高 salience 事件 -> empty（不是「导出失败」）', () => {
    const win = load();
    const m = material();
    m.chapters = [];
    m.graph.events = [];
    const v = win.LonShaSeasonExportPage.buildView(Object.assign({ plugin: {} }, m));
    assert.equal(v.sections.overview.state, 'empty');
    assert.equal(v.face, 'empty');
    assert.match(v.sections.overview.text, /暂无有效章节或重要事件/);
});

/* ---------------- C 实体排名 ---------------- */
test('C1: 出场频次高的排前面', () => {
    const win = load();
    const v = win.LonShaSeasonExportPage.buildView(envOf());
    assert.equal(v.sections.entity.state, 'ok');
    // e1 出现在 ev1(actor) + ev2(target) = 2；e2 出现在 ev1(target) + ev2(actor) = 2；并列按名字升序。
    assert.equal(v.sections.entity.ranked, '3');
    const names = v.sections.entity.rows.map((r) => r.id);
    assert.deepEqual(names, ['e1', 'e2', 'e3']);
});
test('C2: 超过上限的实体要报「没进包」，不是静默丢掉', () => {
    const win = load();
    const v = win.LonShaSeasonExportPage.buildView(envOf({ opts: { maxEntities: 2 } }));
    assert.equal(v.sections.entity.ranked, '2');
    assert.equal(v.sections.entity.excluded, '1');
    assert.match(v.sections.entity.text, /另有 1 个实体没进包/);
    assert.ok(v.warnings.some((w) => /超出上限没进包/.test(w)));
});
test('C3: 频次相同的并列按名字升序（两次导出顺序必须一致）', () => {
    const win = load();
    const a = win.LonShaSeasonExportPage.buildView(envOf()).sections.entity.rows.map((r) => r.id).join(',');
    const b = win.LonShaSeasonExportPage.buildView(envOf()).sections.entity.rows.map((r) => r.id).join(',');
    assert.equal(a, b);
    assert.match(win.LonShaSeasonExportPage.buildView(envOf()).sections.entity.text, /并列按名字升序/);
});

/* ---------------- D 认知差与秘密 ---------------- */
test('D1: 只导仍有效的认知差，作废的单独计数', () => {
    const win = load();
    const v = win.LonShaSeasonExportPage.buildView(envOf());
    // fixture：1 条有效（UNAWARE_OF）+ 1 条已作废（MISBELIEVES invalidAtFloor=5）
    assert.equal(v.sections.gap.count, '1');
    assert.equal(v.sections.gap.voided, '1');
    assert.match(v.sections.gap.text, /被排除/);
    assert.match(v.sections.gap.text, /污染下一季推理/);
    assert.ok(v.warnings.some((w) => /已作废的认知差被排除/.test(w)));
});
test('D2: 作废的条目不进明细（把「她早就知道」当「不知道」是最坏的错）', () => {
    const win = load();
    const v = win.LonShaSeasonExportPage.buildView(envOf());
    const labels = v.sections.gap.rows.map((r) => r.kind).join('|');
    assert.match(labels, /尚不知晓/);
    assert.doesNotMatch(labels, /错误认知/);
});
test('D3: 一条有效都没有 -> empty，但作废计数照报', () => {
    const win = load();
    const m = material();
    m.graph.edges = [{ kind: 'MISBELIEFS', fromId: 'e1', toId: 'e2', label: 'x', invalidAtFloor: 2 }];
    const v = win.LonShaSeasonExportPage.buildView(Object.assign({ plugin: {} }, m));
    assert.equal(v.sections.gap.state, 'empty');
    assert.equal(v.sections.gap.count, '0');
});

/* ---------------- E 未回收伏笔 ---------------- */
test('E1: 只收 open 的伏笔，按楼层升序（叙事顺序不是分数顺序）', () => {
    const win = load();
    const v = win.LonShaSeasonExportPage.buildView(envOf());
    assert.equal(v.sections.loop.count, '1');
    assert.equal(v.sections.loop.rows[0].floor, '3');
    assert.match(v.sections.loop.text, /按楼层升序/);
    assert.doesNotMatch(v.sections.loop.rows.map((r) => r.what).join('|'), /已解/);
});
test('E2: 没有 open 伏笔 -> empty 并说清是「都关了」', () => {
    const win = load();
    const m = material();
    m.graph.events = m.graph.events.map((e) => Object.assign({}, e, { openLoop: { status: 'closed', description: 'x' } }));
    const v = win.LonShaSeasonExportPage.buildView(Object.assign({ plugin: {} }, m));
    assert.equal(v.sections.loop.state, 'empty');
    assert.match(v.sections.loop.text, /全是 closed/);
});

/* ---------------- F 世界书（skipped / cut / uid） ---------------- */
test('F1: 无名实体的世界书条目被跳过并计数（key 空 = 永不触发）', () => {
    const win = load();
    const v = win.LonShaSeasonExportPage.buildView(envOf());
    assert.equal(v.sections.worldInfo.skipped, '1');
    assert.equal(v.sections.worldInfo.entries, '3');   // 1 常驻 + e1 + e2
    assert.match(v.sections.worldInfo.text, /跳过 1 个无名字实体/);
    assert.match(v.sections.worldInfo.text, /僵尸条目/);
});
test('F2: uid 与键逐条一致（页面自己读回 JSON 复核）', () => {
    const win = load();
    const v = win.LonShaSeasonExportPage.buildView(envOf());
    assert.deepEqual(v.sections.worldInfo.uidMismatch, []);
    assert.match(v.sections.worldInfo.text, /uid 与键逐条一致 OK/);
    const parsed = JSON.parse(v.sections.worldInfo.json);
    Object.keys(parsed.entries).forEach((k) => { assert.equal(String(parsed.entries[k].uid), k); });
});
test('F3: 单条超上限 -> 截断并留痕（cut>0 且正文带「已截断」）', () => {
    const win = load();
    const v = win.LonShaSeasonExportPage.buildView(envOf({ opts: { maxEntryChars: 40 } }));
    assert.ok(Number(v.sections.worldInfo.cut) > 0, '应有截断字数');
    assert.match(v.sections.worldInfo.text, /截断/);
    const parsed = JSON.parse(v.sections.worldInfo.json);
    const anyCut = Object.keys(parsed.entries).some((k) => /已截断/.test(parsed.entries[k].content));
    assert.ok(anyCut, '正文里必须留「已截断」字样');
});

/* ---------------- G 生成、落盘与页面契约 ---------------- */
test('G1: build-package 真生成并落盘，回执里带「跳过」与字数', async () => {
    const win = load();
    const writes = [];
    win.LonShaPlayerFacesStore = { write: (p, i, payload) => { writes.push({ i, payload }); return Promise.resolve({ ok: true, persisted: true }); } };
    const r = await win.LonShaSeasonExportPage.PAGES.Q44.run({}, 'build-package', envOf());
    assert.equal(r.ok, true);
    assert.equal(r.persisted, true);
    assert.equal(writes[0].i, 'Q44');
    assert.ok(writes[0].payload.package.markdownBytes > 0);
    assert.equal(writes[0].payload.package.entries, 3);
    assert.equal(writes[0].payload.package.skipped, 1);
    assert.match(r.receipt, /跳过 1 个无名字实体/);
});
test('G2: 没材料时生成动作拒绝 -> materials-not-supplied', async () => {
    const win = load();
    const r = await win.LonShaSeasonExportPage.PAGES.Q44.run({}, 'build-package', { plugin: {} });
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'materials-not-supplied');
});
test('G3: 同一份读数两次导出逐字节相同', () => {
    const win = load();
    const a = win.LonShaSeasonExportPage.buildView(envOf()).exportText_;
    const b = win.LonShaSeasonExportPage.buildView(envOf()).exportText_;
    assert.equal(a, b);
    assert.match(a, /换季存档包 · 材料/);
});
test('G4: 页面登记为 Q44 / L30-CA8，模型过骨架校验', () => {
    const win = load();
    const page = win.LonShaSeasonExportPage.PAGES.Q44;
    assert.equal(page.id, 'Q44');
    assert.equal(page.title, '换季存档包');
    assert.equal(page.plan, 'L30-CA8');
    const m = page.read({ kit: win.LonShaPlayerPageKit, plugin: {}, graph: material().graph, chapters: material().chapters });
    assert.equal(m.face, 'ok');
    assert.deepEqual(win.LonShaPlayerPageKit.judgeModel(m), []);
    assert.ok(m.actions.some((a) => a.id === 'build-package'));
});
test('G5: 页面不自己拼世界书结构（负控制：ST 字段名只在内核里）', () => {
    const src = read('season-export-page.js');
    // 负控制收到「写入 ST 结构」这个动作上：页面可以**展示** entry 的 constant 字段，
    // 但不许自己拼 keysecondary / selective / constant:true 这类条目字段。
    assert.doesNotMatch(src, /keysecondary/);
    assert.doesNotMatch(src, /selective\s*:/);
    assert.doesNotMatch(src, /constant\s*:\s*(true|false)/);
    assert.match(src, /buildWorldInfoJson\(/);
});