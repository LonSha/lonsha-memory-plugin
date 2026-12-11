/* ============================================================
 * gameplay-preset-page.js - L30-CA6 玩法预设（玩家面）
 *
 * 【立项证据（与 CA5 同一条纪律：证据错了就改证据）】
 *   第二轮把 gameplay-preset.js 记为「只被机器读 + 一个要背命令的入口」——
 *   这句是对的：`/lonsha-preset`（public-interface.js:268）确实存在，而且**是四个入口里
 *   唯一会写配置的**。玩家缺的三件事因此很具体：
 *     · 记不住四档叫什么、每档会一起改哪 7 个键（回执里只报「改了几键」，不报「这一档是什么」）；
 *     · 切完之后**看不到现在到底是不是那一档** —— 斜杠命令的列档分支只列四档，不报当前落档
 *       （CA5 的 `/lonsha-mode` 有 `modeOf` 反推，这里**没有**：内核不提供任何反推函数）；
 *     · 写入成功但落盘失败的那句 `⚠️ 配置已改但落盘失败` 只在回执里出现一次。
 *
 * 【本页真正的新东西：标签不是证明】
 *   内核只留了一个标签键 `gameplayPreset`（`LABEL_KEY`），它记录「上次应用过哪一档」。
 *   这不是「当前档」：用户手改其中一个预算值之后标签不会跟着变，于是出现
 *   「标签写 romance、值其实是 mystery_detective」。所以本页**不把标签当当前档**，而是：
 *     ① 逐档用内核 `plan(id, current)` 核对「这一档要的键是否已经全等」——全等即值匹配；
 *     ② 标签与值匹配两读并列，冲突时报 label-stale，并明确说「标签只记录上次应用，不证明现在」；
 *     ③ 值不匹配任何一档时报 custom（**不猜**「大概是某档」）；标签认不出也照实说，不静默清空。
 *   这条判据是 CA5 没遇到过的：CA5 的 modeOf 能从值反推，CA6 只能从标签猜 —— 猜就必须标成猜。
 *
 * 【六件事 + 落盘】
 *   ① 预设清单（list：id / 标签 / 为什么 / 会写的 7 个键值）
 *   ② 标签读数（LABEL_KEY：上次应用过哪一档 —— 声明，不是证明）
 *   ③ 值反推（逐档 plan().changes 是否为 0：全等 / n of m）
 *   ④ 判定（consistent / label-stale / unlabelled / custom / ambiguous，五态互不合并）
 *   ⑤ 预览 + 真写 + 写后自查（plan → applyPreset + 宿主 write/save → **重算一次 plan**）
 *   ⑥ 落盘（快照 / 导出）
 *
 * 【五条纪律】
 *   (1) 一律走内核：清单 / 归一 / 预览 / 写入 / 回执全部调 gameplay-preset.js，
 *       页面不自己维护「哪几个键等于哪一档」的第二份表。
 *   (2) **本页不碰配置结构**：configRead / configWrite / configSave 由宿主注入
 *       （与 public-interface 的 deps 同一条纪律）；宿主没给就报 config-not-supplied。
 *   (3) **标签不是证明**（见上）。
 *   (4) **写完必须重算一次 plan**：`applyPreset` 只报「我调了哪几次写」，不报 after；
 *       剩余改写非 0 或有别的路径回写 ⇒ conflict=true、persisted=false。
 *   (5) **凭据零污染**：写入的键里若出现密钥/提示词类键（/key$/、/token$/、/Prompt$/ 等），
 *       本页当场判 secret-key-written 并拒绝宣称成功 —— 内核有 `_assertNoSecrets`，
 *       但那是装载时校验预置表，管不到「宿主 write 被谁劫持」这一层。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaGameplayPresetPage = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    var VERSION = '1.0.0-l30ca6';
    var LEAK = /(\/home\/|node_modules|\[object Object\])/;
    var MAX_ROWS = 24;
    /* 与内核同源的密钥判据（这里是**兜底**：内核管预置表，本页管「实际写出去的键」）。 */
    var SECRET_KEY_PATTERNS = [/key$/i, /token$/i, /secret$/i, /password$/i, /^apiUrl$/i, /^secondaryApis$/i, /Prompt$/i];

    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v == null ? '' : String(v); }
    function gpOf() {
        try {
            if (typeof globalThis !== 'undefined' && globalThis.LonShaGameplayPreset) return globalThis.LonShaGameplayPreset;
            if (typeof window !== 'undefined' && window.LonShaGameplayPreset) return window.LonShaGameplayPreset;
        } catch (e) { /* 缺席按缺席处理 */ }
        return null;
    }
    function storeOf() {
        try {
            if (typeof globalThis !== 'undefined' && globalThis.LonShaPlayerFacesStore) return globalThis.LonShaPlayerFacesStore;
            if (typeof window !== 'undefined' && window.LonShaPlayerFacesStore) return window.LonShaPlayerFacesStore;
        } catch (e) { /* 同上 */ }
        return null;
    }
    function cfgOf(env) {
        var c = objOf(env && env.config);
        if (!c) return null;
        if (typeof c.read !== 'function' || typeof c.write !== 'function') return null;
        return c;
    }
    function readCfg(cfg) {
        try { return objOf(cfg.read()) || {}; }
        catch (e) { return { __readError: textOf(e && e.message) || 'read-threw' }; }
    }
    function isSecretKey(k) {
        var s = textOf(k);
        return SECRET_KEY_PATTERNS.some(function (re) { return re.test(s); });
    }

    /* ---------------- ① 预设清单 ---------------- */
    function catalogSection(gp) {
        if (!gp || typeof gp.list !== 'function') {
            return { state: 'absent', why: 'module-absent', rows: [], count: 0, text: '玩法预设内核不在装载面：连有哪几档都读不到。' };
        }
        var l = [];
        try { l = listOf(gp.list()); }
        catch (e) { return { state: 'error', why: textOf(e && e.message), rows: [], count: 0, text: '列预设时抛错：' + textOf(e && e.message) }; }
        if (!l.length) return { state: 'empty', why: 'no-preset', rows: [], count: 0, text: '内核说一档都没有（不是「读不到」）。' };
        var rows = l.slice(0, MAX_ROWS).map(function (m) {
            var o = objOf(m) || {};
            var vals = objOf(o.values) || {};
            var keys = Object.keys(vals);
            return {
                id: textOf(o.id), label: textOf(o.label), why: textOf(o.why),
                keyCount: textOf(keys.length),
                keys: keys.map(function (k) { return k + '=' + textOf(vals[k]); }).join(' ')
            };
        });
        return {
            state: 'ok', why: '', rows: rows, count: rows.length,
            text: '共 ' + textOf(rows.length) + ' 档：' + rows.map(function (r) { return r.id; }).join(' / ') + '（每档会一起改 ' + rows[0].keyCount + ' 个键）'
        };
    }
    /* ---------------- ② 标签读数（声明，不是证明） ---------------- */
    function labelSection(gp, cfg) {
        var key = (gp && gp.LABEL_KEY) ? textOf(gp.LABEL_KEY) : 'gameplayPreset';
        if (!cfg) {
            return { state: 'absent', why: 'config-not-supplied', key: key, label: '', valid: false, text: '宿主没交配置读写口：读不到标签（不是「从来没应用过」）。' };
        }
        var cur = readCfg(cfg);
        if (cur.__readError) {
            return { state: 'error', why: cur.__readError, key: key, label: '', valid: false, text: '读配置时抛错：' + cur.__readError };
        }
        var raw = cur[key];
        var label = textOf(raw).trim();
        if (!label) {
            return { state: 'empty', why: 'no-label', key: key, label: '', valid: false, text: '标签 ' + key + ' 是空的：这只能说明「没人从这一面应用过」，不能说明现在不是某一档。' };
        }
        var norm = null;
        try { norm = gp && typeof gp.normalizeId === 'function' ? gp.normalizeId(label) : null; } catch (e) { norm = null; }
        if (!norm) {
            return { state: 'error', why: 'label-unrecognised', key: key, label: label, valid: false, text: '标签写着 ' + label + '，但这个名字内核认不出（档位被删过或手写过）—— 照实说出来，不悄悄清空。' };
        }
        return {
            state: 'ok', why: '', key: key, label: label, id: norm, valid: true,
            text: '标签 ' + key + ' = ' + label + '（归一到 ' + norm + '）：这是「上次从哪一档应用过来的」记录，**不是**当前档的证明。'
        };
    }
    /* ---------------- ③ 值反推：逐档核对「要的键是否已全等」 ---------------- */
    function fitSection(gp, cfg) {
        if (!gp || typeof gp.plan !== 'function' || typeof gp.list !== 'function') {
            return { state: 'absent', why: 'module-absent', rows: [], matches: [], text: '玩法预设内核不在装载面：核不了「值现在像哪一档」。' };
        }
        if (!cfg) {
            return { state: 'absent', why: 'config-not-supplied', rows: [], matches: [], text: '宿主没交配置读写口：核不了值（不是「值不匹配任何一档」）。' };
        }
        var cur = readCfg(cfg);
        if (cur.__readError) {
            return { state: 'error', why: cur.__readError, rows: [], matches: [], text: '读配置时抛错：' + cur.__readError };
        }
        var l = [];
        try { l = listOf(gp.list()); }
        catch (e) { return { state: 'error', why: textOf(e && e.message), rows: [], matches: [], text: '列预设时抛错：' + textOf(e && e.message) }; }
        var rows = [];
        var matches = [];
        var errored = null;
        l.slice(0, MAX_ROWS).forEach(function (m) {
            var o = objOf(m) || {};
            var id = textOf(o.id);
            var total = Object.keys(objOf(o.values) || {}).length;
            var p = null;
            try { p = gp.plan(id, cur); }
            catch (e) { errored = errored || (textOf(e && e.message) || 'plan-threw'); return; }
            if (!p || p.ok !== true) {
                rows.push({ id: id, label: textOf(o.label), changed: '?', total: textOf(total), full: '核不了' });
                return;
            }
            var changed = listOf(p.changes).length;
            if (changed === 0) matches.push(id);
            rows.push({ id: id, label: textOf(o.label), changed: textOf(changed), total: textOf(total), full: changed === 0 ? '全等' : (textOf(total - changed) + '/' + textOf(total)) });
        });
        if (errored) return { state: 'error', why: errored, rows: rows, matches: matches, text: '核对值匹配时抛错：' + errored };
        return {
            state: 'ok', why: '', rows: rows, matches: matches,
            text: matches.length
                ? ('按值核对：' + matches.join(' / ') + ' 这一档要的键已经全等。')
                : '按值核对：没有任何一档的键全等（手调过其中几个键，值就是 custom）—— 不猜「大概是某档」。'
        };
    }
    /* ---------------- ④ 判定（五态互不合并） ---------------- */
    var VERDICTS = {
        consistent: '标签与值一致：标签写的档，四组键也确实是那一档。注意这只说明「标签没撒谎」，不说明这一档适合你手里的卡。',
        'label-stale': '标签与值不一致：标签只是「上次应用过哪一档」的记录，值被手改过它不会跟着变 —— 所以别把标签当当前档，请以右侧值核对为准。',
        unlabelled: '值像某一档，但标签是空的：说明这几个键不是从预设入口写进去的（手调或别的面板写），本页只报「值像谁」，不替它补标签。',
        custom: '值凑不成任何一档（手调过其中几个键）：不猜「大概是某档」。要归位，从下面选一档真写。',
        ambiguous: '值同时全等于多档的键集：内核表里存在重复档位，这是配置缺陷 —— 本页照实报出，不替你挑一档。'
    };
    function verdictOf(labelSec, fitSec) {
        if (fitSec.state !== 'ok' || labelSec.state === 'error' || labelSec.state === 'absent') {
            return { kind: 'unknown', why: labelSec.why || fitSec.why || 'not-readable', text: '标签或值有一读不到：判定按「不可知」报，不硬凑一个结论。' };
        }
        var m = listOf(fitSec.matches);
        var kind;
        if (!m.length) kind = 'custom';
        else if (m.length > 1) kind = 'ambiguous';
        else if (labelSec.state === 'empty') kind = 'unlabelled';
        else kind = (labelSec.id === m[0]) ? 'consistent' : 'label-stale';
        return { kind: kind, matches: m, text: VERDICTS[kind] };
    }
    /* ---------------- ⑤ 预览 ---------------- */
    function previewSection(gp, cfg, want) {
        if (!gp || typeof gp.plan !== 'function') {
            return { state: 'absent', why: 'module-absent', plan: null, rows: [], noopCount: '0', text: '玩法预设内核不在装载面：算不了改写清单。' };
        }
        if (want === null || textOf(want) === '') {
            return { state: 'absent', why: 'preset-not-chosen', plan: null, rows: [], noopCount: '0', text: '还没选要看哪一档：预览空着（不是「这一档不改任何键」）。' };
        }
        var cur = cfg ? readCfg(cfg) : {};
        if (cur.__readError) return { state: 'error', why: cur.__readError, plan: null, rows: [], noopCount: '0', text: '读配置时抛错：' + cur.__readError };
        var p = null;
        try { p = gp.plan(want, cur); }
        catch (e) { return { state: 'error', why: textOf(e && e.message), plan: null, rows: [], noopCount: '0', text: '算改写清单时抛错：' + textOf(e && e.message) }; }
        if (!p || p.ok !== true) {
            return { state: 'error', why: textOf(p && p.reason), plan: p || null, rows: [], noopCount: '0', text: '档位认不出：' + textOf(p && p.reason) };
        }
        var rows = listOf(p.changes).slice(0, MAX_ROWS).map(function (c) {
            var o = objOf(c) || {};
            return { key: textOf(o.key), from: textOf(o.from), to: textOf(o.to) };
        });
        var noop = listOf(p.noop).length;
        var unknown = listOf(p.unknownKeys);
        return {
            state: rows.length ? 'ok' : 'empty', why: rows.length ? '' : 'already-that-preset',
            plan: p, rows: rows, noopCount: textOf(noop), unknownKeys: unknown,
            text: rows.length
                ? ('切到 ' + textOf(p.id) + '（' + textOf(p.label) + '）会改写 ' + textOf(rows.length) + ' 键、' + textOf(noop) + ' 键本来就是这个值；标签 ' + textOf(gp.LABEL_KEY || 'gameplayPreset') + ' 会被补写成 ' + textOf(p.id) + '。')
                : ('当前配置本已是 ' + textOf(p.id) + '（' + textOf(p.label) + '）：改写 0 键，但标签仍会被补写成 ' + textOf(p.id) + '。')
        };
    }
    /* ---------------- 导出 ---------------- */
    /* 导出收的是 **sections 本身**（不是整份 view）：页面与测试都只喂 sections，
     *   这样「导出」与「读数」两处不会各自维护一棵树（CA5 那页也是这个形状）。 */
    function exportText(s) {
        var lines = [];
        lines.push('玩法预设 · 判定 ' + textOf(s.verdict && s.verdict.kind));
        lines.push('标签：' + (s.label.label || '(空)') + (s.label.valid ? '' : '（无效）'));
        lines.push('值核对：' + (s.fit.matches.length ? s.fit.matches.join(' / ') : '无一档全等'));
        lines.push('预设：');
        s.catalog.rows.forEach(function (r) { lines.push('  ' + r.id + '（' + r.label + '）' + r.keys); });
        lines.push('预览：' + s.preview.text);
        s.preview.rows.forEach(function (r) { lines.push('  ' + r.key + ' ' + r.from + '→' + r.to); });
        return lines.join('\n');
    }

    function buildView(env, over) {
        var e = objOf(env) || {};
        var o = objOf(over) || {};
        var gp = gpOf();
        var cfg = cfgOf(e);
        var blockers = [];
        var warnings = [];

        var want = (o.preset === undefined) ? ((e.preset === undefined) ? null : e.preset) : o.preset;
        var catalog = catalogSection(gp);
        var label = labelSection(gp, cfg);
        var fit = fitSection(gp, cfg);
        var verdict = verdictOf(label, fit);
        var preview = previewSection(gp, cfg, want);

        if (!gp) blockers.push('玩法预设内核不在装载面');
        if (catalog.state === 'error') blockers.push('预设清单读不出来：' + catalog.why);
        if (fit.state === 'error') blockers.push('值核对读不出来：' + fit.why);
        if (!cfg) warnings.push('宿主没交配置读写口：标签与值核对按缺席报，写入动作一律拒绝');
        if (label.state === 'error') warnings.push('标签读不出/认不出：' + label.why);
        if (verdict.kind === 'label-stale') warnings.push('标签与值不一致：以值核对为准（标签只记录上次应用）');
        if (verdict.kind === 'custom') warnings.push('值凑不成任何一档：不猜「大概是某档」');
        if (verdict.kind === 'ambiguous') warnings.push('值同时全等于多档：内核表里有重复档位');
        if (preview.state === 'error') warnings.push('预览不成立：' + preview.why);
        if (listOf(preview.unknownKeys).length) warnings.push('内核预置表里有表外键（不进 TUNABLE_KEYS）：' + listOf(preview.unknownKeys).join('、'));

        var face;
        if (catalog.state === 'error' || fit.state === 'error') face = 'error';
        else if (!gp || catalog.state !== 'ok') face = (catalog.state === 'empty') ? 'empty' : 'absent';
        else face = 'ok';

        var summary = {
            count: textOf(catalog.count || 0),
            label: label.label || '',
            labelId: label.id || '',
            matches: listOf(fit.matches).join('/'),
            verdict: verdict.kind,
            changes: textOf(preview.rows.length),
            noop: textOf(preview.noopCount || 0)
        };
        var text = '玩法预设：共 ' + summary.count + ' 档；标签 ' + (summary.label || '(空)')
            + '；值核对 ' + (summary.matches || '无一档全等') + '；判定 ' + summary.verdict + '。'
            + (want === null ? '还没选要预览的档。' : ('预览 ' + textOf(want) + ' 改写 ' + summary.changes + ' 键。'))
            + (blockers.length ? ('待修：' + blockers.join('、') + '。') : '')
            + (warnings.length ? ('提醒：' + warnings.join('；') + '。') : '');

        var v = {
            face: face, reason: blockers.length ? 'blocked' : 'ok',
            summary: summary, sections: { catalog: catalog, label: label, fit: fit, verdict: verdict, preview: preview },
            blockers: blockers, warnings: warnings, text: text, exportText: exportText
        };
        v.exportText_ = exportText(v.sections);
        return v;
    }

    var PAGES = {
        Q42: {
            id: 'Q42',
            title: '玩法预设',
            plan: 'L30-CA6',
            engine: { global: 'LonShaGameplayPresetPage', part: 'buildView', file: 'gameplay-preset-page.js' },
            read: function (env) {
                var kit = env.kit;
                if (!env.plugin) return kit.blank('absent', this.title, '宿主没有给插件实例：读不到玩法预设（不是「一档都没有」）。');
                var view = buildView(env);
                if (view.face !== 'ok') return kit.blank(view.face === 'error' ? 'error' : view.face, this.title, view.text);
                var s = view.sections;
                return kit.page({
                    title: this.title,
                    kpis: [
                        { label: '标签', value: view.summary.label || '(空)' },
                        { label: '值像哪一档', value: view.summary.matches || '无一档全等' },
                        { label: '判定', value: view.summary.verdict },
                        { label: '预览改写键', value: view.summary.changes }
                    ],
                    sections: [
                        { kind: 'note', title: '判定（标签不是证明）', text: s.verdict.text },
                        { kind: 'note', title: '标签读数', text: s.label.text },
                        { kind: 'table', title: '四档清单', columns: [{ key: 'id', label: '档' }, { key: 'label', label: '名字' }, { key: 'keyCount', label: '键数' }, { key: 'keys', label: '会写的键' }], rows: s.catalog.rows, emptyText: s.catalog.text },
                        { kind: 'table', title: '值核对（全等才叫像这一档）', columns: [{ key: 'id', label: '档' }, { key: 'label', label: '名字' }, { key: 'full', label: '核对' }, { key: 'changed', label: '待改键' }, { key: 'total', label: '键数' }], rows: s.fit.rows, emptyText: s.fit.text },
                        { kind: 'note', title: '预览', text: s.preview.text },
                        { kind: 'table', title: '改写清单', columns: [{ key: 'key', label: '键' }, { key: 'from', label: '现在' }, { key: 'to', label: '改为' }], rows: s.preview.rows, emptyText: s.preview.text }
                    ],
                    notes: view.text.split('\n'),
                    actions: [
                        { id: 'apply', label: '切到选中的预设（真写 + 写后重算）' },
                        { id: 'save-snapshot', label: '落盘当前预设读数' },
                        { id: 'save-export', label: '落盘玩法预设导出' }
                    ]
                });
            },
            run: function (plugin, actId, env) {
                var e = objOf(env) || {};
                var gp = gpOf();
                if (!gp) return Promise.resolve({ ok: false, persisted: false, reason: 'module-absent' });
                if (actId === 'apply') {
                    var cfg = cfgOf(e);
                    if (!cfg) return Promise.resolve({ ok: false, persisted: false, reason: 'config-not-supplied' });
                    var want = textOf(e.preset);
                    if (!want) return Promise.resolve({ ok: false, persisted: false, reason: 'preset-not-supplied' });
                    var cur = readCfg(cfg);
                    if (cur.__readError) return Promise.resolve({ ok: false, persisted: false, reason: 'config-read-threw', detail: cur.__readError });
                    var p = null;
                    try { p = gp.plan(want, cur); }
                    catch (err0) { return Promise.resolve({ ok: false, persisted: false, reason: 'plan-threw', detail: textOf(err0 && err0.message) }); }
                    if (!p || p.ok !== true) return Promise.resolve({ ok: false, persisted: false, reason: textOf(p && p.reason) || 'preset-unrecognised' });
                    var labelKey = textOf(gp.LABEL_KEY || 'gameplayPreset');
                    var labelBefore = textOf(cur[labelKey]).trim();
                    var res = null;
                    try { res = gp.applyPreset(want, cur, function (k, v) { cfg.write(k, v); }); }
                    catch (err1) { return Promise.resolve({ ok: false, persisted: false, reason: 'apply-threw', detail: textOf(err1 && err1.message), before: labelBefore }); }
                    if (!res || res.ok !== true) return Promise.resolve({ ok: false, persisted: false, reason: textOf(res && res.reason) || 'apply-failed', before: labelBefore });
                    /* 凭据零污染兜底：实际写出去的键里若混进密钥类键，当场判红。
                     *   注意内核 applyPreset 的 `keys` **只收题材键**：标签是单独写的一处
                     *   （`labelled:true` 却不进 keys），所以这里要把标签键补进「实际写过的键」，
                     *   否则「标签被补写」这件事在回执里会消失，而它恰恰是本包最容易被忽略的写入。 */
                    var written = listOf(res.keys).map(textOf);
                    if (res.labelled === true && written.indexOf(labelKey) < 0) written.push(labelKey);
                    var secretWritten = written.filter(isSecretKey);
                    if (secretWritten.length) {
                        return Promise.resolve({ ok: false, persisted: false, reason: 'secret-key-written', secretKeys: secretWritten, before: labelBefore });
                    }
                    var saveError = null;
                    if (typeof cfg.save === 'function') {
                        try { cfg.save(); } catch (err2) { saveError = textOf(err2 && err2.message) || 'save-threw'; }
                    }
                    /* 写完必须重算一次 plan：applyPreset 只报「调了哪几次写」，不报 after。 */
                    var after = {};
                    var afterReadError = null;
                    try { after = objOf(cfg.read()) || {}; } catch (err3) { afterReadError = textOf(err3 && err3.message) || 'read-threw'; }
                    var remaining = null;
                    try { var again = gp.plan(want, after); remaining = again && again.ok === true ? listOf(again.changes).length : null; }
                    catch (err4) { remaining = null; }
                    var labelAfter = textOf(after[labelKey]).trim();
                    var expected = textOf(p.id);
                    var conflict = (remaining !== 0) || (labelAfter !== expected);
                    var persisted = (saveError === null) && (remaining === 0) && (labelAfter === expected);
                    return Promise.resolve({
                        ok: true, persisted: persisted, changed: Number(res.changed) || 0, keys: written,
                        labelled: res.labelled === true,
                        before: labelBefore, after: labelAfter, expected: expected,
                        remaining: remaining, conflict: conflict,
                        saveError: saveError, afterReadError: afterReadError,
                        receipt: (typeof gp.receiptLine === 'function') ? textOf(gp.receiptLine(res)) : ''
                    });
                }
                var S = storeOf();
                if (!S) return Promise.resolve({ ok: false, persisted: false, reason: 'store-absent' });
                if (!plugin) return Promise.resolve({ ok: false, persisted: false, reason: 'plugin-absent' });
                var view = buildView(e);
                if (view.blockers.length) return Promise.resolve({ ok: false, persisted: false, reason: 'blocked', blockers: view.blockers });
                var ex = view.exportText_;
                if (LEAK.test(ex)) return Promise.resolve({ ok: false, persisted: false, reason: 'path-leak' });
                if (actId === 'save-snapshot') {
                    return Promise.resolve(S.write(plugin, 'Q42', {
                        snapshot: {
                            at: Date.now(), label: view.summary.label, labelId: view.summary.labelId,
                            matches: view.summary.matches, verdict: view.summary.verdict
                        }
                    })).then(function (w) { return { ok: !!w.ok, persisted: !!w.persisted, verdict: view.summary.verdict, write: w }; });
                }
                if (actId === 'save-export') {
                    return Promise.resolve(S.write(plugin, 'Q42', {
                        export: { at: Date.now(), bytes: ex.length, verdict: view.summary.verdict }
                    })).then(function (w) { return { ok: !!w.ok, persisted: !!w.persisted, bytes: ex.length, write: w }; });
                }
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };

    return Object.freeze({
        VERSION: VERSION,
        buildView: buildView,
        catalogSection: catalogSection,
        labelSection: labelSection,
        fitSection: fitSection,
        verdictOf: verdictOf,
        previewSection: previewSection,
        exportText: exportText,
        VERDICTS: VERDICTS,
        PAGES: PAGES
    });
});
