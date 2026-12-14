/* ============================================================
 * settings-page-memory.js — [L27-O17] 记忆内容浏览器（自 settings-ui.js 原文搬出）
 * 记忆内容浏览器（plugin.showBrowser，22 个视图）整段函数体，由 mount 调
 * installBrowser(plugin, helpers) 挂回。LS_DOSSIER_Q（档案检索词，仅本页用）
 * 改为安装器作用域尘封变量，跨次打开仍保留。
 * ============================================================ */
(function () {
    'use strict';
    var ROOT = (typeof window !== 'undefined') ? window : (typeof globalThis !== 'undefined' ? globalThis : this);
    ROOT.LonShaSettingsPageMemory = ROOT.LonShaSettingsPageMemory || {};
    /* installX(plugin, helpers): 把整段面板函数体挂到传入的 plugin 上，函数体与拆分前逐字同源 */
    ROOT.LonShaSettingsPageMemory.installBrowser = function (plugin, helpers) {
        helpers = helpers || {};
        var toast = helpers.toast, makeSheet = helpers.makeSheet, buildDossierMd = helpers.buildDossierMd, reportUiError = helpers.reportUiError;
        let LS_DOSSIER_Q = '';
        plugin.showBrowser = function(viewType) {
            const s = this.engine;
            /* [v3.485.0] 干跑透视镜单独一屏（走自己的 overlay），不塞进本函数 22 个视图里：
             *   它只读 `_lastRecallDryRun` 这一份读数，与浏览器各视图的取数面没有交集。 */
            if (viewType === 'drylens') { return plugin.showRecallDryRunLens(); }
            let title = '', body = '';
            // [v3.273] 交互绑定块要用引擎别名（该块原先错位在 showStatsPanel，eng 与 viewType 双未定义）；搬回本函数后 viewType 在作用域内，eng 在此声明。
            const eng = this.engine;
            const esc = (t) => String(t || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
            /* [v3.303.0 M-O2] 属性值专用转义 `escAttr`：`esc` 只处理 & < >，把它用在
             *   **属性值**上时，值里一个双引号就能提前闭合属性、余下内容被浏览器当成新标签
             *   （属性吞并）。本函数九个 `data-opid` 里 `items`（物品名）与 `life`（档案 id）
             *   都是用户/LLM 产出的自由文本，故口令按上下文分：文本节点用 `esc`，属性值用 `escAttr`。
             *   修前实测：物品名含双引号 => `getAttribute("data-opid")` 读回被吞并后的残缺串，
             *   点击后寻址失败；更坏的情形是页面被注入多余标签而**不报错**。 */
            const escAttr = (t) => esc(t).replace(/"/g, '&quot;');
            const fmtTime = (ts) => ts ? new Date(ts).toLocaleString('zh-CN', {month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit'}) : '';
            /* ===== [v3.428.0 · L12-O4] 面板三态统一：空 / 缺席 / 失败 =====
             * 要治的形态（修前实测，读码可复算）：本函数 22 个视图里，凡列表为空一律渲染
             *   「暂无X」一句话。而「列表为空」有三种完全不同的成因，被这一句话压成同形：
             *     ① **服务缺席**（模块没装上 / 精简快照 / 构造期异常）—— 面板说「暂无」，
             *        用户会以为「聊几句就有了」，去聊十轮还是空；
             *     ② **取数抛错** —— `s.xxx` 上抛会被外层 catch 吞成空列表，同样显示「暂无」，
             *        用户没有重试入口，也没有任何线索；
             *     ③ **真的没有** —— 这才是「暂无」该说的话。
             * 三条纪律（与 O1 organs 视图、v3.310.0 记忆控制中心同口径）：
             *   · **三态必须不同形**：`data-ls-face="absent|empty|failed"` 三个标记互不相同，
             *     文案也不同（`不可用 + 原因` / `真的没有 + 怎么开始` / `取数失败 + 重试`）；
             *   · **缺席绝不说成 0 条**：「没装上」与「没有」是两件事，压在一起等于撒谎；
             *   · **失败必须留重试**：抛错是可恢复的，不给按钮等于让人关面板重开。
             * 实现方式刻意选「读路径加守卫 + 空态文案换成 helper」两条一行改动，
             *   而不是重写 22 个视图的 body 表达式 —— 后者会让已有的渲染判据整片失效。 */
            const faceState = { state: 'ok', reason: '', code: '' };
            /* [L13-O3] reason code：短横线英文，机器可判；`reason` 仍是给人看的中文。
             *   两者必须同源产生（同一个调用点一起写），否则会出现「code 说有、文案说无」。 */
            const faceMiss = (why, code) => {
                if (faceState.state === 'ok') {
                    faceState.state = 'absent';
                    faceState.reason = why;
                    faceState.code = String(code || 'module-absent');
                }
                return [];
            };
            /* [L13-O3] blocked：服务**在场**、也有数据源，但缺前置条件（未配 Key / 未开开关）。
             *   与 absent 的分界是「装没装」，与 empty 的分界是「有没有条件产出」。
             *   三者压成一个态 = 把「你去配置一下」说成「本来就没有」。 */
            const faceBlocked = (code, why) => {
                if (faceState.state === 'ok') {
                    faceState.state = 'blocked';
                    faceState.code = String(code || 'precondition-missing');
                    faceState.reason = why;
                    return [];
                }
                return [];
            };
            const faceRead = (why, read) => {
                /* [v3.428.0 · L12-O4 二次修] why 允许是**函数**，且守卫自己在 try 之内。
                 *   修前实测（W7 C 档只抽到 3 个样本的根因）：守卫写成 `s.summary ? '' : '…'`
                 *   是**实参求值**——它在 faceRead 之外就把 `s.summary` 读掉了。于是「服务对象
                 *   本身取数抛错」这种真实退化（底层存储读失败）会在守卫这行炸出面板外，
                 *   既不落 failed 态、也不给重试，与「不许把异常扔给宿主」直接冲突。
                 *   改成惰性守卫后，读服务、判缺席、取数三件事同一个 try 收口。 */
                try {
                    const w = (typeof why === 'function') ? why() : why;
                    if (w) return faceMiss(w);
                    return read();
                } catch (e) {
                    faceState.state = 'failed';
                    faceState.reason = (e && e.message) || 'thrown';
                    faceState.code = 'read-threw';
                    return [];
                }
            };
            const faceHTML = (howTo) => {
                if (faceState.state === 'absent') {
                    return '<div class="ls-hint ls-face-absent" data-ls-face="absent" data-face-why="' + escAttr(faceState.code) + '"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>不可用 · ' + esc(faceState.reason || '原因未知')
                        + '<div style="font-size:11px;color:var(--ls-text-3);margin-top:2px;">这一面<b>没装上</b>，不是「0 条」。装回对应模块（或换完整快照）后重开本页。</div></div>';
                }
                if (faceState.state === 'blocked') {
                    /* 文案必须**随态变化**且点名缺什么：把「缺前置条件」写成「没有数据」，
                     *   等于让人去查一个不存在的 bug。 */
                    return '<div class="ls-hint ls-face-blocked" data-ls-face="blocked" data-face-why="' + escAttr(faceState.code) + '"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>需要先配置 · ' + esc(faceState.reason || '前置条件缺失')
                        + '<div style="font-size:11px;color:var(--ls-text-3);margin-top:2px;">这一面<b>装上了，但缺前置条件</b>，所以暂时产不出数据 —— 它不是「本来就没有」。</div></div>';
                }
                if (faceState.state === 'failed') {
                    return '<div class="ls-hint ls-face-failed" data-ls-face="failed"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>取数失败 · ' + esc(faceState.reason || 'thrown')
                        + '<button class="ls-btn ls-face-retry" style="margin-left:8px;padding:2px 10px;font-size:12px;">重试</button>'
                        + '<div style="font-size:11px;color:var(--ls-text-3);margin-top:2px;">失败的取数不是「没有数据」—— 它可能是可恢复的。</div></div>';
                }
                faceState.code = faceState.code || 'no-data';
                return '<div class="ls-hint ls-face-empty" data-ls-face="empty" data-face-why="' + escAttr(faceState.code) + '">真的没有。' + esc(howTo || '') + '</div>';
            };

            /* [P1-1 · 2026-12-05] 深度档案人读面板。
             * 为什么非要有这一面：v3.490.0 建了六类 57 列内核与注入块，玩家能拿到的只有一段注入正文；
             *   档案本体「长什么样、缺哪列、哪行是畸形」从来没有一面回答。
             * 取数只有一条路：eng._dossierState —— 写入侧（engine-execution-pipeline）与注入侧
             *   （engine-injection-pipeline）读写的是同一个对象。面板不重建 state、不调内核、不写回。
             * 四态不同形由既有 faceRead/faceHTML 承担：absent（模块没加载 / 还没生成）与 empty（读到了确实空）
             *   绝不压成同一句；failed 是「取数抛错」，可重试。 */
            /* [P1-12] 本页省略台账：每块各有自己的显示上限，省略必须**集中记账**。
             *   为什么不让每块各喊一句：各喊各的，玩家看到三处「另有 N 条」，却不知道这是同一页的
             *   三条上限还是同一份数据被截了三次。集中一处，一眼能读完「本页少了多少、为什么少」。
             *   声明放在视图分支**之前**：分支内的块与分支外的块（变更史）都要能记账。 */
            const OMIT12 = {};
            if (viewType === 'dossier') {
                title = '深度档案';
                const D_KINDS = ['character', 'location', 'faction', 'item', 'event', 'chronicle'];
                const D_LABEL = { character: '人物', location: '地点', faction: '势力', item: '物品', event: '事件', chronicle: '编年' };
                const dState = eng ? eng._dossierState : null;
                const Q5 = String(LS_DOSSIER_Q || '').trim();
                const dSearchBar = '<div class="ls-row" data-dossier-search="1">'
                    + '<input class="ls-input ls-input-sm" id="ls-dossier-q" type="text"'
                    + ' value="' + escAttr(Q5) + '"'
                    + ' placeholder="在档案里搜：人名 / 地名 / 列值（只搜这一份档案）" />'
                    + '<button class="ls-btn" id="ls-dossier-export" type="button">导出 Markdown</button>'
                    + '</div>';
                const dRead = faceRead(
                    () => (!dState || typeof dState !== 'object' || !dState.rows || typeof dState.rows !== 'object')
                        ? '档案模块未加载，或这个故事还没生成过档案' : '',
                    () => {
                        const S = (window.LonShaDossierSchema && typeof window.LonShaDossierSchema.columns === 'function')
                            ? window.LonShaDossierSchema : null;
                        const kinds = [];
                        let total = 0, badRows = 0, aliasCount = 0;
                        for (let i = 0; i < D_KINDS.length; i++) {
                            const k = D_KINDS[i];
                            const bucket = (dState.rows[k] && typeof dState.rows[k] === 'object') ? dState.rows[k] : {};
                            const ids = Object.keys(bucket);
                            total += ids.length;
                            const idKey = (S && typeof S.idField === 'function') ? S.idField(k) : 'name';
                            const cols = (S && typeof S.columns === 'function') ? S.columns(k) : [];
                            const rows = ids.map((id) => {
                                const row = (bucket[id] && typeof bucket[id] === 'object') ? bucket[id] : {};
                                const f = (row.fields && typeof row.fields === 'object') ? row.fields : null;
                                if (!f) badRows += 1;
                                const cells = [];
                                for (let j = 0; j < cols.length; j++) {
                                    const key = cols[j].key;
                                    if (key === idKey) continue;
                                    const v = f ? f[key] : '';
                                    if (v == null || v === '') continue;
                                    cells.push({ key: key, label: cols[j].label, value: String(v) });
                                }
                                const aliasOf = (dState.aliases && dState.aliases[id]) ? String(dState.aliases[id]) : '';
                                if (aliasOf) aliasCount += 1;
                                return { id: String(id), cells: cells, aliasOf: aliasOf, fieldCount: cells.length };
                            });
                            kinds.push({ key: k, label: D_LABEL[k], count: rows.length, rows: rows });
                        }
                        return { kinds: kinds, total: total, badRows: badRows, aliasCount: aliasCount };
                    }
                );
                if (Array.isArray(dRead)) {
                    body = '<div class="ls-group">' + faceHTML('聊几轮、让模型抽一次档案之后，这里会长出人物、地点、势力、物品、事件与编年。') + '</div>';
                } else if (dRead.total === 0) {
                    body = '<div class="ls-group">' + faceHTML('六类档案都读到了，确实还是一条没有 —— 这不是「读不到」。') + '</div>';
                } else {
                    let html = '<div class="ls-group" data-dossier-board="1" data-face-state="' + escAttr(faceState.state)
                        + '" data-face-why="' + escAttr(faceState.code || 'ok')
                        + '" data-dossier-total="' + escAttr(String(dRead.total))
                        + '" data-dossier-bad="' + escAttr(String(dRead.badRows)) + '">'
                        + '<div class="ls-hint">共 <b>' + esc(String(dRead.total)) + '</b> 条档案（六类）；'
                        + (dRead.badRows > 0
                            ? '其中 <b>' + esc(String(dRead.badRows)) + '</b> 行没有字段表（畸形行，按空列显示，不是「没有这一行」）。'
                            : '六类都有字段表，没有畸形行。')
                        + (dRead.aliasCount > 0 ? '有 ' + esc(String(dRead.aliasCount)) + ' 个实体带别名（改名合并留下的）。' : '')
                        + '</div>';
                    for (let i = 0; i < dRead.kinds.length; i++) {
                        const kd = dRead.kinds[i];
                        if (kd.count === 0) continue;
                        html += '<details class="ls-group" data-dossier-kind="' + escAttr(kd.key) + '" data-dossier-count="' + escAttr(String(kd.count)) + '">'
                            + '<summary>' + esc(kd.label) + '（' + esc(String(kd.count)) + '）</summary>';
                        for (let j = 0; j < kd.rows.length; j++) {
                            const row = kd.rows[j];
                            let line = '';
                            for (let c = 0; c < row.cells.length; c++) {
                                if (c > 0) line += '；';
                                line += row.cells[c].label + '：' + row.cells[c].value;
                            }
                            html += '<div class="ls-item" data-dossier-id="' + escAttr(row.id) + '" data-dossier-cols="' + escAttr(String(row.fieldCount)) + '">'
                                + '<div class="ls-item-text"><b>' + esc(row.id) + '</b>'
                                + (row.aliasOf ? '<span class="ls-hint">（别名：' + esc(row.aliasOf) + '）</span>' : '')
                                + '<div class="ls-hint">'
                                + (line ? esc(line) : '这一行还没有任何列有值（新行 / 只有名字）') + '</div></div></div>';
                        }
                        html += '</details>';
                    }
                    /* [P1-2] 人物地图：只画档案里**写下来的**连接（location.parent / location.links）。
                     *   没有坐标就不猜位置 —— 这一面回答的是「谁和谁归属/相通」，不是「谁在画面哪一格」。 */
                    const locKind = dRead.kinds.filter((x) => x.key === 'location')[0];
                    if (locKind && locKind.rows.length) {
                        const edges = [];
                        for (let i = 0; i < locKind.rows.length; i++) {
                            const row = locKind.rows[i];
                            const cellOf = (key) => {
                                for (let c = 0; c < row.cells.length; c++) if (row.cells[c].key === key) return row.cells[c].value;
                                return '';
                            };
                            const up = cellOf('parent');
                            if (up) edges.push({ from: row.id, to: up, kind: 'parent' });
                            const linked = cellOf('links');
                            if (linked) {
                                const parts = String(linked).split(/[\s,;\u3001\uff0c\uff1b]+/).filter(Boolean);
                                for (let n = 0; n < parts.length; n++) {
                                    if (parts[n] === row.id) continue;
                                    edges.push({ from: row.id, to: parts[n], kind: 'link' });
                                }
                            }
                        }
                        if (edges.length) {
                            html += '<details class="ls-group" data-dossier-map="1" data-dossier-edges="' + escAttr(String(edges.length)) + '">'
                                + '<summary>人物地图（' + esc(String(edges.length)) + ' 条连接）</summary>';
                            for (let i = 0; i < edges.length; i++) {
                                html += '<div class="ls-item" data-dossier-edge="' + escAttr(edges[i].kind) + '">'
                                    + '<div class="ls-item-text">' + esc(edges[i].from) + ' --'
                                    + (edges[i].kind === 'parent' ? '上级' : '相连') + '--> ' + esc(edges[i].to) + '</div></div>';
                            }
                            html += '<div class="ls-hint">只画档案里写下来的连接（上级地点 / 可达地点）；没有坐标不猜位置。</div></details>';
                        } else {
                            html += '<div class="ls-hint" data-dossier-map="0">地点之间还没有上下级或相通关系 —— 这是「地图没有边」，不是「没有地点」（地点在上面那一栏）。</div>';
                        }
                    }
                    /* [P1-11] 编年史视图：按时段陈列（时段原文照抄，先后一律按楼层）。
                     *   为什么不按时段字符串排序：与 P1-8 同一条理由 —— 「第3日」「庆历四年秋」之间没有可比较的序，
                     *     排序会假装知道哪段在前。楼层是唯一可用且可核对的轴。
                     *   缺时段的行单列计数，不当成「没有编年」。 */
                    {
                        const ch11 = (dState.rows.chronicle && typeof dState.rows.chronicle === 'object') ? dState.rows.chronicle : {};
                        const ids11 = Object.keys(ch11);
                        if (ids11.length) {
                            const list11 = [];
                            let noPeriod11 = 0;
                            for (let i15 = 0; i15 < ids11.length; i15++) {
                                const row11 = ch11[ids11[i15]] || {};
                                const f11 = (row11.fields && typeof row11.fields === 'object') ? row11.fields : {};
                                const period11 = String(f11.period || '').trim();
                                if (!period11) noPeriod11 += 1;
                                list11.push({
                                    id: String(ids11[i15]),
                                    period: period11,
                                    floor: Number(row11.firstFloor) || 0,
                                    summary: String(f11.summary || '').trim(),
                                    turning: String(f11.turning || '').trim(),
                                    threads: String(f11.open_threads || '').trim(),
                                    cast: String(f11.cast || '').trim()
                                });
                            }
                            list11.sort((x11, y11) => x11.floor - y11.floor);
                            html += '<details class="ls-group" data-chronicle="' + escAttr(String(list11.length) + ':' + String(noPeriod11))
                                + '"><summary>编年史（' + esc(String(list11.length)) + ' 段 · 缺时段 '
                                + esc(String(noPeriod11)) + ' 段）</summary>';
                            html += '<div class="ls-hint">按时段陈列，但**先后一律按楼层**：时段串原样照抄，本面板不替你排'
                                + '（「第3日」与「庆历四年秋」之间没有可比较的序）。</div>';
                            for (let i16 = 0; i16 < list11.length; i16++) {
                                const c11 = list11[i16];
                                html += '<div class="ls-item" data-chronicle-floor="' + escAttr(String(c11.floor)) + '">'
                                    + '<div class="ls-item-meta">' + (c11.period ? esc(c11.period) : '（没写时段）')
                                    + ' · 第 ' + esc(String(c11.floor || 0)) + ' 楼起</div>';
                                if (c11.summary) html += '<div class="ls-item-text">' + esc(c11.summary) + '</div>';
                                if (c11.turning) html += '<div class="ls-item-text">转折：' + esc(c11.turning) + '</div>';
                                if (c11.threads) html += '<div class="ls-item-text">遗留伏笔：' + esc(c11.threads) + '</div>';
                                if (c11.cast) html += '<div class="ls-item-text">登场：' + esc(c11.cast) + '</div>';
                                if (!c11.summary && !c11.turning && !c11.threads && !c11.cast) {
                                    html += '<div class="ls-item-text">这一段只有时段，还没有总述 —— 不是「没发生事」。</div>';
                                }
                                html += '</div>';
                            }
                            if (noPeriod11) {
                                html += '<div class="ls-hint">其中 ' + esc(String(noPeriod11))
                                    + ' 段没有写时段（按首次出现楼层排在这里）—— 不是「没有时间」。 </div>';
                            }
                            html += '</details>';
                        }
                    }
                    /* [P1-10] 物品流转：当前在谁手里 + 「流转旧事」原文。
                     *   为什么不画成箭头链：`history` 是一串累积的句子，没有楼层也没有先后字段，
                     *     把它拆成「A -> B -> C」等于**编造时序**。所以只陈列：当前持有者 + 原文旧事。
                     *   没有持有者的物品单列，不当成「没有物品」。 */
                    {
                        const it10 = (dState.rows.item && typeof dState.rows.item === 'object') ? dState.rows.item : {};
                        const ids10 = Object.keys(it10);
                        if (ids10.length) {
                            let held10 = 0;
                            const noHolder10 = [];
                            const rows10 = [];
                            for (let i13 = 0; i13 < ids10.length; i13++) {
                                const row10 = it10[ids10[i13]] || {};
                                const f10 = (row10.fields && typeof row10.fields === 'object') ? row10.fields : {};
                                const holder10 = String(f10.holder || '').trim();
                                if (holder10) held10 += 1; else noHolder10.push(String(ids10[i13]));
                                rows10.push({
                                    id: String(ids10[i13]),
                                    holder: holder10,
                                    state: String(f10.state || '').trim(),
                                    history: String(f10.history || '').trim()
                                });
                            }
                            html += '<details class="ls-group" data-item-flow="' + escAttr(String(ids10.length) + ':' + String(held10))
                                + '"><summary>物品流转（' + esc(String(ids10.length)) + ' 件 · 有持有者 '
                                + esc(String(held10)) + ' 件）</summary>';
                            html += '<div class="ls-hint">只陈列「当前持有」与「流转旧事」原文；不把旧事拆成先后箭头 —— '
                                + '那一列没有楼层也没有次序字段，硬拆就是编造时序。</div>';
                            for (let i14 = 0; i14 < rows10.length; i14++) {
                                html += '<div class="ls-item" data-item-flow-row="' + escAttr(rows10[i14].id) + '">'
                                    + '<div class="ls-item-meta">' + esc(rows10[i14].id)
                                    + ' · ' + (rows10[i14].holder ? ('当前在 ' + esc(rows10[i14].holder)) : '当前持有：没写')
                                    + (rows10[i14].state ? (' · 状态：' + esc(rows10[i14].state)) : '')
                                    + '</div>'
                                    + (rows10[i14].history
                                        ? ('<div class="ls-item-text">流转旧事：' + esc(rows10[i14].history) + '</div>')
                                        : '<div class="ls-item-text">还没有写过流转旧事。</div>')
                                    + '</div>';
                            }
                            if (noHolder10.length) {
                                html += '<div class="ls-hint">当前持有那列还空着的有：' + esc(noHolder10.join('、'))
                                    + '（不是「没人拿」，是没写）。</div>';
                            }
                            html += '</details>';
                        }
                    }
                    /* [P1-9] 势力关系网：只画**关系文本里真的写到**的势力之间那条线。
                     *   三条口径：
                     *     (1) 不判敌友：本面板不替你从「结盟 / 对立 / 联姻」里读正负 —— 那要理解语义，
                     *         面板做的是**陈列**，所以只把原句附在边上；
                     *     (2) 匹配是**字面子串**：名字互为子串（盐帮 / 盐帮行）会误连，这条边界必须写出来；
                     *     (3) 一条都没有时说「没有可画的边」，不是「没有势力」。
                     *   只读：不回写 relations。 */
                    {
                        const fa9 = (dState.rows.faction && typeof dState.rows.faction === 'object') ? dState.rows.faction : {};
                        const names9 = Object.keys(fa9);
                        if (names9.length) {
                            const edges9 = [];
                            const seen9 = {};
                            for (let i11 = 0; i11 < names9.length; i11++) {
                                const id9 = names9[i11];
                                const row9 = fa9[id9] || {};
                                const f9 = (row9.fields && typeof row9.fields === 'object') ? row9.fields : {};
                                const txt9 = String(f9.relations || '');
                                if (!txt9.trim()) continue;
                                const parts9 = txt9.split(/[;\n\uFF1B]+/);
                                for (let p9 = 0; p9 < parts9.length; p9++) {
                                    const sen9 = String(parts9[p9] || '').trim();
                                    if (!sen9) continue;
                                    for (let j11 = 0; j11 < names9.length; j11++) {
                                        const to9 = names9[j11];
                                        if (to9 === id9) continue;
                                        if (sen9.indexOf(to9) < 0) continue;
                                        const key9 = id9 + '\u0001' + to9;
                                        if (seen9[key9]) continue;
                                        seen9[key9] = 1;
                                        edges9.push({ from: id9, to: to9, why: sen9 });
                                    }
                                }
                            }
                            const linked9 = {};
                            for (let e9 = 0; e9 < edges9.length; e9++) {
                                linked9[edges9[e9].from] = 1;
                                linked9[edges9[e9].to] = 1;
                            }
                            const lonely9 = [];
                            for (let i12 = 0; i12 < names9.length; i12++) {
                                if (!linked9[names9[i12]]) lonely9.push(names9[i12]);
                            }
                            html += '<details class="ls-group" data-faction-net="' + escAttr(String(names9.length) + ':' + String(edges9.length))
                                + '"><summary>势力关系网（' + esc(String(names9.length)) + ' 家 · ' + esc(String(edges9.length)) + ' 条连线）</summary>';
                            html += '<div class="ls-hint">只画关系文本里**真的写到**的连线；不判敌友（面板只陈列，原句附在边上）。'
                                + '匹配是字面子串，名字互为子串时会误连 —— 这是已知边界。</div>';
                            if (!edges9.length) {
                                html += '<div class="ls-hint">没有可画的边 —— 不是「没有势力」（上面那一栏有 '
                                    + esc(String(names9.length)) + ' 家），是这些势力的「对外关系」列还没写。 </div>';
                            } else {
                                for (let e10 = 0; e10 < edges9.length; e10++) {
                                    html += '<div class="ls-item" data-faction-edge="' + escAttr(edges9[e10].from) + '>' + escAttr(edges9[e10].to) + '">'
                                        + '<div class="ls-item-meta">' + esc(edges9[e10].from) + ' 提到 ' + esc(edges9[e10].to) + '</div>'
                                        + '<div class="ls-item-text">' + esc(edges9[e10].why) + '</div></div>';
                                }
                            }
                            if (lonely9.length) {
                                html += '<div class="ls-hint">没有任何连线被写到的势力：' + esc(lonely9.join('、'))
                                    + '（不是「没有关系」，是这一列还空着）。</div>';
                            }
                            html += '</details>';
                        }
                    }
                    /* [P1-8] 事件双轴：楼层轴（唯一的硬轴）+ 剧情时间轴（原文写了才有）。
                     *   为什么不按剧情时间排序：中文纪年与「三年后」这类相对时间**没有可比较的序**，
                     *     强行排序会假装知道先后 —— 那是编造，不是渲染。所以日期轴只做「原样照抄 + 按楼层序陈列」，
                     *     先后一律以楼层为准。
                     *   缺日期的事件单列计数，不当成「没有事件」。 */
                    {
                        const ev8 = (dState.rows.event && typeof dState.rows.event === 'object') ? dState.rows.event : {};
                        const ids8 = Object.keys(ev8);
                        if (ids8.length) {
                            const list8 = [];
                            for (let i9 = 0; i9 < ids8.length; i9++) {
                                const row8 = ev8[ids8[i9]] || {};
                                const f8 = (row8.fields && typeof row8.fields === 'object') ? row8.fields : {};
                                const fld8 = Number(f8.floor);
                                list8.push({
                                    id: String(ids8[i9]),
                                    title: String(f8.title || ids8[i9]),
                                    date: String(f8.story_date || '').trim(),
                                    floor: Number.isFinite(fld8) && fld8 > 0 ? fld8 : (Number(row8.firstFloor) || 0)
                                });
                            }
                            const byFloor8 = list8.slice().sort((x8, y8) => x8.floor - y8.floor);
                            const dated8 = byFloor8.filter((x8) => !!x8.date);
                            html += '<details class="ls-group" data-event-axis="' + escAttr(String(byFloor8.length) + ':' + String(dated8.length))
                                + '"><summary>事件双轴（共 ' + esc(String(byFloor8.length)) + ' 条 · 有剧情时间 '
                                + esc(String(dated8.length)) + ' 条）</summary>';
                            html += '<div class="ls-hint">楼层是硬轴：先后一律按楼层。剧情时间只按原文照抄，本面板不替你排先后'
                                + '（中文纪年与「三年后」没有可比较的序，硬排就是编造）。</div>';
                            for (let i10 = 0; i10 < byFloor8.length; i10++) {
                                html += '<div class="ls-item" data-event-floor="' + escAttr(String(byFloor8[i10].floor)) + '">'
                                    + '<div class="ls-item-meta">第 ' + esc(String(byFloor8[i10].floor || 0)) + ' 楼'
                                    + (byFloor8[i10].date ? (' · 剧情时间：' + esc(byFloor8[i10].date)) : ' · 没有写剧情时间')
                                    + '</div><div class="ls-item-text">' + esc(byFloor8[i10].title) + '</div></div>';
                            }
                            if (byFloor8.length > dated8.length) {
                                html += '<div class="ls-hint">其中 ' + esc(String(byFloor8.length - dated8.length))
                                    + ' 条只有楼层、没有剧情时间 —— 不是「没有发生时间」，是原文没写。</div>';
                            }
                            html += '</details>';
                        }
                    }
                    /* [P1-7] 缺口工作台：schema 声明了、但这一行**没有值**的列 —— 逐行点名、按档分层。
                     *   为什么分核心/扩展两档：核心列（rank 1）空着说明抽取漏了；
                     *     扩展列（rank 2）空着本来就是常态。混成一个数会让人把常态当事故。
                     *   诚实边界：只报「空着」，不猜「该不该有」—— 哪些列必填是 schema 的事，不是面板的事。 */
                    {
                        const S7 = (window.LonShaDossierSchema && typeof window.LonShaDossierSchema.columns === 'function')
                            ? window.LonShaDossierSchema : null;
                        let core7 = 0, ext7 = 0, rows7 = 0;
                        const gap7 = [];
                        for (let i7 = 0; i7 < D_KINDS.length; i7++) {
                            const k7 = D_KINDS[i7];
                            const b7 = (dState.rows[k7] && typeof dState.rows[k7] === 'object') ? dState.rows[k7] : {};
                            const ids7 = Object.keys(b7);
                            const cols7 = S7 ? S7.columns(k7) : [];
                            for (let a7 = 0; a7 < ids7.length; a7++) {
                                const id7 = ids7[a7];
                                const row7 = b7[id7] || {};
                                const f7 = (row7.fields && typeof row7.fields === 'object') ? row7.fields : {};
                                rows7 += 1;
                                for (let c7 = 0; c7 < cols7.length; c7++) {
                                    const v7 = f7[cols7[c7].key];
                                    if (v7 !== undefined && v7 !== null && String(v7).trim() !== '') continue;
                                    const isCore7 = (cols7[c7].rank === undefined) ? true : (cols7[c7].rank === 1);
                                    if (isCore7) core7 += 1; else ext7 += 1;
                                    gap7.push({
                                        kind: k7, id: id7,
                                        label: String(cols7[c7].label || cols7[c7].key),
                                        core: isCore7
                                    });
                                }
                            }
                        }
                        const GAP_SHOW = 40;
                        html += '<details class="ls-group" data-dossier-gaps="' + escAttr(String(core7) + ':' + String(ext7))
                            + '" data-dossier-gap-rows="' + escAttr(String(rows7)) + '">'
                            + '<summary>缺口工作台（核心空 ' + esc(String(core7)) + ' 处 / 扩展空 ' + esc(String(ext7)) + ' 处）</summary>';
                        if (!rows7) {
                            html += '<div class="ls-hint">还没有任何一行可以检查 —— 这是「没有行」，不是「没有缺口」。</div>';
                        } else if (!gap7.length) {
                            html += '<div class="ls-hint">没有空列 —— ' + esc(String(rows7)) + ' 行都填满了。'
                                + '（这只说明列都填了，不说明填得对。）</div>';
                        } else {
                            if (core7) {
                                html += '<div class="ls-hint">核心列空着 = 抽取漏了（schema 的 rank 1 列）；扩展列空着是常态。</div>';
                            }
                            for (let i8 = 0; i8 < gap7.length && i8 < GAP_SHOW; i8++) {
                                html += '<div class="ls-item" data-gap-core="' + escAttr(gap7[i8].core ? '1' : '0') + '">'
                                    + '<div class="ls-item-meta">' + esc(D_LABEL[gap7[i8].kind] || String(gap7[i8].kind))
                                    + ' · ' + esc(gap7[i8].id) + '</div>'
                                    + '<div class="ls-item-text">' + esc(gap7[i8].label) + ' 空着</div></div>';
                            }
                            if (gap7.length > GAP_SHOW) {
                                OMIT12.gaps = gap7.length - GAP_SHOW;
                                html += '<div class="ls-hint">另有 ' + esc(String(gap7.length - GAP_SHOW))
                                    + ' 处没显示（只列前 ' + esc(String(GAP_SHOW)) + ' 处）。</div>';
                            }
                        }
                        html += '</details>';
                    }
                    /* [P1-13] 注入回执：模型**上一次实际看到**的档案块（不是「档案里有什么」）。
                     *   为什么这一面最值得做：v3.490 之前的档案整条链对玩家是黑箱 ——
                     *     内核算得再准，玩家看不见「模型到底吃到了几条、被预算裁了几条」，
                     *     就只能凭猜判断「它为什么忘了我」。回执把这一格照亮。
                     *   数据源单一：eng._dossierInjectRead（注入面自己写的回执），本面板不重算、不推测。
                     *   深链：每一类给一个跳转键，点了要能滚到并展开对应分栏（不是一个装饰按钮）。 */
                    {
                        const ir13 = (eng && eng._dossierInjectRead && typeof eng._dossierInjectRead === 'object')
                            ? eng._dossierInjectRead : null;
                        html += '<details class="ls-group" data-dossier-inject="' + escAttr(ir13 ? '1' : '0')
                            + '"><summary>注入回执（模型上一次看到什么）</summary>';
                        if (!ir13) {
                            html += '<div class="ls-hint">这本书还没有注入过档案块 —— 这**不是**「没有档案」：'
                                + '可能档案此刻是空的，也可能注入链还没走到这一步。</div>';
                        } else {
                            html += '<div class="ls-hint">楼层 ' + esc(String(ir13.floor === null || ir13.floor === undefined ? '?' : ir13.floor))
                                + ' · ' + esc(String(ir13.chars || 0)) + '/' + esc(String(ir13.budget || 0)) + ' 字'
                                + ' · 收录 ' + esc(String(ir13.included || 0)) + ' 条'
                                + ' · 因预算裁掉 ' + esc(String(ir13.dropped || 0)) + ' 条</div>';
                            const bk13 = (ir13.byKind && typeof ir13.byKind === 'object') ? ir13.byKind : {};
                            const dk13 = (ir13.droppedByKind && typeof ir13.droppedByKind === 'object') ? ir13.droppedByKind : {};
                            for (let i18 = 0; i18 < D_KINDS.length; i18++) {
                                const k18 = D_KINDS[i18];
                                const n18 = Number(bk13[k18]) || 0;
                                const d18 = Number(dk13[k18]) || 0;
                                if (!n18 && !d18) continue;
                                html += '<div class="ls-item" data-inject-kind="' + escAttr(k18) + '">'
                                    + '<div class="ls-item-meta">' + esc(D_LABEL[k18] || k18) + ' · 收录 ' + esc(String(n18))
                                    + ' 条' + (d18 ? (' · 裁掉 ' + esc(String(d18)) + ' 条') : '')
                                    + '</div><div class="ls-item-text">'
                                    + '<button class="ls-btn ls-btn-sm" type="button" data-dossier-jump="' + escAttr(k18) + '">'
                                    + '跳到这一栏</button></div></div>';
                            }
                            if (!ir13.dropped) {
                                html += '<div class="ls-hint">这一轮没有因为预算裁掉条目（收录的是全量）。</div>';
                            }
                            if (Array.isArray(ir13.focus) && ir13.focus.length) {
                                html += '<div class="ls-hint">本轮焦点（排序优先）：' + esc(ir13.focus.join('、')) + '</div>';
                            }
                            html += '<div class="ls-hint">回执只说明「模型吃到了什么」，不说明「它有没有读懂」—— 后者本面板判不了。</div>';
                        }
                        html += '</details>';
                    }
                    const missing = dRead.kinds.filter((x) => x.count === 0).map((x) => x.label);
                    if (missing.length) {
                        html += '<div class="ls-hint">还没有：' + esc(missing.join('、')) + '（不是「不支持」，是这几类暂时没抽到）。</div>';
                    }
                    html += '</div>';
                    body = dSearchBar + html;
                    /* [P1-5] 档案检索：只在这份档案里找字，**不跨账**（跨账是 P2-1 的事）。
                     *   三条口径：
                     *     (1) 命中按「类型 -> 条目 -> 列」的原序输出，不排序、不加权（排序会假装自己懂相关性）；
                     *     (2) 零命中与「档案空」不同形 —— 零命中说的是「这词没出现」，不是「没有档案」；
                     *     (3) 空查询不输出命中块 —— 否则「没搜」会被读成「全部命中」。
                     *   只读：本块不改 state、不写配置。 */
                    if (Q5) {
                        const ql = Q5.toLowerCase();
                        const hits = [];
                        for (let i5 = 0; i5 < D_KINDS.length; i5++) {
                            const k5 = D_KINDS[i5];
                            const b5 = (dState.rows[k5] && typeof dState.rows[k5] === 'object') ? dState.rows[k5] : {};
                            const ids5 = Object.keys(b5);
                            const cols5 = (window.LonShaDossierSchema && typeof window.LonShaDossierSchema.columns === 'function')
                                ? window.LonShaDossierSchema.columns(k5) : [];
                            for (let a5 = 0; a5 < ids5.length; a5++) {
                                const id5 = ids5[a5];
                                const row5 = b5[id5] || {};
                                const f5 = (row5.fields && typeof row5.fields === 'object') ? row5.fields : {};
                                if (String(id5).toLowerCase().indexOf(ql) >= 0) {
                                    hits.push({ kind: k5, id: id5, col: '（条目名）', val: String(id5) });
                                }
                                for (let b5i = 0; b5i < cols5.length; b5i++) {
                                    const ck5 = cols5[b5i].key;
                                    const cv5 = f5[ck5];
                                    if (cv5 === undefined || cv5 === null) continue;
                                    if (String(cv5).toLowerCase().indexOf(ql) >= 0) {
                                        hits.push({ kind: k5, id: id5, col: String(cols5[b5i].label || ck5), val: String(cv5) });
                                    }
                                }
                                /* 列定义之外的字段也要搜得到：抽取器写进来的键可能比 schema 多，
                                 *   只搜 schema 会让「明明写进去了却搜不到」。 */
                                const ek5 = Object.keys(f5);
                                for (let c5 = 0; c5 < ek5.length; c5++) {
                                    let declared = false;
                                    for (let d5 = 0; d5 < cols5.length; d5++) { if (cols5[d5].key === ek5[c5]) { declared = true; break; } }
                                    if (declared) continue;
                                    const ev5 = f5[ek5[c5]];
                                    if (ev5 === undefined || ev5 === null || ev5 === '') continue;
                                    if (String(ev5).toLowerCase().indexOf(ql) >= 0) {
                                        hits.push({ kind: k5, id: id5, col: ek5[c5], val: String(ev5) });
                                    }
                                }
                            }
                        }
                        body += '<details class="ls-group" data-dossier-hits="' + escAttr(String(hits.length))
                            + '" data-dossier-q="' + escAttr(Q5) + '"><summary>检索「' + esc(Q5) + '」：命中 '
                            + esc(String(hits.length)) + ' 处</summary>';
                        if (!hits.length) {
                            body += '<div class="ls-hint">0 命中 —— 档案里没有出现这个词（不是「档案是空的」；档案本体在上面那一栏）。</div>';
                        } else {
                            const HIT_SHOW = 40;
                            for (let h5 = 0; h5 < hits.length && h5 < HIT_SHOW; h5++) {
                                body += '<div class="ls-item"><div class="ls-item-meta">'
                                    + esc(D_LABEL[hits[h5].kind] || String(hits[h5].kind)) + ' · ' + esc(hits[h5].id)
                                    + ' · ' + esc(hits[h5].col) + '</div><div class="ls-item-text">'
                                    + esc(hits[h5].val) + '</div></div>';
                            }
                            if (hits.length > HIT_SHOW) {
                                OMIT12.hits = hits.length - HIT_SHOW;
                                body += '<div class="ls-hint">另有 ' + esc(String(hits.length - HIT_SHOW))
                                    + ' 处没显示（只列前 ' + esc(String(HIT_SHOW)) + ' 处）。</div>';
                            }
                        }
                        body += '</details>';
                    }

                }
            }
                    /* [P1-4] 档案变更史：抽取器**怎么改过**这份档案（不是剧情史）。
                     *   诚实边界 1：history 有上限，滚出去的条数**不可知** —— 不猜，只报「已达上限」。
                     *   诚实边界 2：老档 / 未写过没有 history 字段就报「这份存档没记变更」，
                     *              绝不当成「从没改过」（那是把「没记录」读成「没发生」）。
                     *   只读：本面板不回放、不改写、不按这条链重算任何事实。
                     *   取数：本块与秘密块一样站在 dossier 分支**之外**（档案空也要能看历史），
                     *        所以自己取一次 state，不借用分支内的 dState。 */
                    const P4_ST = eng ? eng._dossierState : null;
                    if (P4_ST) {
                        const HIS = Array.isArray(P4_ST.history) ? P4_ST.history : null;
                        if (HIS) {
                            const HIS_SHOW = 20;
                            const hisTotal = HIS.length;
                            const hisList = HIS.slice(Math.max(0, hisTotal - HIS_SHOW)).reverse();
                            const KIND_LABEL = { character: '人物', location: '地点', faction: '势力', item: '物品', event: '事件', chronicle: '编年' };
                            body += '<details class="ls-group" data-dossier-history="' + escAttr(String(hisTotal)) + '">'
                                + '<summary>档案变更史（' + esc(String(hisTotal)) + ' 条）</summary>';
                            if (!hisTotal) {
                                body += '<div class="ls-hint">还没有变更记录 —— 这套档案是一次写成的，或改写都发生在记录上限之前。</div>';
                            } else {
                                for (let i = 0; i < hisList.length; i++) {
                                    const h = hisList[i] || {};
                                    const opLabel = h.op === 'clear' ? '清空' : (h.op === 'merge' ? '两行合一' : (h.op === 'remove' ? '整行删除' : '改写'));
                                    const colLabel = h.op === 'merge' ? '（合并去向）' : (h.op === 'remove' ? '（删除理由）' : String(h.key || '?'));
                                    const kindLabel = KIND_LABEL[h.kind] || String(h.kind || '?');
                                    body += '<div class="ls-item" data-his-op="' + escAttr(String(h.op || '')) + '">'
                                        + '<div class="ls-item-meta">楼层 ' + esc(String(h.floor || 0)) + ' · ' + esc(kindLabel) + ' · ' + esc(opLabel) + ' · ' + esc(colLabel) + '</div>'
                                        + '<div class="ls-item-text">' + esc(String(h.id || '?')) + '：'
                                        + esc(String(h.from || '（空）')) + ' -> ' + esc(String(h.to || '（空）')) + '</div></div>';
                                }
                                if (hisTotal > hisList.length) {
                                    OMIT12.history = hisTotal - hisList.length;
                                    body += '<div class="ls-hint">另有 ' + esc(String(hisTotal - hisList.length))
                                        + ' 条更早的没显示（这里只列最近 ' + esc(String(HIS_SHOW)) + ' 条）。</div>';
                                }
                                body += '<div class="ls-hint">这是「抽取器怎么改过这份档案」，不是剧情史；超出记录上限滚出去的条数不可知，不猜。</div>';
                            }
                            body += '</details>';
                        } else {
                            body += '<details class="ls-group" data-dossier-history="absent"><summary>档案变更史（没记录）</summary>'
                                + '<div class="ls-hint">这份存档没有变更史字段（老档，或还没被抽取器写过）—— 「没记」不等于「从没改过」。</div></details>';
                        }
                    }
                    /* [P1-12] 本页省略台账（集中一处）：把各块的显示上限汇总成一段可读完的话。
                     *   三条口径：
                     *     (1) 省略是**上限**造成的，不是数据缺失 —— 两件事必须分开说；
                     *     (2) 一处都没有时说「本页没有省略」，否则「没看到台账」会被读成「省略了但没说」；
                     *     (3) 只读：不改 state、不改各块自己的文案（各块继续如实报自己的数）。 */
                    {
                        const keys12 = Object.keys(OMIT12);
                        const LBL12 = { history: '变更史', hits: '检索命中', gaps: '缺口' };
                        body += '<details class="ls-group" data-dossier-omission="' + escAttr(String(keys12.length)) + '">'
                            + '<summary>本页省略台账（' + esc(String(keys12.length)) + ' 处）</summary>';
                        if (!keys12.length) {
                            body += '<div class="ls-hint">本页没有省略 —— 每一块列的都是全量。</div>';
                        } else {
                            for (let i17 = 0; i17 < keys12.length; i17++) {
                                body += '<div class="ls-item">'
                                    + '<div class="ls-item-text">' + esc(LBL12[keys12[i17]] || keys12[i17]) + '：'
                                    + esc(String(OMIT12[keys12[i17]])) + ' 条/处没显示</div></div>';
                            }
                            body += '<div class="ls-hint">这些是**显示上限**造成的省略，不是数据缺失。'
                                + '想看全量请用「导出 Markdown」（导出不受面板上限影响）。</div>';
                        }
                        body += '</details>';
                    }
                    /* [P1-3] 秘密边界：只回答「谁知道 / 谁不知道」。
                     *   红线：不知情的那一侧**一个字符都不带**（连标题都不给，标题往往就是秘密本身）。
                     *   判定一律调 secret-ledger 的 knowledgeOf（三态单一真源），面板不另写一套「该不该给他看」。
                     *   fail-closed：当前没有说话人，或秘密模块没装上，就**一条正文都不展开**，只报计数。 */
                    const SEC = (eng && eng.worldProg && eng.worldProg.secretLedger) ? eng.worldProg.secretLedger : null;
                    const secItems = (SEC && Array.isArray(SEC.items)) ? SEC.items : null;
                    if (secItems && secItems.length) {
                        const secViewer = String((eng && eng._currentSpeaker) || '').trim();
                        const SEC_API = window.LonShaSecretLedger || null;
                        const secCounts = { knower: 0, listed: 0, undecided: 0 };
                        const secKnown = [];
                        for (let i = 0; i < secItems.length; i++) {
                            const it = secItems[i] || {};
                            const k = (SEC_API && typeof SEC_API.knowledgeOf === 'function')
                                ? SEC_API.knowledgeOf(it, secViewer)
                                : 'unlisted';
                            if (k === 'knower' && secViewer) {
                                secCounts.knower += 1;
                                secKnown.push({ id: String(it.id || ''), body: String(it.secret || '') });
                            } else if (k === 'listed') {
                                secCounts.listed += 1;
                            } else {
                                secCounts.undecided += 1;
                            }
                        }
                        body += '<details class="ls-group" data-secret-board="1" data-secret-viewer="' + escAttr(secViewer)
                            + '" data-secret-knower="' + escAttr(String(secCounts.knower))
                            + '" data-secret-withheld="' + escAttr(String(secCounts.listed))
                            + '" data-secret-undecided="' + escAttr(String(secCounts.undecided)) + '">'
                            + '<summary>秘密边界（' + esc(String(secItems.length)) + ' 条）</summary>';
                        if (!secViewer) {
                            body += '<div class="ls-hint">当前没有说话人，所以一条秘密正文都不展开 —— 这不是「没有秘密」。</div>';
                        } else if (secCounts.knower) {
                            body += '<div class="ls-hint">' + esc(secViewer) + ' 已知情 ' + esc(String(secCounts.knower)) + ' 条：</div>';
                            for (let i = 0; i < secKnown.length; i++) {
                                body += '<div class="ls-item" data-secret-id="' + escAttr(secKnown[i].id) + '">'
                                    + '<div class="ls-item-text">' + esc(secKnown[i].body || '（这条没有正文）') + '</div></div>';
                            }
                        } else {
                            body += '<div class="ls-hint">' + esc(secViewer) + ' 目前没有一条在册的知情秘密。</div>';
                        }
                        if (secCounts.listed) {
                            body += '<div class="ls-hint" data-secret-withheld-line="1">另有 ' + esc(String(secCounts.listed))
                                + ' 条有知情名单、但不在你名下 —— 这里只报条数，不报内容。</div>';
                        }
                        if (secCounts.undecided) {
                            body += '<div class="ls-hint" data-secret-undecided-line="1">还有 ' + esc(String(secCounts.undecided))
                                + ' 条判不了（条目根本没给知情名单）—— 单独一档，不当成「你都不知道」。</div>';
                        }
                        body += '<div class="ls-hint">判定来自秘密账本的 knowledgeOf（三态），面板不另写第二套谁该知道的规则。</div></details>';
                    }
            if (viewType === 'summaries') {
                title = '摘要列表';
                const list = faceRead(() => (s.summary ? '' : '摘要服务缺席'), () => s.summary.summaries);
                // [v3.74] B2: 手动补摘输入框（柏宝书：任意楼层单独补摘）
                const addForm = `<div style="display:flex;gap:6px;margin:8px 0;">
                    <input id="ls-ms-floor" type="number" placeholder="楼层" min="0" style="width:70px;padding:6px 8px;border:1px solid var(--ls-line-strong);border-radius:6px;background:var(--ls-bg-1);color:var(--ls-text);font-size:13px;" />
                    <input id="ls-ms-text" type="text" placeholder="手动补摘：该楼剧情一句话…" style="flex:1;padding:6px 8px;border:1px solid var(--ls-line-strong);border-radius:6px;background:var(--ls-bg-1);color:var(--ls-text);font-size:13px;" />
                    <button id="ls-ms-add" class="ls-btn" style="padding:6px 14px;">+ 补摘</button>
                    <button id="ls-ms-complete" class="ls-btn" style="padding:6px 14px;background-color:var(--ls-line-strong)!important;background-image:none!important;" title="扫描缺失楼层并批量 LLM 补齐（每批最多 5 楼）"><i class="ls-ico" data-i="wrench" aria-hidden="true"></i>批量补齐</button>
                </div>
                <div style="display:flex;gap:6px;margin:0 0 8px 0;">
                    <input id="ls-omit-floor" type="number" placeholder="楼层" min="0" style="width:70px;padding:6px 8px;border:1px solid var(--ls-line-strong);border-radius:6px;background:var(--ls-bg-1);color:var(--ls-text);font-size:13px;" />
                    <button id="ls-omit-mark" class="ls-btn" style="padding:6px 14px;background-color:var(--ls-bg-3)!important;background-image:none!important;" title="将该楼排除出记忆系统（小剧场/玩梗楼用，可取消）"><i class="ls-ico" data-i="film" aria-hidden="true"></i>标记番外</button>
                    <button id="ls-omit-unmark" class="ls-btn" style="padding:6px 14px;background-color:var(--ls-bg-3)!important;background-image:none!important;" title="取消番外标记，恢复该楼记忆处理"><i class="ls-ico" data-i="undo" aria-hidden="true"></i>取消番外</button>
                </div><div class="ls-hint" style="font-size:11px;color:var(--ls-text-3);margin:4px 0;"><i class="ls-ico" data-i="lightbulb" data-tone="info" aria-hidden="true"></i>若正文出现 &lt;bbs_start&gt;/&lt;bbs_end&gt; 标签原文，可在酒馆设置<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="至"></i>正则中添加隐藏规则（Find: /&lt;bbs_(start|end)&gt;[\s\S]*?&lt;\/bbs_(start|end)&gt;/g, Replace: 空白），标签仍会保留在底层数据供记忆系统使用。</div>`;
                body = addForm + (list.length === 0 ? faceHTML('去聊几句，AI 回复后会自动生成。') :
                    list.slice().reverse().map(m => `
                        <div class="ls-item ls-clickable" data-opkind="summary" data-opid="${escAttr(String(m.floor))}">
                            <div class="ls-item-meta">楼层 ${m.floor ?? '?'} · ${fmtTime(m.timestamp)}</div>
                            <div class="ls-item-text">${esc(m.text)}</div>
                        </div>`).join(''));
            }
            else if (viewType === 'diaries') {
                title = '角色日记';
                const diaries = faceRead(() => (s.diary ? '' : '日记服务缺席'), () => s.diary.diaries);
                const names = Object.keys(diaries);
                body = names.length === 0 ? faceHTML('提取到角色后会自动撰写。') :
                    names.map(name => `
                        <div class="ls-group">
                            <div class="ls-group-title"><i class="ls-ico" data-i="book-closed" aria-hidden="true"></i>${esc(name)} (${diaries[name].length} 篇)</div>
                            ${diaries[name].slice(-10).reverse().map(d => `
                                <div class="ls-item">
                                    <div class="ls-item-meta">楼层 ${d.floor ?? '?'} · ${fmtTime(d.timestamp)}</div>
                                    <div class="ls-item-text">${esc(d.text)}</div>
                                </div>`).join('')}
                        </div>`).join('');
            }
            else if (viewType === 'graph') {
                title = '图谱节点';
                const nodes = faceRead(() => (s.graph ? '' : '图谱服务缺席'), () => Array.from(s.graph.nodes.values()));
                body = nodes.length === 0 ? faceHTML('图谱节点在提取到人物/地点后自动生成。') :
                    nodes.map(n => `
                        <div class="ls-item">
                            <div class="ls-item-meta">${esc(n.type || '未知类型')} · ${fmtTime(n.timestamp)}</div>
                            <div class="ls-item-text"><b>${esc(n.name)}</b>${n.data?.description ? ' — ' + esc(n.data.description) : ''}</div>
                        </div>`).join('');
            }
            else if (viewType === 'povs') {
                /* ===== [v3.439.0 · L13-X3] 视角投影面（povs）=====
                 * 修前实现（自现场，不是推测）：这一视图是一个**名单**——
                 *   谁的私密心声、第几楼、触发几次，它答的是「记过什么」。
                 *   作者真要问的是另一问：「换这个人的眼睛看这一轮，他会知道哪些、
                 *   不知道哪些、以为什么？」—— 旧面答不了，只能一个个去查轨迹。
                 *
                 * 三条不可退让的纪律（判据 B 组逐条锁，见 tests/v3439）：
                 *   ① **未选视角就不报档** —— 先给可选名单，不把「挑一个人看」偷偷变成「混所有人」；
                 *   ② **盲档绝不渲染正文** —— 只报存在性与依据；正文的遮蔽在**内核行构造时**
                 *      已完成，面板这里**不重做一遍剥离**（另解一遍就是第二份实现，
                 *      而且两份一定会漂移）—— 故这里只确认 row.masked，再预防性地把
                 *      非位串挡在渲染前，双重保险；
                 *   ③ **五档不同形** —— 标签与颜色逐档区分，「判不了」不装成「他不知道」。
                 */
                title = '视角投影 · 换一双眼睛看这一轮';
                /* [v3.439.0 自纠 · W7 B/C 两档当场抓到] 本视图原来自己判可用性、自己拼文案，
                 *   于是绕过了 O3 那套 `data-ls-face` 三态 —— 后果是面板驱动门读不到这张面的态：
                 *     · 摘掉 `engine.pov` 时标记是 ""（把「没装上」读成了「没有」）；
                 *     · `engine.pov` 的取数抛错时标记也是 ""（把「取不到」读成了「暂无」）。
                 *   修法不是再补一套标记，而是**回到同一个 faceRead/faceHTML**（一份契约一份实现），
                 *   外层再套 `data-pov-state` 供 X3 自己的判据读（两种标记并存不冲突，
                 *   一个回答「这张面现在是什么态」，一个回答「投影走到哪一步」）。 */
                let povRead = null;
                /* 原始私密记忆（供「删除」这条既有动作仍有点得到的入口）。
                 *   [v3.439.0 自纠] X3 把本视图从「列名单」换成「用这个角色的眼睛看」之后，
                 *   原列表上那批 `data-opkind="pov"` 可点条目一起消失了 —— `_memOps('pov')` 的
                 *   删除分支还在，却再没有任何界面产得出它的宿主元素，即「建好不消费 = 功能级失效」。
                 *   v334 的静态锚点当场点名。修法不是把新面退回去，而是**两个都在**：
                 *   投影选择器在上（新面），原始条目折叠在下（旧动作的入口）。 */
                let povRawList = [];
                faceRead(() => (s.pov ? '' : '视角投影服务缺席'), () => {
                    /* 在 read 之内**真读一次** `s.pov`：底层存储读失败时就在这里炸，
                     *   由 faceRead 收口成 failed（带重试），绝不把异常扔给宿主。 */
                    void s.pov;
                    povRawList = (s.pov && Array.isArray(s.pov.povs)) ? s.pov.povs : [];
                    if (typeof s.povProject !== 'function') { povRead = { ok: false, reason: 'host-method-missing' }; return []; }
                    try { povRead = s.povProject({}); } catch (e) { povRead = { ok: false, reason: 'thrown: ' + ((e && e.message) || e) }; }
                    return [];
                });
                const povFaceState = faceState.state;
                if (povFaceState === 'absent' || povFaceState === 'failed') {
                    const povTag = (povFaceState === 'failed') ? 'data-pov-state="failed"' : 'data-pov-state="absent"';
                    body = '<div ' + povTag + '>' + faceHTML('这一面靠 pov-projection.js 与三本账（私密心声 / 秘密账 / 知识轨迹）。')
                        + '<div style="font-size:11px;color:var(--ls-text-3);margin-top:2px;">这不是「他什么都不知道」—— 「面不在」与「他确实不知道」是两个结论。</div></div>';
                } else if (!povRead || povRead.ok !== true) {
                    /* 面在、但宿主这一调用没成功（方法缺 / 抛错）—— 仍然不许与「空」同形。 */
                    body = '<div data-pov-state="absent" data-pov-why="' + escAttr(String((povRead && povRead.reason) || 'unknown')) + '">'
                        + '<div class="ls-hint"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>视角投影面不可用（不是「他什么都不知道」）：' + esc((povRead && povRead.reason) || 'unknown') + '</div>'
                        + '<div style="font-size:11px;color:var(--ls-text-3);margin-top:2px;">这不是「他什么都不知道」—— 「面不在」与「他确实不知道」是两个结论。</div></div>';
                } else if (!povRead.viewers || povRead.viewers.length === 0) {
                    body = '<div data-pov-state="empty">' + faceHTML('三本账里还没有任何角色。提取到角色内心/秘密后，这里会出现可选的视角。') + '</div>';
                } else {
                    const vList = povRead.viewers.map((v) =>
                        `<button class="ls-btn ls-btn-sm" data-pov-pick="${escAttr(v)}" style="margin:2px 4px 2px 0;padding:2px 8px;font-size:11px;">${esc(v)}</button>`
                    ).join('');
                    body = '<div class="ls-hint" data-pov-state="pick" style="margin-bottom:6px;">'
                        + '选一个角色，看他此刻知道哪些、不知道哪些、以为什么。'
                        + '同一件事在不同人眼里本就不同形。</div>'
                        + `<div data-pov-viewers="1" style="margin-bottom:8px;">${vList}</div>`
                        + '<div id="ls-pov-result"></div>';
                }
                /* 原始私密记忆：**只在真有条目时**挂，且措辞点明「这里能删」——
                 *   空列表不挂（不造假空壳），读不到也不挂（那是上面的 absent/failed 面在答）。 */
                if (povRawList.length) {
                    body += '<details class="ls-item" style="margin-top:10px;" data-pov-raw="1">'
                        + '<summary style="cursor:pointer;font-size:12px;color:var(--ls-text-3);">'
                        + '<i class="ls-ico" data-i="download" aria-hidden="true"></i>原始私密记忆 · ' + povRawList.length + ' 条（点条目可删除）</summary>'
                        + povRawList.slice().reverse().map((p) => (
                            '<div class="ls-item ls-clickable" data-opkind="pov" data-opid="' + escAttr(String(p.id)) + '">'
                            + '<div class="ls-item-meta"><b>' + esc(p.owner) + '</b> · 楼层 ' + (p.floor ?? '?')
                            + ' · 触发' + (p.count || 1) + '次</div>'
                            + '<div class="ls-item-text">' + esc(p.content) + '</div></div>'
                        )).join('')
                        + '</details>';
                }
            }
            else if (viewType === 'timeline') {
                title = '剧情时间线';
                const tl = faceRead(() => (s.timeline ? '' : '时间线服务缺席'), () => s.timeline.entries || []);
                const lineageHeader = `<div class="ls-hint" style="margin-bottom:8px;display:flex;gap:6px;align-items:center;">`
                    + `<span>挑一条记忆看沿革:</span>`
                    + `<input class="ls-input ls-input-sm" id="ls-tl-lineage-id" placeholder="条目 ID 或点击条目" style="flex:1;max-width:220px;">`
                    + `<button class="ls-btn ls-btn-sm" id="ls-tl-lineage-btn"><i class="ls-ico" data-i="doc" aria-hidden="true"></i>查看沿革</button>`
                    + `</div>`;
                body = lineageHeader + (tl.length === 0 ? faceHTML('剧情中出现明确日期时会自动记录。') :
                    tl.slice().reverse().map(e => `
                        <div class="ls-item ls-clickable" data-opkind="timeline" data-opid="${escAttr(e.id)}">
                            <div class="ls-item-meta"><b>${esc(e.date)}</b> · 楼层 ${e.floor ?? '?'} · <i class="ls-ico" data-i="star" aria-hidden="true"></i>${e.importance || 5}${e.characters?.length ? ' · ' + esc(e.characters.join('、')) : ''} · <a href="javascript:void(0)" class="ls-lineage-link" data-lid="${escAttr(e.id)}" style="color:var(--ls-accent);text-decoration:none;"><i class="ls-ico" data-i="doc" aria-hidden="true"></i>沿革</a></div>
                            <div class="ls-item-text">${esc(e.text)}</div>
                        </div>`).join(''));
            }
            else if (viewType === 'volumes') {
                title = '卷摘要（高层剧情概括）';
                const vols = faceRead(() => (s.summary ? '' : '摘要服务缺席（卷摘要由它折叠产出）'), () => s.summary.volumes || []);
                body = vols.length === 0 ? faceHTML('活跃摘要超过阈值后会自动折叠生成。') :
                    vols.slice().reverse().map(v => `
                        <div class="ls-item">
                            <div class="ls-item-meta"><b>卷 ${v.floorStart ?? '?'}-${v.floorEnd ?? '?'}</b> · ${v.count || 0}条合并</div>
                            <div class="ls-item-text">${esc(v.text)}</div>
                        </div>`).join('');
            }
            else if (viewType === 'status') {
                title = '角色状态 + 待办与履约';
                const chars = s.status?.characters || {};
                const names = Object.keys(chars);
                let charHtml = names.length === 0 ? '<div class="ls-hint">暂无角色状态。聊几句后 LLM 会自动提取数值变化。</div>' :
                    names.map(n => {
                        const rec = chars[n];
                        const fields = Object.entries(rec.fields || {}).map(([k, v]) => `<span class="ls-item-text">${esc(k)}:${esc(String(v))}</span>`).join(' | ');
                        const todos = (rec.todos || []).map(t => `<div class="ls-item-text">· ${esc(t.date ? t.date + ' ' : '')}${esc(t.text)}</div>`).join('');
                        return `<div class="ls-group">
                            <div class="ls-group-title"><i class="ls-ico" data-i="chart" aria-hidden="true"></i>${esc(n)}</div>
                            <div class="ls-item">${fields || '<span class="ls-hint">无状态字段</span>'}</div>
                            ${todos ? `<div class="ls-item"><div class="ls-item-meta">待办</div>${todos}</div>` : ''}
                        </div>`;
                    }).join('');

                /* [v3.448.0 · 第十四期 L14-X4] 约定履约周期与单次实例工作台 */
                let commitHtml = '';
                try {
                    const commitState = (typeof s.commitmentInstanceState === 'function')
                        ? s.commitmentInstanceState()
                        : { ok: false, reason: 'host-method-missing' };
                    const lineText = (typeof s._commitmentInstanceLine === 'function')
                        ? String(s._commitmentInstanceLine() || '') : '';

                    if (!commitState || commitState.ok !== true) {
                        commitHtml = `<div class="ls-item" data-face="commitments" style="margin-top:12px;border-top:1px dashed var(--ls-border);padding-top:8px;">
                            <div class="ls-item-meta"><i class="ls-ico" data-i="people" aria-hidden="true"></i>约定履约与生命周期</div>
                            <div class="ls-item-text lsu-t-warn"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>约定履约面不可用 · ${esc(commitState?.reason || 'module-unavailable')}</div>
                        </div>`;
                    } else if (commitState.state === 'no-instances') {
                        commitHtml = `<div class="ls-item" data-face="commitments" style="margin-top:12px;border-top:1px dashed var(--ls-border);padding-top:8px;">
                            <div class="ls-item-meta"><i class="ls-ico" data-i="people" aria-hidden="true"></i>约定履约与生命周期 · <span>${esc(lineText)}</span></div>
                            <div class="ls-item-text" style="color:var(--ls-text-3);">暂无具体约定履约实例（约定生成单次实例、豁免或部分履约时在此跟踪）。</div>
                        </div>`;
                    } else {
                        const insts = commitState.instances || [];
                        const instRows = insts.map(inst => {
                            const badge = inst.status === 'overdue' ? '逾期' : (inst.status === 'partially_fulfilled' ? `部分(${Math.round(inst.completionRatio * 100)}%)` : (inst.status === 'waived' ? '本次豁免' : (inst.status === 'fulfilled' ? '完成' : '待办')));
                            const due = inst.dueFloor != null ? ` · 截止第${inst.dueFloor}楼` : '';
                            return `<div class="ls-item" style="margin-bottom:4px;">
                                <div class="ls-item-meta"><b>${esc(inst.actor)}<i class="ls-ico ls-ico-inline" data-i="swap" role="img" aria-label="与"></i>${esc(inst.counterpart)}</b> [${badge}] #${inst.sequence}${due}</div>
                                <div class="ls-item-text">${esc(inst.content)}</div>
                            </div>`;
                        }).join('');
                        commitHtml = `<div class="ls-group" data-face="commitments" style="margin-top:14px;border-top:1px dashed var(--ls-border);padding-top:8px;">
                            <div class="ls-group-title"><i class="ls-ico" data-i="people" aria-hidden="true"></i>约定履约与生命周期 · <span style="font-weight:400;color:var(--ls-text-3);font-size:11px;">${esc(lineText)}</span></div>
                            ${instRows}
                        </div>`;
                    }
                } catch (e) {
                    commitHtml = `<div class="ls-item lsu-t-warn">约定履约面板渲染异常: ${esc(e.message || String(e))}</div>`;
                }

                /* [v3.448.0 · 第十四期 L14-X9] 记忆回访日程工作台面板渲染 */
                let revisitHtml = '';
                try {
                    const revState = (typeof s.revisitScheduleState === 'function')
                        ? s.revisitScheduleState()
                        : { ok: false, reason: 'host-method-missing' };
                    const revLine = (typeof s._revisitScheduleLine === 'function')
                        ? String(s._revisitScheduleLine() || '') : '';
                    if (!revState || revState.ok !== true) {
                        revisitHtml = `<div class="ls-item" data-face="revisit-schedule" style="margin-top:12px;border-top:1px dashed var(--ls-border);padding-top:8px;">
                            <div class="ls-item-meta"><i class="ls-ico" data-i="calendar" aria-hidden="true"></i>记忆回访日程工作台</div>
                            <div class="ls-item-text lsu-t-warn"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>记忆回访工作台不可用 · ${esc(revState?.reason || 'module-unavailable')}</div>
                        </div>`;
                    } else if (revState.state === 'no-sessions') {
                        revisitHtml = `<div class="ls-item" data-face="revisit-schedule" style="margin-top:12px;border-top:1px dashed var(--ls-border);padding-top:8px;">
                            <div class="ls-item-meta"><i class="ls-ico" data-i="calendar" aria-hidden="true"></i>记忆回访日程工作台 · <span>${esc(revLine)}</span></div>
                            <div class="ls-item-text" style="color:var(--ls-text-3);">暂无已登记回访日程会话（主题序列回顾与纪念卡将在此呈现，不生成伪造事实）。</div>
                        </div>`;
                    } else {
                        const sess = revState.sessions || [];
                        const sessRows = sess.map(se => {
                            return `<div class="ls-item" style="margin-bottom:4px;">
                                <div class="ls-item-meta">会话「${esc(se.sessionId || '默认')}」· 待回访 ${esc(se.sequenceCount || 0)} 张 · 留存回执 ${esc(se.receiptCount || 0)} 笔</div>
                            </div>`;
                        }).join('');
                        revisitHtml = `<div class="ls-group" data-face="revisit-schedule" style="margin-top:14px;border-top:1px dashed var(--ls-border);padding-top:8px;">
                            <div class="ls-group-title"><i class="ls-ico" data-i="calendar" aria-hidden="true"></i>记忆回访日程工作台 · <span style="font-weight:400;color:var(--ls-text-3);font-size:11px;">${esc(revLine)}</span></div>
                            ${sessRows}
                            <div class="ls-hint" style="margin-top:4px;">口径：只读回顾有据记忆卡片，浏览与暂缓不产生事实，绝不代角色私自发言。</div>
                        </div>`;
                    }
                } catch (e) {
                    revisitHtml = `<div class="ls-item lsu-t-warn">记忆回访日程工作台渲染异常: ${esc(e.message || String(e))}</div>`;
                }

                body = charHtml + commitHtml + revisitHtml;
            }
            else if (viewType === 'protagonist') {
                title = '主角档案 + 生活小档案';
                const p = s.status?.protagonist || {};
                const pFields = ['gender', 'age', 'identity', 'appearance', 'outfit', 'condition'];
                const pLabels = { gender: '性别', age: '年龄', identity: '身份', appearance: '体貌', outfit: '当前着装', condition: '生理/伤病状况' };
                const pRows = pFields.map(k => `<div class="ls-item ls-clickable" data-opkind="protagonist_field" data-opid="${escAttr(k)}"><div class="ls-item-meta">${pLabels[k]}${p.floor ? ` · 第${p.floor}楼更新` : ''}</div><div class="ls-item-text">${esc(p[k]) || '<span class="ls-hint">未登记（点击编辑）</span>'}</div></div>`).join('');
                const lds = s.status?.lifeDetails || [];
                const tierName = { pinned: '置顶常驻', active: '常规', archive: '沉降' };
                let ldHtml = '';
                for (const tier of ['pinned', 'active', 'archive']) {
                    const group = lds.filter(d => (d.tier || 'active') === tier);
                    if (!group.length) continue;
                    ldHtml += `<div class="ls-group"><div class="ls-group-title">${tierName[tier]} (${group.length})</div>` +
                        group.map(d => `<div class="ls-item ls-clickable" data-opkind="life" data-opid="${escAttr(d.id)}"><div class="ls-item-meta">${d.floor ? `第${d.floor}楼` : '—'}${(d.anchors || []).length ? ' · ' + esc((d.anchors || []).slice(0, 4).join('/')) : ''}${d.until ? ' · 至 ' + esc(d.until) : ''}</div><div class="ls-item-text">${esc(d.text)}</div></div>`).join('') + '</div>';
                }
                                /* ===== [v3.440.0 · L13-X7] 习惯 / 成长证据分区（标题字面量只在下方 hgBlock 出现一次） ======
                 * 为什么要单独一块：`habitRepos` 只记「形成了什么习惯」，而「他凭什么是这个习惯、
                 *   什么时候失效」在 `growthBundles` 的四阶段证据里。两块账分开存、分开报。
                 * 三条纪律（与 L12-O4 / L13-O3 同口径）：
                 *   (1) **只显示有证据的**：证据列表只收 records 非空的束；
                 *   (2) 无证据 => `empty` 态（真的没有），不写「暂无习惯」这种安慰话 ——
                 *       安慰话会让「没记过」与「没有这个习惯」读起来一样；
                 *   (3) 成形但零证据的习惯**单列条数**（unproven），绝不并进证据列表 ——
                 *       并进去就等于让「形成了习惯」冒充「有据可查」。
                 * 本块**不新增任何写入口**：练习仍走 agencyContractAct('practice')。
                 * 不做「经验值 / 等级」类展示 —— 本仓纪律：不把成长做成数值条。
                 */
                /* 取数：**不走 faceRead 的列表语义**（那是有意给列表用的：抛错回落空数组，
                 *   于是「取数失败」与「模块缺席」在这里会同形，而本块必须把两件事分开报）。 */
                let hgRaw = null;
                try {
                    hgRaw = (typeof s.habitGrowthState === 'function')
                        ? s.habitGrowthState()
                        : { ok: false, reason: 'host-method-missing' };
                } catch (e) {
                    hgRaw = { ok: false, reason: 'thrown: ' + ((e && e.message) || 'unknown') };
                }
                const hg = (hgRaw && hgRaw.ok === true) ? hgRaw
                    : { ok: false, reason: (hgRaw && hgRaw.reason) || 'module-unavailable' };
                const stageName = (hg.stageLabels && typeof hg.stageLabels === 'object') ? hg.stageLabels : {};
                let hgHtml = '';
                if (hg.ok === true && (hg.groups || []).length) {
                    hgHtml = hg.groups.map((g) => {
                        const rows = (g.items || []).map((it) => {
                            const rev = it.status === 'needs_reverification';
                            const stageTxt = stageName[it.reachedStage] || it.reachedStage || '—';
                            const ev = (it.evidenceIds || []).length
                                ? '<div class="ls-item-text" style="font-size:11px;color:var(--ls-text-3);">凭据 ' + esc((it.evidenceIds || []).join('、')) + '</div>'
                                : '<div class="ls-item-text" style="font-size:11px;color:var(--ls-warn);">无凭据编号（只记了次数，回不到那一楼）</div>';
                            const latestTxt = (it.latest && it.latest.description)
                                ? '<div class="ls-item-text">最近一次：' + esc(it.latest.description)
                                    + (it.latest.contextCondition ? '（条件：' + esc(it.latest.contextCondition) + '）' : '') + '</div>'
                                : '';
                            return '<div class="ls-item" data-habit-key="' + escAttr(it.key) + '" data-habit-status="' + escAttr(it.status) + '">'
                                + '<div class="ls-item-meta">' + (rev ? '待复验（凭据被撤回，不再算已掌握）' : '有据')
                                + ' · 走到「' + esc(stageTxt) + '」 · ' + it.total + ' 条证迹</div>'
                                + '<div class="ls-item-text">' + esc(it.key || '（未命名）') + '</div>'
                                + latestTxt + ev + '</div>';
                        }).join('');
                        return '<div class="ls-group"><div class="ls-group-title"><i class="ls-ico" data-i="compass" aria-hidden="true"></i>' + esc(g.actor)
                            + ' 的习惯 (' + g.count + ')</div>' + rows + '</div>';
                    }).join('');
                } else if (hg.ok === true) {
                    hgHtml = faceHTML('LLM 提取到「他反复这么做并成了习惯」时会连练习凭据一起登记。');
                } else {
                    hgHtml = '<div class="ls-hint ls-face-absent" data-ls-face="absent" data-face-why="'
                        + escAttr(hg.reason || 'module-unavailable') + '"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>不可用 · '
                        + esc(hg.reason || 'module-unavailable') + '（不是「没有习惯」，是这个面没装上）</div>';
                }
                /* 对账两块账的差额：成形待证 / 无主束 —— **只报条数，不猜对应**。 */
                const hgDiff = (hg.ok === true && hg.counts && (hg.counts.unproven || hg.counts.orphan))
                    ? '<div class="ls-hint lsu-t-warn"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>对账：成形待证 '
                        + hg.counts.unproven + ' 条（习惯本体在、但没留下任何凭据）· 无主束 '
                        + hg.counts.orphan + ' 条（证据在、但找不到对应本体）—— 两块账不互相充抵，也不自动合并。</div>'
                    : '';
                const hgLine = (typeof s._habitGrowthLine === 'function')
                    ? (function () { try { return String(s._habitGrowthLine() || ''); } catch (_e) { return ''; } })()
                    : '';
                const hgBlock = '<div class="ls-group"><div class="ls-group-title"><i class="ls-ico" data-i="flower" aria-hidden="true"></i>习惯与成长证据'
                    + '<span style="font-weight:400;color:var(--ls-text-3);font-size:11px;margin-left:8px;">'
                    + esc(hgLine) + '</span></div>' + hgHtml + hgDiff
                    + '<div class="ls-hint">口径：只显示**有凭据**的习惯；凭据被撤回<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="因此"></i>转「待复验」而不是静默归零；'
                    + '「学会了」只留凭据，不折算成任何数值。</div></div>';
                body = `<div class="ls-group"><div class="ls-group-title"><i class="ls-ico" data-i="person" aria-hidden="true"></i>主角档案（点击字段可编辑）</div>${pRows}</div>` +
                    `<div class="ls-group"><div class="ls-group-title"><i class="ls-ico" data-i="flow" aria-hidden="true"></i>生活小档案 (${lds.length})</div>` +
                    (ldHtml || '<div class="ls-hint">暂无。LLM 提取到主角习惯/偏好后会自动登记。</div>') +
                    '<div class="ls-hint"><i class="ls-ico" data-i="pin" aria-hidden="true"></i>置顶常驻 · <i class="ls-ico" data-i="chevron-right-small" aria-hidden="true"></i>常规时效 · <i class="ls-ico" data-i="box" aria-hidden="true"></i>沉降仅命中浮出（点击条目可操作）</div></div>' +
                    hgBlock;
            }
            else if (viewType === 'scene') {
                title = '场景树与多角色分席';
                /* [v3.428.0 · L12-O4] 与其余 13 面收口成形：本视图有**两处**取数口
                 *   （当前位置 `currentKey()` / 全部地点 `nodes.values()`），只加一个守卫就会
                 *   漏掉另一处 —— 故两处一起进同一个 faceRead：一处抛错即整面落 failed，
                 *   而不是「位置没读到就当没有地点」。 */
                let cur = null;
                const nodes = faceRead(() => (s.scene ? '' : '场景树服务缺席'), () => {
                    cur = (s.scene.currentKey ? s.scene.currentKey() : null);
                    return Array.from(s.scene.nodes ? s.scene.nodes.values() : []);
                });

                /* [L14-X6] 下一幕多角色分席准备面板渲染（真实消费 seatingPartitionState / _seatingPartitionLine） */
                const _seat = (function () {
                    try {
                        if (typeof s.seatingPartitionState !== 'function') return { ok: false, reason: 'host-method-missing' };
                        const r = s.seatingPartitionState();
                        return (r && typeof r === 'object') ? r : { ok: false, reason: 'null-state' };
                    } catch (e) { return { ok: false, reason: 'thrown: ' + ((e && e.message) || e) }; }
                })();
                const _seatLine = (function () {
                    try { return typeof s._seatingPartitionLine === 'function' ? String(s._seatingPartitionLine() || '') : ''; } catch (e) { return ''; }
                })();
                const _seatHtml = (function () {
                    const head = `<div class="ls-group-title lsu-mt-14"><i class="ls-ico" data-i="person-circle" aria-hidden="true"></i>下一幕多角色分席准备<span style="font-weight:400;color:var(--ls-text-3);font-size:11px;margin-left:8px;">${esc(_seatLine)}</span></div>`;
                    if (!_seat || _seat.ok !== true) {
                        if (_seat && _seat.state === 'no-seats') {
                            return `<div class="ls-group">${head}<div class="ls-hint">尚未排定席位：当前场景暂无活跃角色登场。当有角色进入席位后，将自动根据各人知情链完成公共池与私密口袋切分。</div></div>`;
                        }
                        return `<div class="ls-group">${head}<div class="ls-item"><div class="ls-item-text lsu-t-warn"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>不可用 · ${esc(String(_seat && _seat.reason || 'module-unavailable'))}</div></div></div>`;
                    }
                    const c = _seat.counts || {};
                    const seats = (_seat.activeSeats || []).join('、') || '无';
                    const privKeys = Object.keys(_seat.privatePockets || {});
                    const privDetails = privKeys.map(k => `${k}: ${(_seat.privatePockets[k] || []).length} 条独享私密`).join('； ') || '无';
                    return `<div class="ls-group">${head}` +
                        `<div class="ls-item-meta">活跃席位：${esc(seats)} · 公共材料 ${c.shared || 0} 条 · 部分知晓 ${c.partial || 0} 条 · 私有口袋 ${c.private || 0} 条 · 禁运秘密 ${c.embargoed || 0} 条</div>` +
                        `<div class="ls-hint">私密隔离分布：${esc(privDetails)}</div>` +
                        `<div class="ls-hint">口径：严格无污染隔离。公共材料绝不混杂单个角色私密心事；仅在场者皆知的信息才进入全员可见公共池。</div>` +
                        `</div>`;
                })();

                body = (nodes.length === 0 ? faceHTML('LLM 提取到地点后会自动登记层级。') :
                    (cur ? `<div class="ls-group"><div class="ls-group-title">当前位置</div><div class="ls-item"><div class="ls-item-text">${esc(cur.split('/').join(' › '))}</div></div></div>` : '') +
                    `<div class="ls-group"><div class="ls-group-title">全部地点 (${nodes.length})</div>` +
                    nodes.map(n => `<div class="ls-item"><div class="ls-item-meta">第${n.floor ?? '?'}楼</div><div class="ls-item-text">${esc(n.path.join(' › '))}${n.desc ? ' — ' + esc(n.desc) : ''}</div></div>`).join('') +
                    '</div>') + _seatHtml;
            }
            else if (viewType === 'suspense') {
                title = '悬念簿';
                const items = faceRead(() => (s.suspense ? '' : '悬念簿服务缺席'), () => s.suspense.items || []);
                const open = items.filter(x => x.status === 'open');
                const resolved = items.filter(x => x.status === 'resolved').slice(-10).reverse();
                body = (items.length === 0) ? faceHTML('提取到约定/伏笔/谜团后会自动登记。') :
                    `<div class="ls-group"><div class="ls-group-title">未了结 (${open.length})</div>` +
                    (open.map(x => `<div class="ls-item ls-clickable" data-opkind="suspense" data-opid="${escAttr(x.id)}"><div class="ls-item-meta">${x.kind === 'suspense' ? '谜团' : '约定'} · 第${x.floor ?? '?'}楼${x.createdTime ? ' · ' + esc(x.createdTime) : ''}</div><div class="ls-item-text">${esc(x.content)}</div></div>`).join('') || '<div class="ls-hint">无</div>') +
                    `</div><div class="ls-group"><div class="ls-group-title">近期了结</div>` +
                    (resolved.map(x => `<div class="ls-item"><div class="ls-item-meta">${x.outcome === 'done' ? '<i class="ls-ico" data-i="check-circle" data-tone="success" aria-hidden="true"></i>完成' : x.outcome === 'cancelled' ? '<i class="ls-ico" data-i="nosign" data-tone="error" aria-hidden="true"></i>取消' : '<i class="ls-ico" data-i="x-circle" data-tone="error" aria-hidden="true"></i>失败'}${x.resolvedReason ? ' · ' + esc(x.resolvedReason) : ''}</div><div class="ls-item-text">${esc(x.content)}</div></div>`).join('') || '<div class="ls-hint">无</div>') +
                    '</div>';
            }
            else if (viewType === 'relations') {
                title = '关系边与改观';
                const nameOf = (id) => s.graph?.nodes?.get?.(id)?.name || id;
                const edges = faceRead(() => (s.graph ? '' : '图谱服务缺席'), () => Array.from(s.graph?.edges?.values?.() || []));
                let edgeHtml = edges.length === 0 ? faceHTML('人物同场出现且关系被提取后会自动连边。') :
                    edges.map(e => `
                        <div class="ls-item">
                            <div class="ls-item-text">${esc(nameOf(e.from))} <span style="color:var(--ls-accent)">—[${esc(e.label || '相关')}]<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="至"></i></span> ${esc(nameOf(e.to))}</div>
                        </div>`).join('');

                /* [v3.448.0 · 第十四期 L14-X3] 认知改观与解释版本对照工作台 */
                let reinterpHtml = '';
                try {
                    const reinterpState = (typeof s.characterReinterpretationState === 'function')
                        ? s.characterReinterpretationState()
                        : { ok: false, reason: 'host-method-missing' };
                    const lineText = (typeof s._characterReinterpretationLine === 'function')
                        ? String(s._characterReinterpretationLine() || '') : '';

                    if (!reinterpState || reinterpState.ok !== true) {
                        /* [v3.459.0] 用词与三态口径对齐：本页上方关系边已落「真的没有」(empty)，
                         *   这里若写「不可用」会让整页读成「关系面没装上」——把「没有」说成「没装上」。
                         *   故点名是哪一块没装上、并说清它不影响关系边读数。 */
                        reinterpHtml = `<div class="ls-item" data-face="reinterpretation" style="margin-top:12px;border-top:1px dashed var(--ls-border);padding-top:8px;">
                            <div class="ls-item-meta"><i class="ls-ico" data-i="refresh" data-tone="pending" aria-hidden="true"></i>认知改观与解释版本对照</div>
                            <div class="ls-item-text lsu-t-warn"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>认知改观工作台没装上（关系边读数不受影响） · ${esc(reinterpState?.reason || 'module-unavailable')}</div>
                        </div>`;
                    } else if (reinterpState.state === 'no-ledgers') {
                        reinterpHtml = `<div class="ls-item" data-face="reinterpretation" style="margin-top:12px;border-top:1px dashed var(--ls-border);padding-top:8px;">
                            <div class="ls-item-meta"><i class="ls-ico" data-i="refresh" data-tone="pending" aria-hidden="true"></i>认知改观与解释版本对照 · <span>${esc(lineText)}</span></div>
                            <div class="ls-item-text" style="color:var(--ls-text-3);">暂无角色改观账本（人物对往事态度产生认知转变并记录触发证据后，版本对照将在此呈现）。</div>
                        </div>`;
                    } else {
                        const ledgers = reinterpState.ledgers || [];
                        const cardList = ledgers.map(l => {
                            const vList = (l.versions || []).map(v => {
                                const stBadge = v.status === 'accepted' ? '采纳' : (v.status === 'draft' ? '草案' : (v.status === 'superseded' ? '归档' : '拒绝'));
                                const ev = v.triggerEvidence ? ` · 触发证据: ${esc(v.triggerEvidence.summary || v.triggerEvidence.evidenceId)} (第${v.triggerEvidence.floor}楼)` : '';
                                return `<div style="margin:2px 0 2px 8px;padding-left:4px;border-left:2px solid var(--ls-border);font-size:11px;">
                                    <b>v${v.versionNumber}</b> [${stBadge}] 第${v.floor}楼 (${esc(v.perspective || 'view')})：${esc(v.interpretationText)}${ev}
                                </div>`;
                            }).join('');
                            return `<div class="ls-item" style="margin-bottom:6px;background:var(--ls-bg-2);padding:6px;border-radius:4px;">
                                <div class="ls-item-meta"><b>${esc(l.characterId)}</b> 对 <b>${esc(l.targetEntityId)}</b> · 事实: <i>${esc(l.factSummary || '未记录事实')}</i></div>
                                <div class="ls-item-text" style="margin:4px 0;">当前认识: <b>${esc(l.activeText || '—')}</b></div>
                                <details style="cursor:pointer;font-size:11px;color:var(--ls-text-3);">
                                    <summary>查看解释版本链 (${l.versionCount || 0} 版)</summary>
                                    <div style="margin-top:4px;">${vList}</div>
                                </details>
                            </div>`;
                        }).join('');
                        reinterpHtml = `<div class="ls-group" data-face="reinterpretation" style="margin-top:14px;border-top:1px dashed var(--ls-border);padding-top:8px;">
                            <div class="ls-group-title"><i class="ls-ico" data-i="refresh" data-tone="pending" aria-hidden="true"></i>认知改观与解释版本对照 · <span style="font-weight:400;color:var(--ls-text-3);font-size:11px;">${esc(lineText)}</span></div>
                            ${cardList}
                        </div>`;
                    }
                } catch (e) {
                    reinterpHtml = `<div class="ls-item lsu-t-warn">认知改观工作台渲染异常: ${esc(e.message || String(e))}</div>`;
                }

                /* [v3.448.0 · 第十四期 L14-X7] 关系修复回应与行为回链工作台 */
                let repairHtml = '';
                try {
                    const repairState = (typeof s.repairResponseState === 'function')
                        ? s.repairResponseState()
                        : { ok: false, reason: 'host-method-missing' };
                    const repLine = (typeof s._repairResponseLine === 'function')
                        ? String(s._repairResponseLine() || '') : '';
                    if (!repairState || repairState.ok !== true) {
                        /* [v3.459.0] 同「认知改观」那条：本页上游三态是「真的没有」，
                         *   这里写「不可用」会让整页被读成关系面没装上。改为点名这块没装上。 */
                        repairHtml = `<div class="ls-item" data-face="repair-response" style="margin-top:12px;border-top:1px dashed var(--ls-border);padding-top:8px;">
                            <div class="ls-item-meta"><i class="ls-ico" data-i="wrench" aria-hidden="true"></i>关系修复回应与行为回链</div>
                            <div class="ls-item-text lsu-t-warn"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>关系修复工作台没装上（关系边读数不受影响） · ${esc(repairState?.reason || 'module-unavailable')}</div>
                        </div>`;
                    } else if (repairState.state === 'no-records') {
                        repairHtml = `<div class="ls-item" data-face="repair-response" style="margin-top:12px;border-top:1px dashed var(--ls-border);padding-top:8px;">
                            <div class="ls-item-meta"><i class="ls-ico" data-i="wrench" aria-hidden="true"></i>关系修复回应与行为回链 · <span>${esc(repLine)}</span></div>
                            <div class="ls-item-text" style="color:var(--ls-text-3);">暂无关系修复记录（发生道歉、求和或设界提议并逐条回应后在此呈现履约证据链）。</div>
                        </div>`;
                    } else {
                        const recs = repairState.records || [];
                        const cardList = recs.map(r => {
                            const ansMap = r.responses || {};
                            const respList = Object.keys(ansMap).map(k => {
                                const ans = ansMap[k];
                                const vBadge = (ans && ans.verdict === 'accepted') ? '接受' : ((ans && ans.verdict === 'rejected') ? '拒绝' : '暂缓');
                                return `<div style="margin:2px 0 2px 8px;font-size:11px;">[${vBadge}] ${esc(k)}：${esc(ans?.note || '无说明')}</div>`;
                            }).join('');
                            return `<div class="ls-item" style="margin-bottom:8px;">
                                <div class="ls-item-meta">提议「${esc(r.proposalId)}」· 达成 ${esc(r.respondedCount || 0)} 项 · 履约证明 ${esc(r.demonstratedCount || 0)} 笔</div>
                                <div class="ls-item-text">${respList}</div>
                            </div>`;
                        }).join('');
                        repairHtml = `<div class="ls-group" data-face="repair-response" style="margin-top:14px;border-top:1px dashed var(--ls-border);padding-top:8px;">
                            <div class="ls-group-title"><i class="ls-ico" data-i="wrench" aria-hidden="true"></i>关系修复回应与行为回链 · <span style="font-weight:400;color:var(--ls-text-3);font-size:11px;">${esc(repLine)}</span></div>
                            ${cardList}
                        </div>`;
                    }
                } catch (e) {
                    repairHtml = `<div class="ls-item lsu-t-warn">关系修复工作台渲染异常: ${esc(e.message || String(e))}</div>`;
                }
                body = edgeHtml + reinterpHtml + repairHtml;
            }
            else if (viewType === 'vectors') {
                title = '向量记忆';
                /* [L13-O3] 三种「零向量」必须分开报（此前一律显示散文「需要配置 Embedding API」，
                 *   与「真没有数据」同形）：
                 *     absent  -> 向量服务没装上（模块缺席）
                 *     blocked -> 服务在场、零向量、且 embedding 端点/Key 未配置 => 缺前置条件
                 *     empty   -> 服务在场、已配置、仍零条 => 真没有 */
                const _embCfg = (() => {
                    try {
                        const c = (typeof s.config === 'object' && s.config) || (typeof s.cfg === 'object' && s.cfg) || null;
                        const url = c && (c.embeddingUrl || c.embeddingAPI || c.embeddingEndpoint);
                        const key = c && (c.embeddingKey || c.embeddingAPIKey);
                        if (c) return { known: true, ready: !!(url && key) };
                    } catch (_e) { /* 配置读不到不等于「没配置」——不据此判 blocked */ }
                    return { known: false, ready: false };
                })();
                const vecs = faceRead(() => (s.vector ? '' : '向量服务缺席'), () => {
                    /* [v3.439.0 自纠 · W7 A/C 两档同时抓到] 修前两处错，同源于「把守卫写在 faceRead 外面」：
                     *   ① `const vecs = (s.vector && _embCfg.known && !_embCfg.ready) ? faceBlocked(...) : faceRead(...)`
                     *      —— `s.vector` 是**实参求值**，底层存储读失败时在 faceRead 之外抛出 => 异常直接扔给宿主，
                     *      既不落 failed、也不给重试（W7 C 档点名「抛错必须落成 failed」）。
                     *   ② 同一行还让 blocked **无条件压过有数据**：夹具里向量真有一条，却因为「没配 Embedding」
                     *      被挂上 blocked 标记 => 标记退化成装饰，读者再也分不出「有数据」与「取不到」（W7 A 档）。
                     *   修法：把两件事一起搬进 read 之内 —— 先真读，**读到数据就照常渲染**；
                     *   只有「零向量 + 未配置」才立 blocked（那才是唯一该说「去配一下」的场合）。 */
                    const list = (s.vector && Array.isArray(s.vector.vectors)) ? s.vector.vectors : (s.vector ? s.vector.vectors : []);
                    const arr = Array.isArray(list) ? list : [];
                    if (arr.length > 0) return arr;
                    if (_embCfg.known && !_embCfg.ready) {
                        faceBlocked('embedding-not-configured', 'Embedding 端点或 Key 未配置，配好之前不会产出向量');
                        return [];
                    }
                    return arr;
                });
                body = vecs.length === 0 ? faceHTML('需要配置 Embedding API 后才会产出向量。') :
                    vecs.slice().reverse().map(v => `
                        <div class="ls-item ls-clickable" data-opkind="vector" data-opid="${escAttr(v.id)}">
                            <div class="ls-item-meta">楼层 ${v.metadata?.floor ?? '?'} · ${fmtTime(v.timestamp)}</div>
                            <div class="ls-item-text">${esc((v.text || '').substring(0, 150))}</div>
                        </div>`).join('');
            }
            else if (viewType === 'items') {
                title = '物品台账';
                const items = faceRead(() => (s.items ? '' : '物品台账服务缺席'), () => s.items.records || []);
                body = items.length === 0 ? faceHTML('剧情中出现物品获得、转交或丢失时会自动登记。') :
                    items.slice().reverse().map(it => `
                        <div class="ls-item ls-clickable" data-opkind="item" data-opid="${escAttr(it.name)}">
                            <div class="ls-item-meta"><b>${esc(it.name)}</b> · 持有者: ${esc(it.holder || '无主')} · 状态: ${esc(it.state || '完好')}${it.floor !== undefined ? ` · 第${it.floor}楼` : ''}</div>
                            <div class="ls-item-text">${esc(it.desc || '（无描述）')}</div>
                        </div>`).join('');
            }

            else if (viewType === 'organs') {
                /* [v3.428.0 · L12-O1] 五件零消费内核的**产品可达面**。
                 *   为什么非要有这一处：`institutional-memory` / `relation-dynamics` /
                 *   `character-agency-contract` / `symbolic-evolution` / `era-inheritance`
                 *   五件在 v3.427.0 前的 `index.js` 里 `grep -c` **全为 0** ——
                 *   登记在册、真被加载、单测全绿，而产品端一次都没调用。
                 *   O1 的验收是「要么面板里真的能点开，要么从计划里消失」，不接受第三种状态。
                 *
                 * 三态**显式分开**（与 v3.310.0 记忆控制中心同纪律，也是 L12-O4 的口径）：
                 *   ① 面不可用 => 报「不可用 + 原因」（`ok:false` + `reason`），**不当成「0 条」**；
                 *   ② 面可用但确实没有 => 「真的没有」+ 怎么开始一句话；
                 *   ③ 有数据 => 逐条明细。
                 * 面板**不重算任何判定**：条数与状态一律取自内核 xxxState()，
                 *   本块只做排版 —— 重算一次就会出现「界面显示的」与「内核真判的」各说一套。 */
                title = '组织与心智';
                const callS = (name) => {
                    try {
                        if (typeof s[name] !== 'function') return { ok: false, reason: 'host-method-missing' };
                        return s[name]();
                    } catch (e) { return { ok: false, reason: 'thrown: ' + ((e && e.message) || e) }; }
                };
                const lineOf = (name) => {
                    try { return typeof s[name] === 'function' ? String(s[name]() || '') : ''; } catch (e) { return ''; }
                };
                /* 一面 = 标题 + 诊断行 + 三态体。render 只在「有数据」时被调用。 */
                const face = (label, lineName, r, howTo, render) => {
                    const head = `<div class="ls-group-title">${label}<span style="font-weight:400;color:var(--ls-text-3);font-size:11px;margin-left:8px;">${esc(lineOf(lineName))}</span></div>`;
                    if (!r || r.ok !== true) {
                        return `<div class="ls-group">${head}<div class="ls-item"><div class="ls-item-text lsu-t-warn"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>不可用 · ${esc((r && r.reason) || 'module-unavailable')}（不是「0 条」，是这个面没装上）</div></div></div>`;
                    }
                    if (r.reason === 'empty') {
                        return `<div class="ls-group">${head}<div class="ls-hint">真的没有。${howTo}</div></div>`;
                    }
                    return `<div class="ls-group">${head}${render(r)}</div>`;
                };

                /* ---- ① 制度记忆：组织卡 + 章程/惯例/在册成员/决议 + 换届 ---- */
                const inst = callS('institutionState');
                const instHtml = face('<i class="ls-ico" data-i="archive" aria-hidden="true"></i>制度记忆（组织）', '_institutionLine', inst,
                    'LLM 提取到「某组织立了规矩 / 换了负责人」后会自动登记；也可让 AI 直接调用 institutionAct。',
                    (r) => (r.items || []).map((x) => `
                        <div class="ls-item">
                            <div class="ls-item-meta"><b>${esc(x.name || x.institutionId)}</b> · 负责人 ${esc(x.currentLeader || '空缺')} · 职数 ${x.roles} · 有效决议 ${x.activeResolutions}${x.handovers ? ' · 换届 ' + x.handovers : ''}</div>
                            <div class="ls-item-text">分支 ${esc(x.branchId || '—')} · 私人材料 ${x.privateDossierKeys} 份${(r.privateVisible ? ' · 本视角可见 ' + r.privateVisible : '（未指定视角<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="因此"></i>一律不可见）')}</div>
                        </div>`).join('')
                    + `<div class="ls-hint">口径：离开组织**不自动遗忘**；未公开记录**不越权进入个人视角**（只报条数、不报正文）。</div>`);

                /* ---- ② 关系动力：一对人的期待/付出/修复/释然多轨账 ---- */
                const rel = callS('relationDynamicsState');
                const relHtml = face('<i class="ls-ico" data-i="link" aria-hidden="true"></i>关系动力（期待 / 付出 / 修复）', '_relationDynamicsLine', rel,
                    'LLM 提取到「某人期待某人做什么 / 谁为谁付出 / 谁道了歉」后会自动入账。',
                    (r) => (r.items || []).map((x) => {
                        const st = x.isReconciled ? '已和解'
                            : (x.unilateralPending ? '单侧修复待对方确认' : (x.reconciliationStatus && x.reconciliationStatus !== 'none' ? esc(x.reconciliationStatus) : '—'));
                        return `
                        <div class="ls-item">
                            <div class="ls-item-meta"><b>${esc(x.charA || '?')}</b><i class="ls-ico ls-ico-inline" data-i="swap" role="img" aria-label="互换"></i><b>${esc(x.charB || '?')}</b> · ${st}</div>
                            <div class="ls-item-text">期待 ${x.expectations} · 付出 ${x.contributions} · 未释然违约 ${x.breaches}</div>
                        </div>`;
                    }).join('')
                    + `<div class="ls-hint">口径：A 道歉但 B 尚未得知<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="因此"></i>只算「单侧修复待确认」，**绝不判已和解**。</div>`);

                /* ---- ③ 心智契约：信念演化 / 经验与习惯 / 缺席与期待 ---- */
                const agc = callS('agencyContractState');
                const agcHtml = face('<i class="ls-ico" data-i="brain" aria-hidden="true"></i>心智契约（信念 / 习惯 / 缺席期待）', '_agencyContractLine', agc,
                    'LLM 提取到「某人有理由地误解了什么 / 形成了什么习惯 / 在等谁做某件事」后会自动入账。',
                    (r) => `
                        <div class="ls-item"><div class="ls-item-meta">信念 ${r.beliefs} · 习惯库 ${r.habits} · 期待 ${r.expectations}</div>
                            <div class="ls-item-text">待确认 ${r.pending} · 延迟已收到 ${r.delayed} · 确认缺席 ${r.confirmedAbsent}</div></div>
                        <div class="ls-hint">口径：pending / unconfirmed_delay / confirmed_absence 是**三种不同的事实**——「没等到」不等于「确认缺席」，面板不合并。</div>`);

                /* ---- ④ 意义变迁：同一物件的多视角意义 + 反例单列 ---- */
                const sym = callS('symbolicEvolutionState');
                const symHtml = face('<i class="ls-ico" data-i="sparkles" aria-hidden="true"></i>意义变迁（多义 / 反例）', '_symbolicEvolutionLine', sym,
                    'LLM 提取到「某件东西对某人有特殊含义」后会自动登记意象。',
                    (r) => (r.items || []).map((x) => {
                        const who = Object.keys(x.byActor || {});
                        const objs = (x.objections || []).map(o => `${esc(o.actor)}：${esc(o.meaning)}`).join(' / ');
                        return `
                        <div class="ls-item">
                            <div class="ls-item-meta"><b>${esc(x.name || x.entityId)}</b> · 出场 ${x.appearances} · 视角 ${x.actorCount}</div>
                            <div class="ls-item-text">${who.length ? '意义持有者：' + who.map(w => esc(w)).join('、') : '（尚无人赋予意义）'}</div>
                            ${objs ? `<div class="ls-item-text lsu-t-warn">反例 ${objs}</div>` : ''}
                        </div>`;
                    }).join('')
                    + `<div class="ls-hint">口径：意义是**视角**不是事实<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="因此"></i>永远不写回事实 owner；反例单列，不进「共识」。</div>`);

                /* ---- ⑤ 时代传承：转场 => 逐项继承/不继承 => 应用或撤销 ---- */
                const era = callS('eraInheritanceState');
                const eraHtml = face('<i class="ls-ico" data-i="hourglass" data-tone="pending" aria-hidden="true"></i>时代传承（转场 / 继承）', '_eraInheritanceLine', era,
                    '卡作者在设置里登记「时代转场」（跨度 + 变化规则）后，这里会出现逐项继承提案。',
                    (r) => (r.items || []).map((x) => `
                        <div class="ls-item">
                            <div class="ls-item-meta"><b>${esc(x.eraFrom || '?')}<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="至"></i>${esc(x.eraTo || '?')}</b> · ${x.status === 'applied' ? '<i class="ls-ico" data-i="check-circle" data-tone="success" aria-hidden="true"></i>已应用' : '<i class="ls-ico" data-i="hourglass" data-tone="pending" aria-hidden="true"></i>待定'}${x.undone ? ' · <i class="ls-ico" data-i="undo" aria-hidden="true"></i>已撤销' : ''}</div>
                            <div class="ls-item-text">提案 ${x.proposals} · 已继承项 ${x.appliedItems}</div>
                        </div>`).join('')
                    + `<div class="ls-hint">口径：新负责人**继承事业但不自动知道前任私人经历**；撤销后旧卷保持可读。</div>`);

                body = instHtml + relHtml + agcHtml + symHtml + eraHtml
                    + `<div class="ls-hint" style="margin-top:8px;"><i class="ls-ico" data-i="pin" aria-hidden="true"></i>上述五面只读展示：写入一律经 institutionAct / relationDynamicsAct / agencyContractAct / symbolicEvolutionAct / eraInheritanceAct（业务判断全在内核，面板不重判）。</div>`;
            }
            /* ===== [v3.433.0 · L13-X2] 反事实推演面（whatif） =====
             *   选一个已发生的事实做「如果它没发生」，看受影响面。三条纪律：
             *   ① 只读推演 —— 结果标 hypothetical: true，绝不写回任何槽位；
             *   ② 每条受影响条目带真实 id，可点开核对；
             *   ③ 三态同形：bench 模块缺席是「不可用」，不是「受影响 0 条」。 */
            else if (viewType === 'whatif') {
                title = '反事实推演 · 如果它没发生';
                const cfAllFacts = []
                    .concat((s && s.worldProg && Array.isArray(s.worldProg.facts)) ? s.worldProg.facts : [])
                    .concat((s && Array.isArray(s.lockedFacts)) ? s.lockedFacts : []);
                const cfPreview = (it) => esc(String(it.text || [it.subject, it.predicate, it.value].filter(Boolean).join(' ') || it.id || ''));
                let cfHtml = '<div class="ls-hint" style="margin-bottom:6px;">选一条已发生的事实，推演「如果它没发生」会影响哪些记忆与事实。<b>推演是只读的</b>：结果全部标注 hypothetical，不会改写任何数据。</div>';
                cfHtml += '<div style="max-height:220px;overflow-y:auto;margin-bottom:8px;">'
                    + (cfAllFacts.length === 0 ? '<div class="ls-hint">暂无可选事实（尚无 worldProg 事实或锁定事实）。</div>' : '')
                    + cfAllFacts.map(f => `
                        <div class="ls-item ls-clickable" data-cf-fact="${escAttr(String(f.id || f.key || ''))}">
                            <div class="ls-item-meta">${esc(String(f.id || f.key || '?'))} ${f.from != null ? '· 自楼层 ' + esc(String(f.from)) : ''}</div>
                            <div class="ls-item-text">${cfPreview(f)}</div>
                        </div>`).join('')
                    + '</div><div id="ls-cf-result"></div>';
                body = cfHtml;
            }
            else if (viewType === 'xseries') {
                /* [v3.430.0 · L12-X] X 系列六面的产品可达面。
                 * 为什么非要有这一处（与 organs 视图完全同构）：六个面（组织规则谱系 / 意义视图 /
                 *   世界线前史体检 / 证据裁决影响回放 / 行动回执链 / 沉默四问）在内核与诊断层
                 *   都齐了，但 settings-ui.js 里一次都没出现过 => 卡作者点不到、也看不见读数。
                 * 三条纪律（逐字沿用 organs 与 L12-O4 三态）：
                 *   ① 面不可用 => 报「不可用 + 原因」，绝不说成 0 条；
                 *   ② 面可用但没有 => 「真的没有」+ 怎么开始一句话；
                 *   ③ 面板不重算任何判定：条数/状态一律取自诊断层 xxxState()。
                 * 额外一条（X 系列特有）：六个面里 X1/X2/X9 是动作面，X3/X4 是只读面，
                 *   X5 是链。只读面不摆按钮 —— 给一个点不动的按钮比不给更糟。 */
                title = '机制面（规则 / 意义 / 前史 / 影响 / 回执 / 沉默）';
                const callX = (name, ...args) => {
                    try {
                        if (typeof s[name] !== 'function') return { ok: false, reason: 'host-method-missing' };
                        return s[name](...args);
                    } catch (e) { return { ok: false, reason: 'thrown: ' + ((e && e.message) || e) }; }
                };
                const lineX = (name) => {
                    try { return typeof s[name] === 'function' ? String(s[name]() || '') : ''; } catch (e) { return ''; }
                };
                const faceX = (label, lineName, r, howTo, render) => {
                    const head = `<div class="ls-group-title">${label}<span style="font-weight:400;color:var(--ls-text-3);font-size:11px;margin-left:8px;">${esc(lineX(lineName))}</span></div>`;
                    if (!r || r.ok !== true) {
                        /* 「问错了对象」与「模块没装上」必须不同形：前者是正常结论
                         * （ok:false + topic-not-found 之类），后者是缺失。
                         * 两者都渲染成「不可用」会让用户去查模块，而其实只是名字写错了。 */
                        const soft = ['topic-not-found', 'rule-not-found', 'fact-key-required', 'actor-or-whole-required'];
                        const isSoft = soft.indexOf(String((r && r.reason) || '')) >= 0;
                        const cls = isSoft ? 'var(--ls-text-3)' : 'var(--ls-warn)';
                        const word = isSoft ? '这一问没有对象（不是「没装上」）' : '不可用（不是「0 条」，是这个面没装上）';
                        return `<div class="ls-group">${head}<div class="ls-item"><div class="ls-item-text" style="color:${cls};">${isSoft ? '' : '<i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>'}${word} · ${esc((r && r.reason) || 'module-unavailable')}</div></div></div>`;
                    }
                    if (r.reason === 'empty') {
                        return `<div class="ls-group">${head}<div class="ls-hint">真的没有。${howTo}</div></div>`;
                    }
                    return `<div class="ls-group">${head}${render(r)}</div>`;
                };
                /* 动作按钮：**只在这里生成**，且与下面的绑定选择器一一对应。
                 * 早先版本只写绑定不写按钮 —— 点了永远没反应（判据会当场抓空 querySelectorAll）。 */
                const xbtn = (act, id, text, extra) =>
                    `<button class="ls-btn" data-x="${act}" data-id="${escAttr(id)}"${extra || ''} style="margin-left:8px;padding:2px 8px;font-size:11px;">${text}</button>`;

                /* ---- X1 组织规则谱系：提案 -> 表决 -> 修订 -> 废止 -> 传闻 ---- */
                const x1 = callX('institutionRuleState');
                const x1Html = faceX('<i class="ls-ico" data-i="doc" aria-hidden="true"></i>组织规则谱系（提案 / 表决 / 修订 / 废止 / 传闻）', '_institutionRuleLine', x1,
                    'LLM 提取到「某组织立了规矩 / 改了规矩 / 废了一条规矩」后会自动登记；也可让 AI 调用 institutionRuleAct。',
                    (r) => (r.items || []).map((x) => `
                        <div class="ls-item">
                            <div class="ls-item-meta"><b>${esc(x.title || x.ruleId)}</b> · ${x.status === 'active' ? '<i class="ls-ico" data-i="check-circle" data-tone="success" aria-hidden="true"></i>生效' : (x.status === 'repealed' ? '<i class="ls-ico" data-i="nosign" data-tone="error" aria-hidden="true"></i>已废止' : '<i class="ls-ico" data-i="hourglass" data-tone="pending" aria-hidden="true"></i>待表决')} · ${esc(x.sourceTier)} · v${x.version}${x.hasPrevious ? ' · 有旧版' : ''}</div>
                            <div class="ls-item-text">表决票 ${x.ratifiedBy}${x.hasPrevious ? ' · 旧版正文需显式 withHistory 才读出' : ''}
                                ${x.sourceTier !== 'rumor' && x.status === 'proposed' ? xbtn('rule-ratify', x.ruleId, '<i class="ls-ico" data-i="check-circle" data-tone="success" aria-hidden="true"></i>表决通过') : ''}
                                ${x.status !== 'repealed' ? xbtn('rule-repeal', x.ruleId, '<i class="ls-ico" data-i="nosign" data-tone="error" aria-hidden="true"></i>废止') : ''}
                            </div>
                        </div>`).join('')
                    + `<div class="ls-hint">口径：废止不删正文（挪进旧版）；传闻是独立层级、永不参与表决 —— 所以「进表决 N 条」与「传闻 M 条」不相加。</div>`);

                /* ---- X2 意义视图：演化史 + 分视角 + 反例单列 ---- */
                const x2 = callX('meaningViewState');
                const x2Html = faceX('<i class="ls-ico" data-i="sparkles" aria-hidden="true"></i>意义视图（演化 / 分视角 / 反例）', '_meaningViewLine', x2,
                    'LLM 提取到「某件东西对某人的含义变了 / 有人不同意」后会自动登记。',
                    (r) => (r.items || []).map((x) => `
                        <div class="ls-item">
                            <div class="ls-item-meta"><b>${esc(x.name || x.symbolId)}</b> · 跃迁 ${x.historyCount} 次 · 阶段 ${esc((x.stages || []).slice(-3).join(' '))}</div>
                            <div class="ls-item-text">${(x.actors || []).length ? '各人理解：' + x.actors.map(a => esc(a.actor) + '「' + esc(a.meaning) + '」').join(' / ') : '（尚无人赋予意义）'}</div>
                            ${(x.objectionActors || []).length ? `<div class="ls-item-text lsu-t-warn">反例（不认同，不计入视角人数）：${x.objectionActors.map(a => esc(a)).join('、')}</div>` : ''}
                            ${(x.actors || []).length ? `<div class="ls-item-text">${(x.actors || []).map(a => xbtn('meaning-drop', x.symbolId, '<i class="ls-ico" data-i="eye" aria-hidden="true"></i>删掉「' + a.actor + '」的理解', ' data-actor="' + escAttr(a.actor) + '"')).join('')}</div>` : ''}
                        </div>`).join('')
                    + `<div class="ls-hint">口径：意义是视角不是事实<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="因此"></i>永不写回事实 owner（本面显式 touchesFactOwner=false）；删一条解释只删那一格，其他人的理解原样保留。</div>`);

                /* ---- X3 世界线前史体检：三态 + 真预览（只读，不摆按钮） ---- */
                const x3 = callX('worldlinePrehistory');
                const x3Html = faceX('<i class="ls-ico" data-i="map" aria-hidden="true"></i>世界线前史体检（缺口 / 覆盖 / 未登记）', '_worldlinePrehistoryLine', x3,
                    '在设置里登记「世界线跳跃表」后，这里会体检首跳之前的楼层有没有判不了的条目。',
                    (r) => {
                        const st = { unregistered: '未登记跳跃表（无纪元可判）', covered: '已覆盖（首跳在第 1 楼）', gap: '有缺口' }[r.state] || esc(r.state);
                        const pv = r.previewState === 'applied'
                            ? `预览：判不了 ${r.before.undecided}->${r.after.undecided} / 挡下 ${r.before.blocked}->${r.after.blocked}`
                            : (r.previewState === 'no-current-line'
                                ? '预览未生效：当前线判不了，闸门对每条都给「判不了」 —— 这时的「零差异」不代表改了没用'
                                : '无可预览的缺口内条目');
                        return `<div class="ls-item"><div class="ls-item-meta">${st}${r.gapFrom !== null ? ` · 第 ${r.gapFrom}..${r.gapTo} 楼` : ''} · ${(r.entries || []).length} 条判不了</div>
                            <div class="ls-item-text">${esc(pv)}</div>
                            <div class="ls-item-text">${(r.suggestions || []).map(g => '· ' + esc(g.text)).join('<br>')}</div>
                            <div class="ls-hint">口径：两条建议都标 writes:false —— 预览用临时配置副本跑同一段闸门，真配置一个字节都没改。</div></div>`;
                    });

                /* ---- X4 证据裁决影响回放：只给引用、不给正文（只读，不摆按钮） ---- */
                const x4 = callX('evidenceImpactReplay');
                const x4Html = faceX('<i class="ls-ico" data-i="gauge" aria-hidden="true"></i>证据裁决影响回放（受影响 / 可重算 / 需确认）', '_evidenceImpactLine', x4,
                    '走一次事实裁决（adopt / parallel / pending / revoke）后，这里出影响回放卡。',
                    (r) => `<div class="ls-item">
                        <div class="ls-item-meta">事实键 <b>${esc(r.factKey)}</b> · 裁决 ${esc(r.verdict)} · 下游 <b>${esc(r.downstream)}</b></div>
                        <div class="ls-item-text">受影响 ${(r.affected || []).length}（可重算 ${r.tiers.recomputable} / 需确认 ${r.tiers.needs_confirm} / 手改 ${r.tiers.manual_only}）· 未受影响 ${r.unaffected} 项原样${r.secretsExcluded ? ' · 秘密排除 ' + r.secretsExcluded : ''}</div>
                        <div class="ls-item-text">摘要 ${(r.summaryRefs || []).length} · 召回路线 ${(r.recallRoutes || []).length} · 下轮注入 ${(r.nextInjectRefs || []).length}（只给引用）</div>
                        <div class="ls-hint">口径：撤销裁决<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="因此"></i>下游回到 pending（不是「已修好」也不是「没发生过」）；未受影响的实体不进 recomputed —— 这是唯一能观测「有没有偷偷全量重算」的点。</div>
                    </div>`);

                /* ---- X5 行动回执链：四态 + 下游三态 ---- */
                const x5 = callX('actionReceiptState');
                const x5Html = faceX('<i class="ls-ico" data-i="mail" aria-hidden="true"></i>行动回执链（建议<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="至"></i>行动<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="至"></i>结果<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="至"></i>下次偏好）', '_actionReceiptLine', x5,
                    '下游（手机侧行动桥）送回回执后，这里逐笔记账；也可让 AI 调用 actionReceiptAct 手动登记。',
                    (r) => {
                        const dn = { present: '下游在线', disabled: '模块装上了但桥关着', absent: '模块没装上' }[r.downstream] || esc(r.downstream);
                        return `<div class="ls-item">
                            <div class="ls-item-meta">回执 ${r.receipts} 笔（采纳 ${r.byOutcome.accepted} / 拒绝 ${r.byOutcome.rejected} / 超时 ${r.byOutcome.timed_out} / 部分 ${r.byOutcome.partial}）· ${dn}${r.sessionOnly ? ' · 本会话未长期保存 ' + r.sessionOnly + ' 笔' : ''}</div>
                            ${(r.chain || []).slice(-6).map(x => `<div class="ls-item-text">· ${esc(x.proposalTag || '(无标签)')}<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="至"></i><b>${esc(x.outcome)}</b>${x.rawOutcome !== x.outcome ? '（原始词 ' + esc(x.rawOutcome) + '）' : ''}</div>`).join('')}
                            <div class="ls-hint">口径：保存的是链不是结论（四态各自入账）；「桥关着」与「没装上」不同形；用户可拒绝长期保存（persist:false<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="因此"></i>只留本会话）。</div>
                        </div>`;
                    });

                /* ---- X9 沉默四问：为什么没进来 ---- */
                const x9 = callX('silenceExplainState');
                const x9Html = faceX('<i class="ls-ico" data-i="bell-slash" aria-hidden="true"></i>沉默四问（未召回 / 被挡 / 被裁 / 静音）', '_silenceExplainLine', x9,
                    '登记「记忆主题」（地点 / 在场人 / 证据数 / 是否秘密）后，这里回答每个主题这一轮为什么没进来。',
                    (r) => (r.topics || []).map((x) => {
                        const q = { 'not-recalled': '没被召回', blocked: '被挡下', trimmed: '被裁剪', muted: '用户静音', surfacing: '本轮浮现' }[x.question] || esc(x.question);
                        return `<div class="ls-item">
                            <div class="ls-item-meta"><b>${esc(x.topicId)}</b> · ${q} · 原因码 ${esc(x.reasonCode || '—')} · 季候 ${esc(x.phase || '—')}</div>
                            <div class="ls-item-text">${x.matchedSignals ? `地点 ${x.matchedSignals.matchLocation ? '' : '—'} / 在场 ${x.matchedSignals.matchActor ? '' : '—'} / 周年 ${x.matchedSignals.isAnniversary ? '' : '—'}` : '（这一态不带匹配信号：内核在最前面就短路了）'}${x.deferred ? ' · 已延后' : ''}${x.reversible ? ' · 可重开' : ''}
                                ${x.question === 'muted' ? xbtn('silence-reopen', x.topicId, '<i class="ls-ico" data-i="unlock" aria-hidden="true"></i>重开') : ''}
                                ${x.question !== 'muted' && x.question !== 'surfacing' ? xbtn('silence-mute', x.topicId, '<i class="ls-ico" data-i="bell-slash" aria-hidden="true"></i>静音') : ''}
                            </div>
                            ${x.secretSuppressedByAnniversary ? '<div class="ls-item-text lsu-t-warn">秘密主题：不因周年浮现（不是 bug，是权限前置短路）</div>' : ''}
                        </div>`;
                    }).join('')
                    + `<div class="ls-hint">口径：一个主题只落一问（否则会给出四个互相矛盾的答案）；静音不删除、随时可重开；「主题不存在」与「主题没进来」不同形。</div>`);

                body = x1Html + x2Html + x3Html + x4Html + x5Html + x9Html
                    + `<div class="ls-hint" style="margin-top:8px;"><i class="ls-ico" data-i="pin" aria-hidden="true"></i>X1 / X2 / X9 可写（经 institutionRuleAct / meaningViewAct / silenceExplainAct），X3 / X4 只读 —— 只读面不摆按钮。业务判断全在诊断层，面板不重判。</div>`;
            }
            else if (viewType === 'silence') {
                /* [v3.442.0 · L13-X6] 静音清单面：我现在把什么静音了。
                 * 为什么非要有这一处（真实现场，读码可复算）：`silenceExplainState` 只在
                 *   「问为什么召不回」时才用，**没有**常驻的静音清单；而 `seasonState` /
                 *   `topicSeasons` 在全仓除诊断层外**零写入点**、也不在 WorldProgress 的
                 *   构造/导出/导入三处枚举里 => 静音存盘即丢。本版先把「有地方存」补上
                 *   （memory-organs.js 三处），再把这面画出来。
                 * 三条纪律（逐字沿用本仓只读视图口径）：
                 *   ① 面不可用 => 报「不可用 + 原因」，绝不说成「你什么都没静音」；
                 *   ② 面可用但没有 => 「真的没有」+ 怎么做才有；
                 *   ③ 面板不重判任何判定：两源分列、条数、可不可解一律取自 silenceListState()。
                 * 额外一条（本面特有）：**没有「全部解除」**。一键全解会掩盖误操作，
                 *   用户再也分不清「原本只静音了一条」还是「刚把三条都解了」。 */
                title = '静音清单（本轮上下文 / 持久存档 两源分列）';
                const sl = (function () {
                    try {
                        if (typeof s.silenceListState !== 'function') return { ok: false, reason: 'host-method-missing' };
                        return s.silenceListState({});
                    } catch (e) { return { ok: false, reason: 'thrown: ' + ((e && e.message) || e) }; }
                })();
                const slLine = (function () {
                    try { return typeof s._silenceListLine === 'function' ? String(s._silenceListLine() || '') : ''; } catch (e) { return ''; }
                })();
                const slHead = `<div class="ls-group-title"><i class="ls-ico" data-i="bell-slash" aria-hidden="true"></i>静音清单（本轮上下文 / 持久存档 两源分列）<span style="font-weight:400;color:var(--ls-text-3);font-size:11px;margin-left:8px;">${esc(slLine)}</span></div>`;
                /* 逐条渲染：两源**绝不合并**。同一个 topicId 同时出现在两源时，
                 *   两列都保留 —— 「持久静音 + 本轮又静了一次」本身就是一条信息。 */
                const slRow = (x) => {
                    const srcWord = x.source === 'season' ? '持久（跨存档）' : '本轮（重开对话即失效）';
                    const sinceWord = x.sinceKind === 'last-season-action'
                        ? '最近一次季候动作 ' + new Date(Number(x.since)).toLocaleString()
                        : (x.sinceKind === 'this-run' ? '仅本轮生效，无持久起点' : '起点未知（内核只记动作词，不记时间）');
                    const untilWord = x.until === null ? '不设到期（本仓没有静音到期机制）' : String(x.until);
                    return `<div class="ls-item" data-silence-src="${escAttr(x.source)}" data-silence-id="${escAttr(x.topicId)}">
                        <div class="ls-item-meta"><b>${esc(x.title || x.topicId)}</b>${x.title && x.title !== x.topicId ? ` <span style="color:var(--ls-text-3);">（${esc(x.topicId)}）</span>` : ''} · ${srcWord}</div>
                        <div class="ls-item-text">${esc(x.why)}</div>
                        <div class="ls-item-text" style="color:var(--ls-text-3);">起点：${esc(sinceWord)} · 到期：${esc(untilWord)}</div>
                        ${x.liftable
                            ? `<div class="ls-item-text"><button class="ls-btn" data-silence-lift="${escAttr(x.topicId)}" style="padding:2px 8px;font-size:11px;"><i class="ls-ico" data-i="unlock" aria-hidden="true"></i>解除这一条</button></div>`
                            : `<div class="ls-item-text" style="color:var(--ls-text-3);">本轮静音改不动（调用方给的上下文）：要撤掉得重开对话或让调用方移除。</div>`}
                    </div>`;
                };
                let slBody = '';
                if (!sl || sl.ok !== true) {
                    /* 缺席**不许**装成「你什么都没静音」—— 这两件事对用户的意义完全相反。 */
                    slBody = `<div class="ls-group">${slHead}<div class="ls-item"><div class="ls-item-text lsu-t-warn"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>不可用（**不是「你没有静音任何东西」**，是这个面没装上） · ${esc((sl && sl.reason) || 'module-unavailable')}</div></div></div>`;
                } else if (!sl.counts || !sl.counts.total) {
                    const why = (sl.listable && sl.listable.season === false)
                        ? '持久静音账还没有落格（这份存档里从没写过静音）；本轮上下文也没静音任何主题。'
                        : '两源都没有静音。';
                    slBody = `<div class="ls-group">${slHead}<div class="ls-hint">真的没有静音。${why}在「沉默四问」里点「<i class="ls-ico" data-i="bell-slash" aria-hidden="true"></i>静音」或让 AI 调 silenceExplainAct，这里就会出现。</div></div>`;
                } else {
                    const rows = (sl.items || []).map(slRow).join('');
                    const ctxN = (sl.counts && sl.counts.ctx) || 0;
                    const seaN = (sl.counts && sl.counts.season) || 0;
                    const echo = sl.echo && typeof sl.echo.muted === 'number'
                        ? `四问读数：静音 ${sl.echo.muted} / 扫过 ${sl.echo.scanned}`
                        : '四问读数：不可用（本面读数仍可信，但两处无法对账）';
                    slBody = `<div class="ls-group">${slHead}
                        <div class="ls-item-meta">本轮 ${ctxN} 条 · 持久 ${seaN} 条 · 合计 ${(sl.counts && sl.counts.total) || 0} 条（**不相加成「当前被静音的主题数」**：同一主题可能在两源各出现一次）</div>
                        ${rows}
                        <div class="ls-hint">口径：两源分列不合并（「持久静音 + 本轮又静了一次」是两条信息）；静音**不删除**记忆，随时可逐条解除；解除只认一条，没有「全部解除」——那会掩盖误操作。${esc(echo)}</div>
                    </div>`;
                }
                body = slBody;
            }
            else if (viewType === 'oplog') {
                // [v3.55] P16: 事件溯源审计浏览器（消费 v3.54 OpLog）
                title = '事件审计链（OpLog）';
                const opLog = faceRead(() => (s.opLog ? '' : 'OpLog 服务缺席'), () => s.opLog);
                if (!opLog || !opLog.entries?.length) {
                    body = faceHTML('进行几轮对话后，此处显示所有记忆变更的完整审计链。');
                } else {
                    const st = opLog.stats();
                    // [v3.169] 账本自述面：此表曾只有 13 项，而真实埋点类型有 19 种——
                    //   locked_fact / worldprogress / cse / delta / gc / ledger 六类变更
                    //   在「事件审计链」里显示为英文原始 key。呈现层与账本的**类型集合**
                    //   不同步，等于账本自己没被完整读出来。补齐后由测试锁定集合关系。
                    const typeCn = { summary: '摘要', graph: '图谱', status: '状态', item: '物品', suspense: '悬念', diary: '日记', pov: '认知', timeline: '时间线', card: '卡牌', money: '钱财', conflict: '矛盾', pair: '群像', rollback: '回滚', locked_fact: '锁定事实', worldprogress: '世界进度', cse: '人物状态', delta: '正史增量', gc: '回收账本', ledger: '楼层账本', tombstone: '已删除', char_mem: '角色记忆' };
                    const head = `<div class="ls-hint">共 ${st.total} 条事件（环形 500）：${Object.entries(st.byType).sort((a,b) => b[1]-a[1]).map(([k,v]) => `${typeCn[k] || k}×${v}`).join(' · ')}</div>`
                        + `<div class="ls-hint" style="${(st.truncated || st.trimFields) ? 'color:var(--ls-warn)' : ''}"><i class="ls-ico" data-i="book-closed" aria-hidden="true"></i>账本自述：${esc(opLog.auditSummary?.() || ('窗口 ' + st.total))}${(st.truncated || st.trimFields) ? '　（下方类型统计只覆盖当前窗口；已淘汰事件不计入，且其类型会从统计中整体消失）' : ''}</div>`;
                    // [v3.59] B: 楼层过滤输入框（输入楼层号只显示该楼事件；空=全部）
                    const floorInput = `<div style="margin:6px 0"><input type="number" id="lonsha-oplog-floor-filter" placeholder="按楼层过滤（空=全部）" style="width:100%;background:var(--ls-bg-1);color:var(--ls-text);border:1px solid var(--ls-line-strong);border-radius:6px;padding:6px 10px;font-size:13px;box-sizing:border-box;" /></div>`;
                    const rows = opLog.recent(80).slice().reverse().map(e => {
                        /* [v3.466.0 · L21-X8] 每行可展开的「这次改动牵动了什么」：
                         *   operation-echo-report 四档（graph/summary/injection/timeline）三态
                         *   （受影响/未受影响/判不了），「判不了」绝不并进「未受影响」。 */
                        let echoLine = '';
                        try {
                            const echoLib = (typeof LonShaOperationEcho !== 'undefined' ? LonShaOperationEcho : (typeof require !== 'undefined' ? (() => { try { return require('./operation-echo-report.js'); } catch { return null; } })() : null));
                            if (echoLib) {
                                const ctx = {
                                    graph: (typeof s.graphStats === 'function' ? () => s.graphStats()?.nodes + ' 节点在读' : ''),
                                    summary: (typeof s.getSummaries === 'function' ? () => (s.getSummaries()?.length || 0) + ' 条摘要待重建' : ''),
                                    injection: (typeof s.getLockedFacts === 'function' ? () => '锁定事实 ' + (s.getLockedFacts()?.length || 0) + ' 条将随下次生成注入' : ''),
                                    timeline: ''
                                };
                                echoLine = echoLib.formatLine(echoLib.echoForEntry(e, ctx));
                            }
                        } catch (_) { echoLine = ''; }
                        return `
                        <div class="ls-item">
                            <div class="ls-item-meta">#${e.seq} · ${typeCn[e.type] || e.type} · ${esc(e.op)} · ${e.floor !== null && e.floor !== undefined ? `第${e.floor}楼` : '—'} · ${fmtTime(e.ts)}</div>
                            <div class="ls-item-text">${esc(e.ref)}${e.meta ? ` <span style="color:var(--ls-text-2)">— ${esc(e.meta)}</span>` : ''}</div>
                            ${echoLine ? `<details class="ls-echo"><summary style="cursor:pointer;font-size:12px;color:var(--ls-text-2);"><i class="ls-ico" data-i="undo" aria-hidden="true"></i>这次改动牵动了什么</summary><div class="ls-item-text" style="font-size:12px;">${esc(echoLine.replace('这次改动牵动了什么：', ''))}</div></details>` : ''}
                        </div>`; }).join('');
                    const tombstones = typeof s.charMem?.getTombstones === 'function' ? s.charMem.getTombstones() : [];
                    const tombRows = tombstones.length
                        ? tombstones.slice().reverse().map(t => `<div class="ls-item"><div class="ls-item-meta"><i class="ls-ico" data-i="archive" aria-hidden="true"></i>${esc(t.char || '角色')} · 已删除 · ${fmtTime(t.deletedAt)} · ${esc(t.reason || 'manual-delete')}</div><div class="ls-item-text">${esc(t.item?.text || t.item?.id || '')} <button class="ls-btn ls-tomb-restore" data-tomb-char="${escAttr(t.char || '')}" data-tomb-id="${escAttr(t.item?.id || '')}" style="padding:2px 8px;font-size:12px;"><i class="ls-ico" data-i="undo" aria-hidden="true"></i>恢复</button> <button class="ls-btn ls-tomb-purge" data-tomb-char="${escAttr(t.char || '')}" data-tomb-id="${escAttr(t.item?.id || '')}" style="padding:2px 8px;font-size:12px;color:var(--ls-danger);">彻底清除</button></div></div>`).join('')
                        : '<div class="ls-hint">暂无软删记忆。</div>';
                    /* [v3.443.0 · L13-X8] 本轮生成的可撤销快照面（Problem 8：生成后新增的条目
                     *   此前没有一键回滚入口 —— 只能去各面对着手删，或整份回滚把同轮正确写入一起吞掉）。
                     * 三条纪律与静音面同源：
                     *   ① 面不可用 => 报「不可用 + 原因」，**绝不说成**「本轮什么都没新增」；
                     *   ② 没有/半对/有，三态各自措辞（「采集断在半路」不许装成「没有」）；
                     *   ③ 面板不重判：可不可撤、撤哪几条一律取自 roundUndoState()。
                     * 本面特有的一条：**本轮修改过的条目不回退**（只标待复核）——
                     *   回退修改会吞掉别的动作（同一格可能被后一轮合法改动，回退即覆盖别人的结果）。 */
                    const ru = (function () {
                        try {
                            if (typeof s.roundUndoState !== 'function') return { ok: false, state: 'unavailable', reason: 'host-method-missing' };
                            const r = s.roundUndoState();
                            return (r && typeof r === 'object') ? r : { ok: false, state: 'unavailable', reason: 'null-state' };
                        } catch (e) { return { ok: false, state: 'unavailable', reason: 'thrown: ' + ((e && e.message) || e) }; }
                    })();
                    const ruLine = (function () {
                        try { return typeof s._roundUndoLine === 'function' ? String(s._roundUndoLine() || '') : ''; } catch (e) { return ''; }
                    })();
                    const roundUndoHtml = (function () {
                        const ruHead = `<div class="ls-group-title"><i class="ls-ico" data-i="undo" aria-hidden="true"></i>撤销本轮写入<span style="font-weight:400;color:var(--ls-text-3);font-size:11px;margin-left:8px;">${esc(ruLine)}</span></div>`;
                        const rule = '口径：只回滚本轮**新增**的条目；本轮**修改**过的条目保持原样、只标待复核（回退修改会吞掉别的动作）；本轮删除过的不可恢复（正文未留，撤回来等于编造）。';
                        if (!ru || ru.ok !== true) {
                            return `<div class="ls-group">${ruHead}<div class="ls-item"><div class="ls-item-text lsu-t-warn"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>不可用（**不是「本轮什么都没新增」**，是这个面没装上） · ${esc((ru && ru.reason) || 'module-unavailable')}</div></div></div>`;
                        }
                        if (ru.state === 'undone') {
                            /* 「撤过了」不许装成「本轮没有新增」——后者会让用户以为自己白点了按钮。 */
                            const when = ru.undoneAt ? new Date(Number(ru.undoneAt)).toLocaleString() : '时间未知';
                            return `<div class="ls-group">${ruHead}<div class="ls-item-meta">第 ${ru.seq === null || ru.seq === undefined ? '—' : esc(String(ru.seq))} 轮已于 ${esc(when)} 撤销过</div><div class="ls-hint">这一轮新增的条目已经删掉了，再点一次不会重放（重放只会拿一批已不存在的 id 去删，报一堆失败像缺陷）。已撤销的条目本身不可恢复。${esc(rule)}</div></div>`;
                        }
                        if (ru.state === 'no-round' || ru.state === 'half-round') {
                            const why = ru.state === 'no-round'
                                ? '还没有一轮完整快照：生成本身没有记过「开始前 / 结束后」各一次，所以无从对拍。'
                                : ('快照只有半对（缺 ' + String((ru.missing || []).join('+')) + '，采集断在半路）—— 半对不能当全对用。');
                            return `<div class="ls-group">${ruHead}<div class="ls-hint">${esc(why)}</div><div class="ls-hint">${esc(rule)}</div></div>`;
                        }
                        const c = ru.counts || {};
                        const added = Array.isArray(ru.added) ? ru.added : [];
                        const modified = Array.isArray(ru.modified) ? ru.modified : [];
                        const removed = Array.isArray(ru.removed) ? ru.removed : [];
                        const listOf = (arr, word, color) => arr.length
                            ? `<div class="ls-hint" style="color:${color};">${esc(word)}：${arr.map((x) => esc(String(x.ledger || '?') + '/' + String(x.id || '?'))).join(' · ')}</div>`
                            : '';
                        const btn = added.length
                            ? `<div class="ls-item-text"><button class="ls-btn" data-round-undo="1" style="padding:4px 10px;font-size:12px;color:var(--ls-danger);"><i class="ls-ico" data-i="undo" aria-hidden="true"></i>撤销本轮新增 ${added.length} 条</button></div>`
                            : '<div class="ls-hint">本轮没有新增条目 —— 没有可撤销的东西（这不是失败）。</div>';
                        return `<div class="ls-group">${ruHead}
                        <div class="ls-item-meta">第 ${ru.seq === null || ru.seq === undefined ? '—' : esc(String(ru.seq))} 轮 · 新增 ${c.added || 0} 条 · 删除 ${c.removed || 0} 条 · 改过 ${c.modified || 0} 条</div>
                        ${listOf(added, '新增（可撤）', 'var(--ls-text-2)')}${listOf(modified, '改过（只标待复核，不回退）', 'var(--ls-text-3)')}${listOf(removed, '删除（不可撤：正文未留）', 'var(--ls-text-3)')}
                        ${btn}
                        <div class="ls-hint">${esc(rule)}</div>
                    </div>`;
                    })();
                    body = roundUndoHtml + head + floorInput + `<div id="lonsha-oplog-rows">${rows}</div><div class="ls-hint" style="margin-top:10px;"><i class="ls-ico" data-i="archive" aria-hidden="true"></i>已删除记忆（可恢复）</div><div id="lonsha-tombstone-rows">${tombRows}</div>`;
                }
            }

            else if (viewType === 'archive') {
                // [v3.261.0 缝合 MyriadKnots] 存档体检（三分判定：活真源 / 可清理候选 / 保留）。
                //   为什么不塞进「最近恢复」：恢复面回答「这次搬了哪些字段」，
                //   体检面回答「这份档里有没有谁都不认的键、有没有读不出的值」——成因与处置都不同。
                //   本页**只点名不执行**：清理已有唯一真源（顶层键集合），在此再删一份就是第二份判据。
                title = '证据缺口 · 存档体检';
                const aa = s._lastArchiveAudit;
                /* ===== [v3.441.0 · L13-X4] 证据缺口工作台 ======
                 * 为什么放在 archive 视图（计划原文就指定这里）：两件事回答的是同一个问题的两半 ——
                 *   「这份档里谁都不认的键」是**存档结构**的体检；「我这些结论里哪些证据薄」
                 *   是**内容本身**的体检。用户打开这一页时问的就是「这档靠不靠得住」。
                 *
                 * 三条纪律（缺一条就退化成计划明令禁止的形态）：
                 *   (1) **三档成因必须分列**：`no-source` / `source-lost` / `contradicted`
                 *       各占一行、各有自己的计数与人话。合成一个「缺证据」正是计划点名的
                 *       反面（负控制就拆这一条）；
                 *   (2) **「判不了」要说出来**：不在三档里的条目靠 `sourceChecked` /
                 *       `conflictChecked` 两个布尔交代是哪一侧没查 —— 读成「查过没问题」
                 *       就是把「我们没核验」栽赃成「没问题」；
                 *   (3) **动作只有两个**：去补证（跳到 lockedfacts 手动补一条正文事实）
                 *       与降级（逐条，走 evidenceGapDowngrade）。**没有「一键补全」** ——
                 *       那正是本仓明令禁止的「由模型无凭捏造补全」。
                 */
                let gapRaw = null;
                try {
                    gapRaw = (typeof s.evidenceGapBench === 'function')
                        ? s.evidenceGapBench({})
                        : { ok: false, reason: 'host-method-missing' };
                } catch (e) {
                    gapRaw = { ok: false, reason: 'thrown: ' + ((e && e.message) || 'unknown') };
                }
                const gap = (gapRaw && gapRaw.ok === true) ? gapRaw : { ok: false, reason: (gapRaw && gapRaw.reason) || 'module-unavailable' };
                const gapLine = (typeof s._evidenceGapBenchLine === 'function')
                    ? (function () { try { return String(s._evidenceGapBenchLine() || ''); } catch (_e) { return ''; } })()
                    : '';
                /* 三档徽章：**逐档不同文不同形**。共用一句话就是「合成一档」的软形态。 */
                const gapBadge = {
                    'no-source': { cls: '', txt: '从没证据', why: '既没有证据引用，历史里也没有带来源的登记' },
                    'source-lost': { cls: '', txt: '证据失效', why: '账上写着证据引用，但在当前正文里已找不到（被删或被裁）' },
                    'contradicted': { cls: '', txt: '证据矛盾', why: '同主语在未决矛盾账里有多版本' },
                    'undecided': { cls: '', txt: '判不了', why: '该判而判不了（见下方两侧核验状态）' },
                };
                let gapBlock = '';
                if (gap.ok !== true) {
                    gapBlock = '<div class="ls-group"><div class="ls-group-title"><i class="ls-ico" data-i="search" aria-hidden="true"></i>证据缺口</div>'
                        + '<div class="ls-hint ls-face-absent" data-ls-face="absent" data-face-why="'
                        + escAttr(gap.reason || 'module-unavailable') + '"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>不可用 · '
                        + esc(gap.reason || 'module-unavailable')
                        + '（**不是「证据都齐了」**，是这个面没装上）</div></div>';
                } else if (!(gap.thin || []).length) {
                    /* 空态：**必须**把「扫了多少条」念出来。只说「没有缺口」会让
                     *   一次空扫（0 条事实）与一次真扫（扫了 40 条都够厚）同形。 */
                    gapBlock = '<div class="ls-group"><div class="ls-group-title"><i class="ls-ico" data-i="search" aria-hidden="true"></i>证据缺口'
                        + '<span style="font-weight:400;color:var(--ls-text-3);font-size:11px;margin-left:8px;">'
                        + esc(gapLine) + '</span></div>'
                        + '<div class="ls-hint" data-ls-gap-face="empty">扫过 ' + (gap.scanned || 0)
                        + ' 条事实（证据够厚 ' + (gap.thick || 0) + ' 条），没有落在「证据薄」阈值（≤ '
                        + (gap.threshold ?? 0) + ' 条）里的条目。</div></div>';
                } else {
                    /* 分档渲染：一次遍历建四格，**卡片顺序 = 严重度序**（矛盾 -> 失效 -> 从没 -> 判不了）。
                     *   每格独立计数、独立人话；格内条目才带序号。 */
                    const byCause = { 'contradicted': [], 'source-lost': [], 'no-source': [], 'undecided': [] };
                    for (const it of gap.thin) (byCause[it.cause] || byCause['undecided']).push(it);
                    const rowOf = (it) => '<div class="ls-item" data-gap-fact="' + escAttr(it.factId) + '"'
                        + ' data-gap-cause="' + escAttr(it.cause) + '">'
                        + '<div class="ls-item-meta">' + (it.floor != null ? '第' + it.floor + '楼 · ' : '')
                        + '证据 ' + (it.evidenceCount || 0) + ' 条 · 来源「' + esc(it.origin || '—') + '」'
                        + (it.causes && it.causes.length > 1
                            ? ' · 同时命中 ' + it.causes.map((c) => (gapBadge[c] ? gapBadge[c].txt : c)).join('/')
                            : '') + '</div>'
                        + '<div class="ls-item-text">' + esc(it.subject || '（未署名）') + ' · ' + esc(it.predicate || '—')
                        + ' = ' + esc(it.value || '') + '</div>'
                        + '<div class="ls-item-meta" style="color:var(--ls-text-3);">' + esc(it.note || '') + '</div>'
                        + '<div style="margin-top:4px;display:flex;gap:6px;">'
                        + '<button class="ls-btn ls-gap-refill" data-gap-refill="' + escAttr(it.factId) + '"'
                        + ' style="padding:2px 8px;font-size:12px;"><i class="ls-ico" data-i="pencil" aria-hidden="true"></i>去补证</button>'
                        + '<button class="ls-btn ls-gap-down" data-gap-down="' + escAttr(it.factId) + '"'
                        + ' data-gap-why="' + escAttr(it.cause) + '"'
                        + ' style="padding:2px 8px;font-size:12px;"><i class="ls-ico" data-i="arrow-down" aria-hidden="true"></i>降级为推测</button>'
                        + '</div></div>';
                    let boxes = '';
                    for (const c of ['contradicted', 'source-lost', 'no-source', 'undecided']) {
                        const list = byCause[c];
                        if (!list.length) continue;
                        const b = gapBadge[c];
                        boxes += '<div class="ls-group" data-gap-group="' + c + '"><div class="ls-group-title">'
                            + b.cls + ' ' + b.txt + ' (' + list.length + ')'
                            + '<span style="font-weight:400;color:var(--ls-text-3);font-size:11px;margin-left:8px;">'
                            + esc(b.why) + '</span></div>'
                            + list.map(rowOf).join('') + '</div>';
                    }
                    /* 两侧核验状态：**不许省**。它是「判不了」这一格能说清的前提。 */
                    const chk = gap.checked || {};
                    const chkHtml = '<div class="ls-hint" style="color:' + ((chk.source && chk.conflict) ? 'var(--ls-text-3)' : 'var(--ls-warn)') + ';">'
                        + '核验状态：来源侧 ' + (chk.source ? '已核验（正文可读）' : '未核验（正文不可读 => 不判「证据失效」）')
                        + ' · 矛盾侧 ' + (chk.conflict ? '已核验（矛盾账在）' : '未核验（矛盾账没装上 => 不判「没有矛盾」）')
                        + '</div>';
                    gapBlock = '<div class="ls-group"><div class="ls-group-title"><i class="ls-ico" data-i="search" aria-hidden="true"></i>证据缺口'
                        + '<span style="font-weight:400;color:var(--ls-text-3);font-size:11px;margin-left:8px;">'
                        + esc(gapLine) + '</span></div>'
                        + '<div class="ls-hint">扫过 ' + (gap.scanned || 0) + ' 条事实，其中证据薄 '
                        + gap.thin.length + ' 条（已撤销未盘 ' + (gap.skippedRevoked || 0)
                        + ' 条 / 证据够厚 ' + (gap.thick || 0) + ' 条）。</div>'
                        + chkHtml + boxes
                        + '<div class="ls-hint">口径：三档**不合并**（从没证据 / 证据失效 / 证据矛盾 是三种不同的事实）。'
                        + '动作只有「去补证」与「逐条降级」——**没有一键补全**：本仓不许由模型无凭捏造补全。'
                        + '降级只把该条从「事实」降为「推测」，原值与历史仍可查，且在「正史增量」页留一条。</div></div>';
                }
                let sourceBlock = '';
                let sourceRaw = null;
                try {
                    sourceRaw = (typeof s.evidenceSourceBench === 'function')
                        ? s.evidenceSourceBench({})
                        : { ok: false, reason: 'host-method-missing' };
                } catch (e) { sourceRaw = { ok: false, reason: 'thrown: ' + ((e && e.message) || e) }; }
                if (!sourceRaw || sourceRaw.ok !== true) {
                    sourceBlock = '<div class="ls-group"><div class="ls-group-title"><i class="ls-ico" data-i="scope" aria-hidden="true"></i>原文回源</div>'
                        + '<div class="ls-hint ls-face-absent"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>不可用 · ' + esc((sourceRaw && sourceRaw.reason) || 'module-unavailable') + '</div></div>';
                } else {
                    const sourceRows = (sourceRaw.rows || []).filter((r) => r && (r.state === 'edited' || r.state === 'missing' || r.state === 'unknown-floor'));
                    const sourceCounts = sourceRaw.counts || {};
                    const sourceHead = '扫描 ' + (sourceRaw.scanned || 0) + ' 条 · verified ' + (sourceCounts.verified || 0)
                        + ' · located ' + (sourceCounts.located || 0) + ' · edited ' + (sourceCounts.edited || 0)
                        + ' · missing ' + (sourceCounts.missing || 0) + ' · unknown-floor ' + (sourceCounts['unknown-floor'] || 0);
                    const sourceRowsHtml = sourceRows.length ? sourceRows.map((r) => {
                        const recoverable = r.recovery && r.recovery.state === 'unique';
                        return '<div class="ls-item" data-source-row="' + escAttr(r.ref || '') + '">'
                            + '<div class="ls-item-meta">' + esc(r.state || 'unknown') + ' · ' + esc(r.ref || '') + '</div>'
                            + '<div class="ls-item-text">' + esc(r.reason || '来源未定位') + '</div>'
                            + (recoverable ? '<button class="ls-btn ls-source-rebind" data-source-ref="' + escAttr(r.ref || '') + '" style="padding:2px 8px;font-size:12px;"><i class="ls-ico" data-i="scope" aria-hidden="true"></i>预览改绑</button>' : '<div class="ls-hint">无唯一恢复候选，不自动跳邻楼。</div>')
                            + '</div>';
                    }).join('') : '<div class="ls-hint">当前没有失效或待确认的来源。</div>';
                    sourceBlock = '<div class="ls-group"><div class="ls-group-title"><i class="ls-ico" data-i="scope" aria-hidden="true"></i>原文回源</div>'
                        + '<div class="ls-hint" data-source-summary="1">' + esc(sourceHead) + '</div>'
                        + sourceRowsHtml + '</div>';
                }
                let archiveBody = '';
                if (!aa) {
                    archiveBody = '<div class="ls-hint">尚无恢复记录。导入一次存档（或恢复快照）后，此处显示该档的三分判定：活真源 / 可清理候选 / 保留。</div>';
                } else if (aa.verdict !== 'classified') {
                    archiveBody = `<div class="ls-hint">本档未产出判定：<b>${esc(aa.verdict)}</b>${aa.why ? ' · ' + esc(aa.why) : ''}</div>`
                        + '<div class="ls-hint" style="color:var(--ls-text-3)">「判不了」不等于「查过没问题」——故不编默认值，如实说判不了。</div>';
                } else {
                    const head = `<div class="ls-hint">判定 <b>${esc(aa.verdict)}</b> · 总 ${aa.total ?? 0} 键 / ${aa.bytes ?? 0} 字节 · 活真源 ${aa.active ?? 0} · 可清理候选 ${aa.cleanup ?? 0} · 保留 ${aa.retained ?? 0}</div>`;
                    const warn = (aa.cleanup || 0) > 0
                        ? `<div class="ls-hint lsu-t-warn"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>有 ${aa.cleanup} 个键可清理：不在本插件存档顶层键集合内、且值可读。清理不在本页执行，此处只点名。</div>`
                        : '';
                    const ckRow = (aa.cleanupKeys || []).length
                        ? `<div class="ls-item"><div class="ls-item-meta">可清理候选</div><div class="ls-item-text">${(aa.cleanupKeys || []).map(esc).join(' · ')}</div></div>` : '';
                    const rkRow = (aa.retainedKeys || []).length
                        ? `<div class="ls-item"><div class="ls-item-meta">保留（含原因）</div><div class="ls-item-text">${(aa.retainedKeys || []).map(esc).join(' · ')}</div></div>` : '';
                    const cl = s._lastItemOpsClaim;
                    const claim = cl
                        ? `<div class="ls-item"><div class="ls-item-meta"><i class="ls-ico" data-i="bag" aria-hidden="true"></i>物品 op 忠实认领证明</div><div class="ls-item-text">候选 ${cl.ops} 条 / 楼层 ${cl.floors} 层 · 可证明 ${cl.proved} · 判不了 ${cl.unproved}${cl.issue ? ' · 根因 ' + esc(cl.issue) : ''}</div><div class="ls-item-meta" style="color:var(--ls-text-3)">只读证明：不删任何 op —— 失效清理的唯一真源是优化 3b 段（fp 不在该楼任何 swipe 取值里）。</div></div>`
                        : '<div class="ls-hint"><i class="ls-ico" data-i="bag" aria-hidden="true"></i>物品 op 认领证明：本次导入无 itemOps，或聊天未就绪。</div>';
                    archiveBody = head + warn + ckRow + rkRow + claim
                        + (aa.line ? `<div class="ls-hint" style="color:var(--ls-text-3)">${esc(aa.line)}</div>` : '');
                }
                /* 拼装：缺口面在上、存档体检在下。
                 *   顺序有意义 —— 缺口面回答「我的结论靠不靠得住」（内容），
                 *   存档体检回答「这份档结构干不干净」（容器）；先内容后容器。 */
                body = sourceBlock + gapBlock + archiveBody;
            }

            else if (viewType === 'lockedfacts') {
                // [v3.63] 锁定事实管理（dsh lockedFacts）：查看/新增/删除，逐字保护
                // [L14-X1] 融合 消息多跳转告链 工作台
                title = '用户锁定剧情事实 + 消息多跳转告链';
                const list = faceRead(() => ((s.summary && typeof s.summary.getLockedFacts === 'function') ? '' : '锁定事实服务缺席'), () => s.summary.getLockedFacts() || []);
                const head = `<div class="ls-hint">锁定的剧情事实会<b>逐字</b>进入每轮摘要与注入流，永不因压缩丢失。摘要生成后有校验器防遗漏。适用于：关键约定、物品归属、重要转折、你不想被 AI 忘记的一切。</div>`;
                const addForm = `<div style="display:flex;gap:6px;margin:8px 0;">
                    <input id="ls-lf-input" type="text" placeholder="输入要锁定的剧情事实…" style="flex:1;padding:6px 8px;border:1px solid var(--ls-line-strong);border-radius:6px;background:var(--ls-bg-1);color:var(--ls-text);font-size:13px;" />
                    <button id="ls-lf-add" class="ls-btn" style="padding:6px 14px;"><i class="ls-ico" data-i="lock" aria-hidden="true"></i>锁定</button>
                </div>`;
                const items = list.length === 0
                    ? faceHTML('在上方输入框写下剧情事实后点击「锁定」，它会逐字进入每轮摘要。')
                    : list.slice().reverse().map(f => `
                        <div class="ls-item" style="display:flex;align-items:flex-start;gap:8px;">
                            <div style="flex:1;">
                                <div class="ls-item-meta">第${f.floor}楼锁定 · ${fmtTime(f.createdAt)}</div>
                                <div class="ls-item-text">${esc(f.text)}</div>
                            </div>
                            <button class="ls-btn ls-lf-del" data-lfid="${escAttr(f.id)}" style="padding:2px 8px;font-size:12px;flex-shrink:0;"><i class="ls-ico" data-i="xmark" aria-hidden="true"></i></button>
                        </div>`).join('');
                const factsHtml = head + addForm + '<div style="margin-top:8px;">' + items + '</div>';

                /* [L14-X1] 消息转告链工作台 */
                let relayHtml = '';
                try {
                    const rState = (typeof s.knowledgeRelayState === 'function')
                        ? s.knowledgeRelayState({})
                        : { ok: false, reason: 'host-method-missing' };
                    const rLine = (typeof s._knowledgeRelayLine === 'function') ? s._knowledgeRelayLine() : '';
                    if (!rState || rState.ok !== true) {
                        relayHtml = `<div class="ls-group lsu-mt-14"><div class="ls-group-title"><i class="ls-ico" data-i="antenna" aria-hidden="true"></i>消息多跳转告链<span style="font-weight:400;color:var(--ls-text-3);font-size:11px;margin-left:8px;">${esc(rLine)}</span></div><div class="ls-item"><div class="ls-item-text lsu-t-warn"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>消息转告链工作台不可用 · ${esc((rState && rState.reason) || 'module-unavailable')}（不是「0条」，是这个面没装上）</div></div></div>`;
                    } else if (rState.state === 'no-chains' || !rState.chains || rState.chains.length === 0) {
                        relayHtml = `<div class="ls-group lsu-mt-14"><div class="ls-group-title"><i class="ls-ico" data-i="antenna" aria-hidden="true"></i>消息多跳转告链<span style="font-weight:400;color:var(--ls-text-3);font-size:11px;margin-left:8px;">${esc(rLine)}</span></div><div class="ls-hint">暂无消息转告链。当某条消息被角色A告诉B、再传给C时，此处记录逐跳传播时刻、机密授权与撤回影响，严防时间穿越与超前全知。</div></div>`;
                    } else {
                        const chainCards = rState.chains.map(ch => {
                            const chChars = ch.characters && ch.characters.length ? ch.characters.join(' ') : '无节点';
                            return `<div class="ls-item">
                                <div class="ls-item-meta"><b>${esc(ch.factId)}</b> · 起源: ${esc(ch.originSpeaker)} · 第${ch.rootFloor}楼 · 传导: ${esc(chChars)}</div>
                                <div class="ls-item-text">跳转总数: ${ch.hopCount} 跃（生效 ${ch.activeHops} · 撤回 ${ch.retractedHops}）· 迟到消息严禁穿越时间</div>
                            </div>`;
                        }).join('');
                        relayHtml = `<div class="ls-group lsu-mt-14"><div class="ls-group-title"><i class="ls-ico" data-i="antenna" aria-hidden="true"></i>消息多跳转告链<span style="font-weight:400;color:var(--ls-text-3);font-size:11px;margin-left:8px;">${esc(rLine)}</span></div>${chainCards}</div>`;
                    }
                } catch (e) {
                    relayHtml = `<div class="ls-group lsu-mt-14"><div class="ls-item"><div class="ls-item-text lsu-t-warn">转告链面板异常 · ${esc(e.message || e)}</div></div></div>`;
                }
                /* [v3.446.0] 融合 现场即时快照与在场权限状态 */
                let sceneHtml = '';
                try {
                    const scState = (typeof s.sceneStateTrackerState === 'function')
                        ? s.sceneStateTrackerState({})
                        : { ok: false, reason: 'host-method-missing' };
                    const scLine = (typeof s._sceneStateTrackerLine === 'function') ? s._sceneStateTrackerLine() : '';
                    if (!scState || scState.ok !== true) {
                        sceneHtml = `<div class="ls-group lsu-mt-14"><div class="ls-group-title"><i class="ls-ico" data-i="person-circle" aria-hidden="true"></i>物理现场快照与在场权限<span style="font-weight:400;color:var(--ls-text-3);font-size:11px;margin-left:8px;">${esc(scLine)}</span></div><div class="ls-item"><div class="ls-item-text lsu-t-warn"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>现场快照服务不可用 · ${esc((scState && scState.reason) || 'module-unavailable')}</div></div></div>`;
                    } else {
                        const sceneObj = scState.scene || {};
                        const castStr = scState.inSceneCharacters === undefined ? '未指定（全开）' : (scState.inSceneCharacters.length === 0 ? '【全员离场无人】' : scState.inSceneCharacters.join('、'));
                        const persistStr = scState.isPersisted ? `已落盘（第${scState.scene?.floor ?? 0}楼）` : '待随会话保存';
                        sceneHtml = `<div class="ls-group lsu-mt-14">
                            <div class="ls-group-title"><i class="ls-ico" data-i="person-circle" aria-hidden="true"></i>物理现场快照 (L0 Scene State)<span style="font-weight:400;color:var(--ls-text-3);font-size:11px;margin-left:8px;">${esc(scLine)}</span></div>
                            <div class="ls-item">
                                <div class="ls-item-meta">地点: ${esc(sceneObj.location || '未知')} · 气氛: ${esc(sceneObj.tension || '正常')} · 在场角色: ${esc(castStr)} · 存档状态: ${persistStr}</div>
                                <div class="ls-item-text">动作: ${esc(sceneObj.action || '无焦点动作')} · 未决: ${esc(sceneObj.unresolved || '无悬念')}</div>
                            </div>
                        </div>
                        <div class="ls-group lsu-mt-14">
                            <div class="ls-group-title"><i class="ls-ico" data-i="flower" aria-hidden="true"></i>事实纠错影响扩散树 & <i class="ls-ico" data-i="heart" aria-hidden="true"></i>誓约决裂烙印</div>
                            <div class="ls-item">
                                <div class="ls-item-meta">级联演化树状态: 就绪 (支持根事实追溯、派生下溯与撤销重构) · 誓约创伤烙印: 深度追踪</div>
                                <div class="ls-item-text" style="color:var(--ls-text-2);font-size:12px;">当根事实被修改时，派生推论自动标记 deprecated 并从生成注入中隔离。</div>
                            </div>
                        </div>
                        <div class="ls-group lsu-mt-14">
                            <div class="ls-group-title"><i class="ls-ico" data-i="shield" aria-hidden="true"></i>防全知视界隔离与认知边界四桶动态滤镜<span style="font-weight:400;color:var(--ls-text-3);font-size:11px;margin-left:8px;">${esc((typeof s._cognitiveHorizonLine === 'function') ? s._cognitiveHorizonLine() : '')}</span></div>
                            <div class="ls-item">
                                <div class="ls-item-meta">机制: STBME 仿生四桶 (亲历/共历/传闻/禁区) · 封口指令锁: 活跃 · 隔空读心防御: 物理级0-Token阻断</div>
                                <div class="ls-item-text" style="color:var(--ls-text-2);font-size:12px;">酒馆多角色通用：按聚焦发言角色进行视界动态投影，严格切断不在场角色私密心声，防止大模型上帝视角出戏剧透。</div>
                            </div>
                        </div>
                        <div class="ls-group lsu-mt-14">
                            <div class="ls-group-title"><i class="ls-ico" data-i="brain" aria-hidden="true"></i>仿生记忆共振巩固与多跳推演<span style="font-weight:400;color:var(--ls-text-3);font-size:11px;margin-left:8px;">${esc((typeof s._resonanceConsolidationLine === 'function') ? s._resonanceConsolidationLine() : '')}</span></div>
                            <div class="ls-group-title" style="margin-top:6px;"><i class="ls-ico" data-i="flow" aria-hidden="true"></i>分层折叠金字塔与整合去重演化<span style="font-weight:400;color:var(--ls-text-3);font-size:11px;margin-left:8px;">${esc((typeof s._pyramidEvolutionLine === 'function') ? s._pyramidEvolutionLine() : '')}</span></div>
                            <div class="ls-item">
                                <div class="ls-item-meta">PEDSA 激活扩散: 2 跳 · 衰减 0.6 · 时序合成边 0.2 · 矛盾边负能量 ×2.0 · 访问强化正反馈: 活跃</div>
                                <div class="ls-item-text" style="color:var(--ls-text-2);font-size:12px;">跨实体时空关联形成动态多级激活；旧记忆 0.8 封底不清零，可被重新引燃。访问热表随会话存档落盘，酒馆多角色/群聊通用，不绑定任何特定角色。</div>
                            </div>
                        </div>`;
                    }
                } catch (e) {
                    sceneHtml = `<div class="ls-group lsu-mt-14"><div class="ls-item"><div class="ls-item-text lsu-t-warn">现场快照面板异常 · ${esc(e.message || e)}</div></div></div>`;
                }
                body = factsHtml + sceneHtml + relayHtml;
            }
            else if (viewType === 'deltas') {
                // [v3.68] A: 正史增量视图（established/uncertain 分状态，手动确证）
                title = '正史增量账本';
                const list = faceRead(() => (s.deltaBook ? '' : '正史增量服务缺席'), () => s.deltaBook.deltas || []);
                if (!list.length) {
                    body = faceHTML('摘要折叠时 LLM 会同步产出增量事实（established=有明确证据，uncertain=存疑待佐证，后续剧情会自动确证）。');
                } else {
                    const stBadge = (st) => st === 'established'
                        ? '<span style="font-size:11px;font-weight:700;color:var(--ls-success);background:var(--ls-success-soft);border-radius:4px;padding:1px 6px;"><i class="ls-ico" data-i="check-circle" data-tone="success" aria-hidden="true"></i>已确证</span>'
                        : '<span style="font-size:11px;font-weight:700;color:var(--ls-warn);background:var(--ls-warn-soft);border-radius:4px;padding:1px 6px;"><i class="ls-ico" data-i="hourglass" data-tone="pending" aria-hidden="true"></i>待定</span>';
                    body = list.slice().reverse().map(d => `
                        <div class="ls-item" style="display:flex;align-items:flex-start;gap:8px;">
                            <div style="flex:1;">
                                <div class="ls-item-meta">${stBadge(d.status)} · 第${d.evidenceFloor}楼 · ${fmtTime(d.timestamp)}</div>
                                <div class="ls-item-text">${esc(d.summary)}</div>
                            </div>
                            ${d.status === 'uncertain' ? `<button class="ls-btn ls-delta-confirm" data-dsum="${escAttr(d.summary)}" style="padding:2px 8px;font-size:12px;flex-shrink:0;"><i class="ls-ico" data-i="check" data-tone="success" aria-hidden="true"></i></button>` : ''}
                        </div>`).join('');
                }
}
             else if (viewType === 'pulse') {
                 // [v3.96] 叙事心电图视图（原创：张力曲线 + 节奏诊断 + 角色弧光）
                 title = '叙事心电图';
                 const beats = s.pulse?.beats || [];
                 const arcs = s.pulse?.arcs || {};
                 if (!beats.length) {
                     body = '<div class="ls-hint">暂无叙事心电图数据。生成几楼剧情后，此处会画出张力曲线（情感极性×冲突×悬念合成）与角色弧光阶段。纯文本启发式，零额外 API。</div>';
                 } else {
                     const diag = s.pulse.diagnose(6);
                     // 节奏状态横幅
                     const statusMap = {
                         breath: { c: 'var(--ls-warn)', bg: 'var(--ls-warn-soft)', t: '持续高压，建议呼吸拍' },
                         surge:  { c: 'var(--ls-info)', bg: 'var(--ls-info-soft)', t: '偏平淡，建议掀波澜' },
                         flow:   { c: 'var(--ls-success)', bg: 'var(--ls-success-soft)', t: '节奏平稳' }
                     };
                     const sm = statusMap[diag.status] || statusMap.flow;
                     const banner = `<div class="ls-item" style="border-left:3px solid ${sm.c};background:${sm.bg};">
                         <div class="ls-item-meta" style="color:${sm.c};font-weight:700;">${sm.t} · 近楼均张力 ${Math.round(diag.avgTension*100)}% · 极性 ${diag.avgPolarity>=0?'+':''}${diag.avgPolarity.toFixed(2)}</div>
                         ${diag.advice ? `<div class="ls-item-text">${esc(diag.advice)}</div>` : ''}
                     </div>`;
                     // 张力曲线（最近 40 楼，纯 CSS 竖条；高度=张力，颜色=极性冷暖）
                     const recent = beats.slice(-40);
                     const barColor = b => {
                         if (b.polarity > 0.15) return 'var(--ls-success)';   // 暖
                         if (b.polarity < -0.15) return 'var(--ls-danger)';    // 冷
                         return 'var(--ls-info)';                                 // 中性
                     };
                     const bars = recent.map(b => {
                         const h = Math.max(4, Math.round(b.tension * 60));
                         return `<div title="第${b.floor}楼 · 张力${Math.round(b.tension*100)}% · 极性${b.polarity.toFixed(2)}${b.dominant?(' · '+b.dominant):''}" style="flex:1;min-width:3px;height:${h}px;background:${barColor(b)};border-radius:2px 2px 0 0;opacity:0.85;align-self:flex-end;"></div>`;
                     }).join('');
                     const chart = `<div class="ls-item">
                         <div class="ls-item-meta">张力曲线（近 ${recent.length} 楼 · 绿=情绪上扬 / 红=情绪下沉 / 蓝=中性，高度=张力）</div>
                         <div style="display:flex;align-items:flex-end;gap:2px;height:64px;padding:6px 2px 0;border-bottom:1px solid var(--ls-border);">${bars}</div>
                     </div>`;
                     // 角色弧光阶段
                     const arcKeys = Object.keys(arcs).filter(k => arcs[k].polarityTrail?.length >= 3);
                     const phaseBadge = p => {
                         const cmap = { '启程':'var(--ls-info)', '历练':'var(--ls-warn)', '低谷':'var(--ls-danger)', '蜕变':'var(--ls-accent)', '归真':'var(--ls-success)' };
                         const col = cmap[p] || 'var(--ls-text-3)';
                         return `<span style="font-size:11px;font-weight:700;color:${col};background:${col}22;border-radius:4px;padding:1px 7px;">${p}</span>`;
                     };
                     const arcHtml = arcKeys.length ? `<div class="ls-item">
                         <div class="ls-item-meta">角色弧光阶段（情感轨迹拟合）</div>
                         ${arcKeys.slice(0,8).map(k => {
                             const a = arcs[k];
                             const trail = a.polarityTrail.slice(-6).map(x => x.polarity >= 0 ? '' : '').join('');
                             return `<div class="ls-item-text" style="display:flex;justify-content:space-between;align-items:center;"><span><b>${esc(k)}</b> <span style="color:var(--ls-text-3);font-size:11px;">${trail}</span></span>${phaseBadge(a.phase)}</div>`;
                         }).join('')}
                     </div>` : '';
                     body = banner + chart + arcHtml;
                 }
             }
             else if (viewType === 'conflicts') {
                // [v3.65] C: 未决矛盾视图（severity 严重度分级展示）
                title = '未决矛盾账本 + 往事多方讲述对照';
                const list = s.conflicts?.conflicts || [];
                let conflictHtml = '';
                if (!list.length) {
                    conflictHtml = '<div class="ls-hint">暂无未决矛盾。LLM 检测到同一事实两个版本对不上时自动登记（矛盾是剧情资产，AI 不会擅自裁决）。</div>';
                } else {
                    const sevBadge = (sev) => {
                        if (sev === 'high') return '<span style="font-size:11px;font-weight:700;color:var(--ls-danger);background:var(--ls-danger-soft);border-radius:4px;padding:1px 6px;"><i class="ls-ico" data-i="dot" data-tone="error" aria-hidden="true"></i>高</span>';
                        if (sev === 'low') return '<span style="font-size:11px;font-weight:700;color:var(--ls-info);background:var(--ls-info-soft);border-radius:4px;padding:1px 6px;"><i class="ls-ico" data-i="dot" data-tone="info" aria-hidden="true"></i>低</span>';
                        return '<span style="font-size:11px;font-weight:700;color:var(--ls-warn);background:var(--ls-warn-soft);border-radius:4px;padding:1px 6px;"><i class="ls-ico" data-i="dot" data-tone="warn" aria-hidden="true"></i>中</span>';
                    };
                    conflictHtml = list.slice().reverse().map(c => `
                        <div class="ls-item">
                            <div class="ls-item-meta">${sevBadge(c.severity)} <b>${esc(c.subject)}</b> · 第${c.floor}楼${c.time ? ' · ' + esc(c.time) : ''}</div>
                            <div class="ls-item-text">版本A「${esc(c.versionA)}」<i class="ls-ico ls-ico-inline" data-i="swap" role="img" aria-label="与"></i>版本B「${esc(c.versionB)}」${c.note ? '<br /><span style="color:var(--ls-text-3);">' + esc(c.note) + '</span>' : ''}</div>
                        </div>`).join('');
                }

                /* [L14-X2] 同一往事的多方讲述逐段对照工作台 */
                let narrationHtml = '';
                try {
                    const nState = (typeof s.narrationCompareState === 'function')
                        ? s.narrationCompareState({})
                        : { ok: false, reason: 'host-method-missing' };
                    const nLine = (typeof s._narrationCompareLine === 'function') ? s._narrationCompareLine() : '';

                    if (!nState || nState.ok !== true) {
                        narrationHtml = `<div class="ls-group lsu-mt-14"><div class="ls-group-title"><i class="ls-ico" data-i="chat" aria-hidden="true"></i>往事讲述多方对照<span style="font-weight:400;color:var(--ls-text-3);font-size:11px;margin-left:8px;">${esc(nLine)}</span></div><div class="ls-item"><div class="ls-item-text lsu-t-warn"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>讲述对照工作台不可用 · ${esc((nState && nState.reason) || 'module-unavailable')}（不是「0条」，是这个面没装上）</div></div></div>`;
                    } else if (nState.state === 'no-sessions' || !nState.sessions || nState.sessions.length === 0) {
                        narrationHtml = `<div class="ls-group lsu-mt-14"><div class="ls-group-title"><i class="ls-ico" data-i="chat" aria-hidden="true"></i>往事讲述多方对照<span style="font-weight:400;color:var(--ls-text-3);font-size:11px;margin-left:8px;">${esc(nLine)}</span></div><div class="ls-hint">暂无多方讲述对照会话。当不同角色对同一过去事件产生讲述分歧时，此处自动列出逐段对比与物理证据反查。</div></div>`;
                    } else {
                        const sessCards = nState.sessions.map(sess => {
                            const dispTag = sess.hasDispute ? '<span style="color:var(--ls-danger);font-weight:700;"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>存在分歧</span>' : '<span style="color:var(--ls-success);"><i class="ls-ico" data-i="check-circle" data-tone="success" aria-hidden="true"></i>多方吻合</span>';
                            const spkStr = sess.speakers.length ? sess.speakers.join('、') : '无讲述者';
                            return `<div class="ls-item">
                                <div class="ls-item-meta"><b>${esc(sess.title || sess.eventId)}</b> · 讲述人: ${esc(spkStr)} · 物理证据: ${sess.canonicalCount} 条 · ${dispTag}</div>
                                <div class="ls-item-text">讲述篇数: ${sess.narrationCount} 篇 · 讲述绝不篡改物理正史</div>
                            </div>`;
                        }).join('');
                        narrationHtml = `<div class="ls-group lsu-mt-14"><div class="ls-group-title"><i class="ls-ico" data-i="chat" aria-hidden="true"></i>往事讲述多方对照<span style="font-weight:400;color:var(--ls-text-3);font-size:11px;margin-left:8px;">${esc(nLine)}</span></div>${sessCards}</div>`;
                    }
                } catch (e) {
                    narrationHtml = `<div class="ls-group lsu-mt-14"><div class="ls-item"><div class="ls-item-text lsu-t-warn">讲述对照面板异常 · ${esc(e.message || e)}</div></div></div>`;
                }

                body = conflictHtml + narrationHtml;
            }
            else if (viewType === 'injection') {
                // [v3.57] P19: 注入内容预览（AI 实际看到的完整上下文）
                // [v3.215.0] R2-A：本面板**只**为真生成读数作证（`_lastInjection`）。
                //   修前 `_lastInjection` 被 selfCheck 的「召回管线 dry-run（**不注入**，只验证链路通）」
                //   也写过一次 —— 一次诊断会把「最近一次实际注入」覆盖掉，
                //   而本面板文案写的是「即 AI 真实所见」：面板在替一次**没发生过的注入**作证。
                //   现在两条路分开：真生成 -> `_lastInjection`；诊断 -> `_diagnostics.dryRun`，
                //   下面单独一格展示并明写「不计入实际注入」。
                title = '注入内容预览';
                const inj = s._lastInjection;
                const _dryRun = s._diagnostics?.dryRun;
                if (!inj?.html) {
                    body = '<div class="ls-hint">暂无注入记录。生成一次回复后，此处显示 AI 实际看到的完整记忆注入块（含预算裁剪后的最终形态）。</div>'
                        // [v3.218.0] R2-E：零块分支同样要带结局（零块 + 被中止 vs 零块 + 已完成，处置不同）
                        + (inj ? `<div class="ls-hint lsu-t-warn">最近一轮（第 ${inj.round} 轮）真生成，实际注入 0 块：读了召回、但没有任何块送进上下文 —— 这与「还没跑过」是两件事，不要混读。${String(inj.outcome || 'pending') === 'aborted' ? '（该轮已被中止）' : (String(inj.outcome || 'pending') === 'completed' ? '（该轮已完成）' : '')}</div>` : '');
                } else {
                    /* [v3.218.0] R2-E：面板必须说清这一轮的**结局**。
                     *   修前中止与完成同形 —— 用户看到「最近一次实际注入」以为回复在路上，
                     *   其实那一轮已被 Esc 中止（或反之：以为没跑，其实早已出稿）。
                     *   两者处置相反：前者该重发、后者该看回复。 */
                    const _oc = String(inj.outcome || 'pending');
                    const _ocBadge = _oc === 'completed'
                        ? ' <span style="color:var(--ls-success);"><i class="ls-ico" data-i="check" data-tone="success" aria-hidden="true"></i>已完成（回复已落层）</span>'
                        : (_oc === 'aborted'
                            ? ' <span style="color:var(--ls-warn);"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>被中止（本轮无回复，可重发）</span>'
                            : ' <span style="color:var(--ls-text-3);">· 结局未定（生成进行中或宿主未发结束事件）</span>');
                    let head = `<div class="ls-hint">最近一次实际注入 · ${new Date(inj.ts).toLocaleTimeString('zh-CN')} · 第 ${inj.round} 轮 · ${inj.html.length} 字符${inj.tokens ? ` · 约 ${inj.tokens} token（CJK 口径估算）` : ''}（已经预算裁剪，即 AI 真实所见）${_ocBadge}</div>`;
                    // [v3.215.0] R2-A 逐块读数：回答「进的是哪几块 / 裁的是哪几块」——
                    //   修前只有聚合数（丢了几块 / 多少字符），回答不了「丢的是哪一块」。
                    /* [L13-O6] 「这一轮用了什么」——逐条清单（列表 + 逐条可展开）。
                     *   修前这里只有一行聚合数 + 被裁块的**前 6 个名字**，回答不了
                     *   「第 N 条是从哪个记忆面来的」「凭什么进来」「裁掉的那条是什么理由」。
                     * 三条纪律：
                     *   ① 数据**只读回执**：逐条面来自 `inj.blocks`（回执派生的逐块读数），
                     *      来源面来自 `_lastInjectionTrace.blockSources`（同一轮回执的投影）。
                     *      面板**不按预算重算** —— 重算就是第二套真源，且必然与回执漂移。
                     *   ② 「被裁」!= 「没命中」：两者在本面板分属两格，文案与颜色都不同形。
                     *      回执不可测（`trimmed === null`）时显示「不可测」，不显示 0。
                     *   ③ 来源面自述归属手法：`by-order` 是按拼装顺序推定，不是语义归属，
                     *      面板必须把这句话摆在读数旁边，否则读的人会把它当结论。 */
                    if (Array.isArray(inj.blocks) && inj.blocks.length) {
                        const _injTrace = (s && s._lastInjectionTrace) ? s._lastInjectionTrace : null;
                        const _bsrc = (_injTrace && _injTrace.blockSources) ? _injTrace.blockSources : null;
                        const _dropped = inj.blocks.filter(b => b && !b.kept);
                        const _keptN = inj.blocks.filter(b => b && b.kept).length;
                        /* 逐条键面（渲染用）：来源面取 `b.src`；回执没给来源面时它恒为
                         *   `unattributed`（「本条没被归属」，不是「无来源」）。 */
                        const _srcOf = (b) => String((b && b.src) || 'unattributed');
                        const _reasonCn = (r) => {
                            const k = String(r || '');
                            if (k === 'kept') return '进了载荷';
                            if (k === 'dropped-budget') return '被预算裁掉';
                            if (k === 'truncated-partial') return '被切成半段（半段进了载荷）';
                            return k || '未标注';
                        };
                        const _attribLine = _bsrc
                            ? `来源面按<b>拼装顺序推定</b>（attribution=${escAttr(String(_bsrc.attribution || 'by-order'))}）${_bsrc.aligned === true ? '' : ' · <span style="color:var(--ls-warn)">与裁剪输入未对齐：来源面不可用作结论</span>'}`
                            : '来源面不可用（本轮回执没有逐块来源）—— 下列来源列一律显示「未归属」，不猜';
                        const _rows = inj.blocks.map(b => {
                            if (!b) return '';
                            const _okRow = !!b.kept;
                            const _half = !!(b && b.partial);
                            const _tone = _okRow ? 'var(--ls-success)' : (_half ? 'var(--ls-warn)' : 'var(--ls-danger)');
                            const _mark = _okRow ? '进' : (_half ? '半段' : '裁');
                            return `<details class="ls-item" data-inj-row="${escAttr(String(b.id))}" data-inj-kept="${_okRow ? '1' : '0'}"${_half ? ' data-inj-partial="1"' : ''} data-inj-src="${escAttr(_srcOf(b))}" style="margin:2px 0;border-left:2px solid ${_tone};padding-left:6px;">`
                                + `<summary style="cursor:pointer;font-size:12.5px;list-style:none;">`
                                + `<span style="color:${_tone};font-weight:bold;">${_mark}</span> `
                                + `<span style="color:var(--ls-text-3);">#${esc(String(b.id))}</span> `
                                + `<span style="color:var(--ls-info);">${esc(_srcOf(b))}</span> `
                                + `${esc(String(b.label || '(无标题)'))} `
                                + `<span style="color:var(--ls-text-3);">${Number(b.chars) || 0} 字符 · ${esc(_reasonCn(b.reason))}</span>`
                                + `</summary>`
                                + `<div style="font-size:11.5px;color:var(--ls-text-3);padding:4px 0 2px 14px;line-height:1.65;">`
                                + `凭什么判：<code>${esc(String(b.via || 'unknown'))}</code>`
                                + `　·　引用：<code>${esc(String(b.ref || ''))}</code>`
                                + `　·　载荷内偏移：${Number.isFinite(b.at) ? esc(String(b.at)) : '不适用（未进载荷）'}`
                                + `<br />来源面按拼装顺序推定，不是语义归属；条目原文见上方载荷。</div>`
                                + `</details>`;
                        }).join('');
                        head += `<div class="ls-item" style="margin:6px 0" data-inj-list="1">`
                            + `<div class="ls-item-meta"><i class="ls-ico" data-i="puzzle" aria-hidden="true"></i>逐条清单 · 候选 ${inj.total} 块 · 进载荷 <span style="color:var(--ls-success);">${_keptN}</span> · `
                            + `<span style="color:${_dropped.length ? 'var(--ls-warn)' : 'var(--ls-text-3)'};">被裁 ${_dropped.length}</span>`
                            + `　·　点每行展开看「凭什么进来」</div>`
                            + `<div class="ls-item-text" style="font-size:11.5px;color:var(--ls-text-3);">${_attribLine}</div>`
                            + `<div style="margin-top:4px;">${_rows}</div>`
                            + `</div>`;
                        /* 「这一轮有没有条目因为预算被裁」的**显式**读数 —— 本仓最容易静默损失的一格。
                         *   与被裁名单同源（同一个 `_dropped`），不另算一遍。 */
                        const _trimmed = _injTrace ? _injTrace.trimmed : undefined;
                        const _trimPhrase = (_trimmed === false)
                            ? '本轮没超预算，没有被预算裁掉的条目'
                            : ((_trimmed === true)
                                ? `本轮超了预算：被裁 <b>${_dropped.length}</b> 条`
                                : '本轮是否裁剪<b>不可测</b>（内联回落 / 回执缺席）—— 不等于「没裁」');
                        const _trimTone = (_trimmed === false) ? 'var(--ls-text-3)' : ((_trimmed === true) ? 'var(--ls-warn)' : 'var(--ls-danger)');
                        head += `<div class="ls-item" style="margin:6px 0" data-inj-trim="${_trimmed === true ? 'trimmed' : (_trimmed === false ? 'within-budget' : 'unknown')}" data-inj-dropped="${_trimmed === true ? _dropped.length : ''}">`
                            + `<div class="ls-item-meta" style="color:${_trimTone};"><i class="ls-ico" data-i="scissors" aria-hidden="true"></i>预算裁剪读数 · ${_trimPhrase}</div>`
                            + (_dropped.length
                                ? `<div class="ls-item-text" style="font-size:11.5px;">被裁条目：${_dropped.slice(0, 12).map(b => `<b>${esc(String(b.label || '(无标题)'))}</b>（${esc(_srcOf(b))} · ${Number(b.chars) || 0} 字符 · ${esc(_reasonCn(b.reason))}）`).join(' / ')}${_dropped.length > 12 ? ' …' : ''}</div>`
                                : '')
                            + `</div>`;
                        /* 一格必须能回答「来源面各贡献几条」：它来自回执的 `sourceBlocks`
                         *   （拼装现场逐源记账），不是面板按块文本反推。 */
                        const _srcCounts = (_injTrace && _injTrace.sourceBlocks) ? _injTrace.sourceBlocks : null;
                        if (_srcCounts) {
                            const _keys = Object.keys(_srcCounts);
                            if (_keys.length) {
                                head += `<div class="ls-item-text" style="font-size:11.5px;color:var(--ls-text-3);">各来源贡献：${_keys.map(k => esc(k) + ' ' + (Number(_srcCounts[k]) || 0)).join(' · ')}</div>`;
                            }
                        }
                        if (_injTrace && _injTrace.fusedSourceBlocks && Array.isArray(_injTrace.fusedSourceBlocks.keys) && _injTrace.fusedSourceBlocks.keys.length) {
                            head += `<div class="ls-item-text" style="font-size:11.5px;color:var(--ls-text-3);">融合源（构建期不可分，故无逐条归属）：${_injTrace.fusedSourceBlocks.keys.map(k => esc(k)).join(' · ')}</div>`;
                        }
                        if (!_injTrace) {
                            head += `<div class="ls-item-text" style="font-size:11.5px;color:var(--ls-warn);">本轮没有回执快照（旧版本读数 / 内核未接管）—— 逐条清单仍可读，但来源面与被裁判据不可用作结论。</div>`;
                        }
                    }
                    // [v3.144] CP: 预算实测条（丢弃可见性）——超预算时丢了什么此前完全静默
                    const _bs = s._lastBudgetStats;
                    if (_bs && _bs.ts) {
                        /* [v3.274.0] O4：块级留存数**三态展示**，`keptBlocks` 为 null 时不得参与算术。
                         *   修前这里是「候选总数 − 保留数」自己推一遍：null 被当 0
                         *   => 面板报「丢弃 N 块」，而事实是「这一轮块级留存不可测」
                         *   （回执缺席 / 内联回落 / 硬截断无 span）。把「测不了」显示成一个具体的
                         *   丢弃块数，正是本仓最忌的假读数——它看起来与「真丢了 N 块」完全同形。
                         *   判据与来源一并显示：读的人当场知道这组数是真读数还是不可测。 */
                        const _keptKnown = Number.isFinite(_bs.keptBlocks);
                        /* 丢弃块数**直接消费回执**（`droppedBlocks`），不再自己拿「候选总数 − 保留数」推导：
                         *   ① 那会把「被切半」也算成「整块被丢」（半段其实进了载荷）；
                         *   ② 同一个事实立第二份实现，本仓点名的头号缺陷形态。
                         *   回执不可测时 `droppedBlocks` 为 null，面板随之转「不可测」文案。 */
                        const _dropN = Number.isFinite(_bs.droppedBlocks) ? _bs.droppedBlocks : null;
                        const _blkPhrase = (_dropN !== null)
                            ? `${_dropN} 块`
                            : `块级留存不可测（${String(_bs.keptFrom || 'unknown')}）`;
                        const _whyLine = (!_keptKnown && _bs.keptWhy)
                            ? `<div class="ls-item-text" style="font-size:12px;color:var(--ls-text-3);">${esc(String(_bs.keptWhy))}</div>` : '';
                        const _partialLine = (Number.isFinite(_bs.partialBlocks) && _bs.partialBlocks > 0)
                            ? `<div class="ls-item-text" style="font-size:12px;color:var(--ls-warn);">被切半的块 ${_bs.partialBlocks} 块（硬截断切口落在块内部：半段进了载荷，与「整块被丢」不是一回事）</div>` : '';
                        const _roLine = (Number.isFinite(_bs.residentOverflowOver) && _bs.residentOverflowOver > 0)
                            ? `<div class="ls-item-text" style="font-size:12px;color:var(--ls-warn);">常驻溢出 ${_bs.residentOverflowOver} 字符（关键事实保护：常驻块优先于预算上限）</div>` : '';
                        head += `<div class="ls-item" style="margin:6px 0"><div class="ls-item-meta"><i class="ls-ico" data-i="chart" aria-hidden="true"></i>预算实测 · 上限 ${_bs.requested} 字符 · 裁剪前 ${_bs.beforeChars}<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="至"></i>实际 ${_bs.afterChars}${_bs.droppedChars ? ` · <span style="color:var(--ls-warn)">丢弃 ${_bs.droppedChars} 字符 / ${_blkPhrase}</span>` : ''} · 策略 ${_bs.strategy}${_bs.tokenBudget ? ` · token 上限 ${_bs.tokenBudget}` : ''} · 约 ${_bs.tokens} token</div>${_bs.droppedSamples && _bs.droppedSamples.length ? `<div class="ls-item-text" style="font-size:12px">被丢弃示例：${_bs.droppedSamples.map(x => String(x).replace(/[<&]/g, ch => ch === '<' ? '&lt;' : '&amp;')).join(' / ')}</div>` : ''}<div class="ls-item-meta">候选块 ${_bs.totalBlocks} · 保留 ${_keptKnown ? _bs.keptBlocks : '不可测'}${_keptKnown ? '' : '（' + String(_bs.keptFrom || 'unknown') + '）'}${_bs.droppedChars > 0 && _keptKnown ? ' —— 如需更少丢弃可上调注入预算或 memoryTokenBudget' : ''}</div>${_partialLine}${_roLine}${_whyLine}</div>`;
                    }
                    /* [L14-O3] 生成前计划 <-> 实际注入对拍：只读消费宿主已落的
                     * materialReconcile，不在面板重算预算/权限；取消、临时排除、预算裁剪、
                     * 权限拒绝、计划外和未知映射保持不同形态。 */
                    const _mr = (_bs && _bs.materialReconcile && typeof _bs.materialReconcile === 'object') ? _bs.materialReconcile : null;
                    if (_mr) {
                        const _mrNames = {
                            injected: '已注入', 'temporarily-excluded': '本轮排除',
                            'budget-trimmed': '预算裁剪', 'permission-rejected': '权限拒绝',
                            'outside-plan': '计划外进入', unknown: '无法归因',
                            'plan-missing': '缺少计划', cancelled: '已取消'
                        };
                        const _mrEntries = Array.isArray(_mr.entries) ? _mr.entries : [];
                        const _mrUnknown = Array.isArray(_mr.unknown) ? _mr.unknown : [];
                        const _mrRows = _mrEntries.slice(0, 24).map(x => {
                            const st = String(x && x.state || 'unknown');
                            const label = _mrNames[st] || st;
                            const tone = st === 'injected' ? 'var(--ls-success)' : (st === 'unknown' ? 'var(--ls-danger)' : 'var(--ls-warn)');
                            return `<div class="ls-item-text" style="border-left:2px solid ${tone};padding-left:6px;"><b style="color:${tone};">${esc(label)}</b> <code>${esc(String(x.materialId || '(无 materialId)'))}</code> · ${esc(String(x.why || ''))}</div>`;
                        }).join('');
                        head += `<div class="ls-item" style="margin:6px 0" data-material-reconcile="${escAttr(String(_mr.status || 'unknown'))}">`
                            + `<div class="ls-item-meta"><i class="ls-ico" data-i="copy" aria-hidden="true"></i>生成材料逐条对拍 · 状态 <b>${esc(String(_mr.status || 'unknown'))}</b> · 可测 ${_mr.measurable === true ? '是' : '否'} · 计划修订 ${esc(String(_mr.planRevision || '未提供'))}</div>`
                            + `<div class="ls-item-text" style="font-size:11.5px;color:var(--ls-text-3);">${esc(String(_mr.note || ''))}${_mrUnknown.length ? ' · 未知映射 ' + _mrUnknown.length + ' 条（不按文本猜身份）' : ''}</div>`
                            + _mrRows + `</div>`;
                    }
                    // 分块渲染：按区块标题拆分便于阅读
                    const blocks = inj.html.split('\n').filter(l => l.trim());
                    // [v3.59] D2: diff 高亮——对比上一轮注入，新增行标绿色边框
                    const prevLines = inj.prev ? new Set(inj.prev.split('\n').map(x => x.trim())) : null;
                    let newCount = 0;
                    const bodyHtml = blocks.map(l => {
                        const trimmed = l.trim();
                        const isHeader = /^\[[^\]]+\]/.test(trimmed) || trimmed.includes('〔') || trimmed.includes('NOTE');
                        const text = esc(trimmed);
                        const isNew = prevLines && !prevLines.has(trimmed) && !isHeader;
                        if (isNew) newCount++;
                        const newStyle = isNew ? 'border-left:2px solid var(--ls-success);background:var(--ls-success-soft);' : '';
                        /* [v3.1] data-inj-line：开发者控制台据此排成带行号的差异视图（head / new / same）；旧外观不变 */
                        return isHeader
                            ? `<div class="ls-item-meta" data-inj-line="head" style="color:var(--ls-success);font-weight:bold;margin-top:6px;">${text}</div>`
                            : `<div class="ls-item-text" data-inj-line="${isNew ? 'new' : 'same'}" style="padding-left:12px;${newStyle}">${text}${isNew ? ' <span class="ls-inj-new" style="color:var(--ls-success);font-size:11px;">NEW</span>' : ''}</div>`;
                    }).join('');
                    const diffNote = prevLines ? `<div class="ls-hint" style="color:var(--ls-success);"><i class="ls-ico" data-i="sparkles" data-tone="info" aria-hidden="true"></i>本轮新增 ${newCount} 行（绿色标注）</div>` : '';
                    body = head + diffNote + `<div class="ls-item" data-inj-payload="1">${bodyHtml}</div>`;
                }
                // [v3.215.0] R2-A：诊断读数**单独一格**，并明写它没有进上下文。
                //   修前它与真注入共用 `_lastInjection`，面板读不出「这是哪一路」；
                //   现在即便 `origin === 'dry-run'` 的读数出现在同一屏，也不会被误读成 AI 真实所见。
                if (_dryRun && (_dryRun.origin === 'dry-run' || _dryRun.id === 'diagnostics')) {
                    const _dryOn = _dryRun.chars > 0;
                    body += `<div class="ls-item" style="margin-top:8px;border-left:2px solid var(--ls-info);"><div class="ls-item-meta"><i class="ls-ico" data-i="flask" aria-hidden="true"></i>诊断 dry-run（不注入，只验证链路通）· ${_dryOn ? `${_dryRun.chars} 字符 / ${_dryRun.bytes} 字节` : '未产出载荷（召回为空或链路未通）'}</div><div class="ls-item-text" style="font-size:12px;color:var(--ls-text-3);">这段内容**没有**进入 AI 上下文，不能当作「AI 真实所见」；它只回答「召回<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="至"></i>注入这条链路通不通」。实际注入见上方。</div></div>`;
                }
            }

            else if (viewType === 'prequel') {
                // [v3.87] 前情导入（吸收 MyriadKnots recall-prequel）
                title = '前情导入';
                const pq = s.prequel;
                /* [v3.444.0 · L13-X9] 跨代传承面（挂在 prequel 视图内 —— 它回答的是
                 *   「上一代留下的东西现在怎样了」，与前情资料同页才看得出上下文）。
                 * 三条纪律（与静音面 / 撤销面同源）：
                 *   ① 面不可用 => 报「不可用 + 原因」，绝不说成「没有跨代物件」；
                 *   ② lost（遗失）与 pending（还没传）分列，永不合并 ——
                 *      合并会让玩家以为「家传玉佩遗失了」，而事实只是「还没走到那一段」；
                 *   ③ 面板不重判：四态一律取自 inheritanceRosterState()，
                 *      面板只负责画和把点击转给 host（判不了的单列，不塞进某一态）。
                 * 写入面一条硬规矩：四态里只有「已经发生的结果」可声明，
                 *   pending 不可声明（那等于把「遗失」改写成「还没传」）。 */
                const _inh = (function () {
                    try {
                        if (typeof s.inheritanceRosterState !== 'function') return { ok: false, reason: 'host-method-missing' };
                        const r = s.inheritanceRosterState();
                        return (r && typeof r === 'object') ? r : { ok: false, reason: 'null-state' };
                    } catch (e) { return { ok: false, reason: 'thrown: ' + ((e && e.message) || e) }; }
                })();
                const _inhLine = (function () {
                    try { return typeof s._inheritanceRosterLine === 'function' ? String(s._inheritanceRosterLine() || '') : ''; } catch (e) { return ''; }
                })();
                const _inhHtml = (function () {
                    const head = `<div class="ls-group-title" style="margin-top:14px;"><i class="ls-ico" data-i="archive" aria-hidden="true"></i>跨代传承<span style="font-weight:400;color:var(--ls-text-3);font-size:11px;margin-left:8px;">${esc(_inhLine)}</span></div>`;
                    const ruleText = '口径：四态是【已经发生的结果】；「还没传」是【未到结果】，两轴分列（遗失 ≠ 尚未发生）。秘密一律沿用既有知情名单判定：前代未公开的秘密不会自动给这一代看，判不了的单列（不当成「他不知道」）。声明只落在这次转场的既有记录上，可逐条撤销，撤销后回到按记录推导的结果。';
                    if (!_inh || _inh.ok !== true) {
                        return `<div class="ls-group">${head}<div class="ls-item"><div class="ls-item-text lsu-t-warn"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>不可用（不是「没有跨代物件」，是这个面没装上） · ${esc(String(_inh && _inh.reason || 'module-unavailable'))}</div></div></div>`;
                    }
                    const c = _inh.counts || {};
                    if (!c.total) {
                        /* 「账在但一条也没有」与「面没装上」必须不同形。 */
                        return `<div class="ls-group">${head}<div class="ls-hint">这份存档里还没有跨代物件：它不会凭生成凭空出现，需要先有一次时代转场（organ 视图的「时代传承」）把物件/规矩登记进去。</div><div class="ls-hint">${esc(ruleText)}</div></div>`;
                    }
                    const b = _inh.boundary || {};
                    const FATES = [['accepted', '后辈接纳'], ['rejected', '拒绝继承'], ['reformed', '改造再造'], ['lost', '遗失于历史']];
                    const rows = (_inh.items || []).map(function (x) {
                        const isPend = x.fate === 'pending';
                        const fateColor = x.fate === 'lost' ? 'var(--ls-danger)'
                            : (isPend ? 'var(--ls-text-3)' : 'var(--ls-text)');
                        const btns = FATES.map(function (f) {
                            return `<button class="ls-btn" data-inh-act="declare" data-inh-tr="${escAttr(String(x.transitionId || ''))}" data-inh-art="${escAttr(String(x.artifactId || ''))}" data-inh-fate="${f[0]}" style="padding:2px 8px;font-size:12px;">${f[1]}</button>`;
                        }).join(' ');
                        const rev = x.declarationsOnly
                            ? `<button class="ls-btn" data-inh-act="revoke" data-inh-tr="${escAttr(String(x.transitionId || ''))}" data-inh-art="${escAttr(String(x.artifactId || ''))}" style="padding:2px 8px;font-size:12px;"><i class="ls-ico" data-i="undo" aria-hidden="true"></i>撤销声明</button>`
                            : '';
                        const secretNote = x.isSecret
                            ? `<div class="ls-item-meta" style="color:${x.visibleToSuccessor ? 'var(--ls-text-3)' : 'var(--ls-warn)'};"><i class="ls-ico" data-i="lock" aria-hidden="true"></i>秘密 · ${x.visibleToSuccessor ? '这一代已知情（可进载荷）' : (x.secretBoundary === 'undecided' ? ('判不了（' + esc(String(x.secretBoundaryWhy || '')) + '），按不给看处置') : '这一代未获知（遮蔽，不自动继承）')}</div>`
                            : '';
                        return `<div class="ls-item"><div class="ls-item-meta"><span style="color:${fateColor};">${esc(String(x.fateLabel || x.fate || '?'))}</span> · ${esc(String(x.eraFrom || '?') + ' ' + String(x.eraTo || '?'))}${x.declarationsOnly ? ' · <em>人工声明</em>' : ''}</div><div class="ls-item-text">${esc(String(x.label || x.artifactId || ''))}</div><div class="ls-hint" style="font-size:11px;">成因：${esc(String(x.fateCauseText || x.fateCause || ''))}</div>${secretNote}<div style="margin-top:4px;">${btns} ${rev}</div></div>`;
                    }).join('');
                    const sums = `接纳 ${c.accepted || 0} · 拒绝 ${c.rejected || 0} · 改造 ${c.reformed || 0} · <span style="color:var(--ls-danger);">遗失 ${c.lost || 0}</span> · 还没传 ${c.pending || 0}${c.unknown ? (' · <span style="color:var(--ls-warn);">判不了 ' + c.unknown + '</span>') : ''}`;
                    const bd = (b.disclosed || b.withheld || b.undecided)
                        ? `<div class="ls-hint"><i class="ls-ico" data-i="lock" aria-hidden="true"></i>秘密断代：这一代可知 ${b.disclosed || 0} · 遮蔽 ${b.withheld || 0}${b.undecided ? (' · <span style="color:var(--ls-warn);">判不了 ' + b.undecided + '</span>') : ''}</div>`
                        : '';
                    return `<div class="ls-group">${head}<div class="ls-item-meta">${sums}${_inh.successorActorId ? (' · 这一代：' + esc(String(_inh.successorActorId))) : ' · 这一代未标注（秘密一律按判不了处置）'}</div>${bd}${rows}<div class="ls-hint" style="margin-top:6px;">${esc(ruleText)}</div></div>`;
                })();
                const cur = pq?.text || '';
                body = `<div class="ls-hint">粘贴过去经历的原文资料（旧存档概要/前作剧情/人设背景等）。每次生成时自动切片并按当前对话相关性选段注入（预算为注入预算的 30%，token 上限 1200）；无命中时兜底注入末尾两段。留空保存即清除。</div>
                    <textarea class="ls-textarea" id="ls-pq-text" style="min-height:200px;" placeholder="在此粘贴前情资料…">${esc(cur)}</textarea>
                    <div class="ls-hint" id="ls-pq-stat">当前 ${cur.length} 字符${pq?.importedAt ? ' · 导入于 ' + new Date(pq.importedAt).toLocaleString('zh-CN') : ''}</div>
                    <button class="ls-btn ls-btn-primary" id="ls-pq-save"><i class="ls-ico" data-i="save" aria-hidden="true"></i>保存前情资料</button>` + _inhHtml;

                /* [L14-X5] 资料换版结论重构工作台面板渲染 */
                const _loreConc = (function () {
                    try {
                        if (typeof s.loreConclusionState !== 'function') return { ok: false, reason: 'host-method-missing' };
                        const r = s.loreConclusionState();
                        return (r && typeof r === 'object') ? r : { ok: false, reason: 'null-state' };
                    } catch (e) { return { ok: false, reason: 'thrown: ' + ((e && e.message) || e) }; }
                })();
                const _loreConcLine = (function () {
                    try { return typeof s._loreConclusionLine === 'function' ? String(s._loreConclusionLine() || '') : ''; } catch (e) { return ''; }
                })();
                const _loreConcHtml = (function () {
                    const head = `<div class="ls-group-title lsu-mt-14"><i class="ls-ico" data-i="doc" aria-hidden="true"></i>设定换版与结论更新对照工作台<span style="font-weight:400;color:var(--ls-text-3);font-size:11px;margin-left:8px;">${esc(_loreConcLine)}</span></div>`;
                    if (!_loreConc || _loreConc.ok !== true) {
                        if (_loreConc && _loreConc.state === 'no-docs') {
                            return `<div class="ls-group">${head}<div class="ls-hint">尚未配置换版段落：当前设定资料尚未发生跨版更新。当设定资料更新后，系统将自动对比段落差异并找出受影响的陈旧结论。</div></div>`;
                        }
                        return `<div class="ls-group">${head}<div class="ls-item"><div class="ls-item-text lsu-t-warn"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>不可用 · ${esc(String(_loreConc && _loreConc.reason || 'module-unavailable'))}</div></div></div>`;
                    }
                    const c = _loreConc.counts || {};
                    const concRows = (_loreConc.conclusions || []).map(function (conc) {
                        const isStale = conc.status === 'stale';
                        const badgeColor = isStale ? 'var(--ls-warn)' : 'var(--ls-success)';
                        const statusLabel = isStale ? '陈旧待核验' : (conc.status === 'accepted' ? '已采纳新版' : (conc.status === 'kept_original' ? '保留人工结论' : '有效'));
                        const manualTag = conc.isManuallyEdited ? ' · <span style="color:var(--ls-info);"><i class="ls-ico" data-i="pencil" aria-hidden="true"></i>人工校订保护</span>' : '';
                        const draftHtml = isStale && conc.reconciledDraft ? `<div class="ls-hint" style="color:var(--ls-text-2);">新版建议草案：${esc(conc.reconciledDraft)}</div>` : '';
                        return `<div class="ls-item">` +
                            `<div class="ls-item-meta"><span style="color:${badgeColor};font-weight:bold;">${esc(statusLabel)}</span>${manualTag} · 结论ID: ${esc(conc.conclusionId)}</div>` +
                            `<div class="ls-item-text">${esc(conc.text)}</div>` +
                            draftHtml +
                            `</div>`;
                    }).join('') || '<div class="ls-hint">无衍生结论条目。</div>';

                    return `<div class="ls-group">${head}` +
                        `<div class="ls-item-meta">文档：${esc(_loreConc.docId || '默认设定')} · 段落差异 ${_loreConc.diff?.length || 0} 项 · 结论总计 ${c.total || 0} 条（有效 ${c.fresh || 0} · 待复核 ${c.stale || 0} · 采纳 ${c.accepted || 0} · 保留原版 ${c.kept_original || 0}）</div>` +
                        concRows +
                        `<div class="ls-hint" style="margin-top:6px;">口径：设定资料换版绝不粗暴全量覆盖，依赖变更段落的结论标为 stale；用户手动校订过的结论内容享有第一优先级保护。</div>` +
                        `</div>`;
                })();

                body += _loreConcHtml;

                /* [v3.448.0 · 第十四期 L14-X8] 跨代交接草案工作台面板渲染 */
                const _eraHandoff = (function () {
                    try {
                        if (typeof s.eraHandoffDraftState !== 'function') return { ok: false, reason: 'host-method-missing' };
                        const r = s.eraHandoffDraftState();
                        return (r && typeof r === 'object') ? r : { ok: false, reason: 'null-state' };
                    } catch (e) { return { ok: false, reason: 'thrown: ' + ((e && e.message) || e) }; }
                })();
                const _eraHandoffLine = (function () {
                    try { return typeof s._eraHandoffDraftLine === 'function' ? String(s._eraHandoffDraftLine() || '') : ''; } catch (e) { return ''; }
                })();
                const _eraHandoffHtml = (function () {
                    const head = `<div class="ls-group-title lsu-mt-14"><i class="ls-ico" data-i="doc" aria-hidden="true"></i>跨代传承交接草案工作台<span style="font-weight:400;color:var(--ls-text-3);font-size:11px;margin-left:8px;">${esc(_eraHandoffLine)}</span></div>`;
                    if (!_eraHandoff || _eraHandoff.ok !== true) {
                        if (_eraHandoff && _eraHandoff.state === 'no-drafts') {
                            return `<div class="ls-group">${head}<div class="ls-hint">尚未登记跨代交接草案：上一代传承物可在此逐项指定继承人与取舍方案，草案未提交前零写入。</div></div>`;
                        }
                        return `<div class="ls-group">${head}<div class="ls-item"><div class="ls-item-text lsu-t-warn"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>不可用 · ${esc(String(_eraHandoff && _eraHandoff.reason || 'module-unavailable'))}</div></div></div>`;
                    }
                    const c = _eraHandoff.counts || {};
                    const dList = (_eraHandoff.drafts || []).map(d => {
                        return `<div class="ls-item">
                            <div class="ls-item-meta">过渡：${esc(d.eraTransitionId || '默认')} · 分配遗留 ${esc(d.assignedCount || 0)} 件 · 继承人: ${esc((d.heirs || []).join('、') || '无')}</div>
                        </div>`;
                    }).join('');
                    return `<div class="ls-group">${head}` +
                        `<div class="ls-item-meta">草案总计 ${c.totalDrafts || 0} 份 · 分配遗留 ${c.itemsAssigned || 0} 件 · 继承人 ${c.heirsCount || 0} 位</div>` +
                        dList +
                        `<div class="ls-hint" style="margin-top:6px;">口径：交接草案独占保护，未列名继承者不可提前预览机密内容，草案未确认零写入。</div>` +
                        `</div>`;
                })();
                body += _eraHandoffHtml;
            }
            else if (viewType === 'memorycenter') {
                title = '记忆控制中心';
                /* [P2-10 三态分离] 首屏先给**读取中**，真面放到下一个 tick。
                 *   为什么要有这个时窗：九账扫描是同步重活，修前点开面板要等它算完才见到第一帧，
                 *   这段时间界面什么都不说 —— 玩家无从判断「卡住」还是「没数据」。
                 *   现在：第一帧渲染 loading 面（色调 info、文案「读取中」），下一个 tick 再出真面。
                 *   诚实边界：这个时窗只有一个 tick（同步扫描仍在主线程），
                 *   要让加载态稳定可见得把扫描改成异步分片，本项未做。 */
                let _mcl = plugin._memoryCenterLoading === true;
                if (!_mcl && plugin._memoryCenterLoaded !== true) {
                    _mcl = true;
                    plugin._memoryCenterLoading = true;
                    try {
                        setTimeout(() => {
                            plugin._memoryCenterLoading = false;
                            plugin._memoryCenterLoaded = true;
                            try { plugin.showBrowser('memorycenter'); } catch (_e) { /* 面板已关 */ }
                        }, 0);
                    } catch (_e) { _mcl = false; }
                }
                /* [v3.310.0 · M-X1] 用户侧记忆控制中心。
                 *   薄接线：**条件与结果全在内核**（memory-center.js）；本块只做两件事 ——
                 *   ① 把内核产出的整页串塞进容器（渲染口径不在面板里重写：重写一次就会出现
                 *      「界面显示的」与「内核真查到的」各说一套，正是验收第四条要防的形态）；
                 *   ② 把 `[data-mc]` / `[data-action]` 的点击转给内核（**动作只声明不执行**：
                 *      处置类动作走 `_memoryCenterHandlers` 映射，缺失即如实报「未接」，不假装成功）。
                 *   四态（有命中 / 确实没有 / 判不了 / 面不可用）由内核判、由 `data-view` 属性自证，
                 *   本块不把任何一态改写成另一态。 */
                const d = (typeof s.memoryCenterDescribe === 'function') ? s.memoryCenterDescribe() : null;
                const bad = !d || d.complete !== true;
                if (bad) {
                    body = '<div class="ls-hint lsu-t-warn"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>记忆控制中心不可用：'
                        + esc(!d ? '模块未加载（memory-center.js）'
                            : (d.reason === 'module-unavailable' ? '模块未加载（memory-center.js）'
                                : ((d.missing && d.missing.length) ? '依赖缺格：' + (d.missing || []).map((m) => m.key).join('、')
                                    : '界面字段与条件登记表不对齐'))) + '</div>';
                } else if (typeof s.memoryCenterView !== 'function' || typeof s.memoryCenterSheet !== 'function') {
                    body = '<div class="ls-hint lsu-t-warn"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>宿主未接控制中心出口（memoryCenterView / memoryCenterSheet）</div>';
                } else {
                    const face = s.memoryCenterView(plugin._memoryCenterState || null, {
                        availableHandlers: Object.keys(plugin._memoryCenterHandlers || {}),
                        pending: _mcl === true
                    });
                    plugin._memoryCenterLastFace = face;
                    /* [P2-4 撤销栈可视化] 栈在宿主侧（`plugin._auditStack`），折面在内核
                     *   `auditStackFace`；面板只按面渲染，**不在面板里重算哪项是栈顶**
                     *   （重算就是第二套次序，与 undoLastOp 真 pop 的那一项会对不上）。
                     *   只给一个「撤销栈顶」按钮：栈是 LIFO，逐项按钮会承诺「可任选撤销」。 */
                    const auditFace = (typeof s.memoryCenterAuditStack === 'function')
                        ? s.memoryCenterAuditStack(plugin._auditStack || [])
                        : null;
                    plugin._memoryCenterAuditFace = auditFace;
                    let auditHtml = '';
                    if (!auditFace) {
                        auditHtml = '<div class="ls-hint lsu-t-warn">宿主未接撤销栈出口（memoryCenterAuditStack）</div>';
                    } else {
                        auditHtml = '<div data-mc="audit-stack" data-mc-audit-count="' + auditFace.count + '">'
                            + '<div class="ls-hint">撤销栈：' + auditFace.count + ' / ' + auditFace.cap + ' 项 · ' + esc(auditFace.note) + '</div>';
                        if (auditFace.empty) {
                            auditHtml += '<div class="ls-hint" data-mc-audit-empty="true">暂无可撤销的人工干预</div>';
                        } else {
                            auditHtml += auditFace.items.map((it) => '<div class="ls-mc-row ls-mc-audit-item" data-mc-audit-item="' + it.index + '"'
                                + (it.next ? ' data-mc-audit-next="true"' : '') + '>'
                                + '<div class="ls-item-text">#' + (auditFace.count - it.index) + ' · ' + esc(it.desc) + '</div>'
                                + '<div class="ls-item-sub">' + (it.next ? '下一项（撤销就是这条）' : '需先撤销上面的项')
                                + (it.hasUndo ? '' : ' · 该项没带撤销实现，撤到它会如实失败') + '</div>'
                                + '</div>').join('');
                            /* [P2-8] 原生 `<button>`：div 版只能鼠标点（Tab 到不了、回车也不触发），
                             *   而「撤销」是这一面最不可逆的动作 —— 键盘用户最缺的偏偏是它。 */
                            auditHtml += '<button type="button" class="ls-btn" data-mc="audit-undo"><i class="ls-ico" data-i="undo" aria-hidden="true"></i>撤销栈顶一项</button>';
                        }
                        auditHtml += '</div>';
                    }
                    /* [P2-14 渲染性能读数] 计时起点只包**这一面的渲染**（面构建 + sheet 出串），
                     *   不把外层面板/浏览器骨架算进来 —— 否则读数会被与本次无关的 DOM 工作污染。 */
                    const _perfT0 = (typeof performance !== 'undefined' && performance && typeof performance.now === 'function')
                        ? performance.now() : Date.now();
                    body = '<div class="ls-hint"><i class="ls-ico" data-i="search" aria-hidden="true"></i>本面直读原账**全量**（分页由匹配总数驱动 —— 超过 200 条的历史记录仍能翻到）。'
                        + '四态分开：有命中 / 确实没有 / 判不了（区间反转 · 翻过头 · 点了不存在的账）/ 面不可用（内核缺席 · 面板空）。'
                        + '保存的是**条件**，不是第二份证据库。</div>' + s.memoryCenterSheet(face);
                    /* 撤销栈小节**追加**在整页渲染之后：整页仍是内核的单一产出（这条调用形态
                     *   一个字都不动，v3310 H2 拿它当「面板只塞容器」的锚点），这里只多挂一块
                     *   面板自有区 —— 数据仍来自内核折面，不是面板另算一套。 */
                    body += '<div data-mc-section="audit-stack" style="margin-top:10px;">' + auditHtml + '</div>';
                    /* [P2-12 二次确认] 确认台账：谁在什么时候按了什么、是放行还是取消，都留痕。
                     *   为什么要在面板上有一节：只在 toast 里说「已取消」等于没记录 —— 玩家事后
                     *   想确认「我到底删没删」时，唯一可靠的答案是一张能回看的表。 */
                    if (typeof s.memoryCenterConfirmLog === 'function') {
                        const cfLog = s.memoryCenterConfirmLog(plugin._mcConfirmLog || []);
                        plugin._memoryCenterConfirmFace = cfLog;
                        let cfHtml = '<div data-mc="confirm-log" data-mc-confirm-total="' + cfLog.total + '">'
                            + '<div class="ls-hint">' + esc(cfLog.note) + '</div>';
                        if (!cfLog.total) cfHtml += '<div class="ls-hint" data-mc-confirm-empty="true">破坏性动作（遗忘 / 撤回）都要过两层确认，走一次就会记在这里</div>';
                        else cfHtml += cfLog.items.map((it) => '<div class="ls-mc-row ls-mc-confirm-item" data-mc-confirm-outcome="' + escAttr(it.outcome) + '">'
                            + '<div class="ls-item-text">' + esc(it.desc || it.id) + ' · <span class="ls-mc-ref">' + esc(it.id) + (it.ref ? ' @ ' + esc(it.ref) : '') + '</span></div>'
                            + '<div class="ls-item-meta">结果 ' + esc(it.outcome) + (it.layer ? ' · 层 ' + esc(it.layer) : '') + ' · ' + (it.ts ? new Date(it.ts).toLocaleTimeString('zh-CN') : '—') + '</div>'
                            + '</div>').join('');
                        cfHtml += '</div>';
                        body += '<div data-mc-section="confirm-log" style="margin-top:10px;">' + cfHtml + '</div>';
                    }
                    /* [P2-13 动作回执] 每次动作的 result 行：成功 / 部分成功 / 失败三档。
                     *   为什么单独一节：toast 是「刚刚发生」，这一节是「到底发生了什么」——
                     *   失败原因（例如 needs-confirm / not-found）必须能回看，否则只能靠猜。 */
                    if (typeof s.memoryCenterReceipts === 'function') {
                        const rcLog = s.memoryCenterReceipts(plugin._mcReceipts || []);
                        plugin._memoryCenterReceipts = rcLog;
                        let rcHtml = '<div data-mc="receipts" data-mc-receipt-total="' + rcLog.total + '">'
                            + '<div class="ls-hint">动作回执：' + esc(rcLog.note) + '</div>';
                        if (!rcLog.total) rcHtml += '<div class="ls-hint" data-mc-receipt-empty="true">还没有动作回执</div>';
                        else rcHtml += rcLog.items.map((it) => '<div class="ls-mc-row ls-mc-receipt-item" data-mc-receipt-status="' + escAttr(it.status) + '" data-mc-receipt-tone="' + escAttr(it.tone) + '">'
                            + '<div class="ls-item-text">' + esc(it.line) + '</div>'
                            + (it.text && it.text !== it.label ? '<div class="ls-item-meta">' + esc(it.text) + '</div>' : '')
                            + '<div class="ls-item-meta">' + esc(it.actionId) + (it.ref ? ' @ ' + esc(it.ref) : '') + (it.at ? ' · ' + new Date(it.at).toLocaleTimeString('zh-CN') : '') + '</div>'
                            + '</div>').join('');
                        rcHtml += '</div>';
                        body += '<div data-mc-section="receipts" style="margin-top:10px;">' + rcHtml + '</div>';
                    }
                    /* [P2-14 渲染性能读数] 这一次渲染花了多久、多少行、每百行多少 —— 进遥测。
                     *   为什么把样本存宿主而不是内核：内核是纯函数，读数一旦进内核状态就变成
                     *   第二份真相；这里只让宿主记样本，判定仍由内核 `renderPerfFace` 出。 */
                    if (typeof s.memoryCenterRenderPerf === 'function') {
                        const _perfMs = Math.max(0, ((typeof performance !== 'undefined' && performance && typeof performance.now === 'function')
                            ? performance.now() : Date.now()) - _perfT0);
                        const _fc = face || {};
                        const _perfRows = (Array.isArray(_fc.rows) ? _fc.rows.length : 0)
                            + (Array.isArray(_fc.memoryRows) ? _fc.memoryRows.length : 0)
                            + (Array.isArray(_fc.profiles) ? _fc.profiles.length : 0);
                        plugin._mcRenderPerf = plugin._mcRenderPerf || [];
                        plugin._mcRenderPerf.push({ view: String(_fc.view || 'list'), ms: Math.round(_perfMs * 1000) / 1000, rows: _perfRows, chars: body.length, at: Date.now() });
                        if (plugin._mcRenderPerf.length > 40) plugin._mcRenderPerf.shift();
                        const _pf = s.memoryCenterRenderPerf(plugin._mcRenderPerf[plugin._mcRenderPerf.length - 1]);
                        plugin._memoryCenterRenderPerf = _pf;
                        const _plog = (typeof s.memoryCenterRenderPerfs === 'function')
                            ? s.memoryCenterRenderPerfs(plugin._mcRenderPerf) : null;
                        plugin._memoryCenterRenderPerfLog = _plog;
                        body += '<div class="ls-hint' + (_pf.ok ? '' : ' lsu-t-warn') + '" data-mc="render-perf"'
                            + ' data-mc-perf-grade="' + escAttr(_pf.grade) + '"'
                            + ' data-mc-perf-ms="' + String(_pf.ms) + '"'
                            + ' data-mc-perf-rows="' + String(_pf.rows) + '">'
                            + '渲染：' + esc(_pf.line || _pf.note)
                            + (_plog && _plog.samples ? ('　累计 ' + _plog.samples + ' 次 · 均值 ' + _plog.avg + ' ms · p95 ' + _plog.p95 + ' ms · 最大 ' + _plog.max + ' ms') : '')
                            + '</div>';
                    }
                    /* [P2-15 i18n 键表] 双向核对读数：这一面用到的键必须在表里，缺一个就点名。
                     *   为什么要在面板上印出来：缺键在界面上显形为 [missing:键]，玩家看到的
                     *   只是一个怪按钮；这一行把「缺了几个、是哪几个」直接写出来。
                     *   诚实边界：键表只覆盖**这一面**（态词 / 可达性徽标 / 确认按钮 / 回执三档 /
                     *   读数三档），全仓文案迁表不在本项，别拿这一行当「全仓已 i18n」。 */
                    if (typeof s.memoryCenterI18n === 'function') {
                        const _i18 = s.memoryCenterI18n();
                        plugin._memoryCenterI18n = _i18;
                        const _i18miss = Array.isArray(_i18.missing) ? _i18.missing.length : -1;
                        body += '<div class="ls-hint' + (_i18.ok ? '' : ' lsu-t-warn') + '" data-mc="i18n"'
                            + ' data-mc-i18n-ok="' + (_i18.ok ? 'true' : 'false') + '"'
                            + ' data-mc-i18n-missing="' + String(_i18miss) + '"'
                            + ' data-mc-i18n-total="' + String(_i18.total) + '">'
                            + '文案键表：' + esc(_i18.note)
                            + '</div>';
                    }
                    /* [P2-16 深色模式] 对比度读数：两套主题都算一遍，任一不达标即红。
                     *   为什么印在面板上：玩家看到的是颜色，看不到比值；这一行把「最低几比几」
                     *   写出来，改配色时不用靠感觉。 */
                    if (typeof s.memoryCenterTheme === 'function') {
                        const _th = s.memoryCenterTheme();
                        plugin._memoryCenterTheme = _th;
                        const _tl = _th.light, _td = _th.dark;
                        body += '<div class="ls-hint' + (_th.ok ? '' : ' lsu-t-warn') + '" data-mc="theme"'
                            + ' data-mc-theme-ok="' + (_th.ok ? 'true' : 'false') + '"'
                            + ' data-mc-theme-light="' + escAttr(_tl && _tl.worst ? String(_tl.worst.ratio) : 'none') + '"'
                            + ' data-mc-theme-dark="' + escAttr(_td && _td.worst ? String(_td.worst.ratio) : 'none') + '">'
                            + '配色：' + esc(_th.note)
                            + '</div>';
                    }
                    /* [P2-17 面板自证] 这一串里界面**自己声明**的 data-view，是否都在视图词表里。
                     *   为什么自己查自己也要有判据：声明与接线是两份东西，写错谁都不报错。
                     *   这一行只判「声明落在词表内」（unbound 即红）；接线是否齐由 tests/v3510
                     *   对真源做静态双向核对（29 卡对 29 分支），面板运行期拿不到分支表。 */
                    if (typeof s.memoryCenterBind === 'function') {
                        const _bd = /* 回退用 panel 而不是「列表页」这个名字：词表里只有六态，列表页名不在词表内，
                         *   拿它当默认会把「面板还没载入」误判成假按钮。 */
                        s.memoryCenterBind([String(_fc.view || 'panel')], null, { label: '记忆控制中心视图' });
                        plugin._memoryCenterBind = _bd;
                        body += '<div class="ls-hint' + (_bd.ok ? '' : ' lsu-t-warn') + '" data-mc="bind"'
                            + ' data-mc-bind-ok="' + (_bd.ok ? 'true' : 'false') + '"'
                            + ' data-mc-bind-total="' + String(_bd.total) + '"'
                            + ' data-mc-bind-unbound="' + String(_bd.unbound.length) + '">'
                            + '自证：' + esc(_bd.note)
                            + '</div>';
                        const _va = (typeof s.memoryCenterViewsAligned === 'function') ? s.memoryCenterViewsAligned() : null;
                        if (_va) {
                            plugin._memoryCenterViewsAligned = _va;
                            body += '<div class="ls-hint' + (_va.ok ? '' : ' lsu-t-warn') + '" data-mc="views-aligned"'
                                + ' data-mc-views-ok="' + (_va.ok ? 'true' : 'false') + '">'
                                + '态表：' + esc(_va.note)
                                + '</div>';
                        }
                    }
                    /* [P2-18 结构快照回归] 这一面的结构 hash：与上一次渲染比对，变了就把
                     *   「变了哪一节点」写出来 —— 只说「结构变了」等于没说，得能说清变了哪里。
                     *   存宿主（内核不存状态），冻结基线在 tests/v3511。 */
                    if (typeof s.memoryCenterStruct === 'function') {
                        const _st = s.memoryCenterStruct(body, { withSkeleton: true });
                        const _prev = plugin._mcStructLast || null;
                        plugin._mcStructLast = _st;
                        let _stNote = _st.note;
                        let _stSame = true;
                        if (_prev && typeof s.memoryCenterStructDiff === 'function') {
                            const _df = s.memoryCenterStructDiff(_prev.skeleton, _st.skeleton);
                            _stSame = _df.same;
                            if (!_df.same) _stNote = '结构变了：' + _df.note;
                        }
                        body += '<div class="ls-hint' + (_stSame ? '' : ' lsu-t-warn') + '" data-mc="struct"'
                            + ' data-mc-struct-hash="' + escAttr(_st.hash) + '"'
                            + ' data-mc-struct-total="' + String(_st.total) + '"'
                            + ' data-mc-struct-same="' + (_stSame ? 'true' : 'false') + '">'
                            + '结构：' + esc(_stNote)
                            + '</div>';
                    }
                    /* [P2-8 键盘全路径] 键盘读数：判据在内核（`memory-center.keyboardCoverage`），
                     *   面板只做一件事 —— 把**这一次真渲染出来的 body 串**递进去。
                     *   洞 > 0 就逐条具名印出来，不写「已支持键盘」这种自我声明。 */
                    const _kbd = (typeof s.memoryCenterKeyboardCoverage === 'function')
                        ? s.memoryCenterKeyboardCoverage(body) : null;
                    plugin._memoryCenterKbd = _kbd;
                    if (!_kbd) {
                        body += '<div class="ls-hint lsu-t-warn">宿主未接键盘判据出口（memoryCenterKeyboardCoverage）</div>';
                    } else {
                        body += '<div class="ls-hint' + (_kbd.ok ? '' : ' lsu-t-warn')
                            + '" data-mc-kbd="' + esc(_kbd.ok ? 'ok' : String(_kbd.reason || 'holes')) + '"'
                            + ' data-mc-kbd-reach="' + _kbd.reachable + '/' + _kbd.activatable + '">'
                            + (_kbd.ok
                                ? '键盘：' + _kbd.reachable + '/' + _kbd.activatable + ' 个可点元素在 Tab 序里 · Enter/Space 激活 · Esc 逐层退出'
                                : '键盘：' + esc(_kbd.note)
                                + ((_kbd.holes && _kbd.holes.length) ? ('（' + esc(_kbd.holes.map((h) => h.marker + ' ' + h.reason).join('；')) + '）') : ''))
                            + '</div>';
                    }
                }
            }
            else if (viewType === 'report') {
                // [v3.61] P24: 记忆全景 Markdown 报告导出
                const md = this.engine.exportMemoryReport();
                const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
                const a = document.createElement('a');
                a.href = URL.createObjectURL(blob);
                a.download = `lonsha-memory-report-${Date.now()}.md`;
                a.click();
                toast('记忆全景报告已导出', 'doc');
                body = '<div class="ls-hint"><i class="ls-ico" data-i="check-circle" data-tone="success" aria-hidden="true"></i>报告已下载。包含：概览/主角档案/生活小档案/羁绊网/卷摘要/史记/群像/悬念/日记/物品/大纲/审计统计全部 12 个板块。</div><pre style="max-height:300px;overflow:auto;font-size:11px;background:var(--ls-bg-1);padding:10px;border-radius:8px;white-space:pre-wrap;">' + esc(md.substring(0, 1500)) + '…</pre>';
            }

            /* [v3.303.0 M-O2] 提示必须与**本面板真有可点条目**一致：本函数有 22 个视图，
             *   而带 `data-opkind`（点下去会走 `_memOps`）的只有 9 类条目。
             *   修前无条件挂这条提示 => `lockedfacts` / `deltas` / `oplog` 等**一个可点条目都没有**
             *   的视图上也写着「点击条目可操作」，用户按提示点下去毫无反应 ——
             *   这正是本刀要清的形态（把「不可用」说成「可用」，比不提示更坏）。
             *   判据从**已渲染的 HTML 自身**取（`body` 里有没有 `data-opkind=` 标记），
             *   而不是另立一份「哪些视图可点」的名单 —— 名单会与渲染面漂移。 */
                        const renderLineageSheet = (targetId) => {
                const r = (typeof plugin.engine?.memoryLineageReplay === 'function')
                    ? plugin.engine.memoryLineageReplay({ itemId: targetId })
                    : null;
                if (!r || !r.ok) {
                    toast('无法生成沿革：' + ((r && r.reason) || '引擎不可用'), 'warn');
                    return;
                }
                const sm = r.summary || {};
                let html = `<div style="padding:10px;">`
                    + `<div style="font-weight:bold;margin-bottom:6px;"><i class="ls-ico" data-i="doc" aria-hidden="true"></i>记忆条目沿革：${esc(r.itemId)}</div>`
                    + `<div class="ls-hint" style="margin-bottom:8px;">共 ${sm.totalSteps} 步 (创建 ${sm.creates} · 修改 ${sm.updates} · 裁决 ${sm.verdicts} · 撤销 ${sm.revokes}) · ${sm.unavailableCount ? '<i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>存在缺失数据层' : '<i class="ls-ico" data-i="check-circle" data-tone="success" aria-hidden="true"></i>链路完整'}</div>`;
                if (!r.lineage.length) {
                    html += `<div class="ls-hint">该条目暂无历史变动记录。</div>`;
                } else {
                    html += r.lineage.map(step => `
                        <div style="border-left:2px solid var(--ls-accent);padding-left:8px;margin-bottom:8px;">
                            <div style="font-size:11px;color:var(--ls-muted);">第 ${step.step} 步 · [${esc(step.kind)}] · ${step.at ? new Date(step.at).toLocaleTimeString() : '初始'} · 由 ${esc(step.by)} 触发</div>
                            <div style="font-size:12px;margin:2px 0;">${esc(step.why)}</div>
                            <div style="font-size:11px;color:var(--ls-muted);">${esc(step.diff?.summary || '')}</div>
                            ${step.available === false ? `<div style="font-size:11px;color:var(--ls-warn);"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>原始数据缺失（缺层: ${esc(step.missingLayer || '未知')}）</div>` : ''}
                        </div>
                    `).join('');
                }
                html += `</div>`;
                makeSheet('lonsha-lineage-overlay', '记忆沿革回放', html);
            };
            const opHint = /\sdata-opkind=/.test(body || '') ? '<div class="ls-hint" style="color:var(--ls-accent);margin-bottom:6px;"><i class="ls-ico" data-i="lightbulb" data-tone="info" aria-hidden="true"></i>点击条目可操作（删除 / 提升重要度 / 标记完成）</div>' : '';
            /* [L13-O3] **根节点**必须带机读态。此前状态只泄在空态那块 hint 上：
             *   满态（ok）根节点完全无属性、机器读不出「这一面是好的」；
             *   且 27 个视图各写各的，新增视图必然漏。这里统一包一层，
             *   一处覆盖全部视图（含未来新增），不改任何既有分支体。
             *   `data-face-state` 取四态真值，`data-face-why` 是短横线英文 reason code。 */
            if (!body) {
                faceState.state = faceState.state === 'ok' ? 'empty' : faceState.state;
                faceState.code = faceState.code || 'no-data';
            }
            const _faceRoot = '<div class="ls-face-root" data-face-view="' + escAttr(viewType || '')
                + '" data-face-state="' + escAttr(faceState.state === 'ok' ? 'ok' : faceState.state)
                + '" data-face-why="' + escAttr(faceState.state === 'ok' ? '' : (faceState.code || 'unspecified')) + '">';
            const _bodyWrapped = _faceRoot + (body ? (opHint + body) : '<div class="ls-hint">暂无数据</div>') + '</div>';
            const ov = makeSheet('lonsha-browser-overlay', title, _bodyWrapped);
            /* [v3.472.0 · L22] 视图可达性**探针登记**：L22-O12 的 judgeOpen 吃的是
             *   「哪个视图真的开成了 / 抛了 / 找不到」——修前那份清单全仓零赋值，
             *   所以读数恒为 none（等于没测）。这里在**真开合点**回填，成功与失败都记。
             *   注意登记的是「面板真的挂上了 DOM」这一事实，不是「函数被调用过」。 */
            try {
                const _eng0 = plugin.engine;
                if (_eng0 && typeof _eng0.r22RecordOpenProbe === 'function') {
                    _eng0.r22RecordOpenProbe(String(viewType || ''), 'opened');
                    try { _eng0.r22ProductReadout(); } catch (e) { /* 读数失败不影响面板 */ }
                }
            } catch (e) { /* 探针非致命 */ }
            /* [v3.428.0 · L12-O4] 失败态留重试：抛错是可恢复的，不给按钮等于让人关面板重开。 */
            ov.querySelectorAll('.ls-face-retry').forEach(btn => {
                btn.addEventListener('click', () => { ov.remove(); plugin.showBrowser(viewType); });
            });
            ov.querySelectorAll('[data-opkind]').forEach(it => {
                it.addEventListener('click', () => {
                    plugin._memOps(it.dataset.opkind, it.dataset.opid, () => {
                        ov.remove();
                        plugin.showBrowser(viewType);
                    });
                });
            });

            /* [P1-5] 档案检索框：输入即走 showBrowser 重建。
             *   为什么不就地改 DOM：本仓反复记过「面板显示的」与「内核存的」各说一套的事故；
             *   重建让两份读数走同一条路径。
             *   重建后归还焦点与光标（否则每敲一个字就要重新点输入框 —— 等于不可用）。 */
            {
                const dq = ov.querySelector('#ls-dossier-q');
                if (dq) {
                    let _dqT = null;
                    dq.addEventListener('input', () => {
                        const v = String(dq.value || '');
                        if (_dqT) clearTimeout(_dqT);
                        _dqT = setTimeout(() => {
                            LS_DOSSIER_Q = v;
                            try {
                                ov.remove();
                                plugin.showBrowser('dossier');
                                setTimeout(() => {
                                    const ni = document.querySelector('#ls-dossier-q');
                                    if (!ni) return;
                                    try {
                                        ni.focus();
                                        ni.setSelectionRange(ni.value.length, ni.value.length);
                                    } catch (_fe) { /* 焦点归还失败不影响检索本身 */ }
                                }, 0);
                            } catch (e) { reportUiError(e, 'dossier-search'); }
                        }, 200);
                    });
                }
            }

            /* [P1-13] 注入回执深链：点了要真的滚到并展开那一栏，不是装饰按钮。
             *   找不到目标时**必须提示**（「这一类还没有条目可跳」），否则就是本仓点名的
             *   「按钮渲染了、点了没反应」。 */
            {
                const jumps = ov.querySelectorAll('[data-dossier-jump]');
                if (jumps && jumps.length) {
                    for (let ji = 0; ji < jumps.length; ji++) {
                        (function (btn) {
                            btn.addEventListener('click', () => {
                                const k = String(btn.dataset.dossierJump || '');
                                const target = ov.querySelector('[data-dossier-kind="' + k + '"]');
                                if (!target) { toast('这一类还没有条目可跳', 'warn'); return; }
                                try {
                                    target.open = true;
                                    if (typeof target.scrollIntoView === 'function') target.scrollIntoView({ block: 'start' });
                                } catch (e) { reportUiError(e, 'dossier-jump'); }
                            });
                        })(jumps[ji]);
                    }
                }
            }

            /* [P1-6] 档案导出：走 buildDossierMd（面板同源），失败必须报原因，不许静默。
             *   为什么不在渲染时就把 md 拼好塞进 data 属性：那会把整份档案塞进 DOM，
             *   面板一展开就多一份全文副本 —— 导出是按需动作，不是常驻载荷。 */
            {
                const xb = ov.querySelector('#ls-dossier-export');
                if (xb) {
                    xb.addEventListener('click', () => {
                        try {
                            const st6 = plugin.engine ? plugin.engine._dossierState : null;
                            const md6 = buildDossierMd(st6, window.LonShaDossierSchema || null);
                            const blob6 = new Blob([md6], { type: 'text/markdown;charset=utf-8' });
                            const a6 = document.createElement('a');
                            a6.href = URL.createObjectURL(blob6);
                            a6.download = 'lonsha-dossier-' + Date.now() + '.md';
                            a6.click();
                            toast('档案已导出（不含秘密正文）', 'doc');
                        } catch (e6) {
                            reportUiError(e6, 'dossier-export');
                            toast('导出失败：' + ((e6 && e6.message) || e6), 'warn');
                        }
                    });
                }
            }

            /* [v3.433.0 · L13-X2] whatif 交互绑定：选锚点 -> 只读推演 -> 受影响条目可点开核对。
             *   绑定块与视图渲染分离（与 xseries 同口径：先渲染再绑定，改一半必炸）。 */
            if (viewType === 'whatif') {
                const cfRun = (factId) => {
                    const cfCall = (typeof eng.counterfactualWhatIf === 'function')
                        ? eng.counterfactualWhatIf({ factId })
                        : null;
                    if (!cfCall || !cfCall.ok) {
                        const why = (cfCall && cfCall.reason) || 'engine-unavailable';
                        toast('推演未生效：' + why, 'warn');
                        const box0 = ov.querySelector('#ls-cf-result');
                        if (box0) box0.innerHTML = '<div class="ls-hint" data-ls-cf-face="absent"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>不可用 · ' + esc(why) + '</div>';
                        return;
                    }
                    const terms = cfCall.terms || [];
                    const layers = cfCall.layers || {};
                    let rh = '<div class="ls-hint" data-ls-cf-face="ok" style="margin-bottom:4px;"><i class="ls-ico" data-i="search" aria-hidden="true"></i>假设：<b>「' + esc(String(factId)) + '」没有发生</b>（hypothetical · 未写回）</div>';
                    rh += '<div style="font-size:11px;color:var(--ls-muted);margin-bottom:6px;">扫描 ' + esc(String(cfCall.poolsScanned)) + ' 个数据池 / ' + esc(String(cfCall.scannedCount)) + ' 条 · 锚词: '
                        + terms.slice(0, 5).map(t => esc(t)).join('、') + '</div>';
                    rh += '<div style="font-size:12px;margin-bottom:6px;">受影响 <b>' + esc(String(cfCall.affected.length)) + '</b> 条'
                        + '（铁律层 ' + esc(String(layers.FACT_BOUND || 0)) + ' / 推演层 ' + esc(String(layers.PLAUSIBLE_DEDUCTION || 0)) + '）</div>';
                    rh += (cfCall.affected.length === 0
                        ? '<div class="ls-hint">真的没有 —— 没有任何既有条目提到这条事实的词项。</div>'
                        : cfCall.affected.map(a => `
                            <div class="ls-item ls-clickable" data-cf-ref="${escAttr(a.ref)}" title="点开核对这条记录">
                                <div class="ls-item-meta">[${esc(a.pool)}] ${esc(a.layer)} · 命中词「${esc(a.term)}」 · hypothetical</div>
                                <div class="ls-item-text">${esc(a.preview)}</div>
                            </div>`).join(''));
                    const box = ov.querySelector('#ls-cf-result');
                    if (box) box.innerHTML = rh;
                    box.querySelectorAll('[data-cf-ref]').forEach(el => {
                        el.addEventListener('click', () => {
                            const rid = el.dataset.cfRef;
                            ov.remove();
                            plugin.showBrowser('oplog');
                            try { renderLineageSheet(rid); } catch (e) { toast('沿革回放失败：' + ((e && e.message) || e)); }
                        });
                    });
                };
                ov.querySelectorAll('[data-cf-fact]').forEach(el => {
                    el.addEventListener('click', () => cfRun(el.dataset.cfFact));
                });
            }
            /* ===== [v3.439.0 · L13-X3] 视角投影面交互绑定 =====
             * 为什么必须有这一段（而不是只渲染按钮）：
             *   本仓反复记过这一类——“按钮生成了、选择器也写了、但点了没反应”，
             *   只能靠人手点才发现。故判据 B4 会反向断言：每个 data-pov-pick 都必须能在
             *   本段里找到同名的绑定选择器。
             *
             * 三条口径（与 xseries / whatif 同规格）：
             *   ① 只在本视图挂，别的视图一个都不挂；
             *   ② 读数不就地改 DOM也不重算 —— 一律回到主机 `s.povProject({viewer})`，
             *      再把返回的档原样渲染（面板不重判）；
             *   ③ 可用性必须先判 —— 面不可用时报原因，**绝不把它渲染成一张空档的投影**。
             */
            if (viewType === 'povs') {
                const povCall = (viewer) => {
                    try {
                        if (typeof s.povProject !== 'function') return { ok: false, reason: 'host-method-missing' };
                        return s.povProject({ viewer: viewer });
                    } catch (e) { return { ok: false, reason: 'thrown: ' + ((e && e.message) || e) }; }
                };
                /* 五档的渲染形：标签取内核的 tierLabel（**面板不自己编一套**），
                 *   颜色逐档区分。盲档的正文已在内核行构造时被换成位串；
                 *   这里**不重做剥离**，只把已遮蔽的标记显式化（不同图标与提示）。 */
                const POV_TIER_STYLE = {
                    knows:     { icon: '', color: 'var(--ls-accent)' },
                    suspects:  { icon: '', color: 'var(--ls-warn)' },
                    believes:  { icon: '', color: 'var(--ls-warn)' },
                    blind:     { icon: '', color: 'var(--ls-text-3)' },
                    undecided: { icon: '—', color: 'var(--ls-text-3)' }
                };
                const povRow = (row) => {
                    const st = POV_TIER_STYLE[row.tier] || POV_TIER_STYLE.undecided;
                    const meta = [
                        st.icon + ' ' + esc(row.tierLabel || row.tier),
                        row.floor != null ? '楼层 ' + esc(String(row.floor)) : '',
                        row.source ? '来源 ' + esc(row.source) : '',
                        row.basis ? '依据 ' + esc(row.basis) : ''
                    ].filter(Boolean).join(' · ');
                    /* 盲档额外行：必须说清「正文不对外提供」，否则读者会把占位串当成真内容。 */
                    const blindNote = row.tier === 'blind'
                        ? '<div style="font-size:11px;color:' + st.color + ';margin-top:2px;">正文不对外提供：这一档只报存在性与依据。</div>' : '';
                    const believeNote = row.note
                        ? '<div style="font-size:11px;color:' + st.color + ';margin-top:2px;">' + esc(row.note) + '</div>' : '';
                    return `<div class="ls-item" data-pov-row="${escAttr(row.id)}" data-pov-tier="${escAttr(row.tier)}"${row.masked ? ' data-pov-masked="1"' : ''}>
                        <div class="ls-item-meta" style="color:${st.color};">${meta}</div>
                        <div class="ls-item-text">${esc(row.title)}</div>
                        ${blindNote}${believeNote}
                    </div>`;
                };
                const povRun = (viewer) => {
                    const r = povCall(viewer);
                    const box = ov.querySelector('#ls-pov-result');
                    if (!box) return;
                    if (!r || r.ok !== true) {
                        box.innerHTML = '<div class="ls-hint" data-pov-face="absent"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>不可用 · ' + esc((r && r.reason) || 'unknown') + '</div>';
                        return;
                    }
                    const c = r.counts || {};
                    let h = '<div class="ls-hint" data-pov-face="ok" style="margin-bottom:6px;">'
                        + '<i class="ls-ico" data-i="eye" aria-hidden="true"></i><b>' + esc(viewer) + '</b> 此刻的眼睛'
                        + (r.atKnown ? ' · 截至楼层 ' + esc(String(r.at)) : '')
                        + '</div>';
                    /* 五档读数一行报齐——**四档不相加成一个数**。
                     *   「判不了」单独一格，与「不知道」同行但不同字。 */
                    h += '<div style="font-size:12px;margin-bottom:6px;color:var(--ls-muted);">'
                        + '有据 ' + esc(String(c.knows || 0))
                        + ' · 起疑 ' + esc(String(c.suspects || 0))
                        + ' · 他以为 ' + esc(String(c.believes || 0))
                        + ' · 不知道 ' + esc(String(c.blind || 0))
                        + ' · 判不了 ' + esc(String(c.undecided || 0))
                        + (c.masked ? ' · 已遮蔽 ' + esc(String(c.masked)) + ' 条正文' : '')
                        + '</div>';
                    if (r.degraded) h += '<div class="ls-hint lsu-t-warn"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>内核自检已降级：这份投影不要拿去写正文。</div>';
                    for (const tier of ['knows', 'suspects', 'believes', 'blind', 'undecided']) {
                        const rows = (r.tiers && r.tiers[tier]) || [];
                        if (!rows.length) continue;
                        const st = POV_TIER_STYLE[tier];
                        h += '<div class="ls-group-title" data-pov-group="' + escAttr(tier) + '" style="color:' + st.color + ';">'
                            + st.icon + ' ' + esc((r.tiers[tier][0] || {}).tierLabel || tier) + ' · ' + rows.length + '</div>';
                        h += rows.map(povRow).join('');
                    }
                    if (!h) h = '<div class="ls-hint">这个角色在三本账里一条都无记录。</div>';
                    /* 科学声明：判不了不等于他不知道。 */
                    if ((c.undecided || 0) > 0) {
                        h += '<div class="ls-hint">「判不了」' + esc(String(c.undecided)) + ' 条<b>不等于</b>他不知道：是本模块没记录过，或名单没覆盖他。</div>';
                    }
                    box.innerHTML = h;
                };
                ov.querySelectorAll('[data-pov-pick]').forEach((btn) => {
                    btn.addEventListener('click', () => povRun(btn.dataset.povPick));
                });
            }
            /* [v3.430.0 · L12-X] 机制面动作绑定。五个动词是**封闭集**（与 xseries 视图里
             *   xbtn 生成的选择器一一对应）：表决通过 / 废止 / 删掉某人理解 / 静音 / 重开。
             *   三条口径：① 先写再刷新（刷新走同一视图重建，不就地改 DOM —— 就地改会让
             *   「面板显示的」与「内核存的」各说一套）；② 内核回 ok:false 时**必须提示原因**
             *   （静默失败会让人以为点没点上），且不刷新；③ 只在本视图挂，别的视图一个都不挂
             *   —— 早先版本把绑定写进了视图块、按钮写在渲染体里，两处各写一半，结果点了没反应。 */
            if (viewType === 'xseries') {
                const xcall = (fn, ...args) => {
                    try { return typeof s[fn] === 'function' ? s[fn](...args) : { ok: false, reason: 'host-method-missing' }; }
                    catch (e) { return { ok: false, reason: 'thrown: ' + ((e && e.message) || e) }; }
                };
                const bindX = (act, fn) => {
                    ov.querySelectorAll('[data-x="' + act + '"]').forEach((btn) => {
                        btn.addEventListener('click', () => {
                            const r = fn(btn);
                            if (!r || r.ok !== true) { toast('未生效：' + ((r && r.reason) || 'unknown')); return; }
                            ov.remove();
                            plugin.showBrowser('xseries');
                        });
                    });
                };
                bindX('rule-ratify', (b) => xcall('institutionRuleAct', 'ratify', { ruleId: b.dataset.id, ratifiedBy: ['卡作者'] }));
                bindX('rule-repeal', (b) => xcall('institutionRuleAct', 'repeal', { ruleId: b.dataset.id }));
                bindX('meaning-drop', (b) => xcall('meaningViewAct', 'drop', { symbolId: b.dataset.id, actor: b.dataset.actor || '' }));
                bindX('silence-mute', (b) => xcall('silenceExplainAct', 'mute', { topicId: b.dataset.id }));
                bindX('silence-reopen', (b) => xcall('silenceExplainAct', 'reopen', { topicId: b.dataset.id }));
            }

            /* ===== [v3.441.0 · L13-X4] 证据缺口面的交互绑定 =====
             * 为什么必须单独写这一段：本仓反复记过同一类事故 ——「按钮渲染了、选择器也写了、
             *   点了没反应」。判据会反向断言：每个 `data-gap-refill` / `data-gap-down`
             *   都必须能在这段里找到同名绑定选择器（少一个就红）。
             *
             * 三条口径：
             *   ① 只在本视图挂（`archive`），别的视图一个都不挂；
             *   ② 两个动作都不就地改 DOM —— 成功一律 `ov.remove()+showBrowser(同一视图)`，
             *      让「面板显示的」与「内核存的」走同一条重建路径（就地改会两处各说一套）；
             *   ③ 失败必须报原因，**不许静默**：点下去没反应与「点了但被拒」是两种事。
             */
            if (viewType === 'archive') {
                ov.querySelectorAll('[data-source-ref]').forEach((btn) => {
                    btn.addEventListener('click', () => {
                        const ref = String(btn.dataset.sourceRef || '');
                        if (!ref) { toast('改绑未生效：缺少证据引用', 'warn'); return; }
                        let preview = null;
                        try {
                            preview = (typeof s.evidenceSourceRebind === 'function')
                                ? s.evidenceSourceRebind({ ref })
                                : { ok: false, reason: 'host-method-missing' };
                        } catch (e) { preview = { ok: false, reason: 'thrown: ' + ((e && e.message) || e) }; }
                        if (!preview || preview.ok !== true) {
                            toast('无法预览改绑：' + ((preview && preview.reason) || 'unknown'), 'warn');
                            return;
                        }
                        const p = preview.preview || {};
                        const fields = (p.changes || []).map((x) => String(x.field) + ' ' + String(x.from) + ' ' + String(x.to)).join('；');
                        const promptText = '确认把 ' + ref + ' 改绑到第 ' + String(p.newFloor) + ' 楼？' + (fields ? '\\n差异：' + fields : '');
                        if (typeof window !== 'undefined' && typeof window.confirm === 'function' && !window.confirm(promptText)) return;
                        let applied = null;
                        try {
                            applied = s.evidenceSourceRebind({ ref, confirm: true });
                        } catch (e) { applied = { ok: false, reason: 'thrown: ' + ((e && e.message) || e) }; }
                        if (!applied || applied.ok !== true || applied.writes !== true) {
                            toast('改绑未生效：' + ((applied && applied.reason) || 'unknown'), 'warn');
                            return;
                        }
                        toast('已改绑：' + ref + ' 第' + String((applied.preview || {}).newFloor) + '楼', 'scope');
                        ov.remove();
                        plugin.showBrowser('archive');
                    });
                });
                /* 「去补证」只是**跳转**，不写任何东西：补证是人在 lockedfacts 页手打一条
                 *   正文事实，本面无法代劳（代劳就是模型无凭捏造补全）。 */
                ov.querySelectorAll('[data-gap-refill]').forEach((btn) => {
                    btn.addEventListener('click', () => {
                        const fid = btn.dataset.gapRefill || '';
                        ov.remove();
                        plugin.showBrowser('lockedfacts');
                        toast('去补证：先把这条的证据原文锁成事实（' + String(fid).slice(0, 24) + '），再回本页复扫', 'pencil');
                    });
                });
                /* 「降级为推测」是本期唯一写入：逐条、走宿主 `evidenceGapDowngrade`。
                 *   确认一步不可省 —— 它改的是事实来源，不是视图状态。 */
                ov.querySelectorAll('[data-gap-down]').forEach((btn) => {
                    btn.addEventListener('click', () => {
                        const fid = String(btn.dataset.gapDown || '');
                        if (!fid) { toast('未生效：条目缺少 factId', 'warn'); return; }
                        const why = String(btn.dataset.gapWhy || 'thin-evidence');
                        let r = null;
                        try {
                            r = (typeof s.evidenceGapDowngrade === 'function')
                                ? s.evidenceGapDowngrade({ factId: fid, why: why })
                                : { ok: false, reason: 'host-method-missing' };
                        } catch (e) { r = { ok: false, reason: 'thrown: ' + ((e && e.message) || e) }; }
                        if (!r || r.ok !== true) {
                            toast('降级未生效：' + ((r && r.reason) || 'unknown'), 'warn');
                            return;
                        }
                        /* 如实转述三件：改成什么来源 / 人读侧留痕成没成 / 是否幂等空转。
                         *   `delta` 以 `skipped:` 开头时**不能说成成功** —— 那是漏记。 */
                        const tail = String(r.delta || '');
                        const dTxt = tail === 'recorded' ? '已留痕（正史增量）'
                            : (tail === 'skipped:already-inferred' ? '同一来源，未重复落笔'
                                : ('留痕未成 · ' + tail));
                        toast('已降级：' + String(r.fromOrigin || '?') + ' ' + String(r.toOrigin || '?')
                            + ' · ' + dTxt, 'arrow-down');
                        ov.remove();
                        plugin.showBrowser('archive');
                    });
                });
            }

            /* ===== [v3.442.0 · L13-X6] 静音清单面的交互绑定（逐条解除） =====
             * 与 archive 块同一条纪律：渲染出的每个 `data-silence-lift` 都必须在这里有同名绑定，
             *   少一个就是「按钮在、点了没反应」（本仓反复治过的那一类事故）。
             *
             * 本面特有的一条：`ctx-only-muted` 必须**如实**报出来。
             *   本轮上下文静音（`ctx.mutedTopicIds`）是调用方给的，本面改不动 ——
             *   报成「已解除」就是假承诺：下一轮它还在。
             */
            if (viewType === 'silence') {
                ov.querySelectorAll('[data-silence-lift]').forEach((btn) => {
                    btn.addEventListener('click', () => {
                        const tid = String(btn.dataset.silenceLift || '');
                        if (!tid) { toast('未生效：按钮缺少 topicId', 'warn'); return; }
                        let r = null;
                        try {
                            r = (typeof s.silenceLift === 'function')
                                ? s.silenceLift({ topicId: tid })
                                : { ok: false, reason: 'host-method-missing' };
                        } catch (e) { r = { ok: false, reason: 'thrown: ' + ((e && e.message) || e) }; }
                        if (!r || r.ok !== true) {
                            const why = String((r && r.reason) || 'unknown');
                            /* 三态逐条按人话说：都在「没成」一侧，但下一步动作完全不同。 */
                            const human = why === 'ctx-only-muted'
                                ? '这条只是本轮上下文静音（本面改不动），要撤掉得重开对话或让调用方移除'
                                : (why === 'not-muted' ? '这条本来就没静音（可能刚被解除过）'
                                    : ('解除未生效：' + why));
                            toast(human, 'warn');
                            return;
                        }
                        toast('已解除：' + tid + '（' + String(r.from || 'mute') + ' ' + String(r.to || 'embrace') + '，其它静音不受影响）', 'unlock');
                        ov.remove();
                        plugin.showBrowser('silence');
                    });
                });
            }

            // [v3.63] lockedfacts 视图的交互绑定
            if (viewType === 'lockedfacts') {
                const addBtn = ov.querySelector('#ls-lf-add');
                const input = ov.querySelector('#ls-lf-input');
                if (addBtn && input) {
                    const doAdd = () => {
                        const text = (input.value || '').trim();
                        if (!text) { toast('请输入事实内容'); return; }
                        const curFloor = (window.SillyTavern?.getContext?.()?.chat?.length || 1) - 1;
                        s.lockFact ? s.lockFact(text) : s.summary.addLockedFact(text, curFloor);
                        toast('已锁定：' + text.slice(0, 30) + (text.length > 30 ? '…' : ''), 'lock');
                        plugin.showBrowser('lockedfacts');
                    };
                    addBtn.addEventListener('click', doAdd);
                    input.addEventListener('keydown', (e) => { if (e.key === 'Enter') doAdd(); });
                }
                ov.querySelectorAll('.ls-lf-del').forEach(btn => {
                    btn.addEventListener('click', () => {
                        const id = btn.dataset.lfid;
                        const fact = (s.summary.getLockedFacts() || []).find(f => f.id === id);
                        if (fact && confirm('解除锁定并从摘要保护中移除？\n\n' + fact.text)) {
                            s.unlockFact ? s.unlockFact(id) : s.summary.removeLockedFact(id);
                            toast('已解除锁定');
                            plugin.showBrowser('lockedfacts');
                        }
                    });
                });
            }

            // [v3.87] prequel 视图的保存绑定
            if (viewType === 'prequel') {
                const saveBtn = ov.querySelector('#ls-pq-save');
                /* [v3.444.0 · L13-X9] 传承清单的四态声明 / 撤销声明（委托绑定）。
                 * 二次确认在面板这一层先问一次，内核 confirm !== true 再卡一次
                 * （两层：面板问是防误点，内核卡是防绕过；只有一层时另一条路径就没守）。 */
                ov.querySelectorAll('[data-inh-act]').forEach(function (btn) {
                    btn.addEventListener('click', async function () {
                        const kind = String(btn.getAttribute('data-inh-act') || '');
                        const tr = String(btn.getAttribute('data-inh-tr') || '');
                        const art = String(btn.getAttribute('data-inh-art') || '');
                        const fate = String(btn.getAttribute('data-inh-fate') || '');
                        const NAME = { accepted: '后辈接纳', rejected: '拒绝继承', reformed: '改造再造', lost: '遗失于历史' };
                        const word = kind === 'revoke'
                            ? '撤销这条人工声明（撤完回到按转场记录推导出来的结果）'
                            : ('把这条声明为「' + (NAME[fate] || fate) + '」（会覆盖先前声明）');
                        if (!window.confirm('确定要' + word + '吗？')) return;
                        try {
                            let r;
                            if (kind === 'revoke') {
                                r = (typeof s.inheritanceRevokeDeclare === 'function')
                                    ? s.inheritanceRevokeDeclare({ confirm: true, transitionId: tr, artifactId: art })
                                    : { ok: false, reason: 'host-method-missing' };
                            } else {
                                r = (typeof s.inheritanceDeclare === 'function')
                                    ? s.inheritanceDeclare({ confirm: true, transitionId: tr, artifactId: art, fate: fate })
                                    : { ok: false, reason: 'host-method-missing' };
                            }
                            if (!r || r.ok !== true) { toast('未生效：' + String((r && r.reason) || 'unknown')); return; }
                            try { const cid = s.getCurrentChatId?.(); if (cid && s.storage?.save) await s.storage.save(cid, s.collectExport()); } catch (_) { }
                            plugin.showBrowser('prequel');
                        } catch (e) { toast('操作失败: ' + e.message); }
                    });
                });
                const ta = ov.querySelector('#ls-pq-text');
                if (saveBtn && ta) {
                    saveBtn.addEventListener('click', async () => {
                        const val = (ta.value || '').trim();
                        try {
                            if (!val) {
                                s.prequel?.clearPrequel?.();
                                toast('已清空前情资料');
                            } else {
                                const r = s.prequel.importPrequel(val);
                                if (!r.ok) { toast('内容为空'); return; }
                                toast(r.truncated ? ('已保存（超长截断至 ' + r.chars + ' 字符）') : ('已保存 ' + r.chars + ' 字符'), 'success');
                            }
                            const chatId = s.getCurrentChatId?.();
                            if (chatId) await s.storage.save(chatId, s.collectExport());
                            plugin.showBrowser('prequel');
                        } catch (e) { toast('保存失败: ' + e.message); }
                    });
                }
            }
            // [v3.74] B3: summaries 视图的手动补摘绑定
            if (viewType === 'summaries') {
                const addBtn = ov.querySelector('#ls-ms-add');
                const floorIn = ov.querySelector('#ls-ms-floor');
                const textIn = ov.querySelector('#ls-ms-text');
                if (addBtn && floorIn && textIn) {
                    const doAdd = () => {
                        const f = Number(floorIn.value);
                        const t = (textIn.value || '').trim();
                        if (!t) { toast('请输入摘要内容'); return; }
                        if (!Number.isFinite(f) || f < 0) { toast('请输入有效楼层号'); return; }
                        if (!s.summary?.addManualSummary) { toast('引擎版本过旧'); return; }
                        const r = s.summary.addManualSummary(f, t);
                        if (r) {
                            toast('已补录第 ' + f + ' 楼摘要', 'success');
                            if (eng?.bm25?.rebuild && s.summary?.getActiveSummaries) {
                                eng.bm25.rebuild(s.summary.getActiveSummaries().map(x => ({id: 'sum_' + x.floor, text: x.text, floor: x.floor, source: 'bm25'})));
                            }
                            plugin.showBrowser('summaries');
                        } else { toast('该楼层已有摘要'); }
                    };
                    addBtn.addEventListener('click', doAdd);
                    textIn.addEventListener('keydown', (e) => { if (e.key === 'Enter') doAdd(); });
                }
                // [v3.79] A: 一键批量补齐按钮（v3.76 引擎管线首次获得 UI 入口）
                const compBtn = ov.querySelector('#ls-ms-complete');
                if (compBtn) {
                    compBtn.addEventListener('click', async () => {
                        if (!s.summary?.completeMissingFloors) { toast('引擎版本过旧'); return; }
                        let missingN = 0;
                        try { missingN = s.summary.missingFloors((window.SillyTavern?.getContext?.()?.chat?.length || 1) - 1).length; } catch (e) { reportUiError(e, 'nonfatal') }
                        if (!missingN) { toast('无缺失楼层', 'success'); return; }
                        if (!confirm('发现 ' + missingN + ' 个缺失楼层（不含番外/用户楼）。\n将调用 LLM 批量补齐（每批最多 5 楼，本批补完后可再次点击续补）。\n继续？')) return;
                        compBtn.disabled = true; compBtn.textContent = '补齐中…';
                        try {
                            const chat = window.SillyTavern?.getContext?.()?.chat || [];
                            // [v2026.11 审计修] chatLookup 原样回传 m.mes => 思维链整段喂给补齐 LLM，
                            //   设定 echo（题材确认/文风指令）随摘要入库。先剥推理块再交（与主链路同语义）。
                            const _stripThink = (raw) => {
                                try { if (typeof s.stripThinkingText === 'function') return s.stripThinkingText(raw); } catch (e) { reportUiError(e, 'nonfatal'); }
                                return String(raw || '');
                            };
                            const r = await s.summary.completeMissingFloors(s.config.config, s.llm, (f) => _stripThink(String(chat?.[f]?.mes || '')), 5);
                            if (r?.skipped) { toast('上一批仍在进行中', 'warn'); }
                            else {
                                toast('已补齐 ' + (r.done || 0) + ' 楼' + (r.missing ? '（还剩 ' + r.missing + ' 楼）' : ''), 'success');
                                if (s.bm25?.rebuild && s.summary?.getActiveSummaries) {
                                    s.bm25.rebuild(s.summary.getActiveSummaries().map(x => ({id: "sum_" + x.floor, text: x.text, floor: x.floor, source: "bm25"})));
                                }
                                plugin.showBrowser('summaries');
                            }
                        } catch (e) { toast('补齐失败：' + (e.message || e), 'error'); }
                    });
                }
                // [v3.79] C: 番外楼标记/取消（替代控制台命令，柏宝书 bbs_omit 的 UI 入口）
                const omitIn = ov.querySelector('#ls-omit-floor');
                const omitMark = ov.querySelector('#ls-omit-mark');
                const omitUnmark = ov.querySelector('#ls-omit-unmark');
                if (omitIn && omitMark && omitUnmark) {
                    const setOmit = (mark) => {
                        const f = Number(omitIn.value);
                        if (!Number.isFinite(f) || f < 0) { toast('请输入有效楼层号'); return; }
                        try {
                            const chat = window.SillyTavern?.getContext?.()?.chat || [];
                            const m = chat[f];
                            if (!m) { toast('该楼层不存在'); return; }
                            m.extra = m.extra || {};
                            m.extra.lonsha_omit = mark;
                            toast(mark ? '第 ' + f + ' 楼已标记为番外（引擎将彻底忽略）' : '第 ' + f + ' 楼已取消番外标记', (mark ? 'film' : 'undo'));
                            if (mark && s.summary?.removeByFloor) { try { s.summary.removeByFloor(f); } catch (e) { reportUiError(e, 'nonfatal') } }
                        } catch (e) { toast('操作失败：' + (e.message || e)); }
                    };
                    omitMark.addEventListener('click', () => setOmit(true));
                    omitUnmark.addEventListener('click', () => setOmit(false));
                }
            }

            // [v3.68] A: deltas 视图的手动确证绑定
            if (viewType === 'deltas') {
                ov.querySelectorAll('.ls-delta-confirm').forEach(btn => {
                    btn.addEventListener('click', () => {
                        const dsum = btn.dataset.dsum;
                        const n = s.deltaBook?.confirm?.(dsum) || 0;
                        if (n > 0) {
                            toast('已确证 ' + n + ' 条增量事实', 'success');
                            plugin.showBrowser('deltas');
                        } else {
                            toast('未找到匹配的待定项');
                        }
                    });
                });
            }

            // [v3.59] B2: OpLog 楼层过滤交互（输入楼层号实时过滤该楼事件）
            const floorFilter = ov.querySelector('#lonsha-oplog-floor-filter');
            const oplogRows = ov.querySelector('#lonsha-oplog-rows');
            if (viewType === 'oplog') {
                ov.querySelectorAll('.ls-tomb-restore').forEach((btn) => btn.addEventListener('click', () => {
                    const char = btn.dataset.tombChar || '';
                    const id = btn.dataset.tombId || '';
                    const ok = s.charMem?.restoreMemory?.(char, id);
                    toast(ok ? '已恢复记忆（原 id 保留）' : '恢复失败：找不到软删条目', (ok ? 'undo' : ''));
                    if (ok) { try { plugin._memPersist?.(); } catch (_) {} ov.remove(); plugin.showBrowser('oplog'); }
                }));
                ov.querySelectorAll('.ls-tomb-purge').forEach((btn) => btn.addEventListener('click', () => {
                    const char = btn.dataset.tombChar || '';
                    const id = btn.dataset.tombId || '';
                    if (!window.confirm('彻底清除后无法恢复，确认继续？')) return;
                    const ok = s.charMem?.purgeTombstone?.(char, id, { confirm: true });
                    toast(ok ? '已彻底清除软删记录' : '清除失败：找不到软删条目');
                    if (ok) { try { plugin._memPersist?.(); } catch (_) {} ov.remove(); plugin.showBrowser('oplog'); }
                }));
            }
            /* ===== [v3.443.0 · L13-X8] 「撤销本轮写入」的交互绑定 =====
             * 二次确认是硬门槛：误点一次就把整轮写入抹掉 —— confirm 必须在这里问，
             *   内核侧也另有一道 `confirm !== true => 拒绝`（两层，任一层漏都不至于误删）。
             * 撤销后必须在本仓审计链（opLog）留一条：否则「谁在什么时候撤了哪一轮」
             *   在账上凭空消失，而这正是本面存在的理由。
             */
            if (viewType === 'oplog') {
                ov.querySelectorAll('[data-round-undo]').forEach((btn) => {
                    btn.addEventListener('click', () => {
                        if (!window.confirm('撤销本轮生成新增的记忆条目？\n\n· 只回滚本轮**新增**的条目；\n· 本轮**修改**过的条目不会被改回去（只标待复核）；\n· 本轮删除过的条目不可恢复（正文未留）。\n\n确认继续？')) return;
                        let removers = null;
                        try { removers = (typeof s._roundRemovers === 'function') ? s._roundRemovers() : null; } catch (_e) { removers = null; }
                        if (!removers) { toast('撤销未执行：宿主没提供删除口（本面不自己删账）', 'warn'); return; }
                        let r = null;
                        try {
                            r = (typeof s.roundUndo === 'function')
                                ? s.roundUndo({ confirm: true, removers: removers })
                                : { ok: false, reason: 'host-method-missing' };
                        } catch (e) { r = { ok: false, reason: 'thrown: ' + ((e && e.message) || e) }; }
                        if (r && r.reason === 'nothing-to-undo') { toast('本轮没有新增条目，没什么可撤的'); return; }
                        const cnt = (r && r.counts) || {};
                        if (!r || r.ok !== true) {
                            toast('撤销未完成：' + String((r && r.reason) || 'unknown') + '（已撤 ' + (cnt.removed || 0) + ' 条 / 失败 ' + (cnt.failed || 0) + ' 条）', 'warn');
                        } else {
                            toast('已撤销本轮新增 ' + (cnt.removed || 0) + ' 条（本轮改过的条目保持原样，只标待复核）', 'undo');
                        }
                        /* 留账：撤了几条 / 失败几条 / 哪一轮。记账本身失败不得回滚已完成的撤销。 */
                        try {
                            s.opLog?.log('rollback', 'undo-round',
                                'seq ' + String((r && r.seq) === null || (r && r.seq) === undefined ? '—' : r.seq) + ' · 撤 ' + (cnt.removed || 0) + ' 失败 ' + (cnt.failed || 0),
                                (typeof s._currentFloor === 'number' ? s._currentFloor : null),
                                String((r && r.reason) || 'ok'));
                        } catch (_e) { /* 记账失败不影响撤销结果 */ }
                        try { plugin._memPersist?.(); } catch (_e) {}
                        ov.remove();
                        plugin.showBrowser('oplog');
                    });
                });
            }
            if (floorFilter && oplogRows && viewType === 'oplog' && s.opLog?.entries) {
                const allRows = Array.from(oplogRows.children);
                floorFilter.addEventListener('input', () => {
                    const q = floorFilter.value.trim();
                    if (!q) { allRows.forEach(r => r.style.display = ''); return; }
                    const fl = Number(q);
                    allRows.forEach(r => {
                        // 从条目 meta 行提取楼层（"第N楼"或"—"）
                        const m = r.querySelector('.ls-item-meta')?.textContent || '';
                        const match = /第(\d+)楼/.exec(m);
                        r.style.display = (match && Number(match[1]) === fl) ? '' : 'none';
                    });
                });
            }
            // [v3.310.0 · M-X1] 记忆控制中心的交互绑定
            /*   三条纪律（与内核的分工，不在面板里重写）：
             *   ① **事件 -> 内核动作名**，不在这里算条件（条件归一在内核 buildSpec）；
             *   ② 处置类动作（`row.*` / `saved.*` / `query.save`）走 `_memoryCenterHandlers`；
             *      宿主没接的 handler => 内核已把它降级为 `unavailable`，这里如实提示「未接」，
             *      **不假装成功**（本仓最贵的老账就是把「不可用」说成「可用」）；
             *   ③ 每次交互都重跑一次 dispatch（界面显示的永远是**这一次**的真结果）。 */
            if (viewType === 'memorycenter') {
                /* 空白态**取自内核**（`memoryCenterBlankState()`），不在这里手抄字段表 ——
                 *   手抄一次就是**第二套字段清单**：内核日后加一格条件而面板没跟上，
                 *   界面会静默少一格（本仓治理过多轮的「两份口径」，也是本刀特意单开
                 *   一个宿主出口的理由）。内核不可达时给空壳并把归因留在别处
                 *   （`memoryCenterDescribe()` 报 module-unavailable），
                 *   不在这里编一份「看起来完整」的假状态 —— 那会把不可用伪装成可用。 */
                const mcState = () => {
                    if (plugin._memoryCenterState) return plugin._memoryCenterState;
                    const b = (typeof s.memoryCenterBlankState === 'function') ? s.memoryCenterBlankState() : null;
                    plugin._memoryCenterState = b || {};
                    return plugin._memoryCenterState;
                };
                const rerender = () => { ov.remove(); plugin.showBrowser('memorycenter'); };
                ov.querySelectorAll('[data-mc="f"]').forEach((el) => {
                    const commit = () => {
                        if (typeof s.memoryCenterStep !== 'function') return;
                        const face = s.memoryCenterStep(mcState(), 'filter', { key: el.dataset.k, value: el.value });
                        plugin._memoryCenterState = face.state || plugin._memoryCenterState;
                    };
                    el.addEventListener('change', commit);
                    el.addEventListener('keydown', (e) => { if (e.key === 'Enter') { commit(); rerender(); } });
                });
                ov.querySelectorAll('[data-mc="apply"]').forEach((b2) => b2.addEventListener('click', () => {
                    ov.querySelectorAll('[data-mc="f"]').forEach((el) => {
                        if (typeof s.memoryCenterStep !== 'function') return;
                        const face = s.memoryCenterStep(mcState(), 'filter', { key: el.dataset.k, value: el.value });
                        plugin._memoryCenterState = face.state || plugin._memoryCenterState;
                    });
                    rerender();
                }));
                /* [P2-7 大账分页] 翻页与「跳页 / 末页 / 每页条数」走**同一个内核动作 `page`**：
                 *   一个回写点（面板不自己算页码），差别只在 payload（page 或 pageSize）。
                 *   修前只有上一页/下一页：900 条的账 30 页只能一页页点。 */
                const applyPageStep = (payload) => {
                    if (typeof s.memoryCenterStep !== 'function') return;
                    const face = s.memoryCenterStep(mcState(), 'page', payload);
                    plugin._memoryCenterState = face.state || plugin._memoryCenterState;
                    rerender();
                };
                ov.querySelectorAll('[data-mc="page"]').forEach((b2) => b2.addEventListener('click', () => {
                    applyPageStep({ page: Number(b2.dataset.page) });
                }));
                ov.querySelectorAll('[data-mc="page-ctl"]').forEach((el) => {
                    const fire = () => {
                        const role = el.dataset.role;
                        if (role === 'size') { applyPageStep({ pageSize: Number(el.value) }); return; }
                        const input = ov.querySelector('[data-mc-page-input]');
                        applyPageStep({ page: Number(role === 'last' ? el.dataset.page : (input ? input.value : 1)) });
                    };
                    el.addEventListener('click', fire);
                    if (el.tagName === 'SELECT') el.addEventListener('change', fire);
                });
                /* [v3.325.0 · M3-O8] 组织层交互（资料页 / 详情进出 / 选区 / 批量档位）。
                 *   三条纪律与上面同：① 事件 -> 内核动作名，不在面板里算；② 状态只从 face.state 回写
                 *   （面板不得自己拼一份）；③ 每次交互都重跑一次 dispatch，界面显示的**永远是这一次**的真结果。
                 *   「进出详情保留筛选与页码」的保证来自内核 `navigate()`（它只动组织态），
                 *     面板这里**不重建状态**——重建一次就等于把页码与筛选条件丢掉。 */
                const stepOrg = (action, payload) => {
                    if (typeof s.memoryCenterStep !== 'function') return;
                    const face = s.memoryCenterStep(mcState(), action, payload);
                    plugin._memoryCenterState = face.state || plugin._memoryCenterState;
                    rerender();
                };
                ov.querySelectorAll('[data-mc="profile"]').forEach((b2) => b2.addEventListener('click', () => {
                    stepOrg('profile', { to: 'profile', profile: b2.dataset.profile });
                }));
                ov.querySelectorAll('[data-mc="lineage"]').forEach((btn) => {
                    btn.addEventListener('click', (e) => {
                        e.stopPropagation();
                        renderLineageSheet(btn.dataset.ref);
                    });
                });
                ov.querySelectorAll('[data-mc="select"]').forEach((cb) => cb.addEventListener('click', (ev) => {
                    /* 阻止标签点击再触发一次 change（否则同一次点击会来回翻转两遍 = 看上去「点不动」）。 */
                    if (ev) ev.stopPropagation();
                    stepOrg('select', { ref: cb.dataset.ref, mode: 'toggle' });
                }));
                ov.querySelectorAll('[data-mc="select-remove"]').forEach((cb) => cb.addEventListener('click', (ev) => {
                    /* [P2-5] 已选清单里逐条移出选区（与行勾选分开：行勾选是 toggle，这里是定向 remove）。 */
                    if (ev) ev.stopPropagation();
                    stepOrg('select', { ref: cb.dataset.ref, mode: 'remove' });
                }));
                ov.querySelectorAll('[data-mc="select-page"]').forEach((b2) => b2.addEventListener('click', () => {
                    /* [P2-5] 全选 / 反选本页：refs 只取**当前真渲染出来的本页行**，
                     *   不取「条件命中全集」—— 没渲染出来的条目用户看不见，替他选中就是盲处置。 */
                    const refs = Array.from(ov.querySelectorAll('.ls-mc-rows .ls-mc-row[data-ref]'))
                        .map((r) => r.dataset.ref).filter(Boolean);
                    stepOrg('select', { mode: b2.dataset.mode, refs: refs });
                }));
                ov.querySelectorAll('[data-mc="select-clear"]').forEach((b2) => b2.addEventListener('click', () => {
                    stepOrg('select', { mode: 'clear' });
                }));
                ov.querySelectorAll('[data-mc="batch"]').forEach((b2) => b2.addEventListener('click', () => {
                    stepOrg('batch', { action: b2.dataset.batchAction });
                }));
                ov.querySelectorAll('[data-mc="detail-back"]').forEach((b2) => b2.addEventListener('click', () => {
                    stepOrg('navigate', { to: 'list' });
                }));
                /* [P2-8 键盘全路径] Esc 逐层退出：先关**最里面那层**，都接不住才关整页。
                 *   为什么挂在 ov 上而不是改骨架里的 document 监听：keydown 从焦点元素冒泡到
                 *   overlay 再冒到 document，这里 stopPropagation 就拦在骨架那层之前 ——
                 *   骨架的「Esc 关整页」保持原样（v3.472 T3 拿它当逐字锚点）。
                 *   为什么必须有它：行内编辑框里按 Esc 把整页收走 = 正在改的正文连页面一起消失。 */
                if (ov && typeof ov.addEventListener === 'function') {
                    ov.addEventListener('keydown', (e) => {
                        if (!e || e.key !== 'Escape') return;
                        const box = ov.querySelector('[data-mc-inline-editor]');
                        if (box) {
                            e.preventDefault(); e.stopPropagation();
                            const cancel = box.querySelector('[data-mc-inline-cancel]');
                            if (cancel) { try { cancel.click(); } catch (_e10) { } return; }
                            box.remove(); return;
                        }
                        const lf = plugin._memoryCenterLastFace;
                        if (lf && lf.view === 'detail') { e.preventDefault(); e.stopPropagation(); stepOrg('navigate', { to: 'list' }); }
                    });
                }
                /* [P2-12 二次确认] 面板内确认条（不用 window.confirm：移动端不可样式化、也没法被测）。
                 *   两击状态机在内核 `confirmStep`（武装/放行/超时），这里只负责把它画出来。
                 *   取消与超时都清武装并留一条台账 —— 「差点删掉」也是要能回看的事实。 */
                /* [P2-15 i18n 键表] 面板取词一律经宿主出口（settings-ui 不能 require 内核）。
                 *   拿不到就返回 `[missing:键]` 让它**在按钮上现形**，不静默回落到中文硬编码 ——
                 *   一旦兜回字面量，「文案走键表」就变成只在内核里成立的空话，面板改名照样跑绿。 */
                const mcI18n = (key, vars) => {
                    try {
                        if (typeof s.memoryCenterI18nText === 'function') return String(s.memoryCenterI18nText(key, vars));
                    } catch (_eI18n) { }
                    return '[missing:' + String(key || '') + ']';
                };
                const mcConfirmLogPush = (id, ref, outcome, desc) => {
                    plugin._mcConfirmLog = plugin._mcConfirmLog || [];
                    plugin._mcConfirmLog.push({ ts: Date.now(), id: String(id || ''), ref: String(ref || ''), outcome: String(outcome || ''), layer: 'ui', desc: String(desc || '') });
                    if (plugin._mcConfirmLog.length > 40) plugin._mcConfirmLog.shift();
                };
                const mcConfirmBar = (host, id, ref, face, st) => {
                    if (!host || typeof document === 'undefined') return null;
                    const prev = host.querySelector('[data-mc-confirm-bar]');
                    if (prev) prev.remove();
                    const bar = document.createElement('div');
                    bar.className = 'ls-confirm-inline';
                    bar.setAttribute('data-mc-confirm-bar', String(id));
                    bar.setAttribute('data-mc-confirm-level', String(face.level));
                    bar.setAttribute('data-mc-confirm-ref', String(ref || ''));
                    bar.innerHTML = '<i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>'
                        + '<span data-mc-confirm-text>' + esc(mcI18n('mc.confirm.hint', {
                            label: String(face.text || id),
                            undo: face.undoable ? '（这一条可恢复）' : '（这一条不可原地恢复）'
                        })) + (st && st.note ? ' · ' + esc(st.note) : '') + '</span>'
                        + '<button type="button" class="ls-btn ls-btn-danger" data-mc-confirm-yes>' + esc(mcI18n('mc.confirm.yes')) + '</button>'
                        + '<button type="button" class="ls-btn" data-mc-confirm-no>' + esc(mcI18n('mc.confirm.no')) + '</button>';
                    bar.querySelector('[data-mc-confirm-yes]').addEventListener('click', () => {
                        bar.remove();
                        /* 不放行、也不清武装：把第二击交回原按钮，让同一条状态机判「这是第二下」。 */
                        try { host.click(); } catch (_e12) { }
                    });
                    bar.querySelector('[data-mc-confirm-no]').addEventListener('click', () => {
                        bar.remove(); plugin._mcPendingConfirm = null;
                        mcConfirmLogPush(id, ref, 'cancelled', face.label || '');
                        toast('已取消：' + (face.label || id) + '（一个字都没动）');
                    });
                    host.appendChild(bar);
                    return bar;
                };
                /* [P2-13 动作回执] 每次动作都留一条 result 行：成功 / 部分成功 / 失败。
                 *   为什么不能只 toast：toast 一闪就没；「部分成功」在 toast 里必然被说成一边。 */
                const mcReceiptPush = (id, ref, res) => {
                    plugin._mcReceipts = plugin._mcReceipts || [];
                    const face = (typeof s.memoryCenterReceipt === 'function') ? s.memoryCenterReceipt(res) : null;
                    if (!face) return null;
                    plugin._mcReceipts.push({
                        actionId: id, ref: ref, status: face.status, ok: face.ok, reason: face.reason,
                        changed: face.changed === true, done: face.done, failed: face.failed,
                        text: face.text, at: Date.now()
                    });
                    if (plugin._mcReceipts.length > 40) plugin._mcReceipts.shift();
                    return face;
                };
                /** 破坏性动作的统一入口：第一次调用只武装并返回 false。 */
                const mcArm = (host, id, ref, face) => {
                    const st = (typeof s.memoryCenterConfirmStep === 'function')
                        ? s.memoryCenterConfirmStep(plugin._mcPendingConfirm || null, id, ref, Date.now())
                        : { status: 'armed', pending: { id: id, ref: ref, ts: Date.now() }, note: '面板两击状态机不在场' };
                    if (st.status === 'second') { plugin._mcPendingConfirm = null; return true; }
                    plugin._mcPendingConfirm = st.pending || null;
                    mcConfirmLogPush(id, ref, st.status === 'expired' ? 'expired' : 'armed', face.label || '');
                    mcConfirmBar(host, id, ref, face, st);
                    return false;
                };
                ov.querySelectorAll('[data-mc="audit-undo"]').forEach((b2) => b2.addEventListener('click', async () => {
                    /* 撤销走**既有** undoLastOp（它自己 pop + 落盘 + 具名 toast），面板不另写
                     *   一套 pop 逻辑 —— 否则会出现「点了没撤」或「撤了别的项」。 */
                    /* [P2-12] 撤销栈顶也是破坏性（它改的是状态，不是只读视图）：先问一句。 */
                    const _af = (typeof s.memoryCenterConfirmFace === 'function') ? s.memoryCenterConfirmFace('audit.undo', {}) : null;
                    if (_af && _af.destructive && !mcArm(b2, 'audit.undo', '', _af)) return;
                    const ok = await plugin.undoLastOp();
                    if (ok) { ov.remove(); plugin.showBrowser('memorycenter'); }
                }));
                ov.querySelectorAll('[data-action]').forEach((b2) => b2.addEventListener('click', () => {
                    if (b2.disabled || b2.getAttribute('aria-disabled') === 'true') { toast('该动作不可用（宿主未接 handler）'); return; }
                    const id = b2.dataset.action;
                    const ref = b2.dataset.ref || '';
                    const h = (plugin._memoryCenterHandlers || {})[id];
                    if (id === 'row.edit') {
                        const row = b2.closest('.ls-mc-row[data-memory="true"]');
                        if (!row) { toast('该条不是可编辑的角色记忆'); return; }
                        if (row.querySelector('[data-mc-inline-editor]')) return;
                        /* 初值必须取 **owner 原文**（face.memoryRows 的 memoryItem.text）：
                         *   `.ls-item-text` 是 memory-center 经 MAX_TEXT=160 截断后的显示串，
                         *   而 owner slot 允许 200 字。用显示串当初值 => 编辑长记忆会把尾部
                         *   静默截掉并写回 slot（数据损坏）。face 缺席才退回 DOM，且点名降级。 */
                        const _rows = (plugin._memoryCenterLastFace && Array.isArray(plugin._memoryCenterLastFace.memoryRows))
                            ? plugin._memoryCenterLastFace.memoryRows : [];
                        const _hit = _rows.find((x) => x && x.ref === ref);
                        const _owner = _hit && _hit.memoryItem ? _hit.memoryItem.text : null;
                        if (_owner == null && typeof console !== 'undefined') {
                            console.warn('[L13-O2] face.memoryRows 缺席，行内编辑初值降级为显示串（可能已截断）：' + ref);
                        }
                        const current = _owner == null ? (row.querySelector('.ls-item-text')?.textContent || '') : String(_owner);
                        /* [P2-3 行内编辑不截断] 上限只在**写入面**判（owner slot 200 字），编辑框
                         *   **刻意不设 maxlength**：maxlength 会让浏览器静默吃掉粘贴超出的字符，
                         *   用户以为粘全了、实际尾部已丢 —— 那正是本项要消灭的静默截断。
                         *   改为照实显示 `n/200`，超限当场具名报「一个字都没写入」，不替用户删字。 */
                        const EDIT_LIMIT = 200;
                        const box = document.createElement('div'); box.setAttribute('data-mc-inline-editor', 'true');
                        box.style.cssText = 'display:flex;gap:6px;align-items:flex-start;margin-top:6px;';
                        box.innerHTML = '<textarea class="ls-textarea" style="min-height:72px;flex:1;"></textarea><span class="ls-mc-inline-count" data-mc-inline-count></span><button class="ls-btn ls-btn-primary" data-mc-inline-save>保存</button><button class="ls-btn" data-mc-inline-cancel>取消</button>';
                        const _ta = box.querySelector('textarea');
                        const _cnt = box.querySelector('[data-mc-inline-count]');
                        const syncCount = () => {
                            const n = String(_ta.value || '').length;
                            _cnt.textContent = n + '/' + EDIT_LIMIT;
                            _cnt.style.color = n > EDIT_LIMIT ? 'var(--ls-warn)' : '';
                        };
                        _ta.value = current; syncCount();
                        _ta.addEventListener('input', syncCount);
                        row.appendChild(box); _ta.focus();
                        /* [P2-8] 取消与 Esc 走**同一条**关闭路径，且都把焦点还回刚才那一下：
                         *   焦点留在被移除的编辑框上，键盘用户的 Tab 序会从文档头重来 = 丢了位置。 */
                        box.__lsOwner = b2;
                        const closeBox = () => {
                            const owner = box.__lsOwner;
                            box.remove();
                            if (owner && owner.focus) { try { owner.focus(); } catch (_e11) { } }
                        };
                        box.querySelector('[data-mc-inline-cancel]')?.addEventListener('click', closeBox);
                        box.querySelector('[data-mc-inline-save]')?.addEventListener('click', async () => {
                            if (typeof h !== 'function') { toast('该动作未接：' + id); return; }
                            const value = String(_ta.value || '');
                            const n = value.trim().length;
                            if (n > EDIT_LIMIT) {
                                toast('未写入：正文 ' + n + ' 字，超过上限 ' + EDIT_LIMIT + ' 字');
                                return;
                            }
                            await h.call(plugin, { ref: ref, text: value, state: mcState(), face: plugin._memoryCenterLastFace });
                        });
                        return;
                    }
                    if (typeof h !== 'function') { toast('该动作未接：' + id); return; }
                    try {
                        /* [P2-12 二次确认] 第一层在面板：破坏性动作第一击只武装、只出确认条，不调 handler。
                         *   放在 try 里是为了让「分派处」保持 `if (typeof h !== 'function') ... \n try {`
                         *   这一对相邻行不动 —— v3495 拿它当段尾逐字锚点。 */
                        const _face = (typeof s.memoryCenterConfirmFace === 'function') ? s.memoryCenterConfirmFace(id, {}) : null;
                        let _confirmed = false;
                        if (_face && _face.destructive) {
                            if (!mcArm(b2, id, ref, _face)) return;
                            _confirmed = true;
                            mcConfirmLogPush(id, ref, 'done', _face.label || '');
                        }
                        /* confirm 只对破坏性动作有意义；出口闸门按它决定放行还是拒收（第二层）。 */
                        const _ret = h.call(plugin, { ref: ref, state: mcState(), face: plugin._memoryCenterLastFace, confirm: _confirmed === true });
                        /* [P2-13] handler 可能同步返回、也可能返回 Promise —— 两种都要落回执。
                         *   不返回结构化结果的（只切视图 / 只 toast）按 void 记「成功」，不假装有数字。 */
                        Promise.resolve(_ret).then((r) => { mcReceiptPush(id, ref, r === undefined ? { ok: true, void: true } : r); })
                            .catch((e2) => { mcReceiptPush(id, ref, { ok: false, reason: 'thrown', text: String(e2 && e2.message ? e2.message : e2) }); });
                    } catch (e) {
                        mcReceiptPush(id, ref, { ok: false, reason: 'thrown', text: String(e && e.message ? e.message : e) });
                        toast('动作失败：' + (e && e.message ? e.message : e));
                    }
                }));
            }

            // 浏览器里加一个返回按钮
            const back = document.createElement('div');
            back.className = 'ls-btn';
            // [v3.38] 撤销上次人工操作按钮
            const auditCount = (plugin._auditStack && plugin._auditStack.length) || 0;
            if (auditCount > 0) {
                const undoBtn = document.createElement('div');
                undoBtn.className = 'ls-btn';
                undoBtn.style.background = 'var(--ls-line)';
                undoBtn.style.color = 'var(--ls-warn)';
                undoBtn.style.marginBottom = '6px';
                undoBtn.textContent = `撤销上次修改（剩余可撤销: ${auditCount}）`;
                undoBtn.addEventListener('click', async () => {
                    await plugin.undoLastOp();
                    ov.remove();
                    plugin.showBrowser(viewType);
                });
                ov.querySelector('.lonsha-sheet-body').appendChild(undoBtn);
            }
            back.textContent = '返回状态总览';
            back.addEventListener('click', () => { ov.remove(); plugin.showStatsPanel(); });
            ov.querySelector('.lonsha-sheet-body').appendChild(back);
        };
    };
    if (typeof window !== 'undefined') window.LonShaSettingsPageMemory = ROOT.LonShaSettingsPageMemory;
    if (typeof globalThis !== 'undefined') globalThis.LonShaSettingsPageMemory = ROOT.LonShaSettingsPageMemory;
})();
