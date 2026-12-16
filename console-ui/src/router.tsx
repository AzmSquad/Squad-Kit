import { createRootRoute, createRoute, createRouter, redirect } from '@tanstack/react-router';
import { Shell } from './components/Shell';
import { CrashPage } from './components/Crash';
import { BoardPage } from './pages/Board';
import type { DrawerTab } from './pages/TicketDrawer';
import { ProofPage } from './pages/Proof';
import { ReleasesPage } from './pages/Releases';
import { BacklogPage } from './pages/Backlog';
import { ArchitecturePage, type ArchView } from './pages/Architecture';
import { BugsPage, InboxPage, SettingsPage } from './pages/Pages';
import { HarnessPage, type HarnessTab } from './pages/Harness';
import { HomePage } from './pages/Home';
import { PROJECT, PROJECT_BASE } from './api/client';
import { ConversationsPage } from './pages/Conversations';
import { OverviewPage } from './pages/Overview';
import { SetupPage } from './pages/Setup';
import { BreakdownPage, RequirementsPage } from './pages/Requirements';
import { ToolsPage } from './pages/Tools';
import { LeadPage } from './pages/Lead';
import { ConnectionsPage } from './pages/Connections';
import { ContributePage } from './pages/Contribute';
// Each Studio page only while the Studio is on in this project (pages/studio/StudioGate).
import { DesignSystemPageRoute, SketchWorkspacePage, StudioPage } from './pages/studio/StudioGate';
import { sketchSearchFrom, studioSearchFrom } from './lib/studio-search';

// One app, many projects (ADR-001): a project's pages sit under /p/<project id>/ (the router's base), and the app's
// Home, with every project and one Waiting for you list, at /.
const rootRoute = createRootRoute({
  component: PROJECT ? Shell : HomePage,
  beforeLoad: ({ location }) => {
    if (!PROJECT && location.pathname !== '/') throw redirect({ to: '/' });
  },
});

const index = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  beforeLoad: () => {
    // The Overview is the project's home: the handover the first time, then the project at a glance.
    if (PROJECT) throw redirect({ to: '/overview' });
  },
});
// The first run, full page: squad-kit gets to know the project, step by step.
const setup = createRoute({ getParentRoute: () => rootRoute, path: '/setup', component: SetupPage });
const overview = createRoute({ getParentRoute: () => rootRoute, path: '/overview', component: OverviewPage });

// Requirements: every BRD added, and one breakdown. `item` opens a part (a link can open S-14), `ticket` a story's ticket.
const requirements = createRoute({ getParentRoute: () => rootRoute, path: '/requirements', component: RequirementsPage });
const breakdown = createRoute({
  getParentRoute: () => rootRoute,
  path: '/requirements/$id',
  validateSearch: (s: Record<string, unknown>): { item?: string; view?: 'map'; ticket?: string; decided?: boolean } => ({
    item: typeof s.item === 'string' && s.item ? s.item : undefined,
    view: s.view === 'map' ? 'map' : undefined,
    ticket: typeof s.ticket === 'string' && s.ticket ? s.ticket : undefined,
    decided: s.decided === true || s.decided === 'true' ? true : undefined,
  }),
  component: BreakdownPage,
});

const board = createRoute({
  getParentRoute: () => rootRoute,
  path: '/board',
  // `t` is taken by the session token in the URL, so the open ticket uses `ticket`, and `tab` the tab it opens on.
  validateSearch: (s: Record<string, unknown>): { ticket?: string; tab?: DrawerTab; view?: 'mine' | 'bugs'; write?: 1 } => ({
    ticket: typeof s.ticket === 'string' && s.ticket ? s.ticket : undefined,
    tab: s.tab === 'story' || s.tab === 'plan' || s.tab === 'proof' ? s.tab : undefined,
    view: s.view === 'mine' || s.view === 'bugs' ? s.view : undefined,
    write: s.write === 1 || s.write === '1' ? 1 : undefined,
  }),
  component: BoardPage,
});

const proof = createRoute({ getParentRoute: () => rootRoute, path: '/tickets/$id/proof', component: ProofPage });
const backlog = createRoute({ getParentRoute: () => rootRoute, path: '/backlog', component: BacklogPage });
const inbox = createRoute({ getParentRoute: () => rootRoute, path: '/inbox', component: InboxPage });
const releases = createRoute({ getParentRoute: () => rootRoute, path: '/releases', component: ReleasesPage });
// Decisions now live on the Architecture page; old links still work.
const decisions = createRoute({
  getParentRoute: () => rootRoute,
  path: '/decisions',
  beforeLoad: () => {
    throw redirect({ to: '/architecture', search: { view: 'list' } });
  },
});
const architecture = createRoute({
  getParentRoute: () => rootRoute,
  path: '/architecture',
  validateSearch: (s: Record<string, unknown>): { adr?: string; view?: ArchView } => ({
    adr: typeof s.adr === 'string' && s.adr ? s.adr : undefined,
    view: ['timeline', 'stack', 'list', 'project', 'lessons'].includes(s.view as string) ? (s.view as ArchView) : undefined,
  }),
  component: ArchitecturePage,
});
// The Studio: sketches and design systems. Its tab stays in the browser tab, not in the address (lib/studio). Its
// search and filters are in the address (AB-132.1): `q` the words, `ds` a design system (lib/studio-search).
const studio = createRoute({ getParentRoute: () => rootRoute, path: '/studio', validateSearch: studioSearchFrom, component: StudioPage });
// One sketch's workspace, opened by the start page's Send and from the list of sketches. `screen` opens it at one screen.
const sketch = createRoute({ getParentRoute: () => rootRoute, path: '/studio/sketches/$id', validateSearch: sketchSearchFrom, component: SketchWorkspacePage });
// One design system's page with the chat beside it, opened from its card.
const designSystem = createRoute({ getParentRoute: () => rootRoute, path: '/studio/design-systems/$id', component: DesignSystemPageRoute });
// Every talk with an agent, full screen. `ticket` picks the talk.
const conversations = createRoute({
  getParentRoute: () => rootRoute,
  path: '/conversations',
  validateSearch: (s: Record<string, unknown>): { ticket?: string } => ({ ticket: typeof s.ticket === 'string' && s.ticket ? s.ticket : undefined }),
  component: ConversationsPage,
});
const bugs = createRoute({ getParentRoute: () => rootRoute, path: '/bugs', component: BugsPage });
const harness = createRoute({
  getParentRoute: () => rootRoute,
  path: '/harness',
  validateSearch: (s: Record<string, unknown>): { tab?: HarnessTab } => ({
    tab: ['compare', 'limits', 'safety', 'agents', 'additions'].includes(s.tab as string) ? (s.tab as HarnessTab) : undefined,
  }),
  component: HarnessPage,
});
// The page that was here is the Harness page's Agents tab now; old links still work.
const squad = createRoute({
  getParentRoute: () => rootRoute,
  path: '/squad',
  beforeLoad: () => {
    throw redirect({ to: '/harness', search: { tab: 'agents' } });
  },
});
const settings = createRoute({ getParentRoute: () => rootRoute, path: '/settings', component: SettingsPage });
// What this project needs on this computer. A stopped story links to its tool's line: /tools#flutter.
const tools = createRoute({ getParentRoute: () => rootRoute, path: '/tools', component: ToolsPage });
// The outside tools this project works with: sign in, the steps, disconnect.
const connections = createRoute({ getParentRoute: () => rootRoute, path: '/connections', component: ConnectionsPage });
// squad-kit's own code: the contribution assistant, from set up to the first pull request.
const contribute = createRoute({ getParentRoute: () => rootRoute, path: '/contribute', component: ContributePage });
// The Squad lead: one contact for the whole project. `c` opens a conversation.
const lead = createRoute({
  getParentRoute: () => rootRoute,
  path: '/lead',
  validateSearch: (s: Record<string, unknown>): { c?: string } => ({ c: typeof s.c === 'string' && /^[\w-]{1,64}$/.test(s.c) ? s.c : undefined }),
  component: LeadPage,
});

const routeTree = rootRoute.addChildren([index, setup, overview, requirements, breakdown, board, backlog, proof, inbox, conversations, releases, decisions, architecture, studio, sketch, designSystem, bugs, harness, squad, tools, connections, contribute, lead, settings]);

export const router = createRouter({ routeTree, defaultPreload: false, basepath: PROJECT_BASE || '/', defaultErrorComponent: CrashPage });

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router;
  }
}
