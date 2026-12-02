import * as Print from "expo-print";
import * as FileSystem from "expo-file-system/legacy";
import type { Assessment } from "../domain/assessment";
import { reportHtml } from "../domain/report";

export async function createReport(assessment: Assessment, language: string): Promise<string> {
  const result = await Print.printToFileAsync({
    html: reportHtml(assessment, language),
    base64: false,
    width: 595,
    height: 842,
  });
  if (!FileSystem.cacheDirectory) return result.uri;
  const dir = `${FileSystem.cacheDirectory}reports/`;
  await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
  const uri = `${dir}SpineTest-${assessment.id}-${Date.now()}.pdf`;
  await FileSystem.moveAsync({ from: result.uri, to: uri });
  return uri;
}
