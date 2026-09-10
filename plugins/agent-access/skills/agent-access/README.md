# 维护入口

`list/info/contract` 查询本机登记的信息；`run` 保留内置和外部 CLI 的参数与输出。
安装或升级先查看预览；已有私有覆盖时用 `audit-overlay` 检查其与打包目录的关系。

- [CLI 建设](references/cli-generation.md)
- [目录与质量证据](references/cli-registry.md)
- [认证所有权](references/auth-sessions.md)
- [本地贡献草稿](references/contribution-flow.md)

维护后运行 `npm test`。`check-manifest` 检查公开目录的发现索引；实际业务能力
需要对应路线的运行证据。`auth refresh/forget` 兼容入口只返回 owner 指引。
