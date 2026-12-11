// tests/v4207_l29_ea15_cross_archive_copy.test.mjs - L29-EA15 跨档案复制（六件成对）
// 1) 来源识别；2) 五档裁决；3) 冲突原值；4) 疑似复制品；5) 合并预览；6) 校验和自证。
// 纪律：一律走内核；冲突一条都不覆盖；malformed 与 empty 不同形；需要人裁决的单独计数。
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
    if (o.kernel !== false) files.push(['memory-portability.js', 'LonShaMemoryPortability']);
    files.push(['cross-archive-copy-page.js', 'LonShaCrossArchiveCopyPage']);
    const win = makeWin(files);
    return {
        win,
        kit: win.LonShaPlayerPageKit,
        store: win.LonShaPlayerFacesStore,
        kernel: win.LonShaMemoryPortability,
        page: win.LonShaCrossArchiveCopyPage
    };
}
/* 库里三条：a 同一条、b 有 time、c 旧的三。
 * 注意 subject / type 写全：内核指纹认 id+subject+type+text+time，
 * 少写一个字段就会被判成「不同一条」而不是真重复（这本身就是内核的口径）。 */
function existing() {
    return [
        { id: 'a', text: '同一条', subject: '阿明', type: 'memory' },
        { id: 'b', text: '旧的', time: '1', subject: '阿明', type: 'memory' },
        { id: 'c', text: '旧的三', subject: '阿明', type: 'memory' }
    ];
}
/* 进来四条：真重复 a、冲突 b（time 不同）、新增 d、正文与 a 相同的另一个 id d2。 */
function incoming() {
    return [
        { id: 'a', text: '同一条', subject: '阿明', type: 'memory' },
        { id: 'b', text: '旧的', time: '2', subject: '阿明', type: 'memory' },
        { id: 'd', text: '新的', subject: '甲' },
        { id: 'd2', text: '同一条', subject: '甲' }
    ];
}
function srcOf(over) {
    return Object.assign({ existing: existing(), incoming: incoming() }, over || {});
}
function plugin(over) {
    const o = over || {};
    const p = {};
    p.storage = o.storage || { save() { return true; } };
    p.getCurrentChatId = () => 'chat-1';
    p.collectExport = () => ({ ok: true });
    p.engine = (o.noSource ? {} : { copy: o.src || srcOf() });
    return p;
}
test('EA15-1 页面挂载与元数据', () => {
    const { page } = load();
    assert.match(page.VERSION, /l29ea15$/);
    assert.equal(page.PAGES.Q33.id, 'Q33');
    assert.equal(page.PAGES.Q33.plan, 'L29-EA15');
    assert.equal(page.PAGES.Q33.title, '跨档案复制');
    assert.equal(page.PAGES.Q33.engine.global, 'LonShaCrossArchiveCopyPage');
    assert.equal(page.PAGES.Q33.engine.part, 'buildView');
    assert.equal(page.PAGES.Q33.engine.file, 'cross-archive-copy-page.js');
    assert.equal(typeof page.PAGES.Q33.run, 'function');
});
test('EA15-2 六段齐备且带两个落盘动作', () => {
    const { page, kit } = load();
    const model = page.PAGES.Q33.read({ kit, plugin: plugin() });
    assert.equal(model.face, 'ok');
    assert.equal(model.kpis.length, 6);
    assert.deepEqual(model.sections.map((s) => s.title),
        ['来源识别', '五档裁决', '冲突原值', '疑似复制品', '合并预览', '校验和自证']);
    assert.deepEqual(model.actions.map((a) => a.id), ['save-copy', 'save-export']);
    assert.equal(model.sections.every((s) => s.kind === 'table'), true);
});
test('EA15-3 数组来源按外部包读入并逐条点名', () => {
    const { page } = load();
    const view = page.buildView(plugin());
    const src = view.sections.source;
    assert.equal(src.verdict, 'imported');
    assert.equal(src.count, 4);
    assert.equal(src.rows.length, 4);
    assert.equal(src.rows[0].id, 'a');
    assert.equal(src.rows[0].subject, '阿明');
    assert.match(src.text, /形态 array/);
    assert.match(src.text, /读进 4 条/);
    assert.equal(view.summary.imported, 4);
});
test('EA15-4 世界书来源走世界书读入口', () => {
    const { page } = load();
    const view = page.buildView(plugin({
        src: srcOf({
            incoming: { entries: [{ uid: 1, key: ['阿明'], content: '阿明是店长' }] }
        })
    }));
    const src = view.sections.source;
    assert.equal(src.verdict, 'imported');
    assert.equal(src.count, 1);
    assert.equal(src.rows[0].subject, '阿明');
    assert.match(src.text, /世界书来源/);
    assert.match(src.text, /扫描 1 条/);
});
test('EA15-5 认不出的来源走 malformed，不冒充导入 0 条', () => {
    const { page } = load();
    const view = page.buildView(plugin({ src: srcOf({ incoming: 42 }) }));
    assert.equal(view.face, 'error');
    assert.equal(view.reason, 'source-malformed');
    assert.ok(view.summary.blockers.includes('source-malformed'));
    assert.equal(view.sections.source.verdict, 'malformed');
    assert.match(view.sections.source.text, /不按「导入 0 条」蒙过去/);
    const pack = page.buildView(plugin({ src: srcOf({ incoming: { whatever: 1 } }) }));
    assert.equal(pack.face, 'error');
    assert.match(pack.sections.source.text, /no-known-array-field/);
});
test('EA15-6 读出的条目一条可用都没有时是 empty', () => {
    const { page, kit } = load();
    const view = page.buildView(plugin({ src: srcOf({ incoming: [] }) }));
    assert.equal(view.face, 'empty');
    assert.equal(view.sections.source.verdict, 'no-usable-entries');
    assert.match(view.sections.source.text, /不是「已经全都一样了」/);
    const model = page.PAGES.Q33.read({ kit, plugin: plugin({ src: srcOf({ incoming: [] }) }) });
    assert.equal(model.face, 'empty');
});
test('EA15-7 五档裁决逐档计数', () => {
    const { page } = load();
    const view = page.buildView(plugin());
    const v = view.sections.verdict;
    assert.equal(v.verdict, 'reconciled');
    assert.deepEqual(v.counts, { insert: 1, merge: 0, duplicate: 1, conflict: 1, nearDup: 1 });
    assert.equal(v.needsHuman, 2);
    assert.equal(v.rows.length, 5);
    assert.deepEqual(v.rows.map((r) => r.bucket), ['新增', '可合并', '真重复', '冲突', '疑似复制品']);
    assert.match(v.rows[3].note, /不覆盖/);
    assert.match(v.text, /需要人裁决的有 2 条/);
    assert.deepEqual(view.summary.warnings, ['needs-human']);
    assert.deepEqual(view.summary.blockers, []);
});
test('EA15-8 冲突逐字段并排放双方原值且不改库', () => {
    const { page } = load();
    const src = srcOf();
    const before = JSON.stringify(src);
    const view = page.buildView(plugin({ src }));
    const cf = view.sections.conflict;
    assert.equal(cf.verdict, 'conflict-listed');
    assert.equal(cf.conflicts, 1);
    assert.equal(cf.rows.length, 1);
    assert.equal(cf.rows[0].id, 'b');
    assert.equal(cf.rows[0].field, 'time');
    assert.equal(cf.rows[0].base, '1');
    assert.equal(cf.rows[0].incoming, '2');
    assert.match(cf.text, /一个都不覆盖/);
    assert.equal(JSON.stringify(src), before);
});
test('EA15-9 没有冲突时不编冲突', () => {
    const { page } = load();
    const view = page.buildView(plugin({
        src: srcOf({ existing: [{ id: 'a', text: '同一条' }], incoming: [{ id: 'd', text: '新的' }] })
    }));
    const cf = view.sections.conflict;
    assert.equal(cf.verdict, 'no-conflict');
    assert.equal(cf.rows.length, 0);
    assert.match(cf.text, /没有同 id 冲突/);
});
test('EA15-10 疑似复制品单列且不替人丢', () => {
    const { page } = load();
    const view = page.buildView(plugin());
    const nd = view.sections.nearDup;
    assert.equal(nd.verdict, 'near-dup-listed');
    assert.equal(nd.nearDup, 1);
    assert.equal(nd.rows[0].id, 'd2');
    assert.equal(nd.rows[0].sameAs, 'a');
    assert.match(nd.text, /不替你丢/);
});
test('EA15-11 合并只补空字段并逐条列出补什么', () => {
    const { page } = load();
    const view = page.buildView(plugin({
        src: srcOf({
            existing: [{ id: 'm', text: '有正文', time: '', subject: '阿明', type: 'memory' }],
            incoming: [{ id: 'm', text: '有正文', time: '2020', subject: '阿明', type: 'memory' }]
        })
    }));
    const mg = view.sections.merge;
    assert.equal(mg.verdict, 'merge-preview');
    assert.equal(mg.merges, 1);
    assert.equal(mg.rows[0].id, 'm');
    assert.match(mg.rows[0].fill, /time=2020/);
    assert.match(mg.rows[0].note, /只填库里为空的字段/);
    assert.equal(view.summary.merges, 1);
});
test('EA15-12 没有可合并项时不空撑一段', () => {
    const { page } = load();
    const view = page.buildView(plugin());
    const mg = view.sections.merge;
    assert.equal(mg.verdict, 'no-merge');
    assert.equal(mg.rows.length, 0);
    assert.match(mg.text, /没有中间地带/);
});
test('EA15-13 校验和自证：同值同哈希、错值判假', () => {
    const { page, kernel } = load();
    const view = page.buildView(plugin());
    const vs = view.sections.verify;
    assert.equal(vs.verdict, 'verified');
    assert.equal(vs.count, 1);
    assert.match(vs.checksum, /^fnv1a:/);
    assert.equal(vs.rows[0].item, '复制后条数');
    assert.equal(vs.rows[0].value, '1');
    assert.equal(vs.rows[2].value, '通过');
    assert.equal(vs.rows[3].value, '判假（合格）');
    assert.match(vs.text, /换档之后靠它自证没被改过/);
    const items = kernel.reconcile(existing(), incoming()).result.insert;
    const a = kernel.exportPack(items, {});
    const b = kernel.exportPack(items, {});
    assert.equal(a.checksum, b.checksum);
    assert.equal(a.verify('fnv1a:wrong'), false);
});
test('EA15-14 复制后没有新增就不编校验和', () => {
    const { page } = load();
    const view = page.buildView(plugin({
        src: srcOf({
            existing: [{ id: 'a', text: '同一条', subject: '阿明', type: 'memory' }],
            incoming: [{ id: 'a', text: '同一条', subject: '阿明', type: 'memory' }]
        })
    }));
    const vs = view.sections.verify;
    assert.equal(vs.verdict, 'nothing-to-pack');
    assert.equal(vs.rows.length, 0);
    assert.equal(vs.checksum, undefined);
    assert.equal(view.summary.checksum, '');
    assert.match(vs.text, /空包不编校验和/);
});
test('EA15-15 导出含来源条目、冲突字段与复制品', () => {
    const { page } = load();
    const view = page.buildView(plugin());
    const exp = view.sections.export;
    assert.equal(exp.verdict, 'exported');
    assert.match(exp.text, /条 a（阿明）/);
    assert.match(exp.text, /冲突 b 字段 time/);
    assert.match(exp.text, /复制品 d2 与 a 正文相同/);
    assert.ok(exp.rows.length > 10);
    assert.equal(exp.rows[0].line, '1');
});
test('EA15-16 导出查漏：路径类字符串一出就报 leak', () => {
    const { page } = load();
    const view = page.buildView(plugin({
        src: srcOf({ incoming: [{ id: 'x', text: '存到' + ABS_X + ' 了' }] })
    }));
    assert.equal(view.sections.export.verdict, 'export-leaks-path');
    assert.ok(view.summary.blockers.includes('export-leaks-path'));
    assert.equal(view.face, 'error');
});
test('EA15-17 落盘读数与导出各自可读', async () => {
    const { page, store } = load();
    const p = plugin();
    const w = await page.PAGES.Q33.run(p, 'save-copy');
    assert.equal(w.ok, true);
    assert.equal(w.persisted, true);
    assert.equal(w.imported, 4);
    const saved = store.read(p, 'Q33');
    assert.equal(saved.copy.insert, 1);
    assert.equal(saved.copy.duplicate, 1);
    assert.equal(saved.copy.conflict, 1);
    assert.equal(saved.copy.nearDup, 1);
    assert.equal(saved.copy.needsHuman, 2);
    const e = await page.PAGES.Q33.run(p, 'save-export');
    assert.equal(e.ok, true);
    assert.ok(e.bytes > 0);
    assert.match(store.read(p, 'Q33').export.checksum, /^fnv1a:/);
});
test('EA15-18 未知动作、malformed 与缺席存储各自可读', async () => {
    const { page } = load();
    const unknown = await page.PAGES.Q33.run(plugin(), 'nope');
    assert.equal(unknown.reason, 'unknown-action');
    const malformed = await page.PAGES.Q33.run(plugin({ src: srcOf({ incoming: 42 }) }), 'save-copy');
    assert.equal(malformed.reason, 'blocked');
    assert.ok(malformed.blockers.includes('source-malformed'));
    const noStore = await load({ store: false }).page.PAGES.Q33.run(plugin(), 'save-copy');
    assert.equal(noStore.reason, 'store-absent');
});
test('EA15-19 三种缺席各不同形', () => {
    const { page } = load();
    const noSource = page.buildView(plugin({ noSource: true }));
    assert.equal(noSource.reason, 'source-absent');
    assert.match(noSource.text, /不假装「已经对齐」/);
    const noExisting = page.buildView(plugin({ src: srcOf({ existing: null }) }));
    assert.equal(noExisting.reason, 'existing-absent');
    assert.match(noExisting.text, /空库与「没加载」不能同形/);
    const noKernel = load({ kernel: false }).page.buildView(plugin());
    assert.equal(noKernel.reason, 'kernel-absent');
    assert.match(noKernel.text, /这一页不做/);
});
test('EA15-20 渲染只读、plugin 缺席、三处接线在位', () => {
    const { page, kit } = load();
    const src = srcOf();
    const before = JSON.stringify(src);
    const model = page.PAGES.Q33.read({ kit, plugin: plugin({ src }) });
    assert.equal(model.face, 'ok');
    assert.equal(JSON.stringify(src), before);
    const blank = page.PAGES.Q33.read({ kit, plugin: null });
    assert.equal(blank.face, 'absent');
    const registry = read('player-page-registry.js');
    assert.match(registry, /cp: \{/);
    assert.match(registry, /LonShaCrossArchiveCopyPage/);
    assert.match(registry, /cross-archive-copy-page\.js/);
    assert.ok(registry.includes("'mg', 'cp'"));
    const manifest = JSON.parse(read('manifest.json'));
    assert.ok(manifest.extra_js.includes('cross-archive-copy-page.js'));
});