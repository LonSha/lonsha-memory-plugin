/**
 * [P1-18 负控制] 证明 scan_dossier_narrow 的每一条口径都在承重。
 * 四个实验各自把「门该抓的东西」塞进去，若门仍绿，说明那一条是装饰品。
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { scan, sliceDossier } from './scan_dossier_narrow.mjs';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const ui = readFileSync(path.join(ROOT, 'settings-ui.js'), 'utf8');

const base = scan(ui);
if (!base.ok) { console.log('x 基线就不绿，负控制无意义'); process.exit(1); }

const ANCHOR = '<div class="ls-hint">只画档案里写下来的连接';
if (!sliceDossier(ui).includes(ANCHOR)) { console.log('x 注入锚点失配'); process.exit(1); }

function trial(name, mutate, expectWord) {
    const mutated = mutate(ui);
    if (mutated === ui) { console.log('x ' + name + '：改造没生效（锚点失配）'); process.exit(1); }
    const r = scan(mutated);
    const hit = !r.ok && r.failures.some((f) => f.includes(expectWord));
    console.log((hit ? 'OK ' : 'x ') + name + ' -> ok=' + r.ok
        + ' | ' + (r.failures.join(' ; ').slice(0, 120) || '（无失败项）'));
    return hit;
}

// 1 定宽
const n1 = trial('1 注入 style="width:320px"', (s) =>
    s.replace(ANCHOR, '<div class="ls-hint" style="width:320px">只画档案里写下来的连接'), '定宽');

// 2 nowrap
const n2 = trial('2 注入 white-space:nowrap', (s) =>
    s.replace(ANCHOR, '<div class="ls-hint" style="white-space:nowrap">只画档案里写下来的连接'), 'nowrap');

// 3 长不可断串（45 个 ASCII，门槛是 ≥41）
const LONG = 'examplehash' + 'x'.repeat(34);
if (LONG.length < 45) throw new Error('长串长度不对：' + LONG.length);
const n3 = trial('3 注入 45 字符长串', (s) =>
    s.replace(ANCHOR, '<div class="ls-hint">' + LONG), '长串');

// 4 样式兜底被抽掉
const n4 = trial('4 抽掉 .ls-hint 换行兜底', (s) => {
    const i = s.indexOf('.ls-hint {');
    if (i < 0) return s;
    const j = s.indexOf('}', i);
    const body = s.slice(i, j).split('overflow-wrap: anywhere;').join('').split('word-break: break-word;').join('');
    return s.slice(0, i) + body + s.slice(j);
}, 'ls-hint');

process.exitCode = (n1 && n2 && n3 && n4) ? 0 : 1;