import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useNavigate, useSearch } from '@tanstack/react-router';
import { Search } from 'lucide-react';
import { PROJECT, api } from '../api/client';
import {
  DESIGN_SYSTEMS_PATH,
  SKETCHES_PATH,
  STUDIO_TABS,
  VIEW_SIZES,
  coverPath,
  designSystemsKey,
  editedText,
  isColorValue,
  readStudioTab,
  saveStudioTab,
  screensText,
  sealedHtml,
  sketchesKey,
  usedByText,
  type DesignSystemCard,
  type DesignSystemList,
  type SketchCover,
  type SketchRow,
  type StudioTab,
} from '../lib/studio';
import { SketchMenu } from './studio/SketchMenu';
import { NewSketchButton, StartSketch } from './studio/StartSketch';
import { DesignSystemsSkeleton, SketchesSkeleton } from './studio/Skeletons';
import { useMarkStudioSeen } from '../lib/studio-seen';
import { designSystemsFuture } from '../lib/studio-future';
import { findSketches, hasStudioSearch, studioSearchFrom, withSearch, type FoundSketch, type StudioSearch } from '../lib/studio-search';

/** A Studio tab that is Future (US-60, AB-185.1): faded, with the Future pill, and it does not open. */
const isFutureTab = (t: StudioTab) => t === 'systems' && designSystemsFuture();

/* ── Studio: the project's sketches and design systems ──
   The tab the person last used stays in this browser tab, one per project (lib/studio). Both tabs read from the board
   server; opening the page or switching tabs saves nothing, so it creates nothing on disk. With no sketch yet, the
   Sketches tab is the start page (US-05): its Send is the one thing here that makes something, the first sketch. */

export function StudioPage({ project = PROJECT ?? '' }: { project?: string }) {
  // Opening any Studio page, a sketch from a link too, takes the sidebar's New away (AB-178.1).
  useMarkStudioSeen(project);
  // The search and filters live in the address (US-07, AB-132.1); a link that carries one opens on Sketches.
  const address = studioSearchFrom(useSearch({ strict: false }) as Record<string, unknown>);
  const navigate = useNavigate();
  const [tab, setTab] = useState<StudioTab>(() => (hasStudioSearch(address) ? 'sketches' : readStudioTab(project)));
  // The box's words, shown at once as typed; each change is written to the address too, without a Back step.
  const [words, setWords] = useState(address.q ?? '');
  // The words the box itself wrote to the address and the address has not shown yet (US-62). The address can lag a
  // few letters behind fast typing, so these are kept in order until the address catches up with each one.
  const wrote = useRef<string[]>([]);
  const search: StudioSearch = withSearch(address, { q: words });
  const changeSearch = (change: Partial<StudioSearch>) => {
    const next = withSearch(search, change);
    if ('q' in change) {
      setWords(change.q ?? '');
      wrote.current.push(next.q ?? '');
    }
    void navigate({ to: '/studio', search: next, replace: true });
  };
  // A change to the address's words that the box did not write (the sidebar's Studio, a link, Back or Forward) sets
  // the box to those words, or empties it when the address has none (US-62). Words from outside open the Sketches
  // tab, as a link does when the page opens; like it, that saves no tab.
  const outside = address.q ?? '';
  useEffect(() => {
    const at = wrote.current.indexOf(outside);
    if (at >= 0) {
      wrote.current.splice(0, at + 1);
      return;
    }
    wrote.current = [];
    setWords(outside);
    if (hasStudioSearch({ q: outside })) setTab('sketches');
  }, [outside]);
  // New sketch's start page over the cards (US-08): this page's own choice, saved nowhere.
  const [starting, setStarting] = useState(false);
  // The start page hides the search box, so New sketch also takes the search and the filter out of the box and the
  // address (US-62): the address never keeps a search that nothing on the page shows.
  const startSketch = () => {
    if (words || address.q || address.ds) changeSearch({ q: '', ds: '' });
    setStarting(true);
  };
  const list = useSketches(project);
  const pick = (t: StudioTab) => {
    // A tab that is Future (US-60, AB-185.1) does not open.
    if (isFutureTab(t)) return;
    setTab(t);
    saveStudioTab(project, t);
  };
  // New sketch sits in the tabs row, at its other end (US-60): on Sketches, once there are cards to start over.
  // The search box (US-07) shows with it, beside the tabs, while the Sketches tab shows cards.
  const newSketch = tab === 'sketches' && !starting && (list.data?.sketches.length ?? 0) > 0;

  return (
    <>
      {/* The title, then the two tabs as one segmented control, the selected one raised (US-53), and New sketch at the
          row's other end (US-60). The row wraps on a narrow window, so nothing overlaps. */}
      <div className="top studio-top">
        <h1>Studio</h1>
        <div className="seg studio-seg" role="tablist" aria-label="Studio">
          {STUDIO_TABS.map((t) =>
            isFutureTab(t.id) ? (
              <button key={t.id} id={`studio-tab-${t.id}`} type="button" role="tab" aria-selected={false} aria-disabled="true" className="studio-tab-future" title="Coming in a later version" onClick={() => pick(t.id)}>
                {t.label}
                <span className="sk-future">Future</span>
              </button>
            ) : (
              <button key={t.id} id={`studio-tab-${t.id}`} type="button" role="tab" aria-selected={tab === t.id} aria-controls="studio-panel" className={tab === t.id ? 'on' : ''} onClick={() => pick(t.id)}>
                {t.label}
              </button>
            ),
          )}
        </div>
        {newSketch && (
          <label className="studio-search">
            <Search size={15} aria-hidden="true" />
            <input type="search" value={words} placeholder="Search sketches and screens" aria-label="Search sketches and screens" dir="auto" onChange={(e) => changeSearch({ q: e.target.value })} />
          </label>
        )}
        {newSketch && (
          <div className="studio-top-end">
            <NewSketchButton onClick={startSketch} />
          </div>
        )}
      </div>
      <div className="scroll">
        <div className="page" id="studio-panel" role="tabpanel" aria-labelledby={`studio-tab-${tab}`}>
          {tab === 'systems' ? (
            <DesignSystems project={project} />
          ) : (
            <Sketches project={project} starting={starting} onStarting={setStarting} onSetUpDesignSystem={() => pick('systems')} search={search} onSearch={changeSearch} />
          )}
        </div>
      </div>
    </>
  );
}

function useSketches(project: string) {
  return useQuery({ queryKey: sketchesKey(project), queryFn: () => api<{ sketches: SketchRow[] }>(SKETCHES_PATH) });
}

function useDesignSystems(project: string) {
  return useQuery({ queryKey: designSystemsKey(project), queryFn: () => api<DesignSystemList>(DESIGN_SYSTEMS_PATH) });
}

/**
 * The Sketches tab: the start page while the project has no sketch, then a card per sketch, newest edit first (US-06).
 * New sketch (US-08), in the tabs row (US-60), opens the same start page over the cards; it is this page's own choice
 * and saves nothing.
 */
function Sketches({
  project,
  starting,
  onStarting,
  onSetUpDesignSystem,
  search,
  onSearch,
}: {
  project: string;
  starting: boolean;
  onStarting(on: boolean): void;
  onSetUpDesignSystem: () => void;
  search: StudioSearch;
  onSearch(change: Partial<StudioSearch>): void;
}) {
  const list = useSketches(project);
  const systems = useDesignSystems(project);
  // A refused Duplicate, in the server's words, until the next action.
  const [problem, setProblem] = useState<string | null>(null);
  if (list.isPending) return <SketchesSkeleton />;
  if (list.isError) return <p className="note bad">{list.error.message}</p>;
  const sketches = list.data.sketches;
  if (!sketches.length || starting) {
    // The line about design systems shows only once the list says there are none: never while it is read.
    const noDesignSystem = systems.isSuccess && systems.data.designSystems.length === 0;
    // The design systems give the start page's chips (US-08): the default one and its frames.
    // Until they are read (or when they cannot be), Send leaves them to the server: the default and its frames.
    const listed = systems.isSuccess ? systems.data.designSystems : undefined;
    return <StartSketch project={project} noDesignSystem={noDesignSystem} onSetUpDesignSystem={onSetUpDesignSystem} systems={listed} onBack={sketches.length ? () => onStarting(false) : undefined} />;
  }
  // The search and the design system filter (US-07) keep only the cards that match; the server's list is not changed.
  const found = findSketches(sketches, search);
  return (
    <>
      {problem && (
        <p className="note bad sk-problem" role="alert">
          {problem}
        </p>
      )}
      <DesignSystemFilter project={project} chosen={search.ds} onChoose={(ds) => onSearch({ ds })} />
      {found.length ? (
        <ul className="sk-cards" aria-label="Sketches">
          {found.map((f) => (
            <SketchCardView key={f.sketch.id} project={project} sketch={f.sketch} matches={f.screens} onProblem={setProblem} />
          ))}
        </ul>
      ) : (
        <div className="studio-empty sk-no-match" role="status">
          <p className="sk-no-match-title">No match</p>
          <p className="note">No sketch or screen matches this search.</p>
          <button type="button" className="btn" onClick={() => onSearch({ q: '', ds: '' })}>
            Clear filters
          </button>
        </div>
      )}
    </>
  );
}

/**
 * One sketch's card: its first screen small (desktop and mobile, as it has them), its name, screens, design system
 * and last edit. The whole card is one link to the sketch; its ⋯ menu (US-13) sits on top of it, with
 * Rename, Duplicate and Delete. A card found by its screens (US-07) shows them on a "Matches:" line, each a link to
 * that screen; the line sits outside the card's main link, the way the ⋯ menu does.
 */
function SketchCardView({ project, sketch, matches = [], onProblem }: { project: string; sketch: SketchRow; matches?: FoundSketch['screens']; onProblem(text: string | null): void }) {
  const card = sketch.card;
  const screens = card?.screens ?? sketch.screens.length;
  const designSystem = card ? card.designSystem : sketch.designSystem ? (sketch.designSystem.name ?? sketch.designSystem.id) : null;
  const edited = editedText(card?.edited);
  return (
    <li className={matches.length ? 'sk-card has-matches' : 'sk-card'}>
      <Link to="/studio/sketches/$id" params={{ id: sketch.id }} className="sk-card-link">
        <Thumbnails project={project} sketch={sketch} />
        <span className="sk-card-body">
          <span className="sk-card-name" dir="auto">
            {sketch.name}
          </span>
          <span className="sk-card-facts">
            <span className="sk-card-screens">{screensText(screens)}</span>
          </span>
          {/* Hidden while design systems are Future (US-60, AB-185.1). */}
          {!designSystemsFuture() && (
            <span className="sk-card-ds" dir="auto">
              {designSystem ?? 'No design system'}
            </span>
          )}
          {edited && (
            <span className="sk-card-edited" dir="auto">
              {edited}
            </span>
          )}
        </span>
      </Link>
      {matches.length > 0 && (
        <p className="sk-card-matches">
          <span>Matches:</span>
          {matches.map((x) => (
            <Link key={x.id} to="/studio/sketches/$id" params={{ id: sketch.id }} search={{ screen: x.id }} className="sk-card-match" dir="auto">
              {x.name}
            </Link>
          ))}
        </p>
      )}
      <SketchMenu project={project} sketch={{ id: sketch.id, name: sketch.name, stamp: sketch.stamp, screens }} onProblem={onProblem} />
    </li>
  );
}

/**
 * The design system filter (US-07): "All systems", then one choice per design system, kept in the address as `ds`.
 * It reads the one Future switch (AB-185.1): while design systems are Future it is not drawn at all.
 */
function DesignSystemFilter({ project, chosen, onChoose }: { project: string; chosen: string | undefined; onChoose(ds: string): void }) {
  const systems = useDesignSystems(project);
  if (designSystemsFuture() || !systems.isSuccess || !systems.data.designSystems.length) return null;
  const options = [{ id: '', name: 'All systems' }, ...systems.data.designSystems.map((ds) => ({ id: ds.id, name: ds.name }))];
  const on = chosen ?? '';
  return (
    <div className="sk-filters">
      <div className="seg sk-filter" role="group" aria-label="Design system">
        {options.map((o) => (
          <button key={o.id || 'all'} type="button" aria-pressed={o.id === on} className={o.id === on ? 'on' : ''} dir="auto" onClick={() => onChoose(o.id)}>
            {o.name}
          </button>
        ))}
      </div>
    </div>
  );
}

/** The first screen small, one picture per view it has. With no drawing yet, one plain placeholder. */
function Thumbnails({ project, sketch }: { project: string; sketch: SketchRow }) {
  const cover = sketch.card?.cover ?? null;
  const html = useQuery({
    queryKey: ['studio', project, 'cover', sketch.id, sketch.stamp],
    queryFn: () => api<SketchCover>(coverPath(sketch.id)),
    enabled: cover !== null,
    staleTime: Infinity,
  });
  if (!cover || !cover.views.length) {
    return (
      <span className="sk-thumbs">
        <span className="sk-thumb desktop">
          <span className="sk-thumb-wait" aria-label="No picture yet" role="img" />
        </span>
      </span>
    );
  }
  return (
    <span className="sk-thumbs">
      {cover.views.map((v) => (
        <Thumb key={`${v}:${cover.version}`} view={v} html={html.data?.frames?.[v]} />
      ))}
    </span>
  );
}

/**
 * One view drawn small in a sealed frame: no scripts (an empty sandbox) and no network (sealedHtml's policy). The plain
 * placeholder stays until the frame has loaded, so a thumbnail that is not ready never shows broken.
 */
function Thumb({ view, html }: { view: string; html: string | undefined }) {
  const [loaded, setLoaded] = useState(false);
  const size = VIEW_SIZES[view] ?? VIEW_SIZES.desktop!;
  const kind = view === 'mobile' ? 'mobile' : 'desktop';
  const scale = THUMB_H / size.height;
  return (
    <span className={`sk-thumb ${kind}`} data-view={view} style={{ width: Math.round(size.width * scale) }}>
      {typeof html === 'string' && (
        <iframe
          className="sk-thumb-frame"
          title={`${view} picture`}
          sandbox=""
          srcDoc={sealedHtml(html)}
          referrerPolicy="no-referrer"
          tabIndex={-1}
          aria-hidden="true"
          style={{ width: size.width, height: size.height, transform: `scale(${scale})` }}
          onLoad={() => setLoaded(true)}
        />
      )}
      {!loaded && <span className="sk-thumb-wait" aria-label="Picture not ready yet" role="img" />}
    </span>
  );
}

/** The height every thumbnail is drawn at, in the board's pixels. */
const THUMB_H = 150;

/** The Design systems tab (US-33): one card per design system, the Default first, then the others as they were made. */
function DesignSystems({ project }: { project: string }) {
  const list = useDesignSystems(project);
  if (list.isPending) return <DesignSystemsSkeleton />;
  if (list.isError) return <p className="note bad">{list.error.message}</p>;
  const systems = list.data.designSystems;
  // Centred the same way as the Sketches start page: only the short message, no chat box, nothing "coming soon" (US-53).
  if (!systems.length)
    return (
      <div className="studio-empty">
        <p className="note">No design systems yet.</p>
      </div>
    );
  return (
    <>
      <p className="note ds-lead">Each sketch follows one design system. New sketches start with the default.</p>
      <ul className="ds-cards" aria-label="Design systems">
        {systems.map((ds) => (
          <DesignSystemCardView key={ds.id} ds={ds} />
        ))}
      </ul>
    </>
  );
}

function DesignSystemCardView({ ds }: { ds: DesignSystemCard }) {
  const colors = (Array.isArray(ds.colors) ? ds.colors : []).filter(isColorValue);
  return (
    <li className="ds-card" aria-label={ds.name}>
      <div className="ds-head">
        <h4 dir="auto">
          <Link to="/studio/design-systems/$id" params={{ id: ds.id }} className="ds-card-link">
            {ds.name}
          </Link>
        </h4>
        {ds.isDefault && <span className="pill ok sm">Default</span>}
        <span className="ds-v">v{ds.version}</span>
      </div>
      {colors.length > 0 && (
        <div className="ds-colors" aria-label="Colours">
          {colors.map((c) => (
            <span key={c} className="ds-color" title={c} style={{ background: c }} />
          ))}
        </div>
      )}
      <span className="ds-used">{usedByText(ds.sketches)}</span>
    </li>
  );
}
