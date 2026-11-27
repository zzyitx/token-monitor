# 千问 AI 平台

查询 platform.qianwenai.com 登录账号的可用余额，以及个人版或团队版 Token Plan 的额度。金额沿用千问返回的币种。个人版显示平台已报告的周期百分比，团队版按席位类型展示。

1. 安装官方 CLI：`npm install -g @qianwenai/qianwen-cli`。此插件使用 1.12.0 的 JSON 输出。
2. 运行 `qianwen auth login`，在浏览器授权充值时使用的千问账号。
3. 在 Token Monitor 设置的插件页导入并启用插件，在 AI 工具额度勾选「千问 AI 可用余额」和「千问 Token Plan」。

可在终端核对两项读数。

```powershell
qianwen billing balance summary --format json
qianwen subscription tokenplan status --format json
```

插件只调用以上两条只读命令。授权由千问 CLI 管理。账号余额包含该账号下其他工具的消费。
