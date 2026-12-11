// tests/v4213_l30_fa4_archive_sync.test.mjs - L30-FA4 跨档同步

const LEAK_RE = new RegExp('/' + 'home' + '/');//   内核 archive-sync.js（体检 / 方向 / 三模式预演 / 对账 / 确定性导出）
//   玩家面 archive-sync-page.js（Q52：体检 / 方向 / 预演 / 执行 / 对账 / 回执）
//
// 这一包打的错是「能力在，动作从未发生」：
//   L26-X1 写了 memory-archive-portability.js（导出 / 导入三模式 / 差异预览），
//   宿主 index.js 12341-12343 把它挂上了 engine.archivePortability，
//   然后全仓没有任何一处调用它 —— 导出没人调、导入没人调、预览没人调。
//
// 而就算有人调，三个洞仍然在宿主的返回值里看不出来：
//   1 replace 会静默删掉「仅存在于本地」的条目，而它的 conflicts 在 replace 下恒为空、
//     reading 永远是 archive-imported：一次删掉 7 条的导入与一次纯新增读数一样；
//   2 importArchive / previewImport 从不校验 schema，也不看 count 与 items.length；
//   3 exportArchive 的 exportedAt 只在你传 now 时才写，而全仓无一处传 now。
//
// 判据分组：A 内核枚举面 / B 体检 / C 方向 / D 预演 / E 对账 / F 零复制与纯度
//           G 页面四态与动作 / H 真仓证据 / I 登记
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './_iife_load.mjs';

const read = (f) => fs.readFileSync(path.join(REPO, f), 'utf8');
const exists = (f) => fs.existsSync(path.join(REPO, f));
const strip = (f) => read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

const K = (await import('../archive-sync.js')).default;
globalThis.LonShaArchiveSync = K;
const P = (await import('../archive-sync-page.js')).default;
const H = (await import('../memory-archive-portability.js')).default;
const kit = (await import('../player-page-kit.js')).default;
const registry = (await import('../player-page-registry.js')).default;
const store = (await import('../player-faces-store.js')).default;
globalThis.LonShaPlayerFacesStore = store;

const mkArchive = (items, over) => Object.assign({ schema: 'lonsha-archive/1', exportedAt: null, count: items.length, items: items }, over || {});
const ARC = mkArchive([{ id: 'a', text: 'A2' }, { id: 'd', text: 'D1' }], { exportedAt: null });
const CUR = [{ id: 'a', text: 'A1' }, { id: 'b', text: 'B1' }, { id: 'c', text: 'C1' }];
const envWith = (over) => Object.assign({ kit: kit, portability: H, current: CUR, archive: ARC }, over || {});

/* ══════════════ A 内核枚举面 ══════════════ */
test('v4213 A1. ★ 内核导出面齐全（三模式 / 校验口径 / 五个真函数）', () => {
    assert.equal(typeof K.VERSION, 'string');
    assert.equal(K.KIND, 'archive_sync');
    assert.equal(K.SCHEMA_EXPECT, 'lonsha-archive/1');
    assert.deepEqual(K.MODES.slice(), ['replace', 'merge', 'fill-empty']);
    for (const f of ['auditArchive', 'direction', 'planFrom', 'verifyOutcome', 'stateLine', 'exportText']) {
        assert.equal(typeof K[f], 'function', '缺 ' + f);
    }
    assert.equal(typeof K.REFUSE.lossyNeedsConsent, 'string');
});

test('v4213 A2. ★ 三模式与宿主真源一致（不另立一套叫法）', () => {
    assert.deepEqual(K.MODES.slice(), H.MODES.slice());
    assert.equal(K.SCHEMA_EXPECT, H.SCHEMA);
});

test('v4213 A3. ★★ 纯函数：两次调用同一输入，读数逐字相同（无隐藏状态）', () => {
    const a = K.auditArchive(ARC);
    const b = K.auditArchive(ARC);
    assert.equal(JSON.stringify(a), JSON.stringify(b));
    const r1 = K.planFrom(H.previewImport(CUR, ARC.items), 'replace', { currentCount: 3, incomingCount: 2 });
    const r2 = K.planFrom(H.previewImport(CUR, ARC.items), 'replace', { currentCount: 3, incomingCount: 2 });
    assert.equal(JSON.stringify(r1), JSON.stringify(r2));
});

/* ══════════════ B 体检 ══════════════ */
test('v4213 B1. ★★ 干净档案判 ok；无时间只算疑点不算错', () => {
    const clean = mkArchive([{ id: 'x', text: 'X' }], { exportedAt: 1000 });
    const au = K.auditArchive(clean);
    assert.equal(au.face, 'ok');
    assert.deepEqual(au.issues, []);
    assert.equal(au.counts.unique, 1);
});

test('v4213 B2. ★★★ schema 不对是致命项（宿主从不看，它真的会照导）', () => {
    const au = K.auditArchive(mkArchive([{ id: 'x', text: 'X' }], { schema: 'other/2', exportedAt: 1 }));
    assert.equal(au.face, 'error');
    assert.ok(au.issues.some((i) => i.code === 'schema-missing' && i.severity === 'fatal'));
    assert.ok(au.issues.find((i) => i.code === 'schema-missing').detail.includes('importArchive'));
});

test('v4213 B3. ★★★ items 不是数组：不许当空档案（0 条成功是最危险的读数）', () => {
    const au = K.auditArchive({ schema: 'lonsha-archive/1', count: 5, items: null });
    assert.equal(au.face, 'error');
    assert.ok(au.issues.some((i) => i.code === 'items-not-array' && i.severity === 'fatal'));
    assert.equal(au.counts.items, 0);
    assert.equal(au.counts.count, 5);
});

test('v4213 B4. ★★ 空 items 是 empty（查过且零条），不是 ok', () => {
    const au = K.auditArchive(mkArchive([], { exportedAt: 1 }));
    assert.equal(au.face, 'empty');
    assert.equal(au.ok, true);
});

test('v4213 B5. ★★★ count 与 items.length 对不上必须点名（被截断/手改的证据）', () => {
    const au = K.auditArchive(mkArchive([{ id: 'x', text: 'X' }], { count: 30, exportedAt: 1 }));
    assert.ok(au.issues.some((i) => i.code === 'count-mismatch'));
    const it = au.issues.find((i) => i.code === 'count-mismatch');
    assert.equal(it.count, 29);
    assert.equal(au.face, 'suspect');
});

test('v4213 B6. ★★★ 同 id 两条 = lossy（byId 后写吃前写，连冲突都不算）', () => {
    const au = K.auditArchive(mkArchive([{ id: 'x', text: 'X1' }, { id: 'x', text: 'X2' }], { exportedAt: 1 }));
    const it = au.issues.find((i) => i.code === 'duplicate-id');
    assert.ok(it, '必须点名 duplicate-id');
    assert.equal(it.severity, 'lossy');
    assert.equal(au.counts.duplicates, 1);
    assert.equal(au.counts.unique, 1);
});

test('v4213 B7. ★★ 无 id / 无文案分开计（一个永远进不去，一个进去了是空白）', () => {
    const au = K.auditArchive(mkArchive([{ id: '', text: 'no' }, { id: 'y' }], { exportedAt: 1 }));
    assert.equal(au.counts.noId, 1);
    assert.equal(au.counts.noText, 1);
    assert.ok(au.issues.some((i) => i.code === 'no-id' && i.severity === 'lossy'));
    assert.ok(au.issues.some((i) => i.code === 'no-text' && i.severity === 'warn'));
});

test('v4213 B8. ★★★ 没导出时间：如实报「无从判断」，不拿 now 补一个', () => {
    const au = K.auditArchive(mkArchive([{ id: 'x', text: 'X' }], { exportedAt: null }));
    assert.equal(au.exportedAt, null);
    assert.ok(au.issues.some((i) => i.code === 'no-export-time'));
    assert.ok(au.issues.find((i) => i.code === 'no-export-time').detail.includes('never') === false);
});

test('v4213 B9. ★ 不是对象就判 absent（不是「空档案」）', () => {
    const au = K.auditArchive(null);
    assert.equal(au.face, 'absent');
    assert.equal(au.ok, false);
});

/* ══════════════ C 方向 ══════════════ */
test('v4213 C1. ★★★ 两边都没时间 = unknown，不是 same', () => {
    const d = K.direction({ exportedAt: null }, { exportedAt: null });
    assert.equal(d.state, 'unknown');
    assert.ok(d.why.includes('无从判断'));
    assert.equal(d.aStamp, null);
});

test('v4213 C2. ★★ 一边有时间一边没有：也是 unknown，且能点名是哪边没有', () => {
    const d = K.direction({ exportedAt: 1000 }, { exportedAt: null });
    assert.equal(d.state, 'unknown');
    assert.ok(d.why.includes('乙'));
});

test('v4213 C3. ★★ 真能读时间时才判先后（a-newer / b-newer / same）', () => {
    assert.equal(K.direction({ exportedAt: 2000 }, { exportedAt: 1000 }).state, 'a-newer');
    assert.equal(K.direction({ exportedAt: 1000 }, { exportedAt: 2000 }).state, 'b-newer');
    assert.equal(K.direction({ exportedAt: 1000 }, { exportedAt: 1000 }).state, 'same');
});

test('v4213 C4. ★★ ISO 串能读；乱串读不到（不报错，归 null）', () => {
    const d = K.direction({ exportedAt: '2026-01-02T00:00:00.000Z' }, { exportedAt: '2026-01-01T00:00:00.000Z' });
    assert.equal(d.state, 'a-newer');
    assert.equal(K.direction({ exportedAt: 'not-a-date' }, { exportedAt: '2026-01-01' }).state, 'unknown');
});

test('v4213 C5. ★★ 方向文案自带边界：只作提示，不是合并依据', () => {
    const d = K.direction({ exportedAt: 2000 }, { exportedAt: 1000 });
    assert.ok(d.why.includes('不是合并依据') || d.why.includes('保留本地'));
});

/* ══════════════ D 预演 ══════════════ */
test('v4213 D1. ★★★ replace：仅本地条目逐条点名，且不进结果', () => {
    const r = K.planFrom(H.previewImport(CUR, ARC.items), 'replace', { currentCount: 3, incomingCount: 2 });
    assert.equal(r.ok, true);
    assert.deepEqual(r.row.losses.slice(), ['b', 'c']);
    assert.equal(r.row.lossCount, 2);
    assert.equal(r.row.verdict, 'lossy');
    assert.equal(r.row.resultCount, 2);
});

test('v4213 D2. ★★★ merge：结果条数含仅本地（一条都不丢），冲突要点名 kept=local', () => {
    const r = K.planFrom(H.previewImport(CUR, ARC.items), 'merge', { currentCount: 3, incomingCount: 2 });
    assert.equal(r.row.lossCount, 0);
    assert.equal(r.row.resultCount, 4);
    assert.equal(r.row.verdict, 'needs-review');
    assert.ok(r.row.note.includes('kept=local'));
});

test('v4213 D3. ★★ fill-empty：不动已有值，且「填了几个字段」标明答不出', () => {
    const r = K.planFrom(H.previewImport(CUR, ARC.items), 'fill-empty', { currentCount: 3, incomingCount: 2 });
    assert.equal(r.row.verdict, 'safe');
    assert.equal(r.row.fillsUnknown, true);
    assert.equal(r.row.resultCount, 4);
});

test('v4213 D4. ★★★ 没有预览四数组就拒：本内核不自己归并', () => {
    const r = K.planFrom(null, 'merge', {});
    assert.equal(r.ok, false);
    assert.equal(r.reason, K.REFUSE.previewAbsent);
    const r2 = K.planFrom({ adds: [] }, 'merge', {});
    assert.equal(r2.ok, false);
    assert.equal(r2.reason, K.REFUSE.previewAbsent);
});

test('v4213 D5. ★★ 未知模式拒（不默认成 merge）', () => {
    const r = K.planFrom(H.previewImport(CUR, ARC.items), 'overwrite', {});
    assert.equal(r.ok, false);
    assert.equal(r.reason, K.REFUSE.unknownMode);
});

test('v4213 D6. ★★ 没有任何仅本地条目时：replace 也不该被叫 lossy', () => {
    const cur = [{ id: 'a', text: 'A1' }];
    const r = K.planFrom(H.previewImport(cur, ARC.items), 'replace', {});
    assert.equal(r.row.lossCount, 0);
    assert.equal(r.row.verdict, 'safe');
});

/* ══════════════ E 对账 ══════════════ */
test('v4213 E1. ★★★ 真跑一次 merge 后对账通过（与预演一致）', () => {
    const row = K.planFrom(H.previewImport(CUR, ARC.items), 'merge', {}).row;
    const out = H.importArchive(CUR, ARC.items, 'merge');
    const v = K.verifyOutcome(out.records, row);
    assert.equal(v.ok, true, JSON.stringify(v.problems));
    assert.equal(v.count, 4);
});

test('v4213 E2. ★★★ 真跑一次 replace 后：预演说会丢的两条真的没了（loss-not-applied 不会误报）', () => {
    const row = K.planFrom(H.previewImport(CUR, ARC.items), 'replace', {}).row;
    const out = H.importArchive(CUR, ARC.items, 'replace');
    const v = K.verifyOutcome(out.records, row);
    assert.equal(v.ok, true, JSON.stringify(v.problems));
    assert.deepEqual(out.records.map((r) => r.id).slice(), ['a', 'd']);
});

test('v4213 E3. ★★★ 条数对不上要点名 count-drift（归并规则换了就会这样）', () => {
    const row = K.planFrom(H.previewImport(CUR, ARC.items), 'merge', {}).row;
    const v = K.verifyOutcome([{ id: 'a', text: 'A1' }], row);
    assert.equal(v.ok, false);
    assert.ok(v.problems.some((p) => p.code === 'count-drift'));
});

test('v4213 E4. ★★★ merge 下本地条目消失就是 local-lost（本地一条不许少）', () => {
    const row = K.planFrom(H.previewImport(CUR, ARC.items), 'merge', {}).row;
    const v = K.verifyOutcome([{ id: 'a' }, { id: 'b' }, { id: 'd' }], row);
    assert.ok(v.problems.some((p) => p.code === 'local-lost' && p.id === 'c'));
});

test('v4213 E5. ★★ 没预演就没对账对象（不是「对账通过」）', () => {
    const v = K.verifyOutcome([{ id: 'a' }], null);
    assert.equal(v.ok, false);
    assert.equal(v.problems[0].code, 'no-plan');
});

/* ══════════════ F 零复制与纯度 ══════════════ */
test('v4213 F1. ★★★ 内核不调宿主的导入导出（只吃 preview 对象）', () => {
    const s = strip('archive-sync.js');
    assert.equal(/\.(importArchive|exportArchive|previewImport)\s*\(/.test(s), false, '内核不得调用宿主的三个入口');
    assert.equal(/function\s+(byId|diffFields|importArchive|exportArchive)\s*\(/.test(s), false, '内核不得自己实现归并');
});

test('v4213 F2. ★★ 内核不造当前时间（确定性）', () => {
    const s = strip('archive-sync.js');
    assert.equal(s.includes('Date.now'), false);
    assert.equal(s.includes('new Date('), false);
});

test('v4213 F3. ★★ 导出无时间戳、无盘上路径（确定性文本）', () => {
    const v = { audit: K.auditArchive(ARC), direction: K.direction(null, ARC), modes: [], receipt: null };
    const a = K.exportText(v);
    const b = K.exportText(v);
    assert.equal(a, b);
    assert.equal(LEAK_RE.test(a), false);
    assert.equal(/20[0-9]{2}-[0-9]{2}-[0-9]{2}T/.test(a), false);
});

test('v4213 F4. ★★ 无 emoji 也无箭头字符（判据口径：本仓文案不用图形符号）', () => {
    const emoji = /[\u{1F300}-\u{1FAFF}]/u;
    for (const f of ['archive-sync.js', 'archive-sync-page.js']) {
        const s = strip(f);
        assert.equal(emoji.test(s), false, f + ' 含 emoji');
        assert.equal(s.includes('\u2192'), false, f + ' 含右箭头');
    }
});

test('v4213 F5. ★★ 状态行不谎报：没回执就不说「已同步 N 条」', () => {
    const noRc = K.stateLine({ audit: K.auditArchive(ARC), direction: K.direction(null, ARC), receipt: null });
    assert.ok(noRc.includes('未校验') || noRc.includes('还没'));
    assert.equal(/已同步/.test(noRc), false);
});

test('v4213 F6. ★★ 状态行读得到回执时如实报丢了几条', () => {
    const line = K.stateLine({
        audit: K.auditArchive(ARC), direction: K.direction(null, ARC),
        receipt: { mode: 'replace', count: 2, lossCount: 2, verified: true }
    });
    assert.ok(line.includes('replace'));
    assert.ok(line.includes('丢 2 条'));
    assert.ok(line.includes('对账通过'));
});

/* ══════════════ G 页面 ══════════════ */
test('v4213 G1. ★ 没内核：absent，且不把「算不出来」说成「没问题」', () => {
    const prev = globalThis.LonShaArchiveSync;
    try {
        delete globalThis.LonShaArchiveSync;
        const v = P.buildView({ portability: H, current: CUR, archive: ARC });
        assert.equal(v.face, 'absent');
        assert.ok(v.text.includes('算不出来'));
    } finally { globalThis.LonShaArchiveSync = prev; }
});

test('v4213 G2. ★★ 没档案：no-archive 专态（不是 empty）', () => {
    const v = P.buildView({ portability: H, current: CUR, archive: null });
    assert.equal(v.face, 'no-archive');
    const page = P.PAGES.Q52.read(envWith({ archive: null }));
    assert.equal(page.face, 'ok');
    assert.ok(page.actions.some((a) => a.act === 'export'));
});

test('v4213 G3. ★★ 有档案：五块节全在（体检 / 方向 / 预演 / 对账 / 回执）', () => {
    const page = P.PAGES.Q52.read(envWith({}));
    assert.equal(page.face, 'ok');
    const titles = page.sections.map((s) => s.title);
    for (const t of ['档案体检', '方向（只作提示）', '三模式预演', '对账', '回执']) {
        assert.ok(titles.includes(t), '缺节 ' + t);
    }
});

test('v4213 G4. ★★★ 真的只有一处调宿主导入（不自己再走一遍）', () => {
    const s = strip('archive-sync-page.js');
    const hits = s.match(/\.importArchive\s*\(/g) || [];
    assert.equal(hits.length, 1, 'importArchive 调用必须恰好 1 处（实 ' + hits.length + '）');
    const exp = s.match(/\.exportArchive\s*\(/g) || [];
    assert.equal(exp.length, 1, 'exportArchive 调用必须恰好 1 处（实 ' + exp.length + '）');
});

test('v4213 G5. ★★★ replace 不签字就不许按：一步数据都不碰', async () => {
    const r = await P.PAGES.Q52.run({}, 'sync', { mode: 'replace', current: CUR, archive: ARC, portability: H });
    assert.equal(r.ok, false);
    assert.equal(r.reason, K.REFUSE.lossyNeedsConsent);
    assert.deepEqual(r.losses.slice(), ['b', 'c']);
});

test('v4213 G6. ★★★ 签字后 replace：跑、对账、写回三件都成，且丢的正是预演那两条', async () => {
    let applied = null;
    const r = await P.PAGES.Q52.run({}, 'sync', {
        mode: 'replace', current: CUR, archive: ARC, portability: H, allowLossy: true,
        applyRecords: (recs) => { applied = recs; }
    });
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.reason, 'synced');
    assert.equal(r.count, 2);
    assert.equal(r.lossCount, 2);
    assert.equal(r.verified, true);
    assert.deepEqual(applied.map((x) => x.id).slice(), ['a', 'd']);
});

test('v4213 G7. ★★★ 没有写回端口：synced-not-applied，不是「导入成功」', async () => {
    const r = await P.PAGES.Q52.run({}, 'sync', { mode: 'merge', current: CUR, archive: ARC, portability: H });
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'synced-not-applied');
    assert.equal(r.write, 'apply-absent');
    assert.ok(r.writeWhy.includes('importArchive'));
});

test('v4213 G8. ★★ 页面没本地记录就拒（不拿空数组冒充「本地什么都没有」）', async () => {
    const r = await P.PAGES.Q52.run({}, 'sync', { mode: 'merge', archive: ARC, portability: H });
    assert.equal(r.reason, 'current-absent');
    const p = await P.PAGES.Q52.run({}, 'plan', { archive: ARC, portability: H });
    assert.equal(p.reason, 'current-absent');
});

test('v4213 G9. ★★ 宿主没挂可携内核：portability-absent（不静默当成成功）', async () => {
    const p = await P.PAGES.Q52.run({}, 'plan', { current: CUR, archive: ARC, portability: null });
    assert.equal(p.reason, 'portability-absent');
});

test('v4213 G10. ★★★ 宿主只有导入导出、没有预览：replace 直接拒（没清点不许删）', async () => {
    const partial = { exportArchive: H.exportArchive, importArchive: H.importArchive };
    const r = await P.PAGES.Q52.run({}, 'sync', { mode: 'replace', current: CUR, archive: ARC, portability: partial, allowLossy: true });
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'preview-absent');
    const plan = await P.PAGES.Q52.run({}, 'plan', { current: CUR, archive: ARC, portability: partial });
    assert.equal(plan.reason, 'preview-absent');
});

test('v4213 G11. ★★ 导出真调宿主一次，count 与 exportedAt 如实回（null 就是 null）', async () => {
    const r = await P.PAGES.Q52.run({}, 'export', { current: CUR, portability: H });
    assert.equal(r.ok, true);
    assert.equal(r.count, 3);
    assert.equal(r.exportedAt, null);
    assert.equal(typeof r.persisted, 'boolean');
    assert.ok(r.persistWhy.length > 0, '落盘口径必有一个理由（不许空）');
});

test('v4213 G12. ★★ 三模式预演动作：三行都在，且都是真读数', async () => {
    const r = await P.PAGES.Q52.run({}, 'plan', { current: CUR, archive: ARC, portability: H });
    assert.equal(r.ok, true);
    assert.equal(r.modes.length, 3);
    const re = r.modes.find((m) => m.mode === 'replace');
    assert.equal(re.lossCount, 2);
});

test('v4213 G13. ★★ 落盘：store 写入后下一轮读得到回执与档案', async () => {
    const plugin = {
        id: 'p1',
        getCurrentChatId: () => 'c1',
        collectExport: () => ({ memory: {} }),
        storage: { save: () => true }
    };
    const w = await P.PAGES.Q52.run(plugin, 'save-receipt', { current: CUR, archive: ARC, portability: H });
    assert.equal(w.ok, true);
    assert.equal(w.persisted, true);
    const back = store.read(plugin, 'Q52');
    assert.equal(back.receipt.mode, 'none');
    assert.equal(back.archive.schema, 'lonsha-archive/1');
});

test('v4213 G14. ★★ 落盘失败如实报 persisted=false（不谎报已保存）', async () => {
    const prev = globalThis.LonShaPlayerFacesStore;
    try {
        delete globalThis.LonShaPlayerFacesStore;
        const w = await P.PAGES.Q52.run({ id: 'p' }, 'save-receipt', { current: CUR, archive: ARC, portability: H });
        assert.equal(w.ok, false);
        assert.equal(w.persisted, false);
        assert.equal(w.reason, 'store-absent');
    } finally { globalThis.LonShaPlayerFacesStore = prev; }
});

test('v4213 G15. ★ 未知动作拒', async () => {
    const r = await P.PAGES.Q52.run({}, 'nope', {});
    assert.equal(r.reason, 'unknown-action');
});

/* ══════════════ H 真仓证据 ══════════════ */
test('v4213 H1. ★★★ 宿主真挂着 archivePortability（原文在，不是记忆）', () => {
    const s = read('index.js');
    assert.ok(s.includes('this.engine.archivePortability = api;'));
    assert.ok(s.includes("typeof api.exportArchive === 'function' && typeof api.importArchive === 'function'"));
});

test('v4213 H2. ★★★ 宿主挂载之后从未调用过它（本包的欠债原文证据）', () => {
    const s = read('index.js');
    assert.equal(/\.archivePortability\.(exportArchive|importArchive|previewImport)\s*\(/.test(s), false, 'index.js 里不该有任何真正的调用');
});

test('v4213 H3. ★★ 宿主挂载条件没查 previewImport（所以「能挂上、预演算不出」真能到）', () => {
    const s = read('index.js');
    const line = s.split('\n').find((l) => l.includes('this.engine.archivePortability = api;'));
    assert.ok(line);
    assert.equal(line.includes('previewImport'), false);
});

test('v4213 H4. ★★ exportArchive 的 exportedAt 只在传了 now 时才写（时间恒 null 的原文）', () => {
    const s = read('memory-archive-portability.js');
    assert.ok(s.includes('o.now === undefined ? null : o.now'));
});

test('v4213 H5. ★★ importArchive 在 replace 下不返回丢失清单（conflicts 只在 merge 里填）', () => {
    const out = H.importArchive(CUR, ARC.items, 'replace');
    assert.equal(out.conflicts.length, 0);
    assert.equal(out.reading, 'archive-imported');
    assert.equal(out.preview.onlyLocal.length, 2);
});

/* ══════════════ I 登记 ══════════════ */
test('v4213 I1. ★★ manifest extra_js 含两个新文件', () => {
    const m = JSON.parse(read('manifest.json'));
    assert.ok(m.extra_js.includes('archive-sync.js'));
    assert.ok(m.extra_js.includes('archive-sync-page.js'));
});

test('v4213 I2. ★★ 注册表有 Q52 与源文件', () => {
    assert.equal(typeof P.PAGES.Q52.read, 'function');
    assert.equal(typeof P.PAGES.Q52.run, 'function');
    const s = read('player-page-registry.js');
    assert.ok(s.includes('archive-sync-page.js'));
    assert.ok(registry.SOURCES && typeof registry.SOURCES === 'object');
});

test('v4213 I3. ★ 两个文件都在盘上且已登记进 extra_js（不许只在注册表里）', () => {
    assert.equal(exists('archive-sync.js'), true);
    assert.equal(exists('archive-sync-page.js'), true);
});
