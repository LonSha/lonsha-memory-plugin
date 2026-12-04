/* ============================================================
 * tests/dossier_v1_realhost.test.mjs —— 深度档案「真宿主」读数接门
 * ------------------------------------------------------------
 * 【立项依据（这是本仓栽过的形态，不是假设）】
 *   `tests/audit/realhost_readings.json` 在 v3.474.0 之前**没有任何门在读**：探针落盘，然后没下文。
 *   于是「跑不了」的读数能一直躺着，每版 CHANGELOG 都能照抄「真机未跑」，也没人拦得住
 *   「把跑不了的读数写成看起来跑过」。dossier-v1 的真宿主探针若同样只落盘不接门，
 *   就是把这个坑重挖一遍 —— 故本文件与 `_dossier_realhost_probe.mjs` **同一版**落地。
 *
 * 【分工（阈值唯一真源）】
 *   判据体（期望值/上界/覆盖面）住 `tests/audit/_dossier_realhost_judge.mjs`；
 *   本文件只做三件事：① 拿真读数过 judge；② 扫描「谁写这份读数」；③ 负控制自证判据不空转。
 *   **本文件不写任何数字阈值**（除断言文案里的期望值引用），改阈值只改 judge 一处。
 *
 * 判据清单：
 *   A1 真读数必须过 judge，且 `version` 与当前 index.js 的 VERSION 一致（版本一抬就红，逼着重跑探针）
 *   A2 落盘者唯一：`dossier_realhost_readings.json` 只能由 `_dossier_realhost_probe.mjs` 写
 *   B1..B9 九条负控制：每种「看起来过了其实没验」的形态都必须被判红并点名
 *   C1 只改值、不改面旗标 ⇒ 也必须红（证明判据真在读值，不是只读 blocks 的 true/false）
 *   C2 读数缺来源 ⇒ 红（读数必须能追到凭什么这么说）
 * ============================================================ */
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import {
    judgeDossierReadings, regroupByBlock, SCHEMA, BLOCKS, MIN_READINGS, MIN_COLUMNS,
} from './audit/_dossier_realhost_judge.mjs';

const __dir = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dir, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const ok = (m) => console.log('  ✓ ' + m);
const clone = (o) => JSON.parse(JSON.stringify(o));
const DOC = JSON.parse(read('tests/audit/dossier_realhost_readings.json'));

/** 把某条读数的值改掉（保留 block/key/source 三件），用来证明判据读的是值。 */
function patchValue(doc, block, key, value) {
    const out = clone(doc);
    let hit = 0;
    for (const r of out.readings) if (r.block === block && r.key === key) { r.value = value; hit += 1; }
    assert.equal(hit, 1, '夹具前提：' + block + '.' + key + ' 应恰有一条读数，实为 ' + hit);
    return out;
}
/** 期望被判红，并且至少一条 problem 命中给定语义（正则）。 */
function expectRed(doc, re, what) {
    const r = judgeDossierReadings(doc);
    assert.equal(r.ok, false, what + '：竟然通过判据');
    assert.ok(r.problems.some((p) => re.test(p)),
        what + '：判据红了但没点名（problems=' + r.problems.join(' | ') + '）');
    return r;
}

test('A1 真读数过判据，且版本与现行 index.js 一致', () => {
    assert.equal(DOC.schema, SCHEMA, '读数 schema 不是本判据能读的那一版');
    const r = judgeDossierReadings(DOC);
    assert.deepEqual(r.problems, [], '真读数不该有缺陷：' + r.problems.join(' | '));
    assert.deepEqual(r.blocks, BLOCKS, '五个面都要判：' + r.blocks.join(','));
    const live = /VERSION\s*=\s*'([\d.]+)'/.exec(read('index.js'));
    assert.ok(live, 'index.js 里找不到 VERSION 字面量（判据自身前提失效）');
    assert.equal(DOC.version, live[1],
        '读数版本 ' + DOC.version + ' 与现行 ' + live[1] + ' 不一致 —— 抬版后必须重跑 '
        + 'node tests/audit/_dossier_realhost_probe.mjs（否则这份读数描述的是上一版的世界）');
assert.ok(DOC.readings.length >= MIN_READINGS, '读数条数 ' + DOC.readings.length + ' 少于下界 ' + MIN_READINGS);
    /* 设备快照是**下界证据**（拍在 v1 口径：六类 57 列）。三条交叉核对，各自管一段：
     *   ① 现行列数/类数 ≥ 快照 —— 否则「验过的列」被删了，而判据还在为旧世界作证；
     *   ② 快照 ≥ 判据下界 —— 判据的下界不许自己漂移；
     *   ③ 现行 SPEC_VERSION 与 schema 自报一致 —— 免得「读数升了、代码没升」。
     * 现行规格的**精确**列数由 tests/dossier_v1.test.mjs A2 钉住，这里不重复写数字。 */
    const Sch = createRequire(import.meta.url)(path.join(ROOT, 'dossier-schema.js'));
    const liveCensus = Sch.census();
    const snapCensus = (regroupByBlock(DOC.readings).grouped.mount || {}).census || {};
    assert.ok(liveCensus.columns >= snapCensus.columns,
        '现行列数 ' + liveCensus.columns + ' 少于设备快照 ' + snapCensus.columns + '（把验过的列删掉了：必须重跑探针或补回列）');
    assert.ok(liveCensus.kinds >= snapCensus.kinds, '现行类数 ' + liveCensus.kinds + ' 少于设备快照 ' + snapCensus.kinds);
    assert.ok(snapCensus.columns >= MIN_COLUMNS, '快照列数 ' + snapCensus.columns + ' 低于判据下界 ' + MIN_COLUMNS);
    assert.equal(liveCensus.version, Sch.SPEC_VERSION, 'schema 自报的 SPEC_VERSION 与 census 不一致');

    const { grouped, dup } = regroupByBlock(DOC.readings);
    assert.deepEqual(dup, [], '读数不该有重复键：' + dup.join(','));
    assert.ok(grouped.write && Object.prototype.hasOwnProperty.call(grouped.write, 'afterCreate'),
        'write 面缺 afterCreate（夹具前提）');
    ok('真读数 ' + DOC.readings.length + ' 条 / 五面全成立 / 版本 ' + DOC.version + ' 与 index.js 一致');
});

test('A2 落盘者唯一：只有 _dossier_realhost_probe.mjs 写这份读数', () => {
    /* 扫描口径与 l23_o4 的 A2 同型（那里论证过为什么必须「绑定名 + writeFileSync 首参」两件同时成立：
     *   真源码很少把文件名写进 writeFileSync，典型写法是先 path.join 绑到变量再写）。
     *   这里不 import 那份实现（各自一份扫描器，避免跨主题耦合），但**口径必须一样**。 */
    const strip = (src) => src
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/(^|[^:])\/\/[^\n]*/g, '$1');
    const writers = [];
    let scanned = 0;
    const walk = (dir) => {
        for (const name of fs.readdirSync(dir, { withFileTypes: true })) {
            if (name.name === 'node_modules' || name.name === '.git') continue;
            const p = path.join(dir, name.name);
            if (name.isDirectory()) { if (!/^\.|^docs$/.test(name.name)) walk(p); continue; }
            if (!/\.(mjs|js|cjs)$/.test(name.name)) continue;
            scanned += 1;
            const src = strip(fs.readFileSync(p, 'utf8'));
            const hitLiteral = /['"`][^'"`\n]*dossier_realhost_readings\.json/.test(src);
            const binders = [];
            const reBind = /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*[^;\n]*dossier_realhost_readings\.json/g;
            let m;
            while ((m = reBind.exec(src))) binders.push(m[1]);
            let writes = false;
            if (hitLiteral && /writeFileSync\([^)]*dossier_realhost_readings\.json/.test(src)) writes = true;
            for (const b of binders) {
                const reW = new RegExp('writeFileSync\\(\\s*' + b.replace(/\$/g, '\\$') + '\\b');
                if (reW.test(src)) writes = true;
            }
            if (writes) writers.push(path.relative(ROOT, p));
        }
    };
    walk(ROOT);
    /* 排除本文件：它把「谁写」的判定当被测样本写在源码里，不排除会把元信息判成落盘。 */
    const filtered = writers.filter((w) => !/dossier_v1_realhost\.test/.test(w));
    assert.ok(filtered.includes('tests/audit/_dossier_realhost_probe.mjs'),
        '扫描器没看见真落盘者 —— 空清单不许当绿（扫了 ' + scanned + ' 个脚本，命中 ' + writers.join(', ') + '）');
    assert.deepEqual(filtered, ['tests/audit/_dossier_realhost_probe.mjs'],
        '读数落盘者必须唯一（否则账本有两个真源，判据会被绕过）：' + writers.join(', '));
    ok('落盘者唯一：' + filtered[0] + '（扫 ' + scanned + ' 个脚本）');
});

test('B1 负控制：某个面未成立 ⇒ 红', () => {
    const bad = clone(DOC);
    bad.blocks.inject = false;
    expectRed(bad, /面 inject 未成立/, 'inject 面 false');
});

test('B2 负控制：列数缩水 ⇒ 红（深度档案名不副实）', () => {
    const bad = patchValue(DOC, 'mount', 'census', { version: 1, kinds: 6, columns: 56, perKind: {} });
    expectRed(bad, /mount\.census\.columns/, 'census 57→56');
});

test('B3 负控制：模板里没有 {{DOSSIER_SPEC}} 占位符 ⇒ 红（模块装着、产品面空转）', () => {
    const base = clone(DOC);
    const r0 = base.readings.find((x) => x.block === 'spec' && x.key === 'promptWiring');
    assert.ok(r0, '夹具前提：缺 spec.promptWiring');
    r0.value = JSON.parse(JSON.stringify(r0.value));
    r0.value.placeholderCount = 0;
    expectRed(base, /占位符个数 0|到不了模型/, 'placeholderCount=0');
});

test('B4 负控制：填进去的 prompt 仍是占位文案 ⇒ 红', () => {
    const base = clone(DOC);
    const r0 = base.readings.find((x) => x.block === 'spec' && x.key === 'promptWiring');
    r0.value = JSON.parse(JSON.stringify(r0.value));
    r0.value.fill.hasPlaceholder = true;
    expectRed(base, /占位文案/, 'fill.hasPlaceholder=true');
});

test('B5 负控制：六类里有一类没接通 ⇒ 红', () => {
    const bad = patchValue(DOC, 'write', 'afterCreate', { character: 2, location: 1, faction: 1, item: 1, event: 0, chronicle: 1 });
    expectRed(bad, /write\.afterCreate\.event/, 'event 0 条');
});

test('B6 负控制：存档往返不一致 ⇒ 红', () => {
    const base = clone(DOC);
    const r0 = base.readings.find((x) => x.block === 'persist' && x.key === 'roundTrip');
    r0.value = JSON.parse(JSON.stringify(r0.value));
    r0.value.identical = false;
    expectRed(base, /roundTrip\.identical/, 'identical=false');
});

test('B7 负控制：紧预算静默截断（块尾没交代省略）⇒ 红', () => {
    const base = clone(DOC);
    const r0 = base.readings.find((x) => x.block === 'inject' && x.key === 'tight');
    r0.value = JSON.parse(JSON.stringify(r0.value));
    r0.value.hasOmissionLine = false;
    expectRed(base, /静默截断/, 'hasOmissionLine=false');
});

test('B8 负控制：success 但有 defects ⇒ 红（缺陷被吞）', () => {
    const bad = clone(DOC);
    bad.defects = [{ block: 'write', msg: '假装没有缺陷' }];
    expectRed(bad, /缺陷被吞/, 'success + defects');
});

test('B9 负控制：真页面有未捕获异常 ⇒ 红', () => {
    const bad = clone(DOC);
    bad.pageErrors = ['TypeError: X is not a function'];
    expectRed(bad, /未捕获异常/, 'pageErrors 非空');
});

test('B10 负控制：填进去的 prompt 长度与「纯替换」不一致 ⇒ 红（顺手 trim / 多一个占位符没计入）', () => {
    const base = clone(DOC);
    const r0 = base.readings.find((x) => x.block === 'spec' && x.key === 'lenArithmetic');
    assert.ok(r0, '夹具前提：缺 spec.lenArithmetic');
    r0.value = JSON.parse(JSON.stringify(r0.value));
    r0.value.delta = 1;
    expectRed(base, /长度不自洽/, 'lenArithmetic.delta=1');
});

test('B11 负控制：collectExport 返回体没有 extensions ⇒ 红（存档面没挂上）', () => {
    const base = clone(DOC);
    const r0 = base.readings.find((x) => x.block === 'persist' && x.key === 'exportShape');
    assert.ok(r0, '夹具前提：缺 persist.exportShape');
    r0.value = JSON.parse(JSON.stringify(r0.value));
    r0.value.hasExtensions = false;
    r0.value.extKeys = [];
    /* 两条 problem 都必须能独立点名：形状缺失（hasExtensions=false）与键缺失（extKeys 里没有）。 */
    expectRed(base, /exportShape\.hasExtensions/, 'hasExtensions=false');
    const r = judgeDossierReadings(base);
    assert.ok(r.problems.some((p) => /没有 lonshaDossierState/.test(p)),
        '键缺失必须单点点名（problems=' + r.problems.join(' | ') + '）');
});

test('C1 只改值不改旗标 ⇒ 也必须红（证明判据真在读值）', () => {
    const bad = clone(DOC);
    bad.blocks = { mount: true, spec: true, write: true, persist: true, inject: true };
    assert.equal(judgeDossierReadings(bad).ok, true, '夹具前提：原读数应绿');
    const tampered = patchValue(DOC, 'write', 'canonRename', { renames: [], goal: null, rows: 3 });
    expectRed(tampered, /renames/, 'canonRename 被改成空');
    ok('只改值不改旗标仍被判红（判据读的是值，不是只看 blocks 的 true/false）');
});

test('C2 读数缺来源 ⇒ 红（读数必须能追到凭什么这么说）', () => {
    const bad = clone(DOC);
    delete bad.readings[0].source;
    expectRed(bad, /缺来源/, 'readings[0] 无 source');
});
