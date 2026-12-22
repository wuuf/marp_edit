// Copies the fonts the Marp themes and KaTeX need, so that slides look the same without a network.
import { cpSync, mkdirSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'

const out = 'resources/fonts'
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })

const copy = (dir, match) => {
  for (const file of readdirSync(dir)) if (match.test(file)) cpSync(join(dir, file), join(out, file))
}
copy('node_modules/@fontsource/lato/files', /^lato-latin(-ext)?-(400|700|900)-(normal|italic)\.woff2$/)
copy('node_modules/@fontsource/roboto-mono/files', /^roboto-mono-latin(-ext)?-(400|700)-normal\.woff2$/)
copy('node_modules/katex/dist/fonts', /\.woff2$/)
