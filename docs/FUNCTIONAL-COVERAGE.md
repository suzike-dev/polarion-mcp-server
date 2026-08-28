# Functional coverage

This matrix distinguishes implementation coverage from behavior that depends on a particular Polarion installation, role, workflow, or work-item type.

| MCP tool or path | Unit/contract | MCP protocol | Live server | Status |
|---|---:|---:|---:|---|
| `polarion_status` | Yes | Yes | Authentication and WSDL verified | Complete |
| `polarion_get_document` | Yes | Yes | LiveDoc metadata verified | Complete |
| `polarion_list_document_requirements` | Yes | Yes | Document work-item list verified | Complete |
| `polarion_get_work_item` | Yes | Yes | Work-item readback verified | Complete |
| Work-item attachments and custom fields | Yes | Yes | Non-empty live metadata verified on `SPE-520` | Complete |
| Work-item comments | Yes | Yes | Isolated add, readback, resolve, and reopen verified | Complete |
| Work-item approvals | Yes | Yes | Live project has no non-empty queryable sample | Partial |
| `polarion_list_work_item_actions` | Yes | Yes | Two available actions read from `SPE-520` | Complete |
| `polarion_perform_work_item_action` | Yes | Yes | Isolated temporary-item workflow transition and status readback | Complete |
| `polarion_query_work_items` | Yes | Yes | Live query, real count, and offset window verified | Complete |
| `polarion_list_link_roles` | Yes | Yes | 16 configured roles read from live server | Complete |
| `polarion_create_work_item` (project-level) | Yes | Yes | Reversible live test verified | Complete |
| `polarion_update_work_item` | Yes | Yes | Title update and readback verified | Complete |
| `polarion_add_work_item_comment` | Yes | Yes | Isolated temporary-item comment readback verified | Complete |
| `polarion_set_comment_resolved` | Yes | Yes | Resolve and reopen independently verified | Complete |
| `polarion_add_work_item_link` | Yes | Yes | Isolated temporary-item link and backlink readback verified | Complete |
| `polarion_remove_work_item_link` | Yes | Yes | Isolated temporary-item unlink and absence readback verified | Complete |
| `polarion_delete_work_item` | Yes | Yes | Deleted tombstone verified with `unresolvable=true` | Complete |
| Create directly in LiveDoc | Yes | Yes | Not run against a formal document | Partial |
| `project_id` context | Yes | Yes | Multi-project permission-dependent | Complete |
| `polarion_url` parsing | Yes | Yes | Same-origin URL parsing verified | Complete |
| Automatic active-browser association | Host orchestration | N/A | Requires a browser-capable MCP host | Conditional |
| Password authentication | Yes | Yes | Verified on a live server | Complete |
| PAT authentication | Yes | Yes | Server must enable `AccessToken` SOAP login | Conditional |
| Normal write capability and optional administrator restrictions | Yes | Yes | Read-only override verified without issuing a network write | Complete |
| Update/delete optimistic concurrency | Yes | Yes | Contract-tested with stale timestamps; no production write used | Complete |
| Create/update field readback | Yes | Yes | Contract-tested; historical disposable-item live write remains the live evidence | Complete |

## Meaning of the statuses

- **Complete:** the MCP path was implemented and verified end to end without using a substitute interface.
- **Conditional:** the MCP implementation is complete, but success depends on Polarion permissions or host capabilities.
- **Partial:** the request contract is tested, but a potentially disruptive live operation was intentionally not performed.

## Required Polarion permissions

The authenticated account must have the normal Polarion permissions for the target project and operation. Query APIs can be denied independently from direct work-item reads. Workflow and type configuration can also reject status changes or creation types even when authentication succeeds.
