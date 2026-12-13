#!/bin/bash
# Zadanie 02 (Java 25): budowanie i uruchamianie na Macu, bez kontenera.
#
#   ./zad02.sh dev          serwer z podglądem w przeglądarce: http://localhost:8025/
#                           (pilnuje plików .java, kompiluje i uruchamia przebieg od nowa)
#   ./zad02.sh build        kompiluje src/ + solution/ + runner/ do out/classes
#   ./zad02.sh run [arg...] jeden przebieg w terminalu, zdarzenia jako NDJSON
#                           (argumenty: --seed S --rows R --cols C --robots N --speed X --timeout S;
#                           --www: wyślij do działającego dev, do ostatnio otwartej karty)
#   ./zad02.sh check        sprawdza rozwiązanie jak na teście prowadzącego:
#                           czysty javac 25, tylko src/ + solution/RobotEscapeCoordinator.java,
#                           bez pakietów, bez pól statycznych, jedna klasa publiczna
#   ./zad02.sh suite [filtr] seria testów „A teraz mnie wypierdol” w terminalu (runner/RunnerScenarios.java),
#                           po kolei, do pierwszego niezaliczonego; filtr to wyrażenie na id, np. tunel albo /1$
#   ./zad02.sh doc          generuje Javadoc kodu prowadzącego do out/doc i go otwiera
#   ./zad02.sh clean        usuwa out/
#
# JDK: /usr/libexec/java_home -v 25 (np. brew install openjdk@25); można nadpisać przez JAVA_HOME.
set -euo pipefail
cd "$(dirname "$0")"

if [[ -z "${JAVA_HOME:-}" ]] || ! "$JAVA_HOME/bin/java" -version 2>&1 | grep -q '"25'; then
  JAVA_HOME=$(/usr/libexec/java_home -v 25 2>/dev/null) || {
    echo "Brak JDK 25: brew install openjdk@25 (opis w README, sekcja 1)" >&2; exit 1; }
fi
JAVAC="$JAVA_HOME/bin/javac"; JAVA="$JAVA_HOME/bin/java"
SOLUTION=solution/RobotEscapeCoordinator.java
JFLAGS=(--release 25 -encoding UTF-8 -Xlint:all,-serial)

build() {
  local files=(src/*.java runner/*.java)
  [[ -f $SOLUTION ]] && files+=(solution/*.java) || echo "(brak $SOLUTION: runner zbudowany bez rozwiązania)"
  rm -rf out/classes && mkdir -p out/classes
  "$JAVAC" "${JFLAGS[@]}" -d out/classes "${files[@]}"
}

check() {
  [[ -f $SOLUTION ]] || { echo "Brak $SOLUTION" >&2; exit 1; }
  local ok=1 tmp; tmp=$(mktemp -d); trap 'rm -rf "$tmp"' RETURN
  # Test prowadzącego: jego kod (bez zmian) + jeden plik z rozwiązaniem.
  "$JAVAC" --release 25 -encoding UTF-8 -Xlint:all -d "$tmp" src/*.java "$SOLUTION" || ok=0
  local S='[[:space:]]'
  if grep -nE "^$S*package$S" "$SOLUTION"; then echo "BŁĄD: pakiet (ma być bez pakietów)"; ok=0; fi
  # Pola statyczne: test tworzy wiele obiektów RobotEscapeCoordinator, nie mogą się wzajemnie widzieć.
  # Linie ze 'static' poza metodami i typami zagnieżdżonymi (static final stałe trzeba ocenić ręcznie).
  if grep -nE "(^|$S)static$S" "$SOLUTION" | grep -vE "^[0-9]+:[^=]*\(|$S(class|interface|enum|record)$S|^[0-9]+:$S*(//|\*|/\*)"; then
    echo "UWAGA: pole statyczne powyżej (dozwolone najwyżej stałe)"
  fi
  local pub; pub=$(grep -cE "^$S*public$S+((final|abstract|sealed)$S+)*(class|interface|enum|record)$S" "$SOLUTION" || true)
  if [[ $pub != 1 ]]; then echo "BŁĄD: klas publicznych: $pub (ma być tylko RobotEscapeCoordinator)"; ok=0; fi
  if ! grep -qE "public$S+(final$S+)?class$S+RobotEscapeCoordinator$S+implements$S+([A-Za-z]+$S*,$S*)*Robots([^A-Za-z]|$)" "$SOLUTION"; then
    echo "BŁĄD: brak 'public class RobotEscapeCoordinator implements Robots'"; ok=0; fi
  if grep -nE 'Thread\.sleep|TimeUnit\.[A-Z]+\.sleep' "$SOLUTION" | grep -vE "^[0-9]+:$S*(\*|//|/\*)"; then
    echo "BŁĄD: Thread.sleep jest zabronione"; ok=0; fi
  [[ $ok == 1 ]] && echo "check: OK" || { echo "check: są błędy"; exit 1; }
}

case "${1:-build}" in
  build) build ;;
  run)   shift; build; exec "$JAVA" -cp out/classes Runner "$@" ;;
  dev)   shift; command -v node >/dev/null || { echo "Brak node (brew install node)" >&2; exit 1; }
         export JAVA_HOME; exec node dev.mjs "$@" ;;
  check) check ;;
  suite) shift; build
         "$JAVA" -cp out/classes Runner --suite-list | grep -o '"id":"[^"]*"' | cut -d'"' -f4 | grep -E "${1:-.}" | {
           n=0; while read -r id; do
             n=$((n + 1)); end=$("$JAVA" -cp out/classes Runner --scenario "$id" | grep '"type":"end"')
             echo "$n. $id: ${end:-brak zdarzenia end}"
             [[ $end == *'"ok":true'* ]] || { echo "Padł test $id (szczegóły: ./zad02.sh run --scenario $id)"; exit 1; }
           done; echo "Wszystkie testy ($n) zaliczone"; } ;;
  doc)   rm -rf out/doc; "$JAVA_HOME/bin/javadoc" -quiet -encoding UTF-8 -docencoding UTF-8 -charset UTF-8 \
           -d out/doc src/*.java && echo "out/doc/index.html" && { [[ -n "${NO_OPEN:-}" ]] || open out/doc/index.html; } ;;
  clean) rm -rf out ;;
  *)     sed -n '2,18p' "$0"; exit 1 ;;
esac
