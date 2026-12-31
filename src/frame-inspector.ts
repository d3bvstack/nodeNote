import type { GroupFrame, ProjectGraph } from "./contracts";
import { createEl } from "./dom";

export interface FrameInspectorHandlers {
  onRenameFrame?: (frameId: string, name: string) => Promise<boolean> | boolean | void;
}

export interface FrameInspector {
  element: HTMLElement;
  sync(graph: ProjectGraph | null, frameId: string | null): void;
}

function field(
  labelText: string,
  id: string,
  control: HTMLInputElement,
): HTMLDivElement {
  control.id = id;
  control.className = "node-input";
  const label = createEl("label", "node-field-label", labelText);
  label.htmlFor = id;
  const wrapper = createEl("div", "node-field");
  wrapper.append(label, control);
  return wrapper;
}

export function createFrameInspector(handlers?: FrameInspectorHandlers): FrameInspector {
  let inspectorFrameId: string | null = null;
  let dirty = false;

  const inspector = createEl("section", "frame-inspector node-inspector");
  inspector.setAttribute("role", "complementary");
  inspector.setAttribute("aria-label", "Frame inspector");
  inspector.hidden = true;

  const nameInput = createEl("input") as HTMLInputElement;
  nameInput.type = "text";

  const rectReadout = createEl("p", "node-properties-hint frame-inspector-rect");
  rectReadout.setAttribute("aria-live", "polite");

  const saveButton = createEl("button", "btn btn-primary frame-save", "Save frame");
  saveButton.type = "button";

  nameInput.addEventListener("input", () => {
    dirty = true;
  });

  function loadFrame(frame: GroupFrame): void {
    nameInput.value = frame.name;
    rectReadout.textContent = `Position ${Math.round(frame.x)}, ${Math.round(frame.y)} · Size ${Math.round(frame.width)} × ${Math.round(frame.height)}`;
    dirty = false;
  }

  async function save(): Promise<void> {
    if (!inspectorFrameId) return;
    const name = nameInput.value;
    const result = await Promise.resolve(handlers?.onRenameFrame?.(inspectorFrameId, name));
    if (result !== false) dirty = false;
  }

  saveButton.addEventListener("click", () => {
    void save();
  });

  inspector.addEventListener("submit", (event) => {
    event.preventDefault();
    void save();
  });

  const form = createEl("form", "frame-inspector-form");
  form.append(
    createEl("h2", "node-inspector-heading", "Frame"),
    field("Name", "frame-name", nameInput),
    rectReadout,
    saveButton,
  );
  inspector.append(form);

  return {
    element: inspector,
    sync(graph: ProjectGraph | null, frameId: string | null): void {
      const frame =
        graph && frameId ? (graph.frames.find((candidate) => candidate.id === frameId) ?? null) : null;
      if (!frame) {
        inspector.hidden = true;
        inspectorFrameId = null;
        dirty = false;
        return;
      }
      inspector.hidden = false;
      if (inspectorFrameId !== frame.id || !dirty) {
        inspectorFrameId = frame.id;
        loadFrame(frame);
      } else {
        // keep dirty name, refresh rect
        rectReadout.textContent = `Position ${Math.round(frame.x)}, ${Math.round(frame.y)} · Size ${Math.round(frame.width)} × ${Math.round(frame.height)}`;
      }
    },
  };
}
