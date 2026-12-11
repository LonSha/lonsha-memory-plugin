// tests/v4194_l30_ca3_world_ledger.test.mjs - L30-CA3 世界账簿（六件成对）
// 1) 九节形状；2) 不可观测缺口；3) 舆情三分与强度；4) 人物对读；5) 事实对读；6) 落盘。
// 纪律：一律走 world-ledger-reader.js 的真口径；no-filter 与 complete 必须分开；
//       「宿主没交本地表」不许写成「两边完全一致」。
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
        ['world-clock-reader.js', 'LonShaWorldClockReader'],
        ['world-ledger-reader.js', 'LonShaWorldLedgerReader'],
        ['world-ledger-page.js', 'LonShaWorldLedgerPage']
    ]);
}
/* 一份真形状的推演侧快照：十节里有的有内容、有的明确空、还有 filter 缺口。 */
function snap(over) {
    return Object.assign({
        version: 1,
        worldClock: { iso: '2026-09-13T21:30' },
        pulse: {},
        digest: [],
        currents: [{ id: 'c1' }, { id: 'c2' }],
        echoes: [],
        facts: [{ key: '城门已闭' }, { key: '她已离城' }],
        people: [{ name: '崔莺莺', location: '临江市/城南车站' }, { name: '张生', location: '书院' }],
        opinion: { canon: [{ claim: '已核实' }], forum: [{ claim: '传闻' }], sandbox: [], updatedAt: 1234 },
        counts: { currents: 2, facts: 2, people: 2, opinionCanon: 1, opinionForum: 1 },
        filter: { exportedCurrents: 2, hiddenCount: 5, notMarked: ['暗流甲', '暗流乙'], notMarkedCount: 2, includeHidden: false }
    }, over || {});
}
function bridge(s) {
    return {
        settings() { return { enabled: true }; },
        snapshot() { return (s === undefined ? snap() : s); },
        stat() { return { refused: 0, lastRefusal: false }; }
    };
}
function envOf(win, over) {
    return Object.assign({
        kit: win.LonShaPlayerPageKit,
        plugin: { engine: {} },
        win: win,
        localPeople: { 崔莺莺: '邮局', 张生: '书院', 红娘: '西厢' },
        localFacts: ['城门已闭', '有人来过']
    }, over || {});
}
function viewOf(win, over) { return win.LonShaWorldLedgerPage.buildView(envOf(win, over)); }

/* ---------------- A 九节形状 ---------------- */
test('A1: 九节形状按内核口径逐节报 present / kind / count（不合并）', () => {
    const win = load();
    win.worldaxis_bridge_v1 = bridge();
    const v = viewOf(win);
    assert.equal(v.face, 'ok');
    assert.equal(v.sections.shape.rows.length, 10);
    const byName = {};
    v.sections.shape.rows.forEach((r) => { byName[r.section] = r; });
    assert.equal(byName.currents.kind, 'value');
    assert.equal(byName.currents.count, '2');
    assert.equal(byName.pulse.kind, 'empty');
    assert.equal(byName.digest.kind, 'empty');
    assert.match(v.sections.shape.text, /10 节/);
});
test('A2: 桥没挂 -> absent，且不把「没读到」写成「世界是空的」', () => {
    const win = load();
    const v = viewOf(win);
    assert.equal(v.face, 'absent');
    assert.match(v.text, /读不到世界账本/);
    assert.doesNotMatch(v.text, /世界是空的（/);
});
test('A3: 快照里九节全无 -> shape 判 empty（这不是 ok）', () => {
    const win = load();
    win.worldaxis_bridge_v1 = bridge({ version: 1 });
    const v = viewOf(win);
    assert.equal(v.sections.shape.state, 'empty');
    assert.equal(v.sections.shape.why, 'all-sections-absent');
    assert.match(v.sections.shape.text, /不是「世界是空的」/);
});

/* ---------------- B 不可观测缺口 ---------------- */
test('B1: gapped -> 未外供条数与缺口率如实报（2 / 0.5），明细给出来', () => {
    const win = load();
    win.worldaxis_bridge_v1 = bridge();
    const v = viewOf(win);
    assert.equal(v.sections.gap.gap.verdict, 'gapped');
    assert.equal(v.summary.gapCount, '2');
    assert.equal(v.sections.gap.gap.gapRatio, 0.5);
    assert.equal(v.sections.gap.rows.length, 2);
    assert.match(v.sections.gap.text, /缺口率 0.5/);
});
test('B2: 上游没有 filter 块 -> no-filter，报 empty 且明说「缺口不可知」（绝不是 complete）', () => {
    const win = load();
    win.worldaxis_bridge_v1 = bridge(snap({ filter: undefined }));
    const v = viewOf(win);
    assert.equal(v.sections.gap.gap.verdict, 'no-filter');
    assert.equal(v.sections.gap.state, 'empty');
    assert.match(v.sections.gap.text, /不可知/);
    assert.doesNotMatch(v.sections.gap.text, /没有未外供/);
});
test('B3: 上游明确说没缺口 -> complete，文案与 no-filter 不同', () => {
    const win = load();
    win.worldaxis_bridge_v1 = bridge(snap({ filter: { exportedCurrents: 2, hiddenCount: 0, notMarked: [], notMarkedCount: 0 } }));
    const v = viewOf(win);
    assert.equal(v.sections.gap.gap.verdict, 'complete');
    assert.equal(v.sections.gap.state, 'ok');
    assert.match(v.sections.gap.text, /没有未外供/);
});
test('B4: 全量放行 -> full（与 complete 又不同：一个是「放行」一个是「本来没有」）', () => {
    const win = load();
    win.worldaxis_bridge_v1 = bridge(snap({ filter: { exportedCurrents: 7, hiddenCount: 0, notMarked: [], notMarkedCount: 0, includeHidden: true } }));
    const v = viewOf(win);
    assert.equal(v.sections.gap.gap.verdict, 'full');
    assert.match(v.sections.gap.text, /全量放行/);
});
test('B5: filter.truncated 原样透传（明细被截断不许当成「只有两条」）', () => {
    const win = load();
    win.worldaxis_bridge_v1 = bridge(snap({ filter: { exportedCurrents: 2, notMarked: ['甲'], notMarkedCount: 9, truncated: true } }));
    const v = viewOf(win);
    assert.equal(v.sections.gap.truncated, true);
    assert.equal(v.summary.gapCount, '9');
    assert.equal(v.sections.gap.rows.length, 1);
});

/* ---------------- C 舆情三分与强度 ---------------- */
test('C1: canon / forum / sandbox 与 claim 强度分开报', () => {
    const win = load();
    win.worldaxis_bridge_v1 = bridge();
    const v = viewOf(win);
    const o = v.sections.opinion.opinion;
    assert.equal(o.canon, 1);
    assert.equal(o.forum, 1);
    assert.equal(o.sandbox, 0);
    assert.equal(o.verified, 1);
    assert.equal(o.rumor, 1);
    assert.equal(o.unknown, 0);
    assert.equal(v.summary.opinionTotal, '2');
    assert.ok(v.sections.opinion.rows.some((r) => r.kind.indexOf('canon') >= 0 && r.strength === '可当事实引用'));
});
test('C2: 快照里没有 opinion 块 -> empty + why=opinion-absent（不是「没有舆情」）', () => {
    const win = load();
    win.worldaxis_bridge_v1 = bridge(snap({ opinion: undefined }));
    const v = viewOf(win);
    assert.equal(v.sections.opinion.state, 'empty');
    assert.equal(v.sections.opinion.why, 'opinion-absent');
    assert.match(v.sections.opinion.text, /不是「没有舆情」/);
});
test('C3: 三档明确全空 -> 文案说「明确说没有」，与读不到不同', () => {
    const win = load();
    win.worldaxis_bridge_v1 = bridge(snap({ opinion: { canon: [], forum: [], sandbox: [] } }));
    const v = viewOf(win);
    assert.equal(v.sections.opinion.state, 'empty');
    assert.equal(v.sections.opinion.why, 'no-opinion-rows');
    assert.match(v.sections.opinion.text, /明确说没有/);
});

/* ---------------- D 人物对读与事实对读 ---------------- */
test('D1: 位置归一后仍不一致的只有崔莺莺；红娘是「只在本插件」', () => {
    const win = load();
    win.worldaxis_bridge_v1 = bridge();
    const v = viewOf(win);
    const d = v.sections.people.diff;
    assert.equal(d.matched, 1);
    assert.equal(d.mismatched.length, 1);
    assert.equal(d.mismatched[0].name, '崔莺莺');
    assert.equal(v.summary.peopleMismatch, '1');
    assert.ok(v.sections.people.rows.some((r) => r.verdict === '只在本插件' && r.name === '红娘'));
});
test('D2: 宿主没交人物位置表 -> absent 并点名，绝不写「完全一致」', () => {
    const win = load();
    win.worldaxis_bridge_v1 = bridge();
    const v = viewOf(win, { localPeople: undefined });
    assert.equal(v.sections.people.state, 'absent');
    assert.equal(v.sections.people.why, 'local-map-not-supplied');
    assert.match(v.sections.people.text, /对读做不了/);
    /* 允许「不是「两边完全一致」」这种**否定式**澄清；禁止的是把缺席读成肯定结论。 */
    assert.doesNotMatch(v.sections.people.text, /是完全一致的|两边完全一致。/);
    assert.match(v.text, /没交本插件人物位置表/);
});
test('D3: 事实键差集两侧各报一条（推演侧独有 / 本插件独有）', () => {
    const win = load();
    win.worldaxis_bridge_v1 = bridge();
    const v = viewOf(win);
    const d = v.sections.facts.diff;
    assert.equal(d.shared, 1);
    assert.equal(d.worldOnly.length, 1);
    assert.equal(d.localOnly.length, 1);
    assert.equal(v.summary.factsWorldOnly, '1');
    assert.match(v.sections.facts.text, /推演侧独有 1 条/);
});
test('D4: 宿主没交事实键 -> absent，且与「两侧一致」不同形', () => {
    const win = load();
    win.worldaxis_bridge_v1 = bridge();
    const v = viewOf(win, { localFacts: undefined });
    assert.equal(v.sections.facts.state, 'absent');
    assert.equal(v.sections.facts.why, 'local-keys-not-supplied');
    assert.doesNotMatch(v.sections.facts.text, /完全一致/);
});

/* ---------------- E 导出与落盘 ---------------- */
test('E1: 同一份读数两次导出逐字节相同', () => {
    const win = load();
    win.worldaxis_bridge_v1 = bridge();
    const a = viewOf(win).exportText_;
    const b = viewOf(win).exportText_;
    assert.equal(a, b);
    assert.match(a, /缺口：/);
});
test('E2: 没有存储 -> store-absent（不是「存上了」）', async () => {
    const win = load();
    delete win.LonShaPlayerFacesStore;
    const r = await win.LonShaWorldLedgerPage.PAGES.Q39.run({}, 'save-snapshot', { win: win });
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'store-absent');
});
test('E3: 快照落盘把缺口判定与不一致人数如实写进去', async () => {
    const win = load();
    win.worldaxis_bridge_v1 = bridge();
    const writes = [];
    win.LonShaPlayerFacesStore = { write: (p, id, payload) => { writes.push({ id, payload }); return Promise.resolve({ ok: true, persisted: true }); } };
    const plugin = { engine: {} };
    const r = await win.LonShaWorldLedgerPage.PAGES.Q39.run(plugin, 'save-snapshot', envOf(win, { plugin: plugin }));
    assert.equal(r.ok, true);
    assert.equal(r.persisted, true);
    assert.equal(writes[0].id, 'Q39');
    assert.equal(writes[0].payload.snapshot.gapVerdict, 'gapped');
    assert.equal(writes[0].payload.snapshot.peopleMismatch, 1);
});
test('E4: 未知动作 -> unknown-action', async () => {
    const win = load();
    win.worldaxis_bridge_v1 = bridge();
    const r = await win.LonShaWorldLedgerPage.PAGES.Q39.run({ engine: {} }, 'nope', envOf(win));
    assert.equal(r.reason, 'unknown-action');
});

/* ---------------- F 页面契约与负控制 ---------------- */
test('F1: 页面登记为 Q39 / L30-CA3，模型过骨架校验', () => {
    const win = load();
    win.worldaxis_bridge_v1 = bridge();
    const page = win.LonShaWorldLedgerPage.PAGES.Q39;
    assert.equal(page.id, 'Q39');
    assert.equal(page.title, '世界账簿');
    assert.equal(page.plan, 'L30-CA3');
    const m = page.read(envOf(win));
    assert.equal(m.face, 'ok');
    assert.deepEqual(win.LonShaPlayerPageKit.judgeModel(m), []);
});
test('F2: 页面不自算缺口率（负控制：分母口径只有内核一处）', () => {
    const src = read('world-ledger-page.js');
    assert.doesNotMatch(src, /notMarkedCount\s*\/\s*\(/);
    assert.match(src, /visibilityGap\(/);
    assert.match(src, /diffPeople\(/);
    assert.match(src, /diffFacts\(/);
});