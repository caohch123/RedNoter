import { service } from "@/lib/creation-service";

async function models(request: Request, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  if (path.length < 2 || path.length > 4 || path[0] !== "admin"
      || (path[1] !== "models" && path[1] !== "mobile-publish")
      || path.some((segment) => !/^[a-zA-Z][a-zA-Z0-9-]*$/.test(segment))) return new Response(null, { status: 404 });
  return service(request, "/v1/creation/" + path.join("/"), true);
}

export { models as GET, models as POST, models as PUT };
