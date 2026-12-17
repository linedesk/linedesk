type WorkArea = { x: number; y: number; width: number; height: number }

export function isWindowVisible({ x, y }: { x?: number; y?: number }, workAreas: WorkArea[]): boolean {
  if (x === undefined) return true
  if (y === undefined) return false
  return workAreas.some(b => x >= b.x - 50 && y >= b.y - 50 && x < b.x + b.width && y < b.y + b.height)
}
