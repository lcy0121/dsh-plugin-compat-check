import { t } from "./i18n/runtime.mjs";

// DSH can reject a request with plain text before our JSON handler runs.
// Never echo the host's rejection body. A JSON 503 can also mean a busy
// history queue, so keep the plugin's own error in that case.
export async function responseError(response) {
  const { status } = response;
  if (status === 401)
    return Error(
      t("HTTP 401 · 请从宿主登录入口重新登录，勿分享登录链接或 Cookie。"),
    );
  if (status === 403)
    return Error(
      t("HTTP 403 · 请从本机同源的 DSH 页面重试，并确认当前身份为 owner。"),
    );
  const contentType = response.headers?.get?.("content-type");
  if (!response.headers || /^application\/json(?:\s*;|$)/i.test(contentType)) {
    let payload;
    try {
      payload = await response.json?.();
    } catch (error) {
      if (error?.name === "AbortError") throw error;
    }
    const reason = payload?.error || payload?.reviews?.error;
    if (
      typeof reason === "string" &&
      reason &&
      !(status === 503 && reason.startsWith("请求未通过宿主身份与同源校验"))
    )
      return Error(reason);
  }
  if (status === 503)
    return Error(t("HTTP 503 · 服务暂不可用，请检查宿主鉴权服务后重试。"));
  return Error("HTTP " + status);
}
