export function radioTime(seconds: number): string {
  const whole = Math.floor(Math.abs(seconds))
  const min = Math.floor(whole / 60)
  const sec = String(whole % 60).padStart(2, '0')
  return `${seconds < 0 ? '−' : ''}${min}:${sec}`
}

export function radioColor(value: string | null): string {
  return value && /^#?[a-fA-F0-9]{6}$/.test(value)
    ? `#${value.replace('#', '')}` : 'var(--apex-accent, #ff4c4c)'
}

export function radioCategory(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1)
}
