// main.ts — PWA shell bootstrap for Node Graph
// Vanilla TypeScript, no framework, no runtime dependencies beyond what Vite provides.
// Consists of: HTML shell (index.html), TypeScript modules, IndexedDB store,
// and a minimal UI skeleton that respects DESIGN.md tokens.

import {
  Project,
  ProjectGraph,
  SEEDED_EDGE_TYPES,
} from "./contracts";
import {
  openDBConn,
  listProjects,
  saveProject,
  loadProject,
} from "./store";

// Token helpers — mirror DESIGN.md semantic tokens (light/dark swap later)

function setThemeRoot(tokens: {
  [key: string]: string;
}) {
  const root = document.documentElement;
  for (const [key, value] of Object.entries(tokens)) {
    root.style.setProperty(key, value);
  }
}

// Initialize light theme (Warm Parchment default per DESIGN.md)
setThemeRoot({
  "--color-surface-canvas": "#F4F2EC",
  "--color-text-primary": "#1E1C19",
  "--color-action-primary": "#1B5E63",
  "--color-surface-subtle": "#ECE8DF"
});

// App shell — minimal UI skeleton
/**
 * Root application container. Currently just a placeholder status area.
 * Future: Canvas + Outline layout per DESIGN.md 4.
 */
function createRoot(): HTMLElement {
  const root = document.createElement("div");
  root.id = "root";
  root.style.minHeight = "100vh";
  root.style.display = "flex";
  root.style.flexDirection = "column";
  root.style.background = "var(--color-surface-canvas)";
  root.style.color = "var(--color-text-primary)";
  root.innerHTML = `
    <header style="background: var(--color-surface-subtle); border-bottom: 1px solid var(--color-border-subtle); padding: 8px 16px;">
      <h1 style="margin: 0; font-size: var(--type-title-lg);">Node Graph</h1>
      <div style="margin-left: auto; display: flex; gap: 8px; align-items: center;">
        <button id="new-project" style="padding: 4px 8px; font-size: var(--type-caption);">New Project</button>
        <button id="open-project" style="padding: 4px 8px; font-size: var(--type-caption);">Open</button>
      </div>
    </header>
    <main style="flex: 1; overflow: auto; padding: 16px;">
      <section id="status" style="background: var(--color-surface-card); padding: 16px; margin-top: 16px; border-radius: 6px;">
        <p>Node Graph PWA — offline capable</p>
        <p id="project-status">No project loaded</p>
      </section>
    </main>
    <footer style="background: var(--color-surface-subtle); border-top: 1px solid var(--color-border-subtle); padding: 8px 16px; font-size: var(--type-caption);">
      Data stored locally in IndexedDB. No cloud sync.
    </footer>
  `;
  return root;
}

/**
 * Bootstrap the application: open IDB, list projects, wire UI.
 */
async function bootstrap() {
  await openDBConn();

  // Wire New Project button
  const newProjBtn = document.getElementById("new-project") as HTMLButtonElement;
  newProjBtn.addEventListener("click", async () => {
    const id = crypto.randomUUID();
    const name = `Project ${id.slice(0, 8)}`;
    const now = new Date().toISOString();
    const graph: ProjectGraph = {
      project: {
        id,
        name,
        createdAt: now,
        updatedAt: now,
      },
      nodes: [],
      edges: [],
      edgeTypes: [...SEEDED_EDGE_TYPES],
      frames: [],
    };
    await saveProject(graph);
    await loadAndShow(graph);
  });

  // Wire Open Project button
  const openProjBtn = document.getElementById("open-project") as HTMLButtonElement;
  openProjBtn.addEventListener("click", async () => {
    const projects = await listProjects();
    if (projects.length === 0) {
      document.getElementById("project-status")!.textContent = "No projects found";
      return;
    }
    // For now, just load the first project automatically
    const graph = await loadProject(projects[0].id);
    if (graph) await loadAndShow(graph);
  });

  // Try to load the most recently used project, or first one
  const projects = await listProjects();
  if (projects.length > 0) {
    const graph = await loadProject(projects[0].id);
    if (graph) await loadAndShow(graph);
  }
}

async function loadAndShow(graph: ProjectGraph) {
  const statusEl = document.getElementById("project-status")! as HTMLParagraphElement;
  statusEl.textContent = `Project: ${graph.project.name} - ${graph.nodes.length} nodes, ${graph.edges.length} edges`;
}

// Start
const root = createRoot();
document.body.append(root);
bootstrap().catch((err) => {
  console.error("Failed to bootstrap Node Graph PWA:", err);
  const statusEl = document.getElementById("project-status")! as HTMLParagraphElement;
  statusEl.textContent = "Error loading project";
});