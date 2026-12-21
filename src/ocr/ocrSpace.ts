import TextRecognition, { TextRecognitionScript } from "@react-native-ml-kit/text-recognition";
import { NativeModules, Platform } from "react-native";
import type { OcrLine } from "./amounts";

export type Engine = "mlkit" | "paddle";
export const engineNames = { mlkit: "ML Kit", paddle: "PaddleOCR" };
export const paddleAvailable = Platform.OS === "android" && !!NativeModules.NetWisePaddle?.recognize;

async function recognizeLines(uri: string, engine: Engine): Promise<OcrLine[]> {
  if (engine === "paddle") {
    if (!paddleAvailable) throw new Error("请安装包含 PaddleOCR 的 Android 版本");
    return NativeModules.NetWisePaddle.recognize(uri);
  }
  const result = await TextRecognition.recognize(uri, TextRecognitionScript.CHINESE);
  return result.blocks.flatMap(block => block.lines.map(line => ({
    text: line.text.trim(), frame: line.frame
  }))).filter(line => line.text);
}

export async function recognizeDocument(uri: string, engine: Engine) {
  const lines = await recognizeLines(uri, engine);
  const text = lines.map(line => line.text).join("\n");
  if (!text.trim()) throw new Error("OCR returned empty text");
  return { text, lines };
}

export async function recognizeTextFromImage(uri: string, engine: Engine) {
  return (await recognizeDocument(uri, engine)).text;
}

export async function recognizeTextFromBase64(): Promise<string> {
  throw new Error("本地 OCR 仅支持文件路径，请先将图片写入本地缓存。");
}
