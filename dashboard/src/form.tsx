import { createContext, useContext, useState } from "react";
import type { JsonSchema } from "./api.ts";
import { parseLinkedIn } from "../../src/lib/linkedin.ts";

/**
 * Forms generated from the hub's JSON Schemas (exported from the zod schemas in src/lib/schema.ts).
 * Add a field to the schema and it appears here.
 */

/** Field name → allowed values, offered as a dropdown (e.g. publication groups from settings). */
export const Choices = createContext<Record<string, string[]>>({});

type Value = unknown;
type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);

/** Fields rendered as a multi-line box. */
const LONG = new Set(["text", "summary", "description", "researchInterests", "shortBio", "abstract", "items", "title", "venueDetails"]);
/** Per-item fields tucked under "More options" to keep cards short. */
const ADVANCED = new Set(["id", "cv", "site", "web", "blind", "dateLabel", "orgInline", "hideYear", "cover", "authorsText", "urlLabel", "private"]);

export function labelFor(key: string): string {
  const special: Record<string, string> = { cv: "On the CV", site: "On the website", web: "Website overrides", blind: "Blind-review overrides", url: "URL", id: "ID" };
  if (special[key]) return special[key];
  const words = key.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  return words[0]!.toUpperCase() + words.slice(1);
}

/** A one-line summary for a collapsed list item. */
export function summarize(v: Value): string {
  if (!isObj(v)) return String(v ?? "");
  const pick = (k: string) => (typeof v[k] === "string" || typeof v[k] === "number" ? String(v[k]) : "");
  const strip = (s: string) => s.replace(/\*\*|\*|\[([^\]]+)\]\([^)]+\)/g, "$1");
  if (v.date && v.title) return `${v.date} · ${strip(String(v.title))}`;
  if (v.year && v.text) return `${v.year}: ${strip(String(v.text))}`;
  if (v.degree) return `${v.degree}, ${v.institution ?? ""}`;
  if (v.role) return `${v.role}${v.text ? `, ${strip(String(v.text))}` : ""}`;
  if (v.title && v.org) return `${strip(String(v.title))} · ${strip(String(v.org))}`;
  for (const k of ["title", "name", "label", "heading", "cite", "text", "key", "id"]) if (pick(k)) return strip(pick(k));
  return "(new item)";
}

function kind(s: JsonSchema): "string" | "number" | "boolean" | "enum" | "array" | "object" | "record" | "any" {
  if (s.enum) return "enum";
  const t = Array.isArray(s.type) ? (s.type.includes("string") ? "string" : s.type[0]) : s.type;
  if (t === "object") return s.properties ? "object" : "record";
  if (t === "integer") return "number";
  if (t === "string" || t === "number" || t === "boolean" || t === "array") return t;
  return "any";
}

/** A blank value for a new list item: required fields filled with sensible empties. */
export function blankFor(s: JsonSchema): Value {
  switch (kind(s)) {
    case "object": {
      const o: Obj = {};
      for (const k of s.required ?? []) {
        const p = s.properties![k]!;
        const kd = kind(p);
        o[k] = kd === "enum" ? p.enum![0] : kd === "number" ? new Date().getFullYear() : kd === "array" ? [] : kd === "object" ? blankFor(p) : "";
      }
      return o;
    }
    case "array":
      return [];
    case "number":
      return 0;
    case "boolean":
      return false;
    default:
      return "";
  }
}

interface FieldProps {
  name: string;
  schema: JsonSchema;
  value: Value;
  onChange: (v: Value) => void;
  required?: boolean;
}

export function Field({ name, schema, value, onChange, required }: FieldProps) {
  const k = kind(schema);
  const help = schema.description;
  const label = (
    <span className="label">
      {labelFor(name)}
      {required && <span className="req">*</span>}
      {help && <span className="help">{help}</span>}
    </span>
  );

  if (k === "boolean") {
    // cv/site flags: checked means "shown"; unchecking writes false, re-checking removes the flag.
    const isFlag = name === "cv" || name === "site";
    const checked = isFlag ? value !== false : ((value ?? schema.default ?? false) as boolean);
    return (
      <label className="field check">
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(isFlag ? (e.target.checked ? undefined : false) : e.target.checked === (schema.default ?? false) && value === undefined ? undefined : e.target.checked)}
        />
        {label}
      </label>
    );
  }
  if (k === "enum")
    return (
      <label className="field">
        {label}
        <select value={String(value ?? "")} onChange={(e) => onChange(e.target.value)}>
          {schema.enum!.map((o) => (
            <option key={String(o)}>{String(o)}</option>
          ))}
        </select>
      </label>
    );
  if (k === "number")
    return (
      <label className="field short">
        {label}
        <input
          type="number"
          value={value === undefined ? "" : String(value)}
          onChange={(e) => onChange(e.target.value === "" ? undefined : Number(e.target.value))}
        />
      </label>
    );
  const choices = useContext(Choices)[name];
  if ((k === "string" || k === "any") && choices?.length) {
    const s = value === undefined || value === null ? "" : String(value);
    const options = s && !choices.includes(s) ? [s, ...choices] : choices;
    return (
      <label className="field">
        {label}
        <select value={s} onChange={(e) => onChange(e.target.value || undefined)}>
          {!s && <option value="">Choose…</option>}
          {options.map((o) => (
            <option key={o} value={o}>
              {o}
              {!choices.includes(o) ? " (not defined in settings!)" : ""}
            </option>
          ))}
        </select>
      </label>
    );
  }
  if (k === "string" || k === "any") {
    const s = value === undefined || value === null ? "" : String(value);
    const long = LONG.has(name) || s.length > 80 || s.includes("\n");
    const set = (t: string) => onChange(t === "" ? undefined : t);
    if ((name === "file" || name === "image") && /\.jpg$/.test(s))
      return (
        <div className="field wide photo-field">
          {label}
          <div className="photo-row">
            <a href={`/api/media/${s}`} target="_blank" rel="noreferrer">
              <img src={`/api/media/${s.replace(/([^/]+)$/, "thumbs/$1")}`} alt="" />
            </a>
            <code className="small muted">{s}</code>
          </div>
        </div>
      );
    return (
      <label className={`field ${long ? "wide" : ""}`}>
        {label}
        {long ? (
          <textarea value={s} rows={Math.min(10, Math.max(2, Math.ceil(s.length / 90) + s.split("\n").length - 1))} onChange={(e) => set(e.target.value)} />
        ) : (
          <input value={s} onChange={(e) => set(e.target.value)} />
        )}
      </label>
    );
  }
  if (k === "array") {
    const items = schema.items ?? {};
    const arr = Array.isArray(value) ? value : [];
    const ik = kind(items);
    return (
      <div className="field wide">
        {label}
        {ik === "object" ? (
          <ItemList schema={items} value={arr} onChange={onChange} />
        ) : (
          <StringList value={arr.map((x) => String(x))} onChange={onChange} />
        )}
      </div>
    );
  }
  if (k === "record") return <RecordEditor label={label} value={isObj(value) ? value : {}} onChange={(v) => onChange(Object.keys(v).length ? v : undefined)} />;
  return <ObjectFields schema={schema} value={isObj(value) ? value : {}} onChange={onChange} />;
}

/** All fields of an object; `advanced` ones go behind a disclosure. */
export function ObjectFields({ schema, value, onChange, nested = true }: { schema: JsonSchema; value: Obj; onChange: (v: Obj) => void; nested?: boolean }) {
  const props = Object.entries(schema.properties ?? {});
  const set = (key: string, v: Value) => {
    // Pasting a LinkedIn "Embed this post" snippet into a link field keeps just its src URL.
    if (typeof v === "string" && /<iframe/i.test(v)) v = v.match(/src="([^"]+)"/i)?.[1]?.replace(/\?.*$/, "") ?? v;
    const next = { ...value };
    if (v === undefined) delete next[key];
    else next[key] = v;
    onChange(next);
  };
  const render = ([key, s]: [string, JsonSchema]) => (
    <Field key={key} name={key} schema={s} value={value[key]} required={schema.required?.includes(key)} onChange={(v) => set(key, v)} />
  );
  const post = typeof value.linkedin === "string" ? parseLinkedIn(value.linkedin) : null;
  const basic = props.filter(([k]) => !nested || !ADVANCED.has(k));
  const advanced = nested ? props.filter(([k]) => ADVANCED.has(k)) : [];
  const advancedSet = advanced.some(([k]) => value[k] !== undefined);
  return (
    <div className="fields">
      {basic.map(render)}
      {post && "date" in (schema.properties ?? {}) && value.date !== post.date && (
        <div className="field wide hint-row">
          <button type="button" className="small" onClick={() => set("date", post.date)}>
            Use the LinkedIn post's date ({post.date})
          </button>
        </div>
      )}
      {"by" in (schema.properties ?? {}) && typeof value.url === "string" && value.url && !value.date && (
        <div className="field wide small muted">
          {parseLinkedIn(value.url) ? `Posted ${parseLinkedIn(value.url)!.date} (read from the link)` : "Can't read a date from this link; paste the post's own link or fill in the date."}
        </div>
      )}
      {typeof value.linkedin === "string" && value.linkedin && !post && (
        <div className="field wide small muted">That doesn't look like a LinkedIn post link (expected …/posts/…-activity-123… or …/feed/update/urn:li:activity:123…).</div>
      )}
      {advanced.length > 0 && (
        <details className="advanced" open={advancedSet || undefined}>
          <summary>More options{advancedSet ? " (in use)" : ""}</summary>
          <div className="fields">{advanced.map(render)}</div>
        </details>
      )}
    </div>
  );
}

/** A list of objects as collapsible cards with reorder / delete / add (new items go on top). */
export function ItemList({ schema, value, onChange }: { schema: JsonSchema; value: Value[]; onChange: (v: Value[]) => void }) {
  const [open, setOpen] = useState<number | null>(null);
  const [filter, setFilter] = useState("");
  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= value.length) return;
    const next = [...value];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
    if (open === i) setOpen(j);
  };
  const remove = (i: number) => {
    if (!window.confirm(`Delete "${summarize(value[i])}"?`)) return;
    onChange(value.filter((_, k) => k !== i));
    setOpen(null);
  };
  const add = () => {
    onChange([blankFor(schema), ...value]);
    setOpen(0);
    setFilter("");
  };
  const shown = value.map((v, i) => [v, i] as const).filter(([v]) => !filter || summarize(v).toLowerCase().includes(filter.toLowerCase()));
  return (
    <div className="items">
      <div className="items-bar">
        <button type="button" className="add" onClick={add}>
          + Add
        </button>
        {value.length > 6 && <input className="filter" placeholder="Filter…" value={filter} onChange={(e) => setFilter(e.target.value)} />}
      </div>
      {shown.map(([item, i]) => {
        return (
          <div key={i} className={`item ${open === i ? "open" : ""}`}>
            <div className="item-head" onClick={() => setOpen(open === i ? null : i)}>
              <span className="caret">{open === i ? "▾" : "▸"}</span>
              <span className="item-title">{summarize(item)}</span>
              {isObj(item) && item.cv === false && <span className="tag">site only</span>}
              {isObj(item) && item.site === false && <span className="tag">CV only</span>}
              {isObj(item) && isObj(item.blind) && <span className="tag blind">{item.blind.hide ? "hidden when blind" : "blind override"}</span>}
              {isObj(item) && item.featured === true && <span className="tag star">featured</span>}
              <span className="item-actions" onClick={(e) => e.stopPropagation()}>
                <button type="button" title="Move up" onClick={() => move(i, -1)} disabled={i === 0}>
                  ↑
                </button>
                <button type="button" title="Move down" onClick={() => move(i, 1)} disabled={i === value.length - 1}>
                  ↓
                </button>
                <button type="button" title="Delete" className="danger" onClick={() => remove(i)}>
                  ✕
                </button>
              </span>
            </div>
            {open === i && (
              <div className="item-body">
                <ObjectFields schema={schema} value={isObj(item) ? item : {}} onChange={(v) => onChange(value.map((x, k) => (k === i ? v : x)))} />
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

function StringList({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  return (
    <div className="strings">
      {value.map((s, i) => (
        <div key={i} className="string-row">
          <input value={s} onChange={(e) => onChange(value.map((x, k) => (k === i ? e.target.value : x)))} />
          <button type="button" className="danger" onClick={() => onChange(value.filter((_, k) => k !== i))}>
            ✕
          </button>
        </div>
      ))}
      <button type="button" className="add small" onClick={() => onChange([...value, ""])}>
        + Add line
      </button>
    </div>
  );
}

/** Key/value editor for open-ended maps (links, overrides). true/false and [..]/{..} JSON are parsed. */
function RecordEditor({ label, value, onChange }: { label: React.ReactNode; value: Obj; onChange: (v: Obj) => void }) {
  const entries = Object.entries(value);
  const show = (v: unknown) => (typeof v === "string" ? v : JSON.stringify(v));
  const parseVal = (s: string): unknown => {
    if (s === "true" || s === "false") return s === "true";
    if (/^[[{]/.test(s.trim())) {
      try {
        return JSON.parse(s);
      } catch {
        return s;
      }
    }
    return s;
  };
  const setAt = (i: number, k: string, v: unknown) => onChange(Object.fromEntries(entries.map((e, j) => (j === i ? [k, v] : e))));
  return (
    <div className="field wide">
      {label}
      <div className="record">
        {entries.map(([k, v], i) => (
          <div key={i} className="record-row">
            <input className="key" value={k} onChange={(e) => setAt(i, e.target.value, v)} />
            <input value={show(v)} onChange={(e) => setAt(i, k, parseVal(e.target.value))} />
            <button type="button" className="danger" onClick={() => onChange(Object.fromEntries(entries.filter((_, j) => j !== i)))}>
              ✕
            </button>
          </div>
        ))}
        <button type="button" className="add small" onClick={() => onChange({ ...value, [entries.length ? `key${entries.length + 1}` : "key"]: "" })}>
          + Add
        </button>
      </div>
    </div>
  );
}
