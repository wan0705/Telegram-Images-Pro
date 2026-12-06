#!/usr/bin/env node
/**
 * 部署前产物校验。
 *
 * 背景：这个项目是 Vite 多入口，仓库根目录的 index.html / login.html / admin.html
 * 只是"源码版"模板，里面写的是 /src/entries/*.tsx。如果把它们原样发布到
 * Cloudflare Pages，浏览器会收到 TSX 源码文本，React 挂载失败，页面白屏。
 *
 * 所以在 wrangler 上传之前，先确认 dist 里的三个 HTML 都已经指向
 * /assets/*.js（构建产物），而不是 /src/*.tsx。
 */
import { readFileSync, existsSync } from "node:fs"
import { join } from "node:path"

const DIST = "dist"
const PAGES = ["index.html", "login.html", "admin.html"]

let failed = false

if (!existsSync(DIST)) {
  console.error(`✗ 找不到 ${DIST}/，请先执行 npm run build`)
  process.exit(1)
}

for (const page of PAGES) {
  const file = join(DIST, page)
  if (!existsSync(file)) {
    console.error(`✗ 缺少构建产物 ${file}`)
    failed = true
    continue
  }

  const html = readFileSync(file, "utf8")
  const badRefs = [...html.matchAll(/(?:src|href)="(\/src\/[^"]+)"/g)].map((m) => m[1])
  const hasBuiltAsset = /(?:src|href)="\/assets\/[^"]+\.(?:js|css)"/.test(html)

  if (badRefs.length > 0) {
    console.error(`✗ ${file} 仍在引用源码：${badRefs.join(", ")}`)
    failed = true
  } else if (!hasBuiltAsset) {
    console.error(`✗ ${file} 没有任何 /assets/* 引用，构建可能不完整`)
    failed = true
  } else {
    console.log(`✓ ${file}`)
  }
}

if (failed) {
  console.error("\n产物校验未通过，已中止部署。这通常意味着构建没有执行，或者发布目录指向了仓库根目录。")
  process.exit(1)
}

console.log("\n产物校验通过：三个页面都指向 /assets/*，可以安全上传 dist/。")
