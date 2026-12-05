/* ============================================================
 * tests/nde-advisory-compass.test.mjs — NDE 零剧透导演罗盘（缝合）
 * ------------------------------------------------------------
 * 钉 nde-advisory-compass.js 的四条承重纪律：
 * ① 玩家显式指令最高优先；② 0 条采纳正常、单轮最多 2 引子上屏；
 * ③ 零剧透守卫命中否定式点破则不注入；④ 连续高峰后插入喘息波谷。
 * 另钉四态不可混同（关掉/留白/有素材/无素材）与纯函数性。
 * ============================================================ */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const M = require('../nde-advisory-compass.js');

function state(overrides) {
    const s = {
        enabled: true,
        chatBindingKey: 'chat-42',
        macro: {
            initialized: true,
            arcWave: { tidalPhase: 'seeding', volumeNumber: 3, volumeTitle: '风起' },
            sparks: [
                { id: 'sp1', status: 'available', onstage_spark: '旧账要浮出来', urgency: 'ready', shownCount: 0, engagement: 'load_bearing', trigger_hint: '两人独处' },
                { id: 'sp2', status: 'available', onstage_spark: '一封未寄的信', urgency: 'brewing', shownCount: 0, engagement: 'ambient', trigger_hint: '翻抽屉' }
            ],
            clocks: []
        },
        micro: { nextD0Action: 'idle', turnsSinceBrain: 0 }
    };
    if (overrides) Object.assign(s, overrides);
    return s;
}

test('A1 关掉与未初始化与留白，三态都产出空且不混同', () => {
    const off = state(); off.enabled = false;
    assert.deepEqual(M.compileAdvisoryCompass(off), { d0Text: '', selectedSparkIds: [] });
    const uninit = state(); uninit.macro.initialized = false;
    assert.deepEqual(M.compileAdvisoryCompass(uninit), { d0Text: '', selectedSparkIds: [] });
    const blank = state(); blank.micro.nextD0Action = 'keep_blank';
    assert.deepEqual(M.compileAdvisoryCompass(blank), { d0Text: '', selectedSparkIds: [] });
});

test('A2 有素材：承重引子优先，产出带 mode 标签的 advisory 文本', () => {
    const r = M.compileAdvisoryCompass(state());
    assert.deepEqual(r.selectedSparkIds, ['sp1']);
    assert.ok(r.d0Text.includes('advisory_compass'));
    assert.ok(r.d0Text.includes('旧账要浮出来'));
    assert.ok(r.d0Text.includes('0条采用完全正常'));
});

test('A3 单轮最多 2 条引子（partner 活跃且久未点火时降为 1 条）', () => {
    const r = M.compileAdvisoryCompass(state());
    assert.ok(r.selectedSparkIds.length <= 2);
    const quiet = state();
    quiet.macro.sparks = [
        { id: 'a', status: 'available', onstage_spark: '甲', urgency: 'casual', shownCount: 0, engagement: 'ambient', trigger_hint: 'x' },
        { id: 'b', status: 'available', onstage_spark: '乙', urgency: 'casual', shownCount: 0, engagement: 'ambient', trigger_hint: 'x' }
    ];
    assert.equal(M.compileAdvisoryCompass(quiet).selectedSparkIds.length, 2);
    quiet.micro.turnsSinceBrain = 1;
    assert.equal(M.compileAdvisoryCompass(quiet, { partnerActive: true }).selectedSparkIds.length, 1);
    const engaged = state();
    engaged.micro.turnsSinceBrain = 2;
    assert.equal(M.compileAdvisoryCompass(engaged, { partnerActive: true }).selectedSparkIds.length, 1);
});

test('A4 玩家显式导演指令最高优先（文本里出现顺从声明）', () => {
    const r = M.compileAdvisoryCompass(state(), { hasExplicitDirectorNote: true });
    assert.ok(r.d0Text.includes('玩家本轮显式指令最高优先'));
});

test('A5 零剧透守卫：否定式点破措辞整条不注入，正向边界照常注入', () => {
    const s = state();
    s.macro.arcWave.nonSpoilerGuard = '严禁点破凶手身份';
    assert.ok(!M.compileAdvisoryCompass(s).d0Text.includes('严禁点破凶手身份'));
    const ok = state();
    ok.macro.arcWave.nonSpoilerGuard = '保持陌生感，别急着交底';
    assert.ok(M.compileAdvisoryCompass(ok).d0Text.includes('保持陌生感'));
});

test('A6 连续三轮高峰触发喘息，普通轮次不插', () => {
    const s = state();
    s.micro.tensionHistory = [{ level: 'peak' }, { level: 'friction' }, { level: 'peak' }];
    assert.ok(M.compileAdvisoryCompass(s).d0Text.includes('喘息波谷'));
    const calm = state();
    calm.micro.tensionHistory = [{ level: 'seeding' }, { level: 'rising' }, { level: 'aftermath' }];
    assert.ok(!M.compileAdvisoryCompass(calm).d0Text.includes('喘息波谷'));
});

test('A7 detectExplicitDirectorNote 认 <<<>>> 与 OOC/导演前缀', () => {
    assert.equal(M.detectExplicitDirectorNote('<<<\n这段照我写的来\n>>>'), true);
    assert.equal(M.detectExplicitDirectorNote('(OOC) 换个场景'), true);
    assert.equal(M.detectExplicitDirectorNote('【导演】重来'), true);
    assert.equal(M.detectExplicitDirectorNote('普通的一句对白'), false);
    assert.equal(M.detectExplicitDirectorNote(''), false);
});

test('A8 createScopedBridgePayload 的 enabled 取决于 state.enabled 且 d0 非空', () => {
    const on = M.createScopedBridgePayload(state(), '指令正文');
    assert.equal(on.version, '5.0');
    assert.equal(on.enabled, true);
    assert.equal(on.d0, '指令正文');
    assert.equal(on.chatBindingKey, 'chat-42');
    assert.equal(typeof on.updatedAt, 'number');
    const off = state(); off.enabled = false;
    assert.equal(M.createScopedBridgePayload(off, '指令正文').enabled, false);
    assert.equal(M.createScopedBridgePayload(state(), '').enabled, false);
});

test('A9 纯函数：不改入参 state', () => {
    const s = state();
    const before = JSON.stringify(s);
    M.compileAdvisoryCompass(s, { hasExplicitDirectorNote: true });
    assert.equal(JSON.stringify(s), before);
});
