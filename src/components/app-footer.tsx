import { cn } from "cn"

/**
 * 全站统一页脚：只保留版权声明。
 * 品牌名取自站点配置（SITE_NAME），未配置时回落到 Telegraph-Image。
 */
export function AppFooter({
  brandName,
  className,
}: {
  brandName?: string | null
  className?: string
}) {
  const name = (brandName || "").trim() || "Telegraph-Image"

  return (
    <footer className={cn("mx-auto w-full max-w-6xl px-4 pb-6 sm:px-6 sm:pb-8", className)}>
      <div className="border-t border-border pt-5">
        <p className="text-center text-[11px] leading-relaxed text-muted-foreground">
          版权所有 © {new Date().getFullYear()} {name} · 保留所有权利
        </p>
      </div>
    </footer>
  )
}
