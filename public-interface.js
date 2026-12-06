/* ========================================================
 * public-interface.js — [v3.180.0] 公开接口三入口（全局 / 斜杠命令 / 宏）
 *
 * 【为什么需要这一面 / 修前实测后果】
 *   本插件对外只有**一个**入口：`window.lonsha_memory_bridge_v1`（v3.88）。
 *   全库 grep `registerSlashCommand` / `registerMacro` / `SlashCommandParser` ——
 *   **产品代码零命中**。后果是实测可复现的：
 *     · 用户在聊天里想「把主角档案贴出来看一眼」，没有任何办法——只能开设置页翻；
 *     · 想让**卡作者**在 prompt 模板里引用引擎的剧情时钟/物品栏，只能靠本插件主动注入，
 *       卡里写不了 `{{...}}`；
 *     · 手机端之外的第三方扩展要读记忆，必须自己写 JS（只有开发者能做）。
 *   对照柏宝书：同一个生态位它给了 JS 全局 + `/bbs-get` 斜杠命令 + 五个宏
 *   （`src/public/register.ts`），三种能力的用户面覆盖完全不同的三类人。
 *
 * 【本模块的职责（三个入口，一个实现）】
 *   ① 资源读取的**单一实现**（`queryResource`）：三个入口共用同一份取值逻辑，
 *      不允许「宏能读到、命令读不到」这类入口间漂移；
 *   ② 三个入口各自**独立成败**：斜杠命令注册失败不得连坐宏，反之亦然
 *      （对照柏宝书：`Promise.all` 后各自记 capabilities）；
 *   ③ 成败必须**如实回报**（registered + reason），且 `capabilities` 把三个入口的
 *      实际可得性写成字段——「有没有这个入口」是可读的，而不是靠试。
 *
 * 【本模块**不做**什么（边界）】
 *   不做写入口。三个入口全部只读（与桥同规格）：能查、能引用，不能改账。
 *   本插件在这套体系里的角色是**记账的那一个**——查账口可以多开，改账口不开。
 *
 * 【宿主版本差异（为什么必须走探测而不是直接 import）】
 *   ST 的斜杠命令有两条路径：新版 `SlashCommandParser.addCommandObject`、
 *   旧版 `SlashCommandParser.addCommand`（后者无 named args）。
 *   宏同样两条：实验性 `macros.register`（支持参数化）、经典 `MacrosParser.registerMacro`。
 *   本模块**按可用性顺序探测**，并把最终走到哪条路径写进 capabilities——
 *   「注册成功了」与「注册到哪条路径」是两件事，后者决定调用方能不能用参数。
 *
 * 挂 window.LonShaPublicInterface，由 index.js 在 init 后调用 register()。
 * ======================================================== */
'use strict';
(function (global) {
/** 命令/宏的前缀。改此处即用户侧写法变化，须同步 README。 */
const NS = 'lonsha';
/** 本模块对外的接口版本（与桥的 apiVersion 同源同步，见 index.js 桥的 apiVersion）。 */
const API_VERSION = 1;

/** 资源清单：三个入口共用（斜杠命令的 enumList 与宏名都从这里派生，不各写一份）。 */
const RESOURCES = Object.freeze([
    'snapshot',        // 完整快照
    'protagonist',     // 主角档案（含锚点年龄读数）
    'lifeDetails',     // 生活小档案
    'characters',      // 角色状态表
    'moneyLedger',     // 金钱账
    'outline',         // 大纲
    'worldProg',       // 世界推进（承诺/支线/认知）
    'clock',           // 剧情时钟
    'recallAudit',     // 召回自检摘要
    'worldLedgerRead', // 对推演侧世界的读数（含未外供缺口）
    'coverage',        // 覆盖度（楼层缺口/未提取楼层）
    'scene',           // [v3.181] 场所图景（当前位置链/在场名单/到访读数/覆盖度/不变量）
    'evidence',        // [v3.214.0] 九账证据工作台（伏笔/约定/平行事实/秘密/回扣/回声/事实版本/事件完整性/修复）
    'trace',           // [v3.473.0 · L23-X1~X9] 可回源追踪面（因果链/偏差/承诺/遗忘/冲突/排序/修订/水位/延续）
    'floor'            // 当前楼层号
]);

/** [v3.473.0 · L23-X1~X9] 可回源追踪面的唯一装配点：按需 require，宿主无 require 时退回全局。 */
function traceSurface() {
    try { if (typeof require === 'function') return require('./memory-trace-surface.js'); } catch (_e) { /* 落到全局 */ }
    return global.LonShaMemoryTraceSurface || null;
}

/** 取值的单一实现：从快照对象里按资源名取值。纯函数、不抛、缺项如实返回 undefined。 */
function queryResource(snap, resource) {
    const key = String(resource || '').trim().toLowerCase();
    const map = {
        snapshot: () => snap,
        protagonist: () => snap && snap.protagonist,
        lifedetails: () => snap && snap.lifeDetails,
        characters: () => snap && snap.characters,
        moneyledger: () => snap && snap.moneyLedger,
        outline: () => snap && snap.outline,
        worldprog: () => snap && snap.worldProg,
        clock: () => snap && snap.clock,
        recallaudit: () => snap && snap.recallAudit,
        worldledgerread: () => snap && snap.worldLedgerRead,
        coverage: () => snap && snap.coverage,
        scene: () => snap && snap.scene,
        evidence: () => snap && snap.evidence,
        trace: () => { const t = traceSurface(); return t ? t.buildTraceSurface(snap) : undefined; },
        floor: () => (snap ? snap.floor : undefined)
    };
    const fn = map[key];
    return fn ? fn() : undefined;
}

/** 结果格式化：json（缺省）| raw | text。**非法格式抛 TypeError**（与柏宝书同：错误要浮到用户面前）。 */
function formatResult(value, format) {
    const f = String(format || 'json').trim().toLowerCase();
    if (f === 'json') return JSON.stringify(value === undefined ? null : value, null, 2);
    if (f === 'raw') return value === undefined ? '' : String(value);
    if (f === 'text') return value === undefined ? '' : (typeof value === 'string' ? value : JSON.stringify(value));
    throw new TypeError('format 只能是 json、raw 或 text');
}

/** 取上下文（宿主不可用返回 null，不抛）。 */
function ctxOf() {
    try { return (global.SillyTavern && global.SillyTavern.getContext && global.SillyTavern.getContext()) || null; } catch (_e) { return null; }
}

/**
 * 注册结果对象：三个入口各自一态。
 * 每个入口三态：'ready'（成功）| 'absent'（宿主没这个设施）| 'failed'（有但注册失败，带 reason）。
 */
function makeReport() {
    return {
        apiVersion: API_VERSION,
        ns: NS,
        slash: { state: 'absent', reason: null, path: null },
        macro: { state: 'absent', reason: null, path: null, parameterized: false },
        /* [v3.467.0] 第四入口：唯一会改配置的入口。独立成败槽 —— 它失败不得让 slash/macro 变红。 */
        preset: { state: 'absent', reason: null, path: null },
        /* [v3.490.0] 第五入口：召回强度档。与 preset 同样会写配置，但写的是**另一根正交的轴**
         *   （preset 调题材参数：预算/注入策略/混合权重；mode 调"用不用模型增强、用几个"）。
         *   两槽分开的理由：它们失败时用户看到的后果不同（preset 坏 = 写法没生效；
         *   mode 坏 = 召回强度切不动），合成一槽会让"哪一个坏了"无从分辨。 */
        mode: { state: 'absent', reason: null, path: null },
        /* [v3.490.0] 第六入口：章节弧诊断面。**只读槽** —— 它不写配置、不写章节、不删任何东西，
         *   与 preset/mode 两个会写配置的槽刻意分开：把只读入口和写入口合成一槽，
         *   会让「注册失败」这件事在用户眼里变成「我的配置可能被改坏了」，而其实一个字都没写。 */
        arc: { state: 'absent', reason: null, path: null },
        /* [v3.490.0] 第七入口：换季继承包。同样只读（算文本，不落盘 —— 落盘归宿主导出面板）。
         *   与 arc 分开的理由：arc 回答「章节还代表现在的剧情吗」（判据面），
         *   season 回答「怎么把这些记忆交给新档」（交付面）。两件事的失败后果不同，
         *   合成一槽会让「导出多了一个僵尸条目」这种事故无处归因。 */
        season: { state: 'absent', reason: null, path: null },
        global: { state: 'absent', reason: null }
    };
}

/* ---------- ① 全局对象：由 index.js 的桥对象充当（本模块只做可得性确认） ---------- */
function probeGlobal(report) {
    try {
        const b = global.lonsha_memory_bridge_v1;
        if (b && typeof b === 'object') {
            report.global.state = 'ready';
            report.global.reason = null;
        } else {
            report.global.state = 'absent';
            report.global.reason = 'window.lonsha_memory_bridge_v1 未挂载（桥未启用或插件未 init）';
        }
    } catch (e) { report.global.state = 'failed'; report.global.reason = String((e && e.message) || e); }
    return report;
}

/* ---------- ② 斜杠命令：新版 addCommandObject 优先，旧版 addCommand 兜底 ---------- */
async function registerSlash(report, deps) {
    try {
        const mod = await deps.dynamicImport('/scripts/slash-commands/SlashCommandParser.js');
        const parser = mod && mod.SlashCommandParser;
        if (!parser) { report.slash.state = 'failed'; report.slash.reason = 'SlashCommandParser 未导出'; return report; }
        // 回调：解析命名参数 → 取值 → 格式化。抛错要浮出去（用户能看到「未知 resource」）。
        const callback = (args, unnamed) => {
            const named = String((args && args.resource) || '').trim();
            const first = Array.isArray(unnamed) ? unnamed[0] : unnamed;
            const resource = named || (first == null ? '' : String(first).trim());
            if (!resource) throw new TypeError('缺少 resource（可用：' + RESOURCES.join('、') + '）');
            const norm = RESOURCES.find(r => r.toLowerCase() === resource.toLowerCase());
            if (!norm) throw new TypeError('未知 resource：' + resource);
            const snap = deps.snapshot();
            // 覆盖度不是快照字段而是**现算**的读数：它是「当场缺口」，存进快照就成了历史。
            const value = (norm === 'coverage') ? deps.coverage() : queryResource(snap, norm);
            return formatResult(value, (args && args.format) || 'json');
        };
        const canObject = typeof deps.makeCommandObject === 'function' && typeof parser.addCommandObject === 'function';
        if (canObject) {
            const cmdObj = deps.makeCommandObject({ name: NS + '-get', callback, resources: RESOURCES });
            if (cmdObj) {
                parser.addCommandObject(cmdObj);
                report.slash.state = 'ready'; report.slash.path = 'addCommandObject'; report.slash.reason = null;
                return report;
            }
            report.slash.reason = 'SlashCommand.fromProps 不可用（无法构造命令对象）';
        }
        if (typeof parser.addCommand === 'function') {
            // 旧路径：无 named args，只吃一个无名参数（resource）。功能降级但**可用**，
            // 且如实标注 path，调用方据此知道 `/lonsha-get resource=x` 这种写法在这台宿主上不成立。
            parser.addCommand(NS + '-get', callback, [], '读取 LonSha 记忆引擎的只读快照资源', true, false);
            report.slash.state = 'ready'; report.slash.path = 'addCommand'; report.slash.reason = report.slash.reason || null;
            return report;
        }
        report.slash.state = 'failed'; report.slash.reason = report.slash.reason || 'SlashCommandParser 无 addCommandObject/addCommand';
    } catch (e) {
        report.slash.state = 'failed';
        report.slash.reason = String((e && e.message) || e);
    }
    return report;
}

/* ---------- ③ 宏：实验性引擎（参数化）优先，经典 registerMacro 兜底 ---------- */
/** 宏清单：名 → 取值器。三个入口共用 queryResource，避免入口间漂移。 */
function macroTable(deps) {
    const one = (res, fmt) => () => {
        try {
            const snap = deps.snapshot();
            const v = (res === 'coverage') ? deps.coverage() : queryResource(snap, res);
            return formatResult(v, fmt || 'text');
        } catch (e) { return ''; }   // 宏求值失败返回空串（宏系统的通用约定），不炸掉整条 prompt
    };
    return {
        [`${NS}Snapshot`]: one('snapshot', 'json'),
        [`${NS}Protagonist`]: one('protagonist', 'text'),
        [`${NS}Chars`]: one('characters', 'text'),
        [`${NS}Clock`]: one('clock', 'text'),
        [`${NS}Items`]: one('moneyLedger', 'text'),
        [`${NS}Coverage`]: one('coverage', 'text'),
        [`${NS}Recall`]: one('recallAudit', 'text')
    };
}
async function registerMacro(report, deps) {
    const table = macroTable(deps);
    const names = Object.keys(table);
    // 路径 A：实验性宏引擎（支持参数化宏 {{lonshaGet::clock}}）
    try {
        const pu = await deps.dynamicImport('/scripts/power-user.js');
        if (pu && pu.power_user && pu.power_user.experimental_macro_engine) {
            const ms = await deps.dynamicImport('/scripts/macros/macro-system.js');
            if (ms && ms.macros && typeof ms.macros.register === 'function') {
                for (const [name, fn] of Object.entries(table)) {
                    ms.macros.register(name, { category: (ms.MacroCategory && ms.MacroCategory.CHAT) || 'chat', handler: fn, description: `LonSha 记忆引擎只读读数：${name}` });
                }
                // 参数化宏：{{lonshaGet::<resource>}}
                try {
                    ms.macros.register(`${NS}Get`, {
                        category: (ms.MacroCategory && ms.MacroCategory.CHAT) || 'chat',
                        handler: (args) => {
                            const raw = String((args && (args.resource || args.value || args._)) || '').trim();
                            const norm = RESOURCES.find(r => r.toLowerCase() === raw.toLowerCase());
                            if (!norm) return '';
                            const snap = deps.snapshot();
                            return formatResult(norm === 'coverage' ? deps.coverage() : queryResource(snap, norm), 'text');
                        },
                        description: 'LonSha 记忆引擎只读读数（参数：resource）',
                        parameters: [{ name: 'resource', optional: true, type: 'string', sampleValue: 'clock', description: '资源名：' + RESOURCES.join('/') }]
                    });
                    report.macro.parameterized = true;
                } catch (_e) { report.macro.parameterized = false; }
                report.macro.state = 'ready'; report.macro.path = 'macro-system'; report.macro.reason = null;
                return report;
            }
        }
    } catch (_e) { /* 落到经典路径 */ }
    // 路径 B：经典 MacrosParser（无参数化）
    try {
        const legacy = await deps.dynamicImport('/scripts/macros.js');
        const parser = legacy && legacy.MacrosParser;
        if (parser && typeof parser.registerMacro === 'function') {
            for (const [name, fn] of Object.entries(table)) {
                parser.registerMacro(name, fn, `LonSha 记忆引擎只读读数：${name}`);
            }
            report.macro.state = 'ready'; report.macro.path = 'macros'; report.macro.parameterized = false; report.macro.reason = null;
            return report;
        }
        report.macro.state = 'failed';
        report.macro.reason = '未找到可用的宏注册设施（macro-system / macros.js 均不可用）';
    } catch (e) {
        report.macro.state = 'failed';
        report.macro.reason = String((e && e.message) || e);
    }
    return report;
}

/* ---------- ④ [v3.467.0] 玩法流派预设斜杠命令：`/lonsha-preset <档位>` ----------
 *  与 ①②③ 的唯一区别：**它会写配置**。写入路径刻意做成「与设置页按钮同一条」：
 *    1) 取值来源 = 宿主现算的 `deps.configRead()`（不缓存快照，避免「面板显示旧值」）；
 *    2) 逐键调用注入的 `deps.configWrite(k, v)`；
 *    3) 落盘由注入的 `deps.configSave()` 完成（宿主传的就是 `config.saveConfig`）。
 *  三条都由宿主注入 ⇒ 本模块不 import 任何宿主模块、不碰 localStorage，
 *  单测可以只测「算了哪些键、调了几次写、没写凭据」。
 *  参数形态：
 *    `/lonsha-preset mystery`        直接应用
 *    `/lonsha-preset`                列出四档（先看再改）
 *    `/lonsha-preset mystery --dry`  只预览改写清单，不落盘
 *   ★ 未知档位一律抛错（不静默回落默认档）：静默回落会让用户以为切了档而其实没切。 */
const PRESET_DRY_FLAGS = ['--dry', '-n', '--dry-run'];
async function registerPreset(report, deps) {
    const slot = report.preset;
    try {
        /* [v3.467.0 修·自抓真缺陷] 取库口必须由**宿主**注入，模块不自己取。
         *   三代修法留痕（每一代都是判据顶出来的，不是我想出来的）：
         *   ① 首稿 `global.LonShaGameplayPreset` —— 本仓 UMD 挂的是 `globalThis`，
         *      浏览器里 `global` **是 undefined**（那是 Node 的名字）⇒ 取库口恒 null ⇒
         *      `/lonsha-preset` 在真实宿主里永远回「gameplay-preset.js 未加载」；
         *   ② 改 `(typeof window !== 'undefined' ? window.LonShaGameplayPreset : undefined)` ——
         *      行为对了，但接线扫描器仍报「LonShaGameplayPreset 已挂载但零消费」：
         *      它的消费凭据只从 **index.js 与少数 A1 载体**里抽，本模块不在那张表上，
         *      于是「模块自己取」永远无法被机器认领为一次真实消费；
         *   ③ 正解：宿主注入 `deps.presetModule()`（见 index.js 那一处），模块只调不查。
         *      这同时符合本仓「取库口只在宿主」的既有约定，且 B5 能真读到 `window.` 文本。
         *   为什么前两代单测没抓到：CJS 走 `require` 分支就能拿到模块，压根不读 root。
         *   **是接线扫描器抓的** —— 而它那条红的真实含义是「没有宿主代码认领这个模块」。 */
        const P = (typeof deps.presetModule === 'function' ? deps.presetModule() : null);
        if (!P || typeof P.plan !== 'function') { slot.state = 'failed'; slot.reason = 'gameplay-preset.js 未加载'; return report; }
        if (typeof deps.configRead !== 'function' || typeof deps.configWrite !== 'function') {
            slot.state = 'failed'; slot.reason = '宿主未提供 configRead/configWrite（预设入口不自行写盘）'; return report;
        }
        let parser = null;
        try {
            const mod = await deps.dynamicImport('/scripts/slash-commands/SlashCommandParser.js');
            parser = mod && mod.SlashCommandParser;
        } catch (_e) { parser = null; }
        if (!parser) { slot.state = 'failed'; slot.reason = 'SlashCommandParser 未导出'; return report; }

        const presetNames = P.list().map((x) => x.id);
        const callback = (args, unnamed) => {
            const argv = (Array.isArray(unnamed) ? unnamed.map((x) => String(x == null ? '' : x)) : [])
                .concat(String((args && args.value) || '').trim() ? [String(args.value).trim()] : []);
            const dry = argv.some((a) => PRESET_DRY_FLAGS.indexOf(a) >= 0);
            const wanted = argv.filter((a) => PRESET_DRY_FLAGS.indexOf(a) < 0).join(' ').trim();
            // 无参数 ⇒ 列档（把「看」和「改」分成两个动作：不带参数永远不改东西）
            if (!wanted) {
                return P.list().map((x) => `- ${x.id}（${x.label}）${x.why}\n  ${Object.keys(x.values).map((k) => k + '=' + x.values[k]).join(' ')}`).join('\n')
                    + '\n用法：/lonsha-preset <' + presetNames.join('|') + '> [--dry]';
            }
            const p = P.plan(wanted, deps.configRead() || {});
            if (!p.ok) throw new TypeError(p.reason);   // 未知档位：抛给用户看见（不静默）
            if (dry) {
                const cl = p.changes.length
                    ? p.changes.map((c) => '  ' + c.key + ' ' + String(c.from) + '→' + String(c.to)).join('\n')
                    : '  （当前配置本已是该档，改写 0 键）';
                return '【预览】预设 ' + p.id + '（' + p.label + '）将改写 ' + p.changes.length + ' 键：\n' + cl;
            }
            const res = P.applyPreset(p.id, deps.configRead() || {}, (k, v) => deps.configWrite(k, v));
            if (!res.ok) throw new TypeError(res.reason || '应用失败');
            if (typeof deps.configSave === 'function') {
                try { deps.configSave(); } catch (e) {
                    // 写入成功但落盘失败必须说清（否则重启后「档位自己变回去了」无从解释）
                    return P.receiptLine(res) + '\n⚠️ 配置已改但落盘失败：' + String((e && e.message) || e);
                }
            }
            return P.receiptLine(res);
        };
        const canObject = typeof deps.makeCommandObject === 'function' && typeof parser.addCommandObject === 'function';
        if (canObject) {
            const cmdObj = deps.makeCommandObject({ name: NS + '-preset', callback, resources: presetNames });
            if (cmdObj) {
                parser.addCommandObject(cmdObj);
                slot.state = 'ready'; slot.path = 'addCommandObject'; slot.reason = null; return report;
            }
            slot.reason = 'SlashCommand.fromProps 不可用（无法构造命令对象）';
        }
        if (typeof parser.addCommand === 'function') {
            parser.addCommand(NS + '-preset', callback, [], '切换 LonSha 记忆引擎的玩法流派预设（只改题材参数，不碰凭据）', true, false);
            slot.state = 'ready'; slot.path = 'addCommand'; return report;
        }
        slot.state = 'failed'; slot.reason = slot.reason || 'SlashCommandParser 无 addCommandObject/addCommand';
    } catch (e) {
        slot.state = 'failed';
        slot.reason = String((e && e.message) || e);
    }
    return report;
}
/* ---------- ⑤ [v3.490.0] 召回强度档斜杠命令：`/lonsha-mode <档位>` ----------
 *  与 ④ 同构（都会写配置、都靠宿主注入三条口），差别只有两处：
 *    1) 它调的是 `memory-mode.js`，键集是**另一组**（rerankEnabled / queryRewrite / aiSelectEnabled），
 *       两根轴正交 —— 同一个题材可以配极速本地，也可以配深度全景；
 *    2) 它在应用之后**多读一次**：`applyMode` 刻意不报 `modeAfter`（它不持有调用方配置，
 *       看不见 apply 有没有真写进去），故"现在是哪一档"只能由**宿主**在真写完后再算一遍。
 *       这不是多余的二次确认，而是把「意图」与「结果」分开：模块报它看得到的，宿主报它写得进去的。
 *  参数形态：
 *    `/lonsha-mode`                          列出四档 + 当前落档（先看再改）
 *    `/lonsha-mode decision_balanced`        直接应用
 *    `/lonsha-mode decision_balanced --dry`  只预览改写清单，不落盘
 *   ★ 未知档位一律抛错（不静默回落）：回落会让用户以为切了档而其实没切。 */
const MODE_DRY_FLAGS = ['--dry', '-n', '--dry-run'];
async function registerMemoryMode(report, deps) {
    const slot = report.mode;
    try {
        /* 取库口只由宿主注入（理由同 ④：接线扫描器的消费凭据只认宿主代码里对全局名的直接取值，
         *   模块自己取会被判「已挂载但零消费」）。 */
        const M = (typeof deps.modeModule === 'function' ? deps.modeModule() : null);
        if (!M || typeof M.plan !== 'function') { slot.state = 'failed'; slot.reason = 'memory-mode.js 未加载'; return report; }
        if (typeof deps.configRead !== 'function' || typeof deps.configWrite !== 'function') {
            slot.state = 'failed'; slot.reason = '宿主未提供 configRead/configWrite（召回档入口不自行写盘）'; return report;
        }
        let parser = null;
        try {
            const mod = await deps.dynamicImport('/scripts/slash-commands/SlashCommandParser.js');
            parser = mod && mod.SlashCommandParser;
        } catch (_e) { parser = null; }
        if (!parser) { slot.state = 'failed'; slot.reason = 'SlashCommandParser 未导出'; return report; }

        const modeNames = M.list().map((x) => x.id);
        const callback = (args, unnamed) => {
            const argv = (Array.isArray(unnamed) ? unnamed.map((x) => String(x == null ? '' : x)) : [])
                .concat(String((args && args.value) || '').trim() ? [String(args.value).trim()] : []);
            const dry = argv.some((a) => MODE_DRY_FLAGS.indexOf(a) >= 0);
            const wanted = argv.filter((a) => MODE_DRY_FLAGS.indexOf(a) < 0).join(' ').trim();
            const current = deps.configRead() || {};
            // 无参数 ⇒ 列档 + 报当前落档（把「看」和「改」分成两个动作：不带参数永远不改东西）
            if (!wanted) {
                const cur = M.modeOf(current);
                const desc = M.describe(cur) || { label: cur };
                return M.list().map((x) => `- ${x.id}（${x.label}）${x.why}\n  ${Object.keys(x.values).map((k) => k + '=' + x.values[k]).join(' ')}`).join('\n')
                    + '\n当前：' + cur + '（' + desc.label + '）'
                    + '\n用法：/lonsha-mode <' + modeNames.join('|') + '> [--dry]';
            }
            const p = M.plan(wanted, current);
            if (!p.ok) throw new TypeError(p.reason);   // 未知档：抛给用户看见（不静默）
            if (dry) {
                const cl = p.changes.length
                    ? p.changes.map((c) => '  ' + c.key + ' ' + String(c.from) + '→' + String(c.to)).join('\n')
                    : '  （当前配置本已是该档，改写 0 键）';
                return '【预览】召回档 ' + p.id + '（' + p.label + '）将改写 ' + p.changes.length + ' 键：\n' + cl;
            }
            const res = M.applyMode(p.id, current, (k, v) => deps.configWrite(k, v));
            if (!res.ok) throw new TypeError(res.reason || '应用失败');
            if (typeof deps.configSave === 'function') {
                try { deps.configSave(); } catch (e) {
                    // 写入成功但落盘失败必须说清（否则重启后「档位自己变回去了」无从解释）
                    return M.receiptLine(res) + '\n⚠️ 配置已改但落盘失败：' + String((e && e.message) || e);
                }
            }
            /* 写入后**由宿主**再算一次落档 —— 模块只报 modeBefore，这半步不能省。
             *   不自查的后果：别处有路径在覆盖这几个键时，回执会坚称"已切到智能裁判"，
             *   而用户下一轮看到的行为完全是另一档，且没有任何读数能对上。 */
            const after = M.modeOf(deps.configRead() || {});
            return M.receiptLine(res)
                + (after === p.id ? '\n当前：' + after : '\n⚠️ 写入后自查仍是 ' + after + '（期望 ' + p.id + '）—— 有别的路径在改这几个键');
        };
        const canObject = typeof deps.makeCommandObject === 'function' && typeof parser.addCommandObject === 'function';
        if (canObject) {
            const cmdObj = deps.makeCommandObject({ name: NS + '-mode', callback, resources: modeNames });
            if (cmdObj) {
                parser.addCommandObject(cmdObj);
                slot.state = 'ready'; slot.path = 'addCommandObject'; slot.reason = null; return report;
            }
            slot.reason = 'SlashCommand.fromProps 不可用（无法构造命令对象）';
        }
        if (typeof parser.addCommand === 'function') {
            parser.addCommand(NS + '-mode', callback, [], '切换 LonSha 记忆引擎的召回强度档（只改模型增强开关，不碰凭据与预算）', true, false);
            slot.state = 'ready'; slot.path = 'addCommand'; return report;
        }
        slot.state = 'failed'; slot.reason = slot.reason || 'SlashCommandParser 无 addCommandObject/addCommand';
    } catch (e) {
        slot.state = 'failed';
        slot.reason = String((e && e.message) || e);
    }
    return report;
}
/* ---------- ⑥ 章节弧诊断面：`/lonsha-arc`（只读，从不删章节） ---------- */
/**
 * [v3.490.0] 第六个入口。**为什么它必须存在**（而不是"模块写完就够"）：
 *   chapter-arc.js 是纯函数（指纹 / stale 判定 / 载荷裁剪 / 白名单解析），
 *   纯函数若没有产品端点调用，它在本仓就只是一份**没人认领的库**——
 *   接线扫描器会据此判「已挂载但零消费」，而那条红的真实含义正是
 *   「没有宿主代码认领它」。所以这里给一个**真能按出来**的诊断面：
 *     · `status`  —— 逐章报 ok/stale/invalid + 理由（stale 只是标记，底层与章节都在）
 *     · `payload` —— 按区间裁出载荷并报体积（事件/实体/边/丢弃条数）
 *   ★ 它**不生成**章节（生成要发请求，请求通道归宿主，本模块只造消息）；
 *     也不写任何存储。所以它归「只读入口」，与 preset/mode 的写入槽分开。
 */
async function registerChapterArc(report, deps) {
    const slot = report.arc;
    try {
        /* 取库口只由宿主注入（同 ④⑤：扫描器的消费凭据只认宿主代码里对全局名的字面取值）。 */
        const A = (typeof deps.arcModule === 'function' ? deps.arcModule() : null);
        if (!A || typeof A.fingerprintOf !== 'function' || typeof A.statusOf !== 'function' || typeof A.buildPayload !== 'function') {
            slot.state = 'failed'; slot.reason = 'chapter-arc.js 未加载'; return report;
        }
        if (typeof deps.arcFloors !== 'function' || typeof deps.arcSourcesOf !== 'function') {
            slot.state = 'failed'; slot.reason = '宿主未提供 arcFloors/arcSourcesOf（章节弧入口不自行读聊天）'; return report;
        }
        let parser = null;
        try {
            const mod = await deps.dynamicImport('/scripts/slash-commands/SlashCommandParser.js');
            parser = mod && mod.SlashCommandParser;
        } catch (_e) { parser = null; }
        if (!parser) { slot.state = 'failed'; slot.reason = 'SlashCommandParser 未导出'; return report; }

        const callback = (args, unnamed) => {
            const argv = (Array.isArray(unnamed) ? unnamed.map((x) => String(x == null ? '' : x)) : [])
                .concat(String((args && args.value) || '').trim() ? [String(args.value).trim()] : []);
            const sub = String(argv[0] || 'status').toLowerCase();
            const nums = argv.slice(1).map((x) => Number(x)).filter((n) => isFinite(n));
            if (sub === 'status') {
                const chapters = (typeof deps.arcChapters === 'function' ? (deps.arcChapters() || []) : []);
                const usage = '用法：/lonsha-arc status | /lonsha-arc payload <起始楼> <结束楼>';
                if (!chapters.length) {
                    /* 空表要说清是**还没有**，不是「查过了都正常」——两者在回执上必须长得不一样。 */
                    return '章节弧：暂无章节（本版提供判定与载荷面；章节由压缩管线写入后此处才会列出）\n' + usage;
                }
                const floors = deps.arcFloors() || [];
                const tally = { ok: 0, stale: 0, invalid: 0 };
                const lines = chapters.map((c) => {
                    const src = deps.arcSourcesOf(Number(c && c.floorStart), Number(c && c.floorEnd)) || {};
                    const st = A.statusOf(c, A.fingerprintOf(src), floors);
                    tally[st.status] = (tally[st.status] || 0) + 1;
                    return '- ' + String((c && c.id) || ('CH_' + (c && c.floorStart) + '_' + (c && c.floorEnd)))
                        + '「' + String((c && c.title) || '') + '」 ' + st.status + (st.reason ? '：' + st.reason : '');
                });
                return lines.join('\n') + '\n统计：ok ' + tally.ok + ' / stale ' + tally.stale + ' / invalid ' + tally.invalid
                    + '\n（stale 只是标记：底层事件与章节都没被删，删不删由你决定）';
            }
            if (sub === 'payload') {
                if (nums.length < 2) return '用法：/lonsha-arc payload <起始楼> <结束楼>';
                const from = nums[0];
                const to = nums[1];
                const src = deps.arcSourcesOf(from, to) || {};
                const p = A.buildPayload(src, from, to, typeof deps.arcFloorOf === 'function' ? { floorOf: deps.arcFloorOf } : {});
                const prompt = A.buildPrompt(p);
                const fp = A.fingerprintOf(src);
                return [
                    '章节弧载荷 [' + from + ',' + to + ']：事件 ' + p.events.length + ' / 实体 ' + p.entities.length + ' / 边 ' + p.edges.length,
                    '丢弃 ' + p.dropped + ' 条' + (p.dropped ? '（超出单区间上限，已如实计数）' : ''), 
                    '请求体积：system ' + String(prompt.system).length + ' 字 / user ' + String(prompt.user).length + ' 字',
                    '指纹：swipe=' + fp.swipeSignature + ' source=' + fp.sourceDeltaHash,
                    '（本入口只造消息，不发请求；要生成章节走宿主的压缩管线）'
                ].join('\n');
            }
            throw new TypeError('未知子命令 ' + sub + '（可用：status | payload）');
        };
        const canObject = typeof deps.makeCommandObject === 'function' && typeof parser.addCommandObject === 'function';
        if (canObject) {
            const cmdObj = deps.makeCommandObject({ name: NS + '-arc', callback, resources: ['status', 'payload'] });
            if (cmdObj) {
                parser.addCommandObject(cmdObj);
                slot.state = 'ready'; slot.path = 'addCommandObject'; slot.reason = null; return report;
            }
            slot.reason = 'SlashCommand.fromProps 不可用（无法构造命令对象）';
        }
        if (typeof parser.addCommand === 'function') {
            parser.addCommand(NS + '-arc', callback, [], '查看 LonSha 章节弧状态与载荷体积（只读：不生成、不删除）', true, false);
            slot.state = 'ready'; slot.path = 'addCommand'; return report;
        }
        slot.state = 'failed'; slot.reason = slot.reason || 'SlashCommandParser 无 addCommandObject/addCommand';
    } catch (e) {
        slot.state = 'failed';
        slot.reason = String((e && e.message) || e);
    }
    return report;
}
/* ---------- ⑦ 换季继承包：`/lonsha-season`（只算不写） ---------- */
/**
 * [v3.490.0] 第七个入口。同 ⑥ 的理由：纯函数模块必须有产品端点认领，否则就是无人消费的库。
 *   ★ 它**不落盘**：写文件是宿主的导出面板该干的事（要处理路径、编码、覆盖确认、
 *     下载/分享通道）。这里只回答「导出会得到什么」——字数、条目数、被跳过的实体、
 *     被截断的字数，外加一段预览。把"算"和"写"分开，是为了让"写坏了"永远不是本模块的锅。
 */
async function registerSeasonExport(report, deps) {
    const slot = report.season;
    try {
        const S = (typeof deps.seasonModule === 'function' ? deps.seasonModule() : null);
        if (!S || typeof S.buildHandoverMarkdown !== 'function' || typeof S.buildWorldInfoJson !== 'function') {
            slot.state = 'failed'; slot.reason = 'season-export.js 未加载'; return report;
        }
        if (typeof deps.arcSourcesOf !== 'function') {
            slot.state = 'failed'; slot.reason = '宿主未提供 arcSourcesOf（换季包不自行读聊天）'; return report;
        }
        let parser = null;
        try {
            const mod = await deps.dynamicImport('/scripts/slash-commands/SlashCommandParser.js');
            parser = mod && mod.SlashCommandParser;
        } catch (_e) { parser = null; }
        if (!parser) { slot.state = 'failed'; slot.reason = 'SlashCommandParser 未导出'; return report; }

        const callback = (args, unnamed) => {
            const argv = (Array.isArray(unnamed) ? unnamed.map((x) => String(x == null ? '' : x)) : [])
                .concat(String((args && args.value) || '').trim() ? [String(args.value).trim()] : []);
            const sub = String(argv[0] || 'md').toLowerCase();
            const nums = argv.slice(1).map((x) => Number(x)).filter((n) => isFinite(n));
            /* 区间缺省取全量：换季导出的默认语义就是「整个档」，要局部得显式给两个楼层。
             *   全量区间用一个足够大的上界而不是 chat.length —— 宿主那只口自己会夹住。 */
            const from = nums.length >= 1 ? nums[0] : 0;
            const to = nums.length >= 2 ? nums[1] : Number.MAX_SAFE_INTEGER;
            const graph = deps.arcSourcesOf(from, to) || {};
            const chapters = (typeof deps.arcChapters === 'function' ? (deps.arcChapters() || []) : []);
            const usable = chapters.filter((c) => String(c && c.status) === 'ok');
            const droppedChapters = chapters.length - usable.length;
            const usage = '用法：/lonsha-season md [起始楼 结束楼] | /lonsha-season worldinfo [起始楼 结束楼]';
            /* ★ 章节状态的诚实披露：换季包只吃 ok 章节，若有多条 stale/invalid，
             *   必须在这里说出来（否则用户以为"上一季的章节都继承了"，其实一条没进）。 */
            const chapterLine = chapters.length
                ? '章节：可用 ' + usable.length + ' / 共 ' + chapters.length
                    + (droppedChapters ? '（' + droppedChapters + ' 条非 ok 未进包 —— 它们是旧摘要，不进新档）' : '')
                : '章节：暂无（总览将退化为重要事件列表）';
            if (sub === 'md') {
                const md = S.buildHandoverMarkdown(graph, chapters, typeof deps.seasonOptions === 'function' ? (deps.seasonOptions() || {}) : {});
                const head = String(md).split('\n').slice(0, 12).join('\n');
                return [
                    '换季继承包（Markdown）：' + String(md).length + ' 字',
                    chapterLine,
                    '预览：\n' + head,
                    '（完整文本由宿主的导出通道落盘；本入口只算不写）',
                    usage
                ].join('\n');
            }
            if (sub === 'worldinfo' || sub === 'wi') {
                const wi = S.buildWorldInfoJson(graph, chapters, typeof deps.seasonOptions === 'function' ? (deps.seasonOptions() || {}) : {});
                const parsed = JSON.parse(wi.json);
                const keys = Object.keys(parsed.entries || {});
                return [
                    '换季继承包（世界书 JSON）：' + String(wi.json).length + ' 字节 / ' + wi.entries + ' 条',
                    chapterLine,
                    '条目：' + keys.slice(0, 10).map((k) => k + '=' + (parsed.entries[k].comment || '')).join('，')
                        + (keys.length > 10 ? ' …' : ''),
                    wi.skipped ? '⚠️ 跳过 ' + wi.skipped + ' 个无名字实体（世界书条目 key 空 = 永不触发的僵尸条目）' : '实体 key 全部非空',
                    wi.cut ? '⚠️ 有内容被截断共 ' + wi.cut + ' 字（单条上限 ' + S.MAX_ENTRY_CHARS + '）' : '无截断',
                    '（JSON 由宿主的导出通道落盘；本入口只算不写）',
                    usage
                ].join('\n');
            }
            throw new TypeError('未知子命令 ' + sub + '（可用：md | worldinfo）');
        };
        const canObject = typeof deps.makeCommandObject === 'function' && typeof parser.addCommandObject === 'function';
        if (canObject) {
            const cmdObj = deps.makeCommandObject({ name: NS + '-season', callback, resources: ['md', 'worldinfo'] });
            if (cmdObj) {
                parser.addCommandObject(cmdObj);
                slot.state = 'ready'; slot.path = 'addCommandObject'; slot.reason = null; return report;
            }
            slot.reason = 'SlashCommand.fromProps 不可用（无法构造命令对象）';
        }
        if (typeof parser.addCommand === 'function') {
            parser.addCommand(NS + '-season', callback, [], '生成换季存档继承包（Markdown / 世界书 JSON，只算不写）', true, false);
            slot.state = 'ready'; slot.path = 'addCommand'; return report;
        }
        slot.state = 'failed'; slot.reason = slot.reason || 'SlashCommandParser 无 addCommandObject/addCommand';
    } catch (e) {
        slot.state = 'failed';
        slot.reason = String((e && e.message) || e);
    }
    return report;
}
/**
 * [v3.493.0] 两只 arc 数据口的**唯一实现**（从 index.js 下沉）。
 *   为什么下沉：入口行数棘轮（L22-O1 R2「只降不涨」）要求 index.js 瘦身，而这两口是纯读逻辑
 *   （读宿主现场 + 按 floor-ledger 的 fpOf 取内容指纹），与「七入口注册」是同一件事的两半。
 *   为什么这里不自己取库：本模块的纪律是「不自取依赖、只吃注入」——chat 与 floor-ledger
 *   都以 thunk 形式注入。两只口**都不抛**（宿主畸形输入不得外抛，与 M4 同规格）。
 */
function arcFloorsOf(chatThunk) {
    try {
        const chat = typeof chatThunk === 'function' ? chatThunk() : null;
        if (!Array.isArray(chat)) return [];
        const out = [];
        for (let i = 0; i < chat.length; i += 1) if (chat[i]) out.push(i);
        return out;
    } catch (_e) { return []; }
}
function arcSourcesOf(chatThunk, from, to, ledgerThunk) {
    try {
        const chat = typeof chatThunk === 'function' ? chatThunk() : null;
        if (!Array.isArray(chat)) return { swipes: [], sources: [] };
        const L = typeof ledgerThunk === 'function' ? ledgerThunk() : null;
        const swipes = [];
        const sources = [];
        const lo = Math.max(0, Number(from) || 0);
        const hi = Math.min(chat.length - 1, Number(to) || 0);
        for (let i = lo; i <= hi; i += 1) {
            const m = chat[i];
            if (!m) continue;
            swipes.push({ floorId: i, swipeId: Number(m.swipe_id) || 0 });
            /* 内容指纹优先取 floor-ledger 的 fpOf（与账本同源，避免两套口径）；模块缺席时留空串 ——
             *   空串会让指纹变，从而判 stale 而不是判 ok（错的方向必须是「宁可说旧」）。 */
            sources.push({ floorId: i, fp: (L && typeof L.fpOf === 'function') ? String(L.fpOf(m) || '') : '' });
        }
        return { swipes: swipes, sources: sources };
    } catch (_e) { return { swipes: [], sources: [] }; }
}
/**
 * [v3.493.0] 宿主侧注册入口：把「deps 组装」从 index.js 收进来（原来是 100 余行宿主闭包）。
 *   `host` 是宿主实例（读 engine / _chapterArcs）；`libs` 是宿主提供的**取库口与日志口**
 *   （presetModule / modeModule / arcModule / seasonModule / floorLedger / errLog）。
 *   * 取库口为什么由宿主给而不是这里自己摸 window：接线扫描器按「宿主文件里的全局名字面」认消费方，
 *     模块自取会让那些模块被判「已挂载但零消费」——那条红的真实含义是「没有宿主代码认领它」。
 */
async function registerFromHost(host, libs = {}) {
    const H = host || {};
    const L = libs || {};
    const logErr = typeof L.errLog === 'function' ? L.errLog : function () {};
    const chatOf = () => (typeof window !== 'undefined' && window.SillyTavern?.getContext?.()?.chat) || null;
    const deps = {
        snapshot: () => {
            try { return (typeof window !== 'undefined' && window.lonsha_memory_bridge_v1 && window.lonsha_memory_bridge_v1.snapshot) || null; }
            catch (e) { return null; }
        },
        coverage: () => {
            try { return (H.engine && typeof H.engine._floorLedgerCoverage === 'function') ? H.engine._floorLedgerCoverage() : null; }
            catch (e) { return null; }
        },
        presetModule: L.presetModule,
        modeModule: L.modeModule,
        arcModule: L.arcModule,
        seasonModule: L.seasonModule,
        arcFloors: () => arcFloorsOf(chatOf),
        arcChapters: () => (Array.isArray(H._chapterArcs) ? H._chapterArcs : []),
        arcSourcesOf: (from, to) => arcSourcesOf(chatOf, from, to, L.floorLedger),
        /* config 三薄口**只由宿主注入**（唯一实现在 index.js）：这里刻意不留退路 ——
         *   补一份「读 host.engine.config」的默认实现就等于第二份真源，而 v3467 E2 的口径是
         *   「缺注入则入口如实 failed」，不是「悄悄替宿主猜一个」。 */
        configRead: L.configRead,
        configWrite: L.configWrite,
        configSave: L.configSave,
        dynamicImport: (p) => import(/* @vite-ignore */ p)
    };
    return register(deps);
}

/**
 * 主入口：按依赖注入注册三入口。
 * deps = { snapshot(), coverage(), makeCommandObject?, dynamicImport? }
 * 契约：
 *   · **绝不抛**——三个入口任一失败都只是该入口 state='failed'；
 *   · **幂等**——同一实例重复调用不重复注册（宿主重复 init 时不该报「已声明」错）；
 *   · 返回 report（含 capabilities 三态 + apiVersion），供桥外供与诊断面读取。
 */
async function register(deps = {}) {
    const report = makeReport();
    const D = {
        snapshot: typeof deps.snapshot === 'function' ? deps.snapshot : () => null,
        coverage: typeof deps.coverage === 'function' ? deps.coverage : () => null,
        makeCommandObject: deps.makeCommandObject,
        dynamicImport: typeof deps.dynamicImport === 'function' ? deps.dynamicImport : ((p) => import(/* @vite-ignore */ p))
    };
    if (register._done) { register._report.global.state = probeGlobal(makeReport()).global.state; return register._report; }
    probeGlobal(report);
    await registerMacro(report, D);
    await registerSlash(report, D);
    /* [v3.467.0] 第四个入口 `/lonsha-preset`：**唯一一个会改配置的入口**。
     *   ★ 与本模块「三入口全部只读」的边界怎么共存（这条必须说清，否则下一个人会以为越界）：
     *     · 它不改任何**账**（记忆条目/楼层/台账），只改本插件**自有配置键**，
     *       且键集由 gameplay-preset.js 的白名单限定（凭据类键运行时可校验拒绝）；
     *     · 它的写入最终仍走 ConfigManager.saveConfig —— 与设置页点按钮**完全同一条路**，
     *       不新开持久化通道、不绕过任何校验；
     *     · 它的 `apply` 由这里注入，模块自身不碰 config、不碰 localStorage。
     *   独立成败：注册失败只让它自己 state='failed'，连坐不到斜杠/宏（见上两条的既有纪律）。 */
    await registerPreset(report, deps);
    /* [v3.490.0] 第五个入口 `/lonsha-mode`：召回强度档。
     *   ★ 它与预设是**两根正交的轴**，为什么仍放在同一个 register 里：
     *     两者共用同一条「configRead → 逐键 configWrite → configSave」写入路径，
     *     分家只会造出第二条写入通道（那才是危险的东西）。正交的是**键集**，不是通道。 */
    await registerMemoryMode(report, deps);
    /* [v3.490.0] 第六个入口 `/lonsha-arc`：章节弧诊断面（**只读**）。
     *   放在 register 里的理由与 ④⑤ 不同：它不写配置、不与任何写入路径共享通道，
     *   纯粹是"同一张注册表、同一次注册动作"。分家只会让宿主多记一个注册点，
     *   却得不到任何边界收益。 */
    await registerChapterArc(report, deps);
    /* [v3.490.0] 第七个入口 `/lonsha-season`：换季继承包（**只算不写**）。
     *   与 ⑥ 共用 arcSourcesOf 这只数据口：两者读的是同一份存储，
     *   分成两个取数口只会有两种结果 —— 要么重复实现，要么两处口径不一致。 */
    await registerSeasonExport(report, deps);
    register._done = true;
    register._report = report;
    return report;
}
/** 只读最近一次注册结果（未注册过返回 null——「没试过」与「试了失败」不是一件事）。 */
function lastReport() { return register._report || null; }
/** 供测试与宿主复用（不注册，只取值）。 */
function snapshotOf(deps) { return { resources: RESOURCES, apiVersion: API_VERSION, ns: NS }; }

/* 供测试与宿主复用：registerPreset 单独导出，理由是 `register()` 带进程级幂等标记
 *   （`register._done`），重复调用不会再注册到新 parser —— 单测若只能走 register，
 *   第二个用例起就拿到 undefined 回调，会写出「假绿」。导出它让「注册动作」可独立驱动。
 *   注意：直接调用它**不置** `_done`，也不改 `register._report`（不带副作用）。 */
const api = { register, registerPreset, registerMemoryMode, registerChapterArc, registerSeasonExport, registerFromHost,
    arcFloorsOf, arcSourcesOf, lastReport, queryResource, formatResult, macroTable, RESOURCES, API_VERSION, NS, snapshotOf };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
if (typeof global !== 'undefined' && global) {
    try { global.LonShaPublicInterface = Object.freeze(api); } catch (_e) { /* 忽略 */ }
}
return api;
})(typeof window !== 'undefined' ? window : globalThis);