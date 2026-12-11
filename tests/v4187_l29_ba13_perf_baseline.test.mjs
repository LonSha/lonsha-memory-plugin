// tests/v4187_l29_ba13_perf_baseline.test.mjs - L29-BA13 性能基线（六件成对）
// 1) 中位数采样（measure 真跑 + skipped 进读数）；2) 分位读数（p50/p95/max，无样本不冒充）；
// 3) 1.5x 判定（走内核 verdict，含绝对毫秒地板）；4) 基线缺项拒绝（unmeasured 不当作通过）；
// 5) 报告；6) 趋势（一次读数不算趋势）。
// 另测 absent、失败自证、落盘、四态接线。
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
    const win = makeWin([
        ['perf-regression-gate.js', 'LonShaPerfRegressionGate'],
        ['player-page-kit.js', 'LonShaPlayerPageKit'],
        ['player-faces-store.js', 'LonShaPlayerFacesStore'],
        ['perf-baseline-page.js', 'LonShaPerfBaselinePage']
    ]);
    return { win, gate: win.LonShaPerfRegressionGate, kit: win.LonShaPlayerPageKit, store: win.LonShaPlayerFacesStore, page: win.LonShaPerfBaselinePage };
}
function plugin(src, over) {
    const p = Object.assign({}, over || {});
    p.storage = p.storage || { save() { return true; } };
    p.getCurrentChatId = p.getCurrentChatId || (() => 'chat-1');
    p.collectExport = p.collectExport || (() => ({ ok: true }));
    p.engine = { perf: src };
    return p;
}
/** 稳定的假探针：固定忙等 ms 毫秒（不依赖真实耗时也能产出读数）。 */
function probeMs(ms) {
    return () => {
        const t0 = Date.now();
        while (Date.now() - t0 < ms) { /* 忙等 */ }
        return ms;
    };
}

test('BA13-1 页面挂载与元数据', () => {
    const { page } = load();
    assert.equal(typeof page.VERSION, 'string');
    assert.equal(page.PAGES.Q13.plan, 'L29-BA13');
    assert.equal(page.PAGES.Q13.engine.global, 'LonShaPerfBaselinePage');
    assert.equal(page.PAGES.Q13.engine.file, 'perf-baseline-page.js');
});

test('BA13-2 无源判 absent，不冒充跑得快', () => {
    const { page } = load();
    const v = page.buildView(null);
    assert.equal(v.face, 'absent');
    assert.equal(v.reason, 'source-absent');
    assert.match(v.text, /不冒充「跑得快」/);
});

test('BA13-3 中位数采样真跑 measure：产出读数 + 记录 reps', () => {
    const { page } = load();
    const v = page.buildView(plugin({ probes: { fast: probeMs(0) }, reps: 3 }));
    assert.equal(v.sections.sample.face, 'ok');
    assert.equal(v.summary.measured, 1);
    assert.equal(v.summary.reps, 3);
    assert.equal(v.sections.sample.meta.basis, 'median');
    assert.equal(v.sections.sample.rows[0].state, '中位数');
});

test('BA13-4 抛错探针必须进 skipped 并判 partial', () => {
    const { page } = load();
    const v = page.buildView(plugin({ probes: { okOne: probeMs(0), boom: () => { throw new Error('x'); } }, reps: 2 }));
    assert.equal(v.sections.sample.face, 'partial');
    assert.equal(v.summary.skipped, 1);
    assert.match(v.sections.sample.rows.filter((r) => r.name === 'boom')[0].state, /跳过：threw:x/);
    assert.ok(v.summary.blockers.indexOf('skipped:1') >= 0);
});

test('BA13-5 没给探针判 empty', () => {
    const { page } = load();
    const v = page.buildView(plugin({ probes: {} }));
    assert.equal(v.sections.sample.face, 'empty');
    assert.match(v.sections.sample.text, /不是「每一项都快」/);
});

test('BA13-6 分位只从原始样本算：p50/p95/max/spread', () => {
    const { page } = load();
    const v = page.buildView(plugin({
        probes: { recall: probeMs(0) }, reps: 2,
        samples: { recall: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20] }
    }));
    const row = v.sections.percentiles.rows[0];
    assert.equal(row.samples, 20);
    assert.equal(row.p50, 10);
    assert.equal(row.p95, 19);
    assert.equal(row.max, 20);
    assert.equal(row.spread, '1.9x');
    assert.equal(v.sections.percentiles.face, 'ok');
});

test('BA13-7 没给样本时 p95 判 absent，不拿中位数冒充', () => {
    const { page } = load();
    const v = page.buildView(plugin({ probes: { recall: probeMs(0) }, reps: 2 }));
    assert.equal(v.sections.percentiles.face, 'absent');
    assert.match(v.sections.percentiles.text, /不拿中位数冒充 p95/);
    assert.equal(v.summary.p95.recall, undefined);
    assert.match(v.text, /未给原始样本/);
});

test('BA13-8 样本太少判 partial 并点名', () => {
    const { page } = load();
    const v = page.buildView(plugin({ probes: { recall: probeMs(0) }, samples: { recall: [3, 4] } }));
    assert.equal(v.sections.percentiles.face, 'partial');
    assert.deepEqual(v.sections.percentiles.thin, ['recall']);
    assert.match(v.sections.percentiles.text, /样本太少（少于 3 次）/);
});

test('BA13-9 1.5x 线：基线内判 ok', () => {
    const { page } = load();
    const v = page.buildView(plugin({ probes: { recall: probeMs(0) }, reps: 2, baseline: { recall: 0.001 } }));
    assert.equal(v.sections.gate.face, 'ok');
    assert.equal(v.summary.factor, 1.5);
    assert.equal(v.summary.floorMs, 1);
    assert.equal(v.summary.pass, true);
    assert.equal(v.sections.gate.rows[0].face, 'ok');
});

test('BA13-10 超 1.5x 且超毫秒地板判 regressed', () => {
    const { page } = load();
    const v = page.buildView(plugin({ probes: { slow: probeMs(4) }, reps: 2, baseline: { slow: 1 } }));
    assert.equal(v.sections.gate.face, 'error');
    assert.deepEqual(v.sections.gate.regressedItems, ['slow']);
    assert.equal(v.summary.pass, false);
    assert.match(v.sections.gate.text, /超过 1.5x 且超过 1ms 地板：slow/);
});

test('BA13-11 只有倍数超但没超毫秒地板不算回归（噪声）', () => {
    const { page } = load();
    // 基线 0.01ms、现值 0.02ms：2x 但只多 0.01ms，属噪声。
    const v = page.buildView(plugin({ probes: { fast: probeMs(0) }, reps: 2, baseline: { fast: 0.0001 } }));
    assert.equal(v.summary.regressed, 0);
    assert.notEqual(v.sections.gate.face, 'error');
});

test('BA13-12 基线缺项判 unmeasured，页面列红并点名（不当作通过）', () => {
    const { page } = load();
    const v = page.buildView(plugin({ probes: { brandNew: probeMs(0) }, reps: 2, baseline: {} }));
    assert.equal(v.sections.gate.face, 'error');
    assert.deepEqual(v.sections.gate.missing, ['brandNew']);
    assert.equal(v.summary.unmeasured, 1);
    assert.equal(v.summary.pass, false);
    assert.match(v.sections.gate.text, /基线里没登记（判 unmeasured，不算通过）：brandNew/);
});

test('BA13-13 趋势：只有一条历史判 partial，不给方向', () => {
    const { page } = load();
    const v = page.buildView(plugin({ probes: { recall: probeMs(0) }, reps: 2, history: [{ at: 1, p95: { recall: 5 } }] }));
    assert.equal(v.sections.trend.face, 'partial');
    assert.equal(v.sections.trend.rows[0].state, '首条');
    assert.match(v.sections.trend.text, /判不了「变快还是变慢」/);
});

test('BA13-14 趋势：两条历史能判变慢/变快/持平', () => {
    const { page } = load();
    const v = page.buildView(plugin({
        probes: { recall: probeMs(0) }, reps: 2,
        history: [{ at: 1, p95: { recall: 10, index: 10, chunk: 10 } }, { at: 2, p95: { recall: 20, index: 5, chunk: 10 } }]
    }));
    assert.equal(v.sections.trend.face, 'ok');
    const byName = {};
    v.sections.trend.rows.forEach((r) => { byName[r.name] = r; });
    assert.equal(byName.recall.state, '变慢');
    assert.equal(byName.index.state, '变快');
    assert.equal(byName.chunk.state, '持平');
    assert.deepEqual(v.summary.slow, ['recall']);
});

test('BA13-15 没有历史判 absent（一次读数不是趋势）', () => {
    const { page } = load();
    const v = page.buildView(plugin({ probes: { recall: probeMs(0) }, reps: 2 }));
    assert.equal(v.sections.trend.face, 'absent');
    assert.match(v.sections.trend.text, /一次读数不是趋势/);
    assert.equal(v.summary.trendPoints, 0);
});

test('BA13-16 落盘本次性能读数', async () => {
    const { page, store } = load();
    const p = plugin({ probes: { recall: probeMs(0) }, reps: 2, samples: { recall: [1, 2, 3, 4] }, baseline: { recall: 0.001 } });
    const r = await page.PAGES.Q13.run(p, 'save-report');
    assert.equal(r.ok, true);
    const rec = store.read(p, 'Q13');
    assert.equal(rec.report.measured, 1);
    assert.equal(rec.report.pass, true);
    assert.equal(rec.report.factor, 1.5);
    assert.equal(rec.report.p95.recall, 4);
});

test('BA13-17 把 p95 追加到趋势历史，并能从落盘历史读出趋势', async () => {
    const { page, store } = load();
    const p = plugin({ probes: { recall: probeMs(0) }, reps: 2, samples: { recall: [1, 2, 3, 4] }, baseline: { recall: 0.001 } });
    const r1 = await page.PAGES.Q13.run(p, 'save-trend');
    assert.equal(r1.ok, true);
    const v1 = page.buildView(p);
    assert.equal(v1.sections.trend.face, 'partial');
    assert.equal(v1.summary.trendPoints, 1);
    await page.PAGES.Q13.run(p, 'save-trend');
    const v2 = page.buildView(p);
    assert.equal(v2.summary.trendPoints, 2);
    const rec = store.read(p, 'Q13');
    assert.equal(rec.trend.length, 2);
});

test('BA13-18 没有分位时拒绝写入趋势（不写空点）', async () => {
    const { page } = load();
    const p = plugin({ probes: { recall: probeMs(0) }, reps: 2 });
    const r = await page.PAGES.Q13.run(p, 'save-trend');
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'no-percentile');
});

test('BA13-19 失败自证与未知动作', async () => {
    const { page } = load();
    const bad = plugin({ probes: { recall: probeMs(0) }, reps: 2, baseline: { recall: 1 } }, { storage: { save() { return false; } } });
    const r = await page.PAGES.Q13.run(bad, 'save-report');
    assert.equal(r.ok, false);
    assert.equal(r.persisted, false);
    assert.equal((await page.PAGES.Q13.run(plugin({ probes: {} }), 'nope')).reason, 'view-not-ok');
});

test('BA13-20 四态与注册表接线', () => {
    const { page, kit } = load();
    assert.equal(page.PAGES.Q13.read({ kit, plugin: null }).face, 'absent');
    const model = page.PAGES.Q13.read({ kit, plugin: plugin({ probes: { recall: probeMs(0) }, reps: 2, samples: { recall: [1, 2, 3] }, baseline: { recall: 0.001 }, history: [{ at: 1, p95: { recall: 1 } }, { at: 2, p95: { recall: 2 } }] }) });
    assert.equal(model.face, 'ok');
    assert.deepEqual(kit.judgeModel(model), []);
    assert.match(read('player-page-registry.js'), /global: 'LonShaPerfBaselinePage', file: 'perf-baseline-page\.js'/);
    assert.match(read('player-page-registry.js'), /'dos', 'perf'/); /* [老化钉子] 去掉「这几项在表尾」的 \] ，只钉相邻登记 */
    const man = JSON.parse(read('manifest.json'));
    assert.ok(man.extra_js.indexOf('perf-baseline-page.js') >= 0, 'perf-baseline-page.js must stay registered in extra_js'); /* [老化钉子] 原来钉「必须是清单最后一项」，后续包持续追加就永久变红；改成钉「在清单里」 */
});