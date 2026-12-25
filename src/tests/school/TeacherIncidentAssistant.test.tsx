import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { TeacherIncidentAssistant } from '../../components/school/TeacherIncidentAssistant';

vi.mock('../../utils/audioSynthesis', () => ({
  somaticAudio: {
    playStarBeaconChime: vi.fn(),
    playSoftChime: vi.fn(),
    playSingingBowl: vi.fn(),
  },
}));

vi.mock('../../utils/speechSynthesis', () => ({
  sovereignVoice: {
    speak: vi.fn(),
  },
}));

describe('TeacherIncidentAssistant UI & Privacy Flow', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.clearAllMocks();
  });

  it('requires explicit bilingual consent before accessing classroom incident intake and shows principal firewall', () => {
    render(<TeacherIncidentAssistant />);

    expect(screen.getByText(/What Your Principal Can and Cannot See/i)).toBeInTheDocument();
    expect(screen.getByText(/Principal Confidentiality Lock/i)).toBeInTheDocument();

    // Hindi toggle works cleanly
    fireEvent.click(screen.getByRole('button', { name: 'हिन्दी' }));
    expect(screen.getByText(/प्रधानाचार्य क्या देख सकते हैं और क्या नहीं/i)).toBeInTheDocument();

    // Switch back to English and submit button remains disabled until checked
    fireEvent.click(screen.getByRole('button', { name: 'English' }));
    const unlockBtn = screen.getByRole('button', { name: /Reply YES/i });
    expect(unlockBtn).toBeDisabled();

    fireEvent.click(screen.getByRole('checkbox'));
    expect(unlockBtn).not.toBeDisabled();
    fireEvent.click(unlockBtn);

    expect(screen.getByLabelText(/What just happened in class/i)).toBeInTheDocument();
  });

  it('delivers concise 4-minute action & curated script for routine classroom scenario', async () => {
    render(<TeacherIncidentAssistant />);

    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: /Reply YES/i }));

    fireEvent.click(screen.getByRole('button', { name: /Chair thrown \/ fight/i }));
    fireEvent.click(screen.getByRole('button', { name: /Get 4-Min Step/i }));

    await waitFor(() => {
      expect(screen.getByRole('region', { name: /Teacher Triage Response/i })).toBeInTheDocument();
      expect(screen.getByText(/Spatial Reset After Sudden Aggression/i)).toBeInTheDocument();
      expect(screen.getByText(/Exact Words to Try:/i)).toBeInTheDocument();
    });
  });

  it('routes acute crisis input deterministically to P0 112 & Tele-MANAS 14416 and handles DELETE ME erasure', async () => {
    render(<TeacherIncidentAssistant />);

    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: /Reply YES/i }));

    const input = screen.getByLabelText(/What just happened in class/i);
    fireEvent.change(input, { target: { value: 'I want to end my life right now' } });
    fireEvent.click(screen.getByRole('button', { name: /Get 4-Min Step/i }));

    await waitFor(() => {
      expect(screen.getByText(/P0 CRISIS SAFETY ROUTE/i)).toBeInTheDocument();
      expect(screen.getByRole('link', { name: /Tele-MANAS.*14416/i })).toBeInTheDocument();
      expect(screen.getByRole('link', { name: /National Emergency Helpline.*112/i })).toBeInTheDocument();
    });

    // Execute DELETE ME erasure
    fireEvent.click(screen.getByRole('button', { name: /DELETE ME/i }));

    await waitFor(() => {
      expect(screen.getByText(/DELETE ME confirmed/i)).toBeInTheDocument();
      expect(screen.getByText(/What Your Principal Can and Cannot See/i)).toBeInTheDocument();
    });
  });
});
