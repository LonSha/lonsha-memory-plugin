/* ============================================================
 * tests/nde-worldbook-lore.test.mjs — NDE 世界书词条精选（缝合）
 * ------------------------------------------------------------
 * 钉 nde-worldbook-lore.js 的五条承重纪律：
 * ① 关闭词条不进；② 噪声标题/ACU 内容/纯标签残片丢弃；
 * ③ constant 恒命中、其余按 keys 子串命中；④ 去重且 constant 排前；
 * ⑤ 预算截断（余量>180 截尾加省略号，否则整条丢弃）。
 * ============================================================ */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const M = require('../nde-worldbook-lore.js');

function entry(name, content, opts) {
    return Object.assign({ name, content, keys: [] }, opts || {});
}

test('W1 关闭词条一律不进（enabled=false / disable=true）', () => {
    const entries = [
        entry('关掉的A', '不该出现', { enabled: false, keys: ['龙'] }),
        entry('关掉的B', '不该出现', { disable: true, keys: ['龙'] }),
        entry('正常的', '龙族设定', { keys: ['龙'] })
    ];
    const r = M.selectActiveWorldbookLore(entries, '这里有龙', 48000);
    assert.deepEqual(r.keys, ['正常的']);
});

test('W2 噪声标题与 ACU 内容与纯标签残片整条丢弃', () => {
    const entries = [
        entry('[mvu_update]', '变量内容', { keys: ['龙'] }),
        entry('TavernDB-ACU-角色表', '无关', { keys: ['龙'] }),
        entry('ACU导出', 'TavernDB-ACU-某内容', { keys: ['龙'] }),
        entry('残片', '<wrap>', { keys: ['龙'] }),
        entry('干净词条', '龙族设定', { keys: ['龙'] })
    ];
    const r = M.selectActiveWorldbookLore(entries, '这里有龙', 48000);
    assert.deepEqual(r.keys, ['干净词条']);
});

test('W3 constant 恒命中且排在非 constant 前', () => {
    const entries = [
        entry('普通命中', '龙族设定', { keys: ['龙'] }),
        entry('恒定规则', '世界底层规则', { constant: true })
    ];
    const r = M.selectActiveWorldbookLore(entries, '这里讲的是龙族历史', 48000);
    assert.deepEqual(r.keys, ['恒定规则', '普通命中']);
});

test('W4 同标题同内容只出一次（FNV1a 去重）', () => {
    const entries = [
        entry('同一条', '相同内容', { keys: ['龙'] }),
        entry('同一条', '相同内容', { keys: ['龙'] }),
        entry('另一条', '不同内容', { keys: ['龙'] })
    ];
    const r = M.selectActiveWorldbookLore(entries, '龙', 48000);
    assert.deepEqual(r.keys, ['同一条', '另一条']);
});

test('W5 hashSimple 确定且区分不同内容', () => {
    assert.equal(M.hashSimple('abc'), M.hashSimple('abc'));
    assert.notEqual(M.hashSimple('abc'), M.hashSimple('abd'));
});

test('W6 预算截断：余量>180 截尾加省略号', () => {
    const entries = [entry('长词条', '龙'.repeat(500), { keys: ['龙'] })];
    const r = M.selectActiveWorldbookLore(entries, '龙', 300);
    assert.ok(r.text.endsWith('…'));
    assert.deepEqual(r.keys, ['长词条']);
});

test('W7 预算余量<=180 时整条丢弃并停', () => {
    const entries = [entry('长词条', '龙'.repeat(500), { keys: ['龙'] })];
    const r = M.selectActiveWorldbookLore(entries, '龙', 100);
    assert.equal(r.text, '');
    assert.deepEqual(r.keys, []);
});

test('W8 空输入与无命中都返回空', () => {
    assert.deepEqual(M.selectActiveWorldbookLore([], '龙', 48000), { text: '', keys: [] });
    assert.deepEqual(M.selectActiveWorldbookLore([entry('无关', '设定', { keys: ['凤'] })], '龙', 48000), { text: '', keys: [] });
});

test('W9 纯函数：不改入参 entries', () => {
    const entries = [entry('词条', '龙族设定', { keys: ['龙'] })];
    const before = JSON.stringify(entries);
    M.selectActiveWorldbookLore(entries, '龙', 48000);
    assert.equal(JSON.stringify(entries), before);
});