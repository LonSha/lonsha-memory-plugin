/* ============================================================
 * replay-bookmarks-page.js - L29-EA2 回放书签
 *
 * 【治的欠债】EA1 把「这一刻的角色记忆」放到了玩家眼前（Q19），但
 *   看完就没了：哪个楼层值得回看、上次看到的和这次是不是同一个东西，
 *   玩家记不住也存不下。书签就是「把一次回放钉住」的那件小事。
 *
 * 【六件事】命名 / 列表 / 删除 / 恢复 / 分享 / 版本兼容。
 *
 * 【四条纪律】
 *   (1) 渲染不落盘：buildView 只算「这本能不能存、删的是哪本、恢复
 *       出来一样不一样」，真正写库只发生在 run 里。
 *   (2) 恢复要自证：书签存的是**回放指纹**，恢复时重跑同一配置再比
 *       指纹；底层记忆变了就报 source-drifted，不假装「还原成功」。
 *   (3) 版本不猜：schema 认不出的（未来版本）拒收；没有指纹的旧书签
 *       标 legacy 并如实说「无法比对」，不当成「一致」。
 *   (4) 重名不清洗：两个同名书签是数据脏了，列红让人处理，不静默改名
 *       也不静默删一本。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaReplayBookmarksPage = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    var VERSION = '1.0.0-l29ea2';
    var NAME_MAX = 24;
    var SCHEMA = 2;
    var LEGACY_SCHEMA = 1;
    var DEFAULT_BUDGETS = [420, 1800];

    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v == null ? '' : String(v); }
    function numOf(v) {
        if (v === null || v === undefined || v === '') return null;
        var n = Number(v);
        return isFinite(n) ? n : null;
    }
    function globalOf(name) {
        try {
            if (typeof globalThis !== 'undefined' && globalThis[name]) return globalThis[name];
            if (typeof window !== 'undefined' && window[name]) return window[name];
        } catch (e) { /* 宿主没有就按缺席处理 */ }
        return null;
    }
    function sourceOf(plugin) {
        var eng = objOf(plugin && plugin.engine);
        return eng ? objOf(eng.bookmarks) : null;
    }
    function kernelOf(src) { return objOf(src && src.kernel) || globalOf('LonShaCharacterMemoryReplay'); }
    function sumKernelOf(src) { return objOf(src && src.checksum) || globalOf('LonShaMemoryPortability'); }
    function storeOf() { return globalOf('LonShaPlayerFacesStore'); }
    function ownersOf(src) {
        var o = objOf(src && src.owners) || {};
        return {
            povProjection: objOf(o.povProjection) || globalOf('LonShaPovProjection'),
            knowledgeRelay: objOf(o.knowledgeRelay) || globalOf('LonShaKnowledgeRelayChain'),
            temporalValidity: objOf(o.temporalValidity) || globalOf('LonShaTemporalValidity')
        };
    }
    function nameOf(book) { return textOf(objOf(book) && book.name).trim(); }
    function budgetsOf(holder) {
        var raw = listOf(holder && holder.budgets).map(numOf).filter(function (n) { return n !== null && n >= 0; });
        if (raw.length >= 2) return [Math.min(raw[0], raw[1]), Math.max(raw[0], raw[1])];
        return DEFAULT_BUDGETS.slice();
    }
    /* 只调内核：maxChars 传 null 表示用内核默认预算。 */
    function callReplay(K, ctx, maxChars) {
        var opts = {
            viewer: ctx.viewer,
            at: ctx.at,
            povProjection: ctx.owners.povProjection,
            knowledgeRelay: ctx.owners.knowledgeRelay,
            temporalValidity: ctx.owners.temporalValidity
        };
        if (maxChars !== null && maxChars !== undefined) opts.maxChars = maxChars;
        try { return objOf(K.buildReplay(ctx.input, opts)); } catch (e) { return null; }
    }
    /* 指纹只取「回放长什么样」的那几个字段：字号换了不该算同一本，
     * 但内存里的时间戳不算进去（否则同一份回放永远比不过）。 */
    function fingerprintOf(P, K, cfg, input, owners) {
        var ctx = {
            viewer: textOf(cfg.viewer).trim(),
            at: numOf(cfg.at),
            input: input,
            owners: owners,
            maxChars: numOf(cfg.maxChars)
        };
        if (!ctx.viewer || ctx.at === null) return '';
        var res = callReplay(K, ctx, ctx.maxChars);
        if (!res || textOf(res.state) !== 'ok') return '';
        return P.checksumOf({
            viewer: ctx.viewer,
            at: ctx.at,
            budgets: budgetsOf(cfg),
            included: numOf(objOf(res.counts) && res.counts.included) || 0,
            text: textOf(res.text)
        });
    }

    /* ---------------- 1) 命名 ---------------- */
    function namingSection(src, books) {
        var d = objOf(src && src.draft);
        if (!d) {
            return {
                face: 'absent', rows: [], verdict: 'absent', blockers: [],
                text: '宿主没给待存书签（engine.bookmarks.draft）：没有要命名的东西，不自动生成空书签。'
            };
        }
        var name = textOf(d.name).trim();
        var at = numOf(d.at);
        var verdict = 'ok';
        if (!name) verdict = 'name-required';
        else if (name.length > NAME_MAX) verdict = 'name-too-long';
        else if (books.some(function (b) { return nameOf(b) === name; })) verdict = 'name-taken';
        else if (at === null) verdict = 'floor-required';
        else if (!textOf(d.viewer).trim()) verdict = 'viewer-required';
        var rows = [
            { step: '名称', value: name || '(空)' },
            { step: '楼层', value: at === null ? '(未给)' : textOf(at) },
            { step: '预算(紧/松)', value: budgetsOf(d).join(' / ') },
            { step: '判定', value: verdict === 'ok' ? '可存（尚未落盘）' : verdict }
        ];
        return {
            face: verdict === 'ok' ? 'ok' : 'error',
            rows: rows, verdict: verdict, name: name, at: at,
            blockers: verdict === 'ok' ? [] : [verdict],
            text: verdict === 'ok'
                ? ('书签「' + name + '」可以存：钉在第' + textOf(at) + '层。命名只是读数，落盘要点按钮。')
                : ('这本存不了：' + verdict + '（重名不静默改名，缺楼层不猜）。')
        };
    }

    /* ---------------- 2) 列表 ---------------- */
    function listSection(books) {
        var rows = books.map(function (book) {
            var b = objOf(book) || {};
            return {
                name: nameOf(b) || '(未命名)',
                at: textOf(numOf(b.at)),
                viewer: textOf(b.viewer),
                budgets: budgetsOf(b).join(' / '),
                schema: textOf(numOf(b.schema) || LEGACY_SCHEMA),
                fp: textOf(b.fingerprint) ? '有' : '无',
                createdAt: numOf(b.createdAt)
            };
        }).sort(function (a, b) {
            var x = a.createdAt === null ? -1 : a.createdAt;
            var y = b.createdAt === null ? -1 : b.createdAt;
            if (y !== x) return y - x;
            return a.name < b.name ? -1 : (a.name > b.name ? 1 : 0);
        });
        var seen = {};
        var dupes = [];
        books.forEach(function (b) {
            var n = nameOf(b);
            if (!n) return;
            if (seen[n]) { if (dupes.indexOf(n) === -1) dupes.push(n); }
            seen[n] = true;
        });
        return {
            face: rows.length ? 'ok' : 'empty',
            rows: rows, count: rows.length, dupes: dupes,
            blockers: dupes.length ? ['duplicate-name'] : [],
            text: rows.length
                ? (rows.length + ' 本回放书签' + (dupes.length ? ('；重名脏数据：' + dupes.join('、')) : '；名字不重复。'))
                : '还没有任何回放书签（空表，不是「加载失败」）。'
        };
    }

    /* ---------------- 3) 删除 ---------------- */
    function removeSection(src, books) {
        var target = textOf(src && src.remove).trim();
        if (!target) {
            return {
                face: 'absent', rows: [], verdict: 'no-target', blockers: [],
                text: '没指定删哪一本（engine.bookmarks.remove）：不默认删最近那本。'
            };
        }
        var hits = books.filter(function (b) {
            var o = objOf(b) || {};
            return nameOf(o) === target || textOf(o.id) === target;
        });
        if (!hits.length) {
            return {
                face: 'absent', rows: [], verdict: 'not-found', target: target, blockers: [],
                text: ('没有叫「' + target + '」的书签：删不了（不是「已经删掉了」）。')
            };
        }
        if (hits.length > 1) {
            return {
                face: 'error', rows: [], verdict: 'ambiguous', target: target, blockers: ['ambiguous-target'],
                text: ('「' + target + '」对应 ' + hits.length + ' 本（重名）：不知道该删哪本，拒绝执行。')
            };
        }
        var book = objOf(hits[0]) || {};
        var rows = [
            { step: '将删除', value: nameOf(book) },
            { step: '楼层', value: textOf(numOf(book.at)) },
            { step: '判定', value: '可删（尚未落盘）' }
        ];
        return {
            face: 'ok', rows: rows, verdict: 'planned', target: target,
            book: book, blockers: [],
            text: ('将删除书签「' + nameOf(book) + '」（第' + textOf(numOf(book.at)) + '层）。点按钮才真删。')
        };
    }

    /* ---------------- 4) 恢复 ---------------- */
    function restoreSection(src, books, P, K, input, owners) {
        var target = textOf(src && src.restore).trim();
        if (!target) {
            return {
                face: 'absent', rows: [], verdict: 'no-target', blockers: [],
                text: '没指定恢复哪一本（engine.bookmarks.restore）：不拿最近那本顶替。'
            };
        }
        var hits = books.filter(function (b) {
            var o = objOf(b) || {};
            return nameOf(o) === target || textOf(o.id) === target;
        });
        if (!hits.length) {
            return {
                face: 'absent', rows: [], verdict: 'not-found', target: target, blockers: [],
                text: ('没有叫「' + target + '」的书签：没法恢复（不是「恢复出来是空的」）。')
            };
        }
        if (hits.length > 1) {
            return {
                face: 'error', rows: [], verdict: 'ambiguous', target: target, blockers: ['ambiguous-target'],
                text: ('「' + target + '」对应 ' + hits.length + ' 本：不知道该恢复哪本。')
            };
        }
        var book = objOf(hits[0]) || {};
        var schema = numOf(book.schema) || LEGACY_SCHEMA;
        var stored = textOf(book.fingerprint);
        var rows = [
            { step: '书签', value: nameOf(book) },
            { step: '楼层', value: textOf(numOf(book.at)) },
            { step: '存下的指纹', value: stored || '(无)' }
        ];
        if (schema > SCHEMA) {
            return {
                face: 'error', rows: rows, verdict: 'version-unsupported', target: target,
                blockers: ['version-unsupported'],
                text: ('这本书签来自更高版本（schema ' + textOf(schema) + '）：本页不认识，不猜它的字段含义。')
            };
        }
        if (!stored) {
            return {
                face: 'absent', rows: rows, verdict: 'no-fingerprint', target: target,
                blockers: ['no-fingerprint'],
                text: '旧书签没有指纹：能恢复配置，但没法证明「和当初一模一样」。'
            };
        }
        var now = fingerprintOf(P, K, book, input, owners);
        rows.push({ step: '现在重算的指纹', value: now || '(算不出)' });
        if (!now) {
            return {
                face: 'error', rows: rows, verdict: 'replay-failed', target: target,
                blockers: ['replay-failed'],
                text: '按书签配置重跑回放没成功：判不了还一样不一样。'
            };
        }
        if (now === stored) {
            rows.push({ step: '判定', value: '一致' });
            return {
                face: 'ok', rows: rows, verdict: 'restored', target: target, fingerprint: now,
                blockers: [], text: ('书签「' + nameOf(book) + '」恢复成功：重跑回放与当初逐字一致。')
            };
        }
        rows.push({ step: '判定', value: '已漂移' });
        return {
            face: 'error', rows: rows, verdict: 'source-drifted', target: target, fingerprint: now,
            blockers: ['source-drifted'],
            text: ('书签「' + nameOf(book) + '」恢复出来不一样了：底层记忆变了（新增/纠正/删除过）。'
                + '这不是「还原成功」，请自己看差异。')
        };
    }

    /* ---------------- 5) 分享 ---------------- */
    function shareSection(src, books, P) {
        var target = textOf(src && src.share).trim();
        if (!target) {
            return {
                face: 'absent', rows: [], verdict: 'no-target', blockers: [],
                text: '没指定分享哪一本（engine.bookmarks.share）：不默认导出全部书签。'
            };
        }
        var hits = books.filter(function (b) {
            var o = objOf(b) || {};
            return nameOf(o) === target || textOf(o.id) === target;
        });
        if (hits.length !== 1) {
            return {
                face: hits.length > 1 ? 'error' : 'absent',
                rows: [], verdict: hits.length > 1 ? 'ambiguous' : 'not-found',
                target: target, blockers: hits.length > 1 ? ['ambiguous-target'] : [],
                text: hits.length > 1
                    ? ('「' + target + '」对应多本：不知道该分享哪本。')
                    : ('没有叫「' + target + '」的书签：没有可分享的内容（不是「内容为空」）。')
            };
        }
        var book = objOf(hits[0]) || {};
        var payload = {
            kind: 'replay-bookmark',
            schema: numOf(book.schema) || LEGACY_SCHEMA,
            book: {
                name: nameOf(book),
                viewer: textOf(book.viewer),
                at: numOf(book.at),
                budgets: budgetsOf(book),
                fingerprint: textOf(book.fingerprint)
            }
        };
        var checksum = P.checksumOf(payload);
        var selfOk = P.verify(payload, checksum) === true;
        /* 键序换一遍也必须同校验和（换机器/换序列化实现都要认）。 */
        var shuffled = { book: payload.book, schema: payload.schema, kind: payload.kind };
        var orderOk = P.verify(shuffled, checksum) === true;
        var tampered = {
            kind: payload.kind, schema: payload.schema,
            book: Object.assign({}, payload.book, { at: (numOf(book.at) || 0) + 1 })
        };
        var tamperRejected = P.verify(tampered, checksum) === false;
        var blockers = [];
        if (!selfOk) blockers.push('checksum-self-fail');
        if (!orderOk) blockers.push('checksum-order-sensitive');
        if (!tamperRejected) blockers.push('tamper-accepted');
        var rows = [
            { step: '书签', value: payload.book.name },
            { step: '指纹', value: payload.book.fingerprint || '(无)' },
            { step: '校验和', value: checksum },
            { step: '自校验', value: selfOk ? '通过' : '失败' },
            { step: '键序无关', value: orderOk ? '通过' : '失败' },
            { step: '翻改拒收', value: tamperRejected ? '通过' : '失败' }
        ];
        return {
            face: blockers.length ? 'error' : 'ok',
            rows: rows, verdict: blockers.length ? 'share-broken' : 'shareable',
            target: target, payload: payload, checksum: checksum,
            selfOk: selfOk, orderOk: orderOk, tamperRejected: tamperRejected,
            blockers: blockers,
            text: blockers.length
                ? ('分享面自证失败：' + blockers.join('、') + '（自证不过的包不许发出去）。')
                : ('可分享：校验和 ' + checksum + '，键序无关、翻改必拒。旧书签没有指纹时分享的是「配置」而不是「同一份回放」。')
        };
    }

    /* ---------------- 6) 版本兼容 ---------------- */
    function compatSection(books) {
        var rows = books.map(function (book) {
            var b = objOf(book) || {};
            var schema = numOf(b.schema) || LEGACY_SCHEMA;
            var verdict;
            if (schema > SCHEMA) verdict = 'version-unsupported';
            else if (schema < LEGACY_SCHEMA) verdict = 'version-invalid';
            else if (schema === LEGACY_SCHEMA) verdict = textOf(b.fingerprint) ? 'legacy-with-fingerprint' : 'legacy-readable';
            else verdict = textOf(b.fingerprint) ? 'current' : 'current-no-fingerprint';
            return { name: nameOf(b) || '(未命名)', schema: textOf(schema), verdict: verdict };
        });
        var bad = rows.filter(function (r) {
            return r.verdict === 'version-unsupported' || r.verdict === 'version-invalid' || r.verdict === 'current-no-fingerprint';
        }).map(function (r) { return r.verdict; });
        var blockers = [];
        bad.forEach(function (b) { if (blockers.indexOf(b) === -1) blockers.push(b); });
        return {
            face: blockers.length ? 'error' : 'ok',
            rows: rows, blockers: blockers,
            legacy: rows.filter(function (r) { return r.verdict.indexOf('legacy') === 0; }).length,
            unsupported: rows.filter(function (r) { return r.verdict === 'version-unsupported'; }).length,
            text: rows.length
                ? ('书签版本：可读 ' + (rows.length - rows.filter(function (r) { return r.verdict === 'version-unsupported' || r.verdict === 'version-invalid'; }).length)
                    + ' 本，旧版 ' + rows.filter(function (r) { return r.verdict.indexOf('legacy') === 0; }).length
                    + ' 本，认不出 ' + rows.filter(function (r) { return r.verdict === 'version-unsupported' || r.verdict === 'version-invalid'; }).length + ' 本。')
                : '没有书签，就没有版本可对。'
        };
    }

    function absentView(reason, text) {
        return {
            face: 'absent', reason: reason, sections: {},
            text: text, summary: { blockers: [reason] }
        };
    }

    function buildView(plugin) {
        var src = sourceOf(plugin);
        if (!src) return absentView('source-absent', '宿主没给书签源（engine.bookmarks）：读不到书签表，不冒充「一本都没存」。');
        if (!Array.isArray(src.books)) return absentView('books-absent', '宿主没给书签表（engine.bookmarks.books 数组）：空表与「没加载」不能同形。');
        var K = kernelOf(src);
        if (!K || typeof K.buildReplay !== 'function') return absentView('kernel-absent', '回放内核（LonShaCharacterMemoryReplay）没装上：书签存不了也恢复不了。');
        var P = sumKernelOf(src);
        if (!P || typeof P.checksumOf !== 'function' || typeof P.verify !== 'function') {
            return absentView('checksum-absent', '校验和内核（LonShaMemoryPortability 的 checksumOf/verify）没装上：分享包无法自证，索性不出。');
        }
        var input = objOf(src.input);
        if (!input) return absentView('input-absent', '宿主没给回放输入（engine.bookmarks.input）：判不了恢复出来还是不是同一份。');
        var books = listOf(src.books).filter(function (b) { return !!objOf(b); });
        var owners = ownersOf(src);
        var sections = {
            naming: namingSection(src, books),
            list: listSection(books),
            remove: removeSection(src, books),
            restore: restoreSection(src, books, P, K, input, owners),
            share: shareSection(src, books, P),
            compat: compatSection(books)
        };
        var blockers = [];
        Object.keys(sections).forEach(function (key) {
            listOf(sections[key].blockers).forEach(function (b) { if (blockers.indexOf(b) === -1) blockers.push(b); });
        });
        var summary = {
            version: VERSION,
            count: sections.list.count,
            dupes: listOf(sections.list.dupes).length,
            draft: sections.naming.verdict,
            remove: sections.remove.verdict,
            restore: sections.restore.verdict,
            share: sections.share.verdict,
            legacy: sections.compat.legacy,
            unsupported: sections.compat.unsupported,
            blockers: blockers
        };
        if (!sections.list.count) {
            return {
                face: 'empty', reason: 'no-bookmark', sections: sections, summary: summary,
                text: ('还没有回放书签（空表）。' + (sections.naming.face === 'absent'
                    ? '宿主也没给待存草案。' : ('待存草案判定：' + sections.naming.verdict + '。')))
            };
        }
        return {
            face: blockers.length ? 'error' : 'ok',
            reason: blockers.length ? 'blocked' : 'ok',
            sections: sections, summary: summary,
            text: ('回放书签 ' + summary.count + ' 本（重名 ' + summary.dupes + ' 组）；命名判定 '
                + summary.draft + '；删除判定 ' + summary.remove + '；恢复判定 ' + summary.restore
                + '；分享判定 ' + summary.share + '；旧版 ' + summary.legacy + ' 本，认不出 ' + summary.unsupported + ' 本。'
                + (blockers.length ? ('待修：' + blockers.join('、') + '。') : '六项全绿。'))
        };
    }

    var PAGES = {
        Q20: {
            id: 'Q20',
            title: '回放书签',
            plan: 'L29-EA2',
            engine: { global: 'LonShaReplayBookmarksPage', part: 'buildView', file: 'replay-bookmarks-page.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到书签表（不是「一本都没存」）。');
                var view = buildView(env.plugin);
                if (view.face !== 'ok' && view.face !== 'empty') return kit.blank(view.face === 'error' ? 'error' : 'absent', this.title, view.text);
                if (view.face === 'empty') return kit.blank('empty', this.title, view.text);
                var s = view.sections;
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '书签数', value: view.summary.count },
                        { label: '重名组', value: view.summary.dupes },
                        { label: '恢复判定', value: view.summary.restore },
                        { label: '分享判定', value: view.summary.share },
                        { label: '旧版书签', value: view.summary.legacy },
                        { label: '认不出', value: view.summary.unsupported }
                    ],
                    sections: [
                        { kind: 'table', title: '命名', columns: [{ key: 'step', label: '读数' }, { key: 'value', label: '值' }], rows: s.naming.rows, emptyText: s.naming.text },
                        { kind: 'table', title: '列表', columns: [{ key: 'name', label: '书签' }, { key: 'at', label: '楼层' }, { key: 'viewer', label: '视角' }, { key: 'budgets', label: '预算' }, { key: 'schema', label: '版本' }, { key: 'fp', label: '指纹' }], rows: s.list.rows, emptyText: s.list.text },
                        { kind: 'table', title: '删除', columns: [{ key: 'step', label: '读数' }, { key: 'value', label: '值' }], rows: s.remove.rows, emptyText: s.remove.text },
                        { kind: 'table', title: '恢复', columns: [{ key: 'step', label: '读数' }, { key: 'value', label: '值' }], rows: s.restore.rows, emptyText: s.restore.text },
                        { kind: 'table', title: '分享', columns: [{ key: 'step', label: '读数' }, { key: 'value', label: '值' }], rows: s.share.rows, emptyText: s.share.text },
                        { kind: 'table', title: '版本兼容', columns: [{ key: 'name', label: '书签' }, { key: 'schema', label: '版本' }, { key: 'verdict', label: '判定' }], rows: s.compat.rows, emptyText: s.compat.text }
                    ],
                    notes: view.text.split('\n'),
                    actions: [
                        { id: 'save-book', label: '落盘这本新书签' },
                        { id: 'save-delete', label: '落盘删除' },
                        { id: 'save-share', label: '落盘分享包' }
                    ]
                });
            },
            run: function (plugin, actId) {
                var S = storeOf();
                if (!S) return Promise.resolve({ ok: false, persisted: false, reason: 'store-absent' });
                if (!plugin) return Promise.resolve({ ok: false, persisted: false, reason: 'plugin-absent' });
                if (!sourceOf(plugin)) return Promise.resolve({ ok: false, persisted: false, reason: 'source-absent' });
                var view = buildView(plugin);
                /* 空表（第一本书签）与「某些段列红」都不许挡落盘：
                 * 该不该落由各动作自己的判定说了算；只有「读不到源」才停。 */
                if (view.face === 'absent' || !view.sections || !view.sections.naming) {
                    return Promise.resolve({
                        ok: false, persisted: false, reason: 'view-not-ok', face: view.face,
                        blockers: listOf(view.summary && view.summary.blockers)
                    });
                }
                var src = sourceOf(plugin);
                /* 宿主交来的表就是当前真相：本页只负责把它落盘，不另立一份。 */
                var stored = listOf(src.books).filter(function (b) { return !!objOf(b); });
                if (actId === 'save-book') {
                    var naming = view.sections.naming;
                    if (naming.verdict !== 'ok') {
                        return Promise.resolve({ ok: false, persisted: false, reason: naming.verdict });
                    }
                    var dup = stored.some(function (b) { return nameOf(b) === naming.name; });
                    if (dup) return Promise.resolve({ ok: false, persisted: false, reason: 'name-taken' });
                    var draft = objOf(src.draft) || {};
                    var book = {
                        id: 'bk-' + (stored.length + 1),
                        name: naming.name,
                        viewer: textOf(draft.viewer).trim(),
                        at: naming.at,
                        budgets: budgetsOf(draft),
                        maxChars: numOf(draft.maxChars),
                        schema: SCHEMA,
                        fingerprint: fingerprintOf(sumKernelOf(src), kernelOf(src), {
                            viewer: draft.viewer, at: naming.at, budgets: budgetsOf(draft), maxChars: numOf(draft.maxChars)
                        }, objOf(src.input), ownersOf(src)),
                        createdAt: Date.now()
                    };
                    return Promise.resolve(S.write(plugin, 'Q20', { books: stored.concat([book]) })).then(function (w) {
                        return {
                            ok: !!w.ok, persisted: !!w.persisted, name: book.name,
                            at: book.at, fingerprint: book.fingerprint, count: stored.length + 1, write: w
                        };
                    });
                }
                if (actId === 'save-delete') {
                    var remove = view.sections.remove;
                    if (remove.verdict !== 'planned') {
                        return Promise.resolve({ ok: false, persisted: false, reason: remove.verdict });
                    }
                    var kept = stored.filter(function (b) { return nameOf(b) !== remove.target; });
                    if (kept.length === stored.length) {
                        return Promise.resolve({ ok: false, persisted: false, reason: 'not-found' });
                    }
                    return Promise.resolve(S.write(plugin, 'Q20', { books: kept })).then(function (w) {
                        return { ok: !!w.ok, persisted: !!w.persisted, removed: remove.target, count: kept.length, write: w };
                    });
                }
                if (actId === 'save-share') {
                    var share = view.sections.share;
                    if (share.verdict !== 'shareable') {
                        return Promise.resolve({ ok: false, persisted: false, reason: share.verdict, blockers: listOf(share.blockers) });
                    }
                    return Promise.resolve(S.write(plugin, 'Q20', {
                        share: {
                            at: Date.now(),
                            name: share.target,
                            checksum: share.checksum,
                            payload: share.payload,
                            selfOk: share.selfOk,
                            orderOk: share.orderOk,
                            tamperRejected: share.tamperRejected
                        }
                    })).then(function (w) {
                        return {
                            ok: !!w.ok, persisted: !!w.persisted, name: share.target,
                            checksum: share.checksum, write: w
                        };
                    });
                }
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };

    return Object.freeze({
        VERSION: VERSION,
        SCHEMA: SCHEMA,
        LEGACY_SCHEMA: LEGACY_SCHEMA,
        NAME_MAX: NAME_MAX,
        buildView: buildView,
        namingSection: namingSection,
        listSection: listSection,
        removeSection: removeSection,
        restoreSection: restoreSection,
        shareSection: shareSection,
        compatSection: compatSection,
        fingerprintOf: fingerprintOf,
        PAGES: PAGES
    });
});