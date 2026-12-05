import { Alert, Linking } from "react-native";
import i18n from "../i18n";

export const privacyURL = "https://spinetest.pages.dev/privacy.html";
export const supportURL = "https://spinetest.pages.dev/";
export const supportEmail = "yatin.kare@gmail.com";

export async function openExternalURL(url: string) {
  try {
    await Linking.openURL(url);
  } catch {
    Alert.alert(i18n.t("Could not open link"), i18n.t("Open this address manually: {{address}}", { address: url }));
  }
}
