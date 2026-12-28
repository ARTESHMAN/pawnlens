export interface VariationNode {
  id: string;
  fen: string;
  san: string;
  uci: string;
  from: string;
  to: string;
  parentId: string | null;
  childrenIds: string[];
  comment?: string;
}

export interface VariationTree {
  rootId: string;
  nodes: Record<string, VariationNode>;
}

let nodeSeq = 1;

export function createVariationTree(rootFen: string): VariationTree {
  const rootId = 'root';
  return {
    rootId,
    nodes: {
      [rootId]: {
        id: rootId,
        fen: rootFen,
        san: '',
        uci: '',
        from: '',
        to: '',
        parentId: null,
        childrenIds: [],
      },
    },
  };
}

/**
 * Adds a child move under `parentId` (or returns the existing child node if the same UCI already exists).
 */
export function addVariationMove(
  tree: VariationTree,
  parentId: string,
  move: { fen: string; san: string; uci: string; from: string; to: string; comment?: string },
): { tree: VariationTree; nodeId: string } {
  const parent = tree.nodes[parentId];
  if (!parent) {
    return { tree, nodeId: tree.rootId };
  }
  const existingId = parent.childrenIds.find((cid) => tree.nodes[cid]?.uci === move.uci);
  if (existingId) {
    return { tree, nodeId: existingId };
  }
  const nodeId = `v_${nodeSeq++}_${move.uci}`;
  const newNode: VariationNode = {
    id: nodeId,
    fen: move.fen,
    san: move.san,
    uci: move.uci,
    from: move.from,
    to: move.to,
    parentId,
    childrenIds: [],
    comment: move.comment,
  };
  return {
    nodeId,
    tree: {
      rootId: tree.rootId,
      nodes: {
        ...tree.nodes,
        [parentId]: {
          ...parent,
          childrenIds: [...parent.childrenIds, nodeId],
        },
        [nodeId]: newNode,
      },
    },
  };
}

/**
 * Returns the sequence of nodes from root (exclusive) down to `nodeId` (inclusive).
 */
export function getVariationPath(tree: VariationTree, nodeId: string): VariationNode[] {
  const path: VariationNode[] = [];
  let cursor: VariationNode | undefined = tree.nodes[nodeId];
  while (cursor && cursor.parentId !== null) {
    path.push(cursor);
    cursor = tree.nodes[cursor.parentId];
  }
  return path.reverse();
}

/**
 * Promotes a sibling branch to be the first (main) variation under its parent.
 */
export function promoteVariation(tree: VariationTree, nodeId: string): VariationTree {
  const node = tree.nodes[nodeId];
  if (!node || !node.parentId) return tree;
  const parent = tree.nodes[node.parentId];
  if (!parent || parent.childrenIds[0] === nodeId) return tree;
  const nextChildren = [nodeId, ...parent.childrenIds.filter((id) => id !== nodeId)];
  return {
    rootId: tree.rootId,
    nodes: {
      ...tree.nodes,
      [parent.id]: { ...parent, childrenIds: nextChildren },
    },
  };
}

/**
 * Recursively deletes a variation branch starting at `nodeId` (root cannot be deleted).
 */
export function deleteVariationBranch(tree: VariationTree, nodeId: string): VariationTree {
  if (nodeId === tree.rootId) return tree;
  const target = tree.nodes[nodeId];
  if (!target || !target.parentId) return tree;

  const toDelete = new Set<string>();
  const collect = (id: string) => {
    const n = tree.nodes[id];
    if (!n) return;
    toDelete.add(id);
    for (const cid of n.childrenIds) collect(cid);
  };
  collect(nodeId);

  const nextNodes: Record<string, VariationNode> = {};
  for (const [id, n] of Object.entries(tree.nodes)) {
    if (toDelete.has(id)) continue;
    nextNodes[id] =
      id === target.parentId
        ? { ...n, childrenIds: n.childrenIds.filter((cid) => cid !== nodeId) }
        : n;
  }

  return { rootId: tree.rootId, nodes: nextNodes };
}
