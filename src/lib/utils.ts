export function formatBytes(bytes: number | undefined | null) {
  const value = Number(bytes) || 0
  if (value < 1024) return `${value} B`
  if (value < 1048576) return `${(value / 1024).toFixed(1)} KB`
  if (value < 1073741824) return `${(value / 1048576).toFixed(2)} MB`
  return `${(value / 1073741824).toFixed(2)} GB`
}

export function formatDate(ts?: number) {
  if (!ts) return "—"
  const date = new Date(ts)
  const now = new Date()
  return date.toLocaleString(
    "zh-CN",
    date.getFullYear() === now.getFullYear()
      ? { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }
      : { year: "2-digit", month: "2-digit", day: "2-digit" }
  )
}

export function copyText(text: string): Promise<boolean> {
  if (navigator.clipboard && window.isSecureContext) {
    return navigator.clipboard.writeText(text).then(
      () => true,
      () => fallbackCopy(text)
    )
  }
  return Promise.resolve(fallbackCopy(text))
}

function fallbackCopy(text: string) {
  const area = document.createElement("textarea")
  area.value = text
  area.setAttribute("readonly", "readonly")
  area.style.cssText = "position:fixed;top:0;left:0;opacity:0;pointer-events:none"
  document.body.appendChild(area)
  area.select()
  let ok = false
  try {
    ok = document.execCommand("copy")
  } catch {
    ok = false
  }
  area.remove()
  return ok
}

/** Only allow same-origin relative paths as a post-login destination. */
export function safeNext(raw: string | null) {
  if (!raw) return "/"
  if (!raw.startsWith("/") || raw.startsWith("//")) return "/"
  if (raw.startsWith("/api/")) return "/"
  return raw
}
