'use strict';

// Names the local model marks as persons or organisations that are not
// personal data in a prompt: well-known historical and public people, big
// companies, parties and authorities ("Wann starb Goethe?", "Umsatz von
// Siemens"), fairy-tale figures and idioms, and imperatives at the start of
// a request ("Prüfe …"). Only model findings are dropped this way; the
// user's own lists, profile and known values still apply. Electron-free.

const PEOPLE = [
  // German-speaking history, culture, science
  'Johann Wolfgang von Goethe', 'Goethe', 'Friedrich Schiller', 'Gotthold Ephraim Lessing', 'Heinrich Heine',
  'Thomas Mann', 'Heinrich Mann', 'Hermann Hesse', 'Franz Kafka', 'Kafka', 'Bertolt Brecht', 'Günter Grass',
  'Heinrich Böll', 'Erich Kästner', 'Theodor Fontane', 'Rainer Maria Rilke', 'Rilke', 'Stefan Zweig',
  'Friedrich Dürrenmatt', 'Max Frisch', 'Annette von Droste-Hülshoff', 'Novalis', 'E. T. A. Hoffmann', 'Brüder Grimm',
  'Jacob Grimm', 'Wilhelm Grimm', 'Karl May', 'Johann Sebastian Bach', 'Ludwig van Beethoven', 'Beethoven',
  'Wolfgang Amadeus Mozart', 'Mozart', 'Richard Wagner', 'Johannes Brahms', 'Robert Schumann',
  'Clara Schumann', 'Franz Schubert', 'Georg Friedrich Händel', 'Joseph Haydn',
  'Albrecht Dürer', 'Dürer', 'Caspar David Friedrich', 'Immanuel Kant', 'Georg Wilhelm Friedrich Hegel',
  'Friedrich Nietzsche', 'Nietzsche', 'Karl Marx', 'Friedrich Engels', 'Arthur Schopenhauer',
  'Schopenhauer', 'Martin Heidegger', 'Hannah Arendt', 'Sigmund Freud', 'Albert Einstein', 'Einstein',
  'Max Planck', 'Werner Heisenberg', 'Wilhelm Conrad Röntgen', 'Robert Koch', 'Alexander von Humboldt',
  'Wilhelm von Humboldt', 'Carl Friedrich Gauß', 'Gottfried Wilhelm Leibniz', 'Johannes Kepler',
  'Nikolaus Kopernikus', 'Kopernikus', 'Johannes Gutenberg', 'Gutenberg', 'Martin Luther',
  'Philipp Melanchthon', 'Otto von Bismarck', 'Bismarck', 'Kaiser Wilhelm', 'Wilhelm I', 'Wilhelm II',
  'Friedrich der Große', 'Friedrich II', 'Karl der Große', 'Maria Theresia', 'Kaiserin Sisi', 'Sisi',
  'Ludwig II', 'König Ludwig', 'Barbarossa', 'Konrad Adenauer', 'Adenauer', 'Willy Brandt', 'Helmut Schmidt',
  'Helmut Kohl', 'Gerhard Schröder', 'Angela Merkel', 'Olaf Scholz', 'Friedrich Merz', 'Ludwig Erhard',
  'Walter Ulbricht', 'Erich Honecker', 'Honecker', 'Sophie Scholl', 'Hans Scholl', 'Claus von Stauffenberg',
  'Stauffenberg', 'Rosa Luxemburg', 'Karl Liebknecht', 'Anne Frank', 'Adolf Hitler', 'Hitler', 'Joseph Goebbels',
  'Heinrich Himmler', 'Marlene Dietrich', 'Romy Schneider', 'Hildegard von Bingen', 'Mutter Teresa',
  'Dietrich Bonhoeffer', 'Bonhoeffer', 'Wernher von Braun', 'Carl Benz', 'Gottlieb Daimler', 'Rudolf Diesel',
  'Ferdinand Porsche', 'Robert Bosch', 'Werner von Siemens', 'Konrad Zuse', 'Loriot', 'Heinz Erhardt',
  // world
  'William Shakespeare', 'Shakespeare', 'Mark Twain', 'Charles Dickens', 'Jane Austen', 'Leo Tolstoi', 'Tolstoi',
  'Fjodor Dostojewski', 'Dostojewski', 'Victor Hugo', 'Platon', 'Sokrates', 'Aristoteles',
  'Julius Caesar', 'Caesar', 'Kleopatra', 'Alexander der Große', 'Napoleon', 'Napoleon Bonaparte',
  'Leonardo da Vinci', 'Michelangelo', 'Rembrandt', 'Vincent van Gogh', 'van Gogh', 'Pablo Picasso', 'Picasso',
  'Claude Monet', 'Isaac Newton', 'Galileo Galilei', 'Charles Darwin', 'Marie Curie',
  'Nikola Tesla', 'Thomas Edison', 'Stephen Hawking', 'Christoph Kolumbus', 'Kolumbus', 'Abraham Lincoln',
  'George Washington', 'Winston Churchill', 'Mahatma Gandhi', 'Nelson Mandela',
  'Martin Luther King', 'John F. Kennedy', 'Barack Obama', 'Donald Trump', 'Joe Biden',
  'Wladimir Putin', 'Putin', 'Josef Stalin', 'Stalin', 'Mao Zedong', 'Queen Elizabeth', 'Elizabeth II',
  'King Charles', 'Papst Franziskus', 'Jesus Christus', 'Elvis Presley',
  'The Beatles', 'John Lennon', 'Michael Jackson', 'Taylor Swift', 'Elon Musk', 'Steve Jobs', 'Bill Gates',
  'Mark Zuckerberg', 'Jeff Bezos', 'Sherlock Holmes', 'Harry Potter',
  // British, Irish and American history, politics, royals
  'Queen Victoria', 'Henry VIII', 'Henry the Eighth', 'Elizabeth I', 'Queen Elizabeth II', 'Queen Elizabeth I',
  'Anne Boleyn', 'Oliver Cromwell', 'Cromwell', 'Guy Fawkes', 'Horatio Nelson', 'Lord Nelson', 'Duke of Wellington',
  'Florence Nightingale', 'Emmeline Pankhurst', 'Margaret Thatcher', 'Thatcher', 'Tony Blair', 'Gordon Brown',
  'David Cameron', 'Theresa May', 'Boris Johnson', 'Rishi Sunak', 'Keir Starmer', 'Liz Truss', 'Clement Attlee',
  'Neville Chamberlain', 'Churchill', 'King Charles III', 'Charles III', 'Prince Charles', 'Prince William',
  'Prince Harry', 'Princess Diana', 'Kate Middleton', 'Meghan Markle', 'Prince Philip', 'Prince Andrew',
  'Michael Collins', 'Éamon de Valera', 'Eamon de Valera', 'De Valera', 'Daniel O\'Connell', 'Charles Stewart Parnell',
  'Parnell', 'Wolfe Tone', 'Theobald Wolfe Tone', 'Patrick Pearse', 'James Connolly', 'Countess Markievicz',
  'Constance Markievicz', 'Mary Robinson', 'Mary McAleese', 'Michael D. Higgins', 'Leo Varadkar', 'Micheál Martin',
  'Saint Patrick', 'St Patrick', 'St. Patrick', 'Brian Boru', 'Grace O\'Malley', 'Thomas Jefferson', 'John Adams',
  'Benjamin Franklin', 'Alexander Hamilton', 'Ulysses S. Grant', 'Theodore Roosevelt', 'Franklin D. Roosevelt',
  'Franklin Roosevelt', 'Eleanor Roosevelt', 'Harry Truman', 'Dwight Eisenhower', 'Eisenhower', 'John F Kennedy', 'JFK',
  'Lyndon B. Johnson', 'Richard Nixon', 'Nixon', 'Ronald Reagan', 'Reagan', 'Jimmy Carter', 'George Bush',
  'George W. Bush', 'Bill Clinton', 'Hillary Clinton', 'Kamala Harris', 'Martin Luther King Jr.', 'Martin Luther King Jr',
  'Rosa Parks', 'Malcolm X', 'Harriet Tubman', 'Frederick Douglass', 'Susan B. Anthony', 'Amelia Earhart',
  'Neil Armstrong', 'Buzz Aldrin', 'Paul Revere', 'Pocahontas', 'Sitting Bull', 'Al Capone',
  // British, Irish and American culture and science
  'William Wordsworth', 'Lord Byron', 'Percy Shelley', 'Mary Shelley', 'John Keats', 'Geoffrey Chaucer', 'Chaucer',
  'John Milton', 'Charlotte Brontë', 'Emily Brontë', 'Anne Brontë', 'Charlotte Bronte', 'Emily Bronte', 'George Eliot',
  'Thomas Hardy', 'Virginia Woolf', 'George Orwell', 'Orwell', 'Aldous Huxley', 'J. R. R. Tolkien', 'J.R.R. Tolkien',
  'Tolkien', 'C. S. Lewis', 'C.S. Lewis', 'Roald Dahl', 'Agatha Christie', 'Arthur Conan Doyle', 'J. K. Rowling',
  'J.K. Rowling', 'JK Rowling', 'Oscar Wilde', 'James Joyce', 'W. B. Yeats', 'W.B. Yeats', 'Yeats', 'Samuel Beckett',
  'Seamus Heaney', 'Jonathan Swift', 'Bram Stoker', 'Sally Rooney', 'Dylan Thomas', 'Robert Burns', 'Walter Scott',
  'Sir Walter Scott', 'Robert Louis Stevenson', 'Edgar Allan Poe', 'Ernest Hemingway', 'Hemingway', 'F. Scott Fitzgerald',
  'Scott Fitzgerald', 'John Steinbeck', 'Toni Morrison', 'Maya Angelou', 'Harper Lee', 'Emily Dickinson', 'Walt Whitman',
  'Stephen King', 'Ada Lovelace', 'Alan Turing', 'Turing', 'Charles Babbage', 'Michael Faraday', 'James Watt',
  'Alexander Graham Bell', 'Alexander Fleming', 'Rosalind Franklin', 'Francis Crick', 'James Watson', 'Tim Berners-Lee',
  'Isambard Kingdom Brunel', 'Brunel', 'Captain Cook', 'James Cook', 'Edmund Hillary', 'Ernest Shackleton',
  'David Attenborough', 'Richard Dawkins', 'Carl Sagan', 'Wright brothers', 'Henry Ford', 'Walt Disney',
  'Andy Warhol', 'J. M. W. Turner', 'John Constable', 'Banksy', 'Freddie Mercury', 'David Bowie', 'Elton John',
  'Paul McCartney', 'Ringo Starr', 'George Harrison', 'Mick Jagger', 'Ed Sheeran', 'Beyoncé', 'Beyonce',
  'Madonna', 'Bob Dylan', 'Bruce Springsteen', 'Frank Sinatra', 'Johnny Cash', 'Dolly Parton', 'Bono', 'U2',
  'Sinéad O\'Connor', 'Van Morrison', 'Hozier', 'Charlie Chaplin', 'Marilyn Monroe', 'Audrey Hepburn',
  'Alfred Hitchcock', 'Hitchcock', 'Steven Spielberg', 'Tom Hanks', 'Meryl Streep', 'Oprah Winfrey', 'Oprah',
  'Kim Kardashian', 'Muhammad Ali', 'Michael Jordan', 'Serena Williams', 'Tiger Woods', 'David Beckham',
  'Wayne Rooney', 'Andy Murray', 'Roy Keane', 'George Best', 'Conor McGregor', 'Katie Taylor', 'Lionel Messi',
  'Cristiano Ronaldo', 'Gareth Bale', 'Mo Farah',
  // French-speaking history, politics, culture, sport
  'Napoléon', 'Napoléon Bonaparte', 'Napoléon III', 'Louis XIV', 'Louis XVI', 'Marie-Antoinette', 'Jeanne d\'Arc',
  'Charlemagne', 'Henri IV', 'François Ier', 'Robespierre', 'Danton', 'Lafayette', 'Molière', 'Racine', 'Corneille',
  'Voltaire', 'Jean-Jacques Rousseau', 'Montesquieu', 'Diderot', 'Descartes', 'René Descartes',
  'Blaise Pascal', 'Montaigne', 'La Fontaine', 'Jean de La Fontaine', 'Victor Hugo', 'Balzac', 'Honoré de Balzac',
  'Flaubert', 'Gustave Flaubert', 'Émile Zola', 'Zola', 'Baudelaire', 'Charles Baudelaire', 'Rimbaud', 'Arthur Rimbaud',
  'Verlaine', 'Paul Verlaine', 'Apollinaire', 'Proust', 'Marcel Proust', 'Albert Camus', 'Camus', 'Jean-Paul Sartre',
  'Sartre', 'Simone de Beauvoir', 'Marguerite Duras', 'Antoine de Saint-Exupéry', 'Jules Verne', 'Alexandre Dumas',
  'George Sand', 'Stendhal', 'Maupassant', 'Guy de Maupassant', 'Annie Ernaux', 'Michel Houellebecq', 'Marie Curie',
  'Pierre Curie', 'Louis Pasteur', 'Claude Debussy', 'Maurice Ravel', 'Hector Berlioz', 'Claude Monet',
  'Monet', 'Auguste Renoir', 'Renoir', 'Paul Cézanne', 'Cézanne', 'Edgar Degas', 'Degas', 'Henri Matisse', 'Matisse',
  'Auguste Rodin', 'Rodin', 'Coco Chanel', 'Christian Dior', 'Yves Saint Laurent', 'Édith Piaf', 'Edith Piaf', 'Piaf',
  'Charles Aznavour', 'Jacques Brel', 'Serge Gainsbourg', 'Johnny Hallyday', 'Stromae', 'Céline Dion', 'Louis de Funès',
  'Gérard Depardieu', 'Catherine Deneuve', 'Brigitte Bardot', 'Omar Sy', 'Jean Moulin', 'Charles de Gaulle', 'de Gaulle',
  'Général de Gaulle', 'Simone Veil', 'Georges Pompidou', 'Valéry Giscard d\'Estaing', 'François Mitterrand', 'Mitterrand',
  'Jacques Chirac', 'Chirac', 'Nicolas Sarkozy', 'Sarkozy', 'François Hollande', 'Emmanuel Macron', 'Macron',
  'Marine Le Pen', 'Jean-Marie Le Pen', 'Jean-Luc Mélenchon', 'Mélenchon', 'Édouard Philippe', 'Gabriel Attal',
  'Michel Barnier', 'François Bayrou', 'Jordan Bardella', 'Zinédine Zidane', 'Zidane', 'Kylian Mbappé', 'Mbappé',
  'Michel Platini', 'Antoine Griezmann', 'Karim Benzema', 'Teddy Riner', 'Léon Marchand', 'Thierry Henry',
  'Roland Garros', 'Jacques Cousteau', 'Abbé Pierre', 'Coluche', 'Astérix', 'Obélix', 'Tintin', 'Milou', 'Le Petit Prince',
  'Arsène Lupin', 'Maigret', 'Commissaire Maigret', 'Jules Ferry', 'Jean Jaurès', 'Léon Blum', 'Pierre de Coubertin',
  'Gustave Eiffel', 'Louis Braille', 'frères Lumière', 'Jacques Brel', 'Eddy Merckx', 'Hergé', 'Roi Baudouin',
  'Albert II', 'Philippe Ier', 'Roi Philippe', 'Grand-Duc Henri', 'Henri Dunant', 'Le Corbusier', 'Roger Federer',
  'René Lévesque', 'Céline Dion', 'Guillaume Tell',
  // Spanish-speaking history, politics, culture, sport
  'Miguel de Cervantes', 'Cervantes', 'Don Quijote', 'Don Quixote', 'Sancho Panza', 'Lope de Vega', 'Calderón de la Barca',
  'Quevedo', 'Góngora', 'Garcilaso de la Vega', 'Federico García Lorca', 'García Lorca', 'Lorca', 'Antonio Machado',
  'Miguel de Unamuno', 'Unamuno', 'Juan Ramón Jiménez', 'Rosalía de Castro', 'Benito Pérez Galdós', 'Galdós',
  'Gustavo Adolfo Bécquer', 'Bécquer', 'Camilo José Cela', 'Miguel Delibes', 'Carmen Laforet', 'Almudena Grandes',
  'Arturo Pérez-Reverte', 'Carlos Ruiz Zafón', 'Javier Marías', 'Gabriel García Márquez', 'García Márquez',
  'Mario Vargas Llosa', 'Vargas Llosa', 'Pablo Neruda', 'Neruda', 'Gabriela Mistral', 'Jorge Luis Borges', 'Borges',
  'Julio Cortázar', 'Isabel Allende', 'Octavio Paz', 'Juan Rulfo', 'Velázquez', 'Diego Velázquez', 'Goya',
  'Francisco de Goya', 'El Greco', 'El Bosco', 'Zurbarán', 'Sorolla', 'Joaquín Sorolla', 'Dalí',
  'Salvador Dalí', 'Joan Miró', 'Antoni Gaudí', 'Gaudí', 'Frida Kahlo', 'Diego Rivera', 'Manuel de Falla',
  'Isaac Albéniz', 'Paco de Lucía', 'Camarón', 'Julio Iglesias', 'Enrique Iglesias', 'Alejandro Sanz',
  'Shakira', 'Pedro Almodóvar', 'Almodóvar', 'Luis Buñuel', 'Buñuel', 'Penélope Cruz', 'Antonio Banderas',
  'Javier Bardem', 'Cristóbal Colón', 'Hernán Cortés', 'Francisco Pizarro', 'Isabel la Católica',
  'Fernando el Católico', 'Reyes Católicos', 'Carlos V', 'Felipe II', 'Felipe VI', 'Juan Carlos I', 'Rey Juan Carlos',
  'Reina Letizia', 'Princesa Leonor', 'Francisco Franco', 'Adolfo Suárez',
  'Felipe González', 'José María Aznar', 'Aznar', 'José Luis Rodríguez Zapatero', 'Zapatero', 'Mariano Rajoy', 'Rajoy',
  'Pedro Sánchez', 'Alberto Núñez Feijóo', 'Feijóo', 'Santiago Abascal', 'Yolanda Díaz', 'Isabel Díaz Ayuso',
  'Pablo Iglesias', 'Carles Puigdemont', 'Puigdemont', 'Simón Bolívar', 'Bolívar', 'José de San Martín', 'Che Guevara',
  'Fidel Castro', 'Evita', 'Eva Perón', 'Juan Perón', 'Rafa Nadal', 'Rafael Nadal', 'Nadal', 'Carlos Alcaraz',
  'Andrés Iniesta', 'Iniesta', 'Xavi Hernández', 'Sergio Ramos', 'Iker Casillas', 'Fernando Alonso', 'Pau Gasol',
  'Diego Maradona', 'Maradona', 'Pelé', 'Severo Ochoa', 'Santiago Ramón y Cajal', 'Ramón y Cajal', 'Teresa de Jesús',
  'San Juan de la Cruz', 'Ignacio de Loyola', 'Papa Francisco', 'El Cid', 'Cid Campeador', 'Lazarillo de Tormes',
  'Mafalda', 'Mortadelo', 'Filemón', 'Mortadelo y Filemón', 'Reyes Magos', 'Ratoncito Pérez', 'Papá Noel', 'Père Noël',
  'Fulano', 'Mengano', 'Zutano', 'Perengano', 'Monsieur Tout-le-monde', 'Madame Michu',
  // fictional figures, idioms
  'Dr Watson', 'Doctor Watson', 'Hercule Poirot', 'Poirot', 'Miss Marple', 'James Bond', 'Bond',
  'Oliver Twist', 'David Copperfield', 'Ebenezer Scrooge', 'Scrooge', 'Tiny Tim', 'Elizabeth Bennet', 'Mr Darcy',
  'Mr. Darcy', 'Jane Eyre', 'Mr Rochester', 'Heathcliff', 'Romeo and Juliet', 'Hamlet', 'Macbeth',
  'King Lear', 'Othello', 'Frankenstein', 'Dracula', 'Peter Pan', 'Tinker Bell', 'Captain Hook', 'Alice in Wonderland',
  'Mad Hatter', 'Winnie the Pooh', 'Paddington', 'Paddington Bear', 'Peter Rabbit', 'Mary Poppins', 'Willy Wonka',
  'Hermione Granger', 'Ron Weasley', 'Dumbledore', 'Voldemort', 'Frodo', 'Gandalf', 'Bilbo Baggins',
  'Robin Hood', 'King Arthur', 'Lancelot', 'Cinderella', 'Snow White', 'Sleeping Beauty', 'Little Red Riding Hood',
  'Goldilocks', 'Rumpelstiltskin', 'Hansel and Gretel', 'Jack and Jill', 'Humpty Dumpty', 'Santa', 'Santa Claus',
  'Father Christmas', 'Easter Bunny', 'Tooth Fairy', 'Mickey Mouse', 'Donald Duck', 'Bugs Bunny', 'Homer Simpson',
  'Bart Simpson', 'Spider-Man', 'Spiderman', 'Superman', 'Batman', 'Wonder Woman', 'Iron Man', 'Captain America',
  'Darth Vader', 'Luke Skywalker', 'Han Solo', 'Indiana Jones', 'Forrest Gump', 'Mr Bean', 'Mr. Bean', 'Doctor Who',
  'Uncle Sam', 'John Doe', 'Jane Doe', 'Joe Bloggs', 'Joe Public', 'John Smith', 'Tom, Dick and Harry', 'Peeping Tom',
  'Jack the Ripper', 'Jack Frost', 'Bloody Mary', 'Typhoid Mary', 'Lady Luck', 'Mother Nature', 'Old Nick',
  'Grim Reaper', 'Penny Black', 'Thomas Andrews', 'Shrove Tuesday', 'Pancake Tuesday', 'Good Friday', 'Boxing Day', 'St Patrick\'s Day',
  'Thanksgiving', 'Halloween',
  // fairy tales and idioms
  'Frau Holle', 'Holle', 'Rotkäppchen', 'Schneewittchen', 'Rumpelstilzchen', 'Aschenputtel',
  'Dornröschen', 'Rapunzel', 'Hinz', 'Kunz', 'Otto Normalverbraucher', 'Lieschen Müller', 'Krethi', 'Plethi',
  'Weihnachtsmann', 'Christkind', 'Osterhase', 'Zahnfee', 'Sandmann', 'Pumuckl', 'Biene Maja',
];

const ORGS = [
  'Volkswagen', 'VW', 'BMW', 'Mercedes', 'Mercedes-Benz', 'Daimler', 'Audi', 'Porsche', 'Opel', 'Ford', 'Tesla',
  'Siemens', 'SAP', 'Bosch', 'BASF', 'Bayer', 'Henkel', 'Beiersdorf', 'Allianz', 'Munich Re', 'Deutsche Bank',
  'Commerzbank', 'Sparkasse', 'Volksbank', 'ING', 'DKB', 'N26', 'Postbank', 'Deutsche Telekom', 'Telekom',
  'Vodafone', 'O2', 'Telefónica', '1&1', 'Deutsche Post', 'DHL', 'Hermes', 'DPD', 'UPS', 'Deutsche Bahn', 'DB',
  'Lufthansa', 'Ryanair', 'Eurowings', 'Adidas', 'Puma', 'Aldi', 'Lidl', 'Rewe', 'Edeka', 'Kaufland', 'Netto',
  'Penny', 'dm', 'Rossmann', 'IKEA', 'H&M', 'Zalando', 'MediaMarkt', 'Saturn', 'Amazon', 'Google',
  'Alphabet', 'Apple', 'Microsoft', 'Meta', 'Facebook', 'Instagram', 'WhatsApp', 'TikTok', 'YouTube', 'Netflix',
  'Spotify', 'PayPal', 'eBay', 'Kleinanzeigen', 'Airbnb', 'Booking.com', 'Uber', 'Samsung', 'Sony', 'Nintendo',
  'Intel', 'Nvidia', 'AMD', 'OpenAI', 'ChatGPT', 'Anthropic', 'Gemini', 'Copilot', 'Excel', 'Word', 'PowerPoint',
  'Outlook', 'Teams', 'Zoom', 'Slack', 'Coca-Cola', "McDonald's", 'Burger King', 'Starbucks', 'Haribo', 'Nivea',
  'Ritter Sport', 'Milka', 'MS Office', 'Office', 'Microsoft Office', 'DATEV', 'Lexware', 'Jira', 'Confluence', 'Git',
  'GitHub', 'GitLab', 'Docker', 'Kubernetes', 'Terraform', 'Airflow', 'Spark', 'Kafka Streams', 'Python', 'Java',
  'JavaScript', 'TypeScript', 'React', 'Angular', 'AWS', 'Azure', 'Linux', 'Windows', 'Photoshop', 'Figma',
  'Salesforce', 'HubSpot', 'Siemens S7', 'AutoCAD', 'CSV', 'UX', 'UI', 'AGB', 'KW', 'BAFA', 'BI', 'CRM', 'ERP',
  'Volkshochschule', 'VHS','Nestlé', 'Unilever', 'Shell', 'Aral', 'Esso', 'Vattenfall', 'E.ON', 'RWE', 'EnBW',
  // parties, institutions, authorities (on their own, without a place)
  'SPD', 'CDU', 'CSU', 'FDP', 'AfD', 'Grüne', 'Grünen', 'Die Grünen', 'Linke', 'Die Linke', 'BSW', 'ÖVP', 'SPÖ',
  'FPÖ', 'SVP', 'Bundestag', 'Bundesrat', 'Bundesregierung', 'Bundesverfassungsgericht', 'Bundeswehr', 'Polizei',
  'EU', 'Europäische Union', 'UNO', 'UN', 'NATO', 'WHO', 'UNICEF', 'Rotes Kreuz', 'DRK', 'ADAC', 'TÜV', 'DEKRA',
  'Stiftung Warentest', 'Verbraucherzentrale', 'Schufa', 'GEZ', 'ARD', 'ZDF', 'RTL', 'Sat.1', 'ProSieben',
  'Tagesschau', 'Bild', 'Spiegel', 'Der Spiegel', 'FAZ', 'Süddeutsche', 'Die Zeit', 'Zeit', 'Finanzamt',
  'Sozialamt', 'Jugendamt', 'Bürgeramt', 'Einwohnermeldeamt', 'Ordnungsamt', 'Standesamt', 'Jobcenter',
  'Arbeitsagentur', 'Agentur für Arbeit', 'Bundesagentur für Arbeit', 'Familienkasse', 'Krankenkasse',
  'Rentenversicherung', 'Deutsche Rentenversicherung', 'Bafög-Amt', 'Elterngeldstelle', 'Hanse', 'Bundesliga',
  'FC Bayern', 'Bayern München', 'BVB', 'Borussia Dortmund', 'Schalke', 'DFB', 'FIFA', 'UEFA', 'IHK', 'HWK',
  'Kirche', 'Vatikan', 'Kölner Dom',
  // United Kingdom, Ireland, United States: companies, brands, institutions
  'Tesco', 'Sainsbury\'s', 'Sainsburys', 'Asda', 'Morrisons', 'Waitrose', 'Marks & Spencer', 'Marks and Spencer', 'M&S',
  'Boots', 'Argos', 'John Lewis', 'Primark', 'Greggs', 'Pret', 'Pret A Manger', 'Costa Coffee', 'Nando\'s',
  'Dunnes Stores', 'Dunnes', 'SuperValu', 'Centra', 'Penneys', 'Londis', 'Spar', 'Iceland', 'Co-op', 'Ocado',
  'Walmart', 'Target', 'Costco', 'Kroger', 'Walgreens', 'CVS', 'Home Depot', 'Best Buy', 'Trader Joe\'s',
  'Whole Foods', 'Dunkin\'', 'Dunkin', 'Wendy\'s', 'Taco Bell', 'KFC', 'Subway', 'Domino\'s', 'Pizza Hut', 'Chipotle',
  'Disney', 'Walt Disney Company', 'Warner Bros', 'Paramount', 'HBO', 'Hulu', 'BBC', 'ITV', 'Channel 4', 'Sky News', 'Sky Sports',
  'RTÉ', 'RTE', 'CNN', 'Fox News', 'NBC', 'CBS', 'ABC', 'NPR', 'The Guardian', 'Guardian', 'The Times', 'The Telegraph',
  'Daily Mail', 'The Sun', 'The Irish Times', 'Irish Times', 'Irish Independent', 'New York Times', 'Washington Post',
  'Wall Street Journal', 'Reuters', 'Associated Press', 'BT', 'EE', 'Three', 'Virgin Media', 'TalkTalk', 'Eir',
  'Verizon', 'AT&T', 'T-Mobile', 'Comcast', 'Xfinity', 'Royal Mail', 'Parcelforce', 'Evri', 'An Post', 'USPS', 'FedEx',
  'British Airways', 'easyJet', 'EasyJet', 'Aer Lingus', 'Virgin Atlantic', 'Jet2', 'Delta', 'United Airlines',
  'American Airlines', 'Southwest', 'Network Rail', 'National Rail', 'Avanti', 'LNER', 'Irish Rail', 'Iarnród Éireann',
  'Bus Éireann', 'Dublin Bus', 'Luas', 'Amtrak', 'Greyhound', 'TfL', 'Transport for London', 'British Gas',
  'Octopus Energy', 'Octopus', 'EDF', 'E.ON Next', 'Ovo', 'OVO', 'Electric Ireland', 'Bord Gáis', 'Bord Gais Energy',
  'SSE Airtricity', 'Thames Water', 'Irish Water', 'Uisce Éireann', 'Rolls-Royce', 'Jaguar', 'Land Rover', 'Mini',
  'Aston Martin', 'BP', 'Unilever', 'GSK', 'AstraZeneca', 'Pfizer', 'Moderna', 'Johnson & Johnson', 'Guinness',
  'Jameson', 'Jack Daniel\'s', 'Jack Daniel', 'Jack Daniels', 'Google Analytics', 'Google Docs', 'Google Drive',
  'Google Maps', 'Google Sheets', 'Baileys', 'Cadbury', 'Heinz', 'Kellogg\'s', 'Walkers', 'Tayto',
  'Barry\'s Tea', 'Yorkshire Tea', 'PG Tips', 'Worcester Bosch', 'Dyson', 'Vauxhall', 'IBM', 'Oracle', 'Cisco',
  'Dell', 'HP', 'Lenovo', 'Adobe', 'Twitter', 'X', 'LinkedIn', 'Reddit', 'Snapchat', 'Pinterest', 'Discord',
  'Twitch', 'Etsy', 'Deliveroo', 'Just Eat', 'Uber Eats', 'DoorDash', 'Lyft', 'Rightmove', 'Zoopla', 'Daft', 'Daft.ie',
  'Gumtree', 'Craigslist', 'Zillow', 'Trustpilot', 'Indeed', 'Glassdoor', 'Monster', 'Experian', 'Equifax', 'TransUnion',
  'Klarna', 'Clearpay', 'Afterpay', 'Visa', 'Mastercard', 'Barclays', 'HSBC', 'NatWest', 'Lloyds', 'Halifax',
  'Santander', 'Monzo', 'Revolut', 'Starling', 'Nationwide', 'AIB', 'Bank of Ireland', 'Chase', 'Bank of America',
  'Wells Fargo', 'Goldman Sachs', 'JPMorgan', 'JP Morgan', 'Morgan Stanley', 'BlackRock', 'Apple Music',
  'Premier League', 'Manchester United', 'Man United', 'Man Utd', 'Liverpool FC', 'Arsenal', 'Chelsea FC',
  'Manchester City', 'Man City', 'Tottenham', 'Celtic', 'Rangers', 'GAA', 'Munster Rugby', 'Leinster Rugby',
  'NFL', 'NBA', 'MLB', 'NHL', 'Red Sox', 'Yankees', 'Lakers',
  'NHS', 'NHS England', 'NHS Scotland', 'NHS Wales', 'NHS 111', 'HSE', 'HMRC', 'DWP', 'DVLA', 'DVSA', 'Home Office',
  'Foreign Office', 'Ministry of Defence', 'MoD', 'Met Police', 'Metropolitan Police', 'Police Scotland', 'PSNI',
  'Garda', 'Gardaí', 'An Garda Síochána', 'Revenue', 'Revenue Commissioners', 'Citizens Information',
  'Citizens Advice', 'Ofsted', 'Ofcom', 'Ofgem', 'Ofwat', 'FCA', 'CQC', 'HMCTS', 'Companies House', 'UCAS', 'Student Finance England',
  'SUSI', 'Department of Social Protection', 'Intreo', 'RTB', 'Residential Tenancies Board', 'Housing Executive',
  'Parliament', 'House of Commons', 'House of Lords', 'Westminster', 'Downing Street', 'Number 10', 'Dáil', 'Dáil Éireann',
  'Seanad', 'Oireachtas', 'Stormont', 'Holyrood', 'Senedd', 'Congress', 'Senate', 'White House', 'Supreme Court',
  'Pentagon', 'FBI', 'CIA', 'IRS', 'Internal Revenue Service', 'SSA', 'Social Security Administration', 'DMV', 'FEMA', 'CDC', 'FDA', 'NASA',
  'Medicare', 'Medicaid', 'Labour', 'Labour Party', 'Conservatives', 'Conservative Party', 'Tories', 'Tory',
  'Lib Dems', 'Liberal Democrats', 'Reform UK', 'SNP', 'Plaid Cymru', 'Sinn Féin', 'Sinn Fein', 'Fianna Fáil',
  'Fianna Fail', 'Fine Gael', 'DUP', 'Alliance Party', 'Democrats', 'Republicans', 'Democratic Party',
  'Republican Party', 'GOP', 'Red Cross', 'British Red Cross', 'Oxfam', 'Salvation Army', 'Samaritans',
  'Barnardo\'s', 'RSPCA', 'ISPCA', 'National Trust', 'English Heritage', 'Cambridge University',
  'University of Cambridge', 'Oxford University', 'University of Oxford', 'Trinity College Dublin', 'Harvard',
  'Harvard University', 'Yale', 'Stanford', 'MIT', 'Princeton', 'Open University', 'Church of England',
  'Catholic Church', 'Church of Ireland', 'Bank of England', 'Central Bank of Ireland', 'Federal Reserve', 'the Fed',
  'Big Ben', 'Buckingham Palace', 'Tower of London', 'London Eye', 'Stonehenge', 'Hadrian\'s Wall', 'Titanic',
  'Statue of Liberty', 'Empire State Building', 'Golden Gate Bridge', 'Grand Canyon', 'Victoria sponge',
  'Sainsbury', 'Canva', 'Mailchimp', 'Harland & Wolff', 'Harland and Wolff', 'RMS Titanic', 'Fáilte Ireland',
  'Failte Ireland', 'Tidy Towns', 'British Army', 'Royal Navy', 'Royal Air Force', 'RAF', 'US Army', 'Scouts',
  'Girl Guides', 'Brownies', 'Information Commissioner', 'Information Commissioner\'s Office', 'ICO',
  'National Treatment Purchase Fund', 'NTPF', 'Earl Grey', 'Roth IRA',
  // France, Belgium, Switzerland, Luxembourg: companies, brands, institutions (not the
  // ones people name as their employer, shop or carrier in the corpora: a well-known
  // organisation is dropped even in a personal sentence)
  'Renault', 'Peugeot', 'Citroën', 'Stellantis', 'TotalEnergies', 'Total', 'L\'Oréal', 'LVMH', 'Louis Vuitton', 'Hermès',
  'Chanel', 'Dior', 'Danone', 'Michelin', 'Sanofi', 'Orange', 'Bouygues', 'Free', 'Air France', 'SNCF', 'RATP', 'TGV',
  'Eurostar', 'Thalys', 'La Poste', 'EDF', 'Engie', 'Veolia', 'Société Générale', 'BNP Paribas', 'Fnac', 'Decathlon',
  'Ikea', 'Le Monde', 'Le Figaro', 'Libération', 'Les Échos', 'Ouest-France', 'France Télévisions', 'France 2', 'TF1',
  'Arte', 'Radio France', 'France Inter', 'Assemblée nationale', 'Sénat', 'Élysée', 'Matignon', 'Conseil d\'État',
  'Conseil constitutionnel', 'Cour de cassation', 'Éducation nationale', 'Sécurité sociale', 'Assurance maladie',
  'Pôle emploi', 'France Travail', 'CAF', 'URSSAF', 'Urssaf', 'impots.gouv', 'Ameli', 'ameli', 'Doctolib', 'Leboncoin',
  'Le Bon Coin', 'Blablacar', 'BlaBlaCar', 'Sorbonne', 'La Sorbonne', 'Sciences Po', 'Louvre', 'Musée du Louvre',
  'Tour Eiffel', 'Château de Versailles', 'Notre-Dame', 'Mont-Saint-Michel', 'Panthéon', 'Arc de Triomphe', 'Ligue 1',
  'PSG', 'Paris Saint-Germain', 'OM', 'Olympique de Marseille', 'Tour de France', 'Académie française', 'Croix-Rouge',
  'Restos du Cœur', 'Emmaüs', 'Secours populaire', 'Secours catholique', 'RTBF', 'RTS', 'SBB', 'CFF', 'Swisscom', 'Nestlé',
  'Novartis', 'UBS', 'Migros', 'Coop', 'Proximus', 'SNCB', 'Delhaize', 'Colruyt', 'ArcelorMittal', 'Cactus',
  // Spain: companies, brands, institutions
  'Telefónica', 'Movistar', 'Zara', 'Inditex', 'Mango', 'Mercadona', 'El Corte Inglés', 'Banco Santander', 'BBVA', 'Iberia',
  'Vueling', 'Renfe', 'AVE', 'Adif', 'Correos', 'Iberdrola', 'Endesa', 'Naturgy', 'Repsol', 'Cepsa', 'SEAT', 'Cupra',
  'Chupa Chups', 'Mahou', 'Estrella Damm', 'RTVE', 'TVE', 'Antena 3', 'Telecinco', 'La Sexta', 'Cadena SER', 'COPE',
  'El País', 'El Mundo', 'La Vanguardia', 'Real Madrid', 'FC Barcelona', 'Barça', 'Atlético de Madrid',
  'Athletic Club', 'Sevilla FC', 'Valencia CF', 'LaLiga', 'La Liga', 'Museo del Prado', 'Reina Sofía',
  'Museo Reina Sofía', 'Guggenheim', 'Sagrada Familia', 'Alhambra', 'Congreso de los Diputados', 'Congreso', 'Moncloa',
  'La Moncloa', 'Senado', 'Tribunal Supremo', 'Tribunal Constitucional', 'Casa Real', 'Hacienda', 'Agencia Tributaria',
  'Seguridad Social', 'SEPE', 'DGT', 'Guardia Civil', 'Policía Nacional', 'Mossos', 'Mossos d\'Esquadra', 'Ertzaintza',
  'Cruz Roja', 'Cáritas', 'ONCE', 'RAE', 'Real Academia Española', 'Instituto Cervantes', 'Bizum', 'Wallapop', 'Glovo',
  'Cabify', 'Idealista', 'Fotocasa', 'Roland Garros',
];

// Imperatives and request words at the start of a prompt that the model takes for names.
const IMPERATIVES = new Set(['prüfe', 'prüf', 'schreib', 'schreibe', 'mach', 'mache', 'fasse', 'fass', 'formuliere',
  'formulier', 'übersetze', 'übersetz', 'erkläre', 'erklär', 'korrigiere', 'korrigier', 'verbessere', 'verbesser',
  'kürze', 'kürz', 'hilf', 'gib', 'nenne', 'nenn', 'liste', 'erstelle', 'erstell', 'beantworte', 'antworte',
  'bitte', 'danke', 'hallo', 'hi', 'hey', 'moin', 'servus', 'grüezi', 'liebe', 'lieber', 'sehr', 'please', 'translate',
  'write', 'check', 'summarise', 'summarize', 'make', 'help', 'draft', 'fix', 'rewrite', 'reword', 'proofread',
  'explain', 'tell', 'give', 'list', 'create', 'compose', 'reply', 'turn', 'convert', 'format', 'shorten', 'improve',
  'polish', 'tidy', 'edit', 'review', 'can', 'could', 'would', 'hello', 'hiya', 'thanks', 'dear', 'morning', 'ok', 'okay',
  'quick', 'urgent', 'pls', 'plz',
  // French
  'corrige', 'rédige', 'redige', 'traduis', 'traduisez', 'résume', 'résumez', 'écris', 'ecris', 'écrivez', 'reformule',
  'reformulez', 'explique', 'expliquez', 'explique-moi', 'aide-moi', 'aide', 'aidez-moi', 'vérifie', 'verifie', 'vérifiez',
  'fais', 'fais-moi', 'faites', 'donne-moi', 'donne', 'propose', 'propose-moi', 'rends', 'raccourcis', 'améliore', 'simplifie',
  'adapte', 'transforme', 'mets', 'complète', 'relis', 'remplis', 'prépare', 'liste', 'peux-tu', 'pourrais-tu', 'pouvez-vous',
  'bonjour', 'bonsoir', 'salut', 'coucou', 'merci', 'cher', 'chère', 'chers', 'madame', 'monsieur', 'svp', 'stp', 'urgent',
  // Spanish
  'redacta', 'traduce', 'tradúceme', 'resume', 'resúmeme', 'escribe', 'escríbeme', 'escribeme', 'explica', 'explícame',
  'explicame', 'ayúdame', 'ayudame', 'ayuda', 'revisa', 'revísame', 'haz', 'hazme', 'dame', 'dime', 'mejora', 'reescribe',
  'ordena', 'prepara', 'completa', 'rellena', 'adapta', 'simplifica', 'acorta', 'convierte', 'crea', 'genera', 'puedes',
  'podrías', 'hola', 'buenas', 'buenos', 'gracias', 'estimado', 'estimada', 'estimados', 'querido', 'querida', 'señor',
  'señora', 'porfa', 'porfavor', 'oye']);

const fold = (s) => String(s).toLowerCase().replace(/\s+/g, ' ').trim();
const KNOWN = new Set([...PEOPLE, ...ORGS].map(fold));

/**
 * True if a model finding is a well-known name or a request word, not
 * personal data. A title before it ("Frau Merkel", "Herr Kohl") keeps it.
 */
function notPersonal(text, x) {
  const value = text.slice(x.start, x.end);
  const key = fold(value.replace(/[’']s$/, ''));
  const title = /(?:^|[^\p{L}])(Frau|Herr|Herrn|Dr\.|Prof\.|Fr\.|Hr\.|Mr\.?|Mrs\.?|Ms\.?|Miss|Dr|Sir|Dame|Lady|Lord|M\.|Mme\.?|Mlle\.?|Madame|Monsieur|Docteur|Dra?\.|Sr\.|Sra\.|Srta\.|D\.|Dña\.|Doña|Don|Señor|Señora)[ \t]+$/u.exec(text.slice(Math.max(0, x.start - 12), x.start));
  if (title) return KNOWN.has(fold(`${title[1]} ${key}`)); // "Frau Holle" yes, "Frau Merkel" no
  if (KNOWN.has(key)) return true;
  // "Prüfe", "Hallo", "Corrige", "¡Hola" at the start of the text or a line
  if (IMPERATIVES.has(key) && /(?:^|\n)[ \t"„«“¿¡]*$/u.test(text.slice(Math.max(0, x.start - 4), x.start))) return true;
  // "young Charles", "Dickens died …" in a text about Charles Dickens
  if (!/\s/.test(key) && famousParts(text).has(key)) return true;
  return false;
}

// Words of the well-known people named in full in a text (one text cached).
const MULTI = PEOPLE.filter((p) => /\s/.test(p) && !/^(?:Mr|Mrs|Ms|Dr|Miss|Frau|Herr)\b/.test(p));
let partsOf = { text: null, parts: null };
function famousParts(text) {
  if (partsOf.text === text) return partsOf.parts;
  const parts = new Set();
  for (const p of MULTI) {
    let at = text.indexOf(p);
    while (at >= 0 && (/[\p{L}]/u.test(text[at - 1] || '') || /[\p{L}]/u.test(text[at + p.length] || ''))) at = text.indexOf(p, at + 1);
    if (at < 0) continue;
    for (const w of p.split(/\s+/)) if (w.length >= 3 && /^\p{Lu}/u.test(w)) parts.add(fold(w));
  }
  partsOf = { text, parts };
  return parts;
}

// Well-known names of several words, people and others ("Victoria sponge", "Harland & Wolff").
const MULTI_KNOWN = [...MULTI, ...ORGS.filter((p) => /\s/.test(p))];
const LONGEST_KNOWN = Math.max(...MULTI_KNOWN.map((p) => p.length));

/** A span inside a well-known name written out here ("Ada" in "Ada Lovelace", "Victoria" in "Victoria sponge"). */
function insideFamous(text, start, end) {
  // Only the text around it: a search to the end for every name would make a long text very slow.
  const from = Math.max(0, start - LONGEST_KNOWN);
  const near = text.slice(from, start + LONGEST_KNOWN);
  for (const p of MULTI_KNOWN) {
    for (let i = near.indexOf(p); i >= 0; i = near.indexOf(p, i + 1)) {
      const at = from + i;
      if (at > start) break;
      if (at + p.length >= end && !/[\p{L}]/u.test(text[at - 1] || '') && !/[\p{L}]/u.test(text[at + p.length] || '')) return true;
    }
  }
  return false;
}

module.exports = { notPersonal, insideFamous };
