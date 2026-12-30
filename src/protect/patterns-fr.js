'use strict';

// French rule-based findings (France, Belgium, Luxembourg, French-speaking
// Switzerland; Quebec's addresses and cards too). Called by
// patterns.detectPatterns for every text, next to the German and English
// rules: there is no language setting, and mixed texts are common. Pure
// functions, no Electron: covered by test/patterns-fr.test.js and measured by
// scripts/eval.js (test/corpus/fr*.txt).
//
// Numbers are checked as far as their form allows (NIR key, SIREN/SIRET Luhn,
// Belgian national number mod 97, Swiss AVS EAN-13, Luxembourg matricule
// date and Luhn digit); weaker shapes only after a label ("n°", "numéro …").

const { placeClass } = require('./places');
const { languageAt } = require('./language');

const MONTHS_FR = 'janvier|février|fevrier|mars|avril|mai|juin|juillet|août|aout|septembre|octobre|novembre|décembre|decembre';
const MONTHS_FR_SHORT = 'janv|févr|fevr|fév|avr|juil|sept|oct|nov|déc|dec';
const WEEKDAY_FR = 'lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche';
const DAY = String.raw`(?:1er|1ᵉʳ|[1-9]|[12]\d|3[01])`;
const YEAR = String.raw`(?:19|20)\d{2}`;
// "6 octobre", "1er octobre 2025", "mardi 4 novembre 2025", "3 nov. 2025"
const DATE_FR = String.raw`(?:(?:${WEEKDAY_FR})[ \t]+)?${DAY}[ \t]+(?:${MONTHS_FR}|(?:${MONTHS_FR_SHORT})\.)(?:[ \t]+${YEAR})?`;
const NUMERIC_DATE = String.raw`\d{1,2}[/.-]\d{1,2}[/.-](?:${YEAR}|\d{2})`;

/** First letter in both cases: "Nom" → "[Nn]om" (labels without the i flag, which would widen \p{Lu}). */
const either = (words) => words.split('|').map((w) => {
  const c = w[0];
  return /\p{L}/u.test(c) && c.toLowerCase() !== c.toUpperCase() ? `[${c.toUpperCase()}${c.toLowerCase()}]${w.slice(1)}` : w;
}).join('|');

// ---- Check digits ---------------------------------------------------------------

/** French social security number (NIR): 13 digits + key 97 − (n mod 97); Corsica 2A/2B. */
function nirValid(v) {
  const s = v.replace(/[ \t.]/g, '').toUpperCase();
  const m = /^([12378])(\d{2})(\d{2})(\d{2}|2A|2B)(\d{3})(\d{3})(\d{2})$/.exec(s);
  if (!m) return false;
  const month = Number(m[3]);
  if (!((month >= 1 && month <= 12) || (month >= 20 && month <= 42) || month >= 50)) return false;
  // Corsica: 2A counts as 19, 2B as 18 (the same as 20 minus 1 000 000 / 2 000 000).
  const body = s.slice(0, 13).replace(/^(.{5})2A/, '$119').replace(/^(.{5})2B/, '$118');
  return Number(m[7]) === 97 - Number(BigInt(body) % 97n);
}

function luhnOk(d) {
  let sum = 0;
  let dbl = false;
  for (let i = d.length - 1; i >= 0; i--) {
    let n = Number(d[i]);
    if (dbl) { n *= 2; if (n > 9) n -= 9; }
    sum += n;
    dbl = !dbl;
  }
  return sum % 10 === 0 && !/^(\d)\1+$/.test(d);
}

/** Belgian national register number: YYMMDD + 3 + 2 check digits (mod 97, also for 2000+). */
function belgianValid(v) {
  const d = v.replace(/\D/g, '');
  if (d.length !== 11) return false;
  const body = d.slice(0, 9);
  const check = Number(d.slice(9));
  const month = Number(d.slice(2, 4));
  if (month > 12 && !(month >= 20 && month <= 32) && !(month >= 40 && month <= 52)) return false;
  return check === 97 - (Number(body) % 97) || check === 97 - (Number(`2${body}`) % 97);
}

/** Swiss AVS/AHV number 756.XXXX.XXXX.XX: EAN-13 check digit. */
function avsValid(v) {
  const d = v.replace(/\D/g, '');
  if (d.length !== 13 || !d.startsWith('756')) return false;
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(d[i]) * (i % 2 ? 3 : 1);
  return (10 - (sum % 10)) % 10 === Number(d[12]);
}

/** Luxembourg matricule: YYYYMMDD + 3 digits + 2 check digits (the first: Luhn). */
function matriculeValid(v) {
  const d = v.replace(/\D/g, '');
  if (d.length !== 13) return false;
  const y = Number(d.slice(0, 4));
  const mo = Number(d.slice(4, 6));
  const day = Number(d.slice(6, 8));
  if (y < 1900 || y > 2030 || mo < 1 || mo > 12 || day < 1 || day > 31) return false;
  // Digit 12: Luhn over the first eleven; digit 13: Verhoeff over the first eleven.
  return luhnOk(d.slice(0, 12)) && verhoeffDigit(d.slice(0, 11)) === Number(d[12]);
}

const VERHOEFF_D = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 2, 3, 4, 0, 6, 7, 8, 9, 5], [2, 3, 4, 0, 1, 7, 8, 9, 5, 6],
  [3, 4, 0, 1, 2, 8, 9, 5, 6, 7], [4, 0, 1, 2, 3, 9, 5, 6, 7, 8], [5, 9, 8, 7, 6, 0, 4, 3, 2, 1],
  [6, 5, 9, 8, 7, 1, 0, 4, 3, 2], [7, 6, 5, 9, 8, 2, 1, 0, 4, 3], [8, 7, 6, 5, 9, 3, 2, 1, 0, 4],
  [9, 8, 7, 6, 5, 4, 3, 2, 1, 0],
];
const VERHOEFF_P = [
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [1, 5, 7, 6, 2, 8, 3, 0, 9, 4], [5, 8, 0, 3, 7, 9, 6, 1, 4, 2],
  [8, 9, 1, 6, 0, 4, 3, 5, 2, 7], [9, 4, 5, 3, 1, 2, 6, 8, 7, 0], [4, 2, 8, 6, 5, 7, 3, 9, 0, 1],
  [2, 7, 9, 3, 8, 0, 6, 4, 1, 5], [7, 0, 4, 6, 9, 1, 3, 2, 5, 8],
];
const VERHOEFF_INV = [0, 4, 3, 2, 1, 5, 6, 7, 8, 9];
/** The Verhoeff check digit of a string of digits. */
function verhoeffDigit(s) {
  let c = 0;
  const digits = s.split('').reverse().map(Number);
  for (let i = 0; i < digits.length; i++) c = VERHOEFF_D[c][VERHOEFF_P[(i + 1) % 8][digits[i]]];
  return VERHOEFF_INV[c];
}

// ---- Words ----------------------------------------------------------------------

// Titles and forms of address before a name.
const TITLE_FR = String.raw`(?:M\.|MM\.|Mr\.?|Mme|Mmes|Mlle|Mlles|Me|Dr|Dre|Pr|Monsieur|Madame|Mademoiselle|Maître|Docteur|Docteure|Professeur|Professeure|Messieurs|Mesdames)`;
// Words that are never the name after a title or a greeting.
const NOT_NAME_FR = /^(?:Madame|Monsieur|Mademoiselle|Messieurs|Mesdames|Le|La|Les|L|Un|Une|Des|Du|De|Mon|Ma|Mes|Ton|Ta|Votre|Vos|Notre|Nos|Son|Sa|Ses|Leur|Ce|Cette|Ces|Je|Tu|Il|Elle|On|Nous|Vous|Ils|Elles|Et|Ou|Mais|Donc|Car|Ni|Si|Oui|Non|Merci|Bonjour|Bonsoir|Salut|Coucou|Cordialement|Bien|Bonne|Bon|Très|Tout|Tous|Toutes|Toute|Chère|Cher|Chers|Chères|Directeur|Directrice|Président|Présidente|Maire|Juge|Procureur|Procureure|Ministre|Préfet|Préfète|Recteur|Rectrice|Proviseur|Proviseure|Principal|Principale|Inspecteur|Inspectrice|Commissaire|Gendarme|Notaire|Huissier|Avocat|Avocate|Docteur|Docteure|Professeur|Professeure|Maître|Maîtresse|Conseiller|Conseillère|Responsable|Gestionnaire|Agent|Agente|Chef|Cheffe|Délégué|Déléguée|Secrétaire|Trésorier|Trésorière|Équipe|Service|Client|Cliente|Locataire|Propriétaire|Bailleur|Syndic|Collègue|Collègues|Ami|Amie|Amis|Voisin|Voisine|Dieu|Lundi|Mardi|Mercredi|Jeudi|Vendredi|Samedi|Dimanche|Janvier|Février|Mars|Avril|Mai|Juin|Juillet|Août|Septembre|Octobre|Novembre|Décembre|Objet|Réf|Tél|Tel|Fax|Email|Mail|Courriel|Adresse|Je|À|A|En|Au|Aux|Pour|Par|Avec|Sans|Sur|Sous|Chez|Dans|Depuis|Hier|Demain|Aujourd|Ici|Là|Voici|Voilà|SVP|Stp|Pourriez|Pouvez|Peux|Veuillez)$/;
// Last words of a role or department: never the end of a name.
const ROLE_LAST_FR = /^(?:SARL|SAS|SASU|SA|EURL|SCI|ASBL|Sàrl|Inc|Ltée|Service|Services|Direction|Département|Equipe|Équipe|Cabinet|Clinique|Hôpital|Agence|Mairie|Préfecture|Associés|Fils|Frères|Conseil|Groupe|Banque|Assurances|Mutuelle|Pharmacie|Lycée|Collège|École)$/;
const firstWord = (v) => v.split(/[ \t,]+/)[0].replace(/['’].*$/, '');
const okName = (v) => !NOT_NAME_FR.test(firstWord(v)) && !ROLE_LAST_FR.test(v.split(/[ \t]+/).pop());

// Relations and roles before a name ("ma fille Anaïs", "mon proprio, M. …").
const RELATION_FR = [
  'fils', 'fille', 'filles', 'enfant', 'enfants', 'bébé', 'mari', 'femme', 'épouse', 'époux', 'ex-femme', 'ex-mari', 'ex',
  'compagnon', 'compagne', 'conjoint', 'conjointe', 'concubin', 'concubine', 'partenaire', 'copain', 'copine', 'chéri', 'chérie',
  'fiancé', 'fiancée', 'mère', 'maman', 'père', 'papa', 'parents', 'frère', 'sœur', 'soeur', 'demi-frère', 'demi-sœur', 'demi-soeur',
  'grand-mère', 'grand-père', 'mamie', 'mamy', 'mémé', 'papi', 'papy', 'pépé', 'grands-parents', 'petit-fils', 'petite-fille',
  'beau-père', 'belle-mère', 'beau-frère', 'belle-sœur', 'belle-soeur', 'gendre', 'belle-fille', 'beau-fils', 'oncle', 'tante',
  'tata', 'tonton', 'neveu', 'nièce', 'cousin', 'cousine', 'parrain', 'marraine', 'filleul', 'filleule', 'ami', 'amie',
  'meilleur ami', 'meilleure amie', 'pote', 'voisin', 'voisine', 'voisins', 'collègue', 'collègues', 'coloc', 'colocataire',
  'manager', 'chef', 'cheffe', 'patron', 'patronne', 'supérieur', 'supérieure', 'responsable', 'directeur', 'directrice', 'DRH',
  'employeur', 'employée?', 'salariée?', 'stagiaire', 'apprenti', 'apprentie', 'assistante?', 'secrétaire', 'associée?',
  'propriétaire', 'proprio', 'bailleur', 'bailleresse', 'locataire', 'gardienne?', 'concierge', 'nounou', 'baby-sitter',
  'assistante maternelle', 'aide-soignante?', 'aide à domicile', 'infirmière?', 'médecin', 'médecin traitant', 'généraliste',
  'pédiatre', 'gynéco', 'dentiste', 'kiné', 'psy', 'psychologue', 'avocate?', 'notaire', 'comptable', 'conseillère?',
  'banquière?', 'agent', 'artisan', 'plombier', 'électricien', 'maîtresse', 'maître', 'instit', 'institutrice', 'instituteur',
  'professeure?', 'prof', 'élève', 'client', 'cliente', 'patient', 'patiente', 'chum', 'blonde',
].join('|');

// Labels before a name.
const NAME_LABEL_FR = either([
  'Nom', 'Prénom', 'Prénoms', 'Nom et prénom', 'Nom, prénom', 'Nom complet', "Nom d'usage", 'Nom de naissance', 'Nom de jeune fille',
  'Patient', 'Patiente', 'Assuré', 'Assurée', 'Assuré\\(e\\)', 'Locataire', 'Locataires', 'Bailleur', 'Bailleresse', 'Propriétaire',
  'Titulaire', 'Emprunteur', 'Emprunteuse', 'Co-emprunteur', 'Demandeur', 'Demanderesse', 'Client', 'Cliente', 'Salarié', 'Salariée',
  'Employé', 'Employée', 'Élève', 'Enfant', 'Responsable \\d', 'Responsable légal', 'Représentant légal', 'Parent', 'Père', 'Mère',
  'Médecin traitant', 'Médecin', 'Contact', "Personne à prévenir", 'Destinataire', 'Expéditeur', 'Expéditrice', 'Signataire', 'Signé',
  'Conjoint', 'Conjointe', 'Témoin', 'Défunt', 'Défunte', 'Bénéficiaire', 'Candidat', 'Candidate', 'Stagiaire', 'Intervenant',
  'Intervenante', 'Technicien', 'Conseiller', 'Conseillère', 'Interlocuteur', 'Gestionnaire', 'Rédacteur', 'Rédactrice', 'Présents',
  'Excusés', 'Excusé', 'Absents', 'Secrétaire de séance', 'Président de séance', 'Auteur', 'Vendeur', 'Vendeuse', 'Acheteur',
  'Acheteuse', 'Adhérent', 'Adhérente', 'Allocataire', 'Résident', 'Résidente', 'Hébergé', 'Hébergée', 'Usager', 'Bénévole',
].join('|'));

// Organisations: legal forms and the words that name a business or an institution.
const LEGAL_FR = 'SARL|SAS|SASU|SA|EURL|SCI|SNC|SCOP|SCM|SCP|SELARL|SELAS|GIE|EIRL|ASBL|SPRL|SRL|Sàrl|SàRL|Sarl|Inc\\.?|Ltée|ltée|S\\.A\\.|S\\.A\\.R\\.L\\.';
const ORG_HEAD_FR = 'Cabinet|Clinique|Hôpital|Centre hospitalier|Centre Hospitalier|CHU|CHR|CHRU|EHPAD|Ehpad|Lycée|Collège|École|Ecole|Haute École|Université|Institut|Groupe|Société|Entreprise|Établissements|Etablissements|Ets|Garage|Menuiserie|Boulangerie|Pâtisserie|Boucherie|Pharmacie|Laboratoire|Hôtel|Restaurant|Brasserie|Boutique|Agence|Résidence|Crèche|Association|Fondation|Fiduciaire|Imprimerie|Librairie|Transports|Peinture|Plomberie|Électricité|Electricité|Maçonnerie|Charpente|Couverture|Paysages|Pépinières|Laiterie|Fromagerie|Auto-école|Taxi|Ambulances|Pompes funèbres|Régie|Mutuelle|Banque|Caisse|Assurances|Immo|Immobilier|Syndic|Maison|Cinéma|Théâtre|Collectif|Coopérative|Horlogerie|Bijouterie|Optique|Fleuriste|Traiteur|Épicerie|Epicerie|Superette|Supérette';

// ---- Addresses --------------------------------------------------------------------

const STREET_TYPE_FR = 'rue|avenue|av\\.|ave\\.?|boulevard|bd|bld|bvd|place|pl\\.|chemin|ch\\.|allée|allee|impasse|imp\\.|quai|cours|route|rte|square|sq\\.|passage|villa|voie|rond-point|esplanade|promenade|parvis|faubourg|fbg|montée|résidence|cité|lotissement|hameau|sentier|ruelle|traverse|venelle|mail|carrefour|rang|chaussée|drève|clos|levée|ZA|ZI|ZAC|hent|straat|côte|côte|descente|corniche|domaine|parc';
const STREET_TYPE_CAP = STREET_TYPE_FR.split('|').map((w) => (/^[a-zé]/.test(w) ? `[${w[0].toUpperCase()}${w[0]}]${w.slice(1)}` : w)).join('|');
// A street's name after its type: "de la République", "des Acacias", "Paul-Bert", "d'Arcangues",
// "Saint-Ferréol", "du Moulin Neuf", "Jean-Jaurès".
const LINK_FR = String.raw`(?:de[ \t]+la|de[ \t]+l['’]|du|des|de|d['’]|la|le|les|l['’]|aux|à[ \t]+la|en)`;
const SNAME = String.raw`(?:(?:${LINK_FR})[ \t]*)?[\p{Lu}\d][\p{L}\p{N}'’.-]*(?:[ \t]+(?:(?:${LINK_FR})[ \t]*)?[\p{Lu}][\p{L}'’.-]*){0,4}`;
const HOUSE_FR = String.raw`\d{1,5}(?:[ \t]?(?:bis|ter|quater|[A-Da-d])(?![\p{L}]))?`;

/**
 * Adds the French findings.
 * @param {string} text
 * @param {Function} scan   patterns.js scan(re, kind, group, validate)
 * @param {Array} hits      the list scan() fills
 * @param {object} c        building blocks of patterns.js: { NAME, PARTICLES }
 */
function detectFrench(text, scan, hits, c) {
  const push = (start, end, kind, extra) => hits.push({ start, end, kind, source: 'pattern', ...extra });
  const before = (i, n = 40) => text.slice(Math.max(0, i - n), i);
  const after = (i, n = 40) => text.slice(i, i + n);
  // French particles: "de", "du", "d'", "de la", "le", "la", "des"
  const NAME_SEQ = String.raw`${c.NAME}(?:[ ](?:(?:${c.PARTICLES}|des)[ \t]+|d['’])?${c.NAME}){0,3}`;
  const CAPS = String.raw`[\p{Lu}][\p{Lu}'’]{1,40}(?:[- ][\p{Lu}][\p{Lu}'’]{1,40})?`;
  // "BLANC Henri", "ETCHEVERRY Jean-Paul", "Henri BLANC"
  const CAPS_NAME = String.raw`(?:${CAPS}[ \t]+${c.NAME}|${c.NAME}[ \t]+${CAPS})`;

  // ---- Numbers that identify someone ------------------------------------------
  // NIR (numéro de sécurité sociale): "1 76 03 59 350 412 65", "279046912345675", "2 95 12 2A 063 087 38".
  scan(/(?<![\p{L}\p{N}])[12378][ \t.]?\d{2}[ \t.]?\d{2}[ \t.]?(?:\d{2}|2[AB])[ \t.]?\d{3}[ \t.]?\d{3}[ \t.]?\d{2}(?![\p{L}\p{N}])/gu, 'ID', 0, nirValid);
  // NIR without its key after a label: "n° SS : 1 85 05 78 006 084".
  scan(/(?=\S)(?<=(?<![\p{L}])(?:NIR|N°[ \t]*SS|n°[ \t]*SS|[Nn]° de sécu(?:rité sociale)?|[Ss]écu(?:rité sociale)?)(?:[ \t]*[:#])?[ \t]*(?:(?:est|c['’]est)[ \t]+)?(?:le[ \t]+)?)[12][ \t.]?\d{2}[ \t.]?\d{2}[ \t.]?(?:\d{2}|2[AB])[ \t.]?\d{3}[ \t.]?\d{3}(?![\p{L}\p{N}]|[ \t.]?\d)/gu, 'ID');
  // SIRET (14 digits, Luhn) anywhere; SIREN (9 digits, Luhn) after a label.
  scan(/(?<![\p{L}\p{N}])\d{3}[ \t.]?\d{3}[ \t.]?\d{3}[ \t.]?\d{5}(?![\p{L}\p{N}])/gu, 'ID', 0, (v) => luhnOk(v.replace(/\D/g, '')));
  scan(/(?=\S)(?<=(?<![\p{L}])(?:SIREN|SIRET|RCS(?:[ \t]+[\p{Lu}][\p{L}-]{1,40}){0,4}|[Nn]° TVA(?: intracom(?:munautaire)?)?(?:[ \t]+FR[ \t]?\d{2})?|[Ii]mmatriculée? sous le n°)(?:[ \t]*[:#])?[ \t]*(?:n°[ \t]*)?)\d{3}[ \t.]?\d{3}[ \t.]?\d{3}(?:[ \t.]?\d{5})?(?![\p{L}\p{N}])/gu, 'ID');
  scan(/(?<![\p{L}\p{N}])FR[ \t]?\d{2}[ \t]?\d{3}[ \t]?\d{3}[ \t]?\d{3}(?![\p{L}\p{N}])/gu, 'ID', 0, (v) => luhnOk(v.replace(/\D/g, '').slice(2)));
  // Belgian national register number: 85.07.30-033.28; 11 digits after a label.
  scan(/(?<![\p{L}\p{N}])\d{2}[.]?\d{2}[.]?\d{2}[-. ]?\d{3}[-. ]?\d{2}(?![\p{L}\p{N}])/gu, 'ID', 0, (v, m) => {
    if (!belgianValid(v)) return false;
    if (/^\d{2}\.\d{2}\.\d{2}-\d{3}\.\d{2}$/.test(v)) return true;
    return /(?:national|NISS|NN|registre|rijksregister|INSZ)[^\n]{0,25}$/i.test(before(m.index, 40));
  });
  // Swiss AVS: 756.9876.5432.17
  scan(/(?<![\p{L}\p{N}])756[.\s]?\d{4}[.\s]?\d{4}[.\s]?\d{2}(?![\p{L}\p{N}])/gu, 'ID', 0, avsValid);
  // Luxembourg matricule: 13 digits (date of birth first).
  scan(/(?<![\p{L}\p{N}])(?:19|20)\d{2}[ \t]?\d{4}[ \t]?\d{3}[ \t]?\d{2}(?![\p{L}\p{N}])/gu, 'ID', 0, (v, m) => matriculeValid(v)
    || (/[Mm]atricule[^\n]{0,20}$/.test(before(m.index, 30)) && /^\d{13}$/.test(v.replace(/[ \t]/g, ''))));
  // Quebec: NAS (9 digits, Luhn) after its label; RAMQ card "GAGM 8562 1412".
  scan(/(?=\S)(?<=(?<![\p{L}])(?:NAS|[Nn]uméro d['’]assurance sociale|SIN)(?:[ \t]*[:#])?[ \t]*(?:(?:est|c['’]est)[ \t]+)?(?:le[ \t]+)?)\d{3}[ \t-]?\d{3}[ \t-]?\d{3}(?![\p{L}\p{N}])/gu, 'ID', 0, (v) => luhnOk(v.replace(/\D/g, '')));
  scan(/(?<![\p{L}\p{N}])[A-Z]{4}[ \t]?\d{4}[ \t]?\d{4}(?![\p{L}\p{N}])/gu, 'ID', 0, (v, m) => /RAMQ|[Aa]ssurance maladie|carte soleil/.test(before(m.index, 60)) || /^[A-Z]{4} \d{4} \d{4}$/.test(v) && Number(v.slice(7, 9)) % 50 <= 12);
  // French plates: AB-123-CD (no I, O, U; not SS, WW as a block); old ones 1234 AB 56.
  scan(/(?<![\p{L}\p{N}-])[A-HJ-NP-TV-Z]{2}[- ]\d{3}[- ][A-HJ-NP-TV-Z]{2}(?![\p{L}\p{N}-])/gu, 'ID', 0, (v) => /-/.test(v) || /(?:immatricul|plaque|véhicule|voiture)/i.test(text));
  // Belgian plates: 1-ABC-234.
  scan(/(?<![\p{L}\p{N}-])[1-9]-[A-Z]{3}-\d{3}(?![\p{L}\p{N}-])/gu, 'ID');

  // Numbers after a label: "n° allocataire : 3318472", "numéro fiscal 2107345981024", "contrat n° LOC-0045812",
  // "Avis n° 8912 4573 0016", "mon matricule est le …", "identifiant 4815162W".
  const VALUE = String.raw`((?:[A-Z]{1,5}[ -]?)?\d[\dA-Za-z/.-]*(?:[ ](?:\d[\dA-Z/.-]*))*|[A-Z][A-Z0-9/.'’-]*\d[A-Z0-9/.-]*)`;
  // Every optional word takes the blanks next to it along: a run of blanks is read in one way.
  const FILLER = String.raw`(?:[ \t]*[:#=])?[ \t]*(?:(?:est|était|c['’]est|sera)[ \t]+)?(?:(?:bien|toujours|donc)[ \t]+)?(?:(?:le|la|l['’])[ \t]*)?(?:(?:n°|nº|no\.?)[ \t]*)?`;
  const PHONE_LABEL = /(?:t[ée]l[ée]phone|t[ée]l\.?|portable|mobile|fixe|fax|joignable|appeler|rappeler|contacter|GSM|natel|cell(?:ulaire)?)/i;
  const takeId = (m, value) => {
    if (!value || value.length < 3 || value.length > 40 || !/\d/.test(value)) return;
    if (/^\d{1,2}[./-]\d{1,2}[./-]\d{2,4}$/.test(value) || /^(?:19|20)\d{2}$/.test(value) || /^\d{1,2}$/.test(value)) return;
    const start = m.index + m[0].length - value.length;
    let end = start + value.length;
    // money, sizes, durations, times: "facture de 1 480 €", "n° 3 de la liste", "15 h"
    if (/^[ \t]*(?:€|EUR|euros?|CHF|\$|%|ans?|mois|jours?|semaines?|h(?![\p{L}])|min|km|kg|m²|m2|kWh|personnes?|pièces?)/iu.test(after(end, 12))) return;
    while (end > start + 3 && /[.\-/]/.test(text[end - 1])) end--;
    push(start, end, 'ID');
  };
  for (const m of text.matchAll(new RegExp(String.raw`(?<![\p{L}])(?:[Nn][°º]|N[Oo][.]|[Nn]uméro|[Nn]umero|[Nn]um\.|[Rr]éf\.?|[Rr]éférence|[Rr]ef\.)((?:[ \t]+(?:d['’]|de[ \t]+|du[ \t]+|des[ \t]+)?[\p{L}'’]+){0,4}?)${FILLER}${VALUE}`, 'gu'))) {
    if (PHONE_LABEL.test(m[1])) continue;
    takeId(m, m[2]);
  }
  const ID_WORDS = either([
    'SIRET', 'SIREN', 'IPP', 'RPPS', 'ADELI', 'NIR', 'NISS', 'AVS', 'NAS', 'RAMQ', 'VIN', 'IBAN',
    'matricule', 'identifiant', 'identifiant fiscal', 'numéro fiscal', 'contrat', 'contrat habitation', 'police', 'commande', 'dossier',
    'facture', 'devis', 'ticket', 'colis', 'avis', 'PV', 'procès-verbal', 'prêt', 'permis', 'permis de conduire', 'passeport',
    "carte d'identité", 'CNI', 'carte vitale', 'carte de séjour', 'titre de séjour', 'adhérent', 'assuré', 'allocataire', 'client',
    'abonné', 'compte client', 'référence client', 'bail', 'sinistre', 'immatriculée?', 'immatriculation', 'plaque', 'véhicule',
    'voiture', 'compteur', 'PDL', 'PCE', 'badge', 'carte', 'carte étudiant', 'INE', 'numéro INE', 'code client', 'réservation',
    'billet', 'vol', 'mandat', 'convention', 'affaire', 'quittance', 'échéancier', 'demande', 'requête', 'plainte',
  ].join('|'));
  for (const m of text.matchAll(new RegExp(String.raw`(?<![\p{L}])(?:${ID_WORDS})(?![\p{L}])${FILLER}${VALUE}`, 'gu'))) {
    takeId(m, m[1]);
  }
  // Passport and identity card numbers in their own shape after their names: "passeport 19SN48213".
  scan(/(?=\S)(?<=(?<![\p{L}])(?:[Pp]asseport|CNI|[Cc]arte (?:nationale )?d['’]identité)(?:[ \t]+(?:n°|numéro))?(?:[ \t]*[:#])?[ \t]*)(?=[A-Z0-9]*\d)[A-Z0-9]{8,12}(?![\p{L}\p{N}])/gu, 'ID');

  // ---- Phones -----------------------------------------------------------------
  // Numbers without a leading 0 or + after a phone word: Luxembourg "621 123 456".
  scan(/(?=\S)(?<=(?<![\p{L}])(?:[Tt][ée]l(?:[ée]phone)?\.?|[Pp]ortable|GSM|[Mm]obile|[Ff]ixe)(?:[ \t]*[:.])?[ \t]*(?:(?:est|c['’]est)[ \t]+)?(?:le[ \t]+)?)[2-9]\d{2}[ .]?\d{3}[ .]?\d{3}(?![\p{L}\p{N}])/gu, 'PHONE');

  // ---- Postcodes and addresses --------------------------------------------------
  // Luxembourg "L-1741 Luxembourg", Switzerland "CH-1205 Genève", Belgium "B-4000 Liège".
  scan(/(?<![\p{L}\p{N}])(?:L|CH|B|F)-\d{4,5}[ \t]+[\p{Lu}][\p{L}'’-]+(?:[ \t-][\p{Lu}][\p{L}'’-]+){0,2}/gu, 'ADDRESS');
  // Belgian and Swiss "1000 Bruxelles", "1260 Nyon": four digits and a known place, at the start
  // of a line or after a comma.
  for (const m of text.matchAll(/(?=\S)(?<=(?:^|\n|,)[ \t]*)([1-9]\d{3})[ \t]+([\p{Lu}][\p{L}'’-]+(?:[ \t-](?:(?:sur|sous|en|lès|les|la|le|de)[ \t-])?[\p{Lu}][\p{L}'’-]+){0,2})(?![\p{L}\p{N}])/gu)) {
    const city = m[2];
    if (Number(m[1]) >= 1900 && Number(m[1]) <= 2099 && !/^\n?$/.test(before(m.index, 1))) continue; // a year
    if (placeClass(city, 'fr') < 0 && placeClass(city) < 0 && placeClass(city.split(/[ \t]/)[0], 'fr') < 0) continue;
    push(m.index, m.index + m[0].length, 'ADDRESS');
  }
  // Quebec: "H2H 1V4", "Montréal (Québec) H2H 1V4".
  // The city is looked up behind the code in a short window (a leading optional group would
  // backtrack badly on long runs of capitals and hyphens).
  for (const m of text.matchAll(/(?<![\p{L}\p{N}])[ABCEGHJ-NPRSTVXY]\d[ABCEGHJ-NPRSTV-Z][ \t]?\d[ABCEGHJ-NPRSTV-Z]\d(?![\p{L}\p{N}])/gu)) {
    const city = /(?:^|[^\p{L}\p{N}])([\p{Lu}][\p{L}'’]*(?:-[\p{L}'’]+){0,3}(?:[ \t][\p{Lu}][\p{L}'’]*(?:-[\p{L}'’]+){0,3}){0,2}[ \t]+\((?:Québec|QC|Qc|Ontario|ON)\)[ \t]+)$/u.exec(before(m.index, 70));
    if (!city && !/ /.test(m[0])) continue;
    const start = city ? m.index - city[1].length : m.index;
    push(start, m.index + m[0].length, 'ADDRESS');
  }
  // Number first: "12 bis rue de la Paix", "4520, avenue Papineau", "845, rue Saint-Jean, app. 3", "8 ZA du Moulin Neuf".
  // Types that are English or German words as well ("Place", "Route", "Square", "Mail") only in French sentences.
  const sharedType = /^(?:\d[^ \t]*,?[ \t]+)?(?:[Pp]lace|[Rr]oute|[Ss]quare|[Pp]romenade|[Vv]illa|[Mm]ail|[Dd]omaine|[Pp]arc|[Cc]los|[Cc]ours|[Pp]assage|[Ee]splanade|[Rr]ang|[Cc]ôte|[Cc]ité|[Rr]ésidence|[Hh]ameau|[Ll]otissement|[Vv]oie|[Cc]arrefour|[Hh]ent|[Ss]traat|ZA|ZI|ZAC|[Ff]bg|[Ss]q\.|[Pp]l\.|[Cc]h\.|[Aa]v\.|[Aa]ve\.?|[Bb]d|[Bb]ld|[Bb]vd|[Rr]te|[Ii]mp\.)(?![\p{L}])/u;
  const frenchHere = (i) => { const l = languageAt(text, i); return l === 'fr' || l === 'es'; };
  scan(new RegExp(String.raw`(?<![\p{L}\p{N},./-])${HOUSE_FR},?[ \t]+(?:${STREET_TYPE_CAP})(?![\p{L}])[ \t]+${SNAME}(?:,?[ \t]+(?:app\.?|appt\.?|appartement|bât\.?|bâtiment|porte|esc\.?|escalier|étage)[ \t]*[\dA-Z]{1,4})?`, 'gu'), 'ADDRESS', 0,
    (v, m) => !sharedType.test(v) || frenchHere(m.index));
  // Name first (Belgium, Switzerland, Luxembourg): "Rue de la Loi 16", "Chaussée de Waterloo 512", "Avenue Louise 54 bte 3".
  scan(new RegExp(String.raw`(?<![\p{L}\p{N}])(?:${STREET_TYPE_CAP})(?![\p{L}])[ \t]+${SNAME}[ \t]+\d{1,4}[a-zA-Z]?(?:[ \t]*(?:bte|boîte|bus|/)[ \t.]*\d{1,4})?(?![\p{L}\p{N}]|[.,]\d)`, 'gu'), 'ADDRESS', 0,
    (v, m) => (!sharedType.test(v) || frenchHere(m.index)) && !/^[\p{Ll}]/u.test(v)
      && (!/^[ \t]*\d/.test(after(m.index + v.length, 2)) || /^,/.test(after(m.index + v.length, 1))));
  // "Lieu-dit La Croix du Breuil", "ZI des Fourches", "La Grange Neuve" (a farm on an address line).
  scan(new RegExp(String.raw`(?<![\p{L}\p{N}])(?:[Ll]ieu-dit|[Ll]ieudit|ZI|ZA|ZAC|[Zz]one (?:industrielle|artisanale|d['’]activités?))[ \t]+${SNAME}`, 'gu'), 'ADDRESS');
  // After "demeurant", "domicilié(e)", "adresse :", "habite :": a street even without a type.
  scan(new RegExp(String.raw`(?=\S)(?<=(?<![\p{L}])(?:[Dd]emeurant(?:[ \t]+au)?|[Dd]omicilié(?:e|s|es)?(?:[ \t]+au)?|[Aa]dresse[ \t]*:|[Hh]abite[ \t]*:|[Dd]omicile[ \t]*:|[Rr]ésidant(?:[ \t]+au)?)[ \t]*)${HOUSE_FR},?[ \t]+${SNAME}`, 'gu'), 'ADDRESS');

  // ---- Dates --------------------------------------------------------------------
  scan(new RegExp(String.raw`(?<![\p{L}\p{N}])${DATE_FR}(?![\p{L}\p{N}])`, 'gu'), 'DATE', 0,
    (v, m) => !/[€$]$/.test(before(m.index, 1)) && !/^[ \t]*(?:€|euros?)/.test(after(m.index + v.length, 8)));
  // Birth dates: replaced even with "Datum" off: "né le 3 mai 1985", "née le 05/11/2001", "Date de naissance : …".
  const BIRTH = new RegExp(String.raw`(?<![\p{L}])(?:[Nn]é(?:e|\(e\))?|[Nn]ée?s|[Dd]ate de naissance|[Dd]ate de naiss\.|DDN|[Nn]aissance|[Nn]é\(e\))(?:[ \t]*(?:le|:|,))?[ \t]*(${DATE_FR}|${NUMERIC_DATE})(?![\p{L}\p{N}])`, 'gu');
  for (const m of text.matchAll(BIRTH)) {
    const value = m[1];
    const start = m.index + m[0].length - value.length;
    const same = hits.find((h) => h.kind === 'DATE' && h.start <= start && h.end >= start + value.length);
    if (same) same.birth = true;
    else push(start, start + value.length, 'DATE', { birth: true });
  }

  // ---- Names ----------------------------------------------------------------------
  // Titles: "Mme Françoise Leclercq", "M. ETCHEVERRY Jean-Paul", "Dr P. Garnier", "Maître Duval", "M. et Mme Lambert".
  for (const m of text.matchAll(new RegExp(String.raw`(?<![\p{L}])${TITLE_FR}(?![\p{L}])(?:[ \t]+(?:et|&)[ \t]+${TITLE_FR})?[ \t]+((?:\p{Lu}\.[ \t]*)?(?:${CAPS_NAME}|${NAME_SEQ}|${CAPS}))`, 'gu'))) {
    const v = m[1];
    if (!okName(v) || /^(?:CHU|SARL|SAS|EHPAD|CAF|CPAM|DRH|RH|PDG|SNCF)$/.test(v)) continue;
    if (/^\p{Lu}{2,}$/u.test(v) && v.length < 3) continue;
    // "Me", "Dr", "Pr", "M." are English or German words or titles too: there the other rules decide.
    const lang = languageAt(text, m.index);
    if ((lang === 'en' || lang === 'de') && !/^(?:Mme|Mmes|Mlle|Mlles|Madame|Monsieur|Mademoiselle|Maître)/.test(m[0])) continue;
    const start = m.index + m[0].length - v.length;
    push(start, start + v.length, 'PERSON');
  }
  // Self-introductions: "je m'appelle Inès Haddad", "je suis Samia Kaci", "moi c'est Ludo", "je soussigné(e) …".
  for (const m of text.matchAll(new RegExp(String.raw`(?<![\p{L}])(?:[Jj]e m['’]appelle|[Jj]e me nomme|[Mm]on nom est|[Mm]on prénom est|[Mm]oi,? c['’]est|[Jj]e suis|[Jj]e soussignée?|[Jj]e soussigné\(e\)|[Ss]oussignée?|[Ii]ci)(?:[ \t]+(?:maintenant|bien|donc))?[ \t]+(?:${TITLE_FR}[ \t]+)?(${CAPS_NAME}|${NAME_SEQ}|[\p{Ll}]+[ \t]+[\p{Ll}]+(?=,))`, 'gu'))) {
    const v = m[1];
    if (!okName(v)) continue;
    const intro = m[0].slice(0, m[0].length - v.length);
    // "je suis Française", "je suis Ingénieure": one capitalised word after "je suis" needs a name
    // shape (a first name list decides elsewhere); "ici" only before a comma ("Ici Lucie, …").
    if (/[Jj]e suis/.test(intro) && !/[ \t]/.test(v)) continue;
    if (/^[Ii]ci/.test(intro) && !/^[ \t]*,/.test(after(m.index + m[0].length, 2))) continue;
    // lower case only after "je soussigné(e)"
    if (/^\p{Ll}/u.test(v) && !/soussign/.test(intro)) continue;
    const start = m.index + m[0].length - v.length;
    push(start, start + v.length, 'PERSON');
  }
  // Relations: "ma fille Anaïs", "mon proprio, M. Charles Mercier", "ma belle-mère, Simone", "mon fils s'appelle Gaspard".
  for (const m of text.matchAll(new RegExp(String.raw`(?<![\p{L}])(?:[Mm]on|[Mm]a|[Mm]es|[Nn]otre|[Nn]os|[Ss]on|[Ss]a|[Ss]es|[Ll]eur|[Tt]on|[Tt]a|[Vv]otre|[Ll]e|[Ll]a)[ \t]+(?:(?:petite?|grande?|jeune|cher|chère|nouvelle?|ancienne?|futur|future|ex-|meilleure?)[ \t-]?)?(?:${RELATION_FR})(?:[ \t]+(?:s['’]appelle|se nomme|qui s['’]appelle))?[ \t]*,?[ \t]+(?:${TITLE_FR}[ \t]+)?(${CAPS_NAME}|${NAME_SEQ})`, 'gu'))) {
    const v = m[1];
    if (!okName(v) || /^(?:Est|Va|A|Ai|Fait|Me|Ne|Te|Se|Lui|Leur|Habite|Vit|Travaille|Doit|Veut|Peut|Sera|Était)$/.test(firstWord(v))) continue;
    const lang = languageAt(text, m.index);
    if (lang === 'en' || lang === 'de') continue;
    const start = m.index + m[0].length - v.length;
    push(start, start + v.length, 'PERSON');
  }
  // Greetings: "Bonjour Madame Ferreira,", "Chère Annie,", "Coucou Annie !", "salut Damien".
  scan(new RegExp(String.raw`(?<![\p{L}])(?:[Bb]onjour|[Bb]onsoir|[Ss]alut|[Cc]oucou|[Cc]her|[Cc]hère|[Cc]hers|[Cc]hères|[Mm]erci|[Bb]ravo|[Ff]élicitations|[Jj]oyeux anniversaire)[ \t]+(?:${TITLE_FR}[ \t]+)?(${CAPS_NAME}|${NAME_SEQ}|${CAPS})(?=[ \t]*(?:[,!:\n]|$|et[ \t]+\p{Lu}))`, 'gu'), 'PERSON', 1,
    (v, m) => okName(v) && !/^(?:Tous|Toutes|Tout|Collègues|Amis|Parents|Voisins|Équipe|Docteur|Maître|Confrère|Consœur|Consoeur|Client|Cliente|Ami|Amie)$/.test(v)
      && (!/^[Mm]erci/.test(m[0]) || languageAt(text, m.index) === 'fr'));
  // Sign-offs: "Cordialement,\nSylvie Dumont", "Bisous,\nJosiane", "Bien à vous,\nDr Alain Desmarais".
  scan(new RegExp(String.raw`(?:^|\n)[ \t]*(?:(?:Bien |Très )?[Cc]ordialement|Bien à (?:vous|toi)|Bien amicalement|Amicalement|Amitiés|Bisous|Bises|Grosses bises|Je t['’]embrasse|Merci(?: d['’]avance| encore| beaucoup)?|Bonne (?:journée|soirée|fin de journée)|Salutations(?: distinguées)?|Sincères salutations|Respectueusement|À (?:bientôt|demain|plus)|A\+|Bien confraternellement|Confraternellement|Meilleures salutations|Avec mes (?:remerciements|salutations)|Signé)(?:[ \t]*[,.!])?[ \t]*\n(?:[ \t]*\n)?[ \t]*(?:${TITLE_FR}[ \t]+)?((?:\p{Lu}\.[ \t]*)?(?:${CAPS_NAME}|${NAME_SEQ}|${CAPS}(?:[ \t]+${CAPS})?))(?=[ \t]*(?:\n|$|,|–|-))`, 'gu'), 'PERSON', 1, okName);
  // Labels: "Locataire : Mlle Manon Giraud", "enfant : Jade Morvan", "Nom : DUPONT", "Patient : M. BLANC Henri".
  for (const m of text.matchAll(new RegExp(String.raw`(?<![\p{L}])(?:${NAME_LABEL_FR})[ \t]*:[ \t]*(?:${TITLE_FR}[ \t]+)?((?:\p{Lu}\.[ \t]*)?(?:${CAPS_NAME}|${NAME_SEQ}|${CAPS}(?:[ \t]+${CAPS})?))`, 'gu'))) {
    const v = m[1];
    if (!okName(v)) continue;
    const start = m.index + m[0].length - v.length;
    push(start, start + v.length, 'PERSON');
  }
  // E-mail headers: "De : Arnaud Lefebvre <…>", "À : Céline Morel <…>".
  scan(new RegExp(String.raw`(?<![\p{L}])(?:De|À|A|Cc|Cci|Répondre à)[ \t]*:[ \t]*"?(${NAME_SEQ})"?[ \t]*<`, 'gu'), 'PERSON', 1, okName);
  // "Le 3 nov. 2025 à 17:40, Céline Morel a écrit :"
  scan(new RegExp(String.raw`(?<![\p{L}\p{N}])(${NAME_SEQ})(?=[ \t]+a écrit[ \t]*:)`, 'gu'), 'PERSON', 1, okName);
  // Maiden names and the name of the deceased: "née Vidal", "épouse Martin", "veuve Durand".
  scan(new RegExp(String.raw`(?<![\p{L}])(?:née|épouse|veuve|divorcée)[ \t]+(${c.NAME}|${CAPS})(?![\p{L}])`, 'gu'), 'PERSON', 1,
    (v) => okName(v) && !/^(?:Le|La)$/.test(v));
  // "au nom de Paul Weis", "le nom Pierre-Alain Favre", "de la part de …", "à l'attention de …", "chez les Hamidi".
  scan(new RegExp(String.raw`(?<![\p{L}])(?:au nom de|le nom(?: de)?|de la part de|à l['’]attention de|pour le compte de|les|chez les)[ \t]+(?:${TITLE_FR}[ \t]+)?(${CAPS_NAME}|${NAME_SEQ})`, 'gu'), 'PERSON', 1,
    (v, m) => okName(v) && (!/^les|^chez les/i.test(m[0]) || /(?:voisins?|famille)[^\n]{0,25}$/i.test(before(m.index, 30))));
  // A name and "né(e) le": "Christian Labbé, né le …", "Hamza Ouali, né le …".
  scan(new RegExp(String.raw`(?<![\p{L}\p{N}])(${NAME_SEQ}|${CAPS_NAME})(?=,?[ \t]+n[ée]e?(?:\(e\))?[ \t]+(?:le|à|en)[ \t])`, 'gu'), 'PERSON', 1,
    (v) => okName(v) && /[ \t]/.test(v));

  // ---- Organisations ---------------------------------------------------------------
  const ORG_WORDS = String.raw`(?:[\p{Lu}][\p{L}\p{N}&.'’-]{0,40}[ \t]+(?:(?:de|du|des|d['’]|de la|et|&|la|le|les|l['’])[ \t]*)?){0,4}[\p{Lu}][\p{L}\p{N}&.'’-]{0,40}`;
  // Words before the name that are not part of it: articles, "Facture de", "Devis du" …
  const LEAD = /^(?:(?:Le|La|Les|L|Un|Une|Des|Mon|Ma|Mes|Notre|Nos|Votre|Vos|Son|Sa|Leur|Chez|Pour|Avec|Par|Dans|Entre|Et|Bonjour|Madame|Monsieur|Objet|Cher|Chère|(?:Facture|Devis|Contrat|Courrier|Lettre|Relance|Bon de commande|Avoir|Commande|Réclamation|Attestation)(?:[ \t]+(?:de|du|des|d['’]))?)[ \t]+)+/;
  const orgPush = (start, v, extra) => {
    const lead = LEAD.exec(v);
    if (lead) { start += lead[0].length; v = v.slice(lead[0].length); }
    v = v.replace(/[.]+$/, (dots) => (/\p{Lu}\.$/u.test(v) && dots.length === 1 ? dots : ''));
    if (!/^[\p{Lu}\d]/u.test(v) || v.length < 3 || new RegExp(String.raw`^(?:${LEGAL_FR})$`).test(v)) return;
    push(start, start + v.length, 'ORG', extra);
  };
  // Legal form after the name: "Transports Gautier SAS", "Électricité Morvan SARL", "Horlogerie Jaquet SA".
  for (const m of text.matchAll(new RegExp(String.raw`(?<![\p{L}\p{N}])${ORG_WORDS}[ \t]+(?:${LEGAL_FR})(?![\p{L}\p{N}])`, 'gu'))) {
    orgPush(m.index, m[0]);
  }
  // Legal form first: "SCI Les Tilleuls de Gerland", "ASBL Les Amis du Parc" (with the form, the article stays).
  for (const m of text.matchAll(new RegExp(String.raw`(?<![\p{L}\p{N}])(?:SCI|SARL|SAS|EURL|ASBL|SCOP|GIE)[ \t]+(${ORG_WORDS})`, 'gu'))) {
    const v = m[0].replace(/[.]+$/, '');
    push(m.index, m.index + v.length, 'ORG');
  }
  // A business or an institution named by its kind: "Garage Delpech", "Cabinet Barre & Associés",
  // "Hôtel Les Mouettes", "CHU de Rennes", "Clinique de l'Anjou", "Menuiserie Arnaud & Fils".
  for (const m of text.matchAll(new RegExp(String.raw`(?<![\p{L}\p{N}])(?:${ORG_HEAD_FR})(?![\p{L}])(?:[ \t]+(?:de[ \t]+la|de[ \t]+l['’]|du|des|de|d['’]|l['’])?[ \t]*(?:[\p{Lu}\d][\p{L}\p{N}'’.-]*)){1,4}(?:[ \t]*(?:&|et)[ \t]*(?:Fils|Associés|Associées|Cie|Co|Frères|Filles|[\p{Lu}][\p{L}'’-]+))?`, 'gu'))) {
    const v = m[0];
    if (languageAt(text, m.index) === 'de') continue;
    // "Centre de Lyon", "Groupe A", "Collège Saint-…" stay when the rest is a known place only
    // ("Hôpital de Lyon" is an organisation all the same).
    if (/^(?:Centre|Maison|Office|Club|Studio|Salon|Domaine|Château|Ferme|Caisse|Banque|Cave|Atelier)[ \t]+(?:de|du|des|d['’])/.test(v) && v.split(/[ \t]+/).length <= 3) continue;
    if (/^(?:Groupe|Office|Centre|Club|Studio|Salon|Atelier)[ \t]+[A-Z\d]$/.test(v)) continue;
    push(m.index, m.index + v.length, 'ORG', { weak: true });
  }
  // School and the like in lower case: "l'école Paul-Éluard", "au collège Saint-Exupéry", "le lycée Victor-Grignard".
  // The name stops before "de <place>" ("le collège Paul-Éluard de Vierzon": the place is its own finding).
  for (const m of text.matchAll(/(?=\S)(?<=(?<![\p{L}])(?:école|collège|lycée|crèche|clinique|résidence|EHPAD|maternité|garage|cabinet|agence|boutique|société|entreprise|association|traiteur|syndic|copro|régie|mutuelle|banque|caisse|assureur|employeur|magasin|supermarché|hôtel|restaurant)[ \t]+)(?:[\p{Lu}][\p{L}'’-]+(?:\.(?=[\p{L}]))?)+(?:[ \t]+(?:(?:de|du|des|d['’]|la|le|les)[ \t]*)?[\p{Lu}][\p{L}'’-]+){0,3}/gu)) {
    let v = m[0];
    if (NOT_NAME_FR.test(firstWord(v)) || /^(?:Lyon|Paris)$/.test(v) || languageAt(text, m.index) !== 'fr') continue;
    const place = /[ \t]+(?:de|d['’])[ \t]*([\p{Lu}][\p{L}'’-]+)$/u.exec(v);
    if (place && placeClass(place[1], 'fr') >= 0) v = v.slice(0, place.index);
    push(m.index, m.index + v.length, 'ORG');
  }
  // An employer: "je travaille chez Airbus", "je rejoins Aérolis", "mon employeur Groupe Valdor".
  for (const m of text.matchAll(new RegExp(String.raw`(?<![\p{L}])(?:travaille(?:r|s|nt)?|bosse|bossé|bossais|travaillé|travaillais|employée?|salariée?|embauchée?|stage|alternance|CDI|CDD|intérim|rejoins|rejoindre|rejoint|(?:mon|son|notre|leur)[ \t]+employeur)[ \t]+(?:(?:au|à|chez|pour|à la|à l['’]|dans|comme \p{Ll}+ chez)[ \t]*)?(${ORG_WORDS})`, 'gu'))) {
    const v = m[1];
    if (NOT_NAME_FR.test(firstWord(v)) || placeClass(v, 'fr') >= 0 || placeClass(v) >= 0) continue;
    if (languageAt(text, m.index) !== 'fr') continue;
    orgPush(m.index + m[0].length - v.length, v, { weak: true });
  }

  // ---- Secrets ----------------------------------------------------------------------
  // "le code du portail c'est A2023", "le code de l'alarme : 2486", "digicode 3307B", "mot de passe Ouest-2025!".
  // A bare "code" needs "c'est", "est", ":" … and a French sentence ("Code: 1234" in German stays to the German rules).
  const secretOk = (v) => (/\d/.test(v) && !/^\d{1,2}[./-]\d{1,2}[./-]\d{2,4}$/.test(v) && !/^(?:19|20)\d{2}$/.test(v) && !/^\d{5}$/.test(v))
    || (/[!?@$%&_*#]/.test(v) && /[\p{L}\p{N}]/u.test(v));
  const SECRET_VALUE = String.raw`(?:(?:bien|toujours|maintenant|encore)[ \t]+)?(?:le[ \t]+)?[«"“]?[ \t]*([0-9A-Za-z*#][0-9A-Za-z*#!?@$%&_.+-]{1,29}[0-9A-Za-z*#!?@$%&_+-])(?![\p{L}\p{N}])`;
  scan(new RegExp(String.raw`(?<![\p{L}])(?:[Dd]igicode|[Cc]ode[ \t]+(?:secret|PIN|pin|d['’]accès|d['’]entrée|confidentiel|wifi|wi-fi|de (?:la |l['’])?(?:porte|portail|alarme|immeuble|entrée|garage|cadenas|boîte à clés?|coffre|carte|interphone|local(?: [\p{Ll}]+)?|grille|barrière)|du (?:portail|local(?: [\p{Ll}]+)?|garage|coffre|cadenas|bâtiment|digicode|wifi|wi-fi|téléphone|portable|bip))|[Mm]ot de passe|[Mm]dp|MDP|[Cc]ode PIN)(?:[ \t]+(?:[Ww]i-?[Ff]i|WIFI|[Ww]ifi|de la box|du wifi|du Wi-Fi|de la session|du compte|de l['’]ordi(?:nateur)?))?(?:[ \t]+(?:de|du|de la|des)[ \t]+[\p{Ll}]+){0,2}(?:[ \t]*(?:[:=]|est|c['’]est|passe à|sera|devient))?[ \t]*${SECRET_VALUE}`, 'gu'), 'SECRET', 1, secretOk);
  scan(new RegExp(String.raw`(?<![\p{L}])[Cc]ode[ \t]*(?:[:=]|est|c['’]est|passe à|sera|devient)[ \t]*${SECRET_VALUE}`, 'gu'), 'SECRET', 1,
    (v, m) => secretOk(v) && languageAt(text, m.index) === 'fr');

  // ---- Clean-up ----------------------------------------------------------------------
  // A German "PLZ Ort" finding that took a French street word along ("75011 Paris Rue …") stays as it is;
  // a found address never starts with a label.
  // A SIRET passes the card check too (14 digits, Luhn): written "732 820 006 00003" or after "SIRET" it is an ID.
  for (const h of hits) {
    if (h.kind !== 'CARD') continue;
    const v = text.slice(h.start, h.end);
    if (v.replace(/\D/g, '').length === 14 && (/^\d{3} \d{3} \d{3} \d{5}$/.test(v) || /SIRE[NT][^\n]{0,25}$/.test(before(h.start, 30)))) h.kind = 'ID';
  }
  for (const h of hits) {
    if (h.kind !== 'ADDRESS') continue;
    const lead = /^(?:(?:Adresse|Domicile|Demeurant|Domiciliée?|Logement|Lieu|Siège|Habite|au|à)(?:[ \t]*:)?[ \t]+)+(?=[\p{Lu}\d])/u.exec(text.slice(h.start, h.end));
    if (lead && h.start + lead[0].length < h.end) h.start += lead[0].length;
  }
}

module.exports = { detectFrench, nirValid, belgianValid, avsValid, matriculeValid, luhnOk, MONTHS_FR, DATE_FR };
