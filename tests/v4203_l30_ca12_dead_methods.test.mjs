// tests/v4203_l30_ca12_dead_methods.test.mjs - L30-CA12 死方法账本（记忆器官簇）
//
// 本套件打三件事：
//   ① 扫描器口径（四档判定 / 构造器单列 / 注释与定义抽取）—— 口径错了，后面每个数字都错；
//   ② 账本与磁盘**双向**一致（多一条 / 少一条都要红）+ 行号确实指到那个定义；
//   ③ 页面六条判据（数字不复算 / test-only 分栏 / 构造器单列 / 缺席≠0 / 未知簇不静默 / 截断留痕）。
//
// 口径声明（与 tools/scan_dead_methods.mjs 同一句话）：文本形态判定，不解析 AST、不追动态拼名。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './_iife_load.mjs';
import { scan, stripComments, extractDefinitions, classify, isProductModule } from '../tools/scan_dead_methods.mjs';

const read = (f) => fs.readFileSync(path.join(REPO, f), 'utf8');
const LEDGER_PATH = path.join(REPO, 'tests', 'audit', 'dead_method_ledger.json');
const ledgerOnDisk = () => JSON.parse(fs.readFileSync(LEDGER_PATH, 'utf8'));

/* 现场重扫一次并缓存：扫描面 567 个模块 + tests 目录，不能让每条用例各扫一遍。 */
let _scan = null;
const live = () => (_scan = _scan || scan());

function makeWin(files) {
    const win = {};
    for (const [file, globalName] of files) {
        const src = read(file);
        const mod = { exports: {} };
        const loader = new Function('globalThis', 'module', 'window',
            src + '\nreturn (typeof module !== \'undefined\' && module.exports) ? module.exports : window.' + globalName + ';');
        loader(win, mod, win);
        /* 双导出模块在 new Function 里走的是 `module.exports = factory()` 那一支（不挂全局），
         * 所以先按「要么全局要么导出」赋值，**再**断言 —— 顺序反了会把装好的模块判成没挂上。 */
        if (!win[globalName] && mod.exports) win[globalName] = mod.exports;
        assert.ok(win[globalName], file + ' 必须挂上全局 ' + globalName);
    }
    return win;
}
const load = () => makeWin([
    ['player-page-kit.js', 'LonShaPlayerPageKit'],
    ['player-faces-store.js', 'LonShaPlayerFacesStore'],
    ['dead-method-page.js', 'LonShaDeadMethodPage']
]);
const pageOf = (win) => win.LonShaDeadMethodPage;

/* 一份最小但形态完整的账本；每个用例只改它需要的那一格。 */
function fixture(over = {}) {
    const base = {
        schema: 'dead-method-ledger@1',
        plan: 'L30-CA12',
        scope: '文本口径：测试夹具',
        index_version: '3.490.0',
        cluster_order: ['memory-organs', 'other'],
        clusters: {
            'memory-organs': {
                modules: ['m-organs.js'],
                definitions: 3,
                dead: [{ module: 'm-organs.js', line: 10, name: 'staleMethod' }],
                bareReferenced: [],
                testOnly: [{ module: 'm-organs.js', line: 20, name: 'contractOnly' }],
                constructorExcluded: 2
            }
        },
        totals: { modules: 1, definitions: 3, dead: 1, bareReferenced: 0, testOnly: 1, constructorExcluded: 2 }
    };
    return Object.assign(base, over);
}

/* ============ A 扫描器口径（纯函数） ============ */
test('A1: 定义抽取认出对象方法与方法属性两种写法，并给对行号', () => {
    const code = ['obj = {', '        alpha() {', '        },', '        beta: function (x) {', '        },', '        gamma: async function () {', '        }', '};'].join('\n');
    const defs = extractDefinitions(code);
    assert.deepEqual(defs.map((d) => d.name), ['alpha', 'beta', 'gamma']);
    assert.deepEqual(defs.map((d) => d.line), [2, 4, 6]);
});
test('A2: 关键字与顶层声明不算方法（if/for/catch/function 都不是方法定义）', () => {
    const code = ['function topLevel() {', '    if (x) {', '        return y;', '    }', '    for (const k of ks) {', '    }', '}', '    catch (e) {', '    }'].join('\n');
    assert.deepEqual(extractDefinitions(code).map((d) => d.name), []);
});
test('A3: 注释剥离保留字符串里的 //，去掉真注释', () => {
    const code = ['    a() {', '        var url = "https://x/y"; // 这是注释', '        var t = "a // b";', '    }'].join('\n');
    const out = stripComments(code);
    assert.ok(!/这是注释/.test(out), '行注释必须被剥掉');
    assert.ok(/https:\/\/x\/y/.test(out), '字符串里的 // 必须保留（否则会把代码当注释切掉）');
    assert.ok(/"a \/\/ b"/.test(out));
});
test('A4: 有 .name 调用点 -> called（含 this.name()）', () => {
    const sources = { 'a.js': '    run() {}\n', 'b.js': 'x.run();\n' };
    assert.equal(classify('run', new Set(['a.js']), sources, {}), 'called');
});
test('A5: 无 .name 但别处有裸名 -> bare-referenced（导出表/回调）', () => {
    const sources = { 'a.js': '    run() {}\n', 'b.js': 'const table = { run };\n' };
    assert.equal(classify('run', new Set(['a.js']), sources, {}), 'bare-referenced');
});
test('A6: 只有 tests 提到 -> test-only（契约面活、生产面死）', () => {
    const sources = { 'a.js': '    run() {}\n', 'b.js': 'var q = 1;\n' };
    assert.equal(classify('run', new Set(['a.js']), sources, { 'tests/vx.test.mjs': 'obj.run()' }), 'test-only');
});
test('A7: 三处都没有 -> dead', () => {
    const sources = { 'a.js': '    run() {}\n', 'b.js': 'var q = 1;\n' };
    assert.equal(classify('run', new Set(['a.js']), sources, {}), 'dead');
});
test('A8: 扫描面只认根级非隐藏 .js（.bak 与隐藏文件不是产品模块）', () => {
    assert.equal(isProductModule('index.js'), true);
    assert.equal(isProductModule('index.js.bak'), false);
    assert.equal(isProductModule('.probe.js'), false);
    assert.equal(isProductModule('tool.mjs'), false);
});

/* ============ B 账本 ↔ 磁盘（双向） ============ */
const keyOf = (r) => r.module + ':' + r.line + ':' + r.name;
test('B1: 账本 totals 与现场重扫逐格一致（四个计数 + 两个噪声档）', () => {
    const L = ledgerOnDisk();
    const S = live();
    assert.equal(L.totals.modules, S.totals.modules);
    assert.equal(L.totals.definitions, S.totals.definitions);
    assert.equal(L.totals.dead, S.totals.dead);
    assert.equal(L.totals.bareReferenced, S.totals.bareReferenced);
    assert.equal(L.totals.testOnly, S.totals.testOnly);
    assert.equal(L.totals.constructorExcluded, S.totals.constructorExcluded);
});
test('B2: ★ 双向一致：账本里每一簇的每条判定都与磁盘重扫逐条相等（多一条/少一条都红）', () => {
    const L = ledgerOnDisk();
    const S = live();
    for (const c of L.cluster_order) {
        const a = L.clusters[c];
        const b = S.clusters[c];
        if (!a && !b) continue;
        assert.ok(a && b, '簇 ' + c + ' 只在一侧存在');
        for (const k of ['dead', 'bareReferenced', 'testOnly']) {
            assert.deepEqual(a[k].map(keyOf).sort(), b[k].map(keyOf).sort(), c + '.' + k + ' 与磁盘不一致');
        }
        assert.deepEqual(a.modules.slice().sort(), b.modules.slice().sort(), c + '.modules 不一致');
        assert.equal(a.definitions, b.definitions, c + '.definitions 不一致');
        assert.equal(a.constructorExcluded, b.constructorExcluded, c + '.constructorExcluded 不一致');
    }
});
test('B3: 账本每条 dead 的行号处确实是该名字的定义（行号不漂）', () => {
    const L = ledgerOnDisk();
    let checked = 0;
    for (const c of Object.keys(L.clusters)) {
        for (const r of L.clusters[c].dead) {
            const lines = read(r.module).split('\n');
            const at = lines[r.line - 1] || '';
            assert.match(at.trim(), new RegExp('^' + r.name.replace(/\$/g, '\\$') + '\\s*[(:]'),
                r.module + ':' + r.line + ' 不是 ' + r.name + ' 的定义行，实际：' + at.trim().slice(0, 60));
            checked++;
        }
    }
    assert.ok(checked > 0, '账本里必须有 dead 行可核（空账本会让本判据空对空）');
});
test('B4: 构造器单列且不进 dead（拿构造器噪声冒充死方法会翻红）', () => {
    const L = ledgerOnDisk();
    const all = Object.keys(L.clusters).flatMap((c) => L.clusters[c].dead);
    assert.equal(all.filter((r) => r.name === 'constructor').length, 0, 'dead 里不许出现 constructor');
    assert.ok(L.totals.constructorExcluded > 0, '本仓确实有构造器被排除（否则这一档是空谈）');
});
test('B5: 账本无时间戳且可重建（两次扫描逐字相同）', () => {
    const L = ledgerOnDisk();
    const json = JSON.stringify(L);
    assert.ok(!/"generatedAt"|"at":\s*\d{10,}/.test(json), '账本不许写时间戳（否则干净检出不可重建）');
    const again = scan();
    assert.equal(JSON.stringify(again), json, '落盘账本必须与现场重扫逐字相同');
});

/* ============ C 页面六条判据 ============ */
test('C1: 没交账本 -> absent，且明说「不是没有死方法」', () => {
    const v = pageOf(load()).buildView({ plugin: {} });
    assert.equal(v.face, 'absent');
    assert.match(v.text, /不是「没有死方法」/);
    assert.equal(v.totals, null);
});
test('C2: 簇名认不出 -> error + unknown-cluster + 列出手上的簇（不静默退到 other）', () => {
    const v = pageOf(load()).buildView({ plugin: {}, ledger: fixture(), cluster: 'no-such-cluster' });
    assert.equal(v.face, 'error');
    assert.deepEqual(v.blockers, ['unknown-cluster']);
    assert.match(v.text, /memory-organs/);
    assert.match(v.text, /不等于这一簇干净/);
});
test('C3: 账本缺 scope -> error + scope-missing（缺口径的账本不许当读数）', () => {
    const v = pageOf(load()).buildView({ plugin: {}, ledger: fixture({ scope: '' }) });
    assert.equal(v.face, 'error');
    assert.deepEqual(v.blockers, ['scope-missing']);
});
test('C4: ★ 数字原样复述：页面 summary 与账本逐格相等，totals 深等（页面不许自己重算）', () => {
    const L = fixture();
    const v = pageOf(load()).buildView({ plugin: {}, ledger: L });
    assert.equal(v.face, 'ok');
    assert.deepEqual(v.totals, L.totals);
    assert.equal(v.summary.dead, L.clusters['memory-organs'].dead.length);
    assert.equal(v.summary.testOnly, L.clusters['memory-organs'].testOnly.length);
    assert.equal(v.summary.definitions, L.clusters['memory-organs'].definitions);
    assert.equal(v.summary.constructorExcluded, L.clusters['memory-organs'].constructorExcluded);
    assert.equal(v.summary.modules, L.clusters['memory-organs'].modules.length);
});
test('C5: ★ test-only 与 dead 分栏：两档不合并、不重叠、文本各说各的', () => {
    const v = pageOf(load()).buildView({ plugin: {}, ledger: fixture() });
    const deadNames = v.sections.dead.rows.map((r) => r.name);
    const testNames = v.sections.testOnly.rows.map((r) => r.name);
    assert.deepEqual(deadNames, ['staleMethod']);
    assert.deepEqual(testNames, ['contractOnly']);
    assert.equal(deadNames.filter((n) => testNames.includes(n)).length, 0);
    assert.match(v.sections.testOnly.text, /不算死方法/);
    assert.match(v.sections.testOnly.text, /不等于「有人用」/);
});
test('C6: 构造器在页面上必须单列（数字里不许混进死方法）', () => {
    const v = pageOf(load()).buildView({ plugin: {}, ledger: fixture() });
    const row = v.sections.scale.rows.find((r) => r.what.includes('构造器'));
    assert.ok(row, '规模表必须有构造器一行');
    assert.equal(row.cluster, 2);
    assert.match(row.note, /冒充死方法/);
    assert.equal(v.sections.dead.rows.filter((r) => r.name === 'constructor').length, 0);
    assert.match(v.sections.scale.text, /构造器已单列 2 个不计入/);
});
test('C7: 明细截断要留痕（45 条 -> 40 行 + 明写「另 5 行未显示」）', () => {
    const many = Array.from({ length: 45 }, (_, i) => ({ module: 'm-organs.js', line: i + 1, name: 'dead' + i }));
    const L = fixture();
    L.clusters['memory-organs'].dead = many;
    L.totals.dead = 45;
    const v = pageOf(load()).buildView({ plugin: {}, ledger: L });
    assert.equal(v.sections.dead.rows.length, 40);
    assert.equal(v.sections.dead.cut, 5);
    assert.match(v.sections.dead.text, /另 5 行未显示/);
    assert.equal(v.summary.dead, 45, '截断的是展示，不是计数');
});
test('C8: 没给 probe -> unknown（缺席不许判成不可达）', () => {
    const v = pageOf(load()).buildView({ plugin: {}, ledger: fixture() });
    assert.equal(v.sections.probe.state, 'unknown');
    assert.match(v.sections.probe.text, /缺席 ≠ 不可达/);
    assert.equal(v.summary.probeState, 'unknown');
});
test('C9: probe 只给一半 -> 缺的那行 unknown，其余照实判（部分未知不是全未知）', () => {
    const L = fixture();
    L.clusters['memory-organs'].modules = ['m-organs.js', 'm-books.js'];
    const v = pageOf(load()).buildView({
        plugin: {}, ledger: L,
        probe: { 'm-organs.js': { surface: ['CharacterMemoryBank'] } }
    });
    assert.equal(v.sections.probe.state, 'ok');
    const byMod = Object.fromEntries(v.sections.probe.rows.map((r) => [r.module, r.state]));
    assert.equal(byMod['m-organs.js'], 'on-surface');
    assert.equal(byMod['m-books.js'], 'unknown');
    assert.match(v.sections.probe.text, /另有 1 个模块宿主没交读数/);
});
test('C10: 空簇要说人话（不是空白）', () => {
    const L = fixture();
    L.clusters['memory-organs'].dead = [];
    L.clusters['memory-organs'].testOnly = [];
    L.totals.dead = 0;
    L.totals.testOnly = 0;
    const v = pageOf(load()).buildView({ plugin: {}, ledger: L });
    assert.equal(v.face, 'ok');
    assert.match(v.sections.dead.text, /本簇没有零调用点方法/);
    assert.match(v.sections.dead.text, /不说明这些方法一定被正确接线/);
    assert.match(v.sections.testOnly.text, /本簇没有「仅测试引用」的方法/);
});

/* ============ D 接线 / 落盘 / 负控制 ============ */
test('D1: 接线：manifest.extra_js 登记了 dead-method-page.js', () => {
    const m = JSON.parse(read('manifest.json'));
    assert.ok(m.extra_js.includes('dead-method-page.js'), 'extra_js 必须登记本页');
});
test('D2: 接线：player-page-registry 的键表含 dml，且 SOURCES 有对应读口', () => {
    const src = read('player-page-registry.js');
    assert.match(src, /'mreg', 'dml'/, 'list 键表必须含 dml');
    assert.match(src, /dml:\s*\{/, 'SOURCES 必须有 dml 条目');
    assert.match(src, /dead-method-page\.js/, 'SOURCES 必须指向本文件');
});
test('D3: PAGES 登记 Q48 且 engine 指向本模块的 buildView', () => {
    const p = pageOf(load());
    const q = p.PAGES.Q48;
    assert.ok(q);
    assert.equal(q.plan, 'L30-CA12');
    assert.equal(q.engine.global, 'LonShaDeadMethodPage');
    assert.equal(q.engine.part, 'buildView');
    assert.equal(q.engine.file, 'dead-method-page.js');
    assert.equal(typeof q.read, 'function');
    assert.equal(typeof q.run, 'function');
});
test('D4: 落盘：store 在则写入 snapshot，store 缺席 -> store-absent（不装作写成功）', async () => {
    const win = load();
    const p = pageOf(win);
    const writes = [];
    win.LonShaPlayerFacesStore = { write: (plugin, id, patch) => { writes.push([id, patch]); return { ok: true, persisted: true }; } };
    const r1 = await p.PAGES.Q48.run({}, 'save-snapshot', { ledger: fixture() });
    assert.equal(r1.ok, true);
    assert.equal(r1.persisted, true);
    assert.equal(writes[0][0], 'Q48');
    assert.equal(writes[0][1].snapshot.cluster, 'memory-organs');
    assert.equal(writes[0][1].snapshot.dead, 1);
    const win2 = makeWin([['dead-method-page.js', 'LonShaDeadMethodPage']]);
    const r2 = await pageOf(win2).PAGES.Q48.run({}, 'save-snapshot', { ledger: fixture() });
    assert.equal(r2.ok, false);
    assert.equal(r2.reason, 'store-absent');
});
test('D5: 源码纪律：本页不读文件系统、不写 localStorage（数据全部由宿主注入）', () => {
    const src = read('dead-method-page.js');
    const code = stripComments(src);
    assert.ok(!/require\(\s*['"]fs/.test(code), '不许 require fs');
    assert.ok(!/readFileSync|readdirSync/.test(code), '不许直接读磁盘');
    assert.ok(!/localStorage/.test(code), '不许写 localStorage');
});
test('D6: ★ 负控制：账本里 dead 多一条，页面数字必须跟着变（证明页面没写死数字）', () => {
    const win = load();
    const base = pageOf(win).buildView({ plugin: {}, ledger: fixture() });
    const L2 = fixture();
    L2.clusters['memory-organs'].dead.push({ module: 'm-organs.js', line: 30, name: 'anotherDead' });
    L2.totals.dead = 2;
    const after = pageOf(win).buildView({ plugin: {}, ledger: L2 });
    assert.equal(base.summary.dead, 1);
    assert.equal(after.summary.dead, 2);
    assert.notEqual(base.sections.dead.text, after.sections.dead.text);
});