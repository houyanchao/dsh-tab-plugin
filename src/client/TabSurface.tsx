import css from './tabs.module.css'

// Both ends use the same 1px outline. Only the straight span between them grows.
const shoulder = 'M0 31.5 A8.5 8.5 0 0 0 8.5 23 V9 A8.5 8.5 0 0 1 17 .5 H18'

function Shoulder() {
  return <svg width="18" height="32" viewBox="0 0 18 32" preserveAspectRatio="none" focusable="false">
    <path d={`${shoulder} V32 H0 Z`} fill="var(--tabs-page)" />
    <path d={shoulder} fill="none" stroke="var(--tabs-edge)" vectorEffect="non-scaling-stroke" />
  </svg>
}

export function TabSurface() {
  return <span className={css.surface} aria-hidden="true">
    <Shoulder /><span className={css.surfaceCenter} /><Shoulder />
  </span>
}
