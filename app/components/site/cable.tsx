// A 3-core flex cut through: brown live, blue neutral, green-and-yellow earth,
// each a bundle of copper strands. The home page's one drawing.

const CORES = [
  { angle: -90, fill: "var(--color-wire-brown)" },
  { angle: 30, fill: "var(--color-wire-blue)" },
  { angle: 150, fill: "url(#lhl-earth)" },
];

const STRANDS = [{ x: 0, y: 0 }, ...Array.from({ length: 6 }, (_, i) => ({ x: Math.cos((i * Math.PI) / 3) * 25, y: Math.sin((i * Math.PI) / 3) * 25 }))];

export function CableSection({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 400 400" className={className} aria-hidden="true">
      <defs>
        <pattern id="lhl-earth" width="26" height="26" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
          <rect width="26" height="26" fill="var(--color-wire-earth)" />
          <rect width="11" height="26" fill="var(--color-wire-yellow)" />
        </pattern>
        <radialGradient id="lhl-copper" cx="40%" cy="35%" r="70%">
          <stop offset="0%" stopColor="#f2b27a" />
          <stop offset="100%" stopColor="var(--color-copper)" />
        </radialGradient>
      </defs>
      {/* Sheath and filler */}
      <circle cx="200" cy="200" r="186" fill="#ffffff" />
      <circle cx="200" cy="200" r="160" fill="#e9eef7" />
      <g className="lhl-cable-cores">
        {CORES.map(({ angle, fill }) => {
          const cx = 200 + Math.cos((angle * Math.PI) / 180) * 76;
          const cy = 200 + Math.sin((angle * Math.PI) / 180) * 76;
          return (
            <g key={angle} transform={`translate(${cx} ${cy})`}>
              <circle r="64" fill={fill} />
              <circle r="40" fill="#f6efe6" />
              {STRANDS.map((s, i) => (
                <circle key={i} cx={s.x} cy={s.y} r="12.5" fill="url(#lhl-copper)" stroke="#a8602b" strokeWidth="1.5" />
              ))}
            </g>
          );
        })}
      </g>
    </svg>
  );
}
