import { chapterLabel, isFinalChapter } from '../../lib/assignmentChapters';

/**
 * The <option>s of a chapter dropdown on the assignment review screens: the course's chapters
 * first ("Ch 1 – …"), then the Final Course Assignment on its own under its own heading.
 * @param {{ chapters: { _id: string, title?: string, n: number, isFinalAssignment?: boolean }[] }} props
 */
export default function ChapterOptions({ chapters }) {
  const regular = chapters.filter(ch => !isFinalChapter(ch));
  const finals = chapters.filter(isFinalChapter);
  return (
    <>
      {regular.map(ch => <option key={String(ch._id)} value={String(ch._id)}>{chapterLabel(ch)}</option>)}
      {finals.length > 0 && (
        <optgroup label="Final course assignment">
          {finals.map(ch => <option key={String(ch._id)} value={String(ch._id)}>{chapterLabel(ch)}</option>)}
        </optgroup>
      )}
    </>
  );
}
