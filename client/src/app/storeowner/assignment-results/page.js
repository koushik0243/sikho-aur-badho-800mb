import { redirect } from 'next/navigation';

// The result pages are /storeowner/assignment-result (QA C18: the plural address used to be a 404).
export default function Redirect() {
  redirect('/storeowner/assignment-result');
}
