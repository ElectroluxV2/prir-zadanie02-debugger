import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.BlockingQueue;

/**
 * Rozwiązanie startowe (punkt wyjścia do własnej pracy, NIE rozwiązanie zadania).
 * <p>
 * Każdym robotem steruje osobny wątek: zleca ruch i śpi (BlockingQueue.take, bez
 * Thread.sleep), dopóki moveDone nie przekaże wyniku. Robot idzie w tym samym kierunku,
 * dopóki się da, a po FAILURE bierze następny kierunek z enuma (+1 mod 4).
 * <p>
 * Czego tu brakuje (to jest właśnie zadanie): pamięci o ścianach (drugie uderzenie w tę
 * samą ścianę to błąd), unikania zderzeń z innymi robotami, dzielenia się wiedzą o wyjściu.
 */
public class RobotEscapeCoordinator implements Robots {
	private List<RobotController> controllers = List.of();

	@Override
	public void boardSize(int rows, int cols) {
	}

	@Override
	public void setRobotControllers(List<RobotController> robotControllers) {
		controllers = new ArrayList<>(robotControllers);
	}

	@Override
	public void initialPositions(List<Position> initialPositions) {
	}

	@Override
	public void moveRobotsToExit() {
		List<Thread> threads = new ArrayList<>();
		for (RobotController controller : controllers) {
			Thread t = new Thread(new Pilot(controller), "robot-" + controller.getRobotID());
			threads.add(t);
			t.start();
		}
		for (Thread t : threads) {
			try {
				t.join();
			} catch (InterruptedException e) {
				Thread.currentThread().interrupt();
				return;
			}
		}
	}
}

/** Wątek sterujący jednym robotem. */
class Pilot implements Runnable, RobotControllerListener {
	/** Wynik ruchu razem z wątkiem, który wywołał moveDone. */
	private record Done(MoveResult result, Thread callbackThread) {
	}

	private final RobotController controller;
	private final BlockingQueue<Done> results = new ArrayBlockingQueue<>(1);

	Pilot(RobotController controller) {
		this.controller = controller;
		controller.setListener(this);
	}

	@Override
	public void moveDone(Position newPosition, MoveResult moveResult) {
		// Tylko przekazanie wyniku: moveDone ma się szybko zakończyć.
		results.add(new Done(moveResult, Thread.currentThread()));
	}

	@Override
	public void run() {
		Direction[] all = Direction.values();
		Direction dir = Direction.UP;
		try {
			while (true) {
				controller.moveRobot(dir);
				Done done = results.take();
				// Następny moveRobot dopiero po zakończeniu moveDone: czekamy na koniec jego wątku.
				done.callbackThread().join();
				if (done.result() == MoveResult.EXIT_FOUND) return;
				if (done.result() == MoveResult.FAILURE) dir = all[(dir.ordinal() + 1) % all.length];
			}
		} catch (InterruptedException e) {
			Thread.currentThread().interrupt();
		}
	}
}
