// Small text helpers for encounter, patient and medicine rows.
import { STATUS_LABEL } from "@/features/history";
import { ApiError } from "@/lib/api";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const NO_DATE = "Date not recorded";

function parse(iso?: string | null): Date | null {
  if (!iso) return null;
  // A bare date is a calendar day, not UTC midnight. API times carry microseconds, which not every JS engine parses.
  const text = iso.length === 10 ? `${iso}T00:00` : iso.replace(/(\.\d{3})\d+/, "$1");
  const d = new Date(text);
  return isNaN(d.getTime()) ? null : d;
}

const day = (d: Date) => `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
const two = (n: number) => String(n).padStart(2, "0");

/** The doctor's local day. API times are UTC, so cutting the string shows yesterday for early-morning work in India. */
export function formatDate(iso?: string | null): string {
  const d = parse(iso);
  return d ? day(d) : NO_DATE;
}

export function formatDateTime(iso?: string | null): string {
  const d = parse(iso);
  return d ? `${day(d)}, ${two(d.getHours())}:${two(d.getMinutes())}` : NO_DATE;
}

export type PatientName = { first_name: string; last_name?: string | null };

export const patientName = (p?: PatientName | null) =>
  p ? [p.first_name, p.last_name].filter(Boolean).join(" ") : "No patient linked";

export const patientDetail = (p: { age?: number | null; sex?: string | null; mrn?: string | null }) =>
  [p.age != null ? `${p.age}y` : null, p.sex, p.mrn].filter(Boolean).join(" · ");

/** Works for both forms: the earlier one calls a finished encounter "complete". */
export const statusKey = (status: string) => (status === "complete" ? "completed" : status);
export const statusLabel = (status: string) => STATUS_LABEL[statusKey(status)] ?? status;

export type Medicine = {
  id: string;
  generic_name?: string | null;
  brand_name?: string | null;
  strength?: string | null;
  route?: string | null;
  frequency?: string | null;
  duration?: string | null;
  time_of_day?: string[] | null;
  instructions?: string | null;
  source?: string | null;
  created_at?: string | null;
};

export function medicineDetail(m: Medicine): string {
  const times = (m.time_of_day ?? []).join(", ");
  const parts = [m.route, m.frequency, m.duration, times].filter(Boolean);
  return parts.length ? parts.join(" · ") : "Dose details not recorded";
}

/** API errors carry text meant for the doctor; anything else is a connection problem. */
export const errorText = (e: unknown) =>
  e instanceof ApiError ? e.message : "Could not reach the server. Check your connection and try again.";

/** No clear answer (timeout, lost connection, server error): the API may have stored the request all the same. */
export const mayBeStored = (e: unknown) => !(e instanceof ApiError) || e.status < 400 || e.status >= 500;
