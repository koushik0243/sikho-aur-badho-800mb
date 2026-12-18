'use client';

import s from './TypedAnswer.module.css';

// Typing instead of speaking (QA C2): a learner without a working microphone can still answer
// the aptitude test and the chapter quizzes. A typed answer is scored like a spoken one.

export const MAX_TYPED_ANSWER = 2000;

/**
 * The answer box while the learner types.
 * @param {{ id: string, value: string, onChange: (text: string) => void, disabled?: boolean }} props
 */
export function TypedAnswerBox({ id, value, onChange, disabled = false }) {
  return (
    <div className={s.wrap}>
      <label htmlFor={id} className={s.label}>Your answer</label>
      <textarea
        id={id}
        className={s.box}
        rows={5}
        maxLength={MAX_TYPED_ANSWER}
        value={value}
        disabled={disabled}
        placeholder="Type your answer here, in Hindi or English…"
        onChange={e => onChange(e.target.value)}
      />
      <span className={s.count} aria-live="polite">{value.length} / {MAX_TYPED_ANSWER}</span>
    </div>
  );
}

/**
 * Switches between speaking and typing the answer.
 * @param {{ typing: boolean, onToggle: () => void, disabled?: boolean }} props
 */
export function AnswerModeToggle({ typing, onToggle, disabled = false }) {
  return (
    <button type="button" className={s.toggle} onClick={onToggle} disabled={disabled}
      title={disabled ? 'Stop recording first' : undefined}>
      {typing ? 'Speak your answer instead' : 'No microphone? Type your answer instead'}
    </button>
  );
}
