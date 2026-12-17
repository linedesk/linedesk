import { pathToFileURL } from 'node:url'

/** Query parameters passed to `offline.html` on load. */
export function offlineQuery(server: string, hidden: boolean): Record<string, string> {
  return { server, hidden: hidden ? '1' : '0' }
}

/** True when `url` is the desktop `offline.html` file URL (with or without query/hash). */
export function isOfflineFileUrl(url: string, offlineFilePath: string): boolean {
  return url.split(/[?#]/, 1)[0] === pathToFileURL(offlineFilePath).href
}

/** JS snippet that updates `offline.html`'s tray-hidden flag regardless of `backgroundThrottling`. */
export function offlineVisibilityScript(hidden: boolean): string {
  return `window.__linedeskSetHidden?.(${JSON.stringify(hidden)})`
}
