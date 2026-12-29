/** FSML v1.0 协议 JSON Schema（Draft 2020-12，Layer1 协议骨架；与页面引擎同哲学） */
export const FORM_DSL_BASE = "https://zhenbei.tech/schemas/fsml";
export const FORM_SCHEMA_VERSION = "1.0";

const elementBase = {
  type: "object",
  required: ["id", "type", "label"],
  properties: {
    id: {
      type: "string",
      pattern:
        "^(?:[a-z][a-z0-9-]{0,62}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$",
    },
    type: { type: "string" },
    inputKind: { type: "string", minLength: 1, maxLength: 64, pattern: "^[a-z][a-z0-9._-]{0,63}$" },
    fieldVersion: { type: "integer", minimum: 1 },
    config: { type: "object" },
    label: { type: "string", minLength: 1, maxLength: 50 },
    description: { type: "string", maxLength: 100 },
    required: { type: "boolean" },
    placeholder: { type: "string", maxLength: 50 },
    maxLength: { type: "integer", minimum: 1, maximum: 1000 },
    minimum: { type: "number" },
    maximum: { type: "number" },
    options: {
      type: "array",
      minItems: 1,
      maxItems: 50,
      items: {
        type: "object",
        required: ["value", "label"],
        properties: {
          value: { type: "string", minLength: 1, maxLength: 64 },
          label: { type: "string", minLength: 1, maxLength: 32 },
          imageUrl: { type: "string", maxLength: 256, pattern: "^https?://" },
        },
        additionalProperties: false,
      },
    },
    labelI18n: {
      type: "object",
      maxProperties: 8,
      propertyNames: { pattern: "^[a-z]{2,8}(-[A-Za-z0-9]{2,8})?$" },
      additionalProperties: { type: "string", minLength: 1, maxLength: 50 },
    },
    accept: { type: "array", minItems: 1, maxItems: 10, items: { type: "string", minLength: 1 } },
    maxSizeMb: { type: "number", minimum: 1, maximum: 50 },
    maxCount: { type: "integer", minimum: 1, maximum: 5 },
    rows: {
      type: "array",
      minItems: 1,
      maxItems: 20,
      items: { type: "string", minLength: 1, maxLength: 32 },
    },
    columns: {
      type: "array",
      minItems: 1,
      maxItems: 10,
      items: { type: "string", minLength: 1, maxLength: 32 },
    },
  },
  additionalProperties: false,
};

export const formDslSchemaJson = {
  $schema: "https://json-schema.org/draft/2020-12/schema",
  $id: `${FORM_DSL_BASE}/form-dsl/1.0`,
  type: "object",
  required: ["schemaVersion", "form", "pages"],
  properties: {
    schemaVersion: { const: FORM_SCHEMA_VERSION },
    form: {
      type: "object",
      required: ["id", "formKey", "name"],
      properties: {
        id: { type: "string", pattern: "^[a-z0-9][a-z0-9-]{0,62}$" },
        formKey: {
          type: "string",
          pattern:
            "^(?:[a-z][a-z0-9-]{0,62}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$",
        },
        name: { type: "string", minLength: 1, maxLength: 64 },
        description: { type: "string", maxLength: 100 },
        submitText: { type: "string", maxLength: 8 },
        successText: { type: "string", maxLength: 50 },
      },
      additionalProperties: false,
    },
    pages: {
      type: "array",
      minItems: 1,
      maxItems: 10,
      items: {
        type: "object",
        required: ["id", "elements"],
        properties: {
          id: {
            type: "string",
            pattern:
              "^(?:[a-z][a-z0-9-]{0,62}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$",
          },
          title: { type: "string", maxLength: 32 },
          elements: {
            type: "array",
            minItems: 1,
            maxItems: 50,
            items: elementBase,
          },
        },
        additionalProperties: false,
      },
    },
    logic: {
      type: "array",
      maxItems: 50,
      items: {
        type: "object",
        required: ["target", "visibleWhen"],
        properties: {
          target: {
            type: "string",
            pattern:
              "^(?:[a-z][a-z0-9-]{0,62}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$",
          },
          visibleWhen: {
            type: "object",
            required: ["elementId", "op"],
            properties: {
              elementId: {
                type: "string",
                pattern:
                  "^(?:[a-z][a-z0-9-]{0,62}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$",
              },
              op: { enum: ["eq", "ne", "in", "notIn"] },
              value: {},
            },
            additionalProperties: false,
          },
          setValue: {
            type: "object",
            required: ["elementId", "value"],
            properties: {
              elementId: {
                type: "string",
                pattern:
                  "^(?:[a-z][a-z0-9-]{0,62}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$",
              },
              value: {},
            },
            additionalProperties: false,
          },
        },
        additionalProperties: false,
      },
    },
  },
  additionalProperties: false,
  $defs: { element: elementBase },
} as unknown as Record<string, unknown>;

/** 编译产物：提交数据契约（标准 JSON Schema 2020-12，任何标准校验器可直接用） */
export interface AnswerSchema {
  type: "object";
  properties: Record<string, Record<string, unknown>>;
  required: Array<string>;
  additionalProperties: false;
}
