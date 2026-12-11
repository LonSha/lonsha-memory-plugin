// tests/v4209_l30_ca18_registry_closure.test.mjs - L30-CA18 玩家页注册表收口（双向）
//
// 这一包打的错是「总数对了，东西没了」：
//   注册表（player-page-registry.js）登记要加载哪些文件，账本扫的是磁盘上真有的 .js。
//   两边对不上有两种坏法，方向相反：
//     · 账本认得、注册表没登记 ⇒ 页面在，但玩家点不到（clinic 栏的 missing）；
//     · 注册表登记、账本里没这个文件 ⇒ 登记了一个不存在的文件，加载时取空，而总数看起来仍是满的。
//   页面不读盘，所以它只能做账本侧反查；磁盘侧双向一致由这个测试守。
//
// 五条判据：
//   ① 登记的每个文件名都必须是账本的键（悬空登记要点名）；
//   ② 账本里的每个页面模块都必须在注册表里（不然玩家点不到）；
//   ③ 注册表里声明的 global 必须在那个模块文件里被**字面量读过**（不是字符串索引）；
//   ④ 两个文件都存在（登记了却 404 就是悬空）；
//   ⑤ 没交注册表 ⇒ unknown，不是「都收口了」。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './_iife_load.mjs';
import { maskStrings } from '../tools/scan_dead_methods.mjs';

const read = (f) => fs.readFileSync(path.join(REPO, f), 'utf8');
const exists = (f) => fs.existsSync(path.join(REPO, f));
const ledgerOnDisk = () => JSON.parse(read('tests/audit/dead_method_ledger.json'));
/* 注册表的两张表：SOURCES（文件 -> 全局名）与 PAGES（页面 id -> 源 key）。 */
function registryFiles() {
    const src = read('player-page-registry.js');
    return [...src.matchAll(/global:\s*'([^']+)',\s*file:\s*'([^']+)'/g)].map((m) => ({ global: m[1], file: m[2] }));
}
function load() {
    const win = {};
    const mod = { exports: {} };
    const src = read('dead-method-page.js');
    const loader = new Function('globalThis', 'module', 'window',
        src + '\nreturn (typeof module !== \'undefined\' && module.exports) ? module.exports : window.LonShaDeadMethodPage;');
    loader(win, mod, win);
    win.LonShaDeadMethodPage = win.LonShaDeadMethodPage || mod.exports;
    assert.ok(win.LonShaDeadMethodPage, '页面必须可装载');
    return win.LonShaDeadMethodPage;
}
const P = () => load();

function fixture(over = {}) {
    const base = {
        schema: 'dead-method-ledger@3',
        plan: 'L30-CA18',
        scope: '文本口径：测试夹具',
        index_version: '3.490.0',
        cluster_order: ['player-pages'],
        clusters: {
            'player-pages': {
                modules: ['good-page.js'], definitions: 2, dead: [], bareReferenced: [], testOnly: [], constructorExcluded: 0
            }
        },
        modulesLive: { 'good-page.js': ['read', 'run'] },
        modulesDefs: { 'good-page.js': 2, 'kit.js': 0 },
        totals: { modules: 2, definitions: 2, dead: 0, bareReferenced: 0, testOnly: 0, constructorExcluded: 0 }
    };
    return Object.assign(base, over);
}

/* ============ A 账本侧反查 ============ */
test('A1: 登记的都在账本里 -> resolved（含函数式导出的依赖模块）', () => {
    const v = P().buildView({ plugin: {}, ledger: fixture(), cluster: 'player-pages', pageRegistry: ['good-page.js', 'kit.js'] });
    assert.equal(v.summary.registryDeclared, 2);
    assert.equal(v.summary.registryDangling, 0);
    const kit = v.sections.closure.rows.find((r) => r.file === 'kit.js');
    assert.equal(kit.state, 'resolved');
    assert.match(kit.note, /函数式导出/);
});
test('A2: ★ 悬空登记必须点名（登记了账本里没有的文件 = 加载必空，而总数还好看）', () => {
    const v = P().buildView({ plugin: {}, ledger: fixture(), cluster: 'player-pages', pageRegistry: ['good-page.js', 'ghost-page.js'] });
    assert.equal(v.summary.registryDangling, 1);
    const row = v.sections.closure.rows.find((r) => r.file === 'ghost-page.js');
    assert.equal(row.state, 'dangling');
    assert.match(row.note, /必然 null/);
    assert.match(v.sections.closure.text, /对不上的 1 个/);
});
test('A3: 没交注册表 -> 认不出（不是「都收口了」）', () => {
    const v = P().buildView({ plugin: {}, ledger: fixture(), cluster: 'player-pages' });
    assert.equal(v.sections.closure.declared, null);
    assert.match(v.sections.closure.text, /认不出/);
});
test('A4: 账本没有 modulesDefs -> 反查不了（缺另一侧，不许当成全通）', () => {
    const L = fixture();
    delete L.modulesDefs;
    const v = P().buildView({ plugin: {}, ledger: L, cluster: 'player-pages', pageRegistry: ['good-page.js'] });
    assert.equal(v.sections.closure.unresolved, null);
    assert.match(v.sections.closure.text, /无法反查/);
});

/* ============ B 磁盘侧双向收口（真仓） ============ */
test('B1: ★ 真仓：注册表里的每个文件都真的存在（悬空登记 = 0）', () => {
    const files = registryFiles();
    assert.ok(files.length >= 40, '注册表条目数不对：' + files.length);
    const missing = files.filter((f) => !exists(f.file));
    assert.deepEqual(missing, [], '登记了但磁盘上没有：' + missing.map((m) => m.file).join(', '));
});
test('B2: ★ 真仓：账本的每个页面模块都在注册表里（一个都不许点不到）', () => {
    const L = ledgerOnDisk();
    const declared = new Set(registryFiles().map((f) => f.file));
    const unregistered = L.clusters['player-pages'].modules.filter((m) => !declared.has(m));
    assert.deepEqual(unregistered, [], '在仓里但注册表没登记：' + unregistered.join(', '));
    /* 不写死个数：下一个包合法加页就会改这个数（CA16 已经因为写死 VERSION 吃过一次亏），
     *   这里断言的是**两侧一一对应**，不是「恰好 47」。 */
    const declaredPages = [...declared].filter((f) => /-page\.js$/.test(f)).sort();
    assert.deepEqual([...L.clusters['player-pages'].modules].sort(), declaredPages,
        '账本页面模块与注册表页面登记必须一一对应');
});
test('B3: ★ 真仓：注册表声明的 global 必须在模块里以**标识符**出现（拼在字符串里不算接线）', () => {
    /* 本仓的挂载 idiom 是 `root.LonShaXxx = api`（工厂参数 root），不是 `window.LonShaXxx = api`，
       所以判据不能写死 window 前缀 —— 写死会把 42 个页面全报成没挂载（那是口径错，不是仓错）。
       真正要防的是「名字只出现在字符串里」：字符串索引的挂载在经典脚本里无效。
       先用 maskStrings 抠掉字符串，再看标识符还在不在。 */
    const files = registryFiles();
    const bad = [];
    for (const f of files) {
        const code = maskStrings(read(f.file));
        const ident = new RegExp('\\b' + f.global.replace(/[$]/g, '\\$') + '\\b');
        if (!ident.test(code)) bad.push(f.file + ' -> ' + f.global);
    }
    assert.deepEqual(bad, [], '声明了全局名但模块里只有字符串提到它：' + bad.join(', '));
});
test('B4: 真仓：账本页面模块是注册表页面登记的子集（不写死页面个数：下一个包合法加页就会改它），依赖模块不算页面（口径不许反着算）', () => {
    const L = ledgerOnDisk();
    const files = registryFiles().map((f) => f.file);
    const pageLike = files.filter((f) => /-page\.js$/.test(f));
    for (const m of L.clusters['player-pages'].modules) assert.ok(pageLike.includes(m), m + ' 不在页面侧登记里');
    const deps = files.filter((f) => !/-page\.js$/.test(f));
    assert.ok(deps.length > 0, '注册表本来也登记依赖');
    for (const d of deps) assert.ok(!L.clusters['player-pages'].modules.includes(d), d + ' 是依赖不是页面');
});

/* ============ C 接线 ============ */
test('C1: 收口栏已导出，且 Q48 的 read 里真的有一栏', () => {
    const p = P();
    assert.equal(typeof p.closureSection, 'function');
    const src = read('dead-method-page.js');
    assert.match(src, /title: '注册表收口（登记的都能找到文件吗）'/);
    assert.match(src, /rows: s\.closure\.rows/);
});
test('C2: 落盘快照带上收口读数', () => {
    const src = read('dead-method-page.js');
    assert.match(src, /registryDeclared: view\.summary\.registryDeclared/);
    assert.match(src, /registryDangling: view\.summary\.registryDangling/);
});
test('C3: 页面版本锚已在 l30ca18 之后', () => {
    const v = P().VERSION;
    const m = /^1\.(\d+)\.(\d+)-l30ca(\d+)$/.exec(v);
    assert.ok(m, '版本锚格式不对：' + v);
    assert.ok(Number(m[3]) >= 18, '版本锚不许回退到 CA18 之前：' + v);
});