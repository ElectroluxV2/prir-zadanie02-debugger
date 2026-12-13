Rozwiązanie: `RobotEscapeCoordinator.java` (klasa publiczna implementująca `Robots`, bez pakietu,
konstruktor bezparametrowy, bez pól statycznych; inne klasy w tym samym pliku bez `public`).
Do prowadzącego wysyłamy tylko ten plik. Sprawdzenie przed wysłaniem: `../zad02.sh check`.

Plik w repo to rozwiązanie autora (v2, wysłane w terminie I; © Mateusz Budzisz, wszelkie prawa
zastrzeżone): wspólna mapa, rezerwacja pola przed ruchem, BFS do wyjścia (roboty czekają w kolejce)
albo do najbliższego nieznanego pola (gęsiego, gdy inne roboty zasłaniają drogę), usypianie na
`Condition` danego pola. Rozwiązanie startowe (punkt wyjścia) jest w historii:
`git show 1512b3e:solution/RobotEscapeCoordinator.java`.

Podgląd przebiegu na żywo: `../zad02.sh dev` i http://localhost:8025/.
