/* ============================================================
 * archive-sync.js - L30-FA4 跨档同步的对账内核
 *
 * 【治的欠债】宿主早就挂上了 engine.archivePortability（L26-X1：exportArchive /
 *   importArchive / 三模式 replace·merge·fill-empty / previewImport 差异预览），
 *   但全仓 grep 到它只有两行——挂载本身。**零个生产调用者**：
 *   导出没人调、导入没人调、差异预览没人调。也就是说 L26-X1 写了能力、接了线，
 *   而玩家永远导不出也导不进：能力在，动作从未发生。
 *
 *   这是「有契约、没生产调用者」那一族的第三副面孔（CA10 是「有读者不可查询」，
 *   CA12 是「有契约没调用」）。而它比前两者更难被发现，因为挂载代码看起来
 *   完全正常：条件满足、API 两个都在、赋值成功。
 *
 * 【本内核只做宿主没做的那三件事】
 *   宿主 importArchive 返回 {mode, records, count, conflicts, preview, reading}：
 *     · 它**不告诉你会丢什么**：replace 模式下只本地存在的条目会从结果里消失，
 *       而 conflicts 在 replace 下恒为空，reading 永远是 archive-imported。
 *       于是一次删掉 7 条本地记忆的导入，读数与一次纯新增的导入一字不差。
 *     · 它**不校验档案**：exportArchive 写 schema='lonsha-archive/1' 与 count，
 *       但 importArchive / previewImport 从不看 schema，从不看 count 与
 *       items.length 是否一致，也不看同 id 两条（byId 后写吃掉前写）。
 *       一份被截断的档案会让「count 30」和「真的导入 12 条」同时成立。
 *     · 它**不告诉你哪边更新**：exportArchive 的 exportedAt 是
 *       `o.now === undefined ? null : o.now`，而全仓无一处传 now，
 *       所以带出去的档案里时间恒为 null。两台设备各持一份时，
 *       「哪份是新的」根本无从判断，而 merge 是一律保留本地的。
 *
 *   内核把这三件事变成读数：体检（auditArchive）、方向（direction）、
 *   每模式会发生什么（planFrom + verifyOutcome）。
 *
 * 【四条纪律】
 *   (1) **不复制宿主的合并规则**：归并结果一律吃 host.previewImport 的四个数组
 *       （adds / conflicts / identical / onlyLocal），本内核自己不去按 id 归并。
 *       两份归并规则必然漂移，而漂移的后果是「预演说会加 3 条、真跑加了 5 条」。
 *   (2) **replace 的丢失必须逐条点名**：onlyLocal 是宿主已有的字段，但它不进
 *       importArchive 的返回值——本内核把它翻成 losses，页面必须拿到签字才允许跑。
 *   (3) **不猜**：fill-empty 到底填了哪些字段，宿主的 importArchive 不返回，
 *       本内核就报 fillsUnknown=true 并说明「这一格它答不出」，绝不拿条数冒充字段数。
 *   (4) **方向不是依据**：即便两边都有时间，方向也只用于提示；宿主 merge 恒保留本地，
 *       把方向当合并依据等于替玩家决定「新的覆盖旧的」，而那是 write 语义不是 merge。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaArchiveSync = factory();
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';

    var VERSION = '1.0.0-l30fa4';
    var KIND = 'archive_sync';
    var SCHEMA_EXPECT = 'lonsha-archive/1';
    var MODES = Object.freeze(['replace', 'merge', 'fill-empty']);

    var REFUSE = Object.freeze({
        badArchive: 'bad-archive',
        itemsNotArray: 'items-not-array',
        badSchema: 'bad-schema',
        previewAbsent: 'preview-absent',
        unknownMode: 'unknown-mode',
        lossyNeedsConsent: 'lossy-without-consent'
    });

    function textOf(v) { return v === null || v === undefined ? '' : String(v); }
    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function clone(v) {
        if (v === null || typeof v !== 'object') return v;
        if (Array.isArray(v)) return v.map(clone);
        var out = {};
        for (var k in v) if (Object.prototype.hasOwnProperty.call(v, k)) out[k] = clone(v[k]);
        return out;
    }
    function idOf(rec) {
        var r = objOf(rec);
        if (!r) return '';
        return typeof r.id === 'string' && r.id ? r.id : '';
    }
    function textFieldOf(rec) {
        var r = objOf(rec) || {};
        var t = r.text !== undefined ? r.text : (r.content !== undefined ? r.content : (r.summary !== undefined ? r.summary : r.title));
        return textOf(t);
    }

    /**
     * 时间戳归一：数字（毫秒）或 ISO 串。取不到就是 null——
     *   这里**不**用 0 兜底：0 会让一份没有时间的档案看起来「比谁都旧」。
     */
    function stampOf(v) {
        if (typeof v === 'number' && isFinite(v)) return v;
        if (typeof v === 'string' && v) {
            var t = Date.parse(v);
            if (isFinite(t)) return t;
        }
        return null;
    }

    /**
     * 档案体检。
     * @param {object} archive 一份 lonsha-archive/1 档案（或玩家手改过的近似物）
     * @returns {{ok:boolean, face:string, issues:Array, counts:object, schema:string, exportedAt:*, why:string}}
     *   face: absent（没给）/ error（有致命项，导进去也只是一场事故）/ empty（0 条）
     *         / suspect（能导，但有会丢或对不上的地方）/ ok
     */
    function auditArchive(archive) {
        var a = objOf(archive);
        if (!a) {
            return {
                ok: false, face: 'absent', issues: [], schema: '', exportedAt: null,
                counts: { items: 0, unique: 0, duplicates: 0, noId: 0, noText: 0, count: null },
                why: '没有档案：这一页要的是一份 lonsha-archive/1 档案，不是记忆数组本身。'
            };
        }
        var issues = [];
        var schema = textOf(a.schema);
        if (schema !== SCHEMA_EXPECT) {
            issues.push({
                code: 'schema-missing', severity: 'fatal', count: 1,
                detail: '档案的 schema 是「' + (schema || '空') + '」，不是 ' + SCHEMA_EXPECT
                    + '；宿主 importArchive 从不看这一项，所以它不会拒绝，只会照着导。'
            });
        }
        if (!Array.isArray(a.items)) {
            issues.push({
                code: 'items-not-array', severity: 'fatal', count: 1,
                detail: 'items 不是数组（' + (a.items === null ? 'null' : typeof a.items) + '）：宿主的 byId 会把它当空，导入 0 条而不报错。'
            });
            return {
                ok: false, face: 'error', issues: issues, schema: schema,
                exportedAt: stampOf(a.exportedAt),
                counts: { items: 0, unique: 0, duplicates: 0, noId: 0, noText: 0, count: typeof a.count === 'number' ? a.count : null },
                why: '这份档案读不成条目列表：再往里走只会得到一份 0 条的成功。'
            };
        }
        var items = a.items;
        var seen = {};
        var unique = 0;
        var duplicates = 0;
        var noId = 0;
        var noText = 0;
        for (var i = 0; i < items.length; i++) {
            var id = idOf(items[i]);
            if (!id) { noId++; continue; }
            if (Object.prototype.hasOwnProperty.call(seen, id)) { duplicates++; continue; }
            seen[id] = true;
            unique++;
            if (!textFieldOf(items[i])) noText++;
        }
        if (typeof a.count === 'number' && a.count !== items.length) {
            issues.push({
                code: 'count-mismatch', severity: 'warn', count: Math.abs(a.count - items.length),
                detail: '档案自称 ' + a.count + ' 条，items 里却有 ' + items.length + ' 条'
                    + '（差 ' + Math.abs(a.count - items.length) + '）：这是被截断或被手改过的证据。'
                    + '宿主导入时只看 items，所以「说 30 条、真进 12 条」会同时成立。'
            });
        }
        if (duplicates > 0) {
            issues.push({
                code: 'duplicate-id', severity: 'lossy', count: duplicates,
                detail: '同 id 出现 ' + duplicates + ' 次：宿主的 byId 后写吃掉前写，'
                    + '被吃掉的那几条不会出现在任何读数里（它们连「冲突」都不算）。'
            });
        }
        if (noId > 0) {
            issues.push({
                code: 'no-id', severity: 'lossy', count: noId,
                detail: noId + ' 条没有 id：byId 直接跳过，永远导不进去，也不会报错。'
            });
        }
        if (noText > 0) {
            issues.push({
                code: 'no-text', severity: 'warn', count: noText,
                detail: noText + ' 条有 id 但没有 text/content/summary/title：'
                    + '导进去之后玩家在列表里看到的是一行空白，而不是一条记忆。'
            });
        }
        var exportedAt = stampOf(a.exportedAt);
        if (exportedAt === null) {
            issues.push({
                code: 'no-export-time', severity: 'warn', count: 1,
                detail: '档案没有可解析的 exportedAt：宿主的 exportArchive 只在传了 now 时才写时间，'
                    + '而全仓无一处传 now，所以带出去的档案时间恒为 null。两份档案谁新谁旧，无从判断。'
            });
        }
        var fatal = 0;
        var lossy = 0;
        for (var j = 0; j < issues.length; j++) {
            if (issues[j].severity === 'fatal') fatal++;
            if (issues[j].severity === 'lossy') lossy++;
        }
        var face = fatal ? 'error' : (items.length === 0 ? 'empty' : (lossy || issues.length ? 'suspect' : 'ok'));
        var why;
        if (face === 'error') why = '这份档案有致命项：导进去之前必须先把它们处理掉。';
        else if (face === 'empty') why = 'items 是空数组：这是「查过且一条都没有」，不是「没读到档案」。';
        else if (face === 'suspect') why = '档案能导，但有 ' + issues.length + ' 处对不上或会丢：逐条看上面的表，别把它当成干净档案。';
        else why = '档案体检干净：schema、条数、id 唯一性、可读文案都对得上。';
        return {
            ok: face === 'ok' || face === 'suspect' || face === 'empty',
            face: face, issues: issues, schema: schema, exportedAt: exportedAt,
            counts: {
                items: items.length, unique: unique, duplicates: duplicates,
                noId: noId, noText: noText, count: typeof a.count === 'number' ? a.count : null
            },
            why: why
        };
    }

    /**
     * 两份档案的方向。**只用于提示，不是合并依据**（宿主 merge 恒保留本地）。
     * @returns {{state:string, why:string, aStamp:*, bStamp:*}}
     *   state: a-newer / b-newer / same / unknown
     */
    function direction(a, b) {
        var aa = objOf(a);
        var bb = objOf(b);
        var sa = aa ? stampOf(aa.exportedAt) : null;
        var sb = bb ? stampOf(bb.exportedAt) : null;
        if (sa === null || sb === null) {
            var missing = [];
            if (sa === null) missing.push('甲');
            if (sb === null) missing.push('乙');
            return {
                state: 'unknown', aStamp: sa, bStamp: sb,
                why: (missing.length === 2 ? '两份都没有' : missing[0] + '没有') + '可解析的 exportedAt，'
                    + '所以谁新谁旧无从判断。这不是「一样新」：一样新是两边都读到了时间且相等。'
            };
        }
        if (sa === sb) return { state: 'same', aStamp: sa, bStamp: sb, why: '两份档案的导出时间相同。' };
        if (sa > sb) return { state: 'a-newer', aStamp: sa, bStamp: sb, why: '甲比乙晚导出（只作提示：宿主 merge 一律保留本地，不按时间覆盖）。' };
        return { state: 'b-newer', aStamp: sa, bStamp: sb, why: '乙比甲晚导出（只作提示：宿主 merge 一律保留本地，不按时间覆盖）。' };
    }

    /**
     * 从一个模式的预演读数翻成「会发生什么」。归并结果一律吃宿主的 previewImport。
     * @param {object} preview host.previewImport(current, incoming) 的返回
     * @param {string} mode replace / merge / fill-empty
     * @param {object} meta { currentCount, incomingCount } 两个来源的原始条数（用于结果条数的分母）
     * @returns {{ok:boolean, reason?:string, row?:object}}
     */
    function planFrom(preview, mode, meta) {
        var p = objOf(preview);
        if (!p || !Array.isArray(p.adds) || !Array.isArray(p.conflicts)
            || !Array.isArray(p.identical) || !Array.isArray(p.onlyLocal)) {
            return {
                ok: false, reason: REFUSE.previewAbsent,
                why: '宿主没有给出四个数组（adds / conflicts / identical / onlyLocal）：'
                    + '本内核不自己按 id 归并（那会造出第二份合并规则），所以这一格算不出来。'
            };
        }
        if (MODES.indexOf(mode) < 0) {
            return { ok: false, reason: REFUSE.unknownMode, why: '未知模式「' + textOf(mode) + '」，只有 ' + MODES.join(' / ') + '。' };
        }
        var m = objOf(meta) || {};
        var adds = p.adds.length;
        var conflicts = p.conflicts.length;
        var identical = p.identical.length;
        var onlyLocal = p.onlyLocal.length;
        /* onlyLocalIds 是「这条只存在于本地、任何模式都不许弄丢」的那一组。
         *   replace 下它就是会消失的那一批（losses）；merge 与 fill-empty 下它一条也不许少。 */
        var onlyLocalIds = listOf(p.onlyLocal).map(function (id) { return textOf(id); });
        var losses = [];
        var resultCount = 0;
        var verdict = 'safe';
        var note = '';
        if (mode === 'replace') {
            resultCount = adds + conflicts + identical;
            losses = onlyLocalIds.slice();
            if (losses.length) {
                verdict = 'lossy';
                note = 'replace 是「用档案替换本地」：本地 ' + losses.length + ' 条不在档案里的记忆会消失，'
                    + '而宿主的 importArchive 在 replace 下 conflicts 恒为空、reading 永远是 archive-imported，'
                    + '也就是说这次删除在返回值里看不出来。';
            } else {
                note = '本地没有档案之外的条目，replace 不会丢东西（这份档案是本地记忆的超集或等集）。';
            }
        } else if (mode === 'merge') {
            resultCount = onlyLocal + conflicts + identical + adds;
            verdict = conflicts ? 'needs-review' : 'safe';
            note = conflicts
                ? ('merge 保留本地 ' + conflicts + ' 条冲突条目（kept=local），档案侧的版本不落地：'
                    + '如果档案更新，这次导入的结果就是「旧值继续生效」，而返回值只把它叫 conflicts。')
                : '没有任何同 id 冲突，merge 就是纯新增 ' + adds + ' 条。';
        } else {
            resultCount = onlyLocal + conflicts + identical + adds;
            verdict = 'safe';
            note = 'fill-empty 只往本地空字段里填：已有值一条都不动，所以它在三条模式里是唯一不会改变已有内容的。'
                + '但它到底填了哪几个字段，宿主的 importArchive 不返回——那一格本内核答不出，不拿条数冒充。';
        }
        return {
            ok: true,
            row: {
                mode: mode, adds: adds, conflicts: conflicts, identical: identical,
                onlyLocal: onlyLocal, onlyLocalIds: onlyLocalIds, losses: losses, lossCount: losses.length,
                resultCount: resultCount, verdict: verdict,
                fillsUnknown: mode === 'fill-empty',
                currentCount: typeof m.currentCount === 'number' ? m.currentCount : null,
                incomingCount: typeof m.incomingCount === 'number' ? m.incomingCount : null,
                note: note
            }
        };
    }

    /**
     * 执行后对账：真跑完的 records 与预演是否一致。
     * @param {Array} after host.importArchive(...).records
     * @param {object} row planFrom 的那一行
     * @returns {{ok:boolean, problems:Array, count:number}}
     */
    function verifyOutcome(after, row) {
        var r = objOf(row);
        if (!r) return { ok: false, count: 0, problems: [{ code: 'no-plan', detail: '没有预演就没有对账的对象。' }] };
        var list = listOf(after);
        var problems = [];
        var present = {};
        for (var i = 0; i < list.length; i++) {
            var id = idOf(list[i]);
            if (id) present[id] = true;
        }
        var idCount = Object.keys(present).length;
        if (idCount !== r.resultCount) {
            problems.push({
                code: 'count-drift',
                detail: '预演说 ' + r.resultCount + ' 条（按唯一 id 计），真跑出 ' + idCount + ' 条：'
                    + '两者不一致意味着归并规则与预演不是同一套。'
            });
        }
        var losses = listOf(r.losses);
        for (var j = 0; j < losses.length; j++) {
            if (present[losses[j]]) {
                problems.push({
                    code: 'loss-not-applied', id: losses[j],
                    detail: '预演说「' + losses[j] + '」会消失，真跑之后它还在：replace 没按预演执行。'
                });
            }
        }
        var keepLocal = listOf(r.onlyLocalIds);
        if (r.mode !== 'replace') {
            /* merge / fill-empty 的本体是「本地一条都不许少」 */
            for (var k = 0; k < keepLocal.length; k++) {
                if (!present[keepLocal[k]]) {
                    problems.push({
                        code: 'local-lost', id: keepLocal[k],
                        detail: '「' + keepLocal[k] + '」只存在于本地，在 ' + r.mode + ' 下必须保留，真跑之后却不见了。'
                    });
                }
            }
        }
        return { ok: problems.length === 0, count: idCount, problems: problems };
    }

    /** 一句话状态行（页面顶格那一行）。 */
    function stateLine(view) {
        var v = objOf(view);
        if (!v) return '还没读档案：跨档同步之前必须先体检（不知道会丢什么就不要导）。';
        var au = objOf(v.audit);
        if (!au) return '还没读档案：跨档同步之前必须先体检（不知道会丢什么就不要导）。';
        if (au.face === 'absent') return textOf(au.why);
        if (au.face === 'error') return '档案有致命项（' + au.issues.length + ' 处），导不进去：' + textOf(au.why);
        if (au.face === 'empty') return '档案能读，但 items 是空的：这是查过且一条都没有，不是没读到档案。';
        var head = '档案 ' + au.counts.items + ' 条（唯一 id ' + au.counts.unique + '）';
        var dir = objOf(v.direction);
        var dirText = !dir ? '方向未知'
            : (dir.state === 'unknown' ? '谁新谁旧无从判断'
                : (dir.state === 'same' ? '两份同时间'
                    : (dir.state === 'a-newer' ? '甲更新' : '乙更新')));
        var rix = objOf(v.receipt);
        var tail;
        if (!rix) tail = '还没有真跑过导入，所以「会丢多少」一律按预演渲染，未校验。';
        else tail = '最近一次导入：' + textOf(rix.mode) + '，' + textOf(rix.count) + ' 条'
            + (rix.lossCount ? ('，丢 ' + rix.lossCount + ' 条仅本地') : '，未丢条目')
            + (rix.verified === true ? '（对账通过）' : '（对账未通过）');
        return head + '；' + dirText + '；' + tail;
    }

    /** 确定性导出：无时间戳、无盘上路径、键序固定。 */
    function exportText(view) {
        var v = objOf(view) || {};
        var au = objOf(v.audit) || { face: 'absent', issues: [], counts: {} };
        var lines = [];
        lines.push('kind=' + KIND + ' version=' + VERSION);
        lines.push('audit.face=' + textOf(au.face));
        var c = objOf(au.counts) || {};
        lines.push('audit.items=' + textOf(c.items) + ' unique=' + textOf(c.unique)
            + ' duplicates=' + textOf(c.duplicates) + ' noId=' + textOf(c.noId)
            + ' noText=' + textOf(c.noText) + ' declared=' + textOf(c.count));
        var issues = listOf(au.issues);
        for (var i = 0; i < issues.length; i++) {
            lines.push('issue[' + i + ']=' + textOf(issues[i].code) + ' severity=' + textOf(issues[i].severity)
                + ' count=' + textOf(issues[i].count));
        }
        var dir = objOf(v.direction);
        lines.push('direction=' + (dir ? textOf(dir.state) : 'none'));
        var rows = listOf(v.modes);
        for (var j = 0; j < rows.length; j++) {
            lines.push('mode[' + textOf(rows[j].mode) + ']=adds:' + textOf(rows[j].adds)
                + ' conflicts:' + textOf(rows[j].conflicts)
                + ' identical:' + textOf(rows[j].identical)
                + ' onlyLocal:' + textOf(rows[j].onlyLocal)
                + ' losses:' + textOf(rows[j].lossCount)
                + ' result:' + textOf(rows[j].resultCount)
                + ' verdict:' + textOf(rows[j].verdict));
        }
        var rix = objOf(v.receipt);
        lines.push('receipt=' + (rix ? (textOf(rix.mode) + ' count=' + textOf(rix.count)
            + ' losses=' + textOf(rix.lossCount) + ' verified=' + (rix.verified === true ? 'yes' : 'no')) : 'none'));
        return lines.join(String.fromCharCode(10));
    }

    return Object.freeze({
        VERSION: VERSION,
        KIND: KIND,
        SCHEMA_EXPECT: SCHEMA_EXPECT,
        MODES: MODES,
        REFUSE: REFUSE,
        auditArchive: auditArchive,
        direction: direction,
        planFrom: planFrom,
        verifyOutcome: verifyOutcome,
        stateLine: stateLine,
        exportText: exportText,
        clone: clone
    });
}));
