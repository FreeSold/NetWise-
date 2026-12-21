const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
process.chdir(path.join(__dirname, ".."));
const dir = "test-results/";
const run = spawnSync(process.execPath, ["node_modules/vitest/vitest.mjs", "run", "--reporter=json", "--outputFile=" + dir + "vitest.json"], { stdio: "inherit" });
if (run.error || run.status === null) throw run.error ?? Error("Vitest interrupted");
const r = JSON.parse(fs.readFileSync(dir + "vitest.json", "utf8"));
const android = fs.readFileSync(dir + "android.txt", "utf8").trim();
const outputs = JSON.parse(fs.readFileSync(dir + "outputs.json", "utf8"));
const report = [
  "# NetWise 测试记录", "",
  "Vitest 运行时间 " + new Date(r.startTime).toISOString() + "（UTC）", "",
  "## Android 双引擎实测", "",
  "Android 14 模拟器使用同一张 900 × 640 合成图。断言逐行检查支付宝、余额宝、1234.56 和非空文字框。每种场景只测了一张图，不能据此推算真实截图的准确率。", "",
  "![实际输入](input.png)", "",
  "[测试源代码](../android/app/src/androidTest/java/com/wanga/netwise/ScreenshotOcrTest.kt) · [设备测试日志](android.txt) · [引擎输出](outputs.json)", "",
  "~~~", android, "~~~", "",
  "| 引擎 | 识别原文 | 左上角 (x, y) | 宽 × 高 | 置信度 |",
  "|---|---|---|---|---|"
];
for (const [engine, lines] of Object.entries(outputs)) for (const {text, frame:f, confidence} of lines) {
  report.push(["",engine,text,f.left+", "+f.top,f.width+" × "+f.height,confidence?.toFixed(6) ?? "接口未返回",""].join("|"));
}
report.push("", "## 账单列表设备测试", "",
  "Android 14 模拟器生成三笔交易，设备测试检查两套引擎提取的金额，回放检查日期、时间、收支方向和汇总。商户原文可能有错字。", "",
  "[三笔交易原图](bills/input.png) · [实际识别输出](bills/outputs.json) · [运行日志](bills/android.txt)", "",
  "~~~",fs.readFileSync(dir+"bills/android.txt","utf8").trim(),"~~~", "",
  "## 单元测试及解析回放", "",
  "共 "+r.numTotalTests+" 项，通过 "+r.numPassedTests+" 项，失败 "+r.numFailedTests+" 项，跳过 "+r.numPendingTests+" 项。另计上方 Android 设备测试。", "",
  "回放使用已保存的引擎输出验证解析逻辑。账单文件测试使用模拟文件系统。", "",
  "[Vitest 原始报告](vitest.json) · 点击各组标题可查看用例输入和预期断言。", "");
const names = {
  "billReplay":"账单双引擎输出回放", "bills":"账单录入、筛选、列表识别和文件隔离",
  "exportedResults":"双引擎识别结果回放", "amounts":"金额纠错、坐标匹配与风险提醒",
  "shared":"数字和文本处理", "templates":"内置模板与自定义规则",
  "assetHistoryDb.summary":"资产快照及汇总", "importImageHashDedup":"导入去重"
};
let index = 0;
for (const suite of r.testResults) {
  const file = path.relative(process.cwd(),suite.name).replaceAll("\\","/");
  const key = path.basename(file,".test.ts");
  report.push("### ["+(names[key] || key)+"](../"+file+")", "", "| 编号 | 测试用例 | 结果 | 耗时 (ms) |","|---|---|---|---|");
  for (const t of suite.assertionResults) {
    const state = {passed:"通过",failed:"失败",skipped:"跳过"}[t.status] || t.status;
    report.push("| "+(++index)+" | "+t.fullName.replaceAll("|","\\|")+" | "+state+" | "+(t.duration?.toFixed(2) ?? "—")+" |");
  }
  report.push("");
}
report.push("## 复现", "",
  "在项目根目录运行 `node scripts/export-test-report.cjs` 可重新执行 Vitest 并更新本页。仅运行这一步会复用已导出的 Android 数据。", "",
  "如要重新生成图片和引擎输出，先启动 NetWise_API34 模拟器，设置 ANDROID_HOME，在 PowerShell 中依次运行以下命令。安装会替换该模拟器的调试版并保留数据。", "",
  "~~~powershell",
  "Set-Location android",
  ".\\gradlew.bat :app:assembleDebug :app:assembleDebugAndroidTest -PreactNativeArchitectures=x86_64",
  "Set-Location ..",
  "$adb = Join-Path $env:ANDROID_HOME 'platform-tools\\adb.exe'",
  "& $adb -s emulator-5554 install -r android/app/build/outputs/apk/debug/app-debug.apk",
  "& $adb -s emulator-5554 install -r android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk",
  "node scripts/export-ocr-android.cjs emulator-5554",
  "node scripts/export-ocr-android.cjs emulator-5554 --bills",
  "node scripts/export-test-report.cjs",
  "~~~", "");
fs.writeFileSync(dir+"README.md",report.join("\n"));
console.log(index, "cases,", r.numPassedTests, "passed");
process.exitCode = run.status;

