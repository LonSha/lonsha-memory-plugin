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
const UI = fs.readFileSync(path.join(ROOT, 'settings-ui.js'), 'utf8');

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
const DOS_CODE = sliceOnce(UI, '/* [P1-1', DOS_END, 'dossier 分支');

function makeRunner(dosCode) {
    const body = [
        'return (function (eng, window) {',
        'let title = "", body = ""; const viewType = "dossier";',
        FACE_CODE,
        dosCode,
        'return { title: title, body: body, faceState: faceState };',
        '})(eng, window);'
    ].join('\n');
    // eslint-disable-next-line no-new-func
    const f = new Function('eng', 'window', 'esc', 'escAttr', 'reportUiError', body);
    return (eng, win) => f(eng, win, esc, escAttr, () => {});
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
function run(eng, win) {
    return makeRunner(DOS_CODE)(eng, win || WIN);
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
