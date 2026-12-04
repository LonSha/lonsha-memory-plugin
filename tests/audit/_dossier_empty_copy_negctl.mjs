/**
 * [P1-14 负控制] 证明 scan_dossier_empty_copy 的三段口径都在承重。
 * 三个实验各自把「门该抓的东西」塞进去，若门仍绿，说明这一段是装饰品。
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { scan, sliceDossier } from './scan_dossier_empty_copy.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const P = path.join(ROOT, 'settings-ui.js');
const ui = readFileSync(P, 'utf8');

const base = scan(ui);
if (!base.ok) { console.log('x 基线就不绿，负控制无意义'); process.exit(1); }

function trial(name, mutate, expectWord) {
    const mutated = mutate(ui);
    if (mutated === ui) { console.log('x ' + name + '：改造没生效（锚点失配）'); process.exit(1); }
    const r = scan(mutated);
    const hit = !r.ok && r.failures.some((f) => f.includes(expectWord));
    console.log((hit ? 'OK ' : 'x ') + name + ' -> ok=' + r.ok
        + ' | ' + (r.failures.join(' ; ').slice(0, 120) || '（无失败项）'));
    return hit;
}

// A：分支内塞一个禁用同形词
const ncA = trial('A 注入「暂无数据」', (s) => {
    const seg = sliceDossier(s);
    const anchor = '<div class="ls-hint">只画档案里写下来的连接';
    if (!seg.includes(anchor)) throw new Error('锚点失配');
    return s.replace(anchor, '<div class="ls-hint">暂无数据');
}, '禁用同形词');

// B：把「判不了」这一档的词全部抹掉
const ncB = trial('B 抹掉「判不了」档', (s) => {
    let out = s.split('判不了').join('后续再说').split('不可知').join('后续再说');
    return out === s ? s : out;
}, '判不了');

// C：把一条「另有」的自证词去掉，只留「更多内容请查看」
const ncC = trial('C 抹掉上限自证', (s) => {
    const anchor = ' 处没显示（只列前 ';
    if (!s.includes(anchor)) throw new Error('锚点失配');
    return s.replace(anchor, ' 处内容较多（更多内容请查看');
}, '另有');

process.exitCode = (ncA && ncB && ncC) ? 0 : 1;