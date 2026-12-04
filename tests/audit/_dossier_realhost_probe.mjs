/* ============================================================
 * tests/audit/_dossier_realhost_probe.mjs —— dossier-v1 的真宿主取证探针
 * ------------------------------------------------------------
 * 【为什么需要它（而不是再写一份单测）】
 *   dossier-v1 的 28 条判据全跑在 Node 沙箱里：四份 IIFE 被依次塞进同一个 vm 上下文。
 *   那只证明「代码在沙箱里自洽」，**不证明它在真 SillyTavern 页面里装起来了、也不证明
 *   真引擎的那三个接线点拿得到这四份模块**。本仓已有先例：v3.300.0 之前宿主根本不加载
 *   extra_js，沙箱全绿而产品面全空 —— 这类失效只有真宿主能看见。
 *
 * 【本探针回答的五个问题（各自独立记读数，互不掩盖）】
 *   ① mount  ：真页面 `window.LonShaDossier{Schema,Store,Parse,Inject}` 四件是否都在，
 *              `census()` 是否报 6 类 / 57 列，四个 selfCheck 是否都 ok。
 *   ② spec   ：紧凑档是否「列键一个不少」，长度是否 ≤1400，以及引擎取 token 的那条闭包
 *              在真页面里取到的是紧凑档而不是可见占位文案。
 *   ③ write  ：用真模块跑「新建 → 空串补写（不许覆盖）→ `-` 清空 → 换叫法归并」，
 *              断言三条合并纪律在**真页面实例**上成立。
 *   ④ persist：`engine.collectExport()` 里是否真带 `lonshaDossierState`，清空后
 *              `engine.restoreFromPayload()` 是否按 `hydrateState` 重建出同一份计数与列值。
 *   ⑤ inject ：按引擎的预算口径渲一块，验「省略如实交代」与「焦点优先」。
 *
 * 【刻意不做的两件事（诚实边界）】
 *   · **不调 LLM**：提取质量（模型到底会不会按 57 列填）不是本探针能回答的。
 *   · **不写产品存档**：跑完把 `_dossierState` 逐字还原（原值 undefined 就还 undefined）。
 *
 * 【与既有真宿主探针的关系】
 *   与 `_realhost_suite.mjs` / `_mo1_realhost_probe.mjs` / `_mo2_realbrowser_probe.mjs`
 *   **各持一份 CDP 通道**（理由同 v3284 的副本登记：让一份证据通道 import 另一份，会把两套
 *   会话/端口假设耦在一起）。为了不制造新的逐字副本簇，本文件的通道写成「单函数 + 扁平
 *   句柄」形态（`openPage()` + 扁平 `send/js`），与它们的类方法形态不同形。
 *
 * 用法：node tests/audit/_dossier_realhost_probe.mjs [--json]
 * 退出码：0 = 五段读数全成立；1 = 读数成立但检出真缺陷；2 = 环境缺失 / 探针自身失效。
 * ============================================================ */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const WANT_JSON = process.argv.slice(2).includes('--json');
const BIN = process.env.LONSHA_CHROME || '/root/.cache/ms-playwright/chromium-1148/chrome-linux/chrome';
const ST_URL = process.env.LONSHA_ST_URL || 'http://127.0.0.1:8123/';
const EXT = process.env.LONSHA_EXT_DIR || '/tmp/st/data/default-user/extensions/lonsha-memory-plugin';
const PROFILE = '/tmp/dossier_probe_profile';
const OUT = path.join(HERE, 'dossier_realhost_readings.json');

const readings = [];
const defects = [];
const note = (block, key, val, src) => readings.push({ block, key, value: val, source: src });
const flag = (block, msg) => defects.push({ block, msg });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

let repoVersion = '';
function bail(msg, why, env) {
    console.error('[dossier-probe] 环境缺失或探针失效：' + msg + (why ? '（' + why + '）' : ''));
    if (process.env.LONSHA_PROBE_NO_WRITE !== '1') {
        try {
            fs.writeFileSync(OUT, JSON.stringify({
                schema: 'dossier-realhost@1',
                generatedAt: new Date().toISOString(),
                version: repoVersion || null,
                verdict: 'environment-unavailable',
                cause: why || 'unclassified',
                env: env && typeof env === 'object' ? env : {},
                reason: String(msg),
                note: '这是「跑不了」的成因记录，不是真机通过；真机结论只能由真机给。',
                source: 'tests/audit/_dossier_realhost_probe.mjs bail',
            }, null, 2) + '\n', 'utf8');
        } catch (_e) { /* 落盘失败不掩盖原始成因 */ }
    }
    process.exit(2);
}

try {
    repoVersion = String(JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8')).version);
} catch (_e) { bail('读不到仓库 manifest.json', 'repo-unreadable', { root: ROOT }); }

const depManifest = path.join(EXT, 'manifest.json');
if (!fs.existsSync(depManifest)) bail('真宿主插件目录缺 manifest.json', 'deploy-missing', { ext: EXT });
let depVersion = '';
try { depVersion = String(JSON.parse(fs.readFileSync(depManifest, 'utf8')).version); }
catch (_e) { bail('部署的 manifest.json 解析失败', 'deploy-unreadable', { ext: EXT }); }
if (depVersion !== repoVersion) {
    /* 测旧版比测不出来更坏：读数会挂到错误版本的账上。 */
    bail('部署是 ' + depVersion + '、仓库是 ' + repoVersion + ' —— 先同步仓库文件到 ' + EXT,
        'deploy-version-mismatch', { deployed: depVersion, repo: repoVersion });
}
if (!fs.existsSync(BIN)) bail('Chromium 不在 ' + BIN, 'browser-missing', { bin: BIN });
const stStatus = await fetch(ST_URL, { method: 'GET' }).then((r) => r.status).catch(() => 0);
if (stStatus !== 200) bail('ST 未就绪：' + ST_URL, 'st-not-ready', { stStatus, stUrl: ST_URL });

note('pre', 'version', repoVersion, '仓库 manifest.version（与真宿主部署版本逐字相同）');

/* ── 通道：单函数 + 扁平句柄（见文件头「与既有探针不同形」） ── */
function openPage() {
    fs.rmSync(PROFILE, { recursive: true, force: true });
    const proc = spawn(BIN, [
        '--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
        '--remote-debugging-port=0', '--user-data-dir=' + PROFILE, '--window-size=1200,860', 'about:blank',
    ], { stdio: ['ignore', 'pipe', 'pipe'], detached: true });
    const stderr = [];
    const endpoint = new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error('30s 内没拿到 ws 端点')), 30000);
        proc.stderr.on('data', (chunk) => {
            stderr.push(chunk.toString());
            const hit = /ws:\/\/[^\s]+/.exec(stderr.join(''));
            if (hit) { clearTimeout(timer); resolve(hit[0]); }
        });
        proc.on('exit', (code) => { clearTimeout(timer); reject(new Error('浏览器提前退出 code=' + code)); });
    });
    return { proc, endpoint, stderr };
}
const launched = openPage();
const wsUrl = await launched.endpoint.catch((e) => bail(String(e.message), 'browser-spawn',
    { bin: BIN, stderr: launched.stderr.join('').slice(0, 200) }));
const reap = () => {
    try { process.kill(-launched.proc.pid, 'SIGKILL'); } catch (_e) { /* 组可能已不存在 */ }
    try { launched.proc.kill('SIGKILL'); } catch (_e) { /* 兜底 */ }
};

const socket = new WebSocket(wsUrl);
await new Promise((res, rej) => {
    socket.addEventListener('open', res, { once: true });
    socket.addEventListener('error', () => rej(new Error('ws 握手失败')), { once: true });
}).catch((e) => { reap(); bail(String(e.message), 'cdp-handshake', { wsUrl }); });

let seq = 0;
const pending = new Map();
const errors = [];
socket.addEventListener('message', (ev) => {
    let frame;
    try { frame = JSON.parse(ev.data); } catch (_e) { return; }
    if (frame.method === 'Runtime.exceptionThrown') {
        const d = frame.params && frame.params.exceptionDetails;
        errors.push((d && ((d.exception && d.exception.description) || d.text)) || 'unknown');
    }
    const slot = frame.id != null ? pending.get(frame.id) : null;
    if (!slot) return;
    pending.delete(frame.id);
    frame.error ? slot.rej(new Error(JSON.stringify(frame.error))) : slot.res(frame.result);
});
const send = (method, params = {}, sessionId) => new Promise((res, rej) => {
    const id = ++seq;
    pending.set(id, { res, rej });
    socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    setTimeout(() => { if (pending.delete(id)) rej(new Error(method + ' 超时')); }, 60000);
});

const targetId = (await send('Target.createTarget', { url: 'about:blank' })).targetId;
const sid = (await send('Target.attachToTarget', { targetId, flatten: true })).sessionId;
await send('Page.enable', {}, sid);
await send('Runtime.enable', {}, sid);
const js = async (expression) => {
    const r = await send('Runtime.evaluate', {
        expression, awaitPromise: true, returnByValue: true, allowUnsafeEvalBlockedByCSP: true,
    }, sid);
    if (r.exceptionDetails) {
        const d = r.exceptionDetails;
        throw new Error('页面求值抛错：' + ((d.exception && d.exception.description) || d.text));
    }
    return r.result ? r.result.value : undefined;
};

/* ── 打开真 ST，轮询等插件装载（不死等常数秒：读早了会把「还没装完」当成「不在场」） ── */
await send('Page.navigate', { url: ST_URL }, sid);
const deadline = Date.now() + 90000;
let boot = null;
while (Date.now() < deadline) {
    await wait(1500);
    try {
        boot = await js(`(() => {
            const g = window, p = g.LonShaMemory;
            return {
                st: !!(g.SillyTavern && g.SillyTavern.getContext),
                plugin: !!p,
                init: !!(p && p.initialized),
                extra: p && p._extraJsLoad ? p._extraJsLoad.status : null,
                dossier: ['LonShaDossierSchema', 'LonShaDossierStore', 'LonShaDossierParse', 'LonShaDossierInject']
                    .filter((k) => !!g[k]).length
            };
        })()`);
    } catch (_e) { boot = null; }
    if (boot && boot.st && boot.plugin && boot.init && boot.extra === 'ok' && boot.dossier === 4) break;
}
if (!boot || boot.extra !== 'ok' || boot.dossier !== 4) {
    note('mount', 'boot', boot, '真页面装载现场（未达到 ok ⇒ 后面各段不可信）');
    reap();
    bail('插件未装载完成：' + JSON.stringify(boot), 'plugin-not-loaded', { boot });
}

/* ── ① mount ── */
const mount = await js(`(() => {
    const S = window.LonShaDossierSchema, St = window.LonShaDossierStore;
    const P = window.LonShaDossierParse, I = window.LonShaDossierInject;
    const c = S && typeof S.census === 'function' ? S.census() : null;
    return {
        has: [!!S, !!St, !!P, !!I],
        census: c,
        specVersion: S ? S.SPEC_VERSION : null,
        selfCheck: {
            schema: S && typeof S.selfCheck === 'function' ? S.selfCheck() : null,
            store: St && typeof St.selfCheck === 'function' ? St.selfCheck() : null,
            parse: P && typeof P.selfCheck === 'function' ? P.selfCheck() : null,
            inject: I && typeof I.selfCheck === 'function' ? I.selfCheck() : null,
        },
    };
})()`);
note('mount', 'globals', mount.has, '真页面 window.LonShaDossier{Schema,Store,Parse,Inject} 是否存在');
note('mount', 'census', mount.census, '真页面 LonShaDossierSchema.census()');
note('mount', 'specVersion', mount.specVersion, '真页面 LonShaDossierSchema.SPEC_VERSION');
for (const [k, v] of Object.entries(mount.selfCheck || {})) {
    note('mount', 'selfCheck.' + k, v, '真页面 ' + k + '.selfCheck()');
}
if (!mount.has.every(Boolean)) flag('mount', '四份内核在真页面没有全装起来：' + JSON.stringify(mount.has));
if (!mount.census || mount.census.kinds !== 6 || mount.census.columns !== 57) {
    flag('mount', 'census 不是 6 类 / 57 列：' + JSON.stringify(mount.census));
}
for (const [k, v] of Object.entries(mount.selfCheck || {})) {
    if (!v || v.ok !== true) flag('mount', k + '.selfCheck 在真页面未通过：' + JSON.stringify(v));
}

/* ── ② spec（含「引擎取 token 的那条闭包」） ── */
const spec = await js(`(() => {
    const S = window.LonShaDossierSchema;
    const full = S.specText();
    const compact = S.specText(null, { mode: 'compact' });
    const keys = S.kindKeys().flatMap((k) => S.columns(k).map((c) => c.key));
    const missing = keys.filter((k) => compact.indexOf(k) < 0);
    /* 引擎侧接线（**不调 LLM**）：真机上的 extractionPrompt 模板里必须真有 {{DOSSIER_SPEC}} 占位符，
     *   并且按引擎同一份真源（fuzzy-patch.patchTokens）把它填进去之后，必须出现列键、不得残留占位文案。
     *   为什么不用「取模块 → specText」那种同形闭包来自证：那等于把模块读一遍，**测不到模板那一头**。
     *   真实失效形态是「模块装着、占位符没进模板」——列规格永远到不了模型，而两者单看都正常（v3.300.0 同型）。 */
    const p = window.LonShaMemory;
    const cfg = (p && p.engine && p.engine.config && p.engine.config.config) || null;
    const tpl = cfg ? String(cfg.extractionPrompt || '') : '';
    const phTokens = tpl.match(/\{\{\s*DOSSIER_SPEC\s*\}\}/g) || [];
    const phCount = phTokens.length;
    /* 填进去的文本长度应当是**纯替换**的结果：模板长 - 占位符总长 + 填进去的档长。
     *   能照出两类静默失效：① patchTokens 顺手做了 trim / normalize（长度对不上）；
     *   ② 模板里有第二个占位符写法没被计入（phCount 与 phLenSum 会不同步）。 */
    const phLenSum = phTokens.reduce((a, x) => a + x.length, 0);
    const FP = window.LonShaFuzzyPatch;
    let fill = null;
    if (tpl && FP && typeof FP.patchTokens === 'function') {
        const r = FP.patchTokens(tpl, { DOSSIER_SPEC: compact });
        const txt = String(r.text || '');
        fill = {
            total: r.total, applied: (r.applied || []).length,
            missed: r.missed || [], modes: r.modes || {},
            len: txt.length,
            hasKeys: txt.indexOf('appearance') >= 0 && txt.indexOf('secret') >= 0,
            hasPlaceholder: txt.indexOf('档案列规格未加载') >= 0,
            stillHasToken: txt.indexOf('{{DOSSIER_SPEC}}') >= 0,
        };
    }
    return {
        fullLen: full.length, compactLen: compact.length,
        keyCount: keys.length, missing,
        tplLen: tpl.length, phCount, fill,
        phLenSum, expectFilledLen: tpl.length - phLenSum + compact.length,
    };
})()`);
note('spec', 'fullLen', spec.fullLen, '真页面 S.specText() 长度（满档）');
note('spec', 'compactLen', spec.compactLen, '真页面 S.specText(null,{mode:"compact"}) 长度');
note('spec', 'keyCount', spec.keyCount, '真页面 kindKeys()×columns() 的列键总数');
note('spec', 'missingInCompact', spec.missing, '紧凑档里缺的列键（期望空：少一个键那一列就永远填不进来）');
note('spec', 'promptWiring', {
    tplLen: spec.tplLen, placeholderCount: spec.phCount, fill: spec.fill,
}, '★ 真机 extractionPrompt 模板里 {{DOSSIER_SPEC}} 的个数 + 按真源 fuzzy-patch 填进去后的读数');
note('spec', 'lenArithmetic', {
    tplLen: spec.tplLen, phLenSum: spec.phLenSum, compactLen: spec.compactLen,
    expectFilledLen: spec.expectFilledLen,
    actualFilledLen: spec.fill ? spec.fill.len : null,
    delta: spec.fill ? spec.fill.len - spec.expectFilledLen : null,
}, '★ 填进去的长度是否等于「模板长 - 占位符长 + 紧凑档长」（纯替换，不许顺手 trim）');
if (spec.compactLen > 1400) flag('spec', '紧凑档超过 1400 字：' + spec.compactLen);
if (spec.missing.length) flag('spec', '紧凑档缺列键：' + spec.missing.join(','));
if (!spec.tplLen) flag('spec', '真页面取不到 engine.config.config.extractionPrompt（模板面不可读）');
if (!spec.phCount) flag('spec', '真机 extractionPrompt 模板里没有 {{DOSSIER_SPEC}} 占位符（列规格到不了模型）');
else if (!spec.fill) flag('spec', '真页面取不到 LonShaFuzzyPatch.patchTokens（占位符填不进去）');
else {
    if (spec.fill.len !== spec.expectFilledLen) {
        flag('spec', '填进去的 prompt 长度不自洽：实际 ' + spec.fill.len + ' ≠ 期望 ' + spec.expectFilledLen
            + '（模板 ' + spec.tplLen + ' - 占位符 ' + spec.phLenSum + ' + 紧凑档 ' + spec.compactLen + '）');
    }
    if (!spec.fill.hasKeys) flag('spec', '填进去的 prompt 文本里找不到档案列键（appearance/secret）');
    if (spec.fill.hasPlaceholder) flag('spec', '填进去的 prompt 里仍是「档案列规格未加载」占位文案');
    if (spec.fill.stillHasToken) flag('spec', '填完仍残留 {{DOSSIER_SPEC}}');
}

/* ── ③ write：三条合并纪律在真页面实例上跑（六类身份列各按真 schema） ── */
const write = await js(`(() => {
    const St = window.LonShaDossierStore, P = window.LonShaDossierParse, S = window.LonShaDossierSchema;
    const st = St.createState();
    /* 六类的身份列**不一样**（人物/地点/势力/物品=name、事件=title、编年=period）。
     *   探针必须按真 schema 的身份列喂样本 —— 喂错被 rejected 只能说明探针写错了样本，
     *   说明不了产品好坏。故这里连 kinds 与 idFrom 一起取回来当读数。 */
    const idFrom = {};
    for (const k of S.kindKeys()) idFrom[k] = S.idField(k);
    const r1 = P.apply(st, {
        characters: [
            { name: '阿绣', identity: '药庐学徒', appearance: '左眉一道旧疤', faction: '药王谷', secret: '替师父顶罪' },
            { name: '药王', identity: '谷主', goal: '守住丹方' },
        ],
        locations: [{ name: '药庐', parent: '南街', links: '渡口、后山' }],
        factions: [{ name: '药王谷', ideology: '不卖假药' }],
        items: [{ name: '铜镜', function: '照人' }],
        events: [{ title: '夜里翻墙', place: '药庐', participants: '阿绣', process: '阿绣翻墙被抓', result: '被药王撞见' }],
        chronicles: [{ period: '元熙三年', summary: '药王谷封谷' }],
    }, { floor: 3, canon: (n) => n });
    const afterCreate = St.counts(st);
    /* 第二轮：只给空串与缺列 —— 一条旧值都不许被抹掉（「越记越少」的直接反例） */
    P.apply(st, { characters: [{ name: '阿绣', appearance: '', personality: '' }] }, { floor: 4, canon: (n) => n });
    const kept = St.get(st, 'character', '阿绣');
    /* 第三轮：显式清空（列值 '-'）—— 必须真的清掉，并且留痕 */
    P.apply(st, { characters: [{ name: '阿绣', secret: '-' }] }, { floor: 5, canon: (n) => n });
    const afterClear = St.get(st, 'character', '阿绣');
    /* 第四轮：换叫法（绣娘）+ 自报别名 —— 必须归并成既有行并留别名，不许分叉 */
    const r4 = P.apply(st, { characters: [{ name: '绣娘', aliases: '阿绣', status: '在药庐养伤' }] }, { floor: 6, canon: (n) => n });
    const afterAlias = St.counts(st);
    const merged = St.get(st, 'character', '绣娘') || St.get(st, 'character', '阿绣');
    /* 第五轮：**引擎真实口径的 canon** —— 引擎每轮先按已知名单把名字归一，再交给 store。
     *   这里在同一位置注入「绣娘→阿绣」，验 renames 读数真会出现、且仍只落在阿绣这一行上。 */
    const r5 = P.apply(st, { characters: [{ name: '绣娘', goal: '查清师父旧案' }] },
        { floor: 7, canon: (n) => (n === '绣娘' ? '阿绣' : n) });
    const afterCanon = St.get(st, 'character', '阿绣');
    const loc = St.get(st, 'location', '药庐');
    return {
        afterCreate, idFrom,
        keptAppearance: kept && kept.fields ? kept.fields.appearance : null,
        keptIdentity: kept && kept.fields ? kept.fields.identity : null,
        afterClearSecret: afterClear && afterClear.fields ? afterClear.fields.secret : null,
        clearedStat: st.stats ? st.stats.cleared : null,
        renames: (r4.renames || []).slice(0, 3),
        afterAlias,
        mergedName: merged ? merged.id : null,
        mergedStatus: merged && merged.fields ? merged.fields.status : null,
        canonRenames: (r5.renames || []).slice(0, 3),
        canonGoal: afterCanon && afterCanon.fields ? afterCanon.fields.goal : null,
        canonRows: St.counts(st).character,
        /* 样本里故意塞了一个**势力类不存在**的列 ideology：未知列必须被丢掉并计入 droppedKeys，
         *   不许硬塞进行里（硬塞会让「档案列」变成随便什么键都能进的无底洞）。 */
        factionIdeology: (() => {
            const f = St.get(st, 'faction', '药王谷');
            return (f && f.fields && Object.prototype.hasOwnProperty.call(f.fields, 'ideology')) ? String(f.fields.ideology) : null;
        })(),
        locParent: loc && loc.fields ? loc.fields.parent : null,
        locLinks: loc && loc.fields ? loc.fields.links : null,
        stats: st.stats,
        r1: {
            created: r1.created, patched: r1.patched, rejected: r1.rejected, droppedKeys: r1.droppedKeys,
            parseFail: r1.parseFail, absent: r1.absent, coerced: r1.coerced,
            rejects: (r1.rejects || []).slice(0, 3), notes: (r1.notes || []).slice(0, 3),
        },
    };
})()`);
note('write', 'identityColumns', write.idFrom, '真页面按 schema 取回的六类身份列名（探针样本必须照它喂）');
note('write', 'afterCreate', write.afterCreate,
    '★ 真页面 Parse.apply 新建六类后的 Store.counts()（六类各 1 条才算六类都接通）');
note('write', 'emptyStringKeepsOld', {
    appearance: write.keptAppearance, identity: write.keptIdentity,
}, '★ 空串补写后旧值是否还在（期望 左眉一道旧疤 / 药庐学徒）');
note('write', 'dashClears', {
    secret: write.afterClearSecret, clearedStat: write.clearedStat,
}, '★ 列值 "-" 是否真清空并计 stats.cleared（期望空 / 1）');
note('write', 'aliasMerge', {
    renames: write.renames, rows: write.afterAlias && write.afterAlias.character,
    id: write.mergedName, status: write.mergedStatus,
}, '★ 换叫法+自报别名是否归并成一行（期望 character 行数 2 / id=阿绣 / 状态已写入）');
note('write', 'canonRename', {
    renames: write.canonRenames, goal: write.canonGoal, rows: write.canonRows,
}, '★ 引擎真实口径（canon 把「绣娘」归一成「阿绣」）：期望 renames ≥1 条、goal 落在既有行、行数不增');
note('write', 'edges', { parent: write.locParent, links: write.locLinks },
    '★ 地点的 parent / links（「人物地图」的两条边）是否真存进去');
note('write', 'firstRound', write.r1, '首轮 Parse.apply 的四态读数（在真页面实例上）');
note('write', 'unknownColumnDropped', { droppedKeys: write.r1.droppedKeys, factionIdeology: write.factionIdeology },
    '★ 未知列（势力类的 ideology）是否被丢弃并计入读数，而不是硬塞进行里（期望 droppedKeys=1 / 值为 null）');
if (write.r1.droppedKeys !== 1) flag('write', '未知列计数应为 1（样本只塞了一个非 schema 列），实为 ' + String(write.r1.droppedKeys));
if (write.factionIdeology !== null) flag('write', '未知列被硬塞进了行里（faction.ideology=' + String(write.factionIdeology) + '）');
/* 期望条数按**喂进去的样本**算，不是一律 1：character 喂了两个人（阿绣 / 药王），其余各一条。
 *   写死「六类各 1」会把「样本本身喂了两条」误判成缺陷 —— 读数与预期必须是同一份真源。 */
const expectRows = { character: 2, location: 1, faction: 1, item: 1, event: 1, chronicle: 1 };
const kindsBad = Object.keys(expectRows).filter((k) => !write.afterCreate || write.afterCreate[k] !== expectRows[k]);
if (kindsBad.length) {
    flag('write', '六类接通条数不符（' + kindsBad.join(',') + '）：实测 ' + JSON.stringify(write.afterCreate)
        + ' / 期望 ' + JSON.stringify(expectRows) + ' · rejects=' + JSON.stringify(write.r1 && write.r1.rejects));
}
if (write.keptAppearance !== '左眉一道旧疤') flag('write', '空串覆盖了旧值（appearance）：' + String(write.keptAppearance));
if (write.keptIdentity !== '药庐学徒') flag('write', '身份列被空串抹掉：' + String(write.keptIdentity));
if (write.afterClearSecret !== null && write.afterClearSecret !== '') flag('write', '"-" 没清空 secret：' + String(write.afterClearSecret));
if (!(write.clearedStat >= 1)) flag('write', '"-" 清空未计 stats.cleared：' + String(write.clearedStat));
if (!write.afterAlias || write.afterAlias.character !== 2) flag('write', '换叫法分叉了：character 行数 ' + JSON.stringify(write.afterAlias));
if (write.mergedName !== '阿绣') flag('write', '归并后主名不是既有行：' + String(write.mergedName));
if (write.mergedStatus !== '在药庐养伤') flag('write', '归并后新列未写入：' + String(write.mergedStatus));
if (!write.canonRenames || !write.canonRenames.length) flag('write', 'canon 归并没有留下 renames 读数（归并发生了也看不见）');
if (write.canonGoal !== '查清师父旧案') flag('write', 'canon 归并后新列没落到既有行：' + String(write.canonGoal));
if (write.canonRows !== 2) flag('write', 'canon 归并后行数应为 2，实为 ' + String(write.canonRows));
if (write.locParent !== '南街' || !write.locLinks) flag('write', '地点边列缺失：' + JSON.stringify([write.locParent, write.locLinks]));

/* ── ④ persist：collectExport → 清空 → restoreFromPayload 往返 ── */
const persist = await js(`(() => {
    const St = window.LonShaDossierStore, P = window.LonShaDossierParse;
    const eng = window.LonShaMemory && window.LonShaMemory.engine;
    if (!eng || typeof eng.collectExport !== 'function' || typeof eng.restoreFromPayload !== 'function') {
        return { skipped: 'engine 上没有 collectExport / restoreFromPayload' };
    }
    const st = St.createState();
    P.apply(st, { characters: [{ name: '阿绣', identity: '药庐学徒', appearance: '左眉一道旧疤' }] }, { floor: 3, canon: (n) => n });
    const before = St.counts(st);
    const prev = eng._dossierState;
    eng._dossierState = st;
    const payload = eng.collectExport();
    const ext = payload && payload.extensions ? payload.extensions : null;
    const carried = !!(ext && ext.lonshaDossierState);
    /* 清空后按真恢复路径重建 */
    eng._dossierState = null;
    const res = eng.restoreFromPayload(JSON.parse(JSON.stringify(payload)));
    const after = St.counts(eng._dossierState);
    const row = St.get(eng._dossierState, 'character', '阿绣');
    /* 逐字还原：原值是 undefined 就还 undefined，不留探针状态 */
    eng._dossierState = prev === undefined ? undefined : prev;
    return {
        carried, before, after,
        /* collectExport 返回体形状单记一份：'extensions 缺失' 与 'extensions 在但没这个键'
         * 是两条不同的路（前者=存档面没挂上，后者=档案没挂到存档面），不分开记就归因不了。 */
        exportShape: { hasPayload: !!payload, hasExtensions: !!ext, extKeys: ext ? Object.keys(ext) : [] },
        restoredKeys: (res && res.restored) || [],
        appearance: row && row.fields ? row.fields.appearance : null,
        identical: JSON.stringify(before) === JSON.stringify(after),
    };
})()`);
note('persist', 'carried', persist.carried, '★ engine.collectExport() 里是否真带 extensions.lonshaDossierState');
note('persist', 'exportShape', persist.exportShape, '★ collectExport 返回体形状（extensions 缺失 与 键缺失 是两条路，必须分开记）');
note('persist', 'roundTrip', {
    before: persist.before, after: persist.after, identical: persist.identical,
    restored: persist.restoredKeys, appearance: persist.appearance,
}, '★ 清空后 restoreFromPayload 是否经 hydrateState 重建出同一份计数与列值');
if (persist.skipped) {
    flag('persist', persist.skipped);
} else {
    if (!persist.carried) {
        const sh = persist.exportShape || {};
        flag('persist', 'collectExport 没带 lonshaDossierState（'
            + (sh.hasExtensions ? 'extensions 在但键缺失' : '返回体里连 extensions 都没有') + '）');
    }
    if (!persist.identical) flag('persist', '恢复后计数不一致：' + JSON.stringify([persist.before, persist.after]));
    if (persist.appearance !== '左眉一道旧疤') flag('persist', '恢复后列值丢失：' + String(persist.appearance));
    if (!(persist.restoredKeys || []).includes('extensions.lonshaDossierState')) {
        flag('persist', 'restoreFromPayload 的 restored 里没有 lonshaDossierState');
    }
}

/* ── ⑤ inject：用真模块按引擎的预算口径渲一块，验「省略如实交代」与「焦点优先」 ── */
const inject = await js(`(() => {
    const St = window.LonShaDossierStore, P = window.LonShaDossierParse, I = window.LonShaDossierInject;
    const st = St.createState();
    const chars = [];
    for (let i = 0; i < 8; i++) {
        chars.push({ name: '路人' + i, identity: '过客', appearance: '普通模样' + i, personality: '寡言', ability: '无', goal: '赶路' });
    }
    chars.push({ name: '阿绣', identity: '药庐学徒', appearance: '左眉一道旧疤', personality: '嘴硬心软', ability: '识药', goal: '查清师父旧案' });
    P.apply(st, { characters: chars }, { floor: 9, canon: (n) => n });
    /* 引擎的预算口径：Math.max(200, Math.min(800, floor(injectionBudget*0.27)))，rowMax 160 */
    const tight = I.render(st, { budget: 200, rowMax: 160, focus: ['阿绣'], floor: 9 });
    const loose = I.render(st, { budget: 4000, rowMax: 160, focus: ['阿绣'], floor: 9 });
    const empt = I.render(St.createState(), { budget: 800, rowMax: 160 });
    return {
        tightText: tight.text, tightDropped: tight.stats.dropped, tightShown: tight.stats.included,
        looseText: loose.text, looseDropped: loose.stats.dropped, looseShown: loose.stats.included,
        emptyText: empt.text, emptyIsEmpty: I.isEmpty(St.createState()),
        focusFirst: (() => {
            const i = tight.text.indexOf('阿绣'), j = tight.text.indexOf('路人0');
            return i >= 0 ? (j < 0 || i < j) : null;
        })(),
    };
})()`);
note('inject', 'tight', {
    dropped: inject.tightDropped, shown: inject.tightShown, len: String(inject.tightText || '').length,
    hasOmissionLine: String(inject.tightText || '').indexOf('省略') >= 0,
}, '★ 预算 200 时的渲块：被省略的条数是否如实写在块尾');
note('inject', 'focusFirst', inject.focusFirst, '★ 焦点实体（阿绣）是否排在路人之前');
note('inject', 'loose', { dropped: inject.looseDropped, len: String(inject.looseText || '').length },
    '预算 4000 时同批数据（期望 dropped=0：预算够就不许省）');
note('inject', 'empty', { text: inject.emptyText, isEmpty: inject.emptyIsEmpty },
    '空档必须是空块（不许凭空产出一段「暂无」）');
if (!(inject.tightDropped > 0)) flag('inject', '紧预算下 droppedTotal 不是正数：' + String(inject.tightDropped));
if (String(inject.tightText || '').indexOf('省略') < 0) flag('inject', '块尾没有如实交代省略条数（静默截断）');
if (inject.focusFirst !== true) flag('inject', '焦点实体没有排在前面：' + String(inject.focusFirst));
if (inject.looseDropped !== 0) flag('inject', '预算充足仍发生省略：' + String(inject.looseDropped));
if (inject.emptyText !== '' || inject.emptyIsEmpty !== true) flag('inject', '空档产出了非空块');

/* ── 收尾 ── */
note('tail', 'pageErrors', errors, '真页面未捕获异常（期望空）');
if (errors.length) flag('tail', '页面有未捕获异常：' + errors.slice(0, 2).join(' | '));
reap();

const ok = defects.length === 0 && readings.length > 0;
const doc = {
    schema: 'dossier-realhost@1',
    generatedAt: new Date().toISOString(),
    version: repoVersion,
    blocks: {
        mount: !defects.some((d) => d.block === 'mount'),
        spec: !defects.some((d) => d.block === 'spec'),
        write: !defects.some((d) => d.block === 'write'),
        persist: !defects.some((d) => d.block === 'persist'),
        inject: !defects.some((d) => d.block === 'inject'),
    },
    readings,
    defects,
    pageErrors: errors,
    ok,
    verdict: ok ? 'success' : 'product-defect',
    note: '本读数只证「四内核在真页面装起来了、三条合并纪律在真实例上成立、存档恢复往返一致、'
        + '渲块会如实交代省略」。它**不证明**模型会按 57 列填满（要真实长对话样本回看 parseFail/coerced），'
        + '也**不等价于真机人工验收**。',
    source: 'tests/audit/_dossier_realhost_probe.mjs',
};
if (process.env.LONSHA_PROBE_NO_WRITE !== '1') {
    fs.writeFileSync(OUT, JSON.stringify(doc, null, 2) + '\n', 'utf8');
}
if (WANT_JSON) console.log(JSON.stringify(doc));
console.log('[dossier-probe] ' + (ok ? '五段读数全成立' : '检出 ' + defects.length + ' 项缺陷')
    + '（' + Object.keys(doc.blocks).filter((k) => doc.blocks[k]).join(' / ') + '）'
    + ' · 版本 ' + repoVersion);
for (const d of defects) console.log('  ✗ [' + d.block + '] ' + d.msg);
console.log('  读数已落 ' + path.relative(ROOT, OUT));
process.exit(ok ? 0 : 1);