// Wspólne narzędzia nagrywania: przechwytywanie klatek (CDP screencast), zoom, karty i podpisy.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

export const W = 1920, H = 1080;
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Nagrywa stronę klatka po klatce z czasem z CDP; stop() składa mp4 o stałych 30 kl./s. */
export async function startCapture(page, dir, { width = W, height = H } = {}) {
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  const cdp = await page.context().newCDPSession(page);
  const frames = [];
  const writes = [];
  cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
    const file = join(dir, `f${String(frames.length).padStart(6, '0')}.jpg`);
    frames.push({ file, ts: metadata.timestamp });
    writes.push(Promise.resolve().then(() => writeFileSync(file, Buffer.from(data, 'base64'))));
    cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 92, maxWidth: width, maxHeight: height, everyNthFrame: 1 });
  const t0 = Date.now();
  return {
    t0,
    get firstFrameMs() { return frames.length ? frames[0].ts * 1000 : null; },
    async stop(out) {
      await cdp.send('Page.stopScreencast');
      await Promise.all(writes);
      // ostatnia klatka trwa do chwili stop
      const end = Date.now() / 1000; // metadata.timestamp to czas uniksowy w sekundach
      const lines = ['ffconcat version 1.0'];
      frames.forEach((f, i) => {
        const next = i + 1 < frames.length ? frames[i + 1].ts : end;
        lines.push(`file '${f.file}'`, `duration ${Math.max(0.001, next - f.ts).toFixed(4)}`);
      });
      lines.push(`file '${frames.at(-1).file}'`);
      const list = join(dir, 'list.ffconcat');
      writeFileSync(list, lines.join('\n') + '\n');
      const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', list,
        '-vf', `fps=30,scale=${width}:${height}:flags=lanczos,format=yuv420p`, '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', out], { stdio: 'inherit' });
      if (r.status !== 0) throw new Error('ffmpeg: ' + r.status);
      return { frames: frames.length, seconds: frames.at(-1).ts - frames[0].ts };
    },
  };
}

/** Style i funkcje strony: zoom (transform na body), karty Wrapped i podpisy (na <html>, poza zoomem). */
export async function installStage(page) {
  await page.addStyleTag({ content: STAGE_CSS });
  await page.evaluate(() => {
    document.body.style.transformOrigin = '0 0';
    document.body.style.transition = 'transform 1s cubic-bezier(.65,0,.25,1)';
    document.body.style.willChange = 'transform';
  });
}

/** Przybliża prostokąt (współrzędne strony bez zoomu) tak, żeby wypełnił ekran z marginesem. */
export async function zoomTo(page, rect, { pad = 0.9, max = 3.2 } = {}) {
  await page.evaluate(({ rect, pad, max, W, H }) => {
    const s = Math.min(max, (W / rect.width) * pad, (H / rect.height) * pad);
    let tx = W / 2 - (rect.x + rect.width / 2) * s;
    let ty = H / 2 - (rect.y + rect.height / 2) * s;
    tx = Math.min(0, Math.max(W - W * s, tx));
    ty = Math.min(0, Math.max(H - H * s, ty));
    document.body.style.transform = `translate(${tx}px, ${ty}px) scale(${s})`;
  }, { rect, pad, max, W, H });
}

export async function zoomOut(page) {
  await page.evaluate(() => { document.body.style.transform = 'none'; });
}

/** Prostokąt elementu (albo kilku) bez bieżącego zoomu. */
export async function rectOf(page, ...selectors) {
  return page.evaluate((sels) => {
    const t = document.body.style.transform;
    document.body.style.transition = 'none';
    document.body.style.transform = 'none';
    const rs = sels.map((s) => document.querySelector(s).getBoundingClientRect());
    document.body.style.transform = t;
    document.body.offsetWidth;
    document.body.style.transition = 'transform 1s cubic-bezier(.65,0,.25,1)';
    const x = Math.min(...rs.map((r) => r.left)), y = Math.min(...rs.map((r) => r.top));
    return { x, y, width: Math.max(...rs.map((r) => r.right)) - x, height: Math.max(...rs.map((r) => r.bottom)) - y };
  }, selectors);
}

/**
 * Karta na cały ekran: lines to linie tekstu (HTML), count = { to, prefix, suffix } dla
 * odliczanej liczby. theme: numer palety. Zwraca po pokazaniu; hideCard chowa.
 */
export async function card(page, { kicker = '', lines = [], count = null, foot = '', theme = 0 }) {
  await page.evaluate(({ kicker, lines, count, foot, theme }) => {
    document.getElementById('wr')?.remove();
    const el = document.createElement('div');
    el.id = 'wr';
    el.className = 'th' + theme;
    el.innerHTML = `<div class="bg"></div><div class="blob b1"></div><div class="blob b2"></div><div class="blob b3"></div>
      <div class="box">${kicker ? `<div class="k l" style="--d:0ms">${kicker}</div>` : ''}
      ${count ? `<div class="n l" style="--d:150ms">${count.prefix ?? ''}<span class="cnt">0</span>${count.suffix ?? ''}</div>` : ''}
      ${lines.map((t, i) => `<div class="t l" style="--d:${(count ? 450 : 150) + i * 160}ms">${t}</div>`).join('')}
      ${foot ? `<div class="f l" style="--d:${400 + lines.length * 160}ms">${foot}</div>` : ''}</div>`;
    document.documentElement.appendChild(el);
    requestAnimationFrame(() => el.classList.add('on'));
    if (count) {
      const span = el.querySelector('.cnt'), t0 = performance.now() + 250, dur = 1400;
      const tick = (now) => {
        const k = Math.min(1, Math.max(0, (now - t0) / dur));
        span.textContent = Math.round(count.to * (1 - Math.pow(1 - k, 3))).toLocaleString('pl-PL');
        if (k < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }
  }, { kicker, lines, count, foot, theme });
}

export async function hideCard(page) {
  await page.evaluate(() => {
    const el = document.getElementById('wr');
    if (!el) return;
    el.classList.remove('on');
    el.classList.add('off');
    setTimeout(() => el.remove(), 700);
  });
}

/** Podpis na dole ekranu (nad stroną, poza zoomem); pusty tekst chowa. */
export async function caption(page, text, theme = 0) {
  await page.evaluate(({ text, theme }) => {
    const old = document.getElementById('cap');
    if (old) { old.classList.remove('on'); setTimeout(() => old.remove(), 500); old.id = ''; }
    if (!text) return;
    const el = document.createElement('div');
    el.id = 'cap';
    el.className = 'th' + theme;
    el.innerHTML = `<span>${text}</span>`;
    document.documentElement.appendChild(el);
    requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('on')));
  }, { text, theme });
}

const STAGE_CSS = `
#wr, #cap, #wr *, #cap * { font-family: -apple-system, "SF Pro Display", "Helvetica Neue", Inter, sans-serif !important; -webkit-font-smoothing: antialiased; }
#wr { position: fixed; inset: 0; z-index: 2147483000; display: grid; place-items: center; overflow: hidden; color: #fff;
  clip-path: circle(0% at 50% 50%); transition: clip-path .75s cubic-bezier(.7,0,.2,1); }
#wr.on { clip-path: circle(150% at 50% 50%); }
#wr.off { clip-path: circle(0% at 50% 50%); transition-duration: .6s; }
#wr .bg { position: absolute; inset: 0; background: var(--g); }
#wr .blob { position: absolute; border-radius: 50%; opacity: .55; mix-blend-mode: screen; filter: blur(1px); }
#wr .b1 { width: 900px; height: 900px; left: -260px; top: -320px; background: var(--b1); animation: drift 7s ease-in-out infinite alternate; }
#wr .b2 { width: 640px; height: 640px; right: -160px; bottom: -220px; background: var(--b2); animation: drift 6s ease-in-out infinite alternate-reverse; }
#wr .b3 { width: 260px; height: 260px; right: 22%; top: 12%; background: var(--b3); border-radius: 38% 62% 55% 45%; animation: spin 9s linear infinite; }
#wr .box { position: relative; max-width: 1500px; padding: 0 80px; }
#wr .k { font-size: 40px; font-weight: 700; letter-spacing: .02em; opacity: .92; margin-bottom: 26px; }
#wr .n { font-size: 260px; font-weight: 900; letter-spacing: -.05em; line-height: .9; margin-bottom: 20px; font-variant-numeric: tabular-nums; }
#wr .t { font-size: 104px; font-weight: 900; letter-spacing: -.035em; line-height: .98; }
#wr .f { margin-top: 40px; font-size: 34px; font-weight: 600; opacity: .9; }
#wr .f code, #wr .t code { font-family: ui-monospace, "SF Mono", Menlo, monospace !important; font-weight: 700; background: rgba(0,0,0,.22); padding: 2px 14px; border-radius: 12px; }
#wr .l { opacity: 0; transform: translateY(70px) rotate(1.5deg); animation: up .8s cubic-bezier(.2,.9,.25,1.15) forwards; animation-delay: var(--d); }
@keyframes up { to { opacity: 1; transform: none; } }
@keyframes drift { to { transform: translate(120px, 80px) scale(1.15); } }
@keyframes spin { to { transform: rotate(360deg) scale(1.2); } }
.th0 { --g: linear-gradient(135deg, #1b0f3b 0%, #3d1fa8 45%, #ff3d7f 100%); --b1: #ff6ad5; --b2: #3be8ff; --b3: #c6ff3d; --c: #c6ff3d; --ct: #1b0f3b; }
.th1 { --g: linear-gradient(140deg, #032b22 0%, #0b7a55 50%, #c6ff3d 100%); --b1: #3dffb0; --b2: #f9ff6a; --b3: #ff5fa2; --c: #3dffb0; --ct: #032b22; }
.th2 { --g: linear-gradient(135deg, #3a0606 0%, #d9341e 55%, #ffb547 100%); --b1: #ff7a3d; --b2: #ffe14d; --b3: #7b5cff; --c: #ffb547; --ct: #3a0606; }
.th3 { --g: linear-gradient(140deg, #04153a 0%, #1f5bff 55%, #3be8ff 100%); --b1: #6a8bff; --b2: #3be8ff; --b3: #ff9f3d; --c: #3be8ff; --ct: #04153a; }
.th4 { --g: linear-gradient(135deg, #24062e 0%, #a1199b 50%, #ff9f3d 100%); --b1: #ff5fd2; --b2: #ffd23d; --b3: #3dffb0; --c: #ff9f3d; --ct: #24062e; }
#cap { position: fixed; left: 56px; bottom: 64px; z-index: 2147482000; pointer-events: none; }
#cap span { display: inline-block; background: var(--c); color: var(--ct); font-size: 46px; font-weight: 900; letter-spacing: -.02em;
  padding: 18px 30px 20px; border-radius: 22px; box-shadow: 0 18px 50px rgba(0,0,0,.45);
  transform: translateY(40px) scale(.92); opacity: 0; transition: transform .55s cubic-bezier(.2,.9,.25,1.2), opacity .35s; }
#cap.on span { transform: none; opacity: 1; }
`;

/** Dialog jest w top-layer (poza body), więc przybliżamy go osobno. */
export async function zoomDialog(page, sel, s) {
  await page.evaluate(({ sel, s }) => {
    const d = document.querySelector(sel);
    d.style.transition = 'transform 1s cubic-bezier(.65,0,.25,1)';
    d.style.transform = s === 1 ? 'none' : `scale(${s})`;
  }, { sel, s });
}
