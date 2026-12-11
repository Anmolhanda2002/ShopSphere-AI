/** Flattens the category tree into [{ _id, name, depth, label, ... }] for selects. */
export function flattenTree(nodes = [], depth = 0, out = []) {
  for (const n of nodes) {
    out.push({ ...n, depth, label: `${'— '.repeat(depth)}${n.name}` });
    if (n.children?.length) flattenTree(n.children, depth + 1, out);
  }
  return out;
}
