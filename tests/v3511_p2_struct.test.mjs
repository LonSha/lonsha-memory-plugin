/* P2-18「结构快照回归」：DOM 结构 hash 冻结，变了要能说清变了哪。
 *
 * 修前实测：这一面的 DOM 是玩家真正能点的东西（按钮、卡片、键盘焦点），
 *   但没有任何判据看着它 —— 少一层容器、徽标从 div 换成 span、按钮丢了 data- 属性，
 *   渲染串照样「看起来对」，而点击委托 / 键盘路径 / 样式选择器可能一起失效，
 *   控制台一声不响，测试全绿。这类洞只能靠「结构快照」抓。
 *
 * 本档钉：
 *   A. 骨架口径：只收标签 + 结构属性（class / type / role / tabindex / aria-* / data-*）；
 *      名字里带 label / text 的属性只记名字不记值（值是文案）；文本节点、注释、style/id 不入；
 *   B. hash 可复算（djb2，32 位十六进制）：同骨架同值、异骨架异值、空骨架可算；
 *   C. 六态结构冻结：每态节点数与 hash 都钉死，任一态变了就是回归，不是「重新生成基线」；
 *   D. 改文案不动结构：把所有文本节点替换掉，hash 必须一模一样（否则那是文案回归，归 P2-15 管）；
 *   E. 差异定位：第一个分叉在哪一节点、前后各是什么、增删各几个 —— 只说「变了」等于没说；
 *   F. 接线齐：两段委托 / index 两行转发 / 面板一行读数（含与上次渲染的比对）；
 *   外加三条负控制（B1-B3）：换标签必翻红、口径丢掉 class 必翻红、口径把文案冻进骨架必翻红。
 *
 * 诚实边界：
 *   · 骨架是**文本层**抽取：运行期才算出来的结构（模板串拼接、条件渲染的中间态）抓不到；
 *   · hash 只对「渲染串的顺序」敏感，属性顺序在骨架里已排序，但节点顺序变了 hash 就变
 *     （这是故意的：节点顺序变了，键盘 tab 序就变了）；
 *   · 冻结基线不是「正确性证明」，只是「没变」的证明：换基线必须写明为什么变。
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
const Q = require_(path.join(ROOT, 'evidence-query.js'));
const W = require_(path.join(ROOT, 'evidence-workbench.js'));
const FL = require_(path.join(ROOT, 'fact-lifecycle.js'));
const FV = require_(path.join(ROOT, 'fact-version.js'));
const FS = require_(path.join(ROOT, 'fact-state.js'));

const APIS = {};
for (const led of W.LEDGERS) APIS[led.id] = {};
const HOST = {
    worldProg: { commitmentLedger: { items: [] }, seedLedger: { items: [] }, parallelLedger: { items: [] }, secretLedger: { items: [] }, recallEcho: null, echoLedger: null },
    _factVersionState: { facts: [] }, _eventThreadState: { events: [] }, _repairState: { repairs: [] }
};
const deps = {
    query: Q.query, normalizeSpec: Q.normalizeSpec, upsertSaved: Q.upsertSaved,
    removeSaved: Q.removeSaved, replaySaved: Q.replaySaved, FILTERS: Q.FILTERS, LEDGERS: W.LEDGERS,
    FACT_LIFECYCLE: { RULES: FL.RULES, ACTION_SPEC: FL.ACTION_SPEC, DISPOSITIONS: FL.DISPOSITIONS },
    FACT_STATE: FS, versionsOf: FV.versionsOf, factState: () => HOST._factVersionState
};
const ctx = { host: HOST, apis: APIS };

const VM_CTX = () => ({
    console, globalThis: {}, window: undefined, module: { exports: {} },
    Math, Date, JSON, Number, String, Object, Array, Set, Map, Float32Array,
    fetch: async () => ({ ok: true })
});
const loadBroken = (src, name) => {
    const cc = VM_CTX();
    new vm.Script(src, { filename: name }).runInNewContext(cc);
    return cc.module.exports;
};

/** 六态共用的同一份面（行 / 记忆槽都塞满，结构才够厚，快照才有意义）。 */
const baseFace = () => Object.assign({}, C.step(deps, C.blankState(), 'navigate', { to: 'list' }, ctx), {
    rows: [
        { ref: 'commitment:1', ledger: 'commitment', ledgerLabel: '承诺账', title: '甲答应乙', floor: 3, status: 'open' },
        { ref: 'secret:9', ledger: 'secret', ledgerLabel: '秘密账', title: '身世', floor: 7, status: 'sealed', masked: true }
    ],
    memoryRows: [
        { ref: 'core:1', title: '她是剑修', floor: 2, status: 'active', memoryItem: { text: '她是剑修' } }
    ]
});

/** 冻结基线（本项实测值，六态各 93 节点）。换基线必须说明为什么变。 */
const FROZEN = {
    panel: 'b5b74dbe',
    result: '746802c0',
    empty: 'd732793e',
    loading: '48d5263b',
    unknown: 'd363f6fb',
    error: 'a5003cec'
};

test('P2-18 A1: 骨架只收结构 —— 文案 / 注释 / style / id 一律不入', () => {
    const html = '<div class="ls-mc" data-view="list" id="x" style="color:red">'
        + '<!-- 注释 -->'
        + '<span class="badge" aria-label="可编辑" data-mc-label="可编辑">正文甲</span>'
        + '</div>';
    const sk = C.structSkeleton(html);
    assert.deepEqual(sk, ['div[class=ls-mc data-view=list]', 'span[aria-label class=badge data-mc-label]'],
        '标签 + 结构属性入骨架；属性按名排序；id / style 不入；label 类属性只记名字');
    const joined = sk.join('|');
    assert.equal(joined.indexOf('正文甲'), -1, '文本节点不入骨架');
    assert.equal(joined.indexOf('color:red'), -1, 'style 不入骨架');
    assert.equal(joined.indexOf('注释'), -1, '注释不入骨架');
    assert.equal(joined.indexOf('=x'), -1, 'id 不进骨架');
    assert.equal(C.structSkeleton('').length, 0, '空串抽不出节点');
    assert.equal(C.structSkeleton(null).length, 0, '非串不许抛');
    const f = C.structFace('', { withSkeleton: true });
    assert.equal(f.ok, false, '空串判不了，不许当通过');
    assert.equal(f.reason, 'empty-struct');
    assert.match(f.note, /判不了/);
    assert.equal(f.writesNothing, true, '纯判据不许写东西');
});

test('P2-18 A2: hash 可复算 —— 同骨架同值、异骨架异值、空骨架也有值', () => {
    assert.equal(C.structHash([]), '1505', 'djb2 初值 5381 的十六进制');
    assert.equal(C.structHash(['div[class=a]']), C.structHash(['div[class=a]']));
    assert.notEqual(C.structHash(['div[class=a]']), C.structHash(['div[class=b]']));
    assert.notEqual(C.structHash(['div', 'span']), C.structHash(['span', 'div']),
        '节点顺序变了 hash 必须变（tab 序就变了）');
    const f = C.structFace('<div class="a"><span></span></div>', { withSkeleton: true });
    assert.equal(f.total, 2);
    assert.equal(f.hash, C.structHash(f.skeleton), 'face.hash 必须能从骨架复算出来');
    assert.equal(f.ok, true);
    const f2 = C.structFace('<div class="a"><span></span></div>');
    assert.deepEqual(f2.skeleton, [], '不要求骨架时不回传（省内存）');
});

test('P2-18 A3: 六态结构冻结 —— 节点数与 hash 都钉死（这就是本项要看的数）', () => {
    const face = baseFace();
    const seen = {};
    for (const view of C.VIEW_STATES) {
        const f = C.structFace(C.sheetHtml(Object.assign({}, face, { view: view })));
        seen[view] = f.hash;
        assert.equal(f.total, 93, view + ' 的结构节点数变了（这一面是玩家能点的东西，变了要说明为什么）');
        assert.equal(f.hash, FROZEN[view], view + ' 的结构 hash 变了');
    }
    assert.deepEqual(Object.keys(FROZEN).sort(), C.VIEW_STATES.slice().sort(), '六态必须一个不缺');
    const hashes = C.VIEW_STATES.map((v) => seen[v]);
    assert.equal(new Set(hashes).size, 6, '六态结构必须互不相同（否则三态分离在结构上是空的）');
});

test('P2-18 A4: 改文案不惊动结构 —— 文本节点全换掉，hash 一模一样', () => {
    const html = C.sheetHtml(baseFace());
    const f0 = C.structFace(html);
    const swapped = html.replace(/>[^<>]+</g, '>文案换了<');
    assert.notEqual(swapped, html, '文案替换必须真的改到串');
    const f1 = C.structFace(swapped);
    assert.equal(f1.hash, f0.hash, '改文案让快照红 = 把文案回归算到结构头上（文案归 P2-15）');
    assert.equal(f1.total, f0.total);
    /* 反证：不是「什么都不敏感」，改 class 就得变。 */
    const bent = html.replace('data-mc-state-tone="', 'data-mc-state-tone="x');
    assert.notEqual(C.structFace(bent).hash, f0.hash, '结构属性一变，快照必须变');
});

test('P2-18 A5: 差异定位 —— 第一个分叉在哪、前后是什么、增删几个', () => {
    const a = C.structSkeleton('<div class="x"><span class="badge"></span></div>');
    const same = C.structDiff(a, a);
    assert.equal(same.same, true);
    assert.equal(same.at, -1);
    assert.match(same.note, /逐节点相同/);
    assert.equal(same.writesNothing, true);

    const b = C.structSkeleton('<div class="x"><em class="badge"></em></div>');
    const d1 = C.structDiff(a, b);
    assert.equal(d1.same, false);
    assert.equal(d1.at, 1, '分叉在第二个节点（下标 1）');
    assert.match(d1.before, /span/);
    assert.match(d1.after, /em/);
    assert.match(d1.note, /第一个分叉/);
    assert.equal(d1.added, 0);
    assert.equal(d1.removed, 0);

    const c = C.structSkeleton('<div class="x"></div>');
    const d2 = C.structDiff(a, c);
    assert.equal(d2.at, 1);
    assert.equal(d2.removed, 1, '少了一个节点');
    assert.equal(d2.added, 0);
    assert.match(d2.after, /没有这一节点/);
    assert.equal(C.structDiff(null, null).same, true, '两份都空算相同，不许抛');
});

test('P2-18 A6: 接线齐 —— 两段委托 / index 两行转发 / 面板一行读数', () => {
    assert.ok(ENGINE.indexOf('memoryCenterStruct(html, opts)') >= 0);
    assert.ok(ENGINE.indexOf('memoryCenterStructDiff(before, after)') >= 0);
    assert.ok(ENGINE.indexOf('结构快照判据不在场') >= 0, '判据缺席要具名，不许静默');
    assert.ok(ENGINE.indexOf('结构比对不在场') >= 0);
    assert.ok(INDEX.indexOf('memoryCenterStruct(html, opts)') >= 0);
    assert.ok(INDEX.indexOf('memoryCenterStructDiff(before, after)') >= 0);
    assert.ok(UI.indexOf('data-mc="struct"') >= 0);
    assert.ok(UI.indexOf('data-mc-struct-hash="') >= 0);
    assert.ok(UI.indexOf('data-mc-struct-total="') >= 0);
    assert.ok(UI.indexOf('data-mc-struct-same="') >= 0);
    assert.ok(UI.indexOf('plugin._mcStructLast') >= 0, '上一次的骨架要存在宿主上（内核不许存状态）');
    assert.ok(UI.indexOf("s.memoryCenterStruct(body, { withSkeleton: true })") >= 0,
        '面板必须把**这一次真渲染出来的** body 串递进去');
    assert.ok(UI.indexOf('结构变了：') >= 0, '变了要把「变了哪」写出来，不是只说「变了」');
});

test('P2-18 B1: 负控制 —— 根容器换标签，冻结快照必须翻红', () => {
    const html = C.sheetHtml(baseFace());
    const bent = html.replace('<div class="ls-mc-head">', '<section class="ls-mc-head">');
    assert.notEqual(bent, html, '破坏必须命中根容器');
    const f = C.structFace(bent, { withSkeleton: true });
    assert.notEqual(f.hash, FROZEN.panel, '少一层容器 / 换标签必须让快照变');
    const df = C.structDiff(C.structSkeleton(html), f.skeleton);
    assert.equal(df.same, false);
    /* 分叉点不必是第 0 个：渲染串前面还有 <style> 块，容器是它的下一个节点。
     *   要紧的是「分叉落在换掉的那一个节点上」，所以按内容点名，不按下标断言。 */
    assert.ok(df.at >= 0, '必须指出分叉在哪');
    assert.match(df.before, /^div\[class=ls-mc-head\]$/);
    assert.match(df.after, /^section\[class=ls-mc-head\]$/);
});

test('P2-18 B2: 负控制 —— 骨架口径丢掉 class，快照就抓不住换容器', () => {
    const broken = CENTER.replace(
        'const STRUCT_ATTR_NAME = /^(class|type|role|tabindex|aria-[a-z-]+|data-[a-z-]+)$/;',
        'const STRUCT_ATTR_NAME = /^(type|role|tabindex|aria-[a-z-]+|data-[a-z-]+)$/;');
    assert.notEqual(broken, CENTER, '破坏必须命中口径常量（且只此一处）');
    const cx = loadBroken(broken, 'memory-center.no-class.js');
    const h1 = '<div class="a"></div>';
    const h2 = '<div class="b"></div>';
    assert.notEqual(C.structFace(h1).hash, C.structFace(h2).hash, '真口径必须把 class 值冻进快照');
    assert.equal(cx.structFace(h1).hash, cx.structFace(h2).hash,
        '口径丢掉 class 后，class 怎么变都看不出来（用 class 选择器和样式全会静默失效）');
});

test('P2-18 B3: 负控制 —— 骨架把文案也算进去，改一句文案就误报结构回归', () => {
    const broken = CENTER.replace(
        'const STRUCT_VALUE_SKIP = /(label|text)/;',
        'const STRUCT_VALUE_SKIP = /__never__/;');
    assert.notEqual(broken, CENTER, '破坏必须命中跳过规则（且只此一处）');
    const cx = loadBroken(broken, 'memory-center.value-into-struct.js');
    const h1 = '<div aria-label="可编辑"></div>';
    const h2 = '<div aria-label="只读"></div>';
    assert.equal(C.structFace(h1).hash, C.structFace(h2).hash, '真口径：label 的值是文案，不入骨架');
    assert.notEqual(cx.structFace(h1).hash, cx.structFace(h2).hash,
        '去掉跳过规则后，改一句文案就会让结构快照红（那不是结构回归）');
});