// Only the artwork is capped. The web app supplies the exact count in the person's language.
export function windowsBadge(count: number, description: unknown, name: string) {
  if (count === 0) return { icon: null, description: '', tooltip: name }
  if (typeof description !== 'string' || !description.trim() || description.length > 300) return null
  return {
    icon: `badge-${count > 9 ? '9+' : count}.png`,
    description,
    tooltip: `${name} — ${description}`,
  }
}
