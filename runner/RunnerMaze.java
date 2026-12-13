import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Deque;
import java.util.List;
import java.util.Random;

/**
 * Losowa plansza Zadania 02, jak na rysunku w treści: każde pole jest ścianą albo przejściem,
 * brzeg planszy to ściany, jedno losowe przejście (w dowolnym miejscu) to wyjście.
 * <p>
 * Przejścia to labirynt (DFS po polach o nieparzystych współrzędnych), w którym potem
 * losowo usuwamy część ścian, więc są pętle i do wyjścia prowadzi zwykle więcej niż jedna
 * droga. Labirynt jest spójny: z każdego pola startowego da się dojść do wyjścia.
 */
final class RunnerMaze {
	final int rows;
	final int cols;
	final boolean[][] wall;
	final Position exit;
	final List<Position> starts = new ArrayList<>();
	final List<Integer> ids = new ArrayList<>();

	RunnerMaze(int rows, int cols, int robots, double loops, Random rnd) {
		this.rows = rows;
		this.cols = cols;
		wall = new boolean[rows][cols];
		for (boolean[] row : wall) Arrays.fill(row, true);
		carve(rnd);
		addLoops(loops, rnd);

		List<Position> free = new ArrayList<>();
		for (int r = 1; r < rows - 1; r++)
			for (int c = 1; c < cols - 1; c++)
				if (!wall[r][c]) free.add(new Position(r, c));
		// Wyjście to dowolne przejście, także w środku planszy: rozwiązanie nie może zakładać brzegu.
		exit = free.get(rnd.nextInt(free.size()));
		free.remove(exit);
		Collections.shuffle(free, rnd);
		int n = Math.max(1, Math.min(robots, free.size()));
		starts.addAll(free.subList(0, n));
		shuffleIds(rnd);
	}

	/** Gotowa plansza (testy z RunnerScenarios): ściany, wyjście i pozycje startowe robotów. */
	RunnerMaze(boolean[][] wall, Position exit, List<Position> starts, Random rnd) {
		this.rows = wall.length;
		this.cols = wall[0].length;
		this.wall = wall;
		this.exit = exit;
		this.starts.addAll(starts);
		shuffleIds(rnd);
	}

	/** Identyfikatory są losową permutacją zakresu 0..n-1. */
	private void shuffleIds(Random rnd) {
		List<Integer> pool = new ArrayList<>();
		for (int id = 0; id < starts.size(); id++) pool.add(id);
		Collections.shuffle(pool, rnd);
		ids.addAll(pool);
	}

	boolean isWall(Position p) {
		return p.row() < 0 || p.col() < 0 || p.row() >= rows || p.col() >= cols || wall[p.row()][p.col()];
	}

	/** Wiersze planszy: '#' ściana, '.' przejście, 'E' wyjście. */
	List<String> lines() {
		List<String> out = new ArrayList<>();
		for (int r = 0; r < rows; r++) {
			StringBuilder sb = new StringBuilder(cols);
			for (int c = 0; c < cols; c++)
				sb.append(exit.row() == r && exit.col() == c ? 'E' : wall[r][c] ? '#' : '.');
			out.add(sb.toString());
		}
		return out;
	}

	/** Seed z tekstu (z URL): FNV-1a 64-bit, ten sam tekst daje tę samą planszę. */
	static long seedHash(String seed) {
		long h = 0xcbf29ce484222325L;
		for (byte b : seed.getBytes(StandardCharsets.UTF_8)) {
			h ^= b & 0xff;
			h *= 0x100000001b3L;
		}
		return h;
	}

	private void carve(Random rnd) {
		int r0 = 1 + 2 * rnd.nextInt((rows - 1) / 2);
		int c0 = 1 + 2 * rnd.nextInt((cols - 1) / 2);
		int[][] steps = {{-2, 0}, {2, 0}, {0, -2}, {0, 2}};
		Deque<int[]> stack = new ArrayDeque<>();
		wall[r0][c0] = false;
		stack.push(new int[]{r0, c0});
		while (!stack.isEmpty()) {
			int[] cur = stack.peek();
			List<int[]> next = new ArrayList<>(4);
			for (int[] d : steps) {
				int r = cur[0] + d[0], c = cur[1] + d[1];
				if (r > 0 && r < rows - 1 && c > 0 && c < cols - 1 && wall[r][c]) next.add(new int[]{r, c});
			}
			if (next.isEmpty()) {
				stack.pop();
				continue;
			}
			int[] n = next.get(rnd.nextInt(next.size()));
			wall[(cur[0] + n[0]) / 2][(cur[1] + n[1]) / 2] = false;
			wall[n[0]][n[1]] = false;
			stack.push(n);
		}
	}

	private void addLoops(double p, Random rnd) {
		for (int r = 1; r < rows - 1; r++) {
			for (int c = 1; c < cols - 1; c++) {
				if (!wall[r][c]) continue;
				boolean horizontal = !wall[r][c - 1] && !wall[r][c + 1] && wall[r - 1][c] && wall[r + 1][c];
				boolean vertical = !wall[r - 1][c] && !wall[r + 1][c] && wall[r][c - 1] && wall[r][c + 1];
				if ((horizontal || vertical) && rnd.nextDouble() < p) wall[r][c] = false;
			}
		}
	}
}
