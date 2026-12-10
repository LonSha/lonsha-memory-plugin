/* ============================================================
 * archive-isolation-page.js - [L29-BA7] 档案隔离（六件成对）
 * ------------------------------------------------------------
 * 六件：per-chat 账号 / 边界声明 / 跨聊天检测 / 遗留迁移 /
 *       隔离摘要 / 越界告警。
 *
 * 判据来源（全部复用既有内核，不新造阈值）：
 *   · 会话账号身份 —— cache-identity.identityOf / identityKey /
 *     diffIdentity：同一 chatId 但 epoch 不同，是「同一会话的另一个
 *     代际」，与「换了个会话」是两件事，必须分开报。
 *   · 边界 —— 由宿主声明（source.declared），本页只做核对；
 *     没有声明就如实报 undeclared，**不猜谁的键**。
 *
 * 纪律：键的归属只认声明里的前缀；认不出就叫 undeclared，
 *   绝不把「说不清是谁的」记成「属于当前会话」。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaArchiveIsolationPage = factory();
}(typeof window !== 'undefined' ? window : globalThis, function () {
    var VERSION = '1.0.0';

    function objOf(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v === null || v === undefined ? '' : String(v); }
    function numOf(v) { if (v === null || v === undefined || v === '') return null; var n = Number(v); return isFinite(n) ? n : null; }
    function identOf() {
        if (typeof window !== 'undefined' && window.LonShaCacheIdentity) return window.LonShaCacheIdentity;
        if (typeof globalThis !== 'undefined' && globalThis.LonShaCacheIdentity) return globalThis.LonShaCacheIdentity;
        return null;
    }
    function storeOf() {
        if (typeof window !== 'undefined' && window.LonShaPlayerFacesStore) return window.LonShaPlayerFacesStore;
        if (typeof globalThis !== 'undefined' && globalThis.LonShaPlayerFacesStore) return globalThis.LonShaPlayerFacesStore;
        return null;
    }
    function sourceOf(plugin) {
        if (!plugin) return null;
        if (plugin.engine && objOf(plugin.engine.archiveIsolation)) return plugin.engine.archiveIsolation;
        if (objOf(plugin.archiveIsolation)) return plugin.archiveIsolation;
        return null;
    }
    /** 声明形态宽容：{chat:['p_']} / {chat:{prefixes:['p_']}} 都认；空声明 = 空数组。 */
    function prefixesOf(decl) {
        if (Array.isArray(decl)) return decl.map(textOf).filter(Boolean);
        if (objOf(decl)) return listOf(decl.prefixes).map(textOf).filter(Boolean);
        return [];
    }
    function startsWith(s, p) { return p.length > 0 && s.length >= p.length && s.slice(0, p.length) === p; }

    function buildView(plugin) {
        var src = sourceOf(plugin);
        if (!src) return { face: 'absent', reason: 'source-absent', text: '宿主没有给隔离源：档案隔离不在装载面（不是「没有档案」）。', sections: {}, summary: null };
        var records = listOf(src.records);
        var declared = objOf(src.declared) ? src.declared : {};
        var currentChatId = textOf(src.currentChatId);
        var I = identOf();
        var declaredChats = Object.keys(declared);

        /* 1) per-chat 账号：chatId + 代际 两个维度。同 chatId 不同 epoch 分开列。 */
        var accountMap = {};
        var order = [];
        records.forEach(function (r) {
            var rec = objOf(r) ? r : {};
            var chatId = textOf(rec.chatId);
            if (!chatId) return; /* 遗留单独算，不进账号表 */
            var epoch = numOf(rec.epoch);
            var keyOfAccount = chatId + '@' + (epoch === null ? '-' : epoch);
            if (!accountMap[keyOfAccount]) {
                accountMap[keyOfAccount] = { chatId: chatId, epoch: epoch, count: 0, identityKey: '', complete: null };
                order.push(keyOfAccount);
            }
            accountMap[keyOfAccount].count += 1;
        });
        var accountRows = order.map(function (k) {
            var a = accountMap[k];
            var id = null;
            if (I && typeof I.identityOf === 'function') {
                var raw = { chatId: a.chatId };
                if (a.epoch !== null) raw.epoch = a.epoch;
                if (objOf(src.identityHint)) {
                    if (src.identityHint.historyFingerprint) raw.historyFingerprint = src.identityHint.historyFingerprint;
                    if (numOf(src.identityHint.revision) !== null) raw.revision = numOf(src.identityHint.revision);
                }
                id = I.identityOf(raw);
                a.identityKey = (typeof I.identityKey === 'function') ? I.identityKey(raw) : '';
                a.complete = !!id.complete;
            }
            return {
                chatId: a.chatId,
                epoch: a.epoch === null ? '未提供' : a.epoch,
                count: a.count,
                identityKey: a.identityKey || '未提供',
                complete: a.complete === null ? '内核缺位' : (a.complete ? '完整' : '不完整')
            };
        });
        var accounts = {
            face: accountRows.length ? 'ok' : 'empty',
            rows: accountRows,
            text: accountRows.length ? '' : '没有带会话归属的记录：账号表为空（与「加载失败」不同）。'
        };

        /* 2) 边界声明：逐个声明会话列出前缀；未声明的会话点名。 */
        var boundaryRows = declaredChats.map(function (chatId) {
            var ps = prefixesOf(declared[chatId]);
            return { chatId: chatId, prefixes: ps.join(' '), count: ps.length, state: ps.length ? '已声明' : '空声明' };
        });
        var seenChats = accountRows.map(function (r) { return r.chatId; });
        var missingChats = [];
        seenChats.forEach(function (c) {
            if (missingChats.indexOf(c) < 0 && !Object.prototype.hasOwnProperty.call(declared, c)) missingChats.push(c);
        });
        var boundary = {
            face: boundaryRows.length ? (missingChats.length ? 'partial' : 'ok') : 'empty',
            rows: boundaryRows,
            missingChats: missingChats,
            text: boundaryRows.length
                ? (missingChats.length ? ('这些会话没有边界声明：' + missingChats.join('、')) : '')
                : '宿主没有给任何边界声明：本页不会替会话划界。'
        };

        /* 3) 跨聊天检测 + 4) 遗留迁移：逐条判归属。 */
        var ownerIndex = declaredChats.map(function (chatId) { return { chatId: chatId, prefixes: prefixesOf(declared[chatId]) }; });
        function ownerOf(key) {
            for (var i = 0; i < ownerIndex.length; i++) {
                var o = ownerIndex[i];
                for (var j = 0; j < o.prefixes.length; j++) {
                    if (startsWith(key, o.prefixes[j])) return o.chatId;
                }
            }
            return null;
        }
        var inBound = [], crossChat = [], undeclared = [], legacy = [];
        records.forEach(function (r) {
            var rec = objOf(r) ? r : {};
            var key = textOf(rec.key);
            var chatId = textOf(rec.chatId);
            var id = textOf(rec.id) || key;
            if (!chatId) { legacy.push({ id: id, key: key, reason: 'no-chat-id' }); return; }
            if (!Object.prototype.hasOwnProperty.call(declared, chatId)) {
                undeclared.push({ id: id, key: key, chatId: chatId, reason: 'chat-not-declared' });
                return;
            }
            var owner = ownerOf(key);
            if (owner === null) {
                undeclared.push({ id: id, key: key, chatId: chatId, reason: 'key-unattributable' });
                return;
            }
            if (owner !== chatId) {
                crossChat.push({ id: id, key: key, chatId: chatId, owner: owner, reason: 'key-belongs-to-' + owner });
                return;
            }
            inBound.push({ id: id, key: key, chatId: chatId });
        });
        var cross = {
            face: crossChat.length ? 'error' : 'ok',
            rows: crossChat.map(function (x) { return { id: x.id, key: x.key, chatId: x.chatId, owner: x.owner }; }),
            text: crossChat.length ? ('有 ' + crossChat.length + ' 条记录的键落在他人的边界里：不是本会话的数据。') : '没有跨聊天归属。'
        };
        var legacySection = {
            face: legacy.length ? 'partial' : 'ok',
            rows: legacy.map(function (x) { return { id: x.id, key: x.key, reason: x.reason }; }),
            text: legacy.length ? ('有 ' + legacy.length + ' 条记录没有会话归属（旧档形态）：需要迁移，不能默认归到当前会话。') : '没有遗留记录。'
        };
        var undeclaredSection = {
            face: undeclared.length ? 'partial' : 'ok',
            rows: undeclared.map(function (x) { return { id: x.id, key: x.key, chatId: x.chatId, reason: x.reason }; }),
            text: undeclared.length ? ('有 ' + undeclared.length + ' 条记录判不了归属：本页只报不猜。') : '没有判不了归属的记录。'
        };

        /* 5) 隔离摘要 */
        var summary = {
            records: records.length,
            inBound: inBound.length,
            crossChat: crossChat.length,
            undeclared: undeclared.length,
            legacy: legacy.length,
            chats: seenChats.length,
            declaredChats: declaredChats.length,
            isolated: (records.length > 0 && crossChat.length === 0 && undeclared.length === 0 && legacy.length === 0),
            currentChatId: currentChatId
        };
        var isolation = {
            face: records.length ? (summary.isolated ? 'ok' : 'partial') : 'empty',
            rows: [
                { metric: '记录', value: summary.records },
                { metric: '已归位', value: summary.inBound },
                { metric: '跨聊天', value: summary.crossChat },
                { metric: '判不了', value: summary.undeclared },
                { metric: '遗留', value: summary.legacy }
            ],
            text: records.length ? '' : '没有任何记录：隔离无从谈起（与「全部隔离」不同）。'
        };

        /* 6) 越界告警 */
        var alerts = [];
        crossChat.forEach(function (x) { alerts.push('越界：' + x.key + ' 属于 ' + x.owner + '，却记在 ' + x.chatId + '。'); });
        undeclared.forEach(function (x) { alerts.push('判不了：' + x.key + ' 在 ' + x.chatId + ' 里，但没有前缀能认领它。'); });
        legacy.forEach(function (x) { alerts.push('遗留：' + x.key + ' 没有会话归属。'); });
        if (!currentChatId) alerts.push('当前会话未知：无法判断「这些记录是不是本会话的」。');
        var alert = {
            face: alerts.length ? 'warn' : 'ok',
            rows: alerts.map(function (a, i) { return { index: i + 1, line: a }; }),
            text: alerts.length ? ('共 ' + alerts.length + ' 条越界/判不了告警。') : '没有越界告警。'
        };

        /* 宿主保存过的隔离快照（写动作的产物） */
        var S = storeOf();
        var saved = (S && typeof S.read === 'function') ? (S.read(plugin, 'Q7') || {}) : {};
        var receipt = {
            face: (objOf(saved.migrate) || objOf(saved.boundary)) ? 'ok' : 'empty',
            rows: [
                { metric: '迁移动作', value: objOf(saved.migrate) ? textOf(saved.migrate.at) : '未做' },
                { metric: '迁移条数', value: objOf(saved.migrate) ? numOf(saved.migrate.count) : '未提供' },
                { metric: '边界落盘', value: objOf(saved.boundary) ? textOf(saved.boundary.at) : '未做' }
            ],
            text: (objOf(saved.migrate) || objOf(saved.boundary)) ? '' : '本批还没有落盘动作。'
        };

        var sections = {
            accounts: accounts,
            boundary: boundary,
            crossChat: cross,
            legacy: legacySection,
            undeclared: undeclaredSection,
            isolation: isolation,
            alert: alert,
            receipt: receipt
        };
        var lines = [];
        lines.push('记录 ' + summary.records + ' 条，会话 ' + summary.chats + ' 个，已归位 ' + summary.inBound + ' 条。');
        lines.push('跨聊天 ' + summary.crossChat + ' · 判不了 ' + summary.undeclared + ' · 遗留 ' + summary.legacy + '。');
        if (alerts.length) lines.push('告警 ' + alerts.length + ' 条，见越界清单。');
        return {
            face: 'ok',
            reason: '',
            sections: sections,
            summary: summary,
            inBound: inBound,
            crossChat: crossChat,
            undeclared: undeclared,
            legacy: legacy,
            text: lines.join('\n')
        };
    }

    var PAGES = {
        Q7: {
            id: 'Q7',
            title: '档案隔离',
            plan: 'L29-BA7',
            engine: { global: 'LonShaArchiveIsolationPage', part: 'buildView', file: 'archive-isolation-page.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到隔离源（不是「没有档案」）。');
                var view = buildView(env.plugin);
                if (view.face === 'absent') return kit.blank('absent', this.title, view.text);
                var sec = view.sections;
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '记录', value: view.summary.records },
                        { label: '已归位', value: view.summary.inBound },
                        { label: '跨聊天', value: view.summary.crossChat },
                        { label: '判不了', value: view.summary.undeclared },
                        { label: '遗留', value: view.summary.legacy }
                    ],
                    sections: [
                        { kind: 'table', title: '会话账号', columns: [{ key: 'chatId', label: '会话' }, { key: 'epoch', label: '代际' }, { key: 'count', label: '条数' }, { key: 'identityKey', label: '身份键' }, { key: 'complete', label: '判据' }], rows: sec.accounts.rows, emptyText: sec.accounts.text || '没有会话账号。' },
                        { kind: 'table', title: '边界声明', columns: [{ key: 'chatId', label: '会话' }, { key: 'prefixes', label: '前缀' }, { key: 'count', label: '条数' }, { key: 'state', label: '状态' }], rows: sec.boundary.rows, emptyText: sec.boundary.text || '没有边界声明。' },
                        { kind: 'table', title: '跨聊天', columns: [{ key: 'id', label: '记录' }, { key: 'key', label: '键' }, { key: 'chatId', label: '记在' }, { key: 'owner', label: '实属' }], rows: sec.crossChat.rows, emptyText: sec.crossChat.text || '没有跨聊天归属。' },
                        { kind: 'table', title: '遗留记录', columns: [{ key: 'id', label: '记录' }, { key: 'key', label: '键' }, { key: 'reason', label: '原因' }], rows: sec.legacy.rows, emptyText: sec.legacy.text || '没有遗留记录。' },
                        { kind: 'table', title: '判不了归属', columns: [{ key: 'id', label: '记录' }, { key: 'key', label: '键' }, { key: 'chatId', label: '声称' }, { key: 'reason', label: '原因' }], rows: sec.undeclared.rows, emptyText: sec.undeclared.text || '没有判不了归属的记录。' },
                        { kind: 'table', title: '隔离摘要', columns: [{ key: 'metric', label: '项' }, { key: 'value', label: '值' }], rows: sec.isolation.rows, emptyText: sec.isolation.text || '没有摘要。' },
                        { kind: 'table', title: '越界告警', columns: [{ key: 'index', label: '序' }, { key: 'line', label: '内容' }], rows: sec.alert.rows, emptyText: sec.alert.text || '没有越界告警。' },
                        { kind: 'table', title: '落盘回执', columns: [{ key: 'metric', label: '项' }, { key: 'value', label: '值' }], rows: sec.receipt.rows, emptyText: sec.receipt.text || '本批还没有落盘动作。' }
                    ],
                    notes: view.text.split('\n'),
                    actions: [
                        { id: 'migrate-legacy', label: '把遗留记录登记到当前会话' },
                        { id: 'declare-boundary', label: '把本次核对的边界落盘' }
                    ]
                });
            },
            run: function (plugin, actId) {
                var S = storeOf();
                if (!S) return Promise.resolve({ ok: false, persisted: false, reason: 'store-absent' });
                if (!plugin) return Promise.resolve({ ok: false, persisted: false, reason: 'plugin-absent' });
                var src = sourceOf(plugin);
                if (!src) return Promise.resolve({ ok: false, persisted: false, reason: 'source-absent' });
                var view = buildView(plugin);
                if (view.face !== 'ok') return Promise.resolve({ ok: false, persisted: false, reason: 'view-not-ok' });
                var currentChatId = textOf(src.currentChatId);
                if (actId === 'migrate-legacy') {
                    if (!currentChatId) return Promise.resolve({ ok: false, persisted: false, reason: 'no-current-chat' });
                    if (!view.legacy.length) return Promise.resolve({ ok: false, persisted: false, reason: 'no-legacy-records' });
                    return S.write(plugin, 'Q7', {
                        migrate: {
                            at: Date.now(),
                            chatId: currentChatId,
                            count: view.legacy.length,
                            ids: view.legacy.map(function (x) { return x.id; })
                        }
                    });
                }
                if (actId === 'declare-boundary') {
                    var declared = objOf(src.declared) ? src.declared : {};
                    var chats = Object.keys(declared);
                    if (!chats.length) return Promise.resolve({ ok: false, persisted: false, reason: 'no-declared-boundary' });
                    return S.write(plugin, 'Q7', {
                        boundary: {
                            at: Date.now(),
                            chats: chats,
                            prefixes: chats.map(function (c) { return prefixesOf(declared[c]).join(' '); }),
                            crossChat: view.crossChat.length,
                            undeclared: view.undeclared.length
                        }
                    });
                }
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };
    return Object.freeze({ VERSION: VERSION, buildView: buildView, PAGES: PAGES });
}));
