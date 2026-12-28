import { describe, expect, it } from 'vitest';
import { menu, navigableTargets } from '../menuConfig';

const washing = () => menu.find((category) => category.key === 'washing');
const visibleItems = () => washing().items.filter((item) => !item.sidebarHidden);

describe('Washing Plan navigation', () => {
  it('exposes one direct Washing Plan sidebar item', () => {
    expect(visibleItems()).toHaveLength(1);
    expect(visibleItems()[0]).toMatchObject({
      key: 'washing-plan',
      label: 'Washing Plan',
      variant: 'washing-plan-tabs',
    });
  });

  it('keeps the previous section URLs routable as tabs', () => {
    const paths = navigableTargets().map((target) => target.path);
    for (const key of ['washing-plan', 'send-to-washing', 'received-from-washing', 'washing-status', 'washing-report']) {
      expect(paths).toContain(`/washing/${key}`);
    }
  });
});
