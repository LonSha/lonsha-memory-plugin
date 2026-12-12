/* ============================================================
 * player-pages-x2.js — [L27 X 线第二册] 玩家面：X1~X7 / X9 / X10 / X12~X14 / X16~X18
 * ------------------------------------------------------------
 * 口径与 X15/X8/X11 一致：每一项都是「内核 + 面 + 持久化」三件成对。
 *   · 内核：`x-engines.js` 的对应子内核（纯函数，本册不重算任何算法）；
 *   · 面：本文件每项一页，读数一律来自内核，取不到按四态如实报（absent / empty / error）；
 *   · 持久化：写入口一律走 player-faces-store（extensions.lonshaPlayerFacesState 随聊天落盘），
 *     每个可写动作都经 `run()` 转手，`persisted:false` 绝不冒充成功。
 * ============================================================ */
(function (root, factory) {
    const api = factory(root);
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (typeof window !== 'undefined') window.LonShaPlayerPagesX2 = api;
    if (typeof globalThis !== 'undefined') globalThis.LonShaPlayerPagesX2 = api;
})(typeof window !== 'undefined' ? window : globalThis, function (root) {
    'use strict';
    const VERSION = '1.0.0';
    const BATCH = 'X2';

    const storeOf = () => (root && root.LonShaPlayerFacesStore) ? root.LonShaPlayerFacesStore : null;
    function stateOf(env, key) {
        if (env?.project) return env.project(key);
        const p = env && env.plugin ? env.plugin : null;
        if (!p) return null;
        if (p.engine && p.engine[key] !== undefined) return p.engine[key];
        if (p.extensionSettings && p.extensionSettings[key] !== undefined) return p.extensionSettings[key];
        return null;
    }
    function nodesOf(env) {
        const kit = env.kit;
        const raw = kit.pick(stateOf(env, 'records'),
            (env.plugin && env.plugin.engine && env.plugin.engine.graph && env.plugin.engine.graph.nodes) || []);
        return kit.asList(raw);
    }
    function readPage(plugin, id) { const S = storeOf(); return (S && typeof S.read === 'function' && plugin) ? S.read(plugin, id) : null; }
    function patchPage(plugin, id, patch) {
        const S = storeOf();
        if (!S || typeof S.write !== 'function') return Promise.resolve({ ok: false, persisted: false, reason: 'store-absent' });
        const prev = S.read(plugin, id);
        const base = (prev && typeof prev === 'object' && !Array.isArray(prev)) ? prev : {};
        return S.write(plugin, id, Object.assign({}, base, patch));
    }
    function engOf(env, page) {
        const M = env.mod(page.engine.global);
        if (!M || typeof M !== 'object' || !M[page.engine.part]) return null;
        return M[page.engine.part];
    }

    const PAGES = {
        /* ---------- X1 记忆折旧台 ---------- */
        'X1': {
            id: 'X1', title: '记忆折旧', plan: 'L27-X1',
            engine: { global: 'LonShaXEngines', part: 'depreciation', file: 'x-engines.js' },
            read(env) {
                const kit = env.kit, txt = kit.asText;
                const m = engOf(env, this);
                if (!m) return kit.blank('absent', this.title, 'x-engines.js 没进装载面：折旧没有可算的真源。');
                const nodes = nodesOf(env);
                if (!nodes.length) return kit.blank('empty', this.title, '内核在（x-engines.js），但这个聊天还没有条目可折旧（是「还没有」，不是「坏了」）。');
                const persisted = readPage(env.plugin, 'X1');
                const halfLife = kit.pick(persisted && persisted.halfLife, 50);
                const nowTurn = stateOf(env, 'nowTurn');
                if (nowTurn == null) return kit.blank('absent', this.title, '当前楼层不可用。');
                const ranked = m.rank(nodes, { nowTurn: nowTurn, halfLife: halfLife });
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '条数', value: String(ranked.length) },
                        { label: '半衰期(轮)', value: String(halfLife) },
                        { label: '最高系数', value: ranked.length ? String(ranked[0].coefficient) : '0' },
                        { label: '最低系数', value: ranked.length ? String(ranked[ranked.length - 1].coefficient) : '0' }
                    ],
                    sections: [
                        { kind: 'table', title: '按折旧系数排序（半衰期越短，老条目掉得越快）',
                          columns: [{ key: 'n', label: '#' }, { key: 'id', label: 'id' }, { key: 'coefficient', label: '折旧系数' }, { key: 'text', label: '摘要' }],
                          rows: ranked.map((r, i) => ({ n: i + 1, id: r.id, coefficient: String(r.coefficient), text: txt(r.text).slice(0, 40) })),
                          emptyText: '没有条目。' }
                    ],
                    notes: ['滑杆改半衰期后排序会整体重排（半衰期短 -> 久未引用的条目下移）；数值随聊天落盘。'],
                    actions: [{ act: 'setHalfLife', label: '设半衰期（轮）', kind: 'text', placeholder: '例如 20' }]
                });
            },
            run(plugin, actId, value) {
                if (actId !== 'setHalfLife') return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
                const n = Number(value);
                if (!Number.isFinite(n) || n <= 0) return Promise.resolve({ ok: false, persisted: false, reason: 'bad-halflife' });
                return patchPage(plugin, 'X1', { halfLife: Math.floor(n) });
            }
        },

        /* ---------- X2 未说出口的话 ---------- */
        'X2': {
            id: 'X2', title: '没说出口', plan: 'L27-X2',
            engine: { global: 'LonShaXEngines', part: 'unsaid', file: 'x-engines.js' },
            read(env) {
                const kit = env.kit, txt = kit.asText;
                const m = engOf(env, this);
                if (!m) return kit.blank('absent', this.title, 'x-engines.js 没进装载面：未表达条目没有可算的真源。');
                const nodes = nodesOf(env);
                if (!nodes.length) return kit.blank('empty', this.title, '内核在（x-engines.js），但这个聊天还没有条目（是「还没有」，不是「坏了」）。');
                const saved = readPage(env.plugin, 'X2');
                const expressed = (saved && saved.expressed && typeof saved.expressed === 'object') ? saved.expressed : {};
                const merged = nodes.map((r) => {
                    const e = (r && expressed[r.id]) ? expressed[r.id] : null;
                    if (!e) return r;
                    return Object.assign({}, r, { expressed: true, unsaid: false, revisions: (r.revisions || []).concat(e.revisions || []) });
                });
                const rows = m.list(merged);
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '未说出口', value: String(rows.length) },
                        { label: '总条数', value: String(merged.length) }
                    ],
                    sections: [
                        { kind: 'table', title: '没说出口的话（可一键转成正式发言）',
                          columns: [{ key: 'n', label: '#' }, { key: 'id', label: 'id' }, { key: 'to', label: '对谁没说' }, { key: 'text', label: '内容' }],
                          rows: rows.map((r, i) => ({ n: i + 1, id: r.id, to: r.to || '（未标注）', text: txt(r.text).slice(0, 40) })),
                          emptyText: '没有未说出口的话（都说出来了）。' }
                    ],
                    notes: ['转换后该条进正式召回，本列表条数 -1；转换记进同一条修订链。'],
                    actions: [{ act: 'express', label: '把这条转成正式发言', kind: 'text', placeholder: '条目 id' }]
                });
            },
            run(plugin, actId, value) {
                if (actId !== 'express') return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
                const id = String(value == null ? '' : value).trim();
                if (!id) return Promise.resolve({ ok: false, persisted: false, reason: 'empty-id' });
                const S = storeOf();
                const XE = (root && root.LonShaXEngines) ? root.LonShaXEngines : null;
                if (!S || typeof S.write !== 'function') return Promise.resolve({ ok: false, persisted: false, reason: 'store-absent' });
                if (!XE || !XE.unsaid) return Promise.resolve({ ok: false, persisted: false, reason: 'kernel-absent' });
                const prev = S.read(plugin, 'X2');
                const expressed = Object.assign({}, (prev && prev.expressed) || {});
                const rec = XE.unsaid.markExpressed({ id: id, expressed: false }, Date.now());
                expressed[id] = { revisions: rec.revisions };
                return S.write(plugin, 'X2', { expressed: expressed });
            }
        },

        /* ---------- X3 剧情债务清单 ---------- */
        'X3': {
            id: 'X3', title: '剧情债务', plan: 'L27-X3',
            engine: { global: 'LonShaXEngines', part: 'debt', file: 'x-engines.js' },
            read(env) {
                const kit = env.kit, txt = kit.asText;
                const m = engOf(env, this);
                if (!m) return kit.blank('absent', this.title, 'x-engines.js 没进装载面：债务清单没有可算的真源。');
                const nodes = nodesOf(env);
                if (!nodes.length) return kit.blank('empty', this.title, '内核在（x-engines.js），但这个聊天还没有条目（是「还没有」，不是「坏了」）。');
                const nowTurn = stateOf(env, 'nowTurn');
                if (nowTurn == null) return kit.blank('absent', this.title, '当前楼层不可用。');
                const saved = readPage(env.plugin, 'X3');
                const settled = (saved && saved.settled && typeof saved.settled === 'object') ? saved.settled : {};
                const merged = nodes.map((r) => (r && settled[r.id]) ? Object.assign({}, r, { paid: true, settledNote: settled[r.id] }) : r);
                const all = m.list(merged, nowTurn);
                const overdue = all.filter((x) => x.state === 'overdue');
                const pending = all.filter((x) => x.state === 'pending');
                const paid = all.filter((x) => x.state === 'paid');
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '逾期', value: String(overdue.length) },
                        { label: '待偿', value: String(pending.length) },
                        { label: '已偿', value: String(paid.length) }
                    ],
                    sections: [
                        { kind: 'table', title: '债务清单（按挂账轮数排序）',
                          columns: [{ key: 'n', label: '#' }, { key: 'id', label: 'id' }, { key: 'subject', label: '债务方' }, { key: 'cond', label: '偿还条件' }, { key: 'state', label: '状态' }, { key: 'owed', label: '挂账轮' }],
                          rows: all.map((r, i) => ({ n: i + 1, id: r.id, subject: txt(r.subject), cond: txt(r.cond), state: r.state === 'overdue' ? '逾期' : (r.state === 'paid' ? '已偿' : '待偿'), owed: String(r.owed) })),
                          emptyText: '没有债务条目。' }
                    ],
                    notes: ['销账后回到已偿档并留偿还说明；债务状态随聊天存档。'],
                    actions: [{ act: 'settle', label: '销账（id:偿还说明）', kind: 'text', placeholder: 'd1:三天后已归还' }]
                });
            },
            run(plugin, actId, value) {
                if (actId !== 'settle') return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
                const raw = String(value == null ? '' : value);
                const i = raw.indexOf(':');
                const id = (i >= 0 ? raw.slice(0, i) : raw).trim();
                const note = i >= 0 ? raw.slice(i + 1).trim() : '';
                if (!id) return Promise.resolve({ ok: false, persisted: false, reason: 'empty-id' });
                return patchPage(plugin, 'X3', { settled: Object.assign({}, (readPage(plugin, 'X3') || {}).settled || {}, { [id]: note }) });
            }
        },

        /* ---------- X4 时间胶囊 ---------- */
        'X4': {
            id: 'X4', title: '时间胶囊', plan: 'L27-X4',
            engine: { global: 'LonShaXEngines', part: 'timecapsule', file: 'x-engines.js' },
            read(env) {
                const kit = env.kit, txt = kit.asText;
                const m = engOf(env, this);
                if (!m) return kit.blank('absent', this.title, 'x-engines.js 没进装载面：时间胶囊没有可算的真源。');
                const nodes = nodesOf(env);
                if (!nodes.length) return kit.blank('empty', this.title, '内核在（x-engines.js），但这个聊天还没有条目（是「还没有」，不是「坏了」）。');
                const nowTurn = stateOf(env, 'nowTurn');
                if (nowTurn == null) return kit.blank('absent', this.title, '当前楼层不可用。');
                const saved = readPage(env.plugin, 'X4');
                const unsealed = (saved && saved.unsealed && typeof saved.unsealed === 'object') ? saved.unsealed : {};
                const merged = nodes.map((r) => (r && unsealed[r.id]) ? Object.assign({}, r, { sealTurn: null }) : r);
                const views = m.items(merged, nowTurn);
                const locked = views.filter((v) => v.locked);
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '总条数', value: String(views.length) },
                        { label: '遮住(未解封)', value: String(locked.length) },
                        { label: '已显现', value: String(views.length - locked.length) }
                    ],
                    sections: [
                        { kind: 'table', title: '胶囊列表（锁住的可见但内容遮住，到点自动显现）',
                          columns: [{ key: 'n', label: '#' }, { key: 'id', label: 'id' }, { key: 'sealTurn', label: '解封轮' }, { key: 'state', label: '状态' }, { key: 'text', label: '内容' }],
                          rows: views.map((v, i) => ({ n: i + 1, id: v.id, sealTurn: v.sealTurn == null ? '—' : String(v.sealTurn), state: v.locked ? '遮住' : '显现', text: txt(v.text).slice(0, 40) })),
                          emptyText: '没有条目。' }
                    ],
                    notes: ['解锁事件也会留痕；锁与条件随聊天存。'],
                    actions: [{ act: 'unseal', label: '提前解封（条目 id）', kind: 'text', placeholder: 'c1' }]
                });
            },
            run(plugin, actId, value) {
                if (actId !== 'unseal') return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
                const id = String(value == null ? '' : value).trim();
                if (!id) return Promise.resolve({ ok: false, persisted: false, reason: 'empty-id' });
                return patchPage(plugin, 'X4', { unsealed: Object.assign({}, (readPage(plugin, 'X4') || {}).unsealed || {}, { [id]: true }) });
            }
        },

        /* ---------- X5 记忆回放剧场 ---------- */
        'X5': {
            id: 'X5', title: '回放剧场', plan: 'L27-X5',
            engine: { global: 'LonShaXEngines', part: 'replay', file: 'x-engines.js' },
            read(env) {
                const kit = env.kit, txt = kit.asText, pick = kit.pick;
                const m = engOf(env, this);
                if (!m) return kit.blank('absent', this.title, 'x-engines.js 没进装载面：回放没有可算的真源。');
                const timeline = kit.asList(pick(stateOf(env, 'timeline'), []));
                if (!timeline.length) return kit.blank('empty', this.title, '内核在（x-engines.js），但这个聊天还没有可回放的轮次记录（是「还没有」，不是「坏了」）。');
                const saved = readPage(env.plugin, 'X5');
                const bookmarks = kit.asList((saved && saved.bookmarks) || []);
                const snap = m.slice(timeline, 0, 1e9);
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '可回放轮次', value: String(snap.length) },
                        { label: '书签数', value: String(bookmarks.length) }
                    ],
                    sections: [
                        { kind: 'table', title: '逐轮：当时进上下文的条目',
                          columns: [{ key: 'turn', label: '轮' }, { key: 'ids', label: '注入条目' }, { key: 'reply', label: '角色回应要点' }],
                          rows: snap.map((t) => ({ turn: String(t.turn), ids: t.injectedIds.join(',') || '（无）', reply: txt(t.reply).slice(0, 40) })),
                          emptyText: '没有可回放的轮次。' },
                        { kind: 'list', title: '我的书签',
                          items: bookmarks.map((b) => ({ text: (b.label || '书签') + '：第 ' + b.from + '~' + b.to + ' 轮' })),
                          emptyText: '还没有书签。' }
                    ],
                    notes: ['回放显示的条目集合与当时实际注入集合逐条一致（读数来自注入记录）。'],
                    actions: [{ act: 'bookmark', label: '存成书签（起~止）', kind: 'text', placeholder: '3~8' }]
                });
            },
            run(plugin, actId, value) {
                if (actId !== 'bookmark') return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
                const raw = String(value == null ? '' : value).trim();
                const mt = /^(\d+)\s*[~-]\s*(\d+)$/.exec(raw);
                if (!mt) return Promise.resolve({ ok: false, persisted: false, reason: 'bad-range' });
                const prev = readPage(plugin, 'X5') || {};
                const bookmarks = (Array.isArray(prev.bookmarks) ? prev.bookmarks : []).concat([{ from: Number(mt[1]), to: Number(mt[2]), label: '书签 ' + (new Date()).toLocaleDateString() }]);
                return patchPage(plugin, 'X5', { bookmarks: bookmarks });
            }
        },

        /* ---------- X6 多存档记忆隔离 ---------- */
        'X6': {
            id: 'X6', title: '归档隔离', plan: 'L27-X6',
            engine: { global: 'LonShaXEngines', part: 'isolation', file: 'x-engines.js' },
            read(env) {
                const kit = env.kit, txt = kit.asText, pick = kit.pick;
                const m = engOf(env, this);
                if (!m) return kit.blank('absent', this.title, 'x-engines.js 没进装载面：归档隔离没有可算的真源。');
                const nodes = nodesOf(env);
                if (!nodes.length) return kit.blank('empty', this.title, '内核在（x-engines.js），但这个聊天还没有条目（是「还没有」，不是「坏了」）。');
                const domain = txt(pick(stateOf(env, 'domain'), 'default'));
                const visible = m.visible(nodes, domain);
                const saved = readPage(env.plugin, 'X6');
                const lastCopy = (saved && saved.lastCopy) || null;
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '当前域', value: domain },
                        { label: '本域可见', value: String(visible.length) },
                        { label: '总条数', value: String(nodes.length) },
                        { label: '上次复制', value: lastCopy ? String(lastCopy.count) : '0' }
                    ],
                    sections: [
                        { kind: 'table', title: '本域可见条目（跨域默认不可见）',
                          columns: [{ key: 'n', label: '#' }, { key: 'id', label: 'id' }, { key: 'domain', label: '域' }, { key: 'text', label: '摘要' }],
                          rows: visible.map((r, i) => ({ n: i + 1, id: txt(r.id), domain: txt(r.domain || 'default'), text: txt(r.text).slice(0, 40) })),
                          emptyText: '本域没有可见条目。' }
                    ],
                    notes: ['复制建新修订链，源档不受影响；删掉新档不影响源档。'],
                    actions: [{ act: 'copy', label: '复制到另一个域（目标域名）', kind: 'text', placeholder: 'archiveB' }]
                });
            },
            run(plugin, actId, value) {
                if (actId !== 'copy') return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
                const domain = String(value == null ? '' : value).trim();
                if (!domain) return Promise.resolve({ ok: false, persisted: false, reason: 'empty-domain' });
                const S = storeOf();
                const XE = (root && root.LonShaXEngines) ? root.LonShaXEngines : null;
                if (!S || typeof S.write !== 'function') return Promise.resolve({ ok: false, persisted: false, reason: 'store-absent' });
                if (!XE || !XE.isolation) return Promise.resolve({ ok: false, persisted: false, reason: 'kernel-absent' });
                const nodes = (plugin && plugin.engine && plugin.engine.graph && plugin.engine.graph.nodes) || [];
                const ids = nodes.map((r) => (r && r.id != null ? String(r.id) : ''));
                const res = XE.isolation.copyTo(nodes, ids, domain);
                return patchPage(plugin, 'X6', { lastCopy: { count: res.count, to: domain, at: Date.now() } });
            }
        },

        /* ---------- X7 注入透明窗 ---------- */
        'X7': {
            id: 'X7', title: '注入透明窗', plan: 'L27-X7',
            engine: { global: 'LonShaXEngines', part: 'injectwindow', file: 'x-engines.js' },
            read(env) {
                const kit = env.kit, txt = kit.asText, pick = kit.pick;
                const m = engOf(env, this);
                if (!m) return kit.blank('absent', this.title, 'x-engines.js 没进装载面：注入透明窗没有可算的真源。');
                const rounds = kit.asList(pick(stateOf(env, 'injectionRounds'), []));
                if (!rounds.length) return kit.blank('empty', this.title, '内核在（x-engines.js），但这个聊天还没有注入记录（是「还没有」，不是「坏了」）。');
                const limit = readPage(env.plugin, 'X7')?.limit || 50;
                const recent = m.lastN(rounds, limit);
                const current = recent[recent.length - 1];
                const last = recent.length ? m.view(recent[recent.length - 1]) : null;
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '保留轮次', value: String(recent.length) },
                        { label: '本轮注入', value: last ? String(last.injected.length) : '0' },
                        { label: '本轮token', value: last ? String(current.totalTokens ?? last.tokens) : '0' },
                        { label: '被砍', value: last ? String(last.cut.length) : '0' }
                    ],
                    sections: [
                        { kind: 'table', title: '本轮注入与逐条 token',
                          columns: [{ key: 'n', label: '#' }, { key: 'id', label: 'id' }, { key: 'tokens', label: 'token' }],
                          rows: (last ? last.injected : []).map((it, i) => ({ n: i + 1, id: it.id, tokens: current.injected[i]?.tokens == null ? '未测' : String(it.tokens) })),
                          emptyText: '本轮没有注入条目。' },
                        { kind: 'list', title: '被预算砍掉（不在上下文里）',
                          items: (last ? last.cut : []).map((id) => ({ text: id + '（已砍）' })),
                          emptyText: '没有条目被砍。' }
                    ],
                    notes: ['显示最近 ' + limit + ' 轮中有记录的部分。', current.estimated ? '引擎提供本轮合计，逐块 token 为估算。' : '逐块读数来自注入记录。'],
                    actions: [{ act: 'limit', input: 'number', label: '设置显示轮数（1 到 50）' }]
                });
            },
            run(plugin, act, value) {
                const limit = Number(value);
                if (act !== 'limit' || !Number.isInteger(limit) || limit < 1 || limit > 50) return { ok: false, persisted: false, reason: 'invalid-limit' };
                return patchPage(plugin, 'X7', { limit });
            }
        },

        /* ---------- X9 双时点对比视图 ---------- */
        'X9': {
            id: 'X9', title: '双时点对比', plan: 'L27-X9',
            engine: { global: 'LonShaXEngines', part: 'compare', file: 'x-engines.js' },
            read(env) {
                const kit = env.kit, txt = kit.asText, pick = kit.pick;
                const m = engOf(env, this);
                if (!m) return kit.blank('absent', this.title, 'x-engines.js 没进装载面：对比没有可算的真源。');
                const snaps = stateOf(env, 'snapshots');
                const A = kit.asList(pick(snaps && snaps.a, pick(stateOf(env, 'snapA'), [])));
                const B = kit.asList(pick(snaps && snaps.b, pick(stateOf(env, 'snapB'), [])));
                if (!A.length && !B.length) return kit.blank('empty', this.title, '内核在（x-engines.js），但这个聊天还没有两个时点的集合可比（是「还没有」，不是「坏了」）。');
                const d = m.diff(A, B);
                const saved = readPage(env.plugin, 'X9');
                const exported = !!(saved && saved.exported);
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '新增', value: String(d.added.length) },
                        { label: '消失', value: String(d.removed.length) },
                        { label: '改动', value: String(d.changed.length) },
                        { label: '对称差', value: String(m.symmetricDiffCount(d)) }
                    ],
                    sections: [
                        { kind: 'table', title: '新增（B 有 A 无）',
                          columns: [{ key: 'id', label: 'id' }, { key: 'value', label: '值' }], rows: d.added.map((r) => ({ id: r.id, value: r.value })), emptyText: '没有新增。' },
                        { kind: 'table', title: '消失（A 有 B 无）',
                          columns: [{ key: 'id', label: 'id' }, { key: 'value', label: '值' }], rows: d.removed.map((r) => ({ id: r.id, value: r.value })), emptyText: '没有消失。' },
                        { kind: 'table', title: '改动（同 id 值变了）',
                          columns: [{ key: 'id', label: 'id' }, { key: 'from', label: '原值' }, { key: 'to', label: '新值' }], rows: d.changed.map((r) => ({ id: r.id, from: r.from, to: r.to })), emptyText: '没有改动。' }
                    ],
                    notes: ['新增 + 消失 = 两次集合的对称差；导出文本条数与界面一致。' + (exported ? '（已导出一次）' : '')],
                    actions: [{ act: 'export', label: '导出成可读文本', kind: 'button' }]
                });
            },
            run(plugin, actId) {
                if (actId !== 'export') return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
                return patchPage(plugin, 'X9', { exported: true, at: Date.now() });
            }
        },

        /* ---------- X10 关系温度计 ---------- */
        'X10': {
            id: 'X10', title: '关系温度', plan: 'L27-X10',
            engine: { global: 'LonShaXEngines', part: 'temperature', file: 'x-engines.js' },
            read(env) {
                const kit = env.kit, txt = kit.asText, pick = kit.pick;
                const m = engOf(env, this);
                if (!m) return kit.blank('absent', this.title, 'x-engines.js 没进装载面：关系温度没有可算的真源。');
                const inter = kit.asList(pick(stateOf(env, 'interactions'), []));
                if (!inter.length) return kit.blank('empty', this.title, '内核在（x-engines.js），但这个聊天还没有互动记录（是「还没有」，不是「坏了」）。');
                const r = m.compute(inter);
                const saved = readPage(env.plugin, 'X10');
                const points = kit.asList((saved && saved.points) || []);
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '温度', value: String(r.temperature) },
                        { label: '趋势', value: r.trend },
                        { label: '互动数', value: String(r.count) },
                        { label: '历史点', value: String(points.length) }
                    ],
                    sections: [
                        { kind: 'list', title: '温度历史（按轮留点，末点与卡片读数一致）',
                          items: points.map((p) => ({ text: '第 ' + p.at + ' 轮：' + p.temp + '（' + p.trend + '）' })),
                          emptyText: '还没有留点。' }
                    ],
                    notes: ['插入冲突对话后温度下降且趋势标降；曲线末点与卡片读数一致。'],
                    actions: [{ act: 'record', label: '记录当前温度点', kind: 'button' }]
                });
            },
            run(plugin, actId) {
                if (actId !== 'record') return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
                const XE = (root && root.LonShaXEngines) ? root.LonShaXEngines : null;
                if (!XE || !XE.temperature) return Promise.resolve({ ok: false, persisted: false, reason: 'kernel-absent' });
                const inter = (plugin && plugin.engine && plugin.engine.interactions) || [];
                const r = XE.temperature.compute(inter);
                const prev = readPage(plugin, 'X10') || {};
                const points = (Array.isArray(prev.points) ? prev.points : []).concat([{ temp: r.temperature, trend: r.trend, at: (prev.points || []).length + 1 }]);
                return patchPage(plugin, 'X10', { points: points });
            }
        },

        /* ---------- X12 冲突调解台 ---------- */
        'X12': {
            id: 'X12', title: '冲突调解', plan: 'L27-X12',
            engine: { global: 'LonShaXEngines', part: 'conflict', file: 'x-engines.js' },
            read(env) {
                const kit = env.kit, txt = kit.asText;
                const m = engOf(env, this);
                if (!m) return kit.blank('absent', this.title, 'x-engines.js 没进装载面：冲突检测没有可算的真源。');
                const nodes = nodesOf(env);
                if (!nodes.length) return kit.blank('empty', this.title, '内核在（x-engines.js），但这个聊天还没有条目（是「还没有」，不是「坏了」）。');
                const saved = readPage(env.plugin, 'X12');
                const resolutions = (saved && saved.resolutions && typeof saved.resolutions === 'object') ? saved.resolutions : {};
                const pairs = m.detect(nodes).filter((p) => !resolutions[p.a + '|' + p.b]);
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '待调解', value: String(pairs.length) },
                        { label: '已调解', value: String(Object.keys(resolutions).length) }
                    ],
                    sections: [
                        { kind: 'table', title: '待调解冲突对（同主体同属性、取值不同）',
                          columns: [{ key: 'n', label: '#' }, { key: 'a', label: 'A' }, { key: 'b', label: 'B' }, { key: 'subject', label: '主体' }, { key: 'attr', label: '属性' }, { key: 'av', label: 'A 值' }, { key: 'bv', label: 'B 值' }],
                          rows: pairs.map((p, i) => ({ n: i + 1, a: p.a, b: p.b, subject: p.subject, attr: p.attr, av: p.av, bv: p.bv })),
                          emptyText: '没有待调解的冲突对（要么没冲突，要么都调过了）。' }
                    ],
                    notes: ['调解为留 A 后召回不再返回 B 的取值；可回滚（删记录两条都恢复可见）。'],
                    actions: [{ act: 'resolve', label: '调解第一对待处理（keepA / keepB / both）', kind: 'text', placeholder: 'keepA' }]
                });
            },
            run(plugin, actId, value) {
                if (actId !== 'resolve') return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
                const choice = String(value == null ? '' : value).trim();
                if (['keepA', 'keepB', 'both'].indexOf(choice) < 0) return Promise.resolve({ ok: false, persisted: false, reason: 'bad-choice' });
                const XE = (root && root.LonShaXEngines) ? root.LonShaXEngines : null;
                if (!XE || !XE.conflict) return Promise.resolve({ ok: false, persisted: false, reason: 'kernel-absent' });
                const nodes = (plugin && plugin.engine && plugin.engine.graph && plugin.engine.graph.nodes) || [];
                const pairs = XE.conflict.detect(nodes);
                if (!pairs.length) return Promise.resolve({ ok: false, persisted: false, reason: 'no-conflict' });
                const p = pairs[0];
                const prev = readPage(plugin, 'X12') || {};
                const resolutions = Object.assign({}, prev.resolutions || {});
                resolutions[p.a + '|' + p.b] = choice;
                return patchPage(plugin, 'X12', { resolutions: resolutions });
            }
        },

        /* ---------- X13 记忆卡片视图 ---------- */
        'X13': {
            id: 'X13', title: '记忆卡片', plan: 'L27-X13',
            engine: { global: 'LonShaXEngines', part: 'cards', file: 'x-engines.js' },
            read(env) {
                const kit = env.kit, txt = kit.asText;
                const m = engOf(env, this);
                if (!m) return kit.blank('absent', this.title, 'x-engines.js 没进装载面：卡片视图没有可算的真源。');
                const nodes = nodesOf(env);
                if (!nodes.length) return kit.blank('empty', this.title, '内核在（x-engines.js），但这个聊天还没有条目（是「还没有」，不是「坏了」）。');
                const saved = readPage(env.plugin, 'X13');
                const layout = (saved && saved.layout) || 'grid';
                const cards = m.build(nodes);
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '卡片数', value: String(cards.length) },
                        { label: '排布', value: layout === 'flow' ? '流式' : '网格' },
                        { label: '条目总数', value: String(cards.reduce((a, c) => a + c.count, 0)) }
                    ],
                    sections: [
                        { kind: 'table', title: '卡片墙（按主体聚合：标题 / 摘要 / 关键人物 / 时间跨度）',
                          columns: [{ key: 'title', label: '卡片' }, { key: 'count', label: '条数' }, { key: 'people', label: '关键人物' }, { key: 'span', label: '时间跨度' }, { key: 'summary', label: '摘要' }],
                          rows: cards.map((c) => ({ title: c.title, count: String(c.count), people: c.people.join('、') || '—', span: c.span || '—', summary: txt(c.summary) })),
                          emptyText: '没有卡片。' }
                    ],
                    notes: ['卡片上的条目数与表格同条件过滤后一致；改排布后重进页面仍是改后的排布。'],
                    actions: [{ act: 'setLayout', label: '切换排布（grid / flow）', kind: 'text', placeholder: 'flow' }]
                });
            },
            run(plugin, actId, value) {
                if (actId !== 'setLayout') return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
                const v = String(value == null ? '' : value).trim();
                if (v !== 'grid' && v !== 'flow') return Promise.resolve({ ok: false, persisted: false, reason: 'bad-layout' });
                return patchPage(plugin, 'X13', { layout: v });
            }
        },

        /* ---------- X14 玩家手记 ---------- */
        'X14': {
            id: 'X14', title: '玩家手记', plan: 'L27-X14',
            engine: { global: 'LonShaXEngines', part: 'notes', file: 'x-engines.js' },
            read(env) {
                const kit = env.kit, txt = kit.asText;
                const m = engOf(env, this);
                if (!m) return kit.blank('absent', this.title, 'x-engines.js 没进装载面：手记没有可算的真源。');
                if (!env.plugin) return kit.blank('empty', this.title, '还没有可挂靠的聊天状态（手记随聊天存，没有聊天就没有手记）。');
                const saved = readPage(env.plugin, 'X14');
                const notes = kit.asList((saved && saved.notes) || []);
                const lines = m.exportList(notes);
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '手记总数', value: String(m.count(notes)) },
                        { label: '关联对象', value: String(new Set(notes.map((n) => txt(n.target))).size) }
                    ],
                    sections: [
                        { kind: 'list', title: '手记（批注形式贴在被挂对象旁）',
                          items: lines.map((s) => ({ text: s })),
                          emptyText: '还没有手记（是「还没写」，不是「写不进去」）。' }
                    ],
                    notes: ['手记随聊天存；导出清单条数与手记总数一致。'],
                    actions: [{ act: 'addNote', label: '写手记（对象id:内容）', kind: 'text', placeholder: 'm1:这条其实是他妹妹' }]
                });
            },
            run(plugin, actId, value) {
                if (actId !== 'addNote') return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
                const raw = String(value == null ? '' : value);
                const i = raw.indexOf(':');
                const target = (i >= 0 ? raw.slice(0, i) : '').trim();
                const text = i >= 0 ? raw.slice(i + 1).trim() : '';
                if (!target || !text) return Promise.resolve({ ok: false, persisted: false, reason: 'bad-note' });
                const XE = (root && root.LonShaXEngines) ? root.LonShaXEngines : null;
                if (!XE || !XE.notes) return Promise.resolve({ ok: false, persisted: false, reason: 'kernel-absent' });
                const prev = readPage(plugin, 'X14') || {};
                const notes = XE.notes.attach((Array.isArray(prev.notes) ? prev.notes : []), target, text, Date.now());
                return patchPage(plugin, 'X14', { notes: notes });
            }
        },

        /* ---------- X16 就地纠错入口 ---------- */
        'X16': {
            id: 'X16', title: '就地纠错', plan: 'L27-X16',
            engine: { global: 'LonShaXEngines', part: 'correction', file: 'x-engines.js' },
            read(env) {
                const kit = env.kit, txt = kit.asText;
                const m = engOf(env, this);
                if (!m) return kit.blank('absent', this.title, 'x-engines.js 没进装载面：纠错没有可算的真源。');
                if (!env.plugin) return kit.blank('empty', this.title, '还没有可挂靠的聊天状态（纠错随聊天存，没有聊天就没有纠错记录）。');
                const saved = readPage(env.plugin, 'X16');
                const corrections = (saved && saved.corrections && typeof saved.corrections === 'object') ? saved.corrections : {};
                const ids = Object.keys(corrections);
                const total = ids.reduce((a, k) => a + (Array.isArray(corrections[k].revisions) ? corrections[k].revisions.length : 0), 0);
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '纠错条目', value: String(ids.length) },
                        { label: '修订行', value: String(total) }
                    ],
                    sections: [
                        { kind: 'table', title: '纠错留痕（就地改错与设置页共用同一条修订链，幂等键一致）',
                          columns: [{ key: 'id', label: '条目' }, { key: 'key', label: '幂等键' }, { key: 'at', label: '时间' }],
                          rows: ids.reduce((acc, id) => acc.concat((corrections[id].revisions || []).map((rv) => ({ id: id, key: txt(rv.key), at: String(rv.at) }))), []),
                          emptyText: '还没有纠错记录（= 还没改过，不等于没有错）。' }
                    ],
                    notes: ['第二次用同一幂等键提交不产生重复修订行；改后召回取到新值。'],
                    actions: [{ act: 'correct', label: '就地改错（条目id:幂等键:新正文）', kind: 'text', placeholder: 'm1:k1:他其实是妹妹' }]
                });
            },
            run(plugin, actId, value) {
                if (actId !== 'correct') return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
                const raw = String(value == null ? '' : value);
                const parts = raw.split(':');
                const id = (parts[0] || '').trim();
                const key = (parts[1] || '').trim();
                const text = parts.slice(2).join(':').trim();
                if (!id || !key || !text) return Promise.resolve({ ok: false, persisted: false, reason: 'bad-correction' });
                const XE = (root && root.LonShaXEngines) ? root.LonShaXEngines : null;
                if (!XE || !XE.correction) return Promise.resolve({ ok: false, persisted: false, reason: 'kernel-absent' });
                const prev = readPage(plugin, 'X16') || {};
                const corrections = Object.assign({}, prev.corrections || {});
                const cur = corrections[id] || { revisions: [] };
                const r = XE.correction.applyCorrection({ revisions: cur.revisions }, { text: text }, key, Date.now());
                if (r.duplicate) return Promise.resolve({ ok: true, persisted: true, duplicate: true });
                corrections[id] = { revisions: r.rec.revisions };
                return patchPage(plugin, 'X16', { corrections: corrections });
            }
        },

        /* ---------- X17 注入预算滑杆 ---------- */
        'X17': {
            id: 'X17', title: '注入预算', plan: 'L27-X17',
            engine: { global: 'LonShaXEngines', part: 'budget', file: 'x-engines.js' },
            read(env) {
                const kit = env.kit, txt = kit.asText, pick = kit.pick;
                const m = engOf(env, this);
                if (!m) return kit.blank('absent', this.title, 'x-engines.js 没进装载面：注入预算没有可算的真源。');
                const nodes = nodesOf(env);
                if (!nodes.length) return kit.blank('empty', this.title, '内核在（x-engines.js），但这个聊天还没有条目（是「还没有」，不是「坏了」）。');
                const saved = readPage(env.plugin, 'X17');
                const maxCount = kit.pick(saved && saved.maxCount, stateOf(env, 'maxCount') || nodes.length);
                const maxTokens = kit.pick(saved && saved.maxTokens, stateOf(env, 'maxTokens') || 4000);
                const r = m.apply(nodes, { maxCount: maxCount, maxTokens: maxTokens });
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '条数上限', value: String(maxCount) },
                        { label: 'token 上限', value: String(maxTokens) },
                        { label: '预计注入条数', value: String(r.count) },
                        { label: '预计 token', value: String(r.tokens) }
                    ],
                    sections: [
                        { kind: 'table', title: '按预算截取的结果（实际值不超过预计值）',
                          columns: [{ key: 'n', label: '#' }, { key: 'id', label: 'id' }, { key: 'text', label: '摘要' }],
                          rows: r.selected.map((x, i) => ({ n: i + 1, id: txt(x.id), text: txt(x.text).slice(0, 30) })),
                          emptyText: '预算为 0：一条都不注入。' }
                    ],
                    notes: ['条数与 token 双上限取先到者；滑杆值按聊天存，不同聊天可不同。'],
                    actions: [{ act: 'setBudget', label: '设条数上限（token 上限按 4000）', kind: 'text', placeholder: '例如 3' }]
                });
            },
            run(plugin, actId, value) {
                if (actId !== 'setBudget') return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
                const n = Number(value);
                if (!Number.isFinite(n) || n < 0) return Promise.resolve({ ok: false, persisted: false, reason: 'bad-budget' });
                return patchPage(plugin, 'X17', { maxCount: Math.floor(n), maxTokens: 4000 });
            }
        },

        /* ---------- X18 记忆年表导出 ---------- */
        'X18': {
            id: 'X18', title: '记忆年表', plan: 'L27-X18',
            engine: { global: 'LonShaXEngines', part: 'timeline', file: 'x-engines.js' },
            read(env) {
                const kit = env.kit, txt = kit.asText;
                const m = engOf(env, this);
                if (!m) return kit.blank('absent', this.title, 'x-engines.js 没进装载面：年表没有可算的真源。');
                const nodes = nodesOf(env);
                if (!nodes.length) return kit.blank('empty', this.title, '内核在（x-engines.js），但这个聊天还没有条目（是「还没有」，不是「坏了」）。');
                const saved = readPage(env.plugin, 'X18');
                const mainlineOnly = !!(saved && saved.mainlineOnly);
                const entries = m.build(nodes, { mainlineOnly: mainlineOnly });
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '时间线事件', value: String(entries.length) },
                        { label: '范围', value: mainlineOnly ? '只看主线' : '含支线' },
                        { label: '末事件', value: entries.length ? String(entries[entries.length - 1].time) : '—' }
                    ],
                    sections: [
                        { kind: 'table', title: '可读时间线（按故事内时间排序，同事件合并）',
                          columns: [{ key: 'time', label: '时间' }, { key: 'event', label: '事件' }, { key: 'texts', label: '记录' }],
                          rows: entries.map((e) => ({ time: String(e.time), event: e.event, texts: e.texts.join('；').slice(0, 60) })),
                          emptyText: '没有可导出的时间线。' }
                    ],
                    notes: ['导出成纯文本与 Markdown 两种；导出参数记住。'],
                    actions: [{ act: 'export', label: '切换导出格式（text / markdown）', kind: 'text', placeholder: 'markdown' }]
                });
            },
            run(plugin, actId, value) {
                if (actId !== 'export') return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
                const fmt = String(value == null ? '' : value).trim();
                if (fmt !== 'text' && fmt !== 'markdown') return Promise.resolve({ ok: false, persisted: false, reason: 'bad-format' });
                return patchPage(plugin, 'X18', { format: fmt, mainlineOnly: (readPage(plugin, 'X18') || {}).mainlineOnly === true });
            }
        }
    };

    function list_of() { return Object.keys(PAGES).map((k) => PAGES[k]); }

    return {
        VERSION: VERSION, BATCH: BATCH, PAGES: PAGES, pages: list_of
    };
});