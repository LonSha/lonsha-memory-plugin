/* ============================================================
 * settings-page-overview.js — [L27-O17] 状态总览面板（自 settings-ui.js 原文搬出）
 * 状态总览（plugin.showStatsPanel）整段函数体，由 settings-ui.js 的 mount 依赖就绪后
 * 调 installStats(plugin, helpers) 挂回。
 * ============================================================ */
(function () {
    'use strict';
    var ROOT = (typeof window !== 'undefined') ? window : (typeof globalThis !== 'undefined' ? globalThis : this);
    ROOT.LonShaSettingsPageOverview = ROOT.LonShaSettingsPageOverview || {};
    /* installX(plugin, helpers): 把整段面板函数体挂到传入的 plugin 上，函数体与拆分前逐字同源 */
    ROOT.LonShaSettingsPageOverview.installStats = function (plugin, helpers) {
        helpers = helpers || {};
        var toast = helpers.toast, makeSheet = helpers.makeSheet, reportUiError = helpers.reportUiError;
        plugin.showStatsPanel = function() {
            const s = this.engine;
            const cfg = s.config.config;
            let phoneStatus = '未安装';
            try {
                const bridge = window.VirtualPhone?.lonshaBridge;
                if (bridge) {
                    const bs = bridge.getStats?.() || {};
                    phoneStatus = (bridge.enabled ? '已连接' : '已关闭') + ` (回填${bs.backfillCount || 0}·BM25 ${bs.bm25Docs || 0}${bridge.isCoordinated ? '·协调注入' : ''})`;
                }
                else if (window.VirtualPhone?.memoryCore) phoneStatus = '桥未挂载';
            } catch (e) { reportUiError(e, 'nonfatal') }
            const body = `
                <div class="ls-stat-section-title"><i class="ls-ico" data-i="clock" aria-hidden="true"></i>发生的故事</div>
                <div class="ls-stat-grid">
                    <div class="ls-stat-card ls-clickable" data-view="timeline"><div class="ls-stat-num">${s.timeline?.entries?.length || 0}</div><div class="ls-stat-label">剧情时间线</div></div>
                    <div class="ls-stat-card ls-clickable" data-view="summaries"><div class="ls-stat-num">${s.summary.summaries.length}</div><div class="ls-stat-label">事件摘要</div></div>
                    <div class="ls-stat-card ls-clickable" data-view="deltas"><div class="ls-stat-num">${s.deltaBook?.deltas?.length || 0}</div><div class="ls-stat-label">正史增量</div></div>
                    <div class="ls-stat-card ls-clickable" data-view="volumes"><div class="ls-stat-num">${s.summary?.volumes?.length || 0}</div><div class="ls-stat-label">分卷史记</div></div>
                    <div class="ls-stat-card ls-clickable" data-view="lockedfacts"><div class="ls-stat-num">${s.summary?.getLockedFacts?.().length || 0}</div><div class="ls-stat-label">锁定史实</div></div>
                    <div class="ls-stat-card ls-clickable" data-view="pulse"><div class="ls-stat-num">${s.pulse?.beats?.length || 0}</div><div class="ls-stat-label">叙事张力</div></div>
                </div>

                <div class="ls-stat-section-title"><i class="ls-ico" data-i="info" aria-hidden="true"></i>人物</div>
                <div class="ls-stat-grid">
                    <div class="ls-stat-card ls-clickable" data-view="status"><div class="ls-stat-num">${Object.keys(s.status?.characters || {}).length}</div><div class="ls-stat-label">角色心境</div></div>
                    <div class="ls-stat-card ls-clickable" data-view="povs" title="视角投影：挑一个角色，看他此刻知道什么 / 不知道什么 / 以为什么"><div class="ls-stat-num">${(() => { try { const _pv = (typeof s.povProject === 'function') ? s.povProject({}) : null; if (!_pv || _pv.ok !== true) return '—'; return (_pv.viewers || []).length; } catch (e) { return '—'; } })()}</div><div class="ls-stat-label">可投影视角</div></div>
                    <div class="ls-stat-card ls-clickable" data-view="diaries"><div class="ls-stat-num">${Object.keys(s.diary.diaries).length}</div><div class="ls-stat-label">角色日记</div></div>
                    <div class="ls-stat-card ls-clickable" data-view="protagonist"><div class="ls-stat-num">${['gender','age','identity','appearance','outfit','condition'].filter(k => s.status?.protagonist?.[k]).length}</div><div class="ls-stat-label">主角档案</div></div>
                    <div class="ls-stat-card ls-clickable" data-view="dossier" title="深度档案：六类逐列可读，只读不写回"><div class="ls-stat-num">${(() => { try { const _db = s._dossierState; if (!_db || !_db.rows) return '—'; let _n = 0; Object.keys(_db.rows).forEach((_k) => { _n += Object.keys(_db.rows[_k] || {}).length; }); return String(_n); } catch (e) { return '—'; } })()}</div><div class="ls-stat-label">深度档案</div></div>
                    <div class="ls-stat-card ls-clickable" data-view="relations"><div class="ls-stat-num">${s.graph.edges.size}</div><div class="ls-stat-label">关系网络</div></div>
                    <div class="ls-stat-card ls-clickable" data-view="conflicts"><div class="ls-stat-num">${s.conflicts?.conflicts?.length || 0}</div><div class="ls-stat-label">未决矛盾</div></div>
                    <!-- [v3.430.0 · L12-X] 机制面入口。数值只取六面里真能数的两项（规则条数 + 沉默主题数），
     其余四面是「体检 / 回放 / 链 / 四问」，本就不是计数量 —— 硬凑一个和会让这张卡撒谎。 -->
<div class="ls-stat-card ls-clickable" data-view="whatif" title="反事实推演：如果一件事没发生，谁会被波及（只读，不写回）"><div class="ls-stat-num">推演</div><div class="ls-stat-label">如果没发生</div></div>
<div class="ls-stat-card ls-clickable" data-view="xseries" title="规则谱系 / 意义视图 / 前史体检 / 影响回放 / 行动回执 / 沉默四问"><div class="ls-stat-num">${(s.worldProg?.institutionRules?.length || 0) + (s.worldProg?.topicSeasons?.length || 0)}</div><div class="ls-stat-label">机制面</div></div>
<div class="ls-stat-card ls-clickable" data-view="silence" title="静音清单：我现在把什么静音了（本轮上下文 / 持久存档两源分列，逐条解除）"><div class="ls-stat-num">${(() => { try { const _sl = (typeof s.silenceListState === 'function') ? s.silenceListState({}) : null; if (!_sl || _sl.ok !== true) return '—'; return String((_sl.counts && _sl.counts.total) || 0); } catch (e) { return '—'; } })()}</div><div class="ls-stat-label">静音清单</div></div>
<div class="ls-stat-card ls-clickable" data-view="organs" title="组织制度 / 关系动力 / 心智契约 / 意义变迁 / 时代传承"><div class="ls-stat-num">${(s.worldProg?.institutions?.length || 0) + Object.keys(s.worldProg?.relationDynamics || {}).length + (s.worldProg?.symbolicEntities?.length || 0) + (s.worldProg?.eraTransitions?.length || 0)}</div><div class="ls-stat-label">组织与心智</div></div>
                </div>

                <div class="ls-stat-section-title"><i class="ls-ico" data-i="stack" aria-hidden="true"></i>世界与物品</div>
                <div class="ls-stat-grid">
                    <div class="ls-stat-card ls-clickable" data-view="items"><div class="ls-stat-num">${s.items?.records?.length || 0}</div><div class="ls-stat-label">物品流转</div></div>
                    <div class="ls-stat-card ls-clickable" data-view="suspense"><div class="ls-stat-num">${s.suspense?.openItems?.().length || 0}</div><div class="ls-stat-label">未解之谜</div></div>
                    <div class="ls-stat-card ls-clickable" data-view="scene"><div class="ls-stat-num">${s.scene?.nodes?.size || 0}</div><div class="ls-stat-label">场景地点</div></div>
                    <div class="ls-stat-card ls-clickable" data-view="graph"><div class="ls-stat-num">${s.graph.nodes.size}</div><div class="ls-stat-label">认知节点</div></div>
                    <div class="ls-stat-card ls-clickable" data-view="vectors"><div class="ls-stat-num">${s.vector.vectors.length}</div><div class="ls-stat-label">语义向量</div></div>
                    <div class="ls-stat-card ls-clickable" data-view="prequel"><div class="ls-stat-num">${s.prequel?.text ? '已导入' : '—'}</div><div class="ls-stat-label">前情设定</div></div>
                </div>

                <div class="ls-stat-section-title"><i class="ls-ico" data-i="gear" aria-hidden="true"></i>维护</div>
                <div class="ls-stat-grid">
                    <div class="ls-stat-card ls-clickable" data-view="injection"><div class="ls-stat-num">${s._lastInjection ? '就绪' : '—'}</div><div class="ls-stat-label">本轮注入预览</div></div>
                    <div class="ls-stat-card ls-clickable" data-view="drylens" title="召回干跑透视镜：不发请求、不计费，看这一轮捞回哪几条、各自多少分、预算挡下了谁"><div class="ls-stat-num">${s._lastRecallDryRun && s._lastRecallDryRun.readings ? ((s._lastRecallDryRun.readings.admitted || 0) + '/' + (s._lastRecallDryRun.readings.candidateCount || 0)) : '—'}</div><div class="ls-stat-label">召回干跑</div></div>
                    <div class="ls-stat-card ls-clickable" data-view="memorycenter"><div class="ls-stat-num">调阅</div><div class="ls-stat-label">详细设置</div></div>
                    <div class="ls-stat-card ls-clickable" data-view="report"><div class="ls-stat-num">生成</div><div class="ls-stat-label">全景档案报告</div></div>
                    <div class="ls-stat-card ls-clickable" data-view="archive"><div class="ls-stat-num">${s._lastArchiveAudit ? (s._lastArchiveAudit.verdict === 'classified' ? ((s._lastArchiveAudit.cleanup || 0) > 0 ? (s._lastArchiveAudit.cleanup + ' 项') : '正常') : '—') : '—'}</div><div class="ls-stat-label">存档健康体检</div></div>
                    <div class="ls-stat-card ls-clickable" data-view="oplog" title="${(s.opLog?._truncated || s.opLog?._trimFields) ? '账本已发生淘汰或字段裁剪，点击查看自述' : '事件审计链（窗口/累计/损失）'}"><div class="ls-stat-num">${s.opLog?.entries?.length || 0}${(s.opLog?._truncated || s.opLog?._trimFields) ? '<span title="账本有损失" style="font-size:12px;color:var(--ls-warn)">※</span>' : ''}</div><div class="ls-stat-label">操作审计日志</div></div>
                    <div class="ls-stat-card"><div class="ls-stat-num" style="font-size:13px;line-height:24px;">${phoneStatus}</div><div class="ls-stat-label">RubyPhone 协同</div></div>
                </div>
                <div class="ls-hint" style="display:flex;align-items:center;gap:6px;"><span style="color:var(--ls-accent);font-size:14px;"><i class="ls-ico" data-i="info" aria-hidden="true"></i></span> 点击卡片可查看对应档案的条目明细与演进事实。数据自动与对话快照安全绑定。</div>
                <details style="margin-top:14px;border:1px solid var(--ls-line);border-radius:var(--ls-r-md,12px);padding:8px 12px;background:var(--ls-bg-2);">
                    <summary style="cursor:pointer;color:var(--ls-accent);font-size:12px;font-weight:600;padding:4px 0;"><i class="ls-ico" data-i="search" aria-hidden="true"></i>展开查看底层运行轨迹与诊断指标</summary>
                    <div style="margin-top:8px;padding-top:8px;border-top:1px dashed var(--ls-line);">
                ${s._lastRecallTrace ? `<div class="ls-group"><div class="ls-group-title"><i class="ls-ico" data-i="scope" aria-hidden="true"></i>最近一次召回（MemoryPilot monitor）</div><div class="ls-item"><div class="ls-item-meta">查询「${s._lastRecallTrace.query || ''}」 · ${s._lastRecallTrace.hitCount || 0} 条 · ${s._lastRecallTrace.durationMs || 0}ms · ${new Date(s._lastRecallTrace.ts).toLocaleTimeString('zh-CN')}${s._lastRecallTrace.triggerHit ? ' · <span style="color:var(--ls-warn)"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>触发词命中</span>' : ''}</div><div class="ls-item-text">来源分布: ${Object.entries(s._lastRecallTrace.sources || {}).map(([k, v]) => `${k}×${v}`).join(' · ') || '无'}</div></div></div>` : '<div class="ls-hint"><i class="ls-ico" data-i="scope" aria-hidden="true"></i>最近召回监控：生成过一次后显示命中来源分布。</div>'}
                ${(s._lastRecallHitExplanations && s._lastRecallHitExplanations.length > 0) ? `<div class="ls-group"><div class="ls-group-title"><i class="ls-ico" data-i="person" aria-hidden="true"></i>人物消歧与召回路线命中解释 (L14-O4)</div><div class="ls-item">${s._lastRecallHitExplanations.map(exp => `<div class="ls-item-text" style="margin:2px 0;font-size:12px;"><b>[${exp.activeRoute || 'HYBRID'}]</b> ${exp.title || exp.itemId} · 世界线: <code>${exp.worldline || 'main'}</code> · 消歧状态: <span style="color:${exp.disambiguation?.passed ? 'var(--ls-success)' : 'var(--ls-warn)'}">${exp.disambiguation?.passed ? '<i class="ls-ico" data-i="check" data-tone="success" aria-hidden="true"></i>通过' : '<i class="ls-ico" data-i="xmark" data-tone="error" aria-hidden="true"></i>隔离'}</span> · 权重系数: ${exp.routeWeight ?? 1.0}</div>`).join('')}</div><div class="ls-hint"><i class="ls-ico" data-i="lightbulb" data-tone="info" aria-hidden="true"></i>召回偏好自适应调校，不修改人物事实真源。支持单次查询隔离与回退。</div></div>` : ''}
                ${s._lastChangeTrace || s._timelineInjectFloor != null || s._diaryInjectFloor != null || s.storage?._lastWrite?.status === 'failed' || s._lastRestore?.failed?.length || s._staleTaskDropped || s._epochDropped || s.mutex?._foreignRelease ? (() => {   /* [v3.145] 栅栏作废/越权释放也强制可见 */ /* [v3.140] 写入失败/恢复失败必须无条件可见（坏了有人知道吗） */  const ct = s._lastChangeTrace || {}; const seg = (o) => o ? `${o.found ?? 0} 找到${o.added != null ? ` / ${o.added} 新增` : ''}` : '—'; return `<div class="ls-group"><div class="ls-group-title"><i class="ls-ico" data-i="hourglass" data-tone="pending" aria-hidden="true"></i>变化注入（Horae/HCDiary 诊断）</div><div class="ls-item"><div class="ls-item-meta">楼层 ${ct.floor ?? '—'} · 游标 ${ct.cursor ?? '—'} · 锚点「${ct.anchorDate || '—'}」${ct.ts ? ' · ' + new Date(ct.ts).toLocaleTimeString('zh-CN') : ''}${s._timeWentBack ? ` · <span style="color:var(--ls-warn)"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>时间倒跳 ${s._timeWentBack.from}<i class="ls-ico ls-ico-inline" data-i="arrow-right" role="img" aria-label="至"></i>${s._timeWentBack.to}(第${s._timeWentBack.floor}楼)</span>` : ''}</div><div class="ls-item-text">时间线 ${seg(ct.timeline)} · 状态 ${seg(ct.status)} · 关系 ${seg(ct.pair)} · 物品 ${seg(ct.items)} · 日记 ${seg(ct.diary)}</div><div class="ls-item-meta">游标持久化: timeline=${s._timelineInjectFloor ?? '未初始化'} diary=${s._diaryInjectFloor ?? '未初始化'} · chat=${s._timelineCursorChatId ?? '—'}${(() => { const c = s.clock || s._clock; const t = c?.timeTagStats; if (!t) return ''; const warn = t.total > 0 && t.calibrated === 0 ? ` · <span style="color:var(--ls-warn)"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>标签从未成功校准，检查正文格式</span>` : ''; return `</div><div class="ls-item-meta"><i class="ls-ico" data-i="clock" aria-hidden="true"></i>时间标签协议: 共${t.total}楼 · 成对${t.paired} · 校准${t.calibrated}${t.unparseable ? ` · 无法解析${t.unparseable}` : ''}${warn}`; })()}</div><div class="ls-item-meta"><i class="ls-ico" data-i="save" aria-hidden="true"></i>保存地面真源: ${(() => { const g = s._lastSaveGroundTruth; if (!g || !g.ts) return '尚未保存'; return `${new Date(g.ts).toLocaleString('zh-CN')} · 楼层 ${g.floor} · 来源 ${Object.entries(g.sources || {}).map(([k, v]) => `${k}×${v}`).join(' /') || '—'}`; })()}</div>${(() => { const w = s.storage?._lastWrite, r = s._lastRestore; const parts = []; if (w && w.ts) { const bad = w.status !== 'confirmed'; parts.push(`<i class="ls-ico" data-i="save" aria-hidden="true"></i>写入 ${w.status}${bad ? ' <span style="color:var(--ls-warn)">' + (w.error || '未落地') + '</span>' : ''} · rev ${w.revision} · ${new Date(w.ts).toLocaleTimeString('zh-CN')}`); } if (s._staleTaskDropped) parts.push(`<span style="color:var(--ls-warn)"><i class="ls-ico" data-i="pause" aria-hidden="true"></i>会话租约作废 ${s._staleTaskDropped} 次${s._lastStaleDrop ? `（最近 ${s._lastStaleDrop.task || '提取'}：${s._lastStaleDrop.from} -> ${s._lastStaleDrop.to}）` : ''}</span>`); if (s._epochDropped) parts.push(`<span style="color:var(--ls-warn)"><i class="ls-ico" data-i="warning" data-tone="warn" aria-hidden="true"></i>状态变更栅栏作废 ${s._epochDropped} 次${s._lastEpochBump ? `（最近 ${s._lastEpochBump.reason} -> 栅栏 ${s._lastEpochBump.epoch}）` : ''}</span>`); if (s.mutex?._foreignRelease) parts.push(`<span style="color:var(--ls-warn)"><i class="ls-ico" data-i="lock" aria-hidden="true"></i>拒绝越权释放锁 ${s.mutex._foreignRelease} 次</span>`); if (r && r.at) { const f = (r.failed || []).length; parts.push(`<i class="ls-ico" data-i="refresh" aria-hidden="true"></i>最近恢复(${r.source}${r.loadedProducer ? ' v' + r.loadedProducer : ''}) ${new Date(r.at).toLocaleTimeString('zh-CN')} · ${r.count} 字段${f ? ' <span style="color:var(--ls-warn)">失败 ' + r.failed.map(x => x.key).join('/') + '</span>' : ''}${r.rolledBack ? ' <span style="color:var(--ls-warn)">已自动回滚原状态</span>' : (f ? ' <span style="color:#f85149">未回滚（保留半套，可紧急备份恢复）</span>' : '')}${r.rollbackWarning ? ' <span style="color:#f85149">' + r.rollbackWarning + '</span>' : ''}`); } return parts.length ? '<div class="ls-item-meta">' + parts.join(' · ') + '</div>' : ''; })()}</div></div>`; })() : ''}
                ${(s._recallSourceStats && s._recallSourceStats.total > 0) ? `<div class="ls-group"><div class="ls-group-title"><i class="ls-ico" data-i="trend-up" aria-hidden="true"></i>召回源命中率（最近 ${s._recallSourceStats.total} 轮）</div><div class="ls-item">${Object.entries(s._recallSourceStats.bySource || {}).sort((a, b) => b[1].hits - a[1].hits).map(([k, v]) => { const pct = Math.min(100, Math.round((v.hits / Math.max(1, v.rounds)) * 100)); const bar = '█'.repeat(Math.max(1, Math.round(pct / 10))); return `<div class="ls-item-text" style="margin:2px 0"><b>${k}</b> ${bar} ${pct}%（${v.hits} 次/${v.rounds} 轮）</div>`; }).join('')}</div><div class="ls-hint"><i class="ls-ico" data-i="lightbulb" data-tone="info" aria-hidden="true"></i>长期 0% 的召回源可在设置中关闭以省资源；命中率数据 200 轮半衰，反映近期状态。</div></div>` : ''}
                    </div>
                </details>
            `;
            const ov = makeSheet('lonsha-stats-overlay', '记忆总览', body);
            ov.querySelectorAll('.ls-clickable').forEach(card => {
                card.addEventListener('click', () => plugin.showBrowser(card.dataset.view));
            });
        };

        // [v3.14] 从世界书提取角色面板（收编 zhino）: 提取 -> 预览勾选 -> 确认写入
        plugin.showExtractRoles = async function() {
            const engine = plugin.engine;
            if (!engine) { toast('引擎未初始化'); return; }
            toast('正在读取世界书并提取角色…', 'book');
            let roles = [];
            try { roles = await engine.extractRolesFromLore(); } catch (e) { toast('提取失败: ' + e.message); return; }
            if (!roles.length) { toast('未提取到角色（检查是否绑定了世界书/API 是否可用）', 'warn'); return; }
            const esc = (t) => String(t || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
            // 标注已存在角色（将只补别名）
            const known = new Set(engine.getKnownCharacters ? engine.getKnownCharacters() : []);
            const rows = roles.map((r, idx) => {
                const isKnown = known.has(r.name) || (engine.graph?.findCharacterByName ? !!engine.graph.findCharacterByName(r.name) : false);
                return `<div class="ls-item" style="display:flex;gap:8px;align-items:flex-start;padding:6px 8px;">
                    <input type="checkbox" class="ls-extract-cb" data-idx="${idx}" checked style="margin-top:3px;flex:0 0 auto;">
                    <div style="flex:1;">
                        <div><b>${esc(r.name)}</b> ${isKnown ? '<span style="color:var(--ls-success);font-size:11px;">（已存在，仅补别名）</span>' : '<span style="color:var(--ls-warn);font-size:11px;">（新角色）</span>'}</div>
                        ${r.aliases?.length ? `<div style="color:var(--ls-text-2);font-size:12px;">别名: ${esc(r.aliases.join('、'))}</div>` : ''}
                    </div>
                </div>`;
            }).join('') || '<div class="ls-hint">无角色可写入</div>';
            const body = `
                <div style="padding:4px 8px;font-size:12px;color:var(--ls-text-2);">提取到 ${roles.length} 个角色，勾选要写入的条目（已存在角色只会补别名，不会覆盖主名或数据）</div>
                <div style="max-height:40vh;overflow-y:auto;margin:6px 0;">${rows}</div>
                <div style="display:flex;gap:8px;justify-content:flex-end;">
                    <button class="ls-btn" id="ls-extract-cancel">取消</button>
                    <button class="ls-btn ls-btn-primary" id="ls-extract-apply"><i class="ls-ico" data-i="check-circle" data-tone="success" aria-hidden="true"></i>写入 ${roles.length} 个</button>
                </div>`;
            const overlay = makeSheet('lonsha-extract-overlay', '角色谱系提取', body);
            overlay.querySelector('#ls-extract-cancel')?.addEventListener('click', () => { overlay.remove(); });
            overlay.querySelector('#ls-extract-apply')?.addEventListener('click', async () => {
                const sel = Array.from(overlay.querySelectorAll('.ls-extract-cb:checked')).map(cb => roles[Number(cb.dataset.idx)]);
                if (!sel.length) { toast('未勾选任何角色'); return; }
                try {
                    const res = engine.applyExtractedRoles(sel);
                    const chatId = engine.getCurrentChatId();
                    if (chatId) await engine.storage.save(chatId, engine.collectExport());
                    toast(`写入完成: 新增 ${res.added} 个，补别名 ${res.aliasPatched} 个`, 'success');
                    overlay.remove();
                } catch (e) { toast('写入失败: ' + e.message); }
            });
        };
    };
    if (typeof window !== 'undefined') window.LonShaSettingsPageOverview = ROOT.LonShaSettingsPageOverview;
    if (typeof globalThis !== 'undefined') globalThis.LonShaSettingsPageOverview = ROOT.LonShaSettingsPageOverview;
})();
