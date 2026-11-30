// The first nine are Chromium's tab group colors from
// chrome/browser/ui/color/tab_group_color_ids.h, in the order of Chrome's group color picker.
// The rest extend the set in the same manner: a saturated light-mode tone and a pale dark-mode one.
const tabGroupColors: readonly (readonly [light: string, dark: string])[] = [
  ['#436bd7', '#a8bcff'], // Blue
  ['#9d39f3', '#cb93ff'], // Purple
  ['#c809a8', '#ff96de'], // Pink
  ['#db1b2b', '#ff928b'], // Red
  ['#ff9436', '#ffb379'], // Orange
  ['#ffd036', '#ffdd7a'], // Yellow
  ['#188129', '#87eb84'], // Green
  ['#007b83', '#88e3eb'], // Cyan
  ['#5f6369', '#dfe2e9'], // Grey
  ['#4f46c8', '#b3adff'], // Indigo
  ['#4f7a00', '#c0e36a'], // Lime
  ['#8e2443', '#f0a3b8'], // Wine
  ['#0872ae', '#8fd0ff'], // Sky
  ['#8a5a2e', '#e3b68c'], // Brown
  ['#087a54', '#7fe3b8'], // Emerald
  ['#c4482c', '#ffa08a'], // Coral
  ['#4f6b8a', '#b5c6db'], // Slate
  ['#7e3a8f', '#dba6ec'], // Plum
  ['#7c7a12', '#dcd77f'], // Olive
  ['#b8860b', '#f5cf6b'], // Gold
]

// Light-mode yellow is too pale for a 2px line on a light frame. Chrome outlines it with this
// (kTabGroupYellowOutlineLightMode).
const yellowOutline = '#eaab00'

const paleInk = '#fff'
// Google Grey 900, the dark ink Chrome uses on light group colors.
const deepInk = '#202124'

function pair(index: number): readonly [string, string] {
  const count = tabGroupColors.length
  return tabGroupColors[((index % count) + count) % count]!
}

/** Chromium's GetColorWithMaxContrast: white on a color whose luma is under half, the dark ink otherwise. */
function inkOn(hex: string): string {
  const [red, green, blue] = [1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16)) as [number, number, number]
  return 0.299 * red + 0.587 * green + 0.114 * blue < 128 ? paleInk : deepInk
}

/** A group's fill color; past the last one, the palette starts over. */
export function workspaceColor(index: number): string {
  const [light, dark] = pair(index)
  return `light-dark(${light}, ${dark})`
}

/** The color of a group's line and of the outline of its selected tab. */
export function workspaceLine(index: number): string {
  const [light, dark] = pair(index)
  return `light-dark(${light === '#ffd036' ? yellowOutline : light}, ${dark})`
}

/** The text color for a label filled with `workspaceColor(index)`. */
export function workspaceInk(index: number): string {
  const [light, dark] = pair(index)
  return `light-dark(${inkOn(light)}, ${inkOn(dark)})`
}
