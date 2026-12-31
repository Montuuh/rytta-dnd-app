import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'

async function walk(directory) {
  const entries = await readdir(directory, { withFileTypes: true })
  return (
    await Promise.all(
      entries.map((e) =>
        e.isDirectory() ? walk(path.join(directory, e.name)) : path.join(directory, e.name),
      ),
    )
  ).flat()
}

const failures = []
/** RYT-288: the files that do something by being imported; the build drops any other whose names go unused. */
const { sideEffects } = JSON.parse(await readFile('package.json', 'utf8'))
for (const file of (await walk('src')).filter((f) => /\.[jt]sx?$/.test(f))) {
  const normalized = file.replaceAll('\\', '/')
  const content = await readFile(file, 'utf8')
  const imports = [...content.matchAll(/(?:from\s+|import\s*\(\s*|import\s+)["']([^"']+)["']/g)]
  for (const [, source] of imports) {
    const target = source.startsWith('@/')
      ? `src/${source.slice(2)}`
      : source.startsWith('.')
        ? path.join(path.dirname(file), source).replaceAll('\\', '/')
        : source
    if (normalized.startsWith('src/shared/') && /src\/(app|pages|features)\//.test(target))
      failures.push(`${file}: shared cannot import ${source}`)
    if (normalized.startsWith('src/features/') && /src\/(app|pages)\//.test(target))
      failures.push(`${file}: features cannot import ${source}`)
    const currentFeature = normalized.match(/^src\/features\/([^/]+)\//)?.[1]
    const targetFeature = target.match(/^src\/features\/([^/]+)(.*)$/)
    if (
      targetFeature &&
      currentFeature !== targetFeature[1] &&
      targetFeature[2] &&
      !/^\/index(?:\.ts)?$/.test(targetFeature[2])
    )
      failures.push(`${file}: use the ${targetFeature[1]} public entrypoint`)
    if (source.startsWith('@base-ui/') && !normalized.startsWith('src/shared/ui/kit/'))
      failures.push(`${file}: Base UI belongs in the kit (src/shared/ui/kit)`)
    if (
      source === '@supabase/supabase-js' &&
      !normalized.startsWith('src/shared/api/') &&
      !/src\/features\/[^/]+\/data\//.test(normalized)
    )
      failures.push(`${file}: Supabase belongs in an adapter`)
  }
  for (const [, source] of content.matchAll(/^import ["']([@.][^"']+)["']/gm)) {
    const file = source.startsWith('@/')
      ? `src/${source.slice(2)}`
      : path.posix.join(path.posix.dirname(normalized), source)
    if (
      !source.endsWith('.css') &&
      !sideEffects.some((kept) => kept.replace(/\.tsx?$/, '') === file)
    )
      failures.push(`${normalized}: list ${file} in sideEffects of package.json, or import a name`)
  }
  // RYT-288: a feature's index fetched on demand brings every screen of the feature with it, and
  // the build then joins them to the app's own files. The index offers each screen already lazy.
  const onDemand = /import\(\s*["']@\/features\/([^"'/]+)(?:\/index)?["']/g
  if (!/\.test\.tsx?$/.test(normalized))
    for (const [, feature] of content.matchAll(onDemand))
      failures.push(`${file}: import ${feature} at the top; its index offers its screens as lazy`)
  // RYT-267: a plain client loses a live change that arrives during a screen's first reading.
  if (/new QueryClient\(/.test(content) && !/\.test\.tsx?$/.test(normalized))
    failures.push(`${file}: use LiveQueryClient (src/shared/lib/live-query-client.ts)`)
  if (/dangerouslySetInnerHTML/.test(content))
    failures.push(`${file}: rich text needs an explicit sanitization design`)
}
if (failures.length) {
  console.error(failures.join('\n'))
  process.exitCode = 1
} else console.log('Architecture boundaries passed.')
