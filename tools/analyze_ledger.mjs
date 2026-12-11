import fs from 'node:fs';
import path from 'node:path';
import { stripComments } from '../tests/_audit_lib.mjs';

const ROOT = process.cwd();
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
const extraJs = manifest.extra_js || [];

function getProdFiles(dir) {
  let res = [];
  for (const n of fs.readdirSync(dir)) {
    if (n === 'node_modules' || n === '.git' || n === 'tests' || n === 'tools' || n.startsWith('.')) continue;
    const p = path.join(dir, n);
    const st = fs.statSync(p);
    if (st.isDirectory()) {
      res = res.concat(getProdFiles(p));
    } else if (n.endsWith('.js') || n.endsWith('.mjs') || n.endsWith('.cjs')) {
      res.push(path.relative(ROOT, p));
    }
  }
  return res;
}

const prodFiles = getProdFiles(ROOT);
const fileCodeMap = new Map();
for (const pf of prodFiles) {
  fileCodeMap.set(pf, stripComments(fs.readFileSync(path.join(ROOT, pf), 'utf8')));
}

// 抽取每个模块公开的专属全局符号 (window.LonShaXXX, globalThis.XXX 等)
function extractModuleGlobals(modFile) {
  const code = fileCodeMap.get(modFile) || '';
  const globals = new Set();
  const names = new Set();

  /* [L30 订正] 三套外露写法本仓并存，**按前缀认一种就会把另一半判成零调用**：
   *   ① window.LonShaXxx = ...        （老写法）
   *   ② globalThis.LonShaXxx = ...    （player-continuity / memory-mode / chapter-arc /
   *                                    season-export / world-clock-reader 都写这一种）
   *   ③ root.LonShaXxx = ...          （IIFE 里 root 绑到 globalThis 的兼容分支）
   * 而消费侧更乱：同一个模块，index.js 用 window.LonShaXxx 读，别的层用
   * globalThis.LonShaXxx?.xxx 读。故判据必须统一到**裸名**上数消费，
   * 前缀只用来给人看（surface 字段）。
   * 这条修的是判据，不是产物：修前报 12 个「没人读的模块」，其中一半是这条形态漏的。 */
  const add = (prefix, name) => { globals.add(`${prefix}.${name}`); names.add(name); };

  for (const m of code.matchAll(/window\.(LonSha[A-Za-z0-9_]+)\s*=/g)) add('window', m[1]);
  for (const m of code.matchAll(/globalThis\.(LonSha[A-Za-z0-9_]+)\s*=/g)) add('globalThis', m[1]);
  for (const m of code.matchAll(/root\.(LonSha[A-Za-z0-9_]+)\s*=/g)) add('root', m[1]);

  // globalThis.XXXLib = ...（另一族：*Lib 命名）
  for (const m of code.matchAll(/globalThis\.([A-Za-z0-9_]+Lib)\s*=/g)) add('globalThis', m[1]);

  return { globals: Array.from(globals), names: Array.from(names) };
}

const ledger = {};

for (const modFile of extraJs) {
  const baseName = modFile.replace(/\.js$/, '');
  const { globals: modGlobals, names: modNames } = extractModuleGlobals(modFile);
  
  let prodCallSites = 0;
  const callers = [];

  for (const [pf, code] of fileCodeMap.entries()) {
    if (pf === modFile) continue;

    // 1. 文件级显式绑定/引入: require('./xxx') | import ... from './xxx' | _moduleLib(..., 'xxx.js')
    const fileRefRegex = new RegExp(`['"\`][./]*${modFile}['"\`]|['"\`][./]*${baseName}['"\`]|_moduleLib\\([^,]+,[\\s]*['"\`]${modFile}['"\`]\\)`, 'g');
    const fMatches = code.match(fileRefRegex);
    if (fMatches) {
      prodCallSites += fMatches.length;
      callers.push({ file: pf, count: fMatches.length, type: 'file_binding' });
    }

    // 2. 独占全局符号引用（排除定义处）—— 按**裸名**数，三种前缀写法都算同一个模块
    for (const g of modNames) {
      const gRegex = new RegExp(`\\b${g}\\b`, 'g');
      const gMatches = code.match(gRegex);
      if (gMatches) {
        prodCallSites += gMatches.length;
        callers.push({ file: pf, count: gMatches.length, type: 'exclusive_global', symbol: g });
      }
    }
  }

  ledger[modFile] = {
    module: modFile,
    surface: modGlobals.length > 0 ? modGlobals : [baseName],
    prod_call_sites: prodCallSites,
    allowed: prodCallSites > 0 ? 1 : 0,
    why: prodCallSites > 0 ? 'active' : '',
    callers: callers.slice(0, 5),
  };
}

console.log('Total modules analyzed:', Object.keys(ledger).length);
const zero = Object.values(ledger).filter(e => e.prod_call_sites === 0);
console.log('Zero call sites count:', zero.length);
console.log('memory-supersede callers:', ledger['memory-supersede.js']);
for (const z of zero) {
  console.log(`- ${z.module}`);
}