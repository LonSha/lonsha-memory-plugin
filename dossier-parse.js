/* ========================================================
 * dossier-parse.js — 深度档案「LLM 产物 → 档案行」的收口层（dossier-v1）
 * --------------------------------------------------------
 * 【本文件唯一要回答的问题】
 *   「这一轮模型没给我某个字段」和「模型给的这一坨我没看懂」是**两件完全不同的事**，
 *   而它们在本仓历史里被混为一谈过：都落成「没有数据」，于是记忆越跑越少、且没人能察觉。
 *   故本层在返回读数里把两者**分开计数**：
 *     · `absent`    —— 载荷整个没出现（模型这轮没什么可填）。这不是错，不该告警。
 *     · `parseFail`—— 载荷出现了但形态不可读（不是对象 / 节不是数组也不是对象）。
 *                     这是**必须报出来**的：它意味着 prompt 与模型脱节，或流被截断。
 *     · `coerced`  —— 形态不标准但**可救**（字符串当名单、单对象当一行、非对象元素当名字）。
 *                     救回来了要记账，便于事后看「模型到底漂了多少」。
 *     · `rejected` —— 行本身不合法（缺身份列 / 未知类），由 dossier-store 判，逐条带 reason。
 *
 * 【为什么允许「救」而不一律拒绝】
 *   提取是**每楼一次**的在线过程：一次 parse 失败就等于这一楼的信息永久丢失，没有重放机会。
 *   所以宁可多救（字符串拆名单），但**救的动作必须留痕**，绝不允许悄悄降级。
 *   反过来，**不能救的**（缺身份列）坚决不收 —— 收进去就是一条查不到、也无法归并的孤儿行。
 *
 * 【形态】纯函数 + 零依赖 + IIFE 双导出；不读时钟、不读配置，楼层与主名归并函数由调用方传入。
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

    /**
     * 载荷里的节名 → 内部 kind。
     * 一张表只认几个别名，**不认泛化猜测**：多认一个别名就等于多一条「模型随便写个键也能进库」的路，
     * 而错归类（把势力塞进人物表）比漏收更难查。
     */
    const SECTIONS = Object.freeze({
        character: ['characters', 'people', 'persons'],
        location: ['locations', 'places', 'scenes_geo'],
        faction: ['factions', 'forces', 'organizations', 'orgs'],
        item: ['items', 'props', 'artifacts'],
        event: ['events', 'event_log'],
        chronicle: ['chronicles', 'chronicle', 'eras', 'periods']
    });

    const NAME_SPLIT = /[、,，;；\/|\n]+/;

    function isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
    function s(v) {
        if (v === null || v === undefined) return '';
        if (typeof v === 'string') return v.trim();
        if (typeof v === 'number' || typeof v === 'boolean') return String(v);
        return '';
    }

    /** 找出某个 kind 在载荷里实际命中的那个节名（可能一个都没有）。 */
    function sectionKeys(kind, payload) {
        const names = SECTIONS[kind] || [];
        const hit = [];
        for (let i = 0; i < names.length; i++) {
            const n = names[i];
            if (Object.prototype.hasOwnProperty.call(payload, n)) {
                const v = payload[n];
                /* 显式空数组 = 「我查过了，这轮没有」；显式 null/'' 同理。都不算 absent。 */
                hit.push(n);
                if (v === null || v === undefined || (Array.isArray(v) && v.length === 0) || (typeof v === 'string' && !v.trim())) {
                    return { names: hit, present: false };
                }
            }
        }
        return { names: hit, present: hit.length > 0 };
    }

    /**
     * 把一节救成「对象数组」。
     * @returns {{ok:boolean, list:Array, coerced:number, reason:string}}
     */
    function coerceSection(kind, raw) {
        const S = _schema();
        const idField = S ? S.idField(kind) : 'name';
        const out = [];
        let coerced = 0;
        if (raw === null || raw === undefined) return { ok: true, list: out, coerced: 0, reason: '' };
        if (typeof raw === 'string') {
            /* 形态：模型把名单写成一整串。拆开后每条只带身份列 —— 不许猜字段。 */
            const parts = raw.split(NAME_SPLIT);
            for (let i = 0; i < parts.length; i++) {
                const n = s(parts[i]);
                if (!n) continue;
                const row = {};
                row[idField] = n;
                out.push(row);
                coerced += 1;
            }
            return { ok: true, list: out, coerced: coerced, reason: 'string_section' };
        }
        if (isObj(raw)) {
            /* 形态：单行被写成了对象（没套数组）。 */
            return { ok: true, list: [raw], coerced: 1, reason: 'single_object' };
        }
        if (!Array.isArray(raw)) return { ok: false, list: out, coerced: 0, reason: 'section_not_readable:' + typeof raw };
        for (let i = 0; i < raw.length; i++) {
            const it = raw[i];
            if (isObj(it)) { out.push(it); continue; }
            const n = s(it);
            if (!n) { coerced += 1; continue; }        /* null / 数字 / 空串：丢掉但记账 */
            const row = {};
            row[idField] = n;
            out.push(row);
            coerced += 1;
        }
        return { ok: true, list: out, coerced: coerced, reason: coerced ? 'mixed_array' : '' };
    }

    /**
     * 把整份载荷解析成「每类若干行」，不做任何写库动作（可单独单测、可单独打日志）。
     * @returns {{ok, parseFail:number, rows:Object, notes:Array}}
     */
    function normalizePayload(payload) {
        const res = { ok: true, parseFail: 0, absent: 0, rows: {}, notes: [] };
        /* 六类 kind 名的唯一真源就是上面 SECTIONS 的键序（新增一类只改一处）；
         *   原先此处是手抄的六字符串字面量，v3283 点名它在 parse/store 两份逐字相同 ——
         *   这里改成从 SECTIONS 派生后，一份是真源、另一份（store 的 counts）也从 rows 派生，副本面自然消失。 */
        const kinds = Object.keys(SECTIONS);
        for (let i = 0; i < kinds.length; i++) res.rows[kinds[i]] = [];
        if (payload === null || payload === undefined) {
            res.absent = kinds.length;
            res.notes.push('no_dossier_payload');
            return res;
        }
        if (!isObj(payload)) {
            res.ok = false;
            res.parseFail = 1;
            res.notes.push('payload_not_object:' + (Array.isArray(payload) ? 'array' : typeof payload));
            return res;
        }
        for (let i = 0; i < kinds.length; i++) {
            const kind = kinds[i];
            const sec = sectionKeys(kind, payload);
            if (!sec.present) { res.absent += 1; continue; }
            let raw = null;
            for (let j = 0; j < sec.names.length; j++) {
                const v = payload[sec.names[j]];
                if (v !== null && v !== undefined && !(typeof v === 'string' && !v.trim())) { raw = v; break; }
            }
            const c = coerceSection(kind, raw);
            if (!c.ok) {
                res.ok = false;
                res.parseFail += 1;
                res.notes.push(kind + ':' + c.reason);
                continue;
            }
            if (c.coerced) res.notes.push(kind + ':coerced=' + c.coerced + (c.reason ? '(' + c.reason + ')' : ''));
            res.rows[kind] = c.list;
        }
        return res;
    }

    /**
     * 落库：逐类逐行 upsert 进 state，返回**可展示**的读数。
     * @param {object} state      dossier-store 的 state（会被就地修改）
     * @param {object} payload    LLM 产出的 dossier 节
     * @param {object} meta       {floor, canon(name)->主名, clear:[]}
     */
    function apply(state, payload, meta) {
        const St = _store();
        const m = isObj(meta) ? meta : {};
        const floor = Number.isFinite(m.floor) ? m.floor : 0;
        const canon = typeof m.canon === 'function' ? m.canon : function (x) { return x; };
        const out = {
            ok: true, absent: 0, parseFail: 0, coerced: 0,
            attempted: 0, applied: 0, created: 0, patched: 0, unchanged: 0, rejected: 0,
            cleared: 0, evicted: 0, droppedKeys: 0, renames: [], rejects: [], notes: []
        };
        if (!St) { out.ok = false; out.notes.push('store_missing'); return out; }
        if (!isObj(state) || !isObj(state.rows)) { out.ok = false; out.notes.push('bad_state'); return out; }

        const norm = normalizePayload(payload);
        out.absent = norm.absent;
        out.parseFail = norm.parseFail;
        out.notes = norm.notes.slice();
        if (!norm.ok) out.ok = false;

        /* 六类 kind 名的唯一真源就是上面 SECTIONS 的键序（新增一类只改一处）；
         *   原先此处是手抄的六字符串字面量，v3283 点名它在 parse/store 两份逐字相同 ——
         *   这里改成从 SECTIONS 派生后，一份是真源、另一份（store 的 counts）也从 rows 派生，副本面自然消失。 */
        const kinds = Object.keys(SECTIONS);
        for (let i = 0; i < kinds.length; i++) {
            const kind = kinds[i];
            const list = norm.rows[kind] || [];
            for (let j = 0; j < list.length; j++) {
                const row = list[j];
                /* 主名归并交给调用方（engine 侧有 resolveCharacterName），本层不越权改名。 */
                const idField = _schema() ? _schema().idField(kind) : 'name';
                const patched = {};
                for (const k of Object.keys(row)) patched[k] = row[k];
                if (kind === 'character') {
                    const raw = s(patched[idField]);
                    if (raw) {
                        const c = s(canon(raw));
                        if (c && c !== raw) { patched[idField] = c; out.renames.push(raw + '→' + c); }
                    }
                }
                out.attempted += 1;
                const r = St.upsert(state, kind, patched, { floor: floor, clear: Array.isArray(m.clear) ? m.clear : [] });
                if (!r.ok) {
                    out.rejected += 1;
                    out.rejects.push({ kind: kind, id: s(patched[idField]), reason: r.reason });
                    continue;
                }
                out.applied += 1;
                if (r.action === 'created') out.created += 1;
                else if (r.action === 'patched') out.patched += 1;
                else out.unchanged += 1;
                out.cleared += (r.clearedKeys || []).length;
                out.droppedKeys += (r.droppedKeys || []).length;
                if (r.evicted) out.evicted += 1;
            }
        }
        return out;
    }

    /** 只把「名字」补进档案（老载荷只有 characters: ['阿绣'] 时用），避免出现「图谱有人、档案无人」的错位。 */
    function seedNames(state, kind, names, meta) {
        const St = _store();
        const S = _schema();
        if (!St || !S) return { ok: false, seeded: 0 };
        const idField = S.idField(kind);
        const list = Array.isArray(names) ? names : [];
        let seeded = 0;
        for (let i = 0; i < list.length; i++) {
            const n = s(list[i]);
            if (!n) continue;
            const row = {};
            row[idField] = n;
            const r = St.upsert(state, kind, row, meta);
            if (r.ok && r.action === 'created') seeded += 1;
        }
        return { ok: true, seeded: seeded };
    }

    /** 一行 prompt 用的读数摘要（日志/面板共用，避免各处自己拼字符串拼出不同口径）。 */
    function summaryLine(r) {
        if (!isObj(r)) return '';
        const bits = [];
        if (r.applied) bits.push('入档 ' + r.applied);
        if (r.created) bits.push('新增 ' + r.created);
        if (r.patched) bits.push('补写 ' + r.patched);
        if (r.rejected) bits.push('拒收 ' + r.rejected);
        if (r.cleared) bits.push('清空 ' + r.cleared);
        if (r.droppedKeys) bits.push('丢弃未知列 ' + r.droppedKeys);
        if (r.evicted) bits.push('挤出旧档 ' + r.evicted);
        if (r.parseFail) bits.push('解析失败 ' + r.parseFail);
        if (r.coerced) bits.push('形态纠正 ' + r.coerced);
        return bits.join(' / ');
    }

    function selfCheck() {
        const bad = [];
        const St = _store();
        const S = _schema();
        if (!St) return { ok: false, bad: ['store 未加载'] };
        if (!S) return { ok: false, bad: ['schema 未加载'] };

        /* 1) 整个载荷缺失：不是错误 */
        const n0 = normalizePayload(undefined);
        if (!n0.ok || n0.parseFail !== 0) bad.push('缺载荷被误判为解析失败');
        if (n0.absent !== 6) bad.push('缺载荷应记 6 类 absent，得 ' + n0.absent);

        /* 2) 载荷出现但不是对象：必须报 */
        const n1 = normalizePayload('character: 阿绣');
        if (n1.ok || n1.parseFail !== 1) bad.push('不可读载荷未被报为解析失败');

        /* 3) 标准形态：直接过 */
        const n2 = normalizePayload({ characters: [{ name: '阿绣', appearance: '左眉有疤' }], locations: [{ name: '药庐', type: '室内' }] });
        if (n2.rows.character.length !== 1 || n2.rows.location.length !== 1) bad.push('标准形态未解析出一行');
        if (n2.absent !== 4) bad.push('标准形态 absent 应为 4，得 ' + n2.absent);

        /* 4) 形态漂移但可救：字符串名单 / 单对象 / 混合数组 */
        const n3 = normalizePayload({ characters: '阿绣、阿七', factions: { name: '药王谷', kind: '门派' }, items: ['铜镜', null, { name: '药杵' }] });
        if (n3.rows.character.length !== 2) bad.push('字符串名单未拆成 2 行，得 ' + n3.rows.character.length);
        if (n3.rows.faction.length !== 1) bad.push('单对象未当成 1 行');
        if (n3.rows.item.length !== 2) bad.push('混合数组应救回 2 行（null 丢弃），得 ' + n3.rows.item.length);
        if (!/coerced/.test(n3.notes.join('|'))) bad.push('形态纠正未留痕（不能悄悄降级）');
        if (n3.parseFail !== 0) bad.push('可救的形态不该记为解析失败');

        /* 5) 落库：空串不覆盖 + 逐类分流 */
        const st = St.createState();
        const a1 = apply(st, { characters: [{ name: '阿绣', appearance: '左眉有疤' }] }, { floor: 10 });
        if (!a1.ok || a1.created !== 1) bad.push('首轮未新增 1 行（created=' + a1.created + '）');
        const a2 = apply(st, { characters: [{ name: '阿绣', identity: '药师' }] }, { floor: 40 });
        if (a2.patched !== 1) bad.push('次轮应为补写，得 ' + a2.patched + '/' + a2.unchanged);
        const row = St.get(st, 'character', '阿绣');
        if (s(row.fields.appearance) !== '左眉有疤') bad.push('第二轮把未提及的列抹掉了（记忆越记越少）');
        if (s(row.fields.identity) !== '药师') bad.push('第二轮的新列未落库');

        /* 6) 主名归并钩子：canon 改名要留痕，且不能变成两行 */
        const st2 = St.createState();
        apply(st2, { characters: [{ name: '绣娘', appearance: '手上有茧' }] }, { floor: 1, canon: function (x) { return x === '绣娘' ? '阿绣' : x; } });
        if (St.count(st2, 'character') !== 1) bad.push('canon 改名后应仍为 1 行');
        if (!St.get(st2, 'character', '阿绣')) bad.push('canon 未按主名落库');
        if (!apply(st2, {}, {}).renames) bad.push('renames 读数缺失');

        /* 7) 拒收要逐条带 reason：这不是「没提到」 */
        const st3 = St.createState();
        const a3 = apply(st3, { characters: [{ appearance: '不写名字' }] }, { floor: 1 });
        if (a3.rejected !== 1) bad.push('缺身份列应被拒，得 ' + a3.rejected);
        if (!a3.rejects.length || !a3.rejects[0].reason) bad.push('拒收未带 reason（不可诊断）');
        if (s(summaryLine(a3)).indexOf('拒收') < 0) bad.push('摘要未体现拒收');

        /* 8) 名字补种：老载荷只有名单时也要有档案行 */
        const st4 = St.createState();
        seedNames(st4, 'character', ['阿绣', '', '阿七'], { floor: 1 });
        if (St.count(st4, 'character') !== 2) bad.push('补种应只建 2 行（空串跳过），得 ' + St.count(st4, 'character'));

        /* 9) 坏 state 不抛 */
        const a5 = apply(null, { characters: [{ name: 'x' }] }, {});
        if (a5.ok) bad.push('坏 state 应返回 ok:false');

        return { ok: bad.length === 0, bad: bad };
    }

    const api = {
        SECTIONS: SECTIONS,
        normalizePayload: normalizePayload, apply: apply, seedNames: seedNames,
        summaryLine: summaryLine, coerceSection: coerceSection, selfCheck: selfCheck
    };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    root.LonShaDossierParse = api;
})(typeof window !== 'undefined' ? window : globalThis);
