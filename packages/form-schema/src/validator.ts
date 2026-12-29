import builtinFields from "./builtin-fields.json" with { type: "json" };
/**
 * FSML 校验与编译：
 * - validateFormDsl：Layer1/2/3（协议骨架 → id 唯一/引用 → 类型专有约束），issues 中文
 * - compileAnswerSchema：DSL → 标准 JSON Schema 2020-12 提交契约
 * - validateSubmission：answers vs 编译契约（服务端/端上同语义 walker）
 */
import Ajv2020 from "ajv/dist/2020.js";
import { FormFieldRegistry } from "./registry.js";
import type { FormFieldDefinition } from "./registry.js";

import { FORM_SCHEMA_VERSION, formDslSchemaJson } from "./schemas.js";
import type { AnswerSchema } from "./schemas.js";
import type { FormDsl, FormElement, FormLogicCondition, FormLogicRule } from "./types.js";

export interface FormValidationIssue {
  path: string;
  message: string;
}

export interface FormValidationResult {
  ok: boolean;
  issues: Array<FormValidationIssue>;
}

const CHOICE_TYPES = new Set(["single-choice", "multi-choice", "dropdown", "image-choice"]);
const ALL_TYPES = new Set([
  "input",
  "textarea",
  "number",
  "single-choice",
  "multi-choice",
  "dropdown",
  "date",
  "rating",
  "file-upload",
  "matrix",
  "image-choice",
]);
const URL_PATTERN = /^https?:\/\//;
const LOCALE_KEY_PATTERN = /^[a-z]{2,8}(-[A-Za-z0-9]{2,8})?$/;

/** Layer1：协议骨架（ajv） */
export function validateFormDslSchemaOnly(formJson: unknown): FormValidationResult {
  const ajv = new Ajv2020({ allErrors: true });
  const validate = ajv.compile(formDslSchemaJson);
  if (validate(formJson)) return { ok: true, issues: [] };
  return {
    ok: false,
    issues: (validate.errors ?? []).map((error) => ({
      path: error.instancePath || "/",
      message: `${error.instancePath || "根"} ${error.message ?? "不合法"}`,
    })),
  };
}

/** Layer2/3：结构规则与类型专有约束（权威，服务端同语义） */
export function validateFormDsl(
  formJson: unknown,
  registry: FormFieldRegistry = defaultFormFieldRegistry,
): FormValidationResult {
  const layer1 = validateFormDslSchemaOnly(formJson);
  const issues: Array<FormValidationIssue> = [...layer1.issues];
  if (!layer1.ok) return { ok: false, issues };

  const form = formJson as FormDsl;
  const seenElementIds = new Set<string>();
  const elementsById = new Map<string, FormElement>();

  for (const page of form.pages) {
    for (const element of page.elements) {
      if (seenElementIds.has(element.id)) {
        issues.push({
          path: `pages/${page.id}/elements/${element.id}`,
          message: `元素 id 重复: ${element.id}`,
        });
        continue;
      }
      seenElementIds.add(element.id);
      elementsById.set(element.id, element);

      if (element.inputKind !== undefined && element.type !== "input") {
        issues.push({
          path: `elements/${element.id}/inputKind`,
          message: `元素 ${element.id} inputKind 仅 input 类型可用`,
        });
      }

      try {
        for (const message of registry.validateElement(element))
          issues.push({ path: `elements/${element.id}`, message });
      } catch (error) {
        issues.push({ path: `elements/${element.id}/type`, message: String(error) });
      }
    }
  }

  for (const rule of form.logic ?? []) {
    if (!elementsById.has(rule.target)) {
      issues.push({ path: `logic/${rule.target}`, message: `逻辑目标元素不存在: ${rule.target}` });
    }
    const conditionTarget = elementsById.get(rule.visibleWhen.elementId);
    if (!conditionTarget) {
      issues.push({
        path: `logic/${rule.target}/visibleWhen`,
        message: `条件元素不存在: ${rule.visibleWhen.elementId}`,
      });
    } else if (!CHOICE_TYPES.has(conditionTarget.type)) {
      issues.push({
        path: `logic/${rule.target}/visibleWhen`,
        message: `条件元素须为选择类: ${rule.visibleWhen.elementId}`,
      });
    }
    if (rule.setValue !== undefined) {
      if (typeof rule.setValue !== "object" || rule.setValue === null) {
        issues.push({
          path: `logic/${rule.target}/setValue`,
          message: `logic ${rule.target} setValue 须为对象`,
        });
      } else {
        if (!elementsById.has(rule.setValue.elementId)) {
          issues.push({
            path: `logic/${rule.target}/setValue`,
            message: `setValue 目标元素不存在: ${rule.setValue.elementId}`,
          });
        }
        if (!("value" in rule.setValue)) {
          issues.push({
            path: `logic/${rule.target}/setValue`,
            message: `logic ${rule.target} setValue.value 缺失`,
          });
        }
      }
    }
  }

  return { ok: issues.length === 0, issues };
}

function validateBuiltinElement(element: FormElement): Array<string> {
  const issues: Array<FormValidationIssue> = [];
  if (CHOICE_TYPES.has(element.type)) {
    const options = element.options ?? [];
    if (options.length === 0) {
      issues.push({
        path: `elements/${element.id}/options`,
        message: `选择类元素 ${element.id} 缺少 options`,
      });
    }
    if (element.type === "image-choice" && options.length > 20) {
      issues.push({
        path: `elements/${element.id}/options`,
        message: `image-choice 元素 ${element.id} options 上限 20`,
      });
    }
    const values = new Set(options.map((option) => option.value));
    if (values.size !== options.length) {
      issues.push({
        path: `elements/${element.id}/options`,
        message: `选择类元素 ${element.id} options value 重复`,
      });
    }
    for (const option of options) {
      if (
        option.imageUrl !== undefined &&
        (!URL_PATTERN.test(option.imageUrl) || option.imageUrl.length > 256)
      ) {
        issues.push({
          path: `elements/${element.id}/options`,
          message: `选择类元素 ${element.id} option imageUrl 须为 http/https 且不超过 256 字`,
        });
      }
    }
  }
  if (element.type === "file-upload") {
    const accept = element.accept ?? [];
    if (accept.length > 0 && (accept.length > 10 || accept.some((entry) => entry.length === 0))) {
      issues.push({
        path: `elements/${element.id}/accept`,
        message: `file-upload 元素 ${element.id} accept 须为 1-10 项的非空字符串`,
      });
    }
    if (element.maxSizeMb !== undefined && (element.maxSizeMb < 1 || element.maxSizeMb > 50)) {
      issues.push({
        path: `elements/${element.id}/maxSizeMb`,
        message: `file-upload 元素 ${element.id} maxSizeMb 须为 1-50`,
      });
    }
    if (
      element.maxCount !== undefined &&
      (!Number.isInteger(element.maxCount) || element.maxCount < 1 || element.maxCount > 5)
    ) {
      issues.push({
        path: `elements/${element.id}/maxCount`,
        message: `file-upload 元素 ${element.id} maxCount 须为 1-5`,
      });
    }
  }
  if (element.type === "matrix") {
    if (!element.rows) {
      issues.push({
        path: `elements/${element.id}/rows`,
        message: `matrix 元素 ${element.id} 缺少 rows`,
      });
    } else if (
      element.rows.length < 1 ||
      element.rows.length > 20 ||
      element.rows.some((row) => row.length < 1 || row.length > 32)
    ) {
      issues.push({
        path: `elements/${element.id}/rows`,
        message: `matrix 元素 ${element.id} rows 须为 1-20 项、每项 1-32 字`,
      });
    }
    if (!element.columns) {
      issues.push({
        path: `elements/${element.id}/columns`,
        message: `matrix 元素 ${element.id} 缺少 columns`,
      });
    } else if (
      element.columns.length < 1 ||
      element.columns.length > 10 ||
      element.columns.some((column) => column.length < 1 || column.length > 32)
    ) {
      issues.push({
        path: `elements/${element.id}/columns`,
        message: `matrix 元素 ${element.id} columns 须为 1-10 项、每项 1-32 字`,
      });
    }
  }
  if (element.labelI18n !== undefined) {
    const entries = Object.entries(element.labelI18n);
    if (entries.length > 8) {
      issues.push({
        path: `elements/${element.id}/labelI18n`,
        message: `元素 ${element.id} labelI18n 最多 8 条`,
      });
    }
    for (const [locale, text] of entries) {
      if (!LOCALE_KEY_PATTERN.test(locale)) {
        issues.push({
          path: `elements/${element.id}/labelI18n`,
          message: `元素 ${element.id} labelI18n locale 键非法: ${locale}`,
        });
      }
      if (typeof text !== "string" || text.length < 1 || text.length > 50) {
        issues.push({
          path: `elements/${element.id}/labelI18n`,
          message: `元素 ${element.id} labelI18n 值须为 1-50 字的非空字符串: ${locale}`,
        });
      }
    }
  }
  if (element.type === "input" && element.maxLength && element.maxLength > 100) {
    issues.push({
      path: `elements/${element.id}/maxLength`,
      message: `input 元素 ${element.id} maxLength 上限 100`,
    });
  }
  if (element.type === "textarea" && element.maxLength && element.maxLength > 1000) {
    issues.push({
      path: `elements/${element.id}/maxLength`,
      message: `textarea 元素 ${element.id} maxLength 上限 1000`,
    });
  }
  if (
    element.type === "number" &&
    element.minimum !== undefined &&
    element.maximum !== undefined &&
    element.minimum > element.maximum
  ) {
    issues.push({
      path: `elements/${element.id}/minimum`,
      message: `number 元素 ${element.id} minimum > maximum`,
    });
  }
  if (element.type === "rating") {
    const maximum = element.maximum ?? 5;
    if (maximum < 1 || maximum > 10) {
      issues.push({
        path: `elements/${element.id}/maximum`,
        message: `rating 元素 ${element.id} maximum 须为 1-10`,
      });
    }
  }
  return issues.map((issue) => issue.message);
}

/** 元素 id → 编译契约属性（标准 JSON Schema 关键字） */
function elementToAnswerProperty(element: FormElement): Record<string, unknown> {
  switch (element.type) {
    case "input":
    case "textarea": {
      const property: Record<string, unknown> = { type: "string" };
      if (element.maxLength) property.maxLength = element.maxLength;
      return property;
    }
    case "number": {
      const property: Record<string, unknown> = { type: "number" };
      if (element.minimum !== undefined) property.minimum = element.minimum;
      if (element.maximum !== undefined) property.maximum = element.maximum;
      return property;
    }
    case "single-choice":
    case "dropdown":
    case "image-choice":
      return { type: "string", enum: (element.options ?? []).map((option) => option.value) };
    case "multi-choice":
      return {
        type: "array",
        items: { type: "string", enum: (element.options ?? []).map((option) => option.value) },
        uniqueItems: true,
      };
    case "date":
      return { type: "string" };
    case "rating":
      return { type: "integer", minimum: 1, maximum: element.maximum ?? 5 };
    case "file-upload": {
      const items = {
        type: "object",
        properties: {
          name: { type: "string", maxLength: 128 },
          url: { type: "string", maxLength: 256, pattern: "^https?://" },
        },
        required: ["name", "url"],
        additionalProperties: false,
      };
      const property: Record<string, unknown> = {
        type: "array",
        items,
        maxItems: element.maxCount ?? 1,
      };
      if (element.required) property.minItems = 1;
      return property;
    }
    case "matrix": {
      const rowProperties: Record<string, Record<string, unknown>> = {};
      for (const row of element.rows ?? []) {
        rowProperties[row] = { type: "string", enum: element.columns ?? [] };
      }
      const property: Record<string, unknown> = {
        type: "object",
        properties: rowProperties,
        additionalProperties: false,
      };
      if (element.required) property.required = [...(element.rows ?? [])];
      return property;
    }
    default:
      throw new Error(`Unknown FSML field: ${element.type}`);
  }
}

/** 逻辑规则求值：visibleWhen 条件在当前 answers 下是否为真 */
export function evaluateLogicCondition(
  condition: FormLogicCondition,
  answers: Record<string, unknown>,
): boolean {
  const actual = answers[condition.elementId];
  const expected = condition.value;
  switch (condition.op) {
    case "eq":
      return actual === expected;
    case "ne":
      return actual !== expected;
    case "in":
      return Array.isArray(expected) && expected.includes(String(actual));
    case "notIn":
      return Array.isArray(expected) && !expected.includes(String(actual));
    default:
      return true;
  }
}

/** DSL → 标准答案 JSON Schema（required 边界见设计文档 §3.3；V2 起setValue 目标与 visibleWhen 目标同样排除） */
export function compileAnswerSchema(
  formJson: FormDsl,
  registry: FormFieldRegistry = defaultFormFieldRegistry,
): AnswerSchema {
  const conditionalTargets = new Set<string>();
  for (const rule of formJson.logic ?? []) {
    conditionalTargets.add(rule.target);
    if (rule.setValue && typeof rule.setValue === "object") {
      conditionalTargets.add(rule.setValue.elementId);
    }
  }
  const properties: Record<string, Record<string, unknown>> = {};
  const required: Array<string> = [];
  for (const page of formJson.pages) {
    for (const element of page.elements) {
      properties[element.id] = registry.compileAnswerProperty(element);
      if (element.required && !conditionalTargets.has(element.id)) {
        required.push(element.id);
      }
    }
  }
  return { type: "object", properties, required, additionalProperties: false };
}

/** 元素在当前值/逻辑下是否可见 */
export function isElementVisible(
  element: FormElement,
  logic: Array<FormLogicRule> | undefined,
  answers: Record<string, unknown>,
): boolean {
  if (!logic) return true;
  for (const rule of logic) {
    if (rule.target !== element.id) continue;
    if (!evaluateLogicCondition(rule.visibleWhen, answers)) return false;
  }
  return true;
}

/** 提交校验：answers vs 编译契约（服务端权威 + 端上同语义预校验） */
export function validateSubmission(
  formJson: FormDsl,
  answers: Record<string, unknown>,
  registry: FormFieldRegistry = defaultFormFieldRegistry,
): FormValidationResult {
  const issues: Array<FormValidationIssue> = [];
  let schema: AnswerSchema;
  try {
    schema = compileAnswerSchema(formJson, registry);
  } catch (error) {
    return { ok: false, issues: [{ path: "form", message: String(error) }] };
  }

  for (const key of Object.keys(answers)) {
    if (!Object.hasOwn(schema.properties, key)) {
      issues.push({ path: `answers/${key}`, message: `未知答案字段: ${key}` });
    }
  }

  const conditionalTargets = new Set<string>();
  for (const rule of formJson.logic ?? []) {
    conditionalTargets.add(rule.target);
    if (rule.setValue && typeof rule.setValue === "object") {
      conditionalTargets.add(rule.setValue.elementId);
    }
  }
  const visible = (element: FormElement) => isElementVisible(element, formJson.logic, answers);

  for (const page of formJson.pages) {
    for (const element of page.elements) {
      const value = answers[element.id];
      const present = value !== undefined && value !== null && value !== "";
      if (element.required && !conditionalTargets.has(element.id) && !present) {
        issues.push({ path: `answers/${element.id}`, message: `「${element.label}」必填` });
        continue;
      }
      if (element.required && conditionalTargets.has(element.id) && visible(element) && !present) {
        issues.push({ path: `answers/${element.id}`, message: `「${element.label}」必填` });
        continue;
      }
      if (!present) continue;

      for (const message of registry.validateAnswer(element, value)) {
        issues.push({ path: `answers/${element.id}`, message });
      }
    }
  }

  return { ok: issues.length === 0, issues };
}

function validateBuiltinAnswer(element: FormElement, value: unknown): Array<string> {
  const issues: Array<FormValidationIssue> = [];
  const property = elementToAnswerProperty(element);
  switch (element.type) {
    case "input":
    case "textarea":
      if (typeof value !== "string") {
        issues.push({ path: `answers/${element.id}`, message: `「${element.label}」须为文本` });
      } else if (element.maxLength && value.length > element.maxLength) {
        issues.push({
          path: `answers/${element.id}`,
          message: `「${element.label}」超过 ${element.maxLength} 字上限`,
        });
      }
      break;
    case "number": {
      const numeric = typeof value === "number" ? value : NaN;
      if (!Number.isFinite(numeric)) {
        issues.push({ path: `answers/${element.id}`, message: `「${element.label}」须为数字` });
      } else {
        if (element.minimum !== undefined && numeric < element.minimum) {
          issues.push({
            path: `answers/${element.id}`,
            message: `「${element.label}」不能小于 ${element.minimum}`,
          });
        }
        if (element.maximum !== undefined && numeric > element.maximum) {
          issues.push({
            path: `answers/${element.id}`,
            message: `「${element.label}」不能大于 ${element.maximum}`,
          });
        }
      }
      break;
    }
    case "single-choice":
    case "dropdown":
    case "image-choice":
      if (typeof value !== "string" || !((property.enum as Array<string>) ?? []).includes(value)) {
        issues.push({ path: `answers/${element.id}`, message: `「${element.label}」不在可选项内` });
      }
      break;
    case "multi-choice":
      if (!Array.isArray(value) || value.some((entry) => typeof entry !== "string")) {
        issues.push({
          path: `answers/${element.id}`,
          message: `「${element.label}」须为字符串数组`,
        });
        break;
      }
      for (const entry of value) {
        if (!((property.items as { enum?: Array<string> })?.enum ?? []).includes(entry)) {
          issues.push({
            path: `answers/${element.id}`,
            message: `「${element.label}」含不在可选项内的值`,
          });
          break;
        }
      }
      break;
    case "rating": {
      const numeric = typeof value === "number" ? value : NaN;
      const maximum = element.maximum ?? 5;
      if (!Number.isInteger(numeric) || numeric < 1 || numeric > maximum) {
        issues.push({
          path: `answers/${element.id}`,
          message: `「${element.label}」须为 1-${maximum} 的整数`,
        });
      }
      break;
    }
    case "date":
      if (typeof value !== "string" || !isCalendarDate(value)) {
        issues.push({
          path: `answers/${element.id}`,
          message: `「${element.label}」须为日期（YYYY-MM-DD）`,
        });
      }
      break;
    case "file-upload": {
      if (!Array.isArray(value)) {
        issues.push({ path: `answers/${element.id}`, message: `「${element.label}」须为文件列表` });
        break;
      }
      const maxCount = element.maxCount ?? 1;
      if (value.length === 0 && element.required) {
        issues.push({ path: `answers/${element.id}`, message: `「${element.label}」必填` });
        break;
      }
      if (value.length > maxCount) {
        issues.push({
          path: `answers/${element.id}`,
          message: `「${element.label}」最多 ${maxCount} 个文件`,
        });
      }
      for (const item of value) {
        if (typeof item !== "object" || item === null || Array.isArray(item)) {
          issues.push({
            path: `answers/${element.id}`,
            message: `「${element.label}」文件项格式不合法`,
          });
          break;
        }
        const record = item as Record<string, unknown>;
        for (const key of Object.keys(record)) {
          if (key !== "name" && key !== "url") {
            issues.push({
              path: `answers/${element.id}`,
              message: `「${element.label}」文件项字段不可识别: ${key}`,
            });
          }
        }
        const name = record.name;
        if (typeof name !== "string" || name.length > 128) {
          issues.push({
            path: `answers/${element.id}`,
            message: `「${element.label}」文件项 name 须为不超过 128 字的字符串`,
          });
        }
        const url = record.url;
        if (typeof url !== "string" || url.length > 256 || !/^https?:\/\//.test(url)) {
          issues.push({
            path: `answers/${element.id}`,
            message: `「${element.label}」文件项 url 须为 http/https 且不超过 256 字`,
          });
        }
      }
      break;
    }
    case "matrix": {
      if (typeof value !== "object" || value === null || Array.isArray(value)) {
        issues.push({ path: `answers/${element.id}`, message: `「${element.label}」须为对象` });
        break;
      }
      const record = value as Record<string, unknown>;
      const rows = element.rows ?? [];
      const columns = new Set(element.columns ?? []);
      for (const row of Object.keys(record)) {
        if (!rows.includes(row)) {
          issues.push({
            path: `answers/${element.id}`,
            message: `「${element.label}」行不可识别: ${row}`,
          });
        }
        const cell = record[row];
        if (typeof cell !== "string" || !columns.has(cell)) {
          issues.push({
            path: `answers/${element.id}`,
            message: `「${element.label}」行「${row}」不在可选项内`,
          });
        }
      }
      if (element.required) {
        for (const row of rows) {
          const cell = record[row];
          if (cell === undefined || cell === null || cell === "") {
            issues.push({
              path: `answers/${element.id}`,
              message: `「${element.label}」行「${row}」必答`,
            });
          }
        }
      }
      break;
    }
  }
  return issues.map((issue) => issue.message);
}

/** 兜底规范化：schemaVersion 缺省、去空白页/元素数量守卫（与页面 normalize 同哲学） */
export function normalizeFormDsl(formJson: unknown): FormDsl {
  const raw = (formJson ?? {}) as Partial<FormDsl>;
  return {
    schemaVersion: FORM_SCHEMA_VERSION,
    form: raw.form ?? { id: "form", formKey: "form", name: "未命名表单" },
    pages:
      Array.isArray(raw.pages) && raw.pages.length > 0
        ? raw.pages
        : [{ id: "page-1", elements: [] }],
    logic: Array.isArray(raw.logic) ? raw.logic : undefined,
  };
}

export function createFormFieldRegistry(
  extensions: ReadonlyArray<FormFieldDefinition> = [],
): FormFieldRegistry {
  for (const extension of extensions)
    if (ALL_TYPES.has(extension.type) && extension.version === 1)
      throw new Error(`Reserved FSML field: ${extension.type}`);
  const builtins: Array<FormFieldDefinition> = builtinFields.map((descriptor) => ({
    ...descriptor,
    answerType: descriptor.answerType as FormFieldDefinition["answerType"],
    configLocation: "element",
    designerProperties: descriptor.designerProperties as FormFieldDefinition["designerProperties"],
    scaffold: descriptor.scaffold as Partial<FormElement>,
    validateElement: validateBuiltinElement,
    compileAnswerSchema: elementToAnswerProperty,
    validateAnswer: validateBuiltinAnswer,
  }));
  return new FormFieldRegistry([...builtins, ...extensions]);
}
export const defaultFormFieldRegistry = createFormFieldRegistry();

function isCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  return month >= 1 && month <= 12 && day >= 1 && day <= (days[month - 1] ?? 0);
}
