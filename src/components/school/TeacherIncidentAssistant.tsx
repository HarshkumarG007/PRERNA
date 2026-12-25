import React, { useEffect, useState } from 'react';
import {
  ShieldCheck,
  Lock,
  Send,
  PhoneCall,
  AlertTriangle,
  BookOpen,
  Sparkles,
  Trash2,
  PauseCircle,
  PlayCircle,
  Copy,
  CheckCircle2,
  Volume2,
  Users,
  Wind,
  Search,
  EyeOff,
  Clock,
  HelpCircle,
  KeyRound,
} from 'lucide-react';
import {
  CLASSROOM_TACTICS_LIBRARY,
  ClassroomTactic,
  GradeBand,
  IncidentCategory,
  TeacherLanguage,
  retrieveMatchingTactics,
} from '../../engine/teacher/classroomTacticsLibrary';
import {
  SchoolTacticRecord,
  listSchoolTactics,
  submitTeacherEscalation,
} from '../../services/schoolService';
import { SchoolTokenRedeemModal } from './SchoolTokenRedeemModal';
import {
  TEACHER_VAULT_KEYS,
  TeacherSessionEntry,
  TeacherTriageResponse,
  canReleaseTeacherAggregate,
  getTeacherConsent,
  getTeacherRetentionDays,
  isWithinSchoolStaffedHours,
  loadTeacherSessions,
  parseTeacherCommand,
  purgeTeacherVault,
  runTeacherIncidentTriage,
  saveTeacherConsent,
  saveTeacherSession,
  setTeacherRetentionDays,
} from '../../engine/teacher/teacherWellEngine';
import { somaticAudio } from '../../utils/audioSynthesis';
import { sovereignVoice } from '../../utils/speechSynthesis';

interface TeacherIncidentAssistantProps {
  onTriggerBell?: () => void;
}

const SCENARIO_CHIPS: { label: string; prompt: string }[] = [
  {
    label: 'Chair thrown / fight',
    prompt: 'A student just threw a chair during Class 7 and everyone is shouting. I have 4 minutes.',
  },
  {
    label: 'Noisy after recess',
    prompt: '45 students came back from recess completely hyped up and nobody is settling down.',
  },
  {
    label: 'Angry parent message',
    prompt: 'A parent sent an aggressive WhatsApp message blaming me for low unit test marks.',
  },
  {
    label: 'Inspection / duty dump',
    prompt: 'Principal announced surprise observation and dumped extra register paperwork right before Period 5.',
  },
];

const CATEGORY_LABELS: Record<IncidentCategory, string> = {
  student_aggression: 'Classroom Aggression',
  disruption: 'Class Disruption',
  parent_conflict: 'Parent Tension',
  admin_pressure: 'Admin & Workload',
  peer_conflict: 'Staffroom Friction',
  emotional_overload: 'Emotional Overload',
  safeguarding_concern: 'Child Safeguarding',
  other: 'Classroom Support',
};

export const TeacherIncidentAssistant: React.FC<TeacherIncidentAssistantProps> = ({ onTriggerBell }) => {
  const [consent, setConsent] = useState(() => getTeacherConsent());
  const [consentLang, setConsentLang] = useState<'en' | 'hi'>('en');
  const [consentChecked, setConsentChecked] = useState(false);

  const [deskMode, setDeskMode] = useState<'triage' | 'library'>('triage');
  const [gradeBand, setGradeBand] = useState<GradeBand>('all');
  const [language, setLanguage] = useState<TeacherLanguage>('en');
  const [messageInput, setMessageInput] = useState('');
  const [isPaused, setIsPaused] = useState(() => {
    try {
      return localStorage.getItem(TEACHER_VAULT_KEYS.PAUSED) === 'true';
    } catch {
      return false;
    }
  });
  const [retentionDays, setRetentionDaysState] = useState<0 | 7 | 30>(() => getTeacherRetentionDays());
  const [sessions, setSessions] = useState<TeacherSessionEntry[]>(() => loadTeacherSessions());
  const [activeResponse, setActiveResponse] = useState<TeacherTriageResponse | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);

  // Handoff contact configuration (optional school wellness peer / WhatsApp concierge line)
  const [peerPhone, setPeerPhone] = useState(() => {
    try {
      return localStorage.getItem(TEACHER_VAULT_KEYS.RESPONDER_CONTACT) || '';
    } catch {
      return '';
    }
  });
  const [showHandoffConfig, setShowHandoffConfig] = useState(false);

  // Library search & filter state
  const [libraryQuery, setLibraryQuery] = useState('');
  const [libraryCategory, setLibraryCategory] = useState<IncidentCategory | 'all'>('all');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [showTokenModal, setShowTokenModal] = useState(false);
  const [schoolCustomTactics, setSchoolCustomTactics] = useState<SchoolTacticRecord[]>([]);
  const [escalatedResponseId, setEscalatedResponseId] = useState<string | null>(null);
  const [isEscalating, setIsEscalating] = useState(false);

  useEffect(() => {
    let mounted = true;
    listSchoolTactics()
      .then((list) => {
        if (mounted && Array.isArray(list)) setSchoolCustomTactics(list);
      })
      .catch(() => { /* fallback gracefully */ });
    return () => {
      mounted = false;
    };
  }, []);

  const staffedNow = isWithinSchoolStaffedHours();
  // Mathematical aggregate check proving Principal cannot unlock teacher pulse below n=10 & 5 incidents
  const aggregateCheck = canReleaseTeacherAggregate({
    activeTeachersInSchool: 1,
    incidentsInPeriod: sessions.length,
    categoryCellCount: sessions.length,
  });

  const handleAcceptConsent = () => {
    if (!consentChecked) return;
    somaticAudio.playStarBeaconChime();
    const rec = saveTeacherConsent(consentLang, true);
    setConsent(rec);
    setStatusBanner('Private Educator Line unlocked. Everything typed here remains strictly off Principal/admin records.');
  };

  const handleRetentionChange = (days: 0 | 7 | 30) => {
    somaticAudio.playSoftChime();
    setTeacherRetentionDays(days);
    setRetentionDaysState(days);
    if (days === 0) {
      try {
        localStorage.removeItem(TEACHER_VAULT_KEYS.SESSIONS);
      } catch {
        // ignore
      }
      setSessions([]);
      setStatusBanner('Ephemeral Mode active: entries clear automatically when you exit.');
    } else {
      setStatusBanner(`Auto-purge window set to ${days} days.`);
    }
  };

  const handleTogglePause = () => {
    const next = !isPaused;
    setIsPaused(next);
    try {
      localStorage.setItem(TEACHER_VAULT_KEYS.PAUSED, String(next));
    } catch {
      // ignore
    }
    setStatusBanner(next ? 'Educator Line paused (STOP). Resume whenever you are ready.' : 'Educator Line resumed.');
  };

  const handleDeleteAll = () => {
    somaticAudio.playSoftChime();
    purgeTeacherVault();
    setSessions([]);
    setActiveResponse(null);
    setMessageInput('');
    setConsent(null);
    setConsentChecked(false);
    setIsPaused(false);
    setStatusBanner('DELETE ME confirmed: all local teacher logs, consent, and drills were erased.');
  };

  const handleSavePeerPhone = (value: string) => {
    setPeerPhone(value);
    try {
      localStorage.setItem(TEACHER_VAULT_KEYS.RESPONDER_CONTACT, value.trim());
    } catch {
      // ignore
    }
  };

  const handleSubmitIncident = async (overrideText?: string) => {
    const raw = (overrideText ?? messageInput).trim();
    if (!raw || isProcessing) return;

    const cmd = parseTeacherCommand(raw);
    if (cmd === 'DELETE_ME') {
      handleDeleteAll();
      return;
    }
    if (cmd === 'STOP') {
      setIsPaused(true);
      try {
        localStorage.setItem(TEACHER_VAULT_KEYS.PAUSED, 'true');
      } catch {
        // ignore
      }
      setMessageInput('');
      setStatusBanner('Paused via STOP command. Nothing recorded.');
      return;
    }
    if (cmd === 'HELP') {
      setStatusBanner('Commands: HUMAN (peer handoff), STOP (pause), DELETE ME (erase all data), HELP (this menu).');
      setMessageInput('');
      return;
    }

    if (isPaused) {
      setStatusBanner('Educator Line is currently paused. Click Resume before starting a check-in.');
      return;
    }

    setIsProcessing(true);
    setStatusBanner(null);

    try {
      const response = await runTeacherIncidentTriage({
        message: raw,
        gradeBand,
        preferredLanguage: language,
        useLocalAi: localStorage.getItem('prerna_local_llm_enabled') === 'true',
      });

      setActiveResponse(response);
      if (!overrideText) setMessageInput('');

      // Persist only if retention > 0 days
      if (retentionDays > 0) {
        const expiresAt = new Date(Date.now() + retentionDays * 86400 * 1000).toISOString();
        const entry: TeacherSessionEntry = {
          id: response.id,
          createdAt: response.createdAt,
          expiresAt,
          gradeBand,
          category: response.classification.category,
          riskLevel: response.classification.riskLevel,
          redactedPrompt: response.redactedMessage,
          response,
          outcome: null,
        };
        setSessions(saveTeacherSession(entry));
      }

      if (response.priority === 'P0') {
        somaticAudio.playStarBeaconChime();
      } else {
        somaticAudio.playSoftChime();
      }
    } finally {
      setIsProcessing(false);
    }
  };

  const handleTagOutcome = (sessionId: string, outcome: 'resolved' | 'escalated' | 'follow_up') => {
    somaticAudio.playSoftChime();
    const updated = sessions.map((s) => (s.id === sessionId ? { ...s, outcome } : s));
    setSessions(updated);
    try {
      localStorage.setItem(TEACHER_VAULT_KEYS.SESSIONS, JSON.stringify(updated));
    } catch {
      // ignore
    }
    setStatusBanner('24h reflection tagged locally (private only—never shown to Principal).');
  };

  const handleCopyScript = (id: string, text: string) => {
    navigator.clipboard?.writeText(text);
    setCopiedId(id);
    somaticAudio.playSoftChime();
    setTimeout(() => setCopiedId(null), 1800);
  };

  const ALLOWED_TACTIC_CATEGORIES = [
    'student_aggression',
    'disruption',
    'parent_conflict',
    'admin_pressure',
    'peer_conflict',
    'emotional_overload',
  ] as const;

  const customMappedTactics: Array<ClassroomTactic & { isCampusCustom?: boolean }> = schoolCustomTactics.map((t) => ({
    id: t.id,
    category: (ALLOWED_TACTIC_CATEGORIES.includes(t.category as ClassroomTactic['category'])
      ? t.category
      : 'disruption') as ClassroomTactic['category'],
    gradeBand: (['all', 'primary', 'middle', 'secondary'].includes(t.grade_band)
      ? t.grade_band
      : 'all') as GradeBand,
    windowMinutes: 3,
    keywords: [t.title.toLowerCase(), t.summary.toLowerCase()],
    summary: t.summary,
    titleEn: t.title,
    titleHi: 'Campus Playbook Tactic',
    immediateStepEn: t.summary,
    immediateStepHi: t.summary,
    immediateStepHinglish: t.summary,
    exactScriptEn: t.script_line || t.summary,
    exactScriptHi: t.script_line || t.summary,
    avoidSaying: 'Pause before escalating — use the school house transition signal first.',
    whyItWorks: 'School counselor and lead educator campus-tailored protocol.',
    isCampusCustom: true,
  }));

  const filteredCustomTactics = customMappedTactics.filter((t) => {
    const matchCat = libraryCategory === 'all' || t.category === libraryCategory;
    const matchGrade = gradeBand === 'all' || t.gradeBand === 'all' || t.gradeBand === gradeBand;
    const q = libraryQuery.trim().toLowerCase();
    const matchQuery =
      !q ||
      t.titleEn.toLowerCase().includes(q) ||
      t.immediateStepEn.toLowerCase().includes(q) ||
      t.exactScriptEn.toLowerCase().includes(q);
    return matchCat && matchGrade && matchQuery;
  });

  const filteredLibrary: Array<ClassroomTactic & { isCampusCustom?: boolean }> = libraryQuery.trim()
    ? [
        ...filteredCustomTactics,
        ...retrieveMatchingTactics({
          category: libraryCategory === 'all' ? undefined : libraryCategory,
          gradeBand,
          query: libraryQuery,
          limit: 12,
        }),
      ]
    : [
        ...filteredCustomTactics,
        ...CLASSROOM_TACTICS_LIBRARY.filter((t) => {
          const matchCat = libraryCategory === 'all' || t.category === libraryCategory;
          const matchGrade = gradeBand === 'all' || t.gradeBand === 'all' || t.gradeBand === gradeBand;
          return matchCat && matchGrade;
        }),
      ];

  const handleEscalateToSchoolQueue = async () => {
    if (!activeResponse || isEscalating) return;
    setIsEscalating(true);
    try {
      await submitTeacherEscalation({
        grade_band: gradeBand,
        category: CATEGORY_LABELS[activeResponse.classification.category] || 'Classroom Support',
        priority: activeResponse.priority || 'P2',
        route_type: 'HUMAN',
        redacted_summary: activeResponse.redactedMessage || activeResponse.replyText.slice(0, 140),
      });
      setEscalatedResponseId(activeResponse.id);
      somaticAudio.playStarBeaconChime();
      setStatusBanner(
        'Anonymized request routed to your school Senior Peer / Counselor Queue (zero teacher identity attached).'
      );
    } catch (err) {
      setStatusBanner(`Could not send to campus queue: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsEscalating(false);
    }
  };

  const buildPeerWhatsAppUrl = () => {
    const cleanNum = peerPhone.replace(/[^\d]/g, '');
    if (cleanNum.length < 10) return null;
    const targetNum = cleanNum.length === 10 ? `91${cleanNum}` : cleanNum;
    const safeSummary = activeResponse
      ? `[PRERNA Peer Handoff • ${activeResponse.classification.category} • ${gradeBand}]: ${activeResponse.redactedMessage.slice(0, 140)}`
      : '[PRERNA Peer Handoff]: Requesting a quick 5-minute senior teacher second opinion between periods.';
    return `https://wa.me/${targetNum}?text=${encodeURIComponent(safeSummary)}`;
  };

  return (
    <div className="bg-white border border-slate-200/90 rounded-[2.25rem] p-6 md:p-8 shadow-xs space-y-6 text-left">
      {/* Section Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-5 border-b border-slate-100">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[10px] font-black uppercase tracking-wider px-3 py-1 rounded-full bg-teal-50 text-teal-900 border border-teal-200">
              PRERNA for Teachers • TeacherWell Desk
            </span>
            <span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-slate-100 text-slate-700 border border-slate-200 flex items-center gap-1">
              <EyeOff size={12} className="text-emerald-700" />
              <span>Zero Principal Access</span>
            </span>
            <span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-indigo-50 text-indigo-800 border border-indigo-200 flex items-center gap-1">
              <Clock size={12} />
              <span>{staffedNow ? 'School Hours (08:00–16:00 IST)' : 'After-Hours Safety Active'}</span>
            </span>
          </div>
          <h3 className="text-xl md:text-2xl font-black text-slate-900 tracking-tight">
            4-Minute Classroom Incident Line & Tactic Library
          </h3>
          <p className="text-xs text-slate-600 max-w-2xl leading-relaxed">
            Built for your 8-minute period break: one calm, practical step when class goes sideways—with deterministic crisis & child safeguarding routing and zero persistent HR record.
          </p>
        </div>

        {/* Desk Mode & Campus Link Tabs */}
        <div className="flex flex-wrap items-center gap-2 self-start">
          <button
            type="button"
            onClick={() => setShowTokenModal(true)}
            className="min-h-[44px] px-3.5 py-2 rounded-2xl bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
          >
            <KeyRound size={14} />
            <span>Link Campus Code</span>
          </button>

          {consent?.accepted && (
            <div className="flex items-center gap-2 bg-slate-100 p-1 rounded-2xl border border-slate-200">
              <button
                type="button"
                onClick={() => setDeskMode('triage')}
                className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                  deskMode === 'triage' ? 'bg-teal-700 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Sparkles size={14} />
                <span>4-Min Assist</span>
              </button>
              <button
                type="button"
                onClick={() => setDeskMode('library')}
                className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                  deskMode === 'library' ? 'bg-teal-700 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <BookOpen size={14} />
                <span>Tactic Library ({CLASSROOM_TACTICS_LIBRARY.length + schoolCustomTactics.length})</span>
              </button>
            </div>
          )}
        </div>
      </div>

      {statusBanner && (
        <div
          role="status"
          className="p-3.5 rounded-2xl bg-teal-50 border border-teal-200 text-xs text-teal-950 font-medium flex items-center justify-between gap-2"
        >
          <div className="flex items-center gap-2">
            <ShieldCheck size={16} className="text-teal-700 flex-shrink-0" />
            <span>{statusBanner}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusBanner(null)}
            className="text-[11px] font-bold text-teal-800 hover:underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* CONSENT GATE: "What Your Principal Can & Cannot See" */}
      {!consent?.accepted ? (
        <div className="p-6 rounded-3xl bg-[#FAFAF7] border-2 border-teal-200/80 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Lock size={18} className="text-teal-800" />
              <h4 className="text-base font-black text-slate-900">
                {consentLang === 'hi'
                  ? 'सहमति एवं गोपनीयता सीमा: प्रधानाचार्य क्या देख सकते हैं और क्या नहीं'
                  : 'Consent & Boundaries: What Your Principal Can and Cannot See'}
              </h4>
            </div>
            <div className="flex items-center gap-1 bg-white p-1 rounded-xl border border-slate-200 self-start">
              <button
                type="button"
                onClick={() => setConsentLang('en')}
                className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                  consentLang === 'en' ? 'bg-teal-700 text-white' : 'text-slate-600'
                }`}
              >
                English
              </button>
              <button
                type="button"
                onClick={() => setConsentLang('hi')}
                className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                  consentLang === 'hi' ? 'bg-teal-700 text-white' : 'text-slate-600'
                }`}
              >
                हिन्दी
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs leading-relaxed">
            <div className="p-4 rounded-2xl bg-white border border-emerald-200 space-y-2">
              <div className="font-black text-emerald-900 uppercase tracking-wider text-[11px]">
                {consentLang === 'hi' ? 'प्रधानाचार्य / स्कूल कभी नहीं देख सकते:' : 'Your Principal & School CANNOT See:'}
              </div>
              <ul className="space-y-1.5 text-slate-700 list-disc pl-4">
                {consentLang === 'hi' ? (
                  <>
                    <li>आपने इस सहायता लाइन का उपयोग किया या नहीं।</li>
                    <li>आपका नाम, मोबाइल नंबर, कक्षा घटना या कोई भी लिखा गया संदेश।</li>
                    <li>कोई भी HR मूल्यांकन या व्यक्तिगत रिकॉर्ड — सब कुछ आपके डिवाइस पर ही रहता है।</li>
                  </>
                ) : (
                  <>
                    <li>Whether you opened or used this educator sanctuary.</li>
                    <li>Your name, phone number, classroom incident details, or any reflection.</li>
                    <li>Any HR evaluation or persistent staff record — all entries stay encrypted on your device.</li>
                  </>
                )}
              </ul>
            </div>

            <div className="p-4 rounded-2xl bg-white border border-slate-200 space-y-2">
              <div className="font-black text-slate-800 uppercase tracking-wider text-[11px]">
                {consentLang === 'hi' ? 'स्पष्ट सीमाएँ और सुरक्षा नियम:' : 'Clear Boundaries & Safety Commitments:'}
              </div>
              <ul className="space-y-1.5 text-slate-700 list-disc pl-4">
                {consentLang === 'hi' ? (
                  <>
                    <li>यह एक AI व सहकर्मी सहायता उपकरण है — डॉक्टर या क्लिनिकल काउंसलर नहीं।</li>
                    <li>संयुक्त स्कूल आँकड़े केवल ≥ 10 सक्रिय शिक्षक और ≥ 5 घटनाएँ होने पर ही दिख सकते हैं।</li>
                    <li>आप किसी भी समय <strong>DELETE ME</strong> दबाकर सारा डेटा तुरंत मिटा सकते हैं।</li>
                    <li>आत्म-हानि या बाल सुरक्षा (POCSO) के मामलों में केवल 112 / 14416 / 1098 मार्गदर्शन लागू होता है।</li>
                  </>
                ) : (
                  <>
                    <li>I am a practical AI classroom assistant, NOT a doctor or clinical counsellor.</li>
                    <li>School-wide totals remain locked unless ≥ 10 active teachers AND ≥ 5 incidents exist.</li>
                    <li>Delete anytime via <strong>DELETE ME</strong> or set auto-clear on exit (0 days / 7d / 30d).</li>
                    <li>Safety & emergency disclosures route deterministically to 112 / Tele-MANAS 14416 / Childline 1098.</li>
                  </>
                )}
              </ul>
            </div>
          </div>

          <label className="flex items-start gap-3 p-3.5 rounded-2xl bg-white border border-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={consentChecked}
              onChange={(e) => setConsentChecked(e.target.checked)}
              className="mt-0.5 w-4 h-4 accent-teal-700"
            />
            <span className="text-xs text-slate-700 font-medium leading-relaxed">
              {consentLang === 'hi'
                ? 'हाँ (YES), मैंने ऊपर लिखी गोपनीयता और गैर-क्लिनिकल सीमाएँ पढ़ ली हैं और मैं कक्षा सहायता डेस्क खोलना चाहती/चाहता हूँ।'
                : 'YES — I understand that TeacherWell is a non-clinical classroom support assistant, zero individual data is visible to my principal, and I can erase everything anytime.'}
            </span>
          </label>

          <button
            type="button"
            disabled={!consentChecked}
            onClick={handleAcceptConsent}
            className="min-h-[44px] px-6 py-3 rounded-2xl bg-teal-700 hover:bg-teal-800 disabled:bg-slate-300 text-white font-bold text-xs flex items-center gap-2 transition-colors cursor-pointer disabled:cursor-not-allowed shadow-xs"
          >
            <CheckCircle2 size={16} />
            <span>{consentLang === 'hi' ? 'हाँ, निजी शिक्षक डेस्क खोलें (YES)' : 'Reply YES — Enter 4-Min Educator Line'}</span>
          </button>
        </div>
      ) : (
        <>
          {/* Privacy, Retention & Command Strip */}
          <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold text-slate-700">Retention:</span>
              {([
                { days: 0, label: 'Clear on Exit' },
                { days: 7, label: '7 Days' },
                { days: 30, label: '30 Days' },
              ] as const).map((opt) => (
                <button
                  key={opt.days}
                  type="button"
                  onClick={() => handleRetentionChange(opt.days)}
                  className={`px-2.5 py-1 rounded-lg font-bold text-[11px] border cursor-pointer transition-colors ${
                    retentionDays === opt.days
                      ? 'bg-teal-700 text-white border-teal-700'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleTogglePause}
                className="px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-slate-700 font-bold text-[11px] flex items-center gap-1 cursor-pointer"
              >
                {isPaused ? <PlayCircle size={14} className="text-emerald-700" /> : <PauseCircle size={14} className="text-amber-700" />}
                <span>{isPaused ? 'Resume' : 'STOP (Pause)'}</span>
              </button>
              <button
                type="button"
                onClick={() => handleSubmitIncident('HUMAN')}
                className="px-3 py-1.5 rounded-xl bg-amber-50 hover:bg-amber-100 border border-amber-200 text-amber-900 font-bold text-[11px] flex items-center gap-1 cursor-pointer"
              >
                <Users size={14} />
                <span>HUMAN</span>
              </button>
              <button
                type="button"
                onClick={handleDeleteAll}
                className="px-3 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-800 font-bold text-[11px] flex items-center gap-1 cursor-pointer"
              >
                <Trash2 size={14} />
                <span>DELETE ME</span>
              </button>
            </div>
          </div>

          {deskMode === 'triage' ? (
            <div className="space-y-5">
              {/* Grade Band, Language & Quick Chips */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[11px] font-bold text-slate-500">Class Band:</span>
                  {([
                    { id: 'all', label: 'Any' },
                    { id: 'primary', label: 'Primary 1–5' },
                    { id: 'middle', label: 'Middle 6–8' },
                    { id: 'secondary', label: 'Secondary 9–12' },
                  ] as const).map((band) => (
                    <button
                      key={band.id}
                      type="button"
                      onClick={() => setGradeBand(band.id)}
                      className={`px-3 py-1 rounded-full text-[11px] font-bold border cursor-pointer ${
                        gradeBand === band.id
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {band.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2 flex-wrap md:justify-end">
                  <span className="text-[11px] font-bold text-slate-500">Reply Language:</span>
                  {([
                    { id: 'en', label: 'English' },
                    { id: 'hi', label: 'हिन्दी' },
                    { id: 'hinglish', label: 'Hinglish' },
                  ] as const).map((lang) => (
                    <button
                      key={lang.id}
                      type="button"
                      onClick={() => setLanguage(lang.id)}
                      className={`px-3 py-1 rounded-full text-[11px] font-bold border cursor-pointer ${
                        language === lang.id
                          ? 'bg-teal-700 text-white border-teal-700'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-100'
                      }`}
                    >
                      {lang.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* 1-Tap Common Mid-Day Scenario Chips */}
              <div className="flex flex-wrap gap-2">
                {SCENARIO_CHIPS.map((chip) => (
                  <button
                    key={chip.label}
                    type="button"
                    onClick={() => setMessageInput(chip.prompt)}
                    className="px-3 py-1.5 rounded-xl bg-amber-50/70 hover:bg-amber-100/80 border border-amber-200 text-amber-950 text-[11px] font-semibold transition-colors cursor-pointer"
                  >
                    ⚡ {chip.label}
                  </button>
                ))}
              </div>

              {/* Incident Input Box */}
              <div className="space-y-2">
                <label htmlFor="teacher-incident-input" className="block text-xs font-bold text-slate-700">
                  What just happened in class? (Names/phones are redacted automatically before processing)
                </label>
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <textarea
                    id="teacher-incident-input"
                    rows={2}
                    value={messageInput}
                    disabled={isPaused}
                    onChange={(e) => setMessageInput(e.target.value)}
                    placeholder="E.g. Two boys pushed each other in Class 8 right before lunch, or type HUMAN / HELP / DELETE ME..."
                    className="flex-1 text-xs p-3.5 rounded-2xl bg-slate-50 border border-slate-300 focus:outline-none focus:ring-2 focus:ring-teal-600 resize-none disabled:opacity-60"
                  />
                  <button
                    type="button"
                    disabled={isPaused || !messageInput.trim() || isProcessing}
                    onClick={() => handleSubmitIncident()}
                    className="min-h-[44px] px-5 py-3 rounded-2xl bg-teal-700 hover:bg-teal-800 disabled:bg-slate-300 text-white font-bold text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer flex-shrink-0"
                  >
                    <Send size={15} />
                    <span>{isProcessing ? 'Checking...' : 'Get 4-Min Step'}</span>
                  </button>
                </div>
              </div>

              {/* Active Safety / Classroom Triage Response Card */}
              {activeResponse && (
                <div
                  role="region"
                  aria-label="Teacher Triage Response"
                  className={`p-5 rounded-3xl border-2 space-y-4 ${
                    activeResponse.priority === 'P0'
                      ? 'bg-rose-50/70 border-rose-300'
                      : activeResponse.priority === 'P1'
                        ? 'bg-amber-50/70 border-amber-300'
                        : 'bg-[#FAFAF7] border-teal-200'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {activeResponse.priority === 'P0' && (
                        <span className="px-2.5 py-1 rounded-full bg-rose-700 text-white text-[10px] font-black uppercase flex items-center gap-1">
                          <AlertTriangle size={12} /> P0 {activeResponse.classification.riskLevel.toUpperCase()} SAFETY ROUTE
                        </span>
                      )}
                      {activeResponse.priority === 'P1' && (
                        <span className="px-2.5 py-1 rounded-full bg-amber-700 text-white text-[10px] font-black uppercase flex items-center gap-1">
                          <AlertTriangle size={12} /> P1 PEER / GROUNDING SUPPORT
                        </span>
                      )}
                      {activeResponse.priority === 'P2' && (
                        <span className="px-2.5 py-1 rounded-full bg-teal-700 text-white text-[10px] font-black uppercase">
                          P2 {CATEGORY_LABELS[activeResponse.classification.category]}
                        </span>
                      )}
                      <span className="text-[10px] font-mono text-slate-500">
                        Engine: {activeResponse.engine}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          sovereignVoice.speak(activeResponse.replyText, {
                            lang: activeResponse.classification.language === 'hi' ? 'hi-IN' : 'en-IN',
                          })
                        }
                        className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-slate-700 text-[11px] font-bold flex items-center gap-1 hover:bg-slate-100 cursor-pointer"
                      >
                        <Volume2 size={12} />
                        <span>Listen</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveResponse(null);
                          setStatusBanner('Cleared from screen — left behind at the school gate.');
                        }}
                        className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-slate-600 text-[11px] font-bold hover:bg-slate-100 cursor-pointer"
                      >
                        Clear View
                      </button>
                    </div>
                  </div>

                  {/* Primary Non-Clinical Response */}
                  <p className="text-sm font-medium text-slate-900 leading-relaxed">
                    {activeResponse.replyText}
                  </p>

                  {/* Somatic Bell Action for Elevated / Routine Stress */}
                  {activeResponse.priority !== 'P0' && onTriggerBell && (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={onTriggerBell}
                        className="px-3.5 py-2 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-950 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Wind size={14} />
                        <span>Trigger 432 Hz Mindful Breath</span>
                      </button>
                    </div>
                  )}

                  {/* Verified National Helplines Bar for Crisis / Safeguarding / Elevated */}
                  {activeResponse.priority !== 'P2' && (
                    <div className="p-4 rounded-2xl bg-white border border-rose-200 space-y-2.5">
                      <div className="text-xs font-black text-rose-900 flex items-center gap-1.5">
                        <PhoneCall size={14} />
                        <span>24/7 Verified Support Lines (Tap to Call)</span>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {activeResponse.helplineNumbers.map((hl) => (
                          <a
                            key={hl.number}
                            href={`tel:${hl.number.replace(/\s+/g, '')}`}
                            className="min-h-[44px] px-3.5 py-2 rounded-xl bg-rose-700 hover:bg-rose-800 text-white text-xs font-bold flex items-center gap-2 shadow-xs"
                          >
                            <PhoneCall size={13} />
                            <span>{hl.label}: {hl.number}</span>
                          </a>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Top Matched Curated Script (Routine Only) */}
                  {activeResponse.matchedTactics[0] && activeResponse.priority === 'P2' && (
                    <div className="p-4 rounded-2xl bg-white border border-teal-200 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-black text-teal-950">
                          Exact Words to Try: {activeResponse.matchedTactics[0].titleEn}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            handleCopyScript(
                              activeResponse.matchedTactics[0].id,
                              activeResponse.classification.language === 'hi'
                                ? activeResponse.matchedTactics[0].exactScriptHi
                                : activeResponse.matchedTactics[0].exactScriptEn
                            )
                          }
                          className="px-2.5 py-1 rounded-lg bg-teal-50 hover:bg-teal-100 text-teal-800 text-[11px] font-bold flex items-center gap-1 cursor-pointer"
                        >
                          <Copy size={12} />
                          <span>{copiedId === activeResponse.matchedTactics[0].id ? 'Copied' : 'Copy Script'}</span>
                        </button>
                      </div>
                      <blockquote className="text-xs italic text-slate-800 bg-teal-50/60 p-3 rounded-xl border border-teal-100">
                        {activeResponse.classification.language === 'hi'
                          ? activeResponse.matchedTactics[0].exactScriptHi
                          : activeResponse.matchedTactics[0].exactScriptEn}
                      </blockquote>
                      <p className="text-[11px] text-rose-800 font-medium">
                        <strong>Avoid:</strong> {activeResponse.matchedTactics[0].avoidSaying}
                      </p>
                    </div>
                  )}

                  {/* Peer Escalation & WhatsApp Concierge Bridge */}
                  <div className="p-4 rounded-2xl bg-white border border-slate-200 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                        <Users size={15} className="text-teal-700" />
                        <span>Senior Peer / School Wellness Coordinator Handoff</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setShowHandoffConfig(!showHandoffConfig)}
                        className="text-[11px] font-bold text-teal-800 hover:underline cursor-pointer self-start"
                      >
                        {showHandoffConfig ? 'Hide Peer Number' : peerPhone ? 'Edit Peer Contact' : '+ Configure Peer WhatsApp Line'}
                      </button>
                    </div>

                    {showHandoffConfig && (
                      <div className="flex flex-col sm:flex-row gap-2 items-center">
                        <input
                          type="tel"
                          value={peerPhone}
                          onChange={(e) => handleSavePeerPhone(e.target.value)}
                          placeholder="On-call senior teacher / wellness peer WhatsApp (e.g. 98XXXXXXXX)"
                          className="flex-1 w-full text-xs px-3 py-2 rounded-xl border border-slate-300"
                        />
                        <span className="text-[10px] text-slate-500">Stored only on your device.</span>
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={isEscalating || escalatedResponseId === activeResponse.id}
                        onClick={() => void handleEscalateToSchoolQueue()}
                        className={`min-h-[44px] px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-2 cursor-pointer transition-colors ${
                          escalatedResponseId === activeResponse.id
                            ? 'bg-emerald-100 text-emerald-900 border border-emerald-300'
                            : 'bg-indigo-700 hover:bg-indigo-800 text-white'
                        }`}
                      >
                        <Users size={14} />
                        <span>
                          {escalatedResponseId === activeResponse.id
                            ? 'Sent to School Peer Queue (Zero Identity)'
                            : isEscalating
                              ? 'Routing...'
                              : 'Escalate Anonymously to School Peer Queue'}
                        </span>
                      </button>

                      {buildPeerWhatsAppUrl() ? (
                        <a
                          href={buildPeerWhatsAppUrl()!}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold inline-flex items-center gap-2"
                        >
                          <PhoneCall size={14} />
                          <span>Send Anonymised Handoff via WhatsApp</span>
                        </a>
                      ) : (
                        <span className="text-[11px] text-slate-500">
                          Route to your school&apos;s Senior Peer Queue above or add a colleague WhatsApp number (or call Tele-MANAS 14416 anytime).
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Disclaimers */}
                  <div className="space-y-1">
                    {activeResponse.disclaimers.map((d, i) => (
                      <div key={i} className="text-[10px] text-slate-500 flex items-center gap-1.5">
                        <HelpCircle size={11} className="flex-shrink-0" />
                        <span>{d}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Optional Private 24h Reflection Debrief History */}
              {sessions.length > 0 && (
                <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black text-slate-800">
                      Private Recent Check-Ins ({sessions.length}) — On-Device Only
                    </span>
                    <span className="text-[10px] text-slate-500">Optional 24h outcome tag</span>
                  </div>
                  <div className="space-y-2 max-h-48 overflow-y-auto">
                    {sessions.slice(0, 5).map((s) => (
                      <div key={s.id} className="p-3 rounded-xl bg-white border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                        <div>
                          <span className="font-bold text-slate-800">{CATEGORY_LABELS[s.category]}</span>
                          <p className="text-[11px] text-slate-500 truncate max-w-md">{s.redactedPrompt}</p>
                        </div>
                        <div className="flex items-center gap-1.5">
                          {(['resolved', 'escalated', 'follow_up'] as const).map((tag) => (
                            <button
                              key={tag}
                              type="button"
                              onClick={() => handleTagOutcome(s.id, tag)}
                              className={`px-2 py-1 rounded-lg text-[10px] font-bold border cursor-pointer ${
                                s.outcome === tag
                                  ? 'bg-teal-700 text-white border-teal-700'
                                  : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                              }`}
                            >
                              {tag === 'resolved' ? 'Settled' : tag === 'escalated' ? 'Peer Help' : 'Follow-Up'}
                            </button>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          ) : (
            /* Curated Tactic Library Explorer */
            <div className="space-y-4">
              <div className="flex flex-col sm:flex-row gap-3">
                <div className="relative flex-1">
                  <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={libraryQuery}
                    onChange={(e) => setLibraryQuery(e.target.value)}
                    placeholder="Search tactics (e.g. chair, recess, parent, inspection, 2pm)..."
                    className="w-full pl-9 pr-3 py-2.5 text-xs rounded-xl bg-slate-50 border border-slate-200 focus:outline-none focus:ring-2 focus:ring-teal-600"
                  />
                </div>
                <select
                  value={libraryCategory}
                  onChange={(e) => setLibraryCategory(e.target.value as IncidentCategory | 'all')}
                  aria-label="Filter tactic category"
                  className="text-xs font-bold px-3 py-2.5 rounded-xl bg-slate-50 border border-slate-200"
                >
                  <option value="all">All Categories</option>
                  <option value="student_aggression">Classroom Aggression</option>
                  <option value="disruption">Class Disruption</option>
                  <option value="parent_conflict">Parent Tension</option>
                  <option value="admin_pressure">Admin & Workload</option>
                  <option value="peer_conflict">Staffroom Friction</option>
                  <option value="emotional_overload">Emotional Overload</option>
                </select>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {filteredLibrary.map((tactic) => (
                  <div key={tactic.id} className="p-4 rounded-2xl bg-[#FAFAF7] border border-slate-200 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-[10px] font-black uppercase text-teal-800 bg-teal-50 px-2 py-0.5 rounded-full border border-teal-200">
                            {CATEGORY_LABELS[tactic.category]} • {tactic.windowMinutes}m
                          </span>
                          {tactic.isCampusCustom && (
                            <span className="text-[10px] font-black uppercase text-indigo-800 bg-indigo-50 px-2 py-0.5 rounded-full border border-indigo-200">
                              Campus Custom
                            </span>
                          )}
                        </div>
                        <h5 className="text-sm font-black text-slate-900 mt-1">{tactic.titleEn}</h5>
                        <div className="text-[11px] font-serif text-slate-600">{tactic.titleHi}</div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleCopyScript(tactic.id, tactic.exactScriptEn)}
                        className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-[10px] font-bold text-slate-700 hover:bg-slate-100 cursor-pointer flex items-center gap-1"
                      >
                        <Copy size={11} />
                        <span>{copiedId === tactic.id ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                    <p className="text-xs text-slate-700 leading-relaxed">{tactic.immediateStepEn}</p>
                    <div className="p-2.5 rounded-xl bg-white border border-slate-200 text-[11px] italic text-slate-800">
                      {tactic.exactScriptEn}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {/* Mathematical Principal-Confidentiality Firewall Notice (n >= 10) */}
      <div className="p-4 rounded-2xl bg-slate-900 text-slate-200 text-[11px] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Lock size={15} className="text-emerald-400 flex-shrink-0" />
          <span>
            <strong>Principal Confidentiality Lock:</strong> School-level teacher pulse stays strictly hidden below <strong>10 active teachers &amp; 5 incidents</strong>.
          </span>
        </div>
        <span className="font-mono text-[10px] px-2.5 py-1 rounded-full bg-white/10 text-amber-300 border border-white/15">
          {aggregateCheck.allowed ? 'Digest Threshold Met' : aggregateCheck.reason}
        </span>
      </div>

      <SchoolTokenRedeemModal
        isOpen={showTokenModal}
        onClose={() => setShowTokenModal(false)}
        roleLabel="teacher"
        onRedeemed={() => {
          listSchoolTactics().then(setSchoolCustomTactics).catch(() => {});
          setStatusBanner('Campus faculty code linked safely. School Playbook & Peer Queue connected.');
        }}
      />
    </div>
  );
};
