import { withUser } from "@/lib/server/api";
import { loadEvidence } from "@/lib/server/workouts";

/** What the recent workouts and step tests say about the race times to expect (lib/training/race.ts). */
export function GET() {
  return withUser(async (userId, store) => Response.json({ evidence: await loadEvidence(store, userId) }));
}
