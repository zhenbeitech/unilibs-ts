import { BUILTIN_MATERIALS, validateManifestJson } from '@zhenbei/unilibs-dvml-schema';
import type { ComponentManifest } from '@zhenbei/unilibs-dvml-schema';

/**
 * Material Registry（原方案 §29）：type → manifest 的唯一查询点。
 * Console 物料面板、Runtime 组件查找、Tree Validator 父子判定都从这里取。
 * 注册时校验 manifest 合法性（物料契约测试的第一道闸）。
 */
export interface MaterialRegistry {
  register: (manifest: ComponentManifest) => void;
  get: (type: string) => ComponentManifest | undefined;
  list: (category?: ComponentManifest['category']) => Array<ComponentManifest>;
}

export function createMaterialRegistry(initial?: ReadonlyArray<ComponentManifest>): MaterialRegistry {
  const byType = new Map<string, ComponentManifest>();

  const registry: MaterialRegistry = {
    register(manifest) {
      const result = validateManifestJson(manifest);
      if (!result.ok) {
        throw new Error(`invalid manifest for "${manifest.type}": ${JSON.stringify(result.issues)}`);
      }
      byType.set(manifest.type, manifest);
    },
    get(type) {
      return byType.get(type);
    },
    list(category) {
      const all = [...byType.values()];
      return category ? all.filter((manifest) => manifest.category === category) : all;
    },
  };

  initial?.forEach((manifest) => registry.register(manifest));
  return registry;
}

/** V1 本地静态注册（原方案 §64：第一版不做 remote material / 插件市场） */
export function createBuiltinMaterialRegistry(): MaterialRegistry {
  return createMaterialRegistry(BUILTIN_MATERIALS);
}
