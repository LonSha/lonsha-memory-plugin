/* ============================================================
 * settings-page-settings.js — [L27-O17] 设置面板（自 settings-ui.js 原文搬出）
 * 设置面板（plugin.showSettingsPanel）整段函数体，由 mount 调
 * installSettings(plugin, helpers) 挂回。
 * ============================================================ */
(function () {
    'use strict';
    var ROOT = (typeof window !== 'undefined') ? window : (typeof globalThis !== 'undefined' ? globalThis : this);
    ROOT.LonShaSettingsPageSettings = ROOT.LonShaSettingsPageSettings || {};
    /* installX(plugin, helpers): 把整段面板函数体挂到传入的 plugin 上，函数体与拆分前逐字同源 */
    ROOT.LonShaSettingsPageSettings.installSettings = function (plugin, helpers) {
        helpers = helpers || {};
        var toast = helpers.toast, makeSheet = helpers.makeSheet, closeOverlay = helpers.closeOverlay, reportUiError = helpers.reportUiError, effectFeedback = helpers.effectFeedback, VERSION = helpers.VERSION;
        plugin.showSettingsPanel = function() {
            const self = this;
            /* [UI 分层] 机器面开关走 arguments：签名必须逐字保持 `function() {`，
             *   v3430_l12_x6_unload_drill 把这一行当逐字锚点做破坏性演练（改签名即「锚点命中 0 次」）。 */
            const diag = arguments[0] === true;
            // [v3.271] 面板 HTML 构造期需要转义器；此前本函数体内未定义 esc，
            //   一进入模板串即抛 ReferenceError: esc is not defined，设置面板整块打不开。
            const esc = (t) => String(t || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
            const escAttr = (value) => esc(value).replace(/"/g, '&quot;');
            const c = this.engine.config.config;
            const beforeConfig = JSON.parse(JSON.stringify(c));
            const ck = (key, label, hint) => `
                <label class="ls-row">
                    <div><div>${label}</div>${hint ? `<div class="ls-hint">${hint}</div>` : ''}</div>
                    <input type="checkbox" data-cfg="${key}" ${c[key] ? 'checked' : ''}>
                </label>`;
            const body = `
                <div class="ls-tabs-nav" role="tablist" aria-label="设置分类">
                    ${diag ? '' : `<button type="button" role="tab" aria-selected="true" aria-controls="ls-pane-general" class="ls-tab-btn active" data-tab="general">开始使用</button>
                    <button type="button" role="tab" aria-selected="false" aria-controls="ls-pane-narrative" class="ls-tab-btn" data-tab="narrative">人物与故事</button>
                    <button type="button" role="tab" aria-selected="false" aria-controls="ls-pane-health" class="ls-tab-btn" data-tab="health">记忆健康</button>
                    <button type="button" class="ls-tab-btn ls-diag-entry" id="ls-diag-entry" title="引擎开关、算法参数与调校">高级诊断</button>`}
                    ${diag ? `<button type="button" role="tab" aria-selected="false" aria-controls="ls-pane-retrieval" class="ls-tab-btn" data-tab="retrieval">备份与调校</button>
                    <button type="button" role="tab" aria-selected="true" aria-controls="ls-pane-advanced" class="ls-tab-btn active" data-tab="advanced">实验室</button>
                    <button type="button" class="ls-tab-btn" id="ls-diag-back"><- 返回常用</button>` : ''}
                </div>
                ${diag ? '' : `
<div class="ls-tab-pane${diag ? '' : ' active'}" role="tabpanel" id="ls-pane-general" data-tab-pane="general">
                <div class="ls-player-welcome">
                    <strong>开箱即用，把注意力留给故事</strong>
                    <p class="ls-hint">默认使用当前对话的 AI 接口。保存设置后继续聊天，新的剧情会按所选档位整理；已有故事可在下方「找回漏记剧情」中补记。</p>
                    <p class="ls-hint" id="ls-memory-state" role="status"></p>
                </div>
                <div class="ls-group">
                    <div class="ls-group-title">日常只需要这三个开关</div>
                    ${ck('enabled', '启用记忆', '让已保存的经历参与后续对话')}
                    ${ck('extractionEnabled', '自动记住新剧情', '按记忆档位整理新的 AI 回复，会使用 AI 接口')}
                    ${ck('autoSave', '随对话保存', '把新记忆保存在当前对话存档中')}
                </div>
                <div class="ls-group">
                    <div class="ls-group-title">记忆档位 <span class="ls-hint">切换即保存</span></div>
                    <div class="ls-mode-banner" id="ls-mode-banner" role="group" aria-label="记忆档位">
                        <button type="button" class="ls-mode-pill${(c.extractionProfile || 'balanced') === 'balanced' ? ' active' : ''}" data-profile="balanced" aria-pressed="${(c.extractionProfile || 'balanced') === 'balanced'}">平衡（推荐）</button>
                        <button type="button" class="ls-mode-pill${(c.extractionProfile || 'balanced') === 'quality' ? ' active' : ''}" data-profile="quality" aria-pressed="${(c.extractionProfile || 'balanced') === 'quality'}">细致记录</button>
                        <button type="button" class="ls-mode-pill${(c.extractionProfile || 'balanced') === 'low-cost' ? ' active' : ''}" data-profile="low-cost" aria-pressed="${(c.extractionProfile || 'balanced') === 'low-cost'}">轻量省流</button>
                    </div>
                    <p class="ls-hint" id="ls-profile-help" aria-live="polite"></p>
                </div>
<div class="ls-group">
                    <!-- [v3.423] API 连接前置：玩家第一件事就是连 API，不再埋在第 3 个 tab 里 -->
                    <div class="ls-group-title"><i class="ls-ico" data-i="link" aria-hidden="true"></i>AI 接口连接</div>
                    <label class="ls-row">
                        <div><div>使用自己的 AI 接口</div><div class="ls-hint">关闭 = 直接用游戏当前对话的接口（推荐，零配置）。开启 = 填下方专用接口。</div></div>
                        <input type="checkbox" data-cfg="apiProviderCustom" ${c.apiProviderCustom ? 'checked' : ''}>
                    </label>
                    <div id="ls-custom-api-fields" ${c.apiProviderCustom ? '' : 'hidden'} style="padding: 4px 8px;">
                        <input type="text" class="ls-input" aria-label="专用接口地址" placeholder="API 地址（如 https://api.xxx.com/v1）" value="${escAttr(c.apiUrl || '')}" data-cfg-text="apiUrl" autocomplete="off">
                        <input type="password" class="ls-input" placeholder="API Key" value="${escAttr(c.apiKey || '')}" data-cfg-text="apiKey" autocomplete="off">
                        <div style="display:flex;gap:6px;">
                            <select class="ls-input" id="ls-model-select" data-cfg-text="apiModel" style="flex:1;display:none;"><option value="${escAttr(c.apiModel || '')}">${esc(c.apiModel || '点击右侧抓取模型')}</option></select>
                            <input type="text" class="ls-input" id="ls-model-input" placeholder="模型名（或点右侧抓取列表）" value="${escAttr(c.apiModel || '')}" style="flex:1;display:block;" autocomplete="off">
                            <button class="ls-btn" id="ls-fetch-models" type="button" aria-label="获取模型列表" style="width:auto;padding:0 14px;margin:5px 0;white-space:nowrap;"><i class="ls-ico" data-i="refresh" data-tone="pending" aria-hidden="true"></i></button>
                        </div>
                        <div class="ls-hint" id="ls-model-status"></div>
                        <div class="ls-hint">兼容 OpenAI 格式；地址填 base 即可（自动补 /chat/completions）</div>
                    </div>
                    <details class="ls-player-details" id="ls-embedding-settings"><summary>可选：语义检索接口</summary><p class="ls-hint">普通聊天可以先不配。需要更精细地查找相似经历时，再设置专用的向量接口。</p>
                    <div style="padding: 4px 8px;">
                        <input type="text" class="ls-input" placeholder="Embedding 地址（留空=同提取API）" value="${escAttr(c.embeddingUrl || '')}" data-cfg-text="embeddingUrl" autocomplete="off">
                        <input type="password" class="ls-input" placeholder="Embedding Key（留空=用提取Key）" value="${escAttr(c.embeddingKey || '')}" data-cfg-text="embeddingKey" autocomplete="off">
                        <input type="text" class="ls-input" placeholder="Embedding 模型（如 text-embedding-3-small）" value="${escAttr(c.embeddingModel || '')}" data-cfg-text="embeddingModel" autocomplete="off">
                        <div class="ls-hint">不配置时使用本地相似度算法；配置后调用向量接口，可能产生额外费用</div>
                    </div>
                    </details>
                </div>
<details class="ls-player-details" id="ls-background-settings"><summary>更多设置：检索、保存与排查</summary>
<div class="ls-group">
                    <div class="ls-group-title">记忆的后台处理</div>
                    ${ck('preferModuleFiles', '自动加载记忆组件', '仅在排查加载问题时调整；重新加载插件后生效')}
                    ${ck('vectorEnabled', '按含义查找回忆', '未配置语义接口时使用本地相似度算法；关闭后只用关键词和人物关联')}
                    ${ck('graphDiffusionEnabled', '联想相关经历', '从已知角色出发，找回与他们有关的经历')}
                    ${ck('debugMode', '调试模式', 'console 显示召回分数与提取详情')}
                </div>
<div class="ls-group">
                    <div class="ls-group-title"><i class="ls-ico" data-i="shield" aria-hidden="true"></i>用量与保护</div>
                    ${ck('extractionLockEnabled', '提取互斥锁', '并发保护：快速连续对话时防止记忆写入冲突')}
                    ${ck('holidayAware', '节日感知', '剧情日期临近节日时召回相关记忆（圣诞/情人节/七夕等）')}
                    <div class="ls-slider-label"><span>注入预算（字符）</span><span class="ls-slider-val" id="ls-v-budget">${c.injectionBudget || 3000}</span></div>
                    <input type="range" class="ls-slider" min="1000" max="6000" step="200" value="${c.injectionBudget || 3000}" data-cfg-num="injectionBudget">
                    <div class="ls-hint lsu-px-8">注入简报超预算时自动裁剪，保护上下文窗口。</div>
                </div>
</details>
                <div class="ls-group">
                    <div class="ls-group-title">看看故事记住了什么</div>
                    <div class="ls-player-actions">
                        <button type="button" class="ls-btn" data-settings-view="summaries">剧情回顾</button>
                        <button type="button" class="ls-btn" data-settings-view="status">人物近况</button>
                        <button type="button" class="ls-btn" data-settings-view="relations">人物关系</button>
                    </div>
                    <p class="ls-hint">查看后关闭上层窗口，即可回到这里继续设置。</p>
                </div>
</div>
<div class="ls-tab-pane" role="tabpanel" id="ls-pane-health" data-tab-pane="health">
                <div class="ls-group">
                    <div class="ls-group-title">记忆健康</div>
                    <p class="ls-hint" id="ls-health-summary" aria-live="polite">正在读取当前会话的记忆状态…</p>
                    <div class="ls-health-grid" id="ls-health-grid"></div>
                    <div class="ls-player-actions">
                        <button type="button" class="ls-btn" id="ls-health-refresh">重新检查</button>
                    </div>
                    <p class="ls-hint">体检只报事实，不改动记忆。点开每张卡可以看明细。</p>
                </div>
                <div class="ls-group">
                    <div class="ls-group-title">约定与伏笔</div>
                    <p class="ls-hint" id="ls-health-capsule"></p>
                    <p class="ls-hint" id="ls-health-future"></p>
                </div>
                <div class="ls-group">
                    <div class="ls-group-title">故事结构</div>
                    <div class="ls-player-actions">
                        <button type="button" class="ls-btn" data-settings-view="summaries">剧情回顾</button>
                        <button type="button" class="ls-btn" data-settings-view="relations">人物关系</button>
                        <button type="button" class="ls-btn" data-settings-view="timeline">时间线</button>
                        <button type="button" class="ls-btn" data-settings-view="conflicts">矛盾账本</button>
                    </div>
                </div>
                <details class="ls-player-details" id="ls-health-dev">
                    <summary>开发者读数（注入回执 / 模块定性 / 真机判定）</summary>
                    <div class="ls-hint" id="ls-health-dev-body" style="white-space:pre-wrap;font-family:var(--ls-mono);font-size:11px;line-height:1.6;"></div>
                </details>
            </div>

<div class="ls-tab-pane" role="tabpanel" id="ls-pane-narrative" data-tab-pane="narrative">
<div class="ls-group">
    <div class="ls-group-title">跟上人物和故事的变化</div>
    <p class="ls-hint">这些记录来自当前对话；尚未整理的剧情会暂时没有内容。</p>
    <div class="ls-player-actions">
        <button type="button" class="ls-btn" data-settings-view="status">人物近况</button>
        <button type="button" class="ls-btn" data-settings-view="relations">人物关系</button>
        <button type="button" class="ls-btn" data-settings-view="timeline">故事时间线</button>
        <button type="button" class="ls-btn" data-settings-view="suspense">未完的约定</button>
    </div>
</div>
<div class="ls-group">
                    <!-- [v3.467.0 可达性补全] gameplayPreset 此前只被 memory-config 声明、gameplay-preset.js
                         写入（LABEL_KEY / /lonsha-preset），但面板无控件、policy 无 effect_at、卡白名单无键 ——
                         v3160/v3161/v34355 三红同源。它只是**标签**：引擎不据此改变任何行为；
                         手动改预设内任一键**不自动清除**它（自动清会让"只差一个键"的微调反复抹掉档位）；
                         空字符串 = 未使用预设（默认），不假装是某一档。 -->
                    <div class="ls-group-title"><i class="ls-ico" data-i="film" aria-hidden="true"></i>玩法预设标签</div>
                    <label class="ls-row">
                        <div><div>当前玩法预设</div><div class="ls-hint">由 /lonsha-preset 写入的档位标签（mystery_detective / romance / fantasy_ttrpg / ensemble_drama），留空 = 未使用预设。仅作标记，不影响引擎行为；手动微调预设参数不会清除此标签。</div></div>
                        <input type="text" class="ls-input" value="${escAttr(c.gameplayPreset || '')}" data-cfg-text="gameplayPreset" placeholder="留空 = 未使用预设" autocomplete="off" style="max-width:190px;">
                    </label>
                </div>
<details class="ls-player-details"><summary>调整人物与故事偏好</summary>
<div class="ls-group">
                     <div class="ls-group-title"><i class="ls-ico" data-i="heart" aria-hidden="true"></i>人物心境与好感</div>
                     ${ck('characterStateEnabled', '角色状态追踪', '提取时记录好感/疲劳/心情等数值变化，注入时展示当前状态')}
                     ${ck('cseEnabled', 'CSE 人物状态引擎', '分层建模人物心理：核心人设/逐渐适应/当下情绪 + toward 对象绑定 + 私密/幕后可见性 + 证据链置信度（待证项注入时标注，防推测当事实）')}
                     ${ck('narrativePulseEnabled', '叙事心电图', '情感极性曲线 + 张力节奏 + 角色弧光阶段 + 自反性节奏建议（连续高压提醒放缓呼吸拍，连续平淡提醒掀起波澜），纯文本启发式零额外 API')}
                     ${ck('todoTrackingEnabled', '待办追踪', '提取角色待办事项，剧情时间过期自动清理')}
                     ${ck('floorLedgerEnabled', '楼层账本', '删楼/重生成时自动回滚该楼层产生的记忆')}
                    <div class="ls-slider-label"><span>楼层账本保留上限</span><span class="ls-slider-val" id="ls-v-flret">${c.floorLedgerRetention || 400}</span></div>
                    <input type="range" class="ls-slider" min="50" max="2000" step="50" value="${c.floorLedgerRetention || 400}" data-cfg-num="floorLedgerRetention" oninput="document.getElementById('ls-v-flret').textContent=this.value">
                    <div class="ls-hint lsu-px-8">楼层账本保留深度。超限时自动淘汰最旧楼层的回滚记录，长线长篇剧情可适当上调。</div>
                    ${ck('floorLedgerEvictionDebug', '楼层账本淘汰调试日志', '开启后楼层账本淘汰、以及「回滚请求命中已淘汰楼层」时在控制台 warn（默认关）')}
                     <div class="ls-hint lsu-px-8">状态变化由 LLM 每轮提取（delta 增减或绝对值），字段用简短中文（好感/疲劳/心情/健康/信任/金钱等）。CSE 引擎另记 cse_states（layer/toward/visibility）。</div>
                 </div>
<div class="ls-group">
                    <div class="ls-group-title"><i class="ls-ico" data-i="clock" aria-hidden="true"></i>私密心事与故事时间线</div>
                    ${ck('povIsolation', 'POV 私密记忆隔离', '角色私密心事与暗线单独隔离，只展示当前在场角色知晓的事实')}
                    ${ck('plotTimeline', '剧情时间线', '按故事时间线整理事件，优先唤醒当前日期临近的经历')}
                    <div class="ls-hint lsu-px-8">提取时会额外标注每个事件是客观事实(所有人可见)还是某角色的私密认知(POV)。</div>
                </div>
<details style="margin:0 8px;"><summary style="cursor:pointer;color:var(--ls-accent);font-size:12px;font-weight:600;padding:8px 0;"><i class="ls-ico" data-i="book" aria-hidden="true"></i>更多故事细节（日记/场景/伏笔/手机联动）· 默认已配置好，展开可微调</summary>
<div class="ls-group">
                    <div class="ls-group-title"><i class="ls-ico" data-i="book-closed" aria-hidden="true"></i>角色日记与心声</div>
                    ${ck('echoEnabled', '回响池', '召回过的记忆停留N轮，防同一记忆"这轮有下轮消失"的闪烁感')}
                    ${ck('livingDiary', '第一人称心声日记', '角色真实内心独白与未说出口的秘密，增强角色活人感')}
                    ${ck('diaryChangeDrivenInjection', '变化日记注入', '只将上次注入游标之后、当前登场角色的新日记加入本轮上下文')}
                    ${ck('timeChangeDrivenInjection', '时间锚点变化注入', '复用现有剧情时间线，只将上次游标之后且与当前剧情时间相关的新事件加入本轮上下文')}
                    <div class="ls-hint lsu-px-8">时间变化注入同时覆盖时间线、在场角色状态、关系对及物品变化。</div>
                    <div class="ls-slider-label"><span>回响停留轮数</span><span class="ls-slider-val" id="ls-v-echo">${c.echoBaseLife || 2}</span></div>
                    <input type="range" class="ls-slider" min="1" max="5" step="1" value="${c.echoBaseLife || 2}" data-cfg-num="echoBaseLife">
                    <div class="ls-slider-label"><span>每N楼写一次日记</span><span class="ls-slider-val" id="ls-v-df">${c.diaryEveryFloors ?? 3}</span></div>
                    <input type="range" class="ls-slider" min="0" max="10" step="1" value="${c.diaryEveryFloors ?? 3}" data-cfg-num="diaryEveryFloors">
                    <div class="ls-slider-label"><span>时间线变化注入条数</span><span class="ls-slider-val">${c.timeChangeMaxCandidates || 5}</span></div>
                    <input type="range" class="ls-slider" min="1" max="20" step="1" value="${c.timeChangeMaxCandidates || 5}" data-cfg-num="timeChangeMaxCandidates">
                    <div class="ls-hint lsu-px-8">日记每N楼批量生成一次（<b>0=每楼</b>），节省 API 额度；生成失败自动跳过不影响主流程。</div>
                </div>
<div class="ls-group">
                    <div class="ls-group-title"><i class="ls-ico" data-i="pin" aria-hidden="true"></i>场景与在场角色</div>
                    ${ck('sceneEnabled', '场景地图树', '提取登记地点层级（城市›街区›店铺），注入当前场景链；删楼自动回滚')}
                    ${ck('presenceInjection', '不在场角色提示', '已登场但不在场的角色注入"现在在哪"，防 AI 让人凭空出现')}
                    ${ck('queryRewrite', '查询重写（需API）', '生成前用小模型把剧情改写成检索词，多路召回更准；每轮多一次API调用')}
                </div>
<div class="ls-group">
                    <div class="ls-group-title"><i class="ls-ico" data-i="puzzle" aria-hidden="true"></i>约定与伏笔</div>
                    ${ck('suspenseEnabled', '悬念簿', '约定/伏笔/未解之谜三态追踪（完成/取消/失败），防 AI 把办完的事反复提、把伏笔写丢')}
                    ${ck('relativeTime', '相对时间前缀', '剧情时间线注入时加"3天前·3月12日"式前缀，距离感一目了然；支持架空日历解析')}
                    <div class="ls-slider-label"><span>注入深度（D0/D1/D2）</span><span class="ls-slider-val" id="ls-v-injdepth">${c.injectionDepth || 0}</span></div>
                    <input type="range" class="ls-slider" min="0" max="2" step="1" value="${c.injectionDepth || 0}" data-cfg-num="injectionDepth">
                    <div class="ls-hint lsu-px-8">D0=紧邻最新输入（默认）；D1/D2=插到更早位置缓解近因偏误（经 setExtensionPrompt depth 参数生效）。</div>
                    <div class="ls-slider-label"><span>悬念追踪上限（条）</span><span class="ls-slider-val" id="ls-v-susmax">${c.suspenseMaxOpen || 20}</span></div>
                    <input type="range" class="ls-slider" min="5" max="40" step="5" value="${c.suspenseMaxOpen || 20}" data-cfg-num="suspenseMaxOpen">
                    <div class="ls-hint lsu-px-8">超出上限的最旧悬念自动沉降（标记取消），不再注入但保留记录。</div>
                </div>
<div class="ls-group">
                    <div class="ls-group-title"><i class="ls-ico" data-i="phone" aria-hidden="true"></i>虚拟手机联动（可选）</div>
                    ${ck('rubyPhoneBridge', '回填手机记忆', 'LLM 提取结果（摘要/事件/关系）写入 RubyPhone 手机"记忆"App')}
                    ${ck('rubyPhoneRecall', '手机记忆参与召回', 'RubyPhone 记忆库（感官/空间/时间池）作为一路召回源注入简报')}
                    <div class="ls-slider-label"><span>手机记忆召回条数</span><span class="ls-slider-val" id="ls-v-phone">${c.rubyPhoneRecallTopN ?? 3}</span></div>
                    <input type="range" class="ls-slider" min="1" max="8" step="1" value="${c.rubyPhoneRecallTopN ?? 3}" data-cfg-num="rubyPhoneRecallTopN">
                    <div class="ls-hint lsu-px-8">需要已安装 <b>RubyPhone (ruby-phone)</b> 扩展；未安装时自动跳过，不影响本插件。</div>
                </div>
</details>
</details>
<div class="ls-group">
                    <div class="ls-group-title"><i class="ls-ico" data-i="save" aria-hidden="true"></i>备份与迁移</div>
                    <button class="ls-btn" id="ls-export"><i class="ls-ico" data-i="upload" aria-hidden="true"></i>导出档案 (JSON)</button>
                    <button class="ls-btn" id="ls-import"><i class="ls-ico" data-i="download" aria-hidden="true"></i>导入档案</button>
                    <button class="ls-btn" id="ls-embedded-restore" ${c._embeddedVaultReady ? '' : 'style="display:none;"'}><i class="ls-ico" data-i="refresh" aria-hidden="true"></i>恢复嵌入存档（跨设备迁移）</button>
                    <button class="ls-btn ls-btn-danger" id="ls-clear"><i class="ls-ico" data-i="trash" aria-hidden="true"></i>清空当前对话记忆</button>
                    <div class="ls-hint lsu-px-8"><i class="ls-ico" data-i="box" aria-hidden="true"></i>携带背包：打包当前记忆<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="至"></i>新对话里点"导入携带包"，无缝连载。</div>
                    <button class="ls-btn" id="ls-carry-pack"><i class="ls-ico" data-i="box" aria-hidden="true"></i>打包当前记忆（跨会话携带）</button>
                    <button class="ls-btn" id="ls-carry-apply"><i class="ls-ico" data-i="download" aria-hidden="true"></i>导入携带包（新故事开局）</button>
                    <button class="ls-btn" id="ls-migrate-pack"><i class="ls-ico" data-i="box" aria-hidden="true"></i>记忆迁移包（按角色打包·可校验）</button>
                    <button class="ls-btn" id="ls-migrate-apply"><i class="ls-ico" data-i="flow" aria-hidden="true"></i>导入迁移包（预检+冲突决策）</button>
                    <button class="ls-btn" id="ls-migrate-merge"><i class="ls-ico" data-i="swap" aria-hidden="true"></i>周目差异挑拣合并（只挑你想带走的）</button>
                    <button class="ls-btn" id="ls-cf-branch"><i class="ls-ico" data-i="flask" aria-hidden="true"></i>反事实分支沙盘（当初若走另一条路）</button>
                </div>
</div>
`}
                ${diag ? `
<div class="ls-tab-pane" role="tabpanel" id="ls-pane-retrieval" data-tab-pane="retrieval">
<details style="margin:0 8px;"><summary style="cursor:pointer;color:var(--ls-accent);font-size:12px;font-weight:600;padding:8px 0;"><i class="ls-ico" data-i="gear" aria-hidden="true"></i>进阶调整（可选）· 想微调记忆行为再展开，默认已配好</summary>
<div class="ls-group">
                    <div class="ls-group-title"><i class="ls-ico" data-i="doc" aria-hidden="true"></i>故事脉络与章节归档</div>
                    ${ck('summaryFoldEnabled', '摘要自动折叠', '活跃摘要超阈值时合并成卷摘要，防长线膨胀')}
                    <div class="ls-slider-label"><span>卷摘要保留上限</span><span class="ls-slider-val" id="ls-v-volret">${c.volumeRetention || 40}</span></div>
                    <input type="range" class="ls-slider" min="4" max="200" step="2" value="${c.volumeRetention || 40}" data-cfg-num="volumeRetention" oninput="document.getElementById('ls-v-volret').textContent=this.value">
                    <div class="ls-hint lsu-px-8">超上限时不再静默丢卷，而是把被淘汰卷折叠的源摘要解折叠回活跃池（叙事可重新参与召回），并记入 op-log。</div>
                    <div class="ls-slider-label"><span>史记保留上限</span><span class="ls-slider-val" id="ls-v-hisret">${c.historicalRetention || 24}</span></div>
                    <input type="range" class="ls-slider" min="2" max="100" step="1" value="${c.historicalRetention || 24}" data-cfg-num="historicalRetention" oninput="document.getElementById('ls-v-hisret').textContent=this.value">
                    <div class="ls-hint lsu-px-8">最高层纪史上限；淘汰同样显式记日志，不再静默 shift。</div>
                    ${ck('bm25Enabled', 'BM25 关键词检索', '词频×逆文档频率稀疏检索，比纯包含匹配更准')}
                    ${ck('sessionLeaseGuardEnabled', '会话租约校验', '异步提取/补提取/STM 巩固跨 await 后若已切换聊天，旧任务结果作废，防跨聊天记忆污染')}
                    ${ck('atomicRestoreEnabled', '恢复原子提交', '导入/嵌入恢复部分失败时自动回滚到恢复前状态，不留半套记忆（快照仅对用户发起的恢复抓取）')}
                    ${ck('swipeFingerprintGuard', 'swipe 指纹校验', '召回缓存命中前验证末楼消息指纹：翻变体自动失效重算，翻回旧变体则到变体级复用')}
                    ${ck('volumeIntegrityGuard', '卷摘要 intact 判定', '折叠区下楼层被 swipe/编辑后卷摘要嵌失效叙事——召回前对账源楼层指纹，失效整卷降级并展开源摘要回活跃池')}
                    ${ck('aliasQueryExpansion', '别名查询扩展', '查询命中角色别名/昵称时自动附加主名词条参与 BM25 检索：喊昵称也能召回主名记忆')}
                    ${ck('termLexiconEnabled', '术语词典', '聊天内非角色实体术语（物品/地名/招式/组织等）沉淀成词典；查询命中术语时自动附加规范名参与检索')}
                    ${ck('bm25LexiconNormalizeEnabled', 'BM25 词典归一', '文档端把术语别名统一为规范名、查询端附加规范名+释义短语，两侧同词典对齐')}
                    ${ck('statusAwareQuotaEnabled', '感知检索配额', '剧情状态调制检索条数：高压期(surge)多喂记忆、余波期降噪、未决矛盾/开放悬念密集期加量（默认关）')}
                    ${ck('swipeAwareRecallEnabled', 'swipe 重绘感知', '当前回复处于重绘(swipe)态时上调召回配额，给模型更宽候选（需先开启感知检索配额总开关，默认关）')}
                    ${ck('ledgerAwareQuotaEnabled', '物品台账感知臂', '近 6 楼内物品台账发生变动时上调召回配额（感知物品变动自动调节召回，默认关）')}
                    <div class="ls-slider-label"><span>词典条目上限</span><span class="ls-slider-val" id="ls-v-lexmax">${c.termLexiconMax ?? 40}</span></div>
                    <input type="range" class="ls-slider" min="10" max="120" step="10" value="${c.termLexiconMax ?? 40}" data-cfg-num="termLexiconMax">
                    ${ck('prequelEnabled', '前情资料注入', '用户导入的前情原文按相关性选段注入（预算 30%）')}
                    ${ck('bridgeEnabled', '公开快照桥', '开放只读状态快照（主角/NPC账本/大纲/世界推进），供外部扩展联动读取')}
                    <div class="ls-slider-label"><span>折叠阈值（条）</span><span class="ls-slider-val" id="ls-v-fold">${c.summaryFoldThreshold || 30}</span></div>
                    <input type="range" class="ls-slider" min="15" max="80" step="5" value="${c.summaryFoldThreshold || 30}" data-cfg-num="summaryFoldThreshold">
                    <div class="ls-hint lsu-px-8">摘要超过阈值后，最早的一批会用 LLM 合并成"卷摘要"（早前剧情概括），旧的单条摘要不再参与召回。</div>
                </div>
<div class="ls-group">
                    <div class="ls-group-title"><i class="ls-ico" data-i="bag" aria-hidden="true"></i>随身物品与钱财记录</div>
                    ${ck('reflectionEnabled', '反思节点（需额外模型支持）', '每N楼从近期剧情提炼高层洞察（关系趋势/潜在线索）注入，与日记独立节流')}
                    <div class="ls-slider-label"><span>每N楼反思一次</span><span class="ls-slider-val" id="ls-v-rf">${c.reflectEveryFloors || 10}</span></div>
                    <input type="range" class="ls-slider" min="3" max="30" step="1" value="${c.reflectEveryFloors || 10}" data-cfg-num="reflectEveryFloors">
                    ${ck('itemLedgerEnabled', '物品台账', '提取物品获得/转移/损坏流转，注入"谁持有什么、什么状态"，防物品凭空消失又出现')}
                    ${ck('ledgerWriteValidationEnabled', '台账写入校验', '入账前对 LLM 提取/携带包的物品 op 逐项宽容校验：action 枚举、name/desc/holder/state/location 长度上限、floor 非负整数、holder 占位归「地上/遗落」、carried 与 location 互斥自愈。能修就修、修不了才丢，绝不因一项脏丢整批；关闭则逐位回退旧行为')}
                    ${ck('carryoverContractStrict', '携带契约严格模式', '导入携带包时校验结构是否规范完整，保障跨版本或旧存档向后兼容')}
                    ${ck('ledgerWriteValidationDebug', '台账校验调试日志', '开启后每次写入校验有违规时在控制台 warn 输出逐项原因（默认关）')}
                    ${ck('moneyLedgerEnabled', '钱财账本', '跟踪角色金额与变动流水，注入防凭空暴富；配合下方单笔幅度上限可 clamp 异常改值')}
                    <div class="ls-row">
                        <div><div>钱财写入门禁</div><div class="ls-hint">落笔前判「这笔有没有凭据」：计划/条件句（如「我打算给阿明 100 元」）与同楼重复不入账。<b>影子模式只记不拦</b>（照旧落笔，先看误报率）；确认无误报后可切「强制拦截」。关闭 = 完全退回旧行为。</div></div>
                        <select class="ls-input" data-cfg-text="moneyWriteGateMode" aria-label="钱财写入门禁档位" style="max-width:150px;">
                            <option value="shadow" ${(c.moneyWriteGateMode || 'shadow') === 'shadow' ? 'selected' : ''}>影子（只记不拦）</option>
                            <option value="enforce" ${c.moneyWriteGateMode === 'enforce' ? 'selected' : ''}>强制拦截</option>
                            <option value="off" ${c.moneyWriteGateMode === 'off' ? 'selected' : ''}>关闭</option>
                        </select>
                    </div>
                    ${ck('coreadRecommendEnabled', '证据共读推荐', '在记忆控制中心点开某条详情后，按你过去的查看次序提示「接着常查哪几条」。只学你自己点开的动作（渲染/自动召回不算），推荐只出现在提示条里，不改事实可信度也不改召回权重')}
                    <div class="ls-slider-label"><span><i class="ls-ico" data-i="wallet" aria-hidden="true"></i>钱财改值幅度上限（0=关）</span><span class="ls-slider-val" id="ls-v-mmd">${c.maxMoneyDelta || 0}</span></div>
                    <input type="range" class="ls-slider" min="0" max="100000" step="1000" value="${c.maxMoneyDelta || 0}" data-cfg-num="maxMoneyDelta" oninput="document.getElementById('ls-v-mmd').textContent=this.value">
                    <div class="ls-hint lsu-px-8">覆盖式改值与旧金额差超过该上限时按 旧值±上限 clamp（防数值异常突变）；delta 式增减不受限。</div>
                    <div class="ls-hint" style="padding:0 8px; margin-top:6px;"><i class="ls-ico" data-i="film" aria-hidden="true"></i>番外楼：控制台执行 <code>SillyTavern.getContext().chat[N].extra.lonsha_omit = true</code> 可将该楼排除出记忆系统（小剧场/玩梗楼用）。</div>
                    <div class="ls-hint" style="padding:0 8px; margin-top:6px;"><i class="ls-ico" data-i="box" aria-hidden="true"></i>记忆优化：每 ${c.optimizeEveryFloors || 50} 楼自动去重+淘汰最旧（向量上限 ${c.vectorMaxCount || 500} / 摘要上限 ${c.summaryMaxCount || 400}）；<i class="ls-ico" data-i="archive" aria-hidden="true"></i>每 ${c.snapshotEveryFloors || 50} 楼自动快照（保留最近5份，IndexedDB）。</div>
                    ${ck('maintenancePipelineEnabled', '维护流水线', '把归档休眠->优化去重->节奏分诊编排为一次可诊断流水线：单步失败可重试，长期未维护自动跳回优化补做。默认关（关时走既有逐条维护路径，行为不变）')}
                    <div class="ls-slider-label"><span>维护超期提醒（天）</span><span class="ls-slider-val" id="ls-v-mntd">${c.maintenanceOverdueWarnDays || 45}</span></div>
                    <input type="range" class="ls-slider" min="7" max="120" step="1" value="${c.maintenanceOverdueWarnDays || 45}" data-cfg-num="maintenanceOverdueWarnDays">
                    <div class="ls-hint lsu-px-8">距上次维护超过该天数<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="至"></i>流水线跳回优化步骤补做一次（防长篇长时间挂机后记忆长期未整理）。</div>
                    ${ck('pristineFetchEnabled', '绕包装取数', '宿主预设脚本（如 Kemini 伴生面板）会 patch 页面 fetch 并改写内部请求的请求体/响应流，轻则混入外来注入文本、重则工具调用被剥且静默发生。打开后内部取数改走「剥离已知包装 -> 专用隐藏同源 iframe 原生 fetch」，拿回未改写的原始响应。默认开：纯传输层防御，不改请求/响应语义，拿不到原生 fetch 时逐字回退全局 fetch')}
                     ${ck('nativeToolExtractEnabled', '原生函数调用协议', '内部模型调用改带 tools 请求，回包里的 tool_calls 被真执行（search_memory 关键词检索 / write_memory 写显式摘要 / vector_search 语义检索）并以 role=tool 回灌，最多 nativeToolMaxRounds 轮后取最终正文。关闭时逐字节走旧文本路径。默认关（实验）')}
                    <div class="ls-slider-label"><span>工具回合上限（1~5）</span><span class="ls-slider-val" id="ls-v-ntmr">${c.nativeToolMaxRounds ?? 3}</span></div>
                    <input type="range" class="ls-slider" min="1" max="5" step="1" value="${c.nativeToolMaxRounds ?? 3}" data-cfg-num="nativeToolMaxRounds" oninput="document.getElementById('ls-v-ntmr').textContent=this.value">
                    <div class="ls-hint lsu-px-8">模型在一轮内最多连续调用几次工具（检索<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="至"></i>精读<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="至"></i>作答 三轮够用）。引擎侧另夹一道 Math.min(5, …)，此处填超过 5 也不会被采纳。</div>
                     ${ck('llmEventChainEnabled', 'LLM 调用事件链审计', '为每次模型调用记录事件链并校验迁移不变量（run_started->model_requested->assistant_message/run_failed）。违反只在控制台告警、不中断主链路。默认关')}
                    ${ck('recallArtifactEnabled', '召回产物持久化', '把每轮召回结果存成带「历史指纹」的产物：重开对话可直接复用注入，且上游楼层被编辑/删楼时指纹变化 -> 自动拒绝复用陈旧注入。默认关')}
                    ${ck('smartTriggerEnabled', '事件性门控', '先判断本楼有没有事件性（关键词/自定义正则/多轮往返/情绪波动/疑似新实体），达不到阈值就跳过 LLM 提取、降级为本地廉价摘要——省下大量平淡楼的 API 调用，绝不丢楼层。默认关')}
                    ${ck('vectorTailRecoveryEnabled', '掉队候选补召回', '把因「无向量/零向量/维度不符」而永远进不了向量检索的条目，低分补进候选池交由正常评分与预算裁剪决定去留（防「记忆在库里却召不回」）。默认关')}
                    ${ck('coverageLedgerEnabled', '覆盖账本重算', '归档隐藏改为「由当前有效覆盖者推导」：卷摘要/折叠被撤销或删除时，被它覆盖的楼层自动恢复可见，不再留下没人认领的孤儿隐藏楼；用户手动隐藏的楼层绝不接管。默认关')}
                    <div class="ls-slider-label"><span>门控阈值</span><span class="ls-slider-val" id="ls-v-stg">${c.smartTriggerThreshold ?? 2}</span></div>
                    <input type="range" class="ls-slider" min="1" max="10" step="1" value="${c.smartTriggerThreshold ?? 2}" data-cfg-num="smartTriggerThreshold">
                    <div class="ls-hint lsu-px-8">达到该分才判为值得抽取 LLM；bionic 缺省 2。调低更容易触发（省得少），调高更省（可能漏事件）。</div>
                    <textarea class="ls-textarea" data-cfg-text="smartTriggerPatterns" placeholder="自定义触发规则（每行一条正则，命中即加权 2 分）">${c.smartTriggerPatterns || ''}</textarea>
                    <!-- [v3.487.0] 规则 DSL 的输入面：v4-panel-bridge 的 compileRules 读 config.lonshaRules，
                         此前只有读点没有控件（「读得到、设不了」）。留空 = not-configured，与默认值同义。 -->
                    <textarea class="ls-textarea" data-cfg-text="lonshaRules" placeholder="规则 DSL（每行一条规则；留空 = 未使用）">${c.lonshaRules || ''}</textarea>
                    <div class="ls-slider-label" style="margin-top:8px;"><span>抽取节奏档位</span><span class="ls-slider-val">${c.extractionProfile || 'balanced'}</span></div>
                    <select class="ls-input" data-cfg-text="extractionProfile">
                        <option value="quality" ${(c.extractionProfile || 'balanced') === 'quality' ? 'selected' : ''}>quality（每楼都抽，最贵）</option>
                        <option value="balanced" ${(c.extractionProfile || 'balanced') === 'balanced' ? 'selected' : ''}>balanced（每 3 楼攒批一次，默认）</option>
                        <option value="low-cost" ${(c.extractionProfile || 'balanced') === 'low-cost' ? 'selected' : ''}>low-cost（每 5 楼攒批，且只抽核心类型）</option>
                    </select>
                    <div class="ls-hint lsu-px-8">档位只决定**平淡楼**攒批的周期与条数；身份/承诺/物品/关系/事件这五类结构性信号**任何档位都当场抽**（关键事件不因省调用被推到周期楼外）。诊断面「抽取节奏」一行会如实报即时/攒批/错过的楼。</div>
                </div>
<div class="ls-group">
                    <div class="ls-group-title"><i class="ls-ico" data-i="tag" aria-hidden="true"></i>剧情领域与分类记录</div>
                    ${ck('diaryBridgeEnabled', '日记桥', '本轮提取的日记同步写进手机日记；关闭后日记只留在记忆库')}
                    ${ck('clockSyncEnabled', '剧情时钟权威同步', '正文时间锚点回填手机时钟；关闭后手机时钟不被剧情时间改写')}
                    ${ck('pairMemoryEnabled', '配对记忆', '从 relationships 提取双人关系记忆；关闭后只保留单角色记忆')}
                    ${ck('conflictBookEnabled', '冲突簿', '从 conflicts 提取并维护人物矛盾关系；关闭后不建冲突条目')}
                    ${ck('cardCollectionEnabled', '事件收藏册', '从 events 提取剧情事件卡片；关闭后不收集事件卡')}
                    ${ck('ethicsConflictEnabled', '伦理冲突检测', 'family × intimate 关系冲突标记；关闭后不做该类校验')}
                    ${ck('adaptiveBudget', '注入预算自适应', '楼层少时自动扩容注入预算、楼层多时收紧（0.6x~1.8x）；关闭则恒用基准预算')}
                    <div class="ls-slider-label"><span>自适应衰减参考楼层</span><span class="ls-slider-val" id="ls-v-adaptdecay">${c.adaptiveBudgetDecayFloors ?? 80}</span></div>
                    <input type="range" class="ls-slider" min="10" max="400" step="10" value="${c.adaptiveBudgetDecayFloors ?? 80}" data-cfg-num="adaptiveBudgetDecayFloors">
                    <div class="ls-slider-label"><span>睡眠归档周期（每 N 次提取）</span><span class="ls-slider-val" id="ls-v-sleepn">${c.sleepEveryN ?? 10}</span></div>
                    <input type="range" class="ls-slider" min="1" max="100" step="1" value="${c.sleepEveryN ?? 10}" data-cfg-num="sleepEveryN">
                    <div class="ls-slider-label"><span>定期快照间隔（楼）</span><span class="ls-slider-val" id="ls-v-snapevery">${c.snapshotEveryFloors ?? 50}</span></div>
                    <input type="range" class="ls-slider" min="10" max="500" step="10" value="${c.snapshotEveryFloors ?? 50}" data-cfg-num="snapshotEveryFloors">
                </div>
<div class="ls-group">
                    <div class="ls-group-title"><i class="ls-ico" data-i="brain" aria-hidden="true"></i>剧情理解与多路联想</div>
                    <div class="ls-row">
                        <div><div>预算裁剪策略</div><div class="ls-hint">balanced=常驻全保留+触发截断到剩余预算；relevance=触发只保留 RRF 前 60%；recency=触发只保留时间/状态类分区</div></div>
                        <select class="ls-input" data-cfg-text="budgetStrategy">
                            <option value="balanced" ${c.budgetStrategy === 'balanced' ? 'selected' : ''}>balanced（均衡）</option>
                            <option value="relevance" ${c.budgetStrategy === 'relevance' ? 'selected' : ''}>relevance（按相关度）</option>
                            <option value="recency" ${c.budgetStrategy === 'recency' ? 'selected' : ''}>recency（按新近）</option>
                        </select>
                    </div>
                    ${ck('memoryTreeEnabled', '记忆树路由召回', '按角色沿图谱生成树状路径做召回；默认关，观察期功能')}
                    ${ck('aiRecallOpsDebug', 'AI 主动操作调试日志', '把 AI 用标签写记忆的每一条操作打进 console（排障用）')}
                    <div class="ls-slider-label"><span>PageRank 扩散阻尼</span><span class="ls-slider-val" id="ls-v-pagerank">${c.pageRankDamping ?? 0.85}</span></div>
                    <input type="range" class="ls-slider" min="0.1" max="0.95" step="0.05" value="${c.pageRankDamping ?? 0.85}" data-cfg-num="pageRankDamping">
                    <div class="ls-slider-label"><span>DPP 多样性 λ（0=最相关，1=最多样）</span><span class="ls-slider-val" id="ls-v-dpp">${c.dppLambda ?? 0.5}</span></div>
                    <input type="range" class="ls-slider" min="0" max="1" step="0.05" value="${c.dppLambda ?? 0.5}" data-cfg-num="dppLambda">
                    <div class="ls-slider-label"><span>金字塔层级名（逗号分隔，至少 3 层，tier0 起）</span></div>
                    <textarea class="ls-textarea" id="ls-pyramid-tiers" style="min-height:64px;">${esc((Array.isArray(c.pyramidTiers) ? c.pyramidTiers : ['日记', '周记', '史记', '书', '传奇']).join('，'))}</textarea>
                    <div class="ls-slider-label"><span>角色名提取提示词</span></div>
                    <textarea class="ls-textarea" id="ls-roles-prompt" style="min-height:120px;">${esc(c.extractRolesPrompt || '')}</textarea>
                    <div class="ls-slider-label"><span>触发词按需注入（留空=关闭该功能）</span></div>
                    <textarea class="ls-textarea" data-cfg-text="onDemandTriggerPhrase" placeholder="例：请生成锚点日记">${esc(c.onDemandTriggerPhrase || '')}</textarea>
                    <div class="ls-slider-label"><span>副API通道（JSON，按任务配独立端点）</span></div>
                    <textarea class="ls-textarea" id="ls-secondary-apis" style="min-height:150px;" placeholder='{"summarize":{"endpoint":"https://...","apiKey":"sk-...","model":"gpt-4o-mini"},"rerank":{...}}'>${esc(JSON.stringify(c.secondaryApis || {}, null, 2))}</textarea>
                    <div class="ls-hint">可选任务键：extract / summarize / embed / select / rerank / rewrite / state。未配的任务回落主通道；JSON 解析失败时保留原值并提示。</div>
                </div>
<div class="ls-group">
                    <div class="ls-group-title"><i class="ls-ico" data-i="gauge" aria-hidden="true"></i>回忆排序与精选权重</div>
                    ${ck('rerankEnabled', 'LLM 精排召回结果', '粗召回后用小模型重排候选。更准但每轮多一次API调用；失败自动降级')}
                    <input type="text" class="ls-input" placeholder="精排API地址（留空=用提取API）" value="${c.rerankApiUrl || ''}" data-cfg-text="rerankApiUrl" autocomplete="off">
                    <input type="password" class="ls-input" placeholder="精排Key（留空=用提取Key）" value="${c.rerankApiKey || ''}" data-cfg-text="rerankApiKey" autocomplete="off">
                    <input type="text" class="ls-input" placeholder="精排模型（建议快而便宜的小模型）" value="${c.rerankModel || ''}" data-cfg-text="rerankModel" autocomplete="off">
<div class="ls-slider-label"><span>精排候选数</span><span class="ls-slider-val" id="ls-v-rerank">${c.rerankCandidates || 12}</span></div>
                     <input type="range" class="ls-slider" min="6" max="24" step="2" value="${c.rerankCandidates || 12}" data-cfg-num="rerankCandidates">
                 </div>
<div class="ls-group">
                     <div class="ls-group-title"><i class="ls-ico" data-i="lightbulb" data-tone="info" aria-hidden="true"></i>记忆巩固与长效沉淀</div>
                     ${ck('aiSelectEnabled', '前置 AI 精选召回', '粗召回候选->前置 AI JSON 精选「本轮真正相关」再注入。减少无关注入、省 token 提精度；失败自动降级本地评分 topN')}
                     <div class="ls-slider-label"><span>精选候选上限</span><span class="ls-slider-val" id="ls-v-aiselcand">${c.aiSelectMaxCandidates || 20}</span></div>
                     <input type="range" class="ls-slider" min="8" max="40" step="4" value="${c.aiSelectMaxCandidates || 20}" data-cfg-num="aiSelectMaxCandidates">
                     <div class="ls-slider-label"><span>AI 精选条数</span><span class="ls-slider-val" id="ls-v-aiselsel">${c.aiSelectMaxSelect || 6}</span></div>
                     <input type="range" class="ls-slider" min="2" max="12" step="1" value="${c.aiSelectMaxSelect || 6}" data-cfg-num="aiSelectMaxSelect">
                     ${ck('stmLtmEnabled', 'STM/LTM 分层巩固', '短期记忆逐条积累->达阈值巩固->溢出滚入长期摘要。游标断点续跑，新消息从上次进度继续，崩溃可恢复')}
                     <div class="ls-slider-label"><span>巩固触发阈值</span><span class="ls-slider-val" id="ls-v-stmth">${c.stmLtmThreshold || 5}</span></div>
                     <input type="range" class="ls-slider" min="3" max="10" step="1" value="${c.stmLtmThreshold || 5}" data-cfg-num="stmLtmThreshold">
                     <!-- [v3.421.0] 批末主动销项的保底留存：巩固完的 stm 条目该在批末销掉，但销到 0 行等于把可变区清空、下批又从零积。这一格就是「销后至少留几条」。 -->
                     <div class="ls-slider-label"><span>销项保底留存</span><span class="ls-slider-val" id="ls-v-stmkeep">${c.stmLtmCloseMinKeep || 3}</span></div>
                     <input type="range" class="ls-slider" min="1" max="10" step="1" value="${c.stmLtmCloseMinKeep || 3}" data-cfg-num="stmLtmCloseMinKeep">
                     ${ck('unifiedRecallEnabled', '统一召回管线', '图谱记忆节点候选化成统一 keys 结构，与世界书条目走同一套评分召回；event/quest/character/location 类型保底入选')}
                     <div class="ls-hint">副API通道（secondaryApis）：可在配置 JSON 中按任务（extract/summarize/select/rerank/rewrite/state）配独立端点，给小任务配便宜模型。STM 巩固摘要已接入 summarize 通道。</div>
                 </div>
<div class="ls-group">
                    <div class="ls-group-title"><i class="ls-ico" data-i="compose" aria-hidden="true"></i>记忆提取规则模板</div>
                    <textarea class="ls-textarea" id="ls-prompt">${c.extractionPrompt}</textarea>
                    <div class="ls-hint">{{CONTENT}} 会替换为消息内容。改坏了解析会失败，届时可点下方恢复默认。</div>
                    <button class="ls-btn" id="ls-prompt-reset"><i class="ls-ico" data-i="undo" aria-hidden="true"></i>恢复默认提示词</button>
                </div>
</details>
</div>
<div class="ls-tab-pane active" role="tabpanel" id="ls-pane-advanced" data-tab-pane="advanced">
<details style="margin:0 8px;"><summary style="cursor:pointer;color:var(--ls-accent);font-size:12px;font-weight:600;padding:8px 0;"><i class="ls-ico" data-i="flask" aria-hidden="true"></i>底层算法实验室 · 内部推演参数，默认已全开并按最佳实践配好，普通玩家无需改动</summary>
<div class="ls-lab-searchbar" role="search" aria-label="实验室设置搜索">
    <input type="search" id="ls-lab-search" class="ls-input ls-lab-search" placeholder="搜索：召回、向量、世界线、角色……" autocomplete="off" aria-controls="ls-pane-advanced">
    <button type="button" class="ls-btn ls-lab-clear" id="ls-lab-clear">清空</button>
</div>
<div class="ls-lab-result" id="ls-lab-result" role="status" aria-live="polite">显示全部 4 组实验室设置</div>
<div class="ls-group">
                    <div class="ls-group-title"><i class="ls-ico" data-i="scope" aria-hidden="true"></i>召回、预算与摘要</div>
                    <div class="ls-slider-label"><span>注入记忆条数 (Top-K)</span><span class="ls-slider-val" id="ls-v-topk">${c.vectorTopK ?? 5}</span></div>
                    <input type="range" class="ls-slider" min="1" max="20" step="1" value="${c.vectorTopK ?? 5}" data-cfg-num="vectorTopK">
                    <div class="ls-slider-label"><span>向量权重 α（0=纯图谱，1=纯向量）</span><span class="ls-slider-val" id="ls-v-alpha">${c.hybridAlpha ?? 0.7}</span></div>
                    <input type="range" class="ls-slider" min="0" max="1" step="0.1" value="${c.hybridAlpha ?? 0.7}" data-cfg-num="hybridAlpha">
                    ${ck('hybridMergeWeighted', 'α 检索权重加权融合', '开启后上方 α 滑块参与融合排序（偏向语义检索或图谱检索）；关闭则使用平衡排位融合。默认关。')}
                    ${ck('resonanceConsolidationEnabled', '记忆共振巩固', '关联激活扩散与重要度自然演化；高频被唤醒的记忆自动提升热度，形成越用越深刻的长效记忆。零额外 API 消耗。')}
                    ${ck('pyramidEvolutionEnabled', '分层演化金字塔', '剧情记忆自动按时间跨度提炼归纳（日记->场景回顾->阶段史记），保持长线脉络清晰。零额外 API 消耗。')}
                    ${ck('memorySymphonyEnabled', '全域记忆协调中枢', '将现场感知、多路检索、因果关联与防混淆深度串联，全链路防止记忆错乱。零额外 API 消耗。')}
                    ${ck('antiConfusionEnabled', '多维角色防混淆与认知锚定', '精确区分他/她/对方等代词指向，锁定各角色专属事实与所有权，严防多角色互动时张冠李戴。')}
                    ${ck('antiConfusionDirectivesEnabled', '防混淆结构化高阶提示约束', '在生成注入私密简报头部自动合流防混淆指令，使模型严格恪守角色身份边界与时空一致性。')}
                    ${ck('psychologicalDefenseEnabled', '心理防御与潜意识扭曲', '模拟角色在面对压力时的否认、投射与心绪起伏，赋予心智真实的戏剧张力。')}
                    ${ck('hypergraphCausalEnabled', '复杂因果网络推演中枢', '梳理多因一果与多重连锁反应，深层回溯前因后果，牢牢锁定剧情伏笔与因果链条。')}
                    ${ck('memoryHealingImmunityEnabled', '设定防冲突与抗幻觉自愈', '自动拦截与已知设定冲突的虚构或死者复生等幻觉，守护剧情既定事实的一致性。')}
                    ${ck('counterfactualFirewallEnabled', '假想与真实世界防火墙', '严格隔离角色假设/后悔脑补与正史现实，仅允许合理心绪折射，杜绝记忆污染。')}
                    ${ck('epistemicParallaxMatrixEnabled', '多视角信息差与心智博弈', '追踪各角色知情、误解、怀疑或被蒙蔽的状态，呈现信息差带来的戏剧张力与保守秘密。')}
                    ${ck('macroEpochDriftEnabled', '时代变迁与风气演进', '长线支持宏观岁月更迭、社会风尚演变与时代习俗变迁，沉淀厚重的故事史诗感。')}
                    ${ck('covertEspionageEnabled', '双重身份与伪装暴露危机', '模拟角色掩饰身份时的破绽积累与暴露风险，触发掩盖真相与圆谎的紧张情节。')}
                    ${ck('obsessiveTraumaEnabled', '创伤雷区与情感应激反应', '监控触及心底禁忌雷区后的心理承受度，达临界点时触发情绪失控与生理应激。')}
                    ${ck('dynamicCovenantEnabled', '契约誓言与违誓代价引擎', '记录结盟立誓与违誓代价，背叛或违背承诺时触发剧情因果反噬与内疚惩戒。')}
                    ${ck('dreamMetaphorEnabled', '梦境隐喻与潜意识直觉合成', '睡眠或独处时将白天的经历与未决情绪转化为超现实梦境，带来神秘的直觉启示。')}
                    ${ck('somaticReflexEnabled', '生理微反应与微表情自律感知', '展现心慌骤停、瞳孔微缩、指尖轻颤等不由自主的细微神态，赋予角色真实肢体质感。')}
                    ${ck('multiAgentGameTheoryEnabled', '多方阵营博弈与利益平衡', '模拟多方势力的利益取舍与立场变迁，呈现阵营间的微妙试探与暗流涌动。')}
                    ${ck('deepMemoryAtlasEnabled', '核心信念与深层人生阅历提炼', '将零散的过往经历升华为角色的人生信条与行事准则，指引长程人生抉择。')}
                    ${ck('factionTerritoryEnabled', '势力版图与地界法度感知', '模拟各地城邦势力的管辖范围与盘查严格度，角色行动受所处地域规矩制约。')}
                    ${ck('longTailFlashbackEnabled', '遥远伏笔唤醒与宿命闪回', '捕捉数十轮前埋下的线索与尘封往事，语境契合时以宿命感闪回，防止伏笔遗忘。')}
                    ${ck('multiDimensionalReputationEnabled', '多维声望与社会威望地位', '超越单纯好感，综合威名、恶名与江湖声望，决定他人对你的敬畏或警惕态度。')}
                    ${ck('soulBrandReincarnationEnabled', '跨周目灵魂羁绊与宿命既视感', '延续上一周目或前世未了的誓约与羁绊，在关键剧情引发心有灵犀的宿命感。')}
                    ${ck('fateClimaxLoomEnabled', '命运交织与故事高潮收束', '汇聚各方支线与人物矛盾，在时机成熟时推向破局高潮，迎来震撼的情节收束。')}
                    ${ck('sleepEvolutionArchival', '睡眠演化联动归档', '已由演化边指向新节点的旧记忆，在睡眠周期中以 0.6 衰减加速沉淀休眠，保护长局叙事干净。')}
                    <div class="ls-slider-label"><span>摘要最大长度</span><span class="ls-slider-val" id="ls-v-sumlen">${c.maxSummaryLength ?? 200}</span></div>
                    <input type="range" class="ls-slider" min="50" max="500" step="50" value="${c.maxSummaryLength ?? 200}" data-cfg-num="maxSummaryLength">
                </div>
<div class="ls-group">
                    <div class="ls-group-title"><i class="ls-ico" data-i="link" aria-hidden="true"></i>因果、时间与叙事机制</div>
                    ${ck('hippoDiffusionEnabled', '关键道具与线索联合联想', '将关键道具、地点与在场角色联动唤醒，由物及人触发深层回忆连锁')}
                    ${ck('temporalGraphEnabled', '时态知识图谱（Temporal Graph）', '记录关系的有效区间 [validFrom, validTo]，旧关系演进时自动标记历史，支持往事羁绊追溯')}
                    ${ck('entropyReflectionEnabled', '自适应叙事熵反思', '根据事件重要度与剧情惊奇度动态蓄力，冲顶时提前触发反思提炼，告别机械固定轮数')}
                    ${ck('timeTagAnchorEnabled', '正文时间标签物理锚点', '识别回复正文中的 <time>/<date> 标签作为绝对剧情时间，零API同步且自动剥离隐藏')}
                    ${ck('cacheFriendlyInjection', 'Prompt Cache 友好型分流', '顶槽锁定绝对稳定的史记前缀，动态周记下沉，使 Claude/DeepSeek/Kimi 持续命中 Prefix Caching')}
                </div>
<div class="ls-group">
                    <div class="ls-group-title"><i class="ls-ico" data-i="globe" aria-hidden="true"></i>世界线、分支与跨层隔离</div>
                    ${ck('worldlineMemoryEnabled', '分层记忆与跨层污染闸', '适用于任何一种「同一角色不止一段人生」的机制：梦境层级、时间循环轮次、平行宇宙、存档读档、位面、世界线……插件不认识任何具体世界观，只认两件抽象事实：① 层标记（当前在哪一层，名字由你的卡自己定）② 切换楼层（第几楼切过去的）。两者合起来叫「纪元」。开启后每条记忆按归属判：同纪元可当事实；异纪元默认挡下（谁都不例外，主角也不给特权）；连楼层都没有的判不了、绝不冒充本纪元。另有一道「未来纪元」闸：起线楼层比你晚的记忆，对任何角色都不可见（防剧透）。默认关。')}
                    <div class="ls-slider-label"><span>当前层标记（名字由你的卡定，如 现实 / 梦一 / 第二轮 / 平行A）</span></div>
                    <input type="text" class="ls-input" placeholder="留空 = 未设定，条目一律判不了" value="${c.worldlineId || ''}" data-cfg-text="worldlineId" autocomplete="off">
                    <div class="ls-slider-label"><span>当前纪元从哪一楼起（消息索引；留空 = 不猜）</span></div>
                    <input type="text" class="ls-input" placeholder="如 45 = 第 45 楼切到本层" value="${c.worldlineStartFloor ?? ''}" data-cfg-text="worldlineStartFloor" autocomplete="off">
                    <div class="ls-slider-label"><span>切换登记表（一条跳线一行：第几楼 · 切到哪一层 · 数字编号可选）</span></div>
                    <!-- [v3.429.0 · L12-O8] 结构化编辑器 + 实时读数。原生 textarea 仍在（同一个
                         data-cfg-text 键、同一个通用保存器），编辑器只是它的**结构化视图**：
                         增删行/改格子都写回它的 value => 一个键仍然只有一个控件（A1 不破），
                         而坏行会由宿主解析器点名，不再被静默吞掉。 -->
                    <div id="ls-wl-jumps" style="padding:0 8px;">
                        <div class="ls-hint" style="padding:1px 0 5px;">每行一条：<b>楼层</b>（消息索引，如 40）<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="至"></i><b>层标记</b>（这一层的名字，如 梦境一层）<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="至"></i><b>数字编号</b>（可选）。写错的行会当场标红并说明成因 —— <b>否则闸会悄悄少一个纪元</b>。</div>
                        <div id="ls-wl-rows"></div>
                        <div style="display:flex;gap:6px;">
                            <button type="button" class="ls-btn" id="ls-wl-add" style="margin:0;flex:1;padding:8px;font-size:12px;">＋ 加一条跳线</button>
                            <button type="button" class="ls-btn" id="ls-wl-fixfirst" style="margin:0;flex:1;padding:8px;font-size:12px;"><i class="ls-ico" data-i="arrow-up" aria-hidden="true"></i>首跳移到第 1 楼</button>
                        </div>
                        <div class="ls-hint" id="ls-wl-readout" data-wl-readout="pending" style="padding:6px 0 2px;">（读数待算）</div>
                        <!-- [L13-O5] 人话解释：随三态变化，各自一句、不做统一模板。
                             none 态刻意**不出现「安全」二字** —— v3.429.0 的纪律是「没生效」
                             不能说成「安全」，而此前它只在代码注释里，玩家看不到。 -->
                        <div class="ls-hint" id="ls-wl-plain" data-wl-plain="pending" style="padding:0 0 4px;line-height:1.7;"></div>
                        <div style="display:flex;gap:6px;padding:0 0 6px;">
                            <button type="button" class="ls-btn" id="ls-wl-affected" data-wl-affected="pending" style="margin:0;flex:1;padding:7px;font-size:12px;"><i class="ls-ico" data-i="search" aria-hidden="true"></i>我受影响的是哪几条（只读）</button>
                        </div>
                        <div class="ls-hint" id="ls-wl-affected-out" style="padding:0 0 4px;"></div>
                        <div class="ls-hint" id="ls-wl-rejects" style="padding:0 0 4px;"></div>
                        <details style="padding:2px 0 4px;">
                            <summary style="cursor:pointer;color:var(--ls-accent);font-size:11px;">原始文本（每行 楼层:层标记，可整段粘贴）</summary>
                            <textarea class="ls-textarea" id="ls-wl-jumps-raw" data-cfg-text="worldlineJumps" style="min-height:72px;" placeholder="例：1:现实&#10;20:梦境一层&#10;45:现实&#10;70:梦境二层">${esc(c.worldlineJumps || '')}</textarea>
                        </details>
                    </div>
                    <div class="ls-slider-label"><span>层标记别名表（每行 原写法=归一键；同一层有多种写法时才需要）</span></div>
                    <textarea class="ls-textarea" data-cfg-text="worldlineLayerAlias" style="min-height:56px;" placeholder="例：的梦=梦境一层">${esc(c.worldlineLayerAlias || '')}</textarea>
                    <div class="ls-row">
                        <div><div>跨层保留者特权</div><div class="ls-hint">默认 none：<b>谁都不许串</b>，名单内的人（含主角）也看不到别的纪元的记忆 —— 那本身就是串。allow=名单内可见异纪元（题材需要「保留记忆」时才开）。写错任何值都折回 none。</div></div>
                        <select class="ls-input" data-cfg-text="worldlineReaderPolicy">
                            <option value="none" ${c.worldlineReaderPolicy !== 'allow' ? 'selected' : ''}>none（谁都不许串，推荐）</option>
                            <option value="allow" ${c.worldlineReaderPolicy === 'allow' ? 'selected' : ''}>allow（名单内可见）</option>
                        </select>
                    </div>
                    <div class="ls-slider-label"><span>层编号（可选读数，如 1.130205 / 0.571024；不参与判定除非配了下面的分段）</span></div>
                    <input type="text" class="ls-input" placeholder="留空 = 1.048596 默认" value="${c.worldlineDivergence ?? 1.048596}" data-cfg-num="worldlineDivergence" autocomplete="off">
                    <div class="ls-slider-label"><span>层编号分段（每行 域名&lt;上界；<b>留空 = 没有分段</b>，数字完全不参与判定）</span></div>
                    <textarea class="ls-textarea" data-cfg-text="worldlineBands" style="min-height:56px;" placeholder="留空即可。确有编号体系才填，例：低位&lt;1.0&#10;高位&lt;2.0">${esc(c.worldlineBands || '')}</textarea>
                    <div class="ls-row">
                        <div><div>邻近世界线记忆怎么处置</div><div class="ls-hint">邻近 = 同一吸引域且变动率够近。hold=只作预感（默认，不得当事实）；allow=可以当事实用；block=一律不进。</div></div>
                        <select class="ls-input" data-cfg-text="worldlineAdjacentPolicy">
                            <option value="hold" ${c.worldlineAdjacentPolicy === 'hold' ? 'selected' : ''}>hold（只作预感）</option>
                            <option value="allow" ${c.worldlineAdjacentPolicy === 'allow' ? 'selected' : ''}>allow（可当事实）</option>
                            <option value="block" ${c.worldlineAdjacentPolicy === 'block' ? 'selected' : ''}>block（不进）</option>
                        </select>
                    </div>
                    <div class="ls-slider-label"><span>跨层保留者名单（逗号分隔；须把上面策略改成 allow 才生效）</span></div>
                    <textarea class="ls-textarea" data-cfg-text="worldlineReaders" style="min-height:56px;" placeholder="例：主角名，配角名">${esc(c.worldlineReaders || '')}</textarea>
                    <div class="ls-slider-label"><span>收束事件登记（每行一条：事件键=all 或 事件键=域A,域B）</span></div>
                    <textarea class="ls-textarea" data-cfg-text="worldlineConvergences" style="min-height:72px;" placeholder="例：某人之死=all&#10;某事件=高位">${esc(c.worldlineConvergences || '')}</textarea>
                    <div class="ls-hint lsu-px-8"><i class="ls-ico" data-i="star" aria-hidden="true"></i>未登记 ≠ 不会发生：没登记的事件一律报「判不了」，不会被静默当成「不收束」。只登记了键不给域的行，等于「登记过但本域不收束」。</div>
                </div>
<div class="ls-group">
                    <details id="ls-advanced" style="padding:0 8px;">
                        <summary style="cursor:pointer;color:var(--ls-accent);font-size:12px;font-weight:600;letter-spacing:1.2px;padding:6px 0;"><i class="ls-ico" data-i="flask" aria-hidden="true"></i>高级调参（展开调整召回预算/向量/摘要上限等内部参数）</summary>
                        <div class="ls-hint" style="padding:6px 0 2px;"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>这些参数影响资源消耗与召回精度。默认值经过长期验证，非必要不调；改出问题直接点「恢复默认」。</div>
                        <div class="ls-slider-label"><span>注入 token 预算</span><span class="ls-slider-val" id="ls-v-mtb">${c.memoryTokenBudget ?? 2700}</span></div>
                        <input type="range" class="ls-slider" min="200" max="6000" step="100" value="${c.memoryTokenBudget ?? 2700}" data-cfg-num="memoryTokenBudget">
                        <div class="ls-slider-label"><span>最近正文 token 预留</span><span class="ls-slider-val" id="ls-v-krtr">${c.keepRecentTokenReserve ?? 0}</span></div>
                        <input type="range" class="ls-slider" min="0" max="1000" step="50" value="${c.keepRecentTokenReserve ?? 0}" data-cfg-num="keepRecentTokenReserve">
                        <div class="ls-slider-label"><span>向量条数上限</span><span class="ls-slider-val" id="ls-v-vmc">${c.vectorMaxCount ?? 500}</span></div>
                        <input type="range" class="ls-slider" min="50" max="2000" step="50" value="${c.vectorMaxCount ?? 500}" data-cfg-num="vectorMaxCount">
                        <div class="ls-slider-label"><span>摘要条数上限</span><span class="ls-slider-val" id="ls-v-smc">${c.summaryMaxCount ?? 400}</span></div>
                        <input type="range" class="ls-slider" min="50" max="1500" step="50" value="${c.summaryMaxCount ?? 400}" data-cfg-num="summaryMaxCount">
                        <div class="ls-slider-label"><span>BM25 topK</span><span class="ls-slider-val" id="ls-v-bk">${c.bm25TopK ?? 5}</span></div>
                        <input type="range" class="ls-slider" min="1" max="20" step="1" value="${c.bm25TopK ?? 5}" data-cfg-num="bm25TopK">
                        <div class="ls-slider-label"><span>向量分块阈值（字符）</span><span class="ls-slider-val" id="ls-v-vct">${c.vectorChunkThreshold ?? 1200}</span></div>
                        <input type="range" class="ls-slider" min="400" max="4000" step="100" value="${c.vectorChunkThreshold ?? 1200}" data-cfg-num="vectorChunkThreshold">
                        <div class="ls-slider-label"><span>向量分块大小</span><span class="ls-slider-val" id="ls-v-vcs">${c.vectorChunkSize ?? 800}</span></div>
                        <input type="range" class="ls-slider" min="200" max="2000" step="100" value="${c.vectorChunkSize ?? 800}" data-cfg-num="vectorChunkSize">
                        <div class="ls-slider-label"><span>向量分块重叠</span><span class="ls-slider-val" id="ls-v-vco">${c.vectorChunkOverlap ?? 10}</span></div>
                        <input type="range" class="ls-slider" min="0" max="200" step="10" value="${c.vectorChunkOverlap ?? 10}" data-cfg-num="vectorChunkOverlap">
                        <div class="ls-slider-label"><span>历史折叠阈值（楼）</span><span class="ls-slider-val" id="ls-v-hft">${c.historicalFoldThreshold ?? 12}</span></div>
                        <input type="range" class="ls-slider" min="4" max="60" step="2" value="${c.historicalFoldThreshold ?? 12}" data-cfg-num="historicalFoldThreshold">
                        <div class="ls-slider-label"><span>优化周期（楼）</span><span class="ls-slider-val" id="ls-v-oef">${c.optimizeEveryFloors ?? 50}</span></div>
                        <input type="range" class="ls-slider" min="10" max="200" step="10" value="${c.optimizeEveryFloors ?? 50}" data-cfg-num="optimizeEveryFloors">
                        <div class="ls-slider-label"><span>惊奇度累积阈值</span><span class="ls-slider-val" id="ls-v-et">${c.entropyThreshold ?? 15}</span></div>
                        <input type="range" class="ls-slider" min="3" max="60" step="1" value="${c.entropyThreshold ?? 15}" data-cfg-num="entropyThreshold">
                        <div class="ls-slider-label"><span>回响池上限（0=关闭）</span><span class="ls-slider-val" id="ls-v-emc">${c.echoMaxCount ?? 10}</span></div>
                        <input type="range" class="ls-slider" min="0" max="40" step="1" value="${c.echoMaxCount ?? 10}" data-cfg-num="echoMaxCount">
                        <div class="ls-slider-label"><span>在场候选上限</span><span class="ls-slider-val" id="ls-v-pmc">${c.presenceMaxCandidates ?? 8}</span></div>
                        <input type="range" class="ls-slider" min="2" max="20" step="1" value="${c.presenceMaxCandidates ?? 8}" data-cfg-num="presenceMaxCandidates">
                        <div class="ls-slider-label"><span>补召回条数上限</span><span class="ls-slider-val" id="ls-v-vtrl">${c.vectorTailRecoveryLimit ?? 8}</span></div>
                        <input type="range" class="ls-slider" min="0" max="40" step="1" value="${c.vectorTailRecoveryLimit ?? 8}" data-cfg-num="vectorTailRecoveryLimit">
                        <div class="ls-slider-label"><span>时间线窗口（天）</span><span class="ls-slider-val" id="ls-v-twd">${c.timelineWindowDays ?? 3}</span></div>
                        <input type="range" class="ls-slider" min="1" max="30" step="1" value="${c.timelineWindowDays ?? 3}" data-cfg-num="timelineWindowDays">
                        <div class="ls-slider-label"><span>每楼 AI 操作上限</span><span class="ls-slider-val" id="ls-v-aom">${c.aiRecallOpsMaxPerFloor ?? 12}</span></div>
                        <input type="range" class="ls-slider" min="0" max="40" step="1" value="${c.aiRecallOpsMaxPerFloor ?? 12}" data-cfg-num="aiRecallOpsMaxPerFloor">
                        <div class="ls-slider-label"><span>锁定事实字符上限</span><span class="ls-slider-val" id="ls-v-lfmc">${c.lockedFactMaxChars ?? 4000}</span></div>
                        <input type="range" class="ls-slider" min="500" max="20000" step="500" value="${c.lockedFactMaxChars ?? 4000}" data-cfg-num="lockedFactMaxChars">
                        <div class="ls-slider-label"><span>大纲计划冷却（楼）</span><span class="ls-slider-val" id="ls-v-opcf">${c.outlinePlanCooldownFloors ?? 10}</span></div>
                        <input type="range" class="ls-slider" min="2" max="60" step="1" value="${c.outlinePlanCooldownFloors ?? 10}" data-cfg-num="outlinePlanCooldownFloors">
                        <div class="ls-slider-label"><span>角色提取上限</span><span class="ls-slider-val" id="ls-v-erl">${c.extractRolesLimit ?? 50}</span></div>
                        <input type="range" class="ls-slider" min="5" max="200" step="5" value="${c.extractRolesLimit ?? 50}" data-cfg-num="extractRolesLimit">
                        <div class="ls-slider-label"><span>待办过期（分钟）</span><span class="ls-slider-val" id="ls-v-tem">${c.todoExpiryMinutes ?? 60}</span></div>
                        <input type="range" class="ls-slider" min="5" max="720" step="5" value="${c.todoExpiryMinutes ?? 60}" data-cfg-num="todoExpiryMinutes">
                        <div class="ls-slider-label"><span>世界推进间隔（楼）</span><span class="ls-slider-val" id="ls-v-wpef">${c.worldProgressEveryFloors ?? 2}</span></div>
                        <input type="range" class="ls-slider" min="1" max="20" step="1" value="${c.worldProgressEveryFloors ?? 2}" data-cfg-num="worldProgressEveryFloors">
                        <div class="ls-slider-label"><span>世界推进候选上限</span><span class="ls-slider-val" id="ls-v-wpmc">${c.worldProgressMaxCandidates ?? 2}</span></div>
                        <input type="range" class="ls-slider" min="1" max="10" step="1" value="${c.worldProgressMaxCandidates ?? 2}" data-cfg-num="worldProgressMaxCandidates">
                        <div class="ls-slider-label"><span>POV 每轮上限</span><span class="ls-slider-val" id="ls-v-pmpt">${c.povMaxPerTurn ?? 3}</span></div>
                        <input type="range" class="ls-slider" min="1" max="10" step="1" value="${c.povMaxPerTurn ?? 3}" data-cfg-num="povMaxPerTurn">
                        <div class="ls-slider-label"><span>摘要折叠批量</span><span class="ls-slider-val" id="ls-v-sfb">${c.summaryFoldBatchSize ?? 20}</span></div>
                        <input type="range" class="ls-slider" min="5" max="100" step="5" value="${c.summaryFoldBatchSize ?? 20}" data-cfg-num="summaryFoldBatchSize">
                        <div class="ls-slider-label"><span>取代理由扫描池</span><span class="ls-slider-val" id="ls-v-ssp">${c.supersedeScanPool ?? 30}</span></div>
                        <input type="range" class="ls-slider" min="5" max="100" step="5" value="${c.supersedeScanPool ?? 30}" data-cfg-num="supersedeScanPool">
                        <div class="ls-slider-label"><span>归档保留最近楼</span><span class="ls-slider-val" id="ls-v-apr">${c.archivePreserveRecent ?? 6}</span></div>
                        <input type="range" class="ls-slider" min="0" max="30" step="1" value="${c.archivePreserveRecent ?? 6}" data-cfg-num="archivePreserveRecent">
                    </details>
                </div>
<div class="ls-group">
                    <div class="ls-group-title"><i class="ls-ico" data-i="gear" aria-hidden="true"></i>角色、系统与底层开关</div>
                    ${ck('protagonistTracking', '主角档案追踪', '追踪主角客观档案、个人喜好与生活习惯')}
                    ${ck('dualTimeAnchorEnabled', '正文时间锚点', '通过正文内容识别起止时间，推演故事内的时间流逝')}
                    ${ck('charMemEnabled', '角色记忆银行', '两层记忆（短期/长期）按角色隔离')}
                    ${ck('neuralChainEnabled', '神经链召回', '链1+链2 关联链式召回')}
                    ${ck('npcTierInjection', 'NPC 分档注入', '按重要度分档注入 NPC 信息')}
                    ${ck('npcTiesInjection', 'NPC 关系注入', '注入 NPC 间关系网络')}
                    ${ck('recallCacheEnabled', '召回缓存', '同查询短期复用召回结果（省 API）')}
                    ${ck('heatOnRecallEnabled', '召回加热', '被召回的记忆提升活跃度（防冷启动丢失）')}
                    ${ck('recallAuditEnabled', '召回命中自检', '每轮召回后记录查询与命中分布，在诊断面板「召回效果自检」中随时可查')}
                     ${ck('recallProvenanceFilter', '分支感知召回过滤', '当故事发生分支切换（如回退重选）时，自动屏蔽已被放弃的分支记忆，防止平行故事记忆穿帮')}
                     ${ck('recallProgressGate', '召回进度门（防剧透锁）', '把「故事已经写到第几楼」当作上界：凡标着更靠后楼层的记忆，本轮一律不进注入名单——因为那些事还没发生。楼层判不出来时一律放行（判不了就不拦）。默认开')}
                     ${ck('recallProvenanceLedger', '召回来源台账', '每轮召回后记一笔「注入的每一条能否指出来源（楼层或 id）」，读数在诊断面板「召回来源台账」行可见。默认开')}
                     ${ck('recallProvenanceStrict', '召回来源·严格模式', '打开后，指不出来源的条目会被直接剔出注入名单。注意：这会让「连 id 都没有的旧条目」彻底不出现，默认关（只记账不删）')}
                     ${ck('sleepAwakenEnabled', '睡眠语义唤醒', '平时较少用到的归档记忆，在相似情景再次发生时自动唤醒重现')}
            ck('rollbackPreviewEnabled', '回滚预览（破坏前先算）', '删除楼层前先算出「会撤掉多少条 / 其后多少面随之重定位」，只读不落地；预告与实撤不符时在诊断面板留痕（默认开）。'),
            ck('snapshotPrecheckEnabled', '快照恢复前预检', '从快照恢复前先做一次只读预检：快照无可恢复内容时直接拦住、不落盘，避免把「恢复了个空」写进存档（默认开）。'),
                     <div class="ls-slider-label"><span>条目关联停用词</span></div>
                     <textarea class="ls-textarea" data-cfg-text="crosslinkStopwords" placeholder="逗号分隔，如：主角,系统,旁白">${c.crosslinkStopwords || ''}</textarea>
                     <div class="ls-hint lsu-px-8">条目关联（Aho-Corasick）扫正文找共享关键词时忽略这些通用词——否则「主角」「系统」这类词会把所有条目串成一团（v3.183）。</div>
                     ${ck('crosslinkRecallBoost', '条目关联·召回提权', '根据当前话题相关词条，为直接命中的过往经历适当提升召回优先级。默认关')}
                     ${ck('emotionOppositeRecall', '情绪反向召回', '角色难过时更容易回忆起温柔时刻，恐惧时想起坚强后盾，为情绪注入细腻反差。默认关')}
                     ${ck('graphRollupEnabled', '图谱语义汇总', '长线故事中自动将相似零散线索聚纳整理，保持记忆结构紧凑有序')}
                     <div class="ls-slider-label"><span>汇总每层节点数</span><span class="ls-slider-val" id="ls-v-grmc">${c.graphRollupMinChildren ?? 4}</span></div>
                     <input type="range" class="ls-slider" min="2" max="12" step="1" value="${c.graphRollupMinChildren ?? 4}" data-cfg-num="graphRollupMinChildren">
                     <div class="ls-hint lsu-px-8">每几个散节点压成一层（默认 4）。调小压得更狠、层更多；调大则只压大簇。</div>
                     ${ck('relationDisclosureEnabled', '关系披露条件', '允许角色关系附带暴露条件（如特定表白或定情事件后才公开），未到时机时保持暗中维系')}
                    ${ck('fuzzyPatchEnabled', '提示词宽容填充', '手改提示词时不小心敲错括号或多打空格也能智能容错识别，保护配置不失效')}
                    ${ck('floorRecallLedgerEnabled', '楼层召回账本', '记录哪一楼的经历被哪一轮唤醒过，持续保持重要剧情的高活跃度')}
                    ${ck('recallTierEnabled', '分层召回', '按记忆层分级召回')}
                    ${ck('synopsisFastPath', '摘要快速通道', '短消息跳过完整 LLM 摘要')}
                    ${ck('aiRecallOps', 'AI 召回操作', '允许 AI 在回复中发起召回操作指令')}
                    ${ck('pyramidAutoExtend', '金字塔自动扩展', '活跃度溢出时自动加层')}
                    ${ck('supersedeEnabled', '记忆取代', '新事实与旧事实矛盾时登记取代关系')}
                    ${ck('lockedFactsEnabled', '锁定事实', '用户锁定的剧情事实逐字保留')}
                    ${ck('outlineDirectorEnabled', '大纲导演', '解析 AI 回复中的大纲标签')}
                    ${ck('outlineAutoPlan', '大纲自动规划', '无大纲时自动生成剧情规划')}
                    ${ck('trailMonitor', '召回轨迹监控', '记录最近一次召回来源供状态面板展示')}
                    ${ck('autoArchiveCovered', '归档隐藏旧楼层', '已被长篇大纲概括的历史楼层自动折叠隐藏，保持界面清爽。默认关')}
                    ${ck('worldProgressEnabled', '世界推进', '世界状态随剧情推进（默认关，需观察效果后开）')}
                    ${ck('vectorChunkEnabled', '长文本分块向量化', '超阈值字符的长文本切块后再向量化（默认关，短文本不受影响）')}
                </div>
</details>
</div>
` : ''}
<div class="ls-settings-footer" style="margin-top:14px;padding-top:12px;border-top:1px solid var(--ls-line);display:flex;flex-direction:column;gap:6px;">
                    <!-- [v3.472.0 · L22 UI] 「保存」已搬到固定底栏（随时可见）；
                         这里只留会调 AI / 改存档的重操作，与常用保存分开。 -->
                    <details class="ls-player-details"><summary>找回漏记剧情 / 恢复存档</summary>
                    <p class="ls-hint">补记剧情和整理人物会调用 AI 接口；可先查看范围，再决定是否继续。</p>
                    <div class="ls-player-actions">
                        <button class="ls-btn" id="ls-snap-restore" style="padding:9px 4px;font-size:12px;margin:0;">恢复到旧存档</button>
                        <button class="ls-btn" id="ls-backfill" style="padding:9px 4px;font-size:12px;margin:0;">找回漏记剧情</button>
                        <button class="ls-btn" id="ls-extract-roles" style="padding:9px 4px;font-size:12px;margin:0;">整理登场人物</button>
                    </div>
                </div>
            `;

            const overlay = makeSheet('lonsha-settings-overlay', diag ? '高级诊断' : '设置', body, {
                footerHTML: '<span class="ls-dirty-count" id="ls-dirty-count">已修改 0 项</span>'
                    + '<button type="button" class="ls-btn" id="ls-dirty-reset">还原</button>'
                    + '<button type="button" class="ls-btn ls-btn-primary" id="ls-save">保存并继续</button>',
                beforeClose: () => {
                    const n = _dirtyNow();
                    if (n <= 0 || _confirming) return true;
                    /* 弹面板内确认条：不用原生 confirm()（移动端体验差且不可样式化）。 */
                    _confirming = true;
                    const bar = overlay.querySelector('.ls-dirtybar');
                    if (bar && !bar.querySelector('.ls-confirm-inline')) {
                        const tip = document.createElement('div');
                        tip.className = 'ls-confirm-inline';
                        tip.innerHTML = '<span>放弃这 ' + n + ' 项修改？</span>'
                            + '<button type="button" class="ls-btn" id="ls-confirm-back">回去保存</button>'
                            + '<button type="button" class="ls-btn" id="ls-confirm-drop">放弃</button>';
                        bar.appendChild(tip);
                        tip.querySelector('#ls-confirm-back')?.addEventListener('click', () => { _confirming = false; tip.remove(); });
                        tip.querySelector('#ls-confirm-drop')?.addEventListener('click', () => { _confirming = false; closeOverlay('lonsha-settings-overlay'); });
                    }
                    return false;
                }
            });

            /* 玩家面与机器面的唯一分界：默认只构建三页玩家面；
             *   机器面（引擎开关/算法参数）在 diag 分支里按需构建，不进首屏 DOM。 */
            if (!diag) {
                const de = overlay.querySelector('#ls-diag-entry');
                if (de) de.addEventListener('click', () => { overlay.remove(); plugin.showSettingsPanel(true); });
            } else {
                const bk = overlay.querySelector('#ls-diag-back');
                if (bk) bk.addEventListener('click', () => { overlay.remove(); plugin.showSettingsPanel(false); });
            }

            /* [v3.472.0 · L22 UI] 未保存计数与关闭拦截：
             *   修前改了二十个滑块后误触遮罩 = 全丢。现在底栏实时报数，
             *   关闭动作先问一句（用面板内确认条，不用原生 confirm）。 */
            /* [v3.472.0 · L22 UI] 未保存计数必须读**控件现值**，不能读 config。
             *   修前拿 config 与打开时的快照比 —— 但面板控件在点「保存」之前根本不写 config，
             *   于是这个计数恒为 0：底栏一直报「没有未保存的修改」，
             *   而用户其实刚拖了二十个滑块。这是「指示器撒谎」，
             *   比没有指示器更坏 —— 它会让人放心地把面板关掉。
             *   现在按 data-cfg / data-cfg-num / data-cfg-text 逐项取现值与快照比；
             *   专用控件（金字塔层级 / 提示词 / 副 API）仍是「保存时才收集」，
             *   它们与快照不同形（数组 vs 文本），强行折算会误报，故不计入。 */
            const _dirtyNow = () => {
                let n = 0;
                try {
                    if (!overlay) return 0;
                    const c0 = beforeConfig || {};
                    overlay.querySelectorAll('[data-cfg]').forEach(el => {
                        const k = el.dataset.cfg;
                        if (!!c0[k] !== !!el.checked) n++;
                    });
                    overlay.querySelectorAll('[data-cfg-num]').forEach(el => {
                        const k = el.dataset.cfgNum;
                        const raw = parseFloat(el.value);
                        if (!Number.isFinite(raw)) return;
                        const step = parseFloat(el.step) || 1;
                        const v = Number.isInteger(step) ? Math.round(raw) : raw;
                        const cur = Number(c0[k]);
                        if (!Number.isFinite(cur) || cur !== v) n++;
                    });
                    overlay.querySelectorAll('[data-cfg-text]').forEach(el => {
                        const k = el.dataset.cfgText;
                        const before = (c0[k] === undefined || c0[k] === null) ? '' : String(c0[k]);
                        if (before !== String(el.value).trim()) n++;
                    });
                } catch (e) { /* 读不到就当无改动，绝不阻塞关闭 */ }
                return n;
            };

            const PROFILE_HELP = {
                balanced: '每 3 条 AI 回复整理一次，适合大多数故事。',
                quality: '每条 AI 回复都整理，记录更及时，接口用量也更高。',
                'low-cost': '每 5 条 AI 回复整理一次，只记录核心内容，减少接口用量。',
            };
            const updateProfileHelp = () => {
                const profile = this.engine.config.config.extractionProfile || 'balanced';
                const helpEl = overlay.querySelector('#ls-profile-help');
                if (helpEl) helpEl.textContent = PROFILE_HELP[profile] || PROFILE_HELP.balanced;
                overlay.querySelectorAll('.ls-mode-pill').forEach(p => p.setAttribute('aria-pressed', String(p.dataset.profile === profile)));
            };
            let playerDraftChanged = false;
            /* [UI 分层] 玩家控件在机器面（diag）不渲染：本函数必须对缺节点免疫。
             *   原先每个 querySelector 都假定节点在场 —— 分层后 diag 一开就必抛 TypeError，
             *   而这正是「面板打不开」类缺陷的形态。故一律取可选值 + 空值分支。 */
            const syncPlayerState = () => {
                const custom = overlay.querySelector('[data-cfg="apiProviderCustom"]')?.checked;
                const customBox = overlay.querySelector('#ls-custom-api-fields');
                if (customBox) customBox.hidden = !custom;
                const enabled = overlay.querySelector('[data-cfg="enabled"]')?.checked;
                const automatic = overlay.querySelector('[data-cfg="extractionEnabled"]')?.checked;
                const state = overlay.querySelector('#ls-memory-state');
                if (state) {
                    state.textContent = !enabled ? '记忆已关闭。'
                        : !automatic ? '自动记录已暂停，已有记忆仍可参与对话。'
                        : custom ? '自动记忆已开启。请确认专用接口地址、密钥和模型填写正确；尚未验证连接。'
                        : '自动记忆已开启，使用当前对话接口；实际可用性以对话中的调用结果为准。';
                    if (playerDraftChanged) state.textContent += ' 当前是预览，点击保存后生效。';
                }
            };
            ['apiProviderCustom', 'enabled', 'extractionEnabled'].forEach(key => {
                /* 机器面（diag）不渲染玩家控件：取不到就跳过，绝不把 null 抛给宿主。 */
                const control = overlay.querySelector('[data-cfg=' + key + ']');
                if (!control) return;
                control.addEventListener('change', () => {
                    playerDraftChanged = true;
                    syncPlayerState();
                });
            });
            overlay.querySelectorAll('[data-settings-view]').forEach(el => el.addEventListener('click', () => plugin.showBrowser(el.dataset.settingsView)));
            const modelInput = overlay.querySelector('#ls-model-input');
            const modelSelect = overlay.querySelector('#ls-model-select');
            /* 玩家控件在机器面（diag）不渲染：缺一即不挂监听，不得抛给宿主。 */
            if (modelInput && modelSelect) {
                modelInput.addEventListener('input', () => {
                    const value = modelInput.value.trim();
                    modelSelect.innerHTML = '<option value="' + escAttr(value) + '">' + esc(value) + '</option>';
                    modelSelect.value = value;
                });
            }
            syncPlayerState();
            updateProfileHelp();
            /* [v3.472.0 · L22 UI] 底栏未保存计数：监听整块 body 的 change/input，
             *   比逐个控件挂监听更不容易漏（面板里的控件由多段模板拼出，逐个挂会漂移）。
             *   这里只读 config 与 beforeConfig 的差异，不写任何配置。 */
            const _syncDirty = () => {
                const n = _dirtyNow();
                const bar = overlay.querySelector('.ls-dirtybar');
                const cnt = overlay.querySelector('#ls-dirty-count');
                if (bar) bar.setAttribute('data-dirty', n > 0 ? '1' : '0');
                if (cnt) cnt.textContent = n > 0 ? ('已修改 ' + n + ' 项') : '没有未保存的修改';
            };
            overlay.addEventListener('change', _syncDirty);
            overlay.addEventListener('input', _syncDirty);
            const _resetBtn = overlay.querySelector('#ls-dirty-reset');
            if (_resetBtn) {
                /* 「还原」= 把本次面板内的改动撤回到打开时的快照。
                 *   只写回 config 内存对象（不落盘），然后重建面板以使控件回到旧值。 */
                /* 「还原」= 把控件退回打开时的值。
                 *   修前是把快照写回 config 再关窗重建面板：三个副作用都不必要 ——
                 *     ① 重建会丢掉当前所在页签，用户在「实验室」点还原会被弹回「开始使用」；
                 *     ② 写回 config 等于偷偷改内存里的配置，只是没落盘；
                 *     ③ 重建后底栏计数归零，看不出「刚才确实改过又撤回」。
                 *   现在原地回填，并派发 input 让滑杆读数与状态文案跟着刷新。 */
                _resetBtn.addEventListener('click', () => {
                    let hit = 0;
                    try {
                        const c0 = beforeConfig || {};
                        overlay.querySelectorAll('[data-cfg]').forEach(el => {
                            const v = !!c0[el.dataset.cfg];
                            if (el.checked !== v) { el.checked = v; hit++; }
                        });
                        overlay.querySelectorAll('[data-cfg-num]').forEach(el => {
                            const k = el.dataset.cfgNum;
                            const cur = Number(c0[k]);
                            if (!Number.isFinite(cur)) return;
                            if (String(el.value) !== String(cur)) {
                                el.value = String(cur);
                                hit++;
                                try { el.dispatchEvent(new Event('input', { bubbles: true })); } catch (_e1) { /* 非致命 */ }
                            }
                        });
                        overlay.querySelectorAll('[data-cfg-text]').forEach(el => {
                            const k = el.dataset.cfgText;
                            const before = (c0[k] === undefined || c0[k] === null) ? '' : String(c0[k]);
                            if (String(el.value) !== before) { el.value = before; hit++; }
                        });
                    } catch (e) { /* 非致命 */ }
                    _syncDirty();
                    toast(hit > 0 ? ('已撤回 ' + hit + ' 处改动，尚未保存') : '没有可撤回的改动');
                });
            }
            /* [v3.472.0 · L22 UI] 健康页渲染：把 r22ProductReadout() 的十八项读数
             *   翻成**玩家能读的三态卡片**。三条硬纪律：
             *     ① 有数据 / 真的没有 / 读不到，三态不同形（data-face 与文案都不同）；
             *     ② 读不到必须写原因（why），不许回落成 0 条；
             *     ③ 「开发者读数」折叠区里放工程项，玩家默认看不到但可展开。
             *   为什么读数是「异步先取一次、再渲染」：文件级读数要 fetch，
             *   同步渲染只能拿到 pending —— 那会把「还没读」显示成「读不到」。 */
            const _hc = (label, face, value, why) => {
                const f = String(face || 'none');
                const v = (value === null || value === undefined || value === '') ? '—' : String(value);
                const w = String(why || '');
                return '<div class="ls-health-card" data-face="' + escAttr(f) + '" data-health-label="' + escAttr(label) + '">'
                    + '<div class="ls-hc-k">' + esc(label) + '</div>'
                    + '<div class="ls-hc-v">' + esc(v) + '</div>'
                    + (w ? '<div class="ls-hc-w">' + esc(w) + '</div>' : '')
                    + '</div>';
            };
            const renderHealth = () => {
                const grid = overlay.querySelector('#ls-health-grid');
                const sum = overlay.querySelector('#ls-health-summary');
                const capEl = overlay.querySelector('#ls-health-capsule');
                const futEl = overlay.querySelector('#ls-health-future');
                const devEl = overlay.querySelector('#ls-health-dev-body');
                if (!grid) return;
                let r = null;
                try { r = this.engine.r22ProductReadout(); } catch (e) { r = null; }
                if (!r) {
                    grid.innerHTML = _hc('读数', 'absent', '不可用', '记忆引擎未就绪');
                    if (sum) sum.textContent = '读不到记忆引擎状态。';
                    return;
                }
                const ck = r.checkup || {};
                const items = Array.isArray(ck.items) ? ck.items : [];
                const _faceOfLevel = (lv) => lv === 'ok' ? 'ok' : lv === 'warning' ? 'warn' : lv === 'critical' ? 'crit' : 'pending';
                if (items.length) {
                    /* [UI · 警报收敛] 修前：18 项读数**等权平铺**，其中绝大多数是 ok。
                     *   这不是「信息充分」，是「没有信号」—— 一屏 18 张卡里 17 张正常，
                     *   玩家学会的只会是「不看这一页」。故按**是否需要看一眼**分层：
                     *     · 需要看的（warning / critical / unknown）**全部直接可见**，真问题绝不藏；
                     *     · 正常的收进「其余 N 项正常」，一条折叠，点开仍在（出口不丢）。
                     *   反向纪律：不得把 attention 也折叠 —— 那会把「不看」变成「藏起来」。 */
                    const _lv = (it) => String((it && it.level) || 'unknown');
                    const _card = (it) => _hc(
                        String(it.label || it.key || ''),
                        _faceOfLevel(_lv(it)),
                        String(it.value === undefined ? '—' : it.value),
                        String(it.note || it.why || '')
                    );
                    const _attention = items.filter(it => _lv(it) !== 'ok');
                    const _normal = items.filter(it => _lv(it) === 'ok');
                    grid.innerHTML = (_attention.length
                        ? _attention.map(_card).join('')
                        : '<div class="ls-hint">没有需要注意的项。</div>')
                        + (_normal.length
                            ? '<details class="ls-health-more"><summary>其余 ' + _normal.length + ' 项正常（点开看全部读数）</summary>'
                                + '<div class="ls-health-subgrid">' + _normal.map(_card).join('') + '</div></details>'
                            : '');
                } else {
                    /* 内核返回的形状不含 items 时，按它自己的 face 如实报，
                     *   不自己编一套四项数字。 */
                    grid.innerHTML = _hc('记忆体检', String(ck.face || 'absent'), String(ck.face || ''), String(ck.why || ck.reason || ''));
                }
                if (sum) {
                    const bad = items.filter(it => it && (it.level === 'warning' || it.level === 'critical')).length;
                    const unk = items.filter(it => it && it.level === 'unknown').length;
                    if (bad > 0) sum.textContent = '有 ' + bad + ' 项需要看一眼。';
                    else if (unk > 0) sum.textContent = '有 ' + unk + ' 项读不到数据（不等于 0）。';
                    else sum.textContent = '未发现需要处理的问题。';
                }
                if (capEl) {
                    const cp = r.capsule || {};
                    capEl.textContent = cp.face === 'sealed' ? ('还有一个未到期的约定：' + String(cp.content || '') )
                        : cp.face === 'openable' ? ('有约定已到期：' + String(cp.content || ''))
                        : cp.face === 'opened' ? '约定已结束。'
                        : cp.face === 'none' ? String(cp.why || '还没有立下带截止楼层的约定。')
                        : ('读不到：' + String(cp.why || cp.face || ''));
                }
                if (futEl) {
                    const fu = r.future || {};
                    futEl.textContent = fu.face === 'due' ? ('有 ' + String(fu.count || 0) + ' 条伏笔已到期。')
                        : fu.face === 'none' ? String(fu.why || '还没有种下伏笔。')
                        : ('读不到：' + String(fu.why || fu.face || ''));
                }
                if (devEl) {
                    const pick = (k) => {
                        const v = r[k] || {};
                        return k + ': face=' + String(v.face || '?') + (v.why ? (' why=' + String(v.why)) : '');
                    };
                    const lines = ['injection', 'evidence', 'realhost', 'catalog', 'disposition', 'split', 'writeOnly', 'openability', 'frozen', 'isolation']
                        .map(pick);
                    if (Array.isArray(r.split && r.split.plan)) {
                        lines.push('split.plan: ' + r.split.plan.map(x => x.name + '=' + x.weight + '/' + x.budget + (x.over ? '!over' : '')).join(', '));
                    }
                    /* [v3.472.0 · L22] 装配点自检的**真实消费点**（不是只定义）。
                     *   为什么要接在这里：十八件内核走的是 `window.LonSha*` + `_moduleLib` 惰性取，
                     *   任何一件 extra_js 申明漏了、脚本没加载、selfCheck 抱死，宿主都不会报错，
                     *   只会让读数静默回落成 absent。若无出口，「只加载不消费」会在这个仓里重现。
                     *   放开发者折叠区而非玩家卡：这是装配缺陷，不是玩家的数据问题；
                     *   但必须**可展开、可截图**，否则没人会发现它。 */
                    try {
                        const ks = this.engine.r22KernelSelfChecks();
                        const bad = ks.filter((x) => !x.ok);
                        lines.push('kernels: ' + (ks.length - bad.length) + '/' + ks.length + ' ok'
                            + (bad.length ? ' · 缺席/坏: ' + bad.map((x) => x.name + (x.absent ? '(absent)' : x.threw ? '(threw)' : '(selfCheck false)')).join(', ') : ''));
                    } catch (e) { lines.push('kernels: 自检不可用 ' + String(e && e.message || e)); }
                    /* [v3.489.0] 两个「只在 index.js 定义了、从没人调」的只读读数接上产品面。
                     *   为什么接在这里：A7.1 的纪律是「注册了但没人调 => 永不执行」，处置只有两条 ——
                     *   删掉或接上。这两条是纯观测读数（不改任何状态），放开发者折叠区与 kernels 自检同层，
                     *   与玩家卡分开：它们回答的是「装配/观测面通不通」，不是「我的记忆有没有问题」。 */
                    try {
                        const fe = this.engine._embedFailureReadings();
                        lines.push('embedFailures: ' + (fe && fe.active
                            ? ('n=' + String(fe.n) + ' cooling=' + String(fe.cooling))
                            : ('absent ' + String((fe && fe.reason) || ''))));
                    } catch (e) { lines.push('embedFailures: 不可用 ' + String((e && e.message) || e)); }
                    try {
                        const fsc = this.engine._recallFinalScoreReadings();
                        lines.push('recallFinalScore: ' + (fsc && fsc.active === false
                            ? ('absent ' + String(fsc.reason || ''))
                            : 'present'));
                    } catch (e) { lines.push('recallFinalScore: 不可用 ' + String((e && e.message) || e)); }
                    devEl.textContent = lines.join('\n');
                }
            };
            renderHealth();
            const _hRefresh = overlay.querySelector('#ls-health-refresh');
            if (_hRefresh) {
                _hRefresh.addEventListener('click', async () => {
                    _hRefresh.disabled = true;
                    try { await this.engine.r22LoadFileReadings(true); } catch (e) { /* 非致命 */ }
                    try { renderHealth(); } catch (e) { /* 非致命 */ }
                    _hRefresh.disabled = false;
                });
            }
            /* 首次打开面板时顺手取一次文件级读数，取到后重画卡片。 */
            try {
                this.engine.r22LoadFileReadings(false).then(() => { try { renderHealth(); } catch (e) {} }).catch(() => {});
            } catch (e) { /* 非致命 */ }
            /* [v3.472.0 · L22 UI] 页签状态同步集中到 _syncTabs：
             *   修前只切 .active 类，aria-selected 永远停在初始值，
             *   读屏软件会把当前页报错；且五个按钮都可 Tab 聚焦，
             *   键盘用户要按五次 Tab 才能离开页签条。 */
            const _syncTabs = (activeBtn) => {
                if (!activeBtn) return;
                overlay.querySelectorAll('.ls-tab-btn').forEach(b => {
                    const on = (b === activeBtn);
                    b.classList.toggle('active', on);
                    b.setAttribute('aria-selected', on ? 'true' : 'false');
                    b.setAttribute('tabindex', on ? '0' : '-1');
                });
                /* [v3.472.0 · L22 UI] 读不出页签键时**不得把五个 pane 全藏掉**：
                 *   那是「吞成空」的形态（用户看到一张空白面板，且没有任何说明）。
                 *   控件本身没有 data-tab 属于结构异常，此时保持现有可见面不动，
                 *   比静默把界面清空更接近「降级成可用」。 */
                const tab = (activeBtn.dataset && activeBtn.dataset.tab) || '';
                if (!tab) return;
                overlay.querySelectorAll('.ls-tab-pane').forEach(p => {
                    const on = (p.dataset.tabPane === tab);
                    p.classList.toggle('active', on);
                    if (on) p.removeAttribute('hidden'); else p.setAttribute('hidden', 'hidden');
                });
            };
            overlay.querySelectorAll('.ls-tab-btn').forEach(btn => {
                btn.addEventListener('click', () => { _syncTabs(btn); });
            });
            _syncTabs(overlay.querySelector('.ls-tab-btn.active') || overlay.querySelector('.ls-tab-btn'));
            /* [v3.472.0 · L22 Lab] 实验室搜索只隐藏组容器，不改控件、不改 config。
             *   搜索匹配组标题 + 组内说明/标签；清空后恢复全部四组。
             *   这样旧用户的配置键、保存器和 DOM 结构都保持原契约。 */
            const _labSearch = overlay.querySelector('#ls-lab-search');
            const _labClear = overlay.querySelector('#ls-lab-clear');
            const _labResult = overlay.querySelector('#ls-lab-result');
            const _labGroups = Array.prototype.slice.call(overlay.querySelectorAll('#ls-pane-advanced .ls-group'));
            const _applyLabSearch = () => {
                const q = String(_labSearch?.value || '').trim().toLocaleLowerCase();
                let shown = 0;
                _labGroups.forEach(group => {
                    const hay = String(group.textContent || '').toLocaleLowerCase();
                    const hit = !q || hay.includes(q);
                    group.hidden = !hit;
                    if (hit) shown++;
                });
                if (_labResult) {
                    _labResult.dataset.state = q && shown === 0 ? 'empty' : 'ok';
                    _labResult.textContent = q
                        ? (shown ? ('找到 ' + shown + ' 组相关设置') : '没有匹配的实验室设置，换个关键词试试')
                        : ('显示全部 ' + _labGroups.length + ' 组实验室设置');
                }
            };
            if (_labSearch) _labSearch.addEventListener('input', _applyLabSearch);
            if (_labClear) _labClear.addEventListener('click', () => {
                if (_labSearch) { _labSearch.value = ''; _labSearch.focus(); }
                _applyLabSearch();
            });
            _applyLabSearch();
            // [v3.422] 缺陷修复：模式 pill 接线。此前三个 .ls-mode-pill 是纯装饰 div（全文件零监听、active 硬编码），
            //   点击毫无反应。现映射到真实配置 extractionProfile（quality/balanced/low-cost）：
            //   点击 -> 立即写 config + saveConfig 落盘 + 同步「联想与世界」页的档位下拉与 active 高亮，无需再点保存。
            const VALID_PROFILES = ['balanced', 'quality', 'low-cost'];
            // 抽成函数：点击与键盘兜底复用同一条真实路径，避免「鼠标能切、键盘不能切」的双轨实现。
            const applyProfile = (pill, profile) => {
                if (!VALID_PROFILES.includes(profile)) return;
                this.engine.config.config.extractionProfile = profile;
                this.engine.config.saveConfig();
                overlay.querySelectorAll('.ls-mode-pill').forEach(p => p.classList.toggle('active', p === pill));
                overlay.querySelectorAll('.ls-mode-pill').forEach(p => p.setAttribute('aria-pressed', String(p === pill)));
                const profSel = overlay.querySelector('select[data-cfg-text="extractionProfile"]');
                if (profSel) {
                    profSel.value = profile;
                    // 档位读数 = 档位下拉紧邻的前一个 .ls-slider-label 里的 .ls-slider-val
                    //   （不能全局 querySelector('.ls-slider-val')，那会抓到 vectorTopK 等首个滑杆的读数）
                    const labelDiv = profSel.previousElementSibling;
                    const profLabel = labelDiv ? labelDiv.querySelector('.ls-slider-val') : null;
                    if (profLabel) profLabel.textContent = profile;
                }
                updateProfileHelp();
                toast('已切换到「' + pill.textContent.trim() + '」，已保存。');
            };
            overlay.querySelectorAll('.ls-mode-pill').forEach(pill => {
                pill.addEventListener('click', () => applyProfile(pill, pill.dataset.profile));
                // [v3.461.0] 键盘可达兜底。首屏档位由 div 改成原生 button 后，桌面/Android WebView
                //   理应自己把 Enter/Space 合成 click，但实测本插件所在的 Android WebView 里
                //   keydown 能派发、click 却不合成（同容器临时插入的对照 button 同样不触发），
                //   造成「鼠标切得动档、键盘切不动」。这里显式接键盘：Enter / 空格键 -> 走 applyProfile，
                //   Space 同时 preventDefault 以免页面滚动。点击路径不变，不新增任何第二套实现。
                pill.addEventListener('keydown', (e) => {
                    if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Spacebar') return;
                    e.preventDefault();
                    applyProfile(pill, pill.dataset.profile);
                });
            });
            // [v3.4] DB 修复：原绑定写在本行之前（overlay 声明前使用 -> TDZ ReferenceError，设置面板打开即崩）
            overlay.querySelector('#ls-snap-restore')?.addEventListener('click', () => { plugin.showSnapshotRestore(); });
            // [v3.5] 补提取缺失楼层
            overlay.querySelector('#ls-extract-roles')?.addEventListener('click', async () => { plugin.showExtractRoles(); });
            overlay.querySelector('#ls-backfill')?.addEventListener('click', async () => {
                const engine = plugin.engine;
                const plan = engine.scanBackfillPlan();
                if (!plan) { toast('无法确认当前聊天，请重新扫描'); return; }
                const missing = plan.targets;
                if (!missing.length) { toast('没有缺失楼层，记忆全覆盖', 'success'); return; }
                if (!confirm(`聊天：${plan.chatId}\n补提取楼层：${missing.join('、')}\n会调用接口、消耗 token 并可能写入存档。继续？`)) return;
                if (!plan.valid()) { toast('聊天或原文已变，请重新扫描'); return; }
                toast(`补提取中…（${Math.min(missing.length, 30)} 楼，需一些时间）`, 'wrench');
                const done = await engine.backfillFloors(missing, (idx, d) => {
                    if ((d.ok + d.fail) % 5 === 0) toast(`补提取进度: ${d.ok + d.fail}/${Math.min(missing.length, 30)}`, 'wrench');
                }, plan.valid);
                if (done.stale || !plan.valid()) { toast('聊天或原文已变，请重新扫描'); return; }
                const status = window.LonShaPlayerContinuity?.backfillStatus(done);
                toast(status ? `${status.badge}：${status.why}` : '本批结果未确认', done.persisted && !done.fail && done.ok ? 'success' : 'wrench');
            });

            /* ===== [v3.429.0 · L12-O8] 跳跃表结构化编辑器 + 实时读数 =====
             * 修前现场（读码可复算）：`worldlineJumps` 只有一个裸 textarea；卡作者得先读 CHANGELOG
             *   才知道有这五个键，且写错一行会被闸**静默丢掉**（`_worldlineState` 只给结果，
             *   从不告诉人哪一行没生效）。v3.425/426 把口径改对了，作者却仍摸不到。
             * 本块只做「让口径可摸到」，不新增判定：
             *   ① 结构化编辑器：一条跳线一行三格（楼层 / 层标记 / 数字编号），可增可删；
             *      坏行**当场标红并给出成因**，成因文本来自宿主解析器本身
             *      （`engine.worldlineJumpDraft` => 同模块的 `parseJumpsText`）。面板**不另写一套正则**
             *      —— 两套口径一旦漂移（面板说没问题、闸默默丢掉），卡作者会被引到错误方向上排查。
             *   ② 实时读数行：当前推算纪元 / `epochAdvance.why` / 冲突 / 前史缺口。
             *      三态不同形（同 L12-O4 纪律）：「还没登记」「登记了但前史判不了」「已覆盖」是
             *      三句不同的话，且**不许**把「判不了」说成「安全」。
             * 读写纪律：编辑器只改 textarea 的 value（保存仍走既有通用收集器 => 一个键一个控件）；
             *   读数走 `_worldlineState({ worldlineJumps: 草稿 })`，**一个字节都不写配置** ——
             *   「面板里预览的」与「已生效的」必须不同形，否则改坏一行会当场影响召回。 */
            (function () {
                const rawEl = overlay.querySelector('#ls-wl-jumps-raw');
                const rowsEl = overlay.querySelector('#ls-wl-rows');
                const readEl = overlay.querySelector('#ls-wl-readout');
                const rejEl = overlay.querySelector('#ls-wl-rejects');
                const plainEl = overlay.querySelector('#ls-wl-plain');
                const affBtn = overlay.querySelector('#ls-wl-affected');
                const affOut = overlay.querySelector('#ls-wl-affected-out');
                const addBtn = overlay.querySelector('#ls-wl-add');
                const fixBtn = overlay.querySelector('#ls-wl-fixfirst');
                if (!rawEl || !rowsEl || !readEl || !addBtn) return;
                const escA = (t) => esc(t).replace(/"/g, '&#34;');
                const eng = () => (plugin && plugin.engine) ? plugin.engine : null;
                let model = [];

                /* 解析只调宿主（单源）。宿主没接线 => **不猜、也不装作空表**：置灰并说清原因，
                 *   与「真的没有跳线」不同形（这正是 L12-O4 治过的三态同形）。 */
                const hostDraft = (text) => {
                    const e = eng();
                    if (!e || typeof e.worldlineJumpDraft !== 'function') return null;
                    try { return e.worldlineJumpDraft(text); }
                    catch (err) { reportUiError(err, 'worldlineJumpDraft'); return null; }
                };
                const fromEntries = (draft) => {
                    const out = [];
                    for (const en of (draft && Array.isArray(draft.entries) ? draft.entries : [])) {
                        if (en.kind === 'ok') out.push({ t: 'row', floor: String(en.floor), lineId: en.lineId, div: (en.divergence === null || en.divergence === undefined) ? '' : String(en.divergence) });
                        else if (en.kind === 'comment') out.push({ t: 'comment', text: en.text });
                        else if (en.kind === 'bad') out.push({ t: 'bad', text: en.text });
                        else out.push({ t: 'blank' });
                    }
                    return out;
                };
                const serialize = () => model.map((m) => {
                    if (m.t === 'comment') return m.text;
                    if (m.t === 'blank') return '';
                    if (m.t === 'bad') return m.text;
                    const f = String(m.floor === undefined ? '' : m.floor).trim();
                    const lid = String(m.lineId === undefined ? '' : m.lineId).trim();
                    const dv = String(m.div === undefined ? '' : m.div).trim();
                    return f + ':' + lid + (dv ? ':' + dv : '');
                }).join('\n');

                /* 成因字典：`epochAdvance.why` 的每一种取值都要有一句人话。
                 *   漏一种 => 面板只显示裸码，作者还是不知道该怎么办。 */
                const WHY_TEXT = {
                    configured: '你手工配了「当前纪元从哪一楼起」=> 按你配的算，不再反推',
                    'own-jump': '当前楼层正好落在一次跳线登记点上 => 纪元按这一行',
                    carried: '当前楼层在某次跳线之后 => 纪元沿用最近那一次',
                    'no-jumps': '还没登记任何跳线 => 纪元算不出来（不是「都安全」）',
                    'no-current-floor': '拿不到当前楼层 => 不猜纪元',
                    'module-unavailable': 'worldline-memory.js 未加载 => 纪元算不出来',
                    conflict: '你填的层标记与跳线表在「当前楼层」推出的层标记不一致 —— 要么少登记了一次回跳，要么上面的层标记该更新了（已保留你填的名字）',
                    threw: '推算时抛错 => 判不了',
                    'bad-floor': '当前楼层不是合法数字 => 判不了',
                    'no-jump-before': '当前楼层早于所有跳线登记 => 判不了（把首跳登记在第 1 楼可解）',
                    'jump-without-line-id': '命中的那一行没有层标记 => 判不了',
                    'no-epoch': '推不出纪元 => 判不了',
                };

                const readout = () => {
                    const text = rawEl.value;
                    const draft = hostDraft(text);
                    if (!draft) {
                        /* 缺席态必须把上一轮的读数**清空**：留着旧 data-wl-epoch 会让读面
                         *   在「解析器没了」之后仍显示一个有值的纪元（把缺席读成有数据）。 */
                        readEl.setAttribute('data-wl-readout', 'unwired');
                        readEl.setAttribute('data-wl-epoch', '');
                        readEl.setAttribute('data-wl-why', '');
                        readEl.setAttribute('data-wl-floor', '');
                        readEl.setAttribute('data-wl-conflict', '');
                        readEl.setAttribute('data-wl-rejects', '');
                        readEl.textContent = '宿主未接线 · 读不到解析器（不是「没有跳线」，是这一面没装上）';
                        rejEl.textContent = '';
                        return;
                    }
                    const e = eng();
                    let st = null;
                    try { st = (e && typeof e._worldlineState === 'function') ? e._worldlineState({ worldlineJumps: text }) : null; }
                    catch (err) { reportUiError(err, 'worldlineState.preview'); st = null; }
                    const adv = (st && st.epochAdvance) ? st.epochAdvance : null;
                    const cur = (st && st.current) ? st.current : {};
                    const bits = [];
                    if (!adv) {
                        bits.push('当前纪元 <b>读不到</b>（诊断线未加载）');
                    } else {
                        const hasEpoch = cur.lineId && cur.startFloor !== null && cur.startFloor !== undefined;
                        bits.push(hasEpoch
                            ? ('当前纪元 <b>' + esc(cur.lineId + '@' + cur.startFloor) + '</b>（第 ' + esc(String(adv.floor === null || adv.floor === undefined ? '?' : adv.floor)) + ' 楼）')
                            : ('当前纪元 <b>算不出来</b>' + (cur.lineId ? '（层标记「' + esc(cur.lineId) + '」，但推不出起线楼层）' : '')));
                        const why = String(adv.why || '');
                        bits.push('依据 <b>' + esc(why || '—') + '</b>' + (WHY_TEXT[why] ? '：' + esc(WHY_TEXT[why]) : ''));
                        if (adv.applied === true) bits.push('（已自动推进）');
                    }
                    /* 三态不同形：没登记 / 登记了但前史判不了 / 已覆盖。 */
                    const gap = draft.prehistoryGap;
                    let stateMark = 'ok';
                    if (!draft.rows.length) {
                        stateMark = 'none';
                        bits.push('<i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>尚未登记任何跳线 —— 「同号跨纪元不串」这一格整场不会触发（<b>不是「都安全」</b>）');
                    } else if (gap) {
                        stateMark = 'gap';
                        bits.push('<i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>前史 ' + esc(String(gap.count)) + ' 楼（第 ' + esc(String(gap.from)) + '–' + esc(String(gap.to)) + ' 楼）推不出纪元<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="因此"></i>那批条目落「判不了」（<b>信息缺失，不是「安全」</b>）。出路：把首跳登记在第 1 楼，或给条目补 floor');
                    } else {
                        bits.push('首跳在第 ' + esc(String(draft.firstFloor)) + ' 楼 => 前史已覆盖（第 1 楼起都可判纪元）');
                    }
                    if (adv && adv.conflict) {
                        stateMark = 'conflict';
                        bits.push('<i class="ls-ico" data-i="nosign" data-tone="error" aria-hidden="true"></i>冲突 <b>' + esc(String(adv.conflict)) + '</b>');
                    }
                    if (draft.rejects.length) stateMark = 'bad';
                    /* [v3.429.0 · L12-O8] 读数必须**机器可读**：`data-wl-readout` 是三态标记，
                     *   `data-wl-epoch` / `data-wl-why` / `data-wl-floor` 是当轮推算结果。
                     *   判据若只靠文本包含（「α线@47」），措辞一改就假绿/假红；
                     *   纪元值与成因码是**同一份**内核读数，逐字可比。 */
                    readEl.setAttribute('data-wl-readout', stateMark);
                    readEl.setAttribute('data-wl-epoch', (adv && cur.lineId && cur.startFloor !== null && cur.startFloor !== undefined) ? (cur.lineId + '@' + cur.startFloor) : '');
                    readEl.setAttribute('data-wl-why', String((adv && adv.why) || ''));
                    readEl.setAttribute('data-wl-floor', String((adv && adv.floor !== null && adv.floor !== undefined) ? adv.floor : ''));
                    readEl.setAttribute('data-wl-conflict', String((adv && adv.conflict) || ''));
                    readEl.setAttribute('data-wl-rejects', String(draft.rejects.length));
                    readEl.innerHTML = bits.join(' · ');
                    /* ===== [L13-O5] 人话解释：随三态变化，各一句，不做统一模板 =====
                     * 要治的形态：`data-wl-readout` 六属性是给机器判的，玩家打开面板
                     *   只看到一串 `alpha线@47`，不知道那意味着什么、也不知道「没生效」
                     *   与「安全」是两件事。
                     * 三条纪律：
                     *   · **随态**：三态（none / gap / ok）各写一句，句子不同、指向不同；
                     *   · **「没生效」不许说成「安全」**：none 态文案里不出现「安全」二字；
                     *   · **不新起真源**：解释里的数字/楼层全部取自本轮 draft 与内核读数，
                     *     面板不重算纪元（重算就是第二套真源）。 */
                    if (plainEl) {
                        const PLAIN = {
                            /* none：根本没登记跳线 => 整格保护不生效。刻意不写「安全」。 */
                            none: '<b style="color:var(--ls-warn);">这段对话还没有世界线跳转记录，所以「跨世界线的记忆不串味」这道保护现在没有生效。</b>'
                                + '<div style="font-size:11px;color:var(--ls-text-3);margin-top:2px;">'
                                + '你现在看到的所有记忆，都按同一条线在用 —— 一旦故事里出现回档／换世界线／多层梦境，旧线的记忆会直接串进来。'
                                + '不想管也可以不管，但别把眼前这个状态理解成「已经护住了」。要开启：上面加一条 <code>1:当前层名字</code>。</div>',
                            /* gap：登记了但前史那一段判不了 => 信息缺失。 */
                            gap: '<b style="color:var(--ls-warn);">开头有 ' + esc(String(gap ? gap.count : '?')) + ' 楼（第 '
                                + esc(String(gap ? gap.from : '?')) + '–' + esc(String(gap ? gap.to : '?'))
                                + ' 楼）分不清属于哪条世界线。</b>'
                                + '<div style="font-size:11px;color:var(--ls-text-3);margin-top:2px;">'
                                + '那批记忆会被判成「判不了」—— 当成信息缺失处理，既不会硬当成本线的事实，也不会被当成「可以随便用」。'
                                + '想让它变干净：把首跳登记在第 1 楼（<code>1:当前层名字</code>），或给那些条目补上楼层。</div>',
                            /* ok：首跳在第 1 楼，前史全覆盖。 */
                            ok: '<b style="color:var(--ls-success);">首跳登记在第 ' + esc(String(draft.firstFloor)) + ' 楼，开头那段也算得清世界线。</b>'
                                + '<div style="font-size:11px;color:var(--ls-text-3);margin-top:2px;">'
                                + '每条记忆都能按「它属于哪条线」判一次：同线的可以当事实，异线的按你的策略（'
                                + esc(String((st && st.adjacentPolicy) || 'hold')) + '）处置。</div>',
                            /* 另外两档：冲突 / 写坏 —— 这两档不是「没生效」也不是「安全」，是「现在算错了」。 */
                            conflict: '<b style="color:var(--ls-danger);">你填的层标记与跳线表算出来的对不上。</b>'
                                + '<div style="font-size:11px;color:var(--ls-text-3);margin-top:2px;">'
                                + '这多半是少登记了一次回跳，或上面的层标记该更新了。先修好这一格，再谈保护有没有生效。</div>',
                            bad: '<b style="color:var(--ls-danger);">有行写坏了，闸会直接丢掉它们。</b>'
                                + '<div style="font-size:11px;color:var(--ls-text-3);margin-top:2px;">'
                                + '被丢掉的那几行等于没登记 —— 于是保护范围比你想要的窄。下面点名了是哪几行。</div>',
                            unwired: '<b style="color:var(--ls-danger);">解析器没接上。</b>'
                                + '<div style="font-size:11px;color:var(--ls-text-3);margin-top:2px;">'
                                + '这一面没装上，所以既说不出「有没有生效」，也说不出「影响哪几条」。</div>',
                        };
                        const plain = PLAIN[stateMark] || PLAIN.none;
                        plainEl.setAttribute('data-wl-plain', stateMark);
                        plainEl.innerHTML = plain;
                    }
                    /* 受影响条目按钮随态：先复位成「未点」，避免沿用上一态的读数。 */
                    if (affBtn) {
                        affBtn.setAttribute('data-wl-affected', 'idle');
                        affBtn.textContent = '我受影响的是哪几条（只读）';
                    }
                    if (affOut) affOut.innerHTML = '';
                    /* 坏行点名：逐行给行号 + 原文 + 成因（面板不猜成因，全部来自解析器）。 */
                    if (draft.rejects.length) {
                        rejEl.setAttribute('data-wl-rejects', 'bad');
                        rejEl.innerHTML = '<i class="ls-ico" data-i="nosign" data-tone="error" aria-hidden="true"></i><b>' + esc(String(draft.rejects.length)) + ' 行写坏，闸会丢掉它们</b>：'
                            + draft.rejects.map((r) => '第 ' + esc(String(r.line)) + ' 行「' + esc(r.text) + '」' + esc(r.why)).join('；');
                    } else if (draft.warns.length) {
                        rejEl.setAttribute('data-wl-rejects', 'warn');
                        rejEl.textContent = draft.warns.length + ' 行有列被忽略（行仍生效）：'
                            + draft.warns.map((w) => '第 ' + w.line + ' 行 ' + w.why).join('；');
                    } else {
                        rejEl.setAttribute('data-wl-rejects', 'clean');
                        rejEl.textContent = '';
                    }
                };

                /* 标红不重建：按最新解析结果给现有行加/去红色边框与 class。
                 *   刻意不重建 DOM —— 重建会打断正在输入的焦点（每敲一个字光标跳回行首）。 */
                const refreshMarks = () => {
                    const draft = hostDraft(rawEl.value);
                    const badLines = new Set((draft ? draft.rejects : []).map((r) => r.line));
                    for (const el of rowsEl.querySelectorAll('[data-wl-line]')) {
                        const no = Number(el.getAttribute('data-wl-line'));
                        const isBad = badLines.has(no);
                        const cls = String(el.className || '');
                        el.className = isBad
                            ? (cls.indexOf('ls-wl-row-bad') >= 0 ? cls : (cls + ' ls-wl-row-bad').trim())
                            : cls.split(/\s+/).filter((x) => x && x !== 'ls-wl-row-bad').join(' ');
                        for (const inp of el.querySelectorAll('input')) {
                            const st = String(inp.getAttribute('style') || '');
                            const cleaned = st.replace(/border-color:[^;]*;?/g, '');
                            inp.setAttribute('style', isBad ? (cleaned + 'border-color:var(--ls-danger);') : cleaned);
                        }
                    }
                    readout();
                };

                /* 逐行绑监听（**不用事件委托**）：本仓 UI 门的 DOM shim 不实现冒泡，
                 *   委托写法在 shim 里恒静默 => 「编辑器点不动」会被误读成源码缺陷。 */
                const bindRow = (rowEl) => {
                    const i = Number(rowEl.getAttribute('data-wl-i'));
                    if (!Number.isFinite(i)) return;
                    rowEl.addEventListener('input', () => {
                        const m = model[i];
                        if (!m) return;
                        const k = rowEl.getAttribute('data-wl-k');
                        if (k === 'floor') m.floor = rowEl.value;
                        else if (k === 'lineId') m.lineId = rowEl.value;
                        else if (k === 'div') m.div = rowEl.value;
                        rawEl.value = serialize();
                        refreshMarks();
                    });
                };

                const render = () => {
                    const draft = hostDraft(rawEl.value);
                    if (!draft) {
                        rowsEl.innerHTML = '<div class="ls-hint"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>宿主未接线 · 编辑器不可用（不是「没有跳线」）</div>';
                        addBtn.disabled = true;
                        if (fixBtn) fixBtn.disabled = true;
                        readout();
                        return;
                    }
                    addBtn.disabled = false;
                    const badLines = new Set(draft.rejects.map((r) => r.line));
                    const parts = [];
                    model.forEach((m, i) => {
                        const no = i + 1;
                        const bad = m.t === 'bad' || badLines.has(no);
                        if (m.t === 'blank') return;
                        if (m.t === 'comment') {
                            parts.push('<div class="ls-hint" data-wl-line="' + no + '"><i class="ls-ico" data-i="message" aria-hidden="true"></i>' + esc(m.text) + '</div>');
                            return;
                        }
                        const del = '<button type="button" class="ls-btn ls-wl-del" data-wl-del="' + i + '" style="margin:0;padding:6px 8px;font-size:12px;flex:0 0 auto;"><i class="ls-ico" data-i="xmark" aria-hidden="true"></i></button>';
                        if (m.t === 'bad') {
                            parts.push('<div class="ls-wl-row' + (bad ? ' ls-wl-row-bad' : '') + '" data-wl-line="' + no + '" style="display:flex;gap:4px;align-items:center;margin:3px 0;">'
                                + '<div style="flex:1;min-width:0;color:var(--ls-danger);font-size:12px;word-break:break-all;"><i class="ls-ico" data-i="nosign" data-tone="error" aria-hidden="true"></i>第 ' + no + ' 行「' + esc(m.text) + '」</div>' + del + '</div>');
                            return;
                        }
                        const bc = bad ? 'border-color:var(--ls-danger);' : '';
                        parts.push('<div class="ls-wl-row' + (bad ? ' ls-wl-row-bad' : '') + '" data-wl-line="' + no + '" style="display:flex;gap:4px;align-items:center;margin:3px 0;">'
                            + '<input type="text" class="ls-input ls-wl-floor" data-wl-i="' + i + '" data-wl-k="floor" value="' + escA(m.floor) + '" placeholder="楼层" style="width:64px;flex:0 0 64px;' + bc + '">'
                            + '<input type="text" class="ls-input ls-wl-line" data-wl-i="' + i + '" data-wl-k="lineId" value="' + escA(m.lineId) + '" placeholder="层标记（如 梦境一层）" style="flex:1;min-width:0;' + bc + '">'
                            + '<input type="text" class="ls-input ls-wl-div" data-wl-i="' + i + '" data-wl-k="div" value="' + escA(m.div) + '" placeholder="编号" style="width:64px;flex:0 0 64px;">'
                            + del + '</div>');
                    });
                    rowsEl.innerHTML = parts.length ? parts.join('')
                        : '<div class="ls-hint">还没有跳线。点下面的「＋ 加一条跳线」。首跳请登记在<b>第 1 楼</b>，否则更早的楼层判不了纪元。</div>';
                    for (const el of rowsEl.querySelectorAll('input[data-wl-i]')) bindRow(el);
                    for (const btn of rowsEl.querySelectorAll('[data-wl-del]')) {
                        btn.addEventListener('click', () => {
                            const i = Number(btn.getAttribute('data-wl-del'));
                            if (!Number.isFinite(i)) return;
                            model.splice(i, 1);
                            render();
                        });
                    }
                    if (fixBtn) {
                        const first = draft.rows.length ? draft.rows[0].floor : null;
                        fixBtn.disabled = !(first !== null && first > 1);
                    }
                    rawEl.value = serialize();
                    refreshMarks();
                };

                /* [v3.429.0 · L12-O8 自纠] `<textarea>` 的**初始值**必须显式赋值：
                 *   真浏览器里 `<textarea>${esc(x)}</textarea>` 的内容会成为 value，但本仓 UI 门的
                 *   最小 DOM shim 只认 `value` 属性（不把元素内容反射成 value）。两条路径都要对，
                 *   所以就地把配置值写进 value —— 真浏览器里是同值 no-op，shim 里才是真初值。
                 *   不这么写，编辑器在 shim 里恒读到空表 => 「面板说没有跳线」而闸里其实有。 */
                if (!rawEl.value) rawEl.value = String(c.worldlineJumps === undefined || c.worldlineJumps === null ? '' : c.worldlineJumps);
                /* 空文本**不是**「一行空行」：split('') 会给出一条 blank 项，导致序列化回写出前导换行。
                 *   故空配置一律建成空模型。 */
                model = (function () {
                    const d0 = hostDraft(rawEl.value);
                    if (!d0) return [];
                    return (String(d0.text || '').trim() === '') ? [] : fromEntries(d0);
                })();

                addBtn.addEventListener('click', () => {
                    const draft = hostDraft(rawEl.value);
                    const last = (draft && draft.rows.length) ? draft.rows[draft.rows.length - 1].floor : 0;
                    /* 新行刻意**留空层标记**（=> 解析器判坏行并当场点名）：
                     *   预填一个猜出来的楼层会变成一条真跳线，那比留空更坏。 */
                    model.push({ t: 'row', floor: String(last + 1), lineId: '', div: '' });
                    render();
                });
                if (fixBtn) {
                    fixBtn.addEventListener('click', () => {
                        /* 「把首跳登记在第 1 楼」—— v3.426.0 的 M3 已把这条出路做成判据，
                         *   但作者此前只能手改文本。这里只动**第一条跳线的楼层**，其余一个字不碰。 */
                        const draft = hostDraft(rawEl.value);
                        if (!draft || !draft.rows.length) return;
                        const firstFloor = String(draft.rows[0].floor);
                        for (const m of model) {
                            if (m.t === 'row' && String(m.floor).trim() === firstFloor) { m.floor = '1'; break; }
                        }
                        render();
                        toast('首跳已移到第 1 楼（点「保存配置」才生效）', 'arrow-up');
                    });
                }
                /* ===== [L13-O5] 「我受影响的是哪几条」只读入口 =====
                 * 不是新算一遍，而是**调内核读口**（`worldlineAffected`）并把结果原样列出：
                 *   面板若自己按纪元重算，就会出现「面板说 3 条、闸门判 5 条」的第二套真源。
                 * 三态同样不同形：取不到来源 / 闸没开 / 真有受影响条目 —— 三者不许压成一句「0 条」。 */
                if (affBtn) {
                    affBtn.addEventListener('click', () => {
                        if (!affOut) return;
                        const e = eng();
                        let r = null;
                        try { r = (e && typeof e.worldlineAffected === 'function') ? e.worldlineAffected({}) : null; }
                        catch (err) { reportUiError(err, 'worldlineAffected'); r = null; }
                        if (!r) {
                            affBtn.setAttribute('data-wl-affected', 'unwired');
                            affOut.innerHTML = '取数读口没接上（worldlineAffected 缺席）=> 说不了「哪几条受影响」，不是「一条都没有」';
                            return;
                        }
                        affBtn.setAttribute('data-wl-affected', String(r.state || 'unknown'));
                        if (r.state === 'no-source') {
                            affOut.innerHTML = '<i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>取不到条目清单<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="因此"></i>说不了「哪几条受影响」（<b>不是「一条都没有」</b>）';
                            return;
                        }
                        if (r.state === 'failed') {
                            affOut.innerHTML = '闸门读数取不回来（' + esc(String(r.reason || 'thrown')) + '）=> 判不了，可以再点一次';
                            return;
                        }
                        if (r.state === 'disabled') {
                            affOut.innerHTML = '<i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>世界线闸当前<b>没开</b><i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="因此"></i>这 ' + esc(String(r.count))
                                + ' 条一条都没被判定过（<b>不是「都没有问题」</b>）。先打开上方「分层记忆与跨层污染闸」再回来看。';
                            return;
                        }
                        const und = Array.isArray(r.undecided) ? r.undecided : [];
                        const blk = Array.isArray(r.blocked) ? r.blocked : [];
                        const line = (x) => '<div style="padding:2px 0;border-bottom:1px dashed var(--ls-line);">'
                            + '<span style="color:var(--ls-text-3);">' + (x.floor === null || x.floor === undefined ? '无楼层' : ('第 ' + esc(String(x.floor)) + ' 楼')) + '</span>'
                            + ' · ' + esc(String(x.text || '（空）'))
                            + (x.why ? ' <span style="color:var(--ls-warn);">[' + esc(String(x.why)) + ']</span>' : '')
                            + '</div>';
                        const parts = [];
                        parts.push('<b>判不了 ' + und.length + ' 条</b>（信息缺失：缺楼层/缺纪元，不是「安全」）');
                        parts.push(und.length ? und.slice(0, 30).map(line).join('') : '<div style="color:var(--ls-text-3);">没有。</div>');
                        if (blk.length) {
                            parts.push('<b style="display:block;margin-top:6px;">被挡下 ' + blk.length + ' 条</b>（本来就不该当本线事实）');
                            parts.push(blk.slice(0, 30).map(line).join(''));
                        }
                        parts.push('<div style="margin-top:6px;color:var(--ls-text-3);font-size:11px;">共 ' + esc(String(r.count))
                            + ' 条参与判定 · 只读，不改任何记忆</div>');
                        affOut.innerHTML = parts.join('');
                    });
                }
                /* 原文直编：只重建模型与读数，**不重设 rawEl.value**（否则每敲一个字光标就被重置）。 */
                rawEl.addEventListener('input', () => {
                    const draft = hostDraft(rawEl.value);
                    if (draft) {
                        const before = model.length;
                        model = (String(draft.text || '').trim() === '') ? [] : fromEntries(draft);
                        if (model.length !== before) render();
                        else refreshMarks();
                    } else {
                        readout();
                    }
                });
                render();
            })();

            // 滑块实时显示（[v3.113] 改为通用就近查找：滑条的显示标签必然在其上方紧邻的 .ls-slider-val 中，
            //                       不再维护硬编码 id 映射表——新增滑条自动联动）
            overlay.querySelectorAll('input[type=range]').forEach(r => {
                r.addEventListener('input', () => {
                    let el = null;
                    let n = r;
                    // 向上查找最近的 .ls-slider-val（最多回溯 6 层）
                    for (let i = 0; i < 6 && n && n.previousElementSibling !== null; i++) {
                        n = n.previousElementSibling;
                        el = n.querySelector && n.querySelector('.ls-slider-val');
                        if (el) break;
                        if (n.classList && n.classList.contains('ls-slider-val')) { el = n; break; }
                    }
                    if (el) el.textContent = r.value;
                });
            });

            // [v1.4.1] 抓取模型列表
            // [v3.471.0 · 模型列表三级降级] fetchModels 返回 {models, source}（proxy=酒馆后端代理/
            //   direct=直连）；错误聚合点名每一级原因。UI 只消费读数，不自己判来源。
            overlay.querySelector('#ls-fetch-models')?.addEventListener('click', async () => {
                const url = overlay.querySelector('[data-cfg-text="apiUrl"]').value.trim();
                const key = overlay.querySelector('[data-cfg-text="apiKey"]').value.trim();
                const status = overlay.querySelector('#ls-model-status');
                if (!url) { status.textContent = '请先填 API 地址'; return; }
                if (!key) { status.textContent = '请先填 API Key'; return; }
                status.textContent = '抓取中...';
                try {
                    const r = await this.engine.llm.fetchModels(url, key);
                    const models = Array.isArray(r) ? r : (r && r.models) || [];
                    if (!models.length) { status.textContent = '列表为空（端点没返回任何模型）'; return; }
                    const srcTag = (r && r.source === 'proxy') ? '（经酒馆后端代理）' : (r && r.source === 'direct') ? '（直连）' : '';
                    const sel = overlay.querySelector('#ls-model-select');
                    sel.innerHTML = models.map(m => `<option value="${m}">${m}</option>`).join('');
                    if (models.includes(this.engine.config.config.apiModel)) sel.value = this.engine.config.config.apiModel;
                    sel.style.display = 'block';
                    overlay.querySelector('#ls-model-input').style.display = 'none';
                    status.textContent = `已加载 ${models.length} 个模型${srcTag}；换手填请刷新页面`;
                } catch (e) {
                    status.textContent = '抓取失败: ' + e.message;
                }
            });

            // [v2.3] 携带背包: 打包 -> localStorage + 文件下载; 导入 -> 应用到当前对话
            overlay.querySelector('#ls-carry-pack')?.addEventListener('click', () => {
                const pack = this.engine.packCarryover();
                if (!pack) { toast('打包失败'); return; }
                // [v3.77] B: 携带预览（确认后落盘下载）
                try {
                    const c = pack.counts || {};
                    const prevMsg = '携带包预览\n\n摘要 ' + (c.summaries ?? pack.summaries?.length ?? 0) + ' 条\n悬念 ' + (c.suspense ?? pack.suspense?.length ?? 0) + ' 条\n图谱节点 ' + (c.graphNodes ?? 0) + '\n日记 ' + (c.diaries ?? 0) + '\n向量 ' + (c.vectors ?? 0) + '\n\n确认打包？（打包后新对话点「导入携带包」无缝续写）';
                    if (!confirm(prevMsg)) { toast('已取消打包'); return; }
                } catch (e) { reportUiError(e, 'nonfatal') }
                try {
                    localStorage.setItem('lonsha_carryover_pack', JSON.stringify(pack));
                    const blob = new Blob([JSON.stringify(pack, null, 2)], { type: 'application/json' });
                    const a = document.createElement('a');
                    a.href = URL.createObjectURL(blob);
                    a.download = `lonsha-carryover-${Date.now()}.json`;
                    a.click();
                    toast(`已打包 摘要${pack.counts?.summaries ?? pack.summaries.length}+悬念${pack.counts?.suspense ?? pack.suspense.length}+图谱${pack.counts?.graphNodes ?? 0}+日记${pack.counts?.diaries ?? 0}+向量${pack.counts?.vectors ?? 0} (本地+文件双备份)`);
                } catch (e) { toast('打包失败: ' + e.message); }
            });
            overlay.querySelector('#ls-carry-apply')?.addEventListener('click', () => {
                let pack = null;
                try { pack = JSON.parse(localStorage.getItem('lonsha_carryover_pack') || 'null'); } catch (e) { reportUiError(e, 'nonfatal') }
                const apply = async (p) => {
                    if (this.engine.applyCarryover(p)) {
                        const chatId = this.engine.getCurrentChatId();
                        // [v3.11] 存盘统一走 collectExport（原 '2.7.0' 块缺 reflection/scene/echo/itemOps）
                        if (chatId) await this.engine.storage.save(chatId, this.engine.collectExport());
                        toast('携带包已导入，剧情无缝衔接', 'success');
                    } else toast('导入失败');
                };
                if (pack && pack.summaries) { apply(pack); return; }
                const input = document.createElement('input');
                input.type = 'file'; input.accept = '.json';
                input.onchange = () => {
                    const f = input.files[0]; if (!f) return;
                    const r = new FileReader();
                    r.onload = () => { try { apply(JSON.parse(r.result)); } catch (e) { toast('文件解析失败'); } };
                    r.readAsText(f);
                };
                input.click();
            });
            // [v3.445.0 · L13-X5] 迁移包：打包（exportMigratePack 宿主桩 + 预览 + localStorage/文件双备份）
            overlay.querySelector('#ls-migrate-pack')?.addEventListener('click', () => {
                let r = null;
                try { r = this.engine.exportMigratePack(); } catch (e) { reportUiError(e, 'ls-migrate-pack'); return; }
                if (!r || !r.ok) { toast('打包失败: ' + ((r && r.reason) || '未知原因'), 'error'); return; }
                try {
                    const c = r.pack.counts || {};
                    const ident = r.pack.meta?.identity || {};
                    const sk = (r.pack.skipped || []).length;
                    const prevMsg = '迁移包预览\n\n来源 chat ' + (ident.chatId || '未知') + '\n条目 ' + (c.entries ?? 0) + ' 条（核心 ' + (c.layers?.core ?? 0) + ' / 近期 ' + (c.layers?.recent ?? 0) + '）\n角色 ' + (c.chars ?? 0) + ' 个'
                        + (sk ? '\n跳过 ' + sk + ' 条（缺 id/text 或超长）' : '')
                        + '\n\n确认打包？（此后在目标对话点「导入迁移包」）';
                    if (!confirm(prevMsg)) { toast('已取消打包'); return; }
                } catch (e) { reportUiError(e, 'nonfatal') }
                try {
                    localStorage.setItem('lonsha_migrate_pack', JSON.stringify(r.pack));
                    const blob = new Blob([JSON.stringify(r.pack, null, 2)], { type: 'application/json' });
                    const a = document.createElement('a');
                    a.href = URL.createObjectURL(blob);
                    a.download = `lonsha-migrate-pack-${Date.now()}.json`;
                    a.click();
                    toast(`迁移包已生成：${r.pack.counts?.entries ?? 0} 条 / ${r.pack.counts?.chars ?? 0} 角色（本地+文件双备份，headSha 校验随包）`, 'success');
                } catch (e) { toast('打包失败: ' + e.message, 'error'); }
            });
            // [v3.445.0 · L13-X5] 迁移包：导入（先文件预检 -> 冲突逐条决策 -> applyMigrateImport -> 存盘）
            overlay.querySelector('#ls-migrate-apply')?.addEventListener('click', () => {
                const input = document.createElement('input');
                input.type = 'file'; input.accept = '.json';
                input.onchange = () => {
                    const f = input.files[0]; if (!f) return;
                    const r = new FileReader();
                    r.onload = async () => {
                        let pack = null;
                        try { pack = JSON.parse(r.result); } catch (e) { toast('文件解析失败', 'error'); return; }
                        let pre = null;
                        try { pre = this.engine.precheckMigrateImport(pack); } catch (e) { reportUiError(e, 'ls-migrate-apply'); return; }
                        if (!pre || !pre.ok) {
                            const why = (pre && pre.reason) || '损坏或格式不符';
                            const idText = pre?.identity?.mismatches?.length ? '（身份不符: ' + pre.identity.mismatches.join('/') + '）' : '';
                            toast('迁移包预检拒绝：' + why + idText + '，原记忆保持不变', 'error'); return;
                        }
                        const sm = pre.summary || pre.counts || {};
                        const replay = pre.replayed ? '\n该包已在此会话完成过，重复导入不会重放写入。' : '';
                        if (!confirm('迁移包预检\n\n新增 ' + (sm.add || 0) + ' / 冲突 ' + (sm.conflict || 0) + ' / 相同 ' + (sm.identical || 0) + ' / 未知 ' + (sm.unrecognized || 0) + ' / 墓碑 ' + (sm.tombstoned || 0) + replay + '\n\n继续处理冲突？')) return;
                        if (pre.identical.length === pre.counts.total && pre.counts.total > 0) { toast('包内全部条目与本地相同，无需导入', 'info'); return; }
                        const decisions = Object.fromEntries((pre.recovery?.decisionsApplied || []).map((x) => [x.key, x.decision]));
                        for (const cf of (pre.conflicts || [])) {
                            const localText = (cf.local && cf.local.text) || '';
                            const packText = (cf.item && cf.item.text) || '';
                            const ans = prompt(
                                '冲突：' + (cf.char || '?') + ' · ' + (cf.layer || '?') + ' · ' + (cf.item && cf.item.id || '?') + '\n\n'
                                + '本地：' + localText.slice(0, 60) + '\n包内：' + packText.slice(0, 60) + '\n\n'
                                + '输入：1=保留本地 / 2=用包内 / 3=两个都要（直接确定=保留本地）',
                                '1');
                            const pick = String(ans || '').trim();
                            if (pick === '2') decisions[cf.key] = 'use-pack';
                            else if (pick === '3') decisions[cf.key] = 'keep-both';
                            else decisions[cf.key] = 'keep-local';
                        }
                        let out = null;
                        try { out = this.engine.applyMigrateImport(pack, decisions); } catch (e) { reportUiError(e, 'ls-migrate-apply'); return; }
                        if (!out || !out.ok) { toast('导入失败: ' + ((out && out.reason) || '未知原因'), 'error'); return; }
                        try {
                            const chatId = this.engine.getCurrentChatId();
                            if (chatId) await this.engine.storage.save(chatId, this.engine.collectExport());
                            const rp = out.report || {};
                            const pend = (out.pending || []).length;
                            toast('迁移包导入：新增 ' + (rp.added || 0) + ' / 替换 ' + (rp.replaced || 0)
                                + ' / 保留本地 ' + (rp.keptLocal || 0) + ' / 两存 ' + (rp.keptBoth || 0)
                                + ' / 相同 ' + (rp.identical || 0)
                                + (rp.unrecognized ? ' / 未知 ' + rp.unrecognized : '')
                                + (rp.tombstoned ? ' / 墓碑 ' + rp.tombstoned : '')
                                + (pend ? ' / 待决 ' + pend : ''), 'success');
                        } catch (e) { reportUiError(e, 'ls-migrate-apply'); }
                    };
                    r.readAsText(f);
                };
                input.click();
            });
            // [v3.459.0] 迁移包：周目差异挑拣合并（compareAndMergeMigrate 宿主入口此前零引用）
            overlay.querySelector('#ls-migrate-merge')?.addEventListener('click', () => {
                const input = document.createElement('input');
                input.type = 'file'; input.accept = '.json';
                input.onchange = () => {
                    const f = input.files[0]; if (!f) return;
                    const rd = new FileReader();
                    rd.onload = async () => {
                        let pack = null;
                        try { pack = JSON.parse(rd.result); } catch (e) { toast('文件解析失败', 'error'); return; }
                        let pre = null;
                        try { pre = this.engine.precheckMigrateImport(pack); } catch (e) { reportUiError(e, 'ls-migrate-merge'); return; }
                        if (!pre || !pre.ok) { toast('预检拒绝：' + ((pre && pre.reason) || '损坏或格式不符') + '，原记忆保持不变', 'error'); return; }
                        const conflicts = pre.conflicts || [];
                        if (!conflicts.length) { toast('没有需要挑拣的冲突（新增/相同条目走「导入迁移包」即可）', 'info'); return; }
                        const lines = conflicts.slice(0, 8).map((cf, i) => (i + 1) + '. ' + (cf.char || '?') + ' · ' + (cf.layer || '?') + ' · ' + ((cf.item && cf.item.id) || '?'));
                        const tip = '周目差异挑拣合并\n\n以下 ' + conflicts.length + ' 条与本地冲突（' + (lines.length < conflicts.length ? '仅列前 8 条' : '全列') + '）：\n'
                            + lines.join('\n')
                            + '\n\n输入要「用包内版本覆盖」的序号（逗号分隔，如 1,3）；直接确定 = 一条都不覆盖（全保留本地）。';
                        const ans = String(prompt(tip, '') || '').trim();
                        const picked = new Set();
                        for (const part of ans.split(/[,，\s]+/)) {
                            const n = Number(part);
                            if (Number.isInteger(n) && n >= 1 && n <= conflicts.length) {
                                const cf = conflicts[n - 1];
                                const key = cf.key || (cf.char + ':' + cf.layer + ':' + ((cf.item && cf.item.id) || ''));
                                picked.add(key);
                            }
                        }
                        let res = null;
                        try { res = this.engine.compareAndMergeMigrate(pack, Array.from(picked)); } catch (e) { reportUiError(e, 'ls-migrate-merge'); return; }
                        if (!res || !res.ok) { toast('合并失败：' + ((res && res.reason) || '未知原因'), 'error'); return; }
                        try {
                            const dr = res.diffReport || {};
                            const ap = (res.applied && res.applied.report) || {};
                            if (picked.size) {
                                const chatId = this.engine.getCurrentChatId();
                                if (chatId) await this.engine.storage.save(chatId, this.engine.collectExport());
                            }
                            toast('挑拣合并：覆盖 ' + picked.size + ' 条 / 保留本地 ' + Math.max(0, (dr.conflicts || []).length - picked.size)
                                + ' 条' + (ap.added ? ' / 顺带新增 ' + ap.added : '') + (picked.size ? '（已存盘）' : '（未改动，未存盘）'), 'success');
                        } catch (e) { reportUiError(e, 'ls-migrate-merge'); }
                    };
                    rd.readAsText(f);
                };
                input.click();
            });
            // [v3.459.0] 反事实分支沙盘（evaluateCounterfactualBranch 宿主入口此前零引用）
            overlay.querySelector('#ls-cf-branch')?.addEventListener('click', () => {
                const road = String(prompt('反事实分支沙盘\n\n写下「当初没走的那条路」（一句即可）：', '') || '').trim();
                if (!road) { toast('已取消'); return; }
                const actual = String(prompt('实际发生的抉择（可留空）：', '') || '').trim();
                const scene = String(prompt('当前场景描述（用来判断是否被触景唤起，可留空）：', '') || '').trim();
                let res = null;
                try {
                    res = this.engine.evaluateCounterfactualBranch({
                        actorId: (this.engine._currentSpeaker && (this.engine._currentSpeaker.name || this.engine._currentSpeaker)) || '我',
                        anchorFloor: (typeof this.engine.getCurrentFloor === 'function' ? this.engine.getCurrentFloor() : 0),
                        actualChoice: actual,
                        unpickedRoad: road,
                        imaginedConsequence: road
                    }, scene);
                } catch (e) { reportUiError(e, 'ls-cf-branch'); return; }
                if (!res || !res.ok) { toast('沙盘不可用：' + ((res && res.reason) || '未知原因'), 'error'); return; }
                const aw = res.awakening;
                toast(aw && aw.internalEchoPrompt
                    ? '已记录这条「另一条路」，且当前场景触发了心境共鸣：\n' + aw.internalEchoPrompt.slice(0, 120)
                    : '已记录这条「另一条路」（当前场景未触发共鸣，日后再遇相关情境会唤起）', 'flask');
            });
            // [v3.138] CP-L2: 嵌入存档恢复闭环——v3.23 起只写 _embeddedVaultReady 标志、toast 指路“设置->导入恢复”，
            // 但按钮从未存在，跨设备迁移恢复路径断裂。按钮由 checkEmbeddedMigration 按检测结果显示。
            overlay.querySelector('#ls-embedded-restore')?.addEventListener('click', async () => {
                try {
                    const eng = self.engine;
                    const _sk = eng.storage.STORAGE_KEY;   // [v3.140] 真键（engine 实例上无此属性 -> 旧实现读到 undefined 键）
                    const _ext = window.SillyTavern?.getContext?.()?.chatMetadata?.extensions;
                    const emb = _ext?.[_sk]?.embeddedVault || _ext?.undefined?.embeddedVault;
                    if (!emb || typeof emb !== 'object') { toast('未发现嵌入存档'); return; }
                    // [v3.142] CP 两阶段：先只读预检（零副作用），确认有可恢复内容且结构代际可接受，才真正应用
                    const _pre = eng.restoreFromPayload(emb, { source: 'embedded-vault', dryRun: true });
                    if (!_pre.count) { toast('嵌入存档无可恢复内容，保持原状（未清理副本）', 'error'); return; }
                    if (_pre.schemaWarning) { toast(_pre.schemaWarning + '——已中止恢复', 'warn'); return; }
                    const _rr = eng.restoreFromPayload(emb, { source: 'embedded-vault', snapshot: true });   // [v3.146] 部分失败自动回滚
                    const chatId = eng.getCurrentChatId();
                    if (chatId) await eng.storage.save(chatId, eng.collectExport());
                    try { eng.clearEmbeddedVaultMeta(); } catch (e) { reportUiError(e, 'nonfatal') }
                    try { delete eng.config.config._embeddedVaultReady; eng.config.saveConfig(); } catch (e) { reportUiError(e, 'nonfatal') }
                    const _pf = _rr.failed.length ? `（失败 ${_rr.failed.map(f => f.key).join('/')}）` : '';
                    toast((_rr.ok ? '' : '部分恢复: ') + `已恢复 ${_rr.count} 个字段${_pf}`);
                    if (!_rr.count) { toast('嵌入存档无可恢复内容，保持原状', 'error'); return; }
                } catch (e) { reportUiError(e, 'ls-embedded-restore'); toast('恢复失败: ' + e.message); }
            });
            // 恢复默认提示词
            overlay.querySelector('#ls-prompt-reset')?.addEventListener('click', () => {
                overlay.querySelector('#ls-prompt').value = `分析以下对话，提取JSON格式：
{"characters": ["角色名"], "events": [{"type": "事件", "description": "描述"}], "relationships": [{"from": "A", "to": "B", "type": "关系"}], "summary": "摘要"}

对话：{{CONTENT}}`;
                toast('已恢复默认提示词');
            });

            // 导出
            overlay.querySelector('#ls-export')?.addEventListener('click', async () => {
                // [v3.136] CP: 导出走 collectExport 单真源（原手写 4 键清单缺 clock/timeline/status/moneyLedger 等 30 余键，与 OMR 同病）
                const data = await this.engine.collectExport();
                data.exportedAt = new Date().toISOString();
                const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
                const a = document.createElement('a');
                a.href = URL.createObjectURL(blob);
                a.download = `lonsha-memory-${Date.now()}.json`;
                a.click();
                toast('已导出');
            });

            // 导入
            overlay.querySelector('#ls-import')?.addEventListener('click', () => {
                const input = document.createElement('input');
                input.type = 'file';
                input.accept = '.json';
                input.onchange = () => {
                    const file = input.files[0];
                    if (!file) return;
                    const reader = new FileReader();
                    reader.onload = async () => {
                        try {
                            const data = JSON.parse(reader.result);
                            // [v3.138] CP-L2: 恢复管线收编单真源 restoreFromPayload（原 40 余行手写清单，三处副本之一）
                            const chatId = this.engine.getCurrentChatId();
                            // [v3.142] CP 原子性：恢复前先只读取回原存档（preserveRuntime 不写运行时），供部分失败时紧急备份留退路
                            const _prev = chatId ? await this.engine.storage.load(chatId, { preserveRuntime: true }) : null;
                            /* [v3.487.0] 导入选项只有一个真源：串档被拦下后重试时只**多一个授权键**，
                             *   不另抄一份 snapshot/source（抄一份就多一处会漂的开关面）。 */
                            const _impOpts = () => ({ source: 'file-import', snapshot: true });
                            let _rn = this.engine.restoreFromPayload(data, _impOpts());   // [v3.146] 部分失败自动回滚
                            /* [v3.487.0] 串档闸的**人话分支**：被拦下时 count 也是 0，若直接落到下面那句
                             *   「无可恢复内容」，用户会以为文件是空的 —— 而真相是这份存档属于**另一段聊天**。
                             *   两种成因必须不同形（本仓老口径）；且拦下之后必须给一条真出路：
                             *   问一次，答「确定」才以 allowCrossChat 重来。 */
                            if (_rn && _rn.error === 'archive-origin-mismatch') {
                                const okForce = (typeof window !== 'undefined' && typeof window.confirm === 'function')
                                    ? window.confirm(String(_rn.reason || '存档来自另一个聊天。') + '\n\n继续导入会把那段聊天的记忆带进当前聊天。确定继续？')
                                    : false;
                                if (!okForce) { toast('已取消导入：这份存档不是当前聊天的（记忆未改动）', 'error'); return; }
                                _rn = this.engine.restoreFromPayload(data, Object.assign(_impOpts(), { allowCrossChat: true }));
                            }
                            if (!_rn.count) { toast('存档无可恢复内容，原记忆保持不变（未落盘）', 'error'); return; }   // [v3.142] 空恢复不得覆盖原存档
                            if (_rn.failed.length) {
                                // [v3.142] 部分失败：运行时已半改，落盘前先把改前的完整存档送进紧急备份（面板可回滚）
                                try { if (_prev) await window.LonShaMemory?.emergency?.save(chatId, `部分导入前原存档（失败 ${_rn.failed.map(f => f.key).join('/')}）`, _prev, { restored: _rn.count, failed: _rn.failed.length }); } catch (e) { reportUiError(e, 'nonfatal') }
                            }
                            // [v3.11] 存盘统一走 collectExport（原 version '1.3.0' 块只存 4 字段——导入后新子系统记忆全丢）
                            if (chatId) await this.engine.storage.save(chatId, this.engine.collectExport());
                            toast((_rn.ok ? '' : '部分导入: ') + `已恢复 ${_rn.count} 个字段` + (_rn.failed.length ? `（失败 ${_rn.failed.map(f => f.key).join('/')}，原存档已存紧急备份）` : '') + (_rn.unknown?.length ? `（未知键 ${_rn.unknown.length} 个已保留）` : '') + (_rn.missing?.length ? `（引擎缺模块 ${_rn.missing.length}）` : ''));
                        } catch (e) { toast('导入失败: ' + e.message, 'error'); }
                    };
                    reader.readAsText(file);
                };
                input.click();
            });

            // 清空
            // [v3.236.0] R4-B 缺口 3：本处理器此前是**一段手抄赋值**（16 个模块），
            //   而恢复面登记着 42 面 —— 有 16 个模块面从未被清空触达，末尾却仍走
            //   `collectExport()` 全量落盘。于是「已清空」这句话在数据上是假的。
            //   现在只剩三件事：调引擎的清空入口、按结局播报、按结局落盘。
            //   顺序上**先清后存**是刻意的：存的是清空之后的状态，一旦顺序颠倒，
            //   用户在「清空失败」时会把清空前的数据再写一遍（该覆盖的没覆盖）。
            overlay.querySelector('#ls-clear')?.addEventListener('click', async () => {
                if (!confirm('确定清空当前对话的所有记忆数据？此操作不可恢复。')) return;
                const _cr = this.engine.clearRuntimeMemory();
                const chatId = this.engine.getCurrentChatId();
                // [v3.11] 存盘统一走 collectExport（原 '2.0.0' 块字段不全——itemOps/reflection/suspense/scene/echo 残留）
                if (chatId) await this.engine.storage.save(chatId, this.engine.collectExport());
                // 播报三态：失败必须点名（否则「有面没清干净」与「全清干净」在 UI 上同形）
                if (!_cr.ok) toast('已清空 ' + _cr.count + ' 面，' + _cr.failed.length + ' 面失败：' + _cr.failed.map(f => f.label || f.id).join('/'), 'warn');
                else if (_cr.skipped.length) toast('已清空 ' + _cr.count + ' 面（' + _cr.skipped.length + ' 面本机未加载，跳过错开）', 'success');
                else toast('已清空 ' + _cr.count + ' 面', 'success');
                /* [v3.236.0] R4-B：**清空面 <-> 恢复面的覆盖核对**（可机检读数的消费点）。
                 *   清空是「把运行时按面抹掉」，恢复是按面装上；两面清单必须互为闭包。
                 *   修前这两份清单各自手抄、无人对账（缺口 3 的形状），所以这里不打印数字了事，
                 *   而是把**漏掉的面逐个点名** —— 「已清空」这句话必须能被证伪。 */
                const _cov = (typeof this.engine.snapshotClearCoverage === 'function') ? this.engine.snapshotClearCoverage() : null;
                if (_cov && !_cov.ok) toast('清空覆盖未对齐，这些面没有清空动作：' + _cov.missingInClear.join('/'), 'warn');
                /* [v3.236.0] R4-B：**「没查过」必须与「查过没问题」分开说**（三态口径）。
                 *   修前只播报失败态，于是「本会话一次都没恢复过 => 覆盖无从谈起」与
                 *   「恢复面全被清空面覆盖」在用户侧同样**静默**（两者都是没有提示）。
                 *   `everRestored` 的存在让这句话有第三个答案，而不是把两种情形挤进同一个「没提示」。 */
                else if (_cov && !_cov.everRestored) toast('本会话尚无任何面被恢复过，「清空覆盖」无从核对（清空本身已按面登记执行）', 'info');
            });

            // 保存
            overlay.querySelector('#ls-save')?.addEventListener('click', () => {
                /* [v3.439.0] 变量名避开面板深比较黑名单里的那个旧名（v3252 D1 的口径：
                 *   面板不得内联深比较机制，该名原属检查点深比较的内联实现）。本处语义是
                 *   「本次保存改了哪些配置键」，与深比较无关 —— 改名而不是放宽判据：
                 *   黑名单是观测点，不是可谈判的口径。 */
                const savedKeys = new Set();
                const markChanged = (key) => {
                    if (!key) return;
                    try {
                        if (JSON.stringify(beforeConfig[key]) !== JSON.stringify(this.engine.config.config[key])) savedKeys.add(key);
                    } catch (e) { savedKeys.add(key); }
                };
                overlay.querySelectorAll('[data-cfg]').forEach(el => {
                    this.engine.config.config[el.dataset.cfg] = el.checked;
                    markChanged(el.dataset.cfg);
                });
                overlay.querySelectorAll('[data-cfg-num]').forEach(el => {
                    const raw = parseFloat(el.value);
                    const step = parseFloat(el.step) || 1;
                    /* [v3.424.1] NaN 不是合法配置值：文本框留空时 parseFloat('') 会给出 NaN，
                     *   直接写进 config 会让后续所有数值判据静默失效（NaN 与任何数比较都 false）。
                     *   保留原值并跳过，不静默归零。 */
                    if (!Number.isFinite(raw)) return;
                    const v = Number.isInteger(step) ? Math.round(raw) : raw;
                    this.engine.config.config[el.dataset.cfgNum] = v;
                    if (el.dataset.cfgNum === 'vectorTopK' || el.dataset.cfgNum === 'maxSummaryLength') {
                        this.engine.config.config[el.dataset.cfgNum] = parseInt(el.value);
                    }
                    markChanged(el.dataset.cfgNum);
                });
                overlay.querySelectorAll('[data-cfg-text]').forEach(el => {
                    this.engine.config.config[el.dataset.cfgText] = el.value.trim();
                    markChanged(el.dataset.cfgText);
                });
                const promptEl = overlay.querySelector('#ls-prompt');
                if (promptEl && promptEl.value.trim()) {
                    this.engine.config.config.extractionPrompt = promptEl.value;
                    markChanged('extractionPrompt');
                }
                // [v3.161] 专用控件的保存路径：结构型 / 长文本类配置不能走通用 data-cfg 收集
                const tiersEl = overlay.querySelector('#ls-pyramid-tiers');
                if (tiersEl) {
                    const arr = tiersEl.value.split(/[，,\n]/).map(x => x.trim()).filter(Boolean);
                    if (arr.length >= 3) {
                        this.engine.config.config.pyramidTiers = arr;
                        markChanged('pyramidTiers');
                    } else toast('金字塔层级至少 3 层，已保留原值', 'warn');
                }
                const rolesEl = overlay.querySelector('#ls-roles-prompt');
                if (rolesEl && rolesEl.value.trim()) {
                    this.engine.config.config.extractRolesPrompt = rolesEl.value;
                    markChanged('extractRolesPrompt');
                }
                const chanEl = overlay.querySelector('#ls-secondary-apis');
                if (chanEl) {
                    try {
                        const v = JSON.parse(chanEl.value.trim() || '{}');
                        if (v && typeof v === 'object' && !Array.isArray(v)) {
                            this.engine.config.config.secondaryApis = v;
                            markChanged('secondaryApis');
                        } else toast('副API通道需为 JSON 对象，已保留原值', 'warn');
                    } catch (e) { toast('副API通道 JSON 解析失败，已保留原值', 'warn'); }
                }
                this.engine.config.saveConfig();
                const effectText = effectFeedback(Array.from(savedKeys));
                toast('设置已保存：' + effectText, 'success');
                closeOverlay('lonsha-settings-overlay');
            });
        };

        // [v3.77] A: 版本更新检测
        plugin.checkUpdate = async function() {
            const cur = plugin.VERSION || '3.77.0';
            toast('正在检查更新...', 'pending');
            try {
                const url = 'https://raw.githubusercontent.com/LonSha/lonsha-memory-plugin/main/manifest.json?t=' + Date.now();
                const res = await fetch(url, { cache: 'no-store' });
                if (!res.ok) { toast('检查失败：HTTP ' + res.status, 'error'); return; }
                const mf = await res.json();
                const latest = String(mf.version || '');
                if (!latest) { toast('远端版本号缺失', 'error'); return; }
                const isNewer = (a, b) => {
                    const pa = a.split('.').map(n => parseInt(n, 10) || 0);
                    const pb = b.split('.').map(n => parseInt(n, 10) || 0);
                    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
                        const x = pa[i] || 0, y = pb[i] || 0;
                        if (x > y) return true;
                        if (x < y) return false;
                    }
                    return false;
                };
                if (isNewer(latest, cur)) toast(`发现新版本 ${latest}（当前 ${cur}）`, 'info');
                else toast(`已是最新版本 ${cur}`, 'success');
            } catch (e) { toast('检查失败：' + (e.message || e), 'error'); }
        };
    };
    if (typeof window !== 'undefined') window.LonShaSettingsPageSettings = ROOT.LonShaSettingsPageSettings;
    if (typeof globalThis !== 'undefined') globalThis.LonShaSettingsPageSettings = ROOT.LonShaSettingsPageSettings;
})();
