import { service } from "@/lib/creation-service";

export const POST = (request: Request) => service(request, "/v1/auth/admin-login");
