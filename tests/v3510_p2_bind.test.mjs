/* P2-17「面板自证」：data-view 与绑定表双向核对。
 *
 * 修前实测：`data-view` 只是**声明**（我现在处在哪个视图 / 这张卡点了会去哪个视图），
 *   声明与接线是两份东西 —— 卡上写 data-view="povs" 而分派里没有 povs 分支，
 *   玩家点了什么也不发生，控制台一声不响。这种洞没有任何机制会发现。
 *
 * 本档钉两个方向（双向才是自证，单向只是自我表扬）：
 *   · unbound（卡有、表无）：界面说了却没人接 —— 红，等于假按钮；
 *   · unwired（表有、卡无）：有接线却没有入口 —— 只作读数（入口可以是程序调用，
 *     `plugin.showBrowser('memorycenter')` 就不是靠卡片进来的）；
 *   · duplicate（同一串里同值多次）：只作读数。
 *   外加一条：视图词表 VIEW_STATES 与呈现表 STATE_TONES 必须双向一一对应
 *   （词表里有态却没档 = 界面上同色同形；有档却不在词表 = 永远到不了的档）。
 *
 * 真读数（本项结论）：settings-ui 真源里 29 个 data-view 卡片对 29 个
 *   `viewType === '...'` 分支，双向完全对齐，没有假按钮。从此这条数由判据看着。
 *
 * 诚实边界：
 *   · 判据只看「名字对不对得上」，不看分支体里画得对不对（那要靠渲染回归）；
 *   · 面板运行期拿不到分支表，所以面板上只印「本串声明的态是否落在词表内」这一半，
 *     另一半（卡对分支）在 tests 里对真源做静态双向核对；
 *   · 用正则抓 data-view 与 viewType === '...' 是**文本层**判据：拼接出来、运行时才算出的
 *     视图名抓不到（本仓目前没有这种写法，但这是判据的边界）。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const read = (name) => fs.readFileSync(path.join(ROOT, name), 'utf8');
const require_ = createRequire(import.meta.url);
const CENTER = read('memory-center.js');
const ENGINE = read('engine-evidence-center.js');
const INDEX = read('index.js');
const UI = read('settings-page-overview.js') + '\n' + read('settings-page-memory.js') + '\n' + read('settings-page-settings.js') + '\n' + read('settings-ui.js'); /* [O17] */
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

/** 真源里的两份表：卡片上的 data-view 与分派里的 `viewType === '...'`。 */
const cardsOf = (src) => Array.from(new Set((src.match(/data-view="([a-z0-9-]+)"/g) || []).map((x) => x.slice(11, -1))));
const branchesOf = (src) => Array.from(new Set((src.match(/viewType === '([a-z0-9-]+)'/g) || []).map((x) => x.slice(14, -1))));

test('P2-17 A1: 双向判据本身 —— 卡有表无即红，表有卡无只作读数', () => {
    const ok = C.bindFace(['povs', 'timeline'], ['povs', 'timeline']);
    assert.equal(ok.kind, 'memory-center-bind');
    assert.equal(ok.ok, true);
    assert.deepEqual(ok.unbound, []);
    assert.deepEqual(ok.unwired, []);
    assert.match(ok.note, /全部有接线/);
    assert.equal(ok.writesNothing, true, '纯判据不许写东西');

    const dead = C.bindFace(['povs', 'nohandler'], ['povs']);
    assert.equal(dead.ok, false, '假按钮必须红');
    assert.equal(dead.reason, 'unbound-views');
    assert.deepEqual(dead.unbound, ['nohandler']);
    assert.match(dead.note, /点了不会有任何反应/);
    assert.match(dead.note, /nohandler/);

    const wired = C.bindFace(['povs'], ['povs', 'memorycenter'], { label: '统计卡' });
    assert.equal(wired.ok, true, '表里有卡没有的入口不算错（可能是程序调用）');
    assert.deepEqual(wired.unwired, ['memorycenter']);
    assert.match(wired.note, /程序调用/);

    const dup = C.bindFace(['povs', 'povs', 'timeline'], ['povs', 'timeline']);
    assert.equal(dup.ok, true, '同值重复只作读数');
    assert.deepEqual(dup.duplicate, ['povs']);
    assert.equal(dup.total, 2, '去重后只算两个入口');
});

test('P2-17 A2: 没有声明就是判不了 —— 空串不许当通过', () => {
    for (const bad of [[], null, undefined, 'povs', {}, [''], [null, '']]) {
        const f = C.bindFace(bad, ['povs'], { label: '空串' });
        assert.equal(f.ok, false, '没有入口声明一律判不了：' + JSON.stringify(bad));
        assert.equal(f.reason, 'no-cards');
        assert.match(f.note, /别当成通过/);
    }
});

test('P2-17 A3: 视图词表与呈现表双向一一对应（没有到不了的态）', () => {
    const f = C.viewsAligned();
    assert.equal(f.kind, 'memory-center-views-aligned');
    assert.equal(f.views, C.VIEW_STATES.length);
    assert.equal(f.tones, Object.keys(C.STATE_TONES).length);
    assert.deepEqual(f.unstyled, []);
    assert.deepEqual(f.orphan, []);
    assert.equal(f.ok, true);
    assert.match(f.note, /一一对应/);
    assert.deepEqual(Object.keys(C.STATE_TONES).sort(), C.VIEW_STATES.slice().sort(),
        '两份表必须逐态对齐（顺序可以不同，集合必须相同）');
});

test('P2-17 A4: 真渲染串里声明的态都落在词表内（六态逐个渲染）', () => {
    for (const view of C.VIEW_STATES) {
        const face = Object.assign({}, C.step(deps, C.blankState(), 'navigate', { to: 'list' }, ctx), { view: view });
        const html = C.sheetHtml(face);
        const declared = Array.from(new Set((html.match(/data-view="([a-z0-9-]+)"/g) || []).map((x) => x.slice(11, -1))));
        assert.deepEqual(declared, [view], '渲染串必须只声明自己这一态：' + view);
        const f = C.bindFace(declared, null, { label: '记忆控制中心视图' });
        assert.equal(f.ok, true, view + ' 的声明必须落在词表内');
        assert.deepEqual(f.unbound, []);
    }
});

test('P2-17 A5: 面板真源双向对齐（29 卡对 29 分支）—— 这就是本项要看的数', () => {
    const cards = cardsOf(UI);
    const branches = branchesOf(UI);
    assert.ok(cards.length >= 20, '统计卡不该只有几个（实 ' + cards.length + '）');
    const f = C.bindFace(cards, branches, { label: '统计卡入口' });
    assert.deepEqual(f.unbound, [], '每个卡都必须有分派分支（缺了就是点了没反应的假按钮）');
    assert.deepEqual(f.unwired, [], '每个分支都该有卡片入口（本仓现状是齐的）');
    assert.equal(f.ok, true);
    assert.equal(f.total, branches.length, '卡与分支数量一致');
    /* 记忆控制中心的入口是程序调用而非卡片，它在分支表里、不在卡表里也不会被判错。 */
    assert.ok(branches.indexOf('memorycenter') >= 0);
});

test('P2-17 A6: 接线齐 —— 两段委托 / 面板两行读数 / 缺席具名 / 回退不误判', () => {
    assert.ok(ENGINE.indexOf('memoryCenterBind(cards, table, opts)') >= 0);
    assert.ok(ENGINE.indexOf('memoryCenterViewsAligned()') >= 0);
    assert.ok(ENGINE.indexOf('自证判据不在场') >= 0, '判据缺席要具名');
    assert.ok(INDEX.indexOf('memoryCenterBind(cards, table, opts)') >= 0);
    assert.ok(INDEX.indexOf('memoryCenterViewsAligned()') >= 0);
    assert.ok(UI.indexOf("s.memoryCenterBind([String(_fc.view || 'panel')], null") >= 0,
        '面板必须把**真渲染出来的**那个 view 递给内核；回退值要在词表内');
    assert.ok(UI.indexOf('data-mc="bind"') >= 0);
    assert.ok(UI.indexOf('data-mc-bind-ok="') >= 0);
    assert.ok(UI.indexOf('data-mc-bind-unbound="') >= 0);
    assert.ok(UI.indexOf('data-mc="views-aligned"') >= 0);
    assert.ok(UI.indexOf('data-mc-views-ok="') >= 0);
    assert.equal(UI.indexOf('memoryCenterBind([String(_fc.view || \'list\')'), -1,
        "'list' 不在六态词表里，自证判据的回退值必须在词表内");
});

test('P2-17 B1: 负控制 —— 删掉一个呈现档，A3 必须翻红', () => {
    const broken = CENTER.replace("        unknown: { tone: 'unknown', icon: 'help-circle'", "        unknownx: { tone: 'unknown', icon: 'help-circle'");
    assert.notEqual(broken, CENTER, '破坏必须命中 unknown 档');
    const cx = loadBroken(broken, 'memory-center.broken-tone-key.js');
    const f = cx.viewsAligned();
    assert.equal(f.ok, false);
    assert.equal(f.reason, 'unstyled-views');
    assert.ok(f.unstyled.indexOf('unknown') >= 0, 'unknown 态失去呈现档必须被点名');
    assert.ok(f.orphan.indexOf('unknownx') >= 0, '多出来的档是「永远到不了」，也要点名');
});

test('P2-17 B2: 负控制 —— 把一张卡的 data-view 改成没人接的值，A5 必须翻红', () => {
    const broken = UI.replace('data-view="povs"', 'data-view="povz"');
    assert.notEqual(broken, UI, '破坏必须命中 povs 卡');
    const f = C.bindFace(cardsOf(broken), branchesOf(broken), { label: '统计卡入口' });
    assert.equal(f.ok, false, '假按钮必须被抓住');
    assert.deepEqual(f.unbound, ['povz']);
    assert.match(f.note, /povz/);
});

test('P2-17 B3: 负控制 —— 删掉一个分派分支，A5 从另一端翻红', () => {
    /* 挑一个**只出现一次**的分支（povs 在本函数里出现两次，删一处剩下那处仍会命中）。 */
    const broken = UI.replace("if (viewType === 'timeline')", "if (false)");
    assert.notEqual(broken, UI, '破坏必须命中 timeline 分支');
    const f = C.bindFace(cardsOf(broken), branchesOf(broken), { label: '统计卡入口' });
    assert.equal(f.ok, false);
    assert.deepEqual(f.unbound, ['timeline'], '卡还在、分支没了 = 死按钮');
});