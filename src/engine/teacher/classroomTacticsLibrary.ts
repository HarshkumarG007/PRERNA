/**
 * Curated Indian Classroom Tactic Library (Non-Clinical, 4-Minute Period-Break Interventions)
 *
 * Authored for CBSE, ICSE, and State-Board classrooms across Primary (1-5),
 * Middle (6-8), and Secondary (9-12) bands in English, Devanagari Hindi, and Hinglish.
 *
 * Invariant: AI retrieval may select or quote from these curated entries,
 * never invent unregulated clinical or punitive disciplinary advice.
 */

export type IncidentCategory =
  | 'student_aggression'
  | 'disruption'
  | 'parent_conflict'
  | 'admin_pressure'
  | 'peer_conflict'
  | 'emotional_overload'
  | 'safeguarding_concern'
  | 'other';

export type GradeBand = 'all' | 'primary' | 'middle' | 'secondary';
export type TeacherLanguage = 'en' | 'hi' | 'hinglish';

export interface ClassroomTactic {
  id: string;
  category: Exclude<IncidentCategory, 'safeguarding_concern' | 'other'>;
  gradeBand: GradeBand;
  windowMinutes: number;
  titleEn: string;
  titleHi: string;
  summary: string;
  immediateStepEn: string;
  immediateStepHi: string;
  immediateStepHinglish: string;
  exactScriptEn: string;
  exactScriptHi: string;
  whyItWorks: string;
  avoidSaying: string;
  keywords: string[];
}

export const CLASSROOM_TACTICS_LIBRARY: ClassroomTactic[] = [
  {
    id: 'agg-01',
    category: 'student_aggression',
    gradeBand: 'middle',
    windowMinutes: 3,
    titleEn: 'Spatial Reset After Sudden Aggression',
    titleHi: 'अचानक आक्रोश के बाद कक्षा स्थानिक संतुलन',
    summary: 'Safety-first physical separation and neutral crowd anchor when an object is thrown or a scuffle erupts.',
    immediateStepEn:
      'Step between sightlines without touching anyone, give the rest of the class a silent 2-minute desk task, and ask the upset student to step to a calm corner near the door.',
    immediateStepHi:
      'बिना किसी को छुए दो छात्रों की दृष्टि-रेखा से हटें, बाकी कक्षा को 2 मिनट का शांत लिखित कार्य दें, और क्रोधित छात्र को दरवाजे के पास शांत कोने में खड़े होने को कहें।',
    immediateStepHinglish:
      'Bina touch kiye beech mein aayein, baaki class ko 2-minute silent copy-work dein, aur upset student ko door ke paas cool-down spot par aane bolein.',
    exactScriptEn:
      '"Everyone, pens down and write 3 keywords from the board silently for two minutes. Aarav, step near the corridor window with me for 30 seconds so we both get air."',
    exactScriptHi:
      '"सभी बच्चे अगले दो मिनट के लिए बोर्ड से तीन मुख्य बिंदु चुपचाप लिखें। बेटा, आप मेरे साथ दरवाज़े के पास आइए, हम 30 सेकंड शांत होकर बात करते हैं।"',
    whyItWorks:
      'Removing the peer audience drops adrenaline rapidly and keeps 40 other students anchored so the room does not spiral.',
    avoidSaying: 'Do not lecture "What is wrong with you?!" in front of 45 peers—public shame escalates defiance.',
    keywords: ['threw', 'chair', 'hit', 'fight', 'aggression', 'push', 'slap', 'anger', 'jhagda', 'ladai', 'fenka'],
  },
  {
    id: 'agg-02',
    category: 'student_aggression',
    gradeBand: 'secondary',
    windowMinutes: 4,
    titleEn: 'De-escalating Verbal Defiance Without Power Struggle',
    titleHi: 'किशोर अवज्ञा में शक्ति-संघर्ष से बचाव',
    summary: 'When an older student answers back rudely to bait a shouting match in front of Class 9-12.',
    immediateStepEn:
      'Lower your vocal volume by 30%, pause 3 full seconds, state one boundary calmly without sarcasm, and move the conversation to after-bell.',
    immediateStepHi:
      'अपनी आवाज़ 30% धीमी करें, 3 सेकंड रुकें, बिना व्यंग्य के स्पष्ट सीमा कहें और चर्चा को घंटी बजने के बाद तक टाल दें।',
    immediateStepHinglish:
      'Apni voice 30% slow aur low karein, 3 seconds pause lein, aur bina debate kiye bole ki bell ke baad 2 minute baat karenge.',
    exactScriptEn:
      '"I hear you are frustrated. I will not argue during lesson time. Open page 42 now, and you and I will speak for two minutes at the bell."',
    exactScriptHi:
      '"मैं समझ रही हूँ कि आप नाराज़ हैं, लेकिन अभी पढ़ाई के समय बहस नहीं होगी। अभी पृष्ठ 42 खोलें, घंटी के बाद हम दो मिनट बात करेंगे।"',
    whyItWorks:
      'Teens crave status in front of peers; refusing the stage starves the power struggle while keeping authority calm.',
    avoidSaying: 'Do not threaten suspension or call parents in anger—empty threats destroy long-term classroom credibility.',
    keywords: ['rude', 'back-answer', 'shouted', 'defiance', 'argue', 'disrespect', 'attitude', 'teen', 'batameezi'],
  },
  {
    id: 'dis-01',
    category: 'disruption',
    gradeBand: 'all',
    windowMinutes: 2,
    titleEn: 'Post-Recess Buzz Redirect (45+ Students)',
    titleHi: 'मध्यांतर के बाद शोरगुल को शांत दिशा देना',
    summary: 'Rapidly settling an overstimulated class without straining your vocal cords.',
    immediateStepEn:
      'Stop talking mid-sentence, walk silently to the board, write a 90-second timer and 1 curious prompt, and hold quiet eye contact with the calmest row first.',
    immediateStepHi:
      'चिल्लाना बंद करें, चुपचाप बोर्ड पर 90 सेकंड का टाइमर व एक रोचक प्रश्न लिखें, और सबसे शांत पंक्ति की सराहना से शुरुआत करें।',
    immediateStepHinglish:
      'Chillaana band karein, chupchaap board par 90-second countdown aur ek easy riddle ya question likhein, aur shant bench ko acknowledge karein.',
    exactScriptEn:
      '"Notice Row 2 is already ready—thank you. Everyone has 60 seconds to spot the hidden mistake in this one line on the board before we start."',
    exactScriptHi:
      '"दूसरी पंक्ति बिल्कुल तैयार है—धन्यवाद। सबके पास बोर्ड पर लिखी इस एक पंक्ति में छिपी त्रुटि खोजने के लिए 60 सेकंड हैं।"',
    whyItWorks:
      'Curiosity triggers dopamine focus faster than shouting; praising calm rows pulls social conformity effortlessly.',
    avoidSaying: 'Do not keep repeating "Quiet! Pin drop silence!" over shouting—it trains students to wait for volume.',
    keywords: ['noisy', 'chaos', 'recess', 'shout', 'unruly', 'talking', 'backbench', 'shor', 'hulla', 'lunch'],
  },
  {
    id: 'dis-02',
    category: 'disruption',
    gradeBand: 'secondary',
    windowMinutes: 3,
    titleEn: 'Non-Confrontational Device / Distraction Hold',
    titleHi: 'मोबाइल या ध्यान भटकाव का शांत प्रबंधन',
    summary: 'Handling hidden phones or side notes smoothly without halting teaching for 15 minutes.',
    immediateStepEn:
      'Keep teaching while walking beside the desk, tap lightly once, hold out a folded sticky note or point to the front tray without breaking flow.',
    immediateStepHi:
      'पढ़ाना जारी रखते हुए डेस्क के पास जाएँ, बिना सार्वजनिक डांट के चुपचाप संकेत दें कि उपकरण डेस्क कॉर्नर या ट्रे में रखें।',
    immediateStepHinglish:
      'Padhana band kiye bina desk ke paas jaakar chupchaap silent gesture se phone bag ya front tray mein rakhne ko kahein.',
    exactScriptEn:
      '"On the corner of your desk face-down until 1:15, thank you—now look at step three together."',
    exactScriptHi:
      '"1:15 तक अपनी मेज़ के कोने पर उल्टा रख दें, धन्यवाद—चलिए अब हम तीसरे चरण पर ध्यान देते हैं।"',
    whyItWorks:
      'Zero spectacle keeps the rest of the class focused and gives the student a dignified exit.',
    avoidSaying: 'Do not yank bags or read personal screens aloud—privacy escalation creates fierce backlash.',
    keywords: ['phone', 'mobile', 'chit', 'sleeping', 'distracted', 'backbenchers', 'refusing', 'ignore'],
  },
  {
    id: 'par-01',
    category: 'parent_conflict',
    gradeBand: 'all',
    windowMinutes: 4,
    titleEn: 'Cooling an Angry Parent Message or Ambush',
    titleHi: 'नाराज़ अभिभावक के साथ संयमित संवाद',
    summary: 'Handling hostile marks complaints, PTM anger, or accusatory parent WhatsApp messages calmly.',
    immediateStepEn:
      'Do NOT reply immediately while heartbeat is fast. Mirror their core concern in one neutral sentence, offer two specific 10-minute slots tomorrow, and move off WhatsApp.',
    immediateStepHi:
      'घबराहट में तुरंत लंबा उत्तर न लिखें। एक तटस्थ वाक्य में उनकी चिंता को स्वीकारें और कल 10 मिनट की मुलाकात के दो समय विकल्प दें।',
    immediateStepHinglish:
      'Gusse mein turant lamba reply mat karein. Ek calm line mein unki concern acknowledge karein aur kal 10-min call/slot ke 2 timings offer karein.',
    exactScriptEn:
      '"Thank you for sharing your concern about Aarav\'s test score. I want to understand this properly—let us speak at 2:15 PM or 3:30 PM tomorrow in school."',
    exactScriptHi:
      '"बच्चे के अंकों को लेकर आपकी चिंता साझा करने के लिए धन्यवाद। मैं इसे ध्यान से समझना चाहती हूँ—क्या हम कल दोपहर 2:15 या 3:30 बजे विद्यालय में बात कर सकते हैं?"',
    whyItWorks:
      'Shifting from defensive text debates to bounded time slots resets power dynamics and leaves a calm paper trail.',
    avoidSaying: 'Do not write long defensive paragraphs or blame the child\'s home habits over WhatsApp.',
    keywords: ['parent', 'mother', 'father', 'ptm', 'marks', 'whatsapp', 'complaint', 'blaming', 'guardian'],
  },
  {
    id: 'par-02',
    category: 'parent_conflict',
    gradeBand: 'primary',
    windowMinutes: 3,
    titleEn: 'Corridor / Gate Parent Confrontation Boundary',
    titleHi: 'गेट या कॉरिडोर पर अभिभावक टकराव की सीमा',
    summary: 'When a parent confronts you in front of dismissal queues or other parents.',
    immediateStepEn:
      'Protect dismissal safety first: gently move two steps away from the crowd and schedule an office-hour meeting rather than debating at the gate.',
    immediateStepHi:
      'पहले बच्चों की छुट्टी की सुरक्षा देखें; भीड़ से दो कदम अलग हटें और गेट पर बहस के बजाय कार्यालय समय तय करें।',
    immediateStepHinglish:
      'Pehle bacchon ki dismissal safety dekhein, bheed se side aayein aur gate par debate ke bajaye proper meeting slot book karein.',
    exactScriptEn:
      '"Students are dispersing right now so my eyes must stay on their safety. Please leave your name at reception for 1:40 PM and I will give you my full attention."',
    exactScriptHi:
      '"अभी बच्चों की छुट्टी का समय है इसलिए उनकी सुरक्षा मेरी प्राथमिकता है। कृपया रिसेप्शन पर 1:40 बजे का समय लिखवा दें, मैं पूरा समय दूँगी।"',
    whyItWorks:
      'Anchoring on student safety makes it nearly impossible for onlookers or management to fault your boundary.',
    avoidSaying: 'Do not argue at the school gate—onlooker smartphones escalate misunderstandings rapidly.',
    keywords: ['gate', 'corridor', 'dismissal', 'scolded', 'father yelled', 'mother shouting'],
  },
  {
    id: 'adm-01',
    category: 'admin_pressure',
    gradeBand: 'all',
    windowMinutes: 4,
    titleEn: 'Surprise Observation & Paperwork Squeeze',
    titleHi: 'आकस्मिक निरीक्षण व कागज़ी दबाव का प्रबंधन',
    summary: 'When unexpected register work, substitution, or principal walk-in hits right before class.',
    immediateStepEn:
      'Pick ONE visible anchor for the 40-minute block (clear objective on board + student pair activity), and batch administrative registers strictly after the bell.',
    immediateStepHi:
      'कक्षा के लिए केवल एक स्पष्ट लक्ष्य बोर्ड पर लिखें और छात्र युगल गतिविधि दें; रजिस्टर कार्य घंटी के बाद 15 मिनट के ब्लॉक में समेटें।',
    immediateStepHinglish:
      'Board par 1 clear learning target aur 5-min pair task likhein; admin registers ko class ke beech ke bajaye bell ke baad 15-min slot mein rakhein.',
    exactScriptEn:
      '"Today\'s target is written on top right: 10 minutes concept check, 15 minutes partner practice. Let us begin cleanly."',
    exactScriptHi:
      '"आज का मुख्य उद्देश्य बोर्ड के ऊपर लिखा है: 10 मिनट अभ्यास, 15 मिनट सह-अध्ययन। चलिए शांत मन से शुरू करते हैं।"',
    whyItWorks:
      'Observers evaluate visible student engagement, not how fast you rushed through slides or registers.',
    avoidSaying: 'Do not announce to students "I have inspection tension today"—it transfers panic onto the room.',
    keywords: ['principal', 'inspection', 'cbse', 'register', 'paperwork', 'substitution', 'duty', 'deadline', 'management'],
  },
  {
    id: 'adm-02',
    category: 'admin_pressure',
    gradeBand: 'secondary',
    windowMinutes: 4,
    titleEn: 'Constructive "Clarify Priority" Pushback Script',
    titleHi: 'प्राथमिकता स्पष्ट करने हेतु विनम्र संवाद',
    summary: 'When two urgent tasks are dumped at once without enough free periods.',
    immediateStepEn:
      'Write a two-line trade-off question instead of absorbing impossible hidden overtime in silence.',
    immediateStepHi:
      'चुपचाप असंभव कार्यभार दबाने के बजाय दो पंक्तियों में स्पष्ट प्राथमिकता पूछें।',
    immediateStepHinglish:
      'Chupchaap overload lene ki jagah 2 calm lines mein coordinator se priority confirm kar lein.',
    exactScriptEn:
      '"I have Class 10 Board remedial and the monthly attendance summary due by 2 PM. Which one would you like prioritized first before 1:30?"',
    exactScriptHi:
      '"मेरे पास 2 बजे तक कक्षा 10 रेमेडियल और मासिक उपस्थिति रिपोर्ट दोनों हैं। कृपया बताएं 1:30 से पहले किसे प्राथमिकता दूँ?"',
    whyItWorks:
      'Framing overload as an objective sequencing choice looks organized and collaborative rather than resistant.',
    avoidSaying: 'Do not vent sarcastically in WhatsApp staff groups—keep requests factual and 1-to-1.',
    keywords: ['overload', 'extra duty', 'timetable', 'free period', 'coordinator', 'syllabus', 'late'],
  },
  {
    id: 'peer-01',
    category: 'peer_conflict',
    gradeBand: 'all',
    windowMinutes: 3,
    titleEn: 'Staffroom Tension & Co-Teacher Boundary',
    titleHi: 'स्टाफरूम तनाव व सह-शिक्षक सीमा निर्धारण',
    summary: 'Resetting quickly after a sharp remark, comparison, or coordination blame in the staffroom.',
    immediateStepEn:
      'Wait out the 90-second adrenaline wave with slow exhale (4s in, 6s out), confirm the exact shared syllabus fact privately, and skip staffroom audience.',
    immediateStepHi:
      '90 सेकंड गहरी साँस (4 में श्वास, 6 में प्रश्वास) से तनाव शांत करें और सहकर्मी से अकेले में केवल तथ्य की पुष्टि करें।',
    immediateStepHinglish:
      '90 seconds slow exhale lein aur staffroom crowd se hatkar colleague se privately sirf exact fact clear karein.',
    exactScriptEn:
      '"So our sections stay aligned for Friday\'s test, could we double-check whether Chapter 4 ends at Exercise 4.2?"',
    exactScriptHi:
      '"शुक्रवार के टेस्ट में दोनों सेक्शन एक साथ रहें, इसके लिए क्या हम जांच लें कि अध्याय 4 का कौन सा अभ्यास शामिल है?"',
    whyItWorks:
      'Task-focused neutral phrasing stops defensive spirals while protecting your emotional bandwidth for students.',
    avoidSaying: 'Do not recruit two other teachers into taking sides—it turns a 5-minute friction into a term-long rift.',
    keywords: ['colleague', 'staffroom', 'teacher', 'co-teacher', 'politics', 'gossip', 'blamed'],
  },
  {
    id: 'emo-01',
    category: 'emotional_overload',
    gradeBand: 'all',
    windowMinutes: 4,
    titleEn: 'The 2 PM Staffroom Micro-Reset',
    titleHi: 'दोपहर 2 बजे की थकान का त्वरित विश्राम',
    summary: 'When your throat hurts, legs ache, and you feel like you are failing everyone by Period 6.',
    immediateStepEn:
      'Drink half a glass of cool water, sit with both feet flat on the floor for 60 seconds without checking school WhatsApp, and write 1 small win from today.',
    immediateStepHi:
      'आधा गिलास पानी पिएँ, स्कूल व्हाट्सएप देखे बिना 60 सेकंड दोनों पैर ज़मीन पर टिकाकर बैठें और आज की एक छोटी सफलता लिखें।',
    immediateStepHinglish:
      'Aadha glass paani piyein, 60 seconds bina phone dekhe dono pair zameen par rakhkar baithein aur aaj ki 1 choti jeet note karein.',
    exactScriptEn:
      '"I only have to carry the next 35 minutes cleanly—not the entire academic year in one afternoon."',
    exactScriptHi:
      '"मुझे इस एक दोपहर में पूरा शैक्षणिक वर्ष नहीं, केवल अगले 35 मिनट शांत मन से निभाने हैं।"',
    whyItWorks:
      'Sensory grounding + screen-free hydration interrupts decision fatigue before Period 6.',
    avoidSaying: 'Do not scroll staff WhatsApp groups during your only 8-minute break.',
    keywords: ['tired', 'exhausted', 'failure', 'burnout', 'period', 'voice', 'headache', '2pm', 'thakan', 'stressed'],
  },
  {
    id: 'emo-02',
    category: 'emotional_overload',
    gradeBand: 'primary',
    windowMinutes: 3,
    titleEn: 'Compassion Fatigue After Heavy Student Stories',
    titleHi: 'छात्रों की कठिन परिस्थितियों के बाद करुणा-थकान से उबरना',
    summary: 'Unloading emotional residue when a child\'s family struggle weighs heavily on you after class.',
    immediateStepEn:
      'Acknowledge what is within a teacher\'s circle of care today, pass appropriate concerns to the school counselor, and intentionally set the weight down at the campus gate.',
    immediateStepHi:
      'जो आज आपके शिक्षक-दायित्व में था उसे स्वीकारें, गंभीर विषय परामर्शदाता को सौंपें, और विद्यालय द्वार पर मानसिक बोझ छोड़ कर घर लौटें।',
    immediateStepHinglish:
      'Aaj jo aap kar sakte the woh aapne kiya; concern counselor ko handoff karein aur school gate par emotional weight chhodkar ghar jaayein.',
    exactScriptEn:
      '"Being a caring teacher means building steady bridges—not carrying every child\'s life alone in my chest."',
    exactScriptHi:
      '"संवेदनशील शिक्षक होने का अर्थ सहारा बनना है, हर परिवार का समूचा बोझ अकेले ढोना नहीं।"',
    whyItWorks:
      'Clear psychological closure prevents secondary trauma and preserves warmth for tomorrow.',
    avoidSaying: 'Do not skip meals or sleep ruminating over systemic family issues outside campus hours.',
    keywords: ['heavy', 'crying', 'helpless', 'overwhelmed', 'guilt', 'home', 'sleep', 'sad', 'emotional'],
  },
  {
    id: 'dis-03',
    category: 'disruption',
    gradeBand: 'primary',
    windowMinutes: 3,
    titleEn: 'Primary Class Focus Anchor (Chants & Hands-Up Mirror)',
    titleHi: 'प्राथमिक कक्षा का त्वरित ध्यान संचयन',
    summary: 'Playful sensory call-and-response for energetic Class 1–5 learners.',
    immediateStepEn:
      'Use a rhythmic 3-beat clap + whisper instruction ("Show me silent mountain posture in 5... 4... 3...") instead of raising your pitch.',
    immediateStepHi:
      'आवाज़ ऊँची करने के बजाय 3-ताल ताली बजाएँ और धीमी आवाज़ में बोलें ("5-4-3 में शांत पर्वत मुद्रा दिखाएँ")।',
    immediateStepHinglish:
      'Oonchi aawaz ki jagah 3-clap rhythm aur whisper challenge use karein: "5-4-3 mein silent mountain posture!"',
    exactScriptEn:
      '"Clap once if you hear my voice... clap twice if your pencil is sleeping on your desk!"',
    exactScriptHi:
      '"यदि मेरी आवाज़ सुन रहे हैं तो एक ताली... यदि पेंसिल मेज़ पर सो गई है तो दो ताली!"',
    whyItWorks:
      'Whispered playful instructions force noisy children to quiet down in order to hear the next prompt.',
    avoidSaying: 'Do not threaten taking away PT/games period for the entire class over 3 restless kids.',
    keywords: ['primary', 'kids', 'grade 1', 'grade 2', 'grade 3', 'grade 4', 'grade 5', 'running', 'crying', 'restless'],
  },
];

export interface TacticQuery {
  category?: IncidentCategory;
  gradeBand?: GradeBand;
  query?: string;
  limit?: number;
}

/**
 * Deterministic curated tactic lookup matching category, grade band, and keywords.
 */
export function retrieveMatchingTactics({
  category,
  gradeBand = 'all',
  query = '',
  limit = 3,
}: TacticQuery): ClassroomTactic[] {
  const normalizedQuery = query.toLowerCase().trim();
  const queryTokens = normalizedQuery.split(/\s+/).filter((t) => t.length >= 3);

  const scored = CLASSROOM_TACTICS_LIBRARY.map((tactic) => {
    let score = 0;

    if (category && category !== 'other' && category !== 'safeguarding_concern') {
      if (tactic.category === category) score += 10;
    }

    if (gradeBand === 'all') {
      score += 2;
    } else if (tactic.gradeBand === gradeBand) {
      score += 5;
    } else if (tactic.gradeBand === 'all') {
      score += 3;
    }

    if (normalizedQuery) {
      for (const kw of tactic.keywords) {
        if (normalizedQuery.includes(kw)) score += 4;
      }
      for (const tok of queryTokens) {
        if (
          tactic.titleEn.toLowerCase().includes(tok) ||
          tactic.summary.toLowerCase().includes(tok) ||
          tactic.immediateStepEn.toLowerCase().includes(tok)
        ) {
          score += 2;
        }
      }
    }

    return { tactic, score };
  });

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((item) => item.tactic);
}
