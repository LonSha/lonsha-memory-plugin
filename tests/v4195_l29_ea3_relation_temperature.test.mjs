// tests/v4195_l29_ea3_relation_temperature.test.mjs - L29-EA3 关系温度（六件成对）
// 1) 楼层曲线；2) 事件点；3) 区间；4) 对比；5) 导出；6) 异常段。
// 纪律：两侧逐侧保留（不合成值）；出处不明不混进时间序；时点不穿越；渲染不落盘。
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
function load(opts) {
    const o = opts || {};
    const files = [
        ['player-page-kit.js', 'LonShaPlayerPageKit'],
        ['player-faces-store.js', 'LonShaPlayerFacesStore']
    ];
    if (o.kernel !== false) files.push(['relation-history.js', 'LonShaRelationHistory']);
    files.push(['relation-temperature-page.js', 'LonShaRelationTemperaturePage']);
    const win = makeWin(files);
    return {
        win,
        kit: win.LonShaPlayerPageKit,
        store: win.LonShaPlayerFacesStore,
        history: win.LonShaRelationHistory,
        page: win.LonShaRelationTemperaturePage
    };
}
const edge = (over) => Object.assign({
    from: '阿明', to: '阿雪', label: '同伴', data: { attitude: 'positive' }, validFrom: 3
}, over || {});
const BASE = () => ([
    edge(),
    edge({ label: '恋人', validFrom: 10 }),
    edge({ from: '阿雪', to: '阿明', label: '旧识', data: { attitude: 'neutral' }, validFrom: 5 }),
    edge({ from: '阿雪', to: '阿明', label: '冷淡', data: { attitude: 'negative' }, validFrom: 12, validTo: 20 })
]);
function plugin(over) {
    const o = over || {};
    const p = {};
    p.storage = o.storage || { save() { return true; } };
    p.getCurrentChatId = () => 'chat-1';
    p.collectExport = () => ({ ok: true });
    p.engine = { temperature: Object.assign({ edges: BASE() }, o.src || {}) };
    return p;
}

test('EA3-1 页面挂载与元数据', () => {
    const { page } = load();
    assert.equal(typeof page.VERSION, 'string');
    assert.match(page.VERSION, /l29ea3$/);
    assert.equal(page.PAGES.Q21.plan, 'L29-EA3');
    assert.equal(page.PAGES.Q21.title, '关系温度');
    assert.equal(page.PAGES.Q21.engine.global, 'LonShaRelationTemperaturePage');
    assert.equal(page.PAGES.Q21.engine.file, 'relation-temperature-page.js');
});

test('EA3-2 六段齐备且带两个落盘动作', () => {
    const { page, kit } = load();
    const model = page.PAGES.Q21.read({ kit, plugin: plugin() });
    assert.equal(model.face, 'ok');
    assert.equal(model.kpis.length, 6);
    assert.equal(model.sections.length, 6);
    const titles = model.sections.map((s) => s.title);
    ['楼层曲线', '事件点', '区间', '对比', '导出', '异常段'].forEach((t) => {
        assert.ok(titles.indexOf(t) !== -1, '缺段：' + t);
    });
    assert.deepEqual(model.actions.map((a) => a.id), ['save-report', 'save-export']);
});

test('EA3-3 楼层曲线两侧分列且升序', () => {
    const { page } = load();
    const v = page.buildView(plugin());
    const rows = v.sections.curve.rows;
    assert.equal(v.sections.curve.points, 4);
    assert.deepEqual(rows.filter((r) => r.side === '甲看乙').map((r) => r.floor), ['3', '10']);
    assert.deepEqual(rows.filter((r) => r.side === '乙看甲').map((r) => r.floor), ['5', '12']);
    assert.deepEqual(v.sections.curve.blockers, []);
});

test('EA3-4 出处不明的点单列，不混进时间序', () => {
    const { page } = load();
    const bare = { from: '阿明', to: '阿雪', label: '无出处的旧事', data: { attitude: 'positive' } };
    const v = page.buildView(plugin({ src: { edges: [edge(), bare] } }));
    const rows = v.sections.curve.rows;
    assert.equal(rows[rows.length - 1].floor, '(出处不明)');
    assert.ok(v.summary.blockers.indexOf('floors-unknown') !== -1);
    assert.match(v.sections.anomaly.text, /floors-unknown/);
});

test('EA3-5 未登记态度不是中立', () => {
    const { page } = load();
    const v = page.buildView(plugin({
        src: {
            edges: [
                { from: '阿明', to: '阿雪', label: '没登记', validFrom: 2 },
                { from: '阿明', to: '阿雪', label: '中立', data: { attitude: 'neutral' }, validFrom: 4 }
            ]
        }
    }));
    const rows = v.sections.events.rows;
    assert.equal(rows[0].attitude, '未登记');
    assert.equal(rows[1].attitude, '中立(登记过)');
    assert.equal(v.sections.events.unregistered, 1);
});

test('EA3-6 区间：闭环给区间，未闭环标持续中', () => {
    const { page } = load();
    const v = page.buildView(plugin());
    const spans = v.sections.ranges.rows.map((r) => r.range);
    assert.ok(spans.indexOf('12 至 20') !== -1);
    assert.ok(spans.indexOf('3 起，持续中') !== -1);
    assert.deepEqual(v.sections.ranges.blockers, []);
});

test('EA3-7 区间倒挂列红', () => {
    const { page } = load();
    const v = page.buildView(plugin({
        src: { edges: [{ from: '阿明', to: '阿雪', label: '写反了', validFrom: 10, validTo: 4 }] }
    }));
    assert.ok(v.sections.ranges.blockers.indexOf('range-inverted') !== -1);
    assert.equal(v.sections.ranges.face, 'error');
    assert.equal(v.face, 'error');
});

test('EA3-8 对比两侧并列，不产出合成好感值', () => {
    const { page } = load();
    const v = page.buildView(plugin());
    const rows = v.sections.compare.rows;
    assert.equal(rows[0].value, '正面（2 条）');
    assert.equal(rows[1].value, '负面（2 条）');
    assert.equal(rows[2].value, '不产出（两侧逐侧保留）');
    assert.ok(!('average' in v.sections.compare));
    assert.equal(v.sections.compare.divergent, true);
});

test('EA3-9 时点对比不穿越：快照点数不超过现在，也不含未来点', () => {
    const { page } = load();
    const v = page.buildView(plugin({ src: { at: 6 } }));
    const row = v.sections.compare.rows.filter((r) => r.item === '时点对比')[0];
    assert.match(row.value, /截至第6层 2 个轨迹点/);
    assert.deepEqual(v.sections.compare.blockers, []);
    const early = page.buildView(plugin({ src: { at: 1 } }));
    assert.match(early.sections.compare.rows.filter((r) => r.item === '时点对比')[0].value, /0 个轨迹点/);
    const none = page.buildView(plugin());
    assert.match(none.sections.compare.rows.filter((r) => r.item === '时点对比')[0].value, /没给时点/);
});

test('EA3-10 导出可读且不漏内部通路', () => {
    const { page } = load();
    const v = page.buildView(plugin());
    const e = v.sections.exported;
    assert.deepEqual(e.problems, []);
    assert.match(e.summary, /人物对 1/);
    assert.match(e.text, /关系轨迹：阿明 与 阿雪/);
    assert.match(e.text, /第3层/);
    assert.doesNotMatch(e.text, /\/home\/|\.js\b|undefined/);
    assert.ok(e.chars > 0);
});

test('EA3-11 三类未解决分开说，不压成一类', () => {
    const { page } = load();
    const edges = [
        { from: '甲', to: '乙', data: { attitude: 'positive' }, validFrom: 2 },
        { from: '乙', to: '甲', data: { attitude: 'negative' }, validFrom: 4, validTo: 8 },
        { from: '甲', to: '丙', data: { attitude: 'positive' }, validFrom: 3 }
    ];
    const ab = page.buildView(plugin({ src: { edges, focus: { a: '甲', b: '乙' } } })).sections.anomaly;
    assert.ok(ab.kinds.indexOf('divergent-attitude') !== -1);
    assert.ok(ab.kinds.indexOf('closed-without-successor') !== -1);
    assert.equal(ab.kinds.indexOf('side-missing'), -1, '甲乙两侧都在，不该报对侧缺失');
    const ac = page.buildView(plugin({ src: { edges, focus: { a: '甲', b: '丙' } } })).sections.anomaly;
    assert.ok(ac.kinds.indexOf('side-missing') !== -1);
    assert.equal(ac.kinds.indexOf('divergent-attitude'), -1);
});

test('EA3-12 出处不明与按名聚合如实标出', () => {
    const { page } = load();
    const v = page.buildView(plugin({ src: { edges: [{ from: '阿明', to: '阿雪', label: '没楼层' }] } }));
    const rows = v.sections.anomaly.rows;
    const floorRow = rows.filter((r) => r.kind === 'floors-unknown')[0];
    assert.match(floorRow.detail, /1 条/);
    const nameRow = rows.filter((r) => r.kind === 'by-name')[0];
    assert.match(nameRow.detail, /按名聚合/);
    assert.equal(v.sections.anomaly.face, 'error');
});

test('EA3-13 边不是数组：说输入畸形，不说「没有关系变化」', () => {
    const { page } = load();
    const v = page.buildView(plugin({ src: { edges: { from: '阿明' } } }));
    assert.equal(v.face, 'absent');
    assert.equal(v.reason, 'input-malformed');
    assert.match(v.text, /不是「没有关系变化」/);
});

test('EA3-14 空边判 empty，不是 absent', () => {
    const { page, kit } = load();
    const v = page.buildView(plugin({ src: { edges: [] } }));
    assert.equal(v.face, 'empty');
    assert.equal(v.reason, 'no-pair');
    assert.equal(page.PAGES.Q21.read({ kit, plugin: plugin({ src: { edges: [] } }) }).face, 'empty');
});

test('EA3-15 关系史内核缺席落 kernel-absent', () => {
    const { page } = load({ kernel: false });
    const v = page.buildView(plugin());
    assert.equal(v.face, 'absent');
    assert.equal(v.reason, 'kernel-absent');
    assert.match(v.text, /LonShaRelationHistory/);
});

test('EA3-16 无源 / 选定对找不到 / 只给一半', () => {
    const { page, kit } = load();
    const noSrc = plugin();
    delete noSrc.engine.temperature;
    assert.equal(page.buildView(noSrc).reason, 'source-absent');
    assert.equal(page.PAGES.Q21.read({ kit, plugin: null }).face, 'absent');
    const miss = page.buildView(plugin({ src: { focus: { a: '甲', b: '丁' } } }));
    assert.equal(miss.reason, 'pair-not-found');
    assert.match(miss.text, /不拿「转折最多那对」顶替/);
    assert.equal(page.buildView(plugin({ src: { focus: { a: '甲' } } })).reason, 'focus-incomplete');
});

test('EA3-17 渲染无副作用：同一输入连算两次同结果', () => {
    const { page } = load();
    const p = plugin({ src: { at: 6 } });
    const before = JSON.stringify(p.engine.temperature.edges);
    const a = JSON.stringify(page.buildView(p));
    const b = JSON.stringify(page.buildView(p));
    assert.equal(a, b);
    assert.equal(JSON.stringify(p.engine.temperature.edges), before);
    assert.equal(p._playerFacesState, undefined);
});

test('EA3-18 落盘关系读数', async () => {
    const { page, store } = load();
    const p = plugin();
    const r = await page.PAGES.Q21.run(p, 'save-report');
    assert.equal(r.ok, true);
    assert.equal(r.points, 4);
    const rec = store.read(p, 'Q21');
    assert.equal(rec.report.pairs, 1);
    assert.equal(rec.report.a, '阿明');
    assert.equal(rec.report.divergent, true);
});

test('EA3-19 落盘导出正文', async () => {
    const { page, store } = load();
    const p = plugin();
    const r = await page.PAGES.Q21.run(p, 'save-export');
    assert.equal(r.ok, true);
    assert.ok(r.chars > 0);
    assert.match(store.read(p, 'Q21').exported.text, /关系轨迹/);
});

test('EA3-20 动作面与三处接线', async () => {
    const { page } = load();
    const p = plugin();
    assert.equal((await page.PAGES.Q21.run(p, 'nope')).reason, 'unknown-action');
    assert.equal((await page.PAGES.Q21.run(plugin({ src: { edges: [] } }), 'save-report')).reason, 'view-not-ok');
    assert.equal((await page.PAGES.Q21.run(null, 'save-report')).reason, 'plugin-absent');
    const man = JSON.parse(read('manifest.json'));
    assert.ok(man.extra_js.indexOf('relation-temperature-page.js') >= 0, 'relation-temperature-page.js must stay registered in extra_js'); /* [老化钉子] 原来钉「必须是清单最后一项」，后续包持续追加就永久变红；改成钉「在清单里」 */
    assert.match(read('player-page-registry.js'), /global: 'LonShaRelationTemperaturePage', file: 'relation-temperature-page\.js'/);
    assert.match(read('player-page-registry.js'), /'bk', 'rt'/); /* [老化钉子] 去掉「这几项在表尾」的 \] ，只钉相邻登记 */
});