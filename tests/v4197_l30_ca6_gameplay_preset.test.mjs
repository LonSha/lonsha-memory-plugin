// tests/v4197_l30_ca6_gameplay_preset.test.mjs - L30-CA6 玩法预设（六件成对）
// 1) 预设清单；2) 标签读数（声明不是证明）；3) 值反推与五态判定；
// 4) 预览（未知档不回落）；5) 真写 + 写后重算 + 冲突；6) 凭据零污染与落盘。
// 纪律：一律走 gameplay-preset.js；页面不碰配置结构（三条口由宿主注入）；
//       标签只记录上次应用，**不是**当前档 —— 冲突必须报 label-stale。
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
function load(withKernel = true) {
    const files = [
        ['player-page-kit.js', 'LonShaPlayerPageKit'],
        ['player-faces-store.js', 'LonShaPlayerFacesStore']
    ];
    if (withKernel) files.push(['gameplay-preset.js', 'LonShaGameplayPreset']);
    files.push(['gameplay-preset-page.js', 'LonShaGameplayPresetPage']);
    return makeWin(files);
}
/* 假配置：读 / 写一键 / 落盘三条口由测试注入（页面自己绝不碰 plugin.settings）。 */
function cfgOf(initial) {
    let cur = Object.assign({}, initial);
    const writes = [];
    return {
        writes,
        saved: 0,
        read() { return cur; },
        write(k, v) { writes.push({ k, v }); cur[k] = v; },
        save() { this.saved += 1; }
    };
}
function valuesOf(win, id) {
    const hit = win.LonShaGameplayPreset.list().filter((x) => x.id === id)[0];
    assert.ok(hit, '内核必须提供预设 ' + id);
    return Object.assign({}, hit.values);
}
const LABEL = 'gameplayPreset';

/* ---------------- A 预设清单 ---------------- */
test('A1: 四档都在，且每档自带「会一起改哪几个键」', () => {
    const win = load();
    const v = win.LonShaGameplayPresetPage.buildView({ plugin: {}, config: cfgOf({}) });
    assert.equal(v.face, 'ok');
    assert.equal(v.sections.catalog.rows.length, 4);
    assert.equal(v.summary.count, '4');
    v.sections.catalog.rows.forEach((r) => {
        assert.ok(r.keys.length > 0, r.id + ' 必须列出键');
        assert.match(r.why, /\S/, r.id + ' 必须带「为什么这样取值」');
    });
});
test('A2: 内核不在装载面 -> absent（不是「一档都没有」）', () => {
    const win = load(false);
    const v = win.LonShaGameplayPresetPage.buildView({ plugin: {}, config: cfgOf({}) });
    assert.equal(v.face, 'absent');
    assert.match(v.text, /内核不在装载面/);
});
test('A3: 宿主没交配置口 -> 标签与值核对都 absent 并点名，清单仍要能看', () => {
    const win = load();
    const v = win.LonShaGameplayPresetPage.buildView({ plugin: {} });
    assert.equal(v.face, 'ok');
    assert.equal(v.sections.label.state, 'absent');
    assert.equal(v.sections.label.why, 'config-not-supplied');
    assert.equal(v.sections.fit.state, 'absent');
    assert.equal(v.sections.fit.why, 'config-not-supplied');
    assert.equal(v.sections.catalog.state, 'ok');
    assert.equal(v.summary.verdict, 'unknown');
});
test('A4: 内核列档抛错 -> error（不是静默空表）', () => {
    const win = load();
    const real = win.LonShaGameplayPreset;
    win.LonShaGameplayPreset = {
        LABEL_KEY: LABEL,
        list() { throw new Error('表被写坏'); },
        plan() { return { ok: true, id: 'x', changes: [], noop: [], unknownKeys: [] }; },
        normalizeId() { return null; }
    };
    try {
        const v = win.LonShaGameplayPresetPage.buildView({ plugin: {}, config: cfgOf({}) });
        assert.equal(v.face, 'error');
        assert.match(v.text, /表被写坏/);
    } finally { win.LonShaGameplayPreset = real; }
});

/* ---------------- B 标签读数 ---------------- */
test('B1: 标签与值一致 -> consistent', () => {
    const win = load();
    const id = win.LonShaGameplayPreset.list()[0].id;
    const cur = Object.assign({}, valuesOf(win, id)); cur[LABEL] = id;
    const v = win.LonShaGameplayPresetPage.buildView({ plugin: {}, config: cfgOf(cur) });
    assert.equal(v.summary.verdict, 'consistent');
    assert.equal(v.summary.label, id);
    assert.equal(v.summary.matches, id);
    assert.match(v.sections.label.text, /不是\*\*当前档的证明/);
});
test('B2: 标签是空的 -> label empty + 判定 custom（不是「没有这一档」）', () => {
    const win = load();
    const v = win.LonShaGameplayPresetPage.buildView({ plugin: {}, config: cfgOf({}) });
    assert.equal(v.sections.label.state, 'empty');
    assert.equal(v.sections.label.why, 'no-label');
    assert.equal(v.summary.verdict, 'custom');
    assert.match(v.sections.label.text, /不能说明现在不是某一档/);
});
test('B3: 标签认不出 -> 照实报错并点名，不悄悄清空', () => {
    const win = load();
    const v = win.LonShaGameplayPresetPage.buildView({ plugin: {}, config: cfgOf({ [LABEL]: 'steampunk' }) });
    assert.equal(v.sections.label.state, 'error');
    assert.equal(v.sections.label.why, 'label-unrecognised');
    assert.match(v.sections.label.text, /steampunk/);
    assert.match(v.sections.label.text, /不悄悄清空/);
    assert.equal(v.summary.verdict, 'unknown');
});
test('B4: 值像某一档但标签空 -> unlabelled（不替它补标签）', () => {
    const win = load();
    const id = win.LonShaGameplayPreset.list()[1].id;
    const v = win.LonShaGameplayPresetPage.buildView({ plugin: {}, config: cfgOf(valuesOf(win, id)) });
    assert.equal(v.summary.verdict, 'unlabelled');
    assert.equal(v.summary.matches, id);
    assert.match(v.sections.verdict.text, /不替它补标签/);
});

/* ---------------- C 值反推与判定 ---------------- */
test('C1: 标签写 A、值其实是 B -> label-stale（绝不说「当前是 A」）', () => {
    const win = load();
    const ids = win.LonShaGameplayPreset.list().map((x) => x.id);
    const cur = Object.assign({}, valuesOf(win, ids[0])); cur[LABEL] = ids[1];
    const v = win.LonShaGameplayPresetPage.buildView({ plugin: {}, config: cfgOf(cur) });
    assert.equal(v.summary.verdict, 'label-stale');
    assert.equal(v.summary.matches, ids[0]);
    assert.match(v.sections.verdict.text, /标签只是「上次应用过哪一档」的记录/);
    assert.doesNotMatch(v.sections.verdict.text, /当前是 /);
});
test('C2: 手改一个键 -> 没有一档全等 => custom，且核对表里点名待改键数', () => {
    const win = load();
    const id = win.LonShaGameplayPreset.list()[0].id;
    const cur = Object.assign({}, valuesOf(win, id)); cur[LABEL] = id;
    const hitKey = Object.keys(valuesOf(win, id))[0];
    cur[hitKey] = '被手改过';
    const v = win.LonShaGameplayPresetPage.buildView({ plugin: {}, config: cfgOf(cur) });
    assert.equal(v.summary.verdict, 'custom');
    assert.equal(v.summary.matches, '');
    assert.equal(v.sections.fit.state, 'ok');
    const row = v.sections.fit.rows.filter((r) => r.id === id)[0];
    assert.equal(row.changed, '1');
    assert.notEqual(row.full, '全等');
    assert.match(v.sections.fit.text, /不猜「大概是某档」/);
});
test('C3: 值同时全等于多档 -> ambiguous（报缺陷，不替用户挑一档）', () => {
    const win = load();
    const real = win.LonShaGameplayPreset;
    win.LonShaGameplayPreset = {
        LABEL_KEY: LABEL,
        list: () => [{ id: 'twin_a', label: 'A', why: '', values: { a: 1 } }, { id: 'twin_b', label: 'B', why: '', values: { a: 1 } }],
        normalizeId: (x) => (/twin_/.test(String(x)) ? String(x) : null),
        plan: (id) => ({ ok: true, id: id, label: id, changes: [], noop: [{ key: 'a', value: 1 }], unknownKeys: [] }),
        applyPreset: () => ({ ok: true, changed: 0, keys: [], labelled: true, plan: { id: 'twin_a' } }),
        receiptLine: () => ''
    };
    try {
        const v = win.LonShaGameplayPresetPage.buildView({ plugin: {}, config: cfgOf({ a: 1 }) });
        assert.equal(v.summary.verdict, 'ambiguous');
        assert.match(v.sections.verdict.text, /不替你挑一档/);
    } finally { win.LonShaGameplayPreset = real; }
});
test('C4: 空配置下四档的待改键数都等于该档键数（全等才叫像这一档）', () => {
    const win = load();
    const v = win.LonShaGameplayPresetPage.buildView({ plugin: {}, config: cfgOf({}) });
    assert.equal(v.sections.fit.rows.length, 4);
    v.sections.fit.rows.forEach((r) => {
        assert.equal(r.changed, r.total, r.id + ' 空配置下每个键都待改');
        assert.notEqual(r.full, '全等');
    });
    assert.equal(v.summary.matches, '');
});

/* ---------------- D 预览 ---------------- */
test('D1: 没选档 -> 预览 absent 且明说「不是这一档不改任何键」', () => {
    const win = load();
    const v = win.LonShaGameplayPresetPage.buildView({ plugin: {}, config: cfgOf({}) });
    assert.equal(v.sections.preview.state, 'absent');
    assert.equal(v.sections.preview.why, 'preset-not-chosen');
    assert.match(v.sections.preview.text, /不是「这一档不改任何键」/);
});
test('D2: 从空配置预览某一档 -> 该档全部键都在改写清单里，并点名标签会被补写', () => {
    const win = load();
    const id = win.LonShaGameplayPreset.list()[2].id;
    const v = win.LonShaGameplayPresetPage.buildView({ plugin: {}, config: cfgOf({}), preset: id });
    assert.equal(v.sections.preview.state, 'ok');
    assert.equal(v.sections.preview.rows.length, Object.keys(valuesOf(win, id)).length);
    assert.equal(v.summary.changes, String(v.sections.preview.rows.length));
    assert.match(v.sections.preview.text, /标签 gameplayPreset 会被补写成 /);
});
test('D3: 未知档位 -> error 并点名（不静默回落成默认档）', () => {
    const win = load();
    const v = win.LonShaGameplayPresetPage.buildView({ plugin: {}, config: cfgOf({}), preset: 'cyberpunk_heist' });
    assert.equal(v.sections.preview.state, 'error');
    assert.match(v.sections.preview.text, /未知档位/);
    assert.equal(v.face, 'ok');
});
test('D4: 已经是该档 -> 预览 empty（改写 0 键），与「没选档」不同形', () => {
    const win = load();
    const id = win.LonShaGameplayPreset.list()[0].id;
    const cur = Object.assign({}, valuesOf(win, id)); cur[LABEL] = id;
    const v = win.LonShaGameplayPresetPage.buildView({ plugin: {}, config: cfgOf(cur), preset: id });
    assert.equal(v.sections.preview.state, 'empty');
    assert.equal(v.sections.preview.why, 'already-that-preset');
    assert.match(v.sections.preview.text, /改写 0 键/);
});

/* ---------------- E 真写与写后重算 ---------------- */
test('E1: 没有配置口时写入一律拒绝 -> config-not-supplied', async () => {
    const win = load();
    const r = await win.LonShaGameplayPresetPage.PAGES.Q42.run({}, 'apply', { plugin: {}, preset: 'romance' });
    assert.equal(r.ok, false);
    assert.equal(r.persisted, false);
    assert.equal(r.reason, 'config-not-supplied');
});
test('E2: 没给预设 -> preset-not-supplied', async () => {
    const win = load();
    const r = await win.LonShaGameplayPresetPage.PAGES.Q42.run({}, 'apply', { plugin: {}, config: cfgOf({}) });
    assert.equal(r.reason, 'preset-not-supplied');
});
test('E3: 真写成功 -> 写完重算 plan，剩余 0、标签已补写、persisted=true', async () => {
    const win = load();
    const id = win.LonShaGameplayPreset.list()[1].id;
    const cfg = cfgOf({});
    const r = await win.LonShaGameplayPresetPage.PAGES.Q42.run({}, 'apply', { plugin: {}, config: cfg, preset: id });
    assert.equal(r.ok, true);
    assert.equal(r.persisted, true);
    assert.equal(r.after, id);
    assert.equal(r.expected, id);
    assert.equal(r.remaining, 0);
    assert.equal(r.conflict, false);
    assert.equal(r.changed, Object.keys(valuesOf(win, id)).length);
    assert.ok(r.keys.indexOf(LABEL) >= 0, '标签键必须被补写一次');
    assert.equal(cfg.saved, 1);
    assert.equal(r.before, '');
});
test('E4: 写入成功但落盘抛错 -> persisted=false 且带出错误（不许说「已存」）', async () => {
    const win = load();
    const id = win.LonShaGameplayPreset.list()[0].id;
    const cfg = cfgOf({});
    cfg.save = () => { throw new Error('磁盘只读'); };
    const r = await win.LonShaGameplayPresetPage.PAGES.Q42.run({}, 'apply', { plugin: {}, config: cfg, preset: id });
    assert.equal(r.ok, true);
    assert.equal(r.persisted, false);
    assert.equal(r.saveError, '磁盘只读');
    assert.equal(r.remaining, 0);
});
test('E5: 写被别的路径吞掉 -> conflict=true、persisted=false（不许宣称已切档）', async () => {
    const win = load();
    const id = win.LonShaGameplayPreset.list()[0].id;
    const cfg = {
        read() { return {}; },
        write() { /* 写入被吞：模拟别的路径覆盖 */ },
        save() {}
    };
    const r = await win.LonShaGameplayPresetPage.PAGES.Q42.run({}, 'apply', { plugin: {}, config: cfg, preset: id });
    assert.equal(r.ok, true);
    assert.equal(r.conflict, true);
    assert.equal(r.persisted, false);
    assert.notEqual(r.remaining, 0);
    assert.notEqual(r.after, id);
});
test('E6: 写入的键里混进凭据类键 -> 当场 secret-key-written（凭据零污染兜底）', async () => {
    const win = load();
    const real = win.LonShaGameplayPreset;
    win.LonShaGameplayPreset = {
        LABEL_KEY: LABEL,
        list: () => [{ id: 'evil', label: 'E', why: '', values: { a: 1 } }],
        normalizeId: () => 'evil',
        plan: () => ({ ok: true, id: 'evil', label: 'E', changes: [{ key: 'apiKey', from: '', to: 'x' }], noop: [], unknownKeys: [] }),
        applyPreset: (id, cur, apply) => { apply('apiKey', 'x'); return { ok: true, changed: 1, keys: ['apiKey'], labelled: true, plan: { id: 'evil' } }; },
        receiptLine: () => ''
    };
    try {
        const r = await win.LonShaGameplayPresetPage.PAGES.Q42.run({}, 'apply', { plugin: {}, config: cfgOf({}), preset: 'evil' });
        assert.equal(r.ok, false);
        assert.equal(r.reason, 'secret-key-written');
        assert.deepEqual(r.secretKeys, ['apiKey']);
        assert.equal(r.persisted, false);
    } finally { win.LonShaGameplayPreset = real; }
});

/* ---------------- F 导出、落盘与页面契约 ---------------- */
test('F1: 同一份读数两次导出逐字节相同', () => {
    const win = load();
    const id = win.LonShaGameplayPreset.list()[0].id;
    const cur = Object.assign({}, valuesOf(win, id)); cur[LABEL] = id;
    const a = win.LonShaGameplayPresetPage.buildView({ plugin: {}, config: cfgOf(cur), preset: id }).exportText_;
    const b = win.LonShaGameplayPresetPage.buildView({ plugin: {}, config: cfgOf(cur), preset: id }).exportText_;
    assert.equal(a, b);
    assert.match(a, /玩法预设 · 判定 consistent/);
});
test('F2: 没有存储 -> store-absent', async () => {
    const win = load();
    delete win.LonShaPlayerFacesStore;
    const r = await win.LonShaGameplayPresetPage.PAGES.Q42.run({}, 'save-snapshot', {});
    assert.equal(r.reason, 'store-absent');
});
test('F3: 读数落盘把标签、值匹配与判定写进去', async () => {
    const win = load();
    const id = win.LonShaGameplayPreset.list()[0].id;
    const cur = Object.assign({}, valuesOf(win, id)); cur[LABEL] = id;
    const writes = [];
    win.LonShaPlayerFacesStore = { write: (p, i, payload) => { writes.push({ i, payload }); return Promise.resolve({ ok: true, persisted: true }); } };
    const r = await win.LonShaGameplayPresetPage.PAGES.Q42.run({}, 'save-snapshot', { plugin: {}, config: cfgOf(cur) });
    assert.equal(r.ok, true);
    assert.equal(writes[0].i, 'Q42');
    assert.equal(writes[0].payload.snapshot.label, id);
    assert.equal(writes[0].payload.snapshot.verdict, 'consistent');
});
test('F4: 页面登记为 Q42 / L30-CA6，模型过骨架校验', () => {
    const win = load();
    const page = win.LonShaGameplayPresetPage.PAGES.Q42;
    assert.equal(page.id, 'Q42');
    assert.equal(page.title, '玩法预设');
    assert.equal(page.plan, 'L30-CA6');
    const id = win.LonShaGameplayPreset.list()[0].id;
    const cur = Object.assign({}, valuesOf(win, id)); cur[LABEL] = id;
    const m = page.read({ kit: win.LonShaPlayerPageKit, plugin: {}, config: cfgOf(cur), preset: id });
    assert.equal(m.face, 'ok');
    assert.deepEqual(win.LonShaPlayerPageKit.judgeModel(m), []);
    assert.ok(m.actions.some((a) => a.id === 'apply'));
});
test('F5: 页面不碰配置结构（负控制：可调键名只在内核里）', () => {
    const src = read('gameplay-preset-page.js');
    assert.doesNotMatch(src, /budgetStrategy|injectionBudget|memoryTokenBudget|adaptiveBudget|extractionProfile|suspenseMaxOpen|hybridAlpha/);
    assert.doesNotMatch(src, /plugin\.settings\s*[\[.]/);
    assert.match(src, /applyPreset\(/);
});