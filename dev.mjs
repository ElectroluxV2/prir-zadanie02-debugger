#!/usr/bin/env node
// Serwer deweloperski Zadania 02 (Node, bez zależności z npm).
//
//   node dev.mjs [--port 8025]      (albo ./zad02.sh dev, albo konfiguracja IntelliJ "www")
//
// - kompiluje src/ + runner/ + solution/ (javac 25) i robi to ponownie po każdej zmianie
//   pliku .java; po udanej kompilacji ponownie uruchamia aktywne przebiegi,
// - seed z URL jest identyfikatorem sesji współdzielonej przez karty z tym samym ziarnem;
//   java Runner dostaje jej parametry (rows, cols, robots, loops, speed, timeout), a zdarzenia NDJSON
//   idą do przeglądarki przez SSE (/events),
// - serwuje web/ i przeładowuje karty po zmianie w web/,
// - POST /api/stop?session=SEED zabija bieżący przebieg seeda (przycisk Przerwij),
// - przebieg z IDE: java Runner --www (konfiguracja IntelliJ "Runner", Run albo Debug) łączy się
//   na porcie PORT+1, dostaje parametry ostatnio otwartej karty i wysyła do niej zdarzenia; po
//   odświeżeniu strony aktywny przebieg i jego zdarzenia są ponownie podpinane; puls co
//   250 ms, jego brak ponad 1 s to „wstrzymany” (debugger zatrzymał JVM),
// - POST /api/open?file=X.java&line=N otwiera plik źródłowy w IntelliJ IDEA (linie stosu na stronie),
// - GET /api/suite: lista testów serii „A teraz mnie wypierdol” (runner/RunnerScenarios.java);
//   test to zwykły przebieg z parametrem scenario=mapa/wariant.
import { createServer } from 'node:http';
import { createServer as createTcpServer } from 'node:net';
import { spawn, spawnSync } from 'node:child_process';
import { watch, readdirSync, existsSync, rmSync, renameSync, mkdirSync, readFileSync, statSync } from 'node:fs';
import { join, extname, dirname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';

const ROOT = dirname(fileURLToPath(import.meta.url));
const WEB = join(ROOT, 'web');
const OUT = join(ROOT, 'out');
const CLASSES = join(OUT, 'classes');
const SOURCE_DIRS = ['src', 'runner', 'solution'];

const argv = process.argv.slice(2);
const opt = (name, def) => { const i = argv.indexOf(name); return i >= 0 && argv[i + 1] ? argv[i + 1] : def; };
const PORT = Number(opt('--port', process.env.PORT || 8025));
const LINK_PORT = PORT + 1;

const JAVA_HOME = findJavaHome();
const JAVAC = join(JAVA_HOME, 'bin', 'javac');
const JAVA = join(JAVA_HOME, 'bin', 'java');

function findJavaHome() {
  const is25 = (home) => /"25[".]/.test(spawnSync(join(home, 'bin', 'java'), ['-version'], { encoding: 'utf8' }).stderr || '');
  if (process.env.JAVA_HOME && is25(process.env.JAVA_HOME)) return process.env.JAVA_HOME;
  const r = spawnSync('/usr/libexec/java_home', ['-v', '25'], { encoding: 'utf8' });
  if (r.status === 0 && r.stdout.trim()) return r.stdout.trim();
  console.error('Brak JDK 25: brew install openjdk@25 (README, sekcja 1)');
  process.exit(1);
}

// ---------- kompilacja ----------

let build = { n: 0, ok: false, building: false, output: 'jeszcze nie zbudowano', ms: 0, solution: false, at: null };
let rebuildQueued = false;

function javaFiles() {
  return SOURCE_DIRS.flatMap((d) => {
    const dir = join(ROOT, d);
    if (!existsSync(dir)) return [];
    return readdirSync(dir).filter((f) => f.endsWith('.java')).map((f) => join(d, f));
  });
}

function run(cmd, args) {
  return new Promise((res) => {
    const p = spawn(cmd, args, { cwd: ROOT });
    let out = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { out += d; });
    p.on('close', (code) => res({ code, out }));
    p.on('error', (e) => res({ code: -1, out: String(e) }));
  });
}

async function rebuild(reason) {
  if (build.building) { rebuildQueued = true; return; }
  build.building = true;
  for (const s of sessions) if (!s.ext) stopRun(s, 'kompilacja'); // przebiegu z IDE nie ruszamy
  broadcast({ type: 'building', reason });
  const t0 = Date.now();
  const files = javaFiles();
  const next = join(OUT, 'classes-next');
  rmSync(next, { recursive: true, force: true });
  mkdirSync(next, { recursive: true });
  const { code, out } = await run(JAVAC, ['--release', '25', '-encoding', 'UTF-8', '-Xlint:all,-serial', '-d', next, ...files]);
  if (code === 0) {
    rmSync(CLASSES, { recursive: true, force: true });
    renameSync(next, CLASSES);
  }
  build = {
    n: build.n + 1, ok: code === 0, building: false, output: out.trim(), ms: Date.now() - t0,
    solution: files.some((f) => f.endsWith('RobotEscapeCoordinator.java')), at: new Date().toISOString(),
    files: files.map((f) => f.split('/').pop()),
  };
  const head = `[${new Date().toLocaleTimeString()}] kompilacja #${build.n} (${reason}): ${build.ok ? 'OK' : 'BŁĄD'} w ${build.ms} ms`;
  console.log(head + (build.output ? '\n' + build.output : ''));
  broadcast({ type: 'build', ...build });
  if (rebuildQueued) { rebuildQueued = false; return rebuild('kolejne zmiany'); }
  // karta po przebiegu z IDE czeka na jawne uruchomienie (trójkąt, zmiana parametrów), żeby wynik nie zniknął
  if (build.ok) for (const s of sessions) if (!s.hold) startRun(s);
}

// ---------- przebiegi (jeden seed = jedna współdzielona sesja) ----------

const sessions = new Set();

function cleanParams(q) {
  const p = {};
  const seed = q.get('seed');
  p.seed = seed && /^[\w-]{1,40}$/.test(seed) ? seed : Math.random().toString(36).slice(2, 8);
  const num = (k, lo, hi, int) => {
    const v = q.get(k);
    if (v === null || v === '') return;
    const n = Number(v);
    if (Number.isFinite(n) && n >= lo && n <= hi) p[k] = int ? Math.round(n) : n;
  };
  num('rows', 5, 99, true); num('cols', 5, 99, true); num('robots', 1, 200, true);
  num('loops', 0, 1); num('speed', 0.01, 100); num('timeout', 0.1, 3600);
  const sc = q.get('scenario'); // test z serii „A teraz mnie wypierdol” (RunnerScenarios)
  if (sc && /^[a-z0-9-]{1,30}\/[a-z0-9-]{1,30}$/.test(sc)) p.scenario = sc;
  return p;
}

function send(s, obj) {
  if (obj.type === 'start') {
    s.replay = [];
    s.keepHistory = true;
  }
  sendRaw(s, JSON.stringify(obj));
}
function sendRaw(s, json) {
  if (s.keepHistory) s.replay.push(json);
  writeRaw(s, json);
}
function writeRaw(s, json) {
  if (s.responses) {
    for (const res of s.responses.values()) writeResponse(res, json);
  } else writeResponse(s.res, json);
}
function writeResponse(res, json) {
  if (res && !res.destroyed && res.writable) res.write(`data: ${json}\n\n`);
}
function broadcast(obj) { for (const s of sessions) send(s, obj); }

function stopRun(s, why) {
  if (s.ext) {
    const sock = s.ext;
    detachExt(s);
    sock.destroy(); // runner z IDE kończy się sam przy następnym zapisie do gniazda
    send(s, { type: 'stopped', reason: why, external: true });
    return;
  }
  if (!s.proc) return;
  const p = s.proc;
  s.proc = null;
  p.kill('SIGKILL');
  send(s, { type: 'stopped', reason: why });
}

function startRun(s) {
  stopRun(s, 'nowy przebieg');
  if (!build.ok) { send(s, { type: 'build', ...build }); return; }
  const args = ['-Dfile.encoding=UTF-8', '-cp', CLASSES, 'Runner'];
  for (const [k, v] of Object.entries(s.params)) args.push('--' + k, String(v));
  s.runNo++;
  send(s, { type: 'start', session: s.id, run: s.runNo, params: s.params, build: build.n, solution: build.solution, warnings: build.output });
  const proc = spawn(JAVA, args, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  s.proc = proc;
  createInterface({ input: proc.stdout }).on('line', (line) => {
    if (s.proc !== proc) return;
    if (line.startsWith('{')) sendRaw(s, line);
    else send(s, { type: 'log', stream: 'jvm', text: line });
  });
  createInterface({ input: proc.stderr }).on('line', (line) => {
    if (s.proc === proc) send(s, { type: 'log', stream: 'jvm-err', text: line });
  });
  proc.on('exit', (code, signal) => {
    if (s.proc !== proc) return;
    s.proc = null;
    send(s, { type: 'exit', code, signal });
  });
}

// ---------- przebieg z IDE (java Runner --www) ----------

function detachExt(s) {
  clearInterval(s.extTimer);
  s.ext = null;
  s.extTimer = null;
}

const linkServer = createTcpServer((sock) => {
  sock.setNoDelay(true);
  const s = [...sessions].reverse().find((x) => x.res); // ostatnia aktywna karta
  if (!s) { sock.end('!brak otwartej karty, otwórz http://localhost:' + PORT + '/\n'); return; }
  stopRun(s, 'przebieg z IDE');
  s.hold = true;
  s.ext = sock;
  s.runNo++;
  const args = Object.entries(s.params).map(([k, v]) => `--${k} ${v}`).join(' ');
  sock.write(`karta ${s.id}, przebieg #${s.runNo}|${args}\n`);
  send(s, { type: 'start', session: s.id, run: s.runNo, params: s.params, build: build.n, external: true });
  console.log(`[${new Date().toLocaleTimeString()}] przebieg z IDE -> karta ${s.id} (${args})`);
  let lastBeat = Date.now(), suspended = false;
  s.extTimer = setInterval(() => {
    if (!suspended && Date.now() - lastBeat > 1000) { suspended = true; send(s, { type: 'suspended', since: lastBeat }); }
  }, 250);
  createInterface({ input: sock }).on('line', (line) => {
    if (s.ext !== sock) return;
    if (line === '{"type":"hb"}') {
      lastBeat = Date.now();
      if (suspended) { suspended = false; send(s, { type: 'resumed' }); }
      return;
    }
    if (line.startsWith('{')) sendRaw(s, line);
  });
  const done = () => {
    if (s.ext !== sock) return;
    detachExt(s);
    send(s, { type: 'exit', code: null, external: true });
    if (!s.res) {
      sessions.delete(s);
      s.keepHistory = false;
      s.replay = [];
    }
  };
  sock.on('close', done);
  sock.on('error', done);
});
linkServer.on('error', (e) => console.error(`port ${LINK_PORT} (przebiegi z IDE): ${e.message}`));

// ---------- otwieranie plików w IntelliJ IDEA ----------

function ideaCommand() {
  if (process.env.ZAD02_IDE) return [process.env.ZAD02_IDE];
  const which = spawnSync('/bin/sh', ['-lc', 'command -v idea'], { encoding: 'utf8' }).stdout.trim();
  if (which) return [which];
  const toolbox = join(process.env.HOME || '', 'Library/Application Support/JetBrains/Toolbox/scripts/idea');
  if (existsSync(toolbox)) return [toolbox];
  return ['open', '-na', 'IntelliJ IDEA', '--args']; // macOS: aplikacja z /Applications albo ~/Applications
}

function openInIde(name, line) {
  if (!/^[\w$]+\.java$/.test(name)) return null;
  const rel = SOURCE_DIRS.map((d) => join(d, name)).find((f) => existsSync(join(ROOT, f)));
  if (!rel) return null;
  const [cmd, ...pre] = ideaCommand();
  const args = [...pre, ...(line > 0 ? ['--line', String(line)] : []), join(ROOT, rel)];
  spawn(cmd, args, { detached: true, stdio: 'ignore' }).on('error', (e) => console.error('IDEA: ' + e.message)).unref();
  return rel;
}

// ---------- HTTP ----------

// Lista testów serii z runnera (java Runner --suite-list), od nowa po każdej kompilacji.
let suiteCache = null;
async function suiteList() {
  if (suiteCache?.build === build.n) return suiteCache.tests;
  const { code, out } = await run(JAVA, ['-Dfile.encoding=UTF-8', '-cp', CLASSES, 'Runner', '--suite-list']);
  const line = out.split('\n').find((l) => l.startsWith('{"type":"suite"'));
  if (code !== 0 || !line) throw new Error(out.trim() || `kod ${code}`);
  suiteCache = { build: build.n, tests: JSON.parse(line).tests };
  return suiteCache.tests;
}

const TYPES = { '.mp4': 'video/mp4', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };

const server = createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/events') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
    res.write('retry: 1000\n\n');
    const params = cleanParams(url.searchParams);
    const resumed = [...sessions].reverse().find((x) => x.params.seed === params.seed);
    const s = resumed || { id: params.seed, params, proc: null, runNo: 0, ext: null, hold: url.searchParams.get('run') !== '1', replay: [], keepHistory: false, responses: new Map() };
    s.responses ||= new Map();
    if (resumed) { sessions.delete(s); sessions.add(s); }
    const viewerId = Symbol();
    s.responses.set(viewerId, res);
    s.res = res;
    sessions.add(s);
    const ping = setInterval(() => { if (!res.destroyed) res.write(': ping\n\n'); }, 15000);
    res.on('close', () => {
      clearInterval(ping);
      if (s.responses.get(viewerId) !== res) return;
      s.responses.delete(viewerId);
      if (s.res === res) s.res = [...s.responses.values()].at(-1) || null;
      if (s.res) return;
      if (s.ext) return; // przebieg z IDE żyje dalej; nowa strona odtworzy jego historię
      sessions.delete(s);
      stopRun(s, 'karta zamknięta');
    });
    if (resumed) {
      writeResponse(res, JSON.stringify({ type: 'build', ...build }));
      for (const json of s.replay) writeResponse(res, json);
      if (url.searchParams.get('run') === '1') startRun(s);
    } else if (build.building) send(s, { type: 'building', reason: 'w toku' });
    else {
      send(s, { type: 'build', ...build });
      if (url.searchParams.get('run') === '1') startRun(s);
    }
    return;
  }
  if (url.pathname === '/api/stop' && req.method === 'POST') {
    // czerwony przycisk "Przerwij": zabija proces java Runner tej karty (do następnej kompilacji / Uruchom)
    const s = [...sessions].find((x) => x.id === url.searchParams.get('session'));
    const running = !!(s?.proc || s?.ext);
    if (running) stopRun(s, 'przerwany');
    res.writeHead(s ? 200 : 404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ stopped: running }));
    return;
  }
  if (url.pathname === '/api/open' && req.method === 'POST') {
    const rel = openInIde(url.searchParams.get('file') || '', Number(url.searchParams.get('line')) || 0);
    res.writeHead(rel ? 200 : 404, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ opened: rel }));
    return;
  }
  if (url.pathname === '/api/suite') {
    if (!build.ok) { res.writeHead(409, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: 'kompilacja nie przeszła' })); return; }
    suiteList().then((tests) => {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ tests }));
    }, (e) => {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: String(e.message || e) }));
    });
    return;
  }
  if (url.pathname === '/api/status') {
    res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
    res.end(JSON.stringify({ build, sessions: sessions.size, linkPort: LINK_PORT, runsDir: join(ROOT, 'przebiegi') }));
    return;
  }
  const rel = url.pathname === '/' ? 'index.html' : decodeURIComponent(url.pathname.slice(1));
  const file = resolve(WEB, rel);
  if (!file.startsWith(WEB + sep) || !existsSync(file) || !statSync(file).isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('404 ' + url.pathname);
    return;
  }
  const type = TYPES[extname(file)] || 'application/octet-stream';
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  if (range && type === 'video/mp4') { // film z serii testów: przeglądarka pobiera wideo kawałkami
    const data = readFileSync(file);
    const start = range[1] ? Number(range[1]) : Math.max(0, data.length - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), data.length - 1) : data.length - 1;
    res.writeHead(206, { 'Content-Type': type, 'Content-Range': `bytes ${start}-${end}/${data.length}`, 'Accept-Ranges': 'bytes', 'Content-Length': end - start + 1 });
    res.end(data.subarray(start, end + 1));
    return;
  }
  res.writeHead(200, { 'Content-Type': type, 'Cache-Control': 'no-store', ...(type === 'video/mp4' ? { 'Accept-Ranges': 'bytes' } : {}) });
  res.end(readFileSync(file));
});

// ---------- obserwowanie plików ----------

function debounce(fn, ms) {
  let t = null;
  const changed = new Set();
  return (name) => {
    changed.add(name);
    clearTimeout(t);
    t = setTimeout(() => { const names = [...changed]; changed.clear(); fn(names); }, ms);
  };
}

const onJava = debounce((names) => rebuild('zmiana: ' + names.join(', ')), 150);
for (const d of SOURCE_DIRS) {
  const dir = join(ROOT, d);
  if (!existsSync(dir)) mkdirSync(dir, { recursive: true });
  watch(dir, (ev, f) => { if (f && f.endsWith('.java')) onJava(`${d}/${f}`); });
}
const onWeb = debounce(() => broadcast({ type: 'reload' }), 100);
watch(WEB, { recursive: true }, (ev, f) => { if (f && !f.startsWith('.')) onWeb(f); });

const quit = () => { for (const s of sessions) { s.proc?.kill('SIGKILL'); s.ext?.destroy(); } process.exit(0); };
process.on('SIGINT', quit);
process.on('SIGTERM', quit);

linkServer.listen(LINK_PORT, '127.0.0.1');
server.listen(PORT, '127.0.0.1', () => {
  console.log(`Zadanie 02: http://localhost:${PORT}/   (JDK: ${JAVA_HOME}; przebiegi z IDE: port ${LINK_PORT})`);
  console.log(`obserwowane: ${SOURCE_DIRS.map((d) => d + '/*.java').join(', ')}, web/; Ctrl-C kończy`);
  rebuild('start');
});
