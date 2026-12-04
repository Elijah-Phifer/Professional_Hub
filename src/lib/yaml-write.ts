import { parseDocument, isMap, isSeq, isScalar, isPair, Document, YAMLMap, YAMLSeq, type Node, type Pair } from "yaml";
import { isDeepStrictEqual } from "node:util";

/**
 * Write `value` into an existing hand-formatted YAML file, changing as little text as possible.
 *
 * The file is split into top-level blocks (list items, or map keys), each with the comment lines
 * directly above it. A block whose value is unchanged is copied byte for byte (even when the list
 * was reordered); a changed block is re-serialized from its original node, so comments inside it
 * and inline `{ ... }` styles survive; new blocks are serialized fresh. Header and trailing
 * comments are kept.
 */
export function updateYaml(source: string, value: unknown): string {
  const doc = parseDocument(source);
  const root = doc.contents;
  const seqRoot = isSeq(root) && Array.isArray(value) && root.items.length > 0;
  const mapRoot = isMap(root) && isPlainObject(value) && root.items.length > 0;
  if (!source.trim() || !(seqRoot || mapRoot)) {
    // Empty or unusual file: rebuild the content, keeping the document's header comments.
    // An empty `[]` / `{}` becomes a normal block list/map rather than staying inline.
    const empty = (isSeq(root) || isMap(root)) && root.items.length === 0;
    const next = empty ? (doc.createNode(value) as Node) : syncNode(doc, root as Node | null, value);
    if (empty && root && "commentBefore" in root && root.commentBefore) next.commentBefore = root.commentBefore;
    doc.contents = next as typeof doc.contents;
    return doc.toString({ lineWidth: 0 });
  }

  const blocks = splitBlocks(source, root as YAMLSeq | YAMLMap);
  // Spacing after a block: its own, or (for new blocks) the file's usual spacing between entries.
  const spacing = (b: Block) => (/\n[ \t]*\n\s*$/.test(b.text) ? "\n\n" : "\n");
  const usual = blocks.length > 1 ? spacing(blocks[0]!) : "\n";
  // The original last block ends at the file's tail, so it has no spacing of its own.
  const trail = (b: Block) => (b === blocks.at(-1) ? usual : spacing(b));
  const used = new Set<number>();
  const out: { body: string; after: string }[] = [];
  const keep = (b: Block) => out.push({ body: b.text.trimEnd(), after: trail(b) });

  const emitChanged = (b: Block | undefined, v: unknown, key?: string) => {
    const lead = b?.lead ?? "";
    if (seqRoot) {
      const node = b ? syncNode(doc, b.node as Node, v) : (doc.createNode(v) as Node);
      if (node && "commentBefore" in node) Object.assign(node, { commentBefore: undefined, spaceBefore: false });
      const tmp = new YAMLSeq();
      tmp.items.push(node);
      out.push({ body: lead + serialize(doc, tmp).trim(), after: b ? trail(b) : usual });
    } else {
      const pair = b ? (b.node as Pair) : doc.createPair(key!, v);
      if (b) pair.value = syncNode(doc, (pair.value as Node) ?? null, v);
      if (isScalar(pair.key)) Object.assign(pair.key, { commentBefore: undefined, spaceBefore: false });
      const tmp = new YAMLMap();
      tmp.items.push(pair as Pair<unknown, unknown>);
      out.push({ body: lead + serialize(doc, tmp).trim(), after: b ? trail(b) : usual });
    }
  };

  if (seqRoot) {
    const values = value as unknown[];
    // Pass 1: untouched items (possibly moved) claim their original block first, so an insert or
    // reorder never causes neighbours to be matched by position and re-serialized.
    const exact = values.map((v) => {
      const j = blocks.findIndex((b, k) => !used.has(k) && isDeepStrictEqual(b.json, v));
      if (j >= 0) used.add(j);
      return j;
    });
    // Pass 2: edited items reuse a block matched by id, else the unused block at the same position.
    const match = values.map((v, i) => {
      if (exact[i]! >= 0) return exact[i]!;
      const id = isPlainObject(v) ? v.id : undefined;
      let j = id !== undefined ? blocks.findIndex((b, k) => !used.has(k) && isPlainObject(b.json) && b.json.id === id) : -1;
      if (j < 0 && i < blocks.length && !used.has(i) && !values.some((x, n) => n !== i && exact[n] === i)) j = i;
      if (j >= 0) used.add(j);
      return j;
    });
    values.forEach((v, i) => {
      const j = match[i]!;
      if (exact[i]! >= 0) keep(blocks[j]!);
      else emitChanged(j >= 0 ? blocks[j] : undefined, v);
    });
  } else {
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const j = blocks.findIndex((b) => b.key === k);
      if (j >= 0 && isDeepStrictEqual(blocks[j]!.json, v)) keep(blocks[j]!);
      else emitChanged(j >= 0 ? blocks[j] : undefined, v, k);
    }
  }

  const last = blocks[blocks.length - 1]!;
  const middle = out.map((o, i) => o.body + (i < out.length - 1 ? o.after : "\n")).join("");
  return blocks[0]!.prefix + middle + source.slice(last.end).replace(/^\s*\n/, "");
}

interface Block {
  key?: string;
  node: unknown;
  json: unknown;
  /** Comment lines directly above the block (part of `text`). */
  lead: string;
  text: string;
  end: number;
  prefix: string;
}

function splitBlocks(source: string, root: YAMLSeq | YAMLMap): Block[] {
  const lineStart = (pos: number) => source.lastIndexOf("\n", pos - 1) + 1;
  const items = root.items as unknown[];
  const starts: number[] = [];
  const ends: number[] = [];
  const leads: number[] = [];

  for (const item of items) {
    const anchor = isPair(item) ? (item.key as Node) : (item as Node);
    const valueNode = isPair(item) ? ((item.value as Node) ?? (item.key as Node)) : (item as Node);
    let start = lineStart(anchor.range![0]);
    const bodyStart = start;
    // Pull in contiguous comment lines directly above (stop at a blank line).
    while (start > 0) {
      const prev = lineStart(start - 1);
      if (!source.slice(prev, start).trim().startsWith("#")) break;
      start = prev;
    }
    starts.push(start);
    leads.push(bodyStart);
    ends.push(valueNode.range![2]);
  }

  return items.map((item, i) => {
    const end = i + 1 < items.length ? starts[i + 1]! : ends[i]!;
    return {
      key: isPair(item) ? String(isScalar(item.key) ? item.key.value : item.key) : undefined,
      node: item,
      json: isPair(item) ? (item.value as Node | null)?.toJSON() ?? null : (item as Node).toJSON(),
      lead: source.slice(starts[i]!, leads[i]!),
      text: source.slice(starts[i]!, end),
      end: ends[items.length - 1]!,
      prefix: source.slice(0, starts[0]!),
    };
  });
}

const isPlainObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const keyOf = (k: unknown) => (isScalar(k) ? String(k.value) : String(k));

function serialize(doc: Document, node: unknown): string {
  const d = new Document(null, { version: doc.directives?.yaml.version ?? "1.2" });
  d.contents = node as Document["contents"];
  return d.toString({ lineWidth: 0 });
}

/** Update `node` in place to hold `value`, keeping comments and styles of the parts that remain. */
function syncNode(doc: Document, node: Node | null, value: unknown): Node {
  if (Array.isArray(value)) {
    if (!isSeq(node)) return doc.createNode(value) as Node;
    const items = node.items as Node[];
    const flowSibling = items.find((n) => (isMap(n) || isSeq(n)) && n.flow);
    value.forEach((v, i) => {
      if (i < items.length) items[i] = syncNode(doc, items[i] ?? null, v);
      else {
        const created = doc.createNode(v) as Node;
        if (flowSibling && (isMap(created) || isSeq(created))) created.flow = true;
        items.push(created);
      }
    });
    items.length = value.length;
    return node;
  }
  if (isPlainObject(value)) {
    if (!isMap(node)) return doc.createNode(value) as Node;
    for (const pair of [...node.items]) if (!(keyOf(pair.key) in value)) node.delete(pair.key);
    for (const [k, v] of Object.entries(value)) {
      const pair = node.items.find((p) => keyOf(p.key) === k);
      if (pair) pair.value = syncNode(doc, (pair.value as Node) ?? null, v);
      else node.add(doc.createPair(k, v));
    }
    return node;
  }
  if (isScalar(node)) {
    if (node.value !== value) {
      node.value = value;
      if (typeof value !== "string") node.type = undefined;
    }
    return node;
  }
  return doc.createNode(value) as Node;
}
