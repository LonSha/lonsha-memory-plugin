// tests/v4208_l29_ea16_query_workbench.test.mjs - L29-EA16 查询工作台（六件成对）
// 1) 解析；2) 命中清单；3) 排除原因；4) 排序解释；5) 常用查询；6) 导出。
// 纪律：解析失败不给结果；unknown 不顶 0；缺字段/值不含/自由文本 三种排除原因不合并。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './_iife_load.mjs';

/* [P1 位置无关] 这些绝对路径只用于「文本里真出现绝对路径」的被测场景，
 * 运行时拼出来，源码里不留 /home/ 字面量（scan_cross_repo_binding P1）。 */
const ABS_HOME = ['', 'home', 'user'].join('/');
const ABS_X = ABS_HOME + '/x';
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
        ['player-page-kit.js', 'LonShaPlayerPageKit']
    ];
    if (o.store !== false) files.push(['player-faces-store.js', 'LonShaPlayerFacesStore']);
    if (o.syntax !== false) files.push(['query-syntax.js', 'LonShaQuerySyntax']);
    if (o.rank !== false) files.push(['recall-ranking-explain.js', 'LonShaRecallRankingExplain']);
    files.push(['query-workbench-page.js', 'LonShaQueryWorkbenchPage']);
    const win = makeWin(files);
    return {
        win,
        kit: win.LonShaPlayerPageKit,
        store: win.LonShaPlayerFacesStore,
        syntax: win.LonShaQuerySyntax,
        rank: win.LonShaRecallRankingExplain,
        page: win.LonShaQueryWorkbenchPage
    };
}
/* 五条：m1/m2 命中「角色:阿明 时间:上周」，m3 角色不含，m4 缺角色字段，m5 时间不含。 */
function records() {
    return [
        { id: 'm1', text: '雨夜拾到一封信', character: '阿明', time: '上周', scores: { vector: 0.9, recency: 0.8, significance: 0.5, graph: 0.2 } },
        { id: 'm2', text: '钱袋放在窗台', character: '阿明', time: '上周', scores: { vector: 0.4, recency: null, significance: 0.6, graph: 0.1 } },
        { id: 'm3', text: '阿青去了港口', character: '阿青', time: '昨天', scores: { vector: 0.7, recency: 0.6, significance: 0.3, graph: 0.4 } },
        { id: 'm4', text: '没有角色的条目', time: '上周' },
        { id: 'm5', text: '阿明去年借过钱', character: '阿明', time: '去年', scores: {} }
    ];
}
function srcOf(over) {
    return Object.assign({
        query: '角色:阿明 时间:上周',
        records: records(),
        weights: {},
        savedQueries: []
    }, over || {});
}
function plugin(over) {
    const o = over || {};
    const p = {};
    p.storage = o.storage || { save() { return true; } };
    p.getCurrentChatId = () => 'chat-1';
    p.collectExport = () => ({ ok: true });
    p.engine = (o.noSource ? {} : { workbench: o.src || srcOf() });
    return p;
}
test('EA16-1 页面挂载与元数据', () => {
    const { page } = load();
    assert.match(page.VERSION, /l29ea16$/);
    assert.equal(page.PAGES.Q34.id, 'Q34');
    assert.equal(page.PAGES.Q34.plan, 'L29-EA16');
    assert.equal(page.PAGES.Q34.title, '查询工作台');
    assert.equal(page.PAGES.Q34.engine.global, 'LonShaQueryWorkbenchPage');
    assert.equal(page.PAGES.Q34.engine.part, 'buildView');
    assert.equal(page.PAGES.Q34.engine.file, 'query-workbench-page.js');
    assert.equal(typeof page.PAGES.Q34.run, 'function');
});
test('EA16-2 六段齐备且带两个落盘动作', () => {
    const { page, kit } = load();
    const model = page.PAGES.Q34.read({ kit, plugin: plugin() });
    assert.equal(model.face, 'ok');
    assert.equal(model.kpis.length, 6);
    assert.deepEqual(model.sections.map((s) => s.title),
        ['解析', '命中清单', '排除原因', '排序解释', '常用查询', '导出']);
    assert.deepEqual(model.actions.map((a) => a.id), ['save-query', 'save-export']);
    assert.equal(model.sections.every((s) => s.kind === 'table'), true);
});
test('EA16-3 解析逐词项带维度与原字', () => {
    const { page } = load();
    const view = page.buildView(plugin());
    const parse = view.sections.parse;
    assert.equal(parse.verdict, 'parsed');
    assert.equal(parse.terms, 2);
    assert.deepEqual(parse.rows.map((r) => r.dim), ['角色', '时间']);
    assert.deepEqual(parse.rows.map((r) => r.value), ['阿明', '上周']);
    assert.equal(parse.rows[0].raw, '角色');
    assert.match(parse.text, /按 角色=阿明、时间=上周 过滤/);
    assert.equal(view.summary.terms, 2);
});
test('EA16-4 解析失败时不出结果，只给位置', () => {
    const { page, kit } = load();
    const view = page.buildView(plugin({ src: srcOf({ query: '心情:好' }) }));
    assert.equal(view.face, 'error');
    assert.equal(view.reason, 'query-parse-failed');
    assert.ok(view.summary.blockers.includes('query-parse-failed'));
    assert.deepEqual(Object.keys(view.sections), ['parse', 'export']);
    assert.equal(view.sections.parse.verdict, 'parse-failed');
    assert.equal(view.sections.parse.errors.length, 1);
    /* 内核给的位置是词项扫完之后的下标（'心情:好' 共 4 字，1 基记 5），照实断不修饰。 */
    assert.match(view.sections.parse.text, /第 5 字 不认识的维度「心情」/);
    assert.match(view.sections.parse.text, /半解析的查询给出来的「没找到」是假话/);
    const model = page.PAGES.Q34.read({ kit, plugin: plugin({ src: srcOf({ query: '心情:好' }) }) });
    assert.equal(model.face, 'error');
    assert.match(model.errorText, /不认识的维度/);
});
test('EA16-5 空查询是 empty，不拿整库冒充', () => {
    const { page, kit } = load();
    const view = page.buildView(plugin({ src: srcOf({ query: '   ' }) }));
    assert.equal(view.face, 'empty');
    assert.equal(view.reason, 'query-required');
    assert.match(view.text, /空查询不是「全部都命中」/);
    assert.equal(page.PAGES.Q34.read({ kit, plugin: plugin({ src: srcOf({ query: '' }) }) }).face, 'empty');
});
test('EA16-6 命中清单计数走内核人话', () => {
    const { page } = load();
    const view = page.buildView(plugin());
    const hit = view.sections.hit;
    assert.equal(hit.verdict, 'hit');
    assert.equal(hit.hits, 2);
    assert.equal(hit.misses, 3);
    assert.deepEqual(hit.rows.map((r) => r.id), ['m1', 'm2']);
    assert.equal(hit.rows[0].character, '阿明');
    assert.match(hit.text, /命中 2 条/);
    assert.equal(view.summary.hits, 2);
    assert.equal(view.summary.misses, 3);
});
test('EA16-7 三种排除原因逐条分开写', () => {
    const { page } = load();
    const view = page.buildView(plugin());
    const miss = view.sections.miss;
    assert.equal(miss.verdict, 'miss-listed');
    assert.deepEqual(miss.rows.map((r) => r.id), ['m3', 'm4', 'm5']);
    assert.match(miss.rows[0].why, /角色「阿青」不含「阿明」/);
    assert.match(miss.rows[1].why, /缺字段「角色」/);
    assert.match(miss.rows[2].why, /时间「去年」不含「上周」/);
    assert.match(miss.text, /三种原因不合并/);
});
test('EA16-8 语法没问题但没命中时说法不同', () => {
    const { page } = load();
    const view = page.buildView(plugin({ src: srcOf({ query: '角色:不存在的人' }) }));
    const hit = view.sections.hit;
    assert.equal(hit.verdict, 'no-hit');
    assert.equal(hit.hits, 0);
    assert.match(hit.text, /语法没问题，但这一问一条都没捞到/);
    assert.equal(view.face, 'ok');
});
test('EA16-9 排序解释四路分项，缺分写未给不顶 0', () => {
    const { page } = load();
    const view = page.buildView(plugin());
    const rank = view.sections.rank;
    assert.equal(rank.verdict, 'ranked');
    assert.equal(rank.ranked, 2);
    assert.equal(rank.rows[0].id, 'm1');
    assert.equal(rank.rows[0].total, '2.4');
    assert.equal(rank.rows[0].complete, '齐');
    assert.equal(rank.rows[1].id, 'm2');
    assert.equal(rank.rows[1].recency, '未给');
    assert.equal(rank.rows[1].complete, '缺 1 路');
    assert.match(rank.text, /不顶 0/);
    assert.equal(view.summary.incomplete, 1);
    assert.deepEqual(view.summary.warnings, ['rank-incomplete']);
});
test('EA16-10 没有命中项时不编分数', () => {
    const { page } = load();
    const view = page.buildView(plugin({ src: srcOf({ query: '角色:不存在的人' }) }));
    const rank = view.sections.rank;
    assert.equal(rank.verdict, 'no-candidates');
    assert.equal(rank.rows.length, 0);
    assert.match(rank.text, /空清单不编分数/);
    assert.ok(view.summary.warnings.includes('no-candidates'));
});
test('EA16-11 存过的查询逐条复验，坏的那条点名', () => {
    const { page } = load();
    const view = page.buildView(plugin({
        src: srcOf({ savedQueries: ['角色:阿明', '心情:好', { query: '时间:上周' }] })
    }));
    const saved = view.sections.saved;
    assert.equal(saved.verdict, 'saved-query-broken');
    assert.equal(saved.saved, 3);
    assert.equal(saved.broken, 1);
    assert.deepEqual(saved.rows.map((r) => r.verdict), ['能用', '写错了', '能用']);
    assert.match(saved.rows[1].why, /不认识的维度「心情」/);
    assert.ok(view.summary.blockers.includes('saved-query-broken'));
    assert.equal(view.face, 'error');
});
test('EA16-12 常用查询两种状态各自不同形', () => {
    const { page } = load();
    const none = page.buildView(plugin()).sections.saved;
    assert.equal(none.verdict, 'no-saved');
    assert.match(none.text, /还没有存过的查询/);
    const ok = page.buildView(plugin({ src: srcOf({ savedQueries: ['角色:阿明'] }) })).sections.saved;
    assert.equal(ok.verdict, 'saved-ok');
    assert.match(ok.text, /都还能解析/);
});
test('EA16-13 自由文本按正文匹配', () => {
    const { page } = load();
    const view = page.buildView(plugin({ src: srcOf({ query: '角色:阿明 信' }) }));
    assert.equal(view.sections.parse.freeText, '信');
    assert.deepEqual(view.sections.hit.rows.map((r) => r.id), ['m1']);
    const miss = view.sections.miss.rows.filter((r) => r.id === 'm2')[0];
    assert.match(miss.why, /正文里没有「信」/);
});
test('EA16-14 导出含词项、命中与排除', () => {
    const { page } = load();
    const view = page.buildView(plugin());
    const exp = view.sections.export;
    assert.equal(exp.verdict, 'exported');
    assert.match(exp.text, /词项 角色（角色）=阿明/);
    assert.match(exp.text, /命中 m1：雨夜拾到一封信/);
    assert.match(exp.text, /排除 m4：缺字段「角色」/);
    assert.ok(exp.rows.length > 8);
    assert.equal(exp.rows[0].line, '1');
});
test('EA16-15 导出查漏：路径类字符串一出就报 leak', () => {
    const { page } = load();
    const recs = [{ id: 'x1', text: '存在' + ABS_X + ' 里', character: '阿明', time: '上周' }];
    const view = page.buildView(plugin({ src: srcOf({ records: recs }) }));
    assert.equal(view.sections.export.verdict, 'export-leaks-path');
    assert.ok(view.summary.blockers.includes('export-leaks-path'));
    assert.equal(view.face, 'error');
});
test('EA16-16 保存查询落盘成一条常用', async () => {
    const { page, store } = load();
    const p = plugin();
    const r = await page.PAGES.Q34.run(p, 'save-query');
    assert.equal(r.ok, true);
    assert.equal(r.persisted, true);
    assert.equal(r.hits, 2);
    const saved = store.read(p, 'Q34');
    assert.equal(saved.queries.length, 1);
    assert.equal(saved.queries[0].query, '角色:阿明 时间:上周');
    assert.equal(saved.queries[0].hits, 2);
    assert.equal(typeof saved.queries[0].at, 'number');
    await page.PAGES.Q34.run(p, 'save-query');
    assert.equal(store.read(p, 'Q34').queries.length, 1);
});
test('EA16-17 落盘导出、未知动作、解析失败与空查询各自可读', async () => {
    const { page, store } = load();
    const p = plugin();
    const e = await page.PAGES.Q34.run(p, 'save-export');
    assert.equal(e.ok, true);
    assert.ok(e.bytes > 0);
    assert.equal(store.read(p, 'Q34').export.hits, 2);
    const unknown = await page.PAGES.Q34.run(p, 'nope');
    assert.equal(unknown.reason, 'unknown-action');
    const blocked = await page.PAGES.Q34.run(plugin({ src: srcOf({ query: '心情:好' }) }), 'save-query');
    assert.equal(blocked.reason, 'blocked');
    assert.ok(blocked.blockers.includes('query-parse-failed'));
    const empty = await page.PAGES.Q34.run(plugin({ src: srcOf({ query: '' }) }), 'save-query');
    assert.equal(empty.reason, 'query-required');
});
test('EA16-18 缺席存储与四种缺席面各不同形', async () => {
    const { page } = load();
    const noStore = await load({ store: false }).page.PAGES.Q34.run(plugin(), 'save-query');
    assert.equal(noStore.reason, 'store-absent');
    assert.equal(page.buildView(plugin({ noSource: true })).reason, 'source-absent');
    assert.equal(page.buildView(plugin({ src: srcOf({ records: null }) })).reason, 'records-absent');
    const noSyntax = load({ syntax: false }).page.buildView(plugin());
    assert.equal(noSyntax.reason, 'kernel-absent');
    assert.match(noSyntax.text, /词项与错误位置都不可判/);
    const noRank = load({ rank: false }).page.buildView(plugin());
    assert.equal(noRank.reason, 'rank-kernel-absent');
    assert.match(noRank.text, /说不清/);
});
test('EA16-19 plugin 缺席时读页给 absent 而不是空结果', () => {
    const { page, kit } = load();
    const blank = page.PAGES.Q34.read({ kit, plugin: null });
    assert.equal(blank.face, 'absent');
    assert.match(blank.absentText, /不是「一条没命中」/);
});
test('EA16-20 渲染只读且三处接线在位', () => {
    const { page, kit } = load();
    const src = srcOf({ savedQueries: ['角色:阿明'] });
    const before = JSON.stringify(src);
    const model = page.PAGES.Q34.read({ kit, plugin: plugin({ src }) });
    assert.equal(model.face, 'ok');
    assert.equal(JSON.stringify(src), before);
    const registry = read('player-page-registry.js');
    assert.match(registry, /qw: \{/);
    assert.match(registry, /LonShaQueryWorkbenchPage/);
    assert.match(registry, /query-workbench-page\.js/);
    assert.ok(registry.includes("'cp', 'qw'"));
    const manifest = JSON.parse(read('manifest.json'));
    assert.ok(manifest.extra_js.includes('query-workbench-page.js'));
});