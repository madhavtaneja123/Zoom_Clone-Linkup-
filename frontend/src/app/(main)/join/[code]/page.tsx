import { Suspense } from "react";
import { JoinPreviewView } from "@/components/JoinPreviewView";

async function JoinPreviewLoader({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  return <JoinPreviewView code={code} />;
}

export default function JoinMeetingPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-lg px-4 py-14 text-sm text-text-secondary">
          Loading meeting invite...
        </div>
      }
    >
      <JoinPreviewLoader params={params} />
    </Suspense>
  );
}
