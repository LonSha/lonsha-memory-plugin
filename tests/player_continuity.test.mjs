import test from 'node:test';
import assert from 'node:assert/strict';
import api from '../player-continuity.js';
const fact={id:'f1',subject:'访客',predicate:'身份',value:'妹妹',from:0};
test('backfill feedback distinguishes extraction from storage',()=>{
  for(const [r,badge] of [[{busy:true},'提取忙'],[{ok:1},'保存未确认'],[{ok:1,fail:1,persisted:false},'保存未确认'],[{ok:1,fail:1,persisted:true},'部分已保存'],[{fail:2},'提取失败'],[{skipped:1},'没有新增摘要'],[{ok:1,persisted:true},'已确认保存']]) assert.equal(api.backfillStatus(r).badge,badge);
});
function fixture(){
  const message={mes:'来的是妹妹。',swipe_id:0};
  const c={chat:[message],name2:'林',chatId:'A',characterId:0,characters:[{avatar:'lin.png',name:'林'}],chatMetadata:{},getRequestHeaders:()=>({})};
  let disk={},calls=0;
  c.saveMetadata=async()=>{calls++;disk=structuredClone(c.chatMetadata);};
  const engine={_factVersionState:{facts:[fact]}};
  const args={opened:c,get:()=>c,engine,floor:0,message,swipe:0,quote:message.mes,fact,kind:'unknown',fetcher:async()=>({ok:true,json:async()=>[{chat_metadata:disk}]})};
  return {c,args,calls:()=>calls,disk:()=>disk};
}
test('reply only leaves chat and storage unchanged',async()=>{const {c,args,calls}=fixture();assert.ok((await api.change({...args,kind:'reply'})).ok);assert.equal(calls(),0);assert.equal(c.chat[0].mes,'来的是妹妹。');});
test('unconfirmed write is not staged for later saves',async()=>{const {args,c}=fixture();c.saveMetadata=async()=>{};await assert.rejects(api.change(args),/未获存档确认/);assert.equal(api.rules(c).length,0);});
test('dialog from sibling branch cannot write even when it shares the message object',async()=>{const {args,c,calls}=fixture();await assert.rejects(api.change({...args,get:()=>({...c,chatId:'B'})}),/聊天或原句/);assert.equal(calls(),0);});
test('switch during save cannot report success',async()=>{const {args,c}=fixture();let active=c;c.saveMetadata=async()=>{active={...c,chatId:'B',chatMetadata:{}};};await assert.rejects(api.change({...args,get:()=>active}));assert.deepEqual(active.chatMetadata,{});});
test('reopened solo rule filters the same line only in its own chat',async()=>{const {args,c,disk}=fixture();await api.change(args);const reopened={...c,chatMetadata:disk()};assert.equal(api.project(reopened,'访客：妹妹\n旁人：妹妹'),'\n旁人：妹妹');for(const other of [{chatId:'B'},{groupId:'G'}])assert.equal(api.project({...reopened,...other},'访客：妹妹'),'访客：妹妹');});
test('receipt belongs to its generation, swipe and message',()=>{const {args,c}=fixture();globalThis.LonShaMemory={engine:args.engine};for(const [key,v] of [['lonsha_memory',''],['lonsha_memory_history','访客：妹妹']])api.slotWritten(c,key,v,1);const seen=()=>api.matches(c,0,args.engine,'妹妹')[0].observed;api.received(c,0,2);assert.equal(seen(),false);api.received(c,0,1);assert.equal(seen(),true);c.chat[0].swipe_id++;assert.equal(seen(),false);c.chat[0]={...c.chat[0],swipe_id:0};assert.equal(seen(),false);});
test('action needs a scoped source, permitted recall and a current occasion',()=>{
  const {c}=fixture(),user=mes=>({mes,is_user:true});
  c.chat=[user('我对林说：“我只喝常温水。”'),{mes:'好。'},user('走吧。'),{mes:'到了。'},user('我们去咖啡馆。')];
  const row={floor:1,text:'好。',playerDisclosure:structuredClone(api.captureDisclosure(c,1))};
  const cue=(context=c,rows=[row])=>api.expression(context,rows);
  assert.match(cue(),/用行动/);assert.equal(cue(c,[]),'');assert.equal(cue(c,[{text:'我只喝常温水'}]),'');
  c.chat.at(-1).mes='去咖啡馆，这次改喝热水。';assert.equal(cue(),'');
  c.chat.at(-1).mes='去咖啡馆，你还记得我的偏好吗？';assert.match(cue(),/直接回答/);
  c.chat.at(-1).mes='我们去咖啡馆。';
  for(const change of [{groupId:'G'},{chatId:'B'},{characters:[{avatar:'other.png'}]}])assert.equal(cue({...c,...change}),'');
  for(const field of ['folded','excluded','archivedForSleep','dormant'])assert.equal(cue(c,[{...row,[field]:true}]),'');
  c.chat.push({mes:'好。'},user('我们点单吧。'));assert.equal(cue(),'');
  c.chat.at(-1).mes='点单时你还记得我的偏好吗？';assert.match(cue(),/直接回答/);
  c.chat[0].mes='我对别人说：“我只喝常温水。”';assert.equal(cue(),'');
});
test('capture accepts plain solo speech but rejects narration, questions, omissions and other listeners',()=>{
  const {c}=fixture();c.chat=[{is_user:true,mes:'我只喝常温水。'},{mes:'她点头。'}];
  assert.equal(api.captureDisclosure(c,1).floor,0);
  for(const mes of ['我只喝常温水吗？','我对旁人说：“我只喝常温水。”','（我喜欢热水）','他喜欢常温水。']) {
    c.chat[0].mes=mes;assert.equal(api.captureDisclosure(c,1),null);
  }
  c.chat[0].mes='我只喝常温水。';c.chat[0].extra={lonsha_omit:true};assert.equal(api.captureDisclosure(c,1),null);
});
test('resume only shows still-open, locally quoted suspense, not hidden narration',()=>{const {c}=fixture();c.chat=[{mes:'旧车站的储物柜还没打开。'},{mes:'下一幕。'},{is_system:true,mes:'真相。'}];const item={floor:0,status:'open',content:'储物柜还没打开'};assert.deepEqual(api.resume(c,[item]),{here:{floor:1,text:'下一幕。'},thread:{floor:0,text:item.content}});for(const other of [{status:'resolved'},{floor:1},{content:'另一条分支的剧情'}])assert.equal(api.resume(c,[{...item,...other}]).thread,null);});
test('home distinguishes organized, confirmed and injected floors and rejects stale evidence',()=>{
  const {args,c}=fixture(), e=args.engine, meta=c.chatMetadata;
  globalThis.LonShaMemory={engine:e};
  Object.assign(e,{_genSeq:7,_mutationEpoch:2,_loadedChatId:'A',_playerLoadedMeta:meta,summary:{summaries:[{floor:4}]}});
  meta.extensions={memory:{revision:9,batchId:'b9'}};
  e.storage={STORAGE_KEY:'memory',_confirmed:{chatId:'A',revision:9},_playerSave:{meta,batchId:'b9',floor:0}};
  const read=()=>api.progress(c,e);
  api.slotWritten(c,'lonsha_memory_history','旧车站',7);api.received(c,0,7);
  assert.deepEqual(read(),{organized:'第 4 楼',saved:'第 0 楼',injected:'历史摘要'});
  meta.extensions.memory.batchId='denied-batch';e._genSeq++;
  assert.equal(read().saved,'尚未确认');assert.equal(read().injected,'尚未确认');
  c.chatMetadata={};assert.equal(read().organized,'尚未确认');
});
test('only a preference question can recall past an acknowledgement',()=>{
  const {c}=fixture(), user=mes=>({mes,is_user:true});
  c.chat=[user('我只喝常温水。'),{mes:'好，我给你留常温水。'},user('走吧。'),{mes:'到了。'},user('去咖啡馆，你还记得我的偏好吗？')];
  const rows=[{floor:1,playerDisclosure:api.captureDisclosure(c,1)}];
  const cue=()=>api.expression(c,rows);
  assert.match(cue(),/直接回答/);
  c.chat[2].mes='我收回之前的偏好。'; assert.equal(cue(),'');
  c.chat[2].mes='我想喝热水。'; assert.equal(cue(),'');
  c.chat[2].mes='走吧。'; c.chat[1].mes='好。';
  c.chat[4].mes='去咖啡馆，你记得带伞吗？'; assert.equal(cue(),'');
  c.chat[4].mes='去咖啡馆，你还记得我的偏好吗？这次改喝热水。'; assert.equal(cue(),'');
});
test('resume skips omitted stopping points and omitted thread sources',()=>{
  const {c}=fixture(); c.chat=[{mes:'站台约定：归还车票。'},{mes:'番外约定：修理钟表。',extra:{lonsha_omit:true}}];
  const open=[{floor:0,content:'归还车票',status:'open'},{floor:1,content:'修理钟表',status:'open'}];
  assert.deepEqual(api.resume(c,open),{here:{floor:0,text:c.chat[0].mes},thread:{floor:0,text:'归还车票'}});
  c.chat[0].extra={lonsha_omit:true}; assert.equal(api.resume(c,open),null);
});
test('receipt needs subject and value on one line in one slot',()=>{
  const {args,c}=fixture(), engine=args.engine;
  engine._factVersionState.facts=[fact,{...fact,id:'f2',subject:'助手',value:'车票'}];
  globalThis.LonShaMemory={engine};
  api.slotWritten(c,'lonsha_memory','访客',1);
  api.slotWritten(c,'lonsha_memory_history','妹妹\n助手：车票',1);
  api.received(c,0,1);
  assert.deepEqual(api.matches(c,0,engine,'妹妹和车票').map(x=>x.observed),[false,true]);
});
