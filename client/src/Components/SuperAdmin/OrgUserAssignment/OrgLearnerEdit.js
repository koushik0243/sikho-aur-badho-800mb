'use client';

import { useSearchParams } from 'next/navigation';
import EditEmployee from '../Employees/EditEmployee';

const LIST_PATH = '/superadmin/organization-user-assignment';

/**
 * User Assignments → "Edit" next to a learner: the same form as Users → Edit, kept under
 * the User Assignments menu. ?back= returns to the list as it was (filters, page); only a
 * path of this list is accepted, so the link can't send the admin anywhere else.
 */
export default function OrgLearnerEdit() {
  const back = useSearchParams().get('back') || '';
  const backHref = back === LIST_PATH || back.startsWith(`${LIST_PATH}?`) ? back : LIST_PATH;
  return (
    <EditEmployee activeSection="assign-user" backHref={backHref} backLabel="Back to User Assignments" />
  );
}
