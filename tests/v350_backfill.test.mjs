// tests/v350_backfill.test.mjs
// v3.5 补提取测试：缺口扫描（user/系统/番外/空楼/已覆盖 五类豁免）+ 补提取行为 + 角色节点去重防放大
// 运行: node tests/v350_backfill.test.mjs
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

/* ---------- 提取器 ---------- */
function braceEnd(s, open) {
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
function extractMethod(name) {
    const start = srcI.indexOf(`        ${name}(`);
    if (start < 0) throw new Error('missing method ' + name);
    const brace = srcI.indexOf('{', srcI.indexOf(')', start));
    return 'function ' + srcI.slice(start + 8, braceEnd(srcI, brace) + 1);
}
function extractAsyncMethod(name) {
    const start = srcI.indexOf(`        async ${name}(`);
    if (start < 0) throw new Error('missing async method ' + name);
    const brace = srcI.indexOf('{', srcI.indexOf(')', start));
    return 'async function ' + srcI.slice(start + 14, braceEnd(srcI, brace) + 1); // 跳过 8 空格 + "async "
}

/* ══════════ 1. scanMissingFloors 行为 ══════════ */
{
    const fnSrc = extractMethod('scanMissingFloors');
    const mk = (chat, summaries, omitted, bookmark=0, full=false) => {
        const eng = {
            summary: { summaries },
            bookmarks: { get: () => bookmark },
            isOmittedFloor: (m) => (omitted || []).includes(m),
        };
        const wrapped = new Function('window', 'errLog', `
            ${fnSrc}
            return { scanMissingFloors };
        `);
        const inst = wrapped({ SillyTavern: { getContext: () => ({ chat }) } }, () => {});
        return inst.scanMissingFloors.call(eng, full);
    };

    // 场景1: 基本缺口识别（4楼，1、3 已覆盖，2 缺）
    {
        const old = [{mes:'未覆盖'}];
        assert.deepEqual(mk(old,[],[],4),[]);
        assert.deepEqual(mk(old,[],[],4,true),[0]);
        const chat = [
            { mes: '用户说话', is_user: true },
            { mes: 'AI楼1', is_user: false },
            { mes: 'AI楼2', is_user: false },
            { mes: 'AI楼3', is_user: false },
        ];
        const r = mk(chat, [{ floor: 1 }, { floor: 3 }]);
        assert.deepEqual(r, [2]);
        ok('扫描1: 基本缺口（只报未覆盖的AI楼）');
    }

    // 场景2: 五类豁免——user/系统/番外/空/已覆盖
    {
        const omitMsg = { mes: '番外' };
        const chat = [
            { mes: 'u', is_user: true },                    // 0 user 豁免
            { mes: 'sys', is_system: true },                // 1 系统豁免
            omitMsg,                                        // 2 番外豁免
            { mes: '   ' },                                 // 3 空豁免
            { mes: 'AI已覆盖', is_user: false },            // 4 已覆盖
            { mes: 'AI缺口', is_user: false },              // 5 缺口
        ];
        const r = mk(chat, [{ floor: 4 }], [omitMsg]);
        assert.deepEqual(r, [5]);
        ok('扫描2: 五类豁免全生效');
    }

    // 场景3: 全空聊天
    {
        assert.deepEqual(mk([], []), []);
        ok('扫描3: 空聊天 → 空数组');
    }
}

/* ══════════ 2. backfillFloors 行为（含去重防放大） ══════════ */
{
    const fnSrc = extractAsyncMethod('backfillFloors');
    /* [v3.467.0 修·判据侧欠账] v2026.11 审计修给 `backfillFloors` 加了一处真依赖：
     *   楼文本必须**先剥思维链**再剥标签壳，故方法体里出现 `extractThinkingChain(...)`。
     *   本档旧沙箱只注入了 window/errLog/PLUGIN_NAME，于是每个楼层都抛 ReferenceError，
     *   被方法体自己的 floor 级 catch 吞掉 ⇒ done.fail++ ⇒ `r.ok` 恒 0。
     *   修法：把**真源码**里的该函数体一并注进沙箱（不是给桩 —— 桩会让「先剥思维链」
     *   这条判据变成永远成立的空断言）。函数的真身从合并面抽取，零手抄。
     */
    const SEEKING_TC_SRC = (() => {
        /* 为什么按**缩进**而不是花括号配平抽这段：`extractThinkingChain` 体内含
         *   /```[\s\S]*?```/g 这类正则字面量，其字符类里带引号/斜杠；本档的 braceEnd
         *   只跳字符串不跳正则（v3282 档头已记录过这个失步形态），实测在这里截出
         *   32691 行的失步体 → `SyntaxError: missing ) after argument list`。
         *   宿主面里函数声明的缩进恒为 4 空格，函数体结束行是缩进 <=4 的单独 `}`，
         *   故用「行首缩进」定位尾部，与体内有什么字符无关。 */
        const lines = srcI.split(String.fromCharCode(10));
        let start = -1;
        for (let i = 0; i < lines.length; i++) {
            if (/^[ \t]*function extractThinkingChain[ \t]*\(/.test(lines[i])) { start = i; break; }
        }
        if (start < 0) throw new Error('缺 extractThinkingChain —— 判据沙箱与真源脱节');
        const indent = lines[start].match(/^[ \t]*/)[0].length;
        let end = -1;
        for (let i = start + 1; i < lines.length; i++) {
            const m = lines[i].match(/^([ \t]*)\}[ \t]*$/);
            if (m && m[1].length <= indent) { end = i; break; }
        }
        if (end < 0) throw new Error('extractThinkingChain 尾部未闭合（抽面与真源脱节）');
        const body = lines.slice(start, end + 1).join(String.fromCharCode(10));
        if (!/function extractThinkingChain/.test(body) || body.length < 200) {
            throw new Error('extractThinkingChain 抽面异常短（' + body.length + ' 字符）');
        }
        return body;
    })();
    const makeEnv = (chat, extracted, graphState) => {
        const calls = { summary: [], addNode: [], addEdge: [] };
        const eng = {
            config: { config: { extractionLockEnabled: false, debugMode: false } },
            mutex: { acquire: async () => true, release: () => {} },
            isOmittedFloor: () => false,   // [v3.80] A: 番外楼防护 mock（引擎侧真实存在）
            cleanMessageText: (t) => t,
            extractMemoryWithLLM: async () => extracted,
            resolveCharacterName: (n) => String(n || '').trim().toLowerCase(),
            summary: { createSummary: async (m, s) => calls.summary.push({ floor: m.index, s }) },
            graph: {
                findByNames: (names) => {
                    const found = [];
                    for (const n of names) {
                        if ((graphState || []).includes(n)) found.push({ type: 'character', name: n });
                    }
                    return found;
                },
                addNode: (nd) => { calls.addNode.push(nd); return 'nid_' + calls.addNode.length; },
                addEdge: (e) => { calls.addEdge.push(e); return 'eid'; },
            },
            storage: { save: async () => true },
            recordSaveSource() {}, recordSaveFailed() {},
            bookmarks: { get: () => 0, save: (key,floor) => calls.bookmark=floor },
            collectExport: () => ({}),
            getCurrentChatId: () => 'c1',
            _mutationEpoch: 0,
            _scopeData: (x) => x,   // [v3.145] 补 mock：缺字段会让租约判据把 epoch 当 undefined 而误判失效
            _staleTaskDropped: 0,
            _leaseValid(lease) { return !lease || (lease.chatId === 'c1' && lease.epoch === this._mutationEpoch); },
            _leaseDrop() {},
        };
        const wrapped = new Function('window', 'errLog', 'PLUGIN_NAME', `
            ${SEEKING_TC_SRC}
            ${fnSrc}
            return { backfillFloors };
        `);
        const inst = wrapped({ SillyTavern: { getContext: () => ({ chat }) } }, () => {}, 'LonSha记忆引擎');
        return { eng, calls, run: (floors, cb) => inst.backfillFloors.call(eng, floors, cb) };
    };
    for (const mode of ['refused','throw','busy','partial','stale','success','old']) {
        const {eng,calls,run} = makeEnv([{mes:'A'},{mes:'B'}],{summary:'摘要'},[]);
        let saves=0, released=0;
        eng.mutex.release=()=>released++;
        eng.storage.save=async()=>{
            saves++;
            if(mode==='stale') eng._mutationEpoch++;
            if(mode==='throw') throw Error('fixture');
            return mode!=='refused';
        };
        if(mode==='busy') eng.mutex.acquire=async()=>null;
        if(mode==='old') eng.bookmarks.get=()=>10;
        if(mode==='partial') eng.extractMemoryWithLLM=async m=>m.index===0?{summary:'A'}:{};
        const result=await run([0,1]);
        assert.equal(saves,mode==='busy'?0:1,mode);
        assert.equal(released,mode==='busy'?0:1,mode);
        assert.equal(result.ok,mode==='busy'?0:mode==='partial'?1:2,mode);
        assert.equal(result.fail,mode==='partial'?1:0,mode);
        assert.equal(!!result.busy,mode==='busy',mode);
        assert.equal(!!result.stale,mode==='stale',mode);
        assert.equal(result.persisted,mode==='busy'?null:['success','partial','old'].includes(mode),mode);
        assert.equal(calls.bookmark,mode==='old'?10:mode==='success'?2:undefined,mode);
    }

    for (const mixed of [false, true]) {
        const {eng,calls,run} = makeEnv([{mes:'A'},{mes:'B'}],{summary:'摘要'},[]);
        const extracted = []; let saves = 0;
        eng.summary.summaries = [];
        eng.mutex.acquire = async () => { eng.summary.summaries.push({floor:0}); return true; };
        eng.extractMemoryWithLLM = async m => { extracted.push(m.index); return {summary:m.mes}; };
        eng.storage.save = async () => { saves++; return true; };
        const result = await run(mixed ? [0,1,1] : [0]);
        assert.deepEqual(extracted, mixed ? [1] : []);
        assert.equal(result.skipped, mixed ? 2 : 1);
        assert.equal(saves, mixed ? 1 : 0);
        assert.equal(calls.bookmark, mixed ? 2 : undefined);
    }

    // 场景1: 正常补提一楼——摘要+角色(新建)+事件+关系
    {
        const chat = [{ mes: 'x' }, { mes: 'AI正文', is_user: false }];
        const extracted = {
            summary: '他拿起了剑。',
            characters: ['林澈'],
            events: [{ type: '战斗', participants: ['林澈'] }],
            relationships: [{ from: '林澈', to: '苏晚', type: '搭档', attitude: 'positive' }],
        };
        const { calls, run } = makeEnv(chat, extracted, []);
        const r = await run([1]);
        assert.equal(r.ok, 1);
        assert.equal(calls.summary.length, 1);
        assert.equal(calls.addNode.filter(n => n.type === 'character').length, 1);
        assert.equal(calls.addNode.filter(n => n.type === 'event').length, 1);
        assert.equal(calls.addEdge.length, 2); // participated_in + 搭档
        ok('补提1: 摘要+角色+事件+关系全写入');
    }

    // 场景2: 角色节点去重——已存在「林澈」不再 addNode
    {
        const chat = [{ mes: 'x' }, { mes: 'AI正文', is_user: false }];
        const extracted = { summary: 's', characters: ['林澈'], events: [], relationships: [] };
        const { calls, run } = makeEnv(chat, extracted, ['林澈']);
        await run([1]);
        assert.equal(calls.addNode.filter(n => n.type === 'character').length, 0, '已存在角色不重复建');
        ok('补提2: 角色节点先查后建（防历史重灌放大）');
    }

    // 场景3: 上限保护（>30 楼截断）
    {
        const chat = Array.from({ length: 50 }, (_, i) => ({ mes: 'AI' + i, is_user: false }));
        const extracted = { summary: 's' };
        const { calls, run } = makeEnv(chat, extracted, []);
        const r = await run(chat.map((_, i) => i));
        assert.equal(calls.summary.length, 30, '最多补 30 楼');
        assert.equal(r.ok, 30);
        ok('补提3: 单次上限 30 楼');
    }

    // 场景4: 空楼跳过
    {
        const chat = [{ mes: 'x' }, { mes: '' }];
        const extracted = { summary: 's' };
        const { calls, run } = makeEnv(chat, extracted, []);
        const r = await run([1]);
        assert.equal(r.skipped, 1);
        assert.equal(calls.summary.length, 0);
        ok('补提4: 空楼跳过');
    }
}

/* ══════════ 3. UI 接入（静态断言） ══════════ */
{
    assert.ok(srcS.includes('id="ls-backfill"'), '按钮存在');
    assert.ok(srcS.includes("overlay.querySelector('#ls-backfill')?.addEventListener('click'"), '事件绑定存在（面板分层后绑定统一带空值守卫：机器面不渲染玩家控件，未取到即短路）');
    const declIdx = srcS.indexOf("const overlay = makeSheet('lonsha-settings-overlay'");
    const bindIdx = srcS.indexOf("overlay.querySelector('#ls-backfill')");
    assert.ok(declIdx < bindIdx, '绑定在 overlay 声明之后（无 TDZ）');
    assert.ok(srcI.includes("['补提取',"), 'selfCheck 缺楼计数存在');
    ok('UI1: 按钮+绑定+诊断计数齐全，无 TDZ');
}

console.log(`\n✓ v3.5 补提取测试全过 (${pass} 项)`);