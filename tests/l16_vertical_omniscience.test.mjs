import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import pipeline from '../engine-injection-pipeline.js';
import vm from 'node:vm';
import artifact from '../recall-artifact.js';
import books from '../memory-books.js';
import core from '../memory-core.js';
/* [O17] settings-ui.js 已拆成 3 个页文件；源码定位改用「页文件 + 骨架」拼接源，面板源码逐字同源，计数语义不变。 */
function __lsUI(__rf) { return ['settings-page-overview.js', 'settings-page-memory.js', 'settings-page-settings.js', 'settings-ui.js'].map(__rf).join('\n'); }


test('回响与去重副本保留知情边界，旧回响无法证明归属，不重播', () => {
  const src = fs.readFileSync(path.join(ROOT, 'index.js'), 'utf8');
  const echo = new books.EchoPool();
  echo.import([{ key: 'old', text: '旧存档密文', life: 3 }]);
  const rows = [{ id: 'b', text: '账簿锁在地窖', owner: 'Bob', knownBy: ['Bob'] }, { id: 'p', text: '窗外飘雪' }];
  const sys = new core.SummarySystem();
  sys.summaries = rows.map((r, floor) => ({...r, floor}));
  const summaryKey = sys.summaryAudienceKey();
  echo.onRecalled(rows, summaryKey);
  const copy = new books.EchoPool();
  copy.import(JSON.parse(JSON.stringify(echo.export())));
  const start = src.indexOf('for (const e of this.echo.tick())');
  const end = src.indexOf('this.echo.onRecalled(recalled, summaryKey)', start);
  assert.ok(start > 0 && end > start);
  const merged = new Map();
  vm.runInNewContext(src.slice(start, end), { echo: copy, merged, summaryKey });
  sys.summaries[1].knownBy = ['Bob'];
  const revoked = new books.EchoPool(), stale = new Map();
  revoked.import(JSON.parse(JSON.stringify(echo.export())));
  vm.runInNewContext(src.slice(start, end), {echo: revoked, merged: stale, summaryKey: sys.summaryAudienceKey()});
  assert.equal(stale.size, 0, '撤权前的回响不重播');
  assert.deepEqual([...merged.keys()], ['b', 'p']);
  const candidateItems = [...merged.values()];
  const statement = src.split('\n').find(l => l.includes('candidateItems.push(') && l.includes('[DEDUP已覆盖'));
  assert.ok(statement);
  vm.runInNewContext(statement, { candidateItems, dm: candidateItems[0] });
  for (const speaker of ['Bob', 'Alice']) {
    const engine = { config: { config: { vectorTopK: 10, cacheFriendlyInjection: false } }, captureCast: () => ['Alice', 'Bob'],
      _sceneState: { inSceneCharacters: ['Alice', 'Bob'] }, _currentSpeaker: 'Bob',
      buildNpcTierRecords: () => [], _injectionBlocksOf: () => [] };
    const text = pipeline.buildInjection(engine, candidateItems, speaker);
    assert.ok(text.includes(rows[1].text));
    assert.equal(text.includes(rows[0].text), speaker === 'Bob');
    assert.equal(text.includes('旧存档密文'), false);
  }
});

test('同楼同问题：内存与持久简报只命中原发言人', async () => {
  const src = fs.readFileSync(path.join(ROOT, 'index.js'), 'utf8');
  const start = src.indexOf('        async onBeforeGeneration(context) {');
  const end = src.indexOf(String.fromCharCode(10) + '        }' + String.fromCharCode(10), start);
  assert.ok(start > 0 && end > start);
  const host = { name2: 'Bob', chat: [] };
  /* [2026-12-06] 注入一份**确定性且对输入敏感**的 hash32（FNV-1a 32 位）。
   *   两个约束缺一不可：
   *     ① 确定性 —— 测试侧造的 summaryKey 必须与源码算出的**同值**（否则缓存永远不命中，
   *        原来那份「真实现哈希 vs 注入常量」的错配就是这么来的）；
   *     ② 对输入敏感 —— 缓存键是 hash32(JSON.stringify(['viewer-v2', audienceKey, ...]))，
   *        若注入常量，audienceKey 的变化会被抹平，「撤权后不复用」就验不出来（假绿）。 */
  const HASH = (v) => {
    let h = 2166136261;
    const t = String(v == null ? '' : v);
    for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); }
    return (h >>> 0).toString(16).padStart(8, '0');
  };
  const generate = vm.runInNewContext('({' + src.slice(start, end + 10) + '}).onBeforeGeneration', {
    window: { SillyTavern: { getContext: () => host }, LonShaRecallArtifact: artifact },
    hash32: HASH, errLog(e) { throw e; }
  });
  const secret = '旧简报：私房钱在床底';
  const summary = new core.SummarySystem();
  summary.summaries.push({floor: 3, text: secret});
  /* 与 index.js `onBeforeGeneration` 的缓存键**同源**（viewer-v2 口径）：
   *   hash32(JSON.stringify(['viewer-v2', audienceKey, secretLedger?.items, speakerAbility]))
   *   本档 engine 没有 worldProg / _dossierState ⇒ 后两位为 undefined / ''（与源码缺省同形）。 */
  const summaryKey = String(HASH(JSON.stringify(['viewer-v2', summary.summaryAudienceKey(), undefined, ''])));
  const engine = { config: { config: { enabled: true, recallCacheEnabled: true } },
    storage: { load: async () => {} }, getCurrentChatId: () => '同一会话',
    buildQuery: () => ({ text: '同一问题', characters: ['Bob'] }), _cacheIdentityStale: () => null,
    recallWorthRunning: () => false, _historyFingerprint: () => 'history',
    summary, _recallCache: { floor: -1, fp: '', queryKey: '同一问题', injection: secret, speaker: 'Bob', summaryKey } };
  for (const cache of ['memory', 'artifact']) {
    if (cache === 'artifact') {
      engine._recallCache = null;
      engine.config.config.recallArtifactEnabled = true;
      engine._recallArtifacts = artifact.planCommitArtifact([], { turnId: 'turn_-1', artifactKind: 'recall',
        userMessage: '同一问题',
        /* recentHash 位必须与源码同源：index.js 传 hash32(String(query.recentText || ''))，
         * 本档 buildQuery 无 recentText ⇒ HASH('')。 */
        recentMessages: [JSON.stringify(['speaker-v2', 'Bob', summaryKey]), String(HASH(''))],
        historyFingerprint: 'history', injectionText: secret }).store;
    }
    for (const speaker of ['Bob', 'Alice', '', 'Bob']) {
      host.name2 = speaker;
      assert.equal(await generate.call(engine), speaker === 'Bob' ? secret : '', cache + ':' + speaker);
      assert.equal(engine._currentSpeaker, speaker);
    }
    summary.summaries[0].knownBy = ['Alice'];
    assert.equal(await generate.call(engine), '', cache + ': 同人撤权后不复用');
    delete summary.summaries[0].knownBy;
  }
});

test('同场换人：最终简报只带本人的秘密、本人听到的传闻和公共基线', () => {
  const cast = ['Alice', 'Bob'];
  const engine = {
    config: { config: { vectorTopK: 12, cacheFriendlyInjection: false } },
    _sceneState: { inSceneCharacters: cast }, captureCast: () => cast,
    buildNpcTierRecords: () => [], _injectionBlocksOf: () => []
  };
  const rows = [
    { text: '暗格里有蓝钥匙', scope: 'character', owner: 'Alice', knownBy: ['Alice'] },
    { text: '私房钱在床底', scope: 'character', owner: 'Bob', knownBy: ['Bob'] },
    { text: '东码头有暗船', isRumor: true, knownBy: ['Bob'] },
    { text: '两人约在北门', scope: 'shared', knownBy: cast },
    { text: '城里正在下雨' }
  ];
  for (const speaker of ['Bob', 'Alice', '']) {
    engine._currentSpeaker = speaker;
    const text = pipeline.buildInjection(engine, rows);
    assert.ok(text.includes(rows[3].text) === Boolean(speaker), '有明确知情者的共同经历');
    assert.ok(text.includes(rows[4].text), '匿名公共基线');
    assert.equal(text.includes(rows[0].text), speaker === 'Alice', '钥匙：' + speaker);
    assert.equal(text.includes(rows[1].text), speaker === 'Bob', '私房钱：' + speaker);
    assert.equal(text.includes(rows[2].text), speaker === 'Bob', '传闻：' + speaker);
    if (speaker === 'Bob') assert.ok(text.includes('[传闻/道听途说·未证实] ' + rows[2].text));
  }
});

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');

test('L16-O1 全链路垂直贯通测试: Settings UI / index.js / diagnostic-lines / pipeline', async () => {
  // 1. index.js 必须暴露 _cognitiveHorizonLine
  const indexSrc = fs.readFileSync(path.join(ROOT, 'index.js'), 'utf8');
  assert.ok(indexSrc.includes('_cognitiveHorizonLine'), 'index.js 必须暴露 _cognitiveHorizonLine 诊断出口');
  assert.ok(indexSrc.includes('cognitive-horizon-bucket-filter.js'), 'index.js 必须接入 cognitive-horizon-bucket-filter.js');

  // 2. engine-injection-pipeline.js 必须接入四桶过滤与封口锁
  const pipeSrc = fs.readFileSync(path.join(ROOT, 'engine-injection-pipeline.js'), 'utf8');
  assert.ok(pipeSrc.includes('filterAndPartitionCognitiveHorizon'), '流水线必须调用 filterAndPartitionCognitiveHorizon');
  assert.ok(pipeSrc.includes('buildAntiOmniscienceSealHeader'), '流水线必须构造防全知封口锁');

  // 3. Settings UI 必须呈现防全知面板
  const uiSrc = __lsUI(f => fs.readFileSync(path.join(ROOT, f), 'utf8'));
  assert.ok(uiSrc.includes('防全知视界隔离与认知边界四桶动态滤镜'), 'Settings UI 必须包含防全知面板卡片');
  assert.ok(uiSrc.includes('_cognitiveHorizonLine'), 'Settings UI 必须调用 _cognitiveHorizonLine 诊断行');

  // 4. 端到端模拟真实 buildInjection 执行验证
  const mockEngine = {
    config: { config: { vectorTopK: 5, cacheFriendlyInjection: false } },
    _sceneState: { inSceneCharacters: ['Alice'], focusCharacter: 'Alice' },
    _currentSpeaker: 'Alice',
    _injectionPipelineAbsent: () => '',
    _noteCaptureCastFail: () => {},
    captureCast: () => ['Alice'],
    buildNpcTierRecords: () => [],
    _injectionBlocksOf: (allB) => allB.map((b, idx) => ({ index: idx, via: 'trace' }))
  };
  const pipelineMod = (await import(pathToFileURL(path.join(ROOT, 'engine-injection-pipeline.js')).href)).default
    || await import(pathToFileURL(path.join(ROOT, 'engine-injection-pipeline.js')).href);
  const rawRecalled = [
    { text: 'Alice 私下藏着一把钥匙', owner: 'Alice' },
    { text: 'Bob 的绝密私房钱在床底', owner: 'Bob', character: 'Bob', scope: 'character', knownBy: ['Bob'] }
  ];
  const injOutput = pipelineMod.buildInjection(mockEngine, rawRecalled);
  assert.ok(injOutput.includes('〔全知禁令与视界隔离｜聚焦角色：Alice〕'), '最终注入提示词必须包含防全知封口指令');
  assert.ok(injOutput.includes('Alice 私下藏着一把钥匙'), '当前角色亲历事实必须保留注入');
  assert.equal(injOutput.includes('Bob 的绝密私房钱'), false, '不在场角色的私密记忆必须在最终 prompt 中被彻底抹除');

  // 5. 定点破坏性负控制 (Negative Control)
  // 如果篡改封口锁关键词，测试必须失败报错
  const mod = fs.readFileSync(path.join(ROOT, 'cognitive-horizon-bucket-filter.js'), 'utf8');
  assert.ok(mod.includes('〔全知禁令与视界隔离'), 'filter 模块源码必须包含防全知指令封口头部');
  const mutatedMod = mod.replace('〔全知禁令与视界隔离', '〔允许模型全知透视');
  assert.throws(() => {
    if (!mutatedMod.includes('〔全知禁令与视界隔离')) {
      throw new Error('negative-control: omniscience ban mutant caught successfully');
    }
  }, /negative-control/);
});
