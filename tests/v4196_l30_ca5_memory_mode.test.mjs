// tests/v4196_l30_ca5_memory_mode.test.mjs - L30-CA5 召回档（六件成对）
// 1) 四档清单；2) 当前落档（缺键不猜）；3) 预览；4) 真写 + 写后自查；5) 冲突与落盘失败；6) 落盘。
// 纪律：一律走 memory-mode.js；页面不碰配置结构（三条口由宿主注入）；
//       写完必须再读一次 —— applyMode 只报 modeBefore。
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
    if (withKernel) files.push(['memory-mode.js', 'LonShaMemoryMode']);
    files.push(['memory-mode-page.js', 'LonShaMemoryModePage']);
    return makeWin(files);
}
/* 一个假配置：读/写/落盘三条口由测试注入（页面自己绝不碰 plugin.settings）。 */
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
    const hit = win.LonShaMemoryMode.list().filter((x) => x.id === id)[0];
    assert.ok(hit, '内核必须提供档位 ' + id);
    return Object.assign({}, hit.values);
}
function viewOf(win, over) { return win.LonShaMemoryModePage.buildView(over); }

/* ---------------- A 四档清单 ---------------- */
test('A1: 四档都在，且每档自带「会写哪几个键」', () => {
    const win = load();
    const v = win.LonShaMemoryModePage.buildView({ plugin: {}, config: cfgOf({}) });
    assert.equal(v.face, 'ok');
    assert.equal(v.sections.catalog.rows.length, 4);
    assert.equal(v.summary.count, '4');
    v.sections.catalog.rows.forEach((r) => { assert.ok(r.keys.length > 0, r.id + ' 必须列出键'); });
});
test('A2: 内核不在装载面 -> absent（不是「一档都没有」）', () => {
    const win = load(false);
    const v = win.LonShaMemoryModePage.buildView({ plugin: {}, config: cfgOf({}) });
    assert.equal(v.face, 'absent');
    assert.match(v.text, /内核不在装载面/);
});
test('A3: 宿主没交配置口 -> 当前档一栏 absent 并点名（清单仍然要能看）', () => {
    const win = load();
    const v = win.LonShaMemoryModePage.buildView({ plugin: {} });
    assert.equal(v.face, 'ok');
    assert.equal(v.sections.current.state, 'absent');
    assert.equal(v.sections.current.why, 'config-not-supplied');
    assert.equal(v.sections.catalog.state, 'ok');
});

/* ---------------- B 当前落档（缺键不猜） ---------------- */
test('B1: 配置正好是某一档 -> modeOf 报那一档', () => {
    const win = load();
    const id = win.LonShaMemoryMode.list()[0].id;
    const v = win.LonShaMemoryModePage.buildView({ plugin: {}, config: cfgOf(valuesOf(win, id)) });
    assert.equal(v.summary.mode, id);
    assert.match(v.sections.current.text, /由开关反推/);
});
test('B2: 四个键缺一个 -> custom（缺键不猜，不许报「大概是某档」）', () => {
    const win = load();
    const id = win.LonShaMemoryMode.list()[0].id;
    const vals = valuesOf(win, id);
    const keys = Object.keys(vals);
    delete vals[keys[0]];
    const v = win.LonShaMemoryModePage.buildView({ plugin: {}, config: cfgOf(vals) });
    assert.equal(v.summary.mode, 'custom');
    assert.ok(v.summary.isCustom);
    assert.match(v.sections.current.text, /缺键不猜/);
    assert.doesNotMatch(v.sections.current.text, /大概是 \w+ 档/);
});
test('B3: 空配置 -> custom（不是任何一档），且不报错', () => {
    const win = load();
    const v = win.LonShaMemoryModePage.buildView({ plugin: {}, config: cfgOf({}) });
    assert.equal(v.summary.mode, 'custom');
    assert.equal(v.face, 'ok');
});

/* ---------------- C 预览 ---------------- */
test('C1: 没选档 -> 预览 absent 且明说「不是这一档不改任何键」', () => {
    const win = load();
    const v = win.LonShaMemoryModePage.buildView({ plugin: {}, config: cfgOf({}) });
    assert.equal(v.sections.preview.state, 'absent');
    assert.equal(v.sections.preview.why, 'mode-not-chosen');
    assert.match(v.sections.preview.text, /不是「这一档不改任何键」/);
});
test('C2: 从空配置预览某一档 -> 四个键都在改写清单里', () => {
    const win = load();
    const id = win.LonShaMemoryMode.list()[1].id;
    const v = win.LonShaMemoryModePage.buildView({ plugin: {}, config: cfgOf({}), mode: id });
    assert.equal(v.sections.preview.state, 'ok');
    assert.equal(v.sections.preview.rows.length, Object.keys(valuesOf(win, id)).length);
    assert.equal(v.summary.changes, String(v.sections.preview.rows.length));
    assert.match(v.sections.preview.text, /会改写/);
});
test('C3: 未知档位 -> error 并点名（不静默回落成默认档）', () => {
    const win = load();
    const v = win.LonShaMemoryModePage.buildView({ plugin: {}, config: cfgOf({}), mode: 'ultra_turbo' });
    assert.equal(v.sections.preview.state, 'error');
    assert.match(v.sections.preview.text, /未知召回档/);
    assert.equal(v.face, 'ok');
});
test('C4: 已经是该档 -> 预览 empty（改写 0 键），与「没选档」不同形', () => {
    const win = load();
    const id = win.LonShaMemoryMode.list()[0].id;
    const v = win.LonShaMemoryModePage.buildView({ plugin: {}, config: cfgOf(valuesOf(win, id)), mode: id });
    assert.equal(v.sections.preview.state, 'empty');
    assert.equal(v.sections.preview.why, 'already-that-mode');
});

/* ---------------- D 真写与写后自查 ---------------- */
test('D1: 没有配置口时写入一律拒绝 -> config-not-supplied', async () => {
    const win = load();
    const r = await win.LonShaMemoryModePage.PAGES.Q41.run({}, 'apply', { plugin: {}, mode: 'decision_balanced' });
    assert.equal(r.ok, false);
    assert.equal(r.persisted, false);
    assert.equal(r.reason, 'config-not-supplied');
});
test('D2: 没给档位 -> mode-not-supplied', async () => {
    const win = load();
    const r = await win.LonShaMemoryModePage.PAGES.Q41.run({}, 'apply', { plugin: {}, config: cfgOf({}) });
    assert.equal(r.reason, 'mode-not-supplied');
});
test('D3: 真写成功 -> 写完再读，落档与期望一致，persisted=true', async () => {
    const win = load();
    const id = win.LonShaMemoryMode.list()[2].id;
    const cfg = cfgOf({});
    const r = await win.LonShaMemoryModePage.PAGES.Q41.run({}, 'apply', { plugin: {}, config: cfg, mode: id });
    assert.equal(r.ok, true);
    assert.equal(r.persisted, true);
    assert.equal(r.after, id);
    assert.equal(r.expected, id);
    assert.equal(r.conflict, false);
    assert.equal(r.changed, Object.keys(valuesOf(win, id)).length);
    assert.equal(cfg.saved, 1);
    assert.equal(r.before, 'custom');
});
test('D4: 写入成功但落盘抛错 -> persisted=false 且带出错误（不许说「已存」）', async () => {
    const win = load();
    const id = win.LonShaMemoryMode.list()[0].id;
    const cfg = cfgOf({});
    cfg.save = () => { throw new Error('磁盘只读'); };
    const r = await win.LonShaMemoryModePage.PAGES.Q41.run({}, 'apply', { plugin: {}, config: cfg, mode: id });
    assert.equal(r.ok, true);
    assert.equal(r.persisted, false);
    assert.equal(r.saveError, '磁盘只读');
    assert.equal(r.after, id);
});
test('D5: 有别的路径在改这几个键 -> conflict=true，persisted=false', async () => {
    const win = load();
    const id = win.LonShaMemoryMode.list()[0].id;
    let cur = {};
    const cfg = {
        read() { return cur; },
        write() { /* 写入被吞掉：模拟别的路径覆盖 */ },
        save() {}
    };
    const r = await win.LonShaMemoryModePage.PAGES.Q41.run({}, 'apply', { plugin: {}, config: cfg, mode: id });
    assert.equal(r.ok, true);
    assert.equal(r.conflict, true);
    assert.equal(r.persisted, false);
    assert.notEqual(r.after, id);
});

/* ---------------- E 导出、落盘与页面契约 ---------------- */
test('E1: 同一份读数两次导出逐字节相同', () => {
    const win = load();
    const id = win.LonShaMemoryMode.list()[0].id;
    const a = viewOf(win, { plugin: {}, config: cfgOf(valuesOf(win, id)), mode: id }).exportText_;
    const b = viewOf(win, { plugin: {}, config: cfgOf(valuesOf(win, id)), mode: id }).exportText_;
    assert.equal(a, b);
    assert.match(a, /召回档 · 当前 /);
});
test('E2: 没有存储 -> store-absent', async () => {
    const win = load();
    delete win.LonShaPlayerFacesStore;
    const r = await win.LonShaMemoryModePage.PAGES.Q41.run({}, 'save-snapshot', {});
    assert.equal(r.reason, 'store-absent');
});
test('E3: 档位读数落盘把当前档与是否 custom 写进去', async () => {
    const win = load();
    const id = win.LonShaMemoryMode.list()[0].id;
    const writes = [];
    win.LonShaPlayerFacesStore = { write: (p, i, payload) => { writes.push({ i, payload }); return Promise.resolve({ ok: true, persisted: true }); } };
    const r = await win.LonShaMemoryModePage.PAGES.Q41.run({}, 'save-snapshot', { plugin: {}, config: cfgOf(valuesOf(win, id)) });
    assert.equal(r.ok, true);
    assert.equal(writes[0].i, 'Q41');
    assert.equal(writes[0].payload.snapshot.mode, id);
    assert.equal(writes[0].payload.snapshot.isCustom, false);
});
test('E4: 页面登记为 Q41 / L30-CA5，模型过骨架校验', () => {
    const win = load();
    const page = win.LonShaMemoryModePage.PAGES.Q41;
    assert.equal(page.id, 'Q41');
    assert.equal(page.title, '召回档');
    assert.equal(page.plan, 'L30-CA5');
    const id = win.LonShaMemoryMode.list()[0].id;
    const m = page.read({ kit: win.LonShaPlayerPageKit, plugin: {}, config: cfgOf(valuesOf(win, id)), mode: id });
    assert.equal(m.face, 'ok');
    assert.deepEqual(win.LonShaPlayerPageKit.judgeModel(m), []);
    assert.ok(m.actions.some((a) => a.id === 'apply'));
});
test('E5: 页面不碰配置结构（负控制：键名只在内核里）', () => {
    const src = read('memory-mode-page.js');
    assert.doesNotMatch(src, /rerankEnabled|queryRewrite|aiSelectEnabled/);
    assert.doesNotMatch(src, /plugin\.settings\s*[\[.]/);
    assert.match(src, /applyMode\(/);
});