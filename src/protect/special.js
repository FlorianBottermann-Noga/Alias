'use strict';

const { germanAt, startsIn } = require('./places');
const { languageAt, sentenceAround } = require('./language');

// Special categories of personal data (GDPR Art. 9/10) in prose: diagnoses,
// illnesses, disabilities, medication, religion, sexual orientation, party
// or union membership, criminal record. Found as kind OTHER, but only in a
// sentence about the writer or a person ("Mein Mann hat Parkinson"), so a
// general question ("Was ist Parkinson?") stays as it is. Electron-free.
//
// Terms come from a list plus word endings that only medical words have
// (-itis, -ämie, -pril, -sartan …). Matching is case-insensitive and on
// whole words.

// The writer, someone close, or someone already mentioned.
const CUE = /(?<![\p{L}])(?:ich|mir|mich|mein\p{L}*|wir|uns|unser\p{L}*|er|ihm|ihn|sein|seine[mnrs]?|ihr|ihre[mnrs]?|bin|habe|hab|leide|nehme|i|i'm|i've|my|me|we|our|us|he|she|his|her|him|they|their)(?![\p{L}])/iu;
// Explaining, not telling: "Was ist …", "Welche Symptome hat …" with "man".
const GENERAL = /(?:^|:)\s*(?:was\s+(?:ist|sind|bedeutet|bewirkt|hilft)|wie\s+(?:wirkt|entsteht|behandelt\s+man|erkennt\s+man|äußert\s+sich)|welche\s+(?:symptome|nebenwirkungen|ursachen)|erkläre?|erklär|what\s+(?:is|are)|how\s+(?:does|do)\s+)\b/iu;
// English questions that ask for an explanation, as long as the sentence is
// not about the writer or someone ("How is breast cancer treated?", "Can you
// explain coeliac disease to me?"; but "Is my son's asthma serious?" counts).
const GENERAL_EN = /^\s*(?:what|how|why|which|is|are|does|do|can|could|should|would|explain|tell\s+me|describe|define|list|summari[sz]e|write)\b/iu;
const ABOUT_SOMEONE = /(?<![\p{L}])(?:i|i'm|i’m|i've|i’ve|i'd|my|we|our|he|she|his|her|him|they|their|them|mum|mom|dad|son|daughter|husband|wife|partner)(?![\p{L}])/iu;

// French and Spanish (only in a sentence languageAt calls 'fr' or 'es'; the
// German and English rules above stay as they are).
// The writer or someone close: "je", "mon fils", "mi madre", "tengo".
// The person written to as well ("votre rupture du ligament croisé").
const CUE_RO = /(?<![\p{L}])(?:je|moi|mon|ma|mes|il|elle|lui|son|sa|ses|nous|notre|nos|ils|elles|leur|leurs|suis|tu|ton|ta|tes|votre|vos|yo|mi|mis|él|ella|ellos|ellas|su|sus|nosotros|nosotras|nuestr[oa]s?|tus|usted|tengo|estoy|soy|tiene|padece|padezco|tomo)(?![\p{L}])|(?<![\p{L}])[jm]['’](?=\p{L})/giu;
// A request for an explanation at the start of a sentence: "Qu'est-ce que
// le diabète ?", "¿Qué es la diabetes?", "Comment soigner une otite ?".
const GENERAL_RO = /^[\s¿¡«"“„(]*(?:qu['’]est[- ]ce|qu['’]est|quel(?:le)?s?|comment|pourquoi|combien|quand|est-ce|existe-t-il|peut-on|faut-il|y\s+a-t-il|explique[rz]?|décris|définis|donne(?:-moi)?|liste|cite|qué|que\s+es|cómo|como\s+se|por\s?qué|cuál(?:es)?|cuánt[oa]s?|cuándo|dónde|existe|hay|se\s+puede|explica|explícame|explicame|describe|define|dime|enumera|cita)(?![\p{L}])/iu;
// … unless it is about the writer or someone close ("Comment aider ma mère
// qui a un cancer ?"). Not "son/sa/su": those are mostly the illness's own
// ("ses symptômes", "sus síntomas"); not "il": "il faut".
const ABOUT_RO = /(?<![\p{L}])(?:je|mon|ma|mes|notre|nos|elle|yo|mi|mis|nuestr[oa]s?|él|ella|tengo|estoy|soy|padezco|tomo|mari|femme|fils|fille|mère|père|frère|sœur|soeur|grand-mère|grand-père|conjoint|conjointe|compagnon|compagne|marido|mujer|esposa|esposo|hijo|hija|madre|padre|hermano|hermana|abuelo|abuela|pareja|novio|novia)(?![\p{L}])|(?<![\p{L}])j['’](?=\p{L})/iu;

const TERMS = [
  // illnesses and conditions
  'Diabetes', 'Diabetes Typ 1', 'Diabetes Typ 2', 'Typ-1-Diabetes', 'Typ-2-Diabetes', 'Parkinson', 'Morbus Parkinson',
  'Alzheimer', 'Demenz', 'Epilepsie', 'Krebs', 'Tumor', 'Leukämie', 'Lymphom', 'Melanom', 'Karzinom', 'Metastasen',
  'Depression', 'Depressionen', 'depressiv', 'Burnout', 'Burn-out', 'Angststörung', 'Panikattacken', 'Panikstörung',
  'Zwangsstörung', 'Essstörung', 'Magersucht', 'Bulimie', 'Anorexie', 'Schizophrenie', 'schizophren', 'Psychose',
  'bipolar', 'bipolare Störung', 'Borderline', 'PTBS', 'posttraumatische Belastungsstörung', 'ADHS', 'ADS',
  'Autismus', 'autistisch', 'Asperger', 'Legasthenie', 'Dyskalkulie', 'Down-Syndrom', 'Trisomie 21', 'Tourette',
  'Asthma', 'COPD', 'Bronchitis', 'Lungenentzündung', 'Tuberkulose', 'Mukoviszidose', 'Allergie', 'Heuschnupfen',
  'Neurodermitis', 'Schuppenflechte', 'Psoriasis', 'Rheuma', 'Arthrose', 'Arthritis', 'Gicht', 'Osteoporose',
  'Bandscheibenvorfall', 'Hexenschuss', 'Ischias', 'Skoliose', 'Fibromyalgie', 'Migräne', 'Tinnitus', 
  'Bluthochdruck', 'Hypertonie', 'arterielle Hypertonie', 'Vorhofflimmern', 'Herzinsuffizienz', 'Herzinfarkt',
  'Schlaganfall', 'Thrombose', 'Embolie', 'Lungenembolie', 'Angina pectoris', 'Herzrhythmusstörungen', 'Herzfehler',
  'Multiple Sklerose', 'Multipler Sklerose', 'ALS', 'Morbus Crohn', 'Colitis ulcerosa', 'Reizdarm', 'Zöliakie',
  'Laktoseintoleranz', 'Fructoseintoleranz', 'Reflux', 'Gastritis', 'Hämorrhoiden', 'Endometriose',
  'PCOS', 'Unfruchtbarkeit', 'Fehlgeburt', 'Schwangerschaft', 'schwanger', 'Abtreibung', 'Schwangerschaftsabbruch',
  'Hashimoto', 'Schilddrüsenunterfunktion', 'Schilddrüsenüberfunktion', 'Niereninsuffizienz', 'Dialyse', 'Hepatitis',
  'HIV', 'HIV-positiv', 'AIDS', 'Syphilis', 'Chlamydien', 'Herpes', 'Long Covid', 'Long-Covid', 'Post-Covid',
  'Gürtelrose', 'Borreliose', 'Krampfadern', 'Inkontinenz', 'Prostatakrebs',
  'Brustkrebs', 'Darmkrebs', 'Lungenkrebs', 'Hautkrebs', 'Chemotherapie', 'Chemo', 'Bestrahlung', 'Strahlentherapie',
  'Psychotherapie', 'Verhaltenstherapie', 'Reha', 'Entzug', 'Entzugsklinik', 'Suchtklinik', 'Psychiatrie',
  'Alkoholabhängigkeit', 'alkoholabhängig', 'Alkoholiker', 'Alkoholikerin', 'Alkoholsucht', 'Spielsucht', 'drogenabhängig',
  'Drogensucht', 'Nikotinsucht', 'Erdnussallergie', 'Pollenallergie', 'Glutenunverträglichkeit', 'Adipositas',
  'Übergewicht', 'Untergewicht', 'Schlafapnoe', 'Narkolepsie', 'Insomnie', 'Schlafstörungen', 'Hörsturz',
  'Glaukom', 'grüner Star', 'grauer Star', 'Makuladegeneration', 'Sehbehinderung', 'sehbehindert', 'blind',
  'gehörlos', 'schwerhörig', 'Hörgerät', 'querschnittsgelähmt', 'Querschnittslähmung', 'gelähmt', 'Rollstuhl',
  'Rollstuhlfahrer', 'Rollstuhlfahrerin', 'schwerbehindert', 'Schwerbehinderung', 'Behinderung', 'behindert',
  'Pflegegrad', 'Pflegegrad 1', 'Pflegegrad 2', 'Pflegegrad 3', 'Pflegegrad 4', 'Pflegegrad 5', 'Amputation',
  'Prothese', 'Herzschrittmacher', 'Stoma', 'Transplantation', 'Spenderniere', 'Kreuzbandriss', 'Meniskusriss',
  'Beinbruch', 'Armbruch', 'Gehirnerschütterung', 'Schädel-Hirn-Trauma', 'Wochenbettdepression', 'Suizidgedanken',
  'suizidal', 'Selbstverletzung', 'Ritzen', 'grauer Star', 'grauen Star', 'grüner Star', 'grünen Star',
  'NSTEMI', 'STEMI', 'Nävus', 'Pneumonie', 'Katarakt', 'Fettleber', 'Leberzirrhose', 'Scharlach', 'Windpocken', 'Masern',
  'Mumps', 'Röteln', 'Keuchhusten', 'Bandscheibe', 'BRCA1', 'BRCA2', 'TEP', 'Hüft-TEP', 'Knie-TEP', 'Bypass', 'Stent', 'Mittelohrentzündung',
  'type 1 diabetes', 'type 2 diabetes', 'gestational diabetes', 'halal', 'koscher', 'kosher',
  // English
  'diabetes', 'cancer', 'depression', 'anxiety', 'anxiety disorder', 'epilepsy', 'dyslexia', 'dyscalculia', 'autism',
  'autistic', 'ADHD', 'high blood pressure', 'hypertension', 'stroke', 'heart attack', 'heart failure', 'asthma',
  'migraine', 'dementia', 'bipolar disorder', 'schizophrenia', 'PTSD', 'eating disorder', 'anorexia', 'bulimia',
  'multiple sclerosis', 'HIV positive', 'HIV-positive', 'pregnant', 'pregnancy', 'miscarriage', 'infertility',
  'disability', 'disabled', 'wheelchair user', 'deaf', 'alcoholism', 'addiction', 'arthritis', 'chemotherapy',
  'pneumonia', 'fibromyalgia', 'chronic fatigue syndrome', 'ME/CFS', 'endometriosis', 'glandular fever', "crohn's",
  "crohn’s", "crohn's disease", 'seizure', 'seizures', 'whiplash', "parkinson's", "parkinson’s", "parkinson's disease",
  "alzheimer's", "alzheimer’s", "alzheimer's disease", 'tumour', 'leukaemia', 'leukemia', 'lymphoma', 'melanoma',
  'carcinoma', 'meniscus', 'kidney injury', 'kidney disease', 'kidney failure', 'atrial fibrillation', 'diarrhoea',
  'diarrhea', 'inflammatory bowel disease', 'ulcerative colitis', 'IBD', 'IBS', 'irritable bowel syndrome',
  'anaemia', 'anemia', 'iron deficiency', 'fatty liver', 'cirrhosis', 'fracture', 'hip replacement', 'knee replacement',
  'low mood', 'suicidal', 'suicidal thoughts', 'self-harm', 'self harm', 'depressive', 'depressive episode', 'sprain',
  'ligament injury', 'concussion', 'disc prolapse', 'slipped disc', 'sciatica', 'back pain', 'bad back', 'coeliac',
  'celiac', 'coeliac disease', 'celiac disease', 'chemo', 'radiotherapy', 'pressure sore', 'pressure ulcer', 'DNACPR',
  'DNR', 'dialysis', 'eczema', 'chickenpox', 'measles', 'shingles', 'MS', 'diabetic', 'cystic fibrosis', 'cerebral palsy',
  "down's syndrome", 'down syndrome', 'sickle cell', 'tuberculosis', 'lupus', 'gout', 'osteoporosis', 'glaucoma',
  'cataract', 'cataracts', 'sleep apnoea', 'sleep apnea', 'insomnia', 'OCD', 'panic attacks', 'panic disorder',
  'postnatal depression', 'postpartum depression', 'psychosis', 'bipolar', 'personality disorder', 'dyspraxia',
  "tourette's", 'IVF', 'abortion', 'stillbirth', 'heart condition', 'heart disease', 'angina', 'pacemaker', 'hearing aid',
  'hearing aids', 'alcoholic', 'overdose', 'learning disability', 'learning disabilities', 'allergy', 'allergies',
  'intolerance', 'hysterectomy', 'mastectomy', 'vasectomy', 'tonsillitis', 'mental breakdown', 'nervous breakdown',
  'gender dysphoria', 'HRT',
  // English medication (brand names and INNs the endings below miss)
  'sertraline', 'citalopram', 'escitalopram', 'fluoxetine', 'paroxetine', 'venlafaxine', 'duloxetine', 'mirtazapine',
  'amitriptyline', 'Prozac', 'Zoloft', 'Lexapro', 'Xanax', 'Wellbutrin', 'clozapine', 'risperidone', 'aripiprazole',
  'quetiapine', 'olanzapine', 'lithium', 'lamotrigine', 'valproate', 'levetiracetam', 'carbamazepine', 'methylphenidate',
  'lisdexamfetamine', 'Adderall', 'Vyvanse', 'Concerta', 'donepezil', 'memantine', 'rivastigmine', 'ropinirole',
  'Sinemet', 'co-careldopa', 'levodopa', 'metformin', 'insulin', 'levothyroxine', 'Synthroid', 'Lanoxin', 'digoxin',
  'Movicol', 'laxido', 'furosemide', 'warfarin', 'paracetamol', 'acetaminophen', 'Tylenol', 'codeine', 'co-codamol',
  'naproxen', 'tramadol', 'morphine', 'oxycodone', 'zopiclone', 'prednisolone', 'prednisone', 'methotrexate',
  'salbutamol', 'Ventolin', 'EpiPen', 'Lipitor', 'Plavix', 'antidepressants', 'antidepressant',
  'antibiotics', 'antipsychotics', 'blood thinners', 'statins', 'methadone',
  // English criminal record
  'conviction', 'convictions', 'convicted', 'drink driving', 'drink-driving', 'drunk driving', 'DUI', 'DWI',
  'careless driving', 'dangerous driving', 'pleaded guilty', 'pleading guilty', 'suspended sentence', 'community order',
  'restraining order', 'prison sentence', 'jail', 'parole', 'probation officer', 'on bail', 'police caution',
  // medication (often used names; INN endings below)
  'Metformin', 'Insulin', 'Levodopa', 'L-Dopa', 'Sertralin', 'Citalopram', 'Escitalopram', 'Fluoxetin', 'Paroxetin',
  'Venlafaxin', 'Duloxetin', 'Mirtazapin', 'Amitriptylin', 'Bupropion', 'Quetiapin', 'Olanzapin', 'Risperidon',
  'Aripiprazol', 'Haloperidol', 'Clozapin', 'Lithium', 'Lamotrigin', 'Valproat', 'Valproinsäure', 'Levetiracetam',
  'Carbamazepin', 'Topiramat', 'Pregabalin', 'Gabapentin', 'Methylphenidat', 'Ritalin', 'Medikinet', 'Concerta',
  'Elvanse', 'Lisdexamfetamin', 'Atomoxetin', 'Lorazepam', 'Tavor', 'Diazepam', 'Valium', 'Alprazolam', 'Zopiclon',
  'Zolpidem', 'Tilidin', 'Tramadol', 'Morphin', 'Oxycodon', 'Fentanyl', 'Methadon', 'Buprenorphin', 'Subutex',
  'Ibuprofen', 'Ibu', 'Paracetamol', 'Aspirin', 'ASS', 'Diclofenac', 'Voltaren', 'Metamizol', 'Novalgin', 'Naproxen',
  'Cortison', 'Kortison', 'Prednisolon', 'Prednison', 'Methotrexat', 'MTX', 'Humira', 'Adalimumab', 'L-Thyroxin',
  'Levothyroxin', 'Euthyrox', 'Thyroxin', 'Marcumar', 'Phenprocoumon', 'Xarelto', 'Eliquis', 'Apixaban',
  'Rivaroxaban', 'Heparin', 'Clopidogrel', 'Bisoprolol', 'Metoprolol', 'Amlodipin', 'Ramipril', 'Enalapril',
  'Candesartan', 'Valsartan', 'Torasemid', 'HCT', 'Simvastatin', 'Atorvastatin', 'Omeprazol', 'Pantoprazol',
  'Salbutamol', 'Budesonid', 'Montelukast', 'Cetirizin', 'Loratadin', 'Sumatriptan', 'Ozempic', 'Wegovy',
  'Semaglutid', 'Mounjaro', 'Ticagrelor', 'Clexane', 'Enoxaparin', 'Melperon', 'Tiotropium', 'Spiriva', 'Epipen',
  'Novaminsulfon', 'Tamsulosin', 'Latanoprost', 'Allopurinol', 'Furosemid', 'Lyrica', 'Mirena','Truvada', 'PrEP', 'Viagra', 'Sildenafil', 'Tamoxifen', 'Letrozol', 'Antidepressiva',
  'Antidepressivum', 'Neuroleptika', 'Benzodiazepine', 'Opioide', 'Betablocker', 'Blutverdünner', 'Schilddrüsentabletten',
  // religion, belief
  'katholisch', 'evangelisch', 'protestantisch', 'orthodox', 'muslimisch', 'Muslim', 'Muslima', 'Muslimin', 'Moslem',
  'islamisch', 'jüdisch', 'Jude', 'Jüdin', 'buddhistisch', 'Buddhist', 'Buddhistin', 'hinduistisch', 'Hindu',
  'alevitisch', 'Alevit', 'Alevitin', 'jesidisch', 'Jeside', 'Jesidin', 'Zeugen Jehovas', 'Zeuge Jehovas',
  'freikirchlich', 'Freikirche', 'Mormone', 'Mormonin', 'atheistisch', 'Atheist', 'Atheistin', 'konfessionslos',
  'Kirchenaustritt', 'Catholic', 'Protestant', 'Jewish', 'Muslim', 'Christian', 'Buddhist', 'atheist',
  // sexual orientation, gender identity
  'schwul', 'lesbisch', 'bisexuell', 'homosexuell', 'heterosexuell', 'queer', 'trans', 'transgender', 'transsexuell',
  'nicht-binär', 'nichtbinär', 'non-binär', 'asexuell', 'pansexuell', 'intergeschlechtlich', 'Coming-out',
  'Geschlechtsangleichung', 'gay', 'lesbian', 'bisexual', 'non-binary', 'coming out',
  // criminal record
  'vorbestraft', 'Vorstrafe', 'Vorstrafen', 'Bewährung', 'Bewährungsstrafe', 'Haftstrafe', 'Gefängnis', 'Knast',
  'Haft', 'Strafbefehl', 'Führungszeugnis', 'criminal record',
];

// French terms (only in French or Spanish sentences; accent-free spellings
// are added below).
const TERMS_FR = [
  // illnesses and conditions
  'diabète', 'diabétique', 'diabétiques', 'diabète gestationnel', 'maladie de Parkinson', 'démence', 'épilepsie', 'épileptique',
  'tumeur', 'leucémie', 'lymphome', 'mélanome', 'carcinome', 'métastase', 'métastases', 'dépression', 'dépressif',
  'dépressive', 'burn-out', 'burnout', 'épuisement professionnel', 'trouble bipolaire', 'troubles bipolaires', 'bipolaire',
  'troubles anxieux', 'trouble anxieux', 'anxiété généralisée', "crise d'angoisse", "crises d'angoisse", 'attaques de panique',
  'trouble panique', 'TOC', 'trouble obsessionnel compulsif', 'troubles obsessionnels compulsifs', 'trouble dépressif',
  'troubles du comportement alimentaire', 'TCA', 'anorexie', 'anorexique', 'boulimie', 'boulimique', 'schizophrénie',
  'schizophrène', 'psychose', 'psychotique', 'TDAH', 'hyperactivité', 'autisme', 'autiste', 'TSA', 'dyslexie', 'dyslexique',
  'dyspraxie', 'dyscalculie', 'dysphasie', 'trisomie 21', 'trisomique', 'syndrome de Down', 'asthme', 'asthmatique', 'BPCO',
  'pneumonie', 'bronchiolite', 'tuberculose', 'mucoviscidose', 'allergie', 'allergies', 'allergique', 'allergiques',
  'intolérant', 'intolérante', 'eczéma', 'arthrose', 'arthrite',
  'polyarthrite', 'polyarthrite rhumatoïde', 'ostéoporose', 'hernie discale', 'sciatique', 'lombalgie', 'scoliose',
  'fibromyalgie', 'migraine', 'migraines', 'acouphènes', 'hypertension', 'hypertension artérielle', 'fibrillation auriculaire',
  'insuffisance cardiaque', 'infarctus', 'crise cardiaque', 'AVC', 'accident vasculaire cérébral', 'thrombose', 'phlébite',
  'embolie pulmonaire', 'angine de poitrine', 'sclérose en plaques', 'maladie de Crohn', 'rectocolite hémorragique',
  'côlon irritable', 'maladie cœliaque', 'maladie coeliaque', 'cœliaque', 'coeliaque', 'intolérance', 'reflux',
  'endométriose', 'SOPK', 'infertilité', 'fausse couche', 'fausse-couche', 'grossesse', 'enceinte', 'IVG', 'avortement',
  'prééclampsie', 'pré-éclampsie', 'hypothyroïdie', 'hyperthyroïdie', 'insuffisance rénale', 'dialyse', 'dialysé', 'dialysée',
  'hépatite', 'VIH', 'séropositif', 'séropositive', 'sida', 'SIDA', 'herpès', 'covid long', 'maladie de Lyme', 'incontinence',
  'apnée du sommeil', 'apnées du sommeil', 'narcolepsie', 'insomnie', 'obésité', 'obèse', 'anémie', 'glaucome', 'cataracte',
  'DMLA', 'malvoyant', 'malvoyante', 'non-voyant', 'non-voyante', 'malentendant', 'malentendante', 'sourd-muet', 'sourde-muette',
  'appareil auditif', 'appareils auditifs', 'implant cochléaire', 'paraplégique', 'tétraplégique', 'paralysé', 'paralysée',
  'fauteuil roulant', 'handicapé', 'handicapée', 'en situation de handicap', 'RQTH', 'invalidité', 'amputation', 'amputé',
  'amputée', 'prothèse', 'stimulateur cardiaque', 'greffe', 'greffé', 'greffée', 'rupture du ligament croisé',
  'rupture des ligaments croisés', 'rupture', 'entorse', 'fracture', 'commotion cérébrale', 'traumatisme crânien',
  'dépression post-partum', 'idées suicidaires', 'pensées suicidaires', 'tentative de suicide', 'suicidaire', 'automutilation',
  'scarification', 'scarifications', 'alcoolique', 'alcoolisme', 'alcoolo-dépendant', 'alcoolo-dépendante', 'dépendance',
  'toxicomane', 'toxicomanie', 'chimiothérapie', 'chimio', 'radiothérapie', 'immunothérapie', 'psychothérapie', 'sevrage',
  'désintoxication', 'désintox', 'otite', 'angine', 'gastro-entérite', 'varicelle', 'rougeole', 'oreillons', 'coqueluche',
  'rubéole', 'douleur thoracique', 'douleurs thoraciques', 'syndrome coronarien', 'arrêt maladie', 'opération',
  'intervention chirurgicale', 'chirurgie', 'chirurgie bariatrique',
  // medication
  'Doliprane', 'Dafalgan', 'Efferalgan', 'Kardégic', 'Brilique', 'Levothyrox', 'Lévothyrox', 'Lexomil', 'Seresta', 'Stilnox',
  'Deroxat', 'Seroplex', 'Effexor', 'Tercian', 'Risperdal', 'Abilify', 'Dépakine', 'Lamictal', 'Keppra', 'Ritaline',
  'Previscan', 'Sintrom', 'Coumadine', 'Ventoline', 'Seretide', 'Symbicort', 'Augmentin', 'Clamoxyl', 'Spifen', 'Advil',
  'Nurofen', 'Ixprim', 'Lamaline', 'insuline', 'metformine', 'Glucophage', 'Novorapid', 'Lantus', 'Laroxyl', 'Atarax',
  'Imovane', 'paracétamol', 'ibuprofène', 'tamoxifène', 'méthotrexate', 'méthadone', 'antidépresseur', 'antidépresseurs',
  'anxiolytique', 'anxiolytiques', 'neuroleptique', 'neuroleptiques', 'somnifères', 'anticoagulant', 'anticoagulants',
  'corticoïdes', 'cortisone',
  // religion, belief
  'juif', 'juive', 'juifs', 'juives', 'musulman', 'musulmane', 'musulmans', 'musulmanes', 'catholique', 'catholiques',
  'protestante', 'protestants', 'orthodoxe', 'bouddhiste', 'hindou', 'hindoue', 'athée', 'témoin de Jéhovah',
  'témoins de Jéhovah', 'évangélique', 'évangéliste', 'chrétien', 'chrétienne', 'islam',
  'judaïsme', 'ramadan', 'casher', 'kasher', 'sikh', 'mormon', 'mormone',
  // sexual orientation, gender identity
  'lesbienne', 'lesbiennes', 'homosexuel', 'homosexuelle', 'bisexuel', 'bisexuelle', 'hétérosexuel', 'hétérosexuelle', 'gays',
  'transgenre', 'transsexuel', 'transsexuelle', 'non-binaire', 'non binaire', 'asexuel', 'asexuelle', 'pansexuel',
  'pansexuelle', 'intersexe',
  // criminal record
  'casier judiciaire', 'garde à vue', 'mis en examen', 'mise en examen', 'bracelet électronique', 'prison', 'incarcéré',
  'incarcérée',
];

// Spanish terms (only in French or Spanish sentences).
const TERMS_ES = [
  // illnesses and conditions
  'diabético', 'diabética', 'diabéticos', 'diabetes gestacional', 'párkinson', 'alzhéimer', 'demencia', 'epilepsia',
  'epiléptico', 'epiléptica', 'cáncer', 'leucemia', 'linfoma', 'metástasis', 'depresión', 'depresivo', 'depresiva', 'ansiedad',
  'trastorno de ansiedad', 'ataques de pánico', 'ataque de pánico', 'trastorno bipolar', 'trastorno depresivo',
  'trastorno límite de la personalidad', 'trastorno obsesivo compulsivo', 'TOC', 'trastorno de la conducta alimentaria', 'TCA',
  'esquizofrenia', 'esquizofrénico', 'esquizofrénica', 'psicosis', 'TDAH', 'autismo', 'autista', 'TEA', 'dislexia',
  'discalculia', 'síndrome de Down', 'asma', 'asmático', 'asmática', 'EPOC', 'neumonía', 'tuberculosis', 'fibrosis quística',
  'alergia', 'alergias', 'alérgico', 'alérgica', 'alérgicos', 'alérgicas', 'intolerante', 'intolerantes', 'artrosis', 'osteoporosis', 'hernia discal', 'ciática', 'lumbalgia', 'escoliosis', 'fibromialgia',
  'migraña', 'migrañas', 'acúfenos', 'hipertensión', 'hipertensión arterial', 'tensión alta', 'fibrilación auricular',
  'insuficiencia cardiaca', 'insuficiencia cardíaca', 'infarto', 'ictus', 'derrame cerebral', 'trombosis', 'embolia',
  'embolia pulmonar', 'angina de pecho', 'esclerosis múltiple', 'ELA', 'enfermedad de Crohn', 'colitis ulcerosa',
  'colon irritable', 'celiaquía', 'celíaco', 'celíaca', 'celiaco', 'celiaca', 'intolerancia', 'reflujo', 'endometriosis',
  'ovario poliquístico', 'ovarios poliquísticos', 'infertilidad', 'aborto', 'aborto espontáneo', 'embarazo', 'embarazada',
  'interrupción del embarazo', 'preeclampsia', 'hipotiroidismo', 'hipertiroidismo', 'insuficiencia renal', 'diálisis',
  'hepatitis', 'VIH', 'seropositivo', 'seropositiva', 'sida', 'covid persistente', 'herpes zóster', 'incontinencia',
  'apnea del sueño', 'narcolepsia', 'insomnio', 'obesidad', 'anemia', 'cataratas', 'invidente', 'sordomudo', 'sordomuda',
  'audífono', 'audífonos', 'implante coclear', 'parapléjico', 'parapléjica', 'tetrapléjico', 'tetrapléjica', 'silla de ruedas',
  'movilidad reducida', 'discapacidad', 'discapacitado', 'discapacitada', 'minusválido', 'minusválida', 'grado de discapacidad',
  'grado de dependencia', 'amputación', 'prótesis', 'marcapasos', 'trasplante', 'rotura', 'fractura', 'esguince',
  'conmoción cerebral', 'traumatismo craneoencefálico', 'depresión posparto', 'ideas suicidas', 'intento de suicidio',
  'autolesiones', 'alcohólico', 'alcohólica', 'alcoholismo', 'adicción', 'drogadicto', 'drogadicta', 'drogadicción',
  'quimioterapia', 'quimio', 'radioterapia', 'inmunoterapia', 'psicoterapia', 'desintoxicación', 'varicela', 'sarampión',
  'paperas', 'tosferina', 'rubeola', 'dolor torácico', 'síndrome coronario', 'operación', 'intervención', 'cirugía',
  'cirugía bariátrica', 'dependencia',
  // medication
  'Adiro', 'Eutirox', 'Nolotil', 'Orfidal', 'Lexatin', 'Trankimazin', 'Enantyum', 'Dianben', 'Gelocatil', 'metformina',
  'insulina', 'ibuprofeno', 'tamoxifeno', 'furosemida', 'apixabán', 'rivaroxabán', 'sertralina', 'quetiapina', 'fluoxetina',
  'enoxaparina', 'levotiroxina', 'metadona', 'metotrexato', 'antidepresivo', 'antidepresivos', 'ansiolítico', 'ansiolíticos',
  'antipsicóticos', 'anticoagulantes', 'corticoides',
  // religion, belief
  'católico', 'católica', 'católicos', 'judío', 'judía', 'judíos', 'musulmán', 'musulmana', 'musulmanes', 'protestante',
  'evangélico', 'evangélica', 'ortodoxo', 'ortodoxa', 'budista', 'hindú', 'ateo', 'atea', 'agnóstico', 'agnóstica',
  'testigo de Jehová', 'testigos de Jehová', 'mormón', 'mormona', 'judaísmo', 'ramadán',
  // sexual orientation, gender identity
  'lesbiana', 'lesbianas', 'homosexual', 'heterosexual', 'transexual', 'transgénero', 'no binario', 'no binaria', 'asexual',
  'pansexual', 'intersexual', 'salir del armario',
  // criminal record
  'antecedentes penales', 'prisión', 'cárcel', 'libertad condicional', 'orden de alejamiento',
];

// Party or union membership: "Mitglied der SPD", "bin in der IG Metall".
const GROUPS = String.raw`SPD|CDU|CSU|FDP|AfD|Grünen|Grüne|Bündnis\s+90/Die\s+Grünen|Linken|Linke|Die\s+Linke|BSW|ÖVP|SPÖ|FPÖ|NEOS|SVP|FDP\.Die\s+Liberalen|Volt|Piraten(?:partei)?|DKP|NPD|Die\s+Partei|ver\.di|Verdi|IG\s+Metall|IG\s+BCE|IG\s+BAU|GEW|EVG|NGG|GdP|DGB|Marburger\s+Bund|dbb|Gewerkschaft|Labour(?:\s+Party)?|Conservatives?|Conservative\s+Party|Tory|Tories|Lib\s+Dems|Liberal\s+Democrats|SNP|Plaid\s+Cymru|Reform\s+UK|Green\s+Party|Greens|Sinn\s+Féin|Sinn\s+Fein|Fianna\s+Fáil|Fianna\s+Fail|Fine\s+Gael|Social\s+Democrats|DUP|SDLP|Alliance\s+Party|Democrats|Republicans|Democratic\s+Party|Republican\s+Party|Unison|UNISON|Unite|GMB|RCN|BMA|NEU|NASUWT|UCU|RMT|CWU|PCS|Usdaw|USDAW|INMO|SIPTU|Fórsa|Forsa|ASTI|Teamsters|SEIU|UAW|AFT|AFL-CIO|trade\s+union`;
const GROUP_NAME = new RegExp(String.raw`(?<![\p{L}])(?:${GROUPS})(?![\p{L}])`, 'gu');
// … in a sentence that says someone belongs to it or votes for it.
const JOINED = /(?<![\p{L}])(?:Mitglied\p{L}*|bin|sind|ist|war|eingetreten|ausgetreten|beitreten|trete|wähle|wählt|gewählt|Parteibuch|engagiere|aktiv|member|members|membership|joined|vote|voted|voting|rep|steward|canvass|canvassed|canvassing|campaigned|councillor|candidate)(?![\p{L}])/iu;
// Medical letters and findings.
const LETTER = /(?<![\p{L}])(?:Diagnosen?|Befund|Arztbrief|Entlassbrief|Medikation|Anamnese|Patient(?:in)?|Krankenakte|Epikrise|Diagnosis|Medications?|Discharge\s+summary|Impression|Consultant)(?![\p{L}])/u;

// French, Belgian, Swiss, Luxembourg and Spanish parties and unions, only in
// a French or Spanish sentence ("PS" is horsepower in German).
const GROUPS_RO = String.raw`CGT|CFDT|FO|Force\s+ouvrière|CFE-CGC|CFTC|SUD(?:[ \t-](?:Rail|Santé|Éducation|PTT|Solidaires))?|Solidaires|UNSA|FSU|SNES(?:-FSU)?|SNUipp(?:-FSU)?|PS|Parti\s+socialiste|LR|Les\s+Républicains|RN|Rassemblement\s+national|LFI|La\s+France\s+insoumise|France\s+insoumise|EELV|Les\s+Écologistes|Renaissance|MoDem|PCF|Parti\s+communiste(?:\s+français)?|NPA|Reconquête|Lutte\s+ouvrière|UDI|MR|Écolo|Ecolo|PTB|Les\s+Engagés|N-VA|Vlaams\s+Belang|CD&V|Vooruit|FGTB|CSC|CGSLB|PLR|UDC|Les\s+Vert-e-s|Les\s+Verts|Unia|Syna|CSV|LSAP|déi\s+gréng|OGBL|LCGB|CCOO|Comisiones\s+Obreras|UGT|CNT|USO|CSIF|ELA|LAB|CIG|PSOE|PP|Partido\s+Popular|Partido\s+Socialista|Vox|Podemos|Sumar|ERC|Junts|PNV|EH\s+Bildu|Bildu|BNG|Compromís|Ciudadanos|IU|Izquierda\s+Unida|Más\s+Madrid|CUP|Coalición\s+Canaria`;
const GROUP_NAME_RO = new RegExp(String.raw`(?<![\p{L}])(?:${GROUPS_RO})(?![\p{L}&])`, 'gu');
// Group names that are common words too: not at the start of a sentence ("Podemos ir …").
const GROUP_WORD_RO = /^(?:Podemos|Sumar|Renaissance|Ciudadanos|Solidaires|Unia|Ecolo|Écolo)$/u;
const JOINED_RO = /(?<![\p{L}])(?:membre|membres|adhérent|adhérente|adhérents|adhère|adhéré|adhésion|syndiqué|syndiquée|syndiqués|syndiquées|syndicaliste|militant|militante|militants|militantes|milite|militer|encarté|encartée|délégué|déléguée|délégués|déléguées|élu|élue|élus|candidat|candidate|vote|voté|votais|votera|voterai|votons|sympathisant|sympathisante|afiliado|afiliada|afiliados|afiliadas|afiliación|afiliarme|afiliarse|milito|miembro|miembros|delegado|delegada|delegados|delegadas|voto|voté|votado|votaré|votamos|votar|simpatizante|concejal|concejala|candidato|candidata|liberado|liberada|carné|carnet)(?![\p{L}])/iu;
// French and Spanish medical letters, findings, prescriptions.
const LETTER_RO = /(?<![\p{L}])(?:Diagnostic[ \t]*:|Diagnostics[ \t]*:|Antécédents|Traitement[ \t]*:|Ordonnance|Compte[ -]rendu|Patiente|Diagnósticos?|Antecedentes|Tratamiento|Informe\s+de\s+alta|INFORME\s+DE\s+ALTA|Informe\s+clínico|INFORME\s+CLÍNICO|Juicio\s+clínico|Paciente|Motivo\s+de\s+consulta|Parte\s+de\s+baja)(?![\p{L}])/u;
// Terms that only count with what they are of: "intolérance au lactose",
// "operación de cadera", "arrêt maladie pour burn-out" (not "rupture
// conventionnelle", "une entorse à la règle", "fracture numérique").
const NEEDS_AFTER_RO = new Set(['intolérance', 'intolerancia', 'rupture', 'rotura', 'opération', 'operación', 'intervención',
  'chirurgie', 'cirugía', 'greffe', 'trasplante', 'prothèse', 'prótesis', 'dépendance', 'dependencia', 'arrêt maladie',
  'entorse', 'fracture']);
// Adjectives of an allergy: only what someone is allergic to is the finding
// ("allergique à l'arachide"); alone the adjective itself.
const ALLERGIC_RO = new Set(['allergique', 'allergiques', 'alérgico', 'alérgica', 'alérgicos', 'alérgicas', 'alergico', 'alergica',
  'intolérant', 'intolérante', 'intolerante', 'intolerantes']);
// "enceinte" is also a loudspeaker or an enclosure: only after "suis", "est" …
const PREDICATE_RO = new Map([['enceinte', /(?<![\p{L}])(?:suis|es|est|était|étais|être|été|tombée|soit|sois|sera|serai|serait|reste|restée|déjà|encore|toujours|pas|femme|femmes|enfin)[ \t]+$/iu]]);
// "judías verdes" are green beans.
const NOT_AFTER_RO = new Map([['judía', /^[ \t]+verdes?(?![\p{L}])/iu], ['judías', /^[ \t]+verdes?(?![\p{L}])/iu]]);
// What a diagnosis is of: organs, allergens, causes ("cancer du sein",
// "alergia a los frutos secos", "TDAH de predominio inatento").
const BODY_RO = ['sein', 'seins', 'prostate', 'poumon', 'poumons', 'côlon', 'colon', 'rectum', 'foie', 'rein', 'reins', 'peau',
  'pancréas', 'cerveau', 'estomac', 'utérus', "col de l'utérus", 'ovaire', 'ovaires', 'testicule', 'vessie', 'thyroïde', 'gorge',
  'genou', 'genoux', 'hanche', 'épaule', 'cheville', 'poignet', 'coude', 'dos', 'nuque', 'bras', 'jambe', 'pied', 'fémur',
  'tibia', 'péroné', 'radius', 'col du fémur', 'ménisque', 'ligament croisé', 'ligaments croisés', "tendon d'Achille", 'cœur',
  'coeur', 'sommeil', 'fruits à coque', 'arachide', 'arachides', 'cacahuète', 'cacahuètes', 'gluten', 'lactose', 'pénicilline',
  'pollen', 'pollens', 'acariens', 'poils de chat', 'œufs', 'oeufs', 'œuf', 'oeuf', 'lait', 'fruits de mer', 'crustacés',
  'poisson', 'soja', 'sésame', 'kiwi', 'abeilles', 'guêpes', 'latex', 'aspirine', 'AINS', 'noix', 'alcool', 'drogues',
  'cannabis', 'cocaïne', 'héroïne', 'opioïdes', "jeux d'argent", 'burn-out', 'burnout', 'dépression', 'épuisement professionnel',
  'anxiété', 'mama', 'mamas', 'próstata', 'pulmón', 'pulmones', 'recto', 'hígado', 'riñón', 'riñones', 'piel', 'páncreas',
  'cerebro', 'estómago', 'útero', 'cuello uterino', 'ovario', 'ovarios', 'testículo', 'vejiga', 'tiroides', 'garganta', 'rodilla',
  'rodillas', 'cadera', 'hombro', 'tobillo', 'muñeca', 'codo', 'espalda', 'brazo', 'pierna', 'fémur', 'peroné', 'radio',
  'cúbito', 'menisco', 'ligamento cruzado', 'ligamento cruzado anterior', 'tendón de Aquiles', 'corazón', 'sueño',
  'frutos secos', 'cacahuete', 'cacahuetes', 'cacahuate', 'cacahuates', 'maní', 'lactosa', 'penicilina', 'polen', 'ácaros',
  'huevo', 'huevos', 'leche', 'marisco', 'mariscos', 'pescado', 'sésamo', 'abejas', 'avispas', 'látex', 'aspirina', 'AINE',
  'nueces', 'alcohol', 'drogas', 'cocaína', 'heroína', 'opioides', 'juego', 'depresión', 'ansiedad', 'estrés',
  'predominio inatento', 'predominio hiperactivo', 'predominio hiperactivo-impulsivo', 'predominio combinado',
  'presentación combinada'];
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const altOf = (list) => [...new Set(list)].sort((a, b) => b.length - a.length)
  .map((s) => escapeRe(s).replace(/\s+/g, String.raw`[ \t]+`).replace(/['’]/g, "['’]")).join('|');
// "du sein", "de la hanche", "a los frutos secos", "pour burn-out", "con ciática".
const CONNECT_RO = String.raw`(?:de[ \t]+la|de[ \t]+l['’]|de[ \t]+los|de[ \t]+las|a[ \t]+la|a[ \t]+los|a[ \t]+las|à[ \t]+la|à[ \t]+l['’]|del|des|du|de|d['’]|aux|au|à|al|a|pour|por|con|avec)`;
const COMPLEMENT_RO = new RegExp(String.raw`^[ \t]+${CONNECT_RO}[ \t]*(?=\S)`, 'iu');
const BODY_AT = new RegExp(String.raw`^(?:${altOf(BODY_RO)})(?![\p{L}\p{N}])`, 'iu');
// Adjectives after a French or Spanish diagnosis ("syndrome coronarien aigu",
// "fibrilación auricular permanente", "catholique pratiquant"); severity words
// ("sévère", "leve") stay outside.
const ADJ_RO = ['aigu', 'aiguë', 'aigüe', 'aigus', 'chronique', 'chroniques', 'récidivant', 'récidivante', 'récurrent', 'récurrente',
  'persistant', 'persistante', 'permanent', 'permanente', 'paroxystique', 'généralisé', 'généralisée', 'majeur', 'majeure',
  'hémorragique', 'mécanique', 'rhumatoïde', 'auriculaire', 'cardiaque', 'rénal', 'rénale', 'pulmonaire', 'thoracique',
  'thoraciques', 'gestationnel', 'gestationnelle', 'métastatique', 'infiltrant', 'infiltrante', 'invasif', 'invasive', 'droit',
  'droite', 'gauche', 'bilatéral', 'bilatérale', 'antérieur', 'antérieure', 'postérieur', 'postérieure', 'distal', 'distale',
  'proximal', 'proximale', 'pratiquant', 'pratiquante', 'pratiquants', 'pratiquantes', 'insulinodépendant',
  'insulinodépendante', 'décompensé', 'décompensée', 'post-traumatique', 'obsessionnel', 'compulsif', 'alimentaire',
  'alimentaires', 'cérébral', 'cérébrale', 'coronarien', 'ischémique', 'agudo', 'aguda', 'crónico', 'crónica', 'crónicos',
  'crónicas', 'recurrente', 'recidivante', 'persistente', 'paroxística', 'generalizado', 'generalizada', 'mayor', 'hemorrágico',
  'hemorrágica', 'mecánico', 'mecánica', 'reumatoide', 'auricular', 'cardiaca', 'cardíaca', 'cardiaco', 'cardíaco', 'renal',
  'pulmonar', 'torácico', 'torácica', 'gestacional', 'metastásico', 'metastásica', 'invasivo', 'invasiva', 'derecho', 'derecha',
  'izquierdo', 'izquierda', 'bilateral', 'anterior', 'posterior', 'practicante', 'practicantes', 'insulinodependiente',
  'descompensado', 'descompensada', 'postraumático', 'postraumática', 'obsesivo', 'compulsivo', 'alimentaria', 'isquémico',
  'isquémica', 'cerebral', 'mórbida', 'mórbido'];
const ADJ_AT = new RegExp(String.raw`^[ \t]+(?:${altOf(ADJ_RO)})(?![\p{L}\p{N}])`, 'iu');
// "del 65 %", "à 80 %" after "grado de discapacidad", "taux d'incapacité".
const PERCENT_RO = /^[ \t]+(?:del|de|à|au|a)[ \t]+\d+(?:[.,]\d+)?[ \t]?%/u;
// Medical word endings of French and Spanish ("lumbalgia", "cardiopatía",
// "sertralina", "apixabán", "artrosis", "leucemia").
const ENDINGS_RO = /^[\p{L}-]{3,}(?:itis|algia|patía|plejía|plejia|plégie|emia|émie|ectomía|osis|statina|oxetina|faxina|apina|zepina|dipina|tidina|idona|cilina|micina|floxacino|profeno|parina|xabán|sartán|tralina|gliptina|oxétine|traline|gliptine|mycine|floxacine|profène|xaban)$/iu;
const NOT_MEDICAL_RO = new Set(['dosis', 'diagnosis', 'prognosis', 'simbiosis', 'apoteosis', 'metamorfosis', 'hipnosis', 'ósmosis',
  'osmosis', 'nostalgia', 'academia', 'epidemia', 'pandemia', 'endemia', 'blasfemia', 'bohemia', 'académie',
  'épidémie', 'pandémie', 'endémie', 'simpatía', 'empatía', 'apatía', 'antipatía', 'telepatía', 'homeopatía', 'osteopatía',
  'génesis', 'sinopsis', 'tesis', 'hipótesis', 'análisis', 'crisis', 'glucemia', 'glycémie']);
// English terms that name a service or a cause rather than someone's condition:
// "diabetes education course", "cancer research", "MS Teams".
const NOT_AFTER = /^[ \t]+(?:education|clinic|nurse|nurses|team|service|services|course|centre|center|unit|ward|charity|charities|awareness|research|support\s+group|UK|Ireland|society|association|foundation|trust|month|week|day|screening|serology|test|tests|testing|policy|policies|act|discrimination|of[ \t]+(?:assets|goods|property)|notice|Teams|Office|Word|Excel|Outlook|Access|SQL|Paint|DOS|Edge|Project|Visio)(?![\p{L}])/iu;
// English adjectives and nouns that belong to a diagnosis in front of it
// ("vascular dementia", "breast cancer", "registered blind", "right ankle sprain").
const EN_BEFORE = new Set(['vascular', 'moderate', 'mild', 'severe', 'chronic', 'acute', 'generalised', 'generalized',
  'passive', 'active', 'recurrent', 'major', 'early-onset', 'late-onset', 'community-acquired', 'bloody', 'inflammatory',
  'metastatic', 'advanced', 'secondary', 'suspected', 'bilateral', 'lumbar', 'cervical', 'paranoid', 'postnatal',
  'gestational', 'juvenile', 'rheumatoid', 'registered', 'breast', 'bowel', 'lung', 'prostate', 'skin', 'ovarian',
  'cervical', 'pancreatic', 'liver', 'brain', 'blood', 'bone', 'stomach', 'kidney', 'thyroid', 'testicular', 'hip', 'knee',
  'ankle', 'wrist', 'shoulder', 'back', 'neck', 'left', 'right', 'dental', 'social', 'clinical', 'manic', 'deep',
  'lateral', 'iron', 'deficiency', 'peanut', 'nut', 'egg', 'penicillin', 'milk', 'dairy', 'gluten', 'lactose', 'shellfish',
  'sesame', 'latex', 'pollen', 'wheat', 'soya', 'soy', 'bee', 'wasp', 'second', 'third', 'first', 'ectopic', 'twin',
  'previous', 'undisclosed', 'spent', 'unspent', 'drink-driving', 'motoring', 'heart', 'chest', 'ear', 'eye', 'urinary',
  'pelvic', 'spinal', 'type', 'post-traumatic', 'obsessive', 'compulsive', 'borderline', 'emotionally', 'unstable']);
// "allergy" and the like only with what someone is allergic to.
const NEEDS_BEFORE = new Set(['allergy', 'allergies', 'intolerance']);

// Word endings of medical terms (whole word, at least 3 letters before).
const ENDINGS = /^[\p{L}-]{3,}(?:itis|ämie|algie|pathie|plegie|phobie|störung|störungen|syndrom|insuffizienz|sklerose|karzinom|tumor|krebs|erkrankung|infektion|entzündung|allergie|unverträglichkeit|intoleranz|abhängigkeit|sucht|lähmung|infarkt|operation|ektomie|ruptur|fraktur|entzug|diabetes|asthmas?|osin|prost|mab|tinib|mycin|floxacin|gliptin|gliflozin|parin|xaban|tidin|lukast|setron|profen|coxib|aemia|pathy|plegia|ectomy|otomy|oplasty|pezil|inirole|cycline|(?:pril|tidin|idon|sartan|olol|statin|prazol|azepam|oxetin|faxin|thyroxin|triptan|cillin|dipin|zepin|apin)e?)$/iu;
// Generic last parts: "Lese-Rechtschreib-Störung" is medical, "Störung" alone not.
const GENERIC_PART = new Set(['störung', 'störungen', 'sucht', 'erkrankung', 'infektion', 'allergie', 'abhängigkeit',
  'syndrom', 'tumor', 'krebs', 'operation']);
// Words with such endings that are not medical.
const NOT_MEDICAL = new Set(['störung', 'störungen', 'betriebsstörung', 'netzwerkstörung', 'funkstörung', 'ruhestörung',
  'tumor', 'krebs', 'sucht', 'erkrankung', 'infektion', 'allergie', 'abhängigkeit', 'syndrom', 'kohlenmonoxid',
  'netzstörung', 'stromstörung', 'serverstörung', 'empfangsstörung', 'bildstörung', 'tonstörung', 'verkehrsstörung',
  'gleichstörung', 'signalstörung', 'zugstörung', 'bahnstörung', 'sehnsucht', 'eifersucht', 'neugier', 'gefallsucht',
  'habsucht', 'herrschsucht', 'selbstsucht', 'streitsucht', 'tobsucht', 'kontrollsucht', 'nostalgie', 'sympathie',
  'antipathie', 'empathie', 'telepathie', 'homöopathie', 'homoeopathie', 'osteopathie', 'naturheilkunde', 'kooperation',
  'militäroperation', 'rettungsoperation', 'rechenoperation', 'geheimoperation', 'datenbankoperation', 'struktur',
  'reparatur', 'tastatur', 'kultur', 'natur', 'frisur', 'figur', 'prozedur', 'zensur', 'abitur', 'agentur', 'konjunktur',
  'literatur', 'temperatur', 'signatur', 'architektur', 'infrastruktur', 'rapin', 'kapin', 'rapine',
  'sympathy', 'empathy', 'telepathy', 'apathy', 'antipathy', 'homeopathy', 'osteopathy', 'naturopathy', 'dichotomy',
  'télépathie', 'homéopathie', 'ostéopathie', 'naturopathie', 'homophobie', 'xénophobie', 'transphobie', 'islamophobie',
  'lapine', 'sapine']);


const fold = (s) => s.toLowerCase();
// French elision before a word: "l'amoxicilline", "d'asthme", "qu'il".
const ELISION = /^(?:[ldjmnstc]|qu|jusqu|lorsqu|puisqu)['’](?=\p{L})/iu;
const LIST = new Map(); // first word (folded) -> [{ toks, ro }]
const addTerm = (t, ro) => {
  const toks = t.split(/\s+/).map((w) => fold(w.replace(ELISION, '')));
  if (!LIST.has(toks[0])) LIST.set(toks[0], []);
  LIST.get(toks[0]).push({ toks, ro });
};
for (const t of new Set(TERMS)) addTerm(t, false);
// French and Spanish terms only in French or Spanish sentences, also without
// accents ("diabete", "depresion"); not past participles ("handicape",
// "paralyse" are verbs).
const plain = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').normalize('NFC');
for (const t of new Set([...TERMS_FR, ...TERMS_ES])) {
  addTerm(t, true);
  if (plain(t) !== t && !/é[es]?$/u.test(t)) addTerm(plain(t), true);
}
// Short or ambiguous terms only when written exactly as listed.
const EXACT = new Set(['ALS', 'ASS', 'HCT', 'MTX', 'ADS', 'AIDS', 'HIV', 'COPD', 'PCOS', 'PTBS', 'ADHS', 'ADHD', 'PTSD',
  'Haft', 'trans', 'Reha', 'blind', 'deaf', 'PrEP', 'MS', 'IBD', 'IBS', 'OCD', 'DNR', 'DUI', 'DWI', 'IVF', 'HRT', 'DNACPR',
  'AVC', 'TOC', 'TCA', 'TSA', 'TEA', 'TDAH', 'BPCO', 'EPOC', 'SOPK', 'IVG', 'VIH', 'DMLA', 'RQTH', 'ELA', 'SIDA']);
const EXACT_FOLDED = new Map([...EXACT].map((t) => [t.toLowerCase(), t]));

const WORD = /[\p{L}\p{N}][\p{L}\p{M}\p{N}'’]*(?:[-/][\p{L}\p{N}][\p{L}\p{M}\p{N}'’]*)*/gu;
// A dose or segment after a term: "Ibu 800", "Bandscheibenvorfall L5/S1", "Pflegegrad 3",
// "Doliprane 2,4 %", "Amoxicilline 250 mg/5 ml".
const TAIL = /^[ \t]?(?:\d+(?:[.,]\d+)?(?:\/\d+)?[ \t]?(?:mg|µg|mcg|ml|mL|g|IE|UI|i\.E\.|units?|sachets?|tablets?|puffs?|%)?(?:\/[ \t]?\d+(?:[.,]\d+)?[ \t]?(?:ml|mL|g|l))?|[CLTHS]\d(?:\/[CLTHS]?\d)?(?:-[CLTHS]?\d)?)(?![\p{L}\p{N}])/u;
// Qualifiers after a diagnosis: "mellitus", "Typ 2", "Stadium 3b", "NYHA III", "rechts", "mit Aura",
// "de type 1", "tipo 2".
const QUALIFIER = /^(?:[ \t]+(?:mellitus|Typ[ \t]?[12]|(?:de[ \t]+)?(?:type|tipo)[ \t]?(?:[12]|II?)|Stadium[ \t]+[0-9IVX]+[a-c]?|NYHA[ \t]+[IV]+|GOLD[ \t]+[IV]+|Grad[ \t]+[0-9IV]+|rechts|links|li\.|re\.|beidseits|bds\.|basal|mit[ \t]+Aura|ohne[ \t]+Aura|der[ \t]+(?:Prostata|Lunge|Brust|Leber|Niere|Schilddrüse)|aspart|glargin)(?![\p{L}\p{N}]))/u;
// An adjective before a diagnosis ("chronischer", "Generalisierte", "akuten").
const ADJECTIVE = /^[\p{L}]{3,}(?:e|er|en|es|em)$/u;
const NOT_ADJECTIVE = new Set(['die', 'der', 'den', 'dem', 'des', 'eine', 'einer', 'einen', 'einem', 'eines', 'meine', 'meiner',
  'meinen', 'meinem', 'meines', 'deine', 'deiner', 'deinen', 'seine', 'seiner', 'seinen', 'seinem', 'seines', 'ihre', 'ihrer',
  'ihren', 'ihrem', 'ihres', 'unsere', 'unserer', 'unseren', 'unserem', 'unseres', 'keine', 'keiner', 'keinen', 'keinem',
  'diese', 'dieser', 'diesen', 'diesem', 'dieses', 'jede', 'jeder', 'jeden', 'jedem', 'alle', 'aller', 'allen', 'viele',
  'vielen', 'einige', 'einigen', 'wegen', 'habe', 'haben', 'hatte', 'hatten', 'leide', 'leiden', 'unter', 'oder', 'aber',
  'wieder', 'immer', 'neben', 'nehme', 'nehmen', 'gegen', 'ohne', 'seine', 'sowie', 'heute', 'gestern', 'morgen', 'seiten',
  'ganze', 'ganzen', 'welche', 'welcher', 'welchen', 'solche', 'solchen', 'andere', 'anderen', 'beide', 'beiden', 'hier',
  'beginnende', 'bekannte', 'bekannter', 'bekannten', 'genannte', 'genannten', 'oben', 'unten', 'außen', 'innen', 'leicht',
  'over', 'under', 'after', 'the', 'other', 'there', 'where', 'here', 'have', 'were', 'whether', 'later', 'never']);
// English prose around a spot (German adjective endings mean nothing there: "take", "over").
const EN_FN = /(?<![\p{L}])(?:the|and|with|was|has|have|is|are|of|my|his|her|for|to|on|at|from|been|will)(?![\p{L}])/giu;
const englishAt = (text, at) => !germanAt(text, at)
  && (text.slice(Math.max(0, at - 200), at + 200).match(EN_FN) || []).length >= 2;
// "Lithium-Akku" is not a medicine.
const TECH_AFTER = /^-?(?:Akku|Ionen|Batterie|Polymer|Zelle|battery|ion)/iu;
// English nouns that complete a diagnosis after it: "cancer treatment", "panic attack".
const EN_AFTER = /^[ \t](?:disease|syndrome|disorder|treatment|episode|allergy|allergies|intolerance|attacks?|user|conviction|convictions|anaemia|anemia)(?![\p{L}\p{N}])/iu;
// Words that cannot name what someone is allergic to.
const NOT_ALLERGEN = new Set(['a', 'an', 'the', 'any', 'no', 'some', 'my', 'your', 'his', 'her', 'their', 'our', 'its', 'of',
  'with', 'has', 'have', 'had', 'for', 'and', 'or', 'severe', 'mild', 'known', 'other', 'new', 'common', 'seasonal', 'food',
  'drug', 'these', 'those', 'this', 'that', 'what', 'which', 'about', 'from', 'to', 'is', 'are', 'was', 'were']);

/** A word that is medical by its ending (compounds: "Lese-Rechtschreib-Störung", "Ampicillin/Sulbactam"). */
function medical(raw) {
  if (NOT_MEDICAL.has(fold(raw)) || GENERIC_PART.has(fold(raw))) return false;
  return raw.split('/').some((part) => {
    if (!ENDINGS.test(part)) return false;
    const last = fold(part.split('-').pop());
    return !NOT_MEDICAL.has(fold(part)) && (!NOT_MEDICAL.has(last) || GENERIC_PART.has(last));
  });
}

/** A French or Spanish word that is medical by its ending ("lumbalgia", "sertralina"). */
const medicalRo = (raw) => ENDINGS_RO.test(raw) && !NOT_MEDICAL_RO.has(fold(raw));

function sentences(text) {
  const out = [];
  for (const m of text.matchAll(/[^.!?\n]+(?:[.!?]+|\n|$)/gu)) out.push({ start: m.index, end: m.index + m[0].length, s: m[0] });
  return out;
}

// English function words: a line without any is no English sentence.
const EN_WORDS = /(?<![\p{L}])(?:the|and|is|are|was|were|of|to|you|for|with|my|your|it|this|that|have|has|at|be|will|can|please|we|our|from|not|but|if|i|he|she|they|his|her|their|in|by)(?![\p{L}])/iu;

const DE_WORDS = /(?<![\p{L}])(?:und|der|die|das|ist|ich|nicht|mit|für|ein|eine|auf|wir|sie|du)(?![\p{L}])/iu;

/**
 * A French or Spanish sentence. A line of a French or Spanish medical letter
 * without function words ("Diagnóstico principal: insuficiencia cardiaca")
 * counts too, where languageAt would fall back to English.
 */
function isRomance(text, at) {
  const l = languageAt(text, at);
  if (l === 'fr' || l === 'es') return true;
  if (l !== 'en' || EN_WORDS.test(sentenceAround(text, at)) || germanAt(text, at)) return false;
  // a short text with French or Spanish letters and no English word at all:
  // "La Dra. Pons me ha mandado metformina 850 mg dos veces al día."
  return romanceText(text);
}

let romanceCached = { text: null, value: false };
/** A French or Spanish medical letter, or a text with their letters and no English or German word (one text cached). */
function romanceText(text) {
  if (romanceCached.text !== text) {
    const value = LETTER_RO.test(text)
      || (/[¿¡ñçœàèùâêîôûáíóú]/iu.test(text) && !EN_WORDS.test(text) && !DE_WORDS.test(text));
    romanceCached = { text, value };
  }
  return romanceCached.value;
}

/** A French or Spanish cue ("je", "mi hijo") in a French or Spanish sentence. */
function romanceCue(text) {
  let n = 0;
  for (const m of text.matchAll(CUE_RO)) {
    if (isRomance(text, m.index)) return true;
    if (++n >= 20) break;
  }
  return false;
}

const GAP = /^[ \t]+$/;
// "crise d'angoisse": an elided article between the words of a term.
const GAP_RO = /^[ \t]+(?:(?:[dl]|qu)['’])?$/u;

/** End of a listed term starting at words[i] (multi-word terms, compounds), or -1. */
function listEnd(text, words, i, ro) {
  const w = words[i];
  const usable = (t) => ro || !t.ro;
  const whole = (LIST.get(fold(w.raw)) || []).filter(usable);
  // "Lithium-Tabletten": the first part of a compound counts too.
  const head = !whole.length && w.raw.includes('-')
    ? (LIST.get(fold(w.raw.split('-')[0])) || []).filter((t) => usable(t) && t.toks.length === 1) : [];
  let end = -1;
  for (const { toks } of whole.length ? whole : head) {
    let e = whole.length ? w.end : w.start + w.raw.indexOf('-');
    let ok = true;
    for (let k = 1; ok && k < toks.length; k++) {
      const v = words[i + k];
      if (!v || !(ro ? GAP_RO : GAP).test(text.slice(e, v.start)) || fold(v.raw) !== toks[k]) ok = false;
      else e = v.end;
    }
    if (ok && e > end) end = e;
  }
  if (end > 0 && EXACT_FOLDED.has(fold(text.slice(w.start, end))) && !EXACT.has(text.slice(w.start, end))) end = -1;
  return end;
}

/**
 * What a French or Spanish diagnosis is of, right after it: "du sein",
 * "a los frutos secos", "pour burn-out", "con ciática". { start, end } of
 * the part after the preposition, or null.
 */
function complementRo(text, words, end) {
  const c = COMPLEMENT_RO.exec(text.slice(end));
  if (!c) return null;
  const at = end + c[0].length;
  const b = BODY_AT.exec(text.slice(at));
  // "au sein de" (within) is no breast
  if (b && !(/^(?:sein|seno)$/iu.test(b[0]) && /^[ \t]+d(?:e|u|es|['’])/iu.test(text.slice(at + b[0].length)))) {
    return { start: at, end: at + b[0].length };
  }
  const k = words.findIndex((v) => v.start === at);
  const e = k >= 0 ? listEnd(text, words, k, true) : -1;
  return e > at ? { start: at, end: e } : null;
}

/** Adjectives, qualifiers, percentages and complements after a French or Spanish diagnosis. */
function extendRo(text, words, end) {
  for (let n = 0; n < 8; n++) {
    const rest = text.slice(end);
    const m = ADJ_AT.exec(rest) || QUALIFIER.exec(rest) || PERCENT_RO.exec(rest);
    if (m) { end += m[0].length; continue; }
    const c = complementRo(text, words, end);
    if (!c) break;
    end = c.end;
  }
  return end;
}

/**
 * Special-category terms in sentences about someone.
 * @param {string} text
 * @param {object} [o]
 * @param {Array<{start,end}>} [o.persons]  person findings (a named person makes a sentence personal)
 * @returns {Array<{start,end,kind:'OTHER',source:'pattern'}>}
 */
function findSpecial(text, o = {}) {
  if (typeof text !== 'string' || !text) return [];
  const persons = o.persons || [];
  const personIn = startsIn(persons);
  const out = [];
  const add = (start, end) => {
    if (!out.some((x) => start < x.end && end > x.start)) out.push({ start, end, kind: 'OTHER', source: 'pattern' });
  };
  // A text about someone (a cue, a named person, a medical letter) makes
  // every sentence in it count that does not just ask for an explanation.
  if (!persons.length && !CUE.test(text) && !LETTER.test(text) && !LETTER_RO.test(text) && !romanceCue(text)) return [];
  for (const sen of sentences(text)) {
    const named = personIn(sen.start, sen.end);
    const ro = isRomance(text, sen.start + Math.max(0, sen.s.search(/\S/)));
    // Words before this offset only ask about what follows ("Explique-moi ce compte rendu : …").
    let from = sen.start;
    if (ro) {
      if (GENERAL_RO.test(sen.s) && !named && !ABOUT_RO.test(sen.s)) {
        const cut = /[:«“"]/u.exec(sen.s);
        const rest = cut ? sen.s.slice(cut.index + 1) : '';
        if (!cut || !/\p{L}/u.test(rest) || GENERAL_RO.test(rest)) continue;
        from = sen.start + cut.index + 1;
      }
    } else {
      if (GENERAL.test(sen.s) && !named) continue;
      if (GENERAL_EN.test(sen.s) && !named && !ABOUT_SOMEONE.test(sen.s)) continue;
    }
    if (JOINED.test(sen.s)) {
      for (const m of sen.s.matchAll(GROUP_NAME)) add(sen.start + m.index, sen.start + m.index + m[0].length);
    }
    if (ro && JOINED_RO.test(sen.s)) {
      for (const m of sen.s.matchAll(GROUP_NAME_RO)) {
        const before = sen.s.slice(0, m.index);
        const after = sen.s.slice(m.index + m[0].length);
        if (/^[ \t]*(?::|\d)/u.test(after)) continue; // "PS : …", "RN 7"
        if (GROUP_WORD_RO.test(m[0]) && /^[\s¿¡«"“„]*$/u.test(before)) continue; // "Podemos ir …"
        add(sen.start + m.index, sen.start + m.index + m[0].length);
      }
    }
    const words = [];
    for (const m of sen.s.matchAll(WORD)) {
      const at = sen.start + m.index;
      if (at < from) continue;
      // "l'amoxicilline", "d'asthme": the word after the elided article
      const el = ro ? ELISION.exec(m[0]) : null;
      words.push(el ? { start: at + el[0].length, end: at + m[0].length, raw: m[0].slice(el[0].length) }
        : { start: at, end: at + m[0].length, raw: m[0] });
    }
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      let end = listEnd(text, words, i, ro);
      if (end < 0 && medical(w.raw)) end = w.end;
      if (end < 0 && ro && medicalRo(w.raw)) end = w.end;
      if (end < 0) {
        // inflected: "Muslimischen", "evangelischer"
        const stem = fold(w.raw).replace(/(?:e|er|en|es|em)$/u, '');
        if (stem !== fold(w.raw) && (LIST.get(stem) || []).some((t) => t.toks.length === 1 && (ro || !t.ro)) && !EXACT_FOLDED.has(stem)) {
          end = w.end;
          // an inflected adjective takes its noun along: "depressive Störung", "Muslimischen Gemeinde"
          const noun = words[i + 1];
          if (!ro && noun && /^[ \t]$/.test(text.slice(end, noun.start)) && /^\p{Lu}\p{Ll}/u.test(noun.raw)) end = noun.end;
        }
      }
      if (end < 0) continue;
      if (TECH_AFTER.test(text.slice(end))) continue;
      if (/^[ \t]*:/.test(text.slice(end))) continue; // a heading ("Allergie: Penicillin")
      if (ro) {
        const key = fold(text.slice(w.start, end)).replace(/\s+/g, ' ');
        const pred = PREDICATE_RO.get(key);
        if (pred && !pred.test(text.slice(Math.max(0, w.start - 40), w.start))) continue; // "une enceinte Bluetooth"
        const notAfter = NOT_AFTER_RO.get(key);
        if (notAfter && notAfter.test(text.slice(end))) continue; // "judías verdes"
        let start = w.start;
        const comp = complementRo(text, words, end);
        if (ALLERGIC_RO.has(key) && comp) ({ start, end } = comp); // "allergique à l'arachide"
        else if (NEEDS_AFTER_RO.has(key) && !comp) continue; // "rupture conventionnelle"
        const tail = TAIL.exec(text.slice(end));
        if (tail) end += tail[0].length;
        end = extendRo(text, words, end);
        add(start, end);
        while (i + 1 < words.length && words[i + 1].start < end) i++;
        continue;
      }
      if (NOT_AFTER.test(text.slice(end))) continue; // "diabetes education course", "MS Teams"
      if (/^disabilit/i.test(w.raw) && /^[ \t]+under(?![\p{L}])/iu.test(text.slice(end))) continue; // the legal term
      const after = EN_AFTER.exec(text.slice(end));
      if (after) end += after[0].length;
      const tail = TAIL.exec(text.slice(end));
      if (tail) end += tail[0].length;
      for (let q = QUALIFIER.exec(text.slice(end)); q; q = QUALIFIER.exec(text.slice(end))) end += q[0].length;
      // "chronischer Niereninsuffizienz", "Rezidivierende depressive Störung", "Brust- und Eierstockkrebs",
      // "generalised anxiety disorder", "right ankle sprain"
      let start = w.start;
      for (let k = i - 1, n = 0; k >= 0 && n < 3; k--, n++) {
        const v = words[k];
        const en = EN_BEFORE.has(fold(v.raw));
        if (!/^[ \t]$/.test(text.slice(v.end, start))) break;
        if (!en && (n === 2 || !ADJECTIVE.test(v.raw) || NOT_ADJECTIVE.has(fold(v.raw)) || englishAt(text, v.start))) break;
        // a capitalised adjective only at the start of a line or list item
        if (/^\p{Lu}/u.test(v.raw) && !/(?:^|[\n:,;(.!?])[ \t]*$/u.test(text.slice(Math.max(0, v.start - 3), v.start))) break;
        start = v.start;
      }
      // "egg allergy", "nut allergies": allergy needs what it is to
      if (NEEDS_BEFORE.has(fold(w.raw)) && start === w.start) {
        const v = words[i - 1];
        if (!v || !/^[ \t]$/.test(text.slice(v.end, w.start)) || !/^[\p{L}-]{2,}$/u.test(v.raw) || NOT_ALLERGEN.has(fold(v.raw))
          || NOT_ADJECTIVE.has(fold(v.raw))) continue;
        start = v.start;
      }
      // "11 weeks pregnant"
      const weeks = /(?:\d{1,2}|[a-z]+)[ \t]+weeks?[ \t]+$/iu.exec(text.slice(Math.max(0, start - 20), start));
      if (weeks && fold(w.raw) === 'pregnant') start -= weeks[0].length;
      const pair = /([\p{L}]+-[ \t]+(?:und|oder|and|or)[ \t]+)$/u.exec(text.slice(Math.max(0, start - 40), start));
      if (pair) start -= pair[1].length;
      add(start, end);
      while (i + 1 < words.length && words[i + 1].start < end) i++;
    }
  }
  // "Z.n. Oberschenkelhalsfraktur" (status after …) belongs to the finding.
  for (const x of out) {
    const zn = /Z\.[ \t]?n\.[ \t]+$/u.exec(text.slice(Math.max(0, x.start - 8), x.start));
    if (zn) x.start -= zn[0].length;
  }
  return out.sort((a, b) => a.start - b.start);
}

module.exports = { findSpecial, isRomance };
