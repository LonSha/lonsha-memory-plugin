// tests/v3491_dossier_board.test.mjs — P1-1：深度档案人读面板的四态与转义
// 主题：v3.490.0 建了六类 57 列内核与注入块，但「档案本体长什么样」从没有一面回答。
//   本档钉三件事：
//     A 结构面：入口卡片 / 视图分支 / 面板根节点各恰一处（多了就是第二套真源）。
//     B 行为面：把 settings-ui.js 里**真的** faceRead/faceHTML 与 dossier 分支原文切出来，
//       在 new Function 里跑四态 —— absent（没加载）与 empty（读到了确实空）必须不同形。
//     C 负控制：把 badRows 计数改成恒 0、把缺席判定改成永不缺席，同款断言必须翻红。
//   边界（诚实）：本档不启浏览器，不证明真 ST 里的排版/触摸；它证明的是「面板的判定与文案
//   真的由 state 决定」——这恰好是「加了一个视图」与「视图说实话」的分界。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const UI = ['settings-page-overview.js', 'settings-page-memory.js', 'settings-page-settings.js', 'settings-ui.js'].map((f) => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n'); /* [O17] */

const AMP = '\x26';

function esc(t) {
    return String(t == null ? '' : t).split(AMP).join(AMP + 'amp;').split('<').join(AMP + 'lt;').split('>').join(AMP + 'gt;');
}
function escAttr(t) { return esc(t).split('"').join(AMP + 'quot;'); }
const QUOT = AMP + 'quot;';

function sliceOnce(src, start, end, why) {
    const a = src.indexOf(start);
    assert.ok(a >= 0, '缺起点锚：' + why);
    const b = src.indexOf(end, a);
    assert.ok(b > a, '缺终点锚：' + why);
    assert.equal(src.indexOf(start, a + 1), -1, '起点锚不唯一：' + why);
    return src.slice(a, b);
}

// faceRead / faceBlocked / faceHTML —— 面板既有三态工具（真源码切片，连同 faceState 声明）
const FACE_START = "const faceState = { state: 'ok', reason: '', code: '' };";
const FACE_SRC_START = UI.indexOf(FACE_START);
assert.ok(FACE_SRC_START > 0, '找不到 faceState 声明');
const FACE_END = UI.indexOf('\n            };', UI.indexOf('ls-face-empty', FACE_SRC_START));
assert.ok(FACE_END > 0, 'faceHTML 没有结尾');
const FACE_CODE = UI.slice(FACE_SRC_START, FACE_END + '\n            };'.length);

// dossier 分支原文
const DOS_END = "            if (viewType === 'summaries') {";
const DOS_CODE = sliceOnce(UI, '/* [P1-1 · 2026-12-05]', DOS_END, 'dossier 分支');

function makeRunner(dosCode) {
    const body = [
        'return (function (eng, window) {',
        'let title = "", body = ""; const viewType = "dossier";',
        'const LS_DOSSIER_Q = String(__LSQ || "");   // 真源码里由 mount 闭包持有，切片里按参数注入',
        FACE_CODE,
        dosCode,
        'return { title: title, body: body, faceState: faceState };',
        '})(eng, window);'
    ].join('\n');
    // eslint-disable-next-line no-new-func
    const f = new Function('eng', 'window', 'esc', 'escAttr', 'reportUiError', '__LSQ', body);
    return (eng, win, q) => f(eng, win, esc, escAttr, () => {}, q);
}

const SCHEMA = {
    columns(kind) {
        if (kind === 'character') {
            return [
                { key: 'name', label: '姓名' },
                { key: 'gender_age', label: '性别年龄' },
                { key: 'identity', label: '身份职业' }
            ];
        }
        if (kind === 'location') {
            return [
                { key: 'name', label: '名称' },
                { key: 'parent', label: '上级地点' },
                { key: 'links', label: '可达地点' }
            ];
        }
        return [{ key: 'name', label: '名称' }];
    },
    idField() { return 'name'; }
};
const WIN = { LonShaDossierSchema: SCHEMA };

function mkState() {
    return { rows: { character: {}, location: {}, faction: {}, item: {}, event: {}, chronicle: {} }, aliases: {} };
}
function run(eng, win, q) {
    return makeRunner(DOS_CODE)(eng, win || WIN, q);
}

test('A 结构面：入口卡片 / 视图分支 / 面板根节点各恰一处', () => {
    assert.equal(UI.split('data-view="dossier"').length - 1, 1, '入口卡片必须恰一处');
    assert.equal(UI.split("viewType === 'dossier'").length - 1, 1, '视图分支必须恰一处');
    assert.equal(UI.split('data-dossier-board').length - 1, 1, '面板根节点必须恰一处');
    assert.equal(UI.split('const dState = eng ? eng._dossierState').length - 1, 1, '取数点必须唯一（与写入侧同一对象）');
});

test('B1 缺席态：没读到 state 时说「不可用」，机读态是 absent', () => {
    const r = run({});
    assert.equal(r.faceState.state, 'absent');
    assert.ok(r.body.indexOf('不可用') >= 0, '缺席态文案丢了');
    assert.ok(r.body.indexOf('真的没有') < 0, '缺席不许写成「真的没有」');
    assert.equal(r.title, '深度档案');
});

test('B2 空态：六类都读到但确实空时说「真的没有」', () => {
    const r = run({ _dossierState: mkState() });
    assert.equal(r.faceState.state, 'ok');
    assert.ok(r.body.indexOf('真的没有') >= 0, '空态文案丢了');
    assert.ok(r.body.indexOf('不可用') < 0, '空态不许写成「不可用」');
});

test('B3 在场态：逐类逐行渲染，列标签与值必须真出现', () => {
    const st = mkState();
    st.rows.character['阿绣'] = { fields: { name: '阿绣', gender_age: '女·16', identity: '药师' } };
    const r = run({ _dossierState: st });
    assert.equal(r.faceState.state, 'ok');
    assert.ok(r.body.indexOf('data-dossier-kind="character"') >= 0, '缺人物分类块');
    assert.ok(r.body.indexOf('阿绣') >= 0, '缺行 id');
    assert.ok(r.body.indexOf('性别年龄：女·16') >= 0, '缺列值（没走 schema 的 label）');
    assert.ok(r.body.indexOf('身份职业：药师') >= 0, '缺第二列');
    assert.ok(r.body.indexOf('data-dossier-total="1"') >= 0, '总数读数不对');
    assert.ok(r.body.indexOf('data-dossier-bad="0"') >= 0, '畸形行读数不该是 1');
    assert.ok(r.body.indexOf('还没有：地点') >= 0, '空类必须具名，不许静默省略');
});

test('B4 畸形行：fields 缺失要计入 bad，并明说「不是没有这一行」', () => {
    const st = mkState();
    st.rows.character['坏的'] = {};
    const r = run({ _dossierState: st });
    assert.ok(r.body.indexOf('data-dossier-bad="1"') >= 0, '畸形行没计入读数');
    assert.ok(r.body.indexOf('畸形行') >= 0, '畸形行文案丢了');
});

test('B5 转义：实体 id 与字段值里的引号/尖括号必须转义', () => {
    const st = mkState();
    st.rows.character['a' + String.fromCharCode(34) + '><b>x'] = { fields: { name: 'x', identity: '<script>alert(1)</script>' } };
    const r = run({ _dossierState: st });
    assert.ok(r.body.indexOf('<b>x') < 0, '属性值被原样写出（属性吞并）');
    assert.ok(r.body.indexOf('<script>') < 0, '字段值未转义（注入）');
    assert.ok(r.body.indexOf(QUOT) >= 0, '应出现实体转义形态');
});

test('B6 负控制一：把畸形行计数改成恒 0，同款断言必须翻红', () => {
    const broken = DOS_CODE.replace('if (!f) badRows += 1;', 'if (!f) badRows += 0;');
    assert.notEqual(broken, DOS_CODE, '破坏没打中（锚点变了）');
    const st = mkState();
    st.rows.character['坏的'] = {};
    const r = makeRunner(broken)({ _dossierState: st }, WIN);
    assert.ok(r.body.indexOf('data-dossier-bad="1"') < 0, '破坏后仍报出畸形行读数 -> 该判据没被测到');
});

test('B7 负控制二：把缺席判定改成永不缺席，缺席态必须变成空态文案', () => {
    const broken = DOS_CODE.replace("? '档案模块未加载，或这个故事还没生成过档案' : ''", "? '' : ''");
    assert.notEqual(broken, DOS_CODE, '破坏没打中（锚点变了）');
    const r = makeRunner(broken)({}, WIN);
    assert.notEqual(r.faceState.state, 'absent', '破坏后仍判缺席 -> 判据恒真');
    assert.ok(r.body.indexOf('不可用') < 0, '破坏后不该再报缺席文案');
});

test('B8 面板不写回：渲染对 state 零副作用，两次读数一致', () => {
    const st = mkState();
    st.rows.character['阿绣'] = { fields: { name: '阿绣', identity: '药师' } };
    const before = JSON.stringify(st);
    const r1 = run({ _dossierState: st });
    const r2 = run({ _dossierState: st });
    assert.equal(JSON.stringify(st), before, '渲染改动了 state（面板不许写回）');
    assert.equal(r1.body, r2.body, '两次渲染不一致');
});

test('C 当版锚：分支注释带项号，便于回滚与追溯', () => {
    assert.ok(DOS_CODE.indexOf('[P1-1') >= 0, '缺项号锚');
});

test('B9 人物地图：parent 与 links 真画成边，只画写下来的连接', () => {
    const st = mkState();
    st.rows.location['祠堂'] = { fields: { name: '祠堂', parent: '阿家村', links: '药铺、祠堂广场' } };
    st.rows.location['药铺'] = { fields: { name: '药铺', parent: '阿家村' } };
    const r = run({ _dossierState: st });
    assert.ok(r.body.indexOf('data-dossier-map="1"') >= 0, '地图块没出现');
    assert.ok(r.body.indexOf('祠堂 --上级--> 阿家村') >= 0, '归属边没画出来');
    assert.ok(r.body.indexOf('祠堂 --相连--> 药铺') >= 0, '邻接边没画出来');
    assert.ok(r.body.indexOf('data-dossier-edges="4"') >= 0, '边数不对（两条 parent + 两条 link），实得：' + (r.body.match(/data-dossier-edges="(\d+)"/) || [])[1]);
});

test('B10 人物地图：没有 parent/links 时明说「地图没有边」，不猜位置', () => {
    const st = mkState();
    st.rows.location['祠堂'] = { fields: { name: '祠堂', desc: '村口的老屋' } };
    const r = run({ _dossierState: st });
    assert.ok(r.body.indexOf('data-dossier-map="0"') >= 0, '该报「没有边」');
    assert.ok(r.body.indexOf('-->') < 0, '无连接却画了边');
});

test('B11 负控制：把 parent 读取拆掉，边数必须掉到 2（只剩 links）', () => {
    const broken = DOS_CODE.replace('if (up) edges.push(', 'if (false) edges.push(');
    assert.notEqual(broken, DOS_CODE, '破坏没打中');
    const st = mkState();
    st.rows.location['祠堂'] = { fields: { name: '祠堂', parent: '阿家村', links: '药铺、祠堂广场' } };
    const r = makeRunner(broken)({ _dossierState: st }, WIN);
    assert.ok(r.body.indexOf('data-dossier-edges="2"') >= 0, '破坏后边数没变 -> 归属边判据没被测到');
    assert.ok(r.body.indexOf('祠堂 --上级--> 阿家村') < 0, '破坏后仍画出归属边');
});

// 秘密账：三态单一真源（与 secret-ledger.js 同口径的最小实现）
const SEC_API = {
    knowledgeOf(item, who) {
        const knowers = Array.isArray(item && item.knowers) ? item.knowers : [];
        if (!knowers.length) return 'unlisted';
        return knowers.indexOf(String(who || '').trim()) >= 0 ? 'knower' : 'listed';
    }
};
function winWithSecrets() {
    return { LonShaDossierSchema: SCHEMA, LonShaSecretLedger: SEC_API };
}
function stWithSecrets(items) {
    const st = mkState();
    st.rows.character['阿绣'] = { fields: { name: '阿绣' } };
    return Object.assign(st, { items: items });
}

test('B12 秘密边界：知情者看得到，不知情者一个字符都不带', () => {
    const items = [
        { id: 'sec_1', secret: '养女实为仇家之后', knowers: ['阿绣'] },
        { id: 'sec_2', secret: '账房私吞过三百两', knowers: ['沈砚'] }
    ];
    const eng = { _currentSpeaker: '阿绣', worldProg: { secretLedger: { items: items } } };
    const r = makeRunner(DOS_CODE)(eng, winWithSecrets());
    assert.ok(r.body.indexOf('data-secret-knower="1"') >= 0, '知情条数不对');
    assert.ok(r.body.indexOf('养女实为仇家之后') >= 0, '知情者该看得到自己知道的那条');
    assert.ok(r.body.indexOf('账房私吞过三百两') < 0, '不知情者的秘密正文泄漏了');
    assert.ok(r.body.indexOf('data-secret-withheld-line="1"') >= 0, '被挡下的条数没报出来');
});

test('B13 秘密边界：没有当前说话人时，一条正文都不展开（fail-closed）', () => {
    const items = [{ id: 'sec_1', secret: '养女实为仇家之后', knowers: ['阿绣'] }];
    const eng = { _currentSpeaker: '', worldProg: { secretLedger: { items: items } } };
    const r = makeRunner(DOS_CODE)(eng, winWithSecrets());
    assert.ok(r.body.indexOf('养女实为仇家之后') < 0, '无说话人却展开了秘密正文');
    assert.ok(r.body.indexOf('data-secret-knower="0"') >= 0, '无说话人时知情计数应为 0');
    assert.ok(r.body.indexOf('没有一条正文') >= 0 || r.body.indexOf('一条秘密正文都不展开') >= 0, '缺 fail-closed 说明');
});

test('B14 秘密边界：模块缺席时全判「判不了」，不展开也不冒充「都不知道」', () => {
    const items = [{ id: 'sec_1', secret: '养女实为仇家之后', knowers: ['阿绣'] }];
    const eng = { _currentSpeaker: '阿绣', worldProg: { secretLedger: { items: items } } };
    const r = makeRunner(DOS_CODE)(eng, { LonShaDossierSchema: SCHEMA });
    assert.ok(r.body.indexOf('养女实为仇家之后') < 0, '模块缺席仍展开了正文');
    assert.ok(r.body.indexOf('data-secret-undecided="1"') >= 0, '缺席应记「判不了」一档');
});

test('B15 负控制：守卫三层互补 —— 单拆一道不漏，拆到内核判定必漏', () => {
    const items = [{ id: 'sec_1', secret: '养女实为仇家之后', knowers: ['阿绣'] }];
    const eng = { _currentSpeaker: '', worldProg: { secretLedger: { items: items } } };
    const BODY = '养女实为仇家之后';

    // 甲：去掉计数层的 viewer 守卫（面板自己那一道）
    const a = DOS_CODE.replace("if (k === 'knower' && secViewer) {", "if (k === 'knower') {");
    assert.notEqual(a, DOS_CODE, '破坏甲没打中');
    assert.ok(makeRunner(a)(eng, winWithSecrets()).body.indexOf(BODY) < 0,
        '只拆甲就漏了 -> 内核 knowledgeOf 对空 viewer 的兜底没在守');

    // 乙：再拆渲染分支的 no-viewer 早退（第二道）
    const b = a.replace('if (!secViewer) {', 'if (false) {');
    assert.notEqual(b, a, '破坏乙没打中');
    assert.ok(makeRunner(b)(eng, winWithSecrets()).body.indexOf(BODY) < 0,
        '甲乙全拆就漏了 -> 内核兜底没在守');

    // 丙：最后把内核判定换成「无条件知情」的桩 —— 此时必须漏；
    //     否则上面两条「不漏」只是判据失灵，不是防线在承重。
    const stub = { knowledgeOf: function () { return 'knower'; } };
    const r3 = makeRunner(b)(eng, { LonShaDossierSchema: SCHEMA, LonShaSecretLedger: stub });
    assert.ok(r3.body.indexOf(BODY) >= 0, '连内核判定都拆了仍不漏 -> 本判据根本没测到正文');
});

/* ──────────────────────────────────────────────────────────
 * P1-4 档案变更史（[P1-4] 块）
 * ────────────────────────────────────────────────────────── */
function mkStateH(history) {
    const st = mkState();
    if (history !== undefined) st.history = history;
    return st;
}
function histEng(history) {
    return { _dossierState: mkStateH(history) };
}

test('C1 结构面：变更史两种态各恰一处，取数点唯一', () => {
    assert.equal(UI.split('data-dossier-history').length - 1, 2, '有记录 / 没记录 两态各一处');
    assert.equal(UI.split('const HIS = Array.isArray(P4_ST.history)').length - 1, 1, '取数点必须唯一');
    assert.equal(UI.split('const P4_ST = eng ? eng._dossierState : null').length - 1, 1, 'state 取数点唯一（与写入侧同一对象）');
});

test('C2 有历史：楼层 / 类型 / 列 / 旧->新 都落 DOM', () => {
    const r = run(histEng([
        { kind: 'item', id: '青锋剑', key: 'sharpness', from: '钝', to: '利', floor: 12, op: 'set' }
    ]));
    assert.ok(r.body.indexOf('data-his-op="set"') >= 0, '缺 op 机读位');
    assert.ok(r.body.indexOf('楼层 12') >= 0, '缺楼层');
    assert.ok(r.body.indexOf('物品') >= 0, '缺类型中文名');
    assert.ok(r.body.indexOf('青锋剑') >= 0, '缺条目名');
    assert.ok(r.body.indexOf('sharpness') >= 0, '缺列名');
    assert.ok(r.body.indexOf('钝') >= 0 && r.body.indexOf('利') >= 0, '缺旧值 / 新值');
});

test('C3 最近的在前：倒序显示，不是正序', () => {
    const r = run(histEng([
        { kind: 'item', id: 'A', key: 'k', from: '1', to: '2', floor: 1, op: 'set' },
        { kind: 'item', id: 'B', key: 'k', from: '3', to: '4', floor: 2, op: 'set' }
    ]));
    assert.ok(r.body.indexOf('楼层 2') < r.body.indexOf('楼层 1'), '最新一条必须排在最前');
});

test('C4 超上限如实交代：只列最近 20 条，并报「另有 N 条更早的没显示」', () => {
    const arr = [];
    for (let i = 1; i <= 25; i++) arr.push({ kind: 'event', id: 'E' + i, key: 'k', from: 'x', to: 'y', floor: i, op: 'set' });
    const r = run(histEng(arr));
    assert.equal(r.body.split('data-his-op=').length - 1, 20, '显示条数必须正好 20');
    assert.ok(r.body.indexOf('另有 5 条更早的没显示') >= 0, '截断必须报数');
    assert.ok(r.body.indexOf('E25') >= 0, '最近的一条必须在');
    assert.ok(r.body.indexOf('E5') < 0, '第 5 条已在截断外');
});

test('C5 没记录：说「没记变更」，不说「从没改过」', () => {
    const r = run(histEng(undefined));
    assert.ok(r.body.indexOf('data-dossier-history="absent"') >= 0, '缺缺席机读位');
    assert.ok(r.body.indexOf('这份存档没有变更史字段') >= 0, '缺解释');
    assert.ok(r.body.indexOf('「没记」不等于「从没改过」') >= 0, '缺诚实边界');
});

test('C6 空数组与「没记录」不同形：报「还没有变更记录」', () => {
    const r = run(histEng([]));
    assert.ok(r.body.indexOf('data-dossier-history="0"') >= 0, '空历史仍是「有字段」，机读值为 0');
    assert.ok(r.body.indexOf('还没有变更记录') >= 0, '缺空态文案');
    assert.ok(r.body.indexOf('data-dossier-history="absent"') < 0, '空数组不得与缺席同形');
});

test('C7 负控制：去掉倒序，C3 的判据必须真翻红', () => {
    const broken = DOS_CODE.replace(
        'HIS.slice(Math.max(0, hisTotal - HIS_SHOW)).reverse()',
        'HIS.slice(Math.max(0, hisTotal - HIS_SHOW))');
    assert.notEqual(broken, DOS_CODE, '破坏没打中（锚点变了）');
    const r = makeRunner(broken)(histEng([
        { kind: 'item', id: 'A', key: 'k', from: '1', to: '2', floor: 1, op: 'set' },
        { kind: 'item', id: 'B', key: 'k', from: '3', to: '4', floor: 2, op: 'set' }
    ]), WIN);
    assert.ok(r.body.indexOf('楼层 2') > r.body.indexOf('楼层 1'), '去掉倒序后仍最新在前 -> C3 没在守');
});

test('C8 负控制：把「没记」写成「从没改过」，C5 必须真翻红', () => {
    const broken = DOS_CODE.replace('「没记」不等于「从没改过」', '从没改过');
    assert.notEqual(broken, DOS_CODE, '破坏没打中（锚点变了）');
    const r = makeRunner(broken)(histEng(undefined), WIN);
    assert.ok(r.body.indexOf('从没改过') >= 0, '破坏未生效');
    assert.ok(r.body.indexOf('「没记」不等于') < 0, 'C5 的诚实边界判据没在守');
});

test('C9 只读：渲染不改动 state（快照一致）', () => {
    const st = mkStateH([{ kind: 'item', id: 'X', key: 'k', from: 'a', to: 'b', floor: 3, op: 'set' }]);
    const snap = JSON.stringify(st);
    run({ _dossierState: st });
    assert.equal(JSON.stringify(st), snap, '面板不得回写 state');
});

/* ──────────────────────────────────────────────────────────
 * P1-5 档案检索（[P1-5] 块）
 * ────────────────────────────────────────────────────────── */
function mkStateQ() {
    return {
        rows: {
            character: {
                '阿绣': { id: '阿绣', fields: { name: '阿绣', identity: '绣娘' }, firstFloor: 1, lastFloor: 5, updates: 2 }
            },
            location: {}, faction: {}, item: {}, event: {}, chronicle: {}
        },
        history: []
    };
}
function engQ() { return { _dossierState: mkStateQ() }; }

test('D1 结构面：检索框 / 绑定选择器 / 检索词声明 / 重建路径各恰一处', () => {
    assert.equal(UI.split('id="ls-dossier-q"').length - 1, 1, '检索框恰一处');
    assert.equal(UI.split("ov.querySelector('#ls-dossier-q')").length - 1, 1, '绑定选择器恰一处');
    assert.equal(UI.split("let LS_DOSSIER_Q = '';").length - 1, 1, '检索词只在内存里声明一处（不落存档）');
    assert.equal(UI.split("plugin.showBrowser('dossier')").length - 1, 1, '重建必须走 showBrowser，不就地改 DOM');
});

test('D2 命中：类型 / 条目 / 列标签 / 值 都落 DOM，命中数机读如实', () => {
    const r = run(engQ(), WIN, '绣娘');
    assert.ok(r.body.indexOf('data-dossier-hits="1"') >= 0, '命中数应为 1');
    assert.ok(r.body.indexOf('data-dossier-q="绣娘"') >= 0, '检索词须机读可读');
    assert.ok(r.body.indexOf('身份职业') >= 0, '缺 schema 列标签（不吐 key）');
    assert.ok(r.body.indexOf('阿绣') >= 0, '缺条目名');
});

test('D3 检索词先 trim：前后空格不影响命中', () => {
    const r = run(engQ(), WIN, '  绣娘  ');
    assert.ok(r.body.indexOf('data-dossier-hits="1"') >= 0, 'trim 后应命中 1 处');
    assert.ok(r.body.indexOf('data-dossier-q="绣娘"') >= 0, '机读检索词也应是 trim 后的形态');
});

test('D4 零命中与「档案空」不同形', () => {
    const r = run(engQ(), WIN, '绝无此词');
    assert.ok(r.body.indexOf('data-dossier-hits="0"') >= 0, '零命中须机读为 0');
    assert.ok(r.body.indexOf('档案里没有出现这个词') >= 0, '零命中须解释成「没出现」，不是「没有档案」');
});

test('D5 空查询不输出命中块：不把「没搜」读成「全部命中」', () => {
    const r = run(engQ(), WIN, '');
    assert.ok(r.body.indexOf('data-dossier-hits') < 0, '空查询不得出现命中块');
});

test('D6 大小写归一：英文值小写也能搜到', () => {
    const st = mkStateQ();
    st.rows.item = { '青锋剑': { id: '青锋剑', fields: { name: '青锋剑', note: 'Sharpen 过的刃' } } };
    const r = run({ _dossierState: st }, WIN, 'sharpen');
    assert.ok(r.body.indexOf('Sharpen') >= 0, '小写检索须命中大写原文');
});

test('D7 负控制：两侧归一都拆掉，D6 必须真翻红', () => {
    /* 只拆一侧拆不出红：ql 保留原样、值侧仍 lowercase，'sharpen' 照样命中 'Sharpen'。
     * 归一是一个**成对**的动作，判据必须把成对的两侧一起拆，否则测的是一半。 */
    let broken = DOS_CODE.replace('const ql = Q5.toLowerCase();', 'const ql = Q5;');
    assert.notEqual(broken, DOS_CODE, '破坏甲没打中（ql 侧）');
    const beforeVal = broken;
    broken = broken.split('.toLowerCase().indexOf(ql)').join('.indexOf(ql)');
    assert.notEqual(broken, beforeVal, '破坏乙没打中（值侧）');
    const st = mkStateQ();
    st.rows.item = { '青锋剑': { id: '青锋剑', fields: { name: '青锋剑', note: 'Sharpen 过的刃' } } };
    const r = makeRunner(broken)({ _dossierState: st }, WIN, 'sharpen');
    assert.ok(r.body.indexOf('data-dossier-hits="0"') >= 0, '拆掉归一后仍命中 -> D6 没在守');
});

test('D8 转义：字段值里的尖括号不得成为标签', () => {
    const st = mkStateQ();
    st.rows.character['阿绣'].fields.identity = '绣娘<img src=x>';
    const r = run({ _dossierState: st }, WIN, 'img src');
    assert.ok(r.body.indexOf('<img') < 0, '命中值必须转义，不得原样落 DOM');
    assert.ok(r.body.indexOf('img src') >= 0, '转义后文本仍须可读');
});

test('D9 只读：检索不改动 state（快照一致）', () => {
    const st = mkStateQ();
    const snap = JSON.stringify(st);
    run({ _dossierState: st }, WIN, '绣娘');
    assert.equal(JSON.stringify(st), snap, '检索不得回写 state');
});

test('D10 负控制：把零命中说成「档案是空的」，D4 必须真翻红', () => {
    const broken = DOS_CODE.replace('档案里没有出现这个词', '档案是空的');
    assert.notEqual(broken, DOS_CODE, '破坏没打中（锚点变了）');
    const r = makeRunner(broken)(engQ(), WIN, '绝无此词');
    assert.ok(r.body.indexOf('档案是空的') >= 0, '破坏未生效');
    assert.ok(r.body.indexOf('档案里没有出现这个词') < 0, 'D4 的诚实边界没在守');
});

/* ──────────────────────────────────────────────────────────
 * P1-6 档案导出（[P1-6] buildDossierMd）
 * ────────────────────────────────────────────────────────── */
const MD_START = 'const buildDossierMd = (st, schema) => {';
const MD_A = UI.indexOf(MD_START);
assert.ok(MD_A > 0, '找不到导出函数 buildDossierMd');
const MD_B = UI.indexOf('\n        };\n', MD_A);
assert.ok(MD_B > MD_A, '导出函数没有结尾锚');
const MD_CODE = UI.slice(MD_A, MD_B + '\n        };'.length);

function mdOf(st, win) {
    // eslint-disable-next-line no-new-func
    const make = new Function('return (function () {\n' + MD_CODE + '\n return buildDossierMd; })();');
    const fn = make();
    return fn(st, (win && win.LonShaDossierSchema) || SCHEMA);
}

test('E1 结构面：导出函数 / 按钮 / 绑定选择器各恰一处', () => {
    assert.equal(UI.split(MD_START).length - 1, 1, '导出函数恰一处');
    assert.equal(UI.split('id="ls-dossier-export"').length - 1, 1, '导出按钮恰一处');
    assert.equal(UI.split("ov.querySelector('#ls-dossier-export')").length - 1, 1, '绑定选择器恰一处');
});

test('E2 内容：类标题 / 条目 / schema 列标签 / 合计 都在', () => {
    const md = mdOf(mkStateQ(), WIN);
    assert.ok(md.indexOf('## 人物（1）') >= 0, '缺类标题与计数');
    assert.ok(md.indexOf('### 阿绣') >= 0, '缺条目');
    assert.ok(md.indexOf('- 身份职业：绣娘') >= 0, '缺 schema 列标签（导出不得吐 key）');
    assert.ok(md.indexOf('合计 1 条 / 1 类有内容') >= 0, '缺合计行');
});

test('E3 空类明说「暂时没抽到」，并汇总空类', () => {
    const md = mdOf(mkStateQ(), WIN);
    assert.ok(md.indexOf('> 这一类还没有条目') >= 0, '空类必须明说');
    assert.ok(md.indexOf('空类：地点、势力、物品、事件、编年') >= 0, '空类必须逐项点名');
    assert.ok(md.indexOf('## 地点（0）') >= 0, '空类仍要出现在目录里（不是删掉）');
});

test('E4 没有档案：说「不可导出」而不是「空档案」', () => {
    const md = mdOf(null, WIN);
    assert.ok(md.indexOf('没有档案可导出') >= 0, '缺缺席交代');
    assert.ok(md.indexOf('这**不是**空档案') >= 0, '必须区分「没有档案」与「空档案」');
    assert.ok(md.indexOf('## 人物') < 0, '缺席时不得伪造空类目录');
});

test('E5 秘密正文不入导出（本函数只读 rows）', () => {
    const st = mkStateQ();
    st.worldProg = { secretLedger: { items: [{ id: 's1', secret: '养女实为仇家之后', knowers: ['阿绣'] }] } };
    const md = mdOf(st, WIN);
    assert.ok(md.indexOf('养女实为仇家之后') < 0, '导出不得带秘密正文');
    assert.ok(md.indexOf('secretLedger') < 0, '导出不得带秘密结构键');
});

test('E6 换行压平：字段值里的换行不得破坏 Markdown 结构', () => {
    const st = mkStateQ();
    st.rows.character['阿绣'].fields.identity = '绣娘\n# 假标题\n第二行';
    const md = mdOf(st, WIN);
    assert.ok(md.indexOf('\n# 假标题') < 0, '换行必须压平（否则值会变成标题）');
    assert.ok(md.indexOf('绣娘 # 假标题 第二行') >= 0, '压平后仍需可读');
});

test('E7 负控制：拆掉压平，E6 必须真翻红', () => {
    const brokenCode = MD_CODE.replace("replace(/\\s+/g, ' ')", "replace(/\\u0000/g, ' ')");
    assert.notEqual(brokenCode, MD_CODE, '破坏没打中（锚点变了）');
    // eslint-disable-next-line no-new-func
    const make = new Function('return (function () {\n' + brokenCode + '\n return buildDossierMd; })();');
    const st = mkStateQ();
    st.rows.character['阿绣'].fields.identity = '绣娘\n# 假标题\n第二行';
    const md = make()(st, SCHEMA);
    assert.ok(md.indexOf('\n# 假标题') >= 0, '拆掉压平后仍无换行 -> E6 判据没在守');
});

test('E8 只读：导出不改动 state（快照一致）', () => {
    const st = mkStateQ();
    const snap = JSON.stringify(st);
    mdOf(st, WIN);
    assert.equal(JSON.stringify(st), snap, '导出不得回写 state');
});

test('E9 同源：导出的类计数与面板 data-dossier-count 逐类一致', () => {
    const st = mkStateQ();
    st.rows.item = { '青锋剑': { id: '青锋剑', fields: { name: '青锋剑' }, firstFloor: 2, lastFloor: 6, updates: 3 } };
    const r = run({ _dossierState: st }, WIN, '');
    const md = mdOf(st, WIN);
    const kinds = ['character', 'location', 'faction', 'item', 'event', 'chronicle'];
    for (let i = 0; i < kinds.length; i++) {
        const k = kinds[i];
        const m = r.body.match(new RegExp('data-dossier-kind="' + k + '" data-dossier-count="(\\d+)"'));
        const label = ({ character: '人物', location: '地点', faction: '势力', item: '物品', event: '事件', chronicle: '编年' })[k];
        if (!m) {
            /* 面板对空类不渲染明细块（没有可展开的行），所以「没有标记」只允许对应导出侧 0 条。 */
            assert.ok(md.indexOf('## ' + label + '（0）') >= 0, '面板没有 ' + k + ' 的标记，导出却非 0（两套口径）');
            continue;
        }
        assert.ok(md.indexOf('## ' + label + '（' + m[1] + '）') >= 0, '导出与面板 ' + k + ' 计数不一致（两套口径）');
    }
});

/* ──────────────────────────────────────────────────────────
 * P1-7 缺口工作台（[P1-7] 块）
 * ────────────────────────────────────────────────────────── */
const SCHEMA_RANK = {
    columns(kind) {
        if (kind === 'character') {
            return [{ key: 'name', label: '姓名', rank: 1 }, { key: 'note', label: '备注', rank: 2 }];
        }
        return [{ key: 'name', label: '名称', rank: 1 }];
    },
    idField() { return 'name'; }
};
const WIN_RANK = { LonShaDossierSchema: SCHEMA_RANK };

test('F1 结构面：缺口块恰一处', () => {
    assert.equal(UI.split('data-dossier-gaps').length - 1, 1, '缺口块恰一处');
});

test('F2 有缺口：逐行点名「哪一行的哪一列空着」', () => {
    const r = run({ _dossierState: mkStateQ() }, WIN, '');
    assert.ok(r.body.indexOf('data-dossier-gaps="1:0"') >= 0, '核心 1 / 扩展 0（测试 schema 无 rank，一律按核心）');
    assert.ok(r.body.indexOf('性别年龄 空着') >= 0, '必须点名具体列（用 schema 标签，不吐 key）');
    assert.ok(r.body.indexOf('阿绣') >= 0, '必须点名具体行');
});

test('F3 分层：rank 2 空着算扩展，不算核心', () => {
    const st = { rows: { character: { '阿绣': { id: '阿绣', fields: { name: '阿绣' } } }, location: {}, faction: {}, item: {}, event: {}, chronicle: {} } };
    const r = run({ _dossierState: st }, WIN_RANK, '');
    assert.ok(r.body.indexOf('data-dossier-gaps="0:1"') >= 0, 'rank 2 空列必须记在扩展侧');
    assert.ok(r.body.indexOf('备注 空着') >= 0, '扩展列的缺口也要点名');
});

test('F4 无缺口：说「列都填了」，不夸成「档案没问题」', () => {
    const st = { rows: { character: { '阿绣': { id: '阿绣', fields: { name: '阿绣', note: '绣娘' } } }, location: {}, faction: {}, item: {}, event: {}, chronicle: {} } };
    const r = run({ _dossierState: st }, WIN_RANK, '');
    assert.ok(r.body.indexOf('data-dossier-gaps="0:0"') >= 0, '无缺口须机读为 0:0');
    assert.ok(r.body.indexOf('没有空列') >= 0, '缺无缺口文案');
    assert.ok(r.body.indexOf('不说明填得对') >= 0, '不得把「填满了」说成「填对了」');
});

test('F5 空档案：不出现缺口块（空档案由「真的没有」那一栏交代，不在这里伪造 0 缺口）', () => {
    const r = run({ _dossierState: mkState() }, WIN, '');
    assert.ok(r.body.indexOf('data-dossier-gaps') < 0, '空档案不得渲染缺口工作台');
    assert.ok(r.body.indexOf('真的没有') >= 0, '空档案仍须由既有空态文案交代');
});

test('F6 只读：缺口检查不改动 state', () => {
    const st = mkStateQ();
    const snap = JSON.stringify(st);
    run({ _dossierState: st }, WIN, '');
    assert.equal(JSON.stringify(st), snap, '缺口检查不得回写 state');
});

test('F7 负控制：把 rank 2 一律当核心，F3 必须真翻红', () => {
    const broken = DOS_CODE.replace(
        "const isCore7 = (cols7[c7].rank === undefined) ? true : (cols7[c7].rank === 1);",
        'const isCore7 = true;');
    assert.notEqual(broken, DOS_CODE, '破坏没打中（锚点变了）');
    const st = { rows: { character: { '阿绣': { id: '阿绣', fields: { name: '阿绣' } } }, location: {}, faction: {}, item: {}, event: {}, chronicle: {} } };
    const r = makeRunner(broken)({ _dossierState: st }, WIN_RANK, '');
    assert.ok(r.body.indexOf('data-dossier-gaps="0:1"') < 0, '拆掉分层后仍是 0:1 -> F3 判据没在守');
});

test('F8 超上限：只列 40 处并报「另有 N 处没显示」', () => {
    const rows = {};
    for (let i = 0; i < 30; i++) rows['角色' + i] = { id: '角色' + i, fields: {} };
    const st = { rows: { character: rows, location: {}, faction: {}, item: {}, event: {}, chronicle: {} } };
    const r = run({ _dossierState: st }, WIN_RANK, '');
    // 30 行 × 2 列全空 = 60 处
    assert.ok(r.body.indexOf('data-dossier-gaps="30:30"') >= 0, '应数出 30 核心 + 30 扩展共 60 处');
    assert.ok(r.body.indexOf('另有 20 处没显示') >= 0, '截断必须报数');
    assert.equal(r.body.split('data-gap-core=').length - 1, 40, '只列前 40 处');
});

/* ──────────────────────────────────────────────────────────
 * P1-8 事件双轴（[P1-8] 块）
 * ────────────────────────────────────────────────────────── */
function mkEvents(arr) {
    const ev = {};
    for (let i = 0; i < arr.length; i++) {
        ev[arr[i].title] = {
            id: arr[i].title,
            fields: { title: arr[i].title, story_date: arr[i].date || '', floor: String(arr[i].floor) },
            firstFloor: arr[i].floor,
            lastFloor: arr[i].floor,
            updates: 1
        };
    }
    return { rows: { character: {}, location: {}, faction: {}, item: {}, event: ev, chronicle: {} }, history: [] };
}

function axisSeg(body) {
    const i = body.indexOf('data-event-axis');
    return i < 0 ? '' : body.slice(i);
}

test('G1 结构面：双轴块恰一处', () => {
    assert.equal(UI.split('data-event-axis').length - 1, 1, '双轴块恰一处');
});

test('G2 楼层是硬轴：乱序输入必须按楼层升序输出', () => {
    const st = mkEvents([
        { title: '丙事', floor: 9, date: '三年后' },
        { title: '甲事', floor: 2, date: '景和二年' },
        { title: '乙事', floor: 5 }
    ]);
    const seg = axisSeg(run({ _dossierState: st }, WIN, '').body);
    assert.ok(seg.indexOf('data-event-axis="3:2"') >= 0, '共 3 条 / 有日期 2 条');
    assert.ok(seg.indexOf('甲事') < seg.indexOf('乙事'), '第 2 楼必须在第 5 楼之前');
    assert.ok(seg.indexOf('乙事') < seg.indexOf('丙事'), '第 5 楼必须在第 9 楼之前');
});

test('G3 不替玩家排剧情时间先后：日期串原样照抄，顺序仍按楼层', () => {
    const st = mkEvents([
        { title: '后发生但日期更早', floor: 9, date: '景和二年' },
        { title: '先发生但日期更晚', floor: 2, date: '三年后' }
    ]);
    const seg = axisSeg(run({ _dossierState: st }, WIN, '').body);
    assert.ok(seg.indexOf('先发生但日期更晚') < seg.indexOf('后发生但日期更早'), '不得按日期字典序重排');
    assert.ok(seg.indexOf('不替你排先后') >= 0, '必须声明这条边界');
});

test('G4 缺日期如实：只有楼层的条目要说「原文没写」', () => {
    const st = mkEvents([{ title: '无日期事', floor: 3 }]);
    const seg = axisSeg(run({ _dossierState: st }, WIN, '').body);
    assert.ok(seg.indexOf('data-event-axis="1:0"') >= 0, '共 1 条 / 有日期 0 条');
    assert.ok(seg.indexOf('没有写剧情时间') >= 0, '缺日期必须明说');
    assert.ok(seg.indexOf('原文没写') >= 0, '缺日期不得读成「没有发生时间」');
});

test('G5 没事件：不渲染双轴块（由「还没有：事件」兜底）', () => {
    const r = run({ _dossierState: mkStateQ() }, WIN, '');
    assert.ok(r.body.indexOf('data-event-axis') < 0, '无事件时不得渲染双轴块');
});

test('G6 楼层缺失时退回首次出现楼层，不伪造 0', () => {
    const st = { rows: { character: {}, location: {}, faction: {}, item: {}, event: { '某事': { id: '某事', fields: { title: '某事' }, firstFloor: 12 } }, chronicle: {} } };
    const seg = axisSeg(run({ _dossierState: st }, WIN, '').body);
    assert.ok(seg.indexOf('第 12 楼') >= 0, '应退回 firstFloor=12');
});

test('G7 负控制：把排序改成不排，G2 必须真翻红', () => {
    const broken = DOS_CODE.replace(
        'const byFloor8 = list8.slice().sort((x8, y8) => x8.floor - y8.floor);',
        'const byFloor8 = list8.slice();');
    assert.notEqual(broken, DOS_CODE, '破坏没打中（锚点变了）');
    const st = mkEvents([
        { title: '丙事', floor: 9, date: '三年后' },
        { title: '甲事', floor: 2, date: '景和二年' }
    ]);
    const r = makeRunner(broken)({ _dossierState: st }, WIN, '');
    assert.ok(r.body.indexOf('丙事') < r.body.indexOf('甲事'), '拆掉排序后仍升序 -> G2 判据没在守');
});

test('G8 只读：双轴不改动 state', () => {
    const st = mkEvents([{ title: '甲事', floor: 2, date: '景和二年' }]);
    const snap = JSON.stringify(st);
    run({ _dossierState: st }, WIN, '');
    assert.equal(JSON.stringify(st), snap, '双轴不得回写 state');
});

/* ──────────────────────────────────────────────────────────
 * P1-9 势力关系网（[P1-9] 块）
 * ────────────────────────────────────────────────────────── */
function mkFactions(map) {
    const fa = {};
    const keys = Object.keys(map);
    for (let i = 0; i < keys.length; i++) {
        fa[keys[i]] = { id: keys[i], fields: { name: keys[i], relations: map[keys[i]] || '' } };
    }
    return { rows: { character: {}, location: {}, faction: fa, item: {}, event: {}, chronicle: {} }, history: [] };
}
function netSeg(body) {
    const i = body.indexOf('data-faction-net');
    return i < 0 ? '' : body.slice(i);
}

test('H1 结构面：关系网块恰一处', () => {
    assert.equal(UI.split('data-faction-net').length - 1, 1, '关系网块恰一处');
});

test('H2 有边：互相提到的两家各出一条边，原句必须附上', () => {
    const st = mkFactions({ '盐帮': '与漕帮结盟', '漕帮': '依附盐帮' });
    const seg = netSeg(run({ _dossierState: st }, WIN, '').body);
    assert.ok(seg.indexOf('data-faction-net="2:2"') >= 0, '2 家 / 2 条边');
    assert.ok(seg.indexOf('与漕帮结盟') >= 0, '原句必须落 DOM（不转述）');
    assert.ok(seg.indexOf('依附盐帮') >= 0, '原句必须落 DOM（不转述）');
});

test('H3 不自连：只提到自己不算边', () => {
    const st = mkFactions({ '盐帮': '盐帮内部清洗', '漕帮': '' });
    const seg = netSeg(run({ _dossierState: st }, WIN, '').body);
    assert.ok(seg.indexOf('data-faction-net="2:0"') >= 0, '自指不得算边');
});

test('H4 无边：说「没有可画的边」，不是「没有势力」', () => {
    const st = mkFactions({ '盐帮': '', '漕帮': '' });
    const seg = netSeg(run({ _dossierState: st }, WIN, '').body);
    assert.ok(seg.indexOf('data-faction-net="2:0"') >= 0, '2 家 / 0 条边');
    assert.ok(seg.indexOf('没有可画的边') >= 0, '必须区分「没有边」与「没有势力」');
    assert.ok(seg.indexOf('不是「没有势力」') >= 0, '必须写明这层区分');
});

test('H5 孤立势力单列：说「这一列还空着」，不说「没有关系」', () => {
    const st = mkFactions({ '盐帮': '与漕帮结盟', '漕帮': '依附盐帮', '独行会': '' });
    const seg = netSeg(run({ _dossierState: st }, WIN, '').body);
    assert.ok(seg.indexOf('没有任何连线被写到的势力：独行会') >= 0, '孤立势力必须点名');
    assert.ok(seg.indexOf('不是「没有关系」') >= 0, '必须写明这层区分');
});

test('H6 不判敌友：只陈列原句，不替你定性', () => {
    const st = mkFactions({ '盐帮': '与漕帮结盟', '漕帮': '依附盐帮' });
    const seg = netSeg(run({ _dossierState: st }, WIN, '').body);
    assert.ok(seg.indexOf('不判敌友') >= 0, '必须声明不判正负');
});

test('H7 负控制：去掉自指守卫，H3 必须真翻红', () => {
    const broken = DOS_CODE.replace('if (to9 === id9) continue;', 'if (false) continue;');
    assert.notEqual(broken, DOS_CODE, '破坏没打中（锚点变了）');
    const st = mkFactions({ '盐帮': '盐帮内部清洗', '漕帮': '' });
    const seg = netSeg(makeRunner(broken)({ _dossierState: st }, WIN, '').body);
    assert.ok(seg.indexOf('data-faction-net="2:0"') < 0, '拆掉自指守卫后仍是 0 边 -> H3 判据没在守');
});

test('H8 只读：关系网不改动 state', () => {
    const st = mkFactions({ '盐帮': '与漕帮结盟', '漕帮': '依附盐帮' });
    const snap = JSON.stringify(st);
    run({ _dossierState: st }, WIN, '');
    assert.equal(JSON.stringify(st), snap, '关系网不得回写 state');
});

/* ──────────────────────────────────────────────────────────
 * P1-10 物品流转（[P1-10] 块）
 * ────────────────────────────────────────────────────────── */
function mkItems(map) {
    const it = {};
    const keys = Object.keys(map);
    for (let i = 0; i < keys.length; i++) {
        it[keys[i]] = { id: keys[i], fields: { name: keys[i], holder: map[keys[i]].holder || '', history: map[keys[i]].history || '', state: map[keys[i]].state || '' } };
    }
    return { rows: { character: {}, location: {}, faction: {}, item: it, event: {}, chronicle: {} }, history: [] };
}
function flowSeg(body) {
    const i = body.indexOf('data-item-flow');
    return i < 0 ? '' : body.slice(i);
}

test('I1 结构面：流转块恰一处', () => {
    assert.equal(UI.split('data-item-flow=').length - 1, 1, '流转块恰一处');
});

test('I2 持有者与旧事都落 DOM', () => {
    const st = mkItems({ '青锋剑': { holder: '阿绣', history: '原为镖师所有，后赠阿绣', state: '完好' } });
    const seg = flowSeg(run({ _dossierState: st }, WIN, '').body);
    assert.ok(seg.indexOf('data-item-flow="1:1"') >= 0, '1 件 / 有持有者 1 件');
    assert.ok(seg.indexOf('当前在 ') >= 0 && seg.indexOf('阿绣') >= 0, '缺当前持有者');
    assert.ok(seg.indexOf('原为镖师所有，后赠阿绣') >= 0, '缺流转旧事原文');
    assert.ok(seg.indexOf('状态：完好') >= 0, '缺状态');
});

test('I3 不编时序：不出现箭头拼接（旧事原样一句给出）', () => {
    const st = mkItems({ '青锋剑': { holder: '阿绣', history: '镖师所有；转赠阿绣' } });
    const seg = flowSeg(run({ _dossierState: st }, WIN, '').body);
    assert.ok(seg.indexOf('硬拆就是编造时序') >= 0, '必须声明不拆时序');
    assert.ok(seg.indexOf('镖师所有；转赠阿绣') >= 0, '旧事必须整句保留');
});

test('I4 没持有者：说「不是没人拿，是没写」', () => {
    const st = mkItems({ '青锋剑': { holder: '', history: '' } });
    const seg = flowSeg(run({ _dossierState: st }, WIN, '').body);
    assert.ok(seg.indexOf('data-item-flow="1:0"') >= 0, '1 件 / 有持有者 0 件');
    assert.ok(seg.indexOf('当前持有：没写') >= 0, '缺「没写」标注');
    assert.ok(seg.indexOf('不是「没人拿」') >= 0, '必须写明这层区分');
});

test('I5 没旧事：说「还没有写过流转旧事」', () => {
    const st = mkItems({ '青锋剑': { holder: '阿绣', history: '' } });
    const seg = flowSeg(run({ _dossierState: st }, WIN, '').body);
    assert.ok(seg.indexOf('还没有写过流转旧事') >= 0, '缺空旧事文案');
});

test('I6 没物品：不渲染流转块（由「还没有：物品」兜底）', () => {
    assert.ok(run({ _dossierState: mkStateQ() }, WIN, '').body.indexOf('data-item-flow=') < 0, '无物品不得渲染流转块');
});

test('I7 负控制：把持有者判空改成恒真，I4 必须真翻红', () => {
    const broken = DOS_CODE.replace('if (holder10) held10 += 1; else noHolder10.push(String(ids10[i13]));', 'held10 += 1;');
    assert.notEqual(broken, DOS_CODE, '破坏没打中（锚点变了）');
    const st = mkItems({ '青锋剑': { holder: '', history: '' } });
    const seg = flowSeg(makeRunner(broken)({ _dossierState: st }, WIN, '').body);
    assert.ok(seg.indexOf('data-item-flow="1:0"') < 0, '拆掉持有者判空后仍是 1:0 -> I4 判据没在守');
});

test('I8 只读：流转块不改动 state', () => {
    const st = mkItems({ '青锋剑': { holder: '阿绣', history: 'x' } });
    const snap = JSON.stringify(st);
    run({ _dossierState: st }, WIN, '');
    assert.equal(JSON.stringify(st), snap, '流转块不得回写 state');
});

/* ──────────────────────────────────────────────────────────
 * P1-11 编年史视图（[P1-11] 块）
 * ────────────────────────────────────────────────────────── */
function mkChronicle(arr) {
    const ch = {};
    for (let i = 0; i < arr.length; i++) {
        ch[arr[i].period || ('段' + i)] = {
            id: arr[i].period || ('段' + i),
            fields: { period: arr[i].period || '', summary: arr[i].summary || '', turning: arr[i].turning || '', open_threads: arr[i].threads || '', cast: arr[i].cast || '' },
            firstFloor: arr[i].floor
        };
    }
    return { rows: { character: {}, location: {}, faction: {}, item: {}, event: {}, chronicle: ch }, history: [] };
}
function chrSeg(body) {
    const i = body.indexOf('data-chronicle=');
    return i < 0 ? '' : body.slice(i);
}

test('J1 结构面：编年史块恰一处', () => {
    assert.equal(UI.split('data-chronicle=').length - 1, 1, '编年史块恰一处');
});

test('J2 楼层是唯一排序轴：乱序输入按楼层升序', () => {
    const st = mkChronicle([
        { period: '第三日', floor: 30, summary: '丙段' },
        { period: '第一日', floor: 5, summary: '甲段' },
        { period: '第二日', floor: 12, summary: '乙段' }
    ]);
    const seg = chrSeg(run({ _dossierState: st }, WIN, '').body);
    assert.ok(seg.indexOf('data-chronicle="3:0"') >= 0, '3 段 / 缺时段 0');
    assert.ok(seg.indexOf('甲段') < seg.indexOf('乙段'), '第 5 楼必须在第 12 楼前');
    assert.ok(seg.indexOf('乙段') < seg.indexOf('丙段'), '第 12 楼必须在第 30 楼前');
});

test('J3 时段原样照抄并声明不排序', () => {
    const st = mkChronicle([{ period: '庆历四年秋', floor: 7, summary: '某事' }]);
    const seg = chrSeg(run({ _dossierState: st }, WIN, '').body);
    assert.ok(seg.indexOf('庆历四年秋') >= 0, '时段串必须原样');
    assert.ok(seg.indexOf('没有可比较的序') >= 0, '必须声明不排序的理由');
});

test('J4 缺时段：标「（没写时段）」并计数', () => {
    const st = mkChronicle([{ period: '', floor: 3, summary: '某事' }]);
    const seg = chrSeg(run({ _dossierState: st }, WIN, '').body);
    assert.ok(seg.indexOf('data-chronicle="1:1"') >= 0, '1 段 / 缺时段 1');
    assert.ok(seg.indexOf('（没写时段）') >= 0, '缺时段必须标注');
    assert.ok(seg.indexOf('不是「没有时间」') >= 0, '必须写明这层区分');
});

test('J5 只有时段没总述：说「不是没发生事」', () => {
    const st = mkChronicle([{ period: '第一日', floor: 2 }]);
    const seg = chrSeg(run({ _dossierState: st }, WIN, '').body);
    assert.ok(seg.indexOf('还没有总述') >= 0, '缺空段文案');
    assert.ok(seg.indexOf('不是「没发生事」') >= 0, '必须写明这层区分');
});

test('J6 没编年：不渲染块（由「还没有：编年」兜底）', () => {
    assert.ok(run({ _dossierState: mkStateQ() }, WIN, '').body.indexOf('data-chronicle=') < 0, '无编年不得渲染块');
});

test('J7 负控制：把排序改成不排，J2 必须真翻红', () => {
    const broken = DOS_CODE.replace('list11.sort((x11, y11) => x11.floor - y11.floor);', '');
    assert.notEqual(broken, DOS_CODE, '破坏没打中（锚点变了）');
    const st = mkChronicle([
        { period: '第三日', floor: 30, summary: '丙段' },
        { period: '第一日', floor: 5, summary: '甲段' }
    ]);
    const seg = chrSeg(makeRunner(broken)({ _dossierState: st }, WIN, '').body);
    assert.ok(seg.indexOf('丙段') < seg.indexOf('甲段'), '拆掉排序后仍升序 -> J2 判据没在守');
});

test('J8 只读：编年史不改动 state', () => {
    const st = mkChronicle([{ period: '第一日', floor: 2, summary: '某事' }]);
    const snap = JSON.stringify(st);
    run({ _dossierState: st }, WIN, '');
    assert.equal(JSON.stringify(st), snap, '编年史不得回写 state');
});

/* ──────────────────────────────────────────────────────────
 * P1-12 本页省略台账（[P1-12] 块）
 * ────────────────────────────────────────────────────────── */
function omSeg(body) {
    const i = body.indexOf('data-dossier-omission');
    return i < 0 ? '' : body.slice(i);
}

test('K1 结构面：省略台账声明与汇总块各恰一处', () => {
    assert.equal(UI.split('const OMIT12 = {};').length - 1, 1, '台账对象恰一处');
    assert.equal(UI.split('data-dossier-omission').length - 1, 1, '汇总块恰一处');
    assert.equal(UI.split('OMIT12.history = ').length - 1, 1, '变更史记账恰一处');
    assert.equal(UI.split('OMIT12.hits = ').length - 1, 1, '命中记账恰一处');
    assert.equal(UI.split('OMIT12.gaps = ').length - 1, 1, '缺口记账恰一处');
});

test('K2 没有省略：说「本页没有省略」', () => {
    const seg = omSeg(run({ _dossierState: mkStateQ() }, WIN, '').body);
    assert.ok(seg.indexOf('data-dossier-omission="0"') >= 0, '省略数应为 0');
    assert.ok(seg.indexOf('本页没有省略') >= 0, '必须明说没有省略');
});

test('K3 命中截断记账：45 处命中只显示 40，台账报 5', () => {
    const st = { rows: { character: {}, location: {}, faction: {}, item: {}, event: {}, chronicle: {} }, history: [] };
    const ch = {};
    for (let i = 0; i < 45; i++) {
        ch['人' + i] = { id: '人' + i, fields: { name: '人' + i, note: '暗号' } };
    }
    st.rows.character = ch;
    const seg = omSeg(run({ _dossierState: st }, WIN, '暗号').body);
    assert.ok(seg.indexOf('检索命中：5') >= 0, '台账必须报 5 处命中未显示');
    assert.ok(seg.indexOf('不是数据缺失') >= 0, '必须区分「上限省略」与「数据缺失」');
});

test('K4 缺口截断记账：60 处缺口只列 40，台账报 20', () => {
    const rows = {};
    for (let i = 0; i < 30; i++) rows['角色' + i] = { id: '角色' + i, fields: {} };
    const st = { rows: { character: rows, location: {}, faction: {}, item: {}, event: {}, chronicle: {} }, history: [] };
    const seg = omSeg(run({ _dossierState: st }, WIN_RANK, '').body);
    assert.ok(seg.indexOf('缺口：20') >= 0, '台账必须报 20 处缺口未显示');
});

test('K5 变更史截断记账：25 条只列 20，台账报 5', () => {
    const h = [];
    for (let i = 1; i <= 25; i++) h.push({ kind: 'event', id: 'E' + i, key: 'k', from: 'a', to: 'b', floor: i, op: 'set' });
    const seg = omSeg(run(histEng(h), WIN, '').body);
    assert.ok(seg.indexOf('变更史：5') >= 0, '台账必须报 5 条变更史未显示');
});

test('K6 多路同时省略：三条都列出来，不合并成一个数', () => {
    const ch = {};
    for (let i = 0; i < 45; i++) ch['人' + i] = { id: '人' + i, fields: { name: '人' + i, note: '暗号' } };
    const h = [];
    for (let i = 1; i <= 25; i++) h.push({ kind: 'event', id: 'E' + i, key: 'k', from: 'a', to: 'b', floor: i, op: 'set' });
    const st = { rows: { character: ch, location: {}, faction: {}, item: {}, event: {}, chronicle: {} }, history: h };
    const seg = omSeg(run({ _dossierState: st }, WIN, '暗号').body);
    assert.ok(seg.indexOf('data-dossier-omission="3"') >= 0, '三路省略：变更史 + 命中 + 缺口（SCHEMA 的 character 有两列空）');
    assert.ok(seg.indexOf('变更史：5') >= 0, '变更史一条');
    assert.ok(seg.indexOf('检索命中：5') >= 0, '命中一条');
});

test('K7 负控制：把「没有省略」分支删掉，K2 必须真翻红', () => {
    const broken = DOS_CODE.replace('if (!keys12.length) {', 'if (false) {');
    assert.notEqual(broken, DOS_CODE, '破坏没打中（锚点变了）');
    const seg = omSeg(makeRunner(broken)({ _dossierState: mkStateQ() }, WIN, '').body);
    assert.ok(seg.indexOf('本页没有省略') < 0, '删掉无省略分支后仍显示 -> K2 判据没在守');
});

test('K8 只读：台账不改动 state', () => {
    const st = mkStateQ();
    const snap = JSON.stringify(st);
    run({ _dossierState: st }, WIN, '');
    assert.equal(JSON.stringify(st), snap, '台账不得回写 state');
});

/* ──────────────────────────────────────────────────────────
 * P1-13 注入回执（[P1-13] 块）
 * ────────────────────────────────────────────────────────── */
function withInject(state, read) {
    return { _dossierState: state, _dossierInjectRead: read };
}
function injSeg(body) {
    const i = body.indexOf('data-dossier-inject');
    return i < 0 ? '' : body.slice(i);
}

test('L1 结构面：回执块恰一处，深链选择器恰一处', () => {
    assert.equal(UI.split('data-dossier-inject=').length - 1, 1, '回执块恰一处');
    assert.equal(UI.split("ov.querySelectorAll('[data-dossier-jump]')").length - 1, 1, '深链绑定恰一处');
    assert.equal(UI.split('[data-dossier-kind="').length - 1, 1, '深链目标选择器恰一处');
});

test('L2 有回执：楼层 / 字数 / 预算 / 收录 / 裁掉 都落 DOM', () => {
    const seg = injSeg(run(withInject(mkStateQ(), {
        floor: 42, chars: 640, budget: 800, included: 3, dropped: 1,
        byKind: { character: 2, item: 1 }, droppedByKind: { event: 1 }, focus: ['阿绣']
    }), WIN, '').body);
    assert.ok(seg.indexOf('data-dossier-inject="1"') >= 0, '机读态应为 1');
    assert.ok(seg.indexOf('楼层 42') >= 0, '缺楼层');
    assert.ok(seg.indexOf('640/800 字') >= 0, '缺字数/预算');
    assert.ok(seg.indexOf('收录 3 条') >= 0, '缺收录条数');
    assert.ok(seg.indexOf('因预算裁掉 1 条') >= 0, '缺裁掉条数');
    assert.ok(seg.indexOf('本轮焦点（排序优先）：阿绣') >= 0, '缺焦点');
});

test('L3 无回执：说「还没注入过」，不是「没有档案」', () => {
    const seg = injSeg(run(withInject(mkStateQ(), null), WIN, '').body);
    assert.ok(seg.indexOf('data-dossier-inject="0"') >= 0, '机读态应为 0');
    assert.ok(seg.indexOf('还没有注入过档案块') >= 0, '缺未注入交代');
    assert.ok(seg.indexOf('这**不是**「没有档案」') >= 0, '必须写明这层区分');
});

test('L4 深链键按 byKind 生成，且只对非空类出键', () => {
    const seg = injSeg(run(withInject(mkStateQ(), {
        floor: 1, chars: 100, budget: 800, included: 2, dropped: 0,
        byKind: { character: 2 }, droppedByKind: {}, focus: []
    }), WIN, '').body);
    assert.ok(seg.indexOf('data-dossier-jump="character"') >= 0, '有内容的类必须给深链键');
    assert.ok(seg.indexOf('data-dossier-jump="item"') < 0, '没内容的类不得给空键');
});

test('L5 没裁掉：明说「收录的是全量」', () => {
    const seg = injSeg(run(withInject(mkStateQ(), {
        floor: 1, chars: 100, budget: 800, included: 2, dropped: 0, byKind: { character: 2 }, droppedByKind: {}, focus: []
    }), WIN, '').body);
    assert.ok(seg.indexOf('没有因为预算裁掉条目') >= 0, '必须明说没裁');
});

test('L6 不越界承诺：明说「不说明它有没有读懂」', () => {
    const seg = injSeg(run(withInject(mkStateQ(), {
        floor: 1, chars: 100, budget: 800, included: 1, dropped: 0, byKind: { character: 1 }, droppedByKind: {}, focus: []
    }), WIN, '').body);
    assert.ok(seg.indexOf('不说明「它有没有读懂」') >= 0, '必须声明判不了理解力');
});

test('L7 负控制：把回执分支关掉，L2 必须真翻红', () => {
    const broken = DOS_CODE.replace('if (!ir13) {', 'if (true) {');
    assert.notEqual(broken, DOS_CODE, '破坏没打中（锚点变了）');
    const seg = injSeg(makeRunner(broken)(withInject(mkStateQ(), {
        floor: 42, chars: 640, budget: 800, included: 3, dropped: 1, byKind: { character: 2 }, droppedByKind: {}, focus: []
    }), WIN, '').body);
    assert.ok(seg.indexOf('楼层 42') < 0, '关掉回执分支后仍显示回执 -> L2 判据没在守');
});

test('L8 深链键必须落在 D_KINDS 内（不吐 schema 之外的键）', () => {
    const seg = injSeg(run(withInject(mkStateQ(), {
        floor: 1, chars: 10, budget: 800, included: 1, dropped: 0,
        byKind: { character: 1, bogus: 9 }, droppedByKind: {}, focus: []
    }), WIN, '').body);
    assert.ok(seg.indexOf('data-dossier-jump="character"') >= 0, '已知类要有键');
    assert.ok(seg.indexOf('data-dossier-jump="bogus"') < 0, '未知类不得造键');
});

test('L9 只读：回执不改动 state 与回执对象', () => {
    const st = mkStateQ();
    const read = { floor: 1, chars: 10, budget: 800, included: 1, dropped: 0, byKind: { character: 1 }, droppedByKind: {}, focus: ['阿绣'] };
    const snapS = JSON.stringify(st);
    const snapR = JSON.stringify(read);
    run({ _dossierState: st, _dossierInjectRead: read }, WIN, '');
    assert.equal(JSON.stringify(st), snapS, '回执不得回写 state');
    assert.equal(JSON.stringify(read), snapR, '回执不得被改写');
});
