// tests/v4189_l29_ba15_query_syntax.test.mjs - L29-BA15 查询解析（六件成对）
// 1) 六维白名单（逐别名回验）；2) 双语别名；3) 命名错误带位置；
// 4) 词项保真（按 at 切回原文必须逐字相等 + 引号/URL 契约）；5) 解析预览；
// 6) 与自然语言等价（只认宿主给的同义句）。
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
function load(withKernel = true) {
    const files = [
        ['player-page-kit.js', 'LonShaPlayerPageKit'],
        ['player-faces-store.js', 'LonShaPlayerFacesStore']
    ];
    if (withKernel) files.push(['query-syntax.js', 'LonShaQuerySyntax']);
    files.push(['query-syntax-page.js', 'LonShaQuerySyntaxPage']);
    const win = makeWin(files);
    return { win, S: win.LonShaQuerySyntax, kit: win.LonShaPlayerPageKit, store: win.LonShaPlayerFacesStore, page: win.LonShaQuerySyntaxPage };
}
function plugin(src, over) {
    const p = Object.assign({}, over || {});
    p.storage = p.storage || { save() { return true; } };
    p.getCurrentChatId = p.getCurrentChatId || (() => 'chat-1');
    p.collectExport = p.collectExport || (() => ({ ok: true }));
    p.engine = { querySyntax: src };
    return p;
}
const TEXT = '人物:阿绣 时间:上周 提过钱';

test('BA15-1 页面挂载与元数据', () => {
    const { page } = load();
    assert.equal(typeof page.VERSION, 'string');
    assert.equal(page.PAGES.Q15.plan, 'L29-BA15');
    assert.equal(page.PAGES.Q15.engine.global, 'LonShaQuerySyntaxPage');
    assert.equal(page.PAGES.Q15.engine.file, 'query-syntax-page.js');
});

test('BA15-2 无源判 absent，缺内核各段列红', () => {
    const { page } = load();
    assert.equal(page.buildView(null).reason, 'source-absent');
    assert.match(page.buildView(null).text, /不冒充「查得准」/);
    const off = load(false);
    const v = off.page.buildView(plugin({ text: TEXT }));
    assert.equal(v.sections.dims.face, 'error');
    assert.match(v.sections.dims.text, /列不出维度白名单/);
    assert.equal(v.sections.parse.face, 'error');
    assert.ok(v.summary.blockers.indexOf('dims') >= 0);
});

test('BA15-3 六维白名单逐别名回验全通', () => {
    const { page, S } = load();
    const v = page.buildView(plugin({ text: TEXT }));
    assert.equal(v.sections.dims.face, 'ok');
    assert.equal(v.summary.dims, Object.keys(S.DIMS).length);
    assert.equal(v.summary.dims, 6);
    assert.equal(v.sections.dims.rows.filter((r) => r.state !== '全通').length, 0);
});

test('BA15-4 双语别名：中文/英文/大小写都归到同一维', () => {
    const { S } = load();
    assert.equal(S.dimOf('人物'), 'character');
    assert.equal(S.dimOf('角色'), 'character');
    assert.equal(S.dimOf('WHO'), 'character');
    assert.equal(S.dimOf('地点'), 'scene');
    assert.equal(S.dimOf('where'), 'scene');
    assert.equal(S.dimOf('不存在的维度'), null);
});

test('BA15-5 词项表逐个给出维度/原文/值/位置', () => {
    const { page } = load();
    const v = page.buildView(plugin({ text: TEXT }));
    assert.equal(v.sections.parse.face, 'ok');
    assert.equal(v.summary.terms, 2);
    const rows = v.sections.parse.rows;
    assert.equal(rows[0].dim, 'character');
    assert.equal(rows[0].raw, '人物');
    assert.equal(rows[0].value, '阿绣');
    assert.equal(rows[0].at, 1);
    assert.equal(rows[1].dim, 'time');
    assert.equal(rows[1].value, '上周');
    assert.equal(v.sections.parse.freeText, '提过钱');
});

test('BA15-6 命名错误带 1 基位置与原文片段', () => {
    const { page } = load();
    const v = page.buildView(plugin({ text: '颜色:红 人物:阿绣' }));
    assert.equal(v.sections.errors.face, 'error');
    assert.equal(v.summary.errors, 1);
    const row = v.sections.errors.rows[0];
    assert.equal(row.at, 1);
    assert.equal(row.span, '颜色:红');
    assert.equal(row.beyond, false);
    assert.match(row.why, /不认识的维度「颜色」/);
    assert.match(row.why, /character \/ scene \/ time \/ source \/ state \/ tag/);
    assert.match(row.around, /^颜色:红/);
    /* 短句不得印出原文里不存在的位置：4 字文本最多有第 4 字。 */
    const short = page.buildView(plugin({ text: '颜色:红' }));
    const srow = short.sections.errors.rows[0];
    assert.equal(srow.at, 1);
    assert.equal(srow.span, '颜色:红');
    assert.equal(srow.end, 4);
    assert.doesNotMatch(short.sections.errors.text, /第 5 字/);
});

test('BA15-7 空值时点名（不静默放过）', () => {
    const { page } = load();
    const v = page.buildView(plugin({ text: '人物: 时间:上周' }));
    assert.equal(v.sections.errors.face, 'error');
    assert.match(v.sections.errors.rows[0].why, /后面没有值/);
});

test('BA15-8 词项保真：按 at 切回原文逐字相等', () => {
    const { page } = load();
    const v = page.buildView(plugin({ text: TEXT }));
    assert.equal(v.sections.fidelity.face, 'ok');
    assert.equal(v.summary.fidelityBad, 0);
    const rows = v.sections.fidelity.rows;
    assert.equal(rows[0].slice, '人物');
    assert.equal(rows[0].state, '原文对得上');
});

test('BA15-9 引号值含空格与 URL 不被切开（契约探针）', () => {
    const { page } = load();
    const v = page.buildView(plugin({ text: TEXT }));
    const quoted = v.sections.fidelity.rows.filter((r) => r.dim === '(引号)')[0];
    const url = v.sections.fidelity.rows.filter((r) => r.dim === '(URL)')[0];
    assert.equal(quoted.state, '保真通过');
    assert.equal(quoted.value, '保留');
    assert.equal(url.state, '保真通过');
    assert.equal(url.value, '不误报');
    assert.equal(quoted.at, null);
});

test('BA15-10 位置算错时保真必须列红（用坏内核注入）', () => {
    const { page } = load();
    const badKernel = {
        DIMS: { character: ['角色', '人物'] },
        dimOf: (n) => (n === '人物' ? 'character' : null),
        parse: () => ({ ok: true, terms: [{ dim: 'character', raw: '人物', value: 'x', at: 99 }], freeText: '', errors: [], reading: 'query-ok:1' }),
        describe: () => 'x',
        countLine: () => 'x'
    };
    const v = page.buildView(plugin({ syntax: badKernel, text: TEXT }));
    assert.equal(v.sections.fidelity.face, 'error');
    assert.equal(v.summary.fidelityBad, 1);
    assert.match(v.sections.fidelity.text, /位置算错了/);
    assert.equal(v.sections.fidelity.rows[0].slice, '(越界)');
});

test('BA15-11 解析预览：读数/词项数/自由文本/describe/计数口径', () => {
    const { page } = load();
    const v = page.buildView(plugin({ text: TEXT }));
    assert.equal(v.sections.preview.face, 'ok');
    const byMetric = {};
    v.sections.preview.rows.forEach((r) => { byMetric[r.metric] = r.value; });
    assert.equal(byMetric['解析读数'], 'query-ok:2');
    assert.equal(byMetric['词项数'], 2);
    assert.equal(byMetric['自由文本'], '提过钱');
    assert.match(byMetric['预览'], /按 人物=阿绣、时间=上周 过滤/);
    assert.match(byMetric['计数口径(0 命中)'], /语法没问题，但这一问一条都没捞到/);
});

test('BA15-12 解析失败时计数口径必须与「查无结果」不同形', () => {
    const { page, S } = load();
    const bad = S.parse('颜色:红');
    assert.equal(bad.ok, false);
    const line = S.countLine(bad, 0);
    assert.match(line, /查询没解析成功/);
    assert.match(line, /这不是「库里没有」/);
    const v = page.buildView(plugin({ text: '颜色:红' }));
    assert.equal(v.sections.preview.face, 'ok');
    const metric = v.sections.preview.rows.filter((r) => r.metric === '计数口径(0 命中)')[0];
    assert.match(metric.value, /这不是「库里没有」/);
});

test('BA15-13 自然语言等价：给同义句才判，等价通过', () => {
    const { page } = load();
    const v = page.buildView(plugin({ text: TEXT, natural: '提过钱' }));
    assert.equal(v.sections.parity.face, 'ok');
    assert.equal(v.summary.parity, true);
    assert.equal(v.sections.parity.rows.filter((r) => r.metric === '判定')[0].value, '等价');
});

test('BA15-14 自然语言不等价必须列红并点名两边', () => {
    const { page } = load();
    const v = page.buildView(plugin({ text: TEXT, natural: '提过钱的那几条' }));
    assert.equal(v.sections.parity.face, 'error');
    assert.equal(v.summary.parity, false);
    assert.match(v.sections.parity.text, /「提过钱」/);
    assert.match(v.sections.parity.text, /不是同一套条件/);
    assert.ok(v.summary.blockers.indexOf('natural-mismatch') >= 0);
});

test('BA15-15 没给同义句时判 absent（不拿自由文本自证）', () => {
    const { page } = load();
    const v = page.buildView(plugin({ text: TEXT }));
    assert.equal(v.sections.parity.face, 'absent');
    assert.match(v.sections.parity.text, /不拿自由文本自证/);
});

test('BA15-16 用例表逐条给词项/自由文本/状态', () => {
    const { page } = load();
    const v = page.buildView(plugin({
        text: TEXT,
        cases: [{ text: '人物:阿绣' }, { text: '颜色:红' }, { text: '随手一问' }]
    }));
    assert.equal(v.sections.cases.face, 'ok');
    assert.equal(v.summary.cases, 3);
    assert.equal(v.sections.cases.rows[0].state, '可解析');
    assert.match(v.sections.cases.rows[1].state, /错 1 处：第 1 字/);
    assert.equal(v.sections.cases.rows[2].free, '随手一问');
    assert.match(v.sections.cases.text, /用来验错，不是缺陷/);
});

test('BA15-17 没给文本时各段判 absent（不冒充解析过）', () => {
    const { page } = load();
    const v = page.buildView(plugin({}));
    assert.equal(v.sections.parse.face, 'absent');
    assert.match(v.sections.parse.text, /不冒充「解析过」/);
    assert.equal(v.sections.errors.face, 'absent');
    assert.equal(v.sections.fidelity.face, 'absent');
    assert.equal(v.sections.preview.face, 'absent');
    assert.equal(v.sections.cases.face, 'absent');
});

test('BA15-18 落盘解析读数', async () => {
    const { page, store } = load();
    const p = plugin({ text: TEXT, natural: '提过钱' });
    const r = await page.PAGES.Q15.run(p, 'save-report');
    assert.equal(r.ok, true);
    assert.equal(r.terms, 2);
    const rec = store.read(p, 'Q15');
    assert.equal(rec.report.terms, 2);
    assert.equal(rec.report.errors, 0);
    assert.equal(rec.report.freeText, '提过钱');
    assert.equal(rec.report.parity, true);
});

test('BA15-19 错词本：有错才写，没错拒绝', async () => {
    const { page, store } = load();
    const good = await page.PAGES.Q15.run(plugin({ text: TEXT }), 'save-reject-book');
    assert.equal(good.ok, false);
    assert.equal(good.reason, 'no-errors');
    const badPlugin = plugin({ text: '颜色:红 人物:阿绣' });
    const bad = await page.PAGES.Q15.run(badPlugin, 'save-reject-book');
    assert.equal(bad.ok, true);
    assert.equal(bad.count, 1);
    const rec = store.read(badPlugin, 'Q15');
    assert.equal(rec.rejects.length, 1);
    assert.equal(rec.rejects[0].at1, 1);
    assert.match(rec.rejects[0].why, /不认识的维度「颜色」/);
});

test('BA15-20 失败自证、未知动作与注册表接线', async () => {
    const { page, kit } = load();
    const bad = plugin({ text: TEXT }, { storage: { save() { return false; } } });
    const r = await page.PAGES.Q15.run(bad, 'save-report');
    assert.equal(r.ok, false);
    assert.equal(r.persisted, false);
    assert.equal((await page.PAGES.Q15.run(plugin({ text: TEXT }), 'nope')).reason, 'unknown-action');
    assert.equal(page.PAGES.Q15.read({ kit, plugin: null }).face, 'absent');
    const model = page.PAGES.Q15.read({ kit, plugin: plugin({ text: TEXT, natural: '提过钱' }) });
    assert.equal(model.face, 'ok');
    assert.deepEqual(kit.judgeModel(model), []);
    assert.match(read('player-page-registry.js'), /global: 'LonShaQuerySyntaxPage', file: 'query-syntax-page\.js'/);
    assert.match(read('player-page-registry.js'), /'cal', 'qs'/); /* [老化钉子] 去掉「这几项在表尾」的 \] ，只钉相邻登记 */
    const man = JSON.parse(read('manifest.json'));
    assert.ok(man.extra_js.indexOf('query-syntax-page.js') >= 0, 'query-syntax-page.js must stay registered in extra_js'); /* [老化钉子] 原来钉「必须是清单最后一项」，后续包持续追加就永久变红；改成钉「在清单里」 */
});