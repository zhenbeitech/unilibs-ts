/**
 * 让 Interrceptor 取消处理该标志的请求返回数据
 */

/**
 * 定义一个注解用的共公值
 */
export const IgnoredPropertyName = Symbol('IgnoredPropertyName');

/**
 * 注解，为 Controller 方法加上特定值
 *
 * @returns
 */
export function CustomInterceptorIgnore() {
  return function (_target: object, _propertyKey: string, descriptor: PropertyDescriptor) {
    descriptor.value[IgnoredPropertyName] = true;
  };
}
