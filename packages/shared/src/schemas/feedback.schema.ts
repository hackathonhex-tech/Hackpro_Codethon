import { z } from 'zod';

export interface FeedbackQuestionDef {
  id:
    | 'q1'
    | 'q2'
    | 'q3'
    | 'q4'
    | 'q5'
    | 'q6'
    | 'q7'
    | 'q8'
    | 'q9'
    | 'q10'
    | 'q11'
    | 'q12'
    | 'q13'
    | 'q14'
    | 'q15'
    | 'q16'
    | 'q17'
    | 'q18'
    | 'q19'
    | 'q20';
  number: number;
  text: string;
  type: 'single' | 'multi' | 'text';
  options?: string[];
  required: boolean;
  allowOther?: boolean;
}

export interface FeedbackSectionDef {
  id: string;
  title: string;
  questions: FeedbackQuestionDef[];
}

export const CONTEST_FEEDBACK_THANK_YOU_MESSAGE = [
  'Thank you for participating in the assessment through our platform!',
  'We are continuously working to improve your assessment experience. Your feedback will help us understand what worked well and identify areas where we can make improvements.',
  'This survey will take approximately 3–5 minutes. We appreciate your honest feedback.',
] as const;

export const CONTEST_FEEDBACK_SECTIONS: FeedbackSectionDef[] = [
  {
    id: 'overall_experience',
    title: 'Section 1: Overall experience',
    questions: [
      {
        id: 'q1',
        number: 1,
        text: 'How would you rate your overall experience using our assessment platform?',
        type: 'single',
        options: ['Excellent', 'Very Good', 'Good', 'Average', 'Poor'],
        required: true,
      },
      {
        id: 'q2',
        number: 2,
        text: 'How easy was it to navigate and use the platform?',
        type: 'single',
        options: ['Very Easy', 'Easy', 'Neutral', 'Difficult', 'Very Difficult'],
        required: true,
      },
      {
        id: 'q3',
        number: 3,
        text: "Was the platform's interface visually clear and user-friendly?",
        type: 'single',
        options: ['Yes, completely', 'Mostly', 'Somewhat', 'No'],
        required: true,
      },
      {
        id: 'q4',
        number: 4,
        text: 'Did you find it easy to understand the assessment process?',
        type: 'single',
        options: ['Yes', 'Partially', 'No'],
        required: true,
      },
    ],
  },
  {
    id: 'assessment_experience',
    title: 'Section 2: Assessment experience',
    questions: [
      {
        id: 'q5',
        number: 5,
        text: 'Were the assessment instructions clear and easy to understand?',
        type: 'single',
        options: ['Very Clear', 'Clear', 'Somewhat Clear', 'Unclear'],
        required: true,
      },
      {
        id: 'q6',
        number: 6,
        text: 'Did you find the assessment questions easy to read and understand?',
        type: 'single',
        options: ['Yes, all questions', 'Most questions', 'Some questions', 'No'],
        required: true,
      },
      {
        id: 'q7',
        number: 7,
        text: 'Was the time allocated for the assessment sufficient?',
        type: 'single',
        options: ['More than sufficient', 'Sufficient', 'Somewhat insufficient', 'Not sufficient'],
        required: true,
      },
      {
        id: 'q8',
        number: 8,
        text: 'Did you face any difficulty while answering or navigating between questions?',
        type: 'single',
        options: ['No difficulties', 'Minor difficulties', 'Major difficulties'],
        required: true,
      },
      {
        id: 'q9',
        number: 9,
        text: 'Did you feel comfortable taking the assessment on this platform?',
        type: 'single',
        options: ['Very Comfortable', 'Comfortable', 'Neutral', 'Uncomfortable'],
        required: true,
      },
    ],
  },
  {
    id: 'technical_experience',
    title: 'Section 3: Technical experience',
    questions: [
      {
        id: 'q10',
        number: 10,
        text: 'Did you experience any technical issues during the assessment?',
        type: 'multi',
        options: [
          'No issues',
          'Page loading issues',
          'Login/access issues',
          'Questions not loading',
          'Submission issues',
          'Other',
        ],
        required: true,
        allowOther: true,
      },
      {
        id: 'q11',
        number: 11,
        text: "How was the platform's loading speed and responsiveness?",
        type: 'single',
        options: ['Excellent', 'Good', 'Average', 'Slow', 'Very Slow'],
        required: true,
      },
      {
        id: 'q12',
        number: 12,
        text: 'Did the platform work properly on your device and browser?',
        type: 'single',
        options: ['Yes, without issues', 'Yes, with minor issues', 'No, I faced major issues'],
        required: true,
      },
      {
        id: 'q13',
        number: 13,
        text: 'Were you able to successfully submit your assessment?',
        type: 'single',
        options: ['Yes', 'Yes, but with difficulties', 'No'],
        required: true,
      },
    ],
  },
  {
    id: 'features_and_improvements',
    title: 'Section 4: Features and improvements',
    questions: [
      {
        id: 'q14',
        number: 14,
        text: 'Which features did you find most useful?',
        type: 'multi',
        options: [
          'Easy navigation',
          'Clear assessment instructions',
          'Timer and time tracking',
          'Question navigation',
          'Assessment progress tracking',
          'Easy submission process',
          'Other',
        ],
        required: true,
        allowOther: true,
      },
      {
        id: 'q15',
        number: 15,
        text: 'What additional features would you like to see on the platform?',
        type: 'text',
        required: false,
      },
      {
        id: 'q16',
        number: 16,
        text: 'What was the most frustrating or challenging part of using the platform?',
        type: 'text',
        required: false,
      },
      {
        id: 'q17',
        number: 17,
        text: 'What improvements would you suggest to make the platform better?',
        type: 'text',
        required: false,
      },
    ],
  },
  {
    id: 'final_feedback',
    title: 'Section 5: Final feedback',
    questions: [
      {
        id: 'q18',
        number: 18,
        text: 'Would you recommend this assessment platform to other candidates?',
        type: 'single',
        options: ['Definitely', 'Probably', 'Not Sure', 'Probably Not', 'Definitely Not'],
        required: true,
      },
      {
        id: 'q19',
        number: 19,
        text: 'Would you be comfortable using this platform for future assessments?',
        type: 'single',
        options: ['Yes', 'Maybe', 'No'],
        required: true,
      },
      {
        id: 'q20',
        number: 20,
        text: 'Do you have any additional comments or suggestions?',
        type: 'text',
        required: false,
      },
    ],
  },
];

export const submitContestFeedbackSchema = z.object({
  responses: z.object({
    q1: z.string().min(1, 'Question 1 is required'),
    q2: z.string().min(1, 'Question 2 is required'),
    q3: z.string().min(1, 'Question 3 is required'),
    q4: z.string().min(1, 'Question 4 is required'),
    q5: z.string().min(1, 'Question 5 is required'),
    q6: z.string().min(1, 'Question 6 is required'),
    q7: z.string().min(1, 'Question 7 is required'),
    q8: z.string().min(1, 'Question 8 is required'),
    q9: z.string().min(1, 'Question 9 is required'),
    q10: z.array(z.string().min(1)).min(1, 'Please select at least one option for Question 10'),
    q10Other: z.string().max(1000).optional().default(''),
    q11: z.string().min(1, 'Question 11 is required'),
    q12: z.string().min(1, 'Question 12 is required'),
    q13: z.string().min(1, 'Question 13 is required'),
    q14: z.array(z.string().min(1)).min(1, 'Please select at least one option for Question 14'),
    q14Other: z.string().max(1000).optional().default(''),
    q15: z.string().max(3000).optional().default(''),
    q16: z.string().max(3000).optional().default(''),
    q17: z.string().max(3000).optional().default(''),
    q18: z.string().min(1, 'Question 18 is required'),
    q19: z.string().min(1, 'Question 19 is required'),
    q20: z.string().max(3000).optional().default(''),
  }),
});

export type SubmitContestFeedbackInput = z.infer<typeof submitContestFeedbackSchema>;
export type ContestFeedbackResponses = SubmitContestFeedbackInput['responses'];
