/**
 * Typ wyliczeniowy MoveResult reprezentuje możliwe wyniki ruchu robota w labiryncie.
 */
public enum MoveResult {
	/**
	 * Ruch zakończył się sukcesem, robot przesunął się do nowej pozycji.
	 */
	SUCCESS,
	/**
	 * Ruch zakończył się niepowodzeniem, robot nie mógł się przesunąć (np. natrafiono na ścianę).
	 */
	FAILURE, 
	/**
	 * Koniec misji robota - robot znalazł wyjście z labiryntu. Robot znika z planszy.
	 * Jego pozycja od tej chwili jest nieokreślona (null), a wątek kontrolujący robota 
	 * powinien zakończyć działanie.
	 */
	EXIT_FOUND;
}
