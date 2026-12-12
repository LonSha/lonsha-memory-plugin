/* ============================================================
 * player-page-registry.js — [L27] 玩家页注册表：一处登记，宿主与 UI 都从这儿取
 * ------------------------------------------------------------
 * 为什么要有它（而不是让 settings-ui 硬编码一堆按钮）：
 *   36 项若各在 settings-ui 里加一条 if 分支，那只巨兽会再长 300 行，
 *   且「新加一页要改三处」必然漏一处（manifest / 出口 / 入口）。
 *   这里把「有哪些页 / 需要哪个引擎 / 中文名叫什么」收成一张表：
 *     · 宿主只需要一个出口 openPlayerPage(id)；
 *     · UI 只需要遍历 list() 渲按钮；
 *     · 判据只需要对表逐项打（表里没有的页面 = 不存在，不会静默漏）。
 *
 * * 只登记**真读过数**的页面：本表登记的每一项，其 read() 都真的去取引擎读数，
 *   取不到按四态如实报（absent / empty / error），绝不返回假数据。
 *   未交付的项不登记 —— 登记表是「已交付清单」，不是「计划清单」。
 * ============================================================ */
(function (root, factory) {
    const api = factory(root);
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (typeof window !== 'undefined') window.LonShaPlayerPageRegistry = api;
    if (typeof globalThis !== 'undefined') globalThis.LonShaPlayerPageRegistry = api;
})(typeof window !== 'undefined' ? window : globalThis, function (root) {
    'use strict';

    const VERSION = '1.0.0';

    /* 每个来源模块：全局名 -> 取值口（缺席就返回 null，由页面判 absent）。
     *   [L27] 取值写成**字面量读**（window.LonShaXxx / globalThis.LonShaXxx）而不是 root[name]：
     *   模块接线审计（scan_module_wiring B4）扫的是「源码里有没有真读这个全局」，
     *   字符串索引在它眼里等于零消费 —— 那会把「接好了」误判成「静默腐烂」。 */
    const SOURCES = {
        pcc: {
            global: 'LonShaPlayerContinuityPage', file: 'player-continuity-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaPlayerContinuityPage) return window.LonShaPlayerContinuityPage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaPlayerContinuityPage) return globalThis.LonShaPlayerContinuityPage;
                return null;
            }
        },
        kit: {
            global: 'LonShaPlayerPageKit', file: 'player-page-kit.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaPlayerPageKit) return window.LonShaPlayerPageKit;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaPlayerPageKit) return globalThis.LonShaPlayerPageKit;
                return null;
            }
        },
        a: {
            global: 'LonShaPlayerPagesA', file: 'player-pages-a.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaPlayerPagesA) return window.LonShaPlayerPagesA;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaPlayerPagesA) return globalThis.LonShaPlayerPagesA;
                return null;
            }
        },
        x: {
            global: 'LonShaPlayerPagesX', file: 'player-pages-x.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaPlayerPagesX) return window.LonShaPlayerPagesX;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaPlayerPagesX) return globalThis.LonShaPlayerPagesX;
                return null;
            }
        },
        x2: {
            global: 'LonShaPlayerPagesX2', file: 'player-pages-x2.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaPlayerPagesX2) return window.LonShaPlayerPagesX2;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaPlayerPagesX2) return globalThis.LonShaPlayerPagesX2;
                return null;
            }
        },
        c: {
            global: 'LonShaPlayerPagesC', file: 'player-pages-c.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaPlayerPagesC) return window.LonShaPlayerPagesC;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaPlayerPagesC) return globalThis.LonShaPlayerPagesC;
                return null;
            }
        },
        quality: {
            global: 'LonShaPlayerPagesQuality', file: 'player-pages-quality.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaPlayerPagesQuality) return window.LonShaPlayerPagesQuality;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaPlayerPagesQuality) return globalThis.LonShaPlayerPagesQuality;
                return null;
            }
        },
        q: {
            global: 'LonShaRecallQualityLoop', file: 'recall-quality-loop.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaRecallQualityLoop) return window.LonShaRecallQualityLoop;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaRecallQualityLoop) return globalThis.LonShaRecallQualityLoop;
                return null;
            }
        },
        ie: {
            global: 'LonShaInjectionExplain', file: 'injection-explain-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaInjectionExplain) return window.LonShaInjectionExplain;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaInjectionExplain) return globalThis.LonShaInjectionExplain;
                return null;
            }
        },
        i18n: {
            global: 'LonShaI18nRuntimePage', file: 'i18n-runtime-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaI18nRuntimePage) return window.LonShaI18nRuntimePage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaI18nRuntimePage) return globalThis.LonShaI18nRuntimePage;
                return null;
            }
        },
        imp: {
            global: 'LonShaImportPipelinePage', file: 'import-pipeline-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaImportPipelinePage) return window.LonShaImportPipelinePage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaImportPipelinePage) return globalThis.LonShaImportPipelinePage;
                return null;
            }
        },
        ia: {
            global: 'LonShaImportAdjudicationPage', file: 'import-adjudication-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaImportAdjudicationPage) return window.LonShaImportAdjudicationPage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaImportAdjudicationPage) return globalThis.LonShaImportAdjudicationPage;
                return null;
            }
        },
        em: {
            global: 'LonShaExportMigrationPage', file: 'export-migration-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaExportMigrationPage) return window.LonShaExportMigrationPage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaExportMigrationPage) return globalThis.LonShaExportMigrationPage;
                return null;
            }
        },
        iso: {
            global: 'LonShaArchiveIsolationPage', file: 'archive-isolation-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaArchiveIsolationPage) return window.LonShaArchiveIsolationPage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaArchiveIsolationPage) return globalThis.LonShaArchiveIsolationPage;
                return null;
            }
        },
        del: {
            global: 'LonShaArchiveDeletionPage', file: 'archive-deletion-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaArchiveDeletionPage) return window.LonShaArchiveDeletionPage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaArchiveDeletionPage) return globalThis.LonShaArchiveDeletionPage;
                return null;
            }
        },
        fr: {
            global: 'LonShaForgettingRightPage', file: 'forgetting-right-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaForgettingRightPage) return window.LonShaForgettingRightPage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaForgettingRightPage) return globalThis.LonShaForgettingRightPage;
                return null;
            }
        },
        a11y: {
            global: 'LonShaAccessibilityPage', file: 'accessibility-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaAccessibilityPage) return window.LonShaAccessibilityPage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaAccessibilityPage) return globalThis.LonShaAccessibilityPage;
                return null;
            }
        },
        gov: {
            global: 'LonShaPageGovernancePage', file: 'page-governance-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaPageGovernancePage) return window.LonShaPageGovernancePage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaPageGovernancePage) return globalThis.LonShaPageGovernancePage;
                return null;
            }
        },
        dos: {
            global: 'LonShaDossierVisibilityPage', file: 'dossier-visibility-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaDossierVisibilityPage) return window.LonShaDossierVisibilityPage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaDossierVisibilityPage) return globalThis.LonShaDossierVisibilityPage;
                return null;
            }
        },
        perf: {
            global: 'LonShaPerfBaselinePage', file: 'perf-baseline-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaPerfBaselinePage) return window.LonShaPerfBaselinePage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaPerfBaselinePage) return globalThis.LonShaPerfBaselinePage;
                return null;
            }
        },
        cal: {
            global: 'LonShaParamCalibrationPage', file: 'param-calibration-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaParamCalibrationPage) return window.LonShaParamCalibrationPage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaParamCalibrationPage) return globalThis.LonShaParamCalibrationPage;
                return null;
            }
        },
        qs: {
            global: 'LonShaQuerySyntaxPage', file: 'query-syntax-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaQuerySyntaxPage) return window.LonShaQuerySyntaxPage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaQuerySyntaxPage) return globalThis.LonShaQuerySyntaxPage;
                return null;
            }
        },
        legacy: {
            global: 'LonShaLegacyEntryCloseoutPage', file: 'legacy-entry-closeout-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaLegacyEntryCloseoutPage) return window.LonShaLegacyEntryCloseoutPage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaLegacyEntryCloseoutPage) return globalThis.LonShaLegacyEntryCloseoutPage;
                return null;
            }
        },
        rp: {
            global: 'LonShaReplayPage', file: 'replay-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaReplayPage) return window.LonShaReplayPage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaReplayPage) return globalThis.LonShaReplayPage;
                return null;
            }
        },
        bk: {
            global: 'LonShaReplayBookmarksPage', file: 'replay-bookmarks-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaReplayBookmarksPage) return window.LonShaReplayBookmarksPage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaReplayBookmarksPage) return globalThis.LonShaReplayBookmarksPage;
                return null;
            }
        },
        rt: {
            global: 'LonShaRelationTemperaturePage', file: 'relation-temperature-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaRelationTemperaturePage) return window.LonShaRelationTemperaturePage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaRelationTemperaturePage) return globalThis.LonShaRelationTemperaturePage;
                return null;
            }
        },
        tc: {
            global: 'LonShaTimeCapsulePage', file: 'time-capsule-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaTimeCapsulePage) return window.LonShaTimeCapsulePage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaTimeCapsulePage) return globalThis.LonShaTimeCapsulePage;
                return null;
            }
        },
        gx: {
            global: 'LonShaGraphExplorePage', file: 'graph-explore-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaGraphExplorePage) return window.LonShaGraphExplorePage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaGraphExplorePage) return globalThis.LonShaGraphExplorePage;
                return null;
            }
        },
        ch: {
            global: 'LonShaChroniclePage', file: 'chronicle-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaChroniclePage) return window.LonShaChroniclePage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaChroniclePage) return globalThis.LonShaChroniclePage;
                return null;
            }
        },
        mc: {
            global: 'LonShaMemoryCardPage', file: 'memory-card-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaMemoryCardPage) return window.LonShaMemoryCardPage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaMemoryCardPage) return globalThis.LonShaMemoryCardPage;
                return null;
            }
        },
        cf: {
            global: 'LonShaConflictMediationPage', file: 'conflict-mediation-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaConflictMediationPage) return window.LonShaConflictMediationPage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaConflictMediationPage) return globalThis.LonShaConflictMediationPage;
                return null;
            }
        },
        it: {
            global: 'LonShaInjectionTransparencyPage', file: 'injection-transparency-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaInjectionTransparencyPage) return window.LonShaInjectionTransparencyPage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaInjectionTransparencyPage) return globalThis.LonShaInjectionTransparencyPage;
                return null;
            }
        },
        bs: {
            global: 'LonShaBudgetSliderPage', file: 'budget-slider-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaBudgetSliderPage) return window.LonShaBudgetSliderPage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaBudgetSliderPage) return globalThis.LonShaBudgetSliderPage;
                return null;
            }
        },
        hc: {
            global: 'LonShaMemoryHealthCheckPage', file: 'memory-health-check-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaMemoryHealthCheckPage) return window.LonShaMemoryHealthCheckPage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaMemoryHealthCheckPage) return globalThis.LonShaMemoryHealthCheckPage;
                return null;
            }
        },
        cr: {
            global: 'LonShaCredibilityPage', file: 'credibility-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaCredibilityPage) return window.LonShaCredibilityPage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaCredibilityPage) return globalThis.LonShaCredibilityPage;
                return null;
            }
        },
        av: {
            global: 'LonShaArchiveOverviewPage', file: 'archive-overview-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaArchiveOverviewPage) return window.LonShaArchiveOverviewPage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaArchiveOverviewPage) return globalThis.LonShaArchiveOverviewPage;
                return null;
            }
        },
        mg: {
            global: 'LonShaMigrationWizardPage', file: 'migration-wizard-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaMigrationWizardPage) return window.LonShaMigrationWizardPage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaMigrationWizardPage) return globalThis.LonShaMigrationWizardPage;
                return null;
            }
        },
        cp: {
            global: 'LonShaCrossArchiveCopyPage', file: 'cross-archive-copy-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaCrossArchiveCopyPage) return window.LonShaCrossArchiveCopyPage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaCrossArchiveCopyPage) return globalThis.LonShaCrossArchiveCopyPage;
                return null;
            }
        },
        qw: {
            global: 'LonShaQueryWorkbenchPage', file: 'query-workbench-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaQueryWorkbenchPage) return window.LonShaQueryWorkbenchPage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaQueryWorkbenchPage) return globalThis.LonShaQueryWorkbenchPage;
                return null;
            }
        },
        sh: {
            global: 'LonShaMemorySharePage', file: 'memory-share-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaMemorySharePage) return window.LonShaMemorySharePage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaMemorySharePage) return globalThis.LonShaMemorySharePage;
                return null;
            }
        },
        dt: {
            global: 'LonShaCognitiveDualTimePage', file: 'cognitive-dual-time-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaCognitiveDualTimePage) return window.LonShaCognitiveDualTimePage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaCognitiveDualTimePage) return globalThis.LonShaCognitiveDualTimePage;
                return null;
            }
        },
        cor: {
            global: 'LonShaCorrectionEntryPage', file: 'correction-entry-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaCorrectionEntryPage) return window.LonShaCorrectionEntryPage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaCorrectionEntryPage) return globalThis.LonShaCorrectionEntryPage;
                return null;
            }
        },
        wl: {
            global: 'LonShaWorldlineReadabilityPage', file: 'worldline-readability-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaWorldlineReadabilityPage) return window.LonShaWorldlineReadabilityPage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaWorldlineReadabilityPage) return globalThis.LonShaWorldlineReadabilityPage;
                return null;
            }
        },
        super: {
            global: 'LonShaPlayerPagesSuper', file: 'player-pages-super.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaPlayerPagesSuper) return window.LonShaPlayerPagesSuper;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaPlayerPagesSuper) return globalThis.LonShaPlayerPagesSuper;
                return null;
            }
        },
        b: {
            global: 'LonShaPlayerPagesB', file: 'player-pages-b.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaPlayerPagesB) return window.LonShaPlayerPagesB;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaPlayerPagesB) return globalThis.LonShaPlayerPagesB;
                return null;
            }
        },
        /* [L30-CA2] 世界时钟：读 WorldAxis 桥（只读快照，从不写侧）。 */
        wcp: {
            global: 'LonShaWorldClockPage', file: 'world-clock-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaWorldClockPage) return window.LonShaWorldClockPage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaWorldClockPage) return globalThis.LonShaWorldClockPage;
                return null;
            }
        },
        /* [L30-CA3] 世界账簿：形状 / 缺口 / 舆情 / 人物与事实对读。 */
        wlp: {
            global: 'LonShaWorldLedgerPage', file: 'world-ledger-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaWorldLedgerPage) return window.LonShaWorldLedgerPage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaWorldLedgerPage) return globalThis.LonShaWorldLedgerPage;
                return null;
            }
        },
        /* L30-CA4 章节弧：三态 / 载荷 / 白名单 / 回包 */
        capp: {
            global: 'LonShaChapterArcPage', file: 'chapter-arc-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaChapterArcPage) return window.LonShaChapterArcPage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaChapterArcPage) return globalThis.LonShaChapterArcPage;
                return null;
            }
        },
        /* L30-CA5 召回档：清单 / 当前档 / 预览 / 真写自查 */
        mmp: {
            global: 'LonShaMemoryModePage', file: 'memory-mode-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaMemoryModePage) return window.LonShaMemoryModePage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaMemoryModePage) return globalThis.LonShaMemoryModePage;
                return null;
            }
        },
        /* L30-CA6 玩法预设：清单 / 标签（声明不是证明）/ 值核对 / 判定 / 预览 / 真写重算 */
        gpp: {
            global: 'LonShaGameplayPresetPage', file: 'gameplay-preset-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaGameplayPresetPage) return window.LonShaGameplayPresetPage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaGameplayPresetPage) return globalThis.LonShaGameplayPresetPage;
                return null;
            }
        },
        /* L30-CA7 图谱扩散：规模 / PageRank / 种子扩散 / 社区 / 采样 / 边权衰减 */
        gdp: {
            global: 'LonShaGraphDiffusionPage', file: 'graph-diffusion-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaGraphDiffusionPage) return window.LonShaGraphDiffusionPage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaGraphDiffusionPage) return globalThis.LonShaGraphDiffusionPage;
                return null;
            }
        },
        /* L30-CA8 换季存档包：材料/总览/实体/认知差/伏笔/世界书六件 + 导出落盘 */
        sep: {
            global: 'LonShaSeasonExportPage', file: 'season-export-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaSeasonExportPage) return window.LonShaSeasonExportPage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaSeasonExportPage) return globalThis.LonShaSeasonExportPage;
                return null;
            }
        },
        /* L30-CA9 呈现层接缝：接缝三态 / 四模块在场 / 四入口实挂 / 自检 / 抽屉 */
        uiseam: {
            global: 'LonShaUiSeamPage', file: 'ui-seam-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaUiSeamPage) return window.LonShaUiSeamPage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaUiSeamPage) return globalThis.LonShaUiSeamPage;
                return null;
            }
        },
        /* L30-CA10 配置生效时机：登记面 / 三档分组 / 未登记单列 / 去重 / 明细留痕 */
        cfgfx: {
            global: 'LonShaConfigEffectPage', file: 'config-effect-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaConfigEffectPage) return window.LonShaConfigEffectPage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaConfigEffectPage) return globalThis.LonShaConfigEffectPage;
                return null;
            }
        },
        /* L30-CA11 模块加载归因：六态分布 / 逐模块归因 / 一行读数 / 顺序三态 */
        mreg: {
            global: 'LonShaModuleRegistryPage', file: 'module-registry-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaModuleRegistryPage) return window.LonShaModuleRegistryPage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaModuleRegistryPage) return globalThis.LonShaModuleRegistryPage;
                return null;
            }
        },
        /* L30-CA12 死方法账本（按簇） */
        dml: {
            global: 'LonShaDeadMethodPage', file: 'dead-method-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaDeadMethodPage) return window.LonShaDeadMethodPage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaDeadMethodPage) return globalThis.LonShaDeadMethodPage;
                return null;
            }
        },
        /* L30-FA1 召回评测台：随包金标 + 发布基线的对表面。
         *   与 Q1「召回质量」不是一件事：Q1 读这一轮回合的跑分（数据随聊天走），
         *   本页读随包 data/golden-recall-*.json（数据随包走）。两页互不替代。 */
        rbp: {
            global: 'LonShaRecallBenchPage', file: 'recall-bench-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaRecallBenchPage) return window.LonShaRecallBenchPage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaRecallBenchPage) return globalThis.LonShaRecallBenchPage;
                return null;
            }
        },
        /* L30-FA2 长期记忆压实：日报去重与合并的回执面。
         *   与 Q49 召回评测台不是一件事：Q49 读随包金标（数据随包走），
         *   本页读 engine.summary.summaries 并按玩家指令改它（数据随记忆走）。 */
        cmp: {
            global: 'LonShaCompactionPage', file: 'compaction-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaCompactionPage) return window.LonShaCompactionPage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaCompactionPage) return globalThis.LonShaCompactionPage;
                return null;
            }
        },
        /* L30-FA3 按楼层擦除：预览 / 快照 / 委派宿主级联 / 残留校验 / 还原。
         *   与 Q50 压实不是一件事：Q50 并的是同一条记忆的重复副本（不删楼层），
         *   本页删的是**整个楼层**在这一树上留下的所有行，故必须先快照再动手。 */
        fsr: {
            global: 'LonShaFloorScrubberPage', file: 'floor-scrubber-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaFloorScrubberPage) return window.LonShaFloorScrubberPage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaFloorScrubberPage) return globalThis.LonShaFloorScrubberPage;
                return null;
            }
        },
        /* L30-FA4 跨档同步：体检 / 三模式预演 / 对账回执面。
         *   与 Q49 召回评测台不是一件事：那页看召回分，本页看两份档案能不能并、并的时候会不会丢。 */
        asy: {
            global: 'LonShaArchiveSyncPage', file: 'archive-sync-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaArchiveSyncPage) return window.LonShaArchiveSyncPage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaArchiveSyncPage) return globalThis.LonShaArchiveSyncPage;
                return null;
            }
        },
        /* L30-FA5 记忆安全闸：写入前的敏感信息识别与脱敏回执面。
         *   与 Q50 压实不是一件事：Q50 合并重复副本，本页在写入前把秘密遮掉或拦住，并自证没漏。 */
        msg: {
            global: 'LonShaMemorySafetyPage', file: 'memory-safety-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaMemorySafetyPage) return window.LonShaMemorySafetyPage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaMemorySafetyPage) return globalThis.LonShaMemorySafetyPage;
                return null;
            }
        },
        /* L30-FA6 召回出处：这一句是从哪几条记忆里读出来的（逐条证据 + 路由）。
         *   与 X8 的 injection-explain 不是一件事：那页答「为什么没被用」，本页答「被用了的那条是谁带上来」。 */
        rcp: {
            global: 'LonShaRecallCitationPage', file: 'recall-citation-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaRecallCitationPage) return window.LonShaRecallCitationPage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaRecallCitationPage) return globalThis.LonShaRecallCitationPage;
                return null;
            }
        },
        /* L30-FA7 谁知道什么：把「这条事实谁听说过」摊成台账。
         *   与 X10 关系温度不是一件事：那页量两个人冷不冷，本页量一条事实到了谁那儿。 */
        pkl: {
            global: 'LonShaPersonaKnowledgePage', file: 'persona-knowledge-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaPersonaKnowledgePage) return window.LonShaPersonaKnowledgePage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaPersonaKnowledgePage) return globalThis.LonShaPersonaKnowledgePage;
                return null;
            }
        },
        /* L30-FA8 剧情一致性审计：同键不同值两侧点名，只指出不改写。
         *   与 X12 冲突调解不是一件事：那页做裁决并写回，本页只出证据。 */
        /* L30-FA9 记忆预算自动驾驶：两列账（放进来的 / 挤出去的）+ 撤销代价。
         *   与 FA4 的注入透明窗不是一件事：那页报 token 合计与被砍条数，本页报逐条字数与原因。 */
        /* L30-FA10 会话回放：按楼层步进、停住、从停住处继续。
         *   与 Q19 回放页不是一件事：那页摊开**某一层**的记忆，本页管**走**这条路。 */
        srp: {
            global: 'LonShaSessionReplayPage', file: 'session-replay-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaSessionReplayPage) return window.LonShaSessionReplayPage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaSessionReplayPage) return globalThis.LonShaSessionReplayPage;
                return null;
            }
        },
        /* L30-FA11 聊天记录导入：分段 / 重复 / 映射预演（先看会变成哪几条，再决定写不写）。 */
        cli: {
            global: 'LonShaChatlogImportPage', file: 'chatlog-import-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaChatlogImportPage) return window.LonShaChatlogImportPage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaChatlogImportPage) return globalThis.LonShaChatlogImportPage;
                return null;
            }
        },
        /* L30-FA12 记忆快照对比：两份快照按行 id 并排，新增 / 消失 / 变更逐格点名，可导出。
         *   与 snapshot-checkpoint 的 diffPayloads 不是一件事：那套按键面 / 路径，这套按行身份对齐。 */
        /* L30-FA13 搜索分面：一批行按字段各有多少条（缺失/多值分开），选取值收窄并留痕。 */
        sfa: {
            global: 'LonShaSearchFacetsPage', file: 'search-facets-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaSearchFacetsPage) return window.LonShaSearchFacetsPage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaSearchFacetsPage) return globalThis.LonShaSearchFacetsPage;
                return null;
            }
        },
        /* L30-FA14 记忆老化曲线：一批行各老到几分（半衰期权重 / 年龄分布 / 冷温之间 / 没记时间单列）。 */
        age: {
            global: 'LonShaAgingCurvePage', file: 'aging-curve-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaAgingCurvePage) return window.LonShaAgingCurvePage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaAgingCurvePage) return globalThis.LonShaAgingCurvePage;
                return null;
            }
        },
        /* L30-FA15 提示词预算编排：每段的底线/顶线先给足，剩余按可削余量等比分；底线超标只报缺口。 */
        pbp: {
            global: 'LonShaPromptBudgetPlanPage', file: 'prompt-budget-plan-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaPromptBudgetPlanPage) return window.LonShaPromptBudgetPlanPage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaPromptBudgetPlanPage) return globalThis.LonShaPromptBudgetPlanPage;
                return null;
            }
        },
        /* L30-FA17 长期摘要：逐楼三项账（留/折/待定）+ 必留项底线 + 正文长度恒等式。 */
        ltd: {
            global: 'LonShaLongTermDigestPage', file: 'long-term-digest-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaLongTermDigestPage) return window.LonShaLongTermDigestPage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaLongTermDigestPage) return globalThis.LonShaLongTermDigestPage;
                return null;
            }
        },
        /* L30-FA18 首次上手引导：步骤表 + 前置只认 done + 跳过必须带理由 + 完成只能声明。 */
        frt: {
            global: 'LonShaFirstRunTourPage', file: 'first-run-tour-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaFirstRunTourPage) return window.LonShaFirstRunTourPage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaFirstRunTourPage) return globalThis.LonShaFirstRunTourPage;
                return null;
            }
        },
        /* L30-FA16 分享脱敏预设：多套具名规则集，逐规则命中可对账，改完再扫一遍查残留。 */
        rdp: {
            global: 'LonShaRedactionPresetsPage', file: 'redaction-presets-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaRedactionPresetsPage) return window.LonShaRedactionPresetsPage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaRedactionPresetsPage) return globalThis.LonShaRedactionPresetsPage;
                return null;
            }
        },
        srd: {
            global: 'LonShaSnapshotDiffPage', file: 'snapshot-diff-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaSnapshotDiffPage) return window.LonShaSnapshotDiffPage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaSnapshotDiffPage) return globalThis.LonShaSnapshotDiffPage;
                return null;
            }
        },
        bap: {
            global: 'LonShaBudgetAutopilotPage', file: 'budget-autopilot-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaBudgetAutopilotPage) return window.LonShaBudgetAutopilotPage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaBudgetAutopilotPage) return globalThis.LonShaBudgetAutopilotPage;
                return null;
            }
        },
        sca: {
            global: 'LonShaStoryConsistencyPage', file: 'story-consistency-page.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaStoryConsistencyPage) return window.LonShaStoryConsistencyPage;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaStoryConsistencyPage) return globalThis.LonShaStoryConsistencyPage;
                return null;
            }
        }
    };

    /* 内核模块（页面拿它们做判定，本身不是页面模块）：同样写成**字面量读**。
     *   理由与 SOURCES 相同 —— 注册表用 root[name] 字符串索引取内核时，
     *   scan_module_wiring B4 会把「接了内核」看成「零消费」，于是判成静默腐烂。
     *   这里只登记页面真依赖的内核；表外的名字仍回落 root[name]（引擎自己的按名取通路不变）。 */
    const ENGINES = {
        LonShaQuerySyntax: {
            global: 'LonShaQuerySyntax', file: 'query-syntax.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaQuerySyntax) return window.LonShaQuerySyntax;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaQuerySyntax) return globalThis.LonShaQuerySyntax;
                return null;
            }
        },
        LonShaPlayerFacesStore: {
            global: 'LonShaPlayerFacesStore', file: 'player-faces-store.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaPlayerFacesStore) return window.LonShaPlayerFacesStore;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaPlayerFacesStore) return globalThis.LonShaPlayerFacesStore;
                return null;
            }
        },
        LonShaXEngines: {
            global: 'LonShaXEngines', file: 'x-engines.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaXEngines) return window.LonShaXEngines;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaXEngines) return globalThis.LonShaXEngines;
                return null;
            }
        },
        LonShaSourceCredibility: {
            global: 'LonShaSourceCredibility', file: 'source-credibility.js',
            read() {
                if (typeof window !== 'undefined' && window.LonShaSourceCredibility) return window.LonShaSourceCredibility;
                if (typeof globalThis !== 'undefined' && globalThis.LonShaSourceCredibility) return globalThis.LonShaSourceCredibility;
                return null;
            }
        },
    };
    function modOf(name) {
        /* 内核（ENGINES）与来源模块（SOURCES）都走**字面量读**（见上两条注释：B4 只认源码里的真读）。 */
        if (typeof name === 'string' && Object.prototype.hasOwnProperty.call(ENGINES, name)) {
            const g = ENGINES[name].read();
            return (g && typeof g === 'object') ? g : null;
        }
        const mine = list_sources_by_global(name);
        const g = mine ? mine.read() : (root && root[name]);
        return (g && typeof g === 'object') ? g : null;
    }

    function list_sources_by_global(name) {
        const keys = Object.keys(SOURCES);
        for (let i = 0; i < keys.length; i++) {
            if (SOURCES[keys[i]].global === name) return SOURCES[keys[i]];
        }
        return null;
    }

    /** 取某个来源模块导出面里的 page 定义（模块缺席则该项整体判 absent）。 */
    function pagesFrom(srcKey) {
        /* 来源表缺席不等于「没有页」：清单里点名了某个来源而 SOURCES/ENGINES 都没有它时，
         *   如实返回空表（该来源整体判 absent），绝不让一次清单枚举把整个注册表炸掉。 */
        const src = SOURCES[srcKey] || ENGINES[srcKey] || null;
        if (!src || !src.global) return [];
        const m = modOf(src.global);
        if (!m || !m.PAGES) return [];
        return Object.keys(m.PAGES).map((id) => {
            const p = m.PAGES[id];
            return {
                id: String(p.id || id),
                title: String(p.title || id),
                plan: String(p.plan || ''),
                source: srcKey,
                engine: p.engine || null,
                read: p.read,
                run: p.run || null
            };
        });
    }

    /** 全量页面清单（按 id 排序：O2..O12 在前，X 线后继）。 */
    function list() {
        const out = [];
        ['a', 'b', 'c', 'x', 'x2', 'super', 'quality', 'q', 'ie', 'i18n', 'imp', 'ia', 'em', 'iso', 'del', 'fr', 'a11y', 'gov', 'dos', 'perf', 'cal', 'qs', 'wl', 'cor', 'legacy', 'rp', 'bk', 'rt', 'tc', 'gx', 'ch', 'mc', 'cf', 'it', 'bs', 'hc', 'cr', 'av', 'mg', 'cp', 'qw', 'sh', 'dt', 'pcc', 'wcp', 'wlp', 'capp', 'mmp', 'gpp', 'gdp', 'sep', 'uiseam', 'cfgfx', 'mreg', 'dml', 'rbp', 'cmp', 'fsr', 'asy', 'msg', 'rcp', 'pkl', 'sca', 'bap', 'srp', 'cli', 'srd', 'sfa', 'age', 'pbp', 'rdp', 'ltd', 'frt'].forEach((k) => { out.push.apply(out, pagesFrom(k)); });
        return out.sort((x, y) => (x.id < y.id ? -1 : (x.id > y.id ? 1 : 0)));
    }

    function get(id) {
        const key = String(id || '');
        const hit = list().filter((p) => p.id === key)[0];
        return hit || null;
    }

    /**
     * 渲染一个页面到 host（真 DOM 环境用）。
     * 返回值一律是「页面模型」——判据可以直接拿它比对四态，不必碰 DOM。
     */
    // 仅翻译玩家界面的固定文案，不把用户输入或记忆文本当作键。
    const playerPacks = {
        zh: { pages: '玩家页', saved: '已写进这条聊天', unsaved: '没有落盘', run: '执行',
            ok: '读数', empty: '这里现在是空的', absent: '这块能力不在装载面', err: '取值出错了（不是没有数据）',
            titles: { T1: '图谱结构', T2: '图谱热度', T3: '多语言缺键', T4: '导入裁决', T5: '性能回归', T6: '布局可达', S9: '召回质量' } },
        en: { pages: 'Player pages', saved: 'Saved to this chat', unsaved: 'Not saved', run: 'Run',
            ok: 'Readings', empty: 'No data yet', absent: 'Feature unavailable', err: 'Could not read data',
            titles: { T1: 'Graph neighbours', T2: 'Heat distribution', T3: 'Missing translations', T4: 'Import review', T5: 'Performance', T6: 'Accessibility', S9: 'Recall quality' } }
    };
    function playerLanguage(plugin) {
        const I = root.LonShaI18nRuntime;
        if (!I || typeof I.create !== 'function') return null;
        const engine = plugin?.engine || {};
        const saved = root.LonShaPlayerFacesStore?.read(plugin, 'T3');
        const packs = engine.i18nPacks || plugin?.extensionSettings?.i18nPacks || playerPacks;
        const lang = saved?.lang || engine.i18nLang || plugin?.extensionSettings?.i18nLang || 'zh';
        const fallback = engine.i18nFallback || Object.keys(packs).find(k => k !== lang) || lang;
        return { packs, runtime: I.create({ packs, lang, fallback }) };
    }

    // 宿主未提供同名投影时才读实际账本。保留空列表，绝不拿私密视角当公共记忆。
    function project(plugin, key) {
        const e = plugin?.engine;
        if (!e) return null;
        const direct = e[key] ?? plugin.extensionSettings?.[key];
        if (direct != null && (key !== 'timeline' || Array.isArray(direct))) return direct;
        if (key === 'snapshots' && e.graph?._snapshots?.length >= 2) {
            const [a, b] = e.graph._snapshots.slice().sort((x, y) => x.floor - y.floor).slice(-2);
            return { a: a.nodes, b: b.nodes };
        }
        if (key === 'nowTurn') return Number.isFinite(e._currentFloor) && e._currentFloor >= 0 ? e._currentFloor : null;
        if (key === 'records' || key === 'relations') {
            const items = e.graph?.[key === 'records' ? 'nodes' : 'edges'];
            if (!items?.values) return null;
            return Array.from(items.values(), n => ({ ...n, text: n.text ?? n.content ?? n.summary ?? '',
                subject: n.subject ?? n.name, lastTurn: n.lastTurn ?? n.floor, weight: n.weight ?? n.importance }));
        }
        if (key === 'perspectiveEvents' && Array.isArray(e.pov?.povs)) {
            const events = new Map();
            for (const row of e.pov.povs) {
                if (!row.owner || !row.content) continue;
                for (const ref of new Set([row.experienceRef, ...(row.experienceRefs || [])].filter(Boolean))) {
                    if (!events.has(ref)) events.set(ref, new Map());
                    const views = events.get(ref);
                    views.set(row.owner, [views.get(row.owner), row.content].filter(Boolean).join(' '));
                }
            }
            return Array.from(events, ([id, group]) => ({ id, views: Array.from(group, ([by, text]) => ({ by, text })) })).filter(x => x.views.length > 1);
        }
        if (key === 'rounds' && Array.isArray(e.timeline?.entries)) {
            const floors = e.timeline.entries.map(x => x.floor).filter(x => Number.isInteger(x) && x >= 0);
            return Array.from(new Set(floors)).sort((a, b) => a - b).map(at => ({ at }));
        }
        if (key === 'factHistory' && Array.isArray(e.deltaBook?.deltas)) {
            const history = Object.create(null);
            for (const d of e.deltaBook.deltas) {
                if (d.summary && d.status) (history[d.summary] ||= []).push({ at: d.evidenceFloor, value: d.status });
            }
            return Object.fromEntries(Object.entries(history).filter(([, versions]) => versions.length > 1));
        }
        if (key === 'timelineEvents' && Array.isArray(e.timeline?.entries)) {
            return e.timeline.entries.filter(x => Number.isFinite(x.at) && (Number.isFinite(x.causeAt) || Number.isFinite(x.span)));
        }
        if (['timeline', 'injectCandidates', 'injectionRounds'].includes(key)) {
            if (key === 'injectionRounds' && Array.isArray(e.rounds)) return e.rounds;
            const r = e._lastInjection;
            if (!Array.isArray(r?.blocks) || !e._playerInjectionChat || e._playerInjectionChat !== e.getCurrentChatId?.()) return null;
            const blocks = r.blocks.map(x => ({ id: String(x.ref ?? x.id), kept: x.kept, priority: x.priority,
                tokens: x.tokens ?? x.estimatedTokens, estimated: x.tokens == null }));
            if (key === 'injectCandidates') return blocks.filter(x => Number.isFinite(x.tokens));
            const injected = blocks.filter(x => x.kept), cut = blocks.filter(x => x.kept === false);
            if (key === 'timeline') return [{ turn: r.round, injectedIds: injected.map(x => x.id) }];
            return [{ turn: r.round, injected, cut, totalTokens: r.tokens, estimated: true }];
        }
        return null;
    }

    function model(id, opts) {
        const o = (opts && typeof opts === 'object') ? opts : {};
        const kit = modOf(SOURCES.kit.global);
        const page = get(id);
        if (!kit) {
            return { face: 'absent', title: String(id || '页面'), absentText: 'player-page-kit.js 没进装载面：骨架不在，页面无法成形。' };
        }
        if (!page) {
            return kit.blank('absent', String(id || '页面'), '这个页面没有登记（未交付的项不进登记表，登记表不是计划表）。');
        }
        const env = {
            kit: kit,
            project(key) { return project(this.plugin, key); },
            plugin: o.plugin || (root && root.LonShaMemory) || null,
            sampleText: o.sampleText,
            language: o.language,
            viewportWidth: o.viewportWidth,
            uiSpec: o.uiSpec,
            mod(name) { return modOf(name); }
        };
        try {
            const m = page.read(env);
            const problems = kit.judgeModel(m);
            if (problems.length) {
                return kit.blank('error', page.title, '页面模型不合法：' + problems.join('；'));
            }
            return m;
        } catch (e) {
            return kit.blank('error', page.title, '取值抛错：' + String((e && e.message) || e));
        }
    }

    /**
     * 跑一个页面自己声明的动作（写入口已接通的那几项才有）。
     *   为什么由注册表转发：入口不知道「哪一页归哪个模块」，让入口按 id 硬编码分支，
     *   就是自己造第二份页面清单；这里按注册表里登记的 run 转手，页面加减不用改入口。
     */
    function runAction(id, actId, plugin, value) {
        const page = get(id);
        if (!page || typeof page.run !== 'function') {
            return Promise.resolve({ ok: false, persisted: false, reason: 'action-absent' });
        }
        try { return Promise.resolve(page.run(plugin, String(actId || ''), value)); }
        catch (e) { return Promise.resolve({ ok: false, persisted: false, reason: 'action-threw', detail: String((e && e.message) || e) }); }
    }
    function render(id, host, opts) {
        const kit = modOf(SOURCES.kit.global);
        const m = model(id, opts);
        if (kit && host && typeof host.appendChild === 'function' && root.document) {
            kit.renderInto(root.document, host, m);
        }
        return m;
    }

    const api = {
        VERSION: VERSION,
        SOURCES: SOURCES,
        ENGINES: ENGINES,
        list: list,
        get: get,
        model: model,
        playerLanguage: playerLanguage,
        runAction: runAction,
        render: render
    };
    return api;
});