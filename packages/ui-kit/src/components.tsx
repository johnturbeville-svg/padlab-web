import type { ButtonHTMLAttributes, ReactNode } from 'react';

/** Black button when off, chrome button when on. Always says its state in words. */
export function ChromeButton({
  on = false,
  className = '',
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { on?: boolean }) {
  return <button {...rest} className={`pl-btn ${on ? 'on' : ''} ${className}`} aria-pressed={on} />;
}

/** Green LCD readout: small letter-spaced label, large bold value. */
export function LcdReadout({ label, value, testId }: { label: string; value: ReactNode; testId?: string }) {
  return (
    <div className="pl-lcd">
      <span className="pl-lcd-l">{label}</span>
      <span className="pl-lcd-v" data-testid={testId}>
        {value}
      </span>
    </div>
  );
}

/** Chrome rack bar with screws in the corners. */
export function ChromeBar({ children }: { children: ReactNode }) {
  return (
    <header className="pl-chrome">
      <i className="pl-screw tl" />
      <i className="pl-screw tr" />
      <i className="pl-screw bl" />
      <i className="pl-screw br" />
      {children}
    </header>
  );
}

/** Black glass nameplate: PADLAB / by VR.FX (the wordmark always uses a real period). */
export function Nameplate() {
  return (
    <div className="pl-nameplate">
      <b>PADLAB</b>
      <small>by VR.FX</small>
    </div>
  );
}

/** Gloss black panel with a shaded title plate. */
export function GlossPanel({ title, children }: { title?: string; children: ReactNode }) {
  return (
    <section className="pl-gloss">
      {title && <h2 className="pl-plate-title">{title}</h2>}
      {children}
    </section>
  );
}
