import { useState } from 'react';

export function ServerIcon({ src, size = 20, className }: { src?: string; size?: number; className?: string }) {
  const [unavailable, setUnavailable] = useState<string>();
  const resolved = src && unavailable !== src ? src : '/favicon.png';
  return <img className={className} src={resolved} alt="" width={size} height={size} loading="lazy"
    onError={src && resolved === src ? () => setUnavailable(src) : undefined} />;
}
