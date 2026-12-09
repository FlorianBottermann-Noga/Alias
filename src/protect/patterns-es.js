'use strict';

// Spanish rule-based findings (Spain). Called by patterns.detectPatterns for
// every text, next to the German, English and French rules: there is no
// language setting, and mixed texts are common. Pure functions, no Electron:
// covered by test/patterns-es.test.js and measured by scripts/eval.js
// (test/corpus/es*.txt).
//
// Numbers are checked as far as their form allows (DNI and NIE letter mod 23,
// CIF control character, NSS mod 97); weaker shapes only after a label
// ("nº", "número de …", "expediente", "póliza").

const { placeClass } = require('./places');
const { languageAt } = require('./language');

const MONTHS_ES = 'enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre';
const MONTH_ES = MONTHS_ES.split('|').map((w) => `[${w[0].toUpperCase()}${w[0]}]${w.slice(1)}`).join('|');
const WEEKDAY_ES = '[Ll]unes|[Mm]artes|[Mm]iércoles|[Mm]iercoles|[Jj]ueves|[Vv]iernes|[Ss]ábado|[Ss]abado|[Dd]omingo';
const YEAR = String.raw`(?:19|20)\d{2}`;
// "3 de mayo de 1985", "el 3 de marzo", "1º de enero", "marzo de 2024"
const DATE_ES = String.raw`(?:(?:${WEEKDAY_ES}),?[ \t]+)?(?:[1-9]|[12]\d|3[01])º?[ \t]+de[ \t]+(?:${MONTH_ES})(?:[ \t]+(?:de|del)[ \t]+${YEAR})?|(?:${MONTH_ES})[ \t]+(?:de|del)[ \t]+${YEAR}`;
const NUMERIC_DATE = String.raw`\d{1,2}[/.-]\d{1,2}[/.-](?:${YEAR}|\d{2})`;

/** First letter in both cases: "Nombre" → "[Nn]ombre", plus the label in capitals ("VENDEDOR"). */
const either = (words) => words.split('|').flatMap((w) => {
  const c = w[0];
  const cased = /\p{L}/u.test(c) && c.toLowerCase() !== c.toUpperCase() ? `[${c.toUpperCase()}${c.toLowerCase()}]${w.slice(1)}` : w;
  return /\\/.test(w) ? [cased] : [cased, w.toUpperCase()];
}).join('|');

// ---- Check digits ---------------------------------------------------------------

const DNI_LETTERS = 'TRWAGMYFPDXBNJZSQVHLCKE';
/** DNI (8 digits + letter) or NIE (X/Y/Z + 7 digits + letter): letter = number mod 23. */
function dniValid(v) {
  const s = v.replace(/[ .-]/g, '').toUpperCase();
  const m = /^([XYZ]?)(\d{7,8})([A-Z])$/.exec(s);
  if (!m) return false;
  if (m[1] ? m[2].length !== 7 : m[2].length !== 8) return false;
  const n = Number(`${m[1] ? 'XYZ'.indexOf(m[1]) : ''}${m[2]}`);
  return DNI_LETTERS[n % 23] === m[3];
}

/** CIF / NIF of a company: letter + 7 digits + control (digit or letter). */
function cifValid(v) {
  const s = v.replace(/[ .-]/g, '').toUpperCase();
  const m = /^([ABCDEFGHJNPQRSUVW])(\d{7})([0-9A-J])$/.exec(s);
  if (!m) return false;
  let sum = 0;
  for (let i = 0; i < 7; i++) {
    let n = Number(m[2][i]);
    if (i % 2 === 0) { n *= 2; n = Math.floor(n / 10) + (n % 10); }
    sum += n;
  }
  const control = (10 - (sum % 10)) % 10;
  return m[3] === String(control) || m[3] === 'JABCDEFGHI'[control];
}

/** Número de la Seguridad Social: 2 (province) + 8 + 2 control digits (mod 97). */
function nssValid(v) {
  const d = v.replace(/\D/g, '');
  if (d.length !== 12 && d.length !== 11) return false;
  const prov = d.slice(0, 2);
  const num = d.slice(2, d.length - 2);
  const check = Number(d.slice(-2));
  // The official rule joins province and number, but a number under 10 000 000 is
  // counted as province × 10 000 000 + number; many forms simply join the digits.
  const joined = Number(prov + num);
  const small = Number(num) < 10000000 ? Number(num) + Number(prov) * 10000000 : joined;
  return joined % 97 === check || small % 97 === check;
}

// ---- Words ----------------------------------------------------------------------

const TITLE_ES = String.raw`(?:D\.|Dª|Dña\.?|Don|Doña|Sr\.|Sra\.|Srta\.|Sres\.|Dr\.|Dra\.|Lic\.|Ldo\.|Lda\.|Prof\.|Profa\.|Sor|Fray)`;
const NOT_NAME_ES = /^(?:Señor|Señora|Señores|Señorita|Don|Doña|El|La|Los|Las|Lo|Un|Una|Unos|Unas|Mi|Mis|Tu|Tus|Su|Sus|Nuestro|Nuestra|Este|Esta|Ese|Esa|Yo|Tú|Él|Ella|Usted|Ustedes|Nosotros|Vosotros|Ellos|Ellas|Y|O|Pero|Si|Sí|No|Gracias|Hola|Buenas|Buenos|Saludos|Atentamente|Cordialmente|Querido|Querida|Estimado|Estimada|Estimados|Muy|Todo|Todos|Todas|Director|Directora|Presidente|Presidenta|Alcalde|Alcaldesa|Juez|Jueza|Fiscal|Ministro|Ministra|Notario|Notaria|Abogado|Abogada|Doctor|Doctora|Profesor|Profesora|Tutor|Tutora|Jefe|Jefa|Responsable|Gestor|Gestora|Agente|Secretario|Secretaria|Tesorero|Tesorera|Equipo|Servicio|Cliente|Clienta|Inquilino|Inquilina|Propietario|Propietaria|Casero|Casera|Vecino|Vecina|Amigo|Amiga|Compañero|Compañera|Dios|Lunes|Martes|Miércoles|Jueves|Viernes|Sábado|Domingo|Enero|Febrero|Marzo|Abril|Mayo|Junio|Julio|Agosto|Septiembre|Octubre|Noviembre|Diciembre|Asunto|Ref|Tel|Teléfono|Fax|Email|Correo|Dirección|Domicilio|En|De|Del|Al|A|Por|Para|Con|Sin|Sobre|Desde|Hasta|Ayer|Hoy|Mañana|Aquí|Allí|Puedes|Podrías|Puede|Ayúdame|Escribe|Redacta|Corrige|Traduce|Resume|Muchas|Feliz|Felicidades|Bienvenido|Bienvenida)$/;
const ROLE_LAST_ES = /^(?:S\.L\.|S\.A\.|SL|SA|SLU|Hermanos|Asociados|Abogados|Asesores|Clínica|Hospital|Colegio|Instituto|Servicio|Servicios|Departamento|Equipo|Grupo|Banco|Seguros|Mutua)$/;
const firstWord = (v) => v.split(/[ \t,]+/)[0];
const okName = (v) => !NOT_NAME_ES.test(firstWord(v)) && !ROLE_LAST_ES.test(v.split(/[ \t]+/).pop());

const RELATION_ES = [
  'hijo', 'hija', 'hijos', 'hijas', 'marido', 'mujer', 'esposa', 'esposo', 'pareja', 'novio', 'novia', 'ex', 'exmujer', 'exmarido',
  'ex-mujer', 'ex-marido', 'expareja', 'madre', 'padre', 'mamá', 'papá', 'mami', 'papi', 'hermano', 'hermana', 'hermanos', 'abuelo', 'abuela',
  'abuelos', 'tío', 'tía', 'primo', 'prima', 'sobrino', 'sobrina', 'nieto', 'nieta', 'suegro', 'suegra', 'cuñado', 'cuñada', 'yerno',
  'nuera', 'padrastro', 'madrastra', 'hermanastro', 'hermanastra', 'padrino', 'madrina', 'ahijado', 'ahijada', 'amigo', 'amiga',
  'mejor amigo', 'mejor amiga', 'colega', 'vecino', 'vecina', 'vecinos', 'compañero', 'compañera', 'compi', 'compañero de piso',
  'compañera de piso', 'jefe', 'jefa', 'encargado', 'encargada', 'casero', 'casera', 'inquilino', 'inquilina', 'arrendador',
  'arrendadora', 'cliente', 'clienta', 'paciente', 'médico', 'médica', 'médico de cabecera', 'doctor', 'doctora', 'pediatra',
  'dentista', 'fisio', 'psicólogo', 'psicóloga', 'abogado', 'abogada', 'gestor', 'gestora', 'asesor', 'asesora', 'profesor',
  'profesora', 'profe', 'maestro', 'maestra', 'tutor', 'tutora', 'cuidador', 'cuidadora', 'niñera', 'canguro', 'socio', 'socia',
  'empleado', 'empleada', 'empleada de hogar', 'trabajadora', 'trabajador', 'bebé', 'peque', 'niño', 'niña', 'chico', 'chica',
  'alumno', 'alumna', 'portero', 'portera', 'fontanero', 'electricista', 'comercial', 'agente', 'enfermera', 'enfermero',
].join('|');

const NAME_LABEL_ES = either([
  'Nombre', 'Apellidos', 'Apellido', 'Nombre y apellidos', 'Nombre completo', 'Paciente', 'Titular', 'Trabajador', 'Trabajadora',
  'Empleado', 'Empleada', 'Alumno', 'Alumna', 'Cliente', 'Clienta', 'Arrendador', 'Arrendadora', 'Arrendatario', 'Arrendataria',
  'Inquilino', 'Inquilina', 'Propietario', 'Propietaria', 'Vendedor', 'Vendedora', 'Comprador', 'Compradora', 'Solicitante',
  'Interesado', 'Interesada', 'Asegurado', 'Asegurada', 'Tomador', 'Tomadora', 'Conductor', 'Conductora', 'Contacto',
  'Persona de contacto', 'Médico', 'Médica', 'Doctor', 'Doctora', 'Tutor', 'Tutora', 'Padre', 'Madre', 'Firmado', 'Fdo\\.',
  'Responsable', 'Destinatario', 'Destinataria', 'Remitente', 'De', 'Para', 'Asistentes', 'Presidente', 'Presidenta', 'Secretario',
  'Secretaria', 'Testigo', 'Beneficiario', 'Beneficiaria', 'Fallecido', 'Fallecida', 'Representante', 'Administrador',
  'Administradora', 'Socio', 'Socia', 'Usuario', 'Usuaria', 'Profesional', 'Fisioterapeuta', 'Enfermera', 'Enfermero',
  'Atendido por', 'Elaborado por', 'Redactado por', 'Firma', 'Denunciante', 'Denunciado', 'Demandante', 'Demandado', 'Afectado', 'Afectada',
  'Huésped', 'Viajero', 'Pasajero', 'Pasajera', 'Menor', 'Hijo', 'Hija', 'Cónyuge', 'Esposo', 'Esposa', 'Avalista', 'Prestatario', 'Prestataria',
].join('|'));

const LEGAL_ES = String.raw`S\.L\.U\.|S\.L\.L\.|S\.L\.|S\.A\.U\.|S\.A\.|S\.Coop\.|S\.C\.|C\.B\.|S\.A\.T\.|SLU|SLL|SL|SAU|SA|S\.?L\.?P\.?`;
const ORG_HEAD_ES = 'Clínica|Hospital|Colegio|Instituto|IES|CEIP|CEIPS|Universidad|Academia|Autoescuela|Farmacia|Talleres|Taller|Gestoría|Asesoría|Inmobiliaria|Construcciones|Reformas|Panadería|Pastelería|Carnicería|Frutería|Pescadería|Peluquería|Ferretería|Restaurante|Cafetería|Hostal|Residencia|Guardería|Escuela Infantil|Escuela|Fundación|Asociación|Mensajería|Transportes|Conservas|Bodegas|Hermanos|Grupo|Comunidad de Propietarios|Comunidad de propietarios|Despacho|Bufete|Consultoría|Agencia|Distribuciones|Muebles|Electrodomésticos|Ópticas|Óptica|Joyería|Librería|Imprenta|Cooperativa|Centro Médico|Centro de Salud|Clínica Dental|Policlínica|Mutua|Peña|Club Deportivo';

// ---- Addresses --------------------------------------------------------------------

const STREET_ES = String.raw`(?:[Cc]alle|C\/|c\/|CL|[Cc]l\.|[Aa]venida|[Aa]vda\.?|[Aa]v\.|AVDA\.?|[Pp]laza|[Pp]za\.?|[Pp]aseo|Pº|P\.º|[Cc]amino|[Rr]onda|[Tt]ravesía|[Cc]arretera|[Cc]tra\.?|[Uu]rbanización|[Uu]rb\.|[Gg]lorieta|[Cc]allejón|[Rr]ambla|[Cc]arrer|[Aa]vinguda|[Pp]laça|[Pp]asseig|[Rr]úa|[Pp]raza|[Rr]ua|[Pp]olígono(?:[ \t]+[Ii]ndustrial)?|[Pp]ol\.[ \t]*[Ii]nd\.|[Pp]artida|[Bb]arrio|Bº|[Bb]ajada|[Cc]uesta|[Cc]ostanilla|[Pp]asaje|[Vv]ía|[Aa]lameda|[Pp]lazuela|[Tt]ravessera|CALLE|AVENIDA|PLAZA|PASEO)`;
const LINK_ES = String.raw`(?:de[ \t]+la|de[ \t]+las|de[ \t]+los|del|de|la|las|los|el|y|do|da|dos|das|d['’]|DE[ \t]+LA|DE[ \t]+LOS|DE[ \t]+LAS|DEL|DE|LA|LOS|LAS|EL|Y)`;
const SWORD = String.raw`[\p{Lu}\d][\p{L}\p{N}'’.ºª-]*`;
const SNAME_ES = String.raw`(?:${LINK_ES}[ \t]+)?${SWORD}(?:[ \t]+(?:${LINK_ES}[ \t]+)?${SWORD}){0,4}`;
const SNAME_LOWER = String.raw`(?:${LINK_ES}[ \t]+)?[\p{Ll}][\p{L}'’-]+(?:[ \t]+[\p{Ll}][\p{L}'’-]+){0,2}`;
const FLOOR = String.raw`(?:,?[ \t]*(?:\d{1,2}[ \t]?[ºª°](?:[ \t]?[A-Z](?![\p{L}])|[ \t]?\d{1,2}[ºª°]?)?(?:[ \t]?(?:izq(?:da|uierda)?\.?|izda\.?|dcha\.?|der(?:echa)?\.?|dch\.?|centro|int\.?|ext\.?))?|bajos?(?:[ \t]?[A-Z](?![\p{L}]))?|[áa]tico(?:[ \t]?[A-Z](?![\p{L}]))?|entresuelo|entlo\.?|pral\.?|principal|esc(?:alera)?\.?[ \t]?[A-Z0-9](?![\p{L}])|portal[ \t]\d{1,3}|bloque[ \t][A-Z0-9]{1,3}|puerta[ \t][A-Z0-9]{1,3}|PI[ \t]\d{1,2}|PT[ \t]\d{1,2}|piso[ \t]\d{1,2}|local[ \t]\d{1,3}|izq(?:da|uierda)?\.?|izda\.?|dcha\.?)){0,3}`;
const NUMBER_ES = String.raw`,?[ \t]*(?:n[ºo°]\.?|n\.º|núm\.?|número)?[ \t]*(?:\d{1,4}[A-Za-z]?(?![\p{L}\p{N}])|s\/n)`;

/**
 * Adds the Spanish findings.
 * @param {string} text
 * @param {Function} scan   patterns.js scan(re, kind, group, validate)
 * @param {Array} hits      the list scan() fills
 * @param {object} c        building blocks of patterns.js: { NAME, PARTICLES }
 */
function detectSpanish(text, scan, hits, c) {
  const push = (start, end, kind, extra) => hits.push({ start, end, kind, source: 'pattern', ...extra });
  const before = (i, n = 40) => text.slice(Math.max(0, i - n), i);
  const after = (i, n = 40) => text.slice(i, i + n);
  const lang = (i) => languageAt(text, i);
  // Spanish names: "Juan Pérez García", "María Dolores Ruiz Lara", "José Ortega y Gasset", "Xosé Manuel Castro Varela".
  const NAME_SEQ = String.raw`${c.NAME}(?:[ \t]+(?:(?:${c.PARTICLES}|de[ \t]+los|de[ \t]+las|y|i)[ \t]+)?${c.NAME}){0,4}`;
  const CAPS_WORD = String.raw`[\p{Lu}][\p{Lu}'’]+(?:-[\p{Lu}][\p{Lu}'’]+)?`;
  // "MOLINA PEÑA, CARLOS ALBERTO", "VILLEGAS MARTOS"
  const CAPS_ES = String.raw`${CAPS_WORD}(?:[ \t]+(?:(?:DE|DEL|DE LA|DE LOS|Y)[ \t]+)?${CAPS_WORD}){0,3}(?:,[ \t]*${CAPS_WORD}(?:[ \t]+${CAPS_WORD}){0,2})?`;
  const notCode = (v) => !/^(?:DNI|NIE|NIF|CIF|NSS|IBAN|BIC|SL|SA|SLU|CP|IVA|IRPF|ERTE|SEPE|DGT|ITV|AEAT|PDF|ID|OK|EUR|UE)$/.test(v.split(/[ \t,]+/)[0]);

  // ---- Numbers that identify someone ------------------------------------------
  // DNI / NIE with a valid letter anywhere: "53902176C", "X7362941C", "Y-2049375-C".
  scan(/(?<![\p{L}\p{N}])(?:[XYZ][ -]?\d{7}|\d{8})[ -]?[A-Z](?![\p{L}\p{N}])/gu, 'ID', 0, dniValid);
  // A wrong letter or lower case after "DNI", "NIE", "NIF".
  scan(/(?<=(?<![\p{L}])(?:DNI|NIE|NIF|D\.N\.I\.|N\.I\.E\.|N\.I\.F\.|dni|nie|nif|[Dd]ocumento de identidad)(?:\/N(?:IE|IF))?[ \t]*(?:n[ºo°]\.?)?[ \t]*[:#]?[ \t]*(?:(?:es|era)[ \t]+)?(?:el[ \t]+)?)(?:[XYZxyz][ -]?\d{7}|\d{8})[ -]?[A-Za-z](?![\p{L}\p{N}])/gu, 'ID');
  // CIF of a company: "B35928415".
  scan(/(?<![\p{L}\p{N}])[ABCDEFGHJNPQRSUVW][ -]?\d{7}[ -]?[0-9A-J](?![\p{L}\p{N}])/gu, 'ID', 0, (v, m) => cifValid(v)
    || /(?:CIF|NIF)[ \t]*[:#]?[ \t]*$/.test(before(m.index, 12)));
  // Número de la Seguridad Social: "28/03917264/53", "41 10382746 83".
  scan(/(?<![\p{L}\p{N}])\d{2}[ /-]?\d{8}[ /-]?\d{2}(?![\p{L}\p{N}]|[/-]\d)/gu, 'ID', 0, (v, m) => nssValid(v)
    || /(?:NSS|NUSS|NAF|[Ss]eguridad [Ss]ocial|afiliaci[óo]n)[^\n]{0,20}$/.test(before(m.index, 40)));
  // Referencia catastral (20 characters): "7429103DF2872N0001KS".
  scan(/(?<![\p{L}\p{N}])\d{7}[A-Z]{2}\d{4}[A-Z]\d{4}[A-Z]{2}(?![\p{L}\p{N}])/gu, 'ID');
  // Tarjeta sanitaria / CIP: "ANDA410382917003", "HRAF510214381006".
  scan(/(?<![\p{L}\p{N}])[A-Z]{4}\d{12}(?![\p{L}\p{N}])/gu, 'ID');
  // Spanish plates: "7390 HJB", "2156-GTZ" (consonants only).
  scan(/(?<![\p{L}\p{N}-])\d{4}[ -]?[BCDFGHJKLMNPRSTVWXYZ]{3}(?![\p{L}\p{N}-])/gu, 'ID', 0, (v, m) => /[ -]/.test(v)
    || /(?:matr[íi]cula|coche|veh[íi]culo|moto|furgoneta)[^\n]{0,20}$/i.test(before(m.index, 30)));

  // Numbers after a label: "expediente 2024/0381726", "póliza HG-5520194", "pedido nº PD-77310",
  // "factura 2025-0144", "nº de colegiada 383811244", "Boletín de denuncia nº M-28-0047719".
  const VALUE = String.raw`((?:[A-Z]{1,5}[ -]?)?\d[\dA-Za-z/.-]*(?:[ ](?:\d[\dA-Z/.-]*))*|[A-Z][A-Z0-9/.-]*\d[A-Z0-9/.-]*)`;
  const FILLER = String.raw`[ \t]*(?:[:#]|=)?[ \t]*(?:(?:es|era|será|sería)[ \t]+)?(?:(?:el|la)[ \t]+)?(?:n[ºo°]\.?|n\.º|núm\.?)?[ \t]*`;
  const PHONE_LABEL = /(?:tel[ée]fono|tel[ée]f\.?|tlf\.?|tfno\.?|m[óo]vil|fijo|fax|whatsapp|llamar|contacto)/i;
  const takeId = (m, value) => {
    if (!value || value.length < 3 || value.length > 40 || !/\d/.test(value)) return;
    if (/^\d{1,2}[./-]\d{1,2}[./-]\d{2,4}$/.test(value) || /^(?:19|20)\d{2}$/.test(value) || /^\d{1,2}$/.test(value)) return;
    const start = m.index + m[0].length - value.length;
    let end = start + value.length;
    if (/^[ \t]*(?:€|EUR|euros?|\$|%|años?|meses|mes|días?|semanas?|h(?![\p{L}])|horas?|min|km|kg|m²|m2|kWh|personas?|habitaciones)/iu.test(after(end, 14))) return;
    while (end > start + 3 && /[.\-/]/.test(text[end - 1])) end--;
    push(start, end, 'ID');
  };
  // "nº", "n.º", "núm."; "no." and "número" only in Spanish sentences ("no information until 10pm").
  for (const m of text.matchAll(new RegExp(String.raw`(?<![\p{L}])(?:[Nn][º°]|[Nn]\.º|[Nn]o\.|[Nn]úm\.|[Nn]úmero|[Nn]umero|[Rr]ef\.|[Rr]eferencia)((?:[ \t]+(?:de[ \t]+|del[ \t]+|de[ \t]+la[ \t]+)?[\p{L}]+){0,4}?)${FILLER}${VALUE}`, 'gu'))) {
    if (PHONE_LABEL.test(m[1])) continue;
    if (!/^[Nn](?:[º°]|\.º)/.test(m[0]) && lang(m.index) !== 'es') continue;
    takeId(m, m[2]);
  }
  const ID_WORDS = either([
    'expediente', 'póliza', 'poliza', 'pedido', 'factura', 'contrato', 'matrícula', 'matricula', 'bastidor', 'referencia catastral',
    'tarjeta sanitaria', 'historia clínica', 'NHC', 'CIP', 'SIP', 'TSI', 'NUHSA', 'NSS', 'NUSS', 'NAF', 'pasaporte', 'cliente',
    'socio', 'préstamo', 'prestamo', 'recibo', 'boletín de denuncia', 'denuncia', 'solicitud', 'autorización', 'siniestro', 'carnet',
    'licencia', 'colegiado', 'colegiada', 'afiliación', 'afiliacion', 'empleado', 'código de cliente', 'localizador', 'reserva',
    'envío', 'envio', 'seguimiento', 'incidencia', 'ticket', 'abonado', 'CUPS', 'contador', 'albarán', 'presupuesto', 'cuenta',
    'tarjeta', 'carné', 'permiso', 'tarjeta de residencia', 'TIE', 'registro', 'caso', 'reclamación',
  ].join('|'));
  for (const m of text.matchAll(new RegExp(String.raw`(?<![\p{L}])(?:${ID_WORDS})(?![\p{L}])${FILLER}${VALUE}`, 'gu'))) {
    takeId(m, m[1]);
  }
  scan(/(?<=(?<![\p{L}])(?:[Pp]asaporte|PASAPORTE)(?:[ \t]+(?:n[ºo°]\.?|número))?[ \t]*[:#]?[ \t]*)(?=[A-Z0-9]*\d)[A-Z0-9]{8,12}(?![\p{L}\p{N}])/gu, 'ID');

  // ---- Phones -----------------------------------------------------------------
  // Spanish numbers have no leading 0: "612 345 678", "91 234 56 78", "612 34 56 78"; without
  // spaces only after a phone word. Not in a French sentence (SIREN, NAS have the same shape).
  scan(/(?<![\p{L}\p{N}+\-/.]|\d[ .])(?:[6789]\d{2}[ .]\d{3}[ .]\d{3}|[6789]\d{2}[ .]\d{2}[ .]\d{2}[ .]\d{2}|[89]\d[ .]\d{3}[ .]\d{2}[ .]\d{2})(?![\p{L}\p{N}]|[ .]\d)/gu, 'PHONE', 0,
    (v, m) => lang(m.index) !== 'fr' || /(?:tel|móvil|movil|teléfono)/i.test(before(m.index, 30)));
  scan(/(?<=(?<![\p{L}])(?:[Tt]el[ée]fono|[Tt]el[ée]f\.?|[Tt]el\.|[Tt]lf\.?|[Tt]fno\.?|[Mm][óo]vil|[Ff]ijo|[Ww]hats[Aa]pp|[Ll]l[áa]mame al|[Ll]lamar al|[Mm]i n[úu]mero es)[ \t]*[:.]?[ \t]*(?:(?:es|era)[ \t]+)?(?:el[ \t]+)?)[6789]\d{8}(?![\p{L}\p{N}])/gu, 'PHONE');

  // ---- Postcodes and addresses --------------------------------------------------
  // "35004 Las Palmas de Gran Canaria", "18120 Alhama de Granada", "36980 O Grove", "08012 BARCELONA".
  scan(/(?<![\p{L}\p{N}])[0-5]\d{4}[ \t]+[\p{Lu}][\p{L}'’-]*(?:[ \t]+(?:(?:de|del|de la|de las|de los|la|las|los|el|y|i|d['’]|DE|DEL|LA|LAS|LOS|EL)[ \t]+)?[\p{Lu}][\p{L}'’-]*){0,3}/gu, 'ADDRESS', 0,
    (v) => !/[ \t](?:Tel|Tlf|Teléfono|Email|Correo|DNI|NIF|CIF|Fax|Móvil)$/i.test(v));
  // "Calle Mayor 5, 3º 2ª", "C/ del Carmen 22 4ºB", "Avda. Juan Carlos I 12, 3ºC", "CL TRAVESSERA DE GRACIA 214 PI 3 PT 2",
  // "Polígono Industrial A Pedreira, parcela 14", "Calle Pelayo 9, bajo".
  scan(new RegExp(String.raw`(?<![\p{L}\p{N}])${STREET_ES}[ \t]*(?:${SNAME_ES})(?:${NUMBER_ES}|,?[ \t]*(?:parcela|nave)[ \t]+\d{1,4})${FLOOR}`, 'gu'), 'ADDRESS', 0,
    (v, m) => {
      // "Plaza 2", "Vía 3", "Paseo de 5 km": a name is needed; English and German texts keep their own rules
      // for words like "Via", "Plaza".
      const l = lang(m.index);
      if ((l === 'en' || l === 'de') && !/^(?:[Cc]alle|C\/|c\/|[Aa]venida|[Aa]vda|[Pp]aseo|[Cc]arrer|[Rr]úa|[Tt]ravesía|[Gg]lorieta)/.test(v)) return false;
      return !/^[^ \t]+[ \t]*\d/.test(v.replace(/^(?:C\/|c\/)/, 'X '));
    });
  // In lower case after "c/", "calle", "avenida": "c/ cervantes 9", "calle mayor 12".
  scan(new RegExp(String.raw`(?<![\p{L}\p{N}])(?:[Cc]\/|calle|avenida|avda\.?)[ \t]*${SNAME_LOWER}${NUMBER_ES}${FLOOR}`, 'gu'), 'ADDRESS', 0,
    (v, m) => lang(m.index) === 'es' || /^[Cc]\//.test(v));
  // After "domicilio:", "domiciliado en", "vive en", "con domicilio en": a street even without a type.
  scan(new RegExp(String.raw`(?<=(?<![\p{L}])(?:[Dd]omicilio(?:[ \t]+(?:social|fiscal))?(?:[ \t]+en)?[ \t]*:?|[Dd]omiciliad[oa]s?[ \t]+en|[Rr]esidencia[ \t]*:|[Dd]irecci[óo]n[ \t]*:|[Ss]ita[ \t]+en|[Ss]ito[ \t]+en)[ \t]*)(?![\p{N}]{5})${SNAME_ES}${NUMBER_ES}${FLOOR}`, 'gu'), 'ADDRESS', 0,
    (v) => !/^\d{5}/.test(v) && /[\p{L}]/u.test(v));

  // ---- Dates --------------------------------------------------------------------
  scan(new RegExp(String.raw`(?<![\p{L}\p{N}])(?:${DATE_ES})(?![\p{L}\p{N}])`, 'gu'), 'DATE');
  // Birth dates: replaced even with "Datum" off: "nacida el 3 de mayo de 1985", "Fecha de nacimiento: 14/02/1951", "F. nac.: …".
  const BIRTH = new RegExp(String.raw`(?<![\p{L}])(?:[Nn]acid[oa]s?(?:[ \t]+en[ \t]+[\p{Lu}][\p{L}-]+(?:[ \t]+[\p{Lu}][\p{L}-]+)?)?|[Nn]aci[óo]|[Nn]ac[íi]|[Ff]echa de nacimiento|FECHA DE NACIMIENTO|F\.[ \t]?(?:de[ \t]+)?[Nn]ac(?:imiento|\.)?|[Ff]echa[ \t]+nac\.?|[Nn]acimiento)[ \t]*(?:el|:|,)?[ \t]*(${DATE_ES}|${NUMERIC_DATE})(?![\p{L}\p{N}])`, 'gu');
  for (const m of text.matchAll(BIRTH)) {
    const value = m[1];
    const start = m.index + m[0].length - value.length;
    const same = hits.find((h) => h.kind === 'DATE' && h.start <= start && h.end >= start + value.length);
    if (same) same.birth = true;
    else push(start, start + value.length, 'DATE', { birth: true });
  }

  // ---- Names ----------------------------------------------------------------------
  // Titles: "D. Emilio Durán Cortés", "Dña. Gemma Cid Otero", "Sra. Quiles", "Dr. Ramos", "Don Raimundo".
  for (const m of text.matchAll(new RegExp(String.raw`(?<![\p{L}])${TITLE_ES}(?:[ \t]+(?:y|e)[ \t]+${TITLE_ES})?[ \t]+((?:\p{Lu}\.[ \t]*)?(?:${NAME_SEQ}|${CAPS_ES}))`, 'gu'))) {
    const v = m[1];
    if (!okName(v) || !notCode(v)) continue;
    const l = lang(m.index);
    // "Dr.", "Prof.", "D." are titles in English or German too (the other rules decide there).
    if ((l === 'en' || l === 'de') && !/^(?:Dña|Dª|Doña|Don|Sra|Srta|Sres|D\.)/.test(m[0])) continue;
    const start = m.index + m[0].length - v.length;
    push(start, start + v.length, 'PERSON');
  }
  // Self-introductions: "me llamo Lucía", "mi nombre es …", "soy Ainara Zabaleta", "Yo, Teodoro Bermejo, con DNI …".
  for (const m of text.matchAll(new RegExp(String.raw`(?<![\p{L}])(?:[Mm]e llamo|[Mm]i nombre es|[Ss]oy|[Yy]o,?|[Ee]l que suscribe,?|[Ll]a que suscribe,?|[Ee]l abajo firmante,?|[Ll]a abajo firmante,?|[Aa]quí)[ \t]+(${NAME_SEQ}|${CAPS_ES})`, 'gu'))) {
    const v = m[1];
    if (!okName(v) || !notCode(v)) continue;
    const intro = m[0].slice(0, m[0].length - v.length).trim();
    const next = after(m.index + m[0].length, 24);
    // "soy Ana", "soy Ana y…", "soy Ana, la madre de…"; "soy Médico" never (a capital alone needs a stop after it)
    if (/^[Ss]oy$/.test(intro) && !/[ \t]/.test(v) && !/^[ \t]*(?:[,.!:;\n]|$|y[ \t]|de[ \t]+\p{Lu})/u.test(next)) continue;
    if (/^[Yy]o,?$/.test(intro) && !/^[ \t]*(?:,|con[ \t]|mayor|natural|vecin|provist|titular|\(|DNI|NIE)/u.test(next)) continue;
    if (/^[Aa]quí$/.test(intro) && !/^[ \t]*,/.test(next)) continue;
    if (lang(m.index) !== 'es' && !/^[Mm]e llamo|^[Mm]i nombre/.test(intro)) continue;
    const start = m.index + m[0].length - v.length;
    push(start, start + v.length, 'PERSON');
  }
  // Relations: "mi hija Alba", "mi casero, Andrés Ferrer", "mi madre se llama Pilar", "la vecina Rosa".
  for (const m of text.matchAll(new RegExp(String.raw`(?<![\p{L}])(?:[Mm]i|[Mm]is|[Tt]u|[Tt]us|[Ss]u|[Ss]us|[Nn]uestro|[Nn]uestra|[Nn]uestros|[Nn]uestras|[Ee]l|[Ll]a|[Ll]os|[Ll]as)[ \t]+(?:(?:querid[oa]|pequeñ[oa]|mayor|nuev[oa]|antigu[oa]|ex)[ \t-]?)?(?:${RELATION_ES})(?:[ \t]+(?:mayor|menor|pequeñ[oa]))?(?:[ \t]+(?:se llama|que se llama|llamad[oa]))?[ \t]*,?[ \t]+(?:${TITLE_ES}[ \t]+)?(${NAME_SEQ})`, 'gu'))) {
    const v = m[1];
    if (!okName(v) || /^(?:Es|Está|Tiene|Ha|Va|Me|Le|Se|Vive|Trabaja|Dice|Quiere|Puede)$/.test(firstWord(v))) continue;
    const l = lang(m.index);
    if (l === 'en' || l === 'de' || l === 'fr') continue;
    const start = m.index + m[0].length - v.length;
    push(start, start + v.length, 'PERSON');
  }
  // Greetings: "Hola Marta,", "Estimada Sra. López:", "Querida Lucía", "Buenos días, Javier".
  scan(new RegExp(String.raw`(?<![\p{L}])(?:[Hh]ola|[Bb]uenas(?:[ \t]+tardes|[ \t]+noches)?|[Bb]uenos días|[Qq]uerid[oa]s?|[Ee]stimad[oa]s?|[Aa]preciad[oa]|[Gg]racias|[Mm]uchas gracias|[Ff]elicidades|[Ff]eliz cumpleaños|[Bb]ienvenid[oa])[ \t]*,?[ \t]+(?:${TITLE_ES}[ \t]+)?(${NAME_SEQ}|${CAPS_ES})(?=[ \t]*(?:[,!:\n.]|$|y[ \t]+\p{Lu}))`, 'gu'), 'PERSON', 1,
    (v, m) => okName(v) && notCode(v) && !/^(?:Señor|Señora|Señores|Cliente|Clienta|Equipo|Familia|Comunidad|Vecinos|Compañeros|Amigos|Todos|Todas|Doctor|Doctora|Director|Directora|Colega|Colegas)$/.test(firstWord(v))
      && (!/^(?:[Gg]racias|[Mm]uchas)/.test(m[0]) || lang(m.index) === 'es'));
  // Sign-offs: "Un saludo,\nIrene", "Atentamente,\nD. Emilio Durán", "Fdo.: Lorena Quiles".
  scan(new RegExp(String.raw`(?:^|\n)[ \t]*(?:[Uu]n (?:cordial )?saludo|[Uu]n abrazo|[Aa]brazos|[Ss]aludos(?: cordiales)?|[Aa]tentamente|[Cc]ordialmente|[Mm]uchas gracias|[Gg]racias(?: de antemano| por todo)?|[Bb]esos|[Uu]n beso|[Bb]esitos|[Rr]eciba un cordial saludo|[Qq]uedo a (?:la|su) (?:espera|disposición)[^\n]{0,30}|[Hh]asta pronto|[Nn]os vemos|[Ff]irmado|[Ee]n espera de (?:su|tu) respuesta[^\n]{0,20})[ \t]*[,.!:]?[ \t]*\n(?:[ \t]*\n)?[ \t]*(?:${TITLE_ES}[ \t]+)?(${NAME_SEQ}|${CAPS_ES})(?=[ \t]*(?:\n|$|,|–|-|·))`, 'gu'), 'PERSON', 1, (v) => okName(v) && notCode(v));
  scan(new RegExp(String.raw`(?<![\p{L}])(?:Fdo\.|FDO\.|Firmado)[ \t]*:?[ \t]*(?:${TITLE_ES}[ \t]+)?(${NAME_SEQ}|${CAPS_ES})`, 'gu'), 'PERSON', 1, (v) => okName(v) && notCode(v));
  // Labels: "Paciente: Candelaria Hernández Afonso", "VENDEDOR: Celestino Mata Rivas", "Nombre: MOLINA PEÑA, CARLOS ALBERTO".
  for (const m of text.matchAll(new RegExp(String.raw`(?<![\p{L}])(?:${NAME_LABEL_ES})[ \t]*:[ \t]*(?:${TITLE_ES}[ \t]+)?((?:\p{Lu}\.[ \t]*)?(?:${NAME_SEQ}|${CAPS_ES}))`, 'gu'))) {
    const v = m[1];
    if (!okName(v) || !notCode(v)) continue;
    // "De:" and "Para:" are mail headers only when an address or a line end follows the name.
    if (/^(?:De|DE|Para|PARA)[ \t]*:/.test(m[0]) && !/^[ \t]*(?:<|\(|\n|$)/.test(after(m.index + m[0].length, 2))) continue;
    const start = m.index + m[0].length - v.length;
    push(start, start + v.length, 'PERSON');
  }
  // A name before its identity number: "Emilio Durán Cortés, con DNI …", "Raimundo Gil Ortiz (DNI …)",
  // "Purificación Lobato Gil - DNI …", "Joana Ribeiro Santos, NIE …".
  scan(new RegExp(String.raw`(?<![\p{L}\p{N}])(${NAME_SEQ}|${CAPS_ES})(?=[ \t]*(?:,|\(|-|–)?[ \t]*(?:(?:con|y|provisto de|provista de|titular del?)[ \t]+)?(?<![\p{L}])(?:DNI|NIE|NIF|D\.N\.I\.|N\.I\.E\.|dni|nie|pasaporte|[Nn][ºo] de pasaporte)(?![\p{L}]))`, 'gu'), 'PERSON', 1,
    (v) => okName(v) && notCode(v) && /[ \t]/.test(v.trim()));
  // "a nombre de Leandro Ríos", "de parte de …", "a la atención de …".
  scan(new RegExp(String.raw`(?<![\p{L}])(?:a nombre de|de parte de|a la atenci[óo]n de|en nombre de|en representaci[óo]n de)[ \t]+(?:${TITLE_ES}[ \t]+)?(${NAME_SEQ})`, 'gu'), 'PERSON', 1, okName);

  // ---- Organisations ---------------------------------------------------------------
  const ORG_WORDS = String.raw`(?:[\p{Lu}][\p{L}\p{N}&.'’-]{0,40}[ \t]+(?:(?:de|del|de la|de los|y|e|&|la|el|los|las|O)[ \t]+)?){0,4}[\p{Lu}][\p{L}\p{N}&.'’-]{0,40}`;
  const LEAD = /^(?:(?:El|La|Los|Las|Un|Una|Mi|Mis|Su|Sus|Nuestra|Nuestro|Con|Para|Por|En|De|Del|Y|Hola|Estimado|Estimada|Asunto|Cliente|Emisor|Empresa|(?:Factura|Presupuesto|Contrato|Pedido|Albarán|Carta|Reclamación|Recibo)(?:[ \t]+(?:de|del))?)[ \t]+)+/;
  const orgPush = (start, v, extra) => {
    const lead = LEAD.exec(v);
    if (lead) { start += lead[0].length; v = v.slice(lead[0].length); }
    if (!/^[\p{Lu}\d]/u.test(v) || v.length < 3) return;
    push(start, start + v.length, 'ORG', extra);
  };
  // Legal form: "Hermanos Peñalver S.L.", "Conservas O Grove S.A.", "Reformas Triana S.L.".
  for (const m of text.matchAll(new RegExp(String.raw`(?<![\p{L}\p{N}])${ORG_WORDS},?[ \t]+(?:${LEGAL_ES})(?![\p{L}\p{N}])`, 'gu'))) {
    const v = m[0];
    if (/[ \t](?:SA|SL)$/.test(v) && lang(m.index) !== 'es') continue; // "Bayer SA", "Projekt SL" elsewhere: the other rules
    orgPush(m.index, v);
  }
  // A business or an institution named by its kind: "Clínica Dental Sonrisas", "Talleres Gómez", "Colegio San José".
  for (const m of text.matchAll(new RegExp(String.raw`(?<![\p{L}\p{N}])(?:${ORG_HEAD_ES})(?![\p{L}])(?:[ \t]+(?:de[ \t]+la|de[ \t]+los|de[ \t]+las|del|de|el|la|los|las|y|e|O)?[ \t]*(?:[\p{Lu}\d][\p{L}\p{N}'’.-]*)){1,4}`, 'gu'))) {
    if (lang(m.index) !== 'es') continue;
    const v = m[0];
    if (/^(?:Hospital|Grupo|Agencia|Escuela|Academia|Residencia|Comunidad de [Pp]ropietarios)[ \t]+(?:de|del)[ \t]+[\p{Lu}][\p{L}-]+$/u.test(v) && placeClass(v.split(/[ \t]+/).pop(), 'es') >= 2) {
      // "Hospital de Sevilla" names a place more than a house; still an organisation, but only a suggestion.
    }
    push(m.index, m.index + v.length, 'ORG', { weak: true });
  }
  // In lower case before the name: "la empresa Panadería Calleja", "el colegio San Ignacio", "trabajo en Mercadona".
  // The name stops before "de <place>" ("el colegio San Ignacio de Pamplona") and before a full stop.
  for (const m of text.matchAll(/(?<=(?<![\p{L}])(?:empresa|colegio|instituto|guardería|academia|clínica|gestoría|asesoría|inmobiliaria|aseguradora|mutua|banco|tienda|taller|restaurante|bar|cafetería|hotel|residencia|farmacia|compañía|operadora|distribuidora|constructora|agencia|fundación|asociación)[ \t]+)(?:[\p{Lu}][\p{L}'’-]+(?:\.(?=[\p{L}]))?)+(?:[ \t]+(?:(?:de|del|de la|y|e|la|el)[ \t]+)?[\p{Lu}][\p{L}'’-]+){0,3}/gu)) {
    let v = m[0];
    if (NOT_NAME_ES.test(firstWord(v)) || lang(m.index) !== 'es' || placeClass(v, 'es') >= 2) continue;
    const place = /[ \t]+(?:de|del)[ \t]+([\p{Lu}][\p{L}'’-]+)$/u.exec(v);
    if (place && placeClass(place[1], 'es') >= 0) v = v.slice(0, place.index);
    push(m.index, m.index + v.length, 'ORG');
  }
  for (const m of text.matchAll(new RegExp(String.raw`(?<![\p{L}])(?:trabajo|trabaja|trabajaba|trabajé|trabajando|curro|curra|currando|empleado|empleada|contratado|contratada|prácticas|entré|entra|me cogieron|me han cogido|me incorporo)[ \t]+(?:(?:en|para|con|a)[ \t]+)(${ORG_WORDS})`, 'gu'))) {
    const v = m[1];
    if (NOT_NAME_ES.test(firstWord(v)) || placeClass(v, 'es') >= 0 || placeClass(v) >= 0 || lang(m.index) !== 'es') continue;
    orgPush(m.index + m[0].length - v.length, v, { weak: true });
  }

  // ---- Secrets ----------------------------------------------------------------------
  // "el código de la puerta del garaje es *2846#", "la caja fuerte es 0719", "la contraseña es Hotel*Bahia25".
  const secretOk = (v) => (/\d/.test(v) && !/^\d{1,2}[./-]\d{1,2}[./-]\d{2,4}$/.test(v) && !/^(?:19|20)\d{2}$/.test(v) && !/^\d{5}$/.test(v))
    || (/[!?@$%&_*#]/.test(v) && /[\p{L}\p{N}]/u.test(v));
  scan(/(?<![\p{L}])(?:[Cc][óo]digo(?:[ \t]+(?:de|del)[ \t]+(?:la[ \t]+|el[ \t]+)?(?:portal|puerta|garaje|alarma|acceso|entrada|wifi|wi-fi|caja|candado|buzón|trastero|ascensor|seguridad|desbloqueo|tarjeta)(?:[ \t]+(?:de|del)[ \t]+(?:la[ \t]+|el[ \t]+)?[\p{Ll}]+)?)|[Cc]aja fuerte|PIN|[Pp]in|[Cc]ontraseña(?:[ \t]+(?:del|de la)[ \t]+(?:wifi|wi-fi|WiFi|Wi-Fi|router|ordenador|portátil|correo|banco|cuenta))?|[Cc]lave(?:[ \t]+(?:de|del)[ \t]+[\p{Ll}]+)?)[ \t]*(?:[:=]|es|era|será|pasa a|a)?[ \t]*(?:(?:ahora|nueva)[ \t]+)?["«“]?[ \t]*([0-9A-Za-z*#][0-9A-Za-z*#!?@$%&_.+-]{1,29}[0-9A-Za-z*#!?@$%&_+-])(?![\p{L}\p{N}])/gu, 'SECRET', 1,
    (v, m) => secretOk(v) && (lang(m.index) === 'es' || /^(?:[Cc][óo]digo|[Cc]ontraseña|[Cc]aja)/.test(m[0])));
}

module.exports = { detectSpanish, dniValid, cifValid, nssValid, MONTHS_ES, DATE_ES };
