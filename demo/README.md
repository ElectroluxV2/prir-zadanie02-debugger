# demo: film z prezentacją

Skrypty, które nagrywają film o debuggerze w stylu „Wrapped”: Playwright steruje prawdziwą stroną (`../web/`), nakłada karty, podpisy i zoom, a klatki z CDP screencast składa ffmpeg (30 kl./s, 1920×1080). Wynik trafia do `out/` (w `.gitignore`); w repo jest tylko `teaser.gif`.

Potrzebne: Node, ffmpeg (`brew install ffmpeg`), Chromium dla Playwrighta:
```bash
npm install && npx playwright install chromium
```

1. **Część Wrapped** (karty, seed, mapa, oś czasu, podsumowanie, liczby z przebiegu). Potrzebny działający serwer na porcie 8035:
   ```bash
   ../zad02.sh dev --port 8035
   ```
   ```bash
   node record.mjs
   ```
2. **Scena z debuggerem**: nagrywa jednocześnie cały ekran (`screencapture`, aplikacja uruchamiająca skrypt musi mieć uprawnienie „Nagrywanie ekranu”) i stronę z `www` na porcie 8025 w połowie kadru. W trakcie nagrania w IntelliJ: breakpoint na `controller.moveRobot(dir);`, **Debug** konfiguracji `Runner`, **Resume** kilka razy, **Mute Breakpoints**, **Resume**. Okno IntelliJ musi być na wierzchu głównego ekranu.
   ```bash
   node record-ide.mjs --seconds 42
   ```
3. **Składanie**: Wrapped, potem IntelliJ (kadr 8:9) obok strony, karta końcowa; do tego `teaser.gif`. `--from`/`--to` wybierają fragment nagrania IDE, `--resume` chwilę zmiany napisu, `--crop` kadr ekranu.
   ```bash
   node compose.mjs --from 16.3 --to 42 --resume 26.8
   ```

Wersja do wgrania na GitHub (załączniki wideo do 10 MB):
```bash
ffmpeg -i out/final.mp4 -c:v libx264 -preset slow -crf 30 -tune animation -movflags +faststart -an out/zad02-debugger.mp4
```
