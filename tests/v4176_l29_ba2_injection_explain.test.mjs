// tests/v4176_l29_ba2_injection_explain.test.mjs - L29-BA2 注入可解释性（六件成对）
// 1) 回执六类量原样来自 injection-receipt.deriveReceipt，不在这里重算；
// 2) 来源归因按 block.source 分组，读保留/丢弃/不可归因；
// 3) 裁剪原因逐块给出 fits-budget / over-budget / hard-truncated / unattributable；
// 4) 预算占用给载荷/预算/溢出/token 口径；
// 5) 缓存未提供判 absent，miss 判 ok(hit:false)，两者不同形；
// 6) 退休清单未提供判 absent，空清单判 empty，两者不同形；
// 页面四态（absent/empty/ok）与 pin 写动作真落盘、save=false 自证。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './_iife_load.mjs';

const read = (f) => fs.readFileSync(path.join(REPO, f), 'utf8');
function makeWin(files) {
    const win = {};
    for (const [file, globalName] of files) {
        const src = read(file);
        const mod = { exports: {} };
        const loader = new Function('globalThis', 'module', 'window',
            src + '\nreturn (typeof module !== \'undefined\' && module.exports) ? module.exports : window.' + globalName + ';');
        loader(win, mod, win);
        if (!win[globalName] && mod.exports && typeof mod.exports === 'object') win[globalName] = mod.exports;
        assert.ok(win[globalName], file + ' 必须挂上全局 ' + globalName);
    }
    return win;
}

const BASE = [
    ['player-page-kit.js', 'LonShaPlayerPageKit'],
    ['player-faces-store.js', 'LonShaPlayerFacesStore']
];
const FULL = BASE.concat([
    ['injection-receipt.js', 'LonShaInjectionReceipt'],
    ['injection-explain-page.js', 'LonShaInjectionExplain']
]);

function load(files) {
    const win = makeWin(files || FULL);
    return {
        win,
        kit: win.LonShaPlayerPageKit,
        store: win.LonShaPlayerFacesStore,
        explain: win.LonShaInjectionExplain
    };
}

/* 一份可测的裁剪快照：3 块，保留 0/1，丢 2；预算 8，载荷 10。 */
function snapshot(over) {
    const s = {
        blocks: [
            { text: 'alpha', source: 'persona', resident: true },
            { text: 'beta', source: 'recall' },
            { text: 'gamma', source: 'recall' }
        ],
        trace: { traceFrom: 'router', blockCount: 3, keptIdxInAll: [0, 1], trimmed: true },
        payloadText: 'alpha|beta',
        preTrimChars: 14,
        budget: 8,
        tokenBudget: 8,
        tokenSource: 'estimate',
        strategy: 'hard',
        cache: { hit: true, key: 'k1', reason: 'same-floor' },
        retired: [{ id: 'm1', reason: 'superseded' }]
    };
    return Object.assign(s, over || {});
}

function writablePlugin(extra) {
    const p = Object.assign({}, extra || {});
    p.storage = { save() { return true; } };
    p.getCurrentChatId = () => 'chat-1';
    p.collectExport = () => ({ ok: true });
    return p;
}

test('BA2-1 导出面与页面登记', () => {
    const { explain } = load();
    assert.equal(typeof explain.buildExplain, 'function');
    assert.ok(explain.PAGES && explain.PAGES.Q2 && explain.PAGES.Q2.id === 'Q2');
});

test('BA2-2 无快照判 empty（不是「没有注入」）', () => {
    const { explain } = load();
    const r = explain.buildExplain(null);
    assert.equal(r.face, 'empty');
    assert.equal(r.reason, 'no-snapshot');
    assert.match(r.text, /没量过不等于没有注入/);
});

test('BA2-3 回执内核缺席判 absent，不冒充 empty', () => {
    const { explain } = load(BASE.concat([['injection-explain-page.js', 'LonShaInjectionExplain']]));
    const r = explain.buildExplain(snapshot());
    assert.equal(r.face, 'absent');
    assert.equal(r.reason, 'receipt-kernel-absent');
    assert.match(r.text, /没进装载面/);
});

test('BA2-4 回执六类量来自 deriveReceipt', () => {
    const { explain } = load();
    const r = explain.buildExplain(snapshot());
    assert.equal(r.face, 'ok');
    const q = r.receipt.quantities;
    assert.equal(q.candidateChars, 14);
    assert.equal(q.payloadChars, 10);
    assert.equal(q.droppedBlockChars, 5);
    assert.equal(q.trimReductionChars, 4);
    assert.equal(q.budgetOverflowChars, 2);
    assert.equal(q.unknownChars, 0);
    assert.equal(r.sections.receipt.from, 'trace');
    assert.equal(r.sections.receipt.face, 'ok');
});

test('BA2-5 来源归因按 source 分组，读保留/丢弃', () => {
    const { explain } = load();
    const r = explain.buildExplain(snapshot());
    const rows = r.sections.source.rows;
    const persona = rows.find((x) => x.source === 'persona');
    const recall = rows.find((x) => x.source === 'recall');
    assert.ok(persona && recall);
    assert.equal(persona.kept, 1);
    assert.equal(recall.kept, 1);
    assert.equal(recall.dropped, 1);
    assert.equal(r.sections.source.face, 'ok');
});

test('BA2-6 裁剪原因逐块：fits-budget / over-budget', () => {
    const { explain } = load();
    const r = explain.buildExplain(snapshot());
    const rows = r.sections.trim.rows;
    assert.equal(rows.find((x) => x.index === 0).reason, 'fits-budget');
    assert.equal(rows.find((x) => x.index === 2).reason, 'over-budget');
    assert.equal(rows.find((x) => x.index === 2).state, 'dropped');
});

test('BA2-7 预算占用：载荷/预算/溢出/token 口径', () => {
    const { explain } = load();
    const r = explain.buildExplain(snapshot());
    assert.equal(r.sections.budget.face, 'ok');
    assert.equal(r.sections.budget.overBudget, true);
    const get = (k) => r.sections.budget.rows.find((x) => x.metric === k).value;
    assert.equal(get('payloadChars'), 10);
    assert.equal(get('budget'), 8);
    assert.equal(get('budgetOverflowChars'), 2);
    assert.equal(get('tokenSource'), 'estimate');
});

test('BA2-8 缓存：未提供判 absent，miss 判 ok(hit:false)', () => {
    const { explain } = load();
    const noKey = snapshot();
    delete noKey.cache;
    assert.equal(explain.buildExplain(noKey).sections.cache.face, 'absent');
    const miss = snapshot({ cache: { hit: false, key: 'k2', reason: 'changed' } });
    const r = explain.buildExplain(miss);
    assert.equal(r.sections.cache.face, 'ok');
    assert.equal(r.sections.cache.hit, false);
    const unknown = snapshot({ cache: { key: 'k3' } });
    assert.equal(explain.buildExplain(unknown).sections.cache.face, 'empty');
});

test('BA2-9 退休：未提供判 absent，空清单判 empty，有清单判 ok', () => {
    const { explain } = load();
    const noKey = snapshot();
    delete noKey.retired;
    assert.equal(explain.buildExplain(noKey).sections.retirement.face, 'absent');
    assert.equal(explain.buildExplain(snapshot({ retired: [] })).sections.retirement.face, 'empty');
    const r = explain.buildExplain(snapshot());
    assert.equal(r.sections.retirement.face, 'ok');
    assert.equal(r.sections.retirement.rows[0].id, 'm1');
});

test('BA2-10 回执不可用：逐块记 unattributable，不倒推', () => {
    const { explain } = load();
    const bad = snapshot({ trace: { traceFrom: 'inline', blockCount: 3, keptIdxInAll: [0, 1], trimmed: true } });
    const r = explain.buildExplain(bad);
    assert.equal(r.receipt.identity.from, 'unknown');
    assert.equal(r.sections.receipt.face, 'empty');
    assert.equal(r.sections.source.face, 'empty');
    const trimStates = r.sections.trim.rows.map((x) => x.reason);
    assert.ok(trimStates.every((x) => x === 'unattributable'));
    assert.equal(r.receipt.quantities.droppedBlockChars, null);
});

test('BA2-11 字符串块缺来源记 (unlabeled)', () => {
    const { explain } = load();
    const s = snapshot({ blocks: ['alpha', 'beta', 'gamma'], trace: { traceFrom: 'router', blockCount: 3, keptIdxInAll: [0, 1], trimmed: true } });
    const r = explain.buildExplain(s);
    assert.equal(r.sections.source.rows.length, 1);
    assert.equal(r.sections.source.rows[0].source, '(unlabeled)');
});

test('BA2-12 页面四态与 pin 写动作', async () => {
    const { explain, kit, store } = load();
    const page = explain.PAGES.Q2;
    assert.equal(page.read({ kit, plugin: null }).face, 'absent');
    const empty = writablePlugin({ engine: { injectionExplainSnapshot: null } });
    assert.equal(page.read({ kit, plugin: empty }).face, 'empty');
    const ok = writablePlugin({ engine: { injectionExplainSnapshot: snapshot() } });
    const model = page.read({ kit, plugin: ok });
    assert.equal(model.face, 'ok');
    assert.deepEqual(kit.judgeModel(model), []);
    assert.ok(Array.isArray(model.actions) && model.actions.length === 1);
    const res = await page.run(ok, 'pin');
    assert.equal(res.ok, true);
    assert.equal(res.persisted, true);
    assert.equal(store.read(ok, 'Q2').pinned.summary.blocks, 3);
    const bad = writablePlugin({ engine: { injectionExplainSnapshot: snapshot() } });
    bad.storage = { save() { return false; } };
    const failed = await page.run(bad, 'pin');
    assert.equal(failed.ok, false);
    assert.equal(failed.persisted, false);
    assert.equal(failed.reason, 'save-returned-false');
});

test('BA2-13 注册表接线：Q2 进页面清单且来源为 ie', () => {
    const win = makeWin(FULL.concat([['player-page-registry.js', 'LonShaPlayerPageRegistry']]));
    const reg = win.LonShaPlayerPageRegistry;
    assert.ok(reg.list().map((p) => p.id).includes('Q2'));
    assert.equal(reg.get('Q2').source, 'ie');
    assert.equal(reg.SOURCES.ie.file, 'injection-explain-page.js');
});