// tests/v4205_l29_ea13_archive_overview.test.mjs - L29-EA13 多档案总览（六件成对）
// 1) 清单与体积；2) 体检；3) 最近变化；4) 对比；5) 清理候选；6) 导出。
// 纪律：一律走内核；契约缺席不出清理候选；判不了的单列；本页只列不删。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './_iife_load.mjs';

/* [P1 位置无关] 这些绝对路径只用于「文本里真出现绝对路径」的被测场景，
 * 运行时拼出来，源码里不留 /home/ 字面量（scan_cross_repo_binding P1）。 */
const ABS_HOME = ['', 'home', 'user'].join('/');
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
    if (o.kernel !== false) files.push(['archive-audit.js', 'LonShaArchiveAudit']);
    files.push(['archive-overview-page.js', 'LonShaArchiveOverviewPage']);
    const win = makeWin(files);
    return {
        win,
        kit: win.LonShaPlayerPageKit,
        store: win.LonShaPlayerFacesStore,
        kernel: win.LonShaArchiveAudit,
        page: win.LonShaArchiveOverviewPage
    };
}
/* 四档混装：一档正常（有可清理）、一档无契约、一档契约不可读、一档载荷畸形。 */
function archMixed() {
    return [
        {
            id: 'a1', name: '主线', updatedAt: 1700000000000,
            activeKeys: { ledgerLog: 'ledger', configPrefs: 'config' },
            payload: { ledgerLog: { n: 1 }, configPrefs: { theme: 'dark' }, oldState: [1, 2, 3], memoNote: '旧笔记' }
        },
        {
            id: 'a2', name: '支线', updatedAt: 1700000500000,
            activeKeys: null,
            payload: { ledgerLog: { n: 2 }, stray: 1 }
        },
        {
            id: 'a3', name: '旧导入', updatedAt: null,
            activeKeys: 12345,
            payload: { foo: 1, bar: 2 }
        },
        {
            id: 'a4', name: '坏档', updatedAt: 1700000900000,
            activeKeys: ['x'],
            payload: 'not-an-object'
        }
    ];
}
/* 两档干净：活键全覆盖，没有可清理也没有判不了的。 */
function archClean() {
    return [
        {
            id: 'c1', name: '主线', updatedAt: 1700000000000,
            activeKeys: ['ledgerLog', 'stateBag'],
            payload: { ledgerLog: { n: 1 }, stateBag: { k: 'v' } }
        },
        {
            id: 'c2', name: '支线', updatedAt: 1700000100000,
            activeKeys: { ledgerLog: 'ledger' },
            payload: { ledgerLog: { n: 2 } }
        }
    ];
}
function plugin(over) {
    const o = over || {};
    const p = {};
    p.storage = o.storage || { save() { return true; } };
    p.getCurrentChatId = () => 'chat-1';
    p.collectExport = () => ({ ok: true });
    p.engine = (o.noSource ? {} : { archives: o.src || { archives: archClean() } });
    return p;
}
/* 用内核自己算一遍期望值：页面不许比内核多数一个键、多量一个字节。 */
function expectTotals(kernel, archives) {
    let keys = 0;
    let bytes = 0;
    let biggest = '';
    let best = -1;
    archives.forEach((a, i) => {
        const r = kernel.classifyArchive(a.payload, a.activeKeys);
        keys += r.stats.total.count;
        bytes += r.stats.total.bytes;
        const name = a.name || a.id || ('档 ' + i);
        if (r.stats.total.bytes > best) { best = r.stats.total.bytes; biggest = name; }
    });
    return { keys, bytes, biggest };
}
test('EA13-1 页面挂载与元数据', () => {
    const { page } = load();
    assert.match(page.VERSION, /l29ea13$/);
    assert.equal(page.PAGES.Q31.id, 'Q31');
    assert.equal(page.PAGES.Q31.plan, 'L29-EA13');
    assert.equal(page.PAGES.Q31.title, '多档案总览');
    assert.equal(page.PAGES.Q31.engine.global, 'LonShaArchiveOverviewPage');
    assert.equal(page.PAGES.Q31.engine.part, 'buildView');
    assert.equal(page.PAGES.Q31.engine.file, 'archive-overview-page.js');
    assert.equal(typeof page.buildView, 'function');
    assert.equal(typeof page.PAGES.Q31.run, 'function');
});
test('EA13-2 六段齐备且带两个落盘动作', () => {
    const { page, kit } = load();
    const model = page.PAGES.Q31.read({ kit, plugin: plugin() });
    assert.equal(model.face, 'ok');
    assert.equal(model.kpis.length, 6);
    assert.deepEqual(model.sections.map((s) => s.title),
        ['清单与体积', '体检', '最近变化', '对比', '清理候选', '导出']);
    assert.deepEqual(model.actions.map((a) => a.id), ['save-overview', 'save-export']);
    assert.equal(model.actions[0].label, '落盘本次总览读数');
    assert.equal(model.sections.every((s) => s.kind === 'table'), true);
});
test('EA13-3 清单体积按内核合计，最大档点名', () => {
    const { page, kernel } = load();
    const archives = archMixed();
    const view = page.buildView(plugin({ src: { archives } }));
    const want = expectTotals(kernel, archives);
    const list = view.sections.list;
    assert.equal(list.verdict, 'listed');
    assert.equal(list.count, 4);
    assert.equal(list.keys, want.keys);
    assert.equal(list.bytes, want.bytes);
    assert.equal(list.biggest, want.biggest);
    assert.equal(list.rows.length, 4);
    assert.match(list.text, /体积最大的是「/);
    assert.match(list.text, /判不了的档不进合计/);
});
test('EA13-4 空批是 empty，不说「都很干净」', () => {
    const { page, kit } = load();
    const view = page.buildView(plugin({ src: { archives: [] } }));
    assert.equal(view.face, 'empty');
    assert.equal(view.sections.list.verdict, 'no-archive');
    assert.match(view.sections.list.text, /不是「都很干净」/);
    const model = page.PAGES.Q31.read({ kit, plugin: plugin({ src: { archives: [] } }) });
    assert.equal(model.face, 'empty');
    assert.match(model.emptyText, /没有可看的档/);
});
test('EA13-5 契约缺席出 blocker 且不出清理候选', () => {
    const { page } = load();
    const view = page.buildView(plugin({ src: { archives: archMixed() } }));
    assert.ok(view.summary.blockers.includes('contract-absent'));
    const healthRow = view.sections.health.rows.filter((r) => r.name === '支线')[0];
    assert.match(healthRow.note, /没有契约/);
    const rows = view.sections.cleanup.rows.filter((r) => r.archive === '支线');
    assert.equal(rows.length, 0);
    assert.ok(view.sections.cleanup.blocked.includes('支线'));
});
test('EA13-6 契约不可读出 contract-unusable', () => {
    const { page } = load();
    const view = page.buildView(plugin({ src: { archives: archMixed() } }));
    assert.ok(view.summary.blockers.includes('contract-unusable'));
    const row = view.sections.health.rows.filter((r) => r.name === '旧导入')[0];
    assert.match(row.note, /契约不可读/);
    assert.equal(view.sections.cleanup.rows.filter((r) => r.archive === '旧导入').length, 0);
});
test('EA13-7 载荷畸形出 archive-invalid 且状态是判不了', () => {
    const { page } = load();
    const view = page.buildView(plugin({ src: { archives: archMixed() } }));
    assert.ok(view.summary.blockers.includes('archive-invalid'));
    const row = view.sections.health.rows.filter((r) => r.name === '坏档')[0];
    assert.equal(row.state, '判不了');
    assert.equal(row.active, '判不了');
    assert.equal(row.cleanup, '判不了');
});
test('EA13-8 体检三分状态与干净态', () => {
    const { page } = load();
    const mixed = page.buildView(plugin({ src: { archives: archMixed() } }));
    const byName = {};
    mixed.sections.health.rows.forEach((r) => { byName[r.name] = r.state; });
    assert.equal(byName['主线'], '有可清理');
    assert.equal(byName['支线'], '有判不了的');
    assert.equal(byName['坏档'], '判不了');
    assert.equal(mixed.sections.health.verdict, 'needs-attention');
    const clean = page.buildView(plugin());
    assert.equal(clean.face, 'ok');
    assert.deepEqual(clean.summary.blockers, []);
    assert.equal(clean.sections.health.verdict, 'measured');
    assert.equal(clean.sections.health.rows.every((r) => r.state === '干净'), true);
});
test('EA13-9 最近变化按时间降序，无时间单列在表尾', () => {
    const { page } = load();
    const view = page.buildView(plugin({ src: { archives: archMixed() } }));
    const recent = view.sections.recent;
    assert.equal(recent.verdict, 'ranked');
    assert.equal(recent.timed, 3);
    assert.equal(recent.untimed, 1);
    assert.equal(recent.latest, '坏档');
    assert.deepEqual(recent.rows.map((r) => r.name), ['坏档', '支线', '主线', '旧导入']);
    assert.equal(recent.rows[3].rank, '-');
    assert.match(recent.rows[3].note, /不参与排序/);
    assert.equal(view.summary.latest, '坏档');
});
test('EA13-10 全无时间时不排先后', () => {
    const { page } = load();
    const archives = [
        { id: 'n1', name: '无时间甲', activeKeys: ['k1'], payload: { k1: 1 } },
        { id: 'n2', name: '无时间乙', activeKeys: ['k1'], payload: { k1: 2 } }
    ];
    const view = page.buildView(plugin({ src: { archives } }));
    const recent = view.sections.recent;
    assert.equal(recent.verdict, 'no-time');
    assert.equal(recent.latest, '');
    assert.equal(recent.timed, 0);
    assert.equal(recent.untimed, 2);
    assert.match(recent.text, /不排先后/);
    assert.match(recent.text, /不把「没写时间」当成「没改过」/);
    assert.equal(view.summary.latest, '');
});
test('EA13-11 对比的五条拒绝路径各自点名', () => {
    const { page } = load();
    const cases = [
        [{ archives: archClean() }, 'focus-required'],
        [{ archives: archClean(), focus: 'c1' }, 'peer-required'],
        [{ archives: archClean(), focus: 'zzz', peer: 'c2' }, 'focus-not-found'],
        [{ archives: archClean(), focus: 'c1', peer: 'zzz' }, 'peer-not-found'],
        [{ archives: archClean(), focus: 'c1', peer: 'c1' }, 'same-archive']
    ];
    cases.forEach(([src, verdict]) => {
        const view = page.buildView(plugin({ src }));
        assert.equal(view.sections.compare.verdict, verdict);
        assert.equal(view.sections.compare.face, 'absent');
        assert.deepEqual(view.sections.compare.rows, []);
    });
    const same = page.buildView(plugin({ src: { archives: archClean(), focus: 'c1', peer: 'c1' } }));
    assert.match(same.sections.compare.text, /自己和自己比没有差异/);
});
test('EA13-12 对比只差键与共有键都点名', () => {
    const { page } = load();
    const view = page.buildView(plugin({ src: { archives: archClean(), focus: 'c1', peer: 'c2' } }));
    const cmp = view.sections.compare;
    assert.equal(cmp.verdict, 'compared');
    assert.equal(cmp.shared, 1);
    assert.equal(cmp.onlyLeft, 1);
    assert.equal(cmp.onlyRight, 0);
    assert.match(cmp.text, /共有 1 键/);
    assert.ok(cmp.rows.some((r) => r.side === '只在左：stateBag'));
    assert.equal(cmp.rows[0].side, '键数');
    assert.ok(view.summary.blockers.length === 0);
});
test('EA13-13 清理候选只列不删，字节与总数为内核读数', () => {
    const { page } = load();
    const archives = archMixed();
    const before = JSON.stringify(archives);
    const view = page.buildView(plugin({ src: { archives } }));
    const cleanup = view.sections.cleanup;
    assert.equal(cleanup.verdict, 'cleanup-listed');
    assert.equal(cleanup.total, 2);
    assert.equal(cleanup.rows.length, 2);
    assert.equal(cleanup.rows.every((r) => r.archive === '主线'), true);
    const wantBytes = cleanup.rows.reduce((acc, r) => acc + Number(r.bytes), 0);
    assert.equal(cleanup.bytes, wantBytes);
    assert.match(cleanup.text, /只列候选，不删/);
    assert.equal(JSON.stringify(archives), before);
});
test('EA13-14 契约有问题的档不进候选但被点名', () => {
    const { page } = load();
    const view = page.buildView(plugin({ src: { archives: archMixed() } }));
    const cleanup = view.sections.cleanup;
    assert.deepEqual(cleanup.blocked, ['支线', '旧导入']);
    assert.equal(cleanup.rows.some((r) => r.archive === '支线'), false);
    assert.equal(cleanup.rows.some((r) => r.archive === '旧导入'), false);
    const noClean = page.buildView(plugin({
        src: { archives: [{ id: 'z1', name: '只有契约问题', activeKeys: null, payload: { q: 1 } }] }
    }));
    assert.equal(noClean.sections.cleanup.verdict, 'nothing-to-clean');
    assert.match(noClean.sections.cleanup.text, /因契约问题不出候选/);
    assert.match(noClean.sections.cleanup.text, /不是没查/);
});
test('EA13-15 导出含逐档内核读数与键名', () => {
    const { page } = load();
    const view = page.buildView(plugin({ src: { archives: archMixed() } }));
    const exp = view.sections.export;
    assert.equal(exp.verdict, 'exported');
    assert.match(exp.text, /档 主线（a1）/);
    assert.match(exp.text, /活 2 键/);
    assert.match(exp.text, /共 4 键/);
    assert.match(exp.text, /键名 1：/);
    assert.match(exp.text, /候选 主线 的 /);
    assert.ok(exp.rows.length > 6);
    assert.equal(exp.rows[0].line, '1');
});
test('EA13-16 导出查漏：路径类字符串一出就报 leak', () => {
    const { page } = load();
    const archives = [{
        id: 'l1', name: '导入自' + ABS_HOME + '', updatedAt: 1,
        activeKeys: ['k1'], payload: { k1: 1 }
    }];
    const view = page.buildView(plugin({ src: { archives } }));
    assert.equal(view.sections.export.verdict, 'export-leaks-path');
    assert.ok(view.sections.export.blockers.includes('export-leaks-path'));
    assert.equal(view.face, 'error');
});
test('EA13-17 save-overview 落盘总览读数', async () => {
    const { page, store } = load();
    const p = plugin();
    const r = await page.PAGES.Q31.run(p, 'save-overview');
    assert.equal(r.ok, true);
    assert.equal(r.persisted, true);
    assert.equal(r.count, 2);
    const saved = store.read(p, 'Q31');
    assert.equal(saved.overview.count, 2);
    assert.equal(saved.overview.cleanup, 0);
    assert.equal(saved.overview.latest, '支线');
    assert.equal(typeof saved.overview.at, 'number');
});
test('EA13-18 save-export 落盘导出；未知动作与阻塞态各自可读', async () => {
    const { page, store } = load();
    const p = plugin();
    const ok = await page.PAGES.Q31.run(p, 'save-export');
    assert.equal(ok.ok, true);
    assert.equal(ok.persisted, true);
    assert.ok(ok.bytes > 0);
    assert.equal(store.read(p, 'Q31').export.count, 2);
    const unknown = await page.PAGES.Q31.run(p, 'nope');
    assert.equal(unknown.ok, false);
    assert.equal(unknown.reason, 'unknown-action');
    const blocked = await page.PAGES.Q31.run(plugin({ src: { archives: archMixed() } }), 'save-overview');
    assert.equal(blocked.ok, false);
    assert.equal(blocked.reason, 'blocked');
    assert.ok(blocked.blockers.includes('contract-absent'));
});
test('EA13-19 四种缺席各自不同形', () => {
    const { page, kit } = load();
    const noSource = page.buildView(plugin({ noSource: true }));
    assert.equal(noSource.reason, 'source-absent');
    assert.match(noSource.text, /不假装「都很干净」/);
    const noArchives = page.buildView(plugin({ src: {} }));
    assert.equal(noArchives.reason, 'archives-absent');
    assert.match(noArchives.text, /空批与「没加载」不能同形/);
    const noKernel = load({ kernel: false }).page.buildView(plugin());
    assert.equal(noKernel.reason, 'kernel-absent');
    assert.match(noKernel.text, /这一页不做/);
    const blank = page.PAGES.Q31.read({ kit, plugin: null });
    assert.equal(blank.face, 'absent');
    assert.match(blank.absentText, /读不到任何一份档/);
});
test('EA13-20 渲染只读且三处接线在位', async () => {
    const { page, kit } = load();
    const archives = archMixed();
    const before = JSON.stringify(archives);
    const model = page.PAGES.Q31.read({ kit, plugin: plugin({ src: { archives } }) });
    assert.equal(model.face, 'error');
    assert.equal(JSON.stringify(archives), before);
    const storeAbsent = await load({ store: false }).page.PAGES.Q31.run(plugin(), 'save-overview');
    assert.equal(storeAbsent.ok, false);
    assert.equal(storeAbsent.reason, 'store-absent');
    const registry = read('player-page-registry.js');
    assert.match(registry, /av: \{/);
    assert.match(registry, /LonShaArchiveOverviewPage/);
    assert.match(registry, /archive-overview-page\.js/);
    assert.ok(registry.includes("'hc', 'cr', 'av'"));
    const manifest = JSON.parse(read('manifest.json'));
    assert.ok(manifest.extra_js.includes('archive-overview-page.js'));
});
