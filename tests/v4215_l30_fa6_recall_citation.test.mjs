// tests/v4215_l30_fa6_recall_citation.test.mjs - L30-FA6 召回出处
// 内核 recall-citation.js（词项 / 逐条证据 / 四档 / 路由表 / 自证 / 回执）
// 玩家面 recall-citation-page.js（Q54：问一句、看路由表、落盘回执）
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './_iife_load.mjs';

const read = (f) => fs.readFileSync(path.join(REPO, f), 'utf8');
const K = (await import('../recall-citation.js')).default;
globalThis.LonShaRecallCitation = K;
const PG = (await import('../recall-citation-page.js')).default;
const kit = (await import('../player-page-kit.js')).default;
const store = (await import('../player-faces-store.js')).default;
globalThis.LonShaPlayerFacesStore = store;

const POOL = [
    { id: 'm1', text: '昨天在河边走了很久，风很凉，我记得那条长椅', routes: ['archive', 'vector'] },
    { id: 'm2', text: '她说下周要去杭州开会', routes: ['summary'] },
    { id: 'm3', text: '玩家喜欢喝黑咖啡', routes: [] }
];

/* ============== A 内核面 ============== */
test('v4215 A1. ★ 导出面齐全，且两个文件都不读时钟、不用随机数', () => {
    for (const k of ['tokensOf', 'matchIn', 'ask', 'verify', 'stateLine', 'exportText']) {
        assert.equal(typeof K[k], 'function', '缺 ' + k);
    }
    for (const f of ['recall-citation.js', 'recall-citation-page.js']) {
        const s = read(f);
        assert.equal(s.includes('Date.now'), false, f + ' 含 Date.now');
        assert.equal(s.includes('Math.random'), false, f + ' 含 Math.random');
    }
});

test('v4215 A2. ★★ 纯函数：同一输入两次读数逐字相同', () => {
    assert.deepEqual(K.ask(POOL, '杭州的会'), K.ask(POOL, '杭州的会'));
});

test('v4215 A3. ★★ 不改入参：跑完一轮，候选与原来逐字一样', () => {
    const before = JSON.stringify(POOL);
    K.ask(POOL, '杭州的会');
    assert.equal(JSON.stringify(POOL), before);
});

/* ============== B 词项 ============== */
test('v4215 B1. ★★★ 中文取相邻二字', () => {
    const t = K.tokensOf('杭州开会');
    assert.ok(t.includes('杭州'), t.join('/'));
    assert.ok(t.includes('州开'), t.join('/'));
    assert.ok(t.includes('开会'), t.join('/'));
});

test('v4215 B2. ★★ 英文整词且小写', () => {
    assert.deepEqual(K.tokensOf('Hangzhou Meeting'), ['hangzhou', 'meeting']);
});

test('v4215 B3. ★★ 只有标点时一个词项也没有（不是「全都命中」）', () => {
    assert.deepEqual(K.tokensOf('？！。， '), []);
});

test('v4215 B4. ★★ 词项去重，且保留首次出现顺序', () => {
    const t = K.tokensOf('杭州杭州');
    assert.equal(new Set(t).size, t.length, t.join('/'));
    assert.equal(t[0], '杭州');
});

test('v4215 B5. ★ 词项数有上限（长句不许把页面撑爆）', () => {
    const long = Array.from({ length: 60 }, (_, i) => 'word' + i).join(' ');
    assert.ok(K.tokensOf(long).length <= K.MAX_TOKENS);
});

/* ============== C 证据 ============== */
test('v4215 C1. ★★★ 证据是「词项 + 原文下标」，下标是真数得出来的', () => {
    const m = K.matchIn('她要去杭州开会', ['杭州']);
    assert.equal(m.length, 1);
    assert.equal(m[0].term, '杭州');
    assert.equal(m[0].at, 3);
    assert.equal(m[0].end, 5);
});

test('v4215 C2. ★★ 英文匹配不分大小写', () => {
    const m = K.matchIn('Hello World', ['hello']);
    assert.equal(m.length, 1);
    assert.equal(m[0].at, 0);
});

test('v4215 C3. ★★ 没落在原文里的词项不进证据（不凑数）', () => {
    const m = K.matchIn('她要去杭州', ['杭州', '苏州']);
    assert.equal(m.length, 1);
    assert.equal(m[0].term, '杭州');
});

test('v4215 C4. ★★★ 预览是原文逐字切片（开头对得上）', () => {
    const r = K.ask(POOL, '杭州');
    const c = r.citations[0];
    const full = POOL.filter((x) => x.id === c.id)[0].text;
    assert.ok(full.startsWith(c.preview), c.preview);
    assert.equal(c.preview.includes('…'), false);
});

test('v4215 C5. ★★ 命中率 = 命中词项数 / 词项总数（真除，不是常数）', () => {
    assert.equal(K.ask(POOL, '杭州').citations[0].score, 1);
    assert.ok(K.ask(POOL, '杭州 开会 量子').citations[0].score < 1);
});

/* ============== D 四档 ============== */
test('v4215 D1. ★★★ 没给候选：absent，不是「没有出处」', () => {
    const r = K.ask([], '杭州');
    assert.equal(r.face, 'absent');
    assert.equal(r.why, 'pool-absent');
    assert.equal(r.citeCount, 0);
});

test('v4215 D2. ★★★ 问题里没词项：empty-question，与 absent 分列', () => {
    const r = K.ask(POOL, '？！。');
    assert.equal(r.face, 'empty-question');
    assert.equal(r.why, 'question-empty');
    assert.equal(r.poolSize, 3);
});

test('v4215 D3. ★★★ 查了但没落：unanswered（不是没查）', () => {
    const r = K.ask(POOL, '量子色动力学');
    assert.equal(r.face, 'unanswered');
    assert.equal(r.unanswered, true);
    assert.equal(r.citeCount, 0);
    assert.ok(r.tokens.length > 0);
});

test('v4215 D4. ★★ 有出处：cited，且 unanswered 为假', () => {
    const r = K.ask(POOL, '杭州');
    assert.equal(r.face, 'cited');
    assert.equal(r.unanswered, false);
    assert.equal(r.citeCount, 1);
});

test('v4215 D5. ★★★ 四档文案两两不同（压成一档就是把处置写错）', () => {
    const t = [K.stateLine(K.ask([], '杭州')), K.stateLine(K.ask(POOL, '？！。')),
        K.stateLine(K.ask(POOL, '量子色动力学')), K.stateLine(K.ask(POOL, '杭州'))];
    assert.equal(new Set(t).size, 4, t.join(' | '));
});

/* ============== E 路由 ============== */
test('v4215 E1. ★★★ 同一 id 被两条路由带上来只算一条出处，但两条路由都记', () => {
    const r = K.ask([{ id: 'x', text: '杭州下雨了', routes: ['a', 'b'] }], '杭州');
    assert.equal(r.citeCount, 1);
    assert.deepEqual(r.citations[0].routes, ['a', 'b']);
    assert.equal(r.routeTable.length, 2);
    for (const t of r.routeTable) assert.deepEqual(t.ids, ['x']);
});

test('v4215 E2. ★★★ 候选没写路由：记未声明，不替它编一个', () => {
    const r = K.ask([{ id: 'y', text: '玩家喜欢黑咖啡' }], '黑咖啡');
    assert.equal(r.citations[0].routeUnknown, true);
    assert.deepEqual(r.citations[0].routes, []);
    assert.equal(r.routeTable[0].route, '');
});

test('v4215 E3. ★★ 路由去重（同一路由写两遍不算两条）', () => {
    const r = K.ask([{ id: 'z', text: '杭州', routes: ['a', 'a'] }], '杭州');
    assert.deepEqual(r.citations[0].routes, ['a']);
});

test('v4215 E4. ★★ 多条出处按命中率降序排', () => {
    const r = K.ask(POOL, '杭州 黑咖啡');
    for (let i = 1; i < r.citations.length; i++) {
        assert.ok(r.citations[i - 1].score >= r.citations[i].score);
    }
    assert.equal(r.citations.length, 2);
});

/* ============== F 自证 ============== */
test('v4215 F1. ★★★ 诚实的读数自证通过', () => {
    const r = K.ask(POOL, '杭州 黑咖啡');
    const v = K.verify(r, POOL);
    assert.deepEqual(v.problems, []);
    assert.equal(v.ok, true);
});

test('v4215 F2. ★★★ 把分数改大：报 score-drift（重算，不信声明）', () => {
    const bad = JSON.parse(JSON.stringify(K.ask(POOL, '杭州 开会 量子')));
    bad.citations[0].score = 0.999;
    const v = K.verify(bad, POOL);
    assert.ok(v.problems.some((p) => p.indexOf('score-drift') === 0), v.problems.join('|'));
});

test('v4215 F3. ★★★ 引用一个不存在的 id：报 citation-id-missing', () => {
    const bad = JSON.parse(JSON.stringify(K.ask(POOL, '杭州')));
    bad.citations[0].id = 'ghost';
    const v = K.verify(bad, POOL);
    assert.ok(v.problems.some((p) => p.indexOf('citation-id-missing') === 0), v.problems.join('|'));
});

test('v4215 F4. ★★★ 预览不是原文：报 preview-not-in-text', () => {
    const bad = JSON.parse(JSON.stringify(K.ask(POOL, '杭州')));
    bad.citations[0].preview = '凭空编的开头';
    const v = K.verify(bad, POOL);
    assert.ok(v.problems.some((p) => p.indexOf('preview-not-in-text') === 0), v.problems.join('|'));
});

test('v4215 F5. ★★★ 没出处却带着引用：报 unanswered-with-citations', () => {
    const bad = JSON.parse(JSON.stringify(K.ask(POOL, '量子色动力学')));
    bad.citations = [{ id: 'm1', routes: ['archive'], routeUnknown: false, matched: [{ term: '量子', at: 0 }], score: 1, preview: POOL[0].text }];
    const v = K.verify(bad, POOL);
    assert.ok(v.problems.some((p) => p.indexOf('unanswered-with-citations') === 0), v.problems.join('|'));
});

test('v4215 F6. ★★ 引用但拿不出证据：报 citation-without-evidence', () => {
    const bad = JSON.parse(JSON.stringify(K.ask(POOL, '杭州')));
    bad.citations[0].matched = [];
    const v = K.verify(bad, POOL);
    assert.ok(v.problems.some((p) => p.indexOf('citation-without-evidence') === 0), v.problems.join('|'));
});

test('v4215 F7. ★★ 下标对不上：报 matched-offset-drift', () => {
    const bad = JSON.parse(JSON.stringify(K.ask(POOL, '杭州')));
    bad.citations[0].matched[0].at = 0;
    const v = K.verify(bad, POOL);
    assert.ok(v.problems.some((p) => p.indexOf('matched-offset-drift') === 0), v.problems.join('|'));
});

test('v4215 F8. ★★ 声称有路由但候选没写：报 route-claimed-but-row-has-none', () => {
    const row = { id: 'y', text: '喜欢黑咖啡' };
    const bad = JSON.parse(JSON.stringify(K.ask([row], '黑咖啡')));
    bad.citations[0].routeUnknown = false;
    bad.citations[0].routes = ['made-up'];
    const v = K.verify(bad, [row]);
    assert.ok(v.problems.some((p) => p.indexOf('route-claimed-but-row-has-none') === 0), v.problems.join('|'));
});

/* ============== G 回执 ============== */
test('v4215 G1. ★★★ 导出不抄正文：长正文的尾巴不许出现', () => {
    const long = 'A'.repeat(200) + '杭州';
    const t = K.exportText(K.ask([{ id: 'L', text: long, routes: ['r'] }], '杭州'));
    assert.equal(t.includes('A'.repeat(100)), false, '导出出现了正文长段');
    assert.ok(t.includes('cite L'));
});

test('v4215 G2. ★★ 导出确定：两次逐字相同', () => {
    assert.equal(K.exportText(K.ask(POOL, '杭州')), K.exportText(K.ask(POOL, '杭州')));
});

test('v4215 G3. ★★ 导出带 id、路由、词项@下标', () => {
    const t = K.exportText(K.ask(POOL, '杭州'));
    assert.ok(t.includes('cite m2'));
    assert.ok(t.includes('routes=summary'));
    assert.ok(t.includes('杭州@6'));
});

test('v4215 G4. ★ 「没有出处」也说清楚是哪种没有', () => {
    assert.ok(K.exportText(K.ask([], '杭州')).includes('why=pool-absent'));
    assert.ok(K.exportText(K.ask(POOL, '量子色动力学')).includes('why=no-route-cites'));
});

/* ============== H 玩家面 ============== */
function view(extra) {
    return { kit: kit, plugin: null, pool: POOL, question: '杭州', ...(extra || {}) };
}

test('v4215 H1. ★★ 内核缺席：页报 absent（不是「一条出处都没有」）', () => {
    const bak = globalThis.LonShaRecallCitation;
    delete globalThis.LonShaRecallCitation;
    try {
        const m = PG.PAGES.Q54.read(view());
        assert.equal(m.face || m.state, 'absent');
    } finally {
        globalThis.LonShaRecallCitation = bak;
    }
});

test('v4215 H2. ★★★ 没给候选：no-pool，文案不冒充「一条都没有」', () => {
    const m = PG.PAGES.Q54.read(view({ pool: [] }));
    const flat = JSON.stringify(m);
    assert.ok(flat.includes('没有可对的候选'), flat.slice(0, 200));
    const bv = PG.buildView({ pool: [] });
    assert.equal(bv.face, 'no-pool');
    const v = PG.buildView({ pool: [] });
    assert.equal(v.text.indexOf('没有候选'), 0, v.text);
});

test('v4215 H3. ★★ 有候选：八块节全在，KPI 是真读数', () => {
    const m = PG.PAGES.Q54.read(view());
    assert.ok(m.sections.length >= 10);
    const titles = m.sections.map((s) => s.title).join('|');
    for (const t of ['当前状态', '四档说明', '词项', '出处', '路由表', '自证', '回执', '报告']) {
        assert.ok(titles.includes(t), t + ' 缺');
    }
    const k = m.kpis.map((x) => x.label + '=' + x.value).join(' ');
    assert.ok(k.includes('候选=3'), k);
    assert.ok(k.includes('出处=1'), k);
});

test('v4215 H4. ★★ 页面上看到的就是干净的那面：不出绝对路径、不出 object Object', () => {
    const flat = JSON.stringify(PG.PAGES.Q54.read(view()));
    assert.equal(flat.includes('/ho' + 'me/'), false);
    assert.equal(flat.includes('object ' + 'Object'), false);
});

test('v4215 H5. ★★★ 动作 ask：出处数、id 与文案都是真读数', async () => {
    const r = await PG.PAGES.Q54.run(null, 'ask', { pool: POOL, question: '杭州' });
    assert.equal(r.face, 'cited');
    assert.equal(r.citeCount, '1');
    assert.deepEqual(r.ids, ['m2']);
    assert.ok(r.text.includes('1 条有出处'), r.text);
});

test('v4215 H6. ★★★ 动作 routes：路由与条数来自同一份读数', async () => {
    const r = await PG.PAGES.Q54.run(null, 'routes', { pool: POOL, question: '杭州 黑咖啡' });
    assert.deepEqual(r.routes.slice().sort(), ['summary', '（未声明）']);
    assert.equal(r.counts.length, 2);
});

test('v4215 H7. ★★★ 落盘：真写了才叫 persisted', async () => {
    const fakePlugin = {
        getCurrentChatId: () => 'chat-1',
        collectExport: () => ({ ok: true }),
        storage: { save: () => Promise.resolve(true) }
    };
    const w = await PG.persistResult(fakePlugin, { question: '杭州', citeCount: '1' });
    assert.equal(w.persisted, true, JSON.stringify(w));
});

test('v4215 H8. ★★ 没有写入口：如实报 store-absent（不假成功）', async () => {
    const bak = globalThis.LonShaPlayerFacesStore;
    delete globalThis.LonShaPlayerFacesStore;
    try {
        const w = await PG.persistResult({}, { question: 'x' });
        assert.equal(w.reason, 'store-absent');
    } finally {
        globalThis.LonShaPlayerFacesStore = bak;
    }
});

test('v4215 H9. ★★ 未知动作拒', async () => {
    const r = await PG.PAGES.Q54.run(null, 'nope', {});
    assert.equal(r.reason, 'unknown-action');
});

test('v4215 H10. ★★ 没落过盘就说「只是预演」（不把没做过写成做过了）', () => {
    const s = PG.receiptSection({ receipt: null });
    assert.ok(s.text.includes('还没落过盘'));
    assert.equal(s.rows.length, 0);
});

/* ============== I 真仓证据与登记 ============== */
test('v4215 I1. ★★★ 宿主主循环里没有出处读数：这一面只能从注入的记录来', () => {
    const s = read('index.js');
    assert.equal(s.includes('LonShaRecallCitation'), false);
    assert.equal(s.includes('recall_citation'), false);
});

test('v4215 I2. ★★ 与 X8 的「为什么没被用」不是同一件事（它有自己的七阶段表）', () => {
    const other = read('recall-explain.js');
    assert.ok(other.includes('STAGES'), 'recall-explain 应有阶段表');
    assert.equal(read('recall-citation.js').includes('STAGES'), false);
});

test('v4215 I3. ★★ manifest 与注册表已登记', () => {
    const m = JSON.parse(read('manifest.json'));
    assert.ok(m.extra_js.includes('recall-citation.js'));
    assert.ok(m.extra_js.includes('recall-citation-page.js'));
    const reg = read('player-page-registry.js');
    assert.ok(reg.includes('recall-citation-page.js'));
    assert.ok(reg.includes('rcp'));
});

test('v4215 I4. ★ 两个文件在盘上，带严格模式与 UMD 尾巴', () => {
    for (const f of ['recall-citation.js', 'recall-citation-page.js']) {
        const s = read(f);
        assert.ok(s.includes(String.fromCharCode(39) + 'use strict' + String.fromCharCode(39)), f);
        assert.ok(s.trim().endsWith('}));'), f);
    }
});

test('v4215 I5. ★ 内核不用正则（转义层在本仓已出过两次事故）', () => {
    const s = read('recall-citation.js');
    assert.equal(s.includes('RegExp'), false);
    assert.equal(s.includes('new Reg'), false);
});

