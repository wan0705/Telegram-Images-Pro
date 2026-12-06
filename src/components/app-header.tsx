import { useEffect, useState } from "react"
import { MoonIcon, SunIcon, LogOutIcon, LayoutDashboardIcon, ImageIcon } from "lucide-react"

import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"

type Props = {
  userName: string
  brandName?: string
  dark: boolean
  onToggleTheme: () => void
  onLogout: () => void
  showAdmin?: boolean
  children?: React.ReactNode
}

/**
 * Sticky top bar. Matches reui.io: transparent at rest, hairline border once
 * the page scrolls, so it separates from the content without a shadow.
 */
export function AppHeader({
  userName,
  brandName = "Telegraph-Image",
  dark,
  onToggleTheme,
  onLogout,
  showAdmin = true,
  children,
}: Props) {
  const [scrolled, setScrolled] = useState(false)

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8)
    onScroll()
    window.addEventListener("scroll", onScroll, { passive: true })
    return () => window.removeEventListener("scroll", onScroll)
  }, [])

  return (
    <header data-scrolled={scrolled} className="app-topbar sticky top-0 z-40">
      <div className="mx-auto flex h-14 w-full max-w-6xl items-center gap-3 px-4 sm:px-6">
        <a href="/" className="flex items-center gap-3">
          <span className="flex size-9 items-center justify-center rounded-lg bg-foreground text-background">
            <ImageIcon className="size-4.5" />
          </span>
          <span className="flex min-w-0 flex-col leading-none">
            <span className="max-w-[42vw] truncate text-[15px] font-semibold tracking-tight sm:max-w-none">
              {brandName}
            </span>
            <span className="mt-1 hidden text-[11px] font-medium text-muted-foreground sm:block">
              图床工作台
            </span>
          </span>
        </a>

        {children}

        <div className="ml-auto flex items-center gap-1">
          {showAdmin ? (
            <Button variant="ghost" size="sm" className="hidden sm:inline-flex" render={<a href="/admin" />}>
              管理台
            </Button>
          ) : null}

          <Button variant="ghost" size="icon" onClick={onToggleTheme} aria-label="切换主题">
            {dark ? <SunIcon /> : <MoonIcon />}
          </Button>

          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button variant="ghost" className="app-user gap-2">
                  <Avatar className="size-8">
                    <AvatarFallback className="bg-muted text-xs font-semibold text-foreground">
                      {(userName || "A").slice(0, 1).toUpperCase()}
                    </AvatarFallback>
                  </Avatar>
                  <span className="hidden text-sm sm:block">{userName}</span>
                </Button>
              }
            />
            <DropdownMenuContent align="end" className="w-44">
              {showAdmin ? (
                <>
                  <DropdownMenuItem render={<a href="/admin" />}>
                    <LayoutDashboardIcon />
                    管理台
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                </>
              ) : null}
              <DropdownMenuItem variant="destructive" onClick={onLogout}>
                <LogOutIcon />
                退出登录
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </header>
  )
}
