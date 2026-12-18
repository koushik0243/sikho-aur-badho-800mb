'use client';

import PortalGate from '../../Components/PortalGate/PortalGate';

// Each super admin page wraps itself in SuperAdminShell and loads its own data, so the
// account check sits above the pages: nothing of /superadmin renders, and no admin API call
// starts, for any account but a super admin (Components/PortalGate/PortalGate.js).
export default function SuperAdminLayout({ children }) {
  return <PortalGate account="superadmin">{children}</PortalGate>;
}
