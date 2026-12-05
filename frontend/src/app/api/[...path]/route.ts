import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";

const cookieName = "prilavok_session";
const backend = () =>
  (process.env.BACKEND_URL || "http://127.0.0.1:8000").replace(/\/$/, "");
type Context = { params: Promise<{ path: string[] }> };

async function handler(request: NextRequest, context: Context) {
  const { path } = await context.params;
  // This proxy only exposes owner endpoints. Internal checkout credentials stay on the backend.
  const route = path.join("/");
  const authRoute = route === "auth/login" || route === "auth/register";
  if (request.method !== "GET") {
    const origin = request.headers.get("origin");
    if (origin && new URL(origin).host !== request.headers.get("host"))
      return NextResponse.json(
        { detail: { message: "Недопустимый источник запроса." } },
        { status: 403 },
      );
  }
  const jar = await cookies();
  if (route === "auth/logout" && request.method === "POST") {
    jar.delete(cookieName);
    return NextResponse.json({ ok: true });
  }
  const allowed =
    route === "auth/me" ||
    authRoute ||
    route === "shops" ||
    /^shops\/[a-zA-Z0-9-]+(?:\/(?:products|inventory|orders|stats)(?:\/[a-zA-Z0-9-]+)?(?:\/(?:status|pickup))?)?$/.test(
      route,
    );
  if (!allowed)
    return NextResponse.json(
      { detail: { message: "Маршрут не найден." } },
      { status: 404 },
    );
  const token = jar.get(cookieName)?.value;
  if (!authRoute && !token)
    return NextResponse.json(
      {
        detail: {
          code: "INVALID_AUTHORIZATION",
          message: "Войдите в аккаунт.",
        },
      },
      { status: 401 },
    );
  try {
    const headers = new Headers();
    const contentType = request.headers.get("content-type");
    if (contentType) headers.set("content-type", contentType);
    if (!authRoute && token) headers.set("authorization", `Bearer ${token}`);
    const upstream = await fetch(
      `${backend()}/api/v1/${route}${request.nextUrl.search}`,
      {
        method: request.method,
        headers,
        cache: "no-store",
        signal: AbortSignal.timeout(20000),
        body: ["GET", "HEAD"].includes(request.method)
          ? undefined
          : await request.arrayBuffer(),
      },
    );
    if (authRoute && upstream.ok) {
      const data = await upstream.json();
      jar.set(cookieName, data.access_token, {
        httpOnly: true,
        secure: request.nextUrl.protocol === "https:",
        sameSite: "lax",
        path: "/",
      });
      return NextResponse.json({ ok: true }, { status: upstream.status });
    }
    if (upstream.status === 401 && !authRoute) jar.delete(cookieName);
    return new NextResponse(
      upstream.status === 204 ? null : await upstream.arrayBuffer(),
      {
        status: upstream.status,
        headers: {
          "content-type":
            upstream.headers.get("content-type") || "application/json",
          "cache-control": "no-store",
        },
      },
    );
  } catch {
    return NextResponse.json(
      {
        detail: {
          code: "BACKEND_UNAVAILABLE",
          message:
            "Не удалось связаться с сервером. Проверьте подключение и повторите попытку.",
        },
      },
      { status: 502 },
    );
  }
}
export { handler as GET, handler as POST, handler as PATCH, handler as DELETE };
