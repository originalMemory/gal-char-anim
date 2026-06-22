# Project Context

## Purpose

`gal-char-anim` aims to render Galgame EMT/PSB character standees in a browser with Live2D-like controls, including layered display, motion switching, playback, and expression changes.

## Current Phase

The first phase focuses on loading already-decompiled FreeMote output:

- `*.decompressed.json`
- `*.decompressed.resx.json`
- exported PNG textures

Browser-side binary PSB parsing is not part of the first phase.

## Reference Implementation

FreeMote is cloned locally under `refs/FreeMote` as a reference for PSB data structures and rendering behavior.

Important references:

- `refs/FreeMote/FreeMote.Tools.Viewer/`
- `refs/FreeMote/FreeMote.Psb/StaticMotionPainterCore.cs`
- `refs/FreeMote/FreeMote.Psb/SprPainter.cs`

## Constraints

- Keep the first implementation simple enough to run as static HTML + JS.
- Prefer Canvas 2D for the first visible result.
- Treat mask, mesh deformation, physics, and full native `EmotePlayer` parity as later work.
- Keep sample game assets out of git unless they are explicitly licensed for redistribution.
