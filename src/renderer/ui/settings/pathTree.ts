/**
 * Pure path tree for the settings Map: puts each place under the folders of its path.
 * Kept apart from the DOM code so it can be tested alone.
 */

/** A node of the map: a folder on the way to the places, or a place itself (the place's own folder is a node too) */
export interface TreeNode<P extends { path: string }> {
  segment: string;
  key: string;
  place?: P;
  children: TreeNode<P>[];
}

/**
 * Puts each place under the folders of its path, from the drive root: a folder on the way is one row
 * shared by all places below it. Places without a path are returned apart (loose).
 * The single chain from a drive root down to its first branch (or first place) is dropped: the tree
 * starts there, and that first row carries its full path as its name. Every level below stays.
 */
export function buildPathTree<P extends { path: string }>(items: ReadonlyArray<P>): { roots: TreeNode<P>[]; loose: P[] } {
  const roots: TreeNode<P>[] = [];
  const loose: P[] = [];
  for (const place of items) {
    const parts = place.path.split(/[\\/]+/).filter(Boolean);
    if (parts.length === 0) {
      loose.push(place);
      continue;
    }
    let level = roots;
    let last: TreeNode<P> | undefined;
    let key = '';
    for (const part of parts) {
      key = key ? `${key}\\${part}` : part;
      let node = level.find((n) => n.key === key);
      if (!node) {
        node = { segment: level === roots ? `${part}\\` : part, key, children: [] };
        level.push(node);
      }
      last = node;
      level = node.children;
    }
    if (last) last.place = place;
  }
  return { roots: roots.map(trimLeadingChain), loose };
}

/** Walks down a chain of single, place-less folders and returns the first node that branches or holds a place */
function trimLeadingChain<P extends { path: string }>(root: TreeNode<P>): TreeNode<P> {
  let node = root;
  while (!node.place && node.children.length === 1) node = node.children[0];
  if (node === root) return root;
  return { ...node, segment: node.key };
}
