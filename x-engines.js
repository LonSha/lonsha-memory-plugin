/* ============================================================
 * x-engines.js — [L27 X 线内核库] X1~X7 / X9 / X10 / X12~X14 / X16~X18 的纯函数内核
 * ------------------------------------------------------------
 * 为什么集中一个模块：X 线十八项里已有 query-syntax / source-credibility / memory-health-board
 *   三个独立内核；余下十五项的算法都是「小、纯、无副作用」的函数族。集中成一个内核库，
 *   既保持「每项都有一份可被页面与判据调用的真源算法」，又不给装载面灌十五个近空模块。
 *   每个子内核只做计算：不碰存储、不碰 DOM、不读全局；入参缺字段一律有确定兜底。
 *
 * 子内核与计划项的对应：
 *   depreciation(X1) / unsaid(X2) / debt(X3) / timecapsule(X4) / replay(X5) /
 *   isolation(X6) / injectwindow(X7) / compare(X9) / temperature(X10) / conflict(X12) /
 *   cards(X13) / notes(X14) / correction(X16) / budget(X17) / timeline(X18)
 * ============================================================ */
(function (root, factory) {
    const api = factory(root);
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    if (typeof window !== 'undefined') window.LonShaXEngines = api;
    if (typeof globalThis !== 'undefined') globalThis.LonShaXEngines = api;
})(typeof window !== 'undefined' ? window : globalThis, function () {
    'use strict';
    const VERSION = '1.0.0';
    const num = (v) => { const x = Number(v); return Number.isFinite(x) ? x : 0; };
    const clamp = (n, a, b) => Math.max(a, Math.min(b, n));
    const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
    const list = (v) => (Array.isArray(v) ? v : []);
    const txt = (v) => (v == null ? '' : String(v));
    const rid = (r) => txt(isObj(r) ? r.id : r);

    /* ---------- X1 记忆折旧台 ---------- */
    const depreciation = {
        /* 折旧系数：0.5^((nowTurn-lastTurn)/halfLife) 再按引用次数回血；半衰期越短，衰减越快。 */
        coefficient(rec, opts) {
            const o = isObj(opts) ? opts : {};
            const now = num(o.nowTurn);
            const half = Math.max(1, num(o.halfLife) || 50);
            const age = Math.max(0, now - num(rec && rec.lastTurn));
            const refs = Math.max(0, num(rec && rec.refCount));
            const base = Math.pow(0.5, age / half);
            const boost = 1 + 0.1 * refs;
            return Number((base * boost).toFixed(4));
        },
        rank(recs, opts) {
            return list(recs)
                .map((r) => ({ id: rid(r), text: txt(r.text), coefficient: depreciation.coefficient(r, opts) }))
                .sort((a, b) => b.coefficient - a.coefficient || (a.id < b.id ? -1 : 1));
        }
    };

    /* ---------- X2 未说出口的话 ---------- */
    const unsaid = {
        isUnsaid(rec) { const r = isObj(rec) ? rec : {}; return r.expressed === false || r.unsaid === true; },
        list(recs) { return list(recs).filter(unsaid.isUnsaid).map((r) => ({ id: rid(r), text: txt(r.text), to: txt(r.to || r.target) })); },
        /* 转成正式发言：返回**新记录**，把转换记进修订链（转换前后同一条链，不另起一条）。 */
        markExpressed(rec, at) {
            const r = isObj(rec) ? rec : {};
            const chain = list(r.revisions).slice();
            chain.push({ kind: 'express', at: num(at) || 0 });
            return Object.assign({}, r, { expressed: true, unsaid: false, revisions: chain });
        }
    };

    /* ---------- X3 剧情债务清单 ---------- */
    const debt = {
        isDebt(rec) { const r = isObj(rec) ? rec : {}; return r.dueTurn != null || r.kind === 'promise' || r.debt === true; },
        /* 逾期 / 待偿 / 已偿；欠账轮数 = nowTurn - 立账轮（起息轮）。 */
        classify(rec, nowTurn) {
            const r = isObj(rec) ? rec : {};
            if (r.paid === true) return 'paid';
            const due = num(r.dueTurn);
            const now = num(nowTurn);
            return now >= due && r.dueTurn != null ? 'overdue' : 'pending';
        },
        owedRounds(rec, nowTurn) {
            const r = isObj(rec) ? rec : {};
            const since = num(r.bornTurn);
            return Math.max(0, num(nowTurn) - since);
        },
        list(recs, nowTurn) {
            return list(recs)
                .filter(debt.isDebt)
                .map((r) => ({ id: rid(r), subject: txt(r.subject), cond: txt(r.cond || r.condition), state: debt.classify(r, nowTurn), owed: debt.owedRounds(r, nowTurn) }))
                .sort((a, b) => b.owed - a.owed);
        },
        /* 销账：写偿还说明，回到已偿档。 */
        settle(rec, note) {
            const r = isObj(rec) ? rec : {};
            return Object.assign({}, r, { paid: true, settledNote: txt(note) });
        }
    };

    /* ---------- X4 时间胶囊 ---------- */
    const timecapsule = {
        isLocked(rec, nowTurn) { const r = isObj(rec) ? rec : {}; return r.sealTurn != null && num(nowTurn) < num(r.sealTurn); },
        /* 锁住时内容遮住（列表可见但内容不露），到点自动显现。 */
        view(rec, nowTurn) {
            const r = isObj(rec) ? rec : {};
            const locked = timecapsule.isLocked(r, nowTurn);
            return { id: rid(r), locked: locked, sealTurn: r.sealTurn == null ? null : num(r.sealTurn), text: locked ? '（未解封：内容遮住）' : txt(r.text) };
        },
        items(recs, nowTurn) { return list(recs).map((r) => timecapsule.view(r, nowTurn)); }
    };

    /* ---------- X5 记忆回放剧场 ---------- */
    const replay = {
        /* timeline: [{turn, injectedIds:[], reply}]；切片返回 [from,to] 区间内的逐轮快照。 */
        slice(timeline, from, to) {
            const a = num(from), b = num(to);
            return list(timeline)
                .filter((t) => num(t.turn) >= a && num(t.turn) <= b)
                .sort((x, y) => num(x.turn) - num(y.turn))
                .map((t) => ({ turn: num(t.turn), injectedIds: list(t.injectedIds).map(txt), reply: txt(t.reply) }));
        }
    };

    /* ---------- X6 多存档记忆隔离 ---------- */
    const isolation = {
        /* 跨域默认不可见：只有同归档域的条目进召回。 */
        visible(recs, domain) { const d = txt(domain); return list(recs).filter((r) => txt(r.domain || 'default') === d); },
        /* 复制到新域：源档不受影响（返回副本，不 mutate 入参）。 */
        copyTo(recs, ids, newDomain) {
            const want = list(ids).map(txt);
            const d = txt(newDomain);
            const copied = [];
            list(recs).forEach((r) => {
                if (want.indexOf(rid(r)) >= 0) copied.push(Object.assign({}, r, { domain: d, revision: { from: txt(r.domain || 'default'), to: d } }));
            });
            return { copied: copied, count: copied.length };
        }
    };

    /* ---------- X7 注入透明窗 ---------- */
    const injectwindow = {
        lastN(rounds, n) { const k = Math.max(0, num(n) || 50); return list(rounds).slice(-k); },
        sumTokens(round) { return list((isObj(round) ? round : {}).injected).reduce((a, it) => a + num(isObj(it) ? it.tokens : 0), 0); },
        cut(round) { return list((isObj(round) ? round : {}).cut).map((c) => txt(isObj(c) ? c.id : c)); },
        /* 一窗汇总：注入条目、被砍条目、token 合计。 */
        view(round) {
            const r = isObj(round) ? round : {};
            return {
                turn: num(r.turn),
                injected: list(r.injected).map((it) => ({ id: txt(isObj(it) ? it.id : it), tokens: isObj(it) ? num(it.tokens) : 0 })),
                cut: injectwindow.cut(r),
                tokens: injectwindow.sumTokens(r)
            };
        }
    };

    /* ---------- X9 双时点对比视图 ---------- */
    const compare = {
        /* setA / setB: [{id, value}]；差集三类：新增 / 消失 / 改动。 */
        diff(setA, setB) {
            const A = list(setA), B = list(setB);
            const mapA = {}; A.forEach((r) => { mapA[rid(r)] = txt(r.value); });
            const mapB = {}; B.forEach((r) => { mapB[rid(r)] = txt(r.value); });
            const added = B.filter((r) => !(rid(r) in mapA)).map((r) => ({ id: rid(r), value: txt(r.value) }));
            const removed = A.filter((r) => !(rid(r) in mapB)).map((r) => ({ id: rid(r), value: txt(r.value) }));
            const changed = B.filter((r) => (rid(r) in mapA) && mapA[rid(r)] !== txt(r.value)).map((r) => ({ id: rid(r), from: mapA[rid(r)], to: txt(r.value) }));
            return { added: added, removed: removed, changed: changed };
        },
        symmetricDiffCount(d) { const x = isObj(d) ? d : {}; return list(x.added).length + list(x.removed).length; }
    };

    /* ---------- X10 关系温度计 ---------- */
    const temperature = {
        /* interactions: [{type:'intimate'|'conflict'|'neutral', at}]；温度 0~100，趋势由后半段减前半段定。 */
        score(interactions) {
            let s = 50;
            list(interactions).forEach((it) => {
                const t = txt(isObj(it) ? it.type : it);
                if (t === 'intimate') s += 8;
                else if (t === 'conflict') s -= 12;
                else s += 1;
            });
            return clamp(Math.round(s), 0, 100);
        },
        compute(interactions) {
            const arr = list(interactions);
            const mid = Math.floor(arr.length / 2);
            const first = temperature.score(arr.slice(0, mid));
            const second = temperature.score(arr.slice(mid));
            const trend = second > first ? '升' : (second < first ? '降' : '平');
            return { temperature: temperature.score(arr), trend: trend, count: arr.length };
        }
    };

    /* ---------- X12 冲突调解台 ---------- */
    const conflict = {
        /* 同主体同属性不同取值 = 一对冲突；冲突分按差异字符数给一个可读强度。 */
        detect(recs) {
            const arr = list(recs);
            const pairs = [];
            for (let i = 0; i < arr.length; i++) {
                for (let j = i + 1; j < arr.length; j++) {
                    const a = arr[i], b = arr[j];
                    if (!isObj(a) || !isObj(b)) continue;
                    if (txt(a.subject) && txt(a.subject) === txt(b.subject) && txt(a.attr) && txt(a.attr) === txt(b.attr) && txt(a.value) !== txt(b.value)) {
                        pairs.push({ a: rid(a), b: rid(b), subject: txt(a.subject), attr: txt(a.attr), av: txt(a.value), bv: txt(b.value), score: Math.abs(txt(a.value).length - txt(b.value).length) + 1 });
                    }
                }
            }
            return pairs;
        },
        /* 调解：留 A / 留 B / 两说并存。返回 kept 与 dropped（并存时都不丢）。 */
        resolve(pair, choice) {
            const p = isObj(pair) ? pair : {};
            const c = txt(choice);
            if (c === 'keepA') return { choice: c, kept: p.a, dropped: p.b };
            if (c === 'keepB') return { choice: c, kept: p.b, dropped: p.a };
            if (c === 'both') return { choice: c, kept: p.a, dropped: '' };
            return { choice: 'unknown', kept: '', dropped: '' };
        }
    };

    /* ---------- X13 记忆卡片视图 ---------- */
    const cards = {
        /* 按主体聚合：标题 / 摘要 / 关键人物 / 时间跨度 / 条数。 */
        build(recs) {
            const groups = {};
            list(recs).forEach((r) => {
                const k = txt(isObj(r) ? (r.subject || r.owner || '未分组') : '未分组');
                if (!groups[k]) groups[k] = { title: k, items: [], people: {}, times: [] };
                groups[k].items.push(r);
                list(isObj(r) ? r.people : []).forEach((p) => { groups[k].people[txt(p)] = 1; });
                if (isObj(r) && r.storyTime != null) groups[k].times.push(num(r.storyTime));
            });
            return Object.keys(groups).map((k) => {
                const g = groups[k];
                const times = g.times.sort((a, b) => a - b);
                return {
                    title: g.title,
                    count: g.items.length,
                    summary: txt(g.items[0] && g.items[0].text).slice(0, 30),
                    people: Object.keys(g.people),
                    span: times.length ? (times[0] + '~' + times[times.length - 1]) : ''
                };
            });
        }
    };

    /* ---------- X14 玩家手记 ---------- */
    const notes = {
        attach(notesList, targetId, text, at) {
            const arr = list(notesList).slice();
            arr.push({ target: txt(targetId), text: txt(text), at: num(at) });
            return arr;
        },
        forTarget(notesList, targetId) { return list(notesList).filter((n) => txt(n.target) === txt(targetId)); },
        exportList(notesList) { return list(notesList).map((n) => '[' + txt(n.target) + '] ' + txt(n.text)); },
        count(notesList) { return list(notesList).length; }
    };

    /* ---------- X16 就地纠错入口 ---------- */
    const correction = {
        /* 幂等键：同一 key 的修订只落一次（就地改错与设置页改同一条 -> 不产生重复修订行）。 */
        applyCorrection(rec, patch, key, at) {
            const r = isObj(rec) ? rec : {};
            const revisions = list(r.revisions).slice();
            const k = txt(key);
            const dup = revisions.some((x) => txt(isObj(x) ? x.key : '') === k);
            if (dup) return { ok: true, duplicate: true, rec: Object.assign({}, r) };
            revisions.push({ key: k, at: num(at), patch: isObj(patch) ? Object.assign({}, patch) : {} });
            return { ok: true, duplicate: false, rec: Object.assign({}, r, isObj(patch) ? patch : {}, { revisions: revisions }) };
        }
    };

    /* ---------- X17 注入预算滑杆 ---------- */
    const budget = {
        /* 条数与 token 双上限，取先到者。selected 保序截取；实际值不超过预计值。 */
        apply(recs, opts) {
            const o = isObj(opts) ? opts : {};
            const maxCount = o.maxCount == null ? Infinity : Math.max(0, num(o.maxCount));
            const maxTokens = o.maxTokens == null ? Infinity : Math.max(0, num(o.maxTokens));
            const selected = [];
            let tokens = 0;
            for (const r of list(recs)) {
                const t = num(isObj(r) ? (r.tokens != null ? r.tokens : txt(r.text).length) : 0);
                if (selected.length + 1 > maxCount || tokens + t > maxTokens) return { selected: selected, count: selected.length, tokens: tokens, truncated: true };
                selected.push(r);
                tokens += t;
            }
            return { selected: selected, count: selected.length, tokens: tokens, truncated: false };
        }
    };

    /* ---------- X18 记忆年表导出 ---------- */
    const timeline = {
        /* 按故事内时间排序并合并同事件的多条记录。 */
        build(recs, opts) {
            const o = isObj(opts) ? opts : {};
            const rows = list(recs).filter((r) => !(o.mainlineOnly === true && isObj(r) && r.branch === true));
            const map = {};
            const order = [];
            rows.forEach((r) => {
                const t = num(isObj(r) ? r.storyTime : 0);
                const ev = txt(isObj(r) ? (r.event || r.id) : r);
                const k = t + '|' + ev;
                if (!map[k]) { map[k] = { time: t, event: ev, texts: [] }; order.push(k); }
                map[k].texts.push(txt(isObj(r) ? r.text : ''));
            });
            return order.map((k) => map[k]).sort((a, b) => a.time - b.time);
        },
        toText(entries) { return list(entries).map((e) => '[' + e.time + '] ' + e.event + '：' + list(e.texts).join('；')).join('\n'); },
        toMarkdown(entries) { return list(entries).map((e) => '- **' + e.time + '** ' + e.event + ' — ' + list(e.texts).join('；')).join('\n'); }
    };

    return {
        VERSION: VERSION,
        depreciation: depreciation,
        unsaid: unsaid,
        debt: debt,
        timecapsule: timecapsule,
        replay: replay,
        isolation: isolation,
        injectwindow: injectwindow,
        compare: compare,
        temperature: temperature,
        conflict: conflict,
        cards: cards,
        notes: notes,
        correction: correction,
        budget: budget,
        timeline: timeline
    };
});