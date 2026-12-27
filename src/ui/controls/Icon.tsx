import type { ReactNode } from "react";

const SHAPES = {
  search: (
    <>
      <circle cx="7" cy="7" r="4.5" />
      <path d="M10.5 10.5 14 14" />
    </>
  ),
  zoom: <path d="M4 2v12M12 2v12M6 8h4M6 8l1.5-1.5M6 8l1.5 1.5M10 8 8.5 6.5M10 8 8.5 9.5" />,
  list: <path d="M2 4h2M6 4h8M2 8h2M6 8h8M2 12h2M6 12h8" />,
  lanes: <path d="M2 5l3-3 4 2 5-2M2 8.5h12M2 14l4-2 4 1 4-2" />,
  undo: <path d="M6 3 2.5 6.5 6 10M3 6.5h6.5a3.5 3.5 0 0 1 0 7H6" />,
  redo: <path d="M10 3l3.5 3.5L10 10M13 6.5H6.5a3.5 3.5 0 0 0 0 7H10" />,
  export: <path d="M8 2v8M5 7l3 3 3-3M2.5 11v3h11v-3" />,
  help: <path d="M1.5 4h13v8h-13zM4 6.5h1M7.5 6.5h1M11 6.5h1M5 9.5h6" />,
  theme: (
    <>
      <circle cx="8" cy="8" r="5.5" />
      <path d="M8 2.5a5.5 5.5 0 0 1 0 11z" fill="currentColor" />
    </>
  ),
  backward: <path d="M8 3 3 8l5 5M13 3 8 8l5 5" />,
  forward: <path d="M8 3l5 5-5 5M3 3l5 5-5 5" />,
  now: <path d="M2 8h8M7 4.5 10.5 8 7 11.5M13 3v10" />,
  auto: <path d="M13.5 8A5.5 5.5 0 1 1 11.5 3.7M11.5 1v3h-3" />,
  shown: (
    <>
      <path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8z" />
      <circle cx="8" cy="8" r="2" />
    </>
  ),
  hidden: <path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8zM2.5 13.5l11-11" />,
  table: <path d="M2 3h12v10H2zM2 6.5h12M2 9.75h12M6.5 3v10" />,
  remove: <path d="M3.5 3.5l9 9M12.5 3.5l-9 9" />,
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof SHAPES;

export const Icon = ({ name }: { readonly name: IconName }) => (
  <svg className="icon" viewBox="0 0 16 16" aria-hidden="true">
    {SHAPES[name]}
  </svg>
);
