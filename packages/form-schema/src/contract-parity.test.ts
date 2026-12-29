import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import type { FormDsl } from "./types.js";
import corpus from "./contract-corpus.json";
import descriptors from "./builtin-fields.json";
import { formDslSchemaJson } from "./schemas.js";
import { validateFormDsl, validateSubmission } from "./validator.js";

it("uses the public FSML schema identifier", () => {
  expect(formDslSchemaJson.$id).toBe("https://zhenbei.tech/schemas/fsml/form-dsl/1.0");
});

for (const sample of corpus) {
  it(`shared contract: ${sample.name}`, () => {
    const form = {
      schemaVersion: "1.0",
      form: { id: "f", formKey: "form", name: "Form" },
      pages: [{ id: "p", elements: [sample.element] }],
    } as FormDsl;
    expect(validateFormDsl(form).ok).toBe(true);
    expect(validateSubmission(form, { answer: sample.answer }).ok).toBe(sample.valid);
  });
}

// Explicit cross-repository gate; package-only users do not need the JVM checkout.
describe.skipIf(!process.env.FSML_JVM_ROOT)("JVM / TypeScript standard parity", () => {
  const json = (path: string) =>
    JSON.parse(readFileSync(resolve(process.env.FSML_JVM_ROOT!, path), "utf8"));
  it("uses identical builtin descriptors", () => {
    expect(json("unilibs-dsl-core/src/main/resources/fsml/builtin-fields.json")).toEqual(
      descriptors,
    );
  });
  it("uses an identical document schema", () => {
    expect(json("unilibs-dsl-core/src/main/resources/fsml/form-dsl.schema.json")).toEqual(
      formDslSchemaJson,
    );
  });
  it("runs an identical answer corpus in both languages", () => {
    expect(json("unilibs-dsl-core/src/test/resources/fsml/contract-corpus.json")).toEqual(corpus);
  });
});
