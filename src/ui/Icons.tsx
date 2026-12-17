import type { SVGProps } from 'react';

type P = SVGProps<SVGSVGElement> & { size?: number };

function Base({ size = 16, children, ...rest }: P) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.4}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
    >
      {children}
    </svg>
  );
}

export const GaugeIcon = (p: P) => (
  <Base {...p}>
    <path d="M2.5 11.5a5.5 5.5 0 1 1 11 0" />
    <path d="M8 11.5 10.6 7.4" />
    <circle cx="8" cy="11.5" r="0.9" fill="currentColor" stroke="none" />
  </Base>
);

export const DownloadIcon = (p: P) => (
  <Base {...p}>
    <path d="M8 2.5v7.5M4.8 7 8 10.2 11.2 7M3 13.5h10" />
  </Base>
);

export const TrashIcon = (p: P) => (
  <Base {...p}>
    <path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.2a1 1 0 0 0 1 .8h3.8a1 1 0 0 0 1-.8l.6-8.2" />
  </Base>
);

export const BellIcon = (p: P) => (
  <Base {...p}>
    <path d="M4 11V7.5a4 4 0 0 1 8 0V11l1 1.5H3L4 11Z" />
    <path d="M6.7 14h2.6" />
  </Base>
);

/** A quarter-filled ring: "Fresh" context use. */
