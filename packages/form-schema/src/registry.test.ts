import conformance from "./examples/field-conformance.json";
import { describe, it, expect } from "vitest";
import {
  createFormFieldRegistry,
  validateFormDsl,
  compileAnswerSchema,
  validateSubmission,
} from "./validator.js";
import type { FormDsl } from "./types.js";
import type { FormFieldDefinition } from "./registry.js";

export const codeField: FormFieldDefinition = {
  type: "test-code",
  version: 1,
  label: "代码",
  answerType: "string",
  configSchema: {
    type: "object",
    required: ["prefix"],
    properties: { prefix: { type: "string" } },
    additionalProperties: false,
  },
  scaffold: { config: { prefix: "X" } },
  designerProperties: [{ name: "prefix", label: "前缀", type: "string" }],
  targets: ["dom"],
  validateElement: () => [],
  compileAnswerSchema: (e) => ({ type: "string", pattern: `^${e.config?.prefix}` }),
  validateAnswer: (e, v) =>
    typeof v === "string" && v.startsWith(String(e.config?.prefix)) ? [] : ["invalid code"],
};
const form: FormDsl = {
  schemaVersion: "1.0",
  form: { id: "f", formKey: "form", name: "表单" },
  pages: [
    {
      id: "p",
      elements: [
        {
          id: "code",
          type: "test-code",
          fieldVersion: 1,
          label: "代码",
          required: true,
          config: { prefix: "X" },
        },
      ],
    },
  ],
};
describe("field registry", () => {
  it("executes the registered config, compiler and answer rules", () => {
    const registry = createFormFieldRegistry([codeField]);
    expect(validateFormDsl(form, registry).ok).toBe(true);
    expect(compileAnswerSchema(form, registry).properties.code).toEqual({
      type: "string",
      pattern: "^X",
    });
    expect(validateSubmission(form, { code: "X12" }, registry).ok).toBe(true);
    expect(validateSubmission(form, { code: 12 }, registry).ok).toBe(false);
    expect(validateSubmission(form, {}, registry).ok).toBe(false);
    expect(
      validateFormDsl(
        {
          ...form,
          pages: [{ id: "p", elements: [{ ...form.pages[0]!.elements[0]!, config: {} }] }],
        },
        registry,
      ).ok,
    ).toBe(false);
  });
  it("rejects unsupported fields/versions and duplicate registrations", () => {
    expect(validateFormDsl(form).ok).toBe(false);
    expect(() => compileAnswerSchema(form)).toThrow(/test-code/);
    expect(() => createFormFieldRegistry([codeField, codeField])).toThrow();
    const registry = createFormFieldRegistry([codeField]);
    expect(
      validateFormDsl(
        {
          ...form,
          pages: [{ id: "p", elements: [{ ...form.pages[0]!.elements[0]!, fieldVersion: 2 }] }],
        },
        registry,
      ).ok,
    ).toBe(false);
  });
});

it("matches the JVM conformance corpus and exported answer schema", () => {
  const registry = createFormFieldRegistry([codeField]);
  const form = conformance.form as FormDsl;
  expect(validateFormDsl(form, registry).ok).toBe(true);
  expect(compileAnswerSchema(form, registry)).toEqual(conformance.answerSchema);
  for (const sample of conformance.cases)
    expect(validateSubmission(form, sample.answers, registry).ok).toBe(sample.valid);
});
