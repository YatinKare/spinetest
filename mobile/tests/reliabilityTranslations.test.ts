import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { URL } from "node:url";
import ts from "typescript";
import i18n from "../src/i18n";

const keys = [
  "Delete this assessment", "Delete this assessment?", "Deleting assessment…",
  "This deletes the photo and observations from {{date}} on this device. Shared PDFs are unaffected.",
  "Skipped {{count}} unreadable saved record(s).", "Something went wrong", "Reload app",
  "Your saved assessments are still on this device. Reload to try again.",
  "{{count}} clip", "YouTube preview", "Preview unavailable · tap to open", "Opens on YouTube",
  "{{region}}: {{degrees}} degrees absolute rotation",
  "{{readings}}. Scale shows the largest absolute trunk-rotation reading from 0 to 10 degrees. Marker position: {{position}}%.",
];
test("reliability actions and recovery copy have explicit EN and KO translations", () => {
  for (const lng of ["en", "ko"]) {
    for (const key of keys) assert.ok(i18n.getResource(lng, "translation", key)?.trim(), `${lng}: ${key}`);
  }
});
test("each translation dictionary contains zero duplicate keys", () => {
  const source = ts.createSourceFile("i18n.ts", readFileSync(new URL("../src/i18n.ts", import.meta.url), "utf8"), ts.ScriptTarget.Latest, true);
  let dictionaries = 0;
  function visit(node: ts.Node) {
    if (ts.isVariableDeclaration(node) && ["en", "ko"].includes(node.name.getText(source)) && node.initializer && ts.isObjectLiteralExpression(node.initializer)) {
      dictionaries += 1;
      const seen = new Set<string>();
      for (const property of node.initializer.properties) {
        const key = property.name?.getText(source).replace(/^"|"$/g, "");
        assert.ok(key && !seen.has(key), `Duplicate translation: ${key}`);
        seen.add(key!);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  assert.equal(dictionaries, 2);
});
