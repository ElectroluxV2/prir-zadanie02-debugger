/**
 * Interfejs obsługi pojedynczego robota. 
 * Pozwala na sterowanie robotem poprzez przekazanie mu kierunku ruchu.
 * Umożliwia przekazanie obiektu, który implementuje interfejs RobotControllerListener.
 */
public interface RobotController {
	/**
	 * Unikalny identyfikator robota, którym steruje kontroler.
	 * @return identyfikator robota
	 */
	int getRobotID();
	
	/**
	 * Ustawia referencję do obiektu, który otrzymywać będzie informację o 
	 * zakończeniu ruchu.
	 *  
	 * @param listener obiekt implementujący interfejs RobotControllerListener
	 */
	void setListener( RobotControllerListener listener );
	
	/**
	 * Przekazuje robotowi kierunek ruchu. Robot rozpoczyna asynchroniczne wykonanie ruchu
	 * w zadanym kierunku. Metoda moveRobot() kończy działanie niemaln natychmiast.
	 * 
	 * @param direction kierunek ruchu robota
	 */
	void moveRobot( Direction direction );
}
