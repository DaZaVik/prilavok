// Run against the local Next.js server with BACKEND_URL=http://127.0.0.1:8000.
// The temporary upstream implements only contract fixtures; it never touches PostgreSQL.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";

const base = process.env.FRONTEND_TEST_URL || "http://127.0.0.1:3000";
const token = "contract-test-token";
let lastPath = "",
  lastAuth = "",
  lastContentType = "",
  lastBody = "";
const upstream = createServer(async (req, res) => {
  lastPath = req.url || "";
  lastAuth = req.headers.authorization || "";
  lastContentType = req.headers["content-type"] || "";
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  lastBody = Buffer.concat(chunks).toString();
  res.setHeader("Content-Type", "application/json");
  if (req.url === "/api/v1/auth/login") {
    res.end(JSON.stringify({ access_token: token, token_type: "bearer" }));
    return;
  }
  if (lastAuth !== `Bearer ${token}`) {
    res.statusCode = 401;
    res.end(JSON.stringify({ detail: { code: "INVALID_AUTHORIZATION" } }));
    return;
  }
  if (req.method === "DELETE") {
    res.statusCode = 204;
    res.end();
    return;
  }
  res.end(JSON.stringify({ items: [], total: 0 }));
});

upstream.listen(8000, "127.0.0.1");
try {
  await once(upstream, "listening");
  const unauth = await fetch(`${base}/api/shops`);
  assert.equal(unauth.status, 401);
  const internal = await fetch(`${base}/api/internal/shops/test/orders`);
  assert.equal(internal.status, 404);
  const csrf = await fetch(`${base}/api/auth/login`, {
    method: "POST",
    headers: {
      origin: "https://different.example",
      "content-type": "application/json",
    },
    body: "{}",
  });
  assert.equal(csrf.status, 403);
  const login = await fetch(`${base}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "test@example.com", password: "password" }),
  });
  assert.equal(login.status, 200);
  assert.deepEqual(await login.json(), { ok: true });
  const cookie = login.headers.get("set-cookie")!;
  assert.match(cookie, /HttpOnly/i);
  assert.match(cookie, /SameSite=lax/i);
  const headers = { cookie: cookie.split(";")[0] };
  const products = await fetch(
    `${base}/api/shops/test-shop/products?limit=100&offset=100`,
    { headers },
  );
  assert.equal(products.status, 200);
  assert.equal(lastAuth, `Bearer ${token}`);
  assert.equal(
    lastPath,
    "/api/v1/shops/test-shop/products?limit=100&offset=100",
  );
  assert.equal(products.headers.get("cache-control"), "no-store");
  const body = new FormData();
  body.set(
    "file",
    new File(
      ["sku,name,price,daily_limit\nCR,Croissant,190,20"],
      "catalog.csv",
    ),
  );
  const imported = await fetch(`${base}/api/shops/test-shop/products/import`, {
    method: "POST",
    headers,
    body,
  });
  assert.equal(imported.status, 200);
  assert.match(lastContentType, /multipart\/form-data; boundary=/);
  assert.match(lastBody, /catalog.csv/);
  const removed = await fetch(
    `${base}/api/shops/test-shop/products/test-product`,
    { method: "DELETE", headers },
  );
  assert.equal(removed.status, 204);
  assert.equal(await removed.text(), "");
  const expired = await fetch(`${base}/api/shops`, {
    headers: { cookie: "prilavok_session=expired" },
  });
  assert.equal(expired.status, 401);
  assert.match(
    expired.headers.get("set-cookie")!,
    /Expires=Thu, 01 Jan 1970|Max-Age=0/i,
  );
  const logout = await fetch(`${base}/api/auth/logout`, {
    method: "POST",
    headers,
  });
  assert.equal(logout.status, 200);
  assert.match(
    logout.headers.get("set-cookie")!,
    /Expires=Thu, 01 Jan 1970|Max-Age=0/i,
  );
  for (const route of [
    "/",
    "/login",
    "/register",
    "/catalog",
    "/inventory",
    "/orders",
    "/integrations",
    "/onboarding",
  ]) {
    const page = await fetch(`${base}${route}`);
    assert.equal(page.status, 200, route);
  }
  const logo = await fetch(`${base}/logo.png`);
  assert.equal(logo.status, 200);
  console.log(
    "PASS: owner proxy, HttpOnly cookie, CSRF, private-route isolation, query parameters, multipart import, 204 responses, expired session, logout, 8 pages and logo.",
  );
} finally {
  upstream.close();
}
