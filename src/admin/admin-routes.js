export async function handleAdminHttp(request, _env, stub, headers) {
  const req = new Request(request, { headers });
  return stub.fetch(req);
}
