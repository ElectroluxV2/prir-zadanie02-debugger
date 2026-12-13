import java.lang.management.ManagementFactory;
import java.lang.management.ThreadInfo;
import java.lang.management.ThreadMXBean;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;

/**
 * Czy wątki rozwiązania śpią, gdy nie mają nic do roboty: pomiar czasu procesora bez zaglądania w kod.
 * <p>
 * Co SAMPLE_MS sprawdzamy czas CPU każdego wątku rozwiązania (wszystkie wątki poza tymi, które istniały
 * przed utworzeniem RobotEscapeCoordinator, i poza wątkami runnera: runner-*, moveDone-*). Ruch robota
 * trwa kilka–kilkaset ms, a wątek, który w tym czasie czeka uśpiony (wait, join, take, park), prawie
 * nie zużywa procesora. Wątek, który przez WINDOW_MS zużył ponad THREAD_LIMIT jednego rdzenia, kręci się
 * w pętli (aktywne czekanie: pętla z warunkiem, yield, onSpinWait) i to jest błąd. Tak samo, gdy
 * wszystkie wątki rozwiązania razem zużywają ponad TOTAL_LIMIT rdzeni (wiele wątków po trochu).
 */
final class RunnerCpu {
	static final long SAMPLE_MS = 100;
	static final long WINDOW_MS = 2000;
	static final double THREAD_LIMIT = 0.8;
	static final double TOTAL_LIMIT = 2.0;

	private final ThreadMXBean mx = ManagementFactory.getThreadMXBean();
	private final Set<Long> baseline = new HashSet<>();
	private final Function<Thread, Integer> robotOf;
	private final Map<Long, Deque<long[]>> perThread = new HashMap<>();
	private long started;
	private final Set<Long> reported = new HashSet<>();
	private boolean totalReported;
	private volatile boolean running;
	private Thread sampler;
	private double maxThread;
	private double maxTotal;
	private String maxThreadName = "";

	/** robotOf: wątek -> robot, którym steruje (do przypisania błędu), albo null. */
	RunnerCpu(Function<Thread, Integer> robotOf) {
		this.robotOf = robotOf;
		if (mx.isThreadCpuTimeSupported()) {
			mx.setThreadCpuTimeEnabled(true);
			for (long id : mx.getAllThreadIds()) baseline.add(id);
		}
	}

	void start() {
		if (!mx.isThreadCpuTimeSupported() || RunnerWorld.debugger) return;
		running = true;
		sampler = new Thread(() -> {
			while (running) {
				sample();
				try {
					Thread.sleep(SAMPLE_MS);
				} catch (InterruptedException e) {
					return;
				}
			}
		}, "runner-cpu");
		sampler.setDaemon(true);
		sampler.start();
	}

	/** Zatrzymuje pomiar i zwraca podsumowanie do zdarzenia "end". */
	Map<String, Object> stop() {
		running = false;
		if (sampler != null) {
			sampler.interrupt();
			try {
				sampler.join(1000); // żadnego zdarzenia z pomiaru po "end"
			} catch (InterruptedException e) {
				Thread.currentThread().interrupt();
			}
		}
		Map<String, Object> m = new HashMap<>();
		m.put("maxThreadPct", Math.round(maxThread * 100));
		m.put("maxThread", maxThreadName);
		m.put("maxTotalCores", Math.round(maxTotal * 100) / 100.0);
		return m;
	}

	private void sample() {
		long now = System.nanoTime();
		long[] ids = mx.getAllThreadIds();
		ThreadInfo[] infos = mx.getThreadInfo(ids, 0);
		long windowCpu = 0; // CPU wszystkich żyjących wątków rozwiązania w ostatnim oknie
		Set<Long> alive = new HashSet<>();
		for (int i = 0; i < ids.length; i++) {
			ThreadInfo ti = infos[i];
			if (ti == null || baseline.contains(ids[i])) continue;
			String name = ti.getThreadName();
			if (name.startsWith("runner-") || name.startsWith("moveDone-")) continue;
			long cpu = mx.getThreadCpuTime(ids[i]);
			if (cpu < 0) continue;
			alive.add(ids[i]);
			Deque<long[]> w = perThread.computeIfAbsent(ids[i], k -> new ArrayDeque<>());
			w.addLast(new long[]{now, cpu});
			while (w.size() > 2 && now - w.peekFirst()[0] > WINDOW_MS * 1_000_000) w.removeFirst();
			long[] first = w.peekFirst();
			long wall = now - first[0];
			windowCpu += cpu - first[1];
			if (wall < WINDOW_MS * 1_000_000 * 9 / 10) continue;
			double share = (double) (cpu - first[1]) / wall;
			if (share > maxThread) {
				maxThread = share;
				maxThreadName = name;
			}
			if (share > THREAD_LIMIT && reported.add(ids[i])) {
				Integer robot = robotOf.apply(findThread(ids[i]));
				RunnerOut.error(robot, String.format(java.util.Locale.ROOT, "wątek \"%s\" zużył %.0f%% rdzenia przez "
						+ "ostatnie %.1f s: aktywne czekanie zamiast uśpienia (wait, join, take)?", name, share * 100,
						wall / 1e9));
			}
		}
		perThread.keySet().retainAll(alive);
		if (started == 0) started = now;
		if (now - started < WINDOW_MS * 1_000_000) return;
		double cores = (double) windowCpu / (WINDOW_MS * 1_000_000);
		if (cores > maxTotal) maxTotal = cores;
		if (cores > TOTAL_LIMIT && !totalReported) {
			totalReported = true;
			RunnerOut.error(null, String.format(java.util.Locale.ROOT, "wątki rozwiązania razem zużyły %.1f rdzenia "
					+ "przez ostatnie %.1f s: aktywne czekanie zamiast uśpienia (wait, join, take)?", cores,
					WINDOW_MS / 1000.0));
		}
	}

	private static Thread findThread(long id) {
		for (Thread t : Thread.getAllStackTraces().keySet())
			if (t.threadId() == id) return t;
		return null;
	}
}
