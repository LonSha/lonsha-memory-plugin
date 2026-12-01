/* Player-facing continuity. Rules are local to one solo chat, including its character. */
(function (root) {
    'use strict';
    const KEY = 'lonsha_player_continuity_v1';
    const ctx = () => root.SillyTavern?.getContext?.();
    const scope = c => {
        const avatar = c?.characters?.[c.characterId]?.avatar;
        return avatar && c.chatId && !c.groupId ? JSON.stringify([avatar, c.chatId]) : '';
    };
    const rules = c => {
        const state = c?.chatMetadata?.[KEY];
        return scope(c) && state?.scope === scope(c) && Array.isArray(state.rules) ? state.rules : [];
    };
    const visible = m => !m || m.is_system || m.extra?.isSmallSys || /[<>{}]/.test(m.mes || '') ? '' : String(m.mes || '').trim();
    const sources = (e, floor) => (e?._factVersionState?.facts || []).filter(f => typeof f.value === 'string' && f.value.length >= 2 && f.subject && f.predicate && !f.revoked && !f.supersededBy && f.to == null && Number.isInteger(f.from) && f.from <= floor);
    const receipts = new WeakMap();
    const pending = new WeakMap();
    function slotWritten(c, key, value, generation) {
        if (!scope(c) || !c.chatMetadata || !Number.isInteger(generation)) return;
        let r = pending.get(c.chatMetadata);
        if (!r || r.gen !== generation || r.scope !== scope(c) || key === 'lonsha_memory') {
            r = {gen:generation, scope:scope(c), epoch:root.LonShaMemory?.engine?._mutationEpoch, slots:{}};
            pending.set(c.chatMetadata, r);
        }
        r.slots[key] = String(value || '');
    }
    function received(c, floor, generation) {
        const m = c?.chat?.[floor], r = pending.get(c?.chatMetadata);
        if (!m || m.is_user || m.is_system || !r || r.gen !== generation || r.scope !== scope(c) || r.epoch !== root.LonShaMemory?.engine?._mutationEpoch) return;
        pending.delete(c.chatMetadata);
        // Keep only matched record IDs, never a second transcript or a copy of the prompt.
        const payload = Object.values(r.slots).join('\n');
        const lines = payload.split('\n');
        const ids = sources(root.LonShaMemory?.engine, floor).filter(f => lines.some(l => l.includes(f.subject) && l.includes(f.value))).map(f => f.id);
        const slots = Object.entries(r.slots).filter(([,v]) => !!v).map(([k]) => k === 'lonsha_memory_history' ? '历史摘要' : '普通记忆');
        if (payload.includes('用行动照顾玩家曾当面表达的偏好')) slots.push('偏好行动提示');
        receipts.set(m, {text:m.mes, swipe:m.swipe_id, scope:r.scope, ids, gen:generation, meta:c.chatMetadata, epoch:root.LonShaMemory?.engine?._mutationEpoch, slots});
    }
    function progress(c, engine) {
        const result = {organized:'尚未确认', saved:'尚未确认', injected:'尚未确认'};
        if (!c?.chatId || !engine || !Array.isArray(c.chat)) return result;
        const fmt = f => `第 ${f} 楼`;
        if (engine._loadedChatId === c.chatId && engine._playerLoadedMeta === c.chatMetadata && Array.isArray(engine.summary?.summaries)) {
            const f = engine.summary.summaries.reduce((a,s) => Number.isInteger(s?.floor) ? Math.max(a,s.floor) : a,-1);
            if (f >= 0) result.organized = fmt(f);
        }
        const recent = engine._playerSummary, row = recent?.summary;
        if (row && recent.chatId === c.chatId && recent.meta === c.chatMetadata && recent.epoch === engine._mutationEpoch &&
            c.chat[row.floor] === recent.origin && recent.origin.mes === recent.sourceText && recent.origin.swipe_id === recent.swipe &&
            engine.summary?.summaries?.includes(row)) result.organized = fmt(row.floor);
        const store = engine.storage, saved = store?._playerSave;
        const slot = c.chatMetadata?.extensions?.[store?.STORAGE_KEY];
        if (saved && saved.meta === c.chatMetadata && slot?.batchId === saved.batchId &&
            store._confirmed?.chatId === c.chatId && store._confirmed.revision === slot.revision && saved.floor >= 0) result.saved = fmt(saved.floor);
        const m = c.chat.findLast(m => m && !m.is_user && !m.is_system);
        const r = receipts.get(m);
        if (r && r.gen === engine._genSeq && r.meta === c.chatMetadata && r.scope === scope(c) && r.epoch === engine._mutationEpoch && r.swipe === m.swipe_id && r.text === m.mes)
            result.injected = r.slots.join('、') || '未写入非空提示';
        return result;
    }
    function matches(c, floor, e, quote) {
        const m = c?.chat?.[floor], r = receipts.get(m);
        const known = r && r.text === m.mes && r.swipe === m.swipe_id && r.scope === scope(c);
        return sources(e, floor).filter(f => quote.includes(f.value)).map(f => ({fact:f, observed:!!(known && r.ids.includes(f.id))}));
    }
    function project(c, text) {
        if (!text || !rules(c).length) return text;
        return String(text).split('\n').map(line => {
            for (const r of rules(c)) {
                if (!r.before || !line.includes(r.before) || !line.includes(r.subject)) continue;
                if (r.kind === 'unknown') return '';
                if (r.kind === 'fact') line = line.split(r.before).join(r.after);
            }
            return line;
        }).join('\n');
    }
    const busy = new WeakSet();
    async function change({get=ctx, opened=get(), engine, floor, message, swipe, quote, fact, kind, after, fetcher=root.fetch}) {
        if (kind === 'reply') return {ok:true, label:'仅这句回复有误，未改动记忆。'};
        const c = opened, id = scope(c), meta = c?.chatMetadata;
        const live = () => id && scope(get()) === id && get()?.chatMetadata === meta && get()?.chat?.[floor] === message && message.swipe_id === swipe && visible(message).includes(quote);
        if (!meta || !live() || !quote || !['unknown','fact'].includes(kind)) throw Error('聊天或原句已改变，请重新选择。');
        if (!matches(c,floor,engine,quote).some(x => x.fact.id === fact.id && x.fact.value === fact.value)) throw Error('原记录已经改变。');
        if (kind === 'fact' && (!after?.trim() || after === fact.value || after.length > 160 || /[\r\n<>]/.test(after))) throw Error('请填写不同的新值（最多 160 字）。');
        if (busy.has(meta)) throw Error('正在保存，请稍后再试。');
        if (typeof c.saveMetadata !== 'function' || typeof c.getRequestHeaders !== 'function') throw Error('宿主未提供聊天保存接口。');
        busy.add(meta);
        let wroteFact = false, staged; const prior = meta[KEY];
        try {
            if (kind === 'fact') {
                const siblings = sources(engine, Infinity).filter(f => f.subject === fact.subject && f.predicate === fact.predicate);
                if (siblings.length !== 1 || siblings[0].id !== fact.id) throw Error('这个字段有并列事实，请到记忆工作台逐项核对。');
                const old = {key:fact.id, subject:fact.subject, predicate:fact.predicate, value:fact.value, floor:fact.from, sourceRef:fact.evidence || fact.source};
                const result = await engine.applyCorrectionPlan({range:old.floor, oldFacts:[old], newFacts:[{...old,value:after,supersedes:true,playerReplaceId:fact.id}], selections:[{key:old.key,decision:'selected'}]});
                wroteFact = result?.applied > 0;
                if (!result?.ok || !result.persisted || !result.readback || !live()) throw Error('事实保存未获确认。');
                const back = await engine.storage.load(engine.getCurrentChatId(), {preserveRuntime:true});
                const fs = back?.factVersions?.facts || [], newId = result.items?.[0]?.id;
                if (!live() || !fs.some(f => f.id === newId && f.value === after && !f.revoked && f.to == null) || !fs.some(f => f.id === fact.id && f.supersededBy === newId)) throw Error('未能核实原记录已由新值取代。');
            }
            if (!live()) throw Error('聊天已经切换。');
            const rule = {kind,subject:fact.subject,before:fact.value,after:kind === 'fact' ? after : '',factId:fact.id};
            const next = {scope:id,rules:[...rules(c).filter(x => !(x.kind === kind && x.factId === fact.id)),rule]};
            const ch = c.characters[c.characterId];
            const body = JSON.stringify({ch_name:ch.name,avatar_url:ch.avatar,file_name:c.chatId});
            meta[KEY] = staged = next;
            await c.saveMetadata();
            const res = await fetcher('/api/chats/get',{method:'POST',headers:c.getRequestHeaders(),cache:'no-store',body});
            const saved = res.ok && (await res.json())?.[0]?.chat_metadata?.[KEY];
            if (!live() || JSON.stringify(saved) !== JSON.stringify(next)) throw Error('当前修改可能仅在内存生效，重开前未获存档确认。');
            return {ok:true,label:kind === 'fact' ? '已读回新事实和旧版本；原聊天未改。' : '已保存本聊天的知情限制；世界事实未改。'};
        } catch (e) {
            if (staged && meta[KEY] === staged) {
                if (prior === undefined) delete meta[KEY];
                else meta[KEY] = prior;
            }
            throw Error((wroteFact ? '事实账可能已更新；' : '') + e.message);
        }
        finally { busy.delete(meta); }
    }
    const contexts = [
        {scene:/点单|餐馆|餐厅|饮料|咖啡馆|喝点什么/, pref:/冰水|热水|常温水|咖啡(?!馆|店)|奶茶(?!店)/},
        {scene:/点菜|菜单|晚饭|午餐|餐厅/, pref:/辣椒|香菜|花生/},
        {scene:/旅店|酒店|旅馆|订房/, pref:/靠窗的房间|安静的房间/}
    ];
    const omitted = m => !visible(m) || m.extra?.lonsha_omit || m.is_system;
    const directQuestion = /(?:记得|知道)(?:我(?:的偏好|喜欢什么|只喝什么)|我的口味)(?:[吗么不？?。！!]|$)|我(?:喜欢什么|的偏好是什么)(?:[？?。]|$)/;
    const withdrawal = /收回.{0,8}(?:刚才|之前|偏好|那句)|(?:刚才|之前|那句|偏好).{0,8}(?:不算|作废|收回)|忘掉.{0,6}(?:那句|偏好)/;
    function captureDisclosure(c, replyFloor) {
        const id = scope(c), floor = replyFloor - 1;
        const m = c?.chat?.[floor], reply = c?.chat?.[replyFloor];
        if (!id || !Number.isInteger(floor) || !m?.is_user || omitted(m) || !reply || reply.is_user || omitted(reply)) return null;
        const t = visible(m), intro = `我对${c.name2}说：`;
        const body = t.startsWith(intro) ? t.slice(intro.length).match(/^“([^“”]+)”$/)?.[1] : t;
        const p = body?.match(/^(我(?:不喝|不吃|不喜欢|只喝|喜欢)(?:冰水|热水|常温水|咖啡|奶茶|辣椒|香菜|花生|靠窗的房间|安静的房间)|我对花生过敏)[。！]?$/);
        if (!p) return null;
        return {scope:id, floor, quote:p[1], source:t, swipe:m.swipe_id ?? null, date:m.send_date ?? null,
            replySwipe:reply.swipe_id ?? null, replyDate:reply.send_date ?? null};
    }
    function validDisclosure(c, record, replyFloor) {
        if (!record || record.floor !== replyFloor - 1 || record.scope !== scope(c)) return false;
        const now = captureDisclosure(c, replyFloor);
        return !!now && Object.keys(now).every(k => now[k] === record[k]);
    }
    function occasion(c, row) {
        const r = row?.playerDisclosure;
        if (!r || row.excluded || row.archivedForSleep || row.folded || row.dormant || !validDisclosure(c,r,row.floor)) return false;
        const chat = c.chat, n = chat.length, last = chat[n-1];
        if (!last?.is_user || omitted(last) || n-1-r.floor < 4) return false;
        const d = contexts.find(d => d.scene.test(last.mes) && d.pref.test(r.quote));
        if (!d || rules(c).some(rule => rule.before && r.source.includes(rule.before))) return false;
        const asked = directQuestion.test(last.mes);
        if (!asked && /记得/.test(last.mes)) return false;
        if (d.pref.test(last.mes) || /改喝|改吃|换成|改住|不再|这次不要|今天不要/.test(last.mes)) return false;
        // Later utterances can veto a stored source, never create one during retrieval.
        for (let j=r.floor+1;j<n;j++) {
            const m = chat[j], t = visible(m);
            if (m?.is_user && withdrawal.test(t)) return false;
            if (j === n-1) break;
            if ((m?.is_user || !asked) && d.pref.test(t) || (m?.is_user && j >= n-5 && !asked && d.scene.test(t))) return false;
        }
        return true;
    }
    function findDisclosure(c, rows) {
        if (!scope(c) || !contexts.some(d => d.scene.test(visible(c.chat?.at(-1))))) return null;
        return rows?.findLast(row => occasion(c,row)) || null;
    }
    function expression(c, candidates) {
        const row = findDisclosure(c,candidates);
        if (!row) return '';
        const quote = row.playerDisclosure.quote;
        return directQuestion.test(c.chat.at(-1).mes) ? `玩家问起已知往事，可以直接回答：「${quote}」。` : `本场景可用行动照顾玩家曾当面表达的偏好「${quote}」；不要复述往事。`;
    }
    function resume(c, open=[]) {
        if (!c?.chatId || !Array.isArray(c.chat)) return null;
        const floor=c.chat.findLastIndex(m => !omitted(m));
        if (floor<0) return null;
        const here={floor,text:visible(c.chat[floor]).slice(0,140)};
        const threads=open.flatMap(it => {
            if (it?.status !== 'open') return [];
            const f=it.floor, t=String(it.content || '').trim();
            return Number.isInteger(f) && !omitted(c.chat[f]) && t.length>=4 && !/可能|猜测|或许/.test(t) && visible(c.chat[f]).includes(t) ? [{floor:f,text:t.slice(0,100)}] : [];
        });
        return {here,thread:threads.at(-1) || null};
    }
    function scanBackfillPlan(engine) {
        const c = ctx();
        const owner = x => x?.groupId != null && x.groupId !== '' ? ['group', x.groupId] : ['solo', x?.characters?.[x.characterId]?.avatar];
        const identity = owner(c), chatId = c?.chatId, meta = c?.chatMetadata, epoch = engine._mutationEpoch;
        if (!identity[1] || !chatId || !meta || !Array.isArray(c.chat)) return null;
        const floors = engine.scanMissingFloors(true);
        const targets = floors.slice(0, 30);
        const messages = targets.map(i => {
            const message = c.chat[i];
            return { i, message, text: message.mes, swipe: message.swipe_id };
        });
        const valid = () => {
            const live = ctx();
            if (live?.chatId !== chatId || live.chatMetadata !== meta || epoch !== engine._mutationEpoch) return false;
            const now = owner(live);
            return now[0] === identity[0] && now[1] === identity[1] && messages.every(({i,message,text,swipe}) =>
                live.chat?.[i] === message && message.mes === text && message.swipe_id === swipe && !message.is_user && !message.is_system && !engine.isOmittedFloor(message));
        };
        return { chatId, count: floors.length, targets, valid };
    }
    function backfillStatus(r = {}) {
        const {ok = 0, fail = 0, skipped = 0, persisted} = r;
        const counts = `已提取 ${ok} 楼，失败 ${fail} 楼，跳过 ${skipped} 楼。`;
        if (r.busy) return {badge:'提取忙', why:'正在整理其他消息，本次未开始。请稍后重新扫描。'};
        if (!ok) return {badge:fail ? '提取失败' : '没有新增摘要', why:counts};
        if (persisted !== true) return {badge:'保存未确认', why:counts + '摘要可能只在当前会话中。请查看存盘来源，重开前先确认保存。'};
        return {badge:fail ? '部分已保存' : '已确认保存', why:counts + '本批已提取的摘要已获保存确认。'};
    }
    const api={KEY,ctx,scope,visible,rules,slotWritten,received,matches,project,change,captureDisclosure,validDisclosure,findDisclosure,expression,resume,progress,backfillStatus,scanBackfillPlan};
    globalThis.LonShaPlayerContinuity=api;
    api.containsCue = text => /用行动照顾玩家曾当面表达的偏好|玩家问起已知往事，可以直接回答/.test(text || '');
    if (typeof module === 'object' && module.exports) module.exports=api;
})(globalThis);
