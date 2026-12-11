// tests/v4207_l30_ca16_player_pages_clinic.test.mjs - L30-CA16 玩家页面簇体检
//
// 这一包打的是一条**读数会骗人**的错：
//   玩家页簇 47 个模块 / 94 个方法定义 / 零调用点 0 条 —— 看起来最健康的一簇。
//   但这个 0 是**结构**给的：页面只有 read / run 两个方法，注册表按 id 调这两个口，
//   「有人调用」在页面模块上几乎自动成立。零死方法只说明「页面都接上了」，
//   不说明「页面都读得对」。
//
// 五条判据：
//   ① 必须把「这个 0 是结构决定的」写在读数旁边（否则读页面的人会以为这簇最干净）；
//   ② 页面形态要能区分 standard（只有 read+run 且都有人调）/ extra（还长着别的东西）；
//   ③ 登记状态交给宿主注入，页面不读盘；没给 ⇒ unknown，不是 missing；
//   ④ 没登记必须点名（页面点了没反应）；
//   ⑤ 真仓 47/47 都在注册表里，且注册表里的非页面依赖不算漏（口径不能反着算）。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './_iife_load.mjs';

const read = (f) => fs.readFileSync(path.join(REPO, f), 'utf8');
const ledgerOnDisk = () => JSON.parse(read('tests/audit/dead_method_ledger.json'));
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
        schema: 'dead-method-ledger@2',
        plan: 'L30-CA16',
        scope: '文本口径：测试夹具',
        index_version: '3.490.0',
        cluster_order: ['player-pages'],
        clusters: {
            'player-pages': {
                modules: ['good-page.js', 'odd-page.js', 'lost-page.js'],
                definitions: 7,
                dead: [],
                bareReferenced: [],
                testOnly: [],
                constructorExcluded: 0
            }
        },
        modulesLive: {
            'good-page.js': ['read', 'run'],
            'odd-page.js': ['read', 'run', 'helperThing'],
            'lost-page.js': ['read', 'run']
        },
        totals: { modules: 3, definitions: 7, dead: 0, bareReferenced: 0, testOnly: 0, constructorExcluded: 0 }
    };
    return Object.assign(base, over);
}
const REG_ALL = ['good-page.js', 'odd-page.js', 'lost-page.js'];

/* ============ A 体检判据 ============ */
test('A1: ★ 零死方法必须配一句「这个 0 是结构决定的」（不是健康证明）', () => {
    const v = P().buildView({ plugin: {}, ledger: fixture(), cluster: 'player-pages', pageRegistry: REG_ALL });
    assert.equal(v.summary.dead, 0);
    assert.match(v.sections.clinic.text, /几乎自动成立/);
    assert.match(v.sections.clinic.text, /不能说明「页面都读得对」/);
});
test('A2: 形态：只有 read+run 且都有人调 = standard；还长着别的方法 = extra', () => {
    const v = P().buildView({ plugin: {}, ledger: fixture(), cluster: 'player-pages', pageRegistry: REG_ALL });
    const row = (m) => v.sections.clinic.rows.find((r) => r.module === m);
    assert.equal(row('good-page.js').shape, 'standard');
    assert.equal(row('odd-page.js').shape, 'extra');
    assert.match(row('odd-page.js').note, /helperThing/);
    assert.equal(v.summary.clinicStandard, 2);
});
test('A3: 没给注册表 -> unknown（不是 missing，也不是「都登记了」）', () => {
    const v = P().buildView({ plugin: {}, ledger: fixture(), cluster: 'player-pages' });
    assert.equal(v.sections.clinic.rows[0].registered, 'unknown');
    assert.equal(v.summary.clinicMissing, 0);
    assert.match(v.sections.clinic.text, /登记状态读不到/);
});
test('A4: 没登记必须点名（页面点了没反应），且不许影响形态判定', () => {
    const v = P().buildView({ plugin: {}, ledger: fixture(), cluster: 'player-pages', pageRegistry: ['good-page.js', 'odd-page.js'] });
    const row = v.sections.clinic.rows.find((r) => r.module === 'lost-page.js');
    assert.equal(row.registered, 'missing');
    assert.equal(row.shape, 'standard', '没登记不改形态，两件事分开报');
    assert.equal(v.summary.clinicMissing, 1);
    assert.match(v.sections.clinic.text, /没登记的有 1 个/);
    assert.match(v.sections.clinic.text, /lost-page\.js/);
});
test('A5: 没有活跃度读数 -> 形态 unknown（读不到，不许当 standard）', () => {
    const L = fixture();
    delete L.modulesLive;
    const v = P().buildView({ plugin: {}, ledger: L, cluster: 'player-pages', pageRegistry: REG_ALL });
    assert.equal(v.sections.clinic.rows[0].shape, 'unknown');
    assert.equal(v.summary.clinicStandard, 0);
});
test('A6: 负控制：把一条零调用点加进某个页面 -> 它立刻不是 standard（判据不是恒真）', () => {
    const L = fixture();
    L.clusters['player-pages'].dead = [{ module: 'good-page.js', line: 12, name: 'staleThing' }];
    const v = P().buildView({ plugin: {}, ledger: L, cluster: 'player-pages', pageRegistry: REG_ALL });
    assert.equal(v.sections.clinic.rows.find((r) => r.module === 'good-page.js').shape, 'extra');
    assert.equal(v.summary.clinicStandard, 1);
});

/* ============ B 真仓 ============ */
test('B1: ★ 真仓：页面簇全是 standard（模块数 / 定义数取自账本自身，不写死个数）', () => {
    const L = ledgerOnDisk();
    const reg = [...read('player-page-registry.js').matchAll(/file:\s*['"]([a-z0-9-]+\.js)['"]/g)].map((m) => m[1]);
    const v = P().buildView({ plugin: {}, ledger: L, cluster: 'player-pages', pageRegistry: reg });
    const n = L.clusters['player-pages'].modules.length;
    assert.equal(v.summary.modules, n);
    assert.ok(v.summary.definitions >= n * 2, '每个页面至少 read + run 两个口：' + v.summary.definitions);
    assert.equal(v.summary.dead, 0);
    assert.equal(v.summary.clinicStandard, n, '每个页面都只有 read+run 两个口且都有人调');
});
test('B2: ★ 真仓：注册表覆盖 n/n（页面模块一个不漏）', () => {
    const L = ledgerOnDisk();
    const reg = [...read('player-page-registry.js').matchAll(/file:\s*['"]([a-z0-9-]+\.js)['"]/g)].map((m) => m[1]);
    const v = P().buildView({ plugin: {}, ledger: L, cluster: 'player-pages', pageRegistry: reg });
    const n = v.summary.modules;
    assert.equal(v.summary.clinicMissing, 0);
    assert.match(v.sections.clinic.text, new RegExp('注册表覆盖 ' + n + ' / ' + n));
});
test('B3: 口径反着算会错：注册表里有非页面依赖（kit / store / engines），不许算成「多出来的页」', () => {
    const reg = [...read('player-page-registry.js').matchAll(/file:\s*['"]([a-z0-9-]+\.js)['"]/g)].map((m) => m[1]);
    const deps = reg.filter((f) => !/-page\.js$/.test(f));
    assert.ok(deps.length > 0, '注册表本来就会登记依赖模块');
    const L = ledgerOnDisk();
    const v = P().buildView({ plugin: {}, ledger: L, cluster: 'player-pages', pageRegistry: reg });
    assert.equal(v.sections.clinic.rows.length, L.clusters['player-pages'].modules.length, '体检表只按账本里的页面模块算，不按注册表反推');
    for (const d of deps) assert.ok(!v.sections.clinic.rows.some((r) => r.module === d), d + ' 不是页面，不该进体检表');
});

/* ============ C 接线 ============ */
test('C1: 体检已导出，且 Q48 的 read 里真的有一栏（不是只在 buildView 里算）', () => {
    const p = P();
    assert.equal(typeof p.clinicSection, 'function');
    const src = read('dead-method-page.js');
    assert.match(src, /title: '页面簇体检（零死方法不等于页面都对）'/);
    assert.match(src, /rows: s\.clinic\.rows/);
});
test('C2: 页面仍然不读盘（登记状态只能由宿主注入）', () => {
    const src = read('dead-method-page.js');
    assert.ok(!/readFileSync|readdirSync/.test(src), '页面不许读盘：注册表只能注入');
    assert.match(src, /env\.pageRegistry/);
});
test('C3: 落盘快照带上体检读数', () => {
    const src = read('dead-method-page.js');
    assert.match(src, /clinicStandard: view\.summary\.clinicStandard/);
    assert.match(src, /clinicMissing: view\.summary\.clinicMissing/);
});
test('C4: 页面版本锚已在 l30ca16 之后（写死整串等于让下一个包把本包弄红）', () => {
    const v = P().VERSION;
    const m = /^1\.(\d+)\.(\d+)-l30ca(\d+)$/.exec(v);
    assert.ok(m, '版本锚格式不对：' + v);
    assert.ok(Number(m[3]) >= 16, '版本锚不许回退到 CA16 之前：' + v);
});