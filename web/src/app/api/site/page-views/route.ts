import { service } from "@/lib/creation-service";

export function POST(request: Request) {
  return service(request, "/v1/creation/site/page-views");
}
