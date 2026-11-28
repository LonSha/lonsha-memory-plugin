// Isolated test profile only: creates chats and saves synthetic dialogue.
const {chromium} = require(process.env.PW_CORE || 'playwright-core');
const assert = require('node:assert/strict');
(async () => {
    const origin = process.env.PLAYER_TEST_ORIGIN;
    if (!origin || new URL(origin).hostname !== '127.0.0.1') throw Error('Isolated loopback host required');
    const browser = await chromium.launch({executablePath:process.env.PW_BINARY,args:['--no-sandbox']});
    try {
        const p = await browser.newPage();
        p.setDefaultTimeout(8000);
        p.setDefaultNavigationTimeout(90000);
        const ready = () => p.waitForFunction(() => window.LonShaMemory?.initialized && window.LonShaPlayerContinuity?.progress && SillyTavern.getContext().characters.length,null,{timeout:90000});
        const run = command => p.evaluate(async command => {const r = await SillyTavern.getContext().executeSlashCommandsWithOptions(command); if (r?.isError) throw Error(r.errorMessage);}, command);
        const state = () => p.evaluate(() => {const c=SillyTavern.getContext(),e=LonShaMemory.engine;return {n:c.chat.length, id:c.chatId, summaries:e.summary.summaries.length, progress:LonShaPlayerContinuity.progress(c,e)};});
        await p.goto(origin,{waitUntil:'domcontentloaded'}); await ready();
        await p.evaluate(() => SillyTavern.getContext().selectCharacterById(0));
        await p.waitForFunction(() => SillyTavern.getContext().chatId && SillyTavern.getContext().chat.length);
        const fab=p.locator('#lonsha-memory-fab'), settings=p.locator('.lmp-tabs [data-view=settings]');
        await run('/newchat');
        assert.equal(await p.evaluate(()=>LonShaMemory.engine.suspense.openItems().length),0);
        await p.evaluate(()=>LonShaMemory.engine.suspense.add('plan','合成约定：归还车票',0));
        await fab.click(); await p.getByText('确认保存的摘要',{exact:true}).waitFor();
        await p.locator('li.lmp-row').filter({hasText:'合成约定：归还车票'}).filter({hasText:'第 0 楼起'}).waitFor();
        assert.equal(await p.locator('li.lmp-row').filter({hasText:'合成约定：归还车票'}).count(),1);
        await settings.click(); assert.equal(await p.locator('[data-lane=dev]').count(),0);
        await p.locator('[data-lane=ui]').click();
        const clickSwitch=async()=>{const label=p.getByText('显示开发者工具',{exact:true}); if (!await label.isVisible()) await p.getByText('开发者模式',{exact:true}).last().click(); await label.click();};
        await clickSwitch(); await p.locator('[data-lane=dev]').waitFor(); await p.locator('.lmp-x').click();
        await p.evaluate(()=>{const e=LonShaMemory.engine;window.round2Prev=e._lastSaveGroundTruth;e.recordSaveSource('round2-fixture',0);e.recordSaveFailed('round2-fixture',false,'合成拒写');});
        await fab.click(); await settings.click(); await p.locator('[data-lane=dev]').click();
        const report=p.locator('[data-comp=save]');await report.getByText('尝试 1 · 成功 0 · 拒绝 1',{exact:true}).waitFor();await report.getByText('round2-fixture：合成拒写',{exact:true}).waitFor();
        await p.evaluate(()=>{LonShaMemory.engine._lastSaveGroundTruth=window.round2Prev;});console.log('PASS floor zero and save refusal rendering');
        const missing=p.locator('[data-comp=missing]');
        for(const [mode,label] of [['busy','提取忙'],['refused','保存未确认'],['partial','部分已保存']]) {
            await p.evaluate(mode=>{
                const e=LonShaMemory.engine,c=SillyTavern.getContext(), m=e.mutex,s=e.storage,b=e.bookmarks;
                const originals=[m.acquire,s.save,e.extractMemoryWithLLM,b.get,b.save];
                window.restoreBackfill=()=>{[m.acquire,s.save,e.extractMemoryWithLLM,b.get,b.save]=originals;};
                const f=c.chat.push({mes:'旧聊天测试回复',is_user:false})-1;
                c.chat.push({mes:'第二条测试回复',is_user:false});
                b.get=()=>f+10; window.r4bookmark=0; b.save=()=>window.r4bookmark++;
                if(mode==='busy') m.acquire=async()=>false;
                s.save=async()=>mode==='partial';
                e.extractMemoryWithLLM=async msg=>mode==='partial'&&msg.index===f?{}:{summary:msg.mes};
                if(e.scanMissingFloors().includes(f)||!e.scanBackfillPlan().targets.includes(f)) throw Error('manual scan failed before bookmark');
            },mode);
            try {
                await missing.locator('[data-act=scan-missing]').click();
                p.once('dialog',d=>d.accept());
                await missing.locator('[data-act=backfill]').click();
                await missing.getByText(label,{exact:true}).waitFor();
                assert.equal(await p.evaluate(()=>window.r4bookmark),0);
                console.log('PASS backfill panel',mode,label);
            } finally { await p.evaluate(()=>window.restoreBackfill()); }
        }
        await p.locator('[data-lane=ui]').click(); await clickSwitch(); assert.equal(await p.locator('[data-lane=dev]').count(),0); await p.locator('.lmp-x').click(); console.log('PASS developer toggle and reopen');
        await run('/newchat'); await run('/sendas name="{{char}}" 测试车票落在长椅上。');
        const invalidations=await p.evaluate(()=>{const c=SillyTavern.getContext(),e=LonShaMemory.engine;const m={mes:'仅作扫描守卫测试',is_user:false,swipe_id:0};const f=c.chat.push(m)-1;
            const results={};
            for (const [key,mutate,undo] of [
                ['edit',()=>m.mes+='改',()=>m.mes='仅作扫描守卫测试'],
                ['swipe',()=>m.swipe_id++,()=>m.swipe_id--],
                ['replace',()=>c.chat[f]={...m},()=>c.chat[f]=m],
                ['epoch',()=>e._bumpEpoch('round2-test'),()=>{}],
            ]) {const plan=e.scanBackfillPlan();if(!plan.valid() || !plan.targets.includes(f)) throw Error(JSON.stringify({key,f,targets:plan.targets,valid:plan.valid(),bookmark:e.bookmarks.get('scan'),covered:e.summary.summaries.map(x=>x.floor),same:c.chat[f]===m}));mutate();results[key]=!plan.valid();undo();}
            window.round2Plan=e.scanBackfillPlan();return results;
        });assert.deepEqual(invalidations,{edit:true,swipe:true,replace:true,epoch:true});console.log('PASS scan invalidations',invalidations);
        const a = await state(); await run('/newchat'); const b = await state(); assert.notEqual(a.id,b.id);
        const stale=await p.evaluate(async()=>{const e=LonShaMemory.engine, plan=window.round2Plan; if (!plan || plan.valid()) throw Error('stale plan accepted'); let extraction=0,save=0,bookmark=0;
            const originals=[e.extractMemoryWithLLM,e.storage.save,e.bookmarks.save];
            try { e.extractMemoryWithLLM=()=>{extraction++;}; e.storage.save=()=>{save++;}; e.bookmarks.save=()=>{bookmark++;};
                const result=await e.backfillFloors(plan.targets,null,plan.valid); return {stale:result.stale,extraction,save,bookmark};
            } finally {[e.extractMemoryWithLLM,e.storage.save,e.bookmarks.save]=originals;}
        }); assert.deepEqual(stale,{stale:true,extraction:0,save:0,bookmark:0}); console.log('PASS stale scan A to B',stale);
        // Counters forward arguments/results intact; no replacement model or recall data.
        await p.evaluate(()=>{const e=LonShaMemory.engine; window.round2Counts={llmEntry:0,simple:0}; for(const [name,key] of [['extractMemoryWithLLM','llmEntry'],['extractMemorySimple','simple']]) {const fn=e[name]; e[name]=function(...args){window.round2Counts[key]++;return fn.apply(this,args);};}});
        const actor=await p.evaluate(()=>SillyTavern.getContext().name2);
        await p.evaluate(()=>{const e=LonShaMemory.engine,fn=e.onMessageReceived; e.onMessageReceived=function(...args){return window.round2Last=fn.apply(this,args);};});
        const settled=()=>p.evaluate(async()=>{await window.round2Last;});
        await run(`/send 我对${actor}说：“我只喝常温水。”`); await run('/sendas name="{{char}}" 她点点头，把菜单放回了柜台。'); await settled();
        await run('/send 我们去车站看看。'); await run('/sendas name="{{char}}" 她走到旧车站，仔细核对了站牌和班车时刻。'); await settled();
        await p.evaluate(()=>SillyTavern.getContext().saveChat());
        console.log('extraction',await p.evaluate(()=>window.round2Counts),'before reopen', await state());
        await p.reload({waitUntil:'domcontentloaded'}); await ready();
        await p.evaluate(async id=>{await SillyTavern.getContext().selectCharacterById(0);if(SillyTavern.getContext().chatId!==id) await SillyTavern.getContext().openCharacterChat(id);},b.id);
        await p.waitForFunction(id=>SillyTavern.getContext().chatId===id && SillyTavern.getContext().chat.some(m=>m.mes?.includes('我只喝常温水')),b.id);
        const reopened=await state(); console.log('reopened',reopened);
        assert.ok(reopened.summaries>0);
        const record=await p.evaluate(()=>LonShaMemory.engine.summary.summaries.find(s=>s.playerDisclosure)?.playerDisclosure);
        assert.equal(record?.floor,1);assert.equal(record.quote,'我只喝常温水');assert.deepEqual(JSON.parse(record.scope),await p.evaluate(()=>{const c=SillyTavern.getContext();return [c.characters[c.characterId].avatar,c.chatId];}));
        console.log('PASS reopened scoped disclosure at player floor',record.floor);
        const generate=()=>p.evaluate(async()=>{const c=SillyTavern.getContext();await c.eventSource.emit((c.eventTypes||c.event_types).GENERATION_STARTED,'normal',{},false);const v=c.extensionPrompts.lonsha_memory?.value || '';const h=c.extensionPrompts.lonsha_memory_history?.value || '';return {cue:v.includes('用行动照顾玩家曾当面表达的偏好'),quote:(v+h).includes('我只喝常温水'),ordinary:v.length>0};});
        async function scenario(message){await run('/send '+message);return generate();}
        const unrelated=await scenario('去修理钟表。'); const related=await scenario('去咖啡馆。');
        console.log('natural',JSON.stringify({unrelated,related})); assert.equal(unrelated.cue,false); assert.equal(related.cue,true);
        assert.equal(unrelated.quote,false);assert.equal(related.quote,true);
        await p.evaluate(()=>SillyTavern.getContext().chat.at(-1).mes='去咖啡馆，这次改喝热水。');
        const override=await generate();assert.equal(override.quote,false);assert.equal(override.cue,false);
        await p.evaluate(()=>SillyTavern.getContext().chat.at(-1).mes='去咖啡馆。');
        assert.equal((await generate()).cue,true);console.log('PASS same-turn override',override);
        for(const kind of ['edit','userSwipe','replySwipe','delete']) {
            await p.evaluate(kind=>{const chat=SillyTavern.getContext().chat;const f=kind==='replySwipe'?2:1;window.round3Saved=[f,chat[f]];if(kind==='delete')chat.splice(f,1);else chat[f]=kind==='edit'?{...chat[f],mes:'车票在这里。'}:{...chat[f],swipe_id:(chat[f].swipe_id??0)+1};},kind);
            const after=await generate();assert.equal(after.cue,false,kind);assert.equal(after.quote,false,kind);
            await p.evaluate(kind=>{const [f,m]=window.round3Saved,chat=SillyTavern.getContext().chat;if(kind==='delete')chat.splice(f,0,m);else chat[f]=m;delete window.round3Saved;},kind);
            assert.equal((await generate()).cue,true,kind+' restored');
        }
        assert.equal((await scenario('在咖啡馆，你还记得我的偏好吗？')).quote,true);
        await run('/send 我收回之前的偏好。');assert.equal((await scenario('在咖啡馆，你还记得我的偏好吗？')).quote,false);
        await run('/newchat');assert.notEqual((await state()).id,b.id);
        assert.equal((await state()).summaries,0,'empty chat inherited summaries');
        assert.equal(await p.evaluate(()=>LonShaMemory.engine.suspense.openItems().length),0,'empty chat inherited suspense');
        assert.equal((await scenario('去咖啡馆。')).quote,false);
        await p.evaluate(id=>SillyTavern.getContext().openCharacterChat(id),b.id);
        await p.waitForFunction(()=>LonShaMemory.engine.summary.summaries.some(s=>s.playerDisclosure?.quote==='我只喝常温水'));
        assert.equal((await state()).id,b.id);console.log('PASS empty chat reset preserves original saved disclosure');
        console.log('PASS edit, both swipes, delete, withdrawal and chat switch');
    } finally {await browser.close();}
})().catch(err=>{console.error(err.message);process.exitCode=1;});
