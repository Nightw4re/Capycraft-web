import { useEffect, useId, useRef, type ReactNode } from 'react';
import { usePreferences } from '../PreferencesProvider';
import './site-dialog.css';

export function SiteDialog({ title, onClose, children, className }: {
  title: string; onClose: () => void; children: ReactNode; className?: string;
}) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const { text } = usePreferences();
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
  }, []);

  return <dialog className={className ? `site-dialog ${className}` : 'site-dialog'}
    ref={dialog} onClose={onClose} aria-labelledby={id}>
    <header>
      <h2 id={id}>{title}</h2>
      <button type="button" className="site-dialog-close" aria-label={text.close} onClick={() => dialog.current?.close()}>×</button>
    </header>
    {children}
  </dialog>;
}
