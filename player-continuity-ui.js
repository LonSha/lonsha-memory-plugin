(function (root) {
    'use strict';
    function node(tag,text) { const n=document.createElement(tag); if(text) n.textContent=text; return n; }
    function button(text,fn) { const b=node('button',text); b.type='button'; b.className='ls-btn'; b.addEventListener('click',fn); return b; }
    function modal(title) {
        const d=node('dialog'); d.className='ls-player-dialog'; d.setAttribute('aria-label',title);
        const h=node('h3',title), close=button('关闭',()=>d.close()); d.append(h);
        d.addEventListener('close',()=>d.remove(),{once:true}); document.body.append(d); d.append(close); d.showModal(); return d;
    }
    function correction(floor) {
        const core = root.LonShaPlayerContinuity;
        if (!core || !root.document) return;
        const c=core.ctx(), message=c?.chat?.[floor], engine=root.LonShaMemory?.engine;
        if (!engine || !core.visible(message) || message.is_user) return;
        const swipe=message.swipe_id, d=modal('这句记错了');
        const quote=node('select'); quote.setAttribute('aria-label','回复原句');
        const selected=String(root.getSelection?.() || '').trim();
        const sentences=core.visible(message).match(/[^。！？!?\n]+[。！？!?]?/gu) || [message.mes];
        if(selected && message.mes.includes(selected)) sentences.unshift(selected);
        for(const t of new Set(sentences.map(t=>t.trim()).filter(Boolean))) quote.add(new Option(t,t));
        const reason=node('select'); reason.setAttribute('aria-label','哪里记错了');
        for(const [v,t] of [['reply','只是这句回复说错了'],['fact','记下的事实不对'],['unknown','事实没错，但这个角色不知道']]) reason.add(new Option(t,v));
        const pick=node('select'); pick.setAttribute('aria-label','相关事实');
        const after=node('input'); after.setAttribute('aria-label','正确的值'); after.placeholder='正确的值'; after.maxLength=160;
        const evidence=node('p'), preview=node('p'), status=node('p'); status.setAttribute('role','status');
        let items=[];
        const submit=button('确认',async()=>{
            submit.disabled=true; const kind=reason.value;
            try { const r=await core.change({opened:c,engine,floor,message,swipe,quote:quote.value,fact:items[pick.selectedIndex]?.fact,kind,after:after.value.trim()}); status.textContent=r.label; }
            catch(e) { status.textContent=e.message; submit.disabled=false; }
        });
        function describe() {
            const x=items[pick.selectedIndex], kind=reason.value, editable=!!core.scope(c) && !!x;
            evidence.textContent=x?.observed ? '本轮插件写入的记忆中出现过此主语和旧值；不能据此断定模型为何这么说。' : '没有找到这句的注入证据。';
            pick.hidden=kind==='reply' || !items.length; after.hidden=kind!=='fact';
            preview.textContent=kind==='reply' ? '不修改聊天或记忆。' : !core.scope(c) ? '该操作限角色单聊。' : !x ? '没有可核对的事实记录。' : (kind==='unknown' ? `本聊天不再提供同时含「${x.fact.subject}」与「${x.fact.value}」的记忆行，事实本身保留。` : `第 ${x.fact.from} 楼 · ${x.fact.subject} / ${x.fact.predicate}：${x.fact.value} → ${after.value || '…'}`);
            submit.disabled=kind!=='reply' && (!editable || (kind==='fact' && !after.value.trim()));
        }
        function fill() { items=core.matches(c,floor,engine,quote.value); pick.replaceChildren(...items.map(x=>new Option(`${x.fact.subject} · ${x.fact.predicate}：${x.fact.value}`))); after.value=''; status.textContent=''; describe(); }
        quote.onchange=fill; reason.onchange=describe; pick.onchange=describe; after.oninput=describe;
        d.append(quote,reason,pick,after,evidence,preview,submit,status); fill();
    }
    function mountResume(host) {
        const core = root.LonShaPlayerContinuity;
        if (!core || !root.document) return;
        if (!host || host.querySelector('[data-ls-resume]')) return;
        const c=core.ctx(), r=core.resume(c,root.LonShaMemory?.engine?.suspense?.openItems?.() || []);
        if(!r) return;
        const section=node('section'); section.dataset.lsResume=''; section.append(node('h3','上次停在哪'));
        const source=(x,label)=>{
            const m=c.chat[x.floor], text=m.mes;
            const link=button(label,()=>{
                const now=core.ctx(); if(now?.chatMetadata!==c.chatMetadata || now?.chatId!==c.chatId || now?.chat?.[x.floor]?.mes!==text) {link.textContent='原文已改变，请重新打开'; return;}
                const d=modal(`第 ${x.floor} 楼 · 聊天原文`); d.append(node('p',core.visible(m)));
            }); section.append(node('p',x.text),link);
        };
        source(r.here,'查看原文'); if(r.thread) {section.append(node('strong','还悬着')); source(r.thread,'查看约定原文');}
        host.prepend(section);
    }
    function attach(m) {
        const core = root.LonShaPlayerContinuity;
        if (!core) return;
        if (!m?.matches?.('#chat .mes[mesid]') || m.querySelector('[data-ls-correct]')) return;
        const id=Number(m.getAttribute('mesid')), row=core.ctx()?.chat?.[id], bar=m.querySelector('.extraMesButtons') || m.querySelector('.mes_buttons');
        if (!bar || !Number.isInteger(id) || !core.visible(row) || row.is_user) return;
        const b=button('',()=>correction(Number(m.getAttribute('mesid')))); b.dataset.lsCorrect=''; b.className='mes_button fa-solid fa-pen-to-square'; b.title='这句记错了'; b.setAttribute('aria-label',b.title); bar.append(b);
    }
    function start() {
        const chat=document.getElementById('chat'); if(!chat) return;
        chat.querySelectorAll('.mes').forEach(attach);
        new MutationObserver(records=>{ for(const rec of records) for(const n of rec.addedNodes) { if(n.nodeType!==1) continue; attach(n.closest?.('.mes')); n.querySelectorAll?.('.mes').forEach(attach); } }).observe(chat,{childList:true,subtree:true});
    }
    globalThis.LonShaPlayerContinuityUI={mountResume,correction};
    if (!root.document) return;
    if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',start,{once:true}); else start();
})(globalThis);
