import axe from 'axe-core';

/**
 * Accessibility check with axe-core for jsdom tests. jsdom has no layout or
 * paint, so rules that need rendered geometry or colours (contrast, target
 * size, scrollable-region focus) are switched off; they belong to the packaged
 * app's manual check. Everything else axe knows about is checked.
 */
const NO_LAYOUT_RULES = ['color-contrast', 'target-size', 'scrollable-region-focusable'];

export interface AxeFinding {
  rule: string;
  impact: string | null | undefined;
  help: string;
  targets: string[];
}

export async function axeFindings(root: Element = document.body): Promise<AxeFinding[]> {
  const result = await axe.run(root, {
    rules: Object.fromEntries(NO_LAYOUT_RULES.map((id) => [id, { enabled: false }])),
    resultTypes: ['violations'],
  });
  return result.violations.map((v) => ({
    rule: v.id,
    impact: v.impact,
    help: v.help,
    targets: v.nodes.map((n) => n.target.join(' ')),
  }));
}
