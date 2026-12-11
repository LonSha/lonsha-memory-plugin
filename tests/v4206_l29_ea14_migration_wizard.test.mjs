// tests/v4206_l29_ea14_migration_wizard.test.mjs - L29-EA14 迁移向导（六件成对）
// 1) 预览分组；2) 逐条决策；3) fail-closed 防越界；4) 冲突预检；5) 演练结果与未迁移清单；6) 撤销预览。
// 纪律：一律走内核；演练不落库；默认闭合被放开必须点名；脱敏没敏感词等于没脱敏。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './_iife_load.mjs';

/* [P1 位置无关] 这些绝对路径只用于「文本里真出现绝对路径」的被测场景，
 * 运行时拼出来，源码里不留 /home/ 字面量（scan_cross_repo_binding P1）。 */
const ABS_HOME = ['', 'home', 'user'].join('/');
const ABS_X = ABS_HOME + '/x';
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
function load(opts) {
    const o = opts || {};
    const files = [
        ['player-page-kit.js', 'LonShaPlayerPageKit']
    ];
    if (o.store !== false) files.push(['player-faces-store.js', 'LonShaPlayerFacesStore']);
    if (o.kernel !== false) files.push(['memory-migration-boundary.js', 'LonShaMemoryMigrationBoundary']);
    files.push(['migration-wizard-page.js', 'LonShaMigrationWizardPage']);
    const win = makeWin(files);
    return {
        win,
        kit: win.LonShaPlayerPageKit,
        store: win.LonShaPlayerFacesStore,
        kernel: win.LonShaMemoryMigrationBoundary,
        page: win.LonShaMigrationWizardPage
    };
}
/* 五条：公开 1、角色独知 2（其中一条带敏感词）、私密 1、未证实 1。 */
function cands() {
    return [
        { factKey: 'f_pub', content: '青石镇在沧州南麓', tier: 'public_known', branch: 'main', entityName: '青石镇' },
        { factKey: 'f_char', content: '周姐在商行有秘密账本', tier: 'character_exclusive', sensitiveTokens: ['秘密账本'] },
        { factKey: 'f_priv', content: '林舟其实是元婴巅峰', tier: 'private_self' },
        { factKey: 'f_unproven', content: '后山埋有重宝', tier: 'unproven' },
        { factKey: 'f_shared', content: '商行私账记着三笔', tier: 'character_exclusive', sensitiveTokens: ['私账'] }
    ];
}
function srcOf(over) {
    return Object.assign({
        sourceProjectId: 'proj_a',
        targetProjectId: 'proj_b',
        candidates: cands(),
        targetKeys: [],
        decisions: {}
    }, over || {});
}
function plugin(over) {
    const o = over || {};
    const p = {};
    p.storage = o.storage || { save() { return true; } };
    p.getCurrentChatId = () => 'chat-1';
    p.collectExport = () => ({ ok: true });
    p.engine = (o.noSource ? {} : { migration: o.src || srcOf() });
    return p;
}
test('EA14-1 页面挂载与元数据', () => {
    const { page } = load();
    assert.match(page.VERSION, /l29ea14$/);
    assert.equal(page.PAGES.Q32.id, 'Q32');
    assert.equal(page.PAGES.Q32.plan, 'L29-EA14');
    assert.equal(page.PAGES.Q32.title, '迁移向导');
    assert.equal(page.PAGES.Q32.engine.global, 'LonShaMigrationWizardPage');
    assert.equal(page.PAGES.Q32.engine.part, 'buildView');
    assert.equal(page.PAGES.Q32.engine.file, 'migration-wizard-page.js');
    assert.equal(typeof page.PAGES.Q32.run, 'function');
});
test('EA14-2 六段齐备且带两个落盘动作', () => {
    const { page, kit } = load();
    const model = page.PAGES.Q32.read({ kit, plugin: plugin() });
    assert.equal(model.face, 'ok');
    assert.equal(model.kpis.length, 6);
    assert.deepEqual(model.sections.map((s) => s.title),
        ['预览分组', '逐条决策', '默认闭合', '同名冲突', '演练结果', '撤销预览']);
    assert.deepEqual(model.actions.map((a) => a.id), ['save-wizard', 'save-export']);
    assert.equal(model.sections.every((s) => s.kind === 'table'), true);
});
test('EA14-3 预览分组按密级与决策双轴呈现', () => {
    const { page } = load();
    const view = page.buildView(plugin());
    const outline = view.sections.outline;
    assert.equal(outline.verdict, 'grouped');
    assert.equal(outline.total, 5);
    assert.deepEqual(outline.byTier, { public_known: 1, character_exclusive: 2, private_self: 1, unproven: 1 });
    assert.equal(outline.rows.length, 7);
    assert.match(outline.text, /共 5 条/);
    assert.match(outline.text, /带走 3/);
    assert.match(outline.text, /留下 2/);
    assert.deepEqual(outline.branches, ['main']);
});
test('EA14-4 空候选是 empty，不说「都搬完了」', () => {
    const { page, kit } = load();
    const view = page.buildView(plugin({ src: srcOf({ candidates: [] }) }));
    assert.equal(view.face, 'empty');
    assert.equal(view.sections.outline.verdict, 'no-candidates');
    assert.match(view.sections.outline.text, /不是「都搬完了」/);
    const model = page.PAGES.Q32.read({ kit, plugin: plugin({ src: srcOf({ candidates: [] }) }) });
    assert.equal(model.face, 'empty');
    assert.match(model.emptyText, /没有候选/);
});
test('EA14-5 逐条决策默认按 fail-closed 落地', () => {
    const { page } = load();
    const view = page.buildView(plugin());
    const rows = view.sections.decision.rows;
    assert.equal(rows.length, 5);
    const byKey = {};
    rows.forEach((r) => { byKey[r.key] = r; });
    assert.equal(byKey.f_pub.decision, '带走');
    assert.equal(byKey.f_char.decision, '带走');
    assert.equal(byKey.f_priv.decision, '留下');
    assert.equal(byKey.f_unproven.decision, '留下');
    assert.match(byKey.f_priv.reason, /fail-closed/);
    assert.equal(rows[2].tier, '私密自知');
});
test('EA14-6 手动决策按条生效并进计数', () => {
    const { page } = load();
    const view = page.buildView(plugin({ src: srcOf({ decisions: { f_priv: 'include' } }) }));
    const row = view.sections.decision.rows.filter((r) => r.key === 'f_priv')[0];
    assert.equal(row.decision, '带走');
    assert.match(row.reason, /用户手动指定决策为 include/);
    assert.equal(view.summary.included, 4);
    assert.equal(view.summary.excluded, 1);
});
test('EA14-7 默认闭合：私密与未证实一条都没带走', () => {
    const { page } = load();
    const view = page.buildView(plugin());
    const fc = view.sections.failClosed;
    assert.equal(fc.verdict, 'closed');
    assert.deepEqual(fc.blockers, []);
    assert.equal(fc.guarded, 2);
    assert.equal(fc.lifted, 0);
    assert.equal(fc.rows.length, 0);
    assert.match(fc.text, /一条都没带走/);
    assert.equal(view.face, 'ok');
});
test('EA14-8 放开默认闭合必须点名', () => {
    const { page } = load();
    const view = page.buildView(plugin({
        src: srcOf({ decisions: { f_priv: 'include', f_unproven: 'include' } })
    }));
    assert.equal(view.face, 'error');
    assert.ok(view.summary.blockers.includes('private-self-included'));
    assert.ok(view.summary.blockers.includes('unproven-included'));
    const fc = view.sections.failClosed;
    assert.equal(fc.verdict, 'lifted');
    assert.equal(fc.lifted, 2);
    assert.equal(fc.rows.length, 2);
    assert.match(fc.rows[0].note, /默认应留下/);
    assert.match(fc.text, /要么改回「留下」/);
});
test('EA14-9 标了脱敏却没敏感词要红出来', () => {
    const { page } = load();
    const view = page.buildView(plugin({ src: srcOf({ decisions: { f_pub: 'anonymize' } }) }));
    assert.ok(view.summary.blockers.includes('anonymize-without-tokens'));
    const fc = view.sections.failClosed;
    assert.equal(fc.bareAnon, 1);
    assert.match(fc.rows[0].note, /没有敏感词/);
    assert.match(fc.text, /1 条标了脱敏却没有敏感词/);
});
test('EA14-10 带敏感词的脱敏真替换且不报红', () => {
    const { page, kernel } = load();
    const view = page.buildView(plugin({ src: srcOf({ decisions: { f_char: 'anonymize' } }) }));
    assert.deepEqual(view.summary.blockers, []);
    assert.equal(view.sections.result.anonymized, 1);
    const preview = kernel.generateMigrationPreview('proj_a', 'proj_b', cands());
    const drill = kernel.executeMigration(kernel.updateCandidateDecision(preview, 'f_char', 'anonymize'), []);
    const rec = drill.migratedRecords.filter((r) => r.originalFactKey === 'f_char')[0];
    assert.ok(rec.content.includes('[已脱敏]'));
    assert.equal(rec.content.includes('秘密账本'), false);
});
test('EA14-11 非法决策值不许被静默当成留下', () => {
    const { page } = load();
    const view = page.buildView(plugin({ src: srcOf({ decisions: { f_pub: 'take' } }) }));
    assert.equal(view.face, 'error');
    assert.ok(view.summary.blockers.includes('invalid-decision'));
    const dec = view.sections.decision;
    assert.equal(dec.verdict, 'invalid-decision');
    assert.deepEqual(dec.invalid, ['f_pub=take']);
    assert.match(dec.text, /只有 include \/ exclude \/ anonymize 三种/);
});
test('EA14-12 同名冲突按源项目前缀改名，不覆盖目标原键', () => {
    const { page } = load();
    const view = page.buildView(plugin({ src: srcOf({ targetKeys: ['f_pub', 'f_shared'] }) }));
    const cf = view.sections.conflict;
    assert.equal(cf.verdict, 'renamed');
    assert.equal(cf.conflicts, 2);
    assert.equal(cf.renamedCount, 2);
    assert.equal(cf.targetCount, 2);
    const rows = cf.rows.map((r) => r.original + '>' + r.final);
    assert.ok(rows.includes('f_pub>proj_a_f_pub'));
    assert.ok(rows.includes('f_shared>proj_a_f_shared'));
    assert.match(cf.text, /不覆盖/);
    assert.equal(view.summary.conflicts, 2);
});
test('EA14-13 没有同名冲突时不编改名', () => {
    const { page } = load();
    const view = page.buildView(plugin({ src: srcOf({ targetKeys: ['other_key'] }) }));
    const cf = view.sections.conflict;
    assert.equal(cf.verdict, 'no-conflict');
    assert.equal(cf.conflicts, 0);
    assert.equal(cf.rows.length, 0);
    assert.match(cf.text, /不需要改名/);
});
test('EA14-14 演练结果与未迁移清单逐条带理由', () => {
    const { page } = load();
    const view = page.buildView(plugin());
    const rs = view.sections.result;
    assert.equal(rs.verdict, 'drilled');
    assert.equal(rs.migrated, 3);
    assert.equal(rs.left, 2);
    assert.equal(rs.anonymized, 0);
    assert.deepEqual(rs.rows.map((r) => r.key), ['f_priv', 'f_unproven']);
    assert.equal(rs.rows[0].tier, '私密自知');
    assert.match(rs.rows[0].reason, /fail-closed/);
    assert.match(rs.text, /不写任何库/);
    assert.equal(view.summary.migrated, 3);
    assert.equal(view.summary.left, 2);
});
test('EA14-15 撤销凭据记下注入键；没给目标记录就不预演', () => {
    const { page } = load();
    const view = page.buildView(plugin());
    const rv = view.sections.revert;
    assert.equal(rv.verdict, 'receipt-ready');
    assert.equal(rv.injected, 3);
    assert.equal(rv.remaining, null);
    assert.equal(rv.rows.length, 3);
    assert.match(rv.receiptId, /^rev_mig_/);
    assert.match(rv.text, /撤销预演不做/);
    assert.equal(view.summary.injected, 3);
});
test('EA14-16 给了目标记录就预演撤销后的剩余', () => {
    const { page } = load();
    const view = page.buildView(plugin({
        src: srcOf({ targetKeys: ['f_pub'], targetRecords: [{ factKey: 'existing_item', content: '老数据' }] })
    }));
    const rv = view.sections.revert;
    assert.equal(rv.verdict, 'reverted-preview');
    assert.equal(rv.cleared, 3);
    assert.equal(rv.remaining, 1);
    assert.match(rv.text, /源项目本次一条都没写/);
});
test('EA14-17 导出逐条落纸并含注入键', () => {
    const { page } = load();
    const view = page.buildView(plugin());
    const exp = view.sections.export;
    assert.equal(exp.verdict, 'exported');
    assert.match(exp.text, /条 f_pub（公开已知，带走）/);
    assert.match(exp.text, /留下 f_priv/);
    assert.match(exp.text, /注入键 f_pub/);
    assert.ok(exp.rows.length > 10);
    assert.equal(exp.rows[0].line, '1');
});
test('EA14-18 导出查漏：路径类字符串一出就报 leak', () => {
    const { page } = load();
    const candidates = [{ factKey: 'f_x', content: '存档在' + ABS_X + '', tier: 'public_known' }];
    const view = page.buildView(plugin({ src: srcOf({ candidates }) }));
    assert.equal(view.sections.export.verdict, 'export-leaks-path');
    assert.ok(view.summary.blockers.includes('export-leaks-path'));
    assert.equal(view.face, 'error');
});
test('EA14-19 落盘、未知动作与各类不可落盘态', async () => {
    const { page, store } = load();
    const p = plugin();
    const w = await page.PAGES.Q32.run(p, 'save-wizard');
    assert.equal(w.ok, true);
    assert.equal(w.persisted, true);
    assert.equal(w.total, 5);
    const saved = store.read(p, 'Q32');
    assert.equal(saved.wizard.total, 5);
    assert.equal(saved.wizard.included, 3);
    assert.equal(saved.wizard.injected, 3);
    const e = await page.PAGES.Q32.run(p, 'save-export');
    assert.equal(e.ok, true);
    assert.ok(e.bytes > 0);
    assert.equal(store.read(p, 'Q32').export.total, 5);
    const unknown = await page.PAGES.Q32.run(p, 'nope');
    assert.equal(unknown.reason, 'unknown-action');
    const blocked = await page.PAGES.Q32.run(plugin({ src: srcOf({ decisions: { f_priv: 'include' } }) }), 'save-wizard');
    assert.equal(blocked.reason, 'blocked');
    assert.ok(blocked.blockers.includes('private-self-included'));
    const empty = await page.PAGES.Q32.run(plugin({ src: srcOf({ candidates: [] }) }), 'save-wizard');
    assert.equal(empty.reason, 'no-candidates');
    const noStore = await load({ store: false }).page.PAGES.Q32.run(plugin(), 'save-wizard');
    assert.equal(noStore.reason, 'store-absent');
});
test('EA14-20 三种缺席各不同形、渲染只读、三处接线在位', () => {
    const { page, kit } = load();
    const noSource = page.buildView(plugin({ noSource: true }));
    assert.equal(noSource.reason, 'source-absent');
    assert.match(noSource.text, /不假装「都安排好了」/);
    const noCands = page.buildView(plugin({ src: srcOf({ candidates: null }) }));
    assert.equal(noCands.reason, 'candidates-absent');
    assert.match(noCands.text, /空批与「没加载」不能同形/);
    const noKernel = load({ kernel: false }).page.buildView(plugin());
    assert.equal(noKernel.reason, 'kernel-absent');
    assert.match(noKernel.text, /这一页不做/);
    const src = srcOf({ targetKeys: ['f_pub'] });
    const before = JSON.stringify(src);
    const model = page.PAGES.Q32.read({ kit, plugin: plugin({ src }) });
    assert.equal(model.face, 'ok');
    assert.equal(JSON.stringify(src), before);
    assert.equal(page.PAGES.Q32.read({ kit, plugin: null }).face, 'absent');
    const registry = read('player-page-registry.js');
    assert.match(registry, /mg: \{/);
    assert.match(registry, /LonShaMigrationWizardPage/);
    assert.match(registry, /migration-wizard-page\.js/);
    assert.ok(registry.includes("'av', 'mg'"));
    const manifest = JSON.parse(read('manifest.json'));
    assert.ok(manifest.extra_js.includes('migration-wizard-page.js'));
});