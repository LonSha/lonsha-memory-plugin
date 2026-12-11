// tests/v4204_l30_ca13_dead_method_disposition.test.mjs - L30-CA13 关系与温度簇（处置 + 活跃度）
//
// 这一包把 CA12 的账本补上另一半：**只报「谁死」看不出「整条链有没有接上」**。
// 三件事：
//   ① 模块活跃度（每模块活方法数）：整模块休眠必须点名；缺读数按未知，不按休眠；
//   ② 处置台账（tests/audit/dead_method_disposition.tsv）：判决闭集 + 理由不得是标签 + 双向一致；
//   ③ 本簇（relationship-temperature）与记忆器官簇的每一条 zero-call-site 都有判决。
//
// 真证据（本包发现的失败模式，写在页面与台账里）：
//   mood 余震引擎的 getCurrentResidueSummary 被 symphony 编排器读（活），但 injectEmotionalShock
//   与 stepTurn 都是零调用点 —— 读者读一个从没人注入的空数组，永远 null、永远不报错。
//   这就是「有读无写」：看着接上了，其实从不生效。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './_iife_load.mjs';
import { scan, isProductModule, stripComments, clusterOf } from '../tools/scan_dead_methods.mjs';

const read = (f) => fs.readFileSync(path.join(REPO, f), 'utf8');
const LEDGER_PATH = path.join(REPO, 'tests', 'audit', 'dead_method_ledger.json');
const TSV_PATH = path.join(REPO, 'tests', 'audit', 'dead_method_disposition.tsv');
const ledgerOnDisk = () => JSON.parse(fs.readFileSync(LEDGER_PATH, 'utf8'));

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

/* ---------- TSV 解析（与台账口径同源；判据与实现分开两边写，才能互相打） ---------- */
const VERDICTS = ['feed-it', 'archive-dormant', 'keep-internal', 'delete-safe'];
const GREY = ['load_surface_only', 'zero_consumption', 'unused', 'dormant', 'todo', 'tbd', 'legacy', 'wip', 'n/a'];
function parseTsv(src) {
    return src.split('\n')
        .filter((l) => l.trim() && !l.startsWith('#'))
        .map((l) => {
            const c = l.split('\t');
            assert.equal(c.length, 6, '台账每行必须是 6 列（module/line/name/verdict/reason/revivify）：' + l.slice(0, 60));
            return { module: c[0], line: Number(c[1]), name: c[2], verdict: c[3], reason: c[4], revivify: c[5] };
        });
}
const rowsOf = () => parseTsv(read('tests/audit/dead_method_disposition.tsv'));
const keyOf = (r) => r.module + ':' + r.line;

/* 覆盖率判据抽成函数，为的是能被「删一行」的负控制打到（恒真的判据没有意义）。 */
function coverageGaps(ledger, rows, clusters) {
    const have = new Set(rows.map(keyOf));
    const gaps = [];
    for (const c of clusters) {
        for (const r of (ledger.clusters[c] || { dead: [] }).dead) {
            if (!have.has(keyOf(r))) gaps.push(c + ' ' + keyOf(r) + ' ' + r.name);
        }
    }
    return gaps;
}
const COVERED = ['memory-organs', 'relationship-temperature'];

function fixture(over = {}) {
    const base = {
        schema: 'dead-method-ledger@2',
        plan: 'L30-CA12',
        scope: '文本口径：测试夹具',
        index_version: '3.490.0',
        cluster_order: ['relationship-temperature'],
        clusters: {
            'relationship-temperature': {
                modules: ['m-relation.js', 'm-dormant.js'],
                definitions: 4,
                dead: [
                    { module: 'm-relation.js', line: 20, name: 'recordExchange' },
                    { module: 'm-dormant.js', line: 30, name: 'readState' }
                ],
                bareReferenced: [],
                testOnly: [],
                constructorExcluded: 1
            }
        },
        modulesLive: { 'm-relation.js': ['assessTension', 'exportState'], 'm-dormant.js': [] },
        totals: { modules: 2, definitions: 4, dead: 2, bareReferenced: 0, testOnly: 0, constructorExcluded: 1 }
    };
    return Object.assign(base, over);
}

/* ============ A 模块活跃度 ============ */
test('A1: ★ 整模块休眠必须点名（live 为空 + 有死方法 = dormant）', () => {
    const v = pageOf(load()).buildView({ plugin: {}, ledger: fixture(), cluster: 'relationship-temperature' });
    const row = v.sections.live.rows.find((r) => r.module === 'm-dormant.js');
    assert.equal(row.state, 'dormant');
    assert.equal(row.live, 0);
    assert.equal(v.sections.live.dormant, 1);
    assert.equal(v.summary.dormant, 1);
    assert.match(v.sections.live.text, /m-dormant\.js/, '休眠模块必须在正文里被点名');
});
test('A2: 有活方法 + 有死方法 = partial（不是 wired 也不是 dormant）', () => {
    const v = pageOf(load()).buildView({ plugin: {}, ledger: fixture(), cluster: 'relationship-temperature' });
    const row = v.sections.live.rows.find((r) => r.module === 'm-relation.js');
    assert.equal(row.state, 'partial');
    assert.equal(row.live, 2);
    assert.equal(row.dead, 1);
});
test('A3: 账本没有 modulesLive -> unknown，且不许按休眠处理（缺席 ≠ 休眠）', () => {
    const L = fixture({ modulesLive: undefined });
    delete L.modulesLive;
    const v = pageOf(load()).buildView({ plugin: {}, ledger: L, cluster: 'relationship-temperature' });
    assert.equal(v.sections.live.state, 'unknown');
    assert.equal(v.sections.live.dormant.length ?? v.sections.live.dormant, 0);
    assert.match(v.sections.live.text, /缺席 ≠ 休眠/);
});
test('A4: ★ 键在但值为空数组 = 真的零活方法（dormant）；键不在 = 没测（unknown）', () => {
    const L = fixture();
    L.modulesLive = { 'm-relation.js': ['assessTension'], 'm-dormant.js': [] };
    const v = pageOf(load()).buildView({ plugin: {}, ledger: L, cluster: 'relationship-temperature' });
    assert.equal(v.sections.live.rows.find((r) => r.module === 'm-dormant.js').state, 'dormant');
    const L2 = fixture();
    L2.modulesLive = { 'm-relation.js': ['assessTension'] }; // m-dormant.js 键缺失
    const v2 = pageOf(load()).buildView({ plugin: {}, ledger: L2, cluster: 'relationship-temperature' });
    assert.equal(v2.sections.live.rows.find((r) => r.module === 'm-dormant.js').state, 'unknown', '没测 ≠ 零活方法');
    assert.equal(v2.sections.live.dormant, 0, '没测的模块不许被算进休眠数');
    assert.match(v2.sections.live.text, /另有 1 个模块账本没给活跃读数/);
});
test('A5: ★ 真仓：memory-migrate-pack.js 是整模块休眠（活方法 0），且账本与现场重扫一致', () => {
    const L = ledgerOnDisk();
    const S = live();
    assert.deepEqual(L.modulesLive, S.modulesLive, '账本的 modulesLive 必须与现场重扫逐字一致');
    assert.equal((L.modulesLive['memory-migrate-pack.js'] || []).length, 0, '该模块应零活方法（本判据的前提）');
    const v = pageOf(load()).buildView({ plugin: {}, ledger: L, cluster: 'memory-organs' });
    const row = v.sections.live.rows.find((r) => r.module === 'memory-migrate-pack.js');
    assert.equal(row.state, 'dormant');
});

/* ============ B 处置台账（TSV） ============ */
test('B1: 台账每行 6 列、判决在闭集、理由不得是标签且不许空', () => {
    const rows = rowsOf();
    assert.ok(rows.length >= 11, '本包至少判过 11 条（记忆器官 6 + 关系与温度 5），实际 ' + rows.length);
    for (const r of rows) {
        assert.ok(VERDICTS.includes(r.verdict), '判决不在闭集：' + r.module + ':' + r.line + ' -> ' + r.verdict);
        const reason = r.reason.trim();
        assert.ok(reason.length >= 12, '理由太短等于没判：' + keyOf(r));
        assert.ok(!GREY.includes(reason.toLowerCase()), '理由等于灰标签：' + keyOf(r) + ' -> ' + reason);
        assert.ok(!reason.toLowerCase().startsWith(r.verdict), '理由以判决词开头 = 复述判决，不是理由：' + keyOf(r));
        assert.ok(r.revivify.trim().length >= 8, '复活条件不许空：' + keyOf(r));
    }
});
test('B2: ★ 双向：台账每条都能在账本的 dead 里找到（不留孤儿）', () => {
    const L = ledgerOnDisk();
    const dead = new Set(Object.keys(L.clusters).flatMap((c) => L.clusters[c].dead.map(keyOf)));
    const orphans = rowsOf().filter((r) => !dead.has(keyOf(r))).map(keyOf);
    assert.deepEqual(orphans, [], '台账里有账本上找不到的条目（处置残留 / 账本漂移）');
});
test('B3: ★ 本包覆盖的两簇：每一条零调用点都必须有判决（缺一条即红）', () => {
    const gaps = coverageGaps(ledgerOnDisk(), rowsOf(), COVERED);
    assert.deepEqual(gaps, [], '未判的零调用点：' + gaps.slice(0, 5).join(', '));
});
test('B4: 负控制：把台账里的一行删掉，覆盖率判据必须点出缺口（判据不是恒真）', () => {
    const rows = rowsOf();
    const removed = rows.filter((r) => !(r.module === 'emotional-inertia-mood-residue-engine.js' && r.line === 50));
    assert.equal(removed.length, rows.length - 1);
    const gaps = coverageGaps(ledgerOnDisk(), removed, ['relationship-temperature']);
    assert.equal(gaps.length, 1);
    assert.match(gaps[0], /emotional-inertia-mood-residue-engine\.js:50/);
});
test('B5: ★ 本包的真结论：mood 引擎「有读无写」，台账必须这么写而不是写「没人用」', () => {
    const row = rowsOf().find((r) => r.module === 'emotional-inertia-mood-residue-engine.js' && r.line === 50);
    assert.ok(row, '必须有 stepTurn 的处置');
    assert.equal(row.verdict, 'feed-it');
    assert.match(row.reason, /getCurrentResidueSummary/, '理由必须点名那个活着的读者');
    assert.match(row.reason, /never|always null|empty/i, '理由必须说清「读到的是空」');
});
test('B6: 三族派系缺口按「一个缺口」记（registerFaction / formAlliance / breakAlliance 同因）', () => {
    const rows = rowsOf().filter((r) => r.module === 'multi-faction-game-conspiracy-coordinator.js');
    assert.equal(rows.length, 3);
    for (const r of rows) assert.equal(r.verdict, 'feed-it');
    assert.match(rows.find((r) => r.name === 'formAlliance').reason, /same gap/);
});

/* ============ C 页面处置栏 ============ */
const disp = (o) => ({ module: 'm-relation.js', line: 20, name: 'recordExchange', reason: 'nothing writes an exchange so every assessment reads an empty ledger and reports zero', revivify: 'record on each gift', ...o });
test('C1: 没交 disposition -> unknown（缺席 ≠ 已处置）', () => {
    const v = pageOf(load()).buildView({ plugin: {}, ledger: fixture(), cluster: 'relationship-temperature' });
    assert.equal(v.sections.disposition.state, 'unknown');
    assert.match(v.sections.disposition.text, /缺席 ≠ 已处置/);
    assert.equal(v.summary.pendingDisposition, 0, '不知道有没有处置时不许报「N 条未判」');
});
test('C2: ★ 给了台账但缺条 -> pending 计数 + 行上写「还没有人判过」', () => {
    const v = pageOf(load()).buildView({
        plugin: {}, cluster: 'relationship-temperature', ledger: fixture(),
        disposition: [disp({ verdict: 'feed-it' })]
    });
    assert.equal(v.sections.disposition.state, 'ok');
    assert.equal(v.sections.disposition.pending, 1);
    const pendingRow = v.sections.disposition.rows.find((r) => r.verdict === 'pending');
    assert.equal(pendingRow.name, 'readState');
    assert.match(pendingRow.note, /还没有人判过/);
    assert.match(v.sections.disposition.text, /已判 1 条，未判 1 条/);
});
test('C3: 判决越界 -> badVerdict（不许自造判决词）', () => {
    const v = pageOf(load()).buildView({
        plugin: {}, cluster: 'relationship-temperature', ledger: Object.assign(fixture(), {
            clusters: Object.assign({}, fixture().clusters, {
                'relationship-temperature': Object.assign({}, fixture().clusters['relationship-temperature'], {
                    dead: [{ module: 'm-relation.js', line: 20, name: 'recordExchange' }]
                })
            })
        }),
        disposition: [disp({ verdict: 'later' })]
    });
    assert.equal(v.sections.disposition.badVerdict, 1);
    assert.match(v.sections.disposition.rows[0].note, /判决不在闭集里/);
});
test('C4: 理由等于标签 -> badReason（写成标签等于没判）', () => {
    const v = pageOf(load()).buildView({
        plugin: {}, cluster: 'relationship-temperature',
        ledger: Object.assign(fixture(), {
            clusters: Object.assign({}, fixture().clusters, {
                'relationship-temperature': Object.assign({}, fixture().clusters['relationship-temperature'], {
                    dead: [{ module: 'm-relation.js', line: 20, name: 'recordExchange' }]
                })
            })
        }),
        disposition: [disp({ verdict: 'feed-it', reason: 'dormant' })]
    });
    assert.equal(v.sections.disposition.badReason, 1);
    assert.match(v.sections.disposition.rows[0].note, /理由等于标签/);
});
test('C5: 台账里有账本上已没有的条目 -> orphans 点名（处置残留必须复核）', () => {
    const v = pageOf(load()).buildView({
        plugin: {}, cluster: 'relationship-temperature', ledger: fixture(),
        disposition: [disp({ verdict: 'feed-it' }), disp({ module: 'm-relation.js', line: 99, name: 'gone', verdict: 'feed-it' }), { module: 'm-dormant.js', line: 30, verdict: 'feed-it', reason: 'zero callers anywhere and the module has no live method at all' }]
    });
    assert.equal(v.sections.disposition.orphans.length, 1);
    assert.match(v.sections.disposition.orphans[0], /m-relation\.js:99/);
    assert.match(v.sections.disposition.text, /处置残留/);
});

/* ============ D 接线 / 纪律 / 负控制 ============ */
test('D1: 账本 schema 已升到 @2（带 modulesLive），页面也能吃 @1（按 unknown 报）', () => {
    /* 口径会升版：这一条只要求「带 modulesLive 的那一代」（@2 起），不写死具体小版本，
       否则每加一个读数就得回改旧判据。 */
    assert.match(ledgerOnDisk().schema, /^dead-method-ledger@[2-9]\d*$/);
    const old = fixture({ schema: 'dead-method-ledger@1' });
    delete old.modulesLive;
    const v = pageOf(load()).buildView({ plugin: {}, ledger: old, cluster: 'relationship-temperature' });
    assert.equal(v.sections.live.state, 'unknown');
    assert.equal(v.face, 'ok', '@1 账本仍可读，只是活跃度按未知');
});
test('D2: 页面仍不读文件系统（处置台账由宿主注入，不由页面读盘）', () => {
    const code = stripComments(read('dead-method-page.js'));
    assert.ok(!/readFileSync|readdirSync|\bfs\b\./.test(code), '页面不许读盘');
});
test('D3: ★ 负控制：换一簇时处置栏跟着换（memory-organs 的台账不会串到关系簇）', () => {
    const win = load();
    const tsv = rowsOf().map((r) => ({ module: r.module, line: r.line, name: r.name, verdict: r.verdict, reason: r.reason, revivify: r.revivilify || r.revivify }));
    const vRel = pageOf(win).buildView({ plugin: {}, ledger: ledgerOnDisk(), cluster: 'relationship-temperature', disposition: tsv });
    const vMem = pageOf(win).buildView({ plugin: {}, ledger: ledgerOnDisk(), cluster: 'memory-organs', disposition: tsv });
    assert.equal(vRel.summary.pendingDisposition, 0, '关系簇 5 条全部有判决');
    assert.equal(vMem.summary.pendingDisposition, 0, '记忆器官簇 6 条全部有判决');
    assert.notDeepEqual(
        vRel.sections.disposition.rows.map((r) => r.name),
        vMem.sections.disposition.rows.map((r) => r.name),
        '两簇的处置行不许相同（说明用的是本簇的 dead 列表，不是全仓）'
    );
});
test('D4: ★ 凡台账碰过的簇必须全判（不许留半判的簇）', () => {
    const L = ledgerOnDisk();
    const rows = rowsOf();
    /* 用行所属模块反推簇（不写死簇名）：台账里出现过的簇 = 本包及以上各包已经接手的簇，
       这些簇必须**整簇**判完 —— 只判一半会让「未判数」变成没人看得懂的残数。
       ★ 但 `other` 是兜底桶不是簇：簇规则没认出来的东西全落在这里（68 条），
       对兜底桶要求「整桶判完」等于禁止任何增量判（判一条就得判完 68 条）。
       所以兜底桶里的条目按条判、按条核对（B1/B2 的双向一致照样盯死），不参与整簇要求。 */
    const touched = new Set(rows.map((r) => clusterOf(r.module)).filter((c) => c !== 'other'));
    assert.ok(touched.size > 0, '台账不能是空的');
    const expected = [...touched].reduce((a, c) => a + ((L.clusters[c] || { dead: [] }).dead.length), 0);
    const judged = rows.filter((r) => clusterOf(r.module) !== 'other').length;
    assert.equal(judged, expected, '已接手的簇必须整簇判完（cur: ' + judged + ' / expect: ' + expected + '）');
    assert.ok(L.totals.dead >= expected, '全仓 dead 不可能少于已判数');
});