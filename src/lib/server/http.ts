import "server-only";
import { NextResponse } from "next/server";
import { GoogleNotConnectedError } from "@/lib/google/token";

export function jsonError(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

export function handleError(e: unknown) {
  if (e instanceof GoogleNotConnectedError) return jsonError(e.message, 401);
  const msg = e instanceof Error ? e.message : typeof e === "object" && e && "message" in e ? String((e as { message: unknown }).message) : String(e);
  console.error(e);
  return jsonError(msg, 500);
}
