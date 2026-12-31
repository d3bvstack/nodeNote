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

function indexProjectNodesByTitle(
  graph: WikiLinkSyncContext,
): Map<string, GraphNode> {
  const existingByTitle = new Map<string, GraphNode>();
  for (const node of graph.nodes) {
    if (node.projectId !== graph.project.id) continue;
    const title = node.title.trim();
    if (!existingByTitle.has(title)) existingByTitle.set(title, node);
  }
  return existingByTitle;
}

function partitionTitles(
  titles: readonly string[],
  existingByTitle: ReadonlyMap<string, GraphNode>,
): { resolvedTitles: string[]; unresolvedTitles: string[] } {
  const resolvedTitles: string[] = [];
  const unresolvedTitles: string[] = [];
  for (const title of titles) {
    if (existingByTitle.has(title)) resolvedTitles.push(title);
    else unresolvedTitles.push(title);
  }
  return { resolvedTitles, unresolvedTitles };
}

function normalizedConfirmedTitles(
  confirmedTitles: readonly string[] | undefined,
): Set<string> {
  const confirmed = new Set<string>();
  for (const title of confirmedTitles ?? []) {
    const trimmed = title.trim();
    if (trimmed.length > 0) confirmed.add(trimmed);
  }
  return confirmed;
}

function createConfirmedNodes(
  graph: WikiLinkSyncContext,
  unresolvedTitles: readonly string[],
  confirmed: ReadonlySet<string>,
): { newNodes: GraphNode[]; confirmedByTitle: Map<string, GraphNode> } {
  const newNodes: GraphNode[] = [];
  const confirmedByTitle = new Map<string, GraphNode>();
  for (const title of unresolvedTitles) {
    if (!confirmed.has(title)) continue;
    const node = createGraphNode(graph.project.id, { title });
    newNodes.push(node);
    confirmedByTitle.set(title, node);
  }
  return { newNodes, confirmedByTitle };
}

function linkedMentionTargetIds(
  graph: WikiLinkSyncContext,
  sourceNodeId: string,
): Set<string> {
  return new Set(
    graph.edges
      .filter(
        (edge) =>
          edge.sourceId === sourceNodeId &&
          edge.typeId === MENTIONS_EDGE_TYPE_ID,
      )
      .map((edge) => edge.targetId),
  );
}

function targetNodeForTitle(
  title: string,
  existingByTitle: ReadonlyMap<string, GraphNode>,
  confirmedByTitle: ReadonlyMap<string, GraphNode>,
): GraphNode | undefined {
  return existingByTitle.get(title) ?? confirmedByTitle.get(title);
}

function planNewMentionEdges(
  graphWithNewNodes: WikiLinkSyncContext,
  sourceNodeId: string,
  titles: readonly string[],
  existingByTitle: ReadonlyMap<string, GraphNode>,
  confirmedByTitle: ReadonlyMap<string, GraphNode>,
): GraphEdge[] {
  const linkedTargets = linkedMentionTargetIds(graphWithNewNodes, sourceNodeId);
  const newEdges: GraphEdge[] = [];
  for (const title of titles) {
    const target = targetNodeForTitle(title, existingByTitle, confirmedByTitle);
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
  return newEdges;
}

export function planWikiLinkSync(
  graph: WikiLinkSyncContext,
  sourceNodeId: string,
  bodyMarkdown: string,
  options: { confirmedTitles?: readonly string[] } = {},
): WikiLinkPlan {
  const titles = extractWikiLinkTitles(bodyMarkdown);
  const existingByTitle = indexProjectNodesByTitle(graph);
  const { resolvedTitles, unresolvedTitles } = partitionTitles(
    titles,
    existingByTitle,
  );
  const confirmed = normalizedConfirmedTitles(options.confirmedTitles);
  const { newNodes, confirmedByTitle } = createConfirmedNodes(
    graph,
    unresolvedTitles,
    confirmed,
  );

  // CreateGraphEdge validates against the graph containing newly confirmed Nodes.
  const graphWithNewNodes: WikiLinkSyncContext = {
    ...graph,
    nodes: [...graph.nodes, ...newNodes],
  };

  const newEdges = planNewMentionEdges(
    graphWithNewNodes,
    sourceNodeId,
    titles,
    existingByTitle,
    confirmedByTitle,
  );

  return { titles, resolvedTitles, unresolvedTitles, newNodes, newEdges };
}
