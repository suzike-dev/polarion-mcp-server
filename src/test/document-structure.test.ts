import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { normalizeWorkItem } from "../soap.js";
import { documentMoveSchema, planDocumentMove, moveDocumentPart } from "../document-structure.js";
import { PolarionSoapClient } from "../soap.js";

test("SOAP move sends server URIs, zero-based child position and retains the requested parent", async () => {
  let body = "";
  const client = new PolarionSoapClient({ baseUrl: "https://example.com/polarion", authMode: "password", username: "fixture", password: "fixture", projectId: "P", defaultDocumentLocation: "", timeoutMs: 1000 }, async (_url, init) => {
    body = String(init?.body);
    return new Response(body.includes("<svc:logIn>") ? '<Envelope><Header><sessionID>fixture</sessionID></Header><Body><logInResponse/></Body></Envelope>' : '<moveWorkItemToDocumentResponse/>');
  });
  await client.moveWorkItemToDocument("subterra:wi:A", "subterra:doc", undefined, 0);
  assert.match(body, /<svc:parentWorkItemURI xsi:nil="true"\/>/); assert.match(body, /<svc:position>0<\/svc:position>/);
  assert.match(body, /<svc:retainDocumentFlow>false<\/svc:retainDocumentFlow>/);
  await client.moveWorkItemToDocument("subterra:wi:A", "subterra:doc", "subterra:wi:C", 1);
  assert.match(body, /<svc:parentWorkItemURI>subterra:wi:C<\/svc:parentWorkItemURI>/);
});

test("numbering-disabled LiveDoc uses complete HTML markers and preserves a moved subtree without explicit links", async () => {
  const root = await mkdtemp(join(tmpdir(), "polarion-unnumbered-move-"));
  try {
    const marker = (id: string, level: number) => `<h${level} id="polarion_wiki macro name=module-workitem;params=id=${id}">${id}</h${level}>`;
    const document = { uri: "doc", structure_link_role: "parent", links_from_parent_to_child: false, home_page_content: "<p>Free text</p>" + marker("A",1) + marker("B",2) + marker("C",3) + marker("D",1) };
    const items = ["A","D","B","C"].map(id => ({ ...normalizeWorkItem({ id, title:id, type:{id:"heading"} }), uri:`wi:${id}`,module_uri:"doc" }));
    const input = documentMoveSchema.parse({ project_id:"P",document_location:"D/SWR",work_item_id:"B",parent:"D" });
    const plan = planDocumentMove(input,document,items);
    assert.equal(plan.structure_source,"livedoc_heading_markers"); assert.deepEqual(plan.moved_ids,["B","C"]);
    const client = { getDocumentWorkItems:async()=>({document,items}), moveDocumentPart:async()=>{throw new Error("unexpected REST");},moveWorkItemToDocument:async()=>{document.home_page_content="<p>Free text</p>"+marker("A",1)+marker("D",1)+marker("B",2)+marker("C",3);} };
    const result = await moveDocumentPart({exportRoot:root,client},{...input,execute:true,expected_digest:plan.digest,confirmation:plan.confirmation});
    assert.equal("verified" in result && result.verified,true);
    const rootMove=planDocumentMove({...input,parent:undefined,after:"A"},document,items); assert.equal(rootMove.target_position,1);
    assert.throws(()=>planDocumentMove(input,{...document,home_page_content:document.home_page_content+marker("B",1)},items),/complete unique/);
  } finally { await rm(root,{recursive:true,force:true}); }
});

test("SOAP subtree move permits only configured structural edge changes and never replays through REST", async () => {
  const root = await mkdtemp(join(tmpdir(), "polarion-soap-move-"));
  try {
    for (const forward of [false, true]) {
      const document = { uri: "doc", home_page_content: "<p>Free text</p>", structure_link_role: "has_parent", links_from_parent_to_child: forward };
      const item = (id: string, outline: string) => ({ ...normalizeWorkItem({ id, title: id, type: { id: "heading" }, outlineNumber: outline }), uri: `wi:${id}`, module_uri: "doc", outline_number: outline });
      const original = () => { const rows = [item("A", "1"), item("B", "1.1"), item("C", "2")]; rows[forward ? 0 : 1]!.linked_work_items = [{ role: "has_parent", work_item_uri: forward ? "wi:B" : "wi:A", suspect: false }]; return rows; };
      let items = original(), damage = false, writes = 0;
      const client = { getDocumentWorkItems: async () => ({ document, items }), moveDocumentPart: async () => { throw new Error("Must not replay via REST"); }, moveWorkItemToDocument: async (uri: string, doc: string, parent: string | undefined, position: number) => {
        assert.equal(uri, "wi:B"); assert.equal(doc, "doc"); assert.equal(parent, "wi:C"); assert.equal(position, 0); writes++;
        items = [item("A", "1"), item("C", "2"), item("B", "2.1")];
        items[forward ? 1 : 2]!.linked_work_items = [{ role: "has_parent", work_item_uri: forward ? "wi:B" : "wi:C", suspect: false }];
        if (damage) items[0]!.linked_work_items.push({ role: "verifies", work_item_uri: "foreign" });
      } };
      const input = documentMoveSchema.parse({ project_id: "P", document_location: "D/SWR", work_item_id: "B", parent: "C" });
      for (const corrupt of [false, true]) {
        items = original(); damage = corrupt;
        const plan = planDocumentMove(input, document, items);
        const result = await moveDocumentPart({ exportRoot: root, client }, { ...input, execute: true, expected_digest: plan.digest, confirmation: plan.confirmation });
        assert.equal("verified" in result && result.verified, !corrupt);
      }
      assert.equal(writes, 2);
      items = original(); const plan = planDocumentMove(input, document, items);
      await assert.rejects(moveDocumentPart({ exportRoot: root, client: { ...client, moveWorkItemToDocument: async () => { throw new Error("timeout: unknown outcome"); } } }, { ...input, execute: true, expected_digest: plan.digest, confirmation: plan.confirmation }), /unknown outcome/);
    }
  } finally { await rm(root, { recursive: true, force: true }); }
});
test("document move previews owned subtrees, validates destination and independently checks hierarchy", async () => {
  const root = await mkdtemp(join(tmpdir(), "polarion-move-"));
  const document = { uri: "doc", id: "D", updated: "t1", home_page_content: "<p>Keep free document content</p>" };
  const item = (id: string, outline: string) => ({ ...normalizeWorkItem({ id, title: id, type: { id: "heading" }, outlineNumber: outline }), module_uri: "doc", outline_number: outline });
  let items = [item("A", "1"), item("B", "1.1"), item("C", "2")], writes = 0;
  const input = documentMoveSchema.parse({ project_id: "P", document_location: "D/SWR", work_item_id: "A", parent: "C", transport: "rest" });
  const client = { getDocumentWorkItems: async (_project: string, _location: string, fields: string[]) => {
    assert.ok(fields.includes("module")); assert.ok(!fields.includes("moduleURI")); return { document, items };
  }, moveDocumentPart: async () => { writes++; items = [item("C", "1"), item("A", "1.1"), item("B", "1.1.1")]; }, moveWorkItemToDocument: async () => { throw new Error("Unexpected SOAP fallback"); } };
  try {
    const plan = planDocumentMove(input, document, items); assert.deepEqual(plan.moved_ids, ["A", "B"]);
    const titled = [item("TITLE", ""), ...items];
    assert.deepEqual(planDocumentMove(input, document, titled).moved_ids, ["A", "B"]);
    assert.throws(() => planDocumentMove({ ...input, work_item_id: "TITLE" }, document, titled), /title must remain/);
    assert.throws(() => planDocumentMove(input, document, [item("TITLE", ""), item("OTHER", ""), ...items]), /outline positions/);
    assert.throws(() => planDocumentMove(input, document, [...items, items[0]!]), /duplicate/);
    assert.throws(() => planDocumentMove({ ...input, parent: "B" }, document, items), /subtree/);
    assert.throws(() => planDocumentMove(input, document, [{ ...items[0]!, module_uri: "foreign" }, ...items.slice(1)]), /ownership/);
    assert.throws(() => planDocumentMove(input, document, [items[0]!, { ...items[1]!, module_uri: "foreign" }, items[2]!]), /Subtree and destination/);
    await assert.rejects(moveDocumentPart({ exportRoot: root, client }, { ...input, execute: true, expected_digest: "0".repeat(64) }), /preview changed/); assert.equal(writes, 0);
    const result = await moveDocumentPart({ exportRoot: root, client }, { ...input, execute: true, expected_digest: plan.digest, confirmation: plan.confirmation });
    assert.equal("verified" in result && result.verified, true); assert.equal(writes, 1);
    items = [item("A", "1"), item("B", "1.1"), item("C", "2")];
    items[0]!.linked_work_items = [{ role: "verifies", work_item_uri: "external" }];
    const originalHome = document.home_page_content, nextPlan = planDocumentMove(input, document, items);
    const damagingClient = { ...client, moveDocumentPart: async () => { await client.moveDocumentPart(); document.home_page_content = ""; } };
    const damaged = await moveDocumentPart({ exportRoot: root, client: damagingClient }, { ...input, execute: true, expected_digest: nextPlan.digest, confirmation: nextPlan.confirmation });
    assert.equal("verified" in damaged && damaged.verified, false);
    assert.equal("relationships_preserved" in damaged && damaged.relationships_preserved, false);
    assert.equal("free_content_preserved" in damaged && damaged.free_content_preserved, false); document.home_page_content = originalHome;
  } finally { await rm(root, { recursive: true, force: true }); }
});
