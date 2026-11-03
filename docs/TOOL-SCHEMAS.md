# MCP 工具完整参数

版本 1.10.0 · 69 个工具。由真实 MCP tools/list 生成；更新命令：npm run build && node scripts/generate-tool-reference.mjs。

实际权限由运行配置和 Polarion 决定。下列 JSON Schema 是参数契约；确认字符串格式、容量边界与失败语义见各工具 description。

## polarion_add_work_item_comment

当用户明确要求在某个既有需求或工作项上新增评审意见、说明或讨论记录时使用；只新增顶层评论，不修改工作项字段。执行前必须精确确认 COMMENT:<projectId>:<workItemId>。

```json
{
  "type": "object",
  "properties": {
    "work_item_id": {
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$"
    },
    "title": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500
    },
    "content": {
      "type": "string",
      "minLength": 1,
      "maxLength": 50000
    },
    "content_type": {
      "default": "text/html",
      "type": "string",
      "enum": [
        "text/plain",
        "text/html"
      ]
    },
    "expected_updated": {
      "type": "string",
      "minLength": 1,
      "maxLength": 100
    },
    "confirmation": {
      "type": "string",
      "minLength": 1,
      "maxLength": 300
    },
    "project_id": {
      "description": "明确的 Polarion 项目 ID；写操作必须提供 project_id 或 polarion_url。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
    },
    "polarion_url": {
      "description": "用于解析项目以及 Wiki 文档位置的 Polarion 浏览器 URL。",
      "type": "string",
      "maxLength": 2000,
      "format": "uri"
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    },
    "write_operation_id": {
      "description": "可选持久化写操作 ID；同 ID 与参数用于防重复，结果未知时要求回读。新业务意图使用新 ID。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$"
    }
  },
  "required": [
    "work_item_id",
    "title",
    "content",
    "confirmation"
  ],
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_add_work_item_link

当用户明确要求把需求、模型、测试或其他两个既有工作项按指定角色建立追踪关系时使用；不要用于创建或修改工作项字段。执行前必须精确确认 LINK:<projectId>:<sourceId>:<role>:<targetId>。

```json
{
  "type": "object",
  "properties": {
    "project_id": {
      "description": "明确的 Polarion 项目 ID；写操作必须提供 project_id 或 polarion_url。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
    },
    "polarion_url": {
      "description": "用于解析项目以及 Wiki 文档位置的 Polarion 浏览器 URL。",
      "type": "string",
      "maxLength": 2000,
      "format": "uri"
    },
    "source_work_item_id": {
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$"
    },
    "target_work_item_id": {
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$"
    },
    "role": {
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$",
      "description": "目标 Polarion 项目中已配置的链接角色 ID，例如 verifies。"
    },
    "expected_updated": {
      "type": "string",
      "minLength": 1,
      "maxLength": 100
    },
    "confirmation": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    },
    "write_operation_id": {
      "description": "可选持久化写操作 ID；同 ID 与参数用于防重复，结果未知时要求回读。新业务意图使用新 ID。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$"
    }
  },
  "required": [
    "source_work_item_id",
    "target_work_item_id",
    "role",
    "confirmation"
  ],
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_analyze_requirement_impact

当用户要沿明确追踪关系分析需求变更的跨文档或跨项目影响，并核对测试结果是否匹配当前需求与工件版本时使用；有界遍历保留路径证据，未确认的项目适用性和过期测试单独标注。

```json
{
  "type": "object",
  "properties": {
    "snapshot_pairs": {
      "minItems": 1,
      "maxItems": 100,
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "before_path": {
            "type": "string",
            "minLength": 1
          },
          "after_path": {
            "type": "string",
            "minLength": 1
          }
        },
        "required": [
          "after_path"
        ],
        "additionalProperties": false
      }
    },
    "seeds": {
      "default": [],
      "maxItems": 20000,
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "project_id": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "work_item_id": {
            "type": "string",
            "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$"
          }
        },
        "required": [
          "project_id",
          "work_item_id"
        ],
        "additionalProperties": false
      }
    },
    "edges": {
      "default": [],
      "maxItems": 100000,
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "from": {
            "type": "object",
            "properties": {
              "project_id": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              },
              "work_item_id": {
                "type": "string",
                "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$"
              }
            },
            "required": [
              "project_id",
              "work_item_id"
            ],
            "additionalProperties": false
          },
          "to": {
            "type": "object",
            "properties": {
              "project_id": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              },
              "work_item_id": {
                "type": "string",
                "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$"
              }
            },
            "required": [
              "project_id",
              "work_item_id"
            ],
            "additionalProperties": false
          },
          "role": {
            "type": "string",
            "minLength": 1,
            "maxLength": 100
          },
          "direction": {
            "default": "forward",
            "type": "string",
            "enum": [
              "forward",
              "bidirectional"
            ]
          },
          "evidence": {
            "type": "string",
            "minLength": 1,
            "maxLength": 4000
          }
        },
        "required": [
          "from",
          "to",
          "role",
          "evidence"
        ],
        "additionalProperties": false
      }
    },
    "trace_entries": {
      "default": [],
      "maxItems": 50000,
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "requirement": {
            "type": "object",
            "properties": {
              "project_id": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              },
              "work_item_id": {
                "type": "string",
                "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$"
              }
            },
            "required": [
              "project_id",
              "work_item_id"
            ],
            "additionalProperties": false
          },
          "artifact_type": {
            "type": "string",
            "enum": [
              "model",
              "test",
              "requirement_set"
            ]
          },
          "artifact_uri": {
            "type": "string",
            "minLength": 1,
            "maxLength": 4000
          },
          "role": {
            "type": "string",
            "enum": [
              "implements",
              "verifies",
              "references"
            ]
          },
          "test_id": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "artifact_sha256": {
            "type": "string",
            "pattern": "^[a-f0-9]{64}$"
          },
          "artifact_version": {
            "type": "string",
            "minLength": 1,
            "maxLength": 500
          },
          "artifact_path": {
            "type": "string",
            "minLength": 1
          }
        },
        "required": [
          "requirement",
          "artifact_type",
          "artifact_uri",
          "role"
        ],
        "additionalProperties": false
      }
    },
    "test_evidence": {
      "default": [],
      "maxItems": 50000,
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "requirement": {
            "type": "object",
            "properties": {
              "project_id": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              },
              "work_item_id": {
                "type": "string",
                "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$"
              }
            },
            "required": [
              "project_id",
              "work_item_id"
            ],
            "additionalProperties": false
          },
          "test_id": {
            "type": "string",
            "minLength": 1,
            "maxLength": 200
          },
          "artifact_uri": {
            "type": "string",
            "minLength": 1,
            "maxLength": 4000
          },
          "requirement_sha256": {
            "type": "string",
            "pattern": "^[a-f0-9]{64}$"
          },
          "source_version": {
            "type": "string",
            "minLength": 1,
            "maxLength": 500
          },
          "artifact_sha256": {
            "type": "string",
            "pattern": "^[a-f0-9]{64}$"
          },
          "artifact_version": {
            "type": "string",
            "minLength": 1,
            "maxLength": 500
          },
          "result": {
            "type": "string",
            "enum": [
              "passed",
              "failed",
              "inconclusive",
              "not_run"
            ]
          },
          "evidence": {
            "type": "string",
            "minLength": 1,
            "maxLength": 4000
          }
        },
        "required": [
          "requirement",
          "test_id",
          "artifact_uri",
          "result",
          "evidence"
        ],
        "additionalProperties": false
      }
    },
    "project_applicability": {
      "default": [],
      "maxItems": 20000,
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "from": {
            "type": "object",
            "properties": {
              "project_id": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              },
              "work_item_id": {
                "type": "string",
                "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$"
              }
            },
            "required": [
              "project_id",
              "work_item_id"
            ],
            "additionalProperties": false
          },
          "to": {
            "type": "object",
            "properties": {
              "project_id": {
                "type": "string",
                "minLength": 1,
                "maxLength": 200
              },
              "work_item_id": {
                "type": "string",
                "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$"
              }
            },
            "required": [
              "project_id",
              "work_item_id"
            ],
            "additionalProperties": false
          },
          "status": {
            "type": "string",
            "enum": [
              "confirmed",
              "requires_review",
              "not_applicable"
            ]
          },
          "evidence": {
            "type": "string",
            "minLength": 1,
            "maxLength": 4000
          }
        },
        "required": [
          "from",
          "to",
          "status",
          "evidence"
        ],
        "additionalProperties": false
      }
    },
    "traversal": {
      "default": "outgoing",
      "type": "string",
      "enum": [
        "outgoing",
        "incoming",
        "both"
      ]
    },
    "roles": {
      "default": [],
      "maxItems": 100,
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 100
      }
    },
    "max_depth": {
      "default": 8,
      "type": "integer",
      "minimum": 0,
      "maximum": 32
    },
    "max_nodes": {
      "default": 5000,
      "type": "integer",
      "minimum": 1,
      "maximum": 20000
    },
    "max_edges": {
      "default": 50000,
      "type": "integer",
      "minimum": 1,
      "maximum": 200000
    },
    "max_total_snapshot_items": {
      "default": 100000,
      "type": "integer",
      "minimum": 1,
      "maximum": 200000
    }
  },
  "required": [
    "snapshot_pairs"
  ],
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_batch_simulink_trace

当用户已经形成需求—模型/测试映射清单，要在正式写入前批量预检，或经确认后批量建立/解除 Polarion 侧 Simulink 追踪入口时使用；预检会返回绑定清单内容的摘要，执行确认必须包含该摘要。

```json
{
  "type": "object",
  "properties": {
    "operation": {
      "type": "string",
      "enum": [
        "add",
        "remove"
      ]
    },
    "entries": {
      "minItems": 1,
      "maxItems": 100,
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "work_item_id": {
            "type": "string",
            "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$"
          },
          "url": {
            "type": "string",
            "maxLength": 4000
          },
          "role": {
            "type": "string",
            "minLength": 1,
            "maxLength": 100
          }
        },
        "required": [
          "work_item_id",
          "url"
        ],
        "additionalProperties": false
      }
    },
    "execute": {
      "default": false,
      "type": "boolean"
    },
    "confirmation": {
      "type": "string",
      "maxLength": 500
    },
    "project_id": {
      "description": "明确的 Polarion 项目 ID；写操作必须提供 project_id 或 polarion_url。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
    },
    "polarion_url": {
      "description": "用于解析项目以及 Wiki 文档位置的 Polarion 浏览器 URL。",
      "type": "string",
      "maxLength": 2000,
      "format": "uri"
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    },
    "write_operation_id": {
      "description": "可选持久化写操作 ID；同 ID 与参数用于防重复，结果未知时要求回读。新业务意图使用新 ID。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$"
    }
  },
  "required": [
    "operation",
    "entries"
  ],
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_batch_workflow

当用户要把一组工作项批量提交、批准或发布时使用；execute=false 只做全量预检并返回绑定工作项、状态和更新时间的摘要，execute=true 仅在摘要未漂移且全部工作项均允许该动作后逐项执行并回读。工作流通常不可逆，失败会明确列出已执行项而不自动回滚。

```json
{
  "type": "object",
  "properties": {
    "work_item_ids": {
      "minItems": 1,
      "maxItems": 50,
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$"
      }
    },
    "action_id": {
      "type": "integer",
      "minimum": 0,
      "maximum": 9007199254740991
    },
    "execute": {
      "default": false,
      "type": "boolean"
    },
    "expected_digest": {
      "type": "string",
      "pattern": "^[a-f0-9]{16}$"
    },
    "confirmation": {
      "type": "string",
      "maxLength": 500
    },
    "project_id": {
      "description": "明确的 Polarion 项目 ID；写操作必须提供 project_id 或 polarion_url。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
    },
    "polarion_url": {
      "description": "用于解析项目以及 Wiki 文档位置的 Polarion 浏览器 URL。",
      "type": "string",
      "maxLength": 2000,
      "format": "uri"
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    },
    "write_operation_id": {
      "description": "可选持久化写操作 ID；同 ID 与参数用于防重复，结果未知时要求回读。新业务意图使用新 ID。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$"
    }
  },
  "required": [
    "work_item_ids",
    "action_id"
  ],
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_cancel_export

当用户要停止当前主机上运行的批量导出或后台导出时使用；在文档或附件边界安全暂停，保留已完成文件和恢复检查点，不删除产物。

```json
{
  "type": "object",
  "properties": {
    "run_id": {
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$"
    }
  },
  "required": [
    "run_id"
  ],
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_compare_document_snapshots

当用户要比较两个导出版本、检查增删改和移动、判断哪些已提供的模型或测试追踪需复核时使用；读取隔离目录的完整快照或完整上下文，生成字段及有效正文差异，不访问 Polarion。

```json
{
  "type": "object",
  "properties": {
    "before_path": {
      "type": "string",
      "minLength": 1,
      "maxLength": 2000
    },
    "after_path": {
      "type": "string",
      "minLength": 1,
      "maxLength": 2000
    },
    "trace_entries": {
      "default": [],
      "maxItems": 2000,
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "work_item_id": {
            "type": "string",
            "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$"
          },
          "artifact_type": {
            "type": "string",
            "enum": [
              "model",
              "test",
              "requirement_set"
            ]
          },
          "artifact_uri": {
            "type": "string",
            "minLength": 1,
            "maxLength": 2000
          },
          "role": {
            "type": "string",
            "enum": [
              "implements",
              "verifies",
              "references"
            ]
          },
          "model_element": {
            "type": "string",
            "maxLength": 2000
          },
          "test_id": {
            "type": "string",
            "maxLength": 500
          },
          "artifact_sha256": {
            "type": "string",
            "pattern": "^[a-f0-9]{64}$"
          }
        },
        "required": [
          "work_item_id",
          "artifact_type",
          "artifact_uri",
          "role"
        ],
        "additionalProperties": false
      }
    },
    "output_directory": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    }
  },
  "required": [
    "before_path",
    "after_path"
  ],
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_create_testcases_batch

当用户要根据需求批量创建 Polarion 测试用例、写入结构化步骤和自定义字段，并自动建立需求追踪关系时使用；默认只做全量预检并返回摘要，execute=true 时必须提交相同摘要和精确确认串。

```json
{
  "type": "object",
  "properties": {
    "project_id": {
      "description": "明确的 Polarion 项目 ID；写操作必须提供 project_id 或 polarion_url。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
    },
    "polarion_url": {
      "description": "用于解析项目以及 Wiki 文档位置的 Polarion 浏览器 URL。",
      "type": "string",
      "maxLength": 2000,
      "format": "uri"
    },
    "testcase_type": {
      "default": "testcase",
      "type": "string",
      "minLength": 1,
      "maxLength": 100
    },
    "document_location": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500
    },
    "test_steps_field": {
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
    },
    "link_role": {
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$",
      "description": "目标 Polarion 项目中已配置的链接角色 ID，例如 verifies。"
    },
    "cases": {
      "minItems": 1,
      "maxItems": 50,
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "client_key": {
            "type": "string",
            "minLength": 1,
            "maxLength": 100
          },
          "title": {
            "type": "string",
            "minLength": 1,
            "maxLength": 500
          },
          "description": {
            "type": "string",
            "maxLength": 50000
          },
          "requirement_ids": {
            "minItems": 1,
            "maxItems": 50,
            "type": "array",
            "items": {
              "type": "string",
              "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$"
            }
          },
          "steps": {
            "default": [],
            "maxItems": 200,
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "step": {
                  "type": "integer",
                  "exclusiveMinimum": 0,
                  "maximum": 9007199254740991
                },
                "action": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 10000
                },
                "test_data": {
                  "type": "string",
                  "maxLength": 10000
                },
                "expected_result": {
                  "type": "string",
                  "minLength": 1,
                  "maxLength": 10000
                }
              },
              "required": [
                "step",
                "action",
                "expected_result"
              ],
              "additionalProperties": false
            }
          },
          "custom_fields": {
            "default": [],
            "maxItems": 50,
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "key": {
                  "type": "string",
                  "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
                },
                "value_type": {
                  "type": "string",
                  "enum": [
                    "string",
                    "text",
                    "boolean",
                    "integer",
                    "enum",
                    "date"
                  ]
                },
                "value": {
                  "anyOf": [
                    {
                      "type": "string",
                      "maxLength": 100000
                    },
                    {
                      "type": "boolean"
                    },
                    {
                      "type": "integer",
                      "minimum": -9007199254740991,
                      "maximum": 9007199254740991
                    }
                  ]
                }
              },
              "required": [
                "key",
                "value_type",
                "value"
              ],
              "additionalProperties": false
            }
          }
        },
        "required": [
          "client_key",
          "title",
          "requirement_ids"
        ],
        "additionalProperties": false
      }
    },
    "execute": {
      "default": false,
      "type": "boolean"
    },
    "expected_digest": {
      "type": "string",
      "pattern": "^[a-f0-9]{64}$"
    },
    "confirmation": {
      "type": "string",
      "maxLength": 500
    },
    "continue_on_error": {
      "default": false,
      "type": "boolean"
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    },
    "write_operation_id": {
      "description": "可选持久化写操作 ID；同 ID 与参数用于防重复，结果未知时要求回读。新业务意图使用新 ID。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$"
    }
  },
  "required": [
    "link_role",
    "cases"
  ],
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_create_work_item

当用户明确要求在某个项目或 LiveDoc 中新增需求、任务等工作项时使用；不要用于修改已有工作项。执行前必须精确确认 CREATE:<projectId>。

```json
{
  "type": "object",
  "properties": {
    "project_id": {
      "description": "明确的 Polarion 项目 ID；写操作必须提供 project_id 或 polarion_url。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
    },
    "polarion_url": {
      "description": "用于解析项目以及 Wiki 文档位置的 Polarion 浏览器 URL。",
      "type": "string",
      "maxLength": 2000,
      "format": "uri"
    },
    "document_location": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500
    },
    "title": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500
    },
    "description": {
      "type": "string",
      "maxLength": 50000
    },
    "type": {
      "type": "string",
      "minLength": 1,
      "maxLength": 100,
      "description": "目标 Polarion 项目配置的工作项类型，例如 requirement 或 task。"
    },
    "confirmation": {
      "type": "string",
      "minLength": 1,
      "maxLength": 300
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    },
    "write_operation_id": {
      "description": "可选持久化写操作 ID；同 ID 与参数用于防重复，结果未知时要求回读。新业务意图使用新 ID。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$"
    }
  },
  "required": [
    "title",
    "type",
    "confirmation"
  ],
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_delete_work_item

当用户明确要求永久删除指定工作项，而不是关闭、作废或修改状态时使用；这是破坏性操作，执行前必须精确确认 DELETE:<projectId>:<workItemId>。

```json
{
  "type": "object",
  "properties": {
    "project_id": {
      "description": "明确的 Polarion 项目 ID；写操作必须提供 project_id 或 polarion_url。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
    },
    "polarion_url": {
      "description": "用于解析项目以及 Wiki 文档位置的 Polarion 浏览器 URL。",
      "type": "string",
      "maxLength": 2000,
      "format": "uri"
    },
    "work_item_id": {
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$"
    },
    "expected_updated": {
      "type": "string",
      "minLength": 1,
      "maxLength": 100
    },
    "confirmation": {
      "type": "string",
      "minLength": 1,
      "maxLength": 300
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    },
    "write_operation_id": {
      "description": "可选持久化写操作 ID；同 ID 与参数用于防重复，结果未知时要求回读。新业务意图使用新 ID。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$"
    }
  },
  "required": [
    "work_item_id",
    "confirmation"
  ],
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_diagnose

当用户不确定运行的是哪个 MCP 版本、出现空项目或权限与接口混淆、需要检查目标实例合约时使用；默认只报告本地构建，include_remote=true 时读取 WSDL 并按显式目标探测业务能力。

```json
{
  "type": "object",
  "properties": {
    "include_remote": {
      "default": false,
      "type": "boolean"
    },
    "project_id": {
      "description": "明确的 Polarion 项目 ID；写操作必须提供 project_id 或 polarion_url。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
    },
    "polarion_url": {
      "description": "用于解析项目以及 Wiki 文档位置的 Polarion 浏览器 URL。",
      "type": "string",
      "maxLength": 2000,
      "format": "uri"
    },
    "document_location": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500
    },
    "work_item_id": {
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$"
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    }
  },
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_edit_complex_table

当用户要对含合并格的表格增删行列、合并拆分、编辑富文本或回导 Excel 修改时使用；先校验来源和预览摘要，明确确认后写入并独立回读，保留写前恢复记录。

```json
{
  "type": "object",
  "properties": {
    "project_id": {
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
    },
    "work_item_id": {
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$"
    },
    "document_location": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500
    },
    "operations": {
      "default": [],
      "maxItems": 50,
      "type": "array",
      "items": {
        "oneOf": [
          {
            "type": "object",
            "properties": {
              "table": {
                "type": "integer",
                "minimum": 0,
                "maximum": 500
              },
              "operation": {
                "type": "string",
                "const": "insert_row"
              },
              "index": {
                "type": "integer",
                "minimum": 0,
                "maximum": 500
              },
              "values": {
                "maxItems": 200,
                "type": "array",
                "items": {
                  "type": "string",
                  "maxLength": 10000
                }
              },
              "cell_tag": {
                "default": "td",
                "type": "string",
                "enum": [
                  "td",
                  "th"
                ]
              }
            },
            "required": [
              "table",
              "operation",
              "index",
              "values"
            ],
            "additionalProperties": false
          },
          {
            "type": "object",
            "properties": {
              "table": {
                "type": "integer",
                "minimum": 0,
                "maximum": 500
              },
              "operation": {
                "type": "string",
                "const": "delete_row"
              },
              "index": {
                "type": "integer",
                "minimum": 0,
                "maximum": 500
              }
            },
            "required": [
              "table",
              "operation",
              "index"
            ],
            "additionalProperties": false
          },
          {
            "type": "object",
            "properties": {
              "table": {
                "type": "integer",
                "minimum": 0,
                "maximum": 500
              },
              "operation": {
                "type": "string",
                "const": "insert_column"
              },
              "index": {
                "type": "integer",
                "minimum": 0,
                "maximum": 500
              },
              "values": {
                "maxItems": 500,
                "type": "array",
                "items": {
                  "type": "string",
                  "maxLength": 10000
                }
              }
            },
            "required": [
              "table",
              "operation",
              "index",
              "values"
            ],
            "additionalProperties": false
          },
          {
            "type": "object",
            "properties": {
              "table": {
                "type": "integer",
                "minimum": 0,
                "maximum": 500
              },
              "operation": {
                "type": "string",
                "const": "delete_column"
              },
              "index": {
                "type": "integer",
                "minimum": 0,
                "maximum": 500
              }
            },
            "required": [
              "table",
              "operation",
              "index"
            ],
            "additionalProperties": false
          },
          {
            "type": "object",
            "properties": {
              "table": {
                "type": "integer",
                "minimum": 0,
                "maximum": 500
              },
              "operation": {
                "type": "string",
                "const": "merge_cells"
              },
              "row": {
                "type": "integer",
                "minimum": 0,
                "maximum": 500
              },
              "column": {
                "type": "integer",
                "minimum": 0,
                "maximum": 500
              },
              "end_row": {
                "type": "integer",
                "minimum": 0,
                "maximum": 500
              },
              "end_column": {
                "type": "integer",
                "minimum": 0,
                "maximum": 500
              }
            },
            "required": [
              "table",
              "operation",
              "row",
              "column",
              "end_row",
              "end_column"
            ],
            "additionalProperties": false
          },
          {
            "type": "object",
            "properties": {
              "table": {
                "type": "integer",
                "minimum": 0,
                "maximum": 500
              },
              "operation": {
                "type": "string",
                "const": "split_cell"
              },
              "row": {
                "type": "integer",
                "minimum": 0,
                "maximum": 500
              },
              "column": {
                "type": "integer",
                "minimum": 0,
                "maximum": 500
              }
            },
            "required": [
              "table",
              "operation",
              "row",
              "column"
            ],
            "additionalProperties": false
          },
          {
            "type": "object",
            "properties": {
              "table": {
                "type": "integer",
                "minimum": 0,
                "maximum": 500
              },
              "operation": {
                "type": "string",
                "const": "rich_text"
              },
              "row": {
                "type": "integer",
                "minimum": 0,
                "maximum": 500
              },
              "column": {
                "type": "integer",
                "minimum": 0,
                "maximum": 500
              },
              "html": {
                "type": "string",
                "maxLength": 100000
              }
            },
            "required": [
              "table",
              "operation",
              "row",
              "column",
              "html"
            ],
            "additionalProperties": false
          }
        ]
      }
    },
    "workbook_path": {
      "type": "string",
      "maxLength": 2000
    },
    "table_index": {
      "default": 0,
      "type": "integer",
      "minimum": 0,
      "maximum": 500
    },
    "io_validation": {
      "type": "object",
      "properties": {
        "table": {
          "type": "integer",
          "minimum": 0,
          "maximum": 500
        },
        "header_rows": {
          "default": 1,
          "type": "integer",
          "minimum": 0,
          "maximum": 499
        },
        "columns": {
          "type": "object",
          "properties": {
            "signal": {
              "type": "integer",
              "minimum": 0,
              "maximum": 199
            },
            "data_type": {
              "type": "integer",
              "minimum": 0,
              "maximum": 199
            },
            "unit": {
              "type": "integer",
              "minimum": 0,
              "maximum": 199
            },
            "minimum": {
              "type": "integer",
              "minimum": 0,
              "maximum": 199
            },
            "maximum": {
              "type": "integer",
              "minimum": 0,
              "maximum": 199
            },
            "default_value": {
              "type": "integer",
              "minimum": 0,
              "maximum": 199
            },
            "enum_values": {
              "type": "integer",
              "minimum": 0,
              "maximum": 199
            },
            "direction": {
              "type": "integer",
              "minimum": 0,
              "maximum": 199
            }
          },
          "required": [
            "signal"
          ],
          "additionalProperties": false
        },
        "numeric_domain": {
          "default": "physical",
          "type": "string",
          "enum": [
            "physical",
            "raw"
          ]
        },
        "require_units": {
          "default": false,
          "type": "boolean"
        },
        "allowed_types": {
          "minItems": 1,
          "maxItems": 100,
          "type": "array",
          "items": {
            "type": "string",
            "minLength": 1,
            "maxLength": 100
          }
        },
        "allowed_units": {
          "minItems": 1,
          "maxItems": 100,
          "type": "array",
          "items": {
            "type": "string",
            "minLength": 1,
            "maxLength": 100
          }
        },
        "allowed_directions": {
          "default": [
            "input",
            "output",
            "inout",
            "in",
            "out",
            "i",
            "o",
            "i/o",
            "输入",
            "输出",
            "双向"
          ],
          "minItems": 1,
          "maxItems": 100,
          "type": "array",
          "items": {
            "type": "string",
            "minLength": 1,
            "maxLength": 100
          }
        }
      },
      "required": [
        "table",
        "columns"
      ],
      "additionalProperties": false
    },
    "execute": {
      "default": false,
      "type": "boolean"
    },
    "expected_digest": {
      "type": "string",
      "pattern": "^[a-f0-9]{64}$"
    },
    "confirmation": {
      "type": "string",
      "maxLength": 400
    },
    "write_operation_id": {
      "description": "可选持久化写操作 ID；同 ID 与参数用于防重复，结果未知时要求回读。新业务意图使用新 ID。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$"
    }
  },
  "required": [
    "project_id",
    "work_item_id"
  ],
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_export_document

当用户要把一个已知 LiveDoc 一次性导出为 PDF、DOCX、JSON、保真离线 HTML、Markdown、附件资源及质量证据报告时使用；只读取 Polarion，所有文件进入隔离导出根目录。

```json
{
  "type": "object",
  "properties": {
    "location": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500
    },
    "project_id": {
      "description": "明确的 Polarion 项目 ID；写操作必须提供 project_id 或 polarion_url。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
    },
    "polarion_url": {
      "description": "用于解析项目以及 Wiki 文档位置的 Polarion 浏览器 URL。",
      "type": "string",
      "maxLength": 2000,
      "format": "uri"
    },
    "output_directory": {
      "description": "POLARION_EXPORT_ROOT 下的相对目录。",
      "type": "string",
      "minLength": 1,
      "maxLength": 500
    },
    "formats": {
      "default": [
        "json",
        "html",
        "markdown",
        "pdf",
        "docx"
      ],
      "minItems": 1,
      "maxItems": 5,
      "type": "array",
      "items": {
        "type": "string",
        "enum": [
          "json",
          "html",
          "markdown",
          "pdf",
          "docx"
        ]
      }
    },
    "output_profile": {
      "default": "obsidian_swrs_wiki",
      "type": "string",
      "enum": [
        "generic",
        "obsidian_swrs_wiki"
      ]
    },
    "include_attachments": {
      "default": true,
      "type": "boolean"
    },
    "generate_evidence_report": {
      "default": true,
      "type": "boolean"
    },
    "baseline_revision": {
      "description": "固定仓库 revision；PDF 和附件使用服务端返回的带版本 URI，不回退 HEAD。",
      "type": "string",
      "pattern": "^(?:0|[1-9][0-9]{0,15})$"
    },
    "max_baseline_project_work_items": {
      "default": 5000,
      "type": "integer",
      "minimum": 1,
      "maximum": 20000
    },
    "max_work_items": {
      "default": 2000,
      "type": "integer",
      "minimum": 1,
      "maximum": 5000
    },
    "max_attachments": {
      "default": 500,
      "type": "integer",
      "minimum": 0,
      "maximum": 2000
    },
    "max_attachment_bytes": {
      "default": 250000000,
      "type": "integer",
      "minimum": 0,
      "maximum": 1000000000
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    }
  },
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_export_document_assets

当用户要批量下载一个 LiveDoc 中的全部图片和附件，并保留工作项、附件 ID、原文件名、来源 URI、相对路径、字节数和 SHA-256 映射时使用；只读取 Polarion。

```json
{
  "type": "object",
  "properties": {
    "location": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500
    },
    "project_id": {
      "description": "明确的 Polarion 项目 ID；写操作必须提供 project_id 或 polarion_url。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
    },
    "polarion_url": {
      "description": "用于解析项目以及 Wiki 文档位置的 Polarion 浏览器 URL。",
      "type": "string",
      "maxLength": 2000,
      "format": "uri"
    },
    "output_directory": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500
    },
    "max_work_items": {
      "default": 2000,
      "type": "integer",
      "minimum": 1,
      "maximum": 5000
    },
    "max_attachments": {
      "default": 500,
      "type": "integer",
      "minimum": 0,
      "maximum": 2000
    },
    "max_attachment_bytes": {
      "default": 250000000,
      "type": "integer",
      "minimum": 0,
      "maximum": 1000000000
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    }
  },
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_export_document_baseline

当用户要按固定仓库 revision 导出 LiveDoc、工作项、历史附件及原生 PDF 时使用；校验服务端返回的版本 URI，缺失或不可访问时失败，不回退 HEAD。

```json
{
  "type": "object",
  "properties": {
    "location": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500
    },
    "project_id": {
      "description": "明确的 Polarion 项目 ID；写操作必须提供 project_id 或 polarion_url。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
    },
    "polarion_url": {
      "description": "用于解析项目以及 Wiki 文档位置的 Polarion 浏览器 URL。",
      "type": "string",
      "maxLength": 2000,
      "format": "uri"
    },
    "baseline_revision": {
      "type": "string",
      "pattern": "^(?:0|[1-9][0-9]{0,15})$"
    },
    "output_directory": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500
    },
    "formats": {
      "default": [
        "json",
        "html",
        "markdown",
        "docx"
      ],
      "minItems": 1,
      "maxItems": 5,
      "type": "array",
      "items": {
        "type": "string",
        "enum": [
          "json",
          "html",
          "markdown",
          "docx",
          "pdf"
        ]
      }
    },
    "include_attachments": {
      "default": false,
      "type": "boolean"
    },
    "max_attachments": {
      "default": 500,
      "type": "integer",
      "minimum": 0,
      "maximum": 2000
    },
    "max_attachment_bytes": {
      "default": 250000000,
      "type": "integer",
      "minimum": 0,
      "maximum": 1000000000
    },
    "output_profile": {
      "default": "obsidian_swrs_wiki",
      "type": "string",
      "enum": [
        "generic",
        "obsidian_swrs_wiki"
      ]
    },
    "max_work_items": {
      "default": 2000,
      "type": "integer",
      "minimum": 1,
      "maximum": 5000
    },
    "max_project_work_items": {
      "default": 5000,
      "type": "integer",
      "minimum": 1,
      "maximum": 20000
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    }
  },
  "required": [
    "baseline_revision"
  ],
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_export_document_docx

当用户要把一个已知 LiveDoc 生成为可在 Word/LibreOffice 打开的 DOCX，并保留章节、需求元数据、表格、图片和附件证据时使用；由结构化快照生成并执行 Open XML 校验，只读取 Polarion。

```json
{
  "type": "object",
  "properties": {
    "location": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500
    },
    "project_id": {
      "description": "明确的 Polarion 项目 ID；写操作必须提供 project_id 或 polarion_url。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
    },
    "polarion_url": {
      "description": "用于解析项目以及 Wiki 文档位置的 Polarion 浏览器 URL。",
      "type": "string",
      "maxLength": 2000,
      "format": "uri"
    },
    "output_directory": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500
    },
    "include_attachments": {
      "default": true,
      "type": "boolean"
    },
    "max_work_items": {
      "default": 2000,
      "type": "integer",
      "minimum": 1,
      "maximum": 5000
    },
    "max_attachments": {
      "default": 500,
      "type": "integer",
      "minimum": 0,
      "maximum": 2000
    },
    "max_attachment_bytes": {
      "default": 250000000,
      "type": "integer",
      "minimum": 0,
      "maximum": 1000000000
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    }
  },
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_export_document_markdown

当用户要把一个已知 LiveDoc 转成结构化 Markdown 或 Obsidian SWRS 页面，并保留需求 ID、章节层级、表格、图片、附件和来源证据时使用；只读取 Polarion。

```json
{
  "type": "object",
  "properties": {
    "location": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500
    },
    "project_id": {
      "description": "明确的 Polarion 项目 ID；写操作必须提供 project_id 或 polarion_url。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
    },
    "polarion_url": {
      "description": "用于解析项目以及 Wiki 文档位置的 Polarion 浏览器 URL。",
      "type": "string",
      "maxLength": 2000,
      "format": "uri"
    },
    "output_directory": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500
    },
    "output_profile": {
      "default": "obsidian_swrs_wiki",
      "type": "string",
      "enum": [
        "generic",
        "obsidian_swrs_wiki"
      ]
    },
    "include_attachments": {
      "default": true,
      "type": "boolean"
    },
    "max_work_items": {
      "default": 2000,
      "type": "integer",
      "minimum": 1,
      "maximum": 5000
    },
    "max_attachments": {
      "default": 500,
      "type": "integer",
      "minimum": 0,
      "maximum": 2000
    },
    "max_attachment_bytes": {
      "default": 250000000,
      "type": "integer",
      "minimum": 0,
      "maximum": 1000000000
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    }
  },
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_export_document_pdf

当用户要把一个已知 Polarion LiveDoc 通过服务器原生导出能力保存为 PDF 证据或离线文档时使用；只读取 Polarion，文件仅写入配置的隔离导出根目录。

```json
{
  "type": "object",
  "properties": {
    "location": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500
    },
    "project_id": {
      "description": "明确的 Polarion 项目 ID；写操作必须提供 project_id 或 polarion_url。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
    },
    "polarion_url": {
      "description": "用于解析项目以及 Wiki 文档位置的 Polarion 浏览器 URL。",
      "type": "string",
      "maxLength": 2000,
      "format": "uri"
    },
    "output_directory": {
      "description": "POLARION_EXPORT_ROOT 下的相对目录。",
      "type": "string",
      "minLength": 1,
      "maxLength": 500
    },
    "file_name": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200,
      "pattern": "\\.pdf$"
    },
    "paper_size": {
      "default": "A4",
      "type": "string",
      "enum": [
        "A4",
        "A3",
        "Letter",
        "Legal"
      ]
    },
    "orientation": {
      "default": "portrait",
      "type": "string",
      "enum": [
        "portrait",
        "landscape"
      ]
    },
    "fit_to_page_width": {
      "default": true,
      "type": "boolean"
    },
    "generate_bookmarks": {
      "default": true,
      "type": "boolean"
    },
    "include_header_footer": {
      "default": true,
      "type": "boolean"
    },
    "baseline_revision": {
      "type": "string",
      "pattern": "^(?:0|[1-9][0-9]{0,15})$"
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    }
  },
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_export_document_snapshot

当用户要把一个已知 LiveDoc 的文档元数据、首页内容、全部工作项及附件清单导出为可审计 JSON/离线 HTML，或选择性下载其既有附件时使用；只读取 Polarion，产物仅写入隔离导出根目录。

```json
{
  "type": "object",
  "properties": {
    "location": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500
    },
    "project_id": {
      "description": "明确的 Polarion 项目 ID；写操作必须提供 project_id 或 polarion_url。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
    },
    "polarion_url": {
      "description": "用于解析项目以及 Wiki 文档位置的 Polarion 浏览器 URL。",
      "type": "string",
      "maxLength": 2000,
      "format": "uri"
    },
    "output_directory": {
      "description": "POLARION_EXPORT_ROOT 下的相对目录。",
      "type": "string",
      "minLength": 1,
      "maxLength": 500
    },
    "formats": {
      "default": [
        "json",
        "html"
      ],
      "minItems": 1,
      "maxItems": 2,
      "type": "array",
      "items": {
        "type": "string",
        "enum": [
          "json",
          "html"
        ]
      }
    },
    "include_attachments": {
      "default": false,
      "type": "boolean"
    },
    "max_work_items": {
      "default": 2000,
      "type": "integer",
      "minimum": 1,
      "maximum": 5000
    },
    "max_attachments": {
      "default": 200,
      "type": "integer",
      "minimum": 0,
      "maximum": 2000
    },
    "max_attachment_bytes": {
      "default": 100000000,
      "type": "integer",
      "minimum": 0,
      "maximum": 1000000000
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    }
  },
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_export_documents_batch

当用户要先预览并摘要确认一批 LiveDoc 的 JSON、HTML、PDF 或附件导出计划，再按同一 run_id 执行、失败重试或断点续跑时使用；只读取 Polarion，状态清单和文档产物仅写入隔离目录。

```json
{
  "type": "object",
  "properties": {
    "documents": {
      "minItems": 1,
      "maxItems": 50,
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "project_id": {
            "type": "string",
            "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
          },
          "document_location": {
            "type": "string",
            "minLength": 1,
            "maxLength": 500
          }
        },
        "required": [
          "project_id",
          "document_location"
        ],
        "additionalProperties": false
      }
    },
    "formats": {
      "default": [
        "json",
        "html",
        "markdown"
      ],
      "minItems": 1,
      "maxItems": 5,
      "type": "array",
      "items": {
        "type": "string",
        "enum": [
          "json",
          "html",
          "markdown",
          "pdf",
          "docx"
        ]
      }
    },
    "markdown_profile": {
      "default": "obsidian_swrs_wiki",
      "type": "string",
      "enum": [
        "generic",
        "obsidian_swrs_wiki"
      ]
    },
    "include_attachments": {
      "default": false,
      "type": "boolean"
    },
    "max_documents": {
      "default": 20,
      "type": "integer",
      "minimum": 1,
      "maximum": 50
    },
    "max_work_items_per_document": {
      "default": 2000,
      "type": "integer",
      "minimum": 1,
      "maximum": 5000
    },
    "max_total_work_items": {
      "default": 10000,
      "type": "integer",
      "minimum": 1,
      "maximum": 50000
    },
    "max_attachments": {
      "default": 500,
      "type": "integer",
      "minimum": 0,
      "maximum": 5000
    },
    "max_attachment_bytes": {
      "default": 500000000,
      "type": "integer",
      "minimum": 0,
      "maximum": 2000000000
    },
    "max_retries": {
      "default": 1,
      "type": "integer",
      "minimum": 0,
      "maximum": 3
    },
    "throttle_ms": {
      "default": 200,
      "type": "integer",
      "minimum": 0,
      "maximum": 5000
    },
    "continue_on_error": {
      "default": true,
      "type": "boolean"
    },
    "documents_per_call": {
      "default": 50,
      "description": "本次最多尝试多少个未完成文档；达到后保存 paused 检查点，用同一 run_id 与摘要续跑。",
      "type": "integer",
      "minimum": 1,
      "maximum": 50
    },
    "attachments_per_call": {
      "default": 50,
      "description": "本次最多发起多少次新附件下载；已校验的本地附件复用不占额度。达到后在附件边界暂停，用同一 run_id 续跑。",
      "type": "integer",
      "minimum": 1,
      "maximum": 5000
    },
    "background": {
      "default": false,
      "description": "摘要确认后启动独立后台作业，自动处理分段；关闭当前 MCP 不会停止已启动作业。",
      "type": "boolean"
    },
    "execute": {
      "default": false,
      "type": "boolean"
    },
    "expected_digest": {
      "type": "string",
      "pattern": "^[a-f0-9]{64}$"
    },
    "run_id": {
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$"
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    }
  },
  "required": [
    "documents"
  ],
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_export_simulink_requirements_package

当用户要把 Polarion LiveDoc 的完整需求层级、富文本、图片引用和内容缺口导入 Simulink Requirements，并继续关联模型实现或 Simulink Test 用例时使用；只读取 Polarion，包和审计清单仅写入隔离导出目录。

```json
{
  "type": "object",
  "properties": {
    "location": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500
    },
    "project_id": {
      "description": "明确的 Polarion 项目 ID；写操作必须提供 project_id 或 polarion_url。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
    },
    "polarion_url": {
      "description": "用于解析项目以及 Wiki 文档位置的 Polarion 浏览器 URL。",
      "type": "string",
      "maxLength": 2000,
      "format": "uri"
    },
    "output_directory": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500
    },
    "include_attachments": {
      "default": true,
      "type": "boolean"
    },
    "embed_images": {
      "default": true,
      "description": "将已取得图片以内嵌 data URI 写入需求包，避免移动 .slreqx 后丢图。",
      "type": "boolean"
    },
    "baseline_revision": {
      "type": "string",
      "pattern": "^(?:0|[1-9][0-9]{0,15})$"
    },
    "max_baseline_project_work_items": {
      "default": 5000,
      "type": "integer",
      "minimum": 1,
      "maximum": 20000
    },
    "module_asset_manifest_path": {
      "description": "可选的模块级图片恢复清单；必须位于 POLARION_EXPORT_ROOT 内，且每个图片文件会重新计算 SHA-256。",
      "type": "string",
      "minLength": 1,
      "maxLength": 2000
    },
    "recover_module_assets": {
      "default": true,
      "description": "存在模块图片引用且没有恢复清单时，自动尝试当前实例的 REST/模块下载入口，并生成绑定本次快照的清单。",
      "type": "boolean"
    },
    "require_complete_images": {
      "default": true,
      "description": "只要仍有内联图片未取得就拒绝生成包；显式设为 false 才允许部分包。",
      "type": "boolean"
    },
    "include_native_pdf_for_module_assets": {
      "default": true,
      "description": "发现模块级图片缺口时，把 Polarion 原生 PDF 作为隔离恢复来源。",
      "type": "boolean"
    },
    "max_work_items": {
      "default": 2000,
      "type": "integer",
      "minimum": 1,
      "maximum": 5000
    },
    "max_attachments": {
      "default": 500,
      "type": "integer",
      "minimum": 0,
      "maximum": 2000
    },
    "max_attachment_bytes": {
      "default": 250000000,
      "type": "integer",
      "minimum": 0,
      "maximum": 1000000000
    },
    "trace_entries": {
      "default": [],
      "maxItems": 20000,
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "work_item_id": {
            "type": "string",
            "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$"
          },
          "artifact_type": {
            "type": "string",
            "enum": [
              "model",
              "test",
              "requirement_set"
            ]
          },
          "artifact_uri": {
            "type": "string",
            "maxLength": 4000,
            "format": "uri"
          },
          "role": {
            "type": "string",
            "enum": [
              "implements",
              "verifies",
              "references"
            ]
          },
          "model_element": {
            "type": "string",
            "maxLength": 2000
          },
          "test_id": {
            "type": "string",
            "maxLength": 500
          },
          "artifact_sha256": {
            "type": "string",
            "pattern": "^[a-fA-F0-9]{64}$"
          }
        },
        "required": [
          "work_item_id",
          "artifact_type",
          "artifact_uri",
          "role"
        ],
        "additionalProperties": false
      }
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    }
  },
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_export_table_xlsx

当用户要在 Excel 中编辑 Polarion I/O 表或合并表并保留可核对的来源时使用；生成原生 XLSX、合并格和隐藏来源清单，之后可预览回导。

```json
{
  "type": "object",
  "properties": {
    "project_id": {
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
    },
    "work_item_id": {
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$"
    },
    "document_location": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500
    },
    "table_index": {
      "default": 0,
      "type": "integer",
      "minimum": 0,
      "maximum": 500
    },
    "output_directory": {
      "type": "string",
      "maxLength": 500
    }
  },
  "required": [
    "project_id",
    "work_item_id"
  ],
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_find_srs_documents

当用户要在一个或多个明确项目中自动查找 SRS、SWR、软件需求或需求规格 LiveDoc，并取得阶段、车型、条目数量和淘汰证据时使用；返回全部合格候选，不会直接替用户选唯一文档。

```json
{
  "type": "object",
  "properties": {
    "project_ids": {
      "minItems": 1,
      "maxItems": 50,
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
      }
    },
    "keywords": {
      "default": [
        "SRS",
        "SWR",
        "Software Requirement",
        "Software Requirements",
        "软件需求",
        "需求分析",
        "需求规格"
      ],
      "minItems": 1,
      "maxItems": 30,
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 100
      }
    },
    "stage_order": {
      "default": [
        "SOP",
        "PVS",
        "PVP",
        "PTP",
        "PPE",
        "OTS",
        "PV",
        "DV",
        "EP"
      ],
      "minItems": 1,
      "maxItems": 30,
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 20
      }
    },
    "vehicle_rules": {
      "default": [],
      "maxItems": 100,
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "vehicle": {
            "type": "string",
            "minLength": 1,
            "maxLength": 100
          },
          "patterns": {
            "minItems": 1,
            "maxItems": 20,
            "type": "array",
            "items": {
              "type": "string",
              "minLength": 1,
              "maxLength": 100
            }
          }
        },
        "required": [
          "vehicle",
          "patterns"
        ],
        "additionalProperties": false
      }
    },
    "min_work_items": {
      "default": 20,
      "type": "integer",
      "minimum": 0,
      "maximum": 100000
    },
    "document_limit_per_project": {
      "default": 200,
      "type": "integer",
      "minimum": 1,
      "maximum": 500
    },
    "candidate_limit_per_project": {
      "default": 50,
      "type": "integer",
      "minimum": 1,
      "maximum": 100
    },
    "throttle_ms": {
      "default": 0,
      "type": "integer",
      "minimum": 0,
      "maximum": 2000
    },
    "include_skipped_documents": {
      "default": true,
      "type": "boolean"
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    }
  },
  "required": [
    "project_ids"
  ],
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_generate_evidence_report

当用户要对隔离导出目录中的 PDF、JSON、HTML、Markdown 和附件形成文件清单、格式校验、字节数、SHA-256、覆盖率及缺图汇总时使用；不访问或修改 Polarion。

```json
{
  "type": "object",
  "properties": {
    "artifact_paths": {
      "minItems": 1,
      "maxItems": 5000,
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 2000
      }
    },
    "output_directory": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500
    },
    "file_stem": {
      "default": "polarion-evidence-report",
      "type": "string",
      "minLength": 1,
      "maxLength": 180
    },
    "project_id": {
      "description": "明确的 Polarion 项目 ID；写操作必须提供 project_id 或 polarion_url。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
    },
    "document_location": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    }
  },
  "required": [
    "artifact_paths"
  ],
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_get_attachment

当用户要下载指定工作项中的附件、图片或评审证据，并保留来源、大小和哈希信息时使用；只读取 Polarion，文件仅写入配置的隔离导出根目录。

```json
{
  "type": "object",
  "properties": {
    "work_item_id": {
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$"
    },
    "attachment_id": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "baseline_revision": {
      "type": "string",
      "pattern": "^(?:0|[1-9][0-9]{0,15})$"
    },
    "project_id": {
      "description": "明确的 Polarion 项目 ID；写操作必须提供 project_id 或 polarion_url。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
    },
    "polarion_url": {
      "description": "用于解析项目以及 Wiki 文档位置的 Polarion 浏览器 URL。",
      "type": "string",
      "maxLength": 2000,
      "format": "uri"
    },
    "output_directory": {
      "description": "POLARION_EXPORT_ROOT 下的相对目录。",
      "type": "string",
      "minLength": 1,
      "maxLength": 500
    },
    "file_name": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    }
  },
  "required": [
    "work_item_id",
    "attachment_id"
  ],
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_get_current_user

当用户要确认当前 MCP 以哪个 Polarion 账号运行、核对审计身份或排查权限时使用；该工具只读，口令认证时返回配置账号的公开用户信息。

```json
{
  "type": "object",
  "properties": {
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    }
  },
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_get_document

当用户提供 LiveDoc、Module 或 Wiki 链接/位置，并要查看文档标题、状态、位置等元数据时使用；若要读取文档内的需求列表，应使用 polarion_list_document_requirements。

```json
{
  "type": "object",
  "properties": {
    "location": {
      "description": "相对于项目文档根目录的文档位置。",
      "type": "string",
      "minLength": 1,
      "maxLength": 500
    },
    "project_id": {
      "description": "明确的 Polarion 项目 ID；写操作必须提供 project_id 或 polarion_url。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
    },
    "polarion_url": {
      "description": "用于解析项目以及 Wiki 文档位置的 Polarion 浏览器 URL。",
      "type": "string",
      "maxLength": 2000,
      "format": "uri"
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    }
  },
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_get_document_context

当用户分析某条需求或章节，需要父章节、子需求、相邻章节、段间正文、表格图片和外部引用清单时使用；完整内容写入隔离 JSON 文件，响应只返回有界导航摘要，保留空正文和未解析资源。

```json
{
  "type": "object",
  "properties": {
    "project_id": {
      "description": "明确的 Polarion 项目 ID；写操作必须提供 project_id 或 polarion_url。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
    },
    "polarion_url": {
      "description": "用于解析项目以及 Wiki 文档位置的 Polarion 浏览器 URL。",
      "type": "string",
      "maxLength": 2000,
      "format": "uri"
    },
    "location": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500
    },
    "work_item_id": {
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$"
    },
    "max_work_items": {
      "default": 2000,
      "type": "integer",
      "minimum": 1,
      "maximum": 5000
    },
    "output_directory": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    }
  },
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_get_export_run

当用户要检查导出进度、查看失败文档或在重启后恢复批量导出时使用；仅读取隔离目录的检查点，不访问 Polarion，也不创建目录。running 表示最后记录状态，不证明进程仍存活。

```json
{
  "type": "object",
  "properties": {
    "run_id": {
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$"
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    }
  },
  "required": [
    "run_id"
  ],
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_get_project_summary

当用户要判断一个项目是否为空、包含多少 LiveDoc 和文档工作项、最近文档活动时间以及有多少 SRS/SWR 候选时使用；统计结果带范围上限和完整性标记。

```json
{
  "type": "object",
  "properties": {
    "project_id": {
      "description": "明确的 Polarion 项目 ID；写操作必须提供 project_id 或 polarion_url。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
    },
    "polarion_url": {
      "description": "用于解析项目以及 Wiki 文档位置的 Polarion 浏览器 URL。",
      "type": "string",
      "maxLength": 2000,
      "format": "uri"
    },
    "document_limit": {
      "default": 200,
      "type": "integer",
      "minimum": 1,
      "maximum": 500
    },
    "work_item_count_document_limit": {
      "default": 20,
      "type": "integer",
      "minimum": 0,
      "maximum": 100
    },
    "srs_keywords": {
      "default": [
        "SRS",
        "SWR",
        "Software Requirement",
        "Software Requirements",
        "软件需求",
        "需求分析",
        "需求规格"
      ],
      "minItems": 1,
      "maxItems": 30,
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 100
      }
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    }
  },
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_get_work_item

当用户已知一个工作项 ID，并要查看其标题、描述、状态、负责人、评论、审批、附件元数据、自定义字段或追踪关系时使用；若要按条件查找多个工作项，应使用 polarion_query_work_items。

```json
{
  "type": "object",
  "properties": {
    "work_item_id": {
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$",
      "description": "Polarion 工作项 ID，例如 SWE-1234。"
    },
    "project_id": {
      "description": "明确的 Polarion 项目 ID；写操作必须提供 project_id 或 polarion_url。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
    },
    "polarion_url": {
      "description": "用于解析项目以及 Wiki 文档位置的 Polarion 浏览器 URL。",
      "type": "string",
      "maxLength": 2000,
      "format": "uri"
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    }
  },
  "required": [
    "work_item_id"
  ],
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_get_work_item_history

当用户要审计需求何时、由谁、改了哪些字段，或生成变更影响分析时使用；该工具只读，不修改历史或工作项。

```json
{
  "type": "object",
  "properties": {
    "work_item_id": {
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$"
    },
    "project_id": {
      "description": "明确的 Polarion 项目 ID；写操作必须提供 project_id 或 polarion_url。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
    },
    "polarion_url": {
      "description": "用于解析项目以及 Wiki 文档位置的 Polarion 浏览器 URL。",
      "type": "string",
      "maxLength": 2000,
      "format": "uri"
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    }
  },
  "required": [
    "work_item_id"
  ],
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_inspect_table_write

当表格写入超时、响应失败或验证不一致，需要区分当前正文与写前、期望正文的关系时使用；读取写前恢复记录并独立回读工作项，不自动重试或回滚。

```json
{
  "type": "object",
  "properties": {
    "prepared_path": {
      "type": "string",
      "minLength": 1,
      "maxLength": 2000
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    }
  },
  "required": [
    "prepared_path"
  ],
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_inspect_write_operation

当用户遇到字段、评论、附件、流程或表格写入超时、不确定是否生效或需要检查重复请求时使用；读取持久化步骤记录，并在已知项目与工作项 ID 时独立回读，绝不自动重放未知结果。

```json
{
  "type": "object",
  "properties": {
    "write_operation_id": {
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$"
    },
    "read_back": {
      "default": true,
      "type": "boolean"
    }
  },
  "required": [
    "write_operation_id"
  ],
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_list_accessible_projects

当用户要盘点当前账号可读取哪些 Polarion 项目、按名称或 ID 筛选候选项目，或在批量需求导出前建立项目范围清单时使用；只读取项目组和项目元数据，不修改 Polarion。

```json
{
  "type": "object",
  "properties": {
    "root_group_uri": {
      "type": "string",
      "minLength": 1,
      "maxLength": 2000
    },
    "include_inactive": {
      "default": false,
      "type": "boolean"
    },
    "name_include": {
      "default": [],
      "maxItems": 50,
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 100
      }
    },
    "name_exclude": {
      "default": [],
      "maxItems": 50,
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 100
      }
    },
    "id_include": {
      "default": [],
      "maxItems": 100,
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 128
      }
    },
    "id_exclude": {
      "default": [],
      "maxItems": 100,
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 128
      }
    },
    "limit": {
      "default": 500,
      "type": "integer",
      "minimum": 1,
      "maximum": 2000
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    }
  },
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_list_allowed_assignees

当用户准备给某个工作项分配负责人，或排查某账号为何不能被分配时使用；返回该工作项当前允许的负责人列表，不执行分配。

```json
{
  "type": "object",
  "properties": {
    "work_item_id": {
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$"
    },
    "project_id": {
      "description": "明确的 Polarion 项目 ID；写操作必须提供 project_id 或 polarion_url。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
    },
    "polarion_url": {
      "description": "用于解析项目以及 Wiki 文档位置的 Polarion 浏览器 URL。",
      "type": "string",
      "maxLength": 2000,
      "format": "uri"
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    }
  },
  "required": [
    "work_item_id"
  ],
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_list_custom_field_definitions

当用户准备写入测试步骤或其他自定义字段，需要先确认目标项目和工作项类型实际配置的字段 ID、名称、数据类型、必填和多值属性时使用；只读，不修改工作项。

```json
{
  "type": "object",
  "properties": {
    "project_id": {
      "description": "明确的 Polarion 项目 ID；写操作必须提供 project_id 或 polarion_url。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
    },
    "polarion_url": {
      "description": "用于解析项目以及 Wiki 文档位置的 Polarion 浏览器 URL。",
      "type": "string",
      "maxLength": 2000,
      "format": "uri"
    },
    "work_item_type": {
      "type": "string",
      "minLength": 1,
      "maxLength": 100
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    }
  },
  "required": [
    "work_item_type"
  ],
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_list_document_requirements

当用户要查看、盘点或分页读取某个已知 LiveDoc/Module 中包含哪些需求或工作项时使用；跨文档条件检索应使用 polarion_query_work_items。

```json
{
  "type": "object",
  "properties": {
    "location": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500
    },
    "offset": {
      "default": 0,
      "type": "integer",
      "minimum": 0,
      "maximum": 9007199254740991
    },
    "limit": {
      "default": 30,
      "type": "integer",
      "minimum": 1,
      "maximum": 100
    },
    "project_id": {
      "description": "明确的 Polarion 项目 ID；写操作必须提供 project_id 或 polarion_url。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
    },
    "polarion_url": {
      "description": "用于解析项目以及 Wiki 文档位置的 Polarion 浏览器 URL。",
      "type": "string",
      "maxLength": 2000,
      "format": "uri"
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    }
  },
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_list_documents

当用户要枚举指定项目下有哪些 LiveDoc/Module、寻找需求文档候选或在导出前核对文档位置时使用；返回文档元数据，不读取全部工作项正文。

```json
{
  "type": "object",
  "properties": {
    "sort": {
      "default": "updated",
      "type": "string",
      "minLength": 1,
      "maxLength": 100
    },
    "limit": {
      "default": 100,
      "type": "integer",
      "minimum": 1,
      "maximum": 500
    },
    "project_id": {
      "description": "明确的 Polarion 项目 ID；写操作必须提供 project_id 或 polarion_url。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
    },
    "polarion_url": {
      "description": "用于解析项目以及 Wiki 文档位置的 Polarion 浏览器 URL。",
      "type": "string",
      "maxLength": 2000,
      "format": "uri"
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    }
  },
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_list_link_roles

当用户询问项目支持哪些追踪关系、需要 role ID，或准备建立/解除关系但角色不确定时使用；该工具只读，不会修改任何关系。

```json
{
  "type": "object",
  "properties": {
    "project_id": {
      "description": "明确的 Polarion 项目 ID；写操作必须提供 project_id 或 polarion_url。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
    },
    "polarion_url": {
      "description": "用于解析项目以及 Wiki 文档位置的 Polarion 浏览器 URL。",
      "type": "string",
      "maxLength": 2000,
      "format": "uri"
    },
    "include_hidden": {
      "default": false,
      "type": "boolean"
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    }
  },
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_list_project_groups

当用户要了解 Polarion 项目树、按项目组限定后续项目发现范围，或核对项目属于哪个产品线/组织层级时使用；递归读取项目组，不读取或修改工作项。

```json
{
  "type": "object",
  "properties": {
    "root_group_uri": {
      "type": "string",
      "minLength": 1,
      "maxLength": 2000
    },
    "max_depth": {
      "default": 10,
      "type": "integer",
      "minimum": 0,
      "maximum": 20
    },
    "limit": {
      "default": 500,
      "type": "integer",
      "minimum": 1,
      "maximum": 2000
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    }
  },
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_list_project_users

当用户要查找项目成员、审批人或负责人 ID，或准备分配工作项但不确定账号时使用；该工具只读，不会改变成员或权限。

```json
{
  "type": "object",
  "properties": {
    "project_id": {
      "description": "明确的 Polarion 项目 ID；写操作必须提供 project_id 或 polarion_url。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
    },
    "polarion_url": {
      "description": "用于解析项目以及 Wiki 文档位置的 Polarion 浏览器 URL。",
      "type": "string",
      "maxLength": 2000,
      "format": "uri"
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    }
  },
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_list_work_item_actions

当用户要判断某个工作项当前可以执行哪些审批、发布、退回或其他状态流转，以及动作不可用的原因时使用；该工具只读，不会执行任何流程动作。

```json
{
  "type": "object",
  "properties": {
    "work_item_id": {
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$"
    },
    "project_id": {
      "description": "明确的 Polarion 项目 ID；写操作必须提供 project_id 或 polarion_url。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
    },
    "polarion_url": {
      "description": "用于解析项目以及 Wiki 文档位置的 Polarion 浏览器 URL。",
      "type": "string",
      "maxLength": 2000,
      "format": "uri"
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    }
  },
  "required": [
    "work_item_id"
  ],
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_manage_simulink_trace

当用户明确要求把 Simulink 模型、子系统、块或测试的可导航 URL 挂到 Polarion 工作项，或解除该入口时使用；Simulink 侧链接应外置保存到 .slmx。执行前必须精确确认 SIMULINK_TRACE:<projectId>:<workItemId>:<add|remove>:<url>。

```json
{
  "type": "object",
  "properties": {
    "work_item_id": {
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$"
    },
    "operation": {
      "type": "string",
      "enum": [
        "add",
        "remove"
      ]
    },
    "url": {
      "type": "string",
      "maxLength": 4000
    },
    "role": {
      "type": "string",
      "minLength": 1,
      "maxLength": 100
    },
    "confirmation": {
      "type": "string",
      "minLength": 1,
      "maxLength": 5000
    },
    "project_id": {
      "description": "明确的 Polarion 项目 ID；写操作必须提供 project_id 或 polarion_url。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
    },
    "polarion_url": {
      "description": "用于解析项目以及 Wiki 文档位置的 Polarion 浏览器 URL。",
      "type": "string",
      "maxLength": 2000,
      "format": "uri"
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    },
    "write_operation_id": {
      "description": "可选持久化写操作 ID；同 ID 与参数用于防重复，结果未知时要求回读。新业务意图使用新 ID。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$"
    }
  },
  "required": [
    "work_item_id",
    "operation",
    "url",
    "confirmation"
  ],
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_manage_work_item_approval

当用户明确要求增加审批人、设置审批状态或移除审批人时使用；执行前必须精确确认 APPROVAL:<projectId>:<workItemId>:<operation>:<userId>:<status-or-none>。

```json
{
  "type": "object",
  "properties": {
    "work_item_id": {
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$"
    },
    "user_id": {
      "type": "string",
      "minLength": 1,
      "maxLength": 100
    },
    "operation": {
      "type": "string",
      "enum": [
        "add",
        "set_status",
        "remove"
      ]
    },
    "status": {
      "type": "string",
      "minLength": 1,
      "maxLength": 100
    },
    "confirmation": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500
    },
    "project_id": {
      "description": "明确的 Polarion 项目 ID；写操作必须提供 project_id 或 polarion_url。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
    },
    "polarion_url": {
      "description": "用于解析项目以及 Wiki 文档位置的 Polarion 浏览器 URL。",
      "type": "string",
      "maxLength": 2000,
      "format": "uri"
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    },
    "write_operation_id": {
      "description": "可选持久化写操作 ID；同 ID 与参数用于防重复，结果未知时要求回读。新业务意图使用新 ID。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$"
    }
  },
  "required": [
    "work_item_id",
    "user_id",
    "operation",
    "confirmation"
  ],
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_manage_work_item_assignee

当用户明确要求给既有工作项增加或移除负责人时使用；建议先读取允许负责人。执行前必须精确确认 ASSIGNEE:<projectId>:<workItemId>:<add|remove>:<userId>。

```json
{
  "type": "object",
  "properties": {
    "work_item_id": {
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$"
    },
    "user_id": {
      "type": "string",
      "minLength": 1,
      "maxLength": 100
    },
    "operation": {
      "type": "string",
      "enum": [
        "add",
        "remove"
      ]
    },
    "confirmation": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500
    },
    "project_id": {
      "description": "明确的 Polarion 项目 ID；写操作必须提供 project_id 或 polarion_url。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
    },
    "polarion_url": {
      "description": "用于解析项目以及 Wiki 文档位置的 Polarion 浏览器 URL。",
      "type": "string",
      "maxLength": 2000,
      "format": "uri"
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    },
    "write_operation_id": {
      "description": "可选持久化写操作 ID；同 ID 与参数用于防重复，结果未知时要求回读。新业务意图使用新 ID。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$"
    }
  },
  "required": [
    "work_item_id",
    "user_id",
    "operation",
    "confirmation"
  ],
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_manage_work_item_attachment

当用户明确要求上传、新版本替换或删除工作项附件/验证证据时使用；只接受 Base64 内容。执行前必须精确确认 ATTACHMENT:<projectId>:<workItemId>:<operation>:<attachmentId-or-new>。

```json
{
  "type": "object",
  "properties": {
    "work_item_id": {
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$"
    },
    "operation": {
      "type": "string",
      "enum": [
        "create",
        "update",
        "delete"
      ]
    },
    "attachment_id": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "file_name": {
      "type": "string",
      "minLength": 1,
      "maxLength": 255
    },
    "title": {
      "type": "string",
      "maxLength": 500
    },
    "data_base64": {
      "type": "string",
      "maxLength": 20000000
    },
    "confirmation": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500
    },
    "project_id": {
      "description": "明确的 Polarion 项目 ID；写操作必须提供 project_id 或 polarion_url。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
    },
    "polarion_url": {
      "description": "用于解析项目以及 Wiki 文档位置的 Polarion 浏览器 URL。",
      "type": "string",
      "maxLength": 2000,
      "format": "uri"
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    },
    "write_operation_id": {
      "description": "可选持久化写操作 ID；同 ID 与参数用于防重复，结果未知时要求回读。新业务意图使用新 ID。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$"
    }
  },
  "required": [
    "work_item_id",
    "operation",
    "confirmation"
  ],
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_manage_work_item_table

当用户维护 I/O 表的单元格、增删行列或校验信号/类型/量程/枚举时使用；先 execute=false 预览，再凭摘要确认写入。行列操作按顺序解释坐标，限无合并格的矩形表；io_validation 使用显式列映射和物理值/原始值规则。索引从 0 开始。

```json
{
  "type": "object",
  "properties": {
    "project_id": {
      "description": "明确的 Polarion 项目 ID；写操作必须提供 project_id 或 polarion_url。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
    },
    "polarion_url": {
      "description": "用于解析项目以及 Wiki 文档位置的 Polarion 浏览器 URL。",
      "type": "string",
      "maxLength": 2000,
      "format": "uri"
    },
    "work_item_id": {
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$"
    },
    "document_location": {
      "description": "可选的所属 LiveDoc 位置；配置文档写入白名单时必须能解析到文档，并独立核验真实归属。",
      "type": "string",
      "minLength": 1,
      "maxLength": 500
    },
    "table_index": {
      "default": 0,
      "type": "integer",
      "minimum": 0,
      "maximum": 500
    },
    "offset": {
      "default": 0,
      "type": "integer",
      "minimum": 0,
      "maximum": 100000
    },
    "limit": {
      "default": 50,
      "type": "integer",
      "minimum": 1,
      "maximum": 100
    },
    "edits": {
      "default": [],
      "maxItems": 100,
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "table": {
            "type": "integer",
            "minimum": 0,
            "maximum": 500
          },
          "row": {
            "type": "integer",
            "minimum": 0,
            "maximum": 499
          },
          "column": {
            "type": "integer",
            "minimum": 0,
            "maximum": 199
          },
          "text": {
            "type": "string",
            "maxLength": 10000
          }
        },
        "required": [
          "table",
          "row",
          "column",
          "text"
        ],
        "additionalProperties": false
      }
    },
    "structure": {
      "default": [],
      "maxItems": 25,
      "type": "array",
      "items": {
        "oneOf": [
          {
            "type": "object",
            "properties": {
              "operation": {
                "type": "string",
                "const": "insert_row"
              },
              "table": {
                "type": "integer",
                "minimum": 0,
                "maximum": 500
              },
              "index": {
                "type": "integer",
                "minimum": 0,
                "maximum": 500
              },
              "values": {
                "minItems": 1,
                "maxItems": 200,
                "type": "array",
                "items": {
                  "type": "string",
                  "maxLength": 10000
                }
              },
              "cell_tag": {
                "type": "string",
                "enum": [
                  "td",
                  "th"
                ]
              }
            },
            "required": [
              "operation",
              "table",
              "index",
              "values"
            ],
            "additionalProperties": false
          },
          {
            "type": "object",
            "properties": {
              "operation": {
                "type": "string",
                "const": "delete_row"
              },
              "table": {
                "type": "integer",
                "minimum": 0,
                "maximum": 500
              },
              "index": {
                "type": "integer",
                "minimum": 0,
                "maximum": 499
              }
            },
            "required": [
              "operation",
              "table",
              "index"
            ],
            "additionalProperties": false
          },
          {
            "type": "object",
            "properties": {
              "operation": {
                "type": "string",
                "const": "insert_column"
              },
              "table": {
                "type": "integer",
                "minimum": 0,
                "maximum": 500
              },
              "index": {
                "type": "integer",
                "minimum": 0,
                "maximum": 200
              },
              "values": {
                "minItems": 1,
                "maxItems": 500,
                "type": "array",
                "items": {
                  "type": "string",
                  "maxLength": 10000
                }
              }
            },
            "required": [
              "operation",
              "table",
              "index",
              "values"
            ],
            "additionalProperties": false
          },
          {
            "type": "object",
            "properties": {
              "operation": {
                "type": "string",
                "const": "delete_column"
              },
              "table": {
                "type": "integer",
                "minimum": 0,
                "maximum": 500
              },
              "index": {
                "type": "integer",
                "minimum": 0,
                "maximum": 199
              }
            },
            "required": [
              "operation",
              "table",
              "index"
            ],
            "additionalProperties": false
          }
        ]
      }
    },
    "io_validation": {
      "type": "object",
      "properties": {
        "table": {
          "type": "integer",
          "minimum": 0,
          "maximum": 500
        },
        "header_rows": {
          "default": 1,
          "type": "integer",
          "minimum": 0,
          "maximum": 499
        },
        "columns": {
          "type": "object",
          "properties": {
            "signal": {
              "type": "integer",
              "minimum": 0,
              "maximum": 199
            },
            "data_type": {
              "type": "integer",
              "minimum": 0,
              "maximum": 199
            },
            "unit": {
              "type": "integer",
              "minimum": 0,
              "maximum": 199
            },
            "minimum": {
              "type": "integer",
              "minimum": 0,
              "maximum": 199
            },
            "maximum": {
              "type": "integer",
              "minimum": 0,
              "maximum": 199
            },
            "default_value": {
              "type": "integer",
              "minimum": 0,
              "maximum": 199
            },
            "enum_values": {
              "type": "integer",
              "minimum": 0,
              "maximum": 199
            },
            "direction": {
              "type": "integer",
              "minimum": 0,
              "maximum": 199
            }
          },
          "required": [
            "signal"
          ],
          "additionalProperties": false
        },
        "numeric_domain": {
          "default": "physical",
          "type": "string",
          "enum": [
            "physical",
            "raw"
          ]
        },
        "require_units": {
          "default": false,
          "type": "boolean"
        },
        "allowed_types": {
          "minItems": 1,
          "maxItems": 100,
          "type": "array",
          "items": {
            "type": "string",
            "minLength": 1,
            "maxLength": 100
          }
        },
        "allowed_units": {
          "minItems": 1,
          "maxItems": 100,
          "type": "array",
          "items": {
            "type": "string",
            "minLength": 1,
            "maxLength": 100
          }
        },
        "allowed_directions": {
          "default": [
            "input",
            "output",
            "inout",
            "in",
            "out",
            "i",
            "o",
            "i/o",
            "输入",
            "输出",
            "双向"
          ],
          "minItems": 1,
          "maxItems": 100,
          "type": "array",
          "items": {
            "type": "string",
            "minLength": 1,
            "maxLength": 100
          }
        }
      },
      "required": [
        "table",
        "columns"
      ],
      "additionalProperties": false
    },
    "execute": {
      "default": false,
      "type": "boolean"
    },
    "expected_digest": {
      "type": "string",
      "pattern": "^[a-f0-9]{64}$"
    },
    "confirmation": {
      "type": "string",
      "maxLength": 400
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    },
    "write_operation_id": {
      "description": "可选持久化写操作 ID；同 ID 与参数用于防重复，结果未知时要求回读。新业务意图使用新 ID。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$"
    }
  },
  "required": [
    "work_item_id"
  ],
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_move_document_part

当用户要调整 LiveDoc 章节父级或同级位置时使用；先预览完整子树及摘要，默认调用原生 SOAP moveWorkItemToDocument，也可显式选择 REST。执行后独立回读层级、正文、身份和关系；失败不自动换通道重放。

```json
{
  "type": "object",
  "properties": {
    "project_id": {
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$"
    },
    "document_location": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500
    },
    "work_item_id": {
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$"
    },
    "transport": {
      "default": "soap",
      "type": "string",
      "enum": [
        "soap",
        "rest"
      ]
    },
    "parent": {
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$"
    },
    "before": {
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$"
    },
    "after": {
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$"
    },
    "execute": {
      "default": false,
      "type": "boolean"
    },
    "expected_digest": {
      "type": "string",
      "pattern": "^[a-f0-9]{64}$"
    },
    "confirmation": {
      "type": "string",
      "maxLength": 300
    },
    "write_operation_id": {
      "description": "可选持久化写操作 ID；同 ID 与参数用于防重复，结果未知时要求回读。新业务意图使用新 ID。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$"
    }
  },
  "required": [
    "project_id",
    "document_location",
    "work_item_id"
  ],
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_perform_work_item_action

当用户明确要求依据 Polarion 工作流把某个工作项提交评审、批准、发布、退回或执行其他已配置状态流转时使用；应先调用 polarion_list_work_item_actions 获取当前可用的 action_id。执行前必须精确确认 WORKFLOW:<projectId>:<workItemId>:<actionId>。

```json
{
  "type": "object",
  "properties": {
    "work_item_id": {
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$"
    },
    "action_id": {
      "type": "integer",
      "minimum": 0,
      "maximum": 9007199254740991
    },
    "expected_updated": {
      "type": "string",
      "minLength": 1,
      "maxLength": 100
    },
    "confirmation": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500
    },
    "project_id": {
      "description": "明确的 Polarion 项目 ID；写操作必须提供 project_id 或 polarion_url。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
    },
    "polarion_url": {
      "description": "用于解析项目以及 Wiki 文档位置的 Polarion 浏览器 URL。",
      "type": "string",
      "maxLength": 2000,
      "format": "uri"
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    },
    "write_operation_id": {
      "description": "可选持久化写操作 ID；同 ID 与参数用于防重复，结果未知时要求回读。新业务意图使用新 ID。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$"
    }
  },
  "required": [
    "work_item_id",
    "action_id",
    "confirmation"
  ],
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_probe_extended_capabilities

当用户要确认当前实例是否能读取 REST 文档附件和章节，或区分权限限制与未支持的历史版本附件能力时使用；只读探测，不把读取成功当作写权限或历史字节版本证明。

```json
{
  "type": "object",
  "properties": {
    "project_id": {
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
    },
    "document_location": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500
    }
  },
  "required": [
    "project_id",
    "document_location"
  ],
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_probe_read_capabilities

当用户发现 polarion_status 显示认证成功但项目、LiveDoc、工作项或附件仍读不到，或在导出和 Simulink 导入前要确认真实权限边界时使用；逐项只读探测并区分登录成功与业务操作授权。

```json
{
  "type": "object",
  "properties": {
    "project_id": {
      "description": "明确的 Polarion 项目 ID；写操作必须提供 project_id 或 polarion_url。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
    },
    "polarion_url": {
      "description": "用于解析项目以及 Wiki 文档位置的 Polarion 浏览器 URL。",
      "type": "string",
      "maxLength": 2000,
      "format": "uri"
    },
    "document_location": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500
    },
    "work_item_id": {
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$"
    },
    "attachment_id": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500
    },
    "probe_attachment_content": {
      "default": false,
      "description": "显式启用工作项附件字节读取；默认仅检查工作项和附件元数据。",
      "type": "boolean"
    },
    "max_attachment_bytes": {
      "default": 10000000,
      "type": "integer",
      "minimum": 1,
      "maximum": 100000000
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    }
  },
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_query_baselines

当用户要盘点项目基线、核对需求基准版本或为审查报告选择比较基线时使用；当前仅提供只读查询，不创建、修改或删除基线。

```json
{
  "type": "object",
  "properties": {
    "query": {
      "type": "string",
      "minLength": 1,
      "maxLength": 1000
    },
    "sort": {
      "default": "name",
      "type": "string",
      "minLength": 1,
      "maxLength": 100
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    }
  },
  "required": [
    "query"
  ],
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_query_documents

当用户要在指定项目中按标题、状态、类型、位置或其他 Polarion Module 查询条件筛选 LiveDoc 候选时使用；查询会自动限定在目标项目内。

```json
{
  "type": "object",
  "properties": {
    "query": {
      "default": "",
      "type": "string",
      "maxLength": 1000
    },
    "sort": {
      "default": "updated",
      "type": "string",
      "minLength": 1,
      "maxLength": 100
    },
    "limit": {
      "default": 100,
      "type": "integer",
      "minimum": 1,
      "maximum": 500
    },
    "project_id": {
      "description": "明确的 Polarion 项目 ID；写操作必须提供 project_id 或 polarion_url。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
    },
    "polarion_url": {
      "description": "用于解析项目以及 Wiki 文档位置的 Polarion 浏览器 URL。",
      "type": "string",
      "maxLength": 2000,
      "format": "uri"
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    }
  },
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_query_documents_baseline

当用户要确认某个历史 baseline revision 当时包含哪些 LiveDoc，或为历史版本导出选择准确文档位置时使用；调用 Polarion 原生基线查询，只读且不回退到 HEAD。

```json
{
  "type": "object",
  "properties": {
    "project_id": {
      "description": "明确的 Polarion 项目 ID；写操作必须提供 project_id 或 polarion_url。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
    },
    "polarion_url": {
      "description": "用于解析项目以及 Wiki 文档位置的 Polarion 浏览器 URL。",
      "type": "string",
      "maxLength": 2000,
      "format": "uri"
    },
    "baseline_revision": {
      "type": "string",
      "pattern": "^[A-Za-z0-9_.:-]{1,100}$"
    },
    "query": {
      "default": "",
      "type": "string",
      "maxLength": 2000
    },
    "limit": {
      "default": 100,
      "type": "integer",
      "minimum": 1,
      "maximum": 500
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    }
  },
  "required": [
    "baseline_revision"
  ],
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_query_work_items

当用户要在整个项目中按类型、状态、标题或其他 Lucene 条件搜索、筛选或分页查找工作项时使用；已知单一工作项 ID 时应使用 polarion_get_work_item。

```json
{
  "type": "object",
  "properties": {
    "query": {
      "type": "string",
      "minLength": 1,
      "maxLength": 1000,
      "description": "不包含项目条件的 Polarion Lucene 查询。"
    },
    "sort": {
      "default": "id",
      "description": "Polarion 排序字段。",
      "type": "string",
      "minLength": 1,
      "maxLength": 100
    },
    "limit": {
      "default": 20,
      "type": "integer",
      "minimum": 1,
      "maximum": 100
    },
    "offset": {
      "default": 0,
      "type": "integer",
      "minimum": 0,
      "maximum": 900
    },
    "project_id": {
      "description": "明确的 Polarion 项目 ID；写操作必须提供 project_id 或 polarion_url。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
    },
    "polarion_url": {
      "description": "用于解析项目以及 Wiki 文档位置的 Polarion 浏览器 URL。",
      "type": "string",
      "maxLength": 2000,
      "format": "uri"
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    }
  },
  "required": [
    "query"
  ],
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_read_work_items_page

当用户要连续读取大文档或查询结果、避免翻页重复下载，或重启后继续读取时使用；首次保存限定范围快照，后续 cursor 只读本地同一结果，明确报告来源时点和截断。

```json
{
  "type": "object",
  "properties": {
    "project_id": {
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
    },
    "document_location": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500
    },
    "query": {
      "type": "string",
      "minLength": 1,
      "maxLength": 4000
    },
    "fields": {
      "default": [
        "id",
        "title",
        "type",
        "status",
        "updated",
        "module"
      ],
      "minItems": 1,
      "maxItems": 40,
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^[A-Za-z][A-Za-z0-9_.]*$"
      }
    },
    "sort": {
      "default": "id",
      "type": "string",
      "pattern": "^[A-Za-z][A-Za-z0-9_. ~-]{0,100}$"
    },
    "page_size": {
      "default": 30,
      "type": "integer",
      "minimum": 1,
      "maximum": 100
    },
    "max_items": {
      "default": 5000,
      "type": "integer",
      "minimum": 1,
      "maximum": 20000
    },
    "cursor": {
      "type": "string",
      "maxLength": 2000
    }
  },
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_recover_module_assets

当用户需要补齐 LiveDoc 模块级图片、消除需求包缺图或取得准确来源的图片恢复清单时使用；按已保存快照中的引用尝试 REST 和模块下载入口，只读下载、校验文件并保存来源映射，无法读取时明确报告。

```json
{
  "type": "object",
  "properties": {
    "snapshot_path": {
      "type": "string",
      "maxLength": 2000
    },
    "output_directory": {
      "type": "string",
      "maxLength": 500
    },
    "transport": {
      "default": "auto",
      "type": "string",
      "enum": [
        "auto",
        "rest",
        "module"
      ]
    },
    "max_attachment_bytes": {
      "default": 100000000,
      "type": "integer",
      "minimum": 1,
      "maximum": 1000000000
    },
    "max_attachments": {
      "default": 200,
      "type": "integer",
      "minimum": 1,
      "maximum": 1000
    }
  },
  "required": [
    "snapshot_path"
  ],
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_remove_work_item_link

当用户明确要求解除两个既有工作项之间某个特定追踪关系时使用；只删除关系，不删除工作项本身。执行前必须精确确认 UNLINK:<projectId>:<sourceId>:<role>:<targetId>。

```json
{
  "type": "object",
  "properties": {
    "project_id": {
      "description": "明确的 Polarion 项目 ID；写操作必须提供 project_id 或 polarion_url。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
    },
    "polarion_url": {
      "description": "用于解析项目以及 Wiki 文档位置的 Polarion 浏览器 URL。",
      "type": "string",
      "maxLength": 2000,
      "format": "uri"
    },
    "source_work_item_id": {
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$"
    },
    "target_work_item_id": {
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$"
    },
    "role": {
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$",
      "description": "目标 Polarion 项目中已配置的链接角色 ID，例如 verifies。"
    },
    "expected_updated": {
      "type": "string",
      "minLength": 1,
      "maxLength": 100
    },
    "confirmation": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    },
    "write_operation_id": {
      "description": "可选持久化写操作 ID；同 ID 与参数用于防重复，结果未知时要求回读。新业务意图使用新 ID。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$"
    }
  },
  "required": [
    "source_work_item_id",
    "target_work_item_id",
    "role",
    "confirmation"
  ],
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_select_latest_srs

当用户已有 SRS/SWR 候选清单，并要按车型分别依据阶段、状态、版本、更新时间和条目数量选择最优文档，同时查看每个落选理由时使用；本工具只做确定性选择，不访问或修改 Polarion。

```json
{
  "type": "object",
  "properties": {
    "candidates": {
      "minItems": 1,
      "maxItems": 1000,
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "project_id": {
            "type": "string",
            "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
          },
          "project_name": {
            "type": "string",
            "maxLength": 500
          },
          "document_location": {
            "type": "string",
            "minLength": 1,
            "maxLength": 500
          },
          "title": {
            "type": "string",
            "maxLength": 1000
          },
          "type": {
            "type": "string",
            "maxLength": 100
          },
          "status": {
            "type": "string",
            "maxLength": 100
          },
          "updated": {
            "type": "string",
            "maxLength": 100
          },
          "module_uri": {
            "type": "string",
            "maxLength": 2000
          },
          "work_item_count": {
            "type": "integer",
            "minimum": 0,
            "maximum": 1000000
          },
          "matched_keywords": {
            "default": [],
            "maxItems": 30,
            "type": "array",
            "items": {
              "type": "string",
              "maxLength": 100
            }
          },
          "stage": {
            "type": "string",
            "maxLength": 20
          },
          "stage_rank": {
            "type": "integer",
            "minimum": 0,
            "maximum": 100
          },
          "vehicle": {
            "type": "string",
            "minLength": 1,
            "maxLength": 100
          },
          "version": {
            "maxItems": 4,
            "type": "array",
            "items": {
              "type": "integer",
              "minimum": 0,
              "maximum": 9007199254740991
            }
          },
          "source_revision": {
            "default": "head",
            "type": "string",
            "const": "head"
          }
        },
        "required": [
          "project_id",
          "document_location",
          "work_item_count",
          "vehicle"
        ],
        "additionalProperties": false
      }
    },
    "stage_order": {
      "default": [
        "SOP",
        "PVS",
        "PVP",
        "PTP",
        "PPE",
        "OTS",
        "PV",
        "DV",
        "EP"
      ],
      "minItems": 1,
      "maxItems": 30,
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 20
      }
    },
    "preferred_statuses": {
      "default": [
        "released",
        "approved",
        "final"
      ],
      "minItems": 1,
      "maxItems": 20,
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 100
      }
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    }
  },
  "required": [
    "candidates"
  ],
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_set_comment_resolved

当用户明确要求把某条既有评审评论标记为已解决或重新打开时使用；不会删除评论或修改工作项状态。执行前必须精确确认 RESOLVE_COMMENT:<projectId>:<workItemId>:<commentId>:<true|false>。

```json
{
  "type": "object",
  "properties": {
    "work_item_id": {
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$"
    },
    "comment_id": {
      "type": "string",
      "minLength": 1,
      "maxLength": 200
    },
    "resolved": {
      "type": "boolean"
    },
    "expected_updated": {
      "type": "string",
      "minLength": 1,
      "maxLength": 100
    },
    "confirmation": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500
    },
    "project_id": {
      "description": "明确的 Polarion 项目 ID；写操作必须提供 project_id 或 polarion_url。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
    },
    "polarion_url": {
      "description": "用于解析项目以及 Wiki 文档位置的 Polarion 浏览器 URL。",
      "type": "string",
      "maxLength": 2000,
      "format": "uri"
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    },
    "write_operation_id": {
      "description": "可选持久化写操作 ID；同 ID 与参数用于防重复，结果未知时要求回读。新业务意图使用新 ID。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$"
    }
  },
  "required": [
    "work_item_id",
    "comment_id",
    "resolved",
    "confirmation"
  ],
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_set_work_item_custom_fields

当用户明确要求修改已有工作项的一个或多个自定义字段时使用；先核对字段定义和类型，再逐字段写入并独立回读。执行前必须精确确认 CUSTOM_FIELDS:<projectId>:<workItemId>。

```json
{
  "type": "object",
  "properties": {
    "project_id": {
      "description": "明确的 Polarion 项目 ID；写操作必须提供 project_id 或 polarion_url。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
    },
    "polarion_url": {
      "description": "用于解析项目以及 Wiki 文档位置的 Polarion 浏览器 URL。",
      "type": "string",
      "maxLength": 2000,
      "format": "uri"
    },
    "work_item_id": {
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$"
    },
    "fields": {
      "minItems": 1,
      "maxItems": 50,
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "key": {
            "type": "string",
            "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
          },
          "value_type": {
            "type": "string",
            "enum": [
              "string",
              "text",
              "boolean",
              "integer",
              "enum",
              "date"
            ]
          },
          "value": {
            "anyOf": [
              {
                "type": "string",
                "maxLength": 100000
              },
              {
                "type": "boolean"
              },
              {
                "type": "integer",
                "minimum": -9007199254740991,
                "maximum": 9007199254740991
              }
            ]
          }
        },
        "required": [
          "key",
          "value_type",
          "value"
        ],
        "additionalProperties": false
      }
    },
    "expected_updated": {
      "type": "string",
      "minLength": 1,
      "maxLength": 100
    },
    "confirmation": {
      "type": "string",
      "minLength": 1,
      "maxLength": 300
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    },
    "write_operation_id": {
      "description": "可选持久化写操作 ID；同 ID 与参数用于防重复，结果未知时要求回读。新业务意图使用新 ID。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$"
    }
  },
  "required": [
    "work_item_id",
    "fields",
    "confirmation"
  ],
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_status

当用户排查 Polarion MCP 连接、WSDL、凭据认证或写入策略，或在首次操作前确认环境可用性时使用；不读取或修改业务工作项。

```json
{
  "type": "object",
  "properties": {
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    }
  },
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_sync_knowledge_snapshot

当用户要把完整快照增量整理为可追溯知识节点时使用；未变节点复用，变化生成新版本，源端删除标记保留，已有产物被人工修改时拒绝覆盖。只写隔离导出目录，不写既有 vault。

```json
{
  "type": "object",
  "properties": {
    "snapshot_path": {
      "type": "string",
      "minLength": 1,
      "maxLength": 2000
    },
    "previous_manifest_path": {
      "type": "string",
      "minLength": 1,
      "maxLength": 2000
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    }
  },
  "required": [
    "snapshot_path"
  ],
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_sync_simulink_trace

当用户已有完整的需求—模型—测试期望清单，要审计 Polarion 当前超链接与清单的增量差异，或经确认后只在限定工作项、URL 前缀和角色范围内同步时使用；预检后状态漂移会导致摘要失配并拒绝写入。

```json
{
  "type": "object",
  "properties": {
    "scope_work_item_ids": {
      "minItems": 1,
      "maxItems": 100,
      "type": "array",
      "items": {
        "type": "string",
        "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$"
      }
    },
    "desired_entries": {
      "maxItems": 200,
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "work_item_id": {
            "type": "string",
            "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$"
          },
          "url": {
            "type": "string",
            "maxLength": 4000
          },
          "role": {
            "type": "string",
            "minLength": 1,
            "maxLength": 100
          }
        },
        "required": [
          "work_item_id",
          "url",
          "role"
        ],
        "additionalProperties": false
      }
    },
    "managed_url_prefixes": {
      "minItems": 1,
      "maxItems": 10,
      "type": "array",
      "items": {
        "type": "string",
        "maxLength": 1000
      }
    },
    "managed_roles": {
      "minItems": 1,
      "maxItems": 10,
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 100
      }
    },
    "execute": {
      "default": false,
      "type": "boolean"
    },
    "expected_digest": {
      "type": "string",
      "pattern": "^[a-f0-9]{16}$"
    },
    "confirmation": {
      "type": "string",
      "maxLength": 500
    },
    "project_id": {
      "description": "明确的 Polarion 项目 ID；写操作必须提供 project_id 或 polarion_url。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
    },
    "polarion_url": {
      "description": "用于解析项目以及 Wiki 文档位置的 Polarion 浏览器 URL。",
      "type": "string",
      "maxLength": 2000,
      "format": "uri"
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    },
    "write_operation_id": {
      "description": "可选持久化写操作 ID；同 ID 与参数用于防重复，结果未知时要求回读。新业务意图使用新 ID。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$"
    }
  },
  "required": [
    "scope_work_item_ids",
    "desired_entries",
    "managed_url_prefixes",
    "managed_roles"
  ],
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_sync_vault

当用户要把更新的需求快照合并到明确指定的 Obsidian vault 并保留人工分析时使用；先预览三方差异和冲突，摘要确认后备份并更新受管文件，支持中断恢复和删除保留。

```json
{
  "type": "object",
  "properties": {
    "snapshot_path": {
      "type": "string",
      "minLength": 1
    },
    "target_root": {
      "type": "string",
      "minLength": 1,
      "description": "Explicit absolute path to an existing user-selected vault directory."
    },
    "folder": {
      "default": "Polarion",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$"
    },
    "execute": {
      "default": false,
      "type": "boolean"
    },
    "expected_digest": {
      "type": "string",
      "pattern": "^[a-f0-9]{64}$"
    }
  },
  "required": [
    "snapshot_path",
    "target_root"
  ],
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_update_work_item

当用户明确要求修改已有工作项的标题、描述、类型或状态时使用；维护追踪关系应改用关联工具。执行前必须精确确认 UPDATE:<projectId>:<workItemId>。

```json
{
  "type": "object",
  "properties": {
    "project_id": {
      "description": "明确的 Polarion 项目 ID；写操作必须提供 project_id 或 polarion_url。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
    },
    "polarion_url": {
      "description": "用于解析项目以及 Wiki 文档位置的 Polarion 浏览器 URL。",
      "type": "string",
      "maxLength": 2000,
      "format": "uri"
    },
    "work_item_id": {
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$"
    },
    "title": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500
    },
    "description": {
      "type": "string",
      "maxLength": 50000
    },
    "type": {
      "type": "string",
      "minLength": 1,
      "maxLength": 100
    },
    "status": {
      "type": "string",
      "minLength": 1,
      "maxLength": 100
    },
    "expected_updated": {
      "type": "string",
      "minLength": 1,
      "maxLength": 100
    },
    "confirmation": {
      "type": "string",
      "minLength": 1,
      "maxLength": 300
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    },
    "write_operation_id": {
      "description": "可选持久化写操作 ID；同 ID 与参数用于防重复，结果未知时要求回读。新业务意图使用新 ID。",
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,79}$"
    }
  },
  "required": [
    "work_item_id",
    "confirmation"
  ],
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_validate_markdown_export

当用户已有隔离目录中的 Markdown 导出物，并要检查 frontmatter、章节层级、需求覆盖率、重复 ID、表格列数、缺图、空章节和超长行时使用；只读取本地产物。

```json
{
  "type": "object",
  "properties": {
    "markdown_path": {
      "type": "string",
      "minLength": 1,
      "maxLength": 2000
    },
    "snapshot_json_path": {
      "type": "string",
      "minLength": 1,
      "maxLength": 2000
    },
    "asset_manifest_path": {
      "type": "string",
      "minLength": 1,
      "maxLength": 2000
    },
    "available_asset_paths": {
      "default": [],
      "maxItems": 5000,
      "type": "array",
      "items": {
        "type": "string",
        "minLength": 1,
        "maxLength": 2000
      }
    },
    "require_frontmatter": {
      "default": true,
      "type": "boolean"
    },
    "response_format": {
      "default": "markdown",
      "description": "响应格式：markdown 供人员阅读，json 供机器处理。",
      "type": "string",
      "enum": [
        "markdown",
        "json"
      ]
    }
  },
  "required": [
    "markdown_path"
  ],
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```

## polarion_validate_model_interface

当用户要核对需求 I/O 表与显式模型或数据字典接口清单的名称、方向、类型、单位、范围和浮点精度时使用；只采用明确映射及缩放规则，输出差异与精度证据，不修改需求或模型。

```json
{
  "type": "object",
  "properties": {
    "io_validation": {
      "type": "object",
      "properties": {
        "table": {
          "type": "integer",
          "minimum": 0,
          "maximum": 500
        },
        "header_rows": {
          "default": 1,
          "type": "integer",
          "minimum": 0,
          "maximum": 499
        },
        "columns": {
          "type": "object",
          "properties": {
            "signal": {
              "type": "integer",
              "minimum": 0,
              "maximum": 199
            },
            "data_type": {
              "type": "integer",
              "minimum": 0,
              "maximum": 199
            },
            "unit": {
              "type": "integer",
              "minimum": 0,
              "maximum": 199
            },
            "minimum": {
              "type": "integer",
              "minimum": 0,
              "maximum": 199
            },
            "maximum": {
              "type": "integer",
              "minimum": 0,
              "maximum": 199
            },
            "default_value": {
              "type": "integer",
              "minimum": 0,
              "maximum": 199
            },
            "enum_values": {
              "type": "integer",
              "minimum": 0,
              "maximum": 199
            },
            "direction": {
              "type": "integer",
              "minimum": 0,
              "maximum": 199
            }
          },
          "required": [
            "signal"
          ],
          "additionalProperties": false
        },
        "numeric_domain": {
          "default": "physical",
          "type": "string",
          "enum": [
            "physical",
            "raw"
          ]
        },
        "require_units": {
          "default": false,
          "type": "boolean"
        },
        "allowed_types": {
          "minItems": 1,
          "maxItems": 100,
          "type": "array",
          "items": {
            "type": "string",
            "minLength": 1,
            "maxLength": 100
          }
        },
        "allowed_units": {
          "minItems": 1,
          "maxItems": 100,
          "type": "array",
          "items": {
            "type": "string",
            "minLength": 1,
            "maxLength": 100
          }
        },
        "allowed_directions": {
          "default": [
            "input",
            "output",
            "inout",
            "in",
            "out",
            "i",
            "o",
            "i/o",
            "输入",
            "输出",
            "双向"
          ],
          "minItems": 1,
          "maxItems": 100,
          "type": "array",
          "items": {
            "type": "string",
            "minLength": 1,
            "maxLength": 100
          }
        }
      },
      "required": [
        "table",
        "columns"
      ],
      "additionalProperties": false
    },
    "name_mappings": {
      "default": [],
      "maxItems": 20000,
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "source": {
            "type": "string",
            "minLength": 1
          },
          "model": {
            "type": "string",
            "minLength": 1
          }
        },
        "required": [
          "source",
          "model"
        ],
        "additionalProperties": false
      }
    },
    "direction_mappings": {
      "default": [],
      "maxItems": 100,
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "source": {
            "type": "string",
            "minLength": 1
          },
          "model": {
            "type": "string",
            "enum": [
              "input",
              "output",
              "parameter"
            ]
          }
        },
        "required": [
          "source",
          "model"
        ],
        "additionalProperties": false
      }
    },
    "type_mappings": {
      "default": [],
      "maxItems": 100,
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "source": {
            "type": "string",
            "minLength": 1
          },
          "model": {
            "type": "string",
            "minLength": 1
          }
        },
        "required": [
          "source",
          "model"
        ],
        "additionalProperties": false
      }
    },
    "signal_transforms": {
      "default": [],
      "maxItems": 20000,
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "signal": {
            "type": "string",
            "minLength": 1
          },
          "scale": {
            "type": "string",
            "minLength": 1,
            "maxLength": 300
          },
          "offset": {
            "type": "string",
            "minLength": 1,
            "maxLength": 300
          }
        },
        "required": [
          "signal",
          "scale",
          "offset"
        ],
        "additionalProperties": false
      }
    },
    "unit_conversions": {
      "default": [],
      "maxItems": 100,
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "from": {
            "type": "string",
            "minLength": 1
          },
          "to": {
            "type": "string",
            "minLength": 1
          },
          "scale": {
            "type": "string",
            "minLength": 1,
            "maxLength": 300
          },
          "offset": {
            "type": "string",
            "minLength": 1,
            "maxLength": 300
          }
        },
        "required": [
          "from",
          "to",
          "scale",
          "offset"
        ],
        "additionalProperties": false
      }
    },
    "float_tolerances": {
      "default": [],
      "maxItems": 20000,
      "type": "array",
      "items": {
        "type": "object",
        "properties": {
          "signal": {
            "type": "string",
            "minLength": 1
          },
          "absolute": {
            "type": "string",
            "minLength": 1,
            "maxLength": 300
          },
          "relative": {
            "type": "string",
            "minLength": 1,
            "maxLength": 300
          }
        },
        "required": [
          "signal"
        ],
        "additionalProperties": false
      }
    },
    "require_all_manifest_entries": {
      "default": false,
      "type": "boolean"
    },
    "project_id": {
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$"
    },
    "work_item_id": {
      "type": "string",
      "pattern": "^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$"
    },
    "document_location": {
      "type": "string",
      "minLength": 1,
      "maxLength": 500
    },
    "interface_manifest_path": {
      "type": "string",
      "minLength": 1,
      "maxLength": 2000
    }
  },
  "required": [
    "io_validation",
    "project_id",
    "work_item_id",
    "interface_manifest_path"
  ],
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "additionalProperties": false
}
```
