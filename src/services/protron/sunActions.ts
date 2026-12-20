/**
 * Protron's actions for the sun dashboard: where to look. All `read` tier —
 * they only move the map and the side panel, never change data — so the live
 * model can call them while it talks ("Let's look at Northside Motors…").
 *
 * Add to the registry in actions.ts:
 *   import { SUN_ACTIONS } from './sunActions';
 *   export const ACTIONS: ActionDef[] = [ …existing…, ...SUN_ACTIONS ];
 *
 * Workspace ids and service ids come from the list the model is given with
 * look_at_screen on the dashboard (screen.ts reads the side panel; the page
 * also puts `data-sun-ids` on the stage, see README).
 */
import type { ActionDef } from './actions';
import { SUN_EVENT, type LiveState, type SunCommand } from '../../components/ProtronSun/types';
import { SERVICES } from '../../components/ProtronSun/services';

const send = (cmd: SunCommand) => window.dispatchEvent(new CustomEvent(SUN_EVENT, { detail: cmd }));

/**
 * For action handlers that change a piece of work while its live screen is
 * open (an email's subject, a listing's fields): shows Protron's pointer, the
 * words it types and a line on what happened. Call with null when done.
 * Only after the change really happened (or is a draft) — the screen shows it
 * as the customer's work.
 */
export const showLive = (state: LiveState | null) => send({ type: 'liveState', state });
const onDashboard = () => location.pathname === '/';
const serviceIds = () => SERVICES.map(s => s.id);

export const SUN_ACTIONS: ActionDef[] = [
  {
    name: 'sun_overview',
    title: 'Show all workspaces',
    description: 'On the dashboard, zoom out to the sun with every business workspace and service.',
    module: 'dashboard',
    tier: 'read',
    params: {},
    run: async (_a, ctx) => {
      if (!onDashboard()) ctx.navigate('/');
      send({ type: 'overview' });
      return { ok: true, message: 'Showing all your workspaces.' };
    },
  },
  {
    name: 'sun_open_workspace',
    title: 'Open a workspace on the map',
    description: 'On the dashboard, fly to one business workspace\'s work block. Optional `service` picks its card; `item` opens that piece of work\'s live screen beside the block (ids from the dashboard).',
    module: 'dashboard',
    tier: 'read',
    params: {
      workspace: { type: 'string', required: true, max: 80, desc: 'business workspace id' },
      service: { type: 'enum', values: serviceIds, desc: 'service id' },
      item: { type: 'string', max: 80, desc: 'work item id' },
    },
    run: async (a, ctx) => {
      if (!onDashboard()) ctx.navigate('/');
      send({ type: 'focusWorkspace', workspaceId: String(a.workspace), serviceId: a.service ? String(a.service) : undefined, itemId: a.item ? String(a.item) : undefined });
      return { ok: true, message: 'Opened it on the map.' };
    },
  },
  {
    name: 'sun_show_service',
    title: 'Show a service on the map',
    description: 'On the dashboard, light up one built-in service and every workspace that uses it.',
    module: 'dashboard',
    tier: 'read',
    params: { service: { type: 'enum', required: true, values: serviceIds, desc: 'service id' } },
    run: async (a, ctx) => {
      if (!onDashboard()) ctx.navigate('/');
      send({ type: 'focusService', serviceId: String(a.service) });
      return { ok: true, message: 'Showing it on the map.' };
    },
  },
];
