/* ============================================================
 * tests/secret_scope_realhost.test.mjs —— 秘密账本「逐人边界」真机读数接门
 * ------------------------------------------------------------
 * 【立项依据】
 *   `tests/audit/secret_scope_realhost_readings.json` 由 `_secret_scope_realhost_probe.mjs` 落盘。
 *   若没有本文件，这份读数就是「探针跑完、然后没下文」—— 本仓已经栽过（realhost_readings.json
 *   在 v3.474.0 之前没有任何门在读）。故探针与门同一版落地。
 *
 * 【这份读数证的是什么（与沙箱单测分工）】
 *   沙箱单测证 `filterForViewer` 自洽；本读数证**页面里的 `worldProg.toInjection` 真跑起来后**，
 *   同一条秘密换发言者 / 换能力，实际进模型载荷的文本会变。这正是 v3.196 泄漏现场的反面。
 *
 * 【为什么必须同时看负控制】
 *   只断言「真形态通过」可能是判据读错了地方。探针在同一页面把读侧退回 v3.196 的
 *   「无条件 render」再量一遍，本文件要求那一遍**必须全员说漏**。若两遍读数同形，
 *   说明判据不区分行为 —— 直接判红。
 *
 * 判据清单：
 *   A1 schema/verdict/blocks 齐全，且与现行 index.js VERSION 一致（抬版必重跑探针）
 *   A2 真形态：知情且能力足够 = 看得到；能力不足/非知情者/无发言者 = 看不到
 *   A3 真形态：同场换发言者，注入文本必须不同
 *   A4 负控制：泄漏形态必须与真形态**相反**（否则判据无效）
 *   A5 接线：宿主服务的 index.js 里那次调用确实传了 (cast, turnSpeaker, speakerAbility)
 *   A6 落盘者唯一：这份读数只许由 _secret_scope_realhost_probe.mjs 写
 * ============================================================ */
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const READINGS = path.join(ROOT, 'tests', 'audit', 'secret_scope_realhost_readings.json');
const ok = (m) => console.log('  [ok] ' + m);

function loadDoc() {
    const raw = fs.readFileSync(READINGS, 'utf8');
    return JSON.parse(raw);
}
const pick = (doc, block, key) => {
    const hit = doc.readings.filter((r) => r.block === block && r.key === key);
    assert.equal(hit.length, 1, block + '.' + key + ' 应恰有一条读数，实为 ' + hit.length);
    return hit[0].value;
};

test('A1 读数形状与版本：schema 对、verdict=success、版本与 index.js 一致', () => {
    const doc = loadDoc();
    assert.equal(doc.schema, 'secret-scope-realhost@1', '读数 schema 不是本判据能读的那一版');
    assert.equal(doc.verdict, 'success',
        '真形态没有全成立（verdict=' + doc.verdict + '）。这份读数只许在五面全过时写成 success，'
        + '跑不动时探针写的是 environment-unavailable，别把它当通过：' + JSON.stringify(doc.reason || ''));
    const live = /VERSION\s*=\s*'([\d.]+)'/.exec(fs.readFileSync(path.join(ROOT, 'index.js'), 'utf8'));
    assert.ok(live, 'index.js 里找不到 VERSION 字面量（判据自身前提失效）');
    assert.equal(doc.version, live[1],
        '读数版本 ' + doc.version + ' 与现行 ' + live[1] + ' 不一致 —— 抬版后必须重跑 '
        + 'node tests/audit/_secret_scope_realhost_probe.mjs（否则读数描述的是上一版的世界）');
    for (const b of ['mount', 'scope', 'wiring', 'negative']) {
        assert.equal(doc.blocks && doc.blocks[b], true, '面 ' + b + ' 未成立');
    }
    ok('读数 ' + doc.readings.length + ' 条 / verdict=success / 版本 ' + doc.version + ' 与 index.js 一致');
});

test('A2 真形态：只有「在册知情 + 能力足够」才拿得到原文，其余三档一律说不到', () => {
    const doc = loadDoc();
    const cases = {
        knowerWithAbility: true,
        knowerNoAbility: false,
        listedNotKnower: false,
        noViewer: false,
    };
    for (const [key, expectLeak] of Object.entries(cases)) {
        const v = pick(doc, 'scope', key);
        assert.equal(v.leaked, expectLeak,
            key + ' 的 leaked 应为 ' + expectLeak + '（实为 ' + v.leaked + '）—— '
            + (expectLeak ? '知情者拿不到原文说明过滤把该给的人也挡了' : '不该给的人拿到了原文就是泄漏'));
    }
    ok('知情 1 档可见 / 能力不足·非知情·无发言者 3 档遮挡');
});

test('A3 真形态：同场换发言者，注入文本必须真的不同', () => {
    const doc = loadDoc();
    const v = pick(doc, 'scope', 'swapSpeaker');
    assert.equal(v.differs, true, '同场换人后注入文本一字未变 —— 说明账本取的仍是固定那一个角色，不是本轮发言者');
    assert.equal(v.knower, true, '知情者发言人应当看到原文');
    assert.equal(v.notKnower, false, '非知情者发言人不应看到原文');
    ok('阿绣看到、沈砚看不到，两次文本不同');
});

test('A4 负控制：把读侧退回 v3.196 无条件 render => 必须全员说漏（否则判据是摆设）', () => {
    const doc = loadDoc();
    const real = ['knowerWithAbility', 'knowerNoAbility', 'listedNotKnower', 'noViewer'];
    for (const key of real) {
        const v = pick(doc, 'negative', key);
        assert.equal(v.leaked, true,
            '负控制下 ' + key + ' 竟然没泄漏 —— 说明 A2 的判据没有真正区分行为（判据失效，不是产品变好了）');
    }
    const sw = pick(doc, 'negative', 'swapSpeaker');
    assert.equal(sw.differs, false, '负控制下换发言者仍应一模一样（正是 v3.196 的那种「与在场名单无关」）');
    assert.equal(sw.notKnower, true, '负控制下非知情者也应拿到原文');
    ok('负控制复现 v3.196 泄漏现场：4/4 全员说漏、换人无差别');
});

test('A5 接线：宿主服务的 index.js 里，toInjection 真收到本轮发言者与能力', () => {
    const doc = loadDoc();
    const served = pick(doc, 'wiring', 'servedBytes');
    assert.ok(Number(served) > 0, '宿主服务的 index.js 字节数为 0 —— 接线读数没取到，别当成通过');
    assert.equal(pick(doc, 'wiring', 'passesSpeakerAndAbility'), true,
        'index.js 里 toInjection 的实参不是 (cast, turnSpeaker, speakerAbility)');
    assert.equal(pick(doc, 'wiring', 'speakerFromTurn'), true, 'turnSpeaker 不是取本轮发言角色');
    assert.equal(pick(doc, 'wiring', 'abilityFromDossier'), true,
        'speakerAbility 不是取自深度档案该角色的 ability 列（能力判断会恒为空）');
    ok('实参接线成立（' + served + ' 字节的服务副本）');
});

test('A6 落盘者唯一：这份读数只由 _secret_scope_realhost_probe.mjs 写', () => {
    const strip = (src) => src
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/(^|[^:])\/\/[^\n]*/g, '$1');
    const writers = [];
    let scanned = 0;
    const walk = (dir) => {
        for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
            if (ent.name === 'node_modules' || ent.name === '.git') continue;
            const p = path.join(dir, ent.name);
            if (ent.isDirectory()) { if (!/^\.|^docs$/.test(ent.name)) walk(p); continue; }
            if (!/\.(mjs|js|cjs)$/.test(ent.name)) continue;
            scanned += 1;
            const src = strip(fs.readFileSync(p, 'utf8'));
            const binders = [];
            const reBind = /(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*[^;\n]*secret_scope_realhost_readings\.json/g;
            let m;
            while ((m = reBind.exec(src))) binders.push(m[1]);
            let writes = /writeFileSync\([^)]*secret_scope_realhost_readings\.json/.test(src);
            for (const b of binders) {
                if (new RegExp('writeFileSync\\(\\s*' + b.replace(/\$/g, '\\$') + '\\b').test(src)) writes = true;
            }
            if (writes) writers.push(path.relative(ROOT, p));
        }
    };
    walk(ROOT);
    /* 排除本文件：它把「谁写」的判定写在源码里，不排除会把元信息判成落盘。 */
    const filtered = writers.filter((w) => !/secret_scope_realhost\.test/.test(w));
    assert.ok(filtered.includes('tests/audit/_secret_scope_realhost_probe.mjs'),
        '扫描器没看见真落盘者 —— 空清单不许当绿（扫了 ' + scanned + ' 个脚本，命中 ' + writers.join(', ') + '）');
    assert.deepEqual(filtered, ['tests/audit/_secret_scope_realhost_probe.mjs'],
        '读数落盘者必须唯一（否则账本有两个真源，判据会被绕过）：' + writers.join(', '));
    ok('落盘者唯一（扫 ' + scanned + ' 个脚本）');
});