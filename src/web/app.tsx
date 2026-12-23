import { useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import type { Inbox } from "../core/door.ts";
import type { Trace } from "../core/route.ts";
import { connect, explain, type Session } from "./session.ts";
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
    tab: "Report a hole",
    title: "Found a hole in a BNB Chain project? Slide a note under the door.",
    lead: "The project gets your report. It does not get your name, your wallet or your IP address.",
  },
  replies: {
    tab: "Read replies",
    title: "See if the project wrote back.",
    lead: "Your return code opens the answers. It never leaves this page.",
  },
  inbox: {
    tab: "Project inbox",
    title: "Get reports from people who will not sign their name.",
    lead: "Prove you control a contract, publish a key, and read what comes under the door.",
  },
  proof: {
    tab: "Prove a report",
    title: "Show what was reported, and when.",
    lead: "Every envelope is dated on BNB Chain. The proof file opens one of them for everybody.",
  },
  routing: {
    tab: "Routing",
    title: "Every connection this page makes.",
    lead: "Requests go through the Nym mixnet or they do not go. Test it here.",
  },
} as const;
type View = keyof typeof VIEWS;
const isView = (name: string): name is View => name in VIEWS;
const viewFromHash = (): View => {
  const name = location.hash.slice(1);
  return isView(name) ? name : "report";
};

const SLOW_AFTER_MS = 25_000;

function App() {
  const [view, setView] = useState<View>(viewFromHash);
  const [connection, setConnection] = useState<Connection>({ kind: "connecting" });
  const [slow, setSlow] = useState(false);
  const [directory, setDirectory] = useState<Directory>({ kind: "loading" });
  const [signedHere, setSignedHere] = useState(false);
  const [traces, setTraces] = useState<Trace[]>([]);

  useEffect(() => {
    const onHash = () => setView(viewFromHash());
    addEventListener("hashchange", onHash);
    const timer = setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    connect((trace) => setTraces((all) => [...all, trace])).then(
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

  const { title, lead } = VIEWS[view];
  return (
    <div className="scene" data-side={view === "inbox" ? "inside" : "outside"} data-link={connection.kind}>
      <header className="door">
        <div className="wrap">
          <nav aria-label="Sections">
            <a className="brand" href="#report">
              Underdoor
            </a>
            <ul>
              {Object.entries(VIEWS).map(([name, { tab }]) => (
                <li key={name}>
                  <a href={`#${name}`} aria-current={name === view ? "page" : undefined}>
                    {tab}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
          <h1>{title}</h1>
          <p className="lead">{lead}</p>
        </div>
      </header>
      <div className="gap" />
      <main className="floor">
        <div className="wrap">
          <p className="link-state" role="status">
            {connection.kind === "connecting" &&
              (slow
                ? "Still connecting to Nym. If this takes more than a minute, reload to try another exit."
                : "Connecting to Nym. You can start writing now.")}
            {connection.kind === "ready" && "Connected through Nym. Servers see a Nym exit, not you."}
            {connection.kind === "failed" && (
              <>
                Could not connect to Nym, so nothing can be sent. {connection.reason}{" "}
                <button type="button" className="plain" onClick={() => location.reload()}>
                  Reload to try another exit
                </button>
              </>
            )}
          </p>
          {/* Views stay mounted, so switching tabs never throws away a half-written report or a code. */}
          <section hidden={view !== "report"}>
            <ReportView
              session={session}
              directory={directory}
              reload={loadDirectory}
              signedHere={signedHere}
            />
          </section>
          <section hidden={view !== "replies"}>
            <RepliesView session={session} />
          </section>
          <section hidden={view !== "inbox"}>
            <InboxView
              session={session}
              onOpened={() => {
                setSignedHere(true);
                return loadDirectory();
              }}
            />
          </section>
          <section hidden={view !== "proof"}>
            <ProofView session={session} />
          </section>
          <section hidden={view !== "routing"}>
            <RoutingView session={session} traces={traces} />
          </section>
        </div>
      </main>
    </div>
  );
}

const root = document.getElementById("app");
if (root) createRoot(root).render(<App />);
