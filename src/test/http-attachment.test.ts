import assert from "node:assert/strict";
import test from "node:test";
import { PolarionSoapClient } from "../soap.js";
import type { PolarionConfig } from "../types.js";
const config: PolarionConfig = { baseUrl: "https://example.com/polarion", authMode: "password", username: "fixture", password: "fixture-secret", projectId: "P", defaultDocumentLocation: "", timeoutMs: 1000 };
test("module attachment web login uses the observed same-origin form once and never accepts cross-origin targets", async () => {
  let posts = 0, images = 0, expire = false;
  const fake: typeof fetch = async (url, options) => {
    const path = new URL(String(url)).pathname;
    if (path.endsWith("SessionWebService")) return new Response("<Envelope><Header><sessionID>test</sessionID></Header><Body><logInResponse/></Body></Envelope>", { headers: { "set-cookie": "soap=test; Path=/" } });
    if (path.endsWith("j_security_check")) { posts++; const form = new URLSearchParams(String(options?.body)); assert.equal(form.get("csrfToken"), "csrf"); assert.equal(form.get("j_password"), "fixture-secret"); return new Response(null, { status: 302, headers: { "set-cookie": "web=authenticated; Path=/" } }); }
    images++; const headers = new Headers(options?.headers);
    const authenticated = headers.get("cookie")?.includes("web=authenticated") && !expire; expire = false;
    return authenticated ? new Response(Buffer.from("image"), { headers: { "content-type": "image/png" } }) :
      new Response('<form method="post" id="logInForm" action="j_security_check"><input name="csrfToken" value="csrf"/></form>', { headers: { "content-type": "text/html", "set-cookie": "browser=pending; Path=/" } });
  };
  const client = new PolarionSoapClient(config, fake);
  assert.equal((await client.readAttachmentResource("/module-attachment/P/D/image.png", 1000)).data.toString(), "image");
  await client.readAttachmentResource("/module-attachment/P/D/other.png", 1000);
  assert.equal(posts, 1); assert.equal(images, 3);
  expire = true;
  assert.equal((await client.readAttachmentResource("/module-attachment/P/D/later.png", 1000)).data.toString(), "image");
  assert.equal(posts, 2);
  await assert.rejects(client.readAttachmentResource("/module-attachment/../secret", 1000), /Unsupported/);
  const unsafe = new PolarionSoapClient(config, async (url, options) => String(url).endsWith("SessionWebService") ? fake(url, options) :
    new Response('<form method="post" id="logInForm" action="https://evil.example/j_security_check"><input name="csrfToken" value="csrf"/></form>', { headers: { "content-type": "text/html" } }));
  await assert.rejects(unsafe.readAttachmentResource("/module-attachment/P/D/image.png", 1000), /authentication form target/);
  assert.equal(posts, 2);
});
