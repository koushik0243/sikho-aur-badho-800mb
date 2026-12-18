'use client';

import { useRouter } from 'next/navigation';
import { hasUnsavedChanges, UNSAVED_MESSAGE } from '../hooks/useUnsavedChangesWarning';

/**
 * The one "← Back" of every portal (QA A17): shown in the top bar on every page that is not a
 * menu page itself (view / add / edit / detail pages), and nowhere else. The pages' own Back
 * buttons are hidden (globals.css), so Back looks and works the same everywhere. It goes to
 * the previous page; with no history (a page opened from a link) it goes to `fallback`.
 *
 * @param {{ pathname: string, menuPaths: string[], fallback: string }} props
 */
export default function ShellBackButton({ pathname, menuPaths, fallback }) {
  const router = useRouter();
  const path = String(pathname || '').replace(/\/$/, '') || '/';
  if (menuPaths.some(p => p === path)) return null;
  function goBack() {
    if (hasUnsavedChanges() && !window.confirm(UNSAVED_MESSAGE)) return;
    if (typeof window !== 'undefined' && window.history.length > 1) router.back();
    else router.push(fallback);
  }
  return (
    <button type="button" className="shell-back-btn" onClick={goBack}>
      <span aria-hidden="true">←</span> Back
    </button>
  );
}
