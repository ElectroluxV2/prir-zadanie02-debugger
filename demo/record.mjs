// Film „Wrapped” z podglądu Zadania 02: Playwright steruje prawdziwą stroną (dev.mjs musi działać),
// zoom i karty są nakładane na stronę, klatki idą z CDP screencast do ffmpeg.
//
//   node record.mjs [--url http://localhost:8035] [--out out/wrapped.mp4] [--seed wrapped]
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { W, H, sleep, startCapture, installStage, zoomTo, zoomOut, rectOf, card, hideCard, caption, zoomDialog } from './lib.mjs';

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const URL_ = opt('--url', 'http://localhost:8035');
const OUT = resolve(opt('--out', 'out/wrapped.mp4'));
const SEED = opt('--seed', 'wrapped');
mkdirSync(dirname(OUT), { recursive: true });

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 2, colorScheme: 'dark' });
const page = await ctx.newPage();
// kopia zdarzeń z SSE, żeby policzyć statystyki do kart
await page.addInitScript(() => {
  const ES = window.EventSource;
  window.__ev = [];
  window.EventSource = class extends ES {
    constructor(u, o) { super(u, o); this.addEventListener('message', (m) => { try { window.__ev.push(JSON.parse(m.data)); } catch {} }); }
  };
});
await page.goto(`${URL_}/?seed=start&robots=7&rows=21&cols=33&speed=1.6&timeout=22`);
await page.waitForSelector('#buildChip.ok, #buildChip.warn');
await installStage(page);
const cap = await startCapture(page, resolve('out/frames-wrapped'));

// 1. otwarcie
await card(page, { kicker: 'Programowanie równoległe · Zadanie 02', lines: ['Twój labirynt', '<span style="color:var(--b3)">Wrapped</span>'], theme: 0 });
await sleep(3400);
await hideCard(page);
await sleep(700);

// 2. seed
const seedRect = await rectOf(page, '#params');
await zoomTo(page, { ...seedRect, width: seedRect.width * 0.62 }, { max: 2.6 });
await caption(page, 'Każdy labirynt zaczyna się od seeda', 0);
await sleep(1100);
await page.click('#seed', { clickCount: 3 });
await page.keyboard.type(SEED, { delay: 120 });
await sleep(350);
await page.keyboard.press('Enter'); // zmiana pola uruchamia przebieg
await sleep(900);
await caption(page, 'Ten sam seed = ta sama plansza i te same roboty', 0);
await sleep(1600);

// 3. mapa na żywo
await zoomTo(page, await rectOf(page, '#mapWrap'), { pad: 0.96 });
await caption(page, 'Na żywo: każdy robot na własnym wątku', 1);
await sleep(4200);
await caption(page, 'Ściany uderzone drugi raz świecą na czerwono', 2);
await sleep(3000);

// 4. tabela robotów i zdarzenia
await zoomTo(page, await rectOf(page, '#robotsList'), { max: 2.4 });
await caption(page, 'Stan każdego robota w każdej chwili', 3);
await sleep(2800);
await zoomTo(page, await rectOf(page, '#side'), { max: 1.9, pad: 0.98 });
await caption(page, 'Każde moveRobot i moveDone, po kolei', 4);
await sleep(3000);

// 5. oś czasu
const tp = await rectOf(page, '#timePane');
await zoomTo(page, { ...tp, x: tp.x + tp.width * 0.4, width: tp.width * 0.6 }, { max: 2.2 });
await caption(page, 'Oś czasu: od moveRobot do moveDone', 3);
await sleep(3200);

// 6. koniec przebiegu i podsumowanie
await page.waitForFunction(() => window.__ev.some((e) => e.type === 'end'), null, { timeout: 60000 });
await zoomOut(page);
await caption(page, '');
await sleep(1300);
await zoomDialog(page, '#summary', 1.3);
await caption(page, 'Werdykt i przyczyny, zaraz po końcu', 2);
await sleep(3800);
await caption(page, '');
await zoomDialog(page, '#summary', 1);
await sleep(700);
await page.keyboard.press('Escape');
await sleep(1100);

// 7. przewijanie czasu
const tl = await page.locator('#timeline').boundingBox();
await zoomTo(page, await rectOf(page, '#mapPane', '#timePane'), { pad: 1 });
await caption(page, 'Przewiń czas: mapa wraca do tej chwili', 1);
await sleep(900);
const y = tl.y + tl.height * 0.3;
await page.mouse.move(tl.x + tl.width * 0.97, y);
await page.mouse.down();
for (let k = 0; k <= 60; k++) { await page.mouse.move(tl.x + tl.width * (0.97 - 0.9 * k / 60), y); await sleep(45); }
for (let k = 0; k <= 40; k++) { await page.mouse.move(tl.x + tl.width * (0.07 + 0.55 * k / 40), y); await sleep(45); }
await page.mouse.up();
await sleep(900);

// 8. klawiatura
await zoomOut(page);
await caption(page, 'Klawiatura zależy od panelu: 1 · 2 · 3 · 4', 4);
for (const k of ['1', '2', '3', '4', '2']) { await page.keyboard.press(k); await sleep(650); }
await page.keyboard.press('ArrowRight'); await sleep(300);
await page.keyboard.press('ArrowRight'); await sleep(300);
await page.keyboard.press('ArrowRight'); await sleep(900);
await caption(page, '');

// 9. liczby jak w Wrapped
const st = await page.evaluate(() => {
  const ev = window.__ev;
  const end = ev.findLast((e) => e.type === 'end') ?? {};
  const resp = ev.filter((e) => e.type === 'response');
  return {
    moves: end.moves ?? resp.length,
    walls2: resp.filter((e) => e.cause === 'wall' && e.hits >= 2).length,
    collisions: resp.filter((e) => e.cause === 'robot').length,
    maxInFlight: end.maxInFlight ?? 0,
    errors: end.errors ?? ev.filter((e) => e.type === 'error').length,
    robots: end.robots ?? 0,
    exited: end.exited ?? 0,
  };
});
console.log('statystyki', st);
await card(page, { kicker: 'W tym przebiegu roboty zrobiły', count: { to: st.moves }, lines: ['ruchów'], foot: `najwięcej naraz w ruchu: ${st.maxInFlight}`, theme: 1 });
await sleep(3300);
await card(page, { kicker: 'Runner zauważył', count: { to: st.errors }, lines: ['naruszeń zasad'], foot: `${st.walls2} × ta sama ściana drugi raz · ${st.collisions} zderzeń`, theme: 2 });
await sleep(3300);
await card(page, { kicker: 'Z labiryntu wyszło', count: { to: st.exited, suffix: `/${st.robots}` }, lines: ['robotów'], foot: 'kod startowy: punkt wyjścia, nie rozwiązanie 😉', theme: 4 });
await sleep(3300);

// 10. zapowiedź debuggera (scena IDE jest nagrywana osobno)
await card(page, { kicker: 'A teraz', lines: ['Breakpoint w IntelliJ.', 'Strona czeka.'], foot: 'Runner --www pod debuggerem: przebieg na żywo obok kodu', theme: 3 });
await sleep(3300);

const info = await cap.stop(OUT);
console.log(`zapisano ${OUT}: ${info.frames} klatek, ${info.seconds.toFixed(1)} s`);
await browser.close();
