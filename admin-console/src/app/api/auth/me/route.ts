import { service } from "@/lib/creation-service";

export const GET = (request: Request) => service(request, "/v1/auth/admin-me");
