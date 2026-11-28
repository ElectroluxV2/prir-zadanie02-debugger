# Zadanie 02: roboty w labiryncie — debugger (Java 25)

https://github.com/user-attachments/assets/48aba707-1990-4efe-a5dd-d7fd0f8628f6

![Zapowiedź: mapa na żywo, statystyki przebiegu, debugger w IntelliJ obok strony](demo/teaser.gif)

Podgląd na żywo rozwiązania Zadania 02 z Programowania Rozproszonego i Równoległego: symulator w czystej Javie (`runner/`) uruchamia `RobotEscapeCoordinator` tak jak test prowadzącego i sprawdza zasady zadania, a strona (`web/`, canvas, bez bibliotek) pokazuje przebieg: mapę z tym, co odkryły roboty, oś czasu ruchów, listę wywołań interfejsu, błędy i podsumowanie. Przebieg uruchomiony z IntelliJ (także pod debuggerem) też trafia na stronę.

W `solution/` jest tylko rozwiązanie startowe (punkt wyjścia, nie rozwiązanie zadania). Treść zadania: [`tresc/index.html`](tresc/index.html). Film z prezentacją nagrywają skrypty z [`demo/`](demo/README.md) (Playwright + ffmpeg, opis tam). Otwórz w IntelliJ IDEA folder tego repo.

## 1. Co zainstalować

JDK 25 i Node (serwer `www` nie ma zależności z npm):
```bash
brew install openjdk@25 node
```

Dowiązanie, po którym JDK 25 widzą `/usr/libexec/java_home`, `java` w terminalu i IntelliJ:
```bash
ln -sfn /opt/homebrew/opt/openjdk@25/libexec/openjdk.jdk ~/Library/Java/JavaVirtualMachines/openjdk-25.jdk
```

IntelliJ IDEA (przez Toolbox, który daje też polecenie `idea`, używane przez linki „otwórz w IDEA” na stronie):
```bash
brew install --cask jetbrains-toolbox
```

Konfiguracja `www` potrzebuje wtyczki Node.js (jest w IntelliJ IDEA Ultimate). Jeśli IntelliJ zgłosi brak SDK o nazwie `25`, wybierz zainstalowane JDK 25 w **Project Structure → SDK**.

## 2. Konfiguracje uruchomieniowe

Są w [`.idea/runConfigurations/`](.idea/runConfigurations), więc IntelliJ pokazuje je od razu po otwarciu projektu. Pod każdą jest to samo polecenie dla terminala (zielona strzałka przy bloku w IntelliJ).

**`www`** (Node.js, `dev.mjs`): uruchom raz i zostaw w tle na cały czas pracy. Otwórz <http://localhost:8025/>. Serwer kompiluje `src/`, `runner/` i `solution/` przy starcie i po każdym zapisie pliku `.java`; samo otwarcie strony nie uruchamia przebiegu — startuje on po kliknięciu przycisku Uruchom albo zmianie parametrów. Po rozpoczęciu przebiegu udana kompilacja ponownie go uruchamia. Pokazuje też przebiegi uruchomione z IntelliJ (konfiguracja `Runner`). Kliknięcie `Plik.java:42` w stosie wywołań albo w błędzie kompilacji otwiera tę linię w IntelliJ.
```bash
./zad02.sh dev
```

**`Runner`** (Java, `Runner --www`): jeden przebieg rozwiązania uruchomiony przez IntelliJ, przez **Run** albo **Debug**. Bierze parametry (seed, H, W, R) z ostatnio otwartej karty `www` i pokazuje przebieg w tej karcie. Pod **Debug** działają breakpointy w `solution/`. Gdy debugger zatrzyma JVM, chip przebiegu na stronie pokazuje „wstrzymany” i czeka, choćby kilka minut. Pod debuggerem runner nie ma limitu czasu i nie sprawdza limitu 100 ms. Bez działającego `www` wypisuje zdarzenia w konsoli.
```bash
./zad02.sh run --www
```

**`Runner (konsola)`** (Java): jeden przebieg z seedem `demo`, zdarzenia w konsoli IntelliJ jako NDJSON (jedna linia JSON na zdarzenie). Do szybkiego sprawdzenia bez przeglądarki; też działa pod **Debug**.
```bash
./zad02.sh run --seed demo --timeout 20
```

Przed wysłaniem rozwiązania sprawdź je tak, jak zrobi to test prowadzącego (sam `javac` 25 na `src/` i pliku z rozwiązaniem, bez pakietów, jedna klasa publiczna, bez `Thread.sleep`):
```bash
./zad02.sh check
```
