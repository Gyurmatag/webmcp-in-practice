'use client';

import { useRouter } from 'next/navigation';
import { useTransition } from 'react';
import { Button } from '@/components/ui/button';
import { session } from '@/lib/api';

/** Signs the guest in as the demo customer (the demo has no passwords). */
export function SignInButton() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button
      size="lg"
      variant="outline"
      disabled={pending}
      onClick={() =>
        start(async () => {
          await session.setRole('customer');
          router.refresh();
        })
      }
    >
      Sign in
    </Button>
  );
}
