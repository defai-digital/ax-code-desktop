import React from "react"

import { SimpleMarkdownRenderer } from "@/components/chat/MarkdownRenderer"
import { Icon } from "@/components/icon/Icon"
import { StatusMark } from "@/components/supervision/StatusMark"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { useI18n, type I18nKey } from "@/lib/i18n"
import { cn } from "@/lib/utils"
import {
  orderWikiPages,
  resolveWikiPageLink,
  searchWikiPages,
  WIKI_FOLDER,
  wikiPageBody,
  wikiPageFreshness,
  type WikiPage,
  type WikiPageFreshness,
} from "@/lib/wiki/pages"

const FRESHNESS_KEY: Record<WikiPageFreshness, I18nKey> = {
  fresh: "wiki.graph.freshness.fresh",
  stale: "wiki.graph.freshness.stale",
  unknown: "wiki.graph.freshness.unknown",
}

function FreshnessLabel({ freshness }: { freshness: WikiPageFreshness }) {
  const { t } = useI18n()
  return (
    <span
      data-wiki-freshness={freshness}
      className="inline-flex shrink-0 items-center gap-1 typography-micro text-muted-foreground"
    >
      {freshness === "stale" ? <StatusMark kind="stale" /> : null}
      {t(FRESHNESS_KEY[freshness])}
    </span>
  )
}

export interface WikiReaderProps {
  pages: readonly WikiPage[]
  /** Session directory path of a source, or null when it cannot be opened from here. */
  resolveSource: (source: string) => string | null
  /** False while source paths and the session directory have different roots, so file names in the text stay text. */
  linkFileNames: boolean
  onOpenFile: (path: string) => void
  /** Writes a draft about the page into the composer. Omitted when no composer is on screen. */
  onAsk?: (page: WikiPage, freshness: WikiPageFreshness) => void
  /** Actions on the whole wiki, below the page list. */
  actions?: React.ReactNode
}

/** Page list and page text: one at a time in a narrow pane, side by side when there is room. */
export function WikiReader({ pages, resolveSource, linkFileNames, onOpenFile, onAsk, actions }: WikiReaderProps) {
  const { t } = useI18n()
  const [query, setQuery] = React.useState("")
  const [selectedId, setSelectedId] = React.useState<string | null>(null)
  const ordered = React.useMemo(() => orderWikiPages(pages), [pages])
  const results = React.useMemo(() => searchWikiPages(ordered, query), [ordered, query])
  // A refresh can remove the page being read; the list takes its place.
  const selected = ordered.find((page) => page.id === selectedId) ?? null
  const shown = selected ?? ordered[0] ?? null

  return (
    <div className="@container/wiki flex min-h-0 flex-1">
      <div
        data-wiki-pages
        className={cn(
          "min-h-0 w-full flex-col @2xl/wiki:flex @2xl/wiki:w-64 @2xl/wiki:shrink-0 @2xl/wiki:border-r @2xl/wiki:border-border/40",
          selected ? "hidden" : "flex",
        )}
      >
        <div className="p-2">
          <Input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            aria-label={t("wiki.reader.search")}
            placeholder={t("wiki.reader.search")}
            className="h-8"
          />
        </div>
        <nav aria-label={t("wiki.reader.pages")} className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
          {results.length === 0 ? (
            <p role="status" className="px-2 py-3 typography-meta text-muted-foreground">
              {t("wiki.reader.noResults")}
            </p>
          ) : (
            <ul className="space-y-0.5">
              {results.map((page) => (
                <li key={page.id}>
                  <button
                    type="button"
                    data-wiki-page={page.path}
                    aria-current={page.id === shown?.id ? "page" : undefined}
                    title={page.path}
                    onClick={() => setSelectedId(page.id)}
                    className={cn(
                      "flex w-full flex-col gap-0.5 rounded-md px-2 py-1.5 text-left hover:bg-interactive-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      page.id === shown?.id && "@2xl/wiki:bg-interactive-selection",
                    )}
                  >
                    <span className="flex w-full items-baseline justify-between gap-2">
                      <span className="min-w-0 truncate typography-ui-label text-foreground">{page.title}</span>
                      <FreshnessLabel freshness={wikiPageFreshness(page)} />
                    </span>
                    {page.purpose ? (
                      <span className="line-clamp-2 typography-micro text-muted-foreground">{page.purpose}</span>
                    ) : null}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </nav>
        {actions ? (
          <div className="flex shrink-0 flex-wrap gap-1 border-t border-border/40 px-2 py-1">{actions}</div>
        ) : null}
      </div>
      {shown ? (
        <WikiPageArticle
          key={shown.id}
          page={shown}
          pages={ordered}
          className={selected ? "flex" : "hidden @2xl/wiki:flex"}
          takeFocus={selected !== null}
          resolveSource={resolveSource}
          linkFileNames={linkFileNames}
          onOpenFile={onOpenFile}
          onOpenPage={setSelectedId}
          onBack={() => setSelectedId(null)}
          onAsk={onAsk}
        />
      ) : null}
    </div>
  )
}

interface WikiPageArticleProps extends Omit<WikiReaderProps, "pages" | "actions"> {
  page: WikiPage
  pages: readonly WikiPage[]
  className: string
  /** The reader opened this page: move focus to it, since the control that opened it may be gone. */
  takeFocus: boolean
  onOpenPage: (id: string) => void
  onBack: () => void
}

function WikiPageArticle({
  page,
  pages,
  className,
  takeFocus,
  resolveSource,
  linkFileNames,
  onOpenFile,
  onOpenPage,
  onBack,
  onAsk,
}: WikiPageArticleProps) {
  const { t, date } = useI18n()
  const headingRef = React.useRef<HTMLHeadingElement>(null)
  const focusOnMount = React.useRef(takeFocus)
  React.useEffect(() => {
    if (focusOnMount.current) headingRef.current?.focus()
  }, [])
  const freshness = wikiPageFreshness(page)
  const pageFile = resolveSource(`${WIKI_FOLDER}/${page.path}`)
  const written = Date.parse(page.generatedAt)
  const related = page.related.flatMap((item) => pages.find((candidate) => candidate.id === item.id) ?? [])
  const changed = new Set(page.changed)
  const unverified = new Set(page.unverified ?? [])
  const resolveInternalLink = React.useCallback(
    (href: string) => {
      const target = resolveWikiPageLink(pages, page.path, href)
      return target ? () => onOpenPage(target.id) : null
    },
    [pages, page.path, onOpenPage],
  )

  return (
    <article data-wiki-article={page.path} className={cn("min-h-0 min-w-0 flex-1 flex-col", className)}>
      <header className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b border-border/40 px-3 py-2">
        <Button type="button" variant="ghost" size="sm" className="@2xl/wiki:hidden" onClick={onBack}>
          <Icon name="arrow-left" className="h-3.5 w-3.5" aria-hidden="true" />
          {t("wiki.reader.back")}
        </Button>
        <FreshnessLabel freshness={freshness} />
        {Number.isNaN(written) ? null : (
          <span className="typography-micro text-muted-foreground">
            {t("wiki.reader.written", { date: date(written) })}
          </span>
        )}
        <span className="ml-auto flex items-center gap-1">
          {pageFile ? (
            <Button type="button" variant="ghost" size="sm" onClick={() => onOpenFile(pageFile)}>
              {t("wiki.graph.openFile")}
            </Button>
          ) : null}
          {onAsk ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              title={t("diffView.landing.requestFix.hint")}
              onClick={() => onAsk(page, freshness)}
            >
              {t("wiki.reader.ask")}
            </Button>
          ) : null}
        </span>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        <h2
          ref={headingRef}
          tabIndex={-1}
          className="typography-markdown-h1 font-semibold text-foreground outline-none"
        >
          {page.title}
        </h2>
        {freshness !== "fresh" ? (
          <p data-wiki-notice={freshness} className="mt-2 flex items-start gap-1.5 typography-meta text-muted-foreground">
            <StatusMark kind="stale" className="mt-0.5" />
            {t(freshness === "stale" ? "wiki.reader.staleNotice" : "wiki.reader.unknownNotice")}
          </p>
        ) : null}
        <SimpleMarkdownRenderer
          content={wikiPageBody(page)}
          stripFrontmatter
          enableFileReferences={linkFileNames}
          resolveInternalLink={resolveInternalLink}
        />
        {page.truncated ? (
          <p data-wiki-truncated className="mt-3 typography-meta text-muted-foreground">
            {t("wiki.reader.truncated")}
          </p>
        ) : null}
        {page.sources.length > 0 ? (
          <section className="mt-6 border-t border-border/40 pt-3">
            <h3 className="typography-ui-label font-medium text-foreground">
              {t("wiki.reader.sources", { count: page.sources.length + page.omitted.sources })}
            </h3>
            <ul className="mt-1 space-y-0.5">
              {[...page.sources]
                .sort((a, b) => Number(changed.has(b)) - Number(changed.has(a)))
                .map((source) => (
                  <WikiSource
                    key={source}
                    source={source}
                    path={resolveSource(source)}
                    note={
                      changed.has(source)
                        ? "wiki.reader.sourceChanged"
                        : unverified.has(source)
                          ? "wiki.reader.sourceUnverified"
                          : null
                    }
                    onOpenFile={onOpenFile}
                  />
                ))}
            </ul>
            {page.omitted.sources > 0 ? (
              <p className="mt-1 typography-micro text-muted-foreground">
                {t("wiki.reader.sourcesOmitted", { count: page.omitted.sources })}
              </p>
            ) : null}
          </section>
        ) : null}
        {related.length > 0 ? (
          <section className="mt-4">
            <h3 className="typography-ui-label font-medium text-foreground">{t("wiki.reader.related")}</h3>
            <ul className="mt-1 flex flex-wrap gap-1">
              {related.map((item) => (
                <li key={item.id}>
                  <Button type="button" variant="outline" size="sm" onClick={() => onOpenPage(item.id)}>
                    {item.title}
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </article>
  )
}

interface WikiSourceProps {
  source: string
  path: string | null
  note: I18nKey | null
  onOpenFile: (path: string) => void
}

function WikiSource({ source, path, note, onOpenFile }: WikiSourceProps) {
  const { t } = useI18n()
  return (
    <li data-wiki-source={source} className="flex flex-wrap items-baseline gap-x-2 typography-meta">
      {path ? (
        <button
          type="button"
          onClick={() => onOpenFile(path)}
          className="min-w-0 break-all rounded text-left text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {source}
        </button>
      ) : (
        <span className="min-w-0 break-all text-muted-foreground">{source}</span>
      )}
      {note ? <span className="typography-micro text-[var(--status-warning)]">{t(note)}</span> : null}
    </li>
  )
}
