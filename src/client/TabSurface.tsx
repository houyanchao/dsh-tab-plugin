import css from './tabs.module.css'

// The concave foot meets the straight rail at the bottom and the CSS border at the top.
// The fixed-size SVG keeps the same radius at desktop and touch tab heights.
function Shoulder({ grouped }: { grouped: boolean }) {
  const width = grouped ? 14 : 10
  const height = grouped ? 12 : 10
  // A short level run lets a group rail end horizontally after the 10px arc.
  const curve = grouped ? 'M1 11 H3 A10 10 0 0 0 13 1 V0' : 'M0 9.5 A8.5 8.5 0 0 0 8.5 1 V0'
  return <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} focusable="false">
    <path d={`${curve} H${width} V${height} H0 Z`} fill="var(--tabs-page)" />
    <path d={curve} fill="none" stroke="var(--tab-outline)" strokeWidth="var(--tab-outline-width)" strokeLinecap="round" />
  </svg>
}

export function TabSurface({ grouped }: { grouped: boolean }) {
  return <span className={css.surface} aria-hidden="true">
    <Shoulder grouped={grouped} /><span className={css.surfaceCenter} /><Shoulder grouped={grouped} />
  </span>
}
