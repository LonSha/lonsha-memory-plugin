/* P2-6「条件保存复用」：复用前必须看得出「这条和当前条件是什么关系」。
 *
 * 修前的事实：
 *   保存列表每条只印一行 specLine（label 也是 specLine 截 40 自动生成的），
 *   两条标签相近的条件肉眼分不出；点「回放」究竟等于「什么都没变」还是
 *   「把当前条件整体换掉」，界面上同形。另：保存时挤出最旧一条（dropped）
 *   完全静默 —— 用户以为多存了一条，其实旧的没了。
 * 本档钉四件事：逐条 isCurrent / diffKeys 可复算 · 渲染可辨 · 挤出要报 · 全程只读。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const read = (name) => fs.readFileSync(path.join(ROOT, name), 'utf8');
const require_ = createRequire(import.meta.url);
const CENTER = read('memory-center.js');
const UI = read('settings-ui.js');
const C = require_(path.join(ROOT, 'memory-center.js'));
const Q = require_(path.join(ROOT, 'evidence-query.js'));
const W = require_(path.join(ROOT, 'evidence-workbench.js'));
const FL = require_(path.join(ROOT, 'fact-lifecycle.js'));
const FV = require_(path.join(ROOT, 'fact-version.js'));
const FS = require_(path.join(ROOT, 'fact-state.js'));

const APIS = {};
for (const s of W.LEDGERS) APIS[s.id] = {};
const HOST = {
    worldProg: {
        commitmentLedger: { items: [{ id: 'cm1', actor: '苏晴', counterpart: '林一', content: '住=老城', status: 'open', floor: 3, updatedFloor: 4, revision: 2 }] },
        seedLedger: { items: [{ id: 's1', hook: '零楼伏笔', source: 'seedLedger', status: 'open', floor: 0, updatedFloor: 0, revision: 1 }] },
        parallelLedger: { items: [] }, secretLedger: { items: [] }, recallEcho: null, echoLedger: null
    },
    _factVersionState: { facts: [] }, _eventThreadState: { events: [] }, _repairState: { repairs: [] }
};
const depsOf = (over) => Object.assign({
    query: Q.query, normalizeSpec: Q.normalizeSpec, upsertSaved: Q.upsertSaved,
    removeSaved: Q.removeSaved, replaySaved: Q.replaySaved, FILTERS: Q.FILTERS, LEDGERS: W.LEDGERS,
    FACT_LIFECYCLE: { RULES: FL.RULES, ACTION_SPEC: FL.ACTION_SPEC, DISPOSITIONS: FL.DISPOSITIONS },
    FACT_STATE: FS, versionsOf: FV.versionsOf, factState: () => HOST._factVersionState
}, over || {});
const blank = () => C.blankState();

function faceOf(stateOver, saved) {
    const st = Object.assign(blank(), stateOver || {});
    const base = C.dispatch(depsOf(), st, { host: HOST, apis: APIS });
    return Object.assign({}, base, { saved: saved || [] });
}
function specOf(stateOver) {
    return C.buildSpec(Object.assign(blank(), stateOver || {}));
}

test('P2-6 A1: 空保存列表 —— 「确实没有」具名，不是空着', () => {
    const f = C.savedFace(faceOf({ actor: '苏晴' }, []));
    assert.equal(f.kind, 'memory-center-saved');
    assert.equal(f.count, 0);
    assert.deepEqual(f.items, []);
    assert.equal(f.note, '尚无保存的查询条件');
    assert.equal(f.writesNothing, true);
});

test('P2-6 A2: 与当前条件相同的那条被标成 isCurrent（回放它等于没变）', () => {
    const spec = specOf({ actor: '苏晴' });
    const f = C.savedFace(faceOf({ actor: '苏晴' }, [{ label: '看苏晴', replayKey: 'k1', spec: spec, at: 1700000000000 }]));
    assert.equal(f.count, 1);
    assert.equal(f.items[0].isCurrent, true, '逐键相同 = 当前生效中');
    assert.equal(JSON.stringify(f.items[0].diffKeys), '[]');
    assert.equal(f.sameCount, 1);
    assert.ok(/完全相同/.test(f.note));
    assert.equal(f.items[0].at, 1700000000000, '保存时刻要带出来（同名条目靠它分辨）');
});

test('P2-6 A3: 差一个键就如实点名（不是含糊说「不一致」）', () => {
    const spec = Object.assign({}, specOf({ actor: '苏晴' }), { actor: '林一' });
    const f = C.savedFace(faceOf({ actor: '苏晴' }, [{ label: '看林一', replayKey: 'k2', spec: spec, at: 1 }]));
    assert.equal(f.items[0].isCurrent, false);
    assert.deepEqual(f.items[0].diffKeys, ['actor'], '差异键名必须逐字点名');
    assert.equal(f.sameCount, 0);
    assert.ok(/没有一条与当前条件相同/.test(f.note));
});

test('P2-6 A4: 差多个键时全列出来（不漏键、不重复）', () => {
    const spec = Object.assign({}, specOf({ actor: '苏晴' }), { actor: '林一', status: 'done' });
    const f = C.savedFace(faceOf({ actor: '苏晴' }, [{ label: '两处不同', replayKey: 'k3', spec: spec, at: 2 }]));
    assert.equal(f.items[0].diffKeys.length, f.items[0].diffKeys.filter((k, i, a) => a.indexOf(k) === i).length, '不许重复');
    assert.ok(f.items[0].diffKeys.indexOf('actor') >= 0);
    assert.ok(f.items[0].diffKeys.indexOf('status') >= 0);
});

test('P2-6 A5: 渲染可辨 —— 当前生效中 / 与当前差 N 项 / 保存时刻，且动作入口仍在', () => {
    const same = specOf({ actor: '苏晴' });
    const diff = Object.assign({}, same, { actor: '林一' });
    const face = faceOf({ actor: '苏晴' }, [
        { label: '同条件', replayKey: 'kA', spec: same, at: 1700000000000 },
        { label: '异条件', replayKey: 'kB', spec: diff, at: 1700000000000 }
    ]);
    const html = C.savedHtml(face);
    assert.ok(/data-saved="kA" data-saved-current="true"/.test(html), '相同条件要标 true');
    assert.ok(/data-saved="kB" data-saved-current="false"/.test(html), '不同条件要标 false');
    assert.ok(html.indexOf('当前生效中') >= 0);
    assert.ok(/与当前差 1 项：actor/.test(html), '差异键名要进渲染');
    assert.ok(html.indexOf('保存于') >= 0);
    assert.ok(html.indexOf('data-action="saved.replay"') >= 0, '回放入口不得丢失');
    assert.ok(html.indexOf('data-action="saved.remove"') >= 0, '删除入口不得丢失');
});

test('P2-6 A6: 折面只读（不改 saved 数组与 state）', () => {
    const spec = specOf({ actor: '苏晴' });
    const saved = [{ label: 'x', replayKey: 'kx', spec: spec, at: 1 }];
    const face = faceOf({ actor: '苏晴' }, saved);
    const beforeLen = saved.length;
    const beforeSpec = JSON.stringify(saved[0].spec);
    C.savedFace(face);
    assert.equal(saved.length, beforeLen);
    assert.equal(JSON.stringify(saved[0].spec), beforeSpec, 'savedFace 不得改写保存的 spec');
    assert.equal(face.state.actor, '苏晴', '不得改当前条件');
});

test('P2-6 A7: 保存回显里「挤出最旧 N 条」在场（dropped 不许静默）', () => {
    assert.ok(/挤出最旧/.test(UI), '面板必须回显 dropped（修前只报 replaced，挤掉的旧条目静默消失）');
    assert.ok(/r\.dropped \?/.test(UI), 'dropped 必须来自宿主真读数，不是面板自己算');
    assert.ok(/覆盖同条件/.test(UI), '既有 replaced 回显仍须在');
});

test('P2-6 B1: 负控制 —— 把差异计算抹成恒空，A3 判据必须翻红', () => {
    const broken = CENTER.replace('if (JSON.stringify(va) !== JSON.stringify(vb)) diffKeys.push(k);', 'void va; void vb;');
    assert.notEqual(broken, CENTER, '破坏必须命中差异计算');
    const ctx = { console, globalThis: {}, window: undefined, module: { exports: {} }, Math, Date, JSON, Number, String, Object, Array, Set, Map, Float32Array, fetch: async () => ({ ok: true }) };
    new vm.Script(broken, { filename: 'memory-center.broken-saved.js' }).runInNewContext(ctx);
    const B = ctx.module.exports;
    const spec = Object.assign({}, specOf({ actor: '苏晴' }), { actor: '林一' });
    const f = B.savedFace(faceOf({ actor: '苏晴' }, [{ label: '看林一', replayKey: 'k2', spec: spec, at: 1 }]));
    assert.equal(f.items[0].isCurrent, true, '破坏后：不同条件也被判成「当前生效中」');
    assert.equal(JSON.stringify(f.items[0].diffKeys), '[]');
});

test('P2-6 B2: 负控制 —— 把 isCurrent 写死 true，A3/A5 判据必须翻红', () => {
    const broken = CENTER.replace('isCurrent: diffKeys.length === 0,', 'isCurrent: true,');
    assert.notEqual(broken, CENTER, '破坏必须命中 isCurrent');
    const ctx = { console, globalThis: {}, window: undefined, module: { exports: {} }, Math, Date, JSON, Number, String, Object, Array, Set, Map, Float32Array, fetch: async () => ({ ok: true }) };
    new vm.Script(broken, { filename: 'memory-center.broken-saved2.js' }).runInNewContext(ctx);
    const B = ctx.module.exports;
    const spec = Object.assign({}, specOf({ actor: '苏晴' }), { actor: '林一' });
    const face = faceOf({ actor: '苏晴' }, [{ label: '看林一', replayKey: 'k2', spec: spec, at: 1 }]);
    assert.equal(B.savedFace(face).items[0].isCurrent, true);
    assert.ok(B.savedHtml(face).indexOf('data-saved-current="true"') >= 0, '破坏后：不同条件也显示「当前生效中」');
});

test('P2-6 B3: 负控制 —— 抹掉 dropped 回显，A7 判据必须翻红', () => {
    const broken = UI.replace(/（挤出最旧 ' \+ r\.dropped \+ ' 条）/, '');
    assert.notEqual(broken, UI, '破坏必须命中 dropped 回显');
    assert.equal(/挤出最旧/.test(broken), false, 'A7 判据在破坏源上必须报出缺失');
});