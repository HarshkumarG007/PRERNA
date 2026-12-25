import React, { useEffect, useState } from 'react';
import { 
  Building2, 
  Key, 
  Users, 
  Copy, 
  CheckCircle2, 
  ShieldCheck, 
  FileSpreadsheet, 
  Sparkles, 
  Receipt,
  BookOpen,
  Printer
} from 'lucide-react';
import { useSubscriptionStore } from '../../store/subscriptionStore';
import { generateTaxInvoice, downloadTaxInvoiceReceipt } from '../../services/paymentGateway';
import { somaticAudio } from '../../utils/audioSynthesis';
import { getSecureRandomString } from '../../utils/cryptoVault';
import { ClassroomHandoutModal } from './ClassroomHandoutModal';
import {
  listSchoolTokens,
  provisionSchoolTokens,
  toggleSchoolTokenStatus,
} from '../../services/schoolService';

interface StudentToken {
  id: string;
  token: string;
  gradeSection: string;
  targetRole?: 'student' | 'teacher';
  status: 'available' | 'claimed';
  createdAt: string;
}

interface InstitutionalAdminPortalProps {
  onDataChanged?: () => void;
}

export const InstitutionalAdminPortal: React.FC<InstitutionalAdminPortalProps> = ({ onDataChanged }) => {
  const { schoolLicense } = useSubscriptionStore();
  
  // Audience mode: Student cohort tokens vs Faculty/Teacher zero-PII join codes
  const [audienceMode, setAudienceMode] = useState<'students' | 'teachers'>('students');
  const [facultyWing, setFacultyWing] = useState('All Faculty');
  const [facultyCount, setFacultyCount] = useState<number>(20);

  // Batch generator state
  const [grade, setGrade] = useState('Grade 9');
  const [section, setSection] = useState('Section A');
  const [studentCount, setStudentCount] = useState<number>(30);
  const [generatedTokens, setGeneratedTokens] = useState<StudentToken[]>(() => {
    try {
      const saved = localStorage.getItem('prerna_school_tokens');
      if (!saved) return [];
      const parsed = JSON.parse(saved);
      if (!Array.isArray(parsed)) return [];
      return parsed.map((t: any, idx: number) => ({
        id: String(t.id || `tok_${idx}_${t.token}`),
        token: String(t.token),
        gradeSection: String(t.gradeSection || t.cohort_label || 'Grade 9 - Section A'),
        targetRole: (t.targetRole || t.target_role) === 'teacher' ? 'teacher' : 'student',
        status: t.status === 'claimed' ? 'claimed' : 'available',
        createdAt: String(t.createdAt || t.created_at || new Date().toISOString()),
      }));
    } catch {
      return [];
    }
  });
  const [copiedToken, setCopiedToken] = useState<string | null>(null);
  const [showInvoiceAlert, setShowInvoiceAlert] = useState(false);
  const [showHandoutModal, setShowHandoutModal] = useState(false);

  useEffect(() => {
    let mounted = true;
    listSchoolTokens()
      .then((records) => {
        if (!mounted || !Array.isArray(records) || records.length === 0) return;
        setGeneratedTokens(
          records.map((r, idx) => ({
            id: `srv_${idx}_${r.token}`,
            token: r.token,
            gradeSection: r.cohort_label,
            targetRole: r.target_role,
            status: r.status,
            createdAt: r.created_at,
          }))
        );
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  // Stats derived from live token ledger
  const allocatedSeats = 1500;
  const activeEnrolled = generatedTokens.filter(t => t.status === 'claimed').length;
  const availableBatchCodes = generatedTokens.filter(t => t.status === 'available').length;

  const handleGenerateBatch = () => {
    somaticAudio.playStarBeaconChime();
    const isFaculty = audienceMode === 'teachers';
    const count = isFaculty ? facultyCount : studentCount;
    const label = isFaculty ? facultyWing : `${grade} - ${section}`;
    const prefix = isFaculty
      ? `STAFF-${facultyWing.replace(/\s+/g, '')}`
      : `${grade.replace(' ', '')}-${section.replace(' ', '')}`;
    const newTokens: StudentToken[] = [];
    
    for (let i = 1; i <= count; i++) {
      const paddedNum = String(i).padStart(3, '0');
      const randomHex = getSecureRandomString(4);
      newTokens.push({
        id: `tok_${Date.now()}_${i}`,
        token: `PRERNA-${prefix}-${paddedNum}-${randomHex}`,
        gradeSection: label,
        targetRole: isFaculty ? 'teacher' : 'student',
        status: 'available',
        createdAt: new Date().toISOString()
      });
    }

    setGeneratedTokens(newTokens);
    void provisionSchoolTokens(
      label,
      isFaculty ? 'teacher' : 'student',
      newTokens.map(t => t.token)
    )
      .then(() => {
        onDataChanged?.();
      })
      .catch(() => {
        try {
          localStorage.setItem('prerna_school_tokens', JSON.stringify(newTokens));
        } catch (e) {
          console.warn('Failed to cache tokens', e);
        }
      });
  };

  const handleToggleStatus = (tokenId: string) => {
    somaticAudio.playSoftChime();
    let toggledToken = '';
    setGeneratedTokens(prev => {
      const updated = prev.map(t => {
        if (t.id === tokenId) {
          toggledToken = t.token;
          return { ...t, status: t.status === 'available' ? 'claimed' as const : 'available' as const };
        }
        return t;
      });
      return updated;
    });
    if (toggledToken) {
      void toggleSchoolTokenStatus(toggledToken)
        .then(() => onDataChanged?.())
        .catch(() => {});
    }
  };

  const claimedCount = generatedTokens.filter(t => t.status === 'claimed').length;

  const handleCopyToken = (tok: string) => {
    navigator.clipboard.writeText(tok);
    setCopiedToken(tok);
    somaticAudio.playSoftChime();
    setTimeout(() => setCopiedToken(null), 2000);
  };

  const handleDownloadCsv = () => {
    somaticAudio.playSoftChime();
    const isFaculty = audienceMode === 'teachers';
    const csvRows = [
      ['Pseudonymous ID', isFaculty ? 'Faculty Wing' : 'Class Section', 'Status', 'Activation Guide', 'DPDP Compliance Notice'],
      ...generatedTokens.map(t => [
        t.token,
        t.gradeSection,
        t.status,
        isFaculty
          ? 'Open PRERNA -> Educator / Teacher Sanctuary'
          : 'Enter token on initial PRERNA launch screen',
        'Section 9 DPDP Act 2023 - Zero Individual PII collected or stored'
      ])
    ];

    const csvContent = "data:text/csv;charset=utf-8," + csvRows.map(e => e.map(cell => `"${cell}"`).join(",")).join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute(
      "download",
      isFaculty
        ? `PRERNA_Faculty_Codes_${facultyWing.replace(/\s+/g, '_')}.csv`
        : `PRERNA_Student_Tokens_${grade.replace(' ', '_')}_${section.replace(' ', '_')}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const handleDownloadInvoice = () => {
    somaticAudio.playStarBeaconChime();
    const invoice = generateTaxInvoice(
      {
        planTitle: 'Campus VidyaPeeth Annual License',
        amountInr: 49999,
        tierId: 'campus_annual',
        type: 'school',
        userEmail: 'principal@dps-delhi.edu.in'
      },
      `TXN_SCH_${Date.now()}`
    );

    downloadTaxInvoiceReceipt(invoice);
    setShowInvoiceAlert(true);
    setTimeout(() => setShowInvoiceAlert(false), 4000);
  };

  const handleDownloadCounselorGuide = () => {
    somaticAudio.playStarBeaconChime();
    const guideText = `# PRERNA • VidyaPeeth School Counselor & Educator Pilot Handbook
Institutional Guide for Adolescent Psychometric Discovery, Psychological Safety & Holistic Development

1. EDUCATIONAL VISION & NEP 2020 ALIGNMENT
- Zero Diagnostic Labeling: Non-stigmatizing psychometrics (Big Five IPIP, RIASEC, Somatic Circadian Rhythm).
- Sant Kabir Creed: "Self Realisation is God's Realisation" (आत्म-साक्षात्कार ही ईश्वर-साक्षात्कार है).
- DPDP Act 2023 Statutory Protection: 100% zero student PII collection (no names, phones, or emails).

2. VIDYAPEETH B2B MODEL
- Campus Capacity: 1,500 active student seats per license.
- Differential Privacy (k >= 5): All cohort metrics suppress sub-threshold cohorts to protect individual anonymity.
- GST Compliance: SAC Code 998431 (Educational Support Services).

3. PILOT WORKFLOW
1. Step 1: Admin generates pseudonymous tokens (e.g. PRERNA-Grade9-SecA-001-XXXX).
2. Step 2: Export roster CSV and distribute cards to students during homeroom.
3. Step 3: Students pair on web or tablet with zero signups.
4. Step 4: Counselors monitor macro-level wellbeing trends (sleep, exam stress, focus).

4. CRISIS ESCALATION PROTOCOL (Rule 0.1 Invariant)
- Tele-MANAS (24/7 National Mental Health): 14416
- Childline India: 1098
- KIRAN Helpline: 1800-599-0019
- Vandrevala Foundation: 9999 666 555
`;
    const blob = new Blob([guideText], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'PRERNA-VidyaPeeth-Counselor-Pilot-Handbook.md';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-8 text-left" role="region" aria-label="Institutional Admin Portal">
      {/* License & Stewardship Banner */}
      <div className="bg-white border border-slate-200/90 rounded-3xl p-6 md:p-8 shadow-xs">
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-6 pb-6 border-b border-slate-100">
          <div className="space-y-2">
            <div className="flex items-center gap-2">
              <span className="p-2 bg-indigo-50 border border-indigo-200 rounded-xl text-indigo-700">
                <Building2 size={20} />
              </span>
              <span className="text-xs uppercase font-extrabold tracking-widest text-indigo-900">
                VidyaPeeth Institutional Portal • विद्यापीठ प्रशासन
              </span>
            </div>
            <h2 className="text-2xl font-black text-slate-900 tracking-tight">
              PRERNA VidyaPeeth Secondary Campus
            </h2>
            <p className="text-xs text-slate-500 font-medium">
              Institutional ID: <span className="font-mono font-bold text-slate-700">DPS-VK-2026-DELHI-CAMPUS</span> • Tier: <span className="font-bold text-indigo-700 uppercase">{schoolLicense || 'Pilot Campus'}</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              onClick={handleDownloadCounselorGuide}
              className="px-4 py-2.5 rounded-2xl bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 font-bold text-xs flex items-center gap-2 transition-colors cursor-pointer shadow-xs"
              title="Download VidyaPeeth School Counselor & Educator Pilot Handbook"
            >
              <BookOpen size={14} className="text-indigo-600" />
              <span>Counselor Pilot Kit</span>
            </button>
            <button
              onClick={handleDownloadInvoice}
              className="px-4 py-2.5 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs flex items-center gap-2 transition-colors cursor-pointer shadow-xs"
              title="Download official GST tax invoice"
            >
              <Receipt size={14} className="text-amber-400" />
              <span>Download GST Receipt (SAC 998431)</span>
            </button>
          </div>
        </div>

        {showInvoiceAlert && (
          <div className="mt-4 p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-900 font-medium flex items-center gap-2">
            <CheckCircle2 size={16} className="text-emerald-600" />
            <span>Tax invoice downloaded with 18% GST breakdown (CGST ₹4,500 + SGST ₹4,500) and HSN/SAC SAC 998431.</span>
          </div>
        )}

        {/* License Metrics Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mt-6">
          <div className="p-4 bg-slate-50 border border-slate-200/80 rounded-2xl">
            <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
              <span>Licensed Seat Capacity</span>
              <Users size={16} className="text-indigo-600" />
            </div>
            <div className="text-2xl font-black text-slate-900">{allocatedSeats.toLocaleString('en-IN')}</div>
            <div className="text-[11px] text-slate-500 mt-1">₹49,999/yr Institutional Tier</div>
          </div>

          <div className="p-4 bg-emerald-50/70 border border-emerald-200 rounded-2xl">
            <div className="flex items-center justify-between text-xs text-emerald-700 mb-1">
              <span>Enrolled Anonymous Peers</span>
              <ShieldCheck size={16} className="text-emerald-700" />
            </div>
            <div className="text-2xl font-black text-emerald-900">{activeEnrolled.toLocaleString('en-IN')}</div>
            <div className="text-[11px] text-emerald-700 mt-1">DPDP Act §9 Cryptographic Pseudonyms</div>
          </div>

          <div className="p-4 bg-amber-50/70 border border-amber-200 rounded-2xl">
            <div className="flex items-center justify-between text-xs text-amber-700 mb-1">
              <span>Ready Batch Codes</span>
              <Sparkles size={16} className="text-amber-600" />
            </div>
            <div className="text-2xl font-black text-amber-900">{availableBatchCodes.toLocaleString('en-IN')}</div>
            <div className="text-[11px] text-amber-700 mt-1">Unclaimed student &amp; faculty codes</div>
          </div>
        </div>
      </div>

      {/* Batch Anonymized Token Provisioning */}
      <div className="bg-white border border-slate-200/90 rounded-3xl p-6 md:p-8 shadow-xs space-y-6">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-4 border-b border-slate-100">
          <div>
            <h3 className="text-lg font-black text-slate-900 tracking-tight flex items-center gap-2">
              <Key size={18} className="text-amber-600" />
              <span>Batch Anonymized Token Provisioner</span>
            </h3>
            <p className="text-xs text-slate-500 mt-1">
              {audienceMode === 'students'
                ? 'Generate zero-PII onboarding tokens for entire classrooms. Students pair without disclosing names, emails, or phone numbers.'
                : 'Issue pseudonymous school join codes for teachers to unlock PRERNA for Teachers (4-min classroom line). Principals never view teacher chats.'}
            </p>
          </div>

          <div className="flex items-center gap-1.5 p-1 rounded-xl bg-slate-100 border border-slate-200 text-xs font-bold">
            <button
              type="button"
              onClick={() => setAudienceMode('students')}
              className={`px-3 py-1.5 rounded-lg cursor-pointer transition-colors ${
                audienceMode === 'students' ? 'bg-indigo-600 text-white shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Student Cohorts
            </button>
            <button
              type="button"
              onClick={() => setAudienceMode('teachers')}
              className={`px-3 py-1.5 rounded-lg cursor-pointer transition-colors ${
                audienceMode === 'teachers' ? 'bg-teal-700 text-white shadow-2xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Faculty / Teachers
            </button>
          </div>
        </div>

        {/* Generator Controls */}
        {audienceMode === 'students' ? (
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-4 p-5 bg-slate-50 rounded-2xl border border-slate-200/70">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Grade</label>
              <select
                value={grade}
                onChange={(e) => setGrade(e.target.value)}
                className="w-full text-xs font-bold px-3 py-2 bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="Grade 8">Grade 8</option>
                <option value="Grade 9">Grade 9</option>
                <option value="Grade 10">Grade 10</option>
                <option value="Grade 11">Grade 11</option>
                <option value="Grade 12">Grade 12</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Section</label>
              <select
                value={section}
                onChange={(e) => setSection(e.target.value)}
                className="w-full text-xs font-bold px-3 py-2 bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500"
              >
                <option value="Section A">Section A</option>
                <option value="Section B">Section B</option>
                <option value="Section C">Section C</option>
                <option value="Section D">Section D</option>
                <option value="Science">Science Cohort</option>
                <option value="Commerce">Commerce Cohort</option>
                <option value="Humanities">Humanities Cohort</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">Number of Students</label>
              <input
                type="number"
                min={5}
                max={100}
                value={studentCount}
                onChange={(e) => setStudentCount(Math.max(5, Math.min(100, parseInt(e.target.value) || 5)))}
                className="w-full text-xs font-bold px-3 py-2 bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <div className="flex items-end">
              <button
                onClick={handleGenerateBatch}
                className="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs transition-colors flex items-center justify-center gap-2 cursor-pointer shadow-xs"
              >
                <Sparkles size={14} />
                <span>Generate Tokens</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 p-5 bg-teal-50/50 rounded-2xl border border-teal-200/80">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Faculty Wing / Team</label>
                <select
                  value={facultyWing}
                  onChange={(e) => setFacultyWing(e.target.value)}
                  className="w-full text-xs font-bold px-3 py-2 bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-600"
                >
                  <option value="All Faculty">All Faculty</option>
                  <option value="Primary Wing">Primary Wing (1–5)</option>
                  <option value="Middle Wing">Middle Wing (6–8)</option>
                  <option value="Secondary Wing">Secondary Wing (9–12)</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">Number of Teacher Codes</label>
                <input
                  type="number"
                  min={5}
                  max={100}
                  value={facultyCount}
                  onChange={(e) => setFacultyCount(Math.max(5, Math.min(100, parseInt(e.target.value) || 5)))}
                  className="w-full text-xs font-bold px-3 py-2 bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-teal-600"
                />
              </div>

              <div className="flex items-end">
                <button
                  onClick={handleGenerateBatch}
                  className="w-full py-2.5 px-4 rounded-xl bg-teal-700 hover:bg-teal-800 text-white font-bold text-xs transition-colors flex items-center justify-center gap-2 cursor-pointer shadow-xs"
                >
                  <Sparkles size={14} />
                  <span>Generate Faculty Codes</span>
                </button>
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-950 flex items-center gap-2">
              <ShieldCheck size={16} className="text-emerald-700 flex-shrink-0" />
              <span>
                <strong>Teacher Confidentiality Clause:</strong> Distributing faculty codes does not grant Principal or Admin access to any teacher conversation, usage check, or incident log. Aggregates stay hidden below <strong>10 active teachers &amp; 5 incidents</strong>.
              </span>
            </div>
          </div>
        )}

        {/* Generated Tokens Table */}
        {generatedTokens.length > 0 && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div>
                <span className="text-xs font-bold text-slate-800">
                  {audienceMode === 'teachers' ? facultyWing : `${grade} - ${section}`} ({generatedTokens.length} Tokens Provisioned)
                </span>
                <div className="text-[11px] text-slate-500 flex items-center gap-2 mt-0.5">
                  <span className="font-semibold text-emerald-700">
                    {claimedCount} of {generatedTokens.length} Claimed ({Math.round((claimedCount / generatedTokens.length) * 100)}%)
                  </span>
                  <span>• Click status pill to track physical handout return</span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => setShowHandoutModal(true)}
                  className="px-3.5 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-300 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Printer size={14} />
                  <span>Print Handout Sheet</span>
                </button>
                <button
                  onClick={handleDownloadCsv}
                  className="px-3.5 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                >
                  <FileSpreadsheet size={14} />
                  <span>Export CSV</span>
                </button>
              </div>
            </div>

            <div className="max-h-64 overflow-y-auto border border-slate-200 rounded-2xl">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-slate-50 sticky top-0 border-b border-slate-200">
                  <tr>
                    <th className="py-2.5 px-4 font-bold text-slate-600">#</th>
                    <th className="py-2.5 px-4 font-bold text-slate-600">Pseudonymous Activation Token</th>
                    <th className="py-2.5 px-4 font-bold text-slate-600">{audienceMode === 'teachers' ? 'Faculty Wing' : 'Class Section'}</th>
                    <th className="py-2.5 px-4 font-bold text-slate-600">Status</th>
                    <th className="py-2.5 px-4 font-bold text-slate-600">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {generatedTokens.map((tok, idx) => (
                    <tr key={tok.id} className="hover:bg-slate-50/50">
                      <td className="py-2 px-4 text-slate-400 font-mono text-[11px]">{idx + 1}</td>
                      <td className="py-2 px-4 font-mono font-bold text-indigo-700">{tok.token}</td>
                      <td className="py-2 px-4 text-slate-600 font-medium">{tok.gradeSection}</td>
                      <td className="py-2 px-4">
                        <button
                          onClick={() => handleToggleStatus(tok.id)}
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase transition-colors cursor-pointer border ${
                            tok.status === 'claimed'
                              ? 'bg-emerald-100 text-emerald-800 border-emerald-300'
                              : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
                          }`}
                          title="Click to toggle claimed status"
                        >
                          {tok.status}
                        </button>
                      </td>
                      <td className="py-2 px-4">
                        <button
                          onClick={() => handleCopyToken(tok.token)}
                          className="px-2.5 py-1 rounded-lg text-[11px] font-bold text-slate-600 hover:text-indigo-600 hover:bg-indigo-50 transition-colors flex items-center gap-1 cursor-pointer"
                        >
                          {copiedToken === tok.token ? (
                            <>
                              <CheckCircle2 size={12} className="text-emerald-600" />
                              <span className="text-emerald-700">Copied</span>
                            </>
                          ) : (
                            <>
                              <Copy size={12} />
                              <span>Copy</span>
                            </>
                          )}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>

      {/* Classroom Handout Sheet Modal */}
      <ClassroomHandoutModal
        isOpen={showHandoutModal}
        onClose={() => setShowHandoutModal(false)}
        tokens={generatedTokens}
        grade={audienceMode === 'teachers' ? 'Faculty' : grade}
        section={audienceMode === 'teachers' ? facultyWing : section}
      />

      {/* Differential Privacy $k \ge 5$ Guarantee Explainer */}
      <div className="p-6 bg-gradient-to-br from-slate-900 to-indigo-950 text-white rounded-3xl shadow-md space-y-4">
        <div className="flex items-center gap-2">
          <ShieldCheck size={20} className="text-emerald-400" />
          <h3 className="text-sm font-black tracking-tight text-white uppercase">
            Statutory Differential Privacy Guarantee ($k \ge 5$)
          </h3>
        </div>
        <p className="text-xs text-slate-300 leading-relaxed">
          Under the <strong>Digital Personal Data Protection (DPDP) Act 2023 §9</strong>, schools and educational institutions are legally prohibited from monitoring minor students’ individual behavioral or mental-health data. PRERNA enforces a mathematical invariant: 
          if any cohort or classroom section has fewer than 5 active responses, <strong>all aggregate metrics are strictly suppressed</strong> to prevent deductive re-identification of vulnerable adolescents.
        </p>
        <div className="flex flex-wrap gap-3 pt-2 text-[11px]">
          <span className="px-3 py-1 rounded-full bg-white/10 text-slate-200 border border-white/15">
            Tele-MANAS Toll-Free: <strong className="text-amber-400 font-mono">14416</strong>
          </span>
          <span className="px-3 py-1 rounded-full bg-white/10 text-slate-200 border border-white/15">
            National Childline: <strong className="text-amber-400 font-mono">1098</strong>
          </span>
          <span className="px-3 py-1 rounded-full bg-white/10 text-slate-200 border border-white/15">
            Zero Surveillance Architecture
          </span>
        </div>
      </div>
    </div>
  );
};
