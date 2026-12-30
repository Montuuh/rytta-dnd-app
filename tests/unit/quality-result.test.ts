import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { passedRound, testedCommit } from '../../scripts/lib/quality-result.mts'

const round = (conclusion: string, createdAt: string) => ({ conclusion, createdAt, url: createdAt })

describe('the code GitHub already tested', () => {
  it('is the tip of the pull request when the merge added nothing', () => {
    expect(testedCommit('merge', { tree: 'a', merged: { sha: 'tip', tree: 'a' } })).toBe('tip')
  })

  it('is not the tip when main brought something the pull request had not seen', () => {
    expect(testedCommit('merge', { tree: 'b', merged: { sha: 'tip', tree: 'a' } })).toBe('merge')
  })

  it('is the commit itself when it is no merge', () => {
    expect(testedCommit('tip', { tree: 'a', merged: null })).toBe('tip')
  })

  it('passed only when its last round did', () => {
    const passed = round('success', '2026-12-29T08:00:00Z')
    expect(passedRound([passed])).toBe(passed)
    expect(passedRound([passed, round('failure', '2026-12-29T09:00:00Z')])).toBeNull()
    expect(passedRound([passed, round('', '2026-12-29T09:00:00Z')])).toBeNull()
    expect(passedRound([round('failure', '2026-12-29T07:00:00Z'), passed])).toBe(passed)
    expect(passedRound([])).toBeNull()
  })
})

describe('the Quality workflow', () => {
  const workflow = readFileSync('.github/workflows/ci.yml', 'utf8')

  it('splits the browser tests among as many machines as it starts', () => {
    const shards = /shard: \[([\d, ]+)\]/.exec(workflow)![1].split(', ').map(Number)
    expect(shards).toEqual(shards.map((_, index) => index + 1))
    expect(workflow).toContain('--shard=${{ matrix.shard }}/${{ strategy.job-total }}')
  })

  it('leaves the browser tests out only when the same code passed', () => {
    const unless = "if: ${{ !cancelled() && needs.tested.outputs.passed != 'true' }}"
    for (const job of ['e2e', 'safari'])
      expect(workflow).toContain(`\n  ${job}:\n    needs: tested\n    ${unless}\n`)
  })

  it("runs every project of Safari's engine", () => {
    const projects = readFileSync('playwright.config.ts', 'utf8').match(/'webkit-\w+'/g)!
    expect(projects.length).toBeGreaterThan(0)
    for (const project of projects)
      expect(workflow).toContain(`--project=${project.replaceAll("'", '')}`)
  })
})
