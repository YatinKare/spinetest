import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { URL } from "node:url";
import ts from "typescript";
import i18n from "../src/i18n";
import { methodologySections, methodologySources } from "../src/domain/methodology";

test("methodology and source explanations have explicit EN and KO copy", () => {
  const keys = ["Methodology & Sources", "Published sources", "Privacy Policy", "Support", "About SpineTest", "Version", "Could not open link", "Open this address manually: {{address}}",
    ...methodologySections.flatMap(({ title, body }) => [title, body]),
    ...methodologySources.map(({ detail }) => detail)];
  for (const lng of ["en", "ko"]) {
    const resource = i18n.getResourceBundle(lng, "translation");
    for (const key of keys) {
      assert.ok(Object.hasOwn(resource, key), `${lng}: ${key}`);
      assert.ok(resource[key].trim().length > 0);
      if (lng === "ko") assert.notEqual(resource[key], key);
    }
  }
});

test("methodology distinguishes clinical screening references from unvalidated home observations", () => {
  const text = methodologySections.map(({ body }) => body).join(" ");
  assert.match(text, /larger absolute recorded rotation: below 5°, 5° to below 7°, or 7° and above/);
  assert.match(text, /adolescent clinical scoliometer/);
  assert.match(text, /not diagnostic cutoffs/);
  assert.match(text, /has not been clinically validated/);
  assert.match(text, /cannot diagnose or rule out scoliosis/);
  assert.match(text, /Cobb angle/);
  assert.match(text, /regardless of the recorded values/);
  assert.deepEqual(methodologySources.map(({ url }) => url), [
    "https://pubmed.ncbi.nlm.nih.gov/8235833/",
    "https://www.aafp.org/pubs/afp/issues/2020/0101/p19.html",
    "https://doi.org/10.1186/s13013-017-0145-8",
  ]);
});

test("each i18n language object contains zero duplicate keys", () => {
  const source = ts.createSourceFile("i18n.ts", readFileSync(new URL("../src/i18n.ts", import.meta.url), "utf8"), ts.ScriptTarget.Latest, true);
  let languages = 0;
  function visit(node: ts.Node) {
    if (ts.isVariableDeclaration(node) && ["en", "ko"].includes(node.name.getText(source))) {
      assert.ok(node.initializer && ts.isObjectLiteralExpression(node.initializer));
      const keys = new Set<string>();
      for (const property of node.initializer.properties) {
        assert.ok(ts.isPropertyAssignment(property));
        const key = ts.isStringLiteral(property.name) ? property.name.text : property.name.getText(source);
        assert.equal(keys.has(key), false, `${node.name.getText(source)} duplicate: ${key}`);
        keys.add(key);
      }
      languages++;
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  assert.equal(languages, 2);
});
