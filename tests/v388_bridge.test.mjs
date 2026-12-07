// [v3.88] 公开只读快照桥专项测试
import { readFileSync } from 'fs';
import assert from 'assert';
import { fileURLToPath } from 'node:url';
/* [v3.421.0] 宿主面合并读：index.js 的方法已大批外提到 engine-*.js / memory-core.js，
 *   入口只剩一行委派。只读入口的测试因此两重受害 ——
 *   ① 方法体根本不在入口里（断言找不到）；
 *   ② 抠出来的片段没有闭包作用域（_moduleLib / errLog …）→ ReferenceError。
 *   改读 hostSurface 的合并面（v3160/v3161/v3163 同一机制）。变量名与下游断言一字不改。
 *   顺序：入口在前、模块在后 —— 版本常量这类「以入口为准」的断言必须先命中入口；
 *   而入口里的单行委派体一律先剥掉，否则抽取助手取首次命中会抠到委派（只剩一句委托）。 */
import { hostSurface as __hostSurfaceRaw } from './_audit_lib.mjs';
import __hostPath from 'node:path';
import { fileURLToPath as __hostFu } from 'node:url';
/* [O17] settings-ui.js 已拆成 3 个页文件；源码定位改用「页文件 + 骨架」拼接源，面板源码逐字同源，计数语义不变。 */
function __lsUI(__rf) { return ['settings-page-overview.js', 'settings-page-memory.js', 'settings-page-settings.js', 'settings-ui.js'].map(__rf).join('\n'); }

/* 写成函数声明而不是 const 箭头：读取语句常落在文件前几行，而 import 段可能在它下面。
 *   声明提升是唯一与语句顺序无关的写法（const 会撞 TDZ，实测 4 档因此新红）。 */
function __hostSurface() {
    const __root = __hostFu(new URL('..', import.meta.url));
    const __face = __hostSurfaceRaw(__root, {
        fs: { readFileSync: readFileSync, existsSync: () => true },
        path: __hostPath,
    });
    /* 单行委派形如 `foo(a) { const M = _moduleLib(...); return M ? ... ; }` —— 从正文里**移走**。
     *   两行以上的委派很少，且那种形态抽取助手本来就抠不全，留给模块面兜。
     *   [v3.421.0] 但**不能丢弃**：一批「宿主出口各恰一处」的判据问的就是这些委派桩本身
     *   （`foo(...args) {` 只存在于入口的委派行里，模块面是 `function foo(engine, ...)`）。
     *   故剥下来的行收集到扫描面**最末**：抽取助手仍先命中模块面的真实现（委派在尾部），
     *   而字符串在场判据照旧命中。丢弃会让那批判据整片假红。 */
    const __deleg = [];
    const __squeeze = (raw) => raw.split(String.fromCharCode(10))
        .filter((ln) => {
            const __isDeleg = /^[ \t]*[_a-zA-Z$][\w$]*[ \t]*\(.*\)[ \t]*\{.*_moduleLib\(.*\}[ \t]*$/.test(ln);
            if (__isDeleg) __deleg.push(ln);
            return !__isDeleg;
        })
        .join(String.fromCharCode(10));
    return __face.files.map((f) => __squeeze(f.raw)).join(String.fromCharCode(10))
        + String.fromCharCode(10) + '// ==== 剥下的单行委派（入口原文，供「出口在场」判据） ====' + String.fromCharCode(10)
        + __deleg.join(String.fromCharCode(10));
}

/* [v3.204.0] 路径去绝对化：原「本机绝对路径」字面量只在开发机上成立，
 *   任何其他 checkout 位置都必红。「仓库根」按本文件位置推导（tests/ 的上一级）。 */
const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));

const src = __hostSurface() + String.fromCharCode(10) + readFileSync(new URL('../memory-config.js', import.meta.url), 'utf8');
const sui = __lsUI(f => readFileSync(`${REPO_ROOT}/${f}`, 'utf8'));
const man = JSON.parse(readFileSync(`${REPO_ROOT}/manifest.json`, 'utf8'));

// ---------- 静态接线检查 ----------
assert.ok(src.includes('buildBridgeSnapshot()'), '快照构建方法在位');
assert.ok(src.includes('window.lonsha_memory_bridge_v1'), 'bridge 全局挂载在位');
assert.ok(src.includes("bridgeEnabled: true,        // [v3.88] 公开只读快照桥"), 'config 默认值在位');
assert.ok(src.includes("window.lonsha_memory_bridge_v1?.refresh?.()"), '生成管线刷新在位');
assert.ok(sui.includes("ck('bridgeEnabled', '公开快照桥'"), '设置开关在位');
// [v3.92] 原为硬编码 '3.91.0'（失败信息仍写 3.90.0，已过期两轮）。
// 改为校验真实不变量：两处版本源一致，避免每次发布都要改测试。
const __verIdx = (src.match(/const VERSION = '([^']+)'/) || [])[1];
assert.ok(__verIdx, 'index.js 未找到 VERSION 常量');
assert.strictEqual(man.version, __verIdx, `manifest(${man.version}) 与 index.js VERSION(${__verIdx}) 漂移`);
console.log('✓ 静态接线检查通过');

// ---------- 提取 buildBridgeSnapshot 方法（花括号计数） ----------
function extractMethod(source, name) {
  const marker = name + '() {';
  const start = source.indexOf(marker);
  assert.ok(start > 0, `找到方法 ${name}`);
  const bodyStart = source.indexOf('{', start);
  let depth = 0, end = -1;
  for (let i = bodyStart; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}') { depth--; if (depth === 0) { end = i; break; } }
  }
  return source.slice(start, end + 1);
}

const methodSrc = extractMethod(src, 'buildBridgeSnapshot');

// 依赖注入：VERSION / errLog / window
const makeEngine = () => {
  const proto = new Function('VERSION', 'errLog', 'window', `return ({ ${methodSrc} });`)(
    '3.88.0-test',
    () => {},
    { SillyTavern: { getContext: () => ({ chat: [{}, {}] }) } }  // 2 楼 → floor=1
  );
  const state = {
    protagonist: { identity: '侦探', outfit: '风衣' },
    lifeDetails: [{ text: '不吃香菜', tier: 'active' }, { text: '旧档案', tier: 'archive' }],
    characters: { 珞珈: { fields: {} } },
    money: { money: { 主角: 500 } },
    outline: { stage: { title: '初章' } },
    world: { promises: [] },
    clock: { day: 7 },
    audit: [
      { empty: false, totalHits: 3, floorHits: { 3: 2, 9: 1 }, queryText: '旧事', ts: 111 },
      { empty: true,  totalHits: 0, floorHits: {},              queryText: '无关', ts: 222 }
    ]
  };
  const engine = {
    status: { getProtagonist: () => state.protagonist, lifeDetails: state.lifeDetails, characters: state.characters },
    moneyLedger: { export: () => state.money },
    outline: { export: () => state.outline },
    worldProg: { export: () => state.world },
    clock: { export: () => state.clock },
    // [v3.151] 召回自检摘要依赖（快照新增 recallAudit 字段的宿主方法）
    _recallAudit: state.audit,
    _summarizeRecallAudit: function () {
      const ra = Array.isArray(this._recallAudit) ? this._recallAudit : [];
      if (!ra.length) return { rounds: 0, emptyRounds: 0, avgHits: 0, hotFloors: [], lastQuery: '', lastTs: 0 };
      const hot = new Map();
      let empty = 0, hits = 0;
      for (const r of ra) {
        if (!r) continue;
        if (r.empty) empty++;
        hits += Number(r.totalHits) || 0;
        for (const k of Object.keys(r.floorHits || {})) {
          const f = Number(k);
          if (!Number.isFinite(f) || f < 0) continue;
          hot.set(f, (hot.get(f) || 0) + (Number(r.floorHits[k]) || 0));
        }
      }
      const last = ra[ra.length - 1] || {};
      return {
        rounds: ra.length, emptyRounds: empty, avgHits: Number((hits / ra.length).toFixed(2)),
        hotFloors: [...hot.entries()].map(([floor, count]) => ({ floor, count })).sort((a, b) => b.count - a.count).slice(0, 10),
        lastQuery: String(last.queryText || '').slice(0, 80), lastTs: Number(last.ts) || 0
      };
    }
  };
  return { engine, state, proto };
};

// 测试 1: 快照字段齐全 + floor 计算
{
  const { engine, proto } = makeEngine();
  const snap = proto.buildBridgeSnapshot.call(engine);
  assert.strictEqual(snap.version, 1);
  assert.strictEqual(snap.bridge, 'lonsha_memory_bridge_v1');
  assert.strictEqual(snap.pluginVersion, '3.88.0-test');
  assert.strictEqual(snap.floor, 1);
  assert.deepStrictEqual(snap.protagonist, { identity: '侦探', outfit: '风衣' });
  assert.deepStrictEqual(snap.moneyLedger, { money: { 主角: 500 } });
  assert.deepStrictEqual(snap.outline, { stage: { title: '初章' } });
  assert.deepStrictEqual(snap.worldProg, { promises: [] });
  assert.deepStrictEqual(snap.clock, { day: 7 });
  assert.ok(Array.isArray(snap.lifeDetails) && snap.lifeDetails.length === 1, 'archive 生活细节已过滤');
  // [v3.151] 召回自检摘要随快照外供（织光机数据源）
  assert.strictEqual(snap.recallAudit.rounds, 2, '召回自检摘要轮数');
  assert.strictEqual(snap.recallAudit.emptyRounds, 1, '空结果轮数');
  assert.deepStrictEqual(snap.recallAudit.hotFloors, [{ floor: 3, count: 2 }, { floor: 9, count: 1 }], '热点楼层');
  console.log('✓ 快照字段齐全 + floor 计算 + archive 过滤');
}

// 测试 2: 深拷贝只读性——外部改动不回灌引擎
{
  const { engine, state, proto } = makeEngine();
  const snap = proto.buildBridgeSnapshot.call(engine);
  snap.protagonist.identity = '被篡改';
  snap.characters.新角色 = '注入';
  snap.moneyLedger.money.主角 = 999999;
  snap.recallAudit.hotFloors.push({ floor: 99, count: 99 });
  assert.strictEqual(state.protagonist.identity, '侦探', '主角档案未被回灌');
  assert.ok(!('新角色' in state.characters), 'NPC 状态未被回灌');
  assert.strictEqual(state.money.money.主角, 500, '钱财账本未被回灌');
  assert.strictEqual(state.audit.length, 2, '召回自检账本未被回灌（快照深拷贝）');
  console.log('✓ 深拷贝只读性验证通过');
}

// 测试 3: 容灾——子系统缺失时降级不炸
// [v3.174 契约变更，显式留痕] 此前快照对每个字段做 `|| {}` / `|| null` 兜底，于是
//   「引擎没有这项」与「有这项、值是空」在快照里同形（读者无法归因，present 恒为 true）。
//   v3.174 起改为**如实报在场**：源里没有的字段在快照里缺席（undefined），
//   「有这项、值是空」本体仍是 null/{}；两者由 snapshot.meta.fieldTypes 的 present/kind 分辨。
//   容灾要求不变——某字段缺失只让该字段缺席，不得连坐 floor / bridge / version 等自述字段。
{
  const proto = new Function('VERSION', 'errLog', 'window', `return ({ ${methodSrc} });`)(
    '3.88.0-test', () => {}, { SillyTavern: { getContext: () => ({ chat: [] }) } }
  );
  const bare = {};
  const snap = proto.buildBridgeSnapshot.call(bare);
  assert.strictEqual(snap.bridge, 'lonsha_memory_bridge_v1', '桥标识照常外供（不连坐）');
  assert.strictEqual(snap.version, 1);
  assert.strictEqual(snap.pluginVersion, '3.88.0-test', '版本自述照常外供');
  assert.strictEqual(snap.protagonist, undefined, '子系统缺失 ⇒ 字段缺席（不再伪装成空对象）');
  assert.strictEqual(snap.characters, undefined);
  assert.strictEqual(snap.moneyLedger, undefined);
  assert.strictEqual(snap.clock, undefined, 'clock 源缺失 ⇒ 缺席（旧版兜底成 null 是三义同形的根）');
  assert.strictEqual(snap.floor, 0);
  assert.strictEqual(snap.recallAudit, undefined, '宿主方法缺失时 recallAudit 缺席（不连坐快照）');
  // 三种处境必须能被读者分辨：源里没有的字段 report present=false
  assert.equal(snap.meta.fieldTypes.clock.present, false);
  assert.equal(snap.meta.fieldTypes.recallAudit.present, false);
  assert.equal(snap.meta.fieldTypes.protagonist.present, false);
  assert.equal(snap.meta.fieldTypes.floor.present, true, '真在场字段照旧 present=true');
  console.log('✓ 容灾降级验证通过（缺失即缺席 + 类型读数可归因）');
}

// ---------- bridge 全局对象契约 ----------
// 从 index.js 提取 window.lonsha_memory_bridge_v1 = {...}; 块
{
  const start = src.indexOf('window.lonsha_memory_bridge_v1 = {');
  assert.ok(start > 0, '找到 bridge 挂载块');
  const bodyStart = src.indexOf('{', start);
  let depth = 0, end = -1;
  for (let i = bodyStart; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') { depth--; if (depth === 0) { end = i; break; } }
  }
  const blockSrc = src.slice(start, end + 1).replace('window.lonsha_memory_bridge_v1 = ', '');
  let calls = 0;
  const fakePlugin = { engine: { buildBridgeSnapshot: () => { calls++; return { bridge: 'lonsha_memory_bridge_v1', floor: calls }; } } };
  const bridge = new Function('plugin', 'window', `return (${blockSrc});`)(fakePlugin, {});
  assert.strictEqual(bridge.version, 1);
  assert.strictEqual(bridge.snapshot, null, '初始快照为 null（未生成时不暴露旧数据）');
  const s1 = bridge.refresh();
  assert.strictEqual(calls, 1);
  assert.strictEqual(s1.floor, 1);
  assert.strictEqual(bridge.snapshot.floor, 1, 'refresh 后 snapshot 更新');
  bridge.refresh();
  assert.strictEqual(bridge.snapshot.floor, 2, '重复 refresh 拿到新快照');
  // 只读契约：除**唯一**受控写入命名空间 `repair` 外，桥顶层不得有写路径
  //   [v3.214.0] R1-F：此判据被**收窄**而非放宽——写面收进单一命名空间后，
  //   顶层键面必须**一个写语义键都不留**（`repair` 本身是命名空间不是动作，
  //   名字里也没有 set/write/push/import/clear 这类动词）。
  const keys = Object.keys(bridge);
  for (const k of keys) {
    if (k === 'repair') continue;
    assert.ok(!/set|write|push|import|clear/i.test(k), `bridge 键 ${k} 无写语义`);
  }
  // 写入面必须在位且只收在这一个命名空间下（否则「读了会写」又能从名字上看不出来）
  assert.ok(bridge.repair && typeof bridge.repair === 'object', '受控写入面在唯一命名空间 repair 之下');
  for (const m of ['preview', 'apply', 'settle', 'abandon']) {
    assert.ok(typeof bridge.repair[m] === 'function', `repair.${m} 在位`);
  }
  console.log('✓ bridge 契约验证通过（初始 null / refresh / 只读键面 + 唯一写命名空间）');
}

console.log('\n✓ v3.88 快照桥专项测试全部通过');