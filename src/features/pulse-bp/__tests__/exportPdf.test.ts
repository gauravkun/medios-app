import * as Print from "expo-print";
import { exportNotePdf } from "@/features/pulse-bp/exportPdf";

// jest.mock calls are hoisted above the imports by babel-jest.
jest.mock("expo-print", () => ({
  printToFileAsync: jest.fn().mockResolvedValue({ uri: "file:///note.pdf" }),
  printAsync: jest.fn(),
}));
jest.mock("expo-sharing", () => ({ isAvailableAsync: jest.fn().mockResolvedValue(true), shareAsync: jest.fn() }));

const html = () => (Print.printToFileAsync as jest.Mock).mock.calls.at(-1)[0].html as string;

it("escapes patient data and note text so it cannot inject HTML into the PDF", async () => {
  await exportNotePdf(
    "BP 120/80 <b>ok</b> & stable",
    { first_name: "<img src=x onerror=alert(1)>", last_name: "Doe", sex: "F", mrn: "M&1", age: 40 },
    { flags: ["<script>alert(1)</script>"] },
  );
  const out = html();
  expect(out).not.toContain("<img src=x");
  expect(out).not.toContain("<script>");
  expect(out).toContain("&lt;img src=x onerror=alert(1)&gt; Doe");
  expect(out).toContain("M&amp;1");
  expect(out).toContain("BP 120/80 &lt;b&gt;ok&lt;/b&gt; &amp; stable");
  expect(out).toContain("<li>&lt;script&gt;alert(1)&lt;/script&gt;</li>");
});

it("refuses to export an empty note", async () => {
  await expect(exportNotePdf("   ", null, null)).rejects.toThrow("Nothing to export yet");
});
