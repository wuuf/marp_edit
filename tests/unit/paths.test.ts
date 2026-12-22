import { expect, it } from 'vitest'
import { encodePath, fileUrl, relativePath, resolveReference, toPosix, urlToPath } from '../../src/shared/paths'

it('converts between paths and URLs on every platform', () => {
  for (const path of ['/Users/mike/Übung #1/a%b.png', 'C:/Users/Mike/a b.png']) expect(urlToPath(fileUrl(path))).toBe(path)
  expect(toPosix('C:\\a\\b.md')).toBe('C:/a/b.md')
  expect(toPosix('/a/b\\c.md')).toBe('/a/b\\c.md')
})
it('resolves references', () => {
  expect(resolveReference('assets/a%20b.png', '/x/y')).toBe('/x/y/assets/a b.png')
  expect(resolveReference('../c.png', 'C:/x/y')).toBe('C:/x/c.png')
  expect(resolveReference('https://a.de/b.png', '/x')).toBeNull()
  expect(resolveReference('a.png', null)).toBeNull()
})
it('builds relative paths', () => {
  expect(relativePath('/x/y', '/x/y/a.png')).toBe('a.png')
  expect(relativePath('/x/y', '/x/z/a.png')).toBe('../z/a.png')
  expect(encodePath('a b/c(1).png')).toBe('a%20b/c%281%29.png')
})
