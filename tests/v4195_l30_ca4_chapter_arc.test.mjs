// tests/v4195_l30_ca4_chapter_arc.test.mjs - L30-CA4 章节弧（六件成对）
// 1) 内容指纹；2) ok/stale/invalid 三态；3) 区间载荷；4) 白名单；5) 回包解析；6) 落盘。
// 纪律：一律走 chapter-arc.js 的真口径；stale 不是 invalid（只标记不删）；
//       「没给」不许写成「0 条」；编造的 ID 必须念出来。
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
        if (!win[globalName] && mod.exports && typeof mod.exports === 'object') win[globalName] = mod.exports;
        assert.ok(win[globalName], file + ' 必须挂上全局 ' + globalName);
    }
    return win;
}
function load() {
    return makeWin([
        ['player-page-kit.js', 'LonShaPlayerPageKit'],
        ['player-faces-store.js', 'LonShaPlayerFacesStore'],
        ['chapter-arc.js', 'LonShaChapterArc'],
        ['chapter-arc-page.js', 'LonShaChapterArcPage']
    ]);
}
const GRAPH = {
    events: [
        { id: 'e1', floorId: 3, actorIds: ['n1'], targetIds: ['n2'] },
        { id: 'e2', floorId: 5, actorIds: ['n2'] },
        { id: 'e9', floorId: 9, actorIds: ['n1'] }
    ],
    entities: [{ id: 'n1', name: '崔莺莺', lastFloor: 4 }, { id: 'n2', name: '张生', lastFloor: 6 }],
    edges: []
};
const RAW = '```json\n' + JSON.stringify({
    title: '夜访西厢',
    summary: '崔莺莺夜里翻墙进了西厢，张生当面把话挑明，两人约定三日后同上京城，此段主线由疑转定，气氛由试探转决断。',
    storyTimeSpan: '三日',
    keyEntityIds: ['n1', 'n9'],
    milestoneEventIds: ['e1', 'e99'],
    netStateChanges: ['城门已闭', '两人已定约']
}) + '\n```';
function fpOf(win, over) {
    const ca = win.LonShaChapterArc;
    return ca.fingerprintOf(Object.assign({
        swipes: [{ floorId: 3, swipeId: 0 }, { floorId: 5, swipeId: 0 }],
        sources: [{ floor: 3, text: '甲' }, { floor: 5, text: '乙' }],
        payload: { events: [{ id: 'e1' }] }
    }, over || {}));
}
function chapterOf(win, over) {
    const fp = fpOf(win);
    return Object.assign({
        floorStart: 3, floorEnd: 5,
        swipeSignature: fp.swipeSignature, sourceDeltaHash: fp.sourceDeltaHash
    }, over || {});
}
function envOf(win, over) {
    return Object.assign({
        kit: win.LonShaPlayerPageKit,
        plugin: { engine: {} },
        graph: GRAPH,
        floorStart: 3,
        floorEnd: 5,
        swipes: [{ floorId: 3, swipeId: 0 }, { floorId: 5, swipeId: 0 }],
        sources: [{ floor: 3, text: '甲' }, { floor: 5, text: '乙' }],
        payload: { events: [{ id: 'e1' }] },
        activeFloors: [3, 4, 5],
        chapter: chapterOf(win),
        raw: RAW
    }, over || {});
}
function viewOf(win, over) { return win.LonShaChapterArcPage.buildView(envOf(win, over)); }

/* ---------------- A 内容指纹 ---------------- */
test('A1: 同一份内容两次算指纹逐字相同（时间戳/存储键不参与）', () => {
    const win = load();
    const a = fpOf(win);
    const b = fpOf(win);
    assert.equal(a.swipeSignature, b.swipeSignature);
    assert.equal(a.sourceDeltaHash, b.sourceDeltaHash);
    assert.match(a.swipeSignature, /^[0-9a-z]+$/);
});
test('A2: 内容变了 -> 指纹必变（否则 stale 判不出来）', () => {
    const win = load();
    const a = fpOf(win);
    const b = fpOf(win, { sources: [{ floor: 3, text: '甲（改过）' }] });
    assert.notEqual(a.sourceDeltaHash, b.sourceDeltaHash);
});
test('A3: 宿主没交来源/路径/载荷 -> absent（不是「内容没变」）', () => {
    const win = load();
    const v = viewOf(win, { swipes: undefined, sources: undefined, payload: undefined });
    assert.equal(v.sections.print.state, 'absent');
    assert.equal(v.sections.print.why, 'sources-not-supplied');
});

/* ---------------- B 三态 ---------------- */
test('B1: 区间在活动楼层内且指纹一致 -> ok', () => {
    const win = load();
    const v = viewOf(win);
    assert.equal(v.sections.status.status, 'ok');
    assert.equal(v.face, 'ok');
});
test('B2: 内容变了 -> stale，说「过期但还留着」，不说「没有这一章」', () => {
    const win = load();
    const v = viewOf(win, { sources: [{ floor: 3, text: '甲（改过）' }] });
    assert.equal(v.sections.status.status, 'stale');
    assert.match(v.sections.status.text, /已过期但还留着/);
    assert.doesNotMatch(v.sections.status.text, /没有这一章/);
    assert.ok(v.warnings.some((w) => /stale/.test(w)));
});
test('B3: 区间端点已不在活动楼层 -> invalid（与 stale 处置不同）', () => {
    const win = load();
    const v = viewOf(win, { activeFloors: [3, 4] });
    assert.equal(v.sections.status.status, 'invalid');
    assert.equal(v.face, 'error');
    assert.match(v.sections.status.text, /区间本身不成立/);
});
test('B4: 没给活动楼层 -> 内核算 stale（没能力核验时不许给 green）', () => {
    const win = load();
    const v = viewOf(win, { activeFloors: undefined });
    assert.equal(v.sections.status.status, 'stale');
    assert.match(v.sections.status.reason, /未提供活动楼层/);
});
test('B5: 这一区间还没有章节 -> absent，不报成「已失效」', () => {
    const win = load();
    const v = viewOf(win, { chapter: undefined });
    assert.equal(v.sections.status.state, 'absent');
    assert.equal(v.sections.status.why, 'chapter-not-supplied');
});

/* ---------------- C 区间载荷 ---------------- */
test('C1: 载荷只保留区间内事件（3~5 楼：e1 / e2，不含 9 楼的 e9）', () => {
    const win = load();
    const v = viewOf(win);
    assert.equal(v.sections.payload.state, 'ok');
    assert.equal(v.summary.events, '2');
    assert.ok(v.summary.entities !== '');
});
test('C2: 区间里确实没有事件 -> empty + why=no-event-in-range（不是读不到）', () => {
    const win = load();
    const v = viewOf(win, { floorStart: 20, floorEnd: 30 });
    assert.equal(v.sections.payload.state, 'empty');
    assert.equal(v.sections.payload.why, 'no-event-in-range');
    assert.equal(v.face, 'empty');
});
test('C3: 没交图谱 -> absent + why=graph-not-supplied', () => {
    const win = load();
    const v = viewOf(win, { graph: undefined });
    assert.equal(v.sections.payload.state, 'absent');
    assert.equal(v.sections.payload.why, 'graph-not-supplied');
    assert.match(v.sections.payload.text, /裁不了载荷/);
    /* 允许「不是「这段 0 条事件」」这种否定式澄清；禁止的是把它当结论写出来。 */
    assert.doesNotMatch(v.sections.payload.text, /：0 条事件|这段就是 0 条/);
});
test('C4: 没交楼层区间 -> absent + why=floors-not-supplied', () => {
    const win = load();
    const v = viewOf(win, { floorStart: undefined, floorEnd: undefined });
    assert.equal(v.sections.payload.why, 'floors-not-supplied');
    assert.match(v.text, /未给区间/);
});

/* ---------------- D 白名单 ---------------- */
test('D1: 白名单只收本区间的合法 ID（事件 2 / 实体 >= 2）', () => {
    const win = load();
    const v = viewOf(win);
    assert.equal(v.sections.ctx.state, 'ok');
    assert.equal(v.sections.ctx.events, 2);
    assert.ok(v.sections.ctx.entities >= 2);
    assert.match(v.sections.ctx.text, /模型只能从这两个名单里挑/);
});
test('D2: 载荷没裁出来 -> 白名单 absent，不报成「一个合法 ID 都没有」', () => {
    const win = load();
    const v = viewOf(win, { graph: undefined });
    assert.equal(v.sections.ctx.state, 'absent');
    assert.equal(v.sections.ctx.why, 'payload-not-ready');
});

/* ---------------- E 回包解析 ---------------- */
test('E1: 合法回包 -> 章节成形，编造的 n9 / e99 被丢弃并念出来', () => {
    const win = load();
    const v = viewOf(win);
    const p = v.sections.parse;
    assert.equal(p.state, 'ok');
    assert.equal(p.title, '夜访西厢');
    assert.equal(p.milestones, 1);
    assert.equal(p.keyEntities, 1);
    assert.equal(p.netChanges, 2);
    assert.equal(p.dropped, 2);
    assert.match(p.text, /丢弃 2 个不存在的 ID/);
    assert.ok(v.warnings.some((w) => /编造了 2 个/.test(w)));
});
test('E2: 这一轮还没拿到回包 -> absent + why=raw-not-supplied', () => {
    const win = load();
    const v = viewOf(win, { raw: undefined });
    assert.equal(v.sections.parse.state, 'absent');
    assert.equal(v.sections.parse.why, 'raw-not-supplied');
});
test('E3: 回包是空串 -> error 且说「没读到东西」', () => {
    const win = load();
    const v = viewOf(win, { raw: '   ' });
    assert.equal(v.sections.parse.state, 'error');
    assert.match(v.sections.parse.text, /为空/);
    assert.equal(v.face, 'error');
});
test('E4: 回包不是 JSON -> error 点名「没有 JSON 对象」', () => {
    const win = load();
    const v = viewOf(win, { raw: '我觉得这一章挺好的。' });
    assert.equal(v.sections.parse.state, 'error');
    assert.match(v.sections.parse.text, /没有 JSON 对象/);
});

/* ---------------- F 导出、落盘与页面契约 ---------------- */
test('F1: 同一份读数两次导出逐字节相同', () => {
    const win = load();
    const a = viewOf(win).exportText_;
    const b = viewOf(win).exportText_;
    assert.equal(a, b);
    assert.match(a, /净变化：城门已闭/);
});
test('F2: 没有存储 -> store-absent', async () => {
    const win = load();
    delete win.LonShaPlayerFacesStore;
    const r = await win.LonShaChapterArcPage.PAGES.Q40.run({}, 'save-snapshot', {});
    assert.equal(r.reason, 'store-absent');
});
test('F3: 快照落盘把三态与丢弃数写进去', async () => {
    const win = load();
    const writes = [];
    win.LonShaPlayerFacesStore = { write: (p, id, payload) => { writes.push({ id, payload }); return Promise.resolve({ ok: true, persisted: true }); } };
    const plugin = { engine: {} };
    const r = await win.LonShaChapterArcPage.PAGES.Q40.run(plugin, 'save-snapshot', envOf(win, { plugin }));
    assert.equal(r.ok, true);
    assert.equal(writes[0].id, 'Q40');
    assert.equal(writes[0].payload.snapshot.status, 'ok');
    assert.equal(writes[0].payload.snapshot.fabricated, 2);
});
test('F4: 页面登记为 Q40 / L30-CA4，模型过骨架校验', () => {
    const win = load();
    const page = win.LonShaChapterArcPage.PAGES.Q40;
    assert.equal(page.id, 'Q40');
    assert.equal(page.title, '章节弧');
    assert.equal(page.plan, 'L30-CA4');
    const m = page.read(envOf(win));
    assert.equal(m.face, 'ok');
    assert.deepEqual(win.LonShaPlayerPageKit.judgeModel(m), []);
});
test('F5: 页面不自算指纹（负控制：哈希算法只有内核一处）', () => {
    const src = read('chapter-arc-page.js');
    assert.doesNotMatch(src, /fnv|0x811c9dc5/i);
    assert.match(src, /fingerprintOf\(/);
});