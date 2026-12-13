import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;

/**
 * Symulacja planszy z robotami: kontrolery robotów (RobotController) dla rozwiązania
 * i pilnowanie zasad z treści zadania.
 * <p>
 * Ruch: moveRobot wraca od razu, wynik zapada po losowym czasie (różnym dla każdego ruchu,
 * więc roboty nie mają równego tempa) na wątku "runner-czas", a moveDone wywołujemy
 * zawsze na nowym wątku. Naruszenia zasad trafiają na oś czasu jako błędy i symulacja
 * trwa dalej (kolizja i ściana dają FAILURE bez ruchu).
 */
final class RunnerWorld {
	static final double MAX_CALL_MS = 100;
	/** JVM pod debuggerem: nie zgłaszamy przekroczenia 100 ms (breakpoint to nie błąd rozwiązania). */
	static volatile boolean debugger;

	private final RunnerMaze maze;
	private final Object lock = new Object();
	private final ScheduledExecutorService timer = Executors.newSingleThreadScheduledExecutor(r -> {
		Thread t = new Thread(r, "runner-czas");
		t.setDaemon(true);
		return t;
	});
	final List<SimRobot> robots = new ArrayList<>();
	private final Map<Thread, SimRobot> owners = new HashMap<>();
	private final Map<Position, Integer> wallHits = new HashMap<>();
	private final double minDelay;
	private final double maxDelay;
	private int inFlight;
	private int maxInFlight;
	private int moves;
	private int callbacks;

	RunnerWorld(RunnerMaze maze, long seed, double speed) {
		this.maze = maze;
		minDelay = 60 / speed;
		maxDelay = 220 / speed;
		for (int i = 0; i < maze.starts.size(); i++)
			robots.add(new SimRobot(maze.ids.get(i), maze.starts.get(i), new Random(seed * 31 + i)));
	}

	List<RobotController> controllers() {
		return new ArrayList<>(robots);
	}

	List<Position> initialPositions() {
		List<Position> out = new ArrayList<>();
		for (SimRobot r : robots) out.add(r.start);
		return out;
	}

	double minDelay() {
		return minDelay;
	}

	double maxDelay() {
		return maxDelay;
	}

	private static Position step(Position p, Direction d) {
		return switch (d) {
			case UP -> new Position(p.row() - 1, p.col());
			case DOWN -> new Position(p.row() + 1, p.col());
			case LEFT -> new Position(p.row(), p.col() - 1);
			case RIGHT -> new Position(p.row(), p.col() + 1);
		};
	}

	private static String who(Thread t) {
		return "\"" + t.getName() + "\"";
	}

	/** moveRobot: sprawdzenie zasad i zaplanowanie wyniku ruchu. */
	private void request(SimRobot r, Direction d) {
		Thread cur = Thread.currentThread();
		synchronized (lock) {
			int no = ++r.moveNo;
			Position target = d == null || r.pos == null ? null : step(r.pos, d);
			RunnerOut.emit("request", "robot", r.id, "move", no, "dir", d, "from", r.pos, "target", target,
					"thread", cur.getName());
			if (d == null) {
				RunnerOut.error(r.id, "moveRobot(null): zlecenie odrzucone");
				return;
			}
			if (r.exited) {
				RunnerOut.error(r.id, "moveRobot po EXIT_FOUND: robota nie ma już na planszy, zlecenie odrzucone");
				return;
			}
			if (r.listener == null)
				RunnerOut.error(r.id, "moveRobot przed setListener: wynik ruchu nie będzie miał komu przyjść");

			// Wszystkie zlecenia dla robota z jednego wątku, jeden wątek steruje jednym robotem.
			SimRobot ownedByCur = owners.get(cur);
			if (ownedByCur != null && ownedByCur != r)
				RunnerOut.error(r.id, "wątek " + who(cur) + " steruje już robotem " + ownedByCur.id
						+ " (jeden wątek może sterować tylko jednym robotem)");
			if (r.owner == null) {
				r.owner = cur;
				owners.putIfAbsent(cur, r);
			} else if (r.owner != cur) {
				RunnerOut.error(r.id, "ruch zlecony z wątku " + who(cur) + ", a wcześniejsze z " + who(r.owner)
						+ " (wszystkie zlecenia dla robota musi przekazać ten sam wątek)");
			}

			if (r.moving) {
				RunnerOut.error(r.id, "moveRobot w trakcie poprzedniego ruchu (przed moveDone): zlecenie odrzucone");
				return;
			}
			if (r.inCallback)
				RunnerOut.error(r.id, "moveRobot przed zakończeniem moveDone dla poprzedniego ruchu");

			if (maze.isWall(target)) {
				for (SimRobot o : robots)
					if (o != r && o.moving && target.equals(o.target))
						RunnerOut.error(r.id, "roboty " + o.id + " i " + r.id + " jednocześnie próbują wejść na ścianę "
								+ target.row() + "," + target.col());
			}

			r.moving = true;
			r.dir = d;
			r.target = target;
			inFlight++;
			maxInFlight = Math.max(maxInFlight, inFlight);
			long delayUs = (long) ((minDelay + r.rnd.nextDouble() * (maxDelay - minDelay)) * 1000);
			timer.schedule(() -> resolve(r, no), delayUs, TimeUnit.MICROSECONDS);
		}
	}

	/** Wynik ruchu (wątek "runner-czas"), potem moveDone na nowym wątku. */
	private void resolve(SimRobot r, int no) {
		Position newPos;
		MoveResult result;
		RobotControllerListener listener;
		synchronized (lock) {
			inFlight--;
			moves++;
			r.moving = false;
			Position from = r.pos;
			Position target = r.target;
			Thread.State ownerState = r.owner == null ? null : r.owner.getState();
			String cause = null;
			if (maze.isWall(target)) {
				int hits = wallHits.merge(target, 1, Integer::sum);
				cause = "wall";
				if (hits >= 2)
					RunnerOut.error(r.id, "uderzenie w ścianę " + target.row() + "," + target.col() + " po raz " + hits
							+ " (drugie uderzenie dowolnym robotem w to samo pole ściany to błąd)");
				result = MoveResult.FAILURE;
				newPos = from;
			} else if (target.equals(maze.exit)) {
				result = MoveResult.EXIT_FOUND;
				r.exited = true;
				r.pos = null;
				newPos = null;
			} else {
				SimRobot other = null;
				for (SimRobot o : robots)
					if (o != r && target.equals(o.pos)) other = o;
				if (other != null) {
					cause = "robot";
					RunnerOut.error(r.id, "zderzenie: robot " + r.id + " wjechał na pole " + target.row() + ","
							+ target.col() + " zajęte przez robota " + other.id + " (ruch nie wykonany, FAILURE)");
					result = MoveResult.FAILURE;
					newPos = from;
				} else {
					result = MoveResult.SUCCESS;
					r.pos = target;
					newPos = target;
				}
			}
			RunnerOut.emit("response", "robot", r.id, "move", no, "dir", r.dir, "from", from, "target", target,
					"result", result, "pos", newPos, "cause", cause, "ownerState", ownerState,
					"hits", cause == null || cause.equals("robot") ? null : wallHits.get(target));
			if (ownerState == Thread.State.RUNNABLE && !r.warnedBusy) {
				r.warnedBusy = true;
				RunnerOut.warn(r.id, "wątek " + who(r.owner) + " jest aktywny (RUNNABLE) w trakcie ruchu robota: "
						+ "aktywne czekanie zamiast uśpienia? (ostrzeżenie raz na robota)");
			}
			r.inCallback = true;
			callbacks++;
			listener = r.listener;
		}
		Thread cb = new Thread(() -> callback(r, no, listener, newPos, result), "moveDone-" + r.id + "-" + no);
		cb.start();
	}

	private void callback(SimRobot r, int no, RobotControllerListener listener, Position pos, MoveResult result) {
		double t1 = RunnerOut.now();
		try {
			if (listener != null) listener.moveDone(pos, result);
		} catch (Throwable e) {
			RunnerOut.error(r.id, "wyjątek w moveDone: " + RunnerOut.trace(e));
		}
		double ms = RunnerOut.now() - t1;
		synchronized (lock) {
			r.inCallback = false;
			callbacks--;
			RunnerOut.emit("moveDoneEnd", "robot", r.id, "move", no, "ms", Math.round(ms * 100) / 100.0);
			if (ms > MAX_CALL_MS && !debugger)
				RunnerOut.error(r.id, String.format("moveDone trwało %.1f ms (tylko moveRobotsToExit może trwać dłużej "
						+ "niż 100 ms)", ms));
			lock.notifyAll();
		}
	}

	/** Robot, którym steruje wątek (do przypisania błędu z RunnerCpu), albo null. */
	Integer robotOf(Thread t) {
		synchronized (lock) {
			SimRobot r = t == null ? null : owners.get(t);
			return r == null ? null : r.id;
		}
	}

	/** Podsumowanie po końcu moveRobotsToExit albo po limicie czasu. */
	void finish(boolean returned, double runMs, Map<String, Object> cpu) {
		long deadline = System.nanoTime() + 1_000_000_000L;
		int exited = 0;
		synchronized (lock) {
			while (callbacks > 0 && System.nanoTime() < deadline) {
				try {
					lock.wait(Math.max(1, (deadline - System.nanoTime()) / 1_000_000));
				} catch (InterruptedException e) {
					break;
				}
			}
			for (SimRobot r : robots) {
				if (r.exited) {
					exited++;
				} else {
					RunnerOut.error(r.id, returned ? "moveRobotsToExit zakończyła się, a robot nie dotarł do wyjścia"
							: "robot nie dotarł do wyjścia przed limitem czasu");
				}
				if (returned && r.owner != null && r.owner.isAlive())
					RunnerOut.error(r.id, "wątek " + who(r.owner) + " sterujący robotem działa nadal po końcu "
							+ "moveRobotsToExit (wątki sterujące mają się zakończyć)");
			}
			if (robots.size() > 1 && moves > 0 && maxInFlight < 2)
				RunnerOut.warn(null, "nie wykryto jednoczesnych ruchów robotów (roboty mają się poruszać "
						+ "jednocześnie, gdy mają wolne miejsce)");
		}
		RunnerOut.emit("end", "ok", returned && exited == robots.size() && RunnerOut.errors() == 0,
				"returned", returned, "ms", Math.round(runMs * 100) / 100.0, "moves", moves,
				"exited", exited, "robots", robots.size(), "errors", RunnerOut.errors(),
				"warnings", RunnerOut.warnings(), "maxInFlight", maxInFlight, "cpu", cpu);
	}

	/** Kontroler jednego robota, przekazywany rozwiązaniu. */
	final class SimRobot implements RobotController {
		final int id;
		final Position start;
		final Random rnd;
		Position pos;
		volatile RobotControllerListener listener;
		Thread owner;
		boolean moving;
		boolean inCallback;
		boolean exited;
		boolean warnedBusy;
		Direction dir;
		Position target;
		int moveNo;

		SimRobot(int id, Position start, Random rnd) {
			this.id = id;
			this.start = start;
			this.pos = start;
			this.rnd = rnd;
		}

		@Override
		public int getRobotID() {
			return id;
		}

		@Override
		public void setListener(RobotControllerListener listener) {
			this.listener = listener;
			RunnerOut.emit("call", "method", "setListener", "robot", id, "thread", Thread.currentThread().getName());
		}

		@Override
		public void moveRobot(Direction direction) {
			request(this, direction);
		}
	}
}
