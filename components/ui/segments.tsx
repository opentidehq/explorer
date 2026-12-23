import type { ReactNode } from "react";

export interface Segment<T extends string> {
  value: T;
  label: string;
  count?: number;
  /** A colour swatch or an icon before the label. */
  mark?: ReactNode;
}

/** One choice of a few, all in sight: which matrix, which findings. */
export function Segments<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: ReadonlyArray<Segment<T>>;
  onChange: (value: T) => void;
}) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          onClick={() => onChange(option.value)}
        >
          {option.mark}
          {option.label}
          {option.count === undefined ? null : (
            <span className="n">{option.count}</span>
          )}
        </button>
      ))}
    </div>
  );
}

/** A view's own search box: `/` focuses it, Escape empties it, then leaves it. */
export function FilterBox({
  label,
  placeholder,
  value,
  onChange,
}: {
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <input
      type="search"
      className="input wv-filter"
      data-search=""
      aria-label={label}
      placeholder={placeholder}
      autoComplete="off"
      spellCheck={false}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        if (value) onChange("");
        else event.currentTarget.blur();
      }}
    />
  );
}
