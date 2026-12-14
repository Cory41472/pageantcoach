"use client";
import { useCallback, useEffect, useRef, useState } from "react";

type Block = { type: string; [k: string]: unknown };
type Msg = { id: string; role: "user" | "assistant"; blocks: Block[] };
type Upload = { assetId: string; kind: string; dressId?: string; label?: string };

const KIND_LABEL: Record<string, string> = { photo: "photos", dress: "dress photos", hair: "hair inspiration", makeup: "makeup inspiration", venue_image: "venue photos", venue_video: "venue video" };
const CATEGORIES = [
  ["evening_gown", "Evening gown"], ["fun_fashion", "Fun fashion"], ["interview", "Interview"], ["talent_costume", "Talent costume"], ["swimwear", "Swimwear"], ["fitness_wear", "Fitness wear"],
];

export default function Chat({ email }: { email: string }) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState("");
  const bottom = useRef<HTMLDivElement>(null);
  const started = useRef(false);

  const load = useCallback(async () => {
    const r = await fetch("/api/chat");
    if (!r.ok) return [];
    const j = await r.json();
    setMsgs(j.messages);
    return j.messages as Msg[];
  }, []);

  const send = useCallback(async (payload: { text?: string; uploads?: Upload[]; event?: string }, optimistic?: Block[]) => {
    setBusy(true);
    if (optimistic) setMsgs((m) => [...m, { id: `tmp-${Date.now()}`, role: "user", blocks: optimistic }]);
    try {
      await fetch("/api/chat", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    } finally {
      await load();
      setBusy(false);
    }
  }, [load]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    load().then((m) => { if (m.length === 0) send({ text: "__start__" }); });
  }, [load, send]);

  useEffect(() => { bottom.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [msgs, busy]);

  const submit = (e?: React.FormEvent) => {
    e?.preventDefault();
    const t = text.trim();
    if (!t || busy) return;
    setText("");
    send({ text: t }, [{ type: "text", text: t }]);
  };

  return (
    <div className="flex h-dvh flex-col bg-[var(--bg)]">
      <header className="flex items-center justify-between border-b border-[var(--line)] bg-[var(--bg)]/90 px-5 py-3 backdrop-blur">
        <div className="flex items-center gap-3">
          <Crest />
          <div>
            <div className="font-display text-xl leading-none text-[var(--ink)]">PageantCoach</div>
            <div className="text-xs text-[var(--muted)]">Private preview studio</div>
          </div>
        </div>
        <div className="flex items-center gap-3 text-xs text-[var(--muted)]">
          <span className="hidden sm:inline">{email}</span>
          <a href="/api/auth/signout" className="rounded-lg border border-[var(--line)] px-2.5 py-1.5 hover:bg-white">Sign out</a>
        </div>
      </header>

      <main className="flex-1 overflow-y-auto">
        <div className="mx-auto max-w-2xl space-y-5 px-4 py-6" data-testid="chat-log">
          {msgs.map((m, i) => (
            <MessageView key={m.id} msg={m} isLast={i === msgs.length - 1} send={send} reload={load} />
          ))}
          {busy && (
            <div className="flex items-center gap-2 pl-11 text-sm text-[var(--muted)]" data-testid="typing">
              <span className="dot" /><span className="dot" style={{ animationDelay: ".15s" }} /><span className="dot" style={{ animationDelay: ".3s" }} />
            </div>
          )}
          <div ref={bottom} />
        </div>
      </main>

      <form onSubmit={submit} className="border-t border-[var(--line)] bg-white/70 px-4 py-3">
        <div className="mx-auto flex max-w-2xl items-end gap-2">
          <textarea
            data-testid="composer"
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); submit(); } }}
            rows={1}
            placeholder="Message PageantCoach…"
            className="max-h-40 min-h-11 flex-1 resize-none rounded-2xl border border-[var(--line)] bg-white px-4 py-2.5 text-[15px] outline-none focus:border-[var(--accent)]"
          />
          <button data-testid="send" disabled={busy || !text.trim()} className="h-11 rounded-2xl bg-[var(--ink)] px-5 text-sm font-medium text-white disabled:opacity-40">Send</button>
        </div>
      </form>
    </div>
  );
}

function Crest() {
  return (
    <svg width="32" height="32" viewBox="0 0 32 32" aria-hidden className="shrink-0">
      <circle cx="16" cy="16" r="15" fill="var(--ink)" />
      <path d="M9 20l2-8 5 4 5-4 2 8z" fill="var(--accent)" />
      <circle cx="11" cy="11" r="1.4" fill="var(--accent)" /><circle cx="16" cy="9" r="1.4" fill="var(--accent)" /><circle cx="21" cy="11" r="1.4" fill="var(--accent)" />
    </svg>
  );
}

function MessageView({ msg, isLast, send, reload }: { msg: Msg; isLast: boolean; send: (p: { text?: string; uploads?: Upload[]; event?: string }, o?: Block[]) => void; reload: () => void }) {
  if (msg.role === "user") {
    return (
      <div className="flex flex-col items-end gap-2" data-role="user">
        {msg.blocks.map((b, i) => {
          if (b.type === "text") return <div key={i} className="max-w-[85%] rounded-2xl rounded-br-md bg-[var(--ink)] px-4 py-2.5 text-[15px] text-white whitespace-pre-wrap">{String(b.text)}</div>;
          if (b.type === "uploads") return <Thumbs key={i} items={b.items as Upload[]} />;
          if (b.type === "event") return <div key={i} className="rounded-full border border-[var(--line)] bg-white px-3 py-1 text-xs text-[var(--muted)]">✓ {String(b.text)}</div>;
          return null;
        })}
      </div>
    );
  }
  if (!msg.blocks.length) return null;
  return (
    <div className="flex gap-3" data-role="assistant">
      <div className="pt-0.5"><Crest /></div>
      <div className="min-w-0 flex-1 space-y-3">
        {msg.blocks.map((b, i) => <BlockView key={i} b={b} isLast={isLast} send={send} reload={reload} />)}
      </div>
    </div>
  );
}

function rich(t: string) {
  return t.split(/(\*\*[^*]+\*\*)/g).map((p, i) => (p.startsWith("**") ? <strong key={i}>{p.slice(2, -2)}</strong> : <span key={i}>{p}</span>));
}

function BlockView({ b, isLast, send, reload }: { b: Block; isLast: boolean; send: (p: { text?: string; uploads?: Upload[]; event?: string }, o?: Block[]) => void; reload: () => void }) {
  switch (b.type) {
    case "text":
      return <div className="max-w-[92%] rounded-2xl rounded-tl-md bg-white px-4 py-3 text-[15px] leading-relaxed text-[var(--ink)] shadow-[0_1px_0_var(--line)] whitespace-pre-wrap" data-testid="coach-text">{rich(String(b.text))}</div>;
    case "choices":
      return isLast ? (
        <div className="flex flex-wrap gap-2" data-testid="choices">
          {(b.options as string[]).map((o) => (
            <button key={o} onClick={() => send({ text: o }, [{ type: "text", text: o }])} className="rounded-full border border-[var(--accent)] bg-white px-3.5 py-1.5 text-sm text-[var(--ink)] hover:bg-[var(--accent-soft)]">{o}</button>
          ))}
        </div>
      ) : null;
    case "upload_request":
      return <UploadCard b={b} send={send} />;
    case "consent_form":
      return <ConsentCard b={b} send={send} />;
    case "image":
      return (
        <figure className={`overflow-hidden rounded-2xl border border-[var(--line)] bg-white ${b.kind === "character_sheet" ? "max-w-xl" : "max-w-[260px]"}`} data-testid={`image-${b.kind}`}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/api/media/${b.assetId}`} alt={String(b.caption ?? "")} className="block w-full" />
          {b.caption ? <figcaption className="px-3 py-2 text-xs text-[var(--muted)]">{String(b.caption)}</figcaption> : null}
        </figure>
      );
    case "assessment": {
      const v = String(b.verdict);
      const style = v === "can_do" ? "bg-emerald-50 text-emerald-800 border-emerald-200" : v === "not_yet" ? "bg-rose-50 text-rose-800 border-rose-200" : "bg-amber-50 text-amber-900 border-amber-200";
      const label = v === "can_do" ? "Can do" : v === "not_yet" ? "Not yet" : "Can do, with limits";
      return <div className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium ${style}`} data-testid={`verdict-${v}`}>{label}</div>;
    }
    case "notice":
      return <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-900" data-testid="notice">{String(b.text)}</div>;
    case "quote":
      return (
        <div className="max-w-md rounded-2xl border border-[var(--accent)] bg-[var(--accent-soft)] px-4 py-3" data-testid="quote">
          <div className="text-xs uppercase tracking-wide text-[var(--muted)]">Cost before rendering</div>
          <div className="mt-1 font-display text-2xl text-[var(--ink)]">{String(b.credits)} credits{Number(b.audioCredits) ? <span className="text-base"> + {String(b.audioCredits)} sound credits</span> : null}</div>
          <div className="text-xs text-[var(--muted)]">{String(b.engine)} · 20 seconds</div>
        </div>
      );
    case "job":
      return <JobCard jobId={String(b.jobId)} reload={reload} />;
    case "video":
      return <VideoCard b={b} />;
    default:
      return null;
  }
}

function Thumbs({ items }: { items: Upload[] }) {
  return (
    <div className="flex max-w-[85%] flex-wrap justify-end gap-2" data-testid="upload-thumbs">
      {items.map((u) => (
        // eslint-disable-next-line @next/next/no-img-element
        u.kind === "venue_video" ? <div key={u.assetId} className="grid h-20 w-16 place-items-center rounded-xl bg-[var(--ink)] text-xs text-white">video</div>
          : <img key={u.assetId} src={`/api/media/${u.assetId}`} alt={u.label ?? u.kind} className="h-20 w-16 rounded-xl border border-[var(--line)] object-cover" />
      ))}
    </div>
  );
}

function UploadCard({ b, send }: { b: Block; send: (p: { text?: string; uploads?: Upload[] }, o?: Block[]) => void }) {
  const kind = String(b.kind);
  const [files, setFiles] = useState<File[]>([]);
  const [category, setCategory] = useState("evening_gown");
  const [state, setState] = useState<"idle" | "uploading" | "done">("idle");
  const [err, setErr] = useState<string | null>(null);
  const min = Number(b.min ?? 1), max = Number(b.max ?? 5);
  const accept = kind === "venue_video" ? "video/*" : "image/*";

  const upload = async () => {
    setErr(null);
    if (files.length < min) return setErr(`Please choose at least ${min}.`);
    setState("uploading");
    const fd = new FormData();
    fd.set("kind", kind);
    if (kind === "dress") fd.set("category", category);
    files.slice(0, max).forEach((f) => fd.append("files", f));
    const r = await fetch("/api/upload", { method: "POST", body: fd });
    const j = await r.json();
    if (!r.ok) { setState("idle"); setErr(j.error ?? "Upload failed"); return; }
    setState("done");
    const n = j.uploads.length;
    send({ text: `Uploaded ${n} ${KIND_LABEL[kind] ?? kind}`, uploads: j.uploads }, [{ type: "uploads", items: j.uploads }]);
  };

  if (state === "done") return <div className="text-xs text-[var(--muted)]">✓ {KIND_LABEL[kind]} received</div>;
  return (
    <div className="max-w-md rounded-2xl border border-dashed border-[var(--accent)] bg-white p-4" data-testid={`upload-${kind}`}>
      <div className="text-sm font-medium text-[var(--ink)]">Add {KIND_LABEL[kind] ?? kind}</div>
      {b.guide ? <div className="mt-1 text-xs text-[var(--muted)]">{String(b.guide)}</div> : b.note ? <div className="mt-1 text-xs text-[var(--muted)]">{String(b.note)}</div> : null}
      <input data-testid={`file-${kind}`} type="file" accept={accept} multiple={max > 1} onChange={(e) => setFiles(Array.from(e.target.files ?? []))} className="mt-3 block w-full text-sm file:mr-3 file:rounded-lg file:border-0 file:bg-[var(--accent-soft)] file:px-3 file:py-1.5 file:text-sm" />
      {kind === "dress" && (
        <label className="mt-3 block text-xs text-[var(--muted)]">Category
          <select data-testid="dress-category" value={category} onChange={(e) => setCategory(e.target.value)} className="ml-2 rounded-lg border border-[var(--line)] px-2 py-1 text-sm text-[var(--ink)]">
            {CATEGORIES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </label>
      )}
      {files.length > 0 && <div className="mt-2 text-xs text-[var(--muted)]">{files.length} selected</div>}
      {err && <div className="mt-2 text-sm text-[var(--danger)]" data-testid="upload-error">{err}</div>}
      <button data-testid={`upload-submit-${kind}`} onClick={upload} disabled={state === "uploading"} className="mt-3 rounded-xl bg-[var(--ink)] px-4 py-2 text-sm font-medium text-white disabled:opacity-50">{state === "uploading" ? "Uploading…" : "Upload"}</button>
    </div>
  );
}

function ConsentCard({ b, send }: { b: Block; send: (p: { event?: string; text?: string }, o?: Block[]) => void }) {
  const [consent, setConsent] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const minor = !!b.minor;
  const submit = async () => {
    setErr(null);
    const r = await fetch("/api/consent", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ profileId: b.profileId, consent, confirm }) });
    const j = await r.json();
    if (!r.ok) return setErr(j.error);
    setDone(true);
    send({ event: minor ? `Guardian consent recorded (${new Date(j.recordedAt).toLocaleString()})` : "Photo confirmation recorded" });
  };
  if (done) return <div className="text-xs text-[var(--muted)]">✓ Recorded</div>;
  return (
    <div className="max-w-md rounded-2xl border border-[var(--line)] bg-white p-4" data-testid="consent-form">
      <div className="text-sm font-medium">{minor ? "Parent / guardian consent" : "Photo confirmation"}</div>
      {minor && (
        <label className="mt-3 flex gap-3 text-sm leading-snug">
          <input data-testid="consent-checkbox" type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[var(--ink)]" />
          <span>{String(b.consentText)}</span>
        </label>
      )}
      <label className="mt-3 flex gap-3 text-sm leading-snug">
        <input data-testid="confirm-checkbox" type="checkbox" checked={confirm} onChange={(e) => setConfirm(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[var(--ink)]" />
        <span>{String(b.confirmText)} I won&apos;t upload photos of anyone else.</span>
      </label>
      {err && <div className="mt-2 text-sm text-[var(--danger)]">{err}</div>}
      <button data-testid="consent-submit" onClick={submit} disabled={!confirm || (minor && !consent)} className="mt-4 rounded-xl bg-[var(--ink)] px-4 py-2 text-sm font-medium text-white disabled:opacity-40">Agree and continue</button>
    </div>
  );
}

function JobCard({ jobId, reload }: { jobId: string; reload: () => void }) {
  const [job, setJob] = useState<{ status: string; step: string; attempt: number; events: { msg: string }[] } | null>(null);
  useEffect(() => {
    let stop = false;
    let n = 0;
    const tick = async () => {
      if (stop || n++ > 120) return; // bounded: ~30 min at 15 s
      const r = await fetch(`/api/jobs/${jobId}`);
      if (!r.ok) return;
      const j = await r.json();
      setJob(j);
      if (j.status === "succeeded" || j.status === "failed") { reload(); return; }
      setTimeout(tick, j.step === "poll" ? 15_000 : 1_500);
    };
    tick();
    return () => { stop = true; };
  }, [jobId, reload]);
  const terminal = job?.status === "succeeded" || job?.status === "failed";
  return (
    <div className="max-w-md rounded-2xl border border-[var(--line)] bg-white p-4" data-testid="job-card" data-status={job?.status ?? "queued"}>
      <div className="flex items-center justify-between text-sm">
        <span className="font-medium">Runway video</span>
        <span className="text-xs text-[var(--muted)]">{job ? (terminal ? job.status : `${job.step} · attempt ${job.attempt}`) : "queued"}</span>
      </div>
      {!terminal && <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-[var(--accent-soft)]"><div className="progress h-full w-1/3 rounded-full bg-[var(--accent)]" /></div>}
      <ul className="mt-3 space-y-1 text-xs text-[var(--muted)]">{job?.events.slice(-4).map((e, i) => <li key={i}>· {e.msg}</li>)}</ul>
    </div>
  );
}

function VideoCard({ b }: { b: Block }) {
  const review = b.review as { items: { label: string; status: string; reason: string }[]; passed: boolean; mock?: boolean } | undefined;
  return (
    <div className="max-w-xl overflow-hidden rounded-2xl border border-[var(--line)] bg-black" data-testid="video">
      <video src={`/api/media/${b.assetId}`} controls playsInline className="block w-full" />
      {review && (
        <details className="bg-white px-4 py-3 text-sm" open>
          <summary className="cursor-pointer font-medium">Quality review {review.passed ? "✓ passed" : "· did not pass"}{review.mock ? " (mock)" : ""}</summary>
          <ul className="mt-2 space-y-1" data-testid="review">
            {review.items.map((i) => (
              <li key={i.label} className="flex gap-2 text-xs"><span className={i.status === "met" ? "text-emerald-700" : i.status === "partly" ? "text-amber-700" : "text-rose-700"}>{i.status === "met" ? "●" : i.status === "partly" ? "◐" : "○"}</span><span><b>{i.label}</b>: {i.reason}</span></li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}
