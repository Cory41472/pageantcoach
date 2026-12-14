import { NextResponse } from "next/server";
import { advanceJobs } from "@/lib/jobs";

export const runtime = "nodejs";
export const maxDuration = 300;

/** Vercel Cron: advances due jobs one step each. Protected by CRON_SECRET. */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const jobs = await advanceJobs(5);
  return NextResponse.json({ advanced: jobs.map((j) => ({ id: j.id, status: j.status, step: j.step })) });
}
