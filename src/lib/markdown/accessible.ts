import { defineHastPlugin } from 'satteri';
import type { Hast } from '../blocks/shared.ts';

/**
 * Two things Markdown renders that a keyboard or a screen reader cannot use as they come:
 *
 *   | a | b |     a wide table scrolls sideways inside the article, which without a mouse only
 *                 works once the table has focus
 *   - [x] done    the checkbox of a task list has no name; it is told apart as done or not done
 */
export const accessible = defineHastPlugin({
  name: 'pwnarealm-accessible',
  element: [
    {
      filter: ['table'],
      visit(node, ctx) {
        if (node.properties.tabIndex === undefined) ctx.setProperty(node, 'tabIndex', 0);
      },
    },
    {
      filter: ['input'],
      visit(node, ctx) {
        const { type, checked, ariaLabel } = node.properties;
        const item = ctx.parent(node) as Hast | undefined;
        const classes = item?.properties?.className;
        // Only the boxes Markdown made: a quiz has checkboxes too, and labels of its own.
        if (type !== 'checkbox' || ariaLabel !== undefined || !Array.isArray(classes) || !classes.includes('task-list-item')) return;
        ctx.setProperty(node, 'ariaLabel', checked ? 'ทำแล้ว' : 'ยังไม่ได้ทำ');
      },
    },
  ],
});
