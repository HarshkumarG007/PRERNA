import React, { useEffect, useState } from 'react';
import { X, ShieldCheck, KeyRound, CheckCircle2, AlertCircle, Building2 } from 'lucide-react';
import {
  SchoolTokenRedemptionResult,
  redeemSchoolJoinCode,
} from '../../services/schoolService';
import { somaticAudio } from '../../utils/audioSynthesis';

interface SchoolTokenRedeemModalProps {
  isOpen: boolean;
  onClose: () => void;
  roleLabel?: 'student' | 'teacher';
  onRedeemed?: (result: SchoolTokenRedemptionResult) => void;
}

export const SchoolTokenRedeemModal: React.FC<SchoolTokenRedeemModalProps> = ({
  isOpen,
  onClose,
  roleLabel = 'student',
  onRedeemed,
}) => {
  const [code, setCode] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<SchoolTokenRedemptionResult | null>(null);
  const [savedAffiliation, setSavedAffiliation] = useState<{
    tenant_id: string;
    cohort_label: string;
    target_role: string;
  } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setResult(null);
    setError(null);
    try {
      const pending = localStorage.getItem('prerna_pending_school_code');
      setCode(pending || '');
      const affRaw = localStorage.getItem('prerna_campus_affiliation');
      if (affRaw) {
        const parsed = JSON.parse(affRaw);
        if (parsed?.tenant_id) setSavedAffiliation(parsed);
      }
    } catch {
      /* ignore */
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = code.trim();
    if (!trimmed || isSubmitting) return;
    setError(null);
    setIsSubmitting(true);
    try {
      const redeemed = await redeemSchoolJoinCode(trimmed);
      somaticAudio.playStarBeaconChime();
      try {
        localStorage.removeItem('prerna_pending_school_code');
        localStorage.setItem('prerna_campus_affiliation', JSON.stringify(redeemed));
      } catch {
        /* ignore */
      }
      setSavedAffiliation({
        tenant_id: redeemed.tenant_id,
        cohort_label: redeemed.cohort_label,
        target_role: redeemed.target_role,
      });
      setResult(redeemed);
      onRedeemed?.(redeemed);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Redeem School Campus Token"
        className="bg-white border border-slate-200 rounded-3xl max-w-md w-full p-6 shadow-xl space-y-5 relative text-left"
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close campus token modal"
          className="absolute top-4 right-4 p-2 rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
        >
          <X size={18} />
        </button>

        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-indigo-50 border border-indigo-200 flex items-center justify-center text-indigo-700">
            <KeyRound size={20} />
          </div>
          <div>
            <h3 className="text-lg font-black text-slate-900">Link School Campus Token</h3>
            <p className="text-xs text-slate-500">
              {roleLabel === 'teacher'
                ? 'Activate your school TeacherWell Peer Queue & Campus Tactic Library'
                : 'Join your anonymous classroom cohort (DPDP Section 9 Protected)'}
            </p>
          </div>
        </div>

        {savedAffiliation && !result && (
          <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-center gap-2.5">
            <Building2 size={16} className="text-emerald-700 flex-shrink-0" />
            <div>
              <div className="font-bold">
                Linked Cohort: {savedAffiliation.cohort_label}
              </div>
              <div className="text-[11px] text-emerald-700">
                Tenant: {savedAffiliation.tenant_id} • Role: {savedAffiliation.target_role}
              </div>
            </div>
          </div>
        )}

        {result ? (
          <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 space-y-2 text-xs">
            <div className="flex items-center gap-2 font-black text-emerald-900 text-sm">
              <CheckCircle2 size={18} className="text-emerald-700" />
              <span>Campus Token Activated!</span>
            </div>
            <p className="text-emerald-800">
              Linked to <strong>{result.cohort_label}</strong> ({result.tenant_id}). Your name, diary entries, and psychometric scores remain 100% invisible to teachers and principals.
            </p>
            <button
              type="button"
              onClick={onClose}
              className="mt-2 w-full py-2.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white font-bold text-xs cursor-pointer"
            >
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="campus-token-input" className="block text-xs font-bold text-slate-700 mb-1.5">
                Enter Campus Provisioning Code
              </label>
              <input
                id="campus-token-input"
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                placeholder={
                  roleLabel === 'teacher'
                    ? 'e.g. PRERNA-STAFF-AllFaculty-4821'
                    : 'e.g. PRERNA-Grade9-SectionA-7821'
                }
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 font-mono text-xs focus:outline-none focus:ring-2 focus:ring-indigo-600"
              />
            </div>

            {error && (
              <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-start gap-2">
                <AlertCircle size={15} className="flex-shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600 flex items-start gap-2">
              <ShieldCheck size={15} className="text-emerald-700 flex-shrink-0 mt-0.5" />
              <span>
                Zero PII Architecture: claiming this token never attaches your username or identity to your school&apos;s token list.
              </span>
            </div>

            <button
              type="submit"
              disabled={!code.trim() || isSubmitting}
              className="w-full py-2.5 rounded-xl bg-indigo-700 hover:bg-indigo-800 disabled:bg-slate-300 text-white font-bold text-xs cursor-pointer"
            >
              {isSubmitting ? 'Verifying Campus Token...' : 'Link Zero-PII Campus Access'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
