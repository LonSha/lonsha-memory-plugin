/* ============================================================
 * dead-method-page.js - L30-CA12 死方法账本（玩家/维护者面）
 *
 * 【这一包补的是「写好了没人跑」这件事本身不可见】
 *   第二轮审计报出 lonsha 有 376 个「零调用方法」，但它们散在 500+ 个模块里，
 *   任何人想问「哪些能力写好了宿主从来没调过」都只能自己 grep 一遍。而审计那句
 *   「376 个死方法」本身也**没法核对**：口径写在一次性脚本里，跑完就没了。
 *
 *   本页（Q48）把口径固化成 `tools/scan_dead_methods.mjs`（四档判定 + 构造器单列），
 *   并把结果按簇摊开：先做「记忆器官」簇（CA12），CA13-CA16 同一页面加簇。
 *
 * 【四档判定（页面的每一行都带着自己的判决，不合并）】
 *   called           有 `.name` 调用点（活）
 *   bare-referenced  无 `.name`，但别处有裸标识符（导出表 / 回调 / 解构后调用 —— 可能活）
 *   test-only        **只有 tests/ 提到**：契约面活、生产面死
 *   dead             三者皆无
 *   另有 `constructorExcluded`：构造器**不可能**出现 `.constructor` 调用点。
 *
 * 【六条判据】
 *   (1) **页面不许自己重算口径**：`totals` 与逐簇数字原样来自账本，页面只排版。
 *       页面自己数一遍再展示，等于造了第二套口径 —— 两套口径哪个错都看不出来。
 *   (2) **test-only ≠ dead**：只有测试在调 ≠ 有人用。把两档合并成「N 个死方法」，
 *       就把「有契约、生产没人调」说成「彻底没人要」，处置动作会跟着做错（删掉契约面）。
 *   (3) **构造器噪声必须单列**：构造器混进 dead 计数就是数字造假 —— 这一档永远死。
 *   (4) **零调用点 ≠ 可删**：文本口径，不解析 AST、不追动态拼名。页面写「零调用点」，
 *       不写「未使用」；处置栏默认 pending，页面不替人做删除决定。
 *   (5) **缺席 ≠ 0**：宿主没交账本 → `absent`，绝不显示「0 个死方法」。
 *   (6) **簇名不认识就说认不出**：报 `unknown-cluster` 并列出手上所有簇，
 *       不静默退到 `other`（那会让「查错簇」看起来像「这一簇很干净」）。
 *
 * 【CA13 追加：只报「谁死」看不出「整条链有没有接上」】
 *   每个模块都多带一份「活方法」名单（called + bare-referenced），于是簇里出现第四种状态：
 *     · wired   —— 定义的方法都有调用点
 *     · partial —— 有活的也有没人调的
 *     · dormant —— 一个方法都没有调用点（整模块休眠，必须点名）
 *     · unknown —— 账本没给这个模块的读数（**没测 ≠ 零活方法**；把两者读成同一个空数组，
 *                  「没测」就会被显示成「休眠」，那正是本系列反复在打的旧病）
 *   处置台账（tests/audit/dead_method_disposition.tsv）由宿主注入 `env.disposition`：
 *   判决是闭集 feed-it / archive-dormant / keep-internal / delete-safe，
 *   理由必须说「为什么这样判」——写成 dormant / unused / todo 这类标签等于没判（页面标红）。
 *
 * 【这一轮在真仓抓到的失败模式（都写进了台账理由）】
 *   · mood 余震引擎：getCurrentResidueSummary 被 symphony 编排器读（活），但 injectEmotionalShock
 *     与 stepTurn 都是零调用点 —— 读者读一个从没人写过的空数组，永远 null、永远不报错。
 *     「有读无写」是最安静的一种坏：没有异常、没有空面板、没有一条日志。
 *   · 三族阴谋协调器：getFactionStanding 活，registerFaction / formAlliance / breakAlliance 全死
 *     —— 查询永远回答「世界初始状态」。
 *   · X6 分支导入：提案 → 预检 → 落笔整条链零调用者，「不许跳预检直接落笔」这条纪律在生产上
 *     从来没被执行过（因为连提案都没人提）。
 *
 * 【口径的一个坑（本轮修的）】扫描器原先只在「剥注释」后的源码上数引用，于是页面正文里写一句
 *   「stepTurn 没人调」就把 stepTurn 算成了「被引用」——谁提到谁就算活，账本会整体往活的方向漂，
 *   而且漂得看不出来（数字变小，不像错）。现在引用面先剥注释、再掩掉单双引号字符串内容
 *   （反引号模板不掩：里面的 `${obj.m()}` 是真调用）。已知盲区：动态拼名追不到 ——
 *   所以「零调用点」不等于「一定没人用」，这一句留在页面上。
 *
 * 【纪律】
 *   - 纯函数：账本由宿主注入（`env.ledger`），本页不读文件、不碰配置结构。
 *   - 本页不写 localStorage：落盘走 PlayerFacesStore。
 *   - 与审计 376 的口径差要在页面上写清楚（审计把 test-only 并入死代码，本工具单列），
 *     否则两个数字摆在一起必然被人当成一个错。
 * ============================================================ */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.LonShaDeadMethodPage = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    var VERSION = '1.6.0-l30ca18';
    var MAX_ROWS = 40;
    var CLUSTER_TITLE = {
        'memory-organs': '记忆器官',
        'relationship-temperature': '关系与温度',
        'time-clock': '时间与钟',
        'injection-budget': '注入与预算',
        'player-pages': '玩家页面',
        other: '未归簇'
    };
    function objOf(v) { return v && typeof v === 'object' && !Array.isArray(v) ? v : null; }
    function listOf(v) { return Array.isArray(v) ? v : []; }
    function textOf(v) { return v == null ? '' : String(v); }
    function numOf(v) { var n = Number(v); return isFinite(n) ? n : 0; }
    function storeOf() {
        try {
            if (typeof globalThis !== 'undefined' && globalThis.LonShaPlayerFacesStore) return globalThis.LonShaPlayerFacesStore;
            if (typeof window !== 'undefined' && window.LonShaPlayerFacesStore) return window.LonShaPlayerFacesStore;
        } catch (e) { /* 缺席按缺席处理 */ }
        return null;
    }
    function ledgerOf(env) {
        var e = objOf(env) || {};
        if (objOf(e.ledger)) return objOf(e.ledger);
        try {
            if (typeof globalThis !== 'undefined' && objOf(globalThis.LonShaDeadMethodLedger)) return globalThis.LonShaDeadMethodLedger;
            if (typeof window !== 'undefined' && objOf(window.LonShaDeadMethodLedger)) return window.LonShaDeadMethodLedger;
        } catch (e2) { /* 同上 */ }
        return null;
    }

    /* ① 规模面：数字原样取账本，页面只做加法以外的排版。 */
    function scaleSection(l, clusterKey) {
        var t = objOf(l.totals) || {};
        var c = objOf((objOf(l.clusters) || {})[clusterKey]) || {};
        var rows = [
            { what: '模块数', all: numOf(t.modules), cluster: listOf(c.modules).length, note: '根级产品模块（.bak 与隐藏文件不算）' },
            { what: '方法定义', all: numOf(t.definitions), cluster: numOf(c.definitions), note: '口径：行首 2+ 空白的 name(...) { 或 name: function' },
            { what: '零调用点', all: numOf(t.dead), cluster: listOf(c.dead).length, note: '四档里的 dead：产品面与 tests 都没出现过' },
            { what: '裸引用（可能在用）', all: numOf(t.bareReferenced), cluster: listOf(c.bareReferenced).length, note: '别处有裸标识符：导出表 / 回调 / 解构后调用' },
            { what: '仅测试引用', all: numOf(t.testOnly), cluster: listOf(c.testOnly).length, note: '契约面活着、生产面没人调（≠ 死）' },
            { what: '构造器（已排除）', all: numOf(t.constructorExcluded), cluster: numOf(c.constructorExcluded), note: '构造器不可能出现 .constructor 调用点，单列以免冒充死方法' }
        ];
        return {
            rows: rows,
            text: '本簇「' + (CLUSTER_TITLE[clusterKey] || clusterKey) + '」：' + listOf(c.modules).length + ' 个模块 / '
                + numOf(c.definitions) + ' 个方法定义 / 零调用点 ' + listOf(c.dead).length
                + '（全仓 ' + numOf(t.dead) + '）/ 仅测试引用 ' + listOf(c.testOnly).length
                + '（全仓 ' + numOf(t.testOnly) + '）/ 构造器已单列 ' + numOf(c.constructorExcluded) + ' 个不计入。'
        };
    }

    /* ② 死方法明细：模块:行号 + 方法名，截断要留痕。 */
    function deadSection(l, clusterKey) {
        var c = objOf((objOf(l.clusters) || {})[clusterKey]) || {};
        var all = listOf(c.dead);
        var rows = all.slice(0, MAX_ROWS).map(function (r) {
            return { module: textOf(r.module), line: numOf(r.line), name: textOf(r.name) };
        });
        var cut = Math.max(0, all.length - rows.length);
        return {
            rows: rows,
            total: all.length,
            cut: cut,
            text: all.length
                ? ('零调用点方法 ' + all.length + ' 个' + (cut ? '（只列前 ' + rows.length + ' 行，另 ' + cut + ' 行未显示）' : '') + '：这些名字在全仓没有一处 `.name` 调用点。')
                : '本簇没有零调用点方法 —— 注意：这只说明「产品面与 tests 都没有引用」，不说明这些方法一定被正确接线。'
        };
    }

    /* ③ 仅测试引用明细：与死方法**分栏**，这是判据 (2) 的落地点。 */
    function testOnlySection(l, clusterKey) {
        var c = objOf((objOf(l.clusters) || {})[clusterKey]) || {};
        var all = listOf(c.testOnly);
        var rows = all.slice(0, MAX_ROWS).map(function (r) {
            return { module: textOf(r.module), line: numOf(r.line), name: textOf(r.name) };
        });
        var cut = Math.max(0, all.length - rows.length);
        return {
            rows: rows,
            total: all.length,
            cut: cut,
            text: all.length
                ? ('只有 tests/ 在调的有 ' + all.length + ' 个' + (cut ? '（只列前 ' + rows.length + ' 行，另 ' + cut + ' 行未显示）' : '')
                    + '：契约面活着、生产面没人调。这一档**不算死方法**，但也不等于「有人用」——把它们合并进死方法数，处置时就会连测试契约一起删掉。')
                : '本簇没有「仅测试引用」的方法。'
        };
    }

    /* ④ 可及性交叉：宿主给了 probe 才判，没给就 unknown（不许猜成「不可达」）。 */
    function probeSection(l, env, clusterKey) {
        var e = objOf(env) || {};
        var probe = objOf(e.probe);
        if (!probe) {
            return { state: 'unknown', rows: [], text: '宿主没有交「模块公开面」读数：本页只能报「零调用点」，不能判断这些名字在运行时是否取得到（缺席 ≠ 不可达）。' };
        }
        var c = objOf((objOf(l.clusters) || {})[clusterKey]) || {};
        var mods = listOf(c.modules);
        var rows = [];
        var reachable = 0;
        var absentMods = 0;
        for (var i = 0; i < mods.length; i++) {
            var m = textOf(mods[i]);
            var p = objOf(probe[m]);
            if (!p) { absentMods++; rows.push({ module: m, state: 'unknown', surface: '', note: '宿主未提供该模块读数' }); continue; }
            var surface = listOf(p.surface);
            if (surface.length) reachable++;
            rows.push({
                module: m,
                state: surface.length ? 'on-surface' : 'no-surface',
                surface: surface.join(' / '),
                note: surface.length ? '公开面可见（名字取得到）' : '公开面无成员（取不到名字）'
            });
        }
        return {
            state: absentMods === mods.length ? 'unknown' : 'ok',
            rows: rows,
            reachable: reachable,
            absentMods: absentMods,
            text: '本簇 ' + mods.length + ' 个模块：' + reachable + ' 个模块有公开面读数'
                + (absentMods ? '，另有 ' + absentMods + ' 个模块宿主没交读数（按未知处理，不按不可达）' : '')
                + '。注意：公开面可见 ≠ 被调用 —— 名字取得到、宿主从来没调，仍然是零调用点。'
        };
    }

    /* ⑤ 模块活跃度（CA13）：只报「谁死」看不出「这个模块整条链有没有接上」。 */
    function liveSection(l, clusterKey) {
        var c = objOf((objOf(l.clusters) || {})[clusterKey]) || {};
        var mods = listOf(c.modules);
        var live = objOf(l.modulesLive);
        var defsMap = objOf(l.modulesDefs);
        var hasDefs = !!(defsMap && typeof defsMap === 'object');
        var deadByMod = {};
        listOf(c.dead).forEach(function (r) { deadByMod[r.module] = (deadByMod[r.module] || 0) + 1; });
        var rows = mods.map(function (m) {
            /* 键在 = 这个模块被测过（空数组代表真的零活方法）；键不在 = 没测，按未知处理。
             *   把两者混成同一个空数组，「没测」就会被读成「休眠」——这是本系列的旧病，不许再犯。 */
            var names = live && Object.prototype.hasOwnProperty.call(live, m) ? listOf(live[m]) : null;
            if (names) {
                var d = deadByMod[m] || 0;
                /* ★ 定义数为 0 ⇒ 本扫描口径**根本没看这个模块**（函数式导出：顶部 function / const 箭头），
                 *   这时「零活方法」不是休眠，是失明。把两者混成一个词，整仓会被读成大面积坏死。 */
                var defs = hasDefs && Object.prototype.hasOwnProperty.call(defsMap, m) ? numOf(defsMap[m]) : -1;
                var state = names.length === 0 ? (defs === 0 ? 'opaque' : 'dormant') : (d > 0 ? 'partial' : 'wired');
                return {
                    module: m,
                    live: names.length,
                    dead: d,
                    defs: defs < 0 ? '—' : defs,
                    state: state,
                    note: state === 'opaque' ? '本口径看不见它：模块里没有任何「行首缩进的方法定义」（函数式导出），零活方法 ≠ 休眠'
                        : state === 'dormant' ? '整模块休眠：定义过方法，但一个调用点都没有'
                            : (d > 0 ? '部分接上：有活的也有没人调的' : '已接上：定义的方法都有调用点')
                };
            }
            return { module: m, live: '—', dead: deadByMod[m] || 0, state: 'unknown', note: '账本没有该模块的活跃读数（按未知处理，不按休眠）' };
        });
        var dormant = rows.filter(function (r) { return r.state === 'dormant'; });
        var opaque = rows.filter(function (r) { return r.state === 'opaque'; });
        var partial = rows.filter(function (r) { return r.state === 'partial'; });
        var unknown = rows.filter(function (r) { return r.state === 'unknown'; });
        return {
            rows: rows,
            dormant: dormant.length,
            opaque: opaque.length,
            partial: partial.length,
            unknown: unknown.length,
            state: live ? (unknown.length === rows.length ? 'unknown' : 'ok') : 'unknown',
            text: live
                ? ('本簇 ' + rows.length + ' 个模块：整模块休眠 ' + dormant.length + ' 个'
                    + (dormant.length ? '（' + dormant.map(function (r) { return r.module; }).join('、') + '）' : '')
                    + (opaque.length ? '，本口径看不见 ' + opaque.length + ' 个（函数式导出，零活方法不代表休眠）' : '')
                    + '，部分接上 ' + partial.length + ' 个'
                    + (unknown.length ? '，另有 ' + unknown.length + ' 个模块账本没给活跃读数（按未知处理）' : '')
                    + '。注意「有读无写」这一种坏法：模块里有方法被别处读（所以看着接上了），'
                    + '但没有任何地方往它里面写数据 / 推进轮次 —— 读到的永远是初始值。'
                    + '心跳读数（getCurrentResidueSummary 被 symphony 编排器读）就是这一类：'
                    + '它读一个从没人注入过的空数组，永远返回 null，且不会报错。')
                : '账本没有 modulesLive 字段（口径 @1 版）：读不到活跃度，不能按「休眠」处理（缺席 ≠ 休眠）。'
        };
    }

    /* ⑥ 处置（CA13）：每条死方法都要有人给过判决，判决理由不许是标签。 */
    var GREY = ['load_surface_only', 'zero_consumption', 'unused', 'dormant', 'todo', 'tbd', 'legacy', 'wip', 'unknown', 'n/a'];
    var VERDICTS = ['feed-it', 'archive-dormant', 'keep-internal', 'delete-safe'];
    function dispositionSection(l, env, clusterKey) {
        var e = objOf(env) || {};
        var list = listOf(e.disposition);
        if (!objOf(e) || !Array.isArray(e.disposition)) {
            return { state: 'unknown', rows: [], pending: 0, text: '宿主没有交处置台账（env.disposition）：本页只报「谁死」，不替人判「怎么办」（缺席 ≠ 已处置）。' };
        }
        var c = objOf((objOf(l.clusters) || {})[clusterKey]) || {};
        var dead = listOf(c.dead);
        var byKey = {};
        list.forEach(function (d) { if (objOf(d)) byKey[textOf(d.module) + ':' + numOf(d.line)] = d; });
        var rows = [];
        var pending = 0;
        var badReason = 0;
        var badVerdict = 0;
        dead.forEach(function (r) {
            var d = byKey[textOf(r.module) + ':' + numOf(r.line)];
            if (!d) {
                pending++;
                rows.push({ module: r.module, line: r.line, name: r.name, verdict: 'pending', reason: '', note: '还没有人判过' });
                return;
            }
            var v = textOf(d.verdict);
            var reason = textOf(d.reason).trim();
            var isGrey = GREY.indexOf(reason.toLowerCase()) >= 0 || reason.length < 12 || reason.indexOf(v) === 0;
            if (VERDICTS.indexOf(v) < 0) badVerdict++;
            if (isGrey) badReason++;
            rows.push({
                module: r.module, line: r.line, name: r.name, verdict: v,
                reason: reason, revivify: textOf(d.revivify),
                note: VERDICTS.indexOf(v) < 0 ? '判决不在闭集里' : (isGrey ? '理由等于标签（不成立）' : '')
            });
        });
        var orphans = Object.keys(byKey).filter(function (k) {
            return !dead.some(function (r) { return textOf(r.module) + ':' + numOf(r.line) === k; });
        });
        return {
            state: rows.length === 0 && orphans.length === 0 ? 'empty' : 'ok',
            rows: rows,
            pending: pending,
            badReason: badReason,
            badVerdict: badVerdict,
            orphans: orphans,
            text: dead.length
                ? ('本簇 ' + dead.length + ' 条零调用点：已判 ' + (dead.length - pending) + ' 条，未判 ' + pending + ' 条'
                    + (badVerdict ? '，判决不在闭集 ' + badVerdict + ' 条' : '')
                    + (badReason ? '，理由等于标签 ' + badReason + ' 条' : '')
                    + (orphans.length ? '，台账里 ' + orphans.length + ' 条在账本上已找不到（处置残留 / 账本漂移，必须复核）' : '')
                    + '。判决闭集：' + VERDICTS.join(' / ') + '；理由必须说「为什么这样判」，写成标签等于没判。')
                : '本簇没有零调用点方法，处置栏为空是正常的（不是读取失败）。'
        };
    }

    /* ⑥b 缺口聚合（CA14）：同一个模块里同判决的多条死方法，是**一个**缺口而不是 N 个问题。 */
    function gapSection(l, env, clusterKey) {
        var e = objOf(env) || {};
        var hasDisp = Array.isArray(e.disposition);
        var c = objOf((objOf(l.clusters) || {})[clusterKey]) || {};
        var dead = listOf(c.dead);
        var byKey = {};
        if (hasDisp) listOf(e.disposition).forEach(function (d) { if (objOf(d)) byKey[textOf(d.module) + ':' + numOf(d.line)] = textOf(d.verdict); });
        var byMod = {};
        dead.forEach(function (r) {
            var m = textOf(r.module);
            var g = byMod[m] = byMod[m] || { module: m, names: [], verdicts: {}, pending: 0 };
            g.names.push(textOf(r.name));
            var v = hasDisp ? (byKey[m + ':' + numOf(r.line)] || 'pending') : 'unknown';
            if (v === 'pending') g.pending += 1;
            g.verdicts[v] = (g.verdicts[v] || 0) + 1;
        });
        var rows = Object.keys(byMod).sort().map(function (m) {
            var g = byMod[m];
            var judged = Object.keys(g.verdicts).filter(function (v) { return v !== 'pending' && v !== 'unknown'; });
            var unjudgedN = (g.verdicts.pending || 0) + (g.verdicts.unknown || 0);
            var state;
            /* ③ 只要还有一条没判，这个模块就还没判完：既不许并成 1 个缺口，也不许当已判。 */
            if (unjudgedN > 0) state = 'unjudged';
            else if (judged.length > 1) state = 'mixed';
            else if (g.names.length > 1) state = 'one-gap';
            else state = 'single';
            return {
                module: m,
                gaps: state === 'one-gap' ? 1 : g.names.length,
                methods: g.names.length,
                verdict: judged.length ? judged.join(' + ') : (hasDisp ? 'pending' : '—'),
                state: state,
                names: g.names.join(' / '),
                note: state === 'one-gap' ? (g.names.length + ' 条同判决 = 1 个缺口')
                    : state === 'mixed' ? '同模块里判决不止一种：必须分开看，合并会把两件事说成一件'
                        : state === 'unjudged' ? (hasDisp ? (unjudgedN + ' 条还没人判（不许并进已判的缺口）') : '缺处置读数：没人判过，不许当已判，也不许并成一个缺口')
                            : state === 'single' ? '单条缺口' : '缺处置读数'
            };
        });
        var gapCount = rows.reduce(function (a, r) { return a + r.gaps; }, 0);
        var merged = dead.length - gapCount;
        return {
            rows: rows,
            gapCount: gapCount,
            merged: merged,
            text: dead.length
                ? ('本簇 ' + dead.length + ' 条零调用点落在 ' + rows.length + ' 个模块里，聚成 ' + gapCount + ' 个缺口'
                    + (merged > 0 ? '（' + merged + ' 条同判决的被并进同模块缺口）' : '')
                    + '。为什么必须并：同一个模块里三条同因的死方法，报成「3 个问题」等于把一件事拆成三件，'
                    + '修的时候会当成三处去修；反过来，同模块里判决不同的**不许**并 —— 那是两件事。'
                    + '聚合只改展示，不改计数：总数仍是 ' + dead.length + '。')
                : '本簇没有零调用点，缺口聚合为空（不是读取失败）。'
        };
    }

    /* ⑧ 预算链三环：分配 → 裁剪 → 注入。
     *   为什么这个簇要单列一栏：这里的零调用点不是「某个零件没人用」，而是**链上某一环断了**。
     *   只报「1 个死方法」会让人以为要么全好要么全坏；实际是预算算得出来、注入跑得动，
     *   中间那一步（按显著度裁剪）没人做，于是超预算时只能盲切字符串。
     *   ★ 这一栏只读账本，而账本里的「活」= **有人调用它**，不等于行为正确：
     *     本包修掉的那类缺陷（plan 里根本没有 maxChars，`length > undefined` 恒假、
     *     截断分支从未执行）在账本上一个字都看不出来 —— 那一类只能靠行为测试。
     *     所以本栏的结论只能说到「这一环有人在用/没人用」，说不到「这一环是对的」。 */
    var BUDGET_RINGS = [
        { id: 'state', title: '状态存取', why: '存档案，不是预算环', test: function (m, n) { return /^_?(export|hydrate)State$/.test(n); } },
        { id: 'inject', title: '注入', why: '把段落拼进提示词', test: function (m, n) { return m === 'engine-injection-pipeline.js' || /inject/i.test(n); } },
        { id: 'trim', title: '裁剪', why: '按预算丢东西', test: function (m, n) { return /trim|prune|enforce|compress/i.test(n); } },
        { id: 'allocate', title: '分配', why: '算出该给多少', test: function (m, n) { return /^allocat/i.test(n); } }
    ];
    function ringOf(module, name) {
        for (var i = 0; i < BUDGET_RINGS.length; i++) if (BUDGET_RINGS[i].test(module, name)) return BUDGET_RINGS[i].id;
        return 'unclaimed';
    }
    function budgetSection(l, clusterKey) {
        var c = objOf((objOf(l.clusters) || {})[clusterKey]) || {};
        var liveMap = objOf(l.modulesLive);
        var hasLive = !!(liveMap && typeof liveMap === 'object');
        var acc = {};
        function bucket(ring) {
            var b = acc[ring];
            if (!b) b = acc[ring] = { ring: ring, live: 0, dead: 0, testOnly: 0, names: [] };
            return b;
        }
        function push(ring, kind, module, name) {
            var b = bucket(ring);
            b[kind] += 1;
            if (kind !== 'live') b.names.push(name);
        }
        listOf(c.modules).forEach(function (m) {
            var mod = textOf(m);
            if (hasLive && Object.prototype.hasOwnProperty.call(liveMap, mod)) {
                listOf(liveMap[mod]).forEach(function (n) { push(ringOf(mod, textOf(n)), 'live', mod, textOf(n)); });
            }
        });
        listOf(c.dead).forEach(function (r) { push(ringOf(textOf(r.module), textOf(r.name)), 'dead', textOf(r.module), textOf(r.name)); });
        listOf(c.testOnly).forEach(function (r) { push(ringOf(textOf(r.module), textOf(r.name)), 'testOnly', textOf(r.module), textOf(r.name)); });
        var rows = BUDGET_RINGS.map(function (r) { return r.id; }).concat(['unclaimed']).map(function (id) {
            var b = acc[id] || { ring: id, live: 0, dead: 0, testOnly: 0, names: [] };
            var meta = null;
            BUDGET_RINGS.forEach(function (r) { if (r.id === id) meta = r; });
            var state;
            /* 缺席不许读成否定：本簇里根本没有这一环的模块 ⇒ 说认不出，不说断。 */
            if (b.live === 0 && b.dead === 0 && b.testOnly === 0) state = 'absent';
            else if (!hasLive) state = 'unknown';
            else if (b.dead === 0 && b.live > 0) state = 'wired';
            else if (b.live > 0 && b.dead > 0) state = 'half';
            else if (b.dead > 0 && b.testOnly > 0) state = 'contract-only';
            else if (b.dead > 0) state = 'broken';
            else state = 'contract-only';
            return {
                ring: meta ? meta.title : '未归环',
                id: id,
                state: state,
                live: b.live,
                dead: b.dead,
                testOnly: b.testOnly,
                names: b.names.join(' / '),
                note: state === 'wired' ? ((meta ? meta.why : '认不出的名字') + '：这一环有人在用')
                    : state === 'half' ? ((meta ? meta.why : '') + '：有点亮的、也有零调用点的 —— 这一环只接了一半')
                        : state === 'broken' ? ('整环零调用点：' + (meta ? meta.why : '') + '在功能上没在跑')
                            : state === 'contract-only' ? '只有测试在引用：有契约，生产上没人调'
                                : state === 'unknown' ? '账本没给模块活跃度：读不到，不许当断'
                                    : '本簇里没有这一环的模块：空不等于断'
            };
        });
        var count = function (s) { return rows.filter(function (r) { return r.state === s; }).length; };
        var unclaimed = acc.unclaimed || null;
        var half = rows.filter(function (r) { return r.state === 'half' || r.state === 'broken'; });
        return {
            rows: rows,
            wired: count('wired'),
            half: count('half') + count('broken'),
            unclaimed: unclaimed ? unclaimed.names.length : 0,
            text: '本簇按「分配 → 裁剪 → 注入」三环读：'
                + rows.filter(function (r) { return r.state === 'wired'; }).map(function (r) { return r.ring; }).join(' / ') + ' 有人在用；'
                + (half.length
                    ? '断在半路的是 ' + half.map(function (r) { return r.ring + '（' + r.state + '：' + (r.names || '') + '）'; }).join('、') + '。'
                    : '没有半断的环。')
                + (rows.filter(function (r) { return r.state === 'wired' && r.testOnly > 0; }).length
                    ? '还需要点名：' + rows.filter(function (r) { return r.state === 'wired' && r.testOnly > 0; })
                        .map(function (r) { return r.ring + ' 这一环有人在用，但 ' + r.names + ' 只有测试在调（有契约、生产上没走这里）'; }).join('；') + '。'
                    : '')
                + (unclaimed ? '另有 ' + unclaimed.names.length + ' 个名字归不进任何一环：' + unclaimed.names.join(' / ')
                    + ' —— 认不出就列出来，不静默塞进注入环。' : '')
                + ' 为什么这一栏不能只看死方法条数：一条零调用点在这里代表的是「这条链少了一环」，'
                + '而不是「这个零件多余了」—— 处置方向刚好相反。'
                + ' ★ 账本只能说明「有没有人调用」：本包修掉的另一类缺陷（plan 里没有 maxChars，'
                + '`length > undefined` 恒假、截断分支从未执行）在这里一个字都看不出来，'
                + '那种缺陷要靠行为测试，不靠这张表。'
        };
    }
    /* ⑨ 页面簇体检：这个簇的「零死方法」是**结构**决定的，不是质量证明。
     *   玩家页的方法正好只有两个：read（渲染读数）和 run（处理动作），注册表按 id 调这两个口，
     *   所以「有人调用」在页面模块上几乎自动成立 —— 本簇 47 个模块 / 94 个定义 / 零调用点 0 条，
     *   这个 0 只说明「页面都接上了」，不说明「页面都读得对」。
     *   真正会坏的四件事账本都看不见：①页面没在注册表里（点了按钮没反应）；
     *   ②read 在拿不到引擎时没有四态兜底（白屏而不是 absent）；
     *   ③页面自己去读盘（在宿主里根本没有 fs）；④read 只回空 notes。
     *   所以这一栏把「形态」和「注册」摆出来，并把「已注册」交给宿主注入 —— 页面不读盘。
     *   认不出（没给注册表 / 没给活跃度）时说 unknown，不说「没登记」。 */
    function clinicSection(l, clusterKey, env) {
        var c = objOf((objOf(l.clusters) || {})[clusterKey]) || {};
        var e = objOf(env) || {};
        var liveMap = objOf(l.modulesLive);
        var hasLive = !!(liveMap && typeof liveMap === 'object');
        var hasReg = Array.isArray(e.pageRegistry);
        var regList = hasReg ? listOf(e.pageRegistry).map(textOf) : [];
        var deadByMod = {};
        listOf(c.dead).forEach(function (r) { var m = textOf(r.module); deadByMod[m] = (deadByMod[m] || 0) + 1; });
        var rows = listOf(c.modules).map(function (x) {
            var m = textOf(x);
            var live = hasLive && Object.prototype.hasOwnProperty.call(liveMap, m) ? listOf(liveMap[m]).map(textOf) : null;
            var dead = deadByMod[m] || 0;
            var state;
            if (!live) state = 'unknown';
            else if (live.length === 2 && live.indexOf('read') >= 0 && live.indexOf('run') >= 0 && dead === 0) state = 'standard';
            else state = 'extra';
            var reg = hasReg ? (regList.indexOf(m) >= 0 ? 'registered' : 'missing') : 'unknown';
            return {
                module: m,
                shape: state,
                registered: reg,
                live: live ? live.length : -1,
                dead: dead,
                note: state === 'unknown' ? '没有这个模块的活跃度读数'
                    : state === 'standard' ? '形态标准（read + run 两个口都有人调）'
                        : ('形态不标准：' + (live || []).join(' / ') + (dead ? '，另有 ' + dead + ' 条零调用点' : ''))
                    + (reg === 'missing' ? '；注册表里没有它 —— 已交付但点不到'
                        : reg === 'unknown' ? '；宿主没交注册表，登记状态读不到' : '')
            };
        });
        var missing = rows.filter(function (r) { return r.registered === 'missing'; });
        var standard = rows.filter(function (r) { return r.shape === 'standard'; });
        return {
            rows: rows,
            standard: standard.length,
            missing: missing.length,
            total: rows.length,
            text: '本簇 ' + rows.length + ' 个模块 / ' + numOf(c.definitions) + ' 个方法定义 / 零调用点 '
                + listOf(c.dead).length + ' 条。'
                + '这个 0 先要打个折扣：玩家页的方法正好就是 read / run 两个，注册表按 id 调这两个口，'
                + '「有人调用」在这类模块上几乎自动成立 —— 它只能说明「页面都接上了」，'
                + '不能说明「页面都读得对」。'
                + '形态标准的有 ' + standard.length + ' / ' + rows.length + ' 个。'
                + (hasReg
                    ? (missing.length ? '没登记的有 ' + missing.length + ' 个（点了按钮没反应）：' + missing.map(function (r) { return r.module; }).join(' / ') + '。'
                        : '注册表覆盖 ' + (rows.length - missing.length) + ' / ' + rows.length + '：每个页面模块都在表里。')
                    : '宿主没有交注册表（env.pageRegistry）：登记状态读不到 —— 不是「都没登记」。')
                + ' 真正会坏的事这一栏也测不到，得看测试：页面拿不到引擎时有没有四态兜底（absent / empty / error）、'
                + '页面有没有偷偷读盘（宿主里没有 fs）、read 是不是只回空 notes。'
        };
    }
    /* ⑩ 可测面覆盖：这个工具看不见的模块有多少个。
     *   ★ 本仓有大量模块是**函数式导出**（顶部 `function xxx()` / `const xxx = () =>`），
     *   而本扫描器只认「行首 2+ 空白的 name(…) { / name: function」这种类方法定义。
     *   这些模块在账本里定义数为 0、活方法为 0 —— 那个 0 是**失明**，不是坏死。
     *   没有这一栏，整仓会被读成「428 个模块没人用」；有了这一栏，读数变成
     *   「有多少模块落在这把尺子量不到的地方」—— 那是下一把尺子的事（B4 接线审计 / 自检面）。 */
    function coverageSection(l) {
        var defsMap = objOf(l.modulesDefs);
        var liveMap = objOf(l.modulesLive);
        if (!(defsMap && typeof defsMap === 'object')) {
            return {
                measurable: null, opaque: null, total: null,
                text: '这份账本没带 modulesDefs（口径 @1 / @2）：分不出「零方法」与「零活跃」，'
                    + '因此也不能说本簇有多少模块落在尺子之外 —— 缺读数时不报 0，报认不出。'
            };
        }
        var mods = Object.keys(defsMap).sort();
        var opaqueList = mods.filter(function (m) { return numOf(defsMap[m]) === 0; });
        var measurable = mods.length - opaqueList.length;
        return {
            measurable: measurable,
            opaque: opaqueList.length,
            total: mods.length,
            opaqueList: opaqueList,
            text: '全仓 ' + mods.length + ' 个模块里，本工具**量得到**的 ' + measurable + ' 个，'
                + '量不到的 ' + opaqueList.length + ' 个（定义数 0：函数式导出模块，本扫描器不认这种定义）。'
                + '这 ' + opaqueList.length + ' 个的「零活方法」不能当休眠读 —— 那是失明，不是坏死；'
                + '它们要靠另一把尺（接线审计 B4 / 自检面 / 导出面探针），不能靠这张账本。'
                + '反过来也要说清：量得到的 ' + measurable + ' 个模块里的死方法数是可信的，'
                + '因为那一类定义确实被逐个点了名。'
        };
    }
    /* ⑪ 注册表收口（双向）：登记了的，账本认不认得它。
     *   ★ 碰撞点：注册表（player-page-registry.js）登记要加载哪些文件，账本扫的是**磁盘上真有的**
     *   .js。两者对不上就是两种不同的坏：
     *     · 账本认得、注册表没登记 ⇒ 页面在，但玩家点不到（clinicSection 的 missing）；
     *     · 注册表登记、账本里没这个文件 ⇒ 登记了一个不存在（或不是扫描面）的文件，加载时必然 null，
     *       而且这种空登记会让「36 项都在」这种总数看起来完备 —— 数字对了，东西没了。
     *   页面自己不能读盘，所以这里只做**账本侧反查**：登记的每个文件名是不是账本认识的键。 */
    function closureSection(l, env) {
        var e = objOf(env) || {};
        var defsMap = objOf(l.modulesDefs);
        if (!Array.isArray(e.pageRegistry)) {
            return { rows: [], declared: null, unresolved: null, text: '宿主没有交注册表（env.pageRegistry）：双向收口算不了 —— 缺读数时不报 0，报认不出。' };
        }
        if (!(defsMap && typeof defsMap === 'object')) {
            return { rows: [], declared: e.pageRegistry.length, unresolved: null, text: '这份账本没带 modulesDefs：没有「仓里有哪些文件」这一侧，登记项无法反查。' };
        }
        var rows = listOf(e.pageRegistry).map(function (f) {
            var name = textOf(f);
            var known = Object.prototype.hasOwnProperty.call(defsMap, name);
            return {
                file: name,
                state: known ? 'resolved' : 'dangling',
                defs: known ? numOf(defsMap[name]) : '—',
                note: known ? (numOf(defsMap[name]) === 0 ? '账本认得它，但它是函数式导出（本口径看不见）' : '账本认得它')
                    : '登记了，但账本里根本没有这个文件：加载时必然 null（不是扫描面 / 文件已改名）'
            };
        });
        var dangling = rows.filter(function (r) { return r.state === 'dangling'; });
        return {
            rows: rows,
            declared: rows.length,
            unresolved: dangling.length,
            text: '注册表登记 ' + rows.length + ' 个文件，账本认得 ' + (rows.length - dangling.length) + ' 个'
                + (dangling.length
                    ? '；**对不上的 ' + dangling.length + ' 个**：' + dangling.map(function (r) { return r.file; }).join(' / ')
                        + ' —— 登记了一个账本里没有的文件，加载时取到 null，而总数看起来仍然是满的。'
                    : '；没有一个悬空登记。')
                + ' 双向还得配 clinicSection 那一侧看：哪几个页面模块在账本里、但注册表没登记（玩家点不到）。'
        };
    }
    /* ⑦ 口径与局限：这一栏是这一页存在的理由，不能省。 */
    function scopeSection(l) {
        var scope = textOf(l.scope);
        var ver = textOf(l.index_version);
        return {
            text: '口径（账本自带，页面不改写）：' + (scope || '（账本未声明口径 —— 这份账本不可信）')
                + ' 版本锚 v' + (ver || 'unknown') + '。'
                + '与审计「376 个死方法」的差额来自档位划分：审计把「仅测试引用」并入死代码，本工具单列一档；'
                + '两个数字都在，但不能互相替代 —— 想知道「删掉安全吗」要看的是本页的四档，不是那个总数。'
                + '「仅测试引用」这一档只认**属性访问**（`mod.x`）与**调用形状**（`x(`）：测试里用正则或断言消息'
                + '提到名字不算引用 —— 否则写一条守卫就能把死方法改成活的（本工具自己踩过这个坑）。'
                + '兜底桶 other 里的条目按条判、按条核对，不参与「整簇判完」的要求：它是十字路口不是簇，'
                + '对它要求整桶判完等于禁止任何增量判。'
        };
    }

    function buildView(env) {
        var e = objOf(env) || {};
        var l = ledgerOf(e);
        if (!l) {
            return {
                face: 'absent',
                text: '宿主没有交死方法账本（env.ledger 与 globalThis.LonShaDeadMethodLedger 都没有）：读不到账本，不是「没有死方法」。账本由 tools/scan_dead_methods.mjs --write 生成。',
                sections: {}, totals: null
            };
        }
        var clusters = objOf(l.clusters) || {};
        var clusterKey = textOf(e.cluster) || 'memory-organs';
        if (!objOf(clusters[clusterKey])) {
            return {
                face: 'error',
                text: '账本里没有簇「' + clusterKey + '」：认不出这个簇名，不等于这一簇干净。手上的簇是：'
                    + Object.keys(clusters).join(' / ') + '。',
                sections: {}, totals: objOf(l.totals), blockers: ['unknown-cluster']
            };
        }
        if (!textOf(l.scope)) {
            return {
                face: 'error',
                text: '账本没有 scope 声明：无法确认这份数字是按哪套口径扫出来的（缺口径的账本不许当读数）。',
                sections: {}, totals: objOf(l.totals), blockers: ['scope-missing']
            };
        }
        var scale = scaleSection(l, clusterKey);
        var dead = deadSection(l, clusterKey);
        var testOnly = testOnlySection(l, clusterKey);
        var live = liveSection(l, clusterKey);
        var disp = dispositionSection(l, e, clusterKey);
        var gap = gapSection(l, e, clusterKey);
        var budget = budgetSection(l, clusterKey);
        var clinic = clinicSection(l, clusterKey, e);
        var cover = coverageSection(l);
        var closure = closureSection(l, e);
        var probe = probeSection(l, e, clusterKey);
        var scope = scopeSection(l);
        var notes = [
            scale.text,
            live.text,
            dead.text,
            testOnly.text,
            disp.text,
            gap.text,
            budget.text,
            clinic.text,
            cover.text,
            closure.text,
            probe.text,
            scope.text
        ];
        return {
            face: 'ok',
            cluster: clusterKey,
            clusterTitle: CLUSTER_TITLE[clusterKey] || clusterKey,
            totals: objOf(l.totals),
            sections: { scale: scale, live: live, dead: dead, testOnly: testOnly, disposition: disp, gap: gap, budget: budget, clinic: clinic, coverage: cover, closure: closure, probe: probe, scope: scope },
            summary: {
                modules: listOf((clusters[clusterKey] || {}).modules).length,
                definitions: numOf((clusters[clusterKey] || {}).definitions),
                dead: dead.total,
                testOnly: testOnly.total,
                constructorExcluded: numOf((clusters[clusterKey] || {}).constructorExcluded),
                dormant: live.dormant,
                pendingDisposition: disp.pending,
                gaps: gap.gapCount,
                budgetWired: budget.wired,
                budgetHalf: budget.half,
                budgetUnclaimed: budget.unclaimed,
                clinicStandard: clinic.standard,
                clinicMissing: clinic.missing,
                opaque: live.opaque,
                measurable: cover.measurable,
                opaqueTotal: cover.opaque,
                registryDeclared: closure.declared,
                registryDangling: closure.unresolved,
                probeState: probe.state
            },
            notes: notes,
            text: notes.join('\n')
        };
    }

    var PAGES = {
        Q48: {
            id: 'Q48',
            title: '死方法账本（按簇）',
            plan: 'L30-CA12',
            engine: { global: 'LonShaDeadMethodPage', part: 'buildView', file: 'dead-method-page.js' },
            read: function (env) {
                var kit = env.kit;
                var e = objOf(env) || {};
                var l = ledgerOf(e);
                if (!l) return kit.blank('absent', this.title, '宿主没有交死方法账本：读不到账本，不是「没有死方法」。');
                var view = buildView(e);
                if (view.face !== 'ok') return kit.blank(view.face === 'error' ? 'error' : view.face, this.title, view.text);
                var s = view.sections;
                return kit.page({
                    title: this.title + '·' + view.clusterTitle,
                    kpis: [
                        { label: '本簇零调用点', value: String(view.summary.dead) },
                        { label: '整模块休眠', value: String(view.summary.dormant) },
                        { label: '仅测试引用', value: String(view.summary.testOnly) },
                        { label: '未判处置', value: String(view.summary.pendingDisposition) }
                    ],
                    sections: [
                        { kind: 'note', title: '怎么读这一页', text: s.scale.text },
                        { kind: 'table', title: '规模（本簇 / 全仓）', columns: [{ key: 'what', label: '项' }, { key: 'cluster', label: '本簇' }, { key: 'all', label: '全仓' }, { key: 'note', label: '口径' }], rows: s.scale.rows, emptyText: s.scale.text },
                        { kind: 'note', title: '模块活跃度（有读无写会读到空）', text: s.live.text },
                        { kind: 'table', title: '模块活跃度', columns: [{ key: 'module', label: '模块' }, { key: 'state', label: '状态' }, { key: 'live', label: '活方法' }, { key: 'dead', label: '死方法' }, { key: 'note', label: '说明' }], rows: s.live.rows, emptyText: s.live.text },
                        { kind: 'note', title: '零调用点（dead）', text: s.dead.text },
                        { kind: 'table', title: '零调用点明细', columns: [{ key: 'module', label: '模块' }, { key: 'line', label: '行' }, { key: 'name', label: '方法' }], rows: s.dead.rows, emptyText: s.dead.text },
                        { kind: 'note', title: '仅测试引用（≠ 死）', text: s.testOnly.text },
                        { kind: 'table', title: '仅测试引用明细', columns: [{ key: 'module', label: '模块' }, { key: 'line', label: '行' }, { key: 'name', label: '方法' }], rows: s.testOnly.rows, emptyText: s.testOnly.text },
                        { kind: 'note', title: '处置（每条都要有人判过）', text: s.disposition.text },
                        { kind: 'table', title: '处置台账', columns: [{ key: 'module', label: '模块' }, { key: 'line', label: '行' }, { key: 'name', label: '方法' }, { key: 'verdict', label: '判决' }, { key: 'reason', label: '理由' }, { key: 'revivify', label: '复活条件' }, { key: 'note', label: '问题' }], rows: s.disposition.rows, emptyText: s.disposition.text },
                        { kind: 'note', title: '缺口聚合（同模块同判决 = 一个缺口）', text: s.gap.text },
                        { kind: 'table', title: '缺口聚合', columns: [{ key: 'module', label: '模块' }, { key: 'state', label: '状态' }, { key: 'gaps', label: '缺口' }, { key: 'methods', label: '死方法' }, { key: 'verdict', label: '判决' }, { key: 'names', label: '方法名' }, { key: 'note', label: '说明' }], rows: s.gap.rows, emptyText: s.gap.text },
                        { kind: 'note', title: '预算链三环（分配 → 裁剪 → 注入）', text: s.budget.text },
                        { kind: 'table', title: '预算链三环', columns: [{ key: 'ring', label: '环' }, { key: 'state', label: '状态' }, { key: 'live', label: '活' }, { key: 'dead', label: '零调用点' }, { key: 'testOnly', label: '仅测试' }, { key: 'names', label: '方法' }, { key: 'note', label: '说明' }], rows: s.budget.rows, emptyText: s.budget.text },
                        { kind: 'note', title: '页面簇体检（零死方法不等于页面都对）', text: s.clinic.text },
                        { kind: 'table', title: '页面簇体检', columns: [{ key: 'module', label: '模块' }, { key: 'shape', label: '形态' }, { key: 'registered', label: '已登记' }, { key: 'live', label: '活方法' }, { key: 'dead', label: '零调用点' }, { key: 'note', label: '说明' }], rows: s.clinic.rows, emptyText: s.clinic.text },
                        { kind: 'note', title: '可测面覆盖（本工具量不到多少模块）', text: s.coverage.text },
                        { kind: 'note', title: '注册表收口（登记的都能找到文件吗）', text: s.closure.text },
                        { kind: 'table', title: '注册表收口', columns: [{ key: 'file', label: '文件' }, { key: 'state', label: '状态' }, { key: 'defs', label: '方法定义' }, { key: 'note', label: '说明' }], rows: s.closure.rows, emptyText: s.closure.text },
                        { kind: 'note', title: '公开面可及性（宿主读数）', text: s.probe.text },
                        { kind: 'table', title: '公开面读数', columns: [{ key: 'module', label: '模块' }, { key: 'state', label: '状态' }, { key: 'surface', label: '公开面' }, { key: 'note', label: '说明' }], rows: s.probe.rows, emptyText: s.probe.text },
                        { kind: 'note', title: '口径与局限（必读）', text: s.scope.text }
                    ],
                    notes: [s.scope.text],
                    actions: [
                        { id: 'save-snapshot', label: '落盘本簇读数' }
                    ]
                });
            },
            run: function (plugin, actId, env) {
                var e = objOf(env) || {};
                var l = ledgerOf(e);
                if (!l) return Promise.resolve({ ok: false, persisted: false, reason: 'ledger-absent' });
                var view = buildView(e);
                if (view.face !== 'ok') return Promise.resolve({ ok: false, persisted: false, reason: 'not-ok', face: view.face });
                var S = storeOf();
                if (!S) return Promise.resolve({ ok: false, persisted: false, reason: 'store-absent' });
                if (!plugin) return Promise.resolve({ ok: false, persisted: false, reason: 'plugin-absent' });
                if (actId === 'save-snapshot') {
                    return Promise.resolve(S.write(plugin, 'Q48', {
                        snapshot: {
                            at: Date.now(), cluster: view.cluster,
                            modules: view.summary.modules, definitions: view.summary.definitions,
                            dead: view.summary.dead, testOnly: view.summary.testOnly,
                            constructorExcluded: view.summary.constructorExcluded,
                            dormant: view.summary.dormant, pendingDisposition: view.summary.pendingDisposition,
                            gaps: view.summary.gaps,
                            budgetWired: view.summary.budgetWired, budgetHalf: view.summary.budgetHalf,
                            clinicStandard: view.summary.clinicStandard, clinicMissing: view.summary.clinicMissing,
                            opaque: view.summary.opaque, measurable: view.summary.measurable, opaqueTotal: view.summary.opaqueTotal,
                            registryDeclared: view.summary.registryDeclared, registryDangling: view.summary.registryDangling,
                            probeState: view.summary.probeState
                        }
                    })).then(function (w) {
                        return { ok: !!w.ok, persisted: !!w.persisted, dead: view.summary.dead, write: w };
                    });
                }
                return Promise.resolve({ ok: false, persisted: false, reason: 'unknown-action' });
            }
        }
    };

    return Object.freeze({
        VERSION: VERSION,
        buildView: buildView,
        scaleSection: scaleSection,
        deadSection: deadSection,
        testOnlySection: testOnlySection,
        liveSection: liveSection,
        dispositionSection: dispositionSection,
        gapSection: gapSection,
        budgetSection: budgetSection,
        clinicSection: clinicSection,
        coverageSection: coverageSection,
        closureSection: closureSection,
        BUDGET_RINGS: BUDGET_RINGS,
        ringOf: ringOf,
        probeSection: probeSection,
        scopeSection: scopeSection,
        CLUSTER_TITLE: CLUSTER_TITLE,
        PAGES: PAGES
    });
});