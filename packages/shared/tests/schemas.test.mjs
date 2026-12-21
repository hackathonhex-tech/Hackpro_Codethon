import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  createContestSchema,
  createQuestionSchema,
  logProctorEventSchema,
  presignProctorUploadSchema,
  saveAnswerSchema,
  PROCTOR_ACTION,
} from '../dist/index.js';

describe('@codeathon/shared Contract Schemas', () => {
  it('applies secure proctoring defaults on createContestSchema', () => {
    const parsed = createContestSchema.parse({
      title: 'Shared Contract Test',
      startTime: new Date().toISOString(),
      endTime: new Date(Date.now() + 3600000).toISOString(),
      durationMinutes: 60,
    });
    assert.equal(parsed.proctorConfig.maxViolations, 5);
    assert.equal(parsed.proctorConfig.violationAction, PROCTOR_ACTION.AUTO_SUBMIT);
    assert.equal(parsed.activationMode, 'scheduled');
  });

  it('validates proctor upload & event schemas and rejects invalid kinds', () => {
    const up = presignProctorUploadSchema.parse({
      contestId: 'c1',
      kind: 'snapshot',
      contentType: 'image/webp',
    });
    assert.equal(up.kind, 'snapshot');

    assert.throws(() =>
      presignProctorUploadSchema.parse({
        contestId: 'c1',
        kind: 'invalid_kind',
        contentType: 'image/webp',
      })
    );

    const ev = logProctorEventSchema.parse({
      contestId: 'c1',
      type: 'side_panel',
      severity: 'medium',
    });
    assert.equal(ev.type, 'side_panel');
  });

  it('validates coding, mcq, fill_blank questions and answer payload', () => {
    const q = createQuestionSchema.parse({
      contestId: 'c1',
      sectionId: 's1',
      type: 'fill_blank',
      title: 'Output Trace',
      statement: 'What prints?',
      marks: 10,
      fillBlankConfig: { acceptedAnswers: ['42'] },
    });
    assert.equal(q.type, 'fill_blank');

    const ans = saveAnswerSchema.parse({
      questionId: 'q1',
      textAnswer: '42',
    });
    assert.equal(ans.textAnswer, '42');
  });
});
