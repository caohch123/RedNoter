import { service } from "@/lib/creation-service";

async function operations(request: Request, context: { params: Promise<{ path: string[] }> }) {
  const path = (await context.params).path.join("/");
  if (!["credits", "credits/adjust", "visitors", "usage", "audit"].includes(path)) return new Response(null, { status: 404 });
  return service(request, "/v1/operations/" + path, true);
}

export { operations as GET, operations as POST };
