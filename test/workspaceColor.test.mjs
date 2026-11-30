import assert from 'node:assert/strict'
import { test } from 'node:test'
import { workspaceColor, workspaceInk, workspaceLine } from '../src/client/workspaceColor.ts'

const pairOf = value => /^light-dark\((#[\da-f]{3,6}), (#[\da-f]{3,6})\)$/i.exec(value)?.slice(1)

test('groups take Chrome’s picker colors from left to right, then eleven more, twenty distinct in both themes', () => {
  // Blue, purple, pink, red, orange, yellow, green, cyan, grey.
  assert.deepEqual([...Array(9).keys()].map(slot => pairOf(workspaceColor(slot))?.[0]), [
    '#436bd7', '#9d39f3', '#c809a8', '#db1b2b', '#ff9436', '#ffd036', '#188129', '#007b83', '#5f6369',
  ])
  const lightColors = new Set()
  const darkColors = new Set()
  for (let slot = 0; slot < 20; slot++) {
    const pair = pairOf(workspaceColor(slot))
    assert.ok(pair, `Slot ${slot} is not a light/dark pair`)
    const [light, dark] = pair
    assert.notEqual(light, dark)
    assert.ok(!lightColors.has(light), `Repeated light color at slot ${slot}`)
    assert.ok(!darkColors.has(dark), `Repeated dark color at slot ${slot}`)
    lightColors.add(light)
    darkColors.add(dark)
  }
})

test('the palette starts over after the twentieth group', () => {
  for (let slot = 0; slot < 20; slot++) {
    for (const color of [workspaceColor, workspaceLine, workspaceInk]) {
      assert.equal(color(slot + 20), color(slot))
      assert.equal(color(slot + 40), color(slot))
    }
  }
})

test('lines use the fill color except light-mode yellow, which takes Chrome’s darker outline', () => {
  for (let slot = 0; slot < 20; slot++) {
    if (slot === 5) assert.equal(workspaceLine(slot), 'light-dark(#eaab00, #ffdd7a)')
    else assert.equal(workspaceLine(slot), workspaceColor(slot))
  }
})

test('label text keeps a readable contrast on every group color in both themes', () => {
  const expand = hex => hex.length === 4 ? '#' + [...hex.slice(1)].map(c => c + c).join('') : hex
  const luminance = hex => {
    const [r, g, b] = [1, 3, 5].map(at => parseInt(expand(hex).slice(at, at + 2), 16) / 255)
      .map(c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  const contrast = (a, b) => {
    const [dim, bright] = [luminance(a), luminance(b)].sort((x, y) => x - y)
    return (bright + 0.05) / (dim + 0.05)
  }
  for (let slot = 0; slot < 20; slot++) {
    const fills = pairOf(workspaceColor(slot))
    const inks = pairOf(workspaceInk(slot))
    for (const theme of [0, 1]) {
      const ratio = contrast(inks[theme], fills[theme])
      assert.ok(ratio >= 4.5, `Slot ${slot} theme ${theme} contrast ${ratio.toFixed(2)}`)
    }
  }
})
