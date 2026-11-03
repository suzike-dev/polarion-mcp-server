import { createHash } from "node:crypto";
import { XMLParser, XMLValidator } from "fast-xml-parser";

export type DiagnosticCode = "authentication" | "permission" | "not_found" | "unsupported" | "invalid_field" | "transient_transport" | "configuration" | "unknown";

export function diagnoseFailure(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  let code: DiagnosticCode = "unknown";
  if (/not configured|configuration|missing credentials/i.test(message)) code = "configuration";
  else if (/AuthenticationFailed|authentication failed|invalid credentials|HTTP 401\b/i.test(message)) code = "authentication";
  else if (/not authorized|forbidden|permission|access denied|HTTP 403\b/i.test(message)) code = "permission";
  else if (/unknown field|invalid field|undefined keys|not a valid field|field.*(?:not found|does not exist)/i.test(message)) code = "invalid_field";
  else if (/not supported|unsupported|no such operation|operation.*not found|NoSuchMethod/i.test(message)) code = "unsupported";
  else if (/not found|does not exist|unresolvable|HTTP 404\b/i.test(message)) code = "not_found";
  else if (/timeout|timed out|AbortError|ECONNRESET|ECONNREFUSED|ENOTFOUND|fetch failed|HTTP (?:429|502|503|504)\b/i.test(message)) code = "transient_transport";
  const advice: Record<DiagnosticCode, string> = {
    authentication: "检查认证方式及凭据配置；凭据被拒后修正配置并重启，不反复尝试登录。",
    permission: "核对当前账号对目标对象及操作的权限；可用已知对象直接读取与枚举结果交叉检查。",
    not_found: "核对项目、文档位置或工作项 ID；枚举为空或对象不可解析不证明项目没有内容。",
    unsupported: "核对目标实例 WSDL 与版本，选择已支持的接口或保留明确恢复清单。",
    invalid_field: "对照当前实例合约选择字段；使用最小字段集检查，避免直接复用其他版本字段。",
    transient_transport: "检查网络或服务器状态；只读请求可有限重试，结果未知的写操作应先回读对账。",
    configuration: "补齐本地非秘密目标参数与安全凭据配置，再重启服务。",
    unknown: "保留失败操作及脱敏错误，检查目标对象；不要把未知错误归因为空项目。"
  };
  return { code, next_action: advice[code], retryable_read: code === "transient_transport" };
}

/** Describes advertised operations only; WSDL is never proof of account authorization. */
export function inspectWsdl(xml: string) {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml) || XMLValidator.validate(xml) !== true) throw new Error("Invalid WSDL XML.");
  const parser = new XMLParser({ ignoreAttributes: false, removeNSPrefix: true, processEntities: false });
  const parsed = parser.parse(xml) as { definitions?: { portType?: unknown } };
  const ports = parsed.definitions?.portType;
  if (!ports) throw new Error("Response is not a WSDL with a portType; an HTTP 200 login page is not a SOAP contract.");
  const names = new Set<string>();
  for (const port of Array.isArray(ports) ? ports : [ports]) {
    const operations = (port as { operation?: unknown }).operation;
    for (const operation of Array.isArray(operations) ? operations : operations ? [operations] : []) {
      const name = (operation as Record<string, unknown>)["@_name"];
      if (typeof name === "string" && /^[A-Za-z][A-Za-z0-9_]*$/.test(name)) names.add(name);
    }
  }
  if (names.size === 0) throw new Error("WSDL does not advertise any operations.");
  return { sha256: createHash("sha256").update(xml).digest("hex"), operations: [...names].sort(),
    authorization_verified: false, product_version: null,
    version_evidence: "WSDL operation inventory does not reliably identify the Polarion product version." };
}
