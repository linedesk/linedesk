// The window's size and place, kept between starts (a small JSON file in the app's data folder).
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { app, type BrowserWindow, screen } from 'electron'
import { isWindowVisible } from './windowStateVisibility.ts'

type State = { x?: number; y?: number; width: number; height: number; maximized?: boolean }
const DEFAULT: State = { width: 1280, height: 820 }
const file = () => join(app.getPath('userData'), 'window-state.json')

export function readWindowState(): State {
  try {
    const state = JSON.parse(readFileSync(file(), 'utf8')) as State
    if (typeof state.width !== 'number' || typeof state.height !== 'number') return DEFAULT
    // A place on a screen that is gone (another monitor) is dropped; the system centers the window.
    const workAreas = state.x === undefined ? [] : screen.getAllDisplays().map(d => d.workArea)
    return isWindowVisible(state, workAreas) ? state : { width: state.width, height: state.height }
  } catch {
    return DEFAULT
  }
}

export function keepWindowState(win: BrowserWindow) {
  let timer: NodeJS.Timeout | undefined
  const save = () => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      if (win.isDestroyed()) return
      const b = win.getNormalBounds()
      try {
        writeFileSync(file(), JSON.stringify({ ...b, maximized: win.isMaximized() }))
      } catch {
        // A read-only data folder: the next start opens at the default size.
      }
    }, 500)
  }
  win.on('resize', save)
  win.on('move', save)
  win.on('close', save)
}
