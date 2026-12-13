/* ============================================================
 * player-pages-c.js — [L27 批次 C · 读数面] O13 用量 / O14 通道 / O15 模型 / O16 CSE
 * ------------------------------------------------------------
 * 这四项的引擎都在被宿主调用，但玩家看不到读数。本批只做**读数面**，纪律同批次 A/B：
 *   · 引擎模块不在装载面 -> absent（如实说能力不在）；
 *   · 引擎在、宿主侧还没有可读状态 -> empty（是「还没有」，不是「坏了」）；
 *   · 取值抛错 -> error（骨架 safe 负责，原文带出）；
 *   · 读到的每个数都来自**引擎常量或宿主状态**，本模块不编任何数字。
 *
 * 写回一律不做：升池 / 改通道 / 换模型 / 改 CSE 参数都要走确认与落盘，
 *   属于「下一刀」；页面如实标「只读」，不把只读伪装成可操作（本仓治过多次）。
 * ============================================================ */
(function (root, factory) {
    const api = factory(root);
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (typeof window !== 'undefined') window.LonShaPlayerPagesC = api;
    if (typeof globalThis !== 'undefined') globalThis.LonShaPlayerPagesC = api;
})(typeof window !== 'undefined' ? window : globalThis, function (root) {
    'use strict';
    const VERSION = '1.0.0';
    const BATCH = 'C';

    /** 宿主状态：plugin.engine[key] 或 plugin.extensionSettings[key]（与批次 A/B 同口径）。 */
    function stateOf(env, key) {
        /* [v3.490.0 · L28-A5] 与 x/x2/super 同口径：MemoryGraph 的 nodes/edges 是 Map，
         *   本页 kit.asList() 只认数组 -> 不加这一行就永远报 empty（页面永远空）。 */
        if (env?.project) return env.project(key);
        const p = env && env.plugin ? env.plugin : null;
        if (!p) return null;
        if (p.engine && p.engine[key] !== undefined) return p.engine[key];
        if (p.extensionSettings && p.extensionSettings[key] !== undefined) return p.extensionSettings[key];
        return null;
    }
    /** 配置面：plugin.engine.config.config[key]（宿主真源；没有就是没有）。 */
    function configOf(env, key) {
        const p = env && env.plugin ? env.plugin : null;
        const cfg = p && p.engine && p.engine.config && p.engine.config.config;
        if (!cfg || typeof cfg !== 'object') return undefined;
        return cfg[key];
    }

    const PAGES = {
        /* ---- O13 用量：成本台账 + 预测（两个引擎都读，取不到的按四态报） ---- */
        'O13': {
            id: 'O13',
            title: '用量与花费',
            plan: 'L27-O13',
            engine: { global: 'LonShaCostLedger', file: 'cost-ledger.js' },
            read(env) {
                const kit = env.kit;
                const txt = kit.asText, list = kit.asList, pick = kit.pick;
                const led = env.mod(this.engine.global);
                const fct = env.mod('LonShaCostForecast');
                if (!led && !fct) {
                    return kit.blank('absent', this.title,
                        'cost-ledger.js 与 cost-forecast.js 都不在装载面：用量没有可读的账。');
                }
                const st = stateOf(env, 'costLedger');
                const rows = list(st && (st.rows || st.entries));
                if (!rows.length) {
                    return kit.blank('empty', this.title,
                        '账本引擎在（' + (led ? 'cost-ledger.js' : '') + (led && fct ? ' + ' : '') + (fct ? 'cost-forecast.js' : '')
                        + '），但这个聊天还没有用量记录（是「还没有」，不是「坏了」）。本页只读：记账与阈值提醒属下一刀。');
                }
                const total = rows.reduce((s, r) => s + (Number(pick(r.cost, pick(r.tokens, 0))) || 0), 0);
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '记账条数', value: String(rows.length) },
                        { label: '合计（引擎字段原值）', value: txt(total) },
                        { label: '预测版本', value: fct && fct.FORECAST_VERSION ? txt(fct.FORECAST_VERSION) : '未接' }
                    ],
                    sections: [{
                        kind: 'table', title: '最近记账（最近 12 条）',
                        columns: [{ key: 'n', label: '#' }, { key: 'at', label: '时间' }, { key: 'kind', label: '类型' }, { key: 'cost', label: '花费' }],
                        rows: rows.slice(-12).map((r, i) => ({
                            n: i + 1, at: txt(pick(r.at, r.ts)), kind: txt(pick(r.kind, r.type)), cost: txt(pick(r.cost, r.tokens))
                        })),
                        emptyText: '没有可显示的记账行。'
                    }],
                    notes: ['本页只读：预测线与阈值提醒画在图表上属于下一刀，这里只给账本原值。']
                });
            }
        },

        /* ---- O14 通道：多通道清单（连通状态由本页不测，如实标注） ---- */
        'O14': {
            id: 'O14',
            title: 'API 通道',
            plan: 'L27-O14',
            engine: { global: 'LonShaApiChannels', file: 'api-channels.js' },
            read(env) {
                const kit = env.kit;
                const txt = kit.asText, list = kit.asList, pick = kit.pick;
                const m = env.mod(this.engine.global);
                if (!m) return kit.blank('absent', this.title, 'api-channels.js 没进装载面：通道清单没有可读实现。');
                const raw = pick(configOf(env, 'apiChannels'), pick(stateOf(env, 'apiChannels'), null));
                let chans = [];
                if (raw && typeof m.normalizeChannels === 'function') {
                    try { chans = list(m.normalizeChannels(raw)); } catch (e) { chans = list(raw); }
                } else {
                    chans = list(raw);
                }
                const tasks = list(m.TASKS);
                if (!chans.length) {
                    return kit.blank('empty', this.title,
                        '通道引擎在（api-channels.js 声明了 ' + String(tasks.length) + ' 个用途），但这条聊天还没配通道（是「还没有」，不是「坏了」）。本页只读：改主备与测连通属下一刀。');
                }
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '通道数', value: String(chans.length) },
                        { label: '用途数（引擎声明）', value: String(tasks.length) }
                    ],
                    sections: [
                        {
                            kind: 'table', title: '通道清单',
                            columns: [{ key: 'n', label: '#' }, { key: 'name', label: '名称' }, { key: 'task', label: '用途' }, { key: 'key', label: '键' }],
                            rows: chans.map((c, i) => ({
                                n: i + 1, name: txt(pick(c.name, c.label)), task: txt(pick(c.task, c.purpose)), key: txt(pick(c.key, c.id))
                                + (pick(c.role, '') ? '（' + txt(c.role) + '）' : '')
                            })),
                            emptyText: '通道清单是空的。'
                        },
                        {
                            kind: 'list', title: '引擎声明的用途',
                            items: tasks.map((t) => ({ text: txt(pick(t && (t.name || t.id), t)) })),
                            emptyText: '引擎没有声明用途表。'
                        }
                    ],
                    notes: ['本页只读：连通测试要真发请求，属于下一刀；这里不显示「未测」以外的状态，避免把「没测」画成「通了」。']
                });
            }
        },

        /* ---- O15 模型：当前模型 + 引擎自述 ---- */
        'O15': {
            id: 'O15',
            title: '模型选择',
            plan: 'L27-O15',
            engine: { global: 'LonShaAISelect', file: 'ai-select.js' },
            read(env) {
                const kit = env.kit;
                const txt = kit.asText, list = kit.asList, pick = kit.pick;
                const m = env.mod(this.engine.global);
                if (!m) return kit.blank('absent', this.title, 'ai-select.js 没进装载面：模型选择没有可读实现。');
                const cur = txt(pick(configOf(env, 'apiModel'), pick(stateOf(env, 'apiModel'), '')));
                const bindigns = pick(configOf(env, 'aiModelBindings'), pick(stateOf(env, 'aiModelBindings'), null));
                const fnNames = ['召回重排', '摘要', '事实判定'];
                const keys = ['recallRank', 'summary', 'verdict'];
                if (!cur && !bindigns) {
                    return kit.blank('empty', this.title,
                        '选模型引擎在（ai-select.js 导出了 ' + String(Object.keys(m || {}).length) + ' 个方法），但这条聊天还没有模型读数（是「还没有」，不是「坏了」）。本页只读：换绑与对调用方生效属下一刀。');
                }
                return kit.page({
                    title: this.title,
                    kpis: [{ label: '当前模型', value: cur || '未配置' }],
                    sections: [{
                        kind: 'table', title: '功能点绑定（未绑定的如实写「未绑定」）',
                        columns: [{ key: 'fn', label: '功能点' }, { key: 'model', label: '绑定模型' }],
                        rows: fnNames.map((n, i) => ({
                            fn: n,
                            model: txt(pick(bindigns && bindigns[keys[i]], bindigns && bindigns[n], '未绑定')) || '未绑定'
                        })),
                        emptyText: '没有功能点。'
                    }],
                    notes: ['本页只读：换绑要落盘并让调用方真读，属于下一刀。']
                });
            }
        },

        /* ---- O16 CSE：常量读数（参数取值与含义全部来自引擎自身） ---- */
        'O16': {
            id: 'O16',
            title: 'CSE 分层',
            plan: 'L27-O16',
            engine: { global: 'LonShaCSE', file: 'cse-engine.js' },
            read(env) {
                const kit = env.kit;
                const txt = kit.asText, list = kit.asList, pick = kit.pick;
                const m = env.mod(this.engine.global);
                if (!m) return kit.blank('absent', this.title, 'cse-engine.js 没进装载面：CSE 参数没有可读实现。');
                const layers = list(m.LAYERS);
                const vis = list(m.VIS);
                const c1 = pick(m.CONFIDENCE_EXTRACT, null);
                const c2 = pick(m.CONFIDENCE_CONFIRMED, null);
                if (!layers.length && !vis.length) {
                    return kit.blank('empty', this.title, 'CSE 引擎在，但没有声明任何分层表（引擎读数就是空）。');
                }
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '分层数', value: String(layers.length) },
                        { label: '可见档数', value: String(vis.length) },
                        { label: '抽取置信', value: txt(c1) },
                        { label: '确认置信', value: txt(c2) }
                    ],
                    sections: [
                        {
                            kind: 'table', title: '分层（LAYERS 原值）',
                            columns: [{ key: 'i', label: '#' }, { key: 'v', label: '取值' }],
                            rows: layers.map((l, i) => ({ i: i + 1, v: txt(pick(l && l.name, l)) })),
                            emptyText: '引擎没有声明分层。'
                        },
                        {
                            kind: 'list', title: '可见档（VIS）',
                            items: vis.map((v) => ({ text: txt(pick(v && v.name, v)) })),
                            emptyText: '引擎没有声明可见档。'
                        }
                    ],
                    notes: ['本页只读：改参数要走确认弹层与前后对照，属于下一刀。']
                });
            }
        }
    };

    function list_of() { return Object.keys(PAGES).map((k) => PAGES[k]); }

    return { VERSION: VERSION, BATCH: BATCH, PAGES: PAGES, pages: list_of };
});