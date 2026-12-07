// tests/v311_save_blocks.test.mjs
// v3.11 settings-ui 历史降级保存块修复测试：三保存块统一 collectExport / 完整导入管线 / version 动态化
// 运行: node tests/v311_save_blocks.test.mjs
import { readFileSync } from 'node:fs';
import { strict as assert } from 'node:assert';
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

const srcI = __hostSurface();
const srcS = __lsUI(f => readFileSync(new URL('../' + f, import.meta.url), 'utf8'));
let pass = 0;
const ok = (msg) => { pass++; console.log('ok: ' + msg); };

/* ══════════ 1. 旧降级保存块绝迹（静态） ══════════ */
{
    // 旧 '1.3.0' 存盘块绝迹
    assert.ok(!srcS.includes("version: '1.3.0'"), "旧 '1.3.0' 保存块绝迹");
    // 旧 '2.7.0' 存盘块绝迹（settings-ui 内）
    assert.ok(!srcS.includes("version: '2.7.0'"), "settings-ui 旧 '2.7.0' 保存块绝迹");
    // 旧 '2.0.0' 清空块绝迹
    assert.ok(!srcS.includes("version: '2.0.0'"), "旧 '2.0.0' 清空块绝迹");
    ok('静态1: 三处旧版本硬编码保存块全部绝迹');
}

/* ══════════ 2. 统一 collectExport（静态） ══════════ */
{
    const count = [...srcS.matchAll(/collectExport\(\)\)/g)].length;
    assert.ok(count >= 4, `collectExport 统一保存应 >= 4 处（快照恢复+携带包+清空+文件导入, 实际 ${count}）`);
    ok('静态2: 存盘统一走 collectExport（引擎唯一序列化出口）');
}

/* ══════════ 3. 完整导入管线（静态） ══════════ */
{
    // 文件导入块应导入全部子系统
    const importIdx = srcS.indexOf('reader.onload = async () => {');
    assert.ok(importIdx > 0, 'onload 已改 async');
    const importBlock = srcS.slice(importIdx, importIdx + 2200);
    // [v3.138] CP-L2: 导入管线收编 restoreFromPayload 单真源——子系统覆盖由单真源结构性保证，不再逐一枚举
    assert.ok(importBlock.includes('restoreFromPayload(data'), '导入管线应走 restoreFromPayload 单真源');
    const rpIdx = srcI.indexOf('restoreFromPayload(data) {');
    assert.ok(rpIdx > 0, 'restoreFromPayload 定义于 index.js');
    const rpBlock = srcI.slice(rpIdx, srcI.indexOf('getCurrentChatId() {', rpIdx));
    for (const sub of ['pov.import', 'timeline.import', 'status.import', 'ledger.import', 'suspense.import', 'scene.import', 'echo.import', 'reflection.import', 'itemOps']) {
        assert.ok(rpBlock.includes(sub), `恢复单真源缺 ${sub}`);
    }
    ok('静态3: 文件导入管线走 restoreFromPayload 单真源，覆盖全部子系统');
}

/* ══════════ 4. 清空操作收编单真源（静态） ══════════ */
{
    const clearIdx = srcS.indexOf("#ls-clear')?.addEventListener('click', async () => {");
    assert.ok(clearIdx > 0, '清空回调已改 async');
    const clearBlock = srcS.slice(clearIdx, clearIdx + 2400);
    /* [v3.236.0] R4-B：本段原枚举 5 个子系统字符串（itemOps / reflection.items / suspense.items /
     *   opsLog / echo.items）—— 那是「清空面只有面板手抄的十几个模块」这件事的化石。
     *   实测：那样清完仍漏 16 个模块面，而末尾 collectExport() 是全量序列化（用户看到「已清空」）。
     *   现在清空面由引擎的 clearRuntimeMemory() **逐面登记**，面板只调用 + 播报结局。
     *   面数不再写在这里：清单的完备性由 v3236 的 D1（清空面 ⊇ 恢复面）承担，
     *   本条只守「面板没有绕开引擎自己抄一份」。 */
    assert.ok(clearBlock.includes('clearRuntimeMemory()'), '清空必须走引擎侧单真源');
    const crIdx = srcI.indexOf('clearRuntimeMemory() {');
    assert.ok(crIdx > 0, 'clearRuntimeMemory 定义于 index.js');
    const crBlock = srcI.slice(crIdx, srcI.indexOf('snapshotClearCoverage() {', crIdx));
    for (const sub of ['itemOps', 'reflection', 'suspense', 'scene', 'echo']) {
        assert.ok(crBlock.includes(sub), `清空单真源缺 ${sub}`);
    }
    ok('静态4: 清空操作走引擎单真源（逐面登记，原面板手抄 16 模块漏 16 面的形状已收编）');
}

/* ══════════ 5. version 动态化（静态） ══════════ */
{
    assert.ok(srcI.includes('version: VERSION,   // [v3.11] 硬编码'), 'carryover pack version 动态化');
    // 确认 index.js 内不再有旧硬编码版本号（除 VERSION 定义与兼容迁移逻辑外）
    const legacy = [...srcI.matchAll(/version: '(\d+\.\d+\.\d+)'/g)].map(m => m[1]);
    assert.ok(legacy.length === 0, `index.js 不应有硬编码版本号残留（实际: ${legacy.join(',')}）`);
    ok('静态5: index.js 硬编码版本号清零');
}

/* ══════════ 6. await 语法健康（node --check 已过，此处断言回调 async 化） ══════════ */
{
    assert.ok(srcS.includes("reader.onload = async () => {"), 'onload async 化');
    assert.ok(srcS.includes("const apply = async (p) => {"), 'apply async 化');
    assert.ok(srcS.includes("#ls-clear')?.addEventListener('click', async () => {"), '清空回调 async 化（面板分层后绑定统一带空值守卫）');
    ok('静态6: 三处回调 async 化（await 合法）');
}

/* ══════════ 7. applyCarryover 调用语义（行为快验） ══════════ */
{
    // 从 index.js 抠 applyCarryover 验证携带包导入的字段兼容
    const start = srcI.indexOf('        applyCarryover(pack) {');
    const brace = srcI.indexOf('{', srcI.indexOf(')', start));
    const end = braceEndI(srcI, brace);
    const fnSrc = 'function ' + srcI.slice(start + 8, end + 1);
    const engine = {
        summary: { summaries: [], volumes: [] }, suspense: { import: (d) => { engine._sus = d; }, items: [] },
        timeline: { entries: [] }, graph: { import: () => {} }, pov: { import: () => {} },
        diary: { import: () => {} }, reflection: { import: () => {} }, scene: { import: () => {} },
        vector: { import: () => {} }, itemOps: [],
        bm25: { rebuild: () => {} }, config: { config: { bm25Enabled: false, debugMode: false, sceneEnabled: true, vectorEnabled: true } },
        rebuildItems: () => {},   // [v3.155] A1 合并后重建派生层
    };
    // [v3.155] applyCarryover.itemOps 已接入写入侧校验内核（校验+合并），此处注入同语义实现
    const _vcStub = (list) => ({ items: (Array.isArray(list) ? list : []).filter(o => o && o.name).map(o => ({ ...o, carried: true })), violations: [] });
    const fn = new Function('errLog', 'validateCarriedItems', `return ${fnSrc}`)(() => {}, _vcStub);
    fn.call(engine, {
        summaries: [{ floor: 1, text: 's1' }],
        itemOps: [{ floor: 1, fp: 'x', action: 'add', name: '剑' }],
    });
    assert.equal(engine.summary.summaries.length, 1);
    assert.equal(engine.itemOps.length, 1);
    assert.equal(engine.itemOps[0].carried, true, 'carryover ops 标 carried');
    ok('行为1: applyCarryover 携带包导入语义正常');
}

// 供断言7使用的提取器
function braceEndI(s, open) {
    let depth = 0;
    for (let i = open; i < s.length; i++) {
        const ch = s[i];
        if (ch === '{') depth++;
        else if (ch === '}') { depth--; if (depth === 0) return i; }
        else if (ch === "'" || ch === '"' || ch === '`') { const q = ch; i++; while (i < s.length && s[i] !== q) { if (s[i] === '\\') i++; i++; } }
        else if (ch === '/' && s[i + 1] === '/') { while (i < s.length && s[i] !== '\n') i++; }
    }
    return -1;
}

console.log(`\n✓ v3.11 保存块统一测试全过 (${pass} 项)`);