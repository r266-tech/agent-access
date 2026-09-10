# 路由查询

## Routing Contract

`agent-access contract --target NAME_OR_URL` 返回 `registry_match`、
`auth_boundary`、`write_boundary` 和 `site_pattern_refs`。它描述目录事实，
不根据任务文本推断授权或生成执行计划。`--task` 保留为兼容参数。

完整链接只匹配登记域及其子域；没有准确命中时 `registry_match` 为 null。
兼容字段 `selected_surface` 同样只描述命中结果。

`info` 返回 `owner_refs` 和安装信息；`discovery_only` 路线不能经通用入口执行。
使用 `list --target` 做模糊发现，执行时用唯一的路线名。私有 overlay 的显式
查询不会将私有路线扩散到默认列表。
