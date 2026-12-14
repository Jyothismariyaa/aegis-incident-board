export const PRODUCT_NAME = 'Aegis';

/**
 * Aegis mark: a shield with an "A" cut through it. Two flat tones, no gradients,
 * so it stays sharp at favicon size and prints cleanly.
 */
export function LogoMark({ size = 32 }: { size?: number }) {
  return (
    <svg className="logo-mark" width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <path d="M16 1.5 28 6v9.2c0 7.6-5.1 13-12 15.3C9.1 28.2 4 22.8 4 15.2V6z" fill="#4f46e5" />
      <path d="M16 1.5 28 6v9.2c0 7.6-5.1 13-12 15.3z" fill="#3730a3" />
      <path d="M10.6 22.5 16 8.8l5.4 13.7" fill="none" stroke="#fff" strokeWidth="2.8" strokeLinejoin="miter" strokeLinecap="square" />
      <path d="M12.9 17.6h6.2" stroke="#fff" strokeWidth="2.6" />
    </svg>
  );
}

/** Mark plus wordmark. The wordmark uses the current text colour, so it works on light and dark. */
export function Logo({ size = 32, tagline }: { size?: number; tagline?: string }) {
  return (
    <span className="logo">
      <LogoMark size={size} />
      <span className="logo-text">
        {PRODUCT_NAME}
        {tagline && <small>{tagline}</small>}
      </span>
    </span>
  );
}
