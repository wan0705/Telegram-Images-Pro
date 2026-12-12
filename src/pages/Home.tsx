import { useCallback, useEffect, useRef, useState } from "react"
import {
  CheckIcon,
  CopyIcon,
  ExternalLinkIcon,
  FileIcon,
  FileTextIcon,
  ImageIcon,
  LinkIcon,
  Loader2Icon,
  MusicIcon,
  RotateCwIcon,
  Trash2Icon,
  UploadCloudIcon,
  VideoIcon,
  XIcon,
  ZapIcon,
} from "lucide-react"

import { AppFooter } from "@/components/app-footer"
import { AppHeader } from "@/components/app-header"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Progress } from "@/components/ui/progress"
import { Separator } from "@/components/ui/separator"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useTheme } from "@/lib/theme"
import { copyText, formatBytes } from "@/lib/utils"

const MAX_CONCURRENT = 3
const MAX_RETRIES = 2
const DEFAULT_MAX_BYTES = 50 * 1024 * 1024

type Status = "queued" | "uploading" | "done" | "fail" | "cancel"

type UploadItem = {
  id: number
  name: string
  size: number
  type: string
  status: Status
  progress: number
  retries: number
  src?: string
  error?: string
  thumb?: string
  file?: File
  xhr?: XMLHttpRequest
}

type Config = {
  siteName?: string
  siteTitle?: string
  ready?: boolean
  enableShortUrls?: boolean
  showAdminEntry?: boolean
  problems?: { message?: string; severity?: string; code?: string }[]
  setup?: { storageProvider?: string }
}

const FORMATS = [
  { value: "url", label: "URL" },
  { value: "markdown", label: "Markdown" },
  { value: "html", label: "HTML" },
  { value: "bbcode", label: "BBCode" },
] as const

type Format = (typeof FORMATS)[number]["value"]

function iconFor(type: string) {
  if (type.startsWith("image/")) return ImageIcon
  if (type.startsWith("video/")) return VideoIcon
  if (type.startsWith("audio/")) return MusicIcon
  if (type === "application/pdf") return FileTextIcon
  return FileIcon
}

export default function HomePage() {
  const { dark, toggle } = useTheme()

  const [booting, setBooting] = useState(true)
  const [userName, setUserName] = useState("Admin")
  const [config, setConfig] = useState<Config | null>(null)
  const [configFailed, setConfigFailed] = useState(false)
  const [maxBytes, setMaxBytes] = useState(DEFAULT_MAX_BYTES)

  const [mode, setMode] = useState("file")
  const [provider, setProvider] = useState("telegram")
  const [format, setFormat] = useState<Format>("url")
  const [remoteUrl, setRemoteUrl] = useState("")
  const [remotePending, setRemotePending] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [toast, setToast] = useState<{ text: string; tone: "ok" | "bad" } | null>(null)

  const [items, setItems] = useState<UploadItem[]>([])
  const itemsRef = useRef<UploadItem[]>([])
  const queueRef = useRef<number[]>([])
  const activeRef = useRef(0)
  const seqRef = useRef(0)
  const seenRef = useRef(new Set<string>())
  const fileInputRef = useRef<HTMLInputElement>(null)
  const dragDepth = useRef(0)
  const toastTimer = useRef<number>(0)

  const notify = useCallback((text: string, tone: "ok" | "bad" = "ok") => {
    setToast({ text, tone })
    window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(null), 2600)
  }, [])

  const commit = useCallback(() => {
    setItems(itemsRef.current.slice())
  }, [])

  const patch = useCallback(
    (id: number, next: Partial<UploadItem>) => {
      itemsRef.current = itemsRef.current.map((item) =>
        item.id === id ? { ...item, ...next } : item
      )
      commit()
    },
    [commit]
  )

  /* ---------------- boot: auth + config ---------------- */
  useEffect(() => {
    let alive = true
    Promise.allSettled([
      fetch("/api/check", { credentials: "include", cache: "no-store" }).then((r) => r.text()),
      fetch("/api/config", { cache: "no-store" }),
    ]).then(async ([checkResult, configResult]) => {
      if (!alive) return

      if (checkResult.status === "fulfilled") {
        const value = (checkResult.value || "").trim()
        if (value === "false") {
          location.replace(`/login?next=${encodeURIComponent(location.pathname + location.search)}`)
          return
        }
      }

      if (configResult.status === "fulfilled" && configResult.value.ok) {
        const limit = Number(configResult.value.headers.get("X-Max-Upload-MB"))
        if (Number.isFinite(limit) && limit > 0) {
          setMaxBytes(Math.min(limit, 200) * 1024 * 1024)
        }
        const data: Config = await configResult.value.json()
        setConfig(data)
        setProvider(data.setup?.storageProvider === "r2" ? "r2" : "telegram")
        if (data.siteName) document.title = data.siteTitle || data.siteName
      } else {
        setConfigFailed(true)
      }

      setUserName(localStorage.getItem("admin_user") || "Admin")
      setBooting(false)
    })
    return () => {
      alive = false
    }
  }, [])

  /* ---------------- upload engine ---------------- */
  const uploadOne = useCallback(
    (item: UploadItem) =>
      new Promise<boolean>((resolve) => {
        const xhr = new XMLHttpRequest()
        patch(item.id, { status: "uploading", progress: 3, xhr })
        xhr.open("POST", "/upload", true)
        xhr.withCredentials = true
        xhr.timeout = 180000

        xhr.upload.onprogress = (event) => {
          if (!event.lengthComputable || !event.total) return
          patch(item.id, { progress: Math.min(94, Math.round((event.loaded / event.total) * 94)) })
        }

        xhr.upload.onload = () => {
          patch(item.id, { progress: 96 })
        }

        xhr.onload = () => {
          let data: unknown = null
          try {
            data = JSON.parse(xhr.responseText)
          } catch {
            data = null
          }
          const entry = (Array.isArray(data) ? data[0] : data) as
            | { src?: string; error?: string; warning?: string }
            | null

          if (xhr.status >= 200 && xhr.status < 300 && entry?.src) {
            patch(item.id, { status: "done", progress: 100, src: entry.src, xhr: undefined })
            if (entry.warning) notify(entry.warning, "bad")
            resolve(true)
            return
          }

          if (xhr.status === 401) {
            patch(item.id, { status: "fail", error: "登录已失效", xhr: undefined })
            setTimeout(() => {
              location.replace(`/login?next=${encodeURIComponent(location.pathname)}`)
            }, 700)
            resolve(false)
            return
          }

          patch(item.id, {
            status: "fail",
            error: entry?.error || `上传失败 (${xhr.status})`,
            xhr: undefined,
          })
          resolve(false)
        }

        xhr.onerror = () => {
          patch(item.id, { status: "fail", error: "网络错误", xhr: undefined })
          resolve(false)
        }
        xhr.ontimeout = () => {
          patch(item.id, { status: "fail", error: "上传超时", xhr: undefined })
          resolve(false)
        }
        xhr.onabort = () => {
          patch(item.id, { status: "cancel", xhr: undefined })
          resolve(false)
        }

        const form = new FormData()
        if (item.file) form.append("file", item.file)
        form.append("provider", provider)
        xhr.send(form)
      }),
    [notify, patch, provider]
  )

  const pump = useCallback(() => {
    while (activeRef.current < MAX_CONCURRENT && queueRef.current.length) {
      const id = queueRef.current.shift()!
      const item = itemsRef.current.find((entry) => entry.id === id)
      if (!item || item.status === "done" || item.status === "cancel") continue
      activeRef.current += 1
      uploadOne(item).finally(() => {
        activeRef.current -= 1
        pump()
      })
    }
  }, [uploadOne])

  const addFiles = useCallback(
    (fileList: FileList | File[] | null) => {
      const files = Array.from(fileList || [])
      if (!files.length) return

      const accepted: UploadItem[] = []
      let wrongType = 0
      let tooBig = 0
      let duplicate = 0

      for (const file of files) {
        const type = file.type || ""
        const supported =
          type.startsWith("image/") ||
          type.startsWith("video/") ||
          type.startsWith("audio/") ||
          type === "application/pdf"
        if (!supported) {
          wrongType += 1
          continue
        }
        if (file.size > maxBytes) {
          tooBig += 1
          continue
        }
        const key = `${file.name}|${file.size}|${file.lastModified}`
        if (seenRef.current.has(key)) {
          duplicate += 1
          continue
        }
        seenRef.current.add(key)

        const id = ++seqRef.current
        const item: UploadItem = {
          id,
          name: file.name,
          size: file.size,
          type,
          status: "queued",
          progress: 0,
          retries: 0,
          file,
        }
        accepted.push(item)
        queueRef.current.push(id)

        if (type.startsWith("image/")) {
          makeThumb(file).then((url) => url && patch(id, { thumb: url }))
        }
      }

      if (accepted.length) {
        itemsRef.current = [...accepted, ...itemsRef.current]
        commit()
      }

      if (wrongType) notify(`${wrongType} 个文件类型不支持`, "bad")
      if (tooBig) notify(`${tooBig} 个文件超过 ${Math.round(maxBytes / 1048576)}MB`, "bad")
      if (duplicate) notify(`${duplicate} 个重复文件已跳过`, "bad")

      if (accepted.length) pump()
    },
    [commit, maxBytes, notify, patch, pump]
  )

  const cancelItem = useCallback(
    (item: UploadItem) => {
      if (item.status === "uploading" && item.xhr) {
        item.xhr.abort()
        return
      }
      queueRef.current = queueRef.current.filter((id) => id !== item.id)
      patch(item.id, { status: "cancel" })
    },
    [patch]
  )

  const retryItem = useCallback(
    (item: UploadItem) => {
      if (item.retries >= MAX_RETRIES) {
        notify("已达到最大重试次数", "bad")
        return
      }
      patch(item.id, { status: "queued", progress: 0, error: undefined, retries: item.retries + 1 })
      queueRef.current.unshift(item.id)
      pump()
    },
    [notify, patch, pump]
  )

  /* ---------------- window drag & paste ---------------- */
  useEffect(() => {
    const hasFiles = (event: DragEvent) =>
      Array.from(event.dataTransfer?.types || []).includes("Files")

    const onDragEnter = (event: DragEvent) => {
      if (!hasFiles(event)) return
      event.preventDefault()
      dragDepth.current += 1
      setDragging(true)
    }
    const onDragOver = (event: DragEvent) => {
      if (hasFiles(event)) event.preventDefault()
    }
    const onDragLeave = () => {
      dragDepth.current = Math.max(0, dragDepth.current - 1)
      if (dragDepth.current === 0) setDragging(false)
    }
    const onDrop = (event: DragEvent) => {
      if (!hasFiles(event)) return
      event.preventDefault()
      dragDepth.current = 0
      setDragging(false)
      addFiles(event.dataTransfer?.files || null)
    }
    const onPaste = (event: ClipboardEvent) => {
      const files = event.clipboardData?.files
      if (files && files.length) {
        event.preventDefault()
        addFiles(files)
        notify(`已粘贴 ${files.length} 个文件`)
      }
    }

    window.addEventListener("dragenter", onDragEnter)
    window.addEventListener("dragover", onDragOver)
    window.addEventListener("dragleave", onDragLeave)
    window.addEventListener("drop", onDrop)
    document.addEventListener("paste", onPaste)
    return () => {
      window.removeEventListener("dragenter", onDragEnter)
      window.removeEventListener("dragover", onDragOver)
      window.removeEventListener("dragleave", onDragLeave)
      window.removeEventListener("drop", onDrop)
      document.removeEventListener("paste", onPaste)
    }
  }, [addFiles, notify])

  /* ---------------- remote upload ---------------- */
  async function uploadRemote() {
    const url = remoteUrl.trim()
    if (!/^https?:\/\//i.test(url)) {
      notify("请输入 http/https 文件地址", "bad")
      return
    }
    const id = ++seqRef.current
    const item: UploadItem = {
      id,
      name: url.split("/").pop() || "远程文件",
      size: 0,
      type: "remote",
      status: "uploading",
      progress: 25,
      retries: 0,
    }
    itemsRef.current = [item, ...itemsRef.current]
    commit()
    setRemoteUrl("")
    setRemotePending(true)

    try {
      const res = await fetch("/upload", {
        method: "POST",
        credentials: "include",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url, provider }),
      })
      const data = await res.json().catch(() => null)
      const entry = (Array.isArray(data) ? data[0] : data) as
        | { src?: string; error?: string; warning?: string }
        | null

      if (res.status === 401) {
        patch(id, { status: "fail", error: "登录已失效" })
        setTimeout(() => location.replace("/login?next=/"), 700)
        return
      }
      if (!res.ok || !entry?.src) {
        patch(id, { status: "fail", error: entry?.error || `远程上传失败 (${res.status})` })
        return
      }
      patch(id, { status: "done", progress: 100, src: entry.src })
      if (entry.warning) notify(entry.warning, "bad")
    } catch {
      patch(id, { status: "fail", error: "网络错误" })
    } finally {
      setRemotePending(false)
    }
  }

  /* ---------------- stats & links ---------------- */
  const doneItems = items.filter((item) => item.status === "done" && item.src)
  const failedCount = items.filter((item) => item.status === "fail").length
  const totalBytes = doneItems.reduce((sum, item) => sum + item.size, 0)
  const aggregate = items.length
    ? Math.round(
        items.reduce((sum, item) => {
          const settled = item.status === "done" || item.status === "fail" || item.status === "cancel"
          return sum + (settled ? 100 : item.progress)
        }, 0) / items.length
      )
    : 0

  function linkFor(src: string) {
    let absolute = src
    try {
      absolute = new URL(src, location.origin).href
    } catch {
      absolute = src
    }
    if (format === "markdown") return `![image](${absolute})`
    if (format === "html") return `<img src="${absolute}" alt="image">`
    if (format === "bbcode") return `[img]${absolute}[/img]`
    return absolute
  }

  async function copy(value: string, label = "已复制") {
    const ok = await copyText(value)
    notify(ok ? label : "复制失败，请手动选择", ok ? "ok" : "bad")
  }

  function clearAll() {
    itemsRef.current.forEach((item) => {
      if (item.xhr) {
        try {
          item.xhr.abort()
        } catch {
          /* already settled */
        }
      }
    })
    itemsRef.current = []
    queueRef.current = []
    seenRef.current.clear()
    activeRef.current = 0
    commit()
    if (fileInputRef.current) fileInputRef.current.value = ""
  }

  async function logout() {
    try {
      await fetch("/api/logout", { method: "POST", credentials: "include", cache: "no-store" })
    } catch {
      /* clear locally anyway */
    }
    localStorage.removeItem("admin_user")
    location.replace("/login")
  }

  const problems = (config?.problems || []).filter((p) => p && p.message)

  /* ---------------- render ---------------- */
  if (booting) {
    return (
      <div className="min-h-dvh">
        <div className="mx-auto max-w-6xl space-y-6 px-4 py-12 sm:px-6">
          <Skeleton className="h-9 w-64" />
          <Skeleton className="h-4 w-96 max-w-full" />
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
            <Skeleton className="h-96 rounded-xl" />
            <Skeleton className="h-64 rounded-xl" />
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-dvh">
      <AppHeader
        userName={userName}
        brandName={config?.siteName || "Telegraph-Image"}
        dark={dark}
        onToggleTheme={toggle}
        onLogout={logout}
        showAdmin={config?.showAdminEntry !== false}
      >
        <div className="ml-1 hidden items-center gap-2 sm:flex">
          <Badge variant="outline" size="sm" className="gap-1.5 bg-card text-muted-foreground">
            <span
              className={"size-1.5 rounded-full " + (config?.ready ? "bg-success" : "bg-warning")}
            />
            {configFailed ? "配置不可用" : config?.ready ? "服务正常" : "配置待完善"}
          </Badge>
          <Badge variant="outline" size="sm" className="hidden bg-card sm:inline-flex">
            {provider === "r2" ? "Cloudflare R2" : "Telegram"}
          </Badge>
        </div>
      </AppHeader>

      <main className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 sm:py-10">
        <div className="max-w-2xl">
          <span className="inline-flex items-center gap-2 rounded-full border border-border bg-card px-2.5 py-1 text-[11px] font-medium text-muted-foreground">
            <span className="app-pulse size-1.5 rounded-full bg-success" />
            开源图床 · 自托管
          </span>
          <h1 className="mt-5 text-[1.875rem] leading-[1.1] font-semibold tracking-[-0.035em] text-balance sm:text-[3.25rem] sm:leading-[1.04]">
            上传一次，随处引用
          </h1>
          <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-muted-foreground">
            文件直接进入你的存储后端，返回可长期使用的直链。支持拖拽、粘贴与远程抓取。
          </p>
        </div>

        {problems.length ? (
          <Alert variant="destructive" className="mt-6">
            <AlertTitle>部署配置还有 {problems.length} 项待完善，上传可能失败</AlertTitle>
            <AlertDescription>
              <ul className="list-disc space-y-0.5 pl-4">
                {problems.slice(0, 4).map((problem, index) => (
                  <li key={index}>{problem.message || problem.code}</li>
                ))}
              </ul>
            </AlertDescription>
          </Alert>
        ) : null}

        <div className="mt-6 grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
          <Card className="flex flex-col">
            <CardHeader>
              <CardTitle>上传文件</CardTitle>
              <CardDescription>
                图片、视频、音频与 PDF · 单文件 ≤ {Math.round(maxBytes / 1048576)}MB
              </CardDescription>
            </CardHeader>

            <CardContent className="flex flex-1 flex-col gap-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Tabs value={mode} onValueChange={(value) => setMode(String(value))}>
                  <TabsList>
                    <TabsTrigger value="file">
                      <UploadCloudIcon />
                      本地上传
                    </TabsTrigger>
                    <TabsTrigger value="url">
                      <LinkIcon />
                      链接上传
                    </TabsTrigger>
                  </TabsList>
                </Tabs>

                <div className="flex gap-1.5">
                  {[
                    { value: "telegram", label: "Telegram" },
                    { value: "r2", label: "R2" },
                  ].map((option) => {
                    const active = provider === option.value
                    return (
                      <button
                        key={option.value}
                        type="button"
                        onClick={() => setProvider(option.value)}
                        className={
                          "flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors " +
                          (active
                            ? "border-foreground bg-foreground text-background"
                            : "border-border text-muted-foreground hover:bg-muted hover:text-foreground")
                        }
                      >
                        {active ? <CheckIcon className="size-3.5" /> : null}
                        {option.label}
                      </button>
                    )
                  })}
                </div>
              </div>

              {mode === "file" ? (
                <>
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => fileInputRef.current?.click()}
                    onKeyDown={(event) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault()
                        fileInputRef.current?.click()
                      }
                    }}
                    onDragOver={(event) => {
                      event.preventDefault()
                      setDragging(true)
                    }}
                    onDragLeave={() => setDragging(false)}
                    onDrop={(event) => {
                      event.preventDefault()
                      setDragging(false)
                      addFiles(event.dataTransfer.files)
                    }}
                    data-dragging={dragging}
                    className="app-dropzone flex min-h-[264px] flex-1 cursor-pointer flex-col items-center justify-center gap-3 px-6 py-10 text-center outline-none focus-visible:ring-3 focus-visible:ring-ring/30"
                  >
                    <span className="flex size-12 items-center justify-center rounded-xl border border-border bg-card text-foreground shadow-xs">
                      <UploadCloudIcon className="size-5" />
                    </span>
                    <span className="text-base font-semibold tracking-tight">
                      拖拽文件到这里
                    </span>
                    <span className="max-w-md text-[13px] leading-relaxed text-muted-foreground">
                      或点击选择文件，也可以直接 Ctrl/⌘ + V 粘贴剪贴板里的图片
                    </span>
                    <span className="mt-1 rounded-md bg-foreground px-3.5 py-2 text-xs font-medium text-background">
                      选择文件
                    </span>
                  </div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept="image/*,video/*,audio/*,application/pdf"
                    className="hidden"
                    onChange={(event) => {
                      addFiles(event.target.files)
                      event.target.value = ""
                    }}
                  />
                </>
              ) : (
                <div className="flex gap-2">
                  <Input
                    type="url"
                    inputMode="url"
                    placeholder="https://example.com/image.jpg"
                    value={remoteUrl}
                    onChange={(event) => setRemoteUrl(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") uploadRemote()
                    }}
                  />
                  <Button onClick={uploadRemote} disabled={remotePending}>
                    {remotePending ? <Loader2Icon className="animate-spin" /> : <LinkIcon />}
                    抓取
                  </Button>
                </div>
              )}

              {items.length ? (
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-3 text-xs text-muted-foreground">
                    <span>
                      {doneItems.length} / {items.length} 已完成
                      {failedCount ? ` · ${failedCount} 个失败` : ""}
                    </span>
                    <span className="tabular-nums">{aggregate}%</span>
                  </div>
                  <Progress value={aggregate} className="[&_[data-slot=progress-track]]:h-1" />
                </div>
              ) : null}

              {items.length > 0 ? (
                <div className="space-y-2">
                  {items.map((item) => {
                    const Icon = iconFor(item.type)
                    return (
                      <div
                        key={item.id}
                        className="flex items-start gap-3 rounded-lg border border-border bg-card p-2.5"
                      >
                        <div className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted">
                          {item.thumb ? (
                            <img src={item.thumb} alt="" className="size-full object-cover" />
                          ) : (
                            <Icon className="size-4 text-muted-foreground" />
                          )}
                        </div>

                        <div className="min-w-0 flex-1 space-y-1.5">
                          <div className="flex items-center gap-2">
                            <p className="min-w-0 flex-1 truncate text-sm font-medium">{item.name}</p>
                            <StatusBadge item={item} />
                          </div>
                          <p className="truncate text-xs text-muted-foreground">
                            {item.size ? formatBytes(item.size) : "远程文件"}
                            {item.error ? ` · ${item.error}` : ""}
                          </p>

                          {item.status !== "done" ? (
                            <Progress
                              value={item.progress}
                              className="[&_[data-slot=progress-track]]:h-1"
                            />
                          ) : (
                            <div className="flex gap-1.5">
                              <Input
                                readOnly
                                value={linkFor(item.src || "")}
                                className="app-field-sm font-mono"
                                onFocus={(event) => event.currentTarget.select()}
                              />
                              <Button
                                variant="outline"
                                size="icon-sm"
                                onClick={() => copy(linkFor(item.src || ""))}
                                aria-label="复制链接"
                              >
                                <CopyIcon />
                              </Button>
                              <Button
                                variant="outline"
                                size="icon-sm"
                                onClick={() => window.open(item.src, "_blank", "noopener")}
                                aria-label="打开链接"
                              >
                                <ExternalLinkIcon />
                              </Button>
                            </div>
                          )}
                        </div>

                        <div className="shrink-0">
                          {item.status === "done" ? (
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              onClick={() => window.open(item.src, "_blank", "noopener")}
                              aria-label="打开"
                            >
                              <ExternalLinkIcon />
                            </Button>
                          ) : item.status === "fail" || item.status === "cancel" ? (
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              onClick={() => retryItem(item)}
                              aria-label="重试"
                            >
                              <RotateCwIcon />
                            </Button>
                          ) : (
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              onClick={() => cancelItem(item)}
                              aria-label="取消"
                            >
                              <XIcon />
                            </Button>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              ) : null}

              {doneItems.length ? (
                <>
                  <Separator />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap gap-1">
                      {FORMATS.map((option) => (
                        <Button
                          key={option.value}
                          variant={format === option.value ? "secondary" : "ghost"}
                          size="xs"
                          onClick={() => setFormat(option.value)}
                        >
                          {option.label}
                        </Button>
                      ))}
                    </div>
                    <div className="flex gap-1.5">
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() =>
                          copy(doneItems.map((item) => linkFor(item.src || "")).join("\n"), `已复制 ${doneItems.length} 条链接`)
                        }
                      >
                        <CopyIcon />
                        复制全部
                      </Button>
                      <Button variant="ghost" size="sm" onClick={clearAll}>
                        <Trash2Icon />
                        清空
                      </Button>
                    </div>
                  </div>
                </>
              ) : null}
            </CardContent>
          </Card>

          <div className="flex flex-col gap-4">
            <Card>
              <CardHeader className="pb-0">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-sm">本次会话</CardTitle>
                  <span className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
                    <span className="app-pulse size-1.5 rounded-full bg-success" />
                    实时
                  </span>
                </div>
              </CardHeader>
              <CardContent className="p-0">
                <div className="mt-4 grid grid-cols-3 divide-x border-y">
                  <Metric label="成功" value={String(doneItems.length)} tone="ok" />
                  <Metric label="失败" value={String(failedCount)} tone={failedCount ? "bad" : "muted"} />
                  <Metric label="流量" value={formatBytes(totalBytes)} tone="muted" />
                </div>

                <div className="space-y-2.5 px-5 py-4 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">存储位置</span>
                    <span className="font-medium">{provider === "r2" ? "Cloudflare R2" : "Telegram"}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">短链</span>
                    <span className="font-medium">{config?.enableShortUrls ? "已开启" : "未开启"}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-muted-foreground">并发数</span>
                    <span className="font-medium">{MAX_CONCURRENT}</span>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-sm">使用提示</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-xs text-muted-foreground">
                <Tip icon={ZapIcon}>上传完成后可切换 URL / Markdown / HTML / BBCode 再复制。</Tip>
                <Tip icon={CopyIcon}>支持直接粘贴截图，文件会立即进入上传队列。</Tip>
                <Tip icon={ExternalLinkIcon}>访问 /file/文件名 即可拿到原始文件，短链会额外生成。</Tip>
              </CardContent>
            </Card>
          </div>
        </div>
      </main>

      <AppFooter brandName={config?.siteName} />

      {toast ? (
        <div className="pointer-events-none fixed inset-x-0 bottom-6 z-50 flex justify-center px-4 sm:bottom-8">
          <div
            className={
              "flex items-center gap-2.5 rounded-lg border px-3.5 py-2.5 text-sm font-medium shadow-lg " +
              (toast.tone === "bad"
                ? "border-destructive/30 bg-destructive text-destructive-foreground"
                : "border-border bg-foreground text-background")
            }
          >
            {toast.tone === "bad" ? <XIcon className="size-4" /> : <CheckIcon className="size-4" />}
            {toast.text}
          </div>
        </div>
      ) : null}
    </div>
  )
}

function StatusBadge({ item }: { item: UploadItem }) {
  if (item.status === "done") return <Badge variant="success" size="sm">完成</Badge>
  if (item.status === "fail") return <Badge variant="destructive" size="sm">失败</Badge>
  if (item.status === "cancel") return <Badge variant="secondary" size="sm">已取消</Badge>
  if (item.status === "uploading")
    return (
      <Badge variant="info" size="sm">
        {item.progress >= 96 ? "处理中" : `${item.progress}%`}
      </Badge>
    )
  return <Badge variant="secondary" size="sm">排队</Badge>
}

function Metric({ label, value, tone }: { label: string; value: string; tone: "ok" | "bad" | "muted" }) {
  return (
    <div className="px-4 py-3 text-center">
      <p
        className={
          "text-lg font-semibold tabular-nums " +
          (tone === "bad" ? "text-destructive" : "")
        }
      >
        {value}
      </p>
      <p className="mt-0.5 text-[11px] text-muted-foreground">{label}</p>
    </div>
  )
}

function Tip({ icon: Icon, children }: { icon: typeof ZapIcon; children: React.ReactNode }) {
  return (
    <div className="flex gap-2.5">
      <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-md border border-border bg-card text-foreground">
        <Icon className="size-3.5" />
      </span>
      <p className="leading-relaxed">{children}</p>
    </div>
  )
}

async function makeThumb(file: File): Promise<string> {
  try {
    if ("createImageBitmap" in window) {
      const bitmap = await createImageBitmap(file, {
        resizeWidth: 96,
        resizeHeight: 96,
        resizeQuality: "low",
      })
      const canvas = document.createElement("canvas")
      canvas.width = bitmap.width
      canvas.height = bitmap.height
      canvas.getContext("2d")?.drawImage(bitmap, 0, 0)
      bitmap.close?.()
      return canvas.toDataURL("image/jpeg", 0.72)
    }
  } catch {
    /* fall through to blob url */
  }
  try {
    return URL.createObjectURL(file)
  } catch {
    return ""
  }
}
