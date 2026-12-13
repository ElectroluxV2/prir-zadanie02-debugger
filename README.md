# Zadanie 02: roboty w labiryncie — debugger (Java 25)

https://github.com/user-attachments/assets/48aba707-1990-4efe-a5dd-d7fd0f8628f6

![Zapowiedź: mapa na żywo, statystyki przebiegu, debugger w IntelliJ obok strony](demo/teaser.gif)

Podgląd na żywo rozwiązania Zadania 02 z Programowania Rozproszonego i Równoległego: symulator w czystej Javie (`runner/`) uruchamia `RobotEscapeCoordinator` tak jak test prowadzącego i sprawdza zasady zadania, a strona (`web/`, canvas, bez bibliotek) pokazuje przebieg: mapę z tym, co odkryły roboty, oś czasu ruchów, listę wywołań interfejsu, błędy i podsumowanie. Przebieg uruchomiony z IntelliJ (także pod debuggerem) też trafia na stronę.

W `solution/` jest rozwiązanie autora (v2, wysłane w terminie I, © Mateusz Budzisz, wszelkie prawa zastrzeżone); rozwiązanie startowe, od którego można zacząć własne, jest w historii repo (`git show 1512b3e:solution/RobotEscapeCoordinator.java`). Treść zadania: [`tresc/index.html`](tresc/index.html). Film z prezentacją nagrywają skrypty z [`demo/`](demo/README.md) (Playwright + ffmpeg, opis tam). Otwórz w IntelliJ IDEA folder tego repo.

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

## 3. Seria testów „A teraz mnie wypierdol”

Czaszka obok przycisku Uruchom (prawy górny róg strony `www`) uruchamia po kolei spreparowane testy z [`runner/RunnerScenarios.java`](runner/RunnerScenarios.java). Plansze 41×41:

| mapa | opis |
|---|---|
| same pętle | słupki co drugie pole: wszędzie pętle, wyjście w środku |
| pusta plansza | tylko ramka ze ścian i wyjście przy rogu |
| długi tunel | wąż bez rozgałęzień, jedyna droga do wyjścia na jego końcu |
| spirala | jedna droga zwinięta w spiralę, wyjście w środku |
| grzebień | korytarz u góry i 20 długich ślepych zębów, wyjście na dnie ostatniego |
| labirynt DFS | doskonały labirynt (bez pętli), wyjście najdalej od środka |
| pokoje | 16 pokoi 9×9 połączonych drzwiami szerokości jednego pola |
| wąskie gardło | dwie hale połączone jednym polem |
| krzyż | wyjście w środku, cztery lustrzane ćwiartki (dwie osie symetrii), roboty ustawione symetrycznie |
| wachlarz dróg | pasy o różnej liczbie zakrętów schodzą się do wspólnego korytarza |

Każda mapa w pięciu wariantach: 1 robot, 3 roboty obok siebie (tak, żeby ruszyć mógł się jak najmniejszy z nich, np. w ślepym zaułku tylko pierwszy), 3 roboty losowo, 50% wolnych pól to roboty i roboty na każdym polu poza wyjściem. Najpierw idą wszystkie mapy z jednym robotem, potem kolejne warianty.

Test jest zaliczony, gdy wszystkie roboty wyjdą, `moveRobotsToExit` się zakończy i nie będzie żadnego błędu. Limit czasu to 6 × czas typowego rozwiązania, najmniej 5 s. Prowadzący w odpowiedzi na pytanie o limit napisał, że będzie on kilkukrotnie dłuższy niż czas typowego rozwiązania i ma wyłapać programy, które nie działają. Typowe rozwiązanie robi (2 × wolne pola + roboty) ruchów: robot, który nie zna mapy, w najgorszym razie obchodzi ją całą tam i z powrotem, roboty robią to równolegle, a wyjście przyjmuje jednego robota na ruch. Ruch trwa 3–11 ms (tempo 20, średnio 7 ms). Cała seria trwa najwyżej ok. 83 min (suma limitów), zwykle ok. 30 min.

Runner mierzy też czas procesora wątków rozwiązania (`runner/RunnerCpu.java`). Wątek, który czeka na wynik ruchu albo na wolne pole, ma spać. Ponad 80% rdzenia przez 2 s dla jednego wątku albo ponad 2 rdzenie dla wszystkich razem to błąd „aktywne czekanie”.

Seria staje na pierwszym niezaliczonym teście. Wtedy leci film (`web/meme.mp4`), a po nim pojawia się okno z wynikiem i listą testów. Ponowne kliknięcie czaszki w trakcie serii ją przerywa. Chip „testy” obok czaszki otwiera listę testów z ostatnimi wynikami, a ▶ w wierszu uruchamia tylko ten jeden test (też z filmem, gdy padnie). Po niezaliczonym teście można go powtórzyć albo puścić serię dalej od niego. Test ma też własny adres, np. <http://localhost:8025/?seed=test-tunel-3-obok&scenario=tunel%2F3-obok>, i wtedy zielony trójkąt uruchamia go jak zwykły przebieg. Ta sama seria w terminalu:
```bash
./zad02.sh suite
```

Jeden test w terminalu:
```bash
./zad02.sh run --scenario tunel/3-obok
```
