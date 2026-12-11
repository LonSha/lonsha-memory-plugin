// tests/v4208_l30_ca17_measurable_surface.test.mjs - L30-CA17 弱模块提升（可测面覆盖）
//
// 这一包打的又是一条「没测读成否定」，但规模最大的一次：
//   账本里 568 个模块有 420 个「零活方法」。如果照字面读，那是整仓大面积坏死。
//   真相是**这把尺子只量得到 148 个模块** —— 本扫描器只认「行首 2+ 空白的
//   name(…) { / name: function」这种类方法定义，而本仓大量模块是函数式导出
//   （顶部 function / const 箭头），这些模块在账本里定义数 0、活方法 0。
//
// 五条判据：
//   ① 定义数为 0 的模块在活跃度栏里必须是 opaque（本口径看不见），不是 dormant；
//   ② 定义数 > 0 且零活方法才是真的 dormant；
//   ③ 缺 modulesDefs 时覆盖栏报「认不出」，不许报 0；
//   ④ 死方法只可能出自定义数 > 0 的模块（自洽校验，防止两套读数各说各话）；
//   ⑤ 覆盖栏必须把「失明 ≠ 坏死」写成读数的一部分，否则这张表会被当成体检报告。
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
        schema: 'dead-method-ledger@3',
        plan: 'L30-CA17',
        scope: '文本口径：测试夹具',
        index_version: '3.490.0',
        cluster_order: ['memory-organs'],
        clusters: {
            'memory-organs': {
                modules: ['class-mod.js', 'func-mod.js', 'empty-class-mod.js'],
                definitions: 3,
                dead: [{ module: 'empty-class-mod.js', line: 10, name: 'lonelyThing' }],
                bareReferenced: [],
                testOnly: [],
                constructorExcluded: 0
            }
        },
        modulesLive: {
            'class-mod.js': ['tick'],
            'func-mod.js': [],
            'empty-class-mod.js': []
        },
        modulesDefs: { 'class-mod.js': 2, 'func-mod.js': 0, 'empty-class-mod.js': 1 },
        totals: { modules: 3, definitions: 3, dead: 1, bareReferenced: 0, testOnly: 0, constructorExcluded: 0 }
    };
    return Object.assign(base, over);
}

/* ============ A 可测面判据 ============ */
test('A1: ★ 定义数 0 = 本口径看不见（opaque），不是休眠（dormant）', () => {
    const v = P().buildView({ plugin: {}, ledger: fixture(), cluster: 'memory-organs' });
    const row = (m) => v.sections.live.rows.find((r) => r.module === m);
    assert.equal(row('func-mod.js').state, 'opaque');
    assert.match(row('func-mod.js').note, /零活方法 ≠ 休眠/);
    assert.equal(v.summary.opaque, 1);
});
test('A2: 定义数 > 0 且零活方法 = 真的休眠（负控制：两者不许混成一个词）', () => {
    const L = fixture();
    delete L.clusters['memory-organs'].dead;
    L.clusters['memory-organs'].dead = [];
    L.modulesLive['empty-class-mod.js'] = [];
    const v = P().buildView({ plugin: {}, ledger: L, cluster: 'memory-organs' });
    const row = v.sections.live.rows.find((r) => r.module === 'empty-class-mod.js');
    assert.equal(row.state, 'dormant');
    assert.match(row.note, /整模块休眠/);
    assert.equal(v.summary.dormant, 1);
});
test('A3: 覆盖栏给 measurable / opaque / total 三数，且 order 对得上', () => {
    const v = P().buildView({ plugin: {}, ledger: fixture(), cluster: 'memory-organs' });
    assert.equal(v.summary.measurable, 2);
    assert.equal(v.summary.opaqueTotal, 1);
    assert.match(v.sections.coverage.text, /量得到/);
    assert.match(v.sections.coverage.text, /失明，不是坏死/);
});
test('A4: 缺 modulesDefs（@2 账本）-> 覆盖栏说认不出，不许报 0', () => {
    const L = fixture({ schema: 'dead-method-ledger@2' });
    delete L.modulesDefs;
    const v = P().buildView({ plugin: {}, ledger: L, cluster: 'memory-organs' });
    assert.equal(v.sections.coverage.measurable, null);
    assert.match(v.sections.coverage.text, /认不出/);
    assert.equal(v.sections.live.rows.find((r) => r.module === 'func-mod.js').state, 'dormant',
        '没有定义数读数时不许凭空判 opaque（缺读数按原口径走）');
});

/* ============ B 真仓 ============ */
test('B1: ★ 真仓：三份读数自洽（totals.modules = modulesDefs 键数 = modulesLive 键数）', () => {
    const L = ledgerOnDisk();
    const n = Object.keys(L.modulesDefs).length;
    assert.equal(n, L.totals.modules);
    assert.equal(Object.keys(L.modulesLive).length, L.totals.modules);
});
test('B2: ★ 真仓：死方法只能出自「量得到」的模块（定义数 > 0），否则两套读数各说各话', () => {
    const L = ledgerOnDisk();
    for (const c of Object.values(L.clusters)) {
        for (const r of c.dead) assert.ok(L.modulesDefs[r.module] > 0, r.module + ':' + r.line + ' 没有方法定义却出现死方法');
        for (const r of c.testOnly) assert.ok(L.modulesDefs[r.module] > 0, r.module + ':' + r.line + ' 同理');
    }
});
test('B3: ★ 真仓：可测面只占仓的一小部分 —— 这个数必须被报出来（不许当 0 死方法读）', () => {
    const L = ledgerOnDisk();
    const v = P().buildView({ plugin: {}, ledger: L, cluster: 'memory-organs' });
    assert.equal(v.summary.measurable + v.summary.opaqueTotal, L.totals.modules);
    assert.ok(v.summary.opaqueTotal > v.summary.measurable * 2,
        '实测空白面远大于可测面（' + v.summary.opaqueTotal + ' vs ' + v.summary.measurable + '），这个事实必须在读数里');
    assert.equal(v.summary.opaque, 0, '记忆器官簇本身都有方法定义，不是空白面');
});
test('B4: ★ 真仓样本：函数式导出模块（age-anchor.js）定义数 0，且**不在任何簇里** —— 只能靠全仓覆盖栏才看得见', () => {
    const L = ledgerOnDisk();
    assert.equal(L.modulesDefs['age-anchor.js'], 0);
    assert.deepEqual(L.modulesLive['age-anchor.js'], []);
    /* 簇的 members 只收「有这个簇的方法定义」的模块：定义数 0 的模块不属于任何簇，
       于是逐簇视图永远不会提到它 —— 这正是「必须在全仓层面报空白面」的理由。 */
    for (const [name, c] of Object.entries(L.clusters)) {
        assert.ok(!c.modules.includes('age-anchor.js'), name + ' 不该把无定义模块算进成员');
    }
    const v = P().buildView({ plugin: {}, ledger: L, cluster: 'other' });
    assert.ok(v.sections.coverage.opaqueList.includes('age-anchor.js'), '全仓覆盖栏必须把它列进空白面');
});

/* ============ C 接线与口径 ============ */
test('C1: 覆盖栏已导出，且 Q48 的 read 里真的有一栏', () => {
    const p = P();
    assert.equal(typeof p.coverageSection, 'function');
    const src = read('dead-method-page.js');
    assert.match(src, /title: '可测面覆盖（本工具量不到多少模块）'/);
    assert.match(src, /text: s\.coverage\.text/);
});
test('C2: 扫描器口径写明「只认行首缩进定义」，且账本升到 @3 带 modulesDefs', () => {
    const src = read('tools/scan_dead_methods.mjs');
    assert.match(src, /函数式导出/);
    assert.match(src, /modulesDefs/);
    const L = ledgerOnDisk();
    assert.match(L.schema, /^dead-method-ledger@[3-9]\d*$/);
    assert.ok(L.modulesDefs, '@3 必须带 modulesDefs');
});
test('C3: 落盘快照带上覆盖读数', () => {
    const src = read('dead-method-page.js');
    assert.match(src, /measurable: view\.summary\.measurable/);
    assert.match(src, /opaqueTotal: view\.summary\.opaqueTotal/);
});
test('C4: 页面版本锚已在 l30ca17 之后', () => {
    const v = P().VERSION;
    const m = /^1\.(\d+)\.(\d+)-l30ca(\d+)$/.exec(v);
    assert.ok(m, '版本锚格式不对：' + v);
    assert.ok(Number(m[3]) >= 17, '版本锚不许回退到 CA17 之前：' + v);
});