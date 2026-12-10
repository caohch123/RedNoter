import { service } from "@/lib/creation-service";

const users = (request: Request) => service(request, "/v1/operations/users", true);
export { users as GET, users as POST, users as PATCH, users as DELETE };
