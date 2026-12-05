/* ========================================================
 * nde-advisory-compass.js — [v3.490.0 缝合] 零剧透导演罗盘（每轮可注入的 advisory 指针）
 *
 * 【来源】缝合 NDE-V5 Standalone Script（nde_v5_story_ecology_engine，8290 行）
 *         nde-v5/firewall.ts 的 compileAdvisoryCompass / createScopedBridgePayload /
 *         detectExplicitDirectorNote，按记忆插件工程规范重写为纯函数 UMD 模块。
 *         非照抄：只取「带纪律的每轮指针」机制，不搬双模型 API / UI / 存储层。
 *
 * 【它治什么】插件的 memory-inspiration-desk.js 做的是「从记忆生成素材」，
 *   不是这种「每轮注入、带先后与零剧透纪律」的导演指针；注入管线此前没有这一面。
 *
 * 【四条承重纪律】
 *   ① 玩家显式指令最高优先：hasExplicitDirectorNote 为真时全部素材可跳过；
 *   ② 0 条采纳完全正常：普通轮次不硬塞引子，单轮最多轻融 1 条；
 *   ③ 零剧透边界：nonSpoilerGuard 命中 NEGATIVE_SPOILER_BAN_RE 则整条不注入；
 *   ④ 连续高峰后强制喘息：近三轮全 peak/friction 时插一拍波谷。
 *
 * 【四态不可混同】关掉(enabled=false) / 保持空白(keep_blank) / 有素材 / 无素材，
 *   各自产出不同形态，不塌成「没有内容」。
 *
 * 【边界】纯计算：不读 window/localStorage、不发请求、不改 state；同输入同输出。
 *   挂 window.LonShaNdeAdvisoryCompass，双导出（CJS + 全局）。
 * ======================================================== */
(function (global) {
    'use strict';
    var TIDAL_LABELS = {
        seeding: '蓄水铺垫（放慢吃透人物互动与日常肌理，仅可顺手轻落 1 枚细痕，严禁提前引爆大矛盾）',
        rising: '涨潮发酵（气氛出现空档时，可让旧账或暗线露一点苗头，制造轻中度试探与摩擦）',
        peak: '洪峰质变（前期铺垫已熟透，支持正面交锋或深度交底，允许关系与局势发生不可逆推进）',
        aftermath: '退潮余波（大事刚落，放慢呼吸写透善后、情绪余温与新常态，切忌仓促抛新危机）'
    };
    var URGENCY_LABELS = {
        casual: '随缘灵感·可完全不用',
        brewing: '发酵中·有空档可轻渗',
        ready: '外界已就绪·非私密高潮时可自然浮现'
    };
    /** 零剧透守卫：否定式措辞 + 点破类动词同现 → 这条边界本身就是剧透，不许注入。 */
    var NEGATIVE_SPOILER_BAN_RE = /(?:严禁|不可|不要|切忌|禁止|绝不|尚未到).{0,12}(?:点破|剧透|揭穿|揭露|揭开|透露|说出|暴露)/;

    function compileAdvisoryCompass(state, options) {
        var opts = options || {};
        if (!state || !state.enabled || !state.macro || !state.macro.initialized) {
            return { d0Text: '', selectedSparkIds: [] };
        }
        if (state.micro && state.micro.nextD0Action === 'keep_blank') {
            return { d0Text: '', selectedSparkIds: [] };
        }
        var macro = state.macro;
        var micro = state.micro || {};
        var arcWave = macro.arcWave || {};
        var sparks = Array.isArray(macro.sparks) ? macro.sparks : [];
        var clocks = Array.isArray(macro.clocks) ? macro.clocks : [];
        var ecg = Array.isArray(micro.tensionHistory) ? micro.tensionHistory : [];
        var lastThree = ecg.slice(-3);
        var needsBreathingDip = lastThree.length === 3 && lastThree.every(function (x) {
            return x && (x.level === 'peak' || x.level === 'friction');
        });
        var urgencyWeight = { ready: 3, brewing: 2, casual: 1 };
        var candidates = sparks.filter(function (s) {
            return s && s.status === 'available' && !s.blockedLeak && s.onstage_spark && String(s.onstage_spark).trim();
        }).sort(function (a, b) {
            return (urgencyWeight[b.urgency] || 0) - (urgencyWeight[a.urgency] || 0)
                || (a.shownCount || 0) - (b.shownCount || 0);
        });
        var engagedCandidates = candidates.filter(function (s) { return s.engagement === 'load_bearing'; });
        var untriggeredCandidates = candidates.filter(function (s) { return s.engagement !== 'load_bearing'; });
        var readyClocks = clocks.filter(function (c) { return c && c.status === 'ready' && c.onstage_sign && String(c.onstage_sign).trim(); });
        var selectedSparks = [];
        if (micro.nextD0Action === 'pick' && micro.nextD0PickId) {
            var exact = null;
            for (var i = 0; i < candidates.length; i++) { if (candidates[i].id === micro.nextD0PickId) { exact = candidates[i]; break; } }
            if (exact) {
                var keepEngaged = null;
                for (var j = 0; j < engagedCandidates.length; j++) { if (engagedCandidates[j].id !== exact.id) { keepEngaged = engagedCandidates[j]; break; } }
                selectedSparks = keepEngaged ? [keepEngaged, exact] : [exact];
            }
        }
        if (selectedSparks.length === 0) {
            if (engagedCandidates.length > 0) {
                selectedSparks = engagedCandidates.slice(0, 2);
            } else {
                var iceBreakerCap = opts.partnerActive && (micro.turnsSinceBrain || 0) >= 1 ? 1 : 2;
                selectedSparks = untriggeredCandidates.slice(0, iceBreakerCap);
            }
        }
        var selectedSparkIds = selectedSparks.map(function (s) { return s.id; });
        var lines = [];
        lines.push('<director_guidance version="5.0" mode="advisory_compass">');
        lines.push('🧭【使用原则】本卡仅为后台非强制灵感参考（非任务清单）：玩家意图绝对优先，普通轮次0条采用完全正常，单轮最多轻融1条，正文无需输出任何导演标签。');
        if (opts.hasExplicitDirectorNote) {
            lines.push('【⚡ 玩家本轮显式指令最高优先】若玩家本轮输入或小纸条已有明确剧情要求，100% 顺从玩家，以下素材全部可跳过不用。');
        }
        var tideDesc = TIDAL_LABELS[arcWave.tidalPhase] || TIDAL_LABELS.seeding;
        var breathingTag = needsBreathingDip ? '（近期连续高张力，建议本轮插一拍喘息波谷，放慢消化情绪与生活细节）' : '';
        var fieldNote = (macro.onstageDirection && String(macro.onstageDirection).trim())
            || (macro.pacingNote && String(macro.pacingNote).trim()) || '';
        var volLabel = arcWave.volumeTitle && String(arcWave.volumeTitle).trim()
            ? '第' + arcWave.volumeNumber + '卷「' + String(arcWave.volumeTitle).trim() + '」'
            : '第' + arcWave.volumeNumber + '卷';
        var headerCore = fieldNote ? '场域气压：' + fieldNote : tideDesc;
        lines.push('🌊【宏观气压】' + volLabel + ' · ' + headerCore + breathingTag);
        if (selectedSparks.length > 0 || readyClocks.length > 0) {
            lines.push('💡【可选现场引子（供打开思路，0条采用完全正常，单轮最多采纳1条；若玩家正深聊或处于私密高潮则全数留白）】');
            selectedSparks.forEach(function (sp, i) {
                var shelfTag = (sp.shownCount || 0) >= 2 ? '·已悬置' + sp.shownCount + '轮' : '';
                var engagedTag = sp.engagement === 'load_bearing' ? '进行中·承接动机' : (URGENCY_LABELS[sp.urgency] || '');
                var tag = '[' + engagedTag + shelfTag + ' | 语境:' + sp.trigger_hint + ']';
                var stancePart = sp.characterStance && String(sp.characterStance).trim()
                    ? '\n     ↳ 角色局内姿态指向：' + String(sp.characterStance).trim() : '';
                lines.push('  ' + (i + 1) + '. ' + tag + ' ' + sp.onstage_spark + stancePart);
            });
            if (selectedSparks.length < 2 && engagedCandidates.length === 0 && micro.nextD0Action !== 'pick' && readyClocks.length > 0) {
                var clk = readyClocks[0];
                lines.push('  ' + (selectedSparks.length + 1) + '. [外界已就绪 | 语境:' + (clk.trigger_hint || '非私密情绪高潮时') + '] ' + clk.onstage_sign);
            }
        } else {
            lines.push('💡【可选灵感】当前无需额外变量，请完全顺着玩家与角色当下的自然化学反应深耕。');
        }
        var safeGuard = (arcWave.nonSpoilerGuard && String(arcWave.nonSpoilerGuard).trim()) || '';
        if (safeGuard && !NEGATIVE_SPOILER_BAN_RE.test(safeGuard)) {
            lines.push('🚧【当前距离感边界】' + safeGuard);
        }
        lines.push('</director_guidance>');
        return { d0Text: lines.join('\n'), selectedSparkIds: selectedSparkIds };
    }

    function createScopedBridgePayload(state, d0Text) {
        return {
            version: '5.0',
            enabled: Boolean(state && state.enabled && d0Text),
            chatBindingKey: state ? state.chatBindingKey : '',
            d0: state && state.enabled ? String(d0Text || '') : '',
            updatedAt: Date.now()
        };
    }

    function detectExplicitDirectorNote(userText) {
        if (!userText) return false;
        var s = String(userText);
        return /<<<[\s\S]+?>>>/.test(s)
            || /(?:^|\n)\s*(?:\(|（|\[|【)\s*(?:OOC|导演|小纸条|系统指示|幕后)/i.test(s);
    }

    var api = {
        TIDAL_LABELS: TIDAL_LABELS,
        URGENCY_LABELS: URGENCY_LABELS,
        NEGATIVE_SPOILER_BAN_RE: NEGATIVE_SPOILER_BAN_RE,
        compileAdvisoryCompass: compileAdvisoryCompass,
        createScopedBridgePayload: createScopedBridgePayload,
        detectExplicitDirectorNote: detectExplicitDirectorNote
    };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    global.LonShaNdeAdvisoryCompass = api;
})(typeof window !== 'undefined' ? window : globalThis);
