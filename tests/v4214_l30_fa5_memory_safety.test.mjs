// tests/v4214_l30_fa5_memory_safety.test.mjs - L30-FA5 记忆安全闸
//   内核 memory-safety-gate.js（九类识别 / 三档裁决 / 确定性脱敏 / 自证）
//   玩家面 memory-safety-page.js（Q53：泄漏面 / 逐条裁决 / 脱敏预览 / 写回 / 自证 / 回执）
//
// 这一包打的错是「写入路径上没有一道敏感信息闸」：
//   index.js 的 sanitize 系列全是在洗模型吐出的 JSON（sanitizeJson），
//   不是洗敏感信息；宿主主循环里搜不到 redact / maskSecret。
//   于是带 API Key / 私钥 / 手机号的一句聊天就被原样写进记忆，
//   之后每一轮再作为上下文注入回去。
//
// 判据分组：A 内核面 / B 九类识别 / C 不猜 / D 脱敏 / E 自证 / F 裁决
//           G 回执不携带原值 / H 页面动作 / I 真仓证据与登记
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './_iife_load.mjs';

const read = (f) => fs.readFileSync(path.join(REPO, f), 'utf8');
const exists = (f) => fs.existsSync(path.join(REPO, f));
const K = (await import('../memory-safety-gate.js')).default;
globalThis.LonShaMemorySafetyGate = K;
const P = (await import('../memory-safety-page.js')).default;
const kit = (await import('../player-page-kit.js')).default;
const store = (await import('../player-faces-store.js')).default;
globalThis.LonShaPlayerFacesStore = store;

const KEY = 'sk-' + 'abcdefghijklmnop1234';
const PW = 'password=' + 'hunter2';
const MAIL = 'alice' + '@' + 'example.com';
const PHONE = '138' + '12345678';
const CARD = '4111 1111 1111 1111';
const IDC = '110101' + '19900307551X';
const JWT = 'eyJhbGciOiJIUzI1NiJ9' + '.' + 'eyJzdWIiOiIxMjM0NTY3ODkwIn0' + '.' + 'abcdefghij';
const BEARER = 'Bearer ' + 'abcdefghijklmnopqrstuvwxyz';
const PEM = '-----BEGIN RSA PRIVATE KEY-----' + String.fromCharCode(10) + 'MIIabc' + String.fromCharCode(10) + '-----END RSA PRIVATE KEY-----';

const hasKind = (sc, kind) => sc.hits.some((h) => h.kind === kind);

/* ══════════════ A 内核面 ══════════════ */
test('v4214 A1. ★ 内核导出面齐全，且规则是闭集（九类）', () => {
    assert.equal(typeof K.VERSION, 'string');
    assert.equal(K.KIND, 'memory_safety');
    for (const f of ['scan', 'plan', 'redact', 'verify', 'stateLine', 'exportText']) {
        assert.equal(typeof K[f], 'function', '缺 ' + f);
    }
    assert.equal(K.RULES.length, 9, '规则数必须固定（实 ' + K.RULES.length + '）');
    const kinds = K.RULES.map((r) => r.kind).sort();
    assert.deepEqual(kinds, ['api-key', 'bank-card', 'bearer', 'email', 'id-card', 'jwt', 'password', 'phone', 'private-key']);
    for (const r of K.RULES) assert.ok(r.why && r.why.length > 10, r.kind + ' 必须自带理由');
});

test('v4214 A2. ★★ 纯函数：同一输入两次扫描逐字相同', () => {
    const a = K.scan('key ' + KEY + ' mail ' + MAIL);
    const b = K.scan('key ' + KEY + ' mail ' + MAIL);
    assert.equal(JSON.stringify(a), JSON.stringify(b));
});

/* ══════════════ B 九类识别 ══════════════ */
test('v4214 B1. ★★★ 私钥块：整块命中（不被拆成几段 API Key）', () => {
    const sc = K.scan(PEM);
    const hits = sc.hits.filter((h) => h.kind === 'private-key');
    assert.equal(hits.length, 1);
    assert.equal(hits[0].severity, 'high');
    assert.ok(hits[0].end - hits[0].start >= PEM.length);
});

test('v4214 B2. ★★★ API Key / JWT / Bearer 各自识别', () => {
    assert.ok(hasKind(K.scan('记下 ' + KEY), 'api-key'));
    assert.ok(hasKind(K.scan('jwt ' + JWT), 'jwt'));
    assert.ok(hasKind(K.scan('token=' + BEARER), 'bearer'));
});

test('v4214 B3. ★★ 密码赋值：中文与英文两种写法都认', () => {
    assert.ok(hasKind(K.scan(PW), 'password'));
    assert.ok(hasKind(K.scan('密码是 abc12345'), 'password'));
});

test('v4214 B4. ★★ 身份证 18 位（含 X）认得', () => {
    assert.ok(hasKind(K.scan('身份 ' + IDC), 'id-card'));
});

test('v4214 B5. ★★ 手机号与邮箱只算中号（不因「看着像秘密」就标高）', () => {
    const sc = K.scan('联系 ' + PHONE + ' / ' + MAIL);
    for (const h of sc.hits) assert.equal(h.severity, 'medium', h.kind);
    assert.ok(hasKind(K.scan(PHONE), 'phone'));
    assert.ok(hasKind(K.scan(MAIL), 'email'));
});

test('v4214 B6. ★★ 普通叙事一句也不误报（零命中 = clean）', () => {
    const sc = K.scan('今天在河边走了很久，风很凉，我记得那条长椅。');
    assert.equal(sc.face, 'clean');
    assert.equal(sc.total, 0);
    assert.equal(sc.high, 0);
});

test('v4214 B7. ★ 空文本：empty 不是 clean（不是「扫过且干净」）', () => {
    const sc = K.scan('');
    assert.equal(sc.face, 'empty');
    assert.equal(sc.total, 0);
});

/* ══════════════ C 不猜 ══════════════ */
test('v4214 C1. ★★★ 卡号靠 Luhn，通不过的 16 位数字不算卡号', () => {
    assert.ok(hasKind(K.scan('卡 ' + CARD), 'bank-card'));
    const sc = K.scan('订单号 1234 5678 9012 3456');
    assert.equal(hasKind(sc, 'bank-card'), false, 'Luhn 不过就不该算卡号');
});

test('v4214 C2. ★★★ Luhn 通过不等于银行卡：命中必须自报 luhnOnly', () => {
    const h = K.scan('卡 ' + CARD).hits.find((x) => x.kind === 'bank-card');
    assert.equal(h.luhnOnly, true);
    assert.ok(h.why.includes('Luhn'));
});

test('v4214 C3. ★★ Luhn 实现本身正确（边例）', () => {
    assert.equal(K.luhnOk('4111111111111111'), true);
    assert.equal(K.luhnOk('4111111111111112'), false);
    assert.equal(K.luhnOk('123'), false, '太短不算');
});

test('v4214 C4. ★★ 遮罩预览不泄漏原值（只给首尾各两位）', () => {
    const h = K.scan('key ' + KEY).hits[0];
    assert.equal(h.preview.includes(KEY), false);
    assert.equal(h.preview.startsWith('sk'), true);
    assert.equal(h.preview.endsWith('34'), true);
});

/* ══════════════ D 脱敏 ══════════════ */
test('v4214 D1. ★★★ mask 档：原值不再出现，且确定（两次同结果）', () => {
    const t = 'key ' + KEY + ' end';
    const sc = K.scan(t);
    const a = K.redact(t, sc.hits, 'mask');
    const b = K.redact(t, sc.hits, 'mask');
    assert.equal(a.text, b.text);
    assert.equal(a.text.includes(KEY), false);
    assert.equal(a.masked, 1);
});

test('v4214 D2. ★★★ drop 档：整段换成 [redacted:kind]', () => {
    const t = 'mail ' + MAIL + ' now';
    const sc = K.scan(t);
    const r = K.redact(t, sc.hits, 'drop');
    assert.equal(r.text.includes(MAIL), false);
    assert.ok(r.text.includes('[redacted:email]'));
});

test('v4214 D3. ★★★ 多处替换不串位（从后往前改，前面的下标不被搅）', () => {
    const t = 'A ' + KEY + ' B ' + MAIL + ' C';
    const sc = K.scan(t);
    assert.equal(sc.total, 2);
    const r = K.redact(t, sc.hits, 'mask');
    assert.equal(r.text.includes(KEY), false);
    assert.equal(r.text.includes(MAIL), false);
    assert.ok(r.text.startsWith('A '));
    assert.ok(r.text.endsWith(' C'));
});

test('v4214 D4. ★ 没有命中就原样返回（不造一种「改过了」的幻觉）', () => {
    const t = '一句干净的话';
    const r = K.redact(t, [], 'mask');
    assert.equal(r.text, t);
    assert.equal(r.masked, 0);
});

/* ══════════════ E 自证 ══════════════ */
test('v4214 E1. ★★★ 真脱敏后自证通过', () => {
    const t = 'mail ' + MAIL + ' phone ' + PHONE;
    const sc = K.scan(t);
    const r = K.redact(t, sc.hits, 'mask');
    const v = K.verify(t, r.text, sc.hits);
    assert.equal(v.ok, true, JSON.stringify(v.problems));
    assert.equal(v.reScan.high, 0);
});

test('v4214 E2. ★★★ 没脱干净就报 leak-left（判据不许信「我改了」）', () => {
    const t = 'mail ' + MAIL;
    const sc = K.scan(t);
    const v = K.verify(t, t, sc.hits);
    assert.equal(v.ok, false);
    assert.ok(v.problems.some((p) => p.code === 'leak-left'));
});

test('v4214 E3. ★★ 脱敏成空串不是脱敏，是删除', () => {
    const v = K.verify('x', '', []);
    assert.equal(v.ok, false);
    assert.ok(v.problems.some((p) => p.code === 'empty-after-redact'));
});

test('v4214 E4. ★★★ 拆成两半拼回去不行：再扫命中高号就报 not-idempotent', () => {
    /* 手工造一个「看起来改了但秘密还在」的结果：把 key 挪到末尾。 */
    const original = 'start ' + KEY;
    const sc = K.scan(original);
    const sneaky = 'start *** ' + KEY;
    const v = K.verify(original, sneaky, sc.hits);
    assert.equal(v.ok, false);
    assert.ok(v.problems.some((p) => p.code === 'leak-left' || p.code === 'not-idempotent'));
});

/* ══════════════ F 裁决 ══════════════ */
test('v4214 F1. ★★★ 三档：clean / redact / hold 各有其条', () => {
    const pl = K.plan([
        { id: 'a', text: '干净的一句' },
        { id: 'b', text: 'mail ' + MAIL },
        { id: 'c', text: 'key ' + KEY }
    ]);
    const by = {};
    for (const r of pl.rows) by[r.id] = r.verdict;
    assert.equal(by.a, 'clean');
    assert.equal(by.b, 'redact');
    assert.equal(by.c, 'hold');
    assert.equal(pl.counts.hold, 1);
    assert.equal(pl.counts.redact, 1);
    assert.equal(pl.counts.clean, 1);
});

test('v4214 F2. ★★★ 高号默认 hold，理由必须说清代价', () => {
    const pl = K.plan([{ id: 'c', text: 'key ' + KEY }]);
    assert.ok(pl.rows[0].why.includes('静默脱敏'));
});

test('v4214 F3. ★★ allowHigh 显式放行后转 redact（仍要求脱敏）', () => {
    const pl = K.plan([{ id: 'c', text: 'key ' + KEY }], { allowHigh: true });
    assert.equal(pl.rows[0].verdict, 'redact');
    assert.ok(pl.rows[0].why.includes('allowHigh'));
});

test('v4214 F4. ★★ content / summary / title 三种字段都当正文读', () => {
    const pl = K.plan([
        { id: 'x', content: 'key ' + KEY },
        { id: 'y', summary: 'mail ' + MAIL },
        { id: 'z', title: 'phone ' + PHONE }
    ]);
    assert.equal(pl.rows[0].verdict, 'hold');
    assert.equal(pl.rows[1].verdict, 'redact');
    assert.equal(pl.rows[2].verdict, 'redact');
});

/* ══════════════ G 回执不携带原值 ══════════════ */
test('v4214 G1. ★★★ 导出文本里没有任何原值（回执不是新泄漏面）', () => {
    const pl = K.plan([{ id: 'c', text: 'key ' + KEY }, { id: 'b', text: 'mail ' + MAIL }]);
    const txt = K.exportText({ plan: pl, receipt: { masked: 1, held: 1, verified: true } });
    assert.equal(txt.includes(KEY), false);
    assert.equal(txt.includes(MAIL), false);
    assert.ok(txt.includes('api-key'));
});

test('v4214 G2. ★★ 导出确定性：两次相同，且不带时间戳', () => {
    const pl = K.plan([{ id: 'c', text: 'key ' + KEY }]);
    const a = K.exportText({ plan: pl, receipt: null });
    const b = K.exportText({ plan: pl, receipt: null });
    assert.equal(a, b);
    assert.equal(/20[0-9]{2}-[0-9]{2}-[0-9]{2}T/.test(a), false);
});

test('v4214 G3. ★★ 状态行不谎报：没回执就说「只是预演」', () => {
    const pl = K.plan([{ id: 'c', text: 'key ' + KEY }]);
    const line = K.stateLine({ plan: pl, receipt: null });
    assert.ok(line.includes('预演'));
    assert.equal(/已写回/.test(line), false);
});

test('v4214 G4. ★★ 记录数为 0 时说「不是全部干净」', () => {
    const line = K.stateLine({ plan: { rows: [], counts: {} }, receipt: null });
    assert.ok(line.includes('不是'));
});

/* ══════════════ H 页面动作 ══════════════ */
test('v4214 H1. ★ 没内核：absent', () => {
    const prev = globalThis.LonShaMemorySafetyGate;
    try {
        delete globalThis.LonShaMemorySafetyGate;
        const v = P.buildView({ records: [{ id: 'a', text: 'x' }] });
        assert.equal(v.face, 'absent');
        assert.ok(v.text.includes('算不出来'));
    } finally { globalThis.LonShaMemorySafetyGate = prev; }
});

test('v4214 H2. ★★★ 没给记录：no-records 专态（不是「一条都没命中」）', () => {
    const v = P.buildView({});
    assert.equal(v.face, 'no-records');
    const page = P.PAGES.Q53.read({ kit: kit });
    assert.equal(page.face, 'ok');
});

test('v4214 H3. ★★ 有记录：六块节全在', () => {
    const page = P.PAGES.Q53.read({ kit: kit, records: [{ id: 'a', text: 'key ' + KEY }] });
    const titles = page.sections.map((s) => s.title);
    for (const t of ['泄漏面', '逐条裁决', '脱敏预览', '自证', '回执']) assert.ok(titles.includes(t), '缺节 ' + t);
});

test('v4214 H4. ★★★ 预览不带原值（页面上能看到的就已经遮好了）', async () => {
    const r = await P.PAGES.Q53.run({}, 'preview', { records: [{ id: 'a', text: 'mail ' + MAIL }], style: 'mask' });
    assert.equal(r.ok, true);
    assert.equal(r.text.includes(MAIL), false);
    assert.equal(r.masked, 1);
});

test('v4214 H5. ★★★ apply-safe：高号被拦住，中号写回，且拦住的原因点名', async () => {
    let applied = null;
    const r = await P.PAGES.Q53.run({}, 'apply', {
        records: [{ id: 'k', text: 'key ' + KEY }, { id: 'm', text: 'mail ' + MAIL }],
        applyRecords: (x) => { applied = x; }
    });
    assert.equal(r.reason, 'applied');
    assert.equal(r.masked, 1);
    assert.equal(r.held, 1);
    assert.deepEqual(applied.map((x) => x.id), ['m']);
    assert.equal(applied[0].text.includes(MAIL), false);
    assert.equal(applied[0].safetyMasked, 1);
});

test('v4214 H6. ★★★ 全部被拦住时 ok=false 且不调写回', async () => {
    let called = false;
    const r = await P.PAGES.Q53.run({}, 'apply', {
        records: [{ id: 'k', text: 'key ' + KEY }],
        applyRecords: () => { called = true; }
    });
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'held-high');
    assert.equal(called, false, '被拦住时一步数据都不许碰');
});

test('v4214 H7. ★★ 签字后高号也脱敏写回', async () => {
    let applied = null;
    const r = await P.PAGES.Q53.run({}, 'apply', {
        records: [{ id: 'k', text: 'key ' + KEY }],
        applyRecords: (x) => { applied = x; },
        allowHigh: true
    });
    assert.equal(r.ok, true);
    assert.equal(applied[0].text.includes(KEY), false);
});

test('v4214 H8. ★★ 没有写回端口：apply-absent（不假成功）', async () => {
    const r = await P.PAGES.Q53.run({}, 'apply', { records: [{ id: 'm', text: 'mail ' + MAIL }] });
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'apply-absent');
});

test('v4214 H9. ★★ 落盘：store 写好读得到回执；无 store 时如实报 store-absent', async () => {
    const plugin = { id: 'p1', getCurrentChatId: () => 'c1', collectExport: () => ({}), storage: { save: () => true } };
    const w = await P.PAGES.Q53.run(plugin, 'save-receipt', { records: [{ id: 'm', text: 'mail ' + MAIL }] });
    assert.equal(w.persisted, true);
    const back = store.read(plugin, 'Q53');
    assert.ok(back && back.receipt && typeof back.receipt.text === 'string');
});

test('v4214 H10. ★ 未知动作拒', async () => {
    const r = await P.PAGES.Q53.run({}, 'nope', {});
    assert.equal(r.reason, 'unknown-action');
});

test('v4214 H11. ★★★ 页面源码不造当前时间、不含 emoji', () => {
    for (const f of ['memory-safety-gate.js', 'memory-safety-page.js']) {
        const s = read(f);
        assert.equal(s.includes('Date.now'), false, f + ' 含 Date.now');
        const emoji = new RegExp('[\u{1F300}-\u{1FAFF}]', 'u');
        assert.equal(emoji.test(s), false, f + ' 含 emoji');
    }
});

/* ══════════════ I 真仓证据与登记 ══════════════ */
test('v4214 I1. ★★★ 宿主里的 sanitize 是 JSON 清洗，不是敏感信息脱敏', () => {
    const s = read('index.js');
    assert.ok(s.includes('sanitizeJson'), 'sanitizeJson 应在场');
    assert.equal(s.includes('maskSecret'), false);
    assert.equal(/\bredact[A-Za-z]*\s*\(/.test(s), false, '宿主里不该已经有 redact 实现');
});

test('v4214 I2. ★★ manifest 与注册表已登记', () => {
    const m = JSON.parse(read('manifest.json'));
    assert.ok(m.extra_js.includes('memory-safety-gate.js'));
    assert.ok(m.extra_js.includes('memory-safety-page.js'));
    const reg = read('player-page-registry.js');
    assert.ok(reg.includes('memory-safety-page.js'));
});

test('v4214 I3. ★ 两个文件在盘上且有严格模式 UMD 尾巴', () => {
    for (const f of ['memory-safety-gate.js', 'memory-safety-page.js']) {
        assert.equal(exists(f), true, f);
        const s = read(f);
        assert.ok(s.includes("'use strict'"), f + ' 缺严格模式');
        assert.ok(s.trim().endsWith('}));'), f + ' 缺 UMD 尾');
    }
});
