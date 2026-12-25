import React, { useCallback, useEffect, useState } from 'react';
import {
  ShieldCheck,
  Lock,
  Eye,
  CheckCircle2,
  Clock,
  AlertTriangle,
  BookOpen,
  Plus,
  Trash2,
  BarChart3,
  UserCheck,
  FileWarning,
  Sparkles,
} from 'lucide-react';
import {
  GatedTeacherDigest,
  SchoolTacticRecord,
  TeacherEscalationRecord,
  addSchoolTactic,
  claimTeacherEscalation,
  closeTeacherEscalation,
  deleteSchoolTactic,
  getGatedTeacherDigest,
  listSchoolTactics,
  listTeacherEscalations,
  openTeacherEscalationThread,
} from '../../services/schoolService';
import { somaticAudio } from '../../utils/audioSynthesis';

interface SchoolResponderConsoleProps {
  onDataChanged?: () => void;
}

const OUTCOME_TAGS = [
  'Co-regulated & Returned to Learning',
  'Warm Parent-School Follow-up',
  'Counselor Consultation Scheduled',
  'POCSO / Mandatory Safeguard Referral',
  'Restorative Circle Scheduled',
];

function formatElapsed(iso: string): string {
  const diffMs = Date.now() - Date.parse(iso);
  if (!Number.isFinite(diffMs) || diffMs < 0) return 'Just now';
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.floor(hrs / 24)}d ago`;
}

export const SchoolResponderConsole: React.FC<SchoolResponderConsoleProps> = ({ onDataChanged }) => {
  const [escalations, setEscalations] = useState<TeacherEscalationRecord[]>([]);
  const [digest, setDigest] = useState<GatedTeacherDigest | null>(null);
  const [tactics, setTactics] = useState<SchoolTacticRecord[]>([]);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [selectedOutcomeById, setSelectedOutcomeById] = useState<Record<string, string>>({});
  const [noteById, setNoteById] = useState<Record<string, string>>({});
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  // Custom School Tactic Publisher Form (FR-10)
  const [tacticTitle, setTacticTitle] = useState('');
  const [tacticGradeBand, setTacticGradeBand] = useState('all');
  const [tacticCategory, setTacticCategory] = useState('disruption');
  const [tacticSummary, setTacticSummary] = useState('');
  const [tacticScript, setTacticScript] = useState('');
  const [tacticStepsText, setTacticStepsText] = useState('');

  const loadAll = useCallback(async () => {
    setIsLoading(true);
    try {
      const [escList, digestData, tacticList] = await Promise.all([
        listTeacherEscalations().catch(() => []),
        getGatedTeacherDigest().catch(() => null),
        listSchoolTactics().catch(() => []),
      ]);
      setEscalations(escList);
      setDigest(digestData);
      setTactics(tacticList);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleOpenAuditedThread = async (escId: string) => {
    if (expandedId === escId) {
      setExpandedId(null);
      return;
    }
    somaticAudio.playSoftChime();
    try {
      const updated = await openTeacherEscalationThread(escId);
      setEscalations((prev) => prev.map((item) => (item.id === escId ? updated : item)));
      setExpandedId(escId);
      setStatusMessage(
        `Immutable audit log recorded (Access #${updated.opened_by_responder_count}) before unlocking redacted thread.`
      );
    } catch (err) {
      setStatusMessage(String(err));
    }
  };

  const handleClaim = async (escId: string) => {
    somaticAudio.playSoftChime();
    try {
      const updated = await claimTeacherEscalation(escId);
      setEscalations((prev) => prev.map((item) => (item.id === escId ? updated : item)));
      setStatusMessage('Support thread claimed. SLA timer active for warm peer follow-up.');
      onDataChanged?.();
    } catch (err) {
      setStatusMessage(String(err));
    }
  };

  const handleClose = async (escId: string) => {
    const tag = selectedOutcomeById[escId] || OUTCOME_TAGS[0];
    const note = noteById[escId] || '';
    somaticAudio.playStarBeaconChime();
    try {
      const updated = await closeTeacherEscalation(escId, tag, note);
      setEscalations((prev) => prev.map((item) => (item.id === escId ? updated : item)));
      const freshDigest = await getGatedTeacherDigest().catch(() => null);
      if (freshDigest) setDigest(freshDigest);
      setStatusMessage(`Thread closed with anonymous outcome "${tag}". Aggregate digest refreshed.`);
      onDataChanged?.();
    } catch (err) {
      setStatusMessage(String(err));
    }
  };

  const handlePublishTactic = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!tacticTitle.trim() || !tacticSummary.trim()) return;
    somaticAudio.playStarBeaconChime();
    const steps = tacticStepsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
    try {
      const created = await addSchoolTactic({
        title: tacticTitle.trim(),
        gradeBand: tacticGradeBand,
        category: tacticCategory,
        summary: tacticSummary.trim(),
        steps: steps.length > 0 ? steps : [tacticSummary.trim()],
        scriptLine:
          tacticScript.trim() ||
          'Let us pause for three breaths before deciding the next classroom step.',
      });
      setTactics((prev) => [created, ...prev]);
      setTacticTitle('');
      setTacticSummary('');
      setTacticScript('');
      setTacticStepsText('');
      setStatusMessage(
        `Published "${created.title}" to Campus Tactic Library for teachers on this school tenant.`
      );
      onDataChanged?.();
    } catch (err) {
      setStatusMessage(String(err));
    }
  };

  const handleDeleteTactic = async (tacticId: string) => {
    somaticAudio.playSoftChime();
    try {
      await deleteSchoolTactic(tacticId);
      setTactics((prev) => prev.filter((t) => t.id !== tacticId));
      onDataChanged?.();
    } catch (err) {
      setStatusMessage(String(err));
    }
  };

  const openCount = escalations.filter((e) => e.status !== 'closed').length;

  return (
    <div className="space-y-6">
      {/* Architecture & Confidentiality Guarantee */}
      <div className="p-5 rounded-3xl bg-gradient-to-br from-teal-900 to-slate-900 text-white shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <ShieldCheck size={18} className="text-teal-300" />
            <span className="text-[11px] font-black uppercase tracking-wider text-teal-200">
              TeacherWell Responder Console (FR-07 • FR-10 • FR-12)
            </span>
          </div>
          <h2 className="text-lg md:text-xl font-black tracking-tight">
            Confidential Educator Peer Support Queue &amp; Privacy-Gated Pulse
          </h2>
          <p className="text-xs text-slate-300 max-w-2xl leading-relaxed">
            Every thread in this queue contains zero reporter name, mobile number, or account link. Opening a redacted thread writes an immutable audit log entry; school-wide pulse unlocks only at n&nbsp;≥&nbsp;10 active teachers &amp; ≥&nbsp;5 incidents.
          </p>
        </div>

        <div className="flex flex-wrap gap-2 flex-shrink-0">
          <div className="px-3.5 py-2 rounded-2xl bg-white/10 border border-white/15 text-xs">
            <span className="text-slate-300 block text-[10px]">Open Threads</span>
            <span className="text-base font-black text-amber-300">{openCount} Active</span>
          </div>
          <div className="px-3.5 py-2 rounded-2xl bg-white/10 border border-white/15 text-xs">
            <span className="text-slate-300 block text-[10px]">School Tactics</span>
            <span className="text-base font-black text-teal-300">{tactics.length} Published</span>
          </div>
        </div>
      </div>

      {statusMessage && (
        <div
          role="status"
          className="p-3.5 rounded-2xl bg-teal-50 border border-teal-200 text-xs text-teal-950 font-semibold flex items-center justify-between gap-2"
        >
          <div className="flex items-center gap-2">
            <ShieldCheck size={15} className="text-teal-700 flex-shrink-0" />
            <span>{statusMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            className="text-[11px] font-bold text-teal-800 hover:underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* 1. Privacy-Gated Teacher Support Digest (FR-12) */}
      <div className="bg-white border border-slate-200 rounded-3xl p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-4">
          <div className="flex items-center gap-2">
            <BarChart3 size={18} className="text-indigo-700" />
            <h3 className="text-base font-black text-slate-900">
              Aggregate Educator Support Digest (K-Safe FR-12 Gate)
            </h3>
          </div>
          <span
            className={`text-[10px] font-black uppercase px-3 py-1 rounded-full border ${
              digest?.unlocked
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-amber-50 text-amber-900 border-amber-200'
            }`}
          >
            {digest?.unlocked ? 'Threshold Met • Small-Cell Suppression (<5) Active' : 'Privacy Lock Engaged'}
          </span>
        </div>

        {digest && !digest.unlocked ? (
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
            <div className="flex items-start gap-2.5 text-xs text-slate-700">
              <Lock size={16} className="text-amber-700 flex-shrink-0 mt-0.5" />
              <span>{digest.lock_reason}</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="p-3 rounded-xl bg-white border border-slate-200">
                <div className="flex justify-between font-bold text-slate-700 mb-1">
                  <span>Active Faculty Threshold</span>
                  <span>
                    {digest.active_teachers} / {digest.min_teachers_required}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className="h-full bg-indigo-600 transition-all"
                    style={{
                      width: `${Math.min(100, (digest.active_teachers / digest.min_teachers_required) * 100)}%`,
                    }}
                  />
                </div>
              </div>
              <div className="p-3 rounded-xl bg-white border border-slate-200">
                <div className="flex justify-between font-bold text-slate-700 mb-1">
                  <span>Logged Escalations Threshold</span>
                  <span>
                    {digest.total_incidents} / {digest.min_incidents_required}
                  </span>
                </div>
                <div className="h-2 rounded-full bg-slate-100 overflow-hidden">
                  <div
                    className="h-full bg-teal-600 transition-all"
                    style={{
                      width: `${Math.min(100, (digest.total_incidents / digest.min_incidents_required) * 100)}%`,
                    }}
                  />
                </div>
              </div>
            </div>
          </div>
        ) : digest?.unlocked ? (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
              <div className="font-black text-slate-800 uppercase text-[10px]">
                By Class Band (Cell ≥ 5)
              </div>
              {digest.grade_band_counts.length === 0 ? (
                <p className="text-slate-500">Buckets below 5 suppressed.</p>
              ) : (
                digest.grade_band_counts.map((b) => (
                  <div key={b.label} className="flex justify-between font-bold text-slate-700">
                    <span>{b.label}</span>
                    <span>{b.count}</span>
                  </div>
                ))
              )}
            </div>
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
              <div className="font-black text-slate-800 uppercase text-[10px]">
                By Support Category (Cell ≥ 5)
              </div>
              {digest.category_counts.length === 0 ? (
                <p className="text-slate-500">Buckets below 5 suppressed.</p>
              ) : (
                digest.category_counts.map((b) => (
                  <div key={b.label} className="flex justify-between font-bold text-slate-700">
                    <span className="truncate max-w-[180px]">{b.label}</span>
                    <span>{b.count}</span>
                  </div>
                ))
              )}
            </div>
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
              <div className="font-black text-slate-800 uppercase text-[10px]">
                Resolution Velocity
              </div>
              <div className="text-lg font-black text-emerald-700">
                {digest.avg_resolution_minutes != null
                  ? `${digest.avg_resolution_minutes} mins avg`
                  : 'Suppressed (< 5 closed)'}
              </div>
              <p className="text-[11px] text-slate-500">
                Active faculty: {digest.active_teachers} • Total incidents: {digest.total_incidents}
              </p>
            </div>
          </div>
        ) : null}
      </div>

      {/* 2. Confidential Responder Escalation Queue (US-7 / FR-07 / FR-09) */}
      <div className="bg-white border border-slate-200 rounded-3xl p-6 space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 pb-3">
          <div className="flex items-center gap-2">
            <FileWarning size={18} className="text-rose-700" />
            <h3 className="text-base font-black text-slate-900">
              Confidential Peer Support Queue ({escalations.length})
            </h3>
          </div>
          <button
            type="button"
            onClick={() => void loadAll()}
            className="text-xs font-bold text-indigo-700 hover:underline cursor-pointer"
          >
            Refresh Queue
          </button>
        </div>

        {isLoading ? (
          <div className="text-xs text-slate-500 py-4">Loading encrypted support queue...</div>
        ) : escalations.length === 0 ? (
          <div className="p-6 rounded-2xl bg-slate-50 border border-dashed border-slate-300 text-center space-y-1.5">
            <UserCheck size={24} className="mx-auto text-teal-700" />
            <p className="text-xs font-bold text-slate-700">
              No pending educator escalations in this queue.
            </p>
            <p className="text-[11px] text-slate-500">
              When a teacher taps &ldquo;Escalate to School Peer Queue&rdquo; or logs a P0/P1 classroom event in TeacherWell Desk, an anonymized thread arrives here with zero sender identity.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {escalations.map((esc) => {
              const isExpanded = expandedId === esc.id;
              return (
                <div
                  key={esc.id}
                  className={`p-4 rounded-2xl border-2 transition-colors space-y-3 ${
                    esc.priority === 'P0'
                      ? 'bg-rose-50/40 border-rose-200'
                      : esc.priority === 'P1'
                        ? 'bg-amber-50/40 border-amber-200'
                        : 'bg-slate-50 border-slate-200'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase ${
                          esc.priority === 'P0'
                            ? 'bg-rose-700 text-white'
                            : esc.priority === 'P1'
                              ? 'bg-amber-700 text-white'
                              : 'bg-teal-700 text-white'
                        }`}
                      >
                        {esc.priority}
                      </span>
                      <span className="text-xs font-black text-slate-900">{esc.category}</span>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-600">
                        Band: {esc.grade_band}
                      </span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-md uppercase ${
                          esc.status === 'closed'
                            ? 'bg-emerald-100 text-emerald-800'
                            : esc.status === 'claimed'
                              ? 'bg-indigo-100 text-indigo-800'
                              : 'bg-amber-100 text-amber-900'
                        }`}
                      >
                        {esc.status}
                      </span>
                    </div>

                    <div className="flex items-center gap-3 text-[11px] text-slate-500">
                      <span className="flex items-center gap-1">
                        <Clock size={12} />
                        {formatElapsed(esc.created_at)}
                      </span>
                      <span>Opens audited: {esc.opened_by_responder_count}</span>
                      <button
                        type="button"
                        onClick={() => void handleOpenAuditedThread(esc.id)}
                        className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Eye size={12} />
                        <span>{isExpanded ? 'Hide Thread' : 'Open Thread (Audited)'}</span>
                      </button>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="p-4 rounded-xl bg-white border border-slate-200 space-y-3 text-xs">
                      <div>
                        <span className="text-[10px] font-black uppercase text-slate-500 block mb-1">
                          PII-Redacted Classroom Situation Summary (Decrypted On-Device)
                        </span>
                        <p className="text-slate-800 bg-slate-50 p-3 rounded-lg border border-slate-200 leading-relaxed">
                          {esc.redacted_summary}
                        </p>
                      </div>

                      {esc.status !== 'closed' ? (
                        <div className="space-y-2.5 pt-2 border-t border-slate-100">
                          <div className="flex flex-col sm:flex-row gap-2">
                            <select
                              aria-label={`Outcome tag for ${esc.id}`}
                              value={selectedOutcomeById[esc.id] || OUTCOME_TAGS[0]}
                              onChange={(e) =>
                                setSelectedOutcomeById((prev) => ({
                                  ...prev,
                                  [esc.id]: e.target.value,
                                }))
                              }
                              className="flex-1 px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold bg-white"
                            >
                              {OUTCOME_TAGS.map((tag) => (
                                <option key={tag} value={tag}>
                                  {tag}
                                </option>
                              ))}
                            </select>
                            <input
                              type="text"
                              value={noteById[esc.id] || ''}
                              onChange={(e) =>
                                setNoteById((prev) => ({ ...prev, [esc.id]: e.target.value }))
                              }
                              placeholder="Optional encrypted counselor follow-up note (zero teacher PII)"
                              className="flex-1 px-3 py-2 rounded-xl border border-slate-300 text-xs"
                            />
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {esc.status === 'open' && (
                              <button
                                type="button"
                                onClick={() => void handleClaim(esc.id)}
                                className="px-3.5 py-2 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 text-xs font-bold cursor-pointer flex items-center gap-1.5"
                              >
                                <AlertTriangle size={13} />
                                <span>Claim Support Thread</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => void handleClose(esc.id)}
                              className="px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold cursor-pointer flex items-center gap-1.5"
                            >
                              <CheckCircle2 size={13} />
                              <span>Close with Anonymous Tag</span>
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex flex-col gap-1">
                          <span className="font-bold text-emerald-900">
                            Closed Outcome: {esc.outcome_tag}
                          </span>
                          {esc.responder_note && (
                            <span className="text-emerald-800">Note: {esc.responder_note}</span>
                          )}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* 3. Custom School Tactic Publisher (FR-10) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={handlePublishTactic}
          className="lg:col-span-5 bg-white border border-slate-200 rounded-3xl p-6 space-y-3"
        >
          <div className="flex items-center gap-2 pb-2 border-b border-slate-100">
            <Sparkles size={17} className="text-indigo-700" />
            <h3 className="text-sm font-black text-slate-900">
              Publish Campus Classroom Tactic (FR-10)
            </h3>
          </div>
          <p className="text-[11px] text-slate-500">
            Custom tactics appear inside teachers&apos; offline Tactic Library tailored to your campus schedules and house assemblies.
          </p>
          <input
            type="text"
            value={tacticTitle}
            onChange={(e) => setTacticTitle(e.target.value)}
            placeholder="Tactic title (e.g. Post-Lunch Bell Reset Protocol)"
            className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300"
          />
          <div className="grid grid-cols-2 gap-2">
            <select
              value={tacticGradeBand}
              onChange={(e) => setTacticGradeBand(e.target.value)}
              aria-label="Campus tactic grade band"
              className="px-3 py-2 text-xs rounded-xl border border-slate-300 bg-white font-semibold"
            >
              <option value="all">All Grades</option>
              <option value="primary">Primary 1-5</option>
              <option value="middle">Middle 6-8</option>
              <option value="secondary">Secondary 9-12</option>
            </select>
            <select
              value={tacticCategory}
              onChange={(e) => setTacticCategory(e.target.value)}
              aria-label="Campus tactic category"
              className="px-3 py-2 text-xs rounded-xl border border-slate-300 bg-white font-semibold"
            >
              <option value="disruption">Class Disruption</option>
              <option value="student_aggression">Classroom Aggression</option>
              <option value="parent_conflict">Parent Tension</option>
              <option value="admin_pressure">Admin &amp; Workload</option>
              <option value="emotional_overload">Emotional Overload</option>
            </select>
          </div>
          <textarea
            rows={2}
            value={tacticSummary}
            onChange={(e) => setTacticSummary(e.target.value)}
            placeholder="Immediate 60-second step teachers can run right away..."
            className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 resize-none"
          />
          <input
            type="text"
            value={tacticScript}
            onChange={(e) => setTacticScript(e.target.value)}
            placeholder="Exact calm script phrase to speak aloud (optional)"
            className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300"
          />
          <textarea
            rows={2}
            value={tacticStepsText}
            onChange={(e) => setTacticStepsText(e.target.value)}
            placeholder="Optional bulleted follow-up steps (one per line)"
            className="w-full px-3 py-2 text-xs rounded-xl border border-slate-300 resize-none"
          />
          <button
            type="submit"
            disabled={!tacticTitle.trim() || !tacticSummary.trim()}
            className="w-full py-2.5 rounded-xl bg-indigo-700 hover:bg-indigo-800 disabled:bg-slate-300 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Plus size={14} />
            <span>Publish to Teacher Library</span>
          </button>
        </form>

        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-3xl p-6 space-y-3">
          <div className="flex items-center justify-between pb-2 border-b border-slate-100">
            <div className="flex items-center gap-2">
              <BookOpen size={17} className="text-teal-700" />
              <h3 className="text-sm font-black text-slate-900">
                Published School Playbook Tactics ({tactics.length})
              </h3>
            </div>
          </div>

          {tactics.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500">
              No school-specific tactics published yet. Add one on the left to share campus rituals with teachers.
            </div>
          ) : (
            <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
              {tactics.map((tac) => (
                <div
                  key={tac.id}
                  className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 flex items-start justify-between gap-3 text-xs"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="font-black text-slate-900">{tac.title}</span>
                      <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-800 border border-indigo-200 text-[10px] font-bold">
                        {tac.grade_band}
                      </span>
                    </div>
                    <p className="text-slate-700">{tac.summary}</p>
                    {tac.script_line && (
                      <p className="text-[11px] italic text-teal-900">
                        &ldquo;{tac.script_line}&rdquo;
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    aria-label={`Delete tactic ${tac.title}`}
                    onClick={() => void handleDeleteTactic(tac.id)}
                    className="p-1.5 rounded-lg text-slate-400 hover:text-rose-700 hover:bg-rose-50 cursor-pointer"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
