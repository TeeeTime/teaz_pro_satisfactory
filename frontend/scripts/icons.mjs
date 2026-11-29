#!/usr/bin/env node
// Downloads item and building icons from the Satisfactory Wiki
// (https://satisfactory.wiki.gg, images CC BY-NC-SA 4.0) into public/icons/,
// named by class name (Desc_IronIngot_C.png). Only fetches missing files.
//
//   npm run icons            # after `npm run gamedata`
//   npm run icons -- --force # re-download everything
//
// Wiki file names follow the display name ("Iron Ingot" -> File:Iron_Ingot.png);
// NAME_OVERRIDES covers the ones that don't.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const data = JSON.parse(readFileSync(join(root, 'src', 'data', 'gamedata.json'), 'utf8'))
const dir = join(root, 'public', 'icons')
const force = process.argv.includes('--force')
const API = 'https://satisfactory.wiki.gg/api.php'
const UA = 'teaz-satisfactory-planner/1.0 (icon download script)'
const SIZE = 64

const NAME_OVERRIDES = {}

mkdirSync(dir, { recursive: true })
const wanted = [
  ...Object.entries(data.items).map(([id, i]) => [id, i.name]),
  ...Object.entries(data.buildings).map(([id, b]) => [id, b.name]),
]
  .map(([id, name]) => ({ id, file: `File:${NAME_OVERRIDES[id] ?? name}.png` }))
  .filter(({ id }) => force || !existsSync(join(dir, `${id}.png`)))

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
const missing = []
for (let i = 0; i < wanted.length; i += 40) {
  const batch = wanted.slice(i, i + 40)
  const url = new URL(API)
  url.search = new URLSearchParams({
    action: 'query',
    format: 'json',
    prop: 'imageinfo',
    iiprop: 'url',
    iiurlwidth: String(SIZE),
    titles: batch.map((b) => b.file).join('|'),
  })
  const res = await (await fetch(url, { headers: { 'User-Agent': UA } })).json()
  // Titles come back normalized ("File:Iron_Ingot.png" -> "File:Iron Ingot.png").
  const norm = new Map((res.query.normalized ?? []).map((n) => [n.from, n.to]))
  const pages = new Map(Object.values(res.query.pages).map((p) => [p.title, p]))
  for (const { id, file } of batch) {
    const page = pages.get(norm.get(file) ?? file)
    const src = page?.imageinfo?.[0]?.thumburl ?? page?.imageinfo?.[0]?.url
    if (!src) {
      missing.push(`${id} (${file})`)
      continue
    }
    const img = await fetch(src, { headers: { 'User-Agent': UA } })
    writeFileSync(join(dir, `${id}.png`), Buffer.from(await img.arrayBuffer()))
    await sleep(50)
  }
}

console.log(`Downloaded ${wanted.length - missing.length} icons to ${dir}.`)
if (missing.length) console.log(`Not found on the wiki (add to NAME_OVERRIDES):\n  ${missing.join('\n  ')}`)
