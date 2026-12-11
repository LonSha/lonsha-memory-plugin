// tests/v4212_l30_fa3_floor_scrubber.test.mjs - L30-FA3 按楼层擦除
//   内核 floor-scrubber.js（预览 / 快照 / 残留校验 / 还原 / 确定性导出）
//   玩家面 floor-scrubber-page.js（Q51：六面读数 / 撤回边界 / 六面不读 / 快照与擦除 / 残留 / 还原）
//
// 这一包打的错是「删掉一整层留下的痕迹，这三件事都答不出」：
//   宿主 index.js 的 rollbackFloor 一路级联 12 个子系统，可它
//     1 只在 debugMode 下打一行计数（默认关 = 默认路径上一行都没有）
//     2 返回值是计数不是账（删了哪一条不留）
//     3 没有任何快照（删完撤不回来）
// 本包的口径：**删除只委派宿主，本页只做预览 / 快照 / 残留校验 / 还原**。
//   所以下面 C 组专门打「有没有偷偷抄一份删除规则」。
//
// 判据分组：A 预览 / B 快照与还原 / C 委派与零复制 / D 残留 / E 导出 / F 四态 / G 真仓接线 / H 动作真跑
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './_iife_load.mjs';

const read = (f) => fs.readFileSync(path.join(REPO, f), 'utf8');
const exists = (f) => fs.existsSync(path.join(REPO, f));
/* 剥注释再查：本仓已经四次把「注释里提到的字符串」当成「代码里做了」（见 v4211-B3）。 */
const strip = (f) => read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

const K = (await import('../floor-scrubber.js')).default;
globalThis.LonShaFloorScrubber = K;
const P = (await import('../floor-scrubber-page.js')).default;
globalThis.LonShaFloorScrubberPage = P;
const kit = (await import('../player-page-kit.js')).default;
const registry = (await import('../player-page-registry.js')).default;
const store = (await import('../player-faces-store.js')).default;
globalThis.LonShaPlayerFacesStore = store;

const A = (v) => JSON.stringify(v);
const LEAK_RE = new RegExp('/' + 'home' + '/');

/* 一棵同形于 MemoryEngine 的树：六面各留一点，另带一个可被调用的宿主级联入口。
 *   rollbackFloor 在这里**只删四面**（与真宿主删的那四面一致），
 *   群像与账本键故意不删 —— 这样「残留校验」才有东西可点名（否则这一组判据是空跑）。 */
function mkRoot(over) {
    const r = {
        summary: { summaries: [{ id: 's3', floor: 3 }, { id: 's5', floor: 5 }] },
        vector: { vectors: [{ id: 'v1', metadata: { floor: 5 } }] },
        suspense: { items: [{ id: 'sp1', floor: 5 }, { id: 'sp2', floor: 3, resolvedFloor: 5 }, { id: 'sp3', floor: 9 }] },
        reflection: { items: [{ id: 'r1', floor: 5 }] },
        pairMem: { pairs: [{ entries: [{ floor: 5, event: 'e' }, { floor: 6, event: 'f' }] }] },
        ledger: { floors: { '5': { k: 1 }, '6': { k: 2 } } },
        calls: []
    };
    r.rollbackFloor = function (f) {
        this.calls.push(f);
        this.summary.summaries = this.summary.summaries.filter((x) => x.floor !== f);
        this.vector.vectors = this.vector.vectors.filter((x) => !x.metadata || x.metadata.floor !== f);
        this.suspense.items = this.suspense.items.filter((x) => x.floor !== f && x.resolvedFloor !== f);
        this.reflection.items = this.reflection.items.filter((x) => x.floor !== f);
        return 1;
    };
    return Object.assign(r, over || {});
}
function mkEmptyRoot() {
    const r = {
        summary: { summaries: [] }, vector: { vectors: [] }, suspense: { items: [] },
        reflection: { items: [] }, pairMem: { pairs: [] }, ledger: { floors: {} },
        rollbackFloor() { return 1; }
    };
    return r;
}

/* ================================ A 预览 ================================ */
test('A1 六面逐面计数：已知 7 条、可撤销 5 条（悬念簿两条都算）', () => {
    const pv = K.preview(mkRoot(), 5);
    assert.equal(pv.face, 'ok', A(pv));
    assert.equal(pv.totals.known, 7, '3 层日报 1 + 向量 1 + 悬念 2 + 反思 1 + 群像 1 + 账本键 1');
    assert.equal(pv.totals.undoable, 5, '可还回的四面：日报 1 + 向量 1 + 悬念 2 + 反思 1');
    const per = {};
    pv.rows.forEach((r) => { per[r.key] = r.count; });
    assert.equal(per.summaries, 1);
    assert.equal(per.vectors, 1);
    assert.equal(per.suspense, 2);
    assert.equal(per.reflection, 1);
    assert.equal(per.pairEntries, 1);
    assert.equal(per.ledgerFloors, 1);
});

test('A2 两面标不可撤销（群像条目 / 楼层账本键）：按下去之前就该知道', () => {
    const pv = K.preview(mkRoot(), 5);
    const no = pv.rows.filter((r) => r.undoable === false).map((r) => r.key);
    assert.deepEqual(no.sort(), ['ledgerFloors', 'pairEntries']);
    /* 反过来说：四个可撤销面一个不能少（少一个就有一类数据被静默放弃）。 */
    const yes = pv.rows.filter((r) => r.undoable === true).map((r) => r.key).sort();
    assert.deepEqual(yes, ['reflection', 'summaries', 'suspense', 'vectors']);
});

test('A3 ★ 悬念簿的 resolvedFloor 也算「这一楼留下的」', () => {
    /* sp2 的 floor 是 3、resolvedFloor 是 5：删掉第 5 楼，这条伏笔的「了结」也一并没了。
     *   只按 floor 数就会少数一条 —— 而少数一条的后果是「删了但没人知道删了什么」。 */
    const pv = K.preview(mkRoot(), 5);
    const s = pv.rows.filter((r) => r.key === 'suspense')[0];
    assert.equal(s.count, 2);
});

test('A4 六面一个数都不报，且逐面具名说清为什么', () => {
    assert.equal(K.OPAQUE.length, 6);
    const pv = K.preview(mkRoot(), 5);
    assert.equal(pv.totals.opaque, 6);
    K.OPAQUE.forEach((o) => {
        assert.ok(o.key && o.label && o.why, '每一面都要有 key/label/why：说不清为什么就等于没说');
        assert.ok(o.why.length > 8, o.key + ' 的理由太短，等于没写');
    });
    /* 关键：这些面**不能**以 0 出现在读数里（0 会被读成「这层在这面没留东西」）。 */
    const keys = pv.rows.map((r) => r.key);
    K.OPAQUE.forEach((o) => assert.equal(keys.indexOf(o.key), -1, '不读的面不许混进取值表：' + o.key));
});

test('A5 空楼层是「查过且是空的」，不是「没查」', () => {
    const pv = K.preview(mkEmptyRoot(), 5);
    assert.equal(pv.face, 'empty');
    assert.equal(pv.totals.known, 0);
    assert.ok(/查过且是空的/.test(pv.text), pv.text);
});

test('A6 空层文案不许说「完全没有痕迹」（六面本页不读）', () => {
    const pv = K.preview(mkEmptyRoot(), 5);
    assert.equal(/完全没有痕迹。/.test(pv.text), false, '「完全没有痕迹」是骗人的结论');
    assert.ok(/不能说「这一楼完全没有痕迹」/.test(pv.text), '必须显式否定这个结论');
});

test('A7 楼层号：42.5 / -1 / abc 三种都具名拒绝，"42" 可以', () => {
    assert.equal(K.normFloor(42.5).ok, false);
    assert.equal(K.normFloor(42.5).why, K.REFUSE.badFloor);
    assert.equal(K.normFloor(-1).ok, false);
    assert.equal(K.normFloor(-1).why, K.REFUSE.badFloor);
    assert.equal(K.normFloor('abc').ok, false);
    assert.equal(K.normFloor('abc').why, K.REFUSE.badFloor);
    const ok = K.normFloor('42');
    assert.equal(ok.ok, true);
    assert.equal(ok.floor, 42);
});

test('A8 「没给楼层」与「楼层非法」不同形（floor-missing 不是 bad-floor）', () => {
    assert.equal(K.normFloor('').why, K.REFUSE.floorMissing);
    assert.equal(K.normFloor(null).why, K.REFUSE.floorMissing);
    assert.notEqual(K.REFUSE.floorMissing, K.REFUSE.badFloor);
    const pv = K.preview(mkRoot(), '');
    assert.equal(pv.face, 'absent');
    assert.equal(pv.why, K.REFUSE.floorMissing);
});

test('A9 取不到的面报「取不到」，既不报 0 也不炸整页', () => {
    const pv = K.preview(mkRoot({ suspense: { items: 'not-an-array' } }), 5);
    assert.equal(pv.face, 'ok');
    assert.equal(pv.totals.known, 5, '取不到的那一面不进已知合计（不许按 0 计）');
    const uns = pv.unsupported.map((u) => u.key);
    assert.ok(uns.indexOf('suspense') >= 0, A(pv.unsupported));
    assert.equal(pv.rows.map((r) => r.key).indexOf('suspense'), -1, '取不到的面不进取值表');
});

test('A10 root 缺席不是「空楼层」（一个数都读不到 ≠ 读了发现是空的）', () => {
    const pv = K.preview(null, 5);
    assert.equal(pv.face, 'absent');
    assert.equal(pv.why, K.REFUSE.rootAbsent);
    assert.ok(/不是「这层没留东西」/.test(pv.text), pv.text);
});

/* ============================ B 快照与还原 ============================ */
test('B1 快照只抓四个可还回面（不可还回的不进快照）', () => {
    const snap = K.snapshot(mkRoot(), 5);
    assert.equal(snap.ok, true);
    assert.deepEqual(Object.keys(snap.rows).sort(), ['reflection', 'summaries', 'suspense', 'vectors']);
    assert.equal(snap.counts.summaries, 1);
    assert.equal(snap.counts.suspense, 2);
});

test('B2 快照逐行带原始下标（不带下标就没法回插到原位）', () => {
    const snap = K.snapshot(mkRoot(), 5);
    snap.rows.summaries.forEach((r) => assert.equal(typeof r.at, 'number'));
    const at = snap.rows.summaries[0].at;
    assert.equal(at, 1, 's5 在 [s3, s5] 里下标是 1');
});

test('B3 ★ 还原按原始下标回插，不是追加到末尾', () => {
    const rt = mkRoot();
    const snap = K.snapshot(rt, 5);
    rt.rollbackFloor(5);
    const res = K.restore({ summaries: rt.summary.summaries, vectors: rt.vector.vectors, suspense: rt.suspense.items, reflection: rt.reflection.items }, snap);
    assert.equal(res.ok, true);
    assert.deepEqual(res.arrays.summaries.map((x) => x.floor), [3, 5], '必须回到中间位置');
    assert.equal(res.receipt.restored, 5);
    assert.deepEqual(res.receipt.per, { summaries: 1, vectors: 1, suspense: 2, reflection: 1 });
});

test('B4 还原不改入参（返回新数组，写回主权在页面）', () => {
    const rt = mkRoot();
    const snap = K.snapshot(rt, 5);
    rt.rollbackFloor(5);
    const cur = { summaries: rt.summary.summaries, vectors: rt.vector.vectors, suspense: rt.suspense.items, reflection: rt.reflection.items };
    const before = A(cur.summaries);
    const res = K.restore(cur, snap);
    assert.equal(A(cur.summaries), before, '入参被就地改了');
    assert.notEqual(res.arrays.summaries, cur.summaries, '必须返回新数组（写回主权在页面，不在内核）');
    assert.equal(res.arrays.summaries.length, 2, '新数组里该有回插进去的那条');
});

test('B5 ★ 二次还原按现场状态拦（不靠谁记得置标志）', () => {
    const rt = mkRoot();
    const snap = K.snapshot(rt, 5);
    rt.rollbackFloor(5);
    const cur = { summaries: rt.summary.summaries, vectors: rt.vector.vectors, suspense: rt.suspense.items, reflection: rt.reflection.items };
    assert.equal(K.alreadyRestored(cur, snap).restored, false, '还没还回去');
    const res = K.restore(cur, snap);
    const after = { summaries: res.arrays.summaries, vectors: res.arrays.vectors, suspense: res.arrays.suspense, reflection: res.arrays.reflection };
    const chk = K.alreadyRestored(after, snap);
    assert.equal(chk.restored, true);
    assert.ok(chk.key, '必须说清是哪一面已经在线');
});

test('B6 账本版本不符就拒绝（旧账本不许当新账本用）', () => {
    const snap = K.snapshot(mkRoot(), 5);
    const bad = Object.assign({}, snap, { version: '0.0.1-ancient' });
    const r = K.restore({ summaries: [] }, bad);
    assert.equal(r.ok, false);
    assert.equal(r.reason, K.REFUSE.journalVersion);
});

test('B7 账本形状不对（/ 缺席）就拒绝，且两种拒绝不同形', () => {
    assert.equal(K.restore({ summaries: [] }, null).reason, K.REFUSE.journalAbsent);
    assert.equal(K.restore({ summaries: [] }, { kind: 'other' }).reason, K.REFUSE.journalAbsent);
    assert.equal(K.restore(null, K.snapshot(mkRoot(), 5)).reason, K.REFUSE.arraysAbsent);
});

/* ========================== C 委派与零复制 ========================== */
test('C1 ★ 内核不写树：源码里没有任何 root.<面> = ... 的赋值', () => {
    const src = strip('floor-scrubber.js');
    /* 逐面打：六个面的字段一个都不许被赋值（写树是宿主的事）。 */
    ['summaries', 'vectors', 'items', 'pairs', 'floors'].forEach((field) => {
        assert.equal(new RegExp('[.]' + field + '[ ]*=[^=]').test(src), false, '内核里出现了 .' + field + ' = ... 的写入');
    });
    /* 唯一允许的 root.X = ... 是 UMD 那行导出（不是写树）。写死了才好查：多一行就红。 */
    const rootWrites = (src.match(new RegExp('root[.][A-Za-z_]+[ ]*=[^=]', 'g')) || []).join('|');
    assert.equal(rootWrites, 'root.LonShaFloorScrubber = ', 'root.* 赋值只许 UMD 导出一处：' + rootWrites);
});

test('C2 ★ 内核不导出任何删除入口（删这件事它压根没实现）', () => {
    ['apply', 'scrub', 'remove', 'delete', 'deleteFloor', 'purge'].forEach((name) => {
        assert.equal(name in K, false, '内核里出现了删除入口：' + name);
    });
    const src = strip('floor-scrubber.js');
    /* 判「有没有抄级联」看的是**调用**，不是有没有提到名字：
     *   内核 OPAQUE 的说明里本来就写着 removeByFloors(...) 是宿主的活，
     *   拿裸名字判会把「解释」当成「实现」—— 本仓四次同形病的第五面。 */
    assert.equal(new RegExp('[.]removeByFloor[a-zA-Z]*[ ]*[(]').test(src), false, '不许把宿主的级联抄进来');
});

test('C3 ★ 页面删除只调一次宿主 rollbackFloor（不抄第二套规则）', () => {
    const src = strip('floor-scrubber-page.js');
    const hits = src.match(/\.rollbackFloor\s*\(/g) || [];
    assert.equal(hits.length, 1, '删除入口必须唯一：' + hits.length);
    assert.equal(/removeByFloor/.test(src), false, '页面不许自己按楼层删（那是宿主的活）');
});

test('C4 无账本存储且无注入时不删（撤不回来的删除不允许按）', async () => {
    const prev = globalThis.LonShaPlayerFacesStore;
    globalThis.LonShaPlayerFacesStore = undefined;
    try {
        const rt = mkRoot();
        const w = await P.PAGES.Q51.run({}, 'scrub', { floor: 5, floorRoot: rt });
        assert.equal(w.ok, false);
        assert.equal(w.reason, 'journal-not-persisted');
        assert.equal(rt.calls.length, 0, '账本没落地就不许碰宿主');
        assert.equal(rt.summary.summaries.length, 2, '数据必须原封不动');
    } finally { globalThis.LonShaPlayerFacesStore = prev; }
});

test('C5 存储拒收账本（too-big）时同样不删，并如实报原因', async () => {
    const prev = globalThis.LonShaPlayerFacesStore;
    globalThis.LonShaPlayerFacesStore = {
        write(pl, id, patch) {
            if (patch && patch.journal) return Promise.resolve({ ok: false, reason: 'too-big' });
            return Promise.resolve({ ok: true, persisted: true });
        },
        read() { return null; }
    };
    try {
        const rt = mkRoot();
        const w = await P.PAGES.Q51.run({}, 'scrub', { floor: 5, floorRoot: rt });
        assert.equal(w.ok, false);
        assert.equal(w.reason, 'journal-not-persisted');
        assert.equal(w.detail, 'too-big');
        assert.equal(rt.calls.length, 0);
    } finally { globalThis.LonShaPlayerFacesStore = prev; }
});

test('C6 ★ 先落账本再动手：宿主被调用的那一刻账本已经在盘上', async () => {
    const prev = globalThis.LonShaPlayerFacesStore;
    const rec = {};
    globalThis.LonShaPlayerFacesStore = {
        write(pl, id, patch) {
            rec[id] = Object.assign({}, rec[id], patch);
            return Promise.resolve({ ok: true, persisted: true, bytes: 1 });
        },
        read(pl, id) { return rec[id] || null; }
    };
    try {
        let journalAtHostCall = null;
        const rt = mkRoot();
        rt.rollbackFloor = function (f) {
            journalAtHostCall = !!(rec.Q51 && rec.Q51.journal && rec.Q51.journal.kind === 'floor_scrub');
            return 1;
        };
        const w = await P.PAGES.Q51.run({}, 'scrub', { floor: 5, floorRoot: rt });
        assert.equal(w.ok, true, A(w));
        assert.equal(journalAtHostCall, true, '顺序错了：动手时账本还不在盘上');
    } finally { globalThis.LonShaPlayerFacesStore = prev; }
});

test('C7 注入式账本视为「已在手」，可用于判据与别的宿主', async () => {
    const rt = mkRoot();
    const snap = K.snapshot(rt, 5);
    const w = await P.PAGES.Q51.run({}, 'scrub', { floor: 5, floorRoot: rt, journal: snap });
    assert.equal(w.ok, true);
    assert.equal(w.reason, 'scrubbed');
    assert.equal(w.host, 1);
    assert.equal(rt.calls.length, 1);
});

test('C8 宿主抛错时如实报 host-threw（不是「成功但没做事」）', async () => {
    const rt = mkRoot();
    rt.rollbackFloor = function () { throw new Error('boom'); };
    const snap = K.snapshot(rt, 5);
    const w = await P.PAGES.Q51.run({}, 'scrub', { floor: 5, floorRoot: rt, journal: snap });
    assert.equal(w.ok, false);
    assert.equal(w.reason, 'host-threw');
    assert.equal(w.hostThrew, 'boom');
    assert.equal(rt.summary.summaries.length, 2, '抛错后数据必须还在（快照也还在）');
});

test('C9 宿主返回 0（拒绝）与返回 1（走完）不同形', async () => {
    const rt = mkRoot();
    rt.rollbackFloor = function () { return 0; };
    const snap = K.snapshot(rt, 5);
    const w = await P.PAGES.Q51.run({}, 'scrub', { floor: 5, floorRoot: rt, journal: snap });
    assert.equal(w.ok, false);
    assert.equal(w.reason, 'host-refused');
});

/* ============================== D 残留 ============================== */
test('D1 删净时残留 0，且文案说「一条不剩」', () => {
    const rt = mkRoot();
    /* 群像与账本键在这棵树里也一并清掉：这样「六面删净」才是真的删净，而不是漏数。 */
    rt.pairMem.pairs = [];
    rt.ledger.floors = { '6': {} };
    rt.rollbackFloor(5);
    const rs = K.residue(rt, 5);
    assert.equal(rs.ok, true);
    assert.equal(rs.clean, true);
    assert.equal(rs.left, 0);
    assert.ok(/一条不剩/.test(rs.text), rs.text);
});

test('D2 ★ 没删净要逐面点名（这是本包唯一能抓到「级联某一路悄悄失效」的读数）', () => {
    const rt = mkRoot();
    rt.rollbackFloor(5);
    const rs = K.residue(rt, 5);
    assert.equal(rs.clean, false, '故意没删群像与账本键');
    assert.equal(rs.left, 2);
    const left = rs.rows.filter((x) => x.count > 0).map((x) => x.key).sort();
    assert.deepEqual(left, ['ledgerFloors', 'pairEntries']);
    assert.ok(/级联在这一路上没有删净/.test(rs.text), rs.text);
    assert.ok(/这是\*\*读数\*\*不是失败/.test(rs.text), '没删净是读数不是异常：不许把它报成崩溃');
});

test('D3 ★ 没真删过时不报「残留 N」（否则就是读数撒谎）', () => {
    const v = P.buildView({ floorRoot: mkRoot(), floor: 5 });
    assert.equal(v.summary.residue, '', '没删过就该是「未校验」');
    assert.equal(v.sections.residue.face, 'absent');
    assert.equal(/擦除后残留/.test(v.text), false, '没删过却说「擦除后残留」就是撒谎：' + v.text);
    assert.ok(/预览不等于已删/.test(v.text), v.text);
});

test('D4 真删过之后视图才报残留，并逐面列剩余', () => {
    const rt = mkRoot();
    const receipt = { kind: K.KIND, version: K.VERSION, floor: 5, host: 1, snapshotCounts: {}, residueLeft: 2, residueClean: false, known: 7 };
    rt.rollbackFloor(5);
    const v = P.buildView({ floorRoot: rt, floor: 5, lastReceipt: receipt });
    assert.equal(v.summary.residue, '2');
    assert.equal(v.sections.residue.face, 'empty');
    assert.ok(/擦除后残留 2 条/.test(v.text), v.text);
    const rows = v.sections.residue.rows;
    assert.equal(rows.length, 6, '逐面都要列（0 也列：这样才看得出「哪一路没动手」）');
});

/* ============================== E 导出 ============================== */
test('E1 导出两次逐字节相同（无时间戳、无随机）', () => {
    const v = P.buildView({ floorRoot: mkRoot(), floor: 5 });
    assert.equal(P.exportText(v), P.exportText(v));
    assert.ok(P.exportText(v).length > 100);
});

test('E2 导出不含盘上路径', () => {
    const v = P.buildView({ floorRoot: mkRoot(), floor: 5 });
    assert.equal(LEAK_RE.test(P.exportText(v)), false);
    assert.equal(new RegExp('node_modules').test(P.exportText(v)), false);
});

test('E3 ★ 文本里出现盘上路径时导出被拦下（宁可不出也不泄路径）', () => {
    const prev = globalThis.LonShaFloorScrubber;
    const poison = '/' + 'home' + '/x';
    /* 内核的 preview 闭包在自己的 SURFACES 上，改全局对象的 SURFACES 影响不到它；
     *   故这里替掉 preview 本身（判据要打的是「导出拦截」这道闸，不是 SURFACES 的机制）。 */
    const fake = Object.assign({}, K, {
        OPAQUE: [],
        preview: () => ({
            face: 'ok', floor: 5,
            rows: [{ key: 'summaries', label: poison, count: 1, undoable: true, why: 'y' }],
            opaque: [], unsupported: [],
            totals: { known: 1, undoable: 1, opaque: 0 }, text: 't'
        }),
        residue: () => ({ ok: true, floor: 5, clean: true, left: 0, rows: [], text: 't' })
    });
    globalThis.LonShaFloorScrubber = fake;
    try {
        const v = P.buildView({ floorRoot: mkRoot(), floor: 5 });
        const t = P.exportText(v);
        assert.ok(/导出被拦下/.test(t), t);
        assert.equal(LEAK_RE.test(t), false);
    } finally { globalThis.LonShaFloorScrubber = prev; }
});

test('E4 导出里三句口径必须在（删除只委派 / 撤不回来的是哪两面 / 六面不读）', () => {
    const v = P.buildView({ floorRoot: mkRoot(), floor: 5 });
    const t = P.exportText(v);
    assert.ok(/删除只由宿主 rollbackFloor 执行/.test(t), t);
    assert.ok(/群像条目与楼层账本键只数不还/.test(t), t);
    assert.ok(/另有六面本页不读/.test(t), t);
});

/* ============================== F 四态 ============================== */
test('F1 内核不在装载面：判 absent，且明说「不是这层没留东西」', () => {
    const prev = globalThis.LonShaFloorScrubber;
    globalThis.LonShaFloorScrubber = undefined;
    try {
        const m = P.PAGES.Q51.read({ kit, floor: 5, floorRoot: mkRoot() });
        assert.equal(m.face, 'absent');
        assert.ok(/不是「这层没留东西」/.test(m.text), m.text);
    } finally { globalThis.LonShaFloorScrubber = prev; }
});

test('F2 树缺席：判 absent（与「空楼层」不同态）', () => {
    const m = P.PAGES.Q51.read({ kit, floor: 5, floorRoot: null });
    assert.equal(m.face, 'absent');
});

test('F3 空楼层：判 empty，并点明「查过且是空的」', () => {
    const m = P.PAGES.Q51.read({ kit, floor: 5, floorRoot: mkEmptyRoot() });
    assert.equal(m.face, 'empty');
    assert.ok(/查过且是空的/.test(m.text), m.text);
});

test('F4 没选楼层既不是 absent 也不是 empty：页面是好页，等玩家给楼层号', () => {
    const m = P.PAGES.Q51.read({ kit, plugin: { engine: mkRoot() } });
    assert.equal(m.face, 'ok');
    assert.ok(m.kpis.some((k) => k.label === '楼层' && k.value === '未选'), A(m.kpis));
    /* kit.page() 没有顶层 text：文案在 notes 里（拿 m.text 判会永远为假）。 */
    assert.ok(/先填一个楼层号/.test(m.notes.join(' ')), A(m.notes));
});

test('F5 Q51 的页面模型过 kit.judgeModel（板块类型 / title / 表 emptyText 全合法）', () => {
    const m = P.PAGES.Q51.read({ kit, plugin: { engine: mkRoot() } });
    assert.deepEqual(kit.judgeModel(m), []);
    const m2 = P.PAGES.Q51.read({ kit, floor: 5, floorRoot: mkRoot() });
    assert.deepEqual(kit.judgeModel(m2), []);
});

/* ============================ G 真仓接线 ============================ */
test('G1 manifest 的 extra_js 登记了两个文件（漏登记 = 真机不加载）', () => {
    const mf = JSON.parse(read('manifest.json'));
    assert.equal(mf.extra_js.indexOf('floor-scrubber.js') >= 0, true);
    assert.equal(mf.extra_js.indexOf('floor-scrubber-page.js') >= 0, true);
    assert.equal(exists('floor-scrubber.js'), true);
    assert.equal(exists('floor-scrubber-page.js'), true);
});

test('G2 注册表登记了 Q51，且能取到页面（未登记的页面等于不存在）', () => {
    const list = registry.list();
    const hit = list.filter((p) => p.id === 'Q51');
    assert.equal(hit.length, 1, 'Q51 未登记');
    assert.equal(hit[0].plan, 'L30-FA3');
    assert.equal(hit[0].engine.global, 'LonShaFloorScrubber');
    assert.equal(hit[0].engine.file, 'floor-scrubber.js');
    assert.equal(typeof hit[0].run, 'function');
});

test('G3 ★ 四个可撤销面 == 宿主级联真删的那四面（交叉核对，不是自己说了算）', () => {
    const idx = read('index.js');
    /* 逐条对着 index.js 的 rollbackFloor 找：本包承诺「能还原」的四面，必须正是宿主删的四面。 */
    assert.ok(idx.indexOf('this.summary.summaries.filter(s => s.floor !== floor)') >= 0, '日报');
    assert.ok(idx.indexOf('this.vector?.removeByFloor') >= 0, '向量');
    assert.ok(idx.indexOf('this.reflection.items.filter(r => r.floor !== floor)') >= 0, '反思');
    assert.ok(idx.indexOf('x.floor !== floor && x.resolvedFloor !== floor') >= 0, '悬念（含 resolvedFloor）');
    /* 反过来：群像与账本键**不在**上面四条里 —— 这正是它们被标「不可撤销」的理由。 */
    assert.equal(K.SURFACES.filter((s) => s.undoable).length, 4);
});

test('G4 页面真的把删除交给宿主级联（源码里指名 engine.rollbackFloor 那条路）', () => {
    const src = strip('floor-scrubber-page.js');
    assert.ok(/host\.rollbackFloor\s*\(/.test(src), '页面必须走宿主入口');
    assert.ok(/rollbackFloor/.test(read('index.js')), '宿主侧入口必须存在');
    /* 宿主返回的是**计数**不是账：这种返回值形状决定了「回执只能自己造」。 */
    assert.ok(/如果.*rollbackFloor|rollbackFloor\(floor\)/.test(read('index.js')));
});

test('G5 出货面两个模块不带 emoji（真机上会写成方框）', () => {
    const emoji = /[\u{1F000}-\u{1FAFF}\u{FE0F}]/u;
    ['floor-scrubber.js', 'floor-scrubber-page.js'].forEach((f) => {
        assert.equal(emoji.test(read(f)), false, f + ' 带了 emoji');
    });
    /* 箭头也别用：本仓判据文件曾因为注释里 4 个 U+2192 被 glyph 检查点名。 */
    ['floor-scrubber.js', 'floor-scrubber-page.js'].forEach((f) => {
        assert.equal(read(f).indexOf('\u2192'), -1, f + ' 带了 U+2192 箭头');
    });
});

test('G6 页面里没有 Date.now（同一输入两次导出必须逐字节相同）', () => {
    assert.equal(/Date\.now/.test(strip('floor-scrubber-page.js')), false);
    assert.equal(/Date\.now/.test(strip('floor-scrubber.js')), false);
});

/* ============================ H 动作真跑 ============================ */
test('H1 preview 动作：只读，不改树', async () => {
    const rt = mkRoot();
    const before = A(rt.summary.summaries) + A(rt.vector.vectors);
    const r = await P.PAGES.Q51.run({}, 'preview', { floor: 5, floorRoot: rt });
    assert.equal(r.ok, true, A(r));
    assert.equal(r.known, 7);
    assert.equal(r.undoable, 5);
    assert.equal(r.opaque, 6);
    assert.equal(r.persisted, false);
    assert.equal(A(rt.summary.summaries) + A(rt.vector.vectors), before, '预览改了树');
});

test('H2 scrub 动作：快照 4 面 -> 委派宿主 -> 残留校验', async () => {
    const rt = mkRoot();
    const snap = K.snapshot(rt, 5);
    const w = await P.PAGES.Q51.run({}, 'scrub', { floor: 5, floorRoot: rt, journal: snap });
    assert.equal(w.ok, true, A(w));
    assert.equal(w.reason, 'scrubbed');
    assert.deepEqual(w.snapshot, { summaries: 1, vectors: 1, suspense: 2, reflection: 1 });
    assert.equal(w.residue.left, 2, '群像与账本键宿主没删（故意）');
    assert.equal(w.residue.clean, false);
});

test('H3 scrub 之后 read 才报残留，且 kpi 与状态行一致', async () => {
    const rt = mkRoot();
    const snap = K.snapshot(rt, 5);
    const w = await P.PAGES.Q51.run({}, 'scrub', { floor: 5, floorRoot: rt, journal: snap });
    const receipt = { kind: K.KIND, version: K.VERSION, floor: 5, host: w.host, snapshotCounts: w.snapshot, residueLeft: w.residue.left, residueClean: w.residue.clean, known: 7 };
    const v = P.buildView({ floorRoot: rt, floor: 5, journal: snap, lastReceipt: receipt });
    assert.equal(v.face, 'ok');
    assert.equal(v.summary.residue, '2');
    assert.ok(/擦除后残留 2 条/.test(v.text), v.text);
    assert.ok(/擦前已知面 7 条/.test(v.sections.receipt.text), v.sections.receipt.text);
});

test('H4 restore 动作：写回四面并如实记账', async () => {
    const rt = mkRoot();
    const snap = K.snapshot(rt, 5);
    await P.PAGES.Q51.run({}, 'scrub', { floor: 5, floorRoot: rt, journal: snap });
    const w = await P.PAGES.Q51.run({}, 'restore', { floorRoot: rt, journal: snap });
    assert.equal(w.ok, true, A(w));
    assert.equal(w.reason, 'restored');
    assert.equal(w.restored, 5);
    assert.deepEqual(w.wrote.sort(), ['reflection', 'summaries', 'suspense', 'vectors']);
    assert.deepEqual(rt.summary.summaries.map((x) => x.floor), [3, 5], '回插到原位');
    assert.equal(rt.suspense.items.length, 3);
    assert.equal(rt.vector.vectors.length, 1);
    assert.equal(rt.reflection.items.length, 1);
});

test('H5 restore 第二次按现场状态拦住（already-restored，不是再插一遍）', async () => {
    const rt = mkRoot();
    const snap = K.snapshot(rt, 5);
    await P.PAGES.Q51.run({}, 'scrub', { floor: 5, floorRoot: rt, journal: snap });
    await P.PAGES.Q51.run({}, 'restore', { floorRoot: rt, journal: snap });
    const w = await P.PAGES.Q51.run({}, 'restore', { floorRoot: rt, journal: snap });
    assert.equal(w.ok, false);
    assert.equal(w.reason, 'already-restored');
    assert.ok(w.key, '说清是哪一面已经在线');
    assert.deepEqual(rt.summary.summaries.map((x) => x.floor), [3, 5], '不许插成两份');
});

test('H6 宿主没挂某面时逐面记「跳过」，不静默略过', async () => {
    const rt = mkRoot();
    const snap = K.snapshot(rt, 5);
    await P.PAGES.Q51.run({}, 'scrub', { floor: 5, floorRoot: rt, journal: snap });
    delete rt.reflection;
    const w = await P.PAGES.Q51.run({}, 'restore', { floorRoot: rt, journal: snap });
    assert.equal(w.ok, true, A(w));
    assert.ok(w.skipped.some((s) => s.key === 'reflection'), A(w.skipped));
    assert.equal(w.wrote.indexOf('reflection'), -1);
});

test('H7 save-receipt 落盘并如实报 persisted', async () => {
    const prev = globalThis.LonShaPlayerFacesStore;
    const rec = {};
    globalThis.LonShaPlayerFacesStore = {
        write(pl, id, patch) { rec[id] = Object.assign({}, rec[id], patch); return Promise.resolve({ ok: true, persisted: true, bytes: 10 }); },
        read(pl, id) { return rec[id] || null; }
    };
    try {
        const plugin = {};
        const r = await P.PAGES.Q51.run(plugin, 'save-receipt', { floor: 5, floorRoot: mkRoot() });
        assert.equal(r.ok, true, A(r));
        assert.equal(r.persisted, true);
        assert.ok(r.bytes > 100);
        assert.ok(rec.Q51 && rec.Q51.receipt && rec.Q51.receipt.text, '报告文本必须落盘（否则重启后只剩一句「擦过」）');
    } finally { globalThis.LonShaPlayerFacesStore = prev; }
});

test('H8 动作名不认识就具名拒绝', async () => {
    const r = await P.PAGES.Q51.run({}, 'whatever', { floorRoot: mkRoot() });
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'unknown-action');
});

test('H9 residue 动作：删完能单独复验（不依赖擦除那一次的返回值）', async () => {
    const rt = mkRoot();
    rt.rollbackFloor(5);
    const r = await P.PAGES.Q51.run({}, 'residue', { floorRoot: rt, floor: 5 });
    assert.equal(r.ok, true, A(r));
    assert.equal(r.clean, false);
    assert.equal(r.left, 2);
    assert.equal(r.persisted, false);
});

test('H10 坏楼层在动作入口就被拒（不许带着错楼层往下走）', async () => {
    for (const bad of [42.5, -1, 'abc']) {
        const w = await P.PAGES.Q51.run({}, 'preview', { floorRoot: mkRoot(), floor: bad });
        assert.equal(w.ok, false);
        assert.equal(w.reason, K.REFUSE.badFloor);
    }
    const rt = mkRoot();
    const w2 = await P.PAGES.Q51.run({}, 'scrub', { floorRoot: rt, floor: 42.5, journal: K.snapshot(rt, 5) });
    assert.equal(w2.ok, false);
    assert.equal(rt.calls.length, 0, '楼层非法时一次都不许碰宿主');
});