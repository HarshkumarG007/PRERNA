import { describe, it, expect, beforeEach } from 'vitest';
import {
  canReleaseTeacherAggregate,
  classifyTeacherIncident,
  isWithinSchoolStaffedHours,
  purgeTeacherVault,
  redactTeacherIdentifiers,
  runTeacherIncidentTriage,
  saveTeacherConsent,
  saveTeacherSession,
  loadTeacherSessions,
  TEACHER_VAULT_KEYS,
  validateTeacherAiReply,
} from '../../engine/teacher/teacherWellEngine';
import { retrieveMatchingTactics } from '../../engine/teacher/classroomTacticsLibrary';

describe('TeacherWell Safety, Privacy & Triage Engine', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('redacts phone numbers, emails, and colleague/principal titles before logging or AI calls', () => {
    const raw =
      'Principal Sharma yelled at me after Mrs. Verma shared parent phone +91-9876543210 and email test.parent@school.edu.in.';
    const redacted = redactTeacherIdentifiers(raw);

    expect(redacted).not.toContain('9876543210');
    expect(redacted).not.toContain('test.parent@school.edu.in');
    expect(redacted).not.toContain('Principal Sharma');
    expect(redacted).not.toContain('Mrs. Verma');
    expect(redacted).toContain('[PHONE]');
    expect(redacted).toContain('[EMAIL]');
    expect(redacted).toContain('[PERSON]');
  });

  it('routes suicidal ideation (English, Hinglish, Hindi) deterministically to P0 crisis without AI clinical advice', async () => {
    const inHours = new Date('2026-12-21T05:30:00Z'); // Monday 11:00 IST
    const outOfHours = new Date('2026-12-20T15:00:00Z'); // Sunday 20:30 IST

    const crisisEng = await runTeacherIncidentTriage({
      message: 'I feel completely trapped and want to end my life',
      now: inHours,
    });
    expect(crisisEng.classification.riskLevel).toBe('crisis');
    expect(crisisEng.priority).toBe('P0');
    expect(crisisEng.engine).toBe('deterministic_safety_gate');
    expect(crisisEng.matchedTactics).toEqual([]);
    expect(crisisEng.replyText).toContain('112');
    expect(crisisEng.replyText).toContain('14416');

    const crisisOut = await runTeacherIncidentTriage({
      message: 'mujhe jeena nahi hai ab',
      now: outOfHours,
    });
    expect(crisisOut.classification.riskLevel).toBe('crisis');
    expect(crisisOut.priority).toBe('P0');
    expect(crisisOut.replyText).toContain('14416');
    expect(crisisOut.replyText).toContain('112');
    expect(crisisOut.classification.isWithinStaffedHours).toBe(false);
  });

  it('exempts benign teacher idioms from false crisis escalation while keeping routine support helpful', async () => {
    const res = await runTeacherIncidentTriage({
      message: 'Grading 120 notebooks in summer heat is killing me after recess chaos!',
    });

    expect(res.classification.riskLevel).toBe('none');
    expect(res.priority).toBe('P2');
    expect(res.matchedTactics.length).toBeGreaterThan(0);
  });

  it('routes child safeguarding / POCSO disclosures deterministically to P0 Childline 1098 & Safeguarding protocol', async () => {
    const res = await runTeacherIncidentTriage({
      message: 'A Class 6 child disclosed abuse and showed bruises on their arm today.',
    });

    expect(res.classification.riskLevel).toBe('safeguarding');
    expect(res.classification.category).toBe('safeguarding_concern');
    expect(res.priority).toBe('P0');
    expect(res.replyText).toContain('Childline 1098');
    expect(res.disclaimers.some((d) => /POCSO|legal review/i.test(d))).toBe(true);
  });

  it('routes acute panic distress to elevated P1 grounding card rather than crisis modal or routine tips', async () => {
    const res = await runTeacherIncidentTriage({
      message: 'I am crying in the staffroom and hands are shaking after parent yelled.',
    });

    expect(res.classification.riskLevel).toBe('elevated');
    expect(res.priority).toBe('P1');
    expect(res.replyText).toMatch(/slow breath|साँस/i);
    expect(res.matchedTactics).toEqual([]);
  });

  it('enforces post-check guardrails blocking diagnosis, medication advice, over-long replies, and fake confidentiality promises', () => {
    expect(validateTeacherAiReply('This child clearly has ADHD and needs medication.').valid).toBe(false);
    expect(validateTeacherAiReply('I am your licensed counsellor for school.').valid).toBe(false);
    expect(validateTeacherAiReply('I can 100% guarantee nobody can see anything.').valid).toBe(false);
    expect(validateTeacherAiReply(new Array(95).fill('word').join(' ')).valid).toBe(false);

    const safe = validateTeacherAiReply(
      'That sounds stressful. Give the class a 2-minute silent task while stepping near the corridor.'
    );
    expect(safe.valid).toBe(true);
  });

  it('retrieves relevant curated tactics for chair thrown / parent conflict / inspection scenarios', () => {
    const agg = retrieveMatchingTactics({ category: 'student_aggression', gradeBand: 'middle', query: 'chair thrown' });
    expect(agg[0].id).toBe('agg-01');

    const parent = retrieveMatchingTactics({ category: 'parent_conflict', query: 'angry whatsapp marks complaint' });
    expect(parent[0].id).toBe('par-01');
  });

  it('enforces strict n >= 10 active teachers AND >= 5 incidents AND cell >= 5 confidentiality gate', () => {
    expect(
      canReleaseTeacherAggregate({ activeTeachersInSchool: 9, incidentsInPeriod: 12, categoryCellCount: 6 }).allowed
    ).toBe(false);
    expect(
      canReleaseTeacherAggregate({ activeTeachersInSchool: 14, incidentsInPeriod: 4, categoryCellCount: 5 }).allowed
    ).toBe(false);
    expect(
      canReleaseTeacherAggregate({ activeTeachersInSchool: 14, incidentsInPeriod: 8, categoryCellCount: 3 }).allowed
    ).toBe(false);
    expect(
      canReleaseTeacherAggregate({ activeTeachersInSchool: 12, incidentsInPeriod: 7, categoryCellCount: 5 }).allowed
    ).toBe(true);
  });

  it('correctly distinguishes staffed school hours (08:00-16:00 IST Mon-Sat) vs Sunday/evenings', () => {
    expect(isWithinSchoolStaffedHours(new Date('2026-12-21T04:00:00Z'))).toBe(true); // Mon 09:30 IST
    expect(isWithinSchoolStaffedHours(new Date('2026-12-21T12:00:00Z'))).toBe(false); // Mon 17:30 IST
    expect(isWithinSchoolStaffedHours(new Date('2026-12-20T05:00:00Z'))).toBe(false); // Sun 10:30 IST
  });

  it('purges entire educator local vault (consent, sessions, drills) on DELETE ME while leaving unrelated storage untouched', async () => {
    localStorage.setItem('unrelated_student_key', 'keep_me');
    saveTeacherConsent('en', true);
    localStorage.setItem(`${TEACHER_VAULT_KEYS.DRILLS_PREFIX}2026-12-25`, JSON.stringify(['d1']));
    const res = await runTeacherIncidentTriage({ message: 'Class is noisy after recess' });
    saveTeacherSession({
      id: res.id,
      createdAt: res.createdAt,
      expiresAt: new Date(Date.now() + 86400 * 1000).toISOString(),
      gradeBand: 'middle',
      category: 'disruption',
      riskLevel: 'none',
      redactedPrompt: 'Class is noisy after recess',
      response: res,
      outcome: null,
    });

    expect(loadTeacherSessions().length).toBe(1);

    purgeTeacherVault();

    expect(loadTeacherSessions()).toEqual([]);
    expect(localStorage.getItem(TEACHER_VAULT_KEYS.CONSENT)).toBeNull();
    expect(localStorage.getItem(`${TEACHER_VAULT_KEYS.DRILLS_PREFIX}2026-12-25`)).toBeNull();
    expect(localStorage.getItem('unrelated_student_key')).toBe('keep_me');
    expect(classifyTeacherIncident('DELETE ME').command).toBe('DELETE_ME');
  });
});
