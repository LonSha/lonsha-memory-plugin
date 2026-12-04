/* ========================================================
 * dossier-store.js — 深度档案「状态与增量合并」内核（dossier-v1）
 * --------------------------------------------------------
 * 【为什么需要「合并」而不是「覆盖」】
 *   提取是**逐楼增量**的：第 12 楼只知道「她左眉有疤」，第 40 楼才知道「她是药师」。
 *   若每轮整行覆盖，后一轮没提到的列就会被空串抹掉 —— 记忆会**越记越少**
 *   （这正是本仓反复治的「信息在写回时丢失」形态：不报错、不崩溃、只丢数据）。
 *   故本模块的合并纪律是：
 *     · **空串不覆盖**：patch 里为空/缺省的列一律保留旧值（模型没提 ≠ 事实没了）；
 *     · **要清空必须明说**：patch 列值写成 `'-'` 或显式 `clear:[列名]` 才清（可审计）；
 *     · **身份列不可改**：改名要走 `merge()`（把两行合成一行并留别名），不许原地改。
 *
 * 【历史与可追溯】
 *   每次真正改变了某列，就记一条 `{kind,id,key,from,to,floor}` 进环形历史（上限 300 条）。
 *   「为什么这条档案是这么写的」必须能答，否则冲突时只能整行推翻 —— 那是丢信息不是修信息。
 *
 * 【容量】
 *   每类实体上限（人物 160 / 地点 100 / 势力 60 / 物品 140 / 事件 260 / 编年 100）。
 *   v2 抬过一次（原 120/80/40/120/200/80）：列变多之后「一条档案承载的信息」变多，
 *   同样的实体数能装下的信息量翻倍，若上限不动，新增的列会先把旧实体挤出去（越扩越丢）。
 *   超限时**先淘汰「最久没被更新且信息列最少」的行**，并记进 `evicted` 读数。
 *   淘汰不是静默删除：调用方可以把 `evicted` 展示出来（「有 N 条旧档案被新档案挤出」）。
 *
 * 【形态】纯函数式（所有改动写在传入 state 上并返回读数）、零依赖、IIFE 双导出。
 *   不读时钟（时间/楼层由调用方传入，便于负控制与重放）。
 * ======================================================== */
(function (root) {
    'use strict';

    const SCHEMA_KEY = 'dossier@1';
    const MAX_HISTORY = 300;
    const CAPS = Object.freeze({ character: 160, location: 100, faction: 60, item: 140, event: 260, chronicle: 100 });

    function _schema() {
        if (typeof module !== 'undefined' && module.exports && typeof require === 'function') {
            try { return require('./dossier-schema.js'); } catch (_) { /* 走全局 */ }
        }
        return root.LonShaDossierSchema || null;
    }
    function s(v) {
        if (v === null || v === undefined) return '';
        return (typeof v === 'string' ? v : (typeof v === 'number' || typeof v === 'boolean' ? String(v) : '')).trim();
    }
    function isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }

    function createState() {
        return {
            schema: SCHEMA_KEY,
            specVersion: (_schema() && _schema().SPEC_VERSION) || 1,
            rows: { character: {}, location: {}, faction: {}, item: {}, event: {}, chronicle: {} },
            aliases: {},
            history: [],
            stats: { upserts: 0, created: 0, patched: 0, merged: 0, removed: 0, evicted: 0, cleared: 0, rejects: 0 }
        };
    }

    /** 从存档 hydrate：三形都收（缺 rows / rows 是数组 / 完全没有），坏档一律重建而不是抛。 */
    function hydrateState(state) {
        const base = createState();
        if (!isObj(state)) return base;
        const st = state;
        const rows = isObj(st.rows) ? st.rows : null;
        if (!rows) return base;
        const kinds = Object.keys(base.rows);
        for (let i = 0; i < kinds.length; i++) {
            const k = kinds[i];
            const bucket = rows[k];
            if (!isObj(bucket)) continue;
            const clean = {};
            for (const id of Object.keys(bucket)) {
                const row = bucket[id];
                if (!isObj(row) || !isObj(row.fields)) continue;
                const fields = {};
                for (const fk of Object.keys(row.fields)) {
                    if (typeof row.fields[fk] === 'string') fields[fk] = row.fields[fk];
                }
                clean[id] = {
                    id: id,
                    fields: fields,
                    firstFloor: Number.isFinite(row.firstFloor) ? row.firstFloor : 0,
                    lastFloor: Number.isFinite(row.lastFloor) ? row.lastFloor : 0,
                    updates: Number.isFinite(row.updates) ? row.updates : 1
                };
            }
            base.rows[k] = clean;
        }
        if (isObj(st.aliases)) {
            for (const a of Object.keys(st.aliases)) {
                const to = s(st.aliases[a]);
                if (to) base.aliases[a] = to;
            }
        }
        base.history = Array.isArray(st.history) ? st.history.filter(isObj).slice(-MAX_HISTORY) : [];
        if (isObj(st.stats)) base.stats = Object.assign(base.stats, st.stats);
        /* ---- 规格迁移记账（抬 SPEC_VERSION 的**唯一**实际动作）----
         * v1 时代抬版只是改个数字：旧档被当成满档，新加的列永远空着，而且没人知道。
         * 现在老档 hydrate 时记一次 `specMigrations` + `specMigratedFrom`，
         * 「这批存档是旧口径、缺列待补」在读数上可见，调用方可以据此提示或重扫。
         * 不会重复累加：迁移后的 state 再存档时 specVersion 已是当前值，下次走不到这个分支。 */
        const curVer = (_schema() && Number(_schema().SPEC_VERSION)) || 1;
        const fromVer = Number(st.specVersion);
        if (Number.isFinite(fromVer) && fromVer > 0 && fromVer < curVer) {
            base.stats.specMigrations = (Number(base.stats.specMigrations) || 0) + 1;
            base.specMigratedFrom = fromVer;
        }
        return base;
    }

    /** 别名链解析（A→B→C 要走到 C；环形别名要止步，不许死循环）。 */
    function resolveAlias(state, id) {
        let cur = s(id);
        const seen = {};
        for (let i = 0; i < 8 && cur; i++) {
            if (seen[cur]) break;
            seen[cur] = true;
            const nxt = s(state.aliases[cur]);
            if (!nxt || nxt === cur) break;
            cur = nxt;
        }
        return cur;
    }

    function _row(state, kind, id) {
        const bucket = state.rows[kind];
        if (!bucket) return null;
        return bucket[id] || null;
    }

    /** 信息量读数：非空列数（淘汰时用它判「这行还值不值得留着」）。 */
    function weightOf(row) {
        if (!row || !isObj(row.fields)) return 0;
        let n = 0;
        for (const k of Object.keys(row.fields)) if (s(row.fields[k])) n++;
        return n;
    }

    /** 淘汰：先淘汰「最久没更新」，同楼层再淘汰「信息最少」的行。 */
    function _evict(state, kind, meta) {
        const cap = CAPS[kind] || 100;
        const bucket = state.rows[kind];
        const ids = Object.keys(bucket);
        if (ids.length <= cap) return null;
        let victim = null;
        for (let i = 0; i < ids.length; i++) {
            const row = bucket[ids[i]];
            if (!victim) { victim = row; continue; }
            const older = (row.lastFloor || 0) < (victim.lastFloor || 0);
            const lighter = (row.lastFloor || 0) === (victim.lastFloor || 0) && weightOf(row) < weightOf(victim);
            if (older || lighter) victim = row;
        }
        if (!victim) return null;
        delete bucket[victim.id];
        state.stats.evicted += 1;
        return { kind: kind, id: victim.id, floor: meta && meta.floor != null ? meta.floor : 0, weight: weightOf(victim) };
    }

    /**
     * 写入一行（新增或增量合并）。
     * @returns {{ok, reason?, action:'created'|'patched'|'unchanged', id, changedKeys, clearedKeys, droppedKeys, evicted}}
     */
    function upsert(state, kind, row, meta) {
        const S = _schema();
        const m = isObj(meta) ? meta : {};
        const floor = Number.isFinite(m.floor) ? m.floor : 0;
        if (!isObj(state) || !isObj(state.rows)) return { ok: false, reason: 'bad_state', action: 'unchanged', id: '', changedKeys: [], clearedKeys: [], droppedKeys: [], evicted: null };
        if (!isObj(state.aliases)) state.aliases = {};
        if (!Array.isArray(state.history)) state.history = [];
        if (!isObj(state.stats)) state.stats = createState().stats;
        if (!S) return { ok: false, reason: 'schema_missing', action: 'unchanged', id: '', changedKeys: [], clearedKeys: [], droppedKeys: [], evicted: null };
        const v = S.validate(kind, row);
        if (!v.ok) { state.stats.rejects += 1; return { ok: false, reason: v.reasons.join(','), action: 'unchanged', id: '', changedKeys: [], clearedKeys: [], droppedKeys: [], evicted: null }; }
        const norm = S.normalize(kind, row);
        if (!norm.ok) { state.stats.rejects += 1; return { ok: false, reason: norm.reason, action: 'unchanged', id: '', changedKeys: [], clearedKeys: [], droppedKeys: [], evicted: null }; }
        const idField = S.idField(kind);
        const rawId = s(norm.row[idField]);
        let id = resolveAlias(state, rawId);
        if (!id) { state.stats.rejects += 1; return { ok: false, reason: 'missing_id', action: 'unchanged', id: '', changedKeys: [], clearedKeys: [], droppedKeys: [], evicted: null }; }
        /* ---------------- 别名消歧（本仓最容易分叉的一处） ----------------
         * 模型这轮可能把「阿绣」叫成「绣娘」，并在 aliases 里自己注明了两者是同一人。
         * 若直接按 name 建行，同一个人就变成两行 —— 越记越碎，正是「记忆越记越少」的另一种形态。
         * 故：**本行报的名字若还不存在，而它声明的别名里有一个已存在**，就以既有行为准
         *     （既有行有 firstFloor、有历史，不能因为一次换叫法就分叉），并把这个新叫法登记为别名。
         * 反向（既有行已有别名指向别处）不动：既有关系比本轮猜测更可信。 */
        const aliasParts = kind === 'character' ? s(norm.row.aliases).split(/[、,，;；/]/) : [];
        if (aliasParts.length && !_row(state, kind, id)) {
            for (let i = 0; i < aliasParts.length; i++) {
                const a = s(aliasParts[i]);
                if (a && a !== id && _row(state, kind, a)) {
                    state.aliases[id] = a;           /* 新叫法 → 既有主名 */
                    id = a;
                    break;
                }
            }
        }
        /* 本行声明的别名登记到 aliases（指向主名），供后续归并直接命中。 */
        for (let i = 0; i < aliasParts.length; i++) {
            const a = s(aliasParts[i]);
            if (a && a !== id) state.aliases[a] = id;
        }
        const exists = _row(state, kind, id);
        const clearSet = {};
        if (Array.isArray(m.clear)) for (let i = 0; i < m.clear.length; i++) clearSet[s(m.clear[i])] = true;
        const changedKeys = [];
        const clearedKeys = [];
        let target = exists;
        let action = 'patched';
        if (!target) {
            /* 身份列在下面的列循环里被跳过（它不可改），所以新建时必须显式写上，
             * 否则 `fields` 里没有主名 —— 注入面渲染、简报、hydrate 都能走通但「名字」是空的。 */
            const seed = {};
            seed[idField] = id;
            target = { id: id, fields: seed, firstFloor: floor, lastFloor: floor, updates: 1 };
            state.rows[kind][id] = target;
            action = 'created';
            state.stats.created += 1;
        }
        const cols = S.columns(kind);
        for (let i = 0; i < cols.length; i++) {
            const key = cols[i].key;
            if (key === idField) continue;
            const incoming = s(norm.row[key]);
            const before = s(target.fields[key]);
            const wantClear = clearSet[key] || incoming === '-';
            if (wantClear) {
                if (before) {
                    target.fields[key] = '';
                    clearedKeys.push(key);
                    _pushHistory(state, { kind: kind, id: id, key: key, from: before, to: '', floor: floor, op: 'clear' });
                }
                continue;
            }
            if (!incoming) continue;                 /* 空串不覆盖：模型没提，不等于事实消失 */
            if (incoming === before) continue;
            target.fields[key] = incoming;
            changedKeys.push(key);
            _pushHistory(state, { kind: kind, id: id, key: key, from: before, to: incoming, floor: floor, op: 'set' });
        }
        if (action === 'patched') {
            if (!changedKeys.length && !clearedKeys.length) {
                if (floor > (target.lastFloor || 0)) target.lastFloor = floor;
                state.stats.upserts += 1;
                return { ok: true, action: 'unchanged', id: id, changedKeys: [], clearedKeys: [], droppedKeys: norm.droppedKeys, evicted: null };
            }
            target.updates = (target.updates || 1) + 1;
            state.stats.patched += 1;
        }
        target.lastFloor = floor;
        if (clearedKeys.length) state.stats.cleared += clearedKeys.length;
        state.stats.upserts += 1;
        const evicted = _evict(state, kind, m);
        return { ok: true, action: action, id: id, changedKeys: changedKeys, clearedKeys: clearedKeys, droppedKeys: norm.droppedKeys, evicted: evicted };
    }

    function _pushHistory(state, entry) {
        state.history.push(entry);
        if (state.history.length > MAX_HISTORY) state.history = state.history.slice(state.history.length - MAX_HISTORY);
    }

    /** 两行合一（改名/误分裂的收口）：保留 to 行，把 from 行里 to 没有的非空列搬过去，留别名。 */
    function merge(state, kind, fromId, toId, meta) {
        const m = isObj(meta) ? meta : {};
        const from = resolveAlias(state, fromId);
        const to = resolveAlias(state, toId);
        if (!from || !to || from === to) return { ok: false, reason: 'bad_ids' };
        const src = _row(state, kind, from);
        const dst = _row(state, kind, to);
        if (!src) return { ok: false, reason: 'from_missing' };
        let target = dst;
        if (!target) {
            target = { id: to, fields: {}, firstFloor: src.firstFloor || 0, lastFloor: src.lastFloor || 0, updates: 1 };
            state.rows[kind][to] = target;
        }
        const merged = [];
        for (const key of Object.keys(src.fields)) {
            const v = s(src.fields[key]);
            if (!v) continue;
            if (s(target.fields[key])) continue;
            target.fields[key] = v;
            merged.push(key);
        }
        state.aliases[from] = to;
        delete state.rows[kind][from];
        state.stats.merged += 1;
        _pushHistory(state, { kind: kind, id: to, key: '*merge*', from: from, to: to, floor: Number.isFinite(m.floor) ? m.floor : 0, op: 'merge' });
        return { ok: true, id: to, mergedKeys: merged, removed: from };
    }

    /** 删除（真删 + 墓碑记录在历史里，供「为什么不见了」可答）。 */
    function remove(state, kind, id, meta) {
        const m = isObj(meta) ? meta : {};
        const real = resolveAlias(state, id);
        const row = _row(state, kind, real);
        if (!row) return { ok: false, reason: 'missing' };
        delete state.rows[kind][real];
        state.stats.removed += 1;
        _pushHistory(state, { kind: kind, id: real, key: '*remove*', from: String(m.why || ''), to: '', floor: Number.isFinite(m.floor) ? m.floor : 0, op: 'remove' });
        return { ok: true, id: real };
    }

    function get(state, kind, id) {
        const st = hydrateLite(state);
        if (!st) return null;
        return _row(st, kind, resolveAlias(st, id)) || null;
    }
    /** 轻量护栏：外部传入的 state 可能缺 rows（老存档/夹具），读之前先归一。 */
    function hydrateLite(state) {
        if (!isObj(state)) return null;
        if (!isObj(state.rows)) return null;
        if (!isObj(state.aliases)) state.aliases = {};
        if (!Array.isArray(state.history)) state.history = [];
        if (!isObj(state.stats)) state.stats = createState().stats;
        return state;
    }

    function list(state, kind) {
        const st = hydrateLite(state);
        if (!st) return [];
        const bucket = st.rows[kind] || {};
        return Object.keys(bucket).map(k => bucket[k]);
    }
    function count(state, kind) { return list(state, kind).length; }
    function counts(state) {
        const out = {};
        /* 类目清单从 createState().rows 的键序派生（与 createState 同一份真源）；
         *   坏档/空档也照样报满六类 0 条 —— 「这一类 0 条」与「这一类不存在」不能同形。 */
        const kinds = Object.keys(createState().rows);
        for (let i = 0; i < kinds.length; i++) out[kinds[i]] = count(state, kinds[i]);
        return out;
    }

    /**
     * prompt 用的「已登记档案」简报：只给**主名 + 三列关键信息**，
     * 让模型知道「这些实体已经存在、请沿用主名」，不漏全字段（那是注入面的事）。
     */
    function brief(state, opts) {
        const o = isObj(opts) ? opts : {};
        const limit = Number.isFinite(o.limit) ? o.limit : 40;
        const st = hydrateLite(state);
        if (!st) return '';
        const lines = [];
        const chars = list(st, 'character');
        for (let i = 0; i < chars.length && i < limit; i++) {
            const f = chars[i].fields || {};
            const bits = [s(f.gender_age), s(f.identity), s(f.status)].filter(Boolean);
            lines.push('- ' + chars[i].id + (bits.length ? '（' + bits.join('·') + '）' : ''));
        }
        const locs = list(st, 'location');
        if (locs.length) {
            const names = locs.slice(0, limit).map(r => r.id);
            lines.push('- 地点：' + names.join('、'));
        }
        const factions = list(st, 'faction');
        if (factions.length) lines.push('- 势力：' + factions.slice(0, limit).map(r => r.id).join('、'));
        const items = list(st, 'item');
        if (items.length) lines.push('- 物品：' + items.slice(0, limit).map(r => r.id).join('、'));
        /* 事件按 title、编年按 period 去重 —— 模型得先看见「这两条已经存在」才不会另起一行。
         *   v1 的简报只到物品为止，于是事件/编年这两类最容易越记越碎（换个措辞就是新行）。 */
        const evs = list(st, 'event');
        if (evs.length) lines.push('- 事件：' + evs.slice(0, limit).map(r => r.id).join('、'));
        const chs = list(st, 'chronicle');
        if (chs.length) lines.push('- 编年：' + chs.slice(0, limit).map(r => r.id).join('、'));
        return lines.join('\n');
    }

    /** 某类某行的可读多行文本（注入面与面板共用同一份渲染口径）。 */
    function renderRow(state, kind, id, opts) {
        const S = _schema();
        const row = get(state, kind, id);
        if (!row || !S) return '';
        const o = isObj(opts) ? opts : {};
        const cols = S.columns(kind);
        const idKey = S.idField(kind);
        /* 核心列（rank 1，缺省）在前、扩展列（rank 2）在后：
         *   inject 会给整行一个 rowMax 上限并整段截断，**顺序决定先被砍的是谁**。
         *   列一多，若仍按声明序渲染，v2 新增的扩展列会先把「外貌衣着 / 身份职业」挤出上限
         *   —— 那是「记得更多、可读更少」。故按 rank 稳定排序（同 rank 保持声明序）。 */
        const core = [];
        const extra = [];
        for (let i = 0; i < cols.length; i++) {
            const key = cols[i].key;
            if (key === idKey) continue;
            const v = s(row.fields[key]);
            if (!v) continue;
            const bit = cols[i].label + '：' + v;
            if (Number(cols[i].rank) === 2) extra.push(bit); else core.push(bit);
        }
        const parts = core.concat(extra);
        if (!parts.length) return '';
        return (o.head || ('【' + id + '】')) + parts.join('；');
    }

    function selfCheck() {
        const bad = [];
        const st = createState();
        const r1 = upsert(st, 'character', { name: '阿绣', appearance: '左眉有疤' }, { floor: 12 });
        if (!r1.ok || r1.action !== 'created') bad.push('首写应为 created，得 ' + r1.action);
        const r2 = upsert(st, 'character', { name: '阿绣', identity: '药师' }, { floor: 40 });
        if (r2.action !== 'patched') bad.push('补写应为 patched，得 ' + r2.action);
        if (s(get(st, 'character', '阿绣').fields.appearance) !== '左眉有疤') bad.push('空串覆盖了旧列（记忆越记越少）');
        const r3 = upsert(st, 'character', { name: '阿绣', appearance: '' }, { floor: 41 });
        if (r3.action !== 'unchanged') bad.push('同值空写应为 unchanged，得 ' + r3.action);
        const r4 = upsert(st, 'character', { name: '阿绣', identity: '-' }, { floor: 42 });
        if (!r4.clearedKeys.length) bad.push('明示清空 (-) 未生效');
        if (s(get(st, 'character', '阿绣').fields.identity) !== '') bad.push('清空未落库');
        const r5 = upsert(st, 'character', { appearance: 'x' }, { floor: 43 });
        if (r5.ok) bad.push('缺身份列应被拒');
        if (upsert(st, 'nope', { name: 'x' }, {}).ok) bad.push('未知类应被拒');
        /* 别名归并：模型换了个叫法并自己注明是同一个人时，必须并入既有行而不是分叉成两行 */
        upsert(st, 'character', { name: '绣娘', aliases: '绣娘、阿绣' }, { floor: 44 });
        if (count(st, 'character') !== 1) bad.push('别名应当归并（实测 ' + count(st, 'character') + ' 行）');
        if (resolveAlias(st, '绣娘') !== '阿绣') bad.push('别名未指向既有主名，得 ' + resolveAlias(st, '绣娘'));
        if (s(get(st, 'character', '阿绣').fields.identity) !== '') bad.push('换叫法把已清空的列写回来了');
        /* merge：两行**真并存**时的收口（保留 to、搬空列、删 from、留别名、记历史） */
        const stm = createState();
        upsert(stm, 'character', { name: '甲', appearance: '高个' }, { floor: 1 });
        upsert(stm, 'character', { name: '乙', identity: '铁匠' }, { floor: 2 });
        const mg = merge(stm, 'character', '乙', '甲', { floor: 3 });
        if (!mg.ok) bad.push('merge 失败：' + mg.reason);
        if (state_rows_has(stm, 'character', '乙')) bad.push('合并后旧行未删除');
        if (s(get(stm, 'character', '甲').fields.identity) !== '铁匠') bad.push('merge 未把旧行的唯一列搬过来');
        if (resolveAlias(stm, '乙') !== '甲') bad.push('merge 未留别名');
        if (s(get(stm, 'character', '甲').fields.appearance) !== '高个') bad.push('merge 覆盖了目标行已有列');
        /* 历史：每次真改动都留痕 */
        if (!st.history.length) bad.push('历史为空（不可追溯）');
        for (let i = 0; i < st.history.length; i++) {
            const h = st.history[i];
            if (!h.kind || !h.id || !h.key) { bad.push('历史条目形状不全'); break; }
        }
        /* 容量：超限必须淘汰而不是无限膨胀 */
        const st2 = createState();
        for (let i = 0; i < CAPS.character + 3; i++) upsert(st2, 'character', { name: 'N' + i, status: '在场' }, { floor: i });
        if (count(st2, 'character') > CAPS.character) bad.push('未按容量淘汰，得 ' + count(st2, 'character'));
        if (!st2.stats.evicted) bad.push('淘汰未计数');
        /* hydrate：坏档不抛 */
        if (!hydrateState(null).rows) bad.push('hydrate(null) 未重建');
        if (!hydrateState({ rows: [] }).rows) bad.push('hydrate(rows:[]) 未重建');
        if (brief(st).indexOf('阿绣') < 0) bad.push('简报未含主名');
        if (!renderRow(st, 'character', '阿绣').indexOf('外貌衣着') < 0) bad.push('行渲染缺列标签');
        /* 渲染顺序：核心列先于扩展列。列一多，顺序就决定 rowMax 截断时先砍谁 ——
         *   顺序反了等于「记得更多、可读更少」，而且没有任何报错。 */
        const stro = createState();
        upsert(stro, 'character', { name: '丙', habit: '搓袖口先咳一声', appearance: '左眉有疤' }, { floor: 1 });
        const rr = renderRow(stro, 'character', '丙');
        if (rr.indexOf('外貌衣着') < 0 || rr.indexOf('习惯动作') < 0) bad.push('行渲染漏列：' + rr);
        if (rr.indexOf('外貌衣着') > rr.indexOf('习惯动作')) bad.push('核心列未排在扩展列之前（截断会先砍外貌，留下习惯动作）');
        /* 规格迁移：老档 hydrate 必须留下「这是旧口径」的记账（抬 SPEC_VERSION 的唯一实际动作） */
        const old = hydrateState({
            schema: SCHEMA_KEY, specVersion: 1,
            rows: { character: { 阿某: { id: '阿某', fields: { name: '阿某' }, firstFloor: 1, lastFloor: 1, updates: 1 } } }
        });
        if (old.stats.specMigrations !== 1) bad.push('v1 老档 hydrate 未记 specMigrations，得 ' + old.stats.specMigrations);
        if (old.specMigratedFrom !== 1) bad.push('v1 老档 hydrate 未记 specMigratedFrom，得 ' + old.specMigratedFrom);
        if (hydrateState(createState()).stats.specMigrations) bad.push('现行档被误判为旧档');
        /* 简报必须点名事件/编年：这两类靠「标题/时段」去重，模型看不见就会另起一行 */
        const stb = createState();
        upsert(stb, 'event', { title: '药铺失火' }, { floor: 12 });
        upsert(stb, 'chronicle', { period: '第3日' }, { floor: 12 });
        const bf = brief(stb);
        if (bf.indexOf('事件：') < 0 || bf.indexOf('编年：') < 0) bad.push('简报未点名事件/编年：' + bf);
        return { ok: bad.length === 0, bad: bad, caps: CAPS, counts: counts(st) };
    }
    function state_rows_has(st, kind, id) {
        return !!(st.rows[kind] && st.rows[kind][id]);
    }

    const api = {
        SCHEMA_KEY: SCHEMA_KEY, CAPS: CAPS, MAX_HISTORY: MAX_HISTORY,
        createState: createState, hydrateState: hydrateState, resolveAlias: resolveAlias,
        upsert: upsert, merge: merge, remove: remove, get: get, list: list,
        count: count, counts: counts, brief: brief, renderRow: renderRow,
        weightOf: weightOf, selfCheck: selfCheck
    };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    root.LonShaDossierStore = api;
})(typeof window !== 'undefined' ? window : globalThis);