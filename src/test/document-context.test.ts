import assert from "node:assert/strict";
import test from "node:test";
import { buildDocumentContext } from "../document-context.js";
import { makeDocumentSnapshot } from "../export.js";
import { normalizeWorkItem } from "../soap.js";

function source() {
  return makeDocumentSnapshot({ projectId: "P", documentLocation: "Design/SWR",
    document: { id: "SWR", home_page_content: '<p>Unassigned introduction</p><h2 id="polarion_wiki macro name=module-workitem params=id=R-2">Child</h2><p>Additional logic<img src="attachment:diagram.png"/></p><a href="https://example.com/source">External source</a>' },
    workItems: [
      normalizeWorkItem({ id: "R-2", outlineNumber: "1.1", type: { id: "requirement" } }),
      normalizeWorkItem({ id: "R-3", outlineNumber: "2", type: { id: "heading" } }),
      normalizeWorkItem({ id: "R-1", outlineNumber: "1", type: { id: "heading" }, description: { content: "<table><tr><td>Inputs</td></tr></table>" } })
    ] });
}

test("chapter context retains source, inferred ancestry, sibling navigation, fragments and explicit image gaps", () => {
  const result = buildDocumentContext(source(), "R-1");
  assert.deepEqual(result.items.map(item => item.id), ["R-1", "R-2"]);
  assert.deepEqual(result.siblings.map(item => item.id), ["R-3"]);
  assert.match(result.items[1]!.description_html, /Additional logic/);
  assert.match(result.document_home_page_html, /Unassigned introduction/);
  assert.equal(result.completeness.unresolved_images[0]?.file_name, "diagram.png");
  assert.equal(result.external_references[0]?.access_status, "not_checked");
  assert.equal(result.source_work_items[0]?.description, undefined);
  const child = buildDocumentContext(source(), "R-2");
  assert.deepEqual(child.ancestors.map(item => item.id), ["R-1"]);
});

test("context refuses ambiguous IDs or a focus outside the selected document", () => {
  const s = source();
  assert.throws(() => buildDocumentContext(s, "FOREIGN-1"), /not in this document/);
  s.work_items.push(s.work_items[0]!);
  assert.throws(() => buildDocumentContext(s), /duplicate/);
});
