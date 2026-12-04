import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const S = require('../secret-ledger.js');
const Guard = require('../epistemic-four-bucket-guard.js');
const {WorldProgress} = require('../memory-organs.js');
const grants = [{name:'甲',source:'WITNESS',requiresAbilities:['验印'],noticedCue:'反向纹路'}, {name:'乙',source:'RUMOR',via:'路人',heardAs:'听说是旧印',floor:3}, {name:'丁',source:'HEARSAY'}];
const input = {secret:'伪印藏在柜底', keeper:['丙'], grants, eventKey:'e1'};
const state = S.normalize(JSON.parse(JSON.stringify(S.seal(null,input).state)));
function block(viewer, ability) {
  globalThis.window = globalThis;
  try { const wp = new WorldProgress(); wp.secretLedger = state;
    return wp.toInjection(['甲','乙','丙','丁'],viewer,ability).find(b=>b.id==='wp_secret_ledger')?.text || '';
  } finally { delete globalThis.window; }
}
test('同场换人只发各自版本；传闻缺正文不回退',()=>{
  assert.match(block('甲','验印'),/伪印藏在柜底/); assert.doesNotMatch(block('甲','验印'),/旧印/);
  assert.match(block('乙',''),/听说是旧印/); assert.doesNotMatch(block('乙',''),/柜底|反向纹路/);
  for (const who of ['丁','丙','']) assert.equal(block(who,'验印'),'');
});
test('能力和线索并查，不借用别人的证据',()=>{
  assert.equal(block('甲','据传验印'),''); assert.equal(block('甲',''),'');
  const g = new Guard(); const meta={witnesses:['甲','乙'],requiresAbilities:['验印'],noticedCue:{甲:'反向纹路'}};
  g.assignFact('f','密文','shared',meta); const later=new Guard(); later.hydrateState(JSON.parse(JSON.stringify(g.exportState())));
  const sees=(who,skills)=>later.sanitizePromptInjection(who,[{id:'f',text:'密文'}],skills).allowedFacts.length;
  assert.equal(sees('甲','书法、验印'),1); assert.equal(sees('甲','书法'),0); assert.equal(sees('乙','验印'),0);
});
test('旧名单保留，重放不覆盖，新证据才更新',()=>{
  const old=S.seal(null,{secret:'旧事',keeper:['丙'],knowers:['甲']}); assert.match(S.renderForViewer(old.state,'甲').text,/旧事/); assert.equal(old.item.grants,undefined);
  assert.equal(state.items[0].grants[1].via,'路人'); assert.equal(state.items[0].grants[1].floor,3);
  const retry=S.seal(state,{...input,grants:[{name:'乙',source:'ACTOR'}]}); assert.deepEqual(retry.state,state);
  const update=S.seal(state,{...input,eventKey:'e2',grants:[{name:'乙',source:'HEARSAY',heardAs:'新说法'}]}); assert.match(S.renderForViewer(update.state,'乙').text,/新说法/);
});