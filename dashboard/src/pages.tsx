import { useCallback, useEffect, useMemo, useState } from "react";
import { api, ApiError } from "./api.ts";

/** Photos inbox: pick photos, attach them to an event (new or existing). */
export function PhotosPage({ flash, go }: { flash: (m: string) => void; go: (id: string) => void }) {
  type Photo = { id: string; name: string; folder: string; size: number; takenAt: string };
  type Folder = { pattern: string; path?: string; display?: string; exists: boolean };
  type Ev = { id: string; title: string; date: string };
  const [inbox, setInbox] = useState<{ folders: Folder[]; photos: Photo[] } | null>(null);
  const [events, setEvents] = useState<Ev[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [target, setTarget] = useState<string>("new");
  const [form, setForm] = useState({ title: "", date: "", location: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [ib, ev] = await Promise.all([
        api.get<{ folders: Folder[]; photos: Photo[] }>("/api/inbox"),
        api.get<{ value: Ev[] | null }>("/api/data/events"),
      ]);
      setInbox(ib);
      setEvents(ev.value ?? []);
      setSelected(new Set());
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const chosen = useMemo(() => inbox?.photos.filter((p) => selected.has(p.id)) ?? [], [inbox, selected]);
  // New events default to the date the earliest selected photo was taken.
  useEffect(() => {
    if (chosen.length && !form.date) setForm((f) => ({ ...f, date: chosen[0]!.takenAt }));
  }, [chosen, form.date]);

  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });

  const assign = async () => {
    setBusy(true);
    setError(null);
    try {
      const body = target === "new" ? { ids: [...selected], newEvent: form } : { ids: [...selected], eventId: target };
      const r = await api.post<{ event: Ev; added: number }>("/api/inbox/assign", body);
      flash(`Added ${r.added} photo(s) to “${r.event.title}”`);
      setForm({ title: "", date: "", location: "" });
      setTarget(r.event.id);
      await load();
    } catch (e) {
      setError((e as ApiError).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Photos</h1>
          <div className="muted small">Drop photos into an inbox folder, select them here, and add them to an event.</div>
        </div>
        <div className="head-actions">
          <button onClick={load}>Refresh</button>
          <button onClick={() => go("events")}>Edit events</button>
        </div>
      </header>
      {error && <div className="problems">{error}</div>}
      {inbox && (
        <div className="card small">
          <strong>Inbox folders</strong>
          <ul className="folders">
            {inbox.folders.map((f, i) => (
              <li key={i} className={f.exists ? "" : "muted"}>
                {f.exists ? "✓" : "✗"} <code>{f.display ?? f.pattern}</code>
                {!f.exists && " (not found; check Settings → Inbox)"}
              </li>
            ))}
          </ul>
          <div className="muted">
            Photos are resized for the web with location and camera data removed. Originals move to a “Processed” subfolder, never deleted.
          </div>
        </div>
      )}
      {inbox && inbox.photos.length === 0 && <div className="card muted">The inbox is empty. Add photos to one of the folders above, then press Refresh.</div>}
      {inbox && inbox.photos.length > 0 && (
        <>
          <div className="card assign">
            <div className="assign-row">
              <strong>{selected.size ? `${selected.size} selected` : "Select photos below"}</strong>
              <button onClick={() => setSelected(new Set(inbox.photos.map((p) => p.id)))}>Select all</button>
              <button onClick={() => setSelected(new Set())} disabled={!selected.size}>
                Clear
              </button>
            </div>
            <div className="assign-row">
              <label className="field">
                <span className="label">Add to</span>
                <select value={target} onChange={(e) => setTarget(e.target.value)}>
                  <option value="new">+ New event…</option>
                  {events.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.date} · {e.title}
                    </option>
                  ))}
                </select>
              </label>
              {target === "new" && (
                <>
                  <label className="field">
                    <span className="label">Event title</span>
                    <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. ICRA 2026 in Vienna" />
                  </label>
                  <label className="field short">
                    <span className="label">Date</span>
                    <input value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} placeholder="YYYY-MM-DD" />
                  </label>
                  <label className="field">
                    <span className="label">Location</span>
                    <input value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} placeholder="optional" />
                  </label>
                </>
              )}
              <button className="primary" disabled={!selected.size || busy || (target === "new" && (!form.title || !form.date))} onClick={assign}>
                {busy ? "Processing…" : `Add ${selected.size || ""} photo${selected.size === 1 ? "" : "s"}`}
              </button>
            </div>
          </div>
          <div className="photo-grid">
            {inbox.photos.map((p) => (
              <button key={p.id} className={`photo ${selected.has(p.id) ? "on" : ""}`} onClick={() => toggle(p.id)} title={p.name}>
                <img loading="lazy" src={`/api/inbox/thumb/${p.id}`} alt={p.name} />
                <span className="photo-meta">
                  {p.takenAt} · {(p.size / 1e6).toFixed(1)} MB
                </span>
                {selected.has(p.id) && <span className="check">✓</span>}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

/** Find publications on OpenAlex that aren't in the hub yet. */
export function FindPubsPage({ flash }: { flash: (m: string) => void }) {
  type Author = { id: string; name: string; institution?: string; works: number; citations: number };
  type Cand = { openalex: string; title: string; authors: string[]; venue?: string; year: number; doi?: string; type: string; citations: number; group: string };
  const [authorId, setAuthorId] = useState<string | null | undefined>(undefined);
  const [name, setName] = useState("");
  const [authors, setAuthors] = useState<Author[] | null>(null);
  const [result, setResult] = useState<{ candidates: Cand[]; known: number } | null>(null);
  const [groups, setGroups] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([
      api.get<{ value: { publicationSync?: { openalexAuthorId?: string }; publicationGroups?: { key: string }[] } }>("/api/data/settings"),
      api.get<{ value: { publicationGroups?: string[] } }>("/api/data/site"),
      api.get<{ value: { name?: string } }>("/api/data/profile"),
    ]).then(([s, site, profile]) => {
      setAuthorId(s.value.publicationSync?.openalexAuthorId ?? null);
      setGroups([...new Set([...(s.value.publicationGroups ?? []).map((g) => g.key), ...(site.value.publicationGroups ?? [])])]);
      setName((profile.value.name ?? "").replace(/\s+(II|III|IV|Jr\.?)$/, ""));
    });
  }, []);

  const run = async <T,>(fn: () => Promise<T>) => {
    setBusy(true);
    setError(null);
    try {
      return await fn();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const search = () => run(async () => setAuthors(await api.get<Author[]>(`/api/pubs/authors?name=${encodeURIComponent(name)}`)));
  const choose = (id: string) =>
    run(async () => {
      await api.post("/api/pubs/author", { id });
      setAuthorId(id);
      setAuthors(null);
    });
  const check = () => run(async () => setResult(await api.post<{ candidates: Cand[]; known: number }>("/api/pubs/check")));
  const drop = (c: Cand) => setResult((r) => r && { ...r, candidates: r.candidates.filter((x) => x.openalex !== c.openalex) });
  const add = (c: Cand) =>
    run(async () => {
      await api.post("/api/pubs/add", { candidate: c, group: c.group });
      flash(`Added “${c.title}” to Publications. Review it there.`);
      drop(c);
    });
  const ignore = (c: Cand) =>
    run(async () => {
      await api.post("/api/pubs/ignore", { openalex: c.openalex });
      drop(c);
    });

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Find publications</h1>
          <div className="muted small">
            Searches OpenAlex, a free open index of scholarly works (Google Scholar has no API). Nothing is added unless you click Add.
          </div>
        </div>
      </header>
      {error && <div className="problems">{error}</div>}
      {authorId === null && (
        <div className="card">
          <h3>First, find your author profile</h3>
          <div className="assign-row">
            <input value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && search()} />
            <button className="primary" onClick={search} disabled={busy || !name}>
              Search
            </button>
          </div>
          {authors?.length === 0 && <p className="muted">No profiles found. Try another spelling.</p>}
          {authors?.map((a) => (
            <div key={a.id} className="cand">
              <div>
                <strong>{a.name}</strong> <span className="muted small">{a.institution ?? "no institution listed"} · {a.works} works · {a.citations} citations · {a.id}</span>
              </div>
              <button onClick={() => choose(a.id)}>This is me</button>
            </div>
          ))}
        </div>
      )}
      {authorId && (
        <div className="card">
          <div className="assign-row">
            <span className="small muted">
              OpenAlex profile <a href={`https://openalex.org/authors/${authorId}`} target="_blank">{authorId}</a>{" "}
              <a onClick={() => setAuthorId(null)}>(change)</a>
            </span>
            <button className="primary" onClick={check} disabled={busy}>
              {busy ? "Checking…" : "Check for new publications"}
            </button>
          </div>
          {result && (
            <p className="small">
              {result.candidates.length ? `${result.candidates.length} not in your hub yet` : "You're up to date: every OpenAlex work is already in your publications."}
              {result.known > 0 && ` (${result.known} already in the hub or ignored)`}
            </p>
          )}
          {result?.candidates.map((c) => (
            <div key={c.openalex} className="cand">
              <div>
                <strong>{c.title}</strong>
                <div className="small muted">
                  {c.authors.join(", ")} · {c.venue ?? c.type} · {c.year}
                  {c.doi && ` · doi:${c.doi}`} · {c.citations} citations
                </div>
              </div>
              <div className="cand-actions">
                <select value={c.group} onChange={(e) => setResult((r) => r && { ...r, candidates: r.candidates.map((x) => (x.openalex === c.openalex ? { ...x, group: e.target.value } : x)) })}>
                  {groups.map((g) => (
                    <option key={g}>{g}</option>
                  ))}
                </select>
                <button className="primary" onClick={() => add(c)} disabled={busy}>
                  Add
                </button>
                <button onClick={() => ignore(c)} disabled={busy}>
                  Not mine / skip
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
