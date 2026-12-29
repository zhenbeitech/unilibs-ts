import Ajv2020 from "ajv/dist/2020.js";
import type { FormElement } from "./types.js";

/** All hooks are required: a widget alone cannot register a field. No global mutable registry. */
export interface FormFieldDefinition {
  type: string;
  version: number;
  label: string;
  answerType: "string" | "number" | "integer" | "array" | "object" | "boolean";
  configSchema: Record<string, unknown>;
  /** Legacy v1 builtins keep their top-level wire properties. Extensions default to config. */
  configLocation?: "element" | "config";
  scaffold: Partial<FormElement>;
  designerProperties: Array<{
    name: string;
    label: string;
    type: "string" | "number" | "boolean";
    editor?: "select" | "options" | "string-list";
    options?: Array<{ value: string; label: string }>;
    images?: boolean;
    minimum?: number;
    maximum?: number;
    maxLength?: number;
  }>;
  targets: Array<string>;
  validateElement: (element: FormElement) => Array<string>;
  compileAnswerSchema: (element: FormElement) => Record<string, unknown>;
  validateAnswer: (element: FormElement, value: unknown) => Array<string>;
}

export class FormFieldRegistry {
  private readonly fields = new Map<string, FormFieldDefinition>();
  private readonly configs = new Map<string, ReturnType<Ajv2020["compile"]>>();
  private readonly ajv = new Ajv2020({ allErrors: true, strictNumbers: true });
  constructor(definitions: ReadonlyArray<FormFieldDefinition>) {
    const ajv = this.ajv;
    for (const field of definitions) {
      const key = `${field.type}@${field.version}`;
      if (
        !/^[a-z][a-z0-9-]{0,62}$/.test(field.type) ||
        !Number.isInteger(field.version) ||
        field.version < 1 ||
        this.fields.has(key)
      )
        throw new Error(`Invalid/duplicate FSML field: ${key}`);
      if (
        !field.label ||
        !field.targets.length ||
        !field.scaffold ||
        !field.designerProperties ||
        !field.validateElement ||
        !field.compileAnswerSchema ||
        !field.validateAnswer
      )
        throw new Error(`Incomplete FSML field: ${key}`);
      const frozen = Object.freeze({
        ...field,
        configSchema: freezeJson(structuredClone(field.configSchema)),
        scaffold: freezeJson(structuredClone(field.scaffold)),
        designerProperties: freezeJson(structuredClone(field.designerProperties)),
        targets: freezeJson([...field.targets]),
      });
      this.fields.set(key, frozen);
      this.configs.set(key, ajv.compile(field.configSchema));
    }
  }
  definitions(): ReadonlyArray<FormFieldDefinition> {
    return [...this.fields.values()];
  }
  require(element: FormElement): FormFieldDefinition {
    const version = element.fieldVersion === undefined ? 1 : element.fieldVersion;
    if (!Number.isInteger(version) || version < 1) throw new Error("fieldVersion 须为正整数");
    const key = `${element.type}@${version}`;
    const field = this.fields.get(key);
    if (!field) throw new Error(`不支持的 FSML 字段: ${key}`);
    return field;
  }
  compileAnswerProperty(element: FormElement): Record<string, unknown> {
    const field = this.require(element);
    const errors = this.validateElement(element);
    if (errors.length) throw new Error(errors.join("; "));
    const schema = field.compileAnswerSchema(element);
    if (!schema || schema.type !== field.answerType)
      throw new Error(`字段答案 Schema 与 answerType 不一致: ${field.type}`);
    this.ajv.compile(schema);
    return schema;
  }
  validateElement(element: FormElement): Array<string> {
    const field = this.require(element);
    const validate = this.configs.get(`${field.type}@${field.version}`)!;
    return [
      ...(validate(field.configLocation === "element" ? element : (element.config ?? {}))
        ? []
        : (validate.errors ?? []).map((e) => `config${e.instancePath}: ${e.message}`)),
      ...field.validateElement(element),
    ];
  }
  validateAnswer(element: FormElement, value: unknown): Array<string> {
    const validate = this.ajv.compile(this.compileAnswerProperty(element));
    const valid = validate(value);
    const semantic = this.require(element).validateAnswer(element, value);
    return semantic.length
      ? semantic
      : valid
        ? []
        : (validate.errors ?? []).map((e) => `${e.instancePath}: ${e.message}`);
  }
}

function freezeJson<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.values(value).forEach(freezeJson);
    Object.freeze(value);
  }
  return value;
}
