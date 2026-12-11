// tests/v4201_l30_ca10_config_effect.test.mjs - L30-CA10 配置生效时机（玩家面）
// 1) 登记面与档位闭集；2) 改动分组；3) 未登记 ≠ 立即生效；
// 4) 去重是判据；5) 明细截断留痕；6) 局限自陈 + 动作与落盘。
// 纪律：分组/label 全部走 config-effect-registry.js，页面不另写一份。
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
        if (!win[globalName] && mod.exports && mod.exports[globalName]) win[globalName] = mod.exports[globalName];
        if (!win[globalName] && mod.exports && typeof mod.exports === 'object') win[globalName] = mod.exports;
        assert.ok(win[globalName], file + ' 必须挂上全局 ' + globalName);
    }
    return win;
}
function load(withReg = true) {
    const files = [
        ['player-page-kit.js', 'LonShaPlayerPageKit'],
        ['player-faces-store.js', 'LonShaPlayerFacesStore']
    ];
    if (withReg) files.push(['config-effect-registry.js', 'LonShaMemoryConfigEffects']);
    files.push(['config-effect-page.js', 'LonShaConfigEffectPage']);
    return makeWin(files);
}
/* 可控登记表：EFFECT_AT / LABELS / getEffectAt / buildEffectFeedback 都能单独拨。 */
function fakeReg(opts) {
    const o = opts || {};
    const map = o.map || { apiUrl: 'immediate', lonshaRules: 'next-turn', preferModuleFiles: 'next-session' };
    const labels = 'labels' in o ? o.labels : { immediate: '已生效', 'next-turn': '下一轮生成生效', 'next-session': '重开对话后生效' };
    const reg = {
        EFFECT_AT: map,
        LABELS: labels,
        getEffectAt(key) { return map[key] || null; }
    };
    if (o.noBuilder !== true) {
        reg.buildEffectFeedback = o.builder || function (keys) {
            const groups = { immediate: [], 'next-turn': [], 'next-session': [] };
            for (const k of Array.isArray(keys) ? keys : []) {
                const at = map[k];
                if (at && groups[at] && !groups[at].includes(k)) groups[at].push(k);
            }
            return Object.keys(groups).filter((at) => groups[at].length).map((at) => ({ effect_at: at, label: labels[at], keys: groups[at].slice() }));
        };
    }
    return reg;
}
const view = (win, env) => win.LonShaConfigEffectPage.buildView(env);

/* ---------------- A 登记面 ---------------- */
test('A1: 真表 230 键，三档 203/24/3，档位全在闭集内', () => {
    const win = load();
    const v = view(win, { plugin: {}, changedKeys: [] });
    assert.equal(v.sections.registry.state, 'ok');
    assert.equal(v.sections.registry.total, '230');
    assert.equal(v.summary.immediate, '203');
    assert.equal(v.summary.nextTurn, '24');
    assert.equal(v.summary.nextSession, '3');
    assert.deepEqual(v.sections.registry.bogus, []);
    assert.match(v.sections.registry.text, /三档齐备/);
});
test('A2: 出现第四种档位 -> error + 「这是登记残缺」', () => {
    const win = load();
    const reg = fakeReg({ map: { apiUrl: 'immediate', weirdKey: 'next-decade' } });
    const v = view(win, { plugin: {}, registry: reg, changedKeys: [] });
    assert.equal(v.sections.registry.state, 'error');
    assert.equal(v.sections.registry.why, 'bogus-effect');
    assert.match(v.sections.registry.text, /登记残缺/);
    assert.doesNotMatch(v.sections.registry.text, /三档齐备/);
    assert.equal(v.face, 'error');
    assert.ok(v.blockers.some((b) => /登记表本身有问题/.test(b)));
});
test('A3: LABELS 缺一档 -> error + 页面不猜 label', () => {
    const win = load();
    const reg = fakeReg({ labels: { immediate: '已生效', 'next-turn': '下一轮生成生效' } });
    const v = view(win, { plugin: {}, registry: reg, changedKeys: [] });
    assert.equal(v.sections.registry.state, 'error');
    assert.equal(v.sections.registry.why, 'label-missing');
    assert.match(v.sections.registry.text, /不猜档位的人话/);
});
test('A4: 登记模块缺席 -> absent + module-absent（不当成「全部立即生效」）', () => {
    const win = load(false);
    const v = view(win, { plugin: {}, changedKeys: [] });
    assert.equal(v.face, 'absent');
    assert.equal(v.sections.registry.why, 'module-absent');
    assert.match(v.sections.registry.text, /不.*把「读不到登记」当成「所有配置都立即生效」/);
});

/* ---------------- B 改动分组 ---------------- */
test('B1: 三个键落三档，label 取自内核', () => {
    const win = load();
    const v = view(win, { plugin: {}, changedKeys: ['apiUrl', 'lonshaRules', 'preferModuleFiles'] });
    assert.equal(v.face, 'ok');
    const byAt = {};
    v.sections.feedback.rows.forEach((r) => { byAt[r.at] = r; });
    assert.equal(byAt.immediate.count, '1');
    assert.equal(byAt.immediate.label, '已生效');
    assert.equal(byAt['next-turn'].count, '1');
    assert.equal(byAt['next-turn'].label, '下一轮生成生效');
    assert.equal(byAt['next-session'].count, '1');
    assert.equal(byAt['next-session'].label, '重开对话后生效');
    assert.match(byAt['next-session'].note, /重开对话/);
});
test('B2: 未登记键单列，且写着「未登记 ≠ 立即生效」', () => {
    const win = load();
    const v = view(win, { plugin: {}, changedKeys: ['apiUrl', 'noSuchKey'] });
    assert.deepEqual(v.sections.feedback.unknown, ['noSuchKey']);
    assert.match(v.sections.feedback.text, /未登记 ≠ 立即生效/);
    const imm = v.sections.feedback.rows.find((r) => r.at === 'immediate');
    assert.equal(imm.count, '1', '未登记键不得混进 immediate');
    assert.ok(v.warnings.some((w) => /未登记/.test(w)));
});
test('B3: 去重是判据：同键三次 -> 输入 3 / 去重 1 / 重复 2', () => {
    const win = load();
    const v = view(win, { plugin: {}, changedKeys: ['apiUrl', 'apiUrl', 'apiUrl'] });
    assert.equal(v.sections.feedback.inputCount, '3');
    assert.equal(v.sections.feedback.unique, '1');
    assert.equal(v.sections.feedback.dupes, '2');
    assert.match(v.sections.feedback.text, /其中有 2 个重复/);
    assert.ok(v.warnings.some((w) => /重复键/.test(w)));
});
test('B4: 空档写「这一档没有改动（不是读取失败）」', () => {
    const win = load();
    const v = view(win, { plugin: {}, changedKeys: ['apiUrl'] });
    const nt = v.sections.feedback.rows.find((r) => r.at === 'next-turn');
    assert.equal(nt.count, '0');
    assert.match(nt.note, /这一档没有改动/);
    assert.match(nt.note, /不是读取失败/);
});
test('B5: 没有 changedKeys -> 反馈栏 empty，但整页不失明（登记面照样可查）', () => {
    const win = load();
    const v = view(win, { plugin: {}, changedKeys: [] });
    assert.equal(v.sections.feedback.state, 'empty');
    assert.equal(v.sections.feedback.why, 'no-changed-keys');
    assert.equal(v.face, 'ok', '缺席不得读成否定');
    assert.match(v.sections.feedback.text, /不猜你改了什么/);
    assert.equal(v.sections.registry.total, '230');
});

/* ---------------- C 明细 ---------------- */
test('C1: 默认每档 20 个 -> 截断要留痕', () => {
    const win = load();
    const v = view(win, { plugin: {}, changedKeys: ['apiUrl'] });
    assert.ok(Number(v.sections.detail.truncated) > 0);
    assert.match(v.sections.detail.text, /还有 \d+ 个没列出/);
    assert.match(v.sections.detail.text, /截断要留痕/);
    assert.ok(v.warnings.some((w) => /明细截断/.test(w)));
});
test('C2: 放大 detailLimit -> 没有截断', () => {
    const win = load();
    const v = view(win, { plugin: {}, changedKeys: ['apiUrl'], detailLimit: 1000 });
    assert.equal(v.sections.detail.truncated, '0');
    assert.match(v.sections.detail.text, /没有截断/);
});
test('C3: 明细行带档位人话（不是原值）', () => {
    const win = load();
    const v = view(win, { plugin: {}, changedKeys: ['apiUrl'] });
    const row = v.sections.detail.rows.find((r) => r.key === 'lonshaRules');
    assert.equal(row.at, '下一轮生成生效');
});

/* ---------------- D 局限与结构 ---------------- */
test('D1: 局限自陈：GENERATED 且明确「无法核对同源」', () => {
    const win = load();
    const v = view(win, { plugin: {}, changedKeys: ['apiUrl'] });
    assert.match(v.sections.limit.text, /GENERATED/);
    assert.match(v.sections.limit.text, /没有能力核对它与当下的 ConfigManager 是否同源/);
    assert.match(v.sections.limit.text, /别手改这张表/);
});
test('D2: 内核没有 buildEffectFeedback -> error + no-builder（页面不自己分组）', () => {
    const win = load();
    const reg = fakeReg({ noBuilder: true });
    const v = view(win, { plugin: {}, registry: reg, changedKeys: ['apiUrl'] });
    assert.equal(v.sections.feedback.state, 'error');
    assert.equal(v.sections.feedback.why, 'no-builder');
    assert.match(v.sections.feedback.text, /不自己分组/);
    assert.equal(v.face, 'error');
});
test('D3: 分组抛错 -> builder-threw（不静默吞掉）', () => {
    const win = load();
    const reg = fakeReg({ builder: () => { throw new Error('boom'); } });
    const v = view(win, { plugin: {}, registry: reg, changedKeys: ['apiUrl'] });
    assert.equal(v.sections.feedback.state, 'error');
    assert.equal(v.sections.feedback.why, 'builder-threw');
    assert.match(v.sections.feedback.text, /boom/);
});

/* ---------------- E 动作与落盘 ---------------- */
test('E1: save-snapshot 落盘 Q46（含未登记与重复数）', async () => {
    const win = load();
    const writes = [];
    win.LonShaPlayerFacesStore = { write: (p, i, payload) => { writes.push({ i, payload }); return Promise.resolve({ ok: true, persisted: true }); } };
    const r = await win.LonShaConfigEffectPage.PAGES.Q46.run({}, 'save-snapshot', { plugin: {}, changedKeys: ['apiUrl', 'apiUrl', 'zzz'] });
    assert.equal(r.ok, true);
    assert.equal(writes[0].i, 'Q46');
    assert.equal(writes[0].payload.snapshot.total, '230');
    assert.equal(writes[0].payload.snapshot.unique, '2');
    assert.equal(writes[0].payload.snapshot.dupes, '1');
    assert.equal(writes[0].payload.snapshot.unknown, '1');
});
test('E2: save-export 落盘导出文本字节数', async () => {
    const win = load();
    const writes = [];
    win.LonShaPlayerFacesStore = { write: (p, i, payload) => { writes.push({ i, payload }); return Promise.resolve({ ok: true, persisted: true }); } };
    const r = await win.LonShaConfigEffectPage.PAGES.Q46.run({}, 'save-export', { plugin: {}, changedKeys: ['apiUrl'] });
    assert.equal(r.ok, true);
    assert.ok(writes[0].payload.export.bytes > 0);
    assert.equal(writes[0].payload.export.total, '230');
});
test('E3: 没有 store -> store-absent（不谎称已存）', async () => {
    const win = load();
    delete win.LonShaPlayerFacesStore;
    const r = await win.LonShaConfigEffectPage.PAGES.Q46.run({}, 'save-snapshot', { plugin: {}, changedKeys: ['apiUrl'] });
    assert.equal(r.ok, false);
    assert.equal(r.persisted, false);
    assert.equal(r.reason, 'store-absent');
});
test('E4: 登记表破损时动作被 blocked（不拿脏表落盘）', async () => {
    const win = load();
    const writes = [];
    win.LonShaPlayerFacesStore = { write: (p, i, payload) => { writes.push({ i, payload }); return Promise.resolve({ ok: true, persisted: true }); } };
    const reg = fakeReg({ map: { apiUrl: 'someday' } });
    const r = await win.LonShaConfigEffectPage.PAGES.Q46.run({}, 'save-snapshot', { plugin: {}, registry: reg, changedKeys: ['apiUrl'] });
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'blocked');
    assert.equal(writes.length, 0);
});
test('E5: 未知动作 -> unknown-action', async () => {
    const win = load();
    const r = await win.LonShaConfigEffectPage.PAGES.Q46.run({}, 'nope', { plugin: {}, changedKeys: ['apiUrl'] });
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'unknown-action');
});
test('E6: 页面登记 Q46 / L30-CA10，模型过骨架校验且两个动作', () => {
    const win = load();
    const page = win.LonShaConfigEffectPage.PAGES.Q46;
    assert.equal(page.id, 'Q46');
    assert.equal(page.title, '配置生效时机');
    assert.equal(page.plan, 'L30-CA10');
    const m = page.read({ kit: win.LonShaPlayerPageKit, plugin: {}, changedKeys: ['apiUrl'] });
    assert.equal(m.face, 'ok');
    assert.deepEqual(win.LonShaPlayerPageKit.judgeModel(m), []);
    assert.deepEqual(m.actions.map((a) => a.id), ['save-snapshot', 'save-export']);
});

/* ---------------- F 负控制 ---------------- */
test('F1: 页面不自己抄一份登记表（键名只在内核里）', () => {
    const src = read('config-effect-page.js');
    assert.doesNotMatch(src, /lonshaRules|preferModuleFiles|vectorTopK/);
    assert.match(src, /buildEffectFeedback\(/);
});
test('F2: 页面不写 localStorage（落盘只走 PlayerFacesStore）', () => {
    const src = read('config-effect-page.js');
    assert.doesNotMatch(src, /localStorage\s*[.[]/);
    assert.match(src, /LonShaPlayerFacesStore/);
});