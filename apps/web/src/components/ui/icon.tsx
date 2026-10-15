import type { SVGProps } from "react";

const paths = {
  chat: "M20 11.5a7.5 7.5 0 0 1-7.5 7.5H5l-3 3V11.5A7.5 7.5 0 0 1 9.5 4h3A7.5 7.5 0 0 1 20 11.5ZM7 10h8M7 14h5",
  document: "M14 3H5v18h14V8l-5-5ZM14 3v5h5M8 12h8M8 16h6",
  notes: "M5 3h14v18H5zM3 7h4M3 12h4M3 17h4M10 8h5M10 12h5M10 16h3",
  tasks: "M9 5h11M9 12h11M9 19h11M2 5l1.5 1.5L6 3M2 12l1.5 1.5L6 10M3 19h2",
  goals: "M12 3a9 9 0 1 0 9 9M12 7a5 5 0 1 0 5 5M12 12l8-8M16 4h4v4",
  reminders: "M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9ZM10 21h4",
  plus: "M12 5v14M5 12h14",
  arrow: "M12 19V5M6 11l6-6 6 6",
  right: "M5 12h14M13 6l6 6-6 6",
  close: "m6 6 12 12M18 6 6 18",
  menu: "M4 6h16M4 12h16M4 18h16",
  trash: "M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7",
  attach: "m8 13 7-7a3 3 0 0 1 4 4l-9 9a5 5 0 0 1-7-7L13 2M7 14l7-7",
  check: "m5 12 4 4L19 6",
  edit: "m14 5 5 5M4 20l5-1L21 7l-5-5L4 14v6Z",
  calendar: "M4 5h16v16H4zM8 3v4M16 3v4M4 10h16",
  return: "M9 4 4 9l5 5M4 9h10a6 6 0 0 1 0 12",
} as const;

export type IconName = keyof typeof paths;

export function Icon({
  name,
  size = 18,
  ...props
}: SVGProps<SVGSVGElement> & { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      <path d={paths[name]} />
    </svg>
  );
}
