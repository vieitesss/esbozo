# The Style note floats like the Rail, and the view clears it on any side

The Style note used to sit docked at the editor's right edge, and the view
panned left only so the selection never sat under it. A person now drags the
Style note anywhere in the editor's box, starting from its tape, its header
title or empty paper between its rows. Starting on a button stays a pick and
never starts a drag. Pressing Escape during a drag puts the note back where it
started. A drop stores the note's top-left corner as fractions of the editor's
box in the page's storage under its own key. That stored place applies to every
Scene on the origin and is never written to the Scene. With nothing stored, the
note starts at the old right-edge place. The command palette row
`Style note: right edge` puts it back there. A drop and every window resize
keep the whole note inside the editor with a 16px margin. The Rail stays on top
of the Style note, and neither pushes the other.

When the selection and the Style note overlap, the view picks the shortest pan
among left, right, up and down that clears the note and keeps the selection
inside the editor. Only when none of those four pans fits does the view zoom
out into the largest free strip beside the note. A wide selection under a
right-edge note now pans up or down instead of zooming out.

## Considered Options

- Keeping the note docked at the right edge: a person cannot move it out of the
  way of their work.
- Storing the note's centre like the Rail: the note's height changes with the
  selection, so a stored centre would shift the header as the selection
  changes. Storing the top-left corner keeps the header under the person's hand.
- Panning left only to clear the note: wrong once the note can sit on the left
  or at the top of the editor.

## Consequences

- This amends ADR 0002. Its note that the Style note no longer makes room for
  the Rail still holds, because both now float.
- Old code and tests that call the Style note docked are out of date.
