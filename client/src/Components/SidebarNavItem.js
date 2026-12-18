'use client';

import Link from 'next/link';

/**
 * One sidebar entry. A real link (QA A15), so it can be opened in a new tab, middle-clicked
 * or copied; a plain click still navigates in the app. An entry without a path is a
 * "Coming soon" placeholder and stays a button that does nothing.
 *
 * @param {{ item: { path?: string }, className: string, active?: boolean, onNavigate?: () => void, children: any }} props
 */
export default function SidebarNavItem({ item, className, active = false, onNavigate, children }) {
  if (!item.path) {
    return <button type="button" className={className} title="Coming soon">{children}</button>;
  }
  return (
    <Link href={item.path} className={className} aria-current={active ? 'page' : undefined} onClick={onNavigate}>
      {children}
    </Link>
  );
}
