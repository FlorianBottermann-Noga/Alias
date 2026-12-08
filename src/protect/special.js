'use strict';

const { germanAt } = require('./places');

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

// Party or union membership: "Mitglied der SPD", "bin in der IG Metall".
const GROUPS = String.raw`SPD|CDU|CSU|FDP|AfD|Grünen|Grüne|Bündnis\s+90/Die\s+Grünen|Linken|Linke|Die\s+Linke|BSW|ÖVP|SPÖ|FPÖ|NEOS|SVP|FDP\.Die\s+Liberalen|Volt|Piraten(?:partei)?|DKP|NPD|Die\s+Partei|ver\.di|Verdi|IG\s+Metall|IG\s+BCE|IG\s+BAU|GEW|EVG|NGG|GdP|DGB|Marburger\s+Bund|dbb|Gewerkschaft|Labour(?:\s+Party)?|Conservatives?|Conservative\s+Party|Tory|Tories|Lib\s+Dems|Liberal\s+Democrats|SNP|Plaid\s+Cymru|Reform\s+UK|Green\s+Party|Greens|Sinn\s+Féin|Sinn\s+Fein|Fianna\s+Fáil|Fianna\s+Fail|Fine\s+Gael|Social\s+Democrats|DUP|SDLP|Alliance\s+Party|Democrats|Republicans|Democratic\s+Party|Republican\s+Party|Unison|UNISON|Unite|GMB|RCN|BMA|NEU|NASUWT|UCU|RMT|CWU|PCS|Usdaw|USDAW|INMO|SIPTU|Fórsa|Forsa|ASTI|Teamsters|SEIU|UAW|AFT|AFL-CIO|trade\s+union`;
const GROUP_NAME = new RegExp(String.raw`(?<![\p{L}])(?:${GROUPS})(?![\p{L}])`, 'gu');
// … in a sentence that says someone belongs to it or votes for it.
const JOINED = /(?<![\p{L}])(?:Mitglied\p{L}*|bin|sind|ist|war|eingetreten|ausgetreten|beitreten|trete|wähle|wählt|gewählt|Parteibuch|engagiere|aktiv|member|members|membership|joined|vote|voted|voting|rep|steward|canvass|canvassed|canvassing|campaigned|councillor|candidate)(?![\p{L}])/iu;
// Medical letters and findings.
const LETTER = /(?<![\p{L}])(?:Diagnosen?|Befund|Arztbrief|Entlassbrief|Medikation|Anamnese|Patient(?:in)?|Krankenakte|Epikrise|Diagnosis|Medications?|Discharge\s+summary|Impression|Consultant)(?![\p{L}])/u;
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
  'sympathy', 'empathy', 'telepathy', 'apathy', 'antipathy', 'homeopathy', 'osteopathy', 'naturopathy', 'dichotomy']);


const fold = (s) => s.toLowerCase();
const LIST = new Map(); // first word (folded) -> [{ toks }]
for (const t of new Set(TERMS)) {
  const toks = t.split(/\s+/).map(fold);
  if (!LIST.has(toks[0])) LIST.set(toks[0], []);
  LIST.get(toks[0]).push(toks);
}
// Short or ambiguous terms only when written exactly as listed.
const EXACT = new Set(['ALS', 'ASS', 'HCT', 'MTX', 'ADS', 'AIDS', 'HIV', 'COPD', 'PCOS', 'PTBS', 'ADHS', 'ADHD', 'PTSD',
  'Haft', 'trans', 'Reha', 'blind', 'deaf', 'PrEP', 'MS', 'IBD', 'IBS', 'OCD', 'DNR', 'DUI', 'DWI', 'IVF', 'HRT', 'DNACPR']);
const EXACT_FOLDED = new Map([...EXACT].map((t) => [t.toLowerCase(), t]));

const WORD = /[\p{L}\p{N}][\p{L}\p{M}\p{N}'’]*(?:[-/][\p{L}\p{N}][\p{L}\p{M}\p{N}'’]*)*/gu;
// A dose or segment after a term: "Ibu 800", "Bandscheibenvorfall L5/S1", "Pflegegrad 3".
const TAIL = /^[ \t]?(?:\d+(?:[.,]\d+)?(?:\/\d+)?[ \t]?(?:mg|µg|mcg|ml|g|IE|i\.E\.|units?|sachets?|tablets?|puffs?)?|[CLTHS]\d(?:\/[CLTHS]?\d)?(?:-[CLTHS]?\d)?)(?![\p{L}\p{N}])/u;
// Qualifiers after a diagnosis: "mellitus", "Typ 2", "Stadium 3b", "NYHA III", "rechts", "mit Aura".
const QUALIFIER = /^(?:[ \t]+(?:mellitus|Typ[ \t]?[12]|Stadium[ \t]+[0-9IVX]+[a-c]?|NYHA[ \t]+[IV]+|GOLD[ \t]+[IV]+|Grad[ \t]+[0-9IV]+|rechts|links|li\.|re\.|beidseits|bds\.|basal|mit[ \t]+Aura|ohne[ \t]+Aura|der[ \t]+(?:Prostata|Lunge|Brust|Leber|Niere|Schilddrüse)|aspart|glargin)(?![\p{L}\p{N}]))/u;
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

function sentences(text) {
  const out = [];
  for (const m of text.matchAll(/[^.!?\n]+(?:[.!?]+|\n|$)/gu)) out.push({ start: m.index, end: m.index + m[0].length, s: m[0] });
  return out;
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
  const out = [];
  const add = (start, end) => {
    if (!out.some((x) => start < x.end && end > x.start)) out.push({ start, end, kind: 'OTHER', source: 'pattern' });
  };
  // A text about someone (a cue, a named person, a medical letter) makes
  // every sentence in it count that does not just ask for an explanation.
  if (!persons.length && !CUE.test(text) && !LETTER.test(text)) return [];
  for (const sen of sentences(text)) {
    const named = persons.some((p) => p.start >= sen.start && p.start < sen.end);
    if (GENERAL.test(sen.s) && !named) continue;
    if (GENERAL_EN.test(sen.s) && !named && !ABOUT_SOMEONE.test(sen.s)) continue;
    if (JOINED.test(sen.s)) {
      for (const m of sen.s.matchAll(GROUP_NAME)) add(sen.start + m.index, sen.start + m.index + m[0].length);
    }
    const words = [...sen.s.matchAll(WORD)].map((m) => ({ start: sen.start + m.index, end: sen.start + m.index + m[0].length, raw: m[0] }));
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      let end = -1;
      // "Lithium-Tabletten": the first part of a compound counts too.
      const whole = LIST.get(fold(w.raw));
      const head = !whole && w.raw.includes('-') ? (LIST.get(fold(w.raw.split('-')[0])) || []).filter((t) => t.length === 1) : [];
      for (const toks of whole || head) {
        let e = whole ? w.end : w.start + w.raw.indexOf('-');
        let ok = true;
        for (let k = 1; ok && k < toks.length; k++) {
          const v = words[i + k];
          if (!v || !/^[ \t]+$/.test(text.slice(e, v.start)) || fold(v.raw) !== toks[k]) ok = false;
          else e = v.end;
        }
        if (ok && e > end) end = e;
      }
      if (end > 0 && EXACT_FOLDED.has(fold(text.slice(w.start, end))) && !EXACT.has(text.slice(w.start, end))) end = -1;
      if (end < 0 && medical(w.raw)) end = w.end;
      if (end < 0) {
        // inflected: "Muslimischen", "evangelischer"
        const stem = fold(w.raw).replace(/(?:e|er|en|es|em)$/u, '');
        if (stem !== fold(w.raw) && (LIST.get(stem) || []).some((t) => t.length === 1) && !EXACT_FOLDED.has(stem)) {
          end = w.end;
          // an inflected adjective takes its noun along: "depressive Störung", "Muslimischen Gemeinde"
          const noun = words[i + 1];
          if (noun && /^[ \t]$/.test(text.slice(end, noun.start)) && /^\p{Lu}\p{Ll}/u.test(noun.raw)) end = noun.end;
        }
      }
      if (end < 0) continue;
      if (TECH_AFTER.test(text.slice(end))) continue;
      if (/^[ \t]*:/.test(text.slice(end))) continue; // a heading ("Allergie: Penicillin")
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

module.exports = { findSpecial };
