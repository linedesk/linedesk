import assert from 'node:assert/strict'
import { test } from 'node:test'
import { isWindowVisible } from './windowStateVisibility.ts'

const main = { x: 0, y: 0, width: 1920, height: 1080 }
const second = { x: -1280, y: 100, width: 1280, height: 800 }
const onSecond = { x: -1200, y: 150 }

test('a missing x needs no display, but a saved x requires a y', () => {
  assert.equal(isWindowVisible({}, []), true)
  assert.equal(isWindowVisible({ y: 100 }, []), true)
  assert.equal(isWindowVisible({ x: 100 }, [main]), false)
})

test('a position on the main screen is visible', () => {
  assert.equal(isWindowVisible({ x: 100, y: 200 }, [main]), true)
})

test('a position on a second screen is visible while it is connected', () => {
  assert.equal(isWindowVisible(onSecond, [main, second]), true)
})

test('a position on a disconnected screen is dropped', () => {
  assert.equal(isWindowVisible(onSecond, [main]), false)
})

test('the top and left edges allow up to 50 pixels outside the work area', () => {
  assert.equal(isWindowVisible({ x: -50, y: -50 }, [main]), true)
  assert.equal(isWindowVisible({ x: -51, y: 0 }, [main]), false)
  assert.equal(isWindowVisible({ x: 0, y: -51 }, [main]), false)
})

test('the right and bottom edges are excluded', () => {
  assert.equal(isWindowVisible({ x: 1919, y: 1079 }, [main]), true)
  assert.equal(isWindowVisible({ x: 1920, y: 0 }, [main]), false)
  assert.equal(isWindowVisible({ x: 0, y: 1080 }, [main]), false)
})
