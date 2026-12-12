import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  ArrowDownWideNarrowIcon,
  CheckIcon,
  CopyIcon,
  DownloadIcon,
  HeartIcon,
  ImageIcon,
  ImagesIcon,
  LayoutGridIcon,
  LinkIcon,
  ListIcon,
  Loader2Icon,
  LockIcon,
  PencilIcon,
  RefreshCwIcon,
  SearchIcon,
  Trash2Icon,
  UnlockIcon,
  UploadIcon,
  XIcon,
} from "lucide-react"

import { AppFooter } from "@/components/app-footer"
import { AppHeader } from "@/components/app-header"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useTheme } from "@/lib/theme"
import { copyText, formatBytes, formatDate } from "@/lib/utils"

const PAGE = 48
const PAGE_MOBILE = 24

type FileMeta = {
  fileName: string
  fileSize: number
  TimeStamp: number
  liked: boolean
  ListType: string
  shortId: string
}

type FileItem = { name: string; metadata: FileMeta }

type View = "list" | "card" | "waterfall"
type Sort = "dateDesc" | "nameAsc" | "sizeDesc"
type Filter = "all" | "favorites" | "blocked" | "unblocked"

const IMAGE_EXT = /^(jpg|jpeg|png|gif|webp|bmp|svg|ico|avif|apng)$/i
const VIDEO_EXT = /^(mp4|webm|ogg|mov|m4v|mkv)$/i

function ext(name: string) {
  const match = /\.([a-z0-9]+)$/i.exec(name || "")
  return match ? match[1].toLowerCase() : ""
}

const isImage = (name: string) => IMAGE_EXT.test(ext(name))
const isVideo = (name: string) => VIDEO_EXT.test(ext(name))
const typeLabel = (name: string) => (ext(name) || "file").toUpperCase()

function normalize(list: unknown): FileItem[] {
  if (!Array.isArray(list)) return []
  return list.map((raw) => {
    const file = raw as { name?: string; metadata?: Partial<FileMeta> }
    const meta = file.metadata || {}
    return {
      name: file.name || "",
      metadata: {
        fileName: meta.fileName || file.name || "",
        fileSize: meta.fileSize || 0,
        TimeStamp: meta.TimeStamp || 0,
        liked: meta.liked === true,
        ListType: meta.ListType || "None",
        shortId: meta.shortId || "",
      },
    }
  })
}

function useIsMobile() {
  const [mobile, setMobile] = useState(() => window.innerWidth < 640)
  useEffect(() => {
    const media = window.matchMedia("(max-width: 639px)")
    const onChange = () => setMobile(media.matches)
    media.addEventListener("change", onChange)
    return () => media.removeEventListener("change", onChange)
  }, [])
  return mobile
}

export default function AdminPage() {
  const { dark, toggle } = useTheme()
  const isMobile = useIsMobile()

  const [userName, setUserName] = useState("Admin")
  const [all, setAll] = useState<FileItem[]>([])
  const [loading, setLoading] = useState(true)
  const [query, setQuery] = useState("")
  const [sort, setSort] = useState<Sort>("dateDesc")
  const [filter, setFilter] = useState<Filter>("all")
  const [view, setView] = useState<View>(() => {
    const saved = localStorage.getItem("admin_view")
    return saved === "card" || saved === "waterfall" ? saved : "list"
  })
  const [limit, setLimit] = useState(() => (window.innerWidth < 640 ? PAGE_MOBILE : PAGE))
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [provider, setProvider] = useState("telegram")
  const [r2Available, setR2Available] = useState(false)
  const [siteName, setSiteName] = useState("")

  const [preview, setPreview] = useState<FileItem | null>(null)
  const [renaming, setRenaming] = useState<FileItem | null>(null)
  const [renameValue, setRenameValue] = useState("")
  const [confirm, setConfirm] = useState<{
    title: string
    description: string
    action: () => void
  } | null>(null)
  const [toast, setToast] = useState<{ text: string; tone: "ok" | "bad" } | null>(null)
  const [uploading, setUploading] = useState(0)

  const toastTimer = useRef(0)
  const filePicker = useRef<HTMLInputElement>(null)
  const sentinel = useRef<HTMLDivElement>(null)
  const dragDepth = useRef(0)

  const notify = useCallback((text: string, tone: "ok" | "bad" = "ok") => {
    setToast({ text, tone })
    window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(null), 2600)
  }, [])

  /* ---------------- data ---------------- */
  const load = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true)
      try {
        const res = await fetch("/api/manage/list?limit=1000", {
          credentials: "include",
          cache: "no-store",
        })
        if (res.status === 401) {
          location.replace("/login?next=/admin")
          return
        }
        const data = await res.json()
        setAll(normalize(data.keys))
        setLimit(window.innerWidth < 640 ? PAGE_MOBILE : PAGE)
        if (silent) notify(`已刷新 · ${normalize(data.keys).length} 个文件`)
      } catch {
        notify("加载失败，请检查网络", "bad")
      } finally {
        setLoading(false)
      }
    },
    [notify]
  )

  useEffect(() => {
    setUserName(localStorage.getItem("admin_user") || "Admin")
    load()
    fetch("/api/config", { cache: "no-store" })
      .then((res) => res.json())
      .then((config) => {
        setProvider(config?.setup?.storageProvider === "r2" ? "r2" : "telegram")
        setR2Available(config?.setup?.storageProvider === "r2")
        if (typeof config?.siteName === "string") setSiteName(config.siteName)
      })
      .catch(() => {})
  }, [load])

  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    let out = all.filter((file) => {
      if (keyword && !(file.metadata.fileName || file.name).toLowerCase().includes(keyword)) return false
      if (filter === "favorites") return file.metadata.liked
      if (filter === "blocked") return file.metadata.ListType === "Block"
      if (filter === "unblocked") return file.metadata.ListType === "White"
      return true
    })
    out = out.slice().sort((a, b) => {
      if (sort === "nameAsc") {
        return (a.metadata.fileName || a.name).localeCompare(b.metadata.fileName || b.name, "zh-CN")
      }
      if (sort === "sizeDesc") return b.metadata.fileSize - a.metadata.fileSize
      return (b.metadata.TimeStamp || 0) - (a.metadata.TimeStamp || 0)
    })
    return out
  }, [all, filter, query, sort])

  const visible = useMemo(
    () => filtered.filter((file) => (view === "waterfall" ? isImage(file.name) : true)).slice(0, limit),
    [filtered, limit, view]
  )

  /* ---------------- infinite scroll ---------------- */
  useEffect(() => {
    const node = sentinel.current
    if (!node) return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setLimit((prev) => (prev < filtered.length ? prev + (isMobile ? PAGE_MOBILE : PAGE) : prev))
        }
      },
      { rootMargin: "600px 0px" }
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [filtered.length, isMobile, view])

  /* ---------------- kpis ---------------- */
  const kpi = useMemo(() => {
    const startOfDay = new Date()
    startOfDay.setHours(0, 0, 0, 0)
    let bytes = 0
    let liked = 0
    let blocked = 0
    let today = 0
    for (const file of all) {
      bytes += file.metadata.fileSize || 0
      if (file.metadata.liked) liked += 1
      if (file.metadata.ListType === "Block") blocked += 1
      if ((file.metadata.TimeStamp || 0) >= startOfDay.getTime()) today += 1
    }
    return { total: all.length, bytes, liked, blocked, today }
  }, [all])

  /* ---------------- mutations ---------------- */
  const patchFile = useCallback((name: string, patch: Partial<FileMeta>) => {
    setAll((prev) =>
      prev.map((file) => (file.name === name ? { ...file, metadata: { ...file.metadata, ...patch } } : file))
    )
  }, [])

  const fileLink = (file: FileItem) =>
    `${location.origin}/file/${file.metadata.shortId || file.name}`

  async function actCopy(file: FileItem) {
    const ok = await copyText(fileLink(file))
    notify(ok ? "链接已复制" : "复制失败，请手动打开", ok ? "ok" : "bad")
  }

  async function actLike(file: FileItem) {
    const next = !file.metadata.liked
    patchFile(file.name, { liked: next })
    try {
      const res = await fetch(`/api/manage/toggleLike/${encodeURIComponent(file.name)}`, {
        credentials: "include",
      })
      const data = await res.json()
      if (!data.success) throw new Error("failed")
      notify(next ? "已收藏" : "已取消收藏")
    } catch {
      patchFile(file.name, { liked: !next })
      notify("操作失败", "bad")
    }
  }

  function actBlock(file: FileItem) {
    const blocked = file.metadata.ListType === "Block"
    const target = blocked ? "white" : "block"
    setConfirm({
      title: blocked ? "移出黑名单" : "加入黑名单",
      description: `确定将「${file.metadata.fileName || file.name}」${blocked ? "移出黑名单" : "加入黑名单"}吗？`,
      action: async () => {
        try {
          const res = await fetch(`/api/manage/${target}/${encodeURIComponent(file.name)}`, {
            credentials: "include",
          })
          if (!res.ok) throw new Error("failed")
          patchFile(file.name, { ListType: blocked ? "White" : "Block" })
          notify(`已${blocked ? "移出" : "加入"}黑名单`)
        } catch {
          notify("操作失败", "bad")
        }
      },
    })
  }

  function actDelete(file: FileItem) {
    setConfirm({
      title: "删除记录",
      description: `将从列表移除「${file.metadata.fileName || file.name}」，源文件不会被删除。`,
      action: async () => {
        try {
          const res = await fetch(`/api/manage/delete/${encodeURIComponent(file.name)}`, {
            credentials: "include",
          })
          if (!res.ok) throw new Error("failed")
          setAll((prev) => prev.filter((entry) => entry.name !== file.name))
          setSelected((prev) => {
            const next = new Set(prev)
            next.delete(file.name)
            return next
          })
          notify("已删除")
        } catch {
          notify("删除失败", "bad")
        }
      },
    })
  }

  function actRename(file: FileItem) {
    setRenaming(file)
    setRenameValue(file.metadata.fileName || file.name)
  }

  async function submitRename() {
    if (!renaming) return
    const value = renameValue.trim()
    if (!value || value.length > 64) {
      notify("文件名需为 1–64 个字符", "bad")
      return
    }
    const target = renaming
    setRenaming(null)
    try {
      const res = await fetch(
        `/api/manage/editName/${encodeURIComponent(target.name)}?newName=${encodeURIComponent(value)}`,
        { credentials: "include" }
      )
      const data = await res.json()
      if (!data.success) throw new Error("failed")
      patchFile(target.name, { fileName: value })
      notify("已重命名")
    } catch {
      notify("重命名失败", "bad")
    }
  }

  /* ---------------- batch ---------------- */
  function togglePick(name: string) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(name)) next.delete(name)
      else next.add(name)
      return next
    })
  }

  function toggleAll() {
    setSelected((prev) => {
      if (prev.size === filtered.length) return new Set()
      return new Set(filtered.map((file) => file.name))
    })
  }

  async function batchCopy() {
    const links = Array.from(selected)
      .map((id) => {
        const file = all.find((entry) => entry.name === id)
        return file ? fileLink(file) : ""
      })
      .filter(Boolean)
      .join("\n")
    const ok = await copyText(links)
    notify(ok ? `已复制 ${selected.size} 条链接` : "复制失败", ok ? "ok" : "bad")
  }

  function batchMark(type: "block" | "white") {
    const ids = Array.from(selected)
    Promise.all(
      ids.map((id) =>
        fetch(`/api/manage/${type}/${encodeURIComponent(id)}`, { credentials: "include" })
          .then((res) => (res.ok ? id : null))
          .catch(() => null)
      )
    ).then((results) => {
      const ok = results.filter((id): id is string => Boolean(id))
      ok.forEach((id) => patchFile(id, { ListType: type === "block" ? "Block" : "White" }))
      setSelected(new Set())
      notify(`已处理 ${ok.length} 个文件`, ok.length ? "ok" : "bad")
    })
  }

  function batchDelete() {
    const ids = Array.from(selected)
    setConfirm({
      title: "批量删除",
      description: `将移除选中的 ${ids.length} 条记录（不删除源文件）。`,
      action: () =>
        Promise.all(
          ids.map((id) =>
            fetch(`/api/manage/delete/${encodeURIComponent(id)}`, { credentials: "include" })
              .then((res) => (res.ok ? id : null))
              .catch(() => null)
          )
        ).then((results) => {
          const ok = new Set(results.filter((id): id is string => Boolean(id)))
          setAll((prev) => prev.filter((file) => !ok.has(file.name)))
          setSelected(new Set())
          notify(`已删除 ${ok.size} 条记录`)
        }),
    })
  }

  function batchDownload() {
    Array.from(selected).forEach((id, index) => {
      setTimeout(() => {
        const file = all.find((entry) => entry.name === id)
        const anchor = document.createElement("a")
        anchor.href = `/file/${id}`
        anchor.download = file?.metadata.fileName || id
        document.body.appendChild(anchor)
        anchor.click()
        anchor.remove()
      }, index * 600)
    })
    notify(`开始下载 ${selected.size} 个文件`)
  }

  /* ---------------- upload ---------------- */
  function enqueue(files: FileList | File[] | null) {
    const list = Array.from(files || []).filter(
      (file) => /^(image|video)\//.test(file.type) || /\.(jpe?g|png|gif|webp|avif|bmp|svg|mp4|webm|mov)$/i.test(file.name)
    )
    if (!list.length) {
      notify("仅支持图片或视频文件", "bad")
      return
    }
    const accepted = list.filter((file) => file.size <= 20 * 1024 * 1024)
    if (accepted.length < list.length) notify(`${list.length - accepted.length} 个文件超过 20MB`, "bad")
    if (!accepted.length) return

    setUploading((prev) => prev + accepted.length)
    let success = 0
    let failed = 0

    accepted.forEach((file) => {
      const form = new FormData()
      form.append("file", file)
      form.append("provider", provider)
      fetch("/upload", { method: "POST", body: form, credentials: "include" })
        .then(async (res) => {
          const data = await res.json().catch(() => null)
          if (!res.ok) throw new Error((data && (data.error || data.message)) || `HTTP ${res.status}`)
          return data
        })
        .then((data) => {
          const entry = Array.isArray(data) ? data[0] : data
          if (entry?.warning) notify(entry.warning, "bad")
          if (!entry?.src) throw new Error("返回数据缺少文件地址")
          success += 1
          setAll((prev) => [
            {
              name: entry.src.replace(/^\/file\//, ""),
              metadata: {
                fileName: file.name,
                fileSize: file.size,
                TimeStamp: Date.now(),
                liked: false,
                ListType: "None",
                shortId: "",
              },
            },
            ...prev,
          ])
        })
        .catch(() => {
          failed += 1
        })
        .finally(() => {
          setUploading((prev) => {
            const next = prev - 1
            if (next === 0) {
              if (failed) notify(`上传完成 · 成功 ${success}，失败 ${failed}`, "bad")
              else notify(`上传完成 · 成功 ${success} 个`)
            }
            return next
          })
        })
    })
  }

  useEffect(() => {
    const onDragEnter = (event: DragEvent) => {
      if (!Array.from(event.dataTransfer?.types || []).includes("Files")) return
      event.preventDefault()
      dragDepth.current += 1
      document.body.dataset.dragging = "1"
    }
    const onDragOver = (event: DragEvent) => {
      if (Array.from(event.dataTransfer?.types || []).includes("Files")) event.preventDefault()
    }
    const onDragLeave = () => {
      dragDepth.current = Math.max(0, dragDepth.current - 1)
      if (dragDepth.current === 0) delete document.body.dataset.dragging
    }
    const onDrop = (event: DragEvent) => {
      if (!Array.from(event.dataTransfer?.types || []).includes("Files")) return
      event.preventDefault()
      dragDepth.current = 0
      delete document.body.dataset.dragging
      enqueue(event.dataTransfer?.files || null)
    }
    window.addEventListener("dragenter", onDragEnter)
    window.addEventListener("dragover", onDragOver)
    window.addEventListener("dragleave", onDragLeave)
    window.addEventListener("drop", onDrop)
    return () => {
      window.removeEventListener("dragenter", onDragEnter)
      window.removeEventListener("dragover", onDragOver)
      window.removeEventListener("dragleave", onDragLeave)
      window.removeEventListener("drop", onDrop)
    }
  }, [provider])

  /* ---------------- misc ---------------- */
  function switchView(next: View) {
    if (next === view) return
    if (next !== "card" && selected.size) setSelected(new Set())
    setView(next)
    localStorage.setItem("admin_view", next)
    setLimit(window.innerWidth < 640 ? PAGE_MOBILE : PAGE)
  }

  async function logout() {
    try {
      await fetch("/api/logout", { method: "POST", credentials: "include", cache: "no-store" })
    } catch {
      /* ignore */
    }
    localStorage.removeItem("admin_user")
    location.replace("/login?next=/admin")
  }

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const tag = (document.activeElement && document.activeElement.tagName) || ""
      const typing = tag === "INPUT" || tag === "TEXTAREA"
      if (event.key === "Escape") {
        if (typing && document.activeElement instanceof HTMLElement) document.activeElement.blur()
        return
      }
      if (typing) return
      if (event.key === "/") {
        event.preventDefault()
        document.getElementById("admin-search")?.focus()
      }
    }
    document.addEventListener("keydown", onKey)
    return () => document.removeEventListener("keydown", onKey)
  }, [])

  const SORTS: { value: Sort; label: string }[] = [
    { value: "dateDesc", label: "时间倒序" },
    { value: "nameAsc", label: "名称升序" },
    { value: "sizeDesc", label: "大小倒序" },
  ]
  const FILTERS: { value: Filter; label: string }[] = [
    { value: "all", label: "全部文件" },
    { value: "favorites", label: "收藏" },
    { value: "blocked", label: "黑名单" },
    { value: "unblocked", label: "白名单" },
  ]

  /* ---------------- render ---------------- */
  return (
    <div className="min-h-dvh pb-32 lg:pb-10">
      <AppHeader
        userName={userName}
        dark={dark}
        onToggleTheme={toggle}
        onLogout={logout}
        showAdmin={false}
      >
        <div className="ml-2 flex items-center gap-2">
          <Badge variant="secondary" size="sm" className="hidden sm:inline-flex">
            管理台
          </Badge>
          {uploading ? (
            <Badge variant="info" size="sm">
              <Loader2Icon className="animate-spin" />
              上传中 {uploading}
            </Badge>
          ) : null}
        </div>
      </AppHeader>

      <main className="mx-auto w-full max-w-7xl px-4 py-5 sm:px-6 sm:py-8">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">文件管理</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              共 {filtered.length} 个文件
              {filtered.length > visible.length ? ` · 已显示 ${visible.length}` : ""}
            </p>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => load(true)}>
              <RefreshCwIcon />
              刷新
            </Button>
            <Button size="sm" onClick={() => filePicker.current?.click()}>
              <UploadIcon />
              上传
            </Button>
          </div>
        </div>

        <div className="mt-4 overflow-hidden rounded-xl border border-border bg-card">
          <div className="flex items-center justify-between gap-3 px-4 py-3 sm:px-5">
            <div>
              <p className="text-sm font-semibold tracking-tight">存储概览</p>
              <p className="mt-0.5 text-[11px] text-muted-foreground">
                {kpi.total ? `${kpi.total.toLocaleString("zh-CN")} 个文件 · 按当前后端统计` : "暂无文件记录"}
              </p>
            </div>
            <span className="hidden items-center gap-1.5 text-[11px] text-muted-foreground sm:inline-flex">
              <span className="app-pulse size-1.5 rounded-full bg-success" />
              实时
            </span>
          </div>
          <div className="grid grid-cols-2 border-t border-border lg:grid-cols-4">
            <Kpi tone="primary" label="文件总数" value={kpi.total} sub={kpi.today ? `今日新增 ${kpi.today} 个` : "今日暂无新增"} />
            <Kpi
              tone="neutral"
              label="占用空间"
              value={formatBytes(kpi.bytes)}
              sub={kpi.total ? `平均 ${formatBytes(kpi.bytes / kpi.total)}` : "按记录统计"}
            />
            <Kpi tone="tertiary" label="收藏" value={kpi.liked} sub="星标文件" />
            <Kpi tone="error" label="黑名单" value={kpi.blocked} sub="已拦截访问" />
          </div>
        </div>

        <div className="mt-5 flex flex-wrap items-center gap-2">
          <div className="relative w-full sm:w-72">
            <SearchIcon className="pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              id="admin-search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="搜索文件名…"
              className="app-search"
            />
          </div>

          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="outline" size="sm" />}>
              <ArrowDownWideNarrowIcon />
              {SORTS.find((item) => item.value === sort)?.label}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-40">
              {SORTS.map((item) => (
                <DropdownMenuItem key={item.value} onClick={() => setSort(item.value)}>
                  <CheckIcon className={sort === item.value ? "opacity-100" : "opacity-0"} />
                  {item.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="outline" size="sm" />}>
              <ListIcon />
              {FILTERS.find((item) => item.value === filter)?.label}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-40">
              {FILTERS.map((item) => (
                <DropdownMenuItem key={item.value} onClick={() => setFilter(item.value)}>
                  <CheckIcon className={filter === item.value ? "opacity-100" : "opacity-0"} />
                  {item.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          {r2Available ? (
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button variant="outline" size="sm" />}>
                {provider === "r2" ? "Cloudflare R2" : "Telegram"}
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44">
                <DropdownMenuItem onClick={() => setProvider("telegram")}>
                  <CheckIcon className={provider === "telegram" ? "opacity-100" : "opacity-0"} />
                  Telegram
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setProvider("r2")}>
                  <CheckIcon className={provider === "r2" ? "opacity-100" : "opacity-0"} />
                  Cloudflare R2
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}

          <div className="ml-auto hidden sm:block">
            <Tabs value={view} onValueChange={(value) => switchView(String(value) as View)}>
              <TabsList>
                <TabsTrigger value="list">
                  <ListIcon />
                  列表
                </TabsTrigger>
                <TabsTrigger value="card">
                  <LayoutGridIcon />
                  卡片
                </TabsTrigger>
                <TabsTrigger value="waterfall">
                  <ImagesIcon />
                  瀑布流
                </TabsTrigger>
              </TabsList>
            </Tabs>
          </div>
        </div>

        <div className="mt-4">
          {view === "card" && filtered.length ? (
            <div className="mb-3 flex items-center gap-2">
              <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                <Checkbox
                  checked={selected.size > 0 && selected.size === filtered.length}
                  onCheckedChange={toggleAll}
                />
                全选（{filtered.length}）
              </label>
            </div>
          ) : null}

          {loading ? (
            <div className="grid gap-2">
              {Array.from({ length: 6 }).map((_, index) => (
                <Skeleton key={index} className="h-[68px] rounded-lg" />
              ))}
            </div>
          ) : visible.length === 0 ? (
            <Empty className="border border-dashed bg-card/50">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <ImageIcon />
                </EmptyMedia>
                <EmptyTitle>{all.length ? "没有匹配的文件" : "这里还没有文件"}</EmptyTitle>
                <EmptyDescription>
                  {all.length ? "换个关键词或筛选条件试试。" : "拖拽图片到页面，或点击上传按钮开始。"}
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : view === "list" ? (
            <div className="space-y-2">
              {visible.map((file) => (
                <ListRow
                  key={file.name}
                  file={file}
                  onPreview={() => setPreview(file)}
                  onCopy={() => actCopy(file)}
                  onLike={() => actLike(file)}
                  onRename={() => actRename(file)}
                  onDelete={() => actDelete(file)}
                />
              ))}
            </div>
          ) : view === "card" ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {visible.map((file) => (
                <CardTile
                  key={file.name}
                  file={file}
                  picked={selected.has(file.name)}
                  onPick={() => togglePick(file.name)}
                  onPreview={() => setPreview(file)}
                  onCopy={() => actCopy(file)}
                  onLike={() => actLike(file)}
                  onRename={() => actRename(file)}
                  onBlock={() => actBlock(file)}
                />
              ))}
            </div>
          ) : (
            <div className="columns-2 gap-3 sm:columns-3 lg:columns-4 [&>*]:mb-3">
              {visible
                .filter((file) => isImage(file.name))
                .map((file) => (
                  <button
                    key={file.name}
                    type="button"
                    onClick={() => setPreview(file)}
                    data-testid="file-waterfall"
                    className="group relative block w-full overflow-hidden rounded-lg bg-muted"
                  >
                    <img
                      src={`/file/${file.name}`}
                      alt={file.metadata.fileName}
                      loading="lazy"
                      decoding="async"
                      style={{ opacity: 0, transition: "opacity .35s ease" }}
                      onLoad={(event) => {
                        event.currentTarget.style.opacity = "1"
                      }}
                      className="w-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                    />
                  </button>
                ))}
            </div>
          )}

          <div ref={sentinel} className="h-8" />
        </div>
      </main>

      <AppFooter brandName={siteName} className="max-w-7xl" />

      {/* mobile bottom navigation */}
      <nav
        data-testid="admin-tabbar"
        className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-background pb-[env(safe-area-inset-bottom)] sm:hidden"
      >
        <div className="grid grid-cols-3 px-2">
          {[
            { value: "list", label: "列表", icon: ListIcon },
            { value: "card", label: "卡片", icon: LayoutGridIcon },
            { value: "waterfall", label: "瀑布流", icon: ImagesIcon },
          ].map((item) => (
            <button
              key={item.value}
              type="button"
              onClick={() => switchView(item.value as View)}
              data-active={view === item.value}
              className="app-navbar-item"
            >
              <span className="app-navbar-icon">
                <item.icon className="size-5" />
              </span>
              {item.label}
            </button>
          ))}
        </div>
      </nav>

      <button
        type="button"
        onClick={() => filePicker.current?.click()}
        aria-label="上传文件"
        className={"fixed right-4 bottom-24 z-40 grid size-14 place-items-center rounded-2xl bg-foreground text-background shadow-lg transition-transform duration-200 active:scale-95 sm:hidden " + (selected.size ? "hidden" : "")}
      >
        <UploadIcon className="size-6" />
      </button>

      {/* batch bar */}
      {selected.size ? (
        <div className="fixed inset-x-0 bottom-[72px] z-40 px-3 sm:bottom-4 sm:left-1/2 sm:right-auto sm:-translate-x-1/2">
          <div className="flex items-center gap-1 rounded-lg border border-border bg-background p-1 shadow-lg">
            <span className="px-2 text-xs font-medium tabular-nums">已选 {selected.size}</span>
            <Button variant="ghost" size="icon-sm" onClick={batchCopy} aria-label="复制链接">
              <CopyIcon />
            </Button>
            <Button variant="ghost" size="icon-sm" onClick={batchDownload} aria-label="下载">
              <DownloadIcon />
            </Button>
            <Button variant="ghost" size="icon-sm" onClick={() => batchMark("white")} aria-label="白名单">
              <UnlockIcon />
            </Button>
            <Button variant="ghost" size="icon-sm" onClick={() => batchMark("block")} aria-label="黑名单">
              <LockIcon />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              className="text-destructive"
              onClick={batchDelete}
              aria-label="删除"
            >
              <Trash2Icon />
            </Button>
            <Button variant="ghost" size="icon-sm" onClick={() => setSelected(new Set())} aria-label="取消选择">
              <XIcon />
            </Button>
          </div>
        </div>
      ) : null}

      {/* upload drop hint */}
      <div className="pointer-events-none fixed inset-0 z-50 hidden items-center justify-center border-2 border-dashed border-primary bg-primary/10 backdrop-blur-[2px] [body[data-dragging]_&]:flex">
        <div className="rounded-xl bg-background px-5 py-3 text-sm font-medium shadow-lg">
          松开即可上传到 {provider === "r2" ? "Cloudflare R2" : "Telegram"}
        </div>
      </div>

      {/* preview */}
      <Dialog open={!!preview} onOpenChange={(open) => !open && setPreview(null)}>
        <DialogContent className="max-w-[calc(100%-2rem)]! gap-0! overflow-hidden p-0! sm:max-w-3xl!">
          <DialogHeader className="sr-only">
            <DialogTitle>{preview?.metadata.fileName}</DialogTitle>
            <DialogDescription>文件预览</DialogDescription>
          </DialogHeader>
          {preview ? (
            <div className="flex min-h-[240px] max-h-[80vh] items-center justify-center bg-muted p-3">
              {isVideo(preview.name) ? (
                <video src={`/file/${preview.name}`} controls autoPlay className="max-h-[74vh] w-auto rounded-xl" />
              ) : (
                <img
                  src={`/file/${preview.name}`}
                  alt={preview.metadata.fileName}
                  className="max-h-[74vh] w-auto rounded-xl object-contain shadow-sm"
                />
              )}
            </div>
          ) : null}
          {preview ? (
            <div className="flex flex-wrap items-center gap-2 border-t p-3">
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{preview.metadata.fileName}</p>
                <p className="text-xs text-muted-foreground">
                  {formatBytes(preview.metadata.fileSize)} · {formatDate(preview.metadata.TimeStamp)} ·{" "}
                  {typeLabel(preview.name)}
                </p>
              </div>
              <Button variant="outline" size="sm" onClick={() => actCopy(preview)}>
                <LinkIcon />
                复制链接
              </Button>
              <Button variant="outline" size="sm" onClick={() => actLike(preview)}>
                <HeartIcon className={preview.metadata.liked ? "fill-current" : ""} />
                {preview.metadata.liked ? "已收藏" : "收藏"}
              </Button>
              <Button size="sm" onClick={() => window.open(`/file/${preview.name}`, "_blank", "noopener")}>
                <DownloadIcon />
                打开原图
              </Button>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* rename */}
      <Dialog open={!!renaming} onOpenChange={(open) => !open && setRenaming(null)}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>修改文件名</DialogTitle>
            <DialogDescription>只改展示名称，不影响文件地址。</DialogDescription>
          </DialogHeader>
          <Input
            value={renameValue}
            onChange={(event) => setRenameValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") submitRename()
            }}
            maxLength={64}
            autoFocus
          />
          <div className="flex justify-end gap-2">
            <Button variant="outline" size="sm" onClick={() => setRenaming(null)}>
              取消
            </Button>
            <Button size="sm" onClick={submitRename}>
              保存
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* confirm */}
      <AlertDialog open={!!confirm} onOpenChange={(open) => !open && setConfirm(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{confirm?.title}</AlertDialogTitle>
            <AlertDialogDescription>{confirm?.description}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                confirm?.action()
                setConfirm(null)
              }}
            >
              确定
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <input
        ref={filePicker}
        type="file"
        multiple
        accept="image/*,video/*"
        className="hidden"
        onChange={(event) => {
          enqueue(event.target.files)
          event.target.value = ""
        }}
      />

      {toast ? (
        <div className="pointer-events-none fixed inset-x-0 bottom-24 z-50 flex justify-center px-4 sm:bottom-8">
          <div
            className={
              "rounded-full px-4 py-2 text-sm shadow-lg ring-1 " +
              (toast.tone === "bad"
                ? "bg-destructive text-white ring-destructive/30"
                : "bg-foreground text-background ring-foreground/20")
            }
          >
            {toast.text}
          </div>
        </div>
      ) : null}
    </div>
  )
}

function Kpi({
  label,
  value,
  sub,
  tone = "primary",
}: {
  label: string
  value: string | number
  sub: string
  tone?: "primary" | "secondary" | "tertiary" | "error" | "neutral"
}) {
  return (
    <div
      data-tone={tone}
      className="-mt-px -ml-px border-t border-l border-border px-4 py-4 sm:px-5"
    >
      <p className="text-[11px] font-medium text-muted-foreground">{label}</p>
      <p className="mt-1.5 text-[1.375rem] font-semibold tracking-tight tabular-nums sm:text-2xl">
        {typeof value === "number" ? value.toLocaleString("zh-CN") : value}
      </p>
      <p className="mt-1 text-[11px] text-muted-foreground">{sub}</p>
    </div>
  )
}

function ListRow({
  file,
  onPreview,
  onCopy,
  onLike,
  onRename,
  onDelete,
}: {
  file: FileItem
  onPreview: () => void
  onCopy: () => void
  onLike: () => void
  onRename: () => void
  onDelete: () => void
}) {
  return (
    <div data-testid="file-row" className="group flex items-center gap-3 rounded-lg border border-border bg-card p-2 transition-colors hover:bg-muted/60">
      <button
        type="button"
        onClick={onPreview}
        className="flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-md bg-muted"
      >
        {isImage(file.name) ? (
          <img
            src={`/file/${file.name}`}
            alt=""
            loading="lazy"
            decoding="async"
            style={{ opacity: 0, transition: "opacity .3s ease" }}
            onLoad={(event) => {
              event.currentTarget.style.opacity = "1"
            }}
            className="size-full object-cover"
          />
        ) : isVideo(file.name) ? (
          <video src={`/file/${file.name}`} preload="metadata" muted className="size-full object-cover" />
        ) : (
          <span className="text-[10px] font-semibold text-muted-foreground">{typeLabel(file.name)}</span>
        )}
      </button>

      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <p className="truncate text-sm font-medium">{file.metadata.fileName}</p>
          {file.metadata.ListType === "Block" ? (
            <Badge variant="destructive" size="sm">黑名单</Badge>
          ) : file.metadata.ListType === "White" ? (
            <Badge variant="success" size="sm">白名单</Badge>
          ) : null}
          {file.metadata.liked ? <Badge variant="secondary" size="sm">收藏</Badge> : null}
        </div>
        <p className="mt-0.5 truncate text-xs text-muted-foreground">
          {formatBytes(file.metadata.fileSize)} · {formatDate(file.metadata.TimeStamp)} · {typeLabel(file.name)}
        </p>
      </div>

      <div className="flex items-center gap-0.5">
        <Button variant="ghost" size="icon-sm" onClick={onCopy} aria-label="复制链接">
          <CopyIcon />
        </Button>
        <Button variant="ghost" size="icon-sm" onClick={onLike} aria-label="收藏">
          <HeartIcon className={file.metadata.liked ? "fill-current" : ""} />
        </Button>
        <Button variant="ghost" size="icon-sm" onClick={onRename} aria-label="重命名">
          <PencilIcon />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={onDelete}
          className="text-destructive"
          aria-label="删除"
        >
          <Trash2Icon />
        </Button>
      </div>
    </div>
  )
}

function CardTile({
  file,
  picked,
  onPick,
  onPreview,
  onCopy,
  onLike,
  onRename,
  onBlock,
}: {
  file: FileItem
  picked: boolean
  onPick: () => void
  onPreview: () => void
  onCopy: () => void
  onLike: () => void
  onRename: () => void
  onBlock: () => void
}) {
  return (
    <div
      data-testid="file-card"
      className={
        "group overflow-hidden rounded-xl border border-border bg-card transition-shadow hover:shadow-md " +
        (picked ? "ring-1 ring-foreground ring-offset-1 ring-offset-background" : "")
      }
    >
      <div className="relative aspect-[4/3] bg-muted">
        <button type="button" onClick={onPreview} className="block size-full">
          {isImage(file.name) ? (
            <img
              src={`/file/${file.name}`}
              alt=""
              loading="lazy"
              decoding="async"
              style={{ opacity: 0, transition: "opacity .35s ease" }}
              onLoad={(event) => {
                event.currentTarget.style.opacity = "1"
              }}
              className="size-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
            />
          ) : isVideo(file.name) ? (
            <video src={`/file/${file.name}`} preload="metadata" muted className="size-full object-cover" />
          ) : (
            <span className="flex size-full items-center justify-center text-xs font-semibold text-muted-foreground">
              {typeLabel(file.name)}
            </span>
          )}
        </button>

        <div
          className="absolute top-2 left-2"
          onClick={(event) => {
            event.stopPropagation()
            onPick()
          }}
        >
          <Checkbox
            checked={picked}
            className="app-checkbox-overlay"
            aria-label="选择"
          />
        </div>

        {file.metadata.ListType === "Block" ? (
          <Badge variant="destructive" size="sm" className="absolute top-2 right-2">
            黑名单
          </Badge>
        ) : file.metadata.liked ? (
          <Badge variant="secondary" size="sm" className="absolute top-2 right-2">
            收藏
          </Badge>
        ) : null}
      </div>

      <div className="space-y-2 p-2.5">
        <div>
          <p className="truncate text-sm font-medium" title={file.metadata.fileName}>
            {file.metadata.fileName}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {formatBytes(file.metadata.fileSize)} · {formatDate(file.metadata.TimeStamp)}
          </p>
        </div>
        <div className="flex items-center gap-0.5">
          <Button variant="ghost" size="icon-xs" onClick={onCopy} aria-label="复制链接">
            <CopyIcon />
          </Button>
          <Button variant="ghost" size="icon-xs" onClick={onLike} aria-label="收藏">
            <HeartIcon className={file.metadata.liked ? "fill-current" : ""} />
          </Button>
          <Button variant="ghost" size="icon-xs" onClick={onRename} aria-label="重命名">
            <PencilIcon />
          </Button>
          <Button
            variant="ghost"
            size="icon-xs"
            onClick={onBlock}
            className="ml-auto text-muted-foreground"
            aria-label="黑名单"
          >
            {file.metadata.ListType === "Block" ? <UnlockIcon /> : <LockIcon />}
          </Button>
        </div>
      </div>
    </div>
  )
}
