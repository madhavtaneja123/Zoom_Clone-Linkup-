import Link from "next/link";

export default function AboutPage() {
  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-12 sm:px-6 lg:px-8">
      <div className="rounded-2xl border border-border-default bg-surface-card p-6 sm:p-8">
        <p className="text-xs font-semibold uppercase tracking-wider text-brand-blue">
          About LINKUP
        </p>
        <h1 className="mt-1.5 text-2xl font-bold tracking-tight text-text-primary sm:text-3xl">
          Modern video conferencing built for real-time teams
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-text-secondary">
          LINKUP brings together instant and scheduled HD video meetings,
          peer-to-peer WebRTC audio and video, live chat, screen sharing,
          host whiteboard collaboration, and meeting history in a responsive
          web application powered by Next.js, FastAPI, WebSockets, and
          PostgreSQL.
        </p>
      </div>

      <div className="grid gap-6 md:grid-cols-2">
        <div className="rounded-2xl border border-border-default bg-surface-card p-6">
          <h2 className="text-base font-bold text-text-primary">
            What LINKUP Does
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-text-secondary">
            Start an instant room in one click or schedule upcoming meetings
            with shareable 11-digit meeting IDs and direct{" "}
            <span className="font-medium text-text-primary">/join</span>{" "}
            invite links. Every participant gets a pre-join audio and camera
            preview before entering the call, and past calls stay organized in
            your meeting history.
          </p>
        </div>

        <div className="rounded-2xl border border-border-default bg-surface-card p-6">
          <h2 className="text-base font-bold text-text-primary">
            Key Features
          </h2>
          <ul className="mt-2.5 space-y-2 text-sm text-text-secondary">
            <li>
              <span className="font-medium text-text-primary">
                HD Audio &amp; Video:
              </span>{" "}
              Peer-to-peer WebRTC mesh with STUN/TURN support for reliable
              cross-network calls.
            </li>
            <li>
              <span className="font-medium text-text-primary">
                Host &amp; Co-Host Controls:
              </span>{" "}
              Mute participants, manage camera and chat permissions, or end the
              meeting for everyone.
            </li>
            <li>
              <span className="font-medium text-text-primary">
                Screen Share &amp; Whiteboard:
              </span>{" "}
              Approve participant screen shares and collaborate on a live
              real-time whiteboard.
            </li>
            <li>
              <span className="font-medium text-text-primary">
                In-Room Chat:
              </span>{" "}
              Instant WebSocket messaging with host-controlled chat toggles.
            </li>
          </ul>
        </div>
      </div>

      <div className="rounded-2xl border border-border-default bg-surface-card p-6 sm:p-8">
        <p className="text-xs font-semibold uppercase tracking-wider text-brand-blue">
          Privacy &amp; Security
        </p>
        <h2 className="mt-1.5 text-lg font-bold text-text-primary">
          Built with strong session security and encrypted media
        </h2>
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-border-default bg-surface-page p-4">
            <h3 className="text-sm font-semibold text-text-primary">
              Encrypted Media Streams
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-text-secondary">
              Audio, video, and screen shares travel over encrypted WebRTC
              DTLS/SRTP connections without storing call recordings on our
              servers.
            </p>
          </div>
          <div className="rounded-xl border border-border-default bg-surface-page p-4">
            <h3 className="text-sm font-semibold text-text-primary">
              Protected Accounts
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-text-secondary">
              Passwords are hashed with Argon2 and paired with revocable,
              database-backed JWT sessions and signed per-room tokens.
            </p>
          </div>
          <div className="rounded-xl border border-border-default bg-surface-page p-4">
            <h3 className="text-sm font-semibold text-text-primary">
              Scoped Room Roles
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-text-secondary">
              Host and co-host permissions apply strictly to the specific
              meeting room, and live whiteboard state clears when a call ends.
            </p>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap gap-3">
          <Link
            href="/meetings"
            className="rounded-xl bg-brand-blue px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-brand-blue-hover"
          >
            Go to Meetings
          </Link>
          <Link
            href="/contact"
            className="rounded-xl border border-border-default bg-surface-page px-4 py-2 text-xs font-semibold text-text-primary transition-colors hover:bg-surface-card"
          >
            Contact Support
          </Link>
        </div>
      </div>
    </div>
  );
}
