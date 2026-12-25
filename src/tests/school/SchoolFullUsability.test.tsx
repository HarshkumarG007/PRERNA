import { describe, it, expect, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { SchoolDashboard } from '../../components/school/SchoolDashboard';
import { SchoolResponderConsole } from '../../components/school/SchoolResponderConsole';
import { SchoolTokenRedeemModal } from '../../components/school/SchoolTokenRedeemModal';
import { TeacherIncidentAssistant } from '../../components/school/TeacherIncidentAssistant';
import { saveTeacherConsent } from '../../engine/teacher/teacherWellEngine';
import {
  claimTeacherEscalation,
  closeTeacherEscalation,
  getGatedTeacherDigest,
  getSchoolStudents,
  provisionSchoolTokens,
  submitTeacherEscalation,
  toggleSchoolTokenStatus,
} from '../../services/schoolService';

describe('PRERNA for Schools Full Usability End-to-End', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('redeems student campus tokens without storing PII and updates enrolled cohort count', async () => {
    await provisionSchoolTokens('Grade 9 - Section A', 'student', ['PRERNA-G9A-001-TEST']);
    localStorage.setItem('prerna_pending_school_code', 'PRERNA-G9A-001-TEST');

    render(<SchoolTokenRedeemModal isOpen={true} onClose={() => {}} roleLabel="student" />);

    const input = screen.getByLabelText(/Enter Campus Provisioning Code/i) as HTMLInputElement;
    expect(input.value).toBe('PRERNA-G9A-001-TEST');

    fireEvent.click(screen.getByRole('button', { name: /Link Zero-PII Campus Access/i }));

    await waitFor(() => {
      expect(screen.getByText(/Campus Token Activated!/i)).toBeInTheDocument();
    });

    // Zero-PII ledger invariant
    const ledger = JSON.parse(localStorage.getItem('prerna_school_tokens') || '[]');
    expect(ledger[0].status).toBe('claimed');
    expect(ledger[0].user_id).toBeUndefined();
    expect(ledger[0].claimed_by_user_id).toBeUndefined();

    // Cohort student list grew dynamically from baseline 8 -> 9
    const students = await getSchoolStudents();
    expect(students.length).toBe(9);
  });

  it('blocks double-claiming and blocks teen accounts from claiming faculty codes', async () => {
    await provisionSchoolTokens('Grade 9 - Section A', 'student', ['PRERNA-G9A-002-USED']);
    await provisionSchoolTokens('All Faculty', 'teacher', ['PRERNA-STAFF-001-FAC']);

    // Simulate active teen user
    localStorage.setItem('prerna_last_user', 'user_teen_test');
    localStorage.setItem(
      'prerna_mock_db',
      JSON.stringify({
        users: [{ id: 'user_teen_test', username: 'teen_demo', role: 'teen' }],
        profiles: [],
        sessions: [],
        auditLogs: [],
      })
    );

    const { rerender } = render(
      <SchoolTokenRedeemModal isOpen={true} onClose={() => {}} roleLabel="student" />
    );

    const input = screen.getByLabelText(/Enter Campus Provisioning Code/i);
    fireEvent.change(input, { target: { value: 'PRERNA-STAFF-001-FAC' } });
    fireEvent.click(screen.getByRole('button', { name: /Link Zero-PII Campus Access/i }));

    await waitFor(() => {
      expect(screen.getByText(/Faculty campus tokens cannot be redeemed by a teen/i)).toBeInTheDocument();
    });

    // Claim valid student code cleanly, then try claiming again -> rejected
    fireEvent.change(input, { target: { value: 'PRERNA-G9A-002-USED' } });
    fireEvent.click(screen.getByRole('button', { name: /Link Zero-PII Campus Access/i }));

    await waitFor(() => {
      expect(screen.getByText(/Campus Token Activated!/i)).toBeInTheDocument();
    });

    localStorage.removeItem('prerna_pending_school_code');
    rerender(<SchoolTokenRedeemModal isOpen={false} onClose={() => {}} />);
    rerender(<SchoolTokenRedeemModal isOpen={true} onClose={() => {}} />);

    const input2 = screen.getByLabelText(/Enter Campus Provisioning Code/i);
    fireEvent.change(input2, { target: { value: 'PRERNA-G9A-002-USED' } });
    fireEvent.click(screen.getByRole('button', { name: /Link Zero-PII Campus Access/i }));

    await waitFor(() => {
      expect(screen.getByText(/already been claimed/i)).toBeInTheDocument();
    });
  });

  it('audits responder thread opens, enforces FR-12 threshold lock & small-cell suppression, and closes cleanly', async () => {
    const esc = await submitTeacherEscalation({
      grade_band: 'middle',
      category: 'Class Disruption',
      priority: 'P1',
      route_type: 'HUMAN',
      redacted_summary: '[STUDENT_NAME] disrupted post-lunch science lab.',
    });

    render(<SchoolResponderConsole />);

    // Below 10 teachers / 5 incidents -> Privacy Lock Engaged
    await waitFor(() => {
      expect(screen.getByText(/Privacy Lock Engaged/i)).toBeInTheDocument();
    });

    // Open thread -> immutable audit record + access counter incremented
    fireEvent.click(screen.getByRole('button', { name: /Open Thread \(Audited\)/i }));

    await waitFor(() => {
      expect(screen.getByText(/Immutable audit log recorded/i)).toBeInTheDocument();
      expect(screen.getByText(/disrupted post-lunch science lab/i)).toBeInTheDocument();
    });

    const auditLogs = JSON.parse(localStorage.getItem('prerna_teacher_escalation_audit') || '[]');
    expect(auditLogs.length).toBe(1);
    expect(auditLogs[0].action).toBe('RESPONDER_THREAD_OPENED');

    await claimTeacherEscalation(esc.id);
    await closeTeacherEscalation(esc.id, 'Co-regulated & Returned to Learning');

    // Provision & claim 10 faculty tokens + log 4 more middle-band incidents (total 5)
    const facTokens = Array.from({ length: 10 }, (_, idx) => `PRERNA-STAFF-DIGEST-${idx}`);
    await provisionSchoolTokens('All Faculty', 'teacher', facTokens);
    for (const tok of facTokens) {
      await toggleSchoolTokenStatus(tok);
    }
    for (let i = 0; i < 4; i++) {
      await submitTeacherEscalation({
        grade_band: 'middle',
        category: i < 4 ? 'Peer Conflict' : 'Other',
        priority: 'P2',
        route_type: 'HUMAN',
        redacted_summary: `Anonymized debrief ${i}`,
      });
    }

    const digest = await getGatedTeacherDigest();
    expect(digest.unlocked).toBe(true);
    expect(digest.active_teachers).toBe(10);
    expect(digest.total_incidents).toBe(5);
    expect(digest.grade_band_counts).toEqual([{ label: 'middle', count: 5 }]);
    // Category counts: 1 Class Disruption + 4 Peer Conflict -> both < 5 -> suppressed!
    expect(digest.category_counts).toEqual([]);
  });

  it('publishes a custom campus tactic into teachers Tactic Library (FR-10)', async () => {
    render(<SchoolResponderConsole />);

    fireEvent.change(screen.getByPlaceholderText(/Tactic title/i), {
      target: { value: 'Assembly Hall Quiet Count' },
    });
    fireEvent.change(screen.getByPlaceholderText(/Immediate 60-second step/i), {
      target: { value: 'Hold up three fingers silently and lower eye contact until row leaders mirror.' },
    });
    fireEvent.click(screen.getByRole('button', { name: /Publish to Teacher Library/i }));

    await waitFor(() => {
      expect(screen.getByText(/Published "Assembly Hall Quiet Count"/i)).toBeInTheDocument();
    });

    cleanup();

    // Accept TeacherWell consent and inspect Tactic Library
    saveTeacherConsent('en', true);

    render(<TeacherIncidentAssistant />);
    const libraryBtn = await screen.findByRole('button', { name: /Tactic Library/i });
    fireEvent.click(libraryBtn);

    await waitFor(() => {
      expect(screen.getByText(/Assembly Hall Quiet Count/i)).toBeInTheDocument();
      expect(screen.getByText(/Campus Custom/i)).toBeInTheDocument();
    });
  });

  it('hydrates live SchoolDashboard KPIs and exposes Peer Responder Queue tab', async () => {
    await provisionSchoolTokens('Grade 10 - Section A', 'student', ['PRERNA-G10A-LIVE-1']);

    render(<SchoolDashboard />);

    await waitFor(() => {
      expect(screen.getByText(/Zero-PII Batch Provisioning/i)).toBeInTheDocument();
      const tokensCard = screen.getByText('Campus Tokens Issued').closest('.rounded-3xl');
      expect(tokensCard).toHaveTextContent('1');
    });

    fireEvent.click(screen.getByRole('button', { name: /Peer Responder Queue & Digest/i }));

    await waitFor(() => {
      expect(
        screen.getByText(/Confidential Educator Peer Support Queue & Privacy-Gated Pulse/i)
      ).toBeInTheDocument();
    });
  });
});
