/* ============================================================
 * cognitive-horizon-bucket-filter.js
 * [v3.454.0 · STBME 仿生认知边界四桶动态过滤与防全知封口引擎]
 *
 * 核心机制（解决大模型全知透视、隔空读心、出戏剧透问题）：
 * 1. 认知四桶动态分流 (Cognitive 4-Bucket Filter):
 *    - DIRECT_LIVED (第一桶: 主观亲历): 角色亲历事实或内心感受，以个人视角注入
 *    - SHARED_SCENE (第二桶: 现场共历/公理): 现场共同发生或常识公理，安全注入
 *    - RUMOR_UNVERIFIED (第三桶: 道听途说/传闻): 间接转述/误信，附加传闻前缀，严禁下确凿结论
 *    - EMBARGO_SILENT (第四桶: 认知禁区): 不在场/未被告知的秘密事实，物理级切断 (0 Token 禁运)
 *
 * 2. 空间隔断感知衰减 (Spatial Attenuation):
 *    - 屏风后、隔壁、角落的交谈，自动降噪并截断为断续碎词
 *
 * 3. 防全知指令封口锁 (Anti-Omniscience Prompt Seal):
 *    - 首尾注入绝对防御指令，限制大模型以角色身份认知作答，面对未知保持困惑
 * ============================================================ */
(function (root, factory) {
  if (typeof define === 'function' && define.amd) {
    define([], factory);
  } else if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.LonShaCognitiveHorizonFilter = factory();
  }
}(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const BUCKETS = Object.freeze({
    DIRECT_LIVED: 'DIRECT_LIVED',       // 第一桶：亲历私知
    SHARED_SCENE: 'SHARED_SCENE',       // 第二桶：现场共历/世界共识
    RUMOR_UNVERIFIED: 'RUMOR_UNVERIFIED', // 第三桶：道听途说/未证实
    EMBARGO_SILENT: 'EMBARGO_SILENT'    // 第四桶：认知禁区/绝对静默
  });

  const audienceFields = ['owner', 'character', 'subject', 'scope', 'knownBy', 'clearanceLevel', 'circleId', 'circle', 'whisperWith', 'isRumor', 'unverified', 'via', 'lived', 'audienceConflict'];
  // Empty values declare nothing (the classifier already reads them as absent). The extractor
  // writes scope objective (public) or pov (private to owner); map both onto the reader scopes.
  function audienceOf(row) {
    const out = {};
    for (const k of audienceFields) {
      const v = row?.[k];
      if (v !== undefined && v !== null && v !== '') out[k] = Array.isArray(v) ? v.slice() : v;
    }
    if (out.scope === 'objective') out.scope = 'world';
    else if (out.scope === 'pov' && (out.owner || out.character)) out.scope = 'character';
    return out;
  }
  // RubyPhone keeps its own copy and cannot re-check readers later, so private rows stay home.
  function shareableExtract(extracted) {
    if (!extracted || typeof extracted !== 'object') return {};
    const open = r => { if (!r || typeof r !== 'object') return typeof r === 'string'; const a = audienceOf(r); if (a.scope === 'world') delete a.scope; return !Object.keys(a).length; };
    const out = { ...extracted };
    delete out.pov_memories; delete out.secrets; delete out.knowledge_changes;
    if (Array.isArray(out.events)) out.events = out.events.filter(open);
    if (Array.isArray(out.cse_states)) out.cse_states = out.cse_states.filter(s => s?.visibility !== 'private');
    return out;
  }
  // One body can arrive with two declarations. Never resolve a disagreement by widening access.
  function commonAudience(a, b) {
    const left = audienceOf(a), right = audienceOf(b);
    if (!Object.keys(left).length) return right;
    if (!Object.keys(right).length || JSON.stringify(left) === JSON.stringify(right)) return left;
    return { audienceConflict: true };
  }

  function _cleanStr(s) {
    return typeof s === 'string' ? s.trim() : '';
  }

  /**
   * 将单条事实/记忆按活跃发言角色与在场角色进行四桶划分
   * @param {Object} memory 记忆项
   * @param {string} activeCharacter 当前酒馆活跃互动角色 (聚焦发言者)
   * @param {Array<string>} [inSceneCharacters] 当前在场角色名单
   */
  function classifyCognitiveBucket(memory, activeCharacter, inSceneCharacters) {
    if (!memory || typeof memory !== 'object') {
      return { bucket: BUCKETS.EMBARGO_SILENT, reason: 'invalid-memory' };
    }

    if (memory.audienceConflict) return { bucket: BUCKETS.EMBARGO_SILENT, reason: 'conflicting-audience' };
    const speaker = _cleanStr(activeCharacter);
    const owner = _cleanStr(memory.owner) || _cleanStr(memory.character);
    const scope = _cleanStr(memory.scope || '').toLowerCase();
    const source = _cleanStr(memory.source || '').toLowerCase();
    const isRumor = Boolean(memory.isRumor || memory.unverified || memory.via === 'rumor' || scope === 'rumor');
    const knownBy = Array.isArray(memory.knownBy) ? memory.knownBy.map(_cleanStr).filter(Boolean) : (owner ? [owner] : []);

    const attributed = Boolean(owner || _cleanStr(memory.subject) || Array.isArray(memory.knownBy));
    // 来源标签只描述存放位置，不能覆盖显式归属或把传闻升级为事实。
    if (!attributed && !isRumor && (scope === 'world' || (!scope && (source === 'worldprogress' || source === 'timeline')))) {
      return { bucket: BUCKETS.SHARED_SCENE, reason: 'world-common-ground' };
    }

    // 2. 传闻与道听途说：若角色听说过，归入 RUMOR_UNVERIFIED；否则禁运
    if (isRumor) {
      if (speaker && knownBy.includes(speaker)) {
        return { bucket: BUCKETS.RUMOR_UNVERIFIED, reason: 'unverified-hearsay' };
      }
      return { bucket: BUCKETS.EMBARGO_SILENT, reason: 'rumor-unheard-by-speaker' };
    }

    // 3. 亲身经历判定 (DIRECT_LIVED)：所有者或亲历者就是当前活跃角色
    if (speaker && (owner === speaker || (memory.lived && knownBy.includes(speaker)))) {
      return { bucket: BUCKETS.DIRECT_LIVED, reason: 'direct-lived-experience' };
    }

    // shared 是记忆产生时的范围；现在与知情者同场不是当时目击的证据。
    if (scope === 'shared' && speaker && knownBy.includes(speaker)) {
      return { bucket: BUCKETS.SHARED_SCENE, reason: 'shared-in-scene-witness' };
    }

    // 5. 间接听说或转述
    if (speaker && knownBy.includes(speaker)) {
      return { bucket: BUCKETS.RUMOR_UNVERIFIED, reason: 'secondhand-knowledge' };
    }

    /* [v3.459.0 · 真实缺陷修复] 「未声明归属」不得当作「禁区」。
     *   修前第 6 条把所有走不到上面分支的记忆一律 Fail-Closed 归入 EMBARGO_SILENT，
     *   而上面每个分支都以「该条带 owner / character / scope / knownBy」为前提。
     *   于是宿主管线里大量的匿名叙事记忆（卷摘要、书摘要、BM25 命中、悬念簿、
     *   节日提示、worldprogress …）全部被判成认知禁区 ——
     *   这些条目本就没有「谁的秘密」这层语义，它们正是剧情共同基线。
     *   实测后果不是「少注入一条」，而是 engine-injection-pipeline 里
     *   recalled = [...directLived, ...sharedScene, ...rumorUnverified] 之后
     *   if (!recalled?.length) return '' 让整段注入被清空：
     *   只要宿主给了 activeChar（正常运行时恒成立），匿名记忆占比高的场合
     *   就会得到空注入 —— 静默失效，面板上还显示「已注入」。
     *   判据面：l16_omniscience_ban 的负控制全部显式声明了 owner/knownBy，
     *   故本条修复不放宽既有断言（禁区仍只对「已声明私密」生效）。
     *   口径：Fail-Closed 的正确含义是「已声明归属但发言者不在知情圈 ⇒ 禁运」，
     *   而不是「没写归属 ⇒ 谁也不许看」。 */
    const declaresOwnership = attributed || Boolean(scope || isRumor);
    if (!declaresOwnership) {
      return { bucket: BUCKETS.SHARED_SCENE, reason: 'unattributed-shared-baseline' };
    }
    // 6. 已声明归属但发言者不在知情范围、或未在场：Fail-Closed 归入禁区
    return { bucket: BUCKETS.EMBARGO_SILENT, reason: 'off-limits-cognitive-embargo' };
  }

  /**
   * 认知分流过滤器
   * @param {Array<Object>} memories 候选记忆
   * @param {string} activeCharacter 当前发言角色
   * @param {Array<string>} [inSceneCharacters] 在场角色
   */
  function filterAndPartitionCognitiveHorizon(memories, activeCharacter, inSceneCharacters) {
    if (!Array.isArray(memories)) {
      return {
        directLived: [],
        sharedScene: [],
        rumorUnverified: [],
        embargoSilent: [],
        stats: { total: 0, direct: 0, shared: 0, rumor: 0, embargoed: 0 }
      };
    }

    const directLived = [];
    const sharedScene = [];
    const rumorUnverified = [];
    const embargoSilent = [];

    for (const mem of memories) {
      const { bucket, reason } = classifyCognitiveBucket(mem, activeCharacter, inSceneCharacters);
      if (bucket === BUCKETS.DIRECT_LIVED) {
        directLived.push(mem);
      } else if (bucket === BUCKETS.SHARED_SCENE) {
        sharedScene.push(mem);
      } else if (bucket === BUCKETS.RUMOR_UNVERIFIED) {
        const text = mem.text || mem.content || mem.statement || '';
        const rumorItem = Object.assign({}, mem, {
          text: `[传闻/道听途说·未证实] ${text}`,
          isCognitiveRumor: true
        });
        rumorUnverified.push(rumorItem);
      } else {
        embargoSilent.push({ memory: mem, reason });
      }
    }

    return {
      directLived,
      sharedScene,
      rumorUnverified,
      embargoSilent,
      stats: {
        total: memories.length,
        direct: directLived.length,
        shared: sharedScene.length,
        rumor: rumorUnverified.length,
        embargoed: embargoSilent.length
      }
    };
  }

  /**
   * 构造注入提示词中的防全知封口锁指令
   */
  function buildAntiOmniscienceSealHeader(activeCharacter) {
    const charName = _cleanStr(activeCharacter) || '当前发言角色';
    return [
      `〔全知禁令与视界隔离｜聚焦角色：${charName}〕`,
      `1. 认知界限铁律：你只能基于【主观亲历】与【现场事实】进行对话与情绪反应；严禁展现任何未卜先知的上帝全知视角。`,
      `2. 传闻与未经证实信息：对于标记为【传闻/道听途说】的内容，绝对禁止将其当作既成事实下结论，必须表现出怀疑、求证或不确定。`,
      `3. 面对未知保持纯真：凡未在当前视界中提及的人、事、隐秘背景或他人内心所想，你必须如实展现困惑、不知情或保持角色防备，严禁隔空读心与主动戳破。`,
      `〔视界隔离封口结束〕`
    ].join('\n');
  }

  return {
    VERSION: '3.454.0',
    BUCKETS, audienceOf, commonAudience, shareableExtract,
    classifyCognitiveBucket,
    filterAndPartitionCognitiveHorizon,
    buildAntiOmniscienceSealHeader
  };
}));
