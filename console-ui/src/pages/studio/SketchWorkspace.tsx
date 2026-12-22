import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { sketchSearchFrom } from '../../lib/studio-search';
import { ChevronLeft } from 'lucide-react';
import { PROJECT, api } from '../../api/client';
import { askCards, chatsKey, emptyScreenText, frameName, lookingAtText, readWorkspaceView, saveStudioTab, saveWorkspaceView, sketchKey, sketchesKey, type ConversationData, type SketchFull, type WorkspaceView } from '../../lib/studio';
import { draftsFor, joiningDrafts, newScreenDrafts, savedNewScreen, type DraftsView } from '../../lib/studio-work';
import { ChatPanel } from './ChatPanel';
import { ChatResizer, ShowChatButton, useChatLayout, usePhone } from './ChatLayout';
import { designSystemsFuture } from '../../lib/studio-future';
import { DraftCard, DraftFrames } from './DraftFrames';
import { FullScreen, FullScreenButton } from './FullScreen';
import { ZoomView, useZoom } from './ZoomView';
import { PrototypeView } from './PrototypeView';
import { ScreenTabs } from './ScreenTabs';
import { SketchNameHeader } from './SketchActions';
import { SketchMenu } from './SketchMenu';
import { SketchSkeleton } from './Skeletons';
import { VariantCards } from './VariantCards';
import { useMarkStudioSeen } from '../../lib/studio-seen';

/* ── A sketch's workspace (US-05, US-52) ──
   The chat with the AI Designer is on the left: it is how the screens are made and changed. The line between it and
   the screen resizes it, and Hide chat in its header gives the screen the whole width; a small Show chat button, first
   in the row of screen tabs, brings it back, with a dot when the AI Designer finished or needs you meanwhile (US-64,
   ChatLayout.tsx). Its width and whether it is hidden stay in this browser for every sketch (AB-189.1). On a phone the
   chat and the screen stay one under the other, with no line and no hide or show. On the right,
   the chosen variant of the picked screen in the picked frame; when it came from an ask for variants, that ask's
   variants side by side, each with "Use this one" (US-17); a pick adds its line to the open conversation (US-18).
   Which screen and frame are picked stays in this browser tab (AB-127.1); opening the workspace writes nothing. A click on the name in the header renames the sketch (US-13).
   The screen tabs always end with "+ Add screen" (US-11): a new tab, "New screen", selected at once, that the AI
   Designer draws and names from the chat; each tab has a Delete that asks first.
   The header ends with the version in use of the screen shown, "v2 in use" (US-61): "Use this one" is the only pick,
   and no screen is locked. "Use this one" and a tab's Delete wait only while the AI Designer works.
   The header's ⋯ menu (SketchMenu.tsx) has Rename, Duplicate and Delete, and the Export group (US-46).
   "Screens | Prototype" in the header, right after the sketch's name (US-54): the sketch opens on Screens; on Prototype the chat is hidden
   (it stays as it was, for coming back) and the prototype's map takes the full width, with its own one top row (PrototypeView.tsx).
   While the AI Designer draws (US-57), the screen shows the work's frames, A, B, C, each drawing as soon as it is done,
   or its current drawing marked "Redrawing"; drawings that could not save stay "Not saved" (DraftFrames.tsx).
   The page shows the screen at Fit; zooming is in Full screen only (US-65, FullScreen.tsx): on the page the zoom bar came
   and went with the screen (there with one drawing, gone with variant cards), so it lives where every screen has it. */

/** What the workspace shows: the screens with the chat, or the sketch's prototype. */
type WorkspaceMode = 'screens' | 'prototype';

export function SketchWorkspacePage() {
  const { id } = useParams({ from: '/studio/sketches/$id' });
  // A link to one screen (US-07, AB-132.1): `screen` on the sketch's address, the search's "Matches:" links.
  const linked = sketchSearchFrom(useSearch({ strict: false }) as Record<string, unknown>).screen;
  return <SketchWorkspace key={id} project={PROJECT ?? ''} id={id} linkedScreen={linked} />;
}

export function SketchWorkspace({ project, id, linkedScreen }: { project: string; id: string; linkedScreen?: string }) {
  // Opening any Studio page, a sketch from a link too, takes the sidebar's New away (AB-178.1).
  useMarkStudioSeen(project);
  const base = `/api/v1/studio/sketches/${encodeURIComponent(id)}`;
  const key = sketchKey(project, id);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const sketch = useQuery({ queryKey: key, queryFn: () => api<SketchFull>(base) });
  const [view, setView] = useState<WorkspaceView>(() => readWorkspaceView(project, id));
  const [mode, setMode] = useState<WorkspaceMode>('screens');
  const proto = mode === 'prototype';
  // The screen a link opened on wins over the one remembered in this tab while it exists, until the person picks one.
  const [linked, setLinked] = useState(linkedScreen);
  const choose = (next: WorkspaceView) => {
    const v = { ...view, ...(linked && screens.some((x) => x.id === linked) ? { screen: linked } : {}), ...next };
    if ('screen' in next && next.screen === undefined) delete v.screen;
    setView(v);
    saveWorkspaceView(project, id, v);
    if ('screen' in next && linked) {
      setLinked(undefined);
      void navigate({ to: '/studio/sketches/$id', params: { id }, search: {}, replace: true });
    }
  };
  const answered = useCallback(() => {
    void qc.invalidateQueries({ queryKey: key, exact: true });
    void qc.invalidateQueries({ queryKey: sketchesKey(project) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qc, project, id]);

  // While the AI Designer works (US-08), the sketch is read again at each step: its new name, its first screen.
  const [doing, setDoing] = useState<string | null>(null);
  const working = useCallback(
    (now: string | null) => {
      setDoing(now);
      if (now) void qc.invalidateQueries({ queryKey: key, exact: true });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [qc, project, id],
  );

  // The frames of the AI Designer's work going on, or its drawings kept "Not saved" (US-57).
  const [drafts, setDrafts] = useState<DraftsView | null>(null);

  // The chat's width and whether it is hidden (US-64, AB-189.1): the same in every sketch of this browser. Hidden, it
  // keeps running out of sight, as on Prototype. On a phone the chat and the screen stay one under the other.
  const phone = usePhone();
  const chatSize = useChatLayout();
  const hidden = chatSize.layout.hidden && !phone;
  const area = useRef<HTMLDivElement>(null);
  // The AI Designer's work ended while the chat was hidden (it finished, asked something or left drawings Not saved):
  // the show button has a dot until the chat opens.
  const [news, setNews] = useState(false);
  const wasDoing = useRef(false);
  useEffect(() => {
    if (wasDoing.current && doing === null && hidden) setNews(true);
    wasDoing.current = doing !== null;
  }, [doing, hidden]);
  const showChat = () => {
    chatSize.hide(false);
    setNews(false);
  };

  // The conversation open in the chat: "Use this one" adds its line there (US-18, AB-143.1).
  const [chat, setChat] = useState<string | null>(null);
  const picked = useCallback(
    (answer: { conversation: ConversationData | null }) => {
      const chats = chatsKey(project, 'sketch', id);
      if (answer.conversation) qc.setQueryData([...chats, answer.conversation.id], answer.conversation);
      void qc.invalidateQueries({ queryKey: chats, exact: true });
      answered();
    },
    [qc, project, id, answered],
  );

  const s = sketch.data;
  const screens = [...(s?.screens ?? [])].sort((a, b) => a.order - b.order);
  const screen = screens.find((x) => x.id === linked) ?? screens.find((x) => x.id === view.screen) ?? screens[0];
  const frames = s?.frames ?? [];
  const frame = view.frame && frames.includes(view.frame) ? view.frame : frames[0];
  const variant = screen?.variants.find((v) => v.version === screen.chosen);
  const html = variant && frame ? variant.html[frame] : undefined;
  // The chosen variant came from an ask (US-17): that ask's variants show side by side.
  const cards = screen ? askCards(screen) : null;
  const ids = screens.map((x) => x.id);
  // A new screen being drawn has its own tab, selected while it draws (a click on another tab leaves it); saved, the
  // workspace moves to the new screen's tab. Without it the drawing showed over the tab that was open.
  const drawingNew = newScreenDrafts(drafts, ids);
  const [leftNew, setLeftNew] = useState(false);
  const onNew = Boolean(drawingNew) && !leftNew;
  const shown = onNew ? drawingNew!.drafts : drawingNew ? draftsFor(drafts, screen?.id, ids).filter((d) => d.screen === screen?.id) : draftsFor(drafts, screen?.id, ids);
  // The work ends before the sketch is read again with the new screen: wait for a read after the end before giving up,
  // or the page stayed on the screen it was on.
  const wasNew = useRef<{ name: string; before: string[]; endedAt?: number } | null>(null);
  const readAt = sketch.dataUpdatedAt;
  useEffect(() => {
    if (drawingNew) {
      if (!wasNew.current) wasNew.current = { name: drawingNew.name, before: ids };
      return;
    }
    const was = wasNew.current;
    if (!was) return;
    const added = savedNewScreen(screens, was.before, was.name);
    if (added) {
      wasNew.current = null;
      setLeftNew(false);
      if (!leftNew) choose({ screen: added });
      return;
    }
    if (doing !== null) return;
    if (was.endedAt === undefined) {
      was.endedAt = Date.now();
      answered();
    } else if (readAt > was.endedAt) {
      // Read again and no new screen: it was stopped or not saved.
      wasNew.current = null;
      setLeftNew(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawingNew?.name, ids.join('\n'), doing, readAt]);
  const savedAnyway = (data: ConversationData) => {
    const chats = chatsKey(project, 'sketch', id);
    qc.setQueryData([...chats, data.id], data);
    void qc.invalidateQueries({ queryKey: chats, exact: true });
    answered();
  };
  // The screen at Fit on the page (US-65): its zoom is in Full screen only, so the bar does not come and go with cards.
  const zoom = useZoom(`${screen?.id}:${frame}`);
  const [full, setFull] = useState(false);

  // C drawn into the set of A and B (BUG-7.1): A and B stay on the page, with C's frame next to them.
  const joining = drafts?.state === 'working' ? joiningDrafts(cards, shown, screen?.id) : null;

  const current =
    !s ? (
      <SketchSkeleton />
    ) : shown.length && frame && !joining && (!shown[0]!.redraw || shown.length > 1) ? (
      <DraftFrames view={drafts!} drafts={shown} frame={frame} sketch={s.id} chat={chat} stamp={s.stamp} onSaved={savedAnyway} />
    ) : cards && screen && frame ? (
      <VariantCards
        key={`${screen.id}:${s.stamp}`}
        sketch={s.id}
        screen={{ id: screen.id, name: screen.name }}
        frame={frame}
        cards={cards}
        stamp={s.stamp}
        chat={chat}
        working={doing !== null || Boolean(joining)}
        onPicked={picked}
        drafts={joining?.map((d) => ({ letter: d.letter!, node: <DraftCard key={d.key} draft={d} frame={frame} /> }))}
      />
    ) : html !== undefined ? (
      <ZoomView key={`${screen!.id}:${frame}`} html={html} frame={frame!} title={`${screen!.name}, ${frame}`} zoom={zoom} />
    ) : doing ? (
      <p className="ws-empty" role="status">
        The AI Designer draws here. {doing}…
      </p>
    ) : (
      <p className="ws-empty">
        {screens.length ? emptyScreenText(screen!.name, frame) : 'No screens yet. Tell the AI Designer in the chat what to draw, or ask it a question first.'}
      </p>
    );

  return (
    <>
      <div className="top">
        <Link to="/studio" className="sk-back" onClick={() => saveStudioTab(project, 'sketches')}>
          <ChevronLeft size={15} /> Sketches
        </Link>
        {s ? <SketchNameHeader key={`${s.id}:${s.name}`} project={project} sketch={{ id: s.id, name: s.name, stamp: s.stamp, screens: s.screens.length }} /> : <h1 dir="auto">{sketch.isError ? 'Sketch' : '…'}</h1>}
        {/* One fixed place for both views (US-54), right after the name: the screen tabs keep their whole row. */}
        {s && (
          <div className="seg ws-modes" role="tablist" aria-label="View">
            {(['screens', 'prototype'] as const).map((m) => (
              <button key={m} role="tab" aria-selected={m === mode} className={m === mode ? 'on' : ''} onClick={() => setMode(m)}>
                {m === 'screens' ? 'Screens' : 'Prototype'}
              </button>
            ))}
          </div>
        )}
        {/* Hidden while design systems are Future (US-60, AB-185.1); the sketch keeps the one it follows. */}
        {s && !designSystemsFuture() && <span className="note ws-follows">{s.designSystem ? `Follows ${s.designSystem.name ?? s.designSystem.id}` : 'Follows no design system'}</span>}
        <span className="grow" />
        {s && (
          <SketchMenu
            project={project}
            place="header"
            sketch={{ id: s.id, name: s.name, stamp: s.stamp, screens: s.screens.length }}
            onDeleted={() => {
              saveStudioTab(project, 'sketches');
              void navigate({ to: '/studio' });
            }}
          />
        )}
        {/* The version in use of the screen shown (US-61), the one "Use this one" marks; nothing while it has no drawing. */}
        {s && screen && !proto && variant && (
          <span className="ws-in-use" role="status">
            v{variant.version} in use
          </span>
        )}
      </div>
      {sketch.isError ? (
        <div className="page">
          <p className="note bad">{sketch.error.message}</p>
        </div>
      ) : (
        <div ref={area} className={`ws${proto ? ' proto' : ''}${hidden ? ' chat-off' : ''}`} style={{ '--chat-w': `${chatSize.layout.width}px` } as CSSProperties}>
          {s ? (
            <ChatPanel
              project={project}
              kind="sketch"
              id={id}
              lookingAt={lookingAtText(s.name, screen?.name, frame)}
              look={{ ...(screen ? { screen: screen.id } : {}), ...(frame ? { frame } : {}) }}
              stamp={s.stamp}
              onAnswered={answered}
              onWorking={working}
              designSystem={s.designSystem ? (s.designSystem.name ?? s.designSystem.id) : null}
              onConversation={setChat}
              onDrafts={setDrafts}
              onHide={phone ? undefined : () => chatSize.hide(true)}
            />
          ) : (
            <aside className="dc" aria-label="Chat with the AI Designer" />
          )}
          {s && !proto && !hidden && !phone && <ChatResizer width={chatSize.layout.width} area={area} onPreview={chatSize.preview} onResize={chatSize.resize} />}
          <section className="ws-main" aria-label={proto ? 'Prototype' : 'Screens'}>
            {/* On Prototype, its own one row holds the frame switch (US-58): no second row. */}
            {s && !proto && (
              <div className="ws-bar">
                {/* First in the row while the chat is hidden (US-64); never on Prototype or a phone. */}
                {hidden && <ShowChatButton dot={news} onShow={showChat} />}
                <ScreenTabs
                  sketch={s}
                  screens={screens}
                  selected={onNew ? undefined : screen?.id}
                  onSelect={(x) => {
                    if (drawingNew) setLeftNew(true);
                    choose({ screen: x });
                  }}
                  onChanged={answered}
                  working={doing !== null}
                  drawing={drawingNew ? { name: drawingNew.name, on: onNew, onSelect: () => setLeftNew(false) } : null}
                />
                {frames.length > 0 && (
                  <div className="seg ws-frames" role="tablist" aria-label="Frames">
                    {frames.map((f) => (
                      <button key={f} role="tab" aria-selected={f === frame} className={f === frame ? 'on' : ''} onClick={() => choose({ frame: f })}>
                        {frameName(f)}
                      </button>
                    ))}
                  </div>
                )}
                {screen && variant && frame && <FullScreenButton onOpen={() => setFull(true)} />}
              </div>
            )}
            {full && screen && frame && (
              <FullScreen
                screen={screen}
                frames={frames}
                frame={frame}
                onClose={(f) => {
                  setFull(false);
                  if (f !== frame) choose({ frame: f });
                }}
              />
            )}
            {s && proto ? (
              <PrototypeView project={project} sketch={s.id} frame={frame} frames={frames} onFrame={(f) => choose({ frame: f })} onChanged={answered} />
            ) : (
              <div className="ws-view">
                {s && frame && shown.length === 1 && shown[0]!.redraw ? (
                  <DraftFrames view={drafts!} drafts={shown} frame={frame} sketch={s.id} chat={chat} stamp={s.stamp} onSaved={savedAnyway}>
                    {current}
                  </DraftFrames>
                ) : (
                  current
                )}
              </div>
            )}
          </section>
        </div>
      )}
    </>
  );
}
