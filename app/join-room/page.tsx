import { Suspense } from "react";
import JoinRoomForm from "@/components/JoinRoomForm";

export default function JoinRoomPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center text-white/50">
          Loading...
        </div>
      }
    >
      <JoinRoomForm />
    </Suspense>
  );
}