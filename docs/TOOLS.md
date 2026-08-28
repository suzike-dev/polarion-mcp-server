# Tool reference

All schemas reject unknown fields. Read tools can use the configured default project; write tools require explicit `project_id` or `polarion_url` and an exact operation confirmation. Write capabilities are available normally. Optional administrator settings can make a deployment read-only or restrict writes to configured project and LiveDoc allowlists.

## Shared context fields

| Field | Type | Description |
|---|---|---|
| `project_id` | string | Explicit Polarion project ID |
| `polarion_url` | URL | Same-origin portal URL containing `#/project/{projectId}` |
| `response_format` | `markdown` or `json` | Human-readable or machine-readable text block |

If both project fields are supplied, their project IDs must match.

## `polarion_status`

Checks WSDL reachability and authenticates when credentials are available. It does not verify that every project operation is authorized.

## `polarion_get_document`

Additional field: `location` (optional only when the URL or configured default provides the document location).

Returns document ID, title, type, status, location, URI, and update timestamp.

## `polarion_list_document_requirements`

Additional fields: `location`, `offset` (default 0), and `limit` (1–100, default 30).

The SOAP service returns the document collection; pagination is applied before the MCP response is returned.

## `polarion_get_work_item`

Required field: `work_item_id`.

Returns the normalized title, type, status, rich-text description, document position, direct links, custom fields, URI, timestamps, and tombstone state.

## `polarion_query_work_items`

Required field: `query`. Optional fields: `sort`, `offset` (0–900), and `limit` (1–100).

The server automatically adds a validated project clause, obtains the real total with `getWorkItemsCount`, and returns the requested window. Polarion may deny this endpoint even when direct reads are allowed.

## `polarion_list_link_roles`

读取项目的 `workitem-link-role` 枚举。默认隐藏已标记为 hidden 的角色；设置 `include_hidden=true` 可返回全部角色。建立关系前应先用此工具确认有效的角色 ID。

## `polarion_create_work_item`

Required fields: explicit project context, `title`, `type`, and `confirmation`. Optional fields: `description` and `document_location`.

Confirmation must be `CREATE:<projectId>`. If a wiki URL or document location is supplied, creation targets that LiveDoc; otherwise it creates a project-level work item.

## `polarion_update_work_item`

Required fields: explicit project context, `work_item_id`, and `confirmation`. At least one of `title`, `description`, `type`, or `status` is required. `expected_updated` is optional but recommended; a mismatch rejects the operation before a write request.

Confirmation must be `UPDATE:<projectId>:<workItemId>`. Only supplied fields are serialized.

## `polarion_add_work_item_link`

必填字段：明确项目上下文、`source_work_item_id`、`target_work_item_id`、`role` 和 `confirmation`。`expected_updated` 可选但建议提供。

确认值必须是 `LINK:<projectId>:<sourceId>:<role>:<targetId>`。工具通过 WSDL 的 `addLinkedItem` 操作建立同项目追踪关系，并回读源工作项核对目标 URI 和角色。

## `polarion_remove_work_item_link`

字段与建立关系工具相同。确认值必须是 `UNLINK:<projectId>:<sourceId>:<role>:<targetId>`。工具通过 `removeLinkedItem` 解除关系，并回读确认指定关系已经消失。

## `polarion_delete_work_item`

Required fields: explicit project context, `work_item_id`, and `confirmation`. `expected_updated` is optional but recommended.

Confirmation must be `DELETE:<projectId>:<workItemId>`. A returned tombstone with `unresolvable=true` is a verified deletion.

## Error classes

- Configuration: missing base URL, credentials, project, or document location.
- Context: malformed URL, wrong origin, or project mismatch.
- Authentication: invalid password/PAT or disabled authentication mechanism.
- Authorization: Polarion denies the endpoint, project, object, type, status, or workflow transition.
- Contract: server-specific SOAP fields or operations differ from the published WSDL.
- Confirmation: missing or mismatched write confirmation; rejected before network write.
- Write policy: an administrator explicitly disabled writes, or the target is absent from a configured optional allowlist.
- Concurrency: `expected_updated` no longer matches the current object.
- Verification: a write executed but one or more requested fields did not match the readback.
