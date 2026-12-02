import * as Print from "expo-print";
import * as FileSystem from "expo-file-system/legacy";
import type { Assessment } from "../domain/assessment";
import { reportHtml } from "../domain/report";

export async function createReport(assessment: Assessment): Promise<string> {
  const result = await Print.printToFileAsync({
    html: reportHtml(assessment),
    base64: false,
    width: 595,
    height: 842,
  });
  if (!FileSystem.cacheDirectory) return result.uri;
  const dir = `${FileSystem.cacheDirectory}reports/`;
  await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
  const uri = `${dir}SpineCare-${assessment.id}-${Date.now()}.pdf`;
  await FileSystem.moveAsync({ from: result.uri, to: uri });
  return uri;
}
