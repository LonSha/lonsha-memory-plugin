// [v3.90] 实体别名查询扩展专项测试（吸收 MyriadKnots entity-identity）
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
/* [v3.259.0 A1 第四刀] BM25 与 PrequelSystem 已外迁到 memory-books.js。 */
const bkSrc = readFileSync(`${REPO_ROOT}/memory-books.js`, 'utf8');

// ---------- 静态接线检查 ----------
assert.ok(src.includes('buildAliasMap()'), '别名映射构建方法在位');
assert.ok(src.includes('_expandAliases('), 'BM25 别名扩展方法在位');
assert.ok(src.includes('aliasQueryExpansion: true,  // [v3.90] 实体别名查询扩展'), 'config 默认值在位');
assert.ok(src.includes('aliasMap: query.aliases'), '召回管线传参在位');
assert.ok(bkSrc.includes('query?.aliases || null'), '前情选段传参在位');
assert.ok(sui.includes("ck('aliasQueryExpansion', '别名查询扩展'"), '设置开关在位');
// [v3.92] 硬编码 -> 跨源自洽（真实不变量是两源相等，不是等于某字面量）
const __verIdx = (src.match(/const VERSION = '([^']+)'/) || [])[1];
assert.ok(__verIdx, 'index.js 未找到 VERSION 常量');
assert.match(__verIdx, /^\d+\.\d+\.\d+$/, `VERSION 非法 semver: ${__verIdx}`);
assert.strictEqual(man.version, __verIdx, `manifest(${man.version}) 与 index.js VERSION(${__verIdx}) 漂移`);
console.log('✓ 静态接线检查通过');

// ---------- 方法提取（花括号计数，复用 v388 模式） ----------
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
const aliasMapSrc = extractMethod(src, 'buildAliasMap');
const bm25Src = bkSrc.slice(bkSrc.indexOf('class BM25 {'));

// ---------- 测试 1: buildAliasMap 归一化 + 防碰撞 ----------
const graphNodes = new Map();
graphNodes.set('a', { type: 'character', name: '珞珈', data: { aliases: ['阿珈', '珈珈', '珞珈', 'x', '这是一条超过二十个字符的超级无敌长的伪别名用来测试上限剔除机制是否生效'] } });
graphNodes.set('b', { type: 'character', name: '珞花', data: { aliases: ['花花', '阿珈'] } });   // 阿珈 与珞珈的别名撞键：先到先得
graphNodes.set('c', { type: 'event', name: '事件', data: { aliases: ['事件别名'] } });            // 非 character 节点跳过
graphNodes.set('d', { type: 'character', name: '无别名', data: {} });
graphNodes.set('e', { type: 'character', name: 'Alice', data: { aliases: ['ＱＱ', '爱丽丝'] } });  // 全角别名 NFKC 归一后为 'qq'
const buildAliasMapObj = new Function('errLog', `return ({ ${aliasMapSrc} });`)(() => {});
const engine1 = { graph: { nodes: graphNodes } };
const amap = buildAliasMapObj.buildAliasMap.call(engine1);
assert.strictEqual(amap.get('阿珈'), '珞珈', '别名→主名（首写优先：珞珈在前）');
assert.strictEqual(amap.get('珈珈'), '珞珈');
assert.ok(!amap.has('珞珈'), '别名等于主名 → 剔除');
assert.ok(!amap.has('x'), '单字别名 → 剔除');
assert.ok(!amap.has('这是一条超过二十个字符的超级无敌长的伪别名用来测试上限剔除机制是否生效'), '超长伪别名 → 剔除');
assert.strictEqual(amap.get('花花'), '珞花');
assert.ok(!amap.has('事件别名'), '非 character 节点不入映射');
assert.strictEqual(amap.get('qq'), 'Alice', '全角别名 NFKC 归一后入映射（键为归一形）');
assert.ok(!amap.has('alice'), '别名与主名归一后相同（Alice vs alice）→ 剔除');
console.log('✓ 测试 1: buildAliasMap 归一化 + 防碰撞');

// ---------- 测试 2: BM25 _expandAliases 文本层扩展 ----------
function extractInRange(source, name) {
  const idx = source.indexOf(name + '(');
  assert.ok(idx > 0, `找到 ${name}`);
  const bodyStart = source.indexOf('{', idx);
  let depth = 0, end = -1;
  for (let i = bodyStart; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}') { depth--; if (depth === 0) { end = i; break; } }
  }
  return source.slice(idx, end + 1);
}
const tokenSrc = extractInRange(bkSrc.slice(bkSrc.indexOf('class BM25 {')), '_tokenize');
const expandSrc = extractInRange(bkSrc.slice(bkSrc.indexOf('class BM25 {')), '_expandAliases');
const bmObj = new Function(`return ({ ${tokenSrc}, ${expandSrc} });`)();
const amap2 = new Map([['阿珈', '珞珈'], ['alice', '爱丽丝原主名']]);
assert.strictEqual(bmObj._expandAliases('阿珈今天心情怎么样', amap2), '阿珈今天心情怎么样 珞珈', '命中别名 → 附加主名');
assert.strictEqual(bmObj._expandAliases('Ａｌｉｃｅ去哪了', amap2), 'Ａｌｉｃｅ去哪了 爱丽丝原主名', '全角文本经归一化副本命中');
assert.strictEqual(bmObj._expandAliases('完全无关内容', amap2), '完全无关内容', '未命中 → 原样返回');
assert.strictEqual(bmObj._expandAliases('任意文本', null), '任意文本', '空映射 → 原样');
console.log('✓ 测试 2: BM25 _expandAliases 文本层扩展');

// ---------- 测试 3: 端到端——别名扩展让主名记忆被召回 ----------
const bm25ClsStart = bkSrc.indexOf('class BM25 {');
let depth3 = 0, end3 = -1;
for (let i = bkSrc.indexOf('{', bm25ClsStart); i < bkSrc.length; i++) {
  if (bkSrc[i] === '{') depth3++;
  else if (bkSrc[i] === '}') { depth3--; if (depth3 === 0) { end3 = i; break; } }
}
const BM25Ctor = new Function('BM25_dummy', `
  const cls = ${JSON.stringify(bkSrc.slice(bm25ClsStart, end3 + 1))};
  const factory = new Function(cls + '; return BM25;');
  return factory();
`)();
const engine3 = new BM25Ctor();
// d1 只含主名不含场景词，d2 只含场景词不含主名 → 别名扩展是 d1 被召回的唯一通路
engine3.rebuild([
  { id: 'd1', text: '珞珈站在窗边发呆了很久', floor: 1, source: 'bm25' },
  { id: 'd2', text: '图书馆里今天人很多', floor: 2, source: 'bm25' },
  { id: 'd3', text: '晚饭吃了火锅很满足', floor: 3, source: 'bm25' },
]);
const amap3 = new Map([['阿珈', '珞珈']]);
// 查询「阿珈在图书馆」二元切分 = 阿珈/珈在/在图/图书/书馆
//   无扩展：与 d1（珞珈/珈站/站在/…）无 token 交集 → d1 召不回，只有 d2 命中
//   有扩展：命中别名「阿珈」→ 文本层附加主名「珞珈」→ bigram 珞珈 命中 d1
const branch3 = [{ key: 'latestUser', text: '阿珈在图书馆', weight: 1 }];
const noExpand = engine3.searchBranches(branch3, 5, {});
const withExpand = engine3.searchBranches(branch3, 5, { aliasMap: amap3 });
const hitNo = noExpand.find(d => d.id === 'd1');
const hitWith = withExpand.find(d => d.id === 'd1');
assert.ok(!hitNo || hitNo.score === 0, '无扩展：主名记忆 d1 召不回（别名与主名 bigram 无交集）');
assert.ok(noExpand.some(d => d.id === 'd2'), '无扩展：场景词记忆 d2 正常命中（对照组，证明索引可用）');
assert.ok(hitWith && hitWith.score > 0, '有扩展：主名记忆 d1 被召回');
console.log(`  无扩展命中: [${noExpand.map(d => d.id).join(',')}] | 有扩展命中: [${withExpand.map(d => d.id).join(',')}]`);
console.log('✓ 测试 3: 端到端别名扩展召回主名记忆');

// ---------- 测试 4: 开关关闭 → 无扩展行为 ----------
const engine4ctx = { config: { config: { aliasQueryExpansion: false } }, graph: { nodes: graphNodes }, extractCharactersFromContext: () => [] };
const buildQSrc = (function extractNamed(source, name, param) {
  const marker = name + '(' + param + ') {';
  const start = source.indexOf(marker);
  assert.ok(start > 0, `找到方法 ${name}`);
  const bodyStart = source.indexOf('{', start);
  let depth = 0, end = -1;
  for (let i = bodyStart; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}') { depth--; if (depth === 0) { end = i; break; } }
  }
  return source.slice(start, end + 1);
})(src, 'buildQuery', 'context');
const buildQueryObj = new Function('errLog', 'window', `return ({ ${buildQSrc} });`)(() => {}, { SillyTavern: { getContext: () => ({ chat: [], name1: '用户', name2: '珞珈' }) } });
const q = buildQueryObj.buildQuery.call(engine4ctx);
assert.strictEqual(q.aliases, null, '开关关闭 → buildQuery 不产出别名映射（null）');
console.log('✓ 测试 4: 开关关闭 → 无扩展行为');

// ---------- 测试 5: 开关开启但图谱空 → 空映射不炸 ----------
const engine5 = { config: { config: { aliasQueryExpansion: true } }, graph: null, buildAliasMap: buildAliasMapObj.buildAliasMap, extractCharactersFromContext: () => [] };
const q5 = buildQueryObj.buildQuery.call(engine5);
assert.ok(q5.aliases instanceof Map, '图谱缺失容灾 → 返回空 Map');
assert.strictEqual(q5.aliases.size, 0, '空映射');
// 开关开启 + 图谱有别名 → 映射正常产出（正向对照）
const engine5b = { config: { config: { aliasQueryExpansion: true } }, graph: { nodes: graphNodes }, buildAliasMap: buildAliasMapObj.buildAliasMap, extractCharactersFromContext: () => [] };
const q5b = buildQueryObj.buildQuery.call(engine5b);
assert.strictEqual(q5b.aliases.get('阿珈'), '珞珈', '开关开启 → 别名映射进入 query');
console.log('✓ 测试 5: 图谱空容灾 + 开关开启正向对照');

console.log('\nv3.90 专项测试 5/5 全部通过');
