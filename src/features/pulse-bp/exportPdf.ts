import { Platform } from "react-native";
import * as Print from "expo-print";
import * as Sharing from "expo-sharing";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Build a printable Pulse & BP note and share (native) or open the print dialog (web). */
export async function exportNotePdf(note: string, patient: any, calc: any) {
  if (!note.trim()) throw new Error("Nothing to export yet");
  const name = patient ? [patient.first_name, patient.last_name].filter(Boolean).join(" ") : "";
  const meta = patient
    ? `${esc(name)} · ${patient.age ?? "—"}y ${esc(patient.sex || "")} · ${esc(patient.mrn || "")}`
    : "";
  const flags = (calc?.flags || []).map((f: string) => `<li>${esc(f)}</li>`).join("");
  const html = `<html><head><meta charset="utf-8"/><style>
    body{font-family:-apple-system,Helvetica,Arial,sans-serif;padding:28px;color:#0F172A}
    h1{font-size:20px;margin:0 0 4px} .meta{color:#475569;font-size:12px;margin-bottom:16px}
    pre{white-space:pre-wrap;font-family:inherit;font-size:13px;line-height:1.55}
    .flags{border:1px solid #FCA5A5;background:#FEF2F2;padding:8px 12px;border-radius:6px;font-size:12px}
    .foot{margin-top:24px;color:#64748B;font-size:10px;border-top:1px solid #E2E8F0;padding-top:8px}
  </style></head><body>
    <h1>Pulse &amp; Blood Pressure Examination</h1>
    <div class="meta">${meta}<br/>Generated ${esc(new Date().toLocaleString())}</div>
    ${flags ? `<div class="flags"><b>Flags for clinician review</b><ul>${flags}</ul></div>` : ""}
    <pre>${esc(note)}</pre>
    <div class="foot">MediOS — documentation of recorded findings only; not a diagnosis. Blank fields were not examined.</div>
  </body></html>`;
  if (Platform.OS === "web") {
    await Print.printAsync({ html });
    return;
  }
  const { uri } = await Print.printToFileAsync({ html });
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, {
      mimeType: "application/pdf",
      UTI: "com.adobe.pdf",
      dialogTitle: "Share Pulse & BP note",
    });
  } else {
    await Print.printAsync({ uri });
  }
}
