export async function handleAdminHttp(request, env, stub, headers, cors) {
  const url = new URL(request.url);

  if (url.pathname === "/api/admin/credentials" && request.method === "POST") {
    const body = await request.json().catch(() => ({}));
    const payload = {
      username: String(body.username || "").trim(),
      oldPassword: String(body.oldPassword || ""),
      password: String(body.password || ""),
    };
    return stub.fetch(
      new Request(url.toString(), {
        method: "POST",
        headers: {
          ...Object.fromEntries(headers.entries()),
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      })
    );
  }

  return stub.fetch(new Request(request, { headers }));
}
