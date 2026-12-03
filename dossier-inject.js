/* ========================================================
 * dossier-inject.js — 深度档案「注入面」渲染（dossier-v1）
 * --------------------------------------------------------
 * 【本文件的立场】
 *   注入预算是**硬的**（默认 injectionBudget=3000 字，整段注入共用），
 *   所以任何一个新块都必须能说明自己「占了多少、丢了什么」。
 *   档案块最容易犯的两个错，本文件逐条防住：
 *     ① **静默截断**：超预算就砍掉尾巴，模型以为看了全档 → 于是「她明明是药师」却按路人写。
 *        故一旦有行被省略，块尾必须留一句 `（另有 N 条档案因预算省略）`。
 *        宁可少给几行字，也不能让模型对「我看全了没有」判断错。
 *     ② **等权排布**：按对象插入顺序吐，导致本轮真正相关的实体排在后面被裁掉。
 *        故排序是：**本轮焦点**（召回命中/在场）→ 信息量 → 最近更新楼层。
 *
 * 【为什么不用 injection-router.trimToBudget】
 *   那个函数按「HEAD + 常驻块 + TAIL」整段裁剪，是给**整段注入**用的；
 *   档案块是其中一段，套进去会把别人的 HEAD/TAIL 吃进来（同形不同义）。
 *   本文件只实现「本块自己的裁剪」，口径与它一致：**先保常驻、再按容量截断、丢多少记账**。
 *
 * 【形态】纯函数、零依赖、IIFE 双导出；渲染结果不含换行噪音（块由调用方负责包壳）。
 * ======================================================== */
(function (root) {
    'use strict';

    function _schema() {
        if (typeof module !== 'undefined' && module.exports && typeof require === 'function') {
            try { return require('./dossier-schema.js'); } catch (_) { /* 走全局 */ }
        }
        return root.LonShaDossierSchema || null;
    }
    function _store() {
        if (typeof module !== 'undefined' && module.exports && typeof require === 'function') {
            try { return require('./dossier-store.js'); } catch (_) { /* 走全局 */ }
        }
        return root.LonShaDossierStore || null;
    }

    const DEFAULT_BUDGET = 900;
    const KIND_ORDER = ['character', 'faction', 'location', 'item', 'event', 'chronicle'];
    const KIND_TITLE = {
        character: '人物档案', faction: '势力', location: '地点', item: '物品',
        event: '事件', chronicle: '编年'
    };
    const OMIT_TMPL = '（另有 {n} 条档案因预算省略）';

    function isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
    function s(v) {
        if (v === null || v === undefined) return '';
        if (typeof v === 'string') return v.trim();
        if (typeof v === 'number' || typeof v === 'boolean') return String(v);
        return '';
    }
    /** 截断：按**码点**而不是 UTF-16 单元切，避免把 emoji/生僻字劈成半个（渲染出乱码方块）。 */
    function clip(text, max) {
        const t = String(text == null ? '' : text);
        const lim = Number.isFinite(max) ? max : 0;
        if (!lim || t.length <= lim) return t;
        if (typeof Array.from === 'function') {
            const cps = Array.from(t);
            if (cps.length <= lim) return t;
            return cps.slice(0, Math.max(0, lim - 1)).join('') + '…';
        }
        return t.slice(0, Math.max(0, lim - 1)) + '…';
    }

    /** 焦点集合：既接受数组也接受「名字→真」的映射；统一成 hash 便于 O(1) 命中。 */
    function focusSet(focus) {
        const out = {};
        if (!focus) return out;
        if (Array.isArray(focus)) {
            for (let i = 0; i < focus.length; i++) {
                const n = s(focus[i]);
                if (n) out[n] = true;
            }
            return out;
        }
        if (isObj(focus)) {
            for (const k of Object.keys(focus)) {
                const n = s(k);
                if (n && focus[k]) out[n] = true;
            }
        }
        return out;
    }

    /** 一行的排序权重：焦点 > 信息量 > 近期。都是**小整数**，便于稳定比较。 */
    function rankOf(row, focus, St) {
        const isFocus = (focus[row.id] || focus[s(row.fields && row.fields.name)]) ? 1 : 0;
        const weight = St.weightOf ? St.weightOf(row) : 0;
        return { focus: isFocus, weight: weight, floor: Number(row.lastFloor) || 0 };
    }

    /** 按类取「排好序的候选行」。 */
    function candidates(state, kind, focus, St) {
        const rows = St.list(state, kind).slice();
        const keyed = [];
        for (let i = 0; i < rows.length; i++) {
            const r = rows[i];
            if (!r || !isObj(r.fields)) continue;
            if (St.weightOf && St.weightOf(r) <= 0) continue;   /* 只有名字的空行不占注入预算 */
            keyed.push({ row: r, rank: rankOf(r, focus, St), pos: i });
        }
        keyed.sort(function (a, b) {
            if (b.rank.focus !== a.rank.focus) return b.rank.focus - a.rank.focus;
            if (b.rank.weight !== a.rank.weight) return b.rank.weight - a.rank.weight;
            if (b.rank.floor !== a.rank.floor) return b.rank.floor - a.rank.floor;
            return a.pos - b.pos;
        });
        return keyed.map(function (x) { return x.row; });
    }

    /**
     * 渲染档案注入块。
     * @param {object} state dossier-store state
     * @param {object} opts  {budget, focus, kinds, maxPerKind, rowMax, head}
     * @returns {{text, stats, lines, droppedByKind}}
     */
    function render(state, opts) {
        const St = _store();
        const o = isObj(opts) ? opts : {};
        const budget = Math.max(120, Math.floor(Number(o.budget) || DEFAULT_BUDGET));
        const rowMax = Math.max(40, Math.floor(Number(o.rowMax) || 160));
        const maxPerKind = Math.max(1, Math.floor(Number(o.maxPerKind) || 60));
        const head = s(o.head) || '【深度档案】';
        const stats = {
            budget: budget, chars: 0, included: 0, dropped: 0,
            byKind: {}, droppedByKind: {}, truncated: false
        };
        const empty = { text: '', stats: stats, lines: [], droppedByKind: stats.droppedByKind };
        if (!St) return empty;
        if (!isObj(state) || !isObj(state.rows)) return empty;
        const S = _schema();

        const kinds = Array.isArray(o.kinds) && o.kinds.length ? o.kinds.filter(function (k) { return KIND_ORDER.indexOf(k) >= 0; }) : KIND_ORDER;
        const focus = focusSet(o.focus);
        const lines = [];

        for (let ki = 0; ki < kinds.length; ki++) {
            const kind = kinds[ki];
            const rows = candidates(state, kind, focus, St);
            if (!rows.length) continue;
            let title = '';
            if (S && typeof S.kindOf === 'function') {
                const kd = S.kindOf(kind);
                if (kd && kd.label) title = kd.label;
            }
            title = title || KIND_TITLE[kind] || kind;
            let groupHead = '[' + title + ']';
            let groupLines = [];
            for (let i = 0; i < rows.length && i < maxPerKind; i++) {
                const row = rows[i];
                const body = St.renderRow
                    ? St.renderRow(state, kind, row.id, { head: '' })
                    : '';
                const text = body ? '- ' + row.id + '：' + clip(body, rowMax) : '';
                if (!text) continue;
                groupLines.push(text);
            }
            const over = rows.length - groupLines.length;
            if (over > 0) stats.droppedByKind[kind] = (stats.droppedByKind[kind] || 0) + over;
            if (!groupLines.length) continue;
            stats.byKind[kind] = groupLines.length;
            lines.push(groupHead);
            for (let i = 0; i < groupLines.length; i++) lines.push(groupLines[i]);
        }

        /* ---- 预算裁剪：逐行填，填不下就停（不是整块丢） ---- */
        const prefix = head + '\n';
        let acc = prefix;
        const kept = [];
        for (let i = 0; i < lines.length; i++) {
            const cand = acc + lines[i] + '\n';
            if (cand.length > budget) { stats.truncated = true; break; }
            acc = cand;
            kept.push(lines[i]);
        }
        let droppedNow = lines.length - kept.length;
        /* 已算出的「同类超量省略」也要并进总数，模型才不会以为「本类就这几条」。 */
        let droppedTotal = droppedNow;
        const perKindDropped = {};
        for (const k of Object.keys(stats.droppedByKind)) droppedTotal += stats.droppedByKind[k];

        let text = kept.length ? acc.replace(/\n+$/, '') : '';
        if (droppedTotal > 0) {
            /* 如实留尾巴：宁可再挤掉一行，也不让模型误判「我看全了」。 */
            let tail = OMIT_TMPL.replace('{n}', String(droppedTotal));
            while (kept.length && (text + '\n' + tail).length > budget) {
                kept.pop();
                droppedNow += 1;
                droppedTotal += 1;
                tail = OMIT_TMPL.replace('{n}', String(droppedTotal));
                text = prefix + kept.join('\n');
                for (const k of Object.keys(perKindDropped)) { /* 保持结构 */ }
            }
            if (!kept.length) return empty;
            text = text + '\n' + clip(tail, budget);
        }
        stats.included = kept.length;
        stats.dropped = droppedTotal;
        stats.chars = text.length;
        return { text: text, stats: stats, lines: kept, droppedByKind: stats.droppedByKind };
    }

    /** 面板/诊断用的档案体量一行摘要（与 render 同源，避免两套口径）。 */
    function censusLine(state) {
        const St = _store();
        const S = _schema();
        if (!St || !isObj(state)) return '';
        const counts = St.counts(state);
        const bits = [];
        for (let i = 0; i < KIND_ORDER.length; i++) {
            const k = KIND_ORDER[i];
            const n = counts[k] || 0;
            if (!n) continue;
            let label = KIND_TITLE[k] || k;
            if (S && typeof S.kindOf === 'function') {
                const kd = S.kindOf(k);
                if (kd && kd.label) label = kd.label;
            }
            bits.push(label + n);
        }
        if (!bits.length) return '档案：空';
        return '档案：' + bits.join(' / ');
    }

    /** 空档判定：给调用方决定「要不要注入这一块」（空块注进去只是浪费预算）。 */
    function isEmpty(state) {
        const St = _store();
        if (!St || !isObj(state)) return true;
        const c = St.counts(state);
        for (const k of KIND_ORDER) if (c[k]) return false;
        return true;
    }

    function selfCheck() {
        const bad = [];
        const St = _store();
        if (!St) return { ok: false, bad: ['store 未加载'] };
        const S = _schema();
        if (!S) return { ok: false, bad: ['schema 未加载'] };

        /* 1) 空档不产块 */
        const empty = St.createState();
        if (render(empty, {}).text !== '') bad.push('空档仍产出注入块');
        if (!isEmpty(empty)) bad.push('空档判定失败');

        /* 2) 正常渲染：带类标题、带列标签 */
        const st = St.createState();
        St.upsert(st, 'character', { name: '阿绣', appearance: '左眉有疤', identity: '药师', speech_style: '短句' }, { floor: 12 });
        St.upsert(st, 'location', { name: '药庐', type: '室内', ambience: '药味冲鼻' }, { floor: 12 });
        const r1 = render(st, { budget: 900 });
        if (r1.text.indexOf('[人物]') < 0) bad.push('缺人物类标题');
        if (r1.text.indexOf('左眉有疤') < 0) bad.push('缺人物列内容');
        if (r1.text.indexOf('[地点]') < 0) bad.push('缺地点类标题');
        if (isEmpty(st)) bad.push('非空档被误判为空');

        /* 3) 只有名字的空行不占预算（不然档案块会被「查无此人的名字」挤满） */
        const st2 = St.createState();
        St.upsert(st2, 'character', { name: '路人甲' }, { floor: 1 });
        if (render(st2, {}).text !== '') bad.push('只有名字的空行不应注入');

        /* 4) 焦点优先：预算只够一行时必须给焦点人物，而不是信息量最多的那个 */
        const st3 = St.createState();
        St.upsert(st3, 'character', { name: '旁白甲', appearance: 'a', personality: 'b', ability: 'c', goal: 'd' }, { floor: 30 });
        St.upsert(st3, 'character', { name: '阿绣', appearance: '左眉有疤' }, { floor: 3 });
        const r4 = render(st3, { budget: 150, focus: ['阿绣'] });
        if (r4.text.indexOf('阿绣') < 0) bad.push('焦点人物未优先入选（被信息量挤掉）');
        /* 焦点必须**排在最前**：只要它在，就必须出现在信息量更大的旁白甲之前。
         * （此前这条断言写成「两者都在且无省略即失败」，方向写反了 —— 那是在惩罚正确行为。） */
        const iFocus = r4.text.indexOf('- 阿绣');
        const iOther = r4.text.indexOf('- 旁白甲');
        if (iFocus < 0) bad.push('焦点行未渲染');
        else if (iOther >= 0 && iFocus > iOther) bad.push('焦点行未排在最前（信息量压过了焦点）');

        /* 5) 预算硬约束 + 如实交代省略 */
        const st5 = St.createState();
        for (let i = 0; i < 30; i++) St.upsert(st5, 'character', { name: '人' + i, appearance: '这是一个很长很长的外貌描写' + i }, { floor: i });
        const r5 = render(st5, { budget: 300 });
        if (r5.text.length > 300) bad.push('超预算（' + r5.text.length + ' > 300）');
        if (!r5.stats.dropped) bad.push('裁剪未计数');
        if (r5.text.indexOf('因预算省略') < 0) bad.push('省略未如实交代（模型会以为看全了）');
        if (r5.stats.chars !== r5.text.length) bad.push('chars 读数与文本长度不一致');

        /* 6) 超长单行必须截断而不是整行消失 */
        const st6 = St.createState();
        St.upsert(st6, 'character', { name: '唠叨鬼', past: new Array(400).join('旧事') }, { floor: 1 });
        const r6 = render(st6, { budget: 900, rowMax: 60 });
        if (r6.text.indexOf('唠叨鬼') < 0) bad.push('超长行被整行丢弃');
        if (r6.text.indexOf('…') < 0) bad.push('超长行未截断');

        /* 7) 码点截断不劈代理对 */
        const emoji = '😀😀😀😀😀😀';
        const cut = clip(emoji, 4);
        if (cut.indexOf('\uFFFD') >= 0) bad.push('截断劈开了代理对（渲染成乱码）');

        /* 8) 类过滤生效 */
        const st8 = St.createState();
        St.upsert(st8, 'character', { name: '阿绣', appearance: '疤' }, { floor: 1 });
        St.upsert(st8, 'item', { name: '铜镜', function: '照人' }, { floor: 1 });
        const r8 = render(st8, { kinds: ['item'] });
        if (r8.text.indexOf('铜镜') < 0) bad.push('类过滤把该留的过滤掉了');
        if (r8.text.indexOf('阿绣') >= 0) bad.push('类过滤未生效');

        /* 9) 坏 state 不抛 */
        if (render(null, {}).text !== '') bad.push('坏 state 应返回空块');

        /* 10) 体量摘要 */
        if (censusLine(st).indexOf('人物1') < 0) bad.push('体量摘要未含人物计数');

        return { ok: bad.length === 0, bad: bad };
    }

    const api = {
        DEFAULT_BUDGET: DEFAULT_BUDGET, KIND_ORDER: KIND_ORDER,
        render: render, censusLine: censusLine, isEmpty: isEmpty,
        clip: clip, focusSet: focusSet, selfCheck: selfCheck
    };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    root.LonShaDossierInject = api;
})(typeof window !== 'undefined' ? window : globalThis);