/**
 * Interfejs RobotControllerListener definiuje metodę moveDone, 
 * która jest wywoływana po zakończeniu ruchu robota w labiryncie.
 * Implementacja tego interfejsu jest niezbędna do otrzymywania informacji o wyniku zleconego ruchu robota, 
 * w tym jego nowej pozycji oraz rezultatu ruchu (sukces, niepowodzenie lub znalezienie wyjścia).
 */
public interface RobotControllerListener {
	/**
	 * Metoda moveDone jest wywoływana po zakończeniu ruchu robota.
	 * Możliwa jest sytuacja, że robot nie wykona ruchu (ściana),
	 * w takim przypadku newPosition będzie równa pozycji sprzed ruchu, a moveResult będzie równe FAILURE.
	 * W przypadku, gdy robot znajdzie wyjście z labiryntu, moveResult będzie równe EXIT_FOUND, 
	 * a newPosition będzie równa null.
	 * 
	 * @param newPosition pozycja robota po zakończeniu ruchu 
	 * @param moveResult klasyfikacja ruchu robota 
	 */
	void moveDone( Position newPosition, MoveResult moveResult );
}
