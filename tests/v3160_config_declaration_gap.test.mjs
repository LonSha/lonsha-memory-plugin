/* ============================================================
 * v3.160.0 - every config key the engine reads must be declared,
 *              every declared key must be reachable from somewhere
 * ============================================================ */
import { test } from 'node:test';
import assert from 'node:assert';
import { readFileSync, existsSync } from 'fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { HOST_MODULES, hostSurface } from './_audit_lib.mjs';
/* [O17] settings-ui.js 已拆成 3 个页文件；源码定位改用「页文件 + 骨架」拼接源，面板源码逐字同源，计数语义不变。 */
function __lsUI(__rf) { return ['settings-page-overview.js', 'settings-page-memory.js', 'settings-page-settings.js', 'settings-ui.js'].map(__rf).join('\n'); }

const REPO_ROOT = fileURLToPath(new URL('..', import.meta.url));
const ROOT = REPO_ROOT;
const hs = hostSurface(ROOT, { fs: { readFileSync, existsSync: (p) => true }, path });
/* [v3.459.0 · 扫描面从硬编码改为 manifest 派生] 原文是一张手写的载体文件清单
 *   （memory-ledgers / memory-aux / narrative-generators / memory-books / memory-organs / memory-config
 *   + HOST_MODULES）。v3.459.0 起新增引擎模块（memory-symphony-orchestrator / hypergraph-causal-backtracking-hub
 *   / psychological-defense-engine …）都**真加载、真读配置**，但它们不在那张手写清单里，
 *   于是 [1b]「declared but never consumed」把 dreamMetaphorEnabled / somaticReflexEnabled /
 *   deepMemoryAtlasEnabled / multiAgentGameTheoryEnabled / counterfactualFirewallEnabled 等
 *   判成**幽灵配置** —— 判据面漏报的假红，不是产品缺陷（交响编排器里真写着 cfg.dreamMetaphorEnabled !== false）。
 *   与 scan_config_liveness.mjs 同一范式：扫描面 = manifest.js（入口，强制首位）+ manifest.extra_js，
 *   面随清单自动生长，永不因「新模块没进手写名单」而假红。语义（每键必须有块外读取点）一字不放宽。 */
const _mfForFace = JSON.parse(readFileSync(path.join(REPO_ROOT, 'manifest.json'), 'utf-8'));
const extraCarrierFiles = Array.from(new Set([_mfForFace.js || 'index.js'].concat(_mfForFace.extra_js || [])))
    .filter((f) => f && f !== 'index.js');
const allCarrierFiles = Array.from(new Set([...extraCarrierFiles, ...HOST_MODULES]));
const allCarrierCode = [hs.raw].concat(allCarrierFiles.map(f => {
    try { return readFileSync(path.join(ROOT, f), 'utf8'); } catch(e) { return ''; }
})).join(String.fromCharCode(10));
const srcRaw = readFileSync(path.join(ROOT, 'index.js'), 'utf-8');
const src = srcRaw + String.fromCharCode(10) + allCarrierCode;
const faceText = allCarrierCode;
const sui = __lsUI(f => readFileSync(path.join(ROOT, f), 'utf-8'));
const manifest = JSON.parse(readFileSync(path.join(ROOT, 'manifest.json'), 'utf-8'));
const pkg = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf-8'));
function vnum(s) {
    const m = /^([0-9]+)[.]([0-9]+)[.]([0-9]+)/.exec(String(s || '').trim());
    return m ? Number(m[1]) * 1000000 + Number(m[2]) * 1000 + Number(m[3]) : NaN;
}

/** the default config block, plus its character offsets in index.js */
function configBlock() {
    /* [v3.459.0] 在**真源模块**里定位默认块，不在合并面里首次搜索：
     *   合并面里 memory-supersede.js 的类体也有同名行且排在真源之前，首次命中会抠到空壳。
     *   默认块真源唯一 = memory-config.js（本档第 290 行那段既有注释已经写明这一点）。 */
    const CFG_SRC = readFileSync(path.join(REPO_ROOT, 'memory-config.js'), 'utf-8');
    const at = CFG_SRC.indexOf('this.config = {' + String.fromCharCode(10));
    assert.ok(at > 0, 'the default config block exists');
    assert.strictEqual(CFG_SRC.split('this.config = {' + String.fromCharCode(10)).length - 1, 1,
        '默认块在真源里必须恰出现一次（多处出现会让定位静默取错）');
    const cfgSrcLocal = CFG_SRC;
    const open = cfgSrcLocal.indexOf('{', at);
    let depth = 0, close = -1;
    for (let i = open; i < cfgSrcLocal.length; i++) {
        if (cfgSrcLocal[i] === '{') depth++;
        else if (cfgSrcLocal[i] === '}') { depth--; if (depth === 0) { close = i; break; } }
    }
    assert.ok(close > open, 'the default config block is balanced');
    return { text: cfgSrcLocal.slice(open, close + 1), open, close };
}
const CFG = configBlock();
const declaredKeys = new Set([...CFG.text.matchAll(/\n\s*([A-Za-z_][A-Za-z0-9_]*)\s*:/g)].map((m) => m[1]));

/** UI-visible config keys: data-cfg* attributes and ck('key') templates */
function uiKeys() {
    const out = new Set();
    for (const m of sui.matchAll(/data-cfg(?:-num|-text)?="([A-Za-z_][A-Za-z0-9_]*)"/g)) out.add(m[1]);
    for (const m of sui.matchAll(/\bck\('([A-Za-z_][A-Za-z0-9_]*)'/g)) out.add(m[1]);
    return out;
}
/** the character-card override whitelist */
function whitelist() {
    const m = /const CARD_CFG_KEYS = \[(.*?)\];/s.exec(src);
    assert.ok(m, 'the card whitelist exists');
    return { raw: m[1], keys: new Set([...m[1].matchAll(/'([A-Za-z_][A-Za-z0-9_]*)'/g)].map((x) => x[1])) };
}

// ================= 1. declaration / reachability invariants =================
test('[1] no config key is read by the engine without being declared', () => {
    const read = new Set([...src.matchAll(/config\.config\.([A-Za-z_][A-Za-z0-9_]*)/g)].map((m) => m[1]));
    /* [v3.459.0] 排除 `_` 前缀的**运行时标志**：它们不是可配置键，写进默认块反而是缺陷
     *   （用户能存一个内部标志进 localStorage，然后跨版本带过去）。
     *   实例：_embeddedVaultReady —— 嵌入存档就绪标志，由宿主在挂载后置 true、
     *   settings-ui 读它决定「♻ 恢复嵌入存档」按钮显隐、恢复成功后 delete 掉。
     *   它与 #hidden 配置项的区别是**没有默认值语义**（未置 = 未就绪），故判据只认默认块里的键。 */
    const _isRuntimeFlag = (k) => k.startsWith('_');
    const undeclared = [...read].filter((k) => !_isRuntimeFlag(k) && !declaredKeys.has(k)).sort();
    assert.deepStrictEqual(undeclared, [],
        'these keys are read via config.config.KEY but never declared — the engine falls back to a '
        + 'hardcoded value and nobody can set them: ' + undeclared.join(', '));
});
test('[1b] no declared key is unreachable (zero member reads outside the block)', () => {
    const dead = [];
    for (const k of [...declaredKeys].sort()) {
        const hits = [...faceText.matchAll(new RegExp('[.]' + k + '(?![A-Za-z0-9_$])', 'g'))].map((m) => m.index);
        if (!hits.some((p) => p < CFG.open || p > CFG.close)) dead.push(k);
    }
    assert.deepStrictEqual(dead, [], 'declared but never consumed: ' + dead.join(', '));
});
test('[1c] the newly declared feature toggles are genuine tri-state opt-outs', () => {
    // 「声明 true + 读取点写 `!== false`」这一对是本仓库表达「默认开、可关」的既定写法。
    //   只声明不写守卫，或只写守卫不声明，都会让开关失真。
    // 可达边界（据实记录）：这是**存在性**检查——它能证明守卫仍在源码里，不能证明守卫的求值结果
    //   仍然为真（例如把 `!== false` 改成 `!== false && false`，文本形态不变而无测试可能捕获）。
    //   要闭合这一段需要把 engine 送进无 DOM 的仿真环境求值，超出本仓库当前的测试基建，
    //   故此处不作过度声明。
    const toggles = ['diaryBridgeEnabled', 'clockSyncEnabled', 'pairMemoryEnabled', 'conflictBookEnabled',
        'cardCollectionEnabled', 'ethicsConflictEnabled', 'adaptiveBudget'];
    for (const k of toggles) {
        assert.ok(new RegExp('\\n\\s*' + k + ':\\s*true\\s*,').test(CFG.text), k + ' is declared as true');
        assert.ok(new RegExp('config[.]' + k + '\\s*!==\\s*false').test(src), k + ' read as !== false');
    }
});
test('[1d] the newly declared numeric knobs agree with their engine fallbacks', () => {
    // v3159 的 [1b] 已在全仓范围验证这条；此处只针对本版新增的三个键给出可读的证据。
    //   两个回退形态都要吃下：`|| N`（读点自带兜底）与 `?? N`（只兜 null/undefined）。
    const nums = { adaptiveBudgetDecayFloors: 80, sleepEveryN: 10, snapshotEveryFloors: 50 };
    for (const [k, n] of Object.entries(nums)) {
        assert.ok(new RegExp('\\n\\s*' + k + ':\\s*' + n + '\\s*,').test(CFG.text), k + ' declared as ' + n);
        const sites = [...src.matchAll(new RegExp('config[.]' + k + '[)]?\\s*(?:[|]{2}|[?]{2})\\s*([0-9]+)', 'g'))]
            .map((m) => Number(m[1]));
        assert.ok(sites.length > 0, k + ' has a fallback site');
        assert.deepStrictEqual(sites, sites.map(() => n), k + ' fallbacks all equal the declared default');
    }
});

// ================= 2. reachability through the shipped UI =================
test('[2] every key this release declared is settable from the settings panel', () => {
    const ui = uiKeys();
    const newly = ['diaryBridgeEnabled', 'clockSyncEnabled', 'pairMemoryEnabled', 'conflictBookEnabled',
        'cardCollectionEnabled', 'ethicsConflictEnabled', 'adaptiveBudget',
        'adaptiveBudgetDecayFloors', 'sleepEveryN', 'snapshotEveryFloors'];
    const unreachable = newly.filter((k) => !ui.has(k));
    assert.deepStrictEqual(unreachable, [], 'declared but no control: ' + unreachable.join(', '));
});
test('[2b] the settings panel really renders those controls (behavioural)', () => {
    /* [v3.461.0 · 历史签证修复] 锚点随 `c57cfde`（全量精简面板文案、消灭技术黑话）更新：
     *   旧锚 `[DOMAIN] 分类记录` / `[INFERENCE] 推理` / 🧩🏛️ emoji 兜底已被产品面替换，
     *   本用例的**意图**没变（该组在面板里真的渲染出全部控件），所以修的是锚点而不是判据。
     *   锚点写成候选链：新标题优先，旧形态留作兜底 —— 若两边都找不到，indexOf 得 -1，
     *   slice 为空，断言仍然当场失败（判据不会静默变松）。 */
    const pick = (cands) => {
        for (const c of cands) { const i = sui.indexOf(c); if (i !== -1) return i; }
        return -1;
    };
    const startIdx = pick(['剧情领域与分类记录', '[DOMAIN] 分类记录', '🧩 记忆域开关']);
    const endIdx = pick(['剧情理解与多路联想', '[TOPOLOGY] 因果追踪', '🏛️ 工业级体系化增强']);
    const group = sui.slice(startIdx, endIdx);
    assert.ok(group.length > 0, 'the new group is present');
    for (const k of ['diaryBridgeEnabled', 'clockSyncEnabled', 'pairMemoryEnabled', 'conflictBookEnabled',
        'cardCollectionEnabled', 'ethicsConflictEnabled', 'adaptiveBudget']) {
        assert.ok(group.includes("ck('" + k + "'"), 'checkbox rendered: ' + k);
    }
    for (const k of ['adaptiveBudgetDecayFloors', 'sleepEveryN', 'snapshotEveryFloors']) {
        assert.ok(group.includes('data-cfg-num="' + k + '"'), 'slider rendered: ' + k);
        assert.ok(group.includes('value="${c.' + k + ' ?? '), 'slider carries a ?? fallback: ' + k);
    }
});
test('[2c] the liveness audit accepts the widened key set', () => {
    const r = spawnSync('node', ['tests/audit/scan_config_liveness.mjs'], { cwd: ROOT, encoding: 'utf-8', timeout: 120000 });
    assert.strictEqual(r.status, 0, 'liveness must still pass: ' + (r.stdout || '') + (r.stderr || ''));
    const m = /UI 呈现键 (\d+) \/ 可到达 (\d+) \/ 死配置 (\d+)/.exec(r.stdout || '');
    assert.ok(m, 'the D1 report is printed');
    assert.strictEqual(Number(m[3]), 0, 'no dead configs');
    assert.strictEqual(m[1], m[2], 'every UI key is reachable');
    assert.ok(Number(m[1]) >= 150, 'the key set did not collapse, got ' + m[1]);
});

// ================= 3. the card whitelist stays honest =================
test('[3] the card override whitelist has no ghost entries', () => {
    const wl = whitelist();
    const ghosts = [...wl.keys].filter((k) => !declaredKeys.has(k)).sort();
    assert.deepStrictEqual(ghosts, [],
        'whitelisted but not declared (the list claims to expose a knob the engine does not have): '
        + ghosts.join(', '));
});
test('[3b] the whitelist has no duplicate entries', () => {
    const wl = whitelist();
    const dupes = [...wl.keys].filter((k) => (wl.raw.match(new RegExp("'" + k + "'", 'g')) || []).length > 1);
    assert.deepStrictEqual(dupes, [], 'duplicated: ' + dupes.join(', '));
});
test('[3c] the archive-cadence knobs are now reachable from a card', () => {
    const wl = whitelist();
    for (const k of ['sleepEveryN', 'snapshotEveryFloors', 'adaptiveBudgetDecayFloors']) {
        assert.ok(wl.keys.has(k), k + ' is whitelisted');
    }
});

// ================= 4. release hygiene =================
test('[4] version is synced across the declaration sites', () => {
    const v = /const VERSION = '([0-9.]+)'/.exec(src)[1];
    assert.strictEqual(v, manifest.version, 'manifest follows index.js');
    assert.strictEqual(v, pkg.version, 'package follows index.js');
    assert.ok(vnum(v) >= vnum('3.160.0'), 'index.js version ' + v + ' >= 3.160.0');
    const changelog = readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf-8');
    const top = changelog.split('\n').filter((l) => l.startsWith('## v'))
        .map((l) => (/^## v([0-9.]+)/.exec(l) || [])[1] || '').sort((a, b) => vnum(b) - vnum(a))[0];
    assert.strictEqual(top, v, 'the highest changelog section is the released version');
});
test('[4b] old anchors were taken over, not dropped', () => {
    for (const f of ['v3117_diagnostics', 'v3130_control_plane', 'v3147_cooldown_and_dual_hash']) {
        const t = readFileSync(path.join(ROOT, 'tests', f + '.test.mjs'), 'utf-8');
        const hits = [...t.matchAll(/'(3[.][0-9]+[.][0-9]+)'/g)].map((m) => m[1]);
        assert.ok(hits.length > 0, f + ' still anchors a version string');
        // [v3.203.0] 这三个文件锁的是自己的出生版本，不再跟着当前版抬。
        // 此处只守「仍在锚、且不承诺高于现版的未来」；「不得用硬等号锁当前版」交给审计脚本。
        const cur = vnum(/const VERSION = '([0-9.]+)'/.exec(src)[1]);
        assert.ok(hits.every((h) => vnum(h) <= cur), f + ' anchors must not promise a future version');
        assert.ok(!t.includes("'3.159.0'"), f + ' dropped its pre-takeover anchor');
    }
});
test('[4c] v3159 gave up its own-release exclusivity', () => {
    const t = readFileSync(path.join(ROOT, 'tests/v3159_audit_failclosed_and_fallback_parity.test.mjs'), 'utf-8');
    // 交出的是「三处旧锚点恰好等于本版字符串」这条硬断言，代之以版本无关的下界。
    assert.ok(!t.includes("assert.ok(t117.includes(\"'3."), 'the pinned per-file anchor block is gone');
    assert.ok(t.includes('已交新版接管'), 'the handover is documented in place');
    // [v3.203.0] v3159 [3b] 进一步收口：由「下界 >= 3.159.0」改为版本无关的「不承诺未来」，
    //   指纹随之更新（旧形态 `vnum(h) >= vnum('3.159.0')` 已不存在）。
    assert.ok(/vnum\(h\) <= cur/.test(t), 'replaced by a version-agnostic non-promise check');
    assert.ok(!/vnum\(h\) >=\s*vnum\(/.test(t), 'the old lower-bound form is gone');
});
test('[4d] the changelog section documents this release', () => {
    const changelog = readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf-8');
    const head = changelog.slice(changelog.indexOf('## v3.160.0'), changelog.indexOf('## v3.159.0'));
    assert.ok(head.includes('extractionCadence'), 'the ghost whitelist entry is named');
    assert.ok(/声明/.test(head), 'the declaration gap is described');
    assert.ok(/记忆域开关|设置面板/.test(head), 'the new UI group is described');
});
test('[4e] no unreleased placeholder section is pre-declared', () => {
    // 刻意不写死「下一版号」——那正是 v3159 [3e] 在接过 v3.160 时踩到的坑。
    const changelog = readFileSync(path.join(ROOT, 'CHANGELOG.md'), 'utf-8');
    const v = /const VERSION = '([0-9.]+)'/.exec(src)[1];
    const ahead = changelog.split('\n').filter((l) => l.startsWith('## v'))
        .map((l) => l.slice(4).trim()).filter((h) => vnum(h) > vnum(v));
    assert.deepStrictEqual(ahead, [], 'no section for a version above the released one');
});