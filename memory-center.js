/* ================================================================
 * memory-center.js — [v3.310.0 · M-X1] 用户侧记忆控制中心
 *
 * 【它补的是哪一格（修前实测，不是「加几个筛选框」）】
 *   第二期拓展计划 M-X1 原文：X1（v3.296.0）已交付**结构化查询能力**，但「仍主要是内核出口。
 *   用户需要一个能浏览、筛选、确认、处置记忆的统一界面」。
 *   修前实测：`evidence-query.js` 是**纯函数内核** —— `query(host, spec, opts)` 返回数据，
 *   全仓**没有任何一处**把它渲染成界面，也没有任何一处把「按角色 / 时间 / 楼层 / 来源 /
 *   状态 / 秘密级别组合筛选」的**条件**收成可保存、可回放、可再编辑的对象。
 *   （实测口径：`query(` 的调用点里，UI 侧命中 0 处；`settings-ui.js` 的浏览视图
 *   全部走 `s.graph` / `s.summary` 等**快照字段**，不是九账查询面。）
 *
 * 【本模块做什么（四件事，都不改既有面）】
 *   ① **界面模型（view model）**：`state → 查询条件 → 真查询 → 视图`。
 *      界面只渲染本模块产出的视图（`sheetHtml`），**不自行拼数据** ——
 *      这样「界面上显示的内容」与「内核真查到的内容」不可能各说一套。
 *   ② **视图状态四态分形**：`result`（有命中）/ `empty`（面可查、确实没有）/
 *      `unknown`（**判不了**：条件自相矛盾 / 翻过头 / 点了不存在的账）/
 *      `error`（**面不可用**：模块缺席 / 扫描面为空 / 被包装面抛错）。
 *      四态互不同形，且**各带具名 reason** —— 本仓最贵的老账就是把这四者压成一格。
 *   ③ **保存的是「条件」不是「结果」**：沿用 `evidence-query` 的
 *      `normalizeSpec` / `replayKeyOf` / `upsertSaved` / `removeSaved` / `replaySaved`
 *      （经 deps 注入，**本模块不另抄一份条件归一**）。存结果＝第二份证据库，本仓明令禁止。
 *   ④ **动作只「声明」，不执行**：每个动作带 `kind`（`read` / `preview` / `write`）+
 *      `handlerId` + `writes` / `undo` 三个读数，由**宿主**映射到真函数执行。
 *      内核不知道宿主有没有那支枪 —— 故 `markAvailability()` 把宿主没提供的 handler
 *      从 `write` 降级为 **`unavailable`**（不假装能用，不是静默去掉）。
 *
 * 【本模块**不做**什么（边界，必须与结论一起读）】
 *   · **零写**：不写账、不写盘、**不改入参**（`dispatch` / `buildSpec` / `sheetHtml` 全程只读）；
 *     持久化由宿主负责（本模块只产出**可序列化的条件对象** `saveState()`）。
 *   · **不做第二份条目口径**：账本结构仍归 `evidence-workbench.LEDGERS`、检索面仍归
 *     `evidence-query.FACETS`，二者经 `deps` 注入复用；本模块自己的 `UI_FIELDS` 只声明
 *     **界面字段 → 条件键**的映射，并以 `keysAligned(deps)` 与真源 `FILTERS` **逐字对账**。
 *   · **不切数据窗口**：「超过 200 条仍能分页检索」由消费面保证（`evidence-query` 直读原账
 *     全量、分页由**匹配总数**驱动）；本模块**不得**再切一次 —— 再切一次就把 X1 修掉的
 *     那条缺陷（「有 900 条」与「有 200 条」同形）原样装回来。
 *   · **不摸 window / 不读 storage**：宿主实例与账 API 全部经参数进来。
 *
 * 【三态纪律（本仓反复治理过的那一类，逐条落在这里）】
 *   · 「查不到」≠「没东西可查」≠「面坏了」≠「判不了」—— 四态各有具名 reason，不合并；
 *   · 未知键 / 未知动作名**不静默忽略**：未知动作名 ⇒ `kind:'unavailable'` 并点名；
 *   · 空字符串条件**不等于**「筛空集」：空条件即「不限」（`buildSpec` 里显式丢弃空值）。
 * ================================================================ */
(function (root) {
    'use strict';
    const CENTER_VERSION = 1;
    /** 视图状态词表（**穷尽互斥**：任何一次 dispatch 恰落一态；改此处即口径变化）。 */
    /* [P2-10 三态分离] 词表补 `loading`：修前只有 panel/result/empty/unknown/error 五态，
     *   于是「账本还没载入回来」只能落在 error（面不可用）里 —— 那是把「还在读」诬成「面坏了」。
     *   顺序即处置次序：查过了（result）> 确实没有（empty）> 还在读（loading）>
     *   判不了（unknown）> 面不可用（error）。 */
    const VIEW_STATES = Object.freeze(['panel', 'result', 'empty', 'loading', 'unknown', 'error']);
    /** 动作种类（`write` 与 `preview` 的区别是验收要的「预览不写」那一半的落点）。 */
    const ACTION_KINDS = Object.freeze(['read', 'preview', 'write', 'unavailable']);
    /** 宿主须提供的依赖面（缺哪个、缺了会怎样，由 `describe()` 逐条回答）。 */
    const REQUIRED_DEPS = Object.freeze([
        { key: 'query', why: '内核结构化查询（evidence-query.query）；缺席 => 整面不可用（error/module-absent）' },
        { key: 'normalizeSpec', why: '条件归一（**单一真源**：不许本模块另写一份）' },
        { key: 'upsertSaved', why: '保存条件（纯函数：传入旧表、返回新表）' },
        { key: 'removeSaved', why: '删除保存的条件' },
        { key: 'replaySaved', why: '回放保存的条件（用当前原账重跑）' },
        { key: 'FILTERS', why: '条件键登记表（UI 字段映射的对账基准）' },
        { key: 'LEDGERS', why: '账本登记表（查询面必给的 ledgers）' }
    ]);
    /**
     * [v3.325.0 · M3-O8] **可选**依赖面：资料页的详情与批量预览要用到
     *   事实生命周期 / 五态读面 / 换代链。它们**不进** REQUIRED_DEPS 的两个理由：
     *   ① 缺了它们时，浏览与筛选**依然可用**（把落靠能力升为硬依赖 = 把整面弄瞎）；
     *   ② REQUIRED_DEPS 的长度是既有判据锁住的（七件），往里塞一格会静默改口径。
     *   缺席时逐一给具名 reason（lifecycle-absent / versionsOf-absent），不假装可预览。
     */
    const OPTIONAL_DEPS = Object.freeze([
        { key: 'FACT_LIFECYCLE', why: '批量影响面（RULES / ACTION_SPEC 单一真源）；缺席 => batchPreview 落 unavailable/' },
        { key: 'FACT_STATE', why: '五态读面（active/superseded/revoked/disputed/unknown）；缺席 => 链上 state 列留空，不编一个 active' },
        { key: 'versionsOf', why: '换代链（fact-version.versionsOf）；缺席 => 只报 counter 浅链，不拿它冒充 versioned' },
        { key: 'factState', why: '宿主事实账读口（换代链的数据面）；缺席 => 链报 factState-absent，**不报「没有版本」**' },
        { key: 'textSource', why: '本行**真原文**读口 ref -> {ok,text,field}|{ok:false,reason}（「看原文」的落点）；缺席 => 正文退回投影面摘要并标 projection' }
    ]);
    /** 界面字段 → 条件键（**只声明映射，不另立口径**）。 */
    const UI_FIELDS = Object.freeze([
        { ui: 'ledgers', specKey: 'ledgers', label: '账本', multi: true },
        { ui: 'actor', specKey: 'actors', label: '角色 / 参与者', multi: false },
        { ui: 'status', specKey: 'statuses', label: '状态', multi: true },
        { ui: 'source', specKey: 'sources', label: '来源', multi: false },
        { ui: 'floorFrom', specKey: 'floorFrom', label: '楼层起', multi: false },
        { ui: 'floorTo', specKey: 'floorTo', label: '楼层止', multi: false },
        { ui: 'revisionFrom', specKey: 'revisionFrom', label: '修订起', multi: false },
        { ui: 'revisionTo', specKey: 'revisionTo', label: '修订止', multi: false },
        { ui: 'text', specKey: 'text', label: '正文', multi: false },
        { ui: 'hasFloor', specKey: 'hasFloor', label: '有无楼层', multi: false }
    ]);
    /** 处置动作登记表（**声明**，不执行）。`handlerId` 是宿主侧的契约键。 */
    const ACTIONS = Object.freeze([
        { id: 'row.detail', label: '证据原文与修订链', kind: 'read', writes: false, undo: false, scope: 'row' },
        { id: 'row.repair.preview', label: '修复预览', kind: 'preview', writes: false, undo: false, scope: 'row' },
        { id: 'row.revoke', label: '撤回', kind: 'write', writes: true, undo: true, scope: 'row' },
        { id: 'row.dispute', label: '标记争议', kind: 'write', writes: true, undo: true, scope: 'row' },
        { id: 'row.export', label: '导出本条', kind: 'read', writes: false, undo: false, scope: 'row' },
        { id: 'row.edit', label: '编辑正文', kind: 'write', writes: true, undo: true, scope: 'row' },
        { id: 'row.pin', label: '置顶 / 取消置顶', kind: 'write', writes: true, undo: true, scope: 'row' },
        { id: 'row.forget', label: '遗忘（可恢复）', kind: 'write', writes: true, undo: true, scope: 'row' },
        { id: 'query.save', label: '保存查询条件', kind: 'write', writes: true, undo: false, scope: 'query' },
        { id: 'query.reset', label: '清空条件', kind: 'read', writes: false, undo: false, scope: 'query' },
        { id: 'saved.replay', label: '回放', kind: 'read', writes: false, undo: false, scope: 'saved' },
        { id: 'saved.remove', label: '删除该条件', kind: 'write', writes: true, undo: false, scope: 'saved' }
    ]);
    const MAX_TEXT = 160;

    /* [P2-12 二次确认] 破坏性动作表：谁能一按就删，谁必须问第二句。
     *   为什么要有这张表而不是「面板里自己记哪些按钮危险」：面板有两处入口
     *   （行上动作按钮、撤销栈顶），各自记一份必然漂移；表只留一份，面板只读它。
     *   level 的含义写死在这里：0 不破坏 / 1 只影响自己的组织态（删条件、撤销栈顶）/
     *   2 会动正文或事实（遗忘、撤回）—— level 2 必须过两层。 */
    const CONFIRM_TTL = 15000;
    const DESTRUCTIVE = Object.freeze([
        { id: 'row.forget', label: '遗忘', level: 2, undoable: true, audit: 'forget', text: '遗忘这条记忆（可从 OpLog 恢复）' },
        { id: 'row.revoke', label: '撤回', level: 2, undoable: false, audit: 'revoke', text: '撤回这条事实（不可原地恢复，只能重新写一遍）' },
        { id: 'audit.undo', label: '撤销栈顶', level: 1, undoable: false, audit: 'audit-undo', text: '撤销栈顶一项人工操作' },
        { id: 'saved.remove', label: '删除条件', level: 1, undoable: false, audit: 'saved-remove', text: '删除这条保存的查询条件' }
    ]);

    /* ── 小工具（UI 侧归一；**不重演账本口径**） ── */
    function text(v, max) {
        const s = String(v == null ? '' : v).replace(/\s+/g, ' ').trim();
        return max ? (s.length > max ? s.slice(0, max) + '…' : s) : s;
    }
    function numOrNull(v) {
        if (v === null || v === undefined || v === '') return null;
        if (typeof v === 'boolean' || typeof v === 'object') return null;
        const n = Number(v);
        return Number.isFinite(n) ? n : null;
    }
    function esc(t) { return String(t == null ? '' : t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }
    function escAttr(t) { return esc(t).replace(/"/g, '&quot;'); }
    /** 多值字段归一（逗号 / 顿号 / 空格分隔都收）；空 ⇒ 空数组（**不筛空集**）。 */
    function splitList(v) {
        if (Array.isArray(v)) return v.map((x) => text(x, 60)).filter(Boolean);
        const s = text(v, 200);
        if (!s) return [];
        return s.split(/[,，、\s]+/).map((x) => text(x, 60)).filter(Boolean);
    }
    function strList(v) { return Array.isArray(v) ? v.map((x) => text(x, 60)).filter(Boolean) : splitList(v); }

    /** UI 字段映射与真源 `FILTERS` 对账（**映射到一个不在册的条件键即报红**）。 */
    function keysAligned(deps) {
        const filters = deps && Array.isArray(deps.FILTERS) ? deps.FILTERS : null;
        if (!filters) return { ok: false, reason: 'filters-absent', missing: UI_FIELDS.map((f) => f.specKey), extra: [] };
        const have = filters.map((f) => text(f && f.key, 40));
        const want = UI_FIELDS.map((f) => f.specKey);
        const missing = want.filter((k) => have.indexOf(k) < 0);
        const extra = have.filter((k) => want.indexOf(k) < 0);
        return { ok: missing.length === 0 && extra.length === 0, missing: missing, extra: extra, count: have.length };
    }

    /* ── 界面状态（**可序列化**：全是条件，没有一笔结果） ── */
    function blankState() {
        return {
            ledgers: [], actor: '', status: '', source: '', floorFrom: '', floorTo: '',
            revisionFrom: '', revisionTo: '', text: '', hasFloor: null,
            page: 1, pageSize: 30, sort: '', dir: 'asc', saved: [], activeSaved: '',
            /* [v3.325.0 · M3-O8] 组织轴与详情位：两者**都不是查询条件**，
             *   故不采 UI_FIELDS —— 采了会让「界面字段 ↔ 条件键」对账多出两格伪条件（B1 会报红）。 */
            profile: '', detail: '',
            /* [v3.325.0 · M3-O8] 批量选区与档位：**住在状态里**（不是每次现传）——
             *   验收原文「批量操作失败保留未完成选择」的落点：预览报出的 skipped 条仍在选区里，
             *   待用户处置，不静默丢弃。 */
            selection: [], batchAction: ''
        };
    }
    /**
     * 状态归一：接受任意形态（含从宿主存档读回来的旧状态），产出**同形状**的状态。
     *   空值一律归零（`''` / `null`），因为「空条件 = 不限」而不是「筛空集」。
     */
    function loadState(raw) {
        const src = (raw && typeof raw === 'object' && !Array.isArray(raw)) ? raw : {};
        const st = blankState();
        st.ledgers = strList(src.ledgers);
        st.actor = text(src.actor, 60);
        st.status = text(src.status, 60);
        st.source = text(src.source, 60);
        const ff = numOrNull(src.floorFrom), ft = numOrNull(src.floorTo);
        st.floorFrom = ff === null ? '' : String(ff);
        st.floorTo = ft === null ? '' : String(ft);
        const rf = numOrNull(src.revisionFrom), rt = numOrNull(src.revisionTo);
        st.revisionFrom = rf === null ? '' : String(rf);
        st.revisionTo = rt === null ? '' : String(rt);
        st.text = text(src.text, 80);
        st.hasFloor = (src.hasFloor === true || src.hasFloor === 'true') ? true
            : ((src.hasFloor === false || src.hasFloor === 'false') ? false : null);
        const pg = numOrNull(src.page);
        st.page = pg === null || pg < 1 ? 1 : Math.floor(pg);
        const ps = numOrNull(src.pageSize);
        st.pageSize = ps === null || ps < 1 ? 30 : Math.min(200, Math.floor(ps));
        st.sort = text(src.sort, 40);
        st.dir = (src.dir === 'desc') ? 'desc' : 'asc';
        st.saved = Array.isArray(src.saved) ? src.saved.slice(0, 50) : [];
        st.activeSaved = text(src.activeSaved, 200);
        st.profile = text(src.profile, 80);      /* [v3.325.0 · M3-O8] 组织轴（资料页 key） */
        st.detail = text(src.detail, 80);        /* 详情位（行 ref） */
        st.selection = Array.isArray(src.selection) ? src.selection.map((x) => text(x, 80)).filter(Boolean).slice(0, 200) : [];
        st.batchAction = text(src.batchAction, 40);
        return st;
    }
    /** 保存状态：只吐**条件**（本模块不写盘，宿主拿它去存）。 */
    function saveState(state) {
        const st = loadState(state);
        return {
            version: CENTER_VERSION,
            ledgers: st.ledgers.slice(), actor: st.actor, status: st.status, source: st.source,
            floorFrom: st.floorFrom, floorTo: st.floorTo,
            revisionFrom: st.revisionFrom, revisionTo: st.revisionTo,
            text: st.text, hasFloor: st.hasFloor,
            page: st.page, pageSize: st.pageSize, sort: st.sort, dir: st.dir,
            saved: st.saved.slice(), activeSaved: st.activeSaved,
            /* [v3.325.0 · M3-O8] 组织轴与详情位随状态一起存：重开后「刚才看到哪张资料页 / 哪条详情」还在。 */
            profile: st.profile, detail: st.detail,
            selection: st.selection.slice(), batchAction: st.batchAction
        };
    }

    /** 界面状态 → 查询条件（**空值丢弃**；多值字段拆列表）。 */
    function buildSpec(state) {
        const st = loadState(state);
        const spec = {};
        if (st.ledgers.length) spec.ledgers = st.ledgers.slice();
        const actors = splitList(st.actor); if (actors.length) spec.actors = actors;
        const statuses = splitList(st.status); if (statuses.length) spec.statuses = statuses;
        const sources = splitList(st.source); if (sources.length) spec.sources = sources;
        const ff = numOrNull(st.floorFrom); if (ff !== null) spec.floorFrom = ff;
        const ft = numOrNull(st.floorTo); if (ft !== null) spec.floorTo = ft;
        const rf = numOrNull(st.revisionFrom); if (rf !== null) spec.revisionFrom = rf;
        const rt = numOrNull(st.revisionTo); if (rt !== null) spec.revisionTo = rt;
        if (st.text) spec.text = st.text;
        if (st.hasFloor === true || st.hasFloor === false) spec.hasFloor = st.hasFloor;
        return spec;
    }

    /**
     * 视图状态判定（**四态 + 具名 reason**，纯函数）。
     *   优先级即处置次序：面不可用 > 判不了 > 有命中 > 确实没有。
     */
    function viewOfOf(q, st, deps) {
        if (!q || typeof q !== 'object') return { view: 'error', reason: 'no-result' };
        /* ① 面不可用：扫描面为空（九账全取不到）——这不是「查不到」，是「没东西可查」。 */
        const cov = q.coverage || {};
        const counts = cov.counts || {};
        if (q.total === 0 && (counts.ok || 0) === 0) {
            /* [P2-10 三态分离] 这一档**保持原判**：九账全取不到 => error/scan-surface-absent。
             *   为什么不做成「全 state-missing 就自动判加载中」：那会把「宿主根本没接上状态」
             *   也读成「马上就好」，等于给真故障发一张免责单。是不是还在读，只有宿主知道 ——
             *   见 dispatch 的 opts.pending。 */
            return { view: 'error', reason: 'scan-surface-absent' };
        }
        /* ② 判不了：条件自相矛盾（区间反转，内核按空集但不静默交换）。 */
        if (q.state === 'inverted-range') return { view: 'unknown', reason: 'inverted-range' };
        /* ③ 判不了：翻过头（内核不回落第一页）。 */
        if (q.pageOutOfRange) return { view: 'unknown', reason: 'page-out-of-range' };
        /* ④ 判不了：用户点了登记表里没有的账（条件里有一个不认识的账本 id）。 */
        const want = Array.isArray(q.spec && q.spec.ledgers) ? q.spec.ledgers : [];
        if (want.length) {
            const known = Array.isArray(deps && deps.LEDGERS) ? deps.LEDGERS.map((l) => text(l && l.id, 40)) : [];
            const bad = want.filter((id) => known.indexOf(id) < 0);
            if (bad.length) return { view: 'unknown', reason: 'unknown-ledger', detail: bad };
        }
        /* ⑤ 有命中。 */
        if (q.total > 0) return { view: 'result', reason: '' };
        /* ⑥ 面可查、确实没有 —— 这是**真读数**，不是错误。 */
        return { view: 'empty', reason: 'no-match' };
    }

    /**
     * [P2-2] 结果跳转的**纯定位面**：从结果行的 ref 找到它所属的账与行，并说出跳不到为什么。
     *   不另立第九账到某个独立视图的玄学映射：本控制中心就是九账结果的所属视图，
     *   行上 `data-ledger` + `data-ref` 是来源键，跳到此面并点亮该行才是可复算的落点。
     *   `reason` 穷尽为 ok / bad-ref / unknown-ledger / not-on-page / ledger-absent，
     *   失败一律给具名原因，绝不把「跳不到」伪装成「这条不存在」。
     */
    function rowJumpFace(face, ref) {
        const s = String(ref == null ? '' : ref);
        const f = face || {};
        const out = {
            kind: 'memory-center-row-jump', ref: s, found: false,
            ledger: '', ledgerLabel: '', view: text(f.view || 'panel', 40),
            reason: 'bad-ref', rowIndex: -1, note: ''
        };
        if (!s || s.indexOf(':') <= 0) {
            out.note = '引用键须为「账id:条id」，空键或不带冒号都不猜。';
            return out;
        }
        const id = s.slice(0, s.indexOf(':'));
        out.ledger = text(id, 40);
        const rows = Array.isArray(f.rows) ? f.rows : [];
        const cov = ((f.query || {}).coverage || {}).ledgers || {};
        const led = cov[out.ledger] || {};
        const known = Array.isArray(f.ledgers) ? f.ledgers : [];
        const registered = !known.length || known.indexOf(out.ledger) >= 0;
        if (!registered) { out.reason = 'unknown-ledger'; out.note = '引用键里的账不在九账登记表，不能跳。'; return out; }
        if (led.state === 'absent') { out.reason = 'ledger-absent'; out.note = '这本账取不到（模块缺席 / 状态没接上），不能跳。'; return out; }
        const hit = rows.findIndex((r) => text(r && r.ref, 180) === s);
        if (hit < 0) {
            out.reason = 'not-on-page';
            out.note = '该条不在当前页（可能翻页或条件变过）—— 不等于这笔账里没有它。';
            const cand = rows.find((r) => r && text(r && r.ledger, 40) === out.ledger);
            if (cand) out.ledgerLabel = text(cand.ledgerLabel, 40);
            return out;
        }
        const row = rows[hit];
        out.found = true;
        out.reason = 'ok';
        out.ledger = text(row.ledger, 40) || out.ledger;
        out.ledgerLabel = text(row.ledgerLabel, 40);
        out.rowIndex = hit;
        out.note = '已定位到本页所属账与行；跳转只点亮行，不改条件、不写任何账。';
        return out;
    }
    /**
     * 组装一次视图（**只读**：不动任何入参）。
     * @param {object} deps 依赖面（见 REQUIRED_DEPS；缺 `query` ⇒ 直接 error/module-absent）
     * @param {object} state 界面状态
     * @param {object} [opts] { host, apis, availableHandlers?:[], now?:number }
     */
    function dispatch(deps, state, opts) {
        const o = opts || {};
        const st = loadState(state);
        const d = (deps && typeof deps === 'object') ? deps : {};
        const base = {
            version: CENTER_VERSION, state: st, spec: buildSpec(st),
            rows: [], memoryRows: [], actions: [], saved: [], pager: { page: st.page, pageSize: st.pageSize, pages: 0, total: 0 },
            /* [P2-2] 账登记表 id 只作**定位面判据**，不是查询条件，也不进 UI_FIELDS。 */
            ledgers: Array.isArray(d.LEDGERS) ? d.LEDGERS.map((x) => text(x && x.id, 40)).filter(Boolean) : [],
            /* [v3.325.0 · M3-O8] 三格新增（**恒定键面**：缺席面与在场产出逐字同键） */
            profiles: null, detailFace: null, revisionChain: null, selection: [],
            notes: [], uiFields: UI_FIELDS.map((f) => ({ ui: f.ui, label: f.label, value: st[f.ui] }))
        };
        /* [P2-10 三态分离] 「读取中」是第三态，但**只能由宿主显式声明**（opts.pending === true）：
         *   修前没有这一态，宿主在账本还没载入回来时只能渲染出一个 error 面 ——
         *   玩家看到「面不可用」会去修面，而实际只需要等一等。
         *   为什么不由内核自己从 coverage 猜：九账全 state-missing 既可能是「马上就好」，
         *   也可能是「宿主压根没接上状态」，内核猜错任何一边都是把一种处境说成另一种。 */
        if (o.pending === true) {
            base.view = 'loading';
            base.reason = 'ledgers-not-ready';
            base.notes.push('账本还没载入回来（宿主声明 pending）=> 报 loading：**既不报空、也不报错**');
            return base;
        }
        if (typeof d.query !== 'function') {
            base.view = 'error';
            base.reason = 'module-absent';
            base.notes.push('结构化查询内核不在场（evidence-query.query 未注入）=> 报 error/module-absent，**不报空数据**');
            return base;
        }
        let q;
        try {
            q = d.query(o.host, base.spec, {
                ledgers: Array.isArray(d.LEDGERS) ? d.LEDGERS : [],
                apis: o.apis,
                page: st.page, pageSize: st.pageSize,
                sort: st.sort || undefined, dir: st.dir
            });
        } catch (_e) {
            base.view = 'error';
            base.reason = 'thrown';
            base.notes.push('查询内核抛错 => 报 error/thrown（不把「抛了」读成「没有」）');
            return base;
        }
        const v = viewOfOf(q, st, d);
        base.view = v.view;
        base.reason = v.reason;
        if (v.detail) base.detail = v.detail;
        base.query = q;
        base.rows = Array.isArray(q.rows) ? q.rows : [];
        /* [L13-O2] 角色记忆正文不属于九账证据投影；由 memory-organs 的 owner slot
         * 单独读出，避免把 UI 拼出的副本混入 evidence-query 的事实口径。 */
        base.memoryRows = Array.isArray(o.memoryRows) ? o.memoryRows.map((x) => ({
            ref: text(x && x.ref, 180), ledger: 'char-mem', ledgerLabel: '角色记忆',
            title: text(x && x.title, MAX_TEXT), detail: text(x && x.detail, MAX_TEXT),
            status: text(x && x.status, 20), floor: numOrNull(x && x.floor), updatedFloor: numOrNull(x && x.updatedFloor),
            source: 'charMem', revision: numOrNull(x && x.revision), revisionKnown: true,
            actors: Array.isArray(x && x.actors) ? x.actors : [], text: text(x && x.text, 200),
            masked: false, scope: null, memory: true, memoryItem: x && x.memoryItem ? x.memoryItem : null
        })).filter((x) => x.ref) : [];
        base.selection = st.selection.slice();
        base.pager = { page: q.page, pageSize: q.pageSize, pages: q.pages, total: q.total, outOfRange: q.pageOutOfRange === true };
        base.saved = Array.isArray(st.saved) ? st.saved : [];
        base.actions = resolveActions(d, o.availableHandlers);
        /* ── [v3.325.0 · M3-O8] 组织层：资料页 ──
         *   只在有命中时算（空结果白扫没有意义，且会把「无命中」写成「零张资料页」）。
         *   命中但归类为空（没参与者、没楼层、账也不在事件表）⇒ 仍产出读数，并如实说没有可归类项。 */
        base.profiles = (base.view === 'result')
            ? buildProfiles(base.rows, { kinds: o.profileKinds })
            : { kind: 'memory-center-profiles', total: 0, count: 0, kinds: PROFILE_KINDS.slice(),
                bucketSize: TIME_BUCKET, pages: [], personCount: 0, technicalCount: 0,
                note: '无命中 => 无资料页（不是「归不了类」）' };
        /* ── 详情与修订链：`state.detail` 指到**本页**才产出；指到别页 / 不存在的 ref ⇒ 具名说明，
         *   不得渲染一张空详情（那与「这条没有任何证据」同形）。 */
        if (st.detail) {
            const dhit = base.rows.filter((r) => text(r && r.ref, 80) === st.detail)[0] || null;
            if (dhit) {
                /* 「看原文」的取数：优先调用方显式给的 textSource，其次 deps 里那一个。
                 *   取不到 **不抛**，落成具名读数（sourceFailed / sourceReason），不让“取不到”看着像“没有”。 */
                const srcFn = (typeof o.textSource === 'function') ? o.textSource
                    : ((typeof d.textSource === 'function') ? d.textSource : null);
                let src = null;
                if (srcFn) { try { src = srcFn(dhit.ref, dhit); } catch (_e) { src = { ok: false, reason: 'source-thrown' }; } }
                base.detailFace = detailOf(dhit, { fullText: o.fullText, source: src });
                base.revisionChain = revisionChain(dhit.ref, d, { row: dhit, state: o.factState, subject: o.subject, predicate: o.predicate });
            } else {
                base.detailNote = '详情位指到「' + st.detail + '」，但该条**不在本页**（翻页 / 条件变过）=> 不渲染空详情（「不在本页」不等于「这条不存在」）';
            }
        }
        /* 批量预览：选区**默认取自状态**（故「失败后未完成选择还在」是可验的）；调用方显式传
         *   `o.batchSelection` 时以其为准（判据要对「拿哪份选区算」取证）。 */
        const bsel = o.batchSelection ? o.batchSelection : { action: st.batchAction, refs: st.selection };
        base.batch = (bsel && ((bsel.refs && bsel.refs.length) || bsel.action)) ? batchPreview(base, bsel, d) : null;
        base.notes.push('本面直读原账**全量**、分页由匹配总数驱动（' + (q.coverage && q.coverage.summaryBypassed ? 'summaryBypassed=true' : 'summaryBypassed=未知') + '）—— 超过 200 条的历史记录仍能翻到');
        if (Array.isArray(q.droppedKeys) && q.droppedKeys.length) base.notes.push('未登记的条件键被丢弃：' + q.droppedKeys.join('、'));
        return base;
    }

    /**
     * 动作可用性判定：宿主没提供的 handler ⇒ `kind:'unavailable'`（**不假装能用**）。
     *   `availableHandlers` 未给（undefined）⇒ 视为「宿主尚未声明」，全部按**声明的 kind** 原样给出
     *   并附 `declaredOnly:true` —— 因为「我没问」与「宿主说没有」是两件事（本仓老账）。
     */
    function resolveActions(deps, availableHandlers) {
        const declared = Array.isArray(availableHandlers) ? availableHandlers.map(String) : null;
        const out = [];
        for (const a of ACTIONS) {
            const row = {
                id: a.id, label: a.label, kind: a.kind, writes: a.writes, undo: a.undo, scope: a.scope,
                handlerId: a.id, declaredKind: a.kind, unavailable: false, note: ''
            };
            if (declared && declared.indexOf(a.id) < 0) {
                row.kind = 'unavailable';
                row.unavailable = true;
                row.note = '宿主未提供该 handler（' + a.id + '）=> 降级为 unavailable，不得当作可用';
            }
            out.push(row);
        }
        return out;
    }

    /** 条件摘要一行（保存列表用）。 */
    function specLine(spec) {
        const n = (spec && typeof spec === 'object') ? spec : {};
        const bits = [];
        const push = (k, v) => { if (v !== null && v !== undefined && v !== '' && !(Array.isArray(v) && !v.length)) bits.push(k + '=' + (Array.isArray(v) ? v.join('/') : String(v))); };
        push('账本', n.ledgers); push('参与者', n.actors); push('状态', n.statuses); push('来源', n.sources);
        push('楼层', (n.floorFrom != null || n.floorTo != null) ? ((n.floorFrom == null ? '' : n.floorFrom) + '~' + (n.floorTo == null ? '' : n.floorTo)) : '');
        push('修订', (n.revisionFrom != null || n.revisionTo != null) ? ((n.revisionFrom == null ? '' : n.revisionFrom) + '~' + (n.revisionTo == null ? '' : n.revisionTo)) : '');
        push('正文', n.text);
        if (n.hasFloor === true) bits.push('有无楼层=有');
        if (n.hasFloor === false) bits.push('有无楼层=无');
        return bits.length ? bits.join(' · ') : '（全条件为空 = 全收）';
    }

    /* ── 界面渲染（**纯字符串**，零 DOM） ── *
     *   为什么渲染放在内核模块里：验收要求「UI 显示来自真实查询结果，不自行猜测」。
     *   把渲染与视图组装放在同一处，二者不可能各说一套（测同一份 face）。
     *   宿主只负责：把 `sheetHtml(face)` 塞进容器、把 `[data-action]` 的点击转给 handler。
     */
    /* ════════ [v3.325.0 · M3-O8] 资料页 / 详情与修订链 / 批量影响预览 ════════ */
    /** 资料页三轴（登记表：改这里即口径变化）。 */
    const PROFILE_KINDS = Object.freeze(['person', 'event', 'time']);
    /** 时间轴的桶宽（楼层为单位）。取整桶宽的理由：逐楼一层一张页＝等于没分类。 */
    const TIME_BUCKET = 20;
    /** 算「事件」页的账（其余账按人与时间归类；事件轴只对有事件语义的账成立）。 */
    const EVENT_LEDGERS = Object.freeze(['seed', 'event-completeness', 'repair']);
    /**
     * 批量动作登记表（三档：保留 / 隐藏于生成 / 撤回）。
     *   每档指向 `fact-lifecycle.DISPOSITIONS` 里的一个处置 —— **本模块不另抄一份处置语义**，
     *   影响面由 fact-lifecycle 的 RULES / ACTION_SPEC 现场真读（缺它 ⇒ unavailable，不编）。
     */
    /* [P2-5 批量选择] 选区容量：状态契约里的既定上限（不改），但被拒时**必须报**，
     *   不再 `.slice(0,200)` 静默丢 —— 静默丢的后果是「我选了 201 条，实际只处置了 200 条」。 */
    const SELECTION_CAP = 200;
    const BATCH_ACTIONS = Object.freeze([
        { id: 'keep', label: '批量保留', disposition: 'keep' },
        { id: 'hide-generate', label: '批量隐藏于生成', disposition: 'author-only' },
        { id: 'revoke', label: '批量撤回', disposition: 'revoke' }
    ]);
    /** 时间桶（**判不了就是判不了**：没楼层 ⇒ kind:'unknown'，不归到第 0 桶）。 */
    function timeBucketOf(floor) {
        const n = numOrNull(floor);
        if (n === null) return { kind: 'unknown', from: null, to: null, label: '时间未知（未归到任何时段）' };
        const from = Math.floor(n / TIME_BUCKET) * TIME_BUCKET;
        const to = from + TIME_BUCKET - 1;
        return { kind: 'range', from: from, to: to, label: '第 ' + from + '-' + to + ' 楼' };
    }
    /**
     * 资料页组织（纯函数，只读 rows）。
     *   三条纪律（都对应已经踩过的老账）：
     *   ① **不合并成一张合著页**：一条行有几个参与者就进几张人物页；两位人同时在场不等于一张页。
     *   ② **技术账名不当主标签**：以技术 id 为标题的页会被标 technical=true（界面据此单列）。
     *   ③ **判不了与没有不同形**：没楼层 ⇒ 落「时间未知」一张页（它是真读数，不是缺项）。
     */
    function buildProfiles(rows, opts) {
        const o = (opts && typeof opts === 'object') ? opts : {};
        const want = Array.isArray(o.kinds) && o.kinds.length ? o.kinds.slice() : PROFILE_KINDS.slice();
        const list = Array.isArray(rows) ? rows : [];
        const map = {};
        const order = [];
        const push = (kind, key, label, row) => {
            const k = kind + '|' + key;
            if (!map[k]) { map[k] = { kind: kind, key: k, label: label, refs: [], technical: false }; order.push(k); }
            if (map[k].refs.indexOf(row.ref) < 0) map[k].refs.push(row.ref);
        };
        for (const r of list) {
            const ref = text(r && r.ref, 80);
            if (!ref) continue;
            if (want.indexOf('person') >= 0) {
                const actors = Array.isArray(r.actors) ? r.actors : [];
                for (const a of actors) {
                    const nm = text(a && a.name, 40);
                    if (!nm) continue;
                    push('person', nm, nm, r);   /* 一条行只进这张人物页；两个人在场 = 两张页，**不合并成合著页** */
                }
            }
            if (want.indexOf('event') >= 0 && EVENT_LEDGERS.indexOf(text(r.ledger, 40)) >= 0) {
                const lid = text(r.ledger, 40);
                push('event', lid, text(r.ledgerLabel, 40) || lid, r);
            }
            if (want.indexOf('time') >= 0) {
                const b = timeBucketOf(r.floor);
                push('time', b.label, b.label, r);
            }
        }
        const pages = order.map((k) => {
            const p = map[k];
            /* 技术页：人轴上的名字本来就是账里的 id（无中文、含下划线 / 连字符），
             *   或事件轴落在一本**没有组词名**的账上。这类页不是「人物资料」，如实标出来。 */
            const looksTech = (p.kind === 'person'
                ? (p.label.indexOf('_') >= 0 || p.label.indexOf('-') >= 0 || !/[一-龥]/.test(p.label))
                : (p.kind === 'event' && p.label === p.key.split('|')[1] && p.label.indexOf('_') >= 0));
            return { kind: p.kind, key: p.key, label: p.label, refs: p.refs, count: p.refs.length, technical: !!looksTech };
        });
        const personCount = pages.filter((p) => p.kind === 'person' && !p.technical).length;
        const technicalCount = pages.filter((p) => p.technical).length;
        return {
            kind: 'memory-center-profiles', total: list.length, count: pages.length,
            kinds: want, bucketSize: TIME_BUCKET, pages: pages,
            personCount: personCount, technicalCount: technicalCount,
            note: pages.length
                ? '共 ' + pages.length + ' 张（判不了的一项单列，不与「没有」合并）'
                : '有命中但**无一可归类**（没参与者 / 没楼层 / 不属事件账）—— 这是真读数，不是「没结果」'
        };
    }
    /**
     * 详情面（证据原文 + 参与者 + 遮蔽三态）。
     *   正文口径：可见 ⇒ 若给了 `fullText`（宿主从**本行真账**现取，重读原账即「看原文」）
     *   就用全量，没给则退回行上的摘要并**显式标 textTruncated**（摘要不得冒充全文）。
     *   遮蔽 ⇒ **一个字符都不进返回值**（把受限正文拷进详情面就是泄）。
     */
    function detailOf(row, opts) {
        const o = (opts && typeof opts === 'object') ? opts : {};
        const r = (row && typeof row === 'object') ? row : {};
        const masked = r.masked === true;
        const scope = (r.scope === undefined || r.scope === null) ? null : text(r.scope, 20);
        const bodyState = !masked ? 'visible' : (scope ? 'masked' : 'masked-unknown-scope');
        /* 正文三档（**三档必须可分**）：显式给了就用它；宿主原文读口成功就用真原文；
         *   两者都没有 ⇒ 退回**投影面摘要**并标 projection（投影不得冒充全文）。 */
        const sb = (o.source && typeof o.source === 'object') ? o.source : null;
        const srcOk = !!(sb && sb.ok === true && typeof sb.text === 'string');
        const explicit = (o.fullText === undefined || o.fullText === null) ? null : String(o.fullText);
        const full = explicit !== null ? explicit : (srcOk ? String(sb.text) : null);
        const shown = masked ? '' : (full === null ? text(r.text, MAX_TEXT) : text(full, 2000));
        const textChannel = masked ? 'masked'
            : (explicit !== null ? 'explicit-fulltext' : (srcOk ? 'ledger-source' : (sb ? 'source-failed' : 'projection')));
        return {
            kind: 'memory-center-detail', ref: text(r.ref, 80),
            ledger: text(r.ledger, 40), ledgerLabel: text(r.ledgerLabel, 40),
            title: text(r.title, MAX_TEXT), detail: text(r.detail, MAX_TEXT),
            status: text(r.status, 20), floor: numOrNull(r.floor), updatedFloor: numOrNull(r.updatedFloor),
            source: text(r.source, 60),
            actors: (Array.isArray(r.actors) ? r.actors : []).map((a) => ({ field: text(a && a.field, 40), name: text(a && a.name, 40) })).filter((a) => a.name),
            masked: masked, scope: scope, bodyState: bodyState,
            text: shown, textTruncated: !masked && full === null,
            fullTextProvided: full !== null,
            textChannel: textChannel,
            sourceField: srcOk ? text(sb.field, 40) : '',
            sourceReason: (sb && sb.ok !== true) ? text(sb.reason, 60) : '',
            writesNothing: true,
            note: masked ? '受限正文保持遮蔽（' + bodyState + '）'
                : (textChannel === 'ledger-source' ? '取的是本行**真原文**（字段 ' + text(sb.field, 40) + '）'
                    : (textChannel === 'explicit-fulltext' ? '调用方显式给的原文'
                        : (textChannel === 'source-failed' ? '原文读口**取不到**（' + text(sb.reason, 60) + '）=> 退回投影摘要'
                            : '未接原文读口 => 显示的是投影面摘要（**不是全文**）')))
        };
    }
    /**
     * 修订链。**两档数据分开说**（本仓纪律：浅链不得冒充换代信息）：
     *   · `counter`  浅链：任何一行都能读的修订号与最后更新楼层（含「该账无修订概念」三态）；
     *   · `versioned` 换代链：只有**事实账某条事实**才有——由调用方给出 subject/predicate
     *     或直接给 state；两者都没给 ⇒ `state:'unknown'` + reason（不是「没有链」）。
     *   与六账的**关联键**：约定 / 事实类的标题常写作「键=值」，此时按标题里的键去事实账配对
     *   （命中才给链；未命中就是判不了，不编）。
     */
    function revisionChain(ref, deps, opts) {
        const d = (deps && typeof deps === 'object') ? deps : {};
        const o = (opts && typeof opts === 'object') ? opts : {};
        const row = (o.row && typeof o.row === 'object') ? o.row : {};
        const counter = {
            revision: numOrNull(row.revision), revisionKnown: row.revisionKnown === true,
            updatedFloor: numOrNull(row.updatedFloor),
            times: (Array.isArray(row.times) ? row.times : []).map((t) => ({ label: text(t && t.label, 20), value: numOrNull(t && t.value) }))
        };
        /* 主体优先取调用方给的 `subject`，其次取**本行的参与者**（事实账的 subject 是人，
         *   约定账的标题写的却是「键=值」）—— 两处的词法不同，不能只看标题。 */
        let subject = text(o.subject, 40), predicate = text(o.predicate, 40);
        if (!subject) {
            const actors = Array.isArray(row.actors) ? row.actors : [];
            const nm = (actors.length && text(actors[0] && actors[0].name, 40)) || '';
            if (nm) subject = nm;
        }
        if (row.title) {
            const t = String(row.title);
            const at = (t.indexOf('=') >= 0) ? t.indexOf('=') : -1;
            if (at > 0 && at <= 40) {
                if (!predicate) predicate = text(t.slice(0, at), 40);
                if (!subject) subject = text(t.slice(0, at), 40);
            }
        }
        const base = { kind: 'memory-center-revision-chain', ref: text(ref, 80), counter: counter, chain: [], versioned: null, state: 'unknown', reason: '', writesNothing: true };
        if (typeof d.versionsOf !== 'function') {
            base.reason = 'versionsOf-absent（事实账的换代链读面未注入）';
            base.note = '只报浅链：不得拿它冒充换代信息';
            return base;
        }
        if (!subject) {
            base.reason = 'subject-unknown（未给主体，也未从标题里认出「键=值」）';
            base.note = '判不了与「没有链」不同形';
            return base;
        }
        /* 事实账从**宿主读口**现取（`deps.factState()`）；调用方显式给 `o.factState` 则以其为准
         *   （判据才能对「拿哪一本账算」取证）。取不到 ⇒ 判不了，**不得报「没有版本」**。 */
        let fstate = (o.factState !== undefined) ? o.factState : null;
        if (o.factState === undefined && typeof d.factState === 'function') {
            try { fstate = d.factState(); } catch (_e) { fstate = null; }
        }
        if (!fstate || typeof fstate !== 'object') {
            base.reason = 'factState-absent（宿主未给出事实账读口，链无从算）';
            base.note = '这**不是**「没有其他版本」：判不了与没有是两档';
            return base;
        }
        let all; 
        try { all = d.versionsOf(fstate, subject, predicate || undefined); } catch (_e) { all = null; }
        if (!Array.isArray(all)) { base.reason = 'versionsOf-thrown'; base.note = '读面抛错，如实报而不是报空链'; return base; }
        const stateOf = (id) => {
            const FS = d.FACT_STATE;
            if (!FS || typeof FS.readState !== 'function') return '';
            try {
                const rs = FS.readState(fstate);
                const hit = (rs && Array.isArray(rs.entries) ? rs.entries : []).filter((e) => text(e && e.id, 48) === id)[0];
                return hit ? text(hit.state, 24) : '';
            } catch (_e) { return ''; }
        };
        const chain = all.map((f) => ({
            id: text(f && f.id, 48), value: text(f && f.value, 80),
            from: numOrNull(f && f.from), to: numOrNull(f && f.to),
            origin: text(f && f.origin, 24), supersededBy: text(f && f.supersededBy, 48),
            state: stateOf(text(f && f.id, 48))
        }));
        base.chain = chain;
        base.versioned = { subject: subject, predicate: predicate, count: chain.length };
        base.factStateAvailable = true;
        base.state = chain.length ? 'versioned' : 'empty';
        base.reason = chain.length ? '' : 'no-versions';
        base.note = chain.length
            ? '同主谓下共 ' + chain.length + ' 版（按账里真读数列出，不做「哪个对」的裁决）'
            : '同主谓下**确实没有别的版本**（不是「链没读出来」）';
        return base;
    }
    /**
     * 批量影响预览（**只算不写**）。
     *   影响面**不在这里编**：从 `fact-lifecycle` 的 `RULES[disposition]` / `ACTION_SPEC[action]`
     *   真读 —— 否则本模块会长出第二份处置语义，而用户看到的「可逆 / 不可逆」会与真执行不一致。
     *   未完成选择（不在本页 / ref 对不上）**保留选区**并逐条具名 why（不得静默丢弃）。
     */
    function batchPreview(face, selection, deps) {
        const d = (deps && typeof deps === 'object') ? deps : {};
        const f = (face && typeof face === 'object') ? face : {};
        const sel = (selection && typeof selection === 'object') ? selection : {};
        const action = text(sel.action, 40);
        const rows = Array.isArray(f.rows) ? f.rows : [];
        const byRef = {};
        for (const r of rows) byRef[text(r && r.ref, 80)] = r;
        const pick = Array.isArray(sel.refs) ? sel.refs.map((x) => text(x, 80)).filter(Boolean) : [];
        const out = {
            kind: 'memory-center-batch-preview', action: action, state: 'ok', reason: '',
            selected: pick.length, affected: [], skipped: [], unaccounted: [],
            reversibleCount: 0, irreversibleCount: 0, writesNothing: true, note: ''
        };
        const spec = BATCH_ACTIONS.filter((x) => x.id === action)[0] || null;
        if (!spec) {
            out.state = 'unknown-action';
            out.reason = '未登记的动作名 `' + action + '`（既不当你可用，也不静默忽略）';
            out.note = '登记表里的动作：' + BATCH_ACTIONS.map((x) => x.id).join('、');
            return out;
        }
        if (!pick.length) { out.state = 'empty-selection'; out.reason = '未选任何条（不是「选了零条有效」）'; out.note = '请先勾选要处置的条目'; return out; }
        const FL = d.FACT_LIFECYCLE;
        if (!FL || !FL.RULES || !FL.ACTION_SPEC) {
            out.state = 'unavailable';
            out.reason = 'lifecycle-absent';
            out.note = '影响面登记表不在场 => 说「预览不可用」，**不编一个影响面**';
            return out;
        }
        const rule = FL.RULES[spec.disposition] || null;
        if (!rule) {
            out.state = 'unaccounted';
            out.reason = '未登记的处置 `' + spec.disposition + '`（fact-lifecycle 不认）';
            return out;
        }
        const faces = Array.isArray(rule.faces) ? rule.faces.slice() : [];
        const undo = (rule.allowed || []).map((a) => text((FL.ACTION_SPEC[a] || {}).undo, 24)).filter((u) => u && u !== 'none');
        /* 逐条可逆性 **不按行的正文是否遮蔽去猜** —— 它由本档动作集决定（`ACTION_SPEC.reversible`）。
         *   本档只要含一个不可逆动作（如 `delete-source`），**每条都上当**，用户必须在预览里看见。 */
        const reversibleAll = (rule.allowed || []).length
            ? (rule.allowed || []).every((a) => (FL.ACTION_SPEC[a] || {}).reversible === true) : false;
        const irreversibleActions = (rule.allowed || []).filter((a) => (FL.ACTION_SPEC[a] || {}).reversible !== true);
        for (const ref of pick) {
            const r = byRef[ref];
            if (!r) { out.skipped.push({ ref: ref, why: 'not-on-this-page（不在本页 / 条件变过）' }); continue; }
            out.affected.push({
                ref: ref, ledger: text(r.ledger, 40), ledgerLabel: text(r.ledgerLabel, 40),
                title: text(r.title, MAX_TEXT), ledgerState: rule.ledgerState === undefined ? null : rule.ledgerState,
                faces: faces, undo: undo, reversible: reversibleAll
            });
        }
        out.reversibleCount = out.affected.filter((a) => a.reversible).length;
        out.irreversibleCount = out.affected.length - out.reversibleCount;
        out.ledgerState = rule.ledgerState === undefined ? null : rule.ledgerState;
        out.faces = faces; out.undo = undo; out.reversibleAll = reversibleAll;
        out.irreversibleActions = irreversibleActions;
        out.note = reversibleAll
            ? '本档动作全部可逆（逆操作见 undo）；预览**一个字都没写**'
            : '本档含**不可逆**动作：用户必须在预览里看得见（不能等执行后才知道）';
        return out;
    }
    /**
     * [P2-5 批量选择] 选区折面：面板要能看清「选了哪些、哪条不在本页、是否已到上限」。
     *   修前只有一个「已选 N 条」读数：跨页选的条目在处置前**完全看不见**，也没法单独
     *   去掉某一条（只有「清空选区」全清）。本函数只读，不写状态。
     *   `onPage` 的判据是**本页真行**（face.rows），不是「条件命中全集」：
     *   没渲染出来的条目用户看不见，替他算成「在本页」就是骗他把处置范围放大。
     */
    function selectionFace(face) {
        const f = (face && typeof face === 'object') ? face : {};
        const sel = Array.isArray(f.selection) ? f.selection.map((x) => text(x, 80)).filter(Boolean) : [];
        const rows = Array.isArray(f.rows) ? f.rows : [];
        const byRef = {};
        for (const r of rows) byRef[text(r && r.ref, 80)] = r;
        const items = sel.map((ref) => {
            const r = byRef[ref] || null;
            return {
                ref: ref, onPage: !!r,
                title: r ? text(r.title, MAX_TEXT) : '',
                ledger: r ? text(r.ledger, 40) : '',
                ledgerLabel: r ? text(r.ledgerLabel, 40) : ''
            };
        });
        const onPageCount = items.filter((x) => x.onPage).length;
        const offPageCount = items.length - onPageCount;
        return {
            kind: 'memory-center-selection', count: items.length, cap: SELECTION_CAP,
            items: items, onPageCount: onPageCount, offPageCount: offPageCount,
            rowsCount: rows.length,
            allOnPageSelected: rows.length > 0 && onPageCount === rows.length,
            atCap: items.length >= SELECTION_CAP,
            writesNothing: true,
            note: items.length === 0
                ? '未选任何条'
                : (items.length >= SELECTION_CAP
                    ? '选区已到上限 ' + SELECTION_CAP + ' 条：再加选会被**拒**（不会静默丢）'
                    : (offPageCount > 0
                        ? '其中 ' + offPageCount + ' 条不在本页（翻页 / 条件变过）—— 批量预览会逐条如实报「未完成选择」'
                        : '全部已选条目都在本页'))
        };
    }
    /**
     * 导航（进/出详情 · 切资料页）。**只改组织轴与详情位**，条件与页码原样保留 ——
     *   「进出详情保留筛选和页码」这一条验收的落点。同时**回报有没有回第一页**，
     *   因为「保留了页码」与「被静默重置」在看不见回报时同形。
     */
    function navigate(state, payload) {
        const st = loadState(state);
        const p = (payload && typeof payload === 'object') ? payload : {};
        const out = { state: st, handled: false, ignored: '', pageReset: false, kept: [], writesNothing: true };
        if (p.to === 'detail') {
            const ref = text(p.ref, 80);
            if (!ref) { out.ignored = 'detail-ref-missing'; return out; }
            st.detail = ref; out.handled = true; out.kept = ['page', '条件', 'profile'];
        } else if (p.to === 'list') {
            st.detail = ''; out.handled = true; out.kept = ['page', '条件', 'profile'];
        } else if (p.to === 'profile') {
            const key = text(p.profile, 80);
            if (!key) { out.ignored = 'profile-key-missing'; return out; }
            st.profile = (st.profile === key) ? '' : key;   /* 再点一次 = 退出该资料页 */
            st.detail = '';                                  /* 换页时旧详情已不在视野内 */
            out.handled = true; out.kept = ['page', '条件'];
        } else {
            out.ignored = text(p.to, 40) || 'unknown-to';
            return out;
        }
        out.state = st;
        return out;
    }
    function profileHtml(face) {
        const pf = face && face.profiles;
        if (!pf || !pf.pages || !pf.pages.length) return '';
        const cur = text((face.state || {}).profile, 80);
        const parts = ['<div class="ls-group ls-mc-profiles"><div class="ls-group-title">资料页（按人物 / 事件 / 时间组织）</div>'];
        parts.push('<div class="ls-hint">共 ' + esc(pf.count) + ' 张 · 条目 ' + esc(pf.total) + ' 条 · 一行可同时属于多张（**不合并成一张合著页**）</div>');
        for (const p of pf.pages) {
            const on = (p.key === cur);
            parts.push('<button class="ls-btn ls-mc-profile" data-mc="profile" data-profile="' + escAttr(p.key) + '" data-kind="' + escAttr(p.kind) + '"'
                + (on ? ' aria-pressed="true"' : '') + '>'
                + esc(p.label) + ' <span class="ls-mc-pcount">' + esc(p.count) + '</span>'
                + (p.technical ? ' <span class="ls-mc-tech">技术视图</span>' : '') + '</button>');
        }
        if (!cur) parts.push('<span class="ls-hint">（未选资料页 = 看全部）</span>');
        parts.push('</div>');
        return parts.join('');
    }
    function detailHtml(face) {
        const dt = face && face.detailFace;
        if (!dt) return (face && face.detailNote) ? '<div class="ls-hint ls-mc-detailnote">' + esc(face.detailNote) + '</div>' : '';
        const parts = ['<div class="ls-group ls-mc-detail" data-detail="' + escAttr(dt.ref) + '"><div class="ls-group-title">证据原文与修订链</div>'];
        parts.push('<div class="ls-item-meta">' + esc(dt.ledgerLabel || dt.ledger) + ' · ' + esc(dt.ref) + ' · 楼层 ' + esc(dt.floor === null ? '-' : dt.floor) + ' · 状态 ' + esc(dt.status || '-') + '</div>');
        parts.push('<div class="ls-item-text">' + esc(dt.title) + (dt.detail ? ' — ' + esc(dt.detail) : '') + '</div>');
        if (dt.actors.length) parts.push('<div class="ls-hint">参与者：' + dt.actors.map((a) => esc(a.name) + '（' + esc(a.field) + '）').join(' / ') + '</div>');
        if (dt.bodyState === 'visible') parts.push('<div class="ls-mc-body" data-text-channel="' + escAttr(dt.textChannel) + '">' + esc(dt.text) + (dt.textTruncated ? '…（摘要，非全文）' : '') + '</div>');
        else if (dt.bodyState === 'masked') parts.push('<div class="ls-mc-masked">受限正文保持遮蔽（知识范围 ' + esc(dt.scope) + '）—— 一格不带</div>');
        else parts.push('<div class="ls-mc-masked">受限正文保持遮蔽，且**知识范围判不了** —— 与「知道范围」不同形</div>');
        const ch = face.revisionChain;
        if (ch) {
            const c = ch.counter || {};
            parts.push('<div class="ls-hint">修订号：' + esc(c.revisionKnown ? (c.revision === null ? '无' : c.revision) : '该账无修订概念')
                + ' · 最后更新楼层 ' + esc(c.updatedFloor === null ? '-' : c.updatedFloor) + '</div>');
            if (ch.state === 'versioned') {
                parts.push('<div class="ls-hint">换代链（同 <b>' + esc(ch.versioned.subject) + (ch.versioned.predicate ? ' · ' + esc(ch.versioned.predicate) : '') + '</b>）：' + esc(ch.versioned.count) + ' 版</div>');
                parts.push('<div class="ls-mc-chain">' + ch.chain.map((v) => '<div class="ls-item ls-mc-chainrow" data-chain="' + escAttr(v.id) + '">'
                    + '<span class="ls-mc-chainval">' + esc(v.value) + '</span>'
                    + '<span class="ls-mc-chainmeta">' + esc(v.from === null ? '?' : v.from) + '~' + esc(v.to === null ? '至今' : v.to) + ' · ' + esc(v.origin || '-')
                    + (v.supersededBy ? ' · 已被换代' : '') + (v.state ? ' · ' + esc(v.state) : ' · 态未知') + '</span></div>').join('') + '</div>');
            } else if (ch.state === 'empty') {
                parts.push('<div class="ls-hint">换代链：同主谓下**没有其他版本**（不是「查不到链」）</div>');
            } else {
                parts.push('<div class="ls-hint">换代链**判不了**：' + esc(ch.reason) + '（不拿浅链冒充换代信息）</div>');
            }
        }
        parts.push('<button class="ls-btn" data-mc="detail-back"><i class="ls-ico" data-i="chevron-left" aria-hidden="true"></i>回到列表（保留筛选与页码）</button>');
        parts.push('</div>');
        return parts.join('');
    }
    function batchHtml(face) {
        const b = face && face.batch;
        if (!b) return '';
        const parts = ['<div class="ls-group ls-mc-batch" data-batch="' + escAttr(b.action) + '" data-batch-state="' + escAttr(b.state) + '"><div class="ls-group-title">批量操作影响预览（' + esc(b.action) + '）</div>'];
        if (b.state !== 'ok') {
            parts.push('<div class="ls-mc-warn">预览不可用：' + esc(b.reason) + (b.note ? ' —— ' + esc(b.note) : '') + '</div>');
        } else {
            parts.push('<div class="ls-hint">选中 ' + esc(b.selected) + ' 条 · 可逆 ' + esc(b.reversibleCount) + ' · 不可逆 ' + esc(b.irreversibleCount)
                + ' · 账本态 ' + esc(b.ledgerState === null ? '（本档不改账本态）' : b.ledgerState) + '</div>');
            parts.push('<div class="ls-hint">作用面：' + esc(b.faces.join('/') || '-') + ' · 逆操作：' + esc(b.undo.join('/') || '无') + '</div>');
            for (const a of b.affected) parts.push('<div class="ls-item ls-mc-batchrow" data-ref="' + escAttr(a.ref) + '"><div class="ls-item-meta">' + esc(a.ledgerLabel) + ' · ' + esc(a.ref) + (a.reversible ? ' · 可逆' : ' · **不可逆**') + '</div><div class="ls-item-text">' + esc(a.title) + '</div></div>');
            for (const s of b.skipped) parts.push('<div class="ls-mc-warn">未完成选择：' + esc(s.ref) + '（' + esc(s.why) + '）—— 保留在选区里，不静默丢弃</div>');
            parts.push('<div class="ls-hint">预览**不写**：执行落点在宿主（各 owner 的写口）</div>');
        }
        parts.push('</div>');
        return parts.join('');
    }
    /**
     * [P2-5] 已选清单：处置之前必须能逐条核对「我到底选了谁」。
     *   跨页/条件变过的条目**照实列出来并标记**，不隐藏 —— 藏起来就是在帮用户误处置。
     */
    function selectionHtml(face) {
        const sf = selectionFace(face);
        if (!sf.count) return '';
        const parts = ['<div class="ls-group ls-mc-selection" data-mc-selection="' + escAttr(String(sf.count)) + '">'
            + '<div class="ls-group-title">已选 ' + esc(sf.count) + ' 条（本页 ' + esc(sf.onPageCount) + ' · 跨页 ' + esc(sf.offPageCount) + '）</div>'];
        parts.push('<div class="ls-hint">' + esc(sf.note) + '</div>');
        for (const it of sf.items) {
            parts.push('<div class="ls-item ls-mc-selrow' + (it.onPage ? '' : ' ls-mc-selrow-off') + '"'
                + ' data-mc-sel-item="' + escAttr(it.ref) + '" data-mc-sel-onpage="' + (it.onPage ? 'true' : 'false') + '">'
                + '<div class="ls-item-meta">' + esc(it.ledgerLabel || it.ledger || '（不在本页）') + ' · ' + (it.onPage ? '本页' : '跨页 / 条件变过') + '</div>'
                + '<div class="ls-item-text">' + esc(it.title || it.ref) + '</div>'
                + '<button class="ls-btn" data-mc="select-remove" data-ref="' + escAttr(it.ref) + '">移出选区</button>'
                + '</div>');
        }
        parts.push('</div>');
        return parts.join('');
    }
    function pagerHtml(p) {
        if (!p) return '';
        /* [P2-7 大账分页] 三个真读数：本页区间（第 x - y 条 / 共 M 条）、跳页、每页条数。
         *   修前只有「上一页 / 下一页」：900 条的账 = 30 页，用户只能一页页点到目标附近。
         *   跳页**只在真的多页时出现**（单页给「跳到第 1 页」是假控件）；
         *   每页条数单页也给 —— 那是「一次多看几条」的真需求，不是假的。 */
        const pageSize = Math.max(1, Math.floor(Number(p.pageSize) || 30));
        const total = Math.max(0, Math.floor(Number(p.total) || 0));
        const pages = Math.max(1, Math.floor(Number(p.pages) || 1));
        const cur = Math.max(1, Math.floor(Number(p.page) || 1));
        const from = total === 0 ? 0 : ((cur - 1) * pageSize + 1);
        const to = total === 0 ? 0 : Math.min(total, from + pageSize - 1);
        const multi = pages > 1;
        const parts = [];
        parts.push('<div class="ls-mc-pager" data-mc-range="' + escAttr(from + '-' + to + '/' + total) + '">');
        parts.push('<span class="ls-mc-pageno">第 ' + esc(cur) + ' / ' + esc(pages) + ' 页</span>');
        parts.push('<span class="ls-mc-total">命中 ' + esc(total) + ' 条</span>');
        parts.push('<span class="ls-mc-range">本页第 ' + esc(from) + ' - ' + esc(to) + ' 条</span>');
        if (p.page > 1) parts.push('<button class="ls-btn" data-mc="page" data-page="' + escAttr(p.page - 1) + '">上一页</button>');
        if (multi && cur < pages) parts.push('<button class="ls-btn" data-mc="page" data-page="' + escAttr(cur + 1) + '">下一页</button>');
        if (multi) {
            parts.push('<input class="ls-input ls-mc-jump" data-mc-page-input type="number" min="1" max="' + escAttr(String(pages)) + '" placeholder="页码 1-' + esc(pages) + '">');
            parts.push('<button class="ls-btn" data-mc="page-ctl" data-role="jump">跳转</button>');
            parts.push('<button class="ls-btn" data-mc="page-ctl" data-role="last" data-page="' + escAttr(String(pages)) + '">末页</button>');
        }
        parts.push('<select class="ls-input ls-mc-pagesize" data-mc="page-ctl" data-role="size">');
        for (const n of [30, 50, 100, 200]) {
            parts.push('<option value="' + n + '"' + (n === pageSize ? ' selected' : '') + '>' + n + ' 条/页</option>');
        }
        parts.push('</select>');
        if (p.outOfRange) parts.push('<span class="ls-mc-warn"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>翻过头（不回落第一页）</span>');
        parts.push('</div>');
        return parts.join('');
    }
    /* [P2-11 只读与可写可辨] 「这一行能拿哪些动作」抽成单一真源：
     *   渲染（actionButtons）与判据（accessFace）必须读同一份口径 ——
     *   两处各写一份过滤，迟早会出现「渲染说只读、判据说可写」。 */
    // 单一真源：某一行能拿到哪些动作。第 4 参 masked 是硬规矩 —— 正文被遮蔽的行
    // 一律不发放写类动作（不靠「按钮点下去再报错」，而是根本不给这个入口）。
    function rowActionsFor(actions, scope, memory, masked) {
        const list = Array.isArray(actions) ? actions : [];
        const out = [];
        for (const a of list) {
            if (!a || a.scope !== scope) continue;
            const memoryAction = a.id === 'row.edit' || a.id === 'row.pin' || a.id === 'row.forget';
            if (memory ? !memoryAction : memoryAction) continue;
            if (masked === true && (a.declaredKind || a.kind) === 'write') continue;
            out.push(a);
        }
        return out;
    }
    function actionButtons(actions, scope, ref, memory, masked) {
        const out = [];
        for (const a of rowActionsFor(actions, scope, memory, masked)) {
            const dis = a.unavailable ? ' disabled aria-disabled="true"' : '';
            out.push('<button class="ls-btn' + (a.kind === 'write' ? ' ls-btn-danger' : '') + '"'
                + dis + ' data-action="' + escAttr(a.handlerId) + '"'
                + (ref ? ' data-ref="' + escAttr(ref) + '"' : '')
                + ' title="' + escAttr(a.label + '（' + a.kind + (a.writes ? ' · 写入' : ' · 只读') + (a.undo ? ' · 可撤销' : '') + '）') + '">'
                + esc(a.label) + '</button>');
        }
        return out.join('');
    }
    /** 单行渲染（[P2-1] 抽出共用：分组面与任何未来的平铺面必须是同一份，避免两处漂移）。 */
    function rowHtml(r, face) {
        const meta = [r.ledgerLabel || r.ledger, '楼层 ' + (r.floor == null ? '—' : r.floor), r.status || '']
            .filter(Boolean).join(' · ');
        const masked = r.masked === true ? '<span class="ls-mc-masked"><i class="ls-ico" data-i="lock" aria-hidden="true"></i>正文已遮蔽（' + esc(r.scope || '判不了') + '）</span>' : '';
        const picked = face.selection && face.selection.indexOf(r.ref) >= 0;
        const jumpLabel = '定位 ' + (r.ledgerLabel || r.ledger || '所属账');
        /* [P2-11 只读与可写可辨] 查询行是**只读**的（它是账本投影，不是可写槽位）：
         *   修前它长着和可编辑行一模一样的外壳，行上还有「沿革 / 定位」按钮 ——
         *   玩家会以为整行能改。现在显式标 `data-mc-writable="false"` 与「只读」徽标；
         *   正文被遮蔽的行再说清是「遮蔽」而不是「可编辑」。 */
        /* 查询行不是「纯只读」：带着 row.revoke / row.dispute 这类真实写动作时是**可处置**档 ——
         *   能处置但改不了正文。三档分开说，别把「能撤销」说成「能编辑」。 */
        const _roWrites = rowActionsFor(face.actions, 'row', r.memory === true, r.masked === true)
            .filter((a) => a && (a.declaredKind || a.kind) === 'write');
        const roTag = r.masked === true
            ? '<span class="ls-mc-access" data-mc-access="readonly-masked">' + t('mc.access.masked') + '</span>'
            : (_roWrites.length
                ? '<span class="ls-mc-access" data-mc-access="disposition">' + t('mc.access.disposition') + '</span>'
                : '<span class="ls-mc-access" data-mc-access="readonly">' + t('mc.access.readonly') + '</span>');
        return '<div class="ls-item ls-mc-row' + (picked ? ' ls-mc-picked' : '') + '" data-ref="' + escAttr(r.ref) + '" data-ledger="' + escAttr(r.ledger || '') + '" data-mc-writable="false">'
            + roTag
            + '<label class="ls-mc-pickbox"><input type="checkbox" data-mc="select" data-ref="' + escAttr(r.ref) + '"'
            + (picked ? ' checked' : '') + '> 选中</label>'
            + '<div class="ls-item-meta">' + esc(meta) + ' · <span class="ls-mc-ref">' + esc(r.ref) + '</span></div>'
            + '<div class="ls-item-text">' + esc(r.title) + (r.detail ? ' — ' + esc(r.detail) : '') + '</div>'
            + masked
            + '<div class="ls-mc-actions">' + '<button class="ls-btn ls-btn-sm ls-mc-lineage-btn" data-mc="lineage" data-ref="' + escAttr(r.ref) + '"><i class="ls-ico" data-i="doc" aria-hidden="true"></i>沿革</button> ' + actionButtons(face.actions, 'row', r.ref, r.memory === true, r.masked === true) + '<button class="ls-btn ls-btn-sm ls-mc-jump-btn" data-action="row.jump" data-ref="' + escAttr(r.ref) + '" data-ledger="' + escAttr(r.ledger || '') + '">' + esc(jumpLabel) + '</button></div>'
            + '</div>';
    }

    /**
     * [P2-1] 跨账汇总：四档分开报，绝不压成一格。
     *   · 有命中 N 本        —— 有事可看；
     *   · 在账没命中 M 本    —— 账在、里面有条目，但这次没匹配上（不是「没有这本账」）；
     *   · 空账 E 本          —— 账在、里面一条都没有（真读数）；
     *   · 取不到 A 本        —— 模块没装或这本从没写过（与「空账」处置相反）。
     *   为什么必须分开：玩家看到「9 本账 / 0 条」时，若不说是哪一档，只能自己猜是没装还是没内容。
     */
    /**
     * [P2-1] 扫描面四档分开报，绝不压成一格。
     *   口径取自内核 `coverage.ledgers` 的 state，**不是面板自己数命中**：
     *     有内容 ok / 空账 empty / 取不到 absent / 本次没扫 skipped。
     *   为什么不能拿「本页有没有这一账的行」当「这本账有没有命中」：
     *     本页只是分页的当前页，拿页内行数反推账级命中，等于把「这页没翻到」读成「没有」。
     */
    function groupedSummary(face, groupCount) {
        const q = (face && face.query) || {};
        const cov = q.coverage || {};
        const led = (cov.ledgers && typeof cov.ledgers === 'object') ? cov.ledgers : {};
        const counts = cov.counts || {};
        const rows = Array.isArray(face && face.rows) ? face.rows : [];
        const ok = Number(counts.ok) || 0;
        const empty = Number(counts.empty) || 0;
        const absent = Number(counts.absent) || 0;
        const skipped = Number(counts.skipped) || 0;
        const parts = ['<div class="ls-hint ls-mc-ledgertally" data-ledger-ok="' + escAttr(String(ok)) + '"'
            + ' data-ledger-empty="' + escAttr(String(empty)) + '"'
            + ' data-ledger-absent="' + escAttr(String(absent)) + '"'
            + ' data-ledger-skipped="' + escAttr(String(skipped)) + '"'
            + ' data-ledger-groups="' + escAttr(String(groupCount)) + '">'];
        parts.push('扫描面：有内容 ' + ok + ' 本 / 空账 ' + empty + ' 本 / 取不到 ' + absent + ' 本'
            + (skipped ? ' / 本次没扫 ' + skipped + ' 本（按条件排除）' : '') + '。');
        parts.push('<br>本页 ' + rows.length + ' 条，分布在 ' + groupCount + ' 本账。'
            + '本页没出现的账**不等于**没命中 —— 分页只看得到当前这一页。');
        if (empty) parts.push('<br>空账 ' + empty + ' 本：账在，里面一条都没有（真读数）。');
        if (absent) parts.push('<br>取不到 ' + absent + ' 本：模块没装，或这本从没写过 —— 与「空账」相反，连账都没读到。');
        const rtKeys = [];
        for (const k of Object.keys(led)) {
            const r = led[k];
            if (r && r.truncated === true) rtKeys.push(k);
        }
        if (rtKeys.length) parts.push('<br>扫描触顶 ' + rtKeys.length + ' 本（每本只扫了最后一段）：' + esc(rtKeys.join('、')) + '。');
        parts.push('</div>');
        return parts.join('');
    }

    /**
     * [P2-1] 一次查九本账的结果面：**按账分组、每行带来源键**。
     *   组序 = 命中首次出现的次序（内核已按 score 排过）。
     *   面板**不**按账名、也不按条数再排一次 —— 那等于另立一套相关性，
     *   「分数最高的三条」会被摊到三个组的末尾，玩家读到的次序就不再是内核的次序。
     */
    function rowsHtml(face) {
        const rows = Array.isArray(face.rows) ? face.rows : [];
        if (!rows.length) return '<div class="ls-hint">本页无条目。</div>' + groupedSummary(face, 0);
        const order = [];
        const by = {};
        for (const r of rows) {
            const k = text(r && r.ledger, 40) || 'unknown';
            if (!by[k]) { by[k] = { label: text(r && r.ledgerLabel, 40) || k, items: [] }; order.push(k); }
            by[k].items.push(r);
        }
        const out = [];
        for (const k of order) {
            const g = by[k];
            out.push('<div class="ls-group ls-mc-ledgergroup" data-ledger="' + escAttr(k) + '" data-ledger-count="' + escAttr(String(g.items.length)) + '">'
                + '<div class="ls-group-title">' + esc(g.label) + ' · ' + esc(k) + ' · ' + g.items.length + ' 条</div>'
                + g.items.map((r) => rowHtml(r, face)).join('')
                + '</div>');
        }
        return out.join('') + groupedSummary(face, order.length);
    }

    function memoryRowsHtml(face) {
        const rows = Array.isArray(face && face.memoryRows) ? face.memoryRows : [];
        if (!rows.length) return '';
        return '<div class="ls-group ls-mc-memory-bank"><div class="ls-group-title"><i class="ls-ico" data-i="brain" aria-hidden="true"></i>角色记忆银行（单条编辑）</div>' + rows.map((r) => {
            const meta = ['角色记忆', r.detail || '', '楼层 ' + (r.floor == null ? '—' : r.floor), r.status || ''].filter(Boolean).join(' · ');
            const pinned = r.memoryItem && r.memoryItem.pinned === true ? ' · 已置顶' : '';
            /* [P2-11] 角色记忆银行里的行是**可写**的（有 owner 槽位）：显式标出来，
             *   别让玩家靠「有没有编辑按钮」去猜（按钮缺 handler 时是 disabled，看着又像只读）。 */
            return '<div class="ls-item ls-mc-row" data-ref="' + escAttr(r.ref) + '" data-memory="true" data-mc-writable="true">'
                + '<span class="ls-mc-access" data-mc-access="writable">' + t('mc.access.editable') + '</span>'
                + '<div class="ls-item-meta">' + esc(meta + pinned) + ' · <span class="ls-mc-ref">' + esc(r.ref) + '</span></div>'
                + '<div class="ls-item-text">' + esc(r.title) + '</div>'
                + '<div class="ls-mc-actions">' + actionButtons(face.actions, 'row', r.ref, true, false) + '</div>'
                + '</div>';
        }).join('') + '</div>';
    }
    /**
     * [P2-6 条件保存复用] 复用前必须能判断「这条保存的条件与当前条件是什么关系」。
     *   修前每条只印一行 specLine：两条标签相近的条件肉眼分不出，用户点「回放」可能
     *   等于什么都没变，也可能把当前条件整体换掉 —— 两种结果在界面上同形。
     *   这里给逐条 `isCurrent`（与当前条件逐键相同）与 `diffKeys`（差在哪几个键），
     *   判据是**真 spec 逐键比对**，不是标签文本比较。只读：不改 saved、不改 state。
     */
    function savedFace(face) {
        const f = (face && typeof face === 'object') ? face : {};
        const saved = Array.isArray(f.saved) ? f.saved : [];
        let curSpec = {};
        try { curSpec = buildSpec(f.state || {}) || {}; } catch (_e) { curSpec = {}; }
        const namesOf = (a, b) => {
            const names = [];
            for (const k of Object.keys(a || {})) if (names.indexOf(k) < 0) names.push(k);
            for (const k of Object.keys(b || {})) if (names.indexOf(k) < 0) names.push(k);
            return names;
        };
        const items = saved.map((it) => {
            const x = (it && typeof it === 'object') ? it : {};
            const spec = (x.spec && typeof x.spec === 'object') ? x.spec : {};
            const diffKeys = [];
            for (const k of namesOf(curSpec, spec)) {
                const va = curSpec[k] === undefined ? null : curSpec[k];
                const vb = spec[k] === undefined ? null : spec[k];
                if (JSON.stringify(va) !== JSON.stringify(vb)) diffKeys.push(k);
            }
            return {
                replayKey: text(x.replayKey, 200),
                label: text(x.label, 40),
                specLine: specLine(spec),
                at: (x.at === undefined ? null : x.at),
                droppedKeys: Array.isArray(x.droppedKeys) ? x.droppedKeys.slice() : [],
                isCurrent: diffKeys.length === 0,
                diffKeys: diffKeys
            };
        });
        const sameCount = items.filter((x) => x.isCurrent).length;
        return {
            kind: 'memory-center-saved', count: items.length, items: items,
            currentSpecLine: specLine(curSpec), sameCount: sameCount,
            writesNothing: true,
            note: items.length === 0
                ? '尚无保存的查询条件'
                : (sameCount > 0
                    ? '有 ' + sameCount + ' 条与当前条件**完全相同**（回放它等于什么都没变）'
                    : '没有一条与当前条件相同（回放会整体换掉当前条件，逐条差异见 diffKeys）')
        };
    }
    function savedHtml(face) {
        const saved = Array.isArray(face.saved) ? face.saved : [];
        if (!saved.length) return '<div class="ls-hint">尚无保存的查询条件（保存的是**条件**，不是结果）。</div>';
        /* [P2-6] 复用面：每条标注「是否就是当前条件」「与当前差哪几个键」「保存时刻」，
         *   让「回放」这个动作有可预期的结果（相同条件回放 = 什么都没变，别让用户以为是刷新）。 */
        const sf = savedFace(face);
        return sf.items.map((it) => {
            const key = it.replayKey;
            const atTxt = (it.at === null || it.at === undefined) ? '' : ('保存于 ' + new Date(Number(it.at) || 0).toLocaleString() + ' · ');
            const diffTxt = it.isCurrent
                ? '当前生效中（回放它等于什么都没变）'
                : ('与当前差 ' + it.diffKeys.length + ' 项：' + (it.diffKeys.join('、') || '-'));
            return '<div class="ls-item ls-mc-saved" data-saved="' + escAttr(key) + '" data-saved-current="' + (it.isCurrent ? 'true' : 'false') + '">'
                + '<div class="ls-item-meta">' + esc(it.label) + ' · ' + esc(diffTxt) + '</div>'
                + '<div class="ls-item-text">' + esc(it.specLine) + '</div>'
                + '<div class="ls-hint">' + esc(atTxt) + esc(sf.note) + '</div>'
                + '<div class="ls-mc-actions">' + actionButtons(face.actions, 'saved', key) + '</div>'
                + '</div>';
        }).join('');
    }
    function filterHtml(face) {
        const st = face.state || {};
        const parts = ['<div class="ls-mc-filter">'];
        parts.push('<input class="ls-input" data-mc="f" data-k="actor" placeholder="角色 / 参与者" value="' + escAttr(st.actor) + '">');
        parts.push('<input class="ls-input" data-mc="f" data-k="status" placeholder="状态（多个用、分隔）" value="' + escAttr(st.status) + '">');
        parts.push('<input class="ls-input" data-mc="f" data-k="source" placeholder="来源" value="' + escAttr(st.source) + '">');
        parts.push('<input class="ls-input" data-mc="f" data-k="floorFrom" type="number" placeholder="楼层起" value="' + escAttr(st.floorFrom) + '">');
        parts.push('<input class="ls-input" data-mc="f" data-k="floorTo" type="number" placeholder="楼层止" value="' + escAttr(st.floorTo) + '">');
        parts.push('<input class="ls-input" data-mc="f" data-k="revisionFrom" type="number" placeholder="修订起（无修订号的账不参与）" value="' + escAttr(st.revisionFrom) + '">');
        parts.push('<input class="ls-input" data-mc="f" data-k="revisionTo" type="number" placeholder="修订止" value="' + escAttr(st.revisionTo) + '">');
        parts.push('<input class="ls-input" data-mc="f" data-k="text" placeholder="正文" value="' + escAttr(st.text) + '">');
        parts.push('<button class="ls-btn" data-mc="apply">筛选</button>');
        parts.push(actionButtons(face.actions, 'query', ''));
        /* [v3.325.0 · M3-O8] 批量三档 + 选区读数（「隐藏于生成」用的是 fact-lifecycle 的
         *   author-only —— **账本态不动、只作用在生成面**，与「撤回」不是一件事）。 */
        /* [P2-5] 「已选 N 条」这条读数**逐字保留**（既有判据拿它当锚点），
         *   旁边补上：上限、跨页条数、是否已到上限 —— 这些是「选没选全」的证据。 */
        const selFace = selectionFace(face);
        parts.push('<span class="ls-mc-selinfo">已选 ' + esc(selFace.count) + ' 条</span>');
        parts.push('<span class="ls-mc-selmeta" data-mc-sel-meta="' + escAttr(selFace.onPageCount + '/' + selFace.count) + '">上限 ' + esc(selFace.cap)
            + (selFace.offPageCount ? ' · ' + esc(selFace.offPageCount) + ' 条不在本页' : '')
            + (selFace.atCap ? ' · 已到上限（再加选会被拒）' : '') + '</span>');
        parts.push('<button class="ls-btn" data-mc="select-page" data-mode="page-add">全选本页</button>');
        parts.push('<button class="ls-btn" data-mc="select-page" data-mode="page-remove">反选本页</button>');
        for (const b of BATCH_ACTIONS) {
            const on = (face.state && face.state.batchAction) === b.id;
            parts.push('<button class="ls-btn" data-mc="batch" data-batch-action="' + escAttr(b.id) + '"'
                + (on ? ' aria-pressed="true"' : '') + '>' + esc(b.label) + '</button>');
        }
        parts.push('<button class="ls-btn" data-mc="select-clear">清空选区</button>');
        parts.push('</div>');
        return parts.join('');
    }
    /**
     * 整页渲染（宿主只做两件事：把本串塞进容器、把 `[data-mc]` / `[data-action]` 的点击转给 handler）。
     *   `data-view` 属性携带视图状态 —— 界面能自证「现在处在四态中的哪一态」。
     */
    function sheetHtml(face) {
        const f = face || {};
        const st = f.state || {};
        const reasons = {
            'no-match': '面可查，但确实没有命中（**不是**「面坏了」）',
            'scan-surface-absent': '扫描面为空：九账全部取不到（见 coverage.ledgers 的 reason）',
            'ledgers-not-ready': '账本还没载入回来（state-missing）—— 这是读取中，不是面坏了',
            'inverted-range': '区间起止反转：按空集处理，**不自动交换**',
            'page-out-of-range': '翻过头了（不回落第一页）',
            'unknown-ledger': '条件里有登记表里没有的账本 id',
            'module-absent': '查询内核不在场',
            'thrown': '查询内核抛错',
            'no-result': '内核没有返回结果对象',
            '': ''
        };
        /* [P2-10 三态分离] 头部按**态**出三样可复算的东西：色档（class + 机读属性）、
         *   标签（人读，三态各自不同）、一句 hint（说清该往哪处置）；再加图标。
         *   修前只有一个英文态名 + 可能的 reason：三态同色同形，读不出「没查 / 还在读 / 坏了」。 */
        const tf = stateToneFace(f.view || 'panel');
        const head = '<div class="ls-mc-head"><b>记忆控制中心</b>'
            + '<span class="ls-mc-view ls-mc-state--' + escAttr(tf.tone) + '"'
            + ' data-view="' + escAttr(f.view || 'panel') + '"'
            + ' data-mc-state-tone="' + escAttr(tf.tone) + '"'
            + ' data-mc-state-label="' + escAttr(tf.label) + '">'
            + '<i class="ls-ico" data-i="' + escAttr(tf.icon) + '" aria-hidden="true"></i>' + esc(tf.label) + '</span>'
            + (f.reason ? '<span class="ls-mc-reason">' + esc(f.reason) + '：' + esc(reasons[f.reason] || f.reason) + '</span>' : '')
            + '<span class="ls-mc-state-hint" data-mc-state-hint="' + escAttr(tf.tone) + '">' + esc(tf.hint) + '</span>'
            + '</div>';
        const body = [
            filterHtml(f),
            selectionHtml(f),
            profileHtml(f),
            detailHtml(f),
            batchHtml(f),
            pagerHtml(f.pager),
            '<div class="ls-mc-rows">' + rowsHtml(f) + '</div>',
            memoryRowsHtml(f),
            '<div class="ls-group"><div class="ls-group-title">保存的查询条件</div>' + savedHtml(f) + '</div>',
            (f.notes && f.notes.length) ? '<div class="ls-hint">' + f.notes.map(esc).join('<br>') + '</div>' : ''
        ];
        return '<div class="ls-mc" data-view="' + escAttr(f.view || 'panel') + '">' + head + body.join('') + '</div>';
    }

    /**
     * 动作 → 新状态（**纯函数**：本模块不执行任何处置，只算出「点了之后界面该变成什么样」）。
     *   执行的落点在宿主（它按 `handlerId` 调真函数）；本函数只处理**界面自身**的那几种动作
     *   （翻页 / 改条件 / 清空 / 载入保存的条件）。未知动作名 ⇒ 原状态返回 + `ignored` 点名。
     * @returns {{state, handled:boolean, ignored:string}}
     */
    function applyAction(state, action, payload, deps) {
        const st = loadState(state);
        const p = (payload && typeof payload === 'object') ? payload : {};
        const a = text(action, 60);
        const act = { state: st, handled: false, ignored: '' };
        if (a === 'page') {
            /* [P2-7 大账分页] 同一动作带两种意图：翻到第 N 页 / 换每页条数。
             *   换条数必须把页码回 1：留在旧页会「看着像查不到」（同一批数据、页号意义变了）。 */
            const ps = numOrNull(p.pageSize);
            const n = numOrNull(p.page);
            if (ps !== null) st.pageSize = ps < 1 ? 30 : Math.min(200, Math.floor(ps));
            /* 换页大小 则 回第 1 页（留在旧页会「看着像查不到」）；纯翻页则按 n 落页。 */
            st.page = (ps !== null || n === null || n < 1) ? 1 : Math.floor(n);
            act.handled = true;
        } else if (a === 'filter') {
            const k = text(p.key, 40);
            const known = UI_FIELDS.filter((f) => f.ui === k)[0];
            if (!known) { act.ignored = k; return act; }
            if (k === 'ledgers') st.ledgers = strList(p.value);
            else if (k === 'hasFloor') st.hasFloor = (p.value === true || p.value === 'true') ? true : ((p.value === false || p.value === 'false') ? false : null);
            else st[k] = text(p.value, 80);
            st.page = 1;      /* 改条件 ⇒ 回到第一页（否则「改了条件却停在旧页」会看着像查不到） */
            st.detail = '';   /* [v3.325.0 · M3-O8] 同时退出详情：旧详情指向的行可能已不在新结果里 */
            act.handled = true;
        } else if (a === 'reset') {
            const keep = { pageSize: st.pageSize, saved: st.saved };
            Object.assign(st, blankState(), keep);
            act.handled = true;
        } else if (a === 'load-saved') {
            const key = text(p.replayKey, 200);
            const hit = (st.saved || []).filter((s) => text(s && s.replayKey, 200) === key)[0];
            if (!hit) { act.ignored = key; return act; }
            const spec = (hit.spec && typeof hit.spec === 'object') ? hit.spec : {};
            const next = loadState({
                ledgers: spec.ledgers, actor: (spec.actors || []).join('、'), status: (spec.statuses || []).join('、'),
                source: (spec.sources || []).join('、'), floorFrom: spec.floorFrom, floorTo: spec.floorTo,
                text: spec.text, hasFloor: spec.hasFloor, pageSize: st.pageSize, saved: st.saved, activeSaved: key
            });
            act.state = next;
            act.handled = true;
        } else if (a === 'select' || a === 'batch') {
            /* [v3.325.0 · M3-O8] 选区与批量档位：**同样只动组织态**，不碰条件与页码。
             *   `mode` 逐档具名（toggle / add / remove / set / clear）；未知 mode ⇒ 点名不静默。 */
            if (a === 'batch') {
                const act0 = text(p.action, 40);
                const known0 = BATCH_ACTIONS.filter((x) => x.id === act0)[0] || null;
                if (act0 && !known0) { act.ignored = act0; return act; }
                st.batchAction = (st.batchAction === act0) ? '' : act0;   /* 再点一次 = 收起预览 */
                act.handled = true;
                return act;
            }
            const mode = text(p.mode, 20) || 'toggle';
            const ref = text(p.ref, 80);
            if (mode === 'clear') {
                st.selection = []; st.batchAction = ''; act.handled = true; return act;
            }
            /* [P2-5] 统一入口：去重；超上限则**整批拒**（不部分加入、不静默截断）。
             *   部分加入会让用户以为「全选本页成功了」，实际一半没进去 —— 比拒更坏。 */
            const commit = (next) => {
                const uniq = [];
                for (const x of next) if (uniq.indexOf(x) < 0) uniq.push(x);
                if (uniq.length > SELECTION_CAP) { act.ignored = 'selection-cap'; act.cap = SELECTION_CAP; return false; }
                st.selection = uniq;
                return true;
            };
            if (mode === 'set') {
                commit((Array.isArray(p.refs) ? p.refs : []).map((x) => text(x, 80)).filter(Boolean));
                act.handled = true; return act;
            }
            /* [P2-5] 全选本页 / 反选本页：refs 由面板传**本页真渲染出来的行**，
             *   内核不替用户猜「条件命中全集」——用全集就是盲处置看不见的条目。 */
            if (mode === 'page-add' || mode === 'page-remove') {
                const pageRefs = (Array.isArray(p.refs) ? p.refs : []).map((x) => text(x, 80)).filter(Boolean);
                if (!pageRefs.length) { act.ignored = 'select-page-empty'; return act; }
                const next = (mode === 'page-add')
                    ? st.selection.concat(pageRefs)
                    : st.selection.filter((x) => pageRefs.indexOf(x) < 0);
                if (!commit(next)) return act;
                act.handled = true; act.pageRefs = pageRefs.length;
                return act;
            }
            if (!ref) { act.ignored = 'select-ref-missing'; return act; }
            const has = st.selection.indexOf(ref) >= 0;
            if (mode === 'toggle') { if (!commit(has ? st.selection.filter((x) => x !== ref) : st.selection.concat([ref]))) return act; }
            else if (mode === 'add') { if (!has && !commit(st.selection.concat([ref]))) return act; }
            else if (mode === 'remove') { if (!commit(st.selection.filter((x) => x !== ref))) return act; }
            else { act.ignored = mode; return act; }
            act.handled = true;
            return act;
        } else if (a === 'navigate' || a === 'profile' || a === 'detail') {
            /* [v3.325.0 · M3-O8] 导航（进/出详情、切资料页）：**只动组织轴与详情位**，
             *   一个查询条件字段都不碰 —— 「进出详情保留筛选和页码」的落点就在这里。 */
            const nav = navigate(st, (a === 'navigate') ? p : Object.assign({}, p, { to: (a === 'profile' ? 'profile' : p.to) }));
            act.state = nav.state;
            act.handled = nav.handled;
            act.ignored = nav.ignored;
            act.pageReset = nav.pageReset;
            act.kept = nav.kept;
        } else {
            /* 处置类（row.* / query.save / saved.remove / saved.replay）**不在本模块执行**：
             *   它们要真改账 / 真落盘，那是宿主的活。这里如实说「没处理」而不是假装成功。 */
            act.ignored = a;
            return act;
        }
        return act;
    }

    /** `dispatch` 的薄封装：先把动作算进状态，再组装视图（宿主事件循环用的一步）。 */
    function step(deps, state, action, payload, opts) {
        const r = applyAction(state, action, payload, deps);
        const face = dispatch(deps, r.state, opts);
        face.handled = r.handled;
        face.ignored = r.ignored;
        return face;
    }

    function parseMemoryRef(ref) {
        const s = String(ref == null ? '' : ref);
        if (s.indexOf('char-mem:') !== 0) return null;
        const rest = s.slice(9);
        const at = rest.indexOf(':');
        if (at < 1) return null;
        try { return { char: decodeURIComponent(rest.slice(0, at)), id: decodeURIComponent(rest.slice(at + 1)) }; }
        catch (_e) { return null; }
    }
    function memorySlot(host) { return host && host.charMem && typeof host.charMem === 'object' ? host.charMem : null; }
    function editRow(host, ref, nextText, opts) {
        const p = parseMemoryRef(ref), o = opts || {}, slot = memorySlot(host);
        const out = { ok: false, reason: '', changed: false, ref: String(ref == null ? '' : ref), undo: null };
        if (!p) { out.reason = 'not-memory-row'; return out; }
        if (!slot) { out.reason = 'memory-slot-absent'; return out; }
        try {
            const r = o.undo === true
                ? slot.undoMemoryEdit?.(p.char, p.id, o.before === undefined ? nextText : o.before, o.expectedAfter)
                : slot.editMemory?.(p.char, p.id, nextText, { by: 'memory-center' });
            if (!r) { out.reason = 'memory-edit-absent'; return out; }
            Object.assign(out, r, { ref: String(ref) });
            if (r.ok && r.changed && o.undo !== true) out.undo = { char: p.char, id: p.id, before: r.before, after: r.after };
            return out;
        } catch (_e) { out.reason = 'thrown'; return out; }
    }
    function pinRow(host, ref, opts) {
        const p = parseMemoryRef(ref), o = opts || {}, slot = memorySlot(host);
        const out = { ok: false, reason: '', changed: false, ref: String(ref == null ? '' : ref), undo: null };
        if (!p) { out.reason = 'not-memory-row'; return out; }
        if (!slot) { out.reason = 'memory-slot-absent'; return out; }
        try {
            const r = o.undo === true
                ? slot.undoMemoryPin?.(p.char, p.id, o.beforePinned, o.expectedAfter)
                : slot.pinMemory?.(p.char, p.id, o.pinned);
            if (!r) { out.reason = 'memory-pin-absent'; return out; }
            Object.assign(out, r, { ref: String(ref) });
            if (r.ok && r.changed && o.undo !== true) out.undo = { char: p.char, id: p.id, beforePinned: r.before, after: r.after };
            return out;
        } catch (_e) { out.reason = 'thrown'; return out; }
    }
    function forgetRow(host, ref, opts) {
        const p = parseMemoryRef(ref), o = opts || {}, slot = memorySlot(host);
        const out = { ok: false, reason: '', changed: false, ref: String(ref == null ? '' : ref), undo: null };
        if (!p) { out.reason = 'not-memory-row'; return out; }
        if (!slot) { out.reason = 'memory-slot-absent'; return out; }
        /* [L29-BA18 收口] 退路器官（index.js 的 OrganFallback）**有同名方法**，所以下面那句
         *   `typeof slot.deleteMemory !== 'function'` 对它是拦不住的：它会一路走到真调用，
         *   拿到常量 false，于是 reason 落 not-found —— 面板对玩家说「这条已经没有了」，
         *   而真相是这个宿主**根本没有删除能力**（organs 模块缺席）。
         *   这就是本包要收的那笔账，也是上一版只查方法面漏掉的那一格：
         *   方法面「有」不等于能力「有」。退路器官的构造函数写死 `_absent = true`，
         *   这里先认这个标记，再去查方法面。 */
        if (slot._absent === true) {
            out.reason = (o.undo === true) ? 'memory-restore-absent' : 'memory-delete-absent';
            return out;
        }
        /* [P2-12 二次确认] 第二层落在**真源**上，不只在面板上：
         *   面板确认只是「问了一句」，这里才是「没确认就一个字都不动」。
         *   撤销（undo）本身是恢复动作，不破坏，放行。 */
        if (o.undo !== true) {
            const gate = confirmGate('row.forget', o);
            if (gate) return Object.assign(out, { reason: gate.reason, confirm: gate.confirm });
        }
        try {
            /* [L29-BA18 旧入口收口] 这里原先写的是 `slot.deleteMemory ?.(...)`（可选链直调）：
             *   宿主 slot 上根本没有这个方法时，可选链给出 undefined，于是
             *   `undefined === true` 为假，reason 就落 `not-found`。
             *   那是本仓反复治的那笔老账：「判不了」被写成「没有」——面板会对玩家说
             *   「这条已经没有了」，而真相是「这个宿主没提供删除能力」。
             *   改成先查方法面：没有实现就明说 `memory-delete-absent` /
             *   `memory-restore-absent`，不再退化成 not-found。 */
            if (o.undo === true) {
                if (typeof slot.restoreMemory !== 'function') { out.reason = 'memory-restore-absent'; return out; }
                const ok = slot.restoreMemory(p.char, p.id);
                out.ok = ok === true; out.changed = out.ok; out.reason = out.ok ? 'restored' : 'not-found'; return out;
            }
            if (typeof slot.deleteMemory !== 'function') { out.reason = 'memory-delete-absent'; return out; }
            const ok = slot.deleteMemory(p.char, p.id, { deletedBy: 'memory-center', reason: 'manual-forget' });
            out.ok = ok === true; out.changed = out.ok; out.reason = out.ok ? 'forgotten' : 'not-found';
            if (out.ok) out.undo = { char: p.char, id: p.id };
            return out;
        } catch (_e) { out.reason = 'thrown'; return out; }
    }
    /* [P2-4 撤销栈可视化] 把宿主 `_auditStack` 折成可复算的**只读**面。
     *   【为什么只标「下一项」而不是每条给按钮】栈是 LIFO，`undoLastOp` 只 pop 栈顶；
     *     给每条一个「撤销」按钮就是承诺「可任选撤销某一项」——那是假的（会打乱
     *     依赖关系，比如先撤销 A 再撤销 B 与反过来结果不同）。故面板只说清
     *     「下一次撤销的是哪一项」，剩下的按顺序撤。
     *   【为什么描述要认两个字段】本栈有两处写入点：面板自身 push `{desc, undo}`，
     *     `_memOps` 推的是带 `label` 的对象。只认一个字段会让另一半条目显示空白。
     *     两个都没有就落「未命名操作」，**不编造**内容。
     *   【为什么出副本】面板渲染不得反向影响栈（改 items 不能改 stack），否则
     *     「可视化」会变成第二份状态。 */
    const AUDIT_CAP = 30;
    function auditStackFace(stack, opts) {
        const o = (opts && typeof opts === 'object') ? opts : {};
        const cap = Number.isFinite(Number(o.cap)) && Number(o.cap) > 0 ? Math.floor(Number(o.cap)) : AUDIT_CAP;
        const arr = Array.isArray(stack) ? stack : [];
        const count = arr.length;
        const items = [];
        for (let i = count - 1; i >= 0; i--) {
            const x = (arr[i] && typeof arr[i] === 'object') ? arr[i] : {};
            const raw = String(x.desc == null ? (x.label == null ? '' : x.label) : x.desc).trim();
            items.push({
                index: i,
                desc: raw || '未命名操作',
                hasUndo: typeof x.undo === 'function',
                next: i === count - 1
            });
        }
        const top = items[0] || null;
        return {
            kind: 'memory-center-audit-stack', count: count, cap: cap, items: items,
            empty: count === 0,
            nextIndex: top ? top.index : -1,
            nextDesc: top ? top.desc : '',
            nextUndoable: top ? top.hasUndo : false,
            overCap: count >= cap,
            writesNothing: true,
            note: count === 0
                ? '暂无可撤销的人工干预'
                : (count >= cap
                    ? '栈已到上限 ' + cap + ' 项：再推入会丢弃最旧一项（丢弃数不单独记账）'
                    : '栈顶一项即下一次撤销的对象')
        };
    }
    /** 自述：缺哪一格、缺了会怎样（只读、不抛）。 */
    function describe(deps) {
        const d = (deps && typeof deps === 'object') ? deps : {};
        const missing = [];
        for (const need of REQUIRED_DEPS) if (d[need.key] === undefined || d[need.key] === null) missing.push({ key: need.key, why: need.why });
        const ka = keysAligned(d);
        return {
            kind: 'memory-center-describe', version: CENTER_VERSION,
            views: VIEW_STATES.slice(), actions: ACTIONS.length, uiFields: UI_FIELDS.length,
            present: REQUIRED_DEPS.length - missing.length, total: REQUIRED_DEPS.length,
            missing: missing, keysAligned: ka.ok, keysUnaligned: ka, complete: missing.length === 0 && ka.ok && UI_FIELDS.length > 0,
            writesNothing: true,
            note: missing.length ? '缺依赖 => 相应能力不可用（逐条见 missing）' : '依赖齐备'
        };
    }

    /** 自证：四态词表穷尽 + 动作声明零写口自洽 + 挂载面完整 + 幂等（同一入参两次同形）。 */
    function selfCheck(deps) {
        const d = (deps && typeof deps === 'object') ? deps : {};
        const ka = keysAligned(d);
        /* ① 动作声明自洽：`writes:true` 的必须是 write，`writes:false` 的不得是 write。 */
        let actionsCoherent = true;
        for (const a of ACTIONS) if ((a.kind === 'write') !== (a.writes === true)) actionsCoherent = false;
        /* ② 幂等：同一 state 两次 loadState / buildSpec / saveState 必须逐字相同（无模块级可变状态）。 */
        const probe = d.__probeState || blankState();
        let idempotent = false;
        try {
            const a = JSON.stringify(loadState(probe));
            const b = JSON.stringify(loadState(probe));
            const c = JSON.stringify(buildSpec(probe));
            const e = JSON.stringify(buildSpec(probe));
            idempotent = (a === b) && (c === e);
        } catch (_e) { idempotent = false; }
        return {
            viewsComplete: VIEW_STATES.length === 6,   /* [P2-10] 补 loading 后为六态 */
            actionsCoherent: actionsCoherent,
            uiFieldsMapped: UI_FIELDS.every((f) => typeof f.specKey === 'string' && f.specKey.length > 0),
            keysAligned: ka.ok,
            idempotent: idempotent,
            writesNothing: true,
            ok: VIEW_STATES.length === 6 && actionsCoherent
                && UI_FIELDS.every((f) => typeof f.specKey === 'string' && f.specKey.length > 0)
                && ka.ok && idempotent
        };
    }

    /** 诊断一行（纯字符串，不抛）。**四态分开写**。 */
    function line(face) {
        try {
            const f = face || {};
            const parts = ['记忆控制中心 ' + (f.view || 'panel')];
            if (f.reason) parts.push('因 ' + f.reason);
            const p = f.pager || {};
            parts.push('命中 ' + (p.total || 0) + ' 条 · 第 ' + (p.page || 1) + '/' + (p.pages || 1) + ' 页');
            if (f.rows && f.rows.length) parts.push('本页 ' + f.rows.length + ' 条');
            const saved = Array.isArray(f.saved) ? f.saved.length : 0;
            if (saved) parts.push('保存条件 ' + saved + ' 条');
            const un = (f.actions || []).filter((a) => a.unavailable).length;
            if (un) parts.push('不可用动作 ' + un);
            return parts.join(' · ');
        } catch (_e) { return '—（控制中心异常）'; }
    }

    /* [P2-8 键盘全路径] 键盘可达性判据：吃**这一次真渲染出来的 HTML 串**，逐标签判，不碰 DOM。
     *
     *   为什么按渲染产物判，而不是按「面板代码里写了 keydown」判：
     *     有监听器只是**自我声明**。用户按 Tab 能不能走到某个可点元素，取决于那个元素
     *     在不在 Tab 序里（原生可聚焦，或显式 tabindex >= 0）。所以这里只看产物。
     *
     *   判据（逐元素，全部可复算）：
     *     · button / select / textarea / input(非 hidden) / a[href] -> 天然可达；
     *     · 非原生但带 data-mc / data-action / class 含 ls-btn 的 -> 必须 tabindex >= 0 **且**
     *       role="button"，缺一即洞（reason: no-tabindex / no-role）；
     *     · 原生可聚焦却被写成 tabindex="-1" -> 洞（tabindex-negative）：
     *       被从 Tab 序里摘掉的可点元素不叫「已支持键盘」，叫「故意摘下」；
     *     · disabled / aria-disabled="true" -> 记 inert：既不记可达也不记洞（它本来就不该被激活）。
     *
     *   空串或无任何可点元素时 ok === false（reason: empty）—— 空页面不许冒充「全达标」。
     */
    function keyboardCoverage(html) {
        const src = String(html == null ? '' : html);
        const NATIVE = { BUTTON: 1, SELECT: 1, TEXTAREA: 1, INPUT: 1, A: 1 };
        const out = {
            kind: 'memory-center-keyboard-coverage', ok: false, reason: '',
            activatable: 0, reachable: 0, inert: 0, holes: [], writesNothing: true, note: ''
        };
        const re = /<([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>/g;
        let m;
        while ((m = re.exec(src)) !== null) {
            const tag = String(m[1] || '').toUpperCase();
            const attrs = String(m[2] || '');
            const typeM = /\btype\s*=\s*"([^"]*)"/i.exec(attrs);
            const type = typeM ? String(typeM[1]).toLowerCase() : '';
            const hasHref = /\bhref\s*=/.test(attrs);
            /* 原生路径：天生在 Tab 序里、回车/Space 就能激活。 */
            const native = NATIVE[tag] === 1 && !(tag === 'INPUT' && type === 'hidden') && (tag !== 'A' || hasHref);
            const mcM = /\bdata-mc\s*=\s*"([^"]*)"/i.exec(attrs);
            const actM = /\bdata-action\s*=\s*"([^"]*)"/i.exec(attrs);
            const clsM = /\bclass\s*=\s*"([^"]*)"/i.exec(attrs);
            const btnCls = !!(clsM && /(^|\s)ls-btn(\s|$)/.test(String(clsM[1])));
            if (!native && !mcM && !actM && !btnCls) continue;
            out.activatable++;
            const mark = mcM ? ('data-mc=' + String(mcM[1]))
                : (actM ? ('data-action=' + String(actM[1]))
                    : (tag.toLowerCase() + (btnCls ? '.ls-btn' : '')));
            const disabled = /\bdisabled\b/i.test(attrs) || /\baria-disabled\s*=\s*"true"/i.test(attrs);
            const tabM = /\btabindex\s*=\s*"(-?\d+)"/i.exec(attrs);
            const tab = tabM ? parseInt(tabM[1], 10) : null;
            const roleM = /\brole\s*=\s*"([^"]*)"/i.exec(attrs);
            const role = roleM ? String(roleM[1]).toLowerCase() : '';
            if (disabled) { out.inert++; continue; }
            if (native) {
                if (tab !== null && tab < 0) { out.holes.push({ tag: tag.toLowerCase(), marker: mark, reason: 'tabindex-negative' }); continue; }
                out.reachable++; continue;
            }
            if (tab === null || tab < 0) { out.holes.push({ tag: tag.toLowerCase(), marker: mark, reason: 'no-tabindex' }); continue; }
            if (role !== 'button') { out.holes.push({ tag: tag.toLowerCase(), marker: mark, reason: 'no-role' }); continue; }
            out.reachable++;
        }
        out.ok = out.holes.length === 0 && out.activatable > 0;
        out.reason = out.holes.length ? 'keyboard-holes' : (out.activatable ? '' : 'empty');
        out.note = out.ok
            ? (out.reachable > 0
                ? ('键盘可达 ' + out.reachable + '/' + out.activatable + '（Enter/Space 激活，Esc 逐层退出）')
                /* 全 inert（每个可点元素都标了不可用）：没有洞，但也没有可激活的东西 ——
                 *   写「键盘可达 0/N」会被读成「键盘坏了」，照实说清是哪一种。 */
                : ('可点 ' + out.activatable + ' 个全部标为不可用（inert），没有一个可激活'))
            : (out.activatable
                ? ('可点 ' + out.activatable + ' 个，其中 ' + out.holes.length + ' 个不在 Tab 序里')
                : '这一面没有可点元素（空页面不算达标）');
        return out;
    }

    /* [P2-9 焦点归还] 归还判定（纯函数）：吃宿主递来的**现场报告**，折成一面可判的结果。
     *
     *   为什么必须有它：修前的归还是 `if (back && back.focus) back.focus()` ——
     *   元素在关窗期间被重绘替换、或者 focus() 被拒时，这一句什么都不做也**什么都不说**。
     *   玩家只感到「Tab 从页面开头重来」，而且无从归因：是原入口没了？还是压根没还？
     *
     *   现场报告（宿主真读得到的那几项，不猜）：
     *     had        打开弹层前是否真有焦点落点（body/documentElement 不算）
     *     inDoc      那个落点现在还在文档里吗（document.contains）
     *     focusable  它有 focus 方法吗
     *     called     focus() 是否真的调用成功（抛错即 false）
     *     restored   focus() 之后 document.activeElement 是否真的就是它
     *     desc       落点的可辨识描述（标签 + aria-label/文本前若干字）
     *
     *   判定次序即处置次序：还回去了 > 本来就没有落点 > 落点没了 > 落点不可聚焦 >
     *     focus() 抛错 > 调了但没落上。后四种一律 lost=true 并具名。
     *   `no-previous` 记 ok=true：打开前焦点在页面根，没有任何东西可丢，不算丢失。
     */
    function focusReturnFace(report) {
        const out = {
            kind: 'memory-center-focus-return', ok: false, reason: '', restored: false, lost: false,
            who: '', note: '', writesNothing: true
        };
        const r = (report && typeof report === 'object') ? report : null;
        if (!r) { out.reason = 'no-report'; out.note = '没有归还现场（宿主没递报告，判不了）'; return out; }
        out.who = String(r.desc == null ? '' : r.desc);
        out.restored = r.restored === true;
        const who = out.who || '未记名的入口';
        if (out.restored) { out.ok = true; out.reason = 'restored'; out.note = '焦点已还给' + who; return out; }
        if (r.had !== true) { out.ok = true; out.reason = 'no-previous'; out.note = '打开弹层前焦点在页面根，没有可归还的入口（不算丢失）'; return out; }
        out.lost = true;
        if (r.inDoc === false) { out.reason = 'previous-removed'; out.note = '原入口已不在文档里（关窗期间被重绘或移除）：' + who; return out; }
        if (r.focusable === false) { out.reason = 'not-focusable'; out.note = '原入口没有 focus 方法，还不了焦点：' + who; return out; }
        if (r.called === false) { out.reason = 'focus-threw'; out.note = '调 focus() 抛错，焦点没动：' + who; return out; }
        out.reason = 'focus-refused';
        out.note = '已调 focus 但焦点没落在原入口（被别的元素抢走或它不接受焦点）：' + who;
        return out;
    }

    /* [P2-10 三态分离] 逐态呈现表：三元组（色档 tone / 图标 icon / 标签 label）+ 一句 hint。
     *   为什么要有这张表：修前 `data-view` 只背了一个英文态名，三态在界面上**同色同形**，
     *   玩家只能读懂「能不能点」，读不出「是没查、还没读完、还是坏了」。三态的处置完全不同：
     *   空 -> 换条件；加载中 -> 等；错误 -> 修面。同形就是把三种处置混成一种。
     *
     *   色档只有五档（neutral / ok / muted / info / danger）：档位数少于状态数是有意的 ——
     *   panel 与 result 共用 neutral 档（都没在报异样），但 label/hint 仍各不相同。
     *   判据 `stateToneFace` 的 distinctKey 就是「档 + 图标 + 标签」三元组，可复算两两是否同形。
     */
    /* ── [P2-18 结构快照回归] 结构 hash 冻结，变了要能说清为什么 ──
     * 为什么要有这条：这一面的 DOM 结构是玩家能点的东西。结构悄悄变了（少一层容器、
     *   徽标换成 span、按钮丢了 data- 属性），渲染串照样「看起来对」，但键盘路径、点击委托、
     *   样式选择器可能一起失效 —— 而没有任何一条现有判据会红。
     *
     * 口径：只冻结**结构**，不冻结文案。
     *   · 入骨架的：标签名 + 属性名（class / type / role / tabindex / aria-* / data-*）；
     *   · 属性值：结构类属性（class / type / role / data-mc-* / data-view 等）计入值；
     *     名字里带 label / text 的属性只计名字不计值 —— 否则改一句文案就红，
     *     那不是结构回归，是文案回归（文案的事 P2-15 管）。
     *   · 文本节点、注释、style/id 一律不入骨架。
     * hash 用 djb2（33 乘 + 异或），32 位无符号转十六进制：稳定、可复算、不依赖依赖。
     */
    const STRUCT_ATTR_NAME = /^(class|type|role|tabindex|aria-[a-z-]+|data-[a-z-]+)$/;
    /** 这些属性只记名字不记值：值是文案，改文案不该让结构快照红。 */
    const STRUCT_VALUE_SKIP = /(label|text)/;

    /** 把渲染串抽成结构骨架（一行一个节点，形如 `div[class=ls-mc data-view=list]`）。 */
    function structSkeleton(html) {
        const src = text(html, 400000);
        const out = [];
        const tagRe = /<([a-zA-Z][a-zA-Z0-9-]*)((?:\s+[a-zA-Z-]+(?:="[^"]*")?)*)\s*\/?>/g;
        let m;
        while ((m = tagRe.exec(src))) {
            const tag = String(m[1] || '').toLowerCase();
            if (!tag) continue;
            const rawAttrs = m[2] || '';
            const pairs = [];
            const attrRe = /([a-zA-Z-]+)(?:="([^"]*)")?/g;
            let a;
            while ((a = attrRe.exec(rawAttrs))) {
                const name = String(a[1] || '').toLowerCase();
                if (!STRUCT_ATTR_NAME.test(name)) continue;
                if (STRUCT_VALUE_SKIP.test(name)) { pairs.push(name); continue; }
                pairs.push(a[2] === undefined ? name : (name + '=' + String(a[2])));
            }
            pairs.sort();
            out.push(tag + (pairs.length ? ('[' + pairs.join(' ') + ']') : ''));
        }
        return out;
    }

    /** djb2：结构骨架数组算出 32 位十六进制。 */
    function structHash(nodes) {
        const list = Array.isArray(nodes) ? nodes : [];
        let h = 5381;
        for (const s of list) {
            const str = String(s);
            for (let i = 0; i < str.length; i++) h = (((h * 33) ^ str.charCodeAt(i)) >>> 0);
        }
        return h.toString(16);
    }

    /** 结构快照：node 数 + hash +（可选）骨架。不做任何写操作。 */
    function structFace(html, opts) {
        const o = (opts || typeof opts === 'object') ? opts : {};
        const nodes = structSkeleton(html);
        const out = {
            kind: 'memory-center-struct', total: nodes.length, hash: structHash(nodes),
            skeleton: [], ok: true, reason: '', note: '', writesNothing: true
        };
        if (o.withSkeleton === true) out.skeleton = nodes.slice();
        if (out.total === 0) {
            out.ok = false;
            out.reason = 'empty-struct';
            out.note = '渲染串里一个标签都没有（不是结构为空，是这一串根本不像 HTML），判不了';
            return out;
        }
        out.note = ('结构 ' + out.total + ' 个节点，hash ' + out.hash + '（文案不入骨架，改文案不会让快照红）');
        return out;
    }

    /** 两份骨架的差异：第一个分叉点在哪、前后各是什么，加了几个节点、少了几个。 */
    function structDiff(before, after) {
        const a = Array.isArray(before) ? before.map(String) : [];
        const b = Array.isArray(after) ? after.map(String) : [];
        const out = {
            kind: 'memory-center-struct-diff', same: false, at: -1, before: '', after: '',
            added: 0, removed: 0, writesNothing: true, note: ''
        };
        const n = Math.min(a.length, b.length);
        let i = 0;
        for (; i < n; i++) if (a[i] !== b[i]) break;
        if (i === n && a.length === b.length) {
            out.same = true;
            out.at = -1;
            out.note = '两份结构逐节点相同（' + a.length + ' 个节点），快照没动';
            return out;
        }
        out.at = i;
        out.before = a[i] === undefined ? '(没有这一节点)' : a[i];
        out.after = b[i] === undefined ? '(没有这一节点)' : b[i];
        out.added = Math.max(0, b.length - a.length);
        out.removed = Math.max(0, a.length - b.length);
        out.note = ('第一个分叉在第 ' + (i + 1) + ' 个节点：'
            + out.before + ' 变成 ' + out.after
            + '（总节点 ' + a.length + ' 变 ' + b.length + '）');
        return out;
    }

    /* ── [P2-17 面板自证] data-view 与绑定表双向核对 ──
     * 为什么要有这条判据：`data-view` 是界面对自己的**声明**（我现在处在哪个视图 / 这张卡点了
     *   会去哪个视图）。声明与接线是两份东西，写错谁都不会报错 ——
     *   卡上写 `data-view="povs"` 而分派里没有 povs 分支，玩家点了什么也不发生，控制台一声不响。
     *   所以判据必须是**双向**的：
     *     · unbound（卡有、表无）：界面说了却没人接 —— 红，等于假按钮；
     *     · unwired（表有、卡无）：有接线却没有入口 —— 只作读数，因为入口可以是程序调用
     *       （`plugin.showBrowser('memorycenter')` 就不是靠卡片进来的）；
     *     · duplicate（同一串里同值出现多次）：只作读数（同一视图可能真有两处入口）。
     * 真读数（本项结论）：settings-ui 里 29 个 data-view 卡片与 29 个 `viewType === '...'` 分支
     *   完全对齐，没有假按钮。从今天起这条数由判据看着，不再靠人眼。
     */
    function bindFace(cards, table, opts) {
        const o = (opts || typeof opts === 'object') ? opts : {};
        const list = Array.isArray(cards) ? cards : [];
        const allow = Array.isArray(table) ? table : VIEW_STATES.slice();
        const label = text(o.label, 40) || '视图入口';
        const out = {
            kind: 'memory-center-bind', label: label, cards: [], table: [], total: 0,
            unbound: [], unwired: [], duplicate: [], ok: false, reason: '', note: '', writesNothing: true
        };
        const seen = [];
        for (const raw of list) {
            const v = text(raw, 40);
            if (!v) continue;
            if (seen.indexOf(v) >= 0) { if (out.duplicate.indexOf(v) < 0) out.duplicate.push(v); continue; }
            seen.push(v);
        }
        out.cards = seen.slice();
        out.table = allow.slice().map((x) => text(x, 40)).filter(Boolean);
        out.total = seen.length;
        if (out.total === 0) {
            out.reason = 'no-cards';
            out.note = '这一串里一个 data-view 都没有（没声明任何入口），判不了 —— 别当成通过';
            return out;
        }
        out.unbound = seen.filter((v) => out.table.indexOf(v) < 0);
        out.unwired = out.table.filter((v) => seen.indexOf(v) < 0);
        out.ok = out.unbound.length === 0;
        out.reason = out.ok ? '' : 'unbound-views';
        out.note = out.ok
            ? (label + '：' + out.total + ' 个入口全部有接线'
                + (out.unwired.length ? ('；接线里另有 ' + out.unwired.length + ' 个本串未出现（读数，可能是程序调用入口）') : '')
                + (out.duplicate.length ? ('；同值重复 ' + out.duplicate.length + ' 个（读数）') : ''))
            : (label + '：' + out.unbound.length + ' 个入口没有接线（点了不会有任何反应）：' + out.unbound.join('、'));
        return out;
    }

    /** 视图词表与呈现表双向核对：词表里的每一态都要有档，每个档也都要在词表里。 */
    function viewsAligned() {
        const views = VIEW_STATES.slice();
        const tones = Object.keys(STATE_TONES);
        const unstyled = views.filter((v) => tones.indexOf(v) < 0);
        const orphan = tones.filter((v) => views.indexOf(v) < 0);
        const ok = unstyled.length === 0 && orphan.length === 0;
        return {
            kind: 'memory-center-views-aligned', views: views.length, tones: tones.length,
            unstyled: unstyled, orphan: orphan, ok: ok,
            reason: ok ? '' : (unstyled.length ? 'unstyled-views' : 'orphan-tones'),
            writesNothing: true,
            note: ok
                ? ('视图词表 ' + views.length + ' 态与呈现表 ' + tones.length + ' 档一一对应，没有「到不了的态」')
                : ((unstyled.length ? ('这些态在界面上没有呈现档（同色同形）：' + unstyled.join('、') + ' ') : '')
                    + (orphan.length ? ('这些呈现档在词表里没有对应态（永远到不了）：' + orphan.join('、')) : ''))
        };
    }

    /* ── [P2-16 深色模式] 颜色令牌化 + 对比度判据 ──
     * 为什么要有这套判据：颜色是否可读不能靠眼睛投票。WCAG 2.1 的相对亮度是可复算的，
     *   于是「这面的字在深色底上还看得清吗」变成一条能红的读数，而不是设计口味之争。
     *
     * 修前实测（本项跑出来才发现）：浅色套里三处小字不达标 ——
     *   text-3 on bg-1/2/3 = 3.65 / 3.41 / 3.12（11px 徽标与提示都用它）、
     *   warn on bg-1/2/3 = 3.70 / 3.45 / 3.16（遮蔽徽标）、success on bg-2/bg-3 = 4.40 / 4.03。
     *   AA 对小字要求 4.5，这三处本来就红。本轮把 text-3 / warn / success 加深到
     *   #6f6657 / #855c20 / #2b7048（最低 4.52），并给深色套新配一套（最低 5.43）。
     *
     * 口径：正文与小字 4.5:1（CONTRAST_TEXT_MIN），图形与边界 3:1（CONTRAST_UI_MIN）。
     * 不纳入判定的东西写明白，别让人觉得漏了：
     *   · text-4（placeholder）与 alpha 令牌（--ls-line 等）不进红绿：placeholder 若升到
     *     4.5 就与次要正文同深、失去「这只是占位」的语义；alpha 令牌要先合成到背景上才可算，
     *     本项不做合成；
     *   · 令牌表只覆盖**记忆控制中心这一面**真正用到的颜色，不假装覆盖全仓；
     *   · 深色套只声明在本面板容器上，不改 css/ 下的静态样式表（那是另一处，不在本项）。
     */
    const CONTRAST_TEXT_MIN = 4.5;
    const CONTRAST_UI_MIN = 3;
    const THEME_TOKENS = Object.freeze({
        light: Object.freeze({
            'bg-1': '#fbf7f0', 'bg-2': '#f5efe4', 'bg-3': '#ede5d7',
            'text': '#241f18', 'text-2': '#5b5344', 'text-3': '#6f6657',
            'accent': '#2f6f63', 'warn': '#855c20', 'danger': '#b3402f', 'success': '#2b7048'
        }),
        dark: Object.freeze({
            'bg-1': '#14110d', 'bg-2': '#1c1813', 'bg-3': '#241f18',
            'text': '#f2ece0', 'text-2': '#c9c0ad', 'text-3': '#9d947f',
            'accent': '#6db3a3', 'warn': '#d3a25c', 'danger': '#e07462', 'success': '#7fbf95'
        })
    });
    /** 这一面**真实存在**的「前景 on 背景」组合（每条都对得上 CSS 里的用法，不是凑数）。 */
    const THEME_PAIRS = Object.freeze([
        Object.freeze({ fg: 'text', bg: 'bg-1', where: '正文与行标题（bg-1 是弹层底）' }),
        Object.freeze({ fg: 'text', bg: 'bg-2', where: '正文落在 header 与输入框底' }),
        Object.freeze({ fg: 'text-2', bg: 'bg-1', where: '次要正文（行元信息）' }),
        Object.freeze({ fg: 'text-2', bg: 'bg-2', where: '次要正文落在 bg-2' }),
        Object.freeze({ fg: 'text-3', bg: 'bg-1', where: '11px 弱文本（只读徽标 / 提示行）' }),
        Object.freeze({ fg: 'text-3', bg: 'bg-2', where: '11px 弱文本落在 bg-2' }),
        Object.freeze({ fg: 'text-3', bg: 'bg-3', where: '11px 弱文本落在 bg-3' }),
        Object.freeze({ fg: 'accent', bg: 'bg-1', where: '组标题与可编辑徽标' }),
        Object.freeze({ fg: 'accent', bg: 'bg-2', where: '可编辑徽标落在 bg-2' }),
        Object.freeze({ fg: 'warn', bg: 'bg-1', where: '遮蔽徽标与判不了档' }),
        Object.freeze({ fg: 'warn', bg: 'bg-2', where: '遮蔽徽标落在 bg-2' }),
        Object.freeze({ fg: 'danger', bg: 'bg-1', where: '面不可用 / 卡档读数' }),
        Object.freeze({ fg: 'success', bg: 'bg-1', where: '成功回执' })
    ]);
    /** 不进红绿、只作读数的令牌（口径见上方注释，不是漏掉）。 */
    const THEME_ADVISORY = Object.freeze(['text-4', 'line', 'line-strong', 'line-subtle', 'accent-soft', 'warn-soft', 'danger-soft']);

    /** hex（#rgb / #rrggbb）归一；不是 hex 一律 null（判不了就说判不了，不猜）。 */
    function hexOf(v) {
        const t0 = text(v, 9).trim();
        const m = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.exec(t0);
        if (!m) return null;
        let h = m[1];
        if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
        return '#' + h.toLowerCase();
    }

    /** sRGB 相对亮度（WCAG 2.1）：每通道先线性化，再按 0.2126 / 0.7152 / 0.0722 加权。 */
    function relLuminance(v) {
        const h = hexOf(v);
        if (!h) return null;
        const lin = [1, 3, 5].map((i) => {
            const c = parseInt(h.substr(i, 2), 16) / 255;
            return c <= 0.04045 ? (c / 12.92) : Math.pow((c + 0.055) / 1.055, 2.4);
        });
        return Math.round((0.2126 * lin[0] + 0.7152 * lin[1] + 0.0722 * lin[2]) * 10000) / 10000;
    }

    /** 对比度 = (亮 + 0.05) / (暗 + 0.05)，与前后景顺序无关；给不出就 null。 */
    function contrastRatio(a, b) {
        const la = relLuminance(a);
        const lb = relLuminance(b);
        if (la === null || lb === null) return null;
        const hi = la > lb ? la : lb;
        const lo = la > lb ? lb : la;
        return Math.round(((hi + 0.05) / (lo + 0.05)) * 100) / 100;
    }

    /** 一套主题的逐对读数：任一对比度低于该对的下限即 ok=false（不达标即红）。 */
    function contrastFace(scheme, opts) {
        const o = (opts && typeof opts === 'object') ? opts : {};
        const name = text(scheme, 12) || 'light';
        const table = Object.prototype.hasOwnProperty.call(THEME_TOKENS, name) ? THEME_TOKENS[name] : null;
        const out = {
            kind: 'memory-center-contrast', scheme: name, total: 0, min: CONTRAST_TEXT_MIN,
            worst: null, fails: [], badTokens: [], rows: [], advisory: THEME_ADVISORY.slice(),
            ok: false, reason: '', note: '', writesNothing: true
        };
        if (!table) {
            out.reason = 'unknown-scheme';
            out.note = '未登记的主题：' + name + '（只有 light / dark 两套，别拿随便的值当主题）';
            return out;
        }
        const pairs = Array.isArray(o.pairs) ? o.pairs : THEME_PAIRS;
        for (const p of pairs) {
            const fgKey = text(p && p.fg, 24);
            const bgKey = text(p && p.bg, 24);
            const where = text(p && p.where, 60);
            const min = (typeof (p && p.min) === 'number') ? p.min : CONTRAST_TEXT_MIN;
            const fg = Object.prototype.hasOwnProperty.call(table, fgKey) ? table[fgKey] : null;
            const bg = Object.prototype.hasOwnProperty.call(table, bgKey) ? table[bgKey] : null;
            if (!fg || !bg) {
                out.badTokens.push(fgKey + ' / ' + bgKey);
                continue;
            }
            const r = contrastRatio(fg, bg);
            const row = { fg: fgKey, bg: bgKey, where: where, ratio: r, min: min, ok: (r !== null && r >= min) };
            out.rows.push(row);
            if (!row.ok) out.fails.push(row);
        }
        out.total = out.rows.length;
        if (out.total === 0) {
            out.reason = 'no-pairs';
            out.note = '没有可判的令牌对（这一面一条前景/背景关系都没登记），判不了';
            return out;
        }
        let worst = null;
        for (const r of out.rows) {
            if (!worst || r.ratio < worst.ratio) worst = r;
        }
        out.worst = worst;
        out.ok = out.fails.length === 0 && out.badTokens.length === 0;
        out.reason = out.badTokens.length ? 'bad-token' : (out.fails.length ? 'contrast-fail' : '');
        out.note = out.ok
            ? ('这一套 ' + out.total + ' 对全部达标，最低 ' + worst.ratio + ':1（' + worst.fg + ' on ' + worst.bg + '，' + worst.where + '）')
            : (out.reason === 'bad-token'
                ? ('令牌对里有取不到的令牌：' + out.badTokens.join('、') + '（判不了，不是通过）')
                : ('有 ' + out.fails.length + ' 对低于 ' + CONTRAST_TEXT_MIN + ':1：'
                    + out.fails.map((r) => (r.fg + ' on ' + r.bg + ' = ' + r.ratio + '（要求 ' + r.min + '）')).join('；')));
        return out;
    }

    /** 两套主题一起判：任一不达标即红 —— 深色不是「另算一套标准」。 */
    function themeFace(opts) {
        const light = contrastFace('light', opts);
        const dark = contrastFace('dark', opts);
        const ok = light.ok && dark.ok;
        return {
            kind: 'memory-center-theme', ok: ok,
            schemes: ['light', 'dark'], light: light, dark: dark,
            reason: ok ? '' : ((light.reason || dark.reason) || 'contrast-fail'),
            writesNothing: true,
            note: ok
                ? ('两套主题都达标：浅色最低 ' + light.worst.ratio + ':1、深色最低 ' + dark.worst.ratio + ':1'
                    + '（共 ' + (light.total + dark.total) + ' 对；' + THEME_ADVISORY.length + ' 个 alpha / placeholder 令牌未纳入，口径见注释）')
                : ('对比度不达标：' + (light.ok ? '' : ('浅色 ' + light.note + ' ')) + (dark.ok ? '' : ('深色 ' + dark.note)))
        };
    }

    /* ── [P2-15 i18n 键表] 这一面的文案全部走键，缺键当场报红 ──
     *   为什么键表只覆盖「记忆控制中心这一面」：全仓文案迁表是一次独立的大工程，
     *   混在本项里做会把「到底迁没迁完」变成一句空话。这里的口径是**范围明确**：
     *   这一面（态词 / 可达性徽标 / 确认按钮 / 回执三档 / 读数三档）的文案都必须经 t() 取。
     *   缺键不静默：t() 返回 `[missing:键]` 让它在界面上现形，判据 i18nFace 再把缺键逐条点名。 */
    const I18N = Object.freeze({
        'mc.state.panel': '待查',
        'mc.state.result': '有命中',
        'mc.state.empty': '确实没有',
        'mc.state.loading': '读取中',
        'mc.state.unknown': '判不了',
        'mc.state.error': '面不可用',
        'mc.access.editable': '可编辑',
        'mc.access.disposition': '可处置 · 改不了正文',
        'mc.access.readonly': '只读 · 查询结果',
        'mc.access.masked': '只读 · 正文遮蔽',
        'mc.confirm.yes': '确认执行',
        'mc.confirm.no': '取消',
        'mc.confirm.hint': '{label} —— 再点一次才执行{undo}',
        'mc.receipt.ok': '成功',
        'mc.receipt.partial': '部分成功',
        'mc.receipt.failed': '失败',
        'mc.receipt.unknown': '不确定',
        'mc.perf.fast': '流畅',
        'mc.perf.notice': '可察觉',
        'mc.perf.slow': '卡'
    });

    /** 取词：缺键返回 `[missing:键]`（界面现形、判据能数），不抛、不返回 undefined。
     *   键必须是字符串：传对象/数字进来一律记成空键 —— 否则 `{}` 会变成 `[object Object]`，
     *   看着「有输出」，其实是把调用方的 bug 说成了有效文案。 */
    function t(key, vars) {
        const k = (typeof key === 'string') ? text(key, 60) : '';
        const raw = Object.prototype.hasOwnProperty.call(I18N, k) ? I18N[k] : null;
        const base = raw === null ? ('[missing:' + (k || '(空键)') + ']') : String(raw);
        const v = (vars && typeof vars === 'object') ? vars : null;
        if (!v) return base;
        return base.replace(/\{(\w+)\}/g, (_m, name) => (Object.prototype.hasOwnProperty.call(v, name) ? String(v[name]) : '{' + name + '}'));
    }

    /** 这一面**真正用到**的键（判据拿它跟键表双向核对）。新增文案必须在这里登记。 */
    const I18N_USED = Object.freeze([
        'mc.state.panel', 'mc.state.result', 'mc.state.empty', 'mc.state.loading', 'mc.state.unknown', 'mc.state.error',
        'mc.access.editable', 'mc.access.disposition', 'mc.access.readonly', 'mc.access.masked',
        'mc.confirm.yes', 'mc.confirm.no', 'mc.confirm.hint',
        'mc.receipt.ok', 'mc.receipt.partial', 'mc.receipt.failed', 'mc.receipt.unknown',
        'mc.perf.fast', 'mc.perf.notice', 'mc.perf.slow'
    ]);

    /** 双向核对：用到的键必须都在表里（缺键即红）；表里多出来的只作读数（不是错，可能是下一项要用）。 */
    function i18nFace(used, opts) {
        const o = (opts && typeof opts === 'object') ? opts : {};
        const list = Array.isArray(used) ? used : I18N_USED;
        const table = Object.keys(I18N);
        const seen = [];
        const missing = [];
        const dup = [];
        for (const raw of list) {
            const k = text(raw, 60);
            if (!k) continue;
            if (seen.indexOf(k) >= 0) { dup.push(k); continue; }
            seen.push(k);
            if (table.indexOf(k) < 0) missing.push(k);
        }
        const unused = table.filter((k) => seen.indexOf(k) < 0);
        return {
            kind: 'memory-center-i18n', total: table.length, used: seen.length,
            missing: missing, unused: unused, duplicate: dup,
            ok: missing.length === 0,
            reason: missing.length ? 'missing-keys' : '',
            writesNothing: true,
            note: missing.length
                ? ('缺键 ' + missing.length + ' 个：' + missing.join('、') + '（界面会显形为 [missing:键]，不许静默）')
                : ('这一面用到 ' + seen.length + ' 个键，键表 ' + table.length + ' 个，全部命中'
                    + (unused.length ? ('；表里另有 ' + unused.length + ' 个本面未用（只作读数）') : ''))
        };
    }

    const STATE_TONES = Object.freeze({
        panel: { tone: 'neutral', icon: 'sliders', label: t('mc.state.panel'), hint: '条件已就绪，还没有发起查询' },
        result: { tone: 'ok', icon: 'check-circle', label: t('mc.state.result'), hint: '面可查，且这次查到了结果' },
        empty: { tone: 'muted', icon: 'search', label: t('mc.state.empty'), hint: '面查过了，确实没有命中 —— 该换条件，不是面坏了' },
        loading: { tone: 'info', icon: 'clock', label: t('mc.state.loading'), hint: '账本还没载入回来，这一次不算结果 —— 等一等再判' },
        unknown: { tone: 'unknown', icon: 'help-circle', label: t('mc.state.unknown'), hint: '条件本身不成立（区间反转 / 翻过头 / 账本 id 未登记）' },
        error: { tone: 'danger', icon: 'warning', label: t('mc.state.error'), hint: '面本身取不到（内核缺席 / 抛错 / 九账全缺席）—— 要修面，不是换条件' }
    });

    /** [P2-10] 态 -> 呈现（纯函数，只读，不抛）。未登记的态落 unknown 档并具名。 */
    function stateToneFace(view) {
        const v = text(view, 20) || 'panel';
        const hit = STATE_TONES[v] || null;
        const def = hit || STATE_TONES.unknown;
        /* [P2-15] 态词已在 STATE_TONES 里走键（t('mc.state.*')），这里直接取用，不再二次取词 ——
         *   同一个词只允许一个出处。也**不给** `|| '判不了'` 这类兜底：t() 缺键返回
         *   `[missing:键]`（非空），那种兜底是死代码，只会让人误以为缺键有底。 */
        return {
            kind: 'memory-center-state-tone',
            view: v,
            known: !!hit,
            ok: !!hit,
            reason: hit ? '' : 'unregistered-view',
            tone: def.tone,
            icon: def.icon,
            label: def.label,
            hint: def.hint,
            /* distinctKey 用**真渲染出去的那个 label**：键表被误改成同值时，这条判据才会翻红。 */
            distinctKey: def.tone + '|' + def.icon + '|' + def.label,
            writesNothing: true
        };
    }

    /* [P2-11 只读与可写可辨] 逐行可达性判据（纯函数：只读入参，不写任何东西）。
     *
     *   落笔前先修正一个假设：账本投影行**不是**「纯只读」—— 它们带着 row.revoke / row.dispute
     *   这类真实写动作（能处置，但改不了正文）。所以可写性不是一个布尔，而是三档：
     *     · editable    有 owner 槽位（在 memoryRows 且带 memoryItem）= 正文可改；
     *     · disposition 没有 owner 槽位但有写类动作 = 能处置、改不了正文；
     *     · readonly    两者都没有 = 真只读（遮蔽行也算这档，它连正文都不给看）。
     *   修前的病灶正是把三档压成一档：行上没有任何标记，只能靠「有没有编辑按钮」猜。
     *
     *   遮蔽行另有一条硬规矩：**不发放写动作**（看都看不到正文却允许撤销/争议它，
     *   等于把不可见的对象交给不可逆的处置）。被挡下的写动作数单独报 `hiddenWrites`。
     *
     *   违规（点了真会出事，不是观感问题）：
     *     `editable-without-entry`：行说可编辑，却没有可用的 row.edit 入口
     *     （宿主没接 handler 时按钮是 disabled —— 徽标承诺了「可编辑」，按钮却点不动）。
     */
    function accessFace(face) {
        const f = face || {};
        const rows = Array.isArray(f.rows) ? f.rows : [];
        const mem = Array.isArray(f.memoryRows) ? f.memoryRows : [];
        const memRef = {};
        for (const m of mem) { if (m && m.ref) memRef[String(m.ref)] = m; }
        const acts = Array.isArray(f.actions) ? f.actions : [];
        const items = rows.concat(mem).map((r) => {
            const ref = String((r && r.ref) || '');
            const memHit = memRef[ref] || null;
            const isMem = !!(memHit && memHit.memoryItem);
            const masked = !!(r && r.masked === true);
            /* 真给出去的动作（遮蔽行已过写类过滤）与「被遮蔽挡下的写动作」分开算：
             *   前者决定界面档位，后者只作读数。 */
            const got = rowActionsFor(acts, 'row', isMem, masked);
            const gotRaw = rowActionsFor(acts, 'row', isMem, false);
            const writes = got.filter((a) => a && (a.declaredKind || a.kind) === 'write').map((a) => String(a.id || a.handlerId || ''));
            const hidden = masked
                ? gotRaw.filter((a) => a && (a.declaredKind || a.kind) === 'write' && writes.indexOf(String(a.id || a.handlerId || '')) < 0).length
                : 0;
            const edit = got.filter((a) => a && a.id === 'row.edit')[0] || null;
            const level = masked ? 'readonly' : (isMem ? 'editable' : (writes.length ? 'disposition' : 'readonly'));
            const out = {
                ref: ref,
                ledger: String((r && r.ledger) || ''),
                level: level,
                writable: level === 'editable',
                why: masked ? 'masked' : (isMem ? 'role-memory' : (writes.length ? 'ledger-disposition' : 'ledger-row')),
                writeActions: writes,
                hiddenWrites: hidden,
                editAvailable: !!(edit && edit.unavailable !== true),
                violation: ''
            };
            if (level === 'editable' && !out.editAvailable) out.violation = 'editable-without-entry';
            return out;
        });
        const byLevel = { editable: 0, disposition: 0, readonly: 0 };
        for (const x of items) byLevel[x.level] = (byLevel[x.level] || 0) + 1;
        const violations = items.filter((x) => x.violation).map((x) => ({ ref: x.ref, reason: x.violation, actions: x.writeActions }));
        const hiddenTotal = items.reduce((n, x) => n + (x.hiddenWrites || 0), 0);
        return {
            kind: 'memory-center-row-access',
            total: items.length,
            writableCount: byLevel.editable,
            dispositionCount: byLevel.disposition,
            readonlyCount: byLevel.readonly,
            byLevel: byLevel,
            hiddenWrites: hiddenTotal,
            violations: violations,
            items: items,
            ok: violations.length === 0,
            writesNothing: true,
            note: violations.length
                ? (violations.length + ' 行可达性自相矛盾（' + violations.map((v) => v.ref + ':' + v.reason).join('；') + '）')
                : ('可改正文 ' + byLevel.editable + ' 行 · 可处置 ' + byLevel.disposition + ' 行 · 只读 ' + byLevel.readonly
                    + ' 行（三档均已显式标注；遮蔽行另挡下 ' + hiddenTotal + ' 个写动作）')
        };
    }

    /* ── [P2-14 渲染性能读数] 每次渲染出一条可复算的读数：多久、多少行、每百行多少 ──
     *   为什么不是「感觉挺快」：慢是相对的 —— 30 行 40ms 与 300 行 40ms 是两件事，
     *   所以要同时给 ms 与行数，并算出「每百行毫秒」，让「行数涨了耗时没涨」这种判断有依据。
     *   三档按一帧预算写死：<=16ms 流畅 / <=50ms 可察觉 / >50ms 卡。 */
    const PERF_FAST_MS = 16;
    const PERF_NOTICE_MS = 50;
    function renderPerfFace(sample) {
        const x = (sample && typeof sample === 'object') ? sample : {};
        const ms = numOrNull(x.ms);
        const rows = numOrNull(x.rows);
        const chars = numOrNull(x.chars);
        const base = {
            kind: 'memory-center-render-perf', view: text(x.view, 20),
            ms: ms === null ? null : ms, rows: rows === null ? 0 : rows,
            chars: chars === null ? 0 : chars,
            per100: null, grade: 'unknown', tone: 'unknown', label: '判不了',
            ok: false, line: '', note: '', at: Number(x.at) || 0, writesNothing: true
        };
        /* 没有样本 / 负耗时 / 负行数一律「判不了」：性能读数最容易被凑数，宁缺不猜。 */
        if (ms === null || ms < 0 || (rows !== null && rows < 0)) {
            return Object.assign({}, base, {
                note: '这条渲染没有可用样本（ms 缺失或为负）—— 不冒充「流畅」'
            });
        }
        const r = base.rows;
        const per100 = r > 0 ? Math.round((ms * 100 / r) * 1000) / 1000 : null;
        const grade = ms <= PERF_FAST_MS ? 'fast' : (ms <= PERF_NOTICE_MS ? 'notice' : 'slow');
        const tone = grade === 'fast' ? 'ok' : (grade === 'notice' ? 'info' : 'danger');
        const label = t(grade === 'fast' ? 'mc.perf.fast' : (grade === 'notice' ? 'mc.perf.notice' : 'mc.perf.slow'));
        const parts = [Math.round(ms) + ' ms', r + ' 行'];
        if (per100 !== null) parts.push(per100 + ' ms/百行');
        if (base.chars > 0) parts.push(base.chars + ' 字符');
        return Object.assign({}, base, {
            per100: per100, grade: grade, tone: tone, label: label,
            ok: grade !== 'slow',
            line: (base.view || '视图') + ' · ' + parts.join(' · ') + '（' + label + '）',
            note: grade === 'slow'
                ? ('一次渲染超过 ' + PERF_NOTICE_MS + ' ms（一帧预算 ' + PERF_FAST_MS + ' ms）：' + Math.round(ms) + ' ms / ' + r + ' 行')
                : ('在预算内（' + PERF_FAST_MS + ' / ' + PERF_NOTICE_MS + ' ms 两档）')
        });
    }

    function renderPerfLogFace(log, opts) {
        const o = (opts && typeof opts === 'object') ? opts : {};
        const cap = Number.isFinite(Number(o.cap)) && Number(o.cap) > 0 ? Math.floor(Number(o.cap)) : 10;
        const arr = Array.isArray(log) ? log : [];
        const items = [];
        const list = [];
        for (let i = arr.length - 1; i >= 0 && items.length < cap; i--) items.push(renderPerfFace(arr[i]));
        for (const x of arr) {
            const f = renderPerfFace(x);
            if (f.ms !== null) list.push({ ms: f.ms, rows: f.rows, grade: f.grade });
        }
        const n = list.length;
        const counts = { fast: 0, notice: 0, slow: 0, unknown: arr.length - n };
        for (const x of list) counts[x.grade] += 1;
        const sorted = list.map((x) => x.ms).sort((a, b) => a - b);
        const avg = n ? Math.round((sorted.reduce((a, b) => a + b, 0) / n) * 1000) / 1000 : null;
        const p95 = n ? sorted[Math.min(n - 1, Math.ceil(n * 0.95) - 1)] : null;
        const max = n ? sorted[n - 1] : null;
        const rowsTotal = list.reduce((a, b) => a + b.rows, 0);
        const latest = items[0] || null;
        return {
            kind: 'memory-center-render-perf-log', total: arr.length, shown: items.length, cap: cap,
            samples: n, avg: avg, p95: p95, max: max, rowsTotal: rowsTotal,
            counts: counts, latest: latest, items: items, writesNothing: true,
            note: arr.length === 0
                ? '还没有渲染读数（这一面还没渲染过）'
                : ('共 ' + arr.length + ' 次：流畅 ' + counts.fast + ' · 可察觉 ' + counts.notice + ' · 卡 ' + counts.slow
                    + (counts.unknown ? ' · 无样本 ' + counts.unknown : '')
                    + '；均值 ' + avg + ' ms · p95 ' + p95 + ' ms · 最大 ' + max + ' ms · 累计 ' + rowsTotal + ' 行')
        };
    }

    /* ── [P2-13 动作回执] 一次动作必须留下一条 result 行，三档分明 ──
     *   为什么不能只有 toast：toast 一闪就没，且「部分成功」在 toast 里必然被说成成功或失败。
     *   三档口径写死：partial（有条目成功也有条目失败）优先于 ok / failed —— 一条都不能吞。 */
    const RECEIPT_CAP = 20;
    function receiptFace(res) {
        const r = (res && typeof res === 'object') ? res : {};
        const done = numOrNull(r.done);
        const failed = numOrNull(r.failed);
        const d = done === null ? 0 : done;
        const f = failed === null ? 0 : failed;
        const explicit = text(r.status, 20);
        let status;
        if (d > 0 && f > 0) status = 'partial';
        else if (explicit === 'partial') status = 'partial';
        else if (r.ok === false || f > 0) status = 'failed';
        else if (r.ok === true) status = 'ok';
        else status = (r.void === true) ? 'ok' : 'unknown';
        const reason = text(r.reason, 40);
        const tone = status === 'ok' ? 'ok' : (status === 'partial' ? 'info' : (status === 'failed' ? 'danger' : 'unknown'));
        const label = t(status === 'ok' ? 'mc.receipt.ok' : (status === 'partial' ? 'mc.receipt.partial' : (status === 'failed' ? 'mc.receipt.failed' : 'mc.receipt.unknown')));
        const base = text(r.text, 120);
        const detail = [];
        if (d > 0) detail.push('成 ' + d + ' 条');
        if (f > 0) detail.push('败 ' + f + ' 条');
        if (reason) detail.push('原因 ' + reason);
        return {
            kind: 'memory-center-receipt',
            actionId: text(r.actionId, 60),
            ref: text(r.ref, 120),
            status: status, tone: tone, label: label,
            changed: r.changed === true,
            done: d, failed: f,
            reason: reason,
            ok: status === 'ok',
            text: base || label,
            line: (text(r.actionId, 60) || '动作') + ' · ' + label + (detail.length ? '（' + detail.join(' · ') + '）' : ''),
            at: Number(r.at) || 0,
            writesNothing: true
        };
    }

    function receiptLogFace(log, opts) {
        const o = (opts && typeof opts === 'object') ? opts : {};
        const cap = Number.isFinite(Number(o.cap)) && Number(o.cap) > 0 ? Math.floor(Number(o.cap)) : RECEIPT_CAP;
        const arr = Array.isArray(log) ? log : [];
        const counts = { ok: 0, partial: 0, failed: 0, unknown: 0 };
        const items = [];
        for (let i = arr.length - 1; i >= 0 && items.length < cap; i--) {
            const f = receiptFace(arr[i]);
            if (counts[f.status] !== undefined) counts[f.status] += 1;
            items.push(f);
        }
        return {
            kind: 'memory-center-receipt-log', total: arr.length, shown: items.length, cap: cap,
            counts: counts, items: items, writesNothing: true,
            note: arr.length === 0
                ? '还没有动作回执（本会话一次动作都没走过）'
                : ('共 ' + arr.length + ' 条：成功 ' + counts.ok + ' · 部分 ' + counts.partial
                    + ' · 失败 ' + counts.failed + (counts.unknown ? ' · 不确定 ' + counts.unknown : ''))
        };
    }

    /* ── [P2-12 二次确认] 判定单一真源：哪些动作要问、问什么、问几句 ── */
    function confirmFace(actionId, opts) {
        const id = text(actionId, 60);
        const o = (opts && typeof opts === 'object') ? opts : {};
        const rows = numOrNull(o.rows);
        const hit = DESTRUCTIVE.filter((x) => x.id === id)[0] || null;
        const base = {
            kind: 'memory-center-confirm', id: id, destructive: false, level: 0,
            undoable: false, audit: '', text: '', layers: [], armed: false,
            ttl: CONFIRM_TTL, note: '', writesNothing: true
        };
        if (!hit) {
            /* 先看动作册：已登记且不写、或已登记但可撤销的写动作（编辑框 / 置顶本身就有一次确认），
             *   不额外打断 —— 每点一下只读按钮都弹确认条，用户会学会闭眼点「确认」，那比不确认更险。
             *   既不在破坏表、也不在动作册里的**才**按 level 2 处理：宁可多问一句。 */
            const known = ACTIONS.filter((x) => x && x.id === id)[0] || null;
            if (known && (known.kind === 'read' || known.kind === 'preview' || known.writes !== true)) {
                return Object.assign({}, base, {
                    destructive: false, level: 0, layers: [],
                    text: '只读动作：' + known.label,
                    note: '已登记的只读动作：不打断（它不写）'
                });
            }
            if (known) {
                return Object.assign({}, base, {
                    destructive: false, level: 0, layers: [], audit: text(known.label, 20),
                    text: '已登记的写动作：' + known.label,
                    note: '已登记的写动作且可撤销：不额外打断（编辑框 / 置顶按钮本身就是那一次确认）'
                });
            }
            return Object.assign({}, base, {
                destructive: true, level: 2, layers: ['ui', 'exit'],
                text: '未登记动作：' + (id || '（空）'),
                note: '未登记动作按破坏性处理（宁可多问一句）：' + (id || '（空）')
            });
        }
        const lv = hit.level >= 2 ? 2 : (hit.level === 1 ? 1 : 0);
        const opt = (rows !== null && rows > 1) ? ('（共 ' + rows + ' 条）') : '';
        return Object.assign({}, base, {
            destructive: lv >= 2,
            level: lv,
            undoable: hit.undoable === true,
            audit: hit.audit,
            text: hit.text + opt,
            layers: lv >= 2 ? ['ui', 'exit'] : (lv === 1 ? ['ui'] : []),
            note: (lv >= 2 ? '破坏性动作：面板确认一次 + 出口拒收未确认一次（两层）'
                : (lv === 1 ? '可逆性弱组织动作：面板确认一次（出口不拦）' : '非破坏性动作：不打断')),
            writesNothing: true
        });
    }

    /* 出口闸门：返回 null 表示放行；返回对象表示「拒收」，形如真实写面的失败回报。 */
    function confirmGate(actionId, opts) {
        const face = confirmFace(actionId, opts);
        if (!face.destructive) return null;
        const o = (opts && typeof opts === 'object') ? opts : {};
        if (o.confirm === true) return null;
        return { ok: false, reason: 'needs-confirm', changed: false, confirm: face };
    }

    /* 面板两击状态机：第一击武装、第二击放行、超时重武装、换了动作/行也重武装。
     *   为什么不用 window.confirm：移动端体验差、不可样式化，且被测不了；
     *   为什么要有 TTL：武装后走开十分钟再回来，第二击不该直接删。 */
    function confirmStep(pending, actionId, ref, now) {
        const id = text(actionId, 60);
        const r = text(ref, 120);
        const t = Number.isFinite(Number(now)) ? Number(now) : 0;
        const p0 = (pending && typeof pending === 'object') ? pending : null;
        const same = !!(p0 && p0.id === id && String(p0.ref || '') === r);
        const armedAt = same ? Number(p0.ts) : NaN;
        const fresh = same && Number.isFinite(armedAt) && t - armedAt >= 0 && (t - armedAt) <= CONFIRM_TTL;
        if (fresh) return { status: 'second', id: id, ref: r, pending: null, ttl: CONFIRM_TTL, note: '第二击放行' };
        const expired = same && Number.isFinite(armedAt) && (t - armedAt) > CONFIRM_TTL;
        return {
            status: expired ? 'expired' : 'armed', id: id, ref: r,
            pending: { id: id, ref: r, ts: t }, ttl: CONFIRM_TTL,
            note: expired ? ('上一下停在 ' + Math.round((t - armedAt) / 1000) + ' 秒前，已失效 —— 重新确认')
                : (same ? '第二击放行' : '第一次点击只武装，第二次才执行')
        };
    }

    /* 确认台账：每一次武装/放行/取消/拒收都留一条，玩家能回看「谁在什么时候按了什么」。 */
    const CONFIRM_LOG_CAP = 20;
    function confirmLogFace(log, opts) {
        const o = (opts && typeof opts === 'object') ? opts : {};
        const cap = Number.isFinite(Number(o.cap)) && Number(o.cap) > 0 ? Math.floor(Number(o.cap)) : CONFIRM_LOG_CAP;
        const arr = Array.isArray(log) ? log : [];
        const counts = { armed: 0, done: 0, cancelled: 0, rejected: 0, expired: 0 };
        const items = [];
        for (let i = arr.length - 1; i >= 0 && items.length < cap; i--) {
            const x = (arr[i] && typeof arr[i] === 'object') ? arr[i] : {};
            const out = text(x.outcome, 20) || 'unknown';
            if (counts[out] !== undefined) counts[out] += 1;
            items.push({
                index: i, id: text(x.id, 60), ref: text(x.ref, 120), outcome: out,
                layer: text(x.layer, 20), desc: text(x.desc, 80), ts: Number(x.ts) || 0
            });
        }
        const total = arr.length;
        return {
            kind: 'memory-center-confirm-log', total: total, shown: items.length,
            cap: cap, counts: counts, items: items, writesNothing: true,
            note: total === 0
                ? '还没有二次确认记录（破坏性动作一次都还没走过）'
                : ('共 ' + total + ' 条：放行 ' + counts.done + ' · 取消 ' + counts.cancelled
                    + ' · 拒收 ' + counts.rejected + ' · 武装 ' + counts.armed + ' · 失效 ' + counts.expired)
        };
    }

    const api = Object.freeze({
        CENTER_VERSION, VIEW_STATES, ACTION_KINDS, REQUIRED_DEPS, UI_FIELDS, ACTIONS, MAX_TEXT,
        DESTRUCTIVE, CONFIRM_TTL, confirmFace, confirmGate, confirmStep, confirmLogFace,
        RECEIPT_CAP, receiptFace, receiptLogFace,
        PERF_FAST_MS, PERF_NOTICE_MS, renderPerfFace, renderPerfLogFace,
        I18N, I18N_USED, t, i18nFace,
        CONTRAST_TEXT_MIN, CONTRAST_UI_MIN, THEME_TOKENS, THEME_PAIRS, THEME_ADVISORY,
        hexOf, relLuminance, contrastRatio, contrastFace, themeFace,
        bindFace, viewsAligned,
        structSkeleton, structHash, structFace, structDiff,
        blankState, loadState, saveState, buildSpec, keysAligned, viewOfOf,
        dispatch, step, applyAction, resolveActions, specLine,
        sheetHtml, filterHtml, rowsHtml, pagerHtml, savedHtml, savedFace, rowJumpFace,
        auditStackFace, AUDIT_CAP, keyboardCoverage, focusReturnFace,
        STATE_TONES, stateToneFace, accessFace, rowActionsFor,
        profileHtml, detailHtml, batchHtml,
        PROFILE_KINDS, TIME_BUCKET, EVENT_LEDGERS, BATCH_ACTIONS, OPTIONAL_DEPS,
        buildProfiles, timeBucketOf, detailOf, revisionChain, batchPreview, selectionFace, SELECTION_CAP, navigate,
        editRow, pinRow, forgetRow, parseMemoryRef,
        describe, selfCheck, line
    });
    root.LonShaMemoryCenter = api;
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    return api;
})(typeof window !== 'undefined' ? window : globalThis);
