// Składa film: out/wrapped.mp4 (record.mjs) + scena split IntelliJ | strona (record-ide.mjs)
// + karta końcowa, do out/final.mp4 (1920x1080, 30 kl./s), i zapowiedź teaser.gif.
//
//   node compose.mjs [--from 16.3] [--to 42] [--resume 26.8] [--crop 1600:1800:40:0]
// --from/--to: fragment nagrania IDE (s), --resume: chwila pierwszego Resume (zmiana napisu), --crop: kadr ekranu z IntelliJ (w:h:x:y, proporcje 8:9).
import { chromium } from 'playwright';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { W, H, sleep, startCapture, installStage, card, hideCard } from './lib.mjs';

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const FROM = Number(opt('--from', 16.3)), TO = Number(opt('--to', 42));
const CROP = opt('--crop', '1600:1800:40:0');
const SPLIT = TO - FROM;
const out = (f) => resolve('out', f);
const sync = JSON.parse(readFileSync(out('ide-sync.json'), 'utf8'));
// przesunięcie strony względem ekranu (ms -> s); oba nagrania ruszają prawie razem
const pageOffset = ((sync.pageFirstFrame ?? sync.pageStart) - sync.screenStart) / 1000;

function ff(args) {
  const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', ...args], { stdio: 'inherit' });
  if (r.status !== 0) throw new Error('ffmpeg ' + r.status);
}
const dur = (f) => Number(spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f], { encoding: 'utf8' }).stdout);

// 1. karta końcowa i podpisy (PNG z przezroczystością) z tej samej strony co karty Wrapped
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2 });
const page = await ctx.newPage();
await page.setContent('<html style="background:#111"><body style="margin:0"></body></html>');
await installStage(page);
const cap = await startCapture(page, out('frames-outro'));
await card(page, { kicker: 'Zadanie 02 · roboty w labiryncie', lines: ['Debuguj wątki,', 'nie zgaduj.'], foot: '<code>./zad02.sh dev</code> · konfiguracje www i Runner w IntelliJ', theme: 0 });
await sleep(4600);
await cap.stop(out('outro.mp4'));

async function pill(text, file, theme) {
  await page.setContent(`<html><body style="margin:0;background:transparent"><div id="p" class="th${theme}" style="display:inline-block;padding:24px">
    <span style="display:inline-block;background:var(--c);color:var(--ct);font:900 40px -apple-system,'SF Pro Display',sans-serif;letter-spacing:-.02em;padding:16px 28px 18px;border-radius:20px;box-shadow:0 14px 40px rgba(0,0,0,.5)">${text}</span></div></body></html>`);
  await installStage(page);
  await page.locator('#p').screenshot({ path: out(file), omitBackground: true, scale: 'css' });
}
await pill('IntelliJ: breakpoint na moveRobot', 'cap-ide.png', 3);
await pill('Strona: „wstrzymany”, czeka na debugger', 'cap-page1.png', 2);
await pill('Resume → kolejne ruchy na żywo', 'cap-page2.png', 1);
await browser.close();

// 2. scena split: IntelliJ (kadr 8:9) po lewej, strona po prawej, napisy, kreska podziału
const pFrom = Math.max(0, FROM - pageOffset);
const T1 = Math.min(SPLIT, Number(opt('--resume', 26.8)) - FROM); // do tej chwili „wstrzymany”, potem „Resume”
ff(['-ss', String(FROM), '-t', String(SPLIT), '-i', out('ide-screen.mov'),
  '-ss', String(pFrom), '-t', String(SPLIT), '-i', out('ide-page.mp4'),
  '-i', out('cap-ide.png'), '-i', out('cap-page1.png'), '-i', out('cap-page2.png'),
  '-filter_complex',
  `[0:v]fps=30,crop=${CROP},scale=960:1080:flags=lanczos,setsar=1[l];` +
  `[1:v]fps=30,scale=960:1080,setsar=1[r];` +
  `[l][r]hstack=2,drawbox=x=958:y=0:w=4:h=1080:color=0x3be8ff@0.9:t=fill[s];` +
  `[s][2:v]overlay=x=40:y=H-h-40[a];` +
  `[a][3:v]overlay=x=1000:y=H-h-40:enable='lt(t,${T1})'[b];` +
  `[b][4:v]overlay=x=1000:y=H-h-40:enable='gte(t,${T1})',format=yuv420p[v]`,
  '-map', '[v]', '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-r', '30', out('split.mp4')]);

// 3. całość: przenikanie między scenami
const d1 = dur(out('wrapped.mp4')), d2 = dur(out('split.mp4')), X = 0.6;
ff(['-i', out('wrapped.mp4'), '-i', out('split.mp4'), '-i', out('outro.mp4'), '-filter_complex',
  `[0:v]fps=30,setsar=1,format=yuv420p[a];[1:v]fps=30,setsar=1,format=yuv420p[b];[2:v]fps=30,setsar=1,format=yuv420p[c];` +
  `[a][b]xfade=transition=fade:duration=${X}:offset=${(d1 - X).toFixed(3)}[ab];` +
  `[ab][c]xfade=transition=circleopen:duration=${X}:offset=${(d1 + d2 - 2 * X).toFixed(3)},format=yuv420p[v]`,
  '-map', '[v]', '-c:v', 'libx264', '-preset', 'slow', '-crf', '19', '-movflags', '+faststart', out('final.mp4')]);

// 4. GIF-zapowiedź ~10 s do README (w repo): karta, mapa na żywo, liczby, debugger
const GIF = resolve('teaser.gif');
const parts = [[0.5, 2.2], [14, 2.8], [46.5, 2.2], [d1 + 6, 2.8]];
const sel = parts.map(([s, l]) => `between(t,${s},${s + l})`).join('+');
ff(['-i', out('final.mp4'), '-filter_complex',
  `[0:v]select='${sel}',setpts=N/(12*TB),fps=12,scale=720:-1:flags=lanczos,split[x][y];[x]palettegen=max_colors=128:stats_mode=diff[p];[y][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle`,
  GIF]);
console.log(`final.mp4: ${dur(out('final.mp4')).toFixed(1)} s; teaser.gif gotowy`);
