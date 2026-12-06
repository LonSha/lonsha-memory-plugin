/* ============================================================
 * memory-mode.js — [v3.490.0] 召回强度档（四种记忆模式，一个动作一条回执）
 * ------------------------------------------------------------
 * 【为什么要有这一面 / 修前实测后果】
 *   `gameplay-preset.js` 解决的是「同一**题材**该一起调的那组键」（预算/注入策略/混合权重）。
 *   但召回链路上还有另一根正交的轴：**到底用不用模型增强，用几个**。
 *   实测（v3.490.0 的设置面）这根轴上散着三个开关：
 *     rerankEnabled / queryRewrite / aiSelectEnabled，默认全关，
 *   且文案只讲单个开关的代价，不讲「这三个该成组地选」。
 *
 * 【为什么是三个键，而不是 memograph 的四个】
 *   memograph 的第四维是**决策裁判**：一次请求同时裁决「远期事件 / 章节弧 / 开放伏笔」。
 *   本仓今天只有**事件**这一层（没有章节弧，也没有结构化成集合的开放伏笔），
 *   硬加一个 `decisionArbiterEnabled` 就是**声明一个尚不存在的裁决面** ——
 *   面板上写着"开"，召回链里没有一行读它，用户花了一次请求却看不到任何差别。
 *   故本模块只用**已经被真实消费**的三个键（rerankEnabled → engine-recall、
 *   queryRewrite → memory-organs、aiSelectEnabled → index），四档全部由它们拼出。
 *   「智能裁判」档落在 aiSelect 上 —— 它本来就是"粗召回候选 → 模型一次挑 ID"，
 *   与 decider 的机制同形（只输出 ID、绝不改写原文），差别只在裁决面宽度。
 *   等章节弧落地、伏笔集合结构化之后，把第四维加回来是**加一档**，不是改接口。
 *   后果是两种极端都常见：① 全都关着，抱怨「早期记忆召不回来」；
 *   ② 听说精排准就全开，每轮多烧 3~4 次请求，然后关掉整条召回。
 *
 * 【本模块的职责（一个动作，一条回执）】
 *   ① `list()` 给出四档与每档**将被改写的键值** —— 先看再改，不盲打；
 *   ② `plan(id, current)` 是**纯函数**：只算「会改哪些键、从什么改到什么」，
 *      不写盘、不碰 config 对象、不读 localStorage；
 *   ③ 应用必须由调用方执行（`applyMode` 只接受注入进来的 `apply` 回调）——
 *      「算」与「写」分开，单测可只测算，宿主可只测写。
 *
 * 【与 gameplay-preset 的关键差别：**不落标签键**】
 *   gameplay-preset 会额外写一个 `gameplayPreset` 标签，因为题材参数是**用户自由调**的，
 *   标签是唯一能回答「这批值当初来自哪一档」的地方。
 *   记忆模式相反：它是**四个布尔开关的组合**，组合本身就可复算。
 *   再存一个 `memoryMode` 标签只会多出一种失败形态 ——「标签说智能裁判、开关其实是极速本地」，
 *   而且这种自相矛盾**没有任何判据能抓到**（标签是写进去的，不是算出来的）。
 *   故本模块**只按开关反推**：`modeOf(cur)` 逐档比对，三键全符才算该档，
 *   任何一处不符即 `custom`。**推不出就说不出来，不撒谎。**
 *
 * 【本模块**不做**什么（边界，三条硬纪律）】
 *   ① **不碰凭据**：只写四个布尔键，`apiKey` / `secondaryApis` / `*Url` 等一律不进模式表；
 *      并在 `_assertNoSecrets` 里做成运行时可校验（表里出现密钥类键即抛错，不靠人眼）。
 *   ② **不动预算与题材参数**：`injectionBudget` / `hybridAlpha` / `budgetStrategy` 归
 *      gameplay-preset 管。两根轴正交 —— 同一个题材可以配极速本地，也可以配深度全景。
 *   ③ **不改召回算法本身**：本模块只是把三个已有开关按档位摆好，不新增第二条召回链。
 *
 * 【出处】四种档位划分吸收 memograph（SillyTavern 网状记忆扩展）的 memoryMode.ts：
 *   它用 极速本地 / 智能裁判 / 深度全景 / 经典重排 四档把「用哪几种模型增强」命名化。
 *   本仓照搬的是**命名与正交性**，不照搬它的参数（它是 TypeScript/Preact/Vite 构建，
 *   且自带 IndexedDB 持久层；本仓是零构建 CJS/IIFE，持久层在宿主侧）。
 * ============================================================ */
'use strict';
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        var api = factory();
        /* ★ 挂载必须用**全仓被机器认得的字面前缀**（窗口名要被 `_consumption_lib` 的
         *   `HOST_MOUNT_RE` 抽出来）。写成 `root.X = api` 语义上没错，但机器不识，
         *   后果是 extra_js seam 台账判 orphan + 接线扫描报「已挂载但零消费」。
         *   故写成字面 `globalThis.LonShaMemoryMode`，root 分支只为极老环境不抛。 */
        if (typeof globalThis !== 'undefined') {
            globalThis.LonShaMemoryMode = api;
        } else {
            root.LonShaMemoryMode = api;
        }
    }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    var VERSION = '3.490.0';

    /* 密钥类键的权威判据：模式表若出现这些键，装载期就抛错（不是等人眼检查）。 */
    var SECRET_KEY_PATTERNS = [
        /key$/i, /token$/i, /secret$/i, /password$/i, /^apiUrl$/i, /^apiKey$/i,
        /Url$/i, /^secondaryApis$/i, /Prompt$/i, /Model$/i
    ];

    /**
     * 四档召回强度。每一档 = 「这三个开关该一起怎么摆」。
     * 每档的取舍理由写在注释里 —— 没有理由的档位只是口味，不该进代码。
     */
    var MODES = {
        /* 极速本地：四键全关，召回只走本地 BM25 + 图谱扩散（向量若已启用照旧走，
         *   向量不是"模型增强"而是索引，关掉它等于关掉一半索引，不属本轴）。
         *   适用：纯本地玩、或已经因为延迟把召回关掉的人。代价：早期记忆靠词面命中。 */
        fast_local: {
            label: '极速本地',
            tag: '零额外请求',
            why: '只走本地 BM25 + 图谱扩散：四类模型增强全关，每轮 0 次额外请求',
            latency: '0 次',
            values: {
                rerankEnabled: false,
                queryRewrite: false,
                aiSelectEnabled: false
            }
        },
        /* 智能裁判（推荐）：本地粗召回之后，由**副模型一次性挑 ID**（不逐条打分、不改写原文）。
         *   落在 aiSelect 键上的理由（说清，否则下一个人会以为这是偷懒）：
         *   本仓「一次请求挑 ID」这件事今天只有 aiSelect 在做（index.js 里被真实消费）；
         *   memograph 的 decider 多出来的只是**裁决面宽度**（能同时挑章节弧与开放伏笔），
         *   而本仓这两层还没有。同一个机制只该有**一个开关**：再造一个 decisionArbiterEnabled
         *   去调同样的"候选 → 挑 ID"，两个开关各自半开就会互相打架，且没人能说出区别。
         *   为什么不默认开精排：精排要对每条候选打分，n 条候选 = n 次判断（或一次长输出），
         *   裁判是**一次列表式裁决**，同一份候选只花一次请求，还能表达「这几条要、那几条不要」。
         *   适用：绝大多数剧情向对话。代价：每轮 1 次快模型请求。 */
        decision_balanced: {
            label: '智能裁判',
            tag: '推荐',
            why: '本地粗召回后由副模型一次性挑 ID（只选不改写），关掉精排与查询重写：每轮 1 次请求',
            latency: '1 次',
            values: {
                rerankEnabled: false,
                queryRewrite: false,
                aiSelectEnabled: true
            }
        },
        /* 深度全景：三键全开，最准最慢。
         *   三者不是重复，各自改的是链路上一段：
         *     rewrite 改**查询**（进来什么话）→ aiSelect 挑**粗召回候选**（哪些留下）
         *     → rerank 逐条**打分**（谁排前面）。三段串联，缺一段就少一层筛。
         *   适用：千楼长档、关键剧情回放。代价：每轮 3~4 次请求，明显拖慢生成。 */
        deep_precision: {
            label: '深度全景',
            tag: '最准最慢',
            why: '查询重写 + 前置精选 + 精排三层全开：每轮 3~4 次请求，换最高命中',
            latency: '3~4 次',
            values: {
                rerankEnabled: true,
                queryRewrite: true,
                aiSelectEnabled: true
            }
        },
        /* 经典重排：只开 LLM 精排，其余关。
         *   这是 v3.x 早期的既有行为（老用户升级后不想被改配置，可一键回到这个组合）。
         *   与智能裁判的差别只在「怎么用一个模型」：经典是逐条打分换次第（不删条目），
         *   智能裁判是一次挑 ID（真会删条目）。前者保长度、后者省 token，各有适用面。 */
        classic_rerank: {
            label: '经典重排',
            tag: '老行为',
            why: '只开 LLM 精排（逐条打分），关掉重写/精选/裁判：每轮 1 次请求',
            latency: '1 次',
            values: {
                rerankEnabled: true,
                queryRewrite: false,
                aiSelectEnabled: false
            }
        }
    };

    /** 本模块只会写这些键（白名单即声明：表里没登记的键，plan 不改、apply 不写）。 */
    var TUNABLE_KEYS = Object.freeze(Object.keys(
        Object.keys(MODES).reduce(function (acc, id) {
            Object.keys(MODES[id].values).forEach(function (k) { acc[k] = 1; });
            return acc;
        }, {})
    ));

    /** 反推用的键序：modeOf 必须按同一顺序比对（顺序变了结论不变，但可读性靠它）。 */
    var MODE_KEYS = TUNABLE_KEYS;

    var MODE_IDS = Object.freeze(Object.keys(MODES));

    function _assertNoSecrets(id) {
        var vals = (MODES[id] && MODES[id].values) || {};
        var bad = Object.keys(vals).filter(function (k) {
            return SECRET_KEY_PATTERNS.some(function (re) { return re.test(k); });
        });
        if (bad.length) {
            throw new Error('召回档 ' + id + ' 含凭据/提示词类键（禁止进模式表）：' + bad.join(','));
        }
    }
    /* 装载即校验：今天没错不等于明天没错（改天加档位就可能漏），故初始化时全表扫一遍。 */
    MODE_IDS.forEach(_assertNoSecrets);

    /** 档位清单（先看再改）。 */
    function list() {
        return MODE_IDS.map(function (id) {
            return {
                id: id,
                label: MODES[id].label,
                tag: MODES[id].tag,
                why: MODES[id].why,
                latency: MODES[id].latency,
                values: Object.assign({}, MODES[id].values)
            };
        });
    }

    /** id 归一：大小写 / 连字符 / 空格都容忍，未知值返回 null（**不**静默回落成默认档）。 */
    function normalizeId(raw) {
        var s = String(raw == null ? '' : raw).trim().toLowerCase().replace(/[\s-]+/g, '_');
        if (MODES[s]) return s;
        var byLabel = MODE_IDS.filter(function (k) {
            return MODES[k].label === String(raw == null ? '' : raw).trim();
        })[0];
        return byLabel || null;
    }

    /**
     * 纯计算：给出「应用该档会改什么」。
     * @param {string} id       档位 id（容忍大小写/连字符/中文 label）
     * @param {object} current  当前配置（只读，不被修改）
     * @returns {{ok:boolean, reason?:string, id?:string, changes?:Array, noop?:Array}}
     *   未知档位 ⇒ ok:false + reason（静默回落会让用户以为切了档却没切）。
     */
    function plan(id, current) {
        var key = normalizeId(id);
        if (!key) {
            return { ok: false, reason: '未知召回档：' + String(id == null ? '' : id) + '（可用：' + MODE_IDS.join(' / ') + '）' };
        }
        _assertNoSecrets(key);
        var cur = (current && typeof current === 'object') ? current : {};
        var vals = MODES[key].values;
        var changes = [];
        var noop = [];
        MODE_KEYS.forEach(function (k) {
            var want = vals[k];
            var has = Object.prototype.hasOwnProperty.call(cur, k);
            var now = cur[k];
            if (has && now === want) { noop.push({ key: k, value: want }); return; }
            changes.push({ key: k, from: has ? now : '(未设置)', to: want });
        });
        return {
            ok: true,
            id: key,
            label: MODES[key].label,
            tag: MODES[key].tag,
            why: MODES[key].why,
            latency: MODES[key].latency,
            changes: changes,
            noop: noop
        };
    }

    /**
     * 反推当前是哪一档（本模块唯一"读"的入口）。
     * @returns {string} 四档之一，或 'custom'
     *   为什么反推而不是读标签：标签是写进去的、可漂移的；开关是**真被消费**的。
     *   两个读数不一致时，用户看到的行为永远跟开关走，所以档位必须从开关算。
     *
     *   ★ 缺键**不猜**：四个键里少任何一个（老配置 / 升级中途 / 被别处删了）都返回 'custom'，
     *     不把 undefined 当 false —— 「没设置」与「关掉了」是两件事，把它们判成同一档，
     *     等于替用户宣布了一个他没做过的选择。读不出就说不出来。
     */
    function modeOf(current) {
        var cur = (current && typeof current === 'object') ? current : {};
        for (var i = 0; i < MODE_IDS.length; i += 1) {
            var id = MODE_IDS[i];
            var vals = MODES[id].values;
            var hit = MODE_KEYS.every(function (k) {
                if (!Object.prototype.hasOwnProperty.call(cur, k)) return false;   // 缺键不猜
                return Boolean(cur[k]) === Boolean(vals[k]);
            });
            if (hit) return id;
        }
        return 'custom';
    }

    /** 描述某档（面板/斜杠命令用，不各写一份文案）。custom 没有档位表，单独给一句。 */
    function describe(id) {
        var key = normalizeId(id);
        if (!key) {
            return id === 'custom'
                ? { id: 'custom', label: '自定义', why: '四个开关的组合不落在任何一档上（手动调过），照当前开关跑', latency: '按开关' }
                : null;
        }
        return {
            id: key,
            label: MODES[key].label,
            tag: MODES[key].tag,
            why: MODES[key].why,
            latency: MODES[key].latency
        };
    }

    /**
     * 应用档位：**只做编排，不做写入**。
     *   `apply(key, value)` 由调用方注入（通常是 `(k,v) => { cfg[k]=v; }`），
     *   本模块不接触 config 内部结构、不读也不写 localStorage。
     * @returns {{ok:boolean, changed:number, keys:Array, plan:object, modeBefore:string}}
     *
     * ★ 回执**不报「现在是哪一档」**：本模块不持有调用方的配置对象，`apply` 有没有真写进去
     *   它看不见。硬报一个 `modeAfter: p.id` 就是拿**意图**冒充**结果** —— 比如写入被别处
     *   拦下（键被锁 / 写在副本上）时会报「已切到智能裁判」而实际没切。故这里只报 `modeBefore`（这是它真读得到的），
     *   应用之后请调用方自己 `modeOf(cfg)` 自查一次；两步都在台面上，谁也没替谁担保。
     */
    function applyMode(id, current, apply) {
        var p = plan(id, current);
        if (!p.ok) return { ok: false, reason: p.reason, changed: 0, keys: [], plan: p };
        if (typeof apply !== 'function') {
            return { ok: false, reason: '缺少 apply 回调（本模块不自行写盘）', changed: 0, keys: [], plan: p };
        }
        var keys = [];
        p.changes.forEach(function (c) {
            apply(c.key, c.to);
            keys.push(c.key);
        });
        return { ok: true, changed: keys.length, keys: keys, plan: p, modeBefore: modeOf(current) };
    }

    /** 一行回执（斜杠命令与设置面板共用，不各写一份格式）。 */
    function receiptLine(res) {
        if (!res || res.ok !== true) return '召回档未应用：' + ((res && res.reason) || '未知原因');
        var p = res.plan || {};
        if (!res.changed) {
            return '召回档 ' + p.id + '（' + p.label + '）：当前配置本已是该档，改写 0 键';
        }
        var list = (p.changes || []).map(function (c) { return c.key + ' ' + String(c.from) + '→' + String(c.to); });
        return '召回档 ' + p.id + '（' + p.label + '）改写 ' + res.changed + ' 键：' + list.join('，');
    }

    return Object.freeze({
        VERSION: VERSION,
        MODES: MODES,
        MODE_IDS: MODE_IDS,
        MODE_KEYS: MODE_KEYS,
        TUNABLE_KEYS: TUNABLE_KEYS,
        list: list,
        normalizeId: normalizeId,
        plan: plan,
        modeOf: modeOf,
        describe: describe,
        applyMode: applyMode,
        receiptLine: receiptLine
    });
});