/* ============================================================
 * prompt-budget-plan-page.js — [L30-FA15] 提示词预算编排（Q63）
 * ------------------------------------------------------------
 * 【这一页做什么】给定一批「段」（各段要多少 / 底线 / 顶线）与一个预算总额，
 *   把预算分到每一段：分到多少、被削多少、占比多少；预算不够时给出削的顺序，
 *   底线本身超标时只报缺口与要谁让。
 *
 * 【四道闸】
 *   (1) **不读时钟、不算随机**：同一批段两次算账逐字相同。
 *   (2) **余量不写成「正好用完」**：fits 面的余量是读数，不是零。
 *   (3) **底线不削**：底线先给足，剩下的才按可削余量等比分；底线超标 = 配额
 *       根本不够（infeasible），此时不发明分配，只报缺口。
 *   (4) **回执只写账**：face / 计数 / 预算 / 被削段 id（截到 40），不抄正文。
 *
 * 【确定性】不读系统时钟、不用随机数、不用正则；不写任何记忆（applied 恒 false）。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaPromptBudgetPlanPage = factory();
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    var VERSION = '1.0.0-l30fa15';
    var PAGE_ID = 'Q63';
    var PREVIEW_CHARS = 1200;
    var RECEIPT_ID_CAP = 40;

    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v === null || v === undefined ? '' : String(v); }
    function numOf(v) { var n = Number(v); return isFinite(n) ? n : 0; }
    function fmt(v) { return v === null || v === undefined ? '未给' : String(v); }
    function clip(s, n) {
        var t = textOf(s);
        if (t.length <= n) return t;
        return t.slice(0, n) + '…（预览截断，导出拿全文）';
    }

    function kernelOf() {
        try {
            if (typeof globalThis !== 'undefined' && globalThis.LonShaPromptBudgetPlan) return globalThis.LonShaPromptBudgetPlan;
            if (typeof window !== 'undefined' && window.LonShaPromptBudgetPlan) return window.LonShaPromptBudgetPlan;
        } catch (e) { /* 缺席 */ }
        return null;
    }
    function storeOf() {
        try {
            if (typeof globalThis !== 'undefined' && globalThis.LonShaPlayerFacesStore) return globalThis.LonShaPlayerFacesStore;
            if (typeof window !== 'undefined' && window.LonShaPlayerFacesStore) return window.LonShaPlayerFacesStore;
        } catch (e) { /* 同上 */ }
        return null;
    }

    function curOf(env) { var e = objOf(env) || {}; return objOf(e.current) || {}; }

    function sectionsOf(env) {
        var e = objOf(env) || {};
        if (Array.isArray(e.sections)) return e.sections;
        var c = curOf(e);
        if (Array.isArray(c.sections)) return c.sections;
        if (Array.isArray(c.segments)) return c.segments;
        return undefined;
    }
    function fieldOf(env, name) {
        var e = objOf(env) || {};
        if (e[name] !== undefined) return e[name];
        var c = curOf(e);
        if (c[name] !== undefined) return c[name];
        return undefined;
    }

    function lastReceiptOf(env) {
        var e = objOf(env) || {};
        var r = objOf(e.lastReceipt);
        if (r) return r;
        var S = storeOf();
        if (!S || !e.plugin) return null;
        try {
            var page = S.read(e.plugin, PAGE_ID);
            if (page && typeof page.then === 'function') return null;
            return objOf(page) ? objOf(page.receipt) : null;
        } catch (err) { return null; }
    }

    function buildView(env) {
        var K = kernelOf();
        var e = objOf(env) || {};
        var sections = sectionsOf(e);
        var view = {
            kernel: !!K, sections: sections,
            budget: fieldOf(e, 'budget'), unit: fieldOf(e, 'unit'),
            result: null, check: null, exportMd: '', face: '', text: '',
            receipt: lastReceiptOf(e),
            touched: { sections: Array.isArray(sections) }
        };
        if (!K) {
            view.face = 'kernel-absent';
            view.text = '读不到 prompt-budget-plan.js，本页算不了分配——不是「全都放得下」';
            return view;
        }
        var r = K.plan({ sections: sections, budget: view.budget, unit: view.unit });
        view.result = r;
        view.face = r.face;
        view.text = textOf(r.why);
        if (view.touched.sections) {
            view.check = K.verify(r, sections, view.budget);
            view.exportMd = K.exportText(r, { format: 'md' });
        }
        return view;
    }

    function statusSection(v) {
        var r = objOf(v.result) || {};
        return {
            text: textOf(v.text),
            rows: [
                { key: '预算', value: r.budget === null ? '没给' : (fmt(r.budget) + ' ' + textOf(r.unit || 'unit')) },
                { key: '段数', value: v.touched.sections ? String(listOf(v.sections).length) : '没给' },
                { key: '上限内参与分配', value: fmt(numOf(r.counts ? r.counts.kept : 0)) + (numOf(r.dropped) ? ('（另有 ' + r.dropped + ' 段被上限截掉）') : '') },
                { key: '各段要', value: fmt(numOf(r.counts ? r.counts.requested : 0)) },
                { key: '底线合计', value: fmt(numOf(r.counts ? r.counts.floors : 0)) },
                { key: '顶线截掉', value: fmt(numOf(r.counts ? r.counts.overCap : 0)) }
            ]
        };
    }

    function kpiSection(v) {
        var r = objOf(v.result) || {};
        var c = objOf(r.counts) || {};
        return {
            text: '分出去 ' + fmt(numOf(c.allotted)) + '，被削 ' + fmt(numOf(c.trimmed)) +
                '，余量 ' + fmt(numOf(c.slack)) + '（余量是读数，不是「正好用完」）',
            rows: [
                { key: '分出去', value: fmt(numOf(c.allotted)) },
                { key: '被削', value: fmt(numOf(c.trimmed)) },
                { key: '余量', value: fmt(numOf(c.slack)) },
                { key: '被削的段数', value: fmt(numOf(c.trimmedSections)) }
            ]
        };
    }

    function tableSection(v) {
        var r = objOf(v.result) || {};
        var rows = listOf(r.sections).map(function (x) {
            return {
                title: textOf(x.title), id: textOf(x.id),
                want: fmt(numOf(x.want)), floor: fmt(numOf(x.floor)), cap: fmt(numOf(x.cap)),
                allotted: fmt(numOf(x.allotted)), trimmed: fmt(numOf(x.trimmed)),
                share: fmt(numOf(x.share))
            };
        });
        var text = rows.length
            ? ('每段一行：要多少 / 底线 / 顶线 / 分到多少 / 削掉多少 / 占预算多少')
            : '没有可分配的段（这不等于「预算正好用完」）';
        return { text: text, rows: rows };
    }

    function orderSection(v) {
        var r = objOf(v.result) || {};
        var rows = listOf(r.order).map(function (x, i) {
            return { rank: String(i + 1), title: textOf(x.title), trimmed: fmt(numOf(x.trimmed)) };
        });
        var text = rows.length
            ? ('削得多的在前；共 ' + fmt(numOf(r.counts ? r.counts.trimmedSections : 0)) + ' 段被削' +
               (r.orderTruncated ? '（下面只列前 ' + rows.length + ' 段）' : ''))
            : '没有一段被削（这不等于「预算很紧」）';
        return { text: text, rows: rows };
    }

    function gapSection(v) {
        var r = objOf(v.result) || {};
        var inf = objOf(r.infeasible);
        if (!inf) {
            return {
                text: v.face === 'infeasible' ? '配额不够，但没有算缺口（读数缺）' : '底线合计没有超过预算：不需要谁让',
                rows: []
            };
        }
        var rows = listOf(inf.floors).map(function (x) {
            return { id: textOf(x.id), floor: fmt(numOf(x.floor)) };
        });
        if (numOf(inf.more)) rows.push({ id: '…另有 ' + inf.more + ' 段', floor: '未列' });
        return {
            text: '底线合计比预算多 ' + fmt(numOf(inf.deficit)) + '：这不是「削一削就好」，是配额根本不够——下面的段按底线从大到小排，谁让是人的决定，本页不替人决定',
            rows: rows
        };
    }

    function verifySection(v) {
        var chk = objOf(v.check);
        if (!chk) return { text: '没有可自证的读数', ok: null, mode: '', rows: [] };
        var modeText = chk.mode === 'recomputed'
            ? '拿了原始各段重算再逐段对'
            : (chk.mode === 'internal' ? '只验了账平（没给原始各段，**验不了内容**）' : '没跑自证');
        var text = chk.ok
            ? ('自证通过：' + modeText + '，覆盖 ' + fmt(chk.checked) + ' 项')
            : ('自证不过（' + modeText + '）：' + listOf(chk.problems).join('；'));
        return {
            text: text, ok: chk.ok === true, mode: textOf(chk.mode),
            rows: listOf(chk.problems).map(function (p, i) { return { key: 'p' + (i + 1), why: textOf(p) }; })
        };
    }

    function exportSection(v) {
        var md = textOf(v.exportMd);
        if (!md) return { text: '还没算出分配，没有可导出的读数', preview: '' };
        return {
            text: 'md 导出预览（前 ' + PREVIEW_CHARS + ' 字；tsv 走导出动作拿全文）',
            preview: clip(md, PREVIEW_CHARS)
        };
    }

    function receiptSection(v) {
        var rc = objOf(v.receipt);
        if (!rc) return { text: '还没落过盘：下面是预演，不是写过的结果', rows: [] };
        return {
            text: '已落盘一份预算回执（只含状态 / 计数 / 预算 / 被削段 id，不含提示词正文）',
            rows: [
                { key: '状态', value: fmt(rc.face) },
                { key: '预算', value: fmt(rc.budget) },
                { key: '段数', value: fmt(rc.sections) },
                { key: '分出去', value: fmt(rc.allotted) },
                { key: '被削', value: fmt(rc.trimmed) },
                { key: '余量', value: fmt(rc.slack) },
                { key: '被削段 id', value: listOf(rc.ids).length ? listOf(rc.ids).join('、') : '（无）' }
            ]
        };
    }

    function receiptOf(v) {
        var r = objOf(v.result) || {};
        var c = objOf(r.counts) || {};
        var ids = listOf(r.order).map(function (x) { return textOf(x.id); }).slice(0, RECEIPT_ID_CAP);
        return {
            face: textOf(v.face),
            budget: textOf(r.budget), unit: textOf(r.unit),
            sections: textOf(numOf(c.sections)), kept: textOf(numOf(c.kept)),
            allotted: textOf(numOf(c.allotted)), trimmed: textOf(numOf(c.trimmed)),
            slack: textOf(numOf(c.slack)),
            ids: ids,
            idsTruncated: numOf(c.trimmedSections) > ids.length
        };
    }

    function persistResult(plugin, receipt) {
        var S = storeOf();
        if (!S || !plugin) return Promise.resolve({ ok: false, persisted: false, reason: 'store-absent' });
        var w = null;
        try { w = S.write(plugin, PAGE_ID, { receipt: receipt }); }
        catch (err) { return Promise.resolve({ ok: false, persisted: false, reason: 'store-threw:' + textOf(err && err.message) }); }
        return Promise.resolve(w).then(function (r0) {
            return { ok: !!(r0 && r0.ok), persisted: !!(r0 && r0.persisted), reason: textOf(r0 && r0.reason) || 'stored' };
        }, function (err) {
            return { ok: false, persisted: false, reason: 'store-rejected:' + textOf(err && err.message) };
        });
    }

    function envOf(plugin, value) {
        var o = objOf(value) || {};
        return {
            plugin: plugin, sections: o.sections, budget: o.budget, unit: o.unit,
            current: o.current, lastReceipt: o.lastReceipt
        };
    }

    function actPlan(env) {
        var v = buildView(env);
        var r = objOf(v.result) || {};
        var c = objOf(r.counts) || {};
        var chk = objOf(v.check) || {};
        return {
            ok: v.face !== 'kernel-absent', persisted: false, reason: v.face, face: v.face,
            budget: numOf(r.budget), sections: numOf(c.sections), kept: numOf(c.kept),
            allotted: numOf(c.allotted), trimmed: numOf(c.trimmed), slack: numOf(c.slack),
            trimmedSections: numOf(c.trimmedSections),
            verified: chk.ok === true, mode: textOf(chk.mode),
            text: textOf(v.text)
        };
    }

    function actExport(env, format) {
        var K = kernelOf();
        var v = buildView(env);
        var r = objOf(v.result);
        if (!K || !r) return Promise.resolve({ ok: false, persisted: false, reason: textOf(v.face) || 'kernel-absent', format: format });
        var t = K.exportText(r, { format: format });
        return Promise.resolve({
            ok: true, persisted: false, reason: 'exported', format: format,
            chars: t.length, text: t, face: v.face
        });
    }

    function actSaveReceipt(env) {
        var v = buildView(env);
        var rc = receiptOf(v);
        return persistResult(env.plugin, rc).then(function (w) {
            return { ok: !!(w && w.ok), persisted: !!(w && w.persisted), reason: textOf(w && w.reason), receipt: rc, face: v.face };
        });
    }

    var PAGES = {
        Q63: {
            id: PAGE_ID,
            title: '提示词预算编排',
            plan: 'L30-FA15',
            engine: { global: 'LonShaPromptBudgetPlan', part: 'plan', file: 'prompt-budget-plan.js' },
            read: function (env) {
                var kit = env.kit;
                var v = buildView(envOf(env.plugin, {
                    sections: env.sections, budget: env.budget, unit: env.unit,
                    current: env.current, lastReceipt: env.lastReceipt
                }));
                if (v.face === 'kernel-absent') {
                    return kit.blank('absent', this.title, textOf(v.text), [
                        '这一页只算分配：不改写任何记忆（applied 恒 false），也不自己读时钟。'
                    ]);
                }
                var s0 = statusSection(v);
                var s1 = kpiSection(v);
                var s2 = tableSection(v);
                var s3 = orderSection(v);
                var s4 = gapSection(v);
                var s5 = verifySection(v);
                var s6 = exportSection(v);
                var s7 = receiptSection(v);

                if (v.face === 'absent' || v.face === 'broken' || v.face === 'empty') {
                    return kit.page({
                        title: this.title,
                        kpis: [
                            { label: '状态', value: textOf(v.face) },
                            { label: '段数', value: v.touched.sections ? String(listOf(v.sections).length) : '没给' },
                            { label: '预算', value: fmt(numOf(v.budget)) }
                        ],
                        sections: [
                            { kind: 'note', title: '算不了', text: textOf(v.text) },
                            {
                                kind: 'table', title: '这批与预算',
                                columns: [{ key: 'key', label: '项' }, { key: 'value', label: '值' }],
                                rows: s0.rows, emptyText: '（无）'
                            },
                            {
                                kind: 'note', title: '为什么缺这些就不算',
                                text: '没有段、没有预算（或不是正数）、段没有名字 / 名字重复、某段的「要多少」不是非负数字、顶线低于它自己的底线——这些都说明尺子没对齐，此时分出来的数是编的。'
                            }
                        ],
                        notes: [textOf(v.text)],
                        actions: [{ id: 'plan', act: 'plan', label: '再算一遍（只读）' }]
                    });
                }

                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '预算', value: fmt(numOf(v.result ? v.result.budget : null)) },
                        { label: '分出去', value: fmt(numOf(v.result && v.result.counts ? v.result.counts.allotted : 0)) },
                        { label: '被削', value: fmt(numOf(v.result && v.result.counts ? v.result.counts.trimmed : 0)) },
                        { label: '余量', value: fmt(numOf(v.result && v.result.counts ? v.result.counts.slack : 0)) },
                        { label: '段数', value: fmt(numOf(v.result && v.result.counts ? v.result.counts.sections : 0)) },
                        { label: '自证', value: s5.ok === true ? '通过' : (s5.ok === false ? '不过' : '未量') }
                    ],
                    sections: [
                        { kind: 'note', title: '当前状态', text: textOf(v.text) },
                        {
                            kind: 'table', title: '这批与预算',
                            columns: [{ key: 'key', label: '项' }, { key: 'value', label: '值' }],
                            rows: s0.rows, emptyText: '（无）'
                        },
                        { kind: 'note', title: '分了多少', text: s1.text },
                        {
                            kind: 'table', title: '分配读数',
                            columns: [{ key: 'key', label: '项' }, { key: 'value', label: '值' }],
                            rows: s1.rows, emptyText: '（无）'
                        },
                        { kind: 'note', title: '段表', text: s2.text },
                        {
                            kind: 'table', title: '每段一行（要 / 底线 / 顶线 / 分到 / 削掉 / 占比）',
                            columns: [
                                { key: 'title', label: '段' }, { key: 'want', label: '要' },
                                { key: 'floor', label: '底线' }, { key: 'cap', label: '顶线' },
                                { key: 'allotted', label: '分到' }, { key: 'trimmed', label: '削掉' },
                                { key: 'share', label: '占比' }
                            ],
                            rows: s2.rows, emptyText: '（没有段）'
                        },
                        { kind: 'note', title: '削的顺序', text: s3.text },
                        {
                            kind: 'table', title: '先削谁',
                            columns: [{ key: 'rank', label: '#' }, { key: 'title', label: '段' }, { key: 'trimmed', label: '削掉' }],
                            rows: s3.rows, emptyText: '（没有一段被削）'
                        },
                        { kind: 'note', title: '底线缺口', text: s4.text },
                        {
                            kind: 'table', title: '底线谁占了多少',
                            columns: [{ key: 'id', label: '段' }, { key: 'floor', label: '底线' }],
                            rows: s4.rows, emptyText: '（没有缺口）'
                        },
                        { kind: 'note', title: '自证', text: s5.text },
                        {
                            kind: 'table', title: '自证逐项',
                            columns: [{ key: 'key', label: '项' }, { key: 'why', label: '问题' }],
                            rows: s5.rows, emptyText: '（没有不一致）'
                        },
                        { kind: 'note', title: '导出', text: s6.text },
                        { kind: 'note', title: '导出预览', text: s6.preview },
                        { kind: 'note', title: '回执', text: s7.text },
                        {
                            kind: 'table', title: '最近一次落盘',
                            columns: [{ key: 'key', label: '项' }, { key: 'value', label: '值' }],
                            rows: s7.rows, emptyText: '（还没落过盘）'
                        },
                        { kind: 'note', title: '报告', text: textOf(v.exportMd) || '—（还没有读数）' }
                    ],
                    notes: [textOf(v.text)],
                    actions: [
                        { id: 'plan', act: 'plan', label: '只算一遍（只读）' },
                        { id: 'export-tsv', act: 'export-tsv', label: '导出 tsv' },
                        { id: 'save-receipt', act: 'save-receipt', label: '把这份预算回执落盘' }
                    ]
                });
            },
            run: function (plugin, actId, value) {
                var env = envOf(plugin, value);
                if (actId === 'plan') return Promise.resolve(actPlan(env));
                if (actId === 'export-tsv') return actExport(env, 'tsv');
                if (actId === 'save-receipt') return actSaveReceipt(env);
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };

    return Object.freeze({
        VERSION: VERSION, PAGE_ID: PAGE_ID, PREVIEW_CHARS: PREVIEW_CHARS,
        sectionsOf: sectionsOf, lastReceiptOf: lastReceiptOf, buildView: buildView,
        statusSection: statusSection, kpiSection: kpiSection, tableSection: tableSection,
        orderSection: orderSection, gapSection: gapSection, verifySection: verifySection,
        exportSection: exportSection, receiptSection: receiptSection,
        receiptOf: receiptOf, persistResult: persistResult, PAGES: PAGES
    });
}));