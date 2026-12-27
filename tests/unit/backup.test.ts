import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// RYT-116: the repository is public, so an artifact or a log line of the backup can be read by anybody. Two
// copies were once uploaded in the clear.
const workflow = readFileSync('.github/workflows/backup.yml', 'utf8')
const script = (name: string) => readFileSync(`scripts/backup/${name}`, 'utf8')
const at = (text: string) => {
  const found = workflow.indexOf(text)
  expect(found, text).toBeGreaterThan(-1)
  return found
}

describe('the backup of production', () => {
  it('uploads one folder, after the plain copy is gone and what is left is checked', () => {
    expect(workflow.match(/upload-artifact@/g)).toHaveLength(1)
    expect(workflow).toContain('path: ${{ runner.temp }}/encrypted/\n')
    const order = ['age "${to[@]}"', 'rm -rf copy', 'test ! -e copy', 'upload-artifact@']
    const places = order.map(at)
    expect(places).toEqual([...places].sort((a, b) => a - b))
  })

  it('keeps nothing without a post-quantum key, and says so with an error', () => {
    expect(workflow).toContain('^age1pq1')
    expect(workflow).toContain("if: steps.gate.outputs.keep == 'true'")
    expect(workflow).toMatch(/::error::BACKUP_AGE_RECIPIENT/)
    expect(workflow).toMatch(/::error::BACKUP_DB_URL/)
  })

  it('runs only actions and tools of a fixed version, and gives each secret to one step', () => {
    for (const [, version] of workflow.matchAll(/uses: \S+@(\S+)/g))
      expect(version).toMatch(/^[0-9a-f]{40}$/)
    expect(workflow).toMatch(/POSTGRES: postgres@sha256:[0-9a-f]{64}/)
    expect(workflow).toMatch(/AGE_SHA256: [0-9a-f]{64}/)
    expect(workflow.match(/secrets\.BACKUP_DB_URL \}\}/g)).toHaveLength(1)
  })

  it('checks every uploaded file by its size, and does not trust an empty list', () => {
    const images = script('images.sh')
    expect(images).toContain('[ "$known" -gt 0 ] ||')
    expect(images).toContain('stat -c %s')
    expect(script('platform.sql')).toMatch(/metadata ->> 'size' from media\.objects/)
  })

  it('leaves open sessions and one-time tokens out', () => {
    expect(script('dump.sh')).not.toMatch(
      /auth\.(sessions|refresh_tokens|one_time_tokens|flow_state)/,
    )
  })

  it('closes the open grants of a new project before anything is restored', () => {
    const restore = script('restore.sh')
    const closed = restore.indexOf('revoke all on functions from anon')
    expect(closed).toBeGreaterThan(-1)
    expect(closed).toBeLessThan(restore.indexOf('quiet "the application"'))
  })
})
