'use client';

import { createContext, useContext, useEffect } from 'react';
import { usePathname } from 'next/navigation';

/**
 * Lets a learner page name itself in the top bar breadcrumb (e.g. a course page shows the
 * course title instead of "Courses"). LearnerShell provides the setter; the label is tied
 * to the page's path, so it never sticks to the next page.
 */
export const LearnerCrumbContext = createContext(() => {});

/** @param {string} [label] the breadcrumb text for this page; empty keeps the menu label. */
export function useLearnerCrumb(label) {
  const setCrumb = useContext(LearnerCrumbContext);
  const pathname = usePathname();
  useEffect(() => {
    if (!label) return undefined;
    setCrumb({ path: pathname, label });
    return () => setCrumb(null);
  }, [label, pathname, setCrumb]);
}
