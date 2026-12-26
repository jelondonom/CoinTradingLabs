import { t } from '../../i18n/index.js';
import { cx } from '../../lib/cx.js';

type LogoProps = {
  /** Agrega "Trading Labs" al lado. */
  full?: boolean;
  /** El alto del dibujo, por ejemplo `h-7.5`: el ancho sale solo. Mínimo 20 px. */
  className: string;
};

/** Logo propio (no es el del congreso ni de EAFIT, D-07): la C es una moneda abierta y la I, una vela. */
export function Logo({ full = false, className }: LogoProps) {
  const drawing = (
    <svg
      viewBox="0 0 79.5 32"
      role="img"
      aria-label={t('logo.word')}
      className={cx('flex-none fill-none', className)}
    >
      <path className="stroke-brand" strokeWidth="4.8" d="M16.96 9.8a8.6 8.6 0 1 0 0 12.4" />
      <circle className="stroke-text" strokeWidth="4.8" cx="34.4" cy="16" r="8.6" />
      <path
        className="fill-text"
        d="M52.2 1.5H54v5.7h2.4v17.6H54v5.7h-1.8v-5.7h-2.4V7.2h2.4zM61.6 27V5h5.7l7.2 12.9V5h5v22h-5.7l-7.2-12.9V27z"
      />
    </svg>
  );
  if (!full) return drawing;
  return (
    <span className="inline-flex flex-none items-center gap-1.5 text-base font-semibold whitespace-nowrap">
      {drawing}
      {t('logo.rest')}
    </span>
  );
}

/** El símbolo, para espacios pequeños: la vela cierra la moneda. Mínimo 16 px. */
export function LogoMark({ className }: { className: string }) {
  return (
    <svg
      viewBox="0 0 32 32"
      role="img"
      aria-label={t('logo.word')}
      className={cx('flex-none fill-none', className)}
    >
      <path className="stroke-brand" strokeWidth="5.4" d="M19.6 9.1a9.2 9.2 0 1 0 0 13.8" />
      <path className="fill-text" d="M25.3 2.5h2v5.2h2.9v16.6h-2.9v5.2h-2v-5.2h-2.9V7.7h2.9z" />
    </svg>
  );
}
