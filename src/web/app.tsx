import { gsap } from "gsap";
import { useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { type Inbox, parseSubject, type Subject } from "../core/door.ts";
import type { Trace } from "../core/route.ts";
import door from "./art/door.webp";
import { calm, followPointer } from "./glass.ts";
import { RouteStrip } from "./route-strip.tsx";
import { connect, explain, type Line, OFFLINE, type Session } from "./session.ts";
import { InboxView } from "./views/inbox.tsx";
import { ProofView } from "./views/proof.tsx";
import { RepliesView } from "./views/replies.tsx";
import { ReportView } from "./views/report.tsx";
import { RoutingView } from "./views/routing.tsx";

type Connection =
  { kind: "connecting" } | { kind: "ready"; session: Session } | { kind: "failed"; reason: string };

export type Directory =
  { kind: "loading" } | { kind: "ready"; inboxes: Inbox[] } | { kind: "failed"; reason: string };

const VIEWS = {
  report: {
    icon: "M4 6h16v12H4zM4 7l8 6 8-6",
    tab: "Report a hole",
    title: "Found a hole in a BNB Chain project? Slide a note under the door.",
    lead: "The project gets your report. It does not get your name, your wallet or your IP address.",
  },
  replies: {
    icon: "M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3",
    tab: "Read replies",
    title: "See if the project wrote back.",
    lead: "Your return code opens the answers. It never leaves this page.",
  },
  inbox: {
    icon: "M4 13 7 4h10l3 9v7H4zM4 13h5l1 3h4l1-3h5",
    tab: "Project inbox",
    title: "Get reports from people who will not sign their name.",
    lead: "Prove you control a contract, publish a key, and read what comes under the door.",
  },
  proof: {
    icon: "M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6zM8.500 12l2.500 2.500 4.500-5",
    tab: "Prove a report",
    title: "Show what was reported, and when.",
    lead: "Every envelope is dated on BNB Chain. The proof file opens one of them for everybody.",
  },
  routing: {
    icon: "M5 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM19 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM7 17h6a4 4 0 0 0 0-8h-2a3 3 0 0 1 0-6h6",
    tab: "Routing",
    title: "Every connection this page makes.",
    lead: "Requests go through the Nym mixnet or they do not go. Test it here.",
  },
} as const;
type View = keyof typeof VIEWS;
const isView = (name: string): name is View => name in VIEWS;
const viewFromHash = (): View => {
  const [name = ""] = location.hash.slice(1).split("/");
  return isView(name) ? name : "report";
};
/** `#report/0x…` and `#report/3404` are the links projects put on their own sites. */
const linkedFromHash = () => parseSubject(location.hash.split("/")[1] ?? "");

/** The icon in the page itself, so that no image is fetched for it. */
const MARK = document.querySelector<HTMLLinkElement>("link[rel=icon]")?.href;
const SLOW_AFTER_MS = 25_000;

function App() {
  const [view, setView] = useState<View>(viewFromHash);
  const [linked, setLinked] = useState<Subject | null>(linkedFromHash);
  const [connection, setConnection] = useState<Connection>({ kind: "connecting" });
  const [slow, setSlow] = useState(false);
  const [directory, setDirectory] = useState<Directory>({ kind: "loading" });
  const [line, setLine] = useState<Line>("ready");
  const [traces, setTraces] = useState<Trace[]>([]);

  useEffect(() => {
    const onHash = () => {
      setView(viewFromHash());
      setLinked((before) => linkedFromHash() ?? before);
    };
    addEventListener("hashchange", onHash);
    const timer = setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    connect((trace) => setTraces((all) => [...all, trace]), setLine).then(
      (session) => setConnection({ kind: "ready", session }),
      (error: unknown) => setConnection({ kind: "failed", reason: explain(error) }),
    );
    return () => {
      removeEventListener("hashchange", onHash);
      clearTimeout(timer);
    };
  }, []);

  const session = connection.kind === "ready" ? connection.session : null;
  const loadDirectory = useCallback(async () => {
    if (!session) return;
    setDirectory({ kind: "loading" });
    try {
      setDirectory({ kind: "ready", inboxes: await session.client.directory() });
    } catch (error) {
      setDirectory({ kind: "failed", reason: explain(error) });
    }
  }, [session]);
  useEffect(() => void loadDirectory(), [loadDirectory]);

  const stage = useRef<HTMLElement>(null);
  // Plays once for each view that opens.
  useEffect(() => {
    if (calm()) return;
    const entering = [".view-head > *", "section:not([hidden]) > *"].flatMap((selector) => [
      ...(stage.current?.querySelectorAll(selector) ?? []),
    ]);
    const tween = gsap.from(entering, {
      y: 18,
      opacity: 0,
      duration: 0.5,
      stagger: 0.05,
      ease: "power3.out",
    });
    return () => {
      tween.revert();
    };
  }, [view]);

  const { title, lead } = VIEWS[view];
  const link = session
    ? ({ ready: "ready", moving: "connecting", cut: "failed" } as const)[line]
    : connection.kind;
  return (
    <div className="scene" data-link={link}>
      <header className="bar">
        <div className="bar-in glass">
          <a
            className="brand"
            {...(!OFFLINE && {
              href: "./",
              target: "_blank",
              rel: "noopener",
              title: "About Underdoor, in a new tab",
            })}
          >
            <img src={MARK} alt="" />
            Underdoor
          </a>
          <nav aria-label="Sections">
            <ul>
              {Object.entries(VIEWS).map(([name, { tab, icon }]) => (
                <li key={name}>
                  <a href={`#${name}`} aria-current={name === view ? "page" : undefined}>
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path d={icon} />
                    </svg>
                    {tab}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        </div>
      </header>
      <main ref={stage}>
        <div className="door">
          <img className="door-art" src={door} alt="" />
          <div className="wrap view-head">
            <h1>{title}</h1>
            <p className="lead">{lead}</p>
          </div>
          <div className="gap" />
        </div>
        <div className="wrap floor">
          <p className="link-state" role="status">
            {connection.kind === "connecting" &&
              (slow
                ? "Still connecting to Nym. If this exit does not answer, the page tries another one."
                : "Connecting to Nym. You can start writing now.")}
            {session && line === "ready" && "Connected through Nym. Servers see a Nym exit, not you."}
            {session &&
              line === "moving" &&
              "Moving to another Nym exit, so that nobody can tie this to what you did before."}
            {session && line === "cut" && (
              <>
                Nym has stopped, so nothing can leave this page. Your text is safe.{" "}
                <button
                  type="button"
                  className="plain"
                  onClick={() => void session.freshExit().catch(() => {})}
                >
                  Connect again
                </button>
              </>
            )}
            {connection.kind === "failed" && (
              <>
                Could not connect to Nym, so nothing can be sent. {connection.reason}{" "}
                <button type="button" className="plain" onClick={() => location.reload()}>
                  Reload to try another exit
                </button>
              </>
            )}
          </p>
          <RouteStrip link={link} requests={traces.length} />
          {/* Views stay mounted, so switching tabs never throws away a half-written report or a code. */}
          <section hidden={view !== "report"}>
            <ReportView session={session} directory={directory} linked={linked} reload={loadDirectory} />
          </section>
          <section hidden={view !== "replies"}>
            <RepliesView session={session} />
          </section>
          <section hidden={view !== "inbox"}>
            <InboxView session={session} onOpened={loadDirectory} />
          </section>
          <section hidden={view !== "proof"}>
            <ProofView session={session} />
          </section>
          <section hidden={view !== "routing"}>
            <RoutingView session={session} traces={traces} />
          </section>
        </div>
      </main>
      <footer className="wrap foot">
        BSC testnet. Nothing you type is stored in this browser.{" "}
        {OFFLINE ? (
          "This is the offline copy. Opening it told no web host anything."
        ) : (
          <>
            <a href="./offline" target="_blank" rel="noopener">
              Offline copy
            </a>{" "}
            <a href="./test" target="_blank" rel="noopener">
              Test it yourself
            </a>{" "}
            <a href="./evidence" target="_blank" rel="noopener">
              Routing evidence
            </a>{" "}
            <a href="./security" target="_blank" rel="noopener">
              Threat model and limits
            </a>
          </>
        )}
      </footer>
    </div>
  );
}

followPointer();
const root = document.getElementById("app");
if (root) createRoot(root).render(<App />);
