#!/usr/bin/env node
/* ============================================================
 * tools/scan_dead_methods.mjs — L30-CA12 方法级零引用扫描器
 *
 * 【为什么要再造一个扫描器】
 *   `tests/audit/scan_wiring.mjs` 的 A7 只覆盖 **index.js 一个文件**（声明 1225 条），
 *   而第二轮审计报出的「376 个死方法」是**跨模块**读数（每个模块对象上的方法，
 *   全仓没有一处 `.name` 调用）。两者口径不同、都不是假数字，但不能互相替代：
 *   A7 能判「index.js 里没人用的内部方法」，判不了「这个模块的公开方法宿主从没调过」。
 *
 * 【口径（写死在这里，页面与测试都引用同一句话）】
 *   ① 扫描面 = 仓根**非隐藏** `.js`（`.bak` 不算，隐藏文件不是产品模块）；
 *      另含 `tests/` 下的 `.mjs/.js` 只用于「仅测试引用」那一档的判定。
 *   ② 「方法定义」= 行首 2+ 空白后跟 `name(...) {` 或 `name: function`。
 *      **不解析 AST**（本仓无 parser 依赖）、**不追动态拼名**（`obj['na'+'me']`）。
 *   ③ 判定四档，互斥：
 *      · called          —— 任意产品模块出现 `.name`（含 `this.name()`、`obj.name`）
 *      · bare-referenced —— 无 `.name`，但别处有裸标识符（导出表/回调/解构后调用）
 *      · test-only       —— 只在 `tests/` 出现（对外契约面，由测试与扫描器守着）
 *      · dead            —— 三者皆无
 *   ④ `constructor` 单列：它**不可能**出现 `.constructor` 调用点，把它算进「死方法」
 *      就是拿构造器噪声冒充死代码。单独记 `constructorExcluded`，不参与 dead 计数。
 *   ⑤ 同名方法在多个模块里定义时**逐处登记**（按 `模块:行号`），不按名字合并 ——
 *      合并会把「A 模块活着、B 模块死着」压成一条，两边都判错。
 *
 * 【纪律】
 *   · 只读，不修任何产品文件；输出是 `tests/audit/dead_method_ledger.json`。
 *   · 账本里**不写时间戳**（用 index.js VERSION 当版本锚），否则「干净检出可重建」判据失效。
 *   · 数字必须能被页面原样复述：本工具输出的 `totals` 就是页面显示的 `totals`。
 * ============================================================ */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(HERE, '..');

/* 簇归属：**有序**规则，先中先得。`-page.js` 必须先判，
   否则 chronicle-page.js / budget-slider-page.js 会被时间簇、预算簇抢走。 */
export const CLUSTER_RULES = [
    { cluster: 'player-pages', test: (n) => /-page\.js$/.test(n) },
    { cluster: 'memory-organs', test: (n) => /^memory|organ/.test(n) },
    {
        cluster: 'relationship-temperature',
        test: (n) => /relation|affect|emotion|mood|warmth|temperature|intima|tie|bond|trust|attitude|social|faction/.test(n)
    },
    {
        cluster: 'time-clock',
        test: (n) => /time|clock|calendar|season|era|chronicle|temporal|schedule|epoch/.test(n)
    },
    {
        cluster: 'injection-budget',
        test: (n) => /inject|budget|token|prompt-|compress|compact|prune|trim|quota|allocat/.test(n)
    }
];

export const RESERVED = new Set([
    'if', 'for', 'while', 'switch', 'catch', 'function', 'return', 'typeof', 'new',
    'await', 'else', 'do', 'try', 'finally', 'throw', 'delete', 'void', 'yield',
    'super', 'this', 'import', 'export', 'const', 'let', 'var', 'with', 'case'
]);

const DEF_RE = /^\s{2,}([A-Za-z_$][\w$]*)\s*(?:\([^)]*\)\s*\{|:\s*(?:async\s*)?function\b)/;

export function isProductModule(name) {
    return name.endsWith('.js') && !name.endsWith('.bak') && !name.startsWith('.');
}

/* 行注释剥离：**逐字符**扫引号状态。
 *   ★ 试过「先 indexOf('//') 再数引号」的写法，它在 `"https://x/y"` 上直接翻车：
 *     第一个 `//` 落在 URL 里，于是 head 截在 `"https:`，引号成奇数，整行被当成「// 在字符串里」
 *     而**保留**下来 —— 注释没剥掉，还会把注释里提到的名字算成引用（假活）。 */
export function stripComments(src) {
    const noBlock = src.replace(/\/\*[\s\S]*?\*\//g, (m) => '\n'.repeat((m.match(/\n/g) || []).length));
    const out = [];
    for (const line of noBlock.split('\n')) {
        let quote = null;
        let cut = -1;
        for (let i = 0; i < line.length; i++) {
            const ch = line[i];
            if (quote) {
                if (ch === '\\') { i++; continue; }
                if (ch === quote) quote = null;
                continue;
            }
            if (ch === '"' || ch === "'" || ch === '`') { quote = ch; continue; }
            if (ch === '/' && line[i + 1] === '/') { cut = i; break; }
        }
        out.push(cut < 0 ? line : line.slice(0, cut));
    }
    return out.join('\n');
}

/* ★ 字符串内容掩码：`'stepTurn'` 是**说明文字**，不是调用点。
 *   不加这一层，页面只要在正文里写一句「stepTurn 没人调」，扫描器就把 stepTurn 算成「被引用」——
 *   「谁提到谁就算活」会把整张账本往活的方向漂，而且漂得看不出来（数字变小，不像错）。
 *   反引号模板**不掩码**：模板里的 `${obj.m()`} 是真调用，掩掉会把活方法判死。
 *   已知盲区（页面 scope 里要写）：动态拼名（obj['na' + 'me']）本口径追不到。 */
export function maskStrings(code) {
    let out = '';
    let i = 0;
    while (i < code.length) {
        const ch = code[i];
        if (ch === '"' || ch === "'") {
            out += ch;
            i++;
            while (i < code.length) {
                const c = code[i];
                if (c === '\\') { out += c + (code[i + 1] || ''); i += 2; continue; }
                if (c === '\n') { out += '\n'; i++; break; }
                if (c === ch) { out += c; i++; break; }
                out += ' ';
                i++;
            }
            continue;
        }
        out += ch;
        i++;
    }
    return out;
}

export function extractDefinitions(code) {
    const out = [];
    const lines = code.split('\n');
    for (let i = 0; i < lines.length; i++) {
        const m = DEF_RE.exec(lines[i]);
        if (!m) continue;
        const name = m[1];
        if (RESERVED.has(name)) continue;
        out.push({ name, line: i + 1 });
    }
    return out;
}

export function clusterOf(name) {
    for (const rule of CLUSTER_RULES) {
        if (rule.test(name)) return rule.cluster;
    }
    return 'other';
}

/* 判定四档。`sources` 是 { 文件 -> 去注释源码 } 的产品面，`testSources` 只用于第四档反推。 */
export function classify(name, definingFiles, sources, testSources) {
    const dot = new RegExp('\\.' + name.replace(/\$/g, '\\$') + '\\b');
    const bare = new RegExp('\\b' + name.replace(/\$/g, '\\$') + '\\b');
    for (const f of Object.keys(sources)) {
        if (dot.test(sources[f])) return 'called';
    }
    for (const f of Object.keys(sources)) {
        if (definingFiles.has(f)) continue;
        if (bare.test(sources[f])) return 'bare-referenced';
    }
    /* ★ 测试侧的「提到」必须长得像**使用**，不能只是名字出现在断言里。
     *   踩过的坑（L30-CA14 自己踩的）：v4205 里写 `assert.match(row.names, /compactToScene/)`
     *   去守账本，扫描器把这三个名字算成「仅测试引用」，于是**一写守卫，死方法就变活**——
     *   账本被自己的测试改活了。这是「谁提到谁不算谁用谁」在测试侧的同一副面孔。
     *   口径：测试侧只认两种形状 —— 属性访问 `.name`（例如 `mod.name` / `typeof mod.name`）
     *   或调用形状 `name(`（左括号前没有反斜杠，所以正则里的 `name\(` 不算调用）。
     *   裸名字出现在正则字面量 `/name/` 里、出现在断言消息里，都不算。 */
    const esc = name.replace(/\$/g, '\\$');
    const callShape = new RegExp('\\b' + esc + '\\s*\\(');
    for (const f of Object.keys(testSources)) {
        const s = testSources[f];
        if (dot.test(s) || callShape.test(s)) return 'test-only';
    }
    return 'dead';
}

export function readIndexVersion() {
    const src = fs.readFileSync(path.join(ROOT, 'index.js'), 'utf8');
    const m = /VERSION\s*=\s*['"]([\d.]+)['"]/.exec(src);
    return m ? m[1] : 'unknown';
}

export function scan() {
    const names = fs.readdirSync(ROOT).filter((n) => isProductModule(n) && fs.statSync(path.join(ROOT, n)).isFile());
    /* 引用检测面：先剥注释、再掩字符串。定义抽取与行号仍用「剥注释不掩字符串」的版本，
     *   因为定义名不可能出现在字符串里，而掩码会把 `${}` 模板丢掉（那里面可能是真调用）。 */
    const sources = {};
    for (const n of names) sources[n] = maskStrings(stripComments(fs.readFileSync(path.join(ROOT, n), 'utf8')));

    const testsDir = path.join(ROOT, 'tests');
    const testSources = {};
    const walk = (dir) => {
        for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
            const p = path.join(dir, e.name);
            if (e.isDirectory()) { walk(p); continue; }
            if (!/\.(mjs|js|cjs)$/.test(e.name)) continue;
            /* 收录 tests 下**全部**脚本（测试 / 审计 / 探针 / 夹具）：
             *   「仅测试·审计引用」这一档本来就该把审计脚本算进来 —— 只认 `*.test.mjs` 会把
             *   `tests/audit/scan_*.mjs` 里点到的名字算成 dead，处置时会连门禁一起删。 */
            const rel = path.relative(ROOT, p);
            testSources[rel] = maskStrings(stripComments(fs.readFileSync(p, 'utf8')));
        }
    };
    if (fs.existsSync(testsDir)) walk(testsDir);

    /* 定义表：name -> [{module, line}] */
    const defs = new Map();
    for (const n of names) {
        for (const d of extractDefinitions(sources[n])) {
            if (!defs.has(d.name)) defs.set(d.name, []);
            defs.get(d.name).push({ module: n, line: d.line });
        }
    }

    const clusters = {};
    const ensure = (c) => (clusters[c] = clusters[c] || { modules: [], definitions: 0, dead: [], bareReferenced: [], testOnly: [], constructorExcluded: 0 });
    /* 每模块「活着的」方法名（called + bare-referenced 两档之和）。
     *   ★ 这是 CA13 需要的另一半读数：只报「谁死」看不出「这个模块整条链有没有接上」；
     *     有读者、没写者的模块（mood 余震引擎就是这样）在「死方法数」上只显得少，不显得坏。 */
    /* ★ 每个模块都先登记一个（可能是空的）名字表：只有「键一定在」，「零活方法」与「没测这个模块」
     *   才能分得开。只给有活方法的模块建键，页面就只能把「没测」读成「休眠」—— 那正是本系列的旧病。 */
    const liveByModule = {};
    for (const n of names) liveByModule[n] = [];
    /* ★ 每模块的**定义数**：没有这个读数，「零活方法」就会被读成「整模块休眠」。
     *   本仓有大量模块是**函数式导出**（顶部 function / const 箭头），本扫描器只认
     *   行首 2+ 空白的 `name(…) {` 与 `name: function` —— 这类模块在账本里「零方法」，
     *   不是零活跃度，是**这个工具根本没看它**（CA17 实测 428/568）。把定义数为 0 的
     *   模块当休眠，就是又一次「没测读成否定」。 */
    const defsByModule = {};
    for (const n of names) defsByModule[n] = 0;
    let ctorCount = 0;
    let totalDefs = 0;

    for (const [name, places] of defs) {
        totalDefs += places.length;
        const definingFiles = new Set(places.map((p) => p.module));
        if (name === 'constructor') {
            ctorCount += places.length;
            for (const p of places) ensure(clusterOf(p.module)).constructorExcluded += 1;
            continue;
        }
        const verdict = classify(name, definingFiles, sources, testSources);
        for (const p of places) {
            const c = ensure(clusterOf(p.module));
            defsByModule[p.module] = (defsByModule[p.module] || 0) + 1;
            if (!c.modules.includes(p.module)) c.modules.push(p.module);
            c.definitions += 1;
            const row = { module: p.module, line: p.line, name };
            if (verdict === 'dead') c.dead.push(row);
            else if (verdict === 'bare-referenced') c.bareReferenced.push(row);
            else if (verdict === 'test-only') c.testOnly.push(row);
            if (verdict === 'called' || verdict === 'bare-referenced') {
                (liveByModule[p.module] = liveByModule[p.module] || []).push(name);
            }
        }
    }
    for (const m of Object.keys(liveByModule)) liveByModule[m] = [...new Set(liveByModule[m])].sort();

    for (const c of Object.keys(clusters)) {
        clusters[c].modules.sort();
        for (const k of ['dead', 'bareReferenced', 'testOnly']) {
            clusters[c][k].sort((a, b) => (a.module === b.module ? a.line - b.line : a.module < b.module ? -1 : 1));
        }
    }

    const totals = {
        modules: names.length,
        definitions: totalDefs,
        dead: Object.values(clusters).reduce((a, c) => a + c.dead.length, 0),
        bareReferenced: Object.values(clusters).reduce((a, c) => a + c.bareReferenced.length, 0),
        testOnly: Object.values(clusters).reduce((a, c) => a + c.testOnly.length, 0),
        constructorExcluded: ctorCount
    };

    return {
        schema: 'dead-method-ledger@3',
        plan: 'L30-CA12',
        scope: '文本口径：根级非隐藏 .js（.bak 不算）；方法 = 行首 2+ 空白的 name(...) { 或 name: function；引用面先剥注释、再掩掉单双引号字符串内容（反引号模板不掩）；不解析 AST、不追动态拼名 —— 所以「零调用点」不等于「一定没人用」',
        index_version: readIndexVersion(),
        cluster_order: [...CLUSTER_RULES.map((r) => r.cluster), 'other'],
        clusters,
        modulesLive: liveByModule,
        modulesDefs: defsByModule,
        totals
    };
}

const OUT = path.join(ROOT, 'tests', 'audit', 'dead_method_ledger.json');
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
    const ledger = scan();
    if (process.argv.includes('--write')) {
        fs.writeFileSync(OUT, JSON.stringify(ledger, null, 2) + '\n', 'utf8');
        console.log('[scan_dead_methods] 写入 ' + path.relative(ROOT, OUT));
    }
    console.log('[scan_dead_methods] 模块 ' + ledger.totals.modules
        + ' / 方法定义 ' + ledger.totals.definitions
        + ' / 死 ' + ledger.totals.dead
        + ' / 裸引用 ' + ledger.totals.bareReferenced
        + ' / 仅测试 ' + ledger.totals.testOnly
        + ' / 构造器排除 ' + ledger.totals.constructorExcluded);
    for (const c of ledger.cluster_order) {
        const v = ledger.clusters[c];
        if (!v) continue;
        console.log('  ' + c.padEnd(26) + ' 模块 ' + String(v.modules.length).padStart(3)
            + ' / 定义 ' + String(v.definitions).padStart(4)
            + ' / 死 ' + String(v.dead.length).padStart(3)
            + ' / 裸引用 ' + String(v.bareReferenced.length).padStart(3)
            + ' / 仅测试 ' + String(v.testOnly.length).padStart(3));
    }
}
