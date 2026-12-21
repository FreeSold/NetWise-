# NetWise 测试记录

Vitest 运行时间 2026-12-21T07:27:56.161Z（UTC）

## Android 双引擎实测

Android 14 模拟器使用同一张 900 × 640 合成图。断言逐行检查支付宝、余额宝、1234.56 和非空文字框。每种场景只测了一张图，不能据此推算真实截图的准确率。

![实际输入](input.png)

[测试源代码](../android/app/src/androidTest/java/com/wanga/netwise/ScreenshotOcrTest.kt) · [设备测试日志](android.txt) · [引擎输出](outputs.json)

~~~
com.wanga.netwise.ScreenshotOcrTest:.

Time: 3.168

OK (1 test)
~~~

| 引擎 | 识别原文 | 左上角 (x, y) | 宽 × 高 | 置信度 |
|---|---|---|---|---|
|PaddleOCR|支付宝|48, 64|144 × 51|0.999976|
|PaddleOCR|余额宝|47, 214|145 × 51|0.999639|
|PaddleOCR|1234.56|537, 220|173 × 39|0.999831|
|ML Kit|支付宝|50, 61|136 × 50|接口未返回|
|ML Kit|余额宝|49, 211|138 × 48|接口未返回|
|ML Kit|1234.56|537, 217|170 × 39|接口未返回|

## 账单列表设备测试

Android 14 模拟器生成三笔交易，设备测试检查两套引擎提取的金额，回放检查日期、时间、收支方向和汇总。商户原文可能有错字。

[三笔交易原图](bills/input.png) · [实际识别输出](bills/outputs.json) · [运行日志](bills/android.txt)

~~~
com.wanga.netwise.BillOcrTest:.

Time: 7.28

OK (1 test)
~~~

## 单元测试及解析回放

共 54 项，通过 54 项，失败 0 项，跳过 0 项。另计上方 Android 设备测试。

回放使用已保存的引擎输出验证解析逻辑。账单文件测试使用模拟文件系统。

[Vitest 原始报告](vitest.json) · 点击各组标题可查看用例输入和预期断言。

### [金额纠错、坐标匹配与风险提醒](../src/ocr/amounts.test.ts)

| 编号 | 测试用例 | 结果 | 耗时 (ms) |
|---|---|---|---|
| 1 | OCR monetary tokens does not guess a balance from 1,23000 | 通过 | 1.88 |
| 2 | OCR monetary tokens does not guess a balance from 12.456 | 通过 | 0.46 |
| 3 | OCR monetary tokens does not guess a balance from 4.30% | 通过 | 0.16 |
| 4 | OCR monetary tokens does not guess a balance from 2O2O | 通过 | 0.13 |
| 5 | OCR monetary tokens does not guess a balance from 2026-01-12 | 通过 | 0.12 |
| 6 | OCR monetary tokens does not guess a balance from 10:34 | 通过 | 0.11 |
| 7 | OCR monetary tokens does not guess a balance from 1万 | 通过 | 0.30 |
| 8 | OCR monetary tokens does not guess a balance from 123*** | 通过 | 0.09 |
| 9 | OCR monetary tokens normalizes full width punctuation and spaced thousands | 通过 | 0.40 |
| 10 | OCR monetary tokens flags repairs to O in a decimal | 通过 | 24.78 |
| 11 | OCR label matching matches two columns despite reversed OCR order | 通过 | 2.55 |
| 12 | OCR label matching never counts 零钱通 as 零钱 | 通过 | 3.74 |
| 13 | OCR label matching does not borrow from a yield row | 通过 | 0.82 |
| 14 | OCR label matching does not use a status time or an unrelated amount as the reported total | 通过 | 0.79 |
| 15 | OCR label matching prefers direct evidence over a larger number and flags conflicts | 通过 | 0.65 |
| 16 | OCR label matching pairs a custom anchor with its own amount | 通过 | 0.87 |
| 17 | import review preserves custom Latin anchors with spaces and currency separators | 通过 | 0.62 |
| 18 | import review warns about low-confidence numbers without changing them | 通过 | 1.07 |
| 19 | import review rejects corrupted decimals instead of extracting a prefix | 通过 | 1.00 |

### [双引擎识别结果回放](../src/ocr/exportedResults.test.ts)

| 编号 | 测试用例 | 结果 | 耗时 (ms) |
|---|---|---|---|
| 20 | PaddleOCR 模拟器输出应解析为支付宝余额宝 1234.56 元 | 通过 | 27.02 |
| 21 | ML Kit 模拟器输出应解析为支付宝余额宝 1234.56 元 | 通过 | 2.39 |

### [数字和文本处理](../src/parsers/shared.test.ts)

| 编号 | 测试用例 | 结果 | 耗时 (ms) |
|---|---|---|---|
| 22 | parseMoney parses integers and decimals | 通过 | 3.07 |
| 23 | parseMoney strips thousands separators and spaces | 通过 | 0.43 |
| 24 | parseMoney returns null when no number | 通过 | 0.32 |
| 25 | normalizeText removes commas spaces and normalizes currency wording | 通过 | 0.43 |
| 26 | buildRuleSummary joins label amount and asset class in Chinese | 通过 | 21.99 |

### [内置模板与自定义规则](../src/parsers/templates.test.ts)

| 编号 | 测试用例 | 结果 | 耗时 (ms) |
|---|---|---|---|
| 27 | parseOcrText detects CMB property page and extracts 活期 amount | 通过 | 24.70 |
| 28 | parseOcrText detects Alipay wealth when keywords win over empty custom modules | 通过 | 0.92 |
| 29 | parseOcrText applies OCR custom rules when anchor matches | 通过 | 1.58 |

### [资产快照及汇总](../src/storage/assetHistoryDb.summary.test.ts)

| 编号 | 测试用例 | 结果 | 耗时 (ms) |
|---|---|---|---|
| 30 | resolveSnapshotBucketIdFromParseResult uses builtin screen type when known | 通过 | 2.12 |
| 31 | resolveSnapshotBucketIdFromParseResult uses first custom module id on unknown + customModuleIds | 通过 | 0.38 |
| 32 | resolveSnapshotBucketIdFromParseResult falls back to unknown | 通过 | 0.25 |
| 33 | combinedSummaryFromSnapshotList takes latest per platform by importDate then id | 通过 | 12.83 |
| 34 | combinedSummaryFromSnapshotList sums latest snapshot per platform independently | 通过 | 0.45 |
| 35 | combinedSummaryFromSnapshotList uses custom module bucket from latest qualifying snapshot | 通过 | 0.72 |

### [导入去重](../src/storage/importImageHashDedup.test.ts)

| 编号 | 测试用例 | 结果 | 耗时 (ms) |
|---|---|---|---|
| 36 | filterNewImageHashesForImportDate returns all hashes when none recorded for that date | 通过 | 3.08 |
| 37 | filterNewImageHashesForImportDate drops hashes already present on the same import date | 通过 | 0.76 |
| 38 | filterNewImageHashesForImportDate drops empty hash entries like the save path after Set+filter(Boolean) | 通过 | 0.52 |

### [账单双引擎输出回放](../src/components/bill/billReplay.test.ts)

| 编号 | 测试用例 | 结果 | 耗时 (ms) |
|---|---|---|---|
| 39 | PaddleOCR 账单回放应排除汇总并得到三笔收支 | 通过 | 17.91 |
| 40 | ML Kit 账单回放应排除汇总并得到三笔收支 | 通过 | 0.85 |

### [账单录入、筛选、列表识别和文件隔离](../src/components/bill/bills.test.ts)

| 编号 | 测试用例 | 结果 | 耗时 (ms) |
|---|---|---|---|
| 41 | 账单列表识别 乱序坐标按行匹配，并排除汇总 | 通过 | 5.39 |
| 42 | 账单列表识别 关联下一行的交易日期和时间 | 通过 | 1.63 |
| 43 | 账单列表识别 无方向和日期时必须补全 | 通过 | 1.64 |
| 44 | 账单列表识别 忽略失败交易、比例和错误金额 | 通过 | 0.50 |
| 45 | 账单列表识别 重复图片和重叠交易均提示，独立交易编号可区分 | 通过 | 0.72 |
| 46 | 账单编辑与筛选 按本地日历计算本年本月和今天 | 通过 | 0.52 |
| 47 | 账单编辑与筛选 拒绝无效日期、非正金额、错误精度及时间 | 通过 | 0.76 |
| 48 | 账单编辑与筛选 组合筛选按闭区间返回明细和结余 | 通过 | 11.42 |
| 49 | 账单编辑与筛选 拒绝反向日期和金额范围 | 通过 | 0.64 |
| 50 | 账单文件隔离 首次读取为空，不写入随机记录 | 通过 | 1.67 |
| 51 | 账单文件隔离 批量保存、重读、编辑、删除只写账单文件 | 通过 | 8.22 |
| 52 | 账单文件隔离 密文异常时禁止写入 | 通过 | 1.90 |
| 53 | 账单文件隔离 替换失败时保留原账单 | 通过 | 2.91 |
| 54 | 账单文件隔离 并发保存不丢记录 | 通过 | 2.63 |

## 复现

在项目根目录运行 `node scripts/export-test-report.cjs` 可重新执行 Vitest 并更新本页。仅运行这一步会复用已导出的 Android 数据。

如要重新生成图片和引擎输出，先启动 NetWise_API34 模拟器，设置 ANDROID_HOME，在 PowerShell 中依次运行以下命令。安装会替换该模拟器的调试版并保留数据。

~~~powershell
Set-Location android
.\gradlew.bat :app:assembleDebug :app:assembleDebugAndroidTest -PreactNativeArchitectures=x86_64
Set-Location ..
$adb = Join-Path $env:ANDROID_HOME 'platform-tools\adb.exe'
& $adb -s emulator-5554 install -r android/app/build/outputs/apk/debug/app-debug.apk
& $adb -s emulator-5554 install -r android/app/build/outputs/apk/androidTest/debug/app-debug-androidTest.apk
node scripts/export-ocr-android.cjs emulator-5554
node scripts/export-ocr-android.cjs emulator-5554 --bills
node scripts/export-test-report.cjs
~~~
