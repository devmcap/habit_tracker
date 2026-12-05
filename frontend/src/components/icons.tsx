import type { SVGProps } from 'react'

/* One family: 24px grid, 1.75 stroke, round caps and joins, outline only. */

type IconProps = SVGProps<SVGSVGElement> & { size?: number }

function base({ size = 20, ...rest }: IconProps): SVGProps<SVGSVGElement> {
  return {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.75,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': true,
    focusable: false,
    ...rest,
  }
}

/** Today: a tear-off day page. */
export const TodayIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M5 5.5h14v14.5H5z" />
    <path d="M5 9.5h14M9 3.5v3.5M15 3.5v3.5" />
    <path d="M10.2 14.6l1.6 1.6 3-3.2" />
  </svg>
)

export const RepeatIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M17 3.5l3 3-3 3" />
    <path d="M4 11.5v-1a4 4 0 0 1 4-4h12" />
    <path d="M7 20.5l-3-3 3-3" />
    <path d="M20 12.5v1a4 4 0 0 1-4 4H4" />
  </svg>
)

export const ListIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M10 6.5h10M10 12h10M10 17.5h10" />
    <path d="M4 5.5h2.5v2.5H4zM4 11h2.5v2.5H4zM4 16.5h2.5V19H4z" />
  </svg>
)

export const CheckIcon = (p: IconProps) => (
  <svg {...base(p)} strokeWidth={2.25}>
    <path d="M5 12.5l4.5 4.5L19 7.5" pathLength={1} />
  </svg>
)

export const PlusIcon = (p: IconProps) => (
  <svg {...base(p)} strokeWidth={2}>
    <path d="M12 5v14M5 12h14" />
  </svg>
)

export const EditIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M4.5 19.5h4L19 9l-4-4L4.5 15.5z" />
    <path d="M13 7l4 4" />
  </svg>
)

export const TrashIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M4.5 7h15M10 11v6M14 11v6M6.5 7l.8 12.5h9.4L17.5 7M9.5 7V4.5h5V7" />
  </svg>
)

export const ArchiveIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M3.5 4.5h17v4h-17z" />
    <path d="M5 8.5v11h14v-11M10 12.5h4" />
  </svg>
)

export const UndoIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M9 14L4 9l5-5" />
    <path d="M4 9h10a6 6 0 0 1 0 12h-3" />
  </svg>
)

export const CalendarIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M4 5.5h16V20H4z" />
    <path d="M4 10h16M8.5 3.5v3.5M15.5 3.5v3.5" />
  </svg>
)

export const CloseIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
)

export const AlertIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <circle cx="12" cy="12" r="8.5" />
    <path d="M12 7.5v5.5M12 16.5v.01" />
  </svg>
)

export const ChevronLeftIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M14.5 5.5L8 12l6.5 6.5" />
  </svg>
)

export const SettingsIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M4 7h9M17 7h3M4 17h3M11 17h9" />
    <circle cx="15" cy="7" r="2" />
    <circle cx="9" cy="17" r="2" />
  </svg>
)

export const CameraIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M4 8h3.5L9 5.5h6L16.5 8H20v11H4z" />
    <circle cx="12" cy="13.5" r="3.25" />
  </svg>
)

export const DownloadIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19.5h14" />
  </svg>
)

export const LogoutIcon = (p: IconProps) => (
  <svg {...base(p)}>
    <path d="M14 4.5H5.5v15H14M10 12h10M16.5 8.5L20 12l-3.5 3.5" />
  </svg>
)

/** The brand mark: four strokes and a cross-stroke, the way a tally is kept on paper. */
export const TallyMark = ({ size = 24, ...rest }: IconProps) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth={2.2}
    strokeLinecap="round"
    aria-hidden
    focusable={false}
    {...rest}
  >
    <path d="M5 4.5v15M9.5 4.2v15.4M14 4.6v14.8M18.5 4.3v15.2" />
    <path d="M2.5 16.5L21.5 7.5" />
  </svg>
)
