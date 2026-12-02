# 千问 AI 平台

查询 platform.qianwenai.com 登录账号的可用余额，以及个人版或团队版 Token Plan 的额度。金额沿用千问返回的币种。个人版显示平台已报告的周期百分比，团队版按席位类型展示。

1. 安装官方 CLI：`npm install -g @qianwenai/qianwen-cli`。此插件使用 1.12.0 的 JSON 输出。
2. 运行 `qianwen auth login`，或在 Token Monitor 设置 → AI 工具额度 → 展开「千问 AI 可用余额 / 千问 Token Plan」点击「打开浏览器登录 / 重新授权」完成授权。
3. 在 Token Monitor 设置的插件页导入并启用插件，在 AI 工具额度勾选「千问 AI 可用余额」和「千问 Token Plan」。

千问 CLI 采用设备授权登录，凭证到期后不会自动续期；过期后直接在设置中点击「打开浏览器重新授权」或运行 `qianwen auth login` 即可恢复查询。

可在终端核对两项读数。

```powershell
qianwen billing balance summary --format json
qianwen subscription tokenplan status --format json
```

插件通过串行调用以上两条只读命令读取额度，避免并发刷新本地 `credentials.console` 缓存冲突。授权由千问 CLI 管理。账号余额包含该账号下其他工具的消费。
