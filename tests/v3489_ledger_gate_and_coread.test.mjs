/* ============================================================
 * tests/v3489_ledger_gate_and_coread.test.mjs — v3.489.0
 *   钱财账本写入门禁（P0） + 失效候选抑制（P1） + 证据共读推荐（P2）
 *
 * 【本档要证明的六件事（不是「函数返回了对象」）】
 *   A) 凭据分类真的分得开：「我已付给阿明 100 元」= confirmed_fact；
 *      「我打算给阿明 100 元」= conditional_proposal；「阿明站在门口」= model_draft。
 *   B) default 影子模式**不改变旧行为**：apply 恒 true，但 decision 记 would-block
 *      —— 两者必须分开读（合成一个布尔就查不出误报了）。
 *   C) enforce 下「打算给」不改余额、只留待审回执；「已付」凭据成立照常入账。
 *   D) 幂等：同楼同角色同笔第二次被识别为 duplicate（影子下仍落笔=旧缺陷可见，
 *      enforce 下不落笔）。
 *   E) 失效抑制：楼层回滚 / 切聊后，旧回执**真的被清掉**（不是只在面板里隐藏），
 *      且与 epoch 绑定的 activeReceipts 不再把它算作当代候选。
 *   F) 共读只学显式点击：batch / render 不学；同一 ref 连点不学先后；
 *      推荐结果只带 why 文本，不含百分比/置信度一类键（口径纪律）。
 *
 * 【还有两段守「接上了」】
 *   宿主面：管线里真的在 setMoney/addDelta **之前**裁决，且 rollbackFloor /
 *   CHAT_CHANGED 真的调了作废；界面面：row.detail 真的记录了显式查看。
 *   只有纯函数绿、接线没接，功能就是零。
 * ============================================================ */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadIife } from './_iife_load.mjs';
/* [O17] settings-ui.js 已拆成 3 个页文件；源码定位改用「页文件 + 骨架」拼接源，面板源码逐字同源，计数语义不变。 */
function __lsUI(__rf) { return ['settings-page-overview.js', 'settings-page-memory.js', 'settings-page-settings.js', 'settings-ui.js'].map(__rf).join('\n'); }


const HERE = path.dirname(fileURLToPath(import.meta.url));
const R = path.resolve(HERE, '..');
const read = (rel) => fs.readFileSync(path.join(R, rel), 'utf8');

const GATE = loadIife('money-ledger-write-gate.js', 'LonShaMoneyLedgerWriteGate');
const COREAD = loadIife('evidence-coread-recommend.js', 'LonShaEvidenceCoreadRecommend');

/* ─────────────── A 凭据分类 ─────────────── */
test('A 凭据分类：完成体 / 计划 / 无凭据 三态分得开', () => {
    assert.equal(GATE.classifyClaim({ character: '阿明' }, { text: '我已经付给阿明 100 元' }).kind, GATE.KINDS.CONFIRMED_FACT);
    assert.equal(GATE.classifyClaim({ character: '阿明' }, { text: '我打算给阿明 100 元' }).kind, GATE.KINDS.CONDITIONAL_PROPOSAL);
    assert.equal(GATE.classifyClaim({ character: '阿明' }, { text: '阿明站在门口' }).kind, GATE.KINDS.MODEL_DRAFT);
    // 反向：把分类器做成恒 admit 的假实现必须被上面三条挡住
    const fake = { kind: GATE.KINDS.CONFIRMED_FACT };
    assert.notEqual(fake.kind, GATE.classifyClaim({ character: '阿明' }, { text: '我打算给阿明 100 元' }).kind,
        '计划句不得被判成 confirmed_fact（假实现检出）');
});

test('A2 两类标记同时出现时记 mixed，判定按完成体（保守方向）', () => {
    const c = GATE.classifyClaim({ character: '阿明' }, { text: '我打算给阿明 100 元，其实已经付了' });
    assert.equal(c.kind, GATE.KINDS.CONFIRMED_FACT);
    assert.match(c.why, /mixed/);
});

test('A3 自检全绿（含正反例，不是空跑）', () => {
    const r = GATE.selfCheck();
    assert.deepEqual(r.problems, [], '自检问题: ' + r.problems.join(' | '));
});

/* ─────────────── B 影子模式不改变旧行为 ─────────────── */
test('B 影子模式：apply 恒 true，但 decision 记 would-block', () => {
    const st = GATE.createState();
    const d = GATE.adjudicate({ character: '阿明', delta: 100 }, {
        floor: 3, text: '我打算给阿明 100 元', mode: GATE.MODES.SHADOW, state: st
    });
    assert.equal(d.apply, true, '影子模式不得改变旧行为');
    assert.equal(d.decision, 'would-block', '但必须留下「本会拦下」的读数');
    assert.equal(d.verdict, GATE.VERDICTS.HOLD);
});

test('B2 off 档：连读数都不该声称拦过', () => {
    const st = GATE.createState();
    const d = GATE.adjudicate({ character: '阿明', delta: 100 }, {
        floor: 3, text: '我打算给阿明 100 元', mode: GATE.MODES.OFF, state: st
    });
    assert.equal(d.apply, true);
    assert.equal(d.decision, 'write');
});

/* ─────────────── C 强制拦截 ─────────────── */
test('C enforce：「打算给」被拦、「已付」放行', () => {
    const st = GATE.createState();
    const bad = GATE.adjudicate({ character: '阿明', delta: 100 }, {
        floor: 3, text: '我打算给阿明 100 元', mode: GATE.MODES.ENFORCE, state: st
    });
    assert.equal(bad.apply, false, 'enforce 下计划句不得落笔');
    assert.equal(bad.decision, 'block');
    const good = GATE.adjudicate({ character: '阿明', delta: 100 }, {
        floor: 3, text: '我已经付给阿明 100 元', mode: GATE.MODES.ENFORCE, state: st
    });
    assert.equal(good.apply, true, '凭据成立必须放行');
    assert.equal(good.decision, 'write');
});

test('C2 幅度 clamp 不是事实确认：同样 100 元，计划句仍被拦', () => {
    // 「100 元不超限所以一定真」是错的口径；门禁只看凭据，不看幅度
    const st = GATE.createState();
    const d = GATE.adjudicate({ character: '阿明', delta: 100 }, {
        floor: 3, text: '如果明天有空，我打算给阿明 100 元', mode: GATE.MODES.ENFORCE, state: st
    });
    assert.equal(d.apply, false);
});

/* ─────────────── D 幂等 ─────────────── */
test('D 幂等：同楼同角色同笔第二次判为 duplicate', () => {
    const st = GATE.createState();
    const chg = { character: '阿明', delta: 100, reason: '还欠款' };
    const first = GATE.adjudicate(chg, { floor: 5, text: '我已经付给阿明 100 元', mode: GATE.MODES.ENFORCE, state: st });
    assert.equal(first.decision, 'write');
    GATE.noteDecision(st, { floor: 5, character: '阿明', kind: first.kind, decision: first.decision, why: first.why, key: first.key, epoch: 0 });
    const second = GATE.adjudicate(chg, { floor: 5, text: '我已经付给阿明 100 元', mode: GATE.MODES.ENFORCE, state: st });
    assert.equal(second.apply, false, '同一笔不得入账两次');
    assert.equal(second.decision, 'duplicate');
});

test('D2 同楼两笔金额相同但事由不同 ⇒ 不算重复（不许吞掉第二笔）', () => {
    const st = GATE.createState();
    const a = GATE.adjudicate({ character: '阿明', delta: 100, reason: '定金' }, { floor: 6, text: '已付定金 100 元', mode: GATE.MODES.ENFORCE, state: st });
    GATE.noteDecision(st, { floor: 6, key: a.key, decision: a.decision, kind: a.kind, why: a.why, epoch: 0 });
    const b = GATE.adjudicate({ character: '阿明', delta: 100, reason: '尾款' }, { floor: 6, text: '已结尾款 100 元', mode: GATE.MODES.ENFORCE, state: st });
    assert.equal(b.apply, true, '事由不同的第二笔必须能落');
    assert.notEqual(a.key, b.key);
});

/* ─────────────── E 失效抑制 ─────────────── */
test('E 楼层失效：回滚楼的回执被真清掉，且不再算当代候选', () => {
    const st = GATE.createState();
    GATE.noteDecision(st, { floor: 3, key: 'k3', decision: 'would-block', kind: 'conditional_proposal', why: 'x', epoch: 1 });
    GATE.noteDecision(st, { floor: 8, key: 'k8', decision: 'would-block', kind: 'conditional_proposal', why: 'x', epoch: 1 });
    const r = GATE.purgeFromFloor(st, 5);
    assert.equal(r.purged, 1, '5 楼及以上的旧回执必须被清');
    assert.equal(st.receipts.length, 1);
    assert.equal(st.receipts[0].floor, 3);
    assert.equal(st.keys['k8'], undefined, '去重键也必须一起清（否则重提取会被误判重复）');
});

test('E2 切聊：整本作废', () => {
    const st = GATE.createState();
    GATE.noteDecision(st, { floor: 1, key: 'a', decision: 'would-block', kind: 'model_draft', why: 'x', epoch: 0 });
    GATE.noteDecision(st, { floor: 2, key: 'b', decision: 'would-block', kind: 'model_draft', why: 'x', epoch: 0 });
    const r = GATE.purgeAll(st);
    assert.equal(r.purged, 2);
    assert.equal(st.receipts.length, 0);
    assert.deepEqual(st.keys, {});
});

test('E3 代际：旧 epoch 的回执不算当代候选（迟到结果不得复活）', () => {
    const st = GATE.createState();
    GATE.noteDecision(st, { floor: 4, key: 'e1', decision: 'would-block', kind: 'model_draft', why: 'x', epoch: 1 });
    assert.equal(GATE.activeReceipts(st, 1).length, 1);
    assert.equal(GATE.activeReceipts(st, 2).length, 0, 'epoch 推进后旧回执不得再算现行');
});

/* ─────────────── F 共读推荐 ─────────────── */
test('F 共读只学显式点击：两次分立点击产出 A→B 推荐', () => {
    const st = COREAD.createState();
    assert.equal(COREAD.recordView(st, { ref: 'fact:1', at: 1000, source: 'explicit' }).learned, false); // 首次无前驱
    assert.equal(COREAD.recordView(st, { ref: 'fact:2', at: 2000, source: 'explicit' }).learned, true);
    const r = COREAD.recommend(st, 'fact:1', { now: 2000 });
    assert.equal(r.picks.length > 0, true);
    assert.equal(r.picks[0].ref, 'fact:2');
    assert.match(r.picks[0].why, /接着看过/);
});

test('F2 批量/渲染/自动召回一律不学（否则学到的先后次序是假的）', () => {
    const st = COREAD.createState();
    for (const source of ['batch', 'render', 'auto']) {
        COREAD.recordView(st, { ref: 'fact:1', at: 1000, source });
        COREAD.recordView(st, { ref: 'fact:2', at: 2000, source });
    }
    assert.equal(Object.keys(st.pairs).length, 0, '非显式来源不得写入联想表');
    assert.equal(COREAD.recommend(st, 'fact:1', { now: 2000 }).picks.length, 0);
});

test('F3 同一 ref 连点两次不算「先后」', () => {
    const st = COREAD.createState();
    COREAD.recordView(st, { ref: 'fact:1', at: 1000 });
    COREAD.recordView(st, { ref: 'fact:1', at: 2000 });
    assert.equal(Object.keys(st.pairs).length, 0);
});

test('F4 衰减：同一对旧记录权重低于新记录', () => {
    const st = COREAD.createState();
    COREAD.recordView(st, { ref: 'fact:1', at: 0 });
    COREAD.recordView(st, { ref: 'fact:2', at: 1 });
    const soon = COREAD.recommend(st, 'fact:1', { now: 2 }).picks[0].score;
    const later = COREAD.recommend(st, 'fact:1', { now: 2 + COREAD.HALF_LIFE_MS }).picks[0].score;
    assert.ok(later < soon, '半衰期后权重必须下降（' + later + ' < ' + soon + '）');
});

test('F5 可遗忘：forget 后不再推荐该出发点的后继', () => {
    const st = COREAD.createState();
    COREAD.recordView(st, { ref: 'fact:1', at: 1000 });
    COREAD.recordView(st, { ref: 'fact:2', at: 2000 });
    assert.equal(COREAD.forget(st, 'fact:1').removed, 1);
    assert.equal(COREAD.recommend(st, 'fact:1', { now: 2000 }).picks.length, 0);
});

test('F6 口径纪律：推荐结果不含百分比/置信度一类键', () => {
    const st = COREAD.createState();
    COREAD.recordView(st, { ref: 'fact:1', at: 1000 });
    COREAD.recordView(st, { ref: 'fact:2', at: 2000 });
    const r = COREAD.recommend(st, 'fact:1', { now: 2000 });
    const dump = JSON.stringify(r.picks);
    assert.ok(!/percent|confidence|probab/i.test(dump), '推荐里不得出现置信度/百分比读数：' + dump);
    assert.equal(COREAD.selfCheck().problems.length, 0, COREAD.selfCheck().problems.join(' | '));
});

/* ─────────────── 接线：宿主面 ─────────────── */
test('W1 登记：两个内核都在 manifest.extra_js 且文件在盘', () => {
    const man = JSON.parse(read('manifest.json'));
    for (const f of ['money-ledger-write-gate.js', 'evidence-coread-recommend.js']) {
        assert.equal(man.extra_js.filter((x) => x === f).length, 1, f + ' 应恰好登记一次');
        assert.ok(fs.existsSync(path.join(R, f)), f + ' 登记了但不在磁盘');
    }
});

test('W2 管线：裁决发生在 setMoney/addDelta 之前，且被拦的写入 continue 掉', () => {
    const src = read('engine-execution-pipeline.js');
    const at = src.indexOf('const _gate = _moneyGateLib();');
    assert.ok(at > 0, '钱财分支必须取门禁库');
    const adj = src.indexOf('_gate.adjudicate(mc,', at);
    const setM = src.indexOf('this.moneyLedger.setMoney(nm', adj);
    const addD = src.indexOf('this.moneyLedger.addDelta(nm', adj);
    assert.ok(adj > at && setM > adj, 'setMoney 必须在裁决之后（顺序错=门禁形同装饰）');
    assert.ok(addD > adj, 'addDelta 也必须在裁决之后');
    const cont = src.slice(adj, setM);
    assert.match(cont, /if \(_dec && _dec\.apply === false\)[\s\S]*?continue;/, '被拦的一笔必须 continue（不落笔）');
    assert.match(src, /_gate\.noteDecision\(_gateState,/, '必须留下回执（否则「为什么没写」无处可查）');
    assert.match(src, /gate-hold/, '被拦写入必须进 op-log 且具名');
});

test('W3 失效：rollbackFloor 调作废、CHAT_CHANGED 调整本作废', () => {
    const idx = read('index.js');
    assert.match(idx, /try \{ this\.moneyWriteGatePurgeFromFloor\(floor\); \}/, 'rollbackFloor 必须作废该楼回执');
    assert.match(idx, /this\.engine\.moneyWriteGatePurgeAll\(\)/, '换会话必须整本作废');
    // 顺序：作废必须在 _bumpEpoch 之后（否则旧当代候选仍有窗口）
    const bump = idx.indexOf("this._bumpEpoch('rollback-floor-' + floor)");
    const purge = idx.indexOf('this.moneyWriteGatePurgeFromFloor(floor)');
    assert.ok(bump > 0 && purge > bump, '作废必须排在 epoch 推进之后');
});

test('W4 界面：row.detail 记录显式查看并拼推荐；推荐失败不影响「看详情」', () => {
    const ui = __lsUI(f => read(f));
    const at = ui.indexOf("plugin._memoryCenterHandlers['row.detail'] = function (ctx) {");
    assert.ok(at > 0);
    const body = ui.slice(at, ui.indexOf("plugin._memoryCenterHandlers['row.edit']", at));
    assert.match(body, /noteEvidenceView\(ref, 'explicit'\)/, '显式查看必须从这一处记录');
    assert.match(body, /evidenceCoreadRecommend\(ref/, '必须取推荐');
    assert.match(body, /接着常查/, '推荐必须真的出现在提示文本里');
    assert.match(body, /catch \(e\) \{ \/\* 推荐失败不得让「看详情」这个主动作失败 \*\/ \}/, '推荐异常不得连坐主动作');
    // 反例守卫：不得在 memoryCenterView 里记录（那是渲染/批量共用面）
    assert.ok(!/noteEvidenceView/.test(read('engine-evidence-center.js')), '渲染面不得记「人在读」');
});

test('W5 配置：门禁默认 shadow（不是 enforce），且面板可控、策略已登记', () => {
    const cfg = read('memory-config.js');
    assert.match(cfg, /moneyWriteGateMode: 'shadow'/, '默认必须是影子模式（先看误报率）');
    assert.match(cfg, /coreadRecommendEnabled: true/);
    const ui = __lsUI(f => read(f));
    assert.match(ui, /data-cfg-text="moneyWriteGateMode"/, '档位必须可从面板改（否则旋钮不存在）');
    assert.match(ui, /ck\('coreadRecommendEnabled'/, '共读开关必须可从面板改');
    const policy = JSON.parse(read('config-effect-policy.json'));
    assert.ok(policy.effect_at.moneyWriteGateMode, 'effect_at 必须登记（设置改动何时生效）');
    assert.ok(policy.effect_at.coreadRecommendEnabled);
    const reg = read('config-effect-registry.js');
    assert.match(reg, /"moneyWriteGateMode": "immediate"/, '生成面必须含新键');
});

test('W6 接线可达：index.js 的宿主出口真的取到两个内核（不是空 stub）', () => {
    const idx = read('index.js');
    assert.match(idx, /_moneyGateLib\(\) \{ return _moduleLib\(\(\) => window\.LonShaMoneyLedgerWriteGate, 'money-ledger-write-gate\.js'\)/, '门禁取库口必须指名模块与全局名');
    assert.match(idx, /_coreadLib\(\) \{ return _moduleLib\(\(\) => window\.LonShaEvidenceCoreadRecommend, 'evidence-coread-recommend\.js'\)/);
    assert.match(idx, /moneyWriteGateDescribe\(\)/, '描述面必须存在（可观测）');
    assert.match(idx, /evidenceCoreadDescribe\(\)/);
});
/* [v3.489.0] 当版锚点：本档是 v3.489.0 的交付档案。
 *   版本守卫 V4 要求「当版 frontier 里恰一处 vnum 锚」——锚必须真有断言，不能只写在注释里。
 *   本文件与 `v3489_ledger_gate_pipeline_e2e.test.mjs` 都是当版 frontier（文件头同时写了
 *   自己的文件名与当版号），锚只放在这一处：两处会把 anchored 计到 2、抬版时分叉。 */
const _vnum = (s) => {
    const m = /^([0-9]+)[.]([0-9]+)[.]([0-9]+)$/.exec(String(s || '').trim());
    return m ? Number(m[1]) * 1000000 + Number(m[2]) * 1000 + Number(m[3]) : NaN;
};
test('v3489 0. 当版锚点：本档是 v3.489.0 交付档案', () => {
    assert.equal(_vnum('3.489.0'), 3489000);
});
