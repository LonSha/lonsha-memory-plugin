/* ============================================================
 * tests/nde-game-prose.test.mjs — NDE 正文抽取（缝合）
 * ------------------------------------------------------------
 * 钉 nde-game-prose.js 的四条承重纪律：
 * ① game/自定义 prose 标签优先；② 块级成对正则剥标签、不误删含 table 的 div；
 * ③ 摘要首尾保底（head/tail，中段省略）；④ 历史摘要保锚+保尾。
 * 另钉纯函数性与字段口径。
 * ============================================================ */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const M = require('../nde-game-prose.js');

test('P1 game 标签优先，命中即返回其内容', () => {
    const raw = '<think>废话</think><game>这是正文。<status>HP10</status></game>';
    assert.equal(M.extractGameProse(raw), '这是正文。<status>HP10</status>');
});

test('P2 自定义 prose 标签也能命中', () => {
    assert.equal(M.extractGameProse('<narration>自定义正文</narration>', { proseTags: ['narration'] }), '自定义正文');
});

test('P3 无 game 标签时剥掉 think/status/options 等状态块', () => {
    const raw = '开场白。\n<think>思考</think>\n<status>HP 10</status>\n正文主体。\n<options>1.走</options>';
    const out = M.extractGameProse(raw);
    assert.ok(out.includes('正文主体'));
    assert.ok(!out.includes('思考'));
    assert.ok(!out.includes('HP 10'));
    assert.ok(!out.includes('1.走'));
});

test('P4 含 table 的状态 div 被剥，普通 div 内容保留', () => {
    const statusDiv = '前文<div style="x"><table><tr><td>表格</td></tr></table></div>后文';
    assert.ok(!M.extractGameProse(statusDiv).includes('表格'), '含 table 的 div 是状态栏，应被剥离');
    const plainDiv = '前文<div>普通文本</div>后文';
    assert.ok(M.extractGameProse(plainDiv).includes('普通文本'), '普通 div 的文字必须保留');
});

test('P5 escapeRegexLiteral 与 parseTagList', () => {
    assert.equal(M.escapeRegexLiteral('a.b[c]'), 'a\\.b\\[c\\]');
    assert.deepEqual(M.parseTagList(' think, <status>；game|audit '), ['think', 'status', 'game', 'audit']);
    assert.deepEqual(M.parseTagList(''), []);
});

test('P6 buildProseFallbackExcerpt 短文本原样、长文本首尾保底', () => {
    assert.equal(M.buildProseFallbackExcerpt('短文本', 1100), '短文本');
    const long = 'A'.repeat(400) + '中间中段' + 'B'.repeat(600);
    const ex = M.buildProseFallbackExcerpt(long, 100);
    assert.ok(ex.startsWith('A'));
    assert.ok(ex.includes('…[中段省略]…'));
    assert.ok(ex.includes('B'));
});

test('P7 extractSummaryFromMessage 只取 summary 标签内容', () => {
    assert.equal(M.extractSummaryFromMessage('<summary>本章提要</summary>'), '本章提要');
    assert.equal(M.extractSummaryFromMessage('没有摘要标签'), '');
});

test('P8 extractHistoricalSummaries 保开局锚+保尾，中段可丢', () => {
    const chat = [
        { mes: '开局正文<summary>开局锚点</summary>', is_user: false },
        { mes: '<summary>摘要一</summary>', is_user: false },
        { mes: '用户发言', is_user: true },
        { mes: '<summary>摘要二</summary>', is_user: false },
        { mes: '<summary>摘要三</summary>', is_user: false }
    ];
    const all = M.extractHistoricalSummaries(chat, 5, 100000, {});
    assert.ok(all.length >= 3);
    assert.equal(all[0].floor, 0, '第一条必须是开局锚');
    assert.equal(all[all.length - 1].floor, 4, '末条必须是最近楼层');
    assert.ok(!all.some((x) => x.floor === 2), '用户楼层不该进摘要');
    const tight = M.extractHistoricalSummaries(chat, 5, 20, {});
    assert.ok(tight.length >= 1);
    assert.equal(tight[0].floor, 0, '预算再紧也保开局锚');
});

test('P9 纯函数：不改入参数组', () => {
    const chat = [{ mes: '<summary>x</summary>', is_user: false }];
    const before = JSON.stringify(chat);
    M.extractHistoricalSummaries(chat, 1, 1000, {});
    assert.equal(JSON.stringify(chat), before);
});