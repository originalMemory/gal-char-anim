# Capability: web-character-loader

## ADDED Requirements

### Requirement: Load Decompiled Character Data

The application SHALL load a character from FreeMote-decompiled JSON data instead of requiring a binary PSB file in the browser.

#### Scenario: Load motion JSON and resource JSON

- **GIVEN** a `*.decompressed.json` file
- **AND** a matching `*.decompressed.resx.json` file
- **WHEN** the user loads them in the Web viewer
- **THEN** the application SHALL parse metadata, object, source, and resource mapping data
- **AND** report a successful load state

#### Scenario: Load PNG atlas

- **GIVEN** `resx.Resources` references a PNG atlas path
- **WHEN** the character data is loaded
- **THEN** the application SHALL load the referenced PNG image
- **AND** make it available for canvas rendering

### Requirement: Render Default Character Pose

The application SHALL render the default character pose on Canvas 2D.

#### Scenario: Use default chara and motion

- **GIVEN** `metadata.base.chara` and `metadata.base.motion` are present
- **WHEN** rendering starts
- **THEN** the application SHALL use them as the initial chara and motion

#### Scenario: Draw atlas regions

- **GIVEN** a frame references `src` and `icon`
- **AND** `source` contains a matching atlas region
- **WHEN** the frame is visible at the current time
- **THEN** the application SHALL draw the atlas sub-rectangle at the computed transform

#### Scenario: Sort by z

- **GIVEN** multiple drawable resources are visible
- **WHEN** drawing a frame
- **THEN** the application SHALL sort drawables by computed z before rendering

### Requirement: Traverse Motion Layer Tree

The application SHALL traverse motion layer trees using the same broad model as FreeMote static motion rendering.

#### Scenario: Traverse children and layer nodes

- **GIVEN** a motion contains nested `children` or `layer` arrays
- **WHEN** collecting drawables
- **THEN** the application SHALL recursively visit visible/exported child nodes

#### Scenario: Resolve nested motion references

- **GIVEN** a frame `src` references another object or motion
- **WHEN** collecting drawables
- **THEN** the application SHALL recursively resolve that nested motion without infinite recursion

### Requirement: List and Switch Motions

The application SHALL list available motions and allow the user to switch them.

#### Scenario: List timeline controls

- **GIVEN** `metadata.timelineControl` contains timeline items
- **WHEN** the character is loaded
- **THEN** the UI SHALL display available timeline labels
- **AND** distinguish main timelines from diff timelines when possible

#### Scenario: Switch current motion

- **GIVEN** a motion label is displayed in the UI
- **WHEN** the user selects it
- **THEN** the application SHALL make it the active motion
- **AND** re-render using the selected motion state

### Requirement: Play and Pause Motion

The application SHALL play and pause the active motion.

#### Scenario: Play looped motion

- **GIVEN** the active motion has loop information
- **WHEN** the user starts playback
- **THEN** the application SHALL advance time with `requestAnimationFrame`
- **AND** wrap time using `loopBegin` and `loopEnd`

#### Scenario: Pause motion

- **GIVEN** playback is active
- **WHEN** the user pauses
- **THEN** the application SHALL stop advancing motion time
- **AND** keep the current rendered pose visible

### Requirement: Switch Basic Expressions

The application SHALL support initial expression switching from parsed metadata and face-related variables.

#### Scenario: Discover face variables

- **GIVEN** `metadata.instantVariableList` includes face-related labels
- **WHEN** the character is loaded
- **THEN** the application SHALL expose supported face labels in the UI

#### Scenario: Apply expression option

- **GIVEN** an expression option maps to a supported face variable value
- **WHEN** the user selects the option
- **THEN** the application SHALL update the runtime variable state
- **AND** re-render the character with the expression change when supported by the current implementation

### Requirement: Report Unsupported Features

The application SHALL surface unsupported PSB/EMT features without failing the whole load.

#### Scenario: Unsupported mask or mesh data

- **GIVEN** a layer includes unsupported mask, mesh, stencil, or physics-related data
- **WHEN** the renderer encounters it
- **THEN** the application SHALL continue rendering the supported subset
- **AND** expose a debug warning
