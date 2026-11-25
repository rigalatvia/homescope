import { FieldValue } from "firebase-admin/firestore";
import { getAuthenticatedUser } from "@/lib/auth/server-user";
import { getFirebaseAdminFirestore } from "@/lib/firebase/admin";
import { validHomeId } from "@/lib/guestHomes";

export async function POST(request: Request) {
  const user = await getAuthenticatedUser(request);
  if (!user) return Response.json({ error: "Sign in to import saved homes." }, { status: 401 });
  const body = await request.json().catch(() => null);
  const ids: unknown = body?.listingIds;
  if (!Array.isArray(ids) || !ids.length || ids.length > 24 || !ids.every(validHomeId)) {
    return Response.json({ error: "Invalid listing references." }, { status: 400 });
  }
  const collection = getFirebaseAdminFirestore().collection("savedHomes");
  const uniqueIds = [...new Set<string>(ids)];
  const results = await Promise.allSettled(uniqueIds.map(async listingId => {
    try {
      await collection.doc(user.uid + "_" + listingId).create({
        userId: user.uid, listingId, createdAt: FieldValue.serverTimestamp()
      });
    } catch (error) {
      // A concurrent save or replay has already created this deterministic ID.
      if ((error as { code?: number })?.code !== 6) throw error;
    }
  }));
  const confirmed = uniqueIds.filter((_, i) => results[i].status === "fulfilled");
  if (results.some(result => result.status === "rejected")) {
    return Response.json({ confirmed, error: "Some saved homes still need to sync." }, { status: 503 });
  }
  return Response.json({ success: true, confirmed });
}
