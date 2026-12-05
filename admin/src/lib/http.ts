import "server-only";
import { NextResponse } from "next/server";
import type { ApiErrorCode } from "./api";

/** 失败响应统一为 { code, message }，和官网的接口一致 */
export function errorResponse(status: number, code: ApiErrorCode, message: string) {
  return NextResponse.json({ code, message }, { status });
}
