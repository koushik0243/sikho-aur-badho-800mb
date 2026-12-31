import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeQuizSettings, quizSettingsError } from '../quiz_attempts/quiz_settings.js';
import Topic from '../topics/topic.model.js';
import { createTopic, updateTopic } from '../topics/topic.service.js';

const ok = { passingGrade: '20', maxQuestions: '10' };

test('both settings must be at least 1', () => {
  assert.equal(quizSettingsError(ok), '');
  assert.equal(quizSettingsError({ passingGrade: 1, maxQuestions: 1 }), '');
  assert.equal(quizSettingsError({ passingGrade: '100', maxQuestions: '200' }), '');
  for (const value of ['0', 0, '', '-1', '1.5', 'abc', null]) {
    assert.match(quizSettingsError({ ...ok, maxQuestions: value }), /Number of Questions to Answer/, `count ${value}`);
    assert.match(quizSettingsError({ ...ok, passingGrade: value }), /Passing Percentage/, `percentage ${value}`);
  }
  assert.match(quizSettingsError({ ...ok, passingGrade: '101' }), /Passing Percentage/);
});

test('settings that are not sent are not checked', () => {
  assert.equal(quizSettingsError(null), '');
  assert.equal(quizSettingsError({ selectedQuestionIds: [] }), '');
});

test('a quiz saved earlier with a 0 pass mark needs at least 1%', () => {
  assert.equal(normalizeQuizSettings({ passingGrade: '0' }).passingGrade, 1);
});

test('a quiz can\'t be created or updated with 0', async () => {
  for (const save of [
    () => createTopic({ title: 'Quiz', video_type: 'quiz', quizSettings: { ...ok, maxQuestions: '0' } }),
    () => updateTopic('t1', { quizSettings: { ...ok, passingGrade: '0' } }),
  ]) {
    const write = mock.method(Topic, 'findOneAndUpdate', async () => { throw new Error('written'); });
    await assert.rejects(save, error => error.statusCode === 400);
    assert.equal(write.mock.callCount(), 0);
    mock.restoreAll();
  }
});
