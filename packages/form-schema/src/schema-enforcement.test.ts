import { describe, expect, it } from "vitest";
import { createFormFieldRegistry, validateSubmission } from "./validator.js";
import type { FormFieldDefinition } from "./registry.js";
import type { FormDsl } from "./types.js";

const plugin: FormFieldDefinition = {
  type: "test-empty",
  version: 1,
  label: "Code",
  answerType: "string",
  configSchema: {
    type: "object",
    properties: { prefix: { type: "string" } },
    required: ["prefix"],
    additionalProperties: false,
  },
  scaffold: { config: { prefix: "X" } },
  designerProperties: [],
  targets: ["dom"],
  validateElement: () => [],
  compileAnswerSchema: () => ({ type: "string", pattern: "^X", maxLength: 3 }),
  validateAnswer: () => [],
};
const form = (type: string, extra = {}): FormDsl => ({
  schemaVersion: "1.0",
  form: { id: "f", formKey: "form", name: "Form" },
  pages: [{ id: "p", elements: [{ id: "answer", type, label: "Answer", ...extra }] }],
});
describe("framework schema enforcement", () => {
  it("enforces config and answer schemas without plugin callbacks", () => {
    const registry = createFormFieldRegistry([plugin]);
    expect(() =>
      registry.compileAnswerProperty({ id: "a", type: plugin.type, label: "A", config: {} }),
    ).toThrow(/prefix/);
    const f = form(plugin.type, { config: { prefix: "X" } });
    for (const answer of ["bad", "X123", 42])
      expect(validateSubmission(f, { answer }, registry).ok).toBe(false);
    expect(validateSubmission(f, { answer: "X1" }, registry).ok).toBe(true);
  });
  it("preserves builtins while permitting a new explicit version", () => {
    const registry = createFormFieldRegistry([{ ...plugin, type: "input", version: 2 }]);
    expect(registry.require({ id: "a", type: "input", label: "A" }).version).toBe(1);
    expect(registry.require({ id: "a", type: "input", fieldVersion: 2, label: "A" }).version).toBe(
      2,
    );
    expect(() => createFormFieldRegistry([{ ...plugin, type: "input", version: 1 }])).toThrow();
  });
  it("does not coerce numbers or accept duplicate choices", () => {
    for (const answer of ["1", true, []])
      expect(validateSubmission(form("number"), { answer }).ok).toBe(false);
    expect(
      validateSubmission(form("multi-choice", { options: [{ value: "a", label: "A" }] }), {
        answer: ["a", "a"],
      }).ok,
    ).toBe(false);
  });
  it("rejects inherited unknown answer keys", () => {
    expect(validateSubmission(form("input"), { toString: "bad" }).ok).toBe(false);
  });
});
