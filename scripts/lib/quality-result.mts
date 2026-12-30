export interface QualityRun {
  conclusion: string
  createdAt: string
  url: string
}

export interface Commit {
  tree: string
  /** The second parent, when the commit is a merge: the tip of the pull request it brought. */
  merged: { sha: string; tree: string } | null
}

/**
 * The commit whose pull request round tested exactly this code: the one a merge brought, when the
 * merge added nothing of its own, or the commit itself.
 */
export function testedCommit(sha: string, commit: Commit): string {
  return commit.merged?.tree === commit.tree ? commit.merged.sha : sha
}

/** The last round decides: an earlier one that passed says nothing about a later one that did not. */
export function passedRound(runs: QualityRun[]): QualityRun | null {
  const last = [...runs].sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
  return last?.conclusion === 'success' ? last : null
}
