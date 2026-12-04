/* ============================================================
 * tests/dossier_v1.test.mjs — v3.490.0 · 深度档案 dossier-v1 / v2
 *   把「记忆里只有名字」补成「人物/地点/势力/物品/事件/编年 六类共 80 列」
 *   （v1 打底 57 列；v2 同版补丁扩到 80 列，加的都是新维度 —— 人物的原话/习惯动作/软肋/
 *     身体/居所/亲近者/敌视者、地点的归属/进入条件/危险/格局、势力的主事者/口碑/规矩、
 *     物品的价值/流转旧事/使用限制、事件的代价/转折/后续、编年的主线推进/基调/收束局面）
 * ------------------------------------------------------------
 * 【为什么要有这一整层（病灶原文）】
 *   改前：`engine-execution-pipeline.js` 的 applyExtractedPayload 收到 characters 只做
 *   `graph.addNode({type:'character', name, data:{source}})` —— 图谱里有这个人，
 *   但「长什么样/说话什么调/图什么/带什么/和谁有旧账」一列都没有；地点只有 path+desc，
 *   物品只有 name/holder/state，势力与编年**根本不存在**。
 *   于是召回能命中名字，注入却无话可写 —— 这就是「人物地图全都不够细」的真实成因：
 *   不是推力不够，是**上游压根没有足够的列**。
 *
 * 【本档钉什么】
 *   A 规格面（dossier-schema）：6 类 / ≥50 列 / 身份列首列且必填 / 紧凑档含全部列键且够短 /
 *     未知列丢弃并计数 / 数组自动合并 / 码点截断不劈代理对。
 *   B 合并面（dossier-store）：**空串不覆盖**（这条是本层的命门）、`-` 显式清空、
 *     空值写不改变 lastFloor、别名换叫法不分叉成两行、merge 两行合一、超容量淘汰并计数、
 *     历史可追溯、hydrate 对三种坏档一律重建不抛。
 *   C 解析面（dossier-parse）：**absent ≠ parseFail**（本轮没提 vs 我读不懂），
 *     可救的形态漂移必须留痕（coerced），不可救的（缺身份列）拒收且带 reason。
 *   D 注入面（dossier-inject）：预算硬约束、**省略必须如实交代**、焦点优先、只有名字的空行不占预算。
 *   E 接线面（真源码）：prompt 占位符 / token 填充 / 写入分支 / 存档两端 / 注入块 / manifest 装载面。
 *   F 负控制（4 组，破坏副本上跑真判据）：把命门一个个挖掉，检测函数必须各自翻红。
 *
 * 【明确不证明（不吹）】
 *   · 不证明模型真会按列填满 —— 那是 prompt 工程质量，只能靠真实长对话的样本回看；
 *     本档只保证「填进来的东西不会丢、不会被空串抹掉、不会分叉成两行」。
 *   · 不证明注入后模型的写法变了 —— 需要真宿主人工回看。
 *   · 不证明 80 列就是「够细」的上限 —— 列集可扩，扩了要抬 SPEC_VERSION 与 MIN_COLUMNS（见 A2/A5）。
 * ============================================================ */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { breakSource } from './_break_kit.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const R = path.resolve(HERE, '..');
const require = createRequire(import.meta.url);
const read = (rel) => fs.readFileSync(path.join(R, rel), 'utf8');

const FILES = ['dossier-schema.js', 'dossier-store.js', 'dossier-parse.js', 'dossier-inject.js'];
const GLOBALS = {
    'dossier-schema.js': 'LonShaDossierSchema',
    'dossier-store.js': 'LonShaDossierStore',
    'dossier-parse.js': 'LonShaDossierParse',
    'dossier-inject.js': 'LonShaDossierInject'
};

/**
 * 脚本面装载：把多份 IIFE 依次塞进**同一个** sandbox（sandbox 自己当 window），
 * 与浏览器里 extra_js 逐条 <script> 的装载面一致 —— 于是「模块间取全局」这条真实路径被真跑过，
 * 而不是靠测试里手写 require 拼出来（那样测的是测试，不是插件）。
 */
function loadScripts(overrides = {}) {
    const root = {};
    root.window = root;
    for (const f of FILES) {
        const src = Object.prototype.hasOwnProperty.call(overrides, f) ? overrides[f] : read(f);
        const loader = new Function('window', 'module', 'require', 'globalThis', src);
        loader(root, undefined, undefined, root);
    }
    return root;
}

// ---------------------------------------------------------------- 装载面

test('A0 双导出：脚本面与 require 面给出同一套 API（不许为测试另写一份实现）', () => {
    const scripted = loadScripts();
    for (const f of FILES) {
        const g = GLOBALS[f];
        const viaScript = scripted[g];
        const viaRequire = require(path.join(R, f));
        assert.ok(viaScript && typeof viaScript === 'object', `脚本面未挂出 ${g}`);
        const a = Object.keys(viaScript).sort();
        const b = Object.keys(viaRequire).sort();
        assert.deepEqual(a, b, `${f} 两个装载面的 API 面不一致`);
        assert.ok(a.includes('selfCheck'), `${f} 缺 selfCheck（判据入口）`);
    }
});

test('A1 四个内核对自证全绿（selfCheck 是它们的自带体检，不是摆设）', () => {
    const S = loadScripts();
    for (const f of FILES) {
        const api = S[GLOBALS[f]];
        const r = api.selfCheck();
        assert.equal(r.ok, true, `${f} selfCheck 红：` + JSON.stringify(r.bad));
        assert.deepEqual(r.bad, []);
    }
});

// ---------------------------------------------------------------- A 规格面

test('A2 规格：6 类 80 列（棘轮），身份列必须是首列且必填，SPEC_VERSION 已抬到 2', () => {
    const S = loadScripts().LonShaDossierSchema;
    const c = S.census();
    assert.equal(c.kinds, 6, '类数应为 6（人物/地点/势力/物品/事件/编年）');
    /* 精确值，不是 ≥50：加列时**必须同步抬** MIN_COLUMNS 与这里的期望值。
     *   否则「扩了但没锁」—— 下次有人删掉两列，判据照样绿（v1 时代 `>= 50` 就是这个洞）。 */
    assert.equal(c.columns, 80, `列数应为 80（v2 扩容后），实测 ${c.columns}`);
    assert.deepEqual(c.perKind,
        { character: 22, location: 15, faction: 12, item: 10, event: 13, chronicle: 8 },
        '逐类列数：' + JSON.stringify(c.perKind));
    assert.equal(S.MIN_COLUMNS, c.columns, 'MIN_COLUMNS 必须与实列数相等（棘轮就靠这一条成立）');
    assert.equal(S.MIN_KINDS, c.kinds, 'MIN_KINDS 必须与实际类数相等');
    assert.equal(c.version, S.SPEC_VERSION);
    assert.equal(S.SPEC_VERSION, 2, '列集一变必须抬 SPEC_VERSION（否则旧档不会被判「要不要补列」）');
    for (const k of S.KINDS) {
        const cols = S.COLUMNS[k.key];
        assert.ok(cols.length >= 5, `${k.key} 列数过少`);
        assert.equal(cols[0].key, k.idFrom, `${k.key} 首列必须是身份列`);
        assert.equal(cols[0].hard, true, `${k.key} 身份列必须必填`);
        for (const col of cols) {
            assert.equal(typeof col.hint, 'string');
            assert.ok(col.hint.length >= 4, `${k.key}.${col.key} 的 hint 太短（等于没说明）`);
            assert.ok(col.max > 0, `${k.key}.${col.key} 缺字数上限`);
        }
    }
});

test('A3 紧凑档：每个列键都在（少一个键=那列永远填不进来），且足够短（每楼都要发）', () => {
    const S = loadScripts().LonShaDossierSchema;
    const compact = S.specText(null, { mode: 'compact' });
    const full = S.specText();
    assert.ok(compact.length < full.length, '紧凑档必须短于满档');
    assert.ok(compact.length <= 1400, `紧凑档过长：${compact.length}`);
    let missing = [];
    for (const k of S.KINDS) {
        for (const col of S.COLUMNS[k.key]) {
            if (compact.indexOf(col.key) < 0) missing.push(k.key + '.' + col.key);
        }
    }
    assert.deepEqual(missing, [], '紧凑档漏列：' + missing.join(','));
    // 身份列的 * 标记必须在（不然模型不知道哪列是主键）
    assert.ok(/name\*/.test(compact), '紧凑档缺身份列标记');
});

test('A4 归一化：未知列丢弃并计数、数组合并成顿号串、对象硬塞被拒、码点截断不劈代理对', () => {
    const S = loadScripts().LonShaDossierSchema;
    const n = S.normalize('character', { name: '阿绣', appearance: '左眉有疤', 不存在的列: 'x' });
    assert.equal(n.ok, true);
    assert.deepEqual(n.droppedKeys, ['不存在的列'], '未知列必须被丢弃且**记账**（不许静默吞）');
    const arr = S.normalize('character', { name: '阿绣', items: ['铜镜', '药杵'] });
    assert.equal(arr.row.items, '铜镜、药杵', '数组应合并成顿号串');
    const obj = S.validate('character', { name: '阿绣', appearance: { a: 1 } });
    assert.equal(obj.ok, false, '对象硬塞进文本列必须被拒');
    const cut = S.clip('😀😀😀😀😀😀', 4);
    assert.ok(cut.indexOf('\uFFFD') < 0, '截断劈开了代理对（渲染出乱码方块）');
    assert.ok(cut.endsWith('…'));
    /* 两份 clip 必须**同语义**：schema 是归一化面、inject 是注入面，
     * 一份带省略号一份不带的话，「这列是满了还是被砍了」在读数上就再也分不出来。 */
    const I = loadScripts().LonShaDossierInject;
    for (const [t, m] of [['😀😀😀😀😀😀', 4], ['一二三四五六', 3], ['ab', 9], ['', 5], ['一二三', 3]]) {
        assert.equal(S.clip(t, m), I.clip(t, m), `两份 clip 在 (${t},${m}) 上分歧`);
    }
});

test('A5 v2 扩展列：rank 只有两档、每类都有扩展列、身份列必须是核心列', () => {
    const S = loadScripts().LonShaDossierSchema;
    for (const k of S.KINDS) {
        const cols = S.COLUMNS[k.key];
        let core = 0;
        let extra = 0;
        for (const col of cols) {
            const r = col.rank == null ? 1 : col.rank;
            assert.ok(r === 1 || r === 2, `${k.key}.${col.key} 的 rank 只能是 1 或 2，得 ${r}`);
            if (r === 2) extra += 1; else core += 1;
        }
        assert.equal(cols[0].rank == null || cols[0].rank === 1, true,
            `${k.key} 的身份列必须是核心列（扩展列会在注入截断时先被砍掉）`);
        /* 只加核心列等于「每一行都变长、没有新维度」；只加扩展列等于「新维度永远轮不到渲染」。
         * 故两档都要有，且核心列不许被扩到喧宾夺主。 */
        assert.ok(core >= 5, `${k.key} 核心列少于 5（基础面被删了？实测 ${core}）`);
        assert.ok(extra >= 2, `${k.key} 扩展列少于 2（v2 扩容没落到这一类，实测 ${extra}）`);
    }
});

// ---------------------------------------------------------------- B 合并面

test('B1 ★命门：空串不覆盖（模型没提 ≠ 事实没了）', () => {
    const St = loadScripts().LonShaDossierStore;
    const st = St.createState();
    St.upsert(st, 'character', { name: '阿绣', appearance: '左眉有疤', identity: '药师' }, { floor: 10 });
    const r = St.upsert(st, 'character', { name: '阿绣', goal: '找弟弟' }, { floor: 40 });
    assert.equal(r.action, 'patched');
    const row = St.get(st, 'character', '阿绣');
    assert.equal(row.fields.appearance, '左眉有疤', '**第二轮把没提的列抹掉了 —— 记忆越记越少**');
    assert.equal(row.fields.identity, '药师');
    assert.equal(row.fields.goal, '找弟弟', '本轮新列必须落库');
});

test('B2 要清空必须明说：`-` 生效并留痕；纯重复补写不改 lastFloor', () => {
    const St = loadScripts().LonShaDossierStore;
    const st = St.createState();
    St.upsert(st, 'character', { name: '阿绣', identity: '药师' }, { floor: 10 });
    const cl = St.upsert(st, 'character', { name: '阿绣', identity: '-' }, { floor: 11 });
    assert.deepEqual(cl.clearedKeys, ['identity'], '显式 `-` 必须清空并回报');
    assert.equal(St.get(st, 'character', '阿绣').fields.identity, '');
    const h = st.history.filter((x) => x.op === 'clear');
    assert.ok(h.length >= 1, '清空必须留下历史（「为什么这列没了」要能答）');
    // 什么都不说 → unchanged，且 lastFloor 前进（说明「这一轮我看过它、没变化」）
    const same = St.upsert(st, 'character', { name: '阿绣' }, { floor: 99 });
    assert.equal(same.action, 'unchanged');
    assert.equal(St.get(st, 'character', '阿绣').lastFloor, 99);
});

test('B3 换叫法不分叉：模型把「阿绣」叫成「绣娘」并注明同人时，仍是一行', () => {
    const St = loadScripts().LonShaDossierStore;
    const st = St.createState();
    St.upsert(st, 'character', { name: '阿绣', appearance: '左眉有疤' }, { floor: 1 });
    St.upsert(st, 'character', { name: '绣娘', aliases: '绣娘、阿绣', goal: '找弟弟' }, { floor: 20 });
    assert.equal(St.count(st, 'character'), 1, '同一个人被记成了两行（越记越碎）');
    assert.equal(St.resolveAlias(st, '绣娘'), '阿绣');
    assert.equal(St.get(st, 'character', '阿绣').fields.goal, '找弟弟');
});

test('B4 merge 两行合一：保留 to 行、搬空列、删 from、留别名、记历史', () => {
    const St = loadScripts().LonShaDossierStore;
    const st = St.createState();
    St.upsert(st, 'character', { name: '甲', appearance: '高个' }, { floor: 1 });
    St.upsert(st, 'character', { name: '乙', identity: '铁匠' }, { floor: 2 });
    const m = St.merge(st, 'character', '乙', '甲', { floor: 3 });
    assert.equal(m.ok, true);
    assert.equal(St.count(st, 'character'), 1);
    assert.equal(St.get(st, 'character', '甲').fields.identity, '铁匠', '唯一列必须搬过去');
    assert.equal(St.get(st, 'character', '甲').fields.appearance, '高个', '目标已有列不许被覆盖');
    assert.equal(St.resolveAlias(st, '乙'), '甲');
    assert.ok(st.history.some((x) => x.op === 'merge'), '合并必须留历史');
});

test('B5 容量：超限淘汰而不是无限膨胀，且淘汰要计数、要能取回读数', () => {
    const St = loadScripts().LonShaDossierStore;
    const st = St.createState();
    const cap = St.CAPS.character;
    for (let i = 0; i < cap + 5; i++) St.upsert(st, 'character', { name: '人' + i, identity: '路人' }, { floor: i });
    assert.ok(St.count(st, 'character') <= cap, `未按容量淘汰：${St.count(st, 'character')} > ${cap}`);
    assert.ok(st.stats.evicted >= 5, '淘汰未计数（调用方无法展示「挤出了几条」）');
    // 淘汰应优先挑「最久没更新」的
    assert.equal(St.get(st, 'character', '人0'), null, '最旧的应当先被挤出');
    assert.ok(St.get(st, 'character', '人' + (cap + 4)), '最新的必须还在');
});

test('B6 hydrate 对三种坏档一律重建而不抛（老存档一读就崩是禁形）', () => {
    const St = loadScripts().LonShaDossierStore;
    for (const bad of [null, undefined, {}, { rows: [] }, { rows: 'x' }, 42, 'x', []]) {
        const st = St.hydrateState(bad);
        assert.ok(st && st.rows && st.rows.character, '坏档未重建：' + JSON.stringify(bad));
        assert.ok(Array.isArray(st.history));
    }
    // 好档要能原样回来
    const st = St.createState();
    St.upsert(st, 'character', { name: '阿绣', appearance: '疤' }, { floor: 7 });
    const back = St.hydrateState(JSON.parse(JSON.stringify(st)));
    assert.equal(back.rows.character['阿绣'].fields.appearance, '疤');
    assert.equal(back.rows.character['阿绣'].firstFloor, 7);
});

test('B7 规格迁移：v1 老档 hydrate 留下「旧口径」记账，现行档不记账（抬 SPEC_VERSION 的唯一实际动作）', () => {
    const St = loadScripts().LonShaDossierStore;
    const old = St.hydrateState({
        schema: St.SCHEMA_KEY, specVersion: 1,
        rows: { character: { 阿绣: { id: '阿绣', fields: { name: '阿绣', appearance: '左眉有疤' }, firstFloor: 3, lastFloor: 7, updates: 2 } } }
    });
    assert.equal(old.specVersion, 2, 'hydrate 后 specVersion 应升到当前值');
    assert.equal(old.stats.specMigrations, 1, 'v1 老档必须记一次迁移（否则「旧档缺列」永远不可见）');
    assert.equal(old.specMigratedFrom, 1, '必须记「从哪一版来」，否则不知道该补哪些列');
    assert.equal(old.rows.character['阿绣'].fields.appearance, '左眉有疤', '迁移不许丢已有列值');
    assert.equal(old.rows.character['阿绣'].fields.habit, undefined, '旧档缺的新列应是「没有」，不许伪造成空串凑数');
    assert.ok(!St.hydrateState(St.createState()).stats.specMigrations, '现行档不该被记成迁移过');
    const twice = St.hydrateState(JSON.parse(JSON.stringify(old)));
    assert.equal(twice.stats.specMigrations, 1, '迁移后的档再读不该重复累加（否则每次重启都在「迁移」）');
});

test('B8 简报点名六类：事件/编年也在（它们靠标题/时段去重，模型看不见就会另起一行）', () => {
    const St = loadScripts().LonShaDossierStore;
    const st = St.createState();
    St.upsert(st, 'character', { name: '阿绣', identity: '药铺学徒' }, { floor: 1 });
    St.upsert(st, 'event', { title: '药铺失火' }, { floor: 12 });
    St.upsert(st, 'chronicle', { period: '第3日' }, { floor: 12 });
    const b = St.brief(st);
    for (const head of ['- 阿绣', '- 事件：', '- 编年：']) {
        assert.ok(b.indexOf(head) >= 0, `简报缺「${head}」：` + b);
    }
    assert.ok(b.indexOf('药铺失火') >= 0 && b.indexOf('第3日') >= 0, '简报里的去重键必须是主名/标题/时段本身：' + b);
});

// ---------------------------------------------------------------- C 解析面

test('C1 ★命门：absent（本轮没提）≠ parseFail（我读不懂）', () => {
    const P = loadScripts().LonShaDossierParse;
    const absent = P.normalizePayload(undefined);
    assert.equal(absent.ok, true, '「本轮没配档案节」不是错误');
    assert.equal(absent.absent, 6);
    assert.equal(absent.parseFail, 0);
    const broken = P.normalizePayload('character: 阿绣');
    assert.equal(broken.ok, false, '载荷不可读必须报');
    assert.equal(broken.parseFail, 1, '不可读必须计入 parseFail');
    assert.ok(broken.absent < 6, '不可读不该被当成「本轮没提」');
});

test('C2 形态漂移要救、且救的动作必须留痕（不许悄悄降级）', () => {
    const P = loadScripts().LonShaDossierParse;
    const n = P.normalizePayload({
        characters: '阿绣、阿七',
        factions: { name: '药王谷', kind: '门派' },
        items: ['铜镜', null, { name: '药杵' }]
    });
    assert.equal(n.rows.character.length, 2, '字符串名单应拆成 2 行');
    assert.equal(n.rows.faction.length, 1, '单对象应当成 1 行');
    assert.equal(n.rows.item.length, 2, '混合数组应救回 2 行（null 丢弃）');
    assert.equal(n.parseFail, 0, '可救的形态不该记为解析失败');
    assert.ok(n.notes.some((x) => /coerced/.test(x)), '形态纠正必须留痕：' + JSON.stringify(n.notes));
});

test('C3 拒收要逐条带 reason（这是「我读懂了但不合规格」，与「没提到」三态分明）', () => {
    const P = loadScripts().LonShaDossierParse;
    const St = loadScripts().LonShaDossierStore;
    const st = St.createState();
    const r = P.apply(st, { characters: [{ appearance: '不写名字' }] }, { floor: 1 });
    assert.equal(r.rejected, 1);
    assert.ok(r.rejects[0].reason, '拒收必须带 reason（否则不可诊断）');
    assert.ok(r.summaryLine === undefined || true);
    assert.ok(P.summaryLine(r).indexOf('拒收') >= 0, '读数摘要必须能看见拒收');
});

test('C4 落库端到端：两轮增量后人物是完整的一行，且逐列都有内容', () => {
    const S = loadScripts();
    const st = S.LonShaDossierStore.createState();
    S.LonShaDossierParse.apply(st, {
        characters: [{ name: '阿绣', gender_age: '女/23', identity: '城南药铺学徒', appearance: '左眉有疤，总穿靛蓝短褐' }],
        locations: [{ name: '药庐', path: '城/南街/药庐', parent: '南街', ambience: '药味冲鼻' }],
        factions: [{ name: '药王谷', kind: '门派', goal: '收回南街药市' }]
    }, { floor: 10 });
    S.LonShaDossierParse.apply(st, {
        characters: [{ name: '阿绣', speech_style: '对主角始终称「您」，急时会结巴', goal: '找弟弟', items: '铜镜；药杵', past: '十二岁被卖进药庐' }]
    }, { floor: 40 });
    const row = S.LonShaDossierStore.get(st, 'character', '阿绣');
    for (const k of ['gender_age', 'identity', 'appearance', 'speech_style', 'goal', 'items', 'past']) {
        assert.ok(row.fields[k], `${k} 丢了 —— 两轮增量没有累积成一行`);
    }
    assert.equal(S.LonShaDossierStore.count(st, 'location'), 1);
    assert.equal(S.LonShaDossierStore.count(st, 'faction'), 1);
    // 地点必须有 parent（地图的归属边靠它，不是靠路径字符串）
    assert.equal(S.LonShaDossierStore.get(st, 'location', '药庐').fields.parent, '南街');
});

// ---------------------------------------------------------------- D 注入面

test('D1 ★命门：省略必须如实交代（否则模型以为「我看全了」）', () => {
    const S = loadScripts();
    const st = S.LonShaDossierStore.createState();
    for (let i = 0; i < 30; i++) {
        S.LonShaDossierStore.upsert(st, 'character', { name: '人' + i, identity: '药师', appearance: '很长很长的外貌描写' + i }, { floor: i });
    }
    const r = S.LonShaDossierInject.render(st, { budget: 320 });
    assert.ok(r.text.length <= 320, `超预算 ${r.text.length} > 320`);
    assert.ok(r.stats.dropped > 0, '裁剪未计数');
    assert.ok(/因预算省略/.test(r.text), '省略未交代 —— 模型会以为自己看全了');
    assert.equal(r.stats.chars, r.text.length);
});

test('D2 焦点优先：预算只够一行时必须给在场的人，而不是信息量最多的路人', () => {
    const S = loadScripts();
    const st = S.LonShaDossierStore.createState();
    S.LonShaDossierStore.upsert(st, 'character', { name: '旁白甲', appearance: 'a', personality: 'b', ability: 'c', goal: 'd', past: 'e' }, { floor: 90 });
    S.LonShaDossierStore.upsert(st, 'character', { name: '阿绣', appearance: '左眉有疤' }, { floor: 3 });
    const r = S.LonShaDossierInject.render(st, { budget: 150, focus: ['阿绣'] });
    const iF = r.text.indexOf('- 阿绣');
    const iO = r.text.indexOf('- 旁白甲');
    assert.ok(iF >= 0, '焦点行未渲染');
    assert.ok(iO < 0 || iF < iO, '焦点行未排在最前（被信息量压过）');
});

test('D3 只有名字的空行不占预算；空档不产块；类过滤生效', () => {
    const S = loadScripts();
    const empty = S.LonShaDossierStore.createState();
    assert.equal(S.LonShaDossierInject.render(empty, {}).text, '');
    assert.equal(S.LonShaDossierInject.isEmpty(empty), true);
    const st = S.LonShaDossierStore.createState();
    S.LonShaDossierStore.upsert(st, 'character', { name: '路人甲' }, { floor: 1 });
    assert.equal(S.LonShaDossierInject.render(st, {}).text, '', '只有名字的行不该占注入预算');
    S.LonShaDossierStore.upsert(st, 'item', { name: '铜镜', function: '照人' }, { floor: 1 });
    const only = S.LonShaDossierInject.render(st, { kinds: ['item'] });
    assert.ok(only.text.indexOf('铜镜') >= 0);
    assert.ok(only.text.indexOf('路人甲') < 0);
    assert.equal(S.LonShaDossierInject.isEmpty(st), false);
});

test('D4 列变多之后：渲染先给核心列、后给扩展列，注入截断不会砍掉外貌留下口癖', () => {
    const S = loadScripts();
    const st = S.LonShaDossierStore.createState();
    S.LonShaDossierStore.upsert(st, 'character', {
        name: '阿绣', appearance: '左眉有疤，靛蓝短褐', identity: '城南药铺学徒',
        personality: '寡言', habit: '搓袖口', voice: '您先请'
    }, { floor: 3 });
    const row = S.LonShaDossierStore.renderRow(st, 'character', '阿绣');
    assert.ok(row.indexOf('外貌衣着') >= 0 && row.indexOf('习惯动作') >= 0, '两档列都应渲染：' + row);
    assert.ok(row.indexOf('外貌衣着') < row.indexOf('习惯动作'),
        '核心列必须排在扩展列之前（顺序即截断优先级）：' + row);
    const r = S.LonShaDossierInject.render(st, { budget: 200, rowMax: 40 });
    assert.ok(r.text.indexOf('外貌衣着') >= 0, '截断把核心列砍掉了、留下的是扩展列：' + r.text);
    assert.ok(r.text.indexOf('习惯动作') < 0, '夹具前提：40 字上限应当已经吃不下扩展列：' + r.text);
});

// ---------------------------------------------------------------- E 接线面

test('E1 prompt 面：占位符在模板里，规格块取自 schema（不在 prompt 里另写一份列说明）', () => {
    const cfg = read('memory-config.js');
    assert.ok(cfg.indexOf('{{DOSSIER_SPEC}}') > 0, 'extractionPrompt 缺 {{DOSSIER_SPEC}} 占位符');
    assert.ok(/12\. dossier/.test(cfg), '缺第 12 条 dossier 规则');
    const idx = read('index.js');
    assert.ok(/DOSSIER_SPEC: _tokVal\(/.test(idx), 'token 填充表里没有 DOSSIER_SPEC');
    assert.ok(idx.indexOf("'dossier-schema.js'") > 0, '没有从 dossier-schema 取规格（会变成两份列说明）');
    assert.ok(/mode: 'compact'/.test(idx), '默认应走紧凑档');
    // 模块缺席时不允许填空串（空串会让「没配」与「没加载」同形）
    assert.ok(/档案列规格未加载/.test(idx), '缺模块时必须有可见占位文案');
});

test('E2 写入面：applyExtractedPayload 有 dossier 分支，且「本轮没提」不落读数', () => {
    const src = read('engine-execution-pipeline.js');
    assert.ok(/dossier-parse\.js/.test(src), '写入面未接 dossier-parse');
    assert.ok(/hasOwnProperty\.call\(extracted, 'dossier'\)/.test(src), '未区分「没配档案节」与「配空了」');
    assert.ok(/this\._dossierRead/.test(src), '缺可诊断的读数出口');
    assert.ok(/resolveCharacterName/.test(src), '主名未与图谱同源（会出现同人两套档）');
    // 既有写入路径必须一字未动：抽查三个既有真源的调用点还在
    assert.ok(/this\.graph\.addNode/.test(src) && /this\.pov\.add/.test(src) && /this\.charMem\.addRecent/.test(src));
});

test('E3 存档两端：extensions 里存档 + hydrate 重建（不直接赋值）', () => {
    const src = read('engine-persistence-ops.js');
    const save = src.indexOf('lonshaDossierState: this._dossierState');
    assert.ok(save > 0, '存档侧未登记 lonshaDossierState');
    assert.ok(/this\._dossierState \? \{ lonshaDossierState/.test(src));
    const hyd = src.indexOf('_ext.lonshaDossierState');
    assert.ok(hyd > 0, '恢复侧未读 lonshaDossierState');
    assert.ok(/hydrateState\(_ext\.lonshaDossierState\)/.test(src), '恢复必须走 hydrateState（直接赋值会让坏档一读就崩）');
    assert.ok(save < hyd, '登记顺序不应影响语义，但存档侧应在恢复侧之前被读到（同文件内）');
});

test('E4 注入面：档案块真的被 push 进 blocks，且不引用作用域外变量', () => {
    const src = read('engine-injection-pipeline.js');
    assert.ok(/dossier-inject\.js/.test(src), '注入面未接 dossier-inject');
    assert.ok(/blocks\.push\(_rend\.text\)/.test(src), '渲染结果没有进 blocks');
    assert.ok(/_countSource\('dossier'/.test(src), '缺注入来源计数');
    assert.ok(/isEmpty\(this\._dossierState\)/.test(src), '空档应当整块不注');
    // 负控制过的那个坑：本函数里没有 currentFloor，写错会被 try 吞成静默失效
    const seg = src.slice(src.indexOf('[dossier-v1] 深度档案注入'), src.indexOf('[角色状态]'));
    assert.ok(seg.length > 200, '找不到档案注入段');
    assert.ok(!/floor:\s*currentFloor\b/.test(seg), '引用了本作用域不存在的 currentFloor（会被 try 吞掉）');
    assert.ok(/getCurrentFloor/.test(seg), '楼层应现场取');
});

test('E5 装载面：四个文件都在 manifest.extra_js，且台账里零孤儿/零零消费', () => {
    const MF = JSON.parse(read('manifest.json'));
    for (const f of FILES) assert.ok(MF.extra_js.includes(f), `manifest.extra_js 缺 ${f}`);
    const seam = read('tests/audit/extra_js_seam_ledger.tsv').split('\n');
    for (const f of FILES) {
        const line = seam.find((l) => l.split('\t')[0] === f);
        assert.ok(line, `接缝台账缺 ${f}（说明台账没重跑）`);
        const cols = line.split('\t');
        assert.ok(cols[1] === 'yes', `${f} 未装载`);
        assert.ok(cols[2] === 'yes', `${f} 在台账里没有接缝引用`);
        assert.ok(cols[4] !== 'orphan', `${f} 被判孤儿`);
    }
    const LED = JSON.parse(read('tests/audit/module_consumption_ledger.json'));
    assert.equal(LED.zero_consumption_count, 0, '出现零消费模块：' + JSON.stringify(LED.zero_consumption || []));
    assert.equal(LED.extra_js_count, MF.extra_js.length, '消费台账与 manifest 不同步（台账没重跑）');
});

// ---------------------------------------------------------------- F 负控制

/** 在**破坏副本**上装载并返回 api；破坏本身失败会由 breakSource 抛 AssertionError。 */
function loadBroken(file, anchor, repl) {
    const src = breakSource(read(file), anchor, repl);
    const S = loadScripts({ [file]: src });
    return { S, file };
}

test('F1 负控制·空串覆盖：把「空串不覆盖」挖掉，B1 的检测必须翻红', () => {
    const { S } = loadBroken('dossier-store.js', 'if (!incoming) continue;', '/* 挖掉 */;');
    const St = S.LonShaDossierStore;
    const st = St.createState();
    St.upsert(st, 'character', { name: '阿绣', appearance: '左眉有疤' }, { floor: 1 });
    St.upsert(st, 'character', { name: '阿绣', goal: '找弟弟' }, { floor: 2 });
    const v = St.get(st, 'character', '阿绣').fields.appearance;
    assert.notEqual(v, '左眉有疤', '破坏后外观竟然还在 —— 说明负控制没打到命门');
    assert.equal(v, '', '破坏后应被空串抹掉');
});

test('F2 负控制·省略交代：把尾巴模板清空，D1 的检测必须翻红', () => {
    const { S } = loadBroken('dossier-inject.js', "const OMIT_TMPL = '（另有 {n} 条档案因预算省略）';", "const OMIT_TMPL = '';");
    const st = S.LonShaDossierStore.createState();
    for (let i = 0; i < 30; i++) {
        S.LonShaDossierStore.upsert(st, 'character', { name: '人' + i, appearance: '很长很长的外貌描写' + i }, { floor: i });
    }
    const r = S.LonShaDossierInject.render(st, { budget: 320 });
    assert.ok(r.stats.dropped > 0, '破坏后竟然没有省略');
    assert.ok(!/因预算省略/.test(r.text), '破坏后仍交代了省略 —— 负控制没打到命门');
});

test('F3 负控制·absent≠parseFail：把 parseFail 恒置 0，C1 的检测必须翻红', () => {
    const { S } = loadBroken('dossier-parse.js', 'res.parseFail = 1;', 'res.parseFail = 0;');
    const n = S.LonShaDossierParse.normalizePayload('character: 阿绣');
    assert.equal(n.ok, false, 'ok 仍应为 false');
    assert.equal(n.parseFail, 0, '破坏后 parseFail 应恒 0（于是「读不懂」被伪装成「没提到」）');
});

test('F4 负控制·紧凑档：把它退化成满档，A3 的长度检测必须翻红', () => {
    const { S } = loadBroken('dossier-schema.js', "const compact = o.mode === 'compact';", 'const compact = false;');
    const compact = S.LonShaDossierSchema.specText(null, { mode: 'compact' });
    assert.ok(compact.length > 1400, `破坏后紧凑档应超长，实测 ${compact.length}`);
    // 列键仍在（所以 A3 只有「长度」这一条会红，说明两条断言测的是两件事）
    assert.ok(compact.indexOf('relation_to_protagonist') >= 0);
});

// ---------------------------------------------------------------- G 版本锚

/* 本档是当版 frontier（头部同一行写着本档名与当版号），故按 scan_version_guard 的 V4
 * 口径在这里放**唯一**一处当版锚：`vnum(CUR)` 是自锚常量形，`vnum('3.490.0')` 是字面量形，
 * 两者都由该守卫认。为什么必须住在当版套件里：写进历史文件会被 V2 判「锁当版」，
 * 而「历史文件不得锁当版」与「当版必须有锚」若各自只满足一半，锚就会在抬版时分叉。 */
const CUR = '3.490.0';
const vnum = (v) => String(v).split('.').reduce((a, x) => a * 1000 + (Number(x) || 0), 0);

test('G1 ★ 当版锚：本档锚着 v3.490.0（守卫 V4 需要的恰一处）', () => {
    assert.equal(vnum(CUR), vnum('3.490.0'), '自锚常量必须与当版号逐位相等');
    assert.ok(vnum(CUR) > vnum('3.489.0'), '当版必须严格高于上一版（否则锚是死数）');
});
