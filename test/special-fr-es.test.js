'use strict';

// French and Spanish special categories (special.js), well-known French and
// Spanish names and request words (famous.js) and words that are no names
// in a French or Spanish sentence (engine.js). Made-up people only.

const test = require('node:test');
const assert = require('node:assert/strict');
const { findSpecial } = require('../src/protect/special');
const { notPersonal } = require('../src/protect/famous');
const { analyze } = require('../src/protect/engine');
const { defaultKinds } = require('../src/protect/kinds');

const special = (text, persons) => findSpecial(text, { persons }).map((x) => text.slice(x.start, x.end));
const at = (text, value) => { const start = text.indexOf(value); return { start, end: start + value.length, kind: 'PERSON' }; };
const found = (text, kind) => analyze(text, { mode: 'full', kinds: defaultKinds() })
  .filter((x) => !kind || x.kind === kind).map((x) => text.slice(x.start, x.end));

test('French: illnesses, medication, pregnancy in sentences about someone', () => {
  assert.deepEqual(special("Mon fils a une otite et le médecin lui a prescrit de l'amoxicilline 500 mg."),
    ['otite', 'amoxicilline 500 mg']);
  assert.deepEqual(special('Je suis en arrêt maladie pour burn-out depuis le 6 octobre.'), ['arrêt maladie pour burn-out']);
  assert.deepEqual(special('Je suis enceinte de trois mois.'), ['enceinte']);
  assert.deepEqual(special('Ma fille est diabétique de type 1 et mon mari a une sclérose en plaques.'),
    ['diabétique de type 1', 'sclérose en plaques']);
  assert.deepEqual(special('Ma mère est suivie pour un cancer du sein et prend du tamoxifène 20 mg.'),
    ['cancer du sein', 'tamoxifène 20 mg']);
  assert.deepEqual(special("Mon fils est allergique à l'arachide."), ['arachide']);
  assert.deepEqual(special('Ma fille a une allergie aux fruits à coque et une intolérance au lactose.'),
    ['allergie aux fruits à coque', 'intolérance au lactose']);
  assert.deepEqual(special('Conclusion : syndrome coronarien aigu chez mon père, traité par Kardégic 75 mg.'),
    ['syndrome coronarien aigu', 'Kardégic 75 mg']);
  assert.deepEqual(special('Mon fils prend du Doliprane 2,4 % et de l\'Amoxicilline 250 mg/5 ml.'),
    ['Doliprane 2,4 %', 'Amoxicilline 250 mg/5 ml']);
  assert.deepEqual(special('Votre rupture du ligament croisé est prise en charge.'), ['rupture du ligament croisé']);
  assert.deepEqual(special('Mon père a fait un AVC.'), ['AVC']);
  // accents left out in a quick message
  assert.deepEqual(special('mon mari a du diabete et une depression'), ['diabete', 'depression']);
});

test('French: no finding in general questions or other meanings', () => {
  assert.deepEqual(special("Qu'est-ce que le diabète ?"), []);
  assert.deepEqual(special('Quels sont les symptômes du diabète de type 2 et ses complications ?'), []);
  assert.deepEqual(special("Comment se soigne une otite chez l'enfant ?"), []);
  assert.deepEqual(special("J'ai acheté une enceinte Bluetooth pour mon salon."), []);
  assert.deepEqual(special('Je négocie une rupture conventionnelle avec mon employeur.'), []);
  assert.deepEqual(special("C'est une entorse au règlement, je trouve."), []);
  assert.deepEqual(special('La dépression au sein de mon équipe me préoccupe.'), ['dépression']);
  // a request about a text that follows: the text counts
  assert.deepEqual(special('Explique-moi ce compte rendu : patient de 72 ans, fibrillation auriculaire sous Eliquis 5 mg.'),
    ['fibrillation auriculaire', 'Eliquis 5 mg']);
});

test('French: religion, orientation, unions and parties', () => {
  assert.deepEqual(special('Mon collègue fait des blagues sur ma religion, je suis juive.'), ['juive']);
  assert.deepEqual(special('Je suis catholique pratiquant et ma femme est protestante.'), ['catholique pratiquant', 'protestante']);
  assert.deepEqual(special('Mon frère est gay et sa copine est bisexuelle.'), ['gay', 'bisexuelle']);
  assert.deepEqual(special('Je suis délégué CFDT dans ma boîte.'), ['CFDT']);
  assert.deepEqual(special('Je suis adhérente de la CGT et je vote RN depuis longtemps.'), ['CGT', 'RN']);
  // no membership, "PS" as a postscript, a road
  assert.deepEqual(special('Combien de députés a le PS ?'), []);
  assert.deepEqual(special('PS : je vote demain.'), []);
  assert.deepEqual(special('Je suis élue et je prends la RN 7 tous les jours.'), []);
});

test('Spanish: illnesses, medication, documents', () => {
  assert.deepEqual(special('Mi madre tiene esclerosis múltiple y un grado de discapacidad del 65 %.'),
    ['esclerosis múltiple', 'grado de discapacidad del 65 %']);
  assert.deepEqual(special('Estoy embarazada de 20 semanas.'), ['embarazada']);
  assert.deepEqual(special('Mi hijo tiene TDAH y alergia a los frutos secos.'), ['TDAH', 'alergia a los frutos secos']);
  assert.deepEqual(special('La Dra. Pons me ha mandado metformina 850 mg dos veces al día.'), ['metformina 850 mg']);
  const letter = 'INFORME DE ALTA\nDiagnóstico principal: insuficiencia cardiaca descompensada. Diagnósticos secundarios: '
    + 'fibrilación auricular permanente, diabetes mellitus tipo 2.\nTratamiento al alta: furosemida 40 mg, apixabán 5 mg.';
  assert.deepEqual(special(letter), ['insuficiencia cardiaca descompensada', 'fibrilación auricular permanente',
    'diabetes mellitus tipo 2', 'furosemida 40 mg', 'apixabán 5 mg']);
  assert.deepEqual(special('Parte de baja\nDiagnóstico: lumbalgia mecánica con ciática derecha'),
    ['lumbalgia mecánica con ciática derecha']);
  assert.deepEqual(special('Paciente: Juan Pérez García\nJuicio clínico: fractura de radio distal izquierdo.'),
    ['fractura de radio distal izquierdo']);
  assert.deepEqual(special('Mi hermano está en seguimiento por trastorno depresivo mayor recurrente y toma sertralina 100 mg.'),
    ['trastorno depresivo mayor recurrente', 'sertralina 100 mg']);
  assert.deepEqual(special('Estoy ingresado por una operación de cadera.'), ['operación de cadera']);
});

test('Spanish: no finding in general questions or other meanings', () => {
  assert.deepEqual(special('¿Qué es la diabetes?'), []);
  assert.deepEqual(special('¿Cómo se trata la epilepsia y cuál es su pronóstico?'), []);
  assert.deepEqual(special('Me encantan las judías verdes con patatas.'), []);
  assert.deepEqual(special('Mi abuelo dice que la epidemia de gripe fue en 1957 y yo tomé la dosis de recuerdo.'), []);
});

test('Spanish: religion, orientation, unions and parties', () => {
  assert.deepEqual(special('Mi compañero es judío y yo soy musulmana.'), ['judío', 'musulmana']);
  assert.deepEqual(special('Mi hermana es lesbiana y su novia es testigo de Jehová.'), ['lesbiana', 'testigo de Jehová']);
  assert.deepEqual(special('Voto a Podemos desde 2015 y estoy afiliada a CCOO.'), ['Podemos', 'CCOO']);
  assert.deepEqual(special('Podemos quedar mañana, voto por la tarde.'), []);
  assert.deepEqual(special('Soy delegada de UGT en mi empresa.'), ['UGT']);
});

test('German and English are not touched by the French and Spanish rules', () => {
  assert.deepEqual(special('Mein Auto hat 150 PS und ich bin Mitglied im ADAC.'), []);
  assert.deepEqual(special('My mum has a prison visit and an enceinte.'), []);
  // an English letter line without function words stays English ("Patient:" is no French heading)
  assert.deepEqual(special('Patient: John Doe\nDiagnosis: community-acquired pneumonia, acute kidney injury'),
    ['community-acquired pneumonia', 'acute kidney injury']);
});

test('well-known French and Spanish people, brands and request words', () => {
  let t = 'Qui était Simone Veil et pourquoi repose-t-elle au Panthéon ?';
  assert.equal(notPersonal(t, at(t, 'Simone Veil')), true);
  t = 'Résume ce texte : Jean Moulin rejoint Charles de Gaulle à Londres.';
  assert.equal(notPersonal(t, at(t, 'Jean Moulin')), true);
  assert.equal(notPersonal(t, at(t, 'Charles de Gaulle')), true);
  t = '¿Por qué Rafa Nadal ganó tantas veces Roland Garros?';
  assert.equal(notPersonal(t, at(t, 'Rafa Nadal')), true);
  assert.equal(notPersonal(t, at(t, 'Roland Garros')), true);
  t = 'Pourquoi Louis XIV a-t-il quitté le Louvre ? Louis aimait Versailles.';
  assert.equal(notPersonal(t, { start: t.lastIndexOf('Louis'), end: t.lastIndexOf('Louis') + 5, kind: 'PERSON' }), true);
  // a title makes the name someone's
  t = 'Rendez-vous avec Mme Macron, notre voisine.';
  assert.equal(notPersonal(t, at(t, 'Macron')), false);
  t = 'Mañana viene la Sra. Cervantes a revisar la caldera.';
  assert.equal(notPersonal(t, at(t, 'Cervantes')), false);
  // imperatives at the start of a line
  t = 'Corrige ce mail pour Jean Dupont.';
  assert.equal(notPersonal(t, at(t, 'Corrige')), true);
  t = '¡Ayúdame con esta carta para Lucía Fernández!';
  assert.equal(notPersonal(t, at(t, 'Ayúdame')), true);
  t = 'Redacta una queja a Telefónica.';
  assert.equal(notPersonal(t, at(t, 'Telefónica')), true);
  // employers and shops people name stay (not on the list)
  t = 'Je travaille chez Darty depuis 2019.';
  assert.equal(notPersonal(t, at(t, 'Darty')), false);
});

test('pronouns and family words are no names in French and Spanish', () => {
  const fr = 'Conseiller : Merci Monsieur Vidal.\nClient : Je n\'ai jamais souscrit ça !';
  assert.deepEqual(found(fr, 'PERSON'), ['Vidal']);
  const es = 'Mi hija Lucía no quiere ir al instituto, ¿cómo hablo con ella sin discutir?';
  assert.ok(!found(es, 'PERSON').includes('ella'));
  assert.ok(!found('Recomiéndame restaurantes en Donostia que no sean carísimos.', 'PERSON').includes('sean'));
  // model findings: greetings and family words
  const hits = (text, ...values) => values.map((v) => ({ ...at(text, v) }));
  const t = 'Hola abuela, dile a Tía Pilar que mañana voy.';
  const model = analyze(t, { mode: 'full', kinds: defaultKinds(), modelHits: hits(t, 'Hola', 'abuela') })
    .filter((x) => x.source === 'model');
  assert.deepEqual(model, []);
});
