import { withVars } from "../internal/cx.ts"
import { UiStyles } from "../styles/index.tsx"

export interface SpinnerProps {
  readonly size?: number | undefined
  /** Announced to assistive technologies; omit when a parent already says it is busy. */
  readonly label?: string | undefined
}

/** Circular activity indicator in the current text color. */
export const Spinner = ({ size = 16, label }: SpinnerProps) => (
  <>
    <UiStyles />
    <svg
      className="cgm-spinner"
      style={withVars({ "--_sp-size": `${size}px` })}
      viewBox="0 0 20 20"
      fill="none"
      role={label === undefined ? undefined : "status"}
      aria-label={label}
      aria-hidden={label === undefined ? true : undefined}
    >
      <circle cx="10" cy="10" r="7.5" stroke="currentColor" strokeOpacity="0.2" strokeWidth="2" />
      <path
        d="M17.5 10A7.5 7.5 0 0 0 10 2.5"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  </>
)
