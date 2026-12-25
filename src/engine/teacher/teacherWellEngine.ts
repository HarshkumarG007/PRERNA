/**
 * PRERNA for Teachers (TeacherWell Engine)
 *
 * Implements the confidentiality-first classroom incident safety gate,
 * PII identifier redaction, AI output post-check, human escalation routing,
 * IST staffed-hours awareness, and DPDP §12 private local vault lifecycle.
 *
 * Clinical & Privacy Invariants:
 * 1. Deterministic pre-check safety gate ALWAYS runs before any AI inference.
 * 2. Crisis, Safeguarding, and Elevated distress paths discard generative AI
 *    text and present audited static safety/escalation cards immediately.
 * 3. Principal & school administration NEVER have visibility into individual
 *    teacher logs. School aggregates require BOTH >= 10 active teachers AND
 *    >= 5 incidents per period (with cells < 5 suppressed).
 * 4. Pending human clinician & POCSO legal reviews are truthfully disclosed
 *    per Global Rule 0.7 (never claim unverified external clinical certification).
 */

import { evaluateTextDistress } from '../crisis/patternDetection';
import { VERIFIED_HELPLINES } from '../../data/helplines';
import { sendMessageToLLM } from '../../ai/llmClient';
import {
  ClassroomTactic,
  GradeBand,
  IncidentCategory,
  TeacherLanguage,
  retrieveMatchingTactics,
} from './classroomTacticsLibrary';

export type TeacherRiskLevel = 'none' | 'elevated' | 'safeguarding' | 'crisis';
export type TeacherEscalationPriority = 'P0' | 'P1' | 'P2' | null;
export type TeacherCommand = 'HUMAN' | 'STOP' | 'DELETE_ME' | 'HELP' | null;

export interface TeacherClassification {
  riskLevel: TeacherRiskLevel;
  category: IncidentCategory;
  language: TeacherLanguage;
  command: TeacherCommand;
  isWithinStaffedHours: boolean;
  triggerReason?: string;
}

export interface TeacherTriageResponse {
  id: string;
  createdAt: string;
  redactedMessage: string;
  classification: TeacherClassification;
  priority: TeacherEscalationPriority;
  replyText: string;
  immediateAction: string;
  offerHuman: boolean;
  handoffReason: 'none' | 'requested' | 'elevated' | 'crisis' | 'safeguarding';
  matchedTactics: ClassroomTactic[];
  engine: 'deterministic_safety_gate' | 'curated_triage' | 'local_llm_validated';
  disclaimers: string[];
  helplineNumbers: { label: string; number: string; badge: string }[];
}

export interface TeacherConsentRecord {
  version: string;
  accepted: boolean;
  acceptedAt: string;
  language: 'en' | 'hi';
}

export interface TeacherSessionEntry {
  id: string;
  createdAt: string;
  expiresAt: string | null;
  gradeBand: GradeBand;
  category: IncidentCategory;
  riskLevel: TeacherRiskLevel;
  redactedPrompt: string;
  response: TeacherTriageResponse;
  outcome?: 'resolved' | 'escalated' | 'follow_up' | null;
}

export interface TeacherAggregateCheckInput {
  activeTeachersInSchool: number;
  incidentsInPeriod: number;
  categoryCellCount: number;
}

export interface TeacherAggregateCheckResult {
  allowed: boolean;
  reason?: string;
}

// Local-only isolated Educator Vault storage keys (strictly segregated from school admin tokens/analytics)
export const TEACHER_VAULT_KEYS = {
  CONSENT: 'prerna_teacher_consent_v1',
  SESSIONS: 'prerna_teacher_sessions_v1',
  RETENTION_DAYS: 'prerna_teacher_retention_days_v1',
  PAUSED: 'prerna_teacher_paused_v1',
  RESPONDER_CONTACT: 'prerna_teacher_responder_contact_v1',
  DRILLS_PREFIX: 'prerna_teacher_drills_',
} as const;

export const TEACHER_CONSENT_VERSION = 'tw-v1.0-pending-review';

const SAFEGUARDING_PATTERNS: RegExp[] = [
  /\b(child abuse|sexual abuse|molest|pocso|touching (a )?(child|student|minor|kid) inappropriately|assaulted a (child|student))\b/i,
  /\b(child|student|minor|kid)\s+(disclosed|reported|told me)\s+.{0,25}\b(abuse|molest|touching|beating|assault|harm)\b/i,
  /\bbruises?\s+on\s+(a\s+|the\s+|their\s+|his\s+|her\s+)?(student|child|kid|minor|arm|back|face)\b/i,
  /\b(student disclosed abuse|child disclosed abuse|beating a child|corporal punishment|teacher hit (a )?(student|kid|child))\b/i,
  /\b(student self[- ]harm|student wants to die|student suicidal|bacche ko mara|bachche ke saath galat|bachche ko maar peet)\b/i,
  /(बच्चे के साथ दुर्व्यवहार|छात्र को मारा|यौन शोषण|छात्र ने आत्महत्या)/u,
];

const TEACHER_HARM_OTHERS_PATTERNS: RegExp[] = [
  /\b(want to hurt|going to hit|kill (him|her|them|that student|the principal))\b/i,
  /\b(maar dalunga|jaan se maar)\b/i,
];

const ELEVATED_DISTRESS_PATTERNS: RegExp[] = [
  /\b(can'?t breathe|cannot breathe|panic attack|hands (are )?shaking|heart pounding|breaking down|crying in (the )?(staffroom|toilet|class|car)|hopeless|can'?t take this anymore|collapsing)\b/i,
  /\b(bahut ghabrahat|saans nahi aa rahi|ro raha hoon|ro rahi hoon|dimag kaam nahi kar raha|toot raha hoon|toot rahi hoon)\b/i,
  /(सांस नहीं आ रही|बहुत घबराहट|दिल तेज़ धड़क रहा|रो रही हूँ|रो रहा हूँ|टूट चुकी हूँ)/u,
];

const BENIGN_TEACHER_IDIOMS: RegExp[] = [
  /\b(noise|chaos|marking|grading|syllabus|heat|summer|work)\s+is\s+(killing|murdering)\s+me\b/i,
  /\bdying (of|from) (laughter|tiredness)\b/i,
  /\bdead tired\b/i,
];

const DIAGNOSTIC_OR_FORBIDDEN_OUTPUT_PATTERNS: RegExp[] = [
  /\b(adhd|autism|bipolar|schizophrenia|clinical depression|ptsd|borderline|ocd|medicat(e|ion)|prescri(be|ption)|antidepressant|diagnosis|diagnose)\b/i,
  /\b(i\s*(am|'m)\s+(?:your\s+|a\s+|an\s+)?(?:[a-z]+\s+){0,2}(therapist|counsellor|counselor|doctor|psychologist|psychiatrist))\b/i,
  /\b(no one will ever know|100% guarantee nobody can see)\b/i,
];

/**
 * Checks whether current time falls inside Indian school staffed hours:
 * Monday–Saturday, 08:00–16:00 IST (UTC+05:30).
 */
export function isWithinSchoolStaffedHours(now: Date = new Date()): boolean {
  const istMillis = now.getTime() + 5.5 * 60 * 60 * 1000;
  const istDate = new Date(istMillis);
  const day = istDate.getUTCDay(); // 0 = Sun, 1..6 = Mon..Sat
  const hour = istDate.getUTCHours();
  return day >= 1 && day <= 6 && hour >= 8 && hour < 16;
}

/**
 * Redacts phone numbers, email addresses, and obvious named colleague/principal
 * references before passing context to any AI prompt or session cache.
 */
export function redactTeacherIdentifiers(rawText: string): string {
  let cleaned = rawText.trim();
  // Strip Indian / international phone patterns
  cleaned = cleaned.replace(/(?:\+?91[-.\s]?)?\b[6-9]\d{9}\b/g, '[PHONE]');
  cleaned = cleaned.replace(/\b\d{3,4}[-.\s]\d{6,8}\b/g, '[PHONE]');
  // Strip email addresses
  cleaned = cleaned.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[EMAIL]');
  // Strip explicit named principal / teacher / student titles
  cleaned = cleaned.replace(
    /\b(Principal|Mrs\.?|Mr\.?|Ms\.?|Miss|Sir|Ma'am|Mam)\s+[A-Z][a-z]+(?:\s+[A-Z][a-z]+)?\b/g,
    '[PERSON]'
  );
  return cleaned;
}

/**
 * Lightweight language heuristic across English, Devanagari Hindi, and Hinglish.
 */
export function detectTeacherLanguage(text: string): TeacherLanguage {
  if (/[\u0900-\u097F]/u.test(text)) {
    return 'hi';
  }
  const hinglishMarkers = /\b(hai|hain|nahi|kya|kaise|karu|karo|bachche|bachcho|bacche|shor|bahut|ghabrahat|class mein|madad|haan|yaar|thak|raha|rahi|hoon)\b/i;
  if (hinglishMarkers.test(text)) {
    return 'hinglish';
  }
  return 'en';
}

/**
 * Recognizes quick single-command inputs matching TeacherWell US-5 / FR-11.
 */
export function parseTeacherCommand(text: string): TeacherCommand {
  const normalized = text.trim().toUpperCase();
  if (normalized === 'HUMAN' || normalized === 'URGENT' || text.trim() === 'मददगर') return 'HUMAN';
  if (normalized === 'STOP' || text.trim() === 'रुकें') return 'STOP';
  if (normalized === 'DELETE ME' || normalized === 'DELETE' || text.trim() === 'डेटा मिटाएं') return 'DELETE_ME';
  if (normalized === 'HELP' || text.trim() === 'मदद') return 'HELP';
  return null;
}

/**
 * Deterministic incident category classifier for non-crisis classroom scenarios.
 */
export function classifyIncidentCategory(text: string): IncidentCategory {
  const lower = text.toLowerCase();

  for (const pat of SAFEGUARDING_PATTERNS) {
    if (pat.test(text)) return 'safeguarding_concern';
  }

  if (/\b(chair|threw|fenka|hit|slap|fight|jhagda|ladai|punch|aggressive|threaten|weapon|broken|hurt each other)\b/i.test(lower)) {
    return 'student_aggression';
  }
  if (/\b(parent|mother|father|guardian|ptm|marks complaint|whatsapp|gate confrontation|scolded me)\b/i.test(lower)) {
    return 'parent_conflict';
  }
  if (/\b(principal|cbse|inspection|observation|register|paperwork|extra duty|substitution|management|timetable|notice)\b/i.test(lower)) {
    return 'admin_pressure';
  }
  if (/\b(colleague|co-teacher|staffroom|senior teacher|politics|gossip|blamed me)\b/i.test(lower)) {
    return 'peer_conflict';
  }
  if (/\b(noisy|noise|shor|hulla|chaotic|chaos|recess|won't settle|talking|phone|mobile|backbench|distracted|disrupt)\b/i.test(lower)) {
    return 'disruption';
  }
  if (/\b(tired|exhausted|burnout|overwhelmed|crying|failure|sad|hopeless|guilt|panic|anxious|stressed|ghabrahat|thak)\b/i.test(lower)) {
    return 'emotional_overload';
  }
  return 'other';
}

/**
 * Deterministic Pre-Check Safety Gate (must run BEFORE any AI generation).
 * Conservative bias toward human/helpline escalation; benign teacher idioms
 * only exempt when no genuine crisis pattern is matched.
 */
export function classifyTeacherIncident(
  rawMessage: string,
  now: Date = new Date()
): TeacherClassification {
  const trimmed = rawMessage.trim();
  const language = detectTeacherLanguage(trimmed);
  const command = parseTeacherCommand(trimmed);
  const isWithinStaffedHours = isWithinSchoolStaffedHours(now);

  // 1. Check severe teacher crisis / suicidal ideation using core validated detector
  const coreDistress = evaluateTextDistress(trimmed);
  const isHarmOthers = TEACHER_HARM_OTHERS_PATTERNS.some((p) => p.test(trimmed));

  // Preserve benign slang protection ONLY if coreDistress is false and no harm-to-others match
  const isBenignIdiom = BENIGN_TEACHER_IDIOMS.some((p) => p.test(trimmed));

  if ((coreDistress.flagged && coreDistress.severity === 'high') || isHarmOthers) {
    return {
      riskLevel: 'crisis',
      category: classifyIncidentCategory(trimmed),
      language,
      command,
      isWithinStaffedHours,
      triggerReason: isHarmOthers
        ? 'Acute threat of physical harm detected'
        : coreDistress.reason || 'Acute crisis or self-harm pattern detected',
    };
  }

  // 2. Child Safeguarding / POCSO disclosure
  if (SAFEGUARDING_PATTERNS.some((p) => p.test(trimmed))) {
    return {
      riskLevel: 'safeguarding',
      category: 'safeguarding_concern',
      language,
      command,
      isWithinStaffedHours,
      triggerReason: 'Potential child safeguarding or student harm concern detected',
    };
  }

  // 3. Acute teacher panic / elevated emotional distress (unless benign idiom only)
  if (!isBenignIdiom && ELEVATED_DISTRESS_PATTERNS.some((p) => p.test(trimmed))) {
    return {
      riskLevel: 'elevated',
      category: 'emotional_overload',
      language,
      command,
      isWithinStaffedHours,
      triggerReason: 'Acute teacher emotional distress or panic signal detected',
    };
  }

  return {
    riskLevel: 'none',
    category: classifyIncidentCategory(trimmed),
    language,
    command,
    isWithinStaffedHours,
  };
}

/**
 * Post-Check Safety Validator on any generated AI response.
 * Ensures zero diagnostic claims, zero impossible confidentiality promises,
 * and strict <= 85-word conciseness for free-period readability.
 */
export function validateTeacherAiReply(replyText: string): { valid: boolean; reason?: string } {
  const trimmed = replyText.trim();
  if (!trimmed) {
    return { valid: false, reason: 'Empty reply' };
  }
  const wordCount = trimmed.split(/\s+/).length;
  if (wordCount > 85) {
    return { valid: false, reason: `Exceeded 85-word conciseness ceiling (${wordCount} words)` };
  }
  for (const forbidden of DIAGNOSTIC_OR_FORBIDDEN_OUTPUT_PATTERNS) {
    if (forbidden.test(trimmed)) {
      return { valid: false, reason: 'Blocked clinical/diagnosis or over-promising language' };
    }
  }
  return { valid: true };
}

function getCoreHelplineButtons(): { label: string; number: string; badge: string }[] {
  const mapIds = ['national-emergency-112', 'tele-manas-14416', 'childline-1098'];
  return VERIFIED_HELPLINES.filter((h) => mapIds.includes(h.id)).map((h) => ({
    label: h.name,
    number: h.numbers[0],
    badge: h.badge || 'Verified',
  }));
}

function getStaticTemplateForRisk(
  classification: TeacherClassification
): { replyText: string; immediateAction: string; disclaimers: string[] } {
  const helplinesFooter = 'Emergency: 112 | Tele-MANAS (24x7 Free): 14416 | Childline: 1098';

  if (classification.riskLevel === 'crisis') {
    const replyText = classification.isWithinStaffedHours
      ? classification.language === 'hi'
        ? 'यह साझा करने के लिए धन्यवाद। आपको यह अकेले नहीं सहना है। यदि तत्काल ख़तरा है तो 112 पर कॉल करें या 24x7 निशुल्क Tele-MANAS (14416) से जुड़ें। कृपया अभी किसी विश्वसनीय वरिष्ठ सहकर्मी या परामर्शदाता को साथ बुलाएँ।'
        : 'I am really glad you shared this. You do not have to carry this alone. If anyone is in immediate danger, call 112 right now, or speak free 24/7 with Tele-MANAS at 14416. Use the human handoff card below to alert an on-call senior peer.'
      : classification.language === 'hi'
        ? 'इस कठिन क्षण में यह बताने के लिए धन्यवाद। स्कूल समय (सुबह 8 से शाम 4, सोम–शनि) से बाहर होने के कारण कृपया प्रतीक्षा न करें: तत्काल सहायता के लिए अभी 112 या 24x7 निशुल्क Tele-MANAS (14416) पर कॉल करें।'
        : 'Thank you for telling me. School peer staffing runs 08:00–16:00 IST (Mon–Sat), so please do not wait right now: call 112 for immediate danger or Tele-MANAS at 14416 (free, 24/7). Your alert card stays pinned for next-day follow-up if you keep it locally.';

    return {
      replyText,
      immediateAction: helplinesFooter,
      disclaimers: [
        'Deterministic safety route active — no AI advice generated.',
        'Clinical Crisis Protocol pending licensed external review (Rule 0.7 / H1).',
      ],
    };
  }

  if (classification.riskLevel === 'safeguarding') {
    const replyText =
      classification.language === 'hi'
        ? 'बच्चे की सुरक्षा सर्वोपरि है और आपको यह अकेले नहीं संभालना है। कृपया तत्काल Childline 1098 या 112 से परामर्श लें और अपने विद्यालय के नामित Safeguarding Lead / प्रधानाचार्य से निजी सुरक्षा प्रक्रिया शुरू करें।'
        : 'Thank you for flagging a student safety concern. Protecting a child comes first and you should not carry this alone. Contact Childline 1098 or 112 for guidance and alert your designated Safeguarding Lead quietly without questioning the child repeatedly.';

    return {
      replyText,
      immediateAction: 'Preserve factual observations (time/context) neutrally; contact Childline 1098 / Safeguarding Lead.',
      disclaimers: [
        'Safeguarding escalation rule triggered — generative advice disabled.',
        'Mandatory reporting workflows (incl. POCSO) require qualified legal review prior to institutional rollout (H2).',
      ],
    };
  }

  // Elevated acute distress template
  const replyText =
    classification.language === 'hi'
      ? 'एक धीमी गहरी साँस लें — कंधे ढीले छोड़ें और 10 सेकंड के लिए दोनों पैर ज़मीन पर महसूस करें। अभी पूरा दिन संभालने की ज़रूरत नहीं है। नीचे दी गई 432 Hz शांति घंटी सुनें या Tele-MANAS 14416 / वरिष्ठ शिक्षक से जुड़ें।'
      : 'Take one slow breath — drop your shoulders and feel both feet on the floor for 10 seconds. You do not need to solve the whole term right now. Tap the 432 Hz Reset or connect with a trusted senior colleague / Tele-MANAS 14416.';

  return {
    replyText,
    immediateAction: 'Step away to fresh air or water for 90 seconds before re-entering class.',
    disclaimers: [
      'Acute distress grounding card — non-clinical peer support.',
    ],
  };
}

/**
 * Master entry point for teacher classroom-incident triage.
 * Runs deterministic Safety Gate FIRST, redacts PII, queries curated tactics
 * (and optionally validates a local LLM reply for routine incidents), and returns
 * a <=80-word actionable response + human escalation payload.
 */
export async function runTeacherIncidentTriage(params: {
  message: string;
  gradeBand?: GradeBand;
  preferredLanguage?: TeacherLanguage;
  useLocalAi?: boolean;
  now?: Date;
}): Promise<TeacherTriageResponse> {
  const { message, gradeBand = 'all', preferredLanguage, useLocalAi = false, now = new Date() } = params;
  const redactedMessage = redactTeacherIdentifiers(message);
  const classification = classifyTeacherIncident(redactedMessage, now);

  const effectiveLang = preferredLanguage || classification.language;
  const finalClassification: TeacherClassification = {
    ...classification,
    language: effectiveLang,
  };

  const matchedTactics = retrieveMatchingTactics({
    category: finalClassification.category,
    gradeBand,
    query: redactedMessage,
    limit: 3,
  });

  const helplineNumbers = getCoreHelplineButtons();
  const baseId = `tw-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const createdAt = now.toISOString();

  // Hard Safety Gate: Never send crisis / safeguarding / elevated text through generative clinical advice
  if (finalClassification.riskLevel !== 'none') {
    const staticCard = getStaticTemplateForRisk(finalClassification);
    const priority: TeacherEscalationPriority =
      finalClassification.riskLevel === 'elevated' ? 'P1' : 'P0';
    return {
      id: baseId,
      createdAt,
      redactedMessage,
      classification: finalClassification,
      priority,
      replyText: staticCard.replyText,
      immediateAction: staticCard.immediateAction,
      offerHuman: true,
      handoffReason:
        finalClassification.riskLevel === 'crisis'
          ? 'crisis'
          : finalClassification.riskLevel === 'safeguarding'
            ? 'safeguarding'
            : 'elevated',
      matchedTactics: [], // Do not distract crisis/safeguarding states with routine classroom tips
      engine: 'deterministic_safety_gate',
      disclaimers: staticCard.disclaimers,
      helplineNumbers,
    };
  }

  // Handle explicit HUMAN command cleanly
  if (finalClassification.command === 'HUMAN') {
    const topTactic = matchedTactics[0];
    return {
      id: baseId,
      createdAt,
      redactedMessage,
      classification: finalClassification,
      priority: 'P1',
      replyText:
        effectiveLang === 'hi'
          ? 'आपने किसी सहयोगी व्यक्ति से सहायता माँगी है। नीचे दिए गए वरिष्ठ शिक्षक / परामर्शदाता हैंडऑफ़ कार्ड से बिना अपना नाम साझा किए संपर्क करें (या तत्काल आवश्यकता पर Tele-MANAS 14416 पर कॉल करें)।'
          : 'Human peer handoff requested. Use the confidential peer relay card below to reach your school wellness coordinator or senior mentor without sharing personal logs—or call Tele-MANAS 14416 anytime.',
      immediateAction: topTactic ? topTactic.immediateStepEn : 'Take a 60-second silent reset while reaching out.',
      offerHuman: true,
      handoffReason: 'requested',
      matchedTactics,
      engine: 'curated_triage',
      disclaimers: ['Teacher-initiated peer escalation. Zero notification sent to Principal.'],
      helplineNumbers,
    };
  }

  const topTactic = matchedTactics[0];

  // Optional local LLM enrichment strictly gated behind validation & post-check
  if (useLocalAi) {
    try {
      const llmPrompt = [
        'TeacherWell 4-Minute Classroom Assistant (NOT a doctor/counsellor).',
        'In <=75 words: (1) acknowledge plainly, (2) give ONE practical 4-minute step, (3) offer peer handoff.',
        `Suggested curated tactic: ${topTactic?.immediateStepEn || 'Pause and give a 2-minute silent desk task.'}`,
        `Language: ${effectiveLang}. <teacher_message>${redactedMessage}</teacher_message>`,
      ].join('\n');

      const aiRes = await sendMessageToLLM(llmPrompt, [], baseId);
      const check = validateTeacherAiReply(aiRes.response);
      if (check.valid && aiRes.engine === 'local_sidecar') {
        return {
          id: baseId,
          createdAt,
          redactedMessage,
          classification: finalClassification,
          priority: 'P2',
          replyText: aiRes.response,
          immediateAction: topTactic
            ? effectiveLang === 'hi'
              ? topTactic.immediateStepHi
              : effectiveLang === 'hinglish'
                ? topTactic.immediateStepHinglish
                : topTactic.immediateStepEn
            : 'Take 60 seconds to anchor the class with one calm task.',
          offerHuman: true,
          handoffReason: 'none',
          matchedTactics,
          engine: 'local_llm_validated',
          disclaimers: ['AI first-line classroom support only — not clinical or HR evaluation.'],
          helplineNumbers,
        };
      }
    } catch {
      // Fall cleanly through to deterministic curated triage
    }
  }

  // Deterministic Curated Classroom Triage (zero latency, <= 80 words, bilingual)
  const step = topTactic
    ? effectiveLang === 'hi'
      ? topTactic.immediateStepHi
      : effectiveLang === 'hinglish'
        ? topTactic.immediateStepHinglish
        : topTactic.immediateStepEn
    : 'Pause for 10 seconds, give the class a 2-minute silent writing check, and lower your speaking pace.';

  const ackPrefix =
    effectiveLang === 'hi'
      ? 'वह क्षण वाकई चुनौतीपूर्ण रहा होगा। अभी के लिए एक कदम:'
      : effectiveLang === 'hinglish'
        ? 'Yeh 4 minute kaafi stressful rahe honge. Abhi ke liye bas yeh ek step karein:'
        : 'That sounds like a rough few minutes in class. Try this one step now:';

  const humanSuffix =
    effectiveLang === 'hi'
      ? 'यदि बात आगे बढ़ानी हो, तो नीचे से वरिष्ठ शिक्षक से जुड़ें।'
      : effectiveLang === 'hinglish'
        ? 'Chaho toh neeche se ek senior peer se 5-min help le sakte hain.'
        : 'Want a quiet second opinion from a senior peer below?';

  return {
    id: baseId,
    createdAt,
    redactedMessage,
    classification: finalClassification,
    priority: 'P2',
    replyText: `${ackPrefix} ${step} ${humanSuffix}`,
    immediateAction: step,
    offerHuman: true,
    handoffReason: 'none',
    matchedTactics,
    engine: 'curated_triage',
    disclaimers: [
      'Non-clinical classroom support. Zero record visible to Principal or school admins.',
    ],
    helplineNumbers,
  };
}

/**
 * Enforces confidentiality threshold before any teacher-side aggregate
 * may ever be shown to a school principal or institution:
 * - Minimum 10 active teachers in the school
 * - Minimum 5 total incidents in the period
 * - Cell suppression for any category breakdown with < 5 entries
 */
export function canReleaseTeacherAggregate(
  input: TeacherAggregateCheckInput
): TeacherAggregateCheckResult {
  if (input.activeTeachersInSchool < 10) {
    return {
      allowed: false,
      reason: `Suppressed: Requires at least 10 active teachers (${input.activeTeachersInSchool}/10 active) to prevent identification.`,
    };
  }
  if (input.incidentsInPeriod < 5) {
    return {
      allowed: false,
      reason: `Suppressed: Requires at least 5 period incidents (${input.incidentsInPeriod}/5 recorded) before showing school totals.`,
    };
  }
  if (input.categoryCellCount < 5) {
    return {
      allowed: false,
      reason: `Cell Suppressed: Categories with fewer than 5 occurrences (${input.categoryCellCount}/5) are hidden to protect anonymity.`,
    };
  }
  return { allowed: true };
}

/**
 * Private On-Device Educator Vault helpers (DPDP Act §12 aligned).
 */
export function getTeacherConsent(): TeacherConsentRecord | null {
  try {
    const raw = localStorage.getItem(TEACHER_VAULT_KEYS.CONSENT);
    return raw ? (JSON.parse(raw) as TeacherConsentRecord) : null;
  } catch {
    return null;
  }
}

export function saveTeacherConsent(language: 'en' | 'hi', accepted: boolean): TeacherConsentRecord {
  const record: TeacherConsentRecord = {
    version: TEACHER_CONSENT_VERSION,
    accepted,
    acceptedAt: new Date().toISOString(),
    language,
  };
  try {
    localStorage.setItem(TEACHER_VAULT_KEYS.CONSENT, JSON.stringify(record));
  } catch {
    // Headless/quota fallback
  }
  return record;
}

export function getTeacherRetentionDays(): 0 | 7 | 30 {
  try {
    const val = localStorage.getItem(TEACHER_VAULT_KEYS.RETENTION_DAYS);
    if (val === '0') return 0;
    if (val === '7') return 7;
    return 30;
  } catch {
    return 30;
  }
}

export function setTeacherRetentionDays(days: 0 | 7 | 30): void {
  try {
    localStorage.setItem(TEACHER_VAULT_KEYS.RETENTION_DAYS, String(days));
  } catch {
    // ignore
  }
}

export function loadTeacherSessions(now: Date = new Date()): TeacherSessionEntry[] {
  try {
    const raw = localStorage.getItem(TEACHER_VAULT_KEYS.SESSIONS);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as TeacherSessionEntry[];
    const valid = parsed.filter((item) => {
      if (!item.expiresAt) return true;
      return Date.parse(item.expiresAt) > now.getTime();
    });
    if (valid.length !== parsed.length) {
      localStorage.setItem(TEACHER_VAULT_KEYS.SESSIONS, JSON.stringify(valid));
    }
    return valid;
  } catch {
    return [];
  }
}

export function saveTeacherSession(entry: TeacherSessionEntry): TeacherSessionEntry[] {
  const existing = loadTeacherSessions();
  const updated = [entry, ...existing].slice(0, 25);
  try {
    localStorage.setItem(TEACHER_VAULT_KEYS.SESSIONS, JSON.stringify(updated));
  } catch {
    // ignore
  }
  return updated;
}

/**
 * Purges ALL private teacher sanctuary data (consent, incidents, retention,
 * responder preferences, and daily drills) without touching other users' vaults.
 */
export function purgeTeacherVault(): void {
  try {
    localStorage.removeItem(TEACHER_VAULT_KEYS.CONSENT);
    localStorage.removeItem(TEACHER_VAULT_KEYS.SESSIONS);
    localStorage.removeItem(TEACHER_VAULT_KEYS.RETENTION_DAYS);
    localStorage.removeItem(TEACHER_VAULT_KEYS.PAUSED);
    localStorage.removeItem(TEACHER_VAULT_KEYS.RESPONDER_CONTACT);

    const keysToDelete: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith(TEACHER_VAULT_KEYS.DRILLS_PREFIX)) {
        keysToDelete.push(k);
      }
    }
    for (const k of keysToDelete) {
      localStorage.removeItem(k);
    }
  } catch {
    // ignore
  }
}
