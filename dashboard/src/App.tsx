import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError, type BuildInfo, type FileMeta, type SiteStatus } from "./api.ts";
import { Choices, Field, ObjectFields } from "./form.tsx";
import { PhotosPage, FindPubsPage } from "./pages.tsx";

type Page = { id: string; label: string; file?: string; hint?: string };
const NAV: { group: string; pages: Page[] }[] = [
  { group: "", pages: [{ id: "overview", label: "Overview" }] },
  {
    group: "Content",
    pages: [
      { id: "profile", label: "Profile", file: "profile" },
      { id: "news", label: "News", file: "news", hint: "Website news feed. Newest on top." },
      { id: "posts", label: "LinkedIn posts", file: "posts", hint: "Shown as cards on the website's LinkedIn channel. Paste a post's link; the date is read from it." },
      { id: "photos", label: "Photos inbox" },
      { id: "events", label: "Events", file: "events", hint: "Each event gets a photo gallery on the website's Events page." },
      { id: "publications", label: "Publications", file: "publications" },
      { id: "findpubs", label: "Find publications" },
      { id: "education", label: "Education", file: "education" },
      { id: "experience", label: "Experience", file: "experience", hint: "Research, teaching and industry positions. Order here is the order on the CV." },
      { id: "awards", label: "Awards", file: "awards" },
      { id: "activities", label: "Talks & Service", file: "activities" },
      { id: "projects", label: "Projects", file: "projects" },
      { id: "skills", label: "Skills", file: "skills" },
      { id: "people", label: "Co-authors", file: "people", hint: "Full names and links for co-authors on the website." },
    ],
  },
  {
    group: "Website",
    pages: [
      { id: "site", label: "Website settings", file: "site" },
      { id: "publish", label: "Publish" },
    ],
  },
  {
    group: "Settings",
    pages: [
      { id: "settings", label: "Settings", file: "settings", hint: "CV options, blind mode, photo inbox folders, publication sync." },
      { id: "private", label: "Private info", file: "private", hint: "Stored in data/private.yaml, which is never committed. Used only for your private CV." },
    ],
  },
];
const ALL_PAGES = NAV.flatMap((g) => g.pages);

const hashPage = () => location.hash.replace(/^#\/?/, "") || "overview";

export function App() {
  const [meta, setMeta] = useState<FileMeta[] | null>(null);
  const [page, setPage] = useState(hashPage);
  const [dirty, setDirty] = useState(false);
  const [build, setBuild] = useState<BuildInfo | null>(null);
  const [building, setBuilding] = useState(false);
  const [preview, setPreview] = useState<"private" | "public" | null>("private");
  const [pdfStamp, setPdfStamp] = useState(Date.now());
  const [toast, setToast] = useState<string | null>(null);
  const [choices, setChoices] = useState<Record<string, string[]>>({});
  const [stopped, setStopped] = useState(false);

  // Tell the server a dashboard is still open; it shuts itself down a few minutes after the last tab closes.
  useEffect(() => {
    const ping = () => api.get("/api/ping").catch(() => {});
    const t = setInterval(ping, 60_000);
    return () => clearInterval(t);
  }, []);

  const quit = async () => {
    if (dirty && !window.confirm("You have unsaved changes on this page. Quit without saving?")) return;
    setDirty(false);
    await api.post("/api/quit").catch(() => {});
    setStopped(true);
  };

  // Publication groups come from CV settings + Website settings; reload after every save.
  const loadChoices = useCallback(async () => {
    const [settings, site] = await Promise.all([
      api.get<{ value: { publicationGroups?: { key: string }[] } | null }>("/api/data/settings"),
      api.get<{ value: { publicationGroups?: string[] } | null }>("/api/data/site"),
    ]);
    const groups = [...(settings.value?.publicationGroups ?? []).map((g) => g.key), ...(site.value?.publicationGroups ?? [])];
    setChoices({ group: [...new Set(groups)] });
  }, []);
  useEffect(() => {
    loadChoices().catch(() => {});
  }, [loadChoices]);

  useEffect(() => {
    api.get<{ files: FileMeta[] }>("/api/meta").then((m) => setMeta(m.files));
    api.get<BuildInfo | null>("/api/cv/last").then(setBuild);
    const onHash = () => setPage(hashPage());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => dirty && e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const go = (id: string) => {
    if (dirty && !window.confirm("You have unsaved changes on this page. Leave without saving?")) return;
    setDirty(false);
    location.hash = `/${id}`;
  };

  const flash = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 3500);
  };

  const rebuild = useCallback(async () => {
    setBuilding(true);
    try {
      setBuild(await api.post<BuildInfo>("/api/cv/build"));
      setPdfStamp(Date.now());
    } catch (e) {
      const err = e as ApiError;
      setBuild({ error: err.message, problems: err.problems, at: new Date().toISOString() });
    } finally {
      setBuilding(false);
    }
  }, []);

  const current = ALL_PAGES.find((p) => p.id === page) ?? ALL_PAGES[0]!;
  const fileMeta = current.file ? meta?.find((f) => f.name === current.file) : undefined;

  if (stopped)
    return (
      <div className="stopped">
        <h1>Professional Hub stopped</h1>
        <p className="muted">You can close this tab. Open the hub again from its desktop icon (or <code>npm run dashboard</code>).</p>
      </div>
    );

  return (
    <Choices.Provider value={choices}>
    <div className={`app ${preview ? "with-preview" : ""}`}>
      <nav className="sidebar">
        <div className="brand">Professional Hub</div>
        {NAV.map((g) => (
          <div key={g.group} className="nav-group">
            {g.group && <div className="nav-title">{g.group}</div>}
            {g.pages.map((p) => (
              <a key={p.id} className={p.id === current.id ? "active" : ""} onClick={() => go(p.id)}>
                {p.label}
              </a>
            ))}
          </div>
        ))}
        <div className="sidebar-foot">
          <button className="primary block" onClick={rebuild} disabled={building}>
            {building ? "Building CV…" : "Rebuild CV"}
          </button>
          <BuildBadge build={build} building={building} />
          <button className="block subtle" onClick={() => setPreview(preview ? null : "private")}>
            {preview ? "Hide CV preview" : "Show CV preview"}
          </button>
          <button className="block subtle quit" onClick={quit} title="Stop the hub's local server. It also stops by itself a few minutes after you close the dashboard.">
            Quit hub
          </button>
        </div>
      </nav>

      <main className="main">
        {current.id === "overview" && <Overview build={build} onBuild={rebuild} building={building} go={go} />}
        {current.id === "publish" && <Publish flash={flash} />}
        {current.id === "photos" && <PhotosPage flash={flash} go={go} />}
        {current.id === "findpubs" && <FindPubsPage flash={flash} />}
        {current.file && fileMeta && (
          <DataPage
            key={current.file}
            page={current}
            meta={fileMeta}
            onDirty={setDirty}
            onSaved={(msg) => {
              flash(msg);
              rebuild();
              loadChoices().catch(() => {});
            }}
          />
        )}
        {current.file && !meta && <p className="muted">Loading…</p>}
      </main>

      {preview && (
        <aside className="preview">
          <div className="preview-bar">
            <div className="seg">
              <button className={preview === "private" ? "on" : ""} onClick={() => setPreview("private")}>
                Private CV
              </button>
              <button className={preview === "public" ? "on" : ""} onClick={() => setPreview("public")}>
                Public CV
              </button>
            </div>
            <a href={`/api/cv/${preview}.pdf?t=${pdfStamp}`} target="_blank" rel="noreferrer">
              Open ↗
            </a>
          </div>
          <iframe title="CV preview" src={`/api/cv/${preview}.pdf?t=${pdfStamp}#view=FitH`} />
        </aside>
      )}

      {toast && <div className="toast">{toast}</div>}
    </div>
    </Choices.Provider>
  );
}

function BuildBadge({ build, building }: { build: BuildInfo | null; building: boolean }) {
  if (building) return <div className="badge">Compiling with XeLaTeX…</div>;
  if (!build) return null;
  const at = new Date(build.at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  if (build.error) return <div className="badge bad">CV build failed ({at})</div>;
  return (
    <div className="badge good">
      CV built {at}
      {build.blind ? " · blind mode" : ""}
    </div>
  );
}

function Problems({ title, items }: { title: string; items: string[] }) {
  if (!items.length) return null;
  return (
    <div className="problems">
      <strong>{title}</strong>
      <ul>
        {items.map((p, i) => (
          <li key={i}>{p}</li>
        ))}
      </ul>
    </div>
  );
}

/** Edit one data file: the whole file is one form, saved as a unit. */
function DataPage({ page, meta, onDirty, onSaved }: { page: Page; meta: FileMeta; onDirty: (d: boolean) => void; onSaved: (msg: string) => void }) {
  const [value, setValue] = useState<unknown>(undefined);
  const [saved, setSaved] = useState<string>("");
  const [problems, setProblems] = useState<string[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const isArray = meta.schema.type === "array";

  useEffect(() => {
    api.get<{ value: unknown }>(`/api/data/${meta.name}`).then((r) => {
      const v = r.value ?? (isArray ? [] : {});
      setValue(v);
      setSaved(JSON.stringify(v));
    });
  }, [meta.name, isArray]);

  const dirty = value !== undefined && JSON.stringify(value) !== saved;
  useEffect(() => onDirty(dirty), [dirty, onDirty]);

  const save = useCallback(async () => {
    setSaving(true);
    setProblems([]);
    try {
      const r = await api.put<{ changed: boolean; warnings: string[] }>(`/api/data/${meta.name}`, { value });
      setSaved(JSON.stringify(value));
      setWarnings(r.warnings);
      onSaved(r.changed ? `Saved ${meta.name}.yaml. Rebuilding CV…` : "No changes to save");
    } catch (e) {
      setProblems((e as ApiError).problems.length ? (e as ApiError).problems : [(e as Error).message]);
    } finally {
      setSaving(false);
    }
  }, [meta.name, value, onSaved]);

  // Cmd/Ctrl+S saves.
  const saveRef = useRef(save);
  saveRef.current = save;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "s") {
        e.preventDefault();
        saveRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (value === undefined) return <p className="muted">Loading…</p>;
  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>{page.label}</h1>
          <div className="muted small">
            data/{meta.name}.yaml{page.hint ? ` · ${page.hint}` : ""}
          </div>
        </div>
        <div className="head-actions">
          {dirty && <span className="unsaved">Unsaved changes</span>}
          <button
            onClick={() => {
              setValue(JSON.parse(saved));
              setProblems([]);
            }}
            disabled={!dirty}
          >
            Discard
          </button>
          <button className="primary" onClick={save} disabled={!dirty || saving}>
            {saving ? "Saving…" : "Save  ⌘S"}
          </button>
        </div>
      </header>
      <Problems title="Not saved: please fix these first" items={problems} />
      <Problems title="Saved, but other files need attention:" items={warnings} />
      <div className="card">
        {isArray ? (
          <Field name={page.label} schema={meta.schema} value={value} onChange={(v) => setValue(v ?? [])} />
        ) : (
          <ObjectFields schema={meta.schema} value={(value as Record<string, unknown>) ?? {}} onChange={setValue} nested={false} />
        )}
      </div>
    </div>
  );
}

function Overview({ build, onBuild, building, go }: { build: BuildInfo | null; onBuild: () => void; building: boolean; go: (id: string) => void }) {
  const [status, setStatus] = useState<{ blindMode: boolean | null; problems: string[]; pdfBuiltAt: string | null } | null>(null);
  const [site, setSite] = useState<SiteStatus | { error: string } | null>(null);

  const load = useCallback(() => {
    api.get<typeof status>("/api/status").then(setStatus);
    api.get<SiteStatus>("/api/site/status?fetch=1").then(setSite, (e) => setSite({ error: (e as Error).message }));
  }, []);
  useEffect(load, [load]);

  const toggleBlind = async () => {
    const r = await api.get<{ value: Record<string, unknown> }>("/api/data/settings");
    await api.put("/api/data/settings", { value: { ...r.value, blindMode: !status?.blindMode } });
    load();
    onBuild();
  };

  return (
    <div className="page">
      <header className="page-head">
        <h1>Overview</h1>
      </header>
      {status && <Problems title="Data problems" items={status.problems} />}
      <div className="grid">
        <div className="card">
          <h3>CV</h3>
          <p className="muted small">
            {status?.pdfBuiltAt ? `Last built ${new Date(status.pdfBuiltAt).toLocaleString()}` : "Not built yet"}
          </p>
          <button className="primary" onClick={onBuild} disabled={building}>
            {building ? "Building…" : "Rebuild CV"}
          </button>{" "}
          <a className="button" href="/api/cv/private.pdf" target="_blank">
            Private PDF
          </a>{" "}
          <a className="button" href="/api/cv/public.pdf" target="_blank">
            Public PDF
          </a>
          {build?.error && <Problems title={build.error} items={build.problems ?? []} />}
          {!!build?.warnings?.length && (
            <details className="small">
              <summary>{build.warnings.length} LaTeX warning(s)</summary>
              <pre>{build.warnings.join("\n")}</pre>
            </details>
          )}
        </div>
        <div className="card">
          <h3>Blind review mode</h3>
          <p className="muted small">
            While papers are under double-anonymous review, venues, co-authors and the items you marked are anonymized on the CV and website.
          </p>
          {status?.blindMode !== null && status && (
            <label className="switch">
              <input type="checkbox" checked={!!status.blindMode} onChange={toggleBlind} />
              <span>{status.blindMode ? "ON: anonymized" : "OFF: everything shown"}</span>
            </label>
          )}
        </div>
        <div className="card">
          <h3>Website</h3>
          {!site && <p className="muted small">Checking…</p>}
          {site && "error" in site && <p className="bad-text small">{site.error}</p>}
          {site && !("error" in site) && (
            <>
              <p className="small">
                {site.changes.length ? `${site.changes.length} file(s) waiting to publish` : "No unpublished hub changes"}
                {site.behind > 0 && ` · ${site.behind} new commit(s) on GitHub`}
              </p>
              <button className="primary" onClick={() => go("publish")}>
                Review & publish
              </button>{" "}
              {site.siteUrl && (
                <a className="button" href={site.siteUrl} target="_blank">
                  View live site ↗
                </a>
              )}
            </>
          )}
        </div>
        <div className="card">
          <h3>Quick add</h3>
          <div className="quick">
            <button onClick={() => go("news")}>+ News item</button>
            <button onClick={() => go("publications")}>+ Publication</button>
            <button onClick={() => go("awards")}>+ Award</button>
            <button onClick={() => go("activities")}>+ Talk / service</button>
          </div>
          <p className="muted small">Use “+ Add” at the top of each list. New items go first.</p>
        </div>
      </div>
    </div>
  );
}

function Publish({ flash }: { flash: (m: string) => void }) {
  const [state, setState] = useState<SiteStatus | null>(null);
  const [busy, setBusy] = useState<"preview" | "publish" | null>(null);
  const [error, setError] = useState<{ message: string; problems: string[] } | null>(null);
  const [message, setMessage] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [done, setDone] = useState<{ commit?: string; message: string; files: string[] } | null>(null);
  const [siteUrl, setSiteUrl] = useState<string | undefined>();

  const run = async (kind: "preview" | "publish") => {
    setBusy(kind);
    setError(null);
    try {
      if (kind === "preview") {
        const s = await api.post<SiteStatus>("/api/site/preview");
        setState(s);
        setSiteUrl(s.siteUrl);
      }
      else {
        const r = await api.post<{ committed: boolean; commit?: string; message: string; files: string[] }>("/api/site/publish", { message });
        setDone(r);
        setState(null);
        setConfirm(false);
        flash(r.committed ? "Published! GitHub Pages updates in about a minute." : r.message);
      }
    } catch (e) {
      const err = e as ApiError;
      setError({ message: err.message, problems: err.problems });
    } finally {
      setBusy(null);
    }
  };

  useEffect(() => {
    run("preview");
  }, []);

  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Publish website</h1>
          <div className="muted small">Regenerates the hub-owned files in your website repo, then commits only those and pushes to GitHub.</div>
        </div>
        <div className="head-actions">
          <button onClick={() => run("preview")} disabled={!!busy}>
            {busy === "preview" ? "Generating…" : "Refresh preview"}
          </button>
        </div>
      </header>
      {error && <Problems title={error.message} items={error.problems} />}
      {done && (
        <div className="card success">
          {done.commit ? (
            <>
              <strong>Published {done.commit}</strong>: {done.message}. The live site updates in about a minute.{" "}
              {siteUrl && (
                <a href={siteUrl} target="_blank">
                  View site ↗
                </a>
              )}
            </>
          ) : (
            done.message
          )}
        </div>
      )}
      {state && (
        <>
          <div className="card">
            <h3>{state.changes.length ? `${state.changes.length} file(s) will change` : "The website is already up to date"}</h3>
            <p className="muted small">
              {state.repo} · branch {state.branch}
              {state.behind > 0 && ` · ${state.behind} newer commit(s) on GitHub will be pulled first`}
            </p>
            {state.changes.length > 0 && <pre className="filelist">{state.changes.join("\n")}</pre>}
            {state.otherChanges.length > 0 && (
              <details className="small">
                <summary>{state.otherChanges.length} other uncommitted change(s) in the site repo (left alone)</summary>
                <pre className="filelist">{state.otherChanges.join("\n")}</pre>
              </details>
            )}
            {state.changes.length > 0 && (
              <div className="publish-row">
                <input placeholder="Commit message (optional)" value={message} onChange={(e) => setMessage(e.target.value)} />
                {!confirm ? (
                  <button className="primary" onClick={() => setConfirm(true)} disabled={!!busy}>
                    Publish to website…
                  </button>
                ) : (
                  <>
                    <button className="danger-solid" onClick={() => run("publish")} disabled={!!busy}>
                      {busy === "publish" ? "Publishing…" : "Yes, push it live"}
                    </button>
                    <button onClick={() => setConfirm(false)} disabled={!!busy}>
                      Cancel
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
          {state.diff && (
            <div className="card">
              <h3>Changes</h3>
              <Diff text={state.diff} />
            </div>
          )}
        </>
      )}
    </div>
  );
}

function Diff({ text }: { text: string }) {
  return (
    <pre className="diff">
      {text.split("\n").map((l, i) => (
        <div key={i} className={l.startsWith("+++") || l.startsWith("---") ? "meta" : l.startsWith("+") ? "add" : l.startsWith("-") ? "del" : l.startsWith("@@") ? "hunk" : l.startsWith("diff ") ? "file" : ""}>
          {l || " "}
        </div>
      ))}
    </pre>
  );
}
