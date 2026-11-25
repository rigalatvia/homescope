"use client";

import { Heart, Loader2 } from "lucide-react";
import { useMemo, useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { useSavedHomes } from "@/hooks/useSavedHomes";
import { trackEvent, trackSaveListing } from "@/lib/analytics";

interface FavoriteButtonProps {
  listingId: string;
  className?: string;
  isRental?: boolean;
}

export function FavoriteButton({ listingId, className, isRental = false }: FavoriteButtonProps) {
  const { user, loading: authLoading } = useAuth();
  const { isSaved, isPending, toggleSave, temporary } = useSavedHomes();
  const [errorMessage, setErrorMessage] = useState("");

  const saved = useMemo(() => isSaved(listingId), [isSaved, listingId]);
  const pending = isPending(listingId);

  const handleToggle = async () => {
    if (authLoading) {
      return;
    }

    try {
      await toggleSave(listingId);
      if (!saved) {
        trackSaveListing({ propertyId: listingId });
        if (isRental) trackEvent("rental_saved", { listing_id: listingId });
      }
      setErrorMessage("");
    } catch (error) {
      console.error("[savedHomes] Failed to toggle saved home", error);
      setErrorMessage("We could not update this saved home right now. Please try again.");
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => {
          void handleToggle();
        }}
        aria-pressed={saved}
        disabled={authLoading || pending}
        className={`inline-flex items-center gap-2 rounded-full border border-brand-200 bg-white px-3 py-1.5 text-xs font-semibold text-brand-800 transition hover:border-brand-400 disabled:opacity-60 ${
          className || ""
        }`}
      >
        {pending ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <Heart className="h-4 w-4" fill={saved ? "currentColor" : "none"} />
        )}
        {saved ? "Saved" : "Save"}
      </button>

      {errorMessage ? <p className="mt-2 text-xs text-red-700">{errorMessage}</p> : null}

      {!user && saved && temporary ? <span role="status" className="text-xs">Saved for this tab only.</span> : null}
    </>
  );
}
