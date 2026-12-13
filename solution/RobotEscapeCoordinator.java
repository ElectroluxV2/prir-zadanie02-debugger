/*
 * Copyright (c) 2026 Mateusz Budzisz. All rights reserved.
 *
 * Zadanie 02 (PRiR): rozwiazanie v2, wyslane w terminie I (13.12.2026).
 */

import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.locks.Condition;
import java.util.concurrent.locks.ReentrantLock;
import java.util.function.Predicate;

/**
 * Robot idzie BFS-em do wyjscia, jesli zna do niego droge (roboty nie sa przeszkoda),
 * a jesli nie, do najblizszego nieznanego pola (roboty sa przeszkoda).
 * a jesli nie, do najblizszego pola bez robotow jako przeszkody (bedzie szedl gesiego za robotem odkrywajacym mape)
 * gdy nie ma dokad isc, watek spi (np gdy stoi w kolejce wielu robotow w linii).
 */
public class RobotEscapeCoordinator implements Robots {
	private final Set<Position> free = new HashSet<>();
	private final Set<Position> walls = new HashSet<>();
	private final Set<Position> taken = new HashSet<>();
	private Optional<Position> exit = Optional.empty();
    private final ReentrantLock lock = new ReentrantLock();
    /// Robots that wait for any new tile, not specific one
    private final Condition mapChanged = lock.newCondition();
    /// Robots that wait for specific tile to be free
    private final Map<Position, Condition> cellFree = new HashMap<>();
    private int rows;
	private int cols;
	private List<RobotController> controllers;
	private List<Position> starts;
    /// Kolejnosc jak Direction: UP, DOWN, LEFT, RIGHT
    private final int[][] dirs = {{-1, 0}, {1, 0}, {0, -1}, {0, 1}};

	@Override
	public void boardSize(int rows, int cols) {
		this.rows = rows;
		this.cols = cols;
	}

	@Override
	public void setRobotControllers(List<RobotController> robotControllers) {
		controllers = robotControllers;
	}

	@Override
	public void initialPositions(List<Position> initialPositions) {
		starts = initialPositions;
	}

	@Override
	public void moveRobotsToExit() {
		List<Thread> threads = new ArrayList<>();
		for (int i = 0; i < controllers.size(); i++) {
			RobotController robot = controllers.get(i);
			Position start = starts.get(i);
			free.add(start); // BFS potrzebuje, gdy szuka drogi przez stojace roboty
			taken.add(start);
			threads.add(new Thread(() -> moveRobotLoop(robot, start)));
		}
		threads.forEach(Thread::start);
		try {
			for (Thread t : threads) t.join();
		} catch (InterruptedException e) {
			Thread.currentThread().interrupt();
		}
	}

	private void moveRobotLoop(RobotController robot, Position pos) {
		BlockingQueue<MoveDone> results = new ArrayBlockingQueue<>(1); // Najwyzej jeden wynik naraz
		// Tresc zadania zabrania logiki w moveDone, ma sie szybko skonczyc
		robot.setListener((_, result) -> results.add(new MoveDone(result, Thread.currentThread())));
		try {
            var lastDirIndex = 0;
			while (true) {
				Position next = reserveNextStep(pos, lastDirIndex);
                var dir = direction(pos, next);
                lastDirIndex = dir.ordinal();
				robot.moveRobot(dir);
				MoveDone done = results.take(); // Najpierw take, potem join, zeby nie zakleszczyc
				done.thread().join(); // Tresc zadania: moveDone ma sie skonczyc przed nastepnym ruchem
				movedThreadSafe(pos, next, done.result());
				if (done.result() == MoveResult.EXIT_FOUND) return;
				if (done.result() == MoveResult.SUCCESS) pos = next;
			}
		} catch (InterruptedException e) {
			Thread.currentThread().interrupt();
		}
	}

	/** Wybiera i rezerwuje nastepne pole robota; gdy nie ma dokad isc, spi do zmiany na mapie. */
	private Position reserveNextStep(Position from, int lastDirIndex) throws InterruptedException {
        lock.lock();
        try {
            while (true) {
                // Do wyjscia, jesli znamy do niego droge (roboty jej nie blokuja: zajete pole = czekamy w kolejce),
                // a jesli nie, do najblizszego nieznanego pola (omijajac roboty).
                Optional<Position> step = exit // Jesli jest wyjscie (i jest do niego droga)
                        .flatMap(e -> bfsStep(from, lastDirIndex, e::equals, true))
                        // Do najblizszego nieznanego pola (BFS wyklucza sciany, wiec tylko sprawdzamy, czy juz odkryte)
                        .or(() -> bfsStep(from, lastDirIndex, p -> !free.contains(p), false))
                        // W ostatecznosci do najblizszego robota, wtedy beda isc gesiego jedyna dostepna opcja
                        .or(() -> bfsStep(from, lastDirIndex, p -> !free.contains(p), true));

                if (step.isEmpty()) {
                    // Czekamy az jakis inny robot odkryje nowe pole
                    mapChanged.await();
                } else if (taken.contains(step.get())) {
                    // Chcemy wejsc na zajete pole, czekamy az sie zwolni
                    cellFree.computeIfAbsent(step.get(), _ -> lock.newCondition()).await();
                } else {
                    taken.add(step.get());
                    return step.get();
                }
            }
        } finally {
            lock.unlock();
        }
	}

	/** Zapisuje wynik ruchu na mapie, zwalnia pole i budzi roboty czekajace na konkretne pole lub na cokolwiek. */
	private void movedThreadSafe(Position from, Position to, MoveResult result) {
        lock.lock();

        try {
            var discovered = (result == MoveResult.FAILURE ? walls : free).add(to); // FAILURE to zawsze sciana
            if (result == MoveResult.EXIT_FOUND) {
                discovered = exit.isEmpty(); // tylko raz pobudzamy wszystkich ze znaleziono wyjscie
                exit = Optional.of(to);
            }
            if (result != MoveResult.FAILURE) positionReleased(from); // robot zszedl z pola (SUCCESS lub EXIT_FOUND)
            if (result != MoveResult.SUCCESS) positionReleased(to); // nie stoi na docelowym (FAILURE lub EXIT_FOUND)

            if (discovered) {
                mapChanged.signalAll();
                // tradeoff: jak ida gesiego za ostatnim robotem bez znanego wyjscia to sie bez tego zatna
                // (beda sie nawzajem sledzic zamiast za tym co odkrywa mape)
                cellFree.forEach((_, condition) -> condition.signalAll());
            }
        } finally {
            lock.unlock();
        }
	}

    private void positionReleased(Position position) {
        taken.remove(position);
        cellFree.computeIfAbsent(position, _ -> lock.newCondition()).signalAll();
    }

	/** BFS po znanych, wolnych polach do najblizszego pola spelniajacego goal, przechodzac przez roboty albo nie. */
	private Optional<Position> bfsStep(Position start, int lastDirIndex, Predicate<Position> goal, boolean throughRobots) {
		Map<Position, Position> parent = new HashMap<>();
		ArrayDeque<Position> queue = new ArrayDeque<>();
		parent.put(start, start);
		queue.add(start);
		while (!queue.isEmpty()) {
			Position p = queue.poll();
			for (int direction = 0; direction < 4; direction++) { // bfs idzie po wszystkich dzieciach node, tu znaczy po prostu ze w kazdym kierunku
                int[] d = dirs[(lastDirIndex + direction) % 4]; // najpierw kierunek poprzedniego ruchu
				Position n = new Position(p.row() + d[0], p.col() + d[1]);
				if (n.row() <= 0 || n.col() <= 0 || n.row() >= rows - 1 || n.col() >= cols - 1) continue; // Plansza zawsze ma ramke ze scian grubosci 1, bez wyjscia
				if (parent.containsKey(n) || walls.contains(n) || (!throughRobots && taken.contains(n))) continue;
				parent.put(n, p);
				if (goal.test(n)) {
					while (!parent.get(n).equals(start)) n = parent.get(n); // cofamy sie do pierwszego kroku
					return Optional.of(n);
				}
				if (free.contains(n)) queue.add(n);
			}
		}
		return Optional.empty();
	}

	private Direction direction(Position from, Position to) {
		if (to.row() < from.row()) return Direction.UP;
		if (to.row() > from.row()) return Direction.DOWN;
		return to.col() < from.col() ? Direction.LEFT : Direction.RIGHT;
	}

    private record MoveDone(MoveResult result, Thread thread) {}
}
