import AsyncStorage from "@react-native-async-storage/async-storage";
import i18n from "../i18n";

const languageKey = "spinetest.language.v1";

export async function loadPreferredLanguage() {
  const value = await AsyncStorage.getItem(languageKey);
  const language = value === "en" || value === "ko" ? value : "ko";
  await i18n.changeLanguage(language);
  return language;
}

export async function setPreferredLanguage(language: "ko" | "en") {
  await AsyncStorage.setItem(languageKey, language);
  await i18n.changeLanguage(language);
}
