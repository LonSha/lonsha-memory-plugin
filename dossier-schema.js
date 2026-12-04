/* ========================================================
 * dossier-schema.js — 深度档案「列规格」单一真源（dossier-v1）
 * --------------------------------------------------------
 * 【这一刀治的是什么（有真实现场）】
 *   引擎记人物只记三样：名字（图谱节点）、若干数值（好感/疲劳…）、CSE 三态。
 *   地点只记 path + 一句话 desc。势力、物品、事件各自也只有一两个字段。
 *   结果就是「记忆里有这个角色，但说不上他长什么样、说话什么调、图什么、
 *   和谁有旧账、身上带着什么」—— 召回时能命中的只有名字，注入时无话可写。
 *
 * 【参考对象与取舍（诚实记账）】
 *   对照仓外那套「数据库式」插件（表模型：重要角色表 7 列 / 主角信息 /
 *   物品表 / 任务事件表 / 编年史 / 全局状态 …）：它把**每一类实体摊成一张表的列**，
 *   每列带一句「这一列填什么」的行内说明，模型按列填、按行改。
 *   本模块抄的是**这个结构**（列 + 行内说明 + 取值纪律），不是它的实现：
 *   本插件没有 SQL、没有表 UI，状态就是一份 JSON，故列规格在这里是**数据**，
 *   由 `dossier-store` 落状态、`dossier-parse` 收 LLM 产物、`dossier-inject` 渲染。
 *
 * 【三条纪律】
 *   ① **列名与行内说明只在这里写一次**：prompt 规格、校验、渲染三处都读同一份
 *      —— 三处各写一份是本仓反复治过的「同体不同源」形态（改一处忘两处，且不报错）。
 *   ② **宁缺毋滥的取值纪律写进列说明**：每条 hint 都带「没证据就留空」，
 *      因为「填满」的压力会让模型编造（这是本插件提取 prompt 的第一总纲）。
 *   ③ **列有上限**：每列 `max` 字符数，超了按整字截断并计入读数，
 *      不静默丢整条（丢整条会让「写坏了」与「没写」同形）。
 *
 * 【形态】纯函数、零依赖、IIFE 双导出；不读时钟、不读 DOM、不写盘。
 * ======================================================== */
(function (root) {
    'use strict';

    /**
     * 规格版本：列集一变必须抬这个数（下游存档按它判「旧档要不要补列」）。
     *
     * v1（v3.490.0）：六类 57 列，打底。
     * v2（v3.490.0 同版补丁）：六类 80 列 —— 「记录更多、更详细」这一刀加的都是**新维度**
     *   （人物的原话/习惯动作/软肋/身体/居所/亲近者/敌视者、地点的归属/进入条件/危险/格局、
     *   势力的主事者/口碑/规矩、物品的价值/流转旧事/使用限制、事件的代价/转折/后续、
     *   编年的主线推进/基调/收束局面）。
     *   抬版不是仪式：`dossier-store.hydrateState` 见到 `specVersion < 当前` 会记一次
     *   `stats.specMigrations` 并且 `specMigratedFrom`，于是「老档缺列」在读数上可见
     *   （v1 时代这里什么都没做，旧档直接被当成满档 —— 那正是「加了列但没人补」的静默形态）。
     */
    const SPEC_VERSION = 2;

    /**
     * 结构棘轮（判据面的唯一真源，别处不再手抄这两个数字）。
     *   `MIN_KINDS`  ：类数下界（少一类 = 少一整种实体没人记）
     *   `MIN_COLUMNS`：列数下界（缩列 = 「深度档案」名不副实）。**加列必须同步抬它**，
     *                  否则「扩了但没锁」——下次有人删掉两列，判据照样绿。
     */
    const MIN_KINDS = 6;
    const MIN_COLUMNS = 80;

    /**
     * 六类实体。`key` 是稳定的机器名（存档与 prompt 共用），`label` 是给人看的。
     * `idFrom` 指出「这一行的身份列是哪一列」—— store 用它做去重与别名归并。
     */
    const KINDS = Object.freeze([
        { key: 'character', label: '人物', idFrom: 'name', plural: 'characters' },
        { key: 'location', label: '地点', idFrom: 'name', plural: 'locations' },
        { key: 'faction', label: '势力', idFrom: 'name', plural: 'factions' },
        { key: 'item', label: '物品', idFrom: 'name', plural: 'items' },
        { key: 'event', label: '事件', idFrom: 'title', plural: 'events' },
        { key: 'chronicle', label: '编年', idFrom: 'period', plural: 'chronicles' }
    ]);

    /**
     * 列规格。写法：{ key, label, hint, max, hard }
     *   `hard:true` 表示身份列（不可空、不可改），其余列一律「没证据留空」。
     *   hint 会被**逐字拼进 prompt**，所以每一句话都必须是给模型的指令而不是注释。
     */
    const COLUMNS = Object.freeze({
        character: Object.freeze([
            { key: 'name', label: '姓名', max: 24, hard: true, hint: '角色的主名（与已知角色名单一致；别名归并到主名，不要另起一行）' },
            { key: 'aliases', label: '别名', max: 60, hint: '正文明确出现过的别称/代号/外号，用顿号分隔；没有就留空' },
            { key: 'gender_age', label: '性别年龄', max: 24, hint: '如「女/23」「少年/约十五六」；正文没写就留空，禁止按语气推测' },
            { key: 'identity', label: '身份职业', max: 40, hint: '社会身份/职务/门第（如「城南药铺学徒」「镇北军副将」）' },
            { key: 'appearance', label: '外貌衣着', max: 120, hint: '可被摄像头拍到的常驻特征与**当前**衣着（发型/疤痕/瞳色/随身饰物）；换装改写这一列' },
            { key: 'personality', label: '性格', max: 80, hint: '从正文里**反复表现出来的**倾向（寡言/急躁/护短）；一次情绪不算性格' },
            { key: 'speech_style', label: '说话方式', max: 60, hint: '口头禅、称呼习惯、语速与礼貌层级（如「对主角始终称‘您’，急时会结巴」）' },
            { key: 'ability', label: '能力', max: 80, hint: '正文验证过的技能/战力/特殊能力；传闻与自称要写明「自称/据传」' },
            { key: 'faction', label: '所属势力', max: 40, hint: '所属组织/家族/阵营的主名（与势力档案同一主名）' },
            { key: 'items', label: '随身要物', max: 80, hint: '明确写到在身上/交给他的关键物品名，用分号分隔' },
            { key: 'goal', label: '目标欲望', max: 80, hint: '说出口或正文明确写出的当前目的（找妹妹/夺回账册）；推测不算' },
            { key: 'secret', label: '秘密', max: 80, hint: '只有本人或极少数人知道的事**的一句话指针**（明细写进秘密账本，不在这里展开）' },
            { key: 'relation_to_protagonist', label: '与主角关系', max: 60, hint: '一句话：亲疏 + 一件支撑事实（如「欠主角一条命，嘴上不认」）' },
            { key: 'past', label: '过往经历', max: 200, hint: '增量累积：只追加本轮**新揭示**的经历，不重述旧档；超过上限时压缩旧段而不是丢掉新段' },
            { key: 'status', label: '当前状态', max: 60, hint: '在场/离场/受伤/被囚/失联等**可观察的**状态；换场景时更新' },
            /* --- v2 新增（rank:2 = 扩展列，注入渲染时排在核心列之后，先被裁剪）--- */
            { key: 'voice', label: '原话', max: 60, rank: 2, hint: '正文里说过的**原话**一句（照抄，不加描写），最能代表其语气的那句；转述不算' },
            { key: 'habit', label: '习惯动作', max: 40, rank: 2, hint: '反复出现的小动作或口癖（如「说话先搓袖口」）；只出现一次不算' },
            { key: 'fear', label: '软肋', max: 40, rank: 2, hint: '正文表现出的畏惧/忌讳/不可触碰之物；凭空推测不算' },
            { key: 'health', label: '身体状况', max: 40, rank: 2, hint: '伤/病/醉/累等**当前**身体状态；痊愈或恶化时改写这一列' },
            { key: 'home', label: '居所', max: 30, rank: 2, hint: '常住居所或落脚处的地名（与地点档案同一主名）' },
            { key: 'allies', label: '亲近者', max: 60, rank: 2, hint: '明确表现出亲近或信任的对象主名，顿号分隔；可各带一句依据' },
            { key: 'enemies', label: '敌视者', max: 60, rank: 2, hint: '明确表现出敌意或提防的对象主名，顿号分隔；一句口角不算敌视' }
        ]),
        location: Object.freeze([
            { key: 'name', label: '名称', max: 24, hard: true, hint: '地点主名（与已登记场景路径末级一致，不另起同义名）' },
            { key: 'path', label: '层级路径', max: 60, hint: '由大到小的路径，如「城/南街/药铺」，最多三层（与场景树同一口径）' },
            { key: 'type', label: '类型', max: 16, hint: '城/街/店/宅/野外/秘境/室内…；拿不准就留空' },
            { key: 'parent', label: '上级地点', max: 24, hint: '直属上级地点主名（地图的归属边就靠这一列建，不要留成路径字符串）' },
            { key: 'links', label: '可达地点', max: 60, hint: '正文明确写到能直接相通的地点主名，用顿号分隔（地图的邻接边）' },
            { key: 'ambience', label: '环境氛围', max: 100, hint: '可被摄像头拍到的环境与听得到的声音/闻得到的气味（只写本轮写出来的，不铺陈）' },
            { key: 'people', label: '常驻人物', max: 60, hint: '明确常在此处的人名（路过不算）' },
            { key: 'objects', label: '重要物件', max: 60, hint: '这里固定摆着/藏着的关键物件名' },
            { key: 'events', label: '发生过的事', max: 160, hint: '增量累积：在此发生的**大事**一句话串（带楼号指针更佳）' },
            { key: 'secret', label: '秘密', max: 80, hint: '此处的隐秘（暗门/密室/被埋的东西）一句话指针；没证据留空' },
            { key: 'status', label: '当前状态', max: 60, hint: '正常营业/封锁/失火/被占等可观察状态' },
            /* --- v2 新增 --- */
            { key: 'owner', label: '归属', max: 24, rank: 2, hint: '此处归属于谁或哪个势力（与人物/势力档案同一主名）' },
            { key: 'access', label: '进入条件', max: 40, rank: 2, hint: '进入所需的钥匙/口令/身份/时段；正文没写就留空' },
            { key: 'danger', label: '危险', max: 40, rank: 2, hint: '此处已发生的危险或正文明写的威胁（塌方/伏兵/毒雾）' },
            { key: 'layout', label: '格局', max: 80, rank: 2, hint: '可被拍到的空间关系（几进院落/门窗朝向/有无后窗），给走位提供依据' }
        ]),
        faction: Object.freeze([
            { key: 'name', label: '名称', max: 24, hard: true, hint: '势力/家族/组织的正式名（别名归并，不要按称呼另起一行）' },
            { key: 'kind', label: '性质', max: 16, hint: '家族/商号/官府/军伍/门派/帮会/教团…' },
            { key: 'goal', label: '目标', max: 80, hint: '正文明确表现出的当前图谋（垄断盐路/夺嫡）；推测不算' },
            { key: 'members', label: '成员', max: 80, hint: '已知成员主名，用顿号分隔；标注身份（如「赵九（外管事）」）' },
            { key: 'base', label: '据点', max: 40, hint: '据点地点主名（与地点档案同一主名）' },
            { key: 'resource', label: '资源', max: 60, hint: '钱粮/兵员/情报网/技艺等握在手里的东西' },
            { key: 'relations', label: '对外关系', max: 100, hint: '与其他势力的关系一句话一条（与谁结盟/对立/联姻），用分号分隔' },
            { key: 'conflict', label: '内部矛盾', max: 80, hint: '内部派系/继承之争等**正文已表现**的裂痕' },
            { key: 'secret', label: '秘密', max: 80, hint: '隐秘（背后靠山/假招牌）一句话指针' },
            /* --- v2 新增 --- */
            { key: 'leader', label: '主事者', max: 24, rank: 2, hint: '当前主事者主名（与人物档案同一主名）；换了就改写这一列' },
            { key: 'reputation', label: '口碑', max: 60, rank: 2, hint: '外界对该势力的普遍评价（敬畏/鄙夷/无感），要有正文支撑' },
            { key: 'rules', label: '规矩', max: 60, rank: 2, hint: '正文明写的行规/家法/禁忌（犯了会怎样），一句一条' }
        ]),
        item: Object.freeze([
            { key: 'name', label: '名称', max: 24, hard: true, hint: '物品主名（同一物不许因称呼变化另起一行）' },
            { key: 'appearance', label: '外观', max: 80, hint: '可被摄像头拍到的形制/材质/磨损痕迹' },
            { key: 'origin', label: '来源', max: 60, hint: '从哪来（谁给/哪里捡到/谁打造），带楼号指针更佳' },
            { key: 'holder', label: '当前持有', max: 24, hint: '当前持有者主名或「在XX处」；流转一次改一次' },
            { key: 'function', label: '用途效果', max: 80, hint: '正文验证过的用途/效果；传闻与自称要标明' },
            { key: 'state', label: '状态', max: 24, hint: '完好/磨损/损坏/丢失/用尽' },
            { key: 'secret', label: '秘密', max: 80, hint: '此物的隐秘（夹层/真伪/诅咒）一句话指针' },
            /* --- v2 新增 --- */
            { key: 'value', label: '价值', max: 30, rank: 2, hint: '价钱/珍贵程度/能否交易；正文没写就留空' },
            { key: 'history', label: '流转旧事', max: 100, rank: 2, hint: '增量累积：此物经手/受损/被夺的关键节点，一句话一条，不重述旧档' },
            { key: 'usage_limit', label: '使用限制', max: 40, rank: 2, hint: '次数/条件/代价（只能用一次、需以血为引）；没写留空' }
        ]),
        event: Object.freeze([
            { key: 'title', label: '标题', max: 30, hard: true, hint: '一句话事件名（「药铺失火」），同一天同类事只起一个标题，不按措辞另起' },
            { key: 'story_date', label: '剧情时间', max: 24, hint: '正文写出的日期/纪年，原样照抄；没写就留空' },
            { key: 'floor', label: '楼层', max: 8, hint: '发生所在的消息楼层号（数字）' },
            { key: 'place', label: '地点', max: 24, hint: '发生地点的主名（与地点档案同一主名）' },
            { key: 'participants', label: '参与者', max: 60, hint: '在场并**实际参与**的角色主名，顿号分隔' },
            { key: 'cause', label: '起因', max: 80, hint: '直接起因（谁做了什么 / 什么条件触发）' },
            { key: 'process', label: '经过', max: 140, hint: '按发生顺序的关键动作与台词大意，不写氛围' },
            { key: 'result', label: '结果', max: 100, hint: '可核查的结果（谁受伤/东西落到谁手里/关系怎么变）' },
            { key: 'impact', label: '影响', max: 100, hint: '对后续的直接影响（结下仇/欠了债/暴露了身份）' },
            { key: 'evidence', label: '证据', max: 40, hint: '支撑这条的原文关键句片段或楼号指针' },
            /* --- v2 新增 --- */
            { key: 'stake', label: '代价', max: 60, rank: 2, hint: '各方在这件事上押了什么（命/名声/钱/把柄）' },
            { key: 'turning', label: '转折', max: 60, rank: 2, hint: '过程中方向翻转的那一刻（谁先动手/谁改主意）' },
            { key: 'follow_up', label: '后续待办', max: 60, rank: 2, hint: '此事直接引出的待办（善后/追查/赴约）；没交代就留空' }
        ]),
        chronicle: Object.freeze([
            { key: 'period', label: '时段', max: 24, hard: true, hint: '编年时段（如「第3日」「庆历四年秋」），同日同段只起一行' },
            { key: 'summary', label: '总述', max: 200, hint: '这一时段发生了什么，按因果串起来，不逐条罗列' },
            { key: 'turning', label: '转折', max: 100, hint: '这一时段的方向性变化（谁的态度/局势怎么翻）' },
            { key: 'open_threads', label: '遗留伏笔', max: 100, hint: '此时段留下的未解之线（悬念簿里有编号的只写编号）' },
            { key: 'cast', label: '登场', max: 80, hint: '此时段实际登场的人物主名' },
            /* --- v2 新增 --- */
            { key: 'arc', label: '主线推进', max: 80, rank: 2, hint: '此时段把主线推到了哪里（谁的目标前进或受阻）' },
            { key: 'mood', label: '基调', max: 30, rank: 2, hint: '此时段的整体基调（太平/紧绷/悲凉），一句说完' },
            { key: 'end_state', label: '收束局面', max: 60, rank: 2, hint: '此时段结束时的局面（谁占上风/谁失势），一句话' }
        ])
    });

    /** 有效 kind 列表（供调用方校验，别在别处再写一份字符串数组）。 */
    function kindKeys() { return KINDS.map(k => k.key); }
    function kindOf(key) {
        const s = String(key == null ? '' : key).trim();
        for (let i = 0; i < KINDS.length; i++) if (KINDS[i].key === s) return KINDS[i];
        return null;
    }
    function columns(kind) {
        const k = kindOf(kind);
        return k ? COLUMNS[k.key].slice() : [];
    }
    function idField(kind) {
        const k = kindOf(kind);
        return k ? k.idFrom : '';
    }

    /** 安全字符串：非字符串先转再裁；undefined/null 归一为空串（不是 'undefined'）。 */
    function s(v) {
        if (v === null || v === undefined) return '';
        return (typeof v === 'string' ? v : (typeof v === 'number' || typeof v === 'boolean' ? String(v) : '')).trim();
    }
    /**
     * 截断到 max 个码点，**并留下省略号**。
     *
     * 与 dossier-inject.clip **同语义**（那边是注入面，这边是归一化面）：
     *   两份实现如果一份带省略号、一份不带，同一个 `max` 在两条路径上就产出不同字符串，
     *   「这列到底是满了还是被砍了」在读数上就再也分不出来（本仓点名的「同名两套真源」）。
     * 为什么不干脆共用一份：schema 是最底层、被 store/parse/inject 同时依赖，
     *   反过来让 schema 依赖 inject 会造成环。故两份保留，但**语义与判据钉死一致**（A4 组）。
     * 按码点切而不是按 UTF-16 单元切：否则「😀」会被劈成半个代理对，渲染出方块。
     */
    function clip(text, max) {
        const t = s(text);
        if (!max || t.length <= max) return t;
        const lim = Math.max(1, max - 1);
        if (typeof Array.from === 'function') {
            const cps = Array.from(t);
            if (cps.length <= max) return t;
            return cps.slice(0, lim).join('') + '…';
        }
        let out = t.slice(0, lim);
        const code = out.charCodeAt(out.length - 1);
        if (code >= 0xD800 && code <= 0xDBFF) out = out.slice(0, -1);
        return out + '…';
    }

    /**
     * 归一：只留本类已声明的列，逐列裁长，身份列去首尾空白。
     * 未知列**丢弃并计数**（返回值里带 droppedKeys）—— 静默丢会让「模型多写」与「列不存在」同形。
     */
    function normalize(kind, obj) {
        const k = kindOf(kind);
        if (!k) return { ok: false, reason: 'unknown_kind', row: null, droppedKeys: [] };
        if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return { ok: false, reason: 'not_object', row: null, droppedKeys: [] };
        const cols = COLUMNS[k.key];
        const row = {};
        const droppedKeys = [];
        for (const key of Object.keys(obj)) {
            let known = false;
            for (let i = 0; i < cols.length; i++) if (cols[i].key === key) { known = true; break; }
            if (!known) droppedKeys.push(key);
        }
        for (let i = 0; i < cols.length; i++) {
            const c = cols[i];
            let v = obj[c.key];
            if (c.key === 'aliases') {
                if (Array.isArray(v)) v = v.map(x => s(x)).filter(Boolean).join('、');
            } else if (Array.isArray(v)) {
                v = v.map(x => s(x)).filter(Boolean).join('、');
            }
            row[c.key] = clip(v, c.max);
        }
        return { ok: true, reason: '', row: row, droppedKeys: droppedKeys };
    }

    /**
     * 校验：身份列必须非空，其余列不许出现「非字符串硬塞进来的结构」。
     * 返回 `{ ok, reasons[] }`；reasons 里每条都带列名 —— 定位到列才有修法。
     */
    function validate(kind, obj) {
        const k = kindOf(kind);
        if (!k) return { ok: false, reasons: ['unknown_kind:' + s(kind)] };
        const reasons = [];
        if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return { ok: false, reasons: ['not_object'] };
        const cols = COLUMNS[k.key];
        for (let i = 0; i < cols.length; i++) {
            const c = cols[i];
            const v = obj[c.key];
            if (c.hard && !s(v)) reasons.push('missing:' + c.key);
            if (v !== null && v !== undefined && typeof v === 'object' && !Array.isArray(v)) reasons.push('bad_type:' + c.key);
        }
        return { ok: reasons.length === 0, reasons: reasons };
    }

    /**
     * prompt 规格块（**唯一**一份列说明）。调用方把它塞进提取 prompt 的占位符里。
     * 每类两块：列清单 + 取值纪律（取值纪律从列 hint 里来，不另写一遍）。
     *
     * @param {string[]} [kinds] 只出这几类（缺省=全部六类）
     * @param {object}   [opts]  {mode:'full'|'compact'}
     *
     * 【为什么要有 compact 档】
     *   满档 80 列逐列写 hint，实测 4111 字；紧凑档实测 1153 字（每楼真发的是后者，
     *   上界 1400 是硬判据 —— 加列前先量，顶破了就先压缩表述而不是抬上界），而提取 prompt
     *   **每一楼都要发一次**：
     *   每楼多 4111 字就是每楼多约 4111 的输入成本，换来的边际收益在第 3 楼之后基本为零
     *   （模型早就知道该填哪些键了）。故默认走 compact：
     *     · 列**键名**必须全给（少给一个键，那一列就永远填不进来 —— 这是功能性的）；
     *     · 列**释义**只给「不解释就一定会填错」的那几条（增量语义、建边语义、指针语义）。
     *   满档仍保留：全量重建、调试、以及「模型明显填不到位」时的对标。
     */
    const COMPACT_NOTES = [
        '人物.past / 地点.events / 物品.history：**增量**——只追加本轮新揭示的内容，不重述旧档',
        '扩展列（v2 新增各列）：没有正文明证就留空，禁止为填满而推测',
        '地点.parent / 地点.links：直接填地点**主名**（地图的归属边/邻接边靠这两列建，不要写成路径字符串）',
        '*.secret：只写一句话**指针**，明细进秘密账本，不在此展开',
        '*.status：只写**可观察**的状态（在场/离场/受伤/封锁），不写内心',
        '人物.ability / 物品.function：传闻与自称必须标注「自称/据传」',
        '人物.relation_to_protagonist：亲疏 + 一件支撑事实，一句说完',
        '事件.title / 编年.period：同一件事/同一时段只起一个，不按措辞另起'
    ];
    function specText(kinds, opts) {
        const o = (opts && typeof opts === 'object') ? opts : {};
        const compact = o.mode === 'compact';
        const want = Array.isArray(kinds) && kinds.length ? kinds : kindKeys();
        const out = [];
        for (let i = 0; i < want.length; i++) {
            const k = kindOf(want[i]);
            if (!k) continue;
            const cols = COLUMNS[k.key];
            if (compact) {
                const keys = [];
                for (let j = 0; j < cols.length; j++) keys.push(cols[j].key + (cols[j].hard ? '*' : ''));
                out.push('◆ ' + k.label + '（' + k.plural + '）: ' + keys.join('|'));
                continue;
            }
            out.push('◆ ' + k.label + '（' + k.plural + '）每行一对象，字段：');
            for (let j = 0; j < cols.length; j++) {
                const c = cols[j];
                out.push('  - ' + c.key + '（' + c.label + (c.hard ? '·必填' : '') + '，≤' + c.max + '字）：' + c.hint);
            }
        }
        if (compact) {
            out.push('◆ 列义要点（其余列见名知义）：');
            for (let i = 0; i < COMPACT_NOTES.length; i++) out.push('  ' + COMPACT_NOTES[i]);
            out.push('◆ 纪律：带 * 的是身份列（必填，且**不可改名**——改名请另起别名行由系统归并）；');
            out.push('  没有新信息的列留空字符串（不是「无」「未知」）；禁止编造；同一实体只出一行；只写本轮新出现或发生变化的行。');
            return out.join('\n');
        }
        out.push('◆ 通用纪律：本轮没有新信息的列留空字符串（不是「无」「未知」）；任何一列都禁止编造；');
        out.push('  同一实体只出一行（按主名归并）；只写本轮**新出现或发生变化**的行。');
        return out.join('\n');
    }

    /** 列读数：规格自证用（改了列集而忘了抬 SPEC_VERSION 会被下游判据抓住）。 */
    function census() {
        const per = {};
        let total = 0;
        for (let i = 0; i < KINDS.length; i++) {
            const n = COLUMNS[KINDS[i].key].length;
            per[KINDS[i].key] = n;
            total += n;
        }
        return { version: SPEC_VERSION, kinds: KINDS.length, columns: total, perKind: per };
    }

    function selfCheck() {
        const bad = [];
        const c = census();
        if (c.kinds < MIN_KINDS) bad.push('类数少于下界 ' + MIN_KINDS + '，得 ' + c.kinds);
        if (c.columns < MIN_COLUMNS) bad.push('列数少于下界 ' + MIN_COLUMNS + '（缩列 = 深度档案名不副实），得 ' + c.columns);
        for (let i = 0; i < KINDS.length; i++) {
            const k = KINDS[i];
            const cols = COLUMNS[k.key] || [];
            if (!cols.length) { bad.push('类 ' + k.key + ' 无列'); continue; }
            if (cols[0].key !== k.idFrom) bad.push('类 ' + k.key + ' 的首列必须是身份列 ' + k.idFrom);
            if (!cols[0].hard) bad.push('类 ' + k.key + ' 身份列必须 hard');
            const seen = {};
            for (let j = 0; j < cols.length; j++) {
                if (seen[cols[j].key]) bad.push('类 ' + k.key + ' 列重复：' + cols[j].key);
                seen[cols[j].key] = true;
                if (!cols[j].hint || cols[j].hint.length < 6) bad.push('列 ' + k.key + '.' + cols[j].key + ' 缺行内说明');
                if (!(cols[j].max > 0)) bad.push('列 ' + k.key + '.' + cols[j].key + ' 缺上限');
                /* rank 只有两档：1=核心（注入渲染先给，裁剪时最后才丢）、2=扩展。
                 *   多一档就没人能说清「谁先被裁」，故这里直接锁死取值。 */
                if (cols[j].rank != null && cols[j].rank !== 1 && cols[j].rank !== 2) {
                    bad.push('列 ' + k.key + '.' + cols[j].key + ' 的 rank 只能是 1 或 2，得 ' + cols[j].rank);
                }
            }
        }
        /* 归一自证：未知列丢弃、超长截断、必填缺失被拒。 */
        const n1 = normalize('character', { name: ' 阿绣 ', 乱入列: 'x', appearance: 'a'.repeat(500) });
        if (!n1.ok) bad.push('合法行被判不合法');
        if (n1.row.name !== '阿绣') bad.push('身份列未去空白');
        if (n1.row.appearance.length !== 120) bad.push('超长列未按上限截断，得 ' + n1.row.appearance.length);
        if (n1.droppedKeys.length !== 1) bad.push('未知列未计入读数');
        if (normalize('nope', { name: 'x' }).reason !== 'unknown_kind') bad.push('未知类未拒');
        if (validate('character', { appearance: 'x' }).ok !== false) bad.push('缺身份列未拒');
        if (specText(['character']).indexOf('appearance') < 0) bad.push('规格块缺列说明');
        /* 紧凑档：**每个列键都必须出现**（少一个键就等于那列永远填不进来），且必须显著短于满档。
         * 这两条是功能性的，不是美观：紧凑档是每楼真实发送的那一份。 */
        const compact = specText(null, { mode: 'compact' });
        const full = specText();
        if (compact.length >= full.length) bad.push('紧凑档未变短');
        if (compact.length > 1400) bad.push('紧凑档过长（' + compact.length + '），每楼都发的块不该这么大');
        for (let i = 0; i < KINDS.length; i++) {
            const cols = COLUMNS[KINDS[i].key];
            for (let j = 0; j < cols.length; j++) {
                if (compact.indexOf(cols[j].key) < 0) { bad.push('紧凑档漏列 ' + KINDS[i].key + '.' + cols[j].key); break; }
            }
        }
        return { ok: bad.length === 0, bad: bad, census: c };
    }

    const api = {
        SPEC_VERSION: SPEC_VERSION, MIN_KINDS: MIN_KINDS, MIN_COLUMNS: MIN_COLUMNS,
        KINDS: KINDS, COLUMNS: COLUMNS,
        kindKeys: kindKeys, kindOf: kindOf, columns: columns, idField: idField,
        normalize: normalize, validate: validate, specText: specText, census: census, selfCheck: selfCheck,
        clip: clip
    };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    root.LonShaDossierSchema = api;
})(typeof window !== 'undefined' ? window : globalThis);
