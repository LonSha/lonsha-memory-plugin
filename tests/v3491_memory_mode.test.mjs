// tests/v3491_memory_mode.test.mjs — 召回强度档（四种记忆模式）+ `/lonsha-mode` 斜杠入口
// 第一项缝合：吸收 memograph（SillyTavern 网状记忆扩展）memoryMode.ts 的**命名与正交性**。
//   不照搬它的参数，也不照搬它的第四维（理由见 B3/D9：本仓没有章节弧与结构化伏笔，第四维无处落地）。
//
// ★ 本文件**不写任何具体版本号字面**：F 段的三源同源判据全部靠**运行时读三源再互比**，
//   而不是把当版号抄一遍。两个理由（都很实在）：
//     ① 抄号码在抬版时必然分叉（本仓 scan_version_guard 的 V2/V3 就是为此存在的）；
//     ② 抄了当版号的文件会被 V4 认成「当版档案」并占掉唯一那个当版锚点名额 ——
//        一个普通功能测试不该去挤那个位置（锚点是给当版收口档案留的基准）。
//
// 覆盖：
//   A 纯计算面（四档齐全、plan 是纯函数、noop 与 change 分得清、未知档不静默回落）
//   B 纪律面（★ 凭据零污染；★ 白名单只含真键；★ 不落标签键）
//   C 应用面（apply 由注入回调落地；★ 只报 modeBefore 不报 modeAfter）
//   D 斜杠入口面（/lonsha-mode 三形态 + 写入后由宿主自查落档）
//   E 边界面（写入不越白名单、无 localStorage/require、挂载用字面 globalThis）
//   F 版本锚 + manifest 登记
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
const HERE = path.dirname(new URL(import.meta.url).pathname);
const ROOT = path.resolve(HERE, '..');
const requireFromHere = createRequire(import.meta.url);
const M = requireFromHere(path.join(ROOT, 'memory-mode.js'));
const PI = requireFromHere(path.join(ROOT, 'public-interface.js'));
const SRC = fs.readFileSync(path.join(ROOT, 'memory-mode.js'), 'utf8');
const PI_SRC = fs.readFileSync(path.join(ROOT, 'public-interface.js'), 'utf8');
const IDX_SRC = fs.readFileSync(path.join(ROOT, 'index.js'), 'utf8');
const CFG_SRC = fs.readFileSync(path.join(ROOT, 'memory-config.js'), 'utf8');
const MANIFEST = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
const PKG = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
/** 从三源里读出版本号（**不写字面量**：写死的号码在抬版时分叉，本仓为此吃过两轮）。 */
function versionOfManifest() { return String(MANIFEST.version || ''); }
function versionOfPackage() { return String(PKG.version || ''); }
function versionOfIndex() {
    return (String(/const VERSION\s*=\s*'([^']+)'/.exec(IDX_SRC) || '') && (/const VERSION\s*=\s*'([^']+)'/.exec(IDX_SRC) || [])[1]) || '';
}
/* ══════════════════════════ A. 纯计算面 ══════════════════════════ */
test('v3491 A1. 四档齐全，且 plan 是纯函数（不改入参、不写盘）', () => {
    const ids = M.list().map((x) => x.id).sort();
    assert.deepStrictEqual(ids, ['classic_rerank', 'decision_balanced', 'deep_precision', 'fast_local'],
        '四档必须齐全，实：' + JSON.stringify(ids));
    const cur = { rerankEnabled: false, queryRewrite: false, aiSelectEnabled: false };
    const snapshot = JSON.stringify(cur);
    const p = M.plan('deep_precision', cur);
    assert.strictEqual(p.ok, true);
    assert.strictEqual(JSON.stringify(cur), snapshot, '★ plan 不得修改入参（纯函数）');
    const vals = M.MODES.deep_precision.values;
    for (const c of p.changes) {
        assert.ok('key' in c && 'from' in c && 'to' in c, 'change 三字段必须齐全：' + JSON.stringify(c));
        assert.strictEqual(c.to, vals[c.key], 'to 必须与档位表一致：' + c.key);
    }
    assert.strictEqual(p.changes.length, Object.keys(vals).length, '取值不同的键都应出现在改动清单里');
});
test('v3491 A2. 未知档位不得静默回落（ok:false + 可用清单写进 reason）', () => {
    for (const bad of ['nope', '', null, undefined, '   ']) {
        const p = M.plan(bad, {});
        assert.strictEqual(p.ok, false, '未知档位必须 ok:false：' + String(bad));
        assert.ok(/未知召回档/.test(p.reason), 'reason 必须点明未知：' + p.reason);
        assert.ok(/fast_local/.test(p.reason), 'reason 必须给可用清单（否则用户不知道能填什么）：' + p.reason);
    }
    assert.strictEqual(M.normalizeId('nope'), null, '★ 归一化未知值必须返回 null，不得给默认档');
});
test('v3491 A3. 归一化容忍手打差异（大小写/连字符/空格/中文 label）', () => {
    assert.strictEqual(M.normalizeId('Decision-Balanced'), 'decision_balanced');
    assert.strictEqual(M.normalizeId('deep precision'), 'deep_precision');
    assert.strictEqual(M.normalizeId('  智能裁判 '), 'decision_balanced', '中文 label 必须可点名');
    assert.strictEqual(M.normalizeId('FAST_LOCAL'), 'fast_local');
});
test('v3491 A4. modeOf 四档往返，且 ★ 缺键不猜（不许把"没设置"当"关掉了"）', () => {
    for (const id of M.MODE_IDS) {
        assert.strictEqual(M.modeOf(M.MODES[id].values), id, '四档必须能由自己的值反推回来：' + id);
        // 噪声键不得影响判定（配置里多出来的键不是本轴的东西）
        assert.strictEqual(M.modeOf(Object.assign({ unrelatedKey: 1 }, M.MODES[id].values)), id, '噪声键不得干扰：' + id);
    }
    /* ★ 本档自抓的真缺陷：首稿 `Boolean(cur[k]) === Boolean(vals[k])` 把缺键的 undefined
     *   抹成 false，于是「只配了 rerankEnabled」会被判成 classic_rerank ——
     *   用户从没选过这一档，面板却会指着它说"你现在是经典重排"。
     *   「没设置」与「关掉了」是两件事，判成同一档等于替用户宣布了一个他没做过的选择。 */
    assert.strictEqual(M.modeOf({}), 'custom', '空配置必须 custom');
    assert.strictEqual(M.modeOf({ rerankEnabled: true }), 'custom', '★ 缺键不得被当成 false 去匹配某一档');
    assert.strictEqual(M.modeOf({ rerankEnabled: true, queryRewrite: false }), 'custom', '★ 少一个键就必须 custom');
    assert.strictEqual(M.modeOf(null), 'custom', 'null 入参必须 custom（不是抛）');
    assert.strictEqual(M.modeOf('fast_local'), 'custom', '字符串入参必须 custom（不是抛）');
});
test('v3491 A5. plan 把「已相等的键」记 noop 而不是改动（否则回执会虚报改写数）', () => {
    // 与 decision_balanced 的 rerank/rewrite 已相等，只差 aiSelect
    const cur = { rerankEnabled: false, queryRewrite: false };
    const p = M.plan('decision_balanced', cur);
    assert.strictEqual(p.changes.length, 1, '只有 aiSelectEnabled 是真改写，实：' + JSON.stringify(p.changes));
    assert.strictEqual(p.noop.length, 2, '另外两键已等，必须记 noop');
    assert.strictEqual(p.changes[0].from, '(未设置)', '★ 缺键的 from 必须报"未设置"，不能报 false');
});

/* ══════════════════════════ B. 纪律面 ══════════════════════════ */
/** 在 VM 里跑一段模块源码（走 CJS 分支），取回导出 —— 用来做负控制。 */
function loadModule(srctext) {
    const fake = { exports: {} };
    // eslint-disable-next-line no-new-func
    new Function('module', 'exports', 'globalThis', srctext)(fake, fake.exports, {});
    return fake.exports;
}
test('v3491 B1. ★ 凭据零污染：模式表里出现密钥类键 ⇒ 装载即抛错（运行时可校验，不靠人眼）', () => {
    /* 反面类型：只在注释里写「凭据不进模式表」—— 改天加档位照样会漏，且漏了没人知道。
     *   本模块把这件事做成**装载期扫描**（_assertNoSecrets 对全表跑一遍）。 */
    const SECRETS = ['apiKey', 'apiUrl', 'rerankApiKey', 'rerankModel', 'embedPrompt', 'secondaryApis'];
    for (const k of SECRETS) {
        const bad = SRC.replace(/var MODES = \{\s*\n/, `var MODES = {\n        _probe_bad: { label: 'x', why: 'x', values: { ${k}: 'v' } },\n`);
        assert.notStrictEqual(bad, SRC, '先确保替换真的发生了（否则本条恒真）');
        assert.throws(() => loadModule(bad), /凭据\/提示词类键/, `★ ${k} 必须让装载期抛错`);
    }
    // 正控制：不改源码必须能正常装载（证明上面抛的是"注入了键"，不是解析坏了）
    const good = loadModule(SRC);
    assert.ok(good && typeof good.plan === 'function', '未破坏的源码必须能正常装载');
});
test('v3491 B2. ★ 白名单只含真键：TUNABLE_KEYS 每个键在 memory-config.js 里都必须真有默认值', () => {
    /* 这条守的是「白名单里塞了个不存在的键」：模式表写 aKey、配置里根本没这个键，
     *   于是 plan 说"改写 1 键"，写进去之后没有任何一行代码读它 —— 用户切了档什么都不会变，
     *   而所有读数都显示成功。判据是**跨文件**的：白名单 ⊆ memory-config 的默认值键集。 */
    assert.strictEqual(M.TUNABLE_KEYS.length, 3, '三键，实：' + JSON.stringify(M.TUNABLE_KEYS));
    for (const k of M.TUNABLE_KEYS) {
        assert.ok(new RegExp('\\n\\s*' + k + '\\s*:').test(CFG_SRC),
            '★ 白名单键在 memory-config.js 里必须真有默认值：' + k);
    }
    // 反面：白名单里不得出现密钥类键名（结构与 B1 呼应，两条一起才能挡住"绕过 _assertNoSecrets 直接加白名单"）
    for (const k of M.TUNABLE_KEYS) {
        assert.strictEqual(/key|token|secret|password|Url|Model|Prompt/i.test(k), false, '白名单不得含凭据类键：' + k);
    }
});
test('v3491 B3. ★ 不落标签键：本模块不写 memoryMode 之类的标签（组合本身可复算）', () => {
    /* gameplay-preset 会写一个 `gameplayPreset` 标签，因为题材参数是用户自由调的，
     *   标签是唯一能回答「这批值当初来自哪一档」的地方。
     *   记忆模式相反：它是三个布尔开关的**组合**，组合本身就能复算。
     *   多存一个标签只会多出一种失败形态：「标签说智能裁判、开关其实是极速本地」，
     *   而且这种自相矛盾**没有任何判据能抓到**（标签是写进去的，不是算出来的）。 */
    const CODE_ONLY = SRC.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    assert.strictEqual(/memoryMode\s*:/.test(CODE_ONLY), false, '★ 剥离注释后仍出现 memoryMode 标签键写入');
    assert.strictEqual(/LABEL_KEY/.test(CODE_ONLY), false, '★ 本模块不该有标签键常量（那是 preset 的做法）');
});

/* ══════════════════════════ C. 应用面 ══════════════════════════ */
test('v3491 C1. applyMode 只做编排：写入由注入回调落地，且 ★ 只报 modeBefore', () => {
    const cur = {};   // 空配置：三键都要写
    const wrote = [];
    const res = M.applyMode('fast_local', cur, (k, v) => wrote.push([k, v]));
    assert.strictEqual(res.ok, true);
    assert.strictEqual(res.changed, 3, '空配置下三键都要写');
    assert.strictEqual(wrote.length, 3, '★ apply 必须真被调用（不是模块自己写）');
    assert.strictEqual(JSON.stringify(cur), '{}', '★ 模块不得直接改入参对象');
    assert.strictEqual(res.modeBefore, 'custom', 'modeBefore 是它真读得到的');
    /* ★ 不报 modeAfter 的理由（这条是设计决定，不是遗漏）：
     *   本模块不持有调用方配置，apply 有没有真写进去它看不见。
     *   硬报 `modeAfter: plan.id` 就是拿**意图**冒充**结果**。 */
    assert.strictEqual('modeAfter' in res, false, '★ 不得报 modeAfter（拿意图冒充结果）');
    assert.strictEqual(/modeAfter/.test(SRC.replace(/\/\*[\s\S]*?\*\//g, '')), false,
        '★ 剥离注释后源码里不得出现 modeAfter 字段');
});
test('v3491 C2. 无 apply 回调 ⇒ 拒绝（不自行写盘、不假装成功）', () => {
    const res = M.applyMode('fast_local', {}, null);
    assert.strictEqual(res.ok, false);
    assert.ok(/apply/.test(res.reason), 'reason 必须点明缺什么：' + res.reason);
    assert.strictEqual(res.changed, 0);
});
test('v3491 C3. 未知档位 ⇒ 拒绝且一次 write 都不发生', () => {
    let calls = 0;
    const res = M.applyMode('nope', {}, () => { calls += 1; });
    assert.strictEqual(res.ok, false);
    assert.strictEqual(calls, 0, '★ 拒绝路径不得留下半截写入');
    assert.ok(/未知召回档/.test(res.reason), 'reason 必须点明未知：' + res.reason);
});
test('v3491 C4. 回执三种形态各说各的（成功/无改动/失败），不共用一句话', () => {
    const okLine = M.receiptLine(M.applyMode('deep_precision', {}, () => {}));
    assert.ok(/改写 3 键/.test(okLine), '成功回执必须带改写数：' + okLine);
    assert.ok(/深度全景/.test(okLine), '成功回执必须带档名：' + okLine);
    const noopLine = M.receiptLine(M.applyMode('fast_local', M.MODES.fast_local.values, () => {}));
    assert.ok(/改写 0 键/.test(noopLine), '★ 无改动必须如实说「改写 0 键」：' + noopLine);
    const failLine = M.receiptLine({ ok: false, reason: '磁盘满' });
    assert.ok(/磁盘满/.test(failLine), '失败回执必须带原因：' + failLine);
    assert.strictEqual(/深度全景|极速本地/.test(failLine), false, '★ 失败回执不得带档名（会让人误以为切了档）');
});

/* ══════════════════════════ D. 斜杠入口面 ══════════════════════════ */
function fakeParser() {
    const reg = { objects: [], legacy: [] };
    return {
        reg,
        addCommandObject: (o) => { reg.objects.push(o); },
        addCommand: (name, cb, aliases, help, ...rest) => { reg.legacy.push({ name, cb, help, rest }); },
    };
}
/** ★ 用 PI.registerMemoryMode 而不是 PI.register 驱动：register 带进程级幂等标记
 *   （`register._done`），第二个用例起不会再注册到新 parser —— 那样 obj 会是 undefined，
 *   测试会以「能跑通」的假象收尾（本仓反复治过的假绿形态）。 */
async function mountMode(opts = {}) {
    const parser = fakeParser();
    const cfg = Object.assign({}, opts.cfg || { rerankEnabled: false, queryRewrite: false, aiSelectEnabled: false });
    let saves = 0;
    const deps = {
        dynamicImport: async () => ({ SlashCommandParser: parser }),
        makeCommandObject: opts.noObject ? undefined : (o) => o,
        configRead: () => cfg,
        // opts.dropWrites：写入落到一个丢弃副本（模拟"别处把键又改回去了"）
        configWrite: opts.dropWrites ? () => true : (k, v) => { cfg[k] = v; return true; },
        configSave: opts.saveThrows ? () => { throw new Error('磁盘满'); } : () => { saves += 1; },
    };
    const report = { mode: { state: 'absent', reason: null, path: null } };
    await PI.registerMemoryMode(report, Object.assign({ modeModule: () => M }, deps));
    const obj = parser.reg.objects.find((o) => String(o.name).endsWith('-mode'))
        || (parser.reg.legacy[0] && { name: parser.reg.legacy[0].name, callback: parser.reg.legacy[0].cb });
    assert.ok(obj, '注册必须产出命令对象/旧通道命令（否则后续断言会空转）');
    return { report, parser, cfg, obj, saves: () => saves };
}
test('v3491 D1. 注册成功且 mode 槽自成一体（不连坐 slash/macro/preset）', async () => {
    const { report, obj } = await mountMode();
    assert.strictEqual(report.mode.state, 'ready', 'mode 槽必须 ready，实：' + JSON.stringify(report.mode));
    assert.strictEqual(report.mode.path, 'addCommandObject', '新宿主应走 addCommandObject');
    assert.ok(String(obj.name).endsWith('-mode'), '注册名必须是 lonsha-mode，实：' + obj.name);
    assert.strictEqual(report.slash, undefined, 'registerMemoryMode 不得触碰 slash 槽');
    assert.strictEqual(report.macro, undefined, 'registerMemoryMode 不得触碰 macro 槽');
    assert.strictEqual(report.preset, undefined, '★ 不得触碰 preset 槽（两根轴各自成败）');
});
test('v3491 D2. `/lonsha-mode` 无参数 ⇒ 只列档 + 报当前落档，绝不改配置', async () => {
    const { cfg, obj } = await mountMode();
    const before = JSON.stringify(cfg);
    const out = obj.callback({}, []);
    assert.strictEqual(JSON.stringify(cfg), before, '★ 无参数调用不得改任何配置');
    for (const id of M.MODE_IDS) assert.ok(out.includes(id), '列档输出必须包含 ' + id + '：' + out);
    assert.ok(/当前：/.test(out), '★ 必须报当前落档（否则用户不知道自己在哪一档）：' + out);
    assert.ok(/用法/.test(out), '必须给用法提示');
});
test('v3491 D3. `--dry` 只预览不落盘（configSave 调用次数为 0）', async () => {
    const { cfg, obj, saves } = await mountMode();
    const before = JSON.stringify(cfg);
    const out = obj.callback({}, ['deep_precision', '--dry']);
    assert.strictEqual(JSON.stringify(cfg), before, '★ --dry 不得改配置');
    assert.strictEqual(saves(), 0, '★ --dry 不得落盘');
    assert.ok(/预览/.test(out), '输出必须标【预览】：' + out);
    assert.ok(/rerankEnabled/.test(out), '预览必须列出将被改写的键：' + out);
});
test('v3491 D4. 应用：改配置 + 只落盘一次 + 回执带自查落档', async () => {
    const { cfg, obj, saves } = await mountMode();
    const out = obj.callback({}, ['deep_precision']);
    assert.strictEqual(cfg.rerankEnabled, true, '档位值必须真的写进配置');
    assert.strictEqual(cfg.queryRewrite, true);
    assert.strictEqual(cfg.aiSelectEnabled, true);
    assert.strictEqual(saves(), 1, '★ 应用只落盘一次（不逐键 save）');
    assert.ok(/改写/.test(out), '回执必须写明改写数：' + out);
    assert.ok(/当前：deep_precision/.test(out), '★ 回执必须带**写入后**由宿主自查的落档：' + out);
});
test('v3491 D5. ★ 未知档位抛错给用户看见（不静默、不回落、不落盘）', async () => {
    const { cfg, obj, saves } = await mountMode();
    const before = JSON.stringify(cfg);
    assert.throws(() => obj.callback({}, ['nope']), /未知召回档/, '未知档位必须抛 TypeError 让用户看见');
    assert.strictEqual(JSON.stringify(cfg), before, '抛错路径不得留下半截写入');
    assert.strictEqual(saves(), 0, '抛错路径不得落盘');
});
test('v3491 D6. 落盘失败必须如实说（不能报成功却重启后回滚）', async () => {
    const { cfg, obj, saves } = await mountMode({ saveThrows: true });
    const out = obj.callback({}, ['deep_precision']);
    assert.strictEqual(cfg.rerankEnabled, true, '配置写入本身成功了（这是既定事实，不能假装没改）');
    assert.strictEqual(saves(), 0, '落盘没成功（桩抛错）');
    assert.ok(/落盘失败/.test(out), '★ 必须如实报落盘失败：' + out);
    assert.ok(/磁盘满/.test(out), '★ 必须带上失败原因（否则用户无从排查）：' + out);
});
test('v3491 D7. 旧宿主通道（无 makeCommandObject）走 addCommand 且功能不打折', async () => {
    const { report, cfg, obj } = await mountMode({ noObject: true });
    assert.strictEqual(report.mode.state, 'ready', '旧通道也必须 ready：' + JSON.stringify(report.mode));
    assert.strictEqual(report.mode.path, 'addCommand', '无 makeCommandObject ⇒ 走 addCommand 兜底');
    obj.callback({}, ['classic_rerank']);
    assert.strictEqual(cfg.rerankEnabled, true, '旧通道的功能必须与主通道一致（不是降级成只读）');
    assert.strictEqual(cfg.aiSelectEnabled, false);
});
test('v3491 D8. 宿主未注入 configWrite ⇒ 入口 failed 且不抢注一个坏命令', async () => {
    const parser = fakeParser();
    const report = { mode: { state: 'absent', reason: null, path: null } };
    await PI.registerMemoryMode(report, {
        dynamicImport: async () => ({ SlashCommandParser: parser }),
        makeCommandObject: (o) => o,
        // 刻意先给模块（否则会落入「模块未加载」分支，测不到射程内的东西）
        modeModule: () => M,
        configRead: () => ({}),
    });
    assert.strictEqual(report.mode.state, 'failed', '缺注入必须 failed，实：' + JSON.stringify(report.mode));
    assert.ok(/configRead\/configWrite/.test(report.mode.reason), 'reason 必须点明缺什么：' + report.mode.reason);
    assert.strictEqual(parser.reg.objects.length, 0, '★ 缺注入不得抢注一个坏命令（用户会以为能用）');
});
test('v3491 D9. ★ 写入被别处改回去时，回执必须报「自查仍是 X」而不是宣布成功', async () => {
    /* 这条守的是「意图冒充结果」：applyMode 只报 modeBefore，落档必须由宿主真写完后再算一次。
     *   若省掉那半步，用户会看到"已切到深度全景"而下一轮行为完全没变，且没有任何读数能对上。 */
    const { obj } = await mountMode({ dropWrites: true });
    const out = obj.callback({}, ['deep_precision']);
    assert.ok(/写入后自查仍是/.test(out), '★ 必须如实报自查不一致：' + out);
    assert.ok(/fast_local/.test(out), '★ 必须报出真实的落档（不是期望值）：' + out);
});
test('v3491 D10. 缺模块 ⇒ failed（不得在模块缺席时注册一个空壳命令）', async () => {
    const parser = fakeParser();
    const report = { mode: { state: 'absent', reason: null, path: null } };
    await PI.registerMemoryMode(report, {
        dynamicImport: async () => ({ SlashCommandParser: parser }),
        makeCommandObject: (o) => o,
        modeModule: () => null,
        configRead: () => ({}),
        configWrite: () => true,
    });
    assert.strictEqual(report.mode.state, 'failed');
    assert.ok(/memory-mode\.js 未加载/.test(report.mode.reason), 'reason 必须点明模块缺席：' + report.mode.reason);
    assert.strictEqual(parser.reg.objects.length, 0, '不得注册空壳命令');
});

/* ══════════════════════════ E. 边界面 ══════════════════════════ */
test('v3491 E1. ★ 写入绝不越过白名单；剥离注释后无 localStorage / require', () => {
    const allowed = new Set(M.TUNABLE_KEYS);
    for (const id of M.MODE_IDS) {
        for (const k of Object.keys(M.MODES[id].values)) {
            assert.ok(allowed.has(k), '实表键必须在白名单内：' + k);
        }
    }
    /* ★ 扫之前必须先**剥注释**：本文件头部注释里就写着「不读也不写 localStorage」——
     *   拿整段原文扫会把说明文字当成残留代码（判据自己假红，本仓实测踩过）。 */
    const CODE_ONLY = SRC.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    assert.strictEqual(CODE_ONLY.includes('localStorage'), false,
        '★ 剥离注释后仍出现 localStorage —— 写盘必须由宿主注入');
    assert.strictEqual(/require\(/.test(CODE_ONLY), false,
        '★ 剥离注释后仍出现 require( —— 本模块不得依赖宿主模块');
});
test('v3491 E2. 挂载必须用字面前缀 globalThis（否则接线台账判 orphan）', () => {
    /* 现场教训（gameplay-preset 头注释留痕）：写成 `root.LonShaMemoryMode = api` 语义没错，
     *   但机器不识 —— `tests/_consumption_lib.mjs` 的 HOST_MOUNT_RE 只认字面
     *   `window.` / `global.` / `globalThis.` 前缀，认不出就会被判
     *   「已挂载但零消费」+ extra_js seam 台账 orphan。 */
    assert.ok(/globalThis\.LonShaMemoryMode = api/.test(SRC), '★ 挂载必须用字面 globalThis.LonShaMemoryMode = api');
    assert.ok(/window\.LonShaMemoryMode/.test(IDX_SRC), '★ 宿主的取库口必须字面写 window.LonShaMemoryMode（消费凭据）');
});
test('v3491 E3. ★ 负控制：去掉 hasOwnProperty 守卫后，缺键缺陷必须能复现', () => {
    /* 只写「缺键返回 custom」的断言还不够 —— 那条断言在"守卫被删"时也会红，但红在哪一步说不清。
     *   这里做真源码破坏：把守卫那一行删掉再跑，必须**复现原缺陷**（缺键被当成关掉的那一档）。
     *   证明：① 这条守卫确实在守事；② 上方 A4 不是空转。 */
    const noGuard = SRC.replace(/^\s*if \(!Object\.prototype\.hasOwnProperty\.call\(cur, k\)\) return false;.*$/m, '');
    assert.notStrictEqual(noGuard, SRC, '★ 破坏锚必须命中（否则负控制是空转）');
    const broken = loadModule(noGuard);
    assert.strictEqual(broken.modeOf({ rerankEnabled: true }), 'classic_rerank',
        '★ 负控制：没有守卫时缺键会被判成 classic_rerank —— 这正是修前的真缺陷');
    assert.strictEqual(M.modeOf({ rerankEnabled: true }), 'custom', '修后必须是 custom');
});
test('v3491 E4. 已用键都真有消费方（本轴不是空转开关）', () => {
    /* 本模块把三键按档摆好，前提是**这三个键真有人读**。若某个键在生产代码里零读取，
     *   切档就只是改了三个没人看的数字 —— 面板绿、行为零变化。
     *   判据：每个键在 engine-recall / memory-organs / index 三者中至少一处被读。 */
    const READERS = { rerankEnabled: 'engine-recall.js', queryRewrite: 'memory-organs.js', aiSelectEnabled: 'index.js' };
    for (const k of M.TUNABLE_KEYS) {
        const file = READERS[k];
        assert.ok(file, '新加键必须同时登记它的读取方（否则就是空转开关）：' + k);
        const readerSrc = fs.readFileSync(path.join(ROOT, file), 'utf8');
        assert.ok(new RegExp(k).test(readerSrc), `★ ${k} 在 ${file} 里必须真被读`);
    }
});

/* ══════════════════════════ F. 版本锚 + 登记 ══════════════════════════ */
test('v3491 F0. 三源互等（manifest / package / index.js），且都读得到', () => {
    const mf = versionOfManifest(), pk = versionOfPackage(), ix = versionOfIndex();
    assert.match(mf, /^[0-9]+[.][0-9]+[.][0-9]+$/, 'manifest 版本形态非法：' + mf);
    assert.strictEqual(pk, mf, 'package 必须与 manifest 同版，实：' + pk + ' !! ' + mf);
    assert.strictEqual(ix, mf, 'index.js 必须与 manifest 同版，实：' + ix + ' !! ' + mf);
});
test('v3491 F1. ★ 模块版本必须与宿主同版（同版新增：本模块不单独抬版）', () => {
    /* 为什么是「与宿主同版」而不是「锁一个出生版本」：
     *   本模块是**同一版内的新增件**（没有独立的发布节奏），它的 VERSION 只有两种诚实写法 ——
     *   与宿主一致，或者干脆不写。写死一个号码，抬版那天就会出现「模块说旧版、宿主编新档」
     *   这种谁也说不清的状态，而所有判据都会绿（因为判据比的是那个死号码）。
     *   反过来，若将来它真独立发布，这条会先红 —— 那时应当改成下界比较，而不是放宽。 */
    assert.strictEqual(M.VERSION, versionOfIndex(),
        'memory-mode.VERSION 必须与 index.js VERSION 同版，实：' + M.VERSION + ' !! ' + versionOfIndex());
});
test('v3491 F2. manifest.extra_js 必须登记 memory-mode.js（否则宿主不装载）', () => {
    const list = MANIFEST.extra_js || [];
    assert.ok(list.includes('memory-mode.js'), '★ extra_js 未登记 memory-mode.js，宿主加载列表里没有它');
    assert.ok(list.includes('gameplay-preset.js'), '两根正交轴的另一半也必须仍在册');
});
test('v3491 F3. 第五入口已接进 register()，且注册日志报它的状态', () => {
    assert.ok(/await registerMemoryMode\(report, deps\);/.test(PI_SRC), '★ register() 必须真调用第五入口');
    assert.ok(/register, registerPreset, registerMemoryMode,/.test(PI_SRC), '★ 必须导出 registerMemoryMode（可独立驱动）');
    assert.ok(/召回档=\$\{rep\?\.mode\?\.state/.test(IDX_SRC), '注册日志必须报第五入口状态（否则坏了没人知道）');
});