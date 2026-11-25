export const STATUTORY_FEE = 25;

export interface SeatFareBreakdown {
  seatNumber: number;
  baseFare: number;
  statutoryFee: number;
  totalFare: number;
  tierLabel: string;
  isPremium: boolean;
  isWindow: boolean;
}

/**
 * Computes exact ticket fare breakdown matching the backend pricing engine:
 * - Seats 1-8 window (n%4===1 || n%4===0): ₹749 + ₹25 fee = ₹774
 * - Seats 1-8 aisle: ₹699 + ₹25 fee = ₹724
 * - Seats 9+ window: ₹649 + ₹25 fee = ₹674
 * - Seats 9+ aisle: ₹599 + ₹25 fee = ₹624
 */
export function getSeatFareBreakdown(
  seatNumberInput?: number | string | null
): SeatFareBreakdown {
  const parsed =
    typeof seatNumberInput === "string"
      ? parseInt(seatNumberInput, 10)
      : Number(seatNumberInput);
  const seatNumber = Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  const isPremium = seatNumber >= 1 && seatNumber <= 8;
  const mod = seatNumber % 4;
  const isWindow = seatNumber > 0 && (mod === 1 || mod === 0);

  let baseFare = 599;
  let tierLabel = "Standard Aisle";

  if (isPremium) {
    if (isWindow) {
      baseFare = 749;
      tierLabel = "Premium Front Window";
    } else {
      baseFare = 699;
      tierLabel = "Premium Front Aisle";
    }
  } else if (isWindow) {
    baseFare = 649;
    tierLabel = "Standard Window";
  }

  return {
    seatNumber,
    baseFare,
    statutoryFee: STATUTORY_FEE,
    totalFare: baseFare + STATUTORY_FEE,
    tierLabel,
    isPremium,
    isWindow,
  };
}

/**
 * Calculates great-circle distance in kilometers between two coordinates.
 */
export function haversineDistanceKm(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  if (
    !Number.isFinite(lat1) ||
    !Number.isFinite(lng1) ||
    !Number.isFinite(lat2) ||
    !Number.isFinite(lng2)
  ) {
    return 0;
  }

  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const earthRadiusKm = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);

  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) *
      Math.sin(dLng / 2);

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(earthRadiusKm * c * 10) / 10;
}

export const WEB_PORTAL_URL =
  import.meta.env.VITE_WEB_URL || "http://localhost:5173";

export const DRIVER_PORTAL_URL =
  import.meta.env.VITE_DRIVER_URL || "http://localhost:5175";

export const API_SOCKET_URL =
  import.meta.env.VITE_API_URL || "http://localhost:3000";

export function formatPortalHost(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url.replace(/^https?:\/\//, "");
  }
}

export function getSafeInitials(
  name?: string | null,
  fallback = "AD"
): string {
  const trimmed = (name || "").trim();
  if (!trimmed) return fallback;

  const segment = (word: string) => {
    if (typeof Intl !== "undefined" && "Segmenter" in Intl) {
      const seg = new Intl.Segmenter(undefined, { granularity: "grapheme" });
      const first = seg.segment(word)[Symbol.iterator]().next();
      return first.done ? "" : first.value.segment;
    }
    return Array.from(word)[0] || "";
  };

  const words = trimmed.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    const first = segment(words[0]);
    const last = segment(words[words.length - 1]);
    return `${first}${last}`.toUpperCase() || fallback;
  }

  const chars = Array.from(words[0] || "");
  return chars.slice(0, 2).join("").toUpperCase() || fallback;
}
