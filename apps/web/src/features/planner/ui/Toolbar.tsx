/**
 * The tools as a floating capsule: a column on the left on wide screens, a
 * row at the bottom on narrow ones. Tooltips name the keyboard shortcut.
 */
import { Icon, type IconName } from '../../../components/Icon';
import { useT, type TKey } from '../../../i18n';
import { setTool, useEditor, type Tool } from '../store';

export const TOOLS: Array<{ tool: Tool; icon: IconName; key: string; label: TKey; group: number }> = [
  { tool: 'select', icon: 'cursor', key: 'V', label: 'planner.tools.select', group: 0 },
  { tool: 'wall', icon: 'wall', key: 'W', label: 'planner.tools.wall', group: 1 },
  { tool: 'box', icon: 'rectangle', key: 'R', label: 'planner.tools.box', group: 1 },
  { tool: 'room', icon: 'roomTap', key: 'M', label: 'planner.tools.room', group: 1 },
  { tool: 'door', icon: 'doorPlan', key: 'D', label: 'planner.tools.door', group: 2 },
  { tool: 'window', icon: 'windowPlan', key: 'N', label: 'planner.tools.window', group: 2 },
  { tool: 'opening', icon: 'openingPlan', key: 'O', label: 'planner.tools.opening', group: 2 },
  { tool: 'slidingDoor', icon: 'slidingPlan', key: 'S', label: 'planner.tools.slidingDoor', group: 2 },
  { tool: 'delete', icon: 'trash', key: 'X', label: 'planner.tools.delete', group: 3 },
];

export function Toolbar({ orientation }: { orientation: 'vertical' | 'horizontal' }) {
  const t = useT();
  const tool = useEditor((s) => s.tool);
  const imageMode = useEditor((s) => s.imageMode);
  return (
    <div className={`pl-toolbar pl-toolbar--${orientation}`} role="toolbar" aria-label={t('planner.tools.label')} aria-orientation={orientation}>
      {TOOLS.map((item, i) => {
        const active = !imageMode && tool === item.tool;
        const label = t(item.label);
        const title = t('planner.tools.withKey', { name: label, key: item.key });
        return (
          <span key={item.tool} className="pl-toolbar__slot">
            {i > 0 && TOOLS[i - 1]!.group !== item.group && <span className="pl-toolbar__divider" aria-hidden="true" />}
            <button
              type="button"
              className={`pl-tool${active ? ' is-active' : ''}${item.tool === 'delete' ? ' pl-tool--danger' : ''}`}
              aria-pressed={active}
              aria-label={label}
              title={title}
              aria-keyshortcuts={item.key}
              onClick={() => setTool(item.tool)}
            >
              <Icon name={item.icon} size={22} />
              <span className="pl-tool__label">{label}</span>
            </button>
          </span>
        );
      })}
    </div>
  );
}
