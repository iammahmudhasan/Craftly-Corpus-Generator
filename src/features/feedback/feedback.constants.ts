import type { ReportKind, ReportPriority } from './feedback.types';

export const MAX_SHOTS = 4;

export const AREAS = ['Home', 'Work', 'Department', 'Chat', 'People', 'Training', 'Upload', 'Review', 'API & CLI', 'Notifications', 'Sign in', 'Profile', 'Whole workspace'] as const;

export interface Question {
  key: string;
  label: string;
  placeholder: string;
  required: boolean;
  rows: number;
}

/** The keys are named in supabase/functions/corpus-upload/feedback_routes.ts (REPORT_ANSWERS). */
export const FORMS: Record<ReportKind, { titleLabel: string; titleExample: string; questions: Question[]; priorityLabel: string; priorities: { id: ReportPriority; label: string }[]; send: string }> = {
  bug_report: {
    titleLabel: 'The problem in one line',
    titleExample: 'Leave request stays on "Sending"',
    questions: [
      { key: 'happened', label: 'What happens?', placeholder: 'What you see on the screen, and the exact words of any error', required: true, rows: 3 },
      { key: 'steps', label: 'How do we get to see it too?', placeholder: '1. Open Work, then Leave\n2. Choose two days\n3. Press the button', required: true, rows: 4 },
      { key: 'expected', label: 'What should happen instead?', placeholder: 'The request is sent and shows as waiting', required: false, rows: 2 },
    ],
    priorityLabel: 'How much does it disturb you?',
    priorities: [
      { id: 'high', label: 'I cannot work' },
      { id: 'medium', label: 'It slows me down' },
      { id: 'low', label: 'A small thing' },
    ],
    send: 'Send bug report',
  },
  feature_request: {
    titleLabel: 'Your idea in one line',
    titleExample: 'Dark theme for the workspace',
    questions: [
      { key: 'wanted', label: 'What should it do?', placeholder: 'What you press, what you see, and what happens then', required: true, rows: 4 },
      { key: 'why', label: 'Which problem does it solve?', placeholder: 'What is hard or slow today, and for whom', required: true, rows: 3 },
      { key: 'example', label: 'Do you know an example?', placeholder: 'An app that does this well, or a link', required: false, rows: 2 },
    ],
    priorityLabel: 'How often would you use it?',
    priorities: [
      { id: 'high', label: 'Every day' },
      { id: 'medium', label: 'Every week' },
      { id: 'low', label: 'Now and then' },
    ],
    send: 'Send idea',
  },
};
