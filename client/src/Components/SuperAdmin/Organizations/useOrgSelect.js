'use client';

import { useEffect, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import apiServiceHandler from '../../../service/apiService';

/**
 * Organization picker state for super admin pages that reuse a store owner screen
 * (Quiz Result, Course Certificate). The chosen organization lives in `?orgId=` so a
 * refresh or the Back button keeps it. Needs a <Suspense> boundary (useSearchParams).
 *
 * @returns {{ orgId: string, orgName: string, orgSelect: { options: { _id: string, org_name: string }[], value: string, loading: boolean, onChange: (id: string) => void } }}
 */
export default function useOrgSelect() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const orgId = searchParams.get('orgId') || '';

  const [options, setOptions] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    apiServiceHandler('GET', 'organization/options')
      .then(res => { if (!cancelled) setOptions(Array.isArray(res?.data) ? res.data : []); })
      .catch(() => { if (!cancelled) setOptions([]); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, []);

  function onChange(id) {
    router.replace(id ? `${pathname}?orgId=${encodeURIComponent(id)}` : pathname, { scroll: false });
  }

  const orgName = options.find(o => String(o._id) === orgId)?.org_name || '';
  return { orgId, orgName, orgSelect: { options, value: orgId, loading, onChange } };
}
