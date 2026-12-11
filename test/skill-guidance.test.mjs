import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const SKILL = readFileSync(join(ROOT, 'skills', 'excalidraw-design', 'SKILL.md'), 'utf8')
const INDEX = readFileSync(join(ROOT, 'index.js'), 'utf8')

/** Join the plain string-literal concatenation inside a `skillMeta` field. */
const metaField = (field) => {
  const start = INDEX.indexOf(`const skillMeta = {`)
  assert.ok(start > 0, 'skillMeta must exist in index.js')
  const block = INDEX.slice(start, INDEX.indexOf('invocation:', start))
  const lineStart = block.indexOf(`${field}:`)
  assert.ok(lineStart > 0, `skillMeta.${field} must exist`)
  // The field may be a multi-line string concatenation, so end at the next key.
  const nextKey = block.slice(lineStart).search(/\n {6}[a-zA-Z]+:/)
  const lineEnd = nextKey === -1 ? block.length : lineStart + nextKey
  const line = block.slice(lineStart, lineEnd)
  const fragments = [...line.matchAll(/'((?:[^'\\]|\\.)*)'/g)].map(match => match[1])
  assert.ok(fragments.length > 0, `skillMeta.${field} must be a string literal`)
  return fragments.join('')
}

const frontmatterField = (field) => {
  const frontmatter = SKILL.split(/^---$/m)[1] ?? ''
  const line = frontmatter.split('\n').find(entry => entry.startsWith(`${field}:`))
  assert.ok(line, `SKILL.md frontmatter must declare ${field}`)
  return line.slice(field.length + 1).trim()
}

// The catalog metadata is built in index.js, but the skill body lives in SKILL.md.
// If the two drift, the skill either stops triggering or describes an interface it
// no longer has, so keep them byte-identical.
test('the registered description matches the skill frontmatter', () => {
  assert.equal(metaField('description'), frontmatterField('description'))
})

test('the registered whenToUse matches the skill frontmatter', () => {
  assert.equal(metaField('whenToUse'), frontmatterField('whenToUse'))
})

test('the skill names every generation mode so none is guessed', () => {
  for (const mode of ['`single`', '`svg_layering`', '`inpaint`', '`upscale`', '`decompose`', '`segment`']) {
    assert.ok(SKILL.includes(mode), `SKILL.md must document ${mode}`)
  }
  // The decision table is the part that prevents picking decompose for a photo.
  assert.match(SKILL, /\| `mode` \| What the model does \| Use it when \| Failure if misused \|/)
})

test('the skill keeps the verified order: plate first, then segmentation', () => {
  const plate = SKILL.indexOf('Plate first, one call')
  const segment = SKILL.indexOf('Then one `segment` call per foreground object')
  assert.ok(plate > 0 && segment > plate, 'the recipe must state the plate before the cutouts')
  assert.match(SKILL, /original canvas position, scale, lighting, and edge detail/)
})

test('the skill records the observed failure so it is not repeated silently', () => {
  assert.match(SKILL, /1\.45x|1\.45×/)
  assert.match(SKILL, /rotated/)
  // The verification section has to name the draw-order check first, because that
  // is the wrong first guess everyone makes.
  assert.match(SKILL, /almost never a draw-order bug/)
})

test('the skill warns about the placement payload ceiling', () => {
  assert.match(SKILL, /36 MB/)
  assert.match(SKILL, /exportDir/)
})
