import type {
  Project,
  ProjectExportFile,
  ProjectGraph,
} from "./contracts";
import { SEEDED_EDGE_TYPES } from "./contracts";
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
  };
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

    setState({
      projects,
      activeProjectId,
      activeGraph,
      alert: null,
      pendingImport: null,
      pendingDeleteId: null,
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
    setState({
      projects,
      activeProjectId: id,
      activeGraph: graph,
      pendingDeleteId: null,
      pendingImport: null,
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
    setState({
      activeProjectId: id,
      activeGraph: graph,
      pendingDeleteId: null,
      pendingImport: null,
      alert: null,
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
          setState({
            projects,
            activeProjectId: next.project.id,
            activeGraph: next,
            pendingDeleteId: null,
            alert: { kind: "status", message: "Project deleted." },
          });
          return;
        }
      }
      writeActiveId(null);
      setState({
        projects,
        activeProjectId: null,
        activeGraph: null,
        pendingDeleteId: null,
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
      setState({
        projects,
        activeProjectId: imported.project.id,
        activeGraph: imported,
        pendingImport: null,
        pendingDeleteId: null,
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
      setState({
        projects,
        activeProjectId: imported.project.id,
        activeGraph: imported,
        pendingImport: null,
        pendingDeleteId: null,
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
  };
}
