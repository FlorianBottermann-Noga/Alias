'use strict';

// Which language a sentence is written in: German, English, French or
// Spanish, told by function words. Detection runs in every language at once
// (there is no language setting for it); the language of a sentence only
// decides which place lists, stop words and name rules fit there. Pure
// functions, no Electron: covered by test/language.test.js.

/** The line or sentence of text around index at (at most 400 characters each way). */
// A full stop after a title or an initial ("M. Durand", "Sra. López") ends no sentence.
const ABBREVIATION = /(?<![\p{L}])(?:\p{Lu}|Mme|Mmes|Mlle|Dr|Dra|Pr|Sr|Sra|Srta|Sres|Dña|Mr|Mrs|Ms|Prof)$/u;
const ends = (text, i) => {
  const c = text[i];
  if (c === '!' || c === '?' || c === '\n') return true;
  return c === '.' && !ABBREVIATION.test(text.slice(Math.max(0, i - 5), i));
};

function sentenceAround(text, at) {
  let s = at;
  const min = Math.max(0, at - 400);
  const max = Math.min(text.length, at + 400);
  while (s > min && !ends(text, s - 1)) s--;
  let e = at;
  while (e < max && !ends(text, e)) e++;
  return text.slice(s, e);
}

// A German sentence (function words that English does not have).
const GERMAN_WORDS = /(?<![\p{L}])(?:der|das|und|ist|nicht|ich|wir|mit|für|fuer|auf|eine?|einen|einem|dem|sie|wohne|wohnt|habe|sind|wird|oder|aber|auch|noch|mein|meine|meiner|bei|zum|zur|vom|ein|nach|aus|wie|kann|bitte|schon|sehr|seit|über)(?![\p{L}])/iu;
const GERMAN_ALL = new RegExp(GERMAN_WORDS.source, 'giu');
const germanAt = (text, at) => GERMAN_WORDS.test(sentenceAround(text, at));

// Function words only one of the languages has. Words two of them share
// ("de", "la", "le", "que", "en", "se", "me", "no", "un", "a", "entre", "nos")
// and words English has too ("pour", "son", "sin", "al", "née") are left out.
const FRENCH_WORDS = /(?<![\p{L}])(?:je|il|elle|ils|elles|nous|vous|est|sont|suis|êtes|sommes|avons|avez|ont|était|été|avec|dans|sur|chez|les|des|du|au|aux|une|mon|mes|ton|tes|ses|votre|notre|leur|leurs|qui|pas|ne|ce|cette|ces|et|ou|mais|où|à|très|aussi|depuis|après|bonjour|bonsoir|merci|madame|monsieur|cordialement|peux|veux|pouvez|voulez|fais|faire|écris|rédige|corrige|reformule|habite|domicilié|domiciliée)(?![\p{L}])|(?<![\p{L}])(?:[jldmnstc]|qu)['’](?=\p{L})/giu;
const SPANISH_WORDS = /(?<![\p{L}])(?:el|los|las|y|es|estoy|soy|está|están|estás|eres|somos|tengo|tiene|tienes|tenemos|con|para|por|una|unos|unas|del|mi|mis|tus|su|sus|muy|pero|como|cómo|qué|cuál|dónde|cuando|cuándo|porque|también|yo|usted|ustedes|nosotros|ella|ellos|ellas|este|esta|estos|estas|eso|esto|hola|gracias|atentamente|saludos|estimado|estimada|querido|querida|besos|abrazos|vivo|vive|puedes|quiero|ayúdame|escribe|redacta|necesito|hace|desde|hasta|sobre|nacido|nacida|calle|señor|señora|estimado|estimada|atentamente|saludos)(?![\p{L}])/giu;
const ENGLISH_WORDS = /(?<![\p{L}])(?:the|and|is|are|was|were|of|to|you|for|with|my|your|it|this|that|have|has|at|be|will|can|please|we|our|from|not|but|if|i|he|she|they|his|her|their)(?![\p{L}])/giu;

const count = (s, re) => (s.match(re) || []).length;

/**
 * 'fr', 'es', 'en' or '' by the function words of a piece of text; min is
 * the number of French or Spanish words needed (a line with one "du" is no
 * French sentence yet). English wins ties.
 */
function romanceOf(s, min = 1) {
  const fr = count(s, FRENCH_WORDS);
  const es = count(s, SPANISH_WORDS);
  const en = count(s, ENGLISH_WORDS);
  if (fr >= min && fr > es && fr > en) return 'fr';
  if (es >= min && es > fr && es > en) return 'es';
  return en ? 'en' : '';
}

let cached = { text: null, lang: '' };
/** 'fr' or 'es' if a text is mostly French or Spanish, else ''. */
function textRomance(text) {
  if (cached.text === text) return cached.lang;
  const sample = text.length > 20000 ? text.slice(0, 20000) : text;
  const lang = romanceOf(sample, 2);
  cached = { text, lang: lang === 'fr' || lang === 'es' ? lang : '' };
  return cached.lang;
}

/**
 * Language of the sentence around index at: 'de', 'fr', 'es' or 'en'.
 * German as germanAt, unless the sentence is plainly French or Spanish
 * with at most one German-looking word ("¿me das tu número?"). A sentence
 * without clear words follows the whole text if that is French or Spanish
 * ("Nantes, le 3 mars 2025" in a French letter), else it counts as English.
 */
function languageAt(text, at) {
  const s = sentenceAround(text, at);
  const own = romanceOf(s, 2);
  if (GERMAN_WORDS.test(s)) {
    if ((own === 'fr' || own === 'es') && count(s, GERMAN_ALL) <= 1
      && Math.max(count(s, FRENCH_WORDS), count(s, SPANISH_WORDS)) >= 4) return own;
    return 'de';
  }
  if (own) return own;
  // One French or Spanish word only ("Vivo en Sevilla", "Name: Jean du
  // Pont"): it counts if the text as a whole leans that way too.
  const weak = romanceOf(s, 1);
  if ((weak === 'fr' || weak === 'es') && (textRomance(text) === weak || textLean(text) === weak)) return weak;
  return textRomance(text) || 'en';
}

let leaned = { text: null, lang: '' };
/** Like textRomance with a single word enough (short texts). */
function textLean(text) {
  if (leaned.text !== text) leaned = { text, lang: romanceOf(text.length > 20000 ? text.slice(0, 20000) : text, 1) };
  return leaned.lang;
}

const frenchAt = (text, at) => languageAt(text, at) === 'fr';
const spanishAt = (text, at) => languageAt(text, at) === 'es';
/** A French or Spanish sentence (the English rules leave it alone). */
const romanceAt = (text, at) => { const l = languageAt(text, at); return l === 'fr' || l === 'es'; };

module.exports = { sentenceAround, germanAt, languageAt, frenchAt, spanishAt, romanceAt, textRomance, textLean };
