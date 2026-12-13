/* ============================================================
 * player-pages-a.js — [L27 批次 A · 读数面] O2 双池 / O3 双钟 / O4 目标 / O5 脉搏 / O6 世界线
 * ------------------------------------------------------------
 * 本批五项都是「引擎已经在算、玩家看不到」的读数面。统一纪律：
 *   · 模块不在装载面 -> **absent**（如实说能力不在），绝不画成 empty；
 *   · 模块在、但这个聊天还没有该状态 -> **empty**（接了、真没有），文案说明「不是坏了」；
 *   · 取值抛错 -> **error**，异常原文带出（骨架 safe() 负责）；
 *   · 有状态 -> **ok**，kpi + 表格，字段名与引擎侧逐字对齐（防漂移）。
 * 页面形状一律交给 player-page-kit（O18），本模块只管「取哪个函数的哪个字段」。
 * ============================================================ */
(function (root, factory) {
    const api = factory(root);
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (typeof window !== 'undefined') window.LonShaPlayerPagesA = api;
    if (typeof globalThis !== 'undefined') globalThis.LonShaPlayerPagesA = api;
})(typeof window !== 'undefined' ? window : globalThis, function (root) {
    'use strict';

    const VERSION = '1.0.0';
    const BATCH = 'A';


    /** 取引擎状态：宿主把各引擎状态挂在 plugin.engine[key] 或 extensionSettings[key] 上。 */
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

    function noState(kit, title, engineFile, what) {
        return kit.blank('empty', title, '已接上 ' + engineFile + '：这个聊天里还没有可读的' + what
            + '（是「还没有」，不是「坏了」）。');
    }

    const PAGES = {
        /* ---- O2 短期长期双池 ---- */
        'O2': {
            id: 'O2',
            title: '短期 / 长期双池',
            plan: 'L27-O2',
            engine: { global: 'LonShaStmLtm', file: 'stm-ltm.js' },
            read(env) {
                const kit = env.kit;
                const txt = kit.asText, list = kit.asList, pick = kit.pick;
                const m = env.mod(this.engine.global);
                if (!m) return kit.blank('absent', this.title, 'stm-ltm.js 没进装载面：双池升降没有可读的实现。');
                const st = stateOf(env, 'stmLtm');
                if (!st) return noState(kit, this.title, this.engine.file, '池状态');
                const stm = list(pick(st.stm, st.short));
                const ltm = list(pick(st.ltm, st.long));
                const capStm = pick(m.MAX_STM_ENTRIES, 0);
                const capLtm = pick(m.MAX_LTM_ENTRIES, 0);
                const rowOf = (e, i) => ({
                    n: i + 1,
                    text: txt(pick(e.text, pick(e.summary, e.id)) || '(无摘要)').slice(0, 80),
                    sal: txt(pick(e.salience, e.score)),
                    floor: txt(pick(e.floor, e.lastFloor)),
                    left: txt(pick(e.remaining, e.ttl))
                });
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '短期池', value: String(stm.length) + ' / ' + txt(capStm) },
                        { label: '长期池', value: String(ltm.length) + ' / ' + txt(capLtm) }
                    ],
                    sections: [
                        {
                            kind: 'table', title: '短期池（本轮在池里）',
                            columns: [{ key: 'n', label: '#' }, { key: 'text', label: '摘要' }, { key: 'sal', label: '显著度' }, { key: 'floor', label: '进入楼层' }, { key: 'left', label: '剩余轮数' }],
                            rows: stm.map(rowOf),
                            emptyText: '短期池是空的（这个聊天还没进过条目）。'
                        },
                        {
                            kind: 'table', title: '长期池',
                            columns: [{ key: 'n', label: '#' }, { key: 'text', label: '摘要' }, { key: 'sal', label: '显著度' }, { key: 'floor', label: '进入楼层' }],
                            rows: ltm.map(rowOf),
                            emptyText: '长期池是空的（还没有条目升上来）。'
                        }
                    ],
                    notes: ['升降由 stm-ltm.js 的 ingest / consolidate 决定；本页只读，不动池子（写回属下一刀）。']
                });
            }
        },

        /* ---- O3 双时钟与剧情钟 ---- */
        'O3': {
            id: 'O3',
            title: '双时钟与剧情钟',
            plan: 'L27-O3',
            engine: { global: 'LonShaDualTime', file: 'dual-time.js' },
            read(env) {
                const kit = env.kit;
                const txt = kit.asText, list = kit.asList, pick = kit.pick;
                const dt = env.mod('LonShaDualTime');
                const sc = env.mod('LonShaStoryClock');
                if (!dt && !sc) return kit.blank('absent', this.title, 'dual-time.js 与 story-clock-parse.js 都不在装载面。');
                const coords = stateOf(env, 'dualTime');
                const axes = list(dt && dt.TIME_AXES);
                const line = dt && typeof dt.line === 'function' ? dt.line() : '';
                const storyClock = sc && typeof sc.parseSharedStoryClock === 'function' ? sc.parseSharedStoryClock({}) : null;
                if (!coords && !storyClock) return noState(kit, this.title, this.engine.file, '时间坐标');
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '时间轴', value: String(axes.length) + ' 条', hint: axes.join(' / ') },
                        { label: '故事钟', value: storyClock ? txt(pick(storyClock.day, storyClock.date) || '有读数') : '未取到' }
                    ],
                    sections: [
                        { kind: 'list', title: '两轴对照（引擎自述）', items: [txt(line || '（dual-time 没有自述行）')] },
                        { kind: 'list', title: '轴口径', items: axes.map((a) => ({ text: txt(a), hint: '引擎声明的时间轴' })), emptyText: '引擎没有声明任何时间轴。' }
                    ],
                    notes: ['拨钟（手动把剧情钟拨到锚点）需要引擎侧写入口；本页只读，拨动属下一刀。']
                });
            }
        },

        /* ---- O4 目标追踪 ---- */
        'O4': {
            id: 'O4',
            title: '目标追踪',
            plan: 'L27-O4',
            engine: { global: 'LonShaGoalTracker', file: 'goal-tracker.js' },
            read(env) {
                const kit = env.kit;
                const txt = kit.asText, list = kit.asList, pick = kit.pick;
                const m = env.mod(this.engine.global);
                if (!m) return kit.blank('absent', this.title, 'goal-tracker.js 没进装载面：目标没有任何可读实现。');
                const st = stateOf(env, 'goals') || stateOf(env, 'goalTracker');
                if (!st) return noState(kit, this.title, this.engine.file, '目标状态');
                const goals = list(pick(st.goals, st.items));
                const statuses = m && typeof m.deriveStatuses === 'function' ? m.deriveStatuses(st) : null;
                const rows = goals.map((g, i) => ({
                    n: i + 1,
                    title: txt(pick(g.title, g.text) || '(无标题)').slice(0, 80),
                    by: txt(pick(g.owner, g.by, g.proposer)),
                    floor: txt(pick(g.floor, g.createdFloor)),
                    st: txt(pick(statuses && statuses[i], g.status))
                }));
                const open = rows.filter((r) => r.st !== 'done' && r.st !== 'closed' && r.st !== 'abandoned').length;
                return kit.page({
                    title: this.title,
                    kpis: [{ label: '未完成', value: String(open) }, { label: '总数', value: String(rows.length) }],
                    sections: [{
                        kind: 'table', title: '目标清单',
                        columns: [{ key: 'n', label: '#' }, { key: 'title', label: '目标' }, { key: 'by', label: '提出者' }, { key: 'floor', label: '来源楼层' }, { key: 'st', label: '状态' }],
                        rows: rows,
                        emptyText: '这个聊天还没有记下任何目标。'
                    }],
                    notes: ['结项（写一句结果并进记忆）需要引擎写入口；本页只读，结项属下一刀。']
                });
            }
        },

        /* ---- O5 剧情脉搏 ---- */
        'O5': {
            id: 'O5',
            title: '剧情脉搏',
            plan: 'L27-O5',
            engine: { global: 'LonShaNarrativePulse', file: 'narrative-pulse.js' },
            read(env) {
                const kit = env.kit;
                const txt = kit.asText, list = kit.asList, pick = kit.pick;
                const m = env.mod(this.engine.global);
                if (!m) return kit.blank('absent', this.title, 'narrative-pulse.js 没进装载面：张力与节奏没有可读实现。');
                const st = stateOf(env, 'narrativePulse') || stateOf(env, 'pulse');
                if (!st) return noState(kit, this.title, this.engine.file, '脉搏读数');
                const pts = list(pick(st.points, st.series));
                const phases = list(m.ARC_PHASES);
                const rows = pts.map((p, i) => ({
                    n: i + 1,
                    floor: txt(pick(p.floor, p.turn)),
                    tension: txt(pick(p.tension, p.score)),
                    phase: txt(pick(p.phase, ''))
                }));
                const peak = rows.reduce((a, b) => (Number(b.tension) > Number(a.tension) ? b : a), { tension: -1 });
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '采样点', value: String(rows.length) },
                        { label: '峰值张力', value: peak.tension === -1 ? '—' : txt(peak.tension), hint: peak.floor ? ('第 ' + peak.floor + ' 楼') : '' }
                    ],
                    sections: [{
                        kind: 'table', title: '按轮次铺开的脉络',
                        columns: [{ key: 'n', label: '#' }, { key: 'floor', label: '楼层' }, { key: 'tension', label: '张力' }, { key: 'phase', label: '相位' }],
                        rows: rows,
                        emptyText: '还没有脉搏采样点（引擎每轮算一次，本轮之前没留下读数）。'
                    }, {
                        kind: 'list', title: '引擎声明的相位', items: phases.map((p) => ({ text: txt(p) })), emptyText: '引擎没声明相位表。'
                    }],
                    notes: ['折线图的交互（点峰跳楼层）属下一刀；本页先把可复算的读数摆出来。']
                });
            }
        },

        /* ---- O6 世界线记忆 ---- */
        'O6': {
            id: 'O6',
            title: '世界线记忆',
            plan: 'L27-O6',
            engine: { global: 'LonShaWorldlineMemory', file: 'worldline-memory.js' },
            read(env) {
                const kit = env.kit;
                const txt = kit.asText, list = kit.asList, pick = kit.pick;
                const m = env.mod(this.engine.global);
                if (!m) return kit.blank('absent', this.title, 'worldline-memory.js 没进装载面：世界线分支无从读起。');
                const st = stateOf(env, 'worldline') || stateOf(env, 'worldlineMemory');
                if (!st) return noState(kit, this.title, this.engine.file, '世界线状态');
                const lines = list(pick(st.lines, st.branches));
                const cur = txt(pick(st.current, st.currentLine));
                const rows = lines.map((l, i) => ({
                    n: i + 1,
                    id: txt(pick(l.id, l.lineId)),
                    name: txt(pick(l.name, l.label) || '(未命名)'),
                    n2: txt(list(pick(l.entries, l.items)).length),
                    cur: txt(pick(l.id, l.lineId)) === cur ? '<- 当前' : ''
                }));
                return kit.page({
                    title: this.title,
                    kpis: [{ label: '分支数', value: String(rows.length) }, { label: '当前分支', value: cur || '未标记' }],
                    sections: [{
                        kind: 'table', title: '全部分支',
                        columns: [{ key: 'n', label: '#' }, { key: 'id', label: '分支 id' }, { key: 'name', label: '名称' }, { key: 'n2', label: '条目数' }, { key: 'cur', label: '' }],
                        rows: rows,
                        emptyText: '还没有世界线分支（单线叙事时这是正常的）。'
                    }],
                    notes: ['切分支需要引擎写入口 + 各记忆页换数据源；本页先把分支与条目数摆出来。']
                });
            }
        }
    };

    function list_of() { return Object.keys(PAGES).map((k) => PAGES[k]); }

    const api = { VERSION: VERSION, BATCH: BATCH, PAGES: PAGES, list: list_of };
    return api;
});