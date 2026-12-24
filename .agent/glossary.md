# Glossary

Canonical project language for this context. Write terms only. Do not add
implementation details, specs, or decision rationale. Put rationale in
`decisions.log` and the design tree. The coordinator writes this file. See
the `domain-modeling` skill. Add entries inline as terms settle.

## Language

**Project**:
One story world: the top-level container holding one primary **Graph**. The app holds many **Projects**; v1 has no links between **Projects**.
_Avoid_: workspace, book (unless a user names their story a book)

**Node**:
A single entity in a **Project**'s **Graph**, such as a character, place, scene, or idea. A **Node** has an optional preset type and free properties, and can change type without losing them.
_Avoid_: entity (use **Node** canonically)

**Edge**:
A typed relationship between two **Nodes** in the same **Graph**. An **Edge** may be one of the seeded types or a user-defined type.
_Avoid_: link, connection (unless "wiki-link" for the in-prose syntax)

**Graph**:
The set of **Nodes** and **Edges** belonging to one **Project**, presented on its primary canvas.
_Avoid_: map, canvas (canvas is the view, **Graph** is the content)

**Group frame**:
A named visual region on a **Project**'s canvas that moves the **Nodes** inside it when moved. A **Group frame** is not an **Edge** and does not own its **Nodes**.
_Avoid_: group node, folder

**Status**:
The lifecycle state of a **Node**: **Canon** (author-verified), **Draft** (incomplete or open), or **Conflict** (author-flagged continuity problem).
_Avoid_: mood, priority
