import React from "react"

import { inspectGitRepositories } from "@/lib/gitApi"
import { wikiSourcePrefix } from "@/lib/wiki/pages"

/** Where the session directory sits in the repository. Unknown until it is read, and after a failed read. */
export type WikiRoot = { known: false } | { known: true; prefix: string }

const UNKNOWN: WikiRoot = { known: false }

export function useWikiRoot(directory: string): WikiRoot {
  const [state, setState] = React.useState<{ directory: string; root: WikiRoot } | null>(null)
  React.useEffect(() => {
    let cancelled = false
    inspectGitRepositories(directory)
      .then(({ directory: resolved, gitRoot }) => {
        if (!cancelled) setState({ directory, root: { known: true, prefix: wikiSourcePrefix(resolved, gitRoot) } })
      })
      .catch(() => {
        // Without the root a source path could open the wrong file, so sources stay plain text.
        if (!cancelled) setState(null)
      })
    return () => {
      cancelled = true
    }
  }, [directory])
  return state?.directory === directory ? state.root : UNKNOWN
}
