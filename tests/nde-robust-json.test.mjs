/* ============================================================
 * tests/nde-robust-json.test.mjs — NDE 对象 JSON 稳健解析（缝合）
 * ------------------------------------------------------------
 * 钉 nde-robust-json.js 的分工与纪律：
 * ① 只接受对象（数组交给 loose-json）；② 围栏/标签/前后废话都能取到首个对象；
 * ③ 五级尝试含尾逗号修复、截断闭合；④ 思维链与正文分离；⑤ 失败诊断带截断提示。
 * 与既有 loose-json（数组）/ model-response（网关形状）职责不同，不重复。
 * ============================================================ */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const M = require('../nde-robust-json.js');

test('J1 裸对象 / 围栏 / 前后废话都能取到首个对象', () => {
    assert.deepEqual(M.parseRobustJson('{"a":1}'), { a: 1 });
    assert.deepEqual(M.parseRobustJson('```json\n{"b":2}\n```'), { b: 2 });
    assert.deepEqual(M.parseRobustJson('好的，结果是 {"c":3} 希望有帮助'), { c: 3 });
    assert.deepEqual(M.parseRobustJson('前缀{"d":4,"e":[1,2]}后缀'), { d: 4, e: [1, 2] });
});

test('J2 nde_json / snowflake_json 标签内容优先', () => {
    assert.deepEqual(M.parseRobustJson('<nde_json>{"t":1}</nde_json>{"t":2}'), { t: 1 });
    assert.deepEqual(M.parseRobustJson('<snowflake_json>{"s":9}</snowflake_json>'), { s: 9 });
});

test('J3 只接受对象，数组与非对象返回 null', () => {
    assert.equal(M.parseRobustJson('[1,2,3]'), null);
    assert.equal(M.parseRobustJson('null'), null);
    assert.equal(M.parseRobustJson('42'), null);
    assert.equal(M.parseRobustJson(''), null);
    assert.equal(M.parseRobustJson(null), null);
});

test('J4 尾逗号修复', () => {
    assert.deepEqual(M.parseRobustJson('{"a":1,}'), { a: 1 });
    assert.deepEqual(M.parseRobustJson('{"a":[1,2,]}'), { a: [1, 2] });
});

test('J5 截断闭合：缺右括号时补闭合，能救回完整字段', () => {
    assert.deepEqual(M.parseRobustJson('{"a":1,"b":'), { a: 1 });
    assert.deepEqual(M.parseRobustJson('{"a":{"b":2'), { a: { b: 2 } });
});

test('J6 closeTruncatedJson 不劈嵌套结构', () => {
    const closed = M.closeTruncatedJson('{"a":[1,2');
    assert.deepEqual(JSON.parse(closed), { a: [1, 2] });
});

test('J7 extractBalancedJson 按深度配对，不被字符串内的括号骗', () => {
    assert.equal(M.extractBalancedJson('x{"a":"}"}y', 1), '{"a":"}"}');
    assert.equal(M.extractBalancedJson('x{"a":{"b":1}}y', 1), '{"a":{"b":1}}');
});

test('J8 splitThinkingAndBody 把 think 块归 thinking', () => {
    const r = M.splitThinkingAndBody('<think>思考过程</think>\n正文正文');
    assert.equal(r.thinking, '思考过程');
    assert.equal(r.cleanText, '正文正文');
    const r2 = M.splitThinkingAndBody('正文', '显式理由');
    assert.equal(r2.thinking, '显式理由');
    assert.equal(r2.cleanText, '正文');
});

test('J9 diagnoseJsonFailure 带截断提示与末尾片段', () => {
    const d = M.diagnoseJsonFailure('{"a":1', 'length');
    assert.ok(d.includes('max_tokens'));
    assert.ok(d.includes('finish_reason=length'));
    assert.ok(d.includes('末尾片段'));
    const d2 = M.diagnoseJsonFailure('{"a":1', 'stop');
    assert.ok(!d2.includes('max_tokens'));
});

test('J10 repairJsonText 转义内嵌引号（开关两态）', () => {
    const raw = '{"text":"他说"你好""}';
    const escaped = M.repairJsonText(raw, true);
    assert.deepEqual(JSON.parse(escaped), { text: '他说"你好"' });
});

test('J11 纯函数：不改入参（字符串不可变，内部不抛）', () => {
    const s = '{"a":1}';
    assert.deepEqual(M.parseRobustJson(s), { a: 1 });
    assert.equal(s, '{"a":1}');
    assert.equal(M.parseRobustJson('{坏掉的'), null);
});