/* P2-14「渲染性能读数」：视图渲染耗时与行数进遥测。
 *
 * 修前实测（读真源码）：记忆控制中心整页渲染没有任何耗时/行数读数 ——
 *   「这一面是不是变慢了」只能靠手感；行数涨了十倍但耗时才涨一点，也没处看。
 *
 * 本档钉：
 *   renderPerfFace(sample) 出**一条可复算读数**：ms / rows / chars / per100（每百行毫秒），
 *   三档按一帧预算写死（<=16ms 流畅 / <=50ms 可察觉 / >50ms 卡）。
 *   renderPerfLogFace(log) 出汇总：均值 / p95 / 最大 / 三档计数 / 累计行数。
 *   面板把**这一次真渲染**的耗时、行数、出串长度记进宿主样本，判定仍由内核出（内核不存状态）。
 *
 * 诚实边界：
 *   · 计时只包「这一面的构建 + 出串」，不含外层骨架与真实 DOM 布局/重排 ——
 *     所以它是「渲染串成本」，不是「用户等待时间」，不能当成首屏性能的结论；
 *   · 阈值 16/50 ms 是一帧预算的经验档，未按真机机型重新标定；
 *   · 样本只留最近 40 次（宿主侧裁剪），p95 是这 40 次的 p95，不是长期分布；
 *   · 行数只数 face.rows / memoryRows / profiles 三类，别处（如详情块）不计。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
/* [O17] settings-ui.js 已拆成 3 个页文件；源码定位改用「页文件 + 骨架」拼接源，面板源码逐字同源，计数语义不变。 */
function __lsUI(__rf) { return ['settings-page-overview.js', 'settings-page-memory.js', 'settings-page-settings.js', 'settings-ui.js'].map(__rf).join('\n'); }


const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const read = (name) => fs.readFileSync(path.join(ROOT, name), 'utf8');
const require_ = createRequire(import.meta.url);
const CENTER = read('memory-center.js');
const ENGINE = read('engine-evidence-center.js');
const INDEX = read('index.js');
const UI = __lsUI(f => read(f));
const C = require_(path.join(ROOT, 'memory-center.js'));

const VM_CTX = () => ({
    console, globalThis: {}, window: undefined, module: { exports: {} },
    Math, Date, JSON, Number, String, Object, Array, Set, Map, Float32Array,
    fetch: async () => ({ ok: true })
});
const loadBroken = (src, name) => {
    const c = VM_CTX();
    new vm.Script(src, { filename: name }).runInNewContext(c);
    return c.module.exports;
};

test('P2-14 A1: 一条读数说清「多久 / 多少行 / 每百行」—— 每百行可真复算', () => {
    const f = C.renderPerfFace({ view: 'list', ms: 40, rows: 200, chars: 30000 });
    assert.equal(f.kind, 'memory-center-render-perf');
    assert.equal(f.grade, 'notice');
    assert.equal(f.tone, 'info');
    assert.equal(f.label, '可察觉');
    assert.equal(f.per100, 20, '40ms / 200 行 = 20 ms/百行');
    assert.equal(f.rows, 200);
    assert.equal(f.chars, 30000);
    assert.match(f.line, /40 ms/);
    assert.match(f.line, /200 行/);
    assert.match(f.line, /20 ms\/百行/);
    assert.equal(f.ok, true, '可察觉不等于卡');
    /* 复算：per100 * rows / 100 应回到 ms（允许四舍五入）。 */
    assert.ok(Math.abs(f.per100 * f.rows / 100 - f.ms) < 0.01);
});

test('P2-14 A2: 三档阈值写死且边界清楚（16 / 50 各算哪档）', () => {
    assert.equal(C.renderPerfFace({ ms: 0, rows: 1 }).grade, 'fast');
    assert.equal(C.renderPerfFace({ ms: C.PERF_FAST_MS, rows: 1 }).grade, 'fast', '恰好 16 仍算流畅');
    assert.equal(C.renderPerfFace({ ms: C.PERF_FAST_MS + 0.1, rows: 1 }).grade, 'notice');
    assert.equal(C.renderPerfFace({ ms: C.PERF_NOTICE_MS, rows: 1 }).grade, 'notice', '恰好 50 仍算可察觉');
    const slow = C.renderPerfFace({ ms: C.PERF_NOTICE_MS + 1, rows: 120 });
    assert.equal(slow.grade, 'slow');
    assert.equal(slow.tone, 'danger');
    assert.equal(slow.ok, false, '卡档不许自称 ok');
    assert.match(slow.note, /超过 50 ms/);
    /* 三档文案与色档两两不同。 */
    const labels = ['fast', 'notice', 'slow'].map((g) => C.renderPerfFace({ ms: g === 'fast' ? 1 : (g === 'notice' ? 30 : 100), rows: 5 }));
    assert.equal(new Set(labels.map((x) => x.label)).size, 3);
    assert.equal(new Set(labels.map((x) => x.tone)).size, 3);
});

test('P2-14 A3: 没有样本不许冒充流畅（性能读数最容易被凑数）', () => {
    for (const bad of [null, undefined, {}, 'x', [], { rows: 10 }, { ms: -1, rows: 10 }, { ms: 5, rows: -3 }]) {
        const f = C.renderPerfFace(bad);
        assert.equal(f.grade, 'unknown', '缺样本必须判不了：' + JSON.stringify(bad));
        assert.equal(f.ok, false);
        assert.match(f.note, /没有可用样本/);
    }
    assert.match(C.renderPerfFace({}).note, /没有可用样本/);
    /* 0 行是合法读数（空面），per100 无从算，但不许因此判「流畅」以外的东西。 */
    const zero = C.renderPerfFace({ ms: 3, rows: 0 });
    assert.equal(zero.per100, null);
    assert.equal(zero.grade, 'fast');
});

test('P2-14 A4: 汇总读数 —— 均值 / p95 / 最大 / 三档计数 / 累计行数', () => {
    const empty = C.renderPerfLogFace([]);
    assert.equal(empty.samples, 0);
    assert.equal(empty.avg, null);
    assert.match(empty.note, /还没有渲染读数/);
    /* 10 条：10,20,...,100 —— 均值 55，p95 落在第 10 条（100），最大 100。 */
    const log = [];
    for (let i = 1; i <= 10; i++) log.push({ view: 'list', ms: i * 10, rows: 10 });
    const f = C.renderPerfLogFace(log);
    assert.equal(f.samples, 10);
    assert.equal(f.avg, 55);
    assert.equal(f.p95, 100, '10 条的 p95 = ceil(9.5)-1 = 第 9 项（0 基）即 100');
    assert.equal(f.max, 100);
    assert.equal(f.rowsTotal, 100);
    assert.deepEqual(f.counts, { fast: 1, notice: 4, slow: 5, unknown: 0 });
    assert.equal(f.items[0].ms, 100, '最新一条在最前');
    assert.match(f.note, /均值 55/);
    assert.match(f.note, /p95 100/);
    /* 无样本的条目单独计数，不许混进均值。 */
    const withBad = C.renderPerfLogFace([{ ms: 10, rows: 1 }, {}, { ms: 30, rows: 1 }]);
    assert.equal(withBad.samples, 2);
    assert.equal(withBad.counts.unknown, 1);
    assert.equal(withBad.avg, 20);
});

test('P2-14 A5: 接线齐 —— 面板真切了时、真记了行数、三段转发都在', () => {
    assert.ok(UI.indexOf('const _perfT0 = (typeof performance') >= 0, '面板必须有计时起点');
    assert.ok(UI.indexOf('plugin._mcRenderPerf.push({') >= 0, '样本必须记在宿主（内核不存状态）');
    assert.ok(UI.indexOf('const _pf = s.memoryCenterRenderPerf(') >= 0, '判定必须由内核出');
    assert.ok(UI.indexOf('s.memoryCenterRenderPerfs(plugin._mcRenderPerf)') >= 0, '汇总也要走内核');
    assert.ok(UI.indexOf('data-mc="render-perf"') >= 0, '面板必须显示读数');
    assert.ok(UI.indexOf('data-mc-perf-grade="') >= 0, '档位要机读');
    assert.ok(UI.indexOf('data-mc-perf-ms="') >= 0);
    assert.ok(UI.indexOf('data-mc-perf-rows="') >= 0);
    /* 计时不得把整页骨架算进来：起点必须紧贴这一面的渲染行。 */
    assert.ok(UI.indexOf("body = '<div class=\"ls-hint\"><i class=\"ls-ico\" data-i=\"search\"") >= 0);
    assert.ok(ENGINE.indexOf('memoryCenterRenderPerf(sample)') >= 0);
    assert.ok(ENGINE.indexOf('memoryCenterRenderPerfs(log, opts)') >= 0);
    assert.ok(INDEX.indexOf('memoryCenterRenderPerf(sample)') >= 0);
    assert.ok(INDEX.indexOf('memoryCenterRenderPerfs(log, opts)') >= 0);
    assert.ok(ENGINE.indexOf('渲染读数判据不在场') > 0, '模块缺席要有具名 reason');
});

test('P2-14 B1: 负控制 —— 把三档压成一档，A2 必须翻红', () => {
    const broken = CENTER.replace(
        "        const grade = ms <= PERF_FAST_MS ? 'fast' : (ms <= PERF_NOTICE_MS ? 'notice' : 'slow');",
        "        const grade = 'fast';");
    assert.notEqual(broken, CENTER, '破坏必须命中分档');
    const cx = loadBroken(broken, 'memory-center.broken-grade.js');
    assert.equal(cx.renderPerfFace({ ms: 500, rows: 10 }).grade, 'fast', '破坏后 500ms 也算流畅');
    assert.equal(cx.renderPerfFace({ ms: 500, rows: 10 }).ok, true);
});

test('P2-14 B2: 负控制 —— 让缺样本冒充流畅，A3 必须翻红', () => {
    const broken = CENTER.replace(
        '        if (ms === null || ms < 0 || (rows !== null && rows < 0)) {',
        '        if (false) {');
    assert.notEqual(broken, CENTER, '破坏必须命中缺样本分支');
    const cx = loadBroken(broken, 'memory-center.broken-nosample.js');
    const f = cx.renderPerfFace({});
    assert.notEqual(f.grade, 'unknown', '破坏后没有样本也能给出档位（凑数）');
});

test('P2-14 B3: 负控制 —— 抹掉每百行耗时，A1 必须翻红', () => {
    const broken = CENTER.replace(
        '        const per100 = r > 0 ? Math.round((ms * 100 / r) * 1000) / 1000 : null;',
        '        const per100 = null;');
    assert.notEqual(broken, CENTER, '破坏必须命中 per100');
    const cx = loadBroken(broken, 'memory-center.broken-per100.js');
    assert.equal(cx.renderPerfFace({ ms: 40, rows: 200 }).per100, null);
    assert.equal(cx.renderPerfFace({ ms: 40, rows: 200 }).line.indexOf('ms/百行') >= 0, false);
});