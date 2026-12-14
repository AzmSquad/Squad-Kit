import type { ReactNode } from 'react';
import { Palette } from 'lucide-react';
import { useAct } from '../../lib/data';
import { useStudioOn } from '../../lib/studio-switch';
import { Cmd } from '../../components/ui';
import { StudioPage as Studio } from '../Studio';
import { SketchWorkspacePage as SketchWorkspace } from './SketchWorkspace';
import { DesignSystemPageRoute as DesignSystem } from './DesignSystemPage';

/**
 * The Studio's pages as the router opens them: each one only while the Studio is on in this project. Off, an address
 * typed or kept from before shows that it is off and how to turn it on, instead of a page whose every call is refused.
 */

function StudioOff() {
  const act = useAct();
  return (
    <div className="box" style={{ maxWidth: 560, margin: '48px auto', padding: 24 }}>
      <h2 style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 0 }}>
        <Palette size={18} /> The Studio is off
      </h2>
      <p className="note">The Studio is hidden in this project. Turn it on to draw sketches with the AI Designer and pick designs for new stories. It is saved in the project's settings, for the whole team.</p>
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <button className="btn pri" disabled={act.isPending} onClick={() => act.mutate({ path: '/api/v1/settings', method: 'PUT', body: { studio: true }, done: 'The Studio is on' })}>
          Turn the Studio on
        </button>
        <Cmd text="squad config set studio on" />
      </div>
    </div>
  );
}

function StudioGate({ children }: { children: ReactNode }) {
  const on = useStudioOn();
  if (on === undefined) return null;
  return on ? <>{children}</> : <StudioOff />;
}

export function StudioPage() {
  return (
    <StudioGate>
      <Studio />
    </StudioGate>
  );
}

export function SketchWorkspacePage() {
  return (
    <StudioGate>
      <SketchWorkspace />
    </StudioGate>
  );
}

export function DesignSystemPageRoute() {
  return (
    <StudioGate>
      <DesignSystem />
    </StudioGate>
  );
}
