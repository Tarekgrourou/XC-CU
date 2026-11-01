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

export const GridIcon = (p: P) => (
  <Base {...p}>
    <rect x="2.5" y="2.5" width="4.5" height="4.5" rx="1.2" />
    <rect x="9" y="2.5" width="4.5" height="4.5" rx="1.2" />
    <rect x="2.5" y="9" width="4.5" height="4.5" rx="1.2" />
    <rect x="9" y="9" width="4.5" height="4.5" rx="1.2" />
  </Base>
);

export const RefreshIcon = (p: P) => (
  <Base {...p}>
    <path d="M13 8a5 5 0 1 1-1.46-3.54" />
    <path d="M13 2.8v2.7h-2.7" />
  </Base>
);

export const ChevronDownIcon = (p: P) => (
  <Base {...p}>
    <path d="m4 6 4 4 4-4" />
  </Base>
);

export const ChevronLeftIcon = (p: P) => (
  <Base {...p}>
    <path d="m10 4-4 4 4 4" />
  </Base>
);

export const LockIcon = (p: P) => (
  <Base {...p}>
    <rect x="3.5" y="7" width="9" height="6.5" rx="1.5" />
    <path d="M5.5 7V5.2a2.5 2.5 0 0 1 5 0V7" />
  </Base>
);

export const SettingsIcon = (p: P) => (
  <Base {...p}>
    <path d="M2.5 4.5h6M11.5 4.5h2M2.5 11.5h2M7.5 11.5h6" />
    <circle cx="10" cy="4.5" r="1.5" />
    <circle cx="6" cy="11.5" r="1.5" />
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

export const ExternalIcon = (p: P) => (
  <Base {...p}>
    <path d="M9.5 2.5h4v4M13.5 2.5 8 8M11.5 9.5v3a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1h3" />
  </Base>
);

export const AlertIcon = (p: P) => (
  <Base {...p}>
    <path d="M8 2.2 14.3 13H1.7L8 2.2Z" />
    <path d="M8 6.5v3" />
    <circle cx="8" cy="11.3" r="0.6" fill="currentColor" stroke="none" />
  </Base>
);

export const CloseIcon = (p: P) => (
  <Base {...p}>
    <path d="m4.5 4.5 7 7M11.5 4.5l-7 7" />
  </Base>
);

export const BellIcon = (p: P) => (
  <Base {...p}>
    <path d="M4 11V7.5a4 4 0 0 1 8 0V11l1 1.5H3L4 11Z" />
    <path d="M6.7 14h2.6" />
  </Base>
);

export const DragIcon = (p: P) => (
  <Base {...p} strokeWidth={0}>
    {[4, 8, 12].flatMap((y) =>
      [6, 10].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="1" fill="currentColor" />),
    )}
  </Base>
);

/** A quarter-filled ring: "Light" context use. */
export const CircleIcon = (p: P) => (
  <Base {...p}>
    <circle cx="8" cy="8" r="5.8" />
    <path d="M8 2.2A5.8 5.8 0 0 1 13.8 8H8V2.2Z" fill="currentColor" stroke="none" />
  </Base>
);

export const CheckCircleIcon = (p: P) => (
  <Base {...p}>
    <circle cx="8" cy="8" r="5.8" />
    <path d="m5.6 8.2 1.6 1.6 3.2-3.4" />
  </Base>
);

export const EyeIcon = (p: P) => (
  <Base {...p}>
    <path d="M1.8 8S4 3.8 8 3.8 14.2 8 14.2 8 12 12.2 8 12.2 1.8 8 1.8 8Z" />
    <circle cx="8" cy="8" r="1.8" />
  </Base>
);

export const CompressIcon = (p: P) => (
  <Base {...p}>
    <path d="M8 1.8v4.4M5.8 4 8 6.2 10.2 4M8 14.2V9.8M5.8 12 8 9.8l2.2 2.2M2.5 8h11" />
  </Base>
);

/** Stylized brain, drawn as two hemispheres — used for Focus Mode and compression. */
export const BrainIcon = (p: P) => (
  <Base {...p}>
    <path d="M7.4 3.2a2 2 0 0 0-3.6.9 2.1 2.1 0 0 0-1.3 3.4 2.1 2.1 0 0 0 1 3.4 2 2 0 0 0 3.9.9V3.2Z" />
    <path d="M8.6 3.2a2 2 0 0 1 3.6.9 2.1 2.1 0 0 1 1.3 3.4 2.1 2.1 0 0 1-1 3.4 2 2 0 0 1-3.9.9V3.2Z" />
    <path d="M4.6 7.4h1.4M10 7.4h1.4" />
  </Base>
);

export const SearchIcon = (p: P) => (
  <Base {...p}>
    <circle cx="7" cy="7" r="4.2" />
    <path d="m10.2 10.2 3.3 3.3" />
  </Base>
);

export const PencilIcon = (p: P) => (
  <Base {...p}>
    <path d="M10.6 2.9a1.4 1.4 0 0 1 2 2L5.3 12.2 2.6 13l.8-2.7 7.2-7.4Z" />
  </Base>
);

export const CopyIcon = (p: P) => (
  <Base {...p}>
    <rect x="5.2" y="5.2" width="8" height="8" rx="1.5" />
    <path d="M10.8 5.2V3.8a1.3 1.3 0 0 0-1.3-1.3H4a1.3 1.3 0 0 0-1.3 1.3v5.5A1.3 1.3 0 0 0 4 10.6h1.2" />
  </Base>
);

export const FolderIcon = (p: P) => (
  <Base {...p}>
    <path d="M2.5 4.8a1.3 1.3 0 0 1 1.3-1.3h2.6l1.4 1.5h4.4a1.3 1.3 0 0 1 1.3 1.3v5.2a1.3 1.3 0 0 1-1.3 1.3H3.8a1.3 1.3 0 0 1-1.3-1.3V4.8Z" />
  </Base>
);

/** A real Claude Project (box). Collections use FolderIcon, so the two never look alike. */
export const ProjectIcon = (p: P) => (
  <Base {...p}>
    <path d="m8 2.2 5.3 2.7v6.2L8 13.8l-5.3-2.7V4.9L8 2.2Z" />
    <path d="M2.9 5 8 7.6 13.1 5M8 7.6v6" />
  </Base>
);

export const ChevronRightIcon = (p: P) => (
  <Base {...p}>
    <path d="m6 4 4 4-4 4" />
  </Base>
);

export const SparkIcon = (p: P) => (
  <Base {...p}>
    <path d="M8 2.2 9.3 6.7 13.8 8 9.3 9.3 8 13.8 6.7 9.3 2.2 8l4.5-1.3L8 2.2Z" />
  </Base>
);

/** Heartbeat line — the product row in the sidebar. */
export const PulseIcon = (p: P) => (
  <Base {...p}>
    <path d="M1.8 8.2h2.6l1.6-3.6 2.5 7 1.9-4.6.9 1.2h2.9" />
  </Base>
);

/** List with a magnifier — the Chat index sidebar row. */
export const IndexIcon = (p: P) => (
  <Base {...p}>
    <path d="M2.5 4h9M2.5 8h4.5M2.5 12h3.5" />
    <circle cx="10.6" cy="10.2" r="2.3" />
    <path d="m12.3 11.9 1.7 1.7" />
  </Base>
);

export const InfoIcon = (p: P) => (
  <Base {...p}>
    <circle cx="8" cy="8" r="5.8" />
    <path d="M8 7.3v3.6" />
    <circle cx="8" cy="5.1" r="0.6" fill="currentColor" stroke="none" />
  </Base>
);
