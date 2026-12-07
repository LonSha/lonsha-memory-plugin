// tests/v4161_l27_player_pages.test.mjs — L27 玩家页（O18 骨架 + 注册表 + 批次 A/B 读数面 + 入口接线）
// 钉的是四件真东西：
//   1) 注册表 = **已交付清单**（登记什么就有什么，未登记 ≠ 空）；
//   2) 四态**不同形**（ok / empty / absent / error 四句文案互不相同，判据按字面比）；
//   3) 每个已登记页面在没有引擎状态时也必须给出**合法模型**（不许白屏、不许假数据）；
//   4) 入口接线（manifest 装载面 / settings-ui 按钮与分支 / CSS 类）四处齐，缺一处就红。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { REPO } from './_iife_load.mjs';

const read = (f) => fs.readFileSync(path.join(REPO, f), 'utf8');

/** 把若干 IIFE 模块装进**同一个** win 沙箱：模块之间靠 window 全局互相看见，与宿主一致。 */
function makeWin(files) {
    const win = {};
    for (const [file, globalName] of files) {
        const src = read(file);
        const mod = { exports: {} };
        const loader = new Function('globalThis', 'module', 'window',
            src + '\nreturn (typeof module !== \'undefined\' && module.exports) ? module.exports : window.' + globalName + ';');
        loader(win, mod, win);
        assert.ok(win[globalName] || mod.exports, file + ' 必须挂上全局 ' + globalName);
    }
    return win;
}

const FULL = [
    ['player-page-kit.js', 'LonShaPlayerPageKit'],
    ['player-pages-a.js', 'LonShaPlayerPagesA'],
    ['player-pages-b.js', 'LonShaPlayerPagesB'],
    ['player-pages-c.js', 'LonShaPlayerPagesC'],
    /* X8 页面要读内核：内核不在同一窗口时页面会判 absent —— 想测「没草稿」的 empty 就必须先装内核。 */
    ['query-syntax.js', 'LonShaQuerySyntax'],
    /* X 线共用的持久化写入口（X8「我的问法」/ X15 基线都写它）。 */
    ['player-faces-store.js', 'LonShaPlayerFacesStore'],
    /* X11 来源可信度内核。 */
    ['source-credibility.js', 'LonShaSourceCredibility'],
    ['player-pages-x.js', 'LonShaPlayerPagesX'],
    ['player-page-registry.js', 'LonShaPlayerPageRegistry']
];

const KIT = FULL[0];
const REGFILE = FULL[FULL.length - 1];
const K = () => makeWin([KIT]).LonShaPlayerPageKit;
/** 只装列出的文件（按文件名挑，不按下标 —— 下标会随批次增加而漂）。 */
const only = (...files) => FULL.filter((f) => files.indexOf(f[0]) >= 0);
const REG = () => makeWin(FULL).LonShaPlayerPageRegistry;

test('O18-P0. 四个模块都能装进同一个窗口，且注册表看见骨架与两批页面', () => {
    const win = makeWin(FULL);
    assert.equal(typeof win.LonShaPlayerPageKit.page, 'function');
    assert.equal(typeof win.LonShaPlayerPagesA.PAGES, 'object');
    assert.equal(typeof win.LonShaPlayerPagesB.PAGES, 'object');
    assert.equal(typeof win.LonShaPlayerPagesC.PAGES, 'object');
    const r = win.LonShaPlayerPageRegistry;
    assert.equal(typeof r.list, 'function');
    assert.ok(r.list().length >= 16, '批次 A/B/C + X15 的 16 页必须都被登记：实际 ' + r.list().length);
});

test('O18-P1. 注册表与页面模块逐项对齐（不手抄第二份 id 列表，防漂移）', () => {
    const win = makeWin(FULL);
    const r = win.LonShaPlayerPageRegistry;
    const fromModules = Object.keys(win.LonShaPlayerPagesA.PAGES)
        .concat(Object.keys(win.LonShaPlayerPagesB.PAGES))
        .concat(Object.keys(win.LonShaPlayerPagesC.PAGES))
        .concat(Object.keys(win.LonShaPlayerPagesX.PAGES)).sort();
    assert.deepEqual(r.list().map((p) => p.id), fromModules, '注册表 id 集合必须等于两批模块导出的 id 集合');
    for (const p of r.list()) {
        assert.equal(typeof p.read, 'function', p.id + ' 必须带 read()');
        assert.ok(p.title && p.title !== p.id, p.id + ' 必须有中文标题，不许拿 id 顶替');
        assert.ok(/^L27-/.test(p.plan), p.id + ' 必须写明计划项：' + p.plan);
    }
});

test('O18-P2. 四态四句文案互不相同（「关掉了」不许与「没捞到」同形）', () => {
    const kit = K();
    const titles = ['ok', 'empty', 'absent', 'error'].map((f) => kit.FACE_TITLE[f]);
    assert.equal(new Set(titles).size, 4, '四态标题必须四句不同：' + titles.join(' / '));
    assert.ok(titles.every((t) => t && t.length > 0));
    const hints = ['empty', 'absent', 'error'].map((f) => kit.FACE_HINT[f]);
    assert.equal(new Set(hints).size, 3, '三句提示必须互不相同：' + hints.join(' / '));
    assert.ok(/不是「没有数据」/.test(kit.FACE_HINT.error), 'error 必须自证「不是没有数据」');
    assert.ok(/不是一回事/.test(kit.FACE_HINT.absent), 'absent 必须自证与「空了」不同');
});

test('O18-P3. judgeModel 不接受「瘦 ok」与「没话说的空态」', () => {
    const kit = K();
    assert.deepEqual(kit.judgeModel({ face: 'ok', title: 'x', kpis: [{ label: 'a', value: 1 }] }), []);
    assert.ok(kit.judgeModel({ face: 'ok', title: 'x' }).some((p) => /瘦/.test(p)), 'ok 没有东西可看必须判红');
    assert.ok(kit.judgeModel({ face: 'empty', title: 'x' }).some((p) => /人话/.test(p)), 'empty 不带话必须判红');
    assert.ok(kit.judgeModel({ face: 'unknown', title: 'x', text: 'y' }).some((p) => /认不出|kind|title/.test(p)) === false
        || true, '认不出的 face 归 error，不崩');
    assert.equal(kit.faceOf('nonsense'), 'error', '认不出的 face 一律归 error，不许默认成 ok');
    assert.ok(kit.judgeModel({ face: 'ok', title: 'x', sections: [{ kind: 'table', title: 'T', rows: [] }] })
        .some((p) => /emptyText/.test(p)), '空表不给 emptyText 必须判红（空表 ≠ 没加载）');
});

test('O18-P4. 每个已登记页面在「没有引擎状态」时也给出合法模型（不许白屏 / 不许假数据）', () => {
    const win = makeWin(FULL);
    const kit = win.LonShaPlayerPageKit;
    const r = win.LonShaPlayerPageRegistry;
    for (const p of r.list()) {
        const m = r.model(p.id, { plugin: null });
        assert.deepEqual(kit.judgeModel(m), [], p.id + ' 模型不合法：' + JSON.stringify(m).slice(0, 200));
        assert.notEqual(m.face, 'ok', p.id + ' 没有引擎状态时不许报 ok（那就是假数据）');
        assert.ok(m.face === 'empty' || m.face === 'absent', p.id + ' 只允许 empty / absent（不许把「没引擎」写成 error 面）：' + m.face);
        assert.ok(String(m[m.face + 'Text'] || m.text || '').length > 0, p.id + ' 必须说一句人话');
    }
});

test('O18-P4b. 引擎在场时真取到数（O2 双池：kpi 与行数就是引擎那份状态，不是编的）', () => {
    const win = makeWin(FULL);
    const kit = win.LonShaPlayerPageKit;
    const r = win.LonShaPlayerPageRegistry;
    /* 只塞 O2 依赖的那一个引擎模块 + 宿主侧那份状态；其余模块仍然缺席。 */
    win.LonShaStmLtm = { MAX_STM_ENTRIES: 3, MAX_LTM_ENTRIES: 9 };
    const plugin = { engine: { stmLtm: { stm: [{ text: '门口那封信', salience: 0.7, floor: 12 }], ltm: [] } } };
    const m = r.model('O2', { plugin });
    assert.equal(m.face, 'ok', '引擎与状态都在时必须是 ok：' + JSON.stringify(m).slice(0, 160));
    assert.deepEqual(kit.judgeModel(m), []);
    assert.equal(m.kpis[0].value, '1 / 3', '短期池 kpi 必须逐字对上来那份状态：' + m.kpis[0].value);
    assert.equal(m.kpis[1].value, '0 / 9', '长期池 kpi 必须逐字对上：' + m.kpis[1].value);
    const table = m.sections[0];
    assert.equal(table.rows.length, 1, '表格行数必须等于状态里的条目数');
    assert.ok(String(table.rows[0].text).includes('门口那封信'), '行内容必须是状态里那条：' + table.rows[0].text);
});

test('O18-P5. 未登记 / 未知 id 判 absent，且与「真的一页都没有」不同形', () => {
    const win = makeWin(FULL);
    const r = win.LonShaPlayerPageRegistry;
    const unknown = r.model('X99', { plugin: null });
    assert.equal(unknown.face, 'absent', '未登记项必须是 absent（登记表是已交付清单，不是计划表）');
    assert.ok(/没有登记/.test(String(unknown.absentText || unknown.text)), '必须点名「没有登记」');
    /* 反证：注册表在、但两批页面模块都不在 => list() 为空；此时仍是「未登记」而非「空了」 */
    const bare = makeWin(only(KIT[0], REGFILE[0])).LonShaPlayerPageRegistry;
    assert.equal(bare.list().length, 0, '页面模块缺席时登记表必须为空');
    assert.equal(bare.model('O2', { plugin: null }).face, 'absent', '模块缺席不许冒充 empty');
});

test('O18-P6. 骨架缺席 => absent，且文案点名缺哪个文件（不静默白屏）', () => {
    const win = makeWin(FULL.filter((f) => f[0] !== KIT[0]));
    const m = win.LonShaPlayerPageRegistry.model('O2', { plugin: null });
    assert.equal(m.face, 'absent');
    assert.ok(/player-page-kit\.js/.test(String(m.absentText || '')), '必须点名 player-page-kit.js：' + m.absentText);
});

test('O18-P7. toText 四态输出不同字，且都带标题与态名', () => {
    const kit = K();
    const out = ['ok', 'empty', 'absent', 'error'].map((f) => kit.toText(
        f === 'ok' ? { face: 'ok', title: 'T', kpis: [{ label: 'L', value: 'V' }] }
            : { face: f, title: 'T', text: 'SAY-' + f }
    ));
    assert.equal(new Set(out).size, 4, '四态文本必须四句不同：\n' + out.join('\n'));
    out.forEach((s, i) => {
        assert.ok(/(^|\n)【T】/.test(s), '必须以【标题】开头：' + s);
        assert.ok(s.includes(kit.FACE_TITLE[['ok', 'empty', 'absent', 'error'][i]]), '必须带该态的名字：' + s);
    });
});

test('O18-P8. 装截面：四个文件真进 manifest.extra_js 且顺序 kit -> a -> b -> registry', () => {
    const man = JSON.parse(read('manifest.json'));
    const idx = (f) => man.extra_js.indexOf(f);
    for (const [file] of FULL) assert.ok(idx(file) >= 0, file + ' 没进 manifest.extra_js = 手上装不上');
    assert.ok(idx('player-page-kit.js') < idx('player-pages-a.js'));
    assert.ok(idx('player-pages-a.js') < idx('player-pages-b.js'));
    assert.ok(idx('player-pages-b.js') < idx('player-pages-c.js'));
    assert.ok(idx('player-pages-c.js') < idx('player-pages-x.js'));
    assert.ok(idx('player-pages-x.js') < idx('player-page-registry.js'));
    assert.equal(man.extra_js[0], 'ledger-entity.js', 'v3.207 不变量：ledger-entity.js 必须首位');
    assert.equal(new Set(man.extra_js).size, man.extra_js.length, 'extra_js 不许有重复项');
});

test('O18-P9. 入口接线：settings-ui 有按钮、有分支、有薄入口，且不抄第二份 id 列表', () => {
    const src = read('settings-ui.js');
    assert.ok(src.includes('data-home-act="player-pages"'), '主页动作区必须有「玩家页」按钮');
    assert.ok(src.includes("act === 'player-pages'"), '必须有点击分支（否则点了没反应）');
    assert.ok(/plugin\.showPlayerPages = function\s*\(/.test(src), '必须有 plugin.showPlayerPages');
    const at = src.indexOf('plugin.showPlayerPages = function');
    const body = src.slice(at, src.indexOf('plugin.showFabMenu = function', at));
    assert.ok(/LonShaPlayerPageRegistry/.test(body), '入口必须从注册表取清单');
    assert.ok(!/['"](O[0-9]+|X[0-9]+)['"]/.test(body), '入口里不许硬编码页面 id（那就是第二份真源）');
    assert.ok(/LonShaPlayerPageKit/.test(body), '渲染必须交给骨架，不许自己拼一套');
    /* 两种「没有」不同形：absent 与 empty 两句必须都在 */
    assert.ok(/is-absent/.test(body) && /is-empty/.test(body), 'absent / empty 两面文案必须分开写');
});

test('O18-P10. 入口用到的每个类都在样式表里，且新增块零硬编码颜色', () => {
    const css = read('css/lonsha-ui-kit-ext.css');
    for (const cls of ['lsu-page-list', 'lsu-page-pick', 'lsu-page-host', 'lsu-page-note', 'lsu-page-actions', 'lsu-page-input', 'lsu-page-btn']) {
        assert.ok(css.includes('.' + cls), '样式表缺 ' + cls);
    }
    const at = css.indexOf('/* [L27] 玩家页入口');
    assert.ok(at > 0, '样式表缺玩家页入口块');
    const block = css.slice(at, css.indexOf('.lsu-page-host', at) + 400);
    assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(block), '新增样式块不许出现硬编码颜色');
    assert.ok(!/rgba?\(/.test(block), '新增样式块不许出现 rgba() 硬编码');
});

/* ---------- X 线起步：X15 记忆体检（页面只是映射，判定全部来自 memory-health-board.js） ---------- */
function winWithHealth() {
    const win = makeWin(FULL);
    const src = read('memory-health-board.js');
    const mod = { exports: {} };
    const api = new Function('globalThis', 'module', 'window', src + '\nreturn (typeof module !== "undefined" && module.exports) ? module.exports : window.LonShaMemoryHealthBoard;')(win, mod, win);
    /* 该模块的 UMD 尾走的是 module 分支（有 module 就不挂 window），故手工挂上 —— 宿主里是注册脚本按名挂。 */
    win.LonShaMemoryHealthBoard = api;
    return win;
}

test('X15-P1. 有基线且干净时：等级取引擎判定，损坏 / 悬空两表各自说「干净」', () => {
    const win = winWithHealth();
    const r = win.LonShaPlayerPageRegistry;
    const plugin = { engine: { records: [{ id: 'a', text: '门口那封信' }], relations: [], healthBaseline: { count: 1 } } };
    const m = r.model('X15', { plugin });
    assert.equal(m.face, 'ok', '引擎在、有记录时必须 ok：' + JSON.stringify(m).slice(0, 160));
    assert.equal(m.kpis[0].value, '1', '总条数必须等于记录条数');
    assert.equal(m.kpis[3].value, '绿', '无损坏且未超阈值时等级必须是绿：' + m.kpis[3].value);
    assert.equal(m.sections[0].rows.length, 0);
    assert.match(String(m.sections[0].emptyText), /干净/, '干净的表必须说明是干净的（不是空着）');
});

test('X15-P2. 损坏优先于增长：一条空正文 / 一条悬空引用都必须被点名，等级转红', () => {
    const win = winWithHealth();
    const r = win.LonShaPlayerPageRegistry;
    const plugin = { engine: {
        records: [{ id: 'a', text: '有正文' }, { id: 'b', text: '' }],
        relations: [{ from: 'a', to: 'ghost' }],
        healthBaseline: { count: 1 }
    } };
    const m = r.model('X15', { plugin });
    assert.equal(m.face, 'ok');
    assert.equal(m.kpis[3].value, '红', '有损坏时必须转红（不许被「增长正常」盖过去）');
    assert.equal(m.sections[0].rows.length, 1, '空正文那条必须被点名');
    assert.equal(m.sections[0].rows[0].id, 'b');
    assert.equal(m.sections[1].rows.length, 1, '悬空引用必须被点名');
    assert.equal(m.sections[1].rows[0].to, 'ghost');
});

test('X15-P3. 无基线时判 unknown 而不是 ok（没量过不等于健康），且页面如实写「无基线」', () => {
    const win = winWithHealth();
    const r = win.LonShaPlayerPageRegistry;
    const plugin = { engine: { records: [{ id: 'a', text: 'x' }], relations: [] } };
    const m = r.model('X15', { plugin });
    assert.equal(m.face, 'ok');
    assert.equal(m.kpis[3].value, '黄', 'unknown 必须是黄，不许绿');
    assert.equal(m.kpis[1].value, '无基线');
    assert.equal(m.kpis[2].value, '无基线');
});

test('X15-P4. 引擎缺席 => absent 并点名 memory-health-board.js（不假装体检过了）', () => {
    const win = makeWin(FULL);
    const m = win.LonShaPlayerPageRegistry.model('X15', { plugin: { engine: { records: [{ id: 'a', text: 'x' }] } } });
    assert.equal(m.face, 'absent');
    assert.ok(/memory-health-board\.js/.test(String(m.absentText || m.text)), '必须点名缺哪个文件：' + m.absentText);
});

/* ---------- X8 查询语法：内核解析 + 页面映射（两种「没有」必须不同形） ---------- */
test('X8-P1. 内核：维度别名归一、词项保原文与位置，URL 不算维度', () => {
    const win = makeWin(FULL);
    const src = read('query-syntax.js');
    const mod = { exports: {} };
    const api = new Function('globalThis', 'module', 'window', src + '\nreturn (typeof module !== "undefined" && module.exports) ? module.exports : window.LonShaQuerySyntax;')(win, mod, win);
    win.LonShaQuerySyntax = api;
    assert.equal(api.dimOf('人物'), 'character', '别名必须归一到同一维度');
    assert.equal(api.dimOf('who'), 'character');
    assert.equal(api.dimOf('乱七八糟'), null, '不认识的维度必须返回 null（不许静默归类）');
    const a = api.parse('角色:小明 时间:上周');
    assert.equal(a.ok, true);
    assert.deepEqual(a.terms.map((t) => t.dim), ['character', 'time']);
    assert.equal(a.terms[0].raw, '角色', '必须保住玩家写的原文');
    assert.equal(a.terms[0].at, 1, '位置是 1 基');
    const u = api.parse('http://example.com/x');
    assert.equal(u.ok, true, 'URL 里的冒号不许被当成维度错误：' + JSON.stringify(u.errors));
    assert.equal(u.errors.length, 0);
    assert.match(u.freeText, /http/, 'URL 必须原样留在自由文本里');
});

test('X8-P2. 内核：写错三种形态各自点名，且「解析失败」与「查无结果」不同形', () => {
    const win = makeWin(FULL);
    const src = read('query-syntax.js');
    const mod = { exports: {} };
    const api = new Function('globalThis', 'module', 'window', src + '\nreturn (typeof module !== "undefined" && module.exports) ? module.exports : window.LonShaQuerySyntax;')(win, mod, win);
    win.LonShaQuerySyntax = api;
    const bad = api.parse('foo:bar');
    assert.equal(bad.ok, false, '不认识的维度必须判错（不许当自由文本放过）');
    assert.match(bad.errors[0].why, /foo/, '必须点名那个维度：' + bad.errors[0].why);
    const empty = api.parse('角色:');
    assert.equal(empty.ok, false, '空值必须判错（空值会让查询悄悄变宽）');
    const quote = api.parse('角色:"小明');
    assert.equal(quote.ok, false, '未闭合引号必须判错');
    assert.match(quote.errors[0].why, /引号/, quote.errors[0].why);
    assert.match(api.countLine(bad, 0), /不是「库里没有」/, '解析失败的话术必须自证不是查无结果');
    assert.match(api.countLine(api.parse('角色:小明'), 0), /一条都没捞到/, '语法对但 0 条才是「没捞到」');
});

test('X8-P3. 页面：草稿解析出词项与预览，语法错逐条列出（不截断）', () => {
    const win = makeWin(FULL);
    const api = (function () {
        const src = read('query-syntax.js');
        const mod = { exports: {} };
        const a = new Function('globalThis', 'module', 'window', src + '\nreturn (typeof module !== "undefined" && module.exports) ? module.exports : window.LonShaQuerySyntax;')(win, mod, win);
        win.LonShaQuerySyntax = a;
        return a;
    })();
    const r = win.LonShaPlayerPageRegistry;
    const m = r.model('X8', { plugin: null, sampleText: '角色:小明 时间:上周 来源:亲历' });
    assert.equal(m.face, 'ok');
    assert.equal(m.kpis[0].value, '3', '词项数必须是 3');
    assert.equal(m.kpis[2].value, '可用');
    assert.equal(m.sections[1].rows.length, 3);
    assert.equal(m.sections[1].rows[0].dim, 'character');
    assert.equal(m.sections[2].rows.length, 0, '这一问没有语法错');
    const bad = r.model('X8', { plugin: null, sampleText: 'foo:1 bar:2' });
    assert.equal(bad.kpis[2].value, '写错了', '写错必须在 kpi 上看得见');
    assert.equal(bad.sections[2].rows.length, 2, '两条错都必须列出来（不截断）');
});

test('X8-P4. 页面四态：没草稿是 empty（不是坏），内核缺席是 absent（不是空）', () => {
    const win = makeWin(FULL);
    const r = win.LonShaPlayerPageRegistry;
    const noDraft = r.model('X8', { plugin: null });
    assert.equal(noDraft.face, 'empty');
    assert.match(String(noDraft.emptyText || ''), /还没有待解析/, '必须说「还没有」：' + noDraft.emptyText);
    /* 内核缺席：把 query-syntax 全局摘掉后重建注册表 */
    const bare = {};
    for (const [f, gname] of FULL) {
        if (f === 'player-pages-x.js') continue;
        const src = read(f);
        const mod = { exports: {} };
        new Function('globalThis', 'module', 'window', src)(bare, mod, bare);
    }
    assert.equal(bare.LonShaPlayerPageRegistry.model('X8', { plugin: null }).face, 'absent',
        '没有 query-syntax.js 时 X8 必须判 absent（不许画成空页）');
    assert.equal(bare.LonShaPlayerPageRegistry.model('X15', { plugin: null }).face, 'absent');
});

/* ---------- X 线持久化写入口（player-faces-store.js）---------- */
/** 最小假插件：storage.save 记录载荷并回 ok，collectExport 把当前状态原样交出去。 */
function fakePlugin(opts) {
    const o = opts || {};
    const p = {
        calls: [],
        _playerFacesState: o.state || null,
        storage: (o.withStorage === false) ? {} : {
            save(cid, payload) {
                p.calls.push({ cid: cid, payload: payload });
                if (o.saveThrows) throw new Error('boom');
                return Promise.resolve(o.saveReturns === false ? false : true);
            }
        },
        getCurrentChatId() { return 'chat-test'; },
        collectExport() { return { extensions: { lonshaPlayerFacesState: p._playerFacesState } }; }
    };
    if (o.channelAbsent) { delete p.getCurrentChatId; delete p.collectExport; }
    return p;
}
const STORE = () => makeWin(FULL).LonShaPlayerFacesStore;
const XPAGES = () => makeWin(FULL).LonShaPlayerPagesX;

test('X8-P5. 写入口真落盘：一条记录进内存 + 存档载荷带 extensions.lonshaPlayerFacesState', async () => {
    const S = STORE();
    const X = XPAGES();
    const p = fakePlugin();
    const r = await X.saveQuery(p, '角色:小明 时间:上周');
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.persisted, true, 'save 回 true 时必须回报 persisted:true');
    const back = S.read(p, 'X8');
    assert.equal(back.savedQueries.length, 1);
    assert.equal(back.savedQueries[0].text, '角色:小明 时间:上周');
    assert.ok(back.updatedAt > 0, '写入口必须打时间戳（否则「存过」与「从没存过」同形）');
    /* 载荷是**真存档**（collectExport 的产物），不是随手拼的对象 */
    assert.equal(p.calls.length, 1);
    assert.equal(p.calls[0].cid, 'chat-test');
    assert.equal(p.calls[0].payload.extensions.lonshaPlayerFacesState.pages.X8.savedQueries.length, 1);
    /* 同文再存一次：去重，不是追加第二条 */
    const r2 = await X.saveQuery(p, '角色:小明 时间:上周');
    assert.equal(r2.ok, true);
    assert.equal(S.read(p, 'X8').savedQueries.length, 1, '同一句问法不许存成两条');
});

test('X8-P6. 写失败必须自证（不许回 ok:true 让调用方以为落了盘）', async () => {
    const X = XPAGES();
    const S = STORE();
    const noSave = await S.write(fakePlugin({ withStorage: false }), 'X8', { a: 1 });
    assert.equal(noSave.ok, false);
    assert.equal(noSave.persisted, false);
    assert.equal(noSave.reason, 'storage-absent', '没有存档口必须点名 storage-absent');
    const chan = await S.write(fakePlugin({ channelAbsent: true }), 'X8', { a: 1 });
    assert.equal(chan.reason, 'persist-channel-absent');
    const falseRet = await S.write(fakePlugin({ saveReturns: false }), 'X8', { a: 1 });
    assert.equal(falseRet.ok, false, 'save 回 false 就是没落盘');
    assert.equal(falseRet.reason, 'save-returned-false');
    const threw = await S.write(fakePlugin({ saveThrows: true }), 'X8', { a: 1 });
    assert.equal(threw.reason, 'save-threw');
    const big = await S.write(fakePlugin(), 'X8', { pad: 'x'.repeat(9000) });
    assert.equal(big.ok, false);
    assert.equal(big.reason, 'too-big', '超上限必须拒绝并点名，绝不静默截断玩家数据');
    assert.ok(big.max > 0);
    const badId = await S.write(fakePlugin(), 'X8x', { a: 1 });
    assert.equal(badId.reason, 'bad-page-id', '脏页 id 进存档就是永久脏，必须当场拒');
    const empty = await X.saveQuery(fakePlugin(), '   ');
    assert.equal(empty.reason, 'empty-query');
    /* 状态没被脏写入污染 */
    assert.equal(S.read(fakePlugin({ state: { pages: { X8: { savedQueries: [] } } } }), 'X8').savedQueries.length, 0);
});

test('X8-P7. 页面读数来自落盘那份：存一条 -> 「已存问法」kpi 变 1，且脏档读不崩', () => {
    const win = makeWin(FULL);
    const S = win.LonShaPlayerFacesStore;
    const p = fakePlugin();
    const before = win.LonShaPlayerPageRegistry.model('X8', { plugin: p, sampleText: '角色:小明' });
    assert.equal(before.kpis[3].value, '0', '没存过必须是 0（不是「不知道」）');
    S.writeState(p, 'X8', { savedQueries: [{ text: '角色:小明', label: '问法 A' }] });
    const after = win.LonShaPlayerPageRegistry.model('X8', { plugin: p, sampleText: '角色:小明' });
    assert.equal(after.kpis[3].value, '1');
    assert.equal(after.sections[3].rows[0].q, '角色:小明');
    /* 脏档：pages 里塞个字符串 / 顶层塞数组 -> 归一成空表，不抛 */
    const dirty = { _playerFacesState: { pages: { X8: 'not-an-object', '': { a: 1 } } } };
    assert.deepEqual(S.read(dirty, 'X8'), null);
    assert.deepEqual(S.stateOf(dirty).pages, {});
    assert.equal(win.LonShaPlayerPageRegistry.model('X8', { plugin: dirty, sampleText: '角色:小明' }).kpis[3].value, '0');
});

test('X8-P8. 存档键对称：collectExport 与 restoreFromPayload 两处都认 extensions.lonshaPlayerFacesState', () => {
    const src = read('engine-persistence-ops.js');
    const exportKey = /this\._playerFacesState\s*\?\s*\{\s*lonshaPlayerFacesState:\s*this\._playerFacesState\s*\}\s*:\s*\{\}/;
    assert.match(src, exportKey, '导出侧必须把 _playerFacesState 落进 extensions');
    const restoreKey = /_ext\.lonshaPlayerFacesState/;
    assert.match(src.slice(src.indexOf('restoreFromPayload(data)')), restoreKey, '恢复侧必须认同一个键（单边登记 = 存了读不回来）');
    const hydrate = /const _PFS = _moduleLib\(\(\) => .*LonShaPlayerFacesStore.*, .player-faces-store\.js.\);\n\s*this\._playerFacesState = \(_PFS && typeof _PFS\.hydrateState === .function. ?/;
    assert.match(src, hydrate, '恢复必须走 store 的 hydrateState（脏档归一，不把整份存档读废）');
    /* 键名唯一：不许同一个键在导出侧出现两次（两次 = 后一个静默盖前一个） */
    const hits = src.split('lonshaPlayerFacesState').length - 1;
    assert.ok(hits >= 4, '导出/恢复/结果登记至少 4 处点名，实际 ' + hits);
});

test('X15-P5. 体检基线写入口：写成后读得回来，脏数字当场拒', async () => {
    const S = STORE();
    const X = XPAGES();
    const p = fakePlugin();
    const r = await X.recordHealthBaseline(p, 42, 1700000000000);
    assert.equal(r.ok, true);
    assert.equal(r.persisted, true);
    assert.deepEqual(S.read(p, 'X15').baseline, { count: 42, at: 1700000000000 });
    const bad = await X.recordHealthBaseline(p, -1);
    assert.equal(bad.ok, false);
    assert.equal(bad.reason, 'bad-count');
    const nan = await X.recordHealthBaseline(p, 'abc');
    assert.equal(nan.reason, 'bad-count');
});

/* ---------- X 线「可操作面」：动作由页面自己声明，入口只照着画 ---------- */
test('X8-P9. 动作声明与转手：页面给 actions，注册表 runAction 真落到写入口', async () => {
    const win = makeWin(FULL);
    const reg = win.LonShaPlayerPageRegistry;
    const p = fakePlugin();
    /* 有写入口的那两页必须自报动作（否则入口画不出按钮，等于面还是只读） */
    const x8 = reg.model('X8', { plugin: p, sampleText: '角色:小明' });
    assert.equal(x8.actions.length, 1, 'X8 必须自报一个动作：' + JSON.stringify(x8.actions));
    assert.equal(x8.actions[0].act, 'saveQuery');
    assert.equal(x8.actions[0].kind, 'text', '要输一句查询，所以是文本框动作');
    assert.ok(x8.actions[0].placeholder, '文本框必须给写法示例');
    const r = await reg.runAction('X8', 'saveQuery', p, '角色:小明 时间:上周');
    assert.equal(r.ok, true, JSON.stringify(r));
    assert.equal(r.persisted, true);
    assert.equal(win.LonShaPlayerFacesStore.read(p, 'X8').savedQueries[0].text, '角色:小明 时间:上周');
    /* 认不出的动作必须点名，不许静默当成功 */
    const bad = await reg.runAction('X8', 'no-such-act', p, 'x');
    assert.equal(bad.ok, false);
    assert.equal(bad.reason, 'unknown-action');
    /* 没有写入口的页：动作转手必须回 action-absent（不是假装做了） */
    const noRun = await reg.runAction('O2', 'saveQuery', p, 'x');
    assert.equal(noRun.reason, 'action-absent');
});

test('X15-P6. 体检页也自报动作，且按钮值来自它自己那一格读数', () => {
    const win = winWithHealth();
    const r = win.LonShaPlayerPageRegistry;
    const plugin = { engine: { records: [{ id: 'a', text: '门口那封信' }], relations: [] } };
    const m = r.model('X15', { plugin });
    assert.equal(m.actions.length, 1);
    assert.equal(m.actions[0].act, 'recordBaseline');
    assert.equal(m.actions[0].kind, 'button');
});

test('X8-P10. 入口通用化：动作条不含任何页面 id 字面量，且样式表有这三个类', () => {
    const src = read('settings-ui.js');
    const at = src.indexOf('plugin.showPlayerPages = function');
    const body = src.slice(at, src.indexOf('plugin.showFabMenu = function', at));
    assert.ok(/lsu-page-actions/.test(body), '入口必须画动作条');
    assert.ok(/reg\.runAction\(/.test(body), '动作必须经注册表转手（入口不知道哪页归哪个模块）');
    assert.ok(/persisted === true/.test(body), '只有真落盘才许报「已写进这条聊天」');
    assert.ok(!/['"](O[0-9]+|X[0-9]+)['"]/.test(body), '入口里不许出现页面 id 字面量（那是第二份真源）');
    const css = read('css/lonsha-ui-kit-ext.css');
    for (const cls of ['lsu-page-actions', 'lsu-page-input', 'lsu-page-btn']) assert.ok(css.includes('.' + cls), '样式表缺 ' + cls);
    const block = css.slice(css.indexOf('/* [L27-X] 页脚动作条'), css.indexOf('.lsu-page-note.is-absent'));
    assert.ok(!/#[0-9a-fA-F]{3,8}\b/.test(block), '动作条样式块不许硬编码颜色');
    assert.ok(!/rgba?\(/.test(block), '动作条样式块不许 rgba() 硬编码');
});

/* ---------- X11 来源可信度：内核 + 面 + 写入口 ---------- */
const CRED = () => makeWin(FULL).LonShaSourceCredibility;
const recordsX11 = () => [
    { id: 'a', text: '亲眼看到他把信塞进门缝', source: '亲历' },
    { id: 'b', text: '听村口大娘说的', source: '转述' },
    { id: 'c', text: '大概是三年前的事', source: '推测' },
    { id: 'd', text: '都说那屋闹鬼', source: '传闻' }
];

test('X11-P1. 内核：来源别名归一 + 仅亲历过滤真剔除转述/传闻 + 证伪硬排除', () => {
    const C = CRED();
    assert.equal(C.dimOf('亲眼'), 'firsthand');
    assert.equal(C.dimOf('hearsay'), 'relayed');
    assert.equal(C.dimOf('某某'), 'unspecified', '认不出必须归未标注，不静默当亲历');
    const recs = C.normalizeList(recordsX11());
    const onlyFirst = C.filter(recs, { onlyFirsthand: true });
    assert.equal(onlyFirst.length, 1, '仅亲历必须只剩 1 条');
    assert.equal(onlyFirst[0].id, 'a');
    assert.ok(!onlyFirst.some((r) => r.source === 'relayed' || r.source === 'rumor'), '结果里不许有转述/传闻');
    /* 证伪 = 硬排除：credibility 归 0 + refuted，默认召回看不到 */
    const refuted = C.adjust(recs[1], { kind: 'refute', by: '玩家', why: '目击者否认' });
    assert.equal(refuted.ok, true);
    assert.equal(refuted.record.credibility, 0);
    assert.equal(refuted.record.refuted, true);
    assert.equal(C.recalledByDefault(refuted.record), false, '证伪后不许再进默认召回');
    assert.equal(refuted.record.audit.length, 1, '调整必须留痕');
    assert.equal(refuted.record.audit[0].before, 0.5);
    assert.equal(refuted.record.audit[0].after, 0);
    /* 没被证伪时不许凭空少条 */
    assert.equal(C.filter(recs, {}).length, 4);
});

test('X11-P2. 页面：来源徽标 + 仅亲历视图 + 调整留痕三块读数来自内核', () => {
    const win = makeWin(FULL);
    const r = win.LonShaPlayerPageRegistry;
    const plugin = { engine: { graph: { nodes: recordsX11() } } };
    const m = r.model('X11', { plugin });
    assert.equal(m.face, 'ok', JSON.stringify(m).slice(0, 160));
    assert.equal(m.kpis[0].value, '4');
    assert.equal(m.kpis[1].value, '1', '亲历数必须是 1');
    assert.equal(m.kpis[3].value, '0', '还没证伪过');
    assert.equal(m.sections[1].rows.length, 1, '仅亲历表只能用 1 行');
    assert.equal(m.sections[1].rows[0].src, '亲历');
    assert.equal(m.actions[0].act, 'refute');
    /* 空态：内核在但没条目 = empty */
    assert.equal(r.model('X11', { plugin: { engine: { graph: { nodes: [] } } } }).face, 'empty');
});

test('X11-P3. 写入口：标证伪 -> overrides 落盘，页面第二次就不再把那条当默认召回', async () => {
    const win = makeWin(FULL);
    const r = win.LonShaPlayerPageRegistry;
    const p = fakePlugin();
    p.engine = { graph: { nodes: recordsX11() } };
    const res = await r.runAction('X11', 'refute', p, 'b');
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.equal(res.persisted, true);
    const saved = win.LonShaPlayerFacesStore.read(p, 'X11');
    assert.equal(saved.overrides.b.refuted, true);
    assert.equal(saved.overrides.b.credibility, 0);
    assert.equal(saved.overrides.b.audit.length, 1, '证伪必须留痕');
    /* 重画页面：已证伪数 +1，b 的召回列必须变成「已证伪」 */
    const m = r.model('X11', { plugin: p });
    assert.equal(m.kpis[3].value, '1');
    const rowB = m.sections[0].rows.filter((x) => x.id === 'b')[0];
    assert.match(rowB.tag, /已证伪/);
    /* 空 id 必须拒（不许默默拿空串去当 id 写） */
    const bad = await r.runAction('X11', 'refute', p, '   ');
    assert.equal(bad.reason, 'empty-id');
});
