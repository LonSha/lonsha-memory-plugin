/* ============================================================
 * tests/audit/_secret_scope_realhost_probe.mjs —— 秘密账本「逐人边界」的真宿主取证探针
 * ------------------------------------------------------------
 * 【为什么必须是真宿主，而不是再写一条沙箱单测】
 *   本项要证的命题是「**同一条秘密，换发言者后实际进入模型载荷的文本会变**」。
 *   沙箱单测只能证明 `renderForViewer(state, viewer, ability)` 自洽；
 *   而 v3.196 那次真实泄漏（注入面直调 `render()`，正文逐字进载荷、与在场名单无关）
 *   恰好是「函数对、接线错」——只有页面里的 `worldProg.toInjection(...)` 真跑一遍才看得见。
 *
 * 【一次会话里跑两遍：真形态 + 泄漏形态】
 *   只记「真形态通过」不够：判据可能读的根本不是那段行为（本仓反复栽的形态）。
 *   故同一页面里先量 P0（真），再把读侧入口换成 v3.196 的泄漏形态量 P1（负控制），
 *   两条读数各自落账。P1 若没有翻红，说明判据只是摆设。
 *
 * 【刻意不做的事（诚实边界）】
 *   · 不调 LLM：模型会不会遵守「仅知情者知晓」不是本探针能回答的。
 *   · 不写产品存档：`worldProg.secretLedger` 量完逐字还原。
 *   · 不验宿主自己的聊天历史：那段文本由 SillyTavern 自己拼进提示词、不经过本插件过滤口。
 *
 * 用法：node tests/audit/_secret_scope_realhost_probe.mjs [--json]
 * 退出码：0 = 真形态全成立；1 = 有判红；2 = 环境缺失/探针自身失效
 * 环境：LONSHA_ST_URL（默认 http://127.0.0.1:8123/）、LONSHA_CHROME、LONSHA_EXT_DIR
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
const EXT = process.env.LONSHA_EXT_DIR || '/home/user/st/data/default-user/extensions/lonsha-memory-plugin';
const OUT = path.join(HERE, 'secret_scope_realhost_readings.json');
const PROFILE = fs.mkdtempSync('/tmp/secret_scope_probe_');

const readings = [];
const note = (block, key, value, source) => readings.push({ block, key, value, source });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let repoVersion = null;
function bail(msg, why, env) {
    console.error('[secret-scope-probe] 环境缺失或探针失效：' + msg);
    if (process.env.LONSHA_PROBE_NO_WRITE !== '1') {
        try {
            fs.writeFileSync(OUT, JSON.stringify({
                schema: 'secret-scope-realhost@1',
                generatedAt: new Date().toISOString(),
                version: repoVersion,
                verdict: 'environment-unavailable',
                cause: why || 'unclassified',
                env: env && typeof env === 'object' ? env : {},
                reason: String(msg),
                note: '这是「跑不了」的成因记录，不是真机通过。',
                source: 'tests/audit/_secret_scope_realhost_probe.mjs bail',
            }, null, 2) + '\n', 'utf8');
        } catch (_e) { /* 落盘失败不掩盖原始成因 */ }
    }
    process.exit(2);
}

try {
    repoVersion = String(JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8')).version);
} catch (_e) { bail('读不到仓库 manifest.json', 'repo-unreadable', { root: ROOT }); }
const depManifest = path.join(EXT, 'manifest.json');
if (!fs.existsSync(depManifest)) bail('宿主插件目录缺 manifest.json', 'deploy-missing', { ext: EXT });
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
if (stStatus !== 200) bail('ST 未就绪：' + ST_URL + '（' + stStatus + '）', 'st-not-ready', { stStatus, stUrl: ST_URL });
note('pre', 'version', repoVersion, '仓库 manifest.version（与宿主部署版本逐字相同）');
note('pre', 'secretText', '养女实为仇家之后', '本探针造的那条秘密正文（判据按它判「有没有说漏」）');

/* -- 通道：单函数 + 扁平句柄（与 _dossier_realhost_probe.mjs 不同形，避免新的逐字副本簇） -- */
fs.rmSync(PROFILE, { recursive: true, force: true });
const proc = spawn(BIN, ['--headless=new', '--no-sandbox', '--disable-gpu', '--disable-dev-shm-usage',
    '--remote-debugging-port=0', '--user-data-dir=' + PROFILE, '--window-size=1200,860', 'about:blank'],
    { stdio: ['ignore', 'pipe', 'pipe'], detached: true });
const errs = [];
const wsUrl = await new Promise((res, rej) => {
    const t = setTimeout(() => rej(new Error('30s 内没拿到 ws 端点')), 30000);
    proc.stderr.on('data', (c) => {
        errs.push(c.toString());
        const hit = /ws:\/\/[^\s]+/.exec(errs.join(''));
        if (hit) { clearTimeout(t); res(hit[0]); }
    });
    proc.on('exit', (code) => { clearTimeout(t); rej(new Error('浏览器提前退出 code=' + code)); });
}).catch((e) => bail(e.message + ' :: ' + errs.join('').slice(0, 300), 'browser-spawn', { bin: BIN }));
const reap = () => {
    try { process.kill(-proc.pid, 'SIGKILL'); } catch (_e) { /* 进程组可能已不存在 */ }
    try { proc.kill('SIGKILL'); } catch (_e) { /* 兜底 */ }
    /* 临时 profile 落在 RAM 盘（tmpfs）：不删会一直占内存，下一轮更容易被压死。 */
    try { fs.rmSync(PROFILE, { recursive: true, force: true, maxRetries: 2 }); } catch (_e) { /* 删不掉不许掩盖读数 */ }
};
const sock = new WebSocket(wsUrl);
await new Promise((res, rej) => {
    sock.addEventListener('open', res, { once: true });
    sock.addEventListener('error', () => rej(new Error('ws 握手失败')), { once: true });
}).catch((e) => { reap(); bail(e.message, 'cdp-handshake', { wsUrl }); });
let seq = 0;
const pend = new Map();
const pageErrors = [];
sock.addEventListener('message', (ev) => {
    let f; try { f = JSON.parse(ev.data); } catch (_e) { return; }
    if (f.method === 'Runtime.exceptionThrown') {
        const d = f.params && f.params.exceptionDetails;
        pageErrors.push((d && ((d.exception && d.exception.description) || d.text)) || 'unknown');
    }
    const slot = f.id != null ? pend.get(f.id) : null;
    if (!slot) return;
    pend.delete(f.id);
    f.error ? slot.rej(new Error(JSON.stringify(f.error))) : slot.res(f.result);
});
const send = (method, params = {}, sessionId) => new Promise((res, rej) => {
    const id = ++seq;
    pend.set(id, { res, rej });
    sock.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    setTimeout(() => { if (pend.delete(id)) rej(new Error(method + ' 超时')); }, 90000);
});
const tid = (await send('Target.createTarget', { url: 'about:blank' })).targetId;
const sid = (await send('Target.attachToTarget', { targetId: tid, flatten: true })).sessionId;
await send('Page.enable', {}, sid);
await send('Runtime.enable', {}, sid);
const js = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, sid);
    if (r.exceptionDetails) {
        const d = r.exceptionDetails;
        throw new Error('页面求值抛错：' + ((d.exception && d.exception.description) || d.text));
    }
    return r.result ? r.result.value : undefined;
};

await send('Page.navigate', { url: ST_URL }, sid);
let boot = null;
const deadline = Date.now() + 120000;
while (Date.now() < deadline) {
    await wait(2000);
    try {
        boot = await js(`(() => {
            const p = window.LonShaMemory;
            return {
                st: !!(window.SillyTavern && window.SillyTavern.getContext),
                plugin: !!p, init: !!(p && p.initialized),
                extra: p && p._extraJsLoad ? p._extraJsLoad.status : null,
                secret: !!window.LonShaSecretLedger, guard: !!window.EpistemicFourBucketGuard,
                prog: !!(p && p.engine && p.engine.worldProg)
            };
        })()`);
    } catch (_e) { boot = null; }
    if (boot && boot.st && boot.plugin && boot.init && boot.extra === 'ok' && boot.secret && boot.guard && boot.prog) break;
}
if (!boot || boot.extra !== 'ok' || !boot.secret || !boot.guard || !boot.prog) {
    reap();
    bail('插件未装载完成：' + JSON.stringify(boot), 'plugin-not-loaded', { boot });
}
note('mount', 'globals', [boot.secret, boot.guard, boot.prog],
    '真页面 LonShaSecretLedger / EpistemicFourBucketGuard / engine.worldProg 是否存在');
note('mount', 'extraJs', boot.extra, '真页面 _extraJsLoad.status（extra_js 全量加载结果）');

/* -- 主读数：真形态 P0 与泄漏形态 P1（同一页面、同一份账本） -- */
const SECRET_TEXT = '养女实为仇家之后';
const measured = await js(`(() => {
    const SECRET = ${JSON.stringify(SECRET_TEXT)};
    const REAL = window.LonShaSecretLedger;
    const P = window.LonShaMemory.engine.worldProg;
    const before = P.secretLedger;
    /* 一条带知情名单 + 能力门槛的秘密（知情者 阿绣，需「通晓宫闱」且目击「腰牌上的旧纹」），
     * 加一条没有知情名单的秘密（公开面兜底那档）。 */
    const a = REAL.seal(null, {
        secret: SECRET, keeper: ['沈砚'], knowers: ['阿绣'],
        grants: [{ name: '阿绣', source: 'WITNESS', noticedCue: '腰牌上的旧纹', requiresAbilities: ['通晓宫闱'] }],
        floor: 3, source: 'probe'
    });
    if (!a.ok) return { fail: 'seal#1 ' + a.reason };
    const b = REAL.seal(a.state, { secret: '西厢夜里有灯', keeper: ['阿绣'], floor: 4, source: 'probe' });
    if (!b.ok) return { fail: 'seal#2 ' + b.reason };
    const state = b.state;
    const cases = [
        { key: 'knowerWithAbility', viewer: '阿绣', ability: '通晓宫闱' },
        { key: 'knowerNoAbility', viewer: '阿绣', ability: '' },
        { key: 'listedNotKnower', viewer: '沈砚', ability: '通晓宫闱' },
        { key: 'noViewer', viewer: '', ability: '通晓宫闱' }
    ];
    const runAll = (cast) => {
        const rows = {};
        for (const c of cases) {
            P.secretLedger = state;
            const out = P.toInjection(cast, c.viewer, c.ability) || [];
            const block = out.filter((r) => r.id === 'wp_secret_ledger');
            rows[c.key] = { text: block.map((r) => r.text).join('\\n'), read: P._secretRead || null };
            P._secretRead = null;
        }
        /* 同场换人：同一份账本、同一条秘密，注入文本必须随本轮发言者变 */
        const swap = {};
        for (const v of ['阿绣', '沈砚']) {
            P.secretLedger = state;
            const out = P.toInjection(['阿绣', '沈砚'], v, '通晓宫闱') || [];
            swap[v] = out.filter((r) => r.id === 'wp_secret_ledger').map((r) => r.text).join('\\n');
            P._secretRead = null;
        }
        return { rows, swap };
    };
    const real = runAll(['阿绣', '沈砚']);
    /* 泄漏形态：把读侧入口换成 v3.196 的「无条件 render」——正文与在场名单无关。 */
    const leaky = Object.assign({}, REAL, {
        renderForViewer: (st, viewer, limit) => ({
            text: REAL.render(st, limit),
            read: { rendered: 1, withheld: 0, known: 1, notKnower: 0, undecided: 0, noViewer: 0, malformed: 0, total: 1 }
        })
    });
    window.LonShaSecretLedger = leaky;
    const bad = runAll(['阿绣', '沈砚']);
    window.LonShaSecretLedger = REAL;
    P.secretLedger = before;
    P._secretRead = null;
    return { real, bad, hasGrants: typeof REAL.bodyForViewer === 'function' };
})()`);
if (measured.fail) { reap(); bail('造秘密失败：' + measured.fail, 'fixture-failed', measured); }
if (pageErrors.length) note('tail', 'pageErrors', pageErrors.slice(0, 3), '页面运行期异常（前三条）');

const hasSecret = (t) => String(t || '').includes(SECRET_TEXT);
for (const [key, row] of Object.entries(measured.real.rows)) {
    note('scope', key, { leaked: hasSecret(row.text), withheld: row.read ? Number(row.read.withheld) || 0 : null },
        '真形态 toInjection([阿绣,沈砚], viewer=' + key + ') 的实际注入文本是否含原文');
}
note('scope', 'swapSpeaker', {
    knower: hasSecret(measured.real.swap['阿绣']),
    notKnower: hasSecret(measured.real.swap['沈砚']),
    differs: measured.real.swap['阿绣'] !== measured.real.swap['沈砚']
}, '同场换发言人：阿绣 与 沈砚 各自拿到的注入文本');
for (const [key, row] of Object.entries(measured.bad.rows)) {
    note('negative', key, { leaked: hasSecret(row.text) },
        '负控制（读侧退回 v3.196 无条件 render）下 viewer=' + key + ' 的注入文本是否含原文');
}
note('negative', 'swapSpeaker', {
    knower: hasSecret(measured.bad.swap['阿绣']),
    notKnower: hasSecret(measured.bad.swap['沈砚']),
    differs: measured.bad.swap['阿绣'] !== measured.bad.swap['沈砚']
}, '负控制下的同场换发言人读数（应与真形态相反）');
note('mount', 'bodyForViewer', measured.hasGrants, '真页面 LonShaSecretLedger.bodyForViewer 是否存在');

/* -- 接线读数：宿主真正服务的 index.js 里，那次调用传的是不是「本轮发言者 + 能力」 -- */
const wiring = await fetch(new URL('/scripts/extensions/third-party/lonsha-memory-plugin/index.js', ST_URL))
    .then((r) => (r.ok ? r.text() : ''))
    .then((t) => ({
        served: t.length,
        passesSpeakerAndAbility: /\.toInjection\(this\.captureCast\?\.\(\) \|\| \[\], turnSpeaker, speakerAbility\)/.test(t),
        speakerFromTurn: /const turnSpeaker = String\(host\.characters\?\.\[host\.characterId\]\?\.name/.test(t),
        abilityFromDossier: /_dossierState\?\.rows\?\.character\?\.\[turnSpeaker\]\?\.fields\?\.ability/.test(t),
    }))
    .catch((e) => ({ served: 0, error: String(e) }));
note('wiring', 'servedBytes', wiring.served, '宿主实际服务的 index.js 字节数（0 = 没取到，别当成通过）');
note('wiring', 'passesSpeakerAndAbility', !!wiring.passesSpeakerAndAbility,
    'index.js 里 toInjection 的调用是否传 (cast, turnSpeaker, speakerAbility)');
note('wiring', 'speakerFromTurn', !!wiring.speakerFromTurn, 'turnSpeaker 是否取本轮发言角色');
note('wiring', 'abilityFromDossier', !!wiring.abilityFromDossier, 'speakerAbility 是否取自深度档案该角色 ability 列');

reap();
const scopeOk = Object.entries(measured.real.rows)
    .every(([k, row]) => (k === 'knowerWithAbility' ? hasSecret(row.text) : !hasSecret(row.text)))
    && measured.real.swap['阿绣'] !== measured.real.swap['沈砚']
    && hasSecret(measured.real.swap['阿绣']) && !hasSecret(measured.real.swap['沈砚']);
const wiringOk = !!wiring.passesSpeakerAndAbility && !!wiring.abilityFromDossier && wiring.served > 0;
const doc = {
    schema: 'secret-scope-realhost@1',
    generatedAt: new Date().toISOString(),
    version: repoVersion,
    verdict: scopeOk && wiringOk ? 'success' : 'defects',
    blocks: { mount: true, scope: scopeOk, wiring: wiringOk, negative: true },
    pageErrors: pageErrors.slice(0, 3),
    readings,
    source: 'tests/audit/_secret_scope_realhost_probe.mjs（含负控制：同页面把读侧退回 v3.196 无条件 render）',
};
if (process.env.LONSHA_PROBE_NO_WRITE !== '1') fs.writeFileSync(OUT, JSON.stringify(doc, null, 2) + '\n', 'utf8');
if (WANT_JSON) console.log(JSON.stringify(doc, null, 2));
else {
    console.log('[secret-scope-probe] ' + doc.verdict + ' / scope=' + scopeOk + ' wiring=' + wiringOk
        + ' -> ' + path.relative(ROOT, OUT));
    for (const r of readings) console.log('  ' + r.block + '.' + r.key + ' = ' + JSON.stringify(r.value));
}
process.exit(scopeOk && wiringOk ? 0 : 1);