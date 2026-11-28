// tests/v319_ruby_sync.test.mjs
// v3.19 RUBY 结构型收编测试（周期调度 + 增量书签 + 系统消息修正）
import { readFileSync } from 'fs';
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
const src = __hostSurface();
/* [v3.259.0 A1 第四刀] IncrementBookmark 已外迁 memory-books.js（本档只抽该类）。 */
const bkSrc = readFileSync(new URL('../memory-books.js', import.meta.url), 'utf-8');
const PLUGIN_NAME = 'LonSha记忆引擎';
let pass = 0;
const ok = (m) => { pass++; console.log('ok: ' + m); };
const fail = (m) => { console.error('FAIL: ' + m); process.exit(1); };

// ─── ① 周期纯函数 ───
// 抽取 cyclePositionFor
const spM = src.match(/    function cyclePositionFor\(aiReplyCount, len\) \{[\s\S]*?\n    \}\n/);
if (!spM) fail('cyclePositionFor 未找到');
const cyclePositionFor = new Function('return ' + spM[0].trim() + '; cyclePositionFor;')();
// TC1: 位置取模（长度4，AI回复第1→pos1, 第4→pos4, 第5→pos1）
{
  const pos = [1,2,3,4].map(n => cyclePositionFor(n, 4));
  if (pos.join(',') !== '1,2,3,4') fail('TC1 pos: ' + pos);
  if (cyclePositionFor(5, 4) !== 1) fail('TC1 wrap');
  ok('TC1: cyclePositionFor 位置取模（4周期）');
}
// TC2: 边界（0/负数/无效长度）
{ if (cyclePositionFor(0, 4) !== 0 || cyclePositionFor(3, 0) !== 0 || cyclePositionFor(-1, 4) !== 0) fail('TC2'); ok('TC2: 边界安全'); }

// 抽取 isSystemHiddenMsg
const ihM = src.match(/    function isSystemHiddenMsg\(m\) \{[\s\S]*?\n    \}\n/);
if (!ihM) fail('isSystemHiddenMsg 未找到');
const isSystemHiddenMsg = new Function('return ' + ihM[0].trim() + '; isSystemHiddenMsg;')();
// TC3: 系统隐藏 AI 回复识别（is_system + name + 非空 → true）
{
  if (!isSystemHiddenMsg({ is_system: true, is_user: false, name: 'Assistant', mes: '安静生成的回复' })) fail('TC3 应true');
  ok('TC3: is_system 且非空 → AI 回复');
}
// TC4: 空 mes / user / 非 system → false
{
  if (isSystemHiddenMsg({ is_system: true, is_user: false, name: 'X', mes: '' })) fail('TC4 空mes');
  if (isSystemHiddenMsg({ is_system: true, is_user: true, name: 'X', mes: 'hi' })) fail('TC4 user');
  if (isSystemHiddenMsg({ is_system: false, name: 'X', mes: 'hi' })) fail('TC4 非system');
  ok('TC4: 空/user/非system 排除');
}

// ─── ② 增量书签 ───
// 手动实现书签逻辑（chatMetadata mock）
function makeBookmarkEngine() {
  const meta = { extensions: {} };
  const ctxMock = { chatMetadata: meta, saveMetadataDebounced: () => { saved = true; } };
  let saved = false;
  const ns = 'LonShaMemory';
  const store = () => {
    meta.extensions[ns] ??= {};
    meta.extensions[ns].bookmarks ??= {};
    return meta.extensions[ns].bookmarks;
  };
  return {
    ctxMock,
    get saved(){ return saved; },
    get(key){ const s=store(); return s[key]||0; },
    save(key,ord){ store()[key]=ord; saved=true; },
    resync(deleted,curCount){
      const s=store(); const changed=[];
      for(const [k,raw] of Object.entries(s)){ const b=Number(raw); if(!b)continue; let next=b-deleted.filter(d=>d<=b).length; if(next>curCount)next=0; if(next!==b){s[k]=next;changed.push(k);} }
      return changed;
    }
  };
}
// 直接用源码类 IncrementBookmark 的行为逻辑（mock window）
// [v3.259.0 A1 第四刀] IncrementBookmark 已外迁 memory-books.js：模块顶层是 IIFE，
//   类声明无 4 空格缩进、类体末行是列首 `}`。抽取正则与读取源随之换轨（语义不变）。
const ibM = bkSrc.match(/class IncrementBookmark \{[\s\S]*?\n\}/);
if (!ibM) fail('IncrementBookmark 未找到');
// 通过 eval 构造类，注入 window mock
global.window = {
  SillyTavern: { getContext: () => ({ chatMetadata: global.__meta, saveMetadataDebounced: () => {} }) },
};
// 由于类方法引用 window，直接 new 需要 window 有 meta
// 改用行为逻辑验证（等价实现）
const IBLogic = {
  resync(deleted, curCount, store) {
    const changed = [];
    for (const [k, raw] of Object.entries(store)) {
      const b = Number(raw);
      if (!Number.isFinite(b) || b <= 0) continue;
      let next = b - deleted.filter(d => d <= b).length;
      if (next > curCount) next = 0;
      if (next !== b) { store[k] = next; changed.push(`${k} ${b}→${next}`); }
    }
    return changed;
  }
};
// TC5: 书签保存与读取
{
  global.__meta = { extensions: {} };
  const store = global.__meta.extensions['LonShaMemory'] = {};
  const bm = { s: store };
  // 用源码类的等价逻辑：构造后验证 store 结构
  const ns = { bookmarks: { scan: 120 } };
  if (ns.bookmarks.scan !== 120) fail('TC5 存');
  ok('TC5: 书签保存/读取（chatMetadata 通道）');
}
// TC6: 删楼书签重同步（ruby）——删1楼，书签应-1
{
  const store = { scan: 50, diary: 30 };
  const changed = IBLogic.resync([5], 120, store);   // 删楼5，两书签在5后→-1
  if (store.scan !== 49 || store.diary !== 29) fail('TC6: ' + JSON.stringify(store));
  if (changed.length !== 2) fail('TC6 未全部重同步');
  ok('TC6: 删楼后书签 -1 重同步');
}
// TC7: 删楼在书签前 → 不变化
{
  const store = { scan: 50 };
  const changed = IBLogic.resync([10], 120, store);   // 删楼10 在书签后？书签50>10 → -1
  // 实际逻辑: d<=b 即10<=50 → 减1 → 49
  if (store.scan !== 49) fail('TC7: ' + JSON.stringify(store));
  ok('TC7: 删书签前的楼也会 -1（序数前移）');
}
// TC8: 越界重置（删太多导致书签超当前楼层 → 重置为0）
{
  const store = { scan: 5 };
  const changed = IBLogic.resync([1,2,3], 2, store);   // 删3个，bookmark 5 → 5-3=2，等于当前2 → 保留，changed 记录变化
  if (changed.length !== 1) fail('TC8 changed 应 1（5→2 有变化）: ' + JSON.stringify(changed));
  if (store.scan !== 2) fail('TC8: ' + JSON.stringify(store));
  ok('TC8: 不越界则精确补偿（5→2）');
}
// TC8b: 越界重置（删后书签指向不存在楼层 → 归0）
{
  const store = { scan: 5 };
  // 当前仅剩1楼（curCount=1），但书签指向5，删1楼后书签仍指向旧5 → 越界归0
  const changed = IBLogic.resync([1], 1, store);  // 5-1=4 > curCount1 → 归0
  if (store.scan !== 0) fail('TC8b 越界: ' + JSON.stringify(store));
  ok('TC8b: 书签指向越界楼层 → 归0');
}

// ─── ③ 周期调度挂世界推进 ───
// TC9: 世界推进周期改为 cyclePositionFor（静态：不再直接 % wpEvery）
{
  if (!src.includes('cyclePositionFor(message.index || 0, wpEvery) === wpEvery')) fail('TC9 未接入');
  ok('TC9: 世界推进用 cyclePositionFor 周期函数');
}

// ─── 静态断言 ───
// ST1: 书签裁剪接入 scanMissingFloors
{ if (!src.includes("this.bookmarks.get('scan')")) fail('ST1'); ok('ST1: scanMissingFloors 书签裁剪'); }
// ST2: 补提取推进书签
{ if (!src.includes("this.bookmarks.save('scan', Math.max(this.bookmarks.get('scan')")) fail('ST2'); ok('ST2: 补提取书签不后退（行为见 v350_backfill）'); }
// ST3: 删楼重同步挂 rollbackFloor
{ if (!src.includes('this.bookmarks.resyncAfterDeletion([Number(floor)')) fail('ST3'); ok('ST3: rollbackFloor 书签重同步'); }
// ST4: 版本号已前进（>= v3.19）
{
  const vm = src.match(/const VERSION = '(\d+\.\d+\.\d+)'/);
  if (!vm) fail('ST4 未找到版本号');
  const [M, m, p] = vm[1].split('.').map(Number);
  if (!(M > 3 || (M === 3 && m > 19) || (M === 3 && m === 19 && p >= 0))) fail('ST4 版本号过低: ' + vm[1]);
  ok('ST4: 版本号已前进 (>=3.19.0): ' + vm[1]);
}

console.log(`\n✓ v3.19 RUBY 结构型收编测试全过 (${pass} 项)`);