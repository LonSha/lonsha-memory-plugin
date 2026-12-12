/* ============================================================
 * player-page-kit.js — [L27-O18] 统一骨架：卡片 / 表格 / 空态 / 错误态 / 加载态 / 确认弹层
 * ------------------------------------------------------------
 * 为什么先立骨架（计划 O18 原文）：O1~O17 十七个新页面若各写一套卡片与空态，
 *   三页抽出来就有三种形状，玩家每换一页都要重学一次；而骨架必须**最后定型**，
 *   故本模块只提供「形状」不提供「内容」——内容由各页的 spec 声明。
 *
 * * 四态必须不同形（本仓纪律，v3282/v3492 一路治下来的）：
 *     ok      有数据
 *     empty   接了、真没有（「这条路本来就没捞到」，不是坏了）
 *     absent  前提不在（模块没进装载面 / 宿主没给这个能力）——**不许冒充 empty**
 *     error   接了但取值抛错（异常文本必须原样带出，不吞）
 *   四态各有独立文案模板，渲染出来的标题不同字，判据按字面比对。
 *
 * * 所有 DOM 都走类名（.lsu-page*），JS 里零内联样式、零硬编码颜色；
 *   颜色只在 css/lonsha-ui-kit-ext.css 里用 --ls-* token 写一次。
 * ============================================================ */
(function (root, factory) {
    const api = factory(root);
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (typeof window !== 'undefined') window.LonShaPlayerPageKit = api;
    if (typeof globalThis !== 'undefined') globalThis.LonShaPlayerPageKit = api;
})(typeof window !== 'undefined' ? window : globalThis, function (root) {
    'use strict';

    const VERSION = '1.0.0';

    /* 四态：键是判据与页面共用的唯一真源（改这里就是改全仓页面口径）。 */
    const FACE = Object.freeze({
        ok: 'ok',
        empty: 'empty',
        absent: 'absent',
        error: 'error'
    });

    /* 四态的标题文案：**四句必须互不相同**，否则「关掉了」与「没捞到」又会同形。 */
    const FACE_TITLE = Object.freeze({
        ok: '读数',
        empty: '这里现在是空的',
        absent: '这块能力不在装载面',
        error: '取值出错了（不是没有数据）'
    });

    const FACE_HINT = Object.freeze({
        ok: '',
        empty: '面板是好的：真的一条都没有。',
        absent: '模块没进装载面或宿主没给这个能力 —— 与「空了」不是一回事。',
        error: '取值过程抛了错，原文见下；不是「没有数据」。'
    });

    function asText(v) { if (v === null || v === undefined) { return ''; } return String(v); }
    /* [L27] 取兜底值：null/undefined 才算缺（0 / '' / false 都是真值）。
     *   放在骨架里，是因为批次 A/B 十一个页面都要它；各页各写一份就成了「同体不同名的别名副本」
     *   （v3282-B1 专治这个形态）。 */
    function pick(v, d) { if (v === null || v === undefined) { return d; } return v; }
    function asList(v) { if (!Array.isArray(v)) { return []; } return v; }
    function isObj(v) { if (!v) { return false; } if (typeof v !== 'object') { return false; } if (Array.isArray(v)) { return false; } return true; }

    /** 认不出的 face 一律归 error（不许默认成 ok：那会把「判不了」画成「有数据」）。 */
    function faceOf(v) {
        const f = asText(v);
        return Object.prototype.hasOwnProperty.call(FACE, f) ? f : FACE.error;
    }

    /** 五类板块的形状校验：缺字段的板块直接判 error，不静默画半块。 */
    /* [L30-CA1 修] 补 'note'：一段人话（不是列表、不是表格）本来就是页面最常见的板块，
     *   而 CA1 断点续读页与既有 causal-chain / ui-settings-panel 都写了 kind:'note'。
     *   骨架不认它 ⇒ judgeModel 报「kind 认不出」⇒ registry.model() 把**整页**判 error，
     *   而渲染器走 else 分支读 items（note 用的是 text）⇒ 屏幕上显示「（空）」。
     *   两处症状同一个缺口：类型表是唯一真源，漏一类就等于让那一类页面全灭。 */
    const SECTION_KINDS = Object.freeze(['kpi', 'table', 'timeline', 'cards', 'list', 'form', 'note']);

    function judgeSection(sec, i) {
        const s = isObj(sec) ? sec : {};
        const problems = [];
        if (SECTION_KINDS.indexOf(asText(s.kind)) < 0) problems.push('板块#' + i + ' kind 认不出：' + asText(s.kind));
        if (!asText(s.title)) problems.push('板块#' + i + '缺 title');
        if (s.kind === 'table' && !asList(s.rows).length && !asText(s.emptyText)) {
            problems.push('板块#' + i + '（table）没有行时必须给 emptyText —— 空表与「没加载」不同形');
        }
        /* note 的正文在 text 里（不是 items）：漏校验就会画出空板块而不报错。 */
        if (s.kind === 'note' && !asText(s.text) && !asList(s.items).length) {
            problems.push('板块#' + i + '（note）既没有 text 也没有 items —— 空板块与「真没有内容」不同形');
        }
        return problems;
    }

    /** 整页模型：{ face, title, kpis, sections, notes } —— 判据与渲染共用这一份形状。 */
    function judgeModel(model) {
        const m = isObj(model) ? model : {};
        const problems = [];
        if (!asText(m.title)) problems.push('缺 title');
        const face = faceOf(m.face);
        if (face === FACE.ok) {
            if (!asList(m.kpis).length && !asList(m.sections).length) {
                problems.push('ok 太瘦：既没有 kpi 也没有板块 —— ok 必须真有东西可看');
            }
        }
        if (face !== FACE.ok && !asText(m[face + 'Text'] || m.text)) {
            problems.push(face + ' 必须带一句人话（' + face + 'Text 或 text）');
        }
        asList(m.sections).forEach((s, i) => { problems.push.apply(problems, judgeSection(s, i)); });
        return problems;
    }

    /** 把 §模型 变成可读文本（判据与「导出成一段话」的页面共用；不依赖 DOM）。 */
    function toText(model) {
        const m = isObj(model) ? model : {};
        const face = faceOf(m.face);
        const lines = ['【' + asText(m.title) + '】' + FACE_TITLE[face]];
        ASIDE: {
            if (face !== FACE.ok) { lines.push(asText(m[face + 'Text'] || m.text) || FACE_HINT[face]); break ASIDE; }
            asList(m.kpis).forEach((k) => { lines.push('· ' + asText(k.label) + '：' + asText(k.value) + (k.hint ? '（' + asText(k.hint) + '）' : '')); });
            asList(m.sections).forEach((s) => {
                lines.push('[' + asText(s.title) + ']');
                if (s.kind === 'table') {
                    const cols = asList(s.columns);
                    const rows = asList(s.rows);
                    if (!rows.length) { lines.push('  ' + asText(s.emptyText)); return; }
                    rows.forEach((r) => {
                        const cells = cols.length ? cols.map((c) => asText(r[asText(c.key)])) : asList(r);
                        lines.push('  ' + cells.join(' / '));
                    });
                    return;
                }
                /* note：正文一行（与渲染器同源，导出文本里也要看得见那段人话）。 */
                if (s.kind === 'note') {
                    const t = asText(s.text);
                    if (t) lines.push('  ' + t);
                    asList(s.items).forEach((it) => { lines.push('  ' + asText(isObj(it) ? (it.text || it.label) : it)); });
                    return;
                }
                asList(s.items).forEach((it) => { lines.push('  · ' + asText(isObj(it) ? (it.text || it.label) : it)); });
            });
        }
        asList(m.notes).forEach((n) => { lines.push('注：' + asText(n)); });
        return lines.join('\n');
    }

    /* ---------- DOM 渲染（只有真 DOM 才走这段；测试可在 Node 里直接测 toText） ---------- */
    function h(doc, tag, cls, text) {
        const el = doc.createElement(tag);
        if (cls) el.className = cls;
        if (text !== undefined && text !== null) el.textContent = String(text);
        return el;
    }

    function renderSection(doc, sec) {
        const box = h(doc, 'div', 'lsu-page-sec');
        box.appendChild(h(doc, 'div', 'lsu-page-st', asText(sec.title)));
        const kind = asText(sec.kind);
        if (kind === 'kpi') {
            const row = h(doc, 'div', 'lsu-page-kpis');
            asList(sec.items).forEach((k) => {
                const cell = h(doc, 'div', 'lsu-page-kpi');
                cell.appendChild(h(doc, 'div', 'lsu-page-kv', asText(isObj(k) ? k.value : k)));
                cell.appendChild(h(doc, 'div', 'lsu-page-kl', asText(isObj(k) ? k.label : '')));
                row.appendChild(cell);
            });
            box.appendChild(row);
            return box;
        }
        if (kind === 'table') {
            const cols = asList(sec.columns);
            const rows = asList(sec.rows);
            if (!rows.length) {
                box.appendChild(h(doc, 'div', 'lsu-page-empty', asText(sec.emptyText) || '（空表）'));
                return box;
            }
            const table = h(doc, 'table', 'lsu-page-table');
            if (table.setAttribute) {
                table.setAttribute('aria-label', asText(sec.title));
                table.setAttribute('aria-rowcount', String(rows.length + (cols.length ? 1 : 0)));
            }
            if (cols.length) {
                const thead = h(doc, 'thead');
                const tr = h(doc, 'tr');
                cols.forEach((c) => tr.appendChild(h(doc, 'th', null, asText(c.label || c.key))));
                thead.appendChild(tr);
                table.appendChild(thead);
            }
            const tbody = h(doc, 'tbody');
            rows.forEach((r) => {
                const tr = h(doc, 'tr');
                if (cols.length) cols.forEach((c) => {
                    const cell = h(doc, 'td', null, asText(r[asText(c.key)]));
                    if (cell.setAttribute) cell.setAttribute('data-column', asText(c.label || c.key));
                    tr.appendChild(cell);
                });
                else asList(r).forEach((v) => tr.appendChild(h(doc, 'td', null, asText(v))));
                tbody.appendChild(tr);
            });
            table.appendChild(tbody);
            box.appendChild(table);
            return box;
        }
        /* note：一段人话。用独立 class（与 notes 同族），不借用 list 的样式假扮成一条条。 */
        if (kind === 'note') {
            asList(asText(sec.text) ? [asText(sec.text)] : []).concat(asList(sec.items)).forEach((t) => {
                box.appendChild(h(doc, 'div', 'lsu-page-note', asText(isObj(t) ? (t.text || t.label) : t)));
            });
            if (!asText(sec.text) && !asList(sec.items).length) {
                box.appendChild(h(doc, 'div', 'lsu-page-empty', asText(sec.emptyText) || '（空）'));
            }
            return box;
        }
        const list = h(doc, 'div', 'lsu-page-list');
        asList(sec.items).forEach((it) => {
            const line = h(doc, 'div', 'lsu-page-item', asText(isObj(it) ? (it.text || it.label) : it));
            if (isObj(it) && it.hint) line.appendChild(h(doc, 'span', 'lsu-page-ih', asText(it.hint)));
            list.appendChild(line);
        });
        if (!asList(sec.items).length) list.appendChild(h(doc, 'div', 'lsu-page-empty', asText(sec.emptyText) || '（空）'));
        box.appendChild(list);
        return box;
    }

    function renderInto(doc, host, model, language) {
        const m = isObj(model) ? model : { face: 'error', title: '页面', text: '模型不是对象' };
        const face = faceOf(m.face);
        host.textContent = '';
        const head = h(doc, 'div', 'lsu-page-head');
        head.appendChild(h(doc, 'b', 'lsu-page-title', asText(m.title)));
        head.appendChild(h(doc, 'span', 'lsu-page-face is-' + face, language ? language.t(face) : FACE_TITLE[face]));
        host.appendChild(head);
        if (face !== FACE.ok) {
            host.appendChild(h(doc, 'div', 'lsu-page-note is-' + face, asText(m[face + 'Text'] || m.text) || FACE_HINT[face]));
            asList(m.notes).forEach((n) => host.appendChild(h(doc, 'div', 'lsu-page-note', asText(n))));
            return host;
        }
        if (asList(m.kpis).length) {
            const row = h(doc, 'div', 'lsu-page-kpis');
            asList(m.kpis).forEach((k) => {
                const cell = h(doc, 'div', 'lsu-page-kpi');
                cell.appendChild(h(doc, 'div', 'lsu-page-kv', asText(k.value)));
                cell.appendChild(h(doc, 'div', 'lsu-page-kl', asText(k.label)));
                row.appendChild(cell);
            });
            host.appendChild(row);
        }
        asList(m.sections).forEach((s) => host.appendChild(renderSection(doc, s)));
        asList(m.notes).forEach((n) => host.appendChild(h(doc, 'div', 'lsu-page-note', asText(n))));
        return host;
    }

    /** 确认弹层：改配置 / 改台账类动作一律过它（不弹窗打断，就地一段确认文字 + 两个按钮）。 */
    function confirmInto(doc, host, opts, onYes, onNo) {
        const o = isObj(opts) ? opts : {};
        const box = h(doc, 'div', 'lsu-page-confirm');
        box.appendChild(h(doc, 'div', 'lsu-page-ct', asText(o.title) || '确认'));
        box.appendChild(h(doc, 'div', 'lsu-page-cb', asText(o.body)));
        const row = h(doc, 'div', 'lsu-page-crow');
        const yes = h(doc, 'span', 'lsu-btn is-primary', asText(o.yes) || '确认');
        const no = h(doc, 'span', 'lsu-btn', asText(o.no) || '取消');
        yes.addEventListener('click', () => { if (typeof onYes === 'function') onYes(); });
        no.addEventListener('click', () => { if (typeof onNo === 'function') onNo(); });
        row.appendChild(yes);
        row.appendChild(no);
        box.appendChild(row);
        host.appendChild(box);
        return box;
    }


    /* ---------- 页面构造器（各页只声明内容，形状由这里统一） ---------- */
    /** page({title, kpis, sections, notes}) -> ok 模型；空则由调用方判。 */
    function page(o) {
        const s = isObj(o) ? o : {};
        return {
            face: FACE.ok,
            title: asText(s.title),
            kpis: asList(s.kpis),
            sections: asList(s.sections),
            notes: asList(s.notes),
            /* [L27-X] 页面可自报**可操作动作**（写入口已接线的那几页才有）：
             *   入口照着画，骨架不解释语义。没声明就是空表 —— 「只读页」与「忘了接」在这里同形，
             *   但页面若忘了接，判据会盯住（X8-P9 要求有写入口的页必须自报）。 */
            actions: asList(s.actions)
        };
    }
    /** blank(face, title, text, notes) -> empty / absent / error 三态模型（三个必须分开调）。 */
    function blank(face, title, text, notes) {
        const f = faceOf(face);
        const out = { face: f === FACE.ok ? FACE.error : f, title: asText(title), notes: asList(notes) };
        out[f + 'Text'] = asText(text);
        out.text = asText(text);
        return out;
    }
    /** safe(fn, fallbackFace)：取值抛错一律转 error 面，原文原样带出（不吞异常）。 */
    function safe(fn, opts) {
        const o = isObj(opts) ? opts : {};
        try { return fn(); }
        catch (e) { return blank(FACE.error, asText(o.title) || '页面', '取值抛错：' + asText((e && e.message) || e)); }
    }

    const api = {
        VERSION: VERSION,
        FACE: FACE,
        FACE_TITLE: FACE_TITLE,
        FACE_HINT: FACE_HINT,
        SECTION_KINDS: SECTION_KINDS,
        page: page,
        blank: blank,
        safe: safe,
        faceOf: faceOf,
        asText: asText,
        asList: asList,
        pick: pick,
        judgeModel: judgeModel,
        toText: toText,
        renderInto: renderInto,
        confirmInto: confirmInto
    };
    return api;
});
