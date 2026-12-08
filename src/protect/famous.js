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
];

// Imperatives and request words at the start of a prompt that the model takes for names.
const IMPERATIVES = new Set(['prüfe', 'prüf', 'schreib', 'schreibe', 'mach', 'mache', 'fasse', 'fass', 'formuliere',
  'formulier', 'übersetze', 'übersetz', 'erkläre', 'erklär', 'korrigiere', 'korrigier', 'verbessere', 'verbesser',
  'kürze', 'kürz', 'hilf', 'gib', 'nenne', 'nenn', 'liste', 'erstelle', 'erstell', 'beantworte', 'antworte',
  'bitte', 'danke', 'hallo', 'hi', 'hey', 'moin', 'servus', 'grüezi', 'liebe', 'lieber', 'sehr', 'please', 'translate',
  'write', 'check', 'summarise', 'summarize', 'make', 'help']);

const fold = (s) => String(s).toLowerCase().replace(/\s+/g, ' ').trim();
const KNOWN = new Set([...PEOPLE, ...ORGS].map(fold));

/**
 * True if a model finding is a well-known name or a request word, not
 * personal data. A title before it ("Frau Merkel", "Herr Kohl") keeps it.
 */
function notPersonal(text, x) {
  const value = text.slice(x.start, x.end);
  const key = fold(value.replace(/[’']s$/, ''));
  const title = /(?:^|[^\p{L}])(Frau|Herr|Herrn|Dr\.|Prof\.|Fr\.|Hr\.|Mr\.|Mrs\.|Ms\.)[ \t]+$/u.exec(text.slice(Math.max(0, x.start - 8), x.start));
  if (title) return KNOWN.has(fold(`${title[1]} ${key}`)); // "Frau Holle" yes, "Frau Merkel" no
  if (KNOWN.has(key)) return true;
  // "Prüfe", "Hallo" at the start of the text or a line
  if (IMPERATIVES.has(key) && /(?:^|\n)[ \t"„]*$/u.test(text.slice(Math.max(0, x.start - 4), x.start))) return true;
  return false;
}

module.exports = { notPersonal };
