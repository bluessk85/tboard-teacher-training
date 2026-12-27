import { ID_RE, isOfficeFormat, OFFICE_DISCOVERY_TTL, OFFICE_REJECTION_REASONS, parseOfficeOperation, type OfficeRejectionReason, type DocxOfficeJob, type OfficeFormat, type OfficeJob, type StructuredOfficeJob } from "@shared/officeBridge";
import { docxCommandSchema } from "@shared/officeDocxCommands";
import { isStructuredFormat, parseStructuredCommand } from "@shared/officeStructuredCommands";
import { parseDocxOfficeResult } from "../lib/officeDocxResults";
import { parseStructuredOfficeResult } from "../lib/officeStructuredResults";

type Job = OfficeJob | DocxOfficeJob | StructuredOfficeJob;
const JOB_MS = 2 * 60_000;
const reply = (value: unknown, status = 200) => Response.json(value, { status, headers: { "Cache-Control": "no-store" } });
const browserActions = new Set(["poll", "claim", "reject", "finish", "stop"]);

export class OfficeBridgeState {
  private secret = "";
  private format: OfficeFormat = "hwp";
  private expires = 0;
  private jobs = new Map<string, Job>();
  private lastSeen = 0;
  private count = 0;

  constructor(private readonly limits?: { ttl: number; lease: number }) {}

  isLive(now: number) {
    return !!this.secret && this.expires > now && now - this.lastSeen <= (this.limits?.lease ?? 60_000);
  }

  async fetch(request: Request): Promise<Response> {
    if (request.method !== "POST") return reply({ error: "Not found" }, 404);
    const path = new URL(request.url).pathname.split("/").pop() ?? "";
    let body: Record<string, unknown>;
    try {
      const raw = await request.text();
      if (raw.length > 100_000) return reply({ error: "Too large" }, 413);
      const value: unknown = JSON.parse(raw);
      if (!value || typeof value !== "object" || Array.isArray(value)) return reply({ error: "Invalid JSON" }, 400);
      body = value as Record<string, unknown>;
    } catch {
      return reply({ error: "Invalid JSON" }, 400);
    }
    return this.dispatch(path, body, Date.now());
  }

  dispatch(path: string, body: Record<string, unknown>, now: number): Response {
    const format = body.format === undefined ? "hwp" : body.format;
    if (!isOfficeFormat(format)) return reply({ error: "Invalid office format" }, 400);
    if (path === "start") {
      if (this.secret || typeof body.secret !== "string" || !ID_RE.test(body.secret)) return reply({ error: "Invalid or existing session" }, 409);
      this.secret = body.secret;
      this.format = format;
      this.expires = now + (this.limits?.ttl ?? (format === "hwp" ? 20 * 60_000 : OFFICE_DISCOVERY_TTL));
      this.lastSeen = now;
      this.count = 0;
      return reply({ expires: this.expires });
    }

    if (!this.isLive(now)) {
      this.jobs.clear();
      this.secret = "";
      return reply({ error: "Session expired or editor disconnected" }, 410);
    }
    if (format !== this.format) return reply({ error: "Session does not match the requested editor" }, 403);
    if (browserActions.has(path)) {
      if (body.secret !== this.secret) return reply({ error: "Unauthorized" }, 403);
      this.lastSeen = now;
    }

    for (const job of this.jobs.values()) {
      if ((job.state === "pending" || job.state === "running") && now - job.createdAt > JOB_MS) {
        job.state = "failed";
        job.result = this.format === "hwp" ? { error: "Approval/operation timed out" } : { ok: false, code: "expired" };
      }
    }
    switch (path) {
      case "stop":
        this.jobs.clear();
        this.secret = "";
        return reply({ ok: true });
      case "poll":
        return reply({ pending: [...this.jobs.values()].find((job) => job.state === "pending") ?? null, expires: this.expires });
      case "submit": {
        if (this.count >= 30) return reply({ error: "Session action limit reached; reconnect intentionally" }, 429);
        if ([...this.jobs.values()].some((job) => job.state === "pending" || job.state === "running")) {
          return reply({ error: "Another request awaits approval or execution" }, 409);
        }
        let job: Job;
        const initial = { id: crypto.randomUUID(), state: "pending", createdAt: now } as const;
        try {
          job = isStructuredFormat(this.format)
            ? { ...initial, operation: parseStructuredCommand(this.format, body.operation) }
            : this.format === "docx"
              ? { ...initial, operation: docxCommandSchema.parse(body.operation) }
              : { ...initial, operation: parseOfficeOperation(body.operation) };
        } catch (error) {
          return reply({ error: this.format === "hwp" ? String(error) : `Invalid ${this.format.toUpperCase()} command` }, 400);
        }
        this.jobs.set(job.id, job);
        this.count++;
        while (this.jobs.size > 5) this.jobs.delete(this.jobs.keys().next().value!);
        return reply({ id: job.id, state: job.state }, 201);
      }
    }

    const job = typeof body.jobId === "string" ? this.jobs.get(body.jobId) : undefined;
    if (!job) return reply({ error: "Job not found or expired" }, 404);
    switch (path) {
      case "result":
        return reply({ id: job.id, state: job.state, result: job.result ?? null, ...(job.rejectionReason?{reason:job.rejectionReason}:{}) });
      case "claim":
        if (job.state !== "pending") return reply({ error: "Not pending" }, 409);
        job.state = "running";
        return reply({ job });
      case "reject":
        if (job.state !== "pending") return reply({ error: "Not pending" }, 409);
        job.state = "rejected";
        if (OFFICE_REJECTION_REASONS.some(r=>r===body.reason)) job.rejectionReason=body.reason as OfficeRejectionReason;
        return reply({ ok: true });
      case "finish": {
        if (job.state !== "running") return reply({ error: "Not running" }, 409);
        let result = body.result ?? null;
        if (JSON.stringify(result).length > 75_000) return reply({ error: "Result too large" }, 413);
        try {
          if (isStructuredFormat(this.format)) {
            result = parseStructuredOfficeResult(parseStructuredCommand(this.format, job.operation), body.ok, result);
          } else if (this.format === "docx") {
            result = parseDocxOfficeResult(docxCommandSchema.parse(job.operation).op, body.ok, result);
          }
        } catch { return reply({ error: `Invalid ${this.format.toUpperCase()} result` }, 400); }
        job.result = result;
        job.state = body.ok === true ? "complete" : "failed";
        return reply({ ok: true });
      }
    }
    return reply({ error: "Not found" }, 404);
  }
}
