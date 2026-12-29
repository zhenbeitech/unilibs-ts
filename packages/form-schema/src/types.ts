/**
 * FSML v1.0（Form Structure Markup Language）类型定义。
 * 标准：提交数据契约 = 编译产物为标准 JSON Schema 2020-12（见
 * docs/superpowers/specs/2026-09-12-form-engine-design.md §三/§四）。
 */

export type BuiltinFormElementType =
  | "input"
  | "textarea"
  | "number"
  | "single-choice"
  | "multi-choice"
  | "dropdown"
  | "date"
  | "rating"
  | "file-upload"
  | "matrix"
  | "image-choice";

export type FormElementType = BuiltinFormElementType | (string & {});

export interface FormOption {
  value: string;
  label: string;
  /** V2：选项图（image-choice 主用；既有选择类元素可选携带，渲染器对非 image-choice 忽略） */
  imageUrl?: string;
}

export interface FormLogicCondition {
  elementId: string;
  op: "eq" | "ne" | "in" | "notIn";
  value: unknown;
}

export interface FormLogicSetValue {
  /** 被置值的目标元素 id（必须存在于表单） */
  elementId: string;
  value: unknown;
}

export interface FormLogicRule {
  /** 目标元素 id（条件可见） */
  target: string;
  visibleWhen: FormLogicCondition;
  /** V2 值联动：条件由假转真的瞬间把目标元素值置为 value（用户随后可改写） */
  setValue?: FormLogicSetValue;
}

/** 各元素类型专有字段经 element prop 透传（结构校验按 type 分派） */
export interface FormElement {
  id: string;
  type: FormElementType;
  /** Omitted means version 1. Extension properties live in config. */
  fieldVersion?: number;
  config?: Record<string, unknown>;
  label: string;
  description?: string;
  required?: boolean;
  placeholder?: string;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
  options?: Array<FormOption>;
  /** Host-owned semantic marker; the shared schema does not interpret its vocabulary. */
  inputKind?: string;
  /** V2 多语言：label 按缺省语言兜底，labelI18n 按 locale 覆盖（不进提交契约） */
  labelI18n?: Record<string, string>;
  /** file-upload：mime/扩展名白名单（1-10 项，缺省 ["image/*","application/pdf"]） */
  accept?: Array<string>;
  /** file-upload：单文件大小上限 MB（1-50，缺省 10） */
  maxSizeMb?: number;
  /** file-upload：文件数上限（1-5，缺省 1） */
  maxCount?: number;
  /** matrix：行（1-20 项，每项 1-32 字） */
  rows?: Array<string>;
  /** matrix：列（1-10 项，每项 1-32 字） */
  columns?: Array<string>;
}

export interface FormPage {
  id: string;
  title?: string;
  elements: Array<FormElement>;
}

export interface FormMeta {
  id: string;
  formKey: string;
  name: string;
  description?: string;
  submitText?: string;
  successText?: string;
}

export interface FormDsl {
  schemaVersion: "1.0";
  form: FormMeta;
  pages: Array<FormPage>;
  logic?: Array<FormLogicRule>;
}

/** 提交载荷：answers 以元素 id 为键 */
export interface FormSubmission {
  answers: Record<string, unknown>;
}
