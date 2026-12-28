import type {
  Project,
  ProjectExportFile,
  ProjectGraph,
} from "./contracts";
import { SEEDED_EDGE_TYPES } from "./contracts";
import {
  applyNodeEdit,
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
  deleteProject,
  exportProject,
  importProject,
  listProjects,
  loadProject,
  saveProject,
} from "./store";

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
  updateNode(id: string, fields: NodeEditFields): Promise<boolean>;
  undoNodeChange(): Promise<void>;
  redoNodeChange(): Promise<void>;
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
  };
  let nodeHistory: NodeHistory = createNodeHistory();
  let nodeHistoryGeneration = 0;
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

  function resetNodeHistory(): void {
    nodeHistory = createNodeHistory();
    nodeHistoryGeneration += 1;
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
    nextHistory: NodeHistory,
    message: string,
  ): Promise<boolean> {
    const graph = state.activeGraph;
    if (!graph) return false;
    const projectId = graph.project.id;
    const generation = nodeHistoryGeneration;
    const nextGraph: ProjectGraph = {
      ...graph,
      nodes: nextNodes,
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
    nodeHistory = nextHistory;
    setState({
      activeGraph: nextGraph,
      ...nodeHistoryFlags(),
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

  async function updateNode(id: string, fields: NodeEditFields): Promise<boolean> {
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
      if (nodeFieldsEqual(editableFieldsOf(existing), fields)) {
        return false;
      }
      const updated = applyNodeEdit(existing, fields);
      const nextNodes = graph.nodes.map((node) => (node.id === id ? updated : node));
      return commitNodeChange(
        nextNodes,
        pushNodeHistory(nodeHistory, "Edit node", graph.nodes, nextNodes),
        `Saved node "${updated.title}".`,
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
    undoNodeChange,
    redoNodeChange,
  };
}
