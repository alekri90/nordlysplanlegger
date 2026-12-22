import type { ReactNode } from 'react';

/** Only on the web (WebShell.web.tsx). */
export function WebShell({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
