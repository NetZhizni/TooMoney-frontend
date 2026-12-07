// Modules generated at bundle time by plugins/iconData.ts.

declare module 'virtual:simple-icons' {
  /** [slug, title, SVG path in a 24×24 box] for every Simple Icons logo, sorted by slug. */
  const icons: [slug: string, title: string, path: string][]
  export default icons
}

declare module 'virtual:icon-search-meta' {
  /** Search words besides icon names: MDI aliases and tags, and Simple Icons' alternative names. */
  const meta: {
    tags: string[]
    /** MDI export name, aliases, indexes into `tags`. */
    mdi: [name: string, aliases: string[], tags: number[]][]
    /** Simple Icons slug and its alternative or localized names. */
    si: [slug: string, names: string[]][]
  }
  export default meta
}
