// tests/v347_hc_mechanics.test.mjs
// LonSha 记忆引擎 v3.47.0 黑科技缝合测试套件
// 涵盖：心理暗流日记（attitude/keyEvents/subjRelations）、睡眠周期归档式遗忘（含NaN修复）、
// 矛盾账本（真矛盾显式标注并存）、钱财账本（money/moneyLog）、剧情卡牌收集、持久化与回滚链路

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'fs';

const src = __hostSurface() + String.fromCharCode(10) + readFileSync(new URL('../memory-config.js', import.meta.url), 'utf8');
/* [v3.258.0 A1 第三刀] 三个生成侧派生系统（DiarySystem / ReflectionSystem / OutlineDirector）
 *   已外迁到 narrative-generators.js。本文件里「真源已随类搬家」的锚改读该模块的全文件文本；
 *   仍留在入口的锚继续读 src —— 两处读的都是各自真源，不是再拄一份副本。 */
const genSrc = readFileSync(new URL('../narrative-generators.js', import.meta.url), 'utf-8');
/* [A1] 账本类已抽为 memory-ledgers.js（index.js 不再声明）。
 *   本套件原用 index.js 文本抽取实现；抽走后改为真加载模块。
 *   三个真实依赖零实现：norm / "+"。 */
import { createRequire as __mkReq2 } from 'node:module';
const MLA = __mkReq2(import.meta.url)('../memory-ledgers.js');
import { createRequire as __mkReq } from 'node:module';
/* [v3.421.0] 宿主面合并读：index.js 的方法已大批外提到 engine-*.js / memory-core.js，
 *   入口只剩一行委派。只读入口的测试因此两重受害 ——
 *   ① 方法体根本不在入口里（断言找不到）；
 *   ② 抠出来的片段没有闭包作用域（_moduleLib / errLog …）→ ReferenceError。
 *   改读 hostSurface 的合并面（v3160/v3161/v3163 同一机制）。变量名与下游断言一字不改。
 *   顺序：入口在前、模块在后 —— 版本常量这类「以入口为准」的断言必须先命中入口；
 *   而入口里的单行委派体一律先剥掉，否则抽取助手取首次命中会抠到委派（只剩一句委托）。 */
import { hostSurface as __hostSurfaceRaw } from './_audit_lib.mjs';
import __hostPath from 'node:path';
import { fileURLToPath as __hostFu } from 'node:url';
/* 写成函数声明而不是 const 箭头：读取语句常落在文件前几行，而 import 段可能在它下面。
 *   声明提升是唯一与语句顺序无关的写法（const 会撞 TDZ，实测 4 档因此新红）。 */
function __hostSurface() {
    const __root = __hostFu(new URL('..', import.meta.url));
    const __face = __hostSurfaceRaw(__root, {
        fs: { readFileSync: readFileSync, existsSync: () => true },
        path: __hostPath,
    });
    /* 单行委派形如 `foo(a) { const M = _moduleLib(...); return M ? ... ; }` —— 从正文里**移走**。
     *   两行以上的委派很少，且那种形态抽取助手本来就抠不全，留给模块面兜。
     *   [v3.421.0] 但**不能丢弃**：一批「宿主出口各恰一处」的判据问的就是这些委派桩本身
     *   （`foo(...args) {` 只存在于入口的委派行里，模块面是 `function foo(engine, ...)`）。
     *   故剥下来的行收集到扫描面**最末**：抽取助手仍先命中模块面的真实现（委派在尾部），
     *   而字符串在场判据照旧命中。丢弃会让那批判据整片假红。 */
    const __deleg = [];
    const __squeeze = (raw) => raw.split(String.fromCharCode(10))
        .filter((ln) => {
            const __isDeleg = /^[ \t]*[_a-zA-Z$][\w$]*[ \t]*\(.*\)[ \t]*\{.*_moduleLib\(.*\}[ \t]*$/.test(ln);
            if (__isDeleg) __deleg.push(ln);
            return !__isDeleg;
        })
        .join(String.fromCharCode(10));
    return __face.files.map((f) => __squeeze(f.raw)).join(String.fromCharCode(10))
        + String.fromCharCode(10) + '// ==== 剥下的单行委派（入口原文，供「出口在场」判据） ====' + String.fromCharCode(10)
        + __deleg.join(String.fromCharCode(10));
}
const __require = __mkReq(import.meta.url);
const __fsReq = __require('fs');   // require 函数本身不带 readFileSync，先取 fs 模块
const __LR = __require('../ledger-replay.js');
const __ownerShift = (id) => { const o = (__LR.FLOOR_OWNERS || []).find(x => x.id === id); return (o && typeof o.shift === 'function') ? o.shift : null; };
const __ownerDrop = (id) => { const o = (__LR.FLOOR_OWNERS || []).find(x => x.id === id); return (o && typeof o.drop === 'function') ? o.drop : null; };
const __libSrc = (() => { try { return __fsReq.readFileSync(new URL('../ledger-replay.js', import.meta.url), 'utf8'); } catch (e) { return ''; } })();


function braceEnd(s, open) {
    let depth = 0;
    for (let i = open; i < s.length; i++) {
        const ch = s[i];
        if (ch === '{') depth++;
        else if (ch === '}') { depth--; if (depth === 0) return i; }
        else if (ch === "'" || ch === '"' || ch === '`') { const q = ch; i++; while (i < s.length && s[i] !== q) { if (s[i] === '\\') i++; i++; } }
        else if (ch === '/' && s[i + 1] === '/') { while (i < s.length && s[i] !== '\n') i++; }
    }
    return -1;
}
function extractClass(name) {
    const start = src.indexOf(`class ${name} {`);
    if (start < 0) throw new Error('missing class ' + name);
    const brace = src.indexOf('{', start);
    return src.slice(start, braceEnd(src, brace) + 1);
}
function extractFn(name) {
    const start = src.indexOf(`function ${name}(`);
    if (start < 0) throw new Error('missing fn ' + name);
    const brace = src.indexOf('{', start);
    return src.slice(start, braceEnd(src, brace) + 1);
}

test('=== 1. v3.47 静态锚点与版本检查 ===', () => {
    assert.match(src.match(/const VERSION = '([^']+)';/)?.[1] || '', /^3\.\d{2,}/, '版本号必须 >= 3.47.0');
    assert.ok(MLA.MoneyLedger, 'memory-ledgers.js 导出 MoneyLedger 钱财账本类');
    assert.ok(MLA.CardCollection, 'memory-ledgers.js 导出 CardCollection 剧情卡牌类');
    assert.ok(MLA.ConflictBook, 'memory-ledgers.js 导出 ConflictBook 矛盾账本类');
    assert.ok(src.includes('sleepCycle() {'), '必须声明 sleepCycle 睡眠周期方法');
    assert.ok(src.includes("this.moneyLedger = _newMemoryLedger('MoneyLedger');"), 'MemoryEngine 必须实例化 MoneyLedger');
    assert.ok(src.includes("this.cards = _newMemoryLedger('CardCollection');"), 'MemoryEngine 必须实例化 CardCollection');
    assert.ok(src.includes("this.conflicts = _newMemoryLedger('ConflictBook');"), 'MemoryEngine 必须实例化 ConflictBook');
    // 提取 schema 新字段
    assert.ok(src.includes('9d. money_changes：'), '提取规则必须含 9d money_changes');
    assert.ok(src.includes('3b. conflicts：'), '提取规则必须含 3b conflicts（矛盾二分）');
    assert.ok(src.includes('"money_changes": [{"character"'), '输出格式必须含 money_changes');
    assert.ok(src.includes('"conflicts": [{"subject"'), '输出格式必须含 conflicts');
    // NaN 修复
    assert.ok(src.includes('Number.isFinite(access)'), 'sleepCycle 必须修 NaN 边界（Number.isFinite 兜底）');
    // 心理暗流日记
    assert.ok(genSrc.includes('attitude_to_user'), '日记提取必须含 attitude_to_user');
    assert.ok(genSrc.includes('relationship_with_others'), '日记提取必须含 relationship_with_others（主观关系印象）');
    assert.ok(genSrc.includes('subjRelations:'), '日记存储必须含 subjRelations');
    console.log('✓ v3.47 静态锚点与接口声明检查全部通过');
});

test('=== 2. 钱财账本 MoneyLedger 行为测试 ===', () => {
    const mk = () => new MLA.MoneyLedger();

    const ml = mk();
    assert.equal(ml.toPrompt(), '', '空账本注入为空');

    // 覆盖式设值
    assert.equal(ml.setMoney('苏晚晴', 5000, '本月工钱', 10, '10月1日'), true);
    assert.equal(ml.getMoney('苏晚晴').amount, 5000);
    // NFKC 归一取值
    assert.equal(ml.getMoney(' 苏晚晴 ').amount, 5000, '名字归一化取值');

    // delta 增减
    ml.addDelta('苏晚晴', -300, '买药花费', 11, '10月2日');
    assert.equal(ml.getMoney('苏晚晴').amount, 4700, 'delta 增减正确');
    ml.addDelta('苏晚晴', 100, '卖了旧衣', 12);
    assert.equal(ml.getMoney('苏晚晴').amount, 4800);

    // 无 reason 不记流水
    ml.setMoney('苏晚晴', 9999, '', 13);
    const noReasonLogs = ml.moneyLog.filter(l => l.floor === 13);
    assert.equal(noReasonLogs.length, 0, '无 reason 不记流水');

    const prompt = ml.toPrompt();
    assert.ok(prompt.includes('[当前钱财账本]'), '注入含钱财账本头');
    assert.ok(prompt.includes('苏晚晴：9999'), '注入含当前金额');
    assert.ok(prompt.includes('[钱财变动流水·最近]'), '注入含流水');
    assert.ok(prompt.includes('买药花费'), '注入含流水原因');

    // 流水按字典序稳定性（Prompt Cache）
    ml.setMoney('白展堂', 100, '', 14);
    ml.setMoney('阿绫', 200, '', 14);
    const p1 = mk(), p2 = mk();
    p1.setMoney('白展堂', 100, ''); p1.setMoney('阿绫', 200, '');
    p2.setMoney('阿绫', 200, ''); p2.setMoney('白展堂', 100, '');
    assert.equal(p1.toPrompt().split('[钱财变动流水')[0], p2.toPrompt().split('[钱财变动流水')[0], '金额行必须字典序稳定');

    // removeByFloor + export/import
    assert.equal(ml.removeByFloor(11), 1, '按楼删流水');
    const exp = ml.export();
    const ml2 = mk();
    ml2.import(exp);
    assert.equal(ml2.getMoney('苏晚晴').amount, 9999);
    assert.equal(ml2.moneyLog.length, ml.moneyLog.length);
    console.log('✓ 钱财账本 MoneyLedger 行为测试验证通过');
});

test('=== 3. 剧情卡牌 CardCollection 行为测试 ===', () => {
    const mk = () => new MLA.CardCollection();

    const cc = mk();
    assert.equal(cc.toPrompt(), '', '空卡组注入为空');

    assert.equal(cc.forge('草料场大火', '陆谦放火嫁祸，林冲怒杀陆谦', 50, '🃏', '腊月十五'), true);
    assert.equal(cc.forge('草料场大火', '重复铸卡', 50, '🃏', '腊月十五'), false, '同楼同标题幂等');
    assert.equal(cc.forge('', '无标题', 51), false, '空标题拒铸');

    const n = cc.forgeFromEvents([
        { type: '背叛', description: '好友出卖行踪', importance: 9 },
        { type: '晚餐', description: '吃了一顿饭', importance: 3 },
        { type: '重逢', description: '十年后重逢', importance: 8 }
    ], 60, '腊月二十', 8);
    assert.equal(n, 2, 'importance>=8 铸卡，<8 拒铸');

    const prompt = cc.toPrompt();
    assert.ok(prompt.includes('[剧情卡牌收集]'), '注入含卡组头');
    assert.ok(prompt.includes('草料场大火'), '注入含卡牌');
    assert.ok(prompt.includes('腊月十五'), '注入含剧情时间');

    assert.equal(cc.removeByFloor(60), 2, '按楼删卡');
    const exp = cc.export();
    const cc2 = mk();
    cc2.import(exp);
    assert.equal(cc2.cards.length, cc.cards.length);
    console.log('✓ 剧情卡牌 CardCollection 行为测试验证通过');
});

test('=== 4. 矛盾账本 ConflictBook 行为测试（真矛盾显式标注并存）===', () => {
    const mk = () => new MLA.ConflictBook();

    const cb = mk();
    assert.equal(cb.toPrompt(), '', '空矛盾账本注入为空');

    assert.equal(cb.add('刺客的来历', '王五声称刺客来自西厂', '赵六声称刺客来自东厂', '口供冲突', 70, '腊月廿一'), true);
    assert.equal(cb.add('刺客的来历', '王五声称刺客来自西厂', '赵六声称刺客来自东厂', '重复', 71), false, '同 subject 同版本对幂等');
    assert.equal(cb.add('', 'A', 'B', '', 71), false, '空 subject 拒登记');
    assert.equal(cb.add('某人', '只有版本A', '', '', 71), false, '缺版本拒登记');

    const prompt = cb.toPrompt();
    assert.ok(prompt.includes('[未决矛盾·显式标注]'), '注入含矛盾标注头');
    assert.ok(prompt.includes('版本A「王五声称刺客来自西厂」'), '注入含版本A');
    assert.ok(prompt.includes('版本B「赵六声称刺客来自东厂」'), '注入含版本B');
    assert.ok(prompt.includes('严禁擅自裁决'), '注入必须含不裁决禁令（memorybooks 核心原则）');

    const n = cb.addFromExtracted([
        { subject: '密信真伪', versionA: '说是真的', versionB: '说是伪造', note: '立场摇摆' }
    ], 75, '腊月廿五');
    assert.equal(n, 1, 'addFromExtracted 批量登记');

    assert.equal(cb.removeByFloor(75), 1, '按楼删矛盾');
    const exp = cb.export();
    const cb2 = mk();
    cb2.import(exp);
    assert.equal(cb2.conflicts.length, cb.conflicts.length);
    console.log('✓ 矛盾账本 ConflictBook 行为测试验证通过');
});

test('=== 5. 睡眠周期 sleepCycle 归档式遗忘测试（含 NaN 修复）===', () => {
    // sleepCycle 是 MemoryEngine 成员方法，直接构造上下文验证公式行为
    const start = src.indexOf('sleepCycle() {');
    assert.ok(start > 0, 'sleepCycle 必须存在');
    const body = src.slice(start, braceEnd(src, src.indexOf('{', start)) + 1);

    // 验证 retentionValue 公式三要素
    assert.ok(body.includes('recency'), '公式含 recency 时新度');
    assert.ok(body.includes('accessFreq'), '公式含 accessFreq 访问频率');
    assert.ok(body.includes('importance / 10'), '公式含重要度归一');
    // NaN 修复
    assert.ok(body.includes('Number.isFinite'), 'accessCount 必须经 Number.isFinite 兜底（修复 stbme NaN 永不遗忘 bug）');
    assert.ok(body.includes('archivedForSleep'), '归档标记 archivedForSleep');
    assert.ok(body.includes('importance >= 8'), '高重要度豁免');
    // 接入点
    assert.ok(src.includes('if (this._sleepCount % sleepN === 0) this.sleepCycle();'), '每 sleepEveryN 次提取触发');
    assert.ok(src.includes("filter(i => !(i?.source === 'summary' && i?.archivedForSleep))"), '归档摘要必须从召回过滤');
    console.log('✓ 睡眠周期 sleepCycle 归档式遗忘测试验证通过');
});

test('=== 6. 心理暗流日记增强测试（attitude/keyEvents/subjRelations）===', () => {
    // 提取 prompt 增强
    assert.ok(genSrc.includes('- attitude_to_user 写该角色此刻对用户/主角的态度'), 'prompt 含对用户态度规则');
    assert.ok(genSrc.includes('- key_events 写他亲历且对他个人有分量的事件'), 'prompt 含亲历要事规则');
    assert.ok(genSrc.includes('主观印象'), 'prompt 含主观印象规则（不是上帝视角结论）');
    // 存储增强
    assert.ok(genSrc.includes("attitude: String(d.attitude_to_user || '').slice(0, 60)"), '存储 attitude 字段');
    assert.ok(genSrc.includes('keyEvents: (Array.isArray(d.key_events)'), '存储 keyEvents 字段');
    assert.ok(genSrc.includes('subjRelations:'), '存储 subjRelations 字段');
    // 注入渲染增强
    assert.ok(src.includes('｜对用户态度: '), '注入渲染对用户态度');
    assert.ok(src.includes('｜亲历要事: '), '注入渲染亲历要事');
    assert.ok(src.includes('｜主观关系印象: '), '注入渲染主观关系印象');
    console.log('✓ 心理暗流日记增强测试验证通过');
});

test('=== 7. 持久化与回滚链路完整性测试 ===', () => {
    // collectExport 两处
    // [v3.130] 单真源化后 OMR 手写清单废除，键在 collectExport 登记一处即全链路生效
    assert.equal(src.split('moneyLedger: this.moneyLedger.export()').length - 1, 1, 'collectExport 含 moneyLedger（单真源）');
    assert.equal(src.split('conflicts: this.conflicts.export()').length - 1, 1, 'collectExport 含 conflicts（单真源）');
    // storage.load
    assert.ok(src.includes('pack.moneyLedger && this.moneyLedger'), 'load 恢复 moneyLedger');
    assert.ok(src.includes('pack.cards && this.cards'), 'load 恢复 cards');
    assert.ok(src.includes('pack.conflicts && this.conflicts'), 'load 恢复 conflicts');
    // rollbackFloor
    assert.ok(src.includes('rollbackFloor.钱财回滚'), 'rollback 联动钱财');
    assert.ok(src.includes('rollbackFloor.卡牌回滚'), 'rollback 联动卡牌');
    assert.ok(src.includes('rollbackFloor.矛盾回滚'), 'rollback 联动矛盾');
    // shiftFloorsFrom（删楼楼层位移）
    // [v3.190] 位移收进登记表：改为问登记项自身「这一面在不在、动作有没有触及该字段」
    for (const [id, field, label] of [['money', 'moneyLog', '钱财流水'], ['cards', 'cards', '卡牌'], ['conflicts', 'conflicts', '矛盾']]) {
        const fn = __ownerShift(id);
        assert.ok(fn && String(fn).includes(field), 'shift 联动' + label + '（登记表 ' + id + '）');
    }
    // 注入接入
    assert.ok(src.includes('const moneyPrompt = this.moneyLedger.toPrompt();'), 'buildInjection 注入钱财');
    assert.ok(src.includes('const cardsPrompt = this.cards.toPrompt();'), 'buildInjection 注入卡牌');
    assert.ok(src.includes('const conflictPrompt = this.conflicts.toPrompt(ledgerContext);'), 'buildInjection 按来源注入矛盾');
    console.log('✓ 持久化与回滚链路完整性测试验证通过');
});
