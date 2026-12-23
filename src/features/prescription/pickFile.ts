// Pick a prescription to read. Each returns null when the doctor cancels.
import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";

import type { UploadFile } from "@/lib/upload";

function fromImage(res: ImagePicker.ImagePickerResult): UploadFile | null {
  if (res.canceled || !res.assets[0]) return null;
  const { uri, fileName, file } = res.assets[0];
  return { uri, name: fileName || "prescription.jpg", file };
}

export async function takePhoto() {
  const permission = await ImagePicker.requestCameraPermissionsAsync();
  if (!permission.granted) throw new Error("Allow camera access to take a photo.");
  return fromImage(await ImagePicker.launchCameraAsync({ quality: 0.6 }));
}

export const choosePhoto = async () =>
  fromImage(await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.6 }));

export async function choosePdf(): Promise<UploadFile | null> {
  const res = await DocumentPicker.getDocumentAsync({ type: "application/pdf", copyToCacheDirectory: true });
  if (res.canceled || !res.assets[0]) return null;
  const { uri, name, file } = res.assets[0];
  return { uri, name, file };
}
