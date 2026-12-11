// tests/v4183_l29_ba9_forgetting_right.test.mjs - L29-BA9 权利被遗忘（六件成对）
// 1) 范围预演（白名单，未知 scope 点名拒绝且不退回 all）；
// 2) 影响清单逐条；3) 分档执行逐档回执；4) 执行回执字段；
// 5) 脱敏导出与残留；6) 审计轨迹（历次 forget + denyList）。
// 另测 absent / apply 三态 / 失败自证 / 四态 / 接线。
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
    ['memory-forget-cascade.js', 'LonShaForgetCascade'],
    ['privacy-forgetting-proof.js', 'LonShaForgettingProof'],
    ['forgetting-right-page.js', 'LonShaForgettingRightPage']
]);
function load(files) {
    const win = makeWin(files || FULL);
    return {
        win,
        kit: win.LonShaPlayerPageKit,
        store: win.LonShaPlayerFacesStore,
        page: win.LonShaForgettingRightPage,
        P: win.LonShaForgettingProof,
        C: win.LonShaForgetCascade
    };
}
function plugin(src, over) {
    const p = Object.assign({}, over || {});
    p.storage = p.storage || { save() { return true; } };
    p.getCurrentChatId = p.getCurrentChatId || (() => 'chat-1');
    p.collectExport = p.collectExport || (() => ({ ok: true }));
    p.engine = { forgettingRight: src };
    return p;
}
function srcBase(over) {
    return Object.assign({
        store: {
            memories: [
                { id: 'm1', text: '林夏记得第一次见面', persons: ['林夏'], owner: '林夏', at: '2026-11-01T00:00:00Z', sessionId: 's1', floor: 1 },
                { id: 'm2', text: '陈舟提到旧事', persons: ['陈舟'], owner: '陈舟', at: '2026-11-05T00:00:00Z', sessionId: 's1', floor: 2 },
                { id: 'm3', text: '林夏又说了一句', persons: ['林夏'], owner: '林夏', at: '2026-11-10T00:00:00Z', sessionId: 's2', floor: 3 }
            ],
            receipts: []
        },
        scope: 'person',
        target: { person: '林夏' },
        tiers: ['purge']
    }, over || {});
}

test('BA9-1 页面挂载与遗忘面', () => {
    const { page } = load();
    assert.equal(typeof page.VERSION, 'string');
    assert.equal(page.PAGES.Q9.plan, 'L29-BA9');
    assert.equal(page.PAGES.Q9.engine.global, 'LonShaForgettingRightPage');
});

test('BA9-2 无源与缺内核判 absent', () => {
    const { page } = load();
    assert.equal(page.buildView(null).reason, 'source-absent');
    const noKernel = load(BASE.concat([['forgetting-right-page.js', 'LonShaForgettingRightPage']]));
    assert.equal(noKernel.page.buildView(plugin(srcBase())).reason, 'proof-kernel-absent');
});

test('BA9-3 范围预演列出白名单', () => {
    const { page, P } = load();
    const v = page.buildView(plugin(srcBase()));
    assert.equal(v.sections.preview.face, 'ok');
    const rows = v.sections.preview.rows;
    assert.equal(rows.filter(r => r.metric === '范围')[0].value, 'person');
    assert.equal(rows.filter(r => r.metric === '可选')[0].value, P.SCOPES.join(' / '));
});

test('BA9-4 未知 scope 点名拒绝且不退回 all', () => {
    const { page } = load();
    const v = page.buildView(plugin(srcBase({ scope: 'everything' })));
    assert.equal(v.sections.preview.face, 'rejected');
    assert.equal(v.summary.scopeKnown, false);
    assert.equal(v.summary.planned, 0, '非法范围不许退化成 all 删全库');
    assert.equal(v.sections.impact.face, 'rejected');
    assert.match(v.sections.preview.text, /不会退回 all/);
});

test('BA9-5 影响清单按人物命中且带摘录与来源', () => {
    const { page } = load();
    const v = page.buildView(plugin(srcBase()));
    const rows = v.sections.impact.rows;
    assert.equal(rows.length, 2);
    assert.deepEqual(rows.map(r => r.id).sort(), ['m1', 'm3']);
    assert.equal(rows[0].people, '林夏');
    assert.match(rows[0].source, /s\d \/ 第 \d 楼/);
    assert.match(rows[0].excerpt, /林夏/);
});

test('BA9-6 按范围 range 与 one 各自只动对应记录', () => {
    const { page } = load();
    const rng = page.buildView(plugin(srcBase({ scope: 'range', target: { from: '2026-11-01T00:00:00Z', to: '2026-11-06T00:00:00Z' } })));
    assert.deepEqual(rng.sections.impact.rows.map(r => r.id).sort(), ['m1', 'm2']);
    const one = page.buildView(plugin(srcBase({ scope: 'one', target: { id: 'm3' } })));
    assert.deepEqual(one.sections.impact.rows.map(r => r.id), ['m3']);
});

test('BA9-7 分档执行逐档成行且按由轻到重排', () => {
    const { page } = load();
    const v = page.buildView(plugin(srcBase({ tiers: ['purge', 'mask'] })));
    const rows = v.sections.tiered.rows;
    assert.deepEqual(rows.map(r => r.tier), ['mask', 'purge'], '入参顺序无关，按轻到重排');
    rows.forEach(r => assert.equal(r.state, '完成'));
    assert.equal(v.summary.tiersDone, 2);
});

test('BA9-8 未知档位被过滤，只剩合法档', () => {
    const { page } = load();
    const v = page.buildView(plugin(srcBase({ tiers: ['nuke', 'purge_all'] })));
    assert.deepEqual(v.summary.tiers, ['purge_all']);
    assert.equal(v.sections.tiered.rows.length, 1);
});

test('BA9-9 执行回执字段齐且摘要稳定', () => {
    const { page } = load();
    const v = page.buildView(plugin(srcBase()));
    const rows = v.sections.receipt.rows;
    const metrics = rows.map(r => r.metric);
    assert.deepEqual(metrics, ['范围', '删除条数', '摘要', '涉及人物', '人话', '面']);
    assert.equal(rows.filter(r => r.metric === '删除条数')[0].value, 2);
    assert.match(rows.filter(r => r.metric === '摘要')[0].value, /^d-2-/);
    assert.equal(rows.filter(r => r.metric === '涉及人物')[0].value, '林夏');
    assert.match(rows.filter(r => r.metric === '人话')[0].value, /林夏/);
    assert.equal(v.sections.receipt.face, 'ok');
});

test('BA9-10 同一范围两次摘要一致（确定性）', () => {
    const { page } = load();
    const a = page.buildView(plugin(srcBase()));
    const b = page.buildView(plugin(srcBase()));
    assert.equal(a.summary.digest, b.summary.digest);
});

test('BA9-11 脱敏导出把人名换掉且残留为零', () => {
    const { page } = load();
    const v = page.buildView(plugin(srcBase()));
    assert.equal(v.sections.redacted.face, 'ok');
    const rows = v.sections.redacted.rows;
    assert.equal(rows.filter(r => r.metric === '导出条数')[0].value, 1, '删掉两条后只剩陈舟那条');
    assert.equal(rows.filter(r => r.metric === '脱敏')[0].value, '是');
    assert.equal(rows.filter(r => r.metric === '残留')[0].value, 0);
});

test('BA9-12 审计轨迹累计历次 forget 记录', () => {
    const { page } = load();
    const withHistory = srcBase();
    withHistory.store.receipts = [
        { kind: 'forget', scope: 'one', deleted: 1, digest: 'd-1-aaa', people: ['陈舟'], at: '2026-11-01T10:00:00Z' },
        { kind: 'archive', scope: 'x', deleted: 0, digest: 'd-0-zzz', people: [], at: '' }
    ];
    const v = page.buildView(plugin(withHistory));
    assert.equal(v.sections.audit.rows.length, 2, '本次 forget 会追加一条，旧的非 forget 回执不算');
    assert.equal(v.sections.audit.face, 'ok');
    assert.ok(v.sections.audit.rows.every(r => r.scope));
    assert.equal(v.summary.auditCount, 2);
});

test('BA9-13 没有历史时审计判 empty 不判丢失', () => {
    const { page } = load();
    const v = page.buildView(plugin(srcBase()));
    assert.equal(v.sections.audit.face, 'ok');
    assert.equal(v.summary.auditCount, 1, '本次执行本身就会写一条 forget 回执');
    const none = page.buildView(plugin(srcBase({ startEmpty: true, scope: 'one', target: { id: 'zzz' } })));
    assert.equal(none.summary.auditCount, 1, '即使没命中，forget 仍留下一条 deleted=0 的回执');
});

test('BA9-14 执行写动作：无 apply 时如实记 appliedToHost=false', async () => {
    const { page, store } = load();
    const p = plugin(srcBase());
    const r = await page.PAGES.Q9.run(p, 'execute');
    assert.equal(r.ok, true);
    assert.equal(r.persisted, true);
    assert.equal(r.appliedToHost, false);
    assert.equal(r.reason, 'host-apply-absent');
    const rec = store.read(p, 'Q9');
    assert.equal(rec.execution.planned, 2);
    assert.equal(rec.execution.scope, 'person');
    assert.equal(rec.execution.appliedToHost, false);
});

test('BA9-15 执行写动作：apply 成功 / 拒绝 / 抛错 / Promise', async () => {
    const { page, store } = load();
    const p1 = plugin(srcBase({ apply: () => ({ ok: true }) }));
    assert.equal((await page.PAGES.Q9.run(p1, 'execute')).appliedToHost, true);
    assert.equal(store.read(p1, 'Q9').execution.appliedToHost, true);
    const p2 = plugin(srcBase({ apply: () => ({ ok: false, reason: 'locked' }) }));
    const r2 = await page.PAGES.Q9.run(p2, 'execute');
    assert.equal(r2.appliedToHost, false);
    assert.equal(r2.reason, 'locked');
    const p3 = plugin(srcBase({ apply: () => { throw new Error('bad'); } }));
    assert.match((await page.PAGES.Q9.run(p3, 'execute')).reason, /host-apply-threw:bad/);
    const p4 = plugin(srcBase({ apply: () => Promise.resolve({ ok: true }) }));
    assert.equal((await page.PAGES.Q9.run(p4, 'execute')).appliedToHost, true);
});

test('BA9-16 非法范围执行被点名拒绝', async () => {
    const { page } = load();
    const r = await page.PAGES.Q9.run(plugin(srcBase({ scope: 'everything' })), 'execute');
    assert.equal(r.ok, false);
    assert.match(r.reason, /unknown-scope:everything/);
});

test('BA9-17 审计摘要落盘', async () => {
    const { page, store } = load();
    const p = plugin(srcBase());
    const r = await page.PAGES.Q9.run(p, 'export-audit');
    assert.equal(r.ok, true);
    const rec = store.read(p, 'Q9');
    assert.equal(rec.audit.count, 1);
    assert.equal(rec.audit.digests.length, 1);
});

test('BA9-18 失败自证：storage 存不住不许报 persisted', async () => {
    const { page } = load();
    const p = plugin(srcBase(), { storage: { save() { return false; } } });
    const r = await page.PAGES.Q9.run(p, 'execute');
    assert.equal(r.ok, false);
    assert.equal(r.persisted, false);
});

test('BA9-19 未知动作与四态', async () => {
    const { page, kit } = load();
    assert.equal((await page.PAGES.Q9.run(plugin(srcBase()), 'nope')).reason, 'unknown-action');
    assert.equal(page.PAGES.Q9.read({ kit, plugin: null }).face, 'absent');
    assert.deepEqual(kit.judgeModel(page.PAGES.Q9.read({ kit, plugin: plugin(srcBase()) })), []);
    assert.deepEqual(kit.judgeModel(page.PAGES.Q9.read({ kit, plugin: plugin(srcBase({ scope: 'everything' })) })), []);
});

test('BA9-20 注册表接线', () => {
    const src = read('player-page-registry.js');
    assert.match(src, /global: 'LonShaForgettingRightPage', file: 'forgetting-right-page\.js'/);
    /* [老化钉子] 原来钉的是「'del', 'fr' 是这张表最后两项」——BA10 之后的包持续往表尾追加键，
     * 这条断言于是一次次永久变红，可它要证明的事实（这两个来源都登记了）一直成立。
     * 改成钉登记事实本身：两个键相邻出现，不再管位置。 */
    assert.match(src, /'del',\s*'fr'/);
    assert.match(src, /global: 'LonShaArchiveDeletionPage', file: 'archive-deletion-page\.js'/);
    assert.match(src, /global: 'LonShaForgettingRightPage', file: 'forgetting-right-page\.js'/);
    const man = JSON.parse(read('manifest.json'));
    /* [老化钉子] 同上：钉「必须是清单最后一项」等于给后面每个包埋一颗雷。
     * 改成钉「在清单里」+ 它依赖的注册表里也真登记了。 */
    assert.ok(man.extra_js.indexOf('forgetting-right-page.js') >= 0, 'forgetting-right-page.js must stay in extra_js');
});