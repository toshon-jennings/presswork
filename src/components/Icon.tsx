import type { SVGProps } from "react";

export type IconName =
  | "logo"
  | "undo"
  | "redo"
  | "save"
  | "folder"
  | "download"
  | "upload"
  | "file"
  | "image"
  | "text"
  | "shapes"
  | "bold"
  | "italic"
  | "underline"
  | "alignLeft"
  | "alignCenter"
  | "alignRight"
  | "alignJustify"
  | "bullet"
  | "columns"
  | "lineHeight"
  | "palette"
  | "fill"
  | "border"
  | "shadow"
  | "front"
  | "back"
  | "align"
  | "duplicate"
  | "trash"
  | "zoomIn"
  | "zoomOut"
  | "grid"
  | "ruler"
  | "pages"
  | "plus"
  | "chevronDown"
  | "chevronRight"
  | "close"
  | "check"
  | "rotate"
  | "lock"
  | "unlock"
  | "pdf"
  | "png"
  | "sparkles"
  | "arrowRight"
  | "corner"
  | "letter"
  | "pub"
  | "layers"
  | "search"
  | "sun"
  | "moon"
  | "minimize"
  | "maximize"
  | "power"
  | "register";

interface Props extends SVGProps<SVGSVGElement> {
  name: IconName;
  size?: number;
}

const paths: Record<IconName, React.ReactNode> = {
  // The letterpress colophon: a Didone P on a plate with a clipped-corner
  // frame and a shallow deboss. Drawn in the 64-unit grid of favicon.svg.
  logo: (
    <g transform="scale(0.375)">
      <path
        d="M12.5 6.5H51.5L57.5 12.5V51.5L51.5 57.5H12.5L6.5 51.5V12.5Z"
        fill="none"
        stroke="currentColor"
        strokeWidth={1.6}
        opacity={0.55}
      />
      <g transform="translate(5.85 7.85) scale(0.78)" opacity={0.5}>
        <path
          fill="#7e2f0d"
          stroke="none"
          fillRule="evenodd"
          d="M14 11H30H41.5C49.5 11 54.5 16.5 54.5 24C54.5 31.5 49.5 37 41.5 37H31V47H37V52H14V47H21V16H14V11ZM31 17V31H40C44 31 46.5 28 46.5 24C46.5 20 44 17 40 17H31Z"
        />
      </g>
      <g transform="translate(5.3 7.3) scale(0.78)">
        <path
          fill="currentColor"
          stroke="none"
          fillRule="evenodd"
          d="M14 11H30H41.5C49.5 11 54.5 16.5 54.5 24C54.5 31.5 49.5 37 41.5 37H31V47H37V52H14V47H21V16H14V11ZM31 17V31H40C44 31 46.5 28 46.5 24C46.5 20 44 17 40 17H31Z"
        />
      </g>
    </g>
  ),
  undo: <path d="M9 14 4 9l5-5M4 9h9a6 6 0 0 1 0 12H8" />,
  redo: <path d="m15 14 5-5-5-5m5 5h-9a6 6 0 0 0 0 12h5" />,
  save: (
    <>
      <path d="M5 3h11l3 3v15H5z" />
      <path d="M8 3v6h7V3M8 21v-6h8v6" />
    </>
  ),
  folder: <path d="M3 7a1 1 0 0 1 1-1h5l2 2h8a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z" />,
  download: <path d="M12 3v12m0 0 4-4m-4 4-4-4M4 17v3h16v-3" />,
  upload: <path d="M12 16V4m0 0 4 4m-4-4L8 8M4 17v3h16v-3" />,
  file: (
    <>
      <path d="M6 3h8l4 4v14H6z" />
      <path d="M14 3v5h4" />
    </>
  ),
  image: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="1.5" />
      <circle cx="8.5" cy="9.5" r="1.6" />
      <path d="m3 17 5-5 4 4 3-3 6 6" />
    </>
  ),
  text: <path d="M5 5h14M12 5v15M8 20h8" />,
  shapes: (
    <>
      <rect x="3" y="3" width="8" height="8" rx="1" />
      <circle cx="17" cy="17" r="4" />
      <path d="m14 4 4 7h-8z" />
    </>
  ),
  bold: <path d="M7 4h6a4 4 0 0 1 0 8H7zm0 8h7a4 4 0 0 1 0 8H7z" />,
  italic: <path d="M15 4h4M9 20h4M14 4 10 20" />,
  underline: <path d="M7 4v7a5 5 0 0 0 10 0V4M5 21h14" />,
  alignLeft: <path d="M4 6h16M4 10h10M4 14h16M4 18h10" />,
  alignCenter: <path d="M4 6h16M7 10h10M4 14h16M7 18h10" />,
  alignRight: <path d="M4 6h16M10 10h10M4 14h16M10 18h10" />,
  alignJustify: <path d="M4 6h16M4 10h16M4 14h16M4 18h16" />,
  bullet: (
    <>
      <path d="M9 6h11M9 12h11M9 18h11" />
      <circle cx="4.5" cy="6" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="4.5" cy="12" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="4.5" cy="18" r="1.2" fill="currentColor" stroke="none" />
    </>
  ),
  columns: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="1" />
      <path d="M12 4v16" />
    </>
  ),
  lineHeight: <path d="M3 5h4m-4 14h4M5 5v14M11 7h10M11 12h10M11 17h10" />,
  palette: (
    <>
      <path d="M12 3a9 9 0 1 0 0 18c1.5 0 2-1 1.4-2-.8-1.4.2-2.5 1.7-2.5H17a4 4 0 0 0 4-4A9 9 0 0 0 12 3z" />
      <circle cx="7.5" cy="10" r="1" fill="currentColor" />
      <circle cx="10" cy="6.8" r="1" fill="currentColor" />
      <circle cx="14.5" cy="7" r="1" fill="currentColor" />
    </>
  ),
  fill: (
    <>
      <path d="m4 13 7-8 7 7-7 7z" />
      <path d="M4 13h14M19 16c1.3 1.8 2 2.9 2 3.7a2 2 0 1 1-4 0c0-.8.7-1.9 2-3.7z" />
    </>
  ),
  border: (
    <>
      <rect x="4" y="4" width="16" height="16" rx="1" strokeDasharray="2.5 2.5" />
      <rect x="8" y="8" width="8" height="8" rx="0.5" />
    </>
  ),
  shadow: (
    <>
      <rect x="4" y="4" width="12" height="12" rx="1" />
      <path d="M8 20h12V8" strokeDasharray="2 2" />
    </>
  ),
  front: (
    <>
      <rect x="3" y="3" width="12" height="12" rx="1" fill="currentColor" fillOpacity="0.15" />
      <rect x="9" y="9" width="12" height="12" rx="1" />
    </>
  ),
  back: (
    <>
      <rect x="3" y="3" width="12" height="12" rx="1" />
      <rect x="9" y="9" width="12" height="12" rx="1" fill="currentColor" fillOpacity="0.15" />
    </>
  ),
  align: (
    <>
      <path d="M4 4v16M9 7h9v5H9zM9 15h6v4H9z" />
    </>
  ),
  duplicate: (
    <>
      <rect x="8" y="8" width="12" height="12" rx="1" />
      <path d="M16 8V4H4v12h4" />
    </>
  ),
  trash: <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" />,
  zoomIn: (
    <>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m15.5 15.5 5 5M10.5 7.5v6M7.5 10.5h6" />
    </>
  ),
  zoomOut: (
    <>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m15.5 15.5 5 5M7.5 10.5h6" />
    </>
  ),
  grid: <path d="M3 3h18v18H3zM3 9h18M3 15h18M9 3v18M15 3v18" />,
  ruler: (
    <>
      <path d="m3 15 12-12 6 6-12 12z" />
      <path d="M7 11l2 2M10 8l2 2M12 5l2 2M4 14l2 2" />
    </>
  ),
  pages: (
    <>
      <rect x="3" y="6" width="8" height="14" rx="1" />
      <rect x="13" y="3" width="8" height="14" rx="1" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  chevronDown: <path d="m6 9 6 6 6-6" />,
  chevronRight: <path d="m9 6 6 6-6 6" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  check: <path d="m4 12 5 5L20 6" />,
  rotate: <path d="M20 8V3l-2 2a9 9 0 1 0 2.5 8M20 3h-5" />,
  lock: (
    <>
      <rect x="4" y="10" width="16" height="11" rx="1.5" />
      <path d="M8 10V7a4 4 0 0 1 8 0v3" />
    </>
  ),
  unlock: (
    <>
      <rect x="4" y="10" width="16" height="11" rx="1.5" />
      <path d="M8 10V7a4 4 0 0 1 7.5-2" />
    </>
  ),
  pdf: (
    <>
      <path d="M6 3h8l4 4v14H6zM14 3v5h4" />
      <path d="M8 16h8M8 12h4" />
    </>
  ),
  png: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="1.5" />
      <path d="m6 16 4-4 3 3 3-3 4 4" />
      <circle cx="8" cy="8.5" r="1.3" />
    </>
  ),
  sparkles: (
    <>
      <path d="M12 3l1.6 5.4L19 10l-5.4 1.6L12 17l-1.6-5.4L5 10l5.4-1.6z" />
      <path d="M18.5 16.5l.7 2.3 2.3.7-2.3.7-.7 2.3-.7-2.3-2.3-.7 2.3-.7z" />
    </>
  ),
  arrowRight: <path d="M4 12h16m0 0-6-6m6 6-6 6" />,
  corner: <path d="M4 20V4h16" />,
  letter: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="1.5" />
      <path d="m3 7 9 6 9-6" />
    </>
  ),
  pub: (
    <>
      <path d="M6 3h8l4 4v14H6z" />
      <path d="M9 12h4a2 2 0 0 1 0 4H9v-4zm0 0V9h3a1.5 1.5 0 0 1 0 3H9" />
    </>
  ),
  minimize: <path d="M5 19h14" />,
  maximize: <path d="M4 5h16v15H4zM4 8h16" />,
  power: <path d="M12 3v9M7 6a8 8 0 1 0 10 0" />,
  register: <path d="M12 2v20M2 12h20M12 6a6 6 0 1 0 0 12 6 6 0 0 0 0-12z" />,
  layers: <path d="m12 3 9 5-9 5-9-5zM3 13l9 5 9-5M3 17l9 5 9-5" />,
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="m15.5 15.5 5 5" />
    </>
  ),
  sun: (
    <>
      <circle cx="12" cy="12" r="4.2" />
      <path d="M12 2.5v2M12 19.5v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M2.5 12h2M19.5 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4" />
    </>
  ),
  moon: <path d="M20.5 14.6A8.6 8.6 0 0 1 9.4 3.5a8.6 8.6 0 1 0 11.1 11.1z" />,
};

export function Icon({ name, size = 20, ...rest }: Props) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.6}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
    >
      {paths[name]}
    </svg>
  );
}
