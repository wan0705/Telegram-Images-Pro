import { useEffect, useRef, useState } from "react"
import {
  ArrowRightIcon,
  ImageIcon,
  Loader2Icon,
  MoonIcon,
  ShieldCheckIcon,
  SunIcon,
  ZapIcon,
} from "lucide-react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { useTheme } from "@/lib/theme"
import { safeNext } from "@/lib/utils"

const FEATURES = [
  {
    icon: ZapIcon,
    title: "直链分发",
    body: "上传即得 CDN 直链，支持 Markdown、HTML、BBCode 一键复制。",
  },
  {
    icon: ShieldCheckIcon,
    title: "访问可控",
    body: "黑白名单、防盗链与登录门禁，图片只在授权范围内流通。",
  },
  {
    icon: ImageIcon,
    title: "多后端存储",
    body: "Telegram 频道或 Cloudflare R2，同一套界面切换即可。",
  },
]

export default function LoginPage() {
  const { dark, toggle } = useTheme()
  const [username, setUsername] = useState("")
  const [password, setPassword] = useState("")
  const [error, setError] = useState("")
  const [pending, setPending] = useState(false)
  const [checking, setChecking] = useState(true)
  const [siteName, setSiteName] = useState("Telegraph-Image")
  const nextRef = useRef(safeNext(new URLSearchParams(location.search).get("next")))

  useEffect(() => {
    let alive = true
    fetch("/api/config", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!alive || !data) return
        if (typeof data.siteName === "string" && data.siteName.trim()) {
          setSiteName(data.siteName.trim())
        }
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    let alive = true
    fetch("/api/check", { credentials: "include", cache: "no-store" })
      .then((res) => res.text())
      .then((text) => {
        if (!alive) return
        if (text.trim() === "true") {
          location.replace(nextRef.current)
          return
        }
        setChecking(false)
      })
      .catch(() => alive && setChecking(false))
    return () => {
      alive = false
    }
  }, [])

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault()
    if (pending) return
    setError("")
    setPending(true)
    try {
      const res = await fetch("/api/login", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      })
      const data = await res.json().catch(() => null)
      if (!res.ok) {
        setError((data && data.error) || `登录失败（${res.status}）`)
        setPending(false)
        return
      }
      localStorage.setItem("admin_user", username)
      location.replace(nextRef.current)
    } catch {
      setError("网络异常，请稍后重试")
      setPending(false)
    }
  }

  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.05fr_1fr]">
      <aside className="relative hidden flex-col justify-between overflow-hidden bg-zinc-950 p-12 text-white lg:flex">
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 [background-image:linear-gradient(to_right,rgba(255,255,255,.06)_1px,transparent_1px),linear-gradient(to_bottom,rgba(255,255,255,.06)_1px,transparent_1px)] [background-size:56px_56px] [mask-image:radial-gradient(ellipse_at_25%_15%,black,transparent_75%)]"
        />
        <div aria-hidden className="pointer-events-none absolute -right-24 -bottom-24 size-80 rounded-full bg-white/[0.06] blur-3xl" />
        <div className="relative flex items-center gap-2.5">
          <span className="flex size-9 items-center justify-center rounded-lg bg-white text-zinc-950">
            <ImageIcon className="size-4.5" />
          </span>
          <span className="text-[15px] font-semibold tracking-tight">Telegraph-Image</span>
        </div>

        <div className="relative max-w-lg">
          <h1 className="max-w-[30rem] text-[2.2rem] leading-[1.16] font-semibold tracking-[-0.03em] text-balance">
            一个地址，
            <br />
            托管你所有的图片与文件。
          </h1>
          <p className="mt-4 max-w-[26rem] text-pretty text-sm leading-relaxed text-white/55">
            基于 Cloudflare Pages 构建的图床：上传、分发、审核，全部在一个工作台里完成。
          </p>

          <ul className="mt-12 max-w-[26rem] space-y-4">
            {FEATURES.map((feature) => (
              <li key={feature.title} className="flex gap-3">
                <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md border border-white/15 bg-white/5">
                  <feature.icon className="size-4" />
                </span>
                <div>
                  <p className="text-sm font-semibold">{feature.title}</p>
                  <p className="mt-0.5 text-pretty text-sm leading-relaxed text-white/50">{feature.body}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <p className="relative text-xs text-white/40">
          版权所有 © {new Date().getFullYear()} {siteName} · 保留所有权利
        </p>
      </aside>

      <main className="relative flex items-start justify-center px-5 pt-14 pb-10 sm:items-center sm:px-10 sm:py-10">
        <Button
          variant="ghost"
          size="icon-sm"
          onClick={toggle}
          aria-label="切换主题"
          className="absolute top-6 right-6 hidden lg:inline-flex"
        >
          {dark ? <SunIcon /> : <MoonIcon />}
        </Button>

        <div className="w-full max-w-[380px]">
          <div className="mb-8 flex items-center justify-between lg:hidden">
            <span className="flex items-center gap-2 text-sm font-medium">
              <span className="flex size-8 items-center justify-center rounded-lg bg-foreground text-background">
                <ImageIcon className="size-4" />
              </span>
              Telegraph-Image
            </span>
            <Button variant="ghost" size="icon-sm" onClick={toggle} aria-label="切换主题">
              {dark ? <SunIcon /> : <MoonIcon />}
            </Button>
          </div>

          <Card>
            <CardHeader>
              <CardTitle className="text-[1.5rem] tracking-[-0.02em]">登录管理台</CardTitle>
              <CardDescription>使用部署时配置的账号继续。</CardDescription>
            </CardHeader>
            <CardContent>
              <form className="space-y-4" onSubmit={onSubmit}>
                <div className="space-y-2">
                  <Label htmlFor="username">用户名</Label>
                  <Input
                    id="username"
                    name="username"
                    autoComplete="username"
                    value={username}
                    onChange={(event) => setUsername(event.target.value)}
                    disabled={pending || checking}
                    className="app-field-lg"
                    required
                  />
                </div>

                <div className="space-y-2">
                  <Label htmlFor="password">密码</Label>
                  <Input
                    id="password"
                    name="password"
                    type="password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    disabled={pending || checking}
                    className="app-field-lg"
                    required
                  />
                </div>

                {error ? (
                  <Alert variant="destructive">
                    <AlertTitle>无法登录</AlertTitle>
                    <AlertDescription>{error}</AlertDescription>
                  </Alert>
                ) : null}

                <Button type="submit" className="app-btn-lg w-full" disabled={pending || checking}>
                  {pending || checking ? (
                    <Loader2Icon className="animate-spin" />
                  ) : null}
                  {checking ? "正在验证会话" : pending ? "正在登录" : "登录"}
                  {!pending && !checking ? <ArrowRightIcon /> : null}
                </Button>
              </form>
            </CardContent>
          </Card>

          <p className="mt-6 text-center text-xs text-muted-foreground lg:hidden">
            版权所有 © {new Date().getFullYear()} {siteName} · 保留所有权利
          </p>
        </div>
      </main>
    </div>
  )
}
