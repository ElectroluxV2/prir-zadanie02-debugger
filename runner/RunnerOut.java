import java.io.ByteArrayOutputStream;
import java.io.FileDescriptor;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
import java.util.Collection;
import java.util.Map;

/**
 * Zdarzenia runnera: jedna linia JSON na zdarzenie (NDJSON) na prawdziwe stdout procesu.
 * Czytają je dev.mjs (przekazuje do przeglądarki) albo człowiek w terminalu (./zad02.sh run).
 * <p>
 * Każde zdarzenie ma "type" i "t" (ms od startu runnera, nadawany tutaj pod blokadą,
 * więc kolejność linii zgadza się z kolejnością czasów). Wypisy rozwiązania
 * (System.out / System.err) też stają się zdarzeniami ("log"), żeby nie psuły strumienia.
 */
final class RunnerOut {
	private static PrintStream out =
			new PrintStream(new FileOutputStream(FileDescriptor.out), false, StandardCharsets.UTF_8);
	/** true: zdarzenia idą gniazdem do dev.mjs (przebieg z IDE), zerwane połączenie kończy proces. */
	private static boolean linked;
	private static final long T0 = System.nanoTime();
	private static int errors;
	private static int warnings;

	private RunnerOut() {
	}

	/** Czas od startu runnera w ms (z dokładnością do 0,01 ms). */
	static double now() {
		return Math.round((System.nanoTime() - T0) / 1e4) / 100.0;
	}

	/** emit("request", "robot", 417, "dir", Direction.UP): typ i pary klucz, wartość. */
	static synchronized void emit(String type, Object... kv) {
		StringBuilder sb = new StringBuilder(160).append("{\"type\":");
		str(sb, type);
		sb.append(",\"t\":").append(now());
		for (int i = 0; i + 1 < kv.length; i += 2) {
			sb.append(',');
			str(sb, (String) kv[i]);
			sb.append(':');
			val(sb, kv[i + 1]);
		}
		write(sb.append("}\n"));
	}

	private static void write(CharSequence line) {
		out.append(line);
		out.flush();
		if (linked && out.checkError()) {
			System.err.flush();
			new PrintStream(new FileOutputStream(FileDescriptor.err), true, StandardCharsets.UTF_8)
					.println("Runner: www zamknął połączenie (przerwany z przeglądarki albo dev.mjs nie działa), koniec.");
			Runtime.getRuntime().halt(1);
		}
	}

	/** Przełącza zdarzenia na gniazdo do dev.mjs (wywołać przed pierwszym emit). */
	static synchronized void link(OutputStream s) {
		out = new PrintStream(s, false, StandardCharsets.UTF_8);
		linked = true;
	}

	/** Puls co 250 ms: dev.mjs po jego braku pokazuje „wstrzymany” (debugger zatrzymał JVM). */
	static synchronized void heartbeat() {
		write("{\"type\":\"hb\"}\n");
	}

	/** Naruszenie zasad zadania: czerwone zdarzenie na osi czasu, symulacja trwa dalej. */
	static void error(Integer robot, String msg) {
		synchronized (RunnerOut.class) {
			errors++;
		}
		emit("error", "robot", robot, "msg", msg);
	}

	/** Podejrzane, ale niekoniecznie błędne zachowanie (np. aktywne czekanie). */
	static void warn(Integer robot, String msg) {
		synchronized (RunnerOut.class) {
			warnings++;
		}
		emit("warn", "robot", robot, "msg", msg);
	}

	static synchronized int errors() {
		return errors;
	}

	static synchronized int warnings() {
		return warnings;
	}

	/** Przekierowuje System.out/err rozwiązania na zdarzenia "log". */
	static void captureStdStreams() {
		System.setOut(new PrintStream(new LineSink("stdout"), true, StandardCharsets.UTF_8));
		System.setErr(new PrintStream(new LineSink("stderr"), true, StandardCharsets.UTF_8));
	}

	static String trace(Throwable e) {
		StringBuilder sb = new StringBuilder(e.toString());
		StackTraceElement[] st = e.getStackTrace();
		for (int i = 0; i < Math.min(8, st.length); i++) sb.append("\n    at ").append(st[i]);
		if (e.getCause() != null) sb.append("\nCaused by: ").append(e.getCause());
		return sb.toString();
	}

	private static void val(StringBuilder sb, Object v) {
		switch (v) {
			case null -> sb.append("null");
			case Boolean b -> sb.append(b);
			case Double d when d.isNaN() || d.isInfinite() -> sb.append("null");
			case Number n -> sb.append(n);
			case Position p -> sb.append('[').append(p.row()).append(',').append(p.col()).append(']');
			case Enum<?> e -> str(sb, e.name());
			case CharSequence s -> str(sb, s);
			case Map<?, ?> m -> {
				sb.append('{');
				boolean first = true;
				for (Map.Entry<?, ?> e : m.entrySet()) {
					if (!first) sb.append(',');
					first = false;
					str(sb, String.valueOf(e.getKey()));
					sb.append(':');
					val(sb, e.getValue());
				}
				sb.append('}');
			}
			case Collection<?> c -> {
				sb.append('[');
				boolean first = true;
				for (Object o : c) {
					if (!first) sb.append(',');
					first = false;
					val(sb, o);
				}
				sb.append(']');
			}
			case int[] a -> {
				sb.append('[');
				for (int i = 0; i < a.length; i++) sb.append(i > 0 ? "," : "").append(a[i]);
				sb.append(']');
			}
			default -> str(sb, v.toString());
		}
	}

	private static void str(StringBuilder sb, CharSequence s) {
		sb.append('"');
		for (int i = 0; i < s.length(); i++) {
			char c = s.charAt(i);
			switch (c) {
				case '"' -> sb.append("\\\"");
				case '\\' -> sb.append("\\\\");
				case '\n' -> sb.append("\\n");
				case '\r' -> sb.append("\\r");
				case '\t' -> sb.append("\\t");
				default -> {
					if (c < 0x20) sb.append(String.format("\\u%04x", (int) c));
					else sb.append(c);
				}
			}
		}
		sb.append('"');
	}

	/** Zbiera bajty do końca linii i wysyła linię jako zdarzenie "log". */
	private static final class LineSink extends OutputStream {
		private final String stream;
		private final ByteArrayOutputStream buf = new ByteArrayOutputStream();

		LineSink(String stream) {
			this.stream = stream;
		}

		@Override
		public synchronized void write(int b) {
			if (b == '\n') flushLine();
			else buf.write(b);
		}

		@Override
		public synchronized void write(byte[] b, int off, int len) {
			for (int i = off; i < off + len; i++) write(b[i]);
		}

		@Override
		public synchronized void flush() {
			if (buf.size() > 0) flushLine();
		}

		private void flushLine() {
			String line = buf.toString(StandardCharsets.UTF_8);
			buf.reset();
			emit("log", "stream", stream, "thread", Thread.currentThread().getName(), "text", line);
		}
	}
}
