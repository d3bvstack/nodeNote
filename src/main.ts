import { createCanvasView } from "./canvas";
import type { ProjectExportFile } from "./contracts";
import { createEdgeInspector } from "./edge-inspector";
import { createNodeInspector } from "./inspector";
import { createFrameInspector } from "./frame-inspector";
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
    <main class="main-content">
      <div class="workspace-layout">
        <div class="view-pane">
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
          <div class="hud">
            <p id="project-status" class="status-line" role="status">No project loaded</p>
            <div id="alert-region"></div>
            <div id="confirm-bar"></div>
          </div>
          <div class="view-toggle" role="group" aria-label="View">
            <button id="view-toggle-canvas" class="btn view-toggle-btn" type="button" data-view="canvas" aria-pressed="false">Canvas</button>
            <button id="view-toggle-outline" class="btn view-toggle-btn" type="button" data-view="outline" aria-pressed="true">Outline</button>
          </div>
          <div id="outline-host"></div>
          <div id="canvas-host" hidden>
            <div id="canvas-toolbar" class="canvas-toolbar" hidden>
              <button id="canvas-new-node" class="btn btn-primary" type="button">New Node</button>
              <button id="canvas-new-frame" class="btn" type="button">New Frame</button>
              <button id="canvas-auto-layout" class="btn" type="button">Auto-layout</button>
              <button id="canvas-edge-tool" class="btn" type="button" aria-pressed="false">Edge tool</button>
              <button id="canvas-undo" class="btn" type="button">Undo</button>
              <button id="canvas-redo" class="btn" type="button">Redo</button>
              <button id="canvas-undo-edge" class="btn" type="button">Undo edge</button>
              <button id="canvas-redo-edge" class="btn" type="button">Redo edge</button>
            </div>
          </div>
          <div id="inspector-host" hidden></div>
        </div>
      </div>
    </main>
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
  let activeView: "outline" | "canvas" = "outline";

  const outlineHost = document.getElementById("outline-host")!;
  const canvasHost = document.getElementById("canvas-host")!;
  const canvasToolbar = document.getElementById("canvas-toolbar")!;
  const canvasToggleButton = document.getElementById(
    "view-toggle-canvas",
  ) as HTMLButtonElement;
  const outlineToggleButton = document.getElementById(
    "view-toggle-outline",
  ) as HTMLButtonElement;
  const canvasNewNodeButton = document.getElementById(
    "canvas-new-node",
  ) as HTMLButtonElement;
  const canvasNewFrameButton = document.getElementById(
    "canvas-new-frame",
  ) as HTMLButtonElement;
  const canvasAutoLayoutButton = document.getElementById(
    "canvas-auto-layout",
  ) as HTMLButtonElement;
  const canvasEdgeToolButton = document.getElementById(
    "canvas-edge-tool",
  ) as HTMLButtonElement;
  const canvasUndoButton = document.getElementById(
    "canvas-undo",
  ) as HTMLButtonElement;
  const canvasRedoButton = document.getElementById(
    "canvas-redo",
  ) as HTMLButtonElement;
  const canvasUndoEdgeButton = document.getElementById(
    "canvas-undo-edge",
  ) as HTMLButtonElement;
  const canvasRedoEdgeButton = document.getElementById(
    "canvas-redo-edge",
  ) as HTMLButtonElement;
  const inspectorHost = document.getElementById("inspector-host")!;

  const nodeInspector = createNodeInspector({
    onSaveNode: (nodeId, fields, confirmedTitles) =>
      workspace.updateNode(nodeId, fields, confirmedTitles),
  });
  inspectorHost.append(nodeInspector.element);

  const frameInspector = createFrameInspector({
    onRenameFrame: (frameId, name) => workspace.renameFrame(frameId, name),
  });
  inspectorHost.append(frameInspector.element);

  function handleSelect(next: OutlineSelection): void {
    selection = next;
    renderActiveView(workspace.getState());
  }

  async function createNodeAndSelect(): Promise<void> {
    const id = await workspace.createNode();
    if (id) {
      selection = { kind: "node", id };
      renderActiveView(workspace.getState());
    }
  }

  async function createFrameAndSelect(): Promise<void> {
    const id = await workspace.createFrame();
    if (id) {
      selection = { kind: "frame", id };
      renderActiveView(workspace.getState());
    }
  }

  const edgeInspector = createEdgeInspector({
    onSelect: handleSelect,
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
  });
  inspectorHost.append(edgeInspector.element);

  const outline = createOutlineView(
    handleSelect,
    {
      onCreateNode: () => {
        void createNodeAndSelect();
      },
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
    { nodeInspector, edgeInspector },
  );
  outlineHost.append(outline.element);

  const canvas = createCanvasView({
    onSelect: handleSelect,
    onMoveNode: (nodeId, x, y) => {
      void workspace.moveNode(nodeId, x, y);
    },
    onCreateEdge: async (fields) => {
      const id = await workspace.createEdge(fields);
      if (id) {
        selection = { kind: "edge", id };
        renderActiveView(workspace.getState());
      }
      return id;
    },
    onUpdateEdge: (edgeId, fields) => workspace.updateEdge(edgeId, fields),
    onDeleteEdge: async (edgeId) => {
      const ok = await workspace.deleteEdge(edgeId);
      if (ok && selection?.kind === "edge" && selection.id === edgeId) {
        selection = null;
      }
      return ok;
    },
    onMoveFrame: (frameId, x, y) => {
      void workspace.moveFrame(frameId, x, y);
    },
    onResizeFrame: (frameId, rect) => {
      void workspace.resizeFrame(frameId, rect);
    },
    onCreateFrame: () => {
      void createFrameAndSelect();
    },
    onUndoNode: () => {
      void workspace.undoNodeChange();
    },
    onRedoNode: () => {
      void workspace.redoNodeChange();
    },
    onUndoEdge: () => {
      void workspace.undoEdgeChange();
    },
    onRedoEdge: () => {
      void workspace.redoEdgeChange();
    },
  });
  canvasHost.append(canvas.element);
  canvasToolbar.remove();
  canvas.element.append(canvasToolbar);

  function renderActiveView(state: WorkspaceState): void {
    const canvasActive = activeView === "canvas";
    outlineHost.hidden = canvasActive;
    canvasHost.hidden = !canvasActive;
    canvasToolbar.hidden = !canvasActive;
    canvasToggleButton.setAttribute("aria-pressed", String(canvasActive));
    outlineToggleButton.setAttribute("aria-pressed", String(!canvasActive));
    canvasNewNodeButton.disabled = !state.activeGraph;
    canvasNewFrameButton.disabled = !state.activeGraph;
    canvasAutoLayoutButton.disabled = !state.activeGraph;
    canvasUndoButton.disabled = !state.canUndo;
    canvasRedoButton.disabled = !state.canRedo;
    canvasUndoEdgeButton.disabled = !state.canUndoEdges;
    canvasRedoEdgeButton.disabled = !state.canRedoEdges;
    if (canvasActive) {
      canvas.render(state.activeGraph, selection);
    } else {
      outline.render(state.activeGraph, selection, {
        canUndo: state.canUndo,
        canRedo: state.canRedo,
        canUndoEdges: state.canUndoEdges,
        canRedoEdges: state.canRedoEdges,
      });
    }
    nodeInspector.sync(
      state.activeGraph,
      selection?.kind === "node" ? selection.id : null,
    );
    edgeInspector.sync(
      state.activeGraph,
      selection?.kind === "node" || selection?.kind === "edge" ? selection : null,
      {
        canUndoEdges: state.canUndoEdges,
        canRedoEdges: state.canRedoEdges,
      },
    );
    frameInspector.sync(
      state.activeGraph,
      selection?.kind === "frame" ? selection.id : null,
    );
    if (canvasActive && selection?.kind === "node") {
      edgeInspector.element.hidden = true;
    }
    if (selection?.kind === "frame") {
      edgeInspector.element.hidden = true;
      nodeInspector.element.hidden = true;
    }
    inspectorHost.hidden =
      nodeInspector.element.hidden &&
      edgeInspector.element.hidden &&
      frameInspector.element.hidden;
  }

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
    renderActiveView(state);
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

  canvasToggleButton.addEventListener("click", () => {
    activeView = "canvas";
    renderActiveView(workspace.getState());
  });
  outlineToggleButton.addEventListener("click", () => {
    activeView = "outline";
    renderActiveView(workspace.getState());
  });
  canvasNewNodeButton.addEventListener("click", () => {
    void createNodeAndSelect();
  });
  canvasNewFrameButton.addEventListener("click", () => {
    void createFrameAndSelect();
  });
  canvasAutoLayoutButton.addEventListener("click", () => {
    void workspace.autoLayout();
  });
  canvasEdgeToolButton.addEventListener("click", () => {
    const next = !canvas.isEdgeToolActive();
    canvas.setEdgeToolActive(next);
    canvasEdgeToolButton.setAttribute("aria-pressed", String(next));
    canvasEdgeToolButton.classList.toggle("btn-primary", next);
  });
  canvasUndoButton.addEventListener("click", () => {
    void workspace.undoNodeChange();
  });
  canvasRedoButton.addEventListener("click", () => {
    void workspace.redoNodeChange();
  });
  canvasUndoEdgeButton.addEventListener("click", () => {
    void workspace.undoEdgeChange();
  });
  canvasRedoEdgeButton.addEventListener("click", () => {
    void workspace.redoEdgeChange();
  });

  const globalUndoHandler = (event: KeyboardEvent): void => {
    if (event.defaultPrevented || !(event.metaKey || event.ctrlKey)) return;
    const lower = event.key.toLowerCase();
    const isRedo = (lower === "z" && event.shiftKey) || lower === "y";
    const isUndo = lower === "z" && !event.shiftKey;
    if (!isUndo && !isRedo) return;

    const target = event.target;
    if (target instanceof Element) {
      const tag = target.tagName.toLowerCase();
      if (tag === "input" || tag === "textarea" || tag === "select" || (target as HTMLElement).isContentEditable) return;
      if (canvas.element.contains(target)) return;
    }

    event.preventDefault();
    const run = selection?.kind === "edge"
      ? (isRedo ? workspace.redoEdgeChange : workspace.undoEdgeChange)
      : (isRedo ? workspace.redoNodeChange : workspace.undoNodeChange);
    void run();
  };
  const globalUndoKey = "__nodeGraphGlobalUndoHandler";
  const prev = (document as unknown as Record<string, unknown>)[globalUndoKey];
  if (typeof prev === "function") {
    document.removeEventListener("keydown", prev as (event: KeyboardEvent) => void);
  }
  (document as unknown as Record<string, unknown>)[globalUndoKey] = globalUndoHandler;
  document.addEventListener("keydown", globalUndoHandler);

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
