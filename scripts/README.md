# feiniu-report 本地预览

在提交到 Cloudflare Pages 前，用这个脚本在本地起一个 HTTPS 静态服务器，预览这个仓库（即线上 feiniu-report.pages.dev 的完整镜像）。

## 启动

```bash
node scripts/serve.mjs            # 启动并自动打开浏览器
node scripts/serve.mjs --no-open  # 只启动，不弹浏览器
PORT=9090 node scripts/serve.mjs  # 改端口（默认 8786）
```

启动后预览地址：**https://localhost:8786/?dev=1&animate=1**

## 注入演示数据

报告页的数据走 **hash 注入**（`#report-payload=<base64url>`），和线上一致。要演示不带 App 也能渲染，手动拼一个 hash：

```bash
# 用 desktop\music\demo_payload.txt 的内容
# (那个文件是一个完整的 payload JSON，base64url 编码后拼到 hash 里)
```

> 说明：`serve.mjs` 里保留的 `musics.fcg` mock 分支只对旧的 serve.mjs 版 index.html 有意义；
> deploy 版 index.html 是从 `location.hash` 读 `report-payload` 的，不需要这个 mock。
> 正常预览直接打开上面的地址即可。

## 证书

HTTPS 需要自签名证书。脚本依次查找：

1. `Desktop\music\scripts\certs\key2.pem` + `cert2.pem`（镜像工程里的现成证书，默认命中）
2. `scripts\certs\`（本仓库内，如果手动放了一份）

都找不到时降级为纯 HTTP 启动（Chromium 可能拦截部分功能，建议补证书）。

浏览器访问会提示证书不受信，点「高级 → 继续访问」即可（本地预览用）。
