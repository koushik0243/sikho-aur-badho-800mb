import { Suspense } from 'react';
import OrgLearnerList from '../../../Components/SuperAdmin/OrgLearners/OrgLearnerList';

export const metadata = { title: 'Organization Learners' };
export default function OrganizationLearnersPage() {
  return <Suspense fallback={null}><OrgLearnerList /></Suspense>;
}
