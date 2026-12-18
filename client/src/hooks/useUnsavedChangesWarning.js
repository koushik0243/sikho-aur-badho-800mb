'use client';

import { useEffect } from 'react';

export const UNSAVED_MESSAGE = 'You have unsaved changes. Leave this page and lose them?';
const FLAG = '__lmsUnsavedChanges';

/** True while a page with unsaved changes is open (the top-bar Back button asks first). */
export const hasUnsavedChanges = () => typeof window !== 'undefined' && window[FLAG] === true;

/**
 * Warns before a half-filled form is left (QA B24): closing or reloading the tab, clicking any
 * link inside the app (menu, breadcrumb) and the top-bar Back button all ask first. Saving
 * and moving on from code (router.push after a successful save) is not asked about.
 * @param {boolean} dirty whether the form holds changes that are not saved
 */
export default function useUnsavedChangesWarning(dirty) {
  useEffect(() => {
    window[FLAG] = Boolean(dirty);
    if (!dirty) return undefined;
    const onBeforeUnload = (e) => { e.preventDefault(); e.returnValue = ''; };
    const onClick = (e) => {
      const link = e.target instanceof Element ? e.target.closest('a[href]') : null;
      if (!link || link.target === '_blank' || e.defaultPrevented || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
      const url = new URL(link.href, window.location.href);
      if (url.origin !== window.location.origin || url.pathname === window.location.pathname) return;
      if (!window.confirm(UNSAVED_MESSAGE)) { e.preventDefault(); e.stopPropagation(); }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    document.addEventListener('click', onClick, true);
    return () => {
      window[FLAG] = false;
      window.removeEventListener('beforeunload', onBeforeUnload);
      document.removeEventListener('click', onClick, true);
    };
  }, [dirty]);
}
