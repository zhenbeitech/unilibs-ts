type RoleLike = { allPermissionsScope?: string | null };

export function isScopeDrivenRole(role: RoleLike | null | undefined): boolean {
  return !!role?.allPermissionsScope;
}

/** @deprecated Use isScopeDrivenRole. */
export function isSpecialRole(role: RoleLike | null | undefined): boolean {
  return isScopeDrivenRole(role);
}
