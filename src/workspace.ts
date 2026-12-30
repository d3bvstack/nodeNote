import type {
  Project,
  ProjectExportFile,
  ProjectGraph,
} from "./contracts";
import { SEEDED_EDGE_TYPES } from "./contracts";
import {
  applyNodeEdit,
  applyNodeMove,
  canRedoNodeHistory,
  canUndoNodeHistory,
  cloneNodes,
  createGraphNode,
  createNodeHistory,
  editableFieldsOf,
  nodeFieldsEqual,
  pushNodeHistory,
  redoNodeHistory,
  undoNodeHistory,
  type NodeCreateFields,
  type NodeEditFields,
  type NodeHistory,
} from "./nodes";
import {
  applyEdgeEdit,
  applyEdgeTypeEdit,
  canRedoEdgeHistory,
  canUndoEdgeHistory,
  createEdgeHistory,
  createEdgeType as createEdgeTypeDef,
  createGraphEdge,
  deleteEdgeType as removeEdgeTypeDef,
  edgeFieldsEqual,
  edgeSliceOf,
  editableFieldsOfEdge,
  pushEdgeHistory,
  redoEdgeHistory,
  reverseEdge as reverseGraphEdge,
  undoEdgeHistory,
  type EdgeCreateFields,
  type EdgeEditFields,
  type EdgeHistory,
  type EdgeSlice,
  type EdgeTypeCreateFields,
  type EdgeTypeEditFields,
} from "./edges";
import {
  deleteProject,
  exportProject,
  importProject,
  listProjects,
  loadProject,
  saveProject,
} from "./store";
import { planWikiLinkSync, type WikiLinkPlan } from "./wiki-links";

export interface WorkspaceAlert {
  kind: "error" | "status";
  message: string;
}

export interface WorkspaceState {
  projects: Project[];
  activeProjectId: string | null;
  activeGraph: ProjectGraph | null;
  alert: WorkspaceAlert | null;
  pendingImport: ProjectExportFile | null;
  pendingDeleteId: string | null;
  canUndo: boolean;
  canRedo: boolean;
  canUndoEdges: boolean;
  canRedoEdges: boolean;
}

export type WorkspaceListener = (state: WorkspaceState) => void;

export interface Workspace {
  getState(): WorkspaceState;
  subscribe(listener: WorkspaceListener): () => void;
  init(): Promise<void>;
  createProject(name?: string): Promise<void>;
  switchProject(id: string): Promise<void>;
  requestDelete(id: string): Promise<void>;
  confirmDelete(): Promise<void>;
  cancelDelete(): void;
  exportActiveProject(): Promise<ProjectExportFile | null>;
  importJsonText(text: string): Promise<void>;
  confirmImport(): Promise<void>;
  cancelImport(): void;
  dismissAlert(): void;
  createNode(fields?: NodeCreateFields): Promise<string | null>;
  updateNode(
    id: string,
    fields: NodeEditFields,
    confirmedTitles?: readonly string[],
  ): Promise<boolean>;
  moveNode(id: string, x: number, y: number): Promise<boolean>;
  undoNodeChange(): Promise<void>;
  redoNodeChange(): Promise<void>;
  createEdge(fields: EdgeCreateFields): Promise<string | null>;
  updateEdge(id: string, fields: EdgeEditFields): Promise<boolean>;
  deleteEdge(id: string): Promise<boolean>;
  reverseEdge(id: string): Promise<boolean>;
  createEdgeType(fields: EdgeTypeCreateFields): Promise<string | null>;
  updateEdgeType(typeId: string, fields: EdgeTypeEditFields): Promise<boolean>;
  deleteEdgeType(typeId: string): Promise<boolean>;
  undoEdgeChange(): Promise<void>;
  redoEdgeChange(): Promise<void>;
}

const ACTIVE_PROJECT_KEY = "node-graph:active-project-id";

function readActiveId(): string | null {
  try {
    const value = localStorage.getItem(ACTIVE_PROJECT_KEY);
    return value && value.length > 0 ? value : null;
  } catch {
    return null;
  }
}

function writeActiveId(id: string | null): void {
  try {
    if (id) {
      localStorage.setItem(ACTIVE_PROJECT_KEY, id);
    } else {
      localStorage.removeItem(ACTIVE_PROJECT_KEY);
    }
  } catch {
    // Storage unavailable; workspace still functions for this session.
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function hasBasicImportShape(
  value: unknown,
): value is { format: "node-graph/project"; formatVersion: 1; graph: { project: { id: string } } } {
  if (!isRecord(value)) return false;
  if (value.format !== "node-graph/project") return false;
  if (value.formatVersion !== 1) return false;
  if (!isRecord(value.graph) || !isRecord(value.graph.project)) return false;
  return typeof value.graph.project.id === "string" && value.graph.project.id.length > 0;
}

function defaultProjectName(id: string): string {
  return `Project ${id.slice(0, 8)}`;
}

export function createWorkspace(): Workspace {
  let state: WorkspaceState = {
    projects: [],
    activeProjectId: null,
    activeGraph: null,
    alert: null,
    pendingImport: null,
    pendingDeleteId: null,
    canUndo: false,
    canRedo: false,
    canUndoEdges: false,
    canRedoEdges: false,
  };
  let nodeHistory: NodeHistory = createNodeHistory();
  let nodeHistoryGeneration = 0;
  let edgeHistory: EdgeHistory = createEdgeHistory();
  let edgeHistoryGeneration = 0;
  let nodeCommitChain: Promise<unknown> = Promise.resolve();
  const listeners = new Set<WorkspaceListener>();

  function emit(): void {
    for (const listener of listeners) listener(state);
  }

  function setState(patch: Partial<WorkspaceState>): void {
    state = { ...state, ...patch };
    emit();
  }

  function setError(message: string): void {
    setState({ alert: { kind: "error", message } });
  }

  // Resets both histories: every project switch/create/import/delete path
  // funnels through here, and Edge history must not leak across Projects.
  function resetNodeHistory(): void {
    nodeHistory = createNodeHistory();
    nodeHistoryGeneration += 1;
    edgeHistory = createEdgeHistory();
    edgeHistoryGeneration += 1;
  }

  function enqueueNodeCommit<T>(task: () => Promise<T>): Promise<T> {
    const result = nodeCommitChain.then(task, task);
    nodeCommitChain = result.then(
      () => undefined,
      () => undefined,
    );
    return result;
  }

  function isStaleQueuedCommit(projectId: string | null, generation: number): boolean {
    return state.activeProjectId !== projectId || nodeHistoryGeneration !== generation;
  }

  function nodeHistoryFlags(): { canUndo: boolean; canRedo: boolean } {
    return {
      canUndo: canUndoNodeHistory(nodeHistory),
      canRedo: canRedoNodeHistory(nodeHistory),
    };
  }

  function edgeHistoryFlags(): { canUndoEdges: boolean; canRedoEdges: boolean } {
    return {
      canUndoEdges: canUndoEdgeHistory(edgeHistory),
      canRedoEdges: canRedoEdgeHistory(edgeHistory),
    };
  }

  function isStaleEdgeCommit(projectId: string | null, generation: number): boolean {
    return state.activeProjectId !== projectId || edgeHistoryGeneration !== generation;
  }

  function edgeError(err: unknown): string {
    return err instanceof Error ? err.message : "Edge change could not be saved.";
  }

  async function loadIfPresent(id: string): Promise<ProjectGraph | null> {
    try {
      return await loadProject(id);
    } catch {
      return null;
    }
  }

  async function init(): Promise<void> {
    const projects = await listProjects();
    const storedId = readActiveId();
    let activeGraph: ProjectGraph | null = null;
    let activeProjectId: string | null = null;

    if (storedId) {
      activeGraph = await loadIfPresent(storedId);
      if (activeGraph) {
        activeProjectId = storedId;
      } else {
        writeActiveId(null);
      }
    }

    if (!activeGraph && projects.length > 0) {
      const fallback = await loadIfPresent(projects[0].id);
      if (fallback) {
        activeGraph = fallback;
        activeProjectId = projects[0].id;
        writeActiveId(activeProjectId);
      }
    }

    resetNodeHistory();
    setState({
      projects,
      activeProjectId,
      activeGraph,
      alert: null,
      pendingImport: null,
      pendingDeleteId: null,
      canUndo: false,
      canRedo: false,
      canUndoEdges: false,
      canRedoEdges: false,
    });
  }

  async function createProject(name?: string): Promise<void> {
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const trimmed = name?.trim();
    const graph: ProjectGraph = {
      project: {
        id,
        name: trimmed && trimmed.length > 0 ? trimmed : defaultProjectName(id),
        createdAt: now,
        updatedAt: now,
      },
      nodes: [],
      edges: [],
      edgeTypes: [...SEEDED_EDGE_TYPES],
      frames: [],
    };
    await saveProject(graph);
    const projects = await listProjects();
    writeActiveId(id);
    resetNodeHistory();
    setState({
      projects,
      activeProjectId: id,
      activeGraph: graph,
      pendingDeleteId: null,
      pendingImport: null,
      canUndo: false,
      canRedo: false,
      canUndoEdges: false,
      canRedoEdges: false,
      alert: { kind: "status", message: `Created project "${graph.project.name}".` },
    });
  }

  async function switchProject(id: string): Promise<void> {
    const graph = await loadProject(id);
    if (!graph) {
      setError("Project not found.");
      return;
    }
    writeActiveId(id);
    resetNodeHistory();
    setState({
      activeProjectId: id,
      activeGraph: graph,
      pendingDeleteId: null,
      pendingImport: null,
      alert: null,
      canUndo: false,
      canRedo: false,
      canUndoEdges: false,
      canRedoEdges: false,
    });
  }

  async function requestDelete(id: string): Promise<void> {
    const known = state.projects.some((project) => project.id === id);
    if (!known) {
      setError("Project not found.");
      return;
    }
    setState({ pendingDeleteId: id });
  }

  async function confirmDelete(): Promise<void> {
    const id = state.pendingDeleteId;
    if (!id) return;
    await deleteProject(id);
    const projects = await listProjects();
    if (state.activeProjectId === id) {
      if (projects.length > 0) {
        const next = await loadProject(projects[0].id);
        if (next) {
          writeActiveId(next.project.id);
          resetNodeHistory();
          setState({
            projects,
            activeProjectId: next.project.id,
            activeGraph: next,
            pendingDeleteId: null,
            canUndo: false,
            canRedo: false,
            canUndoEdges: false,
            canRedoEdges: false,
            alert: { kind: "status", message: "Project deleted." },
          });
          return;
        }
      }
      writeActiveId(null);
      resetNodeHistory();
      setState({
        projects,
        activeProjectId: null,
        activeGraph: null,
        pendingDeleteId: null,
        canUndo: false,
        canRedo: false,
        canUndoEdges: false,
        canRedoEdges: false,
        alert: { kind: "status", message: "Project deleted." },
      });
      return;
    }
    setState({
      projects,
      pendingDeleteId: null,
      alert: { kind: "status", message: "Project deleted." },
    });
  }

  function cancelDelete(): void {
    if (state.pendingDeleteId === null) return;
    setState({ pendingDeleteId: null });
  }

  async function exportActiveProject(): Promise<ProjectExportFile | null> {
    if (!state.activeProjectId) {
      setError("No active project to export.");
      return null;
    }
    const file = await exportProject(state.activeProjectId);
    if (!file) {
      setError("Active project could not be exported.");
      return null;
    }
    setState({ alert: { kind: "status", message: "Project exported." } });
    return file;
  }

  async function importJsonText(text: string): Promise<void> {
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      setError("Import failed: file is not valid JSON.");
      return;
    }
    if (!hasBasicImportShape(parsed)) {
      setError("Import failed: file format is invalid.");
      return;
    }
    const candidate = parsed as unknown as ProjectExportFile;
    const existing = await loadProject(candidate.graph.project.id);
    if (existing) {
      setState({ pendingImport: candidate });
      return;
    }
    try {
      const imported = await importProject(candidate);
      const projects = await listProjects();
      writeActiveId(imported.project.id);
      resetNodeHistory();
      setState({
        projects,
        activeProjectId: imported.project.id,
        activeGraph: imported,
        pendingImport: null,
        pendingDeleteId: null,
        canUndo: false,
        canRedo: false,
        canUndoEdges: false,
        canRedoEdges: false,
        alert: { kind: "status", message: `Imported project "${imported.project.name}".` },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Invalid project file.";
      setError(`Import failed: ${message}`);
    }
  }

  async function confirmImport(): Promise<void> {
    const pending = state.pendingImport;
    if (!pending) return;
    try {
      const imported = await importProject(pending);
      const projects = await listProjects();
      writeActiveId(imported.project.id);
      resetNodeHistory();
      setState({
        projects,
        activeProjectId: imported.project.id,
        activeGraph: imported,
        pendingImport: null,
        pendingDeleteId: null,
        canUndo: false,
        canRedo: false,
        canUndoEdges: false,
        canRedoEdges: false,
        alert: { kind: "status", message: `Imported project "${imported.project.name}".` },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : "Invalid project file.";
      setState({ pendingImport: null, alert: { kind: "error", message: `Import failed: ${message}` } });
    }
  }

  function cancelImport(): void {
    if (state.pendingImport === null) return;
    setState({ pendingImport: null });
  }

  async function commitNodeChange(
    nextNodes: ProjectGraph["nodes"],
    nextHistory: NodeHistory | null,
    message: string,
    edgeChanges?: { nextEdges: ProjectGraph["edges"]; nextHistory: EdgeHistory },
  ): Promise<boolean> {
    const graph = state.activeGraph;
    if (!graph) return false;
    const projectId = graph.project.id;
    const generation = nodeHistoryGeneration;
    const nextEdges = edgeChanges?.nextEdges ?? graph.edges;
    // Node and Edge histories are separate slices: removing a Node that
    // an Edge still references would orphan that Edge and the store would
    // reject the save with only a generic message. Refuse up front and
    // name the Edge(s) so the author undoes the Edge change first.
    const nextNodeIds = new Set(nextNodes.map((node) => node.id));
    const nextTypeIds = new Set(graph.edgeTypes.map((type) => type.id));
    const orphanedEdges = nextEdges.filter(
      (edge) =>
        !nextNodeIds.has(edge.sourceId) ||
        !nextNodeIds.has(edge.targetId) ||
        !nextTypeIds.has(edge.typeId),
    );
    if (orphanedEdges.length > 0) {
      const ids = orphanedEdges.map((edge) => edge.id).join(", ");
      setError(
        `Node change blocked: it would orphan Edge(s) ${ids}. Undo the Edge change first.`,
      );
      return false;
    }
    const nextGraph: ProjectGraph = {
      ...graph,
      nodes: nextNodes,
      edges: nextEdges,
      project: { ...graph.project, updatedAt: new Date().toISOString() },
    };
    try {
      await saveProject(nextGraph);
    } catch {
      setError("Node change could not be saved.");
      return false;
    }
    if (isStaleQueuedCommit(projectId, generation)) {
      return true;
    }
    if (nextHistory) nodeHistory = nextHistory;
    if (edgeChanges) edgeHistory = edgeChanges.nextHistory;
    setState({
      activeGraph: nextGraph,
      ...nodeHistoryFlags(),
      ...edgeHistoryFlags(),
      alert: { kind: "status", message },
    });
    return true;
  }

  async function createNode(fields?: NodeCreateFields): Promise<string | null> {
    const queuedProjectId = state.activeProjectId;
    const queuedGeneration = nodeHistoryGeneration;
    return enqueueNodeCommit(async () => {
      if (isStaleQueuedCommit(queuedProjectId, queuedGeneration)) return null;
      const graph = state.activeGraph;
      if (!graph) {
        setError("No active project to create a Node in.");
        return null;
      }
      const offset = graph.nodes.length * 24;
      const node = createGraphNode(graph.project.id, fields, { x: offset, y: offset });
      const nextNodes = [...cloneNodes(graph.nodes), node];
      const saved = await commitNodeChange(
        nextNodes,
        pushNodeHistory(nodeHistory, "Create node", graph.nodes, nextNodes),
        `Created node "${node.title}".`,
      );
      return saved ? node.id : null;
    });
  }

  async function updateNode(
    id: string,
    fields: NodeEditFields,
    confirmedTitles?: readonly string[],
  ): Promise<boolean> {
    const queuedProjectId = state.activeProjectId;
    const queuedGeneration = nodeHistoryGeneration;
    return enqueueNodeCommit(async () => {
      if (isStaleQueuedCommit(queuedProjectId, queuedGeneration)) return false;
      const graph = state.activeGraph;
      if (!graph) {
        setError("No active project to edit a Node in.");
        return false;
      }
      const existing = graph.nodes.find((node) => node.id === id);
      if (!existing) {
        setError("Node not found.");
        return false;
      }
      let plan: WikiLinkPlan;
      try {
        plan = planWikiLinkSync(graph, id, fields.bodyMarkdown, { confirmedTitles });
      } catch (err) {
        setError(edgeError(err));
        return false;
      }
      const confirmedNodeTitles = new Set(plan.newNodes.map((node) => node.title));
      const unconfirmed = plan.unresolvedTitles.filter(
        (title) => !confirmedNodeTitles.has(title),
      );
      if (unconfirmed.length > 0) {
        setError(
          `Unresolved [[...]] links: ${unconfirmed.join(", ")}. Confirm creating these Nodes before saving.`,
        );
        return false;
      }
      const nodesChanged =
        !nodeFieldsEqual(editableFieldsOf(existing), fields) || plan.newNodes.length > 0;
      const edgesChanged = plan.newEdges.length > 0;
      if (!nodesChanged && !edgesChanged) {
        return false;
      }
      const updated = applyNodeEdit(existing, fields);
      const baseOffset = graph.nodes.length * 24;
      const newNodes = plan.newNodes.map((node, index) => ({
        ...node,
        x: baseOffset + index * 24,
        y: baseOffset + index * 24,
      }));
      const nextNodes = nodesChanged
        ? [...graph.nodes.map((node) => (node.id === id ? updated : node)), ...newNodes]
        : graph.nodes;
      const nextEdges = edgesChanged ? [...graph.edges, ...plan.newEdges] : graph.edges;
      const edgeChanges =
        edgesChanged
          ? {
              nextEdges,
              nextHistory: pushEdgeHistory(
                edgeHistory,
                "Wiki-link mentions",
                edgeSliceOf(graph),
                { edges: nextEdges, edgeTypes: graph.edgeTypes },
              ),
            }
          : undefined;
      return commitNodeChange(
        nextNodes,
        nodesChanged ? pushNodeHistory(nodeHistory, "Edit node", graph.nodes, nextNodes) : null,
        edgesChanged && !nodesChanged
          ? `Synced mentions for "${existing.title}".`
          : `Saved node "${updated.title}".`,
        edgeChanges,
      );
    });
  }

  async function moveNode(id: string, x: number, y: number): Promise<boolean> {
    const queuedProjectId = state.activeProjectId;
    const queuedGeneration = nodeHistoryGeneration;
    return enqueueNodeCommit(async () => {
      if (isStaleQueuedCommit(queuedProjectId, queuedGeneration)) return false;
      const graph = state.activeGraph;
      if (!graph) {
        setError("No active project to move a Node in.");
        return false;
      }
      if (!Number.isFinite(x) || !Number.isFinite(y)) {
        setError("Node position must be a finite number.");
        return false;
      }
      const existing = graph.nodes.find((node) => node.id === id);
      if (!existing) {
        setError("Node not found.");
        return false;
      }
      if (existing.x === x && existing.y === y) {
        return false;
      }
      const moved = applyNodeMove(existing, x, y);
      const nextNodes = graph.nodes.map((node) => (node.id === id ? moved : node));
      return commitNodeChange(
        nextNodes,
        pushNodeHistory(nodeHistory, "Move node", graph.nodes, nextNodes),
        `Moved node "${moved.title}".`,
      );
    });
  }

  async function undoNodeChange(): Promise<void> {
    const queuedProjectId = state.activeProjectId;
    const queuedGeneration = nodeHistoryGeneration;
    await enqueueNodeCommit(async () => {
      if (isStaleQueuedCommit(queuedProjectId, queuedGeneration)) return;
      const result = undoNodeHistory(nodeHistory);
      if (!result) return;
      await commitNodeChange(result.nodes, result.history, `Undo: ${result.label}.`);
    });
  }

  async function redoNodeChange(): Promise<void> {
    const queuedProjectId = state.activeProjectId;
    const queuedGeneration = nodeHistoryGeneration;
    await enqueueNodeCommit(async () => {
      if (isStaleQueuedCommit(queuedProjectId, queuedGeneration)) return;
      const result = redoNodeHistory(nodeHistory);
      if (!result) return;
      await commitNodeChange(result.nodes, result.history, `Redo: ${result.label}.`);
    });
  }

  // Edge commits ride the same serialized queue as Node commits so a
  // queued Node save and Edge save can never overwrite each other with a
  // stale graph snapshot.
  async function commitEdgeChange(
    nextSlice: EdgeSlice,
    nextHistory: EdgeHistory,
    message: string,
  ): Promise<boolean> {
    const graph = state.activeGraph;
    if (!graph) return false;
    const projectId = graph.project.id;
    const generation = edgeHistoryGeneration;
    // Symmetric guard for Edge undo/redo: a restored slice must not
    // reference a Node that no longer exists (or a deleted Edge type).
    const nodeIds = new Set(graph.nodes.map((node) => node.id));
    const typeIds = new Set(nextSlice.edgeTypes.map((type) => type.id));
    const orphanedEdges = nextSlice.edges.filter(
      (edge) =>
        !nodeIds.has(edge.sourceId) || !nodeIds.has(edge.targetId) || !typeIds.has(edge.typeId),
    );
    if (orphanedEdges.length > 0) {
      const ids = orphanedEdges.map((edge) => edge.id).join(", ");
      const missingNodeIds = new Set(
        orphanedEdges.flatMap((edge) =>
          [edge.sourceId, edge.targetId].filter((id) => !nodeIds.has(id)),
        ),
      );
      const missingTypeIds = new Set(
        orphanedEdges.map((edge) => edge.typeId).filter((id) => !typeIds.has(id)),
      );
      // Direction-accurate instruction: a missing Node removed by a Node
      // Undo sits in the Node redo stack, so Redo (not Undo) restores it.
      const redoRestores = [...missingNodeIds].some((id) =>
        nodeHistory.future.some((entry) => entry.after.some((node) => node.id === id)),
      );
      const instruction =
        missingNodeIds.size > 0 && missingTypeIds.size === 0
          ? redoRestores
            ? "Redo the Node change first."
            : "Restore the missing Node first; if that is no longer possible, this Edge history entry cannot be applied."
          : missingTypeIds.size > 0 && missingNodeIds.size === 0
            ? "Restore the missing Edge type first; if that is no longer possible, this Edge history entry cannot be applied."
            : "Restore the missing Node or Edge type first; if that is no longer possible, this Edge history entry cannot be applied.";
      setError(`Edge change blocked: Edge(s) ${ids} reference a missing Node or Edge type. ${instruction}`);
      return false;
    }
    const nextGraph: ProjectGraph = {
      ...graph,
      edges: nextSlice.edges,
      edgeTypes: nextSlice.edgeTypes,
      project: { ...graph.project, updatedAt: new Date().toISOString() },
    };
    try {
      await saveProject(nextGraph);
    } catch {
      setError("Edge change could not be saved.");
      return false;
    }
    if (isStaleEdgeCommit(projectId, generation)) {
      return true;
    }
    edgeHistory = nextHistory;
    setState({
      activeGraph: nextGraph,
      ...edgeHistoryFlags(),
      alert: { kind: "status", message },
    });
    return true;
  }

  async function createEdge(fields: EdgeCreateFields): Promise<string | null> {
    const queuedProjectId = state.activeProjectId;
    const queuedGeneration = edgeHistoryGeneration;
    return enqueueNodeCommit(async () => {
      if (isStaleEdgeCommit(queuedProjectId, queuedGeneration)) return null;
      const graph = state.activeGraph;
      if (!graph) {
        setError("No active project to create an Edge in.");
        return null;
      }
      let edge;
      try {
        edge = createGraphEdge(graph, fields);
      } catch (err) {
        setError(edgeError(err));
        return null;
      }
      const before = edgeSliceOf(graph);
      const after: EdgeSlice = { edges: [...before.edges, edge], edgeTypes: before.edgeTypes };
      const saved = await commitEdgeChange(
        after,
        pushEdgeHistory(edgeHistory, "Create edge", before, after),
        "Created edge.",
      );
      return saved ? edge.id : null;
    });
  }

  async function updateEdge(id: string, fields: EdgeEditFields): Promise<boolean> {
    const queuedProjectId = state.activeProjectId;
    const queuedGeneration = edgeHistoryGeneration;
    return enqueueNodeCommit(async () => {
      if (isStaleEdgeCommit(queuedProjectId, queuedGeneration)) return false;
      const graph = state.activeGraph;
      if (!graph) {
        setError("No active project to edit an Edge in.");
        return false;
      }
      const existing = graph.edges.find((edge) => edge.id === id);
      if (!existing) {
        setError("Edge not found.");
        return false;
      }
      if (edgeFieldsEqual(editableFieldsOfEdge(existing), fields)) {
        return false;
      }
      let updated;
      try {
        updated = applyEdgeEdit(existing, fields, graph);
      } catch (err) {
        setError(edgeError(err));
        return false;
      }
      const before = edgeSliceOf(graph);
      const after: EdgeSlice = {
        edges: before.edges.map((edge) => (edge.id === id ? updated : edge)),
        edgeTypes: before.edgeTypes,
      };
      return commitEdgeChange(
        after,
        pushEdgeHistory(edgeHistory, "Edit edge", before, after),
        "Saved edge.",
      );
    });
  }

  async function deleteEdge(id: string): Promise<boolean> {
    const queuedProjectId = state.activeProjectId;
    const queuedGeneration = edgeHistoryGeneration;
    return enqueueNodeCommit(async () => {
      if (isStaleEdgeCommit(queuedProjectId, queuedGeneration)) return false;
      const graph = state.activeGraph;
      if (!graph) {
        setError("No active project to delete an Edge from.");
        return false;
      }
      if (!graph.edges.some((edge) => edge.id === id)) {
        setError("Edge not found.");
        return false;
      }
      const before = edgeSliceOf(graph);
      const after: EdgeSlice = {
        edges: before.edges.filter((edge) => edge.id !== id),
        edgeTypes: before.edgeTypes,
      };
      return commitEdgeChange(
        after,
        pushEdgeHistory(edgeHistory, "Delete edge", before, after),
        "Deleted edge.",
      );
    });
  }

  async function reverseEdge(id: string): Promise<boolean> {
    const queuedProjectId = state.activeProjectId;
    const queuedGeneration = edgeHistoryGeneration;
    return enqueueNodeCommit(async () => {
      if (isStaleEdgeCommit(queuedProjectId, queuedGeneration)) return false;
      const graph = state.activeGraph;
      if (!graph) {
        setError("No active project to reverse an Edge in.");
        return false;
      }
      const existing = graph.edges.find((edge) => edge.id === id);
      if (!existing) {
        setError("Edge not found.");
        return false;
      }
      const reversed = reverseGraphEdge(existing);
      if (edgeFieldsEqual(editableFieldsOfEdge(existing), editableFieldsOfEdge(reversed))) {
        return false;
      }
      const before = edgeSliceOf(graph);
      const after: EdgeSlice = {
        edges: before.edges.map((edge) => (edge.id === id ? reversed : edge)),
        edgeTypes: before.edgeTypes,
      };
      return commitEdgeChange(
        after,
        pushEdgeHistory(edgeHistory, "Reverse edge", before, after),
        "Reversed edge.",
      );
    });
  }

  async function createEdgeType(fields: EdgeTypeCreateFields): Promise<string | null> {
    const queuedProjectId = state.activeProjectId;
    const queuedGeneration = edgeHistoryGeneration;
    return enqueueNodeCommit(async () => {
      if (isStaleEdgeCommit(queuedProjectId, queuedGeneration)) return null;
      const graph = state.activeGraph;
      if (!graph) {
        setError("No active project to create an Edge type in.");
        return null;
      }
      let type;
      try {
        type = createEdgeTypeDef(graph, fields);
      } catch (err) {
        setError(edgeError(err));
        return null;
      }
      const before = edgeSliceOf(graph);
      const after: EdgeSlice = {
        edges: before.edges,
        edgeTypes: [...before.edgeTypes, type],
      };
      const saved = await commitEdgeChange(
        after,
        pushEdgeHistory(edgeHistory, "Create edge type", before, after),
        `Created edge type "${type.name}".`,
      );
      return saved ? type.id : null;
    });
  }

  async function updateEdgeType(
    typeId: string,
    fields: EdgeTypeEditFields,
  ): Promise<boolean> {
    const queuedProjectId = state.activeProjectId;
    const queuedGeneration = edgeHistoryGeneration;
    return enqueueNodeCommit(async () => {
      if (isStaleEdgeCommit(queuedProjectId, queuedGeneration)) return false;
      const graph = state.activeGraph;
      if (!graph) {
        setError("No active project to edit an Edge type in.");
        return false;
      }
      const existing = graph.edgeTypes.find((type) => type.id === typeId);
      if (!existing) {
        setError("Edge type not found.");
        return false;
      }
      let updated;
      try {
        updated = applyEdgeTypeEdit(graph, typeId, fields);
      } catch (err) {
        setError(edgeError(err));
        return false;
      }
      if (
        existing.name === updated.name &&
        existing.directedByDefault === updated.directedByDefault
      ) {
        return false;
      }
      const before = edgeSliceOf(graph);
      const after: EdgeSlice = {
        edges: before.edges,
        edgeTypes: before.edgeTypes.map((type) => (type.id === typeId ? updated : type)),
      };
      return commitEdgeChange(
        after,
        pushEdgeHistory(edgeHistory, "Edit edge type", before, after),
        `Saved edge type "${updated.name}".`,
      );
    });
  }

  async function deleteEdgeType(typeId: string): Promise<boolean> {
    const queuedProjectId = state.activeProjectId;
    const queuedGeneration = edgeHistoryGeneration;
    return enqueueNodeCommit(async () => {
      if (isStaleEdgeCommit(queuedProjectId, queuedGeneration)) return false;
      const graph = state.activeGraph;
      if (!graph) {
        setError("No active project to delete an Edge type from.");
        return false;
      }
      let nextTypes;
      try {
        nextTypes = removeEdgeTypeDef(graph, typeId);
      } catch (err) {
        setError(edgeError(err));
        return false;
      }
      const before = edgeSliceOf(graph);
      const after: EdgeSlice = { edges: before.edges, edgeTypes: nextTypes };
      return commitEdgeChange(
        after,
        pushEdgeHistory(edgeHistory, "Delete edge type", before, after),
        "Deleted edge type.",
      );
    });
  }

  async function undoEdgeChange(): Promise<void> {
    const queuedProjectId = state.activeProjectId;
    const queuedGeneration = edgeHistoryGeneration;
    await enqueueNodeCommit(async () => {
      if (isStaleEdgeCommit(queuedProjectId, queuedGeneration)) return;
      const result = undoEdgeHistory(edgeHistory);
      if (!result) return;
      await commitEdgeChange(result.slice, result.history, `Undo: ${result.label}.`);
    });
  }

  async function redoEdgeChange(): Promise<void> {
    const queuedProjectId = state.activeProjectId;
    const queuedGeneration = edgeHistoryGeneration;
    await enqueueNodeCommit(async () => {
      if (isStaleEdgeCommit(queuedProjectId, queuedGeneration)) return;
      const result = redoEdgeHistory(edgeHistory);
      if (!result) return;
      await commitEdgeChange(result.slice, result.history, `Redo: ${result.label}.`);
    });
  }

  function dismissAlert(): void {
    if (state.alert === null) return;
    setState({ alert: null });
  }

  return {
    getState() {
      return state;
    },
    subscribe(listener: WorkspaceListener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    init,
    createProject,
    switchProject,
    requestDelete,
    confirmDelete,
    cancelDelete,
    exportActiveProject,
    importJsonText,
    confirmImport,
    cancelImport,
    dismissAlert,
    createNode,
    updateNode,
    moveNode,
    undoNodeChange,
    redoNodeChange,
    createEdge,
    updateEdge,
    deleteEdge,
    reverseEdge,
    createEdgeType,
    updateEdgeType,
    deleteEdgeType,
    undoEdgeChange,
    redoEdgeChange,
  };
}
