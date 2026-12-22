import type { WikiVisualizationGraph } from "@defai-digital/ax-code-sdk/v2"

import { normalizeProjectPath } from "@/lib/projectResolution"

export type WikiPage = NonNullable<WikiVisualizationGraph["pages"]>[number]
export type WikiPageFreshness = "fresh" | "stale" | "unknown"

/** Folder of the generated wiki, relative to the project root. */
export const WIKI_FOLDER = ".ax-wiki"

const START_PAGE = "quickstart.md"

/** Reading order: the quickstart, then the other top-level pages, then each folder. */
export function orderWikiPages(pages: readonly WikiPage[]): WikiPage[] {
  const rank = (path: string) => (path === START_PAGE ? 0 : path.includes("/") ? 2 : 1)
  return [...pages].sort((a, b) => rank(a.path) - rank(b.path) || a.path.localeCompare(b.path))
}

/**
 * What the runtime could establish about a page. The date a page was written says nothing about its sources, so a
 * page is only current when it cites sources and every one of them was compared, including those left out of the list.
 */
export function wikiPageFreshness(page: WikiPage): WikiPageFreshness {
  if (page.stale > 0 || page.changed.length > 0 || page.omitted.stale > 0) return "stale"
  if (page.unknown > 0 || (page.unverified?.length ?? 0) > 0 || page.omitted.unknown > 0) return "unknown"
  return page.sources.length > 0 ? "fresh" : "unknown"
}

/** Pages containing every word of the query, those naming it in the title or path first. */
export function searchWikiPages(pages: readonly WikiPage[], query: string): WikiPage[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean)
  if (words.length === 0) return [...pages]
  const named: WikiPage[] = []
  const mentioned: WikiPage[] = []
  for (const page of pages) {
    const name = `${page.title}\n${page.path}`.toLowerCase()
    const body = [name, page.purpose, page.summary, ...page.sources, page.markdown].join("\n").toLowerCase()
    if (words.every((word) => name.includes(word))) named.push(page)
    else if (words.every((word) => body.includes(word))) mentioned.push(page)
  }
  return [...named, ...mentioned]
}

/** The page a relative link inside another page points at, or null when it is not a link to a page. */
export function resolveWikiPageLink(pages: readonly WikiPage[], fromPath: string, href: string): WikiPage | null {
  if (/^[a-z][a-z\d+.-]*:/i.test(href) || href.startsWith("/") || href.startsWith("#")) return null
  let target: string
  try {
    target = decodeURIComponent(href.split(/[?#]/)[0])
  } catch {
    return null
  }
  if (!target) return null
  const segments = fromPath.split("/").slice(0, -1)
  for (const segment of target.split("/")) {
    if (segment === "" || segment === ".") continue
    if (segment !== "..") segments.push(segment)
    else if (segments.pop() === undefined) return null
  }
  const path = segments.join("/")
  return pages.find((page) => page.path === path) ?? null
}

/** The page text without its own title line, which the reader already shows as the heading. */
export function wikiPageBody(page: WikiPage): string {
  const match = /^\s*#[ \t]+(.+?)[ \t]*#*[ \t]*(?:\r?\n|$)/.exec(page.markdown)
  return match && match[1] === page.title.trim() ? page.markdown.slice(match[0].length) : page.markdown
}

export interface WikiPageChanges {
  added: number
  updated: number
  removed: number
}

/** What a refresh changed, compared by content: a rewrite with the same text is not an update. */
export function compareWikiPages(before: readonly WikiPage[], after: readonly WikiPage[]): WikiPageChanges {
  const previous = new Map(before.map((page) => [page.id, page]))
  const changes: WikiPageChanges = { added: 0, updated: 0, removed: 0 }
  for (const page of after) {
    const old = previous.get(page.id)
    previous.delete(page.id)
    if (!old) changes.added += 1
    else if (old.markdown !== page.markdown || old.title !== page.title) changes.updated += 1
  }
  changes.removed = previous.size
  return changes
}

/**
 * Where the session directory sits inside the Git worktree root, as "packages/ui" or "" for the root itself. Both
 * paths must come from the same lookup, with symlinks resolved. Outside Git the directory itself is the root.
 */
export function wikiSourcePrefix(resolvedDirectory: string, gitRoot: string | null): string {
  const base = normalizeProjectPath(resolvedDirectory) ?? ""
  const root = (normalizeProjectPath(gitRoot) ?? base).replace(/\/$/, "")
  return base.length > root.length ? base.slice(root.length + 1) : ""
}

/**
 * Where a wiki source path lives for the Files pane. Source paths are relative to the Git worktree root, while a
 * session may run in a subdirectory of it, and the Files pane only opens files inside the session's directory.
 * Returns null for a file outside it.
 */
export function wikiSourceFile(directory: string, prefix: string, source: string): string | null {
  const base = normalizeProjectPath(directory)?.replace(/\/$/, "")
  if (base === undefined || source.split("/").includes("..")) return null
  if (!prefix) return `${base}/${source}`
  return source.startsWith(`${prefix}/`) ? `${base}/${source.slice(prefix.length + 1)}` : null
}
