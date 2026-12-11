// tests/v4193_l30_ca2_world_clock.test.mjs - L30-CA2 世界时钟（六件成对）
// 1) 桥在场态；2) 世界钟读数；3) 历法可对齐性；4) 双钟差；5) 归因；6) 落盘回执。
// 纪律：一律走 world-clock-reader.js 的真口径，页面不自算第二套历法；
//       五态不同形（未装 / 没启用 / 没快照 / 契约不符 / 有日期），
//       「宿主没交日期」不许写成「两边历法不同」。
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
        ['world-clock-page.js', 'LonShaWorldClockPage']
    ]);
}
/* 一份真形状的 WorldAxis 快照：公历 ISO + 天序 + 人读标签。 */
function snapOk(over) {
    return Object.assign({
        version: 1,
        worldClock: { iso: '2026-09-13T21:30', dayIndex: 42, label: '霜降前夜' }
    }, over || {});
}
function bridgeOk(snap) {
    return {
        settings() { return { enabled: true }; },
        snapshot() { return (snap === undefined ? snapOk() : snap); },
        stat() { return { refused: 0, lastRefusal: false }; }
    };
}
function envOf(win, over) {
    return Object.assign({ kit: win.LonShaPlayerPageKit, plugin: { engine: {} }, win: win, storyDate: '2026-09-10' }, over || {});
}
function viewOf(win, over) {
    return win.LonShaWorldClockPage.buildView(envOf(win, over));
}

/* ---------------- A 五态与桥在场 ---------------- */
test('A1: 桥就绪 + 公历快照 -> ok，日期/时刻/星期/天序都读得出来', () => {
    const win = load();
    win.worldaxis_bridge_v1 = bridgeOk();
    const v = viewOf(win);
    assert.equal(v.face, 'ok');
    assert.equal(v.summary.date, '2026年09月13日');
    assert.equal(v.summary.time, '21:30');
    assert.match(v.summary.weekday, /^星期/);
    assert.equal(v.summary.dayIndex, '42');
    assert.equal(v.sections.bridge.state, 'ok');
});
test('A2: 桥没挂 -> absent（不是「今天没有读数」）', () => {
    const win = load();
    const v = viewOf(win);
    assert.equal(v.face, 'absent');
    assert.equal(v.sections.bridge.reason, 'not-mounted');
    assert.match(v.sections.bridge.text, /没挂在全局上/);
});
test('A3: 桥在但开关关着 -> empty，且文案点名「去那边打开」', () => {
    const win = load();
    win.worldaxis_bridge_v1 = { settings() { return { enabled: false }; }, snapshot() { return snapOk(); }, stat() { return {}; } };
    const v = viewOf(win);
    assert.equal(v.face, 'empty');
    assert.equal(v.sections.bridge.reason, 'disabled');
    assert.match(v.sections.bridge.text, /开关是关的/);
});
test('A4: 桥拒绝读取（WorldAxis 默认休眠）-> empty，且与「没装」不同形', () => {
    const win = load();
    win.worldaxis_bridge_v1 = { settings() { return { enabled: true }; }, snapshot() { return null; }, stat() { return { refused: 3, lastRefusal: true }; } };
    const v = viewOf(win);
    assert.equal(v.face, 'empty');
    assert.equal(v.sections.bridge.reason, 'refused');
    assert.match(v.sections.bridge.text, /拒绝了/);
    assert.match(v.sections.bridge.text, /3/);
});
test('A5: 桥在但还没有快照口 -> bridge 报 no-snapshot、拉取报 pull-failed，两套口径都留着', () => {
    const win = load();
    win.worldaxis_bridge_v1 = { settings() { return { enabled: true }; }, stat() { return {}; } };
    const v = viewOf(win);
    assert.equal(v.face, 'empty');
    assert.equal(v.sections.bridge.reason, 'no-snapshot');
    assert.equal(v.summary.bridgeReason, 'no-snapshot');
    assert.match(v.text, /pull-failed/);
});
test('A6: 快照契约版本不一致 -> error（这不是「没有世界钟」）', () => {
    const win = load();
    win.worldaxis_bridge_v1 = bridgeOk(snapOk({ version: 2 }));
    const v = viewOf(win);
    assert.equal(v.face, 'error');
    assert.match(v.text, /contract-mismatch/);
});
test('A7: 快照里有 worldClock 但 iso 不是公历 -> empty + why=unsupported-calendar（不猜日期）', () => {
    const win = load();
    win.worldaxis_bridge_v1 = bridgeOk(snapOk({ worldClock: { iso: '天顺三年春', dayIndex: 7 } }));
    const v = viewOf(win);
    assert.equal(v.face, 'empty');
    assert.equal(v.sections.clock.why, 'unsupported-calendar');
    assert.equal(v.summary.date, '');
    assert.match(v.sections.clock.text, /无从对齐/);
});

/* ---------------- B 历法可对齐性与双钟差 ---------------- */
test('B1: 宿主没交本插件日期 -> 历法与差值都 absent，且绝不出现「历法不同」', () => {
    const win = load();
    win.worldaxis_bridge_v1 = bridgeOk();
    const v = viewOf(win, { storyDate: undefined });
    assert.equal(v.face, 'ok');
    assert.equal(v.sections.era.state, 'absent');
    assert.equal(v.sections.era.why, 'story-date-not-supplied');
    assert.equal(v.sections.diff.state, 'absent');
    assert.doesNotMatch(v.text, /历法形态不同/);
    assert.match(v.text, /没交本插件日期/);
});
test('B2: 世界钟领跑本插件 3 天 -> world-ahead / days=-3，文案说「领跑」', () => {
    const win = load();
    win.worldaxis_bridge_v1 = bridgeOk();
    const v = viewOf(win, { storyDate: '2026-09-10' });
    assert.equal(v.summary.verdict, 'world-ahead');
    assert.equal(v.summary.days, '-3');
    assert.match(v.sections.diff.text, /领跑本插件 3 天/);
});
test('B3: 世界钟落后本插件 3 天 -> world-behind，文案说「落后」', () => {
    const win = load();
    win.worldaxis_bridge_v1 = bridgeOk();
    const v = viewOf(win, { storyDate: '2026-09-16' });
    assert.equal(v.summary.verdict, 'world-behind');
    assert.match(v.sections.diff.text, /落后本插件 3 天/);
});
test('B4: 同一天 -> same（不写「差 0 天」这种容易被读成「没差」的话）', () => {
    const win = load();
    win.worldaxis_bridge_v1 = bridgeOk();
    const v = viewOf(win, { storyDate: '2026-09-13' });
    assert.equal(v.summary.verdict, 'same');
    assert.equal(v.sections.diff.text, '同一天');
});
test('B5: 一侧古历 -> incompatible-era，不硬比也不报成「解析失败」', () => {
    const win = load();
    win.worldaxis_bridge_v1 = bridgeOk();
    const v = viewOf(win, { storyDate: '天顺三年春' });
    assert.equal(v.sections.diff.state, 'empty');
    assert.equal(v.sections.diff.why, 'incompatible-era');
    assert.doesNotMatch(v.sections.diff.text, /解析不出/);
});
test('B6: 本插件日期是公历 -> era 报 gregorian 并说「可按天对差」', () => {
    const win = load();
    win.worldaxis_bridge_v1 = bridgeOk();
    const v = viewOf(win, { storyDate: '2026-09-10' });
    assert.equal(v.sections.era.state, 'ok');
    assert.equal(v.sections.era.storyEra, 'gregorian');
    assert.match(v.sections.era.text, /按天对差/);
});

/* ---------------- C 导出确定性与不说谎 ---------------- */
test('C1: 同一份读数两次导出逐字节相同（确定性）', () => {
    const win = load();
    win.worldaxis_bridge_v1 = bridgeOk();
    const a = viewOf(win).exportText_;
    const b = viewOf(win).exportText_;
    assert.equal(a, b);
    assert.match(a, /世界时钟 · 2026年09月13日 21:30/);
});
test('C2: 读不到时导出写「未读到」，不写「未知日期」', () => {
    const win = load();
    const ex = viewOf(win).exportText_;
    assert.match(ex, /未读到/);
    assert.doesNotMatch(ex, /未知日期/);
});
test('C3: 归因不是空串（内核 describeRead 必须给一句人话）', () => {
    const win = load();
    win.worldaxis_bridge_v1 = bridgeOk();
    const v = viewOf(win);
    assert.equal(v.sections.describe.state, 'ok');
    assert.match(v.sections.describe.line, /就绪/);
});

/* ---------------- D 落盘回执 ---------------- */
test('D1: 没有存储 -> store-absent（不是「存上了」）', async () => {
    const win = load();
    delete win.LonShaPlayerFacesStore;
    const r = await win.LonShaWorldClockPage.PAGES.Q38.run({}, 'save-snapshot', { win: win });
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'store-absent');
});
test('D2: 没有插件 -> plugin-absent', async () => {
    const win = load();
    const r = await win.LonShaWorldClockPage.PAGES.Q38.run(null, 'save-snapshot', { win: win });
    assert.equal(r.reason, 'plugin-absent');
});
test('D3: 未知动作 -> unknown-action（不许当成成功）', async () => {
    const win = load();
    win.worldaxis_bridge_v1 = bridgeOk();
    const r = await win.LonShaWorldClockPage.PAGES.Q38.run({ engine: {} }, 'do-something', envOf(win));
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'unknown-action');
});
test('D4: 快照落盘走真回执，日期与差值如实写进快照', async () => {
    const win = load();
    win.worldaxis_bridge_v1 = bridgeOk();
    const writes = [];
    win.LonShaPlayerFacesStore = { write: (p, id, payload) => { writes.push({ id, payload }); return Promise.resolve({ ok: true, persisted: true }); } };
    const plugin = { engine: {} };
    const r = await win.LonShaWorldClockPage.PAGES.Q38.run(plugin, 'save-snapshot', envOf(win, { plugin: plugin }));
    assert.equal(r.ok, true);
    assert.equal(r.persisted, true);
    assert.equal(writes[0].id, 'Q38');
    assert.equal(writes[0].payload.snapshot.date, '2026年09月13日');
    assert.equal(writes[0].payload.snapshot.verdict, 'world-ahead');
});
test('D5: 落盘但没持久化 -> persisted=false 原样带出，不写成已存', async () => {
    const win = load();
    win.worldaxis_bridge_v1 = bridgeOk();
    win.LonShaPlayerFacesStore = { write: () => Promise.resolve({ ok: true, persisted: false }) };
    const plugin = { engine: {} };
    const r = await win.LonShaWorldClockPage.PAGES.Q38.run(plugin, 'save-export', envOf(win, { plugin: plugin }));
    assert.equal(r.ok, true);
    assert.equal(r.persisted, false);
    assert.ok(r.bytes > 0);
});

/* ---------------- E 页面契约 ---------------- */
test('E1: 页面登记为 Q38 / L30-CA2，且模型过骨架校验', () => {
    const win = load();
    win.worldaxis_bridge_v1 = bridgeOk();
    const kit = win.LonShaPlayerPageKit;
    const page = win.LonShaWorldClockPage.PAGES.Q38;
    assert.equal(page.id, 'Q38');
    assert.equal(page.title, '世界时钟');
    assert.equal(page.plan, 'L30-CA2');
    const m = page.read(envOf(win));
    assert.equal(m.face, 'ok');
    assert.deepEqual(kit.judgeModel(m), []);
    assert.ok(m.sections.some((s) => s.kind === 'note'));
    assert.ok(m.actions.some((a) => a.id === 'save-snapshot'));
});
test('E2: 桥没装时页面报 absent 面（不是空白页）', () => {
    const win = load();
    const m = win.LonShaWorldClockPage.PAGES.Q38.read(envOf(win));
    assert.equal(m.face, 'absent');
    assert.ok(String(m.absentText || m.text).length > 0);
});
test('E3: 页面不自算历法（负控制：不许把内核的词表抄一份）', () => {
    const src = read('world-clock-page.js');
    assert.doesNotMatch(src, /星期日|星期一|星期二/);
    assert.doesNotMatch(src, /Date\.UTC/);
    assert.match(src, /readWorldClock\(/);
});
