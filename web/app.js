// Podgląd przebiegu Zadania 02: mapa (canvas), oś czasu ruchów i lista wywołań interfejsu.
// Zdarzenia przychodzą z dev.mjs przez SSE (/events); ich format opisuje runner/RunnerOut.java.
// Stan planszy w chwili T liczymy, odtwarzając zdarzenia z t <= T (do przodu przyrostowo).

const $ = (id) => document.getElementById(id);
const DIR = { UP: [-1, 0], DOWN: [1, 0], LEFT: [0, -1], RIGHT: [0, 1] };
const ARROW = { UP: '↑', DOWN: '↓', LEFT: '←', RIGHT: '→' };
// Kolory rysowania z motywu (zmienne CSS w style.css), odświeżane przy zmianie motywu.
const C = {};
function loadColors() {
  const cs = getComputedStyle(document.documentElement);
  const v = (name) => cs.getPropertyValue(name).trim();
  Object.assign(C, {
    wall: v('--wall'), seen: v('--seen'), exit: v('--exit'), err: v('--err'), warn: v('--warn'),
    ok: v('--ok'), fail: v('--fail'), exitc: v('--exitc'), muted: v('--muted'),
    board: v('--c-board'), grid: v('--c-grid'), pending: v('--c-pending'), call: v('--c-call'),
    axisBg: v('--c-axis-bg'), tick: v('--c-tick'), label: v('--c-label'), stripe: v('--c-stripe'),
    laneSel: v('--c-lane-sel'), cursor: v('--c-cursor'), ring: v('--c-ring'), mdone: v('--c-mdone'),
    robotEdge: v('--c-robot-edge'), onColor: v('--c-on-color'), robotL: v('--robot-l'), focus: v('--focus-ring'),
  });
}

// Motyw jak w systemie (prefers-color-scheme); data-theme ustawia też skrypt w <head>.
const darkQuery = matchMedia('(prefers-color-scheme: dark)');
function applyTheme() {
  document.documentElement.dataset.theme = darkQuery.matches ? 'dark' : 'light';
  loadColors();
  if (S.init) recolorRobots();
  draw();
}
function robotColor(k) { return `hsl(${(k * 137.508 + 150) % 360}deg 62% ${C.robotL})`; }
function recolorRobots() {
  for (const [id, k] of S.order) S.color.set(id, robotColor(k));
  robotsTableFor = null; // tabela robotów ma kolory w kropkach
  rebuildRows();
}
const PARAMS = ['seed', 'rows', 'cols', 'robots', 'speed', 'loops', 'timeout', 'scenario'];

// Wyjaśnienia statystyk: element z data-help="klucz" pokazuje popover (najechanie, fokus, kliknięcie).
const HELP = {
  size: ['Rozmiar planszy', 'Wiersze × kolumny, razem z brzegiem ze ścian. Tyle samo dostaje rozwiązanie w boardSize(rows, cols). Pola numerujemy od 0: (wiersz, kolumna).'],
  inFlight: ['Roboty w ruchu', 'Ile robotów w chwili kursora ma zlecony ruch (moveRobot) i czeka na jego wynik (moveDone). Więcej niż 1 oznacza jednoczesne ruchy, których wymaga zadanie, gdy roboty mają wolne miejsce.'],
  exited: ['Wyszło', 'Ile robotów do chwili kursora dostało EXIT_FOUND i zniknęło z planszy / ile robotów jest w przebiegu. Przebieg jest zaliczony, gdy wyjdą wszystkie, a moveRobotsToExit się zakończy.'],
  errors: ['Błędy', 'Naruszenia zasad zadania do chwili kursora (czerwone na osi czasu i na liście): ponowne uderzenie w tę samą ścianę, zderzenie robotów, ruch zlecony z innego wątku, jeden wątek dla kilku robotów, moveRobot przed końcem moveDone, wywołanie trwające ponad 100 ms, wyjątek, robot, który nie wyszedł. Na teście prowadzącego każdy taki błąd kosztuje punkty.'],
  warnings: ['Uwagi', 'Podejrzane zachowanie, niekoniecznie błąd: wątek robota aktywny (RUNNABLE) w chwili wyniku ruchu, czyli prawdopodobnie aktywne czekanie zamiast uśpienia, albo brak jednoczesnych ruchów w całym przebiegu.'],
  clock: ['Czas', 'Pierwsza liczba: chwila kursora (stan mapy, tabeli i liczników jest z tej chwili). Druga: czas ostatniego zdarzenia. „koniec”: czas trwania moveRobotsToExit. Wszystko w ms od startu runnera (JVM).'],
  build: ['Kompilacja', 'Numer kolejnej kompilacji src/, runner/ i solution/ przez javac 25 i jej czas. Kompilacja rusza sama po każdym zapisie pliku .java, a po udanej aktywny przebieg uruchamia się od nowa. „brak rozwiązania”: nie ma solution/RobotEscapeCoordinator.java.'],
  endExited: ['Wyszło (cały przebieg)', 'Roboty, które dostały EXIT_FOUND / wszystkie roboty.'],
  endMoves: ['Ruchy', 'Liczba ruchów z wynikiem (moveDone) w całym przebiegu, także nieudanych (FAILURE) i odrzuconych przez zderzenie.'],
  endMs: ['Czas przebiegu', 'Ile trwało moveRobotsToExit, od wywołania do powrotu (albo do limitu czasu).'],
  endErrors: ['Błędy (cały przebieg)', 'Wszystkie naruszenia zasad w przebiegu, także te zgłoszone na końcu (robot nie wyszedł, wątek sterujący działa dalej, limit czasu).'],
  endWarnings: ['Uwagi (cały przebieg)', 'Wszystkie ostrzeżenia w przebiegu: aktywne czekanie, brak jednoczesnych ruchów.'],
  maxInFlight: ['Najwięcej naraz w ruchu', 'Największa liczba robotów, które jednocześnie czekały na wynik ruchu. 1 przy kilku robotach znaczy, że roboty ruszały się po kolei, a zadanie wymaga ruchów jednoczesnych.'],
  delay: ['Czas ruchu', 'Każdy ruch trwa losowo tyle milisekund (60–220 ms podzielone przez tempo), osobno dla każdego ruchu, więc roboty nie mają równego tempa, tak jak na teście.'],
  colRobot: ['Robot', 'Identyfikator z getRobotID(). To różne liczby, nie po kolei: rozwiązanie nie powinno zakładać numeracji 0..n-1. Kliknięcie wiersza filtruje listę zdarzeń.'],
  colState: ['Stan robota', '„ruch ↑ z r,c”: ruch zlecony, czeka na moveDone. „moveDone (r,c)”: wynik przekazany, metoda moveDone jeszcze trwa. „stoi r,c”: nic nie zlecone. „wyszedł”: dostał EXIT_FOUND. Stan z chwili kursora.'],
  colMoves: ['Ruchy robota', 'Ruchy tego robota z wynikiem (moveDone) do chwili kursora, także nieudane (FAILURE).'],
  save: ['Zapisz przebieg (⌘S / Ctrl+S)', 'Zapisuje bieżący przebieg (wszystkie zdarzenia, także gdy jeszcze trwa) do pliku .ndjson w folderze przebiegów w repo. Przy pierwszym zapisie przeglądarka pyta o folder i potem go pamięta.'],
  runs: ['Zapisane przebiegi (O)', 'Lista plików z folderu przebiegów: kliknięcie odtwarza przebieg na stronie bez serwera. Można też zmienić folder albo otworzyć pojedynczy plik (albo upuścić go na stronę).'],
  connecting: ['Połączenie z IDE', 'W IntelliJ IDEA uruchom konfigurację Runner: wybierz Debug albo zwykłe Run zieloną strzałką w prawym górnym rogu. Połączenie pojawi się tutaj.'],
  runIndependently: ['Uruchomienie na serwerze', 'Kliknięcie Uruchom rozpocznie przebieg niezależnie od IntelliJ IDEA — IDE nie musi być uruchomione ani podłączone.'],
  colErrors: ['Błędy robota', 'Naruszenia zasad przypisane temu robotowi do chwili kursora.'],
  cpu: ['Usypianie wątków (CPU)', 'Najwięcej procesora, jakie przez 2 s zużył jeden wątek rozwiązania, i wszystkie razem. Wątek, który czeka na wynik ruchu albo na wolne pole, powinien spać (wait, join, take) i nie zużywać prawie nic. Ponad 80% rdzenia dla jednego wątku albo ponad 2 rdzenie razem to błąd: aktywne czekanie (pętla, yield, onSpinWait).'],
  suite: ['A teraz mnie wypierdol', 'Seria spreparowanych testów jeden po drugim (pętle, pusta plansza, tunel, spirala, grzebień, labirynt, pokoje, wąskie gardło, krzyż, wachlarz; po 1, 3 i 50% robotów, aż po roboty na każdym polu). Limit czasu testu to 6 × czas typowego rozwiązania: (2 × wolne pola + roboty) ruchów. Seria staje na pierwszym niezaliczonym teście: wtedy film, a po nim wynik. Liczy się też usypianie wątków: wątek kręcący się w pętli to błąd. Kliknięcie w trakcie przerywa serię.'],
};
const stat = (key, html) => `<span class="stat" data-help="${key}" tabindex="0">${html}</span>`;

const S = {
  init: null,        // { rows, cols, grid, exit, robots, params }
  events: [],
  tEnd: 0,
  cursor: 0,
  live: true,
  playing: false,
  end: null,
  running: false,
  view: null,        // [t0, t1] przybliżenie osi czasu albo null (całość)
  ctx: null,         // panel z fokusem: map | timeline | robots | events
  selRow: -1,        // wiersz listy wybrany klawiaturą/kliknięciem (przy równych czasach)
  robotSel: 0,       // robot wybrany klawiaturą w tabeli
  mapCell: null,     // pole wybrane klawiaturą na mapie [r, c]
  color: new Map(),  // id robota -> kolor
  order: new Map(),  // id robota -> numer toru
  filterRobot: '',
  kinds: new Set(),
  rows: [],          // wiersze listy (po filtrach): { t, i }; rysowane wirtualnie (renderRows)
  curIdx: -1,        // indeks wiersza listy przy kursorze
  futureFrom: 0,     // wiersze od tego indeksu są „z przyszłości” (przygaszone)
  stick: true,       // lista przewinięta na dół: nowe wiersze przewijają ją dalej
  bars: new Map(),   // robot -> ruchy na osi czasu [{ a, b, k }] (rosnąco w czasie)
  trails: new Map(), // robot -> odwiedzone pola po kolei
  checkpoints: [],   // stany planszy co CHECK_EVERY zdarzeń (stateAt)
  openReq: new Map(),// robot -> zlecony ruch bez wyniku
  marks: [],         // błędy, uwagi, wywołania Robots, koniec: znaczniki na osi czasu
  cache: null,       // stan planszy odtworzony do cache.T
  files: new Set(),  // nazwy plików .java projektu (z kompilacji), do linków „otwórz w IDEA”
  external: false,   // przebieg z IntelliJ (java Runner --www), nie proces dev.mjs
};

// ---------- URL i parametry ----------

function randomSeed() { return Math.random().toString(36).slice(2, 8); }

function readUrl() {
  const q = new URLSearchParams(location.search);
  if (!q.get('seed')) { q.set('seed', randomSeed()); history.replaceState(null, '', '?' + q); }
  for (const k of ['seed', 'rows', 'cols', 'robots']) $(k).value = q.get(k) || '';
  return q;
}

function formToUrl() {
  const q = new URLSearchParams(location.search);
  // speed, loops, timeout zostają w URL bez zmian (bez kontrolek na stronie)
  for (const k of ['seed', 'rows', 'cols', 'robots']) {
    const v = $(k).value.trim();
    if (v) q.set(k, v); else q.delete(k);
  }
  const s = '?' + q;
  if (s !== location.search) history.pushState(null, '', s);
}

// ---------- połączenie z dev.mjs ----------

let es = null;
function connect(run = false) {
  es?.close();
  const q = new URLSearchParams(location.search);
  const send = new URLSearchParams();
  for (const k of PARAMS) if (q.get(k)) send.set(k, q.get(k));
  if (run) send.set('run', '1');
  es = new EventSource('/events?' + send);
  es.onmessage = (m) => onEvent(JSON.parse(m.data));
  es.onerror = () => chip('runChip', 'brak połączenia z dev.mjs (./zad02.sh dev)', 'bad');
}

function chip(id, html, cls = '') {
  const el = $(id);
  if (el.innerHTML !== html) el.innerHTML = html;
  el.className = (id === 'runChip' ? 'chip run ' : 'chip stat ') + cls;
}

function onEvent(ev) {
  switch (ev.type) {
    case 'building': chip('buildChip', 'kompilacja', 'busy'); return;
    case 'build': return onBuild(ev);
    case 'reload': location.reload(); return;
    case 'start':
      reset(); S.running = true; S.runNo = ev.run; S.session = ev.session; S.external = !!ev.external; updateStop();
      if ($('summary').open) $('summary').close();
      chip('runChip', `${runLabel()} · ${S.external ? 'połączony' : 'start'}`, 'busy');
      return;
    case 'stopped': S.running = false; updateStop(); suiteOnStopped(ev); if (!S.end) chip('runChip', `${runLabel()} · ${ev.reason === 'przerwany' ? 'przerwany' : 'zatrzymany (' + ev.reason + ')'}`, 'bad'); return;
    // przebieg z IDE: brak pulsu runnera ponad 1 s = JVM stoi (breakpoint w debuggerze)
    case 'suspended': if (!S.end) chip('runChip', `${runLabel()} · wstrzymany`, 'warn'); return;
    case 'resumed': if (!S.end) chip('runChip', `${runLabel()} · działa`, 'busy'); return;
    case 'exit':
      S.running = false;
      updateStop();
      if (!S.end) chip('runChip', ev.external ? `${runLabel()} · zakończony w IDE` : `runner zakończył się bez podsumowania (kod ${ev.code ?? ev.signal})`, 'bad');
      if (!S.end) suiteOnCrash(ev);
      draw();
      return;
  }
  if (typeof ev.t !== 'number') ev.t = S.tEnd;
  ev.i = S.events.length;
  S.events.push(ev);
  S.tEnd = Math.max(S.tEnd, ev.t);
  if (ev.type === 'init') onInit(ev);
  if (ev.type === 'end') onEnd(ev);
  if (ev.type === 'request' && !S.fromFile && !S.end && !S.runChipLive) { S.runChipLive = true; chip('runChip', `${runLabel()} · działa`, 'busy'); }
  if (S.live) S.cursor = S.tEnd;
  trackTimeline(ev);
  addRow(ev);
  draw();
}

// Oś czasu przyrostowo: ruch to pasek od moveRobot do moveDone, liczony raz przy zdarzeniu,
// a nie przy każdej klatce od początku przebiegu (przy 1500 robotach to setki tysięcy zdarzeń).
function trackTimeline(ev) {
  if (ev.type === 'request' && ev.target) S.openReq.set(ev.robot, ev);
  else if (ev.type === 'response') {
    const rq = S.openReq.get(ev.robot);
    S.openReq.delete(ev.robot);
    const k = ev.result === 'SUCCESS' ? 0 : ev.result === 'EXIT_FOUND' ? 1 : ev.cause === 'robot' ? 2 : 3;
    barsOf(ev.robot).push({ a: rq ? rq.t : ev.t - 1, b: ev.t, k });
    if (ev.result === 'SUCCESS') S.trails.get(ev.robot)?.push(ev.pos);
    else if (ev.result === 'EXIT_FOUND') S.trails.get(ev.robot)?.push(ev.target);
  } else if (ev.type === 'moveDoneEnd' && ev.ms > 0.5) barsOf(ev.robot).push({ a: ev.t - ev.ms, b: ev.t, k: 4 });
  else if (ev.type === 'error' || ev.type === 'warn' || ev.type === 'end' || (ev.type === 'call' && ev.method !== 'setListener')) S.marks.push(ev);
}
function barsOf(id) {
  let b = S.bars.get(id);
  if (!b) S.bars.set(id, (b = []));
  return b;
}

// "#3" albo "#3 IDE" (przebieg z IntelliJ, java Runner --www), "#3 IDE debug" pod debuggerem
function runLabel() {
  if (S.fromFile) return 'plik';
  return `#${S.runNo ?? ''}${S.external ? ' IDE' : ''}${S.init?.params.debugger ? ' debug' : ''}`;
}

// "Plik.java:42" (stos wywołań, błąd javac) jako link otwierający tę linię w IntelliJ IDEA;
// tylko pliki z naszego projektu (lista z kompilacji), nie klasy JDK
function srcLinks(html) {
  return html.replace(/\b([\w$]+\.java):(\d+)/g, (m, f, l) => (S.files.has(f)
    ? `<a class="src" href="#" data-file="${f}" data-line="${l}" title="Otwórz ${f}:${l} w IntelliJ IDEA">${m}</a>` : m));
}

async function openSource(a) {
  try {
    const r = await fetch(`/api/open?file=${encodeURIComponent(a.dataset.file)}&line=${a.dataset.line}`, { method: 'POST' });
    toast(r.ok ? `Otwieram <b>${esc(a.dataset.file)}:${esc(a.dataset.line)}</b> w IntelliJ IDEA` : `Nie ma ${esc(a.dataset.file)} w src/, runner/ ani solution/`, !r.ok);
  } catch { toast('Brak połączenia z dev.mjs', true); }
}

function onBuild(b) {
  const box = $('buildErr');
  if (b.files) S.files = new Set(b.files);
  if (b.ok) {
    box.hidden = true;
    if (b.n !== S.suiteBuild) { S.suiteBuild = b.n; suiteLimits(); } // lista testów (chip obok czaszki)
    const warn = b.output ? ` · ostrzeżenia javac` : '';
    chip('buildChip', `kompilacja #${b.n} OK (${b.ms} ms)${b.solution ? '' : ' · brak rozwiązania'}${warn}`, b.output ? 'warn' : 'ok');
    S.buildWarnings = b.output || '';
  } else {
    box.hidden = false;
    box.querySelector('pre').innerHTML = srcLinks(esc(b.output));
    S.buildWarnings = '';
    chip('buildChip', `kompilacja #${b.n}: błąd`, 'bad');
  }
}

function reset() {
  Object.assign(S, { init: null, events: [], tEnd: 0, cursor: 0, live: true, playing: false, end: null, view: null, cache: null, rows: [], curIdx: -1, futureFrom: 0, stick: true, bars: new Map(), openReq: new Map(), marks: [], trails: new Map(), checkpoints: [], runChipLive: false });
  rowsVer++;
  updateButtons();
}

function onInit(ev) {
  const rows = ev.map.length, cols = ev.map[0].length;
  S.init = { rows, cols, grid: ev.map, exit: ev.exit, robots: ev.robots, params: ev.params };
  S.initNo = (S.initNo || 0) + 1; // klucz stałej warstwy mapy
  S.trails = new Map(ev.robots.map((r) => [r.id, [r.pos]])); // ślad robota (stan w chwili T: pierwsze trailN pól)
  S.color.clear(); S.order.clear();
  ev.robots.forEach((r, k) => {
    S.order.set(r.id, k);
    S.color.set(r.id, robotColor(k));
  });
  const sel = $('robotFilter');
  sel.innerHTML = '<option value="">wszystkie roboty</option>' +
    ev.robots.map((r) => `<option value="${r.id}">robot ${r.id}</option>`).join('');
  if (S.filterRobot && !S.order.has(+S.filterRobot)) S.filterRobot = '';
  sel.value = S.filterRobot;
  if (!$('seed').value) $('seed').value = ev.params.seed;
}

function onEnd(ev) {
  S.end = ev;
  S.running = false;
  updateStop();
  // w chipie tylko wynik; szczegóły w dialogu (kliknięcie albo S)
  const what = ev.ok ? 'OK' : !ev.returned ? 'limit czasu' : ev.errors ? `${ev.errors} ${plural(ev.errors, 'błąd', 'błędy', 'błędów')}` : `wyszło ${ev.exited}/${ev.robots}`;
  chip('runChip', `${runLabel()} · ${what}`, (ev.ok ? 'ok' : 'bad') + ' done');
  if (suiteOnEnd(ev)) return; // w serii testów wynik pokazuje seria
  openSummary(); // po końcu przebiegu dialog otwiera się sam (Esc zamyka)
}

function plural(n, one, few, many) {
  if (n === 1) return one;
  const d = n % 10, dd = n % 100;
  return d >= 2 && d <= 4 && (dd < 12 || dd > 14) ? few : many;
}

// ---------- stan planszy w chwili T ----------

function fresh() {
  const { rows, cols, robots } = S.init;
  const st = { T: -Infinity, i: 0, known: new Uint8Array(rows * cols), hits: new Uint16Array(rows * cols), robots: new Map(), errors: 0, warnings: 0, exited: 0, inFlight: 0 };
  for (const r of robots) {
    st.robots.set(r.id, { id: r.id, pos: r.pos, trailN: 1, pending: null, exited: false, moves: 0, errors: 0, inCallback: false, lastErr: -1 });
    st.known[r.pos[0] * cols + r.pos[1]] = 1;
  }
  return st;
}

function apply(st, ev) {
  const cols = S.init.cols;
  const r = ev.robot != null ? st.robots.get(ev.robot) : null;
  switch (ev.type) {
    case 'request':
      if (r && ev.target && !r.pending && !r.exited) { r.pending = { dir: ev.dir, target: ev.target, t: ev.t }; st.inFlight++; }
      break;
    case 'response': {
      if (!r) break;
      if (r.pending) { r.pending = null; st.inFlight--; }
      r.moves++;
      r.inCallback = true;
      const k = ev.target[0] * cols + ev.target[1];
      if (ev.result === 'SUCCESS') { r.pos = ev.pos; r.trailN++; st.known[k] = Math.max(st.known[k], 1); }
      else if (ev.result === 'EXIT_FOUND') { r.exited = true; r.pos = null; r.trailN++; st.known[k] = 3; st.exited++; }
      else if (ev.cause === 'wall') { st.known[k] = 2; st.hits[k] = ev.hits ?? st.hits[k] + 1; }
      break;
    }
    case 'moveDoneEnd': if (r) r.inCallback = false; break;
    case 'error': st.errors++; if (r) { r.errors++; r.lastErr = ev.t; } break;
    case 'warn': st.warnings++; break;
  }
}

// Stan w chwili T: do przodu przyrostowo, a wstecz od najbliższego punktu kontrolnego (co CHECK_EVERY
// zdarzeń), a nie od początku przebiegu (przewijanie przy setkach tysięcy zdarzeń było za wolne).
const CHECK_EVERY = 4000;
function cloneState(st) {
  const robots = new Map();
  for (const [id, r] of st.robots) robots.set(id, { ...r });
  return { ...st, known: st.known.slice(), hits: st.hits.slice(), robots };
}
function stateAt(T) {
  if (!S.init) return null;
  let st = S.cache;
  const ev = S.events;
  if (!st || T < st.T) {
    let cp = null;
    for (let k = S.checkpoints.length - 1; k >= 0; k--) if (S.checkpoints[k].tLast <= T) { cp = S.checkpoints[k]; break; }
    st = cp ? cloneState(cp.st) : fresh();
  }
  while (st.i < ev.length && ev[st.i].t <= T) {
    apply(st, ev[st.i++]);
    if (st.i % CHECK_EVERY === 0 && st.i / CHECK_EVERY > S.checkpoints.length) S.checkpoints.push({ tLast: ev[st.i - 1].t, st: cloneState(st) });
  }
  st.T = T;
  S.cache = st;
  return st;
}

// ---------- rysowanie ----------

let drawQueued = false;
function draw() {
  if (drawQueued) return;
  drawQueued = true;
  requestAnimationFrame(() => { drawQueued = false; render(); });
}

function render() {
  const st = stateAt(S.cursor);
  drawMap(st);
  drawMapFocus($('map').getContext('2d'));
  if (S.ctx === 'map' && S.mapCell && !S.tipByMouse) showTipAtCell(S.mapCell);
  drawTimeline();
  drawRobots(st);
  markCurrentRow();
  const end = S.end ? ` · koniec ${S.end.ms.toFixed(0)} ms` : '';
  $('clock').textContent = `t = ${S.cursor.toFixed(2)} ms / ${S.tEnd.toFixed(2)} ms${end}`;
  $('info').hidden = !st;
  if (st) {
    setText('iSize', `${S.init.rows}×${S.init.cols}`);
    setText('iFlight', st.inFlight);
    setText('iExited', `${st.exited}/${S.init.robots.length}`);
    setText('iErrors', st.errors);
    setText('iWarnings', st.warnings);
  }
}

function setText(id, v) {
  const el = $(id);
  if (el.textContent !== String(v)) el.textContent = v;
}

function fit(canvas) {
  const dpr = devicePixelRatio || 1;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}

let mapGeom = null;
let layerCache = { key: '', canvas: null };
function mapLayer(w, h, cell, ox, oy, alpha) {
  const dpr = devicePixelRatio || 1;
  const key = [S.initNo, w, h, dpr, cell, alpha, document.documentElement.dataset.theme].join('|');
  if (layerCache.key === key) return layerCache.canvas;
  const cv = layerCache.canvas || document.createElement('canvas');
  cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
  const ctx = cv.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  const { rows, cols, grid } = S.init;
  const X = (c) => ox + c * cell, Y = (r) => oy + r * cell;
  ctx.globalAlpha = alpha;
  ctx.fillStyle = C.wall;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (grid[r][c] === '#') ctx.fillRect(X(c), Y(r), cell, cell);
  ctx.fillStyle = C.exit;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) if (grid[r][c] === 'E') ctx.fillRect(X(c), Y(r), cell, cell);
  ctx.globalAlpha = 1;
  if (cell >= 8) {
    ctx.strokeStyle = C.grid; ctx.lineWidth = 1; ctx.beginPath();
    for (let r = 0; r <= rows; r++) { ctx.moveTo(ox, Y(r) + 0.5); ctx.lineTo(ox + cols * cell, Y(r) + 0.5); }
    for (let c = 0; c <= cols; c++) { ctx.moveTo(X(c) + 0.5, oy); ctx.lineTo(X(c) + 0.5, oy + rows * cell); }
    ctx.stroke();
  }
  layerCache = { key, canvas: cv };
  return cv;
}

function drawMap(st) {
  const { ctx, w, h } = fit($('map'));
  ctx.clearRect(0, 0, w, h);
  if (!S.init) {
    ctx.fillStyle = C.muted; ctx.font = '14px system-ui'; ctx.textAlign = 'center';
    ctx.fillText('czekam na przebieg', w / 2, h / 2);
    mapGeom = null;
    return;
  }
  const { rows, cols, exit } = S.init;
  const cell = Math.max(2, Math.floor(Math.min((w - 16) / cols, (h - 16) / rows)));
  const ox = Math.floor((w - cell * cols) / 2), oy = Math.floor((h - cell * rows) / 2);
  mapGeom = { cell, ox, oy };
  const alpha = +$('mapAlpha').value;
  const showKnown = $('showKnown').checked;
  const X = (c) => ox + c * cell, Y = (r) => oy + r * cell;
  const center = (p) => [X(p[1]) + cell / 2, Y(p[0]) + cell / 2];

  ctx.fillStyle = C.board;
  ctx.fillRect(ox, oy, cell * cols, cell * rows);
  // odwiedzone przejścia pod spodem
  if (showKnown) {
    ctx.fillStyle = C.seen;
    for (let k = 0; k < rows * cols; k++) if (st.known[k] === 1) ctx.fillRect(X(k % cols), Y((k / cols) | 0), cell, cell);
  }
  // prawdziwa mapa (półprzezroczysta) i siatka: stała warstwa, rysowana raz na rozmiar / suwak / motyw
  ctx.drawImage(mapLayer(w, h, cell, ox, oy, alpha), 0, 0, w, h);
  // odkryte ściany (uderzone) i wyjście
  if (showKnown) {
    for (let k = 0; k < rows * cols; k++) {
      const r = (k / cols) | 0, c = k % cols;
      if (st.known[k] === 2) {
        ctx.fillStyle = C.wall; ctx.fillRect(X(c), Y(r), cell, cell);
        if (st.hits[k] >= 2) {
          ctx.strokeStyle = C.err; ctx.lineWidth = Math.max(1.5, cell / 9);
          ctx.strokeRect(X(c) + ctx.lineWidth / 2, Y(r) + ctx.lineWidth / 2, cell - ctx.lineWidth, cell - ctx.lineWidth);
          if (cell >= 14) {
            ctx.fillStyle = C.onColor; ctx.font = `600 ${Math.floor(cell * 0.45)}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
            ctx.fillText(String(st.hits[k]), X(c) + cell / 2, Y(r) + cell / 2 + 1);
          }
        }
      } else if (st.known[k] === 3) {
        ctx.fillStyle = C.exit; ctx.fillRect(X(c), Y(r), cell, cell);
      }
    }
  }
  // obrys wyjścia zawsze, żeby było je widać przy przezroczystej mapie
  ctx.strokeStyle = C.exit; ctx.lineWidth = 2;
  ctx.strokeRect(X(exit[1]) + 1, Y(exit[0]) + 1, cell - 2, cell - 2);

  // ślady
  if ($('showTrails').checked) {
    ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.globalAlpha = 0.45; ctx.lineWidth = Math.max(1.5, cell * 0.14);
    // przy wielu robotach tylko ostatnie kroki (wybrany robot zawsze cały)
    const many = st.robots.size > 40;
    for (const r of st.robots.values()) {
      const tr = S.trails.get(r.id), n = r.trailN; // pierwsze trailN pól wspólnego śladu = stan w chwili kursora
      if (n < 2) continue;
      const from = many && !(S.filterRobot && +S.filterRobot === r.id) ? Math.max(0, n - 10) : 0;
      ctx.strokeStyle = S.color.get(r.id);
      ctx.beginPath();
      const off = ((S.order.get(r.id) % 5) - 2) * cell * 0.06; // lekko rozsunięte ślady
      for (let j = from; j < n; j++) {
        const x = X(tr[j][1]) + cell / 2 + off, y = Y(tr[j][0]) + cell / 2 + off;
        j > from ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
      }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }

  // zlecone ruchy (czekają na moveDone)
  ctx.lineWidth = Math.max(1.5, cell * 0.1);
  for (const r of st.robots.values()) {
    if (!r.pending || !r.pos) continue;
    const [x, y] = center(r.pos), [tx, ty] = center(r.pending.target);
    ctx.strokeStyle = S.color.get(r.id); ctx.setLineDash([cell * 0.18, cell * 0.12]);
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(tx, ty); ctx.stroke(); ctx.setLineDash([]);
    arrowHead(ctx, x, y, tx, ty, cell * 0.28);
  }

  // roboty
  if (cell >= 22) { ctx.font = `600 ${Math.floor(cell * 0.3)}px system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; }
  for (const r of st.robots.values()) {
    if (!r.pos) continue;
    const [x, y] = center(r.pos);
    const rad = cell * 0.36;
    ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fillStyle = S.color.get(r.id); ctx.fill();
    const flash = r.lastErr >= 0 && S.cursor - r.lastErr < 400;
    ctx.lineWidth = flash ? Math.max(2, cell * 0.12) : 1.5; ctx.strokeStyle = flash ? C.err : C.robotEdge; ctx.stroke();
    if (S.filterRobot && +S.filterRobot === r.id) {
      ctx.beginPath(); ctx.arc(x, y, rad + cell * 0.12, 0, Math.PI * 2); ctx.strokeStyle = C.ring; ctx.lineWidth = 1.5; ctx.stroke();
    }
    if (cell >= 22) { ctx.fillStyle = C.onColor; ctx.fillText(String(r.id), x, y + 1); }
  }
}

function drawMapFocus(ctx) {
  if (S.ctx !== 'map' || !S.mapCell || !mapGeom) return;
  const { cell, ox, oy } = mapGeom;
  const [r, c] = S.mapCell;
  ctx.strokeStyle = C.focus; ctx.lineWidth = 2; ctx.setLineDash([]);
  ctx.strokeRect(ox + c * cell - 1, oy + r * cell - 1, cell + 2, cell + 2);
}

function arrowHead(ctx, x0, y0, x1, y1, size) {
  const a = Math.atan2(y1 - y0, x1 - x0);
  ctx.beginPath();
  ctx.moveTo(x1, y1);
  ctx.lineTo(x1 - size * Math.cos(a - 0.5), y1 - size * Math.sin(a - 0.5));
  ctx.lineTo(x1 - size * Math.cos(a + 0.5), y1 - size * Math.sin(a + 0.5));
  ctx.closePath(); ctx.fillStyle = ctx.strokeStyle; ctx.fill();
}

// ---------- oś czasu ----------

const TL = { left: 64, axis: 20, global: 16 };
let tlGeom = null;

function viewRange() {
  if (S.view) return S.view;
  return [0, Math.max(S.tEnd * 1.02, 50)];
}

function drawTimeline() {
  const { ctx, w, h } = fit($('timeline'));
  ctx.clearRect(0, 0, w, h);
  const robots = S.init?.robots ?? [];
  const [t0, t1] = viewRange();
  const lane = Math.max(6, Math.min(22, (h - TL.axis - TL.global - 4) / Math.max(1, robots.length)));
  const x = (t) => TL.left + ((t - t0) / (t1 - t0)) * (w - TL.left - 8);
  tlGeom = { t0, t1, w, h, lane, x };
  const laneY = (id) => TL.axis + TL.global + S.order.get(id) * lane;

  // osie i tory
  ctx.font = '11px system-ui'; ctx.textBaseline = 'middle';
  ctx.fillStyle = C.axisBg; ctx.fillRect(0, 0, w, TL.axis);
  const step = niceStep((t1 - t0) / Math.max(1, (w - TL.left) / 90));
  ctx.strokeStyle = C.tick; ctx.fillStyle = C.label; ctx.textAlign = 'center';
  for (let t = Math.ceil(t0 / step) * step; t <= t1; t += step) {
    const xx = Math.round(x(t)) + 0.5;
    ctx.beginPath(); ctx.moveTo(xx, TL.axis); ctx.lineTo(xx, h); ctx.stroke();
    ctx.fillText(fmtMs(t, step), xx, TL.axis / 2);
  }
  ctx.textAlign = 'right'; ctx.fillStyle = C.label;
  ctx.fillText('Robots', TL.left - 6, TL.axis + TL.global / 2);
  // tylko tory, które mieszczą się na wysokości osi (przy setkach robotów reszta i tak jest poza nią)
  const lanesVisible = Math.min(robots.length, Math.ceil((h - TL.axis - TL.global) / lane));
  for (let k = 0; k < lanesVisible; k++) {
    const r = robots[k];
    const y = laneY(r.id);
    if (S.order.get(r.id) % 2 === 0) { ctx.fillStyle = C.stripe; ctx.fillRect(0, y, w, lane); }
    if (S.filterRobot && +S.filterRobot === r.id) { ctx.fillStyle = C.laneSel; ctx.fillRect(0, y, w, lane); }
    ctx.fillStyle = S.color.get(r.id); ctx.textAlign = 'right';
    if (lane >= 9) ctx.fillText(String(r.id), TL.left - 6, y + lane / 2);
  }

  // ruchy: od moveRobot do moveDone; paski robota są rosnąco w czasie, więc szukamy binarnie
  // pierwszego widocznego i kończymy na pierwszym za prawym brzegiem
  const barH = Math.max(3, lane * 0.6);
  const cols = [C.ok, C.exitc, C.err, C.fail];
  const xl = (t) => Math.max(x(t), TL.left);
  for (let k = 0; k < lanesVisible; k++) {
    const id = robots[k].id;
    const list = S.bars.get(id);
    const y = laneY(id);
    if (list) {
      let lo = 0, hi = list.length;
      while (lo < hi) { const m = (lo + hi) >> 1; if (list[m].b < t0) lo = m + 1; else hi = m; }
      let lastCol = -1, lastPx = -1;
      for (let j = lo; j < list.length; j++) {
        const bar = list[j];
        if (bar.a > t1) break;
        const xa = xl(bar.a), xb = Math.max(x(bar.b), xa + 1.5);
        if (bar.k === 4) { ctx.fillStyle = C.mdone; ctx.fillRect(xa, y + lane / 2 - 0.5, Math.max(1, xb - xa), 1); lastCol = -1; continue; }
        if (bar.k === lastCol && xb <= lastPx) continue; // ten sam piksel co poprzedni pasek
        if (bar.k !== lastCol) { ctx.fillStyle = cols[bar.k]; lastCol = bar.k; }
        ctx.fillRect(xa, y + (lane - barH) / 2, xb - xa, barH);
        lastPx = Math.floor(xb);
      }
    }
    const rq = S.openReq.get(id);
    if (rq) {
      const xa = xl(rq.t), xb = Math.max(x(S.end ? S.end.t : S.tEnd), xa + 1.5);
      if (xa <= w) { ctx.fillStyle = C.pending; ctx.fillRect(xa, y + (lane - barH) / 2, xb - xa, barH); }
    }
  }

  // błędy, uwagi, wywołania Robots
  for (const ev of S.marks) {
    if (ev.t < t0 || ev.t > t1) continue;
    const xx = x(ev.t);
    if (ev.type === 'error' || ev.type === 'warn') {
      const y = ev.robot != null && S.order.has(ev.robot) ? laneY(ev.robot) : TL.axis;
      const hh = ev.robot != null && S.order.has(ev.robot) ? lane : TL.global;
      ctx.fillStyle = ev.type === 'error' ? C.err : C.warn;
      if (y < h) ctx.fillRect(xx - 1, y, 2, hh);
      if (ev.robot != null) { ctx.beginPath(); ctx.moveTo(xx - 4, TL.axis); ctx.lineTo(xx + 4, TL.axis); ctx.lineTo(xx, TL.axis + 6); ctx.fill(); }
    } else if (ev.type === 'call') {
      ctx.fillStyle = C.call; ctx.fillRect(xx - 1, TL.axis + 3, 2, TL.global - 6);
    } else if (ev.type === 'end') {
      ctx.fillStyle = ev.ok ? C.ok : C.err; ctx.fillRect(xx - 1.5, TL.axis, 3, h - TL.axis);
    }
  }

  // kursor
  const cx = Math.round(x(S.cursor)) + 0.5;
  ctx.strokeStyle = C.cursor; ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(cx, TL.axis); ctx.lineTo(cx, h); ctx.stroke();
  ctx.fillStyle = C.cursor; ctx.beginPath(); ctx.moveTo(cx - 5, 0); ctx.lineTo(cx + 5, 0); ctx.lineTo(cx, 7); ctx.fill();
}

function niceStep(raw) {
  const p = 10 ** Math.floor(Math.log10(raw));
  for (const m of [1, 2, 5, 10]) if (m * p >= raw) return m * p;
  return 10 * p;
}
function fmtMs(t, step) { return step >= 1000 ? (t / 1000).toFixed(step >= 10000 ? 0 : 1) + ' s' : (step >= 1 ? t.toFixed(0) : t.toFixed(2)) + ' ms'; }

// ---------- roboty i lista zdarzeń ----------

let robotsTableFor = null;
function drawRobots(st) {
  const box = $('robotsList');
  if (!st) { box.textContent = ''; robotsTableFor = null; return; }
  // Wiersze budujemy raz na przebieg i potem zmieniamy tylko tekst: przebudowa w każdej
  // klatce gubiłaby kliknięcia (element znika między wciśnięciem a puszczeniem przycisku).
  if (robotsTableFor !== S.init) {
    robotsTableFor = S.init;
    box.innerHTML = '<table><colgroup><col style="width:20%"><col style="width:44%"><col style="width:18%"><col style="width:18%"></colgroup><tr><th>' + stat('colRobot', 'robot') + '</th><th>' + stat('colState', 'stan') + '</th><th>' + stat('colMoves', 'ruchy') + '</th><th>' + stat('colErrors', 'błędy') + '</th></tr>' + S.init.robots.map((r) =>
      `<tr class="r" data-id="${r.id}"><td><span class="dot" style="background:${S.color.get(r.id)}"></span>${r.id}</td><td></td><td></td><td></td></tr>`).join('') + '</table>';
    S.robotRows = null;
  }
  // aktualizujemy tylko widoczne wiersze (przy 1500 robotach cała tabela co klatkę była za droga)
  const trs = S.robotRows ||= [...box.querySelectorAll('tr.r')];
  const rh = trs[0]?.offsetHeight || 22;
  const lo = Math.max(0, Math.floor(box.scrollTop / rh) - 3), hi = Math.min(trs.length, Math.ceil((box.scrollTop + box.clientHeight) / rh) + 3);
  for (let ri = lo; ri < hi; ri++) {
    const tr = trs[ri];
    tr.classList.toggle('kbd', ri === S.robotSel);
    const x = st.robots.get(+tr.dataset.id);
    const state = x.exited ? 'wyszedł' : x.pending ? `ruch ${ARROW[x.pending.dir]} z ${x.pos[0]},${x.pos[1]}` : x.inCallback ? `moveDone (${x.pos[0]},${x.pos[1]})` : `stoi ${x.pos[0]},${x.pos[1]}`;
    const [, c1, c2, c3] = tr.children;
    if (c1.textContent !== state) c1.textContent = state;
    if (c2.textContent !== String(x.moves)) c2.textContent = x.moves;
    if (c3.textContent !== String(x.errors)) { c3.textContent = x.errors; c3.className = x.errors ? 'err' : ''; }
    tr.classList.toggle('sel', S.filterRobot === tr.dataset.id);
  }
}

const pos = (p) => (p ? `${p[0]},${p[1]}` : 'null');
const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);

function describe(ev) {
  switch (ev.type) {
    case 'request':
      return `moveRobot(${ev.dir ?? 'null'}) ${pos(ev.from)} → ${pos(ev.target)} · wątek ${esc(ev.thread)}`;
    case 'response': {
      let s = `moveDone(${pos(ev.pos)}, <span class="res-${ev.result}">${ev.result}</span>)`;
      if (ev.cause === 'wall') s += ` · ściana ${pos(ev.target)}${ev.hits > 1 ? ` (uderzenie ${ev.hits})` : ''}`;
      if (ev.cause === 'robot') s += ' · zderzenie';
      if (ev.ownerState) s += ` · wątek robota: ${ev.ownerState}`;
      return s;
    }
    case 'moveDoneEnd': return `moveDone zakończone po ${ev.ms} ms`;
    case 'call':
      if (ev.method === 'setListener') return `setListener · wątek ${esc(ev.thread)}`;
      if (ev.method === 'moveRobotsToExit') return ev.phase === 'start' ? 'Robots.moveRobotsToExit() start' : `Robots.moveRobotsToExit() koniec po ${ev.ms} ms`;
      return `Robots.${ev.method}${ev.args} · ${ev.ms} ms`;
    case 'error': case 'warn': return srcLinks(esc(ev.msg));
    case 'log': return `[${ev.stream}${ev.thread ? ' ' + esc(ev.thread) : ''}] ${srcLinks(esc(ev.text))}`;
    case 'init': {
      const p = ev.params;
      return `${p.scenario ? `test <b>${esc(p.scenarioLabel)}</b> (limit ${p.timeout.toFixed(1)} s) · ` : ''}plansza ${stat('size', `${p.rows}×${p.cols}`)}, ${p.robots} robotów, wyjście ${pos(ev.exit)}, seed ${esc(p.seed)}, ${stat('delay', `ruch ${p.minDelay.toFixed(0)}–${p.maxDelay.toFixed(0)} ms`)} · Java ${esc(ev.java)}`;
    }
    case 'end':
      return `koniec: ${ev.ok ? 'OK' : 'NIE'} · ${stat('endExited', `wyszło ${ev.exited}/${ev.robots}`)} · ${stat('endMoves', `ruchów ${ev.moves}`)} · ${stat('maxInFlight', `max jednocześnie w ruchu ${ev.maxInFlight}`)} · ${stat('endErrors', `błędy ${ev.errors}`)} · ${stat('endWarnings', `uwagi ${ev.warnings}`)}${ev.cpu ? ` · ${stat('cpu', `CPU: wątek do ${ev.cpu.maxThreadPct}%, razem do ${ev.cpu.maxTotalCores} rdzenia`)}` : ''}`;
    default: return esc(JSON.stringify(ev));
  }
}

function kindOf(ev) { return ['init', 'end'].includes(ev.type) ? 'call' : ev.type; }

function visible(ev) {
  if (!S.kinds.has(kindOf(ev))) return false;
  if (S.filterRobot && ev.robot != null && ev.robot !== +S.filterRobot) return false;
  if (S.filterRobot && ev.robot == null && (ev.type === 'request' || ev.type === 'response')) return false;
  return true;
}

function addRow(ev) {
  if (visible(ev)) S.rows.push({ t: ev.t, i: ev.i });
}

// Lista zdarzeń jest wirtualna: wiersze mają stałą wysokość, a w DOM są tylko te widoczne
// (+ zapas). Przy setkach tysięcy zdarzeń element na każde zdarzenie zamrażał stronę.
const ROW_H = 20;
let rowsVer = 0, rowsKey = '', rowsQueued = false;
function scheduleRows() {
  if (rowsQueued) return;
  rowsQueued = true;
  requestAnimationFrame(() => { rowsQueued = false; renderRows(); });
}
function renderRows() {
  const box = $('events'), sp = $('evSpacer'), win = $('evWin');
  const n = S.rows.length;
  const total = n * ROW_H;
  if (sp.style.height !== total + 'px') sp.style.height = total + 'px';
  if (S.stick && (S.live || S.fromFile)) box.scrollTop = total;
  const top = box.scrollTop;
  const first = Math.max(0, Math.floor(top / ROW_H) - 8);
  const last = Math.min(n, Math.ceil((top + box.clientHeight) / ROW_H) + 8);
  const key = `${rowsVer}|${first}|${last}|${S.curIdx}|${Math.min(S.futureFrom, last)}|${Math.max(S.futureFrom, first)}`;
  if (key === rowsKey) return;
  rowsKey = key;
  let html = '';
  for (let j = first; j < last; j++) {
    const ev = S.events[S.rows[j].i];
    const who = ev.robot != null ? `<span style="color:${S.color.get(ev.robot) ?? 'inherit'}">${ev.robot}</span>${ev.move ? `<span class="muted"> #${ev.move}</span>` : ''}` : '';
    html += `<div class="ev k-${ev.type}${j === S.curIdx ? ' cur' : ''}${j >= S.futureFrom ? ' future' : ''}" data-r="${j}"><span class="t">${ev.t.toFixed(2)}</span><span class="who">${who}</span><span class="msg">${describe(ev)}</span></div>`;
  }
  win.style.transform = `translateY(${first * ROW_H}px)`;
  win.innerHTML = html;
  // ucięty opis (np. stos wywołań w kilku liniach): cały w podpowiedzi
  for (const m of win.querySelectorAll('.msg')) if (m.scrollWidth > m.clientWidth || m.textContent.includes('\n')) m.title = m.textContent;
}
function rowIntoView(j) {
  const box = $('events');
  if (j < 0) return;
  if (j * ROW_H < box.scrollTop) box.scrollTop = j * ROW_H;
  else if ((j + 1) * ROW_H > box.scrollTop + box.clientHeight) box.scrollTop = (j + 1) * ROW_H - box.clientHeight;
  S.stick = false;
}
function rowsToBottom() {
  S.stick = true;
  rowsKey = '';
  renderRows();
  $('events').scrollTop = S.rows.length * ROW_H;
}

// ---------- zapis przebiegu do pliku (File System Access API) ----------
// Folder wybierasz raz (przebiegi); uchwyt folderu leży w IndexedDB,
// więc kolejne zapisy idą tam bez okna wyboru (najwyżej przeglądarka potwierdzi uprawnienie).

const kv = {
  db: null,
  async open() {
    this.db ??= await new Promise((res, rej) => {
      const r = indexedDB.open('zad02', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    return this.db;
  },
  async get(k) {
    const db = await this.open();
    return new Promise((res, rej) => { const q = db.transaction('kv').objectStore('kv').get(k); q.onsuccess = () => res(q.result); q.onerror = () => rej(q.error); });
  },
  async set(k, v) {
    const db = await this.open();
    return new Promise((res, rej) => { const q = db.transaction('kv', 'readwrite').objectStore('kv').put(v, k); q.onsuccess = () => res(); q.onerror = () => rej(q.error); });
  },
};

let toastTimer = null;
function toast(html, bad = false, ms = 3500) {
  const t = $('toast');
  t.innerHTML = html;
  t.className = bad ? 'bad' : '';
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}

const hasFsApi = () => 'showDirectoryPicker' in window;

// pełna ścieżka folderu przebiegów w lokalnym repo (z dev.mjs), do popoverów i podpowiedzi
const RUNS_PATH = { value: 'przebiegi' };
async function runsDirPath() {
  try { RUNS_PATH.value = (await (await fetch('/api/status')).json()).runsDir; } catch { /* bez serwera: ścieżka względna */ }
  return RUNS_PATH.value;
}

/** Folder na przebiegi: zapamiętany albo wybrany teraz (pick = wybierz inny). */
async function runsDir(pick = false) {
  let dir = pick ? null : await kv.get('dir');
  if (dir) {
    let perm = await dir.queryPermission({ mode: 'readwrite' });
    if (perm !== 'granted') perm = await dir.requestPermission({ mode: 'readwrite' });
    if (perm === 'granted') return dir;
  }
  toast(`Wybierz folder <b>${esc(await runsDirPath())}</b>, strona go zapamięta.`, false, 8000);
  dir = await showDirectoryPicker({ id: 'zad02-przebiegi', mode: 'readwrite' });
  await kv.set('dir', dir);
  if (dir.name !== 'przebiegi') toast(`Wybrany folder to <b>${esc(dir.name)}</b>, a nie <b>przebiegi</b>. Zapisy pójdą tam (zmiana: Przebiegi → Zmień folder).`, true, 8000);
  return dir;
}

function verdict(end) {
  if (!end) return 'w-trakcie';
  return end.ok ? 'ok' : !end.returned ? 'limit-czasu' : `bledy-${end.errors}`;
}

function runFileName() {
  const d = new Date(), z = (n) => String(n).padStart(2, '0');
  const ts = `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}_${z(d.getHours())}-${z(d.getMinutes())}-${z(d.getSeconds())}`;
  return `${ts}_${S.init.params.seed}_${verdict(S.end)}.ndjson`.replace(/[^\w.-]/g, '_');
}

function serializeRun() {
  const meta = {
    type: 'meta', format: 1, savedAt: new Date().toISOString(), run: S.runNo ?? null, url: location.pathname + location.search,
    params: S.init.params, end: S.end, events: S.events.length, finished: !!S.end,
  };
  return [meta, ...S.events].map((e) => JSON.stringify(e, (k, v) => (k === 'i' ? undefined : v))).join('\n') + '\n';
}

async function saveRun() {
  if (!S.init) { toast('Nie ma jeszcze czego zapisać.', true); return; }
  const name = runFileName();
  const text = serializeRun();
  if (!hasFsApi()) {
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([text], { type: 'application/x-ndjson' })), download: name });
    a.click();
    URL.revokeObjectURL(a.href);
    toast(`Ta przeglądarka nie ma File System Access API: pobrano <b>${esc(name)}</b>.`);
    return;
  }
  try {
    const dir = await runsDir();
    const fh = await dir.getFileHandle(name, { create: true });
    const w = await fh.createWritable();
    await w.write(text);
    await w.close();
    toast(`Zapisano <b>${esc(dir.name)}/${esc(name)}</b>${S.end ? '' : ' (przebieg jeszcze trwał)'}`);
    if ($('runs').open) openRuns();
  } catch (e) {
    if (e.name !== 'AbortError') toast('Nie udało się zapisać: ' + esc(e.message), true, 6000);
  }
}

// ---------- zapisane przebiegi: lista i odtwarzanie ----------

async function readMeta(file) {
  try {
    const head = await file.slice(0, 64 * 1024).text();
    const m = JSON.parse(head.slice(0, head.indexOf('\n')));
    return m.type === 'meta' ? m : null;
  } catch { return null; }
}

async function openRuns(pick = false) {
  const dlg = $('runs');
  const head = (extra = '') => `<div class="sum-head"><h2>Zapisane przebiegi</h2>${extra}<button type="button" class="close" data-close>Zamknij</button></div>`;
  if (!hasFsApi()) {
    dlg.innerHTML = head() + `<div class="sum-body"><p>Ta przeglądarka nie ma File System Access API, więc nie mogę czytać folderu. Możesz otworzyć pojedynczy plik.</p><div class="sum-foot"><button type="button" data-file>Otwórz plik…</button></div></div>`;
    if (!dlg.open) dlg.showModal();
    return;
  }
  let dir;
  try { dir = await runsDir(pick); } catch (e) { if (e.name !== 'AbortError') toast(esc(e.message), true); return; }
  const files = [];
  for await (const [name, h] of dir.entries()) {
    if (h.kind !== 'file' || !/\.(ndjson|jsonl)$/.test(name)) continue;
    const f = await h.getFile();
    files.push({ name, f, meta: await readMeta(f) });
  }
  files.sort((a, b) => b.f.lastModified - a.f.lastModified);
  S.runFiles = files;
  const row = (x, k) => {
    const m = x.meta, p = m?.params, e = m?.end;
    const res = !m ? '?' : !e ? 'w trakcie' : e.ok ? '<span class="ok">OK</span>' : `<span class="bad">${!e.returned ? 'limit czasu' : `${e.errors} ${plural(e.errors, 'błąd', 'błędy', 'błędów')}`}</span>`;
    return `<tr class="f" tabindex="0" data-k="${k}"><td class="name">${esc(x.name)}</td><td>${new Date(x.f.lastModified).toLocaleString()}</td><td>${p ? esc(p.seed) : '?'}</td><td>${p ? `${p.rows}×${p.cols}, ${p.robots} rob.` : ''}</td><td>${res}</td><td>${(x.f.size / 1024).toFixed(0)} KB</td></tr>`;
  };
  dlg.innerHTML = head(`<span class="muted">folder <span class="runs-path">${esc(dir.name)}</span></span>`) + `<div class="sum-body">
    ${files.length ? `<table class="runs-list"><tr><th>plik</th><th>zapisany</th><th>seed</th><th>plansza</th><th>wynik</th><th>rozmiar</th></tr>${files.map(row).join('')}</table><p class="muted small">Kliknięcie albo Enter odtwarza przebieg na stronie (bez serwera). Usuwanie: w Finderze.</p>`
      : '<p class="muted">Brak zapisanych przebiegów. Zapisz bieżący przyciskiem <b>Zapisz</b> albo ⌘S / Ctrl+S.</p>'}
    <div class="sum-foot"><button type="button" data-pick>Zmień folder</button><button type="button" data-file>Otwórz plik…</button><button type="button" data-save>Zapisz bieżący</button><button type="button" data-close>Zamknij</button></div>
  </div>`;
  if (!dlg.open) dlg.showModal();
  dlg.querySelector('tr.f')?.focus();
}

async function loadRunFile(file) {
  let lines;
  try { lines = (await file.text()).split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l)); }
  catch (e) { toast(`Nie da się odczytać ${esc(file.name)}: ${esc(e.message)}`, true, 6000); return; }
  const meta = lines[0]?.type === 'meta' ? lines.shift() : null;
  if (!lines.some((e) => e.type === 'init')) { toast(`${esc(file.name)} nie wygląda na przebieg (brak zdarzenia init).`, true, 6000); return; }
  es?.close();
  es = null;
  S.running = false;
  updateStop();
  $('runs').close();
  $('summary').close();
  reset();
  S.fromFile = file.name;
  S.runNo = meta?.run ?? null;
  S.running = false;
  $('backLive').hidden = false;
  chip('runChip', 'plik · wczytywanie', 'busy');
  S.bulk = true;
  for (const ev of lines) onEvent(ev);
  S.bulk = false;
  if (!S.end) chip('runChip', 'plik · bez końca', 'bad');
  S.live = false;
  S.cursor = S.tEnd;
  updateButtons();
  rowsToBottom();
  draw();
  toast(`Odtwarzam <b>${esc(file.name)}</b> (${lines.length} zdarzeń). Wróć do serwera: przycisk w nagłówku.`);
}

// Uruchom / przerwij: czerwony kwadrat, gdy przebieg trwa; zielony trójkąt, gdy stoi (albo jest plik).
function updateStop() {
  const running = S.running && !S.fromFile;
  const b = $('stop');
  b.classList.toggle('running', running);
  b.title = running && S.external ? 'Przerwij przebieg z IDE: zamyka połączenie, proces kończy się przy następnym zdarzeniu (X)'
    : running ? 'Przerwij przebieg: zabija proces java Runner (X)' : S.fromFile ? 'Uruchom na serwerze z parametrami z URL (X)' : 'Uruchom ponownie z tymi samymi parametrami (X)';
  b.setAttribute('aria-label', running ? 'Przerwij' : 'Uruchom');
}

async function stopRun() {
  if (!(S.running && !S.fromFile)) { backToServer(); return; } // stoi: zielony trójkąt uruchamia od nowa
  if (S.session == null) return;
  try { await fetch(`/api/stop?session=${encodeURIComponent(S.session)}`, { method: 'POST' }); }
  catch { toast('Nie udało się przerwać: brak połączenia z dev.mjs', true); }
}

function backToServer() {
  S.fromFile = null;
  $('backLive').hidden = true;
  updateStop();
  connect(true);
}

function rebuildRows() {
  S.rows = [];
  S.curIdx = -1;
  S.selRow = -1;
  rowsVer++;
  for (const ev of S.events) addRow(ev);
  if (S.live) rowsToBottom();
  draw();
}

function rowIndexAt(T) {
  let lo = 0, hi = S.rows.length - 1, ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (S.rows[mid].t <= T) { ans = mid; lo = mid + 1; } else hi = mid - 1;
  }
  return ans;
}

function markCurrentRow() {
  let k = rowIndexAt(S.cursor);
  // przy kilku wierszach z tym samym czasem trzymamy ten wybrany (klawiatura, kliknięcie)
  if (S.selRow >= 0 && S.rows[S.selRow]?.t === S.cursor) k = S.selRow;
  else S.selRow = -1;
  if (S.curIdx !== k) {
    S.curIdx = k;
    if (k >= 0 && !S.live) rowIntoView(k);
  }
  // wiersze "z przyszłości" (po kursorze) przygaszone
  S.futureFrom = S.live ? S.rows.length : k + 1;
  renderRows();
}

// ---------- sterowanie czasem ----------

function setCursor(t, keepLive = false) {
  S.cursor = Math.max(0, Math.min(t, S.tEnd));
  if (!keepLive) S.live = false;
  updateButtons();
  draw();
}

function goLive() {
  S.live = true; S.playing = false; S.cursor = S.tEnd;
  updateButtons();
  rowsToBottom();
  draw();
}

function step(dir) {
  // poprzednie: ostatni wiersz przed kursorem; następne: pierwszy po kursorze
  const target = dir < 0 ? S.rows[rowIndexAt(S.cursor - 1e-6)] : S.rows[rowIndexAt(S.cursor) + 1];
  if (target) setCursor(target.t);
}

function togglePlay() {
  if (S.playing) { S.playing = false; updateButtons(); return; }
  if (S.live || S.cursor >= S.tEnd) S.cursor = 0;
  S.live = false; S.playing = true;
  updateButtons();
  let last = performance.now();
  const tick = (now) => {
    if (!S.playing) return;
    S.cursor += (now - last) * +$('playRate').value;
    last = now;
    if (S.cursor >= S.tEnd) {
      S.cursor = S.tEnd;
      S.playing = false;
      if (S.running) S.live = true;
      updateButtons();
    }
    draw();
    if (S.playing) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

function updateButtons() {
  $('live').classList.toggle('on', S.live);
  $('play').textContent = S.playing ? '❚❚' : '▶';
}

// ---------- zdarzenia UI ----------

function setupUi() {
  document.querySelectorAll('.filters input[data-kind]').forEach((cb) => {
    if (cb.checked) S.kinds.add(cb.dataset.kind);
    cb.addEventListener('change', () => { cb.checked ? S.kinds.add(cb.dataset.kind) : S.kinds.delete(cb.dataset.kind); rebuildRows(); });
  });
  $('robotFilter').addEventListener('change', (e) => { S.filterRobot = e.target.value; rebuildRows(); });
  $('robotsList').addEventListener('click', (e) => {
    const tr = e.target.closest('tr.r');
    if (!tr) return;
    S.robotSel = [...$('robotsList').querySelectorAll('tr.r')].indexOf(tr);
    S.filterRobot = S.filterRobot === tr.dataset.id ? '' : tr.dataset.id;
    $('robotFilter').value = S.filterRobot;
    rebuildRows();
  });
  $('events').innerHTML = '<div id="evSpacer"></div><div id="evWin"></div>';
  $('events').addEventListener('scroll', () => {
    const box = $('events');
    S.stick = box.scrollTop + box.clientHeight >= box.scrollHeight - ROW_H * 2;
    scheduleRows();
  }, { passive: true });
  $('robotsList').addEventListener('scroll', draw, { passive: true });
  $('events').addEventListener('click', (e) => {
    const row = e.target.closest('.ev');
    if (row) selectRow(+row.dataset.r);
  });
  for (const id of ['mapAlpha', 'showKnown', 'showTrails']) $(id).addEventListener('input', draw);

  // bez przycisku Uruchom: zmiana pola (Enter albo wyjście z pola) uruchamia przebieg od nowa
  $('params').addEventListener('submit', (e) => e.preventDefault());
  for (const id of ['seed', 'rows', 'cols', 'robots']) {
    $(id).addEventListener('change', () => { formToUrl(); backToServer(); });
    $(id).addEventListener('keydown', (e) => { if (e.key === 'Enter') e.target.blur(); });
  }
  $('dice').addEventListener('click', () => { $('seed').value = randomSeed(); formToUrl(); backToServer(); });
  $('copy').addEventListener('click', async () => {
    formToUrl();
    try { await navigator.clipboard.writeText(location.href); $('copy').classList.add('copied'); toast('Skopiowano link do tej planszy'); }
    catch { prompt('Link do tej planszy:', location.href); }
    setTimeout(() => $('copy').classList.remove('copied'), 1500);
  });
  window.addEventListener('popstate', () => { readUrl(); connect(true); });

  $('first').addEventListener('click', () => setCursor(0));
  $('prev').addEventListener('click', () => step(-1));
  $('next').addEventListener('click', () => step(1));
  $('play').addEventListener('click', togglePlay);
  $('live').addEventListener('click', goLive);

  // oś czasu: przewijanie, przybliżanie
  const tl = $('timeline');
  let dragging = false;
  const tAt = (e) => {
    const r = tl.getBoundingClientRect();
    const { t0, t1, w } = tlGeom;
    return t0 + ((e.clientX - r.left - TL.left) / (w - TL.left - 8)) * (t1 - t0);
  };
  tl.addEventListener('pointerdown', (e) => { if (!tlGeom) return; dragging = true; tl.setPointerCapture(e.pointerId); S.playing = false; setCursor(tAt(e)); });
  tl.addEventListener('pointermove', (e) => { if (dragging) setCursor(tAt(e)); });
  tl.addEventListener('pointerup', () => { dragging = false; });
  tl.addEventListener('dblclick', () => { S.view = null; draw(); });
  tl.addEventListener('wheel', (e) => {
    if (!tlGeom) return;
    e.preventDefault();
    const [t0, t1] = viewRange();
    const span = t1 - t0;
    if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
      const d = ((e.shiftKey ? e.deltaY : e.deltaX) / tlGeom.w) * span;
      S.view = [t0 + d, t1 + d];
    } else {
      const at = tAt(e);
      const f = Math.exp(e.deltaY * 0.002);
      const ns = Math.max(0.2, span * f);
      S.view = [at - ((at - t0) / span) * ns, at + ((t1 - at) / span) * ns];
    }
    if (S.view[0] < 0) S.view = [0, S.view[1] - S.view[0]];
    draw();
  }, { passive: false });

  // mapa: podpowiedź i wybór robota kliknięciem
  const map = $('map');
  const cellAt = (e) => {
    if (!mapGeom || !S.init) return null;
    const r = map.getBoundingClientRect();
    const c = Math.floor((e.clientX - r.left - mapGeom.ox) / mapGeom.cell);
    const rr = Math.floor((e.clientY - r.top - mapGeom.oy) / mapGeom.cell);
    return rr >= 0 && c >= 0 && rr < S.init.rows && c < S.init.cols ? [rr, c] : null;
  };
  map.addEventListener('mousemove', (e) => {
    const cell = cellAt(e);
    S.tipByMouse = true;
    if (!cell) { $('tip').hidden = true; return; }
    const r = map.getBoundingClientRect();
    showTip(cell, e.clientX - r.left + 14, e.clientY - r.top + 14);
  });
  map.addEventListener('mouseleave', () => { S.tipByMouse = false; $('tip').hidden = true; draw(); });
  map.addEventListener('click', (e) => {
    const cell = cellAt(e);
    if (cell) S.mapCell = cell;
    const rob = robotAt(cell);
    S.filterRobot = rob ? String(rob.id) : '';
    $('robotFilter').value = S.filterRobot;
    rebuildRows();
  });

  new ResizeObserver(draw).observe($('mapWrap'));
  new ResizeObserver(draw).observe($('timeWrap'));
}

function robotAt(cell) {
  const st = S.cache;
  if (!st || !cell) return null;
  for (const x of st.robots.values()) if (x.pos && x.pos[0] === cell[0] && x.pos[1] === cell[1]) return x;
  return null;
}

function showTip(cell, x, y) {
  const tip = $('tip');
  const k = cell[0] * S.init.cols + cell[1];
  const ch = S.init.grid[cell[0]][cell[1]];
  const st = S.cache;
  const kind = ch === '#' ? 'ściana' : ch === 'E' ? 'wyjście' : 'przejście';
  const known = st ? ['nieodkryte', 'odwiedzone', 'ściana odkryta', 'wyjście znalezione'][st.known[k]] : '';
  const hits = st && st.hits[k] ? `\nuderzenia: ${st.hits[k]}` : '';
  const rob = robotAt(cell);
  tip.textContent = `(${cell[0]}, ${cell[1]}) ${kind} · ${known}${hits}${rob ? `\nrobot ${rob.id}` : ''}`;
  tip.style.left = `${x}px`;
  tip.style.top = `${y}px`;
  tip.hidden = false;
}

function showTipAtCell(cell) {
  if (!mapGeom || !S.init) return;
  const { cell: size, ox, oy } = mapGeom;
  showTip(cell, ox + (cell[1] + 1) * size + 6, oy + (cell[0] + 1) * size + 6);
}

// ---------- klawiatura zależna od panelu ----------

const PANES = { map: 'mapWrap', timeline: 'timeWrap', robots: 'robotsList', events: 'events' };
const CTX_KEYS = {
  map: ['Mapa', [['?', 'wszystkie skróty'], ['← ↑ ↓ →', 'pole'], ['Shift+strzałki', 'o 5 pól'], ['[ ]', 'poprzedni / następny robot'], ['Enter', 'filtruj robota z pola'], ['Esc', 'wyczyść filtr']]],
  timeline: ['Oś czasu', [['?', 'wszystkie skróty'], ['← →', 'poprzednie / następne zdarzenie'], ['Shift+← →', 'skok o 10% widoku'], ['+ −', 'przybliż / oddal przy kursorze'], ['0', 'cała oś'], ['Home End', 'początek / koniec']]],
  robots: ['Roboty', [['?', 'wszystkie skróty'], ['↑ ↓', 'wybór robota'], ['Enter spacja', 'filtruj (włącz / wyłącz)'], ['Esc', 'wyczyść filtr']]],
  events: ['Zdarzenia', [['?', 'wszystkie skróty'], ['↑ ↓', 'wiersz (przewija oś czasu)'], ['PgUp PgDn', 'o 20 wierszy'], ['Home End', 'pierwszy / ostatni'], ['Esc', 'wyczyść filtr']]],
};
const GLOBAL_KEYS = [['?', 'wszystkie skróty'], ['Tab', 'następny panel'], ['1 2 3 4', 'mapa / oś / roboty / zdarzenia'], ['spacja', 'odtwarzaj / pauza'], ['L', 'na żywo'], ['S', 'podsumowanie przebiegu'], ['⌘S', 'zapisz przebieg'], ['O', 'zapisane przebiegi'], ['X', 'przerwij / uruchom']];
const kbdHtml = (k) => k.split(' ').map((x) => `<kbd>${esc(x)}</kbd>`).join('');

function renderKeys() {
  const f = $('keys');
  const keys = (list) => list.map(([k, d]) => `<span>${kbdHtml(k)}${esc(d)}</span>`).join('');
  const c = S.ctx && CTX_KEYS[S.ctx];
  f.innerHTML = (c ? `<span class="ctx">${c[0]}</span>${keys(c[1])}<span class="sep"></span>` : '<span class="ctx">nic nie wybrano</span><span>kliknij panel albo naciśnij <kbd>1</kbd>–<kbd>4</kbd></span><span class="sep"></span>') + keys(GLOBAL_KEYS);
}

function renderShortcuts() {
  const box = $('shortcuts');
  const block = (title, list, cur) => `<div><h3 class="${cur ? 'cur' : ''}">${title}</h3>${list.map(([k, d]) => `<div class="k"><span>${kbdHtml(k)}</span><span>${esc(d)}</span></div>`).join('')}</div>`;
  box.innerHTML = Object.entries(CTX_KEYS).map(([id, [t, l]]) => block(t, l, id === S.ctx)).join('') +
    block('Wszędzie', [...GLOBAL_KEYS, ['Esc', 'zamknij / wyjdź z pola']]) +
    '<div class="close">Skróty zależą od panelu z niebieską ramką. <kbd>?</kbd> albo <kbd>Esc</kbd> zamyka.</div>';
}

function focusPane(ctx) { $(PANES[ctx]).focus({ preventScroll: true }); }

/** Panel klawiatury dla elementu: sam panel albo obszar wokół niego (pasek, legenda, filtry). */
function ctxOf(el) {
  if (!(el instanceof Element)) return null;
  const direct = el.closest('[data-ctx]')?.dataset.ctx;
  if (direct) return direct;
  if (el.closest('#mapPane')) return 'map';
  if (el.closest('#timePane')) return 'timeline';
  if (el.closest('#side .filters')) return 'events';
  return null;
}

function clearFilter() {
  if (!S.filterRobot) return false;
  S.filterRobot = '';
  $('robotFilter').value = '';
  rebuildRows();
  return true;
}

function toggleFilter(id) {
  S.filterRobot = S.filterRobot === String(id) ? '' : String(id);
  $('robotFilter').value = S.filterRobot;
  rebuildRows();
}

function selectRow(i) {
  if (!S.rows.length) return;
  i = Math.max(0, Math.min(S.rows.length - 1, i));
  S.selRow = i;
  setCursor(S.rows[i].t);
  rowIntoView(i);
}

function keepCursorInView() {
  if (!S.view) return;
  const [t0, t1] = S.view, span = t1 - t0;
  if (S.cursor < t0 || S.cursor > t1) S.view = [Math.max(0, S.cursor - span / 2), Math.max(0, S.cursor - span / 2) + span];
}

function zoomAtCursor(f) {
  const [t0, t1] = viewRange();
  const span = t1 - t0, ns = Math.max(0.2, span * f);
  const rel = span > 0 ? (S.cursor - t0) / span : 0.5;
  const a = Math.max(0, S.cursor - rel * ns);
  S.view = [a, a + ns];
  draw();
}

const KEY = {
  map(e) {
    if (!S.init) return false;
    const st = S.cache;
    const robots = st ? [...st.robots.values()].filter((x) => x.pos) : [];
    let cell = S.mapCell;
    if (!cell) {
      const f = S.filterRobot && st?.robots.get(+S.filterRobot);
      cell = f?.pos ?? robots[0]?.pos ?? [S.init.rows >> 1, S.init.cols >> 1];
    }
    let [r, c] = cell;
    const d = e.shiftKey ? 5 : 1;
    switch (e.key) {
      case 'ArrowUp': r -= d; break;
      case 'ArrowDown': r += d; break;
      case 'ArrowLeft': c -= d; break;
      case 'ArrowRight': c += d; break;
      case '[': case ']': {
        if (!robots.length) return true;
        const here = robotAt(cell);
        let i = here ? robots.indexOf(robots.find((x) => x.id === here.id)) : -1;
        i = (i + (e.key === ']' ? 1 : -1) + robots.length) % robots.length;
        [r, c] = robots[i].pos;
        break;
      }
      case 'Enter': { const rob = robotAt(cell); if (rob) toggleFilter(rob.id); S.mapCell = cell; draw(); return true; }
      case 'Escape': return clearFilter();
      default: return false;
    }
    S.mapCell = [Math.max(0, Math.min(S.init.rows - 1, r)), Math.max(0, Math.min(S.init.cols - 1, c))];
    S.tipByMouse = false;
    draw();
    return true;
  },
  timeline(e) {
    const [t0, t1] = viewRange();
    switch (e.key) {
      case 'ArrowLeft': case 'ArrowRight': {
        const dir = e.key === 'ArrowLeft' ? -1 : 1;
        if (e.shiftKey) setCursor(S.cursor + dir * 0.1 * (t1 - t0)); else step(dir);
        keepCursorInView();
        return true;
      }
      case '+': case '=': zoomAtCursor(0.5); return true;
      case '-': case '_': zoomAtCursor(2); return true;
      case '0': S.view = null; draw(); return true;
      case 'Home': setCursor(0); keepCursorInView(); return true;
      case 'End': goLive(); return true;
      default: return false;
    }
  },
  robots(e) {
    const n = S.init?.robots.length ?? 0;
    if (!n) return false;
    switch (e.key) {
      case 'ArrowUp': S.robotSel = Math.max(0, S.robotSel - 1); break;
      case 'ArrowDown': S.robotSel = Math.min(n - 1, S.robotSel + 1); break;
      case 'Home': S.robotSel = 0; break;
      case 'End': S.robotSel = n - 1; break;
      case 'Enter': case ' ': toggleFilter(S.init.robots[S.robotSel].id); return true;
      case 'Escape': return clearFilter();
      default: return false;
    }
    $('robotsList').querySelectorAll('tr.r')[S.robotSel]?.scrollIntoView({ block: 'nearest' });
    draw();
    return true;
  },
  events(e) {
    const cur = S.selRow >= 0 ? S.selRow : S.curIdx;
    switch (e.key) {
      case 'ArrowUp': selectRow(cur < 0 ? S.rows.length - 1 : cur - 1); return true;
      case 'ArrowDown': selectRow(cur + 1); return true;
      case 'PageUp': selectRow(cur - 20); return true;
      case 'PageDown': selectRow(cur + 20); return true;
      case 'Home': selectRow(0); return true;
      case 'End': selectRow(S.rows.length - 1); return true;
      case 'Escape': return clearFilter();
      default: return false;
    }
  },
};

function setupKeyboard() {
  const sc = $('shortcuts');
  const setCtx = (ctx) => {
    if (ctx === S.ctx) return;
    if (S.ctx === 'map' && !S.tipByMouse) $('tip').hidden = true;
    S.ctx = ctx;
    for (const [c, id] of Object.entries(PANES)) $(id).classList.toggle('ctx-active', c === ctx);
    renderKeys();
    draw();
  };
  document.addEventListener('focusin', (e) => setCtx(ctxOf(e.target)));
  document.addEventListener('focusout', (e) => { if (!ctxOf(e.relatedTarget)) setCtx(null); });
  // kliknięcie w dowolne miejsce panelu (pasek, legenda, filtry, tło) wybiera go dla klawiatury;
  // kontrolki (suwak, przyciski, pola) dostają fokus normalnie, a kontekst i tak idzie za panelem
  document.addEventListener('mousedown', (e) => {
    const ctx = ctxOf(e.target);
    if (!ctx) return;
    setCtx(ctx);
    if (!e.target.closest('input, select, textarea, button, a, [tabindex]')) setTimeout(() => focusPane(ctx));
  });
  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 's') { e.preventDefault(); saveRun(); return; }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (document.querySelector('dialog[open]')) return; // dialog: Esc zamyka go sam (natywnie)
    const t = e.target instanceof Element ? e.target : document.body;
    if (t.closest('input, select, textarea')) {
      if (e.key === 'Escape') t.blur();
      return;
    }
    if (!sc.hidden && (e.key === 'Escape' || e.key === '?')) { sc.hidden = true; e.preventDefault(); return; }
    if (S.ctx && KEY[S.ctx](e)) { e.preventDefault(); return; }
    // przycisk z fokusem: Enter i spacja zostają przyciskowi
    if (t.closest('button') && (e.key === ' ' || e.key === 'Enter')) return;
    switch (e.key) {
      case ' ': togglePlay(); break;
      case 'l': case 'L': goLive(); break;
      case 's': case 'S': openSummary(); break;
      case 'o': case 'O': openRuns(); break;
      case 'x': case 'X': stopRun(); break;
      case '1': focusPane('map'); break;
      case '2': focusPane('timeline'); break;
      case '3': focusPane('robots'); break;
      case '4': focusPane('events'); break;
      case '?': renderShortcuts(); sc.hidden = false; break;
      case 'ArrowLeft': step(-1); break;   // bez panelu: jak na osi czasu
      case 'ArrowRight': step(1); break;
      case 'Home': setCursor(0); break;
      case 'Escape': clearFilter(); break;
      default: return;
    }
    e.preventDefault();
  });
  sc.addEventListener('click', () => { sc.hidden = true; });
  renderKeys();
}

// ---------- podsumowanie przebiegu (dialog) ----------

function summaryData() {
  const st = fresh();
  const perRobot = new Map(S.init.robots.map((r) => [r.id, { exitT: null, firstErr: null }]));
  const groups = new Map();
  for (const e of S.events) {
    apply(st, e);
    if (e.type === 'response' && e.result === 'EXIT_FOUND') perRobot.get(e.robot).exitT = e.t;
    if (e.type === 'error' || e.type === 'warn') {
      // grupujemy po treści bez liczb (pola, numery robotów, czasy)
      const key = e.type + ':' + e.msg.replace(/\d+([.,]\d+)?/g, '#');
      const g = groups.get(key) ?? { type: e.type, msg: e.msg, n: 0, t: e.t, i: e.i, robots: new Set() };
      g.n++;
      if (e.robot != null) g.robots.add(e.robot);
      groups.set(key, g);
      const pr = e.robot != null && perRobot.get(e.robot);
      if (pr && e.type === 'error' && !pr.firstErr) pr.firstErr = e;
    }
  }
  const sorted = [...groups.values()].sort((a, b) => b.n - a.n || a.t - b.t);
  return { st, perRobot, errors: sorted.filter((g) => g.type === 'error'), warns: sorted.filter((g) => g.type === 'warn') };
}

function openSummary() {
  const dlg = $('summary');
  if (!S.init) return;
  const end = S.end;
  const { st, perRobot, errors, warns } = summaryData();
  const p = S.init.params;
  const n = S.init.robots.length;
  const exited = end ? end.exited : st.exited;
  const errCount = end ? end.errors : st.errors;
  const warnCount = end ? end.warnings : st.warnings;
  const badge = !end ? '<span class="badge busy">przebieg trwa</span>' : end.ok ? '<span class="badge ok">zaliczony</span>' : '<span class="badge bad">niezaliczony</span>';

  const why = [];
  if (!end) why.push('Przebieg jeszcze trwa: liczby są z chwili otwarcia.');
  else if (end.ok) why.push('Wszystkie roboty wyszły, moveRobotsToExit się zakończyła i nie było żadnego błędu.');
  else {
    if (!end.returned) why.push(`moveRobotsToExit nie zakończyła się w ${p.timeout} s (limit runnera), więc przebieg przerwano.`);
    if (exited < n) why.push(`Wyszło ${exited} z ${n} robotów.`);
    if (errCount) why.push(`${errCount} ${plural(errCount, 'błąd', 'błędy', 'błędów')} (naruszenia zasad zadania, lista niżej).`);
  }

  const card = (value, label, desc, cls = '') => `<div class="sum-card"><div class="v ${cls}">${value}</div><div class="l">${label}</div><div class="d">${esc(desc)}</div></div>`;
  const cards = [
    card(end ? `${end.ms.toFixed(0)} ms` : '…', 'Czas przebiegu', HELP.endMs[1]),
    card(`${exited}/${n}`, 'Wyszło', HELP.endExited[1], exited === n ? 'ok' : 'bad'),
    card(end ? end.moves : st.robots.size && [...st.robots.values()].reduce((a, r) => a + r.moves, 0), 'Ruchy', HELP.endMoves[1]),
    card(end ? end.maxInFlight : '…', 'Najwięcej naraz w ruchu', HELP.maxInFlight[1], end && n > 1 && end.maxInFlight < 2 ? 'bad' : ''),
    card(errCount, 'Błędy', HELP.endErrors[1], errCount ? 'bad' : 'ok'),
    card(warnCount, 'Uwagi', HELP.endWarnings[1]),
  ].join('');

  const groupList = (list, empty) => list.length
    ? `<div class="groups">${list.map((g) => `<button type="button" class="group ${g.type}" data-i="${g.i}"><span class="n">${g.n}×</span><span>${esc(g.msg)}${g.robots.size ? `<div class="rb">roboty: ${[...g.robots].join(', ')}</div>` : ''}</span><span class="t">pierwszy: ${g.t.toFixed(1)} ms ›</span></button>`).join('')}</div>`
    : `<p class="muted small">${empty}</p>`;

  const robotsRows = S.init.robots.map((r) => {
    const x = st.robots.get(r.id), pr = perRobot.get(r.id);
    return `<tr><td><span class="dot" style="background:${S.color.get(r.id)}"></span>${r.id}</td><td>${pr.exitT != null ? `po ${pr.exitT.toFixed(0)} ms` : 'nie'}</td><td>${x.moves}</td><td class="${x.errors ? 'err' : ''}">${x.errors}</td><td>${pr.firstErr ? `<a data-i="${pr.firstErr.i}">${pr.firstErr.t.toFixed(1)} ms</a>` : '–'}</td></tr>`;
  }).join('');

  dlg.innerHTML = `
    <div class="sum-head"><h2>${S.fromFile ? `Plik ${esc(S.fromFile)}` : `Przebieg #${S.runNo ?? ''}`}</h2>${badge}<span class="muted">seed ${esc(p.seed)} · plansza ${p.rows}×${p.cols} · ${n} ${plural(n, 'robot', 'roboty', 'robotów')} · ruch ${p.minDelay.toFixed(0)}–${p.maxDelay.toFixed(0)} ms</span><button type="button" class="close" data-close>Zamknij</button></div>
    <div class="sum-body">
      <ul class="sum-verdict">${why.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>
      <div class="sum-cards">${cards}</div>
      <div><h3>Błędy według rodzaju</h3>${groupList(errors, 'Brak błędów.')}<p class="muted small">Kliknięcie przewija oś czasu do pierwszego takiego zdarzenia.</p></div>
      <div><h3>Uwagi</h3>${groupList(warns, 'Brak uwag.')}</div>
      <div><h3>Roboty</h3><table class="sum-table"><tr><th>robot</th><th>wyszedł</th><th>ruchy</th><th>błędy</th><th>pierwszy błąd</th></tr>${robotsRows}</table></div>
      <div class="sum-foot"><button type="button" data-save>Zapisz przebieg</button><button type="button" data-copy>Kopiuj link do planszy</button><button type="button" data-close>Zamknij</button></div>
    </div>`;
  if (!dlg.open) dlg.showModal();
}

function jumpToEvent(i) {
  $('summary').close();
  const ri = S.rows.findIndex((r) => r.i === i);
  if (ri >= 0) { focusPane('events'); selectRow(ri); }
  else { setCursor(S.events[i].t); focusPane('timeline'); }
}

function setupFiles() {
  const dlg = $('runs');
  $('save').addEventListener('click', saveRun);
  $('stop').addEventListener('click', stopRun);
  $('runsBtn').addEventListener('click', () => openRuns());
  $('backLive').addEventListener('click', backToServer);
  $('fileInput').addEventListener('change', (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) loadRunFile(f); });
  const openFile = async () => {
    if ('showOpenFilePicker' in window) {
      try {
        const [h] = await showOpenFilePicker({ id: 'zad02-przebiegi', types: [{ description: 'Przebieg (NDJSON)', accept: { 'application/x-ndjson': ['.ndjson', '.jsonl'] } }] });
        loadRunFile(await h.getFile());
      } catch (e) { if (e.name !== 'AbortError') toast(esc(e.message), true); }
    } else $('fileInput').click();
  };
  const pickRow = (tr) => { const x = S.runFiles?.[+tr.dataset.k]; if (x) loadRunFile(x.f); };
  dlg.addEventListener('click', (e) => {
    if (e.target === dlg || e.target.closest('[data-close]')) { dlg.close(); return; }
    if (e.target.closest('[data-pick]')) { openRuns(true); return; }
    if (e.target.closest('[data-file]')) { openFile(); return; }
    if (e.target.closest('[data-save]')) { saveRun(); return; }
    const tr = e.target.closest('tr.f');
    if (tr) pickRow(tr);
  });
  dlg.addEventListener('keydown', (e) => {
    const tr = e.target.closest?.('tr.f');
    if (!tr) return;
    if (e.key === 'Enter') { pickRow(tr); e.preventDefault(); }
    else if (e.key === 'ArrowDown') { tr.nextElementSibling?.focus(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { (tr.previousElementSibling?.matches('tr.f') ? tr.previousElementSibling : tr).focus(); e.preventDefault(); }
  });
  // upuszczenie pliku na stronę też go odtwarza
  addEventListener('dragover', (e) => { if (e.dataTransfer?.types.includes('Files')) e.preventDefault(); });
  addEventListener('drop', (e) => { const f = e.dataTransfer?.files[0]; if (f) { e.preventDefault(); loadRunFile(f); } });
}

function setupSummary() {
  const dlg = $('summary');
  $('runChip').addEventListener('click', openSummary);
  dlg.addEventListener('click', async (e) => {
    if (e.target === dlg || e.target.closest('[data-close]')) { dlg.close(); return; }
    const j = e.target.closest('[data-i]');
    if (j) { jumpToEvent(+j.dataset.i); return; }
    if (e.target.closest('[data-save]')) { saveRun(); return; }
    if (e.target.closest('[data-copy]')) {
      const b = e.target.closest('[data-copy]');
      try { await navigator.clipboard.writeText(location.href); b.textContent = 'Skopiowano'; } catch { prompt('Link:', location.href); }
    }
  });
}


// ---------- seria testów „A teraz mnie wypierdol” ----------
// Testy (runner/RunnerScenarios.java) idą po kolei, każdy jako zwykły przebieg z parametrem scenario;
// pierwszy niezaliczony kończy serię filmem (web/meme.mp4) i dialogiem z wynikiem.

const SUITE = { active: false, single: false, tests: [], i: 0, results: [], failed: null };
// results[k]: wynik k-tego testu z listy ({ test, end }); failed: niezaliczony test, na którym stanęła seria

const doneCount = () => SUITE.results.filter(Boolean).length;

async function fetchSuite() {
  const r = await fetch('/api/suite');
  const j = await r.json();
  if (!r.ok) throw new Error(j.error || r.status);
  return j.tests;
}

// lista testów i suma limitów (popover czaszki, chip z listą); po każdej kompilacji od nowa
async function suiteLimits() {
  try {
    const tests = await fetchSuite();
    SUITE.maxS = tests.reduce((a, t) => a + t.timeout, 0);
    SUITE.count = tests.length;
    if (!SUITE.active) {
      // nowa lista (np. zmienione mapy albo limity): stare wyniki zostają tylko przy tych samych testach
      const same = tests.length === SUITE.tests.length && tests.every((t, k) => t.id === SUITE.tests[k].id && t.timeout === SUITE.tests[k].timeout);
      if (!same) Object.assign(SUITE, { results: [], failed: null });
      SUITE.tests = tests;
      updateSuiteUi();
    }
  } catch { /* bez serwera: popover bez czasu */ }
}

async function toggleSuite() {
  if (SUITE.active) { stopSuite(); return; }
  try { SUITE.tests = await fetchSuite(); }
  catch (e) { toast(`Nie da się pobrać listy testów: ${esc(e.message)}`, true); return; }
  Object.assign(SUITE, { active: true, single: false, i: 0, results: [], failed: null });
  if ($('suiteDlg').open) $('suiteDlg').close();
  $('memeVideo').load(); // film gotowy na moment porażki
  runSuiteTest();
}

// jeden test z listy (przycisk ▶ w wierszu): bez kolejnych testów, ale z filmem, gdy padnie
function runSingleTest(k) {
  if (SUITE.active) stopSuite(true);
  Object.assign(SUITE, { active: true, single: true, i: k, failed: null });
  SUITE.results[k] = undefined;
  if ($('suiteDlg').open) $('suiteDlg').close();
  $('memeVideo').load();
  runSuiteTest();
}

function runSuiteTest() {
  const t = SUITE.tests[SUITE.i];
  const q = new URLSearchParams({ seed: 'test-' + t.id.replace('/', '-'), scenario: t.id });
  history.pushState(null, '', '?' + q);
  readUrl();
  S.fromFile = null;
  $('backLive').hidden = true;
  updateSuiteUi();
  connect(true);
}

function stopSuite(quiet = false) {
  SUITE.active = false;
  updateSuiteUi();
  if (S.running && S.session != null) fetch(`/api/stop?session=${encodeURIComponent(S.session)}`, { method: 'POST' }).catch(() => {});
  if (!quiet) toast(SUITE.single ? 'Test przerwany' : `Seria przerwana po ${doneCount()} z ${SUITE.tests.length} testów`);
}

function currentSuiteTest(ev) {
  const t = SUITE.active && SUITE.tests[SUITE.i];
  return t && S.init?.params.scenario === t.id ? t : null;
}

// true: koniec przebiegu obsłużyła seria (bez zwykłego podsumowania)
function suiteOnEnd(ev) {
  const t = currentSuiteTest(ev);
  if (!t) return false;
  SUITE.results[SUITE.i] = { test: t, end: ev };
  if (!ev.ok) { suiteFailed(t, ev); return true; }
  if (SUITE.single || SUITE.i + 1 >= SUITE.tests.length) { SUITE.active = false; updateSuiteUi(); openSuiteDialog(); return true; }
  SUITE.i++;
  updateSuiteUi();
  setTimeout(() => { if (SUITE.active) runSuiteTest(); }, 250);
  return true;
}

// runner padł bez zdarzenia "end" (wyjątek w JVM, zabity proces)
function suiteOnCrash(ev) {
  const t = currentSuiteTest(ev);
  if (!t) return;
  const end = { ok: false, returned: false, ms: 0, exited: 0, robots: S.init?.robots.length ?? 0, errors: 1, warnings: 0, crash: `runner zakończył się bez podsumowania (kod ${ev.code ?? ev.signal})` };
  SUITE.results[SUITE.i] = { test: t, end };
  suiteFailed(t, end);
}

function suiteOnStopped(ev) {
  // przerwany ręcznie (kwadrat Uruchom/Przerwij) albo karta zamknięta: seria też staje; kompilacja uruchomi test od nowa
  if (SUITE.active && ev.reason === 'przerwany') { SUITE.active = false; updateSuiteUi(); }
}

function suiteFailed(t, end) {
  SUITE.active = false;
  SUITE.failed = { test: t, end, k: SUITE.i };
  updateSuiteUi();
  playMeme(() => openSuiteDialog());
}

function playMeme(then) {
  const box = $('meme'), v = $('memeVideo');
  let done = false;
  const finish = () => {
    if (done) return;
    done = true;
    v.pause();
    box.hidden = true;
    removeEventListener('keydown', onKey, true);
    then();
  };
  const onKey = (e) => { if (e.key === 'Escape' || e.key === ' ' || e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); finish(); } };
  box.hidden = false;
  box.onclick = finish;
  v.onended = finish;
  v.onerror = finish;
  addEventListener('keydown', onKey, true);
  v.currentTime = 0;
  v.muted = false;
  v.play().catch(() => { v.muted = true; v.play().catch(finish); }); // bez dźwięku, gdy przeglądarka nie pozwala
}

function updateSuiteUi() {
  const b = $('suite'), c = $('suiteChip');
  b.classList.toggle('running', SUITE.active);
  b.setAttribute('aria-label', SUITE.active ? (SUITE.single ? 'Przerwij test' : 'Przerwij serię testów') : 'A teraz mnie wypierdol');
  const n = SUITE.tests.length;
  if (!n) { c.hidden = true; return; }
  c.hidden = false;
  const done = doneCount();
  if (SUITE.active) {
    const t = SUITE.tests[SUITE.i];
    c.className = 'chip run busy';
    c.textContent = SUITE.single ? `test ${SUITE.i + 1}: ${t.label}` : `test ${SUITE.i + 1}/${n} · ${t.label}`;
  } else if (SUITE.failed) {
    c.className = 'chip run bad done';
    c.textContent = `padł test ${SUITE.failed.k + 1}/${n}`;
  } else if (done === n) {
    c.className = 'chip run ok done';
    c.textContent = `testy: ${n}/${n} OK`;
  } else if (done) {
    c.className = 'chip run';
    c.textContent = `testy: ${done}/${n} OK`;
  } else {
    c.className = 'chip run';
    c.textContent = `testy (${n})`;
  }
  c.title = 'Lista testów: wyniki, a ▶ w wierszu uruchamia jeden test';
}

function fmtS(ms) { return ms >= 10000 ? `${(ms / 1000).toFixed(0)} s` : ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`; }

async function openSuiteDialog() {
  if (!SUITE.tests.length) {
    try { SUITE.tests = await fetchSuite(); } catch (e) { toast(`Nie da się pobrać listy testów: ${esc(e.message)}`, true); return; }
  }
  const dlg = $('suiteDlg');
  const n = SUITE.tests.length;
  const f = SUITE.failed;
  const done = doneCount();
  const passed = SUITE.results.filter((r) => r?.end.ok).length;
  let head, body = '';
  if (f) {
    const { test: t, end } = f;
    const why = [];
    if (end.crash) why.push(end.crash);
    if (!end.crash && !end.returned) why.push(`moveRobotsToExit nie zakończyła się w limicie ${fmtS(t.timeout * 1000)} (6 × typowe rozwiązanie: ${fmtS(t.typicalMs)}).`);
    if (!end.crash && end.exited < end.robots) why.push(`Wyszło ${end.exited} z ${end.robots} robotów.`);
    // limit czasu i roboty, które nie wyszły, są już opisane wyżej
    const errs = (S.init?.params.scenario === t.id ? summaryData().errors : [])
      .filter((g) => !/limit runnera|przed limitem czasu/.test(g.msg));
    for (const g of errs.slice(0, 6)) why.push(`${g.n}× ${g.msg}`);
    if (errs.length > 6) why.push(`… i ${errs.length - 6} innych rodzajów błędów (Podsumowanie przebiegu).`);
    head = `<h2>Padł test ${f.k + 1}/${n}: ${esc(t.label)}</h2><span class="badge bad">niezaliczony</span>`;
    body += `<p class="suite-about">${esc(t.about)}</p>
      <div class="suite-fail"><b>Dlaczego</b><ul>${why.map((w) => `<li>${srcLinks(esc(w))}</li>`).join('')}</ul></div>
      <div class="sum-cards">
        <div class="sum-card"><div class="v bad">${end.exited}/${end.robots}</div><div class="l">Wyszło</div></div>
        <div class="sum-card"><div class="v">${end.returned ? fmtS(end.ms) : '—'}</div><div class="l">Czas</div><div class="d">limit ${fmtS(t.timeout * 1000)}, typowo ${fmtS(t.typicalMs)}</div></div>
        <div class="sum-card"><div class="v ${end.errors ? 'bad' : 'ok'}">${end.errors}</div><div class="l">Błędy</div></div>
        <div class="sum-card"><div class="v">${end.cpu ? end.cpu.maxThreadPct + '%' : '—'}</div><div class="l">Najwięcej CPU jednego wątku</div><div class="d">przez 2 s; ponad 80% to aktywne czekanie</div></div>
      </div>`;
  } else if (SUITE.single && done) {
    const k = SUITE.i, t = SUITE.tests[k];
    head = `<h2>Test ${k + 1}/${n}: ${esc(t.label)}</h2><span class="badge ok">zaliczony</span>`;
  } else {
    head = done === n && passed === n ? `<h2>Przeżyło: ${n}/${n} testów</h2><span class="badge ok">zaliczone</span>` : `<h2>Testy: ${passed}/${n} zaliczonych</h2>`;
  }
  const rows = SUITE.tests.map((t, k) => {
    const r = SUITE.results[k];
    const res = !r ? '<span class="muted">–</span>' : r.end.ok ? '<span class="ok">OK</span>' : '<span class="bad">padł</span>';
    const ms = r?.end.returned ? r.end.ms : null;
    const cur = (f && f.k === k) || (SUITE.single && SUITE.i === k && r);
    return `<tr class="${cur ? 'cur' : ''}"><td><button type="button" class="run1" data-run="${k}" title="Uruchom tylko ten test" aria-label="Uruchom test ${k + 1}"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4.5 2.8v10.4a.6.6 0 0 0 .9.5l8.3-5.2a.6.6 0 0 0 0-1L5.4 2.3a.6.6 0 0 0-.9.5z"/></svg></button></td><td>${k + 1}</td><td title="${esc(t.about)}">${esc(t.map)}</td><td>${esc(t.variant)}</td><td>${res}</td><td class="num">${ms != null ? fmtS(ms) : '–'}</td><td class="num">${fmtS(t.typicalMs)}</td><td class="num">${ms != null ? (ms / t.typicalMs).toFixed(1) + '×' : '–'}</td><td class="num">${fmtS(t.timeout * 1000)}</td><td class="num">${r?.end.cpu ? r.end.cpu.maxThreadPct + '%' : '–'}</td></tr>`;
  }).join('');
  body += `<div><h3>Testy (${passed} zaliczonych; ▶ uruchamia jeden test)</h3><table class="suite-list"><tr><th></th><th>#</th><th>mapa</th><th>roboty</th><th>wynik</th><th class="num">czas</th><th class="num">typowo</th><th class="num">× typowo</th><th class="num">limit</th><th class="num">CPU wątku</th></tr>${rows}</table>
    <p class="muted small">Typowo: (2 × wolne pola + roboty) ruchów, bo robot, który nie zna mapy, w najgorszym razie obchodzi ją tam i z powrotem, a wyjście przyjmuje jednego robota na ruch; ruch trwa średnio ${SUITE.tests[0] ? (140 / SUITE.tests[0].speed).toFixed(0) : 7} ms. Limit: 6 × typowo, najmniej 5 s (prowadzący: limit kilkukrotnie dłuższy niż typowe rozwiązanie).</p></div>`;
  const btns = (f ? '<button type="button" data-sum>Podsumowanie przebiegu</button><button type="button" data-again>Ten test jeszcze raz</button>'
    + (SUITE.single ? '' : '<button type="button" data-continue>Seria dalej od tego testu</button>') : '')
    + '<button type="button" data-restart>Cała seria od nowa</button>';
  dlg.innerHTML = `<div class="sum-head">${head}<button type="button" class="close" data-close>Zamknij</button></div>
    <div class="sum-body">${body}<div class="sum-foot">${btns}<button type="button" data-close>Zamknij</button></div></div>`;
  if (!dlg.open) dlg.showModal();
}

function setupSuite() {
  $('suite').addEventListener('click', toggleSuite);
  $('suiteChip').addEventListener('click', openSuiteDialog);
  const dlg = $('suiteDlg');
  dlg.addEventListener('click', (e) => {
    if (e.target === dlg || e.target.closest('[data-close]')) { dlg.close(); return; }
    const one = e.target.closest('[data-run]');
    if (one) { runSingleTest(+one.dataset.run); return; }
    if (e.target.closest('[data-sum]')) { dlg.close(); openSummary(); return; }
    if (e.target.closest('[data-again]')) { runSingleTest(SUITE.failed.k); return; }
    if (e.target.closest('[data-continue]')) {
      const k = SUITE.failed.k;
      dlg.close();
      Object.assign(SUITE, { active: true, single: false, i: k, failed: null });
      SUITE.results[k] = undefined;
      runSuiteTest();
      return;
    }
    if (e.target.closest('[data-restart]')) { dlg.close(); toggleSuite(); }
  });
}

// ---------- popover z wyjaśnieniem statystyk ----------

function setupHelp() {
  const pop = $('pop');
  let anchor = null, pinned = false;
  const show = (el) => {
    const key = el.dataset.help;
    const [title, text] = HELP[key] || [key, ''];
    let html = `<div class="h">${esc(title)}</div>${esc(text)}`;
    if (key === 'build' && S.buildWarnings) html += `<pre>${esc(S.buildWarnings)}</pre>`;
    if (key === 'save' || key === 'runs') html += `<div class="muted">folder: <code>${esc(RUNS_PATH.value)}</code></div>`;
    if (key === 'suite') {
      html += `<div class="muted">${SUITE.maxS ? `Cała seria trwa najwyżej ok. ${Math.ceil(SUITE.maxS / 60)} min (${SUITE.count} testów, suma limitów), zwykle krócej.` : 'Czas serii: liczę…'}</div>`;
      if (!SUITE.maxS) suiteLimits().then(() => { if (anchor === el) show(el); });
    }
    pop.innerHTML = html;
    pop.classList.toggle('danger', key === 'runIndependently');
    pop.hidden = false;
    anchor = el;
    place();
  };
  const place = () => {
    const r = anchor.getBoundingClientRect(), p = pop.getBoundingClientRect();
    const left = Math.max(8, Math.min(r.left, innerWidth - p.width - 8));
    const top = r.bottom + 6 + p.height > innerHeight ? r.top - p.height - 6 : r.bottom + 6;
    pop.style.left = `${left}px`;
    pop.style.top = `${Math.max(8, top)}px`;
  };
  const hide = () => { pop.hidden = true; pop.classList.remove('danger'); anchor = null; pinned = false; };
  document.addEventListener('mouseover', (e) => {
    const el = e.target.closest('[data-help]');
    if (el && el !== anchor) { pinned = false; show(el); }
    else if (!el && anchor && !pinned) hide();
  });
  document.addEventListener('focusin', (e) => { const el = e.target.closest('[data-help]'); if (el) show(el); });
  document.addEventListener('focusout', (e) => { if (e.target === anchor) hide(); });
  // kliknięcie przypina (dotyk), drugie albo poza statystyką zamyka; kliknięcie w wiersz listy nadal działa
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-help]');
    if (!el) { if (anchor) hide(); return; }
    if (el.tagName === 'BUTTON') return; // przycisk wykonuje akcję; opis zostaje, póki mysz jest nad nim
    if (pinned && el === anchor) hide(); else { show(el); pinned = true; }
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });
  // Przewijanie (także samoczynne przewijanie listy na żywo) nie zamyka popovera, tylko go przesuwa;
  // zamykamy, gdy statystyka zniknęła ze strony albo wyjechała poza okno.
  const follow = () => {
    if (!anchor) return;
    if (!anchor.isConnected) { hide(); return; }
    const r = anchor.getBoundingClientRect();
    if (r.bottom < 0 || r.top > innerHeight) { hide(); return; }
    place();
  };
  addEventListener('scroll', follow, true);
  addEventListener('resize', follow);
}

setupUi();
setupHelp();
runsDirPath();
document.addEventListener('click', (e) => {
  const a = e.target instanceof Element && e.target.closest('a.src');
  if (!a) return;
  e.preventDefault();
  e.stopPropagation();
  openSource(a);
}, true);
setupKeyboard();
setupSummary();
setupFiles();
setupSuite();
darkQuery.addEventListener('change', applyTheme);
applyTheme();
updateStop();
readUrl();
connect();
draw();
