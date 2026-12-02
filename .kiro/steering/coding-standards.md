# Coding Standards

Persistent code-quality constraints for the Electron / TypeScript application (DECISIONS D-038).

## Style and typing

- TypeScript `strict` everywhere (`tsconfig.main.json`, `tsconfig.renderer.json`). Code passes `npm run typecheck` and `npm run lint` (ESLint with `@typescript-eslint` and `react-hooks`).
- No `any` and no `@ts-ignore` in new code; use `unknown` at trust boundaries (IPC payloads) and narrow it with a parser or type guard. Don't suppress a lint rule without a written justification on the same line.
- Type public functions, component props and DTOs explicitly. Shared IPC contracts live in `src/shared` (`ipc.ts`, `*Dto.ts`).
- Use `node:path` (`join`, `resolve`) for filesystem paths and resolve app locations through `src/main/paths.ts`. Never hardcode Unix- or Windows-only path strings.
- Prefer clear names over abbreviations. Name business concepts as the domain names them (invoice, line item, HSN/SAC, place of supply, supplier bill).

## Identifiers

- Use UUID4 for all persistent domain entity ids, generated in the application/domain layer (never SQLite AUTOINCREMENT). Ids are immutable, not user-editable, and never reused (DECISIONS D-023).
- Persist and compare UUIDs as canonical lowercase hyphenated TEXT; validate format at the repository boundary with `toCanonicalUuid` / `parseUuid` (DECISIONS D-024).
- Do not display UUIDs in normal UI (diagnostics only); logs may include them.
- Keep the invoice UUID and the invoice number distinct; never treat one as the other (DECISIONS D-025).
- For deterministic tests, inject an id generator (`IdGenerator`) or use a test UUID factory; do not mock the uuid module across the codebase (DECISIONS D-023).

## Money and numerics

- Use `Money` / `Decimal` (`src/shared/domain/money.ts`) for all monetary values. Never use JavaScript `number` arithmetic for money, and never `Number(...)` an amount in order to add or round it.
- Money crosses IPC as decimal strings. Persist money as integer paise; quantity/rate/discount%/tax% use the fixed scales defined in DECISIONS D-004/D-005 (`toPaise`, `toMillis`, `toHundredths`). Convert only at the repository boundary.
- All rounding uses the engine's `ROUND_HALF_UP` points (`quantizeMoney`, `quantizeQuantity`, `roundToRupee`). Do not round ad hoc with `Math.round` or `toFixed` on floats.
- Converting an exact decimal to `number` is allowed only for charts and other display, never before further money arithmetic.

## Structure and purity

- Keep functions small and deterministic. Prefer pure functions for calculations (no I/O, no clock, no randomness); inject `Clock` where time matters.
- Prefer immutable data for finalized/domain values (`readonly`, new objects instead of mutation).
- No global mutable state. No service locator. Dependencies are injected through the composition root.
- Avoid duplicated business logic; there is one calculation engine and one numbering service.

## Boundaries

- No SQL in renderer code or services that have a repository. No GST/financial calculations in React components; put them in `src/shared/domain` and test them there.
- The PDF renderer receives a prepared DTO; it does not access the DB or recalculate.
- Use parameterized SQL only (`?` or `@name` placeholders); never build SQL by string concatenation of user input.
- The renderer talks to main only through `window.api`; new capabilities need a channel in `IpcChannel`, a preload method, and validation in the main-process handler.

## React

- Function components and hooks. Data loads handle failure (show `LoadError` or a toast) and never leave a screen stuck loading.
- Effects that subscribe or start timers return a cleanup function.
- Use the shared UI kit (`components/ui.tsx`, `Modal`, `Toast`) instead of `alert()`; give inputs a linked label and icon-only buttons an `aria-label`.

## Errors and logging

- Throw typed domain/application errors; translate them to `IpcResult` error codes in the IPC handler and to user-friendly messages in the UI. Never surface raw stack traces in normal UI.
- Log locally only. Never log PINs, passwords, credentials, or unnecessary personal data.

## Change discipline

- Do not silently change product requirements or decisions. If a change is needed, update DECISIONS.md / OPEN_QUESTIONS.md and the affected spec.
- Do not implement unrelated features or add dependencies without a confirmed requirement.
- Preserve existing passing tests when modifying code; do not suppress type/lint errors without a written justification.
