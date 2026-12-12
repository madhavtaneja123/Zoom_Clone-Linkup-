import { Suspense } from "react";
import { MeetingRoomView } from "@/components/MeetingRoomView";

async function MeetingRoomLoader({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = await params;
  return <MeetingRoomView code={code} />;
}

export default function MeetingRoomPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-surface-meeting text-sm text-white/75">
          Loading meeting room...
        </div>
      }
    >
      <MeetingRoomLoader params={params} />
    </Suspense>
  );
}
