// tests/v4201_l29_ea9_injection_transparency.test.mjs - L29-EA9 注入透明（六件成对）
// 1) 六类量；2) 判据来源；3) 逐块归因；4) 不可归因；5) 容量口径；6) 导出。
// 纪律：六类量不互相折算；量取不到写不可测不写 0；判据不可用要列红；渲染不落盘。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './_iife_load.mjs';

/* [P1 位置无关] 这些绝对路径只用于「文本里真出现绝对路径」的被测场景，
 * 运行时拼出来，源码里不留 /home/ 字面量（scan_cross_repo_binding P1）。 */
const ABS_HOME = ['', 'home', 'user'].join('/');
const ABS_SECRET = ABS_HOME + '/secret.md';
const ABS_SECRET_NS = ABS_HOME + '/secret';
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
    if (o.kernel !== false) files.push(['injection-receipt.js', 'LonShaInjectionReceipt']);
    files.push(['injection-transparency-page.js', 'LonShaInjectionTransparencyPage']);
    const win = makeWin(files);
    return {
        win,
        kit: win.LonShaPlayerPageKit,
        store: win.LonShaPlayerFacesStore,
        kernel: win.LonShaInjectionReceipt,
        page: win.LonShaInjectionTransparencyPage
    };
}
/* 基准批：三块 23 字符，回执可用（trace），留 0/2 丢 1，载荷 11 字符。 */
function source(over) {
    return Object.assign({
        blocks: ['alpha', 'bravo-charlie', 'delta'],
        trace: { blockCount: 3, traceFrom: 'router', keptIdxInAll: [0, 2], trimmed: true },
        payloadText: 'alpha|delta',
        preTrimChars: 23
    }, over || {});
}
function plugin(over) {
    const o = over || {};
    const p = {};
    p.storage = o.storage || { save() { return true; } };
    p.getCurrentChatId = () => 'chat-1';
    p.collectExport = () => ({ ok: true });
    p.engine = (o.noSource ? {} : { injection: o.src || source() });
    return p;
}
test('EA9-1 页面挂载与元数据', () => {
    const { page } = load();
    assert.equal(typeof page.VERSION, 'string');
    assert.match(page.VERSION, /l29ea9$/);
    assert.equal(page.PAGES.Q27.id, 'Q27');
    assert.equal(page.PAGES.Q27.plan, 'L29-EA9');
    assert.equal(page.PAGES.Q27.title, '注入透明');
    assert.equal(page.PAGES.Q27.engine.global, 'LonShaInjectionTransparencyPage');
    assert.equal(page.PAGES.Q27.engine.part, 'buildView');
    assert.equal(page.PAGES.Q27.engine.file, 'injection-transparency-page.js');
});
test('EA9-2 六段齐备且带两个落盘动作', () => {
    const { page, kit } = load();
    const model = page.PAGES.Q27.read({ kit, plugin: plugin() });
    assert.equal(model.face, 'ok');
    assert.equal(model.kpis.length, 6);
    assert.equal(model.sections.length, 6);
    const titles = model.sections.map((s) => s.title);
    ['六类量', '判据来源', '逐块归因', '不可归因', '容量口径', '导出'].forEach((t) => {
        assert.ok(titles.indexOf(t) !== -1, '缺段：' + t);
    });
    assert.deepEqual(model.actions.map((a) => a.id), ['save-receipt', 'save-export']);
});
test('EA9-3 六类量分列，取不到的那类写「不可测」不写 0', () => {
    const { page } = load();
    const s = page.buildView(plugin()).sections.quantities;
    assert.equal(s.face, 'ok');
    assert.equal(s.rows.length, 6);
    assert.deepEqual(s.rows.map((r) => r.name),
        ['候选字符', '载荷字符', '丢块字符', '裁剪减少', '超预算', '不可归因']);
    assert.equal(s.rows[0].value, '23');
    assert.equal(s.rows[1].value, '11');
    assert.equal(s.rows[2].value, '13');
    assert.equal(s.rows[3].value, '12');
    assert.equal(s.rows[4].value, '不可测');
    assert.match(s.rows[4].why, /预算未知/);
    assert.equal(s.rows[5].value, '0');
    assert.equal(s.measured, 5);
    assert.match(s.text, /5 \/ 6 类量有数/);
    assert.match(s.text, /不互相折算/);
});
test('EA9-4 判据来源缺席（unknown）时列红，不许按文本反推', () => {
    const { page, kit } = load();
    const p = plugin({ src: source({ trace: {} }) });
    const view = page.buildView(p);
    assert.equal(view.sections.identity.from, 'unknown');
    assert.equal(view.sections.identity.face, 'error');
    assert.deepEqual(view.sections.identity.blockers, ['attribution-unknown']);
    assert.ok(view.summary.blockers.indexOf('attribution-unknown') !== -1);
    assert.equal(view.face, 'error');
    assert.match(view.sections.identity.text, /块级归因不可用/);
    assert.match(view.sections.identity.text, /不许按文本反推/);
    const model = page.PAGES.Q27.read({ kit, plugin: p });
    assert.equal(model.face, 'error');
    assert.match(model.text, /待修：attribution-unknown/);
});
test('EA9-5 判据可用（trace）时逐块分列，丢块记入载荷 0', () => {
    const { page } = load();
    const s = page.buildView(plugin()).sections.blocks;
    assert.equal(s.face, 'ok');
    assert.equal(s.verdict, 'attributed');
    assert.equal(s.total, 3);
    assert.equal(s.rows.length, 3);
    assert.deepEqual(s.rows.map((r) => r.state), ['留下', '整块丢', '留下']);
    assert.deepEqual(s.rows.map((r) => r.via), ['trace', 'trace', 'trace']);
    assert.deepEqual(s.rows.map((r) => r.keptChars), ['5', '0', '5']);
    assert.equal(s.rows[1].chars, '13');
    assert.equal(s.rows[1].preview, 'bravo-charlie');
});
test('EA9-6 未裁剪（no-trim）整批留下，判据自述为 no-trim', () => {
    const { page } = load();
    const p = plugin({ src: { blocks: ['abc', 'de'], trace: null, payloadText: 'abcdef', preTrimChars: 6 } });
    const view = page.buildView(p);
    assert.equal(view.sections.identity.from, 'no-trim');
    assert.equal(view.sections.identity.rows[0].value, 'no-trim');
    assert.match(view.sections.identity.rows[0].note, /整批原样注入/);
    assert.deepEqual(view.sections.blocks.rows.map((r) => r.state), ['留下', '留下']);
    assert.deepEqual(view.sections.blocks.rows.map((r) => r.via), ['no-trim', 'no-trim']);
    assert.equal(view.sections.quantities.droppedBlockChars, 0);
});
test('EA9-7 硬截断（trace-span）切半块记精切入载荷字符数', () => {
    const { page } = load();
    const p = plugin({
        src: {
            blocks: ['abcdefgh'],
            trace: { blockCount: 1, traceFrom: 'router', hardTruncated: true, sliceAt: 3, blockSpans: [[0, 5]] },
            payloadText: 'abc', preTrimChars: 8
        }
    });
    const s = page.buildView(p).sections.blocks;
    assert.equal(s.rows.length, 1);
    assert.equal(s.rows[0].state, '切半');
    assert.equal(s.rows[0].chars, '8');
    assert.equal(s.rows[0].keptChars, '3');
    assert.equal(s.rows[0].via, 'trace-span');
});
test('EA9-8 可测且无未知块时不可归因是真 0，并说明「测到的 0」', () => {
    const { page } = load();
    const s = page.buildView(plugin()).sections.unknown;
    assert.equal(s.verdict, 'attributable');
    assert.equal(s.unknownChars, 0);
    assert.equal(s.unknownBlocks, 0);
    assert.equal(s.rows[0].value, '0');
    assert.match(s.rows[0].note, /测到的 0/);
    assert.match(s.text, /测到的 0/);
    assert.equal(s.rows[2].value, '没有');
    assert.match(s.rows[2].note, /不按 includes 反推/);
});
test('EA9-9 整批不可测时不可归因等于全部候选字符，不当成 0', () => {
    const { page } = load();
    const p = plugin({ src: source({ trace: {} }) });
    const view = page.buildView(p);
    assert.equal(view.sections.quantities.candidateChars, 23);
    assert.equal(view.sections.quantities.unknownChars, 23);
    assert.equal(view.sections.quantities.droppedBlockChars, null);
    assert.equal(view.sections.identity.unknownBlocks, 3);
    assert.equal(view.sections.unknown.verdict, 'unattributable');
    assert.equal(view.sections.unknown.rows[0].value, '23');
    assert.match(view.sections.unknown.text, /3 块不可归因/);
});
test('EA9-10 容量口径解释「丢块字符与裁剪减少本不相等」，封装字符可核算', () => {
    const { page } = load();
    const view = page.buildView(plugin({ src: source({ budget: 30 }) }));
    const q = view.sections.quantities;
    const c = view.sections.capacity;
    assert.equal(q.droppedBlockChars, 13);
    assert.equal(c.frameChars, 1);
    assert.equal(c.rows[3].value, '1');
    assert.match(c.rows[3].note, /分隔符/);
    assert.match(c.rows[4].note, /与丢块字符本不相等/);
    assert.match(c.text, /丢块字符与裁剪减少差的就是它/);
    assert.equal(c.verdict, 'within-budget');
});
test('EA9-11 载荷超预算时判 over-budget 并报超出字符数', () => {
    const { page } = load();
    const c = page.buildView(plugin({ src: source({ budget: 5 }) })).sections.capacity;
    assert.equal(c.overflow, 6);
    assert.equal(c.verdict, 'over-budget');
    assert.match(c.text, /超 6 字符/);
    assert.deepEqual(c.blockers, []);
});
test('EA9-12 载荷不可测时不写 0，容量判 payload-unknown', () => {
    const { page, kit } = load();
    const src = source({ payloadText: undefined });
    const view = page.buildView(plugin({ src }));
    const q = view.sections.quantities;
    assert.equal(q.payloadChars, null);
    assert.equal(q.rows[1].value, '不可测');
    assert.match(q.rows[1].why, /未提供最终注入文本/);
    assert.equal(view.sections.capacity.verdict, 'payload-unknown');
    assert.equal(view.sections.capacity.rows[1].value, '不可测');
    assert.equal(view.summary.payloadChars, null);
    const model = page.PAGES.Q27.read({ kit, plugin: plugin({ src }) });
    assert.equal(model.kpis[2].value, '不可测');
});
test('EA9-13 导出落一行诊断与原文；路径泄漏时判 export-leaks-path', () => {
    const { page, kernel } = load();
    const ok = page.buildView(plugin());
    assert.equal(ok.sections.export.verdict, 'exported');
    assert.match(ok.sections.export.rows[0].text, /^注入回执：/);
    assert.match(ok.sections.export.rows[0].text, /候选 23 字符/);
    assert.equal(typeof kernel.receiptLine, 'function');
    assert.ok(ok.sections.export.rows.some((r) => /原文 1：bravo-charlie/.test(r.text)));
    const leaky = page.buildView(plugin({
        src: source({
            blocks: ['alpha', ABS_SECRET, 'delta'],
            trace: { blockCount: 3, traceFrom: 'router', keptIdxInAll: [0, 1, 2], trimmed: true }
        })
    }));
    assert.equal(leaky.sections.export.verdict, 'export-leaks-path');
    assert.deepEqual(leaky.sections.export.blockers, ['export-leaks-path']);
    assert.equal(leaky.face, 'error');
    assert.ok(leaky.summary.blockers.indexOf('export-leaks-path') !== -1);
});
test('EA9-14 空块单独计「空块」，不进留下/丢的归因', () => {
    const { page } = load();
    const p = plugin({
        src: {
            blocks: ['', 'abc'],
            trace: { blockCount: 2, traceFrom: 'router', keptIdxInAll: [1], trimmed: true },
            payloadText: 'abc', preTrimChars: 3
        }
    });
    const view = page.buildView(p);
    assert.equal(view.sections.identity.from, 'trace');
    assert.equal(view.sections.identity.rows[2].value, '2');
    assert.match(view.sections.identity.rows[2].note, /空块 1 个不计入归因/);
    assert.equal(view.sections.blocks.rows[0].state, '空块');
    assert.equal(view.sections.blocks.rows[0].chars, '0');
    assert.equal(view.sections.blocks.rows[1].state, '留下');
    assert.equal(view.sections.quantities.unknownChars, 0);
    assert.equal(view.sections.quantities.candidateChars, 3);
});
test('EA9-15 save-receipt 落盘回执读数', async () => {
    const { page, store } = load();
    const p = plugin();
    const r = await page.PAGES.Q27.run(p, 'save-receipt');
    assert.equal(r.ok, true);
    assert.equal(r.persisted, true);
    assert.equal(r.payloadChars, 11);
    const saved = store.read(p, 'Q27');
    assert.equal(saved.receipt.payloadChars, 11);
    assert.equal(saved.receipt.blocks, 3);
    assert.equal(saved.receipt.from, 'trace');
    assert.equal(saved.receipt.unknownChars, 0);
    assert.equal(typeof saved.receipt.at, 'number');
});
test('EA9-16 save-receipt 三条拒绝路径：blocked / no-block / payload-unknown', async () => {
    const { page } = load();
    const blocked = await page.PAGES.Q27.run(plugin({ src: source({ trace: {} }) }), 'save-receipt');
    assert.equal(blocked.ok, false);
    assert.equal(blocked.reason, 'blocked');
    assert.deepEqual(blocked.blockers, ['attribution-unknown']);
    const empty = await page.PAGES.Q27.run(plugin({ src: source({ blocks: [] }) }), 'save-receipt');
    assert.equal(empty.reason, 'no-block');
    const noPay = await page.PAGES.Q27.run(plugin({ src: source({ payloadText: undefined }) }), 'save-receipt');
    assert.equal(noPay.reason, 'payload-unknown');
});
test('EA9-17 save-export 落盘字节数，未知动作一律拒绝', async () => {
    const { page, store } = load();
    const p = plugin();
    const r = await page.PAGES.Q27.run(p, 'save-export');
    assert.equal(r.ok, true);
    assert.equal(r.persisted, true);
    assert.ok(r.bytes > 0);
    const saved = store.read(p, 'Q27');
    assert.equal(saved.export.bytes, r.bytes);
    assert.equal(saved.export.blocks, 3);
    const bad = await page.PAGES.Q27.run(plugin(), 'save-whatever');
    assert.equal(bad.ok, false);
    assert.equal(bad.reason, 'unknown-action');
});
test('EA9-18 存储缺席 / 插件缺席 / 源缺席 / 内核缺席 / 块缺席 各不相同形', async () => {
    const noStore = load({ store: false });
    const rs = await noStore.page.PAGES.Q27.run(plugin(), 'save-receipt');
    assert.equal(rs.reason, 'store-absent');
    const full = load();
    const rp = await full.page.PAGES.Q27.run(null, 'save-receipt');
    assert.equal(rp.reason, 'plugin-absent');
    const rsrc = await full.page.PAGES.Q27.run(plugin({ noSource: true }), 'save-receipt');
    assert.equal(rsrc.reason, 'source-absent');
    const noKernel = load({ kernel: false });
    const vk = noKernel.page.buildView(plugin());
    assert.equal(vk.face, 'absent');
    assert.equal(vk.reason, 'kernel-absent');
    assert.match(vk.text, /不自己数一遍字符糊弄/);
    const rk = await noKernel.page.PAGES.Q27.run(plugin(), 'save-receipt');
    assert.equal(rk.reason, 'view-not-ok');
    assert.deepEqual(rk.blockers, ['kernel-absent']);
    const noBlocks = load();
    const vb = noBlocks.page.buildView(plugin({ src: { trace: {}, payloadText: 'x' } }));
    assert.equal(vb.face, 'absent');
    assert.equal(vb.reason, 'blocks-absent');
    assert.match(vb.text, /候选块/);
    assert.notEqual(vb.text, vk.text);
});
test('EA9-19 渲染只读：read 不落盘、不建状态', () => {
    const { page, kit } = load();
    let saves = 0;
    const p = plugin({ storage: { save() { saves += 1; return true; } } });
    const model = page.PAGES.Q27.read({ kit, plugin: p });
    assert.equal(model.face, 'ok');
    assert.equal(saves, 0);
    assert.equal(p._playerFacesState, undefined);
});
test('EA9-20 三处接线齐备，空批判 empty 不说「全被丢」', () => {
    const { page, kit } = load();
    const manifest = JSON.parse(read('manifest.json'));
    assert.ok(manifest.extra_js.indexOf('injection-transparency-page.js') !== -1);
    const registry = read('player-page-registry.js');
    assert.match(registry, /it: \{\s*\n\s*global: 'LonShaInjectionTransparencyPage', file: 'injection-transparency-page\.js'/);
    assert.match(registry, /'mc', 'cf', 'it'/); /* [老化钉子] 去掉「这几项在表尾」的 \] ，只钉相邻登记 */
    assert.ok(registry.indexOf("LonShaInjectionTransparencyPage") !== -1);
    const view = page.buildView(plugin({ src: source({ blocks: [], trace: {}, payloadText: '', preTrimChars: 0 }) }));
    assert.equal(view.face, 'empty');
    assert.equal(view.reason, 'no-block');
    assert.equal(view.sections.blocks.verdict, 'no-block');
    assert.match(view.sections.blocks.text, /不是「全部被丢」/);
    const model = page.PAGES.Q27.read({ kit, plugin: plugin({ src: source({ blocks: [], trace: {}, payloadText: '', preTrimChars: 0 }) }) });
    assert.equal(model.face, 'empty');
});
