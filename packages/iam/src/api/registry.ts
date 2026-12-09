/**
 * 权限码静态注册表（对位 unilibs-go/iam/api/permission.go）。
 *
 * 「角色 → 权限码」的静态映射。权限码与角色名都由宿主项目定义，kit 只提供
 * 机制；super_admin 免注册，直取已注册码的全集。动态授权走
 * local.RoleAssignmentStore + PermissionResolver。
 */

import { ROLE_SUPER_ADMIN } from './constants.ts';

export class PermissionRegistry {
  private readonly roles = new Map<string, string[]>();

  /** 注册/覆盖一个角色的权限码集合。 */
  registerRole(name: string, codes: string[]): void {
    this.roles.set(name, [...codes]);
  }

  /** 把角色集展开为去重排序的权限码并集（空码剔除）。 */
  codesOf(roleNames: string[] | undefined): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    const add = (code: string): void => {
      if (code !== '' && !seen.has(code)) {
        seen.add(code);
        out.push(code);
      }
    };
    for (const name of roleNames ?? []) {
      if (name === ROLE_SUPER_ADMIN) {
        for (const codes of this.roles.values()) {
          for (const code of codes) add(code);
        }
        continue;
      }
      for (const code of this.roles.get(name) ?? []) add(code);
    }
    out.sort();
    return out;
  }
}
