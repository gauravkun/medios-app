import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";

import { choosePdf, choosePhoto, takePhoto } from "../pickFile";

jest.mock("expo-document-picker", () => ({ getDocumentAsync: jest.fn() }));
jest.mock("expo-image-picker", () => ({
  requestCameraPermissionsAsync: async () => ({ granted: true }),
  launchCameraAsync: jest.fn(),
  launchImageLibraryAsync: jest.fn(),
}));

const file = { name: "from the browser" } as File;
const answer = (picker: unknown, asset: object) =>
  (picker as jest.Mock).mockResolvedValue({ canceled: false, assets: [asset] });

it("passes on the browser's own file, which is what gets uploaded on web", async () => {
  answer(ImagePicker.launchCameraAsync, { uri: "blob:1", fileName: null, file });
  answer(ImagePicker.launchImageLibraryAsync, { uri: "blob:2", fileName: "rx.png", file });
  answer(DocumentPicker.getDocumentAsync, { uri: "blob:3", name: "rx.pdf", file, base64: "long" });
  expect(await takePhoto()).toEqual({ uri: "blob:1", name: "prescription.jpg", file });
  expect(await choosePhoto()).toEqual({ uri: "blob:2", name: "rx.png", file });
  expect(await choosePdf()).toEqual({ uri: "blob:3", name: "rx.pdf", file });
});
