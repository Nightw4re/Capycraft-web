import { useId, type ReactNode } from 'react';
import './info-panel.css';

type InfoPanelProps = {
  title?: string;
  accentHeading?: boolean;
  children: ReactNode;
};

export function InfoPanel({ title, accentHeading, children }: InfoPanelProps) {
  const headingId = useId();

  return (
    <section className="info-panel" aria-labelledby={title ? headingId : undefined} data-accent-heading={accentHeading || undefined}>
      {title && <h2 id={headingId} className={accentHeading ? 'panel-accent-heading' : undefined}>{title}</h2>}
      <div className="info-panel-body">{children}</div>
    </section>
  );
}
