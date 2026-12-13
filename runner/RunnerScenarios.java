import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Deque;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Random;
import java.util.Set;

/**
 * Seria testów („A teraz mnie wypierdol” na stronie): spreparowane plansze 41×41 i ustawienia robotów.
 * <p>
 * Test = mapa × wariant robotów, np. "tunel/3-obok". Kolejność: najpierw wszystkie mapy z jednym
 * robotem, potem kolejne warianty (najtańsze testy pierwsze, seria staje na pierwszym błędzie).
 * Limit czasu testu to TIMEOUT_FACTOR × czas typowego rozwiązania, ale nie mniej niż MIN_TIMEOUT_S
 * (prowadzący: „jeśli typowe rozwiązanie trwa X sekund, limit będzie kilkukrotnie dłuższy”).
 * Typowe rozwiązanie robi (2 × wolne pola + roboty) ruchów: robot, który nie zna mapy, w najgorszym
 * razie obchodzi ją całą tam i z powrotem (DFS), roboty robią to równolegle, a wyjście przyjmuje
 * jednego robota na ruch. Ruch trwa średnio (60 + 220) / 2 / tempo ms.
 */
final class RunnerScenarios {
	static final int SIZE = 41;
	static final double SPEED = 20;
	static final double TIMEOUT_FACTOR = 6;
	static final double MIN_TIMEOUT_S = 5;

	record Variant(String id, String label) {
	}

	record MapDef(String id, String label, String about) {
	}

	record Scenario(String id, MapDef map, Variant variant) {
		String label() {
			return map.label + " · " + variant.label;
		}
	}

	static final List<MapDef> MAPS = List.of(
			new MapDef("petle", "same pętle", "Słupki co drugie pole: wszędzie pętle, wiele równych dróg do wyjścia w środku."),
			new MapDef("pusta", "pusta plansza", "Tylko ramka ze ścian i wyjście przy rogu."),
			new MapDef("tunel", "długi tunel", "Jeden wąż bez rozgałęzień: jedyna droga od początku tunelu do wyjścia na jego końcu."),
			new MapDef("spirala", "spirala", "Jedna droga zwinięta w spiralę, wyjście w środku."),
			new MapDef("grzebien", "grzebień", "Korytarz u góry i 20 długich ślepych zębów; wyjście na dnie ostatniego zęba."),
			new MapDef("labirynt", "labirynt DFS", "Doskonały labirynt (DFS, bez pętli): długie korytarze i dużo ślepych zaułków; wyjście najdalej od środka."),
			new MapDef("pokoje", "pokoje", "16 pokoi 9×9 połączonych drzwiami szerokości jednego pola."),
			new MapDef("gardlo", "wąskie gardło", "Dwie hale połączone jednym polem; wyjście w rogu drugiej hali."),
			new MapDef("krzyz", "krzyż (symetria)", "Wyjście w środku, cztery ćwiartki to lustrzane odbicia jednego labiryntu (dwie osie symetrii); roboty ustawione symetrycznie."),
			new MapDef("wachlarz", "wachlarz dróg", "Pasy o różnej liczbie zakrętów schodzą się do wspólnego korytarza; każda grupa robotów ma inną drogę."));

	static final List<Variant> VARIANTS = List.of(
			new Variant("1", "1 robot"),
			new Variant("3-obok", "3 roboty obok siebie"),
			new Variant("3-los", "3 roboty losowo"),
			new Variant("50", "50% pól to roboty"),
			new Variant("pelna", "roboty na każdym polu"));

	static List<Scenario> all() {
		List<Scenario> out = new ArrayList<>();
		for (Variant v : VARIANTS)
			for (MapDef m : MAPS) out.add(new Scenario(m.id + "/" + v.id, m, v));
		return out;
	}

	static Scenario find(String id) {
		return all().stream().filter(s -> s.id.equals(id)).findFirst()
				.orElseThrow(() -> new IllegalArgumentException("nieznany test: " + id));
	}

	static double meanMoveMs() {
		return (60 + 220) / 2.0 / SPEED;
	}

	/** Ruchy typowego rozwiązania: 2 × wolne pola (z wyjściem) + roboty (opis klasy). */
	static int typicalMoves(RunnerMaze m) {
		int free = 0;
		for (boolean[] row : m.wall)
			for (boolean w : row) if (!w) free++;
		return 2 * free + m.starts.size();
	}

	static double typicalMs(RunnerMaze m) {
		return typicalMoves(m) * meanMoveMs();
	}

	static double timeoutS(RunnerMaze m) {
		return Math.max(MIN_TIMEOUT_S, Math.round(TIMEOUT_FACTOR * typicalMs(m) / 100) / 10.0);
	}

	// ---------- budowanie ----------

	static RunnerMaze build(Scenario s) {
		Random rnd = new Random(RunnerMaze.seedHash("zad02-test-" + s.map.id));
		boolean[][] wall = new boolean[SIZE][SIZE];
		for (boolean[] row : wall) Arrays.fill(row, true);
		Position exit = switch (s.map.id) {
			case "petle" -> petle(wall);
			case "pusta" -> pusta(wall);
			case "tunel" -> tunel(wall);
			case "spirala" -> spirala(wall);
			case "grzebien" -> grzebien(wall);
			case "labirynt" -> labirynt(wall, rnd);
			case "pokoje" -> pokoje(wall, rnd);
			case "gardlo" -> gardlo(wall);
			case "krzyz" -> krzyz(wall, rnd);
			case "wachlarz" -> wachlarz(wall);
			default -> throw new IllegalArgumentException("nieznana mapa: " + s.map.id);
		};
		Random robotsRnd = new Random(RunnerMaze.seedHash("zad02-test-" + s.id));
		List<Position> starts = starts(wall, exit, s, robotsRnd);
		return new RunnerMaze(wall, exit, starts, robotsRnd);
	}

	private static void open(boolean[][] w, int r, int c) {
		w[r][c] = false;
	}

	private static Position petle(boolean[][] w) {
		for (int r = 1; r < SIZE - 1; r++)
			for (int c = 1; c < SIZE - 1; c++)
				if (r % 2 == 1 || c % 2 == 1) open(w, r, c);
		return new Position(SIZE / 2 + 1, SIZE / 2 + 1);
	}

	private static Position pusta(boolean[][] w) {
		for (int r = 1; r < SIZE - 1; r++)
			for (int c = 1; c < SIZE - 1; c++) open(w, r, c);
		return new Position(2, SIZE - 3);
	}

	/** Wąż: korytarze w nieparzystych wierszach, połączone na zmianę z prawej i z lewej. */
	private static Position tunel(boolean[][] w) {
		int last = SIZE - 2;
		for (int r = 1; r <= last; r += 2) {
			for (int c = 1; c <= last; c++) open(w, r, c);
			if (r + 2 <= last) open(w, r + 1, ((r - 1) / 2) % 2 == 0 ? last : 1);
		}
		int lastRow = last; // (SIZE - 3) / 2 korytarzy: ostatni idzie w lewo, gdy ich liczba jest parzysta
		boolean endsLeft = ((last - 1) / 2) % 2 == 1;
		return new Position(lastRow, endsLeft ? 1 : last);
	}

	/** Spirala po siatce nieparzystych pól: idziemy prosto, a gdy się nie da, skręcamy w prawo. */
	private static Position spirala(boolean[][] w) {
		int[][] dirs = {{0, 1}, {1, 0}, {0, -1}, {-1, 0}};
		int r = 1, c = 1, d = 0;
		open(w, r, c);
		while (true) {
			boolean moved = false;
			for (int turn = 0; turn < 2 && !moved; turn++) {
				int nd = (d + turn) % 4;
				int nr = r + 2 * dirs[nd][0], nc = c + 2 * dirs[nd][1];
				if (nr >= 1 && nr <= SIZE - 2 && nc >= 1 && nc <= SIZE - 2 && w[nr][nc]) {
					open(w, r + dirs[nd][0], c + dirs[nd][1]);
					open(w, nr, nc);
					r = nr;
					c = nc;
					d = nd;
					moved = true;
				}
			}
			if (!moved) return new Position(r, c);
		}
	}

	private static Position grzebien(boolean[][] w) {
		for (int c = 1; c <= SIZE - 2; c++) open(w, 1, c);
		for (int c = 1; c <= SIZE - 2; c += 2)
			for (int r = 1; r <= SIZE - 2; r++) open(w, r, c);
		return new Position(SIZE - 2, SIZE - 2);
	}

	/** Doskonały labirynt DFS na polach o nieparzystych współrzędnych w prostokącie [r0..r1]×[c0..c1]. */
	private static void dfs(boolean[][] w, int r0, int c0, int r1, int c1, Random rnd) {
		int[][] steps = {{-2, 0}, {2, 0}, {0, -2}, {0, 2}};
		Deque<int[]> stack = new ArrayDeque<>();
		open(w, r0, c0);
		stack.push(new int[]{r0, c0});
		while (!stack.isEmpty()) {
			int[] cur = stack.peek();
			List<int[]> next = new ArrayList<>(4);
			for (int[] d : steps) {
				int r = cur[0] + d[0], c = cur[1] + d[1];
				if (r >= r0 && r <= r1 && c >= c0 && c <= c1 && w[r][c]) next.add(new int[]{r, c});
			}
			if (next.isEmpty()) {
				stack.pop();
				continue;
			}
			int[] n = next.get(rnd.nextInt(next.size()));
			open(w, (cur[0] + n[0]) / 2, (cur[1] + n[1]) / 2);
			open(w, n[0], n[1]);
			stack.push(n);
		}
	}

	private static Position labirynt(boolean[][] w, Random rnd) {
		dfs(w, 1, 1, SIZE - 2, SIZE - 2, rnd);
		int mid = SIZE / 2 % 2 == 1 ? SIZE / 2 : SIZE / 2 + 1;
		Map<Position, Integer> dist = distances(w, new Position(mid, mid));
		return dist.entrySet().stream().max(Map.Entry.<Position, Integer>comparingByValue()
				.thenComparing(e -> e.getKey().row() * SIZE + e.getKey().col())).orElseThrow().getKey();
	}

	/** 4×4 pokoje 9×9 (ściany w wierszach i kolumnach 0, 10, 20, 30, 40), drzwi: drzewo rozpinające + kilka. */
	private static Position pokoje(boolean[][] w, Random rnd) {
		int n = 4, room = 9;
		for (int i = 0; i < n; i++)
			for (int j = 0; j < n; j++)
				for (int r = 0; r < room; r++)
					for (int c = 0; c < room; c++) open(w, 1 + i * (room + 1) + r, 1 + j * (room + 1) + c);
		// drzwi między pokojami: losowe drzewo (DFS po pokojach) i 3 dodatkowe
		List<int[]> doors = new ArrayList<>();
		for (int i = 0; i < n; i++)
			for (int j = 0; j < n; j++) {
				if (i + 1 < n) doors.add(new int[]{i, j, i + 1, j});
				if (j + 1 < n) doors.add(new int[]{i, j, i, j + 1});
			}
		Collections.shuffle(doors, rnd);
		int[] parent = new int[n * n];
		for (int k = 0; k < parent.length; k++) parent[k] = k;
		int extra = 3;
		for (int[] d : doors) {
			int a = find(parent, d[0] * n + d[1]), b = find(parent, d[2] * n + d[3]);
			if (a == b && extra-- <= 0) continue;
			parent[a] = b;
			int off = 1 + rnd.nextInt(room);
			if (d[0] != d[2]) open(w, (d[0] + 1) * (room + 1), 1 + d[1] * (room + 1) + off - 1);
			else open(w, 1 + d[0] * (room + 1) + off - 1, (d[1] + 1) * (room + 1));
		}
		return new Position(SIZE - 2, SIZE - 2);
	}

	private static int find(int[] p, int x) {
		while (p[x] != x) x = p[x] = p[p[x]];
		return x;
	}

	private static Position gardlo(boolean[][] w) {
		pusta(w);
		int mid = SIZE / 2;
		for (int r = 1; r < SIZE - 1; r++) w[r][mid] = true;
		open(w, mid, mid);
		return new Position(SIZE - 2, SIZE - 2);
	}

	/** Ćwiartka (lewa górna) to labirynt DFS, pozostałe są jej lustrzanymi odbiciami; osie to ściany. */
	private static Position krzyz(boolean[][] w, Random rnd) {
		int mid = SIZE / 2; // 20
		dfs(w, 1, 1, mid - 1, mid - 1, rnd);
		for (int r = 1; r < mid; r++)
			for (int c = 1; c < mid; c++) {
				boolean v = w[r][c];
				w[r][SIZE - 1 - c] = v;
				w[SIZE - 1 - r][c] = v;
				w[SIZE - 1 - r][SIZE - 1 - c] = v;
			}
		// wyjście w środku i cztery pola wokół niego (po jednym na każdej osi)
		open(w, mid, mid);
		open(w, mid - 1, mid);
		open(w, mid + 1, mid);
		open(w, mid, mid - 1);
		open(w, mid, mid + 1);
		return new Position(mid, mid);
	}

	/**
	 * Wspólny korytarz w kolumnie 1 z wyjściem na dole; z niego odchodzą pasy, a każdy pas to wąż
	 * z inną liczbą zakrętów (od 1 do 4 korytarzy), więc grupy robotów mają różne drogi.
	 */
	private static Position wachlarz(boolean[][] w) {
		int[] bands = {1, 3, 2, 4, 1, 3, 2, 1, 2, 1};
		int last = SIZE - 2;
		for (int r = 1; r <= last; r++) open(w, r, 1);
		int top = 1;
		for (int k : bands) {
			for (int j = 0; j < k; j++) {
				int r = top + 2 * j;
				for (int c = j == 0 ? 1 : 3; c <= last; c++) open(w, r, c);
				if (j + 1 < k) open(w, r + 1, j % 2 == 0 ? last : 3);
			}
			top += 2 * k;
		}
		return new Position(last, 1);
	}

	// ---------- roboty ----------

	private static List<Position> freeCells(boolean[][] w, Position exit) {
		List<Position> out = new ArrayList<>();
		for (int r = 0; r < SIZE; r++)
			for (int c = 0; c < SIZE; c++)
				if (!w[r][c] && !(r == exit.row() && c == exit.col())) out.add(new Position(r, c));
		return out;
	}

	private static List<Position> starts(boolean[][] w, Position exit, Scenario s, Random rnd) {
		List<Position> free = freeCells(w, exit);
		boolean symmetric = s.map.id.equals("krzyz");
		return switch (s.variant.id) {
			case "1" -> pick(free, 1, rnd, false);
			case "3-obok" -> threeInARow(w, exit);
			case "3-los" -> pick(free, 3, rnd, false);
			case "50" -> pick(free, free.size() / 2, rnd, symmetric);
			case "pelna" -> free;
			default -> throw new IllegalArgumentException("nieznany wariant: " + s.variant.id);
		};
	}

	/** n losowych pól; symmetric: losujemy w lewej górnej ćwiartce i odbijamy na pozostałe trzy. */
	private static List<Position> pick(List<Position> free, int n, Random rnd, boolean symmetric) {
		List<Position> pool = new ArrayList<>(free);
		if (!symmetric) {
			Collections.shuffle(pool, rnd);
			return new ArrayList<>(pool.subList(0, Math.min(n, pool.size())));
		}
		int mid = SIZE / 2;
		List<Position> quarter = new ArrayList<>(pool.stream().filter(p -> p.row() < mid && p.col() < mid).toList());
		Collections.shuffle(quarter, rnd);
		Set<Position> set = new HashSet<>(free);
		List<Position> out = new ArrayList<>();
		for (Position p : quarter.subList(0, Math.min(n / 4, quarter.size()))) {
			for (Position m : List.of(p, new Position(p.row(), SIZE - 1 - p.col()),
					new Position(SIZE - 1 - p.row(), p.col()), new Position(SIZE - 1 - p.row(), SIZE - 1 - p.col())))
				if (set.contains(m)) out.add(m);
		}
		return out;
	}

	/**
	 * Trzy roboty na sąsiednich polach, ustawione tak, żeby ruszyć mógł się jak najmniejszy z nich
	 * (w ślepym zaułku tylko pierwszy); przy remisie jak najdalej od wyjścia.
	 */
	private static List<Position> threeInARow(boolean[][] w, Position exit) {
		Map<Position, Integer> dist = distances(w, exit);
		int[][] dirs = {{-1, 0}, {1, 0}, {0, -1}, {0, 1}};
		List<Position> best = null;
		int bestMovable = Integer.MAX_VALUE, bestDist = -1;
		for (Position a : freeCells(w, exit))
			for (int[] d1 : dirs) {
				Position b = new Position(a.row() + d1[0], a.col() + d1[1]);
				if (w[b.row()][b.col()] || b.equals(exit)) continue;
				for (int[] d2 : dirs) {
					Position c = new Position(b.row() + d2[0], b.col() + d2[1]);
					if (w[c.row()][c.col()] || c.equals(exit) || c.equals(a)) continue;
					List<Position> trio = List.of(a, b, c);
					int movable = 0;
					for (Position p : trio)
						for (int[] d : dirs) {
							Position n = new Position(p.row() + d[0], p.col() + d[1]);
							if (!w[n.row()][n.col()] && !trio.contains(n)) {
								movable++;
								break;
							}
						}
					int far = trio.stream().mapToInt(p -> dist.getOrDefault(p, 0)).min().orElse(0);
					if (movable < bestMovable || (movable == bestMovable && far > bestDist)) {
						best = trio;
						bestMovable = movable;
						bestDist = far;
					}
				}
			}
		return new ArrayList<>(best);
	}

	static Map<Position, Integer> distances(boolean[][] w, Position from) {
		Map<Position, Integer> dist = new HashMap<>();
		Deque<Position> q = new ArrayDeque<>();
		dist.put(from, 0);
		q.add(from);
		int[][] dirs = {{-1, 0}, {1, 0}, {0, -1}, {0, 1}};
		while (!q.isEmpty()) {
			Position p = q.poll();
			for (int[] d : dirs) {
				Position n = new Position(p.row() + d[0], p.col() + d[1]);
				if (n.row() < 0 || n.col() < 0 || n.row() >= w.length || n.col() >= w[0].length) continue;
				if (w[n.row()][n.col()] || dist.containsKey(n)) continue;
				dist.put(n, dist.get(p) + 1);
				q.add(n);
			}
		}
		return dist;
	}

	/** Lista testów dla strony (JSON). */
	static List<Map<String, Object>> describe() {
		List<Map<String, Object>> out = new ArrayList<>();
		for (Scenario s : all()) {
			Map<String, Object> m = new LinkedHashMap<>();
			m.put("id", s.id);
			m.put("label", s.label());
			m.put("map", s.map.label);
			m.put("about", s.map.about);
			m.put("variant", s.variant.label);
			RunnerMaze maze = build(s);
			m.put("robots", maze.starts.size());
			m.put("typicalMoves", typicalMoves(maze));
			m.put("typicalMs", Math.round(typicalMs(maze)));
			m.put("timeout", timeoutS(maze));
			m.put("speed", SPEED);
			out.add(m);
		}
		return out;
	}
}
