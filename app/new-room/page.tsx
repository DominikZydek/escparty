import { getContests } from "../actions/contest";
import GameSetup from "@/components/GameSetup";

export const dynamic = "force-dynamic";

export default async function NewRoomPage() {
  const escEditions = await getContests();

  return <GameSetup escEditions={escEditions} />;
}