/** The explorer's few icons, as on opentide.org (components/site/icons.tsx there). */

function Stroke({ d, size = 18 }: { d: string; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={d} />
    </svg>
  );
}

export const SearchIcon = () => (
  <Stroke d="M18 11a7 7 0 1 1-14 0 7 7 0 0 1 14 0ZM20 20l-3.8-3.8" />
);
export const PreviousIcon = () => <Stroke size={20} d="m14 6-6 6 6 6" />;
export const NextIcon = () => <Stroke size={20} d="m10 6 6 6-6 6" />;
export const DownIcon = () => <Stroke size={14} d="m6 9 6 6 6-6" />;
export const UpIcon = () => <Stroke size={14} d="m6 15 6-6 6 6" />;
export const CloseIcon = ({ size = 18 }: { size?: number }) => (
  <Stroke size={size} d="M6 6l12 12M18 6 6 18" />
);
export const CheckIcon = () => (
  <Stroke size={14} d="m5 12.500 4.500 4.500L19 7.500" />
);
export const ListIcon = () => <Stroke d="M4 6h16M4 12h16M4 18h16" />;
export const MapIcon = () => (
  <Stroke d="M8 8a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0ZM20 6a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM18 16.500a3.500 3.500 0 1 1-7 0 3.500 3.500 0 0 1 7 0Z" />
);
/** Rows and columns: the matrix. */
export const MatrixIcon = () => (
  <Stroke d="M4 5h16v14H4ZM4 10h16M9.300 5v14M14.700 5v14" />
);
export const ExportIcon = () => (
  <Stroke size={16} d="M12 4v11M7.500 10.500 12 15l4.500-4.500M5 20h14" />
);
export const FilterIcon = () => (
  <Stroke size={16} d="M4 7h16M7 12h10M10 17h4" />
);
export const DisplayIcon = () => (
  <Stroke
    size={16}
    d="M4 8h9M17 8h3M4 16h3M11 16h9M13 8a2 2 0 1 0 4 0 2 2 0 1 0-4 0M7 16a2 2 0 1 0 4 0 2 2 0 1 0-4 0"
  />
);
export const PlusIcon = () => <Stroke size={16} d="M12 5v14M5 12h14" />;
export const MinusIcon = () => <Stroke size={16} d="M5 12h14" />;
export const FitIcon = () => (
  <Stroke size={16} d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" />
);
export const SwapIcon = () => <Stroke size={16} d="M4 8h15l-4-4M20 16H5l4 4" />;
/** One thing leads to the next: the graph. */
export const GraphIcon = () => (
  <Stroke d="M9 6.500a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0ZM20 6.500a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0ZM14.500 17.500a2.500 2.500 0 1 1-5 0 2.500 2.500 0 0 1 5 0ZM9 6.500h6M7.700 8.700l3 6.500M16.300 8.700l-3 6.500" />
);
export const LinkIcon = () => (
  <Stroke d="M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.700-5.700l-1.300 1.300M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.700 5.700l1.300-1.300" />
);
/** Beside a link that leaves the explorer. */
export const OutIcon = () => (
  <svg width="11" height="11" viewBox="0 0 12 12" aria-hidden="true">
    <path
      d="M3 9l6-6M4 3h5v5"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
    />
  </svg>
);

/** opentide's mark: `disc` and `waves` take their colours from the header. */
export const Mark = () => (
  <svg viewBox="0 0 100 100" aria-hidden="true">
    <circle className="disc" cx="50" cy="50" r="50" />
    <svg x="11" y="11" width="78" height="78" viewBox="0 -960 960 960">
      <path className="waves" d={WAVES} />
    </svg>
  </svg>
);

const WAVES =
  "M80-120v-80q38 0 68-14.5t65-40.5q30 25 65.5 39.5T347-201q33 0 69-14t65-40q32 28 66 41t68 13q33 0 64.5-13t69.5-41q39 30 69 42.5t62 12.5v80q-35 0-67.5-9.5T749-157q-32 20-66.5 28.5T615-120q-33 0-67.5-8.5T481-157q-29 19-64 28t-70 9q-34 0-68-9t-66-28q-31 18-64.5 27.5T80-120Zm0-180v-80q0-97 37.5-181T220-707q65-62 152.5-97.5T560-840q33 0 65.5 3.5T684-827q-21 32-32.5 67.5T640-693q0 55 39 94t94 39h107v80H773q-89 0-151-62t-62-151q0-14 2-29.5t6-30.5q-74 18-121 76.5T400-540q0 36 11.5 68.5T444-410q8-5 17-11.5t19-13.5q29 26 67 40t68 14q30 0 67-14.5t67-39.5q32 24 63.5 39.5T880-380v80q-35 0-67.5-9.5T749-337q-32 20-65 28.5t-69 8.5q-36 0-72-10t-62-27q-31 19-65 27.5t-69 9.5q-35 1-69-9t-65-28q-31 18-64.5 27.5T80-300Zm265-81h10q5 0 10-1-22-35-33.5-75T320-540q0-81 37-146.5T460-794v44q-62 16-114.5 48.5t-92 78.5Q214-577 190-520.5T161-400q15-9 26-16t26-19q37 27 67 40.5t65 13.5Zm-75-168Z";
