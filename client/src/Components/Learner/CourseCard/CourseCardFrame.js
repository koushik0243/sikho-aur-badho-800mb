'use client';

import { coverOf, initialsOf, initialsSize } from './courseCardData';
import s from './CourseCard.module.css';

/**
 * The course card's shape, shared by the learner cards (dashboard, My Courses)
 * and the store owner's course lists: a cover (the title's initials on a colour
 * picked from the title), chips on the cover, then category, title,
 * description, any extra content, and the action button(s).
 * @param {{
 *   title: string, category?: string, desc?: string,
 *   chipLeft?: import('react').ReactNode,        // e.g. status / stage chip
 *   chipRight?: import('react').ReactNode,       // e.g. certificate chip
 *   beforeTitle?: import('react').ReactNode,     // lines between category and title
 *   children?: import('react').ReactNode,        // content after the description
 *   actions?: import('react').ReactNode,         // button(s) at the bottom
 *   ribbon?: ReactNode,                          // a corner ribbon (e.g. "Purchased") across the top right
 *   showCover?: boolean,                         // true: a coloured cover with the initials; default false — the chips then sit in a row at the top of the body
 *   className?: string,
 * }} props
 */
/** The graduation-cap mark at the top left of a card without a cover. */
const CAP = (
  <svg viewBox="0 0 64 52" aria-hidden="true" focusable="false">
    <path d="M32 4 4 17l28 13 28-13L32 4z" fill="#1e3a5f"/>
    <path d="M14 24v11c0 4 8 8 18 8s18-4 18-8V24L32 33 14 24z" fill="#2c5282"/>
    <path d="M56 20v15" stroke="#e0a526" strokeWidth="2.5" strokeLinecap="round"/>
    <path d="M56 35l-3 8h6l-3-8z" fill="#e0a526"/>
    <circle cx="50" cy="40" r="9" fill="#2a8be0" stroke="#fff" strokeWidth="2"/>
    <path d="M47.5 36v8l7-4-7-4z" fill="#fff"/>
  </svg>
);

export default function CourseCardFrame({ title, category, desc, chipLeft, chipRight, beforeTitle, children, actions, ribbon = null, showCover = false, className = '' }) {
  const [from, to] = coverOf(title);
  const initials = initialsOf(title);
  return (
    <article role="listitem" className={`${s.courseCard} ${className}`}>
      {ribbon && <span className={s.cornerRibbon}>{ribbon}</span>}
      {showCover && (
        <div className={s.courseThumb} style={{ background: `linear-gradient(135deg, ${from} 0%, ${to} 100%)` }}>
          <span className={`${s.courseInitials} ${s[initialsSize(initials)]}`} aria-hidden="true">{initials}</span>
          {chipLeft}
          {chipRight}
        </div>
      )}
      <div className={s.courseBody}>
        {!showCover && (
          <div className={s.cardTop}>
            <span className={s.cardMark}>{CAP}</span>
            <span className={s.cardChips}>{chipLeft}{chipRight}</span>
          </div>
        )}
        {category && <p className={s.courseCategory}>{category}</p>}
        {beforeTitle}
        <h3 className={s.courseTitle} title={title}>{title}</h3>
        {desc && <p className={s.courseDesc}>{desc}</p>}
        {children}
        {actions && <div className={s.courseBtns}>{actions}</div>}
      </div>
    </article>
  );
}
