// tests/v4160_l27_o1_recall_console.test.mjs — L27-O1 召回台判据
// 计划原文要「四路来源 + 权重滑杆」；实测只有三路、没有权重（详见 recall-console.js 头注）。
// 本组钉的是：三路名与内核逐字对齐、四态不同形、开关真进 routes、关掉那路真的不再贡献。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { loadIife, REPO } from './_iife_load.mjs';

const SRC = path.join(REPO, 'recall-console.js');
const read = (p) => fs.readFileSync(p, 'utf8');

let C;
let K;
test('O1-P0. 装载召回台与召回内核（同一份源码，不为测试另写实现）', () => {
    C = loadIife('recall-console.js', 'LonShaRecallConsole');
    K = loadIife('recall-kernel-v3.js', 'LonShaRecallKernel');
    assert.equal(typeof C.open, 'function');
    assert.equal(typeof K.recall, 'function');
});

test('O1-P1. 三路名与内核 ROUTES 逐字对齐（防漂移）', () => {
    const kernelSrc = read(path.join(REPO, 'recall-kernel-v3.js'));
    const m = kernelSrc.match(/var ROUTES = Object\.freeze\(\[([^\]]+)\]\)/);
    assert.ok(m, '内核 ROUTES 定义没找到（改名就红）');
    const kernelRoutes = m[1].split(',').map((s) => s.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean);
    assert.deepEqual(C.ROUTE_ORDER.slice(), kernelRoutes,
        '页面里的路线名必须就是内核那三条：' + kernelRoutes.join(','));
});

test('O1-P2. routesOf 只认 ===false（0 / 空串 / null 都算开）', () => {
    assert.deepEqual(C.routesOf(null), { bm25: true, ngram: true, vector: true });
    assert.deepEqual(C.routesOf({ bm25: false }), { bm25: false, ngram: true, vector: true });
    for (const v of [0, '', null, undefined, 1, 'no']) {
        assert.equal(C.routesOf({ bm25: v }).bm25, true, '脏值不许当成「关」：' + String(v));
    }
    assert.equal(C.routesOf({ mystery: false }).mystery, undefined, '未知路线不许进结果');
});

test('O1-P3. toggleRoute 返回新对象、不改入参、未知路线不炸', () => {
    const a = C.routesOf({});
    const b = C.toggleRoute(a, 'ngram');
    assert.equal(b.ngram, false);
    assert.equal(a.ngram, true, '入参不许被改');
    assert.notEqual(a, b);
    const same = C.toggleRoute(a, 'nope');
    assert.deepEqual(same, a, '未知路线原样返回');
});

test('O1-P4. 关掉几路要说人话；三路全关必须自证「一定 0 条」而不是「库里没有」', () => {
    assert.equal(C.offNoteOf({}), '');
    const one = C.offNoteOf({ bm25: false });
    assert.ok(/已关掉 1 路/.test(one), one);
    const all = C.offNoteOf({ bm25: false, ngram: false, vector: false });
    assert.ok(/三路全关/.test(all) && /一定 0 条/.test(all), all);
    assert.ok(/不是「库里没有」/.test(all), '全关与空库必须分开：' + all);
});

test('O1-P5. ledger 四态不同形：disabled 不印数字，empty 不说「关掉」', () => {
    const dis = C.ledgerLineOf('bm25', { face: 'disabled', in: 0, merged: 0, skipped: 0 });
    assert.ok(/你关掉了这一路/.test(dis), dis);
    assert.ok(dis.indexOf('进 ') < 0, 'disabled 不该印「进 N 条」：' + dis);
    const emp = C.ledgerLineOf('bm25', { face: 'empty', in: 120, merged: 0, skipped: 120 });
    assert.ok(/没捞到/.test(emp) && /不是关掉/.test(emp), emp);
    const abs = C.ledgerLineOf('vector', { face: 'absent', reason: 'host-provides-no-embedding' });
    assert.ok(/缺前提/.test(abs) && /host-provides-no-embedding/.test(abs), abs);
    const unk = C.ledgerLineOf('bm25', { face: 'brand-new' });
    assert.ok(/认不出的路线态/.test(unk), '认不出的态不许冒充命中：' + unk);
});

test('O1-P6. 每条命中必须写出「来源」；没来源要说没取到', () => {
    const l = C.resultLineOf({ id: 'n1', score: 0.5, routes: ['bm25', 'ngram'], why: { field: 'text', terms: ['alpha'] } });
    assert.ok(/来源：词路/.test(l) && /n-gram/.test(l), l);
    assert.ok(/命中词 alpha/.test(l), l);
    const noR = C.resultLineOf({ id: 'n2', score: 0.1, routes: [], why: {} });
    assert.ok(/来源没取到/.test(noR), noR);
});

test('O1-P7. 试召回四态：没内核 / 没条目 / 没输入 都不许伪装成「0 条命中」', () => {
    const noK = C.trialOf(null, { docs: [{ id: 'a' }], query: 'x' });
    assert.equal(noK.state, 'no-kernel');
    assert.ok(/不是「没有命中」/.test(noK.text), noK.text);
    const noD = C.trialOf(K, { docs: [], query: 'x' });
    assert.equal(noD.state, 'no-docs');
    assert.ok(/不是「没命中」/.test(noD.text), noD.text);
    const noQ = C.trialOf(K, { docs: [{ id: 'a' }], query: '   ' });
    assert.equal(noQ.state, 'no-query');
});

test('O1-P8. 真跑内核：全开时词路命中，且某条命中来源里真有 bm25', () => {
    const docs = [
        { id: 'n1', fields: { text: 'alpha beta' } },
        { id: 'n2', fields: { text: 'gamma delta' } },
        { id: 'n3', fields: { text: 'alpha gamma' } }
    ];
    const t = C.trialOf(K, { docs: docs, query: 'alpha', routes: C.routesOf({}) });
    assert.equal(t.ok, true, t.text || '');
    assert.equal(t.res.routes.bm25.face, 'hit', '全开时词路必须 hit');
    assert.ok(t.res.results.some((r) => r.routes.indexOf('bm25') >= 0), '至少要有一条命中写着 bm25');
});

test('O1-P9. 关掉词路后：ledger 说 disabled，且没有任何一条命中的来源里还有 bm25', () => {
    const docs = [
        { id: 'n1', fields: { text: 'alpha beta' } },
        { id: 'n2', fields: { text: 'gamma delta' } },
        { id: 'n3', fields: { text: 'alpha gamma' } }
    ];
    const t = C.trialOf(K, { docs: docs, query: 'alpha', routes: C.routesOf({ bm25: false }) });
    assert.equal(t.ok, true);
    assert.equal(t.res.routes.bm25.face, 'disabled', '关掉的那一路必须是 disabled 而不是 empty');
    for (const r of t.res.results) {
        assert.ok(r.routes.indexOf('bm25') < 0, '关掉词路后还有条目写着 bm25：' + JSON.stringify(r.routes));
    }
});

test('O1-P10. docsOf：无 id 的节点被丢掉，文本取自 fields.text 口径', () => {
    const docs = C.docsOf([
        { id: 'a', text: 'hello' },
        { text: 'no id' },
        null,
        { nodeId: 'b', content: 'world' }
    ]);
    assert.deepEqual(docs.map((d) => d.id), ['a', 'b']);
    assert.equal(docs[0].fields.text, 'hello');
    assert.equal(docs[1].fields.text, 'world');
});

test('O1-P11. 负控制：把内核 ROUTES 加一路，对齐判据必红', () => {
    const kernelSrc = read(path.join(REPO, 'recall-kernel-v3.js'));
    const broken = kernelSrc.replace(
        "var ROUTES = Object.freeze(['bm25', 'ngram', 'vector']);",
        "var ROUTES = Object.freeze(['bm25', 'ngram', 'vector', 'temporal']);"
    );
    assert.notEqual(broken, kernelSrc, '破坏锚必须命中一次（内核 ROUTES 被改过就说明这条负控要更新）');
    const m = broken.match(/var ROUTES = Object\.freeze\(\[([^\]]+)\]\)/);
    const kernelRoutes = m[1].split(',').map((s) => s.trim().replace(/^['"]|['"]$/g, '')).filter(Boolean);
    assert.notDeepEqual(C.ROUTE_ORDER.slice(), kernelRoutes, '内核多一路时，页面三路必须被判为漂移');
});

test('O1-P12. 不装假滑杆：源码里不许出现 range 输入或权重写入', () => {
    const src = read(SRC);
    assert.ok(src.indexOf("type=\"range\"") < 0, '没有权重就不要做滑杆（假功能）');
    /* 头注里必须解释「为什么没有滑杆」，所以只查**代码面**有没有接线：
       注释允许点名 sparseWeight/denseWeight，代码里出现才算真接了零消费的权重。 */
    const code = src
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/(^|\n)\s*\/\/[^\n]*/g, '$1');
    assert.ok(!/sparseWeight|denseWeight/.test(code), '不许把零消费的权重当开关接线');
    assert.ok(/没有权重滑杆/.test(src), '页面上必须明确写出「没有权重滑杆」');
});