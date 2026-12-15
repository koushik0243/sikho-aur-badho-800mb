'use client';

import { useSearchParams } from 'next/navigation';
import EditEmployee from '../Employees/EditEmployee';

const LIST_PATH = '/superadmin/organization-user-assignment';
// Where "Edit user" can come from: the list (with its filters) or Edit User Assignment.
const ALLOWED_BACK = /^\/superadmin\/organization-user-assignment(\?[^#]*|\/edit\/[a-f\d]{24})?$/i;

/**
 * User Assignments → Edit User Assignment → "Edit user": the same form as Users → Edit, kept
 * under the User Assignments menu. ?back= returns where the admin came from; only a page of
 * User Assignments is accepted, so the link can't send the admin anywhere else.
 */
export default function OrgLearnerEdit() {
  const back = useSearchParams().get('back') || '';
  const backHref = ALLOWED_BACK.test(back) ? back : LIST_PATH;
  return (
    <EditEmployee activeSection="assign-user" backHref={backHref} backLabel={backHref.includes('/edit/') ? 'Back to Edit User Assignment' : 'Back to User Assignments'} />
  );
}
