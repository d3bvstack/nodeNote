import type { GraphEdge, GraphNode } from "./contracts";
import { createGraphEdge, type EdgeGraphContext } from "./edges";
import { createGraphNode } from "./nodes";

export const MENTIONS_EDGE_TYPE_ID = "mentions";

// Reject nested brackets and newlines inside [[...]]; titles are trimmed.
const WIKI_LINK_PATTERN = /(?<!\[)\[\[([^[\]\r\n]*)\]\](?!\])/g;

export function extractWikiLinkTitles(bodyMarkdown: string): string[] {
  const titles: string[] = [];
  const seen = new Set<string>();
  for (const match of bodyMarkdown.matchAll(WIKI_LINK_PATTERN)) {
    const title = match[1].trim();
    if (title.length === 0 || seen.has(title)) continue;
    seen.add(title);
    titles.push(title);
  }
  return titles;
}

export interface WikiLinkPlan {
  titles: string[];
  resolvedTitles: string[];
  unresolvedTitles: string[];
  newNodes: GraphNode[];
  newEdges: GraphEdge[];
}

export interface WikiLinkSyncContext extends EdgeGraphContext {
  nodes: GraphNode[];
}

export function planWikiLinkSync(
  graph: WikiLinkSyncContext,
  sourceNodeId: string,
  bodyMarkdown: string,
  options: { confirmedTitles?: readonly string[] } = {},
): WikiLinkPlan {
  const titles = extractWikiLinkTitles(bodyMarkdown);
  const existingByTitle = new Map<string, GraphNode>();
  for (const node of graph.nodes) {
    if (node.projectId !== graph.project.id) continue;
    const title = node.title.trim();
    if (!existingByTitle.has(title)) existingByTitle.set(title, node);
  }

  const resolvedTitles: string[] = [];
  const unresolvedTitles: string[] = [];
  for (const title of titles) {
    if (existingByTitle.has(title)) resolvedTitles.push(title);
    else unresolvedTitles.push(title);
  }

  const confirmed = new Set<string>();
  for (const title of options.confirmedTitles ?? []) {
    const trimmed = title.trim();
    if (trimmed.length > 0) confirmed.add(trimmed);
  }

  const newNodes: GraphNode[] = [];
  const confirmedByTitle = new Map<string, GraphNode>();
  for (const title of unresolvedTitles) {
    if (!confirmed.has(title)) continue;
    const node = createGraphNode(graph.project.id, { title });
    newNodes.push(node);
    confirmedByTitle.set(title, node);
  }

  // CreateGraphEdge validates against the graph containing newly confirmed Nodes.
  const graphWithNewNodes: WikiLinkSyncContext = {
    ...graph,
    nodes: [...graph.nodes, ...newNodes],
  };

  const linkedTargets = new Set(
    graph.edges
      .filter(
        (edge) =>
          edge.sourceId === sourceNodeId &&
          edge.typeId === MENTIONS_EDGE_TYPE_ID,
      )
      .map((edge) => edge.targetId),
  );

  const newEdges: GraphEdge[] = [];
  for (const title of titles) {
    const target = existingByTitle.get(title) ?? confirmedByTitle.get(title);
    if (!target || target.id === sourceNodeId || linkedTargets.has(target.id)) {
      continue;
    }
    newEdges.push(
      createGraphEdge(graphWithNewNodes, {
        sourceId: sourceNodeId,
        targetId: target.id,
        typeId: MENTIONS_EDGE_TYPE_ID,
      }),
    );
    linkedTargets.add(target.id);
  }

  return { titles, resolvedTitles, unresolvedTitles, newNodes, newEdges };
}
