import { describe, expect, it } from 'vitest';

import customerSurveyJson from './examples/customer-survey.json';

import { compileAnswerSchema, evaluateLogicCondition, isElementVisible, normalizeFormDsl, validateFormDsl, validateSubmission } from './validator.js';
import type { FormDsl } from './types.js';

const customerSurvey = customerSurveyJson as unknown as FormDsl;

describe('form-schema（FSML v1.0）', () => {
  it('官方示例问卷通过全层校验', () => {
    const result = validateFormDsl(customerSurvey);
    expect(result.issues).toEqual([]);
    expect(result.ok).toBe(true);
  });

  it('编译产物是标准 JSON Schema 契约：类型/枚举/required 边界', () => {
    const schema = compileAnswerSchema(customerSurvey);
    expect(schema.type).toBe('object');
    expect(schema.additionalProperties).toBe(false);
    // name: input 必填（无条件逻辑）→ 顶层 required
    expect(schema.required).toContain('name');
    expect(schema.required).toContain('score');
    expect(schema.required).toContain('channel');
    // detail 有 visibleWhen → 不进顶层 required（可见时由端上强制）
    expect(schema.required).not.toContain('detail');
    // choices 编译为枚举
    expect((schema.properties.channel as { enum: Array<string> }).enum).toEqual(['app', 'friend', 'other']);
    expect((schema.properties.features as { type: string }).type).toBe('array');
    // rating 编译为 1-5 整数
    expect(schema.properties.score).toMatchObject({ type: 'integer', minimum: 1, maximum: 5 });
  });

  it('Layer2/3：重复 id、缺失 options、未知逻辑目标被拒绝', () => {
    const bad = {
      schemaVersion: '1.0',
      form: { id: 'f', formKey: 'f', name: 'F' },
      pages: [
        {
          id: 'p1',
          elements: [
            { id: 'a', type: 'input', label: 'A' },
            { id: 'a', type: 'input', label: 'A2' },
            { id: 'b', type: 'single-choice', label: 'B' },
          ],
        },
      ],
      logic: [{ target: 'ghost', visibleWhen: { elementId: 'a', op: 'eq', value: 'x' } }],
    };
    const result = validateFormDsl(bad);
    expect(result.ok).toBe(false);
    const messages = result.issues.map((issue) => issue.message).join('|');
    expect(messages).toContain('元素 id 重复: a');
    expect(messages).toContain('缺少 options');
    expect(messages).toContain('逻辑目标元素不存在: ghost');
  });

  it('Layer1：schemaVersion 错误被拒绝', () => {
    const result = validateFormDsl({ ...customerSurvey, schemaVersion: '0.9' });
    expect(result.ok).toBe(false);
  });

  it('validateSubmission：必填/未知字段/枚举/越界', () => {
    const bad = validateSubmission(customerSurvey, {
      score: 9,
      channel: 'teleport',
      features: ['price', 'ghost'],
      unknown: 1,
    });
    expect(bad.ok).toBe(false);
    const messages = bad.issues.map((issue) => issue.message).join('|');
    expect(messages).toContain('「您的称呼」必填');
    expect(messages).toContain('「总体满意度」须为 1-5 的整数');
    expect(messages).toContain('「您从哪里了解到我们」不在可选项内');
    expect(messages).toContain('含不在可选项内的值');
    expect(messages).toContain('未知答案字段: unknown');

    // 合法提交（含条件元素在可见时提交）
    const good = validateSubmission(customerSurvey, {
      name: '小明',
      score: 5,
      channel: 'other',
      detail: '电梯广告',
      features: ['price', 'quality'],
    });
    expect(good.ok).toBe(true);
  });

  it('validateSubmission：inputKind 由宿主解释，通用库不执行手机号校验', () => {
    const signupForm = {
      schemaVersion: '1.0',
      form: { id: 'f', formKey: 'signup', name: '报名' },
      pages: [
        {
          id: 'p1',
          elements: [
            { id: 'phone', type: 'input', label: '手机号', required: true, inputKind: 'phone' },
            { id: 'nick', type: 'input', label: '昵称' },
          ],
        },
      ],
    } as unknown as FormDsl;

    const bad = validateSubmission(signupForm, { phone: 'not-a-phone' });
    expect(bad.ok).toBe(true);

    // 语义标记不改变通用文本值校验；无 inputKind 也同样只按文本处理
    expect(validateSubmission(signupForm, { phone: '138-0000-0001' }).ok).toBe(true);
    expect(validateSubmission(signupForm, { phone: '13800000001', nick: 'not-a-phone' }).ok).toBe(true);
  });

  it('validateFormDsl：inputKind 只能用于 input 元素', () => {
    const form = {
      schemaVersion: '1.0',
      form: { id: 'f', formKey: 'signup', name: '报名' },
      pages: [{ id: 'p', elements: [{ id: 'message', type: 'textarea', label: '留言', inputKind: 'crm.contact.phone' }] }],
    } as unknown as FormDsl;

    const result = validateFormDsl(form);
    expect(result.ok).toBe(false);
    expect(result.issues.map((issue) => issue.message).join('|')).toContain('inputKind 仅 input 类型可用');
  });

  it('validateSubmission：条件必填仅在可见时强制', () => {
    // channel=friend 时 detail 不可见 → 缺席合法
    const hidden = validateSubmission(customerSurvey, { name: '小明', score: 4, channel: 'friend' });
    expect(hidden.ok).toBe(true);
    // channel=other 时 detail 可见但缺值 → 必填报错
    const shown = validateSubmission(customerSurvey, { name: '小明', score: 4, channel: 'other' });
    expect(shown.ok).toBe(false);
    expect(shown.issues.map((issue) => issue.message).join('|')).toContain('「具体说明」必填');
  });

  it('isElementVisible：eq/ne/in/notIn 四算子', () => {
    const logic = customerSurvey.logic;
    const detail = customerSurvey.pages[1].elements[4];
    expect(isElementVisible(detail, logic, { channel: 'other' })).toBe(true);
    expect(isElementVisible(detail, logic, { channel: 'app' })).toBe(false);
    expect(isElementVisible(detail, [{ target: 'detail', visibleWhen: { elementId: 'channel', op: 'ne', value: 'other' } }], { channel: 'app' })).toBe(true);
    expect(isElementVisible(detail, [{ target: 'detail', visibleWhen: { elementId: 'channel', op: 'in', value: ['other', 'friend'] } }], { channel: 'friend' })).toBe(true);
    expect(isElementVisible(detail, [{ target: 'detail', visibleWhen: { elementId: 'channel', op: 'notIn', value: ['other'] } }], { channel: 'friend' })).toBe(true);
  });

  it('normalizeFormDsl：空对象兜底为单页空表单', () => {
    const normalized = normalizeFormDsl(null);
    expect(normalized.schemaVersion).toBe('1.0');
    expect(normalized.pages).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// FSML V2 协议（spec 2026-09-17 §一）：file-upload / matrix / image-choice /
// setValue / labelI18n——schemaVersion 仍 '1.0'，全字段可选/向后兼容。
// 与 Java DslFormJsonValidatorTest / FormAnswerSchemaCompilerTest 镜像。
// ---------------------------------------------------------------------------

const v2Form = {
  schemaVersion: '1.0',
  form: { id: 'v2-form', formKey: 'v2-form', name: 'V2 表单' },
  pages: [
    {
      id: 'p1',
      elements: [
        { id: 'receipt', type: 'file-upload', label: '回执', required: true, maxCount: 3, maxSizeMb: 20, accept: ['image/*', 'application/pdf'] },
        { id: 'grid', type: 'matrix', label: '满意度矩阵', required: true, rows: ['价格', '服务'], columns: ['满意', '一般'] },
        {
          id: 'cover',
          type: 'image-choice',
          label: '封面',
          required: true,
          options: [
            { value: 'light', label: '明亮' },
            { value: 'dark', label: '暗色', imageUrl: 'https://cdn.example.com/dark.png' },
          ],
        },
        { id: 'nickname', type: 'input', label: '称呼', required: true, labelI18n: { en: 'Nickname', zh: '称呼', 'zh-Hans': '称呼' } },
        { id: 'promo', type: 'input', label: '优惠码', required: true },
      ],
    },
  ],
  logic: [
    {
      target: 'promo',
      visibleWhen: { elementId: 'cover', op: 'eq', value: 'dark' },
      setValue: { elementId: 'nickname', value: '神秘访客' },
    },
  ],
} as unknown as FormDsl;

const cloneV2 = (mutate: (form: FormDsl) => void): FormDsl => {
  const copy = JSON.parse(JSON.stringify(v2Form)) as FormDsl;
  mutate(copy);
  return copy;
};

describe('form-schema（FSML V2 协议）', () => {
  it('V2 全要素表单通过全层校验；既有 8 元素零削弱', () => {
    expect(validateFormDsl(v2Form).ok).toBe(true);
    // 既有 8 元素（input/textarea/number/single/multi/dropdown/date/rating）不受影响
    expect(validateFormDsl(customerSurvey).ok).toBe(true);
  });

  it('file-upload 编译契约：array of object（name/url 必填、additionalProperties false、maxItems）', () => {
    const schema = compileAnswerSchema(v2Form);
    expect(schema.required).toContain('receipt');
    expect(schema.properties.receipt).toMatchObject({
      type: 'array',
      minItems: 1,
      maxItems: 3,
    });
    const items = (schema.properties.receipt as { items: Record<string, Record<string, unknown>> }).items;
    expect(items.type).toBe('object');
    expect(items.required).toEqual(['name', 'url']);
    expect(items.additionalProperties).toBe(false);
    expect(items.properties).toMatchObject({
      name: { type: 'string', maxLength: 128 },
      url: { type: 'string', maxLength: 256, pattern: '^https?://' },
    });
  });

  it('file-upload 边界：accept 1-10 项 / maxSizeMb 1-50 / maxCount 1-5', () => {
    const cases: Array<[string, (form: FormDsl) => void]> = [
      ['accept 越上界', (form) => { ((form.pages[0].elements[0] as { accept: string[] }).accept) = Array.from({ length: 11 }, () => 'image/*'); }],
      ['accept 空串项', (form) => { ((form.pages[0].elements[0] as { accept: string[] }).accept) = ['']; }],
      ['maxSizeMb 越上界', (form) => { ((form.pages[0].elements[0] as { maxSizeMb: number }).maxSizeMb) = 51; }],
      ['maxCount 越上界', (form) => { ((form.pages[0].elements[0] as { maxCount: number }).maxCount) = 6; }],
      ['maxCount 越下界', (form) => { ((form.pages[0].elements[0] as { maxCount: number }).maxCount) = 0; }],
    ];
    for (const [name, mutate] of cases) {
      const result = validateFormDsl(cloneV2(mutate));
      expect(result.ok, name).toBe(false);
    }
  });

  it('file-upload 提交值校验：形状/名称 128/url 256 http(s)/数量上限/未知键', () => {
    const good = validateSubmission(v2Form, {
      receipt: [{ name: 'a.png', url: 'https://cdn.example.com/a.png' }],
      grid: { 价格: '满意', 服务: '一般' },
      cover: 'light',
      nickname: '小明',
      promo: 'SPRING',
    });
    expect(good.issues).toEqual([]);
    expect(good.ok).toBe(true);

    // http（非 https）同为合法 scheme
    expect(validateSubmission(v2Form, {
      receipt: [{ name: 'a.png', url: 'http://cdn.example.com/a.png' }],
      grid: { 价格: '满意', 服务: '一般' },
      cover: 'light',
      nickname: '小明',
    }).ok).toBe(true);

    const build = (receipt: unknown) => validateSubmission(v2Form, {
      receipt,
      grid: { 价格: '满意', 服务: '一般' },
      cover: 'light',
      nickname: '小明',
    } as Record<string, unknown>);

    const empty = build([]);
    expect(empty.ok).toBe(false);
    expect(empty.issues.map((issue) => issue.message).join('|')).toContain('「回执」必填');

    const tooMany = build(Array.from({ length: 4 }, (_, index) => ({ name: `f${index}.png`, url: 'https://cdn.example.com/f.png' })));
    expect(tooMany.issues.map((issue) => issue.message).join('|')).toContain('「回执」最多 3 个文件');

    const badScheme = build([{ name: 'a.png', url: 'ftp://cdn.example.com/a.png' }]);
    expect(badScheme.issues.map((issue) => issue.message).join('|')).toContain('「回执」文件项 url 须为 http/https 且不超过 256 字');

    const longUrl = build([{ name: 'a.png', url: `https://cdn.example.com/${'a'.repeat(300)}` }]);
    expect(longUrl.issues.map((issue) => issue.message).join('|')).toContain('「回执」文件项 url 须为 http/https 且不超过 256 字');

    const longName = build([{ name: '名'.repeat(129), url: 'https://cdn.example.com/a.png' }]);
    expect(longName.issues.map((issue) => issue.message).join('|')).toContain('「回执」文件项 name 须为不超过 128 字的字符串');

    const extraKey = build([{ name: 'a.png', url: 'https://cdn.example.com/a.png', evil: 1 }]);
    expect(extraKey.issues.map((issue) => issue.message).join('|')).toContain('「回执」文件项字段不可识别: evil');

    const notArray = build('nope');
    expect(notArray.issues.map((issue) => issue.message).join('|')).toContain('「回执」须为文件列表');
  });

  it('matrix 编译契约：row properties + required 全部行 + additionalProperties false', () => {
    const schema = compileAnswerSchema(v2Form);
    expect(schema.required).toContain('grid');
    const grid = schema.properties.grid as Record<string, unknown>;
    expect(grid).toMatchObject({ type: 'object', additionalProperties: false, required: ['价格', '服务'] });
    expect(grid.properties).toMatchObject({
      价格: { type: 'string', enum: ['满意', '一般'] },
      服务: { type: 'string', enum: ['满意', '一般'] },
    });
  });

  it('matrix 边界：rows 1-20（每项 1-32 字）/ columns 1-10（每项 1-32 字）', () => {
    const element = () => cloneV2((form) => form.pages[0]).pages[0].elements[1] as unknown as Record<string, unknown>;
    const rebuild = (props: Record<string, unknown>) => {
      const form = cloneV2(() => undefined);
      Object.assign(form.pages[0].elements[1], props);
      return validateFormDsl(form);
    };
    expect(element().type).toBe('matrix');
    expect(rebuild({ rows: [], columns: ['满意'] }).ok).toBe(false);
    expect(rebuild({ rows: Array.from({ length: 21 }, (_, index) => `r${index}`), columns: ['满意'] }).ok).toBe(false);
    expect(rebuild({ rows: ['字'.repeat(33)], columns: ['满意'] }).ok).toBe(false);
    expect(rebuild({ rows: ['价格'], columns: [] }).ok).toBe(false);
    expect(rebuild({ rows: ['价格'], columns: Array.from({ length: 11 }, (_, index) => `c${index}`) }).ok).toBe(false);
    expect(rebuild({ rows: ['价格'], columns: ['字'.repeat(33)] }).ok).toBe(false);
    expect(rebuild({ rows: undefined, columns: ['满意'] }).ok).toBe(false);
    expect(rebuild({ rows: ['价格'], columns: undefined }).ok).toBe(false);
  });

  it('matrix 提交值校验：row 键完整性 + 列值枚举', () => {
    const build = (grid: unknown) => validateSubmission(v2Form, {
      receipt: [{ name: 'a.png', url: 'https://cdn.example.com/a.png' }],
      grid,
      cover: 'light',
      nickname: '小明',
    } as Record<string, unknown>);

    const missingRow = build({ 价格: '满意' });
    expect(missingRow.ok).toBe(false);
    expect(missingRow.issues.map((issue) => issue.message).join('|')).toContain('「满意度矩阵」行「服务」必答');

    const unknownRow = build({ 价格: '满意', 服务: '一般', 超纲: '满意' });
    expect(unknownRow.issues.map((issue) => issue.message).join('|')).toContain('「满意度矩阵」行不可识别: 超纲');

    const badColumn = build({ 价格: '超棒', 服务: '一般' });
    expect(badColumn.issues.map((issue) => issue.message).join('|')).toContain('「满意度矩阵」行「价格」不在可选项内');

    const notObject = build('nope');
    expect(notObject.issues.map((issue) => issue.message).join('|')).toContain('「满意度矩阵」须为对象');
  });

  it('image-choice：选项 1-20、imageUrl 可选 http/https ≤256、既有元素 option imageUrl 放行', () => {
    // 21 个选项拒绝
    expect(validateFormDsl(cloneV2((form) => {
      form.pages[0].elements[2].options = Array.from({ length: 21 }, (_, index) => ({ value: `v${index}`, label: `选项${index}` }));
    })).ok).toBe(false);

    expect(validateFormDsl(cloneV2((form) => {
      form.pages[0].elements[2].options![0].imageUrl = 'ftp://cdn.example.com/x.png';
    })).ok).toBe(false);

    expect(validateFormDsl(cloneV2((form) => {
      form.pages[0].elements[2].options![0].imageUrl = `https://cdn.example.com/${'a'.repeat(300)}`;
    })).ok).toBe(false);

    // 既有 8 元素之一的 single-choice 选项带 imageUrl：合法且无害
    const legacyWithImage = cloneV2((form) => {
      form.pages[0].elements[2] = {
        id: 'cover',
        type: 'single-choice',
        label: '封面',
        required: true,
        options: [
          { value: 'light', label: '明亮', imageUrl: 'https://cdn.example.com/light.png' },
          { value: 'dark', label: '暗色' },
        ],
      } as never;
    });
    expect(validateFormDsl(legacyWithImage).ok).toBe(true);

    // 编译契约：提交值同 single-choice（value 枚举）
    const schema = compileAnswerSchema(v2Form);
    expect(schema.required).toContain('cover');
    expect(schema.properties.cover).toMatchObject({ type: 'string', enum: ['light', 'dark'] });
  });

  it('image-choice 提交值同 single-choice', () => {
    const bad = validateSubmission(v2Form, {
      receipt: [{ name: 'a.png', url: 'https://cdn.example.com/a.png' }],
      grid: { 价格: '满意', 服务: '一般' },
      cover: 'nope',
      nickname: '小明',
    });
    expect(bad.ok).toBe(false);
    expect(bad.issues.map((issue) => issue.message).join('|')).toContain('「封面」不在可选项内');
  });

  it('setValue：elementId 必须存在；缺失 value 被拒绝', () => {
    const ghost = validateFormDsl(cloneV2((form) => {
      form.logic![0].setValue!.elementId = 'ghost';
    }));
    expect(ghost.ok).toBe(false);
    expect(ghost.issues.map((issue) => issue.message).join('|')).toContain('setValue 目标元素不存在: ghost');

    expect(validateFormDsl(cloneV2((form) => {
      form.logic![0].setValue = { elementId: 'nickname' } as never;
    })).ok).toBe(false);
  });

  it('setValue 编译契约：目标与 visibleWhen 目标同样排除出 required', () => {
    const schema = compileAnswerSchema(v2Form);
    // promo 是 visibleWhen 目标、nickname 是 setValue 目标——均 required:true 但被排除
    expect(schema.required).toEqual(['receipt', 'grid', 'cover']);
    // setValue 值不进契约形状（运行时行为，非 schema）
    expect(schema.properties.nickname).toMatchObject({ type: 'string' });
  });

  it('labelI18n：键 pattern / 值 1-50 非空 / ≤8 条；不进提交契约', () => {
    expect(validateFormDsl(v2Form).ok).toBe(true);

    expect(validateFormDsl(cloneV2((form) => {
      ((form.pages[0].elements[3] as { labelI18n: Record<string, string> }).labelI18n) = Object.fromEntries(Array.from({ length: 9 }, (_, index) => [`l${index}`, '值']));
    })).ok).toBe(false);

    const badKey = validateFormDsl(cloneV2((form) => {
      ((form.pages[0].elements[3] as { labelI18n: Record<string, string> }).labelI18n) = { 'EN-us': 'Name' };
    }));
    expect(badKey.ok).toBe(false);

    expect(validateFormDsl(cloneV2((form) => {
      ((form.pages[0].elements[3] as { labelI18n: Record<string, string> }).labelI18n) = { e: 'Name' };
    })).ok).toBe(false);

    expect(validateFormDsl(cloneV2((form) => {
      ((form.pages[0].elements[3] as { labelI18n: Record<string, string> }).labelI18n) = { en: '' };
    })).ok).toBe(false);

    expect(validateFormDsl(cloneV2((form) => {
      ((form.pages[0].elements[3] as { labelI18n: Record<string, string> }).labelI18n) = { en: '字'.repeat(51) };
    })).ok).toBe(false);

    // 提交契约不受影响：nickname 仍是纯 string，labelI18n 不进契约
    const schema = compileAnswerSchema(v2Form);
    expect(schema.properties.nickname).toEqual({ type: 'string' });
  });

  it('evaluateLogicCondition：四算子真值表（renderer setValue 复用）', () => {
    expect(evaluateLogicCondition({ elementId: 'c', op: 'eq', value: 'x' }, { c: 'x' })).toBe(true);
    expect(evaluateLogicCondition({ elementId: 'c', op: 'eq', value: 'x' }, { c: 'y' })).toBe(false);
    expect(evaluateLogicCondition({ elementId: 'c', op: 'ne', value: 'x' }, { c: 'y' })).toBe(true);
    expect(evaluateLogicCondition({ elementId: 'c', op: 'in', value: ['x', 'y'] }, { c: 'y' })).toBe(true);
    expect(evaluateLogicCondition({ elementId: 'c', op: 'notIn', value: ['x'] }, { c: 'y' })).toBe(true);
    expect(evaluateLogicCondition({ elementId: 'c', op: 'notIn', value: ['x'] }, { c: 'x' })).toBe(false);
  });
});
