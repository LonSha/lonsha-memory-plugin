/* ============================================================
 * player-faces-store.js — [L27-X 线共用] 玩家面状态的**持久化写入口**
 * ------------------------------------------------------------
 * 为什么要有这一件：X 线十八项的口径是「机制内核 + 玩家可操作面 + 随聊天持久化」三件成对。
 *   X15（记忆体检）与 X8（查询语法）的**面**都已交付，但玩家写下的东西没有落点 ——
 *   写不进去，页面就只能永远判黄、永远标「本页只读」。这里补的就是那个落点。
 *
 * 三条纪律（每条都是本仓治过的形态）：
 *   1. 体积有硬上限：单页状态序列化超过 PATCH_MAX 就**拒绝并点名**，绝不静默截断 ——
 *      截断等于替玩家改数据，而且改完还看不出来。上限按「玩家手写文本」量级定，不是按存档总量。
 *   2. 存档键只走 `extensions.lonshaPlayerFacesState`：不新增、不改动 ARCHIVE_TOP_LEVEL_KEYS
 *      （STBME 快照契约冻结顶层键，v3.455 以来新增状态一律走 extensions 命名空间）。
 *   3. 写失败必须自证：返回 `persisted:false` + `reason`，不许回 `ok:true` 让调用方以为落了盘 ——
 *      「存了」与「没存」在界面上必须不同形（否则玩家关掉聊天再回来会以为记录丢了/还在）。
 *
 * 状态形状（写进存档的**就是**这个对象，没有再包一层）：
 *   { v: 1, pages: { X8: { savedQueries: [ { text, at } ], updatedAt }, ... } }
 *   认不出的脏形状一律归一成空表（upgrade-on-read），不抛错、不把整份存档读废。
 * ============================================================ */
(function (root, factory) {
    const api = factory(root);
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (typeof window !== 'undefined') window.LonShaPlayerFacesStore = api;
    if (typeof globalThis !== 'undefined') globalThis.LonShaPlayerFacesStore = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
    'use strict';
    const VERSION = '1.0.0';
    const SCHEMA = 1;
    /* 单页状态上限：8KB。量级参照「玩家手抄的十几条问法 + 时间戳」，留 4 倍余量。 */
    const PATCH_MAX = 8192;
    /* 页 id 形状：X 线 / O 线都是「字母 + 数字」。不认的名字**点名拒绝**（脏键进存档就是永久脏）。 */
    const ID_RE = /^[A-Z][0-9]+$/;

    const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
    const clone = (v) => {
        if (v == null || typeof v !== 'object') return v;
        try { return JSON.parse(JSON.stringify(v)); } catch (e) { return null; }
    };
    const bytesOf = (v) => {
        try { return JSON.stringify(v).length; } catch (e) { return Infinity; }
    };
    /* 归一：任何形状进来都得到 { v, pages }；`pages` 里只留「对象」的页，脏页丢弃。 */
    function normalizeState(raw) {
        let src = raw;
        if (typeof src === 'string') { try { src = JSON.parse(src); } catch (e) { src = null; } }
        if (!isObj(src)) return { v: SCHEMA, pages: {} };
        /* 老形状兼容：直接把页表摊在顶层（没有 pages 包裹）时也认。 */
        const bag = isObj(src.pages) ? src.pages : src;
        const pages = {};
        Object.keys(bag).forEach((id) => {
            if (!ID_RE.test(String(id))) return;
            const p = bag[id];
            if (isObj(p)) pages[String(id)] = clone(p);
        });
        return { v: SCHEMA, pages: pages };
    }
    const hydrateState = normalizeState;

    /* 取「这份插件上挂着的状态」：没有就建一个空表挂上去（惰性，不依赖构造器初始化）。 */
    // 设置页收到插件，归档字段和存储通道都属于 MemoryEngine。独立宿主仍走原契约。
    function owner(plugin) {
        const engine = plugin && plugin.engine;
        return engine && typeof engine.collectExport === 'function' ? engine : plugin;
    }
    function ensure(plugin) {
        plugin = owner(plugin);
        if (!plugin || typeof plugin !== 'object') return null;
        const norm = normalizeState(plugin._playerFacesState);
        plugin._playerFacesState = norm;
        return norm;
    }
    function stateOf(plugin) { return ensure(plugin); }

    function read(plugin, pageId) {
        const st = ensure(plugin);
        if (!st) return null;
        const id = String(pageId || '');
        if (!ID_RE.test(id)) return null;
        const p = st.pages[id];
        return isObj(p) ? clone(p) : null;
    }
    function readAll(plugin) {
        const st = ensure(plugin);
        return st ? clone(st.pages) : {};
    }

    /* 同步改内存状态。返回 {ok,pageId,bytes} 或 {ok:false,reason} —— 失败原因必须可读。 */
    function writeState(plugin, pageId, patch) {
        const st = ensure(plugin);
        if (!st) return { ok: false, reason: 'plugin-absent' };
        const id = String(pageId || '');
        if (!ID_RE.test(id)) return { ok: false, reason: 'bad-page-id', detail: id || '(空)' };
        if (!isObj(patch)) return { ok: false, reason: 'bad-patch' };
        const prev = isObj(st.pages[id]) ? st.pages[id] : {};
        const next = Object.assign({}, prev, clone(patch) || {}, { updatedAt: Date.now() });
        const bytes = bytesOf(next);
        if (!(bytes <= PATCH_MAX)) {
            return { ok: false, reason: 'too-big', bytes: Number.isFinite(bytes) ? bytes : null, max: PATCH_MAX };
        }
        st.pages[id] = next;
        return { ok: true, pageId: id, bytes: bytes };
    }

    /**
     * 往某页的某个**数组**键追加一条（去重靠 keyField 取的那段文字）。
     *   为什么单独给这一件：X8「我的问法」、X11 来源可信度标注都是「一条一条加」的，
     *   若让调用方自己 push，就得各自复写一遍封顶与去重 —— 两份实现必然漂移。
     *   `cap` 是**保留最近 N 条**（不是拒绝第 N+1 条）：玩家问得多不该被挡住。
     */
    function writeRecord(plugin, pageId, key, item, opts) {
        const o = (opts && typeof opts === 'object') ? opts : {};
        const cap = Math.max(1, Number(o.cap) || 20);
        const keyField = String(o.keyField || 'text');
        const st = ensure(plugin);
        if (!st) return { ok: false, reason: 'plugin-absent' };
        const id = String(pageId || '');
        if (!ID_RE.test(id)) return { ok: false, reason: 'bad-page-id', detail: id || '(空)' };
        if (!isObj(item)) return { ok: false, reason: 'bad-item' };
        const prev = isObj(st.pages[id]) ? st.pages[id] : {};
        const list = Array.isArray(prev[key]) ? prev[key].slice() : [];
        const dedupe = String(item[keyField] == null ? '' : item[keyField]).trim();
        if (dedupe) {
            const hit = list.findIndex((x) => String((x && x[keyField]) == null ? '' : x[keyField]).trim() === dedupe);
            if (hit >= 0) list.splice(hit, 1);
        }
        list.push(Object.assign({}, clone(item), { at: (item.at == null) ? Date.now() : item.at }));
        const kept = list.length > cap ? list.slice(list.length - cap) : list;
        const patch = Object.assign({}, prev);
        patch[key] = kept;
        return writeState(plugin, id, patch);
    }

    /* 真落盘：走插件既有的存档通道（storage.save(chatId, collectExport())），不另建一套。 */
    function persist(plugin) {
        plugin = owner(plugin);
        const save = (plugin && typeof plugin.storage === 'object' && plugin.storage)
            ? plugin.storage.save : null;
        if (typeof save !== 'function') return Promise.resolve({ ok: false, persisted: false, reason: 'storage-absent' });
        if (typeof plugin.getCurrentChatId !== 'function' || typeof plugin.collectExport !== 'function') {
            return Promise.resolve({ ok: false, persisted: false, reason: 'persist-channel-absent' });
        }
        let cid;
        try { cid = plugin.getCurrentChatId(); }
        catch (_) { return Promise.resolve({ ok: false, persisted: false, reason: 'chat-unavailable' }); }
        if (!cid) return Promise.resolve({ ok: false, persisted: false, reason: 'chat-absent' });
        let payload = null;
        try { payload = plugin.collectExport(); } catch (e) {
            return Promise.resolve({ ok: false, persisted: false, reason: 'collect-export-threw', detail: String((e && e.message) || e) });
        }
        let p = null;
        try {
            if (plugin.getCurrentChatId() !== cid) return Promise.resolve({ ok: false, persisted: false, reason: 'chat-changed' });
            p = save.call(plugin.storage, cid, payload);
        } catch (e) {
            return Promise.resolve({ ok: false, persisted: false, reason: 'save-threw', detail: String((e && e.message) || e) });
        }
        return Promise.resolve(p).then((ok) => {
            /* 存档口回 false = 没落盘。这里**不补一个 ok:true**：返回值就是玩家看到的「存没存」。 */
            if (ok === true) return { ok: true, persisted: true };
            return { ok: false, persisted: false, reason: 'save-returned-false' };
        }, (e) => ({ ok: false, persisted: false, reason: 'save-rejected', detail: String((e && e.message) || e) }));
    }

    /* 改状态 + 立刻落盘（一次调用走完，调用方不用记得调 persist）。 */
    function write(plugin, pageId, patch) {
        const r = writeState(plugin, pageId, patch);
        if (!r.ok) return Promise.resolve(Object.assign({ persisted: false }, r));
        return persist(plugin).then((p) => Object.assign({}, r, p));
    }
    function writeAndRecord(plugin, pageId, key, item, opts) {
        const r = writeRecord(plugin, pageId, key, item, opts);
        if (!r.ok) return Promise.resolve(Object.assign({ persisted: false }, r));
        return persist(plugin).then((p) => Object.assign({}, r, p));
    }

    return {
        VERSION: VERSION,
        SCHEMA: SCHEMA,
        PATCH_MAX: PATCH_MAX,
        ID_RE: ID_RE,
        normalizeState: normalizeState,
        hydrateState: hydrateState,
        stateOf: stateOf,
        read: read,
        readAll: readAll,
        writeState: writeState,
        writeRecord: writeRecord,
        persist: persist,
        write: write,
        writeAndRecord: writeAndRecord
    };
});