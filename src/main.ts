// main.ts — composition root for the Node Graph PWA.
// Vanilla TypeScript, no framework. Rendering, workspace state, and
// persistence live in dedicated modules so they stay testable.

import type { ProjectExportFile } from "./contracts";
import { createOutlineView, type OutlineSelection } from "./outline";
import { createWorkspace, type WorkspaceState } from "./workspace";

function fileBaseName(name: string, id: string): string {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `${slug || "project"}-${id}`;
}

function createRoot(): HTMLElement {
  const root = document.createElement("div");
  root.id = "root";
  root.className = "app-shell";
  root.innerHTML = `
    <header class="app-header">
      <h1 class="app-title">Node Graph</h1>
      <div class="project-controls">
        <label class="sr-only" for="project-select">Active project</label>
        <select id="project-select" class="project-select" aria-label="Active project"></select>
        <button id="new-project" class="btn btn-primary" type="button">New Project</button>
        <button id="delete-project" class="btn btn-danger" type="button">Delete Project</button>
        <button id="export-project" class="btn" type="button">Export JSON</button>
        <button id="import-project" class="btn" type="button">Import JSON</button>
        <input id="import-file" class="sr-only" type="file" accept=".json,application/json" aria-label="Project JSON file" />
      </div>
    </header>
    <main class="main-content">
      <p id="project-status" class="status-line" role="status">No project loaded</p>
      <div id="alert-region"></div>
      <div id="confirm-bar"></div>
      <div id="outline-host"></div>
    </main>
    <footer class="app-footer">Data stored locally in IndexedDB. No cloud sync.</footer>
  `;
  return root;
}

function downloadExportFile(file: ProjectExportFile): void {
  const json = JSON.stringify(file, null, 2);
  const url = URL.createObjectURL(
    new Blob([json], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = `${fileBaseName(file.graph.project.name, file.graph.project.id)}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

async function bootstrap(): Promise<void> {
  const workspace = createWorkspace();
  let selection: OutlineSelection | null = null;
  let lastActiveId: string | null = null;

  const outline = createOutlineView(
    (next) => {
      selection = next;
      const state = workspace.getState();
      outline.render(state.activeGraph, selection, {
        canUndo: state.canUndo,
        canRedo: state.canRedo,
        canUndoEdges: state.canUndoEdges,
        canRedoEdges: state.canRedoEdges,
      });
    },
    {
      onCreateNode: () => {
        void (async () => {
          const id = await workspace.createNode();
          if (id) {
            selection = { kind: "node", id };
            const state = workspace.getState();
            outline.render(state.activeGraph, selection, {
              canUndo: state.canUndo,
              canRedo: state.canRedo,
              canUndoEdges: state.canUndoEdges,
              canRedoEdges: state.canRedoEdges,
            });
          }
        })();
      },
      onSaveNode: (nodeId, fields, confirmedTitles) =>
        workspace.updateNode(nodeId, fields, confirmedTitles),
      onUndo: () => {
        void workspace.undoNodeChange();
      },
      onRedo: () => {
        void workspace.redoNodeChange();
      },
      onCreateEdge: (fields) => workspace.createEdge(fields),
      onSaveEdge: (edgeId, fields) => workspace.updateEdge(edgeId, fields),
      onDeleteEdge: (edgeId) => workspace.deleteEdge(edgeId),
      onReverseEdge: (edgeId) => workspace.reverseEdge(edgeId),
      onCreateEdgeType: (fields) => workspace.createEdgeType(fields),
      onSaveEdgeType: (typeId, fields) => workspace.updateEdgeType(typeId, fields),
      onDeleteEdgeType: (typeId) => workspace.deleteEdgeType(typeId),
      onUndoEdge: () => {
        void workspace.undoEdgeChange();
      },
      onRedoEdge: () => {
        void workspace.redoEdgeChange();
      },
    },
  );
  document.getElementById("outline-host")!.append(outline.element);

  const select = document.getElementById("project-select") as HTMLSelectElement;
  const newButton = document.getElementById("new-project") as HTMLButtonElement;
  const deleteButton = document.getElementById("delete-project") as HTMLButtonElement;
  const exportButton = document.getElementById("export-project") as HTMLButtonElement;
  const importButton = document.getElementById("import-project") as HTMLButtonElement;
  const importInput = document.getElementById("import-file") as HTMLInputElement;
  const statusEl = document.getElementById("project-status")!;
  const alertRegion = document.getElementById("alert-region")!;
  const confirmBar = document.getElementById("confirm-bar")!;

  function renderAlerts(state: WorkspaceState): void {
    alertRegion.replaceChildren();
    if (!state.alert) return;
    const alert = document.createElement("div");
    alert.className = `alert alert-${state.alert.kind}`;
    alert.setAttribute("role", state.alert.kind === "error" ? "alert" : "status");
    const text = document.createElement("span");
    text.textContent = state.alert.message;
    const dismiss = document.createElement("button");
    dismiss.className = "btn btn-ghost";
    dismiss.type = "button";
    dismiss.textContent = "Dismiss";
    dismiss.setAttribute("aria-label", "Dismiss message");
    dismiss.addEventListener("click", () => workspace.dismissAlert());
    alert.append(text, dismiss);
    alertRegion.append(alert);
  }

  function renderConfirmation(state: WorkspaceState): void {
    confirmBar.replaceChildren();
    let message: string | null = null;
    let confirmLabel: string | null = null;
    let onConfirm: (() => Promise<void>) | null = null;
    let onCancel: (() => void) | null = null;

    if (state.pendingImport) {
      const project = state.pendingImport.graph.project;
      message = `Import "${project.name}"? This replaces the existing Project with the same ID.`;
      confirmLabel = "Confirm import";
      onConfirm = () => workspace.confirmImport();
      onCancel = () => workspace.cancelImport();
    } else if (state.pendingDeleteId) {
      const project = state.projects.find((p) => p.id === state.pendingDeleteId);
      message = `Delete "${project?.name ?? state.pendingDeleteId}"? This cannot be undone.`;
      confirmLabel = "Confirm delete";
      onConfirm = () => workspace.confirmDelete();
      onCancel = () => workspace.cancelDelete();
    }

    if (!message || !confirmLabel || !onConfirm || !onCancel) return;
    const bar = document.createElement("div");
    bar.className = "confirm-bar";
    const text = document.createElement("span");
    text.textContent = message;
    const confirm = document.createElement("button");
    confirm.className = "btn btn-danger";
    confirm.type = "button";
    confirm.textContent = confirmLabel;
    confirm.addEventListener("click", () => void onConfirm!());
    const cancel = document.createElement("button");
    cancel.className = "btn";
    cancel.type = "button";
    cancel.textContent = "Cancel";
    cancel.addEventListener("click", () => onCancel!());
    bar.append(text, confirm, cancel);
    confirmBar.append(bar);
  }

  function render(state: WorkspaceState): void {
    select.replaceChildren();
    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.textContent = state.projects.length ? "Select project" : "No projects";
    select.append(placeholder);
    for (const project of state.projects) {
      const option = document.createElement("option");
      option.value = project.id;
      option.textContent = project.name;
      select.append(option);
    }
    select.value = state.activeProjectId ?? "";
    select.disabled = state.projects.length === 0;
    deleteButton.disabled = !state.activeProjectId;
    exportButton.disabled = !state.activeProjectId;

    if (state.activeGraph) {
      const { project, nodes, edges } = state.activeGraph;
      statusEl.textContent = `Project: ${project.name} - ${nodes.length} nodes, ${edges.length} edges`;
    } else {
      statusEl.textContent = "No project loaded";
    }

    if (state.activeProjectId !== lastActiveId) {
      selection = null;
      lastActiveId = state.activeProjectId;
    }
    renderAlerts(state);
    renderConfirmation(state);
    outline.render(state.activeGraph, selection, {
      canUndo: state.canUndo,
      canRedo: state.canRedo,
      canUndoEdges: state.canUndoEdges,
      canRedoEdges: state.canRedoEdges,
    });
  }

  select.addEventListener("change", () => {
    if (select.value) void workspace.switchProject(select.value);
  });
  newButton.addEventListener("click", () => void workspace.createProject());
  deleteButton.addEventListener("click", () => {
    if (workspace.getState().activeProjectId) {
      void workspace.requestDelete(workspace.getState().activeProjectId!);
    }
  });
  exportButton.addEventListener("click", async () => {
    const file = await workspace.exportActiveProject();
    if (file) downloadExportFile(file);
  });
  importButton.addEventListener("click", () => importInput.click());
  importInput.addEventListener("change", async () => {
    const file = importInput.files?.[0];
    if (!file) return;
    try {
      await workspace.importJsonText(await file.text());
    } finally {
      importInput.value = "";
    }
  });

  workspace.subscribe(render);
  render(workspace.getState());
  await workspace.init();
}

const root = createRoot();
document.body.append(root);
bootstrap().catch((err) => {
  console.error("Failed to bootstrap Node Graph PWA:", err);
  const statusEl = document.getElementById("project-status");
  if (statusEl) statusEl.textContent = "Error loading project";
});
