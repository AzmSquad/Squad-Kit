import { useAct } from '../lib/data';
import { useStudioOn } from '../lib/studio-switch';
import { Cmd } from './ui';

/** The project's on and off settings, on the Settings page. Each is saved in the project's settings, for the whole team. */

/** The Studio's off switch (src/board/studio-switch.ts): off by default, so a project that never chose has no Studio. */
export function StudioSetting() {
  const act = useAct();
  const on = useStudioOn() === true;
  return (
    <div className="maprow" style={{ alignItems: 'center' }}>
      <b>Studio</b>
      <span style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <button
          className="btn sm"
          disabled={act.isPending}
          onClick={() => act.mutate({ path: '/api/v1/settings', method: 'PUT', body: { studio: !on }, done: on ? 'The Studio is off' : 'The Studio is on' })}
        >
          {on ? 'On: turn it off' : 'Off: turn it on'}
        </button>
        <span className="note">
          {on
            ? 'The Studio is in the sidebar, and a new story can ask for a design from it.'
            : 'The Studio is hidden: no page in the sidebar, and new stories ask for no design. Sketches already made are kept.'}{' '}
          Saved in the project's settings, for the whole team.
        </span>
        <Cmd text={`squad config set studio ${on ? 'off' : 'on'}`} />
      </span>
    </div>
  );
}

/** Whether a new story may be built without new tests, or every story writes them. Shared with the team through git. */
export function NewTestsSetting({ always }: { always: boolean }) {
  const act = useAct();
  return (
    <div className="maprow" style={{ alignItems: 'center' }}>
      <b>New tests</b>
      <span style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <button
          className="btn sm"
          onClick={() =>
            act.mutate({
              path: '/api/v1/settings',
              method: 'PUT',
              body: { alwaysNewTests: !always },
              done: always ? 'Each new story can be built without new tests again' : 'Every new story writes new tests now',
            })
          }
        >
          {always ? 'Always: let each story choose' : 'Each story chooses: make it always'}
        </button>
        <span className="note">
          {always
            ? 'Every story writes new tests, so the new story form has no "Write new tests" switch.'
            : 'The new story form has a "Write new tests" switch, on by default. Turned off, the Builder writes no new tests; the checks, the review and the proof still run.'}{' '}
          Saved in the project's settings, for the whole team.
        </span>
        <Cmd text={`squad config set new-tests ${always ? 'switch' : 'always'}`} />
      </span>
    </div>
  );
}
