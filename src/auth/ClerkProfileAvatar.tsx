import { useState } from 'react';

export function ClerkProfileAvatar({ name, src }: { name: string; src?: string }) {
  const [failedSrc, setFailedSrc] = useState<string>();
  const initials = name.trim().split(/\s+/).slice(0, 2).map(part => Array.from(part)[0]).join('').toUpperCase();
  return <span className="header-account-avatar" aria-hidden="true">
    {src && failedSrc !== src
      ? <img src={src} alt="" width={24} height={24} referrerPolicy="no-referrer" onError={() => setFailedSrc(src)} />
      : initials || <span className="header-sign-in-icon"><span /></span>}
  </span>;
}
