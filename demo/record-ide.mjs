// Scena „debugger”: jednocześnie nagrywa ekran (IntelliJ, screencapture) i stronę (Playwright, połowa
// ekranu filmu). Przebieg z IntelliJ (konfiguracja „Runner” pod Debug) trafia do ostatnio otwartej karty
// www, czyli do tej strony. Potrzebne uprawnienie „Nagrywanie ekranu” dla aplikacji uruchamiającej skrypt.
//
//   node record-ide.mjs [--url http://localhost:8025] [--seconds 45]
import { chromium } from 'playwright';
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { sleep, startCapture } from './lib.mjs';

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const URL_ = opt('--url', 'http://localhost:8025');
const SECONDS = Number(opt('--seconds', 45));
mkdirSync('out', { recursive: true });

const browser = await chromium.launch();
// połowa kadru 1920x1080: strona 960x1080
const ctx = await browser.newContext({ viewport: { width: 960, height: 1080 }, deviceScaleFactor: 2, colorScheme: 'dark' });
const page = await ctx.newPage();
await page.goto(`${URL_}/?seed=debug&robots=3&rows=13&cols=19&speed=0.6`);
await page.waitForSelector('#buildChip.ok, #buildChip.warn');
await sleep(500);

for (let k = 3; k > 0; k--) { console.log(`start za ${k}…`); await sleep(1000); }
const screen = spawn('screencapture', ['-v', '-x', '-V', String(SECONDS), resolve('out/ide-screen.mov')], { stdio: 'inherit' });
const tScreen = Date.now();
const cap = await startCapture(page, resolve('out/frames-ide'), { width: 960, height: 1080 });
console.log(`NAGRYWAM ${SECONDS} s: teraz Debug „Runner” w IntelliJ (breakpoint na moveRobot), potem Resume ×3, Mute Breakpoints, Resume`);
const timer = setInterval(() => console.log(`  ${Math.round((Date.now() - tScreen) / 1000)} s`), 5000);
await new Promise((r) => screen.on('exit', r));
clearInterval(timer);
const info = await cap.stop(resolve('out/ide-page.mp4'));
writeFileSync('out/ide-sync.json', JSON.stringify({ screenStart: tScreen, pageStart: cap.t0, pageFirstFrame: cap.firstFrameMs }, null, 2));
console.log(`koniec: out/ide-screen.mov, out/ide-page.mp4 (${info.seconds.toFixed(1)} s)`);
await browser.close();
