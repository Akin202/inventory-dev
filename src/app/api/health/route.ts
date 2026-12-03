import { NextResponse } from "next/server";
import { getServerEnv } from "@/lib/env";
import { NO_STORE_HEADERS } from "@/lib/http";
import { createAdminSupabaseClient } from "@/lib/supabase/admin";

export async function GET() {
  try {
    getServerEnv();
    const admin = createAdminSupabaseClient();
    const { error } = await admin
      .from("organizations")
      .select("id", { count: "exact", head: true });

    if (error) {
      return NextResponse.json(
        { status: "degraded", db: "unreachable" },
        { status: 503, headers: NO_STORE_HEADERS },
      );
    }

    return NextResponse.json(
      { status: "ok", crypto: "ready", db: "connected" },
      { status: 200, headers: NO_STORE_HEADERS },
    );
  } catch {
    return NextResponse.json(
      { status: "misconfigured" },
      { status: 503, headers: NO_STORE_HEADERS },
    );
  }
}
