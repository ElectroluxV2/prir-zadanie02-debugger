Rozwiązanie: `RobotEscapeCoordinator.java` (klasa publiczna implementująca `Robots`, bez pakietu,
konstruktor bezparametrowy, bez pól statycznych; inne klasy w tym samym pliku bez `public`).
Do prowadzącego wysyłamy tylko ten plik. Sprawdzenie przed wysłaniem: `../zad02.sh check`.

Plik w repo to rozwiązanie startowe: wątek na robota, czekanie na `moveDone`
bez `Thread.sleep`, ruch w tym samym kierunku, po FAILURE następny kierunek z enuma.
Nie wychodzi z labiryntu i łamie zasady, więc jest tylko punktem wyjścia.

Podgląd przebiegu na żywo: `../zad02.sh dev` i http://localhost:8025/.
