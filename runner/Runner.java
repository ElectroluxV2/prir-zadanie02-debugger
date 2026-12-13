import java.io.BufferedOutputStream;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.lang.management.ManagementFactory;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.concurrent.ThreadLocalRandom;

/**
 * Runner Zadania 02: losuje planszę z seeda, uruchamia RobotEscapeCoordinator tak jak test
 * (boardSize, setRobotControllers, initialPositions, moveRobotsToExit) i wypisuje przebieg
 * jako NDJSON (RunnerOut). Podgląd w przeglądarce daje dev.mjs; sam runner to czysta Java.
 * <p>
 * Argumenty (wszystkie opcjonalne):
 * <pre>
 *   --seed S       tekst, z którego losowana jest plansza (domyślnie losowy)
 *   --rows R       liczba wierszy (nieparzysta, 5..99; domyślnie z seeda, 9..25)
 *   --cols C       liczba kolumn  (nieparzysta, 5..99; domyślnie z seeda, 15..41)
 *   --robots N     liczba robotów (domyślnie z seeda, 2..8)
 *   --loops P      udział usuwanych ścian tworzących pętle, 0..1 (domyślnie 0.12)
 *   --speed X      tempo ruchów: ruch trwa 60..220 ms / X (domyślnie 1)
 *   --timeout S    limit czasu moveRobotsToExit w sekundach (domyślnie 60)
 *   --www          wyślij przebieg do działającego dev.mjs (port ZAD02_PORT+1, domyślnie 8026)
 *                  i pokaż go w ostatnio otwartej karcie; brakujące parametry bierze z tej karty
 *                  (konfiguracja IntelliJ "Runner"; bez dev.mjs wypisuje NDJSON tutaj)
 * </pre>
 * Pod debuggerem (JDWP w argumentach JVM) nie ma limitu czasu ani sprawdzania 100 ms:
 * zatrzymanie na breakpoincie nie jest błędem rozwiązania.
 * Rozwiązanie jest ładowane przez refleksję, więc runner buduje się także bez niego.
 * Klasy runnera mają przedrostek Runner, żeby nie zderzyć się z klasami rozwiązania.
 */
public final class Runner {
	private Runner() {
	}

	public static void main(String[] args) throws InterruptedException {
		Map<String, String> a = parse(args);
		if (a.containsKey("www")) a = linkToWww(a);
		boolean debugger = ManagementFactory.getRuntimeMXBean().getInputArguments().stream()
				.anyMatch(x -> x.contains("jdwp"));
		RunnerWorld.debugger = debugger;
		if (a.containsKey("suite-list")) {
			RunnerOut.emit("suite", "tests", RunnerScenarios.describe());
			return;
		}
		String seed = a.getOrDefault("seed", randomSeed());
		long hash = RunnerMaze.seedHash(seed);
		Random rnd = new Random(hash);
		// Losujemy zawsze w tej samej kolejności, nadpisanie jednego parametru nie zmienia reszty.
		int rows = 9 + 2 * rnd.nextInt(9);
		int cols = 15 + 2 * rnd.nextInt(14);
		int robots = 2 + rnd.nextInt(7);
		rows = odd(intArg(a, "rows", rows));
		cols = odd(intArg(a, "cols", cols));
		robots = Math.clamp(intArg(a, "robots", robots), 1, 200);
		double loops = Math.clamp(doubleArg(a, "loops", 0.12), 0, 1);
		double speed = Math.clamp(doubleArg(a, "speed", 1), 0.01, 100);
		double timeout = Math.clamp(doubleArg(a, "timeout", 60), 0.1, 3600);

		// Test z serii (--scenario mapa/wariant): gotowa plansza, tempo i limit czasu z RunnerScenarios.
		RunnerScenarios.Scenario scenario = a.containsKey("scenario") ? RunnerScenarios.find(a.get("scenario")) : null;
		RunnerMaze maze;
		if (scenario != null) {
			maze = RunnerScenarios.build(scenario);
			rows = maze.rows;
			cols = maze.cols;
			loops = 0;
			speed = RunnerScenarios.SPEED;
			if (!a.containsKey("timeout")) timeout = RunnerScenarios.timeoutS(maze); // jawny --timeout wygrywa
		} else {
			maze = new RunnerMaze(rows, cols, robots, loops, rnd);
		}
		RunnerWorld world = new RunnerWorld(maze, hash, speed);

		RunnerOut.captureStdStreams();
		Thread.setDefaultUncaughtExceptionHandler((t, e) ->
				RunnerOut.error(null, "nieobsłużony wyjątek w wątku \"" + t.getName() + "\": " + RunnerOut.trace(e)));

		Map<String, Object> params = new LinkedHashMap<>();
		params.put("seed", seed);
		params.put("rows", rows);
		params.put("cols", cols);
		params.put("robots", world.robots.size());
		params.put("loops", loops);
		params.put("speed", speed);
		params.put("timeout", timeout);
		params.put("minDelay", world.minDelay());
		params.put("maxDelay", world.maxDelay());
		params.put("debugger", debugger);
		if (scenario != null) {
			params.put("scenario", scenario.id());
			params.put("scenarioLabel", scenario.label());
			params.put("typicalMoves", RunnerScenarios.typicalMoves(maze));
		}
		List<Map<String, Object>> rs = world.robots.stream().map(r -> {
			Map<String, Object> m = new LinkedHashMap<>();
			m.put("id", r.id);
			m.put("pos", r.start);
			return m;
		}).toList();
		RunnerOut.emit("init", "params", params, "map", maze.lines(), "exit", maze.exit, "robots", rs,
				"java", Runtime.version().toString());
		if (debugger)
			RunnerOut.warn(null, "JVM pod debuggerem: bez limitu czasu (--timeout) i bez sprawdzania 100 ms dla "
					+ "boardSize, setRobotControllers, initialPositions i moveDone");

		// Wątki istniejące przed rozwiązaniem nie są mierzone (RunnerCpu).
		RunnerCpu cpu = new RunnerCpu(world::robotOf);
		Robots solution;
		try {
			Class<?> c = Class.forName("RobotEscapeCoordinator");
			solution = (Robots) c.getDeclaredConstructor().newInstance();
		} catch (ClassNotFoundException e) {
			RunnerOut.error(null, "brak klasy RobotEscapeCoordinator (solution/RobotEscapeCoordinator.java)");
			world.finish(false, 0, null);
			Runtime.getRuntime().halt(0);
			return;
		} catch (ReflectiveOperationException | ClassCastException e) {
			RunnerOut.error(null, "nie da się utworzyć RobotEscapeCoordinator konstruktorem bezparametrowym "
					+ "jako Robots: " + RunnerOut.trace(e));
			world.finish(false, 0, null);
			Runtime.getRuntime().halt(0);
			return;
		}

		final int fRows = rows, fCols = cols;
		timed("boardSize", "(" + rows + ", " + cols + ")", () -> solution.boardSize(fRows, fCols));
		timed("setRobotControllers", "(" + world.robots.size() + " kontrolerów)",
				() -> solution.setRobotControllers(world.controllers()));
		timed("initialPositions", "(" + world.robots.size() + " pozycji)",
				() -> solution.initialPositions(world.initialPositions()));

		RunnerOut.emit("call", "method", "moveRobotsToExit", "phase", "start");
		double t0 = RunnerOut.now();
		Thread main = new Thread(() -> {
			try {
				solution.moveRobotsToExit();
			} catch (Throwable e) {
				RunnerOut.error(null, "wyjątek w moveRobotsToExit: " + RunnerOut.trace(e));
			}
		}, "moveRobotsToExit");
		main.start();
		cpu.start();
		main.join(debugger ? 0 : (long) (timeout * 1000));
		double ms = RunnerOut.now() - t0;
		boolean returned = !main.isAlive();
		if (returned) {
			RunnerOut.emit("call", "method", "moveRobotsToExit", "phase", "end", "ms", Math.round(ms * 100) / 100.0);
		} else {
			RunnerOut.error(null, "moveRobotsToExit nie zakończyła się w " + timeout + " s (limit runnera, --timeout)");
		}
		world.finish(returned, ms, cpu.stop());
		// halt: zawieszone wątki rozwiązania nie mogą zatrzymać procesu.
		Runtime.getRuntime().halt(0);
	}

	private static void timed(String method, String args, Runnable call) {
		double t1 = RunnerOut.now();
		try {
			call.run();
		} catch (Throwable e) {
			RunnerOut.error(null, "wyjątek w " + method + ": " + RunnerOut.trace(e));
		}
		double ms = RunnerOut.now() - t1;
		RunnerOut.emit("call", "method", method, "args", args, "ms", Math.round(ms * 100) / 100.0);
		if (ms > RunnerWorld.MAX_CALL_MS && !RunnerWorld.debugger)
			RunnerOut.error(null, String.format("%s trwało %.1f ms (tylko moveRobotsToExit może trwać dłużej niż "
					+ "100 ms)", method, ms));
	}

	private static Map<String, String> parse(String[] args) {
		Map<String, String> m = new HashMap<>();
		for (int i = 0; i < args.length; i++) {
			if (!args[i].startsWith("--")) throw new IllegalArgumentException("nieznany argument: " + args[i]);
			if (List.of("--www", "--suite-list").contains(args[i])) m.put(args[i].substring(2), "");
			else if (i + 1 < args.length) m.put(args[i].substring(2), args[++i]);
			else throw new IllegalArgumentException("brak wartości: " + args[i]);
		}
		return m;
	}

	/**
	 * Przebieg z IDE: łączy się z dev.mjs, który odpowiada jedną linią "opis karty|--seed s --rows r ...",
	 * i przełącza zdarzenia na to gniazdo. Argumenty z wiersza poleceń wygrywają z parametrami karty.
	 * Puls co 250 ms pozwala stronie pokazać „wstrzymany”, gdy debugger zatrzyma JVM.
	 */
	private static Map<String, String> linkToWww(Map<String, String> cli) throws InterruptedException {
		int port = Integer.parseInt(System.getenv().getOrDefault("ZAD02_PORT", "8025"));
		long retryUntil = 0;
		while (true) {
			Socket s = new Socket();
			try {
				s.connect(new InetSocketAddress("127.0.0.1", port + 1), 1000);
				s.setTcpNoDelay(true);
				BufferedReader in = new BufferedReader(new InputStreamReader(s.getInputStream(), StandardCharsets.UTF_8));
				String hello = in.readLine();
				if (hello != null && hello.startsWith("!brak otwartej karty")) {
					if (retryUntil == 0) retryUntil = System.nanoTime() + 5_000_000_000L;
					if (System.nanoTime() < retryUntil) {
						s.close();
						Thread.sleep(100);
						continue;
					}
				}
				if (hello == null || hello.startsWith("!")) {
					System.err.println("Runner: www odmówił (" + (hello == null ? "brak odpowiedzi" : hello.substring(1))
							+ "), wypisuję NDJSON tutaj");
					s.close();
					return cli;
				}
				String[] parts = hello.split("\\|", 2);
				String tab = parts.length > 1 ? parts[1].trim() : "";
				Map<String, String> m = parse(tab.isEmpty() ? new String[0] : tab.split(" +"));
				m.putAll(cli);
				RunnerOut.link(new BufferedOutputStream(s.getOutputStream()));
				Thread pulse = new Thread(() -> {
					while (true) {
						RunnerOut.heartbeat();
						try {
							Thread.sleep(250);
						} catch (InterruptedException e) {
							return;
						}
					}
				}, "runner-puls");
				pulse.setDaemon(true);
				pulse.start();
				String seed = m.computeIfAbsent("seed", ignored -> randomSeed());
				String url = "http://localhost:" + port + "/?seed=" + URLEncoder.encode(seed, StandardCharsets.UTF_8);
				System.err.println("Runner: " + url + " — przebieg widać w przeglądarce, " + parts[0]
						+ (tab.isEmpty() ? "" : ", parametry karty: " + tab));
				return m;
			} catch (IOException e) {
				try {
					s.close();
				} catch (IOException ignored) {
				}
				System.err.println("Runner: www nie działa na porcie " + (port + 1) + " (konfiguracja www albo "
						+ "./zad02.sh dev), wypisuję NDJSON tutaj");
				return cli;
			}
		}
	}

	private static int intArg(Map<String, String> a, String key, int def) {
		String v = a.get(key);
		return v == null || v.isBlank() ? def : Integer.parseInt(v.trim());
	}

	private static double doubleArg(Map<String, String> a, String key, double def) {
		String v = a.get(key);
		return v == null || v.isBlank() ? def : Double.parseDouble(v.trim());
	}

	private static int odd(int n) {
		n = Math.clamp(n, 5, 99);
		return n % 2 == 0 ? n + 1 : n;
	}

	private static String randomSeed() {
		return Long.toString(ThreadLocalRandom.current().nextLong(36L * 36 * 36 * 36 * 36, 36L * 36 * 36 * 36 * 36 * 36),
				36);
	}
}
