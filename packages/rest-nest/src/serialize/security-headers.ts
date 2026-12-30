import { Injectable, NestInterceptor, ExecutionContext, CallHandler } from '@nestjs/common';
import { Observable } from 'rxjs';

/**
 * 安全响应头拦截器
 *
 * @description
 * 为所有响应添加安全相关的 HTTP 响应头，增强应用安全性
 *
 * @see https://owasp.org/www-project-secure-headers/
 */
@Injectable()
export class SecurityHeadersInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler<unknown>): Observable<unknown> {
    const response = context.switchToHttp().getResponse();

    // X-Content-Type-Options: 防止 MIME 类型嗅探
    response.setHeader('X-Content-Type-Options', 'nosniff');

    // X-Frame-Options: 防止点击劫持攻击
    response.setHeader('X-Frame-Options', 'DENY');

    // X-XSS-Protection: 启用浏览器 XSS 保护
    response.setHeader('X-XSS-Protection', '1; mode=block');

    // Referrer-Policy: 控制 Referrer 信息泄露
    response.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

    // Permissions-Policy: 限制浏览器功能访问
    response.setHeader('Permissions-Policy', 'geolocation=(), microphone=(), camera=(), payment=(), usb=(), magnetometer=(), gyroscope=()');

    // 移除 X-Powered-By 头，防止暴露技术栈信息
    response.removeHeader('X-Powered-By');

    // 注：自定义元信息响应头（X-Server-Version 等）不采用（REST_API_STANDARD §十三，
    // 元数据进 body、响应头留给基础设施）；仅保留上方标准安全头。

    return next.handle();
  }
}
