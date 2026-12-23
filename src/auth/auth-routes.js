export async function handleAuthHttp(request, _env, stub, headers, cors) {
  const req = new Request(request, { headers });
  return stub.fetch(req);
}
