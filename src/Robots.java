import java.util.List;

/**
 * Interfejs reprezentujący grupę robotów, którymi steruje użytkownik. 
 * Pozwala na przekazanie listy kontrolerów robotów, ich początkowych pozycji 
 * oraz na rozpoczęcie procesu poruszania się robotów do wyjścia.
 */
public interface Robots {
	/**
	 * Przekazuje rozmiar planszy, po której poruszają się roboty.
	 * 
	 * @param rows liczba wierszy planszy
	 * @param cols liczba kolumn planszy
	 */
	void boardSize( int rows, int cols );
	
	/**
	 * Przekazuje listę kontrolerów robotów. Za pomocą kontrolerów można sterować poszczególnymi robotami.
	 * @param robotControllers lista kontrolerów robotów
	 */
	void setRobotControllers( List<RobotController> robotControllers );
	
	/**
	 * Przekazuje listę początkowych pozycji robotów. 
	 * Pozycje te odpowiadają kolejności przekazanych kontrolerów.
	 * 
	 * @param initialPositions pozycje, z których roboty zaczynają drogę do wyjścia.
	 */
	void initialPositions( List<Position> initialPositions );
	
	/**
	 * Rozpoczyna proces poruszania się robotów do wyjścia. 
	 * Metoda kończy działanie z chwilą, gdy wszystkie roboty dotarły do wyjścia, 
	 * a wątki używane do ich kontroli zostały zakończone.
	 */
	void moveRobotsToExit();
}
