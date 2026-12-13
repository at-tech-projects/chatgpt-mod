const paths = {
  search: "M16 16l5 5M18 10.5a7.5 7.5 0 1 1-15 0 7.5 7.5 0 1 1 15 0",
  menu: "M3 6h18M3 12h18M3 18h18",
  close: "m6 6 12 12M6 18 18 6",
  theme: "M12 3a9 9 0 1 0 9 9 7 7 0 0 1-9-9Z",
  sun: "M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1",
  arrow: "M4 12h16m-6-6 6 6-6 6",
  copy: "M9 10a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H10a1 1 0 0 1-1-1zM15 5V4a1 1 0 0 0-1-1H4a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h1",
  book: "M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14",
  plugins: "M3 4h6a3 3 0 1 1 6 0h5v5a3 3 0 1 0 0 6v5h-6a3 3 0 1 0-6 0H3v-6a3 3 0 1 0 0-6Z",
  code: "m7 7-5 5 5 5m10-10 5 5-5 5M14 4l-4 16",
  layers: "m2 8 10-5 10 5-10 5ZM2 12l10 5 10-5M2 16l10 5 10-5",
  file: "M5 3h10l4 4v14H5zM14 3v5h5m-10 4h6m-6 4h5",
  home: "m3 10 9-7 9 7v10h-6v-6H9v6H3z",
  test: "m4 12 5 5L20 6",
  external: "M6 18 18 6M7 6h11v11",
}

export const Icon = ({ name }: { name: keyof typeof paths }) => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.7"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d={paths[name]} />
  </svg>
)

export const Logo = () => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    width="32"
    height="32"
    viewBox="0 0 32 32"
    fill="none"
    aria-hidden="true"
  >
    <path fill="currentColor" d="M7 2h18a5 5 0 0 1 5 5v14l-9 9H7a5 5 0 0 1-5-5V7a5 5 0 0 1 5-5" />
    <path
      stroke="var(--bg, #fff)"
      strokeWidth="2.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      d="m9 10 5 5-5 5m7 0h6"
    />
  </svg>
)

const plate = "M57 64Q46 58 57 52L143 9Q152 5 161 9L247 52Q258 58 247 64L161 107Q152 111 143 107Z"
export const Diagram = () => (
  <svg className="diagram" viewBox="0 0 304 220" fill="none" aria-hidden="true">
    <defs>
      <pattern id="grid" width="18" height="9" patternUnits="userSpaceOnUse">
        <circle cx="1" cy="1" r=".9" fill="currentColor" />
        <circle cx="10" cy="5.5" r=".9" fill="currentColor" />
      </pattern>
      <linearGradient id="glass" x2="0.8" y2="1">
        <stop stopColor="var(--bg)" />
        <stop offset="1" stopColor="var(--tint)" />
      </linearGradient>
      <linearGradient id="blue" x2=".92" y2=".3">
        <stop stopColor="#79bcff" />
        <stop offset="1" stopColor="#2467ed" />
      </linearGradient>
    </defs>
    <path fill="url(#grid)" opacity=".26" d="M0 22h304v178H0z" />
    <path
      d="M24 153 152 217 280 153M21 88l131-66 132 66"
      stroke="var(--line)"
      strokeDasharray="3 4"
    />
    {[90, 50, 10].map((y, i) => (
      <g
        key={y}
        transform={`translate(0 ${String(y)})`}
        stroke={i === 1 ? "#1964df" : "var(--wire)"}
      >
        <path
          d="M51.5 58v10q0 3 5.5 6l86 43q9 4 18 0l86-43q5.5-3 5.5-6V58"
          fill={i === 1 ? "#205ce4" : "var(--tint)"}
        />
        <path d={plate} fill={i === 1 ? "url(#blue)" : "url(#glass)"} />
        <path d="M152 109v10" opacity=".65" />
        <circle cx="220" cy="83" r="1.6" stroke="none" fill="var(--wire)" />
      </g>
    ))}
    <path
      d="m143 49 1 18-35 1m33 12 30 15"
      stroke="var(--accent)"
      strokeWidth="6"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <path d="M52 82v29m200-29v29M52 119v21m200-21v21" stroke="var(--wire)" strokeDasharray="2 3" />
  </svg>
)
