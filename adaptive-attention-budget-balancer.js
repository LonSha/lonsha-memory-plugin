/* ============================================================
 * adaptive-attention-budget-balancer.js — 检索动态注意力流控与Token弹性预算平衡器
 * [v3.461.0 · 工业级上下文容量自适应与流控平衡中枢]
 * ============================================================ */

(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        var api = factory();
                root.AdaptiveAttentionBudgetBalancer = api;
    }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
    'use strict';
    class AdaptiveAttentionBudgetBalancer {
        constructor(options = {}) {
            this.options = Object.assign({
                totalBudgetTokens: 1400,
                minSummaryTokens: 250,
                minFactTokens: 350,
                maxFactRatio: 0.70,
                tokenSafetyMargin: 50
            }, options);
            this.allocationHistory = [];
        }

        /**
         * 根据叙事张力、情绪唤醒度与对话密度，弹性计算三桶预算
         */
        allocateBudget(contextMetrics = {}) {
            /* ★ [L30-CA15] 调用方曾经写 `allocateBudget(generatedDirectives.length, 1200)` ——
             *   把**一个数字**当 metrics 对象传了进来。数字上没有 .emotionalArousal / .narrativeTension，
             *   于是两个都退回 0.5 默认值，`urgency` 恒为 0.5，"弹性预算"永远只算出同一组数字。
             *   这里不再静默降级：非对象实参记为 metricsIgnored=true 放进 plan，让「传错了」在读数里可见。 */
            const metrics = (contextMetrics && typeof contextMetrics === 'object') ? contextMetrics : {};
            const ignored = metrics !== contextMetrics;
            const arousal = Math.min(1, Math.max(0, Number(metrics.emotionalArousal) || 0.5));
            const tension = Math.min(1, Math.max(0, Number(metrics.narrativeTension) || 0.5));
            const turnCount = Math.max(1, Number(metrics.recentTurnCount) || 10);
        
            const urgency = (arousal * 0.6) + (tension * 0.4);
            const availableTotal = Math.max(400, this.options.totalBudgetTokens - this.options.tokenSafetyMargin);
        
            // 高紧张/高唤醒度时：大幅倾斜给微细节事实；低紧张日常时：倾斜给宏观摘要与伏笔
            let factRatio = 0.45 + (urgency * 0.25);
            if (factRatio > this.options.maxFactRatio) factRatio = this.options.maxFactRatio;
        
            let immediateFactsBudget = Math.max(this.options.minFactTokens, Math.round(availableTotal * factRatio));
            let summaryBudget = Math.max(this.options.minSummaryTokens, Math.round(availableTotal * (0.35 - (urgency * 0.15))));
            let flashbackBudget = Math.max(100, availableTotal - immediateFactsBudget - summaryBudget);

            // 二次校准确保总数不超过预算
            const sum = immediateFactsBudget + summaryBudget + flashbackBudget;
            if (sum > availableTotal) {
                flashbackBudget -= (sum - availableTotal);
            }

            const plan = {
                totalAllocated: immediateFactsBudget + summaryBudget + flashbackBudget,
                urgencyScore: Number(urgency.toFixed(3)),
                mode: urgency > 0.75 ? "crisis_flash" : urgency > 0.45 ? "active_dialogue" : "reflective_ambient",
                allocations: {
                    immediateFacts: immediateFactsBudget,
                    narrativeSummary: summaryBudget,
                    dormantFlashbacks: flashbackBudget
                },
                /* ★ [L30-CA15] 调用点一直在读 `budgetAlloc.maxChars`，而这里从来没有这个字段 ——
                 *   `length > undefined` 恒为 false，于是「弹性预算截断」这一支**从来没执行过**：
                 *   预算算出来了，没人按它裁。字段补上，口径与 prompt-budget-dynamic-allocator 一致
                 *   （1 token ≈ 1.8 字符），两条预算路径从此量的是同一把尺。 */
                maxChars: Math.max(1, Math.floor((immediateFactsBudget + summaryBudget + flashbackBudget) * 1.8)),
                turnCount: turnCount,
                metricsIgnored: ignored,
                timestamp: Date.now()
            };

            this.allocationHistory.push(plan);
            if (this.allocationHistory.length > 50) this.allocationHistory.shift();
            return plan;
        }

        /**
         * 严密修剪事实集合，附带容量保证与智能降权
         */
        filterAndTrim(items = [], tokenBudget = 500, tokenEstimator = null) {
            const estimator = typeof tokenEstimator === "function"
                ? tokenEstimator
                : (it) => Math.ceil(((it?.text || it?.summary || String(it || "")).length) / 1.6);

            let currentTokens = 0;
            const accepted = [];
            const dropped = [];

            // 按显著度或权重降序排序
            const sorted = [...items].sort((a, b) => (b.salience || b.weight || 1) - (a.salience || a.weight || 1));

            for (const it of sorted) {
                const cost = Math.max(1, estimator(it));
                if (currentTokens + cost <= tokenBudget) {
                    currentTokens += cost;
                    accepted.push(it);
                } else {
                    dropped.push({ item: it, requiredTokens: cost, overflow: (currentTokens + cost) - tokenBudget });
                }
            }

            return {
                accepted,
                dropped,
                usedTokens: currentTokens,
                budgetRemaining: Math.max(0, tokenBudget - currentTokens),
                saturationRatio: Number((currentTokens / Math.max(1, tokenBudget)).toFixed(2))
            };
        }

        exportState() {
            return {
                allocationHistory: this.allocationHistory
            };
        }

        hydrateState(state) {
            if (!state) return;
            if (Array.isArray(state.allocationHistory)) {
                this.allocationHistory = [...state.allocationHistory];
            }
        }
    }
    if (typeof globalThis !== "undefined") { globalThis.AdaptiveAttentionBudgetBalancer = AdaptiveAttentionBudgetBalancer; }
    if (typeof window !== "undefined") { window.AdaptiveAttentionBudgetBalancer = AdaptiveAttentionBudgetBalancer; }
    if (typeof module !== "undefined" && module.exports) { module.exports = AdaptiveAttentionBudgetBalancer; }

    /* ============================================================
     * [v3.461.0 接线修复] 本文件此前是 ESM 形态（export …），而宿主 extra_js、
     * 审计沙箱与 optional-engine-registry 的 require 全部按经典脚本加载 ——
     * `export` 在那里直接是语法错误，模块在真机上从未挂载成功。
     * 改回本仓统一的 UMD/IIFE 注册形态（同 ego-defense-mechanisms-engine.js）：
     * CJS 侧保留 module.exports 供测试与注册表的 require 使用，
     * 经典脚本侧把引擎类挂到全局，让取库口与编排器真的取得到。
     * ============================================================ */
    return AdaptiveAttentionBudgetBalancer;
}));
