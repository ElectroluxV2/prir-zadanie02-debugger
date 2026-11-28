Zapisane przebiegi runnera (`*.ndjson`), zapisywane ze strony `./zad02.sh dev`
przyciskiem **Zapisz** (albo ⌘S / Ctrl+S) przez File System Access API.

Za pierwszym razem przeglądarka pyta o folder: wybierz ten (`przebiegi`).
Strona pamięta wybór (IndexedDB), więc kolejne zapisy trafiają tu bez pytania.
**Przebiegi** (albo O) pokazuje listę plików z tego folderu i odtwarza wybrany przebieg na stronie.

Format: jedna linia JSON na zdarzenie. Pierwsza linia to `{"type":"meta",...}` (seed, parametry,
wynik, czas zapisu, adres strony), dalej zdarzenia runnera jak w `runner/RunnerOut.java`.
Pliki nie trafiają do gita (`.gitignore` obok). Żeby pokazać komuś przebieg, wyślij mu plik:
otworzy go przyciskiem **Przebiegi → Otwórz plik…**.
