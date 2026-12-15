import { SURFACE_ATTRIBUTES } from "../surfaces/attributes.ts"

/** Stylesheet of the Mods page (docs/adr/0031), on the kit's tokens. */
const PAGE = `
[data-chatgpt-mod-settings-list]:empty { display: none; }
.cgm-mods__header { display: grid; justify-items: start; gap: 8px; min-width: 0; }
.cgm-mods__header[data-view="detail"] { gap: 4px; margin-bottom: 24px; }
.cgm-mods__header > h1 { margin: 0; max-width: 100%; overflow-wrap: anywhere; }
.cgm-mods__intro {
  margin: 0;
  color: var(--cgm-text-secondary);
  font-size: var(--cgm-text-sm);
  line-height: var(--cgm-leading-sm);
}
.cgm-mods__heading {
  margin: 0;
  color: var(--cgm-text);
  font-size: var(--cgm-text-base);
  font-weight: var(--cgm-font-weight-medium);
  line-height: var(--cgm-leading-base);
}
.cgm-mods__general { margin-top: 24px; }
.cgm-mods__back { margin-inline-start: -8px; color: var(--cgm-text-secondary); }
.cgm-mods__title:focus { outline: none; }
.cgm-mods__list { display: grid; gap: 12px; margin-top: 32px; }
.cgm-mods__list .cgm-search { margin: 0; }
.cgm-mods__list-header { display: flex; align-items: baseline; gap: 8px; }
.cgm-mods__count {
  color: var(--cgm-text-tertiary);
  font-size: var(--cgm-text-sm);
  font-variant-numeric: tabular-nums;
}
.cgm-mods__rows { display: grid; gap: 2px; margin: 0 -8px; padding: 0; list-style: none; }
.cgm-mods__row {
  appearance: none;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  min-height: 44px;
  margin: 0;
  padding: 6px 8px;
  border: 0;
  border-radius: var(--cgm-radius-lg);
  background: transparent;
  color: var(--cgm-text);
  font: inherit;
  font-size: var(--cgm-text-sm);
  line-height: var(--cgm-leading-sm);
  text-align: start;
  cursor: pointer;
  transition: background-color var(--cgm-duration-fast) var(--cgm-ease-out);
}
.cgm-mods__row:hover { background: var(--cgm-fill-hover); }
.cgm-mods__row:active { background: var(--cgm-fill-active); transition-duration: 0s; }
.cgm-mods__row:focus { outline: none; }
.cgm-mods__row:focus-visible { outline: 2px solid var(--cgm-ring); outline-offset: -2px; }
.cgm-mods__tile {
  display: inline-grid;
  flex-shrink: 0;
  place-items: center;
  width: 28px;
  height: 28px;
  border-radius: var(--cgm-radius-md);
  background: var(--cgm-surface-secondary);
  box-shadow: inset 0 0 0 1px var(--cgm-border);
  color: var(--cgm-text-secondary);
  font-weight: var(--cgm-font-weight-semibold);
}
.cgm-mods__name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  font-weight: var(--cgm-font-weight-medium);
  text-overflow: ellipsis;
  white-space: nowrap;
}
.cgm-mods__chevron { flex-shrink: 0; width: 16px; height: 16px; color: var(--cgm-text-tertiary); }
.cgm-mods__empty { margin: 0; color: var(--cgm-text-tertiary); font-size: var(--cgm-text-sm); }
@media (prefers-reduced-motion: reduce) {
  .cgm-mods__row { transition: none; }
}
`

/**
 * The page's stylesheet. The core's section stays mounted on a mod's page but hidden, so that the
 * list comes back exactly as it was left.
 */
export const modsPageStyle = (coreId: string) =>
  `[data-chatgpt-mod-settings-page][data-view="detail"] [${SURFACE_ATTRIBUTES.section}="${coreId}"] {
  display: none;
}
${PAGE}`
